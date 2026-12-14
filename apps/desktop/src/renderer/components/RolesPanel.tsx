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
  const [choosingRole, setChoosingRole] = useState(true);
  const [sessions, setSessions] = useState<LocalSessionView[]>([]);
  const [credentials, setCredentials] = useState<CredentialMeta[]>([]);
  const [selectedRole, setSelectedRole] = useState<RoleId>('java-backend');
  const [modeTab, setModeTab] = useState<'campaign' | 'weekly' | 'free'>('campaign');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('');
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
    if (!active) {
      setChoosingRole(true);
      return;
    }
    let cancelled = false;
    setRoles(null);
    void Promise.all([bridge.listRoles(), bridge.listSessions({ limit: 20 }), bridge.listCredentials()]).then(
      ([rRes, sRes, cRes]) => {
        if (cancelled) return;
        setRoles(rRes.ok ? rRes.data : []);
        if (!rRes.ok) onToast(`${rRes.code}: ${rRes.message}`);
        if (sRes.ok) setSessions(sRes.data);
        if (cRes.ok) {
          setCredentials(cRes.data);
          const llmFirst = cRes.data.find((c) => c.capability === 'llm');
          if (llmFirst) {
            setCredentialRef((prev) => prev || llmFirst.ref);
          }
        }
      },
    ).catch(() => {
      if (!cancelled) setRoles([]);
    });
    return () => {
      cancelled = true;
    };
  }, [active, bridge, onToast]);

  const activeSessionForRole = sessions.find(
    (s) => s.roleId === selectedRole && !s.hasReport && s.phase !== 'completed' && s.phase !== 'expired',
  );

  const chapters = useMemo(() => getCampaignChapters(selectedRole, evidence), [selectedRole, evidence]);
  const weeklyChallenges = useMemo(() => getWeeklyChallenges(selectedRole), [selectedRole]);
  const currentRoleInfo = roles?.find((r) => r.id === selectedRole);

  useEffect(() => {
    const firstPreferred = chapters.find((c) => c.unlocked && !c.cleared) ?? chapters[0];
    setSelectedChapterId((prev) => (chapters.some((c) => c.id === prev) ? prev : firstPreferred?.id ?? ''));
  }, [chapters]);

  const activeChapter = chapters.find((c) => c.id === selectedChapterId) ?? chapters[0] ?? null;

  const totalDrafts = currentRoleInfo
    ? currentRoleInfo.skills.reduce((sum, s) => sum + s.draftCount, 0) +
      currentRoleInfo.behavioralSkills.reduce((sum, s) => sum + s.draftCount, 0)
    : 0;
  const totalReviewed = currentRoleInfo
    ? currentRoleInfo.skills.reduce((sum, s) => sum + s.reviewedCount, 0) +
      currentRoleInfo.behavioralSkills.reduce((sum, s) => sum + s.reviewedCount, 0)
    : 0;

  const launchTaggedSession = async (params: {
    goal: string;
    durationMinutes: number;
    practiceMode: 'weakness-focus' | 'broad-coverage';
    pressure: boolean;
    tag: SessionTag;
  }) => {
    if (submitting || activeSessionForRole) return;
    if (mode === 'live' && !credentialRef) {
      onToast('请先在「系统 → 模型凭证」保存至少一条 LLM 凭证，再启动 live 模式。');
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
      onSessionReady(res.data.sessionId);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLaunchChapter = async (ch: CampaignChapter) => {
    if (!rpgMeta.seenBriefings.includes(ch.id)) {
      const prefRes = await bridge.updateRpgPrefs({ markBriefingSeen: ch.id });
      if (prefRes.ok) onMetaUpdated(prefRes.data);
    }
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

  if (choosingRole || !roles?.length) {
    return (
      <section className={`panel role-picker${active ? ' active' : ''}`} id="roles">
        <div className="mission-heading">
          <span>MISSION SELECT / CAREER PATH</span>
          <h1>选择岗位</h1>
          <p>以挑战的方式开始一场模拟面试。不同岗位拥有不同的知识方向。</p>
        </div>
        <div className="choice-layout">
          {!roles?.length && (
            <p role="status">{roles ? '暂无可用岗位，请检查本地 Agent 后返回主菜单重试。' : '正在读取岗位…'}</p>
          )}
          {roles?.map((role) => {
            const isJava = role.id === 'java-backend';
            return (
              <button
                type="button"
                key={role.id}
                className="choice"
                onClick={() => {
                  sfx.confirm();
                  setSelectedRole(role.id);
                  setChoosingRole(false);
                }}
              >
                <small>{isJava ? '01 / CLASS · SERVER ENGINEER' : '02 / CLASS · FRONTEND ENGINEER'}</small>
                <strong>{role.label}工程师</strong>
                <em>{isJava ? 'Java · 数据库 · 系统设计 · 并发' : 'JavaScript · React · 浏览器 · 性能'}</em>
                <b aria-hidden="true">↗</b>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className={`panel${active ? ' active' : ''}`} id="roles">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">01</span>
          <h1>开始面试</h1>
          <span
            className="boundary-tag"
            title={`当前题库为开发草案（${totalDrafts} 道，${totalReviewed} 道人工盲审，不冒充已过审/已发布）；提示永久免费，压力模式始终开放。`}
          >
            草案题库
          </span>
        </div>
        <div className="page-head-right">
          <div className="seg-rail" role="tablist" aria-label="切换目标岗位">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`seg-btn${selectedRole === r.id ? ' active' : ''}`}
                onClick={() => {
                  sfx.tick();
                  setSelectedRole(r.id);
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          {auditMode && currentRoleInfo && (
            <div className="audit-strip">
              catalogVersion={currentRoleInfo.catalogVersion} · draftCount={totalDrafts} · reviewedCount={totalReviewed} ·
              免费提示上限 2 次/题 · 压力终面无金币门槛
            </div>
          )}

          {activeSessionForRole && (
            <div className="inline-notice">
              <div>
                <strong>进行中场次：</strong>
                {rpgMeta.sessionTags[activeSessionForRole.sessionId]?.title ?? activeSessionForRole.sessionId}（已答{' '}
                {activeSessionForRole.submittedCount} 题）
              </div>
              <button type="button" className="btn sm" onClick={() => onSessionReady(activeSessionForRole.sessionId)}>
                继续该场面试 ↗
              </button>
            </div>
          )}

          <div className="tab-rail">
            <div className="tab-links">
              <button type="button" className={`tab-link${modeTab === 'campaign' ? ' active' : ''}`} onClick={() => setModeTab('campaign')}>
                主线 4 幕
              </button>
              <button type="button" className={`tab-link${modeTab === 'weekly' ? ' active' : ''}`} onClick={() => setModeTab('weekly')}>
                每周专题
              </button>
              <button type="button" className={`tab-link${modeTab === 'free' ? ' active' : ''}`} onClick={() => setModeTab('free')}>
                自由演练
              </button>
            </div>
            {modeTab === 'weekly' && (
              <button
                type="button"
                className={`util-btn${weeklyNoHints ? ' active' : ''}`}
                onClick={() => setWeeklyNoHints((v) => !v)}
              >
                {weeklyNoHints ? '标准禁提示规则：开' : '标准禁提示规则：关'}
              </button>
            )}
          </div>

          {modeTab === 'campaign' && (
            <>
              <div className="route-track" role="listbox" aria-label="主线四幕路线图">
                {chapters.map((ch, idx) => {
                  const selected = activeChapter?.id === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      className={`route-node${ch.cleared ? ' cleared' : ''}${ch.pressure ? ' boss' : ''}${selected ? ' selected' : ''}${ch.unlocked ? '' : ' locked'}`}
                      onClick={() => {
                        sfx.tick();
                        setSelectedChapterId(ch.id);
                      }}
                    >
                      <span className="route-dot">{ch.cleared ? '✓' : `0${idx + 1}`}</span>
                      <span className="route-title">{ch.name}</span>
                      <span className="route-meta">
                        {ch.durationMinutes} 分钟{ch.pressure ? ' · 高压 BOSS' : ''} · {ch.cleared ? '已通关' : ch.unlocked ? '可潜航' : '待前置'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeChapter && (
                <div className="briefing-stage">
                  <img
                    className={`briefing-portrait${activeChapter.portrait === 'hero-neon' ? ' boss' : ''}`}
                    src={activeChapter.portrait === 'hero-neon' ? HERO_NEON_IMG : OPERATOR_IMG}
                    alt={activeChapter.name}
                  />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
                      <span className="rpg-pill">{activeChapter.code}</span>
                      {activeChapter.pressure && <span className="rpg-pill warn">BOSS 压力终面</span>}
                      <span className={`rpg-pill${activeChapter.cleared ? ' gold' : ''}`}>
                        {activeChapter.cleared ? '★ 已通关' : activeChapter.unlocked ? '已解锁' : '前置未达成'}
                      </span>
                    </div>
                    <h2 style={{ margin: '0 0 8px', fontSize: 24, fontWeight: 900, color: '#ffffff' }}>{activeChapter.name}</h2>
                    <div className="body-copy" style={{ color: '#cbeeff', marginBottom: 14 }}>
                      {activeChapter.subtitle}
                    </div>
                    <div className="quote-rule" style={{ borderLeftColor: activeChapter.portrait === 'hero-neon' ? '#ff7ca1' : '#69fff0', marginBottom: 14 }}>
                      {activeChapter.briefingLines.map((line, i) => (
                        <div key={i} style={{ margin: i > 0 ? '6px 0 0' : 0 }}>
                          <strong>{line.speaker}：</strong>
                          {line.text}
                        </div>
                      ))}
                    </div>
                    <div className="sub-meta" style={{ marginBottom: 16 }}>
                      通关要求：{activeChapter.clearCriteria} · 默认 8 轮追问 · 每题含 2 次免费提示
                    </div>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn"
                        disabled={submitting || Boolean(activeSessionForRole) || !activeChapter.unlocked}
                        onClick={() => void handleLaunchChapter(activeChapter)}
                      >
                        {submitting
                          ? '正在连接终端...'
                          : activeChapter.unlocked
                            ? activeChapter.cleared
                              ? '再次挑战此幕 ↗'
                              : '确认简报并开战 ↗'
                            : '前置未达成'}
                      </button>
                      {!activeChapter.unlocked && (
                        <button type="button" className="btn secondary sm" onClick={() => setModeTab('free')}>
                          去自由演练直达压力终面 →
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {currentRoleInfo && (
                <div className="sub-meta" style={{ marginTop: 22, paddingTop: 12, borderTop: '1px solid rgba(105, 255, 240, 0.14)' }}>
                  覆盖能力维：{currentRoleInfo.skills.map((s) => s.label).join(' · ')}
                  {currentRoleInfo.behavioralSkills.length > 0 && ` ｜ 独立协作维：${currentRoleInfo.behavioralSkills.map((b) => b.label).join(' · ')}`}
                </div>
              )}
            </>
          )}

          {modeTab === 'weekly' && (
            <div className="ruled-table">
              <div className="ruled-head" style={{ gridTemplateColumns: '110px 220px 140px 1fr 160px' }}>
                <span>周期</span>
                <span>专题名称</span>
                <span>聚焦技能</span>
                <span>挑战说明</span>
                <span style={{ textAlign: 'right' }}>操作</span>
              </div>
              {weeklyChallenges.map((wk) => (
                <div key={wk.id} className="ruled-row" style={{ gridTemplateColumns: '110px 220px 140px 1fr 160px' }}>
                  <span className="rpg-pill">{wk.weekBadge}</span>
                  <strong style={{ color: '#ffffff' }}>{wk.title}</strong>
                  <span style={{ color: '#9deeff' }}>{wk.focusSkillLabel}</span>
                  <span className="sub-meta" style={{ fontSize: 13 }}>
                    {wk.summary}
                  </span>
                  <div style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={submitting || Boolean(activeSessionForRole)}
                      onClick={() => void handleStartWeekly(wk)}
                    >
                      进入对战 {wk.durationMinutes}m ↗
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {modeTab === 'free' && (
            <div>
              <div className="form-sheet">
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="roleGoal">本场训练目标</label>
                  <input id="roleGoal" className="underline-input" value={goal} maxLength={500} onChange={(e) => setGoal(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="practiceModeSelect">规划策略</label>
                  <select
                    id="practiceModeSelect"
                    className="underline-select"
                    value={practiceMode}
                    onChange={(e) => setPracticeMode(e.target.value as 'weakness-focus' | 'broad-coverage')}
                  >
                    <option value="weakness-focus">突击弱点</option>
                    <option value="broad-coverage">全面探索</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="durationInput">时长预算（15–25 分钟）</label>
                  <input
                    id="durationInput"
                    className="underline-input"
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
                    className="underline-select"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'offline-fixture' | 'live')}
                  >
                    <option value="offline-fixture">离线确定性校验（零付费）</option>
                    <option value="live">在线真实模型（需系统凭证授权）</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="pressureCheck">追问强度（始终免费开放）</label>
                  <select
                    id="pressureCheck"
                    className="underline-select"
                    value={pressure ? 'yes' : 'no'}
                    onChange={(e) => setPressure(e.target.value === 'yes')}
                  >
                    <option value="no">常规实战追问</option>
                    <option value="yes">高压限时 BOSS 追问</option>
                  </select>
                </div>
              </div>

              {mode === 'live' && (
                <div className="form-sheet" style={{ paddingTop: 4, borderTop: '1px solid rgba(105, 255, 240, 0.16)' }}>
                  <div className="field">
                    <label htmlFor="liveProvider">供应商</label>
                    <select
                      id="liveProvider"
                      className="underline-select"
                      value={providerId}
                      onChange={(e) => setProviderId(e.target.value as 'bailian' | 'qianwen')}
                    >
                      <option value="bailian">阿里云百炼</option>
                      <option value="qianwen">千问 MaaS</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="liveModel">模型 ID</label>
                    <input id="liveModel" className="underline-input" value={modelId} onChange={(e) => setModelId(e.target.value)} />
                  </div>
                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="liveCred">本地凭证引用（Windows DPAPI）</label>
                    <select id="liveCred" className="underline-select" value={credentialRef} onChange={(e) => setCredentialRef(e.target.value)}>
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

              <div style={{ marginTop: 12, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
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
                        title: pressure ? '自由演练 [高压终面]' : '自由演练',
                        hintsDisabled: false,
                        targetQuestions: 8,
                        createdAt: Date.now(),
                      },
                    })
                  }
                >
                  {submitting ? '正在创建会话...' : '启动自由演练 ↗'}
                </button>
                {mode === 'live' && (
                  <button type="button" className="btn secondary sm" onClick={onOpenVault}>
                    管理凭证库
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
