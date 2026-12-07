import { useMemo, useState } from 'react';
import type { DesktopBridge, RpgMeta } from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import {
  getSampleLeaderboard,
  RANK_TIERS,
  type RankTierInfo,
  type RedactedChallengeCard,
} from '../lib/rpg-engine.ts';

export function ArenaPanel({
  active,
  bridge,
  rpgMeta,
  userTier,
  streakDays,
  auditMode,
  onMetaUpdated,
  onToast,
  onSessionStarted,
}: {
  active: boolean;
  bridge: DesktopBridge;
  rpgMeta: RpgMeta;
  userTier: RankTierInfo;
  streakDays: number;
  auditMode: boolean;
  onMetaUpdated: (meta: RpgMeta) => void;
  onToast: (msg: string) => void;
  onSessionStarted: (sessionId: string) => void;
}) {
  const [tab, setTab] = useState<'duel' | 'board' | 'tiers'>('duel');
  const [roleId, setRoleId] = useState<RoleId>('java-backend');
  const [boardKind, setBoardKind] = useState<'role' | 'campus' | 'friends' | 'weekly'>('role');
  const [peerCardRaw, setPeerCardRaw] = useState('');
  const [peerCard, setPeerCard] = useState<RedactedChallengeCard | null>(null);
  const [busy, setBusy] = useState(false);

  const leaderboard = useMemo(
    () => getSampleLeaderboard(roleId, boardKind, userTier, streakDays, rpgMeta),
    [roleId, boardKind, userTier, streakDays, rpgMeta],
  );

  const handleStartArenaStandard = async () => {
    setBusy(true);
    try {
      const opId = `arena-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const roleLabel = roleId === 'java-backend' ? 'Java 后端' : 'Web 前端';
      const title = `【标准竞技局·0提示】${roleLabel} 异步挑战基准`;
      const res = await bridge.createSession({
        operationId: opId,
        roleId,
        goal: `${title}（全程禁用提示，3-5题标准化评估后可导出脱敏挑战卡）`,
        durationMinutes: 15,
        pressure: false,
        practiceMode: 'weakness-focus',
        mode: 'offline-fixture',
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      const wait = await bridge.waitForJob(res.data.jobId);
      if (!wait.ok || wait.data.status !== 'completed') {
        onToast(!wait.ok ? `${wait.code}: ${wait.message}` : `标准竞技局启动失败：${wait.data.status}`);
        return;
      }
      const tagRes = await bridge.tagSession(res.data.sessionId, {
        kind: 'arena-standard',
        title,
        hintsDisabled: true,
        targetQuestions: 5,
        createdAt: Date.now(),
      });
      if (tagRes.ok) onMetaUpdated(tagRes.data);
      onToast('已创建「禁提示标准竞技局」（提示按钮已锁定禁用）');
      onSessionStarted(res.data.sessionId);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleOptOut = async () => {
    const res = await bridge.updateRpgPrefs({ optOutPublicRank: !rpgMeta.optOutPublicRank });
    if (!res.ok) {
      onToast(`${res.code}: ${res.message}`);
      return;
    }
    onMetaUpdated(res.data);
    onToast(res.data.optOutPublicRank ? '已退出公开榜单展示（仅保留本机存档）' : '已重新加入本地榜单位次对比');
  };

  const handleParsePeerCard = () => {
    try {
      const parsed = JSON.parse(peerCardRaw.trim()) as Partial<RedactedChallengeCard>;
      if (parsed.schema !== 'abyss-challenge-card-v1' || !parsed.challengerNickname) {
        onToast('格式不匹配：请粘贴从「面试战报 → 复制挑战卡」导出的 JSON。');
        return;
      }
      setPeerCard(parsed as RedactedChallengeCard);
      onToast(`已载入对手「${parsed.challengerNickname}」的脱敏挑战卡`);
    } catch {
      onToast('JSON 解析失败，请确认粘贴内容完整。');
    }
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="arena">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">08</span>
          <h1>竞技场</h1>
          <span
            className="boundary-tag amber"
            title="跨设备异步 1v1 联机结算与中央榜单需二期共享服务（暂未上线，绝不冒充已联网）。当前榜单含示例同学数据；零提示挑战局与脱敏挑战卡对撞可真实运行。"
          >
            PROTOTYPE
          </span>
        </div>
        <div className="page-head-right">
          <span className="rpg-pill" title="基于无提示独立表现推导，非正式校准排位">
            {userTier.name} · RP {userTier.rp}
          </span>
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          {auditMode && (
            <div className="audit-strip">
              PROTOTYPE 边界：跨设备联机结算需二期中央服务（未上线）；排行榜含静态示例同行数据；仅无提示独立表现与宿主核验复测推导 RP。
            </div>
          )}

          <div className="tab-rail">
            <div className="tab-links">
              <button type="button" className={`tab-link${tab === 'duel' ? ' active' : ''}`} onClick={() => setTab('duel')}>
                异步 1v1
              </button>
              <button type="button" className={`tab-link${tab === 'board' ? ' active' : ''}`} onClick={() => setTab('board')}>
                排行榜 [示例]
              </button>
              <button type="button" className={`tab-link${tab === 'tiers' ? ' active' : ''}`} onClick={() => setTab('tiers')}>
                6 大段位
              </button>
            </div>
            <div className="seg-rail">
              <button type="button" className={`seg-btn${roleId === 'java-backend' ? ' active' : ''}`} onClick={() => setRoleId('java-backend')}>
                Java 后端
              </button>
              <button type="button" className={`seg-btn${roleId === 'web-frontend' ? ' active' : ''}`} onClick={() => setRoleId('web-frontend')}>
                Web 前端
              </button>
            </div>
          </div>

          {tab === 'duel' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 36 }}>
              <div>
                <div className="sec-title">
                  <span>零提示标准挑战局</span>
                  <span className="rpg-pill">可真实启动</span>
                </div>
                <div className="body-copy" style={{ marginBottom: 14 }}>
                  <div style={{ marginBottom: 8 }}>• 整场锁定禁用战术提示，确保与对手处于同一起跑线。</div>
                  <div style={{ marginBottom: 8 }}>• 默认 5 题节奏（15 分钟），结束后自动结算战报。</div>
                  <div>• 导出不含任何原始回答正文的「脱敏挑战卡」供好友对撞。</div>
                </div>
                <button type="button" className="btn" disabled={busy} onClick={() => void handleStartArenaStandard()}>
                  {busy ? '正在准备标准挑战局...' : `发起 ${roleId === 'java-backend' ? 'Java' : 'Web'} 标准竞技局 ↗`}
                </button>
              </div>

              <div>
                <div className="sec-title">
                  <span>脱敏挑战卡对撞</span>
                  <span className="sub-meta">零原话泄露</span>
                </div>
                <textarea
                  className="underline-textarea"
                  value={peerCardRaw}
                  onChange={(e) => setPeerCardRaw(e.target.value)}
                  placeholder='粘贴好友从「02 面试战报 → 复制挑战卡」导出的 JSON...'
                  style={{ minHeight: 88, fontFamily: 'Consolas, monospace', fontSize: 13 }}
                />
                <div style={{ marginTop: 12 }}>
                  <button type="button" className="btn secondary sm" onClick={handleParsePeerCard}>
                    解析并对比能力雷达
                  </button>
                </div>
                {peerCard && (
                  <div style={{ marginTop: 16 }}>
                    <div className="rpg-pill gold" style={{ marginBottom: 12 }}>
                      对手：{peerCard.challengerNickname} ({peerCard.schoolLabel}) · 评级 {peerCard.grade} · 均分{' '}
                      {peerCard.avgIndependentPercent ?? '--'}%
                    </div>
                    {peerCard.skills.map((s) => (
                      <div key={s.skillId} className="skill-bar-row">
                        <span>{s.label}</span>
                        <div className="bar-track">
                          <div className="bar-fill" style={{ width: `${s.masteryPercent ?? 0}%` }} />
                        </div>
                        <span style={{ textAlign: 'right' }}>{s.masteryPercent === null ? '无独立分' : `${s.masteryPercent}%`}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'board' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                <div className="seg-rail">
                  {(
                    [
                      ['role', '同岗位赛季'],
                      ['campus', '校园同专业'],
                      ['friends', '好友榜'],
                      ['weekly', '本周专题'],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} type="button" className={`seg-btn${boardKind === k ? ' active' : ''}`} onClick={() => setBoardKind(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <button type="button" className="util-btn" onClick={() => void handleToggleOptOut()}>
                  {rpgMeta.optOutPublicRank ? '隐私模式：已退出公开对比' : '当前公开展示 · 点此退出'}
                </button>
              </div>

              <div className="ruled-table">
                <div className="ruled-head" style={{ gridTemplateColumns: '64px 1.2fr 1.2fr 90px 140px 90px' }}>
                  <span>排名</span>
                  <span>选手</span>
                  <span>院校 / 赛道</span>
                  <span>连胜</span>
                  <span>段位</span>
                  <span style={{ textAlign: 'right' }}>RP</span>
                </div>
                {leaderboard.map((row) => (
                  <div
                    key={`${row.rank}-${row.nickname}`}
                    className={`ruled-row${row.isSelf ? ' self' : ''}`}
                    style={{ gridTemplateColumns: '64px 1.2fr 1.2fr 90px 140px 90px' }}
                  >
                    <span style={{ fontStyle: 'italic', fontWeight: 900, fontSize: 18, color: row.rank <= 3 ? '#ffe8a3' : '#9eeeff' }}>
                      #{row.rank}
                    </span>
                    <strong style={{ color: '#ffffff' }}>
                      {row.nickname} {row.isSelf ? '★ 本机' : ''}
                    </strong>
                    <span className="sub-meta" style={{ fontSize: 13 }}>
                      {row.schoolLabel}
                    </span>
                    <span>{row.streakDays} 天</span>
                    <span>{row.tierName}</span>
                    <span style={{ textAlign: 'right', fontWeight: 900, color: '#ffe8a3', fontFamily: 'Consolas, monospace' }}>
                      {row.rp}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'tiers' && (
            <div>
              <p className="body-copy" style={{ color: '#cbeeff', marginBottom: 18 }}>
                参考 RP 仅由<strong>无提示辅助的独立掌握度、技能覆盖与宿主核验复测数</strong>推导；刷训练次数与试炼币余额绝不提升段位。
              </p>
              <div className="tier-ladder">
                {RANK_TIERS.map((t, idx) => {
                  const isCurrent = t.id === userTier.id;
                  return (
                    <div
                      key={t.id}
                      className={`tier-step${isCurrent ? ' current' : ''}`}
                      style={{ minHeight: `${112 + idx * 18}px` }}
                    >
                      <div>
                        <div className="sub-meta" style={{ color: isCurrent ? '#ffe8a3' : '#89e8ff', fontWeight: 700 }}>
                          {isCurrent ? '当前段位' : `TIER 0${idx + 1}`}
                        </div>
                        <strong style={{ display: 'block', marginTop: 6, fontSize: 16, color: '#ffffff' }}>{t.name}</strong>
                      </div>
                      <div className="sub-meta" style={{ fontFamily: 'Consolas, monospace', color: '#e6f8ff' }}>
                        {t.maxRp !== null ? `${t.minRp}–${t.maxRp}` : `${t.minRp}+`} RP
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
