import { useEffect, useState } from 'react';
import type { CredentialMeta, DesktopBridge, LocalSessionView } from '../../shared/bridge.ts';
import type { RoleList } from '../../../../../packages/contracts/src/role-catalog.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';

function defaultLiveProfile(providerId: 'bailian' | 'qianwen', modelId: string) {
  return {
    profileId: `desktop-${providerId}`,
    version: '1.0.0',
    mode: 'live-service' as const,
    providerId,
    modelId: modelId.trim() || (providerId === 'qianwen' ? 'qwen-plus' : 'qwen-plus'),
    apiFamily: 'openai-completions' as const,
    endpoint:
      providerId === 'qianwen'
        ? 'https://maas.qianwenaiapi.com/compatible-mode/v1'
        : 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    credentialSource: { kind: 'env-reference-only' as const, name: 'INTERVIEW_LIVE_API_KEY' },
    limits: {
      maxCalls: 24,
      maxConcurrent: 1,
      maxInputTokens: 16000,
      maxOutputTokens: 4000,
      maxTotalTokens: 120000,
      maxCostMicros: 5_000_000,
      maxInputCharacters: 32000,
      maxOutputCharacters: 16000,
      timeoutMs: 30000,
    },
    pricing: {
      id: `pricing-${providerId}`,
      version: '1.0.0',
      currency: 'CNY' as const,
      provenance: 'host-declared-unverified' as const,
      rates: {
        inputMicrosPerMillionTokens: 2_000_000,
        outputMicrosPerMillionTokens: 6_000_000,
      },
    },
  };
}

export function RolesPanel({
  active,
  bridge,
  onToast,
  onOpenVault,
  onSessionReady,
}: {
  active: boolean;
  bridge: DesktopBridge;
  onToast: (msg: string) => void;
  onOpenVault: () => void;
  onSessionReady: (sessionId: string) => void;
}) {
  const [roles, setRoles] = useState<RoleList | null>(null);
  const [sessions, setSessions] = useState<LocalSessionView[]>([]);
  const [credentials, setCredentials] = useState<CredentialMeta[]>([]);
  const [selectedRole, setSelectedRole] = useState<RoleId>('java-backend');
  const [goal, setGoal] = useState('围绕高并发、核心原理与故障边界进行八轮实战演练');
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [practiceMode, setPracticeMode] = useState<'weakness-focus' | 'broad-coverage'>('weakness-focus');
  const [pressure, setPressure] = useState(false);
  const [mode, setMode] = useState<'offline-fixture' | 'live'>('offline-fixture');
  const [providerId, setProviderId] = useState<'bailian' | 'qianwen'>('bailian');
  const [modelId, setModelId] = useState('qwen-plus');
  const [credentialRef, setCredentialRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!active) return;
    void Promise.all([bridge.listRoles(), bridge.listSessions({ limit: 20 }), bridge.listCredentials()]).then(
      ([rRes, sRes, cRes]) => {
        if (rRes.ok) setRoles(rRes.data);
        else onToast(`${rRes.code}: ${rRes.message}`);
        if (sRes.ok) setSessions(sRes.data);
        if (cRes.ok) {
          setCredentials(cRes.data);
          const llmFirst = cRes.data.find((c) => c.capability === 'llm');
          if (llmFirst) {
            setCredentialRef((prev) => prev || llmFirst.ref);
          }
        }
      },
    );
  }, [active, bridge, onToast]);

  const activeSessionForRole = sessions.find(
    (s) => s.roleId === selectedRole && !s.hasReport && s.phase !== 'completed' && s.phase !== 'expired',
  );

  const handleStart = async () => {
    if (submitting) return;
    if (mode === 'live' && !credentialRef) {
      onToast('请先在右上角「模型凭证」保存至少一条 LLM 凭证，再启动 live 模式。');
      onOpenVault();
      return;
    }
    setSubmitting(true);
    try {
      const opId = `create-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const liveProfile = defaultLiveProfile(providerId, modelId);
      const res = await bridge.createSession({
        operationId: opId,
        roleId: selectedRole,
        goal: goal.trim() || '全面实战模拟面试',
        durationMinutes,
        pressure,
        practiceMode,
        mode,
        ...(mode === 'live'
          ? {
              liveConfig: {
                profile: liveProfile,
                authorization: {
                  enabled: true,
                  operatorApproved: true,
                  expiresAt: Date.now() + 2 * 60 * 60 * 1000,
                  maxRuns: 24,
                },
                planning: 'pi-knowledge',
                outputRepair: 'none',
                evidenceGrounding: 'model-offsets',
                questionDelivery: 'canonical',
                recovery: {
                  httpMaxAttempts: 1,
                  maxModelRepairs: 0,
                  baseDelayMs: 250,
                  maxDelayMs: 3000,
                  maxOutputRecoveries: 0,
                  truncationMode: 'regenerate',
                  maxContextCompactions: 0,
                  autoCompact: { enabled: false, windowTokens: 131072, triggerRatio: 0.8 },
                },
              },
              sessionBudget: {
                maxCalls: 24,
                maxTotalTokens: 120000,
                maxCostMicros: 5_000_000,
              },
            }
          : {}),
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      const job = await bridge.waitForJob(res.data.jobId);
      if (!job.ok || job.data.status !== 'completed') {
        onToast(job.ok ? `会话创建未完成 (${job.data.status})` : `${job.code}: ${job.message}`);
        return;
      }

      if (mode === 'live' && credentialRef) {
        const authRes = await bridge.authorizeLive({
          grantId: `grant-${Date.now()}`,
          sessionId: res.data.sessionId,
          expectedVersion: 0,
          expiresAt: Date.now() + 2 * 60 * 60 * 1000,
          credentialRef,
          profile: liveProfile,
        });
        if (!authRes.ok) {
          onToast(`会话已创建，但 live 授权失败（${authRes.code}），进入试炼页可重新授权。`);
        }
      }

      onToast(`已创建 ${selectedRole} 会话（策略 local-v4 / 上限 8 轮）`);
      onSessionReady(res.data.sessionId);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="roles">
      <div className="page-head">
        <div className="over">MISSION SELECT / ROLE CATALOG v1</div>
        <h1>选择岗位</h1>
        <div className="sub">
          严格对齐双岗 6 主技能 + 独立 collaboration 维度。当前本地题库诚实标注 reviewedCount=0（开发草案模式，不冒充人工过审）。
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div className="choice-layout">
            {(roles ?? []).map((role, idx) => {
              const isSelected = role.id === selectedRole;
              const totalDrafts =
                role.skills.reduce((sum, s) => sum + s.draftCount, 0) +
                role.behavioralSkills.reduce((sum, s) => sum + s.draftCount, 0);
              const totalReviewed =
                role.skills.reduce((sum, s) => sum + s.reviewedCount, 0) +
                role.behavioralSkills.reduce((sum, s) => sum + s.reviewedCount, 0);
              return (
                <button
                  key={role.id}
                  type="button"
                  className={`choice${isSelected ? ' selected' : ''}`}
                  onClick={() => setSelectedRole(role.id)}
                >
                  <small>
                    0{idx + 1} / {role.catalogVersion} · draft={totalDrafts} · reviewed={totalReviewed}
                  </small>
                  <strong>{role.label}工程师</strong>
                  <div className="skill-tags">
                    {role.skills.map((s) => (
                      <span key={s.skillId} className="skill-chip">
                        {s.label} ({s.draftCount})
                      </span>
                    ))}
                    {role.behavioralSkills.map((b) => (
                      <span key={b.skillId} className="skill-chip">
                        {b.label} ({b.draftCount})
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {activeSessionForRole && (
            <div className="glass" style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div className="micro">ROLE_SESSION_ACTIVE / 检测到进行中会话</div>
                <div className="tip" style={{ margin: 0 }}>
                  会话 {activeSessionForRole.sessionId}（phase={activeSessionForRole.phase}，已提交 {activeSessionForRole.submittedCount} 题）。同岗位同一时间仅允许一场未完成会话。
                </div>
              </div>
              <button type="button" className="btn" onClick={() => onSessionReady(activeSessionForRole.sessionId)}>
                继续该场面试 ↗
              </button>
            </div>
          )}

          <div className="glass" style={{ marginTop: 14 }}>
            <div className="micro">SESSION CONFIGURATION / 练习参数（local-v4 · 8 轮上限）</div>
            <div className="config-grid">
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label htmlFor="roleGoal">本场训练目标 (Goal)</label>
                <input
                  id="roleGoal"
                  value={goal}
                  maxLength={500}
                  onChange={(e) => setGoal(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="practiceModeSelect">规划策略 (practiceMode)</label>
                <select
                  id="practiceModeSelect"
                  value={practiceMode}
                  onChange={(e) => setPracticeMode(e.target.value as 'weakness-focus' | 'broad-coverage')}
                >
                  <option value="weakness-focus">突击弱点 (weakness-focus)</option>
                  <option value="broad-coverage">全面探索 (broad-coverage)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="durationInput">时长预算 (15–25 分钟)</label>
                <input
                  id="durationInput"
                  type="number"
                  min={15}
                  max={25}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Math.max(15, Math.min(25, Number(e.target.value) || 20)))}
                />
              </div>
              <div className="field">
                <label htmlFor="runtimeModeSelect">运行模式</label>
                <select
                  id="runtimeModeSelect"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'offline-fixture' | 'live')}
                >
                  <option value="offline-fixture">离线确定性校验 (offline-fixture · 零付费)</option>
                  <option value="live">在线真实模型 (live · 需 safeStorage 凭证授权)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pressureCheck">追问节奏</label>
                <select
                  id="pressureCheck"
                  value={pressure ? 'yes' : 'no'}
                  onChange={(e) => setPressure(e.target.value === 'yes')}
                >
                  <option value="no">常规实战追问</option>
                  <option value="yes">高压限时追问</option>
                </select>
              </div>
            </div>

            {mode === 'live' && (
              <div className="config-grid" style={{ marginTop: 10 }}>
                <div className="field">
                  <label htmlFor="liveProvider">供应商 (Provider)</label>
                  <select
                    id="liveProvider"
                    value={providerId}
                    onChange={(e) => setProviderId(e.target.value as 'bailian' | 'qianwen')}
                  >
                    <option value="bailian">阿里云百炼 (dashscope.aliyuncs.com)</option>
                    <option value="qianwen">千问 MaaS (maas.qianwenaiapi.com)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="liveModel">模型 ID</label>
                  <input id="liveModel" value={modelId} onChange={(e) => setModelId(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="liveCred">本地凭证引用 (DPAPI Vault)</label>
                  <select
                    id="liveCred"
                    value={credentialRef}
                    onChange={(e) => setCredentialRef(e.target.value)}
                  >
                    <option value="">-- 请选择 LLM 凭证 --</option>
                    {credentials
                      .filter((c) => c.capability === 'llm')
                      .map((c) => (
                        <option key={c.ref} value={c.ref}>
                          {c.label} ({c.ref})
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            )}

            <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                disabled={submitting || Boolean(activeSessionForRole)}
                onClick={() => void handleStart()}
              >
                {submitting ? '正在创建会话...' : '启动本地面试会话 ↗'}
              </button>
              {mode === 'live' && (
                <button type="button" className="btn secondary sm" onClick={onOpenVault}>
                  管理 safeStorage 凭证
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
