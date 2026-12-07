import { useCallback, useEffect, useState } from 'react';
import type { AlertView, FeedbackView, MetricSnapshotView } from '../../../../packages/contracts/src/management.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function MonitoringView({ api }: { api: AdminApiClient }) {
  const [snapshots, setSnapshots] = useState<MetricSnapshotView[]>([]);
  const [insufficientData, setInsufficientData] = useState(false);
  const [alerts, setAlerts] = useState<AlertView[]>([]);
  const [feedback, setFeedback] = useState<FeedbackView[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [mRes, aRes, fRes] = await Promise.all([api.metrics(), api.alerts(), api.feedback()]);
      setSnapshots(mRes.items);
      setInsufficientData(mRes.insufficientData);
      setAlerts(aRes.items);
      setFeedback(fRes.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载只读监控失败');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">只读监控看板</h2>
          <p className="text-sm text-slate-500">严格只读，刷新不会触发模型、评测、策略改动或写入审计日志。</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          刷新快照
        </button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">指标快照与分子 / 分母明细</h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            insufficientData: {String(insufficientData)}
          </span>
        </div>
        {snapshots.length === 0 ? (
          <p className="text-sm text-slate-500">暂无指标快照（诚实保留空态，不补造 0）。</p>
        ) : (
          <div className="space-y-4">
            {snapshots.map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    <strong>{s.id}</strong> · scope={s.scope} · source={s.dataSource} · version={s.applicableVersion ?? '—'}
                  </span>
                  <span className="rounded bg-cyan-50 px-2 py-0.5 font-semibold text-cyan-800">
                    evidenceKind={s.evidenceKind} · sampleSize={s.sampleSize}
                  </span>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 pr-4">指标</th>
                        <th className="py-1.5 pr-4">分子 (numerator)</th>
                        <th className="py-1.5 pr-4">分母 (denominator)</th>
                        <th className="py-1.5 pr-4">数值 (value)</th>
                        <th className="py-1.5">证据来源</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.measures.map((m) => (
                        <tr key={m.name} className="border-b border-slate-100 text-slate-800">
                          <td className="py-1.5 pr-4 font-mono">{m.name}</td>
                          <td className="py-1.5 pr-4">{m.numerator}</td>
                          <td className="py-1.5 pr-4">{m.denominator}</td>
                          <td className="py-1.5 pr-4 font-semibold">{m.value === null ? 'null' : `${(m.value * 100).toFixed(2)}%`}</td>
                          <td className="py-1.5">{m.evidenceKind} ({m.source})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">系统告警 ({alerts.length})</h3>
          {alerts.length === 0 ? (
            <p className="text-sm text-slate-500">暂无告警。</p>
          ) : (
            <div className="space-y-2">
              {alerts.map((a) => (
                <div key={a.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      [{a.severity.toUpperCase()}] {a.code}
                    </span>
                    <span className="text-slate-500">{a.status}</span>
                  </div>
                  <p className="mt-1 text-slate-700">{a.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">授权回传产品反馈 ({feedback.length})</h3>
          {feedback.length === 0 ? (
            <p className="text-sm text-slate-500">暂无产品反馈。</p>
          ) : (
            <div className="space-y-2">
              {feedback.map((f) => (
                <div key={f.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{f.category}</span>
                    <span className="text-slate-600">评分 {f.rating ?? '—'} · {f.status}</span>
                  </div>
                  {f.message && <p className="mt-1 text-slate-700">{f.message}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
