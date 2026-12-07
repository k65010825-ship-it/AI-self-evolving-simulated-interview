import { z } from 'zod';
import { RoleIdSchema } from './tools.ts';

/** Management HTTPS API contracts. Local student records stay authoritative in the profile SQLite. */

const identifier = z.string().trim().min(1).max(80);
const longIdentifier = z.string().trim().min(1).max(128);
const versionString = z.string().trim().min(1).max(40);
const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)), 'Invalid timestamp');
const digest = z.string().trim().min(1).max(128);
const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), 'URL must be an absolute http(s) URL');

export const ReviewStatusSchema = z.enum(['draft', 'reviewed']);
export const AccountRoleSchema = z.enum(['student', 'admin']);
export const DimensionSchema = z.enum([
  'correctness',
  'depth',
  'ownership',
  'logic',
  'communication',
  'relevance',
  'verification',
]);

export const PageQuerySchema = z
  .object({
    cursor: z.string().min(1).max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export function pageSchema<T extends z.ZodTypeAny>(item: T) {
  return z
    .object({
      items: z.array(item),
      nextCursor: z.string().nullable(),
    })
    .strict();
}

// ---------------------------------------------------------------- auth

export const LoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().min(3).max(320),
    password: z.string().min(12).max(256),
  })
  .strict();

export const AccountViewSchema = z
  .object({
    id: z.string().min(1),
    email: z.string().min(1),
    displayName: z.string().min(1),
    role: AccountRoleSchema,
    status: z.enum(['active', 'disabled']),
  })
  .strict();

export const LoginResultSchema = z
  .object({
    token: z.string().min(1),
    expiresAt: timestamp,
    user: AccountViewSchema,
  })
  .strict();

export const LogoutResultSchema = z.object({ ok: z.literal(true) }).strict();

// ---------------------------------------------------------------- roles and knowledge

export const RoleSkillViewSchema = z
  .object({ skillId: identifier, name: z.string().min(1), summary: z.string().nullable() })
  .strict();

export const RoleViewSchema = z
  .object({
    roleId: RoleIdSchema,
    name: z.string().min(1),
    summary: z.string().min(1),
    knowledgeVersion: versionString,
    rubricVersion: versionString,
    skills: z.array(RoleSkillViewSchema),
    reviewedItemCount: z.number().int().nonnegative(),
    draftItemCount: z.number().int().nonnegative(),
  })
  .strict();

export const RubricAnchorInputSchema = z
  .object({ score: z.number().nonnegative().max(100), description: z.string().min(1).max(1000) })
  .strict();

export const RubricCriterionInputSchema = z
  .object({
    criterionId: identifier,
    dimension: DimensionSchema.optional(),
    description: z.string().min(1).max(2000),
    maxScore: z.number().positive().max(100),
    weight: z.number().positive().max(1),
    anchors: z.array(RubricAnchorInputSchema).min(2).max(10).optional(),
    evidenceRule: z.record(z.string(), z.unknown()).optional(),
    verificationGoal: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const RubricInputSchema = z
  .object({
    id: identifier,
    version: versionString,
    criteria: z.array(RubricCriterionInputSchema).min(1).max(30),
  })
  .strict()
  .refine((value) => Math.abs(value.criteria.reduce((sum, entry) => sum + entry.weight, 0) - 1) < 0.0001, {
    message: 'Rubric weights must sum to 1.',
  });

export const KnowledgeItemInputSchema = z
  .object({
    id: identifier,
    roleId: RoleIdSchema,
    skillId: identifier,
    questionType: z.enum(['technical', 'project', 'scenario', 'behavioral']),
    difficulty: z.number().int().min(1).max(5),
    question: z.string().trim().min(1).max(4000),
    keyPoints: z.array(z.string().trim().min(1).max(500)).min(1).max(20),
    version: versionString,
    sourceIds: z.array(identifier).min(1).max(20),
    rubric: RubricInputSchema,
  })
  .strict();

export const KnowledgeItemUpdateSchema = z
  .object({
    expectedVersion: versionString,
    version: versionString,
    difficulty: z.number().int().min(1).max(5).optional(),
    question: z.string().trim().min(1).max(4000).optional(),
    keyPoints: z.array(z.string().trim().min(1).max(500)).min(1).max(20).optional(),
    sourceIds: z.array(identifier).min(1).max(20).optional(),
    rubric: RubricInputSchema.optional(),
  })
  .strict();

export const KnowledgeReviewChecksSchema = z
  .object({
    technicalAccuracy: z.boolean(),
    scoringClarity: z.boolean(),
    sourceAlignment: z.boolean(),
    roleFit: z.boolean(),
  })
  .strict();

export const KnowledgeReviewInputSchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'deprecate']),
    expectedVersion: versionString,
    contentHash: digest,
    checks: KnowledgeReviewChecksSchema,
    note: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

export const KnowledgeSourceRefViewSchema = z
  .object({
    id: identifier,
    title: z.string().min(1),
    verificationStatus: z.enum(['draft', 'pending', 'content-checked']),
    lastCheckedAt: timestamp.nullable(),
    readAt: timestamp.nullable(),
  })
  .strict();

export const RubricCriterionViewSchema = RubricCriterionInputSchema.extend({
  anchors: z.array(RubricAnchorInputSchema).nullable(),
  evidenceRule: z.record(z.string(), z.unknown()).nullable(),
  verificationGoal: z.string().nullable(),
}).strict();

export const KnowledgeItemViewSchema = z
  .object({
    id: identifier,
    roleId: RoleIdSchema,
    skillId: identifier,
    questionType: z.enum(['technical', 'project', 'scenario', 'behavioral']),
    difficulty: z.number().int(),
    question: z.string(),
    keyPoints: z.array(z.string()),
    version: versionString,
    reviewStatus: ReviewStatusSchema,
    contentHash: digest.nullable(),
    reviewedAt: timestamp.nullable(),
    reviewedBy: z.string().nullable(),
    sources: z.array(KnowledgeSourceRefViewSchema),
    rubric: z
      .object({
        id: identifier,
        version: versionString,
        reviewStatus: ReviewStatusSchema,
        contentHash: digest.nullable(),
        criteria: z.array(RubricCriterionViewSchema),
      })
      .strict(),
    updatedAt: timestamp,
  })
  .strict();

export const KnowledgeReviewRecordSchema = z
  .object({
    id: identifier,
    targetType: z.enum(['knowledge_item', 'rubric']),
    targetId: identifier,
    version: versionString,
    contentHash: digest,
    decision: z.enum(['approve', 'reject', 'deprecate']),
    fromStatus: ReviewStatusSchema,
    toStatus: ReviewStatusSchema,
    reviewerId: z.string().min(1),
    note: z.string().nullable(),
    createdAt: timestamp,
  })
  .strict();

export const KnowledgeSourceInputSchema = z
  .object({
    id: identifier,
    title: z.string().trim().min(1).max(300),
    url: httpUrl.optional(),
    owner: z.string().trim().min(1).max(120),
    licenseNote: z.string().trim().min(1).max(1000),
    retrievedAt: timestamp.optional(),
    lastCheckedAt: timestamp.optional(),
    verificationStatus: z.enum(['draft', 'pending', 'content-checked']).default('draft'),
  })
  .strict();

export const KnowledgeSourceViewSchema = z
  .object({
    id: identifier,
    title: z.string(),
    url: z.string().nullable(),
    owner: z.string(),
    licenseNote: z.string(),
    retrievedAt: timestamp.nullable(),
    lastCheckedAt: timestamp.nullable(),
    verificationStatus: z.enum(['draft', 'pending', 'content-checked']),
    updatedAt: timestamp,
  })
  .strict();

// ---------------------------------------------------------------- learning resources

export const LearningResourceInputSchema = z
  .object({
    id: identifier,
    roleId: RoleIdSchema,
    skillIds: z.array(identifier).min(1).max(12),
    title: z.string().trim().min(1).max(300),
    url: httpUrl,
    provider: z.string().trim().min(1).max(120),
    level: z.enum(['intro', 'intermediate', 'advanced']),
    estimatedMinutes: z.number().int().positive().max(1200).optional(),
    lastCheckedAt: timestamp.optional(),
  })
  .strict();

export const LearningResourceReviewInputSchema = z
  .object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().min(1).max(2000).optional() })
  .strict();

export const LearningResourceViewSchema = z
  .object({
    id: identifier,
    roleId: RoleIdSchema,
    title: z.string(),
    url: z.string(),
    provider: z.string(),
    level: z.enum(['intro', 'intermediate', 'advanced']),
    estimatedMinutes: z.number().int().nullable(),
    lastCheckedAt: timestamp.nullable(),
    reviewStatus: ReviewStatusSchema,
    availability: z.enum(['available', 'unavailable']),
    skillIds: z.array(identifier),
    updatedAt: timestamp,
  })
  .strict();

// ---------------------------------------------------------------- content releases

export const ContentReleaseBuildInputSchema = z
  .object({ version: versionString, notes: z.string().trim().min(1).max(2000).optional() })
  .strict();

export const ContentReleaseStateChangeSchema = z.object({ expectedVersion: versionString }).strict();

export const ManagementReleaseManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    releaseVersion: versionString,
    contentHash: digest,
    generatedAt: timestamp,
    roles: z.array(
      z
        .object({
          roleId: RoleIdSchema,
          knowledgeVersion: versionString,
          rubricVersion: versionString,
          skills: z.array(RoleSkillViewSchema),
          items: z.array(KnowledgeItemViewSchema.omit({ sources: true })),
          resources: z.array(LearningResourceViewSchema),
        })
        .strict(),
    ),
  })
  .strict();

export const ContentReleaseViewSchema = z
  .object({
    id: identifier,
    version: versionString,
    contentHash: digest,
    status: z.enum(['draft', 'published', 'retired']),
    notes: z.string().nullable(),
    publishedAt: timestamp.nullable(),
    createdAt: timestamp,
    manifest: ManagementReleaseManifestSchema.nullable(),
  })
  .strict();

export const ContentReleaseSummarySchema = ContentReleaseViewSchema.omit({ manifest: true });

// ---------------------------------------------------------------- monitoring (read-only)

export const MetricQuerySchema = PageQuerySchema.extend({
  roleId: RoleIdSchema.optional(),
  windowStart: timestamp.optional(),
  windowEnd: timestamp.optional(),
}).strict();

export const MetricMeasureViewSchema = z
  .object({
    name: z.string().min(1),
    numerator: z.number(),
    denominator: z.number().positive(),
    value: z.number().min(0).max(1).nullable(),
    evidenceKind: z.enum(['real', 'synthetic', 'mixed']),
    source: z.string().min(1),
    applicableVersion: z.string().nullable(),
    windowStart: timestamp,
    windowEnd: timestamp,
  })
  .strict();

export const MetricSnapshotViewSchema = z
  .object({
    id: identifier,
    scope: z.enum(['system', 'role']),
    roleId: RoleIdSchema.nullable(),
    windowStart: timestamp,
    windowEnd: timestamp,
    evidenceKind: z.enum(['real', 'synthetic', 'mixed']),
    dataSource: z.string().min(1),
    applicableVersion: z.string().nullable(),
    interviewCount: z.number().int().nonnegative(),
    completedInterviewCount: z.number().int().nonnegative(),
    sampleSize: z.number().int().nonnegative(),
    metrics: z.record(z.string(), z.unknown()),
    measures: z.array(MetricMeasureViewSchema),
    capturedAt: timestamp,
  })
  .strict();

export const MetricsResultSchema = z
  .object({ items: z.array(MetricSnapshotViewSchema), nextCursor: z.string().nullable(), insufficientData: z.boolean() })
  .strict();

export const AlertViewSchema = z
  .object({
    id: identifier,
    severity: z.enum(['info', 'warning', 'critical']),
    source: z.enum(['api', 'agent', 'evaluation', 'speech', 'budget']),
    code: z.string().min(1),
    message: z.string().min(1),
    status: z.enum(['open', 'acknowledged', 'resolved']),
    interviewId: z.string().nullable(),
    runId: z.string().nullable(),
    experimentId: z.string().nullable(),
    createdAt: timestamp,
    acknowledgedAt: timestamp.nullable(),
    resolvedAt: timestamp.nullable(),
  })
  .strict();

export const FeedbackViewSchema = z
  .object({
    id: identifier,
    userId: z.string().nullable(),
    category: z.enum(['question_quality', 'report_accuracy', 'audio_quality', 'agent_behavior', 'other']),
    rating: z.number().int().min(1).max(5).nullable(),
    message: z.string().nullable(),
    status: z.enum(['open', 'triaged', 'resolved']),
    adminNote: z.string().nullable(),
    createdAt: timestamp,
    resolvedAt: timestamp.nullable(),
  })
  .strict();

export const FeedbackCreateInputSchema = z
  .object({
    category: z.enum(['question_quality', 'report_accuracy', 'audio_quality', 'agent_behavior', 'other']),
    rating: z.number().int().min(1).max(5).optional(),
    message: z.string().trim().min(1).max(2000).optional(),
  })
  .strict()
  .refine((value) => value.rating !== undefined || value.message !== undefined, {
    message: 'Feedback requires a rating or a message.',
  });

// ---------------------------------------------------------------- datasets

export const DatasetGroupSchema = z.enum([
  'development',
  'internal_validation',
  'final_acceptance',
  'scenario_branch',
]);

export const EvalDatasetInputSchema = z
  .object({ name: z.string().trim().min(1).max(200), roleId: RoleIdSchema, version: versionString, group: DatasetGroupSchema })
  .strict();

export const EvalDatasetViewSchema = z
  .object({
    id: identifier,
    name: z.string(),
    roleId: RoleIdSchema,
    version: versionString,
    group: DatasetGroupSchema,
    status: z.enum(['draft', 'frozen', 'retired']),
    itemCount: z.number().int().nonnegative(),
    contentHash: digest.nullable(),
    frozenAt: timestamp.nullable(),
    frozenBy: z.string().nullable(),
    createdAt: timestamp,
  })
  .strict();

export const EvalCaseInputSchema = z
  .object({
    id: identifier,
    roleId: RoleIdSchema,
    skillId: identifier.optional(),
    source: z.enum(['synthetic', 'consented']),
    sourceGroup: z.string().trim().min(1).max(120).optional(),
    labelSource: z.enum(['expert', 'model', 'unlabeled']),
    authorizationRef: z.string().trim().min(1).max(200).optional(),
    input: z.record(z.string(), z.unknown()),
    expected: z.record(z.string(), z.unknown()),
  })
  .strict()
  .refine((value) => value.source !== 'consented' || value.authorizationRef !== undefined, {
    message: 'Consented samples require an authorization reference.',
  });

export const EvalCaseImportSchema = z.object({ cases: z.array(EvalCaseInputSchema).min(1).max(500) }).strict();

export const EvalCaseViewSchema = z
  .object({
    id: identifier,
    datasetId: identifier,
    roleId: RoleIdSchema,
    skillId: z.string().nullable(),
    source: z.enum(['synthetic', 'consented']),
    sourceGroup: z.string().nullable(),
    labelSource: z.enum(['expert', 'model', 'unlabeled']),
    reviewStatus: ReviewStatusSchema,
    authorizationRef: z.string().nullable(),
    input: z.record(z.string(), z.unknown()),
    expected: z.record(z.string(), z.unknown()),
    contentHash: digest.nullable(),
  })
  .strict();

export const DatasetFreezeInputSchema = z
  .object({ expectedVersion: versionString })
  .strict();

// ---------------------------------------------------------------- experiments

export const ExecutionBudgetSchema = z
  .object({
    maxLlmCalls: z.number().int().min(1).max(10000),
    maxCostUnits: z.number().int().min(1).max(100000000),
    deadlineMinutes: z.number().int().min(1).max(240),
  })
  .strict();

export const ExperimentCreateInputSchema = z
  .object({
    roleId: RoleIdSchema,
    baselinePolicyVersion: versionString,
    candidatePolicyVersion: versionString,
    datasetId: identifier,
    thresholds: z.record(z.string(), z.number()).default({}),
    executionBudget: ExecutionBudgetSchema,
  })
  .strict()
  .refine((value) => value.baselinePolicyVersion !== value.candidatePolicyVersion, {
    message: 'Baseline and candidate policies must differ.',
  });

export const ExperimentViewSchema = z
  .object({
    id: identifier,
    roleId: RoleIdSchema,
    baselinePolicyVersion: versionString,
    candidatePolicyVersion: versionString,
    datasetId: identifier,
    datasetVersion: versionString,
    datasetDigest: digest,
    configDigest: digest,
    executionBudget: ExecutionBudgetSchema,
    status: z.enum(['created', 'running', 'evaluated', 'passed', 'failed', 'cancelled']),
    deploymentStatus: z.literal('not_published'),
    thresholds: z.record(z.string(), z.number()),
    metrics: z.record(z.string(), z.unknown()),
    resultSummary: z.string().nullable(),
    createdBy: z.string().nullable(),
    createdAt: timestamp,
    startedAt: timestamp.nullable(),
    evaluatedAt: timestamp.nullable(),
  })
  .strict();

export const ExperimentExecutionInputSchema = z
  .object({ kind: z.literal('evaluate'), budget: ExecutionBudgetSchema })
  .strict();

export const ExperimentExecutionViewSchema = z
  .object({
    id: identifier,
    experimentId: identifier,
    kind: z.string().min(1),
    status: z.enum(['queued', 'running', 'completed', 'failed', 'cancelled']),
    budget: z.record(z.string(), z.unknown()),
    authorizedBy: z.string().nullable(),
    authorizedAt: timestamp.nullable(),
    usage: z.record(z.string(), z.unknown()),
    startedAt: timestamp.nullable(),
    endedAt: timestamp.nullable(),
    createdAt: timestamp,
  })
  .strict();

export const ExperimentCaseResultViewSchema = z
  .object({
    caseId: identifier,
    baselineScore: z.number().min(0).max(1).nullable(),
    candidateScore: z.number().min(0).max(1).nullable(),
    hit: z.boolean().nullable(),
    excluded: z.boolean(),
    exclusionReason: z.string().nullable(),
    ranAt: timestamp,
  })
  .strict();

export const ExperimentResultsViewSchema = z
  .object({
    experimentId: identifier,
    status: ExperimentViewSchema.shape.status,
    deploymentStatus: z.literal('not_published'),
    metrics: z.record(z.string(), z.unknown()),
    thresholds: z.record(z.string(), z.number()),
    caseResults: z.array(ExperimentCaseResultViewSchema),
  })
  .strict();

export const ExperimentExecutionCompletionSchema = z
  .object({
    outcome: z.enum(['evaluated', 'passed', 'failed', 'cancelled']),
    metrics: z.record(z.string(), z.unknown()).default({}),
    resultSummary: z.string().trim().min(1).max(4000).optional(),
    usage: z.record(z.string(), z.unknown()).default({}),
    caseResults: z
      .array(
        z
          .object({
            caseId: identifier,
            baselineScore: z.number().min(0).max(1).nullable(),
            candidateScore: z.number().min(0).max(1).nullable(),
            hit: z.boolean().optional(),
            excluded: z.boolean().default(false),
            exclusionReason: z.string().trim().min(1).max(500).optional(),
            detail: z.record(z.string(), z.unknown()).default({}),
          })
          .strict()
          .refine((value) => !value.excluded || value.exclusionReason !== undefined, {
            message: 'Excluded cases require a reason.',
          }),
      )
      .max(2000)
      .default([]),
  })
  .strict();

// ---------------------------------------------------------------- audit

export const AuditLogViewSchema = z
  .object({
    id: identifier,
    actorId: z.string().nullable(),
    actorRole: AccountRoleSchema.nullable(),
    action: z.string().min(1),
    targetType: z.string().min(1),
    targetId: z.string().nullable(),
    outcome: z.enum(['success', 'failure']),
    requestId: z.string().nullable(),
    detail: z.record(z.string(), z.unknown()),
    createdAt: timestamp,
  })
  .strict();

export type PageQuery = z.infer<typeof PageQuerySchema>;
export type Login = z.infer<typeof LoginSchema>;
export type LoginResult = z.infer<typeof LoginResultSchema>;
export type AccountView = z.infer<typeof AccountViewSchema>;
export type RoleView = z.infer<typeof RoleViewSchema>;
export type KnowledgeItemInput = z.infer<typeof KnowledgeItemInputSchema>;
export type KnowledgeItemUpdate = z.infer<typeof KnowledgeItemUpdateSchema>;
export type KnowledgeReviewInput = z.infer<typeof KnowledgeReviewInputSchema>;
export type KnowledgeItemView = z.infer<typeof KnowledgeItemViewSchema>;
export type KnowledgeReviewRecord = z.infer<typeof KnowledgeReviewRecordSchema>;
export type KnowledgeSourceInput = z.infer<typeof KnowledgeSourceInputSchema>;
export type KnowledgeSourceView = z.infer<typeof KnowledgeSourceViewSchema>;
export type LearningResourceInput = z.infer<typeof LearningResourceInputSchema>;
export type LearningResourceView = z.infer<typeof LearningResourceViewSchema>;
export type ContentReleaseBuildInput = z.infer<typeof ContentReleaseBuildInputSchema>;
export type ContentReleaseView = z.infer<typeof ContentReleaseViewSchema>;
export type ContentReleaseSummary = z.infer<typeof ContentReleaseSummarySchema>;
export type ManagementReleaseManifest = z.infer<typeof ManagementReleaseManifestSchema>;
export type MetricQuery = z.infer<typeof MetricQuerySchema>;
export type MetricSnapshotView = z.infer<typeof MetricSnapshotViewSchema>;
export type MetricsResult = z.infer<typeof MetricsResultSchema>;
export type AlertView = z.infer<typeof AlertViewSchema>;
export type FeedbackView = z.infer<typeof FeedbackViewSchema>;
export type FeedbackCreateInput = z.infer<typeof FeedbackCreateInputSchema>;
export type EvalDatasetInput = z.infer<typeof EvalDatasetInputSchema>;
export type EvalDatasetView = z.infer<typeof EvalDatasetViewSchema>;
export type EvalCaseInput = z.infer<typeof EvalCaseInputSchema>;
export type EvalCaseView = z.infer<typeof EvalCaseViewSchema>;
export type ExperimentCreateInput = z.infer<typeof ExperimentCreateInputSchema>;
export type ExperimentView = z.infer<typeof ExperimentViewSchema>;
export type ExperimentExecutionInput = z.infer<typeof ExperimentExecutionInputSchema>;
export type ExperimentExecutionView = z.infer<typeof ExperimentExecutionViewSchema>;
export type ExperimentCaseResultView = z.infer<typeof ExperimentCaseResultViewSchema>;
export type ExperimentResultsView = z.infer<typeof ExperimentResultsViewSchema>;
export type ExperimentExecutionCompletion = z.infer<typeof ExperimentExecutionCompletionSchema>;
export type AuditLogView = z.infer<typeof AuditLogViewSchema>;
