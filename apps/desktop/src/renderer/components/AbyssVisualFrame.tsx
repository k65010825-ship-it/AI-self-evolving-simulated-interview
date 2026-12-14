import { useCallback, useEffect, useRef } from 'react';
import type { ViewId } from './HomePanel.tsx';
import {
  VISUAL_PAGE_META,
  type AbyssVisualPageId,
  type VisualPayloadBundle,
} from '../lib/abyss-page-adapter.ts';

interface FrameWindow extends Window {
  ABYSS_SITE?: {
    open: (target: string) => boolean;
    back: () => boolean;
    active: string;
    ready: boolean;
  };
  ABYSS_NAV_TO?: (target: string) => boolean;
  show?: (target: string) => void;
  openAbyssReport?: (sessionId?: string | null) => void;
  abyssBegin?: (role: string, matchId?: string) => void;
  [key: string]: unknown;
}

const ROUTE_ALIAS_TO_VIEW: Record<string, ViewId> = {
  guide: 'home',
  home: 'home',
  map: 'home',
  command: 'home',
  roles: 'roles',
  trial: 'roles',
  practice: 'roles',
  startinterview: 'roles',
  live: 'trial',
  interview: 'trial',
  report: 'report',
  history: 'history',
  growth: 'growth',
  lab: 'lab',
  tasks: 'tasks',
  training: 'tasks',
  retest: 'tasks',
  arena: 'arena',
  zone: 'arena',
  rewards: 'rewards',
  shop: 'rewards',
  codex: 'codex',
  trophy: 'trophy',
};

export function mapVisualTargetToView(rawTarget: unknown): ViewId | null {
  const key = String(rawTarget ?? '').trim().toLowerCase();
  return ROUTE_ALIAS_TO_VIEW[key] ?? null;
}

export function AbyssVisualFrame({
  page,
  payloadBundle,
  onNavigate,
  onOpenReport,
  onStartArenaTrial,
  onRewardRedeemed,
  onTaskCompleted,
}: {
  page: AbyssVisualPageId;
  payloadBundle: VisualPayloadBundle | null;
  onNavigate: (view: ViewId) => void;
  onOpenReport: (sessionId: string | null) => void;
  onStartArenaTrial: (detail: { role: 'java' | 'web'; matchId?: string; opponent?: string }) => void;
  onRewardRedeemed: (detail: { id?: string; item?: string; created?: number }) => void;
  onTaskCompleted: (detail: { orderId?: string; item?: string; xpDelta?: number; answer?: string }) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const meta = VISUAL_PAGE_META[page];

  const callbacksRef = useRef({
    onNavigate,
    onOpenReport,
    onStartArenaTrial,
    onRewardRedeemed,
    onTaskCompleted,
  });
  callbacksRef.current = {
    onNavigate,
    onOpenReport,
    onStartArenaTrial,
    onRewardRedeemed,
    onTaskCompleted,
  };

  const pushPayload = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe || !payloadBundle) return;
    const payload = payloadBundle[page];
    try {
      const win = iframe.contentWindow as FrameWindow | null;
      if (!win) return;
      win.postMessage({ type: meta.eventType, payload }, window.location.origin);
      const renderFn = win[meta.renderFn];
      if (typeof renderFn === 'function') {
        (renderFn as (data: unknown) => void)(payload);
      }
    } catch {
      // Ignore transient frame unload during page switch.
    }
  }, [meta.eventType, meta.renderFn, page, payloadBundle]);

  const attachHooks = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const win = iframe.contentWindow as FrameWindow | null;
      if (!win) return;

      const routeFromFrame = (rawTarget: unknown): boolean => {
        const mapped = mapVisualTargetToView(rawTarget);
        if (!mapped) return false;
        callbacksRef.current.onNavigate(mapped);
        return true;
      };

      win.ABYSS_SITE = {
        open: routeFromFrame,
        back: () => {
          callbacksRef.current.onNavigate('home');
          return true;
        },
        active: page,
        ready: true,
      };
      win.ABYSS_NAV_TO = routeFromFrame;
      win.show = (t: string) => {
        routeFromFrame(t);
      };
      win.openAbyssReport = (sessionId?: string | null) => {
        callbacksRef.current.onOpenReport(sessionId ?? null);
      };
      // 07_arena.html emits `abyss:arena-navigate` (`action: 'start-trial'`) right before
      // calling `abyssBegin`. Keep `abyssBegin` defined as a no-op so the fallback toast
      // is suppressed while `onStartArenaTrial` runs exactly once.
      win.abyssBegin = () => undefined;

      const listeners: [string, EventListener][] = [];
      const add = (eventName: string, handler: EventListener) => {
        win.addEventListener(eventName, handler);
        listeners.push([eventName, handler]);
      };

      for (const name of ['report', 'history', 'growth', 'lab', 'tasks', 'arena', 'rewards', 'practice']) {
        add(`abyss:${name}-navigate`, (evt: Event) => {
          const detail = ((evt as CustomEvent).detail ?? {}) as Record<string, unknown>;
          if (name === 'arena' && detail.action === 'start-trial') {
            const roleVal = detail.role === 'web' || detail.role === 'web-frontend' ? 'web' : 'java';
            callbacksRef.current.onStartArenaTrial({
              role: roleVal,
              ...(typeof detail.matchId === 'string' ? { matchId: detail.matchId } : {}),
              ...(typeof detail.opponent === 'string' ? { opponent: detail.opponent } : {}),
            });
            return;
          }
          const target = detail.target ?? detail.destination ?? detail.action;
          if (
            (name === 'history' || name === 'growth' || name === 'lab') &&
            target === 'report' &&
            typeof detail.id === 'string'
          ) {
            callbacksRef.current.onOpenReport(detail.id);
            return;
          }
          if (
            (name === 'growth' || name === 'lab') &&
            target === 'report' &&
            typeof detail.sessionId === 'string'
          ) {
            callbacksRef.current.onOpenReport(detail.sessionId);
            return;
          }
          if (target) {
            routeFromFrame(target);
          }
        });
      }

      add('abyss:rewards-redeemed', (evt: Event) => {
        const detail = ((evt as CustomEvent).detail ?? {}) as {
          order?: { id?: string; item?: string; created?: number };
        };
        if (detail.order) {
          callbacksRef.current.onRewardRedeemed(detail.order);
        }
      });

      add('abyss:tasks-completed', (evt: Event) => {
        const detail = ((evt as CustomEvent).detail ?? {}) as {
          orderId?: string;
          item?: string;
          xpDelta?: number;
        };
        let answer = '';
        try {
          const rawArena = window.localStorage.getItem('abyss-arena-design-v1');
          if (rawArena && detail.orderId) {
            const parsed = JSON.parse(rawArena) as {
              orders?: { id?: string; answer?: string }[];
            };
            answer = parsed.orders?.find((o) => o.id === detail.orderId)?.answer ?? '';
          }
        } catch {
          // Ignore storage read failure.
        }
        callbacksRef.current.onTaskCompleted({ ...detail, answer });
      });

      cleanupRef.current = () => {
        try {
          for (const [eventName, handler] of listeners) {
            win.removeEventListener(eventName, handler);
          }
        } catch {
          // Ignore detached iframe cleanup.
        }
      };
    } catch {
      // Cross-origin fallback handled by window message listener.
    }
  }, [page]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframe = iframeRef.current;
      if (!iframe || event.source !== iframe.contentWindow) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'abyss:integration:navigate' || data.type === 'abyss:navigate') {
        const mapped = mapVisualTargetToView(data.page ?? data.target ?? data.destination);
        if (mapped) {
          callbacksRef.current.onNavigate(mapped);
        }
      } else if (data.type === 'abyss:back-to-world') {
        callbacksRef.current.onNavigate('home');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    pushPayload();
  }, [pushPayload]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [page]);

  return (
    <iframe
      ref={iframeRef}
      key={page}
      src={meta.src}
      title={meta.title}
      allow="autoplay"
      className="abyss-visual-frame"
      onLoad={() => {
        attachHooks();
        pushPayload();
      }}
    />
  );
}
