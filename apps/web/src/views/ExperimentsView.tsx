import { useCallback, useEffect, useState } from 'react';
import type { EvalDatasetView, ExperimentResultsView, ExperimentView } from '../../../../packages/contracts/src/management.ts';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function ExperimentsView({ api }: { api: AdminApiClient }) {
  const [experiments, setExperiments] = useState<ExperimentView[]>([]);
  const [datasets, setDatasets] = useState<EvalDatasetView[]>([]);
  const [selectedResults, setSelectedResults] = useState<ExperimentResultsView | null>(null);

  const [roleId, setRoleId] = useState<RoleId>('java-backend');
  const [datasetId, setDatasetId] = useState('');
  const [maxLlmCalls, setMaxLlmCalls] = useState(50);
  const [maxCostUnits, setMaxCostUnits] = useState(10000);
  const [deadlineMinutes, setDeadlineMinutes] = useState(15);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [eRes, dRes] = await Promise.all([api.listExperiments(), api.listDatasets()]);
      setExperiments(eRes.items);
      const frozen = dRes.items.filter((d) => d.status === 'frozen');
      setDatasets(frozen);
      if (frozen[0] && !datasetId) setDatasetId(frozen[0].id);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载实验失败');
    }
  }, [api, datasetId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!datasetId) {
      setError('只能基于已冻结 (frozen) 的评测集创建受控实验。');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const created = await api.createExperiment({
        roleId,
        baselinePolicyVersion: 'baseline-v0',
        candidatePolicyVersion: 'candidate-v1',
        datasetId,
        thresholds: { minHitRate: 0.75 },
        executionBudget: { maxLlmCalls, maxCostUnits, deadlineMinutes },
      });
      setNotice(`已创建实验 ${created.id}（deploymentStatus=${created.deploymentStatus}）`);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '创建实验失败');
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorize = async (exp: ExperimentView) => {
    setBusy(true);
    setError('');
    try {
      const exec = await api.authorizeExperiment(exp.id, {
        kind: 'evaluate',
        budget: exp.executionBudget,
      });
      setNotice(`已登记带预算执行任务 ${exec.id} (${exec.status})，等待受控执行器消费。`);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '授权执行失败');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (expId: string) => {
    setBusy(true);
    setError('');
    try {
      await api.cancelExperiment(expId, '管理员在管理控制台主动取消运行');
      setNotice(`实验 ${expId} 已取消`);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '取消实验失败');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe501 = async (expId: string) => {
    setError('');
    setNotice('');
    try {
      await api.probeApproval501(expId);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 501) {
        setNotice(`已核验发布保护门禁：HTTP 501 (${err.code}) — 正式发布未验收前绝不放行，且已写入失败审计日志。`);
      } else {
        setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '验证 501 门禁失败');
      }
    }
  };

  const handleViewResults = async (expId: string) => {
    setError('');
    try {
      setSelectedResults(await api.experimentResults(expId));
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '读取逐例结果失败');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">受控策略实验与 501 发布门禁</h2>
          <p className="text-sm text-slate-500">
            只可基于已冻结评测集创建；真实发布审批端点严格固定返回 <code className="rounded bg-slate-100 px-1">501 NOT_IMPLEMENTED</code> 并记失败审计。
          </p>
        </div>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">deploymentStatus = not_published</span>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</div>}

      <form onSubmit={(e) => void handleCreate(e)} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 md:grid-cols-6">
        <select value={roleId} onChange={(e) => setRoleId(e.target.value as RoleId)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs">
          <option value="java-backend">java-backend</option>
          <option value="web-frontend">web-frontend</option>
        </select>
        <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs md:col-span-2">
          {datasets.length === 0 ? (
            <option value="">（需先在「评测集」冻结至少 1 个数据集）</option>
          ) : (
            datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} v{d.version} ({d.group})
              </option>
            ))
          )}
        </select>
        <input type="number" min={1} max={10000} value={maxLlmCalls} onChange={(e) => setMaxLlmCalls(Number(e.target.value) || 50)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs" title="maxLlmCalls" />
        <input type="number" min={1} max={240} value={deadlineMinutes} onChange={(e) => setDeadlineMinutes(Number(e.target.value) || 15)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs" title="deadlineMinutes" />
        <button type="submit" disabled={busy || !datasetId} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">
          创建实验 (baseline → candidate)
        </button>
      </form>

      <div className="space-y-3">
        {experiments.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">暂无受控实验。</div>
        ) : (
          experiments.map((e) => (
            <div key={e.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {e.id} · {e.roleId} ({e.baselinePolicyVersion} vs {e.candidatePolicyVersion})
                  </div>
                  <div className="mt-1 font-mono text-xs text-slate-500">
                    status={e.status} · deploymentStatus={e.deploymentStatus} · budget calls={e.executionBudget.maxLlmCalls}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {e.status === 'created' && (
                    <button type="button" disabled={busy} onClick={() => void handleAuthorize(e)} className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white">
                      授权执行任务
                    </button>
                  )}
                  {(e.status === 'created' || e.status === 'running') && (
                    <button type="button" disabled={busy} onClick={() => void handleCancel(e.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
                      取消
                    </button>
                  )}
                  <button type="button" onClick={() => void handleViewResults(e.id)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
                    逐例结果
                  </button>
                  <button type="button" onClick={() => void handleProbe501(e.id)} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">
                    验证发布拦截 (501)
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {selectedResults && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">实验逐例结果 · {selectedResults.experimentId}</h3>
            <span className="text-xs font-mono text-slate-600">deploymentStatus={selectedResults.deploymentStatus}</span>
          </div>
          {selectedResults.caseResults.length === 0 ? (
            <p className="text-xs text-slate-500">尚无执行器回传结果（不产生虚构分数）。</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5">Case ID</th>
                  <th className="py-1.5">Baseline</th>
                  <th className="py-1.5">Candidate</th>
                  <th className="py-1.5">Hit / Excluded</th>
                </tr>
              </thead>
              <tbody>
                {selectedResults.caseResults.map((c) => (
                  <tr key={c.caseId} className="border-b border-slate-100">
                    <td className="py-1.5 font-mono">{c.caseId}</td>
                    <td className="py-1.5">{c.baselineScore === null ? 'null' : c.baselineScore}</td>
                    <td className="py-1.5">{c.candidateScore === null ? 'null' : c.candidateScore}</td>
                    <td className="py-1.5">{c.excluded ? `excluded (${c.exclusionReason ?? ''})` : String(c.hit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
