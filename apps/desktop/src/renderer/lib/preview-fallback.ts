import type { DesktopBridge } from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import {
  applyCoinEarn,
  applyCoinRedeem,
  createDefaultRpgMeta,
  RpgMetaSchema,
  RpgPrefsPatchSchema,
  SessionTagSchema,
  type RpgMeta,
} from '../../shared/rpg.ts';

const PREVIEW_RPG_STORAGE_KEY = 'abyss:preview-rpg-meta:v1';

function readPreviewMeta(): RpgMeta {
  try {
    const raw = window.localStorage.getItem(PREVIEW_RPG_STORAGE_KEY);
    if (!raw) return createDefaultRpgMeta();
    return RpgMetaSchema.parse(JSON.parse(raw));
  } catch {
    return createDefaultRpgMeta();
  }
}

function writePreviewMeta(meta: RpgMeta): RpgMeta {
  const validated = RpgMetaSchema.parse(meta);
  try {
    window.localStorage.setItem(PREVIEW_RPG_STORAGE_KEY, JSON.stringify(validated));
  } catch {
    // Ignore storage quota issues in browser preview.
  }
  return validated;
}

/**
 * Strictly non-Electron visual preview adapter used ONLY when opening renderer HTML
 * outside Electron (`!window.interview`). Never runs inside Electron.
 */
export function createBrowserPreviewBridge(): DesktopBridge {
  const err = <T>(): Promise<{ ok: false; code: string; message: string }> =>
    Promise.resolve({
      ok: false,
      code: 'PREVIEW_MODE_ONLY',
      message: '当前为浏览器纯视觉预览模式，未连接 Electron 主进程与本地 v4 SQLite。',
    });

  return {
    getVersion: async () => '0.1.0-browser-preview',
    getRuntimeStatus: async () => ({
      ok: true,
      data: {
        connected: false,
        profileSchemaVersion: 4,
        capabilities: ['browser-visual-preview'],
        accountKey: 'preview-only',
        sidecarMode: 'dev',
        status: { executionStarts: 0, modelHttpAttempts: 0, speechHttpAttempts: 0, unknownAttempts: 0, sessions: 0, profileVersion: 4 },
      },
    }),
    restartAgent: err,
    getDiagnostics: async () => ({ ok: true, data: { schemaVersion: 1, events: [], discarded: 0 } }),
    onJobEvent: () => () => undefined,
    listRoles: async () => ({
      ok: true,
      data: [
        {
          id: 'java-backend',
          label: 'Java 后端',
          catalogVersion: 'role-catalog-v1',
          mainSkillCount: 6,
          skills: [
            { skillId: 'java-jvm', label: 'Java 与 JVM', category: 'main', relevance: 1, draftCount: 3, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'java-concurrency', label: 'Java 并发', category: 'main', relevance: 0.95, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'spring-transactions', label: 'Spring 与事务', category: 'main', relevance: 0.9, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'database-concurrency', label: '数据库与并发', category: 'main', relevance: 0.85, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'cache-distributed', label: '缓存与分布式', category: 'main', relevance: 0.8, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'project-design', label: '项目设计', category: 'main', relevance: 0.75, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
          ],
          behavioralSkills: [
            { skillId: 'collaboration', label: '协作与沟通表达', category: 'behavioral', relevance: 0.7, draftCount: 1, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
          ],
        },
        {
          id: 'web-frontend',
          label: 'Web 前端',
          catalogVersion: 'role-catalog-v1',
          mainSkillCount: 6,
          skills: [
            { skillId: 'javascript', label: 'JavaScript / TypeScript', category: 'main', relevance: 1, draftCount: 3, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'browser-network', label: '浏览器与网络', category: 'main', relevance: 0.95, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'react', label: 'React 原理与实践', category: 'main', relevance: 0.9, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'async-state', label: '异步与状态管理', category: 'main', relevance: 0.85, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'performance-accessibility', label: '性能与可访问性', category: 'main', relevance: 0.8, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
            { skillId: 'project-design', label: '项目设计', category: 'main', relevance: 0.75, draftCount: 2, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
          ],
          behavioralSkills: [
            { skillId: 'collaboration', label: '协作与沟通表达', category: 'behavioral', relevance: 0.7, draftCount: 1, reviewedCount: 0, availableInReviewedOnly: false, availableInDraftPreview: true },
          ],
        },
      ],
    }),
    listSessions: async () => ({ ok: true, data: [] }),
    getSession: err,
    createSession: err,
    nextQuestion: err,
    submitAnswer: err,
    completeSession: err,
    getAnswerPage: err,
    getReport: err,
    getJob: err,
    cancelJob: err,
    getJobEvents: async () => ({ ok: true, data: [] }),
    waitForJob: err,
    getHintStatus: async () => ({
      ok: true,
      data: { available: false, reason: 'NO_CURRENT_QUESTION', issueId: null, used: null, remaining: null },
    }),
    requestHint: err,
    getProfile: async ({ roleId }: { roleId: RoleId }) => ({
      ok: true,
      data: {
        presentationVersion: 1,
        roleId,
        catalogVersion: 'role-catalog-v1',
        generatedAt: Date.now(),
        memoryVersion: 0,
        sourceDigest: '0'.repeat(64),
        mainSkills:
          roleId === 'java-backend'
            ? [
                { skillId: 'java-jvm', label: 'Java 与 JVM', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'java-concurrency', label: 'Java 并发', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'spring-transactions', label: 'Spring 与事务', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'database-concurrency', label: '数据库与并发', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'cache-distributed', label: '缓存与分布式', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'project-design', label: '项目设计', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
              ]
            : [
                { skillId: 'javascript', label: 'JavaScript / TypeScript', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'browser-network', label: '浏览器与网络', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'react', label: 'React 原理与实践', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'async-state', label: '异步与状态管理', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'performance-accessibility', label: '性能与可访问性', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
                { skillId: 'project-design', label: '项目设计', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
              ],
        behavioralSkills: [
          { skillId: 'collaboration', label: '协作与沟通表达', category: 'behavioral', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
        ],
        growthPage: { offset: 0, limit: 20, total: 0, nextOffset: null },
        growthPoints: [],
        warnings: ['当前处于浏览器纯视觉预览模式，请通过 Electron 启动以连接本地 SQLite 正式数据。'],
      },
    }),
    getPracticeRecommendations: async ({ roleId }: { roleId: RoleId }) => ({
      ok: true,
      data: {
        presentationVersion: 1,
        roleId,
        generatedAt: Date.now(),
        memoryVersion: 0,
        sourceDigest: '0'.repeat(64),
        learningProgressAvailable: false,
        goals: [],
        resources: [],
        warnings: ['预览模式无推荐数据源。'],
      },
    }),
    listReflections: async ({ roleId }: { roleId: RoleId }) => ({
      ok: true,
      data: {
        presentationVersion: 1,
        roleId,
        generatedAt: Date.now(),
        sourceDigest: '0'.repeat(64),
        deploymentStatus: 'not_published',
        calibration: { status: 'unavailable', mae: null, minimumPairs: 8, minimumStudents: 2, reason: '预览模式尚未完成真实面试样本积累。' },
        page: { offset: 0, limit: 20, total: 0, nextOffset: null },
        items: [],
      },
    }),
    getLearningStatus: async () => ({
      ok: true,
      data: { available: false, reason: 'LEARNING_STORAGE_UNAVAILABLE', assignments: [], xp: null },
    }),
    listLearningCandidates: async () => ({ ok: true, data: [] }),
    createLearningAssignment: err,
    recordLearningEvent: err,
    planLearningRetest: err,
    pairLearningRetest: err,
    getExperimentStatus: async () => ({
      ok: true,
      data: { available: false, reason: 'EXPERIMENT_STORAGE_UNAVAILABLE', deploymentStatus: 'not_published', experiments: [] },
    }),
    evaluateExperiment: err,
    rollbackExperiment: err,
    runRsiSandbox: err,
    authorizeLive: err,
    revokeLive: err,
    getLiveBudget: err,
    uploadSpeechWav: err,
    startAsr: err,
    getSpeechTask: err,
    confirmSpeech: err,
    retrySpeechAnswer: err,
    startTts: err,
    readTtsAudio: err,
    releaseSpeechAudio: err,
    authorizeSpeech: err,
    revokeSpeech: err,
    getSpeechBudget: err,
    isVaultAvailable: async () => ({ ok: true, data: { available: false } }),
    listCredentials: async () => ({ ok: true, data: [] }),
    saveCredential: err,
    deleteCredential: err,
    getApiHealth: err,
    getAccountState: async () => ({ ok: true, data: { connected: false, apiUrl: 'http://127.0.0.1:3100', user: null, tokenExpiresAt: null } }),
    setApiUrl: err,
    login: err,
    refreshAuth: err,
    logout: err,
    getLatestContentRelease: err,
    submitFeedback: err,
    pickAndVerifyContentPack: err,
    getRpgMeta: async () => ({ ok: true, data: readPreviewMeta() }),
    updateRpgPrefs: async (rawPatch) => {
      const patch = RpgPrefsPatchSchema.parse(rawPatch);
      const current = readPreviewMeta();
      const seenBriefings = patch.markBriefingSeen
        ? [...new Set([...current.seenBriefings, patch.markBriefingSeen])].slice(-64)
        : current.seenBriefings;
      const seenAchievements = patch.markAchievementsSeen?.length
        ? [...new Set([...current.seenAchievements, ...patch.markAchievementsSeen])].slice(-128)
        : current.seenAchievements;
      const next = writePreviewMeta({
        ...current,
        ...(patch.sfxEnabled !== undefined ? { sfxEnabled: patch.sfxEnabled } : {}),
        ...(patch.auditMode !== undefined ? { auditMode: patch.auditMode } : {}),
        ...(patch.equippedTitleId !== undefined ? { equippedTitleId: patch.equippedTitleId } : {}),
        ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
        ...(patch.schoolLabel !== undefined ? { schoolLabel: patch.schoolLabel } : {}),
        ...(patch.optOutPublicRank !== undefined ? { optOutPublicRank: patch.optOutPublicRank } : {}),
        seenBriefings,
        seenAchievements,
        updatedAt: Date.now(),
      });
      return { ok: true, data: next };
    },
    tagSession: async (sessionId, rawTag) => {
      const current = readPreviewMeta();
      const tag = SessionTagSchema.parse(rawTag);
      const next = writePreviewMeta({
        ...current,
        sessionTags: { ...current.sessionTags, [sessionId]: tag },
        updatedAt: Date.now(),
      });
      return { ok: true, data: next };
    },
    grantCoins: async (input) => {
      const current = readPreviewMeta();
      const res = applyCoinEarn(current, input, Date.now());
      if (!res.replayed && res.credited > 0) writePreviewMeta(res.meta);
      return { ok: true, data: res };
    },
    redeemCoins: async (input) => {
      const current = readPreviewMeta();
      const res = applyCoinRedeem(current, input, Date.now());
      if (!res.ok) return { ok: false, code: res.code, message: res.message };
      if (!res.replayed) writePreviewMeta(res.meta);
      return { ok: true, data: { meta: res.meta, replayed: res.replayed, order: res.order } };
    },
  };
}
