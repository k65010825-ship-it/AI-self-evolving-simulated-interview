import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import type { LocalAnswerView } from '../../../../../packages/contracts/src/local-presentation.ts';
import type {
  DesktopBridge,
  LocalLearningStatusView,
  LocalSessionView,
  RpgMeta,
} from '../../shared/bridge.ts';

export type AbyssVisualPageId =
  | 'report'
  | 'history'
  | 'growth'
  | 'lab'
  | 'tasks'
  | 'arena'
  | 'rewards';

export const VISUAL_PAGE_META: Record<
  AbyssVisualPageId,
  { src: string; eventType: string; renderFn: string; title: string }
> = {
  report: {
    src: './abyss-pages/02_report.html',
    eventType: 'ABYSS_REPORT_DATA',
    renderFn: 'renderAbyssReport',
    title: '面试战报',
  },
  history: {
    src: './abyss-pages/03_history.html',
    eventType: 'ABYSS_HISTORY_DATA',
    renderFn: 'renderAbyssHistory',
    title: '历史档案',
  },
  growth: {
    src: './abyss-pages/04_growth.html',
    eventType: 'ABYSS_GROWTH_DATA',
    renderFn: 'renderAbyssGrowth',
    title: '成长档案',
  },
  lab: {
    src: './abyss-pages/05_lab.html',
    eventType: 'ABYSS_LAB_DATA',
    renderFn: 'renderAbyssLab',
    title: '进化实验室',
  },
  tasks: {
    src: './abyss-pages/06_training.html',
    eventType: 'ABYSS_TASKS_DATA',
    renderFn: 'renderAbyssTasks',
    title: '修炼任务',
  },
  arena: {
    src: './abyss-pages/07_arena.html',
    eventType: 'ABYSS_ARENA_DATA',
    renderFn: 'renderAbyssArena',
    title: '竞技大厅',
  },
  rewards: {
    src: './abyss-pages/08_rewards.html',
    eventType: 'ABYSS_REWARDS_DATA',
    renderFn: 'renderAbyssRewards',
    title: '奖励中心',
  },
};

export const REWARD_CATALOG_MAP: Record<
  string,
  { title: string; cost: number; roleId: RoleId; skillId?: string }
> = {
  concurrent: {
    title: 'Java 并发强化训练',
    cost: 100,
    roleId: 'java-backend',
    skillId: 'java-concurrency',
  },
  frontend: {
    title: 'Web 工程化专项',
    cost: 100,
    roleId: 'web-frontend',
    skillId: 'performance-accessibility',
  },
  project: {
    title: '项目表达专项',
    cost: 150,
    roleId: 'java-backend',
    skillId: 'project-design',
  },
  pressure: {
    title: '高压面试训练',
    cost: 200,
    roleId: 'java-backend',
  },
};

export interface VisualAnswerItem {
  q: string;
  text: string;
  skill: string;
  hints: number;
  hintsUsed: number;
  score: string | null;
}

export interface VisualSessionRecord {
  id: string;
  role: 'java' | 'web';
  time: number;
  finished: number;
  createdAt: number;
  hintTotal: number;
  answers: VisualAnswerItem[];
}

export interface VisualLocalExtension {
  tasks: Record<number, boolean>;
  completedOrders: Record<string, { done: boolean; answer: string; finish: number }>;
  pendingMatches: {
    id: string;
    opponent: string;
    opponentScore: number;
    role: 'java' | 'web';
    status: 'pending' | 'complete';
    created: number;
    delta: number;
  }[];
}

export interface VisualPayloadBundle {
  report: VisualSessionRecord | null;
  history: VisualSessionRecord[];
  growth: {
    main: { history: VisualSessionRecord[]; tasks: Record<number, boolean> };
    arena: VisualArenaState;
  };
  lab: { history: VisualSessionRecord[]; tasks: Record<number, boolean> };
  tasks: {
    main: { history: VisualSessionRecord[]; tasks: Record<number, boolean> };
    arena: VisualArenaState;
  };
  arena: VisualArenaState;
  rewards: VisualArenaState;
}

export interface VisualArenaState {
  coins: number;
  xp: number;
  transactions: { id: string; delta: number; label: string; date: string }[];
  orders: { id: string; item: string; created: number; done: boolean; answer?: string; finish?: number }[];
  matches: {
    id: string;
    opponent: string;
    opponentScore: number;
    role: 'java' | 'web';
    status: 'pending' | 'complete';
    created: number;
    delta: number;
    userScore?: number;
    won?: boolean;
  }[];
  claims: string[];
  skillRuns: unknown[];
  selectedRole: 'java' | 'web';
  board: 'season';
  arenaTab: 'challenge';
  selectedMatch: string | null;
}

const EXT_STORAGE_PREFIX = 'abyss-visual-local-ext:';
const LEGACY_MAIN_KEY = 'abyss-p3-inspired-demo-v1';
const LEGACY_ARENA_KEY = 'abyss-arena-design-v1';

export function readVisualExtension(accountKey: string): VisualLocalExtension {
  try {
    const raw = window.localStorage.getItem(`${EXT_STORAGE_PREFIX}${accountKey}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VisualLocalExtension>;
      return {
        tasks: parsed.tasks && typeof parsed.tasks === 'object' ? parsed.tasks : {},
        completedOrders:
          parsed.completedOrders && typeof parsed.completedOrders === 'object'
            ? parsed.completedOrders
            : {},
        pendingMatches: Array.isArray(parsed.pendingMatches) ? parsed.pendingMatches : [],
      };
    }
  } catch {
    // Ignore storage read failure.
  }
  return { tasks: {}, completedOrders: {}, pendingMatches: [] };
}

export function writeVisualExtension(accountKey: string, ext: VisualLocalExtension): void {
  try {
    window.localStorage.setItem(`${EXT_STORAGE_PREFIX}${accountKey}`, JSON.stringify(ext));
  } catch {
    // Ignore storage quota failure.
  }
}

export function recordVisualTaskCompletion(
  accountKey: string,
  orderId: string,
  answer = '',
): void {
  const ext = readVisualExtension(accountKey);
  ext.completedOrders[orderId] = {
    done: true,
    answer,
    finish: Date.now(),
  };
  writeVisualExtension(accountKey, ext);
}

export function syncCoreChecklistFromIframe(accountKey: string): void {
  try {
    const raw = window.localStorage.getItem(LEGACY_MAIN_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tasks?: Record<number, boolean> };
    if (parsed.tasks && typeof parsed.tasks === 'object') {
      const ext = readVisualExtension(accountKey);
      ext.tasks = parsed.tasks;
      writeVisualExtension(accountKey, ext);
    }
  } catch {
    // Ignore storage read failure.
  }
}

export function mirrorVisualDataToLocalStorage(bundle: VisualPayloadBundle): void {
  try {
    window.localStorage.setItem(LEGACY_MAIN_KEY, JSON.stringify(bundle.lab));
    window.localStorage.setItem(LEGACY_ARENA_KEY, JSON.stringify(bundle.arena));
  } catch {
    // Ignore storage quota errors.
  }
}

function toVisualRole(roleId: RoleId): 'java' | 'web' {
  return roleId === 'java-backend' ? 'java' : 'web';
}

function formatAnswerText(ans: LocalAnswerView): string {
  const parts: string[] = [];
  if (ans.evidence.length > 0) {
    const quotes = ans.evidence.map((e) => e.excerpt).join(' / ');
    parts.push(`回答证据摘录：${quotes}`);
  }
  if (ans.strengths.length > 0) {
    parts.push(`亮点：${ans.strengths.join('；')}`);
  }
  if (ans.improvements.length > 0) {
    parts.push(`改进建议：${ans.improvements.join('；')}`);
  }
  if (parts.length === 0) {
    if (ans.status === 'needs_clarification') {
      return '该题处于追问澄清态，尚未完成最终评分。';
    }
    if (ans.status === 'abstained') {
      return `系统保守弃权（${ans.reason ?? 'evidence_insufficient'}），未计入正式分数。`;
    }
    return '已记录本题作答（详见完整工作台详情）。';
  }
  return parts.join('\n');
}

function formatAnswerScore(ans: LocalAnswerView): string | null {
  if (ans.normalizedScore === null) return null;
  const pct = Math.round(ans.normalizedScore * 100);
  const tag =
    ans.evidenceMode === 'live-model'
      ? '在线模型·未人工核验'
      : ans.evidenceMode === 'offline-fixture'
        ? '离线确定性基线'
        : '未验证';
  return `${pct} / 100（${tag}）`;
}

function toVisualAnswer(ans: LocalAnswerView): VisualAnswerItem {
  const hintsUsed = ans.assistance?.receiptIds.length ?? 0;
  const skill =
    ans.criteria[0]?.label ??
    (ans.scope === 'behavioral-content' ? '行为与沟通' : ans.rubricVersion);
  return {
    q: ans.questionText,
    text: formatAnswerText(ans),
    skill,
    hints: hintsUsed,
    hintsUsed,
    score: formatAnswerScore(ans),
  };
}

async function fetchAllAnswersForSession(
  bridge: DesktopBridge,
  sessionId: string,
): Promise<LocalAnswerView[]> {
  const collected: LocalAnswerView[] = [];
  let offset: number | undefined = 0;
  let guard = 0;
  while (offset !== undefined && guard < 10) {
    guard += 1;
    const res = await bridge.getAnswerPage(sessionId, { offset, limit: 5 });
    if (!res.ok) break;
    collected.push(...res.data.items);
    offset = res.data.nextOffset ?? undefined;
  }
  return collected;
}

export async function loadVisualPayloads(
  bridge: DesktopBridge,
  params: {
    accountKey: string;
    sessions: LocalSessionView[];
    activeReportId: string | null;
    rpgMeta: RpgMeta;
    learningStatus: Partial<Record<RoleId, LocalLearningStatusView>>;
    selectedRole?: RoleId;
  },
): Promise<VisualPayloadBundle> {
  const ext = readVisualExtension(params.accountKey);
  const sortedSessions = [...params.sessions].sort((a, b) => b.startedAt - a.startedAt);
  const targetSessions = sortedSessions.slice(0, 12);

  const answersBySession = new Map<string, LocalAnswerView[]>();
  await Promise.all(
    targetSessions.map(async (session) => {
      if (session.answeredCount === 0 && !session.hasReport) {
        answersBySession.set(session.sessionId, []);
        return;
      }
      const items = await fetchAllAnswersForSession(bridge, session.sessionId);
      answersBySession.set(session.sessionId, items);
    }),
  );

  const historyRecords: VisualSessionRecord[] = targetSessions.map((session) => {
    const items = answersBySession.get(session.sessionId) ?? [];
    const visualAnswers = items.map(toVisualAnswer);
    const hintTotal = visualAnswers.reduce((sum, item) => sum + item.hintsUsed, 0);
    return {
      id: session.sessionId,
      role: toVisualRole(session.roleId),
      time: session.startedAt,
      finished: session.report?.generatedAt ?? session.startedAt,
      createdAt: session.startedAt,
      hintTotal,
      answers: visualAnswers,
    };
  });

  // Resolve report session specifically (prefer activeReportId, otherwise latest completed session with report)
  let reportRecord: VisualSessionRecord | null = null;
  const preferredReportId =
    params.activeReportId ??
    sortedSessions.find((s) => s.hasReport)?.sessionId ??
    sortedSessions[0]?.sessionId ??
    null;

  if (preferredReportId) {
    const existing = historyRecords.find((r) => r.id === preferredReportId);
    if (existing && existing.answers.length > 0) {
      reportRecord = existing;
    } else {
      const [repRes, ansItems, sesRes] = await Promise.all([
        bridge.getReport(preferredReportId, { offset: 0, limit: 5 }),
        fetchAllAnswersForSession(bridge, preferredReportId),
        bridge.getSession(preferredReportId),
      ]);
      const fallbackRole: RoleId = sesRes.ok ? sesRes.data.roleId : 'java-backend';
      const fallbackStarted = sesRes.ok ? sesRes.data.startedAt : Date.now();
      const sourceItems =
        ansItems.length > 0 ? ansItems : repRes.ok && repRes.data ? repRes.data.answers : [];
      const visualAnswers = sourceItems.map(toVisualAnswer);
      const hintTotal = visualAnswers.reduce((sum, item) => sum + item.hintsUsed, 0);
      reportRecord = {
        id: preferredReportId,
        role: toVisualRole(fallbackRole),
        time: fallbackStarted,
        finished: repRes.ok && repRes.data ? repRes.data.generatedAt : fallbackStarted,
        createdAt: fallbackStarted,
        hintTotal,
        answers: visualAnswers,
      };
    }
  }

  const javaXp = params.learningStatus['java-backend']?.available
    ? params.learningStatus['java-backend'].xp.totalXp
    : 0;
  const webXp = params.learningStatus['web-frontend']?.available
    ? params.learningStatus['web-frontend'].xp.totalXp
    : 0;
  const completedOrderCount = Object.values(ext.completedOrders).filter((o) => o.done).length;
  const totalXp = javaXp + webXp + completedOrderCount * 20;

  const orders = [...params.rpgMeta.rewardOrders]
    .reverse()
    .map((order) => {
      const doneMeta = ext.completedOrders[order.id];
      return {
        id: order.id,
        item: order.rewardId,
        created: order.createdAt,
        done: Boolean(doneMeta?.done),
        ...(doneMeta?.answer !== undefined ? { answer: doneMeta.answer } : {}),
        ...(doneMeta?.finish !== undefined ? { finish: doneMeta.finish } : {}),
      };
    });

  const transactions = [...params.rpgMeta.coinLedger]
    .reverse()
    .map((tx) => ({
      id: tx.id,
      delta: tx.delta,
      label: tx.reason,
      date: tx.dayKey,
    }));

  const arenaMatches: VisualArenaState['matches'] = sortedSessions
    .filter((s) => params.rpgMeta.sessionTags[s.sessionId]?.kind === 'arena-standard')
    .map((s) => {
      const tag = params.rpgMeta.sessionTags[s.sessionId]!;
      const items = answersBySession.get(s.sessionId) ?? [];
      const scored = items.filter((a) => a.normalizedScore !== null);
      const userScore = scored.length
        ? Math.round(
            (scored.reduce((acc, a) => acc + (a.normalizedScore ?? 0), 0) / scored.length) * 100,
          )
        : 0;
      const done = s.hasReport || s.phase === 'completed';
      const oppScore = 76;
      const delta = done ? (userScore >= oppScore ? 24 : -10) : 0;
      return {
        id: s.sessionId,
        opponent: tag.title.replace(/^【.*?】\s*/, '').slice(0, 28) || '标准竞技局',
        opponentScore: oppScore,
        role: toVisualRole(s.roleId),
        status: done ? 'complete' : 'pending',
        created: s.startedAt,
        delta,
        ...(done ? { userScore, won: userScore >= oppScore } : {}),
      };
    });

  const arenaState: VisualArenaState = {
    coins: params.rpgMeta.coinsBalance,
    xp: totalXp,
    transactions,
    orders,
    matches: arenaMatches,
    claims: [],
    skillRuns: [],
    selectedRole: params.selectedRole ? toVisualRole(params.selectedRole) : 'java',
    board: 'season',
    arenaTab: 'challenge',
    selectedMatch: null,
  };

  const mainState = {
    history: historyRecords,
    tasks: ext.tasks,
  };

  const bundle: VisualPayloadBundle = {
    report: reportRecord,
    history: historyRecords,
    growth: { main: mainState, arena: arenaState },
    lab: mainState,
    tasks: { main: mainState, arena: arenaState },
    arena: arenaState,
    rewards: arenaState,
  };

  mirrorVisualDataToLocalStorage(bundle);
  return bundle;
}
