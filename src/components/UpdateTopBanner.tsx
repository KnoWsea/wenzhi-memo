import React from 'react';
import { Download, Loader2, Sparkles, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Mascot } from './Mascot';

function formatSpeed(bps?: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}M`;
  return `${Math.round(bytes / 1024)}K`;
}

/**
 * 极简可爱顶部更新弹窗（支持 ~200KB 极速热更新 + 多节点加速 APK 下载进度与实时网速）
 */
export const UpdateTopBanner: React.FC = () => {
  const {
    showTopUpdateBanner,
    updateCheck,
    updatingData,
    downloadingApk,
    downloadProgress,
    pendingApkFile,
    dismissUpdateBanner,
    performUpdateNow,
  } = useAppStore();

  if (!showTopUpdateBanner || !updateCheck?.manifest) return null;

  const { manifest, hasAppUpdate, hasBundleUpdate, hasDataUpdate } = updateCheck;
  const tag = hasAppUpdate
    ? `v${manifest.appVersion}`
    : hasBundleUpdate
      ? `极速热更 ${manifest.bundleVersion}`
      : `题库 ${manifest.dataVersion}`;

  const pct = downloadProgress && downloadProgress.progress >= 0 ? downloadProgress.progress : null;
  const busy = updatingData || downloadingApk;

  let subtitle = manifest.releaseNotes?.[0] || manifest.releaseTitle || '有新版本可更新';
  if (downloadingApk) {
    const label = downloadProgress?.stage === 'ota' ? '极速热更中' : '加速下载中';
    const spd = formatSpeed(downloadProgress?.speedBytesPerSec);
    const sz =
      downloadProgress?.downloadedBytes && downloadProgress?.totalBytes
        ? `${formatSize(downloadProgress.downloadedBytes)}/${formatSize(downloadProgress.totalBytes)}`
        : '';
    subtitle = [label, pct !== null ? `${pct}%` : '', sz, spd].filter(Boolean).join(' · ');
  } else if (pendingApkFile) {
    subtitle = '安装包已就绪，点右侧安装';
  }

  const btnText = downloadingApk
    ? pct !== null
      ? `${pct}%`
      : '下载中'
    : pendingApkFile
      ? '安装'
      : hasBundleUpdate
        ? '秒更'
        : hasDataUpdate && !hasAppUpdate
          ? '同步'
          : '更新';

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 px-3 md:pl-56 lg:pl-64 md:pr-6 pt-2 safe-top pointer-events-none flex justify-center"
      role="dialog"
      aria-label="版本更新提醒"
    >
      <div className="pointer-events-auto w-full max-w-md md:max-w-lg animate-slide-down-pop overflow-hidden rounded-[22px] border-2 border-[var(--primary)] bg-white/96 backdrop-blur-md shadow-[0_12px_30px_rgba(67,50,38,0.16)]">
        <div className="px-3.5 py-3 flex items-center gap-2.5">
          <Mascot mood="update" size={44} className="shrink-0" />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--primary-dark)]">
                {tag}
              </span>
              <span className="text-xs font-extrabold text-[#433226] truncate">
                {manifest.releaseTitle || '发现新版本'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#836C5B] truncate tabular-nums">{subtitle}</p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => void performUpdateNow()}
              className="mochi-btn-primary inline-flex items-center gap-1 px-3 py-2 text-xs font-extrabold disabled:opacity-70 tabular-nums"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : hasBundleUpdate ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {btnText}
            </button>
            {!manifest.forceUpdate && !busy && (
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

        {downloadingApk && (
          <div className="h-1.5 w-full bg-[var(--primary-soft)]">
            <div
              className="h-full bg-[var(--primary)] transition-all duration-150"
              style={{ width: `${pct !== null ? Math.max(5, pct) : 35}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
