import { useCallback, useEffect, useState } from 'react';
import type { DesktopBridge } from '../../shared/bridge.ts';
import type { LocalExperimentActionResult, LocalExperimentStatus } from '../../../../../packages/contracts/src/local-experiment.ts';
import type { LocalReflectionListView } from '../../../../../packages/contracts/src/local-presentation.ts';
import type { RoleList } from '../../../../../packages/contracts/src/role-catalog.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';

export function LabPanel({
  active,
  bridge,
  auditMode,
  onToast,
}: {
  active: boolean;
  bridge: DesktopBridge;
  auditMode: boolean;
  onToast: (msg: string) => void;
}) {
  const [roleId, setRoleId] = useState<RoleId>('java-backend');
  const [roles, setRoles] = useState<RoleList | null>(null);
  const [reflections, setReflections] = useState<LocalReflectionListView | null>(null);
  const [expStatus, setExpStatus] = useState<LocalExperimentStatus | null>(null);
  const [lastAction, setLastAction] = useState<LocalExperimentActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [roRes, refRes, expRes] = await Promise.all([
      bridge.listRoles(),
      bridge.listReflections({ roleId, offset: 0, limit: 20 }),
      bridge.getExperimentStatus(roleId),
    ]);
    if (roRes.ok) setRoles(roRes.data);
    if (refRes.ok) setReflections(refRes.data);
    if (expRes.ok) setExpStatus(expRes.data);
  }, [bridge, roleId]);

  useEffect(() => {
    if (!active) return;
    void load();
  }, [active, load]);

  const currentRole = roles?.find((r) => r.id === roleId);
  const reviewedCount = currentRole
    ? currentRole.skills.reduce((a, s) => a + s.reviewedCount, 0) +
      currentRole.behavioralSkills.reduce((a, s) => a + s.reviewedCount, 0)
    : 0;
  const draftCount = currentRole
    ? currentRole.skills.reduce((a, s) => a + s.draftCount, 0) +
      currentRole.behavioralSkills.reduce((a, s) => a + s.draftCount, 0)
    : 0;

  const handleEvaluateOffline = async () => {
    const latestSessionId = reflections?.items[0]?.sessionId;
    if (!latestSessionId) {
      onToast('需要先完成一场面试并生成反思后，才能运行受控离线策略评估。');
      return;
    }
    setBusy(true);
    try {
      const res = await bridge.evaluateExperiment({
        operationId: `exp-eval-${Date.now()}`,
        experimentId: `exp-${roleId}-local`,
        roleId,
        sourceSessionId: latestSessionId,
        nextSessionId: latestSessionId,
        developmentGroupIds: [],
        developmentSessionIds: [],
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setLastAction(res.data);
      onToast(`离线实验执行结果：${res.data.status}（仅本地 offline-experiment，未发布）`);
      await load();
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
        reason: '管理员或用户回退至基线策略',
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setLastAction(res.data);
      onToast(`已回退至策略 ${res.data.activePolicyId}`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="lab">
      <div className="page-head">
        <div className="over">SYSTEM EVOLUTION / LOCAL EXPERIMENTS v1</div>
        <h1>进化实验室</h1>
        <div className="sub">
          AI 自进化核心工坊：对每场面试追问覆盖率与重复率生成反思，支持受控单参数对比与回退（策略发布状态始终保留为未上线）
        </div>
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

          <div className="stat-row">
            <div className="stat">
              <strong>{reviewedCount}</strong>
              <p>已过审发布题数</p>
            </div>
            <div className="stat">
              <strong>{draftCount}</strong>
              <p>本地内置待审草案题数</p>
            </div>
            <div className="stat">
              <strong style={{ fontSize: 22 }}>{auditMode ? expStatus?.deploymentStatus ?? 'not_published' : '未正式上线'}</strong>
              <p>跨学生校准门槛 ≥ {reflections?.calibration.minimumPairs ?? 8} 对 / ≥ {reflections?.calibration.minimumStudents ?? 2} 生</p>
            </div>
          </div>

          <div className="glass">
            <div className="micro">OFFLINE RSI EVALUATION / 受控策略验证与回退</div>
            <p className="tip">
              校准状态：{reflections?.calibration.status ?? 'unavailable'} — {reflections?.calibration.reason ?? '等待数据'}
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
              <button type="button" className="btn sm" disabled={busy || !reflections?.items.length} onClick={() => void handleEvaluateOffline()}>
                基于最近反思运行受控离线实验 ↗
              </button>
            </div>
            {lastAction && (
              <div className="tip" style={{ marginTop: 10 }}>
                最近动作：{lastAction.status} · 活跃策略={lastAction.activePolicyId} · 作用域={lastAction.scope} · 发布={String(lastAction.productionPublished)}
              </div>
            )}
          </div>

          {expStatus && expStatus.available && expStatus.experiments.length > 0 && (
            <div className="glass">
              <div className="micro">REGISTERED LOCAL EXPERIMENTS</div>
              {expStatus.experiments.map((e) => (
                <div key={e.experimentId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #69fff022' }}>
                  <div>
                    <strong>{e.experimentId}</strong> · active={e.activePolicyId} · baseline={e.initialPolicyId}
                    {auditMode ? ` · ver=${e.registryVersion}` : ''}
                  </div>
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy || e.activePolicyId === e.initialPolicyId}
                    onClick={() => void handleRollback(e.experimentId, e.registryVersion, e.initialPolicyId)}
                  >
                    回退基线
                  </button>
                </div>
              ))}
            </div>
          )}

          {(reflections?.items ?? []).map((item) => (
            <div key={item.sessionId} className="report-line">
              <strong>
                反思 · {auditMode ? item.sessionId : item.sessionId.slice(0, 12)} · 策略 {item.policyVersion} ({item.evidenceMode})
              </strong>
              <div className="tip" style={{ fontSize: 12 }}>
                技能覆盖 {(item.metrics.skillCoverage.value ?? 0) * 100}% ({item.metrics.skillCoverage.numerator}/{item.metrics.skillCoverage.denominator}) · 重复率{' '}
                {(item.metrics.repeatRate.value ?? 0) * 100}% · 发现项：{item.findings.map((f) => `${f.code}(${f.count})`).join(' / ') || '无'}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
