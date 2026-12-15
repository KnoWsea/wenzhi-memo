import { useSyncExternalStore } from 'react';
import {
  AI_AUDIO_IDS,
  AI_AUDIO_IDS_BY_VOICE,
  DEFAULT_VOICE_ID,
  VOICE_PRESETS,
  type VoicePreset,
} from '../data/audioManifest';
import { DEFAULT_GITHUB_REPO } from './updateService';
import type { KnowledgePoint } from '../types';

export type PlaybackRate = 0.8 | 1.0 | 1.25 | 1.5 | 2.0;
export const PLAYBACK_RATES: PlaybackRate[] = [0.8, 1.0, 1.25, 1.5, 2.0];

export interface AudioPlayerState {
  activePointId: string | null;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  sourceKind: 'ai' | 'tts' | null;
  currentTime: number;
  duration: number;
  rate: PlaybackRate;
  voiceId: string;
  errorMsg: string;
}

const AUDIO_CACHE_NAME = 'laodiudiu-audio-v2';
const RATE_STORAGE_KEY = 'wenzhi_audio_rate_v1';
const VOICE_STORAGE_KEY = 'wenzhi_audio_voice_v1';

function loadSavedRate(): PlaybackRate {
  try {
    const raw = Number(localStorage.getItem(RATE_STORAGE_KEY));
    if (PLAYBACK_RATES.includes(raw as PlaybackRate)) {
      return raw as PlaybackRate;
    }
  } catch {
    // ignore
  }
  return 1.0;
}

function loadSavedVoice(): string {
  try {
    const saved = localStorage.getItem(VOICE_STORAGE_KEY);
    if (saved && VOICE_PRESETS.some((v) => v.id === saved)) {
      return saved;
    }
  } catch {
    // ignore
  }
  return DEFAULT_VOICE_ID;
}

function shortChapter(chapter: string): string {
  return chapter.replace(/^第[一二三四五六七八九十百\d]+章\s*/, '');
}

export function getVoicePreset(voiceId: string): VoicePreset {
  return VOICE_PRESETS.find((v) => v.id === voiceId) ?? VOICE_PRESETS[0];
}

export function hasAiAudio(pointId: string, voiceId?: string): boolean {
  if (voiceId && AI_AUDIO_IDS_BY_VOICE[voiceId]?.has(pointId)) return true;
  return AI_AUDIO_IDS.has(pointId);
}

export function resolveAiVoiceForPoint(pointId: string, preferredVoiceId: string): string | null {
  if (AI_AUDIO_IDS_BY_VOICE[preferredVoiceId]?.has(pointId)) return preferredVoiceId;
  if (AI_AUDIO_IDS_BY_VOICE[DEFAULT_VOICE_ID]?.has(pointId)) return DEFAULT_VOICE_ID;
  for (const vp of VOICE_PRESETS) {
    if (AI_AUDIO_IDS_BY_VOICE[vp.id]?.has(pointId)) return vp.id;
  }
  return null;
}

/**
 * 把挖空题/选择题整理成自然流畅的中文朗读稿（用于系统 TTS 兜底）
 */
export function buildClientSpeechText(point: KnowledgePoint): string {
  if (point.kind === 'qa') {
    const ansLines = (point.answerPoints ?? [])
      .map((line, i) => `第${i + 1}点：${line.trim()}`)
      .join(' ');
    return ansLines ? `面试问题：${point.content.trim()}。参考回答：${ansLines}` : point.content.trim();
  }
  if (point.kind === 'choice' && point.options && point.options.length > 0) {
    const spokenStem = point.content.replace(/[（(]\s*[）)]/g, '……');
    const optMap = new Map(point.options.map((o) => [o.key, o.text]));
    const ansKeys = point.correctAnswers ?? [];
    const ansTexts = ansKeys.map((k) => optMap.get(k)).filter((x): x is string => Boolean(x));
    const prefix = point.multi || ansKeys.length > 1 ? '多选题。' : '';
    const ansPart =
      ansTexts.length > 1
        ? `正确答案有${ansTexts.length}项：${ansTexts.join('；')}。`
        : ansTexts.length === 1
          ? `正确答案是：${ansTexts[0]}。`
          : `正确答案是：${ansKeys.join('')}。`;
    const tip = (point.examTip || '').trim();
    const shortTip = tip.length > 95 ? `${tip.slice(0, 95)}。` : tip;
    if (shortTip && shortTip.length >= 12 && shortTip !== ansTexts[0]) {
      return `${prefix}${spokenStem} ${ansPart}解析：${shortTip}`;
    }
    return `${prefix}${spokenStem} ${ansPart}`;
  }
  return point.content.trim();
}

function buildAudioCandidateUrls(voiceId: string, pointId: string): string[] {
  const urls: string[] = [];
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === '127.0.0.1' || host === 'localhost') {
      urls.push(`/audio/${voiceId}/${pointId}.mp3`);
      urls.push(`./audio/${voiceId}/${pointId}.mp3`);
    } else if (window.location.origin.includes('github.io')) {
      urls.push(`https://knowsea.github.io/wenzhi-memo/audio/${voiceId}/${pointId}.mp3`);
    }
  }
  const [owner, repo] = DEFAULT_GITHUB_REPO.split('/');
  const add = (u: string) => {
    if (!urls.includes(u)) urls.push(u);
  };
  add(`https://fastly.jsdelivr.net/gh/${owner}/${repo}@main/docs/audio/${voiceId}/${pointId}.mp3`);
  add(`https://gcore.jsdelivr.net/gh/${owner}/${repo}@main/docs/audio/${voiceId}/${pointId}.mp3`);
  add(`https://${owner.toLowerCase()}.github.io/${repo}/audio/${voiceId}/${pointId}.mp3`);
  add(`https://gh-proxy.com/https://raw.githubusercontent.com/${owner}/${repo}/main/docs/audio/${voiceId}/${pointId}.mp3`);
  return urls;
}

class AudioEngine {
  private state: AudioPlayerState = {
    activePointId: null,
    status: 'idle',
    sourceKind: null,
    currentTime: 0,
    duration: 0,
    rate: loadSavedRate(),
    voiceId: loadSavedVoice(),
    errorMsg: '',
  };

  private listeners = new Set<() => void>();
  private audioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private playToken = 0;
  private onEndedCallback: (() => void) | null = null;
  private lastPoint: KnowledgePoint | null = null;
  private navHandlers: { onPrev?: () => void; onNext?: () => void } = {};

  private ensureAudioEl(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl;
    const el = new Audio();
    el.preload = 'auto';
    (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;

    el.addEventListener('timeupdate', () => {
      if (this.state.sourceKind !== 'ai') return;
      this.patchState({
        currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        duration: Number.isFinite(el.duration) ? el.duration : this.state.duration,
      });
    });

    el.addEventListener('loadedmetadata', () => {
      if (this.state.sourceKind !== 'ai') return;
      this.patchState({
        duration: Number.isFinite(el.duration) ? el.duration : 0,
      });
    });

    el.addEventListener('playing', () => {
      if (this.state.sourceKind !== 'ai') return;
      el.playbackRate = this.state.rate;
      this.patchState({ status: 'playing', errorMsg: '' });
      this.updateMediaSessionPlayback('playing');
    });

    el.addEventListener('pause', () => {
      if (this.state.sourceKind !== 'ai') return;
      if (!el.ended && this.state.status === 'playing') {
        this.patchState({ status: 'paused' });
        this.updateMediaSessionPlayback('paused');
      }
    });

    el.addEventListener('ended', () => {
      if (this.state.sourceKind !== 'ai') return;
      const cb = this.onEndedCallback;
      if (cb) {
        cb();
      } else {
        this.patchState({ status: 'idle', currentTime: 0 });
        this.updateMediaSessionPlayback('none');
      }
    });

    el.addEventListener('error', () => {
      if (this.state.sourceKind !== 'ai') return;
      this.patchState({ status: 'error', errorMsg: '音频加载失败，请稍后重试' });
    });

    this.audioEl = el;
    return el;
  }

  private patchState(partial: Partial<AudioPlayerState>) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): AudioPlayerState => this.state;

  setMediaNavHandlers(handlers: { onPrev?: () => void; onNext?: () => void }) {
    this.navHandlers = handlers;
    this.bindMediaSessionActions();
  }

  private updateMediaSessionMetadata(point: KnowledgePoint) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const MediaMeta = (window as Window & { MediaMetadata?: typeof MediaMetadata }).MediaMetadata;
      if (MediaMeta) {
        const vp = getVoicePreset(this.state.voiceId);
        navigator.mediaSession.metadata = new MediaMeta({
          title: point.topic || point.title || '知识点朗读',
          artist: `丢丢背诵 · ${shortChapter(point.chapter)}`,
          album: `AI 磨耳朵 · ${vp.name}`,
        });
      }
      this.bindMediaSessionActions();
    } catch {
      // ignore unsupported browsers
    }
  }

  private updateMediaSessionPlayback(state: 'none' | 'paused' | 'playing') {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // ignore
    }
  }

  private bindMediaSessionActions() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const setHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // ignore unsupported action
      }
    };
    setHandler('play', () => this.resume());
    setHandler('pause', () => this.pause());
    setHandler('stop', () => this.stop());
    setHandler('previoustrack', this.navHandlers.onPrev ? () => this.navHandlers.onPrev?.() : null);
    setHandler('nexttrack', this.navHandlers.onNext ? () => this.navHandlers.onNext?.() : null);
  }

  private revokeObjectUrl() {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  private stopTts() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  setRate(rate: PlaybackRate) {
    try {
      localStorage.setItem(RATE_STORAGE_KEY, String(rate));
    } catch {
      // ignore
    }
    if (this.audioEl) {
      this.audioEl.playbackRate = rate;
    }
    this.patchState({ rate });
  }

  setVoice(voiceId: string) {
    if (!VOICE_PRESETS.some((v) => v.id === voiceId)) return;
    if (this.state.voiceId === voiceId) return;
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, voiceId);
    } catch {
      // ignore
    }
    const wasPlaying = this.state.status === 'playing' || this.state.status === 'loading';
    const curPoint = this.lastPoint;
    const curEnded = this.onEndedCallback ?? undefined;
    this.patchState({ voiceId });

    // 如果当前正在播，立即用新音色无缝重播当前条，方便实时试听对比风格
    if (wasPlaying && curPoint) {
      void this.playPoint(curPoint, { onEnded: curEnded });
    }
  }

  seek(sec: number) {
    if (!this.audioEl || this.state.sourceKind !== 'ai') return;
    const clamped = Math.max(0, Math.min(this.audioEl.duration || 0, sec));
    this.audioEl.currentTime = clamped;
    this.patchState({ currentTime: clamped });
  }

  pause() {
    if (this.state.sourceKind === 'ai' && this.audioEl) {
      this.audioEl.pause();
      this.patchState({ status: 'paused' });
      this.updateMediaSessionPlayback('paused');
    } else if (this.state.sourceKind === 'tts') {
      this.stopTts();
      this.patchState({ status: 'paused' });
      this.updateMediaSessionPlayback('paused');
    }
  }

  resume() {
    if (this.state.sourceKind === 'ai' && this.audioEl && this.state.status === 'paused') {
      this.audioEl.playbackRate = this.state.rate;
      void this.audioEl.play().catch(() => {
        this.patchState({ status: 'error', errorMsg: '请点击播放按钮恢复声音' });
      });
    }
  }

  stop() {
    this.playToken += 1;
    this.onEndedCallback = null;
    this.lastPoint = null;
    this.stopTts();
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
    this.patchState({
      activePointId: null,
      status: 'idle',
      sourceKind: null,
      currentTime: 0,
      duration: 0,
      errorMsg: '',
    });
    this.updateMediaSessionPlayback('none');
  }

  private async fetchAiAudioBlob(voiceId: string, pointId: string): Promise<Blob | null> {
    const cacheKey = `https://laodiudiu-audio.local/${voiceId}/${pointId}.mp3`;
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        const cached = await cache.match(cacheKey);
        if (cached) {
          const blob = await cached.blob();
          if (blob.size > 1024) return blob;
        }
      } catch {
        // ignore cache errors
      }
    }

    const urls = buildAudioCandidateUrls(voiceId, pointId);
    for (const url of urls) {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 8000);
        const res = await fetch(url, { mode: 'cors', signal: controller.signal });
        window.clearTimeout(timer);
        if (!res.ok) continue;
        const ctype = (res.headers.get('content-type') || '').toLowerCase();
        if (ctype.includes('text/html')) continue;
        const clone = res.clone();
        const blob = await res.blob();
        if (blob.size <= 1024) continue;
        if (typeof caches !== 'undefined') {
          try {
            const cache = await caches.open(AUDIO_CACHE_NAME);
            await cache.put(cacheKey, clone);
          } catch {
            // ignore quota errors
          }
        }
        return blob;
      } catch {
        // try next mirror
      }
    }
    return null;
  }

  private playWithSystemTts(point: KnowledgePoint, token: number, onEnded?: () => void) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.patchState({
        status: 'error',
        sourceKind: 'tts',
        errorMsg: '该条暂未生成AI语音，且当前设备不支持系统朗读',
      });
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const text = buildClientSpeechText(point);
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = this.state.rate;
      const voices = window.speechSynthesis.getVoices();
      const zhVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('zh-cn')) ??
        voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
      if (zhVoice) utter.voice = zhVoice;

      utter.onstart = () => {
        if (this.playToken !== token) return;
        this.patchState({ status: 'playing', sourceKind: 'tts', errorMsg: '' });
      };
      utter.onend = () => {
        if (this.playToken !== token) return;
        if (onEnded) {
          onEnded();
        } else {
          this.patchState({ status: 'idle', currentTime: 0 });
        }
      };
      utter.onerror = () => {
        if (this.playToken !== token) return;
        this.patchState({
          status: 'error',
          sourceKind: 'tts',
          errorMsg: '系统朗读不可用，请优先听 AI 语音精选',
        });
      };

      this.patchState({
        activePointId: point.id,
        status: 'playing',
        sourceKind: 'tts',
        currentTime: 0,
        duration: 0,
        errorMsg: '',
      });
      window.speechSynthesis.speak(utter);
    } catch {
      this.patchState({
        status: 'error',
        sourceKind: 'tts',
        errorMsg: '系统朗读启动失败',
      });
    }
  }

  async playPoint(point: KnowledgePoint, options?: { onEnded?: () => void }): Promise<void> {
    const token = ++this.playToken;
    this.lastPoint = point;
    this.onEndedCallback = options?.onEnded ?? null;
    this.stopTts();
    if (this.audioEl) {
      this.audioEl.pause();
    }

    this.updateMediaSessionMetadata(point);

    const resolvedVoice = resolveAiVoiceForPoint(point.id, this.state.voiceId);
    if (!resolvedVoice) {
      this.playWithSystemTts(point, token, options?.onEnded);
      return;
    }

    this.patchState({
      activePointId: point.id,
      status: 'loading',
      sourceKind: 'ai',
      currentTime: 0,
      duration: 0,
      errorMsg: '',
    });

    const el = this.ensureAudioEl();
    const blob = await this.fetchAiAudioBlob(resolvedVoice, point.id);
    if (this.playToken !== token) return;

    if (blob) {
      this.revokeObjectUrl();
      const objUrl = URL.createObjectURL(blob);
      this.activeObjectUrl = objUrl;
      el.src = objUrl;
      el.playbackRate = this.state.rate;
      try {
        await el.play();
        if (this.playToken !== token) return;
        el.playbackRate = this.state.rate;
        this.patchState({ status: 'playing', errorMsg: '' });
        this.updateMediaSessionPlayback('playing');
        return;
      } catch {
        if (this.playToken !== token) return;
        this.patchState({ status: 'paused', errorMsg: '请轻点播放按钮启动音频' });
        return;
      }
    }

    const directUrl = buildAudioCandidateUrls(resolvedVoice, point.id)[0];
    if (directUrl) {
      el.src = directUrl;
      el.playbackRate = this.state.rate;
      try {
        await el.play();
        if (this.playToken !== token) return;
        this.patchState({ status: 'playing', errorMsg: '' });
        return;
      } catch {
        // fall through to system TTS
      }
    }
    if (this.playToken !== token) return;
    this.playWithSystemTts(point, token, options?.onEnded);
  }

  togglePoint(point: KnowledgePoint) {
    if (
      this.state.activePointId === point.id &&
      (this.state.status === 'playing' || this.state.status === 'loading')
    ) {
      this.stop();
    } else {
      void this.playPoint(point);
    }
  }
}

export const audioEngine = new AudioEngine();

export function useAudioState(): AudioPlayerState {
  return useSyncExternalStore(audioEngine.subscribe, audioEngine.getSnapshot);
}
