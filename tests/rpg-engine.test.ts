import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyCoinEarn,
  applyCoinRedeem,
  createDefaultRpgMeta,
  DAILY_COIN_CAP,
} from '../apps/desktop/src/shared/rpg.ts';
import { RpgMetaError, RpgMetaStore } from '../apps/desktop/src/main/rpg-meta-store.ts';
import {
  buildRedactedChallengeCard,
  computeReportRank,
  deriveAchievements,
  deriveRankTier,
  deriveSkillTree,
  getCampaignChapters,
  judgeTurn,
} from '../apps/desktop/src/renderer/lib/rpg-engine.ts';
import { createDemoShowcaseBridge, createInitialDemoMeta } from '../apps/desktop/src/renderer/lib/demo-showcase.ts';
import { createBrowserPreviewBridge } from '../apps/desktop/src/renderer/lib/preview-fallback.ts';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Coin ledger enforces eventId idempotency and 150/day cap across rollovers', () => {
  const day1Morning = new Date('2026-12-07T09:00:00Z').getTime();
  const day2Morning = new Date('2026-12-08T09:00:00Z').getTime();

  let meta = createDefaultRpgMeta();
  const g1 = applyCoinEarn(meta, { eventId: 'ev-1', delta: 80, reason: '诊断 + 完整场次', timestamp: day1Morning }, day1Morning);
  expect(g1.credited).toBe(80);
  expect(g1.replayed).toBe(false);
  meta = g1.meta;

  // Replay exact same eventId -> zero extra coins minted
  const g1Dup = applyCoinEarn(meta, { eventId: 'ev-1', delta: 80, reason: '诊断 + 完整场次', timestamp: day1Morning }, day1Morning);
  expect(g1Dup.credited).toBe(0);
  expect(g1Dup.replayed).toBe(true);
  expect(g1Dup.skippedReason).toBe('DUPLICATE_EVENT');

  // Another 100 on same day caps cleanly at DAILY_COIN_CAP (150)
  const g2 = applyCoinEarn(meta, { eventId: 'ev-2', delta: 100, reason: '超限测试', timestamp: day1Morning + 60_000 }, day1Morning + 60_000);
  expect(g2.credited).toBe(DAILY_COIN_CAP - 80);
  expect(g2.dailyEarned).toBe(DAILY_COIN_CAP);
  meta = g2.meta;

  const g3 = applyCoinEarn(meta, { eventId: 'ev-3', delta: 30, reason: '当日已满', timestamp: day1Morning + 120_000 }, day1Morning + 120_000);
  expect(g3.credited).toBe(0);
  expect(g3.skippedReason).toBe('DAILY_CAP_REACHED');

  // Next calendar day unlocks fresh daily cap
  const g4 = applyCoinEarn(meta, { eventId: 'ev-4', delta: 50, reason: '次日场次', timestamp: day2Morning }, day2Morning);
  expect(g4.credited).toBe(50);
  expect(g4.meta.coinsBalance).toBe(DAILY_COIN_CAP + 50);

  // Redeem rejects insufficient balance and prevents negative balance
  const failRedeem = applyCoinRedeem(g4.meta, {
    eventId: 'rd-fail',
    orderId: 'ord-fail',
    rewardId: 'bounty-role-topic',
    title: '超额兑换',
    roleId: 'java-backend',
    cost: 500,
    fulfilledKind: 'session',
    targetId: 'ses-x',
    timestamp: day2Morning,
  });
  expect(failRedeem.ok).toBe(false);

  const okRedeem = applyCoinRedeem(g4.meta, {
    eventId: 'rd-ok',
    orderId: 'ord-ok',
    rewardId: 'bounty-arena-sprint',
    title: '禁提示冲刺券',
    roleId: 'java-backend',
    cost: 80,
    fulfilledKind: 'session',
    targetId: 'ses-sprint-1',
    timestamp: day2Morning + 10_000,
  });
  expect(okRedeem.ok).toBe(true);
  if (okRedeem.ok) {
    expect(okRedeem.meta.coinsBalance).toBe(DAILY_COIN_CAP + 50 - 80);
    expect(okRedeem.meta.rewardOrders).toHaveLength(1);
    const replayRedeem = applyCoinRedeem(okRedeem.meta, {
      eventId: 'rd-ok',
      orderId: 'ord-ok',
      rewardId: 'bounty-arena-sprint',
      title: '禁提示冲刺券',
      roleId: 'java-backend',
      cost: 80,
      fulfilledKind: 'session',
      targetId: 'ses-sprint-1',
      timestamp: day2Morning + 20_000,
    });
    expect(replayRedeem.ok).toBe(true);
    if (replayRedeem.ok) {
      expect(replayRedeem.replayed).toBe(true);
      expect(replayRedeem.meta.coinsBalance).toBe(okRedeem.meta.coinsBalance);
    }
  }
});

test('Rank tier and skill tree ignore Coins/assisted answers and export redacted cards without raw answers', async () => {
  const demoBridge = createDemoShowcaseBridge(createBrowserPreviewBridge());
  const [sesRes, jProfRes, jLearnRes, repRes, ansRes] = await Promise.all([
    demoBridge.listSessions(),
    demoBridge.getProfile({ roleId: 'java-backend' }),
    demoBridge.getLearningStatus('java-backend'),
    demoBridge.getReport('demo-java-ch2'),
    demoBridge.getAnswerPage('demo-java-ch2'),
  ]);
  expect(sesRes.ok && jProfRes.ok && jLearnRes.ok && repRes.ok && ansRes.ok).toBe(true);
  if (!sesRes.ok || !jProfRes.ok || !jLearnRes.ok || !repRes.ok || !ansRes.ok || !repRes.data) return;

  const metaRichCoins = { ...createInitialDemoMeta(), coinsBalance: 99999 };
  const metaZeroCoins = { ...createInitialDemoMeta(), coinsBalance: 0 };

  const tierRich = deriveRankTier({
    sessions: sesRes.data,
    profiles: { 'java-backend': jProfRes.data },
    learningStatus: { 'java-backend': jLearnRes.data },
    rpgMeta: metaRichCoins,
  });
  const tierZero = deriveRankTier({
    sessions: sesRes.data,
    profiles: { 'java-backend': jProfRes.data },
    learningStatus: { 'java-backend': jLearnRes.data },
    rpgMeta: metaZeroCoins,
  });
  // Coins MUST NOT inflate RP!
  expect(tierRich.rp).toBe(tierZero.rp);
  expect(tierRich.isPrototype).toBe(true);
  expect(tierRich.rp).toBeGreaterThan(600);

  const tree = deriveSkillTree(jProfRes.data);
  expect(tree.find((n) => n.skillId === 'spring-transactions')?.stageLabel).toBe('精通');
  expect(tree.find((n) => n.skillId === 'database-concurrency')?.assistedExcludedCount).toBe(1);

  const chapters = getCampaignChapters('java-backend', {
    sessions: sesRes.data,
    profiles: { 'java-backend': jProfRes.data },
    learningStatus: { 'java-backend': jLearnRes.data },
    rpgMeta: metaZeroCoins,
  });
  expect(chapters).toHaveLength(4);
  expect(chapters[0]?.cleared).toBe(true);
  expect(chapters[3]?.unlocked).toBe(true);

  const achs = deriveAchievements({
    sessions: sesRes.data,
    profiles: { 'java-backend': jProfRes.data },
    learningStatus: { 'java-backend': jLearnRes.data },
    rpgMeta: metaZeroCoins,
  });
  expect(achs.find((a) => a.id === 'first-dive')?.unlocked).toBe(true);
  expect(achs.find((a) => a.id === 'arena-no-hint')?.unlocked).toBe(true);

  const rank = computeReportRank(repRes.data);
  expect(rank.grade).toBe('A'); // Average of independent scored answers (0.88 + 0.74)/2 = 0.81 -> A, excludes 0.56 hint-assisted!
  expect(rank.assistedCount).toBe(1);

  const card = buildRedactedChallengeCard(repRes.data, metaZeroCoins, 'java-backend', '高精度校准员');
  const serialized = JSON.stringify(card);
  expect(serialized).not.toContain('Spring 声明式事务基于 AOP 动态代理实现');
  expect(serialized).not.toContain('互斥锁重建配合逻辑过期时间');
  expect(card.digest).toHaveLength(8);

  // DEMO bridge blocks all writes honestly
  const blockedWrite = await demoBridge.grantCoins({ eventId: 'x', delta: 10, reason: 'hack' });
  expect(blockedWrite.ok).toBe(false);
  if (!blockedWrite.ok) expect(blockedWrite.code).toBe('DEMO_READ_ONLY');

  // Turn judgment distinctions
  expect(judgeTurn(ansRes.data.items[0]!, 1, { needsClarification: false })?.verdict).toBe('CRITICAL');
  expect(judgeTurn(ansRes.data.items[2]!, 2, { needsClarification: false })?.verdict).toBe('ASSISTED');
  expect(judgeTurn(ansRes.data.items[3]!, 2, { needsClarification: false })?.verdict).toBe('GUARD');
});

test('RpgMetaStore persists per account strictly outside profiles/<accountKey>', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'rpg-store-'));
  tempDirs.push(userDataDir);

  const store = new RpgMetaStore(userDataDir, () => 1700000100000);
  expect(store.filePathFor('guest').startsWith(join(userDataDir, 'rpg-meta'))).toBe(true);
  expect(store.filePathFor('guest').includes(join(userDataDir, 'profiles'))).toBe(false);

  await store.grantCoins('guest', { eventId: 'g-1', delta: 50, reason: 'guest session' });
  await store.updatePrefs('user-2', { sfxEnabled: false, auditMode: true, optOutPublicRank: true });

  const guestMeta = await store.read('guest');
  const user2Meta = await store.read('user-2');
  expect(guestMeta.coinsBalance).toBe(50);
  expect(user2Meta.coinsBalance).toBe(0);
  expect(user2Meta.sfxEnabled).toBe(false);
  expect(user2Meta.auditMode).toBe(true);
  expect(existsSync(join(userDataDir, 'profiles'))).toBe(false);

  await expect(
    store.redeemCoins('user-2', {
      eventId: 'rd-err',
      orderId: 'ord-err',
      rewardId: 'bounty-weakness-card',
      title: '悬赏卡',
      roleId: 'java-backend',
      cost: 100,
      fulfilledKind: 'assignment',
      targetId: 'a1',
    }),
  ).rejects.toThrow(RpgMetaError);
});
