import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, Repeat, Sparkles, Tag, X } from 'lucide-react';
import type { StudyTask, StudyTaskRepeat } from '../types';
import {
  CATEGORY_PRESETS,
  formatDurationHuman,
  REPEAT_LABELS,
} from '../engine/studyPlanEngine';

export interface StudyTaskFormValues {
  title: string;
  date: string;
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
  onClose: () => void;
  onSubmit: (values: StudyTaskFormValues) => void;
}

const DURATION_PRESETS = [15, 25, 30, 45, 60, 90];
const QUICK_TITLES = [
  { title: '背诵马哲核心考点', category: '背诵', minutes: 30 },
  { title: '刷时政选择题 30 题', category: '刷题', minutes: 25 },
  { title: '看专业课网课 1 节', category: '网课', minutes: 45 },
  { title: '限时做一套真题', category: '真题', minutes: 60 },
  { title: '复盘今日错题与易混点', category: '复盘', minutes: 20 },
];

export const StudyTaskModal: React.FC<StudyTaskModalProps> = ({
  open,
  defaultDate,
  editingTask,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [repeat, setRepeat] = useState<StudyTaskRepeat>('none');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [category, setCategory] = useState('背诵');
  const [customCategory, setCustomCategory] = useState('');
  const [plannedMinutes, setPlannedMinutes] = useState(30);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingTask) {
      setTitle(editingTask.title);
      setDate(editingTask.date);
      setRepeat(editingTask.repeat || 'none');
      setRepeatUntil(editingTask.repeatUntil || '');
      const isPreset = CATEGORY_PRESETS.some((c) => c.label === editingTask.category);
      if (isPreset) {
        setCategory(editingTask.category);
        setCustomCategory('');
      } else {
        setCategory('__custom__');
        setCustomCategory(editingTask.category);
      }
      setPlannedMinutes(editingTask.plannedMinutes || 30);
      setNote(editingTask.note || '');
    } else {
      setTitle('');
      setDate(defaultDate);
      setRepeat('none');
      setRepeatUntil('');
      setCategory('背诵');
      setCustomCategory('');
      setPlannedMinutes(30);
      setNote('');
    }
  }, [open, editingTask, defaultDate]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请先填写任务名称，例如「背诵马哲第一章」');
      return;
    }
    const finalCat =
      category === '__custom__' ? customCategory.trim() || '其他' : category;
    const mins = Math.max(5, Math.min(480, Number(plannedMinutes) || 30));
    if (repeat !== 'none' && repeatUntil && repeatUntil < date) {
      setError('重复截止日期不能早于开始日期');
      return;
    }
    onSubmit({
      title: trimmedTitle,
      date,
      repeat,
      repeatUntil: repeat !== 'none' && repeatUntil ? repeatUntil : undefined,
      category: finalCat,
      plannedMinutes: mins,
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
          <h2 className="text-base font-extrabold text-[#433226]">
            {editingTask ? '编辑学习任务' : '新建学习任务'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#836C5B] hover:bg-[#F5ECE2] cursor-pointer"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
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
              autoFocus
              className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3.5 py-2.5 text-sm font-bold text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none"
            />
            {!editingTask && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {QUICK_TITLES.map((q) => (
                  <button
                    key={q.title}
                    type="button"
                    onClick={() => {
                      setTitle(q.title);
                      setCategory(q.category);
                      setCustomCategory('');
                      setPlannedMinutes(q.minutes);
                      setError('');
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
                required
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
                min={date}
                onChange={(e) => setRepeatUntil(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-soft)] bg-white px-3 py-1.5 text-xs font-bold text-[#433226] focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
          )}

          {/* 预计时长 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#6E5949]">
                <Clock className="h-3.5 w-3.5 text-[#F59E3F]" />
                <span>预计时长</span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={5}
                  max={480}
                  step={5}
                  value={plannedMinutes}
                  onChange={(e) => setPlannedMinutes(Number(e.target.value))}
                  className="w-16 rounded-xl border border-[var(--border-soft)] bg-white px-2 py-1 text-center text-xs font-extrabold text-[#433226] tabular-nums focus:border-[var(--primary)] focus:outline-none"
                />
                <span className="text-xs font-bold text-[#836C5B]">分钟</span>
              </div>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlannedMinutes(m)}
                  className={`rounded-xl border-[1.5px] py-1.5 text-[11px] font-extrabold tabular-nums cursor-pointer ${
                    plannedMinutes === m
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                      : 'border-[var(--border-soft)] bg-white text-[#836C5B]'
                  }`}
                >
                  {m}分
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
              {editingTask ? '保存修改' : '添加任务'}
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
            autoFocus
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
