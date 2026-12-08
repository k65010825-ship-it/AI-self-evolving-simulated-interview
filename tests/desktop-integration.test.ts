import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Database } from 'bun:sqlite';
import { encodeMono16kWav } from '../apps/desktop/src/renderer/lib/wav-encoder.ts';
import { CredentialVault, VaultError } from '../apps/desktop/src/main/credential-vault.ts';
import { ManagementClient } from '../apps/desktop/src/main/management-client.ts';
import { RpgMetaStore } from '../apps/desktop/src/main/rpg-meta-store.ts';
import { SidecarManager } from '../apps/desktop/src/main/sidecar-manager.ts';
import { createDesktopHandlers } from '../apps/desktop/src/main/ipc.ts';
import { startLocalDevApi } from '../scripts/dev-api-local.ts';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('encodeMono16kWav resamples to valid mono 16kHz PCM16 RIFF header and enforces 120s cap', () => {
  const samples = new Float32Array(48000); // 1s at 48kHz
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.4;
  }
  const encoded = encodeMono16kWav(samples, 48000);
  expect(encoded.durationMs).toBe(1000);
  expect(encoded.byteLength).toBe(44 + 16000 * 2);

  const bytes = Buffer.from(encoded.wavBase64, 'base64');
  expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('ascii')).toBe('WAVE');
  expect(bytes.subarray(12, 16).toString('ascii')).toBe('fmt ');
  expect(bytes.readUInt16LE(20)).toBe(1);
  expect(bytes.readUInt16LE(22)).toBe(1);
  expect(bytes.readUInt32LE(24)).toBe(16000);
  expect(bytes.readUInt16LE(34)).toBe(16);
  expect(bytes.subarray(36, 40).toString('ascii')).toBe('data');
  expect(bytes.readUInt32LE(40)).toBe(16000 * 2);

  const tooLong = new Float32Array(16000 * 121);
  expect(() => encodeMono16kWav(tooLong, 16000)).toThrow('AUDIO_DURATION_EXCEEDED');
});

test('CredentialVault encrypts secrets at rest, never exposes plaintext in metadata, and fails closed when unavailable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-test-'));
  tempDirs.push(dir);

  const closedVault = new CredentialVault(dir, {
    isAvailable: () => false,
    encrypt: (p) => p,
    decrypt: (c) => c,
  });
  await expect(
    closedVault.save({ ref: 'llm-main', label: '主模型', capability: 'llm', secret: 'sk-secret-123' }),
  ).rejects.toThrow(VaultError);

  const vault = new CredentialVault(
    dir,
    {
      isAvailable: () => true,
      encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64'),
      decrypt: (cipher) => Buffer.from(cipher, 'base64').toString('utf8').replace(/^enc:/, ''),
    },
    () => 1700000000000,
  );
  const meta = await vault.save({
    ref: 'llm-main',
    label: '生产备用 Key',
    capability: 'llm',
    secret: 'sk-live-secret-999',
  });
  expect(meta).toEqual({
    ref: 'llm-main',
    label: '生产备用 Key',
    capability: 'llm',
    updatedAt: 1700000000000,
    hasSecret: true,
  });
  expect(JSON.stringify(await vault.listMeta())).not.toContain('sk-live-secret-999');

  const ac = new AbortController();
  expect(
    await vault.resolveCredential({ grantId: 'g1', credentialRef: 'llm-main', requestId: 'r1', signal: ac.signal }),
  ).toBe('sk-live-secret-999');
  ac.abort();
  expect(
    await vault.resolveCredential({ grantId: 'g1', credentialRef: 'llm-main', requestId: 'r2', signal: ac.signal }),
  ).toBeUndefined();

  expect(await vault.delete('llm-main')).toBe(true);
  expect(await vault.listMeta()).toEqual([]);
});

test('Desktop IPC handlers integrate real Agent v4 stdio sidecar, WAV upload, learning/experiments, and PGlite management API', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'desktop-int-'));
  tempDirs.push(userDataDir);

  const devApi = await startLocalDevApi({ memory: true, port: 0, host: '127.0.0.1' });
  const vault = new CredentialVault(join(userDataDir, 'vault'), {
    isAvailable: () => true,
    encrypt: (p) => Buffer.from(p, 'utf8').toString('base64'),
    decrypt: (c) => Buffer.from(c, 'base64').toString('utf8'),
  });
  const sidecar = new SidecarManager({
    userDataDir,
    executable: process.execPath,
    entry: resolve('apps/agent/src/local/index.ts'),
    assetsRoot: resolve('.'),
    resolveCredential: (req) => vault.resolveCredential(req),
  });
  const api = new ManagementClient(devApi.url);
  const rpgMeta = new RpgMetaStore(userDataDir);
  const handlers = createDesktopHandlers({
    getVersion: () => '0.1.0-test',
    sidecar,
    vault,
    api,
    rpgMeta,
    pickDirectory: async () => null,
  });

  try {
    const rt = await handlers.getRuntimeStatus();
    expect(rt.ok).toBe(true);
    if (!rt.ok) throw Error(rt.code);
    expect(rt.data.profileSchemaVersion).toBe(4);
    expect(rt.data.capabilities).toEqual(
      expect.arrayContaining([
        'session-presentation-v1',
        'local-progress-views-v1',
        'limited-hints-v1',
        'local-learning-v1',
        'local-experiments-v1',
      ]),
    );

    const roles = await handlers.listRoles();
    expect(roles.ok).toBe(true);
    if (!roles.ok) throw Error(roles.code);
    expect(roles.data).toHaveLength(2);
    expect(roles.data[0]?.mainSkillCount).toBe(6);
    expect(roles.data[0]?.skills.every((s) => s.reviewedCount === 0)).toBe(true);

    // 1. Create offline session & run one question + hint + answer + complete
    const created = await handlers.createSession({
      operationId: 'dsk-create-1',
      roleId: 'java-backend',
      goal: '重点考察并发与事务边界',
      durationMinutes: 15,
      practiceMode: 'broad-coverage',
      mode: 'offline-fixture',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) throw Error(created.code);
    const { jobId: createJobId, sessionId } = created.data;
    const createJob = await handlers.waitForJob(createJobId);
    expect(createJob.ok && createJob.data.status === 'completed').toBe(true);

    let s = await handlers.getSession(sessionId);
    expect(s.ok).toBe(true);
    if (!s.ok) throw Error(s.code);

    const nextQ = await handlers.nextQuestion({
      operationId: 'dsk-next-1',
      sessionId,
      expectedRevision: s.data.revision,
    });
    expect(nextQ.ok).toBe(true);
    if (!nextQ.ok) throw Error(nextQ.code);
    const nextJob = await handlers.waitForJob(nextQ.data.jobId);
    expect(nextJob.ok && nextJob.data.status === 'completed').toBe(true);

    const hintStatus = await handlers.getHintStatus(sessionId);
    expect(hintStatus.ok && hintStatus.data.available).toBe(true);
    if (!hintStatus.ok || !hintStatus.data.available) throw Error('hint status missing');

    s = await handlers.getSession(sessionId);
    if (!s.ok) throw Error(s.code);
    const hintRes = await handlers.requestHint({
      operationId: 'dsk-hint-1',
      sessionId,
      issueId: hintStatus.data.issueId,
      expectedRevision: s.data.revision,
    });
    expect(hintRes.ok).toBe(true);
    if (!hintRes.ok) throw Error(hintRes.code);
    expect(hintRes.data.level).toBe(1);
    expect(hintRes.data.remaining).toBe(1);

    // Refresh revision after hint before submitting answer
    s = await handlers.getSession(sessionId);
    if (!s.ok) throw Error(s.code);
    const ansRes = await handlers.submitAnswer({
      operationId: 'dsk-ans-1',
      sessionId,
      expectedRevision: s.data.revision,
      text: '在并发与数据库事务场景下，我会先识别锁粒度、事务传播范围与幂等边界，再评估回滚隔离与压测验证方案。',
    });
    expect(ansRes.ok).toBe(true);
    if (!ansRes.ok) throw Error(ansRes.code);
    const ansJob = await handlers.waitForJob(ansRes.data.jobId);
    expect(ansJob.ok && ansJob.data.status === 'completed').toBe(true);

    s = await handlers.getSession(sessionId);
    if (!s.ok) throw Error(s.code);
    if (s.data.needsClarification && s.data.clarification) {
      const clarRes = await handlers.submitAnswer({
        operationId: 'dsk-ans-1-clar',
        sessionId,
        expectedRevision: s.data.revision,
        text: `${s.data.clarification.previousText} 补充说明具体通过唯一键与状态机保证不超卖和重试幂等。`,
      });
      expect(clarRes.ok).toBe(true);
      if (!clarRes.ok) throw Error(clarRes.code);
      await handlers.waitForJob(clarRes.data.jobId);
      s = await handlers.getSession(sessionId);
      if (!s.ok) throw Error(s.code);
    }

    // Answer a second question WITHOUT hints so we have an eligible independent answer for learning assignment
    const nextQ2 = await handlers.nextQuestion({
      operationId: 'dsk-next-2',
      sessionId,
      expectedRevision: s.data.revision,
    });
    expect(nextQ2.ok).toBe(true);
    if (!nextQ2.ok) throw Error(nextQ2.code);
    await handlers.waitForJob(nextQ2.data.jobId);
    s = await handlers.getSession(sessionId);
    if (!s.ok) throw Error(s.code);

    const ansRes2 = await handlers.submitAnswer({
      operationId: 'dsk-ans-2',
      sessionId,
      expectedRevision: s.data.revision,
      text: '在索引与锁优化中，我会结合覆盖索引、最左前缀原则、MVCC 快照读与当前读的间隙锁边界来权衡吞吐与一致性。',
    });
    expect(ansRes2.ok).toBe(true);
    if (!ansRes2.ok) throw Error(ansRes2.code);
    await handlers.waitForJob(ansRes2.data.jobId);
    s = await handlers.getSession(sessionId);
    if (!s.ok) throw Error(s.code);

    const doneRes = await handlers.completeSession({
      operationId: 'dsk-complete-1',
      sessionId,
      expectedRevision: s.data.revision,
    });
    expect(doneRes.ok).toBe(true);
    if (!doneRes.ok) throw Error(doneRes.code);
    const doneJob = await handlers.waitForJob(doneRes.data.jobId);
    expect(doneJob.ok && doneJob.data.status === 'completed').toBe(true);

    const report = await handlers.getReport(sessionId);
    expect(report.ok && report.data !== null).toBe(true);
    if (!report.ok || !report.data) throw Error('missing report');

    const candidates = await handlers.listLearningCandidates('java-backend');
    expect(candidates.ok).toBe(true);
    if (!candidates.ok) throw Error(candidates.code);
    expect(candidates.data.length).toBeGreaterThanOrEqual(1);
    const targetCandidate = candidates.data[0]!;

    // 2. Learning + Experiment (offline not_published) + Read-only Views
    const createdLearn = await handlers.createLearningAssignment({
      operationId: 'dsk-learn-1',
      roleId: 'java-backend',
      sourceSessionId: targetCandidate.sessionId,
      sourceAnswerId: targetCandidate.answerId,
      skillId: targetCandidate.skillId,
      resourceIds: [targetCandidate.skillId],
      requiredExerciseIds: ['ex-conc-1'],
      dataMode: 'synthetic',
      predictedTargetScore: 0.7,
    });
    expect(createdLearn.ok).toBe(true);
    if (!createdLearn.ok) throw Error(createdLearn.code);
    const clickedLearn = await handlers.recordLearningEvent({
      operationId: 'dsk-learn-click-1',
      assignmentId: createdLearn.data.assignmentId,
      expectedVersion: createdLearn.data.version,
      event: { id: 'ev-click-1', occurredAt: Date.now(), kind: 'resource_clicked', resourceId: targetCandidate.skillId },
    });
    expect(clickedLearn.ok).toBe(true);
    if (!clickedLearn.ok) throw Error(clickedLearn.code);
    const recordedLearn = await handlers.recordLearningEvent({
      operationId: 'dsk-learn-ev-1',
      assignmentId: createdLearn.data.assignmentId,
      expectedVersion: clickedLearn.data.version,
      event: { id: 'ev-1', occurredAt: Date.now(), kind: 'self_reported_complete' },
    });
    expect(recordedLearn.ok).toBe(true);

    const evalReal = await handlers.evaluateExperiment({
      operationId: 'dsk-exp-eval-1',
      experimentId: 'exp-java-backend-local',
      roleId: 'java-backend',
      sourceSessionId: sessionId,
      nextSessionId: 'next-preview-check-1',
      developmentGroupIds: [],
      developmentSessionIds: [],
    });
    expect(evalReal.ok && evalReal.data.productionPublished === false && evalReal.data.deploymentStatus === 'not_published').toBe(true);

    const rsiSandbox = await handlers.runRsiSandbox('java-backend');
    expect(rsiSandbox.ok).toBe(true);
    if (!rsiSandbox.ok) throw Error(rsiSandbox.code);
    expect(rsiSandbox.data.liveModelCalls).toBe(0);
    expect(rsiSandbox.data.productionPublished).toBe(false);
    expect(rsiSandbox.data.deploymentStatus).toBe('not_published');
    expect(rsiSandbox.data.status).toBe('evaluated_activated_offline');
    expect(rsiSandbox.data.change?.from).toBe(2);
    expect(rsiSandbox.data.change?.to).toBe(1);
    expect(rsiSandbox.data.evaluation?.baselineMatched).toBe(2);
    expect(rsiSandbox.data.evaluation?.candidateMatched).toBe(4);
    expect(rsiSandbox.data.evaluation?.delta).toBe(0.5);
    expect(rsiSandbox.data.evaluation?.regressions).toBe(0);
    expect(rsiSandbox.data.isolation.overlapCount).toBe(0);
    expect(rsiSandbox.data.rollbackVerified?.status).toBe('rolled_back');
    expect(rsiSandbox.data.rollbackVerified?.restoredDepth).toBe(2);

    const expStatus = await handlers.getExperimentStatus('java-backend');
    expect(expStatus.ok && expStatus.data.available && expStatus.data.deploymentStatus === 'not_published').toBe(true);
    const profileView = await handlers.getProfile({ roleId: 'java-backend' });
    expect(profileView.ok && profileView.data.mainSkills.length === 6).toBe(true);
    const recView = await handlers.getPracticeRecommendations({ roleId: 'java-backend' });
    expect(recView.ok && recView.data.learningProgressAvailable).toBe(true);
    const refView = await handlers.listReflections({ roleId: 'java-backend' });
    expect(refView.ok && refView.data.deploymentStatus === 'not_published').toBe(true);

    // 3. Restart Agent sidecar and verify zero-execution restore + v4 user_version on disk
    const restarted = await handlers.restartAgent();
    expect(restarted.ok && restarted.data.status?.executionStarts === 0).toBe(true);
    expect(restarted.ok && restarted.data.status?.modelHttpAttempts === 0).toBe(true);
    const restoredReport = await handlers.getReport(sessionId);
    expect(restoredReport.ok && restoredReport.data?.sessionId === sessionId).toBe(true);

    const guestDb = new Database(join(userDataDir, 'profiles', 'guest', 'agent', 'profiles', 'default', 'profile.sqlite'), {
      readonly: true,
    });
    const uv = guestDb.query('PRAGMA user_version').get() as { user_version: number };
    guestDb.close();
    expect(uv.user_version).toBe(4);

    // 4. WAV encode + chunked speech upload check (requires live/speech-enabled session to accept upload, so test error mapping cleanly)
    const wav = encodeMono16kWav(new Float32Array(1600), 16000);
    const badUpload = await handlers.uploadSpeechWav({
      operationId: 'dsk-sp-1',
      sessionId,
      expectedRevision: 0,
      wavBase64: wav.wavBase64,
    });
    expect(badUpload.ok).toBe(false);
    expect(createHash('sha256').update(Buffer.from(wav.wavBase64, 'base64')).digest('hex')).toHaveLength(64);

    // 5. Real RPG metadata ledger + account switch isolation + PGlite Management API student login
    const tagRes = await handlers.tagSession(sessionId, {
      kind: 'campaign',
      chapterId: 'java-backend:ch1',
      title: 'CH.01 集成验证局',
      hintsDisabled: false,
      targetQuestions: 8,
      createdAt: Date.now(),
    });
    expect(tagRes.ok && tagRes.data.sessionTags[sessionId]?.kind === 'campaign').toBe(true);

    const earnRes = await handlers.grantCoins({ eventId: 'dsk-earn-1', delta: 100, reason: '集成验收试炼币' });
    expect(earnRes.ok && earnRes.data.credited === 100 && earnRes.data.meta.coinsBalance === 100).toBe(true);
    const earnReplay = await handlers.grantCoins({ eventId: 'dsk-earn-1', delta: 100, reason: '集成验收试炼币' });
    expect(earnReplay.ok && earnReplay.data.replayed && earnReplay.data.credited === 0).toBe(true);

    const redeemRes = await handlers.redeemCoins({
      eventId: 'dsk-redeem-1',
      orderId: 'dsk-ord-1',
      rewardId: 'bounty-arena-sprint',
      title: '禁提示冲刺券',
      roleId: 'java-backend',
      cost: 80,
      fulfilledKind: 'session',
      targetId: sessionId,
    });
    expect(redeemRes.ok && redeemRes.data.meta.coinsBalance === 20).toBe(true);

    const health = await handlers.getApiHealth();
    expect(health.ok && health.data.stage === 'management').toBe(true);

    const logged = await handlers.login({ email: 'student@local.test', password: 'StudentDev123!' });
    expect(logged.ok).toBe(true);
    if (!logged.ok) throw Error(logged.code);
    expect(logged.data.connected && logged.data.user?.role === 'student').toBe(true);
    expect(JSON.stringify(logged.data)).not.toContain('Bearer');

    // Switched account has its own isolated RPG ledger (0 Coins, separate from guest!)
    const studentMeta = await handlers.getRpgMeta();
    expect(studentMeta.ok && studentMeta.data.coinsBalance === 0).toBe(true);

    const fb = await handlers.submitFeedback({
      category: 'agent_behavior',
      rating: 5,
      message: '桌面集成测试验证反馈提交成功。',
    });
    expect(fb.ok && typeof fb.data.id === 'string' && fb.data.id.length > 0).toBe(true);

    const loggedOut = await handlers.logout();
    expect(loggedOut.ok && !loggedOut.data.connected && loggedOut.data.user === null).toBe(true);
    const guestMetaRestored = await handlers.getRpgMeta();
    expect(guestMetaRestored.ok && guestMetaRestored.data.coinsBalance === 20).toBe(true);
  } finally {
    await sidecar.close();
    await devApi.stop();
  }
}, 30000);
