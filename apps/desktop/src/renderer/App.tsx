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
import { Drawers, type DrawerKind } from './components/Drawers.tsx';

export function App() {
  const isElectron = Boolean(window.interview);
  const realBridge = useMemo<DesktopBridge>(() => window.interview ?? createBrowserPreviewBridge(), []);
  const demoBridge = useMemo<DesktopBridge>(() => createDemoShowcaseBridge(realBridge), [realBridge]);

  const [demoMode, setDemoMode] = useState(false);
  const activeBridge = demoMode ? demoBridge : realBridge;

  const [view, setView] = useState<ViewId>('home');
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

  const isHome = view === 'home';

  return (
    <div className={`viewport${isHome ? '' : ' is-subpage'}`}>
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

      <div className="brand">
        <div className="brandmark">Ai</div>
        <div className="brandname">
          自进化模拟面试
          <br />
          工作台 <small>ABYSS INTERVIEW</small>
        </div>
      </div>

      <div className="top-utility">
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
                <span>模型凭证 (DPAPI)</span>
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

      <div className="intro" aria-hidden="true" />
      <div className={`page-wipe${wiping ? ' play' : ''}`} aria-hidden="true" />

      <HomePanel
        active={view === 'home'}
        menuEnabled={!drawer && !sysMenuOpen && !wiping}
        rpgMeta={rpgMeta}
        equippedTitleName={equippedTitleName}
        level={displayLevel}
        streakDays={streakDays}
        onNavigate={navigate}
      />
      <RolesPanel
        active={view === 'roles'}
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
        active={view === 'trial'}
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
        active={view === 'report'}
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
        active={view === 'history'}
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
        active={view === 'growth'}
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
        active={view === 'tasks'}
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
        active={view === 'lab'}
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
        active={view === 'codex'}
        bridge={activeBridge}
        auditMode={rpgMeta.auditMode}
        onToast={toast}
        onGoTrain={(rid) => {
          setTasksRoleId(rid);
          navigate('tasks');
        }}
      />
      <ArenaPanel
        active={view === 'arena'}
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
        active={view === 'trophy'}
        bridge={activeBridge}
        rpgMeta={rpgMeta}
        achievements={achievements}
        titles={titles}
        streakDays={streakDays}
        onMetaUpdated={setRpgMeta}
        onToast={toast}
      />

      {!isHome && (
        <div className="footer-actions">
          <button type="button" className="btn secondary sm" onClick={() => navigate('home')}>
            ← 返回主菜单 <kbd>ESC</kbd>
          </button>
        </div>
      )}

      <div className="edition">THE DEEP BLUE / STDIO LOCAL HOST v4</div>
      {isHome && (
        <div className="nav-help">
          <kbd>↑</kbd>
          <kbd>↓</kbd> 菜单　<kbd>ENTER</kbd> 选择　<kbd>ESC</kbd> 返回
        </div>
      )}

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
