import type { ClozeDensity, ClozeSpan, KnowledgePoint } from '../types';

export interface ActiveBlank {
  blankIndex: number;
  span: ClozeSpan;
}

export type ContentSegment =
  | { type: 'text'; text: string }
  | { type: 'blank'; blankIndex: number; span: ClozeSpan };

export interface GeneratedClozeExercise {
  point: KnowledgePoint;
  activeBlanks: ActiveBlank[];
  segments: ContentSegment[];
  signature: string;
  /** 点选模式下的候选词池（正确答案 + 高质量真题易混干扰词，已打乱） */
  optionChips: string[];
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * 计算本次应挖空的数量（根据难度偏好与候选数）
 */
function pickTargetBlankCount(totalCandidates: number, density: ClozeDensity): number {
  if (totalCandidates <= 1) return totalCandidates;
  if (density === 'light') {
    return totalCandidates >= 3 ? (Math.random() < 0.65 ? 1 : 2) : 1;
  }
  if (density === 'hard') {
    return Math.min(totalCandidates, Math.max(2, Math.ceil(totalCandidates * 0.78)));
  }
  // standard: 2~3 空为主；候选只有2个时随机挖1空或2空，确保每次都能变化
  if (totalCandidates === 2) {
    return Math.random() < 0.75 ? 1 : 2;
  }
  if (totalCandidates === 3) {
    return Math.random() < 0.55 ? 2 : 1;
  }
  return Math.min(3, Math.max(2, Math.floor(Math.random() * 2) + 2));
}

/**
 * 加权无放回随机抽样：高频易错词（weight=3）被挖中的概率更高，但每次组合动态变化。
 */
function weightedPickIndices(blanks: ClozeSpan[], count: number): number[] {
  const pool = blanks.map((b, idx) => ({
    idx,
    weight: b.weight === 3 ? 4.2 : b.weight === 2 ? 2.1 : 1.0,
  }));
  const picked: number[] = [];

  for (let k = 0; k < count && pool.length > 0; k++) {
    const totalW = pool.reduce((sum, x) => sum + x.weight, 0);
    let r = Math.random() * totalW;
    let chosenPos = 0;
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].weight;
      if (r <= 0) {
        chosenPos = i;
        break;
      }
    }
    picked.push(pool[chosenPos].idx);
    pool.splice(chosenPos, 1);
  }
  return picked.sort((a, b) => a - b);
}

/**
 * 为知识点生成一次随机挖空题；若提供 previousSignature，会尽力避开与上次完全一致的挖空位置。
 */
export function generateClozeExercise(
  point: KnowledgePoint,
  density: ClozeDensity,
  previousSignature?: string,
  extraTopicPool?: string[]
): GeneratedClozeExercise {
  const candidates = point.blanks ?? [];
  if (candidates.length === 0) {
    return {
      point,
      activeBlanks: [],
      segments: [{ type: 'text', text: point.content }],
      signature: 'none',
      optionChips: [],
    };
  }

  let chosenIndices: number[] = [];
  let signature = '';

  // 最多尝试 8 次，尽量生成与上次不同的随机挖空组合
  for (let attempt = 0; attempt < 8; attempt++) {
    const count = pickTargetBlankCount(candidates.length, density);
    const trial = weightedPickIndices(candidates, count);
    const sig = trial.join(',');
    chosenIndices = trial;
    signature = sig;
    if (!previousSignature || sig !== previousSignature) {
      break;
    }
  }

  // 如果仍然撞车且有多个候选，强制轮换到另一个候选子集
  if (previousSignature && signature === previousSignature && candidates.length >= 2) {
    const prevSet = new Set(previousSignature.split(',').map(Number));
    const alternative = candidates.map((_, i) => i).filter((i) => !prevSet.has(i));
    if (alternative.length > 0) {
      chosenIndices = [alternative[Math.floor(Math.random() * alternative.length)]];
      signature = chosenIndices.join(',');
    } else if (chosenIndices.length > 1) {
      chosenIndices = [chosenIndices[Math.floor(Math.random() * chosenIndices.length)]];
      signature = chosenIndices.join(',');
    }
  }

  const activeBlanks: ActiveBlank[] = chosenIndices.map((spanIdx, blankIndex) => ({
    blankIndex,
    span: candidates[spanIdx],
  }));

  // 切分为渲染片段
  const segments: ContentSegment[] = [];
  let cursor = 0;
  for (const ab of activeBlanks) {
    const { start, end } = ab.span;
    if (start > cursor) {
      segments.push({ type: 'text', text: point.content.slice(cursor, start) });
    }
    segments.push({ type: 'blank', blankIndex: ab.blankIndex, span: ab.span });
    cursor = end;
  }
  if (cursor < point.content.length) {
    segments.push({ type: 'text', text: point.content.slice(cursor) });
  }

  // 构造点选模式词条池：所有正确答案 + 对每个当前挖空位按轮询均衡配齐同类真题干扰项（避免第1个空占满全部干扰位）
  const correctWords = activeBlanks.map((b) => b.span.text);
  const chipSet = new Set<string>(correctWords);
  const targetPoolSize = Math.min(8, Math.max(4, correctWords.length + Math.max(3, activeBlanks.length * 2)));

  const perBlankQueues = activeBlanks.map((ab) => shuffleArray(ab.span.distractors || []));
  for (let round = 0; round < 3 && chipSet.size < targetPoolSize; round++) {
    for (const q of perBlankQueues) {
      if (chipSet.size >= targetPoolSize) break;
      const d = q[round];
      if (d && !chipSet.has(d)) {
        chipSet.add(d);
      }
    }
  }

  // 若干扰词仍略少，从同专题其他挖空词补充
  if (chipSet.size < targetPoolSize && extraTopicPool && extraTopicPool.length > 0) {
    for (const w of shuffleArray(extraTopicPool)) {
      if (chipSet.size >= targetPoolSize) break;
      if (w && !chipSet.has(w) && !point.content.includes(w)) {
        chipSet.add(w);
      }
    }
  }

  return {
    point,
    activeBlanks,
    segments,
    signature,
    optionChips: shuffleArray(Array.from(chipSet)),
  };
}

/**
 * 默写判分标准化（忽略中英文标点、空格、书名号/引号差异，对手机手写打字更友好）
 */
export function normalizeAnswer(raw: string): string {
  return raw
    .trim()
    .replace(/[\s　]/g, '')
    .replace(/[《》“”"'‘’【】\[\]（）()、，。；：:.,;!?！？·—-]/g, '')
    .toLowerCase();
}

export function isBlankAnswerCorrect(userInput: string, expected: string): boolean {
  const a = normalizeAnswer(userInput);
  const b = normalizeAnswer(expected);
  if (!a) return false;
  return a === b;
}
