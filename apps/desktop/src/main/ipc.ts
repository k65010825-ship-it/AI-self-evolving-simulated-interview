import { createHash } from 'node:crypto';
import { z } from 'zod';
import { LocalAgentClientError } from '../../../../packages/local-agent-client/src/index.ts';
import { RoleIdSchema, type RoleId } from '../../../../packages/contracts/src/tools.ts';
import { roleSkillLabels } from '../../../../packages/contracts/src/role-catalog.ts';
import { MemorySnapshotSchema } from '../../../../packages/contracts/src/memory.ts';
import {
  FeedbackCreateInputSchema,
  LoginSchema,
} from '../../../../packages/contracts/src/management.ts';
import {
  LocalSpeechAudioChunkSchema,
  LocalSpeechCommandSchemas,
  LocalSpeechTaskViewSchema,
} from '../../../../packages/contracts/src/local-speech-api.ts';
import { LocalEventSchema, LocalJobViewSchema } from '../../../../packages/contracts/src/local-runtime.ts';
import { resolvePinnedCatalog } from '../../../agent/src/knowledge/catalog.ts';
import { loadVerifiedContentPack } from '../../../agent/src/knowledge/verify-content-pack.ts';
import { PolicyValidationSuiteSchema } from '../../../../packages/contracts/src/reflection.ts';
import { createPolicyValidationSuite } from '../../../../evals/policy/validation-scenarios.ts';
import { CredentialVault, VaultError } from './credential-vault.ts';
import { ManagementClient, ManagementClientError } from './management-client.ts';
import { RpgMetaError, RpgMetaStore } from './rpg-meta-store.ts';
import { runLocalRsiSandbox } from './rsi-sandbox.ts';
import type { SidecarManager } from './sidecar-manager.ts';
import type {
  BridgeError,
  BridgeResult,
  CredentialMeta,
  DesktopBridge,
  DesktopRuntimeStatus,
  PageQueryOptions,
  SaveCredentialInput,
} from '../shared/bridge.ts';

const ERROR_MESSAGES: Record<string, string> = {
  VERSION_CONFLICT: '状态或版本号已变化，已阻止覆盖，请刷新后重试。',
  ROLE_SESSION_ACTIVE: '当前岗位已存在未完成会话，请先继续或结束当前面试。',
  PROFILE_BUSY: '当前学习档案正被另一进程占用，请勿强制删除数据目录。',
  PROFILE_FENCED: '检测到宿主租约切换，本次写入已被安全拦截。',
  HINT_LIMIT_REACHED: '本题已达 2 次有效提示上限（不扣金币）。',
  HINT_ISSUE_MISMATCH: '题目已切换或版本过期，请刷新当前题目后再试。',
  HINT_OPERATION_CONFLICT: '该操作编号已被其他模块使用，请重新发起。',
  HINT_STORAGE_UNAVAILABLE: '提示持久存储当前不可用。',
  LEARNING_STORAGE_UNAVAILABLE: '修炼与复测持久存储当前不可用。',
  EXPERIMENT_STORAGE_UNAVAILABLE: '实验记录持久存储当前不可用。',
  LOCAL_PATH_INVALID: '运行目录或安装资源路径不安全或互为包含，已拒绝启动。',
  LOCAL_PROFILE_INVALID: '本地档案结构无效或已损坏，未自动清空数据。',
  LOCAL_SCHEMA_CONFLICT: '本地数据库结构版本冲突，请保留现场并联系排查。',
  LOCAL_SCHEMA_MISSING: '本地数据库缺少必需数据表，升级已中止。',
  LOCAL_BACKUP_INVALID: '升级前备份校验失败，已回滚以保护旧档案。',
  LOCAL_UPGRADE_VERIFICATION_FAILED: '本地档案 v3→v4 升级校验失败，已安全回滚。',
  PROFILE_BINDING_MISMATCH: '本地档案所有权绑定不一致，已拒绝打开。',
  BUDGET_RECONCILIATION_REQUIRED: '存在未对账的线上调用消耗，已暂停新派发，请先核对或人工处理。',
  AUDIO_EXPIRED: '音频缓冲已过期或重启失效，请重新录音或播报。',
  UNAUTHENTICATED: '登录已失效或凭据有误，请重新登录。',
  FORBIDDEN: '当前账号权限不足。',
  RATE_LIMITED: '请求过于频繁，请稍后再试。',
  NOT_IMPLEMENTED: '该能力当前未发布或保留为受控状态。',
  VALIDATION_ERROR: '提交参数不符合契约校验。',
  VAULT_UNAVAILABLE: '系统凭证加密能力不可用。',
  LOCAL_RESPONSE_INVALID: '本地运行时返回结构不符合契约，已拦截展示。',
  LOCAL_PROCESS_EXITED: '本地 Agent 子进程已退出，请刷新或重启运行时。',
  LOCAL_REQUEST_TIMEOUT: '本地 Agent 响应超时，请先查询原操作结果，勿重复收费提交。',
};

function toBridgeError(error: unknown): BridgeError {
  if (error instanceof LocalAgentClientError) {
    return {
      ok: false,
      code: error.code,
      message: ERROR_MESSAGES[error.code] ?? `本地运行时错误（${error.code}）`,
      ...(error.diagnostic ? { diagnostic: error.diagnostic } : {}),
    };
  }
  if (error instanceof VaultError || error instanceof ManagementClientError || error instanceof RpgMetaError) {
    return {
      ok: false,
      code: error.code,
      message: error.message || ERROR_MESSAGES[error.code] || error.code,
    };
  }
  if (error instanceof z.ZodError) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: ERROR_MESSAGES.VALIDATION_ERROR!,
    };
  }
  const msg = error instanceof Error ? error.message : '';
  const code = /^[A-Z_]{3,80}$/.test(msg) ? msg : 'INTERNAL_ERROR';
  return {
    ok: false,
    code,
    message: ERROR_MESSAGES[code] ?? '操作未能完成，请查看诊断信息。',
  };
}

async function wrap<T>(fn: () => Promise<T>): Promise<BridgeResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return toBridgeError(error);
  }
}

export interface DesktopHandlerDeps {
  getVersion: () => string;
  sidecar: SidecarManager;
  vault: CredentialVault;
  api: ManagementClient;
  rpgMeta: RpgMetaStore;
  pickDirectory: () => Promise<string | null>;
}

const UploadSpeechWavSchema = z
  .object({
    operationId: z.string().min(1).max(80),
    sessionId: z.string().min(1).max(80),
    expectedRevision: z.number().int().nonnegative(),
    wavBase64: z.string().min(60).max(6_000_000),
  })
  .strict();

const MAX_WAV_BYTES = 4 * 1024 * 1024;
const CHUNK_RAW_BYTES = 32768;
const MAX_TTS_BYTES = 8 * 1024 * 1024;

export function createDesktopHandlers(deps: DesktopHandlerDeps): Omit<DesktopBridge, 'onJobEvent'> {
  return {
    getVersion: async () => deps.getVersion(),
    getRuntimeStatus: () => wrap<DesktopRuntimeStatus>(() => deps.sidecar.getRuntimeStatus()),
    restartAgent: () => wrap<DesktopRuntimeStatus>(() => deps.sidecar.restart()),
    getDiagnostics: () => wrap(() => Promise.resolve(deps.sidecar.diagnostics())),

    listRoles: () => wrap(() => deps.sidecar.withClient((c) => c.listRoles())),
    listSessions: (options) =>
      wrap(() =>
        deps.sidecar.withClient((c) =>
          c.listSessions({
            ...(options?.offset !== undefined ? { offset: options.offset } : {}),
            ...(options?.limit !== undefined ? { limit: options.limit } : {}),
          }),
        ),
      ),
    getSession: (sessionId) =>
      wrap(() => deps.sidecar.withClient((c) => c.getSession(z.string().min(1).max(80).parse(sessionId)))),
    createSession: (input) =>
      wrap(() => deps.sidecar.withClient((c) => c.createSession(input))),
    nextQuestion: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('session.nextQuestion', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    submitAnswer: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('session.answer', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    completeSession: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('session.complete', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    getAnswerPage: (sessionId, options?: PageQueryOptions) =>
      wrap(() =>
        deps.sidecar.withClient((c) =>
          c.getAnswerPage(z.string().min(1).max(80).parse(sessionId), {
            ...(options?.offset !== undefined ? { offset: options.offset } : {}),
            ...(options?.limit !== undefined ? { limit: options.limit } : {}),
            ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}),
          }),
        ),
      ),
    getReport: (sessionId, options?: PageQueryOptions) =>
      wrap(() =>
        deps.sidecar.withClient((c) =>
          c.getReport(z.string().min(1).max(80).parse(sessionId), {
            ...(options?.offset !== undefined ? { offset: options.offset } : {}),
            ...(options?.limit !== undefined ? { limit: options.limit } : {}),
            ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}),
          }),
        ),
      ),
    getJob: (jobId) =>
      wrap(async () => LocalJobViewSchema.parse(await deps.sidecar.withClient((c) => c.request('job.get', { jobId })))),
    cancelJob: (jobId) =>
      wrap(async () => LocalJobViewSchema.parse(await deps.sidecar.withClient((c) => c.request('job.cancel', { jobId })))),
    getJobEvents: (jobId, afterSeq) =>
      wrap(async () => {
        const raw = await deps.sidecar.withClient((c) =>
          c.request('job.events', { jobId, ...(afterSeq !== undefined ? { afterSeq } : {}) }),
        );
        return LocalEventSchema.array().parse(raw);
      }),
    waitForJob: (jobId) =>
      wrap(async () => LocalJobViewSchema.parse(await deps.sidecar.withClient((c) => c.waitForJob(jobId)))),

    getHintStatus: (sessionId) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('hint.status', { sessionId })) as ReturnType<
            DesktopBridge['getHintStatus']
          > extends Promise<BridgeResult<infer R>>
            ? Promise<R>
            : never,
      ),
    requestHint: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('hint.request', input)) as ReturnType<
            DesktopBridge['requestHint']
          > extends Promise<BridgeResult<infer R>>
            ? Promise<R>
            : never,
      ),

    getProfile: (query) => wrap(() => deps.sidecar.withClient((c) => c.getProfile(query))),
    getPracticeRecommendations: (query) =>
      wrap(() => deps.sidecar.withClient((c) => c.getPracticeRecommendations(query))),
    listReflections: (query) => wrap(() => deps.sidecar.withClient((c) => c.listReflections(query))),

    getLearningStatus: (roleId) => wrap(() => deps.sidecar.withClient((c) => c.getLearningStatus(roleId))),
    listLearningCandidates: (roleId) =>
      wrap(async () => {
        const parsedRole = RoleIdSchema.parse(roleId);
        const labels = roleSkillLabels(parsedRole);
        const raw = await deps.sidecar.withClient((c) => c.request('memory.get', { roleId: parsedRole }));
        const mem = MemorySnapshotSchema.parse(raw);
        const items: {
          sessionId: string;
          answerId: string;
          questionId: string;
          skillId: string;
          skillLabel: string;
          normalizedScore: number | null;
          observedAt: number;
        }[] = [];
        for (const sess of [...mem.sessions].slice(-6).reverse()) {
          const obsByQuestion = new Map(sess.observations.map((o) => [o.questionId, o]));
          let offset: number | undefined = 0;
          while (offset !== undefined) {
            const page = await deps.sidecar.withClient((c) =>
              c.getAnswerPage(sess.sessionId, { offset, limit: 5 }),
            );
            for (const ans of page.items) {
              if (ans.status !== 'scored' || ans.assistance) continue;
              const obs = obsByQuestion.get(ans.questionId);
              if (!obs || obs.assistance) continue;
              items.push({
                sessionId: sess.sessionId,
                answerId: ans.answerId,
                questionId: ans.questionId,
                skillId: obs.skillId,
                skillLabel: labels[obs.skillId] ?? obs.skillId,
                normalizedScore: ans.normalizedScore,
                observedAt: obs.observedAt,
              });
            }
            offset = page.nextOffset ?? undefined;
          }
        }
        return items;
      }),
    createLearningAssignment: (input) => wrap(() => deps.sidecar.withClient((c) => c.createLearningAssignment(input))),
    recordLearningEvent: (input) => wrap(() => deps.sidecar.withClient((c) => c.recordLearningEvent(input))),
    planLearningRetest: (input) => wrap(() => deps.sidecar.withClient((c) => c.planLearningRetest(input))),
    pairLearningRetest: (input) => wrap(() => deps.sidecar.withClient((c) => c.pairLearningRetest(input))),

    getExperimentStatus: (roleId) => wrap(() => deps.sidecar.withClient((c) => c.getExperimentStatus(roleId))),
    evaluateExperiment: (input) =>
      wrap(() => {
        const withSuite =
          input.suite !== undefined
            ? input
            : {
                ...input,
                suite: PolicyValidationSuiteSchema.parse(createPolicyValidationSuite(input.roleId)),
              };
        return deps.sidecar.withClient((c) => c.evaluateExperiment(withSuite));
      }),
    rollbackExperiment: (input) => wrap(() => deps.sidecar.withClient((c) => c.rollbackExperiment(input))),
    runRsiSandbox: (roleId) => wrap(() => runLocalRsiSandbox(RoleIdSchema.parse(roleId))),

    authorizeLive: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('live.authorize', input)) as ReturnType<
            DesktopBridge['authorizeLive']
          > extends Promise<BridgeResult<infer R>>
            ? Promise<R>
            : never,
      ),
    revokeLive: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('live.revoke', input)) as Promise<{
            revoked: boolean;
            version: number;
          }>,
      ),
    getLiveBudget: (sessionId) =>
      wrap(() => deps.sidecar.withClient((c) => c.request('live.budget', { sessionId }))),

    uploadSpeechWav: (input) =>
      wrap(async () => {
        const parsed = UploadSpeechWavSchema.parse(input);
        const bytes = Buffer.from(parsed.wavBase64, 'base64');
        if (bytes.byteLength < 44 || bytes.byteLength > MAX_WAV_BYTES) {
          throw new Error('VALIDATION_ERROR');
        }
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const begun = (await deps.sidecar.withClient((c) =>
          c.request('speech.upload.begin', {
            operationId: parsed.operationId,
            sessionId: parsed.sessionId,
            expectedRevision: parsed.expectedRevision,
            byteLength: bytes.byteLength,
            sha256,
          }),
        )) as { audioId: string };
        let index = 0;
        for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_RAW_BYTES) {
          const slice = bytes.subarray(offset, Math.min(bytes.byteLength, offset + CHUNK_RAW_BYTES));
          const chunkPayload = LocalSpeechCommandSchemas['speech.upload.chunk'].parse({
            audioId: begun.audioId,
            index,
            base64: slice.toString('base64'),
          });
          await deps.sidecar.withClient((c) => c.request('speech.upload.chunk', chunkPayload));
          index += 1;
        }
        await deps.sidecar.withClient((c) => c.request('speech.upload.finish', { audioId: begun.audioId }));
        return { audioId: begun.audioId, byteLength: bytes.byteLength, sha256 };
      }),
    startAsr: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.asr.start', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    getSpeechTask: (jobId) =>
      wrap(async () =>
        LocalSpeechTaskViewSchema.parse(await deps.sidecar.withClient((c) => c.request('speech.task.get', { jobId }))),
      ),
    confirmSpeech: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.confirm', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    retrySpeechAnswer: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.answer.retry', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    startTts: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.tts.start', input)) as Promise<{
            jobId: string;
            sessionId: string;
          }>,
      ),
    readTtsAudio: (jobId) =>
      wrap(async () => {
        const chunks: Buffer[] = [];
        let offset = 0;
        let total = 0;
        for (;;) {
          const raw = await deps.sidecar.withClient((c) => c.request('speech.audio.read', { jobId, offset }));
          const chunk = LocalSpeechAudioChunkSchema.parse(raw);
          if (chunk.base64.length > 0) {
            const buf = Buffer.from(chunk.base64, 'base64');
            total += buf.byteLength;
            if (total > MAX_TTS_BYTES) throw new Error('AUDIO_EXPIRED');
            chunks.push(buf);
          }
          if (chunk.eof) break;
          if (chunk.nextOffset <= offset) throw new Error('AUDIO_EXPIRED');
          offset = chunk.nextOffset;
        }
        return {
          wavBase64: Buffer.concat(chunks).toString('base64'),
          mimeType: 'audio/wav' as const,
          sampleRate: 24000 as const,
        };
      }),
    releaseSpeechAudio: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.audio.release', input)) as Promise<{ released: boolean }>,
      ),
    authorizeSpeech: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.authorize', input)) as ReturnType<
            DesktopBridge['authorizeSpeech']
          > extends Promise<BridgeResult<infer R>>
            ? Promise<R>
            : never,
      ),
    revokeSpeech: (input) =>
      wrap(
        () =>
          deps.sidecar.withClient((c) => c.request('speech.revoke', input)) as Promise<{
            revoked: boolean;
            version: number;
          }>,
      ),
    getSpeechBudget: (sessionId) =>
      wrap(() => deps.sidecar.withClient((c) => c.request('speech.budget', { sessionId }))),

    isVaultAvailable: () => wrap(async () => ({ available: deps.vault.isAvailable() })),
    listCredentials: () => wrap<CredentialMeta[]>(() => deps.vault.listMeta()),
    saveCredential: (input: SaveCredentialInput) => wrap<CredentialMeta>(() => deps.vault.save(input)),
    deleteCredential: (ref: string) => wrap(async () => ({ deleted: await deps.vault.delete(ref) })),

    getApiHealth: (apiUrl?: string) => wrap(() => deps.api.checkHealth(apiUrl)),
    getAccountState: () => wrap(() => Promise.resolve(deps.api.getAccountState())),
    setApiUrl: (apiUrl: string) => wrap(async () => ({ apiUrl: deps.api.setApiUrl(apiUrl) })),
    login: (input) =>
      wrap(async () => {
        const state = await deps.api.login(LoginSchema.parse(input));
        if (state.user) {
          await deps.sidecar.switchAccount(`user-${state.user.id}`);
        }
        return state;
      }),
    refreshAuth: () => wrap(() => deps.api.refresh()),
    logout: () =>
      wrap(async () => {
        const state = await deps.api.logout();
        await deps.sidecar.switchAccount('guest');
        return state;
      }),
    getLatestContentRelease: (roleId: RoleId) =>
      wrap(() => deps.api.getLatestContentRelease(RoleIdSchema.parse(roleId))),
    submitFeedback: (input) =>
      wrap(() => deps.api.submitFeedback(FeedbackCreateInputSchema.parse(input))),
    pickAndVerifyContentPack: (roleId: RoleId) =>
      wrap(async () => {
        const parsedRole = RoleIdSchema.parse(roleId);
        const packDir = await deps.pickDirectory();
        if (!packDir) {
          return {
            cancelled: true,
            packDir: null,
            verified: false,
            retainedFallback: true,
            catalogPinId: null,
            verification: null,
          };
        }
        const res = await loadVerifiedContentPack({
          packDir,
          roleId: parsedRole,
          fallbackPin: resolvePinnedCatalog(parsedRole, 'seed'),
        });
        return {
          cancelled: false,
          packDir,
          verified: res.verified,
          retainedFallback: res.retainedFallback,
          catalogPinId: res.catalogPin.id,
          verification: res.verification,
        };
      }),

    getRpgMeta: () => wrap(() => deps.rpgMeta.read(deps.sidecar.getAccountKey())),
    updateRpgPrefs: (patch) => wrap(() => deps.rpgMeta.updatePrefs(deps.sidecar.getAccountKey(), patch)),
    tagSession: (sessionId, tag) => wrap(() => deps.rpgMeta.tagSession(deps.sidecar.getAccountKey(), sessionId, tag)),
    grantCoins: (input) => wrap(() => deps.rpgMeta.grantCoins(deps.sidecar.getAccountKey(), input)),
    redeemCoins: (input) => wrap(async () => {
      const res = await deps.rpgMeta.redeemCoins(deps.sidecar.getAccountKey(), input);
      return { meta: res.meta, replayed: res.replayed, order: res.order };
    }),
  };
}

export function registerDesktopIpc(
  ipcMainLike: {
    handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => void;
  },
  assertTrusted: (event: unknown) => void,
  handlers: Omit<DesktopBridge, 'onJobEvent'>,
  sidecar: SidecarManager,
  sendJobEvent: (event: unknown) => void,
): () => void {
  const entries = Object.entries(handlers) as [keyof Omit<DesktopBridge, 'onJobEvent'>, (...args: unknown[]) => unknown][];
  for (const [name, fn] of entries) {
    ipcMainLike.handle(`interview:${name}`, (event, ...args) => {
      assertTrusted(event);
      return fn(...args);
    });
  }
  return sidecar.onEvent((event) => {
    sendJobEvent(event);
  });
}
