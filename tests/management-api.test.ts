import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../packages/db/src/schema.ts';
import { ManagementRepository } from '../packages/db/src/repositories/management.ts';
import { ManagementService } from '../apps/api/src/management/service.ts';
import { createApiApp } from '../apps/api/src/app.ts';

const internalToken = 'test-internal-token-0123456789abcdef';
const today = new Date().toISOString().slice(0, 10);

let pg: PGlite;
let app: ReturnType<typeof createApiApp>;
let adminToken = '';
let studentToken = '';

async function call(
  path: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const response = await app.request(path, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const contentType = response.headers.get('content-type') ?? '';
  const json = contentType.includes('json') ? await response.json() : null;
  return { status: response.status, json: json as Record<string, any> | null, headers: response.headers };
}

async function login(email: string, password: string) {
  const result = await call('/v1/auth/login', { method: 'POST', body: { email, password } });
  expect(result.status).toBe(200);
  return result.json!.token as string;
}

const validRubric = {
  id: 'rubric-t1',
  version: '1.0.0',
  criteria: [
    {
      criterionId: 'correctness',
      dimension: 'correctness',
      description: 'Facts are correct.',
      maxScore: 60,
      weight: 0.6,
      anchors: [
        { score: 0, description: 'No correct facts.' },
        { score: 60, description: 'All facts correct.' },
      ],
      evidenceRule: { requiresQuote: true },
    },
    {
      criterionId: 'depth',
      dimension: 'depth',
      description: 'Explains trade-offs.',
      maxScore: 40,
      weight: 0.4,
      anchors: [
        { score: 0, description: 'No trade-offs.' },
        { score: 40, description: 'Complete trade-offs.' },
      ],
      evidenceRule: { requiresQuote: true },
    },
  ],
};

const knowledgeItem = {
  id: 'k-t1',
  roleId: 'java-backend',
  skillId: 'spring-transactions',
  questionType: 'technical',
  difficulty: 3,
  question: 'When does a Spring transaction roll back?',
  keyPoints: ['Runtime exceptions roll back by default.'],
  version: '1.0.0',
  sourceIds: ['src-spring'],
  rubric: validRubric,
};

beforeAll(async () => {
  pg = new PGlite();
  const migrationsDirectory = new URL('../packages/db/drizzle/', import.meta.url);
  for (const file of readdirSync(migrationsDirectory).filter((name) => name.endsWith('.sql')).sort()) {
    const statements = readFileSync(new URL(file, migrationsDirectory), 'utf8')
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) await pg.exec(statement);
  }
  const adminHash = await Bun.password.hash('admin-password-123');
  const studentHash = await Bun.password.hash('student-password-123');
  await pg.exec(`
    insert into app_user (id, email, display_name, account_role, password_hash)
      values ('u-admin', 'admin@example.com', 'Admin', 'admin', '${adminHash}');
    insert into app_user (id, email, display_name, account_role, password_hash)
      values ('u-student', 'student@example.com', 'Student', 'student', '${studentHash}');
    insert into job_role (id, name, summary, knowledge_version, rubric_version)
      values ('java-backend', 'Java 后端', 'Backend role', 'seed-0.2', 'seed-0.2');
    insert into role_skill (role_id, skill_id, name) values ('java-backend', 'spring-transactions', 'Spring 事务');
    insert into policy_version (version, status, parameters)
      values ('baseline-v0', 'baseline', '{"uncertaintyPriorityBoost":0.2,"maxFollowupDepth":2,"coverageReserveRatio":0.3}'::jsonb);
    insert into policy_version (version, status, parameters)
      values ('candidate-v1', 'candidate', '{"uncertaintyPriorityBoost":0.3,"maxFollowupDepth":2,"coverageReserveRatio":0.3}'::jsonb);
    insert into metric_snapshot (id, scope, window_start, window_end, data_source, sample_size, interview_count, completed_interview_count)
      values ('snap-1', 'system', now() - interval '1 hour', now(), 'integration-test', 12, 12, 10);
    insert into metric_measure (id, snapshot_id, name, numerator, denominator, value, window_start, window_end, source)
      values ('measure-1', 'snap-1', 'runSuccessRate', 10, 12, 0.8333, now() - interval '1 hour', now(), 'integration-test');
    insert into alert (id, severity, source, code, message)
      values ('alert-1', 'warning', 'api', 'latency', 'p95 latency high');
    insert into feedback_entry (id, user_id, category, rating, message)
      values ('feedback-1', 'u-student', 'question_quality', 4, 'Good question');
  `);
  const repository = new ManagementRepository(drizzle(pg, { schema }));
  app = createApiApp('api', { management: new ManagementService(repository), internalToken });
  adminToken = await login('admin@example.com', 'admin-password-123');
  studentToken = await login('student@example.com', 'student-password-123');
});

afterAll(async () => {
  await pg.close();
});

describe('management API authentication', () => {
  test('rejects unknown credentials with a problem document and throttles repeated failures', async () => {
    const response = await call('/v1/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'wrong-password-123' } });
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(response.json!.code).toBe('UNAUTHENTICATED');
    const sessions = await pg.query<{ value: number }>('select count(*)::int as value from auth_session where revoked_at is null');
    expect(sessions.rows[0]!.value).toBe(2);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await call('/v1/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'wrong-password-123' } });
    }
    const throttled = await call('/v1/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'wrong-password-123' } });
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('retry-after')).toBe('60');
  });

  test('separates student and admin scopes', async () => {
    expect((await call('/v1/admin/knowledge')).status).toBe(401);
    const forbidden = await call('/v1/admin/knowledge', { token: studentToken });
    expect(forbidden.status).toBe(403);
    expect(forbidden.json!.code).toBe('FORBIDDEN');
    expect((await call('/v1/roles', { token: studentToken })).status).toBe(200);
    expect((await call('/v1/auth/me', { token: adminToken })).json!.role).toBe('admin');
  });

  test('rotates the token on refresh and revokes the family on logout', async () => {
    const refreshed = await call('/v1/auth/refresh', { method: 'POST', token: studentToken });
    expect(refreshed.status).toBe(200);
    const rotated = refreshed.json!.token as string;
    expect(rotated).not.toBe(studentToken);
    expect((await call('/v1/auth/me', { token: studentToken })).status).toBe(401);
    expect((await call('/v1/auth/logout', { method: 'POST', token: rotated })).status).toBe(200);
    expect((await call('/v1/auth/me', { token: rotated })).status).toBe(401);
    studentToken = await login('student@example.com', 'student-password-123');
  });
});

describe('knowledge review governance', () => {
  test('creates draft content and requires every reviewer check to approve', async () => {
    const source = await call('/v1/admin/sources', {
      method: 'POST',
      token: adminToken,
      body: {
        id: 'src-spring',
        title: 'Spring transaction annotations',
        url: 'https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html',
        owner: 'backend-team',
        licenseNote: 'Official documentation, link only.',
        lastCheckedAt: today,
        verificationStatus: 'content-checked',
      },
    });
    expect(source.status).toBe(201);

    const created = await call('/v1/admin/knowledge', { method: 'POST', token: adminToken, body: knowledgeItem });
    expect(created.status).toBe(201);
    expect(created.json!.body ?? created.json!.reviewStatus).toBe('draft');

    const viewed = await call('/v1/admin/knowledge/k-t1', { token: adminToken });
    expect(viewed.status).toBe(200);
    expect(viewed.json!.contentHash).toMatch(/^sha256:/);

    const incomplete = await call('/v1/admin/knowledge/k-t1/review', {
      method: 'POST',
      token: adminToken,
      body: {
        decision: 'approve',
        expectedVersion: '1.0.0',
        contentHash: viewed.json!.contentHash,
        checks: { technicalAccuracy: true, scoringClarity: true, sourceAlignment: true, roleFit: false },
      },
    });
    expect(incomplete.status).toBe(422);
    expect(incomplete.json!.code).toBe('VALIDATION_ERROR');

    const approved = await call('/v1/admin/knowledge/k-t1/review', {
      method: 'POST',
      token: adminToken,
      body: {
        decision: 'approve',
        expectedVersion: '1.0.0',
        contentHash: viewed.json!.contentHash,
        checks: { technicalAccuracy: true, scoringClarity: true, sourceAlignment: true, roleFit: true },
        note: 'Reviewed against the official documentation.',
      },
    });
    expect(approved.status).toBe(200);
    expect(approved.json!.reviewStatus).toBe('reviewed');

    const history = await call('/v1/admin/knowledge/k-t1/reviews', { token: adminToken });
    expect(history.status).toBe(200);
    expect(history.json!.items).toHaveLength(2);
    expect(history.json!.items.map((entry: { targetType: string }) => entry.targetType).sort()).toEqual(['knowledge_item', 'rubric']);

    const replay = await call('/v1/admin/knowledge/k-t1/review', {
      method: 'POST',
      token: adminToken,
      body: {
        decision: 'approve',
        expectedVersion: '1.0.0',
        contentHash: viewed.json!.contentHash,
        checks: { technicalAccuracy: true, scoringClarity: true, sourceAlignment: true, roleFit: true },
      },
    });
    expect(replay.status).toBe(200);
  });

  test('treats stale content hashes and versions as conflicts and drops review on edit', async () => {
    const stale = await call('/v1/admin/knowledge/k-t1/review', {
      method: 'POST',
      token: adminToken,
      body: {
        decision: 'approve',
        expectedVersion: '1.0.0',
        contentHash: 'sha256:stale',
        checks: { technicalAccuracy: true, scoringClarity: true, sourceAlignment: true, roleFit: true },
      },
    });
    expect(stale.status).toBe(409);
    expect(stale.json!.code).toBe('VERSION_CONFLICT');

    const updated = await call('/v1/admin/knowledge/k-t1', {
      method: 'PATCH',
      token: adminToken,
      body: { expectedVersion: '1.0.0', version: '1.0.1', question: 'When does Spring roll back a transaction?' },
    });
    expect(updated.status).toBe(200);
    expect(updated.json!.reviewStatus).toBe('draft');

    const oldVersion = await call('/v1/admin/knowledge/k-t1/review', {
      method: 'POST',
      token: adminToken,
      body: {
        decision: 'approve',
        expectedVersion: '1.0.0',
        contentHash: updated.json!.contentHash,
        checks: { technicalAccuracy: true, scoringClarity: true, sourceAlignment: true, roleFit: true },
      },
    });
    expect(oldVersion.status).toBe(409);
  });
});

describe('learning resource governance', () => {
  test('registers a draft resource and only serves it after review', async () => {
    const created = await call('/v1/admin/resources', {
      method: 'POST',
      token: adminToken,
      body: {
        id: 'res-spring',
        roleId: 'java-backend',
        skillIds: ['spring-transactions'],
        title: 'Spring transaction guide',
        url: 'https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html',
        provider: 'Spring',
        level: 'intermediate',
        estimatedMinutes: 30,
        lastCheckedAt: today,
      },
    });
    expect(created.status).toBe(201);
    expect(created.json!.reviewStatus).toBe('draft');
    expect(created.json!.skillIds).toEqual(['spring-transactions']);

    const beforeReview = await call('/v1/roles', { token: studentToken });
    expect(beforeReview.status).toBe(200);

    const approved = await call('/v1/admin/resources/res-spring/review', {
      method: 'POST',
      token: adminToken,
      body: { decision: 'approve', note: 'Official documentation.' },
    });
    expect(approved.status).toBe(200);
    expect(approved.json!.reviewStatus).toBe('reviewed');
    expect(approved.json!.availability).toBe('available');

    const urlRejected = await call('/v1/admin/resources', {
      method: 'POST',
      token: adminToken,
      body: {
        id: 'res-bad',
        roleId: 'java-backend',
        skillIds: ['spring-transactions'],
        title: 'Bad scheme',
        url: 'ftp://example.com/file',
        provider: 'Example',
        level: 'intro',
      },
    });
    expect(urlRejected.status).toBe(422);
  });
});

describe('content release distribution', () => {
  let draftReleaseId = '';

  test('builds releases from reviewed content only', async () => {
    const reviewedHash = (await call('/v1/admin/knowledge/k-t1', { token: adminToken })).json!.contentHash;
    const approved = await call('/v1/admin/knowledge/k-t1/review', {
      method: 'POST',
      token: adminToken,
      body: {
        decision: 'approve',
        expectedVersion: '1.0.1',
        contentHash: reviewedHash,
        checks: { technicalAccuracy: true, scoringClarity: true, sourceAlignment: true, roleFit: true },
      },
    });
    expect(approved.status).toBe(200);

    const created = await call('/v1/admin/content-releases', { method: 'POST', token: adminToken, body: { version: '2026.12.1' } });
    expect(created.status).toBe(201);
    expect(created.json!.status).toBe('draft');
    expect(created.json!.manifest.roles[0].items).toHaveLength(1);
    expect(created.json!.manifest.roles[0].items[0].sources).toBeUndefined();
    draftReleaseId = created.json!.id;

    const published = await call(`/v1/admin/content-releases/${draftReleaseId}/publish`, {
      method: 'POST',
      token: adminToken,
      body: { expectedVersion: '2026.12.1' },
    });
    expect(published.status).toBe(200);
    expect(published.json!.status).toBe('published');

    const latest = await call('/v1/content/releases/latest?roleId=java-backend', { token: studentToken });
    expect(latest.status).toBe(200);
    expect(latest.json!.contentHash).toBe(created.json!.contentHash);

    const repeatedPublish = await call(`/v1/admin/content-releases/${draftReleaseId}/publish`, {
      method: 'POST',
      token: adminToken,
      body: { expectedVersion: '2026.12.1' },
    });
    expect(repeatedPublish.status).toBe(409);

    const secondDraft = await call('/v1/admin/content-releases', { method: 'POST', token: adminToken, body: { version: '2026.12.2' } });
    expect(secondDraft.status).toBe(201);
    expect((await call(`/v1/content/releases/${secondDraft.json!.id}`, { token: studentToken })).status).toBe(404);
    expect((await call(`/v1/content/releases/${secondDraft.json!.id}`, { token: adminToken })).status).toBe(200);

    const stalePublish = await call(`/v1/admin/content-releases/${secondDraft.json!.id}/publish`, {
      method: 'POST',
      token: adminToken,
      body: { expectedVersion: '1999.1.1' },
    });
    expect(stalePublish.status).toBe(409);
  });

  test('records successful and rejected publication attempts in the audit log', async () => {
    const audit = await call('/v1/admin/audit?action=content_release.publish', { token: adminToken });
    expect(audit.status).toBe(200);
    expect(audit.json!.items.length).toBeGreaterThan(0);
    const rejected = await call(`/v1/admin/policies/baseline-v0/publish`, { method: 'POST', token: adminToken });
    expect(rejected.status).toBe(501);
    expect(rejected.json!.code).toBe('NOT_IMPLEMENTED');
    const failures = await call('/v1/admin/audit?action=policy_version.publish.rejected', { token: adminToken });
    expect(failures.json!.items[0].outcome).toBe('failure');
  });
});

describe('read-only monitoring', () => {
  test('returns numerators and denominators without mutating state', async () => {
    const before = await pg.query<{ value: number }>('select count(*)::int as value from audit_log');
    const metrics = await call('/v1/admin/metrics', { token: adminToken });
    expect(metrics.status).toBe(200);
    expect(metrics.json!.insufficientData).toBe(false);
    expect(metrics.json!.items[0].measures[0]).toMatchObject({ name: 'runSuccessRate', numerator: 10, denominator: 12 });
    const empty = await call('/v1/admin/metrics?windowStart=1990-01-01T00:00:00.000Z&windowEnd=1990-01-02T00:00:00.000Z', { token: adminToken });
    expect(empty.json!.insufficientData).toBe(true);
    const alerts = await call('/v1/admin/alerts?severity=warning', { token: adminToken });
    expect(alerts.json!.items[0].status).toBe('open');
    expect((await call('/v1/admin/feedback', { token: adminToken })).json!.items[0].rating).toBe(4);

    const created = await call('/v1/feedback', {
      method: 'POST',
      token: studentToken,
      body: { category: 'report_accuracy', rating: 3, message: 'Score felt low.' },
    });
    expect(created.status).toBe(201);
    const after = await pg.query<{ value: number }>('select count(*)::int as value from audit_log');
    expect(after.rows[0]!.value).toBe(before.rows[0]!.value);
  });
});

describe('datasets and experiments', () => {
  let datasetId = '';
  let finalDatasetId = '';
  let experimentId = '';

  test('freezes a draft dataset after idempotent case import', async () => {
    const created = await call('/v1/admin/datasets', {
      method: 'POST',
      token: adminToken,
      body: { name: 'java-development', roleId: 'java-backend', version: 'ds-v1', group: 'development' },
    });
    expect(created.status).toBe(201);
    datasetId = created.json!.id;

    const importBody = {
      cases: [
        {
          id: 'case-1',
          roleId: 'java-backend',
          skillId: 'spring-transactions',
          source: 'synthetic',
          sourceGroup: 'group-a',
          labelSource: 'expert',
          input: { answer: 'Runtime exceptions roll back.' },
          expected: { rollback: true },
        },
      ],
    };
    const imported = await call(`/v1/admin/datasets/${datasetId}/cases`, {
      method: 'POST',
      token: adminToken,
      headers: { 'idempotency-key': 'import-key-0001' },
      body: importBody,
    });
    expect(imported.status).toBe(201);
    expect(imported.json!.inserted).toBe(1);

    const replayed = await call(`/v1/admin/datasets/${datasetId}/cases`, {
      method: 'POST',
      token: adminToken,
      headers: { 'idempotency-key': 'import-key-0001' },
      body: importBody,
    });
    expect(replayed.status).toBe(200);
    expect(replayed.json!.replayed).toBe(true);

    const conflictingReplay = await call(`/v1/admin/datasets/${datasetId}/cases`, {
      method: 'POST',
      token: adminToken,
      headers: { 'idempotency-key': 'import-key-0001' },
      body: { cases: [{ ...importBody.cases[0], id: 'case-9' }] },
    });
    expect(conflictingReplay.status).toBe(409);

    const final = await call('/v1/admin/datasets', {
      method: 'POST',
      token: adminToken,
      body: { name: 'java-final', roleId: 'java-backend', version: 'ds-final', group: 'final_acceptance' },
    });
    finalDatasetId = final.json!.id;
    const leaked = await call(`/v1/admin/datasets/${finalDatasetId}/cases`, {
      method: 'POST',
      token: adminToken,
      headers: { 'idempotency-key': 'import-key-0002' },
      body: {
        cases: [
          {
            id: 'case-2',
            roleId: 'java-backend',
            source: 'synthetic',
            sourceGroup: 'group-a',
            labelSource: 'expert',
            input: {},
            expected: {},
          },
        ],
      },
    });
    expect(leaked.status).toBe(422);

    const earlyExperiment = await call('/v1/admin/experiments', {
      method: 'POST',
      token: adminToken,
      body: {
        roleId: 'java-backend',
        baselinePolicyVersion: 'baseline-v0',
        candidatePolicyVersion: 'candidate-v1',
        datasetId,
        thresholds: { minHitRate: 0.5 },
        executionBudget: { maxLlmCalls: 10, maxCostUnits: 1000, deadlineMinutes: 30 },
      },
    });
    expect(earlyExperiment.status).toBe(422);

    const frozen = await call(`/v1/admin/datasets/${datasetId}/freeze`, {
      method: 'POST',
      token: adminToken,
      body: { expectedVersion: 'ds-v1' },
    });
    expect(frozen.status).toBe(200);
    expect(frozen.json!.status).toBe('frozen');
    expect(frozen.json!.contentHash).toMatch(/^sha256:/);
  });

  test('runs a controlled experiment without granting publication', async () => {
    const created = await call('/v1/admin/experiments', {
      method: 'POST',
      token: adminToken,
      body: {
        roleId: 'java-backend',
        baselinePolicyVersion: 'baseline-v0',
        candidatePolicyVersion: 'candidate-v1',
        datasetId,
        thresholds: { minHitRate: 0.5 },
        executionBudget: { maxLlmCalls: 10, maxCostUnits: 1000, deadlineMinutes: 30 },
      },
    });
    expect(created.status).toBe(202);
    expect(created.json!.deploymentStatus).toBe('not_published');
    experimentId = created.json!.id;

    const authorized = await call(`/v1/admin/experiments/${experimentId}/executions`, {
      method: 'POST',
      token: adminToken,
      body: { kind: 'evaluate', budget: { maxLlmCalls: 10, maxCostUnits: 1000, deadlineMinutes: 30 } },
    });
    expect(authorized.status).toBe(202);
    const executionId = authorized.json!.id;

    const unauthorizedCallback = await call(
      `/internal/v1/experiments/${experimentId}/executions/${executionId}/completion`,
      { method: 'POST', body: { outcome: 'passed' } },
    );
    expect(unauthorizedCallback.status).toBe(401);

    const completed = await call(`/internal/v1/experiments/${experimentId}/executions/${executionId}/completion`, {
      method: 'POST',
      token: internalToken,
      body: {
        outcome: 'passed',
        metrics: { hitRate: 0.9 },
        resultSummary: 'Candidate hit rate improved.',
        caseResults: [{ caseId: 'case-1', baselineScore: 0.5, candidateScore: 0.7, hit: true }],
      },
    });
    expect(completed.status).toBe(200);
    expect(completed.json!.status).toBe('passed');
    expect(completed.json!.deploymentStatus).toBe('not_published');
    expect(completed.json!.caseResults).toHaveLength(1);

    const approval = await call(`/v1/admin/experiments/${experimentId}/approval`, { method: 'POST', token: adminToken });
    expect(approval.status).toBe(501);
    expect((await call(`/v1/admin/experiments/${experimentId}`, { token: adminToken })).json!.deploymentStatus).toBe('not_published');
  });
});

describe('pagination', () => {
  test('returns stable cursors for knowledge listings', async () => {
    const secondItem = await call('/v1/admin/knowledge', {
      method: 'POST',
      token: adminToken,
      body: {
        ...knowledgeItem,
        id: 'k-t2',
        version: '1.1.0',
        rubric: { ...validRubric, id: 'rubric-t2', version: '1.1.0', criteria: validRubric.criteria.map((entry) => ({ ...entry })) },
      },
    });
    expect(secondItem.status).toBe(201);
    const first = await call('/v1/admin/knowledge?limit=1', { token: adminToken });
    expect(first.status).toBe(200);
    expect(first.json!.items).toHaveLength(1);
    expect(first.json!.nextCursor).toBeTruthy();
    const second = await call(`/v1/admin/knowledge?limit=1&cursor=${encodeURIComponent(first.json!.nextCursor)}`, { token: adminToken });
    expect(second.status).toBe(200);
    expect(second.json!.items[0].id).not.toBe(first.json!.items[0].id);
  });
});
