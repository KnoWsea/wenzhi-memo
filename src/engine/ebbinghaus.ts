import type { EbbinghausRecord } from '../types';

export interface EbbinghausStageConfig {
  stage: number;
  label: string;
  shortLabel: string;
  intervalMs: number;
  description: string;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * 标准艾宾浩斯遗忘曲线 8 阶段复习间隔
 * 第1次 5分钟 -> 第2次 30分钟 -> 第3次 12小时 -> 第4次 1天 ->
 * 第5次 2天 -> 第6次 4天 -> 第7次 7天 -> 第8次 15天 -> 已牢记
 */
export const EBBINGHAUS_STAGES: EbbinghausStageConfig[] = [
  { stage: 0, label: '第1轮 · 5分钟后', shortLabel: '5分钟', intervalMs: 5 * MINUTE, description: '瞬时记忆巩固，防止马上忘记' },
  { stage: 1, label: '第2轮 · 30分钟后', shortLabel: '30分钟', intervalMs: 30 * MINUTE, description: '短时记忆强化，锁住易错词' },
  { stage: 2, label: '第3轮 · 12小时后', shortLabel: '12小时', intervalMs: 12 * HOUR, description: '跨半日回忆提取，对抗遗忘陡坡' },
  { stage: 3, label: '第4轮 · 1天后', shortLabel: '1天', intervalMs: 1 * DAY, description: '次日睡眠巩固，转为中期记忆' },
  { stage: 4, label: '第5轮 · 2天后', shortLabel: '2天', intervalMs: 2 * DAY, description: '间隔提取，分辨相似干扰词' },
  { stage: 5, label: '第6轮 · 4天后', shortLabel: '4天', intervalMs: 4 * DAY, description: '长效抗遗忘，稳定考场输出' },
  { stage: 6, label: '第7轮 · 7天后', shortLabel: '7天', intervalMs: 7 * DAY, description: '周度回炉检测，查漏补缺' },
  { stage: 7, label: '第8轮 · 15天后', shortLabel: '15天', intervalMs: 15 * DAY, description: '终极长时记忆封印，稳拿考点' },
];

export type ReviewOutcome = 'correct' | 'fuzzy' | 'wrong';

/**
 * 根据本次答题结果更新艾宾浩斯错题记录
 * - 答错（wrong）：立刻加入错题本 / 重置回阶段 0（5分钟后复习），记录错误词
 * - 模糊（fuzzy）：若已在错题本则保持当前阶段或回退1阶，未在则加入阶段 1（30分钟后）
 * - 答对（correct）：若在错题本中则晋级下一阶段；阶段7答对后升级为已牢记（stage=8）
 */
export function applyReviewOutcome(
  existing: EbbinghausRecord | undefined,
  pointId: string,
  outcome: ReviewOutcome,
  missedWords: string[] = [],
  now: number = Date.now()
): EbbinghausRecord | undefined {
  if (outcome === 'wrong') {
    const mergedMissed = Array.from(
      new Set([...missedWords, ...(existing?.missedWords ?? [])])
    ).slice(0, 6);
    return {
      pointId,
      stage: 0,
      wrongCount: (existing?.wrongCount ?? 0) + 1,
      correctStreak: 0,
      lastWrongAt: now,
      lastReviewedAt: now,
      nextReviewAt: now + EBBINGHAUS_STAGES[0].intervalMs,
      missedWords: mergedMissed,
      mastered: false,
    };
  }

  if (outcome === 'fuzzy') {
    const nextStage = existing ? Math.max(0, existing.stage - 1) : 1;
    const cfg = EBBINGHAUS_STAGES[nextStage];
    const mergedMissed = Array.from(
      new Set([...missedWords, ...(existing?.missedWords ?? [])])
    ).slice(0, 6);
    return {
      pointId,
      stage: nextStage,
      wrongCount: existing?.wrongCount ?? 1,
      correctStreak: 0,
      lastWrongAt: existing?.lastWrongAt ?? now,
      lastReviewedAt: now,
      nextReviewAt: now + cfg.intervalMs,
      missedWords: mergedMissed,
      mastered: false,
    };
  }

  // outcome === 'correct'
  if (!existing) {
    // 平时练习直接一次答对，不需要进错题本
    return undefined;
  }

  const nextStage = existing.stage + 1;
  if (nextStage >= EBBINGHAUS_STAGES.length) {
    return {
      ...existing,
      stage: EBBINGHAUS_STAGES.length,
      correctStreak: existing.correctStreak + 1,
      lastReviewedAt: now,
      nextReviewAt: now + 30 * DAY,
      mastered: true,
    };
  }

  return {
    ...existing,
    stage: nextStage,
    correctStreak: existing.correctStreak + 1,
    lastReviewedAt: now,
    nextReviewAt: now + EBBINGHAUS_STAGES[nextStage].intervalMs,
    mastered: false,
  };
}

/**
 * 估算该条错题当前的记忆保留率（0 ~ 100%）
 */
export function estimateMemoryRetention(record: EbbinghausRecord, now: number = Date.now()): number {
  if (record.mastered) return 98;
  const stageCfg = EBBINGHAUS_STAGES[Math.min(record.stage, EBBINGHAUS_STAGES.length - 1)];
  const elapsed = Math.max(0, now - record.lastReviewedAt);
  // 使 nextReviewAt 时刻的保留率大约落在 55%~60%（最佳检索巩固点）
  const stability = stageCfg.intervalMs / 0.55;
  const retention = Math.exp(-elapsed / Math.max(stability, 1));
  return Math.max(12, Math.min(99, Math.round(retention * 100)));
}

export interface ScheduleBucket {
  key: 'due' | 'today' | 'tomorrow' | 'week' | 'later';
  title: string;
  subtitle: string;
  items: EbbinghausRecord[];
}

export function buildReviewSchedule(
  records: Record<string, EbbinghausRecord>,
  now: number = Date.now(),
  snoozedUntil: Record<string, number> = {}
): {
  dueList: EbbinghausRecord[];
  activeList: EbbinghausRecord[];
  masteredList: EbbinghausRecord[];
  buckets: ScheduleBucket[];
} {
  const all = Object.values(records);
  const isSnoozed = (id: string) => (snoozedUntil[id] ?? 0) > now;
  const masteredList = all
    .filter((r) => r.mastered || isSnoozed(r.pointId))
    .sort((a, b) => b.lastReviewedAt - a.lastReviewedAt);
  const activeList = all
    .filter((r) => !r.mastered && !isSnoozed(r.pointId))
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  const dueList = activeList.filter((r) => r.nextReviewAt <= now);

  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const endOfTomorrow = endOfToday.getTime() + DAY;
  const endOfWeek = endOfToday.getTime() + 7 * DAY;

  const todayLater: EbbinghausRecord[] = [];
  const tomorrow: EbbinghausRecord[] = [];
  const withinWeek: EbbinghausRecord[] = [];
  const later: EbbinghausRecord[] = [];

  for (const r of activeList) {
    if (r.nextReviewAt <= now) continue;
    if (r.nextReviewAt <= endOfToday.getTime()) {
      todayLater.push(r);
    } else if (r.nextReviewAt <= endOfTomorrow) {
      tomorrow.push(r);
    } else if (r.nextReviewAt <= endOfWeek) {
      withinWeek.push(r);
    } else {
      later.push(r);
    }
  }

  const buckets: ScheduleBucket[] = [
    { key: 'due', title: '此刻待复习', subtitle: '已到遗忘临界点，趁热巩固', items: dueList },
    { key: 'today', title: '今天稍后', subtitle: '当日短时记忆强化队列', items: todayLater },
    { key: 'tomorrow', title: '明天安排', subtitle: '睡眠巩固后的次日检验', items: tomorrow },
    { key: 'week', title: '未来 2~7 天', subtitle: '中期抗遗忘计划', items: withinWeek },
    { key: 'later', title: '8~15 天后', subtitle: '长时记忆冲刺回炉', items: later },
  ];

  return { dueList, activeList, masteredList, buckets };
}

export function formatRelativeReviewTime(nextReviewAt: number, now: number = Date.now()): string {
  const diff = nextReviewAt - now;
  if (diff <= 0) {
    const overdueMin = Math.floor(Math.abs(diff) / MINUTE);
    if (overdueMin < 1) return '刚刚到期';
    if (overdueMin < 60) return `已到期 ${overdueMin} 分钟`;
    const overdueHr = Math.floor(overdueMin / 60);
    if (overdueHr < 24) return `已到期 ${overdueHr} 小时`;
    return `已到期 ${Math.floor(overdueHr / 24)} 天`;
  }
  if (diff < MINUTE) return '不到 1 分钟后';
  if (diff < HOUR) return `${Math.ceil(diff / MINUTE)} 分钟后`;
  if (diff < DAY) {
    const totalMins = Math.round(diff / MINUTE);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `${hrs}小时${mins}分后` : `${hrs} 小时后`;
  }
  const days = Math.round(diff / DAY);
  const d = new Date(nextReviewAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (days === 1) return `明天 ${hh}:${mm}`;
  return `${days} 天后 (${d.getMonth() + 1}/${d.getDate()})`;
}
