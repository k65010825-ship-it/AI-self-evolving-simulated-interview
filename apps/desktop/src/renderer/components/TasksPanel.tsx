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
  const [tab, setTab] = useState<'bounty' | 'shop'>('bounty');
  const [roleId, setRoleId] = useState<RoleId>(initialRoleId ?? 'java-backend');
  const [status, setStatus] = useState<LocalLearningStatusView | null>(null);
  const [candidates, setCandidates] = useState<LearningSourceCandidate[]>([]);
  const [selectedCandidateKey, setSelectedCandidateKey] = useState('');
  const [retestPlan, setRetestPlan] = useState<LocalLearningRetestPlanView | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [stRes, candRes] = await Promise.all([bridge.getLearningStatus(roleId), bridge.listLearningCandidates(roleId)]);
    if (stRes.ok) setStatus(stRes.data);
    else onToast(`${stRes.code}: ${stRes.message}`);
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

  const handleCreateAssignment = async () => {
    const picked = candidates.find((c) => `${c.sessionId}:${c.answerId}` === selectedCandidateKey);
    if (!picked) {
      onToast('需要先完成至少一题“无提示辅助”的正式作答，才能建立独立修炼基准。');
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
        resourceIds: [],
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
      onToast(kind === 'self_reported_complete' ? '已记录自报完成（自报不等同于宿主核验通过）' : '已记录资源阅读');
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

  const handleRedeem = async (item: RewardCatalogItem) => {
    if (busy) return;
    if (rpgMeta.coinsBalance < item.cost) {
      sfx.error();
      onToast(`试炼币不足：需要 ${item.cost} Coins（当前 ${rpgMeta.coinsBalance}）；提示功能永久免费，不收金币。`);
      return;
    }

    setBusy(true);
    try {
      const now = Date.now();
      const orderId = `ord-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const evId = `redeem-${orderId}`;
      const picked = candidates.find((c) => `${c.sessionId}:${c.answerId}` === selectedCandidateKey) ?? candidates[0];

      // Two-phase real fulfillment: create real assignment OR real session FIRST before deducting Coins.
      if (item.kind === 'assignment' && picked) {
        const assignRes = await bridge.createLearningAssignment({
          operationId: `bounty-${orderId}`,
          roleId,
          sourceSessionId: picked.sessionId,
          sourceAnswerId: picked.answerId,
          skillId: picked.skillId,
          resourceIds: [],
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
        onToast(`已兑换「${item.title}」并生成真实修炼任务 (${picked.skillLabel})！`);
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
        onToast(`${createRes.code}: ${createRes.message}（本次未扣除试炼币）`);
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
      onToast(`已兑换「${item.title}」并立即开启专项训练局！`);
      onSessionStarted(createRes.data.sessionId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="tasks">
      <div className="page-head">
        <div className="over">TRAINING BOARD & COIN SHOP / LOCAL LEARNING v1</div>
        <h1>修炼任务与商店</h1>
        <div className="sub">
          基于本机 v4 持久化修炼计划与防重复异题复测；试炼币仅用于兑换额外专项训练（提示永久免费、基础功能绝不加锁）
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className={`btn sm${tab === 'bounty' ? '' : ' secondary'}`} onClick={() => setTab('bounty')}>
              悬赏修炼板 / BOUNTY
            </button>
            <button type="button" className={`btn sm${tab === 'shop' ? '' : ' secondary'}`} onClick={() => setTab('shop')}>
              试炼币兑换 & 流水 / SHOP
            </button>
            <button
              type="button"
              className={`util-btn${roleId === 'java-backend' ? ' active' : ''}`}
              onClick={() => setRoleId('java-backend')}
            >
              Java 后端
            </button>
            <button
              type="button"
              className={`util-btn${roleId === 'web-frontend' ? ' active' : ''}`}
              onClick={() => setRoleId('web-frontend')}
            >
              Web 前端
            </button>
            <span className="rpg-pill gold" style={{ marginLeft: 'auto' }}>
              单机本地试炼币：{rpgMeta.coinsBalance} Coins（未接中央账本）
            </span>
          </div>

          {tab === 'bounty' && (
            <>
              <div className="glass">
                <div className="micro">CREATE BOUNTY / 从无辅助正式回答建立修炼任务</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    style={{ flex: 1, minWidth: 260, padding: '8px 10px', background: '#031325', color: '#ebfbff', border: '1px solid #69fff055' }}
                    value={selectedCandidateKey}
                    onChange={(e) => setSelectedCandidateKey(e.target.value)}
                  >
                    {candidates.length === 0 ? (
                      <option value="">暂无可用无辅助已评分回答（提示辅助作答已被隔离）</option>
                    ) : (
                      candidates.map((c) => (
                        <option key={`${c.sessionId}:${c.answerId}`} value={`${c.sessionId}:${c.answerId}`}>
                          {c.skillLabel} · {c.questionId} · 得分{' '}
                          {c.normalizedScore !== null ? `${Math.round(c.normalizedScore * 100)}%` : 'null'} ({c.sessionId.slice(0, 10)})
                        </option>
                      ))
                    )}
                  </select>
                  <button type="button" className="btn sm" disabled={busy || candidates.length === 0} onClick={() => void handleCreateAssignment()}>
                    接取修炼悬赏 ↗
                  </button>
                </div>
              </div>

              {status && !status.available ? (
                <div className="glass">
                  <div className="micro">STORAGE UNAVAILABLE</div>
                  <p className="tip">学习存储当前不可用：{status.reason}</p>
                </div>
              ) : (
                <div className="mission-list">
                  {(status?.assignments ?? []).length === 0 ? (
                    <div className="glass">当前岗位暂无修炼任务。完成面试并选择上方无辅助回答后即可创建，或切换至「DEMO 演示视角」。</div>
                  ) : (
                    (status?.assignments ?? []).map((a) => (
                      <div key={a.assignmentId} className="mission">
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong>{a.skillId}</strong>
                          <span className="status-chip">{a.summary.status}</span>
                        </div>
                        <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                          <span className="rpg-pill">1.接取</span>
                          <span className={`rpg-pill${a.summary.status !== 'not_started' ? ' gold' : ''}`}>2.练习自报</span>
                          <span className={`rpg-pill${a.summary.verifiedCompleteAt ? ' gold' : ''}`}>3.宿主核验</span>
                        </div>
                        {auditMode && (
                          <p className="tip" style={{ fontSize: 11 }}>
                            会话 {a.sourceSessionId.slice(0, 12)} · v{a.version} · mode={a.dataMode}
                          </p>
                        )}
                        <p className="tip" style={{ fontSize: 12 }}>
                          核验练习：{a.summary.verifiedExerciseIds.length} / {a.summary.requiredExercises}
                          {a.summary.verifiedCompleteAt ? ' · 已完成宿主核验' : ' · 自报完成不等同于宿主核验'}
                        </p>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                          <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void handleRecordEvent(a, 'resource_clicked')}>
                            标记已阅读
                          </button>
                          <button type="button" className="btn sm" disabled={busy} onClick={() => void handleRecordEvent(a, 'self_reported_complete')}>
                            自报完成练习
                          </button>
                          <button type="button" className="btn secondary sm" disabled={busy} onClick={() => void handlePlanRetest(a)}>
                            预览复测异题
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {retestPlan && (
                <div className="glass" style={{ marginTop: 14 }}>
                  <div className="micro">RETEST PLAN / 异题复测预检查（防重复原题 / 含未评分排除）</div>
                  <div className="tip">
                    {retestPlan.status === 'ready'
                      ? `复测就绪（candidateAvailable=${String(retestPlan.candidateAvailable)}）：目标技能 ${retestPlan.targetSkillId}（目标难度 ${retestPlan.targetDifficulty}），已自动排除原会话全部作答/未评分题。`
                      : retestPlan.status === 'blocked'
                        ? `复测被门控拦截：${(retestPlan.reasons ?? []).join(', ') || 'BLOCKED'}`
                        : `无可用未见新题：${retestPlan.reason ?? 'no_matching_unseen_question'}`}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'shop' && (
            <>
              <div className="glass">
                <div className="micro">REWARD SHOP / 试炼币兑换真实专项训练（非空弹窗 · 提示永久免费）</div>
                <div className="chapter-grid">
                  {REWARD_CATALOG.map((item) => (
                    <div key={item.rewardId} className="chapter-card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="rpg-pill">{item.badge}</span>
                          <span className="rpg-pill gold">{item.cost} Coins</span>
                        </div>
                        <strong style={{ display: 'block', marginTop: 6, color: '#fff' }}>{item.title}</strong>
                        <div className="tip" style={{ fontSize: 12, margin: '4px 0' }}>
                          {item.subtitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={busy || rpgMeta.coinsBalance < item.cost}
                        onClick={() => void handleRedeem(item)}
                      >
                        {rpgMeta.coinsBalance < item.cost ? `还差 ${item.cost - rpgMeta.coinsBalance} Coins` : '确认兑换并真实创建 ↗'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="glass">
                <div className="micro">COIN LEDGER & ORDERS / 单机试炼币幂等流水（每日获取上限 150 · 按 eventId 去重）</div>
                {rpgMeta.coinLedger.length === 0 ? (
                  <p className="tip">暂无试炼币流水。完成有效模拟面试结算战报后，系统将按每日限额自动发放试炼币。</p>
                ) : (
                  [...rpgMeta.coinLedger]
                    .reverse()
                    .slice(0, 12)
                    .map((tx) => (
                      <div key={tx.id} className="listline" style={{ padding: '8px 12px', cursor: 'default' }}>
                        <div>
                          <strong>{tx.reason}</strong>
                          <div style={{ fontSize: 11, color: '#a8e4fb' }}>
                            {new Date(tx.timestamp).toLocaleString('zh-CN')} · {tx.dayKey}
                            {auditMode ? ` · eventId=${tx.eventId}` : ''}
                          </div>
                        </div>
                        <span className={`rpg-pill${tx.delta > 0 ? ' gold' : ' warn'}`}>
                          {tx.delta > 0 ? `+${tx.delta}` : tx.delta} Coins
                        </span>
                      </div>
                    ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
