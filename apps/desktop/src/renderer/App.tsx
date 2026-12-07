import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopRuntimeStatus } from '../shared/bridge.ts';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import { mountAbyssEffects } from './lib/effects.ts';
import { createBrowserPreviewBridge } from './lib/preview-fallback.ts';
import { HomePanel, type ViewId } from './components/HomePanel.tsx';
import { RolesPanel } from './components/RolesPanel.tsx';
import { TrialPanel } from './components/TrialPanel.tsx';
import { ReportPanel } from './components/ReportPanel.tsx';
import { HistoryPanel } from './components/HistoryPanel.tsx';
import { GrowthPanel } from './components/GrowthPanel.tsx';
import { TasksPanel } from './components/TasksPanel.tsx';
import { LabPanel } from './components/LabPanel.tsx';
import { Drawers, type DrawerKind } from './components/Drawers.tsx';

export function App() {
  const isElectron = Boolean(window.interview);
  const bridge = useMemo(() => window.interview ?? createBrowserPreviewBridge(), []);

  const [view, setView] = useState<ViewId>('home');
  const [wiping, setWiping] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [tasksRoleId, setTasksRoleId] = useState<RoleId>('java-backend');
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<DesktopRuntimeStatus | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [toastOpen, setToastOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<ViewId>(view);
  const toastTimerRef = useRef<number | undefined>(undefined);
  viewRef.current = view;

  const toast = useCallback((message: string) => {
    setToastMsg(message);
    setToastOpen(true);
    if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastOpen(false), 3200);
  }, []);

  const refreshRuntime = useCallback(() => {
    void bridge.getRuntimeStatus().then((res) => {
      if (res.ok) setRuntimeStatus(res.data);
      else toast(`${res.code}: ${res.message}`);
    });
  }, [bridge, toast]);

  useEffect(() => {
    refreshRuntime();
    return () => {
      if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
    };
  }, [refreshRuntime]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return mountAbyssEffects(canvas, () => viewRef.current === 'home');
  }, []);

  const navigate = useCallback((next: ViewId) => {
    if (next === viewRef.current) return;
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
  }, [drawer, navigate]);

  return (
    <div className="viewport">
      <canvas id="ocean" ref={canvasRef} aria-hidden="true" />
      <div className="bg-glow" />
      <div className="code-stream-deco" aria-hidden="true">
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
          <b className="fn">print</b>(<b className="str">&quot;ABYSS INTERVIEW / PROFILE V4 READY&quot;</b>)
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
        <div className="tiny-meta">
          {!isElectron ? (
            <span className="status-chip warn">浏览器视觉预览模式 · 未连接 Electron 与本地 SQLite</span>
          ) : runtimeStatus?.connected ? (
            <span className="status-chip live">
              LOCAL AGENT v{runtimeStatus.profileSchemaVersion} · {runtimeStatus.accountKey} ({runtimeStatus.sidecarMode})
            </span>
          ) : (
            <span className="status-chip warn">LOCAL AGENT 初始化中...</span>
          )}
          <span className="status-chip">not_published · 0 reviewed</span>
        </div>
        <div className="util-buttons">
          <button type="button" className="util-btn" onClick={() => setDrawer('account')}>
            账号 / 内容包
          </button>
          <button type="button" className="util-btn" onClick={() => setDrawer('vault')}>
            模型凭证 (DPAPI)
          </button>
          <button type="button" className="util-btn" onClick={() => setDrawer('diagnostics')}>
            诊断日志
          </button>
        </div>
      </div>

      <div className="intro" aria-hidden="true" />
      <div className={`page-wipe${wiping ? ' play' : ''}`} aria-hidden="true" />

      <HomePanel active={view === 'home'} runtimeStatus={runtimeStatus} onNavigate={navigate} />
      <RolesPanel
        active={view === 'roles'}
        bridge={bridge}
        onToast={toast}
        onOpenVault={() => setDrawer('vault')}
        onSessionReady={(sid) => {
          setActiveSessionId(sid);
          navigate('trial');
        }}
      />
      <TrialPanel
        active={view === 'trial'}
        bridge={bridge}
        sessionId={activeSessionId}
        onToast={toast}
        onGoRoles={() => navigate('roles')}
        onCompleted={(sid) => {
          setActiveReportId(sid);
          navigate('report');
        }}
      />
      <ReportPanel
        active={view === 'report'}
        bridge={bridge}
        sessionId={activeReportId}
        onToast={toast}
        onRestartRoles={() => navigate('roles')}
        onCreateTaskFromReport={() => navigate('tasks')}
      />
      <HistoryPanel
        active={view === 'history'}
        bridge={bridge}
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
        bridge={bridge}
        onToast={toast}
        onGoTasks={(rid) => {
          setTasksRoleId(rid);
          navigate('tasks');
        }}
      />
      <TasksPanel active={view === 'tasks'} bridge={bridge} initialRoleId={tasksRoleId} onToast={toast} />
      <LabPanel active={view === 'lab'} bridge={bridge} onToast={toast} />

      {view !== 'home' && (
        <div className="footer-actions">
          <button type="button" className="btn secondary sm" onClick={() => navigate('home')}>
            ← 返回主菜单
          </button>
        </div>
      )}

      <div className="edition">THE DEEP BLUE / STDIO LOCAL HOST v4</div>
      <div className="nav-help">
        <kbd>↑</kbd>
        <kbd>↓</kbd> 菜单　<kbd>ENTER</kbd> 选择　<kbd>ESC</kbd> 返回
      </div>

      <Drawers
        kind={drawer}
        bridge={bridge}
        onClose={() => setDrawer(null)}
        onToast={toast}
        onRuntimeChanged={refreshRuntime}
      />

      <div className={`pop${toastOpen ? ' on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  );
}
