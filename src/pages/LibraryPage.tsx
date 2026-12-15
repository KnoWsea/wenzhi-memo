import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  Eye,
  EyeOff,
  GitCompareArrows,
  Highlighter,
  Lightbulb,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { isAudioFeatureEnabled } from '../engine/updateService';
import {
  formatSnoozeRemaining,
  isPointSnoozed,
  pickSmartPracticeIds,
} from '../engine/queueBuilder';
import {
  ConfuseCompareBar,
  ConfusePickerPanel,
  renderHighlightedPointText,
} from '../components/ConfuseGroupBox';
import { BlankEditorModal } from '../components/BlankEditorModal';
import { CustomCardModal } from '../components/CustomCardModal';
import { QaAnswerEditorModal } from '../components/QaAnswerEditorModal';
import { PointNoteBox } from '../components/PointNoteBox';
import { containsMathSyntax, MathText } from '../components/MathText';
import { SpeakButton } from '../components/SpeakButton';
import type { KnowledgePoint } from '../types';
import type { PracticeLaunchConfig } from './HomePage';

interface LibraryPageProps {
  onStartPractice: (config: PracticeLaunchConfig) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onStartPractice }) => {
  const {
    bank,
    pointsById,
    ebbinghaus,
    practicedIds,
    lastCorrectAt,
    snoozedUntil,
    notes,
    confuseGroups,
    customBlanks,
    customQaAnswers,
    customPoints,
    authSession,
    snoozePoint,
    unsnoozePoint,
    savePointNote,
    createConfuseGroup,
    togglePointInConfuseGroup,
    updateConfuseGroup,
    deleteConfuseGroup,
    deleteCustomPoint,
    showToast,
  } = useAppStore();
  const audioEnabled = isAudioFeatureEnabled(authSession?.usernameKey);
  const [query, setQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<string>('全部');
  const [selectedSection, setSelectedSection] = useState<string>('全部');
  const [onlySnoozed, setOnlySnoozed] = useState(false);
  const [onlyNoted, setOnlyNoted] = useState(false);
  const [onlyConfuse, setOnlyConfuse] = useState(false);
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [confusePickerId, setConfusePickerId] = useState<string | null>(null);
  const [editingBlankPoint, setEditingBlankPoint] = useState<KnowledgePoint | null>(null);
  const [editingQaPoint, setEditingQaPoint] = useState<KnowledgePoint | null>(null);
  const [customCardModalOpen, setCustomCardModalOpen] = useState(false);
  const [editingCustomPoint, setEditingCustomPoint] = useState<KnowledgePoint | null>(null);
  const [customCardDefaultGroupId, setCustomCardDefaultGroupId] = useState<string | null>(null);
  const [deletingCustomPoint, setDeletingCustomPoint] = useState<KnowledgePoint | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupTipDraft, setGroupTipDraft] = useState('');
  const [highlightBlanks, setHighlightBlanks] = useState(true);
  const [revealedQaIds, setRevealedQaIds] = useState<Record<string, boolean>>({});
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
      if (onlyCustom && !item.isCustom) return false;
      if (selectedChapter !== '全部' && item.chapter !== selectedChapter) return false;
      if (selectedSection !== '全部' && item.section !== selectedSection) return false;
      if (!q) return true;
      return (
        item.content.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.blanks.some((b) => b.text.toLowerCase().includes(q)) ||
        Boolean(item.options?.some((o) => o.text.toLowerCase().includes(q))) ||
        Boolean(item.answerPoints?.some((a) => a.toLowerCase().includes(q))) ||
        Boolean(item.answerKeywords?.toLowerCase().includes(q)) ||
        item.examTip.toLowerCase().includes(q) ||
        (notes[item.id] || '').toLowerCase().includes(q)
      );
    });
  }, [bank.items, onlySnoozed, onlyNoted, onlyCustom, snoozedUntil, notes, nowTs, selectedChapter, selectedSection, query]);

  const renderHighlightedContent = (item: KnowledgePoint) => {
    if (!highlightBlanks || item.blanks.length === 0) {
      return <MathText text={item.content} />;
    }
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    const sorted = [...item.blanks].sort((a, b) => a.start - b.start);
    sorted.forEach((b, idx) => {
      if (b.start > cursor) {
        parts.push(
          <span key={`t-${idx}`}>
            <MathText text={item.content.slice(cursor, b.start)} />
          </span>
        );
      }
      parts.push(
        <mark
          key={`b-${idx}`}
          className="rounded-md bg-[#FFF0C8] px-1 py-0.5 text-[#7A4400] font-bold"
        >
          <MathText text={item.content.slice(b.start, b.end)} compact />
        </mark>
      );
      cursor = b.end;
    });
    if (cursor < item.content.length) {
      parts.push(
        <span key="tail">
          <MathText text={item.content.slice(cursor)} />
        </span>
      );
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

          <button
            type="button"
            onClick={() => {
              setEditingCustomPoint(null);
              setCustomCardDefaultGroupId(null);
              setCustomCardModalOpen(true);
            }}
            className="mochi-btn-primary h-10 shrink-0 px-3 text-xs font-extrabold inline-flex items-center gap-1"
            title="手动添加新背诵卡片"
          >
            <Plus className="h-4 w-4" strokeWidth={2.6} />
            <span>新建卡片</span>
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
              setOnlyConfuse(false);
              setOnlyCustom(false);
              setVisibleLimit(40);
            }}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              !onlySnoozed && !onlyNoted && !onlyConfuse && !onlyCustom && selectedChapter === '全部'
                ? 'bg-[var(--primary)] text-white'
                : 'bg-[var(--bg-cream)] text-[#836C5B] border border-[var(--border-soft)]'
            }`}
          >
            全部
          </button>
          <button
            type="button"
            onClick={() => {
              setOnlyConfuse((v) => !v);
              setOnlyNoted(false);
              setOnlySnoozed(false);
              setOnlyCustom(false);
              setSelectedChapter('全部');
              setSelectedSection('全部');
              setVisibleLimit(40);
            }}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              onlyConfuse
                ? 'bg-[#7B52E6] text-white'
                : 'bg-[#F6F2FF] text-[#5E38C4] border border-[#D9CCF8]'
            }`}
          >
            <GitCompareArrows className="h-3.5 w-3.5" />
            <span>易混对比 ({confuseGroups.length})</span>
          </button>
          {customPoints.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setOnlyCustom((v) => !v);
                setOnlyNoted(false);
                setOnlySnoozed(false);
                setOnlyConfuse(false);
                setSelectedChapter('全部');
                setSelectedSection('全部');
                setVisibleLimit(40);
              }}
              className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                onlyCustom
                  ? 'bg-[#4F92F5] text-white'
                  : 'bg-[#EEF5FF] text-[#3272D4] border border-[#C7DFFC]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>自建 ({customPoints.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOnlyNoted((v) => !v);
              setOnlySnoozed(false);
              setOnlyConfuse(false);
              setOnlyCustom(false);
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
              setOnlyConfuse(false);
              setOnlyCustom(false);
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
                  setOnlyConfuse(false);
                  setOnlyCustom(false);
                  setVisibleLimit(40);
                }}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  !onlySnoozed && !onlyNoted && !onlyConfuse && !onlyCustom && selectedChapter === ch
                    ? 'bg-[var(--primary)] text-white'
                    : 'bg-[var(--bg-cream)] text-[#836C5B] border border-[var(--border-soft)]'
                }`}
              >
                {ch.replace(/^第[一二三四五六七八九十百\d]+章\s*/, '')}
              </button>
            ))}
        </div>

        {!onlySnoozed && !onlyConfuse && !onlyCustom && !onlyNoted && sections.length > 2 && (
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

      {onlyConfuse ? (
        <section className="space-y-3.5">
          {/* 快速新建易混组 */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createConfuseGroup(newGroupName);
              setNewGroupName('');
            }}
            className="mochi-card p-3.5 flex gap-2"
          >
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="新建易混对比组，如 重要会议 / 年限数字（留空自动命名）"
              maxLength={24}
              className="flex-1 min-w-0 rounded-xl border border-[#D9CCF8] bg-[#F8F5FF] px-3 py-2 text-xs font-semibold text-[#433226] placeholder:text-[#A998CC] outline-none focus:border-[#7B52E6]"
            />
            <button
              type="submit"
              className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#7B52E6] px-3.5 py-2 text-xs font-extrabold text-white shadow-[0_2px_0_#5D37C2] active:translate-y-0.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              新建组
            </button>
          </form>

          {confuseGroups.length === 0 ? (
            <div className="mochi-card p-8 text-center space-y-2">
              <GitCompareArrows className="mx-auto h-8 w-8 text-[#9F82EA]" />
              <div className="text-sm font-extrabold text-[#433226]">还没有易混对比组</div>
              <p className="text-xs font-semibold text-[#836C5B] leading-relaxed">
                在练习、错题复习或题库里遇到容易记混的几道题，点卡片右上角「易混」归到同一组，这里就会并排对照展示并高亮关键词～
              </p>
            </div>
          ) : (
            confuseGroups
              .filter((g) => {
                const q = query.trim().toLowerCase();
                if (!q) return true;
                return (
                  g.name.toLowerCase().includes(q) ||
                  (g.tip || '').toLowerCase().includes(q) ||
                  g.pointIds.some((id) => {
                    const p = pointsById.get(id);
                    return p ? p.content.toLowerCase().includes(q) || p.topic.toLowerCase().includes(q) : false;
                  })
                );
              })
              .map((group) => {
                const groupPts = group.pointIds
                  .map((id) => pointsById.get(id))
                  .filter((p): p is KnowledgePoint => Boolean(p));
                const isEditingGroup = editingGroupId === group.id;

                return (
                  <div key={group.id} className="mochi-card p-4 space-y-3 border-[#DFD4FA]">
                    {isEditingGroup ? (
                      <div className="space-y-2 rounded-2xl bg-[#F8F5FF] border border-[#D9CCF8] p-3">
                        <input
                          type="text"
                          value={groupNameDraft}
                          onChange={(e) => setGroupNameDraft(e.target.value)}
                          placeholder="易混组名称"
                          maxLength={24}
                          className="w-full rounded-xl border border-[#D9CCF8] bg-white px-3 py-1.5 text-xs font-bold text-[#433226] outline-none focus:border-[#7B52E6]"
                        />
                        <input
                          type="text"
                          value={groupTipDraft}
                          onChange={(e) => setGroupTipDraft(e.target.value)}
                          placeholder="辨析口诀 / 区分要点（可选）"
                          className="w-full rounded-xl border border-[#D9CCF8] bg-white px-3 py-1.5 text-xs font-medium text-[#433226] outline-none focus:border-[#7B52E6]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingGroupId(null)}
                            className="rounded-xl border border-[#E5DAF9] bg-white px-3 py-1 text-xs font-bold text-[#7E6AA8] cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateConfuseGroup(group.id, {
                                name: groupNameDraft,
                                tip: groupTipDraft,
                              });
                              setEditingGroupId(null);
                            }}
                            className="rounded-xl bg-[#7B52E6] px-3 py-1 text-xs font-extrabold text-white cursor-pointer"
                          >
                            保存
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#F3EEFF] text-[#7B52E6]">
                            <GitCompareArrows className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <h2 className="text-sm font-extrabold text-[#433226] truncate">
                              {group.name}
                            </h2>
                            <div className="text-[11px] font-bold text-[#8A75B8] tabular-nums">
                              共 {groupPts.length} 道易混题
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomPoint(null);
                              setCustomCardDefaultGroupId(group.id);
                              setCustomCardModalOpen(true);
                            }}
                            className="inline-flex items-center gap-0.5 rounded-xl bg-[#F3EEFF] border border-[#D9CCF8] px-2.5 py-1.5 text-xs font-extrabold text-[#5E38C4] cursor-pointer active:scale-95"
                            title="新建卡片并直接加入本文件夹"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            添新卡
                          </button>
                          {groupPts.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartPractice({
                                  title: `易混专练 · ${group.name}`,
                                  pointIds: groupPts.map((p) => p.id),
                                  disableDueInterleave: true,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-xl bg-[#7B52E6] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
                            >
                              <Play className="h-3 w-3 fill-current" />
                              专练本组
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroupId(group.id);
                              setGroupNameDraft(group.name);
                              setGroupTipDraft(group.tip || '');
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F8F5FF] text-[#7B52E6] cursor-pointer"
                            aria-label="编辑组名与口诀"
                            title="编辑组名与口诀"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteConfuseGroup(group.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-xl text-[#B49A86] hover:text-[#E54865] cursor-pointer"
                            aria-label="删除本组"
                            title="删除本组"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {group.tip && !isEditingGroup && (
                      <div className="rounded-xl bg-[#FFFBEA] border border-[#F3DF9E] px-3 py-2 flex items-start gap-1.5 text-xs font-semibold text-[#6B4E1B] leading-relaxed">
                        <Lightbulb className="h-3.5 w-3.5 text-[#D89614] shrink-0 mt-0.5" />
                        <span>辨析口诀：{group.tip}</span>
                      </div>
                    )}

                    {groupPts.length === 0 ? (
                      <p className="text-xs font-semibold text-[#9A8472] py-1">
                        暂无题目，去刷题或题库点「易混」把容易记混的题加进这一组吧～
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {groupPts.map((pt, idx) => {
                          const isChoice = pt.kind === 'choice' && (pt.options?.length ?? 0) > 0;
                          const isQa = pt.kind === 'qa';
                          const rightOpts = isChoice
                            ? (pt.options ?? []).filter((o) => (pt.correctAnswers ?? []).includes(o.key))
                            : [];
                          return (
                            <div
                              key={pt.id}
                              className="rounded-2xl border border-[#EAE1FC] bg-[#FCFAFF] p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EFE8FF] text-[10px] font-black text-[#5E38C4] tabular-nums">
                                    {idx + 1}
                                  </span>
                                  <span className="text-[11px] font-bold text-[#C8761A] bg-[#FFF6E8] rounded-md px-1.5 py-0.5 truncate">
                                    {pt.topic}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {!isChoice && !isQa && (
                                    <button
                                      type="button"
                                      onClick={() => setEditingBlankPoint(pt)}
                                      className="rounded-lg bg-[#FFF6E0] border border-[#EED394] px-1.5 py-0.5 text-[10px] font-extrabold text-[#8F5300] cursor-pointer"
                                    >
                                      改空
                                    </button>
                                  )}
                                  {isQa && (
                                    <button
                                      type="button"
                                      onClick={() => setEditingQaPoint(pt)}
                                      className="rounded-lg bg-[#F3EEFF] border border-[#D4C3FA] px-1.5 py-0.5 text-[10px] font-extrabold text-[#5E38C4] cursor-pointer"
                                    >
                                      改答案
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onStartPractice({
                                        title: pt.topic,
                                        pointIds: [pt.id],
                                        disableDueInterleave: true,
                                      })
                                    }
                                    className="rounded-lg bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--primary-dark)] cursor-pointer"
                                  >
                                    练
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => togglePointInConfuseGroup(group.id, pt.id)}
                                    className="rounded-lg px-1.5 py-0.5 text-[10px] font-bold text-[#A08A78] hover:text-[#E54865] cursor-pointer"
                                  >
                                    移出
                                  </button>
                                </div>
                              </div>

                              <p className="text-xs md:text-[13.5px] leading-[1.8] text-[#433226] font-medium break-words">
                                {renderHighlightedPointText(pt)}
                              </p>

                              {isChoice && rightOpts.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {rightOpts.map((o) => (
                                    <span
                                      key={o.key}
                                      className="rounded-lg bg-[#E9FBF2] border border-[#BDECD5] px-2 py-0.5 text-[11px] font-bold text-[#1D7F57]"
                                    >
                                      答 {o.key}. <MathText text={o.text} compact />
                                    </span>
                                  ))}
                                </div>
                              )}
                              {isQa && pt.answerKeywords && (
                                <div className="rounded-lg bg-[#F3EEFF] px-2 py-1 text-[11px] font-bold text-[#5E38C4]">
                                  要点：{pt.answerKeywords}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
          )}
        </section>
      ) : (
      <>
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
                disableDueInterleave: true,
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
          const isQa = item.kind === 'qa';
          const qaOpen = Boolean(revealedQaIds[item.id]);
          const correctSet = new Set(item.correctAnswers ?? []);
          return (
            <div key={item.id} className="mochi-card p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span className="rounded-lg bg-[#FFF6E8] px-2 py-0.5 text-[10px] font-bold text-[#C8761A] truncate max-w-[160px]">
                    {item.topic}
                  </span>
                  {item.isCustom && (
                    <span className="rounded-md bg-[#EEF5FF] border border-[#C7DFFC] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                      自建
                    </span>
                  )}
                  {isQa && (
                    <span className="rounded-md bg-[#F3EEFF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#6E4BD1]">
                      问答
                    </span>
                  )}
                  {isQa && item.importance === 'high' && (
                    <span className="rounded-md bg-[#FFF4D6] px-1.5 py-0.5 text-[10px] font-extrabold text-[#A36500]">
                      ⭐ 必背
                    </span>
                  )}
                  {isQa && item.importance === 'medium' && (
                    <span className="rounded-md bg-[#FFFBEA] px-1.5 py-0.5 text-[10px] font-extrabold text-[#8A6D14]">
                      🟡 掌握
                    </span>
                  )}
                  {isQa && item.importance === 'low' && (
                    <span className="rounded-md bg-[#F5F2EE] px-1.5 py-0.5 text-[10px] font-extrabold text-[#836C5B]">
                      ⚪ 了解
                    </span>
                  )}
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

                <div className="flex items-center gap-1.5 flex-wrap">
                  {audioEnabled && <SpeakButton point={item} compact />}
                  {!isChoice && !isQa && (
                    <button
                      type="button"
                      onClick={() => setEditingBlankPoint(item)}
                      className={`shrink-0 inline-flex items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-extrabold cursor-pointer active:scale-95 ${
                        customBlanks[item.id]?.length
                          ? 'bg-[#FFF4D1] text-[#8F5300] border border-[#EBC66E]'
                          : 'bg-[#FFF9F2] text-[#836C5B] border border-[#EFE4D8]'
                      }`}
                      title="手动调整本题挖空位置"
                    >
                      <Scissors className="h-3 w-3" />
                      <span>改空</span>
                    </button>
                  )}
                  {isQa && (
                    <button
                      type="button"
                      onClick={() => setEditingQaPoint(item)}
                      className={`shrink-0 inline-flex items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-extrabold cursor-pointer active:scale-95 ${
                        customQaAnswers[item.id]?.length
                          ? 'bg-[#FFF4D1] text-[#8F5300] border border-[#EBC66E]'
                          : 'bg-[#F3EEFF] text-[#5E38C4] border border-[#D4C3FA]'
                      }`}
                      title="编辑本题参考答案"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>改答案</span>
                    </button>
                  )}
                  {item.isCustom && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCustomPoint(item);
                          setCustomCardDefaultGroupId(null);
                          setCustomCardModalOpen(true);
                        }}
                        className="shrink-0 inline-flex items-center gap-0.5 rounded-xl bg-[#EEF5FF] border border-[#C7DFFC] px-2 py-1 text-[11px] font-extrabold text-[#3272D4] cursor-pointer active:scale-95"
                        title="编辑这张自建卡片"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>改卡</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingCustomPoint(item)}
                        className="shrink-0 rounded-xl p-1 text-[#B49A86] hover:bg-[#FFF0F3] hover:text-[#D94B63] cursor-pointer"
                        title="删除自建卡片"
                        aria-label="删除自建卡片"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfusePickerId((cur) => (cur === item.id ? null : item.id))}
                    className={`shrink-0 inline-flex items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-extrabold cursor-pointer active:scale-95 ${
                      confusePickerId === item.id
                        ? 'bg-[#7B52E6] text-white'
                        : confuseGroups.some((g) => g.pointIds.includes(item.id))
                          ? 'bg-[#F3EEFF] text-[#5E38C4] border border-[#D4C3FA]'
                          : 'bg-[#FFF9F2] text-[#836C5B] border border-[#EFE4D8]'
                    }`}
                    title="加入易混对比组"
                  >
                    <GitCompareArrows className="h-3 w-3" />
                    <span>易混</span>
                  </button>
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
                    onClick={() =>
                      onStartPractice({
                        title: item.topic,
                        pointIds: [item.id],
                        disableDueInterleave: true,
                      })
                    }
                    className="shrink-0 rounded-xl bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer active:scale-95"
                  >
                    练
                  </button>
                </div>
              </div>

              {confusePickerId === item.id && (
                <ConfusePickerPanel
                  pointId={item.id}
                  onClose={() => setConfusePickerId(null)}
                />
              )}

              <div className={`text-[14.5px] leading-[1.95] text-[#433226] break-words ${isQa ? 'font-bold' : ''}`}>
                {isChoice || isQa ? <MathText text={item.content} /> : renderHighlightedContent(item)}
              </div>

              {isQa && (
                <div className="space-y-2 pt-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedQaIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-all cursor-pointer active:scale-95 ${
                        qaOpen
                          ? 'bg-[#F3EEFF] text-[#5E38C4] border border-[#D4C3FA]'
                          : 'bg-[#7B52E6] text-white shadow-[0_2px_0_#5B35BF]'
                      }`}
                    >
                      {qaOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {qaOpen ? '收起参考答案' : '点击展示答案'}
                    </button>
                    {qaOpen && (
                      <button
                        type="button"
                        onClick={() => setEditingQaPoint(item)}
                        className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#D4C3FA] px-2.5 py-1.5 text-xs font-extrabold text-[#5E38C4] hover:border-[#7B52E6] cursor-pointer active:scale-95"
                      >
                        <Pencil className="h-3 w-3" />
                        编辑答案
                      </button>
                    )}
                  </div>

                  {qaOpen && (
                    <div className="rounded-2xl border border-[#E5DAF9] bg-[#FCFAFF] p-3 space-y-2">
                      <ol className="space-y-1.5">
                        {(item.answerPoints ?? []).map((line, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-xs md:text-[13px] leading-[1.75] text-[#433226] font-medium"
                          >
                            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EFE8FF] text-[10px] font-black text-[#5E38C4] tabular-nums">
                              {idx + 1}
                            </span>
                            <span className="min-w-0 flex-1 break-words">
                              <MathText text={line} />
                            </span>
                          </li>
                        ))}
                      </ol>
                      {item.answerKeywords && (
                        <div className="rounded-xl bg-[#FFFBF2] border border-[#F5E4C3] px-2.5 py-1.5 text-[11px] font-bold text-[#7A5618]">
                          要点：{item.answerKeywords}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {containsMathSyntax(item.content) && item.examTip && (
                <div className="rounded-xl bg-[#FFFBF2] border border-[#F5E4C3] px-3 py-2 text-xs text-[#6B5030] leading-relaxed flex items-start gap-1.5">
                  <Lightbulb className="h-3.5 w-3.5 text-[#D89614] shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">
                    <MathText text={item.examTip} />
                  </span>
                </div>
              )}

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
                        <span className="break-words">
                          <MathText text={opt.text} compact />
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <PointNoteBox
                compact
                pointKey={item.id}
                note={notes[item.id] || ''}
                editing={editingNoteId === item.id}
                onStartEdit={() => setEditingNoteId(item.id)}
                onCloseEdit={() => setEditingNoteId(null)}
                onSave={(val) => savePointNote(item.id, val)}
              />

              <ConfuseCompareBar
                compact
                pointId={item.id}
                onStartPractice={onStartPractice}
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
      </>
      )}

      {/* 手动调整挖空弹窗 */}
      <BlankEditorModal
        point={editingBlankPoint}
        onClose={() => setEditingBlankPoint(null)}
      />

      {/* 编辑问答题参考答案弹窗 */}
      <QaAnswerEditorModal
        point={editingQaPoint}
        onClose={() => setEditingQaPoint(null)}
        onSaved={() => {
          if (editingQaPoint) {
            setRevealedQaIds((prev) => ({ ...prev, [editingQaPoint.id]: true }));
          }
        }}
      />

      {/* 手动新建 / 编辑自建卡片弹窗 */}
      <CustomCardModal
        open={customCardModalOpen}
        editingPoint={editingCustomPoint}
        defaultChapter={selectedChapter}
        defaultGroupId={customCardDefaultGroupId}
        onClose={() => {
          setCustomCardModalOpen(false);
          setEditingCustomPoint(null);
          setCustomCardDefaultGroupId(null);
        }}
      />

      {/* 删除自建卡片确认弹窗 */}
      {deletingCustomPoint && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#433226]/40 backdrop-blur-[2px] p-4"
          onClick={() => setDeletingCustomPoint(null)}
        >
          <div
            className="w-full max-w-sm rounded-[26px] bg-[#FFFDF9] border-2 border-[var(--border-soft)] shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-[#433226]">删除自建卡片</h3>
              <p className="text-xs font-semibold text-[#836C5B] leading-relaxed">
                确定要删除自建卡片「{deletingCustomPoint.topic}」吗？删除后会同步从文件夹和云端移除。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDeletingCustomPoint(null)}
                className="mochi-btn-soft flex-1 py-2.5 text-xs font-extrabold"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteCustomPoint(deletingCustomPoint.id);
                  setDeletingCustomPoint(null);
                }}
                className="flex-1 rounded-2xl bg-[#E54865] py-2.5 text-xs font-extrabold text-white shadow-[0_3px_0_#BD314B] cursor-pointer"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
