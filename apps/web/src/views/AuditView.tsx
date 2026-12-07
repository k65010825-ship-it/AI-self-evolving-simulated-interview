import { useCallback, useEffect, useState } from 'react';
import type { AuditLogView } from '../../../../packages/contracts/src/management.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function AuditView({ api }: { api: AdminApiClient }) {
  const [items, setItems] = useState<AuditLogView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('');
  const [targetTypeFilter, setTargetTypeFilter] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(
    async (cursor?: string) => {
      setError('');
      try {
        const res = await api.listAudit({
          ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
          ...(targetTypeFilter.trim() ? { targetType: targetTypeFilter.trim() } : {}),
          ...(cursor ? { cursor } : {}),
        });
        setItems(res.items);
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载审计日志失败');
      }
    },
    [api, actionFilter, targetTypeFilter],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-slate-900">管理操作审计日志</h2>
        <p className="text-sm text-slate-500">覆盖来源、知识审核、内容发布、评测集冻结、实验授权以及被拒绝的 501 发布尝试。</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          placeholder="按 action 筛选（如 knowledge_item.reviewed）"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
        />
        <input
          placeholder="按 targetType 筛选"
          value={targetTypeFilter}
          onChange={(e) => setTargetTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
        />
        <button type="button" onClick={() => void load()} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">
          查询
        </button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full table-fixed text-left text-[11px]">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="w-[15%] px-2 py-2">时间</th>
              <th className="w-[24%] px-2 py-2">Action</th>
              <th className="w-[23%] px-2 py-2">Target</th>
              <th className="w-[11%] px-2 py-2">Actor</th>
              <th className="w-[10%] px-2 py-2">Outcome</th>
              <th className="w-[17%] px-2 py-2">Request ID</th>
            </tr>
          </thead>
          <tbody>
            {items.map((log) => (
              <tr key={log.id} className="border-b border-slate-100 text-slate-800 align-top">
                <td className="px-2 py-2 font-mono break-all">{log.createdAt.slice(0, 19)}</td>
                <td className="px-2 py-2 font-mono font-semibold break-all">{log.action}</td>
                <td className="px-2 py-2 font-mono break-all">
                  {log.targetType} / {log.targetId ?? '—'}
                </td>
                <td className="px-2 py-2 break-all">{log.actorId ?? '—'}</td>
                <td className="px-2 py-2">
                  <span
                    className={`inline-block rounded-full px-1.5 py-0.5 font-semibold ${
                      log.outcome === 'success' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {log.outcome}
                  </span>
                </td>
                <td className="px-2 py-2 font-mono text-slate-500 break-all">{log.requestId ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {nextCursor && (
        <button
          type="button"
          onClick={() => void load(nextCursor)}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
        >
          下一页 (cursor) →
        </button>
      )}
    </div>
  );
}
