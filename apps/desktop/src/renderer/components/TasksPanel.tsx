import { useCallback, useEffect, useState } from 'react';
import type {
  DesktopBridge,
  LearningSourceCandidate,
  LocalLearningAssignmentView,
  LocalLearningRetestPlanView,
  LocalLearningStatusView,
} from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';

export function TasksPanel({
  active,
  bridge,
  initialRoleId,
  onToast,
}: {
  active: boolean;
  bridge: DesktopBridge;
  initialRoleId?: RoleId;
  onToast: (msg: string) => void;
}) {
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
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      onToast(`已创建 ${picked.skillLabel} 修炼任务`);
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

  return (
    <section className={`panel${active ? ' active' : ''}`} id="tasks">
      <div className="page-head">
        <div className="over">TRAINING BOARD / LOCAL LEARNING v1</div>
        <h1>修炼任务</h1>
        <div className="sub">基于本地 v4 LearningRepository 持久化修炼计划、自报事件与异题复测排除集合</div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
            <button
              type="button"
              className={`btn sm${roleId === 'java-backend' ? '' : ' secondary'}`}
              onClick={() => setRoleId('java-backend')}
            >
              Java 后端
            </button>
            <button
              type="button"
              className={`btn sm${roleId === 'web-frontend' ? '' : ' secondary'}`}
              onClick={() => setRoleId('web-frontend')}
            >
              Web 前端
            </button>
          </div>

          <div className="glass">
            <div className="micro">CREATE ASSIGNMENT / 从无辅助正式回答建立修炼任务</div>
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
                创建修炼任务 ↗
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
                <div className="glass">当前岗位暂无修炼任务。完成面试并选择上方无辅助回答后即可创建。</div>
              ) : (
                (status?.assignments ?? []).map((a) => (
                  <div key={a.assignmentId} className="mission">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{a.skillId}</strong>
                      <span className="status-chip">{a.summary.status}</span>
                    </div>
                    <p className="tip" style={{ fontSize: 12 }}>
                      来源会话 {a.sourceSessionId.slice(0, 12)} · 版本 v{a.version} · 数据模式 {a.dataMode}
                    </p>
                    <p className="tip" style={{ fontSize: 12 }}>
                      核验练习：{a.summary.verifiedExerciseIds.length} / {a.summary.requiredExercises}
                      {a.summary.verifiedCompleteAt ? ' · 已完成核验' : ' · 自报完成不等同于宿主核验'}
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
              <div className="tip" style={{ fontSize: 12 }}>
                基于会话 {retestPlan.basedOn.sessionId} (state v{retestPlan.basedOn.stateVersion} / progress v{retestPlan.basedOn.progressVersion})
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
