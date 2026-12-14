import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopBridge, DesktopRuntimeStatus, LocalLearningStatusView, LocalSessionView, RpgMeta } from '../shared/bridge.ts';
import { createDefaultRpgMeta } from '../shared/rpg.ts';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import type { LocalProfileView } from '../../../../packages/contracts/src/local-presentation.ts';
import { mountAbyssEffects } from './lib/effects.ts';
import { createBrowserPreviewBridge } from './lib/preview-fallback.ts';
import { createDemoShowcaseBridge } from './lib/demo-showcase.ts';
import {
  collectEligibleCoinGrants,
  computeStreakDays,
  deriveAchievements,
  deriveRankTier,
  getTitles,
  type RpgEvidenceInput,
} from './lib/rpg-engine.ts';
import { sfx } from './lib/sfx.ts';
import { HomePanel, type ViewId } from './components/HomePanel.tsx';
import { RolesPanel } from './components/RolesPanel.tsx';
import { TrialPanel } from './components/TrialPanel.tsx';
import { ReportPanel } from './components/ReportPanel.tsx';
import { HistoryPanel } from './components/HistoryPanel.tsx';
import { GrowthPanel } from './components/GrowthPanel.tsx';
import { TasksPanel } from './components/TasksPanel.tsx';
import { LabPanel } from './components/LabPanel.tsx';
import { CodexPanel } from './components/CodexPanel.tsx';
import { ArenaPanel } from './components/ArenaPanel.tsx';
import { TrophyPanel } from './components/TrophyPanel.tsx';
import { AbyssVisualFrame } from './components/AbyssVisualFrame.tsx';
import { Drawers, type DrawerKind } from './components/Drawers.tsx';
import {
  loadVisualPayloads,
  recordVisualTaskCompletion,
  REWARD_CATALOG_MAP,
  syncCoreChecklistFromIframe,
  type AbyssVisualPageId,
  type VisualPayloadBundle,
} from './lib/abyss-page-adapter.ts';

const VISUAL_PAGES: ReadonlySet<ViewId> = new Set<ViewId>([
  'report',
  'history',
  'growth',
  'lab',
  'tasks',
  'arena',
  'rewards',
]);

const TOP_NAV_ITEMS: { id: ViewId; label: string }[] = [
  { id: 'home', label: '指挥中心' },
  { id: 'roles', label: '选择岗位' },
  { id: 'trial', label: 'Agent 实战' },
  { id: 'report', label: '面试战报' },
  { id: 'history', label: '历史档案' },
  { id: 'growth', label: '成长档案' },
  { id: 'lab', label: '进化实验室' },
  { id: 'tasks', label: '修炼任务' },
  { id: 'arena', label: '竞技大厅' },
  { id: 'rewards', label: '奖励中心' },
];

function isVisualPageId(view: ViewId): view is AbyssVisualPageId {
  return VISUAL_PAGES.has(view);
}

export function App() {
  const isElectron = Boolean(window.interview);
  const realBridge = useMemo<DesktopBridge>(() => window.interview ?? createBrowserPreviewBridge(), []);
  const demoBridge = useMemo<DesktopBridge>(() => createDemoShowcaseBridge(realBridge), [realBridge]);

  const [demoMode, setDemoMode] = useState(false);
  const activeBridge = demoMode ? demoBridge : realBridge;

  const [view, setView] = useState<ViewId>('home');
  const [visualMode, setVisualMode] = useState(true);
  const [visualBundle, setVisualBundle] = useState<VisualPayloadBundle | null>(null);
  const [wiping, setWiping] = useState(false);
  const [sysMenuOpen, setSysMenuOpen] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [tasksRoleId, setTasksRoleId] = useState<RoleId>('java-backend');
  const [labRoleId, setLabRoleId] = useState<RoleId>('java-backend');
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<DesktopRuntimeStatus | null>(null);
  const [rpgMeta, setRpgMeta] = useState<RpgMeta>(() => createDefaultRpgMeta());
  const [sessionsSnapshot, setSessionsSnapshot] = useState<LocalSessionView[]>([]);
  const [profilesSnapshot, setProfilesSnapshot] = useState<Partial<Record<RoleId, LocalProfileView>>>({});
  const [learningSnapshot, setLearningSnapshot] = useState<Partial<Record<RoleId, LocalLearningStatusView>>>({});
  const [toastMsg, setToastMsg] = useState('');
  const [toastOpen, setToastOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sysMenuRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<ViewId>(view);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const arenaLaunchingRef = useRef(false);
  viewRef.current = view;

  const toast = useCallback((message: string) => {
    setToastMsg(message);
    setToastOpen(true);
    if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastOpen(false), 3200);
  }, []);

  const syncAllRpgEvidence = useCallback(
    async (b: DesktopBridge, allowMintCoins: boolean) => {
      const [rtRes, metaRes, sesRes, jProfRes, wProfRes, jLearnRes, wLearnRes] = await Promise.all([
        b.getRuntimeStatus(),
        b.getRpgMeta(),
        b.listSessions({ limit: 50 }),
        b.getProfile({ roleId: 'java-backend', offset: 0, limit: 20 }),
        b.getProfile({ roleId: 'web-frontend', offset: 0, limit: 20 }),
        b.getLearningStatus('java-backend'),
        b.getLearningStatus('web-frontend'),
      ]);

      if (rtRes.ok) setRuntimeStatus(rtRes.data);
      let nextMeta = metaRes.ok ? metaRes.data : createDefaultRpgMeta();
      const sessions = sesRes.ok ? sesRes.data : [];
      setSessionsSnapshot(sessions);
      const nextProfiles: Partial<Record<RoleId, LocalProfileView>> = {
        ...(jProfRes.ok ? { 'java-backend': jProfRes.data } : {}),
        ...(wProfRes.ok ? { 'web-frontend': wProfRes.data } : {}),
      };
      setProfilesSnapshot(nextProfiles);
      const nextLearning: Partial<Record<RoleId, LocalLearningStatusView>> = {
        ...(jLearnRes.ok ? { 'java-backend': jLearnRes.data } : {}),
        ...(wLearnRes.ok ? { 'web-frontend': wLearnRes.data } : {}),
      };
      setLearningSnapshot(nextLearning);

      if (allowMintCoins && metaRes.ok) {
        const assignmentRows = [
          ...(jLearnRes.ok && jLearnRes.data.available ? jLearnRes.data.assignments : []),
          ...(wLearnRes.ok && wLearnRes.data.available ? wLearnRes.data.assignments : []),
        ].map((a) => ({
          assignmentId: a.assignmentId,
          status: a.summary.status,
          updatedAt: a.summary.verifiedCompleteAt ?? Date.now(),
        }));
        const pendingGrants = collectEligibleCoinGrants(sessions, nextMeta, assignmentRows);
        for (const g of pendingGrants) {
          const gRes = await b.grantCoins(g);
          if (gRes.ok) {
            nextMeta = gRes.data.meta;
            if (gRes.data.credited > 0) {
              sfx.coin();
              toast(`获得 +${gRes.data.credited} 试炼币：${g.reason}`);
            }
          }
        }
      }

      sfx.setEnabled(nextMeta.sfxEnabled);
      setRpgMeta(nextMeta);
    },
    [toast],
  );

  useEffect(() => {
    void syncAllRpgEvidence(activeBridge, !demoMode);
    return () => {
      if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
    };
  }, [activeBridge, demoMode, syncAllRpgEvidence]);

  const accountKey = demoMode ? 'demo' : runtimeStatus?.accountKey ?? 'guest';

  const refreshVisualBundle = useCallback(async () => {
    const bundle = await loadVisualPayloads(activeBridge, {
      accountKey,
      sessions: sessionsSnapshot,
      activeReportId,
      rpgMeta,
      learningStatus: learningSnapshot,
      selectedRole: tasksRoleId,
    });
    setVisualBundle(bundle);
  }, [accountKey, activeBridge, activeReportId, learningSnapshot, rpgMeta, sessionsSnapshot, tasksRoleId]);

  useEffect(() => {
    if (!visualMode || !isVisualPageId(view)) return;
    void refreshVisualBundle();
    if (view === 'tasks') {
      return () => {
        syncCoreChecklistFromIframe(accountKey);
      };
    }
    return undefined;
  }, [accountKey, refreshVisualBundle, view, visualMode]);

  const evidence: RpgEvidenceInput = useMemo(
    () => ({
      sessions: sessionsSnapshot,
      profiles: profilesSnapshot,
      learningStatus: learningSnapshot,
      rpgMeta,
    }),
    [sessionsSnapshot, profilesSnapshot, learningSnapshot, rpgMeta],
  );

  const achievements = useMemo(() => deriveAchievements(evidence), [evidence]);
  const titles = useMemo(() => getTitles(achievements), [achievements]);
  const userTier = useMemo(() => deriveRankTier(evidence), [evidence]);
  const streakDays = useMemo(() => computeStreakDays(sessionsSnapshot), [sessionsSnapshot]);
  const equippedTitleName = titles.find((t) => t.id === rpgMeta.equippedTitleId && t.unlocked)?.name ?? titles[0]!.name;

  const javaLevel = learningSnapshot['java-backend']?.available ? learningSnapshot['java-backend'].xp.level : 1;
  const webLevel = learningSnapshot['web-frontend']?.available ? learningSnapshot['web-frontend'].xp.level : 1;
  const displayLevel = Math.max(javaLevel, webLevel);

  useEffect(() => {
    if (demoMode) return;
    const newlyUnlocked = achievements.filter((a) => a.unlocked && !rpgMeta.seenAchievements.includes(a.id));
    if (newlyUnlocked.length > 0) {
      sfx.trophy();
      toast(`★ 解锁新成就「${newlyUnlocked[0]!.title}」：${newlyUnlocked[0]!.rewardHint}`);
      void realBridge
        .updateRpgPrefs({ markAchievementsSeen: newlyUnlocked.map((a) => a.id) })
        .then((res) => {
          if (res.ok) setRpgMeta(res.data);
        });
    }
  }, [achievements, demoMode, realBridge, rpgMeta.seenAchievements, toast]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return mountAbyssEffects(canvas, () => viewRef.current === 'home');
  }, []);

  const navigate = useCallback((next: ViewId) => {
    setSysMenuOpen(false);
    if (next === viewRef.current) return;
    sfx.wipe();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setView(next);
      return;
    }
    setWiping(true);
    window.setTimeout(() => setView(next), 180);
    window.setTimeout(() => setWiping(false), 460);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (sysMenuOpen) {
        setSysMenuOpen(false);
        return;
      }
      if (drawer) {
        setDrawer(null);
        return;
      }
      const tag = (document.activeElement as HTMLElement | null)?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (viewRef.current !== 'home') navigate('home');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, navigate, sysMenuOpen]);

  useEffect(() => {
    if (!sysMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (sysMenuRef.current && !sysMenuRef.current.contains(event.target as Node)) {
        setSysMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [sysMenuOpen]);

  const handleToggleSfx = async () => {
    const nextVal = !rpgMeta.sfxEnabled;
    sfx.setEnabled(nextVal);
    if (nextVal) sfx.confirm();
    const res = await activeBridge.updateRpgPrefs({ sfxEnabled: nextVal });
    if (res.ok) setRpgMeta(res.data);
    toast(nextVal ? '已开启赛博交互音效' : '已静音界面音效');
  };

  const handleToggleAudit = async () => {
    const nextVal = !rpgMeta.auditMode;
    const res = await activeBridge.updateRpgPrefs({ auditMode: nextVal });
    if (res.ok) setRpgMeta(res.data);
    toast(nextVal ? '已开启「审计透视」：展开契约状态、UTF-16 坐标与边界细节' : '已切换回简洁视图');
  };

  const handleToggleDemo = () => {
    const nextDemo = !demoMode;
    setActiveSessionId(null);
    setActiveReportId(null);
    setDemoMode(nextDemo);
    setSysMenuOpen(false);
    sfx.confirm();
    toast(
      nextDemo
        ? '已进入只读 DEMO 演示视角（不写入本地 SQLite）'
        : '已退出演示视角，恢复本地真实档案。',
    );
  };

  const statusLabel = demoMode
    ? 'DEMO 只读'
    : !isElectron
      ? '浏览器预览'
      : runtimeStatus?.connected
        ? `Agent v${runtimeStatus.profileSchemaVersion}`
        : '初始化中';

  const statusTitle = demoMode
    ? '模拟演示数据 (DEMO) · 只读隔离 · 非真实成绩 · 草案题库'
    : !isElectron
      ? '浏览器视觉预览模式 · 未连接 Electron 与本地 SQLite'
      : runtimeStatus?.connected
        ? `LOCAL AGENT v${runtimeStatus.profileSchemaVersion} · ${runtimeStatus.accountKey} (${runtimeStatus.sidecarMode}) · not_published · 0 reviewed`
        : 'LOCAL AGENT 初始化中';

  const handleStartArenaVisualTrial = useCallback(
    async (detail: { role: 'java' | 'web'; matchId?: string; opponent?: string }) => {
      if (arenaLaunchingRef.current) return;
      arenaLaunchingRef.current = true;
      try {
        const roleId: RoleId = detail.role === 'web' ? 'web-frontend' : 'java-backend';
        const roleLabel = roleId === 'java-backend' ? 'Java 后端' : 'Web 前端';
        const title = detail.opponent
          ? `【标准竞技局·0提示】VS ${detail.opponent}`
          : `【标准竞技局·0提示】${roleLabel} 异步挑战`;
        const res = await activeBridge.createSession({
          operationId: `arena-vis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          roleId,
          goal: `${title}（由本地 Agent v4 驱动，全程禁用提示）`,
          durationMinutes: 15,
          pressure: false,
          practiceMode: 'weakness-focus',
          mode: 'offline-fixture',
        });
        if (!res.ok) {
          toast(`${res.code}: ${res.message}`);
          return;
        }
        const wait = await activeBridge.waitForJob(res.data.jobId);
        if (!wait.ok || wait.data.status !== 'completed') {
          toast(!wait.ok ? `${wait.code}: ${wait.message}` : `竞技局启动失败：${wait.data.status}`);
          return;
        }
        const tagRes = await activeBridge.tagSession(res.data.sessionId, {
          kind: 'arena-standard',
          title,
          hintsDisabled: true,
          targetQuestions: 3,
          createdAt: Date.now(),
        });
        if (tagRes.ok) setRpgMeta(tagRes.data);
        setActiveSessionId(res.data.sessionId);
        navigate('trial');
        toast('已由本地 Agent v4 创建「禁提示竞技挑战局」');
      } finally {
        arenaLaunchingRef.current = false;
      }
    },
    [activeBridge, navigate, toast],
  );

  const handleVisualRewardRedeemed = useCallback(
    async (detail: { id?: string; item?: string; created?: number }) => {
      const rewardId = String(detail.item ?? '');
      const itemMeta = REWARD_CATALOG_MAP[rewardId];
      if (!itemMeta) {
        void refreshVisualBundle();
        return;
      }
      const orderId = String(detail.id ?? `ord-${Date.now()}`);
      const res = await activeBridge.redeemCoins({
        eventId: `redeem-${orderId}`,
        orderId,
        rewardId,
        title: itemMeta.title,
        roleId: itemMeta.roleId,
        ...(itemMeta.skillId ? { skillId: itemMeta.skillId } : {}),
        cost: itemMeta.cost,
        fulfilledKind: 'assignment',
        targetId: orderId,
        ...(typeof detail.created === 'number' ? { timestamp: detail.created } : {}),
      });
      if (!res.ok) {
        toast(`${res.code}: ${res.message}`);
        await refreshVisualBundle();
        return;
      }
      setRpgMeta(res.data.meta);
      sfx.coin();
      toast(`已兑换「${itemMeta.title}」，余额 ${res.data.meta.coinsBalance} Coins`);
      await syncAllRpgEvidence(activeBridge, !demoMode);
    },
    [activeBridge, demoMode, refreshVisualBundle, syncAllRpgEvidence, toast],
  );

  const handleVisualTaskCompleted = useCallback(
    (detail: { orderId?: string; item?: string; xpDelta?: number; answer?: string }) => {
      syncCoreChecklistFromIframe(accountKey);
      if (detail.orderId) {
        recordVisualTaskCompletion(accountKey, detail.orderId, detail.answer ?? '');
        toast(`专项训练已存档（本地练习完成，不伪造官方评测分）`);
      }
      void refreshVisualBundle();
    },
    [accountKey, refreshVisualBundle, toast],
  );

  const isHome = view === 'home';
  const showVisualFrame = visualMode && isVisualPageId(view);

  return (
    <div className={`viewport abyss-shell${isHome ? '' : ' is-subpage'}`}>
      <header id="abyss-topbar">
        <button type="button" className="topbar-brand" onClick={() => navigate('home')} title="返回指挥中心">
          ABYSS<span>✦</span>
        </button>
        <nav className="topbar-routes" aria-label="功能页面切换">
          {TOP_NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={view === item.id ? 'active' : undefined}
              aria-current={view === item.id ? 'page' : undefined}
              onClick={() => {
                if (view !== item.id) sfx.tick();
                navigate(item.id);
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="topbar-utility">
          {isVisualPageId(view) && (
            <button
              type="button"
              className={`util-btn${visualMode ? ' active' : ''}`}
              title="在新版 ABYSS 视觉页与工作台详细交互面板之间切换"
              onClick={() => {
                sfx.tick();
                setVisualMode((v) => !v);
              }}
            >
              {visualMode ? '工作台详情' : '新版视觉'}
            </button>
          )}
          <span className="status-dot-pill" title={statusTitle}>
            <span className={`dot${runtimeStatus?.connected && !demoMode ? ' live' : ' warn'}`} />
            {statusLabel}
            {rpgMeta.auditMode && ' · 审计'}
          </span>
          <button type="button" className={`util-btn${demoMode ? ' active' : ''}`} onClick={handleToggleDemo}>
            {demoMode ? '退出 DEMO' : 'DEMO 演示'}
          </button>
          <div className="sys-menu-wrap" ref={sysMenuRef}>
            <button
              type="button"
              className={`util-btn${sysMenuOpen ? ' active' : ''}`}
              aria-expanded={sysMenuOpen}
              onClick={() => setSysMenuOpen((v) => !v)}
            >
              系统 ▾
            </button>
            {sysMenuOpen && (
              <div className="sys-menu" role="menu">
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => navigate('codex')}
                >
                  <span>错题图鉴</span>
                  <small>07</small>
                </button>
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => navigate('trophy')}
                >
                  <span>成就殿堂</span>
                  <small>10</small>
                </button>
                <div className="sys-menu-sep" />
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => {
                    void handleToggleAudit();
                  }}
                >
                  <span>审计透视</span>
                  <small>{rpgMeta.auditMode ? '开' : '关'}</small>
                </button>
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => {
                    void handleToggleSfx();
                  }}
                >
                  <span>交互音效</span>
                  <small>{rpgMeta.sfxEnabled ? '🔊 开' : '🔇 静音'}</small>
                </button>
                <div className="sys-menu-sep" />
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setSysMenuOpen(false);
                    setDrawer('account');
                  }}
                >
                  <span>账号 / 内容包</span>
                </button>
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setSysMenuOpen(false);
                    setDrawer('vault');
                  }}
                >
                  <span>模型凭证</span>
                </button>
                <button
                  type="button"
                  className="sys-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setSysMenuOpen(false);
                    setDrawer('diagnostics');
                  }}
                >
                  <span>诊断日志</span>
                </button>
                <div className="sys-menu-sep" />
                <div className="sys-menu-foot">not_published · 0 reviewed</div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="abyss-stage">
        <canvas id="ocean" ref={canvasRef} aria-hidden="true" />
        <div className="bg-glow" />
        <div className={`code-stream-deco${isHome ? '' : ' is-hidden'}`} aria-hidden="true">
          <span className="pyline">
            <b className="kw">async def</b> <b className="fn">interview</b>(role): <b className="kw">return await</b> agent.ask(role)
          </span>
          <span className="pyline">
            <b className="kw">for</b> skill <b className="kw">in</b> profile.skills: score = <b className="fn">evaluate</b>(skill)
          </span>
          <span className="pyline">
            <b className="kw">from</b> pathlib <b className="kw">import</b> Path; <b className="kw">import</b> asyncio, json
          </span>
          <span className="pyline">
            <b className="kw">if</b> confidence &lt; <b className="num">0.75</b>: <b className="kw">await</b> <b className="fn">retry</b>(question)
          </span>
          <span className="pyline">
            <b className="kw">class</b> <b className="fn">InterviewAgent</b>: <b className="kw">pass</b>
          </span>
          <span className="pyline">
            <b className="fn">print</b>(<b className="str">&quot;ABYSS INTERVIEW / SYSTEM READY&quot;</b>)
          </span>
        </div>
        <div className="glitch-noise" aria-hidden="true" />
        <div className="sweep" />
        <div className="orb-arc" />
        <div className="diagonal-accent" />

        <div className="intro" aria-hidden="true" />
        <div className={`page-wipe${wiping ? ' play' : ''}`} aria-hidden="true" />

        {showVisualFrame && (
          <AbyssVisualFrame
            page={view}
            payloadBundle={visualBundle}
            onNavigate={navigate}
            onOpenReport={(sid) => {
              if (sid) setActiveReportId(sid);
              navigate('report');
            }}
            onStartArenaTrial={(detail) => void handleStartArenaVisualTrial(detail)}
            onRewardRedeemed={(detail) => void handleVisualRewardRedeemed(detail)}
            onTaskCompleted={handleVisualTaskCompleted}
          />
        )}

        <HomePanel
          active={!showVisualFrame && view === 'home'}
          menuEnabled={!showVisualFrame && !drawer && !sysMenuOpen && !wiping}
          rpgMeta={rpgMeta}
          equippedTitleName={equippedTitleName}
          level={displayLevel}
          streakDays={streakDays}
          onNavigate={navigate}
        />
        <RolesPanel
          active={!showVisualFrame && view === 'roles'}
          bridge={activeBridge}
          evidence={evidence}
          rpgMeta={rpgMeta}
          auditMode={rpgMeta.auditMode}
          onMetaUpdated={setRpgMeta}
          onToast={toast}
          onOpenVault={() => setDrawer('vault')}
          onSessionReady={(sid) => {
            setActiveSessionId(sid);
            navigate('trial');
          }}
        />
        <TrialPanel
          active={!showVisualFrame && view === 'trial'}
          bridge={activeBridge}
          sessionId={activeSessionId}
          rpgMeta={rpgMeta}
          auditMode={rpgMeta.auditMode}
          onToast={toast}
          onGoRoles={() => navigate('roles')}
          onOpenVault={() => setDrawer('vault')}
          onCompleted={(sid) => {
            setActiveReportId(sid);
            void syncAllRpgEvidence(activeBridge, !demoMode);
            navigate('report');
          }}
        />
        <ReportPanel
          active={!showVisualFrame && view === 'report'}
          bridge={activeBridge}
          sessionId={activeReportId}
          rpgMeta={rpgMeta}
          equippedTitleName={equippedTitleName}
          auditMode={rpgMeta.auditMode}
          onToast={toast}
          onRestartRoles={() => navigate('roles')}
          onCreateTaskFromReport={(rid) => {
            if (rid) setTasksRoleId(rid);
            navigate('tasks');
          }}
          onOpenLab={(rid) => {
            if (rid) setLabRoleId(rid);
            navigate('lab');
          }}
        />
        <HistoryPanel
          active={!showVisualFrame && view === 'history'}
          bridge={activeBridge}
          rpgMeta={rpgMeta}
          auditMode={rpgMeta.auditMode}
          onToast={toast}
          onOpenReport={(sid) => {
            setActiveReportId(sid);
            navigate('report');
          }}
          onResumeSession={(sid) => {
            setActiveSessionId(sid);
            navigate('trial');
          }}
        />
        <GrowthPanel
          active={!showVisualFrame && view === 'growth'}
          bridge={activeBridge}
          rpgMeta={rpgMeta}
          evidence={evidence}
          auditMode={rpgMeta.auditMode}
          onToast={toast}
          onGoTasks={(rid) => {
            setTasksRoleId(rid);
            navigate('tasks');
          }}
        />
        <TasksPanel
          active={!showVisualFrame && view === 'tasks'}
          bridge={activeBridge}
          initialRoleId={tasksRoleId}
          rpgMeta={rpgMeta}
          auditMode={rpgMeta.auditMode}
          onMetaUpdated={setRpgMeta}
          onToast={toast}
          onSessionStarted={(sid) => {
            setActiveSessionId(sid);
            navigate('trial');
          }}
        />
        <LabPanel
          active={!showVisualFrame && view === 'lab'}
          bridge={activeBridge}
          initialRoleId={labRoleId}
          demoMode={demoMode}
          auditMode={rpgMeta.auditMode}
          onToast={toast}
          onGoTasks={(rid) => {
            setTasksRoleId(rid);
            navigate('tasks');
          }}
        />
        <CodexPanel
          active={!showVisualFrame && view === 'codex'}
          bridge={activeBridge}
          auditMode={rpgMeta.auditMode}
          onToast={toast}
          onGoTrain={(rid) => {
            setTasksRoleId(rid);
            navigate('tasks');
          }}
        />
        <ArenaPanel
          active={!showVisualFrame && view === 'arena'}
          bridge={activeBridge}
          rpgMeta={rpgMeta}
          userTier={userTier}
          streakDays={streakDays}
          auditMode={rpgMeta.auditMode}
          onMetaUpdated={setRpgMeta}
          onToast={toast}
          onSessionStarted={(sid) => {
            setActiveSessionId(sid);
            navigate('trial');
          }}
        />
        <TrophyPanel
          active={!showVisualFrame && (view === 'trophy' || view === 'rewards')}
          bridge={activeBridge}
          rpgMeta={rpgMeta}
          achievements={achievements}
          titles={titles}
          streakDays={streakDays}
          onMetaUpdated={setRpgMeta}
          onToast={toast}
        />

        {!showVisualFrame && !isHome && (
          <div className="footer-actions">
            <button type="button" className="btn secondary sm" onClick={() => navigate('home')}>
              ← 返回主菜单 <kbd>ESC</kbd>
            </button>
          </div>
        )}

        {!showVisualFrame && <div className="edition">THE DEEP BLUE / STDIO LOCAL HOST v4</div>}
        {!showVisualFrame && isHome && (
          <div className="nav-help">
            <kbd>↑</kbd>
            <kbd>↓</kbd> 菜单　<kbd>ENTER</kbd> 选择　<kbd>ESC</kbd> 返回
          </div>
        )}
      </main>

      <Drawers
        kind={drawer}
        bridge={activeBridge}
        onClose={() => setDrawer(null)}
        onToast={toast}
        onRuntimeChanged={() => void syncAllRpgEvidence(activeBridge, !demoMode)}
      />

      <div className={`pop${toastOpen ? ' on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  );
}
