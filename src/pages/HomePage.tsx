import React, { useMemo } from 'react';
import { ArrowRight, Brain, Cloud, CloudOff, Flame, GitCompareArrows, Loader2, Shuffle, Target } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { buildReviewSchedule } from '../engine/ebbinghaus';
import { isPointSnoozed, pickSmartPracticeIds } from '../engine/queueBuilder';
import { Mascot } from '../components/Mascot';
import type { PracticeMode } from '../types';

export interface PracticeLaunchConfig {
  title: string;
  pointIds: string[];
  isReviewSession?: boolean;
  /** 限定自动插队到期错题的章节范围 */
  scopeChapter?: string;
  /** 限定自动插队到期错题的题型范围 */
  scopeKind?: 'cloze' | 'choice';
}

interface HomePageProps {
  onStartPractice: (config: PracticeLaunchConfig) => void;
  onGoReview: () => void;
}

const CHAPTER_BARS = [
  'bg-[#F2667D]',
  'bg-[#F59E3F]',
  'bg-[#34B37E]',
  'bg-[#4F92F5]',
  'bg-[#8E6CEF]',
  'bg-[#F47B60]',
];
const CHAPTER_DOTS = [
  'bg-[#FFF0F3] text-[#D94B63]',
  'bg-[#FFF6E8] text-[#C8761A]',
  'bg-[#E9FBF2] text-[#259164]',
  'bg-[#EEF5FF] text-[#3272D4]',
  'bg-[#F3EEFF] text-[#6E4BD1]',
  'bg-[#FFF1EC] text-[#D45538]',
];

export const HomePage: React.FC<HomePageProps> = ({ onStartPractice, onGoReview }) => {
  const {
    bank,
    pointsById,
    ebbinghaus,
    practicedIds,
    lastCorrectAt,
    snoozedUntil,
    confuseGroups,
    todayStats,
    streakDays,
    settings,
    updateSettings,
    authSession,
    syncStatus,
    hasUnsyncedChanges,
    syncNow,
    showToast,
  } = useAppStore();

  const nowTs = Date.now();
  const schedule = useMemo(
    () => buildReviewSchedule(ebbinghaus, nowTs, snoozedUntil),
    [ebbinghaus, snoozedUntil, nowTs]
  );

  const chapters = useMemo(() => {
    const map = new Map<
      string,
      { name: string; shortName: string; items: typeof bank.items; ids: string[]; choiceCount: number }
    >();
    for (const item of bank.items) {
      let entry = map.get(item.chapter);
      if (!entry) {
        entry = {
          name: item.chapter,
          shortName: item.chapter.replace(/^第[一二三四五六七八九十百\d]+章\s*/, ''),
          items: [],
          ids: [],
          choiceCount: 0,
        };
        map.set(item.chapter, entry);
      }
      entry.items.push(item);
      entry.ids.push(item.id);
      if (item.kind === 'choice') {
        entry.choiceCount += 1;
      }
    }
    return Array.from(map.values());
  }, [bank.items]);

  const practicedSet = useMemo(() => new Set(practicedIds), [practicedIds]);

  const confuseSummary = useMemo(() => {
    const ids: string[] = [];
    const seen = new Set<string>();
    let activeGroups = 0;
    for (const g of confuseGroups) {
      const valid = g.pointIds.filter((id) => pointsById.has(id));
      if (valid.length > 0) activeGroups += 1;
      for (const id of valid) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    }
    return { groupCount: activeGroups, pointIds: ids };
  }, [confuseGroups, pointsById]);

  const launchSmartRandomSession = () => {
    const clozePool = bank.items.filter((x) => x.kind !== 'choice');
    const sourcePool = clozePool.length > 0 ? clozePool : bank.items;
    const picked = pickSmartPracticeIds({
      pool: sourcePool,
      count: 15,
      practicedSet,
      lastCorrectAt,
      snoozedUntil,
      ebbinghaus,
    });

    if (picked.allSnoozed || picked.ids.length === 0) {
      showToast('全部挖空题均已标为记熟，可在「资料库 → 已记熟」随时恢复');
      return;
    }
    if (picked.usedCooldownFallback) {
      showToast('今天所有未熟题目都已答对过，为你按最早答对顺序复盘～');
    }

    onStartPractice({
      title: '随机挖空',
      pointIds: picked.ids,
      scopeKind: 'cloze',
    });
  };

  const accuracy =
    todayStats.practicedCount > 0
      ? Math.round((todayStats.correctCount / todayStats.practicedCount) * 100)
      : null;

  const mascotMood =
    schedule.dueList.length > 0 ? 'study' : todayStats.practicedCount >= 10 ? 'celebrate' : 'happy';

  const modes: Array<{ key: PracticeMode; label: string }> = [
    { key: 'pick', label: '点选' },
    { key: 'type', label: '默写' },
    { key: 'reveal', label: '自测' },
  ];

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4 md:space-y-5">
      {/* 极简问候 + 团子 + 一行小指标 */}
      <header className="mochi-card px-4 md:px-6 py-3.5 md:py-5 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-[#433226]">老丢丢背诵</h1>
            {authSession && (
              <button
                type="button"
                onClick={() => void syncNow(true)}
                title="点击立即同步到 GitHub"
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                  syncStatus === 'offline' || syncStatus === 'error'
                    ? 'bg-[#FFF3E6] text-[#C8761A]'
                    : syncStatus === 'syncing'
                      ? 'bg-[#EEF5FF] text-[#3272D4]'
                      : hasUnsyncedChanges
                        ? 'bg-[#FFF6E8] text-[#B87318]'
                        : 'bg-[#E9FBF2] text-[#259164]'
                }`}
              >
                {syncStatus === 'syncing' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : syncStatus === 'offline' || syncStatus === 'error' ? (
                  <CloudOff className="h-3 w-3" />
                ) : (
                  <Cloud className="h-3 w-3" />
                )}
                <span className="max-w-[78px] truncate">{authSession.username}</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs md:text-sm font-bold text-[#836C5B] tabular-nums">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-cream)] border border-[var(--border-soft)] px-2.5 md:px-3 py-0.5 md:py-1">
              <Target className="h-3.5 w-3.5 text-[var(--primary)]" />
              {todayStats.practicedCount}
              {accuracy !== null ? ` · ${accuracy}%` : ''}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-cream)] border border-[var(--border-soft)] px-2.5 md:px-3 py-0.5 md:py-1">
              <Flame className="h-3.5 w-3.5 text-[#F59E3F]" />
              {streakDays}天
            </span>
            <span className="text-[11px] md:text-xs text-[#A08A78]">
              {practicedIds.length}/{bank.totalCount}
            </span>
          </div>
        </div>
        <Mascot mood={mascotMood} size={74} className="shrink-0 animate-float-gentle md:scale-110" />
      </header>

      {/* 平板双栏布局：左侧开刷主卡 + 到期复习，右侧三大章节 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 items-start">
        <div className="lg:col-span-6 space-y-4">
          {/* 到期错题轻提示条（仅到期时显示） */}
          {schedule.dueList.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onStartPractice({
                  title: '到期复习',
                  pointIds: schedule.dueList.map((r) => r.pointId),
                  isReviewSession: true,
                })
              }
              className="w-full rounded-[20px] border-2 border-[#9AC4FA] bg-[#EEF5FF] px-4 py-3.5 flex items-center justify-between cursor-pointer active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5">
                <Brain className="h-5 w-5 text-[#4F92F5]" />
                <span className="text-sm font-extrabold text-[#2B4C7E]">到期错题复习</span>
                <span className="rounded-full bg-[#E54865] px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                  {schedule.dueList.length}
                </span>
              </div>
              <ArrowRight className="h-4 w-4 text-[#4F92F5]" />
            </button>
          )}

          {/* 易混对比专练入口（建组后显示） */}
          {confuseSummary.pointIds.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onStartPractice({
                  title: '易混对比强化',
                  pointIds: confuseSummary.pointIds,
                })
              }
              className="w-full rounded-[20px] border-2 border-[#D4C3FA] bg-[#F6F2FF] px-4 py-3 flex items-center justify-between cursor-pointer active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5">
                <GitCompareArrows className="h-5 w-5 text-[#7B52E6]" />
                <span className="text-sm font-extrabold text-[#5E38C4]">易混对比专练</span>
                <span className="rounded-full bg-[#7B52E6] px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                  {confuseSummary.groupCount} 组 · {confuseSummary.pointIds.length} 题
                </span>
              </div>
              <ArrowRight className="h-4 w-4 text-[#7B52E6]" />
            </button>
          )}

          {/* 核心主按钮区 */}
          <section className="mochi-card p-4 md:p-5 space-y-3.5">
            <div className="grid grid-cols-3 gap-2">
              {modes.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => updateSettings({ practiceMode: m.key })}
                  className={`rounded-2xl border-2 py-2.5 text-xs md:text-sm font-extrabold transition-all cursor-pointer ${
                    settings.practiceMode === m.key
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                      : 'border-[var(--border-soft)] bg-[var(--bg-cream)] text-[#836C5B]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={launchSmartRandomSession}
              className="mochi-btn-primary w-full py-3.5 md:py-4 px-4 flex items-center justify-center gap-2 text-base font-extrabold"
            >
              <Shuffle className="h-5 w-5" />
              开始随机挖空
            </button>
          </section>

          {schedule.activeList.length > 0 && schedule.dueList.length === 0 && (
            <button
              type="button"
              onClick={onGoReview}
              className="w-full text-center text-xs md:text-sm font-bold text-[#836C5B] py-1 cursor-pointer"
            >
              错题本 {schedule.activeList.length} 题 · 查看复习时间 →
            </button>
          )}
        </div>

        {/* 章节列表 */}
        <section className="lg:col-span-6 space-y-2.5 md:space-y-3">
          {chapters.map((ch, idx) => {
            const doneCount = ch.ids.filter(
              (id) => practicedSet.has(id) || isPointSnoozed(snoozedUntil, id, nowTs)
            ).length;
            const snoozedCount = ch.ids.filter((id) => isPointSnoozed(snoozedUntil, id, nowTs)).length;
            const pct = ch.ids.length > 0 ? Math.round((doneCount / ch.ids.length) * 100) : 0;

            return (
              <button
                key={ch.name}
                type="button"
                onClick={() => {
                  const picked = pickSmartPracticeIds({
                    pool: ch.items,
                    count: 20,
                    practicedSet,
                    lastCorrectAt,
                    snoozedUntil,
                    ebbinghaus,
                  });
                  if (picked.allSnoozed || picked.ids.length === 0) {
                    showToast(`「${ch.shortName}」已全部标为记熟，可在「资料库 → 已记熟」恢复`);
                    return;
                  }
                  if (picked.usedCooldownFallback) {
                    showToast(`「${ch.shortName}」今天已全部过完一遍，按最早答对顺序复盘～`);
                  }
                  onStartPractice({
                    title: ch.shortName,
                    pointIds: picked.ids,
                    scopeChapter: ch.name,
                    scopeKind: ch.choiceCount === ch.ids.length ? 'choice' : 'cloze',
                  });
                }}
                className="mochi-card w-full px-4 md:px-5 py-3.5 md:py-4 text-left transition-transform active:scale-[0.99] cursor-pointer space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`rounded-xl px-2.5 py-0.5 text-[11px] md:text-xs font-extrabold tabular-nums shrink-0 ${
                        CHAPTER_DOTS[idx % CHAPTER_DOTS.length]
                      }`}
                    >
                      {ch.ids.length}
                    </span>
                    <h2 className="text-sm md:text-base font-extrabold text-[#433226] truncate">{ch.shortName}</h2>
                    {ch.choiceCount === ch.ids.length && ch.ids.length > 0 && (
                      <span className="shrink-0 rounded-lg bg-[#EEF5FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                        选择题
                      </span>
                    )}
                    {snoozedCount > 0 && (
                      <span className="shrink-0 rounded-lg bg-[#E9FBF2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D7F57] tabular-nums">
                        已熟 {snoozedCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs md:text-sm font-bold text-[#A08A78] tabular-nums">
                    <span>{pct}%</span>
                    <ArrowRight className="h-4 w-4" />
                  </div>
                </div>

                <div className="h-1.5 md:h-2 overflow-hidden rounded-full bg-[#F5ECE2]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      CHAPTER_BARS[idx % CHAPTER_BARS.length]
                    }`}
                    style={{ width: `${Math.max(pct, doneCount > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
};
