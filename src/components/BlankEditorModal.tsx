import React, { useEffect, useMemo, useState } from 'react';
import { Check, Hand, Plus, RotateCcw, Scissors, Sparkles, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { ClozeSpan, KnowledgePoint } from '../types';
import {
  alignSelectionToMathSafeRange,
  buildDistractorsForBlank,
  extractQuickBlankCandidates,
  tokenizeContentForBlankPicker,
  type InteractivePickerToken,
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
  const [pickMode, setPickMode] = useState<'word' | 'char'>('word');
  const [pickRange, setPickRange] = useState<{ start: number; end: number } | null>(null);
  const [manualWord, setManualWord] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!point) return;
    setDraftBlanks([...(point.blanks || [])].sort((a, b) => a.start - b.start));
    setPickMode('word');
    setPickRange(null);
    setManualWord('');
    setError('');
  }, [point]);

  const originalBlanks = useMemo(
    () => (point ? getOriginalBlanks(point.id) : []),
    [point, getOriginalBlanks]
  );

  const quickCandidates = useMemo(
    () => (point ? extractQuickBlankCandidates(point.content, originalBlanks) : []),
    [point, originalBlanks]
  );

  const pickerTokens = useMemo(
    () => (point ? tokenizeContentForBlankPicker(point.content, draftBlanks, pickMode) : []),
    [point, draftBlanks, pickMode]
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
    setPickRange(null);
    setError('');
  };

  const handleTokenClick = (tok: InteractivePickerToken) => {
    if (tok.type !== 'token') return;
    setError('');

    if (!pickRange) {
      setPickRange({ start: tok.start, end: tok.end });
      return;
    }

    // 再次点击当前单选词 -> 取消选择
    if (pickRange.start === tok.start && pickRange.end === tok.end) {
      setPickRange(null);
      return;
    }

    // 点击已选多词区间内的某个词 -> 以该词重新开始选择
    if (tok.start >= pickRange.start && tok.end <= pickRange.end) {
      setPickRange({ start: tok.start, end: tok.end });
      return;
    }

    const mergedStart = Math.min(pickRange.start, tok.start);
    const mergedEnd = Math.max(pickRange.end, tok.end);
    const mergedText = point.content.slice(mergedStart, mergedEnd);
    const crossesSentenceBreak = /[。！？；\n]/.test(mergedText);

    if (
      !overlapsDraft(mergedStart, mergedEnd) &&
      !crossesSentenceBreak &&
      mergedEnd - mergedStart <= 48
    ) {
      setPickRange({ start: mergedStart, end: mergedEnd });
    } else {
      // 跨已有挖空、跨整句或过长时，直接平滑切换为以当前点击词为新起点
      setPickRange({ start: tok.start, end: tok.end });
    }
  };

  const alignedPickRange = pickRange
    ? alignSelectionToMathSafeRange(point.content, pickRange.start, pickRange.end)
    : null;

  const handleConfirmPickedBlank = () => {
    if (!alignedPickRange) return;
    if (addBlankRange(alignedPickRange.start, alignedPickRange.end)) {
      setPickRange(null);
    }
  };

  const handleToggleQuickCandidate = (start: number, end: number) => {
    setPickRange(null);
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
      setError(`正文中找不到「${q}」，请直接点选上方正文词语设空`);
      return;
    }
    if (!foundUnoccupied) {
      setError(`「${q}」所在位置已经设为挖空啦`);
      return;
    }

    if (addBlankRange(foundUnoccupied.start, foundUnoccupied.end)) {
      setManualWord('');
      setPickRange(null);
    }
  };

  const handleRestoreDefault = () => {
    if (!point.isCustom && originalBlanks.length > 0) {
      setDraftBlanks([...originalBlanks].sort((a, b) => a.start - b.start));
      setPickRange(null);
      setError('');
    }
  };

  const handleSave = () => {
    if (draftBlanks.length === 0) {
      setError('请至少保留 1 处挖空后再保存');
      return;
    }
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

  const hasMathQuickCandidate = quickCandidates.some((c) => c.isMath);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#433226]/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4 safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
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

        {/* 1. 点词连选正文交互区（按词选 / 按字选 + 点击黄色挖空删除） */}
        <div className="rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#6E5949]">
              <Hand className="h-3.5 w-3.5 text-[#4F92F5]" />
              点击正文选词设空
            </span>
            <div className="flex items-center gap-1.5">
              <div
                className="inline-flex rounded-xl bg-[var(--bg-cream)] border border-[var(--border-soft)] p-0.5"
                role="group"
                aria-label="选词粒度"
              >
                <button
                  type="button"
                  onClick={() => {
                    setPickMode('word');
                    setPickRange(null);
                  }}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold transition-colors cursor-pointer ${
                    pickMode === 'word'
                      ? 'bg-white text-[#433226] shadow-xs'
                      : 'text-[#9A8473] hover:text-[#6E5949]'
                  }`}
                >
                  按词选
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickMode('char');
                    setPickRange(null);
                  }}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold transition-colors cursor-pointer ${
                    pickMode === 'char'
                      ? 'bg-white text-[#433226] shadow-xs'
                      : 'text-[#9A8473] hover:text-[#6E5949]'
                  }`}
                >
                  按字选
                </button>
              </div>
              {!point.isCustom && originalBlanks.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreDefault}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-cream)] border border-[var(--border-soft)] px-2 py-1 text-[11px] font-bold text-[#836C5B] hover:text-[var(--primary-dark)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  恢复默认
                </button>
              )}
            </div>
          </div>

          <div
            data-testid="blank-picker-canvas"
            className="text-[14px] leading-[2.2] text-[#433226] font-medium break-words select-none"
          >
            {pickerTokens.map((tok) => {
              if (tok.type === 'blank') {
                return (
                  <button
                    key={`b-${tok.start}-${tok.end}`}
                    type="button"
                    onClick={() => removeBlankAt(tok.start, tok.end)}
                    title="点击取消该挖空"
                    className="mx-0.5 my-0.5 inline-flex items-center gap-0.5 rounded-lg bg-[#FFE8A3] border border-[#EAB949] px-1.5 py-0.5 text-[#6D3D00] font-extrabold hover:bg-[#FFD8DF] hover:border-[#F2667D] hover:text-[#B92D48] transition-colors cursor-pointer align-baseline leading-[1.45]"
                  >
                    <MathText text={tok.text} compact />
                    <X className="h-3 w-3 shrink-0 opacity-70" />
                  </button>
                );
              }

              if (tok.type === 'punct') {
                if (tok.text.includes('\n')) {
                  return <br key={`br-${tok.start}-${tok.end}`} />;
                }
                const inPickedSpan = Boolean(
                  pickRange && tok.start >= pickRange.start && tok.end <= pickRange.end
                );
                return (
                  <span
                    key={`p-${tok.start}-${tok.end}`}
                    className={
                      inPickedSpan
                        ? 'rounded bg-[#DCEBFF] px-0.5 text-[#174EA6] font-extrabold'
                        : 'mx-[0.5px] text-[#9A8473]'
                    }
                  >
                    {tok.text}
                  </span>
                );
              }

              const isSelected = Boolean(
                pickRange && tok.start >= pickRange.start && tok.end <= pickRange.end
              );

              return (
                <button
                  key={`t-${tok.start}-${tok.end}`}
                  type="button"
                  data-picker-token={tok.text}
                  onClick={() => handleTokenClick(tok)}
                  className={`inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer align-baseline leading-[1.45] ${
                    pickMode === 'char'
                      ? 'mx-[1px] my-[2px] px-1 py-0.5 min-w-[24px]'
                      : 'mx-[1.5px] my-[2px] px-1.5 py-0.5'
                  } ${
                    isSelected
                      ? 'bg-[#DCEBFF] border-[#5B9BF8] text-[#174EA6] font-extrabold shadow-[0_1px_0_rgba(91,155,248,0.28)]'
                      : tok.isMath
                        ? 'bg-[#F4F8FF] border-[#D7E6FD] text-[#2F3E58] hover:border-[#5B9BF8] hover:bg-[#EAF2FF]'
                        : 'bg-[#FBF6F0] border-[#EFE3D6] text-[#433226] hover:border-[#5B9BF8] hover:bg-[#EEF5FF]'
                  }`}
                >
                  {tok.isMath ? <MathText text={tok.text} compact /> : tok.text}
                </button>
              );
            })}
          </div>

          {alignedPickRange ? (
            <div className="rounded-xl bg-[#EEF5FF] border border-[#BFD9FE] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-1.5 text-xs font-bold text-[#1D4E9E]">
                <span className="shrink-0">已选：</span>
                <span className="inline-flex items-center rounded-lg bg-white border border-[#BFD9FE] px-2 py-0.5 font-extrabold text-[#174EA6] max-w-[200px] truncate">
                  <MathText text={alignedPickRange.text} compact />
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPickRange(null)}
                  className="rounded-lg px-2 py-1 text-xs font-bold text-[#5F7394] hover:bg-white/80 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPickedBlank}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_0_var(--primary-dark)] active:translate-y-0.5 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  设为挖空
                </button>
              </div>
            </div>
          ) : (
            <div className="text-[11px] font-bold text-[#9A8473]">
              点 1 个词可选中，再点另一词可连选完整短语；点黄色高亮词可取消该空
            </div>
          )}
        </div>

        {/* 2. 当前挖空列表 */}
        <div className="space-y-1.5">
          <div className="text-xs font-extrabold text-[#6E5949]">
            当前挖空（{draftBlanks.length} 处）
          </div>
          {draftBlanks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DFCBB9] bg-[var(--bg-cream)] px-3 py-2 text-xs font-bold text-[#A08A78]">
              暂无挖空，请点击上方正文词语或下方快捷考点添加～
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

        {/* 3. 一键点选完整公式 / 考点 / 日期（严格语义完整，绝不截断词语） */}
        {quickCandidates.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-xs font-extrabold text-[#6E5949]">
              <Sparkles className="h-3.5 w-3.5 text-[#F59E3F]" />
              <span>
                {hasMathQuickCandidate
                  ? '一键点选公式 / 考点（点一下设空或取消）'
                  : '一键点选考点 / 日期（点一下设空或取消）'}
              </span>
            </div>
            <div
              data-testid="quick-candidates-list"
              className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1"
            >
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
                    {isSelected ? (
                      <Check className="h-3 w-3 shrink-0" />
                    ) : (
                      <Plus className="h-3 w-3 shrink-0 opacity-60" />
                    )}
                    <MathText text={c.text} compact />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. 指定任意词设空（兜底快捷输入） */}
        <form onSubmit={handleAddByKeyword} noValidate className="space-y-1.5">
          <label className="block text-xs font-extrabold text-[#6E5949]">
            指定任意词设空（也可直接输入正文词或公式原词）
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
