import { useMemo, useState } from 'react';
import type { AccountView } from '../../../packages/contracts/src/management.ts';
import { AdminApiClient } from './lib/api.ts';
import { LoginView } from './views/LoginView.tsx';
import { MonitoringView } from './views/MonitoringView.tsx';
import { KnowledgeView } from './views/KnowledgeView.tsx';
import { ReleasesView } from './views/ReleasesView.tsx';
import { DatasetsView } from './views/DatasetsView.tsx';
import { ExperimentsView } from './views/ExperimentsView.tsx';
import { AuditView } from './views/AuditView.tsx';

type Tab = 'monitoring' | 'knowledge' | 'releases' | 'datasets' | 'experiments' | 'audit';

const TABS: { id: Tab; label: string }[] = [
  { id: 'monitoring', label: '只读监控与反馈' },
  { id: 'knowledge', label: '知识审核 (5 门控)' },
  { id: 'releases', label: '内容包构建发布' },
  { id: 'datasets', label: '评测集管理' },
  { id: 'experiments', label: '受控实验 (501 门禁)' },
  { id: 'audit', label: '审计日志' },
];

export function App() {
  const api = useMemo(() => new AdminApiClient(), []);
  const [user, setUser] = useState<AccountView | null>(null);
  const [tab, setTab] = useState<Tab>('monitoring');

  if (!user) {
    return <LoginView api={api} onLoggedIn={(u) => setUser(u)} />;
  }

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
  };

  return (
    <div className="min-h-screen flex bg-[#f4f7fb] text-slate-900">
      <aside className="w-64 shrink-0 border-r border-slate-200 bg-slate-900 text-slate-100 flex flex-col justify-between p-5">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-cyan-400">ABYSS ADMIN</div>
          <h1 className="mt-1 text-lg font-bold text-white">中央管理控制台</h1>
          <nav className="mt-6 space-y-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                  tab === t.id ? 'bg-cyan-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="border-t border-slate-800 pt-4 text-xs">
          <div className="font-semibold text-white">{user.displayName}</div>
          <div className="text-slate-400">{user.email} · {user.role}</div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => void api.refresh()}
              className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              轮换令牌
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded border border-rose-800 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950"
            >
              退出
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto p-6 lg:p-8">
        <div className="mx-auto w-full max-w-6xl">
          {tab === 'monitoring' && <MonitoringView api={api} />}
          {tab === 'knowledge' && <KnowledgeView api={api} />}
          {tab === 'releases' && <ReleasesView api={api} />}
          {tab === 'datasets' && <DatasetsView api={api} />}
          {tab === 'experiments' && <ExperimentsView api={api} />}
          {tab === 'audit' && <AuditView api={api} />}
        </div>
      </main>
    </div>
  );
}
