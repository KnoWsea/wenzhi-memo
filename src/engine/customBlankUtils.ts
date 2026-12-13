import type { ClozeSpan, KnowledgePoint } from '../types';
import { containsMathSyntax } from '../components/MathText';

export const CUSTOM_CHAPTER_DEFAULT = '自建卡片';

export interface TextRangeCandidate {
  start: number;
  end: number;
  text: string;
  isMath: boolean;
}

export interface InteractivePickerToken {
  type: 'blank' | 'token' | 'punct';
  start: number;
  end: number;
  text: string;
  isMath?: boolean;
  blank?: ClozeSpan;
}

const MATH_RANGE_RE = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g;

/** 语义完整的时间/周年/百分比/数量/会议届次/条款等原子短语 */
const ATOMIC_TERM_RE =
  /(?:公元前?\d+年(?:\d{1,2}月(?:\d{1,2}日)?)?|\d{4}年(?:\d{1,2}月(?:\d{1,2}日)?)?|\d{1,2}月\d{1,2}日|(?:中共|党的)?[一二三四五六七八九十]+届[一二三四五六七八九十]+中全会|(?:中共|党的)[一二三四五六七八九十]+大|第[一二三四五六七八九十百千万\d]+(?:届|次|条|款|章|节|步|位|编)|\d+(?:\.\d+)?(?:%|‰|周年|个月|小时|分钟|公里|千米|万|亿|倍|次|届|条|款|项|类|个|种|年|天|日))/g;

const PUNCT_ONLY_RE =
  /^[\s，。；：:、！？!?,.;“”‘’"'《》〈〉「」『』（）()【】[\]—…·~～]+$/;

interface SegmenterLike {
  segment(input: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }>;
}

let cachedZhWordSegmenter: SegmenterLike | null | undefined;

function getZhWordSegmenter(): SegmenterLike | null {
  if (cachedZhWordSegmenter !== undefined) return cachedZhWordSegmenter;
  try {
    const intlAny = Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity: 'grapheme' | 'word' | 'sentence' }
      ) => SegmenterLike;
    };
    if (typeof intlAny?.Segmenter === 'function') {
      cachedZhWordSegmenter = new intlAny.Segmenter('zh-CN', { granularity: 'word' });
    } else {
      cachedZhWordSegmenter = null;
    }
  } catch {
    cachedZhWordSegmenter = null;
  }
  return cachedZhWordSegmenter;
}

function segmentPlainTextWords(
  text: string
): Array<{ segment: string; index: number; isWordLike: boolean }> {
  const seg = getZhWordSegmenter();
  if (seg) {
    const out: Array<{ segment: string; index: number; isWordLike: boolean }> = [];
    for (const item of seg.segment(text)) {
      out.push({
        segment: item.segment,
        index: item.index,
        isWordLike: Boolean(item.isWordLike),
      });
    }
    return out;
  }
  // 极旧环境兜底：连续英文/数字为一块，其余按字符拆
  const out: Array<{ segment: string; index: number; isWordLike: boolean }> = [];
  const re = /[A-Za-z0-9_]+|[\s\S]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const piece = m[0];
    out.push({
      segment: piece,
      index: m.index,
      isWordLike: !PUNCT_ONLY_RE.test(piece),
    });
  }
  return out;
}

/** 扫描文本中全部完整 LaTeX 公式区间 */
export function findMathRanges(content: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  if (!content.includes('$')) return ranges;
  MATH_RANGE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MATH_RANGE_RE.exec(content)) !== null) {
    ranges.push({ start: m.index, end: m.index + m[0].length });
  }
  return ranges;
}

/**
 * 将正文切分为可供前端「点词连选」的交互 token 列表：
 * - 已有挖空保留为可点击移除的 blank 块
 * - LaTeX 公式块在任何模式下均保持原子不可拆
 * - `word` 模式下先保护完整日期/周年/数量/届次，再用原生中文分词（Intl.Segmenter）自然分词，绝不拦腰截断词语
 * - `char` 模式下按单字切分（公式仍保持完整），方便微调单字边界
 */
export function tokenizeContentForBlankPicker(
  content: string,
  blanks: ClozeSpan[],
  mode: 'word' | 'char' = 'word'
): InteractivePickerToken[] {
  const tokens: InteractivePickerToken[] = [];
  const sortedBlanks = [...(blanks || [])]
    .filter((b) => b.start >= 0 && b.end <= content.length && b.start < b.end)
    .sort((a, b) => a.start - b.start);

  const mathRanges = findMathRanges(content);

  const emitGap = (gapStart: number, gapEnd: number) => {
    if (gapStart >= gapEnd) return;

    // 1. 收集当前未挖空区段内的原子保护区间（公式 + word 模式下的完整日期/数量/届次）
    const atomicSpans: Array<{ start: number; end: number; isMath: boolean }> = [];
    for (const mr of mathRanges) {
      if (mr.start >= gapStart && mr.end <= gapEnd) {
        atomicSpans.push({ start: mr.start, end: mr.end, isMath: true });
      }
    }

    if (mode === 'word') {
      const gapText = content.slice(gapStart, gapEnd);
      ATOMIC_TERM_RE.lastIndex = 0;
      let am: RegExpExecArray | null;
      while ((am = ATOMIC_TERM_RE.exec(gapText)) !== null) {
        const s = gapStart + am.index;
        const e = s + am[0].length;
        const overlapsExisting = atomicSpans.some((sp) => !(e <= sp.start || s >= sp.end));
        if (!overlapsExisting) {
          atomicSpans.push({ start: s, end: e, isMath: false });
        }
      }
    }

    atomicSpans.sort((a, b) => a.start - b.start);

    const emitPlainSubGap = (subStart: number, subEnd: number) => {
      if (subStart >= subEnd) return;
      const subText = content.slice(subStart, subEnd);
      if (mode === 'char') {
        let offset = 0;
        for (const ch of Array.from(subText)) {
          const s = subStart + offset;
          const e = s + ch.length;
          offset += ch.length;
          tokens.push({
            type: PUNCT_ONLY_RE.test(ch) ? 'punct' : 'token',
            start: s,
            end: e,
            text: ch,
            isMath: false,
          });
        }
        return;
      }

      const pieces = segmentPlainTextWords(subText);
      for (const p of pieces) {
        const s = subStart + p.index;
        const e = s + p.segment.length;
        const isPunct = PUNCT_ONLY_RE.test(p.segment) || (!p.isWordLike && /^[\s\p{P}]+$/u.test(p.segment));
        tokens.push({
          type: isPunct ? 'punct' : 'token',
          start: s,
          end: e,
          text: p.segment,
          isMath: false,
        });
      }
    };

    let subCursor = gapStart;
    for (const sp of atomicSpans) {
      if (sp.start < subCursor) continue;
      if (sp.start > subCursor) {
        emitPlainSubGap(subCursor, sp.start);
      }
      tokens.push({
        type: 'token',
        start: sp.start,
        end: sp.end,
        text: content.slice(sp.start, sp.end),
        isMath: sp.isMath,
      });
      subCursor = sp.end;
    }
    if (subCursor < gapEnd) {
      emitPlainSubGap(subCursor, gapEnd);
    }
  };

  let cursor = 0;
  for (const b of sortedBlanks) {
    if (b.start < cursor) continue;
    if (b.start > cursor) {
      emitGap(cursor, b.start);
    }
    tokens.push({
      type: 'blank',
      start: b.start,
      end: b.end,
      text: content.slice(b.start, b.end),
      isMath: containsMathSyntax(b.text),
      blank: b,
    });
    cursor = b.end;
  }
  if (cursor < content.length) {
    emitGap(cursor, content.length);
  }

  return tokens;
}

/**
 * 将用户选区对齐到安全边界：
 * - 去掉首尾空白及无意义的纯标点
 * - 若选区切入某个 `$...$` 公式内部，自动扩展覆盖整个公式，保证 KaTeX 渲染永远不破损
 */
export function alignSelectionToMathSafeRange(
  content: string,
  rawStart: number,
  rawEnd: number
): { start: number; end: number; text: string } | null {
  let start = Math.max(0, Math.min(rawStart, rawEnd));
  let end = Math.min(content.length, Math.max(rawStart, rawEnd));
  if (start >= end) return null;

  // 先收紧首尾空白
  while (start < end && /\s/.test(content[start])) start++;
  while (end > start && /\s/.test(content[end - 1])) end--;
  if (start >= end) return null;

  // 若选区两端碰到公式内部，则向外扩展到完整公式边界
  const mathRanges = findMathRanges(content);
  for (const mr of mathRanges) {
    if (start > mr.start && start < mr.end) {
      start = mr.start;
    }
    if (end > mr.start && end < mr.end) {
      end = mr.end;
    }
  }

  // 若不是公式，去掉首尾中文/英文纯标点
  const isAtMathStart = mathRanges.some((mr) => mr.start === start);
  const isAtMathEnd = mathRanges.some((mr) => mr.end === end);
  if (!isAtMathStart) {
    while (start < end && /[，。；：:、！？!?,.;\s]/.test(content[start])) start++;
  }
  if (!isAtMathEnd) {
    while (end > start && /[，。；：:、！？!?,.;\s]/.test(content[end - 1])) end--;
  }

  if (start >= end) return null;
  const text = content.slice(start, end);
  // 校验公式定界符平衡
  const dollarCount = (text.match(/\$/g) || []).length;
  if (dollarCount % 2 !== 0) return null;
  return { start, end, text };
}

/**
 * 从正文中提取 100% 语义完整的高价值快捷候选（绝不生硬截断词语）：
 * 1. 题目原有默认挖空（方便删掉后一键找回）
 * 2. 全部完整 LaTeX 公式块
 * 3. 完整日期 / 周年 / 百分比 / 数量 / 会议届次 / 条款等原子短语
 * 4. 书名号《...》与引号“...”/「...」内专有名词
 * 其余任意正文词由上方「点词连选（按词选 / 按字选）」精准点选。
 */
export function extractQuickBlankCandidates(
  content: string,
  originalBlanks?: ClozeSpan[]
): TextRangeCandidate[] {
  const results: TextRangeCandidate[] = [];
  const seen = new Set<string>();
  const mathRanges = findMathRanges(content);

  const overlapsMath = (s: number, e: number) =>
    mathRanges.some((mr) => !(e <= mr.start || s >= mr.end));

  const pushUnique = (start: number, end: number, isMath: boolean, allowSingleChar = false) => {
    const aligned = alignSelectionToMathSafeRange(content, start, end);
    if (!aligned) return;
    if (!isMath && !allowSingleChar && aligned.text.length < 2) return;
    if (aligned.text.length > 48) return;
    const key = `${aligned.start}:${aligned.end}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ ...aligned, isMath });
  };

  // 1. 原题默认挖空（100% 语义准确，方便删掉后随时一键恢复）
  const origRanges: Array<{ start: number; end: number }> = [];
  for (const ob of originalBlanks || []) {
    if (ob.start >= 0 && ob.end <= content.length && ob.start < ob.end) {
      pushUnique(ob.start, ob.end, containsMathSyntax(ob.text), true);
      origRanges.push({ start: ob.start, end: ob.end });
    }
  }

  const isRedundantWithOriginal = (s: number, e: number) =>
    origRanges.some(
      (or) =>
        (s >= or.start && e <= or.end) ||
        (or.start >= s && or.end <= e && e - s - (or.end - or.start) <= 2)
    );

  // 2. 全部完整 LaTeX 公式块
  for (const mr of mathRanges) {
    const raw = content.slice(mr.start, mr.end);
    const inner = raw.replace(/^\$\$?|\$\$?$/g, '').trim();
    if (inner.length >= 1) {
      pushUnique(mr.start, mr.end, true);
    }
  }

  // 3. 完整日期 / 周年 / 百分比 / 数量 / 会议届次 / 条款
  ATOMIC_TERM_RE.lastIndex = 0;
  let am: RegExpExecArray | null;
  while ((am = ATOMIC_TERM_RE.exec(content)) !== null) {
    const s = am.index;
    const e = s + am[0].length;
    if (overlapsMath(s, e) || isRedundantWithOriginal(s, e)) continue;
    pushUnique(s, e, false);
  }

  // 4. 书名号（保留书名号）与引号/直角引号（提取内部专有名词）
  const bookRe = /《[^《》\n]{2,24}》/g;
  let bm: RegExpExecArray | null;
  while ((bm = bookRe.exec(content)) !== null) {
    const s = bm.index;
    const e = s + bm[0].length;
    if (overlapsMath(s, e) || isRedundantWithOriginal(s, e)) continue;
    pushUnique(s, e, false);
  }

  const quoteRe = /“([^“”\n]{2,18})”|「([^「」\n]{2,18})」/g;
  let qm: RegExpExecArray | null;
  while ((qm = quoteRe.exec(content)) !== null) {
    const inner = qm[1] || qm[2] || '';
    if (!inner || inner.includes('$')) continue;
    const s = qm.index + 1;
    const e = s + inner.length;
    if (overlapsMath(s, e) || isRedundantWithOriginal(s, e)) continue;
    pushUnique(s, e, false);
  }

  results.sort((a, b) => a.start - b.start);
  return results.slice(0, 24);
}

/**
 * 为手动新增的挖空词智能配齐 3 个高匹配干扰词，确保「点选」模式立即可用
 */
export function buildDistractorsForBlank(
  text: string,
  point: { chapter: string; section: string; content: string },
  allPoints: KnowledgePoint[],
  originalBlanks?: ClozeSpan[],
  existingDistractors?: string[]
): string[] {
  const chosen: string[] = [];
  const seen = new Set<string>([text]);

  const tryAdd = (w: string) => {
    const cleaned = w.trim();
    if (!cleaned || seen.has(cleaned)) return;
    if (point.content.includes(cleaned)) return;
    seen.add(cleaned);
    chosen.push(cleaned);
  };

  // 1. 优先沿用原已有干扰词
  for (const d of existingDistractors || []) tryAdd(d);
  const origMatch = (originalBlanks || []).find((b) => b.text === text);
  if (origMatch) {
    for (const d of origMatch.distractors || []) tryAdd(d);
  }
  if (chosen.length >= 3) return chosen.slice(0, 3);

  const targetIsMath = containsMathSyntax(text);
  const targetLen = text.length;

  // 2. 分层池：同小节 → 同章节 → 全库，优先匹配同类型（公式配公式 / 中文配中文）且长度相近
  const tiers: KnowledgePoint[][] = [
    allPoints.filter((p) => p.chapter === point.chapter && p.section === point.section),
    allPoints.filter((p) => p.chapter === point.chapter && p.section !== point.section),
    allPoints.filter((p) => p.chapter !== point.chapter),
  ];

  for (const tier of tiers) {
    if (chosen.length >= 3) break;
    const pool: Array<{ word: string; score: number }> = [];
    for (const pt of tier) {
      for (const b of pt.blanks || []) {
        if (!b.text || seen.has(b.text) || point.content.includes(b.text)) continue;
        const isMath = containsMathSyntax(b.text);
        if (isMath !== targetIsMath) continue;
        const lenDiff = Math.abs(b.text.length - targetLen);
        pool.push({ word: b.text, score: lenDiff });
      }
    }
    pool.sort((a, b) => a.score - b.score);
    for (const item of pool) {
      tryAdd(item.word);
      if (chosen.length >= 3) break;
    }
  }

  // 3. 极端兜底（例如全库首个自定义极短词）
  const fallbackPool = targetIsMath
    ? ['$0$', '$1$', '$-1$', '$\\infty$']
    : ['不一定成立', '互为充分条件', '仅在特殊情况成立', '与题干相反'];
  for (const fb of fallbackPool) {
    if (chosen.length >= 3) break;
    tryAdd(fb);
  }

  return chosen.slice(0, 3);
}

/**
 * 将带 `【挖空词】` 标记的文本解析为干净正文 + 精确挖空偏移数组（用于新建/编辑自建卡片）
 */
export function parseMarkedContentToBlanks(rawMarked: string): {
  content: string;
  blanks: Array<{ start: number; end: number; text: string }>;
} {
  let content = '';
  const blanks: Array<{ start: number; end: number; text: string }> = [];
  const re = /【([^【】\n]+?)】/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(rawMarked)) !== null) {
    content += rawMarked.slice(lastIdx, m.index);
    const inner = m[1].trim();
    if (inner) {
      const start = content.length;
      content += inner;
      const end = content.length;
      blanks.push({ start, end, text: inner });
    }
    lastIdx = m.index + m[0].length;
  }
  content += rawMarked.slice(lastIdx);

  return { content: content.trim(), blanks };
}

/** 将现有正文 + blanks 反向还原为带 `【...】` 标记的编辑文本 */
export function formatBlanksToMarkedContent(content: string, blanks: ClozeSpan[]): string {
  if (!blanks || blanks.length === 0) return content;
  const sorted = [...blanks].sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const b of sorted) {
    if (b.start < cursor || b.end > content.length || b.start >= b.end) continue;
    out += content.slice(cursor, b.start);
    out += `【${content.slice(b.start, b.end)}】`;
    cursor = b.end;
  }
  out += content.slice(cursor);
  return out;
}

/** 若自建挖空卡未手动用 `【...】` 标记，自动生成 1~3 个初始挖空（后续可随时改空） */
export function autoGenerateFallbackBlanks(
  content: string,
  pointMeta: { chapter: string; section: string },
  allPoints: KnowledgePoint[]
): ClozeSpan[] {
  const cands = extractQuickBlankCandidates(content);
  const picked: TextRangeCandidate[] = [];
  for (const c of cands) {
    if (picked.length >= 3) break;
    if (picked.some((p) => !(c.end <= p.start || c.start >= p.end))) continue;
    picked.push(c);
  }
  if (picked.length === 0 && content.length >= 2) {
    // 兜底：使用自然词切分挑选 1~2 个完整长词，绝不拦腰切字
    const words = segmentPlainTextWords(content)
      .filter((w) => w.isWordLike && w.segment.length >= 2 && !PUNCT_ONLY_RE.test(w.segment))
      .sort((a, b) => b.segment.length - a.segment.length);
    for (const w of words) {
      if (picked.length >= 2) break;
      const aligned = alignSelectionToMathSafeRange(content, w.index, w.index + w.segment.length);
      if (!aligned) continue;
      if (picked.some((p) => !(aligned.end <= p.start || aligned.start >= p.end))) continue;
      picked.push({ ...aligned, isMath: containsMathSyntax(aligned.text) });
    }
    if (picked.length === 0) {
      const aligned = alignSelectionToMathSafeRange(content, 0, Math.min(content.length, 4));
      if (aligned) {
        picked.push({ ...aligned, isMath: containsMathSyntax(aligned.text) });
      }
    }
  }
  return picked
    .sort((a, b) => a.start - b.start)
    .map((p) => ({
      start: p.start,
      end: p.end,
      text: p.text,
      category: '核心概念',
      weight: 3,
      distractors: buildDistractorsForBlank(
        p.text,
        { ...pointMeta, content },
        allPoints
      ),
    }));
}
