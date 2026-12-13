import type { ClozeSpan, KnowledgePoint } from '../types';
import { containsMathSyntax } from '../components/MathText';

export const CUSTOM_CHAPTER_DEFAULT = '自建卡片';

export interface TextRangeCandidate {
  start: number;
  end: number;
  text: string;
  isMath: boolean;
}

const MATH_RANGE_RE = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g;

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
 * 从正文中提取可供一键勾选/取消的候选片段（所有公式块 + 引号词 + 关键短语），
 * 让 iPad / 手机用户点一下就能设为挖空，无需费力拖拽选词句柄。
 */
export function extractQuickBlankCandidates(content: string): TextRangeCandidate[] {
  const results: TextRangeCandidate[] = [];
  const seen = new Set<string>();

  const pushUnique = (start: number, end: number, isMath: boolean) => {
    const aligned = alignSelectionToMathSafeRange(content, start, end);
    if (!aligned) return;
    if (!isMath && aligned.text.length < 2) return;
    if (aligned.text.length > 48) return;
    const key = `${aligned.start}:${aligned.end}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ ...aligned, isMath });
  };

  // 1. 全部独立公式块（排除太短的单字母如 $x$ 若正文还有其他更完整公式，但保留 $0$, $1$, $e$ 等常见值）
  const mathRanges = findMathRanges(content);
  for (const mr of mathRanges) {
    const raw = content.slice(mr.start, mr.end);
    const inner = raw.replace(/^\$\$?|\$\$?$/g, '').trim();
    if (inner.length >= 1) {
      pushUnique(mr.start, mr.end, true);
    }
  }

  // 2. 书名号 / 引号 / 括号关键短语
  const quotedRe = /《[^《》]{2,20}》|“[^“”]{2,16}”|「[^「」]{2,16}」/g;
  let qm: RegExpExecArray | null;
  while ((qm = quotedRe.exec(content)) !== null) {
    pushUnique(qm.index, qm.index + qm[0].length, false);
  }

  // 3. 紧跟 “是 / 为 / 称为 / 包括 / 等于 / 即 / ：” 后的关键中文短语（不含公式）
  const phraseRe =
    /(?:是指|称为|叫做|等于|属于|包括|分为|在于|特点是|本质是|核心是|条件是|必须是|就是|是|为|：)([^，。；：:、！？（）()$\n]{2,14})/g;
  let pm: RegExpExecArray | null;
  while ((pm = phraseRe.exec(content)) !== null) {
    const inner = pm[1];
    const idx = pm.index + pm[0].length - inner.length;
    if (!inner.includes('$')) {
      pushUnique(idx, idx + inner.length, false);
    }
  }

  // 4. 若仍较少（如纯中文短句），按顿号/逗号拆出 2~10 字词组作为候选
  if (results.length < 4) {
    const segRe = /[^，。；：:、！？（）()$\n\s]{2,10}/g;
    let sm: RegExpExecArray | null;
    while ((sm = segRe.exec(content)) !== null && results.length < 14) {
      pushUnique(sm.index, sm.index + sm[0].length, false);
    }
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
    const start = Math.floor(content.length / 2);
    const end = Math.min(content.length, start + Math.min(6, Math.max(2, content.length - start)));
    const aligned = alignSelectionToMathSafeRange(content, start, end);
    if (aligned) {
      picked.push({ ...aligned, isMath: containsMathSyntax(aligned.text) });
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
