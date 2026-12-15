import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, FolderKanban, GitCompareArrows, Play, StickyNote, Trash2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  buildReviewSchedule,
  EBBINGHAUS_STAGES,
  estimateMemoryRetention,
  formatRelativeReviewTime,
} from '../engine/ebbinghaus';
import { Mascot } from '../components/Mascot';
import { ConfuseCompareBar, ConfusePickerPanel } from '../components/ConfuseGroupBox';
import { containsMathSyntax, MathText } from '../components/MathText';
import { PointNoteBox } from '../components/PointNoteBox';
import { SpeakButton } from '../components/SpeakButton';
import { isAudioFeatureEnabled } from '../engine/updateService';
import type { EbbinghausRecord } from '../types';
import type { PracticeLaunchConfig } from './HomePage';

interface ReviewPageProps {
  onStartPractice: (config: PracticeLaunchConfig) => void;
}

const BUCKET_SHORT_TITLES: Record<string, string> = {
  due: '待复习',
  today: '今天稍后',
  tomorrow: '明天',
  week: '2~7天内',
  later: '8~15天后',
};

const CHAPTER_BADGE_STYLES = [
  'bg-[#FFF0F3] text-[#D94B63]',
  'bg-[#FFF6E8] text-[#C8761A]',
  'bg-[#E9FBF2] text-[#259164]',
  'bg-[#EEF5FF] text-[#3272D4]',
  'bg-[#F3EEFF] text-[#6E4BD1]',
  'bg-[#FFF1EC] text-[#D45538]',
];

const CHAPTER_DOT_COLORS = [
  'bg-[#F2667D]',
  'bg-[#F59E3F]',
  'bg-[#34B37E]',
  'bg-[#4F92F5]',
  'bg-[#8E6CEF]',
  'bg-[#F47B60]',
];

function shortChapterName(chapter: string): string {
  return chapter.replace(/^第[一二三四五六七八九十百\d]+章\s*/, '');
}

export const ReviewPage: React.FC<ReviewPageProps> = ({ onStartPractice }) => {
  const { bank, ebbinghaus, snoozedUntil, notes, confuseGroups, pointsById, authSession, removeWrongItem, savePointNote, showToast } = useAppStore();
  const audioEnabled = isAudioFeatureEnabled(authSession?.usernameKey);
  const [now, setNow] = useState(() => Date.now());
  const [selectedChapter, setSelectedChapter] = useState<string>('全部');
  const [selectedStage, setSelectedStage] = useState<number | null>(null);
  const [groupMode, setGroupMode] = useState<'chapter' | 'time'>('chapter');
  const [showMastered, setShowMastered] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [confusePickerId, setConfusePickerId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  // 按题库既有顺序汇总所有维度（章节），用于稳定排序与配色
  const orderedChapters = useMemo(() => {
    const seen = new Map<string, { name: string; shortName: string; colorIdx: number }>();
    for (const item of bank.items) {
      if (!seen.has(item.chapter)) {
        seen.set(item.chapter, {
          name: item.chapter,
          shortName: shortChapterName(item.chapter),
          colorIdx: seen.size,
        });
      }
    }
    return Array.from(seen.values());
  }, [bank.items]);

  const chapterMetaMap = useMemo(() => {
    const m = new Map<string, { name: string; shortName: string; colorIdx: number }>();
    orderedChapters.forEach((c) => m.set(c.name, c));
    return m;
  }, [orderedChapters]);

  // 全量统计每个维度的复习中数量与到期数量（供顶部维度筛选胶囊显示）
  const chapterStats = useMemo(() => {
    const map = new Map<string, { active: number; due: number; mastered: number }>();
    for (const rec of Object.values(ebbinghaus)) {
      const pt = pointsById.get(rec.pointId);
      if (!pt) continue;
      const cur = map.get(pt.chapter) ?? { active: 0, due: 0, mastered: 0 };
      const isSnoozed = (snoozedUntil[rec.pointId] ?? 0) > now;
      if (rec.mastered || isSnoozed) {
        cur.mastered += 1;
      } else {
        cur.active += 1;
        if (rec.nextReviewAt <= now) cur.due += 1;
      }
      map.set(pt.chapter, cur);
    }
    return map;
  }, [ebbinghaus, snoozedUntil, pointsById, now]);

  const totalActiveCount = useMemo(
    () =>
      Object.values(ebbinghaus).filter(
        (r) => !r.mastered && (snoozedUntil[r.pointId] ?? 0) <= now && pointsById.has(r.pointId)
      ).length,
    [ebbinghaus, snoozedUntil, now, pointsById]
  );

  // 按选中维度过滤后的错题记录
  const filteredEbbinghaus = useMemo(() => {
    if (selectedChapter === '全部') return ebbinghaus;
    const out: Record<string, EbbinghausRecord> = {};
    for (const [id, rec] of Object.entries(ebbinghaus)) {
      const pt = pointsById.get(id);
      if (pt && pt.chapter === selectedChapter) {
        out[id] = rec;
      }
    }
    return out;
  }, [ebbinghaus, pointsById, selectedChapter]);

  const schedule = useMemo(
    () => buildReviewSchedule(filteredEbbinghaus, now, snoozedUntil),
    [filteredEbbinghaus, now, snoozedUntil]
  );

  const stageCounts = useMemo(() => {
    const counts = new Array(EBBINGHAUS_STAGES.length).fill(0);
    for (const r of schedule.activeList) {
      counts[Math.min(r.stage, EBBINGHAUS_STAGES.length - 1)] += 1;
    }
    return counts;
  }, [schedule.activeList]);

  const selectedStageCfg =
    selectedStage !== null ? EBBINGHAUS_STAGES[selectedStage] ?? null : null;

  const visibleActiveList = useMemo(() => {
    if (selectedStage === null) return schedule.activeList;
    return schedule.activeList.filter(
      (r) => Math.min(r.stage, EBBINGHAUS_STAGES.length - 1) === selectedStage
    );
  }, [schedule.activeList, selectedStage]);

  const visibleDueList = useMemo(
    () => visibleActiveList.filter((r) => r.nextReviewAt <= now),
    [visibleActiveList, now]
  );

  const visibleBuckets = useMemo(() => {
    if (selectedStage === null) return schedule.buckets;
    return schedule.buckets.map((b) => ({
      ...b,
      items: b.items.filter(
        (r) => Math.min(r.stage, EBBINGHAUS_STAGES.length - 1) === selectedStage
      ),
    }));
  }, [schedule.buckets, selectedStage]);

  // 按模块分组（用于「全部」视角下的按模块清晰展示）
  const chapterGroups = useMemo(() => {
    const grouped = new Map<string, EbbinghausRecord[]>();
    for (const rec of visibleActiveList) {
      const pt = pointsById.get(rec.pointId);
      if (!pt) continue;
      const arr = grouped.get(pt.chapter) ?? [];
      arr.push(rec);
      grouped.set(pt.chapter, arr);
    }
    return orderedChapters
      .map((ch) => {
        const items = grouped.get(ch.name) ?? [];
        const dueItems = items.filter((r) => r.nextReviewAt <= now);
        return { ...ch, items, dueItems };
      })
      .filter((g) => g.items.length > 0);
  }, [visibleActiveList, orderedChapters, pointsById, now]);

  const selectedShortName =
    selectedChapter === '全部' ? '' : shortChapterName(selectedChapter);

  const renderWrongCard = (rec: EbbinghausRecord) => {
    const pt = pointsById.get(rec.pointId);
    if (!pt) return null;
    const isDue = rec.nextReviewAt <= now;
    const retention = estimateMemoryRetention(rec, now);
    const meta = chapterMetaMap.get(pt.chapter);
    const badgeStyle =
      CHAPTER_BADGE_STYLES[(meta?.colorIdx ?? 0) % CHAPTER_BADGE_STYLES.length];
    const subLabel =
      pt.section && pt.section !== pt.topic ? `${pt.section} · ${pt.topic}` : pt.topic;

    return (
      <div key={rec.pointId} className="mochi-card p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                isDue ? 'bg-[#FFF0F3] text-[#E54865]' : 'bg-[#EEF5FF] text-[#4F92F5]'
              }`}
            >
              {formatRelativeReviewTime(rec.nextReviewAt, now)}
            </span>
            <span className="rounded-lg bg-[#FFF6E8] px-2 py-0.5 text-[10px] font-bold text-[#C8761A] tabular-nums">
              {rec.stage + 1}/8
            </span>
            {pt.kind === 'choice' && (
              <span className="rounded-lg bg-[#EEF5FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                {pt.multi ? '多选' : '单选'}
              </span>
            )}
            {pt.kind === 'qa' && (
              <span className="rounded-lg bg-[#F3EEFF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#6E4BD1]">
                问答
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {audioEnabled && <SpeakButton point={pt} compact />}
            <button
              type="button"
              onClick={() => setConfusePickerId((cur) => (cur === pt.id ? null : pt.id))}
              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                confusePickerId === pt.id
                  ? 'bg-[#7B52E6] text-white'
                  : confuseGroups.some((g) => g.pointIds.includes(pt.id))
                    ? 'bg-[#F3EEFF] text-[#5E38C4]'
                    : 'text-[#B49A86] hover:text-[#5E38C4]'
              }`}
              aria-label="加入易混对比组"
              title="加入易混对比组"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingNoteId((cur) => (cur === pt.id ? null : pt.id))}
              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                editingNoteId === pt.id
                  ? 'bg-[#E5A024] text-white'
                  : notes[pt.id]
                    ? 'bg-[#FFF7D6] text-[#B0740F]'
                    : 'text-[#B49A86] hover:text-[#B0740F]'
              }`}
              aria-label="题目备注"
              title="查看/编辑题目备注"
            >
              <StickyNote className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                removeWrongItem(rec.pointId);
                showToast('已移除');
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B49A86] hover:text-[#E54865] cursor-pointer"
              aria-label="移除"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                onStartPractice({
                  title: pt.topic,
                  pointIds: [pt.id],
                  isReviewSession: true,
                  scopeChapter: pt.chapter,
                })
              }
              className="rounded-xl bg-[#FFF0F3] px-3 py-1 text-xs font-extrabold text-[#D94B63] cursor-pointer active:scale-95"
            >
              抽背
            </button>
          </div>
        </div>

        {/* 模块归属 + 小节/专题标签 */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${badgeStyle}`}>
            {meta?.shortName ?? shortChapterName(pt.chapter)}
          </span>
          <span className="text-[11px] font-semibold text-[#9B8574] truncate">{subLabel}</span>
        </div>

        {confusePickerId === pt.id && (
          <ConfusePickerPanel
            pointId={pt.id}
            onClose={() => setConfusePickerId(null)}
          />
        )}

        <div
          className={`text-sm font-medium text-[#433226] leading-relaxed break-words ${
            containsMathSyntax(pt.content) ? '' : 'line-clamp-2'
          }`}
        >
          <MathText text={pt.content} compact />
        </div>

        <PointNoteBox
          compact
          pointKey={pt.id}
          note={notes[pt.id] || ''}
          editing={editingNoteId === pt.id}
          onStartEdit={() => setEditingNoteId(pt.id)}
          onCloseEdit={() => setEditingNoteId(null)}
          onSave={(val) => savePointNote(pt.id, val)}
        />

        <ConfuseCompareBar
          compact
          pointId={pt.id}
          onStartPractice={onStartPractice}
        />

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap gap-1 min-w-0">
            {rec.missedWords.slice(0, 3).map((w, i) => (
              <span
                key={i}
                className="rounded-md bg-[#FFF0F3] px-1.5 py-0.5 text-[10px] font-bold text-[#D13352]"
              >
                <MathText text={w} compact />
              </span>
            ))}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#F5ECE2]">
              <div
                className={`h-full rounded-full ${
                  retention < 55
                    ? 'bg-[#E54865]'
                    : retention < 75
                      ? 'bg-[#F59E3F]'
                      : 'bg-[#34B37E]'
                }`}
                style={{ width: `${retention}%` }}
              />
            </div>
            <span className="text-[10px] font-extrabold text-[#836C5B] tabular-nums">
              {retention}%
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4 md:space-y-5">
      <header className="mochi-card p-4 md:p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-extrabold text-[#433226]">遗忘曲线复习</h1>
            <div className="mt-0.5 text-xs font-bold text-[#836C5B] tabular-nums">
              {selectedShortName ? `${selectedShortName} · ` : ''}
              复习中 {schedule.activeList.length} · 已牢记 {schedule.masteredList.length}
            </div>
          </div>
          <Mascot
            mood={schedule.dueList.length > 0 ? 'oops' : 'happy'}
            seed={`${selectedChapter}-${selectedStage ?? 'all'}`}
            size={62}
          />
        </div>

        {/* 按维度（模块）分类筛选胶囊 */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedChapter('全部')}
            className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              selectedChapter === '全部'
                ? 'bg-[#433226] text-white'
                : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
            }`}
          >
            <span>全部</span>
            <span
              className={`tabular-nums text-[10px] font-extrabold ${
                selectedChapter === '全部' ? 'text-white/80' : 'text-[#A08A78]'
              }`}
            >
              {totalActiveCount}
            </span>
          </button>

          {orderedChapters.map((ch) => {
            const st = chapterStats.get(ch.name) ?? { active: 0, due: 0, mastered: 0 };
            const active = selectedChapter === ch.name;
            return (
              <button
                key={ch.name}
                type="button"
                onClick={() => setSelectedChapter(ch.name)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#433226] text-white'
                    : st.active > 0
                      ? 'bg-[#FFF9F2] text-[#5D493A] border border-[#F1E3D5]'
                      : 'bg-[#FFF9F2]/60 text-[#B49A86] border border-[#F5ECE2]'
                }`}
              >
                <span>{ch.shortName}</span>
                <span
                  className={`tabular-nums text-[10px] font-extrabold ${
                    active ? 'text-white/80' : st.due > 0 ? 'text-[#E54865]' : 'text-[#A08A78]'
                  }`}
                >
                  {st.active}
                </span>
                {st.due > 0 && !active && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#E54865]" aria-label="有到期错题" />
                )}
              </button>
            );
          })}
        </div>

        <div className="rounded-2xl border border-[#DCEAFE] bg-[#F7FAFF] px-3 py-2.5 space-y-2">
          <svg viewBox="0 0 320 44" className="w-full h-10 overflow-visible" aria-label="艾宾浩斯曲线">
            <path
              d="M 8 8 Q 55 36, 312 40"
              fill="none"
              stroke="#F2667D"
              strokeWidth="1.6"
              strokeDasharray="4 4"
              opacity="0.5"
            />
            <path
              d="M 8 8 Q 24 22, 44 12 Q 68 21, 88 10 Q 112 18, 132 9 Q 156 15, 176 8 Q 200 13, 220 7 Q 244 11, 264 6 Q 288 8, 312 5"
              fill="none"
              stroke="#4F92F5"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {[44, 88, 132, 176, 220, 264, 312].map((cx, i) => (
              <circle
                key={i}
                cx={cx}
                cy={[12, 10, 9, 8, 7, 6, 5][i]}
                r="2.8"
                fill="#FFFFFF"
                stroke="#4F92F5"
                strokeWidth="2"
              />
            ))}
          </svg>

          <div className="grid grid-cols-4 md:grid-cols-8 gap-1.5 md:gap-2">
            {EBBINGHAUS_STAGES.map((st, idx) => {
              const isSelected = selectedStage === st.stage;
              const hasItems = stageCounts[idx] > 0;
              return (
                <button
                  key={st.stage}
                  type="button"
                  onClick={() => setSelectedStage((prev) => (prev === st.stage ? null : st.stage))}
                  aria-pressed={isSelected}
                  className={`rounded-xl border px-1.5 py-1.5 text-center tabular-nums transition-all cursor-pointer active:scale-95 ${
                    isSelected
                      ? 'border-[#3272D4] bg-[#4F92F5] text-white shadow-xs ring-2 ring-[#9AC4FA]/70'
                      : hasItems
                        ? 'border-[#9AC4FA] bg-white text-[#2B4C7E] hover:bg-[#EEF5FF]'
                        : 'border-[#E6EFFC] bg-white/60 text-[#9CB0C9] hover:border-[#C7DFFC]'
                  }`}
                >
                  <div className="text-[10px] font-bold">{st.shortLabel}</div>
                  <div className="text-xs font-extrabold">{stageCounts[idx]}</div>
                </button>
              );
            })}
          </div>

          {selectedStageCfg && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/90 border border-[#CFE2FC] px-2.5 py-1.5 text-[11px]">
              <span className="font-bold text-[#2B4C7E] truncate">
                已筛选：{selectedStageCfg.label} · {selectedStageCfg.description}
              </span>
              <button
                type="button"
                onClick={() => setSelectedStage(null)}
                className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#EEF5FF] px-2 py-0.5 font-extrabold text-[#3272D4] cursor-pointer"
              >
                <X className="h-3 w-3" />
                清除
              </button>
            </div>
          )}
        </div>

        {visibleActiveList.length > 0 && (
          <div className="flex gap-2">
            {selectedStageCfg ? (
              <button
                type="button"
                onClick={() =>
                  onStartPractice({
                    title: selectedShortName
                      ? `${selectedShortName} · ${selectedStageCfg.shortLabel}阶段`
                      : `${selectedStageCfg.shortLabel}阶段复习`,
                    pointIds: visibleActiveList.map((x) => x.pointId),
                    isReviewSession: true,
                    scopeChapter: selectedChapter !== '全部' ? selectedChapter : undefined,
                  })
                }
                className="mochi-btn-primary flex-1 py-3 text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Play className="h-4 w-4 fill-current" />
                复习「{selectedStageCfg.shortLabel}」阶段 ({visibleActiveList.length})
              </button>
            ) : visibleDueList.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  onStartPractice({
                    title: selectedShortName ? `${selectedShortName} · 到期复习` : '到期复习',
                    pointIds: visibleDueList.map((x) => x.pointId),
                    isReviewSession: true,
                    scopeChapter: selectedChapter !== '全部' ? selectedChapter : undefined,
                  })
                }
                className="mochi-btn-primary flex-1 py-3 text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Play className="h-4 w-4 fill-current" />
                {selectedShortName
                  ? `复习「${selectedShortName}」到期 (${visibleDueList.length})`
                  : `复习到期 (${visibleDueList.length})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onStartPractice({
                    title: selectedShortName ? `${selectedShortName} · 错题巩固` : '错题巩固',
                    pointIds: visibleActiveList.map((x) => x.pointId),
                    isReviewSession: true,
                    scopeChapter: selectedChapter !== '全部' ? selectedChapter : undefined,
                  })
                }
                className="mochi-btn-primary flex-1 py-3 text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Play className="h-4 w-4 fill-current" />
                {selectedShortName
                  ? `巩固「${selectedShortName}」 (${visibleActiveList.length})`
                  : `提前巩固 (${visibleActiveList.length})`}
              </button>
            )}
          </div>
        )}
      </header>

      {/* 全部视角下提供「按模块 / 按时间」分组切换 */}
      {selectedChapter === '全部' && visibleActiveList.length > 0 && (
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#836C5B]">
            <FolderKanban className="h-3.5 w-3.5 text-[#C8761A]" />
            <span>
              {groupMode === 'chapter'
                ? `共 ${chapterGroups.length} 个模块待巩固`
                : '按复习紧急度排列'}
            </span>
          </div>
          <div className="inline-flex rounded-xl border border-[#F1E3D5] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setGroupMode('chapter')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                groupMode === 'chapter' ? 'bg-[var(--primary)] text-white' : 'text-[#836C5B]'
              }`}
            >
              按模块
            </button>
            <button
              type="button"
              onClick={() => setGroupMode('time')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                groupMode === 'time' ? 'bg-[var(--primary)] text-white' : 'text-[#836C5B]'
              }`}
            >
              按时间
            </button>
          </div>
        </div>
      )}

      {selectedStageCfg && visibleActiveList.length === 0 && schedule.activeList.length > 0 && (
        <div className="mochi-card p-6 text-center space-y-2.5">
          <div className="text-sm font-extrabold text-[#433226]">
            「{selectedStageCfg.shortLabel}」阶段当前暂无错题
          </div>
          <button
            type="button"
            onClick={() => setSelectedStage(null)}
            className="mochi-btn-soft px-4 py-2 text-xs font-extrabold text-[#4F92F5]"
          >
            查看全部阶段 ({schedule.activeList.length})
          </button>
        </div>
      )}

      {schedule.activeList.length === 0 && schedule.masteredList.length === 0 && (
        <div className="mochi-card p-8 text-center space-y-2.5">
          <Mascot mood="celebrate" size={88} className="mx-auto" />
          <div className="text-sm font-extrabold text-[#433226]">
            {selectedShortName ? `「${selectedShortName}」暂无错题` : '暂无错题'}
          </div>
          <p className="text-xs font-bold text-[#836C5B]">搞搞和九月为你点个大赞～</p>
        </div>
      )}

      {/* 视图 A：全部视角 + 按模块分组 */}
      {selectedChapter === '全部' && groupMode === 'chapter' &&
        chapterGroups.map((group) => {
          const dotColor = CHAPTER_DOT_COLORS[group.colorIdx % CHAPTER_DOT_COLORS.length];
          const hasDue = group.dueItems.length > 0;
          return (
            <section key={group.name} className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${dotColor}`} />
                  <h2 className="text-sm font-extrabold text-[#433226] truncate">
                    {group.shortName}
                  </h2>
                  <span className="rounded-full bg-[#FFF6E8] px-2 py-0.5 text-[11px] font-extrabold text-[#C8761A] tabular-nums shrink-0">
                    {group.items.length}
                  </span>
                  {hasDue && (
                    <span className="rounded-full bg-[#FFF0F3] px-2 py-0.5 text-[10px] font-extrabold text-[#E54865] tabular-nums shrink-0">
                      {group.dueItems.length} 待复
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onStartPractice({
                      title: `${group.shortName} · ${hasDue ? '到期复习' : '错题巩固'}`,
                      pointIds: (hasDue ? group.dueItems : group.items).map((r) => r.pointId),
                      isReviewSession: true,
                      scopeChapter: group.name,
                    })
                  }
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer active:scale-95"
                >
                  <Play className="h-3 w-3 fill-current" />
                  {hasDue ? '复习到期' : '练本模块'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3.5">
                {group.items.map((rec) => renderWrongCard(rec))}
              </div>
            </section>
          );
        })}

      {/* 视图 B：单模块筛选 或 按时间分组 */}
      {(selectedChapter !== '全部' || groupMode === 'time') &&
        visibleBuckets.map((bucket) => {
          if (bucket.items.length === 0) return null;
          const isDue = bucket.key === 'due';

          return (
            <section key={bucket.key} className="space-y-2">
              <div className="flex items-center gap-1.5 px-1">
                {isDue ? (
                  <AlertCircle className="h-4 w-4 text-[#E54865]" />
                ) : (
                  <Clock className="h-4 w-4 text-[#4F92F5]" />
                )}
                <h2 className="text-sm font-extrabold text-[#433226]">
                  {BUCKET_SHORT_TITLES[bucket.key]}
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                    isDue ? 'bg-[#FFF0F3] text-[#E54865]' : 'bg-[#EEF5FF] text-[#4F92F5]'
                  }`}
                >
                  {bucket.items.length}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 md:gap-3.5">
                {bucket.items.map((rec) => renderWrongCard(rec))}
              </div>
            </section>
          );
        })}

      {schedule.masteredList.length > 0 && (
        <section className="mochi-card p-3.5">
          <button
            type="button"
            onClick={() => setShowMastered((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <span className="text-sm font-extrabold text-[#433226] flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[#34B37E]" />
              已牢记 ({schedule.masteredList.length})
            </span>
            <span className="text-xs font-bold text-[#836C5B]">{showMastered ? '收起' : '展开'}</span>
          </button>

          {showMastered && (
            <div className="mt-2.5 space-y-2 border-t border-[#F4E9DE] pt-2.5">
              {schedule.masteredList.map((rec) => {
                const pt = pointsById.get(rec.pointId);
                if (!pt) return null;
                const meta = chapterMetaMap.get(pt.chapter);
                return (
                  <div
                    key={rec.pointId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#E9FBF2]/60 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-1.5">
                      <span className="shrink-0 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-[#259164]">
                        {meta?.shortName ?? shortChapterName(pt.chapter)}
                      </span>
                      <span className="text-xs text-[#433226] truncate">{pt.content}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onStartPractice({
                          title: pt.topic,
                          pointIds: [pt.id],
                          isReviewSession: true,
                          scopeChapter: pt.chapter,
                        })
                      }
                      className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#259164] cursor-pointer"
                    >
                      再测
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
