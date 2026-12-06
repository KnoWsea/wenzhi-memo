import React from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import { audioEngine, hasAiAudio, useAudioState } from '../engine/audioEngine';
import type { KnowledgePoint } from '../types';

interface SpeakButtonProps {
  point: KnowledgePoint;
  compact?: boolean;
}

export const SpeakButton: React.FC<SpeakButtonProps> = ({ point, compact = false }) => {
  const audio = useAudioState();
  const isCurrent = audio.activePointId === point.id;
  const isLoading = isCurrent && audio.status === 'loading';
  const isPlaying = isCurrent && audio.status === 'playing';
  const aiReady = hasAiAudio(point.id);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        audioEngine.togglePoint(point);
      }}
      title={aiReady ? 'AI 真人语音朗读' : '语音朗读（系统语音）'}
      aria-label={isPlaying ? '停止朗读' : '朗读知识点'}
      className={`inline-flex items-center gap-1 rounded-xl font-extrabold transition-all cursor-pointer active:scale-95 shrink-0 ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${
        isPlaying || isLoading
          ? 'bg-[#4F92F5] text-white shadow-xs'
          : aiReady
            ? 'bg-[#E9FBF2] text-[#1D7F57] border border-[#BDECD5] hover:bg-[#D9F7E9]'
            : 'bg-[#FFF6E8] text-[#B87318] border border-[#F5E0BE] hover:bg-[#FCEFD9]'
      }`}
    >
      {isLoading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : isPlaying ? (
        <Square className="h-3 w-3 fill-current" />
      ) : (
        <Volume2 className="h-3.5 w-3.5" />
      )}
      {!compact && <span>{isLoading ? '加载' : isPlaying ? '停止' : aiReady ? 'AI听' : '朗读'}</span>}
      {compact && aiReady && !isPlaying && !isLoading && (
        <span className="text-[9px] font-black opacity-85">AI</span>
      )}
    </button>
  );
};
