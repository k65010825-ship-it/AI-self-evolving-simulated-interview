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
  const [selectedKey, setSelectedKey] = useState('');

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

  const activeEntry =
    filtered.find((e) => `${e.sessionId}:${e.answer.answerId}` === selectedKey) ?? filtered[0] ?? null;

  const formatScore = (a: LocalAnswerView) =>
    a.status === 'abstained'
      ? '弃评 (null)'
      : a.status === 'needs_clarification'
        ? '待澄清'
        : a.normalizedScore !== null
          ? `${Math.round(a.normalizedScore * 100)}%`
          : '未评分';

  return (
    <section className={`panel${active ? ' active' : ''}`} id="codex">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">07</span>
          <h1>错题图鉴</h1>
        </div>
        <div className="page-head-right">
          <span className="sub-meta" style={{ fontSize: 13 }}>
            收录 <strong style={{ color: '#fff' }}>{uniqueQuestions}</strong> 题 · 待突破{' '}
            <strong style={{ color: '#ffe8a3' }}>{weakCount}</strong> · 诚实弃评{' '}
            <strong style={{ color: '#ffd3de' }}>{abstainedCount}</strong>
          </span>
          <div className="seg-rail">
            {(['all', 'java-backend', 'web-frontend'] as const).map((r) => (
              <button key={r} type="button" className={`seg-btn${roleFilter === r ? ' active' : ''}`} onClick={() => setRoleFilter(r)}>
                {r === 'all' ? '全部' : r === 'java-backend' ? 'Java' : 'Web'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="detail">
        <div className="split-pane">
          <div className="split-list">
            <div className="seg-rail" style={{ marginBottom: 10 }}>
              {(
                [
                  ['all', '全部'],
                  ['weak', '薄弱'],
                  ['abstained', '弃评'],
                  ['assisted', '提示'],
                  ['mastered', '掌握'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} type="button" className={`seg-btn${tagFilter === k ? ' active' : ''}`} onClick={() => setTagFilter(k)}>
                  {label}
                </button>
              ))}
            </div>
            <input
              className="underline-input"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索题目关键字或题号..."
            />

            <div className="split-list-scroll">
              {loading ? (
                <div className="body-copy" style={{ padding: 12 }}>
                  正在扫描历史作答图鉴...
                </div>
              ) : filtered.length === 0 ? (
                <div className="body-copy" style={{ color: '#a9d8f2', padding: 12 }}>
                  当前筛选条件下暂无收录条目。完成面试或开启「DEMO 演示」可预览完整图鉴。
                </div>
              ) : (
                filtered.map((entry) => {
                  const key = `${entry.sessionId}:${entry.answer.answerId}`;
                  const selected = activeEntry && `${activeEntry.sessionId}:${activeEntry.answer.answerId}` === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`split-row${selected ? ' active' : ''}`}
                      onClick={() => setSelectedKey(key)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="split-row-title">{entry.answer.questionText}</div>
                        <div className="sub-meta" style={{ marginTop: 4 }}>
                          {entry.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'}
                          {entry.answer.assistance ? ' · 提示辅助' : ''}
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: entry.answer.status === 'abstained' ? '#ffd3de' : '#8ef4ff',
                          flexShrink: 0,
                        }}
                      >
                        {formatScore(entry.answer)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="split-detail">
            {!activeEntry ? (
              <div className="tip">从左侧选择任意一条错题记录查看证据摘要与改进方向。</div>
            ) : (
              <div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                  <span className="rpg-pill">{activeEntry.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'}</span>
                  <span className={`rpg-pill${activeEntry.answer.status === 'abstained' ? ' warn' : ''}`}>
                    {formatScore(activeEntry.answer)}
                  </span>
                  {activeEntry.answer.assistance && <span className="rpg-pill gold">战术提示·已隔离</span>}
                  <span className="sub-meta">{new Date(activeEntry.startedAt).toLocaleString('zh-CN')}</span>
                </div>

                <h2 style={{ margin: '0 0 18px', fontSize: 20, fontWeight: 800, lineHeight: 1.45, color: '#ffffff' }}>
                  {activeEntry.answer.questionText}
                </h2>

                {activeEntry.answer.evidence.length > 0 && (
                  <div style={{ marginBottom: 18 }}>
                    <div className="sec-title">
                      <span>作答证据摘录</span>
                    </div>
                    {activeEntry.answer.evidence.map((ev) => (
                      <div key={ev.id} className="quote-rule" style={{ marginBottom: 8 }}>
                        {auditMode && (
                          <div className="sub-meta" style={{ marginBottom: 4 }}>
                            {activeEntry.answer.questionId} · UTF-16 [{ev.start}, {ev.end}] · {activeEntry.sessionId}
                          </div>
                        )}
                        <mark>{ev.excerpt}</mark>
                      </div>
                    ))}
                  </div>
                )}

                {activeEntry.answer.improvements.length > 0 && (
                  <div style={{ marginBottom: 20 }}>
                    <div className="sec-title">
                      <span>待补强要点</span>
                    </div>
                    {activeEntry.answer.improvements.map((imp, idx) => (
                      <div key={idx} className="body-copy" style={{ marginBottom: 6 }}>
                        • {imp}
                      </div>
                    ))}
                  </div>
                )}

                <button type="button" className="btn" onClick={() => onGoTrain(activeEntry.roleId)}>
                  去讨伐同类未见题 ↗
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
