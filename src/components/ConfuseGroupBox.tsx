import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  GitCompareArrows,
  Lightbulb,
  Pencil,
  Play,
  Plus,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { MathText } from './MathText';
import type { ConfuseGroup, KnowledgePoint } from '../types';
import type { PracticeLaunchConfig } from '../pages/HomePage';

/**
 * 渲染带关键考点词高亮的题目文本（便于易混题并排一眼看出差异）
 */
export function renderHighlightedPointText(item: KnowledgePoint): React.ReactNode {
  if (item.kind === 'choice' || item.kind === 'qa' || item.blanks.length === 0) {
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
        className="rounded-md bg-[#FFF0C8] px-1 py-0.5 text-[#7A4400] font-extrabold"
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
}

interface ConfusePickerPanelProps {
  pointId: string;
  onClose: () => void;
}

/**
 * 给当前题目勾选加入已有「易混对比组」或 1 秒新建分组的轻量面板
 */
export const ConfusePickerPanel: React.FC<ConfusePickerPanelProps> = ({ pointId, onClose }) => {
  const { confuseGroups, createConfuseGroup, togglePointInConfuseGroup } = useAppStore();
  const [newName, setNewName] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    createConfuseGroup(newName, pointId);
    setNewName('');
  };

  return (
    <div className="rounded-2xl border border-[#D9CCF8] bg-[#F6F2FF] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#5E38C4]">
          <GitCompareArrows className="h-3.5 w-3.5 text-[#7B52E6]" />
          加入易混对比组（多题对照记忆）
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-[#7E6AA8] hover:text-[#433226] cursor-pointer"
          aria-label="关闭易混分组面板"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {confuseGroups.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {confuseGroups.map((g) => {
            const joined = g.pointIds.includes(pointId);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => togglePointInConfuseGroup(g.id, pointId)}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-extrabold transition-all cursor-pointer active:scale-95 ${
                  joined
                    ? 'bg-[#7B52E6] text-white shadow-xs'
                    : 'bg-white text-[#5E38C4] border border-[#D9CCF8] hover:bg-[#EFE8FF]'
                }`}
              >
                {joined ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                <span>{g.name}</span>
                <span className={`tabular-nums text-[10px] ${joined ? 'text-white/85' : 'text-[#8F79C7]'}`}>
                  ({g.pointIds.length})
                </span>
              </button>
            );
          })}
        </div>
      )}

      <form onSubmit={handleCreate} className="flex gap-1.5">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="新建组名，如 重要会议 / 几个根本（留空自动命名）"
          maxLength={24}
          className="flex-1 min-w-0 rounded-xl border border-[#D9CCF8] bg-white px-3 py-1.5 text-xs font-semibold text-[#433226] placeholder:text-[#A998CC] outline-none focus:border-[#7B52E6]"
        />
        <button
          type="submit"
          className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#7B52E6] px-3 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_0_#5D37C2] active:translate-y-0.5 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          新建并加入
        </button>
      </form>
    </div>
  );
};

interface ConfuseCompareBarProps {
  pointId: string;
  compact?: boolean;
  onStartPractice?: (config: PracticeLaunchConfig) => void;
}

/**
 * 题目卡片下方的「易混对比」默认折叠条：
 * - 刷题时默认收起不剧透
 * - 点击展开后立刻把同组易混题紧挨着列出来对比，高亮每题考点词/答案，并支持随手写辨析口诀
 */
export const ConfuseCompareBar: React.FC<ConfuseCompareBarProps> = ({
  pointId,
  compact = false,
  onStartPractice,
}) => {
  const { confuseGroups, pointsById, updateConfuseGroup } = useAppStore();

  const joinedGroups = useMemo<ConfuseGroup[]>(
    () => confuseGroups.filter((g) => g.pointIds.includes(pointId)),
    [confuseGroups, pointId]
  );

  const [expanded, setExpanded] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [editingTip, setEditingTip] = useState(false);
  const [tipDraft, setTipDraft] = useState('');

  useEffect(() => {
    setExpanded(false);
    setEditingTip(false);
  }, [pointId]);

  const activeGroup = useMemo(() => {
    if (joinedGroups.length === 0) return null;
    return joinedGroups.find((g) => g.id === activeGroupId) ?? joinedGroups[0];
  }, [joinedGroups, activeGroupId]);

  if (joinedGroups.length === 0 || !activeGroup) return null;

  const groupPoints = activeGroup.pointIds
    .map((id) => pointsById.get(id))
    .filter((p): p is KnowledgePoint => Boolean(p));

  const summaryLabel =
    joinedGroups.length === 1
      ? `${activeGroup.name}（${groupPoints.length} 题）`
      : `${activeGroup.name} 等 ${joinedGroups.length} 组`;

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className={`w-full rounded-2xl border border-[#D9CCF8] bg-[#F6F2FF] flex items-center justify-between gap-2 text-left transition-colors hover:bg-[#EFE8FF] cursor-pointer ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#5E38C4] min-w-0 truncate">
          <GitCompareArrows className="h-3.5 w-3.5 text-[#7B52E6] shrink-0" />
          <span className="truncate">易混对比：{summaryLabel}</span>
        </span>
        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#7B52E6] shrink-0">
          展开对比
          <ChevronDown className="h-3.5 w-3.5" />
        </span>
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-[#D9CCF8] bg-[#F8F5FF] p-3 space-y-2.5">
      {/* 顶栏：组名切换 + 专练 + 收起 */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <GitCompareArrows className="h-3.5 w-3.5 text-[#7B52E6] shrink-0" />
          {joinedGroups.length > 1 ? (
            joinedGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setActiveGroupId(g.id);
                  setEditingTip(false);
                }}
                className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold cursor-pointer ${
                  g.id === activeGroup.id
                    ? 'bg-[#7B52E6] text-white'
                    : 'bg-white text-[#5E38C4] border border-[#D9CCF8]'
                }`}
              >
                {g.name} ({g.pointIds.length})
              </button>
            ))
          ) : (
            <span className="text-xs font-extrabold text-[#5E38C4]">
              易混对比 · {activeGroup.name}（{groupPoints.length} 题）
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onStartPractice && groupPoints.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onStartPractice({
                  title: `易混专练 · ${activeGroup.name}`,
                  pointIds: groupPoints.map((p) => p.id),
                  disableDueInterleave: true,
                })
              }
              className="inline-flex items-center gap-0.5 rounded-lg bg-[#7B52E6] px-2 py-0.5 text-[10px] font-extrabold text-white cursor-pointer"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              专练本组
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setExpanded(false);
              setEditingTip(false);
            }}
            className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-[#7B52E6] cursor-pointer"
          >
            收起
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 辨析口诀 / 区分要点 */}
      {editingTip ? (
        <div className="flex gap-1.5">
          <input
            type="text"
            value={tipDraft}
            onChange={(e) => setTipDraft(e.target.value)}
            placeholder="写一句区分口诀，如：古田思想建党，遵义生死转折"
            autoFocus
            className="flex-1 min-w-0 rounded-xl border border-[#D9CCF8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#433226] outline-none focus:border-[#7B52E6]"
          />
          <button
            type="button"
            onClick={() => {
              updateConfuseGroup(activeGroup.id, { tip: tipDraft });
              setEditingTip(false);
            }}
            className="shrink-0 rounded-xl bg-[#7B52E6] px-2.5 py-1.5 text-xs font-extrabold text-white cursor-pointer"
          >
            保存
          </button>
          <button
            type="button"
            onClick={() => setEditingTip(false)}
            className="shrink-0 rounded-xl bg-white border border-[#E5DAF9] px-2 py-1.5 text-xs font-bold text-[#7E6AA8] cursor-pointer"
          >
            取消
          </button>
        </div>
      ) : activeGroup.tip ? (
        <div className="rounded-xl bg-[#FFFBEA] border border-[#F3DF9E] px-2.5 py-2 flex items-start justify-between gap-2 text-xs text-[#6B4E1B]">
          <span className="flex items-start gap-1.5 leading-relaxed font-semibold">
            <Lightbulb className="h-3.5 w-3.5 text-[#D89614] shrink-0 mt-0.5" />
            <span>
              <MathText text={activeGroup.tip} compact />
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setTipDraft(activeGroup.tip || '');
              setEditingTip(true);
            }}
            className="shrink-0 text-[10px] font-extrabold text-[#A36A0B] cursor-pointer"
          >
            改口诀
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setTipDraft('');
            setEditingTip(true);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7B52E6] hover:underline cursor-pointer"
        >
          <Pencil className="h-3 w-3" />
          写一句辨析口诀（可选）
        </button>
      )}

      {/* 同组易混题紧挨着对照 */}
      <div className="space-y-2">
        {groupPoints.map((pt, idx) => {
          const isCurrent = pt.id === pointId;
          const isChoice = pt.kind === 'choice' && (pt.options?.length ?? 0) > 0;
          const rightOpts = isChoice
            ? (pt.options ?? []).filter((o) => (pt.correctAnswers ?? []).includes(o.key))
            : [];
          return (
            <div
              key={pt.id}
              className={`rounded-xl border px-3 py-2 space-y-1 ${
                isCurrent
                  ? 'border-[#BFA8F5] bg-white ring-1 ring-[#7B52E6]/25'
                  : 'border-[#E7DDFB] bg-white/85'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EFE8FF] text-[10px] font-black text-[#5E38C4] tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="text-[11px] font-bold text-[#836C5B] truncate">{pt.topic}</span>
                </div>
                {isCurrent && (
                  <span className="shrink-0 rounded-md bg-[#EFE8FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#5E38C4]">
                    当前题
                  </span>
                )}
              </div>
              <p className="text-xs md:text-[13px] leading-relaxed text-[#433226] font-medium break-words">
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
            </div>
          );
        })}

        {groupPoints.length < 2 && (
          <div className="text-[11px] font-semibold text-[#8A75B8] px-1">
            目前本组只有 1 题，刷到其他容易记混的题时点「易混」勾选「{activeGroup.name}」即可并排对比～
          </div>
        )}
      </div>
    </div>
  );
};
