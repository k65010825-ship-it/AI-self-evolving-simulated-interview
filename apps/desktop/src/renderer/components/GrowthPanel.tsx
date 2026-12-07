import { useEffect, useMemo, useState } from 'react';
import type { DesktopBridge, RpgMeta } from '../../shared/bridge.ts';
import { DAILY_COIN_CAP, earnedCoinsOnDay, localDayKey } from '../../shared/rpg.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import type { LocalPracticeRecommendationsView, LocalProfileView } from '../../../../../packages/contracts/src/local-presentation.ts';
import { deriveRankTier, deriveSkillTree, type RpgEvidenceInput } from '../lib/rpg-engine.ts';

function RadarChart6({ skills }: { skills: LocalProfileView['mainSkills'] }) {
  const cx = 200;
  const cy = 142;
  const maxR = 82;
  const n = skills.length;
  const pointAt = (idx: number, ratio: number) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    return [cx + Math.cos(angle) * maxR * ratio, cy + Math.sin(angle) * maxR * ratio] as const;
  };
  const gridLevels = [0.25, 0.5, 0.75, 1];
  const valuePolygon = skills
    .map((s, idx) => {
      const val = s.mastery !== null ? Math.max(0.08, s.mastery) : 0.04;
      const [x, y] = pointAt(idx, val);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width="100%" height="284" viewBox="0 0 400 284" aria-label="六大主技能雷达图">
      {gridLevels.map((lvl) => (
        <polygon
          key={lvl}
          fill="none"
          stroke="rgba(105, 255, 240, 0.22)"
          strokeWidth="1"
          points={skills
            .map((_, idx) => {
              const [x, y] = pointAt(idx, lvl);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ')}
        />
      ))}
      {skills.map((s, idx) => {
        const [ax, ay] = pointAt(idx, 1);
        const [lx, ly] = pointAt(idx, 1.24);
        const anchor = Math.abs(lx - cx) < 14 ? 'middle' : lx > cx ? 'start' : 'end';
        return (
          <g key={s.skillId}>
            <line x1={cx} y1={cy} x2={ax} y2={ay} stroke="rgba(105, 255, 240, 0.24)" strokeWidth="1" />
            <text
              x={lx}
              y={ly}
              fill="#d6f8ff"
              fontSize="12.5"
              fontWeight="700"
              textAnchor={anchor}
              dominantBaseline="middle"
            >
              {s.label}
            </text>
          </g>
        );
      })}
      <polygon fill="rgba(73, 239, 255, 0.26)" stroke="#69fff0" strokeWidth="2.4" points={valuePolygon} />
      {skills.map((s, idx) => {
        const val = s.mastery !== null ? Math.max(0.08, s.mastery) : 0.04;
        const [px, py] = pointAt(idx, val);
        return <circle key={s.skillId} cx={px} cy={py} r="3.6" fill={s.mastery !== null ? '#98ffff' : '#4a7092'} />;
      })}
    </svg>
  );
}

export function GrowthPanel({
  active,
  bridge,
  rpgMeta,
  evidence,
  auditMode,
  onToast,
  onGoTasks,
}: {
  active: boolean;
  bridge: DesktopBridge;
  rpgMeta: RpgMeta;
  evidence: RpgEvidenceInput;
  auditMode: boolean;
  onToast: (msg: string) => void;
  onGoTasks: (roleId: RoleId) => void;
}) {
  const [roleId, setRoleId] = useState<RoleId>('java-backend');
  const [profile, setProfile] = useState<LocalProfileView | null>(null);
  const [rec, setRec] = useState<LocalPracticeRecommendationsView | null>(null);
  const [xp, setXp] = useState<{ totalXp: number; level: number; completedInterviews: number; verifiedLearnings: number; completedRetests: number } | null>(null);
  const [selectedSkillId, setSelectedSkillId] = useState<string>('');

  useEffect(() => {
    if (!active) return;
    void Promise.all([
      bridge.getProfile({ roleId, offset: 0, limit: 20 }),
      bridge.getPracticeRecommendations({ roleId, maxGoals: 5 }),
      bridge.getLearningStatus(roleId),
    ]).then(([pRes, rRes, lRes]) => {
      if (pRes.ok) {
        setProfile(pRes.data);
        setSelectedSkillId((prev) => prev || pRes.data.mainSkills[0]?.skillId || '');
      } else {
        onToast(`${pRes.code}: ${pRes.message}`);
      }
      if (rRes.ok) setRec(rRes.data);
      if (lRes.ok && lRes.data.available) setXp(lRes.data.xp);
      else setXp(null);
    });
  }, [active, roleId, bridge, onToast]);

  const points = profile?.growthPoints ?? [];
  const treeNodes = useMemo(() => deriveSkillTree(profile), [profile]);
  const selectedNode = treeNodes.find((n) => n.skillId === selectedSkillId) ?? treeNodes[0] ?? null;
  const rankTier = useMemo(() => deriveRankTier(evidence), [evidence]);
  const earnedToday = earnedCoinsOnDay(rpgMeta, localDayKey(Date.now()));
  const totalXp = xp?.totalXp ?? 0;
  const level = xp?.level ?? 1;
  const xpProgress = Math.round(((totalXp % 500) / 500) * 100);

  return (
    <section className={`panel${active ? ' active' : ''}`} id="growth">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">04</span>
          <h1>成长档案</h1>
          <span
            className="boundary-tag"
            title="XP 经验、Coins 试炼币与参考 RP 段位三值严格独立；含提示作答已自动排除，刷次数不涨段位。"
          >
            独立计分
          </span>
        </div>
        <div className="page-head-right">
          <div className="seg-rail" role="tablist" aria-label="切换成长档案岗位">
            <button
              type="button"
              className={`seg-btn${roleId === 'java-backend' ? ' active' : ''}`}
              onClick={() => {
                setRoleId('java-backend');
                setSelectedSkillId('');
              }}
            >
              Java 后端
            </button>
            <button
              type="button"
              className={`seg-btn${roleId === 'web-frontend' ? ' active' : ''}`}
              onClick={() => {
                setRoleId('web-frontend');
                setSelectedSkillId('');
              }}
            >
              Web 前端
            </button>
          </div>
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          {auditMode && profile && (
            <div className="audit-strip">
              memoryVersion={profile.memoryVersion} · XP/Coins/RP 严格三值独立 · 提示辅助与未过审题不污染独立能力分
            </div>
          )}

          <div className="metric-rail">
            <div className="metric-cell">
              <div className="metric-val">Lv.{String(level).padStart(2, '0')}</div>
              <div className="metric-label">成长等级 · {totalXp} XP</div>
              <div className="bar-track" style={{ marginTop: 8, maxWidth: 220 }}>
                <div className="bar-fill" style={{ width: `${xpProgress}%` }} />
              </div>
              <div className="metric-sub">距下一级还差 {500 - (totalXp % 500)} XP · 复测 {xp?.completedRetests ?? 0} 次</div>
            </div>
            <div className="metric-cell" title="仅用于兑换额外训练，提示永久免费">
              <div className="metric-val gold">{rpgMeta.coinsBalance} Coins</div>
              <div className="metric-label">本机试炼币余额</div>
              <div className="metric-sub">
                今日已领 {earnedToday}/{DAILY_COIN_CAP} · 仅用于兑换专项训练
              </div>
            </div>
            <div className="metric-cell" title="基于独立无辅助成绩推导，非跨生校准正式排位">
              <div className="metric-val">{rankTier.name}</div>
              <div className="metric-label">本地参考 RP {rankTier.rp}</div>
              <div className="metric-sub">完成独立评估 {xp?.completedInterviews ?? points.length} 场</div>
            </div>
          </div>

          {profile && (
            <div className="data-stage">
              <div>
                <RadarChart6 skills={profile.mainSkills} />
              </div>
              <div>
                <div className="sec-title">
                  <span>六大主技能与独立协作维</span>
                  <span className="sub-meta">独 = 无提示独立作答数</span>
                </div>
                {profile.mainSkills.map((s) => (
                  <div key={s.skillId} className="skill-bar-row">
                    <span>{s.label}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((s.mastery ?? 0) * 100)}%` }} />
                    </div>
                    <span style={{ textAlign: 'right' }}>
                      {s.mastery === null ? '待评估' : `${Math.round(s.mastery * 100)}%`} · 独 {s.independentQuestions}
                      {auditMode && s.assistedExcludedCount > 0 ? ` (-${s.assistedExcludedCount})` : ''}
                    </span>
                  </div>
                ))}
                {profile.behavioralSkills.map((b) => (
                  <div
                    key={b.skillId}
                    className="skill-bar-row"
                    style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(105, 255, 240, 0.16)' }}
                  >
                    <span style={{ color: '#c4b8ff' }}>{b.label}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((b.mastery ?? 0) * 100)}%`, background: '#b39cff' }} />
                    </div>
                    <span style={{ textAlign: 'right' }}>{b.mastery === null ? '待评估' : `${Math.round(b.mastery * 100)}%`}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {treeNodes.length > 0 && (
            <div style={{ marginBottom: 24 }}>
              <div className="sec-title">
                <span>四阶技能树</span>
                <span className="sub-meta">点选节点查看进阶门槛</span>
              </div>
              <div className="skill-rail-grid">
                {treeNodes.map((node) => (
                  <button
                    key={node.skillId}
                    type="button"
                    className={`skill-pip-node${selectedNode?.skillId === node.skillId ? ' active' : ''}`}
                    onClick={() => setSelectedSkillId(node.skillId)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 15, color: '#ffffff' }}>{node.label}</strong>
                      <span className="sub-meta" style={{ color: node.stage >= 3 ? '#ffe8a3' : '#8ef4ff', fontWeight: 700 }}>
                        {node.stageLabel}
                      </span>
                    </div>
                    <div className="stage-pips">
                      {[1, 2, 3, 4].map((lvl) => (
                        <span key={lvl} className={`stage-pip${node.stage >= lvl ? ' on' : ''}`} />
                      ))}
                    </div>
                    <div className="sub-meta">
                      独立掌握 {node.mastery === null ? '未观测' : `${Math.round(node.mastery * 100)}%`} · 独立题 {node.independentQuestions}
                    </div>
                  </button>
                ))}
              </div>
              {selectedNode && (
                <div className="quote-rule">
                  <strong>
                    {selectedNode.label}（{selectedNode.stageLabel}）
                  </strong>
                  <div style={{ marginTop: 4 }}>进阶要求：{selectedNode.nextRequirement}</div>
                  {selectedNode.assistedExcludedCount > 0 && (
                    <div className="sub-meta" style={{ color: '#ffe3b2', marginTop: 4 }}>
                      已自动排除 {selectedNode.assistedExcludedCount} 条提示辅助作答，技能树仅统计真实独立表现。
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
              gap: 32,
              paddingTop: 18,
              borderTop: '1px solid rgba(105, 255, 240, 0.18)',
            }}
          >
            {points.length > 0 && (
              <div>
                <div className="sec-title">
                  <span>历次独立观测趋势</span>
                  <span className="sub-meta">{points.length} 场</span>
                </div>
                <svg width="100%" height="94" viewBox="0 0 600 94" aria-label="成长趋势图">
                  <line x1="20" y1="80" x2="580" y2="80" stroke="rgba(105, 255, 240, 0.18)" strokeWidth="1" />
                  <polyline
                    fill="none"
                    stroke="#69fff0"
                    strokeWidth="2.5"
                    points={points
                      .map((pt, i) => {
                        const vals = pt.skillScores.map((s) => s.averageScore).filter((v): v is number => v !== null);
                        const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
                        const x = points.length === 1 ? 300 : (i / (points.length - 1)) * 560 + 20;
                        const y = 78 - avg * 58;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                </svg>
              </div>
            )}

            {rec && (
              <div>
                <div className="sec-title">
                  <span>定向补强建议</span>
                  <button type="button" className="btn sm" onClick={() => onGoTasks(roleId)}>
                    前往修炼任务 ↗
                  </button>
                </div>
                {rec.goals.length === 0 ? (
                  <p className="tip">完成一场面试后将自动生成薄弱项补强建议。</p>
                ) : (
                  rec.goals.map((g) => (
                    <div key={g.skillId} style={{ marginBottom: 10 }}>
                      <strong style={{ color: '#ffffff' }}>
                        {g.label} · {g.learningStatus}
                      </strong>
                      <div className="sub-meta" style={{ fontSize: 13 }}>
                        {g.action}
                      </div>
                    </div>
                  ))
                )}
                {rec.resources.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    {rec.resources.slice(0, 3).map((r) => (
                      <div key={r.resource.id} className="sub-meta" style={{ marginTop: 4 }}>
                        [{r.resource.reviewStatus}] {r.resource.title} — {r.resource.url}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
