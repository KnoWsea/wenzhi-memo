import React, { useEffect, useState } from 'react';
import { Check, Pencil, StickyNote, Trash2, X } from 'lucide-react';

interface PointNoteBoxProps {
  note: string;
  editing: boolean;
  onStartEdit: () => void;
  onCloseEdit: () => void;
  onSave: (value: string) => void;
  compact?: boolean;
}

/**
 * 每道题的专属便签备注框：
 * - 有备注时自动以暖黄便签卡片展示，每次刷到都能直接阅览
 * - 支持内联新增、编辑与清空，保存后自动随账号云同步
 */
export const PointNoteBox: React.FC<PointNoteBoxProps> = ({
  note,
  editing,
  onStartEdit,
  onCloseEdit,
  onSave,
  compact = false,
}) => {
  const [draft, setDraft] = useState(note);

  useEffect(() => {
    setDraft(note);
  }, [note, editing]);

  const handleSave = () => {
    onSave(draft);
    onCloseEdit();
  };

  if (editing) {
    return (
      <div className="rounded-2xl border-2 border-[#F3D88C] bg-[#FFFDF0] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#A36A0B]">
            <StickyNote className="h-3.5 w-3.5 text-[#D89614]" />
            题目备注（查词释义 / 助记口诀）
          </span>
          <button
            type="button"
            onClick={onCloseEdit}
            className="rounded-full p-1 text-[#9A8472] hover:text-[#433226] cursor-pointer"
            aria-label="关闭备注编辑"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <textarea
          rows={compact ? 2 : 3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSave();
            }
          }}
          placeholder="把查过的不懂词汇、易混区分或助记口诀写在这里，以后每次看到这道题都会自动显示～"
          autoFocus
          className="w-full rounded-xl border border-[#F0DC9B] bg-white px-3 py-2 text-xs md:text-sm font-medium text-[#433226] placeholder:text-[#B8A48F] leading-relaxed outline-none focus:border-[#E5A92E] resize-y"
        />

        <div className="flex items-center justify-between gap-2">
          {note.trim() ? (
            <button
              type="button"
              onClick={() => {
                onSave('');
                onCloseEdit();
              }}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-[#D13352] hover:bg-[#FFF0F3] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              清空
            </button>
          ) : (
            <span className="text-[10px] font-bold text-[#B09A82]">自动同步至云端</span>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCloseEdit}
              className="rounded-xl border border-[#EFE2CE] bg-white px-3 py-1.5 text-xs font-bold text-[#836C5B] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1 rounded-xl bg-[#E5A024] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_0_#C28010] active:translate-y-0.5 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              保存备注
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!note.trim()) return null;

  return (
    <div
      className={`rounded-2xl border border-[#F3DF9E] bg-[#FFFBEA] ${
        compact ? 'px-3 py-2 space-y-1' : 'px-3.5 py-2.5 space-y-1.5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#B0740F]">
          <StickyNote className="h-3.5 w-3.5 text-[#D89614] shrink-0" />
          我的备注
        </span>
        <button
          type="button"
          onClick={onStartEdit}
          className="inline-flex items-center gap-0.5 rounded-lg bg-white/85 border border-[#F1DEA0] px-2 py-0.5 text-[10px] font-extrabold text-[#A36A0B] hover:bg-white cursor-pointer"
        >
          <Pencil className="h-2.5 w-2.5" />
          编辑
        </button>
      </div>
      <div
        className={`whitespace-pre-wrap break-words font-medium text-[#5A4324] leading-relaxed ${
          compact ? 'text-xs' : 'text-xs md:text-[13px]'
        }`}
      >
        {note}
      </div>
    </div>
  );
};
