import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { KnowledgePoint } from '../types';
import { MathText } from './MathText';

interface QaAnswerEditorModalProps {
  point: KnowledgePoint | null;
  onClose: () => void;
  onSaved?: () => void;
}

export const QaAnswerEditorModal: React.FC<QaAnswerEditorModalProps> = ({
  point,
  onClose,
  onSaved,
}) => {
  const { customQaAnswers, getOriginalQaAnswer, saveCustomQaAnswer, resetCustomQaAnswer } =
    useAppStore();

  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!point) return;
    setError('');
    const cur = point.answerPoints && point.answerPoints.length > 0 ? point.answerPoints : [''];
    setLines([...cur]);
  }, [point]);

  if (!point) return null;

  const isBuiltIn = !point.isCustom;
  const hasCustomOverride = isBuiltIn && Boolean(customQaAnswers[point.id]?.length);

  const handleUpdateLine = (idx: number, val: string) => {
    setLines((prev) => prev.map((item, i) => (i === idx ? val : item)));
    if (error) setError('');
  };

  const handleAddLine = () => {
    setLines((prev) => [...prev, '']);
  };

  const handleRemoveLine = (idx: number) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= lines.length) return;
    setLines((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleRestoreDefault = () => {
    const orig = getOriginalQaAnswer(point.id);
    resetCustomQaAnswer(point.id);
    if (orig.length > 0) {
      setLines([...orig]);
    }
    onSaved?.();
    onClose();
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = lines.map((l) => l.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setError('请至少填写 1 条非空参考答案要点');
      return;
    }
    saveCustomQaAnswer(point.id, cleaned);
    onSaved?.();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#433226]/40 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4 safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Pencil className="h-4 w-4 text-[#7B52E6] shrink-0" />
            <h2 className="text-base font-extrabold text-[#433226]">编辑参考答案</h2>
            {hasCustomOverride && (
              <span className="rounded-full bg-[#FFF4D1] border border-[#EBC66E] px-2 py-0.5 text-[10px] font-extrabold text-[#8F5300]">
                已自定义
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {hasCustomOverride && (
              <button
                type="button"
                onClick={handleRestoreDefault}
                className="inline-flex items-center gap-1 rounded-xl bg-[#FFF6E8] border border-[#F5E0BE] px-2.5 py-1 text-[11px] font-extrabold text-[#C8761A] cursor-pointer active:scale-95"
              >
                <RotateCcw className="h-3 w-3" />
                恢复默认
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-[#836C5B] hover:bg-[#F5ECE2] cursor-pointer"
              aria-label="关闭"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 题目回顾区 */}
        <div className="rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] px-3.5 py-2.5 space-y-1">
          <div className="text-xs md:text-sm font-extrabold text-[#433226] leading-relaxed break-words">
            <MathText text={point.content} />
          </div>
          {point.answerKeywords && (
            <div className="text-[11px] font-bold text-[#836C5B]">
              原题要点：{point.answerKeywords}
            </div>
          )}
        </div>

        {/* 分点编辑表单 */}
        <form onSubmit={handleSave} noValidate className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#5E38C4]">
              分点参考答案（共 {lines.length} 条，支持同步到手机 / iPad）
            </span>
            <button
              type="button"
              onClick={handleAddLine}
              className="inline-flex items-center gap-1 rounded-xl bg-[#F3EEFF] border border-[#D4C3FA] px-2.5 py-1 text-[11px] font-extrabold text-[#5E38C4] cursor-pointer active:scale-95"
            >
              <Plus className="h-3 w-3" />
              新增一条
            </button>
          </div>

          <div className="space-y-2.5">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="rounded-2xl border-[1.5px] border-[#E5DAF9] bg-[#FCFAFF] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#5E38C4]">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#7B52E6] text-[10px] font-black text-white tabular-nums">
                      {idx + 1}
                    </span>
                    第 {idx + 1} 点
                  </span>
                  <div className="flex items-center gap-1">
                    {lines.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          className="rounded-lg p-1 text-[#8A75B8] hover:bg-white disabled:opacity-30 cursor-pointer"
                          title="上移"
                          aria-label="上移"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === lines.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          className="rounded-lg p-1 text-[#8A75B8] hover:bg-white disabled:opacity-30 cursor-pointer"
                          title="下移"
                          aria-label="下移"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          className="rounded-lg p-1 text-[#B49A86] hover:bg-[#FFF0F3] hover:text-[#D94B63] cursor-pointer"
                          title="删除该条"
                          aria-label="删除该条"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={line}
                  onChange={(e) => handleUpdateLine(idx, e.target.value)}
                  placeholder={`输入第 ${idx + 1} 条口语化答题要点…`}
                  className="w-full rounded-xl border border-[#DFD2FA] bg-white px-3 py-2 text-xs md:text-[13px] font-medium leading-relaxed text-[#433226] placeholder:text-[#B4A3D4] focus:border-[#7B52E6] focus:outline-none resize-y"
                />
              </div>
            ))}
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
              保存答案
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
