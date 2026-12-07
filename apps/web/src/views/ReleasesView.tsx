import { useCallback, useEffect, useState } from 'react';
import type { ContentReleaseSummary } from '../../../../packages/contracts/src/management.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function ReleasesView({ api }: { api: AdminApiClient }) {
  const [releases, setReleases] = useState<ContentReleaseSummary[]>([]);
  const [version, setVersion] = useState('1.0.0');
  const [notes, setNotes] = useState('仅打包已通过 5 项审核的题目与学习资源');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.listReleases();
      setReleases(res.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载内容包失败');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleBuild = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const built = await api.buildRelease(version.trim(), notes.trim());
      setNotice(`已构建内容包 ${built.version}（status=${built.status} · hash=${built.contentHash.slice(0, 18)}...）`);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '构建内容包失败（需至少有 reviewed 题目或资源）');
    } finally {
      setBusy(false);
    }
  };

  const handleState = async (r: ContentReleaseSummary, action: 'publish' | 'retire') => {
    setBusy(true);
    setError('');
    try {
      if (action === 'publish') await api.publishRelease(r.id, r.version);
      else await api.retireRelease(r.id, r.version);
      setNotice(`内容包 ${r.version} 已执行 ${action}`);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '状态切换失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">reviewed-only 内容包构建与发布</h2>
        <p className="text-sm text-slate-500">仅纳入已过审题目与资源，不携带来源隐私明细；发布不代表学生端已强制覆盖进行中会话。</p>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</div>}

      <form onSubmit={(e) => void handleBuild(e)} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <label className="block text-xs font-semibold text-slate-700">内容包版本号</label>
          <input value={version} onChange={(e) => setVersion(e.target.value)} className="mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-semibold text-slate-700">版本说明</label>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">
          构建内容发布包
        </button>
      </form>

      <div className="space-y-3">
        {releases.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">暂无内容发布包。</div>
        ) : (
          releases.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  v{r.version} <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">{r.status}</span>
                </div>
                <div className="mt-1 font-mono text-xs text-slate-500">{r.contentHash}</div>
                {r.notes && <div className="mt-1 text-xs text-slate-600">{r.notes}</div>}
              </div>
              <div className="flex gap-2">
                {r.status === 'draft' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleState(r, 'publish')}
                    className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    CAS 发布
                  </button>
                )}
                {r.status === 'published' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleState(r, 'retire')}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    下线 (Retire)
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
