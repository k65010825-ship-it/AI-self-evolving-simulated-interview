import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { LocalAgentClientError, spawnLocalAgent } from '../../../../packages/local-agent-client/src/index.ts';
import type { LocalCredentialResolver } from '../../../../packages/local-agent-client/src/credential-broker.ts';
import type { LocalProcessDiagnostic } from '../../../../packages/contracts/src/local-process.ts';
import type { LocalEvent } from '../../../../packages/contracts/src/local-runtime.ts';
import type { DesktopRuntimeStatus } from '../shared/bridge.ts';

export interface SidecarManagerOptions {
  userDataDir: string;
  accountKey?: string;
  sidecarDir?: string;
  executable?: string;
  entry?: string;
  assetsRoot?: string;
  resourcesPath?: string;
  timeoutMs?: number;
  resolveCredential?: LocalCredentialResolver;
  onDiagnostic?: (event: LocalProcessDiagnostic) => void;
}

type AgentClient = Awaited<ReturnType<typeof spawnLocalAgent>>;

export function sanitizeAccountKey(raw: string | undefined): string {
  const cleaned = (raw ?? 'guest').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_');
  const trimmed = cleaned.replace(/^[._-]+|[._-]+$/g, '');
  return trimmed.slice(0, 64) || 'guest';
}

function overlaps(a: string, b: string): boolean {
  const ra = resolve(a).toLowerCase();
  const rb = resolve(b).toLowerCase();
  const relA = relative(ra, rb);
  const relB = relative(rb, ra);
  return ra === rb || (!relA.startsWith('..') && !isAbsolute(relA)) || (!relB.startsWith('..') && !isAbsolute(relB));
}

function resolveSidecarPaths(options: SidecarManagerOptions): {
  executable: string;
  entry: string;
  assetsRoot: string;
  mode: 'bundled' | 'dev';
} {
  if (options.executable && options.entry && options.assetsRoot) {
    return {
      executable: resolve(options.executable),
      entry: resolve(options.entry),
      assetsRoot: resolve(options.assetsRoot),
      mode: 'dev',
    };
  }

  const candidates = [
    options.sidecarDir ? resolve(options.sidecarDir) : null,
    process.env.INTERVIEW_LOCAL_AGENT_DIR ? resolve(process.env.INTERVIEW_LOCAL_AGENT_DIR) : null,
    options.resourcesPath ? resolve(join(options.resourcesPath, 'agent')) : null,
    resolve('.cache/desktop-sidecar'),
  ].filter((value): value is string => value !== null);

  for (const dir of candidates) {
    const exe = join(dir, process.platform === 'darwin' ? 'bun' : 'bun.exe');
    const entry = join(dir, 'runtime.js');
    const assetsRoot = join(dir, 'assets');
    if (existsSync(exe) && existsSync(entry) && existsSync(join(assetsRoot, 'manifest.json'))) {
      return { executable: exe, entry, assetsRoot, mode: 'bundled' };
    }
  }

  const devExe = resolve('node_modules/@oven/bun-windows-x64/bin/bun.exe');
  const devEntry = resolve('apps/agent/src/local/index.ts');
  const devRoot = resolve('.');
  if (existsSync(devExe) && existsSync(devEntry)) {
    return { executable: devExe, entry: devEntry, assetsRoot: devRoot, mode: 'dev' };
  }

  throw new LocalAgentClientError('LOCAL_PATH_INVALID');
}

export class SidecarManager {
  private accountKey: string;
  private client: AgentClient | null = null;
  private startPromise: Promise<AgentClient> | null = null;
  private capabilities: string[] = [];
  private profileSchemaVersion = 4;
  private sidecarMode: 'bundled' | 'dev' = 'dev';
  private readonly eventListeners = new Set<(event: LocalEvent) => void>();
  private unsubscribeClient: (() => void) | null = null;

  constructor(private readonly options: SidecarManagerOptions) {
    this.accountKey = sanitizeAccountKey(options.accountKey);
  }

  getAccountKey(): string {
    return this.accountKey;
  }

  onEvent(listener: (event: LocalEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private async spawnAndInitialize(): Promise<AgentClient> {
    const resolved = resolveSidecarPaths(this.options);
    const dataDir = resolve(join(this.options.userDataDir, 'profiles', this.accountKey));
    const cwd = resolve(join(this.options.userDataDir, 'runtime-cwd'));
    if (overlaps(dataDir, resolved.assetsRoot) || overlaps(cwd, dataDir) || overlaps(cwd, resolved.assetsRoot)) {
      throw new LocalAgentClientError('LOCAL_PATH_INVALID');
    }
    await mkdir(dataDir, { recursive: true });
    await mkdir(cwd, { recursive: true });

    const client = await spawnLocalAgent({
      executable: resolved.executable,
      entry: resolved.entry,
      dataDir,
      assetsRoot: resolved.assetsRoot,
      cwd,
      ...(this.options.timeoutMs !== undefined ? { timeoutMs: this.options.timeoutMs } : {}),
      ...(this.options.resolveCredential ? { resolveCredential: this.options.resolveCredential } : {}),
      ...(this.options.onDiagnostic ? { onDiagnostic: this.options.onDiagnostic } : {}),
    });

    try {
      const init = (await client.request('runtime.initialize', {})) as {
        capabilities?: string[];
        profileSchemaVersion?: number;
      };
      this.capabilities = Array.isArray(init.capabilities) ? [...init.capabilities] : [];
      this.profileSchemaVersion = typeof init.profileSchemaVersion === 'number' ? init.profileSchemaVersion : 4;
      this.sidecarMode = resolved.mode;
      this.unsubscribeClient = client.subscribe((event) => {
        for (const fn of this.eventListeners) {
          try {
            fn(event);
          } catch {
            // Listener failures stay isolated from RPC flow.
          }
        }
      });
      this.client = client;
      return client;
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
  }

  async ensureClient(): Promise<AgentClient> {
    if (this.client) return this.client;
    if (!this.startPromise) {
      this.startPromise = this.spawnAndInitialize().finally(() => {
        this.startPromise = null;
      });
    }
    return this.startPromise;
  }

  async withClient<T>(fn: (client: AgentClient) => Promise<T>): Promise<T> {
    const client = await this.ensureClient();
    try {
      return await fn(client);
    } catch (error) {
      if (
        error instanceof LocalAgentClientError &&
        ['LOCAL_PROCESS_CLOSED', 'LOCAL_PROCESS_EXITED', 'LOCAL_PIPE_CLOSED', 'LOCAL_REQUEST_TIMEOUT', 'LOCAL_PROTOCOL_INVALID'].includes(
          error.code,
        )
      ) {
        if (this.client === client) {
          this.unsubscribeClient?.();
          this.unsubscribeClient = null;
          this.client = null;
        }
      }
      throw error;
    }
  }

  async getRuntimeStatus(): Promise<DesktopRuntimeStatus> {
    const runtimeStatus = await this.withClient(
      (client) =>
        client.request('runtime.status', {}) as Promise<{
          executionStarts: number;
          modelHttpAttempts: number;
          speechHttpAttempts: number;
          unknownAttempts: number;
          sessions: number;
          profileVersion: number;
        }>,
    );
    return {
      connected: true,
      profileSchemaVersion: this.profileSchemaVersion,
      capabilities: [...this.capabilities],
      accountKey: this.accountKey,
      sidecarMode: this.sidecarMode,
      status: runtimeStatus,
    };
  }

  diagnostics() {
    if (!this.client) {
      return { schemaVersion: 1 as const, events: [], discarded: 0 };
    }
    return this.client.diagnostics();
  }

  async restart(): Promise<DesktopRuntimeStatus> {
    await this.close();
    return this.getRuntimeStatus();
  }

  async switchAccount(nextAccountKey: string | undefined): Promise<DesktopRuntimeStatus> {
    const sanitized = sanitizeAccountKey(nextAccountKey);
    if (sanitized !== this.accountKey) {
      await this.close();
      this.accountKey = sanitized;
    }
    return this.getRuntimeStatus();
  }

  async close(): Promise<void> {
    if (this.startPromise) {
      await this.startPromise.catch(() => undefined);
    }
    const existing = this.client;
    this.client = null;
    this.unsubscribeClient?.();
    this.unsubscribeClient = null;
    if (existing) {
      await existing.close();
    }
  }
}
