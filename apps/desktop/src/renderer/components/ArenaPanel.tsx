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
  onMetaUpdated,
  onToast,
  onSessionStarted,
}: {
  active: boolean;
  bridge: DesktopBridge;
  rpgMeta: RpgMeta;
  userTier: RankTierInfo;
  streakDays: number;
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
        onToast('格式不匹配：请粘贴从「面试战报 → 复制脱敏挑战卡」导出的 JSON。');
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
        <div className="over">COMPETITIVE ARENA / ASYNC 1V1 PROTOTYPE</div>
        <h1>竞技场</h1>
        <div className="sub">异步 1v1 对战方案、脱敏挑战卡本地对撞与校园/同岗位段位原型（RP 与 XP、Coins 严格三值独立）</div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div className="prototype-banner">
            <strong>PROTOTYPE 边界声明：</strong> 跨设备异步 1v1 联机结算与中央榜单需二期共享服务（暂未上线，绝不冒充已联网）。下方「标准禁提示挑战局」与「脱敏战绩挑战卡对比」为可真实运行能力，榜单含示例同学数据。
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className={`btn sm${tab === 'duel' ? '' : ' secondary'}`} onClick={() => setTab('duel')}>
              异步 1v1 挑战
            </button>
            <button type="button" className={`btn sm${tab === 'board' ? '' : ' secondary'}`} onClick={() => setTab('board')}>
              校园 / 岗位榜 [示例]
            </button>
            <button type="button" className={`btn sm${tab === 'tiers' ? '' : ' secondary'}`} onClick={() => setTab('tiers')}>
              6 大段位阶梯
            </button>
            <span className="rpg-pill" style={{ marginLeft: 'auto' }}>
              当前参考段位：{userTier.name}（RP {userTier.rp} · 非正式校准排位）
            </span>
          </div>

          {tab === 'duel' && (
            <>
              <div className="glass">
                <div className="micro">REAL PLAYABLE / 标准禁提示竞技演练局</div>
                <p className="tip">
                  严格遵循“正式竞技禁止购买或使用提示”规则：本模式将在整场内<strong>真实禁用提示按钮</strong>，建议作答 3–5 题后生成战报，并导出<strong>不含原始回答文本</strong>的脱敏挑战卡与同学比较能力雷达。
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
                  <button
                    type="button"
                    className={`btn sm${roleId === 'java-backend' ? '' : ' secondary'}`}
                    onClick={() => setRoleId('java-backend')}
                  >
                    Java 后端赛道
                  </button>
                  <button
                    type="button"
                    className={`btn sm${roleId === 'web-frontend' ? '' : ' secondary'}`}
                    onClick={() => setRoleId('web-frontend')}
                  >
                    Web 前端赛道
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void handleStartArenaStandard()}>
                    {busy ? '正在准备标准挑战局...' : '发起零提示标准挑战局 ↗'}
                  </button>
                </div>
              </div>

              <div className="glass">
                <div className="micro">OFFLINE 1V1 CARD COMPARE / 脱敏挑战卡对撞（零原话泄露）</div>
                <p className="tip">在「02 面试战报」点击“复制脱敏挑战卡”发送给好友，把对方卡片粘贴到下方即可做六维掌握度对比：</p>
                <textarea
                  value={peerCardRaw}
                  onChange={(e) => setPeerCardRaw(e.target.value)}
                  placeholder='粘贴对手的 abyss-challenge-card-v1 JSON...'
                  style={{
                    width: '100%',
                    minHeight: 74,
                    padding: 8,
                    background: 'rgba(3, 18, 42, 0.88)',
                    border: '1px solid rgba(105, 255, 240, 0.38)',
                    color: '#e6fbff',
                    fontFamily: 'Consolas, monospace',
                    fontSize: 12,
                  }}
                />
                <div style={{ marginTop: 8 }}>
                  <button type="button" className="btn sm" onClick={handleParsePeerCard}>
                    解析并对比挑战卡
                  </button>
                </div>
                {peerCard && (
                  <div style={{ marginTop: 12 }}>
                    <div className="rpg-pill gold">
                      对手：{peerCard.challengerNickname} ({peerCard.schoolLabel}) · 评级 {peerCard.grade} · 独立均分{' '}
                      {peerCard.avgIndependentPercent ?? '--'}% · 摘要 {peerCard.digest}
                    </div>
                    <div style={{ marginTop: 8 }}>
                      {peerCard.skills.map((s) => (
                        <div key={s.skillId} className="skill-bar-row">
                          <span>{s.label}</span>
                          <div className="bar-track">
                            <div className="bar-fill" style={{ width: `${s.masteryPercent ?? 0}%` }} />
                          </div>
                          <span>{s.masteryPercent === null ? '无独立分' : `${s.masteryPercent}%`}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'board' && (
            <div className="glass">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      ['role', '同岗位赛季榜'],
                      ['campus', '校园同专业榜'],
                      ['friends', '好友榜'],
                      ['weekly', '本周专题榜'],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} type="button" className={`util-btn${boardKind === k ? ' active' : ''}`} onClick={() => setBoardKind(k)}>
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`util-btn${roleId === 'java-backend' ? ' active' : ''}`}
                    onClick={() => setRoleId('java-backend')}
                  >
                    Java
                  </button>
                  <button
                    type="button"
                    className={`util-btn${roleId === 'web-frontend' ? ' active' : ''}`}
                    onClick={() => setRoleId('web-frontend')}
                  >
                    Web
                  </button>
                </div>
                <button type="button" className="util-btn" onClick={() => void handleToggleOptOut()}>
                  {rpgMeta.optOutPublicRank ? '隐私模式：已退出公开排名' : '公开排名中（点此退出）'}
                </button>
              </div>
              {leaderboard.map((row) => (
                <div
                  key={`${row.rank}-${row.nickname}`}
                  className="listline"
                  style={{
                    cursor: 'default',
                    borderLeftColor: row.isSelf ? '#ffe074' : '#7de9fc',
                    background: row.isSelf ? 'rgba(20, 88, 152, 0.92)' : '#0a4596cc',
                  }}
                >
                  <div>
                    <strong>
                      #{row.rank} · {row.nickname} {row.isSelf ? '★ 本机' : ''}
                    </strong>
                    <div style={{ fontSize: 12, color: '#bde9fc' }}>
                      {row.schoolLabel} · 连胜 {row.streakDays} 天 · 段位 {row.tierName}
                    </div>
                  </div>
                  <div className="rpg-pill gold">RP {row.rp}</div>
                </div>
              ))}
            </div>
          )}

          {tab === 'tiers' && (
            <div className="glass">
              <div className="micro">THREE-METRIC DECOUPLING / RP 与 XP、Coins 严格隔离</div>
              <p className="tip">
                仅由<strong>无提示辅助的独立掌握度、技能覆盖数与宿主核验复测数</strong>推导参考 RP；刷训练次数或囤积 Coins 绝不能拉高竞技段位。
              </p>
              <div className="chapter-grid" style={{ marginTop: 10 }}>
                {RANK_TIERS.map((t) => {
                  const isCurrent = t.id === userTier.id;
                  return (
                    <div key={t.id} className={`chapter-card${isCurrent ? ' boss' : ''}`}>
                      <div>
                        <div className="micro">{isCurrent ? 'CURRENT TIER / 当前所处' : 'RANK TIER'}</div>
                        <strong>{t.name}</strong>
                      </div>
                      <div style={{ fontSize: 12, color: '#c8f2ff' }}>
                        RP 区间：{t.maxRp !== null ? `${t.minRp} – ${t.maxRp}` : `${t.minRp}+`}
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
