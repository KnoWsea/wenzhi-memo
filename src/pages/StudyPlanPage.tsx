import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Clock3,
  Copy,
  FastForward,
  FileText,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Timer,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { StudyTask, StudyTimerMode } from '../types';
import {
  addDays,
  findRunningStudyTask,
  formatDurationClock,
  formatDurationHuman,
  formatFriendlyDate,
  formatTimeRange,
  getCategoryStyle,
  getLiveElapsedSec,
  getMonthCalendarCells,
  getPomodoroTargetSec,
  getRemainingPomodoroSec,
  getTasksForDate,
  getTodayDateKey,
  getWeekDates,
  getWeekdayText,
  parseDateKey,
  REPEAT_LABELS,
  summarizeDatePlan,
  WEEKDAY_SHORT,
  type ResolvedStudyTask,
} from '../engine/studyPlanEngine';
import { Mascot } from '../components/Mascot';
import {
  CompleteSummaryModal,
  StudyTaskModal,
  type StudyTaskFormValues,
} from '../components/StudyTaskModal';

type PlanViewMode = 'day' | 'week' | 'month';

export const StudyPlanPage: React.FC = () => {
  const {
    studyTasks,
    createStudyTask,
    updateStudyTask,
    deleteStudyTask,
    startStudyTask,
    pauseStudyTask,
    switchStudyTimerMode,
    completeStudyTask,
    reopenStudyTask,
    updateStudyTaskSummary,
    postponeStudyTask,
    postponeAllUnfinished,
  } = useAppStore();

  const [todayKey, setTodayKey] = useState(() => getTodayDateKey());
  const [viewMode, setViewMode] = useState<PlanViewMode>('day');
  const [selectedDate, setSelectedDate] = useState(() => getTodayDateKey());
  const [monthCursor, setMonthCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  // 实时秒表跳动（仅在有进行中计时器时每 1s 刷新，零多余渲染）
  const runningTask = useMemo(() => findRunningStudyTask(studyTasks), [studyTasks]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!runningTask) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
      const curToday = getTodayDateKey();
      setTodayKey((prev) => (prev === curToday ? prev : curToday));
    }, 1000);
    return () => window.clearInterval(id);
  }, [runningTask]);

  // 弹窗状态
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskModalDate, setTaskModalDate] = useState(selectedDate);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [copyingTask, setCopyingTask] = useState<StudyTask | null>(null);

  const [completeTarget, setCompleteTarget] = useState<{
    task: StudyTask;
    dateKey: string;
    elapsedSec: number;
    initialSummary: string;
    isEditOnly: boolean;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    task: StudyTask;
    dateKey: string;
  } | null>(null);

  // 各类派生视图数据
  const dayTasks = useMemo(
    () => getTasksForDate(studyTasks, selectedDate),
    [studyTasks, selectedDate]
  );
  const daySummary = useMemo(
    () => summarizeDatePlan(studyTasks, selectedDate, nowMs),
    [studyTasks, selectedDate, nowMs]
  );
  const todaySummary = useMemo(
    () => summarizeDatePlan(studyTasks, todayKey, nowMs),
    [studyTasks, todayKey, nowMs]
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const weekData = useMemo(() => {
    let total = 0;
    let done = 0;
    let totalSec = 0;
    const days = weekDates.map((dk) => {
      const tasks = getTasksForDate(studyTasks, dk);
      const summary = summarizeDatePlan(studyTasks, dk, nowMs);
      total += summary.total;
      done += summary.done;
      totalSec += summary.totalElapsedSec;
      return { dateKey: dk, tasks, summary };
    });
    return { days, total, done, totalSec };
  }, [weekDates, studyTasks, nowMs]);

  const monthCells = useMemo(
    () => getMonthCalendarCells(monthCursor.year, monthCursor.month),
    [monthCursor]
  );
  const monthStats = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeDatePlan>>();
    let plannedDays = 0;
    let totalDone = 0;
    let totalTasks = 0;
    let totalSec = 0;
    for (const cell of monthCells) {
      const s = summarizeDatePlan(studyTasks, cell.dateKey, nowMs);
      map.set(cell.dateKey, s);
      if (cell.inMonth) {
        if (s.total > 0) plannedDays += 1;
        totalDone += s.done;
        totalTasks += s.total;
        totalSec += s.totalElapsedSec;
      }
    }
    return { map, plannedDays, totalDone, totalTasks, totalSec };
  }, [monthCells, studyTasks, nowMs]);

  const openCreateModal = (dateKey: string) => {
    setEditingTask(null);
    setCopyingTask(null);
    setTaskModalDate(dateKey);
    setTaskModalOpen(true);
  };

  const openEditModal = (task: StudyTask) => {
    setEditingTask(task);
    setCopyingTask(null);
    setTaskModalDate(task.date);
    setTaskModalOpen(true);
  };

  const openCopyModal = (task: StudyTask, dateKey: string) => {
    setEditingTask(null);
    setCopyingTask(task);
    setTaskModalDate(dateKey);
    setTaskModalOpen(true);
  };

  const handleTaskSubmit = (values: StudyTaskFormValues) => {
    if (editingTask) {
      updateStudyTask(editingTask.id, values);
    } else {
      createStudyTask(values);
    }
    setTaskModalOpen(false);
    setEditingTask(null);
    setCopyingTask(null);
  };

  const openCompleteModal = (item: ResolvedStudyTask, isEditOnly = false) => {
    setCompleteTarget({
      task: item.task,
      dateKey: item.dateKey,
      elapsedSec: getLiveElapsedSec(item.occ, Date.now()),
      initialSummary: item.occ.summary || '',
      isEditOnly,
    });
  };

  const handleCompleteConfirm = (summary: string) => {
    if (!completeTarget) return;
    if (completeTarget.isEditOnly) {
      updateStudyTaskSummary(completeTarget.task.id, completeTarget.dateKey, summary);
    } else {
      completeStudyTask(completeTarget.task.id, completeTarget.dateKey, summary);
    }
    setCompleteTarget(null);
  };

  const handleRequestDelete = (task: StudyTask, dateKey: string) => {
    if (task.repeat !== 'none') {
      setDeleteTarget({ task, dateKey });
    } else {
      setDeleteTarget({ task, dateKey });
    }
  };

  const jumpToDate = (dk: string, switchToDay = false) => {
    setSelectedDate(dk);
    const d = parseDateKey(dk);
    setMonthCursor({ year: d.getFullYear(), month: d.getMonth() });
    if (switchToDay) setViewMode('day');
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(monthCursor.year, monthCursor.month + delta, 1);
    setMonthCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  const mascotMood = runningTask
    ? 'study'
    : todaySummary.total > 0 && todaySummary.done === todaySummary.total
      ? 'celebrate'
      : 'happy';

  // 渲染通用任务卡片（用于日视图 & 月视图下方详情）
  const renderTaskCard = (item: ResolvedStudyTask) => {
    const { task, dateKey, occ, isRunning } = item;
    const cat = getCategoryStyle(task.category);
    const elapsedSec = getLiveElapsedSec(occ, nowMs);
    const isDone = occ.status === 'done';
    const isPaused = occ.status === 'in_progress' && !isRunning;
    const timeRangeText = formatTimeRange(task.startTime, task.endTime);
    const postponeDest = dateKey < todayKey ? todayKey : addDays(dateKey, 1);
    const postponeLabel = dateKey < todayKey ? '顺延今天' : '顺延明天';

    return (
      <div
        key={`${task.id}-${dateKey}`}
        className={`rounded-[20px] border-[1.5px] p-3.5 transition-all space-y-2.5 ${
          isRunning
            ? 'border-[#7DB2FA] bg-[#F3F8FF] shadow-[0_6px_18px_rgba(79,146,245,0.12)]'
            : isDone
              ? 'border-[#D5F2E4] bg-[#F7FDF9]'
              : isPaused
                ? 'border-[#F7DCB4] bg-[#FFFCF5]'
                : 'border-[var(--border-soft)] bg-white'
        }`}
      >
        {/* 顶行：状态圆圈 + 标题 + 分类与重复标 */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() =>
                isDone ? reopenStudyTask(task.id, dateKey) : openCompleteModal(item, false)
              }
              title={isDone ? '点击取消完成' : '点击完成打卡'}
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all cursor-pointer ${
                isDone
                  ? 'border-[#34B37E] bg-[#34B37E] text-white'
                  : isRunning
                    ? 'border-[#4F92F5] bg-[#EEF5FF] text-[#4F92F5]'
                    : 'border-[#D8C5B4] bg-white hover:border-[var(--primary)]'
              }`}
            >
              {isDone && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              {isRunning && <span className="h-2 w-2 rounded-full bg-[#4F92F5] animate-pulse" />}
            </button>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center flex-wrap gap-1.5">
                <h3
                  className={`text-sm font-extrabold leading-snug break-words ${
                    isDone ? 'line-through text-[#8FA89C]' : 'text-[#433226]'
                  }`}
                >
                  {task.title}
                </h3>
                {isRunning && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#4F92F5] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    {formatDurationClock(elapsedSec)}
                  </span>
                )}
                {isPaused && (
                  <span className="rounded-full bg-[#FFF1D6] px-2 py-0.5 text-[10px] font-extrabold text-[#B86E14]">
                    已暂停
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                {timeRangeText && (
                  <span className="inline-flex items-center gap-0.5 rounded-lg bg-[#F3EEFF] border border-[#DFD2FA] px-2 py-0.5 text-[#5E38C4] tabular-nums">
                    <Clock3 className="h-3 w-3" />
                    {timeRangeText}
                  </span>
                )}
                <span className={`rounded-lg px-2 py-0.5 ${cat.bg} ${cat.text}`}>{cat.label}</span>
                <span className="inline-flex items-center gap-0.5 text-[#9A8574] tabular-nums">
                  <Clock className="h-3 w-3" />
                  预计 {task.plannedMinutes} 分
                </span>
                {elapsedSec > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-lg bg-[#EEF5FF] px-1.5 py-0.5 text-[#3272D4] tabular-nums">
                    <Timer className="h-3 w-3" />
                    实际 {formatDurationHuman(elapsedSec)}
                  </span>
                )}
                {task.repeat !== 'none' && (
                  <span className="inline-flex items-center gap-0.5 rounded-lg bg-[#F5ECE2] px-1.5 py-0.5 text-[#7A6252]">
                    <Repeat className="h-2.5 w-2.5" />
                    {REPEAT_LABELS[task.repeat]}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => openCopyModal(task, dateKey)}
              className="rounded-xl p-1.5 text-[#9A8574] hover:bg-[var(--primary-soft)] hover:text-[var(--primary-dark)] cursor-pointer"
              title="复制任务卡片"
              aria-label="复制任务卡片"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => openEditModal(task)}
              className="rounded-xl p-1.5 text-[#9A8574] hover:bg-[#F5ECE2] hover:text-[#433226] cursor-pointer"
              title="编辑任务"
              aria-label="编辑任务"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleRequestDelete(task, dateKey)}
              className="rounded-xl p-1.5 text-[#B49A89] hover:bg-[#FFF0F3] hover:text-[#D94B63] cursor-pointer"
              title="删除任务"
              aria-label="删除任务"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 任务备注 */}
        {task.note && (
          <div className="rounded-xl bg-[var(--bg-cream)] border border-[var(--border-soft)]/80 px-3 py-1.5 text-xs font-medium text-[#7A6252] leading-relaxed">
            {task.note}
          </div>
        )}

        {/* 完成小结 */}
        {occ.summary && (
          <button
            type="button"
            onClick={() => openCompleteModal(item, true)}
            className="w-full text-left rounded-xl bg-[#E9FBF2] border border-[#C6F0DC] px-3 py-1.5 text-xs font-semibold text-[#1F7752] flex items-start gap-1.5 cursor-pointer hover:brightness-98"
          >
            <FileText className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span className="leading-relaxed">小结：{occ.summary}</span>
          </button>
        )}

        {/* 底部操作条 */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {!isDone && !isRunning && (
            <button
              type="button"
              onClick={() => startStudyTask(task.id, dateKey)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_0_var(--primary-dark)] active:translate-y-0.5 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {isPaused ? '继续专注' : '开始任务'}
            </button>
          )}

          {isRunning && (
            <button
              type="button"
              onClick={() => pauseStudyTask(task.id, dateKey)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#EEF5FF] border border-[#9AC4FA] px-3 py-1.5 text-xs font-extrabold text-[#2B5FA8] cursor-pointer"
            >
              <Pause className="h-3.5 w-3.5" />
              暂停
            </button>
          )}

          {!isDone && (
            <button
              type="button"
              onClick={() => openCompleteModal(item, false)}
              className="inline-flex items-center gap-1 rounded-xl bg-[#E9FBF2] border border-[#A9E5C7] px-3 py-1.5 text-xs font-extrabold text-[#1E7E56] hover:bg-[#DAF7E9] cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              完成
            </button>
          )}

          {!isDone && (
            <button
              type="button"
              onClick={() => postponeStudyTask(task.id, dateKey, postponeDest)}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] px-2.5 py-1.5 text-[11px] font-bold text-[#836C5B] hover:border-[#D7C3B1] cursor-pointer"
            >
              <FastForward className="h-3 w-3" />
              {postponeLabel}
            </button>
          )}

          {isDone && (
            <>
              <button
                type="button"
                onClick={() => openCompleteModal(item, true)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#C6F0DC] bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-[#259164] cursor-pointer"
              >
                <FileText className="h-3 w-3" />
                {occ.summary ? '修改小结' : '记一句小结'}
              </button>
              <button
                type="button"
                onClick={() => reopenStudyTask(task.id, dateKey)}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-soft)] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#836C5B] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                撤销完成
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4">
      {/* 顶部标题卡 + 日/周/月切换 + 新建按钮 */}
      <header className="mochi-card px-4 md:px-6 py-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Mascot mood={mascotMood} size={56} className="shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg md:text-xl font-extrabold text-[#433226]">学习计划</h1>
              <p className="text-[11px] md:text-xs font-bold text-[#836C5B] tabular-nums whitespace-nowrap truncate">
                今日 {todaySummary.done}/{todaySummary.total}
                {todaySummary.totalElapsedSec > 0
                  ? ` · 专注 ${formatDurationHuman(todaySummary.totalElapsedSec)}`
                  : ' · 定好目标就开始'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openCreateModal(selectedDate)}
            className="mochi-btn-primary shrink-0 px-3.5 py-2 text-xs md:text-sm font-extrabold flex items-center gap-1"
          >
            <Plus className="h-4 w-4" strokeWidth={2.8} />
            新建任务
          </button>
        </div>

        {/* 日 / 周 / 月分段切换 */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] p-1">
          {(
            [
              { key: 'day', label: '按天', icon: <CalendarCheck2 className="h-3.5 w-3.5" /> },
              { key: 'week', label: '按周', icon: <CalendarRange className="h-3.5 w-3.5" /> },
              { key: 'month', label: '按月', icon: <CalendarDays className="h-3.5 w-3.5" /> },
            ] as Array<{ key: PlanViewMode; label: string; icon: React.ReactNode }>
          ).map((item) => {
            const active = viewMode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setViewMode(item.key)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs md:text-sm font-extrabold transition-all cursor-pointer ${
                  active
                    ? 'bg-white text-[var(--primary-dark)] shadow-sm ring-1 ring-[var(--border-soft)]'
                    : 'text-[#836C5B] hover:text-[#433226]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* 置顶进行中专注计时卡（跨日/周/月始终可见） */}
      {runningTask && (() => {
        const { task, dateKey, occ } = runningTask;
        const mode: StudyTimerMode = occ.timerMode || 'stopwatch';
        const elapsed = getLiveElapsedSec(occ, nowMs);
        const pomoTarget = getPomodoroTargetSec(occ, task.plannedMinutes);
        const remaining = getRemainingPomodoroSec(occ, task.plannedMinutes, nowMs);
        const pomoPct = Math.min(100, Math.round((elapsed / Math.max(1, pomoTarget)) * 100));
        const pomoFinished = mode === 'pomodoro' && remaining === 0;
        const cat = getCategoryStyle(task.category);

        return (
          <section className="rounded-[24px] border-2 border-[#8EC0FA] bg-gradient-to-br from-[#EEF6FF] via-[#F7FAFF] to-[#FFF9F2] p-4 md:p-5 shadow-[0_8px_22px_rgba(79,146,245,0.14)] space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#4F92F5] px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    正在专注
                  </span>
                  <span className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${cat.bg} ${cat.text}`}>
                    {cat.label}
                  </span>
                  {formatTimeRange(task.startTime, task.endTime) && (
                    <span className="inline-flex items-center gap-0.5 rounded-lg bg-white/90 border border-[#C5DDFC] px-2 py-0.5 text-[10px] font-extrabold text-[#3272D4] tabular-nums">
                      <Clock3 className="h-3 w-3" />
                      {formatTimeRange(task.startTime, task.endTime)}
                    </span>
                  )}
                  {dateKey !== todayKey && (
                    <span className="text-[11px] font-bold text-[#6E89B0]">{dateKey}</span>
                  )}
                </div>
                <h2 className="text-base font-extrabold text-[#223B61] truncate">{task.title}</h2>
              </div>

              {/* 正计时 / 番茄钟切换 */}
              <div className="flex items-center gap-1 rounded-xl bg-white/90 border border-[#C5DDFC] p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => switchStudyTimerMode(task.id, dateKey, 'stopwatch')}
                  className={`rounded-lg px-2 py-1 text-[11px] font-extrabold cursor-pointer ${
                    mode === 'stopwatch'
                      ? 'bg-[#4F92F5] text-white'
                      : 'text-[#5A759E]'
                  }`}
                >
                  正计时
                </button>
                <button
                  type="button"
                  onClick={() => switchStudyTimerMode(task.id, dateKey, 'pomodoro', 25)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-extrabold cursor-pointer ${
                    mode === 'pomodoro'
                      ? 'bg-[#F2667D] text-white'
                      : 'text-[#5A759E]'
                  }`}
                >
                  番茄25分
                </button>
              </div>
            </div>

            {/* 大号时钟展示 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-3xl md:text-4xl font-black tracking-tight text-[#1E3A63] tabular-nums">
                  {mode === 'pomodoro'
                    ? formatDurationClock(remaining)
                    : formatDurationClock(elapsed)}
                </div>
                <div className="text-[11px] font-bold text-[#5A759E] tabular-nums">
                  {mode === 'pomodoro'
                    ? pomoFinished
                      ? `🍅 本轮番茄已完成！累计专注 ${formatDurationHuman(elapsed)}`
                      : `番茄倒计时 · 已累计 ${formatDurationHuman(elapsed)}`
                    : `预计 ${task.plannedMinutes} 分钟 · 切换页面计时不中断`}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => pauseStudyTask(task.id, dateKey)}
                  className="mochi-btn-soft px-4 py-2.5 text-xs md:text-sm font-extrabold flex items-center gap-1.5"
                >
                  <Pause className="h-4 w-4 text-[#4F92F5]" />
                  暂停
                </button>
                <button
                  type="button"
                  onClick={() => openCompleteModal(runningTask, false)}
                  className="mochi-btn-success px-4 py-2.5 text-xs md:text-sm font-extrabold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  完成打卡
                </button>
              </div>
            </div>

            {mode === 'pomodoro' && (
              <div className="h-2 overflow-hidden rounded-full bg-white/80 border border-[#D4E6FD]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    pomoFinished ? 'bg-[#34B37E]' : 'bg-[#F2667D]'
                  }`}
                  style={{ width: `${pomoPct}%` }}
                />
              </div>
            )}
          </section>
        );
      })()}

      {/* ==================== 视图 1：按天 ==================== */}
      {viewMode === 'day' && (
        <section className="space-y-3.5">
          {/* 日期切换条 */}
          <div className="mochi-card px-3.5 py-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => jumpToDate(addDays(selectedDate, -1))}
              className="rounded-xl p-2 text-[#836C5B] hover:bg-[var(--bg-cream)] cursor-pointer"
              aria-label="前一天"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm md:text-base font-extrabold text-[#433226] truncate">
                {formatFriendlyDate(selectedDate, todayKey)}
              </span>
              {selectedDate !== todayKey && (
                <button
                  type="button"
                  onClick={() => jumpToDate(todayKey)}
                  className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer"
                >
                  回今天
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => jumpToDate(addDays(selectedDate, 1))}
              className="rounded-xl p-2 text-[#836C5B] hover:bg-[var(--bg-cream)] cursor-pointer"
              aria-label="后一天"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* 当日完成进度 + 一键顺延 */}
          {daySummary.total > 0 && (
            <div className="mochi-card px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#433226] tabular-nums">
                  <span>
                    完成进度 {daySummary.done}/{daySummary.total}
                  </span>
                  <span className="rounded-full bg-[#E9FBF2] px-2 py-0.5 text-[11px] text-[#259164]">
                    {Math.round((daySummary.done / daySummary.total) * 100)}%
                  </span>
                  {daySummary.totalElapsedSec > 0 && (
                    <span className="text-[#836C5B]">
                      · 专注 {formatDurationHuman(daySummary.totalElapsedSec)}
                    </span>
                  )}
                </div>

                {daySummary.done < daySummary.total && (
                  <button
                    type="button"
                    onClick={() =>
                      postponeAllUnfinished(
                        selectedDate,
                        selectedDate < todayKey ? todayKey : addDays(selectedDate, 1)
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-soft)] bg-[var(--bg-cream)] px-2.5 py-1 text-[11px] font-extrabold text-[#836C5B] hover:border-[var(--primary)] hover:text-[var(--primary-dark)] cursor-pointer"
                  >
                    <FastForward className="h-3 w-3" />
                    {selectedDate < todayKey ? '未完成顺延到今天' : '未完成顺延明天'}
                  </button>
                )}
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-[#F5ECE2]">
                <div
                  className="h-full rounded-full bg-[#34B37E] transition-all duration-300"
                  style={{
                    width: `${Math.round((daySummary.done / daySummary.total) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* 当日任务列表 */}
          {dayTasks.length === 0 ? (
            <div className="mochi-card px-5 py-10 text-center space-y-3">
              <div className="flex justify-center">
                <Mascot mood="happy" size={70} />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-[#433226]">这一天还没有安排学习任务</div>
                <p className="text-xs font-medium text-[#836C5B]">
                  无论是背书、刷题、看网课还是做真题，列出来一步步打卡更有动力～
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreateModal(selectedDate)}
                className="mochi-btn-primary inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-extrabold"
              >
                <Plus className="h-4 w-4" />
                创建这天的第一个任务
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">{dayTasks.map(renderTaskCard)}</div>
          )}
        </section>
      )}

      {/* ==================== 视图 2：按周 ==================== */}
      {viewMode === 'week' && (
        <section className="space-y-3.5">
          {/* 周导航条 */}
          <div className="mochi-card px-3.5 py-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => jumpToDate(addDays(selectedDate, -7))}
              className="rounded-xl p-2 text-[#836C5B] hover:bg-[var(--bg-cream)] cursor-pointer"
              aria-label="上一周"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm md:text-base font-extrabold text-[#433226] tabular-nums truncate">
                {(() => {
                  const s = parseDateKey(weekDates[0]);
                  const e = parseDateKey(weekDates[6]);
                  return `${s.getMonth() + 1}月${s.getDate()}日 ~ ${e.getMonth() + 1}月${e.getDate()}日`;
                })()}
              </span>
              {!weekDates.includes(todayKey) && (
                <button
                  type="button"
                  onClick={() => jumpToDate(todayKey)}
                  className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer"
                >
                  回本周
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => jumpToDate(addDays(selectedDate, 7))}
              className="rounded-xl p-2 text-[#836C5B] hover:bg-[var(--bg-cream)] cursor-pointer"
              aria-label="下一周"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* 本周总览 + 7 天横向概览条 */}
          <div className="mochi-card p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs md:text-sm font-extrabold text-[#433226] tabular-nums">
                本周完成 {weekData.done}/{weekData.total} 项
                {weekData.total > 0 && (
                  <span className="ml-1.5 rounded-full bg-[#E9FBF2] px-2 py-0.5 text-[11px] text-[#259164]">
                    {Math.round((weekData.done / weekData.total) * 100)}%
                  </span>
                )}
              </div>
              <div className="text-xs font-bold text-[#836C5B] tabular-nums">
                本周专注：{formatDurationHuman(weekData.totalSec)}
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {weekData.days.map(({ dateKey, summary }, idx) => {
                const d = parseDateKey(dateKey);
                const isToday = dateKey === todayKey;
                const isSelected = dateKey === selectedDate;
                const allDone = summary.total > 0 && summary.done === summary.total;
                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => {
                      setSelectedDate(dateKey);
                      document
                        .getElementById(`week-day-${dateKey}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                    className={`rounded-2xl py-2 px-1 flex flex-col items-center gap-1 border-[1.5px] transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                        : isToday
                          ? 'border-[#F5B0BD] bg-[#FFF8FA]'
                          : 'border-[var(--border-soft)] bg-[var(--bg-cream)]'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-[#836C5B]">
                      {WEEKDAY_SHORT[idx]}
                    </span>
                    <span
                      className={`text-xs font-extrabold tabular-nums ${
                        isToday ? 'text-[var(--primary-dark)]' : 'text-[#433226]'
                      }`}
                    >
                      {d.getDate()}
                    </span>
                    <div className="h-3.5 flex items-center justify-center">
                      {summary.total === 0 ? (
                        <span className="h-1 w-1 rounded-full bg-[#DFCFC0]" />
                      ) : (
                        <span
                          className={`rounded-full px-1.5 py-0 text-[9px] font-extrabold tabular-nums ${
                            allDone
                              ? 'bg-[#34B37E] text-white'
                              : summary.running
                                ? 'bg-[#4F92F5] text-white'
                                : 'bg-[#F2667D] text-white'
                          }`}
                        >
                          {summary.done}/{summary.total}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 周内每日排期卡片（平板 2 列，手机 1 列） */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {weekData.days.map(({ dateKey, tasks, summary }) => {
              const d = parseDateKey(dateKey);
              const isToday = dateKey === todayKey;
              const isSelected = dateKey === selectedDate;
              const hasPastUnfinished = dateKey < todayKey && summary.done < summary.total;

              return (
                <div
                  key={dateKey}
                  id={`week-day-${dateKey}`}
                  className={`mochi-card p-3.5 space-y-2.5 transition-all ${
                    isSelected ? 'ring-2 ring-[var(--primary)]/35' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => jumpToDate(dateKey, true)}
                      className="flex items-center gap-1.5 text-left cursor-pointer group"
                    >
                      <span className="text-sm font-extrabold text-[#433226] group-hover:text-[var(--primary-dark)]">
                        {getWeekdayText(dateKey)} {d.getMonth() + 1}/{d.getDate()}
                      </span>
                      {isToday && (
                        <span className="rounded-full bg-[var(--primary)] px-2 py-0.5 text-[10px] font-extrabold text-white">
                          今天
                        </span>
                      )}
                      {summary.total > 0 && (
                        <span className="text-[11px] font-bold text-[#9A8574] tabular-nums">
                          {summary.done}/{summary.total}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1">
                      {hasPastUnfinished && (
                        <button
                          type="button"
                          onClick={() => postponeAllUnfinished(dateKey, todayKey)}
                          className="rounded-lg bg-[#FFF6E8] px-2 py-1 text-[10px] font-extrabold text-[#C8761A] cursor-pointer"
                        >
                          顺延今天
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openCreateModal(dateKey)}
                        className="rounded-xl bg-[var(--bg-cream)] border border-[var(--border-soft)] p-1.5 text-[#836C5B] hover:border-[var(--primary)] hover:text-[var(--primary-dark)] cursor-pointer"
                        title="在这天添加任务"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {tasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#E6D7C8] px-3 py-2.5 text-center text-[11px] font-bold text-[#B39E8C]">
                      暂无安排
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {tasks.map((item) => {
                        const cat = getCategoryStyle(item.task.category);
                        const done = item.occ.status === 'done';
                        const elapsed = getLiveElapsedSec(item.occ, nowMs);
                        return (
                          <div
                            key={`${item.task.id}-${dateKey}`}
                            className={`rounded-xl border px-2.5 py-2 flex items-center justify-between gap-2 ${
                              item.isRunning
                                ? 'border-[#8EC0FA] bg-[#F1F7FF]'
                                : done
                                  ? 'border-[#D5F2E4] bg-[#F7FDF9]'
                                  : 'border-[var(--border-soft)] bg-[#FFFDF9]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() =>
                                  done
                                    ? reopenStudyTask(item.task.id, dateKey)
                                    : openCompleteModal(item, false)
                                }
                                className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer ${
                                  done
                                    ? 'border-[#34B37E] bg-[#34B37E] text-white'
                                    : 'border-[#D8C5B4] bg-white'
                                }`}
                              >
                                {done && <Check className="h-3 w-3" strokeWidth={3} />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div
                                  className={`text-xs font-extrabold truncate ${
                                    done ? 'line-through text-[#8FA89C]' : 'text-[#433226]'
                                  }`}
                                >
                                  {item.task.title}
                                </div>
                                <div className="flex items-center flex-wrap gap-1.5 text-[10px] font-bold text-[#9A8574]">
                                  {formatTimeRange(item.task.startTime, item.task.endTime) && (
                                    <span className="text-[#5E38C4] tabular-nums">
                                      {formatTimeRange(item.task.startTime, item.task.endTime)}
                                    </span>
                                  )}
                                  <span className={`${cat.text}`}>{cat.label}</span>
                                  <span className="tabular-nums">
                                    {elapsed > 0
                                      ? `已专注 ${formatDurationHuman(elapsed)}`
                                      : `${item.task.plannedMinutes}分`}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openCopyModal(item.task, dateKey)}
                                className="rounded-lg p-1 text-[#9A8574] hover:bg-[var(--primary-soft)] hover:text-[var(--primary-dark)] cursor-pointer"
                                title="复制任务卡片"
                                aria-label="复制任务卡片"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              {!done && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    item.isRunning
                                      ? pauseStudyTask(item.task.id, dateKey)
                                      : startStudyTask(item.task.id, dateKey)
                                  }
                                  className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-extrabold cursor-pointer ${
                                    item.isRunning
                                      ? 'bg-[#4F92F5] text-white'
                                      : 'bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                                  }`}
                                >
                                  {item.isRunning ? '暂停' : '开始'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== 视图 3：按月 ==================== */}
      {viewMode === 'month' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 月历主体 */}
          <div className="lg:col-span-7 space-y-3">
            <div className="mochi-card px-3.5 py-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="rounded-xl p-2 text-[#836C5B] hover:bg-[var(--bg-cream)] cursor-pointer"
                aria-label="上个月"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2">
                <span className="text-sm md:text-base font-extrabold text-[#433226] tabular-nums">
                  {monthCursor.year}年 {monthCursor.month + 1}月
                </span>
                {(() => {
                  const t = parseDateKey(todayKey);
                  const isCurrentMonth =
                    t.getFullYear() === monthCursor.year && t.getMonth() === monthCursor.month;
                  if (isCurrentMonth) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => jumpToDate(todayKey)}
                      className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer"
                    >
                      回本月
                    </button>
                  );
                })()}
              </div>

              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="rounded-xl p-2 text-[#836C5B] hover:bg-[var(--bg-cream)] cursor-pointer"
                aria-label="下个月"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            <div className="mochi-card p-3.5 md:p-4 space-y-3">
              {/* 本月指标一行汇总 */}
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-bold text-[#836C5B] tabular-nums px-1">
                <span>有计划 {monthStats.plannedDays} 天</span>
                <span>
                  已完成 {monthStats.totalDone}/{monthStats.totalTasks} 项
                </span>
                <span>专注 {formatDurationHuman(monthStats.totalSec)}</span>
              </div>

              {/* 星期表头 */}
              <div className="grid grid-cols-7 text-center text-[11px] font-extrabold text-[#9A8574]">
                {WEEKDAY_SHORT.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>

              {/* 日期格子 */}
              <div className="grid grid-cols-7 gap-1">
                {monthCells.map((cell) => {
                  const s = monthStats.map.get(cell.dateKey);
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDate;
                  const total = s?.total || 0;
                  const done = s?.done || 0;
                  const allDone = total > 0 && done === total;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => {
                        setSelectedDate(cell.dateKey);
                        if (!cell.inMonth) {
                          const d = parseDateKey(cell.dateKey);
                          setMonthCursor({ year: d.getFullYear(), month: d.getMonth() });
                        }
                      }}
                      className={`min-h-[52px] rounded-2xl p-1 flex flex-col items-center justify-between border-[1.5px] transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                          : isToday
                            ? 'border-[#F5B0BD] bg-[#FFF8FA]'
                            : cell.inMonth
                              ? 'border-transparent bg-[var(--bg-cream)]/60 hover:border-[var(--border-soft)]'
                              : 'border-transparent bg-transparent opacity-45'
                      }`}
                    >
                      <span
                        className={`text-xs font-extrabold tabular-nums ${
                          isToday ? 'text-[var(--primary-dark)]' : 'text-[#433226]'
                        }`}
                      >
                        {cell.day}
                      </span>

                      <div className="flex items-center justify-center gap-0.5 min-h-[14px]">
                        {total > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0 text-[9px] font-extrabold tabular-nums leading-tight ${
                              allDone
                                ? 'bg-[#34B37E] text-white'
                                : s?.running || (s?.inProgress || 0) > 0
                                  ? 'bg-[#4F92F5] text-white'
                                  : 'bg-[#F2667D] text-white'
                            }`}
                          >
                            {done}/{total}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 图例 */}
              <div className="flex items-center justify-center gap-4 pt-1 text-[11px] font-bold text-[#836C5B]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#34B37E]" />
                  全部完成
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#4F92F5]" />
                  进行中
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F2667D]" />
                  待完成
                </span>
              </div>
            </div>
          </div>

          {/* 右侧 / 下方：选中日期的任务详情 */}
          <div className="lg:col-span-5 space-y-3">
            <div className="mochi-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-[#433226] truncate">
                    {formatFriendlyDate(selectedDate, todayKey)}
                  </h2>
                  <p className="text-[11px] font-bold text-[#836C5B] tabular-nums">
                    {daySummary.total > 0
                      ? `完成 ${daySummary.done}/${daySummary.total} 项`
                      : '当天暂无安排'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedDate)}
                    className="rounded-xl bg-[var(--primary)] px-2.5 py-1.5 text-xs font-extrabold text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添任务
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('day')}
                    className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] px-2.5 py-1.5 text-xs font-extrabold text-[#836C5B] cursor-pointer"
                  >
                    日视图
                  </button>
                </div>
              </div>

              {dayTasks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E6D7C8] px-4 py-6 text-center space-y-2">
                  <div className="text-xs font-bold text-[#9A8574]">这一天还是空白的</div>
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedDate)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary-soft)] px-3 py-1.5 text-xs font-extrabold text-[var(--primary-dark)] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    补建一个任务
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">{dayTasks.map(renderTaskCard)}</div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 创建 / 编辑 / 复制任务弹窗 */}
      <StudyTaskModal
        open={taskModalOpen}
        defaultDate={taskModalDate}
        editingTask={editingTask}
        copyingTask={copyingTask}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
          setCopyingTask(null);
        }}
        onSubmit={handleTaskSubmit}
      />

      {/* 完成打卡 / 修改小结弹窗 */}
      <CompleteSummaryModal
        open={Boolean(completeTarget)}
        taskTitle={completeTarget?.task.title || ''}
        elapsedSec={completeTarget?.elapsedSec || 0}
        initialSummary={completeTarget?.initialSummary || ''}
        isEditOnly={Boolean(completeTarget?.isEditOnly)}
        onClose={() => setCompleteTarget(null)}
        onConfirm={handleCompleteConfirm}
      />

      {/* 删除确认弹窗（区分单日任务与重复任务） */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#433226]/40 backdrop-blur-[2px] p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-[26px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-[#433226]">删除学习任务</h3>
              <p className="text-xs font-semibold text-[#836C5B] leading-relaxed">
                确定要删除「{deleteTarget.task.title}」吗？
                {deleteTarget.task.repeat !== 'none'
                  ? ' 这是一个重复任务，你可以选择仅移除这一天，或删除整个重复计划。'
                  : ''}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              {deleteTarget.task.repeat !== 'none' && (
                <button
                  type="button"
                  onClick={() => {
                    deleteStudyTask(deleteTarget.task.id, deleteTarget.dateKey);
                    setDeleteTarget(null);
                  }}
                  className="w-full rounded-2xl border-[1.5px] border-[#F7DCB4] bg-[#FFF6E8] py-2.5 text-xs font-extrabold text-[#C8761A] cursor-pointer"
                >
                  仅移除 {deleteTarget.dateKey} 这一天
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  deleteStudyTask(deleteTarget.task.id);
                  setDeleteTarget(null);
                }}
                className="w-full rounded-2xl bg-[#E54865] py-2.5 text-xs font-extrabold text-white shadow-[0_3px_0_#BD314B] cursor-pointer"
              >
                {deleteTarget.task.repeat !== 'none' ? '删除整个重复计划' : '确认删除'}
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="mochi-btn-soft w-full py-2.5 text-xs font-extrabold"
              >
                再想想
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
