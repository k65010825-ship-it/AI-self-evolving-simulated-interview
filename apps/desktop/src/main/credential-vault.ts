import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CredentialCapability, CredentialMeta, SaveCredentialInput } from '../shared/bridge.ts';

export interface VaultCipher {
  isAvailable(): boolean;
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

interface StoredCredentialEntry {
  ref: string;
  label: string;
  capability: CredentialCapability;
  updatedAt: number;
  cipher: string;
}

interface VaultFilePayload {
  version: 1;
  entries: StoredCredentialEntry[];
}

export class VaultError extends Error {
  constructor(
    readonly code: 'VAULT_UNAVAILABLE' | 'VALIDATION_ERROR' | 'NOT_FOUND',
    message: string,
  ) {
    super(message);
    this.name = 'VaultError';
  }
}

export function createElectronVaultCipher(safeStorageApi: {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}): VaultCipher {
  return {
    isAvailable: () => safeStorageApi.isEncryptionAvailable(),
    encrypt: (plain) => safeStorageApi.encryptString(plain).toString('base64'),
    decrypt: (cipher) => safeStorageApi.decryptString(Buffer.from(cipher, 'base64')),
  };
}

const VALID_REF = /^[A-Za-z0-9_.-]{1,80}$/;

export class CredentialVault {
  private readonly filePath: string;

  constructor(
    vaultDir: string,
    private readonly cipher: VaultCipher,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.filePath = join(vaultDir, 'credentials.json');
  }

  isAvailable(): boolean {
    try {
      return this.cipher.isAvailable();
    } catch {
      return false;
    }
  }

  private async readEntries(): Promise<StoredCredentialEntry[]> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<VaultFilePayload>;
      if (parsed.version !== 1 || !Array.isArray(parsed.entries)) return [];
      return parsed.entries.filter(
        (entry): entry is StoredCredentialEntry =>
          Boolean(
            entry &&
              typeof entry.ref === 'string' &&
              VALID_REF.test(entry.ref) &&
              typeof entry.label === 'string' &&
              (entry.capability === 'llm' || entry.capability === 'asr' || entry.capability === 'tts') &&
              typeof entry.updatedAt === 'number' &&
              typeof entry.cipher === 'string',
          ),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new VaultError('VAULT_UNAVAILABLE', '本地凭证库文件损坏或不可读取。');
    }
  }

  private async writeEntries(entries: StoredCredentialEntry[]): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const payload: VaultFilePayload = { version: 1, entries };
    await writeFile(this.filePath, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  }

  async listMeta(): Promise<CredentialMeta[]> {
    const entries = await this.readEntries();
    return entries.map((entry) => ({
      ref: entry.ref,
      label: entry.label,
      capability: entry.capability,
      updatedAt: entry.updatedAt,
      hasSecret: true as const,
    }));
  }

  async save(input: SaveCredentialInput): Promise<CredentialMeta> {
    if (!this.isAvailable()) {
      throw new VaultError('VAULT_UNAVAILABLE', '当前系统凭证加密能力不可用，无法安全保存密钥。');
    }
    const ref = input.ref.trim();
    const label = input.label.trim();
    const secret = input.secret.trim();
    if (!VALID_REF.test(ref) || !label || label.length > 80 || !secret || secret.length > 2000) {
      throw new VaultError('VALIDATION_ERROR', '凭证标识、名称或密钥格式不合法。');
    }
    const updatedAt = this.now();
    const cipher = this.cipher.encrypt(secret);
    const entries = await this.readEntries();
    const next: StoredCredentialEntry = { ref, label, capability: input.capability, updatedAt, cipher };
    const idx = entries.findIndex((item) => item.ref === ref);
    if (idx >= 0) entries[idx] = next;
    else entries.push(next);
    await this.writeEntries(entries);
    return { ref, label, capability: input.capability, updatedAt, hasSecret: true };
  }

  async delete(ref: string): Promise<boolean> {
    if (!VALID_REF.test(ref)) return false;
    const entries = await this.readEntries();
    const filtered = entries.filter((entry) => entry.ref !== ref);
    if (filtered.length === entries.length) return false;
    await this.writeEntries(filtered);
    return true;
  }

  async resolveCredential(input: {
    grantId: string;
    credentialRef: string;
    requestId: string;
    signal: AbortSignal;
  }): Promise<string | undefined> {
    if (input.signal.aborted || !this.isAvailable() || !VALID_REF.test(input.credentialRef)) {
      return undefined;
    }
    try {
      const entries = await this.readEntries();
      if (input.signal.aborted) return undefined;
      const found = entries.find((entry) => entry.ref === input.credentialRef);
      if (!found) return undefined;
      const secret = this.cipher.decrypt(found.cipher).trim();
      return secret.length > 0 ? secret : undefined;
    } catch {
      return undefined;
    }
  }
}
