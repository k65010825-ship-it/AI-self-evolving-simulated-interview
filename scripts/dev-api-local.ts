import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../packages/db/src/schema.ts';
import { ManagementRepository } from '../packages/db/src/repositories/management.ts';
import { ROLE_SKILL_CATALOG } from '../packages/contracts/src/role-catalog.ts';
import { createApiApp } from '../apps/api/src/app.ts';
import { ManagementService, type Actor } from '../apps/api/src/management/service.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export interface LocalDevApiOptions {
  port?: number;
  host?: string;
  memory?: boolean;
  dataDir?: string;
  webDistDir?: string;
  internalToken?: string;
}

async function applyMigrationsIfNeeded(pg: PGlite): Promise<void> {
  const tableCheck = await pg.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_catalog.pg_tables WHERE schemaname = 'public' AND tablename = 'app_user'`,
  );
  if (tableCheck.rows.length > 0) return;
  const migrationsDirectory = new URL('../packages/db/drizzle/', import.meta.url);
  for (const file of readdirSync(migrationsDirectory).filter((name) => name.endsWith('.sql')).sort()) {
    const statements = readFileSync(new URL(file, migrationsDirectory), 'utf8')
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await pg.exec(statement);
    }
  }
}

async function seedIfEmpty(pg: PGlite, service: ManagementService): Promise<void> {
  const existing = await pg.query<{ count: number }>(`SELECT count(*)::int AS count FROM app_user`);
  if ((existing.rows[0]?.count ?? 0) > 0) return;

  const adminHash = await Bun.password.hash('AdminDev123!');
  const studentHash = await Bun.password.hash('StudentDev123!');
  await pg.query(
    `INSERT INTO app_user (id, email, display_name, account_role, password_hash)
     VALUES ($1, $2, $3, 'admin', $4), ($5, $6, $7, 'student', $8)`,
    [
      'u-local-admin',
      'admin@local.test',
      '本地管理员 (Dev)',
      adminHash,
      'u-local-student',
      'student@local.test',
      '本地学生账号 (Dev)',
      studentHash,
    ],
  );

  for (const [sortOrder, roleId] of (['java-backend', 'web-frontend'] as const).entries()) {
    const role = ROLE_SKILL_CATALOG[roleId];
    await pg.query(
      `INSERT INTO job_role (id, name, summary, knowledge_version, rubric_version, sort_order)
       VALUES ($1, $2, $3, 'draft-0.1', 'draft-0.1', $4)`,
      [role.id, role.label, `${role.label}本地管理联调岗（初始仅草案）`, sortOrder],
    );
    const allSkills = [...role.mainSkills, ...role.behavioralSkills];
    for (const [skillOrder, skill] of allSkills.entries()) {
      await pg.query(
        `INSERT INTO role_skill (role_id, skill_id, name, summary, sort_order) VALUES ($1, $2, $3, $4, $5)`,
        [role.id, skill.skillId, skill.label, `${skill.label}能力维`, skillOrder],
      );
    }
  }

  await pg.exec(`
    INSERT INTO policy_version (version, status, parameters)
      VALUES ('baseline-v0', 'baseline', '{"uncertaintyPriorityBoost":0.2,"maxFollowupDepth":2,"coverageReserveRatio":0.3}'::jsonb);
    INSERT INTO policy_version (version, status, parameters)
      VALUES ('candidate-v1', 'candidate', '{"uncertaintyPriorityBoost":0.3,"maxFollowupDepth":1,"coverageReserveRatio":0.3}'::jsonb);
    INSERT INTO metric_snapshot (id, scope, role_id, window_start, window_end, evidence_kind, data_source, applicable_version, sample_size, interview_count, completed_interview_count)
      VALUES ('snap-local-1', 'system', NULL, now() - interval '24 hours', now(), 'synthetic', 'local-pglite-dev-seed', 'local-v4', 14, 14, 12);
    INSERT INTO metric_measure (id, snapshot_id, name, numerator, denominator, value, evidence_kind, window_start, window_end, source, applicable_version)
      VALUES
        ('measure-local-1', 'snap-local-1', 'completionRate', 12, 14, 0.8571, 'synthetic', now() - interval '24 hours', now(), 'local-pglite-dev-seed', 'local-v4'),
        ('measure-local-2', 'snap-local-1', 'evidenceGroundedRate', 11, 12, 0.9167, 'synthetic', now() - interval '24 hours', now(), 'local-pglite-dev-seed', 'local-v4');
    INSERT INTO alert (id, severity, source, code, message)
      VALUES ('alert-local-1', 'info', 'api', 'DRAFT_ONLY_CATALOG', '当前中央题库仅含待审草案（reviewed=0），正式内容包发布前需管理员完成五项核查。');
    INSERT INTO feedback_entry (id, user_id, category, rating, message)
      VALUES ('feedback-local-1', 'u-local-student', 'question_quality', 4, 'Java 并发与 Spring 事务追问层次清晰，建议补充更多高并发边界场景。');
  `);

  const adminActor: Actor = {
    sessionId: 'seed-session',
    userId: 'u-local-admin',
    email: 'admin@local.test',
    displayName: '本地管理员 (Dev)',
    role: 'admin',
    familyId: 'seed-family',
    tokenHash: 'seed-token-hash',
  };
  const today = new Date().toISOString().slice(0, 10);

  await service.createSource(
    {
      id: 'src-spring-tx',
      title: 'Spring Framework Declarative Transaction Management',
      url: 'https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html',
      owner: 'backend-team',
      licenseNote: 'Official Spring documentation link for reference checks.',
      lastCheckedAt: today,
      verificationStatus: 'content-checked',
    },
    adminActor,
    'seed-req-1',
  );
  await service.createSource(
    {
      id: 'src-react-render',
      title: 'React Reference: useEffect & Render Lifecycle',
      url: 'https://react.dev/reference/react/useEffect',
      owner: 'frontend-team',
      licenseNote: 'Official React documentation link for reference checks.',
      lastCheckedAt: today,
      verificationStatus: 'content-checked',
    },
    adminActor,
    'seed-req-2',
  );

  // Seed realistic DRAFT items (never pre-approved as reviewed).
  await service.createKnowledge(
    {
      id: 'k-dev-java-tx',
      roleId: 'java-backend',
      skillId: 'spring-transactions',
      questionType: 'technical',
      difficulty: 3,
      question: '在 Spring 声明式事务中，为什么同类内部方法自调用会导致 @Transactional 失效，应如何排查与治理？',
      keyPoints: ['动态代理绕过机制', '异常回滚边界（RuntimeException vs checked）', '传播行为与拆 Bean / 编程式事务权衡'],
      version: '1.0.0',
      sourceIds: ['src-spring-tx'],
      rubric: {
        id: 'rubric-dev-java-tx',
        version: '1.0.0',
        criteria: [
          {
            criterionId: 'correctness',
            dimension: 'correctness',
            description: '准确说明 AOP 代理对象拦截原理与自调用绕过原因。',
            maxScore: 60,
            weight: 0.6,
            anchors: [
              { score: 0, description: '未能解释代理机制或原理错误。' },
              { score: 60, description: '清晰阐述代理入口、自调用问题及异常回滚规则。' },
            ],
            evidenceRule: { requiresQuote: true },
          },
          {
            criterionId: 'depth',
            dimension: 'depth',
            description: '给出可落地的治理方案（拆分服务 / TransactionTemplate）及取舍。',
            maxScore: 40,
            weight: 0.4,
            anchors: [
              { score: 0, description: '未提及实际工程解法或边界。' },
              { score: 40, description: '对比多种解法与事务边界收敛成本。' },
            ],
            evidenceRule: { requiresQuote: true },
          },
        ],
      },
    },
    adminActor,
    'seed-req-3',
  );

  await service.createKnowledge(
    {
      id: 'k-dev-web-react',
      roleId: 'web-frontend',
      skillId: 'react',
      questionType: 'scenario',
      difficulty: 3,
      question: '搜索框连续输入触发异步请求竞态时，React 组件如何保证不会把过期响应覆盖最新列表？',
      keyPoints: ['AbortController 取消或请求序号竞态消除', 'useEffect 清理函数时序', '加载态与错误提示隔离'],
      version: '1.0.0',
      sourceIds: ['src-react-render'],
      rubric: {
        id: 'rubric-dev-web-react',
        version: '1.0.0',
        criteria: [
          {
            criterionId: 'correctness',
            dimension: 'correctness',
            description: '识别异步乱序返还导致的陈旧状态覆盖。',
            maxScore: 60,
            weight: 0.6,
            anchors: [
              { score: 0, description: '未意识到竞态条件或只依赖防抖误以为解决乱序。' },
              { score: 60, description: '明确说明清理闭包 / AbortController / 单调序号防护。' },
            ],
            evidenceRule: { requiresQuote: true },
          },
          {
            criterionId: 'logic',
            dimension: 'logic',
            description: '能够解释组件卸载及连续输入下的状态机收口。',
            maxScore: 40,
            weight: 0.4,
            anchors: [
              { score: 0, description: '忽略取消后错误态或内存泄漏风险。' },
              { score: 40, description: '完整覆盖取消异常处理与最新查询状态对齐。' },
            ],
            evidenceRule: { requiresQuote: true },
          },
        ],
      },
    },
    adminActor,
    'seed-req-4',
  );

  await service.createResource(
    {
      id: 'res-dev-spring-guide',
      roleId: 'java-backend',
      skillIds: ['spring-transactions'],
      title: 'Spring Declarative Transaction Reference',
      url: 'https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html',
      provider: 'Spring Docs',
      level: 'intermediate',
      estimatedMinutes: 35,
      lastCheckedAt: today,
    },
    adminActor,
    'seed-req-5',
  );

  await service.createDataset(
    {
      name: 'java-backend-dev-smoke',
      roleId: 'java-backend',
      version: '1.0.0',
      group: 'development',
    },
    adminActor,
    'seed-req-6',
  );
}

export async function startLocalDevApi(options: LocalDevApiOptions = {}) {
  const memory = options.memory ?? process.argv.includes('--memory');
  const dataDir = resolve(options.dataDir ?? '.cache/local-management-pgdata');
  if (!memory) {
    await mkdir(dataDir, { recursive: true });
  }
  const pg = memory ? new PGlite() : new PGlite(dataDir);
  await applyMigrationsIfNeeded(pg);

  const repository = new ManagementRepository(drizzle(pg, { schema }));
  const service = new ManagementService(repository);
  await seedIfEmpty(pg, service);

  const internalToken = options.internalToken ?? 'local-dev-internal-token-0123456789abcdef';
  const apiApp = createApiApp('api', { management: service, internalToken });
  const webDist = resolve(options.webDistDir ?? 'apps/web/dist');
  const hasWebDist = existsSync(join(webDist, 'index.html'));

  const server = Bun.serve({
    hostname: options.host ?? process.env.API_HOST ?? '127.0.0.1',
    port: options.port ?? Number(process.env.API_PORT ?? 3100),
    fetch: async (request) => {
      const url = new URL(request.url);
      if (
        url.pathname === '/health' ||
        url.pathname.startsWith('/v1/') ||
        url.pathname.startsWith('/internal/v1/')
      ) {
        return apiApp.fetch(request);
      }
      if (hasWebDist && request.method === 'GET') {
        const cleanRel = normalize(url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, ''));
        if (!cleanRel.startsWith('..')) {
          const directPath = resolve(webDist, cleanRel);
          if ((directPath === webDist || directPath.startsWith(webDist + sep)) && existsSync(directPath) && statSync(directPath).isFile()) {
            const ext = extname(directPath).toLowerCase();
            return new Response(Bun.file(directPath), {
              headers: {
                'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
                'x-content-type-options': 'nosniff',
              },
            });
          }
        }
        return new Response(Bun.file(join(webDist, 'index.html')), {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'x-content-type-options': 'nosniff',
          },
        });
      }
      return apiApp.fetch(request);
    },
  });

  return {
    url: `http://${server.hostname}:${server.port}`,
    hasWebDist,
    stop: async () => {
      server.stop(true);
      await pg.close();
    },
  };
}

if (import.meta.main) {
  const running = await startLocalDevApi();
  console.log(
    JSON.stringify({
      mode: 'local-pglite-dev-only',
      url: running.url,
      servingAdminWeb: running.hasWebDist,
      devSeedAccounts: {
        admin: 'admin@local.test / AdminDev123!',
        student: 'student@local.test / StudentDev123!',
      },
      notice: 'Dev PGlite runner only; initial knowledge/resource items start as draft (0 reviewed).',
    }),
  );
  const shutdown = () => {
    void running.stop().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
