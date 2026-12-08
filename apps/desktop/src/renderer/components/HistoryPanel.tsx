import { useEffect, useMemo, useState } from 'react';
import type { DesktopBridge, LocalSessionView, RpgMeta } from '../../shared/bridge.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';

export function HistoryPanel({
  active,
  bridge,
  rpgMeta,
  auditMode,
  onToast,
  onOpenReport,
  onResumeSession,
}: {
  active: boolean;
  bridge: DesktopBridge;
  rpgMeta: RpgMeta;
  auditMode: boolean;
  onToast: (msg: string) => void;
  onOpenReport: (sessionId: string) => void;
  onResumeSession: (sessionId: string) => void;
}) {
  const [sessions, setSessions] = useState<LocalSessionView[]>([]);
  const [loading, setLoading] = useState(false);
  const [roleFilter, setRoleFilter] = useState<'all' | RoleId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'reported' | 'active'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');

  useEffect(() => {
    if (!active) return;
    setLoading(true);
    void bridge.listSessions({ limit: 50 }).then((res) => {
      setLoading(false);
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setSessions(res.data);
    });
  }, [active, bridge, onToast]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (roleFilter !== 'all' && s.roleId !== roleFilter) return false;
      if (statusFilter === 'reported' && !s.hasReport) return false;
      if (statusFilter === 'active' && s.hasReport) return false;
      const tagTitle = rpgMeta.sessionTags[s.sessionId]?.title ?? '';
      if (q && !s.sessionId.toLowerCase().includes(q) && !tagTitle.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sessions, roleFilter, statusFilter, query, rpgMeta.sessionTags]);

  const activeItem = filtered.find((s) => s.sessionId === selectedId) ?? filtered[0] ?? null;
  const activeTag = activeItem ? rpgMeta.sessionTags[activeItem.sessionId] : undefined;

  return (
    <section className={`panel${active ? ' active' : ''}`} id="history">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">03</span>
          <h1>历史档案</h1>
          <span className="sub-meta">共 {sessions.length} 场本地 SQLite 存档</span>
        </div>
        <div className="page-head-right">
          <div className="seg-rail" role="tablist" aria-label="按岗位筛选">
            {(['all', 'java-backend', 'web-frontend'] as const).map((r) => (
              <button key={r} type="button" className={`seg-btn${roleFilter === r ? ' active' : ''}`} onClick={() => setRoleFilter(r)}>
                {r === 'all' ? '全部岗位' : r === 'java-backend' ? 'Java 后端' : 'Web 前端'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="detail">
        <div className="split-pane">
          <div className="split-list">
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
              <div className="seg-rail">
                {(['all', 'reported', 'active'] as const).map((st) => (
                  <button key={st} type="button" className={`seg-btn${statusFilter === st ? ' active' : ''}`} onClick={() => setStatusFilter(st)}>
                    {st === 'all' ? '全部状态' : st === 'reported' ? '已结算' : '进行中'}
                  </button>
                ))}
              </div>
            </div>
            <input
              className="underline-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="检索场次标题或 sessionId..."
            />

            <div className="split-list-scroll">
              {loading ? (
                <div className="body-copy" style={{ padding: 12 }}>
                  正在读取本机 SQLite 存档...
                </div>
              ) : filtered.length === 0 ? (
                <div className="body-copy" style={{ padding: 12, color: '#a9d8f2' }}>
                  暂无匹配的面试档案。完成一次模拟面试或切至「DEMO 演示」可查看样例。
                </div>
              ) : (
                filtered.map((s) => {
                  const tag = rpgMeta.sessionTags[s.sessionId];
                  const selected = activeItem?.sessionId === s.sessionId;
                  return (
                    <button
                      key={s.sessionId}
                      type="button"
                      className={`split-row${selected ? ' active' : ''}`}
                      onClick={() => setSelectedId(s.sessionId)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="split-row-title">{tag?.title ?? `${s.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'} 实战会话`}</div>
                        <div className="sub-meta" style={{ marginTop: 4 }}>
                          {new Date(s.startedAt).toLocaleDateString('zh-CN')} · {s.roleId === 'java-backend' ? 'Java' : 'Web'}
                          {s.needsClarification ? ' · 待澄清' : ''}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 800, color: s.hasReport ? '#8ef4ff' : '#ffe3a3' }}>
                          {s.hasReport ? '已结算' : '进行中'}
                        </div>
                        <div className="sub-meta">{s.submittedCount} 题</div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="split-detail">
            {!activeItem ? (
              <div className="tip">从左侧列表中选择任意一场历史面试查看详细信息。</div>
            ) : (
              <div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
                  <span className={`rpg-pill${activeItem.hasReport ? '' : ' gold'}`}>
                    {activeItem.hasReport ? '已结算战报' : `进行中 · ${activeItem.phase}`}
                  </span>
                  <span className="rpg-pill">{activeItem.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'}</span>
                  {activeTag?.hintsDisabled && <span className="rpg-pill warn">禁提示竞技规则</span>}
                </div>

                <h2 style={{ margin: '0 0 18px', fontSize: 22, fontWeight: 900, color: '#ffffff' }}>
                  {activeTag?.title ?? '标准模拟面试存档'}
                </h2>

                <div className="metric-rail" style={{ marginBottom: 20 }}>
                  <div className="metric-cell">
                    <div className="metric-val">{activeItem.submittedCount}</div>
                    <div className="metric-label">已提交作答</div>
                  </div>
                  <div className="metric-cell">
                    <div className="metric-val">{activeItem.scoredCount}</div>
                    <div className="metric-label">有效得分题数</div>
                  </div>
                  <div className="metric-cell">
                    <div className="metric-val">{activeItem.unscoredCount}</div>
                    <div className="metric-label">诚实弃评 (null)</div>
                  </div>
                </div>

                <div className="ruled-table" style={{ marginBottom: 22 }}>
                  <div className="ruled-row" style={{ gridTemplateColumns: '140px 1fr' }}>
                    <span className="sub-meta">开始时间</span>
                    <span>{new Date(activeItem.startedAt).toLocaleString('zh-CN')}</span>
                  </div>
                  <div className="ruled-row" style={{ gridTemplateColumns: '140px 1fr' }}>
                    <span className="sub-meta">运行模式</span>
                    <span>{activeItem.mode === 'live' ? '在线真实模型 (Live)' : '离线确定性校验'}</span>
                  </div>
                  <div className="ruled-row" style={{ gridTemplateColumns: '140px 1fr' }}>
                    <span className="sub-meta">提示规则</span>
                    <span>{activeTag?.hintsDisabled ? '标准竞技禁提示 (0 次)' : '每题 2 次免费提示'}</span>
                  </div>
                  {auditMode && (
                    <div className="ruled-row" style={{ gridTemplateColumns: '140px 1fr' }}>
                      <span className="sub-meta">审计标识</span>
                      <span style={{ fontFamily: 'Consolas, monospace', fontSize: 13 }}>
                        {activeItem.sessionId} · rev={activeItem.revision}
                      </span>
                    </div>
                  )}
                </div>

                {activeItem.hasReport ? (
                  <button type="button" className="btn" onClick={() => onOpenReport(activeItem.sessionId)}>
                    查看正式战报 ↗
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={() => onResumeSession(activeItem.sessionId)}>
                    从断点继续恢复会话 ↗
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
