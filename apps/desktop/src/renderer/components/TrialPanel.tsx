import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopBridge, HintStatusView, LocalSessionView, LocalSpeechTaskView } from '../../shared/bridge.ts';
import type { LocalEvent } from '../../../../../packages/contracts/src/local-runtime.ts';
import { startMicRecorder, type ActiveRecorder } from '../lib/audio-recorder.ts';

interface PendingOperation {
  kind: 'nextQuestion' | 'answer' | 'complete' | 'hint' | 'speechConfirm' | 'speechRetry';
  operationId: string;
  payload: unknown;
}

export function TrialPanel({
  active,
  bridge,
  sessionId,
  onToast,
  onCompleted,
  onGoRoles,
}: {
  active: boolean;
  bridge: DesktopBridge;
  sessionId: string | null;
  onToast: (msg: string) => void;
  onCompleted: (sessionId: string) => void;
  onGoRoles: () => void;
}) {
  const [session, setSession] = useState<LocalSessionView | null>(null);
  const [hintStatus, setHintStatus] = useState<HintStatusView | null>(null);
  const [hintText, setHintText] = useState('每道已发题最多 2 次有效提示（不扣金币），提示后将自动刷新 revision。');
  const [answerText, setAnswerText] = useState('');
  const [followUpText, setFollowUpText] = useState('');
  const [terminalLines, setTerminalLines] = useState<string[]>([
    '$ runtime.initialize --protocol=1 --profile=v4',
    '[READY] local-sqlite v4 formal storage & hints attached',
  ]);
  const [busy, setBusy] = useState(false);
  const [pendingOp, setPendingOp] = useState<PendingOperation | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  // Speech states
  const recorderRef = useRef<ActiveRecorder | null>(null);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [speechTask, setSpeechTask] = useState<LocalSpeechTaskView | null>(null);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [ttsJobId, setTtsJobId] = useState<string | null>(null);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);

  const appendLog = useCallback((line: string) => {
    setTerminalLines((prev) => [...prev.slice(-7), line]);
  }, []);

  const refreshSession = useCallback(
    async (targetId: string) => {
      const [sRes, hRes] = await Promise.all([bridge.getSession(targetId), bridge.getHintStatus(targetId)]);
      if (sRes.ok) {
        setSession(sRes.data);
      } else {
        onToast(`${sRes.code}: ${sRes.message}`);
      }
      if (hRes.ok) {
        setHintStatus(hRes.data);
      }
    },
    [bridge, onToast],
  );

  useEffect(() => {
    if (!active || !sessionId) return;
    void refreshSession(sessionId);
  }, [active, sessionId, refreshSession]);

  useEffect(() => {
    const off = bridge.onJobEvent((event: LocalEvent) => {
      appendLog(`[job:${event.jobId.slice(0, 8)}#${event.seq}] ${event.status}${event.stage ? ` (${event.stage})` : ''}`);
    });
    return off;
  }, [bridge, appendLog]);

  useEffect(() => {
    if (!session) return;
    const tick = () => setRemainingSec(Math.max(0, Math.floor((session.deadlineAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      recorderRef.current = null;
      if (ttsAudioUrlRef.current) {
        URL.revokeObjectURL(ttsAudioUrlRef.current);
        ttsAudioUrlRef.current = null;
      }
    };
  }, []);

  const executeJobMutation = async (
    op: PendingOperation,
    runner: () => Promise<{ ok: true; data: { jobId: string; sessionId: string } } | { ok: false; code: string; message: string }>,
    onDone?: () => Promise<void>,
  ) => {
    if (busy || !session) return;
    setBusy(true);
    setPendingOp(op);
    try {
      const res = await runner();
      if (!res.ok) {
        appendLog(`[ERR] ${op.kind} -> ${res.code}`);
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      const job = await bridge.waitForJob(res.data.jobId);
      if (!job.ok) {
        onToast(`${job.code}: ${job.message}（已保留原 operationId，可直接重试恢复）`);
        return;
      }
      if (job.data.status !== 'completed') {
        appendLog(`[JOB:${job.data.status}] ${job.data.errorCode ?? ''}`);
        onToast(`任务状态 ${job.data.status}${job.data.errorCode ? ` (${job.data.errorCode})` : ''}`);
        await refreshSession(session.sessionId);
        return;
      }
      setPendingOp(null);
      await onDone?.();
      await refreshSession(session.sessionId);
    } finally {
      setBusy(false);
    }
  };

  const handleNextQuestion = () => {
    if (!session) return;
    const opId = pendingOp?.kind === 'nextQuestion' ? pendingOp.operationId : `nq-${Date.now()}`;
    const payload = { operationId: opId, sessionId: session.sessionId, expectedRevision: session.revision };
    void executeJobMutation(
      { kind: 'nextQuestion', operationId: opId, payload },
      () => bridge.nextQuestion(payload),
      async () => {
        setAnswerText('');
        setFollowUpText('');
        setHintText('新题目已到达，本题拥有 2 次免费提示额度。');
        appendLog(`session.nextQuestion --rev=${session.revision} -> ok`);
      },
    );
  };

  const handleSubmitAnswer = () => {
    if (!session || !session.question) return;
    const isClarification = session.needsClarification && session.clarification;
    const finalText = isClarification
      ? `${session.clarification!.previousText}\n${followUpText.trim()}`.trim()
      : answerText.trim();

    if (isClarification && followUpText.trim().length === 0) {
      onToast('请在原文前缀末尾输入非空澄清补充，或直接点击“放弃/结束”。');
      return;
    }
    if (!finalText) {
      onToast('请先输入你的回答');
      return;
    }

    const opId = pendingOp?.kind === 'answer' ? pendingOp.operationId : `ans-${Date.now()}`;
    const payload = { operationId: opId, sessionId: session.sessionId, expectedRevision: session.revision, text: finalText };
    void executeJobMutation(
      { kind: 'answer', operationId: opId, payload },
      () => bridge.submitAnswer(payload),
      async () => {
        setAnswerText('');
        setFollowUpText('');
        appendLog(`session.answer --op=${opId} -> committed`);
      },
    );
  };

  const handleRequestHint = async () => {
    if (!session || !hintStatus?.available || busy) return;
    setBusy(true);
    try {
      const opId = pendingOp?.kind === 'hint' ? pendingOp.operationId : `hint-${Date.now()}`;
      setPendingOp({
        kind: 'hint',
        operationId: opId,
        payload: { operationId: opId, sessionId: session.sessionId, issueId: hintStatus.issueId, expectedRevision: session.revision },
      });
      const res = await bridge.requestHint({
        operationId: opId,
        sessionId: session.sessionId,
        issueId: hintStatus.issueId,
        expectedRevision: session.revision,
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setPendingOp(null);
      setHintText(`[第 ${res.data.level} 级提示 · 剩余 ${res.data.remaining} 次 · coaching-v1]\n${res.data.text}`);
      appendLog(`hint.request --level=${res.data.level} remaining=${res.data.remaining}`);
      // Critical rule: hint commit increments workflow revision, so refresh session before next submit.
      await refreshSession(session.sessionId);
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = () => {
    if (!session) return;
    const opId = pendingOp?.kind === 'complete' ? pendingOp.operationId : `done-${Date.now()}`;
    const payload = { operationId: opId, sessionId: session.sessionId, expectedRevision: session.revision };
    void executeJobMutation(
      { kind: 'complete', operationId: opId, payload },
      () => bridge.completeSession(payload),
      async () => {
        appendLog(`session.complete -> formal report persisted`);
        onCompleted(session.sessionId);
      },
    );
  };

  const handleToggleRecording = async () => {
    if (!session || !session.question) return;
    if (!recording) {
      try {
        setRecordElapsed(0);
        const rec = await startMicRecorder((sec) => setRecordElapsed(sec));
        recorderRef.current = rec;
        setRecording(true);
        appendLog('[MIC] recording mono PCM...');
      } catch (error) {
        onToast(error instanceof Error ? error.message : '无法开启麦克风采集。');
      }
      return;
    }

    setRecording(false);
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (!rec) return;
    setBusy(true);
    try {
      const encoded = await rec.stop();
      const upload = await bridge.uploadSpeechWav({
        operationId: `up-${Date.now()}`,
        sessionId: session.sessionId,
        expectedRevision: session.revision,
        wavBase64: encoded.wavBase64,
      });
      if (!upload.ok) {
        onToast(`${upload.code}: ${upload.message}`);
        return;
      }
      const asr = await bridge.startAsr({
        operationId: `asr-${Date.now()}`,
        audioId: upload.data.audioId,
        expectedRevision: session.revision,
      });
      if (!asr.ok) {
        onToast(`${asr.code}: ${asr.message}`);
        return;
      }
      await bridge.waitForJob(asr.data.jobId);
      const taskRes = await bridge.getSpeechTask(asr.data.jobId);
      if (!taskRes.ok) {
        onToast(`${taskRes.code}: ${taskRes.message}`);
        return;
      }
      setSpeechTask(taskRes.data);
      setTranscriptDraft(taskRes.data.transcript?.originalText ?? '');
      appendLog(`[ASR] status=${taskRes.data.status}`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : '语音编码或上传失败');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSpeech = async () => {
    if (!session || !speechTask || !transcriptDraft.trim()) return;
    const isClarification = session.needsClarification && session.clarification;
    const text = isClarification
      ? `${session.clarification!.previousText}\n${transcriptDraft.trim()}`.trim()
      : transcriptDraft.trim();

    setBusy(true);
    try {
      // speech.confirm goes straight to formal scoring; never send a duplicate session.answer!
      const res = await bridge.confirmSpeech({
        operationId: `sp-confirm-${Date.now()}`,
        jobId: speechTask.jobId,
        expectedVersion: speechTask.version,
        expectedRevision: session.revision,
        text,
      });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      const job = await bridge.waitForJob(res.data.jobId);
      if (job.ok && job.data.status === 'completed') {
        setSpeechTask(null);
        setTranscriptDraft('');
        appendLog('speech.confirm -> scored without duplicate session.answer');
      } else {
        onToast(job.ok ? `语音评分未完成 (${job.data.status})` : `${job.code}: ${job.message}`);
      }
      await refreshSession(session.sessionId);
    } finally {
      setBusy(false);
    }
  };

  const handlePlayTts = async () => {
    if (!session || !session.question || busy) return;
    setBusy(true);
    try {
      const start = await bridge.startTts({
        operationId: `tts-${Date.now()}`,
        sessionId: session.sessionId,
        expectedRevision: session.revision,
      });
      if (!start.ok) {
        onToast(`${start.code}: ${start.message}`);
        return;
      }
      await bridge.waitForJob(start.data.jobId);
      const audioRes = await bridge.readTtsAudio(start.data.jobId);
      if (!audioRes.ok) {
        onToast(`${audioRes.code}: ${audioRes.message}`);
        return;
      }
      const raw = atob(audioRes.data.wavBase64);
      const arr = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) arr[i] = raw.charCodeAt(i);
      const blob = new Blob([arr], { type: audioRes.data.mimeType });
      if (ttsAudioUrlRef.current) URL.revokeObjectURL(ttsAudioUrlRef.current);
      const nextUrl = URL.createObjectURL(blob);
      ttsAudioUrlRef.current = nextUrl;
      setTtsJobId(start.data.jobId);
      setTtsAudioUrl(nextUrl);
      appendLog(`[TTS] ready 24kHz WAV (${blob.size} bytes)`);
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseTts = async () => {
    if (ttsAudioUrlRef.current) {
      URL.revokeObjectURL(ttsAudioUrlRef.current);
      ttsAudioUrlRef.current = null;
    }
    setTtsAudioUrl(null);
    if (ttsJobId) {
      await bridge.releaseSpeechAudio({ jobId: ttsJobId });
      setTtsJobId(null);
    }
  };

  const formatDuration = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <section className={`panel${active ? ' active' : ''}`} id="trial">
      <div className="terminal-headline">
        <div className="term-prefix">
          <span className="led" />
          INTERVIEW_RUNTIME / LOCAL STDIO v4
          <span className={`status-chip${session?.mode === 'live' ? ' live' : ' warn'}`}>
            {session?.mode === 'live' ? `LIVE · 授权状态=${session.authorizationStatus}` : 'OFFLINE FIXTURE · 零真实模型消耗'}
          </span>
        </div>
        <h1>
          面试<span>试炼</span>
        </h1>
        <div className="term-sub">
          {session
            ? `${session.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'} · 会话 ${session.sessionId} · 阶段 ${session.phase} · revision=${session.revision}`
            : '请先创建或恢复一场本地面试会话'}
        </div>
      </div>

      {!session ? (
        <div className="detail">
          <div className="glass">
            <div className="micro">NO ACTIVE SESSION</div>
            <p className="tip">当前尚未加载面试会话。请前往「选择岗位」创建新场次，或在「历史档案」恢复未结束场次。</p>
            <button type="button" className="btn" onClick={onGoRoles}>
              选择岗位开始 ↗
            </button>
          </div>
        </div>
      ) : (
        <div className="terminal-scene">
          <div className="terminal-main">
            <div className="terminal-topline">
              <span>root@abyss:~/session/{session.sessionId.slice(0, 12)}</span>
              <span>
                已提交 <b>{session.submittedCount}</b> 题（得分 {session.scoredCount} / 弃评・待澄 {session.unscoredCount}） · 剩余{' '}
                <b>{formatDuration(remainingSec)}</b>
              </span>
            </div>

            <div className="terminal-code-stream" aria-live="polite">
              {terminalLines.map((line, i) => (
                <div key={i}>
                  <span style={{ color: '#517b8a', marginRight: 8 }}>{String(i + 1).padStart(3, '0')}</span>
                  {line}
                </div>
              ))}
            </div>

            <div className="terminal-question">
              <div className="terminal-label">
                <span>// INCOMING_QUESTION {session.question ? `(${session.question.id})` : ''}</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {session.question && (
                    <button type="button" className="util-btn" disabled={busy} onClick={() => void handlePlayTts()}>
                      🔊 播报题目 (24kHz)
                    </button>
                  )}
                  {!session.question && session.phase !== 'completed' && (
                    <button type="button" className="btn sm" disabled={busy} onClick={handleNextQuestion}>
                      提取下一题 ↗
                    </button>
                  )}
                </div>
              </div>
              <div className="question-text">
                {session.question ? session.question.text : '当前暂无待作答题目，请点击“提取下一题”或直接“结束收尾”。'}
              </div>
            </div>

            {session.needsClarification && session.clarification && (
              <div className="clarification-banner">
                <strong>需要澄清补充：</strong> {session.clarification.prompt}（将保留原回答前缀并用新 operationId 续接同题观测）
              </div>
            )}

            <div className="terminal-editor">
              <div className="editor-hud">
                <span>candidate_answer.txt · {session.needsClarification ? 'CLARIFICATION_APPEND' : 'ANSWER_INPUT'}</span>
                <span>UTF-8 / ≤10000 字符</span>
              </div>
              {session.needsClarification && session.clarification && (
                <div className="clarification-prefix">
                  <strong>已锁定原回答前缀：</strong> {session.clarification.previousText}
                </div>
              )}
              <div className="editor-content">
                <div className="number-rail">
                  01
                  <br />
                  02
                  <br />
                  03
                  <br />
                  04
                </div>
                {session.needsClarification ? (
                  <textarea
                    value={followUpText}
                    onChange={(e) => setFollowUpText(e.target.value)}
                    placeholder="// 请在上方原回答末尾补充细节、约束边界或示例..."
                  />
                ) : (
                  <textarea
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder="// 输入你的回答；也可输入「不会 / 不懂」触发诚实弃评（记 null，不记零分）"
                  />
                )}
              </div>
              <div className="editor-command">
                <span>
                  {pendingOp ? `⚠ 存在未确认操作 ${pendingOp.operationId}（重点击将幂等复用）` : '➜ local-v4 ready'}
                </span>
                <span>{(session.needsClarification ? followUpText : answerText).length} CHARS</span>
              </div>
            </div>

            <div className="voice-strip">
              <div className="voice-controls">
                <button
                  type="button"
                  className="util-btn"
                  disabled={!session.question || busy}
                  onClick={() => void handleToggleRecording()}
                >
                  {recording ? `⏹ 停止录音 (${recordElapsed}s / 120s)` : '🎙 语音作答 (16kHz PCM16 WAV)'}
                </button>
                {ttsAudioUrl && (
                  <>
                    <audio controls src={ttsAudioUrl} style={{ height: 28 }} />
                    <button type="button" className="util-btn" onClick={() => void handleReleaseTts()}>
                      释放播报缓冲
                    </button>
                  </>
                )}
              </div>
              {speechTask && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    style={{ flex: 1, minWidth: 200, padding: '6px 8px', background: '#031325', color: '#e6fbff', border: '1px solid #69fff055' }}
                    value={transcriptDraft}
                    onChange={(e) => setTranscriptDraft(e.target.value)}
                    placeholder="请核对或微调 ASR 转写文本"
                  />
                  <button type="button" className="btn sm" disabled={busy || !transcriptDraft.trim()} onClick={() => void handleConfirmSpeech()}>
                    确认语音提交评分（不重发文本）
                  </button>
                </div>
              )}
            </div>

            <div className="terminal-actions">
              {session.question ? (
                <button type="button" className="terminal-button execute" disabled={busy} onClick={handleSubmitAnswer}>
                  ↗ EXECUTE ANSWER <small>提交回答</small>
                </button>
              ) : (
                <button
                  type="button"
                  className="terminal-button execute"
                  disabled={busy || session.phase === 'completed'}
                  onClick={handleNextQuestion}
                >
                  ↗ NEXT QUESTION <small>提取下一题</small>
                </button>
              )}
              <button
                type="button"
                className="terminal-button"
                disabled={busy || !hintStatus?.available || hintStatus.remaining <= 0}
                onClick={() => void handleRequestHint()}
              >
                ✧ HINT.REQUEST{' '}
                <small>{hintStatus?.available ? `剩余 ${hintStatus.remaining} 次` : hintStatus?.reason ?? '不可用'}</small>
              </button>
              <button type="button" className="terminal-button stop" disabled={busy} onClick={handleComplete}>
                ⌁ SESSION.COMPLETE <small>生成正式战报</small>
              </button>
            </div>
          </div>

          <aside className="terminal-side">
            <div className="terminal-portrait">
              <img src="./assets/operator.webp" alt="ASTRA 本地面试向导" />
              <div className="portrait-name">ASTRA // LOCAL HOST v4</div>
            </div>

            <div className="terminal-side-label">OUTPUT / HINT.LOG (coaching-v1)</div>
            <div className="hinttext">{hintText}</div>

            {session.lastAnswer && (
              <>
                <div className="terminal-side-label">LAST ANSWER / 逐轮反馈</div>
                <div className="hinttext" style={{ borderColor: '#69fff0' }}>
                  <div>
                    状态: {session.lastAnswer.status}{' '}
                    {session.lastAnswer.status === 'scored' && session.lastAnswer.normalizedScore !== null
                      ? `(${Math.round(session.lastAnswer.normalizedScore * 100)}%)`
                      : '(null · 不计 0 分)'}
                  </div>
                  {session.lastAnswer.assistance && <div>标记: hint-assisted（已隔离独立证据）</div>}
                  {session.lastAnswer.withheldFeedbackCount > 0 && (
                    <div>暂缓反馈条目: {session.lastAnswer.withheldFeedbackCount}</div>
                  )}
                  {session.lastAnswer.strengths.length > 0 && (
                    <div>亮点: {session.lastAnswer.strengths.join('；')}</div>
                  )}
                  {session.lastAnswer.improvements.length > 0 && (
                    <div>改进: {session.lastAnswer.improvements.join('；')}</div>
                  )}
                </div>
              </>
            )}

            <div className="terminal-side-label">ACCESS & PRIVACY</div>
            <div style={{ fontSize: 11, color: '#9edaf0', lineHeight: 1.5 }}>
              • 正式写入由本地宿主事务提交，模型仅产候选。
              <br />• 断连或超时后点击原动作将复用 operationId，不重复扣费或生成。
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
