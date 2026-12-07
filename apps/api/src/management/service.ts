import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  AccountViewSchema,
  AlertViewSchema,
  AuditLogViewSchema,
  ManagementReleaseManifestSchema,
  ContentReleaseViewSchema,
  DatasetFreezeInputSchema,
  EvalCaseImportSchema,
  EvalCaseViewSchema,
  EvalDatasetInputSchema,
  EvalDatasetViewSchema,
  ExecutionBudgetSchema,
  ExperimentCaseResultViewSchema,
  ExperimentCreateInputSchema,
  ExperimentExecutionCompletionSchema,
  ExperimentExecutionInputSchema,
  ExperimentExecutionViewSchema,
  ExperimentResultsViewSchema,
  ExperimentViewSchema,
  FeedbackCreateInputSchema,
  FeedbackViewSchema,
  KnowledgeItemInputSchema,
  KnowledgeItemUpdateSchema,
  KnowledgeItemViewSchema,
  KnowledgeReviewInputSchema,
  KnowledgeReviewRecordSchema,
  KnowledgeSourceInputSchema,
  KnowledgeSourceViewSchema,
  LearningResourceInputSchema,
  LearningResourceReviewInputSchema,
  LearningResourceViewSchema,
  LoginSchema,
  MetricQuerySchema,
  MetricSnapshotViewSchema,
  PageQuerySchema,
  RoleViewSchema,
  type AlertView,
  type AuditLogView,
  type ContentReleaseSummary,
  type ContentReleaseView,
  type EvalCaseView,
  type EvalDatasetView,
  type ExperimentExecutionView,
  type ExperimentResultsView,
  type ExperimentView,
  type FeedbackView,
  type KnowledgeItemView,
  type KnowledgeSourceView,
  type LearningResourceView,
  type LoginResult,
  type RoleView,
} from '../../../../packages/contracts/src/management.ts';
import { RoleIdSchema } from '../../../../packages/contracts/src/tools.ts';
import type {
  AuditEntry,
  KnowledgeRecord,
  ManagementRepository,
  PageCursor,
} from '../../../../packages/db/src/repositories/management.ts';
import { ManagementRepositoryError } from '../../../../packages/db/src/repositories/management.ts';
import { ManagementApiError } from './errors.ts';

export interface Actor {
  sessionId: string;
  familyId: string;
  tokenHash: string;
  userId: string;
  role: 'student' | 'admin';
  email: string;
  displayName: string;
}

export interface ManagementServiceOptions {
  now?: () => Date;
  tokenTtlMs?: number;
  loginFailures?: number;
  loginWindowMs?: number;
}

type SourceRow = Awaited<ReturnType<ManagementRepository['listSources']>>[number];

const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_TTL = 8 * 60 * 60 * 1000;
const VERSION_BODY = z.object({ version: z.string().trim().min(1).max(40), notes: z.string().trim().min(1).max(2000).optional() }).strict();

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, stable(entry)]),
    );
  }
  return value;
}

export function contentDigest(value: unknown): string {
  return `sha256:${createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')}`;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function tokenValue(): string {
  return randomBytes(32).toString('base64url');
}

function iso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function encodeCursor(cursor: PageCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.createdAt.toISOString(), i: cursor.id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): PageCursor | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { t?: unknown; i?: unknown };
    if (typeof parsed.t !== 'string' || typeof parsed.i !== 'string' || parsed.i.length === 0 || parsed.i.length > 128) {
      throw new Error('invalid');
    }
    const createdAt = new Date(parsed.t);
    if (!Number.isFinite(createdAt.getTime())) throw new Error('invalid');
    return { createdAt, id: parsed.i };
  } catch {
    throw new ManagementApiError('VALIDATION_ERROR');
  }
}

function rubricDigest(record: KnowledgeRecord['rubric']): string {
  return contentDigest({
    id: record.id,
    version: record.version,
    criteria: [...record.criteria].sort((left, right) => left.criterionId.localeCompare(right.criterionId)),
  });
}

export function knowledgeDigest(record: KnowledgeRecord): string {
  return contentDigest({
    id: record.id,
    roleId: record.roleId,
    skillId: record.skillId,
    questionType: record.questionType,
    difficulty: record.difficulty,
    question: record.question,
    keyPoints: record.keyPoints,
    version: record.version,
    rubric: {
      id: record.rubric.id,
      version: record.rubric.version,
      criteria: [...record.rubric.criteria].sort((left, right) => left.criterionId.localeCompare(right.criterionId)),
    },
    sources: [...record.sources]
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((source) => ({
        id: source.id,
        url: source.url,
        licenseNote: source.licenseNote,
        retrievedAt: source.retrievedAt,
        lastCheckedAt: source.lastCheckedAt,
        verificationStatus: source.verificationStatus,
      })),
  });
}

function knowledgeView(record: KnowledgeRecord): KnowledgeItemView {
  return KnowledgeItemViewSchema.parse({
    id: record.id,
    roleId: record.roleId,
    skillId: record.skillId,
    questionType: record.questionType,
    difficulty: record.difficulty,
    question: record.question,
    keyPoints: record.keyPoints,
    version: record.version,
    reviewStatus: record.reviewStatus,
    contentHash: knowledgeDigest(record),
    reviewedAt: iso(record.reviewedAt),
    reviewedBy: record.reviewedBy,
    sources: record.sources.map((source) => ({
      id: source.id,
      title: source.title,
      verificationStatus: source.verificationStatus,
      lastCheckedAt: source.lastCheckedAt,
      readAt: source.retrievedAt,
    })),
    rubric: {
      id: record.rubric.id,
      version: record.rubric.version,
      reviewStatus: record.rubric.reviewStatus,
      contentHash: rubricDigest(record.rubric),
      criteria: record.rubric.criteria.map((criterion) => ({
        criterionId: criterion.criterionId,
        dimension: criterion.dimension ?? undefined,
        description: criterion.description,
        maxScore: criterion.maxScore,
        weight: criterion.weight,
        anchors: criterion.anchors,
        evidenceRule: criterion.evidenceRule,
        verificationGoal: criterion.verificationGoal,
      })),
    },
    updatedAt: iso(record.updatedAt)!,
  });
}

function resourceView(row: {
  id: string;
  roleId: string;
  title: string;
  url: string;
  provider: string;
  level: 'intro' | 'intermediate' | 'advanced';
  estimatedMinutes: number | null;
  lastCheckedAt: Date | string | null;
  reviewStatus: 'draft' | 'reviewed';
  availability: 'available' | 'unavailable';
  updatedAt: Date;
  skillIds: string[];
}): LearningResourceView {
  return LearningResourceViewSchema.parse({
    id: row.id,
    roleId: row.roleId,
    title: row.title,
    url: row.url,
    provider: row.provider,
    level: row.level,
    estimatedMinutes: row.estimatedMinutes,
    lastCheckedAt: row.lastCheckedAt ? `${String(row.lastCheckedAt).slice(0, 10)}T00:00:00.000Z` : null,
    reviewStatus: row.reviewStatus,
    availability: row.availability,
    skillIds: row.skillIds,
    updatedAt: iso(row.updatedAt)!,
  });
}

function releaseView(row: {
  id: string;
  version: string;
  contentHash: string;
  status: 'draft' | 'published' | 'retired';
  notes: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  manifest: Record<string, unknown>;
}): ContentReleaseView {
  return ContentReleaseViewSchema.parse({
    id: row.id,
    version: row.version,
    contentHash: row.contentHash,
    status: row.status,
    notes: row.notes,
    publishedAt: iso(row.publishedAt),
    createdAt: iso(row.createdAt)!,
    manifest: ManagementReleaseManifestSchema.parse(row.manifest),
  });
}

function releaseSummary(view: ContentReleaseView): ContentReleaseSummary {
  const { manifest: _manifest, ...summary } = view;
  return summary;
}

function sourceView(row: SourceRow): KnowledgeSourceView {
  return KnowledgeSourceViewSchema.parse({
    id: row.id,
    title: row.title,
    url: row.url,
    owner: row.owner,
    licenseNote: row.licenseNote,
    retrievedAt: row.retrievedAt ? `${String(row.retrievedAt).slice(0, 10)}T00:00:00.000Z` : null,
    lastCheckedAt: row.lastCheckedAt ? `${String(row.lastCheckedAt).slice(0, 10)}T00:00:00.000Z` : null,
    verificationStatus: row.verificationStatus,
    updatedAt: iso(row.updatedAt)!,
  });
}

export class ManagementService {
  private readonly failures = new Map<string, { count: number; firstAt: number }>();
  private readonly now: () => Date;
  private readonly tokenTtlMs: number;
  private readonly loginFailures: number;
  private readonly loginWindowMs: number;

  constructor(
    private readonly repository: ManagementRepository,
    options: ManagementServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.tokenTtlMs = options.tokenTtlMs ?? DEFAULT_TTL;
    this.loginFailures = options.loginFailures ?? 5;
    this.loginWindowMs = options.loginWindowMs ?? 10 * 60 * 1000;
  }

  private auditEntry(
    actor: Actor | null,
    action: string,
    targetType: string,
    targetId: string | null,
    requestId: string | null,
    detail: Record<string, unknown> = {},
  ): AuditEntry {
    return {
      actorId: actor?.userId ?? null,
      actorRole: actor?.role ?? null,
      action,
      targetType,
      targetId,
      outcome: 'success',
      requestId,
      detail,
    };
  }

  // ------------------------------------------------------------ auth

  async login(raw: unknown, userAgent: string | null): Promise<LoginResult> {
    const input = LoginSchema.parse(raw);
    const now = this.now();
    const limit = this.failures.get(input.email);
    if (limit && now.getTime() - limit.firstAt < this.loginWindowMs && limit.count >= this.loginFailures) {
      throw new ManagementApiError('RATE_LIMITED');
    }
    const user = await this.repository.findUserByEmail(input.email);
    let valid = false;
    if (user && user.status === 'active') {
      try {
        valid = await Bun.password.verify(input.password, user.passwordHash);
      } catch {
        valid = false;
      }
    }
    if (!user || !valid) {
      const current = this.failures.get(input.email);
      if (!current || now.getTime() - current.firstAt >= this.loginWindowMs) {
        this.failures.set(input.email, { count: 1, firstAt: now.getTime() });
      } else {
        this.failures.set(input.email, { count: current.count + 1, firstAt: current.firstAt });
      }
      throw new ManagementApiError('UNAUTHENTICATED');
    }
    this.failures.delete(input.email);
    const token = tokenValue();
    const expiresAt = new Date(now.getTime() + this.tokenTtlMs);
    await this.repository.createSession({
      userId: user.id,
      tokenHash: hashToken(token),
      familyId: crypto.randomUUID(),
      expiresAt,
      userAgent,
    });
    await this.repository.touchLogin(user.id, now);
    return {
      token,
      expiresAt: expiresAt.toISOString(),
      user: AccountViewSchema.parse({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.accountRole,
        status: user.status,
      }),
    };
  }

  async authenticate(token: string | null): Promise<Actor> {
    if (!token || token.length < 20 || token.length > 256) throw new ManagementApiError('UNAUTHENTICATED');
    const session = await this.repository.findSessionByTokenHash(hashToken(token));
    if (!session || session.userStatus !== 'active' || session.revokedAt || session.expiresAt.getTime() <= this.now().getTime()) {
      throw new ManagementApiError('UNAUTHENTICATED');
    }
    return {
      sessionId: session.id,
      familyId: session.familyId,
      tokenHash: session.tokenHash,
      userId: session.userId,
      role: session.accountRole,
      email: session.email,
      displayName: session.displayName,
    };
  }

  async refresh(actor: Actor, userAgent: string | null): Promise<LoginResult> {
    const token = tokenValue();
    const expiresAt = new Date(this.now().getTime() + this.tokenTtlMs);
    await this.repository.rotateSession({
      previousId: actor.sessionId,
      userId: actor.userId,
      familyId: actor.familyId,
      tokenHash: hashToken(token),
      expiresAt,
      userAgent,
    });
    return {
      token,
      expiresAt: expiresAt.toISOString(),
      user: AccountViewSchema.parse({
        id: actor.userId,
        email: actor.email,
        displayName: actor.displayName,
        role: actor.role,
        status: 'active',
      }),
    };
  }

  async logout(actor: Actor): Promise<void> {
    await this.repository.revokeFamily(actor.familyId, 'logout');
  }

  // ------------------------------------------------------------ roles and content

  async roles(): Promise<RoleView[]> {
    const roles = await this.repository.listRoles();
    return roles.map((entry) =>
      RoleViewSchema.parse({
        roleId: RoleIdSchema.parse(entry.role.id),
        name: entry.role.name,
        summary: entry.role.summary,
        knowledgeVersion: entry.role.knowledgeVersion,
        rubricVersion: entry.role.rubricVersion,
        skills: entry.skills.map((skill) => ({ skillId: skill.skillId, name: skill.name, summary: skill.summary })),
        reviewedItemCount: entry.reviewed,
        draftItemCount: entry.draft,
      }),
    );
  }

  async listSources(): Promise<KnowledgeSourceView[]> {
    const rows = await this.repository.listSources();
    return rows.map((row) => sourceView(row));
  }

  async createSource(input: unknown, actor: Actor, requestId: string | null): Promise<KnowledgeSourceView> {
    const parsed = KnowledgeSourceInputSchema.parse(input);
    const now = this.now();
    const retrievedAt = parsed.retrievedAt ? new Date(parsed.retrievedAt) : null;
    const lastCheckedAt = parsed.lastCheckedAt ? new Date(parsed.lastCheckedAt) : null;
    if ((retrievedAt && retrievedAt.getTime() > now.getTime()) || (lastCheckedAt && lastCheckedAt.getTime() > now.getTime())) {
      throw new ManagementApiError('VALIDATION_ERROR');
    }
    if (parsed.verificationStatus === 'content-checked' && !lastCheckedAt) {
      throw new ManagementApiError('VALIDATION_ERROR');
    }
    await this.repository.createSource({
      id: parsed.id,
      title: parsed.title,
      url: parsed.url ?? null,
      owner: parsed.owner,
      licenseNote: parsed.licenseNote,
      retrievedAt: retrievedAt ? retrievedAt.toISOString() : null,
      lastCheckedAt: lastCheckedAt ? lastCheckedAt.toISOString() : null,
      verificationStatus: parsed.verificationStatus,
    });
    await this.repository.recordAudit(
      this.auditEntry(actor, 'knowledge_source.create', 'knowledge_source', parsed.id, requestId, { verificationStatus: parsed.verificationStatus }),
    );
    const row = await this.repository.getSource(parsed.id);
    if (!row) throw new ManagementApiError('INTERNAL_ERROR');
    return sourceView(row);
  }

  async listKnowledgeByQuery(query: z.infer<typeof PageQuerySchema> & { roleId?: string | undefined; skillId?: string | undefined; reviewStatus?: 'draft' | 'reviewed' | undefined }) {
    const page = PageQuerySchema.parse({ cursor: query.cursor, limit: query.limit });
    const rows = await this.repository.listKnowledge(
      { roleId: query.roleId, skillId: query.skillId, reviewStatus: query.reviewStatus },
      { limit: page.limit + 1, cursor: decodeCursor(page.cursor) },
    );
    const items = rows.slice(0, page.limit).map((row) => knowledgeView(row));
    const last = rows.length > page.limit ? rows[page.limit - 1] : null;
    return { items, nextCursor: last ? encodeCursor({ createdAt: last.updatedAt, id: last.id }) : null };
  }

  async getKnowledge(id: string): Promise<KnowledgeItemView> {
    const record = await this.repository.getKnowledge(id);
    if (!record) throw new ManagementApiError('NOT_FOUND');
    return knowledgeView(record);
  }

  private async sourceMap(ids: string[]) {
    const sources = await this.repository.listSources();
    const map = new Map<string, SourceRow>(sources.map((source) => [source.id, source]));
    for (const id of ids) if (!map.has(id)) throw new ManagementApiError('VALIDATION_ERROR');
    return map;
  }

  private recordForHash(
    input: {
      id: string;
      roleId: string;
      skillId: string;
      questionType: KnowledgeRecord['questionType'];
      difficulty: number;
      question: string;
      keyPoints: string[];
      version: string;
      rubric: { id: string; version: string; criteria: KnowledgeRecord['rubric']['criteria'] };
      sourceIds: string[];
    },
    sources: Map<string, SourceRow>,
  ): KnowledgeRecord {
    return {
      id: input.id,
      roleId: input.roleId,
      skillId: input.skillId,
      questionType: input.questionType,
      difficulty: input.difficulty,
      question: input.question,
      keyPoints: input.keyPoints,
      version: input.version,
      contentHash: null,
      reviewStatus: 'draft',
      reviewedAt: null,
      reviewedBy: null,
      updatedAt: this.now(),
      rubric: { ...input.rubric, contentHash: null, reviewStatus: 'draft' },
      sources: input.sourceIds.map((id) => {
        const source = sources.get(id)!;
        return {
          id,
          title: source.title,
          url: source.url,
          owner: source.owner,
          licenseNote: source.licenseNote,
          retrievedAt: source.retrievedAt ? `${String(source.retrievedAt).slice(0, 10)}T00:00:00.000Z` : null,
          lastCheckedAt: source.lastCheckedAt ? `${String(source.lastCheckedAt).slice(0, 10)}T00:00:00.000Z` : null,
          verificationStatus: source.verificationStatus,
        };
      }),
    };
  }

  async createKnowledge(input: unknown, actor: Actor, requestId: string | null): Promise<KnowledgeItemView> {
    const parsed = KnowledgeItemInputSchema.parse(input);
    if (!(await this.repository.roleExists(parsed.roleId))) throw new ManagementApiError('VALIDATION_ERROR');
    if (!(await this.repository.skillExists(parsed.roleId, parsed.skillId))) throw new ManagementApiError('VALIDATION_ERROR');
    const sources = await this.sourceMap(parsed.sourceIds);
    const criteria = parsed.rubric.criteria.map((criterion) => ({
      criterionId: criterion.criterionId,
      dimension: criterion.dimension ?? null,
      description: criterion.description,
      maxScore: criterion.maxScore,
      weight: criterion.weight,
      anchors: criterion.anchors ?? null,
      evidenceRule: criterion.evidenceRule ?? null,
      verificationGoal: criterion.verificationGoal ?? null,
    }));
    const record = this.recordForHash(
      {
        id: parsed.id,
        roleId: parsed.roleId,
        skillId: parsed.skillId,
        questionType: parsed.questionType,
        difficulty: parsed.difficulty,
        question: parsed.question,
        keyPoints: parsed.keyPoints,
        version: parsed.version,
        rubric: { id: parsed.rubric.id, version: parsed.rubric.version, criteria },
        sourceIds: parsed.sourceIds,
      },
      sources,
    );
    await this.repository.createKnowledge({
      item: {
        id: record.id,
        roleId: record.roleId,
        skillId: record.skillId,
        questionType: record.questionType,
        difficulty: record.difficulty,
        question: record.question,
        keyPoints: record.keyPoints,
        version: record.version,
        contentHash: knowledgeDigest(record),
      },
      rubric: {
        id: parsed.rubric.id,
        version: parsed.rubric.version,
        contentHash: rubricDigest(record.rubric),
        criteria,
      },
      sourceIds: parsed.sourceIds,
      audit: this.auditEntry(actor, 'knowledge.create', 'knowledge_item', parsed.id, requestId, { version: parsed.version }),
    });
    return this.getKnowledge(parsed.id);
  }

  async updateKnowledge(id: string, input: unknown, actor: Actor, requestId: string | null): Promise<KnowledgeItemView> {
    const parsed = KnowledgeItemUpdateSchema.parse(input);
    const current = await this.repository.getKnowledge(id);
    if (!current) throw new ManagementApiError('NOT_FOUND');
    if (parsed.version === parsed.expectedVersion) throw new ManagementApiError('VALIDATION_ERROR');
    const sourceIds = parsed.sourceIds ?? current.sources.map((source) => source.id);
    const sources = await this.sourceMap(sourceIds);
    const criteria = parsed.rubric
      ? parsed.rubric.criteria.map((criterion) => ({
          criterionId: criterion.criterionId,
          dimension: criterion.dimension ?? null,
          description: criterion.description,
          maxScore: criterion.maxScore,
          weight: criterion.weight,
          anchors: criterion.anchors ?? null,
          evidenceRule: criterion.evidenceRule ?? null,
          verificationGoal: criterion.verificationGoal ?? null,
        }))
      : current.rubric.criteria;
    const rubricInput = parsed.rubric
      ? { id: parsed.rubric.id, version: parsed.rubric.version, criteria }
      : { id: current.rubric.id, version: current.rubric.version, criteria: current.rubric.criteria };
    const record = this.recordForHash(
      {
        id,
        roleId: current.roleId,
        skillId: current.skillId,
        questionType: current.questionType,
        difficulty: parsed.difficulty ?? current.difficulty,
        question: parsed.question ?? current.question,
        keyPoints: parsed.keyPoints ?? current.keyPoints,
        version: parsed.version,
        rubric: rubricInput,
        sourceIds,
      },
      sources,
    );
    await this.repository.updateKnowledge({
      id,
      expectedVersion: parsed.expectedVersion,
      item: {
        version: parsed.version,
        difficulty: record.difficulty,
        question: record.question,
        keyPoints: record.keyPoints,
        contentHash: knowledgeDigest(record),
      },
      ...(parsed.rubric
        ? { rubric: { id: parsed.rubric.id, version: parsed.rubric.version, contentHash: rubricDigest(record.rubric), criteria } }
        : {}),
      ...(parsed.sourceIds ? { sourceIds: parsed.sourceIds } : {}),
      audit: this.auditEntry(actor, 'knowledge.update', 'knowledge_item', id, requestId, {
        fromVersion: parsed.expectedVersion,
        toVersion: parsed.version,
      }),
    });
    return this.getKnowledge(id);
  }

  async knowledgeReviews(id: string) {
    const record = await this.repository.getKnowledge(id);
    if (!record) throw new ManagementApiError('NOT_FOUND');
    const rows = await this.repository.listKnowledgeReviews(record.id, record.rubric.id);
    return {
      items: rows.map((row) =>
        KnowledgeReviewRecordSchema.parse({
          id: row.id,
          targetType: row.targetType,
          targetId: row.targetId,
          version: row.version,
          contentHash: row.contentHash,
          decision: row.decision,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          reviewerId: row.reviewerId,
          note: row.note,
          createdAt: iso(row.createdAt)!,
        }),
      ),
      nextCursor: null,
    };
  }

  async reviewKnowledge(id: string, input: unknown, actor: Actor, requestId: string | null): Promise<KnowledgeItemView> {
    const parsed = KnowledgeReviewInputSchema.parse(input);
    const current = await this.repository.getKnowledge(id);
    if (!current) throw new ManagementApiError('NOT_FOUND');
    if (current.version !== parsed.expectedVersion) throw new ManagementApiError('VERSION_CONFLICT');
    const currentHash = knowledgeDigest(current);
    if (currentHash !== parsed.contentHash) throw new ManagementApiError('VERSION_CONFLICT');
    if (parsed.decision === 'approve') {
      const checks = parsed.checks;
      if (!checks.technicalAccuracy || !checks.scoringClarity || !checks.sourceAlignment || !checks.roleFit) {
        throw new ManagementApiError('VALIDATION_ERROR');
      }
      const now = this.now().getTime();
      for (const criterion of current.rubric.criteria) {
        if (!criterion.dimension || !criterion.evidenceRule || !criterion.anchors) throw new ManagementApiError('VALIDATION_ERROR');
        const anchors = criterion.anchors;
        if (anchors.length < 2 || anchors[0]?.score !== 0 || anchors.at(-1)?.score !== criterion.maxScore) {
          throw new ManagementApiError('VALIDATION_ERROR');
        }
        if (anchors.some((anchor, index) => index > 0 && anchor.score <= anchors[index - 1]!.score)) {
          throw new ManagementApiError('VALIDATION_ERROR');
        }
      }
      const weight = current.rubric.criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
      if (Math.abs(weight - 1) > 0.0001) throw new ManagementApiError('VALIDATION_ERROR');
      if (current.sources.length === 0) throw new ManagementApiError('VALIDATION_ERROR');
      const hasExternal = current.sources.some((source) => !!source.url);
      if ((current.questionType === 'technical' || current.questionType === 'scenario') && !hasExternal) {
        throw new ManagementApiError('VALIDATION_ERROR');
      }
      for (const source of current.sources) {
        if (!source.url) continue;
        if (source.verificationStatus !== 'content-checked' || !source.lastCheckedAt) throw new ManagementApiError('VALIDATION_ERROR');
        const checked = Date.parse(source.lastCheckedAt);
        if (!Number.isFinite(checked) || checked > now || now - checked > 90 * DAY) throw new ManagementApiError('VALIDATION_ERROR');
      }
    }
    if (parsed.decision === 'approve' && current.reviewStatus === 'reviewed' && current.rubric.reviewStatus === 'reviewed') {
      return knowledgeView(current);
    }
    const toReviewed = parsed.decision === 'approve';
    await this.repository.reviewKnowledge({
      id,
      decision: parsed.decision,
      expectedVersion: parsed.expectedVersion,
      contentHash: currentHash,
      reviewerId: actor.userId,
      note: parsed.note ?? null,
      itemToStatus: toReviewed ? 'reviewed' : parsed.decision === 'deprecate' ? 'draft' : current.reviewStatus,
      rubricToStatus: toReviewed ? 'reviewed' : parsed.decision === 'deprecate' ? 'draft' : current.rubric.reviewStatus,
      rubricContentHash: rubricDigest(current.rubric),
      audit: this.auditEntry(actor, 'knowledge.review', 'knowledge_item', id, requestId, {
        decision: parsed.decision,
        version: parsed.expectedVersion,
        contentHash: currentHash,
        checks: parsed.checks,
      }),
    });
    return this.getKnowledge(id);
  }

  async listResources(query: { roleId?: string | undefined; reviewStatus?: 'draft' | 'reviewed' | undefined }): Promise<LearningResourceView[]> {
    const rows = await this.repository.listResources(query);
    return rows.map((row) => resourceView(row));
  }

  async createResource(input: unknown, actor: Actor, requestId: string | null): Promise<LearningResourceView> {
    const parsed = LearningResourceInputSchema.parse(input);
    if (!(await this.repository.roleExists(parsed.roleId))) throw new ManagementApiError('VALIDATION_ERROR');
    const lastCheckedAt = parsed.lastCheckedAt ? new Date(parsed.lastCheckedAt) : null;
    if (lastCheckedAt && lastCheckedAt.getTime() > this.now().getTime()) throw new ManagementApiError('VALIDATION_ERROR');
    await this.repository.createResource({
      resource: {
        id: parsed.id,
        roleId: parsed.roleId,
        title: parsed.title,
        url: parsed.url,
        provider: parsed.provider,
        level: parsed.level,
        estimatedMinutes: parsed.estimatedMinutes ?? null,
        lastCheckedAt: lastCheckedAt ? lastCheckedAt.toISOString() : null,
      },
      skillIds: parsed.skillIds,
      audit: this.auditEntry(actor, 'learning_resource.create', 'learning_resource', parsed.id, requestId, { roleId: parsed.roleId }),
    });
    const created = await this.repository.getResource(parsed.id);
    if (!created) throw new ManagementApiError('INTERNAL_ERROR');
    return resourceView(created);
  }

  async reviewResource(id: string, input: unknown, actor: Actor, requestId: string | null): Promise<LearningResourceView> {
    const parsed = LearningResourceReviewInputSchema.parse(input);
    const resource = await this.repository.getResource(id);
    if (!resource) throw new ManagementApiError('NOT_FOUND');
    if (parsed.decision === 'approve') {
      if (!resource.lastCheckedAt || Date.parse(`${String(resource.lastCheckedAt).slice(0, 10)}T00:00:00.000Z`) > this.now().getTime()) {
        throw new ManagementApiError('VALIDATION_ERROR');
      }
      if (!resource.url.startsWith('http')) throw new ManagementApiError('VALIDATION_ERROR');
    }
    await this.repository.reviewResource({
      id,
      decision: parsed.decision,
      note: parsed.note ?? null,
      reviewerId: actor.userId,
      audit: this.auditEntry(actor, 'learning_resource.review', 'learning_resource', id, requestId, { decision: parsed.decision }),
    });
    const updated = await this.repository.getResource(id);
    if (!updated) throw new ManagementApiError('INTERNAL_ERROR');
    return resourceView(updated);
  }

  // ------------------------------------------------------------ content releases

  async listContentReleases(query: { cursor?: string | undefined; limit: number; status?: 'draft' | 'published' | 'retired' | undefined }) {
    const page = PageQuerySchema.parse({ cursor: query.cursor, limit: query.limit });
    const rows = await this.repository.listReleases(
      { status: query.status },
      { limit: page.limit + 1, cursor: decodeCursor(page.cursor) },
    );
    const views = rows.slice(0, page.limit).map((row) => releaseView(row));
    const last = rows.length > page.limit ? rows[page.limit - 1] : null;
    return {
      items: views.map((view) => releaseSummary(view)),
      nextCursor: last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }

  async getContentRelease(id: string, actor: Actor): Promise<ContentReleaseView> {
    const row = await this.repository.getRelease(id);
    if (!row) throw new ManagementApiError('NOT_FOUND');
    if (actor.role !== 'admin' && row.status !== 'published') throw new ManagementApiError('NOT_FOUND');
    return releaseView(row);
  }

  async buildContentRelease(input: unknown, actor: Actor, requestId: string | null): Promise<ContentReleaseView> {
    const parsed = VERSION_BODY.parse(input);
    const roles = await this.repository.listRoles();
    const generatedAt = this.now();
    const payloadRoles = [];
    let totalItems = 0;
    for (const entry of roles) {
      const items = await this.repository.listReviewedKnowledge(entry.role.id);
      totalItems += items.length;
      const resources = await this.repository.listResources({ roleId: entry.role.id, reviewStatus: 'reviewed' });
      payloadRoles.push({
        roleId: entry.role.id,
        knowledgeVersion: entry.role.knowledgeVersion,
        rubricVersion: entry.role.rubricVersion,
        skills: entry.skills.map((skill) => ({ skillId: skill.skillId, name: skill.name, summary: skill.summary })),
        items: items.map((item) => {
          const view = knowledgeView(item);
          const { sources: _sources, ...rest } = view;
          return rest;
        }),
        resources: resources.map((row) => resourceView(row)),
      });
    }
    if (totalItems === 0) throw new ManagementApiError('VALIDATION_ERROR');
    const base = {
      schemaVersion: 1 as const,
      releaseVersion: parsed.version,
      generatedAt: generatedAt.toISOString(),
      roles: payloadRoles,
    };
    const contentHash = contentDigest(base);
    const manifest = ManagementReleaseManifestSchema.parse({ ...base, contentHash });
    const id = crypto.randomUUID();
    await this.repository.createRelease({
      id,
      version: parsed.version,
      contentHash,
      manifest: manifest as unknown as Record<string, unknown>,
      notes: parsed.notes ?? null,
      createdBy: actor.userId,
      audit: this.auditEntry(actor, 'content_release.create', 'content_release', id, requestId, {
        version: parsed.version,
        contentHash,
        itemCount: totalItems,
      }),
    });
    return this.getContentRelease(id, actor);
  }

  async changeReleaseState(
    id: string,
    input: unknown,
    to: 'published' | 'retired',
    actor: Actor,
    requestId: string | null,
  ): Promise<ContentReleaseView> {
    const parsed = z.object({ expectedVersion: z.string().trim().min(1).max(40) }).strict().parse(input);
    await this.repository.changeReleaseState({
      id,
      expectedVersion: parsed.expectedVersion,
      to,
      audit: this.auditEntry(actor, to === 'published' ? 'content_release.publish' : 'content_release.retire', 'content_release', id, requestId, {
        version: parsed.expectedVersion,
      }),
    });
    return this.getContentRelease(id, actor);
  }

  async latestReleaseForRole(roleId: string): Promise<ContentReleaseView> {
    const parsed = RoleIdSchema.parse(roleId);
    const releases = await this.repository.listPublishedReleases();
    const match = releases.find((row) => {
      const manifest = row.manifest as { roles?: { roleId?: string }[] };
      return Array.isArray(manifest.roles) && manifest.roles.some((role) => role.roleId === parsed);
    });
    if (!match) throw new ManagementApiError('NOT_FOUND');
    return releaseView(match);
  }

  // ------------------------------------------------------------ monitoring

  async metrics(query: unknown) {
    const parsed = MetricQuerySchema.parse(query);
    const rows = await this.repository.listMetricSnapshots(
      {
        roleId: parsed.roleId,
        windowStart: parsed.windowStart ? new Date(parsed.windowStart) : undefined,
        windowEnd: parsed.windowEnd ? new Date(parsed.windowEnd) : undefined,
      },
      { limit: parsed.limit + 1, cursor: decodeCursor(parsed.cursor) },
    );
    const views = rows.slice(0, parsed.limit).map((row) =>
      MetricSnapshotViewSchema.parse({
        id: row.id,
        scope: row.scope,
        roleId: row.roleId,
        windowStart: iso(row.windowStart)!,
        windowEnd: iso(row.windowEnd)!,
        evidenceKind: row.evidenceKind,
        dataSource: row.dataSource,
        applicableVersion: row.applicableVersion,
        interviewCount: row.interviewCount,
        completedInterviewCount: row.completedInterviewCount,
        sampleSize: row.sampleSize,
        metrics: row.metrics,
        measures: row.measures.map((measure) => ({
          name: measure.name,
          numerator: Number(measure.numerator),
          denominator: Number(measure.denominator),
          value: measure.value === null ? null : Number(measure.value),
          evidenceKind: measure.evidenceKind,
          source: measure.source,
          applicableVersion: measure.applicableVersion,
          windowStart: iso(measure.windowStart)!,
          windowEnd: iso(measure.windowEnd)!,
        })),
        capturedAt: iso(row.capturedAt)!,
      }),
    );
    const last = rows.length > parsed.limit ? rows[parsed.limit - 1] : null;
    return {
      items: views,
      nextCursor: last ? encodeCursor({ createdAt: last.capturedAt, id: last.id }) : null,
      insufficientData: views.length === 0,
    };
  }

  async alerts(query: unknown) {
    const parsed = MetricQuerySchema.extend({
      status: z.enum(['open', 'acknowledged', 'resolved']).optional(),
      severity: z.enum(['info', 'warning', 'critical']).optional(),
    }).parse(query);
    const rows = await this.repository.listAlerts(
      { status: parsed.status, severity: parsed.severity },
      { limit: parsed.limit + 1, cursor: decodeCursor(parsed.cursor) },
    );
    const views = rows.slice(0, parsed.limit).map((row) => AlertViewSchema.parse({
      id: row.id,
      severity: row.severity,
      source: row.source,
      code: row.code,
      message: row.message,
      status: row.status,
      interviewId: row.interviewId,
      runId: row.runId,
      experimentId: row.experimentId,
      createdAt: iso(row.createdAt)!,
      acknowledgedAt: iso(row.acknowledgedAt),
      resolvedAt: iso(row.resolvedAt),
    })) as AlertView[];
    const last = rows.length > parsed.limit ? rows[parsed.limit - 1] : null;
    return { items: views, nextCursor: last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
  }

  async feedback(query: unknown) {
    const parsed = MetricQuerySchema.extend({ status: z.enum(['open', 'triaged', 'resolved']).optional() }).parse(query);
    const rows = await this.repository.listFeedback(
      { status: parsed.status },
      { limit: parsed.limit + 1, cursor: decodeCursor(parsed.cursor) },
    );
    const views = rows.slice(0, parsed.limit).map((row) => FeedbackViewSchema.parse({
      id: row.id,
      userId: row.userId,
      category: row.category,
      rating: row.rating,
      message: row.message,
      status: row.status,
      adminNote: row.adminNote,
      createdAt: iso(row.createdAt)!,
      resolvedAt: iso(row.resolvedAt),
    })) as FeedbackView[];
    const last = rows.length > parsed.limit ? rows[parsed.limit - 1] : null;
    return { items: views, nextCursor: last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
  }

  async createFeedback(actor: Actor, input: unknown) {
    const parsed = FeedbackCreateInputSchema.parse(input);
    const id = await this.repository.createFeedback({
      userId: actor.userId,
      category: parsed.category,
      rating: parsed.rating ?? null,
      message: parsed.message ?? null,
    });
    return { id };
  }

  // ------------------------------------------------------------ datasets

  async listDatasets(query: unknown) {
    const parsed = MetricQuerySchema.extend({
      group: z.enum(['development', 'internal_validation', 'final_acceptance', 'scenario_branch']).optional(),
    }).parse(query);
    const rows = await this.repository.listDatasets(
      { roleId: parsed.roleId, group: parsed.group },
      { limit: parsed.limit + 1, cursor: decodeCursor(parsed.cursor) },
    );
    const views = rows.slice(0, parsed.limit).map((row) => this.datasetView(row));
    const last = rows.length > parsed.limit ? rows[parsed.limit - 1] : null;
    return { items: views, nextCursor: last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
  }

  private datasetView(row: {
    id: string;
    name: string;
    roleId: string;
    version: string;
    group: 'development' | 'internal_validation' | 'final_acceptance' | 'scenario_branch';
    status: 'draft' | 'frozen' | 'retired';
    itemCount: number;
    contentHash: string | null;
    frozenAt: Date | null;
    frozenBy: string | null;
    createdAt: Date;
  }): EvalDatasetView {
    return EvalDatasetViewSchema.parse({
      id: row.id,
      name: row.name,
      roleId: row.roleId,
      version: row.version,
      group: row.group,
      status: row.status,
      itemCount: row.itemCount,
      contentHash: row.contentHash,
      frozenAt: iso(row.frozenAt),
      frozenBy: row.frozenBy,
      createdAt: iso(row.createdAt)!,
    });
  }

  async getDataset(id: string) {
    const row = await this.repository.getDataset(id);
    if (!row) throw new ManagementApiError('NOT_FOUND');
    const cases = await this.repository.listCases(id);
    return {
      dataset: this.datasetView(row),
      cases: cases.map((entry) => this.caseView(entry)),
    };
  }

  private caseView(row: {
    id: string;
    datasetId: string;
    roleId: string;
    skillId: string | null;
    source: 'synthetic' | 'consented';
    sourceGroup: string | null;
    labelSource: 'expert' | 'model' | 'unlabeled';
    reviewStatus: 'draft' | 'reviewed';
    authorizationRef: string | null;
    input: Record<string, unknown>;
    expected: Record<string, unknown>;
    contentHash: string | null;
  }): EvalCaseView {
    return EvalCaseViewSchema.parse({
      id: row.id,
      datasetId: row.datasetId,
      roleId: row.roleId,
      skillId: row.skillId,
      source: row.source,
      sourceGroup: row.sourceGroup,
      labelSource: row.labelSource,
      reviewStatus: row.reviewStatus,
      authorizationRef: row.authorizationRef,
      input: row.input,
      expected: row.expected,
      contentHash: row.contentHash,
    });
  }

  async createDataset(input: unknown, actor: Actor, requestId: string | null): Promise<EvalDatasetView> {
    const parsed = EvalDatasetInputSchema.parse(input);
    if (!(await this.repository.roleExists(parsed.roleId))) throw new ManagementApiError('VALIDATION_ERROR');
    const id = crypto.randomUUID();
    await this.repository.createDataset({
      id,
      name: parsed.name,
      roleId: parsed.roleId,
      version: parsed.version,
      group: parsed.group,
      createdBy: actor.userId,
      audit: this.auditEntry(actor, 'eval_dataset.create', 'eval_dataset', id, requestId, {
        roleId: parsed.roleId,
        group: parsed.group,
      }),
    });
    const row = await this.repository.getDataset(id);
    if (!row) throw new ManagementApiError('INTERNAL_ERROR');
    return this.datasetView(row);
  }

  async importCases(datasetId: string, input: unknown, idempotencyKey: string | null, actor: Actor) {
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new ManagementApiError('VALIDATION_ERROR');
    }
    const parsed = EvalCaseImportSchema.parse(input);
    const cases = parsed.cases.map((entry) => ({
      id: entry.id,
      roleId: entry.roleId,
      skillId: entry.skillId ?? null,
      source: entry.source,
      sourceGroup: entry.sourceGroup ?? null,
      labelSource: entry.labelSource,
      authorizationRef: entry.authorizationRef ?? null,
      input: entry.input,
      expected: entry.expected,
      contentHash: contentDigest({ input: entry.input, expected: entry.expected }),
    }));
    return this.repository.importCases({
      datasetId,
      requestId: idempotencyKey,
      digest: contentDigest(cases),
      cases,
      auditor: actor.userId,
    });
  }

  async freezeDataset(id: string, input: unknown, actor: Actor, requestId: string | null): Promise<EvalDatasetView> {
    const parsed = DatasetFreezeInputSchema.parse(input);
    const cases = await this.repository.listCases(id);
    const dataset = await this.repository.getDataset(id);
    if (!dataset) throw new ManagementApiError('NOT_FOUND');
    const contentHash = contentDigest(
      cases.map((entry) => ({
        id: entry.id,
        roleId: entry.roleId,
        source: entry.source,
        sourceGroup: entry.sourceGroup,
        labelSource: entry.labelSource,
        input: entry.input,
        expected: entry.expected,
      })),
    );
    await this.repository.freezeDataset({
      id,
      expectedVersion: parsed.expectedVersion,
      contentHash,
      actorId: actor.userId,
      audit: this.auditEntry(actor, 'eval_dataset.freeze', 'eval_dataset', id, requestId, { contentHash }),
    });
    const row = await this.repository.getDataset(id);
    if (!row) throw new ManagementApiError('INTERNAL_ERROR');
    return this.datasetView(row);
  }

  // ------------------------------------------------------------ experiments

  private experimentView(row: {
    id: string;
    roleId: string;
    baselinePolicyVersion: string;
    candidatePolicyVersion: string;
    datasetId: string;
    datasetVersion: string;
    datasetDigest: string;
    configDigest: string;
    executionBudget: Record<string, unknown>;
    status: 'created' | 'running' | 'evaluated' | 'passed' | 'failed' | 'cancelled';
    thresholds: Record<string, number>;
    metrics: Record<string, unknown>;
    resultSummary: string | null;
    createdBy: string | null;
    createdAt: Date;
    startedAt: Date | null;
    evaluatedAt: Date | null;
  }): ExperimentView {
    return ExperimentViewSchema.parse({
      id: row.id,
      roleId: row.roleId,
      baselinePolicyVersion: row.baselinePolicyVersion,
      candidatePolicyVersion: row.candidatePolicyVersion,
      datasetId: row.datasetId,
      datasetVersion: row.datasetVersion,
      datasetDigest: row.datasetDigest,
      configDigest: row.configDigest,
      executionBudget: ExecutionBudgetSchema.parse(row.executionBudget),
      status: row.status,
      deploymentStatus: 'not_published',
      thresholds: row.thresholds,
      metrics: row.metrics,
      resultSummary: row.resultSummary,
      createdBy: row.createdBy,
      createdAt: iso(row.createdAt)!,
      startedAt: iso(row.startedAt),
      evaluatedAt: iso(row.evaluatedAt),
    });
  }

  async listExperiments(query: unknown) {
    const parsed = MetricQuerySchema.extend({
      status: z.enum(['created', 'running', 'evaluated', 'passed', 'failed', 'cancelled']).optional(),
    }).parse(query);
    const rows = await this.repository.listExperiments(
      { limit: parsed.limit + 1, cursor: decodeCursor(parsed.cursor) },
      { roleId: parsed.roleId, status: parsed.status },
    );
    const items = rows.slice(0, parsed.limit).map((row) => this.experimentView(row));
    const last = rows.length > parsed.limit ? rows[parsed.limit - 1] : null;
    return { items, nextCursor: last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
  }

  async createExperiment(input: unknown, actor: Actor, requestId: string | null): Promise<ExperimentView> {
    const parsed = ExperimentCreateInputSchema.parse(input);
    const dataset = await this.repository.getDataset(parsed.datasetId);
    if (!dataset) throw new ManagementApiError('NOT_FOUND');
    if (dataset.roleId !== parsed.roleId) throw new ManagementApiError('ROLE_FORBIDDEN');
    if (dataset.status !== 'frozen' || !dataset.contentHash) throw new ManagementApiError('VALIDATION_ERROR');
    const id = crypto.randomUUID();
    const configDigest = contentDigest({
      roleId: parsed.roleId,
      baseline: parsed.baselinePolicyVersion,
      candidate: parsed.candidatePolicyVersion,
      datasetId: dataset.id,
      datasetVersion: dataset.version,
      datasetDigest: dataset.contentHash,
      thresholds: parsed.thresholds,
      executionBudget: parsed.executionBudget,
    });
    await this.repository.createExperiment({
      id,
      roleId: parsed.roleId,
      baselinePolicyVersion: parsed.baselinePolicyVersion,
      candidatePolicyVersion: parsed.candidatePolicyVersion,
      dataset: { id: dataset.id, version: dataset.version, digest: dataset.contentHash },
      configDigest,
      thresholds: parsed.thresholds,
      executionBudget: parsed.executionBudget as unknown as Record<string, unknown>,
      createdBy: actor.userId,
      audit: this.auditEntry(actor, 'eval_experiment.create', 'eval_experiment', id, requestId, {
        datasetId: dataset.id,
        datasetVersion: dataset.version,
        configDigest,
      }),
    });
    return this.getExperiment(id);
  }

  async getExperiment(id: string): Promise<ExperimentView> {
    const row = await this.repository.getExperiment(id);
    if (!row) throw new ManagementApiError('NOT_FOUND');
    return this.experimentView(row);
  }

  async authorizeExperiment(id: string, input: unknown, actor: Actor, requestId: string | null): Promise<ExperimentExecutionView> {
    const parsed = ExperimentExecutionInputSchema.parse(input);
    const executionId = crypto.randomUUID();
    await this.repository.authorizeExperimentExecution({
      experimentId: id,
      executionId,
      budget: parsed.budget as unknown as Record<string, unknown>,
      actorId: actor.userId,
      audit: this.auditEntry(actor, 'eval_experiment.authorize', 'eval_experiment', id, requestId, {
        executionId,
        budget: parsed.budget,
      }),
    });
    const executions = await this.repository.listExecutions(id);
    const execution = executions.find((entry) => entry.id === executionId);
    if (!execution) throw new ManagementApiError('INTERNAL_ERROR');
    return ExperimentExecutionViewSchema.parse({
      id: execution.id,
      experimentId: execution.experimentId,
      kind: execution.kind,
      status: execution.status,
      budget: execution.budget,
      authorizedBy: execution.authorizedBy,
      authorizedAt: iso(execution.authorizedAt),
      usage: execution.usage,
      startedAt: iso(execution.startedAt),
      endedAt: iso(execution.endedAt),
      createdAt: iso(execution.createdAt)!,
    });
  }

  async cancelExperiment(id: string, reason: string, actor: Actor, requestId: string | null): Promise<ExperimentView> {
    await this.repository.cancelExperiment({
      id,
      actorId: actor.userId,
      reason,
      audit: this.auditEntry(actor, 'eval_experiment.cancel', 'eval_experiment', id, requestId, { reason }),
    });
    return this.getExperiment(id);
  }

  async experimentResults(id: string): Promise<ExperimentResultsView> {
    const experiment = await this.getExperiment(id);
    const rows = await this.repository.listExperimentResults(id);
    return ExperimentResultsViewSchema.parse({
      experimentId: experiment.id,
      status: experiment.status,
      deploymentStatus: 'not_published',
      metrics: experiment.metrics,
      thresholds: experiment.thresholds,
      caseResults: rows.map((row) =>
        ExperimentCaseResultViewSchema.parse({
          caseId: row.caseId,
          baselineScore: row.baselineScore === null ? null : Number(row.baselineScore),
          candidateScore: row.candidateScore === null ? null : Number(row.candidateScore),
          hit: row.hit,
          excluded: row.excluded,
          exclusionReason: row.exclusionReason,
          ranAt: iso(row.ranAt)!,
        }),
      ),
    });
  }

  async completeExecution(experimentId: string, executionId: string, input: unknown, requestId: string | null) {
    const parsed = ExperimentExecutionCompletionSchema.parse(input);
    if (new Set(parsed.caseResults.map((entry) => entry.caseId)).size !== parsed.caseResults.length) {
      throw new ManagementApiError('VALIDATION_ERROR');
    }
    await this.repository.completeExperimentExecution({
      experimentId,
      executionId,
      outcome: parsed.outcome,
      metrics: parsed.metrics,
      resultSummary: parsed.resultSummary ?? null,
      usage: parsed.usage,
      caseResults: parsed.caseResults.map((entry) => ({
        caseId: entry.caseId,
        baselineScore: entry.baselineScore,
        candidateScore: entry.candidateScore,
        hit: entry.hit ?? null,
        excluded: entry.excluded,
        exclusionReason: entry.exclusionReason ?? null,
        detail: entry.detail,
      })),
      audit: {
        actorId: null,
        actorRole: null,
        action: 'eval_experiment.execution.complete',
        targetType: 'eval_experiment',
        targetId: experimentId,
        outcome: 'success',
        requestId,
        detail: { executionId, outcome: parsed.outcome },
      },
    });
    return this.experimentResults(experimentId);
  }

  async audit(query: unknown) {
    const parsed = MetricQuerySchema.extend({
      actorId: z.string().trim().min(1).max(80).optional(),
      targetType: z.string().trim().min(1).max(80).optional(),
      action: z.string().trim().min(1).max(120).optional(),
    }).parse(query);
    const rows = await this.repository.listAudit(
      { actorId: parsed.actorId, targetType: parsed.targetType, action: parsed.action },
      { limit: parsed.limit + 1, cursor: decodeCursor(parsed.cursor) },
    );
    const items = rows.slice(0, parsed.limit).map((row) =>
      AuditLogViewSchema.parse({
        id: row.id,
        actorId: row.actorId,
        actorRole: row.actorRole,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        outcome: row.outcome,
        requestId: row.requestId,
        detail: row.detail,
        createdAt: iso(row.createdAt)!,
      }),
    ) as AuditLogView[];
    const last = rows.length > parsed.limit ? rows[parsed.limit - 1] : null;
    return { items, nextCursor: last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
  }

  /** Publication/rollback stays NOT_IMPLEMENTED until the release coordinator is accepted. */
  async rejectPublication(actor: Actor, action: string, targetId: string, requestId: string | null): Promise<never> {
    await this.repository.recordAudit({
      actorId: actor.userId,
      actorRole: actor.role,
      action,
      targetType: 'policy_version',
      targetId,
      outcome: 'failure',
      requestId,
      detail: { reason: 'release-coordinator-not-implemented' },
    });
    throw new ManagementApiError('NOT_IMPLEMENTED');
  }
}

export function mapRepositoryError(error: unknown): never {
  if (error instanceof ManagementRepositoryError) {
    throw new ManagementApiError(error.code);
  }
  throw error;
}
