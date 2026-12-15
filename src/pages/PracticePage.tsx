import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Eye,
  EyeOff,
  GitCompareArrows,
  Lightbulb,
  MessageSquareText,
  Pencil,
  RefreshCw,
  RotateCcw,
  Scissors,
  StickyNote,
  X,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  generateClozeExercise,
  isBlankAnswerCorrect,
  type GeneratedClozeExercise,
} from '../engine/clozeEngine';
import { EBBINGHAUS_STAGES, type ReviewOutcome } from '../engine/ebbinghaus';
import { isPointSnoozed, SNOOZE_OPTIONS } from '../engine/queueBuilder';
import { audioEngine } from '../engine/audioEngine';
import { isAudioFeatureEnabled } from '../engine/updateService';
import { Mascot } from '../components/Mascot';
import { BlankEditorModal } from '../components/BlankEditorModal';
import { QaAnswerEditorModal } from '../components/QaAnswerEditorModal';
import { ConfuseCompareBar, ConfusePickerPanel } from '../components/ConfuseGroupBox';
import { containsMathSyntax, MathText } from '../components/MathText';
import { PointNoteBox } from '../components/PointNoteBox';
import { SpeakButton } from '../components/SpeakButton';
import type { ClozeDensity, KnowledgePoint, PracticeMode } from '../types';
import type { PracticeLaunchConfig } from './HomePage';

interface PracticePageProps {
  config: PracticeLaunchConfig;
  onExit: () => void;
  onGoReview: () => void;
}

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥'];
const MAX_SESSION_RETRIES = 3;
const MAX_DUE_INTERLEAVES = 5;
const WRONG_REQUEUE_GAP = 3;
const FUZZY_REQUEUE_GAP = 5;

interface QueueEntry {
  pointId: string;
  requeueReason?: 'session_retry' | 'due_interleave';
  retryRound?: number;
}

interface CardSnapshot {
  pointId: string;
  density: ClozeDensity;
  exercise: GeneratedClozeExercise | null;
  answers: Record<number, string>;
  fillOrder: number[];
  selectedChoices: string[];
  focusedBlank: number;
  revealedBlanks: Record<number, boolean>;
  qaAnswerRevealed: boolean;
  submitted: boolean;
  lastOutcome: ReviewOutcome | null;
  blankResults: Record<number, boolean>;
  ebbinghausHint: string;
  showTip: boolean;
}

export const PracticePage: React.FC<PracticePageProps> = ({ config, onExit, onGoReview }) => {
  const {
    bank,
    pointsById,
    ebbinghaus,
    snoozedUntil,
    notes,
    confuseGroups,
    customBlanks,
    customQaAnswers,
    settings,
    lastMasks,
    authSession,
    updateSettings,
    recordAttempt,
    snoozePoint,
    savePointNote,
    rememberMask,
  } = useAppStore();

  const audioEnabled = isAudioFeatureEnabled(authSession?.usernameKey);

  const initialEntriesRef = useRef<QueueEntry[]>(
    config.pointIds.filter((id) => pointsById.has(id)).map((pointId) => ({ pointId }))
  );
  const [queue, setQueue] = useState<QueueEntry[]>(() => initialEntriesRef.current);
  const [index, setIndex] = useState(0);
  const [rerollTick, setRerollTick] = useState(0);

  const requeueCountsRef = useRef<Record<string, number>>({});
  const interleavedDueIdsRef = useRef<Set<string>>(new Set());
  const allowInSessionRequeue =
    initialEntriesRef.current.length > 1 || Boolean(config.isReviewSession);

  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [fillOrder, setFillOrder] = useState<number[]>([]);
  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);
  const [focusedBlank, setFocusedBlank] = useState<number>(0);
  const [revealedBlanks, setRevealedBlanks] = useState<Record<number, boolean>>({});
  const [qaAnswerRevealed, setQaAnswerRevealed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ReviewOutcome | null>(null);
  const [blankResults, setBlankResults] = useState<Record<number, boolean>>({});
  const [ebbinghausHint, setEbbinghausHint] = useState<string>('');
  const [showTip, setShowTip] = useState(false);
  const [showSnoozePicker, setShowSnoozePicker] = useState(false);
  const [showConfusePicker, setShowConfusePicker] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [editingBlankPoint, setEditingBlankPoint] = useState<KnowledgePoint | null>(null);
  const [editingQaPoint, setEditingQaPoint] = useState<KnowledgePoint | null>(null);

  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [sessionWrong, setSessionWrong] = useState(0);
  const [finished, setFinished] = useState(false);

  const currentEntry = queue[index];
  const currentPoint = currentEntry ? pointsById.get(currentEntry.pointId) : undefined;
  const isChoiceQuestion = Boolean(
    currentPoint?.kind === 'choice' && (currentPoint.options?.length ?? 0) > 0
  );
  const isQaQuestion = Boolean(currentPoint?.kind === 'qa');

  const topicWordPool = useMemo(() => {
    if (!currentPoint || currentPoint.kind === 'choice' || currentPoint.kind === 'qa') return [];
    return bank.items
      .filter((x) => x.kind !== 'choice' && x.kind !== 'qa' && x.topic === currentPoint.topic && x.id !== currentPoint.id)
      .flatMap((x) => x.blanks.map((b) => b.text));
  }, [bank.items, currentPoint]);

  const [exercise, setExercise] = useState<GeneratedClozeExercise | null>(null);
  const historyRef = useRef<Record<number, CardSnapshot>>({});
  const lastRerollRef = useRef(0);

  // 切题或退出练习页时自动停止单卡朗读，避免声音串到下一题
  useEffect(() => {
    setShowSnoozePicker(false);
    setShowConfusePicker(false);
    setEditingNote(false);
    return () => {
      audioEngine.stop();
    };
  }, [index]);

  const buildFreshExercise = useCallback(
    (pointId: string, density: ClozeDensity, prevSig?: string) => {
      const pt = pointsById.get(pointId);
      if (!pt || pt.kind === 'choice' || pt.kind === 'qa') return null;
      return generateClozeExercise(pt, density, prevSig, topicWordPool);
    },
    [pointsById, topicWordPool]
  );

  // 切题前把当前题的作答/结果快照保存起来，回点「上一题」可完整回看且不重洗、不重复计分
  const saveCurrentSnapshot = useCallback(() => {
    if (!currentPoint) return;
    if (!isChoiceQuestion && !isQaQuestion && !exercise) return;
    historyRef.current[index] = {
      pointId: currentPoint.id,
      density: settings.clozeDensity,
      exercise,
      answers,
      fillOrder,
      selectedChoices,
      focusedBlank,
      revealedBlanks,
      qaAnswerRevealed,
      submitted,
      lastOutcome,
      blankResults,
      ebbinghausHint,
      showTip,
    };
  }, [
    currentPoint,
    isChoiceQuestion,
    isQaQuestion,
    exercise,
    index,
    settings.clozeDensity,
    answers,
    fillOrder,
    selectedChoices,
    focusedBlank,
    revealedBlanks,
    qaAnswerRevealed,
    submitted,
    lastOutcome,
    blankResults,
    ebbinghausHint,
    showTip,
  ]);

  useEffect(() => {
    if (!currentPoint) return;

    const isExplicitReroll = rerollTick !== lastRerollRef.current;
    lastRerollRef.current = rerollTick;

    // 非主动“换空/重做”时，如果该题已有历史快照，直接还原（方便上一题/下一题来回翻看）
    const cached = !isExplicitReroll ? historyRef.current[index] : undefined;
    if (
      cached &&
      cached.pointId === currentPoint.id &&
      (currentPoint.kind === 'choice' || currentPoint.kind === 'qa' || cached.density === settings.clozeDensity)
    ) {
      setExercise(cached.exercise);
      setAnswers(cached.answers);
      setFillOrder(cached.fillOrder ?? []);
      setSelectedChoices(cached.selectedChoices ?? []);
      setFocusedBlank(cached.focusedBlank);
      setRevealedBlanks(cached.revealedBlanks);
      setQaAnswerRevealed(Boolean(cached.qaAnswerRevealed));
      setSubmitted(cached.submitted);
      setLastOutcome(cached.lastOutcome);
      setBlankResults(cached.blankResults);
      setEbbinghausHint(cached.ebbinghausHint);
      setShowTip(cached.showTip);
      return;
    }

    delete historyRef.current[index];
    setAnswers({});
    setFillOrder([]);
    setSelectedChoices([]);
    setFocusedBlank(0);
    setRevealedBlanks({});
    setQaAnswerRevealed(false);
    setSubmitted(false);
    setLastOutcome(null);
    setBlankResults({});
    setEbbinghausHint('');
    setShowTip(false);

    if (currentPoint.kind === 'choice' || currentPoint.kind === 'qa') {
      setExercise(null);
      return;
    }

    const prevSig = exercise?.point.id === currentPoint.id ? exercise.signature : lastMasks[currentPoint.id];
    const nextEx = buildFreshExercise(currentPoint.id, settings.clozeDensity, prevSig);
    setExercise(nextEx);
    if (nextEx) {
      rememberMask(currentPoint.id, nextEx.signature);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, currentPoint?.id, settings.clozeDensity, rerollTick]);

  const handleSelectChip = (chipText: string) => {
    if (submitted || !exercise) return;
    if (exercise.activeBlanks.length === 0) return;

    let targetIdx = focusedBlank;
    if (answers[targetIdx]) {
      const firstEmpty = exercise.activeBlanks.find((b) => !answers[b.blankIndex]);
      if (firstEmpty) targetIdx = firstEmpty.blankIndex;
    }

    const nextAnswers = { ...answers, [targetIdx]: chipText };
    setAnswers(nextAnswers);
    setFillOrder((prev) => [...prev.filter((i) => i !== targetIdx), targetIdx]);

    const nextEmpty =
      exercise.activeBlanks.find((b) => b.blankIndex > targetIdx && !nextAnswers[b.blankIndex]) ??
      exercise.activeBlanks.find((b) => !nextAnswers[b.blankIndex]);
    if (nextEmpty) {
      setFocusedBlank(nextEmpty.blankIndex);
    }
  };

  const handleClearBlank = (blankIdx: number) => {
    if (submitted) return;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[blankIdx];
      return next;
    });
    setFillOrder((prev) => prev.filter((i) => i !== blankIdx));
    setFocusedBlank(blankIdx);
  };

  const handleUndoLastBlank = () => {
    if (submitted) return;
    const filledKeys = Object.keys(answers)
      .map(Number)
      .filter((k) => Boolean(answers[k]));
    if (filledKeys.length === 0) return;

    // 优先撤回最近填入的那一个空位（一个个撤回，而不是整题全清）
    const orderedValid = fillOrder.filter((k) => Boolean(answers[k]));
    const targetIdx =
      orderedValid.length > 0
        ? orderedValid[orderedValid.length - 1]
        : Math.max(...filledKeys);
    handleClearBlank(targetIdx);
  };

  const handleToggleChip = (chipText: string) => {
    if (submitted || !exercise) return;
    // 若该词条已填入某个空位，再次点击直接撤回这一空
    const orderedMatches = [...fillOrder]
      .reverse()
      .find((idx) => answers[idx] === chipText);
    if (orderedMatches !== undefined) {
      handleClearBlank(orderedMatches);
      return;
    }
    const fallbackMatch = Object.entries(answers).find(([, v]) => v === chipText);
    if (fallbackMatch) {
      handleClearBlank(Number(fallbackMatch[0]));
      return;
    }
    handleSelectChip(chipText);
  };

  const finalizeAttempt = (outcome: ReviewOutcome, missedWords: string[]) => {
    if (!currentPoint) return;
    const prevRec = ebbinghaus[currentPoint.id];
    const isReviewHit = Boolean(config.isReviewSession || currentEntry?.requeueReason);
    recordAttempt(currentPoint.id, outcome, missedWords, isReviewHit);
    setSubmitted(true);
    setLastOutcome(outcome);

    if (outcome === 'correct') {
      setSessionCorrect((c) => c + 1);
      if (prevRec && !prevRec.mastered) {
        const nextStage = prevRec.stage + 1;
        setEbbinghausHint(
          nextStage >= EBBINGHAUS_STAGES.length
            ? '已牢记'
            : `下轮 ${EBBINGHAUS_STAGES[nextStage].shortLabel}后`
        );
      } else {
        setEbbinghausHint('');
      }
      return;
    }

    setSessionWrong((w) => w + 1);

    // 本轮答错 / 点模糊：自动插队回炉（隔 3~5 张卡重新考一次，不用退去遗忘曲线找）
    const pid = currentPoint.id;
    const prevRetries = requeueCountsRef.current[pid] ?? 0;
    const alreadyQueuedAhead = queue.slice(index + 1).some((e) => e.pointId === pid);
    let insertedGap: number | null = null;

    if (allowInSessionRequeue && !alreadyQueuedAhead && prevRetries < MAX_SESSION_RETRIES) {
      const offset = outcome === 'wrong' ? WRONG_REQUEUE_GAP : FUZZY_REQUEUE_GAP;
      const insertPos = Math.min(queue.length, index + 1 + offset);
      const nextRound = prevRetries + 1;
      requeueCountsRef.current[pid] = nextRound;
      insertedGap = insertPos - index - 1;

      setQueue((prev) => {
        if (prev.slice(index + 1).some((e) => e.pointId === pid)) return prev;
        const safePos = Math.min(prev.length, index + 1 + offset);
        const copy = [...prev];
        copy.splice(safePos, 0, {
          pointId: pid,
          requeueReason: 'session_retry',
          retryRound: nextRound,
        });
        return copy;
      });
    }

    if (insertedGap !== null) {
      setEbbinghausHint(
        insertedGap === 0
          ? '下题立即回炉 · 已入错题'
          : `隔 ${insertedGap} 题自动回炉 · 已入错题`
      );
    } else if (outcome === 'fuzzy') {
      const nextStage = prevRec ? Math.max(0, prevRec.stage - 1) : 1;
      setEbbinghausHint(`${EBBINGHAUS_STAGES[nextStage].shortLabel}后复`);
    } else {
      setEbbinghausHint('已入错题 · 5分钟后复');
    }
  };

  const handleToggleChoice = (optKey: string) => {
    if (submitted || !currentPoint || !isChoiceQuestion) return;
    if (currentPoint.multi) {
      setSelectedChoices((prev) =>
        prev.includes(optKey)
          ? prev.filter((k) => k !== optKey)
          : [...prev, optKey].sort()
      );
    } else {
      setSelectedChoices([optKey]);
    }
  };

  const buildChoiceMissedTag = (): string[] => {
    if (!currentPoint) return [];
    const ansKeys = [...(currentPoint.correctAnswers ?? [])].sort();
    const ansStr = ansKeys.join('');
    if (!currentPoint.multi && ansKeys.length === 1) {
      const opt = currentPoint.options?.find((o) => o.key === ansKeys[0]);
      if (opt) {
        const shortTxt = opt.text.length > 14 ? `${opt.text.slice(0, 14)}…` : opt.text;
        return [`答 ${ansStr}·${shortTxt}`];
      }
    }
    return ansStr ? [`正确答案 ${ansStr}`] : [];
  };

  const handleSubmitChoice = () => {
    if (!currentPoint || !isChoiceQuestion || submitted || selectedChoices.length === 0) return;
    const expected = [...(currentPoint.correctAnswers ?? [])].sort().join('');
    const picked = [...selectedChoices].sort().join('');
    const ok = expected.length > 0 && picked === expected;
    finalizeAttempt(ok ? 'correct' : 'wrong', ok ? [] : buildChoiceMissedTag());
    setShowTip(true);
  };

  const handleGiveUpChoice = () => {
    if (!currentPoint || !isChoiceQuestion || submitted) return;
    finalizeAttempt('wrong', buildChoiceMissedTag());
    setShowTip(true);
  };

  const hasMathBlank = useMemo(
    () => Boolean(exercise?.activeBlanks.some((ab) => containsMathSyntax(ab.span.text))),
    [exercise]
  );
  const effectivePracticeMode: PracticeMode =
    settings.practiceMode === 'type' && hasMathBlank ? 'pick' : settings.practiceMode;

  const handleSubmitPickOrType = () => {
    if (!exercise || submitted) return;
    const results: Record<number, boolean> = {};
    const missed: string[] = [];
    let allCorrect = true;

    for (const ab of exercise.activeBlanks) {
      const userVal = answers[ab.blankIndex] ?? '';
      const ok =
        effectivePracticeMode === 'pick'
          ? userVal === ab.span.text
          : isBlankAnswerCorrect(userVal, ab.span.text);
      results[ab.blankIndex] = ok;
      if (!ok) {
        allCorrect = false;
        missed.push(ab.span.text);
      }
    }
    setBlankResults(results);
    finalizeAttempt(allCorrect ? 'correct' : 'wrong', missed);
  };

  const handleGiveUpAndShow = () => {
    if (!exercise || submitted) return;
    const results: Record<number, boolean> = {};
    const missed: string[] = [];
    for (const ab of exercise.activeBlanks) {
      results[ab.blankIndex] = false;
      missed.push(ab.span.text);
    }
    setBlankResults(results);
    finalizeAttempt('wrong', missed);
  };

  const handlePrevCard = () => {
    if (index <= 0) return;
    saveCurrentSnapshot();
    setIndex((i) => Math.max(0, i - 1));
  };

  const handleNextCard = () => {
    saveCurrentSnapshot();

    // 刷题过程中如果遗忘曲线里有同范围刚刚到期的错题（如满5分钟到期），自动插队到下一张
    const nextIdx = index + 1;
    const isRevisitingForward = Boolean(historyRef.current[nextIdx]);
    if (
      !config.disableDueInterleave &&
      allowInSessionRequeue &&
      !isRevisitingForward &&
      interleavedDueIdsRef.current.size < MAX_DUE_INTERLEAVES &&
      (index >= 1 || nextIdx >= queue.length) &&
      currentEntry?.requeueReason !== 'due_interleave'
    ) {
      const now = Date.now();
      const aheadIds = new Set(queue.slice(nextIdx).map((e) => e.pointId));
      const recentIds = new Set(queue.slice(Math.max(0, index - 2), index + 1).map((e) => e.pointId));

      const dueCandidates = Object.values(ebbinghaus)
        .filter((rec) => {
          if (rec.mastered || rec.nextReviewAt > now) return false;
          if (isPointSnoozed(snoozedUntil, rec.pointId, now)) return false;
          if (rec.pointId === currentPoint?.id) return false;
          if (aheadIds.has(rec.pointId) || recentIds.has(rec.pointId)) return false;
          if (interleavedDueIdsRef.current.has(rec.pointId)) return false;
          const pt = pointsById.get(rec.pointId);
          if (!pt) return false;
          if (config.scopeChapter && pt.chapter !== config.scopeChapter) return false;
          if (config.scopeKind) {
            const ptKind = pt.kind === 'choice' ? 'choice' : pt.kind === 'qa' ? 'qa' : 'cloze';
            if (ptKind !== config.scopeKind) return false;
          }
          return true;
        })
        .sort((a, b) => {
          // 优先插 5 分钟短期错题（stage 0），再按最早到期排序
          if (a.stage === 0 && b.stage !== 0) return -1;
          if (b.stage === 0 && a.stage !== 0) return 1;
          return a.nextReviewAt - b.nextReviewAt;
        });

      const picked = dueCandidates[0];
      if (picked) {
        interleavedDueIdsRef.current.add(picked.pointId);
        setQueue((prev) => {
          const copy = [...prev];
          copy.splice(Math.min(nextIdx, copy.length), 0, {
            pointId: picked.pointId,
            requeueReason: 'due_interleave',
          });
          return copy;
        });
        setIndex(nextIdx);
        return;
      }
    }

    if (nextIdx >= queue.length) {
      setFinished(true);
    } else {
      setIndex(nextIdx);
    }
  };

  const handleSnoozeCurrent = (days: number | null) => {
    if (!currentPoint) return;
    const pid = currentPoint.id;
    snoozePoint(pid, days);
    setShowSnoozePicker(false);

    // 清理队列后方同题的回炉条目，并自动前进到下一题
    const prefix = queue.slice(0, index + 1);
    const cleanedAhead = queue.slice(index + 1).filter((e) => e.pointId !== pid);
    const nextQueue = [...prefix, ...cleanedAhead];
    setQueue(nextQueue);
    if (!submitted) {
      setSessionCorrect((c) => c + 1);
    }

    const nextIdx = index + 1;
    if (nextIdx >= nextQueue.length) {
      setFinished(true);
    } else {
      setIndex(nextIdx);
    }
  };

  const handleHintFirstChar = () => {
    if (!exercise || submitted) return;
    const target = exercise.activeBlanks[focusedBlank];
    if (!target) return;
    const hintPrefix = target.span.text.slice(0, Math.min(2, Math.ceil(target.span.text.length / 2)));
    setAnswers((prev) => ({ ...prev, [focusedBlank]: hintPrefix }));
  };

  if (queue.length === 0) {
    return (
      <div className="mx-auto max-w-md px-4 pt-16 text-center space-y-4">
        <Mascot mood="relax" size={88} className="mx-auto" />
        <p className="text-xs font-bold text-[#836C5B]">九月伸个懒腰，当前没有待练习题目啦～</p>
        <button type="button" onClick={onExit} className="mochi-btn-primary px-6 py-3 text-sm font-bold">
          返回
        </button>
      </div>
    );
  }

  if (finished) {
    const totalDone = sessionCorrect + sessionWrong;
    const acc = totalDone > 0 ? Math.round((sessionCorrect / totalDone) * 100) : 100;
    return (
      <div className="mx-auto max-w-md md:max-w-xl px-4 md:px-6 pt-12 pb-20 text-center">
        <div className="mochi-card p-6 space-y-5">
          <Mascot mood={acc >= 70 ? 'celebrate' : 'study'} size={102} className="mx-auto animate-float-gentle" />
          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-[#433226]">本轮完成</h2>
            <p className="text-xs font-bold text-[#836C5B]">
              {acc >= 70
                ? '搞搞举爪欢呼！九月大爷满意点赞～'
                : '九月大爷盯着错题，搞搞陪你再来一轮！'}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-[#FFF9F2] border border-[#F1E3D5] p-3">
              <div className="text-[11px] text-[#836C5B]">题数</div>
              <div className="text-xl font-extrabold text-[#433226] tabular-nums">{totalDone}</div>
            </div>
            <div className="rounded-2xl bg-[#E9FBF2] border border-[#BDECD5] p-3">
              <div className="text-[11px] text-[#259164]">正确率</div>
              <div className="text-xl font-extrabold text-[#259164] tabular-nums">{acc}%</div>
            </div>
            <div className="rounded-2xl bg-[#FFF0F3] border border-[#FAD2DB] p-3">
              <div className="text-[11px] text-[#D94B63]">错题</div>
              <div className="text-xl font-extrabold text-[#D94B63] tabular-nums">{sessionWrong}</div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                historyRef.current = {};
                requeueCountsRef.current = {};
                interleavedDueIdsRef.current = new Set();
                setQueue(initialEntriesRef.current);
                setIndex(0);
                setSessionCorrect(0);
                setSessionWrong(0);
                setFinished(false);
                setRerollTick((t) => t + 1);
              }}
              className="mochi-btn-primary w-full py-3.5 text-sm font-extrabold flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="h-4 w-4" />
              {queue.every((e) => {
                const k = pointsById.get(e.pointId)?.kind;
                return k === 'choice' || k === 'qa';
              })
                ? '再练一轮'
                : '换空再练'}
            </button>
            <button
              type="button"
              onClick={() => {
                setFinished(false);
                setIndex(Math.max(0, queue.length - 1));
              }}
              className="mochi-btn-soft w-full py-3 text-sm font-bold text-[#5D493A] flex items-center justify-center gap-1"
            >
              <ChevronLeft className="h-4 w-4" />
              回看上一题
            </button>
            {sessionWrong > 0 && (
              <button
                type="button"
                onClick={onGoReview}
                className="mochi-btn-soft w-full py-3 text-sm font-bold text-[#4F92F5]"
              >
                看遗忘曲线
              </button>
            )}
            <button type="button" onClick={onExit} className="py-2 text-xs font-bold text-[#836C5B] cursor-pointer">
              返回首页
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allFilled =
    exercise !== null &&
    exercise.activeBlanks.every((b) => Boolean((answers[b.blankIndex] ?? '').trim()));

  const usedChipCounts = Object.values(answers).reduce<Record<string, number>>((acc, w) => {
    if (w) acc[w] = (acc[w] ?? 0) + 1;
    return acc;
  }, {});

  const modes: Array<{ key: PracticeMode; label: string }> = [
    { key: 'pick', label: '点选' },
    { key: 'type', label: '默写' },
    { key: 'reveal', label: '自测' },
  ];

  const densities: Array<{ key: ClozeDensity; label: string }> = [
    { key: 'light', label: '轻' },
    { key: 'standard', label: '标' },
    { key: 'hard', label: '多' },
  ];

  return (
    <div className="mx-auto max-w-md md:max-w-2xl lg:max-w-3xl px-4 md:px-8 pt-3 md:pt-6 pb-10 space-y-3.5 md:space-y-5">
      {/* 极简顶栏 */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#F1E3D5] bg-white text-[#433226] cursor-pointer active:scale-95"
          aria-label="返回"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 flex-1 justify-center">
          <div className="h-2 w-28 md:w-52 overflow-hidden rounded-full bg-[var(--border-soft)]">
            <div
              className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
              style={{ width: `${Math.round(((index + 1) / queue.length) * 100)}%` }}
            />
          </div>
          <span className="text-xs font-extrabold text-[#836C5B] tabular-nums">
            {index + 1}/{queue.length}
          </span>
        </div>

        {isChoiceQuestion ? (
          <span
            className={`flex h-10 items-center rounded-2xl border px-3 text-xs font-extrabold ${
              currentPoint?.multi
                ? 'border-[#C7DFFC] bg-[#EEF5FF] text-[#3272D4]'
                : 'border-[#DFD5FA] bg-[#F3EEFF] text-[#6E4BD1]'
            }`}
          >
            {currentPoint?.multi ? '多选题' : '单选题'}
          </span>
        ) : isQaQuestion ? (
          <span className="flex h-10 items-center gap-1 rounded-2xl border border-[#DFD5FA] bg-[#F3EEFF] px-3 text-xs font-extrabold text-[#6E4BD1]">
            <MessageSquareText className="h-3.5 w-3.5" />
            问答题
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setRerollTick((t) => t + 1)}
            className="flex h-10 items-center gap-1 rounded-2xl border border-[#F7DFB8] bg-[#FFF6E8] px-3 text-xs font-extrabold text-[#C8761A] cursor-pointer active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            换空
          </button>
        )}
      </div>

      {/* 极简模式与密度切条（仅挖空题显示） */}
      {!isChoiceQuestion && !isQaQuestion && (
      <div className="flex items-center justify-between">
        <div className="inline-flex rounded-xl border border-[#F1E3D5] bg-white p-0.5">
          {modes.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                updateSettings({ practiceMode: m.key });
                setAnswers({});
                setFillOrder([]);
                setRevealedBlanks({});
                setSubmitted(false);
                setFocusedBlank(0);
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                settings.practiceMode === m.key ? 'bg-[var(--primary)] text-white' : 'text-[#836C5B]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-xl border border-[#F1E3D5] bg-white p-0.5">
          {densities.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => updateSettings({ clozeDensity: d.key })}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                settings.clozeDensity === d.key ? 'bg-[var(--primary-soft)] text-[var(--primary-dark)]' : 'text-[#836C5B]'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* 原生单选 / 多选题卡片 */}
      {isChoiceQuestion && currentPoint && (
        <article className="mochi-card p-5 md:p-7 space-y-4 md:space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="text-xs md:text-sm font-bold text-[#C8761A] bg-[#FFF6E8] rounded-lg px-2.5 py-0.5 truncate max-w-[220px]">
                {currentPoint.section} · {currentPoint.topic}
              </span>
              {currentEntry?.requeueReason === 'session_retry' && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#FFF0F3] border border-[#FAD2DB] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#D94B63]">
                  <RotateCcw className="h-3 w-3" />
                  {(currentEntry.retryRound ?? 1) > 1 ? `第${currentEntry.retryRound}次回炉` : '错题回炉'}
                </span>
              )}
              {currentEntry?.requeueReason === 'due_interleave' && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#EEF5FF] border border-[#C7DFFC] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#3272D4]">
                  <Clock className="h-3 w-3" />
                  到期插队
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {audioEnabled && <SpeakButton point={currentPoint} compact />}
              <button
                type="button"
                onClick={() => {
                  setShowConfusePicker((v) => !v);
                  setShowSnoozePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  showConfusePicker
                    ? 'bg-[#7B52E6] text-white'
                    : confuseGroups.some((g) => g.pointIds.includes(currentPoint.id))
                      ? 'bg-[#F3EEFF] text-[#5E38C4] border border-[#D4C3FA]'
                      : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="加入易混对比组，方便和多道易混题对照"
              >
                <GitCompareArrows className="h-3.5 w-3.5" />
                <span>易混</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingNote((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  editingNote
                    ? 'bg-[#E5A024] text-white'
                    : notes[currentPoint.id]
                      ? 'bg-[#FFF7D6] text-[#A36A0B] border border-[#F2DA8C]'
                      : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="给这道题写备注（不懂的词或记忆技巧）"
              >
                <StickyNote className="h-3.5 w-3.5" />
                <span>备注</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSnoozePicker((v) => !v);
                  setShowConfusePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  showSnoozePicker
                    ? 'bg-[#259164] text-white'
                    : 'bg-[#E9FBF2] text-[#1D7F57] border border-[#BDECD5]'
                }`}
                title="标记已记熟，一段时间内不再出现"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>已记熟</span>
              </button>
              <span className="hidden sm:inline text-[11px] md:text-xs font-semibold text-[#B49A86]">P.{currentPoint.page}</span>
            </div>
          </div>

          {showConfusePicker && (
            <ConfusePickerPanel
              pointId={currentPoint.id}
              onClose={() => setShowConfusePicker(false)}
            />
          )}

          {showSnoozePicker && (
            <div className="rounded-2xl border border-[#BDECD5] bg-[#EFFCF5] px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold text-[#1D7F57]">暂不展示时长：</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {SNOOZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSnoozeCurrent(opt.days)}
                    className="rounded-xl bg-white border border-[#9FE2C3] px-2.5 py-1 text-[11px] font-extrabold text-[#1D7F57] hover:bg-[#259164] hover:text-white transition-colors cursor-pointer active:scale-95"
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowSnoozePicker(false)}
                  className="rounded-full p-1 text-[#6E5949] cursor-pointer"
                  aria-label="关闭"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="text-[17px] md:text-[20px] leading-[1.85] md:leading-[1.95] text-[#433226] font-semibold tracking-wide break-words">
            <MathText text={currentPoint.content} />
          </div>

          <div className="space-y-2.5 pt-1">
            {(currentPoint.options ?? []).map((opt) => {
              const isSelected = selectedChoices.includes(opt.key);
              const isCorrect = (currentPoint.correctAnswers ?? []).includes(opt.key);

              let cardClass =
                'border-[#F1E3D5] bg-[#FFFDF9] text-[#433226] hover:border-[var(--primary)]';
              let badgeClass = 'bg-[var(--bg-cream)] text-[#836C5B] border border-[var(--border-soft)]';
              let statusTag: React.ReactNode = null;

              if (submitted) {
                if (isCorrect && isSelected) {
                  cardClass = 'border-[#34B37E] bg-[#E9FBF2] text-[#1D7F57]';
                  badgeClass = 'bg-[#34B37E] text-white';
                  statusTag = <CheckCircle2 className="h-4 w-4 text-[#259164] shrink-0 mt-0.5" />;
                } else if (isCorrect && !isSelected) {
                  cardClass = 'border-[#34B37E] border-dashed bg-[#E9FBF2]/75 text-[#1D7F57]';
                  badgeClass = 'bg-[#34B37E] text-white';
                  statusTag = (
                    <span className="shrink-0 rounded-md bg-[#34B37E]/15 px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D7F57]">
                      {currentPoint.multi ? '漏选' : '正确'}
                    </span>
                  );
                } else if (!isCorrect && isSelected) {
                  cardClass = 'border-[#E54865] bg-[#FFF0F3] text-[#D13352]';
                  badgeClass = 'bg-[#E54865] text-white';
                  statusTag = <XCircle className="h-4 w-4 text-[#D13352] shrink-0 mt-0.5" />;
                } else {
                  cardClass = 'border-[#F4E9DE] bg-[#FFFDF9]/60 text-[#9B8778] opacity-70';
                }
              } else if (isSelected) {
                cardClass = 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]';
                badgeClass = 'bg-[var(--primary)] text-white';
              }

              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={submitted}
                  onClick={() => handleToggleChoice(opt.key)}
                  className={`w-full rounded-2xl border-2 px-3.5 py-3 text-left flex items-start gap-3 transition-all ${
                    submitted ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'
                  } ${cardClass}`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold mt-0.5 ${badgeClass}`}
                  >
                    {opt.key}
                  </span>
                  <span className="flex-1 text-sm md:text-base font-bold leading-relaxed break-words">
                    <MathText text={opt.text} compact />
                  </span>
                  {statusTag}
                </button>
              );
            })}
          </div>

          {/* 提交后反馈 + 权威解析 */}
          {submitted && (
            <div
              className={`rounded-2xl border px-3.5 py-2.5 space-y-2 ${
                lastOutcome === 'correct'
                  ? 'border-[#BDECD5] bg-[#E9FBF2]'
                  : 'border-[#FAD2DB] bg-[#FFF0F3]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Mascot
                    mood={lastOutcome === 'correct' ? 'celebrate' : 'oops'}
                    solo
                    seed={`${index}-${currentEntry?.pointId ?? ''}`}
                    size={48}
                    className="shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold flex-wrap">
                      {lastOutcome === 'correct' ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-[#259164]" />
                          <span className="text-[#1D7F57]">答对啦 · 搞搞九月欢呼</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-[#D13352]" />
                          <span className="text-[#D13352]">
                            正确答案 {(currentPoint.correctAnswers ?? []).join('')} · 九月督学中
                          </span>
                        </>
                      )}
                    </div>
                    {ebbinghausHint && (
                      <div className="text-[11px] font-bold text-[#6E5949]">{ebbinghausHint}</div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowTip((v) => !v)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-white/85 px-2.5 py-1 text-[11px] font-bold text-[#C8761A] cursor-pointer"
                >
                  <Lightbulb className="h-3 w-3" />
                  {showTip ? '收起' : '解析'}
                </button>
              </div>

              {showTip && (
                <div className="rounded-xl bg-white/90 px-3 py-2.5 text-xs md:text-[13px] text-[#5D493A] leading-relaxed">
                  <MathText text={currentPoint.examTip} />
                </div>
              )}
            </div>
          )}

          <PointNoteBox
            pointKey={currentPoint.id}
            note={notes[currentPoint.id] || ''}
            editing={editingNote}
            onStartEdit={() => setEditingNote(true)}
            onCloseEdit={() => setEditingNote(false)}
            onSave={(val) => savePointNote(currentPoint.id, val)}
          />

          <ConfuseCompareBar pointId={currentPoint.id} />
        </article>
      )}

      {/* 问答题 / 面试题卡片（先看问题，点击展示分点口语化参考答案，再自评掌握度） */}
      {isQaQuestion && currentPoint && (
        <article className="mochi-card p-5 md:p-7 space-y-4 md:space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="text-xs md:text-sm font-bold text-[#6E4BD1] bg-[#F3EEFF] rounded-lg px-2.5 py-0.5 truncate max-w-[200px]">
                {currentPoint.section}
              </span>
              {currentPoint.importance === 'high' && (
                <span className="shrink-0 rounded-lg bg-[#FFF4D6] border border-[#F2D58C] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#A36500]">
                  ⭐ 必背
                </span>
              )}
              {currentPoint.importance === 'medium' && (
                <span className="shrink-0 rounded-lg bg-[#FFFBEA] border border-[#EFE0A8] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#8A6D14]">
                  🟡 讲清概念
                </span>
              )}
              {currentPoint.importance === 'low' && (
                <span className="shrink-0 rounded-lg bg-[#F5F2EE] border border-[#E5DDD3] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#836C5B]">
                  ⚪ 了解
                </span>
              )}
              {currentPoint.isCustom && (
                <span className="shrink-0 rounded-lg bg-[#EEF5FF] border border-[#C7DFFC] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                  自建
                </span>
              )}
              {currentEntry?.requeueReason === 'session_retry' && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#FFF0F3] border border-[#FAD2DB] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#D94B63]">
                  <RotateCcw className="h-3 w-3" />
                  {(currentEntry.retryRound ?? 1) > 1 ? `第${currentEntry.retryRound}次回炉` : '错题回炉'}
                </span>
              )}
              {currentEntry?.requeueReason === 'due_interleave' && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#EEF5FF] border border-[#C7DFFC] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#3272D4]">
                  <Clock className="h-3 w-3" />
                  到期插队
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {audioEnabled && <SpeakButton point={currentPoint} compact />}
              <button
                type="button"
                onClick={() => {
                  setEditingQaPoint(currentPoint);
                  setShowConfusePicker(false);
                  setShowSnoozePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  customQaAnswers[currentPoint.id]?.length
                    ? 'bg-[#FFF4D1] text-[#8F5300] border border-[#EBC66E]'
                    : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="编辑本题参考答案"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>改答案</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfusePicker((v) => !v);
                  setShowSnoozePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  showConfusePicker
                    ? 'bg-[#7B52E6] text-white'
                    : confuseGroups.some((g) => g.pointIds.includes(currentPoint.id))
                      ? 'bg-[#F3EEFF] text-[#5E38C4] border border-[#D4C3FA]'
                      : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="加入易混对比组"
              >
                <GitCompareArrows className="h-3.5 w-3.5" />
                <span>易混</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingNote((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  editingNote
                    ? 'bg-[#E5A024] text-white'
                    : notes[currentPoint.id]
                      ? 'bg-[#FFF7D6] text-[#A36A0B] border border-[#F2DA8C]'
                      : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="给这道题写备注"
              >
                <StickyNote className="h-3.5 w-3.5" />
                <span>备注</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSnoozePicker((v) => !v);
                  setShowConfusePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  showSnoozePicker
                    ? 'bg-[#259164] text-white'
                    : 'bg-[#E9FBF2] text-[#1D7F57] border border-[#BDECD5]'
                }`}
                title="标记已记熟，一段时间内不再出现"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>已记熟</span>
              </button>
            </div>
          </div>

          {showConfusePicker && (
            <ConfusePickerPanel
              pointId={currentPoint.id}
              onClose={() => setShowConfusePicker(false)}
            />
          )}

          {showSnoozePicker && (
            <div className="rounded-2xl border border-[#BDECD5] bg-[#EFFCF5] px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold text-[#1D7F57]">暂不展示时长：</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {SNOOZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSnoozeCurrent(opt.days)}
                    className="rounded-xl bg-white border border-[#9FE2C3] px-2.5 py-1 text-[11px] font-extrabold text-[#1D7F57] hover:bg-[#259164] hover:text-white transition-colors cursor-pointer active:scale-95"
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowSnoozePicker(false)}
                  className="rounded-full p-1 text-[#6E5949] cursor-pointer"
                  aria-label="关闭"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 面试问题区 */}
          <div className="rounded-2xl bg-[#FFFDF9] border border-[#F2E4D7] px-4 py-4 flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[var(--primary)] text-xs font-black text-white shadow-xs">
              问
            </span>
            <div className="min-w-0 flex-1 text-[17.5px] md:text-[20px] leading-[1.7] text-[#433226] font-extrabold break-words">
              <MathText text={currentPoint.content} />
            </div>
          </div>

          {/* 答案区：默认隐藏，点击后展开分点口语化参考答案 */}
          {!qaAnswerRevealed && !submitted ? (
            <div className="rounded-2xl border-2 border-dashed border-[#DFD2FA] bg-[#FAF8FF] px-4 py-6 text-center space-y-3">
              <p className="text-xs md:text-sm font-bold text-[#7A64B0]">
                先试着在心里口头组织 1～2 分钟的回答，想好后再对照参考答案～
              </p>
              <button
                type="button"
                onClick={() => setQaAnswerRevealed(true)}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#7B52E6] px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_3px_0_#5B35BF] active:translate-y-0.5 cursor-pointer"
              >
                <Eye className="h-4 w-4" />
                展示参考答案
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#DFD2FA] bg-[#FCFAFF] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#5E38C4]">
                  <span className="flex h-5 w-5 items-center justify-center rounded-lg bg-[#7B52E6] text-[11px] font-black text-white">
                    答
                  </span>
                  参考回答（分点口语版）
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditingQaPoint(currentPoint)}
                    className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#E5DAF9] px-2.5 py-1 text-[11px] font-bold text-[#5E38C4] hover:border-[#7B52E6] cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    编辑答案
                  </button>
                  {!submitted && (
                    <button
                      type="button"
                      onClick={() => setQaAnswerRevealed(false)}
                      className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#E5DAF9] px-2.5 py-1 text-[11px] font-bold text-[#7A64B0] hover:text-[#433226] cursor-pointer"
                    >
                      <EyeOff className="h-3 w-3" />
                      收起答案
                    </button>
                  )}
                </div>
              </div>

              <ol className="space-y-2.5">
                {(currentPoint.answerPoints ?? []).map((ptLine, pIdx) => (
                  <li
                    key={pIdx}
                    className="flex items-start gap-2.5 rounded-xl bg-white border border-[#EEE7FB] px-3 py-2.5 text-[14.5px] md:text-[15.5px] leading-[1.82] text-[#433226] font-medium"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EFE8FF] text-[11px] font-black text-[#5E38C4] tabular-nums">
                      {pIdx + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      <MathText text={ptLine} />
                    </span>
                  </li>
                ))}
              </ol>

              {(currentPoint.answerKeywords || currentPoint.examTip) && (
                <div className="rounded-xl bg-[#FFFBF2] border border-[#F5E4C3] px-3 py-2.5 space-y-1 text-xs text-[#6B5030] leading-relaxed">
                  {currentPoint.answerKeywords && (
                    <div className="font-bold">
                      <span className="text-[#C8761A]">速记要点：</span>
                      {currentPoint.answerKeywords}
                    </div>
                  )}
                  {currentPoint.examTip && (
                    <div className="flex items-start gap-1.5">
                      <Lightbulb className="h-3.5 w-3.5 text-[#D89614] shrink-0 mt-0.5" />
                      <span className="min-w-0 break-words">
                        <MathText text={currentPoint.examTip} />
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 自评提交后反馈 */}
          {submitted && (
            <div
              className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2 ${
                lastOutcome === 'correct'
                  ? 'border-[#BDECD5] bg-[#E9FBF2]'
                  : 'border-[#FAD2DB] bg-[#FFF0F3]'
              }`}
            >
              <Mascot
                mood={lastOutcome === 'correct' ? 'celebrate' : 'oops'}
                solo
                seed={`${index}-${currentEntry?.pointId ?? ''}`}
                size={48}
                className="shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-extrabold flex-wrap">
                  {lastOutcome === 'correct' ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-[#259164]" />
                      <span className="text-[#1D7F57]">答得很顺 · 搞搞九月欢呼</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-4 w-4 text-[#D13352]" />
                      <span className="text-[#D13352]">
                        {lastOutcome === 'fuzzy' ? '已标记模糊 · 九月盯着复盘' : '没答上来 · 稍后自动回炉再背'}
                      </span>
                    </>
                  )}
                </div>
                {ebbinghausHint && (
                  <div className="text-[11px] font-bold text-[#6E5949]">{ebbinghausHint}</div>
                )}
              </div>
            </div>
          )}

          <PointNoteBox
            pointKey={currentPoint.id}
            note={notes[currentPoint.id] || ''}
            editing={editingNote}
            onStartEdit={() => setEditingNote(true)}
            onCloseEdit={() => setEditingNote(false)}
            onSave={(val) => savePointNote(currentPoint.id, val)}
          />

          <ConfuseCompareBar pointId={currentPoint.id} />
        </article>
      )}

      {/* 知识点挖空主体卡片 */}
      {!isChoiceQuestion && !isQaQuestion && exercise && currentPoint && (
        <article className="mochi-card p-5 md:p-7 space-y-4 md:space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="text-xs md:text-sm font-bold text-[#C8761A] bg-[#FFF6E8] rounded-lg px-2.5 py-0.5 truncate max-w-[190px]">
                {currentPoint.topic}
              </span>
              {currentPoint.isCustom && (
                <span className="shrink-0 rounded-lg bg-[#EEF5FF] border border-[#C7DFFC] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                  自建
                </span>
              )}
              {currentEntry?.requeueReason === 'session_retry' && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#FFF0F3] border border-[#FAD2DB] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#D94B63]">
                  <RotateCcw className="h-3 w-3" />
                  {(currentEntry.retryRound ?? 1) > 1 ? `第${currentEntry.retryRound}次回炉` : '错题回炉'}
                </span>
              )}
              {currentEntry?.requeueReason === 'due_interleave' && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-[#EEF5FF] border border-[#C7DFFC] px-2 py-0.5 text-[10px] md:text-xs font-extrabold text-[#3272D4]">
                  <Clock className="h-3 w-3" />
                  到期插队
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {audioEnabled && <SpeakButton point={currentPoint} compact />}
              <button
                type="button"
                onClick={() => {
                  setEditingBlankPoint(currentPoint);
                  setShowConfusePicker(false);
                  setShowSnoozePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  customBlanks[currentPoint.id]?.length
                    ? 'bg-[#FFF4D1] text-[#8F5300] border border-[#EBC66E]'
                    : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="手动增删本题挖空位置"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>改空</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfusePicker((v) => !v);
                  setShowSnoozePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  showConfusePicker
                    ? 'bg-[#7B52E6] text-white'
                    : confuseGroups.some((g) => g.pointIds.includes(currentPoint.id))
                      ? 'bg-[#F3EEFF] text-[#5E38C4] border border-[#D4C3FA]'
                      : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="加入易混对比组，方便和多道易混题对照"
              >
                <GitCompareArrows className="h-3.5 w-3.5" />
                <span>易混</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingNote((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  editingNote
                    ? 'bg-[#E5A024] text-white'
                    : notes[currentPoint.id]
                      ? 'bg-[#FFF7D6] text-[#A36A0B] border border-[#F2DA8C]'
                      : 'bg-[#FFF9F2] text-[#836C5B] border border-[#F1E3D5]'
                }`}
                title="给这道题写备注（不懂的词或记忆技巧）"
              >
                <StickyNote className="h-3.5 w-3.5" />
                <span>备注</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSnoozePicker((v) => !v);
                  setShowConfusePicker(false);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-extrabold transition-colors cursor-pointer ${
                  showSnoozePicker
                    ? 'bg-[#259164] text-white'
                    : 'bg-[#E9FBF2] text-[#1D7F57] border border-[#BDECD5]'
                }`}
                title="标记已记熟，一段时间内不再出现"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>已记熟</span>
              </button>
              <span className="hidden sm:inline text-[11px] md:text-xs font-semibold text-[#B49A86]">P.{currentPoint.page}</span>
            </div>
          </div>

          {showConfusePicker && (
            <ConfusePickerPanel
              pointId={currentPoint.id}
              onClose={() => setShowConfusePicker(false)}
            />
          )}

          {showSnoozePicker && (
            <div className="rounded-2xl border border-[#BDECD5] bg-[#EFFCF5] px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold text-[#1D7F57]">暂不展示时长：</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {SNOOZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSnoozeCurrent(opt.days)}
                    className="rounded-xl bg-white border border-[#9FE2C3] px-2.5 py-1 text-[11px] font-extrabold text-[#1D7F57] hover:bg-[#259164] hover:text-white transition-colors cursor-pointer active:scale-95"
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowSnoozePicker(false)}
                  className="rounded-full p-1 text-[#6E5949] cursor-pointer"
                  aria-label="关闭"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 知识点正文 + 极简空位 */}
          <div className="text-[17.5px] md:text-[21px] leading-[2.12] md:leading-[2.22] text-[#433226] font-medium tracking-wide break-words">
            {exercise.segments.map((seg, segIdx) => {
              if (seg.type === 'text') {
                return (
                  <span key={segIdx}>
                    <MathText text={seg.text} />
                  </span>
                );
              }

              const bIdx = seg.blankIndex;
              const expected = seg.span.text;
              const userVal = answers[bIdx] ?? '';
              const isFocused = focusedBlank === bIdx && !submitted;
              const numBadge = CIRCLED_NUMS[bIdx] ?? `${bIdx + 1}`;

              if (submitted) {
                const ok = blankResults[bIdx] ?? lastOutcome === 'correct';
                return (
                  <span key={segIdx} className="inline-flex flex-wrap items-baseline gap-1 mx-0.5 align-baseline">
                    <span
                      className={`inline-flex items-center rounded-xl px-2.5 py-0.5 text-[15px] font-extrabold border ${
                        ok
                          ? 'bg-[#E9FBF2] border-[#34B37E] text-[#1D7F57]'
                          : 'bg-[#FFF0F3] border-[#E54865] text-[#D13352] line-through'
                      }`}
                    >
                      <MathText text={ok ? expected : userVal || '未填'} compact />
                    </span>
                    {!ok && (
                      <span className="inline-flex items-center rounded-xl bg-[#E9FBF2] px-2.5 py-0.5 text-[15px] font-extrabold text-[#1D7F57]">
                        <MathText text={expected} compact />
                      </span>
                    )}
                  </span>
                );
              }

              if (effectivePracticeMode === 'reveal') {
                const revealed = Boolean(revealedBlanks[bIdx]);
                return (
                  <button
                    key={segIdx}
                    type="button"
                    onClick={() => setRevealedBlanks((prev) => ({ ...prev, [bIdx]: !prev[bIdx] }))}
                    className={`mx-1 inline-flex items-center gap-1 rounded-xl border-2 px-2.5 py-0.5 text-[15px] font-extrabold cursor-pointer align-baseline ${
                      revealed
                        ? 'border-[#34B37E] bg-[#E9FBF2] text-[#1D7F57]'
                        : 'border-dashed border-[#F2667D] bg-[#FFF0F3] text-[#D94B63]'
                    }`}
                  >
                    {revealed ? <MathText text={expected} compact /> : <Eye className="h-4 w-4" />}
                  </button>
                );
              }

              if (effectivePracticeMode === 'type') {
                const widthCh = Math.max(4.5, Math.min(14, expected.length + 1.5));
                return (
                  <input
                    key={segIdx}
                    type="text"
                    value={userVal}
                    onFocus={() => setFocusedBlank(bIdx)}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [bIdx]: e.target.value }))}
                    placeholder={numBadge}
                    style={{ width: `${widthCh}em` }}
                    className={`mx-1 inline-block rounded-xl border-2 px-2 py-0.5 text-center text-[15px] font-bold text-[#433226] outline-none align-baseline ${
                      isFocused
                        ? 'border-[#F59E3F] bg-[#FFF6E8] ring-2 ring-[#F59E3F]/20'
                        : 'border-[#E7D4C0] bg-[#FFFDF9]'
                    }`}
                  />
                );
              }

              return (
                <button
                  key={segIdx}
                  type="button"
                  onClick={() => (userVal ? handleClearBlank(bIdx) : setFocusedBlank(bIdx))}
                  className={`mx-1 inline-flex min-w-[3.4em] items-center justify-center rounded-xl border-2 px-2.5 py-0.5 text-[15px] font-extrabold transition-all cursor-pointer align-baseline ${
                    userVal
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-dark)]'
                      : isFocused
                        ? 'border-[#F59E3F] bg-[#FFF6E8] text-[#C8761A] ring-2 ring-[#F59E3F]/20'
                        : 'border-dashed border-[var(--border-soft)] bg-[var(--bg-cream)] text-[#B49A86]'
                  }`}
                >
                  {userVal ? <MathText text={userVal} compact /> : numBadge}
                </button>
              );
            })}
          </div>

          {/* 点选词条池（支持再点已选词条单独撤回 + 右下角逐个撤回） */}
          {!submitted && effectivePracticeMode === 'pick' && (
            <div className="pt-3 border-t border-[#F4E9DE] space-y-2">
              {settings.practiceMode === 'type' && hasMathBlank && (
                <div className="text-[11px] font-bold text-[#9A8574]">
                  本题含数学公式，已自动切换为点选模式方便作答
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {exercise.optionChips.map((chip, cIdx) => {
                  const used = (usedChipCounts[chip] ?? 0) > 0;
                  return (
                    <button
                      key={`${chip}-${cIdx}`}
                      type="button"
                      onClick={() => handleToggleChip(chip)}
                      title={used ? '点击撤回该词条' : undefined}
                      className={`min-h-[40px] md:min-h-[44px] rounded-2xl border-2 px-3.5 md:px-4 py-1.5 md:py-2 text-sm md:text-base font-bold transition-all cursor-pointer ${
                        used
                          ? 'border-[#EFE4D8] bg-[#FAF4ED] text-[#C2B0A0] line-through hover:border-[#FAD2DB] hover:text-[#D94B63]'
                          : 'border-[#F1E3D5] bg-[#FFFDF9] text-[#433226] shadow-[0_3px_0_#EAD9C8] hover:border-[#F2667D] active:translate-y-0.5'
                      }`}
                    >
                      <MathText text={chip} compact />
                    </button>
                  );
                })}
                {Object.keys(answers).length > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoLastBlank}
                    className="ml-auto flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-[#A08A78] hover:bg-[#FFF0F3] hover:text-[#D94B63] cursor-pointer"
                    aria-label="撤回上一空"
                    title="撤回刚选的一空"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    撤回
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 默写模式仅保留首字提示按钮 */}
          {!submitted && effectivePracticeMode === 'type' && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleHintFirstChar}
                className="inline-flex items-center gap-1 rounded-xl bg-[#FFF6E8] px-3 py-1.5 text-xs font-bold text-[#C8761A] cursor-pointer"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                提示
              </button>
            </div>
          )}

          {/* 提交后一行极简反馈（考点提示按需点击展开） */}
          {submitted && (
            <div
              className={`rounded-2xl border px-3.5 py-2.5 space-y-2 ${
                lastOutcome === 'correct'
                  ? 'border-[#BDECD5] bg-[#E9FBF2]'
                  : 'border-[#FAD2DB] bg-[#FFF0F3]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Mascot
                    mood={lastOutcome === 'correct' ? 'celebrate' : 'oops'}
                    solo
                    seed={`${index}-${currentEntry?.pointId ?? ''}`}
                    size={48}
                    className="shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-sm font-extrabold">
                      {lastOutcome === 'correct' ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-[#259164]" />
                          <span className="text-[#1D7F57]">答对啦 · 搞搞九月欢呼</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-[#D13352]" />
                          <span className="text-[#D13352]">
                            {lastOutcome === 'fuzzy' ? '已标记模糊 · 九月盯着复盘' : '记错啦 · 九月盯着再背一遍'}
                          </span>
                        </>
                      )}
                    </div>
                    {ebbinghausHint && (
                      <div className="text-[11px] font-bold text-[#6E5949]">{ebbinghausHint}</div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowTip((v) => !v)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-white/85 px-2.5 py-1 text-[11px] font-bold text-[#C8761A] cursor-pointer"
                >
                  <Lightbulb className="h-3 w-3" />
                  {showTip ? '收起' : '考点'}
                </button>
              </div>

              {showTip && (
                <div className="rounded-xl bg-white/85 px-3 py-2 text-xs text-[#6E5949] leading-relaxed">
                  <MathText text={currentPoint.examTip} />
                </div>
              )}
            </div>
          )}

          <PointNoteBox
            pointKey={currentPoint.id}
            note={notes[currentPoint.id] || ''}
            editing={editingNote}
            onStartEdit={() => setEditingNote(true)}
            onCloseEdit={() => setEditingNote(false)}
            onSave={(val) => savePointNote(currentPoint.id, val)}
          />

          <ConfuseCompareBar pointId={currentPoint.id} />
        </article>
      )}

      {/* 底部主操作：选择题未提交 */}
      {isChoiceQuestion && currentPoint && !submitted && (
        <div className="flex items-center gap-2">
          {index > 0 && (
            <button
              type="button"
              onClick={handlePrevCard}
              className="mochi-btn-soft px-3 py-3.5 text-sm font-bold text-[#5D493A] flex items-center gap-0.5 shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
              上一题
            </button>
          )}
          <button
            type="button"
            onClick={handleGiveUpChoice}
            className="mochi-btn-soft px-3.5 py-3.5 text-sm font-bold text-[#836C5B] shrink-0"
          >
            看答案
          </button>
          <button
            type="button"
            disabled={selectedChoices.length === 0}
            onClick={handleSubmitChoice}
            className="mochi-btn-primary flex-1 py-3.5 text-sm font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Check className="h-4 w-4" />
            提交{currentPoint.multi && selectedChoices.length > 0 ? ` (${selectedChoices.join('')})` : ''}
          </button>
        </div>
      )}

      {/* 底部主操作：问答题未提交 */}
      {isQaQuestion && currentPoint && !submitted && !qaAnswerRevealed && (
        <div className="flex items-center gap-2">
          {index > 0 && (
            <button
              type="button"
              onClick={handlePrevCard}
              className="mochi-btn-soft px-3 py-3.5 text-sm font-bold text-[#5D493A] flex items-center gap-0.5 shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
              上一题
            </button>
          )}
          <button
            type="button"
            onClick={() => setQaAnswerRevealed(true)}
            className="mochi-btn-primary flex-1 py-3.5 text-sm font-extrabold flex items-center justify-center gap-1.5"
          >
            <Eye className="h-4 w-4" />
            展示参考答案
          </button>
        </div>
      )}

      {isQaQuestion && currentPoint && !submitted && qaAnswerRevealed && (
        <div className="space-y-2.5">
          {index > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrevCard}
                className="mochi-btn-soft px-3 py-2 text-xs font-extrabold text-[#5D493A] flex items-center gap-0.5"
              >
                <ChevronLeft className="h-4 w-4" />
                上一题
              </button>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                finalizeAttempt('wrong', [currentPoint.topic || '面试要点'])
              }
              className="rounded-2xl border-2 border-[#FAD2DB] bg-[#FFF0F3] py-3 text-xs font-extrabold text-[#D13352] cursor-pointer active:scale-95"
            >
              没答上来
            </button>
            <button
              type="button"
              onClick={() =>
                finalizeAttempt('fuzzy', [currentPoint.topic || '面试要点'])
              }
              className="rounded-2xl border-2 border-[#F7DFB8] bg-[#FFF6E8] py-3 text-xs font-extrabold text-[#C8761A] cursor-pointer active:scale-95"
            >
              答得模糊
            </button>
            <button
              type="button"
              onClick={() => finalizeAttempt('correct', [])}
              className="mochi-btn-success py-3 text-xs font-extrabold"
            >
              答得很顺
            </button>
          </div>
        </div>
      )}

      {/* 底部主操作：挖空题未提交 */}
      {!isChoiceQuestion && !isQaQuestion && exercise && !submitted && settings.practiceMode !== 'reveal' && (
        <div className="flex items-center gap-2">
          {index > 0 && (
            <button
              type="button"
              onClick={handlePrevCard}
              className="mochi-btn-soft px-3 py-3.5 text-sm font-bold text-[#5D493A] flex items-center gap-0.5 shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
              上一题
            </button>
          )}
          <button
            type="button"
            onClick={handleGiveUpAndShow}
            className="mochi-btn-soft px-3.5 py-3.5 text-sm font-bold text-[#836C5B] shrink-0"
          >
            看答案
          </button>
          <button
            type="button"
            disabled={!allFilled}
            onClick={handleSubmitPickOrType}
            className="mochi-btn-primary flex-1 py-3.5 text-sm font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Check className="h-4 w-4" />
            提交
          </button>
        </div>
      )}

      {!isChoiceQuestion && !isQaQuestion && exercise && !submitted && settings.practiceMode === 'reveal' && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            {index > 0 && (
              <button
                type="button"
                onClick={handlePrevCard}
                className="mochi-btn-soft px-3 py-2.5 text-xs font-extrabold text-[#5D493A] flex items-center gap-0.5 shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
                上一题
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const allShown: Record<number, boolean> = {};
                exercise.activeBlanks.forEach((b) => {
                  allShown[b.blankIndex] = true;
                });
                setRevealedBlanks(allShown);
              }}
              className="mochi-btn-soft flex-1 py-2.5 text-xs font-extrabold text-[#C8761A]"
            >
              全部揭晓
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                finalizeAttempt(
                  'wrong',
                  exercise.activeBlanks.map((b) => b.span.text)
                )
              }
              className="rounded-2xl border-2 border-[#FAD2DB] bg-[#FFF0F3] py-3 text-xs font-extrabold text-[#D13352] cursor-pointer active:scale-95"
            >
              忘了
            </button>
            <button
              type="button"
              onClick={() =>
                finalizeAttempt(
                  'fuzzy',
                  exercise.activeBlanks.map((b) => b.span.text)
                )
              }
              className="rounded-2xl border-2 border-[#F7DFB8] bg-[#FFF6E8] py-3 text-xs font-extrabold text-[#C8761A] cursor-pointer active:scale-95"
            >
              模糊
            </button>
            <button
              type="button"
              onClick={() => finalizeAttempt('correct', [])}
              className="mochi-btn-success py-3 text-xs font-extrabold"
            >
              记住了
            </button>
          </div>
        </div>
      )}

      {submitted && (
        <div className="flex items-center gap-2">
          {index > 0 && (
            <button
              type="button"
              onClick={handlePrevCard}
              className="mochi-btn-soft px-3 py-3.5 text-sm font-bold text-[#5D493A] flex items-center gap-0.5 shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
              上一题
            </button>
          )}
          <button
            type="button"
            onClick={() => setRerollTick((t) => t + 1)}
            className="mochi-btn-soft px-3.5 py-3.5 text-sm font-bold text-[#C8761A] flex items-center gap-1 shrink-0"
          >
            <RefreshCw className="h-4 w-4" />
            {isQaQuestion ? '再背一遍' : isChoiceQuestion ? '重做本题' : '换空再练'}
          </button>
          <button
            type="button"
            onClick={handleNextCard}
            className="mochi-btn-primary flex-1 py-3.5 text-sm font-extrabold"
          >
            {index + 1 >= queue.length ? '完成' : '下一题'}
          </button>
        </div>
      )}

      <BlankEditorModal
        point={editingBlankPoint}
        onClose={() => setEditingBlankPoint(null)}
        onSaved={() => {
          delete historyRef.current[index];
          setRerollTick((t) => t + 1);
        }}
      />

      <QaAnswerEditorModal
        point={editingQaPoint}
        onClose={() => setEditingQaPoint(null)}
        onSaved={() => {
          setQaAnswerRevealed(true);
        }}
      />
    </div>
  );
};
