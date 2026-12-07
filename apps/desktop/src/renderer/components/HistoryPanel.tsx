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

  return (
    <section className={`panel${active ? ' active' : ''}`} id="history">
      <div className="page-head">
        <div className="over">SAVE DATA / LOCAL SQLITE ARCHIVE v4</div>
        <h1>历史档案</h1>
        <div className="sub">基于本机 SQLite 正式会话存档（支持按岗位/状态检索，区分已结算战报与断点可恢复场次）</div>
      </div>
      <div className="detail">
        <div className="scroll-box">
          <div className="glass" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {(['all', 'java-backend', 'web-frontend'] as const).map((r) => (
              <button key={r} type="button" className={`btn sm${roleFilter === r ? '' : ' secondary'}`} onClick={() => setRoleFilter(r)}>
                {r === 'all' ? '全部岗位' : r === 'java-backend' ? 'Java 后端' : 'Web 前端'}
              </button>
            ))}
            {(['all', 'reported', 'active'] as const).map((st) => (
              <button key={st} type="button" className={`util-btn${statusFilter === st ? ' active' : ''}`} onClick={() => setStatusFilter(st)}>
                {st === 'all' ? '全部状态' : st === 'reported' ? '已结算战报' : '进行中可恢复'}
              </button>
            ))}
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索场次名称或 sessionId..."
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
            <div className="glass">正在读取本机会话记录...</div>
          ) : filtered.length === 0 ? (
            <div className="glass">暂无匹配的本地面试档案。选择关卡开始第一场模拟面试后，记录会安全落入本机 SQLite。</div>
          ) : (
            filtered.map((s) => {
              const tag = rpgMeta.sessionTags[s.sessionId];
              return (
                <div key={s.sessionId} className="listline" style={{ cursor: 'default' }}>
                  <div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 }}>
                      <span className="rpg-pill">{s.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'}</span>
                      {tag && <span className="rpg-pill gold">{tag.title}</span>}
                      {tag?.hintsDisabled && <span className="rpg-pill warn">0 提示竞技规则</span>}
                      {auditMode && <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#90f2ff' }}>{s.sessionId} · rev={s.revision}</span>}
                    </div>
                    <strong>
                      {s.hasReport ? '已结算战报' : `进行中 (${s.phase})`} · 已提交 {s.submittedCount} 题（评分 {s.scoredCount} / 弃评 {s.unscoredCount}）
                    </strong>
                    <div style={{ fontSize: 12, color: '#bfe9fc' }}>
                      {new Date(s.startedAt).toLocaleString('zh-CN')} · 模式 {s.mode === 'live' ? '在线模型' : '离线确定性'}
                      {s.needsClarification ? ' · 待澄清追问' : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    {s.hasReport ? (
                      <button type="button" className="btn sm" onClick={() => onOpenReport(s.sessionId)}>
                        查看战报 ↗
                      </button>
                    ) : (
                      <button type="button" className="btn secondary sm" onClick={() => onResumeSession(s.sessionId)}>
                        恢复会话 ↗
                      </button>
                    )}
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
