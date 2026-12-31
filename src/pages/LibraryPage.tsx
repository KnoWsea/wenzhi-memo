import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  BookOpen,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FolderOpen,
  GitCompareArrows,
  Highlighter,
  Layers,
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

type SpecialFilter = 'none' | 'confuse' | 'custom' | 'noted' | 'snoozed';

interface LibraryNavCache {
  chapter: string | null;
  section: string | null;
  topic: string | null;
  specialFilter: SpecialFilter;
  query: string;
}

// 记住用户在资料库中的当前目录层级，避免点击「练」退出练习页后丢失所在分类
const navCache: LibraryNavCache = {
  chapter: null,
  section: null,
  topic: null,
  specialFilter: 'none',
  query: '',
};

const CHAPTER_ACCENTS = [
  { bg: '#FFF0F3', border: '#FAD2DB', text: '#D94B63' },
  { bg: '#FFF6E8', border: '#F6DFB8', text: '#C8761A' },
  { bg: '#E9FBF2', border: '#BDECD5', text: '#1D7F57' },
  { bg: '#EEF5FF', border: '#C7DFFC', text: '#3272D4' },
  { bg: '#F6F2FF', border: '#D9CCF8', text: '#6741D9' },
  { bg: '#FFF2EC', border: '#F8D4C2', text: '#C85524' },
  { bg: '#EDFAF9', border: '#BCE8E4', text: '#0F766E' },
];

function splitChapterLabel(chapter: string): { prefix: string; name: string } {
  const m = chapter.match(/^(第[一二三四五六七八九十百\d]+章)\s*(.+)$/);
  if (m) return { prefix: m[1], name: m[2].trim() };
  return { prefix: '', name: chapter };
}

/**
 * 判断某个二级分类（section）下是否还存在有意义的三级分类（topic）：
 * - 只有当包含 >=2 个不同 topic 且至少有一个 topic 含 >=2 张卡片时，才作为三级目录展示；
 * - 若所有 topic 与卡片 1 对 1（如数学1、网络维护面试问答），或仅含 1 个同名 topic（如国情国力），
 *   则该二级分类本身即是最末一层，点选后直接展示卡片。
 */
function hasMeaningfulTopics(items: KnowledgePoint[]): boolean {
  if (items.length <= 1) return false;
  const counts = new Map<string, number>();
  for (const it of items) {
    const t = (it.topic || '').trim();
    if (!t) continue;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  if (counts.size < 2) return false;
  let maxCount = 0;
  counts.forEach((v) => {
    if (v > maxCount) maxCount = v;
  });
  return maxCount >= 2;
}

function isTrivialSingleSection(chapter: string, sections: Array<{ section: string; items: KnowledgePoint[] }>): boolean {
  if (sections.length !== 1) return false;
  const only = sections[0];
  if (hasMeaningfulTopics(only.items)) return false;
  const sec = only.section.trim();
  return !sec || sec === chapter || sec === '自定义' || sec === '我的自建' || sec === '自建卡片';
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
  const [query, setQuery] = useState(navCache.query);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(navCache.chapter);
  const [selectedSection, setSelectedSection] = useState<string | null>(navCache.section);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(navCache.topic);
  const [specialFilter, setSpecialFilter] = useState<SpecialFilter>(navCache.specialFilter);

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

  // 同步缓存目录层级
  useEffect(() => {
    navCache.chapter = selectedChapter;
    navCache.section = selectedSection;
    navCache.topic = selectedTopic;
    navCache.specialFilter = specialFilter;
    navCache.query = query;
  }, [query, selectedChapter, selectedSection, selectedTopic, specialFilter]);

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

  // 构建一级（章）-> 二级（节）-> 三级（专题，按需）完整目录树（保持原题库顺序）
  const chapterTree = useMemo(() => {
    const chMap = new Map<string, KnowledgePoint[]>();
    for (const item of bank.items) {
      const ch = item.chapter || '未分类';
      const arr = chMap.get(ch);
      if (arr) arr.push(item);
      else chMap.set(ch, [item]);
    }

    return Array.from(chMap.entries()).map(([chapter, items]) => {
      const secMap = new Map<string, KnowledgePoint[]>();
      for (const it of items) {
        const sec = it.section || chapter;
        const arr = secMap.get(sec);
        if (arr) arr.push(it);
        else secMap.set(sec, [it]);
      }

      const sections = Array.from(secMap.entries()).map(([section, secItems]) => {
        const hasL3 = hasMeaningfulTopics(secItems);
        const topics = hasL3
          ? (() => {
              const tMap = new Map<string, KnowledgePoint[]>();
              for (const it of secItems) {
                const t = it.topic || section;
                const arr = tMap.get(t);
                if (arr) arr.push(it);
                else tMap.set(t, [it]);
              }
              return Array.from(tMap.entries()).map(([topic, topicItems]) => ({
                topic,
                items: topicItems,
                practicedCount: topicItems.filter((p) => practicedSet.has(p.id)).length,
              }));
            })()
          : [];

        return {
          section,
          items: secItems,
          hasSubTopics: hasL3,
          topics,
          practicedCount: secItems.filter((p) => practicedSet.has(p.id)).length,
        };
      });

      const directLeaf = isTrivialSingleSection(chapter, sections);
      return {
        chapter,
        ...splitChapterLabel(chapter),
        items,
        sections,
        directLeaf,
        practicedCount: items.filter((p) => practicedSet.has(p.id)).length,
      };
    });
  }, [bank.items, practicedSet]);

  const activeChapterNode = useMemo(
    () => (selectedChapter ? chapterTree.find((c) => c.chapter === selectedChapter) || null : null),
    [chapterTree, selectedChapter]
  );

  const activeSectionNode = useMemo(
    () =>
      activeChapterNode && selectedSection
        ? activeChapterNode.sections.find((s) => s.section === selectedSection) || null
        : null,
    [activeChapterNode, selectedSection]
  );

  const activeTopicNode = useMemo(
    () =>
      activeSectionNode && activeSectionNode.hasSubTopics && selectedTopic
        ? activeSectionNode.topics.find((t) => t.topic === selectedTopic) || null
        : null,
    [activeSectionNode, selectedTopic]
  );

  // 若某个自定义分类删除后原选中层级已不存在，自动平滑退回上一层
  useEffect(() => {
    if (selectedChapter && !activeChapterNode) {
      setSelectedChapter(null);
      setSelectedSection(null);
      setSelectedTopic(null);
    } else if (selectedSection && !activeSectionNode) {
      setSelectedSection(null);
      setSelectedTopic(null);
    } else if (selectedTopic && activeSectionNode?.hasSubTopics && !activeTopicNode) {
      setSelectedTopic(null);
    }
  }, [activeChapterNode, activeSectionNode, activeTopicNode, selectedChapter, selectedSection, selectedTopic]);

  const scrollTopSmooth = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetToAllRoot = useCallback(() => {
    setSpecialFilter('none');
    setSelectedChapter(null);
    setSelectedSection(null);
    setSelectedTopic(null);
    setVisibleLimit(40);
    scrollTopSmooth();
  }, []);

  const enterChapter = useCallback((chapter: string) => {
    setSpecialFilter('none');
    setSelectedChapter(chapter);
    setSelectedSection(null);
    setSelectedTopic(null);
    setVisibleLimit(40);
    scrollTopSmooth();
  }, []);

  const enterSection = useCallback((section: string) => {
    setSelectedSection(section);
    setSelectedTopic(null);
    setVisibleLimit(40);
    scrollTopSmooth();
  }, []);

  const enterTopic = useCallback((topic: string) => {
    setSelectedTopic(topic);
    setVisibleLimit(40);
    scrollTopSmooth();
  }, []);

  const stepUpOneLevel = useCallback((): boolean => {
    if (selectedTopic) {
      setSelectedTopic(null);
      setVisibleLimit(40);
      scrollTopSmooth();
      return true;
    }
    if (selectedSection) {
      setSelectedSection(null);
      setVisibleLimit(40);
      scrollTopSmooth();
      return true;
    }
    if (selectedChapter) {
      setSelectedChapter(null);
      setVisibleLimit(40);
      scrollTopSmooth();
      return true;
    }
    return false;
  }, [selectedChapter, selectedSection, selectedTopic]);

  // 安卓物理/手势返回键支持：已进入子分类时先逐级返回上一层目录
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (specialFilter !== 'none' || query.trim()) return;
    if (!selectedChapter && !selectedSection && !selectedTopic) return;
    let disposed = false;
    let removeFn: (() => Promise<void>) | null = null;
    void CapApp.addListener('backButton', () => {
      stepUpOneLevel();
    }).then((h) => {
      if (disposed) {
        void h.remove();
      } else {
        removeFn = () => h.remove();
      }
    });
    return () => {
      disposed = true;
      if (removeFn) void removeFn();
    };
  }, [query, selectedChapter, selectedSection, selectedTopic, specialFilter, stepUpOneLevel]);

  const trimmedQuery = query.trim();

  // 当前所处展示模式：
  // - confuse: 易混对比组
  // - cards: 特殊筛选（自建/有备注/已记熟）、搜索结果、或已选中最末一层分类
  // - level1: 「全部」默认展示第一层分类
  // - level2: 选中第一层分类，展示第二层分类
  // - level3: 选中含三级专题的第二层分类，展示第三层分类
  const viewMode: 'confuse' | 'level1' | 'level2' | 'level3' | 'cards' = useMemo(() => {
    if (specialFilter === 'confuse') return 'confuse';
    if (specialFilter !== 'none' || trimmedQuery) return 'cards';
    if (!activeChapterNode) return 'level1';
    if (activeChapterNode.directLeaf) return 'cards';
    if (!activeSectionNode) return 'level2';
    if (activeSectionNode.hasSubTopics && !activeTopicNode) return 'level3';
    return 'cards';
  }, [activeChapterNode, activeSectionNode, activeTopicNode, specialFilter, trimmedQuery]);

  // 处于卡片模式时展示的具体卡片列表
  const cardItems = useMemo<KnowledgePoint[]>(() => {
    if (viewMode !== 'cards') return [];
    const q = trimmedQuery.toLowerCase();

    if (specialFilter !== 'none' || q) {
      return bank.items.filter((item) => {
        if (specialFilter === 'snoozed' && !isPointSnoozed(snoozedUntil, item.id, nowTs)) return false;
        if (specialFilter === 'noted' && !(notes[item.id] || '').trim()) return false;
        if (specialFilter === 'custom' && !item.isCustom) return false;
        if (!q) return true;
        return (
          item.content.toLowerCase().includes(q) ||
          item.topic.toLowerCase().includes(q) ||
          item.section.toLowerCase().includes(q) ||
          item.chapter.toLowerCase().includes(q) ||
          item.blanks.some((b) => b.text.toLowerCase().includes(q)) ||
          Boolean(item.options?.some((o) => o.text.toLowerCase().includes(q))) ||
          Boolean(item.answerPoints?.some((a) => a.toLowerCase().includes(q))) ||
          Boolean(item.answerKeywords?.toLowerCase().includes(q)) ||
          item.examTip.toLowerCase().includes(q) ||
          (notes[item.id] || '').toLowerCase().includes(q)
        );
      });
    }

    if (activeTopicNode) return activeTopicNode.items;
    if (activeSectionNode) return activeSectionNode.items;
    if (activeChapterNode) return activeChapterNode.items;
    return [];
  }, [
    activeChapterNode,
    activeSectionNode,
    activeTopicNode,
    bank.items,
    notes,
    nowTs,
    snoozedUntil,
    specialFilter,
    trimmedQuery,
    viewMode,
  ]);

  const launchSmartPractice = useCallback(
    (pool: KnowledgePoint[], title: string, scopeChapter?: string) => {
      const picked = pickSmartPracticeIds({
        pool,
        count: 20,
        practicedSet,
        lastCorrectAt,
        snoozedUntil,
        ebbinghaus,
      });
      if (picked.allSnoozed || picked.ids.length === 0) {
        showToast('当前范围内题目均已标为记熟，可在「已记熟」标签恢复');
        return;
      }
      if (picked.usedCooldownFallback) {
        showToast('当前范围内未熟题今天已全刷完，按最早答对顺序复盘～');
      }
      onStartPractice({
        title,
        pointIds: picked.ids,
        disableDueInterleave: true,
        scopeChapter,
      });
    },
    [ebbinghaus, lastCorrectAt, onStartPractice, practicedSet, showToast, snoozedUntil]
  );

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

  // 当前在面包屑中展示的练习池与标题
  const currentScopePool = activeTopicNode?.items || activeSectionNode?.items || activeChapterNode?.items || [];
  const currentScopeTitle =
    activeTopicNode?.topic || activeSectionNode?.section || activeChapterNode?.name || '专项练习';

  const toggleSpecial = (target: SpecialFilter) => {
    setSpecialFilter((cur) => (cur === target ? 'none' : target));
    setVisibleLimit(40);
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-3.5">
      {/* 极简搜索 + 顶部分类入口条 */}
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
              placeholder="搜全库考点..."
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

        {/* 模式切换条：全部（逐级分类浏览） + 易混对比 + 自建 + 有备注 + 已记熟 */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={resetToAllRoot}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              specialFilter === 'none'
                ? 'bg-[var(--primary)] text-white'
                : 'bg-[var(--bg-cream)] text-[#836C5B] border border-[var(--border-soft)]'
            }`}
          >
            全部
          </button>
          <button
            type="button"
            onClick={() => toggleSpecial('confuse')}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              specialFilter === 'confuse'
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
              onClick={() => toggleSpecial('custom')}
              className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                specialFilter === 'custom'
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
            onClick={() => toggleSpecial('noted')}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              specialFilter === 'noted'
                ? 'bg-[#E5A024] text-white'
                : 'bg-[#FFFBEA] text-[#A36A0B] border border-[#F3DF9E]'
            }`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span>有备注 ({notedTotalCount})</span>
          </button>
          <button
            type="button"
            onClick={() => toggleSpecial('snoozed')}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              specialFilter === 'snoozed'
                ? 'bg-[#259164] text-white'
                : 'bg-[#E9FBF2] text-[#1D7F57] border border-[#BDECD5]'
            }`}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>已记熟 ({snoozedTotalCount})</span>
          </button>
        </div>
      </header>

      {/* ==================== 视图 A：易混对比组 ==================== */}
      {viewMode === 'confuse' ? (
        <section className="space-y-3.5">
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
                const q = trimmedQuery.toLowerCase();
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
      ) : viewMode === 'level1' ? (
        /* ==================== 视图 B：全部 -> 展示第一层分类 ==================== */
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-extrabold text-[#6E5949] flex items-center gap-1.5">
              <FolderOpen className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>一级分类（共 {chapterTree.length} 个 · {bank.items.length} 张卡片）</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3">
            {chapterTree.map((ch, idx) => {
              const accent = CHAPTER_ACCENTS[idx % CHAPTER_ACCENTS.length];
              const pct = ch.items.length > 0 ? Math.round((ch.practicedCount / ch.items.length) * 100) : 0;
              return (
                <div
                  key={ch.chapter}
                  role="button"
                  tabIndex={0}
                  onClick={() => enterChapter(ch.chapter)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      enterChapter(ch.chapter);
                    }
                  }}
                  className="mochi-card p-4 flex items-center gap-3.5 text-left cursor-pointer hover:border-[#E7CBB4] active:scale-[0.99] transition-all"
                >
                  <div
                    className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl border font-extrabold"
                    style={{
                      backgroundColor: accent.bg,
                      borderColor: accent.border,
                      color: accent.text,
                    }}
                  >
                    <span className="text-[10px] leading-none opacity-85">
                      {ch.prefix ? ch.prefix.replace('章', '') : '专题'}
                    </span>
                    <span className="text-sm leading-tight mt-0.5 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-sm md:text-[15px] font-extrabold text-[#433226] truncate">
                      {ch.name}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-bold text-[#8A7362] tabular-nums flex-wrap">
                      {!ch.directLeaf && (
                        <span>{ch.sections.length} 个二级分类</span>
                      )}
                      {!ch.directLeaf && <span className="opacity-40">·</span>}
                      <span>{ch.items.length} 张卡片</span>
                      <span className="opacity-40">·</span>
                      <span className="text-[#1D7F57]">已刷 {ch.practicedCount}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F5EAE0] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: accent.text }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        launchSmartPractice(ch.items, ch.name, ch.chapter);
                      }}
                      className="rounded-xl bg-[var(--primary-soft)] px-2.5 py-1.5 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer active:scale-95"
                      title={`随机练习 ${ch.name}`}
                    >
                      练
                    </button>
                    <ChevronRight className="h-4 w-4 text-[#B49A86]" />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : viewMode === 'level2' && activeChapterNode ? (
        /* ==================== 视图 C：选中第一层 -> 展示第二层分类 ==================== */
        <section className="space-y-3">
          {/* 面包屑导航栏 */}
          <div className="mochi-card p-3 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={stepUpOneLevel}
                className="shrink-0 inline-flex items-center gap-0.5 rounded-xl bg-[#FFF6EE] border border-[#EFE0CF] px-2.5 py-1.5 text-xs font-extrabold text-[#6E5949] cursor-pointer active:scale-95"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>返回</span>
              </button>
              <button
                type="button"
                onClick={resetToAllRoot}
                className="shrink-0 text-xs font-bold text-[#9A8472] hover:text-[#433226] cursor-pointer px-1"
              >
                全部
              </button>
              <ChevronRight className="h-3.5 w-3.5 text-[#C6B19F] shrink-0" />
              <span className="text-xs font-extrabold text-[#433226] truncate">
                {activeChapterNode.name}
              </span>
            </div>

            <button
              type="button"
              onClick={() =>
                launchSmartPractice(
                  activeChapterNode.items,
                  activeChapterNode.name,
                  activeChapterNode.chapter
                )
              }
              className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>随机练本章</span>
            </button>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-[#8A7362] tabular-nums">
              共 {activeChapterNode.sections.length} 个二级分类 · {activeChapterNode.items.length} 张卡片
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3">
            {activeChapterNode.sections.map((sec) => {
              const pct = sec.items.length > 0 ? Math.round((sec.practicedCount / sec.items.length) * 100) : 0;
              return (
                <div
                  key={sec.section}
                  role="button"
                  tabIndex={0}
                  onClick={() => enterSection(sec.section)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      enterSection(sec.section);
                    }
                  }}
                  className="mochi-card p-3.5 flex items-center gap-3 text-left cursor-pointer hover:border-[#E7CBB4] active:scale-[0.99] transition-all"
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border text-xs font-extrabold tabular-nums ${
                      sec.hasSubTopics
                        ? 'bg-[#FFF6E8] border-[#F6DFB8] text-[#C8761A]'
                        : 'bg-[#FFF0F3] border-[#FAD2DB] text-[#D94B63]'
                    }`}
                  >
                    {sec.hasSubTopics ? (
                      <Layers className="h-4 w-4" />
                    ) : (
                      <BookOpen className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-extrabold text-[#433226] truncate">
                      {sec.section}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8A7362] tabular-nums flex-wrap">
                      {sec.hasSubTopics ? (
                        <>
                          <span>{sec.topics.length} 个三级分类</span>
                          <span className="opacity-40">·</span>
                          <span>{sec.items.length} 张卡片</span>
                        </>
                      ) : (
                        <>
                          <span>{sec.items.length} 张卡片</span>
                          <span className="rounded-md bg-[#FFF0F3] px-1.5 py-0.2 text-[10px] text-[#D94B63]">
                            点看卡片
                          </span>
                        </>
                      )}
                      <span className="opacity-40">·</span>
                      <span className="text-[#1D7F57]">已刷 {sec.practicedCount}</span>
                    </div>
                    <div className="h-1 w-full rounded-full bg-[#F5EAE0] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--primary)] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        launchSmartPractice(sec.items, sec.section, activeChapterNode.chapter);
                      }}
                      className="rounded-xl bg-[var(--primary-soft)] px-2.5 py-1.5 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer active:scale-95"
                      title={`随机练习 ${sec.section}`}
                    >
                      练
                    </button>
                    <ChevronRight className="h-4 w-4 text-[#B49A86]" />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : viewMode === 'level3' && activeChapterNode && activeSectionNode ? (
        /* ==================== 视图 D：选中第二层 -> 展示第三层分类 ==================== */
        <section className="space-y-3">
          {/* 面包屑导航栏 */}
          <div className="mochi-card p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={stepUpOneLevel}
                className="shrink-0 inline-flex items-center gap-0.5 rounded-xl bg-[#FFF6EE] border border-[#EFE0CF] px-2.5 py-1.5 text-xs font-extrabold text-[#6E5949] cursor-pointer active:scale-95"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>返回上一层</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  launchSmartPractice(
                    activeSectionNode.items,
                    activeSectionNode.section,
                    activeChapterNode.chapter
                  )
                }
                className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>随机练本节</span>
              </button>
            </div>

            <div className="flex items-center gap-1 text-[11px] font-bold text-[#9A8472] overflow-x-auto no-scrollbar pt-0.5">
              <button
                type="button"
                onClick={resetToAllRoot}
                className="shrink-0 hover:text-[#433226] cursor-pointer"
              >
                全部
              </button>
              <ChevronRight className="h-3 w-3 shrink-0 text-[#C6B19F]" />
              <button
                type="button"
                onClick={() => {
                  setSelectedSection(null);
                  setSelectedTopic(null);
                }}
                className="shrink-0 hover:text-[#433226] cursor-pointer"
              >
                {activeChapterNode.name}
              </button>
              <ChevronRight className="h-3 w-3 shrink-0 text-[#C6B19F]" />
              <span className="shrink-0 font-extrabold text-[#433226]">
                {activeSectionNode.section}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-[#8A7362] tabular-nums">
              共 {activeSectionNode.topics.length} 个末级专题 · {activeSectionNode.items.length} 张卡片
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3">
            {activeSectionNode.topics.map((t, idx) => {
              const pct = t.items.length > 0 ? Math.round((t.practicedCount / t.items.length) * 100) : 0;
              return (
                <div
                  key={t.topic}
                  role="button"
                  tabIndex={0}
                  onClick={() => enterTopic(t.topic)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      enterTopic(t.topic);
                    }
                  }}
                  className="mochi-card p-3.5 flex items-center gap-3 text-left cursor-pointer hover:border-[#E7CBB4] active:scale-[0.99] transition-all"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#FFF0F3] border border-[#FAD2DB] text-xs font-extrabold text-[#D94B63] tabular-nums">
                    {idx + 1}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-extrabold text-[#433226] leading-snug line-clamp-2">
                      {t.topic}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8A7362] tabular-nums">
                      <span>{t.items.length} 张卡片</span>
                      <span className="opacity-40">·</span>
                      <span className="text-[#1D7F57]">已刷 {t.practicedCount}</span>
                    </div>
                    <div className="h-1 w-full rounded-full bg-[#F5EAE0] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--primary)] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        launchSmartPractice(t.items, t.topic, activeChapterNode.chapter);
                      }}
                      className="rounded-xl bg-[var(--primary-soft)] px-2.5 py-1.5 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer active:scale-95"
                      title={`随机练习 ${t.topic}`}
                    >
                      练
                    </button>
                    <ChevronRight className="h-4 w-4 text-[#B49A86]" />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        /* ==================== 视图 E：最末一层分类 / 搜索 / 特殊筛选 -> 展示卡片 ==================== */
        <>
          {/* 处于逐级目录最末层时，显示面包屑返回栏 */}
          {specialFilter === 'none' && !trimmedQuery && activeChapterNode && (
            <div className="mochi-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={stepUpOneLevel}
                  className="shrink-0 inline-flex items-center gap-0.5 rounded-xl bg-[#FFF6EE] border border-[#EFE0CF] px-2.5 py-1.5 text-xs font-extrabold text-[#6E5949] cursor-pointer active:scale-95"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>返回上一层</span>
                </button>
                {currentScopePool.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      launchSmartPractice(currentScopePool, currentScopeTitle, activeChapterNode.chapter)
                    }
                    className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>随机练 ({cardItems.length})</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 text-[11px] font-bold text-[#9A8472] overflow-x-auto no-scrollbar pt-0.5">
                <button
                  type="button"
                  onClick={resetToAllRoot}
                  className="shrink-0 hover:text-[#433226] cursor-pointer"
                >
                  全部
                </button>
                <ChevronRight className="h-3 w-3 shrink-0 text-[#C6B19F]" />
                {activeSectionNode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSection(null);
                      setSelectedTopic(null);
                    }}
                    className="shrink-0 hover:text-[#433226] cursor-pointer"
                  >
                    {activeChapterNode.name}
                  </button>
                ) : (
                  <span className="shrink-0 font-extrabold text-[#433226]">{activeChapterNode.name}</span>
                )}
                {activeSectionNode && (
                  <>
                    <ChevronRight className="h-3 w-3 shrink-0 text-[#C6B19F]" />
                    {activeTopicNode ? (
                      <button
                        type="button"
                        onClick={() => setSelectedTopic(null)}
                        className="shrink-0 hover:text-[#433226] cursor-pointer"
                      >
                        {activeSectionNode.section}
                      </button>
                    ) : (
                      <span className="shrink-0 font-extrabold text-[#433226]">
                        {activeSectionNode.section}
                      </span>
                    )}
                  </>
                )}
                {activeTopicNode && (
                  <>
                    <ChevronRight className="h-3 w-3 shrink-0 text-[#C6B19F]" />
                    <span className="shrink-0 font-extrabold text-[#433226]">
                      {activeTopicNode.topic}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 搜索或特殊筛选状态下的统计与随机练条 */}
          {(specialFilter !== 'none' || Boolean(trimmedQuery)) && (
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-[#A08A78] tabular-nums">
                {trimmedQuery ? `搜索命中 ${cardItems.length} 条` : `${cardItems.length} 条`}
              </span>
              {cardItems.length > 0 && specialFilter !== 'snoozed' && (
                <button
                  type="button"
                  onClick={() =>
                    launchSmartPractice(
                      cardItems,
                      trimmedQuery ? `搜索：${trimmedQuery}` : '专项练习'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  随机练
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3.5">
            {cardItems.slice(0, visibleLimit).map((item) => {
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

            {cardItems.length > visibleLimit && (
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + 40)}
                className="mochi-btn-soft md:col-span-2 w-full py-3 text-xs font-extrabold text-[#836C5B]"
              >
                加载更多 ({cardItems.length - visibleLimit})
              </button>
            )}

            {cardItems.length === 0 && (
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
        defaultChapter={selectedChapter || '全部'}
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
