import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  CURRENT_APP_VERSION,
  DEFAULT_GITHUB_REPO,
} from '../engine/updateService';
import { THEMES } from '../data/themes';
import { Mascot } from '../components/Mascot';
import type { ClozeDensity, PracticeMode } from '../types';

export const AboutPage: React.FC = () => {
  const {
    bank,
    settings,
    updateCheck,
    checkingUpdate,
    updateSettings,
    triggerCheckUpdate,
    resetAllProgress,
    showToast,
  } = useAppStore();

  const [serverDraft, setServerDraft] = useState(settings.updateServerUrl || DEFAULT_GITHUB_REPO);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const hasNewVersion = Boolean(
    updateCheck?.hasAppUpdate || updateCheck?.hasBundleUpdate || updateCheck?.hasDataUpdate
  );

  const handleSaveSource = () => {
    const cleaned = serverDraft.trim().replace(/\/+$/, '') || DEFAULT_GITHUB_REPO;
    setServerDraft(cleaned);
    updateSettings({ updateServerUrl: cleaned });
    showToast('已保存');
    window.setTimeout(() => {
      void triggerCheckUpdate(true);
    }, 80);
  };

  return (
    <div className="mx-auto max-w-md md:max-w-2xl lg:max-w-3xl px-4 md:px-6 pt-5 md:pt-6 pb-28 md:pb-10 space-y-4 md:space-y-5">
      {/* 极简品牌与版本 */}
      <header className="mochi-card p-5 md:p-6 text-center space-y-2.5">
        <Mascot mood={hasNewVersion ? 'update' : 'happy'} size={76} className="mx-auto" />
        <h1 className="text-lg md:text-xl font-extrabold text-[#433226]">老丢丢背诵</h1>
        <div className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-cream)] border border-[var(--border-soft)] px-3 py-1 text-xs font-bold text-[#836C5B] tabular-nums">
          <span>v{CURRENT_APP_VERSION}</span>
          <span>·</span>
          <span>题库 {bank.dataVersion}</span>
        </div>

        <div className="pt-2 max-w-xs mx-auto">
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void triggerCheckUpdate(true)}
            className="mochi-btn-primary w-full py-3 text-sm font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {checkingUpdate ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {checkingUpdate ? '检查中...' : '检查更新'}
          </button>
        </div>

        {updateCheck && (
          <div
            className={`text-xs font-bold pt-1 ${
              updateCheck.error
                ? 'text-[#D13352]'
                : hasNewVersion
                  ? 'text-[#C8761A]'
                  : 'text-[#259164] inline-flex items-center gap-1'
            }`}
          >
            {updateCheck.error ? (
              updateCheck.error
            ) : hasNewVersion && updateCheck.manifest ? (
              `发现新版 v${updateCheck.manifest.appVersion}`
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                已是最新
              </>
            )}
          </div>
        )}
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 主题切换卡片 */}
        <section className="mochi-card p-4 space-y-2.5">
        <div className="text-xs font-extrabold text-[#433226]">主题配色</div>
        <div className="grid grid-cols-4 gap-2">
          {THEMES.map((t) => {
            const active = (settings.theme || 'strawberry') === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => updateSettings({ theme: t.id })}
                className={`flex flex-col items-center gap-1.5 rounded-2xl border-2 py-2.5 px-1 transition-all cursor-pointer active:scale-95 ${
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                    : 'border-[var(--border-soft)] bg-[var(--bg-cream)]'
                }`}
              >
                <span
                  className="flex h-7 w-7 items-center justify-center rounded-full text-white shadow-xs"
                  style={{ backgroundColor: t.swatch }}
                >
                  {active && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
                <span className="text-xs font-extrabold text-[#433226]">{t.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 偏好设置 */}
      <section className="mochi-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-[#433226]">答题方式</span>
          <div className="inline-flex rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] p-0.5">
            {(
              [
                ['pick', '点选'],
                ['type', '默写'],
                ['reveal', '自测'],
              ] as Array<[PracticeMode, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => updateSettings({ practiceMode: k })}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  settings.practiceMode === k ? 'bg-[var(--primary)] text-white' : 'text-[#836C5B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-[#433226]">挖空数量</span>
          <div className="inline-flex rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] p-0.5">
            {(
              [
                ['light', '轻度'],
                ['standard', '标准'],
                ['hard', '多空'],
              ] as Array<[ClozeDensity, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => updateSettings({ clozeDensity: k })}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  settings.clozeDensity === k ? 'bg-[#F59E3F] text-white' : 'text-[#836C5B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>
      </div>

      {/* 折叠高级项 */}
      <section className="mochi-card p-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-extrabold text-[#836C5B] cursor-pointer"
        >
          <span>更新源与数据</span>
          {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showAdvanced && (
          <div className="mt-3 pt-3 border-t border-[var(--border-soft)] space-y-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#836C5B]">GitHub 更新仓库 / 地址</div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serverDraft}
                  onChange={(e) => setServerDraft(e.target.value)}
                  placeholder={DEFAULT_GITHUB_REPO}
                  className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] px-3 py-2 text-xs font-semibold text-[#433226] outline-none focus:border-[var(--primary)]"
                />
                <button
                  type="button"
                  onClick={handleSaveSource}
                  className="mochi-btn-soft shrink-0 px-3 py-2 text-xs font-extrabold text-[var(--primary-dark)]"
                >
                  保存
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-bold text-[#433226]">自动检查更新</span>
              <input
                type="checkbox"
                checked={settings.autoCheckUpdate}
                onChange={(e) => updateSettings({ autoCheckUpdate: e.target.checked })}
                className="h-4 w-4 accent-[var(--primary)] cursor-pointer"
              />
            </label>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="w-full rounded-xl border border-[#FAD2DB] py-2 text-xs font-bold text-[#D13352] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空学习记录
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="mochi-btn-soft flex-1 py-2 text-xs font-bold"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAllProgress();
                    setConfirmReset(false);
                  }}
                  className="flex-1 rounded-xl bg-[#E54865] py-2 text-xs font-extrabold text-white cursor-pointer"
                >
                  确认清空
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
