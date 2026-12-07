import { useEffect, useMemo, useState } from 'react';
import type { CredentialMeta, DesktopBridge, LocalSessionView, RpgMeta, SessionTag } from '../../shared/bridge.ts';
import type { RoleList } from '../../../../../packages/contracts/src/role-catalog.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import { HERO_NEON_IMG, OPERATOR_IMG } from '../lib/assets.ts';
import {
  getCampaignChapters,
  getWeeklyChallenges,
  type CampaignChapter,
  type RpgEvidenceInput,
  type WeeklyChallenge,
} from '../lib/rpg-engine.ts';
import { sfx } from '../lib/sfx.ts';

function defaultLiveProfile(providerId: 'bailian' | 'qianwen', modelId: string) {
  return {
    profileId: `desktop-${providerId}`,
    version: '1.0.0',
    mode: 'live-service' as const,
    providerId,
    modelId: modelId.trim() || 'qwen-plus',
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
  evidence,
  rpgMeta,
  auditMode,
  onMetaUpdated,
  onToast,
  onOpenVault,
  onSessionReady,
}: {
  active: boolean;
  bridge: DesktopBridge;
  evidence: RpgEvidenceInput;
  rpgMeta: RpgMeta;
  auditMode: boolean;
  onMetaUpdated: (meta: RpgMeta) => void;
  onToast: (msg: string) => void;
  onOpenVault: () => void;
  onSessionReady: (sessionId: string) => void;
}) {
  const [roles, setRoles] = useState<RoleList | null>(null);
  const [sessions, setSessions] = useState<LocalSessionView[]>([]);
  const [credentials, setCredentials] = useState<CredentialMeta[]>([]);
  const [selectedRole, setSelectedRole] = useState<RoleId>('java-backend');
  const [modeTab, setModeTab] = useState<'campaign' | 'weekly' | 'free'>('campaign');
  const [briefingChapter, setBriefingChapter] = useState<CampaignChapter | null>(null);
  const [weeklyNoHints, setWeeklyNoHints] = useState(true);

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

  const chapters = useMemo(() => getCampaignChapters(selectedRole, evidence), [selectedRole, evidence]);
  const weeklyChallenges = useMemo(() => getWeeklyChallenges(selectedRole), [selectedRole]);

  const launchTaggedSession = async (params: {
    goal: string;
    durationMinutes: number;
    practiceMode: 'weakness-focus' | 'broad-coverage';
    pressure: boolean;
    tag: SessionTag;
  }) => {
    if (submitting || activeSessionForRole) return;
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
        goal: params.goal.trim() || '全面实战模拟面试',
        durationMinutes: params.durationMinutes,
        pressure: params.pressure,
        practiceMode: params.practiceMode,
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
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      const job = await bridge.waitForJob(res.data.jobId);
      if (!job.ok || job.data.status !== 'completed') {
        sfx.error();
        onToast(job.ok ? `会话创建未完成 (${job.data.status})` : `${job.code}: ${job.message}`);
        return;
      }

      const tagged = await bridge.tagSession(res.data.sessionId, params.tag);
      if (tagged.ok) onMetaUpdated(tagged.data);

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

      sfx.confirm();
      onToast(`已启动：${params.tag.title}`);
      setBriefingChapter(null);
      onSessionReady(res.data.sessionId);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenChapter = async (ch: CampaignChapter) => {
    if (rpgMeta.seenBriefings.includes(ch.id)) {
      await launchTaggedSession({
        goal: ch.goal,
        durationMinutes: ch.durationMinutes,
        practiceMode: ch.practiceMode,
        pressure: ch.pressure,
        tag: {
          kind: 'campaign',
          chapterId: ch.id,
          title: `${ch.code} ${ch.name}`,
          hintsDisabled: false,
          targetQuestions: 8,
          createdAt: Date.now(),
        },
      });
      return;
    }
    setBriefingChapter(ch);
  };

  const handleConfirmBriefing = async (ch: CampaignChapter) => {
    const prefRes = await bridge.updateRpgPrefs({ markBriefingSeen: ch.id });
    if (prefRes.ok) onMetaUpdated(prefRes.data);
    await launchTaggedSession({
      goal: ch.goal,
      durationMinutes: ch.durationMinutes,
      practiceMode: ch.practiceMode,
      pressure: ch.pressure,
      tag: {
        kind: 'campaign',
        chapterId: ch.id,
        title: `${ch.code} ${ch.name}`,
        hintsDisabled: false,
        targetQuestions: 8,
        createdAt: Date.now(),
      },
    });
  };

  const handleStartWeekly = async (wk: WeeklyChallenge) => {
    await launchTaggedSession({
      goal: wk.goal,
      durationMinutes: wk.durationMinutes,
      practiceMode: 'weakness-focus',
      pressure: false,
      tag: {
        kind: 'weekly',
        weeklyId: wk.id,
        title: `${wk.weekBadge} · ${wk.title}`,
        hintsDisabled: weeklyNoHints,
        targetQuestions: 5,
        createdAt: Date.now(),
      },
    });
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="roles">
      <div className="page-head">
        <div className="over">MISSION SELECT / CAMPAIGN · WEEKLY · FREE PLAY</div>
        <h1>选择岗位与关卡</h1>
        <div className="sub">
          双岗 6 主技能 + 独立协作维。当前题库诚实标注：开发草案（0 人工盲审 · 不冒充已过审）。提示永久免费、压力终面始终开放体验。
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
                  onClick={() => {
                    sfx.tick();
                    setSelectedRole(role.id);
                    setBriefingChapter(null);
                  }}
                >
                  <small>
                    0{idx + 1} / {role.label}
                    {auditMode ? ` · ${role.catalogVersion} · draft=${totalDrafts} · reviewed=${totalReviewed}` : ` · ${totalDrafts} 道草案题`}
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
            <div className="glass" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div className="micro">ACTIVE MISSION / 当前岗位有进行中场次</div>
                <div className="tip" style={{ margin: 0 }}>
                  {rpgMeta.sessionTags[activeSessionForRole.sessionId]?.title ?? activeSessionForRole.sessionId}（已答{' '}
                  {activeSessionForRole.submittedCount} 题）。同岗位同时仅运行一场，可先继续或收尾生成战报。
                </div>
              </div>
              <button type="button" className="btn" onClick={() => onSessionReady(activeSessionForRole.sessionId)}>
                继续该场面试 ↗
              </button>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 14, marginBottom: 12, flexWrap: 'wrap' }}>
            <button type="button" className={`btn sm${modeTab === 'campaign' ? '' : ' secondary'}`} onClick={() => setModeTab('campaign')}>
              主线 4 幕 / CAMPAIGN
            </button>
            <button type="button" className={`btn sm${modeTab === 'weekly' ? '' : ' secondary'}`} onClick={() => setModeTab('weekly')}>
              每周专题周 / WEEKLY
            </button>
            <button type="button" className={`btn sm${modeTab === 'free' ? '' : ' secondary'}`} onClick={() => setModeTab('free')}>
              自由演练 / FREE PLAY
            </button>
          </div>

          {modeTab === 'campaign' && (
            <>
              {briefingChapter && (
                <div className="glass" style={{ borderLeftColor: briefingChapter.portrait === 'hero-neon' ? '#ff7c9c' : '#69fff0' }}>
                  <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                    <img
                      src={briefingChapter.portrait === 'hero-neon' ? HERO_NEON_IMG : OPERATOR_IMG}
                      alt={briefingChapter.name}
                      style={{ width: 68, height: 68, objectFit: 'cover', border: '1px solid #69fff0' }}
                    />
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div className="micro">MISSION BRIEFING / {briefingChapter.code} {briefingChapter.name}</div>
                      {briefingChapter.briefingLines.map((line, i) => (
                        <div key={i} className="tip" style={{ margin: '3px 0' }}>
                          <strong>{line.speaker}：</strong> {line.text}
                        </div>
                      ))}
                      <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={submitting || Boolean(activeSessionForRole)}
                          onClick={() => void handleConfirmBriefing(briefingChapter)}
                        >
                          {submitting ? '正在连接终端...' : '跳过并直接开战 ↗'}
                        </button>
                        <button type="button" className="util-btn" onClick={() => setBriefingChapter(null)}>
                          取消
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="chapter-grid">
                {chapters.map((ch) => (
                  <div
                    key={ch.id}
                    className={`chapter-card${ch.pressure ? ' boss' : ''}${ch.unlocked ? '' : ' locked'}`}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span className="micro" style={{ marginBottom: 0 }}>
                          {ch.code} · {ch.durationMinutes}MIN {ch.pressure ? '· BOSS' : ''}
                        </span>
                        <span className={`rpg-pill${ch.cleared ? ' gold' : ''}`}>
                          {ch.cleared ? '★ 已通关' : ch.unlocked ? '已解锁' : '待前置推进'}
                        </span>
                      </div>
                      <strong style={{ display: 'block', marginTop: 6, color: '#fff', fontSize: 15 }}>{ch.name}</strong>
                      <div className="tip" style={{ fontSize: 12, margin: '4px 0' }}>
                        {ch.subtitle}
                      </div>
                      <div style={{ fontSize: 11, color: '#8deeff' }}>通关条件：{ch.clearCriteria}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={submitting || Boolean(activeSessionForRole) || !ch.unlocked}
                        onClick={() => void handleOpenChapter(ch)}
                      >
                        {ch.unlocked ? (ch.cleared ? '再次挑战 ↗' : '开始潜航 ↗') : '前置未达成（可在自由演练直达）'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {modeTab === 'weekly' && (
            <>
              <div className="glass" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div className="micro">WEEKLY THEME / 同岗位每周专题挑战周</div>
                  <div className="tip" style={{ margin: 0 }}>
                    固定专题聚焦，可开启“0 提示标准竞技规则”，结束后生成可对比脱敏挑战卡与双份试炼币记录。
                  </div>
                </div>
                <button
                  type="button"
                  className={`util-btn${weeklyNoHints ? ' active' : ''}`}
                  onClick={() => setWeeklyNoHints((v) => !v)}
                >
                  {weeklyNoHints ? '已开启：禁提示标准规则 (0 提示)' : '普通练习规则 (保留 2 次免费提示)'}
                </button>
              </div>
              <div className="chapter-grid">
                {weeklyChallenges.map((wk) => (
                  <div key={wk.id} className="chapter-card">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="micro" style={{ marginBottom: 0 }}>
                          {wk.weekBadge}
                        </span>
                        <span className="rpg-pill">{wk.focusSkillLabel}</span>
                      </div>
                      <strong style={{ display: 'block', marginTop: 6, color: '#fff' }}>{wk.title}</strong>
                      <div className="tip" style={{ fontSize: 12, margin: '4px 0' }}>
                        {wk.summary}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={submitting || Boolean(activeSessionForRole)}
                      onClick={() => void handleStartWeekly(wk)}
                    >
                      进入专题对战 ({wk.durationMinutes}m) ↗
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {modeTab === 'free' && (
            <div className="glass">
              <div className="micro">FREE PLAY / 自由演练配置（含在线 Live 凭证接入 · 压力模式无门槛直通）</div>
              <div className="config-grid">
                <div className="field" style={{ gridColumn: 'span 2' }}>
                  <label htmlFor="roleGoal">本场训练目标 (Goal)</label>
                  <input id="roleGoal" value={goal} maxLength={500} onChange={(e) => setGoal(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="practiceModeSelect">规划策略</label>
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
                    <option value="offline-fixture">离线确定性校验 (零付费)</option>
                    <option value="live">在线真实模型 (需 DPAPI 凭证授权)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="pressureCheck">追问强度（始终开放）</label>
                  <select
                    id="pressureCheck"
                    value={pressure ? 'yes' : 'no'}
                    onChange={(e) => setPressure(e.target.value === 'yes')}
                  >
                    <option value="no">常规实战追问</option>
                    <option value="yes">高压限时 BOSS 追问</option>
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
                    <select id="liveCred" value={credentialRef} onChange={(e) => setCredentialRef(e.target.value)}>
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
                  onClick={() =>
                    void launchTaggedSession({
                      goal,
                      durationMinutes,
                      practiceMode,
                      pressure,
                      tag: {
                        kind: 'free',
                        title: pressure ? '自由演练 [高压终面模式]' : '自由演练',
                        hintsDisabled: false,
                        targetQuestions: 8,
                        createdAt: Date.now(),
                      },
                    })
                  }
                >
                  {submitting ? '正在创建会话...' : '启动自由演练会话 ↗'}
                </button>
                {mode === 'live' && (
                  <button type="button" className="btn secondary sm" onClick={onOpenVault}>
                    管理 safeStorage 凭证
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
