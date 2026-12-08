import { z } from 'zod';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import type { RoleList, PracticeMode } from '../../../../packages/contracts/src/role-catalog.ts';
import type {
  LocalEvent,
  LocalJobViewSchema,
  LocalSessionViewSchema,
} from '../../../../packages/contracts/src/local-runtime.ts';
import type {
  LocalAnswerPage,
  LocalProfileView,
  LocalPracticeRecommendationsView,
  LocalReflectionListView,
  LocalReportView,
} from '../../../../packages/contracts/src/local-presentation.ts';
import type { LocalProcessDiagnosticsSchema, LocalProcessFailureContext } from '../../../../packages/contracts/src/local-process.ts';
import type { HintReceiptSchema, HintStatusSchema } from '../../../../packages/contracts/src/hints.ts';
import type {
  LocalLearningAssignmentViewSchema,
  LocalLearningRecordEventInputSchema,
  LocalLearningRetestPairInputSchema,
  LocalLearningRetestPlanViewSchema,
  LocalLearningStatusSchema,
  LocalLearningCreateAssignmentInputSchema,
} from '../../../../packages/contracts/src/local-learning.ts';
import type {
  LocalExperimentActionResult,
  LocalExperimentEvaluateInputSchema,
  LocalExperimentRollbackInputSchema,
  LocalExperimentStatus,
} from '../../../../packages/contracts/src/local-experiment.ts';
import type { LiveServiceConfig } from '../../../../packages/contracts/src/live-model.ts';
import type { LocalLiveGrant } from '../../../../packages/contracts/src/local-live.ts';
import type { LocalSpeechCapability, LocalSpeechGrant, LocalSpeechPolicy } from '../../../../packages/contracts/src/local-speech.ts';
import type { LocalSpeechTaskViewSchema } from '../../../../packages/contracts/src/local-speech-api.ts';
import type { ContentPackVerificationResult } from '../../../../packages/contracts/src/content-pack.ts';
import type {
  AccountView,
  ContentReleaseView,
  FeedbackCreateInput,
  Login,
} from '../../../../packages/contracts/src/management.ts';
import type {
  GrantCoinsInput,
  RedeemCoinsInput,
  RewardOrder,
  RpgMeta,
  RpgPrefsPatch,
  SessionTag,
} from './rpg.ts';

export type {
  GrantCoinsInput,
  RedeemCoinsInput,
  RewardOrder,
  RpgMeta,
  RpgPrefsPatch,
  SessionTag,
};

export type LocalJobView = z.infer<typeof LocalJobViewSchema>;
export type LocalSessionView = z.infer<typeof LocalSessionViewSchema>;
export type LocalProcessDiagnostics = z.infer<typeof LocalProcessDiagnosticsSchema>;
export type HintStatusView = z.infer<typeof HintStatusSchema>;
export type HintReceiptView = z.infer<typeof HintReceiptSchema>;
export type LocalLearningStatusView = z.infer<typeof LocalLearningStatusSchema>;
export type LocalLearningAssignmentView = z.infer<typeof LocalLearningAssignmentViewSchema>;
export type LocalLearningRetestPlanView = z.infer<typeof LocalLearningRetestPlanViewSchema>;
export type LocalSpeechTaskView = z.infer<typeof LocalSpeechTaskViewSchema>;

export const HealthSchema = z
  .object({
    service: z.enum(['api', 'agent']),
    stage: z.enum(['scaffold', 'pilot', 'management']),
    liveModelConfigured: z.boolean(),
    capabilities: z.array(z.string()),
  })
  .strict();

export type Health = z.infer<typeof HealthSchema>;

export type BridgeError = {
  ok: false;
  code: string;
  message: string;
  diagnostic?: LocalProcessFailureContext;
};

export type BridgeResult<T> = { ok: true; data: T } | BridgeError;

export interface DesktopRuntimeStatus {
  connected: boolean;
  profileSchemaVersion: number;
  capabilities: string[];
  accountKey: string;
  sidecarMode: 'bundled' | 'dev';
  status: {
    executionStarts: number;
    modelHttpAttempts: number;
    speechHttpAttempts: number;
    unknownAttempts: number;
    sessions: number;
    profileVersion: number;
  } | null;
}

export type CredentialCapability = 'llm' | 'asr' | 'tts';

export interface CredentialMeta {
  ref: string;
  label: string;
  capability: CredentialCapability;
  updatedAt: number;
  hasSecret: true;
}

export interface SaveCredentialInput {
  ref: string;
  label: string;
  capability: CredentialCapability;
  secret: string;
}

export interface AccountState {
  connected: boolean;
  apiUrl: string;
  user: AccountView | null;
  tokenExpiresAt: string | null;
}

export interface CreateSessionInput {
  operationId: string;
  roleId: RoleId;
  goal: string;
  durationMinutes: number;
  pressure?: boolean;
  practiceMode?: PracticeMode;
  mode?: 'offline-fixture' | 'live';
  liveConfig?: LiveServiceConfig;
  sessionBudget?: { maxCalls: number; maxTotalTokens: number; maxCostMicros: number };
  speech?: LocalSpeechPolicy;
}

export interface SessionMutationInput {
  operationId: string;
  sessionId: string;
  expectedRevision: number;
}

export interface SubmitAnswerInput extends SessionMutationInput {
  text: string;
}

export interface PageQueryOptions {
  offset?: number;
  limit?: number;
  expectedRevision?: number;
}

export interface RequestHintInput {
  operationId: string;
  sessionId: string;
  issueId: string;
  expectedRevision: number;
}

export interface UploadSpeechWavInput {
  operationId: string;
  sessionId: string;
  expectedRevision: number;
  wavBase64: string;
}

export interface StartAsrInput {
  operationId: string;
  audioId: string;
  expectedRevision: number;
}

export interface ConfirmSpeechInput {
  operationId: string;
  jobId: string;
  expectedVersion: number;
  expectedRevision: number;
  text: string;
}

export interface RetrySpeechAnswerInput {
  operationId: string;
  jobId: string;
  expectedRevision: number;
}

export interface AuthorizeLiveInput {
  grantId: string;
  sessionId: string;
  expectedVersion: number;
  expiresAt: number;
  credentialRef: string;
  profile: LiveServiceConfig['profile'];
}

export interface AuthorizeSpeechInput {
  sessionId: string;
  capability: LocalSpeechCapability;
  grantId: string;
  credentialRef: string;
  expiresAt: number;
  expectedVersion: number;
}

export interface LearningSourceCandidate {
  sessionId: string;
  answerId: string;
  questionId: string;
  skillId: string;
  skillLabel: string;
  normalizedScore: number | null;
  observedAt: number;
}

export interface ContentPackCheckOutput {
  cancelled: boolean;
  packDir: string | null;
  verified: boolean;
  retainedFallback: boolean;
  catalogPinId: string | null;
  verification: ContentPackVerificationResult | null;
}

export interface RsiSandboxCaseView {
  id: string;
  groupId: string;
  expectedAction: string;
  expectedSkill: string | null;
  baselineAction: string;
  baselineSkill: string | null;
  candidateAction: string;
  candidateSkill: string | null;
  baselineMatched: boolean;
  candidateMatched: boolean;
}

export interface RsiSandboxRunResult {
  roleId: RoleId;
  sourceCatalogMode: 'hand-authored-synthetic';
  evidenceMode: 'synthetic';
  scope: 'offline-experiment';
  productionPublished: false;
  deploymentStatus: 'not_published';
  liveModelCalls: 0;
  experimentId: string;
  sourceSessionId: string;
  metrics: {
    skillCoverage: { numerator: number; denominator: number; value: number | null };
    repeatRate: { numerator: number; denominator: number; value: number | null };
    planAdherence: { numerator: number; denominator: number; value: number | null };
    longestSkillRun: number;
  };
  findings: { code: string; count: number }[];
  change: {
    parameter: 'maxFollowupDepth';
    from: number;
    to: number;
    reason: string;
  } | null;
  baselinePolicyId: string;
  candidatePolicyId: string | null;
  activeBefore: string;
  activeAfter: string;
  oldDepth: number;
  previewDepth: number;
  previewNextSessionId: string;
  isolation: {
    developmentGroupIds: string[];
    validationGroupIds: string[];
    overlapCount: number;
  };
  status: 'skipped_no_candidate' | 'evaluated_activated_offline' | 'evaluated_rejected' | 'replayed';
  evaluation: {
    suiteVersion: string;
    baselineMatched: number;
    candidateMatched: number;
    total: number;
    baselineRate: number;
    candidateRate: number;
    delta: number;
    regressions: number;
    reasons: string[];
    cases: RsiSandboxCaseView[];
  } | null;
  explanation: {
    trigger: string;
    decision: string;
    publication: string;
  };
  rollbackVerified: {
    targetPolicyId: string;
    restoredDepth: number;
    registryVersionAfter: number;
    status: 'rolled_back';
  } | null;
}

export interface DesktopBridge {
  getVersion(): Promise<string>;
  getRuntimeStatus(): Promise<BridgeResult<DesktopRuntimeStatus>>;
  restartAgent(): Promise<BridgeResult<DesktopRuntimeStatus>>;
  getDiagnostics(): Promise<BridgeResult<LocalProcessDiagnostics>>;
  onJobEvent(listener: (event: LocalEvent) => void): () => void;

  listRoles(): Promise<BridgeResult<RoleList>>;
  listSessions(options?: { offset?: number; limit?: number }): Promise<BridgeResult<LocalSessionView[]>>;
  getSession(sessionId: string): Promise<BridgeResult<LocalSessionView>>;
  createSession(input: CreateSessionInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  nextQuestion(input: SessionMutationInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  submitAnswer(input: SubmitAnswerInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  completeSession(input: SessionMutationInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  getAnswerPage(sessionId: string, options?: PageQueryOptions): Promise<BridgeResult<LocalAnswerPage>>;
  getReport(sessionId: string, options?: PageQueryOptions): Promise<BridgeResult<LocalReportView | null>>;
  getJob(jobId: string): Promise<BridgeResult<LocalJobView>>;
  cancelJob(jobId: string): Promise<BridgeResult<LocalJobView>>;
  getJobEvents(jobId: string, afterSeq?: number): Promise<BridgeResult<LocalEvent[]>>;
  waitForJob(jobId: string): Promise<BridgeResult<LocalJobView>>;

  getHintStatus(sessionId: string): Promise<BridgeResult<HintStatusView>>;
  requestHint(input: RequestHintInput): Promise<BridgeResult<HintReceiptView>>;

  getProfile(query: { roleId: RoleId; offset?: number; limit?: number; expectedMemoryVersion?: number }): Promise<BridgeResult<LocalProfileView>>;
  getPracticeRecommendations(query: { roleId: RoleId; maxGoals?: number }): Promise<BridgeResult<LocalPracticeRecommendationsView>>;
  listReflections(query: { roleId: RoleId; offset?: number; limit?: number; expectedSourceDigest?: string }): Promise<BridgeResult<LocalReflectionListView>>;

  getLearningStatus(roleId: RoleId): Promise<BridgeResult<LocalLearningStatusView>>;
  listLearningCandidates(roleId: RoleId): Promise<BridgeResult<LearningSourceCandidate[]>>;
  createLearningAssignment(input: z.input<typeof LocalLearningCreateAssignmentInputSchema>): Promise<BridgeResult<LocalLearningAssignmentView>>;
  recordLearningEvent(input: z.input<typeof LocalLearningRecordEventInputSchema>): Promise<BridgeResult<LocalLearningAssignmentView>>;
  planLearningRetest(input: { assignmentId: string; sessionId: string }): Promise<BridgeResult<LocalLearningRetestPlanView>>;
  pairLearningRetest(input: z.input<typeof LocalLearningRetestPairInputSchema>): Promise<BridgeResult<LocalLearningAssignmentView>>;

  getExperimentStatus(roleId: RoleId): Promise<BridgeResult<LocalExperimentStatus>>;
  evaluateExperiment(input: z.input<typeof LocalExperimentEvaluateInputSchema>): Promise<BridgeResult<LocalExperimentActionResult>>;
  rollbackExperiment(input: z.input<typeof LocalExperimentRollbackInputSchema>): Promise<BridgeResult<LocalExperimentActionResult>>;
  runRsiSandbox(roleId: RoleId): Promise<BridgeResult<RsiSandboxRunResult>>;

  authorizeLive(input: AuthorizeLiveInput): Promise<BridgeResult<LocalLiveGrant>>;
  revokeLive(input: { sessionId: string; expectedVersion: number }): Promise<BridgeResult<{ revoked: boolean; version: number }>>;
  getLiveBudget(sessionId: string): Promise<BridgeResult<unknown>>;

  uploadSpeechWav(input: UploadSpeechWavInput): Promise<BridgeResult<{ audioId: string; byteLength: number; sha256: string }>>;
  startAsr(input: StartAsrInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  getSpeechTask(jobId: string): Promise<BridgeResult<LocalSpeechTaskView>>;
  confirmSpeech(input: ConfirmSpeechInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  retrySpeechAnswer(input: RetrySpeechAnswerInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  startTts(input: SessionMutationInput): Promise<BridgeResult<{ jobId: string; sessionId: string }>>;
  readTtsAudio(jobId: string): Promise<BridgeResult<{ wavBase64: string; mimeType: 'audio/wav'; sampleRate: 24000 }>>;
  releaseSpeechAudio(input: { audioId: string } | { jobId: string }): Promise<BridgeResult<{ released: boolean }>>;
  authorizeSpeech(input: AuthorizeSpeechInput): Promise<BridgeResult<LocalSpeechGrant>>;
  revokeSpeech(input: { sessionId: string; capability: LocalSpeechCapability; expectedVersion: number }): Promise<BridgeResult<{ revoked: boolean; version: number }>>;
  getSpeechBudget(sessionId: string): Promise<BridgeResult<unknown>>;

  isVaultAvailable(): Promise<BridgeResult<{ available: boolean }>>;
  listCredentials(): Promise<BridgeResult<CredentialMeta[]>>;
  saveCredential(input: SaveCredentialInput): Promise<BridgeResult<CredentialMeta>>;
  deleteCredential(ref: string): Promise<BridgeResult<{ deleted: boolean }>>;

  getApiHealth(apiUrl?: string): Promise<BridgeResult<Health>>;
  getAccountState(): Promise<BridgeResult<AccountState>>;
  setApiUrl(apiUrl: string): Promise<BridgeResult<{ apiUrl: string }>>;
  login(input: Login): Promise<BridgeResult<AccountState>>;
  refreshAuth(): Promise<BridgeResult<AccountState>>;
  logout(): Promise<BridgeResult<AccountState>>;
  getLatestContentRelease(roleId: RoleId): Promise<BridgeResult<ContentReleaseView>>;
  submitFeedback(input: FeedbackCreateInput): Promise<BridgeResult<{ id: string }>>;
  pickAndVerifyContentPack(roleId: RoleId): Promise<BridgeResult<ContentPackCheckOutput>>;

  getRpgMeta(): Promise<BridgeResult<RpgMeta>>;
  updateRpgPrefs(patch: RpgPrefsPatch): Promise<BridgeResult<RpgMeta>>;
  tagSession(sessionId: string, tag: SessionTag): Promise<BridgeResult<RpgMeta>>;
  grantCoins(input: GrantCoinsInput): Promise<BridgeResult<{ meta: RpgMeta; credited: number; replayed: boolean; dailyEarned: number; skippedReason?: string }>>;
  redeemCoins(input: RedeemCoinsInput): Promise<BridgeResult<{ meta: RpgMeta; replayed: boolean; order: RewardOrder }>>;
}
