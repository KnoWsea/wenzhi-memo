import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Cloud,
  CloudOff,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Trash2,
  User,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  BETA_MANIFEST_URL,
  DEFAULT_GITHUB_REPO,
  EFFECTIVE_APP_VERSION,
  IS_BETA_CHANNEL,
  isAudioFeatureEnabled,
  isCanaryAccount,
  readClipboardTextSafe,
} from '../engine/updateService';
import { audioEngine, useAudioState } from '../engine/audioEngine';
import { VOICE_PRESETS } from '../data/audioManifest';
import {
  buildDownloadLinkWithSync,
  DEFAULT_SYNC_REPO,
  parseSyncInput,
} from '../engine/syncService';
import { THEMES } from '../data/themes';
import { Mascot } from '../components/Mascot';
import type { ClozeDensity, PracticeMode } from '../types';

function formatLastSynced(ts: number | null): string {
  if (!ts) return '尚未同步';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return '刚刚同步';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前同步`;
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm} 同步`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface AboutPageProps {
  onBack?: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onBack }) => {
  const {
    bank,
    settings,
    authSession,
    syncConfig,
    syncStatus,
    syncError,
    hasUnsyncedChanges,
    lastSyncedAt,
    syncNow,
    saveSyncConfig,
    logoutAccount,
    updateCheck,
    checkingUpdate,
    updateSettings,
    triggerCheckUpdate,
    resetAllProgress,
    showToast,
  } = useAppStore();

  const [serverDraft, setServerDraft] = useState(settings.updateServerUrl || DEFAULT_GITHUB_REPO);
  const [syncInputDraft, setSyncInputDraft] = useState('');
  const [savingSyncKey, setSavingSyncKey] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [invitePaste, setInvitePaste] = useState('');
  const [activatingInvite, setActivatingInvite] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const audio = useAudioState();
  const audioEnabled = isAudioFeatureEnabled(authSession?.usernameKey);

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

  const handleUpdateSyncKey = async () => {
    if (!syncInputDraft.trim()) {
      showToast('请先粘贴新的云同步口令');
      return;
    }
    setSavingSyncKey(true);
    try {
      const cfg = await saveSyncConfig(syncInputDraft.trim());
      setSyncInputDraft('');
      showToast(`已绑定云同步仓 ${cfg.repo}`);
      void syncNow(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '口令验证失败');
    } finally {
      setSavingSyncKey(false);
    }
  };

  const handleCopyDownloadLink = async () => {
    const hasCfg = Boolean(syncConfig?.token);
    const link = hasCfg
      ? buildDownloadLinkWithSync(syncConfig!.repo, syncConfig!.token)
      : buildDownloadLinkWithSync();
    const ok = await copyText(link);
    showToast(
      ok
        ? hasCfg
          ? '已复制下载链接（已附带家庭免填配置）'
          : '已复制下载链接（绑定云同步后再复制可自动免填 Token）'
        : '复制失败，请手动重试'
    );
  };

  const applyInviteRaw = async (rawText: string) => {
    const raw = rawText.trim();
    const parsed = parseSyncInput(raw);
    if (!parsed?.token) {
      showToast('未识别到有效邀请链接');
      setShowPasteBox(true);
      return;
    }
    setActivatingInvite(true);
    try {
      await saveSyncConfig(raw);
      setInvitePaste('');
      setShowPasteBox(false);
      showToast('已一键激活，以后永久免填！');
      void syncNow(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '云同步校验失败');
    } finally {
      setActivatingInvite(false);
    }
  };

  const handleQuickPasteInvite = async () => {
    const txt = await readClipboardTextSafe();
    if (txt && (txt.includes('LDD1:') || /(?:sync|setup)=/.test(txt) || /(?:github_pat_|gh[pous]_)/.test(txt))) {
      await applyInviteRaw(txt);
      return;
    }
    setShowPasteBox((v) => !v);
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutAccount();
    } finally {
      setLoggingOut(false);
      setConfirmLogout(false);
    }
  };

  return (
    <div className="mx-auto max-w-md md:max-w-2xl lg:max-w-3xl px-4 md:px-6 pt-5 md:pt-6 pb-28 md:pb-10 space-y-4 md:space-y-5">
      {onBack && (
        <div className="md:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 rounded-2xl border border-[var(--border-soft)] bg-white px-3 py-1.5 text-xs font-extrabold text-[#433226] shadow-sm active:scale-95 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            返回
          </button>
          <span className="text-sm font-extrabold text-[#433226]">设置与关于</span>
        </div>
      )}
      {/* 我的账号与 GitHub 云同步卡片 */}
      {authSession && (
        <section className="mochi-card p-4 md:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-dark)]">
                <User className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold text-[#433226] truncate">
                    {authSession.username}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold shrink-0 ${
                      syncStatus === 'syncing'
                        ? 'bg-[#EEF5FF] text-[#3272D4]'
                        : syncStatus === 'offline' || syncStatus === 'error'
                          ? 'bg-[#FFF3E6] text-[#C8761A]'
                          : hasUnsyncedChanges
                            ? 'bg-[#FFF6E8] text-[#B87318]'
                            : 'bg-[#E9FBF2] text-[#259164]'
                    }`}
                  >
                    {syncStatus === 'syncing' ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        同步中
                      </>
                    ) : syncStatus === 'offline' ? (
                      <>
                        <CloudOff className="h-3 w-3" />
                        离线
                      </>
                    ) : syncStatus === 'error' ? (
                      <>
                        <CloudOff className="h-3 w-3" />
                        同步异常
                      </>
                    ) : hasUnsyncedChanges ? (
                      <>
                        <Cloud className="h-3 w-3" />
                        待同步
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        已同步
                      </>
                    )}
                  </span>
                </div>
                <div className="text-[11px] font-bold text-[#836C5B] mt-0.5 truncate">
                  {syncError ? syncError : `${formatLastSynced(lastSyncedAt)} · ${syncConfig?.repo || DEFAULT_SYNC_REPO}`}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={syncStatus === 'syncing'}
              onClick={() => void syncNow(true)}
              className="mochi-btn-primary py-2.5 text-xs md:text-sm font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {syncStatus === 'syncing' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Cloud className="h-4 w-4" />
              )}
              立即同步
            </button>

            {!confirmLogout ? (
              <button
                type="button"
                onClick={() => setConfirmLogout(true)}
                className="mochi-btn-soft py-2.5 text-xs md:text-sm font-extrabold text-[#5D493A] flex items-center justify-center gap-1.5"
              >
                <LogOut className="h-4 w-4" />
                切换账号
              </button>
            ) : (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => setConfirmLogout(false)}
                  className="mochi-btn-soft flex-1 py-2.5 text-xs font-bold"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void handleConfirmLogout()}
                  className="flex-1 rounded-2xl bg-[#E54865] py-2.5 text-xs font-extrabold text-white cursor-pointer disabled:opacity-60"
                >
                  {loggingOut ? '保存中...' : '确认退出'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 邀请家人（免填 Token） */}
      <section className="mochi-card p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <KeyRound className="h-4 w-4 text-[#F59E3F]" />
            <h2 className="text-sm font-extrabold text-[#433226]">邀请家人（免填 Token）</h2>
          </div>
          <span className="text-[11px] font-bold text-[#9A8472]">激活一次永久生效</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleCopyDownloadLink()}
            className="mochi-btn-primary py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5"
          >
            <Link2 className="h-3.5 w-3.5" />
            复制下载链接
          </button>
          <button
            type="button"
            disabled={activatingInvite}
            onClick={() => void handleQuickPasteInvite()}
            className="mochi-btn-soft py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5 text-[#433226] disabled:opacity-60"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            {activatingInvite ? '激活中...' : '粘贴链接激活'}
          </button>
        </div>

        {showPasteBox && (
          <div className="flex gap-2 pt-1">
            <input
              type="text"
              value={invitePaste}
              onChange={(e) => setInvitePaste(e.target.value)}
              placeholder="粘贴收到的下载链接或 LDD1:... 口令"
              className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] px-3 py-2 text-xs font-semibold text-[#433226] outline-none focus:border-[var(--primary)]"
            />
            <button
              type="button"
              disabled={activatingInvite}
              onClick={() => void applyInviteRaw(invitePaste)}
              className="mochi-btn-primary shrink-0 px-3.5 py-2 text-xs font-extrabold disabled:opacity-60"
            >
              激活
            </button>
          </div>
        )}
      </section>

      {/* 极简品牌与版本 */}
      <header className="mochi-card p-5 md:p-6 text-center space-y-2.5">
        <Mascot mood={hasNewVersion ? 'update' : 'happy'} size={88} className="mx-auto" />
        <h1 className="text-lg md:text-xl font-extrabold text-[#433226]">老丢丢背诵</h1>
        <p className="text-xs font-bold text-[#9A8472]">搞搞陪学 &amp; 九月督学专属版</p>
        <div className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-cream)] border border-[var(--border-soft)] px-3 py-1 text-xs font-bold text-[#836C5B] tabular-nums">
          <span>v{EFFECTIVE_APP_VERSION}</span>
          {IS_BETA_CHANNEL && (
            <span className="rounded-md bg-[#EEF5FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#3272D4]">
              测试版
            </span>
          )}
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

          {audioEnabled && (
            <div className="space-y-1.5 pt-1 border-t border-[var(--border-soft)]">
              <div className="text-xs font-extrabold text-[#433226]">朗读 AI 音色</div>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_PRESETS.map((vp) => {
                  const active = audio.voiceId === vp.id;
                  return (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() => {
                        audioEngine.setVoice(vp.id);
                        showToast(`已切换音色：${vp.name}（${vp.tag}）`);
                      }}
                      className={`rounded-xl px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        active
                          ? 'bg-[#34B37E] text-white'
                          : 'bg-[var(--bg-cream)] text-[#5D493A] border border-[var(--border-soft)]'
                      }`}
                    >
                      {vp.name}·{vp.tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 折叠高级项 */}
      <section className="mochi-card p-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-extrabold text-[#836C5B] cursor-pointer"
        >
          <span>更新源与云同步配置</span>
          {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showAdvanced && (
          <div className="mt-3 pt-3 border-t border-[var(--border-soft)] space-y-3.5">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#836C5B]">
                更新云同步口令（当前：{syncConfig?.repo || DEFAULT_SYNC_REPO}）
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={syncInputDraft}
                  onChange={(e) => setSyncInputDraft(e.target.value)}
                  placeholder="粘贴新的 LDD1:... 或 github_pat_..."
                  className="flex-1 min-w-0 rounded-xl border border-[var(--border-soft)] bg-[var(--bg-cream)] px-3 py-2 text-xs font-semibold text-[#433226] outline-none focus:border-[var(--primary)]"
                />
                <button
                  type="button"
                  disabled={savingSyncKey}
                  onClick={() => void handleUpdateSyncKey()}
                  className="mochi-btn-soft shrink-0 px-3 py-2 text-xs font-extrabold text-[#2B4C7E] disabled:opacity-60"
                >
                  {savingSyncKey ? '校验中...' : '绑定'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#836C5B]">GitHub 更新仓库 / 地址</span>
                {(IS_BETA_CHANNEL || isCanaryAccount(authSession?.usernameKey)) && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextSrc =
                        serverDraft === BETA_MANIFEST_URL ? DEFAULT_GITHUB_REPO : BETA_MANIFEST_URL;
                      setServerDraft(nextSrc);
                      updateSettings({ updateServerUrl: nextSrc });
                      showToast(
                        nextSrc === BETA_MANIFEST_URL
                          ? '已切换为 bingbing 测试通道'
                          : '已切回默认更新源'
                      );
                      window.setTimeout(() => void triggerCheckUpdate(true), 80);
                    }}
                    className="text-[11px] font-extrabold text-[#3272D4] cursor-pointer"
                  >
                    {serverDraft === BETA_MANIFEST_URL ? '切回正式源' : '一键填测试通道'}
                  </button>
                )}
              </div>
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
                清空当前账号学习记录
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
