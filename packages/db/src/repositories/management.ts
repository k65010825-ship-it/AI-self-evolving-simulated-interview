import { and, asc, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import * as schema from '../schema.ts';
import {
  alerts,
  auditLogs,
  authSessions,
  contentReleases,
  evalCases,
  evalDatasets,
  evalExperiments,
  experimentCaseResults,
  experimentExecutions,
  feedbackEntries,
  jobRoles,
  knowledgeItemSources,
  knowledgeItems,
  knowledgeReviews,
  knowledgeSources,
  learningResourceSkills,
  learningResources,
  metricMeasures,
  metricSnapshots,
  policyVersions,
  roleSkills,
  rubricCriteria,
  rubrics,
  users,
} from '../schema.ts';

/** Both postgres-js and the in-memory PGlite driver satisfy this structural type. */
export type ManagementDatabase = PgDatabase<any, typeof schema>;
type DbLike = Pick<ManagementDatabase, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

export type ManagementRepositoryCode = 'VALIDATION_ERROR' | 'NOT_FOUND' | 'VERSION_CONFLICT' | 'FORBIDDEN';

export class ManagementRepositoryError extends Error {
  constructor(readonly code: ManagementRepositoryCode) {
    super(code);
    this.name = 'ManagementRepositoryError';
  }
}

export interface PageCursor {
  createdAt: Date;
  id: string;
}

export interface PageQueryInput {
  limit: number;
  cursor: PageCursor | null;
}

function pageWhere(table: { createdAt: unknown; id: unknown }, cursor: PageCursor | null) {
  if (!cursor) return undefined;
  return sql`(${table.createdAt}, ${table.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id})`;
}

export interface AuditEntry {
  actorId: string | null;
  actorRole: 'student' | 'admin' | null;
  action: string;
  targetType: string;
  targetId: string | null;
  outcome: 'success' | 'failure';
  requestId: string | null;
  detail: Record<string, unknown>;
}

async function writeAudit(db: DbLike, entry: AuditEntry): Promise<void> {
  await db.insert(auditLogs).values({ id: crypto.randomUUID(), ...entry });
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userStatus: 'active' | 'disabled';
  email: string;
  displayName: string;
  accountRole: 'student' | 'admin';
}

export interface KnowledgeFilter {
  roleId?: string | undefined;
  skillId?: string | undefined;
  reviewStatus?: 'draft' | 'reviewed' | undefined;
}

export interface RubricCriterionRecord {
  criterionId: string;
  dimension: string | null;
  description: string;
  maxScore: number;
  weight: number;
  anchors: { score: number; description: string }[] | null;
  evidenceRule: Record<string, unknown> | null;
  verificationGoal: string | null;
}

export interface KnowledgeRecord {
  id: string;
  roleId: string;
  skillId: string;
  questionType: 'technical' | 'project' | 'scenario' | 'behavioral';
  difficulty: number;
  question: string;
  keyPoints: string[];
  version: string;
  contentHash: string | null;
  reviewStatus: 'draft' | 'reviewed';
  reviewedAt: Date | null;
  reviewedBy: string | null;
  updatedAt: Date;
  rubric: {
    id: string;
    version: string;
    contentHash: string | null;
    reviewStatus: 'draft' | 'reviewed';
    criteria: RubricCriterionRecord[];
  };
  sources: {
    id: string;
    title: string;
    url: string | null;
    owner: string;
    licenseNote: string;
    retrievedAt: string | null;
    lastCheckedAt: string | null;
    verificationStatus: 'draft' | 'pending' | 'content-checked';
  }[];
}

function timestampOnly(value: Date | string | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return `${value}T00:00:00.000Z`;
}

export class ManagementRepository {
  constructor(private readonly db: ManagementDatabase) {}

  private tx<T>(run: (db: DbLike) => Promise<T>): Promise<T> {
    return this.db.transaction((transaction) => run(transaction as unknown as DbLike));
  }

  // ------------------------------------------------------------ auth

  async findUserByEmail(email: string) {
    const rows = await this.db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
    return rows[0] ?? null;
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    familyId: string;
    expiresAt: Date;
    userAgent: string | null;
    rotatedFromId?: string;
  }): Promise<string> {
    const id = crypto.randomUUID();
    await this.db.insert(authSessions).values({
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      familyId: input.familyId,
      expiresAt: input.expiresAt,
      userAgent: input.userAgent,
      rotatedFromId: input.rotatedFromId ?? null,
    });
    return id;
  }

  async touchLogin(userId: string, at: Date): Promise<void> {
    await this.db.update(users).set({ lastLoginAt: at, updatedAt: at }).where(eq(users.id, userId));
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const rows = await this.db
      .select({
        id: authSessions.id,
        userId: authSessions.userId,
        tokenHash: authSessions.tokenHash,
        familyId: authSessions.familyId,
        expiresAt: authSessions.expiresAt,
        revokedAt: authSessions.revokedAt,
        userStatus: users.status,
        email: users.email,
        displayName: users.displayName,
        accountRole: users.accountRole,
      })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(eq(authSessions.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  }

  async rotateSession(input: {
    previousId: string;
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    userAgent: string | null;
  }): Promise<string> {
    return this.tx(async (db) => {
      const revoked = await db
        .update(authSessions)
        .set({ revokedAt: new Date(), revokedReason: 'rotated' })
        .where(and(eq(authSessions.id, input.previousId), eq(authSessions.userId, input.userId), sql`${authSessions.revokedAt} is null`))
        .returning({ id: authSessions.id });
      if (revoked.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const id = crypto.randomUUID();
      await db.insert(authSessions).values({
        id,
        userId: input.userId,
        tokenHash: input.tokenHash,
        familyId: input.familyId,
        expiresAt: input.expiresAt,
        userAgent: input.userAgent,
        rotatedFromId: input.previousId,
      });
      return id;
    });
  }

  async revokeFamily(familyId: string, reason: string): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ revokedAt: new Date(), revokedReason: reason })
      .where(and(eq(authSessions.familyId, familyId), sql`${authSessions.revokedAt} is null`));
  }

  // ------------------------------------------------------------ roles

  async listRoles() {
    const roles = await this.db.select().from(jobRoles).orderBy(asc(jobRoles.sortOrder), asc(jobRoles.id));
    const skills = await this.db.select().from(roleSkills).orderBy(asc(roleSkills.sortOrder), asc(roleSkills.skillId));
    const counts = await this.db
      .select({
        roleId: knowledgeItems.roleId,
        reviewStatus: knowledgeItems.reviewStatus,
        value: sql<number>`count(*)::int`,
      })
      .from(knowledgeItems)
      .groupBy(knowledgeItems.roleId, knowledgeItems.reviewStatus);
    return roles.map((role) => ({
      role,
      skills: skills.filter((skill) => skill.roleId === role.id),
      reviewed: counts.find((entry) => entry.roleId === role.id && entry.reviewStatus === 'reviewed')?.value ?? 0,
      draft: counts.find((entry) => entry.roleId === role.id && entry.reviewStatus === 'draft')?.value ?? 0,
    }));
  }

  async roleExists(roleId: string): Promise<boolean> {
    const rows = await this.db.select({ id: jobRoles.id }).from(jobRoles).where(eq(jobRoles.id, roleId)).limit(1);
    return rows.length > 0;
  }

  async skillExists(roleId: string, skillId: string): Promise<boolean> {
    const rows = await this.db
      .select({ skillId: roleSkills.skillId })
      .from(roleSkills)
      .where(and(eq(roleSkills.roleId, roleId), eq(roleSkills.skillId, skillId)))
      .limit(1);
    return rows.length > 0;
  }

  // ------------------------------------------------------------ sources

  async listSources() {
    return this.db.select().from(knowledgeSources).orderBy(desc(knowledgeSources.updatedAt), asc(knowledgeSources.id));
  }

  async listKnowledgeReviews(itemId: string, rubricId: string) {
    return this.db
      .select()
      .from(knowledgeReviews)
      .where(
        or(
          and(eq(knowledgeReviews.targetType, 'knowledge_item'), eq(knowledgeReviews.targetId, itemId)),
          and(eq(knowledgeReviews.targetType, 'rubric'), eq(knowledgeReviews.targetId, rubricId)),
        ),
      )
      .orderBy(desc(knowledgeReviews.createdAt), desc(knowledgeReviews.id))
      .limit(100);
  }

  async getSource(id: string) {
    const rows = await this.db.select().from(knowledgeSources).where(eq(knowledgeSources.id, id)).limit(1);
    return rows[0] ?? null;
  }

  async createSource(input: {
    id: string;
    title: string;
    url: string | null;
    owner: string;
    licenseNote: string;
    retrievedAt: string | null;
    lastCheckedAt: string | null;
    verificationStatus: 'draft' | 'pending' | 'content-checked';
  }): Promise<void> {
    const existing = await this.getSource(input.id);
    if (existing) throw new ManagementRepositoryError('VERSION_CONFLICT');
    await this.db.insert(knowledgeSources).values(input);
  }

  // ------------------------------------------------------------ knowledge

  async listKnowledge(filter: KnowledgeFilter, page: PageQueryInput): Promise<KnowledgeRecord[]> {
    const predicates = [];
    if (filter.roleId) predicates.push(eq(knowledgeItems.roleId, filter.roleId));
    if (filter.skillId) predicates.push(eq(knowledgeItems.skillId, filter.skillId));
    if (filter.reviewStatus) predicates.push(eq(knowledgeItems.reviewStatus, filter.reviewStatus));
    const cursor = pageWhere({ createdAt: knowledgeItems.updatedAt, id: knowledgeItems.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    const rows = await this.db
      .select()
      .from(knowledgeItems)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(knowledgeItems.updatedAt), desc(knowledgeItems.id))
      .limit(page.limit);
    return this.hydrate(rows);
  }

  async listReviews(cursor: PageCursor | null, limit: number) {
    const cursorWhere = pageWhere({ createdAt: knowledgeReviews.createdAt, id: knowledgeReviews.id }, cursor);
    return this.db
      .select()
      .from(knowledgeReviews)
      .where(cursorWhere)
      .orderBy(desc(knowledgeReviews.createdAt), desc(knowledgeReviews.id))
      .limit(limit);
  }

  async getKnowledge(id: string): Promise<KnowledgeRecord | null> {
    const rows = await this.db.select().from(knowledgeItems).where(eq(knowledgeItems.id, id)).limit(1);
    if (rows.length === 0) return null;
    const [record] = await this.hydrate(rows);
    return record ?? null;
  }

  private async hydrate(rows: (typeof knowledgeItems.$inferSelect)[]): Promise<KnowledgeRecord[]> {
    if (rows.length === 0) return [];
    const itemIds = rows.map((row) => row.id);
    const rubricIds = [...new Set(rows.map((row) => row.rubricId))];
    const links = await this.db
      .select({ knowledgeItemId: knowledgeItemSources.knowledgeItemId, source: knowledgeSources })
      .from(knowledgeItemSources)
      .innerJoin(knowledgeSources, eq(knowledgeSources.id, knowledgeItemSources.sourceId))
      .where(inArray(knowledgeItemSources.knowledgeItemId, itemIds));
    const rubricRows = await this.db.select().from(rubrics).where(inArray(rubrics.id, rubricIds));
    const criteriaRows = await this.db
      .select()
      .from(rubricCriteria)
      .where(inArray(rubricCriteria.rubricId, rubricIds))
      .orderBy(asc(rubricCriteria.sortOrder));
    return rows.map((row) => {
      const rubric = rubricRows.find((entry) => entry.id === row.rubricId);
      if (!rubric) throw new ManagementRepositoryError('VALIDATION_ERROR');
      return {
        id: row.id,
        roleId: row.roleId,
        skillId: row.skillId,
        questionType: row.questionType,
        difficulty: row.difficulty,
        question: row.question,
        keyPoints: row.keyPoints,
        version: row.version,
        contentHash: row.contentHash,
        reviewStatus: row.reviewStatus,
        reviewedAt: row.reviewedAt,
        reviewedBy: row.reviewedBy,
        updatedAt: row.updatedAt,
        rubric: {
          id: rubric.id,
          version: rubric.version,
          contentHash: rubric.contentHash,
          reviewStatus: rubric.reviewStatus,
          criteria: criteriaRows
            .filter((entry) => entry.rubricId === rubric.id)
            .map((entry) => ({
              criterionId: entry.criterionId,
              dimension: entry.dimension,
              description: entry.description,
              maxScore: Number(entry.maxScore),
              weight: Number(entry.weight),
              anchors: (entry.anchors as { score: number; description: string }[] | null) ?? null,
              evidenceRule: entry.evidenceRule ?? null,
              verificationGoal: entry.verificationGoal,
            })),
        },
        sources: links
          .filter((link) => link.knowledgeItemId === row.id)
          .map((link) => ({
            id: link.source.id,
            title: link.source.title,
            url: link.source.url,
            owner: link.source.owner,
            licenseNote: link.source.licenseNote,
            retrievedAt: timestampOnly(link.source.retrievedAt),
            lastCheckedAt: timestampOnly(link.source.lastCheckedAt),
            verificationStatus: link.source.verificationStatus,
          })),
      };
    });
  }

  async createKnowledge(input: {
    item: {
      id: string;
      roleId: string;
      skillId: string;
      questionType: 'technical' | 'project' | 'scenario' | 'behavioral';
      difficulty: number;
      question: string;
      keyPoints: string[];
      version: string;
      contentHash: string;
    };
    rubric: {
      id: string;
      version: string;
      contentHash: string;
      criteria: RubricCriterionRecord[];
    };
    sourceIds: string[];
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const existing = await db.select({ id: knowledgeItems.id }).from(knowledgeItems).where(eq(knowledgeItems.id, input.item.id)).limit(1);
      if (existing.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const rubricRow = await db.select({ id: rubrics.id }).from(rubrics).where(eq(rubrics.id, input.rubric.id)).limit(1);
      if (rubricRow.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const sources = await db
        .select({ id: knowledgeSources.id })
        .from(knowledgeSources)
        .where(inArray(knowledgeSources.id, input.sourceIds));
      if (sources.length !== new Set(input.sourceIds).size) throw new ManagementRepositoryError('VALIDATION_ERROR');
      await db.insert(rubrics).values({
        id: input.rubric.id,
        roleId: input.item.roleId,
        skillId: input.item.skillId,
        questionType: input.item.questionType,
        version: input.rubric.version,
        contentHash: input.rubric.contentHash,
        reviewStatus: 'draft',
      });
      await this.insertCriteria(db, input.rubric.id, input.rubric.criteria);
      await db.insert(knowledgeItems).values({
        id: input.item.id,
        roleId: input.item.roleId,
        skillId: input.item.skillId,
        questionType: input.item.questionType,
        difficulty: input.item.difficulty,
        question: input.item.question,
        keyPoints: input.item.keyPoints,
        rubricId: input.rubric.id,
        version: input.item.version,
        contentHash: input.item.contentHash,
        reviewStatus: 'draft',
      });
      await db
        .insert(knowledgeItemSources)
        .values(input.sourceIds.map((sourceId) => ({ knowledgeItemId: input.item.id, sourceId })));
      await writeAudit(db, input.audit);
    });
  }

  private async insertCriteria(db: DbLike, rubricId: string, criteria: RubricCriterionRecord[]): Promise<void> {
    await db.insert(rubricCriteria).values(
      criteria.map((criterion, index) => ({
        rubricId,
        criterionId: criterion.criterionId,
        dimension: criterion.dimension,
        description: criterion.description,
        maxScore: criterion.maxScore.toFixed(2),
        weight: criterion.weight.toFixed(4),
        anchors: criterion.anchors ?? null,
        evidenceRule: criterion.evidenceRule ?? null,
        verificationGoal: criterion.verificationGoal,
        sortOrder: index,
      })),
    );
  }

  async updateKnowledge(input: {
    id: string;
    expectedVersion: string;
    item: {
      version: string;
      difficulty: number;
      question: string;
      keyPoints: string[];
      contentHash: string;
    };
    rubric?: { id: string; version: string; contentHash: string; criteria: RubricCriterionRecord[] };
    sourceIds?: string[];
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const current = await db.select().from(knowledgeItems).where(eq(knowledgeItems.id, input.id)).limit(1);
      const row = current[0];
      if (!row) throw new ManagementRepositoryError('NOT_FOUND');
      if (row.version !== input.expectedVersion) throw new ManagementRepositoryError('VERSION_CONFLICT');
      if (input.sourceIds) {
        const sources = await db
          .select({ id: knowledgeSources.id })
          .from(knowledgeSources)
          .where(inArray(knowledgeSources.id, input.sourceIds));
        if (sources.length !== new Set(input.sourceIds).size) throw new ManagementRepositoryError('VALIDATION_ERROR');
        await db.delete(knowledgeItemSources).where(eq(knowledgeItemSources.knowledgeItemId, input.id));
        await db
          .insert(knowledgeItemSources)
          .values(input.sourceIds.map((sourceId) => ({ knowledgeItemId: input.id, sourceId })));
      }
      let rubricId = row.rubricId;
      if (input.rubric) {
        const rubricExists = await db.select({ id: rubrics.id }).from(rubrics).where(eq(rubrics.id, input.rubric.id)).limit(1);
        if (input.rubric.id === row.rubricId) {
          await db
            .update(rubrics)
            .set({
              version: input.rubric.version,
              contentHash: input.rubric.contentHash,
              reviewStatus: 'draft',
              updatedAt: new Date(),
            })
            .where(eq(rubrics.id, row.rubricId));
          await db.delete(rubricCriteria).where(eq(rubricCriteria.rubricId, row.rubricId));
          await this.insertCriteria(db, row.rubricId, input.rubric.criteria);
        } else {
          if (rubricExists.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
          rubricId = input.rubric.id;
          await db.insert(rubrics).values({
            id: input.rubric.id,
            roleId: row.roleId,
            skillId: row.skillId,
            questionType: row.questionType,
            version: input.rubric.version,
            contentHash: input.rubric.contentHash,
            reviewStatus: 'draft',
          });
          await this.insertCriteria(db, input.rubric.id, input.rubric.criteria);
        }
      }
      const updated = await db
        .update(knowledgeItems)
        .set({
          difficulty: input.item.difficulty,
          question: input.item.question,
          keyPoints: input.item.keyPoints,
          version: input.item.version,
          contentHash: input.item.contentHash,
          rubricId,
          reviewStatus: 'draft',
          reviewedAt: null,
          reviewedBy: null,
          updatedAt: new Date(),
        })
        .where(and(eq(knowledgeItems.id, input.id), eq(knowledgeItems.version, input.expectedVersion)))
        .returning({ id: knowledgeItems.id });
      if (updated.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await writeAudit(db, input.audit);
    });
  }

  async reviewKnowledge(input: {
    id: string;
    decision: 'approve' | 'reject' | 'deprecate';
    expectedVersion: string;
    contentHash: string;
    reviewerId: string;
    note: string | null;
    itemToStatus: 'draft' | 'reviewed';
    rubricToStatus: 'draft' | 'reviewed';
    rubricContentHash: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const current = await db.select().from(knowledgeItems).where(eq(knowledgeItems.id, input.id)).limit(1);
      const row = current[0];
      if (!row) throw new ManagementRepositoryError('NOT_FOUND');
      if (row.version !== input.expectedVersion) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const fromStatus = row.reviewStatus;
      const now = new Date();
      if (input.decision !== 'reject') {
        const updated = await db
          .update(knowledgeItems)
          .set({
            reviewStatus: input.itemToStatus,
            contentHash: input.contentHash,
            reviewedAt: input.itemToStatus === 'reviewed' ? now : null,
            reviewedBy: input.itemToStatus === 'reviewed' ? input.reviewerId : null,
            updatedAt: now,
          })
          .where(and(eq(knowledgeItems.id, input.id), eq(knowledgeItems.version, input.expectedVersion)))
          .returning({ id: knowledgeItems.id });
        if (updated.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
        await db
          .update(rubrics)
          .set({ reviewStatus: input.rubricToStatus, contentHash: input.rubricContentHash, updatedAt: now })
          .where(eq(rubrics.id, row.rubricId));
      }
      await db.insert(knowledgeReviews).values([
        {
          id: crypto.randomUUID(),
          targetType: 'knowledge_item',
          targetId: input.id,
          version: input.expectedVersion,
          contentHash: input.contentHash,
          decision: input.decision,
          fromStatus,
          toStatus: input.itemToStatus,
          reviewerId: input.reviewerId,
          note: input.note,
        },
        {
          id: crypto.randomUUID(),
          targetType: 'rubric',
          targetId: row.rubricId,
          version: input.expectedVersion,
          contentHash: input.rubricContentHash,
          decision: input.decision,
          fromStatus: fromStatus === 'reviewed' ? 'reviewed' : 'draft',
          toStatus: input.rubricToStatus,
          reviewerId: input.reviewerId,
          note: input.note,
        },
      ]);
      await writeAudit(db, input.audit);
    });
  }

  async listReviewedKnowledge(roleId?: string) {
    const predicates = [eq(knowledgeItems.reviewStatus, 'reviewed')];
    if (roleId) predicates.push(eq(knowledgeItems.roleId, roleId));
    const rows = await this.db
      .select()
      .from(knowledgeItems)
      .where(and(...predicates))
      .orderBy(asc(knowledgeItems.roleId), asc(knowledgeItems.skillId), asc(knowledgeItems.id));
    return this.hydrate(rows);
  }

  // ------------------------------------------------------------ resources

  async listResources(filter: { roleId?: string | undefined; reviewStatus?: 'draft' | 'reviewed' | undefined }) {
    const predicates = [];
    if (filter.roleId) predicates.push(eq(learningResources.roleId, filter.roleId));
    if (filter.reviewStatus) predicates.push(eq(learningResources.reviewStatus, filter.reviewStatus));
    const rows = await this.db
      .select()
      .from(learningResources)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(learningResources.updatedAt), asc(learningResources.id));
    return this.hydrateResources(rows);
  }

  async getResource(id: string) {
    const rows = await this.db.select().from(learningResources).where(eq(learningResources.id, id)).limit(1);
    if (rows.length === 0) return null;
    const [resource] = await this.hydrateResources(rows);
    return resource ?? null;
  }

  private async hydrateResources(rows: (typeof learningResources.$inferSelect)[]) {
    if (rows.length === 0) return [];
    const links = await this.db
      .select()
      .from(learningResourceSkills)
      .where(inArray(learningResourceSkills.resourceId, rows.map((row) => row.id)));
    return rows.map((row) => ({
      ...row,
      skillIds: links.filter((link) => link.resourceId === row.id).map((link) => link.skillId),
    }));
  }

  async createResource(input: {
    resource: {
      id: string;
      roleId: string;
      title: string;
      url: string;
      provider: string;
      level: 'intro' | 'intermediate' | 'advanced';
      estimatedMinutes: number | null;
      lastCheckedAt: string | null;
    };
    skillIds: string[];
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const existing = await db.select({ id: learningResources.id }).from(learningResources).where(eq(learningResources.id, input.resource.id)).limit(1);
      if (existing.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const skills = await db
        .select({ skillId: roleSkills.skillId })
        .from(roleSkills)
        .where(and(eq(roleSkills.roleId, input.resource.roleId), inArray(roleSkills.skillId, input.skillIds)));
      if (skills.length !== new Set(input.skillIds).size) throw new ManagementRepositoryError('VALIDATION_ERROR');
      await db.insert(learningResources).values({ ...input.resource, reviewStatus: 'draft', availability: 'available' });
      await db
        .insert(learningResourceSkills)
        .values(input.skillIds.map((skillId) => ({ resourceId: input.resource.id, roleId: input.resource.roleId, skillId })));
      await writeAudit(db, input.audit);
    });
  }

  async reviewResource(input: {
    id: string;
    decision: 'approve' | 'reject';
    note: string | null;
    reviewerId: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const rows = await db.select().from(learningResources).where(eq(learningResources.id, input.id)).limit(1);
      const row = rows[0];
      if (!row) throw new ManagementRepositoryError('NOT_FOUND');
      if (row.reviewStatus === 'reviewed' && input.decision === 'approve') throw new ManagementRepositoryError('VERSION_CONFLICT');
      await db
        .update(learningResources)
        .set({
          reviewStatus: input.decision === 'approve' ? 'reviewed' : row.reviewStatus,
          availability: input.decision === 'approve' ? 'available' : 'unavailable',
          updatedAt: new Date(),
        })
        .where(eq(learningResources.id, input.id));
      await writeAudit(db, input.audit);
    });
  }

  // ------------------------------------------------------------ content releases

  async listReleases(filter: { status?: 'draft' | 'published' | 'retired' | undefined }, page: PageQueryInput) {
    const predicates = [];
    if (filter.status) predicates.push(eq(contentReleases.status, filter.status));
    const cursor = pageWhere({ createdAt: contentReleases.createdAt, id: contentReleases.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    return this.db
      .select()
      .from(contentReleases)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(contentReleases.createdAt), desc(contentReleases.id))
      .limit(page.limit);
  }

  async getRelease(id: string) {
    const rows = await this.db.select().from(contentReleases).where(eq(contentReleases.id, id)).limit(1);
    return rows[0] ?? null;
  }

  async listPublishedReleases(limit = 50) {
    return this.db
      .select()
      .from(contentReleases)
      .where(eq(contentReleases.status, 'published'))
      .orderBy(desc(contentReleases.publishedAt), desc(contentReleases.id))
      .limit(limit);
  }

  async createRelease(input: {
    id: string;
    version: string;
    contentHash: string;
    manifest: Record<string, unknown>;
    notes: string | null;
    createdBy: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const existing = await db.select({ id: contentReleases.id }).from(contentReleases).where(eq(contentReleases.id, input.id)).limit(1);
      if (existing.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const versionTaken = await db
        .select({ id: contentReleases.id })
        .from(contentReleases)
        .where(eq(contentReleases.version, input.version))
        .limit(1);
      if (versionTaken.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await db.insert(contentReleases).values({
        id: input.id,
        version: input.version,
        contentHash: input.contentHash,
        manifest: input.manifest,
        notes: input.notes,
        createdBy: input.createdBy,
        status: 'draft',
      });
      await writeAudit(db, input.audit);
    });
  }

  async changeReleaseState(input: {
    id: string;
    expectedVersion: string;
    to: 'published' | 'retired';
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const rows = await db.select().from(contentReleases).where(eq(contentReleases.id, input.id)).limit(1);
      const row = rows[0];
      if (!row) throw new ManagementRepositoryError('NOT_FOUND');
      if (row.version !== input.expectedVersion) throw new ManagementRepositoryError('VERSION_CONFLICT');
      if (input.to === 'published' && row.status !== 'draft') throw new ManagementRepositoryError('VERSION_CONFLICT');
      if (input.to === 'retired' && row.status !== 'published') throw new ManagementRepositoryError('VERSION_CONFLICT');
      const at = new Date();
      const updated = await db
        .update(contentReleases)
        .set({
          status: input.to,
          publishedAt: input.to === 'published' ? at : null,
          updatedAt: at,
        })
        .where(
          and(
            eq(contentReleases.id, input.id),
            eq(contentReleases.version, input.expectedVersion),
            eq(contentReleases.status, input.to === 'published' ? 'draft' : 'published'),
          ),
        )
        .returning({ id: contentReleases.id });
      if (updated.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await writeAudit(db, input.audit);
    });
  }

  // ------------------------------------------------------------ monitoring

  async listMetricSnapshots(
    filter: { roleId?: string | undefined; windowStart?: Date | undefined; windowEnd?: Date | undefined },
    page: PageQueryInput,
  ) {
    const predicates = [];
    if (filter.roleId) predicates.push(eq(metricSnapshots.roleId, filter.roleId));
    if (filter.windowStart) predicates.push(gte(metricSnapshots.windowEnd, filter.windowStart));
    if (filter.windowEnd) predicates.push(lte(metricSnapshots.windowStart, filter.windowEnd));
    const cursor = pageWhere({ createdAt: metricSnapshots.capturedAt, id: metricSnapshots.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    const snapshots = await this.db
      .select()
      .from(metricSnapshots)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(metricSnapshots.capturedAt), desc(metricSnapshots.id))
      .limit(page.limit);
    if (snapshots.length === 0) return [];
    const measures = await this.db
      .select()
      .from(metricMeasures)
      .where(inArray(metricMeasures.snapshotId, snapshots.map((snapshot) => snapshot.id)));
    return snapshots.map((snapshot) => ({
      ...snapshot,
      measures: measures.filter((measure) => measure.snapshotId === snapshot.id),
    }));
  }

  async listAlerts(filter: { status?: 'open' | 'acknowledged' | 'resolved' | undefined; severity?: 'info' | 'warning' | 'critical' | undefined }, page: PageQueryInput) {
    const predicates = [];
    if (filter.status) predicates.push(eq(alerts.status, filter.status));
    if (filter.severity) predicates.push(eq(alerts.severity, filter.severity));
    const cursor = pageWhere({ createdAt: alerts.createdAt, id: alerts.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    return this.db
      .select()
      .from(alerts)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(alerts.createdAt), desc(alerts.id))
      .limit(page.limit);
  }

  async listFeedback(filter: { status?: 'open' | 'triaged' | 'resolved' | undefined }, page: PageQueryInput) {
    const predicates = [];
    if (filter.status) predicates.push(eq(feedbackEntries.status, filter.status));
    const cursor = pageWhere({ createdAt: feedbackEntries.createdAt, id: feedbackEntries.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    return this.db
      .select()
      .from(feedbackEntries)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(feedbackEntries.createdAt), desc(feedbackEntries.id))
      .limit(page.limit);
  }

  async createFeedback(input: {
    userId: string;
    category: 'question_quality' | 'report_accuracy' | 'audio_quality' | 'agent_behavior' | 'other';
    rating: number | null;
    message: string | null;
  }): Promise<string> {
    const id = crypto.randomUUID();
    await this.db.insert(feedbackEntries).values({ id, ...input });
    return id;
  }

  // ------------------------------------------------------------ datasets

  async listDatasets(
    filter: { roleId?: string | undefined; group?: 'development' | 'internal_validation' | 'final_acceptance' | 'scenario_branch' | undefined },
    page: PageQueryInput,
  ) {
    const predicates = [];
    if (filter.roleId) predicates.push(eq(evalDatasets.roleId, filter.roleId));
    if (filter.group) predicates.push(eq(evalDatasets.group, filter.group));
    const cursor = pageWhere({ createdAt: evalDatasets.createdAt, id: evalDatasets.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    return this.db
      .select()
      .from(evalDatasets)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(evalDatasets.createdAt), desc(evalDatasets.id))
      .limit(page.limit);
  }

  async getDataset(id: string) {
    const rows = await this.db.select().from(evalDatasets).where(eq(evalDatasets.id, id)).limit(1);
    return rows[0] ?? null;
  }

  async createDataset(input: {
    id: string;
    name: string;
    roleId: string;
    version: string;
    group: 'development' | 'internal_validation' | 'final_acceptance' | 'scenario_branch';
    createdBy: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const existing = await db
        .select({ id: evalDatasets.id })
        .from(evalDatasets)
        .where(and(eq(evalDatasets.roleId, input.roleId), eq(evalDatasets.name, input.name), eq(evalDatasets.version, input.version)))
        .limit(1);
      if (existing.length) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await db.insert(evalDatasets).values({
        id: input.id,
        name: input.name,
        roleId: input.roleId,
        version: input.version,
        group: input.group,
      });
      await writeAudit(db, input.audit);
    });
  }

  async importCases(input: {
    datasetId: string;
    requestId: string;
    digest: string;
    cases: {
      id: string;
      roleId: string;
      skillId: string | null;
      source: 'synthetic' | 'consented';
      sourceGroup: string | null;
      labelSource: 'expert' | 'model' | 'unlabeled';
      authorizationRef: string | null;
      input: Record<string, unknown>;
      expected: Record<string, unknown>;
      contentHash: string;
    }[];
    auditor: string;
  }): Promise<{ inserted: number; replayed: boolean }> {
    return this.tx(async (db) => {
      const rows = await db.select().from(evalDatasets).where(eq(evalDatasets.id, input.datasetId)).limit(1);
      const dataset = rows[0];
      if (!dataset) throw new ManagementRepositoryError('NOT_FOUND');
      if (dataset.status !== 'draft') throw new ManagementRepositoryError('VERSION_CONFLICT');
      const repeated = await db
        .select({ detail: auditLogs.detail })
        .from(auditLogs)
        .where(and(eq(auditLogs.requestId, input.requestId), eq(auditLogs.action, 'dataset.cases.import')))
        .limit(1);
      if (repeated.length > 0) {
        const prior = repeated[0]?.detail as { digest?: unknown; inserted?: unknown } | undefined;
        if (prior?.digest !== input.digest) throw new ManagementRepositoryError('VERSION_CONFLICT');
        return { inserted: typeof prior.inserted === 'number' ? prior.inserted : 0, replayed: true };
      }
      if (input.cases.some((entry) => entry.roleId !== dataset.roleId)) throw new ManagementRepositoryError('VALIDATION_ERROR');
      const sourceGroups = [...new Set(input.cases.map((entry) => entry.sourceGroup).filter((group): group is string => !!group))];
      if (sourceGroups.length > 0) {
        const conflicting = await db
          .select({ group: evalDatasets.group, sourceGroup: evalCases.sourceGroup })
          .from(evalCases)
          .innerJoin(evalDatasets, eq(evalDatasets.id, evalCases.datasetId))
          .where(and(inArray(evalCases.sourceGroup, sourceGroups), sql`${evalDatasets.id} <> ${input.datasetId}`));
        if (conflicting.some((entry) => entry.group !== dataset.group)) throw new ManagementRepositoryError('VALIDATION_ERROR');
      }
      const existing = await db
        .select({ id: evalCases.id })
        .from(evalCases)
        .where(inArray(evalCases.id, input.cases.map((entry) => entry.id)));
      if (existing.length > 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await db.insert(evalCases).values(
        input.cases.map((entry) => ({
          ...entry,
          datasetId: input.datasetId,
          reviewStatus: 'draft' as const,
        })),
      );
      await db
        .update(evalDatasets)
        .set({ itemCount: dataset.itemCount + input.cases.length, updatedAt: new Date() })
        .where(eq(evalDatasets.id, input.datasetId));
      await writeAudit(db, {
        actorId: input.auditor,
        actorRole: 'admin',
        action: 'dataset.cases.import',
        targetType: 'eval_dataset',
        targetId: input.datasetId,
        outcome: 'success',
        requestId: input.requestId,
        detail: { digest: input.digest, inserted: input.cases.length },
      });
      return { inserted: input.cases.length, replayed: false };
    });
  }

  async listCases(datasetId: string) {
    return this.db.select().from(evalCases).where(eq(evalCases.datasetId, datasetId)).orderBy(asc(evalCases.id));
  }

  async freezeDataset(input: {
    id: string;
    expectedVersion: string;
    contentHash: string;
    actorId: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const rows = await db.select().from(evalDatasets).where(eq(evalDatasets.id, input.id)).limit(1);
      const row = rows[0];
      if (!row) throw new ManagementRepositoryError('NOT_FOUND');
      if (row.version !== input.expectedVersion) throw new ManagementRepositoryError('VERSION_CONFLICT');
      if (row.status !== 'draft') throw new ManagementRepositoryError('VERSION_CONFLICT');
      const cases = await db.select({ id: evalCases.id }).from(evalCases).where(eq(evalCases.datasetId, input.id));
      if (cases.length === 0) throw new ManagementRepositoryError('VALIDATION_ERROR');
      const updated = await db
        .update(evalDatasets)
        .set({
          status: 'frozen',
          frozenAt: new Date(),
          frozenBy: input.actorId,
          contentHash: input.contentHash,
          itemCount: cases.length,
          updatedAt: new Date(),
        })
        .where(and(eq(evalDatasets.id, input.id), eq(evalDatasets.version, input.expectedVersion), eq(evalDatasets.status, 'draft')))
        .returning({ id: evalDatasets.id });
      if (updated.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await writeAudit(db, input.audit);
    });
  }

  // ------------------------------------------------------------ experiments

  async createExperiment(input: {
    id: string;
    roleId: string;
    baselinePolicyVersion: string;
    candidatePolicyVersion: string;
    dataset: { id: string; version: string; digest: string };
    configDigest: string;
    thresholds: Record<string, number>;
    executionBudget: Record<string, unknown>;
    createdBy: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const policies = await db
        .select({ version: policyVersions.version, roleId: policyVersions.roleId })
        .from(policyVersions)
        .where(inArray(policyVersions.version, [input.baselinePolicyVersion, input.candidatePolicyVersion]));
      if (policies.length !== 2) throw new ManagementRepositoryError('VALIDATION_ERROR');
      if (policies.some((policy) => policy.roleId !== null && policy.roleId !== input.roleId)) {
        throw new ManagementRepositoryError('FORBIDDEN');
      }
      await db.insert(evalExperiments).values({
        id: input.id,
        roleId: input.roleId,
        baselinePolicyVersion: input.baselinePolicyVersion,
        candidatePolicyVersion: input.candidatePolicyVersion,
        datasetId: input.dataset.id,
        datasetVersion: input.dataset.version,
        datasetDigest: input.dataset.digest,
        configDigest: input.configDigest,
        executionBudget: input.executionBudget,
        thresholds: input.thresholds,
        createdBy: input.createdBy,
        status: 'created',
        deploymentStatus: 'not_published',
      });
      await writeAudit(db, input.audit);
    });
  }

  async listExperiments(
    page: PageQueryInput,
    filter: { roleId?: string | undefined; status?: 'created' | 'running' | 'evaluated' | 'passed' | 'failed' | 'cancelled' | undefined },
  ) {
    const predicates = [];
    if (filter.roleId) predicates.push(eq(evalExperiments.roleId, filter.roleId));
    if (filter.status) predicates.push(eq(evalExperiments.status, filter.status));
    const cursor = pageWhere({ createdAt: evalExperiments.createdAt, id: evalExperiments.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    return this.db
      .select()
      .from(evalExperiments)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(evalExperiments.createdAt), desc(evalExperiments.id))
      .limit(page.limit);
  }

  async getExperiment(id: string) {
    const rows = await this.db.select().from(evalExperiments).where(eq(evalExperiments.id, id)).limit(1);
    return rows[0] ?? null;
  }

  async authorizeExperimentExecution(input: {
    experimentId: string;
    executionId: string;
    budget: Record<string, unknown>;
    actorId: string;
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const rows = await db.select().from(evalExperiments).where(eq(evalExperiments.id, input.experimentId)).for('update').limit(1);
      const experiment = rows[0];
      if (!experiment) throw new ManagementRepositoryError('NOT_FOUND');
      if (experiment.status !== 'created') throw new ManagementRepositoryError('VERSION_CONFLICT');
      const at = new Date();
      const updated = await db
        .update(evalExperiments)
        .set({ status: 'running', authorizedBy: input.actorId, authorizedAt: at, startedAt: at })
        .where(and(eq(evalExperiments.id, input.experimentId), eq(evalExperiments.status, 'created')))
        .returning({ id: evalExperiments.id });
      if (updated.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await db.insert(experimentExecutions).values({
        id: input.executionId,
        experimentId: input.experimentId,
        kind: 'evaluate',
        status: 'queued',
        budget: input.budget,
        authorizedBy: input.actorId,
        authorizedAt: at,
      });
      await writeAudit(db, input.audit);
    });
  }

  async cancelExperiment(input: { id: string; actorId: string; reason: string; audit: AuditEntry }): Promise<void> {
    await this.tx(async (db) => {
      const rows = await db.select().from(evalExperiments).where(eq(evalExperiments.id, input.id)).for('update').limit(1);
      const experiment = rows[0];
      if (!experiment) throw new ManagementRepositoryError('NOT_FOUND');
      if (!['created', 'running'].includes(experiment.status)) throw new ManagementRepositoryError('VERSION_CONFLICT');
      const at = new Date();
      const updated = await db
        .update(evalExperiments)
        .set({ status: 'cancelled', resultSummary: input.reason })
        .where(and(eq(evalExperiments.id, input.id), inArray(evalExperiments.status, ['created', 'running'])))
        .returning({ id: evalExperiments.id });
      if (updated.length === 0) throw new ManagementRepositoryError('VERSION_CONFLICT');
      await db
        .update(experimentExecutions)
        .set({ status: 'cancelled', endedAt: at })
        .where(and(eq(experimentExecutions.experimentId, input.id), inArray(experimentExecutions.status, ['queued', 'running'])));
      await writeAudit(db, input.audit);
    });
  }

  async completeExperimentExecution(input: {
    experimentId: string;
    executionId: string;
    outcome: 'evaluated' | 'passed' | 'failed' | 'cancelled';
    metrics: Record<string, unknown>;
    resultSummary: string | null;
    usage: Record<string, unknown>;
    caseResults: {
      caseId: string;
      baselineScore: number | null;
      candidateScore: number | null;
      hit: boolean | null;
      excluded: boolean;
      exclusionReason: string | null;
      detail: Record<string, unknown>;
    }[];
    audit: AuditEntry;
  }): Promise<void> {
    await this.tx(async (db) => {
      const rows = await db.select().from(evalExperiments).where(eq(evalExperiments.id, input.experimentId)).for('update').limit(1);
      const experiment = rows[0];
      if (!experiment) throw new ManagementRepositoryError('NOT_FOUND');
      if (experiment.status !== 'running') throw new ManagementRepositoryError('VERSION_CONFLICT');
      const executions = await db
        .select()
        .from(experimentExecutions)
        .where(eq(experimentExecutions.id, input.executionId))
        .for('update')
        .limit(1);
      const execution = executions[0];
      if (!execution || execution.experimentId !== input.experimentId) throw new ManagementRepositoryError('NOT_FOUND');
      if (!['queued', 'running'].includes(execution.status)) throw new ManagementRepositoryError('VERSION_CONFLICT');
      if (input.caseResults.length > 0) {
        const caseIds = input.caseResults.map((entry) => entry.caseId);
        const known = await db
          .select({ id: evalCases.id })
          .from(evalCases)
          .where(and(eq(evalCases.datasetId, experiment.datasetId), inArray(evalCases.id, caseIds)));
        if (known.length !== new Set(caseIds).size) throw new ManagementRepositoryError('VALIDATION_ERROR');
        await db.insert(experimentCaseResults).values(
          input.caseResults.map((entry) => ({
            id: crypto.randomUUID(),
            experimentId: input.experimentId,
            caseId: entry.caseId,
            baselineScore: entry.baselineScore === null ? null : entry.baselineScore.toFixed(4),
            candidateScore: entry.candidateScore === null ? null : entry.candidateScore.toFixed(4),
            hit: entry.hit,
            excluded: entry.excluded,
            exclusionReason: entry.exclusionReason,
            detail: entry.detail,
          })),
        );
      }
      const at = new Date();
      const executionStatus = input.outcome === 'failed' ? 'failed' : input.outcome === 'cancelled' ? 'cancelled' : 'completed';
      await db
        .update(experimentExecutions)
        .set({ status: executionStatus, usage: input.usage, endedAt: at })
        .where(eq(experimentExecutions.id, input.executionId));
      await db
        .update(evalExperiments)
        .set({
          status: input.outcome,
          metrics: input.metrics,
          resultSummary: input.resultSummary,
          evaluatedAt: input.outcome === 'cancelled' ? null : at,
          deploymentStatus: 'not_published',
        })
        .where(eq(evalExperiments.id, input.experimentId));
      await writeAudit(db, input.audit);
    });
  }

  async listExperimentResults(experimentId: string) {
    return this.db
      .select()
      .from(experimentCaseResults)
      .where(eq(experimentCaseResults.experimentId, experimentId))
      .orderBy(asc(experimentCaseResults.caseId));
  }

  async listExecutions(experimentId: string) {
    return this.db
      .select()
      .from(experimentExecutions)
      .where(eq(experimentExecutions.experimentId, experimentId))
      .orderBy(desc(experimentExecutions.createdAt), desc(experimentExecutions.id));
  }

  // ------------------------------------------------------------ audit

  async listAudit(filter: { actorId?: string | undefined; targetType?: string | undefined; action?: string | undefined }, page: PageQueryInput) {
    const predicates = [];
    if (filter.actorId) predicates.push(eq(auditLogs.actorId, filter.actorId));
    if (filter.targetType) predicates.push(eq(auditLogs.targetType, filter.targetType));
    if (filter.action) predicates.push(eq(auditLogs.action, filter.action));
    const cursor = pageWhere({ createdAt: auditLogs.createdAt, id: auditLogs.id }, page.cursor);
    if (cursor) predicates.push(cursor);
    return this.db
      .select()
      .from(auditLogs)
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(page.limit);
  }

  /** Explicit audit write for routes whose business effect is handled by another owner. */
  async recordAudit(entry: AuditEntry): Promise<void> {
    await writeAudit(this.db, entry);
  }
}

export { ManagementRepositoryError as default };
