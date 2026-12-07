import { writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { stringify } from 'yaml';
import {
  AccountViewSchema,
  AlertViewSchema,
  AuditLogViewSchema,
  ContentReleaseBuildInputSchema,
  ContentReleaseStateChangeSchema,
  ContentReleaseSummarySchema,
  ContentReleaseViewSchema,
  DatasetFreezeInputSchema,
  EvalCaseImportSchema,
  EvalCaseViewSchema,
  EvalDatasetInputSchema,
  EvalDatasetViewSchema,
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
  LoginResultSchema,
  LoginSchema,
  MetricsResultSchema,
  RoleViewSchema,
} from '../packages/contracts/src/management.ts';

type JsonSchema = Record<string, unknown>;

function schemaOf(schema: z.ZodTypeAny, io: 'input' | 'output' = 'output'): JsonSchema {
  const value = z.toJSONSchema(schema, { io }) as JsonSchema;
  delete value.$schema;
  return value;
}

const page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() }).strict();

const schemas: Record<string, JsonSchema> = {
  Problem: {
    type: 'object',
    required: ['type', 'title', 'status', 'code', 'detail', 'requestId', 'retryable'],
    additionalProperties: false,
    properties: {
      type: { type: 'string', format: 'uri' },
      title: { type: 'string' },
      status: { type: 'integer' },
      code: { type: 'string' },
      detail: { type: 'string' },
      requestId: { type: 'string' },
      retryable: { type: 'boolean' },
    },
  },
  Login: schemaOf(LoginSchema, 'input'),
  LoginResult: schemaOf(LoginResultSchema),
  AccountView: schemaOf(AccountViewSchema),
  RoleView: schemaOf(RoleViewSchema),
  RolePage: schemaOf(page(RoleViewSchema)),
  KnowledgeItemInput: schemaOf(KnowledgeItemInputSchema, 'input'),
  KnowledgeItemUpdate: schemaOf(KnowledgeItemUpdateSchema, 'input'),
  KnowledgeReviewInput: schemaOf(KnowledgeReviewInputSchema, 'input'),
  KnowledgeReviewRecord: schemaOf(KnowledgeReviewRecordSchema),
  KnowledgeReviewPage: schemaOf(page(KnowledgeReviewRecordSchema)),
  KnowledgeItemView: schemaOf(KnowledgeItemViewSchema),
  KnowledgePage: schemaOf(page(KnowledgeItemViewSchema)),
  KnowledgeSourceInput: schemaOf(KnowledgeSourceInputSchema, 'input'),
  KnowledgeSourceView: schemaOf(KnowledgeSourceViewSchema),
  KnowledgeSourcePage: schemaOf(page(KnowledgeSourceViewSchema)),
  LearningResourceInput: schemaOf(LearningResourceInputSchema, 'input'),
  LearningResourceReviewInput: schemaOf(LearningResourceReviewInputSchema, 'input'),
  LearningResourceView: schemaOf(LearningResourceViewSchema),
  LearningResourcePage: schemaOf(page(LearningResourceViewSchema)),
  ContentReleaseBuildInput: schemaOf(ContentReleaseBuildInputSchema, 'input'),
  ContentReleaseStateChange: schemaOf(ContentReleaseStateChangeSchema, 'input'),
  ContentReleaseView: schemaOf(ContentReleaseViewSchema),
  ContentReleaseSummary: schemaOf(ContentReleaseSummarySchema),
  ContentReleasePage: schemaOf(page(ContentReleaseSummarySchema)),
  MetricSnapshotPage: schemaOf(MetricsResultSchema),
  AlertView: schemaOf(AlertViewSchema),
  AlertPage: schemaOf(page(AlertViewSchema)),
  FeedbackCreateInput: schemaOf(FeedbackCreateInputSchema, 'input'),
  FeedbackView: schemaOf(FeedbackViewSchema),
  FeedbackPage: schemaOf(page(FeedbackViewSchema)),
  FeedbackCreated: schemaOf(z.object({ id: z.string().min(1) }).strict()),
  OkResult: schemaOf(z.object({ ok: z.literal(true) }).strict()),
  AuditLogView: schemaOf(AuditLogViewSchema),
  AuditPage: schemaOf(page(AuditLogViewSchema)),
  EvalDatasetInput: schemaOf(EvalDatasetInputSchema, 'input'),
  EvalDatasetView: schemaOf(EvalDatasetViewSchema),
  EvalDatasetPage: schemaOf(page(EvalDatasetViewSchema)),
  DatasetFreezeInput: schemaOf(DatasetFreezeInputSchema, 'input'),
  EvalCaseImport: schemaOf(EvalCaseImportSchema, 'input'),
  EvalCaseView: schemaOf(EvalCaseViewSchema),
  DatasetDetail: schemaOf(z.object({ dataset: EvalDatasetViewSchema, cases: z.array(EvalCaseViewSchema) }).strict()),
  DatasetImportResult: schemaOf(z.object({ inserted: z.number().int().nonnegative(), replayed: z.boolean() }).strict()),
  ExperimentCreateInput: schemaOf(ExperimentCreateInputSchema, 'input'),
  ExperimentView: schemaOf(ExperimentViewSchema),
  ExperimentPage: schemaOf(page(ExperimentViewSchema)),
  ExperimentExecutionInput: schemaOf(ExperimentExecutionInputSchema, 'input'),
  ExperimentExecutionView: schemaOf(ExperimentExecutionViewSchema),
  ExperimentResultsView: schemaOf(ExperimentResultsViewSchema),
  ExperimentExecutionCompletion: schemaOf(ExperimentExecutionCompletionSchema, 'input'),
};

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const problemResponse = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: ref('Problem') } },
});
const errors = {
  401: problemResponse('未认证或令牌失效'),
  403: problemResponse('缺少所需 scope 或归属'),
  404: problemResponse('资源不存在或不可见'),
  409: problemResponse('版本/状态冲突或同键异内容'),
  422: problemResponse('输入不符合契约'),
  429: problemResponse('请求过频，Retry-After 给出等待时间'),
  501: problemResponse('能力尚未实现'),
  500: problemResponse('通用内部错误'),
};
const pageParams = [
  { name: 'cursor', in: 'query', required: false, schema: { type: 'string', maxLength: 512 } },
  { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
];
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', minLength: 1, maxLength: 80 } };
const jsonBody = (schema: string) => ({ required: true, content: { 'application/json': { schema: ref(schema) } } });
const okJson = (schema: string) => ({
  description: '成功响应。',
  content: { 'application/json': { schema: ref(schema) } },
});

interface Operation {
  method: 'get' | 'post' | 'patch';
  path: string;
  operationId: string;
  summary: string;
  admin?: boolean;
  params?: unknown[];
  request?: string;
  success: { status: string; schema: string };
}

const operations: Operation[] = [
  { method: 'post', path: '/v1/auth/login', operationId: 'login', summary: '邮箱密码登录（student/admin 同一账号体系）', request: 'Login', success: { status: '200', schema: 'LoginResult' } },
  { method: 'post', path: '/v1/auth/refresh', operationId: 'refreshSession', summary: '轮换当前令牌（同一 family）', success: { status: '200', schema: 'LoginResult' } },
  { method: 'post', path: '/v1/auth/logout', operationId: 'logout', summary: '撤销当前令牌 family', success: { status: '200', schema: 'OkResult' } },
  { method: 'get', path: '/v1/auth/me', operationId: 'getCurrentAccount', summary: '读取当前账号', success: { status: '200', schema: 'AccountView' } },
  { method: 'get', path: '/v1/roles', operationId: 'listRoles', summary: '岗位、技能与 reviewed/draft 计数', success: { status: '200', schema: 'RolePage' } },
  {
    method: 'get',
    path: '/v1/content/releases/latest',
    operationId: 'getLatestContentRelease',
    summary: '读取岗位最新已发布内容包',
    params: [{ name: 'roleId', in: 'query', required: true, schema: { type: 'string', enum: ['java-backend', 'web-frontend'] } }],
    success: { status: '200', schema: 'ContentReleaseView' },
  },
  { method: 'get', path: '/v1/content/releases/{id}', operationId: 'getContentReleaseForClient', summary: '读取内容包（学生仅见 published）', params: [idParam], success: { status: '200', schema: 'ContentReleaseView' } },
  { method: 'post', path: '/v1/feedback', operationId: 'createFeedback', summary: '提交最小化产品反馈', request: 'FeedbackCreateInput', success: { status: '201', schema: 'FeedbackCreated' } },
  { method: 'get', path: '/v1/admin/sources', operationId: 'adminListSources', summary: '读取知识来源登记', admin: true, success: { status: '200', schema: 'KnowledgeSourcePage' } },
  { method: 'post', path: '/v1/admin/sources', operationId: 'adminCreateSource', summary: '登记知识来源', admin: true, request: 'KnowledgeSourceInput', success: { status: '201', schema: 'KnowledgeSourceView' } },
  {
    method: 'get',
    path: '/v1/admin/knowledge',
    operationId: 'adminListKnowledge',
    summary: '按岗位/技能/审核状态分页读取知识',
    admin: true,
    params: [
      ...pageParams,
      { name: 'roleId', in: 'query', schema: { type: 'string' } },
      { name: 'skillId', in: 'query', schema: { type: 'string' } },
      { name: 'reviewStatus', in: 'query', schema: { type: 'string', enum: ['draft', 'reviewed'] } },
    ],
    success: { status: '200', schema: 'KnowledgePage' },
  },
  { method: 'post', path: '/v1/admin/knowledge', operationId: 'adminCreateKnowledge', summary: '创建 draft 知识/rubric', admin: true, request: 'KnowledgeItemInput', success: { status: '201', schema: 'KnowledgeItemView' } },
  { method: 'get', path: '/v1/admin/knowledge/{id}', operationId: 'adminGetKnowledge', summary: '读取知识及当前内容摘要', admin: true, params: [idParam], success: { status: '200', schema: 'KnowledgeItemView' } },
  { method: 'get', path: '/v1/admin/knowledge/{id}/reviews', operationId: 'adminListKnowledgeReviews', summary: '读取题目与 rubric 的审核历史', admin: true, params: [idParam], success: { status: '200', schema: 'KnowledgeReviewPage' } },
  { method: 'patch', path: '/v1/admin/knowledge/{id}', operationId: 'adminUpdateKnowledge', summary: 'CAS 更新知识并回到 draft', admin: true, params: [idParam], request: 'KnowledgeItemUpdate', success: { status: '200', schema: 'KnowledgeItemView' } },
  { method: 'post', path: '/v1/admin/knowledge/{id}/review', operationId: 'adminReviewKnowledge', summary: '绑定版本/摘要的人工审核决定', admin: true, params: [idParam], request: 'KnowledgeReviewInput', success: { status: '200', schema: 'KnowledgeItemView' } },
  {
    method: 'get',
    path: '/v1/admin/resources',
    operationId: 'adminListResources',
    summary: '读取学习资源',
    admin: true,
    params: [
      { name: 'roleId', in: 'query', schema: { type: 'string' } },
      { name: 'reviewStatus', in: 'query', schema: { type: 'string', enum: ['draft', 'reviewed'] } },
    ],
    success: { status: '200', schema: 'LearningResourcePage' },
  },
  { method: 'post', path: '/v1/admin/resources', operationId: 'adminCreateResource', summary: '登记 draft 学习资源', admin: true, request: 'LearningResourceInput', success: { status: '201', schema: 'LearningResourceView' } },
  { method: 'post', path: '/v1/admin/resources/{id}/review', operationId: 'adminReviewResource', summary: '审核学习资源', admin: true, params: [idParam], request: 'LearningResourceReviewInput', success: { status: '200', schema: 'LearningResourceView' } },
  {
    method: 'get',
    path: '/v1/admin/content-releases',
    operationId: 'adminListContentReleases',
    summary: '读取内容包版本',
    admin: true,
    params: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string', enum: ['draft', 'published', 'retired'] } }],
    success: { status: '200', schema: 'ContentReleasePage' },
  },
  { method: 'post', path: '/v1/admin/content-releases', operationId: 'adminBuildContentRelease', summary: '从 reviewed 内容构建内容包摘要', admin: true, request: 'ContentReleaseBuildInput', success: { status: '201', schema: 'ContentReleaseView' } },
  { method: 'post', path: '/v1/admin/content-releases/{id}/publish', operationId: 'adminPublishContentRelease', summary: '版本 CAS 发布内容包', admin: true, params: [idParam], request: 'ContentReleaseStateChange', success: { status: '200', schema: 'ContentReleaseView' } },
  { method: 'post', path: '/v1/admin/content-releases/{id}/retire', operationId: 'adminRetireContentRelease', summary: '版本 CAS 下线内容包', admin: true, params: [idParam], request: 'ContentReleaseStateChange', success: { status: '200', schema: 'ContentReleaseView' } },
  {
    method: 'get',
    path: '/v1/admin/metrics',
    operationId: 'adminListMetrics',
    summary: '只读指标快照（分子/分母/证据类型）',
    admin: true,
    params: [
      ...pageParams,
      { name: 'roleId', in: 'query', schema: { type: 'string' } },
      { name: 'windowStart', in: 'query', schema: { type: 'string', format: 'date-time' } },
      { name: 'windowEnd', in: 'query', schema: { type: 'string', format: 'date-time' } },
    ],
    success: { status: '200', schema: 'MetricSnapshotPage' },
  },
  {
    method: 'get',
    path: '/v1/admin/alerts',
    operationId: 'adminListAlerts',
    summary: '只读告警流',
    admin: true,
    params: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'severity', in: 'query', schema: { type: 'string' } }],
    success: { status: '200', schema: 'AlertPage' },
  },
  { method: 'get', path: '/v1/admin/feedback', operationId: 'adminListFeedback', summary: '只读反馈列表', admin: true, params: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string' } }], success: { status: '200', schema: 'FeedbackPage' } },
  {
    method: 'get',
    path: '/v1/admin/audit',
    operationId: 'adminListAudit',
    summary: '读取审计日志',
    admin: true,
    params: [
      ...pageParams,
      { name: 'actorId', in: 'query', schema: { type: 'string' } },
      { name: 'targetType', in: 'query', schema: { type: 'string' } },
      { name: 'action', in: 'query', schema: { type: 'string' } },
    ],
    success: { status: '200', schema: 'AuditPage' },
  },
  {
    method: 'get',
    path: '/v1/admin/datasets',
    operationId: 'adminListDatasets',
    summary: '读取评测集及分组',
    admin: true,
    params: [...pageParams, { name: 'roleId', in: 'query', schema: { type: 'string' } }, { name: 'group', in: 'query', schema: { type: 'string' } }],
    success: { status: '200', schema: 'EvalDatasetPage' },
  },
  { method: 'post', path: '/v1/admin/datasets', operationId: 'adminCreateDataset', summary: '创建 draft 评测集', admin: true, request: 'EvalDatasetInput', success: { status: '201', schema: 'EvalDatasetView' } },
  { method: 'get', path: '/v1/admin/datasets/{id}', operationId: 'adminGetDataset', summary: '读取评测集与样例', admin: true, params: [idParam], success: { status: '200', schema: 'DatasetDetail' } },
  {
    method: 'post',
    path: '/v1/admin/datasets/{id}/cases',
    operationId: 'adminImportCases',
    summary: '幂等导入评测样例（Idempotency-Key）',
    admin: true,
    params: [idParam, { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 } }],
    request: 'EvalCaseImport',
    success: { status: '201', schema: 'DatasetImportResult' },
  },
  { method: 'post', path: '/v1/admin/datasets/{id}/freeze', operationId: 'adminFreezeDataset', summary: 'CAS 冻结评测集并记录摘要', admin: true, params: [idParam], request: 'DatasetFreezeInput', success: { status: '200', schema: 'EvalDatasetView' } },
  {
    method: 'get',
    path: '/v1/admin/experiments',
    operationId: 'adminListExperiments',
    summary: '读取受控实验',
    admin: true,
    params: [...pageParams, { name: 'roleId', in: 'query', schema: { type: 'string' } }, { name: 'status', in: 'query', schema: { type: 'string' } }],
    success: { status: '200', schema: 'ExperimentPage' },
  },
  { method: 'post', path: '/v1/admin/experiments', operationId: 'adminCreateExperiment', summary: '基于冻结评测集创建实验（始终 not_published）', admin: true, request: 'ExperimentCreateInput', success: { status: '202', schema: 'ExperimentView' } },
  { method: 'get', path: '/v1/admin/experiments/{id}', operationId: 'adminGetExperiment', summary: '读取实验状态', admin: true, params: [idParam], success: { status: '200', schema: 'ExperimentView' } },
  { method: 'get', path: '/v1/admin/experiments/{id}/results', operationId: 'adminGetExperimentResults', summary: '逐例结果与指标（未知样本保留 NULL）', admin: true, params: [idParam], success: { status: '200', schema: 'ExperimentResultsView' } },
  { method: 'post', path: '/v1/admin/experiments/{id}/executions', operationId: 'adminAuthorizeExperimentExecution', summary: '显式授权并登记带预算的执行任务', admin: true, params: [idParam], request: 'ExperimentExecutionInput', success: { status: '202', schema: 'ExperimentExecutionView' } },
  { method: 'post', path: '/v1/admin/experiments/{id}/cancellation', operationId: 'adminCancelExperiment', summary: '取消未完成实验执行', admin: true, params: [idParam], success: { status: '202', schema: 'ExperimentView' } },
  { method: 'post', path: '/v1/admin/experiments/{id}/approval', operationId: 'adminApproveExperiment', summary: '发布/启用（未实现，固定返回 501）', admin: true, params: [idParam], success: { status: '501', schema: 'Problem' } },
  { method: 'post', path: '/v1/admin/policies/{version}/publish', operationId: 'adminPublishPolicy', summary: '正式策略发布（未实现，固定返回 501）', admin: true, params: [{ name: 'version', in: 'path', required: true, schema: { type: 'string' } }], success: { status: '501', schema: 'Problem' } },
];

const documentedInternal = {
  path: '/internal/v1/experiments/{id}/executions/{executionId}/completion',
  operation: {
    operationId: 'internalCompleteExperimentExecution',
    summary: '受控执行器回传逐例结果与指标（内部令牌；不改变 not_published）',
    security: [{ InternalToken: [] }],
    parameters: [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'executionId', in: 'path', required: true, schema: { type: 'string' } },
    ],
    requestBody: jsonBody('ExperimentExecutionCompletion'),
    responses: {
      '200': { description: '成功响应。', content: { 'application/json': { schema: ref('ExperimentResultsView') } } },
      401: errors[401],
      422: errors[422],
      500: errors[500],
    },
  },
};

const paths: Record<string, Record<string, unknown>> = {};
for (const operation of operations) {
  const responses: Record<string, unknown> = {
    [operation.success.status]:
      operation.success.status === '501'
        ? problemResponse('尚未实现；不会返回虚构成功。')
        : okJson(operation.success.schema),
  };
  for (const [status, response] of Object.entries(errors)) {
    if (status !== operation.success.status) responses[status] = response;
  }
  const entry: Record<string, unknown> = {
    operationId: operation.operationId,
    summary: operation.summary,
    security: operation.operationId === 'login' ? [] : [{ BearerAuth: [] }],
    parameters: operation.params ?? [],
    responses,
  };
  if (operation.request) entry.requestBody = jsonBody(operation.request);
  paths[operation.path] = { ...(paths[operation.path] ?? {}), [operation.method]: entry };
}
paths[documentedInternal.path] = { post: documentedInternal.operation };

const document = {
  openapi: '3.1.0',
  info: {
    title: 'Interview Workbench Management API',
    version: '1.0.0',
    description:
      '中央管理域 HTTPS API：账号、团队知识/rubric/资源审核与内容包、只读监控、授权评测集与受控实验、审计。学生正式面试记录保留在本机 SQLite，不经此 API 转发；策略正式发布/回退未实现（501），实验不会因达标自动发布。',
    license: { name: 'Private project; licensing not yet declared' },
  },
  servers: [{ url: 'https://api.example.invalid', description: '部署时替换为 HTTPS 管理服务地址' }],
  security: [],
  paths,
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', description: '不透明会话令牌；refresh 轮换同一 family，logout 撤销 family。' },
      InternalToken: { type: 'http', scheme: 'bearer', description: '受控执行器的服务间令牌；不得下发给网页或桌面 renderer。' },
    },
    schemas,
  },
};

const header = '# Generated by scripts/generate-management-openapi.ts — do not hand-edit.\n';
const text = header + stringify(document, { lineWidth: 0 });
await writeFile(new URL('../docs/management-openapi.yaml', import.meta.url), text);
console.log('Generated docs/management-openapi.yaml from management contracts.');
