import { useCallback, useEffect, useState } from 'react';
import type {
  DesktopBridge,
  LearningSourceCandidate,
  LocalLearningAssignmentView,
  LocalLearningRetestPlanView,
  LocalLearningStatusView,
  RpgMeta,
} from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import { REWARD_CATALOG, type RewardCatalogItem } from '../lib/rpg-engine.ts';
import { sfx } from '../lib/sfx.ts';

const PAIR_REASON_TEXT: Record<string, string> = {
  learning_not_verified: '练习尚未通过宿主核验（仅自报完成不予放行）',
  learning_outside_window: '核验时间不在预测有效期窗口内',
  prediction_after_retest_exposure: '预测签发晚于复测接触题目',
  prediction_expired: '预测已过 7 天有效期',
  question_repeated: '复测与原场题目相同（防原题刷分）',
  session_reused: '复测必须在新的跨会话中完成',
  role_mismatch: '岗位不匹配',
  skill_mismatch: '技能维度不匹配',
  difficulty_mismatch: '难度层级不匹配',
  rubric_mismatch: '评分量规不匹配',
  reference_missing: '缺少独立参考评分记录',
  reference_mismatch: '参考评分标识不匹配',
  reference_unverified: '参考评分未经过核验',
  assisted_answer: '复测作答使用了提示辅助',
  data_mode_mismatch: '数据模式不匹配',
  unverified_data_mode: '未核验模式不可用于校准',
  model_source_unverified: '模型评分来源未核验',
};

export function TasksPanel({
  active,
  bridge,
  initialRoleId,
  rpgMeta,
  auditMode,
  onMetaUpdated,
  onToast,
  onSessionStarted,
}: {
  active: boolean;
  bridge: DesktopBridge;
  initialRoleId?: RoleId;
  rpgMeta: RpgMeta;
  auditMode: boolean;
  onMetaUpdated: (meta: RpgMeta) => void;
  onToast: (msg: string) => void;
  onSessionStarted: (sessionId: string) => void;
}) {
  const [tab, setTab] = useState<'bounty' | 'shop' | 'ledger'>('bounty');
  const [roleId, setRoleId] = useState<RoleId>(initialRoleId ?? 'java-backend');
  const [status, setStatus] = useState<LocalLearningStatusView | null>(null);
  const [candidates, setCandidates] = useState<LearningSourceCandidate[]>([]);
  const [selectedCandidateKey, setSelectedCandidateKey] = useState('');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [selectedRetestKey, setSelectedRetestKey] = useState('');
  const [selectedRewardId, setSelectedRewardId] = useState<string>(REWARD_CATALOG[0]?.rewardId ?? '');
  const [retestPlan, setRetestPlan] = useState<LocalLearningRetestPlanView | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [stRes, candRes] = await Promise.all([bridge.getLearningStatus(roleId), bridge.listLearningCandidates(roleId)]);
    if (stRes.ok) {
      setStatus(stRes.data);
      if (stRes.data.available && stRes.data.assignments[0]) {
        const firstId = stRes.data.assignments[0].assignmentId;
        setSelectedAssignmentId((prev) =>
          stRes.data.available && stRes.data.assignments.some((a) => a.assignmentId === prev) ? prev : firstId,
        );
      }
    } else {
      onToast(`${stRes.code}: ${stRes.message}`);
    }
    if (candRes.ok) {
      setCandidates(candRes.data);
      if (candRes.data[0] && !candRes.data.some((c) => `${c.sessionId}:${c.answerId}` === selectedCandidateKey)) {
        setSelectedCandidateKey(`${candRes.data[0].sessionId}:${candRes.data[0].answerId}`);
      }
    }
  }, [bridge, roleId, selectedCandidateKey, onToast]);

  useEffect(() => {
    if (initialRoleId) setRoleId(initialRoleId);
  }, [initialRoleId]);

  useEffect(() => {
    if (!active) return;
    void load();
  }, [active, load]);

  const assignments = status?.available ? status.assignments : [];
  const activeAssignment = assignments.find((a) => a.assignmentId === selectedAssignmentId) ?? assignments[0] ?? null;

  const crossSessionCandidates = activeAssignment
    ? candidates.filter(
        (c) =>
          c.skillId === activeAssignment.skillId &&
          c.sessionId !== activeAssignment.sourceSessionId &&
          c.answerId !== activeAssignment.sourceAnswerId,
      )
    : [];

  useEffect(() => {
    if (crossSessionCandidates[0] && !crossSessionCandidates.some((c) => `${c.sessionId}:${c.answerId}` === selectedRetestKey)) {
      setSelectedRetestKey(`${crossSessionCandidates[0].sessionId}:${crossSessionCandidates[0].answerId}`);
    } else if (crossSessionCandidates.length === 0) {
      setSelectedRetestKey('');
    }
  }, [activeAssignment?.assignmentId, crossSessionCandidates.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreateAssignment = async () => {
    const picked = candidates.find((c) => `${c.sessionId}:${c.answerId}` === selectedCandidateKey);
    if (!picked) {
      onToast('需要先完成至少一题无提示辅助的正式作答，才能建立独立修炼基准。');
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.createLearningAssignment({
        operationId: `learn-create-${Date.now()}`,
        roleId,
        sourceSessionId: picked.sessionId,
        sourceAnswerId: picked.answerId,
        skillId: picked.skillId,
        resourceIds: [picked.skillId],
        requiredExerciseIds: [`drill-${picked.skillId}-1`],
        dataMode: 'synthetic',
        predictedTargetScore: Math.min(0.95, Math.max(0.5, (picked.normalizedScore ?? 0.5) + 0.15)),
      });
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.confirm();
      setSelectedAssignmentId(res.data.assignmentId);
      onToast(`已创建 ${picked.skillLabel} 悬赏修炼任务`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleRecordEvent = async (a: LocalLearningAssignmentView, kind: 'resource_clicked' | 'self_reported_complete') => {
    setBusy(true);
    try {
      const res = await bridge.recordLearningEvent({
        operationId: `learn-ev-${Date.now()}`,
        assignmentId: a.assignmentId,
        expectedVersion: a.version,
        event:
          kind === 'resource_clicked'
            ? { id: `ev-${Date.now()}`, occurredAt: Date.now(), kind: 'resource_clicked', resourceId: a.skillId }
            : { id: `ev-${Date.now()}`, occurredAt: Date.now(), kind: 'self_reported_complete' },
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.tick();
      onToast(kind === 'self_reported_complete' ? '已记录自报完成（等待宿主复测核验）' : '已记录资源阅读');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handlePlanRetest = async (a: LocalLearningAssignmentView) => {
    setBusy(true);
    try {
      const res = await bridge.planLearningRetest({ assignmentId: a.assignmentId, sessionId: a.sourceSessionId });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setRetestPlan(res.data);
    } finally {
      setBusy(false);
    }
  };

  const handlePairRetest = async (a: LocalLearningAssignmentView) => {
    const picked = crossSessionCandidates.find((c) => `${c.sessionId}:${c.answerId}` === selectedRetestKey);
    if (!picked) {
      onToast('需要先在另一场独立面试中完成同技能的不同题目，再开展配对核验。');
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.pairLearningRetest({
        operationId: `pair-${Date.now()}`,
        assignmentId: a.assignmentId,
        expectedVersion: a.version,
        retestSessionId: picked.sessionId,
        retestAnswerId: picked.answerId,
        dataMode: a.dataMode,
      });
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      if (res.data.retestPair?.status === 'eligible') {
        sfx.trophy();
        onToast('前后测配对核验通过（eligible）！');
      } else {
        sfx.tick();
        onToast('已记录配对尝试：因门控条件未齐备标为 ineligible（绝不伪造提分）');
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleRedeem = async (item: RewardCatalogItem) => {
    if (busy) return;
    if (rpgMeta.coinsBalance < item.cost) {
      sfx.error();
      onToast(`试炼币不足：需要 ${item.cost} Coins（提示功能永久免费，不收金币）。`);
      return;
    }

    setBusy(true);
    try {
      const now = Date.now();
      const orderId = `ord-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const evId = `redeem-${orderId}`;
      const picked = candidates.find((c) => `${c.sessionId}:${c.answerId}` === selectedCandidateKey) ?? candidates[0];

      if (item.kind === 'assignment' && picked) {
        const assignRes = await bridge.createLearningAssignment({
          operationId: `bounty-${orderId}`,
          roleId,
          sourceSessionId: picked.sessionId,
          sourceAnswerId: picked.answerId,
          skillId: picked.skillId,
          resourceIds: [picked.skillId],
          requiredExerciseIds: [`bounty-${picked.skillId}-${now}`],
          dataMode: 'synthetic',
          predictedTargetScore: Math.min(0.95, Math.max(0.55, (picked.normalizedScore ?? 0.5) + 0.15)),
        });
        if (!assignRes.ok) {
          sfx.error();
          onToast(`${assignRes.code}: ${assignRes.message}`);
          return;
        }
        const red = await bridge.redeemCoins({
          eventId: evId,
          orderId,
          rewardId: item.rewardId,
          title: item.title,
          roleId,
          skillId: picked.skillId,
          cost: item.cost,
          fulfilledKind: 'assignment',
          targetId: assignRes.data.assignmentId,
          timestamp: now,
        });
        if (!red.ok) {
          onToast(`${red.code}: ${red.message}`);
          return;
        }
        sfx.coin();
        onMetaUpdated(red.data.meta);
        onToast(`已兑换「${item.title}」并生成修炼任务 (${picked.skillLabel})！`);
        setSelectedAssignmentId(assignRes.data.assignmentId);
        setTab('bounty');
        await load();
        return;
      }

      const createRes = await bridge.createSession({
        operationId: `shop-ses-${now}`,
        roleId,
        goal: `${item.goalPrefix}（兑换订单 ${orderId}）`,
        durationMinutes: item.durationMinutes,
        pressure: false,
        practiceMode: 'weakness-focus',
        mode: 'offline-fixture',
      });
      if (!createRes.ok) {
        sfx.error();
        onToast(`${createRes.code}: ${createRes.message}（未扣除试炼币）`);
        return;
      }
      const wait = await bridge.waitForJob(createRes.data.jobId);
      if (!wait.ok || wait.data.status !== 'completed') {
        sfx.error();
        onToast(!wait.ok ? `${wait.code}: ${wait.message}` : `创建训练会话失败：${wait.data.status}（未扣币）`);
        return;
      }
      const tagRes = await bridge.tagSession(createRes.data.sessionId, {
        kind: item.hintsDisabled ? 'arena-standard' : 'bounty',
        title: `${item.title} [兑换]`,
        hintsDisabled: item.hintsDisabled,
        targetQuestions: item.hintsDisabled ? 5 : 8,
        createdAt: now,
      });
      if (tagRes.ok) onMetaUpdated(tagRes.data);

      const red = await bridge.redeemCoins({
        eventId: evId,
        orderId,
        rewardId: item.rewardId,
        title: item.title,
        roleId,
        cost: item.cost,
        fulfilledKind: 'session',
        targetId: createRes.data.sessionId,
        timestamp: now,
      });
      if (!red.ok) {
        onToast(`${red.code}: ${red.message}`);
        return;
      }
      sfx.coin();
      onMetaUpdated(red.data.meta);
      onToast(`已兑换「${item.title}」并开启专项训练！`);
      onSessionStarted(createRes.data.sessionId);
    } finally {
      setBusy(false);
    }
  };

  const activeReward = REWARD_CATALOG.find((r) => r.rewardId === selectedRewardId) ?? REWARD_CATALOG[0] ?? null;

  return (
    <section className={`panel${active ? ' active' : ''}`} id="tasks">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">05</span>
          <h1>修炼任务</h1>
          <span
            className="rpg-pill gold"
            title="单机本地试炼币，未接中央账本；每日获取上限 150，提示功能永久免费"
          >
            {rpgMeta.coinsBalance} Coins
          </span>
        </div>
        <div className="page-head-right">
          <div className="seg-rail" role="tablist" aria-label="切换修炼任务岗位">
            <button type="button" className={`seg-btn${roleId === 'java-backend' ? ' active' : ''}`} onClick={() => setRoleId('java-backend')}>
              Java 后端
            </button>
            <button type="button" className={`seg-btn${roleId === 'web-frontend' ? ' active' : ''}`} onClick={() => setRoleId('web-frontend')}>
              Web 前端
            </button>
          </div>
        </div>
      </div>

      <div className="detail" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {auditMode && (
          <div className="audit-strip">
            本地 SQLite v4 防重复异题复测计划 · 试炼币单机账本按 eventId 幂等去重 · 未接中央财务系统
          </div>
        )}

        <div className="tab-rail" style={{ flexShrink: 0 }}>
          <div className="tab-links">
            <button type="button" className={`tab-link${tab === 'bounty' ? ' active' : ''}`} onClick={() => setTab('bounty')}>
              悬赏修炼板
            </button>
            <button type="button" className={`tab-link${tab === 'shop' ? ' active' : ''}`} onClick={() => setTab('shop')}>
              试炼币商店
            </button>
            <button type="button" className={`tab-link${tab === 'ledger' ? ' active' : ''}`} onClick={() => setTab('ledger')}>
              收支流水
            </button>
          </div>
          {tab === 'bounty' && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flex: 1, maxWidth: 520, justifyContent: 'flex-end', paddingBottom: 6 }}>
              <select
                className="underline-select"
                style={{ flex: 1, fontSize: 13, padding: '5px 4px' }}
                value={selectedCandidateKey}
                onChange={(e) => setSelectedCandidateKey(e.target.value)}
              >
                {candidates.length === 0 ? (
                  <option value="">暂无可用无辅助已评分回答</option>
                ) : (
                  candidates.map((c) => (
                    <option key={`${c.sessionId}:${c.answerId}`} value={`${c.sessionId}:${c.answerId}`}>
                      {c.skillLabel} · {c.normalizedScore !== null ? `${Math.round(c.normalizedScore * 100)}%` : 'null'} · {c.questionId}
                    </option>
                  ))
                )}
              </select>
              <button type="button" className="btn sm" disabled={busy || candidates.length === 0} onClick={() => void handleCreateAssignment()}>
                接取悬赏 ↗
              </button>
            </div>
          )}
        </div>

        {tab === 'bounty' && (
          <div style={{ flex: 1, minHeight: 0 }}>
            {status && !status.available ? (
              <div className="quote-rule">学习存储当前不可用：{status.reason}</div>
            ) : (
              <div className="split-pane">
                <div className="split-list">
                  <div className="split-list-scroll" style={{ marginTop: 0 }}>
                    {assignments.length === 0 ? (
                      <div className="body-copy" style={{ color: '#a9d8f2', padding: 10 }}>
                        当前岗位暂无悬赏任务。在上方选择无辅助已评分作答即可接取修炼任务，或切至「DEMO 演示」。
                      </div>
                    ) : (
                      assignments.map((a) => {
                        const selected = activeAssignment?.assignmentId === a.assignmentId;
                        return (
                          <button
                            key={a.assignmentId}
                            type="button"
                            className={`split-row${selected ? ' active' : ''}`}
                            onClick={() => {
                              setSelectedAssignmentId(a.assignmentId);
                              setRetestPlan(null);
                            }}
                          >
                            <div>
                              <div className="split-row-title">{a.skillId}</div>
                              <div className="sub-meta" style={{ marginTop: 4 }}>
                                核验 {a.summary.verifiedExerciseIds.length} / {a.summary.requiredExercises}
                                {a.retestPair ? ` · 配对=${a.retestPair.status}` : ''}
                              </div>
                            </div>
                            <span className="rpg-pill">{a.summary.status}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="split-detail">
                  {!activeAssignment ? (
                    <div className="tip">从左侧选择任意一条修炼悬赏查看三步推进与异题复测配对。</div>
                  ) : (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: '#ffffff' }}>{activeAssignment.skillId}</h2>
                        <span className="rpg-pill">{activeAssignment.summary.status}</span>
                      </div>

                      <div className="step-tracker">
                        <span className="step-node on">
                          <span className="step-dot" /> 1. 接取任务
                        </span>
                        <span className="step-line" />
                        <span className={`step-node${activeAssignment.summary.status !== 'not_started' ? ' on' : ''}`}>
                          <span className="step-dot" /> 2. 自报完成
                        </span>
                        <span className="step-line" />
                        <span className={`step-node${activeAssignment.summary.verifiedCompleteAt ? ' on' : ''}`}>
                          <span className="step-dot" /> 3. 宿主核验
                        </span>
                      </div>

                      <div className="body-copy" style={{ marginBottom: 14 }}>
                        核验练习：{activeAssignment.summary.verifiedExerciseIds.length} / {activeAssignment.summary.requiredExercises}
                        {activeAssignment.summary.verifiedCompleteAt
                          ? ' · 已完成宿主异题复测核验'
                          : ' · 仅自报完成不直接记作宿主核验通过，需异题复测确认'}
                      </div>

                      {auditMode && (
                        <div className="sub-meta" style={{ marginBottom: 14, fontFamily: 'Consolas, monospace' }}>
                          session={activeAssignment.sourceSessionId} · version={activeAssignment.version} · mode={activeAssignment.dataMode}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
                        <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void handleRecordEvent(activeAssignment, 'resource_clicked')}>
                          标记已阅读
                        </button>
                        <button type="button" className="btn sm" disabled={busy} onClick={() => void handleRecordEvent(activeAssignment, 'self_reported_complete')}>
                          自报完成练习
                        </button>
                        <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void handlePlanRetest(activeAssignment)}>
                          预览复测异题
                        </button>
                      </div>

                      {retestPlan && (
                        <div className="quote-rule" style={{ marginBottom: 16 }}>
                          <strong>异题复测预检查</strong>
                          <div style={{ marginTop: 4 }}>
                            {retestPlan.status === 'ready'
                              ? `复测就绪（candidateAvailable=${String(retestPlan.candidateAvailable)}）：目标技能 ${retestPlan.targetSkillId}（目标难度 ${retestPlan.targetDifficulty}），已自动排除原场全部已作答与弃评题目。`
                              : retestPlan.status === 'blocked'
                                ? `复测门控拦截：${(retestPlan.reasons ?? []).join(', ') || 'BLOCKED'}`
                                : `暂无未见新题：${retestPlan.reason ?? 'no_matching_unseen_question'}`}
                          </div>
                        </div>
                      )}

                      {activeAssignment.retestPair && (
                        <div
                          className="quote-rule"
                          style={{
                            marginBottom: 16,
                            borderLeftColor: activeAssignment.retestPair.status === 'eligible' ? '#6efac3' : '#ffd675',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                            <strong>前后测配对核验结果</strong>
                            <span className={`rpg-pill${activeAssignment.retestPair.status === 'eligible' ? '' : ' warn'}`}>
                              {activeAssignment.retestPair.status}
                            </span>
                          </div>
                          {activeAssignment.retestPair.status === 'eligible' && activeAssignment.retestPair.referenceScore !== null ? (
                            <div style={{ marginTop: 6 }}>
                              预测目标 {Math.round(activeAssignment.retestPair.predictedTargetScore * 100)}% → 复测参考分{' '}
                              {Math.round(activeAssignment.retestPair.referenceScore * 100)}% · 绝对误差 |Δ|=
                              {Math.round((activeAssignment.retestPair.absoluteError ?? 0) * 100)}%（题号{' '}
                              {activeAssignment.retestPair.retestQuestionId}）
                            </div>
                          ) : (
                            <div className="sub-meta" style={{ marginTop: 6, color: '#ffe8b5' }}>
                              拦截原因：
                              {activeAssignment.retestPair.reasons.map((r) => PAIR_REASON_TEXT[r] ?? r).join('；')}
                            </div>
                          )}
                        </div>
                      )}

                      <div style={{ paddingTop: 14, borderTop: '1px solid rgba(105, 255, 240, 0.16)' }}>
                        <div className="sec-title">
                          <span>异题前后测配对（跨会话）</span>
                          <span className="sub-meta">同技能且非原场题目</span>
                        </div>
                        {crossSessionCandidates.length === 0 ? (
                          <div className="sub-meta">
                            暂无同技能（{activeAssignment.skillId}）的跨场次无辅助回答；完成另一场含该技能的面试后即可在此执行前后测配对。
                          </div>
                        ) : (
                          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                            <select
                              className="underline-select"
                              style={{ flex: 1, minWidth: 220 }}
                              value={selectedRetestKey}
                              onChange={(e) => setSelectedRetestKey(e.target.value)}
                            >
                              {crossSessionCandidates.map((c) => (
                                <option key={`${c.sessionId}:${c.answerId}`} value={`${c.sessionId}:${c.answerId}`}>
                                  {c.questionId} · {c.normalizedScore !== null ? `${Math.round(c.normalizedScore * 100)}%` : 'null'} · 会话{' '}
                                  {c.sessionId.slice(0, 12)}
                                </option>
                              ))}
                            </select>
                            <button type="button" className="btn sm" disabled={busy} onClick={() => void handlePairRetest(activeAssignment)}>
                              配对前后测核验 ↗
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'shop' && (
          <div className="split-pane" style={{ flex: 1, minHeight: 0 }}>
            <div className="split-list">
              <div className="split-list-scroll" style={{ marginTop: 0 }}>
                {REWARD_CATALOG.map((item) => {
                  const selected = activeReward?.rewardId === item.rewardId;
                  return (
                    <button
                      key={item.rewardId}
                      type="button"
                      className={`split-row${selected ? ' active' : ''}`}
                      onClick={() => setSelectedRewardId(item.rewardId)}
                    >
                      <div>
                        <div className="split-row-title">{item.title}</div>
                        <div className="sub-meta" style={{ marginTop: 4 }}>
                          {item.badge}
                        </div>
                      </div>
                      <span className="rpg-pill gold">{item.cost}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="split-detail">
              {activeReward && (
                <div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                    <span className="rpg-pill">{activeReward.badge}</span>
                    <span className="rpg-pill gold">{activeReward.cost} Coins</span>
                  </div>
                  <h2 style={{ margin: '0 0 12px', fontSize: 24, fontWeight: 900, color: '#ffffff' }}>{activeReward.title}</h2>
                  <p className="body-copy" style={{ color: '#cbeeff', marginBottom: 18 }}>
                    {activeReward.subtitle}
                  </p>
                  <div className="sub-meta" style={{ marginBottom: 18 }}>
                    当前余额 {rpgMeta.coinsBalance} Coins · 先创建真实{activeReward.kind === 'assignment' ? '修炼任务' : '专项训练场次'}成功后再扣币，失败不扣币。
                  </div>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || rpgMeta.coinsBalance < activeReward.cost}
                    onClick={() => void handleRedeem(activeReward)}
                  >
                    {rpgMeta.coinsBalance < activeReward.cost
                      ? `还差 ${activeReward.cost - rpgMeta.coinsBalance} Coins`
                      : `确认兑换 (${activeReward.cost} Coins) ↗`}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'ledger' && (
          <div className="scroll-box" style={{ flex: 1 }}>
            {rpgMeta.coinLedger.length === 0 ? (
              <div className="quote-rule">暂无试炼币流水。完成有效模拟面试结算战报后，系统将按每日 150 上限自动发放。</div>
            ) : (
              <div className="ruled-table">
                <div className="ruled-head" style={{ gridTemplateColumns: auditMode ? '160px 1fr 220px 120px' : '180px 1fr 120px' }}>
                  <span>时间</span>
                  <span>流水说明</span>
                  {auditMode && <span>幂等事件 ID</span>}
                  <span style={{ textAlign: 'right' }}>Coins 变动</span>
                </div>
                {[...rpgMeta.coinLedger]
                  .reverse()
                  .slice(0, 20)
                  .map((tx) => (
                    <div
                      key={tx.id}
                      className="ruled-row"
                      style={{ gridTemplateColumns: auditMode ? '160px 1fr 220px 120px' : '180px 1fr 120px' }}
                    >
                      <span className="sub-meta">{new Date(tx.timestamp).toLocaleString('zh-CN')}</span>
                      <strong style={{ color: '#ffffff' }}>{tx.reason}</strong>
                      {auditMode && <span className="sub-meta" style={{ fontFamily: 'Consolas, monospace' }}>{tx.eventId}</span>}
                      <span style={{ textAlign: 'right', fontWeight: 800, color: tx.delta > 0 ? '#ffe8a3' : '#ffd3de' }}>
                        {tx.delta > 0 ? `+${tx.delta}` : tx.delta}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
