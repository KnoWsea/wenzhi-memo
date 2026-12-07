import React, { useMemo, useState } from 'react';
import { CheckCheck, Highlighter, Play, RotateCcw, Search, StickyNote, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { isAudioFeatureEnabled } from '../engine/updateService';
import {
  formatSnoozeRemaining,
  isPointSnoozed,
  pickSmartPracticeIds,
} from '../engine/queueBuilder';
import { PointNoteBox } from '../components/PointNoteBox';
import { SpeakButton } from '../components/SpeakButton';
import type { KnowledgePoint } from '../types';
import type { PracticeLaunchConfig } from './HomePage';

interface LibraryPageProps {
  onStartPractice: (config: PracticeLaunchConfig) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onStartPractice }) => {
  const {
    bank,
    ebbinghaus,
    practicedIds,
    lastCorrectAt,
    snoozedUntil,
    notes,
    authSession,
    snoozePoint,
    unsnoozePoint,
    savePointNote,
    showToast,
  } = useAppStore();
  const audioEnabled = isAudioFeatureEnabled(authSession?.usernameKey);
  const [query, setQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<string>('全部');
  const [selectedSection, setSelectedSection] = useState<string>('全部');
  const [onlySnoozed, setOnlySnoozed] = useState(false);
  const [onlyNoted, setOnlyNoted] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [highlightBlanks, setHighlightBlanks] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(40);

  const nowTs = Date.now();
  const practicedSet = useMemo(() => new Set(practicedIds), [practicedIds]);

  const snoozedTotalCount = useMemo(
    () => bank.items.filter((item) => isPointSnoozed(snoozedUntil, item.id, nowTs)).length,
    [bank.items, snoozedUntil, nowTs]
  );

  const notedTotalCount = useMemo(
    () => bank.items.filter((item) => Boolean((notes[item.id] || '').trim())).length,
    [bank.items, notes]
  );

  const chapters = useMemo(() => {
    return ['全部', ...Array.from(new Set(bank.items.map((x) => x.chapter)))];
  }, [bank.items]);

  const sections = useMemo(() => {
    const src =
      selectedChapter === '全部'
        ? bank.items
        : bank.items.filter((x) => x.chapter === selectedChapter);
    return ['全部', ...Array.from(new Set(src.map((x) => x.section)))];
  }, [bank.items, selectedChapter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bank.items.filter((item) => {
      if (onlySnoozed && !isPointSnoozed(snoozedUntil, item.id, nowTs)) return false;
      if (onlyNoted && !(notes[item.id] || '').trim()) return false;
      if (selectedChapter !== '全部' && item.chapter !== selectedChapter) return false;
      if (selectedSection !== '全部' && item.section !== selectedSection) return false;
      if (!q) return true;
      return (
        item.content.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.blanks.some((b) => b.text.toLowerCase().includes(q)) ||
        Boolean(item.options?.some((o) => o.text.toLowerCase().includes(q))) ||
        item.examTip.toLowerCase().includes(q) ||
        (notes[item.id] || '').toLowerCase().includes(q)
      );
    });
  }, [bank.items, onlySnoozed, onlyNoted, snoozedUntil, notes, nowTs, selectedChapter, selectedSection, query]);

  const renderHighlightedContent = (item: KnowledgePoint) => {
    if (!highlightBlanks || item.blanks.length === 0) {
      return item.content;
    }
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    const sorted = [...item.blanks].sort((a, b) => a.start - b.start);
    sorted.forEach((b, idx) => {
      if (b.start > cursor) {
        parts.push(<span key={`t-${idx}`}>{item.content.slice(cursor, b.start)}</span>);
      }
      parts.push(
        <mark
          key={`b-${idx}`}
          className="rounded-md bg-[#FFF0C8] px-1 py-0.5 text-[#7A4400] font-bold"
        >
          {item.content.slice(b.start, b.end)}
        </mark>
      );
      cursor = b.end;
    });
    if (cursor < item.content.length) {
      parts.push(<span key="tail">{item.content.slice(cursor)}</span>);
    }
    return parts;
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-3.5">
      {/* 极简搜索 + 筛选条 */}
      <header className="mochi-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A08A78]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleLimit(40);
              }}
              placeholder="搜考点..."
              className="w-full rounded-2xl border border-[#F1E3D5] bg-[#FFF9F2] py-2 pl-9 pr-8 text-sm text-[#433226] placeholder:text-[#B49A86] outline-none focus:border-[#F2667D] focus:bg-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#A08A78] cursor-pointer"
                aria-label="清空"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setHighlightBlanks((v) => !v)}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border cursor-pointer ${
              highlightBlanks
                ? 'border-[#F7DFB8] bg-[#FFF6E8] text-[#C8761A]'
                : 'border-[#F1E3D5] bg-white text-[#A08A78]'
            }`}
            title="高亮考点词"
            aria-label="高亮考点词"
          >
            <Highlighter className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setSelectedChapter('全部');
              setSelectedSection('全部');
              setOnlySnoozed(false);
              setOnlyNoted(false);
              setVisibleLimit(40);
            }}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              !onlySnoozed && !onlyNoted && selectedChapter === '全部'
                ? 'bg-[var(--primary)] text-white'
                : 'bg-[var(--bg-cream)] text-[#836C5B] border border-[var(--border-soft)]'
            }`}
          >
            全部
          </button>
          <button
            type="button"
            onClick={() => {
              setOnlyNoted((v) => !v);
              setOnlySnoozed(false);
              setSelectedChapter('全部');
              setSelectedSection('全部');
              setVisibleLimit(40);
            }}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              onlyNoted
                ? 'bg-[#E5A024] text-white'
                : 'bg-[#FFFBEA] text-[#A36A0B] border border-[#F3DF9E]'
            }`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span>有备注 ({notedTotalCount})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOnlySnoozed((v) => !v);
              setOnlyNoted(false);
              setSelectedChapter('全部');
              setSelectedSection('全部');
              setVisibleLimit(40);
            }}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              onlySnoozed
                ? 'bg-[#259164] text-white'
                : 'bg-[#E9FBF2] text-[#1D7F57] border border-[#BDECD5]'
            }`}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>已记熟 ({snoozedTotalCount})</span>
          </button>
          {chapters
            .filter((ch) => ch !== '全部')
            .map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => {
                  setSelectedChapter(ch);
                  setSelectedSection('全部');
                  setOnlySnoozed(false);
                  setOnlyNoted(false);
                  setVisibleLimit(40);
                }}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  !onlySnoozed && !onlyNoted && selectedChapter === ch
                    ? 'bg-[var(--primary)] text-white'
                    : 'bg-[var(--bg-cream)] text-[#836C5B] border border-[var(--border-soft)]'
                }`}
              >
                {ch.replace(/^第[一二三四五六七八九十百\d]+章\s*/, '')}
              </button>
            ))}
        </div>

        {!onlySnoozed && sections.length > 2 && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {sections.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => {
                  setSelectedSection(sec);
                  setVisibleLimit(40);
                }}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  selectedSection === sec
                    ? 'bg-[#FFF0F3] text-[#D94B63] border border-[#FAD2DB]'
                    : 'bg-white text-[#836C5B] border border-[#EFE4D8]'
                }`}
              >
                {sec}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-bold text-[#A08A78] tabular-nums">{filtered.length} 条</span>
        {filtered.length > 0 && !onlySnoozed && (
          <button
            type="button"
            onClick={() => {
              const picked = pickSmartPracticeIds({
                pool: filtered,
                count: 20,
                practicedSet,
                lastCorrectAt,
                snoozedUntil,
                ebbinghaus,
              });
              if (picked.allSnoozed || picked.ids.length === 0) {
                showToast('当前筛选范围内题目均已标为记熟，可在「已记熟」标签恢复');
                return;
              }
              if (picked.usedCooldownFallback) {
                showToast('当前筛选内未熟题今天已全刷完，按最早答对顺序复盘～');
              }
              onStartPractice({
                title:
                  selectedChapter === '全部'
                    ? '专项练习'
                    : selectedChapter.replace(/^第[一二三四五六七八九十百\d]+章\s*/, ''),
                pointIds: picked.ids,
                scopeChapter: selectedChapter !== '全部' ? selectedChapter : undefined,
              });
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            随机练
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3.5">
        {filtered.slice(0, visibleLimit).map((item) => {
          const eb = ebbinghaus[item.id];
          const snoozeUntilVal = snoozedUntil[item.id] ?? 0;
          const isSnoozed = snoozeUntilVal > nowTs;
          const isChoice = item.kind === 'choice' && (item.options?.length ?? 0) > 0;
          const correctSet = new Set(item.correctAnswers ?? []);
          return (
            <div key={item.id} className="mochi-card p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span className="rounded-lg bg-[#FFF6E8] px-2 py-0.5 text-[10px] font-bold text-[#C8761A] truncate max-w-[160px]">
                    {item.topic}
                  </span>
                  {isChoice && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                        item.multi
                          ? 'bg-[#EEF5FF] text-[#3272D4]'
                          : 'bg-[#F3EEFF] text-[#6E4BD1]'
                      }`}
                    >
                      {item.multi ? '多选' : '单选'}
                    </span>
                  )}
                  {isChoice && highlightBlanks && item.correctAnswers && item.correctAnswers.length > 0 && (
                    <span className="rounded-md bg-[#E9FBF2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D7F57]">
                      答 {item.correctAnswers.join('')}
                    </span>
                  )}
                  {isSnoozed && (
                    <span className="rounded-md bg-[#E9FBF2] border border-[#BDECD5] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D7F57]">
                      已记熟 · {formatSnoozeRemaining(snoozeUntilVal, nowTs)}
                    </span>
                  )}
                  {eb && !eb.mastered && !isSnoozed && (
                    <span className="rounded-md bg-[#FFF0F3] px-1.5 py-0.5 text-[10px] font-bold text-[#E54865]">
                      错题
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {audioEnabled && <SpeakButton point={item} compact />}
                  <button
                    type="button"
                    onClick={() => setEditingNoteId((cur) => (cur === item.id ? null : item.id))}
                    className={`shrink-0 inline-flex items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-extrabold cursor-pointer active:scale-95 ${
                      editingNoteId === item.id
                        ? 'bg-[#E5A024] text-white'
                        : notes[item.id]
                          ? 'bg-[#FFF7D6] text-[#A36A0B] border border-[#F2DA8C]'
                          : 'bg-[#FFF9F2] text-[#836C5B] border border-[#EFE4D8]'
                    }`}
                    title="给这道题写备注"
                  >
                    <StickyNote className="h-3 w-3" />
                    <span>备注</span>
                  </button>
                  {isSnoozed ? (
                    <button
                      type="button"
                      onClick={() => unsnoozePoint(item.id)}
                      className="shrink-0 inline-flex items-center gap-0.5 rounded-xl bg-[#FFF6E8] border border-[#F5E0BE] px-2.5 py-1 text-[11px] font-extrabold text-[#C8761A] cursor-pointer active:scale-95"
                    >
                      <RotateCcw className="h-3 w-3" />
                      恢复
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => snoozePoint(item.id, 15)}
                      title="标记已记熟，15天内不再出现"
                      className="shrink-0 rounded-xl bg-[#E9FBF2] px-2 py-1 text-[11px] font-extrabold text-[#1D7F57] cursor-pointer active:scale-95"
                    >
                      已熟
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onStartPractice({ title: item.topic, pointIds: [item.id] })}
                    className="shrink-0 rounded-xl bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer active:scale-95"
                  >
                    练
                  </button>
                </div>
              </div>

              <p className="text-[14.5px] leading-[1.85] text-[#433226]">
                {isChoice ? item.content : renderHighlightedContent(item)}
              </p>

              {isChoice && item.options && (
                <div className="space-y-1 pt-0.5">
                  {item.options.map((opt) => {
                    const isRight = highlightBlanks && correctSet.has(opt.key);
                    return (
                      <div
                        key={opt.key}
                        className={`rounded-xl px-2.5 py-1.5 text-xs leading-relaxed flex items-start gap-1.5 ${
                          isRight
                            ? 'bg-[#E9FBF2] text-[#1D7F57] font-bold border border-[#BDECD5]'
                            : 'bg-[#FFF9F2] text-[#6E5949]'
                        }`}
                      >
                        <span className="font-extrabold shrink-0">{opt.key}.</span>
                        <span className="break-words">{opt.text}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              <PointNoteBox
                compact
                note={notes[item.id] || ''}
                editing={editingNoteId === item.id}
                onStartEdit={() => setEditingNoteId(item.id)}
                onCloseEdit={() => setEditingNoteId(null)}
                onSave={(val) => savePointNote(item.id, val)}
              />
            </div>
          );
        })}

        {filtered.length > visibleLimit && (
          <button
            type="button"
            onClick={() => setVisibleLimit((n) => n + 40)}
            className="mochi-btn-soft md:col-span-2 w-full py-3 text-xs font-extrabold text-[#836C5B]"
          >
            加载更多 ({filtered.length - visibleLimit})
          </button>
        )}

        {filtered.length === 0 && (
          <div className="mochi-card md:col-span-2 p-8 text-center text-xs text-[#836C5B]">暂无匹配考点</div>
        )}
      </div>
    </div>
  );
};
