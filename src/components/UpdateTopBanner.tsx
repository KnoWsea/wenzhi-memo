import React from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Mascot } from './Mascot';

/**
 * 极简可爱顶部更新弹窗
 */
export const UpdateTopBanner: React.FC = () => {
  const {
    showTopUpdateBanner,
    updateCheck,
    updatingData,
    dismissUpdateBanner,
    performUpdateNow,
  } = useAppStore();

  if (!showTopUpdateBanner || !updateCheck?.manifest) return null;

  const { manifest, hasAppUpdate, hasDataUpdate } = updateCheck;
  const tag = hasAppUpdate ? `v${manifest.appVersion}` : `题库 ${manifest.dataVersion}`;
  const note = manifest.releaseNotes?.[0] || manifest.releaseTitle || '有新版本可更新';

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 px-3 pt-2 safe-top pointer-events-none flex justify-center"
      role="dialog"
      aria-label="版本更新提醒"
    >
      <div className="pointer-events-auto w-full max-w-md animate-slide-down-pop rounded-[22px] border-2 border-[#F8B8C4] bg-white/96 backdrop-blur-md px-3.5 py-3 shadow-[0_12px_30px_rgba(242,102,125,0.2)]">
        <div className="flex items-center gap-2.5">
          <Mascot mood="update" size={44} className="shrink-0" />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-[#FFF0F3] px-2 py-0.5 text-[11px] font-extrabold text-[#E54865]">
                {tag}
              </span>
              <span className="text-xs font-extrabold text-[#433226] truncate">
                {manifest.releaseTitle || '发现新版本'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#836C5B] truncate">{note}</p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={updatingData}
              onClick={() => void performUpdateNow()}
              className="mochi-btn-primary inline-flex items-center gap-1 px-3 py-2 text-xs font-extrabold disabled:opacity-60"
            >
              {updatingData ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {hasDataUpdate && !hasAppUpdate ? '同步' : '更新'}
            </button>
            {!manifest.forceUpdate && (
              <button
                type="button"
                onClick={dismissUpdateBanner}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#A08A78] hover:bg-[#FFF3E8] cursor-pointer"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
