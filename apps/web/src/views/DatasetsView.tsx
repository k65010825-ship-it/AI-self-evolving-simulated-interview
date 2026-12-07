import { useCallback, useEffect, useState } from 'react';
import type { EvalCaseView, EvalDatasetView } from '../../../../packages/contracts/src/management.ts';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function DatasetsView({ api }: { api: AdminApiClient }) {
  const [datasets, setDatasets] = useState<EvalDatasetView[]>([]);
  const [selected, setSelected] = useState<(EvalDatasetView & { cases: EvalCaseView[] }) | null>(null);
  const [name, setName] = useState('java-backend-regression');
  const [roleId, setRoleId] = useState<RoleId>('java-backend');
  const [version, setVersion] = useState('1.0.0');
  const [group, setGroup] = useState<'development' | 'internal_validation' | 'final_acceptance' | 'scenario_branch'>('development');
  const [caseSource, setCaseSource] = useState<'synthetic' | 'consented'>('synthetic');
  const [sourceGroup, setSourceGroup] = useState('grp-dev-1');
  const [authRef, setAuthRef] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.listDatasets();
      setDatasets(res.items);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载评测集失败');
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDataset = async (id: string) => {
    setError('');
    try {
      setSelected(await api.getDataset(id));
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载评测集明细失败');
    }
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const created = await api.createDataset({ name: name.trim(), roleId, version: version.trim(), group });
      setNotice(`已创建 draft 评测集 ${created.name} (${created.group})`);
      await load();
      await openDataset(created.id);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '创建评测集失败');
    } finally {
      setBusy(false);
    }
  };

  const handleImportSampleCase = async () => {
    if (!selected) return;
    if (caseSource === 'consented' && !authRef.trim()) {
      setError('consented 授权样本必须提供 authorizationRef（否则服务端将拒绝）。');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api.importDatasetCases(
        selected.id,
        [
          {
            id: `case-${Date.now()}`,
            roleId: selected.roleId,
            source: caseSource,
            sourceGroup: sourceGroup.trim() || undefined,
            labelSource: 'expert',
            ...(caseSource === 'consented' ? { authorizationRef: authRef.trim() } : {}),
            input: { question: '请对比分布式锁与数据库乐观锁在高并发下的边界。', skillId: 'database-concurrency' },
            expected: { keyPoints: ['锁粒度与租约', 'ABA/版本号冲突与重试'] },
          },
        ],
        crypto.randomUUID(),
      );
      setNotice(`已带 Idempotency-Key 导入 ${res.inserted} 条样例（replayed=${res.replayed}）。`);
      await load();
      await openDataset(selected.id);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '导入样例失败');
    } finally {
      setBusy(false);
    }
  };

  const handleFreeze = async () => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const frozen = await api.freezeDataset(selected.id, selected.version);
      setNotice(`评测集 ${frozen.name} 已冻结 (contentHash=${frozen.contentHash?.slice(0, 16)}...)`);
      await load();
      await openDataset(selected.id);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '冻结评测集失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">分组隔离评测集与 CAS 冻结</h2>
        <p className="text-sm text-slate-500">
          同源样本 `sourceGroup` 跨组严格隔离；`consented` 样本强制要求 `authorizationRef`；导入必须携带 `Idempotency-Key`。
        </p>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</div>}

      <form onSubmit={(e) => void handleCreate(e)} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 md:grid-cols-5">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="评测集名称" className="rounded-lg border border-slate-300 px-3 py-2 text-xs md:col-span-2" />
        <select value={roleId} onChange={(e) => setRoleId(e.target.value as RoleId)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
          <option value="java-backend">java-backend</option>
          <option value="web-frontend">web-frontend</option>
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value as typeof group)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
          <option value="development">development</option>
          <option value="internal_validation">internal_validation</option>
          <option value="final_acceptance">final_acceptance</option>
          <option value="scenario_branch">scenario_branch</option>
        </select>
        <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">
          + 创建评测集
        </button>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          {datasets.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => void openDataset(d.id)}
              className={`w-full rounded-xl border p-4 text-left ${
                selected?.id === d.id ? 'border-cyan-600 bg-cyan-50/40' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">{d.name} (v{d.version})</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium">{d.status}</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {d.roleId} · group={d.group} · 样例 {d.itemCount} 条
              </div>
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          {!selected ? (
            <p className="text-sm text-slate-500">点击左侧评测集查看样例或执行导入 / 冻结。</p>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-900">{selected.name}</h3>
                  <div className="text-xs text-slate-500">
                    status={selected.status} · group={selected.group} · items={selected.itemCount}
                  </div>
                </div>
                {selected.status === 'draft' && (
                  <button type="button" disabled={busy} onClick={() => void handleFreeze()} className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white">
                    CAS 冻结评测集
                  </button>
                )}
              </div>

              {selected.status === 'draft' && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs font-semibold text-slate-800">幂等导入样例（带 Idempotency-Key）</div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select value={caseSource} onChange={(e) => setCaseSource(e.target.value as typeof caseSource)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                      <option value="synthetic">synthetic</option>
                      <option value="consented">consented</option>
                    </select>
                    <input value={sourceGroup} onChange={(e) => setSourceGroup(e.target.value)} placeholder="sourceGroup" className="rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                    <input value={authRef} onChange={(e) => setAuthRef(e.target.value)} placeholder="consented 授权编号" className="rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                  </div>
                  <button type="button" disabled={busy} onClick={() => void handleImportSampleCase()} className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">
                    导入 1 条样例
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {selected.cases.map((c) => (
                  <div key={c.id} className="rounded border border-slate-200 p-2.5 text-xs">
                    <div className="font-mono text-slate-700">
                      {c.id} · {c.source} ({c.labelSource}) · group={c.sourceGroup ?? '—'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
