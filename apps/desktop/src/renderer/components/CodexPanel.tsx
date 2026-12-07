import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DesktopBridge, LocalSessionView } from '../../shared/bridge.ts';
import type { LocalAnswerView } from '../../../../../packages/contracts/src/local-presentation.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';

interface CodexEntry {
  sessionId: string;
  roleId: RoleId;
  startedAt: number;
  answer: LocalAnswerView;
}

export function CodexPanel({
  active,
  bridge,
  auditMode,
  onToast,
  onGoTrain,
}: {
  active: boolean;
  bridge: DesktopBridge;
  auditMode: boolean;
  onToast: (msg: string) => void;
  onGoTrain: (roleId: RoleId) => void;
}) {
  const [roleFilter, setRoleFilter] = useState<'all' | RoleId>('all');
  const [tagFilter, setTagFilter] = useState<'all' | 'weak' | 'abstained' | 'assisted' | 'mastered'>('all');
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<CodexEntry[]>([]);

  const loadCodex = useCallback(async () => {
    setLoading(true);
    try {
      const sRes = await bridge.listSessions({ limit: 20 });
      if (!sRes.ok) {
        onToast(`${sRes.code}: ${sRes.message}`);
        return;
      }
      const submittedSessions: LocalSessionView[] = sRes.data.filter((s) => s.submittedCount > 0);
      const collected: CodexEntry[] = [];
      await Promise.all(
        submittedSessions.map(async (s) => {
          const p1 = await bridge.getAnswerPage(s.sessionId, { offset: 0, limit: 5 });
          if (!p1.ok) return;
          for (const item of p1.data.items) {
            collected.push({ sessionId: s.sessionId, roleId: s.roleId, startedAt: s.startedAt, answer: item });
          }
          if (p1.data.nextOffset !== null) {
            const p2 = await bridge.getAnswerPage(s.sessionId, { offset: p1.data.nextOffset, limit: 5 });
            if (p2.ok) {
              for (const item of p2.data.items) {
                collected.push({ sessionId: s.sessionId, roleId: s.roleId, startedAt: s.startedAt, answer: item });
              }
            }
          }
        }),
      );
      collected.sort((a, b) => b.startedAt - a.startedAt);
      setEntries(collected);
    } finally {
      setLoading(false);
    }
  }, [bridge, onToast]);

  useEffect(() => {
    if (!active) return;
    void loadCodex();
  }, [active, loadCodex]);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return entries.filter((e) => {
      if (roleFilter !== 'all' && e.roleId !== roleFilter) return false;
      const a = e.answer;
      if (tagFilter === 'abstained' && a.status !== 'abstained') return false;
      if (tagFilter === 'assisted' && !a.assistance) return false;
      if (tagFilter === 'weak' && !(a.status === 'scored' && !a.assistance && (a.normalizedScore ?? 0) < 0.65)) return false;
      if (tagFilter === 'mastered' && !(a.status === 'scored' && !a.assistance && (a.normalizedScore ?? 0) >= 0.8)) return false;
      if (q && !a.questionText.toLowerCase().includes(q) && !a.questionId.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, roleFilter, tagFilter, keyword]);

  const weakCount = entries.filter((e) => e.answer.status === 'scored' && !e.answer.assistance && (e.answer.normalizedScore ?? 0) < 0.65).length;
  const abstainedCount = entries.filter((e) => e.answer.status === 'abstained').length;
  const uniqueQuestions = new Set(entries.map((e) => e.answer.questionId)).size;

  return (
    <section className={`panel${active ? ' active' : ''}`} id="codex">
      <div className="page-head">
        <div className="over">QUESTION CODEX / WEAKNESS ARCHIVE</div>
        <h1>错题图鉴</h1>
        <div className="sub">按真实已作答记录自动收录（区分“低分薄弱”“诚实弃评 null”“提示辅助隔离”与“高光掌握”）</div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          <div className="stat-row">
            <div className="stat">
              <strong>{uniqueQuestions}</strong>
              <p>图鉴已收录独立题目（来自近 20 场历史记录）</p>
            </div>
            <div className="stat">
              <strong>{weakCount}</strong>
              <p>独立待突破薄弱作答（得分 &lt; 65%）</p>
            </div>
            <div className="stat">
              <strong>{abstainedCount}</strong>
              <p>诚实弃评记录（已记 null 护住可信度）</p>
            </div>
          </div>

          <div className="glass" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {(['all', 'java-backend', 'web-frontend'] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`btn sm${roleFilter === r ? '' : ' secondary'}`}
                onClick={() => setRoleFilter(r)}
              >
                {r === 'all' ? '全部岗位' : r === 'java-backend' ? 'Java 后端' : 'Web 前端'}
              </button>
            ))}
            {(
              [
                ['all', '全部条目'],
                ['weak', '薄弱错题'],
                ['abstained', '诚实弃评'],
                ['assisted', '提示辅助'],
                ['mastered', '高光掌握'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`util-btn${tagFilter === k ? ' active' : ''}`}
                onClick={() => setTagFilter(k)}
              >
                {label}
              </button>
            ))}
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索题目关键字或题号..."
              style={{
                flex: 1,
                minWidth: 180,
                padding: '5px 9px',
                background: 'rgba(3, 18, 42, 0.85)',
                border: '1px solid rgba(105, 255, 240, 0.4)',
                color: '#e8fbff',
                fontSize: 12,
              }}
            />
          </div>

          {loading ? (
            <div className="glass">正在扫描本机 SQLite 历史作答图鉴...</div>
          ) : filtered.length === 0 ? (
            <div className="glass">
              <div className="micro">EMPTY CODEX</div>
              <p className="tip">当前筛选条件下暂无已收录题目。完成面试或开启右上角「DEMO 演示视角」即可预览完整错题图鉴。</p>
            </div>
          ) : (
            filtered.map((entry) => {
              const a = entry.answer;
              const scoreLabel =
                a.status === 'abstained'
                  ? '诚实弃评 (null)'
                  : a.status === 'needs_clarification'
                    ? '待澄清'
                    : a.normalizedScore !== null
                      ? `${Math.round(a.normalizedScore * 100)}%`
                      : '未评分';
              return (
                <div key={`${entry.sessionId}:${a.answerId}`} className="glass">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <strong style={{ color: '#fff', fontSize: 14 }}>{a.questionText}</strong>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="rpg-pill">{entry.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'}</span>
                      {a.assistance && <span className="rpg-pill gold">战术提示·已隔离</span>}
                      <span className={`rpg-pill${a.status === 'abstained' ? ' warn' : ''}`}>{scoreLabel}</span>
                    </div>
                  </div>
                  {a.evidence.map((ev) => (
                    <div key={ev.id} className="quote-box" style={{ marginTop: 8 }}>
                      {auditMode && (
                        <div style={{ fontSize: 11, color: '#79e7ff', marginBottom: 3 }}>
                          {a.questionId} · UTF-16 [{ev.start}, {ev.end}] · {entry.sessionId}
                        </div>
                      )}
                      <mark>{ev.excerpt}</mark>
                    </div>
                  ))}
                  {a.improvements.length > 0 && (
                    <div className="tip" style={{ fontSize: 12, marginTop: 6 }}>
                      待补强点：{a.improvements.join('；')}
                    </div>
                  )}
                  <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ fontSize: 11, color: '#9edcf5' }}>
                      记录时间：{new Date(entry.startedAt).toLocaleString('zh-CN')}
                    </span>
                    <button type="button" className="btn sm" onClick={() => onGoTrain(entry.roleId)}>
                      去讨伐同类未见题 ↗
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
