import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  applyCoinEarn,
  applyCoinRedeem,
  createDefaultRpgMeta,
  RpgMetaSchema,
  RpgPrefsPatchSchema,
  SessionTagSchema,
  type GrantCoinsInput,
  type RedeemCoinsInput,
  type RpgMeta,
  type RpgPrefsPatch,
  type SessionTag,
} from '../shared/rpg.ts';
import { sanitizeAccountKey } from './sidecar-manager.ts';

export class RpgMetaError extends Error {
  constructor(
    readonly code: 'RPG_META_INVALID' | 'INSUFFICIENT_COINS',
    message: string,
  ) {
    super(message);
    this.name = 'RpgMetaError';
  }
}

/**
 * Stores per-account lightweight RPG UI/ledger metadata OUTSIDE Agent's
 * `profiles/<accountKey>` directory so SQLite v4 ownership boundaries remain untouched.
 */
export class RpgMetaStore {
  private readonly rootDir: string;
  private locks = new Map<string, Promise<unknown>>();

  constructor(
    userDataDir: string,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.rootDir = resolve(join(userDataDir, 'rpg-meta'));
  }

  filePathFor(accountKey: string): string {
    const safeKey = sanitizeAccountKey(accountKey);
    return join(this.rootDir, `${safeKey}.json`);
  }

  private serialize<T>(accountKey: string, task: () => Promise<T>): Promise<T> {
    const safeKey = sanitizeAccountKey(accountKey);
    const prev = this.locks.get(safeKey) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    this.locks.set(safeKey, next);
    return next;
  }

  async read(accountKey: string): Promise<RpgMeta> {
    const path = this.filePathFor(accountKey);
    try {
      const raw = await readFile(path, 'utf8');
      return RpgMetaSchema.parse(JSON.parse(raw));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return createDefaultRpgMeta();
      }
      throw new RpgMetaError('RPG_META_INVALID', '本地 RPG 元数据损坏或格式无效，已拒绝静默覆盖。');
    }
  }

  private async writeAtomic(accountKey: string, meta: RpgMeta): Promise<RpgMeta> {
    const validated = RpgMetaSchema.parse(meta);
    const path = this.filePathFor(accountKey);
    await mkdir(dirname(path), { recursive: true });
    const tmpPath = `${path}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tmpPath, JSON.stringify(validated, null, 2) + '\n', 'utf8');
    await rename(tmpPath, path);
    return validated;
  }

  async updatePrefs(accountKey: string, rawPatch: RpgPrefsPatch): Promise<RpgMeta> {
    const patch = RpgPrefsPatchSchema.parse(rawPatch);
    return this.serialize(accountKey, async () => {
      const current = await this.read(accountKey);
      const seenBriefings = patch.markBriefingSeen
        ? [...new Set([...current.seenBriefings, patch.markBriefingSeen])].slice(-64)
        : current.seenBriefings;
      const seenAchievements = patch.markAchievementsSeen?.length
        ? [...new Set([...current.seenAchievements, ...patch.markAchievementsSeen])].slice(-128)
        : current.seenAchievements;
      const next: RpgMeta = RpgMetaSchema.parse({
        ...current,
        ...(patch.sfxEnabled !== undefined ? { sfxEnabled: patch.sfxEnabled } : {}),
        ...(patch.auditMode !== undefined ? { auditMode: patch.auditMode } : {}),
        ...(patch.equippedTitleId !== undefined ? { equippedTitleId: patch.equippedTitleId } : {}),
        ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
        ...(patch.schoolLabel !== undefined ? { schoolLabel: patch.schoolLabel } : {}),
        ...(patch.optOutPublicRank !== undefined ? { optOutPublicRank: patch.optOutPublicRank } : {}),
        seenBriefings,
        seenAchievements,
        updatedAt: this.now(),
      });
      return this.writeAtomic(accountKey, next);
    });
  }

  async tagSession(accountKey: string, sessionId: string, rawTag: SessionTag): Promise<RpgMeta> {
    const tag = SessionTagSchema.parse(rawTag);
    const trimmedId = sessionId.trim();
    if (!trimmedId || trimmedId.length > 80) {
      throw new RpgMetaError('RPG_META_INVALID', '会话标识不合法。');
    }
    return this.serialize(accountKey, async () => {
      const current = await this.read(accountKey);
      const nextTags = { ...current.sessionTags, [trimmedId]: tag };
      const keys = Object.keys(nextTags);
      if (keys.length > 200) {
        const sorted = keys.sort((a, b) => (nextTags[a]?.createdAt ?? 0) - (nextTags[b]?.createdAt ?? 0));
        for (const oldKey of sorted.slice(0, keys.length - 200)) {
          delete nextTags[oldKey];
        }
      }
      return this.writeAtomic(accountKey, {
        ...current,
        sessionTags: nextTags,
        updatedAt: this.now(),
      });
    });
  }

  async grantCoins(accountKey: string, input: GrantCoinsInput) {
    return this.serialize(accountKey, async () => {
      const current = await this.read(accountKey);
      const res = applyCoinEarn(current, input, this.now());
      if (!res.replayed && res.credited > 0) {
        await this.writeAtomic(accountKey, res.meta);
      }
      return res;
    });
  }

  async redeemCoins(accountKey: string, input: RedeemCoinsInput) {
    return this.serialize(accountKey, async () => {
      const current = await this.read(accountKey);
      const res = applyCoinRedeem(current, input, this.now());
      if (!res.ok) {
        throw new RpgMetaError(res.code, res.message);
      }
      if (!res.replayed) {
        await this.writeAtomic(accountKey, res.meta);
      }
      return res;
    });
  }
}
