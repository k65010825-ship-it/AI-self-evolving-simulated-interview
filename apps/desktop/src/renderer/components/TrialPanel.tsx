import { useCallback, useEffect, useRef, useState } from 'react';
import type { CredentialMeta, DesktopBridge, HintStatusView, LocalSessionView, LocalSpeechTaskView, RpgMeta } from '../../shared/bridge.ts';
import type { LocalEvent } from '../../../../../packages/contracts/src/local-runtime.ts';
import type { LocalSpeechCapability } from '../../../../../packages/contracts/src/local-speech.ts';
import { HERO_NEON_IMG, OPERATOR_IMG } from '../lib/assets.ts';
import { startMicRecorder, type ActiveRecorder } from '../lib/audio-recorder.ts';
import { analyzeAnswerDraft, judgeTurn, type TurnJudgment } from '../lib/rpg-engine.ts';
import { sfx } from '../lib/sfx.ts';

interface PendingOperation {
  kind: 'nextQuestion' | 'answer' | 'complete' | 'hint' | 'speechConfirm' | 'speechRetry';
  operationId: string;
  payload: unknown;
}

interface ParsedLiveBudget {
  callsConsumed: number;
  maxCalls: number;
  usedTokens: number;
  maxTotalTokens: number;
  usedCostYuan: number;
  maxCostYuan: number;
  hasActiveGrant: boolean;
  version: number;
}

function parseLiveBudgetSnapshot(raw: unknown): ParsedLiveBudget | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const budget = obj.budget as Record<string, unknown> | undefined;
  const totals = obj.totals as Record<string, unknown> | undefined;
  if (!budget || !totals) return null;
  const limits = (budget.limits ?? {}) as Record<string, unknown>;
  const callsConsumed = Number(totals.callsConsumed ?? 0);
  const maxCalls = Number(limits.maxCalls ?? 24);
  const usedTokens = Number(totals.usedTokens ?? 0) + Number(totals.heldTokens ?? 0);
  const maxTotalTokens = Number(limits.maxTotalTokens ?? 120000);
  const usedCostMicros = Number(totals.usedCostMicros ?? 0) + Number(totals.heldCostMicros ?? 0);
  const maxCostMicros = Number(limits.maxCostMicros ?? 5_000_000);
  const version = Number(obj.version ?? 0);
  return {
    callsConsumed,
    maxCalls,
    usedTokens,
    maxTotalTokens,
    usedCostYuan: usedCostMicros / 1_000_000,
    maxCostYuan: maxCostMicros / 1_000_000,
    hasActiveGrant: Boolean(obj.grant),
    version: Number.isFinite(version) ? version : 0,
  };
}

export function TrialPanel({
  active,
  bridge,
  sessionId,
  rpgMeta,
  auditMode,
  onToast,
  onCompleted,
  onGoRoles,
  onOpenVault,
}: {
  active: boolean;
  bridge: DesktopBridge;
  sessionId: string | null;
  rpgMeta: RpgMeta;
  auditMode: boolean;
  onToast: (msg: string) => void;
  onCompleted: (sessionId: string) => void;
  onGoRoles: () => void;
  onOpenVault: () => void;
}) {
  const [session, setSession] = useState<LocalSessionView | null>(null);
  const [hintStatus, setHintStatus] = useState<HintStatusView | null>(null);
  const [liveBudget, setLiveBudget] = useState<ParsedLiveBudget | null>(null);
  const [hintText, setHintText] = useState('每题默认含 2 次免费提示，不扣试炼币。');
  const [answerText, setAnswerText] = useState('');
  const [followUpText, setFollowUpText] = useState('');
  const [terminalLines, setTerminalLines] = useState<string[]>([
    '$ runtime.initialize --protocol=1 --profile=v4',
    '[READY] local-sqlite v4 formal storage & hints attached',
  ]);
  const [busy, setBusy] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [pendingOp, setPendingOp] = useState<PendingOperation | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  const [combo, setCombo] = useState(0);
  const [judgment, setJudgment] = useState<TurnJudgment | null>(null);
  const [typedQuestion, setTypedQuestion] = useState('');
  const [micLevel, setMicLevel] = useState(0);

  // Speech & on-demand auth states
  const recorderRef = useRef<ActiveRecorder | null>(null);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const lastSeenAnswerIdRef = useRef<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [speechTask, setSpeechTask] = useState<LocalSpeechTaskView | null>(null);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [ttsJobId, setTtsJobId] = useState<string | null>(null);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [speechAuthOpen, setSpeechAuthOpen] = useState(false);
  const [speechCap, setSpeechCap] = useState<LocalSpeechCapability>('asr');
  const [speechCreds, setSpeechCreds] = useState<CredentialMeta[]>([]);
  const [speechCredRef, setSpeechCredRef] = useState('');

  const appendLog = useCallback((line: string) => {
    setTerminalLines((prev) => [...prev.slice(-7), line]);
  }, []);

  const refreshSession = useCallback(
    async (targetId: string) => {
      const [sRes, hRes] = await Promise.all([bridge.getSession(targetId), bridge.getHintStatus(targetId)]);
      if (sRes.ok) {
        setSession(sRes.data);
        if (sRes.data.mode === 'live') {
          const bRes = await bridge.getLiveBudget(targetId);
          if (bRes.ok) setLiveBudget(parseLiveBudgetSnapshot(bRes.data));
        } else {
          setLiveBudget(null);
        }
        const la = sRes.data.lastAnswer;
        const marker = la ? `${la.answerId}:${la.status}:${la.normalizedScore ?? 'null'}:${sRes.data.needsClarification}` : null;
        if (la && marker && marker !== lastSeenAnswerIdRef.current) {
          lastSeenAnswerIdRef.current = marker;
          const judged = judgeTurn(la, combo, { needsClarification: sRes.data.needsClarification });
          if (judged) {
            setJudgment(judged);
            setCombo(judged.nextCombo);
            if (judged.verdict === 'CRITICAL') sfx.hit('critical');
            else if (judged.verdict === 'WEAKNESS_HIT') sfx.hit('weakness');
            else if (judged.verdict === 'ASSISTED') sfx.hit('assisted');
            else if (judged.verdict === 'GUARD') sfx.hit('guard');
            else if (judged.verdict === 'BREACH') sfx.hit('breach');
            else sfx.hit('graze');
          }
        }
      } else {
        onToast(`${sRes.code}: ${sRes.message}`);
      }
      if (hRes.ok) {
        setHintStatus(hRes.data);
      }
    },
    [bridge, combo, onToast],
  );

  useEffect(() => {
    if (!active || !sessionId) return;
    lastSeenAnswerIdRef.current = null;
    setJudgment(null);
    setCombo(0);
    setSpeechAuthOpen(false);
    void refreshSession(sessionId);
  }, [active, sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!speechAuthOpen) return;
    void bridge.listCredentials().then((res) => {
      if (!res.ok) return;
      setSpeechCreds(res.data);
      const match = res.data.find((c) => c.capability === speechCap);
      if (match) setSpeechCredRef(match.ref);
      else setSpeechCredRef('');
    });
  }, [speechAuthOpen, speechCap, bridge]);

  useEffect(() => {
    const fullText = session?.question?.text ?? '';
    if (!fullText) {
      setTypedQuestion('');
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTypedQuestion(fullText);
      return;
    }
    let idx = 0;
    setTypedQuestion('');
    const step = Math.max(2, Math.ceil(fullText.length / 36));
    const timer = window.setInterval(() => {
      idx = Math.min(fullText.length, idx + step);
      setTypedQuestion(fullText.slice(0, idx));
      if (idx >= fullText.length) window.clearInterval(timer);
    }, 20);
    return () => window.clearInterval(timer);
  }, [session?.question?.id, session?.question?.text]);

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
      sfx.setSuppressed(false);
      recorderRef.current?.cancel();
      recorderRef.current = null;
      if (ttsAudioUrlRef.current) {
        URL.revokeObjectURL(ttsAudioUrlRef.current);
        ttsAudioUrlRef.current = null;
      }
    };
  }, []);

  const sessionTag = session ? rpgMeta.sessionTags[session.sessionId] : undefined;
  const hintsDisabledByArena = Boolean(sessionTag?.hintsDisabled);
  const isBossMode = Boolean(sessionTag?.chapterId?.endsWith(':ch4') || sessionTag?.title.includes('压力'));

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
        sfx.error();
        appendLog(`[ERR] ${op.kind} -> ${res.code}`);
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setActiveJobId(res.data.jobId);
      const job = await bridge.waitForJob(res.data.jobId);
      if (!job.ok) {
        sfx.error();
        onToast(`${job.code}: ${job.message}（已保留原流水号，可直接重试恢复）`);
        return;
      }
      if (job.data.status !== 'completed') {
        sfx.error();
        appendLog(`[JOB:${job.data.status}] ${job.data.errorCode ?? ''}`);
        onToast(`任务状态 ${job.data.status}${job.data.errorCode ? ` (${job.data.errorCode})` : ''}`);
        await refreshSession(session.sessionId);
        return;
      }
      setPendingOp(null);
      await onDone?.();
      await refreshSession(session.sessionId);
    } finally {
      setActiveJobId(null);
      setBusy(false);
    }
  };

  const handleCancelActiveJob = async () => {
    if (!activeJobId) return;
    const res = await bridge.cancelJob(activeJobId);
    if (!res.ok) {
      onToast(`${res.code}: ${res.message}`);
      return;
    }
    sfx.tick();
    onToast(`已请求取消当前任务 (${res.data.status})`);
  };

  const handleRevokeLive = async () => {
    if (!session || !liveBudget || busy) return;
    setBusy(true);
    try {
      const res = await bridge.revokeLive({ sessionId: session.sessionId, expectedVersion: liveBudget.version });
      if (!res.ok) {
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.tick();
      onToast('已立即撤销本场 Live 在线模型授权，凭证不再下发。');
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
        setHintText(
          hintsDisabledByArena
            ? '当前为禁提示标准竞技局，本场禁用提示以保持同基准对比。'
            : '新题目已到达，本题拥有 2 次免费提示额度，不扣试炼币。',
        );
        sfx.typePulse();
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
      onToast('请输入非空澄清补充，或直接点击“结算战报”。');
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
    if (hintsDisabledByArena) {
      onToast('标准竞技规则下已禁用提示，如需辅导请切回主线或自由演练。');
      return;
    }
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
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.hint();
      setPendingOp(null);
      setHintText(`第 ${res.data.level} 级免费提示 · 剩 ${res.data.remaining} 次\n${res.data.text}`);
      appendLog(`hint.request --level=${res.data.level} remaining=${res.data.remaining}`);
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
        sfx.victory();
        appendLog('session.complete -> formal report persisted');
        onCompleted(session.sessionId);
      },
    );
  };

  const handleToggleRecording = async () => {
    if (!session || !session.question) return;
    if (!recording) {
      try {
        sfx.setSuppressed(true);
        setRecordElapsed(0);
        setMicLevel(0.1);
        const rec = await startMicRecorder(
          (sec) => setRecordElapsed(sec),
          (lvl) => setMicLevel(lvl),
        );
        recorderRef.current = rec;
        setRecording(true);
        appendLog('[MIC] recording mono 16kHz PCM...');
      } catch (error) {
        sfx.setSuppressed(false);
        onToast(error instanceof Error ? error.message : '无法开启麦克风采集。');
      }
      return;
    }

    setRecording(false);
    setMicLevel(0);
    sfx.setSuppressed(false);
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
      setActiveJobId(asr.data.jobId);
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
      setActiveJobId(null);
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
      setActiveJobId(res.data.jobId);
      const job = await bridge.waitForJob(res.data.jobId);
      if (job.ok && job.data.status === 'completed') {
        setSpeechTask(null);
        setTranscriptDraft('');
        appendLog('speech.confirm -> scored without duplicate session.answer');
      } else {
        const latestTask = await bridge.getSpeechTask(speechTask.jobId);
        if (latestTask.ok) setSpeechTask(latestTask.data);
        onToast(job.ok ? `语音评分未完成 (${job.data.status})，可点击重试` : `${job.code}: ${job.message}`);
      }
      await refreshSession(session.sessionId);
    } finally {
      setActiveJobId(null);
      setBusy(false);
    }
  };

  const handleRetrySpeechAnswer = async () => {
    if (!session || !speechTask || busy) return;
    setBusy(true);
    try {
      const opId = pendingOp?.kind === 'speechRetry' ? pendingOp.operationId : `sp-retry-${Date.now()}`;
      setPendingOp({ kind: 'speechRetry', operationId: opId, payload: { jobId: speechTask.jobId } });
      const res = await bridge.retrySpeechAnswer({
        operationId: opId,
        jobId: speechTask.jobId,
        expectedRevision: session.revision,
      });
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      setActiveJobId(res.data.jobId);
      const job = await bridge.waitForJob(res.data.jobId);
      if (job.ok && job.data.status === 'completed') {
        setPendingOp(null);
        setSpeechTask(null);
        setTranscriptDraft('');
        onToast('语音答案重试评分已完成！');
      } else {
        onToast(job.ok ? `重试后任务状态 ${job.data.status}` : `${job.code}: ${job.message}`);
      }
      await refreshSession(session.sessionId);
    } finally {
      setActiveJobId(null);
      setBusy(false);
    }
  };

  const handleAuthorizeSpeech = async () => {
    if (!session || busy) return;
    if (!speechCredRef) {
      onToast(`请先在系统凭证库保存至少一条 ${speechCap.toUpperCase()} 凭证。`);
      onOpenVault();
      return;
    }
    setBusy(true);
    try {
      const bRes = await bridge.getSpeechBudget(session.sessionId);
      let expectedVersion = 0;
      if (bRes.ok && bRes.data && typeof bRes.data === 'object') {
        const bObj = bRes.data as Record<string, unknown>;
        if (typeof bObj.version === 'number') expectedVersion = bObj.version;
      }
      const res = await bridge.authorizeSpeech({
        sessionId: session.sessionId,
        capability: speechCap,
        grantId: `sp-grant-${Date.now()}`,
        credentialRef: speechCredRef,
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
        expectedVersion,
      });
      if (!res.ok) {
        sfx.error();
        onToast(`${res.code}: ${res.message}`);
        return;
      }
      sfx.confirm();
      onToast(`已授权本场 ${speechCap.toUpperCase()} 语音能力（2 小时有限期）`);
      setSpeechAuthOpen(false);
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
      setActiveJobId(start.data.jobId);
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
      setActiveJobId(null);
      setBusy(false);
    }
  };

  const handleReleaseTts = async () => {
    sfx.setSuppressed(false);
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

  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      if (session?.question && !busy) {
        handleSubmitAnswer();
      }
    }
  };

  const formatDuration = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const totalTarget = sessionTag?.targetQuestions ?? 8;
  const completedRounds = session?.submittedCount ?? 0;
  const bossShieldPct = Math.max(0, Math.round(((totalTarget - Math.min(totalTarget, completedRounds)) / totalTarget) * 100));
  const currentDraft = session?.needsClarification ? followUpText : answerText;
  const draftSignals = analyzeAnswerDraft(currentDraft);
  const matchingSpeechCreds = speechCreds.filter((c) => c.capability === speechCap);
  const speechNeedsRetry = Boolean(
    speechTask && (speechTask.status === 'failed' || speechTask.status === 'interrupted' || speechTask.errorCode),
  );

  return (
    <section className={`panel${active ? ' active' : ''}`} id="trial">
      <div className="terminal-headline">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
          <h1>
            面试<span>试炼</span>
          </h1>
          <div className="term-prefix">
            <span className="led" />
            <span>{sessionTag?.title ?? '实战对决'}</span>
            {hintsDisabledByArena && <span className="rpg-pill warn">禁提示竞技</span>}
          </div>
        </div>
        <div className="term-sub">
          {session
            ? auditMode
              ? `${session.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'} · ${session.sessionId} · phase=${session.phase} · rev=${session.revision} · ${session.mode}`
              : `${session.roleId === 'java-backend' ? 'Java 后端' : 'Web 前端'} · 答满 1 题可随时结算战报 · ${session.mode === 'live' ? '在线模型' : '离线确定性'}`
            : '请先选择岗位与关卡'}
        </div>
      </div>

      {!session ? (
        <div className="detail">
          <div className="quote-rule" style={{ maxWidth: 520, marginTop: 20 }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 8 }}>当前未加载面试场次</div>
            <p className="tip">前往「01 开始面试」选择主线章节，或在「03 历史档案」恢复未结束场次。</p>
            <button type="button" className="btn" style={{ marginTop: 8 }} onClick={onGoRoles}>
              前往选择关卡 ↗
            </button>
          </div>
        </div>
      ) : (
        <div className="terminal-scene">
          <div className="terminal-main">
            {session.mode === 'live' && liveBudget && (
              <div className="live-budget-strip">
                <span>
                  LIVE 预算：{liveBudget.callsConsumed}/{liveBudget.maxCalls} 次 · {liveBudget.usedTokens}/{liveBudget.maxTotalTokens} tokens · ¥
                  {liveBudget.usedCostYuan.toFixed(4)} / ¥{liveBudget.maxCostYuan.toFixed(2)}
                  {!liveBudget.hasActiveGrant ? '（授权已撤销）' : ''}
                </span>
                {liveBudget.hasActiveGrant && (
                  <button type="button" className="util-btn" disabled={busy} onClick={() => void handleRevokeLive()}>
                    撤销 Live 授权
                  </button>
                )}
              </div>
            )}

            <div className="boss-hud-bar">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: '#9cf6ff' }}>
                <span>
                  BOSS 护盾 {bossShieldPct}% · 第 {Math.min(totalTarget, completedRounds + (session.question ? 1 : 0))}/{totalTarget} 轮
                </span>
                <span>
                  {combo >= 2 ? `🔥 COMBO x${combo}` : `得分 ${session.scoredCount} · 弃评 ${session.unscoredCount}`} · 剩余{' '}
                  <b>{formatDuration(remainingSec)}</b>
                </span>
              </div>
              <div className="boss-nodes">
                {Array.from({ length: totalTarget }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`boss-node${idx < completedRounds ? ' done' : idx === completedRounds && session.question ? ' active' : ''}`}
                  />
                ))}
              </div>
              {pendingOp && auditMode && <span className="rpg-pill warn">op={pendingOp.operationId}</span>}
            </div>

            {judgment && (
              <div className={`verdict-stamp ${judgment.accent}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <strong style={{ fontSize: 15, color: '#fff' }}>{judgment.label}</strong>
                  <span style={{ fontSize: 13, color: '#baf9ff' }}>{judgment.sublabel}</span>
                </div>
              </div>
            )}

            {auditMode && (
              <div className="terminal-code-stream" aria-live="polite">
                {terminalLines.map((line, i) => (
                  <div key={i}>
                    <span style={{ color: '#517b8a', marginRight: 8 }}>{String(i + 1).padStart(3, '0')}</span>
                    {line}
                  </div>
                ))}
              </div>
            )}

            <div className="terminal-question">
              <div className="terminal-label">
                <span>当前考题 {auditMode && session.question ? `· ${session.question.id}` : ''}</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {session.question && typedQuestion.length < session.question.text.length && (
                    <button
                      type="button"
                      className="util-btn"
                      onClick={() => setTypedQuestion(session.question?.text ?? '')}
                    >
                      展开全题
                    </button>
                  )}
                  {session.question && (
                    <button type="button" className="util-btn" disabled={busy} onClick={() => void handlePlayTts()}>
                      🔊 播报题目
                    </button>
                  )}
                  {!session.question && session.phase !== 'completed' && (
                    <button type="button" className="btn sm" disabled={busy} onClick={handleNextQuestion}>
                      提取下一题 ↗
                    </button>
                  )}
                </div>
              </div>
              <div
                className="question-text"
                onClick={() => {
                  if (session.question && typedQuestion.length < session.question.text.length) {
                    setTypedQuestion(session.question.text);
                  }
                }}
              >
                {session.question
                  ? typedQuestion || session.question.text
                  : '当前暂无待作答题目，点击下方「提取下一题」或「结算战报」。'}
              </div>
            </div>

            {session.needsClarification && session.clarification && (
              <div className="clarification-banner">
                <strong>需要澄清补充：</strong> {session.clarification.prompt}
              </div>
            )}

            <div className="terminal-editor">
              <div className="editor-hud">
                <span>{session.needsClarification ? '澄清补充区' : '候选人作答区'}</span>
                <span>Ctrl+Enter 提交 · 输入「不会」记 null 不扣零分</span>
              </div>
              {session.needsClarification && session.clarification && (
                <div className="clarification-prefix">
                  <strong>已锁定原回答：</strong> {session.clarification.previousText}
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
                    onKeyDown={handleEditorKeyDown}
                    placeholder="在原回答末尾补充机制细节、边界条件或示例...（Ctrl+Enter 提交）"
                  />
                ) : (
                  <textarea
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    onKeyDown={handleEditorKeyDown}
                    placeholder="输入你的真实回答；遇到不会的问题可直接输入「不会」触发诚实弃评（记 null 不计零分）"
                  />
                )}
              </div>
              <div className="checklist-pills" title="仅根据常见工程表达结构给出本地软提示，不会代填答案">
                <span className={`check-pill${draftSignals.mechanism ? ' lit' : ''}`}>✓ 原理机制</span>
                <span className={`check-pill${draftSignals.boundary ? ' lit' : ''}`}>✓ 边界约束</span>
                <span className={`check-pill${draftSignals.recovery ? ' lit' : ''}`}>✓ 故障恢复</span>
                <span className={`check-pill${draftSignals.example ? ' lit' : ''}`}>✓ 场景示例</span>
                <span style={{ marginLeft: 'auto', fontSize: 12, color: '#9ee8ff' }}>{currentDraft.length} 字</span>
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
                  {recording ? `⏹ 停止录音 (${recordElapsed}s / 120s)` : '🎙 语音作答'}
                </button>
                <button
                  type="button"
                  className={`util-btn${speechAuthOpen ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => setSpeechAuthOpen((v) => !v)}
                >
                  语音授权
                </button>
                {recording && (
                  <div className="rms-bars" aria-label="麦克风实时音量波形">
                    {[0.45, 0.75, 1, 0.85, 0.65, 0.95, 0.7, 0.5, 0.9, 0.6].map((coef, i) => (
                      <span
                        key={i}
                        className="rms-bar"
                        style={{ height: `${Math.max(3, Math.round(Math.min(1, micLevel * coef + 0.12) * 18))}px` }}
                      />
                    ))}
                  </div>
                )}
                {ttsAudioUrl && (
                  <>
                    <audio
                      controls
                      src={ttsAudioUrl}
                      onPlay={() => sfx.setSuppressed(true)}
                      onPause={() => sfx.setSuppressed(false)}
                      onEnded={() => sfx.setSuppressed(false)}
                      style={{ height: 28 }}
                    />
                    <button type="button" className="util-btn" onClick={() => void handleReleaseTts()}>
                      释放播报
                    </button>
                  </>
                )}
              </div>

              {speechAuthOpen && (
                <div className="speech-auth-bar">
                  <select
                    className="underline-select"
                    style={{ width: 96, padding: '4px 6px', fontSize: 12 }}
                    value={speechCap}
                    onChange={(e) => setSpeechCap(e.target.value as LocalSpeechCapability)}
                  >
                    <option value="asr">ASR 转写</option>
                    <option value="tts">TTS 播报</option>
                  </select>
                  {matchingSpeechCreds.length === 0 ? (
                    <button type="button" className="btn secondary sm" onClick={onOpenVault}>
                      先保存 {speechCap.toUpperCase()} 凭证
                    </button>
                  ) : (
                    <>
                      <select
                        className="underline-select"
                        style={{ flex: 1, minWidth: 160, padding: '4px 6px', fontSize: 12 }}
                        value={speechCredRef}
                        onChange={(e) => setSpeechCredRef(e.target.value)}
                      >
                        {matchingSpeechCreds.map((c) => (
                          <option key={c.ref} value={c.ref}>
                            {c.label} ({c.ref})
                          </option>
                        ))}
                      </select>
                      <button type="button" className="btn sm" disabled={busy} onClick={() => void handleAuthorizeSpeech()}>
                        授权本场 (2h)
                      </button>
                    </>
                  )}
                </div>
              )}

              {speechTask && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    className="underline-input"
                    style={{ flex: 1, minWidth: 200 }}
                    value={transcriptDraft}
                    onChange={(e) => setTranscriptDraft(e.target.value)}
                    placeholder="请核对或微调语音转写文本"
                  />
                  {speechNeedsRetry ? (
                    <button type="button" className="btn sm" disabled={busy} onClick={() => void handleRetrySpeechAnswer()}>
                      重试语音评分 ({speechTask.errorCode ?? speechTask.status}) ↗
                    </button>
                  ) : (
                    <button type="button" className="btn sm" disabled={busy || !transcriptDraft.trim()} onClick={() => void handleConfirmSpeech()}>
                      确认语音提交
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="terminal-actions">
              {session.question ? (
                <button type="button" className="terminal-button execute" disabled={busy} onClick={handleSubmitAnswer}>
                  提交回答 (Ctrl+Enter)
                </button>
              ) : (
                <button
                  type="button"
                  className="terminal-button execute"
                  disabled={busy || session.phase === 'completed'}
                  onClick={handleNextQuestion}
                >
                  提取下一题 ↗
                </button>
              )}
              <button
                type="button"
                className="terminal-button"
                disabled={busy || hintsDisabledByArena || !hintStatus?.available || hintStatus.remaining <= 0}
                onClick={() => void handleRequestHint()}
              >
                {hintsDisabledByArena
                  ? '竞技局已禁提示'
                  : hintStatus?.available
                    ? `免费提示 · 剩 ${hintStatus.remaining} 次`
                    : hintStatus?.reason ?? '提示不可用'}
              </button>
              <button
                type="button"
                className="terminal-button stop"
                disabled={busy || completedRounds === 0}
                onClick={handleComplete}
              >
                {completedRounds === 0 ? '至少答 1 题可结算' : '结算战报'}
              </button>
              {busy && activeJobId && (
                <button type="button" className="util-btn" onClick={() => void handleCancelActiveJob()}>
                  取消当前任务
                </button>
              )}
            </div>
          </div>

          <aside className="terminal-side">
            <div className="terminal-portrait">
              <img src={isBossMode ? HERO_NEON_IMG : OPERATOR_IMG} alt={isBossMode ? 'ABYSS BOSS' : 'ASTRA 向导'} />
              <div className="portrait-name">{isBossMode ? 'ABYSS BOSS · 压力模式' : 'ASTRA · 面试官'}</div>
            </div>

            <div className="terminal-side-label">{judgment ? 'ASTRA 反馈与提示' : '战术提示'}</div>
            <div className="hinttext">
              {judgment && <div style={{ color: '#9cfaff', marginBottom: 6 }}>「{judgment.astraLine}」</div>}
              <div>{hintText}</div>
            </div>

            {session.lastAnswer && (
              <>
                <div className="terminal-side-label">上轮判定</div>
                <div className="hinttext" style={{ borderColor: '#69fff0' }}>
                  <div>
                    {session.lastAnswer.status === 'scored' && session.lastAnswer.normalizedScore !== null
                      ? `得分 ${Math.round(session.lastAnswer.normalizedScore * 100)}%`
                      : `${session.lastAnswer.status} (null · 不计 0 分)`}
                    {session.lastAnswer.assistance ? ' · 提示辅助已隔离' : ''}
                  </div>
                  {auditMode && session.lastAnswer.withheldFeedbackCount > 0 && (
                    <div className="sub-meta">暂缓反馈条目: {session.lastAnswer.withheldFeedbackCount}</div>
                  )}
                  {session.lastAnswer.strengths.length > 0 && <div style={{ marginTop: 4 }}>亮点：{session.lastAnswer.strengths.join('；')}</div>}
                  {session.lastAnswer.improvements.length > 0 && <div style={{ marginTop: 4 }}>改进：{session.lastAnswer.improvements.join('；')}</div>}
                </div>
              </>
            )}

            <div className="sub-meta" style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid rgba(105, 255, 240, 0.14)' }}>
              {auditMode
                ? '正式写入由宿主事务提交；提示与独立分隔离；断连重试自动复用 operationId 防重复扣费。'
                : '宿主事务提交 · 提示永久免费且独立计分'}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
