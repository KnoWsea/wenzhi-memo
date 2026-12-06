import type { EbbinghausRecord, KnowledgePoint } from '../types';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** 默认答对后的冷却期：24 小时内不重复出题（除非已进入错题本且到期） */
export const CORRECT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** 永久不再展示标记截止时间戳（公元 3000 年） */
export const PERMANENT_SNOOZE_UNTIL = 32503680000000;

export const SNOOZE_OPTIONS: Array<{ key: string; label: string; days: number | null }> = [
  { key: '7d', label: '7天不现', days: 7 },
  { key: '15d', label: '15天不现', days: 15 },
  { key: '30d', label: '30天不现', days: 30 },
  { key: 'forever', label: '永久已熟', days: null },
];

export function isPointSnoozed(
  snoozedUntil: Record<string, number>,
  pointId: string,
  now: number = Date.now()
): boolean {
  const until = snoozedUntil[pointId] ?? 0;
  return until > now;
}

export function formatSnoozeRemaining(until: number, now: number = Date.now()): string {
  if (until >= PERMANENT_SNOOZE_UNTIL - DAY_MS) return '永久不再展示';
  const remainMs = Math.max(0, until - now);
  const days = Math.ceil(remainMs / DAY_MS);
  if (days <= 1) return '剩 1 天';
  return `剩 ${days} 天`;
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface SmartQueueResult {
  ids: string[];
  allSnoozed: boolean;
  usedCooldownFallback: boolean;
  snoozedSkippedCount: number;
  cooldownSkippedCount: number;
}

/**
 * 智能防重复抽题器：
 * 1. 严格跳过处于「已记熟」静默期内的题目
 * 2. 优先级：未练新题 -> 错题本已到期题 -> 超过 24 小时前答对的老题（按最久未练优先 + 轻度洗牌）
 * 3. 若以上非冷却题目不足 count，直接返回现有非冷却题，绝不拿今天刚答对的题凑数；
 *    仅当范围内全部非静默题今天都刚答对过（0 道非冷却题）时，才按最早答对顺序回退复习并提示用户。
 */
export function pickSmartPracticeIds(params: {
  pool: KnowledgePoint[];
  count: number;
  practicedSet: Set<string>;
  lastCorrectAt: Record<string, number>;
  snoozedUntil: Record<string, number>;
  ebbinghaus: Record<string, EbbinghausRecord>;
  now?: number;
  cooldownMs?: number;
}): SmartQueueResult {
  const {
    pool,
    count,
    practicedSet,
    lastCorrectAt,
    snoozedUntil,
    ebbinghaus,
    now = Date.now(),
    cooldownMs = CORRECT_COOLDOWN_MS,
  } = params;

  const activePool: KnowledgePoint[] = [];
  let snoozedSkippedCount = 0;

  for (const item of pool) {
    if (isPointSnoozed(snoozedUntil, item.id, now)) {
      snoozedSkippedCount += 1;
    } else {
      activePool.push(item);
    }
  }

  if (activePool.length === 0) {
    return {
      ids: [],
      allSnoozed: pool.length > 0,
      usedCooldownFallback: false,
      snoozedSkippedCount,
      cooldownSkippedCount: 0,
    };
  }

  const unseen: KnowledgePoint[] = [];
  const dueWrong: KnowledgePoint[] = [];
  const cooledOld: KnowledgePoint[] = [];
  const recentCorrect: KnowledgePoint[] = [];

  for (const item of activePool) {
    const eb = ebbinghaus[item.id];
    const isDueWrong = Boolean(eb && !eb.mastered && eb.nextReviewAt <= now);
    if (isDueWrong) {
      dueWrong.push(item);
      continue;
    }
    const lastOk = lastCorrectAt[item.id] ?? 0;
    const isInCooldown = lastOk > 0 && now - lastOk < cooldownMs;
    if (isInCooldown) {
      recentCorrect.push(item);
      continue;
    }
    if (!practicedSet.has(item.id) && lastOk === 0) {
      unseen.push(item);
    } else {
      cooledOld.push(item);
    }
  }

  // Tier 1: 随机新题；Tier 2: 按最早到期的错题；Tier 3: 超过冷却期的老题（优先最久没练过的）
  const tier1 = fisherYatesShuffle(unseen);
  const tier2 = [...dueWrong].sort(
    (a, b) => (ebbinghaus[a.id]?.nextReviewAt ?? 0) - (ebbinghaus[b.id]?.nextReviewAt ?? 0)
  );
  // 对超过冷却期的老题：先按最早答对时间分组，在老题中适度洗牌避免固定顺序
  const tier3Sorted = [...cooledOld].sort(
    (a, b) => (lastCorrectAt[a.id] ?? 0) - (lastCorrectAt[b.id] ?? 0)
  );
  const tier3Top = fisherYatesShuffle(tier3Sorted.slice(0, Math.max(count * 2, 30)));
  const tier3Rest = fisherYatesShuffle(tier3Sorted.slice(tier3Top.length));

  const eligible = [...tier1, ...tier2, ...tier3Top, ...tier3Rest];

  if (eligible.length > 0) {
    // 若同时存在新题与到期错题，在本次取出的切片内适度混排，不让人全被错题堵在开头
    const selected = eligible.slice(0, count);
    return {
      ids: fisherYatesShuffle(selected).map((x) => x.id),
      allSnoozed: false,
      usedCooldownFallback: false,
      snoozedSkippedCount,
      cooldownSkippedCount: recentCorrect.length,
    };
  }

  // 所有非静默题今天都已经答对过：按最早答对顺序取回最早那一批供主动回顾
  const oldestFirst = [...recentCorrect].sort(
    (a, b) => (lastCorrectAt[a.id] ?? 0) - (lastCorrectAt[b.id] ?? 0)
  );
  return {
    ids: oldestFirst.slice(0, count).map((x) => x.id),
    allSnoozed: false,
    usedCooldownFallback: true,
    snoozedSkippedCount,
    cooldownSkippedCount: recentCorrect.length,
  };
}
