import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, RotateCcw, Scissors, Sparkles, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { ClozeSpan, KnowledgePoint } from '../types';
import {
  alignSelectionToMathSafeRange,
  buildDistractorsForBlank,
  extractQuickBlankCandidates,
} from '../engine/customBlankUtils';
import { MathText } from './MathText';

interface BlankEditorModalProps {
  point: KnowledgePoint | null;
  onClose: () => void;
  onSaved?: () => void;
}

export const BlankEditorModal: React.FC<BlankEditorModalProps> = ({
  point,
  onClose,
  onSaved,
}) => {
  const {
    bank,
    customBlanks,
    getOriginalBlanks,
    saveCustomBlanks,
    resetCustomBlanks,
  } = useAppStore();

  const [draftBlanks, setDraftBlanks] = useState<ClozeSpan[]>([]);
  const [manualWord, setManualWord] = useState('');
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number } | null>(null);
  const [showSelectBox, setShowSelectBox] = useState(false);
  const [error, setError] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!point) return;
    setDraftBlanks([...(point.blanks || [])].sort((a, b) => a.start - b.start));
    setManualWord('');
    setSelectionRange(null);
    setShowSelectBox(false);
    setError('');
  }, [point]);

  const originalBlanks = useMemo(
    () => (point ? getOriginalBlanks(point.id) : []),
    [point, getOriginalBlanks]
  );

  const quickCandidates = useMemo(
    () => (point ? extractQuickBlankCandidates(point.content) : []),
    [point]
  );

  const hasSavedOverride = Boolean(point && !point.isCustom && customBlanks[point.id]?.length);

  if (!point) return null;

  const overlapsDraft = (start: number, end: number) =>
    draftBlanks.some((b) => !(end <= b.start || start >= b.end));

  const addBlankRange = (rawStart: number, rawEnd: number): boolean => {
    const aligned = alignSelectionToMathSafeRange(point.content, rawStart, rawEnd);
    if (!aligned) {
      setError('选区无效或只选中了半个数学公式，请选中完整词条或完整公式');
      return false;
    }
    if (overlapsDraft(aligned.start, aligned.end)) {
      setError('该位置与已有挖空重叠，请先删掉重叠的旧挖空再添加');
      return false;
    }
    const distractors = buildDistractorsForBlank(
      aligned.text,
      point,
      bank.items,
      originalBlanks
    );
    const nextSpan: ClozeSpan = {
      start: aligned.start,
      end: aligned.end,
      text: aligned.text,
      category: '核心概念',
      weight: 3,
      distractors,
    };
    setDraftBlanks((prev) => [...prev, nextSpan].sort((a, b) => a.start - b.start));
    setError('');
    return true;
  };

  const removeBlankAt = (start: number, end: number) => {
    setDraftBlanks((prev) => prev.filter((b) => !(b.start === start && b.end === end)));
    setError('');
  };

  const handleToggleQuickCandidate = (start: number, end: number) => {
    const exact = draftBlanks.find((b) => b.start === start && b.end === end);
    if (exact) {
      removeBlankAt(start, end);
      return;
    }
    addBlankRange(start, end);
  };

  const handleAddByKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualWord.trim();
    if (!q) {
      setError('请输入正文中想要挖空的词或公式');
      return;
    }
    // 查找所有匹配位置，优先取第一个未与已有挖空重叠的位置
    let searchFrom = 0;
    let foundUnoccupied: { start: number; end: number } | null = null;
    let foundAny = false;
    while (searchFrom < point.content.length) {
      const idx = point.content.indexOf(q, searchFrom);
      if (idx === -1) break;
      foundAny = true;
      if (!overlapsDraft(idx, idx + q.length)) {
        foundUnoccupied = { start: idx, end: idx + q.length };
        break;
      }
      searchFrom = idx + 1;
    }

    if (!foundAny) {
      setError(`正文中找不到「${q}」，请核对文字或直接点选下方候选词 / 划词设空`);
      return;
    }
    if (!foundUnoccupied) {
      setError(`「${q}」所在位置已经设为挖空啦`);
      return;
    }

    if (addBlankRange(foundUnoccupied.start, foundUnoccupied.end)) {
      setManualWord('');
    }
  };

  const handleTextareaSelect = () => {
    const el = textareaRef.current;
    if (!el) return;
    const s = el.selectionStart ?? 0;
    const e = el.selectionEnd ?? 0;
    if (e > s) {
      setSelectionRange({ start: s, end: e });
      setError('');
    } else {
      setSelectionRange(null);
    }
  };

  const alignedPreviewSelection = selectionRange
    ? alignSelectionToMathSafeRange(point.content, selectionRange.start, selectionRange.end)
    : null;

  const handleAddSelectedRange = () => {
    if (!alignedPreviewSelection) return;
    if (addBlankRange(alignedPreviewSelection.start, alignedPreviewSelection.end)) {
      setSelectionRange(null);
    }
  };

  const handleRestoreDefault = () => {
    if (!point.isCustom && originalBlanks.length > 0) {
      setDraftBlanks([...originalBlanks].sort((a, b) => a.start - b.start));
      setError('');
    }
  };

  const handleSave = () => {
    if (draftBlanks.length === 0) {
      setError('请至少保留 1 处挖空后再保存');
      return;
    }
    // 若与系统默认挖空完全一致且为内置题，直接清理覆盖恢复默认
    const isSameAsOriginal =
      !point.isCustom &&
      draftBlanks.length === originalBlanks.length &&
      draftBlanks.every(
        (b, i) =>
          b.start === originalBlanks[i]?.start &&
          b.end === originalBlanks[i]?.end &&
          b.text === originalBlanks[i]?.text
      );

    if (isSameAsOriginal && hasSavedOverride) {
      resetCustomBlanks(point.id);
    } else {
      saveCustomBlanks(point.id, draftBlanks);
    }
    onSaved?.();
    onClose();
  };

  // 实时渲染带高亮挖空的正文预览（点高亮词可直接移除）
  const renderPreview = () => {
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    const sorted = [...draftBlanks].sort((a, b) => a.start - b.start);
    sorted.forEach((b, idx) => {
      if (b.start > cursor) {
        parts.push(
          <span key={`t-${idx}`}>
            <MathText text={point.content.slice(cursor, b.start)} />
          </span>
        );
      }
      parts.push(
        <button
          key={`b-${b.start}-${b.end}`}
          type="button"
          onClick={() => removeBlankAt(b.start, b.end)}
          title="点击取消该挖空"
          className="mx-0.5 inline-flex items-center gap-0.5 rounded-lg bg-[#FFE8A3] border border-[#EAB949] px-1.5 py-0.5 text-[#6D3D00] font-extrabold hover:bg-[#FFD8DF] hover:border-[#F2667D] hover:text-[#B92D48] transition-colors cursor-pointer align-baseline"
        >
          <MathText text={point.content.slice(b.start, b.end)} compact />
          <X className="h-3 w-3 shrink-0 opacity-70" />
        </button>
      );
      cursor = b.end;
    });
    if (cursor < point.content.length) {
      parts.push(
        <span key="tail">
          <MathText text={point.content.slice(cursor)} />
        </span>
      );
    }
    return parts;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#433226]/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4 safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Scissors className="h-4 w-4 text-[var(--primary)] shrink-0" />
            <h2 className="text-base font-extrabold text-[#433226] truncate">
              手动调整挖空 · {point.topic}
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

        {/* 1. 实时效果预览（点击高亮词可直接删掉该空） */}
        <div className="rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-[#836C5B]">
              实时预览（点击黄色高亮词可直接取消该空）
            </span>
            {!point.isCustom && originalBlanks.length > 0 && (
              <button
                type="button"
                onClick={handleRestoreDefault}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-cream)] border border-[var(--border-soft)] px-2 py-0.5 text-[11px] font-bold text-[#836C5B] hover:text-[var(--primary-dark)] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                恢复默认
              </button>
            )}
          </div>
          <div className="text-[14.5px] leading-[2] text-[#433226] font-medium break-words">
            {renderPreview()}
          </div>
        </div>

        {/* 2. 当前挖空列表 */}
        <div className="space-y-1.5">
          <div className="text-xs font-extrabold text-[#6E5949]">
            当前挖空（{draftBlanks.length} 处）
          </div>
          {draftBlanks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DFCBB9] bg-[var(--bg-cream)] px-3 py-2 text-xs font-bold text-[#A08A78]">
              暂无挖空，请从下方一键勾选、输入词条或划词添加～
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {draftBlanks.map((b) => (
                <span
                  key={`${b.start}-${b.end}`}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FFF4D1] border border-[#EBC66E] px-2.5 py-1 text-xs font-extrabold text-[#754300]"
                >
                  <MathText text={b.text} compact />
                  <button
                    type="button"
                    onClick={() => removeBlankAt(b.start, b.end)}
                    className="rounded-full p-0.5 hover:bg-[#F2667D] hover:text-white cursor-pointer"
                    aria-label={`移除挖空 ${b.text}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 3. 一键勾选公式 / 候选词（iPad / 手机最顺手） */}
        {quickCandidates.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-xs font-extrabold text-[#6E5949]">
              <Sparkles className="h-3.5 w-3.5 text-[#F59E3F]" />
              <span>一键点选公式 / 关键短语（点一下设空或取消）</span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {quickCandidates.map((c) => {
                const isSelected = draftBlanks.some(
                  (b) => b.start === c.start && b.end === c.end
                );
                const isBlocked = !isSelected && overlapsDraft(c.start, c.end);
                return (
                  <button
                    key={`${c.start}-${c.end}`}
                    type="button"
                    disabled={isBlocked}
                    onClick={() => handleToggleQuickCandidate(c.start, c.end)}
                    className={`inline-flex items-center gap-1 rounded-xl border-[1.5px] px-2.5 py-1 text-xs font-bold transition-all ${
                      isSelected
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)] cursor-pointer'
                        : isBlocked
                          ? 'border-[#EFE4D8] bg-[#FAF4ED] text-[#C2B0A0] opacity-55 cursor-not-allowed'
                          : 'border-[var(--border-soft)] bg-white text-[#433226] hover:border-[var(--primary)] cursor-pointer'
                    }`}
                  >
                    {isSelected ? <Check className="h-3 w-3 shrink-0" /> : <Plus className="h-3 w-3 shrink-0 opacity-60" />}
                    <MathText text={c.text} compact />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. 输入任意正文词快速设空 */}
        <form onSubmit={handleAddByKeyword} noValidate className="space-y-1.5">
          <label className="block text-xs font-extrabold text-[#6E5949]">
            指定任意词设空（支持中文或公式原词）
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualWord}
              onChange={(e) => {
                setManualWord(e.target.value);
                if (error) setError('');
              }}
              placeholder="输入正文里想挖的词，例如 充要条件"
              className="flex-1 min-w-0 rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-bold text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 inline-flex items-center gap-1 rounded-2xl bg-[var(--primary)] px-3.5 py-2 text-xs font-extrabold text-white shadow-[0_2px_0_var(--primary-dark)] active:translate-y-0.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              设为空
            </button>
          </div>
        </form>

        {/* 5. 划词精准设空（展开后可拖动选中原文任意片段，自动防切坏公式） */}
        <div className="rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#6E5949]">
              高级：拖动划词精准设空
            </span>
            <button
              type="button"
              onClick={() => setShowSelectBox((v) => !v)}
              className="text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer"
            >
              {showSelectBox ? '收起原文框' : '展开原文框'}
            </button>
          </div>
          {showSelectBox && (
            <div className="space-y-2">
              <textarea
                ref={textareaRef}
                readOnly
                rows={4}
                value={point.content}
                onSelect={handleTextareaSelect}
                onKeyUp={handleTextareaSelect}
                onMouseUp={handleTextareaSelect}
                onTouchEnd={() => window.setTimeout(handleTextareaSelect, 60)}
                className="w-full rounded-xl border-[1.5px] border-[var(--border-soft)] bg-white p-2.5 text-xs font-medium leading-relaxed text-[#433226] focus:border-[var(--primary)] focus:outline-none select-text"
              />
              <button
                type="button"
                disabled={!alignedPreviewSelection}
                onClick={handleAddSelectedRange}
                className="w-full rounded-xl bg-[#4F92F5] py-2 text-xs font-extrabold text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                {alignedPreviewSelection
                  ? `+ 将「${alignedPreviewSelection.text.slice(0, 22)}${alignedPreviewSelection.text.length > 22 ? '…' : ''}」设为挖空`
                  : '在上方原文框中拖动选中想挖的文字'}
              </button>
            </div>
          )}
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
            type="button"
            onClick={handleSave}
            className="mochi-btn-primary flex-[1.6] py-2.5 text-sm font-extrabold flex items-center justify-center gap-1.5"
          >
            <Check className="h-4 w-4" />
            保存挖空（{draftBlanks.length} 处）
          </button>
        </div>
      </div>
    </div>
  );
};
