import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Mascot } from '../components/Mascot';
import {
  audioEngine,
  getVoicePreset,
  hasAiAudio,
  PLAYBACK_RATES,
  useAudioState,
  type PlaybackRate,
} from '../engine/audioEngine';
import { VOICE_PRESETS } from '../data/audioManifest';
import { IS_BETA_CHANNEL } from '../engine/updateService';
import type { KnowledgePoint } from '../types';

interface AudioPlayerPageProps {
  onExit?: () => void;
}

type PlaylistKey = 'ai_sample' | 'wrong_book' | string;
type SleepMode = 'off' | 'after_current' | 'minutes';

const SLEEP_PRESETS = [10, 15, 30, 45, 60] as const;

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function shortChapter(chapter: string): string {
  return chapter.replace(/^第[一二三四五六七八九十百\d]+章\s*/, '');
}

export const AudioPlayerPage: React.FC<AudioPlayerPageProps> = ({ onExit }) => {
  const { bank, ebbinghaus, pointsById, showToast } = useAppStore();
  const audio = useAudioState();

  const [selectedList, setSelectedList] = useState<PlaylistKey>('ai_sample');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [repeatCount, setRepeatCount] = useState<1 | 2 | 3>(1);
  const [shuffleMode, setShuffleMode] = useState(false);

  // 定时关闭：支持关闭 / 播完本条 / 预设分钟 / 自定义分钟
  const [sleepMode, setSleepMode] = useState<SleepMode>('off');
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepRemainText, setSleepRemainText] = useState('');
  const [showSleepPanel, setShowSleepPanel] = useState(false);
  const [customMinutesDraft, setCustomMinutesDraft] = useState('20');

  // 语音风格选择面板
  const [showVoicePanel, setShowVoicePanel] = useState(false);
  const [showQueue, setShowQueue] = useState(true);

  const repeatDoneRef = useRef(0);
  const gapTimerRef = useRef<number | null>(null);
  const currentIdxRef = useRef(0);
  const itemsRef = useRef<KnowledgePoint[]>([]);
  const repeatCountRef = useRef<1 | 2 | 3>(1);
  const shuffleRef = useRef(false);
  const sleepModeRef = useRef<SleepMode>('off');

  const currentVoicePreset = useMemo(() => getVoicePreset(audio.voiceId), [audio.voiceId]);

  const aiSampleItems = useMemo(
    () => bank.items.filter((x) => hasAiAudio(x.id)),
    [bank.items]
  );

  const wrongBookItems = useMemo(() => {
    return Object.values(ebbinghaus)
      .filter((r) => !r.mastered)
      .sort((a, b) => a.nextReviewAt - b.nextReviewAt)
      .map((r) => pointsById.get(r.pointId))
      .filter((x): x is KnowledgePoint => Boolean(x));
  }, [ebbinghaus, pointsById]);

  const chapterLists = useMemo(() => {
    const map = new Map<string, { name: string; shortName: string; items: KnowledgePoint[]; aiCount: number }>();
    for (const item of bank.items) {
      let entry = map.get(item.chapter);
      if (!entry) {
        entry = {
          name: item.chapter,
          shortName: shortChapter(item.chapter),
          items: [],
          aiCount: 0,
        };
        map.set(item.chapter, entry);
      }
      entry.items.push(item);
      if (hasAiAudio(item.id)) entry.aiCount += 1;
    }
    return Array.from(map.values());
  }, [bank.items]);

  const activeItems = useMemo(() => {
    if (selectedList === 'ai_sample') return aiSampleItems;
    if (selectedList === 'wrong_book') return wrongBookItems;
    const ch = chapterLists.find((c) => c.name === selectedList);
    if (!ch) return aiSampleItems;
    return [...ch.items].sort((a, b) => Number(hasAiAudio(b.id)) - Number(hasAiAudio(a.id)));
  }, [selectedList, aiSampleItems, wrongBookItems, chapterLists]);

  useEffect(() => {
    itemsRef.current = activeItems;
  }, [activeItems]);

  useEffect(() => {
    currentIdxRef.current = currentIdx;
  }, [currentIdx]);

  useEffect(() => {
    repeatCountRef.current = repeatCount;
  }, [repeatCount]);

  useEffect(() => {
    shuffleRef.current = shuffleMode;
  }, [shuffleMode]);

  useEffect(() => {
    sleepModeRef.current = sleepMode;
  }, [sleepMode]);

  const clearGapTimer = () => {
    if (gapTimerRef.current !== null) {
      window.clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    }
  };

  const playAtIndex = useCallback((idx: number, resetRepeat = true) => {
    clearGapTimer();
    const list = itemsRef.current;
    if (list.length === 0) return;
    const safeIdx = ((idx % list.length) + list.length) % list.length;
    setCurrentIdx(safeIdx);
    currentIdxRef.current = safeIdx;
    if (resetRepeat) {
      repeatDoneRef.current = 0;
    }

    const pt = list[safeIdx];
    void audioEngine.playPoint(pt, {
      onEnded: () => {
        repeatDoneRef.current += 1;
        if (repeatDoneRef.current < repeatCountRef.current) {
          gapTimerRef.current = window.setTimeout(() => {
            playAtIndex(currentIdxRef.current, false);
          }, 550);
          return;
        }
        // 「播完本条即停」定时生效
        if (sleepModeRef.current === 'after_current') {
          setSleepMode('off');
          sleepModeRef.current = 'off';
          setSleepMinutes(0);
          setSleepEndAt(null);
          audioEngine.stop();
          return;
        }
        // 自动切下一条
        const curList = itemsRef.current;
        if (curList.length === 0) return;
        let nextIdx = currentIdxRef.current + 1;
        if (shuffleRef.current && curList.length > 1) {
          do {
            nextIdx = Math.floor(Math.random() * curList.length);
          } while (nextIdx === currentIdxRef.current);
        } else if (nextIdx >= curList.length) {
          nextIdx = 0;
        }
        gapTimerRef.current = window.setTimeout(() => {
          playAtIndex(nextIdx, true);
        }, 650);
      },
    });
  }, []);

  useEffect(() => {
    audioEngine.setMediaNavHandlers({
      onPrev: () => playAtIndex(currentIdxRef.current - 1, true),
      onNext: () => playAtIndex(currentIdxRef.current + 1, true),
    });
    return () => {
      clearGapTimer();
      audioEngine.setMediaNavHandlers({});
      audioEngine.stop();
    };
  }, [playAtIndex]);

  useEffect(() => {
    if (sleepMode !== 'minutes' || !sleepEndAt) {
      setSleepRemainText('');
      return;
    }
    const tick = () => {
      const diff = sleepEndAt - Date.now();
      if (diff <= 0) {
        clearGapTimer();
        audioEngine.stop();
        setSleepMode('off');
        setSleepMinutes(0);
        setSleepEndAt(null);
        setSleepRemainText('');
        return;
      }
      setSleepRemainText(formatSec(diff / 1000));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepMode, sleepEndAt]);

  const currentPoint = activeItems[currentIdx];
  const isCurrentActive = Boolean(currentPoint && audio.activePointId === currentPoint.id);
  const isPlaying = isCurrentActive && audio.status === 'playing';
  const isLoading = isCurrentActive && audio.status === 'loading';
  const isPaused = isCurrentActive && audio.status === 'paused';

  const handleMainPlayToggle = () => {
    if (!currentPoint) return;
    if (isPlaying) {
      clearGapTimer();
      audioEngine.pause();
    } else if (isPaused && audio.sourceKind === 'ai') {
      audioEngine.resume();
    } else {
      playAtIndex(currentIdx, true);
    }
  };

  const handleCycleRate = () => {
    const idx = PLAYBACK_RATES.indexOf(audio.rate);
    const next: PlaybackRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    audioEngine.setRate(next);
  };

  const handleCycleRepeat = () => {
    setRepeatCount((r) => (r === 1 ? 2 : r === 2 ? 3 : 1));
  };

  const applySleepOff = () => {
    setSleepMode('off');
    setSleepMinutes(0);
    setSleepEndAt(null);
    setSleepRemainText('');
    setShowSleepPanel(false);
    showToast('已关闭定时停止');
  };

  const applySleepAfterCurrent = () => {
    setSleepMode('after_current');
    setSleepMinutes(0);
    setSleepEndAt(null);
    setSleepRemainText('');
    setShowSleepPanel(false);
    showToast('将在播完当前这条后自动停止');
  };

  const applySleepMinutes = (mins: number) => {
    const clamped = Math.max(1, Math.min(180, Math.round(mins)));
    setSleepMode('minutes');
    setSleepMinutes(clamped);
    setSleepEndAt(Date.now() + clamped * 60 * 1000);
    setShowSleepPanel(false);
    showToast(`已设 ${clamped} 分钟后自动停止`);
  };

  const handleCustomSleepConfirm = () => {
    const val = parseInt(customMinutesDraft, 10);
    if (!Number.isFinite(val) || val < 1 || val > 180) {
      showToast('请输入 1～180 之间的分钟数');
      return;
    }
    applySleepMinutes(val);
  };

  const handleSelectVoice = (voiceId: string) => {
    audioEngine.setVoice(voiceId);
    const vp = getVoicePreset(voiceId);
    showToast(`已切换音色：${vp.name}（${vp.tag}）`);
  };

  const renderClozeReadable = (item: KnowledgePoint) => {
    if (item.blanks.length === 0) return item.content;
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    const sorted = [...item.blanks].sort((a, b) => a.start - b.start);
    sorted.forEach((b, idx) => {
      if (b.start > cursor) {
        parts.push(<span key={`t-${idx}`}>{item.content.slice(cursor, b.start)}</span>);
      }
      parts.push(
        <mark
          key={`b-${idx}`}
          className="rounded-md bg-[#FFF0C8] px-1 py-0.5 text-[#7A4400] font-bold"
        >
          {item.content.slice(b.start, b.end)}
        </mark>
      );
      cursor = b.end;
    });
    if (cursor < item.content.length) {
      parts.push(<span key="tail">{item.content.slice(cursor)}</span>);
    }
    return parts;
  };

  const progressPct =
    isCurrentActive && audio.duration > 0
      ? Math.min(100, Math.round((audio.currentTime / audio.duration) * 100))
      : 0;

  const sleepButtonLabel =
    sleepMode === 'after_current'
      ? '播完停'
      : sleepMode === 'minutes'
        ? sleepRemainText || `${sleepMinutes}分`
        : '定时';

  return (
    <div className="mx-auto max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pt-4 md:pt-6 pb-28 md:pb-10 space-y-4">
      {/* 顶栏 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onExit && (
            <button
              type="button"
              onClick={() => {
                clearGapTimer();
                audioEngine.stop();
                onExit();
              }}
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#F1E3D5] bg-white text-[#433226] cursor-pointer active:scale-95"
              aria-label="返回"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E9FBF2] border border-[#CBEFD9] p-0.5 shrink-0">
            <Mascot mood="audio" seed={`${selectedList}-${currentIdx}`} size={44} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-lg font-extrabold text-[#433226] leading-tight">磨耳朵连播</h1>
              {IS_BETA_CHANNEL && (
                <span className="rounded-full bg-[#EEF5FF] px-2 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                  BETA
                </span>
              )}
            </div>
            <div className="text-[11px] font-bold text-[#836C5B]">
              九月戴耳机陪听 · 5 套 AI 播音风格 · 锁屏可听
            </div>
          </div>
        </div>

        <span className="rounded-xl bg-[#FFF6E8] px-2.5 py-1 text-xs font-extrabold text-[#C8761A] tabular-nums">
          {activeItems.length > 0 ? `${currentIdx + 1}/${activeItems.length}` : '0/0'}
        </span>
      </div>

      {/* 歌单/播单切换胶囊 */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => {
            clearGapTimer();
            audioEngine.stop();
            setSelectedList('ai_sample');
            setCurrentIdx(0);
          }}
          className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
            selectedList === 'ai_sample'
              ? 'bg-[#433226] text-white'
              : 'bg-white text-[#5D493A] border border-[#F1E3D5]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-[#34B37E]" />
          <span>AI 语音精选 ({aiSampleItems.length})</span>
        </button>

        {wrongBookItems.length > 0 && (
          <button
            type="button"
            onClick={() => {
              clearGapTimer();
              audioEngine.stop();
              setSelectedList('wrong_book');
              setCurrentIdx(0);
            }}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              selectedList === 'wrong_book'
                ? 'bg-[#433226] text-white'
                : 'bg-white text-[#D94B63] border border-[#FAD2DB]'
            }`}
          >
            错题本 ({wrongBookItems.length})
          </button>
        )}

        {chapterLists.map((ch) => (
          <button
            key={ch.name}
            type="button"
            onClick={() => {
              clearGapTimer();
              audioEngine.stop();
              setSelectedList(ch.name);
              setCurrentIdx(0);
            }}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
              selectedList === ch.name
                ? 'bg-[#433226] text-white'
                : 'bg-white text-[#836C5B] border border-[#F1E3D5]'
            }`}
          >
            {ch.shortName}
            {ch.aiCount > 0 ? ` · ${ch.aiCount}AI` : ''}
          </button>
        ))}
      </div>

      {/* 当前朗读卡片 */}
      {currentPoint ? (
        <section className="mochi-card p-5 md:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="rounded-lg bg-[#FFF6E8] px-2.5 py-0.5 text-xs font-bold text-[#C8761A] truncate max-w-[195px]">
                {shortChapter(currentPoint.chapter)} · {currentPoint.topic}
              </span>
              {currentPoint.kind === 'choice' && (
                <>
                  <span className="rounded-lg bg-[#EEF5FF] px-2 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
                    {currentPoint.multi ? '多选' : '单选'}
                  </span>
                  {(currentPoint.correctAnswers?.length ?? 0) > 0 && (
                    <span className="rounded-lg bg-[#E9FBF2] px-2 py-0.5 text-[10px] font-extrabold text-[#1D7F57]">
                      答 {(currentPoint.correctAnswers ?? []).join('')}
                    </span>
                  )}
                </>
              )}
              {currentPoint.kind === 'qa' && (
                <span className="rounded-lg bg-[#F3EEFF] px-2 py-0.5 text-[10px] font-extrabold text-[#6E4BD1]">
                  问答
                </span>
              )}
            </div>

            {hasAiAudio(currentPoint.id) ? (
              <button
                type="button"
                onClick={() => {
                  setShowVoicePanel((v) => !v);
                  setShowSleepPanel(false);
                }}
                className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#E9FBF2] border border-[#BDECD5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#1D7F57] cursor-pointer active:scale-95"
              >
                <Volume2 className="h-3 w-3" />
                <span>{currentVoicePreset.name} · {currentVoicePreset.tag}</span>
              </button>
            ) : (
              <span className="shrink-0 rounded-full bg-[#FFF6E8] border border-[#F5E0BE] px-2.5 py-0.5 text-[11px] font-bold text-[#B87318]">
                系统语音兜底
              </span>
            )}
          </div>

          <div className="rounded-2xl bg-[#FFF9F2] border border-[#F3E7DA] p-4 max-h-64 overflow-y-auto space-y-2.5">
            <p className={`text-[15.5px] md:text-[17px] leading-[1.9] text-[#433226] break-words ${currentPoint.kind === 'qa' ? 'font-extrabold' : 'font-medium'}`}>
              {currentPoint.kind === 'choice' || currentPoint.kind === 'qa'
                ? currentPoint.content
                : renderClozeReadable(currentPoint)}
            </p>

            {currentPoint.kind === 'qa' && (currentPoint.answerPoints?.length ?? 0) > 0 && (
              <ol className="space-y-1.5 pt-1">
                {(currentPoint.answerPoints ?? []).map((line, i) => (
                  <li
                    key={i}
                    className="rounded-xl bg-white px-3 py-2 text-xs md:text-sm text-[#5D493A] leading-relaxed border border-[#EFE6FA] flex items-start gap-2"
                  >
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EFE8FF] text-[10px] font-black text-[#5E38C4]">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words">{line}</span>
                  </li>
                ))}
              </ol>
            )}

            {currentPoint.kind === 'choice' && currentPoint.options && (
              <div className="space-y-1.5 pt-1">
                {currentPoint.options.map((opt) => {
                  const isRight = (currentPoint.correctAnswers ?? []).includes(opt.key);
                  return (
                    <div
                      key={opt.key}
                      className={`rounded-xl px-2.5 py-1.5 text-xs md:text-sm leading-relaxed flex items-start gap-1.5 ${
                        isRight
                          ? 'bg-[#E9FBF2] text-[#1D7F57] font-bold border border-[#BDECD5]'
                          : 'bg-white/70 text-[#836C5B]'
                      }`}
                    >
                      <span className="font-extrabold shrink-0">{opt.key}.</span>
                      <span>{opt.text}</span>
                    </div>
                  );
                })}
                {currentPoint.examTip && (
                  <div className="rounded-xl bg-white px-3 py-2 text-xs text-[#6E5949] leading-relaxed border border-[#F1E3D5]">
                    <span className="font-extrabold text-[#C8761A]">解析：</span>
                    {currentPoint.examTip}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 音频进度条 */}
          <div className="space-y-1.5">
            <div
              className="h-2 w-full rounded-full bg-[#F3E7DA] overflow-hidden cursor-pointer"
              onClick={(e) => {
                if (!isCurrentActive || audio.duration <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                audioEngine.seek(ratio * audio.duration);
              }}
            >
              <div
                className="h-full rounded-full bg-[#4F92F5] transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-[#9B8574] tabular-nums">
              <span>{isCurrentActive ? formatSec(audio.currentTime) : '0:00'}</span>
              {audio.errorMsg ? (
                <span className="text-[#D13352] truncate px-2">{audio.errorMsg}</span>
              ) : (
                <span>
                  {isLoading
                    ? '加载音频中...'
                    : isPlaying
                      ? repeatCount > 1
                        ? `播放中 · 第 ${Math.min(repeatDoneRef.current + 1, repeatCount)}/${repeatCount} 遍`
                        : '播放中 · 支持锁屏连播'
                      : '点击播放开始磨耳朵'}
                </span>
              )}
              <span>{isCurrentActive && audio.duration > 0 ? formatSec(audio.duration) : '--:--'}</span>
            </div>
          </div>

          {/* 主控播放区 */}
          <div className="flex items-center justify-center gap-6 pt-1">
            <button
              type="button"
              onClick={() => playAtIndex(currentIdx - 1, true)}
              className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF6E8] text-[#5D493A] cursor-pointer active:scale-95"
              aria-label="上一条"
            >
              <SkipBack className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={handleMainPlayToggle}
              className="mochi-btn-primary flex h-16 w-16 items-center justify-center rounded-full shadow-md"
              aria-label={isPlaying ? '暂停' : '播放'}
            >
              {isLoading ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-7 w-7 fill-current" />
              ) : (
                <Play className="h-7 w-7 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => playAtIndex(currentIdx + 1, true)}
              className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF6E8] text-[#5D493A] cursor-pointer active:scale-95"
              aria-label="下一条"
            >
              <SkipForward className="h-5 w-5" />
            </button>
          </div>

          {/* 快捷控制栏：音色 / 倍速 / 重复 / 顺序 / 定时 */}
          <div className="grid grid-cols-5 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowVoicePanel((v) => !v);
                setShowSleepPanel(false);
              }}
              className={`rounded-xl border py-2 px-1 text-[11px] font-extrabold cursor-pointer active:scale-95 flex flex-col items-center justify-center gap-0.5 ${
                showVoicePanel
                  ? 'border-[#34B37E] bg-[#E9FBF2] text-[#1D7F57]'
                  : 'border-[#F1E3D5] bg-[#FFF9F2] text-[#433226]'
              }`}
            >
              <Mic2 className="h-3.5 w-3.5" />
              <span className="truncate max-w-full">{currentVoicePreset.name}</span>
            </button>

            <button
              type="button"
              onClick={handleCycleRate}
              className="rounded-xl border border-[#F1E3D5] bg-[#FFF9F2] py-2 px-1 text-[11px] font-extrabold text-[#433226] cursor-pointer active:scale-95 tabular-nums flex flex-col items-center justify-center gap-0.5"
            >
              <span className="text-xs leading-none">{audio.rate}x</span>
              <span className="text-[10px] text-[#836C5B]">倍速</span>
            </button>

            <button
              type="button"
              onClick={handleCycleRepeat}
              className={`rounded-xl border py-2 px-1 text-[11px] font-extrabold cursor-pointer active:scale-95 flex flex-col items-center justify-center gap-0.5 ${
                repeatCount > 1
                  ? 'border-[#C7DFFC] bg-[#EEF5FF] text-[#3272D4]'
                  : 'border-[#F1E3D5] bg-[#FFF9F2] text-[#5D493A]'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>读{repeatCount}遍</span>
            </button>

            <button
              type="button"
              onClick={() => setShuffleMode((v) => !v)}
              className={`rounded-xl border py-2 px-1 text-[11px] font-extrabold cursor-pointer active:scale-95 flex flex-col items-center justify-center gap-0.5 ${
                shuffleMode
                  ? 'border-[#C7DFFC] bg-[#EEF5FF] text-[#3272D4]'
                  : 'border-[#F1E3D5] bg-[#FFF9F2] text-[#5D493A]'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>{shuffleMode ? '随机' : '顺序'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowSleepPanel((v) => !v);
                setShowVoicePanel(false);
              }}
              className={`rounded-xl border py-2 px-1 text-[11px] font-extrabold cursor-pointer active:scale-95 flex flex-col items-center justify-center gap-0.5 tabular-nums ${
                sleepMode !== 'off' || showSleepPanel
                  ? 'border-[#B9A4F4] bg-[#F3EEFF] text-[#6E4BD1]'
                  : 'border-[#F1E3D5] bg-[#FFF9F2] text-[#5D493A]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              <span className="truncate max-w-full">{sleepButtonLabel}</span>
            </button>
          </div>

          {/* 展开面板 A：5 套 AI 语音风格选择 */}
          {showVoicePanel && (
            <div className="rounded-2xl border border-[#BDECD5] bg-[#F4FDF8] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#165E40] flex items-center gap-1.5">
                  <Mic2 className="h-3.5 w-3.5" />
                  选择 AI 播音风格（播放中点选可实时试听）
                </span>
                <button
                  type="button"
                  onClick={() => setShowVoicePanel(false)}
                  className="text-[#6E8F80] p-0.5 cursor-pointer"
                  aria-label="收起音色面板"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {VOICE_PRESETS.map((vp) => {
                  const active = audio.voiceId === vp.id;
                  return (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() => handleSelectVoice(vp.id)}
                      className={`rounded-xl border px-3 py-2 text-left flex items-center justify-between gap-2 transition-all cursor-pointer active:scale-[0.99] ${
                        active
                          ? 'border-[#34B37E] bg-white shadow-xs'
                          : 'border-[#D7EFE3] bg-white/70 hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-[#433226]">{vp.name}</span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                              active
                                ? 'bg-[#E9FBF2] text-[#1D7F57]'
                                : 'bg-[#FFF6E8] text-[#B87318]'
                            }`}
                          >
                            {vp.tag}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-[#836C5B] truncate mt-0.5">
                          {vp.desc}
                        </div>
                      </div>
                      {active && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#34B37E] text-white">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 展开面板 B：自选 + 自定义定时停止 */}
          {showSleepPanel && (
            <div className="rounded-2xl border border-[#DFD5FA] bg-[#F8F5FF] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#5334A8] flex items-center gap-1.5">
                  <Moon className="h-3.5 w-3.5" />
                  定时关闭设置
                </span>
                <button
                  type="button"
                  onClick={() => setShowSleepPanel(false)}
                  className="text-[#8B7AB8] p-0.5 cursor-pointer"
                  aria-label="收起定时面板"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={applySleepOff}
                  className={`rounded-xl px-3 py-1.5 text-xs font-extrabold cursor-pointer ${
                    sleepMode === 'off'
                      ? 'bg-[#6E4BD1] text-white'
                      : 'bg-white text-[#5D493A] border border-[#E5DCFA]'
                  }`}
                >
                  关闭
                </button>

                <button
                  type="button"
                  onClick={applySleepAfterCurrent}
                  className={`rounded-xl px-3 py-1.5 text-xs font-extrabold cursor-pointer ${
                    sleepMode === 'after_current'
                      ? 'bg-[#6E4BD1] text-white'
                      : 'bg-white text-[#5D493A] border border-[#E5DCFA]'
                  }`}
                >
                  播完当前条
                </button>

                {SLEEP_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => applySleepMinutes(m)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-extrabold cursor-pointer tabular-nums ${
                      sleepMode === 'minutes' && sleepMinutes === m
                        ? 'bg-[#6E4BD1] text-white'
                        : 'bg-white text-[#5D493A] border border-[#E5DCFA]'
                    }`}
                  >
                    {m} 分钟
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1 border-t border-[#E8E0FA]">
                <span className="text-xs font-bold text-[#6E5949] shrink-0">自定义</span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  inputMode="numeric"
                  value={customMinutesDraft}
                  onChange={(e) => setCustomMinutesDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCustomSleepConfirm();
                  }}
                  placeholder="1~180"
                  aria-label="自定义定时分钟数"
                  className="w-20 rounded-xl border border-[#DFD5FA] bg-white px-2.5 py-1.5 text-center text-xs font-extrabold text-[#433226] outline-none focus:border-[#6E4BD1] tabular-nums"
                />
                <span className="text-xs font-bold text-[#6E5949] shrink-0">分钟后停止</span>
                <button
                  type="button"
                  onClick={handleCustomSleepConfirm}
                  className="ml-auto rounded-xl bg-[#6E4BD1] px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer active:scale-95 shrink-0"
                >
                  确定
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="mochi-card p-8 text-center text-sm font-bold text-[#836C5B]">
          当前列表暂无可播条目
        </div>
      )}

      {/* 播放列表 */}
      {activeItems.length > 0 && (
        <section className="mochi-card p-4 space-y-2.5">
          <button
            type="button"
            onClick={() => setShowQueue((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-extrabold text-[#433226] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <ListMusic className="h-4 w-4 text-[#4F92F5]" />
              当前播单（共 {activeItems.length} 条）
            </span>
            {showQueue ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showQueue && (
            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
              {activeItems.slice(0, 60).map((item, idx) => {
                const selected = idx === currentIdx;
                const aiReady = hasAiAudio(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => playAtIndex(idx, true)}
                    className={`w-full rounded-xl px-3 py-2 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#EEF5FF] border border-[#9AC4FA]'
                        : 'bg-[#FFF9F2] hover:bg-[#FFF2E4] border border-transparent'
                    }`}
                  >
                    <span
                      className={`w-6 text-center text-[11px] font-extrabold tabular-nums shrink-0 ${
                        selected ? 'text-[#3272D4]' : 'text-[#A08A78]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#433226] truncate">{item.content}</div>
                      <div className="text-[10px] font-semibold text-[#9B8574] truncate">
                        {shortChapter(item.chapter)} · {item.topic}
                      </div>
                    </div>
                    {aiReady && (
                      <span className="shrink-0 rounded-md bg-[#E9FBF2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D7F57]">
                        AI
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
