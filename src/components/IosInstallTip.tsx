import React, { useState } from 'react';
import { Share, X } from 'lucide-react';
import { getRuntimePlatform } from '../engine/updateService';

const DISMISS_KEY = 'laodiudiu_ios_pwa_tip_dismissed';

/**
 * 仅在 iPhone Safari 浏览器网页中打开（尚未添加到主屏幕）时显示的极简一行引导
 */
export const IosInstallTip: React.FC = () => {
  const [visible, setVisible] = useState(() => {
    if (getRuntimePlatform() !== 'web') return false;
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    if (!isIos || isStandalone) return false;
    try {
      return localStorage.getItem(DISMISS_KEY) !== '1';
    } catch {
      return true;
    }
  });

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {}
  };

  return (
    <div className="fixed inset-x-0 bottom-[74px] z-30 px-3 pointer-events-none flex justify-center">
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-[var(--border-soft)] bg-white/95 backdrop-blur-md px-3 py-2 shadow-md flex items-center justify-between gap-2 text-xs text-[#433226]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Share className="h-4 w-4 shrink-0 text-[var(--primary)]" />
          <span className="truncate font-bold">点底部「分享」→「添加到主屏幕」，像原生 App 一样全屏用</span>
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 rounded-full p-1 text-[#A08A78] cursor-pointer"
          aria-label="关闭提示"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
