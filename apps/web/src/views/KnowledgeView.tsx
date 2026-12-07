import { useCallback, useEffect, useState } from 'react';
import type {
  KnowledgeItemView,
  KnowledgeReviewRecord,
  KnowledgeSourceView,
  LearningResourceView,
} from '../../../../packages/contracts/src/management.ts';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import { AdminApiClient, AdminApiError } from '../lib/api.ts';

export function KnowledgeView({ api }: { api: AdminApiClient }) {
  const [roleFilter, setRoleFilter] = useState<'all' | RoleId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'reviewed'>('all');
  const [sources, setSources] = useState<KnowledgeSourceView[]>([]);
  const [items, setItems] = useState<KnowledgeItemView[]>([]);
  const [resources, setResources] = useState<LearningResourceView[]>([]);
  const [selected, setSelected] = useState<KnowledgeItemView | null>(null);
  const [reviews, setReviews] = useState<KnowledgeReviewRecord[]>([]);
  const [checks, setChecks] = useState({
    technicalAccuracy: false,
    scoringClarity: false,
    sourceAlignment: false,
    roleFit: false,
  });
  const [reviewNote, setReviewNote] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // New draft knowledge quick form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newId, setNewId] = useState('');
  const [newRole, setNewRole] = useState<RoleId>('java-backend');
  const [newSkill, setNewSkill] = useState('spring-transactions');
  const [newQuestion, setNewQuestion] = useState('');
  const [newSourceId, setNewSourceId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [sRes, kRes, rRes] = await Promise.all([
        api.listSources(),
        api.listKnowledge({
          ...(roleFilter !== 'all' ? { roleId: roleFilter } : {}),
          ...(statusFilter !== 'all' ? { reviewStatus: statusFilter } : {}),
        }),
        api.listResources(),
      ]);
      setSources(sRes.items);
      setItems(kRes.items);
      setResources(rRes.items);
      if (sRes.items[0] && !newSourceId) setNewSourceId(sRes.items[0].id);
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '加载知识与来源失败');
    }
  }, [api, roleFilter, statusFilter, newSourceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openItem = async (item: KnowledgeItemView) => {
    setSelected(item);
    setChecks({ technicalAccuracy: false, scoringClarity: false, sourceAlignment: false, roleFit: false });
    setReviewNote('');
    setNotice('');
    try {
      const res = await api.knowledgeReviews(item.id);
      setReviews(res.items);
    } catch {
      setReviews([]);
    }
  };

  const handleReview = async (decision: 'approve' | 'reject' | 'deprecate') => {
    if (!selected || !selected.contentHash) {
      setError('缺少内容摘要 contentHash，无法绑定审核版本。');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await api.reviewKnowledge(selected.id, {
        decision,
        expectedVersion: selected.version,
        contentHash: selected.contentHash,
        checks,
        ...(reviewNote.trim() ? { note: reviewNote.trim() } : {}),
      });
      setSelected(updated);
      setNotice(`审核决定 ${decision} 已记录，当前状态：${updated.reviewStatus}`);
      const revRes = await api.knowledgeReviews(updated.id);
      setReviews(revRes.items);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '提交审核决定失败');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDraft = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newId.trim() || !newQuestion.trim() || !newSourceId) return;
    setBusy(true);
    setError('');
    try {
      await api.createKnowledge({
        id: newId.trim(),
        roleId: newRole,
        skillId: newSkill.trim(),
        questionType: 'technical',
        difficulty: 3,
        question: newQuestion.trim(),
        keyPoints: ['核心原理阐述', '边界条件与工程权衡'],
        version: '1.0.0',
        sourceIds: [newSourceId],
        rubric: {
          id: `rubric-${newId.trim()}`,
          version: '1.0.0',
          criteria: [
            {
              criterionId: 'correctness',
              dimension: 'correctness',
              description: '技术事实与前提准确',
              maxScore: 60,
              weight: 0.6,
              anchors: [
                { score: 0, description: '核心事实错误' },
                { score: 60, description: '阐述完整且准确' },
              ],
              evidenceRule: { requiresQuote: true },
            },
            {
              criterionId: 'depth',
              dimension: 'depth',
              description: '取舍与边界分析深入',
              maxScore: 40,
              weight: 0.4,
              anchors: [
                { score: 0, description: '无取舍分析' },
                { score: 40, description: '结合场景明确利弊' },
              ],
              evidenceRule: { requiresQuote: true },
            },
          ],
        },
      });
      setShowNewForm(false);
      setNewId('');
      setNewQuestion('');
      setNotice('已创建 draft 题目及对应双维度 rubric（待人工审核）。');
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '创建草案失败');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewResource = async (resId: string, decision: 'approve' | 'reject') => {
    setBusy(true);
    setError('');
    try {
      await api.reviewResource(resId, decision);
      setNotice(`学习资源 ${resId} 已执行 ${decision}`);
      await load();
    } catch (err) {
      setError(err instanceof AdminApiError ? `${err.code}: ${err.message}` : '资源审核失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">知识库与 5 重门控人工审核</h2>
          <p className="text-sm text-slate-500">
            批准为 reviewed 前由服务端强校验：4 项人工勾选全真、有效来源在 90 天内 content-checked、权重和=1、完整递增锚点、绑定 contentHash。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewForm((prev) => !prev)}
          className="rounded-lg bg-cyan-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-800"
        >
          {showNewForm ? '收起新建表单' : '+ 新建待审草案题目'}
        </button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</div>}

      {showNewForm && (
        <form onSubmit={(e) => void handleCreateDraft(e)} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 md:grid-cols-2">
          <input
            required
            placeholder="题目 ID（如 k-dev-java-lock）"
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select value={newRole} onChange={(e) => setNewRole(e.target.value as RoleId)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="java-backend">java-backend</option>
            <option value="web-frontend">web-frontend</option>
          </select>
          <input
            required
            placeholder="技能 ID（如 java-concurrency / react）"
            value={newSkill}
            onChange={(e) => setNewSkill(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select value={newSourceId} onChange={(e) => setNewSourceId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} ({s.verificationStatus})
              </option>
            ))}
          </select>
          <textarea
            required
            rows={2}
            placeholder="输入完整面试题干..."
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm md:col-span-2"
          />
          <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white md:w-fit">
            提交创建 draft
          </button>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="all">全部岗位</option>
              <option value="java-backend">Java 后端</option>
              <option value="web-frontend">Web 前端</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="all">全部状态</option>
              <option value="draft">待审草案 (draft)</option>
              <option value="reviewed">已过审 (reviewed)</option>
            </select>
          </div>

          <div className="space-y-2">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void openItem(item)}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  selected?.id === item.id ? 'border-cyan-600 bg-cyan-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-700">
                    {item.id} · {item.roleId} / {item.skillId} · v{item.version}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      item.reviewStatus === 'reviewed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.reviewStatus}
                  </span>
                </div>
                <div className="mt-1.5 text-sm font-medium text-slate-900">{item.question}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          {!selected ? (
            <p className="text-sm text-slate-500">点击左侧任意题目查看来源、量规锚点并执行 5 项审核门控。</p>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-mono text-slate-500">{selected.id}</div>
                <h3 className="mt-1 text-base font-bold text-slate-900">{selected.question}</h3>
                <div className="mt-2 rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-600 break-all">
                  expectedVersion={selected.version}
                  <br />
                  contentHash={selected.contentHash ?? 'null'}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700">关联来源 ({selected.sources.length})</h4>
                {selected.sources.map((s) => (
                  <div key={s.id} className="mt-1 text-xs text-slate-600">
                    • {s.title} [{s.verificationStatus}] (checked: {s.lastCheckedAt ?? 'null'})
                  </div>
                ))}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700">评分量规 (v{selected.rubric.version})</h4>
                {selected.rubric.criteria.map((c) => (
                  <div key={c.criterionId} className="mt-1 rounded border border-slate-100 bg-slate-50 p-2 text-xs">
                    <div className="font-semibold text-slate-800">
                      {c.criterionId} ({c.dimension ?? '—'}) · weight={c.weight} · max={c.maxScore}
                    </div>
                    <div className="text-slate-600">{c.description}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-slate-200 pt-3">
                <h4 className="text-xs font-semibold text-slate-900">人工 4 项确认检查（approve 必须全选）</h4>
                {(
                  [
                    ['technicalAccuracy', '技术事实与核心考点准确无误'],
                    ['scoringClarity', '评分维度与锚点描述清晰可判'],
                    ['sourceAlignment', '权威来源核验一致且未过期'],
                    ['roleFit', '符合目标岗位难度与考察侧重'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={checks[key]}
                      onChange={(e) => setChecks((prev) => ({ ...prev, [key]: e.target.checked }))}
                    />
                    {label}
                  </label>
                ))}
                <input
                  placeholder="审核备注（可选）"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReview('approve')}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    审核通过 (Approve)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReview('reject')}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    退回修订 (Reject)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReview('deprecate')}
                    className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700"
                  >
                    降级废弃
                  </button>
                </div>
              </div>

              {reviews.length > 0 && (
                <div className="border-t border-slate-200 pt-3">
                  <h4 className="text-xs font-semibold text-slate-700">审核记录 ({reviews.length})</h4>
                  {reviews.map((r) => (
                    <div key={r.id} className="mt-1 text-[11px] text-slate-600">
                      [{r.targetType}] {r.decision}: {r.fromStatus} → {r.toStatus} ({r.createdAt.slice(0, 19)})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">学习资源审核 ({resources.length})</h3>
        <div className="grid gap-3 md:grid-cols-2">
          {resources.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs">
              <div>
                <div className="font-semibold text-slate-900">
                  {r.title} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5">{r.reviewStatus}</span>
                </div>
                <div className="text-slate-500">
                  {r.roleId} · {r.provider} · {r.estimatedMinutes ?? '—'} 分钟
                </div>
              </div>
              {r.reviewStatus === 'draft' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReviewResource(r.id, 'approve')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white"
                >
                  通过资源
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
