import { z } from 'zod';
import type { RoleId } from '../../../../packages/contracts/src/tools.ts';
import {
  AccountViewSchema,
  ContentReleaseViewSchema,
  FeedbackCreateInputSchema,
  LoginResultSchema,
  LoginSchema,
  type AccountView,
  type ContentReleaseView,
  type FeedbackCreateInput,
  type Login,
} from '../../../../packages/contracts/src/management.ts';
import { HealthSchema, type AccountState, type Health } from '../shared/bridge.ts';

export class ManagementClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ManagementClientError';
  }
}

export function normalizeApiUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new ManagementClientError('LOCAL_CONFIG_INVALID', '服务端地址格式不正确。');
  }
  const isLocalHttp =
    parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new ManagementClientError('LOCAL_CONFIG_INVALID', '远程管理服务必须使用 HTTPS（仅本机允许 HTTP）。');
  }
  return parsed.origin;
}

const ProblemBodySchema = z
  .object({
    code: z.string().min(1),
    detail: z.string().optional(),
    title: z.string().optional(),
  })
  .passthrough();

export class ManagementClient {
  private apiUrl: string;
  private session: { token: string; expiresAt: string; user: AccountView } | null = null;

  constructor(
    initialApiUrl = 'http://127.0.0.1:3100',
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.apiUrl = normalizeApiUrl(initialApiUrl);
  }

  getAccountState(): AccountState {
    return {
      connected: this.session !== null,
      apiUrl: this.apiUrl,
      user: this.session ? { ...this.session.user } : null,
      tokenExpiresAt: this.session ? this.session.expiresAt : null,
    };
  }

  setApiUrl(nextUrl: string): string {
    const normalized = normalizeApiUrl(nextUrl);
    if (normalized !== this.apiUrl) {
      this.apiUrl = normalized;
      this.session = null;
    }
    return this.apiUrl;
  }

  private async requestJson<T>(
    path: string,
    schema: z.ZodType<T>,
    options: { method?: string; body?: unknown; auth?: boolean; baseUrl?: string } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.auth) {
      if (!this.session) throw new ManagementClientError('UNAUTHENTICATED', '请先登录中央账号。');
      headers.authorization = `Bearer ${this.session.token}`;
    }
    const base = options.baseUrl ? normalizeApiUrl(options.baseUrl) : this.apiUrl;
    let response: Response;
    try {
      response = await this.fetchImpl(new URL(path, base), {
        method: options.method ?? 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch (error) {
      if (error instanceof ManagementClientError) throw error;
      throw new ManagementClientError('DEPENDENCY_UNAVAILABLE', '无法连接管理服务，请确认服务已启动且地址可达。');
    }

    const contentType = response.headers.get('content-type') ?? '';
    const json = contentType.includes('json') ? ((await response.json().catch(() => null)) as unknown) : null;
    if (!response.ok) {
      const problem = ProblemBodySchema.safeParse(json);
      if (response.status === 401) this.session = null;
      if (problem.success) {
        throw new ManagementClientError(problem.data.code, problem.data.detail ?? problem.data.code);
      }
      throw new ManagementClientError('DEPENDENCY_UNAVAILABLE', `服务端返回状态 ${response.status}。`);
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new ManagementClientError('MODEL_OUTPUT_INVALID', '服务端返回数据结构与共享契约不匹配。');
    }
    return parsed.data;
  }

  async checkHealth(overrideUrl?: string): Promise<Health> {
    return this.requestJson('/health', HealthSchema, overrideUrl ? { baseUrl: overrideUrl } : {});
  }

  async login(input: Login): Promise<AccountState> {
    const valid = LoginSchema.parse(input);
    const result = await this.requestJson('/v1/auth/login', LoginResultSchema, {
      method: 'POST',
      body: valid,
    });
    this.session = {
      token: result.token,
      expiresAt: result.expiresAt,
      user: AccountViewSchema.parse(result.user),
    };
    return this.getAccountState();
  }

  async refresh(): Promise<AccountState> {
    const result = await this.requestJson('/v1/auth/refresh', LoginResultSchema, {
      method: 'POST',
      auth: true,
    });
    this.session = {
      token: result.token,
      expiresAt: result.expiresAt,
      user: AccountViewSchema.parse(result.user),
    };
    return this.getAccountState();
  }

  async logout(): Promise<AccountState> {
    if (this.session) {
      try {
        await this.requestJson('/v1/auth/logout', z.object({ ok: z.literal(true) }).strict(), {
          method: 'POST',
          auth: true,
        });
      } catch (error) {
        this.session = null;
        if (error instanceof ManagementClientError && error.code === 'UNAUTHENTICATED') {
          return this.getAccountState();
        }
        throw error;
      }
      this.session = null;
    }
    return this.getAccountState();
  }

  async getLatestContentRelease(roleId: RoleId): Promise<ContentReleaseView> {
    return this.requestJson(`/v1/content/releases/latest?roleId=${encodeURIComponent(roleId)}`, ContentReleaseViewSchema, {
      auth: true,
    });
  }

  async submitFeedback(input: FeedbackCreateInput): Promise<{ id: string }> {
    const valid = FeedbackCreateInputSchema.parse(input);
    return this.requestJson('/v1/feedback', z.object({ id: z.string().min(1) }).strict(), {
      method: 'POST',
      auth: true,
      body: valid,
    });
  }
}
