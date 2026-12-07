import { useEffect, useState } from 'react';
import type { DesktopBridge } from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import type { LocalPracticeRecommendationsView, LocalProfileView } from '../../../../../packages/contracts/src/local-presentation.ts';

export function GrowthPanel({
  active,
  bridge,
  onToast,
  onGoTasks,
}: {
  active: boolean;
  bridge: DesktopBridge;
  onToast: (msg: string) => void;
  onGoTasks: (roleId: RoleId) => void;
}) {
  const [roleId, setRoleId] = useState<RoleId>('java-backend');
  const [profile, setProfile] = useState<LocalProfileView | null>(null);
  const [rec, setRec] = useState<LocalPracticeRecommendationsView | null>(null);
  const [xp, setXp] = useState<{ totalXp: number; level: number; completedInterviews: number; verifiedLearnings: number; completedRetests: number } | null>(null);

  useEffect(() => {
    if (!active) return;
    void Promise.all([
      bridge.getProfile({ roleId, offset: 0, limit: 20 }),
      bridge.getPracticeRecommendations({ roleId, maxGoals: 5 }),
      bridge.getLearningStatus(roleId),
    ]).then(([pRes, rRes, lRes]) => {
      if (pRes.ok) setProfile(pRes.data);
      else onToast(`${pRes.code}: ${pRes.message}`);
      if (rRes.ok) setRec(rRes.data);
      if (lRes.ok && lRes.data.available) setXp(lRes.data.xp);
      else setXp(null);
    });
  }, [active, roleId, bridge, onToast]);

  const points = profile?.growthPoints ?? [];

  return (
    <section className={`panel${active ? ' active' : ''}`} id="growth">
      <div className="page-head">
        <div className="over">STATUS / GROWTH & RECOMMENDATIONS</div>
        <h1>成长档案</h1>
        <div className="sub">只读展示本机 6 主技能 + 独立协作维（已剔除 hint-assisted 辅助证据，XP 仅为本地成长展示，无金币系统）</div>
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
              <strong>Lv.{String(xp?.level ?? 1).padStart(2, '0')}</strong>
              <p>本地等级 (floor(xp/500)+1 · totalXp={xp?.totalXp ?? 0})</p>
            </div>
            <div className="stat">
              <strong>{xp?.completedInterviews ?? points.length}</strong>
              <p>已完成独立面试场次 · 复测 {xp?.completedRetests ?? 0} 次</p>
            </div>
            <div className="stat">
              <strong>{xp?.verifiedLearnings ?? 0}</strong>
              <p>宿主核验修炼完成次数（仅作本地激励展示）</p>
            </div>
          </div>

          {profile && (
            <div className="glass">
              <div className="micro">SKILL PROFILE / 6 主技能 + 独立协作维 (memory v{profile.memoryVersion})</div>
              {[...profile.mainSkills, ...profile.behavioralSkills].map((s) => (
                <div key={s.skillId} className="skill-bar-row">
                  <span>
                    {s.label} {s.category === 'behavioral' ? '(独立维)' : ''}
                  </span>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${Math.round((s.mastery ?? 0) * 100)}%` }} />
                  </div>
                  <span>
                    {s.mastery === null ? '无独立分' : `${Math.round(s.mastery * 100)}%`} · 独立 {s.independentQuestions} · 排除辅助{' '}
                    {s.assistedExcludedCount}
                  </span>
                </div>
              ))}
              {profile.warnings.map((w, idx) => (
                <div key={idx} className="tip" style={{ fontSize: 12 }}>
                  • {w}
                </div>
              ))}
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
              <div className="micro">PRACTICE RECOMMENDATIONS / 针对性练习建议</div>
              {rec.goals.length === 0 ? (
                <p className="tip">暂无练习推荐目标。完成一场面试后将自动生成薄弱项建议。</p>
              ) : (
                rec.goals.map((g) => (
                  <div key={g.skillId} style={{ marginBottom: 10 }}>
                    <strong>
                      {g.label}（{g.reason} · 状态 {g.learningStatus}）
                    </strong>
                    <div className="tip" style={{ margin: '3px 0' }}>
                      {g.action}
                    </div>
                  </div>
                ))
              )}
              {rec.resources.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div className="micro">RECOMMENDED RESOURCES</div>
                  {rec.resources.map((r) => (
                    <div key={r.resource.id} className="tip" style={{ margin: '4px 0' }}>
                      [{r.learningStatus}] {r.resource.title} — {r.explanation} ({r.resource.url})
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className="btn sm" style={{ marginTop: 10 }} onClick={() => onGoTasks(roleId)}>
                前往修炼任务与复测 ↗
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
