import { useEffect, useState } from 'react';
import type { DesktopBridge, LocalSessionView } from '../../shared/bridge.ts';

export function HistoryPanel({
  active,
  bridge,
  onToast,
  onOpenReport,
  onResumeSession,
}: {
  active: boolean;
  bridge: DesktopBridge;
  onToast: (msg: string) => void;
  onOpenReport: (sessionId: string) => void;
  onResumeSession: (sessionId: string) => void;
}) {
  const [sessions, setSessions] = useState<LocalSessionView[]>([]);
  const [loading, setLoading] = useState(false);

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

  return (
    <section className={`panel${active ? ' active' : ''}`} id="history">
      <div className="page-head">
        <div className="over">SAVE DATA / LOCAL SQLITE PROFILE v4</div>
        <h1>历史档案</h1>
        <div className="sub">基于本机 SQLite 正式会话快照（按 `hasReport` 区分已收尾战报与可恢复进行中会话）</div>
      </div>
      <div className="detail">
        <div className="scroll-box">
          {loading ? (
            <div className="glass">正在读取本机会话记录...</div>
          ) : sessions.length === 0 ? (
            <div className="glass">暂无本地面试档案。选择岗位开始第一场模拟面试后，记录会保存在本机 SQLite 中。</div>
          ) : (
            sessions.map((s) => (
              <div key={s.sessionId} className="listline" style={{ cursor: 'default' }}>
                <div>
                  <div style={{ fontFamily: 'monospace', fontSize: 12, color: '#90f2ff' }}>
                    {s.sessionId} · {s.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'} · 模式 {s.mode}
                  </div>
                  <strong>
                    阶段 {s.phase} · 已提交 {s.submittedCount} 题（评分 {s.scoredCount} / 未评分 {s.unscoredCount}）
                  </strong>
                  <div style={{ fontSize: 12, color: '#bfe9fc' }}>
                    {new Date(s.startedAt).toLocaleString('zh-CN')} · revision={s.revision}
                    {s.needsClarification ? ' · 待澄清' : ''}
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
            ))
          )}
        </div>
      </div>
    </section>
  );
}
