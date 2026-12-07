import { useEffect, useMemo, useState } from 'react';
import type { DesktopBridge, RpgMeta } from '../../shared/bridge.ts';
import { DAILY_COIN_CAP, earnedCoinsOnDay, localDayKey } from '../../shared/rpg.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import type { LocalPracticeRecommendationsView, LocalProfileView } from '../../../../../packages/contracts/src/local-presentation.ts';
import { deriveRankTier, deriveSkillTree, type RpgEvidenceInput } from '../lib/rpg-engine.ts';

function RadarChart6({ skills }: { skills: LocalProfileView['mainSkills'] }) {
  const cx = 160;
  const cy = 128;
  const maxR = 74;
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
    <svg width="100%" height="256" viewBox="0 0 320 256" aria-label="六大主技能雷达图">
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
        const anchor = Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end';
        return (
          <g key={s.skillId}>
            <line x1={cx} y1={cy} x2={ax} y2={ay} stroke="rgba(105, 255, 240, 0.24)" strokeWidth="1" />
            <text
              x={lx}
              y={ly}
              fill="#b8f4ff"
              fontSize="10"
              fontWeight="700"
              textAnchor={anchor}
              dominantBaseline="middle"
            >
              {s.label.slice(0, 7)}
            </text>
          </g>
        );
      })}
      <polygon fill="rgba(73, 239, 255, 0.28)" stroke="#69fff0" strokeWidth="2.2" points={valuePolygon} />
      {skills.map((s, idx) => {
        const val = s.mastery !== null ? Math.max(0.08, s.mastery) : 0.04;
        const [px, py] = pointAt(idx, val);
        return <circle key={s.skillId} cx={px} cy={py} r="3.4" fill={s.mastery !== null ? '#98ffff' : '#4a7092'} />;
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
        <div className="over">STATUS / RADAR · SKILL TREE · THREE-METRIC LEDGER</div>
        <h1>成长档案</h1>
        <div className="sub">
          XP 经验、Coins 试炼币与参考 RP 段位严格三值独立（已自动隔离提示辅助作答，刷次数不涨段位）
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
            <button
              type="button"
              className={`btn sm${roleId === 'java-backend' ? '' : ' secondary'}`}
              onClick={() => {
                setRoleId('java-backend');
                setSelectedSkillId('');
              }}
            >
              Java 后端
            </button>
            <button
              type="button"
              className={`btn sm${roleId === 'web-frontend' ? '' : ' secondary'}`}
              onClick={() => {
                setRoleId('web-frontend');
                setSelectedSkillId('');
              }}
            >
              Web 前端
            </button>
          </div>

          <div className="stat-row">
            <div className="stat">
              <strong>Lv.{String(level).padStart(2, '0')}</strong>
              <p>
                成长经验 {totalXp} XP（距下一级还差 {500 - (totalXp % 500)} · 复测 {xp?.completedRetests ?? 0} 次）
              </p>
              <div className="bar-track" style={{ marginTop: 6 }}>
                <div className="bar-fill" style={{ width: `${xpProgress}%` }} />
              </div>
            </div>
            <div className="stat">
              <strong style={{ color: '#ffe8a3' }}>{rpgMeta.coinsBalance} Coins</strong>
              <p>
                单机本地试炼币（今日已领 {earnedToday}/{DAILY_COIN_CAP} · 仅用于兑换额外训练）
              </p>
            </div>
            <div className="stat">
              <strong>{rankTier.name}</strong>
              <p>
                本地参考 RP {rankTier.rp}（非校准正式排位 · 完成 {xp?.completedInterviews ?? points.length} 场）
              </p>
            </div>
          </div>

          {profile && (
            <div className="choice-layout" style={{ alignItems: 'stretch', marginBottom: 12 }}>
              <div className="glass" style={{ marginBottom: 0 }}>
                <div className="micro">
                  6-AXIS RADAR / 六大主技能雷达{auditMode ? ` (memory v${profile.memoryVersion})` : ''}
                </div>
                <RadarChart6 skills={profile.mainSkills} />
              </div>

              <div className="glass" style={{ marginBottom: 0 }}>
                <div className="micro">INDEPENDENT DIMENSIONS / 分维进度与独立协作维</div>
                {profile.mainSkills.map((s) => (
                  <div key={s.skillId} className="skill-bar-row">
                    <span>{s.label}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((s.mastery ?? 0) * 100)}%` }} />
                    </div>
                    <span>
                      {s.mastery === null ? '无独立分' : `${Math.round(s.mastery * 100)}%`} · 独 {s.independentQuestions}
                      {auditMode ? ` (排辅 ${s.assistedExcludedCount})` : ''}
                    </span>
                  </div>
                ))}
                {profile.behavioralSkills.map((b) => (
                  <div key={b.skillId} className="skill-bar-row" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #69fff022' }}>
                    <span style={{ color: '#9df9ff' }}>{b.label} (独立维)</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((b.mastery ?? 0) * 100)}%`, background: '#b39cff' }} />
                    </div>
                    <span>{b.mastery === null ? '无独立分' : `${Math.round(b.mastery * 100)}%`}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {treeNodes.length > 0 && (
            <div className="glass">
              <div className="micro">4-STAGE SKILL TREE / 点击任意技能节点查看进阶条件</div>
              <div className="skill-tree-grid">
                {treeNodes.map((node) => (
                  <button
                    key={node.skillId}
                    type="button"
                    className={`tree-node${selectedNode?.skillId === node.skillId ? ' active' : ''}`}
                    onClick={() => setSelectedSkillId(node.skillId)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <strong>{node.label}</strong>
                      <span className={`rpg-pill${node.stage >= 3 ? ' gold' : ''}`}>{node.stageLabel}</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#bfe9fc' }}>
                      独立掌握：{node.mastery === null ? '未观测' : `${Math.round(node.mastery * 100)}%`} · 独立题{' '}
                      {node.independentQuestions}
                    </div>
                  </button>
                ))}
              </div>
              {selectedNode && (
                <div className="quote-box" style={{ marginTop: 10 }}>
                  <strong>{selectedNode.label}（当前阶位：{selectedNode.stageLabel}）</strong>
                  <div style={{ marginTop: 4 }}>进阶要求：{selectedNode.nextRequirement}</div>
                  {selectedNode.assistedExcludedCount > 0 && (
                    <div style={{ fontSize: 11, color: '#ffe3b2', marginTop: 3 }}>
                      提示：已自动排除 {selectedNode.assistedExcludedCount} 条提示辅助作答，保证技能树点数来自真实独立表现。
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {points.length > 0 && (
            <div className="glass">
              <div className="micro">GROWTH TRAJECTORY / 历次独立观测轨迹</div>
              <svg width="100%" height="90" viewBox="0 0 600 90" aria-label="成长趋势图">
                <polyline
                  fill="none"
                  stroke="#69fff0"
                  strokeWidth="2.5"
                  points={points
                    .map((pt, i) => {
                      const vals = pt.skillScores.map((s) => s.averageScore).filter((v): v is number => v !== null);
                      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
                      const x = points.length === 1 ? 300 : (i / (points.length - 1)) * 560 + 20;
                      const y = 78 - avg * 60;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              </svg>
            </div>
          )}

          {rec && (
            <div className="glass">
              <div className="micro">PRACTICE RECOMMENDATIONS / 定向补强与官方学习资源</div>
              {rec.goals.length === 0 ? (
                <p className="tip">暂无练习推荐目标。完成一场面试后将自动生成薄弱项建议。</p>
              ) : (
                rec.goals.map((g) => (
                  <div key={g.skillId} style={{ marginBottom: 8 }}>
                    <strong>
                      {g.label}（{g.learningStatus}）
                    </strong>
                    <div className="tip" style={{ margin: '2px 0' }}>
                      {g.action}
                    </div>
                  </div>
                ))
              )}
              {rec.resources.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div className="micro">RECOMMENDED RESOURCES (DRAFT CATALOG)</div>
                  {rec.resources.map((r) => (
                    <div key={r.resource.id} className="tip" style={{ margin: '4px 0', fontSize: 12 }}>
                      [{r.resource.reviewStatus}] {r.resource.title} — {r.explanation} ({r.resource.url})
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className="btn sm" style={{ marginTop: 10 }} onClick={() => onGoTasks(roleId)}>
                前往修炼任务 & 试炼币商店 ↗
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
