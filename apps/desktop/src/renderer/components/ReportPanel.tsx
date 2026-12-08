import { useCallback, useEffect, useState } from 'react';
import type { DesktopBridge, LocalSessionView, RpgMeta } from '../../shared/bridge.ts';
import type { LocalAnswerPage, LocalAnswerView, LocalReportView } from '../../../../../packages/contracts/src/local-presentation.ts';
import type { RoleId } from '../../../../../packages/contracts/src/tools.ts';
import {
  buildRedactedChallengeCard,
  buildReportMarkdown,
  computeReportRank,
} from '../lib/rpg-engine.ts';

function QuoteExcerpt({
  text,
  start,
  end,
  excerpt,
  truncated,
  auditMode,
}: {
  text?: string;
  start: number;
  end: number;
  excerpt: string;
  truncated: boolean;
  auditMode: boolean;
}) {
  return (
    <div className="quote-rule" style={{ margin: '8px 0' }}>
      {auditMode && (
        <div className="sub-meta" style={{ color: '#79e7ff', marginBottom: 4 }}>
          原文坐标 UTF-16 [{start}, {end}] · {truncated ? '已截断' : '完整引用'} · 语义核验: not_verified
        </div>
      )}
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
  rpgMeta,
  equippedTitleName,
  auditMode,
  onToast,
  onRestartRoles,
  onCreateTaskFromReport,
  onOpenLab,
}: {
  active: boolean;
  bridge: DesktopBridge;
  sessionId: string | null;
  rpgMeta: RpgMeta;
  equippedTitleName: string;
  auditMode: boolean;
  onToast: (msg: string) => void;
  onRestartRoles: () => void;
  onCreateTaskFromReport: (roleId?: RoleId) => void;
  onOpenLab: (roleId?: RoleId) => void;
}) {
  const [report, setReport] = useState<LocalReportView | null>(null);
  const [sessionMeta, setSessionMeta] = useState<LocalSessionView | null>(null);
  const [answersPage, setAnswersPage] = useState<LocalAnswerPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState<number | undefined>(undefined);
  const [recentSessions, setRecentSessions] = useState<LocalSessionView[]>([]);
  const [cardPreview, setCardPreview] = useState('');
  const [expandedAnswerId, setExpandedAnswerId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (targetSessionId: string, offset = 0, pinnedRev?: number) => {
      setLoading(true);
      const [repRes, ansRes, sesRes] = await Promise.all([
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
        bridge.getSession(targetSessionId),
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
      if (repRes.data) setRevision(repRes.data.revision);
      const nextItems = ansRes.ok ? ansRes.data.items : repRes.data?.answers ?? [];
      if (ansRes.ok) setAnswersPage(ansRes.data);
      if (sesRes.ok) setSessionMeta(sesRes.data);
      setExpandedAnswerId(nextItems[0]?.answerId ?? null);
      setCardPreview('');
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
          setSessionMeta(null);
        }
      }
    });
  }, [active, sessionId, bridge, loadPage]);

  const items: LocalAnswerView[] = answersPage?.items ?? report?.answers ?? [];
  const rankResult = report ? computeReportRank(report) : null;
  const inferredRoleId: RoleId = sessionMeta?.roleId ?? (report?.policyVersion.includes('web-frontend') ? 'web-frontend' : 'java-backend');

  const handleExportMarkdown = () => {
    if (!report) return;
    const md = buildReportMarkdown(report, items);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `abyss-report-${report.sessionId.slice(0, 12)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('已导出 Markdown 战报文件');
  };

  const handleCopyChallengeCard = async () => {
    if (!report) return;
    const card = buildRedactedChallengeCard(report, rpgMeta, inferredRoleId, equippedTitleName);
    const text = JSON.stringify(card, null, 2);
    setCardPreview(text);
    try {
      await navigator.clipboard?.writeText(text);
      onToast('已复制「脱敏挑战卡」，可到「08 竞技场」与好友对比。');
    } catch {
      onToast('已生成「脱敏挑战卡」，可在上方预览区复制。');
    }
  };

  return (
    <section className={`panel${active ? ' active' : ''}`} id="report">
      <div className="page-head">
        <div className="page-head-left">
          <span className="page-num">02</span>
          <h1>面试战报</h1>
          {report && report.warnings.length > 0 && (
            <span className="boundary-tag" title={report.warnings.join('；')}>
              诚实声明
            </span>
          )}
        </div>
        {report && (
          <div className="page-head-right">
            <button type="button" className="btn secondary sm" onClick={() => void handleCopyChallengeCard()}>
              复制挑战卡
            </button>
            <button type="button" className="btn secondary sm" onClick={handleExportMarkdown}>
              导出 MD
            </button>
            <button type="button" className="btn sm" onClick={() => onCreateTaskFromReport(inferredRoleId)}>
              去修炼 ↗
            </button>
          </div>
        )}
      </div>

      <div className="detail">
        <div className="scroll-box">
          {!report && !loading ? (
            <div className="quote-rule" style={{ maxWidth: 640 }}>
              <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 8 }}>暂无已结算战报</div>
              <p className="tip">完成一场面试后将生成逐题证据战报，也可开启右上角「DEMO 演示」一键预览完整战报。</p>
              {recentSessions.filter((s) => s.hasReport).length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  {recentSessions
                    .filter((s) => s.hasReport)
                    .map((s) => (
                      <button key={s.sessionId} type="button" className="btn sm" onClick={() => void loadPage(s.sessionId, 0)}>
                        打开 {s.sessionId.slice(0, 12)}
                      </button>
                    ))}
                </div>
              )}
              <button type="button" className="btn" style={{ marginTop: 12 }} onClick={onRestartRoles}>
                开始一场面试 ↗
              </button>
            </div>
          ) : report && rankResult ? (
            <>
              {auditMode && (
                <div className="audit-strip">
                  sessionId={report.sessionId} · policy={report.policyVersion} · mode={report.evidenceMode} · {report.aggregation}
                  {report.warnings.length > 0 ? ` ｜ 边界声明：${report.warnings.join('；')}` : ''}
                </div>
              )}

              <div className="metric-rail">
                <div className="metric-cell" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div className="rank-stamp">{rankResult.grade}</div>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: '#ffffff' }}>{rankResult.label}</div>
                    <div className="sub-meta">{rpgMeta.sessionTags[report.sessionId]?.title ?? '标准结算'}</div>
                  </div>
                </div>
                <div className="metric-cell">
                  <div className="metric-val">
                    {rankResult.avgIndependentScore !== null ? `${Math.round(rankResult.avgIndependentScore * 100)}%` : '--'}
                  </div>
                  <div className="metric-label">独立无辅助均分</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-val">
                    {report.coverage.scoredAnswers} / {report.coverage.totalAnswers}
                  </div>
                  <div className="metric-label">已评分题数</div>
                </div>
                <div className="metric-cell" title="不会或未把握题目记 null 弃评，不扣零分">
                  <div className="metric-val">{report.coverage.unscoredAnswers}</div>
                  <div className="metric-label">诚实弃评 (null)</div>
                </div>
                <div className="metric-cell" title="含提示作答已从独立能力分剥离">
                  <div className="metric-val">{rankResult.assistedCount}</div>
                  <div className="metric-label">提示隔离题数</div>
                </div>
              </div>

              {cardPreview && (
                <div className="quote-rule" style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong>脱敏挑战卡（不含原始回答正文）</strong>
                    <button type="button" className="util-btn" onClick={() => setCardPreview('')}>
                      收起
                    </button>
                  </div>
                  <pre style={{ margin: 0, fontSize: 12, color: '#aef9ff', overflowX: 'auto' }}>{cardPreview}</pre>
                </div>
              )}

              <div className="sec-title">
                <span>分维掌握度</span>
                <span className="sub-meta">按独立无辅助作答汇总</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '4px 36px', marginBottom: 24 }}>
                {report.skills.map((s) => (
                  <div key={s.skillId} className="skill-bar-row">
                    <span>{s.label}</span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((s.mastery ?? 0) * 100)}%` }} />
                    </div>
                    <span style={{ textAlign: 'right' }}>
                      {s.mastery === null ? '无独立分' : `${Math.round(s.mastery * 100)}%`} · 置信 {Math.round(s.confidence * 100)}%
                    </span>
                  </div>
                ))}
              </div>

              <div className="sec-title">
                <span>
                  逐题证据明细（第 {(answersPage?.offset ?? 0) + 1}–{(answersPage?.offset ?? 0) + items.length} / {answersPage?.total ?? items.length} 条）
                </span>
                {auditMode && <span className="sub-meta">revision={revision}</span>}
              </div>

              <div className="ruled-table">
                <div className="ruled-head" style={{ gridTemplateColumns: '56px 1fr 130px 110px 44px' }}>
                  <span>题号</span>
                  <span>考察题目</span>
                  <span>隔离标记</span>
                  <span style={{ textAlign: 'right' }}>评估结果</span>
                  <span />
                </div>
                {items.map((a, idx) => {
                  const isOpen = expandedAnswerId === a.answerId;
                  const scoreText =
                    a.status === 'scored'
                      ? a.normalizedScore !== null
                        ? `${Math.round(a.normalizedScore * 100)}%`
                        : 'null'
                      : a.status === 'abstained'
                        ? '弃评 null'
                        : '待澄清';
                  return (
                    <div key={a.answerId}>
                      <button
                        type="button"
                        className="ruled-row ruled-row-btn"
                        style={{ gridTemplateColumns: '56px 1fr 130px 110px 44px' }}
                        onClick={() => setExpandedAnswerId(isOpen ? null : a.answerId)}
                      >
                        <span style={{ color: '#84ebff', fontWeight: 800 }}>0{(answersPage?.offset ?? 0) + idx + 1}</span>
                        <span style={{ fontWeight: 700, color: '#ffffff' }}>{a.questionText}</span>
                        <span>{a.assistance ? <span className="rpg-pill gold">提示隔离</span> : <span className="sub-meta">独立作答</span>}</span>
                        <span style={{ textAlign: 'right', fontWeight: 800, color: a.status === 'abstained' ? '#ffd3de' : '#9efaff' }}>
                          {scoreText}
                        </span>
                        <span style={{ textAlign: 'right', color: '#8deeff' }}>{isOpen ? '▾' : '▸'}</span>
                      </button>

                      {isOpen && (
                        <div className="ruled-expand">
                          {auditMode && (
                            <div className="sub-meta" style={{ marginBottom: 8 }}>
                              量规 {a.rubricVersion} · scope={a.scope} · feedback={a.feedbackStatus}
                              {a.withheldFeedbackCount > 0 ? ` · withheld=${a.withheldFeedbackCount}` : ''}
                            </div>
                          )}
                          {a.criteria.length > 0 && (
                            <div style={{ marginBottom: 10 }}>
                              {a.criteria.map((c) => (
                                <div key={c.id} className="skill-bar-row">
                                  <span>{c.label}</span>
                                  <div className="bar-track">
                                    <div
                                      className="bar-fill"
                                      style={{ width: `${c.score !== null ? Math.round((c.score / c.maxScore) * 100) : 0}%` }}
                                    />
                                  </div>
                                  <span style={{ textAlign: 'right' }}>{c.score !== null ? `${c.score} / ${c.maxScore}` : 'null'}</span>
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
                              auditMode={auditMode}
                            />
                          ))}
                          {a.strengths.length > 0 && <div className="body-copy">亮点：{a.strengths.join('；')}</div>}
                          {a.improvements.length > 0 && (
                            <div className="body-copy" style={{ color: '#cbeeff', marginTop: 4 }}>
                              改进方向：{a.improvements.join('；')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '14px 0 22px', flexWrap: 'wrap' }}>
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
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
                  <button type="button" className="btn secondary sm" onClick={() => onOpenLab(inferredRoleId)}>
                    查看本场策略反思 →
                  </button>
                  <button type="button" className="btn" onClick={onRestartRoles}>
                    继续挑战新面试 ↗
                  </button>
                </div>
              </div>

              {report.studyPlan.length > 0 && (
                <div style={{ paddingTop: 14, borderTop: '1px solid rgba(105, 255, 240, 0.18)' }}>
                  <div className="sec-title">
                    <span>建议修炼计划</span>
                    <button type="button" className="btn sm" onClick={() => onCreateTaskFromReport(inferredRoleId)}>
                      创建针对性复测 ↗
                    </button>
                  </div>
                  {report.studyPlan.map((p) => (
                    <div key={p.skillId} style={{ padding: '8px 0', borderBottom: '1px solid rgba(105, 255, 240, 0.1)' }}>
                      <strong style={{ color: '#ffffff' }}>
                        {p.label} · 建议 {p.minutes} 分钟
                      </strong>
                      <div className="sub-meta" style={{ fontSize: 13, marginTop: 3 }}>
                        {p.actions.join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="body-copy">正在加载战报...</div>
          )}
        </div>
      </div>
    </section>
  );
}
