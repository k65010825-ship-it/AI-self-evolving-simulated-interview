import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import type {
  LocalAnswerView,
  LocalProfileView,
  LocalReportView,
} from '../../../../../packages/contracts/src/local-presentation.ts';
import type { GrantCoinsInput, LocalLearningStatusView, LocalSessionView, RpgMeta } from '../../shared/bridge.ts';
import { localDayKey } from '../../shared/rpg.ts';

export interface RpgEvidenceInput {
  sessions: LocalSessionView[];
  profiles: Partial<Record<RoleId, LocalProfileView>>;
  learningStatus?: Partial<Record<RoleId, LocalLearningStatusView>>;
  rpgMeta: RpgMeta;
}

export interface CampaignChapter {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  roleId: RoleId;
  practiceMode: 'broad-coverage' | 'weakness-focus';
  pressure: boolean;
  durationMinutes: 15 | 20 | 25;
  goal: string;
  portrait: 'operator' | 'hero-neon';
  unlocked: boolean;
  cleared: boolean;
  clearCriteria: string;
  briefingLines: { speaker: 'ASTRA' | 'ABYSS BOSS'; text: string }[];
}

export interface WeeklyChallenge {
  id: string;
  roleId: RoleId;
  weekBadge: string;
  title: string;
  focusSkillId: string;
  focusSkillLabel: string;
  durationMinutes: 15 | 20;
  goal: string;
  summary: string;
  recommendedHintsDisabled: boolean;
}

export interface RewardCatalogItem {
  rewardId: string;
  title: string;
  subtitle: string;
  cost: number;
  kind: 'assignment' | 'session';
  goalPrefix: string;
  durationMinutes: 15 | 20;
  hintsDisabled: boolean;
  badge: string;
}

export interface RankTierInfo {
  id: string;
  name: string;
  minRp: number;
  maxRp: number | null;
  rp: number;
  isPrototype: true;
  breakdown: {
    independentAvg: number | null;
    coveredSkills: number;
    verifiedRetests: number;
    independentCompletedSessions: number;
  };
}

export type SkillStage = 0 | 1 | 2 | 3;

export interface SkillTreeNode {
  skillId: string;
  label: string;
  category: 'main' | 'behavioral';
  stage: SkillStage;
  stageLabel: '未唤醒' | '见习' | '熟练' | '精通';
  mastery: number | null;
  independentQuestions: number;
  assistedExcludedCount: number;
  nextRequirement: string;
}

export interface AchievementDef {
  id: string;
  code: string;
  title: string;
  desc: string;
  rewardHint: string;
}

export interface AchievementState extends AchievementDef {
  unlocked: boolean;
  progressText: string;
}

export interface TitleDef {
  id: string;
  name: string;
  desc: string;
  unlockBy: string;
}

export type CombatVerdict = 'CRITICAL' | 'WEAKNESS_HIT' | 'GRAZE' | 'BREACH' | 'ASSISTED' | 'GUARD';

export interface TurnJudgment {
  verdict: CombatVerdict;
  label: string;
  sublabel: string;
  bossDamage: number;
  nextCombo: number;
  astraLine: string;
  accent: 'cyan' | 'emerald' | 'amber' | 'rose' | 'violet';
}

export interface ReportRankResult {
  grade: 'S' | 'A' | 'B' | 'C' | 'PENDING';
  label: string;
  avgIndependentScore: number | null;
  independentCount: number;
  assistedCount: number;
}

export interface RedactedChallengeCard {
  schema: 'abyss-challenge-card-v1';
  privacyNote: '不含任何原始用户作答正文与真实联系方式';
  createdAt: number;
  challengerNickname: string;
  schoolLabel: string;
  equippedTitle: string;
  roleId: RoleId;
  sessionId: string;
  policyVersion: string;
  grade: ReportRankResult['grade'];
  avgIndependentPercent: number | null;
  scoredAnswers: number;
  independentAnswers: number;
  assistedCount: number;
  hintsDisabled: boolean;
  skills: { skillId: string; label: string; masteryPercent: number | null }[];
  digest: string;
}

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  schoolLabel: string;
  roleId: RoleId;
  rp: number;
  tierName: string;
  streakDays: number;
  isSample: boolean;
  isSelf: boolean;
}

export const RANK_TIERS: { id: string; name: string; minRp: number; maxRp: number | null }[] = [
  { id: 'initiate', name: '见习挑战者', minRp: 0, maxRp: 299 },
  { id: 'bronze', name: '青铜面试官', minRp: 300, maxRp: 599 },
  { id: 'silver', name: '白银精英', minRp: 600, maxRp: 999 },
  { id: 'gold', name: '黄金猎手', minRp: 1000, maxRp: 1499 },
  { id: 'diamond', name: '钻石大师', minRp: 1500, maxRp: 2099 },
  { id: 'abyss-legend', name: '深渊传奇', minRp: 2100, maxRp: null },
];

export const REWARD_CATALOG: RewardCatalogItem[] = [
  {
    rewardId: 'bounty-weakness-card',
    title: '薄弱项强化悬赏卡',
    subtitle: '优先围绕你最近无辅助薄弱回答生成真实修炼任务，暂无候选时直发专项练习局',
    cost: 100,
    kind: 'assignment',
    goalPrefix: '【悬赏强化】围绕历史薄弱技能进行原理与边界补强演练',
    durationMinutes: 15,
    hintsDisabled: false,
    badge: '定向强化',
  },
  {
    rewardId: 'bounty-role-topic',
    title: '岗位深度专题挑战券',
    subtitle: '开启一轮聚焦本岗位高频难点与并发/状态取舍的 20 分钟专题演练',
    cost: 120,
    kind: 'session',
    goalPrefix: '【专题兑换】深度拆解岗位核心底层机制、极端边界与故障恢复',
    durationMinutes: 20,
    hintsDisabled: false,
    badge: '专题突破',
  },
  {
    rewardId: 'bounty-project-star',
    title: 'STAR 项目表达特训券',
    subtitle: '专项训练项目取舍表达、技术选型依据与跨团队协作复盘追问',
    cost: 100,
    kind: 'session',
    goalPrefix: '【项目特训】以 STAR 结构精炼项目难题定位、权衡方案与协作沟通',
    durationMinutes: 15,
    hintsDisabled: false,
    badge: '表达进阶',
  },
  {
    rewardId: 'bounty-arena-sprint',
    title: '禁提示极速冲刺券',
    subtitle: '锁定无提示规则（0 免费提示）的标准竞技演练局，可直接导出脱敏战绩挑战卡',
    cost: 80,
    kind: 'session',
    goalPrefix: '【竞技冲刺】零提示独立作答挑战，检验真实掌握度与稳定性',
    durationMinutes: 15,
    hintsDisabled: true,
    badge: '零提示挑战',
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-dive', code: 'ACH-01', title: '初次深潜', desc: '完成个人首场模拟面试并生成正式战报', rewardHint: '解锁称号「初潜破浪者」' },
  { id: 'unassisted-icebreak', code: 'ACH-02', title: '独立破冰', desc: '在无提示辅助下完成至少 3 道正式评分作答', rewardHint: '奠定独立能力评估基线' },
  { id: 'crit-strike', code: 'ACH-03', title: '深度暴击', desc: '在单题（或平均维度）独立表现达到 85% 及以上', rewardHint: '解锁称号「高精度校准员」' },
  { id: 'honest-guard', code: 'ACH-04', title: '诚实护盾', desc: '触发至少 1 次“未知即弃评（记 null 不强答）”', rewardHint: '坚守反幻觉工程底线' },
  { id: 'combo-master', code: 'ACH-05', title: '三连共鸣', desc: '单场会话完成至少 4 道独立评分回答', rewardHint: '连续输出节奏稳健' },
  { id: 'arena-no-hint', code: 'ACH-06', title: '零提示单挑', desc: '在禁提示竞技规则下完成 1 场标准挑战局', rewardHint: '解锁称号「零提示挑战者」' },
  { id: 'blindspot-slayer', code: 'ACH-07', title: '盲区讨伐者', desc: '完成至少 1 次宿主核验的修炼/未见题复测', rewardHint: '解锁称号「复测校准大师」' },
  { id: 'dual-track', code: 'ACH-08', title: '双岗潜航', desc: '同时在 Java 后端与 Web 前端完成过面试场次', rewardHint: '双栈视角开启' },
  { id: 'pressure-survivor', code: 'ACH-09', title: '深渊幸存者', desc: '完成至少 1 场高压终面 BOSS / 主线第 4 幕', rewardHint: '解锁称号「终渊试炼官」' },
  { id: 'codex-collector', code: 'ACH-10', title: '图鉴行者', desc: '在两岗中累计至少 4 个独立技能获得正式观测', rewardHint: '能力版图成型' },
  { id: 'streak-runner', code: 'ACH-11', title: '深蓝习惯', desc: '连续至少 2 个自然日完成并提交模拟面试', rewardHint: '形成可持续训练惯性' },
  { id: 'role-awakened', code: 'ACH-12', title: '六维全亮', desc: '任意单一岗位的全部 6 项主技能均已有独立评分记录', rewardHint: '解锁称号「深渊全能架构师」' },
];

export const TITLES: TitleDef[] = [
  { id: 'novice-diver', name: '见习深潜员', desc: '进入 ABYSS 的初始身份印记', unlockBy: '默认可用' },
  { id: 'first-wave', name: '初潜破浪者', desc: '完成个人首场正式战报结算', unlockBy: 'ACH-01 初次深潜' },
  { id: 'high-precision', name: '高精度校准员', desc: '独立评估均分曾达 S 级（≥85%）', unlockBy: 'ACH-03 深度暴击' },
  { id: 'no-hint-duelist', name: '零提示挑战者', desc: '脱离提示辅助完成标准竞技演练', unlockBy: 'ACH-06 零提示单挑' },
  { id: 'retest-master', name: '复测校准大师', desc: '经受未见题复测并通过宿主核验', unlockBy: 'ACH-07 盲区讨伐者' },
  { id: 'abyss-survivor', name: '终渊试炼官', desc: '完成终焉深渊高压终面 BOSS 场次', unlockBy: 'ACH-09 深渊幸存者' },
  { id: 'abyss-architect', name: '深渊全能架构师', desc: '点亮单岗全部 6 项核心主技能独立评估', unlockBy: 'ACH-12 六维全亮' },
];

export function getCampaignChapters(roleId: RoleId, evidence: RpgEvidenceInput): CampaignChapter[] {
  const roleLabel = roleId === 'java-backend' ? 'Java 后端' : 'Web 前端';
  const roleCompleted = evidence.sessions.filter((s) => s.roleId === roleId && s.hasReport);
  const profile = evidence.profiles[roleId];
  const learning = evidence.learningStatus?.[roleId];
  const independentCount = profile
    ? profile.mainSkills.reduce((acc, s) => acc + s.independentQuestions, 0) +
      profile.behavioralSkills.reduce((acc, s) => acc + s.independentQuestions, 0)
    : 0;
  const verifiedCount = learning?.available ? learning.xp.verifiedLearnings + learning.xp.completedRetests : 0;

  const hasBossTagClear = roleCompleted.some((s) => {
    const tag = evidence.rpgMeta.sessionTags[s.sessionId];
    return tag?.chapterId === `${roleId}:ch4` || tag?.title.includes('压力');
  });

  const ch1Cleared = roleCompleted.length >= 1;
  const ch2Cleared = roleCompleted.length >= 2 || independentCount >= 3;
  const ch3Cleared = verifiedCount >= 1 || roleCompleted.length >= 3;
  const ch4Cleared = hasBossTagClear;

  return [
    {
      id: `${roleId}:ch1`,
      code: 'CH.01',
      name: '浅层唤醒 · 摸底初筛',
      subtitle: `${roleLabel}广覆盖扫描，建立第一份独立能力基线`,
      roleId,
      practiceMode: 'broad-coverage',
      pressure: false,
      durationMinutes: 15,
      goal: `【主线 CH.01】${roleLabel}广覆盖摸底初筛，建立六大核心技能独立观测基线`,
      portrait: 'operator',
      unlocked: true,
      cleared: ch1Cleared,
      clearCriteria: '完成至少 1 场该岗位面试并结算战报',
      briefingLines: [
        { speaker: 'ASTRA', text: `欢迎接入 ABYSS 深蓝终端，本幕将对你的「${roleLabel}」六大核心维度进行首轮扫描。` },
        { speaker: 'ASTRA', text: '遇到真正未掌握的概念时请坦然触发“诚实护盾（弃评）”，系统不会以 0 分惩罚诚实边界。' },
      ],
    },
    {
      id: `${roleId}:ch2`,
      code: 'CH.02',
      name: '裂缝校准 · 弱点突围',
      subtitle: '锁定薄弱维度与高权重追问，每题保留 2 次免费战术提示',
      roleId,
      practiceMode: 'weakness-focus',
      pressure: false,
      durationMinutes: 20,
      goal: `【主线 CH.02】聚焦${roleLabel}薄弱能力项进行深度追问与边界拆解`,
      portrait: 'operator',
      unlocked: ch1Cleared,
      cleared: ch2Cleared,
      clearCriteria: '完成 2 场面试或累计至少 3 题无辅助独立评分回答',
      briefingLines: [
        { speaker: 'ASTRA', text: '基线信号已对齐！本幕将切换为“薄弱优先”调度策略，直指上一轮暴露的知识裂缝。' },
        { speaker: 'ASTRA', text: '卡壳时可使用右上角的「战术提示」，每题两次永久免费、不扣试炼币（提示作答会与独立分隔离）。' },
      ],
    },
    {
      id: `${roleId}:ch3`,
      code: 'CH.03',
      name: '深海复测 · 讨伐盲区',
      subtitle: '结合修炼任务与未见题复核，证明你不是靠背同一道题拿分',
      roleId,
      practiceMode: 'weakness-focus',
      pressure: false,
      durationMinutes: 20,
      goal: `【主线 CH.03】针对${roleLabel}历史薄弱技能执行未见题变式复测`,
      portrait: 'operator',
      unlocked: ch2Cleared,
      cleared: ch3Cleared,
      clearCriteria: '完成 1 次未见题复测/宿主核验，或累计通关 3 场该岗位面试',
      briefingLines: [
        { speaker: 'ASTRA', text: '在 ABYSS 规则下，背原题不会带来真正成长；建议同步在「05 修炼任务」领一张薄弱项悬赏卡。' },
        { speaker: 'ASTRA', text: '本幕将用同技能未见新题测试你的迁移稳定度，准备好了就按下潜航键。' },
      ],
    },
    {
      id: `${roleId}:ch4`,
      code: 'CH.04',
      name: '终焉深渊 · 压力终面 BOSS',
      subtitle: '开启主控高压追问协议，直面高频连续反问与极端故障场景',
      roleId,
      practiceMode: 'weakness-focus',
      pressure: true,
      durationMinutes: 25,
      goal: `【主线 CH.04 · 压力终面 BOSS】${roleLabel}高并发/极端故障场景高压连续追问考验`,
      portrait: 'hero-neon',
      unlocked: ch3Cleared,
      cleared: ch4Cleared,
      clearCriteria: '完成 1 场开启压力模式（CH.04 终面 BOSS）的正式战报结算',
      briefingLines: [
        { speaker: 'ABYSS BOSS', text: '警告：终焉压力协议已接管。本场将压缩冗余铺垫，直击设计取舍、边界失效与线上止损方案。' },
        { speaker: 'ASTRA', text: '保持结构化节奏（原理 → 边界 → 恢复 → 示例），你一定能在压力追问下守住核心论点！' },
      ],
    },
  ];
}

export function getWeeklyChallenges(roleId: RoleId): WeeklyChallenge[] {
  if (roleId === 'java-backend') {
    return [
      {
        id: 'weekly-java-concurrency',
        roleId: 'java-backend',
        weekBadge: 'WEEKLY · W49',
        title: '多线程与并发挑战周',
        focusSkillId: 'java-concurrency',
        focusSkillLabel: 'Java 并发',
        durationMinutes: 15,
        goal: '【专题周】Java 并发：锁竞争、线程池拒绝策略、JMM 可见性与并发安全边界',
        summary: '围绕线程生命周期、AQS/锁退化与可见性保证开展 15 分钟紧凑对战。',
        recommendedHintsDisabled: true,
      },
      {
        id: 'weekly-java-spring-tx',
        roleId: 'java-backend',
        weekBadge: 'WEEKLY · SPRING',
        title: 'Spring 事务代理边界周',
        focusSkillId: 'spring-transactions',
        focusSkillLabel: 'Spring 与事务',
        durationMinutes: 15,
        goal: '【专题周】Spring 声明式事务失效场景、传播级别与异常回滚边界实战',
        summary: '重点检验自调用失效、受检异常策略及与数据库锁边界的配合。',
        recommendedHintsDisabled: false,
      },
      {
        id: 'weekly-java-cache',
        roleId: 'java-backend',
        weekBadge: 'WEEKLY · CACHE',
        title: '高并发缓存与一致性周',
        focusSkillId: 'cache-distributed',
        focusSkillLabel: '缓存与分布式',
        durationMinutes: 20,
        goal: '【专题周】缓存穿透/雪崩/击穿防护、延时双删边界与分布式锁租约设计',
        summary: '对比降级兜底策略，拆解缓存与 DB 最终一致性的失败恢复链路。',
        recommendedHintsDisabled: true,
      },
    ];
  }
  return [
    {
      id: 'weekly-web-async-react',
      roleId: 'web-frontend',
      weekBadge: 'WEEKLY · W49',
      title: 'React 原理与异步竞态周',
      focusSkillId: 'async-state',
      focusSkillLabel: '异步与状态管理',
      durationMinutes: 15,
      goal: '【专题周】React Effect 清理、异步请求竞态取消、并发调度与状态一致性',
      summary: '聚焦 AbortController 竞态兜底、Hook 闭包陷阱与状态派生原则。',
      recommendedHintsDisabled: true,
    },
    {
      id: 'weekly-web-perf',
      roleId: 'web-frontend',
      weekBadge: 'WEEKLY · PERF',
      title: 'Web 工程化与性能周',
      focusSkillId: 'performance-accessibility',
      focusSkillLabel: '性能与可访问性',
      durationMinutes: 20,
      goal: '【专题周】首屏渲染关键路径、包体积拆解、内存泄漏定位与键盘无障碍',
      summary: '从浏览器渲染管线、长列表与可访问性语义出发量化权衡优化方案。',
      recommendedHintsDisabled: false,
    },
    {
      id: 'weekly-web-js-closure',
      roleId: 'web-frontend',
      weekBadge: 'WEEKLY · JS/TS',
      title: '词法作用域与事件循环周',
      focusSkillId: 'javascript',
      focusSkillLabel: 'JavaScript / TypeScript',
      durationMinutes: 15,
      goal: '【专题周】词法闭包生命周期、微任务/宏任务调度顺序与 TS 类型收窄约束',
      summary: '用具体执行栈和内存保留示例拆解最容易误答的核心底座知识。',
      recommendedHintsDisabled: true,
    },
  ];
}

export function deriveRankTier(evidence: RpgEvidenceInput): RankTierInfo {
  const profiles = Object.values(evidence.profiles).filter((p): p is LocalProfileView => Boolean(p));
  const skillMasteries: number[] = [];
  let coveredSkills = 0;

  for (const p of profiles) {
    for (const s of [...p.mainSkills, ...p.behavioralSkills]) {
      if (s.independentQuestions > 0 && s.mastery !== null) {
        coveredSkills += 1;
        skillMasteries.push(s.mastery);
      }
    }
  }

  const independentAvg =
    skillMasteries.length > 0
      ? skillMasteries.reduce((sum, val) => sum + val, 0) / skillMasteries.length
      : null;

  let verifiedRetests = 0;
  for (const l of Object.values(evidence.learningStatus ?? {})) {
    if (l?.available) {
      verifiedRetests += l.xp.verifiedLearnings + l.xp.completedRetests;
    }
  }

  // Strictly exclude assisted-only answers and Coins; count only completed sessions with >= 1 independent scored answer.
  const independentCompletedSessions = evidence.sessions.filter(
    (s) => s.hasReport && s.scoredCount > 0,
  ).length;

  // Deterministic skill-grounded RP (max ~2400) — never inflates via Coins or assisted answers.
  const masteryPart = independentAvg !== null ? Math.round(independentAvg * 1400) : 0;
  const coveragePart = Math.min(14, coveredSkills) * 45; // up to 630
  const retestPart = Math.min(6, verifiedRetests) * 60; // up to 360
  const sessionPart = Math.min(5, independentCompletedSessions) * 30; // up to 150
  const rp = independentAvg === null && coveredSkills === 0 ? 0 : masteryPart + coveragePart + retestPart + sessionPart;

  let tier = RANK_TIERS[0]!;
  for (const candidate of RANK_TIERS) {
    if (rp >= candidate.minRp) tier = candidate;
  }

  return {
    ...tier,
    rp,
    isPrototype: true,
    breakdown: {
      independentAvg,
      coveredSkills,
      verifiedRetests,
      independentCompletedSessions,
    },
  };
}

export function deriveSkillTree(profile: LocalProfileView | null): SkillTreeNode[] {
  if (!profile) return [];
  const toNode = (s: LocalProfileView['mainSkills'][number] | LocalProfileView['behavioralSkills'][number]): SkillTreeNode => {
    const q = s.independentQuestions;
    const m = s.mastery ?? 0;
    let stage: SkillStage = 0;
    let stageLabel: SkillTreeNode['stageLabel'] = '未唤醒';
    let nextRequirement = '完成 1 道无提示辅助评分作答即可点亮';

    if (q >= 3 && m >= 0.78) {
      stage = 3;
      stageLabel = '精通';
      nextRequirement = '已达最高阶！可在不同未见题场景持续维持稳定度';
    } else if (q >= 2 && m >= 0.6) {
      stage = 2;
      stageLabel = '熟练';
      nextRequirement = `累计 ≥3 题独立作答且独立均分 ≥78% 升至「精通」（当前 ${q} 题 / ${Math.round(m * 100)}%）`;
    } else if (q >= 1) {
      stage = 1;
      stageLabel = '见习';
      nextRequirement = `累计 ≥2 题独立作答且独立均分 ≥60% 升至「熟练」（当前 ${q} 题 / ${Math.round(m * 100)}%）`;
    }

    return {
      skillId: s.skillId,
      label: s.label,
      category: s.category,
      stage,
      stageLabel,
      mastery: s.mastery,
      independentQuestions: s.independentQuestions,
      assistedExcludedCount: s.assistedExcludedCount,
      nextRequirement,
    };
  };
  return [...profile.mainSkills, ...profile.behavioralSkills].map(toNode);
}

export function computeStreakDays(sessions: LocalSessionView[]): number {
  const days = new Set<string>();
  for (const s of sessions) {
    if (s.hasReport || s.submittedCount > 0) {
      days.add(localDayKey(s.startedAt));
    }
  }
  const sorted = [...days].sort((a, b) => b.localeCompare(a));
  if (sorted.length === 0) return 0;
  let streak = 1;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const cur = new Date(`${sorted[i]}T00:00:00Z`).getTime();
    const next = new Date(`${sorted[i + 1]}T00:00:00Z`).getTime();
    if (cur - next === 86400000) streak += 1;
    else break;
  }
  return streak;
}

export function deriveAchievements(evidence: RpgEvidenceInput): AchievementState[] {
  const completed = evidence.sessions.filter((s) => s.hasReport);
  const completedRoles = new Set(completed.map((s) => s.roleId));
  const javaProfile = evidence.profiles['java-backend'];
  const webProfile = evidence.profiles['web-frontend'];
  const allSkills = [
    ...(javaProfile?.mainSkills ?? []),
    ...(javaProfile?.behavioralSkills ?? []),
    ...(webProfile?.mainSkills ?? []),
    ...(webProfile?.behavioralSkills ?? []),
  ];

  const totalIndependentQ = allSkills.reduce((acc, s) => acc + s.independentQuestions, 0);
  const coveredMainSkillsTotal =
    (javaProfile?.mainSkills.filter((s) => s.independentQuestions > 0).length ?? 0) +
    (webProfile?.mainSkills.filter((s) => s.independentQuestions > 0).length ?? 0);
  const maxSkillMastery = allSkills.reduce((mx, s) => (s.mastery !== null && s.mastery > mx ? s.mastery : mx), 0);
  const totalAbstained = evidence.sessions.reduce((acc, s) => acc + s.unscoredCount, 0);
  const maxSingleScored = evidence.sessions.reduce((mx, s) => Math.max(mx, s.scoredCount), 0);

  const arenaCompleted = completed.some((s) => evidence.rpgMeta.sessionTags[s.sessionId]?.hintsDisabled === true);
  const pressureCompleted = completed.some((s) => {
    const tag = evidence.rpgMeta.sessionTags[s.sessionId];
    return tag?.chapterId?.endsWith(':ch4') || tag?.title.includes('压力');
  });

  let verifiedCount = 0;
  for (const l of Object.values(evidence.learningStatus ?? {})) {
    if (l?.available) verifiedCount += l.xp.verifiedLearnings + l.xp.completedRetests;
  }
  const streak = computeStreakDays(evidence.sessions);
  const javaSixLit = (javaProfile?.mainSkills.filter((s) => s.independentQuestions > 0).length ?? 0) === 6;
  const webSixLit = (webProfile?.mainSkills.filter((s) => s.independentQuestions > 0).length ?? 0) === 6;

  const statusMap: Record<string, { unlocked: boolean; progressText: string }> = {
    'first-dive': { unlocked: completed.length >= 1, progressText: `${Math.min(1, completed.length)}/1 场` },
    'unassisted-icebreak': { unlocked: totalIndependentQ >= 3, progressText: `${Math.min(3, totalIndependentQ)}/3 题` },
    'crit-strike': { unlocked: maxSkillMastery >= 0.85, progressText: `最高 ${Math.round(maxSkillMastery * 100)}% / 85%` },
    'honest-guard': { unlocked: totalAbstained >= 1, progressText: `${Math.min(1, totalAbstained)}/1 次弃评` },
    'combo-master': { unlocked: maxSingleScored >= 4, progressText: `单场最多 ${Math.min(4, maxSingleScored)}/4 题` },
    'arena-no-hint': { unlocked: arenaCompleted, progressText: arenaCompleted ? '已达成' : '待完成 1 场禁提示局' },
    'blindspot-slayer': { unlocked: verifiedCount >= 1, progressText: `${Math.min(1, verifiedCount)}/1 次核验` },
    'dual-track': { unlocked: completedRoles.size >= 2, progressText: `${completedRoles.size}/2 岗位` },
    'pressure-survivor': { unlocked: pressureCompleted, progressText: pressureCompleted ? '已通过终面' : '待通关压力局' },
    'codex-collector': { unlocked: coveredMainSkillsTotal >= 4, progressText: `${Math.min(4, coveredMainSkillsTotal)}/4 个技能` },
    'streak-runner': { unlocked: streak >= 2, progressText: `当前连胜 ${streak}/2 天` },
    'role-awakened': {
      unlocked: javaSixLit || webSixLit,
      progressText: javaSixLit || webSixLit ? '6/6 已点亮' : `最多 ${Math.max(javaProfile?.mainSkills.filter((s) => s.independentQuestions > 0).length ?? 0, webProfile?.mainSkills.filter((s) => s.independentQuestions > 0).length ?? 0)}/6`,
    },
  };

  return ACHIEVEMENTS.map((def) => ({
    ...def,
    unlocked: statusMap[def.id]?.unlocked ?? false,
    progressText: statusMap[def.id]?.progressText ?? '',
  }));
}

export function getTitles(unlockedAchievements: AchievementState[]): (TitleDef & { unlocked: boolean })[] {
  const unlockedSet = new Set(unlockedAchievements.filter((a) => a.unlocked).map((a) => a.id));
  const ruleMap: Record<string, boolean> = {
    'novice-diver': true,
    'first-wave': unlockedSet.has('first-dive'),
    'high-precision': unlockedSet.has('crit-strike'),
    'no-hint-duelist': unlockedSet.has('arena-no-hint'),
    'retest-master': unlockedSet.has('blindspot-slayer'),
    'abyss-survivor': unlockedSet.has('pressure-survivor'),
    'abyss-architect': unlockedSet.has('role-awakened'),
  };
  return TITLES.map((t) => ({ ...t, unlocked: ruleMap[t.id] ?? false }));
}

export function judgeTurn(
  lastAnswer: LocalAnswerView | null,
  comboBefore: number,
  opts: { needsClarification: boolean },
): TurnJudgment | null {
  if (!lastAnswer) return null;
  if (opts.needsClarification || lastAnswer.status === 'needs_clarification') {
    return {
      verdict: 'GRAZE',
      label: 'COUNTER // 深度追问',
      sublabel: '保留原回答前缀，需在末尾补充关键约束或示例',
      bossDamage: 4,
      nextCombo: comboBefore,
      astraLine: '你的切入点抓到了方向，但主控要求把边界前提再补实一步——已在上方锁定原回答前缀。',
      accent: 'amber',
    };
  }
  if (lastAnswer.status === 'abstained') {
    return {
      verdict: 'GUARD',
      label: 'HONEST GUARD // 诚实护盾',
      sublabel: '诚实未知记 null，不以 0 分惩罚且已护住数据可信度',
      bossDamage: 6,
      nextCombo: comboBefore,
      astraLine: '干得漂亮！如实承认盲区而非强行编造，已为你触发「诚实护盾」，该题记录为待学习盲区。',
      accent: 'violet',
    };
  }
  if (lastAnswer.assistance) {
    return {
      verdict: 'ASSISTED',
      label: 'TACTICAL ASSIST // 战术支援',
      sublabel: '提示免费且已隔离，不计入独立掌握度与竞技分',
      bossDamage: 10,
      nextCombo: 0,
      astraLine: '战术提示配合落地成功！本题已安全隔离，不影响你的独立成长曲线。',
      accent: 'amber',
    };
  }
  const score = lastAnswer.normalizedScore ?? 0;
  if (score >= 0.85) {
    const nextCombo = comboBefore + 1;
    return {
      verdict: 'CRITICAL',
      label: `CRITICAL HIT! // ${Math.round(score * 100)}%`,
      sublabel: `直击核心原理与恢复边界 · 连击 COMBO x${nextCombo}`,
      bossDamage: 18,
      nextCombo,
      astraLine: '精准暴击！原理、限制条件与异常恢复全部命中主控采分点，继续保持这个节奏！',
      accent: 'cyan',
    };
  }
  if (score >= 0.7) {
    const nextCombo = comboBefore + 1;
    return {
      verdict: 'WEAKNESS_HIT',
      label: `WEAKNESS HIT // ${Math.round(score * 100)}%`,
      sublabel: `有效击破题目要点 · 连击 COMBO x${nextCombo}`,
      bossDamage: 14,
      nextCombo,
      astraLine: '命中要害！主干阐述很稳，下一轮可以再加一句线上故障止损会更出彩。',
      accent: 'emerald',
    };
  }
  if (score >= 0.5) {
    return {
      verdict: 'GRAZE',
      label: `GRAZE // ${Math.round(score * 100)}%`,
      sublabel: '擦伤护盾，局部边界与权衡依据仍有补强空间',
      bossDamage: 9,
      nextCombo: 0,
      astraLine: '打出了基础伤害，但边界条件稍显单薄，战后记得把薄弱项收入修炼悬赏板。',
      accent: 'amber',
    };
  }
  return {
    verdict: 'BREACH',
    label: `GUARD BREACH // ${Math.round(score * 100)}%`,
    sublabel: '独立回答偏浅，已忠实记入待突破技能档案',
    bossDamage: 5,
    nextCombo: 0,
    astraLine: '这一回合吃了一记反伤，没关系！问题已经定位清楚，打完记得生成战报走未见题复测。',
    accent: 'rose',
  };
}

export function analyzeAnswerDraft(text: string): {
  mechanism: boolean;
  boundary: boolean;
  recovery: boolean;
  example: boolean;
} {
  const s = text.trim();
  return {
    mechanism: /(原理|机制|流程|底层|因为|通过|首先|核心|实现)/.test(s),
    boundary: /(边界|极限|限制|条件|并发|超时|锁|阈值|前提|适用)/.test(s),
    recovery: /(失败|异常|回滚|降级|重试|兜底|恢复|止损|幂等|熔断)/.test(s),
    example: /(例如|比如|场景|线上|项目|测试|验证|压测|实践)/.test(s),
  };
}

export function computeReportRank(report: LocalReportView): ReportRankResult {
  const scoredIndependent = report.answers.filter((a) => a.status === 'scored' && !a.assistance && a.normalizedScore !== null);
  const assistedCount = report.answers.filter((a) => Boolean(a.assistance)).length;
  if (scoredIndependent.length === 0) {
    return {
      grade: 'PENDING',
      label: '待独立定级（尚无无辅助独立评分）',
      avgIndependentScore: null,
      independentCount: 0,
      assistedCount,
    };
  }
  const avg = scoredIndependent.reduce((acc, a) => acc + (a.normalizedScore ?? 0), 0) / scoredIndependent.length;
  if (avg >= 0.85) {
    return { grade: 'S', label: 'S · 深渊突破', avgIndependentScore: avg, independentCount: scoredIndependent.length, assistedCount };
  }
  if (avg >= 0.75) {
    return { grade: 'A', label: 'A · 稳健胜任', avgIndependentScore: avg, independentCount: scoredIndependent.length, assistedCount };
  }
  if (avg >= 0.6) {
    return { grade: 'B', label: 'B · 达标可进阶', avgIndependentScore: avg, independentCount: scoredIndependent.length, assistedCount };
  }
  return { grade: 'C', label: 'C · 需定向强化', avgIndependentScore: avg, independentCount: scoredIndependent.length, assistedCount };
}

export function buildReportMarkdown(report: LocalReportView, answers: LocalAnswerView[]): string {
  const rank = computeReportRank(report);
  const lines: string[] = [
    `# ABYSS 面试战报 · ${report.sessionId}`,
    '',
    `- 评级：${rank.label}${rank.avgIndependentScore !== null ? `（独立均分 ${Math.round(rank.avgIndependentScore * 100)}%）` : ''}`,
    `- 策略版本：${report.policyVersion} · 证据模式：${report.evidenceMode}`,
    `- 答题统计：已评分 ${report.coverage.scoredAnswers} / 总题数 ${report.coverage.totalAnswers}（弃评记 null：${report.coverage.unscoredAnswers}）`,
    '',
    '## 技能维度评估',
    ...report.skills.map(
      (s) => `- **${s.label}**：${s.mastery === null ? '无独立分' : `${Math.round(s.mastery * 100)}%`}（置信度 ${Math.round(s.confidence * 100)}%）`,
    ),
    '',
    '## 逐题亮点与改进建议',
    ...answers.map((a, idx) => {
      const tag = a.assistance ? ' [hint-assisted 已隔离]' : '';
      const scoreText = a.normalizedScore !== null ? `${Math.round(a.normalizedScore * 100)}%` : 'null（未评分）';
      return [
        `### Q${idx + 1}. ${a.questionId}${tag} — ${scoreText}`,
        `- 亮点：${a.strengths.length > 0 ? a.strengths.join('；') : '无'}`,
        `- 改进：${a.improvements.length > 0 ? a.improvements.join('；') : '无'}`,
      ].join('\n');
    }),
    '',
    '## 学习计划建议',
    ...report.studyPlan.map((p) => `- **${p.label}**（建议 ${p.minutes} 分钟）：${p.actions.join('；')}`),
  ];
  return lines.join('\n') + '\n';
}

function stableShortDigest(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildRedactedChallengeCard(
  report: LocalReportView,
  meta: RpgMeta,
  roleId: RoleId,
  equippedTitleName: string,
): RedactedChallengeCard {
  const rank = computeReportRank(report);
  const tag = meta.sessionTags[report.sessionId];
  const basePayload = {
    schema: 'abyss-challenge-card-v1' as const,
    privacyNote: '不含任何原始用户作答正文与真实联系方式' as const,
    createdAt: Date.now(),
    challengerNickname: meta.nickname,
    schoolLabel: meta.schoolLabel,
    equippedTitle: equippedTitleName,
    roleId,
    sessionId: report.sessionId,
    policyVersion: report.policyVersion,
    grade: rank.grade,
    avgIndependentPercent: rank.avgIndependentScore !== null ? Math.round(rank.avgIndependentScore * 100) : null,
    scoredAnswers: report.coverage.scoredAnswers,
    independentAnswers: rank.independentCount,
    assistedCount: rank.assistedCount,
    hintsDisabled: Boolean(tag?.hintsDisabled),
    skills: report.skills.slice(0, 6).map((s) => ({
      skillId: s.skillId,
      label: s.label,
      masteryPercent: s.mastery !== null ? Math.round(s.mastery * 100) : null,
    })),
  };
  const digest = stableShortDigest(JSON.stringify(basePayload));
  return { ...basePayload, digest };
}

export function collectEligibleCoinGrants(
  sessions: LocalSessionView[],
  meta: RpgMeta,
  learningAssignments: { assignmentId: string; status: string; updatedAt: number }[],
): GrantCoinsInput[] {
  const grants: GrantCoinsInput[] = [];
  const existingEvents = new Set(meta.coinLedger.map((tx) => tx.eventId));
  const completed = [...sessions].filter((s) => s.hasReport && s.submittedCount > 0).sort((a, b) => a.startedAt - b.startedAt);
  const rolesSeen = new Set<RoleId>();

  for (const s of completed) {
    const tag = meta.sessionTags[s.sessionId];
    if (!rolesSeen.has(s.roleId)) {
      rolesSeen.add(s.roleId);
      const firstEv = `first-diag:${s.roleId}`;
      if (!existingEvents.has(firstEv)) {
        grants.push({
          eventId: firstEv,
          delta: 30,
          reason: `首次完成 ${s.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'} 能力诊断`,
          timestamp: s.startedAt,
          detail: s.sessionId,
        });
      }
    }
    const completeEv = `session-complete:${s.sessionId}`;
    if (!existingEvents.has(completeEv)) {
      grants.push({
        eventId: completeEv,
        delta: 50,
        reason: tag?.title ? `完成训练：${tag.title.slice(0, 40)}` : '完成有效模拟面试战报',
        timestamp: s.startedAt,
        detail: s.sessionId,
      });
    }
    const dayKey = localDayKey(s.startedAt);
    const dailyEv = `daily-first-training:${dayKey}`;
    if (!existingEvents.has(dailyEv) && !grants.some((g) => g.eventId === dailyEv)) {
      grants.push({
        eventId: dailyEv,
        delta: 20,
        reason: `每日首场训练奖励 (${dayKey})`,
        timestamp: s.startedAt,
        detail: s.sessionId,
      });
    }
    if (tag?.hintsDisabled) {
      const arenaEv = `arena-standard:${s.sessionId}`;
      if (!existingEvents.has(arenaEv)) {
        grants.push({
          eventId: arenaEv,
          delta: 30,
          reason: '完成无提示标准竞技挑战',
          timestamp: s.startedAt,
          detail: s.sessionId,
        });
      }
    }
  }

  for (const a of learningAssignments) {
    if (a.status === 'verified_complete') {
      const retestEv = `retest-verified:${a.assignmentId}`;
      if (!existingEvents.has(retestEv)) {
        grants.push({
          eventId: retestEv,
          delta: 30,
          reason: '完成修炼并经宿主核验复测通过',
          timestamp: a.updatedAt,
          detail: a.assignmentId,
        });
      }
    }
  }

  return grants;
}

export function getSampleLeaderboard(
  roleId: RoleId,
  boardKind: 'role' | 'campus' | 'friends' | 'weekly',
  userTier: RankTierInfo,
  streakDays: number,
  meta: RpgMeta,
): LeaderboardEntry[] {
  const sampleBase: Omit<LeaderboardEntry, 'rank'>[] =
    roleId === 'java-backend'
      ? [
          { nickname: 'AsyncLin [示例]', schoolLabel: '计科2201 · Java后端', roleId, rp: 1840, tierName: '钻石大师', streakDays: 6, isSample: true, isSelf: false },
          { nickname: 'LockFree_Chen [示例]', schoolLabel: '软件2203 · Java后端', roleId, rp: 1410, tierName: '黄金猎手', streakDays: 4, isSample: true, isSelf: false },
          { nickname: 'SpringProxy [示例]', schoolLabel: '软工2302 · Java后端', roleId, rp: 920, tierName: '白银精英', streakDays: 3, isSample: true, isSelf: false },
          { nickname: 'JvmDiver [示例]', schoolLabel: '计科2304 · Java后端', roleId, rp: 540, tierName: '青铜面试官', streakDays: 2, isSample: true, isSelf: false },
        ]
      : [
          { nickname: 'FiberWalker [示例]', schoolLabel: '数媒2201 · Web前端', roleId, rp: 1760, tierName: '钻石大师', streakDays: 5, isSample: true, isSelf: false },
          { nickname: 'SignalState [示例]', schoolLabel: '软件2202 · Web前端', roleId, rp: 1290, tierName: '黄金猎手', streakDays: 4, isSample: true, isSelf: false },
          { nickname: 'V8Layout [示例]', schoolLabel: '计科2301 · Web前端', roleId, rp: 880, tierName: '白银精英', streakDays: 2, isSample: true, isSelf: false },
          { nickname: 'ClosureCat [示例]', schoolLabel: '软工2303 · Web前端', roleId, rp: 470, tierName: '青铜面试官', streakDays: 1, isSample: true, isSelf: false },
        ];

  const rows = boardKind === 'friends' ? sampleBase.slice(0, 3) : [...sampleBase];
  if (!meta.optOutPublicRank) {
    rows.push({
      nickname: `${meta.nickname}（本机）`,
      schoolLabel: meta.schoolLabel,
      roleId,
      rp: userTier.rp,
      tierName: userTier.name,
      streakDays,
      isSample: false,
      isSelf: true,
    });
  }
  rows.sort((a, b) => b.rp - a.rp);
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}
