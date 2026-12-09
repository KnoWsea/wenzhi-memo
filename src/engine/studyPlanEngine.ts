import type {
  StudyTask,
  StudyTaskOccurrence,
  StudyTaskRepeat,
  StudyTimerMode,
} from '../types';

export interface CategoryStyle {
  label: string;
  bg: string;
  text: string;
  dot: string;
  border: string;
}

export const CATEGORY_PRESETS: CategoryStyle[] = [
  {
    label: '背诵',
    bg: 'bg-[#FFF0F3]',
    text: 'text-[#D94B63]',
    dot: 'bg-[#F2667D]',
    border: 'border-[#FBC5D0]',
  },
  {
    label: '刷题',
    bg: 'bg-[#EEF5FF]',
    text: 'text-[#3272D4]',
    dot: 'bg-[#4F92F5]',
    border: 'border-[#C5DDFC]',
  },
  {
    label: '网课',
    bg: 'bg-[#F3EEFF]',
    text: 'text-[#6E4BD1]',
    dot: 'bg-[#8E6CEF]',
    border: 'border-[#D9CAFA]',
  },
  {
    label: '真题',
    bg: 'bg-[#FFF6E8]',
    text: 'text-[#C8761A]',
    dot: 'bg-[#F59E3F]',
    border: 'border-[#F7DCB4]',
  },
  {
    label: '复盘',
    bg: 'bg-[#E9FBF2]',
    text: 'text-[#259164]',
    dot: 'bg-[#34B37E]',
    border: 'border-[#B8EDD4]',
  },
  {
    label: '其他',
    bg: 'bg-[#F6EFE8]',
    text: 'text-[#7A6252]',
    dot: 'bg-[#B09784]',
    border: 'border-[#E6D7C8]',
  },
];

export const REPEAT_LABELS: Record<StudyTaskRepeat, string> = {
  none: '仅当天',
  daily: '每天重复',
  weekdays: '工作日',
  weekly: '每周同日',
};

export const WEEKDAY_SHORT = ['一', '二', '三', '四', '五', '六', '日'];
export const DEFAULT_POMODORO_SEC = 25 * 60;

export function getCategoryStyle(category: string): CategoryStyle {
  const cleaned = category.trim();
  const hit = CATEGORY_PRESETS.find((c) => c.label === cleaned);
  if (hit) return hit;
  // 自定义标签按字符哈希给一个稳定可爱的浅色
  let hash = 0;
  for (let i = 0; i < cleaned.length; i++) {
    hash = (hash * 31 + cleaned.charCodeAt(i)) >>> 0;
  }
  const palette = CATEGORY_PRESETS[hash % (CATEGORY_PRESETS.length - 1)];
  return { ...palette, label: cleaned || '其他' };
}

export function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateKey(dateKey: string): Date {
  const m = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function getTodayDateKey(): string {
  return formatDateKey(new Date());
}

export function addDays(dateKey: string, delta: number): string {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + delta);
  return formatDateKey(d);
}

/** 周一=0 .. 周日=6 */
export function getMondayBasedWeekday(dateKey: string): number {
  const jsDay = parseDateKey(dateKey).getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1;
}

export function getWeekdayText(dateKey: string): string {
  return `周${WEEKDAY_SHORT[getMondayBasedWeekday(dateKey)]}`;
}

export function formatFriendlyDate(dateKey: string, todayKey = getTodayDateKey()): string {
  const d = parseDateKey(dateKey);
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  const wd = getWeekdayText(dateKey);
  if (dateKey === todayKey) return `今天 · ${md} ${wd}`;
  if (dateKey === addDays(todayKey, -1)) return `昨天 · ${md} ${wd}`;
  if (dateKey === addDays(todayKey, 1)) return `明天 · ${md} ${wd}`;
  return `${md} ${wd}`;
}

/** 获取包含 anchorDateKey 的整周 7 天（周一到周日） */
export function getWeekDates(anchorDateKey: string): string[] {
  const wd = getMondayBasedWeekday(anchorDateKey);
  const monday = addDays(anchorDateKey, -wd);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export interface MonthCalendarCell {
  dateKey: string;
  day: number;
  inMonth: boolean;
}

/** 生成周一为首列的月历网格（35 或 42 格） */
export function getMonthCalendarCells(year: number, monthIndex0: number): MonthCalendarCell[] {
  const firstDay = new Date(year, monthIndex0, 1);
  const lastDay = new Date(year, monthIndex0 + 1, 0);
  const firstKey = formatDateKey(firstDay);
  const startOffset = getMondayBasedWeekday(firstKey);
  const totalDays = lastDay.getDate();
  const totalCells = startOffset + totalDays > 35 ? 42 : 35;

  const cells: MonthCalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthIndex0, 1 - startOffset + i);
    cells.push({
      dateKey: formatDateKey(d),
      day: d.getDate(),
      inMonth: d.getMonth() === monthIndex0,
    });
  }
  return cells;
}

export function doesTaskOccurOnDate(task: StudyTask, dateKey: string): boolean {
  if (!task.date || !dateKey) return false;
  const occ = task.logs?.[dateKey];
  if (occ?.skipped) return false;

  if (task.repeat === 'none') {
    return task.date === dateKey;
  }
  if (dateKey < task.date) return false;
  if (task.repeatUntil && dateKey > task.repeatUntil) return false;

  if (task.repeat === 'daily') return true;
  if (task.repeat === 'weekdays') {
    const wd = getMondayBasedWeekday(dateKey);
    return wd >= 0 && wd <= 4;
  }
  if (task.repeat === 'weekly') {
    return getMondayBasedWeekday(dateKey) === getMondayBasedWeekday(task.date);
  }
  return false;
}

export function getTaskOccurrence(task: StudyTask, dateKey: string): StudyTaskOccurrence {
  const existing = task.logs?.[dateKey];
  if (existing) return existing;
  return {
    status: 'todo',
    elapsedSec: 0,
    timerStartedAt: null,
    timerMode: 'stopwatch',
    pomodoroSec: DEFAULT_POMODORO_SEC,
    updatedAt: task.createdAt || 0,
  };
}

export function getLiveElapsedSec(occ: StudyTaskOccurrence, nowMs = Date.now()): number {
  const base = Math.max(0, Math.floor(occ.elapsedSec || 0));
  if (occ.timerStartedAt && occ.status === 'in_progress') {
    const delta = Math.max(0, Math.floor((nowMs - occ.timerStartedAt) / 1000));
    return base + delta;
  }
  return base;
}

export function getPomodoroTargetSec(occ: StudyTaskOccurrence, plannedMinutes?: number): number {
  if (occ.pomodoroSec && occ.pomodoroSec > 0) return occ.pomodoroSec;
  if (plannedMinutes && plannedMinutes > 0) return plannedMinutes * 60;
  return DEFAULT_POMODORO_SEC;
}

export function getRemainingPomodoroSec(
  occ: StudyTaskOccurrence,
  plannedMinutes?: number,
  nowMs = Date.now()
): number {
  const target = getPomodoroTargetSec(occ, plannedMinutes);
  const elapsed = getLiveElapsedSec(occ, nowMs);
  return Math.max(0, target - elapsed);
}

export interface ResolvedStudyTask {
  task: StudyTask;
  dateKey: string;
  occ: StudyTaskOccurrence;
  isRunning: boolean;
}

/** 解析 "HH:mm" 为从 00:00 起的分钟数，非法返回 null */
export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** 将分钟数（0..1439）格式化为 "HH:mm" */
export function minutesToTimeStr(totalMin: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 格式化任务时间段文案，如 "09:00 - 11:00" 或 "09:00 开始" */
export function formatTimeRange(startTime?: string, endTime?: string): string {
  const s = startTime?.trim() || '';
  const e = endTime?.trim() || '';
  if (s && e) return `${s} - ${e}`;
  if (s) return `${s} 开始`;
  if (e) return `${e} 前`;
  return '';
}

export function getTasksForDate(tasks: StudyTask[], dateKey: string): ResolvedStudyTask[] {
  const list: ResolvedStudyTask[] = [];
  for (const task of tasks) {
    if (!doesTaskOccurOnDate(task, dateKey)) continue;
    const occ = getTaskOccurrence(task, dateKey);
    list.push({
      task,
      dateKey,
      occ,
      isRunning: occ.status === 'in_progress' && Boolean(occ.timerStartedAt),
    });
  }
  const rank = (item: ResolvedStudyTask): number => {
    if (item.isRunning) return 0;
    if (item.occ.status === 'in_progress') return 1;
    if (item.occ.status === 'todo') return 2;
    return 3;
  };
  list.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (a.occ.status === 'done' && b.occ.status === 'done') {
      return (b.occ.completedAt || b.occ.updatedAt) - (a.occ.completedAt || a.occ.updatedAt);
    }
    const ta = parseTimeToMinutes(a.task.startTime);
    const tb = parseTimeToMinutes(b.task.startTime);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    return a.task.createdAt - b.task.createdAt;
  });
  return list;
}

export function findRunningStudyTask(tasks: StudyTask[]): ResolvedStudyTask | null {
  let best: ResolvedStudyTask | null = null;
  for (const task of tasks) {
    for (const [dateKey, occ] of Object.entries(task.logs || {})) {
      if (occ.skipped) continue;
      if (occ.status === 'in_progress' && occ.timerStartedAt) {
        if (!best || (occ.timerStartedAt || 0) > (best.occ.timerStartedAt || 0)) {
          best = { task, dateKey, occ, isRunning: true };
        }
      }
    }
  }
  return best;
}

export interface DayPlanSummary {
  dateKey: string;
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  running: boolean;
  totalElapsedSec: number;
}

export function summarizeDatePlan(
  tasks: StudyTask[],
  dateKey: string,
  nowMs = Date.now()
): DayPlanSummary {
  const list = getTasksForDate(tasks, dateKey);
  let done = 0;
  let inProgress = 0;
  let todo = 0;
  let running = false;
  let totalElapsedSec = 0;

  for (const item of list) {
    if (item.occ.status === 'done') done += 1;
    else if (item.occ.status === 'in_progress') inProgress += 1;
    else todo += 1;
    if (item.isRunning) running = true;
    totalElapsedSec += getLiveElapsedSec(item.occ, nowMs);
  }

  return {
    dateKey,
    total: list.length,
    done,
    inProgress,
    todo,
    running,
    totalElapsedSec,
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHuman(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s === 0) return '0 分钟';
  if (s < 60) return `${s} 秒`;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0 && mins > 0) return `${hrs}小时${mins}分`;
  if (hrs > 0) return `${hrs}小时`;
  return `${mins}分钟`;
}

export function getNextTimerMode(current?: StudyTimerMode): StudyTimerMode {
  return current === 'pomodoro' ? 'stopwatch' : 'pomodoro';
}
