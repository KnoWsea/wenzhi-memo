import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Brain,
  CalendarCheck2,
  Check,
  Cloud,
  CloudOff,
  Flame,
  GitCompareArrows,
  ListChecks,
  Loader2,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  Settings,
  Shuffle,
  Target,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { buildReviewSchedule } from '../engine/ebbinghaus';
import { isPointSnoozed, pickSmartPracticeIds } from '../engine/queueBuilder';
import {
  findRunningStudyTask,
  formatDurationClock,
  formatTimeRange,
  getCategoryStyle,
  getLiveElapsedSec,
  getTasksForDate,
  getTodayDateKey,
  summarizeDatePlan,
} from '../engine/studyPlanEngine';
import { Mascot } from '../components/Mascot';
import type { PracticeMode } from '../types';

export interface PracticeLaunchConfig {
  title: string;
  pointIds: string[];
  isReviewSession?: boolean;
  /** 关闭外部「到期插队」（用于文件夹专练、章节专项、筛选练等，本轮答错的「错题回炉」仍保留） */
  disableDueInterleave?: boolean;
  /** 限定自动插队到期错题的章节范围 */
  scopeChapter?: string;
  /** 限定自动插队到期错题的题型范围 */
  scopeKind?: 'cloze' | 'choice' | 'qa';
}

interface HomePageProps {
  onStartPractice: (config: PracticeLaunchConfig) => void;
  onGoReview: () => void;
  onGoPlan: () => void;
  onGoAbout: () => void;
  hasUpdateDot?: boolean;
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

type ChapterKindFilter = 'all' | 'cloze' | 'choice' | 'qa';

const KIND_TAG_STYLES: Record<
  'cloze' | 'choice' | 'qa',
  { label: string; badgeClass: string; activeTabClass: string }
> = {
  cloze: {
    label: '挖空题',
    badgeClass: 'bg-[#FFF0F3] text-[#D94B63]',
    activeTabClass: 'border-[#F2667D] bg-[#FFF0F3] text-[#D94B63]',
  },
  choice: {
    label: '选择题',
    badgeClass: 'bg-[#EEF5FF] text-[#3272D4]',
    activeTabClass: 'border-[#4F92F5] bg-[#EEF5FF] text-[#2B62BA]',
  },
  qa: {
    label: '问答题',
    badgeClass: 'bg-[#F3EEFF] text-[#6E4BD1]',
    activeTabClass: 'border-[#8E6CEF] bg-[#F3EEFF] text-[#623CC9]',
  },
};

export const HomePage: React.FC<HomePageProps> = ({
  onStartPractice,
  onGoReview,
  onGoPlan,
  onGoAbout,
  hasUpdateDot = false,
}) => {
  const {
    bank,
    pointsById,
    ebbinghaus,
    practicedIds,
    lastCorrectAt,
    snoozedUntil,
    confuseGroups,
    studyTasks,
    startStudyTask,
    pauseStudyTask,
    completeStudyTask,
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

  const todayKey = getTodayDateKey();
  const runningPlanTask = useMemo(() => findRunningStudyTask(studyTasks), [studyTasks]);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [chapterKindFilter, setChapterKindFilter] = useState<ChapterKindFilter>('all');

  useEffect(() => {
    if (!runningPlanTask) return;
    setTickNow(Date.now());
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningPlanTask]);

  const todayPlanTasks = useMemo(
    () => getTasksForDate(studyTasks, todayKey),
    [studyTasks, todayKey]
  );
  const todayPlanSummary = useMemo(
    () => summarizeDatePlan(studyTasks, todayKey, tickNow),
    [studyTasks, todayKey, tickNow]
  );
  const nextPendingTask = useMemo(
    () => todayPlanTasks.find((t) => t.occ.status !== 'done') || null,
    [todayPlanTasks]
  );

  const nowTs = Date.now();
  const schedule = useMemo(
    () => buildReviewSchedule(ebbinghaus, nowTs, snoozedUntil),
    [ebbinghaus, snoozedUntil, nowTs]
  );

  const chapters = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        shortName: string;
        items: typeof bank.items;
        ids: string[];
        clozeItems: typeof bank.items;
        choiceItems: typeof bank.items;
        qaItems: typeof bank.items;
        clozeCount: number;
        choiceCount: number;
        qaCount: number;
        colorIdx: number;
      }
    >();
    let idxCounter = 0;
    for (const item of bank.items) {
      let entry = map.get(item.chapter);
      if (!entry) {
        entry = {
          name: item.chapter,
          shortName: item.chapter.replace(/^第[一二三四五六七八九十百\d]+章\s*/, ''),
          items: [],
          ids: [],
          clozeItems: [],
          choiceItems: [],
          qaItems: [],
          clozeCount: 0,
          choiceCount: 0,
          qaCount: 0,
          colorIdx: idxCounter++,
        };
        map.set(item.chapter, entry);
      }
      entry.items.push(item);
      entry.ids.push(item.id);
      if (item.kind === 'choice') {
        entry.choiceItems.push(item);
        entry.choiceCount += 1;
      } else if (item.kind === 'qa') {
        entry.qaItems.push(item);
        entry.qaCount += 1;
      } else {
        entry.clozeItems.push(item);
        entry.clozeCount += 1;
      }
    }
    return Array.from(map.values());
  }, [bank.items]);

  const chapterFilterTabs = useMemo(
    () => [
      { key: 'all' as const, label: '全部', count: chapters.length },
      {
        key: 'cloze' as const,
        label: '挖空题',
        count: chapters.filter((ch) => ch.clozeCount > 0).length,
      },
      {
        key: 'choice' as const,
        label: '选择题',
        count: chapters.filter((ch) => ch.choiceCount > 0).length,
      },
      {
        key: 'qa' as const,
        label: '问答题',
        count: chapters.filter((ch) => ch.qaCount > 0).length,
      },
    ],
    [chapters]
  );

  const visibleChapters = useMemo(() => {
    if (chapterKindFilter === 'all') return chapters;
    return chapters.filter((ch) =>
      chapterKindFilter === 'cloze'
        ? ch.clozeCount > 0
        : chapterKindFilter === 'choice'
          ? ch.choiceCount > 0
          : ch.qaCount > 0
    );
  }, [chapters, chapterKindFilter]);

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

  const launchSmartRandomByKind = (kind: 'cloze' | 'choice' | 'qa') => {
    const meta =
      kind === 'cloze'
        ? {
            label: '挖空题',
            sessionTitle: '随机挖空',
            count: 15,
            pool: bank.items.filter((x) => x.kind !== 'choice' && x.kind !== 'qa'),
          }
        : kind === 'choice'
          ? {
              label: '选择题',
              sessionTitle: '随机选择题',
              count: 15,
              pool: bank.items.filter((x) => x.kind === 'choice'),
            }
          : {
              label: '问答题',
              sessionTitle: '随机问答题',
              count: 15,
              pool: bank.items.filter((x) => x.kind === 'qa'),
            };

    if (meta.pool.length === 0) {
      showToast(`当前资料库暂无${meta.label}`);
      return;
    }

    const picked = pickSmartPracticeIds({
      pool: meta.pool,
      count: meta.count,
      practicedSet,
      lastCorrectAt,
      snoozedUntil,
      ebbinghaus,
    });

    if (picked.allSnoozed || picked.ids.length === 0) {
      showToast(`全部${meta.label}均已标为记熟，可在「资料库 → 已记熟」随时恢复`);
      return;
    }
    if (picked.usedCooldownFallback) {
      showToast(`今天所有未熟${meta.label}都已答对过，为你按最早答对顺序复盘～`);
    }

    onStartPractice({
      title: meta.sessionTitle,
      pointIds: picked.ids,
      scopeKind: kind,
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
      {/* 极简问候 + 团子 + 一行小指标 + 右上角设置入口 */}
      <header className="mochi-card px-4 md:px-6 py-3.5 md:py-5 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-[#433226]">丢丢背诵</h1>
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
        <div className="flex items-start gap-1.5 shrink-0">
          <Mascot mood={mascotMood} size={68} className="shrink-0 animate-float-gentle md:scale-110" />
          <button
            type="button"
            onClick={onGoAbout}
            title="设置与关于"
            aria-label="设置与关于"
            className="relative rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-cream)] p-2 text-[#836C5B] hover:border-[var(--primary)] hover:text-[var(--primary-dark)] active:scale-95 transition-all cursor-pointer"
          >
            <Settings className="h-4 w-4" strokeWidth={2.3} />
            {hasUpdateDot && (
              <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#E54865] ring-2 ring-white" />
            )}
          </button>
        </div>
      </header>

      {/* 平板双栏布局：左侧今日计划 + 开刷主卡 + 到期复习，右侧三大章节 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 items-start">
        <div className="lg:col-span-6 space-y-4">
          {/* 今日学习计划快捷卡 */}
          {runningPlanTask ? (
            <div className="rounded-[22px] border-2 border-[#8EC0FA] bg-gradient-to-r from-[#EEF6FF] to-[#FFF9F2] px-4 py-3.5 space-y-2.5 shadow-[0_6px_18px_rgba(79,146,245,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onGoPlan}
                  className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#4F92F5] px-2 py-0.5 text-[10px] font-extrabold text-white shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    专注中
                  </span>
                  <span className="text-sm font-extrabold text-[#223B61] truncate">
                    {runningPlanTask.task.title}
                  </span>
                </button>
                <span className="text-base font-black text-[#1E3A63] tabular-nums shrink-0">
                  {formatDurationClock(getLiveElapsedSec(runningPlanTask.occ, tickNow))}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => pauseStudyTask(runningPlanTask.task.id, runningPlanTask.dateKey)}
                    className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#BBD6FC] px-2.5 py-1 text-xs font-extrabold text-[#2B5FA8] cursor-pointer"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    暂停
                  </button>
                  <button
                    type="button"
                    onClick={() => completeStudyTask(runningPlanTask.task.id, runningPlanTask.dateKey)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#34B37E] px-2.5 py-1 text-xs font-extrabold text-white cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    完成打卡
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onGoPlan}
                  className="inline-flex items-center gap-0.5 text-xs font-extrabold text-[#3272D4] cursor-pointer"
                >
                  进入计划
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : todayPlanSummary.total > 0 ? (
            <div className="mochi-card px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onGoPlan}
                  className="flex items-center gap-2 min-w-0 cursor-pointer"
                >
                  <CalendarCheck2 className="h-4 w-4 text-[#34B37E] shrink-0" />
                  <span className="text-sm font-extrabold text-[#433226]">今日学习计划</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      todayPlanSummary.done === todayPlanSummary.total
                        ? 'bg-[#E9FBF2] text-[#259164]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                    }`}
                  >
                    {todayPlanSummary.done}/{todayPlanSummary.total}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onGoPlan}
                  className="inline-flex items-center gap-0.5 text-xs font-bold text-[#836C5B] hover:text-[var(--primary-dark)] cursor-pointer shrink-0"
                >
                  查看全部
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {nextPendingTask ? (
                <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {formatTimeRange(nextPendingTask.task.startTime, nextPendingTask.task.endTime) && (
                      <span className="shrink-0 rounded-lg bg-[#F3EEFF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#5E38C4] tabular-nums">
                        {formatTimeRange(nextPendingTask.task.startTime, nextPendingTask.task.endTime)}
                      </span>
                    )}
                    {(() => {
                      const cat = getCategoryStyle(nextPendingTask.task.category);
                      return (
                        <span className={`shrink-0 rounded-lg px-1.5 py-0.5 text-[10px] font-extrabold ${cat.bg} ${cat.text}`}>
                          {cat.label}
                        </span>
                      );
                    })()}
                    <span className="text-xs font-extrabold text-[#433226] truncate">
                      {nextPendingTask.task.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => startStudyTask(nextPendingTask.task.id, todayKey)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-2.5 py-1 text-[11px] font-extrabold text-white shadow-[0_2px_0_var(--primary-dark)] cursor-pointer"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    {nextPendingTask.occ.status === 'in_progress' ? '继续' : '开始'}
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#E9FBF2] border border-[#C6F0DC] px-3 py-2 text-xs font-extrabold text-[#259164]">
                  🎉 今日学习计划已全部完成，真棒！
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onGoPlan}
              className="w-full rounded-[20px] border-[1.5px] border-dashed border-[#DFCBB9] bg-white/85 px-4 py-3 flex items-center justify-between gap-2 hover:border-[var(--primary)] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CalendarCheck2 className="h-4 w-4 text-[var(--primary)] shrink-0" />
                <span className="text-xs md:text-sm font-extrabold text-[#433226]">今日学习计划</span>
                <span className="text-[11px] font-bold text-[#9A8574] truncate">
                  去定个今日小目标吧
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--primary-dark)] shrink-0">
                <Plus className="h-3 w-3" />
                去排期
              </span>
            </button>
          )}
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
                  disableDueInterleave: true,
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
          <section className="mochi-card p-4 md:p-5 space-y-3">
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
              onClick={() => launchSmartRandomByKind('cloze')}
              className="mochi-btn-primary w-full py-3.5 md:py-4 px-4 flex items-center justify-center gap-2 text-base font-extrabold"
            >
              <Shuffle className="h-5 w-5" />
              开始随机挖空
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => launchSmartRandomByKind('choice')}
                className="rounded-2xl border-2 border-[#BBD7FC] bg-[#EEF5FF] py-3 px-2.5 flex items-center justify-center gap-1.5 text-[13px] md:text-sm font-extrabold text-[#2B62BA] shadow-[0_3px_0_#C7DFFD] hover:bg-[#E4F0FF] active:translate-y-[2px] active:shadow-[0_1px_0_#C7DFFD] transition-all cursor-pointer whitespace-nowrap"
              >
                <ListChecks className="h-4 w-4 shrink-0" />
                开始随机选择题
              </button>
              <button
                type="button"
                onClick={() => launchSmartRandomByKind('qa')}
                className="rounded-2xl border-2 border-[#D7C6FB] bg-[#F3EEFF] py-3 px-2.5 flex items-center justify-center gap-1.5 text-[13px] md:text-sm font-extrabold text-[#623CC9] shadow-[0_3px_0_#DDD0FC] hover:bg-[#EBE2FF] active:translate-y-[2px] active:shadow-[0_1px_0_#DDD0FC] transition-all cursor-pointer whitespace-nowrap"
              >
                <MessageSquareText className="h-4 w-4 shrink-0" />
                开始随机问答题
              </button>
            </div>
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

        {/* 章节列表 + 题型标签筛选 */}
        <section className="lg:col-span-6 space-y-2.5 md:space-y-3">
          <div
            role="tablist"
            aria-label="资料库题型筛选"
            className="grid grid-cols-4 gap-1.5"
          >
            {chapterFilterTabs.map((tab) => {
              const active = chapterKindFilter === tab.key;
              const activeStyle =
                tab.key === 'all'
                  ? 'border-[#433226] bg-[#433226] text-white'
                  : KIND_TAG_STYLES[tab.key].activeTabClass;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setChapterKindFilter(tab.key)}
                  className={`rounded-2xl border-[1.5px] py-1.5 px-1.5 text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                    active
                      ? activeStyle
                      : 'border-[var(--border-soft)] bg-white text-[#836C5B] hover:border-[#DFCBB9]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] tabular-nums ${
                      active
                        ? tab.key === 'all'
                          ? 'text-white/80'
                          : 'opacity-80'
                        : 'text-[#B29A87]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {visibleChapters.length === 0 ? (
            <div className="mochi-card px-4 py-8 text-center text-xs font-bold text-[#9A8574]">
              当前分类下暂无资料库
            </div>
          ) : (
            visibleChapters.map((ch) => {
              const scopedItems =
                chapterKindFilter === 'all'
                  ? ch.items
                  : chapterKindFilter === 'cloze'
                    ? ch.clozeItems
                    : chapterKindFilter === 'choice'
                      ? ch.choiceItems
                      : ch.qaItems;
              const scopedIds = scopedItems.map((x) => x.id);
              const doneCount = scopedIds.filter(
                (id) => practicedSet.has(id) || isPointSnoozed(snoozedUntil, id, nowTs)
              ).length;
              const snoozedCount = scopedIds.filter((id) =>
                isPointSnoozed(snoozedUntil, id, nowTs)
              ).length;
              const pct =
                scopedIds.length > 0 ? Math.round((doneCount / scopedIds.length) * 100) : 0;

              const typeTags: Array<'cloze' | 'choice' | 'qa'> =
                chapterKindFilter === 'all'
                  ? [
                      ...(ch.clozeCount > 0 ? (['cloze'] as const) : []),
                      ...(ch.choiceCount > 0 ? (['choice'] as const) : []),
                      ...(ch.qaCount > 0 ? (['qa'] as const) : []),
                    ]
                  : [chapterKindFilter];

              const kindCountInChapter =
                (ch.clozeCount > 0 ? 1 : 0) +
                (ch.choiceCount > 0 ? 1 : 0) +
                (ch.qaCount > 0 ? 1 : 0);

              return (
                <button
                  key={ch.name}
                  type="button"
                  onClick={() => {
                    const picked = pickSmartPracticeIds({
                      pool: scopedItems,
                      count: 20,
                      practicedSet,
                      lastCorrectAt,
                      snoozedUntil,
                      ebbinghaus,
                    });
                    const scopeTitle =
                      chapterKindFilter !== 'all' && kindCountInChapter > 1
                        ? `${ch.shortName} · ${KIND_TAG_STYLES[chapterKindFilter].label}`
                        : ch.shortName;
                    if (picked.allSnoozed || picked.ids.length === 0) {
                      showToast(`「${scopeTitle}」已全部标为记熟，可在「资料库 → 已记熟」恢复`);
                      return;
                    }
                    if (picked.usedCooldownFallback) {
                      showToast(`「${scopeTitle}」今天已全部过完一遍，按最早答对顺序复盘～`);
                    }
                    const inferredScopeKind: 'cloze' | 'choice' | 'qa' | undefined =
                      chapterKindFilter !== 'all'
                        ? chapterKindFilter
                        : ch.qaCount === ch.ids.length
                          ? 'qa'
                          : ch.choiceCount === ch.ids.length
                            ? 'choice'
                            : ch.clozeCount === ch.ids.length
                              ? 'cloze'
                              : undefined;
                    onStartPractice({
                      title: scopeTitle,
                      pointIds: picked.ids,
                      disableDueInterleave: true,
                      scopeChapter: ch.name,
                      scopeKind: inferredScopeKind,
                    });
                  }}
                  className="mochi-card w-full px-4 md:px-5 py-3.5 md:py-4 text-left transition-transform active:scale-[0.99] cursor-pointer space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`rounded-xl px-2.5 py-0.5 text-[11px] md:text-xs font-extrabold tabular-nums shrink-0 ${
                          CHAPTER_DOTS[ch.colorIdx % CHAPTER_DOTS.length]
                        }`}
                      >
                        {scopedIds.length}
                      </span>
                      <h2 className="text-sm md:text-base font-extrabold text-[#433226] truncate">
                        {ch.shortName}
                      </h2>
                      {typeTags.map((tagKey) => (
                        <span
                          key={tagKey}
                          className={`shrink-0 rounded-lg px-1.5 py-0.5 text-[10px] font-extrabold ${KIND_TAG_STYLES[tagKey].badgeClass}`}
                        >
                          {KIND_TAG_STYLES[tagKey].label}
                        </span>
                      ))}
                      {snoozedCount > 0 && (
                        <span className="shrink-0 rounded-lg bg-[#E9FBF2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D7F57] tabular-nums">
                          已熟 {snoozedCount}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs md:text-sm font-bold text-[#A08A78] tabular-nums shrink-0">
                      <span>{pct}%</span>
                      <ArrowRight className="h-4 w-4" />
                    </div>
                  </div>

                  <div className="h-1.5 md:h-2 overflow-hidden rounded-full bg-[#F5ECE2]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        CHAPTER_BARS[ch.colorIdx % CHAPTER_BARS.length]
                      }`}
                      style={{ width: `${Math.max(pct, doneCount > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
};
