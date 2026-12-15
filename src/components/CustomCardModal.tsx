import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FolderPlus,
  Plus,
  Scissors,
  Sigma,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { ChoiceOption, ClozeSpan, KnowledgePoint, QuestionKind } from '../types';
import {
  autoGenerateFallbackBlanks,
  buildDistractorsForBlank,
  CUSTOM_CHAPTER_DEFAULT,
  formatBlanksToMarkedContent,
  parseMarkedContentToBlanks,
} from '../engine/customBlankUtils';
import { MathText } from './MathText';

interface CustomCardModalProps {
  open: boolean;
  editingPoint?: KnowledgePoint | null;
  defaultChapter?: string;
  defaultGroupId?: string | null;
  onClose: () => void;
}

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E'];

const MATH_SNIPPETS = [
  { label: '分数', code: '$\\frac{a}{b}$' },
  { label: '根号', code: '$\\sqrt{x}$' },
  { label: '极限', code: '$\\lim_{x\\to 0}$' },
  { label: '积分', code: '$\\int_{a}^{b} f(x)\\,dx$' },
  { label: '求和', code: '$\\sum_{n=1}^{\\infty}$' },
  { label: '上下标', code: '$x_{n}^{2}$' },
  { label: '偏导', code: '$\\frac{\\partial z}{\\partial x}$' },
  { label: '正态', code: '$N(\\mu,\\sigma^2)$' },
];

export const CustomCardModal: React.FC<CustomCardModalProps> = ({
  open,
  editingPoint = null,
  defaultChapter,
  defaultGroupId = null,
  onClose,
}) => {
  const {
    bank,
    confuseGroups,
    createCustomPoint,
    updateCustomPoint,
  } = useAppStore();

  const availableChapters = useMemo(() => {
    const existing = Array.from(new Set(bank.items.map((x) => x.chapter)));
    if (!existing.includes(CUSTOM_CHAPTER_DEFAULT)) {
      existing.push(CUSTOM_CHAPTER_DEFAULT);
    }
    return existing;
  }, [bank.items]);

  const [kind, setKind] = useState<QuestionKind>('cloze');
  const [chapter, setChapter] = useState(CUSTOM_CHAPTER_DEFAULT);
  const [topic, setTopic] = useState('');
  const [markedContent, setMarkedContent] = useState('');
  const [qaAnswerText, setQaAnswerText] = useState('');
  const [examTip, setExamTip] = useState('');
  const [options, setOptions] = useState<ChoiceOption[]>([
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ]);
  const [correctAnswers, setCorrectAnswers] = useState<string[]>(['A']);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [showMathBar, setShowMathBar] = useState(false);
  const [error, setError] = useState('');

  const contentRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setShowMathBar(false);
    if (editingPoint) {
      const isChoice = editingPoint.kind === 'choice';
      const isQa = editingPoint.kind === 'qa';
      setKind(isChoice ? 'choice' : isQa ? 'qa' : 'cloze');
      setChapter(editingPoint.chapter || CUSTOM_CHAPTER_DEFAULT);
      setTopic(editingPoint.topic || '');
      setMarkedContent(
        isChoice || isQa
          ? editingPoint.content
          : formatBlanksToMarkedContent(editingPoint.content, editingPoint.blanks || [])
      );
      setQaAnswerText(isQa ? (editingPoint.answerPoints || []).join('\n') : '');
      setExamTip(editingPoint.examTip || '');
      if (isChoice && editingPoint.options && editingPoint.options.length >= 2) {
        setOptions(editingPoint.options.map((o) => ({ ...o })));
        setCorrectAnswers([...(editingPoint.correctAnswers || ['A'])]);
      } else {
        setOptions([
          { key: 'A', text: '' },
          { key: 'B', text: '' },
          { key: 'C', text: '' },
          { key: 'D', text: '' },
        ]);
        setCorrectAnswers(['A']);
      }
      const joinedIds = confuseGroups
        .filter((g) => g.pointIds.includes(editingPoint.id))
        .map((g) => g.id);
      setSelectedGroupIds(joinedIds);
    } else {
      setKind('cloze');
      const initCh =
        defaultChapter && defaultChapter !== '全部'
          ? defaultChapter
          : CUSTOM_CHAPTER_DEFAULT;
      setChapter(initCh);
      setTopic('');
      setMarkedContent('');
      setQaAnswerText('');
      setExamTip('');
      setOptions([
        { key: 'A', text: '' },
        { key: 'B', text: '' },
        { key: 'C', text: '' },
        { key: 'D', text: '' },
      ]);
      setCorrectAnswers(['A']);
      setSelectedGroupIds(defaultGroupId ? [defaultGroupId] : []);
    }
  }, [open, editingPoint, defaultChapter, defaultGroupId, confuseGroups]);

  const parsedCloze = useMemo(
    () => parseMarkedContentToBlanks(markedContent),
    [markedContent]
  );

  if (!open) return null;

  const insertAtCursor = (snippet: string) => {
    const el = contentRef.current;
    if (!el) {
      setMarkedContent((prev) => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? markedContent.length;
    const end = el.selectionEnd ?? markedContent.length;
    const next = markedContent.slice(0, start) + snippet + markedContent.slice(end);
    setMarkedContent(next);
    window.setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 20);
  };

  const handleWrapSelectionAsBlank = () => {
    const el = contentRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end <= start) {
      setError('请先在正文框里选中想要挖空的文字，再点「把选中词设为挖空」');
      return;
    }
    const selected = markedContent.slice(start, end);
    if (selected.includes('【') || selected.includes('】')) {
      setError('选区中已包含挖空括号，请重新选择纯正文或公式片段');
      return;
    }
    const trimmed = selected.trim();
    if (!trimmed) return;
    const leadSpaces = selected.slice(0, selected.indexOf(trimmed));
    const trailSpaces = selected.slice(selected.indexOf(trimmed) + trimmed.length);
    const wrapped = `${leadSpaces}【${trimmed}】${trailSpaces}`;
    const next = markedContent.slice(0, start) + wrapped + markedContent.slice(end);
    setMarkedContent(next);
    setError('');
  };

  const toggleGroup = (gid: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(gid) ? prev.filter((x) => x !== gid) : [...prev, gid]
    );
  };

  const toggleCorrectKey = (key: string) => {
    setCorrectAnswers((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key].sort();
    });
  };

  const handleAddOption = () => {
    if (options.length >= OPTION_KEYS.length) return;
    setOptions((prev) => [...prev, { key: OPTION_KEYS[prev.length], text: '' }]);
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length <= 2) return;
    const removedKey = options[idx].key;
    const rest = options
      .filter((_, i) => i !== idx)
      .map((o, i) => ({ ...o, key: OPTION_KEYS[i] }));
    setOptions(rest);
    setCorrectAnswers((prev) => {
      const next = prev.filter((k) => k !== removedKey && rest.some((r) => r.key === k));
      return next.length > 0 ? next : [rest[0].key];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanChapter = chapter.trim() || CUSTOM_CHAPTER_DEFAULT;
    const cleanTopic = topic.trim() || '我的自建卡';
    const cleanSection = cleanChapter === CUSTOM_CHAPTER_DEFAULT ? '零散笔记' : '自建补充';

    if (kind === 'qa') {
      const question = markedContent.trim();
      if (question.length < 2) {
        setError('请先填写面试问题');
        return;
      }
      const points = qaAnswerText
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:\d+[.、)）]|[-•·])\s*/, '').trim())
        .filter(Boolean);
      if (points.length === 0) {
        setError('请至少填写 1 条参考答案（每行 1 个要点）');
        return;
      }
      if (editingPoint) {
        updateCustomPoint(editingPoint.id, {
          chapter: cleanChapter,
          section: editingPoint.section || cleanSection,
          topic: cleanTopic,
          title: cleanTopic,
          content: question,
          kind: 'qa',
          answerPoints: points,
          examTip,
          groupIds: selectedGroupIds,
        });
      } else {
        createCustomPoint({
          chapter: cleanChapter,
          section: cleanSection,
          topic: cleanTopic,
          title: cleanTopic,
          content: question,
          kind: 'qa',
          answerPoints: points,
          examTip,
          groupIds: selectedGroupIds,
        });
      }
      onClose();
      return;
    }

    if (kind === 'choice') {
      const stem = markedContent.trim();
      if (stem.length < 2) {
        setError('请填写选择题题干');
        return;
      }
      const validOpts = options
        .map((o) => ({ key: o.key, text: o.text.trim() }))
        .filter((o) => Boolean(o.text));
      if (validOpts.length < 2) {
        setError('请至少填写 2 个非空选项');
        return;
      }
      const validAns = correctAnswers.filter((k) => validOpts.some((o) => o.key === k));
      if (validAns.length === 0) {
        setError('请至少勾选 1 个正确答案');
        return;
      }

      if (editingPoint) {
        updateCustomPoint(editingPoint.id, {
          chapter: cleanChapter,
          section: editingPoint.section || cleanSection,
          topic: cleanTopic,
          title: cleanTopic,
          content: stem,
          kind: 'choice',
          options: validOpts,
          correctAnswers: validAns,
          examTip,
          groupIds: selectedGroupIds,
        });
      } else {
        createCustomPoint({
          chapter: cleanChapter,
          section: cleanSection,
          topic: cleanTopic,
          title: cleanTopic,
          content: stem,
          kind: 'choice',
          options: validOpts,
          correctAnswers: validAns,
          examTip,
          groupIds: selectedGroupIds,
        });
      }
      onClose();
      return;
    }

    // 挖空背诵卡模式
    const { content, blanks: rawBlanks } = parsedCloze;
    if (content.length < 4) {
      setError('请先填写完整的知识点正文（至少 4 个字）');
      return;
    }
    const dollarCnt = (content.match(/\$/g) || []).length;
    if (dollarCnt % 2 !== 0) {
      setError('正文中的数学公式 $ 符号没有成对闭合，请检查后再保存');
      return;
    }

    let finalBlanks: ClozeSpan[];
    if (rawBlanks.length > 0) {
      for (const b of rawBlanks) {
        if (((b.text.match(/\$/g) || []).length) % 2 !== 0) {
          setError(`挖空「${b.text}」切到了半个公式，请把完整的 $...$ 一起放进【】里`);
          return;
        }
      }
      finalBlanks = rawBlanks.map((b) => ({
        start: b.start,
        end: b.end,
        text: b.text,
        category: '核心概念',
        weight: 3,
        distractors: buildDistractorsForBlank(
          b.text,
          { chapter: cleanChapter, section: cleanSection, content },
          bank.items,
          editingPoint?.blanks
        ),
      }));
    } else {
      finalBlanks = autoGenerateFallbackBlanks(
        content,
        { chapter: cleanChapter, section: cleanSection },
        bank.items
      );
    }

    if (editingPoint) {
      updateCustomPoint(editingPoint.id, {
        chapter: cleanChapter,
        section: editingPoint.section || cleanSection,
        topic: cleanTopic,
        title: cleanTopic,
        content,
        kind: 'cloze',
        blanks: finalBlanks,
        examTip,
        groupIds: selectedGroupIds,
      });
    } else {
      createCustomPoint({
        chapter: cleanChapter,
        section: cleanSection,
        topic: cleanTopic,
        title: cleanTopic,
        content,
        kind: 'cloze',
        blanks: finalBlanks,
        examTip,
        groupIds: selectedGroupIds,
      });
    }
    onClose();
  };

  const renderClozePreview = () => {
    const { content, blanks } = parsedCloze;
    if (!content) {
      return <span className="text-[#BBA798]">输入正文后这里实时预览最终卡片与公式效果…</span>;
    }
    if (blanks.length === 0) {
      return <MathText text={content} />;
    }
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    blanks.forEach((b, idx) => {
      if (b.start > cursor) {
        parts.push(
          <span key={`t-${idx}`}>
            <MathText text={content.slice(cursor, b.start)} />
          </span>
        );
      }
      parts.push(
        <mark
          key={`b-${idx}`}
          className="rounded-md bg-[#FFF0C8] px-1 py-0.5 text-[#7A4400] font-extrabold"
        >
          <MathText text={content.slice(b.start, b.end)} compact />
        </mark>
      );
      cursor = b.end;
    });
    if (cursor < content.length) {
      parts.push(
        <span key="tail">
          <MathText text={content.slice(cursor)} />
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
          <h2 className="text-base font-extrabold text-[#433226]">
            {editingPoint ? '编辑自建卡片' : '手动新建背诵卡片'}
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

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          {/* 题型切换 */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] p-1">
            {(
              [
                { key: 'cloze', label: '挖空背诵卡' },
                { key: 'choice', label: '单选 / 多选题' },
                { key: 'qa', label: '问答题' },
              ] as Array<{ key: QuestionKind; label: string }>
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setKind(t.key);
                  setError('');
                }}
                className={`rounded-xl py-2 text-xs font-extrabold transition-all cursor-pointer ${
                  kind === t.key
                    ? 'bg-white text-[var(--primary-dark)] shadow-sm ring-1 ring-[var(--border-soft)]'
                    : 'text-[#836C5B]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* 归属章节 + 专题标签 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-xs font-extrabold text-[#6E5949]">归属维度（章节）</label>
              <select
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-bold text-[#433226] focus:border-[var(--primary)] focus:outline-none"
              >
                {availableChapters.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch.replace(/^第[一二三四五六七八九十百\d]+章\s*/, '')}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-extrabold text-[#6E5949]">
                卡片标签（选填）
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="例如：高数错题 / 马原零散点"
                maxLength={24}
                className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3 py-2 text-xs font-bold text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
          </div>

          {/* 直接加入文件夹（易混对比组） */}
          {confuseGroups.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-xs font-extrabold text-[#6E5949]">
                <FolderPlus className="h-3.5 w-3.5 text-[#7B52E6]" />
                <span>同时加入文件夹（选填）</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {confuseGroups.map((g) => {
                  const active = selectedGroupIds.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleGroup(g.id)}
                      className={`inline-flex items-center gap-1 rounded-xl border-[1.5px] px-2.5 py-1 text-[11px] font-extrabold cursor-pointer ${
                        active
                          ? 'border-[#7B52E6] bg-[#7B52E6] text-white'
                          : 'border-[#D9CCF8] bg-[#F8F5FF] text-[#5E38C4]'
                      }`}
                    >
                      {active ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {g.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 卡片正文 + 快捷设空 & 数学公式按钮 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-extrabold text-[#6E5949]">
                {kind === 'choice' ? '选择题题干 *' : kind === 'qa' ? '问答题题目 *' : '知识点内容 *'}
              </label>
              <div className="flex items-center gap-1.5">
                {kind === 'cloze' && (
                  <button
                    type="button"
                    onClick={handleWrapSelectionAsBlank}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#FFF4D1] border border-[#EBC66E] px-2.5 py-1 text-[11px] font-extrabold text-[#754300] cursor-pointer active:scale-95"
                  >
                    <Scissors className="h-3 w-3" />
                    选中词设为挖空
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowMathBar((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-extrabold cursor-pointer ${
                    showMathBar
                      ? 'border-[#4F92F5] bg-[#EEF5FF] text-[#3272D4]'
                      : 'border-[var(--border-soft)] bg-[var(--bg-cream)] text-[#836C5B]'
                  }`}
                >
                  <Sigma className="h-3 w-3" />
                  公式模板
                </button>
              </div>
            </div>

            {showMathBar && (
              <div className="flex flex-wrap gap-1 rounded-xl bg-[#F5F9FF] border border-[#D4E4FC] p-2">
                {MATH_SNIPPETS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => insertAtCursor(s.code)}
                    className="rounded-lg bg-white border border-[#C7DDFC] px-2 py-1 text-[11px] font-bold text-[#2D5FA8] hover:bg-[#EEF5FF] cursor-pointer"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            <textarea
              ref={contentRef}
              rows={4}
              value={markedContent}
              onChange={(e) => {
                setMarkedContent(e.target.value);
                if (error) setError('');
              }}
              placeholder={
                kind === 'choice'
                  ? '输入刷题遇到的选择题题干，数学公式用 $...$ 包裹'
                  : kind === 'qa'
                    ? '输入面试或简答问题，例如：简述 TCP 三次握手过程，为什么不是两次？'
                    : '粘贴或输入零散考点，用【】包住想挖空的地方（也可选中文字点上方「选中词设为挖空」；留空不标则保存时自动提空），公式用 $...$ 包裹'
              }
              className="w-full rounded-2xl border-[1.5px] border-[var(--border-soft)] bg-white px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-[#433226] placeholder:text-[#BBA798] focus:border-[var(--primary)] focus:outline-none"
            />

            {/* 实时预览（支持 KaTeX 与黄色挖空预览） */}
            <div className="rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] px-3 py-2 space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-[#9A8574]">
                <span>实时预览</span>
                {kind === 'cloze' && (
                  <span>
                    {parsedCloze.blanks.length > 0
                      ? `已标 ${parsedCloze.blanks.length} 处挖空`
                      : '未手标【】，保存时自动提空'}
                  </span>
                )}
              </div>
              <div className="text-xs leading-[1.9] text-[#433226] font-medium break-words">
                {kind === 'choice' || kind === 'qa' ? (
                  markedContent.trim() ? (
                    <MathText text={markedContent} />
                  ) : (
                    <span className="text-[#BBA798]">
                      {kind === 'qa' ? '输入问题后这里实时预览…' : '输入题干后这里实时预览…'}
                    </span>
                  )
                ) : (
                  renderClozePreview()
                )}
              </div>
            </div>
          </div>

          {/* 问答题参考答案编辑区（每行一条分点） */}
          {kind === 'qa' && (
            <div className="space-y-1.5 rounded-2xl bg-[#FAF8FF] border border-[#DFD2FA] p-3">
              <label className="block text-xs font-extrabold text-[#5E38C4]">
                分点参考答案 *（每行写 1 个要点，展示时自动编号）
              </label>
              <textarea
                rows={5}
                value={qaAnswerText}
                onChange={(e) => {
                  setQaAnswerText(e.target.value);
                  if (error) setError('');
                }}
                placeholder={'每行输入 1 个答题要点，例如：\n先一句话说清概念定义...\n接着分点说明核心原理或区别...\n最后结合实际场景举个例子...'}
                className="w-full rounded-xl border border-[#DFD2FA] bg-white px-3 py-2 text-xs font-semibold leading-relaxed text-[#433226] placeholder:text-[#A998CC] focus:border-[#7B52E6] focus:outline-none"
              />
            </div>
          )}

          {/* 选择题选项编辑区 */}
          {kind === 'choice' && (
            <div className="space-y-2 rounded-2xl bg-[var(--bg-cream)] border border-[var(--border-soft)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#6E5949]">
                  选项设置（点左侧字母勾选正确答案，支持多选）
                </span>
                <span className="text-[11px] font-extrabold text-[#259164]">
                  答：{correctAnswers.join('')}
                </span>
              </div>
              <div className="space-y-1.5">
                {options.map((opt, idx) => {
                  const isAns = correctAnswers.includes(opt.key);
                  return (
                    <div key={opt.key} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleCorrectKey(opt.key)}
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold cursor-pointer ${
                          isAns
                            ? 'bg-[#34B37E] text-white shadow-xs'
                            : 'bg-white border border-[var(--border-soft)] text-[#836C5B]'
                        }`}
                        title="点击切换是否为正确答案"
                      >
                        {opt.key}
                      </button>
                      <input
                        type="text"
                        value={opt.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOptions((prev) =>
                            prev.map((o, i) => (i === idx ? { ...o, text: val } : o))
                          );
                          if (error) setError('');
                        }}
                        placeholder={`选项 ${opt.key} 内容（支持 $...$ 公式）`}
                        className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#433226] focus:border-[var(--primary)] focus:outline-none"
                      />
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveOption(idx)}
                          className="rounded-lg p-1.5 text-[#B49A86] hover:text-[#E54865] cursor-pointer"
                          aria-label="删除选项"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {options.length < OPTION_KEYS.length && (
                <button
                  type="button"
                  onClick={handleAddOption}
                  className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[var(--primary-dark)] cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  增加选项 {OPTION_KEYS[options.length]}
                </button>
              )}
            </div>
          )}

          {/* 考点解析 / 速记口诀 */}
          <div className="space-y-1">
            <label className="block text-xs font-extrabold text-[#6E5949]">
              考点解析 / 记忆口诀（选填）
            </label>
            <textarea
              rows={2}
              value={examTip}
              onChange={(e) => setExamTip(e.target.value)}
              placeholder="写下易错坑点、解题步骤或口诀（同样支持 $...$ 公式）"
              maxLength={240}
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
              {editingPoint ? '保存修改' : '保存卡片'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
