import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import { toProblem } from '../../../../packages/contracts/src/errors.ts';
import type { ErrorCode } from '../../../../packages/contracts/src/tools.ts';
import { ManagementRepositoryError } from '../../../../packages/db/src/repositories/management.ts';
import { ManagementApiError } from './errors.ts';
import type { Actor, ManagementService } from './service.ts';

export interface ManagementRouteOptions {
  internalToken?: string;
}

type Variables = { auth: Actor; requestId: string };
type App = Hono<{ Variables: Variables }>;

const MAX_BODY = 1024 * 1024;

async function readJson(request: Request): Promise<unknown> {
  const contentType = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (contentType !== 'application/json') throw new ManagementApiError('VALIDATION_ERROR');
  const declared = request.headers.get('content-length');
  if (declared && Number(declared) > MAX_BODY) throw new ManagementApiError('CONTEXT_BUDGET_EXCEEDED');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new ManagementApiError('CONTEXT_BUDGET_EXCEEDED');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ManagementApiError('VALIDATION_ERROR');
  }
}

function problem(c: Context<{ Variables: Variables }>, error: unknown): Response {
  const code: ErrorCode =
    error instanceof ManagementApiError
      ? error.code
      : error instanceof ManagementRepositoryError
        ? error.code
        : error instanceof z.ZodError
          ? 'VALIDATION_ERROR'
          : 'INTERNAL_ERROR';
  const requestId = c.get('requestId') ?? crypto.randomUUID();
  if (code === 'INTERNAL_ERROR') console.error('management_request_failed', requestId, error);
  const body = toProblem(code, requestId);
  const headers: Record<string, string> = {
    'content-type': 'application/problem+json',
    'cache-control': 'no-store',
  };
  if (code === 'RATE_LIMITED') headers['retry-after'] = '60';
  return new Response(JSON.stringify(body), { status: body.status, headers });
}

function respond(fn: (c: Context<{ Variables: Variables }>) => Promise<Response>): (c: Context<{ Variables: Variables }>) => Promise<Response> {
  return async (c) => {
    try {
      return await fn(c);
    } catch (error) {
      return problem(c, error);
    }
  };
}

const KnowledgeQuery = z
  .object({
    roleId: z.enum(['java-backend', 'web-frontend']).optional(),
    skillId: z.string().trim().min(1).max(80).optional(),
    reviewStatus: z.enum(['draft', 'reviewed']).optional(),
    cursor: z.string().min(1).max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const ResourceQuery = z
  .object({ roleId: z.enum(['java-backend', 'web-frontend']).optional(), reviewStatus: z.enum(['draft', 'reviewed']).optional() })
  .strict();

const ReleaseQuery = z
  .object({
    status: z.enum(['draft', 'published', 'retired']).optional(),
    cursor: z.string().min(1).max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const CancelBody = z.object({ reason: z.string().trim().min(1).max(1000) }).strict();

export function createManagementApp(service: ManagementService, options: ManagementRouteOptions = {}): App {
  const app: App = new Hono<{ Variables: Variables }>();

  app.use('*', async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    c.header('cache-control', 'no-store');
    c.header('x-request-id', requestId);
    await next();
  });

  const authenticate = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    const header = c.req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    c.set('auth', await service.authenticate(token));
    await next();
  };

  const admin = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    if (c.get('auth').role !== 'admin') throw new ManagementApiError('FORBIDDEN');
    await next();
  };

  const requestId = (c: Context<{ Variables: Variables }>) => c.get('requestId');
  const param = (c: Context<{ Variables: Variables }>, name: string) => {
    const value = c.req.param(name);
    if (!value) throw new ManagementApiError('VALIDATION_ERROR');
    return value;
  };

  // ------------------------------------------------------------ auth

  app.post(
    '/v1/auth/login',
    respond(async (c) => c.json(await service.login(await readJson(c.req.raw), c.req.header('user-agent') ?? null))),
  );

  app.post(
    '/v1/auth/refresh',
    authenticate,
    respond(async (c) => c.json(await service.refresh(c.get('auth'), c.req.header('user-agent') ?? null))),
  );

  app.post(
    '/v1/auth/logout',
    authenticate,
    respond(async (c) => {
      await service.logout(c.get('auth'));
      return c.json({ ok: true });
    }),
  );

  app.get(
    '/v1/auth/me',
    authenticate,
    respond(async (c) => {
      const actor = c.get('auth');
      return c.json({ id: actor.userId, email: actor.email, displayName: actor.displayName, role: actor.role, status: 'active' });
    }),
  );

  // ------------------------------------------------------------ shared content reads

  app.get('/v1/roles', authenticate, respond(async (c) => c.json({ items: await service.roles(), nextCursor: null })));

  app.get(
    '/v1/content/releases/latest',
    authenticate,
    respond(async (c) => {
      const roleId = z.enum(['java-backend', 'web-frontend']).parse(c.req.query('roleId'));
      return c.json(await service.latestReleaseForRole(roleId));
    }),
  );

  app.get(
    '/v1/content/releases/:id',
    authenticate,
    respond(async (c) => c.json(await service.getContentRelease(param(c, 'id'), c.get('auth')))),
  );

  app.post('/v1/feedback', authenticate, respond(async (c) => c.json(await service.createFeedback(c.get('auth'), await readJson(c.req.raw)), 201)));

  // ------------------------------------------------------------ admin: sources and knowledge

  app.get('/v1/admin/sources', authenticate, admin, respond(async (c) => c.json({ items: await service.listSources(), nextCursor: null })));

  app.post(
    '/v1/admin/sources',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.createSource(await readJson(c.req.raw), c.get('auth'), requestId(c)), 201)),
  );

  app.get(
    '/v1/admin/knowledge',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.listKnowledgeByQuery(KnowledgeQuery.parse(c.req.query())))),
  );

  app.get('/v1/admin/knowledge/:id', authenticate, admin, respond(async (c) => c.json(await service.getKnowledge(param(c, 'id')))));

  app.get(
    '/v1/admin/knowledge/:id/reviews',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.knowledgeReviews(param(c, 'id')))),
  );

  app.post(
    '/v1/admin/knowledge',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.createKnowledge(await readJson(c.req.raw), c.get('auth'), requestId(c)), 201)),
  );

  app.patch(
    '/v1/admin/knowledge/:id',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.updateKnowledge(param(c, 'id'), await readJson(c.req.raw), c.get('auth'), requestId(c)))),
  );

  app.post(
    '/v1/admin/knowledge/:id/review',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.reviewKnowledge(param(c, 'id'), await readJson(c.req.raw), c.get('auth'), requestId(c)))),
  );

  // ------------------------------------------------------------ admin: resources

  app.get(
    '/v1/admin/resources',
    authenticate,
    admin,
    respond(async (c) => c.json({ items: await service.listResources(ResourceQuery.parse(c.req.query())), nextCursor: null })),
  );

  app.post(
    '/v1/admin/resources',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.createResource(await readJson(c.req.raw), c.get('auth'), requestId(c)), 201)),
  );

  app.post(
    '/v1/admin/resources/:id/review',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.reviewResource(param(c, 'id'), await readJson(c.req.raw), c.get('auth'), requestId(c)))),
  );

  // ------------------------------------------------------------ admin: content releases

  app.get(
    '/v1/admin/content-releases',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.listContentReleases(ReleaseQuery.parse(c.req.query())))),
  );

  app.post(
    '/v1/admin/content-releases',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.buildContentRelease(await readJson(c.req.raw), c.get('auth'), requestId(c)), 201)),
  );

  app.post(
    '/v1/admin/content-releases/:id/publish',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.changeReleaseState(param(c, 'id'), await readJson(c.req.raw), 'published', c.get('auth'), requestId(c)))),
  );

  app.post(
    '/v1/admin/content-releases/:id/retire',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.changeReleaseState(param(c, 'id'), await readJson(c.req.raw), 'retired', c.get('auth'), requestId(c)))),
  );

  // ------------------------------------------------------------ admin: read-only monitoring

  app.get('/v1/admin/metrics', authenticate, admin, respond(async (c) => c.json(await service.metrics(c.req.query()))));

  app.get('/v1/admin/alerts', authenticate, admin, respond(async (c) => c.json(await service.alerts(c.req.query()))));

  app.get('/v1/admin/feedback', authenticate, admin, respond(async (c) => c.json(await service.feedback(c.req.query()))));

  app.get('/v1/admin/audit', authenticate, admin, respond(async (c) => c.json(await service.audit(c.req.query()))));

  // ------------------------------------------------------------ admin: datasets and experiments

  app.get('/v1/admin/datasets', authenticate, admin, respond(async (c) => c.json(await service.listDatasets(c.req.query()))));

  app.post(
    '/v1/admin/datasets',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.createDataset(await readJson(c.req.raw), c.get('auth'), requestId(c)), 201)),
  );

  app.get('/v1/admin/datasets/:id', authenticate, admin, respond(async (c) => c.json(await service.getDataset(param(c, 'id')))));

  app.post(
    '/v1/admin/datasets/:id/cases',
    authenticate,
    admin,
    respond(async (c) => {
      const result = await service.importCases(
        param(c, 'id'),
        await readJson(c.req.raw),
        c.req.header('idempotency-key') ?? null,
        c.get('auth'),
      );
      return c.json(result, result.replayed ? 200 : 201);
    }),
  );

  app.post(
    '/v1/admin/datasets/:id/freeze',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.freezeDataset(param(c, 'id'), await readJson(c.req.raw), c.get('auth'), requestId(c)))),
  );

  app.get('/v1/admin/experiments', authenticate, admin, respond(async (c) => c.json(await service.listExperiments(c.req.query()))));

  app.post(
    '/v1/admin/experiments',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.createExperiment(await readJson(c.req.raw), c.get('auth'), requestId(c)), 202)),
  );

  app.get('/v1/admin/experiments/:id', authenticate, admin, respond(async (c) => c.json(await service.getExperiment(param(c, 'id')))));

  app.get(
    '/v1/admin/experiments/:id/results',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.experimentResults(param(c, 'id')))),
  );

  app.post(
    '/v1/admin/experiments/:id/executions',
    authenticate,
    admin,
    respond(async (c) => c.json(await service.authorizeExperiment(param(c, 'id'), await readJson(c.req.raw), c.get('auth'), requestId(c)), 202)),
  );

  app.post(
    '/v1/admin/experiments/:id/cancellation',
    authenticate,
    admin,
    respond(async (c) => {
      const parsed = CancelBody.parse(await readJson(c.req.raw));
      return c.json(await service.cancelExperiment(param(c, 'id'), parsed.reason, c.get('auth'), requestId(c)), 202);
    }),
  );

  // Publication stays behind the unaccepted release coordinator.
  app.post(
    '/v1/admin/experiments/:id/approval',
    authenticate,
    admin,
    respond(async (c) => service.rejectPublication(c.get('auth'), 'eval_experiment.approval.rejected', param(c, 'id'), requestId(c))),
  );

  app.post(
    '/v1/admin/policies/:version/publish',
    authenticate,
    admin,
    respond(async (c) => service.rejectPublication(c.get('auth'), 'policy_version.publish.rejected', param(c, 'version'), requestId(c))),
  );

  // ------------------------------------------------------------ internal executor callback

  if (options.internalToken) {
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(options.internalToken)) throw new Error('Invalid internal token');
    const expected = Buffer.from(`Bearer ${options.internalToken}`, 'utf8');
    app.post(
      '/internal/v1/experiments/:id/executions/:executionId/completion',
      respond(async (c) => {
        const actual = Buffer.from(c.req.header('authorization') ?? '', 'utf8');
        if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
          throw new ManagementApiError('UNAUTHENTICATED');
        }
        return c.json(
          await service.completeExecution(param(c, 'id'), param(c, 'executionId'), await readJson(c.req.raw), requestId(c)),
        );
      }),
    );
  }

  return app;
}
