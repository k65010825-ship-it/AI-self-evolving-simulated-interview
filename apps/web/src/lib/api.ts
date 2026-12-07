import type {
  AccountView,
  AlertView,
  AuditLogView,
  ContentReleaseSummary,
  ContentReleaseView,
  EvalCaseInput,
  EvalCaseView,
  EvalDatasetInput,
  EvalDatasetView,
  ExperimentCreateInput,
  ExperimentExecutionInput,
  ExperimentExecutionView,
  ExperimentResultsView,
  ExperimentView,
  FeedbackView,
  KnowledgeItemInput,
  KnowledgeItemView,
  KnowledgeReviewInput,
  KnowledgeReviewRecord,
  KnowledgeSourceInput,
  KnowledgeSourceView,
  LearningResourceInput,
  LearningResourceView,
  LoginResult,
  MetricsResult,
} from '../../../../packages/contracts/src/management.ts';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'AdminApiError';
  }
}

export class AdminApiClient {
  private token: string | null = null;

  setToken(next: string | null) {
    this.token = next;
  }

  getToken(): string | null {
    return this.token;
  }

  private async req<T>(
    path: string,
    options: { method?: string; body?: unknown; headers?: Record<string, string>; auth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.auth !== false && this.token) {
      headers.authorization = `Bearer ${this.token}`;
    }

    const res = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });

    const contentType = res.headers.get('content-type') ?? '';
    const json = contentType.includes('json') ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;

    if (!res.ok) {
      const code = typeof json?.code === 'string' ? json.code : `HTTP_${res.status}`;
      const detail = typeof json?.detail === 'string' ? json.detail : `请求失败 (${res.status})`;
      const reqId = typeof json?.requestId === 'string' ? json.requestId : undefined;
      throw new AdminApiError(res.status, code, detail, reqId);
    }

    return json as T;
  }

  async health() {
    return this.req<{ service: string; stage: string; liveModelConfigured: boolean; capabilities: string[] }>('/health', {
      auth: false,
    });
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const result = await this.req<LoginResult>('/v1/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password },
    });
    if (result.user.role !== 'admin') {
      throw new AdminApiError(403, 'FORBIDDEN', '仅管理员账号可登录中央管理后台（student 账号已被角色边界拒绝）。');
    }
    this.token = result.token;
    return result;
  }

  async refresh(): Promise<LoginResult> {
    const result = await this.req<LoginResult>('/v1/auth/refresh', { method: 'POST' });
    this.token = result.token;
    return result;
  }

  async logout(): Promise<void> {
    if (this.token) {
      await this.req('/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
    }
    this.token = null;
  }

  async me(): Promise<AccountView> {
    return this.req<AccountView>('/v1/auth/me');
  }

  async metrics(roleId?: RoleId): Promise<MetricsResult> {
    const q = roleId ? `?roleId=${encodeURIComponent(roleId)}` : '';
    return this.req<MetricsResult>(`/v1/admin/metrics${q}`);
  }

  async alerts(cursor?: string): Promise<{ items: AlertView[]; nextCursor: string | null }> {
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.req(`/v1/admin/alerts${q}`);
  }

  async feedback(cursor?: string): Promise<{ items: FeedbackView[]; nextCursor: string | null }> {
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.req(`/v1/admin/feedback${q}`);
  }

  async listSources(): Promise<{ items: KnowledgeSourceView[]; nextCursor: string | null }> {
    return this.req('/v1/admin/sources');
  }

  async createSource(input: KnowledgeSourceInput): Promise<KnowledgeSourceView> {
    return this.req('/v1/admin/sources', { method: 'POST', body: input });
  }

  async listKnowledge(params: { roleId?: RoleId; reviewStatus?: 'draft' | 'reviewed'; cursor?: string } = {}): Promise<{
    items: KnowledgeItemView[];
    nextCursor: string | null;
  }> {
    const qs = new URLSearchParams();
    if (params.roleId) qs.set('roleId', params.roleId);
    if (params.reviewStatus) qs.set('reviewStatus', params.reviewStatus);
    if (params.cursor) qs.set('cursor', params.cursor);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.req(`/v1/admin/knowledge${suffix}`);
  }

  async createKnowledge(input: KnowledgeItemInput): Promise<KnowledgeItemView> {
    return this.req('/v1/admin/knowledge', { method: 'POST', body: input });
  }

  async knowledgeReviews(id: string): Promise<{ items: KnowledgeReviewRecord[] }> {
    return this.req(`/v1/admin/knowledge/${encodeURIComponent(id)}/reviews`);
  }

  async reviewKnowledge(id: string, input: KnowledgeReviewInput): Promise<KnowledgeItemView> {
    return this.req(`/v1/admin/knowledge/${encodeURIComponent(id)}/review`, { method: 'POST', body: input });
  }

  async listResources(): Promise<{ items: LearningResourceView[]; nextCursor: string | null }> {
    return this.req('/v1/admin/resources');
  }

  async createResource(input: LearningResourceInput): Promise<LearningResourceView> {
    return this.req('/v1/admin/resources', { method: 'POST', body: input });
  }

  async reviewResource(id: string, decision: 'approve' | 'reject', note?: string): Promise<LearningResourceView> {
    return this.req(`/v1/admin/resources/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: { decision, ...(note ? { note } : {}) },
    });
  }

  async listReleases(): Promise<{ items: ContentReleaseSummary[]; nextCursor: string | null }> {
    return this.req('/v1/admin/content-releases');
  }

  async buildRelease(version: string, notes?: string): Promise<ContentReleaseView> {
    return this.req('/v1/admin/content-releases', {
      method: 'POST',
      body: { version, ...(notes ? { notes } : {}) },
    });
  }

  async publishRelease(id: string, expectedVersion: string): Promise<ContentReleaseSummary> {
    return this.req(`/v1/admin/content-releases/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: { expectedVersion },
    });
  }

  async retireRelease(id: string, expectedVersion: string): Promise<ContentReleaseSummary> {
    return this.req(`/v1/admin/content-releases/${encodeURIComponent(id)}/retire`, {
      method: 'POST',
      body: { expectedVersion },
    });
  }

  async listDatasets(): Promise<{ items: EvalDatasetView[]; nextCursor: string | null }> {
    return this.req('/v1/admin/datasets');
  }

  async getDataset(id: string): Promise<EvalDatasetView & { cases: EvalCaseView[] }> {
    const res = await this.req<{ dataset: EvalDatasetView; cases: EvalCaseView[] }>(
      `/v1/admin/datasets/${encodeURIComponent(id)}`,
    );
    return { ...res.dataset, cases: res.cases };
  }

  async createDataset(input: EvalDatasetInput): Promise<EvalDatasetView> {
    return this.req('/v1/admin/datasets', { method: 'POST', body: input });
  }

  async importDatasetCases(id: string, cases: EvalCaseInput[], idempotencyKey: string): Promise<{ inserted: number; replayed: boolean }> {
    return this.req(`/v1/admin/datasets/${encodeURIComponent(id)}/cases`, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: { cases },
    });
  }

  async freezeDataset(id: string, expectedVersion: string): Promise<EvalDatasetView> {
    return this.req(`/v1/admin/datasets/${encodeURIComponent(id)}/freeze`, {
      method: 'POST',
      body: { expectedVersion },
    });
  }

  async listExperiments(): Promise<{ items: ExperimentView[]; nextCursor: string | null }> {
    return this.req('/v1/admin/experiments');
  }

  async createExperiment(input: ExperimentCreateInput): Promise<ExperimentView> {
    return this.req('/v1/admin/experiments', { method: 'POST', body: input });
  }

  async authorizeExperiment(id: string, input: ExperimentExecutionInput): Promise<ExperimentExecutionView> {
    return this.req(`/v1/admin/experiments/${encodeURIComponent(id)}/executions`, { method: 'POST', body: input });
  }

  async cancelExperiment(id: string, reason: string): Promise<ExperimentView> {
    return this.req(`/v1/admin/experiments/${encodeURIComponent(id)}/cancellation`, { method: 'POST', body: { reason } });
  }

  async experimentResults(id: string): Promise<ExperimentResultsView> {
    return this.req(`/v1/admin/experiments/${encodeURIComponent(id)}/results`);
  }

  async probeApproval501(id: string): Promise<never> {
    return this.req(`/v1/admin/experiments/${encodeURIComponent(id)}/approval`, { method: 'POST', body: {} });
  }

  async probePolicyPublish501(version: string): Promise<never> {
    return this.req(`/v1/admin/policies/${encodeURIComponent(version)}/publish`, { method: 'POST', body: {} });
  }

  async listAudit(params: { actorId?: string; targetType?: string; action?: string; cursor?: string } = {}): Promise<{
    items: AuditLogView[];
    nextCursor: string | null;
  }> {
    const qs = new URLSearchParams();
    if (params.actorId) qs.set('actorId', params.actorId);
    if (params.targetType) qs.set('targetType', params.targetType);
    if (params.action) qs.set('action', params.action);
    if (params.cursor) qs.set('cursor', params.cursor);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.req(`/v1/admin/audit${suffix}`);
  }
}
