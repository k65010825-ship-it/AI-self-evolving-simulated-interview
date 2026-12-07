import { useCallback, useEffect, useState } from 'react';
import type { DesktopBridge, LocalSessionView } from '../../shared/bridge.ts';
import type { LocalAnswerPage, LocalAnswerView, LocalReportView } from '../../../../../packages/contracts/src/local-presentation.ts';

function QuoteExcerpt({
  text,
  start,
  end,
  excerpt,
  truncated,
}: {
  text?: string;
  start: number;
  end: number;
  excerpt: string;
  truncated: boolean;
}) {
  return (
    <div className="quote-box">
      <div style={{ fontSize: 11, color: '#79e7ff', marginBottom: 4 }}>
        原文坐标 UTF-16 [{start}, {end}] · {truncated ? '已截断' : '完整引用'} · 语义核验: not_verified
      </div>
      {text && end <= text.length ? (
        <div>
          <span>{text.slice(Math.max(0, start - 16), start)}</span>
          <mark>{text.slice(start, end)}</mark>
          <span>{text.slice(end, Math.min(text.length, end + 16))}</span>
        </div>
      ) : (
        <mark>{excerpt}</mark>
      )}
    </div>
  );
}

export function ReportPanel({
  active,
  bridge,
  sessionId,
  onToast,
  onRestartRoles,
  onCreateTaskFromReport,
}: {
  active: boolean;
  bridge: DesktopBridge;
  sessionId: string | null;
  onToast: (msg: string) => void;
  onRestartRoles: () => void;
  onCreateTaskFromReport: () => void;
}) {
  const [report, setReport] = useState<LocalReportView | null>(null);
  const [answersPage, setAnswersPage] = useState<LocalAnswerPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState<number | undefined>(undefined);
  const [recentSessions, setRecentSessions] = useState<LocalSessionView[]>([]);

  const loadPage = useCallback(
    async (targetSessionId: string, offset = 0, pinnedRev?: number) => {
      setLoading(true);
      const [repRes, ansRes] = await Promise.all([
        bridge.getReport(targetSessionId, {
          offset,
          limit: 5,
          ...(pinnedRev !== undefined ? { expectedRevision: pinnedRev } : {}),
        }),
        bridge.getAnswerPage(targetSessionId, {
          offset,
          limit: 5,
          ...(pinnedRev !== undefined ? { expectedRevision: pinnedRev } : {}),
        }),
      ]);
      setLoading(false);

      if (!repRes.ok) {
        if (repRes.code === 'VERSION_CONFLICT' && pinnedRev !== undefined) {
          onToast('报告版本已更新，已重新读取最新首页。');
          await loadPage(targetSessionId, 0, undefined);
          return;
        }
        onToast(`${repRes.code}: ${repRes.message}`);
        return;
      }
      setReport(repRes.data);
      if (repRes.data) {
        setRevision(repRes.data.revision);
      }
      if (ansRes.ok) {
        setAnswersPage(ansRes.data);
      }
    },
    [bridge, onToast],
  );

  useEffect(() => {
    if (!active) return;
    if (sessionId) {
      void loadPage(sessionId, 0, undefined);
      return;
    }
    void bridge.listSessions({ limit: 10 }).then((res) => {
      if (res.ok) {
        setRecentSessions(res.data);
        const withReport = res.data.find((item) => item.hasReport);
        if (withReport) {
          void loadPage(withReport.sessionId, 0, undefined);
        } else {
          setReport(null);
          setAnswersPage(null);
        }
      }
    });
  }, [active, sessionId, bridge, loadPage]);

  const items: LocalAnswerView[] = answersPage?.items ?? report?.answers ?? [];

  return (
    <section className={`panel${active ? ' active' : ''}`} id="report">
      <div className="page-head">
        <div className="over">BATTLE RESULT / EVIDENCE REVIEW</div>
        <h1>面试战报</h1>
        <div className="sub">
          {report
            ? `会话 ${report.sessionId} · 策略 ${report.policyVersion} · 模式 ${report.evidenceMode} · 聚合方式 ${report.aggregation}`
            : '逐题证据与分维评估（区分 0 分与 null 弃评）'}
        </div>
      </div>

      <div className="detail">
        <div className="scroll-box">
          {!report && !loading ? (
            <div className="glass">
              <div className="micro">NO COMPLETED REPORT SELECTED</div>
              <p className="tip">暂无可展示的已完成战报。请先完成一场面试，或从历史档案中选择 `hasReport = true` 的场次。</p>
              {recentSessions.filter((s) => s.hasReport).length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  {recentSessions
                    .filter((s) => s.hasReport)
                    .map((s) => (
                      <button key={s.sessionId} type="button" className="btn sm" onClick={() => void loadPage(s.sessionId, 0)}>
                        打开 {s.sessionId}
                      </button>
                    ))}
                </div>
              )}
              <div style={{ marginTop: 12 }}>
                <button type="button" className="btn" onClick={onRestartRoles}>
                  开始一场面试 ↗
                </button>
              </div>
            </div>
          ) : report ? (
            <>
              <div className="stat-row">
                <div className="stat">
                  <strong>{report.coverage.scoredAnswers}</strong>
                  <p>已评分题数（总题数 {report.coverage.totalAnswers}）</p>
                </div>
                <div className="stat">
                  <strong>{report.coverage.unscoredAnswers}</strong>
                  <p>未评分 / 弃评题数（记 null 非 0 分）</p>
                </div>
                <div className="stat">
                  <strong style={{ fontSize: 22 }}>{report.evidenceMode}</strong>
                  <p>证据来源模式 · 不跨量规合成总分</p>
                </div>
              </div>

              {report.warnings.length > 0 && (
                <div className="glass">
                  <div className="micro">WARNINGS / 诚信与发布声明</div>
                  {report.warnings.map((w, idx) => (
                    <div key={idx} className="tip" style={{ margin: '2px 0' }}>
                      • {w}
                    </div>
                  ))}
                </div>
              )}

              <div className="glass">
                <div className="micro">SKILL COVERAGE / 技能掌握度</div>
                {report.skills.map((s) => (
                  <div key={s.skillId} className="skill-bar-row">
                    <span>{s.label}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((s.mastery ?? 0) * 100)}%` }} />
                    </div>
                    <span>
                      {s.mastery === null ? '无独立分 (null)' : `${Math.round(s.mastery * 100)}%`} · 置信 {Math.round(s.confidence * 100)}%
                    </span>
                  </div>
                ))}
              </div>

              <div className="micro" style={{ margin: '12px 0 8px' }}>
                ANSWER PAGE / 第 {(answersPage?.offset ?? 0) + 1}–{(answersPage?.offset ?? 0) + items.length} 条（共 {answersPage?.total ?? items.length} 条，revision={revision}）
              </div>

              {items.map((a, idx) => (
                <div key={a.answerId} className="report-line">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <strong>
                      0{(answersPage?.offset ?? 0) + idx + 1} / {a.questionText}
                    </strong>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <span className="status-chip">
                        {a.status === 'scored'
                          ? `得分 ${a.normalizedScore !== null ? Math.round(a.normalizedScore * 100) + '%' : 'null'}`
                          : a.status === 'abstained'
                            ? `已弃评 (null / ${a.reason ?? ''})`
                            : '待澄清 (null)'}
                      </span>
                      {a.assistance && (
                        <span className="status-chip warn">
                          hint-assisted（{a.assistance.receiptIds.length} 次提示 · 排除独立能力统计）
                        </span>
                      )}
                      {a.withheldFeedbackCount > 0 && (
                        <span className="status-chip warn">暂缓反馈 {a.withheldFeedbackCount} 条</span>
                      )}
                    </div>
                  </div>
                  <div className="tip" style={{ fontSize: 12 }}>
                    量规版本: {a.rubricVersion} · 作用域: {a.scope} · 反馈状态: {a.feedbackStatus}
                  </div>
                  {a.criteria.length > 0 && (
                    <div style={{ margin: '8px 0' }}>
                      {a.criteria.map((c) => (
                        <div key={c.id} className="skill-bar-row">
                          <span>{c.label}</span>
                          <div className="bar-track">
                            <div
                              className="bar-fill"
                              style={{ width: `${c.score !== null ? Math.round((c.score / c.maxScore) * 100) : 0}%` }}
                            />
                          </div>
                          <span>
                            {c.score !== null ? `${c.score} / ${c.maxScore}` : 'null'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {a.evidence.map((ev) => (
                    <QuoteExcerpt
                      key={ev.id}
                      start={ev.start}
                      end={ev.end}
                      excerpt={ev.excerpt}
                      truncated={ev.truncated}
                    />
                  ))}
                  {a.evidenceOmitted > 0 && (
                    <div className="tip" style={{ fontSize: 11 }}>
                      另有 {a.evidenceOmitted} 条引用片段按显示上限省略。
                    </div>
                  )}
                  {a.strengths.length > 0 && <div className="tip">亮点：{a.strengths.join('；')}</div>}
                  {a.improvements.length > 0 && <div className="tip">改进方向：{a.improvements.join('；')}</div>}
                </div>
              ))}

              <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '10px 0 16px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn secondary sm"
                  disabled={!answersPage || answersPage.offset <= 0 || loading}
                  onClick={() => void loadPage(report.sessionId, Math.max(0, (answersPage?.offset ?? 0) - 5), revision)}
                >
                  ← 上一页
                </button>
                <button
                  type="button"
                  className="btn secondary sm"
                  disabled={!answersPage || answersPage.nextOffset === null || loading}
                  onClick={() => {
                    if (answersPage?.nextOffset !== null && answersPage?.nextOffset !== undefined) {
                      void loadPage(report.sessionId, answersPage.nextOffset, revision);
                    }
                  }}
                >
                  下一页 →
                </button>
              </div>

              {report.studyPlan.length > 0 && (
                <div className="glass">
                  <div className="micro">STUDY PLAN / 建议修炼计划</div>
                  {report.studyPlan.map((p) => (
                    <div key={p.skillId} style={{ marginBottom: 8 }}>
                      <strong>
                        {p.label}（建议 {p.minutes} 分钟）
                      </strong>
                      <div className="tip">{p.actions.join(' · ')}</div>
                    </div>
                  ))}
                  <button type="button" className="btn sm" onClick={onCreateTaskFromReport}>
                    前往修炼任务创建针对性复测 ↗
                  </button>
                </div>
              )}

              <button type="button" className="btn" onClick={onRestartRoles}>
                继续挑战新面试 ↗
              </button>
            </>
          ) : (
            <div className="glass">正在加载战报...</div>
          )}
        </div>
      </div>
    </section>
  );
}
