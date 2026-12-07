import { z } from 'zod';
import { RoleIdSchema } from '../../../../packages/contracts/src/tools.ts';

export const DAILY_COIN_CAP = 150;

export function localDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const CoinTransactionSchema = z
  .object({
    id: z.string().min(1).max(80),
    eventId: z.string().min(1).max(120),
    timestamp: z.number().int().nonnegative(),
    dayKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    delta: z.number().int(),
    reason: z.string().min(1).max(120),
    category: z.enum(['earn', 'redeem']),
    detail: z.string().max(160).optional(),
  })
  .strict();

export const RewardOrderSchema = z
  .object({
    id: z.string().min(1).max(80),
    rewardId: z.string().min(1).max(80),
    title: z.string().min(1).max(120),
    roleId: RoleIdSchema,
    skillId: z.string().min(1).max(80).optional(),
    cost: z.number().int().positive(),
    createdAt: z.number().int().nonnegative(),
    fulfilledKind: z.enum(['assignment', 'session']),
    targetId: z.string().min(1).max(120),
  })
  .strict();

export const SessionTagSchema = z
  .object({
    kind: z.enum(['campaign', 'weekly', 'arena-standard', 'bounty', 'free']),
    chapterId: z.string().min(1).max(40).optional(),
    weeklyId: z.string().min(1).max(80).optional(),
    title: z.string().min(1).max(120),
    hintsDisabled: z.boolean(),
    targetQuestions: z.number().int().min(1).max(12).optional(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict();

export const RpgMetaSchema = z
  .object({
    version: z.literal(1),
    sfxEnabled: z.boolean().default(true),
    auditMode: z.boolean().default(false),
    equippedTitleId: z.string().min(1).max(60).default('novice-diver'),
    nickname: z.string().trim().min(1).max(32).default('深潜候选人'),
    schoolLabel: z.string().trim().min(1).max(48).default('本校 · 计算机相关专业'),
    optOutPublicRank: z.boolean().default(false),
    seenBriefings: z.array(z.string().min(1).max(60)).max(64).default([]),
    seenAchievements: z.array(z.string().min(1).max(60)).max(128).default([]),
    coinsBalance: z.number().int().nonnegative().default(0),
    coinLedger: z.array(CoinTransactionSchema).max(500).default([]),
    rewardOrders: z.array(RewardOrderSchema).max(200).default([]),
    sessionTags: z.record(z.string(), SessionTagSchema).default({}),
    updatedAt: z.number().int().nonnegative().default(0),
  })
  .strict();

export const RpgPrefsPatchSchema = z
  .object({
    sfxEnabled: z.boolean().optional(),
    auditMode: z.boolean().optional(),
    equippedTitleId: z.string().min(1).max(60).optional(),
    nickname: z.string().trim().min(1).max(32).optional(),
    schoolLabel: z.string().trim().min(1).max(48).optional(),
    optOutPublicRank: z.boolean().optional(),
    markBriefingSeen: z.string().min(1).max(60).optional(),
    markAchievementsSeen: z.array(z.string().min(1).max(60)).max(64).optional(),
  })
  .strict();

export const GrantCoinsInputSchema = z
  .object({
    eventId: z.string().min(1).max(120),
    delta: z.number().int().positive().max(DAILY_COIN_CAP),
    reason: z.string().min(1).max(120),
    timestamp: z.number().int().nonnegative().optional(),
    detail: z.string().max(160).optional(),
  })
  .strict();

export const RedeemCoinsInputSchema = z
  .object({
    eventId: z.string().min(1).max(120),
    orderId: z.string().min(1).max(80),
    rewardId: z.string().min(1).max(80),
    title: z.string().min(1).max(120),
    roleId: RoleIdSchema,
    skillId: z.string().min(1).max(80).optional(),
    cost: z.number().int().positive().max(2000),
    fulfilledKind: z.enum(['assignment', 'session']),
    targetId: z.string().min(1).max(120),
    timestamp: z.number().int().nonnegative().optional(),
  })
  .strict();

export type CoinTransaction = z.infer<typeof CoinTransactionSchema>;
export type RewardOrder = z.infer<typeof RewardOrderSchema>;
export type SessionTag = z.infer<typeof SessionTagSchema>;
export type RpgMeta = z.infer<typeof RpgMetaSchema>;
export type RpgPrefsPatch = z.infer<typeof RpgPrefsPatchSchema>;
export type GrantCoinsInput = z.infer<typeof GrantCoinsInputSchema>;
export type RedeemCoinsInput = z.infer<typeof RedeemCoinsInputSchema>;

export function createDefaultRpgMeta(): RpgMeta {
  return RpgMetaSchema.parse({ version: 1 });
}

export function earnedCoinsOnDay(meta: RpgMeta, dayKey: string): number {
  let sum = 0;
  for (const tx of meta.coinLedger) {
    if (tx.category === 'earn' && tx.dayKey === dayKey && tx.delta > 0) {
      sum += tx.delta;
    }
  }
  return sum;
}

export function applyCoinEarn(
  meta: RpgMeta,
  input: GrantCoinsInput,
  nowMs: number = input.timestamp ?? Date.now(),
): {
  meta: RpgMeta;
  credited: number;
  replayed: boolean;
  dailyEarned: number;
  skippedReason?: 'DUPLICATE_EVENT' | 'DAILY_CAP_REACHED';
} {
  const parsed = GrantCoinsInputSchema.parse(input);
  const existing = meta.coinLedger.find((tx) => tx.eventId === parsed.eventId);
  const ts = parsed.timestamp ?? nowMs;
  const dayKey = localDayKey(ts);
  const earnedToday = earnedCoinsOnDay(meta, dayKey);
  if (existing) {
    return {
      meta,
      credited: 0,
      replayed: true,
      dailyEarned: earnedToday,
      skippedReason: 'DUPLICATE_EVENT',
    };
  }
  const remaining = Math.max(0, DAILY_COIN_CAP - earnedToday);
  if (remaining <= 0) {
    return {
      meta,
      credited: 0,
      replayed: false,
      dailyEarned: earnedToday,
      skippedReason: 'DAILY_CAP_REACHED',
    };
  }
  const credit = Math.min(parsed.delta, remaining);
  const entry: CoinTransaction = {
    id: `tx-${ts}-${meta.coinLedger.length + 1}`,
    eventId: parsed.eventId,
    timestamp: ts,
    dayKey,
    delta: credit,
    reason: parsed.reason,
    category: 'earn',
    ...(parsed.detail !== undefined ? { detail: parsed.detail } : {}),
  };
  const nextLedger = [...meta.coinLedger, entry].slice(-500);
  const nextMeta = RpgMetaSchema.parse({
    ...meta,
    coinsBalance: meta.coinsBalance + credit,
    coinLedger: nextLedger,
    updatedAt: Math.max(meta.updatedAt, ts),
  });
  return {
    meta: nextMeta,
    credited: credit,
    replayed: false,
    dailyEarned: earnedToday + credit,
  };
}

export function applyCoinRedeem(
  meta: RpgMeta,
  input: RedeemCoinsInput,
  nowMs: number = input.timestamp ?? Date.now(),
): {
  ok: true;
  meta: RpgMeta;
  replayed: boolean;
  order: RewardOrder;
} | {
  ok: false;
  code: 'INSUFFICIENT_COINS';
  message: string;
} {
  const parsed = RedeemCoinsInputSchema.parse(input);
  const existingTx = meta.coinLedger.find((tx) => tx.eventId === parsed.eventId);
  if (existingTx) {
    const existingOrder =
      meta.rewardOrders.find((o) => o.id === parsed.orderId) ??
      ({
        id: parsed.orderId,
        rewardId: parsed.rewardId,
        title: parsed.title,
        roleId: parsed.roleId,
        ...(parsed.skillId !== undefined ? { skillId: parsed.skillId } : {}),
        cost: parsed.cost,
        createdAt: existingTx.timestamp,
        fulfilledKind: parsed.fulfilledKind,
        targetId: parsed.targetId,
      } satisfies RewardOrder);
    return { ok: true, meta, replayed: true, order: existingOrder };
  }
  if (meta.coinsBalance < parsed.cost) {
    return {
      ok: false,
      code: 'INSUFFICIENT_COINS',
      message: `试炼币不足：需要 ${parsed.cost} Coins，当前仅 ${meta.coinsBalance} Coins（提示功能永久免费，无需金币）。`,
    };
  }
  const ts = parsed.timestamp ?? nowMs;
  const dayKey = localDayKey(ts);
  const txEntry: CoinTransaction = {
    id: `tx-${ts}-${meta.coinLedger.length + 1}`,
    eventId: parsed.eventId,
    timestamp: ts,
    dayKey,
    delta: -parsed.cost,
    reason: `兑换：${parsed.title}`,
    category: 'redeem',
    detail: `${parsed.fulfilledKind}:${parsed.targetId}`,
  };
  const order: RewardOrder = {
    id: parsed.orderId,
    rewardId: parsed.rewardId,
    title: parsed.title,
    roleId: parsed.roleId,
    ...(parsed.skillId !== undefined ? { skillId: parsed.skillId } : {}),
    cost: parsed.cost,
    createdAt: ts,
    fulfilledKind: parsed.fulfilledKind,
    targetId: parsed.targetId,
  };
  const nextMeta = RpgMetaSchema.parse({
    ...meta,
    coinsBalance: meta.coinsBalance - parsed.cost,
    coinLedger: [...meta.coinLedger, txEntry].slice(-500),
    rewardOrders: [...meta.rewardOrders, order].slice(-200),
    updatedAt: Math.max(meta.updatedAt, ts),
  });
  return { ok: true, meta: nextMeta, replayed: false, order };
}
