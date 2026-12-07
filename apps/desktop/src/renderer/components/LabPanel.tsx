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
        <div className="page-head-left">
          <span className="page-num">06</span>
          <h1>进化实验室</h1>
          <span
            className="boundary-tag"
            title="本地受控离线策略评估，deploymentStatus 保持 not_published，绝不冒充云端已发布。"
          >
            未发布
          </span>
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
        <div className="scroll-box">
          {auditMode && (
            <div className="audit-strip">
              deploymentStatus={expStatus?.deploymentStatus ?? 'not_published'} · 校准门槛 ≥ {reflections?.calibration.minimumPairs ?? 8} 对 / ≥{' '}
              {reflections?.calibration.minimumStudents ?? 2} 名学生
            </div>
          )}

          <div className="metric-rail">
            <div className="metric-cell">
              <div className="metric-val">{reviewedCount}</div>
              <div className="metric-label">已过审发布题数</div>
            </div>
            <div className="metric-cell">
              <div className="metric-val">{draftCount}</div>
              <div className="metric-label">内置待审草案题数</div>
            </div>
            <div className="metric-cell">
              <div className="metric-val" style={{ fontSize: 26 }}>
                {auditMode ? expStatus?.deploymentStatus ?? 'not_published' : '未正式上线'}
              </div>
              <div className="metric-label">策略发布状态</div>
            </div>
            <div className="metric-cell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn"
                disabled={busy || !reflections?.items.length}
                onClick={() => void handleEvaluateOffline()}
              >
                运行离线策略实验 ↗
              </button>
            </div>
          </div>

          <div className="quote-rule" style={{ marginBottom: 20 }}>
            <div>
              <strong>校准状态：</strong>
              {reflections?.calibration.status ?? 'unavailable'} — {reflections?.calibration.reason ?? '等待数据'}
            </div>
            {lastAction && (
              <div className="sub-meta" style={{ marginTop: 4 }}>
                最近动作：{lastAction.status} · 活跃策略={lastAction.activePolicyId} · 作用域={lastAction.scope} · 发布=
                {String(lastAction.productionPublished)}
              </div>
            )}
          </div>

          {expStatus && expStatus.available && expStatus.experiments.length > 0 && (
            <div style={{ marginBottom: 22 }}>
              <div className="sec-title">
                <span>本地受控实验记录</span>
              </div>
              <div className="ruled-table">
                {expStatus.experiments.map((e) => (
                  <div key={e.experimentId} className="ruled-row" style={{ gridTemplateColumns: '1fr 160px 160px 120px' }}>
                    <strong style={{ color: '#ffffff' }}>{e.experimentId}</strong>
                    <span className="sub-meta">当前 {e.activePolicyId}</span>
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
            <span>面试反思诊断流</span>
            <span className="sub-meta">技能覆盖率与重复提问监测</span>
          </div>
          {(reflections?.items ?? []).length === 0 ? (
            <div className="tip">暂无面试反思记录。完成一场面试或切至「DEMO 演示」即可预览追问反思日志。</div>
          ) : (
            <div className="ruled-table">
              <div className="ruled-head" style={{ gridTemplateColumns: '180px 180px 130px 100px 1fr' }}>
                <span>场次</span>
                <span>策略 / 证据模式</span>
                <span>技能覆盖</span>
                <span>重复率</span>
                <span>发现项</span>
              </div>
              {(reflections?.items ?? []).map((item) => (
                <div key={item.sessionId} className="ruled-row" style={{ gridTemplateColumns: '180px 180px 130px 100px 1fr' }}>
                  <span style={{ fontFamily: 'Consolas, monospace', color: '#9eeeff' }}>
                    {auditMode ? item.sessionId : item.sessionId.slice(0, 14)}
                  </span>
                  <span className="sub-meta">
                    {item.policyVersion} ({item.evidenceMode})
                  </span>
                  <span>
                    {Math.round((item.metrics.skillCoverage.value ?? 0) * 100)}% ({item.metrics.skillCoverage.numerator}/
                    {item.metrics.skillCoverage.denominator})
                  </span>
                  <span>{Math.round((item.metrics.repeatRate.value ?? 0) * 100)}%</span>
                  <span className="sub-meta" style={{ fontSize: 13 }}>
                    {item.findings.map((f) => `${f.code}(${f.count})`).join(' / ') || '无异常'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
