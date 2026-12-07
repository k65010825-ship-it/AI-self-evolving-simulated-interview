import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import type { DesktopBridge, LearningSourceCandidate, LocalSessionView } from '../../shared/bridge.ts';
import type { LocalAnswerPage, LocalProfileView, LocalReportView } from '../../../../../packages/contracts/src/local-presentation.ts';
import {
  applyCoinEarn,
  applyCoinRedeem,
  createDefaultRpgMeta,
  RpgPrefsPatchSchema,
  type RpgMeta,
} from '../../shared/rpg.ts';

const NOW = Date.now();
const DAY = 86_400_000;

const JAVA_REPORT_SESSION = 'demo-java-ch2';
const JAVA_BOSS_SESSION = 'demo-java-ch1';

const DEMO_ANSWER_1_TEXT =
  'Spring 声明式事务基于 AOP 动态代理实现，同类中直接自调用会绕过代理对象导致 @Transactional 失效，同时受检异常默认不触发回滚；应对方式是拆出独立事务 Bean 或显式配置 rollbackFor 并在压测下校验回滚幂等。';
const DEMO_ANSWER_2_TEXT =
  '高并发缓存击穿可以通过互斥锁重建配合逻辑过期时间，并对空值短 TTL 兜底，避免热点 Key 失效瞬间流量直接打穿数据库。';
const DEMO_ANSWER_3_TEXT =
  '我认为这里需要看场景判断具体并发策略，先用锁保护关键路径再根据压测结果调整重试次数。';

const DEMO_JAVA_ANSWERS: LocalAnswerPage = {
  presentationVersion: 1,
  sessionId: JAVA_REPORT_SESSION,
  revision: 6,
  offset: 0,
  limit: 5,
  total: 4,
  nextOffset: null,
  items: [
    {
      questionId: 'java-spring-tx-01',
      questionText: 'Spring 声明式事务 @Transactional 在哪些常见场景下会失效，生产中如何排查和规避？',
      answerId: 'demo-ans-1',
      status: 'scored',
      reason: null,
      rubricVersion: 'rubric-spring-tx@1.0',
      scope: 'technical-content',
      semanticSupport: 'not_verified',
      normalizedScore: 0.88,
      evidenceMode: 'offline-fixture',
      strengths: ['准确点出 AOP 动态代理边界与同类自调用失效原因', '补充了受检异常回滚配置与幂等校验手段'],
      improvements: ['可进一步补充事务传播级别 REQUIRES_NEW 对外层长事务连接占用的影响'],
      feedbackStatus: 'draft-unverified',
      withheldFeedbackCount: 0,
      criteria: [
        { id: 'c1', label: '代理机制与失效条件', dimension: 'correctness', score: 0.9, maxScore: 1, action: null },
        { id: 'c2', label: '回滚边界与恢复验证', dimension: 'depth', score: 0.85, maxScore: 1, action: null },
      ],
      evidence: [
        {
          id: 'ev-1',
          answerId: 'demo-ans-1',
          start: 0,
          end: 42,
          excerpt: DEMO_ANSWER_1_TEXT.slice(0, 42),
          truncated: true,
        },
      ],
      evidenceOmitted: 0,
    },
    {
      questionId: 'java-cache-02',
      questionText: '高并发场景下如何处理缓存穿透、击穿与雪崩，它们对应的失败恢复边界分别是什么？',
      answerId: 'demo-ans-2',
      status: 'scored',
      reason: null,
      rubricVersion: 'rubric-cache@1.0',
      scope: 'technical-content',
      semanticSupport: 'not_verified',
      normalizedScore: 0.74,
      evidenceMode: 'offline-fixture',
      strengths: ['给出热点互斥锁与空值短 TTL 的核心止损方案'],
      improvements: ['缺少雪崩场景下多级随机过期打散及熔断降级开关的取舍对比'],
      feedbackStatus: 'draft-unverified',
      withheldFeedbackCount: 0,
      criteria: [
        { id: 'c3', label: '三类故障区分', dimension: 'correctness', score: 0.75, maxScore: 1, action: null },
        { id: 'c4', label: '降级止损措施', dimension: 'depth', score: 0.72, maxScore: 1, action: null },
      ],
      evidence: [
        {
          id: 'ev-2',
          answerId: 'demo-ans-2',
          start: 0,
          end: 34,
          excerpt: DEMO_ANSWER_2_TEXT.slice(0, 34),
          truncated: true,
        },
      ],
      evidenceOmitted: 0,
    },
    {
      assistance: {
        kind: 'hint-assisted',
        issueId: 'a'.repeat(64),
        hintVersion: 'coaching-v1',
        receiptIds: ['h-demo-1'],
      },
      questionId: 'java-db-conc-03',
      questionText: '数据库悲观锁与乐观锁版本号机制在扣减库存场景如何选型？',
      answerId: 'demo-ans-3',
      status: 'scored',
      reason: null,
      rubricVersion: 'rubric-db@1.0',
      scope: 'technical-content',
      semanticSupport: 'not_verified',
      normalizedScore: 0.56,
      evidenceMode: 'offline-fixture',
      strengths: ['尝试区分竞争频率并提及重试验证思路'],
      improvements: ['使用了 1 次战术提示；仍缺 ABA 问题与热点行锁升级导致的连接池枯竭分析'],
      feedbackStatus: 'draft-unverified',
      withheldFeedbackCount: 0,
      criteria: [
        { id: 'c5', label: '乐观锁冲突退化边界', dimension: 'logic', score: 0.56, maxScore: 1, action: null },
        { id: 'c6', label: '并发安全与连接边界', dimension: 'communication', score: 0.7, maxScore: 1, action: null },
      ],
      evidence: [
        { id: 'ev-demo-3', answerId: 'demo-ans-3', start: 0, end: 18, excerpt: DEMO_ANSWER_3_TEXT.slice(0, 18), truncated: true },
      ],
      evidenceOmitted: 0,
    },
    {
      questionId: 'java-jvm-zgc-04',
      questionText: '请解释 ZGC 染色指针与读屏障如何在亚毫秒停顿下维持并发转移安全性？',
      answerId: 'demo-ans-4',
      status: 'abstained',
      reason: 'evidence_insufficient',
      rubricVersion: 'rubric-jvm@1.0',
      scope: 'technical-content',
      semanticSupport: 'not_verified',
      normalizedScore: null,
      evidenceMode: 'offline-fixture',
      strengths: [],
      improvements: [],
      feedbackStatus: 'not-scored',
      withheldFeedbackCount: 0,
      criteria: [],
      evidence: [],
      evidenceOmitted: 0,
    },
  ],
};

const DEMO_JAVA_REPORT: LocalReportView = {
  presentationVersion: 1,
  sessionId: JAVA_REPORT_SESSION,
  revision: 6,
  generatedAt: NOW - DAY,
  policyVersion: 'local-v4-java-backend',
  aggregation: 'per-answer-only',
  evidenceMode: 'offline-fixture',
  coverage: { totalAnswers: 4, scoredAnswers: 3, unscoredAnswers: 1 },
  skills: [
    { skillId: 'java-jvm', label: 'Java 与 JVM', mastery: 0.82, confidence: 0.78 },
    { skillId: 'java-concurrency', label: 'Java 并发', mastery: 0.76, confidence: 0.72 },
    { skillId: 'spring-transactions', label: 'Spring 与事务', mastery: 0.88, confidence: 0.84 },
    { skillId: 'database-concurrency', label: '数据库与并发', mastery: 0.52, confidence: 0.6 },
    { skillId: 'cache-distributed', label: '缓存与分布式', mastery: 0.74, confidence: 0.68 },
    { skillId: 'project-design', label: '项目设计', mastery: 0.68, confidence: 0.64 },
  ],
  answers: DEMO_JAVA_ANSWERS.items.filter((a) => a.status === 'scored'),
  answerPage: { offset: 0, limit: 5, total: 3, nextOffset: null },
  studyPlan: [
    {
      skillId: 'database-concurrency',
      label: '数据库与并发',
      minutes: 20,
      actions: ['梳理热点行竞争下乐观锁自旋上限与降级队列方案', '完成 1 题未见题变式复测'],
    },
    {
      skillId: 'project-design',
      label: '项目设计',
      minutes: 15,
      actions: ['按 STAR 框架补充限流阈值选择与压测验证指标'],
    },
  ],
  unscoredAnswers: [{ questionId: 'java-jvm-zgc-04', reason: 'honest_abstention' }],
  warnings: ['当前处于只读模拟演示视角（DEMO），所有演示数据与真实 SQLite 严格隔离，未进行任何真机写入。'],
  expression: { status: 'not_evaluated', summary: ['本次文本演练未上传确认音频，表达评估保持为 not_evaluated'] },
};

const DEMO_SESSIONS: LocalSessionView[] = [
  {
    presentationVersion: 1,
    viewKind: 'summary',
    sessionId: JAVA_REPORT_SESSION,
    roleId: 'java-backend',
    revision: 6,
    phase: 'completed',
    startedAt: NOW - DAY,
    deadlineAt: NOW - DAY + 20 * 60_000,
    hasReport: true,
    mode: 'offline-fixture',
    authorizationStatus: 'not-required',
    question: null,
    submittedCount: 4,
    scoredCount: 3,
    unscoredCount: 1,
    needsClarification: false,
    clarification: null,
    lastAnswer: null,
    answeredCount: 4,
    priorEvidenceCount: 2,
    report: null,
    lastOperation: null,
  },
  {
    presentationVersion: 1,
    viewKind: 'summary',
    sessionId: JAVA_BOSS_SESSION,
    roleId: 'java-backend',
    revision: 5,
    phase: 'completed',
    startedAt: NOW - 2 * DAY,
    deadlineAt: NOW - 2 * DAY + 15 * 60_000,
    hasReport: true,
    mode: 'offline-fixture',
    authorizationStatus: 'not-required',
    question: null,
    submittedCount: 4,
    scoredCount: 4,
    unscoredCount: 0,
    needsClarification: false,
    clarification: null,
    lastAnswer: null,
    answeredCount: 4,
    priorEvidenceCount: 0,
    report: null,
    lastOperation: null,
  },
];

function buildDemoProfile(roleId: RoleId): LocalProfileView {
  if (roleId === 'java-backend') {
    return {
      presentationVersion: 1,
      roleId,
      catalogVersion: 'role-catalog-v1',
      generatedAt: NOW,
      memoryVersion: 4,
      sourceDigest: 'a'.repeat(64),
      mainSkills: [
        { skillId: 'java-jvm', label: 'Java 与 JVM', category: 'main', mastery: 0.82, confidence: 0.78, independentQuestions: 3, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
        { skillId: 'java-concurrency', label: 'Java 并发', category: 'main', mastery: 0.76, confidence: 0.72, independentQuestions: 2, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
        { skillId: 'spring-transactions', label: 'Spring 与事务', category: 'main', mastery: 0.88, confidence: 0.84, independentQuestions: 3, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
        { skillId: 'database-concurrency', label: '数据库与并发', category: 'main', mastery: 0.52, confidence: 0.6, independentQuestions: 1, assistedExcludedCount: 1, incompatibleExcludedCount: 0 },
        { skillId: 'cache-distributed', label: '缓存与分布式', category: 'main', mastery: 0.74, confidence: 0.68, independentQuestions: 2, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
        { skillId: 'project-design', label: '项目设计', category: 'main', mastery: 0.68, confidence: 0.64, independentQuestions: 1, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      ],
      behavioralSkills: [
        { skillId: 'collaboration', label: '协作与沟通表达', category: 'behavioral', mastery: 0.79, confidence: 0.7, independentQuestions: 2, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      ],
      growthPage: { offset: 0, limit: 20, total: 2, nextOffset: null },
      growthPoints: [
        {
          sessionId: JAVA_BOSS_SESSION,
          endedAt: NOW - 2 * DAY + 900_000,
          policyVersion: 'local-v4-java-backend',
          evidenceMode: 'offline-fixture',
          scoredAnswers: 4,
          independentQuestions: 4,
          rubricScope: 'technical-content',
          skillScores: [{ skillId: 'java-jvm', label: 'Java 与 JVM', averageScore: 0.72, rubricVersions: ['rubric-jvm@1.0'], assistedCount: 0 }],
        },
        {
          sessionId: JAVA_REPORT_SESSION,
          endedAt: NOW - DAY + 1_100_000,
          policyVersion: 'local-v4-java-backend',
          evidenceMode: 'offline-fixture',
          scoredAnswers: 3,
          independentQuestions: 2,
          rubricScope: 'technical-content',
          skillScores: [{ skillId: 'spring-transactions', label: 'Spring 与事务', averageScore: 0.81, rubricVersions: ['rubric-spring-tx@1.0'], assistedCount: 1 }],
        },
      ],
      warnings: ['当前展示只读模拟演示档案（DEMO），不会影响或写入你的本地真实 SQLite。'],
    };
  }
  return {
    presentationVersion: 1,
    roleId,
    catalogVersion: 'role-catalog-v1',
    generatedAt: NOW,
    memoryVersion: 1,
    sourceDigest: 'b'.repeat(64),
    mainSkills: [
      { skillId: 'javascript', label: 'JavaScript / TypeScript', category: 'main', mastery: 0.78, confidence: 0.65, independentQuestions: 1, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      { skillId: 'browser-network', label: '浏览器与网络', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      { skillId: 'react', label: 'React 原理与实践', category: 'main', mastery: 0.66, confidence: 0.58, independentQuestions: 1, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      { skillId: 'async-state', label: '异步与状态管理', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      { skillId: 'performance-accessibility', label: '性能与可访问性', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
      { skillId: 'project-design', label: '项目设计', category: 'main', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
    ],
    behavioralSkills: [
      { skillId: 'collaboration', label: '协作与沟通表达', category: 'behavioral', mastery: null, confidence: 0, independentQuestions: 0, assistedExcludedCount: 0, incompatibleExcludedCount: 0 },
    ],
    growthPage: { offset: 0, limit: 20, total: 0, nextOffset: null },
    growthPoints: [],
    warnings: ['当前展示只读模拟演示档案（DEMO），非真实成绩。'],
  };
}

export function createInitialDemoMeta(): RpgMeta {
  let meta = createDefaultRpgMeta();
  meta = {
    ...meta,
    nickname: '深潜示例号 (DEMO)',
    schoolLabel: '示例高校 · 软件工程',
    equippedTitleId: 'high-precision',
    sessionTags: {
      [JAVA_BOSS_SESSION]: {
        kind: 'campaign',
        chapterId: 'java-backend:ch1',
        title: 'CH.01 浅层唤醒 · 摸底初筛',
        hintsDisabled: false,
        createdAt: NOW - 2 * DAY,
      },
      [JAVA_REPORT_SESSION]: {
        kind: 'arena-standard',
        chapterId: 'java-backend:ch2',
        title: '多线程与并发挑战周 [禁提示]',
        hintsDisabled: true,
        createdAt: NOW - DAY,
      },
    },
  };
  meta = applyCoinEarn(meta, { eventId: 'demo-ev-1', delta: 30, reason: '首次完成 Java 后端能力诊断', timestamp: NOW - 2 * DAY }, NOW - 2 * DAY).meta;
  meta = applyCoinEarn(meta, { eventId: 'demo-ev-2', delta: 50, reason: '完成 CH.01 摸底初筛战报', timestamp: NOW - 2 * DAY }, NOW - 2 * DAY).meta;
  meta = applyCoinEarn(meta, { eventId: 'demo-ev-3', delta: 50, reason: '完成标准竞技挑战局战报', timestamp: NOW - DAY }, NOW - DAY).meta;
  meta = applyCoinEarn(meta, { eventId: 'demo-ev-4', delta: 30, reason: '完成无提示标准竞技挑战', timestamp: NOW - DAY }, NOW - DAY).meta;
  meta = applyCoinEarn(meta, { eventId: 'demo-ev-5', delta: 30, reason: '完成修炼并经宿主核验复测通过', timestamp: NOW - DAY }, NOW - DAY).meta;
  return meta;
}

export function createDemoShowcaseBridge(fallbackBridge: DesktopBridge): DesktopBridge {
  let demoMeta = createInitialDemoMeta();

  const readOnlyErr = <T>(): Promise<{ ok: false; code: string; message: string }> =>
    Promise.resolve({
      ok: false,
      code: 'DEMO_READ_ONLY',
      message: '当前处于「只读模拟演示视角 (DEMO)」，请先退出演示视角后再用真实账号操作落库。',
    });

  return {
    getVersion: async () => '0.1.0-demo-showcase',
    getRuntimeStatus: async () => ({
      ok: true,
      data: {
        connected: false,
        profileSchemaVersion: 4,
        capabilities: ['demo-read-only-showcase'],
        accountKey: 'demo-showcase-readonly',
        sidecarMode: 'dev',
        status: { executionStarts: 2, modelHttpAttempts: 0, speechHttpAttempts: 0, unknownAttempts: 0, sessions: 2, profileVersion: 4 },
      },
    }),
    restartAgent: readOnlyErr,
    getDiagnostics: async () => ({ ok: true, data: { schemaVersion: 1, events: [], discarded: 0 } }),
    onJobEvent: () => () => undefined,
    listRoles: () => fallbackBridge.listRoles(),
    listSessions: async () => ({ ok: true, data: DEMO_SESSIONS }),
    getSession: async (id) => {
      const found = DEMO_SESSIONS.find((s) => s.sessionId === id);
      return found ? { ok: true, data: found } : { ok: false, code: 'NOT_FOUND', message: '示例会话不存在。' };
    },
    createSession: readOnlyErr,
    nextQuestion: readOnlyErr,
    submitAnswer: readOnlyErr,
    completeSession: readOnlyErr,
    getAnswerPage: async () => ({ ok: true, data: DEMO_JAVA_ANSWERS }),
    getReport: async () => ({ ok: true, data: DEMO_JAVA_REPORT }),
    getJob: readOnlyErr,
    cancelJob: readOnlyErr,
    getJobEvents: async () => ({ ok: true, data: [] }),
    waitForJob: readOnlyErr,
    getHintStatus: async () => ({
      ok: true,
      data: { available: false, reason: 'NO_CURRENT_QUESTION', issueId: null, used: null, remaining: null },
    }),
    requestHint: readOnlyErr,
    getProfile: async ({ roleId }) => ({ ok: true, data: buildDemoProfile(roleId) }),
    getPracticeRecommendations: async ({ roleId }) => ({
      ok: true,
      data: {
        presentationVersion: 1,
        roleId,
        generatedAt: NOW,
        memoryVersion: 4,
        sourceDigest: 'c'.repeat(64),
        learningProgressAvailable: true,
        goals: [
          {
            skillId: 'database-concurrency',
            label: '数据库与并发',
            mastery: 0.52,
            confidence: 0.6,
            priority: 0.9,
            reason: 'weak_evidence',
            action: '围绕乐观锁与热点行竞态边界做未见题变式复测。',
            learningStatus: 'in_progress',
          },
          {
            skillId: 'project-design',
            label: '项目设计',
            mastery: 0.68,
            confidence: 0.64,
            priority: 0.72,
            reason: 'uncertain_evidence',
            action: '补充限流与兜底降级真实指标以提升独立置信度。',
            learningStatus: 'not_started',
          },
        ],
        resources: [],
        warnings: ['演示视角：当前示例资源与题目状态保持未正式审核（draft）。'],
      },
    }),
    listReflections: async ({ roleId }) => ({
      ok: true,
      data: {
        presentationVersion: 1,
        roleId,
        generatedAt: NOW,
        sourceDigest: 'd'.repeat(64),
        deploymentStatus: 'not_published',
        calibration: { status: 'unavailable', mae: null, minimumPairs: 8, minimumStudents: 2, reason: '单机演示数据不包含跨学生配对校准样本。' },
        page: { offset: 0, limit: 20, total: 0, nextOffset: null },
        items: [],
      },
    }),
    getLearningStatus: async (roleId) => ({
      ok: true,
      data: {
        available: true,
        reason: null,
        xp: {
          totalXp: roleId === 'java-backend' ? 1650 : 320,
          level: roleId === 'java-backend' ? 4 : 1,
          completedInterviews: roleId === 'java-backend' ? 2 : 0,
          verifiedLearnings: roleId === 'java-backend' ? 1 : 0,
          completedRetests: roleId === 'java-backend' ? 1 : 0,
        },
        assignments:
          roleId === 'java-backend'
            ? [
                {
                  assignmentId: 'demo-assign-1',
                  roleId: 'java-backend',
                  skillId: 'database-concurrency',
                  version: 2,
                  dataMode: 'synthetic',
                  summary: {
                    status: 'verified_complete',
                    verifiedExerciseIds: ['drill-db-1'],
                    requiredExercises: 1,
                    verifiedCompleteAt: NOW - DAY,
                  },
                  predictionId: 'pred-demo-1',
                  sourceSessionId: JAVA_REPORT_SESSION,
                  sourceAnswerId: 'demo-ans-3',
                  validUntil: NOW + 5 * DAY,
                  retestPair: null,
                },
                {
                  assignmentId: 'demo-assign-2',
                  roleId: 'java-backend',
                  skillId: 'project-design',
                  version: 1,
                  dataMode: 'synthetic',
                  summary: {
                    status: 'in_progress',
                    verifiedExerciseIds: [],
                    requiredExercises: 1,
                    verifiedCompleteAt: null,
                  },
                  predictionId: 'pred-demo-2',
                  sourceSessionId: JAVA_REPORT_SESSION,
                  sourceAnswerId: 'demo-ans-2',
                  validUntil: NOW + 6 * DAY,
                  retestPair: null,
                },
              ]
            : [],
      },
    }),
    listLearningCandidates: async (): Promise<{ ok: true; data: LearningSourceCandidate[] }> => ({
      ok: true,
      data: [
        {
          sessionId: JAVA_REPORT_SESSION,
          answerId: 'demo-ans-2',
          questionId: 'java-cache-02',
          skillId: 'cache-distributed',
          skillLabel: '缓存与分布式',
          normalizedScore: 0.74,
          observedAt: NOW - DAY,
        },
      ],
    }),
    createLearningAssignment: readOnlyErr,
    recordLearningEvent: readOnlyErr,
    planLearningRetest: readOnlyErr,
    pairLearningRetest: readOnlyErr,
    getExperimentStatus: async () => ({
      ok: true,
      data: { available: false, reason: 'EXPERIMENT_STORAGE_UNAVAILABLE', deploymentStatus: 'not_published', experiments: [] },
    }),
    evaluateExperiment: readOnlyErr,
    rollbackExperiment: readOnlyErr,
    authorizeLive: readOnlyErr,
    revokeLive: readOnlyErr,
    getLiveBudget: readOnlyErr,
    uploadSpeechWav: readOnlyErr,
    startAsr: readOnlyErr,
    getSpeechTask: readOnlyErr,
    confirmSpeech: readOnlyErr,
    retrySpeechAnswer: readOnlyErr,
    startTts: readOnlyErr,
    readTtsAudio: readOnlyErr,
    releaseSpeechAudio: readOnlyErr,
    authorizeSpeech: readOnlyErr,
    revokeSpeech: readOnlyErr,
    getSpeechBudget: readOnlyErr,
    isVaultAvailable: async () => ({ ok: true, data: { available: false } }),
    listCredentials: async () => ({ ok: true, data: [] }),
    saveCredential: readOnlyErr,
    deleteCredential: readOnlyErr,
    getApiHealth: readOnlyErr,
    getAccountState: async () => ({ ok: true, data: { connected: false, apiUrl: 'http://127.0.0.1:3100', user: null, tokenExpiresAt: null } }),
    setApiUrl: readOnlyErr,
    login: readOnlyErr,
    refreshAuth: readOnlyErr,
    logout: readOnlyErr,
    getLatestContentRelease: readOnlyErr,
    submitFeedback: readOnlyErr,
    pickAndVerifyContentPack: readOnlyErr,
    getRpgMeta: async () => ({ ok: true, data: demoMeta }),
    updateRpgPrefs: async (rawPatch) => {
      const patch = RpgPrefsPatchSchema.parse(rawPatch);
      demoMeta = {
        ...demoMeta,
        ...(patch.auditMode !== undefined ? { auditMode: patch.auditMode } : {}),
        ...(patch.sfxEnabled !== undefined ? { sfxEnabled: patch.sfxEnabled } : {}),
        ...(patch.equippedTitleId !== undefined ? { equippedTitleId: patch.equippedTitleId } : {}),
        ...(patch.optOutPublicRank !== undefined ? { optOutPublicRank: patch.optOutPublicRank } : {}),
      };
      return { ok: true, data: demoMeta };
    },
    tagSession: readOnlyErr,
    grantCoins: readOnlyErr,
    redeemCoins: async (input) => {
      const res = applyCoinRedeem(demoMeta, input, NOW);
      if (!res.ok) return { ok: false, code: res.code, message: res.message };
      return { ok: false, code: 'DEMO_READ_ONLY', message: 'DEMO 演示视角仅作预览，兑换请切回真实账号执行。' };
    },
  };
}
