import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopBridge, LocalLearningStatusView, RsiSandboxRunResult } from '../../shared/bridge.ts';
import type { LocalExperimentActionResult, LocalExperimentStatus } from '../../../../../packages/contracts/src/local-experiment.ts';
import type { LocalReflectionListView } from '../../../../../packages/contracts/src/local-presentation.ts';
import type { RoleList } from '../../../../../packages/contracts/src/role-catalog.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import { sfx } from '../lib/sfx.ts';

const FINDING_LABELS: Record<string, string> = {
  coverage_gap: '技能覆盖缺口',
  repeated_question: '题目重复',
  plan_mismatch: '偏离计划',
  insufficient_evidence: '独立作答<3题',
  assisted_evidence: '含提示辅助',
};

const PAIR_REASON_LABELS: Record<string, string> = {
  learning_not_verified: '练习尚未通过宿主核验',
  learning_outside_window: '练习完成超出预测有效期',
  prediction_after_retest_exposure: '预测签发晚于复测曝光',
  prediction_expired: '预测已过期',
  question_repeated: '使用了与原场相同的题目（禁止原题刷分）',
  session_reused: '未跨新会话开展复测',
  role_mismatch: '岗位不一致',
  skill_mismatch: '技能维度不一致',
  difficulty_mismatch: '难度层级不匹配',
  rubric_mismatch: '评分量规版本不匹配',
  reference_missing: '缺少独立参考评分复核',
  reference_mismatch: '参考评分标识不匹配',
  reference_unverified: '参考评分未经过核验',
  assisted_answer: '复测作答使用了提示辅助',
  data_mode_mismatch: '数据模式不匹配',
  unverified_data_mode: '未验证数据模式不可校准',
  model_source_unverified: '模型评分来源未核验',
};

export function LabPanel({
  active,
  bridge,
  initialRoleId,
  demoMode,
  auditMode,
  onToast,
  onGoTasks,
}: {
  active: boolean;
  bridge: DesktopBridge;
  initialRoleId?: RoleId;
  demoMode: boolean;
  auditMode: boolean;
  onToast: (msg: string) => void;
  onGoTasks: (roleId: RoleId) => void;
}) {
  const [roleId, setRoleId] = useState<RoleId>(initialRoleId ?? 'java-backend');
  const [tab, setTab] = useState<'rsi' | 'student'>('rsi');
  const [roles, setRoles] = useState<RoleList | null>(null);
  const [reflections, setReflections] = useState<LocalReflectionListView | null>(null);
  const [expStatus, setExpStatus] = useState<LocalExperimentStatus | null>(null);
  const [learningStatus, setLearningStatus] = useState<LocalLearningStatusView | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [lastAction, setLastAction] = useState<LocalExperimentActionResult | null>(null);
  const [sandboxResult, setSandboxResult] = useState<RsiSandboxRunResult | null>(null);
  const [sandboxRolledBack, setSandboxRolledBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollBoxRef.current) scrollBoxRef.current.scrollTop = 0;
  }, [tab, roleId]);

  useEffect(() => {
    if (initialRoleId) {
      setRoleId(initialRoleId);
    }
  }, [initialRoleId]);

  const load = useCallback(async () => {
    const [roRes, refRes, expRes, learnRes] = await Promise.all([
      bridge.listRoles(),
      bridge.listReflections({ roleId, offset: 0, limit: 20 }),
      bridge.getExperimentStatus(roleId),
      bridge.getLearningStatus(roleId),
    ]);
    if (roRes.ok) setRoles(roRes.data);
    if (refRes.ok) {
      setReflections(refRes.data);
      const items = refRes.data.items;
      setSelectedSessionId((prev) => (items.some((r) => r.sessionId === prev) ? prev : items[0]?.sessionId ?? ''));
    }
    if (expRes.ok) setExpStatus(expRes.data);
    if (learnRes.ok) setLearningStatus(learnRes.data);
  }, [bridge, roleId]);

  useEffect(() => {
    if (!active) return;
    void load();
  }, [active, load]);

  useEffect(() => {
    setSandboxResult(null);
    setSandboxRolledBack(false);
    setLastAction(null);
  }, [roleId, demoMode]);

  const currentRole = roles?.find((r) => r.id === roleId);
  const reviewedCount = currentRole
    ? currentRole.skills.reduce((a, s) => a + s.reviewedCount, 0) +
      currentRole.behavioralSkills.reduce((a, s) => a + s.reviewedCount, 0)
    : 0;
  const draftCount = currentRole
    ? currentRole.skills.reduce((a, s) => a + s.draftCount, 0) +
      currentRole.behavioralSkills.reduce((a, s) => a + s.draftCount, 0)
    : 0;

  const reflectionItems = reflections?.items ?? [];
  const selectedReflection = reflectionItems.find((r) => r.sessionId === selectedSessionId) ?? reflectionItems[0] ?? null;
  const currentExperiment = expStatus?.available ? expStatus.experiments.find((e) => e.experimentId === `exp-${roleId}-local`) ?? expStatus.experiments[0] ?? null : null;

  const handleEvaluateOffline = async () => {
    if (!selectedReflection) {
      onToast('需要先完成一场面试并生成反思后，才能运行受控离线策略评估。');
      return;
    }
    setBusy(true);
    try {
      const nextPreviewId = `preview-next-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const res = await bridge.evaluateExperiment({
        operationId: `exp-eval-${Date.now()}`,
        experimentId: `exp-${roleId}-local`,
        roleId,
        sourceSessionId: selectedReflection.sessionId,
        ...(currentExperiment ? { expectedRegistryVersion: currentExperiment.registryVersion } : {}),
        nextSessionId: nextPreviewId,
        developmentGroupIds: [],
        developmentSessionIds: [],
      });
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.confirm();
      setSandboxResult(null);
      setLastAction(res.data);
      onToast(
        res.data.status === 'evaluated_activated_offline'
          ? `离线实验已生成候选预览：${res.data.activePolicyId}（not_published）`
          : `离线实验执行结果：${res.data.status}（仅本地预览，未发布）`,
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleRunSandbox = async () => {
    setBusy(true);
    try {
      const res = await bridge.runRsiSandbox(roleId);
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.confirm();
      setSandboxResult(res.data);
      setSandboxRolledBack(false);
      onToast('合成沙盒复现完成（0 付费调用 · 不写正式数据库 · not_published）');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (expId: string, registryVersion: number, initialPolicyId: string) => {
    setBusy(true);
    try {
      const res = await bridge.rollbackExperiment({
        operationId: `exp-rb-${Date.now()}`,
        experimentId: expId,
        roleId,
        expectedRegistryVersion: registryVersion,
        targetPolicyId: initialPolicyId,
        reason: '用户一键回退至基线策略',
      });
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.tick();
      setLastAction(res.data);
      onToast(`已安全回退至基线策略 ${res.data.activePolicyId}`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  // Derive unified display state for the 4-step pipeline + stage metrics
  const viewingSandbox = sandboxResult !== null;
  const activeCandidate = viewingSandbox ? sandboxResult.change : selectedReflection?.candidate?.changes[0] ?? null;
  const activeMetrics = viewingSandbox ? sandboxResult.metrics : selectedReflection?.metrics ?? null;
  const activeFindings = viewingSandbox ? sandboxResult.findings : selectedReflection?.findings ?? [];

  const isRealExperimentCandidateActive = Boolean(
    currentExperiment && currentExperiment.activePolicyId !== currentExperiment.initialPolicyId,
  );
  const currentDepth = viewingSandbox
    ? sandboxRolledBack
      ? sandboxResult.rollbackVerified?.restoredDepth ?? sandboxResult.oldDepth
      : sandboxResult.previewDepth
    : isRealExperimentCandidateActive
      ? 1
      : 2;

  const evalSummary = viewingSandbox
    ? sandboxResult.evaluation
    : lastAction?.evaluation
      ? {
          baselineMatched: lastAction.evaluation.baselineMatched,
          candidateMatched: lastAction.evaluation.candidateMatched,
          total: lastAction.evaluation.total,
          baselineRate: lastAction.evaluation.baselineMatched / lastAction.evaluation.total,
          candidateRate: lastAction.evaluation.candidateMatched / lastAction.evaluation.total,
          delta: lastAction.evaluation.delta,
          regressions: lastAction.evaluation.regressions,
        }
      : null;

  const pipelineStep = (() => {
    if (viewingSandbox) return 4;
    if (lastAction?.status === 'rolled_back' || isRealExperimentCandidateActive || lastAction?.evaluation) return 4;
    if (selectedReflection?.candidate) return 2;
    if (selectedReflection) return 1;
    return 0;
  })();

  const gateChecks = activeMetrics
    ? [
        {
          label: '无提示辅助作答',
          pass: !activeFindings.some((f) => f.code === 'assisted_evidence'),
          detail: activeFindings.some((f) => f.code === 'assisted_evidence') ? '已自动隔离' : '达标',
        },
        {
          label: '独立有效作答 ≥ 3 题',
          pass: !activeFindings.some((f) => f.code === 'insufficient_evidence'),
          detail: activeFindings.some((f) => f.code === 'insufficient_evidence') ? '题数不足' : '达标',
        },
        {
          label: '技能覆盖率 < 75%',
          pass: activeMetrics.skillCoverage.value !== null && activeMetrics.skillCoverage.value < 0.75,
          detail: `${Math.round((activeMetrics.skillCoverage.value ?? 0) * 100)}%`,
        },
        {
          label: '单技能连续追问 ≥ 3 题',
          pass: activeMetrics.longestSkillRun >= 3,
          detail: `连追 ${activeMetrics.longestSkillRun} 题`,
        },
      ]
    : [];

  const assignments = learningStatus?.available ? learningStatus.assignments : [];
  const pairedCount = assignments.filter((a) => a.retestPair?.status === 'eligible').length;

  return (
    <section className={`panel${active ? ' active' : ''}`} id="lab">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">06</span>
          <h1>进化实验室</h1>
          <span
            className="boundary-tag"
            title="策略发布状态固定为 not_published；管理端审批接口保留 HTTP 501 门禁，离线实验绝不自动发布。"
          >
            未发布
          </span>
          {viewingSandbox && (
            <span className="boundary-tag amber" title="当前展示合成沙盒确定性复现结果，不写入真实 SQLite 档案">
              合成沙盒 · 不写库
            </span>
          )}
        </div>
        <div className="page-head-right">
          <div className="seg-rail">
            <button type="button" className={`seg-btn${roleId === 'java-backend' ? ' active' : ''}`} onClick={() => setRoleId('java-backend')}>
              Java 后端
            </button>
            <button type="button" className={`seg-btn${roleId === 'web-frontend' ? ' active' : ''}`} onClick={() => setRoleId('web-frontend')}>
              Web 前端
            </button>
          </div>
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box" ref={scrollBoxRef}>
          {auditMode && (
            <div className="audit-strip">
              deploymentStatus={expStatus?.deploymentStatus ?? 'not_published'} · productionPublished=false · 校准门槛 ≥{' '}
              {reflections?.calibration.minimumPairs ?? 8} 对 / ≥ {reflections?.calibration.minimumStudents ?? 2} 生 · liveModelCalls=0
            </div>
          )}

          <div className="metric-rail">
            <div className="metric-cell">
              <div className="metric-val" style={{ color: currentDepth < 2 ? '#ffe8a3' : '#f4ffff' }}>
                Depth {currentDepth}
              </div>
              <div className="metric-label">当前最大同技连追深度</div>
              <div className="metric-sub">
                {viewingSandbox
                  ? sandboxRolledBack
                    ? '合成沙盒已回退基线'
                    : '合成沙盒离线预览激活'
                  : isRealExperimentCandidateActive
                    ? `离线实验 ${currentExperiment?.activePolicyId}`
                    : '基线策略 (默认 maxFollowupDepth=2)'}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-val gold">
                {evalSummary
                  ? `${Math.round(evalSummary.baselineRate * 100)}% → ${Math.round(evalSummary.candidateRate * 100)}%`
                  : '--'}
              </div>
              <div className="metric-label">隔离验证集命中率</div>
              <div className="metric-sub">
                {evalSummary
                  ? `净提升 +${Math.round(evalSummary.delta * 100)}% · ${evalSummary.regressions} 回归`
                  : '点击下方评测或合成沙盒查看 A/B 对比'}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-val">
                {reviewedCount} / {draftCount}
              </div>
              <div className="metric-label">已过审 / 草案题数</div>
              <div className="metric-sub">绝不将 draft 题冒充为已过审</div>
            </div>
            <div className="metric-cell">
              <div className="metric-val" style={{ fontSize: 26 }}>
                {auditMode ? expStatus?.deploymentStatus ?? 'not_published' : '未正式上线'}
              </div>
              <div className="metric-label">发布安全门禁</div>
              <div className="metric-sub">人工未验收固定拦截</div>
            </div>
          </div>

          <div className="tab-rail">
            <div className="tab-links">
              <button type="button" className={`tab-link${tab === 'rsi' ? ' active' : ''}`} onClick={() => setTab('rsi')}>
                Agent 策略进化 (RSI)
              </button>
              <button type="button" className={`tab-link${tab === 'student' ? ' active' : ''}`} onClick={() => setTab('student')}>
                学生复测闭环 ({assignments.length})
              </button>
            </div>
            {tab === 'rsi' && (
              <div style={{ display: 'flex', gap: 10, paddingBottom: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn secondary sm"
                  disabled={busy || !selectedReflection}
                  onClick={() => void handleEvaluateOffline()}
                >
                  对选中场次运行评测 ↗
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => void handleRunSandbox()}>
                  一键合成沙盒复现 [不写库] ↗
                </button>
              </div>
            )}
          </div>

          {tab === 'rsi' && (
            <>
              <div className="route-track" aria-label="Agent 策略自进化四步管线">
                {[
                  { n: '01', name: '场次反思', meta: selectedReflection || viewingSandbox ? '已诊断指标与发现项' : '等待已完成场次' },
                  { n: '02', name: '候选 Diff', meta: activeCandidate ? `depth ${activeCandidate.from} → ${activeCandidate.to}` : '未触发明确候选' },
                  { n: '03', name: '防泄露评测', meta: evalSummary ? `${evalSummary.baselineMatched}/${evalSummary.total} → ${evalSummary.candidateMatched}/${evalSummary.total}` : '待运行合成验证集' },
                  {
                    n: '04',
                    name: '离线激活 / 回退',
                    meta: viewingSandbox ? (sandboxRolledBack ? '已验证回退' : '沙盒离线激活') : isRealExperimentCandidateActive ? '离线激活中' : '守门未放行',
                  },
                ].map((step, i) => {
                  const done = pipelineStep >= i + 1;
                  const current = pipelineStep === i + 1;
                  return (
                    <div key={step.n} className={`route-node${done ? ' cleared' : ''}${current ? ' selected' : ''}`} style={{ cursor: 'default' }}>
                      <span className="route-dot">{done ? '✓' : step.n}</span>
                      <span className="route-title">{step.name}</span>
                      <span className="route-meta">{step.meta}</span>
                    </div>
                  );
                })}
              </div>

              <div className="evolution-stage">
                <div>
                  <div className="sec-title">
                    <span>策略自进化触发门槛 (4 项全满足才提参)</span>
                    <span className="sub-meta">{viewingSandbox ? '合成沙盒场次' : selectedReflection ? selectedReflection.sessionId.slice(0, 14) : '无样本'}</span>
                  </div>
                  {gateChecks.length === 0 ? (
                    <div className="body-copy" style={{ color: '#a9d8f2' }}>
                      完成任意一场面试或点击右上角「一键合成沙盒复现」，即可实时检验 4 项触发条件。
                    </div>
                  ) : (
                    <div className="gate-list">
                      {gateChecks.map((g) => (
                        <div key={g.label} className={`gate-item${g.pass ? ' pass' : ''}`}>
                          <span>{g.label}</span>
                          <span className="gate-mark">
                            {g.pass ? '✓' : '○'} {g.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="sec-title">
                    <span>参数变更 Diff 与验证集 A/B 对比</span>
                    {viewingSandbox && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        {sandboxResult.rollbackVerified && (
                          <button
                            type="button"
                            className="util-btn"
                            onClick={() => {
                              sfx.tick();
                              setSandboxRolledBack((v) => !v);
                            }}
                          >
                            {sandboxRolledBack ? '重新查看候选激活' : '一键回退基线'}
                          </button>
                        )}
                        <button type="button" className="util-btn" onClick={() => setSandboxResult(null)}>
                          退出沙盒预览
                        </button>
                      </div>
                    )}
                  </div>

                  {activeCandidate ? (
                    <div className="quote-rule" style={{ borderLeftColor: '#ffe8a3' }}>
                      <strong>
                        受限调参：{activeCandidate.parameter} 从 {activeCandidate.from} → {activeCandidate.to}
                      </strong>
                      <div className="sub-meta" style={{ marginTop: 4 }}>
                        触发原因：单技能连追过长导致其他能力覆盖不足（受限单参数调整，不越界修改核心评分规则）
                      </div>
                    </div>
                  ) : (
                    <div className="quote-rule">
                      <strong>当前场次未触发策略改写</strong>
                      <div className="sub-meta" style={{ marginTop: 4 }}>
                        系统守门原则：仅在无辅助长连追且覆盖不足时提议候选项，普通健康场次不盲目调参。点击上方「一键合成沙盒复现」可立即演练完整 A/B 进化闭环。
                      </div>
                    </div>
                  )}

                  {evalSummary && (
                    <div className="ab-compare">
                      <div className="ab-row">
                        <span className="sub-meta">基线策略</span>
                        <div className="bar-track">
                          <div className="bar-fill baseline" style={{ width: `${Math.round(evalSummary.baselineRate * 100)}%` }} />
                        </div>
                        <span style={{ textAlign: 'right' }}>
                          {evalSummary.baselineMatched} / {evalSummary.total} ({Math.round(evalSummary.baselineRate * 100)}%)
                        </span>
                      </div>
                      <div className="ab-row">
                        <span style={{ color: '#ffe8a3', fontWeight: 800 }}>候选策略</span>
                        <div className="bar-track">
                          <div className="bar-fill candidate" style={{ width: `${Math.round(evalSummary.candidateRate * 100)}%` }} />
                        </div>
                        <span style={{ textAlign: 'right', color: '#ffe8a3', fontWeight: 800 }}>
                          {evalSummary.candidateMatched} / {evalSummary.total} ({Math.round(evalSummary.candidateRate * 100)}%)
                        </span>
                      </div>
                    </div>
                  )}

                  {viewingSandbox && (
                    <div style={{ marginTop: 12 }}>
                      <div className="sub-meta" style={{ marginBottom: 8 }}>
                        防泄露隔离校验：开发组 [{sandboxResult.isolation.developmentGroupIds.join(', ')}] ∩ 验证组 [
                        {sandboxResult.isolation.validationGroupIds.join(', ')}] = ∅（重叠 {sandboxResult.isolation.overlapCount}）
                      </div>
                      {sandboxResult.evaluation && (
                        <div className="ruled-table">
                          <div className="ruled-head" style={{ gridTemplateColumns: '86px 1fr 1fr 1fr' }}>
                            <span>验证用例</span>
                            <span>期望决策</span>
                            <span>基线输出</span>
                            <span>候选输出</span>
                          </div>
                          {sandboxResult.evaluation.cases.map((c) => (
                            <div key={c.id} className="ruled-row" style={{ gridTemplateColumns: '86px 1fr 1fr 1fr', padding: '8px 10px' }}>
                              <span style={{ fontFamily: 'Consolas, monospace' }}>{c.id}</span>
                              <span className="sub-meta">
                                {c.expectedAction}
                                {c.expectedSkill ? ` (${c.expectedSkill})` : ''}
                              </span>
                              <span style={{ color: c.baselineMatched ? '#8ef4ff' : '#ff9eb5' }}>
                                {c.baselineMatched ? '✓' : '✗'} {c.baselineAction}
                                {c.baselineSkill ? ` (${c.baselineSkill})` : ''}
                              </span>
                              <span style={{ color: c.candidateMatched ? '#ffe8a3' : '#ff9eb5', fontWeight: 700 }}>
                                {c.candidateMatched ? '✓' : '✗'} {c.candidateAction}
                                {c.candidateSkill ? ` (${c.candidateSkill})` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {sandboxRolledBack && sandboxResult.rollbackVerified && (
                        <div className="sub-meta" style={{ marginTop: 10, color: '#8ef4ff' }}>
                          ✓ 回退验证通过：activePolicy 已切回 {sandboxResult.rollbackVerified.targetPolicyId}，maxFollowupDepth 恢复为{' '}
                          {sandboxResult.rollbackVerified.restoredDepth}（registryVersion={sandboxResult.rollbackVerified.registryVersionAfter}）。
                        </div>
                      )}
                    </div>
                  )}

                  {!viewingSandbox && lastAction && (
                    <div className="sub-meta" style={{ marginTop: 10 }}>
                      最近实验动作：{lastAction.status} · 活跃策略={lastAction.activePolicyId} · scope={lastAction.scope} · productionPublished=
                      {String(lastAction.productionPublished)}
                    </div>
                  )}
                </div>
              </div>

              {expStatus && expStatus.available && expStatus.experiments.length > 0 && (
                <div style={{ marginBottom: 22 }}>
                  <div className="sec-title">
                    <span>本地受控实验台账</span>
                    <span className="sub-meta">支持一键安全回退基线</span>
                  </div>
                  <div className="ruled-table">
                    {expStatus.experiments.map((e) => (
                      <div key={e.experimentId} className="ruled-row" style={{ gridTemplateColumns: '1fr 190px 190px 120px' }}>
                        <strong style={{ color: '#ffffff' }}>{e.experimentId}</strong>
                        <span style={{ color: e.activePolicyId !== e.initialPolicyId ? '#ffe8a3' : '#9eeeff' }}>
                          活跃 {e.activePolicyId}
                        </span>
                        <span className="sub-meta">
                          基线 {e.initialPolicyId}
                          {auditMode ? ` · v${e.registryVersion}` : ''}
                        </span>
                        <div style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="btn secondary sm"
                            disabled={busy || e.activePolicyId === e.initialPolicyId}
                            onClick={() => void handleRollback(e.experimentId, e.registryVersion, e.initialPolicyId)}
                          >
                            回退基线
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="sec-title">
                <span>面试反思诊断流（点击行选中并运行评测）</span>
                <span className="sub-meta">覆盖率 · 重复率 · 计划遵循 · 候选状态</span>
              </div>
              {reflectionItems.length === 0 ? (
                <div className="tip">暂无面试反思记录。完成一场面试或切至「DEMO 演示」查看反思诊断流。</div>
              ) : (
                <div className="ruled-table">
                  <div className="ruled-head" style={{ gridTemplateColumns: '150px 95px 80px 95px 85px 125px 1fr' }}>
                    <span>场次</span>
                    <span>技能覆盖</span>
                    <span>重复率</span>
                    <span>计划遵循</span>
                    <span>最长连追</span>
                    <span>策略候选</span>
                    <span>诊断发现</span>
                  </div>
                  {reflectionItems.map((item) => {
                    const selected = selectedReflection?.sessionId === item.sessionId;
                    const candChange = item.candidate?.changes[0];
                    return (
                      <button
                        key={item.sessionId}
                        type="button"
                        className={`ruled-row ruled-row-btn${selected ? ' self' : ''}`}
                        style={{ gridTemplateColumns: '150px 95px 80px 95px 85px 125px 1fr' }}
                        onClick={() => {
                          setSelectedSessionId(item.sessionId);
                          setSandboxResult(null);
                        }}
                      >
                        <span style={{ fontFamily: 'Consolas, monospace', color: '#9eeeff' }}>
                          {auditMode ? item.sessionId : item.sessionId.slice(0, 14)}
                        </span>
                        <span>
                          {Math.round((item.metrics.skillCoverage.value ?? 0) * 100)}% ({item.metrics.skillCoverage.numerator}/
                          {item.metrics.skillCoverage.denominator})
                        </span>
                        <span>{Math.round((item.metrics.repeatRate.value ?? 0) * 100)}%</span>
                        <span>{Math.round((item.metrics.planAdherence.value ?? 0) * 100)}%</span>
                        <span>{item.metrics.longestSkillRun} 题</span>
                        <span>
                          {candChange ? (
                            <span className="rpg-pill gold">
                              depth {candChange.from}→{candChange.to}
                            </span>
                          ) : (
                            <span className="sub-meta">无候选</span>
                          )}
                        </span>
                        <span className="sub-meta" style={{ fontSize: 13 }}>
                          {item.findings.map((f) => `${FINDING_LABELS[f.code] ?? f.code}(${f.count})`).join(' / ') || '覆盖均衡'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'student' && (
            <div>
              <div className="metric-rail">
                <div className="metric-cell">
                  <div className="metric-val">{learningStatus?.available ? learningStatus.xp.completedInterviews : 0}</div>
                  <div className="metric-label">已完成正式面试</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-val">{learningStatus?.available ? learningStatus.xp.verifiedLearnings : 0}</div>
                  <div className="metric-label">宿主核验通过练习</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-val gold">{pairedCount}</div>
                  <div className="metric-label">有效异题前后测配对</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-val" style={{ fontSize: 26 }}>
                    待积累
                  </div>
                  <div className="metric-label">跨学生预测校准</div>
                  <div className="metric-sub">需 ≥ 8 对且 ≥ 2 名学生</div>
                </div>
              </div>

              <div className="quote-rule" style={{ marginBottom: 18 }}>
                <strong>学生能力闭环校验规则：</strong> 复测必须满足「已完成核验、跨会话不同题目、同技能同量规、无提示辅助」，否则系统诚实标为{' '}
                <code>ineligible</code> 拒绝计分；绝不用重复原题假装能力提升。
              </div>

              <div className="sec-title">
                <span>修炼任务与前后测配对台账</span>
                <button type="button" className="btn sm" onClick={() => onGoTasks(roleId)}>
                  前往 05 修炼任务执行配对 ↗
                </button>
              </div>

              {assignments.length === 0 ? (
                <div className="tip">当前岗位暂无修炼与前后测记录。完成面试后前往「05 修炼任务」创建悬赏并开展跨场次异题复测。</div>
              ) : (
                <div className="ruled-table">
                  <div className="ruled-head" style={{ gridTemplateColumns: '180px 140px 140px 1fr' }}>
                    <span>目标技能</span>
                    <span>修炼状态</span>
                    <span>核验进度</span>
                    <span>前后测配对核验</span>
                  </div>
                  {assignments.map((a) => {
                    const pair = a.retestPair;
                    return (
                      <div key={a.assignmentId} className="ruled-row" style={{ gridTemplateColumns: '180px 140px 140px 1fr' }}>
                        <strong style={{ color: '#ffffff' }}>{a.skillId}</strong>
                        <span className="rpg-pill">{a.summary.status}</span>
                        <span className="sub-meta">
                          {a.summary.verifiedExerciseIds.length} / {a.summary.requiredExercises}
                        </span>
                        <span>
                          {!pair ? (
                            <span className="sub-meta">尚未配对复测答卷</span>
                          ) : pair.status === 'eligible' && pair.referenceScore !== null ? (
                            <span style={{ color: '#6efac3', fontWeight: 700 }}>
                              ✓ 预测 {Math.round(pair.predictedTargetScore * 100)}% → 复测 {Math.round(pair.referenceScore * 100)}% · |Δ|=
                              {Math.round((pair.absoluteError ?? 0) * 100)}%（题号 {pair.retestQuestionId}）
                            </span>
                          ) : (
                            <span style={{ color: '#ffe3a3' }}>
                              拦截 ({pair.reasons.map((r) => PAIR_REASON_LABELS[r] ?? r).join('；')})
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
