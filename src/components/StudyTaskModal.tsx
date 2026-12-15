import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, Clock3, Copy, Repeat, Sparkles, Tag, X } from 'lucide-react';
import type { StudyTask, StudyTaskRepeat } from '../types';
import {
  addDays,
  CATEGORY_PRESETS,
  formatDurationHuman,
  getTodayDateKey,
  minutesToTimeStr,
  parseTimeToMinutes,
  REPEAT_LABELS,
} from '../engine/studyPlanEngine';

export interface StudyTaskFormValues {
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  repeat: StudyTaskRepeat;
  repeatUntil?: string;
  category: string;
  plannedMinutes: number;
  note?: string;
}

interface StudyTaskModalProps {
  open: boolean;
  defaultDate: string;
  editingTask: StudyTask | null;
  copyingTask?: StudyTask | null;
  onClose: () => void;
  onSubmit: (values: StudyTaskFormValues) => void;
}

const DURATION_PRESETS = [15, 25, 30, 45, 60, 90, 120, 180];
const TIME_SLOT_PRESETS = [
  { label: '上午', start: '09:00', end: '11:00', minutes: 120 },
  { label: '下午', start: '14:00', end: '16:00', minutes: 120 },
  { label: '晚间', start: '19:30', end: '21:30', minutes: 120 },
  { label: '睡前', start: '22:00', end: '22:30', minutes: 30 },
];
const QUICK_TITLES = [
  { title: '背诵马哲核心考点', category: '背诵', minutes: 30 },
  { title: '刷时政选择题 30 题', category: '刷题', minutes: 25 },
  { title: '看专业课网课 1 节', category: '网课', minutes: 45 },
  { title: '限时做一套真题', category: '真题', minutes: 120 },
  { title: '复盘今日错题与易混点', category: '复盘', minutes: 20 },
];

/** 兼容 iPad / 中文输入法全角数字，规范提取纯半角数字 */
function normalizeDigits(raw: string): string {
  return raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[^\d]/g, '')
    .slice(0, 4);
}

export const StudyTaskModal: React.FC<StudyTaskModalProps> = ({
  open,
  defaultDate,
  editingTask,
  copyingTask = null,
  onClose,
  onSubmit,
}) => {
  const isCopyMode = !editingTask && Boolean(copyingTask);
  const seedTask = editingTask || copyingTask;
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [repeat, setRepeat] = useState<StudyTaskRepeat>('none');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [category, setCategory] = useState('背诵');
  const [customCategory, setCustomCategory] = useState('');
  const [plannedMinutesText, setPlannedMinutesText] = useState('30');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (seedTask) {
      setTitle(seedTask.title);
      setDate(editingTask ? seedTask.date : defaultDate || seedTask.date);
      setStartTime(seedTask.startTime || '');
      setEndTime(seedTask.endTime || '');
      setRepeat(seedTask.repeat || 'none');
      setRepeatUntil(seedTask.repeatUntil || '');
      const isPreset = CATEGORY_PRESETS.some((c) => c.label === seedTask.category);
      if (isPreset) {
        setCategory(seedTask.category);
        setCustomCategory('');
      } else {
        setCategory('__custom__');
        setCustomCategory(seedTask.category);
      }
      setPlannedMinutesText(String(seedTask.plannedMinutes || 30));
      setNote(seedTask.note || '');
    } else {
      setTitle('');
      setDate(defaultDate);
      setStartTime('');
      setEndTime('');
      setRepeat('none');
      setRepeatUntil('');
      setCategory('背诵');
      setCustomCategory('');
      setPlannedMinutesText('30');
      setNote('');
    }
  }, [open, editingTask, seedTask, defaultDate]);

  if (!open) return null;

  const parsedPlannedMinutes = Number(plannedMinutesText);

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    setError('');
    const sMin = parseTimeToMinutes(nextStart);
    const eMin = parseTimeToMinutes(endTime);
    if (sMin !== null && eMin !== null && eMin > sMin) {
      setPlannedMinutesText(String(eMin - sMin));
    } else if (sMin !== null && !endTime) {
      const curMins = parsedPlannedMinutes >= 5 && parsedPlannedMinutes <= 720 ? parsedPlannedMinutes : 30;
      if (sMin + curMins <= 23 * 60 + 59) {
        setEndTime(minutesToTimeStr(sMin + curMins));
      }
    }
  };

  const handleEndTimeChange = (nextEnd: string) => {
    setEndTime(nextEnd);
    setError('');
    const sMin = parseTimeToMinutes(startTime);
    const eMin = parseTimeToMinutes(nextEnd);
    if (sMin !== null && eMin !== null && eMin > sMin) {
      setPlannedMinutesText(String(eMin - sMin));
    }
  };

  const handleSelectDurationPreset = (mins: number) => {
    setPlannedMinutesText(String(mins));
    setError('');
    const sMin = parseTimeToMinutes(startTime);
    if (sMin !== null && endTime) {
      setEndTime(minutesToTimeStr(sMin + mins));
    }
  };

  const handleDurationInputChange = (raw: string) => {
    const cleaned = normalizeDigits(raw);
    setPlannedMinutesText(cleaned);
    setError('');
    const n = Number(cleaned);
    const sMin = parseTimeToMinutes(startTime);
    if (sMin !== null && endTime && n >= 1 && n <= 1440) {
      setEndTime(minutesToTimeStr(sMin + n));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请先填写任务名称，例如「背诵马哲第一章」');
      return;
    }
    if (!date) {
      setError('请选择计划日期');
      return;
    }

    const cleanStart = startTime.trim();
    const cleanEnd = endTime.trim();
    const sMin = parseTimeToMinutes(cleanStart);
    const eMin = parseTimeToMinutes(cleanEnd);
    if (cleanStart && sMin === null) {
      setError('开始时间格式不正确，请重新选择');
      return;
    }
    if (cleanEnd && eMin === null) {
      setError('结束时间格式不正确，请重新选择');
      return;
    }
    if (sMin !== null && eMin !== null && eMin <= sMin) {
      setError('结束时间需要晚于开始时间（例如 09:00 ~ 11:00）');
      return;
    }

    const rawMins = Number(normalizeDigits(plannedMinutesText));
    if (!plannedMinutesText.trim() || !Number.isFinite(rawMins) || rawMins < 1 || rawMins > 1440) {
      setError('预计时长请填写 1~1440 分钟（如 30、60、120）');
      return;
    }

    if (repeat !== 'none' && repeatUntil && repeatUntil < date) {
      setError('重复截止日期不能早于开始日期');
      return;
    }

    const finalCat =
      category === '__custom__' ? customCategory.trim() || '其他' : category;

    onSubmit({
      title: trimmedTitle,
      date,
      startTime: cleanStart || undefined,
      endTime: cleanEnd || undefined,
      repeat,
      repeatUntil: repeat !== 'none' && repeatUntil ? repeatUntil : undefined,
      category: finalCat,
      plannedMinutes: Math.round(rawMins),
      note: note.trim() || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#433226]/40 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4 safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {isCopyMode && <Copy className="h-4 w-4 text-[var(--primary)] shrink-0" />}
            <h2 className="text-base font-extrabold text-[#433226]">
              {editingTask ? '编辑学习任务' : isCopyMode ? '复制任务卡片' : '新建学习任务'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#836C5B] hover:bg-[#F5ECE2] cursor-pointer"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isCopyMode && (
          <div className="rounded-2xl bg-[var(--primary-soft)]/70 border border-[var(--primary)]/25 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-bold text-[var(--primary-dark)]">
              已填入原任务配置，可按需微调后保存为新任务
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setDate(getTodayDateKey())}
                className="rounded-lg bg-white/90 border border-[var(--border-soft)] px-2 py-0.5 text-[10px] font-extrabold text-[#6E5949] hover:border-[var(--primary)] cursor-pointer"
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => setDate(addDays(date || getTodayDateKey(), 1))}
                className="rounded-lg bg-white/90 border border-[var(--border-soft)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--primary-dark)] hover:border-[var(--primary)] cursor-pointer"
              >
                +1天
              </button>
            </div>
          </div>
        )}

        {/* noValidate 防止 iPad/iOS Safari PWA 静默拦截表单提交，所有校验统一由 handleSave 展示清晰中文提示 */}
        <form onSubmit={handleSave} noValidate className="space-y-4">
          {/* 标题输入 + 快捷灵感 */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold text-[#6E5949]">任务内容 *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError('');
              }}
              placeholder="例如：背诵马哲核心考点 / 看行测网课 2 节"
              maxLength={60}
              className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3.5 py-2.5 text-sm font-bold text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none"
            />
            {!editingTask && !isCopyMode && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {QUICK_TITLES.map((q) => (
                  <button
                    key={q.title}
                    type="button"
                    onClick={() => {
                      setTitle(q.title);
                      setCategory(q.category);
                      setCustomCategory('');
                      handleSelectDurationPreset(q.minutes);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-soft)] bg-[var(--bg-cream)] px-2.5 py-1 text-[11px] font-bold text-[#836C5B] hover:border-[var(--primary)] hover:text-[var(--primary-dark)] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3 text-[#F59E3F]" />
                    {q.title}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 分类标签 */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#6E5949]">
              <Tag className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>分类标签</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_PRESETS.map((c) => {
                const active = category === c.label;
                return (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => {
                      setCategory(c.label);
                      setCustomCategory('');
                    }}
                    className={`rounded-xl border-[1.5px] px-3 py-1.5 text-xs font-extrabold transition-all cursor-pointer ${
                      active
                        ? `${c.bg} ${c.text} ${c.border} ring-2 ring-offset-1 ring-[var(--primary)]/30`
                        : 'border-[var(--border-soft)] bg-white text-[#836C5B]'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setCategory('__custom__')}
                className={`rounded-xl border-[1.5px] px-3 py-1.5 text-xs font-extrabold transition-all cursor-pointer ${
                  category === '__custom__'
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                    : 'border-dashed border-[#D7C3B1] bg-white text-[#836C5B]'
                }`}
              >
                + 自定义
              </button>
            </div>
            {category === '__custom__' && (
              <input
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="输入自定义标签（最多 6 个字）"
                maxLength={8}
                className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-bold text-[#433226] focus:border-[var(--primary)] focus:outline-none"
              />
            )}
          </div>

          {/* 日期与重复规则 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#6E5949]">
                {repeat === 'none' ? '计划日期' : '起始日期'}
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-bold text-[#433226] focus:border-[var(--primary)] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-xs font-extrabold text-[#6E5949]">
                <Repeat className="h-3.5 w-3.5 text-[#4F92F5]" />
                <span>重复方式</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(REPEAT_LABELS) as StudyTaskRepeat[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRepeat(r)}
                    className={`rounded-xl border-[1.5px] py-1.5 text-[11px] font-extrabold cursor-pointer ${
                      repeat === r
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                        : 'border-[var(--border-soft)] bg-white text-[#836C5B]'
                    }`}
                  >
                    {REPEAT_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {repeat !== 'none' && (
            <div className="space-y-1.5 rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-[#6E5949]">
                  重复截止日期（选填，留空则长期生效）
                </label>
                {repeatUntil && (
                  <button
                    type="button"
                    onClick={() => setRepeatUntil('')}
                    className="text-[11px] font-bold text-[var(--primary-dark)] cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>
              <input
                type="date"
                value={repeatUntil}
                onChange={(e) => setRepeatUntil(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-soft)] bg-white px-3 py-1.5 text-xs font-bold text-[#433226] focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
          )}

          {/* 计划时间段（选填：几点开始 ~ 几点结束，自动联动预计时长） */}
          <div className="space-y-2 rounded-2xl bg-[var(--bg-cream)]/85 border border-[var(--border-soft)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#6E5949]">
                <Clock3 className="h-3.5 w-3.5 text-[#7B52E6]" />
                <span>计划时间段（选填）</span>
              </div>
              {(startTime || endTime) && (
                <button
                  type="button"
                  onClick={() => {
                    setStartTime('');
                    setEndTime('');
                    setError('');
                  }}
                  className="text-[11px] font-bold text-[var(--primary-dark)] cursor-pointer"
                >
                  清空时段
                </button>
              )}
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="space-y-1 min-w-0">
                <span className="block text-[10px] font-bold text-[#9A8574] pl-1">开始时间</span>
                <input
                  type="time"
                  aria-label="开始时间"
                  value={startTime}
                  onChange={(e) => handleStartTimeChange(e.target.value)}
                  className="w-full min-w-0 rounded-xl border-[1.5px] border-[var(--border-soft)] bg-white px-2.5 py-2 text-xs font-extrabold text-[#433226] tabular-nums focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
              <span className="pt-4 text-xs font-extrabold text-[#A08A78]">至</span>
              <div className="space-y-1 min-w-0">
                <span className="block text-[10px] font-bold text-[#9A8574] pl-1">结束时间</span>
                <input
                  type="time"
                  aria-label="结束时间"
                  value={endTime}
                  onChange={(e) => handleEndTimeChange(e.target.value)}
                  className="w-full min-w-0 rounded-xl border-[1.5px] border-[var(--border-soft)] bg-white px-2.5 py-2 text-xs font-extrabold text-[#433226] tabular-nums focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-0.5">
              {TIME_SLOT_PRESETS.map((slot) => {
                const active = startTime === slot.start && endTime === slot.end;
                return (
                  <button
                    key={slot.label}
                    type="button"
                    onClick={() => {
                      setStartTime(slot.start);
                      setEndTime(slot.end);
                      setPlannedMinutesText(String(slot.minutes));
                      setError('');
                    }}
                    className={`rounded-xl border px-2 py-1.5 text-[10.5px] font-extrabold transition-all cursor-pointer tabular-nums ${
                      active
                        ? 'border-[#7B52E6] bg-[#F3EEFF] text-[#5E38C4]'
                        : 'border-[var(--border-soft)] bg-white text-[#836C5B] hover:border-[#C6B3F5]'
                    }`}
                  >
                    {slot.label} {slot.start}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 预计时长（支持 iPad 自由输入任意 1~1440 分钟 + 常用一键预设含 120/180 分） */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#6E5949]">
                <Clock className="h-3.5 w-3.5 text-[#F59E3F]" />
                <span>预计时长</span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="预计时长分钟"
                  value={plannedMinutesText}
                  onChange={(e) => handleDurationInputChange(e.target.value)}
                  placeholder="30"
                  className="w-20 rounded-xl border-[1.5px] border-[var(--border-soft)] bg-white px-2.5 py-1.5 text-center text-sm font-extrabold text-[#433226] tabular-nums focus:border-[var(--primary)] focus:outline-none"
                />
                <span className="text-xs font-bold text-[#836C5B]">分钟</span>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleSelectDurationPreset(m)}
                  className={`rounded-xl border-[1.5px] py-1.5 text-[11px] font-extrabold tabular-nums cursor-pointer ${
                    parsedPlannedMinutes === m
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                      : 'border-[var(--border-soft)] bg-white text-[#836C5B]'
                  }`}
                >
                  {m >= 60 && m % 60 === 0 ? `${m}分 (${m / 60}h)` : `${m}分`}
                </button>
              ))}
            </div>
          </div>

          {/* 备注 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#6E5949]">
              备注（选填：网课集数、资料页码、重点提醒）
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：讲义 P32~P48，重点背易混时间节点"
              maxLength={200}
              className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3.5 py-2 text-xs font-semibold text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none resize-none"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[#FFF0F3] border border-[#FBC5D0] px-3 py-2 text-xs font-bold text-[#D94B63]">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="mochi-btn-soft flex-1 py-2.5 text-sm font-extrabold"
            >
              取消
            </button>
            <button
              type="submit"
              className="mochi-btn-primary flex-[1.6] py-2.5 text-sm font-extrabold flex items-center justify-center gap-1.5"
            >
              <Check className="h-4 w-4" />
              {editingTask ? '保存修改' : isCopyMode ? '保存为新任务' : '添加任务'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface CompleteSummaryModalProps {
  open: boolean;
  taskTitle: string;
  elapsedSec: number;
  initialSummary?: string;
  isEditOnly?: boolean;
  onClose: () => void;
  onConfirm: (summary: string) => void;
}

export const CompleteSummaryModal: React.FC<CompleteSummaryModalProps> = ({
  open,
  taskTitle,
  elapsedSec,
  initialSummary = '',
  isEditOnly = false,
  onClose,
  onConfirm,
}) => {
  const [summary, setSummary] = useState(initialSummary);

  useEffect(() => {
    if (open) setSummary(initialSummary);
  }, [open, initialSummary]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#433226]/40 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl p-5 space-y-4 safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[#259164]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <h3 className="text-base font-extrabold text-[#433226]">
                {isEditOnly ? '编辑完成小结' : '完成打卡'}
              </h3>
            </div>
            <p className="text-xs font-bold text-[#836C5B] truncate">「{taskTitle}」</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#836C5B] hover:bg-[#F5ECE2] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {elapsedSec > 0 && (
          <div className="rounded-2xl bg-[#E9FBF2] border border-[#B8EDD4] px-3.5 py-2.5 flex items-center justify-between text-xs font-extrabold text-[#259164]">
            <span>本次累计专注用时</span>
            <span className="tabular-nums">{formatDurationHuman(elapsedSec)}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-extrabold text-[#6E5949]">
            完成小结（选填，记下收获或下次复盘重点）
          </label>
          <textarea
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="例如：难点基本过完，明天重点复盘易错法条～"
            maxLength={240}
            className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none resize-none"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="mochi-btn-soft flex-1 py-2.5 text-sm font-extrabold"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => onConfirm(summary)}
            className="mochi-btn-success flex-[1.6] py-2.5 text-sm font-extrabold flex items-center justify-center gap-1.5"
          >
            <Check className="h-4 w-4" />
            {isEditOnly ? '保存小结' : summary.trim() ? '保存小结并完成' : '直接完成打卡'}
          </button>
        </div>
      </div>
    </div>
  );
};
