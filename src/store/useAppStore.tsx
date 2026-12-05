import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { StatusBar } from '@capacitor/status-bar';
import bundledBankJson from '../data/knowledge-bank.json';
import { getThemeOption } from '../data/themes';
import type {
  AppSettings,
  DailyStats,
  EbbinghausRecord,
  KnowledgeBank,
  KnowledgePoint,
  UpdateCheckResult,
} from '../types';
import { applyReviewOutcome, type ReviewOutcome } from '../engine/ebbinghaus';
import {
  checkServerUpdate,
  DEFAULT_GITHUB_REPO,
  fetchRemoteKnowledgeBank,
  getRuntimePlatform,
  getUpdateKey,
  performAppPackageUpdate,
  performWebBundleOtaUpdate,
  retryInstallDownloadedApk,
  type ApkDownloadProgress,
} from '../engine/updateService';

const STORAGE_KEYS = {
  EBBINGHAUS: 'wenzhi_ebbinghaus_v1',
  DAILY_STATS: 'wenzhi_daily_stats_v1',
  PRACTICED_IDS: 'wenzhi_practiced_ids_v1',
  SETTINGS: 'wenzhi_settings_v1',
  REMOTE_BANK: 'wenzhi_remote_bank_v1',
  LAST_MASKS: 'wenzhi_last_masks_v1',
};

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const DEFAULT_SETTINGS: AppSettings = {
  practiceMode: 'pick',
  clozeDensity: 'standard',
  theme: 'strawberry',
  updateServerUrl: DEFAULT_GITHUB_REPO,
  autoCheckUpdate: true,
  dismissedUpdateKey: '',
};

async function storageGet(key: string): Promise<string | null> {
  try {
    const res = await Preferences.get({ key });
    if (res.value !== null && res.value !== undefined) return res.value;
  } catch {
    // fallback
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function storageSet(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

interface AppContextValue {
  ready: boolean;
  bank: KnowledgeBank;
  pointsById: Map<string, KnowledgePoint>;
  ebbinghaus: Record<string, EbbinghausRecord>;
  practicedIds: string[];
  dailyStats: Record<string, DailyStats>;
  todayStats: DailyStats;
  streakDays: number;
  settings: AppSettings;
  lastMasks: Record<string, string>;
  updateCheck: UpdateCheckResult | null;
  checkingUpdate: boolean;
  updatingData: boolean;
  downloadingApk: boolean;
  downloadProgress: ApkDownloadProgress | null;
  pendingApkFile: string | null;
  showTopUpdateBanner: boolean;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  recordAttempt: (pointId: string, outcome: ReviewOutcome, missedWords?: string[], isReviewSession?: boolean) => void;
  rememberMask: (pointId: string, signature: string) => void;
  removeWrongItem: (pointId: string) => void;
  resetAllProgress: () => void;
  triggerCheckUpdate: (manual?: boolean) => Promise<UpdateCheckResult>;
  dismissUpdateBanner: () => void;
  performUpdateNow: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [bank, setBank] = useState<KnowledgeBank>(bundledBankJson as unknown as KnowledgeBank);
  const [ebbinghaus, setEbbinghaus] = useState<Record<string, EbbinghausRecord>>({});
  const [practicedIds, setPracticedIds] = useState<string[]>([]);
  const [dailyStats, setDailyStats] = useState<Record<string, DailyStats>>({});
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [lastMasks, setLastMasks] = useState<Record<string, string>>({});
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingData, setUpdatingData] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<ApkDownloadProgress | null>(null);
  const [pendingApkFile, setPendingApkFile] = useState<string | null>(null);
  const [bannerForcedVisible, setBannerForcedVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2800);
  }, []);

  // 启动加载本地持久化数据
  useEffect(() => {
    let active = true;
    (async () => {
      const [ebRaw, statsRaw, pracRaw, setRaw, bankRaw, masksRaw] = await Promise.all([
        storageGet(STORAGE_KEYS.EBBINGHAUS),
        storageGet(STORAGE_KEYS.DAILY_STATS),
        storageGet(STORAGE_KEYS.PRACTICED_IDS),
        storageGet(STORAGE_KEYS.SETTINGS),
        storageGet(STORAGE_KEYS.REMOTE_BANK),
        storageGet(STORAGE_KEYS.LAST_MASKS),
      ]);
      if (!active) return;

      if (ebRaw) {
        try {
          setEbbinghaus(JSON.parse(ebRaw));
        } catch {}
      }
      if (statsRaw) {
        try {
          setDailyStats(JSON.parse(statsRaw));
        } catch {}
      }
      if (pracRaw) {
        try {
          setPracticedIds(JSON.parse(pracRaw));
        } catch {}
      }
      if (setRaw) {
        try {
          const parsed = JSON.parse(setRaw) as Partial<AppSettings>;
          // 将旧版本默认 localhost 地址平滑迁移为 GitHub 同步源
          if (parsed.updateServerUrl === 'http://127.0.0.1:3456') {
            parsed.updateServerUrl = DEFAULT_GITHUB_REPO;
          }
          setSettings({ ...DEFAULT_SETTINGS, ...parsed });
        } catch {}
      }
      if (bankRaw) {
        try {
          const parsed = JSON.parse(bankRaw) as KnowledgeBank;
          if (parsed?.items?.length > 0) setBank(parsed);
        } catch {}
      }
      if (masksRaw) {
        try {
          setLastMasks(JSON.parse(masksRaw));
        } catch {}
      }
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // 应用当前主题 CSS 变量 + 原生状态栏背景色
  useEffect(() => {
    const theme = getThemeOption(settings.theme);
    const root = document.documentElement;
    root.style.setProperty('--bg-cream', theme.bgCream);
    root.style.setProperty('--primary', theme.primary);
    root.style.setProperty('--primary-dark', theme.primaryDark);
    root.style.setProperty('--primary-soft', theme.primarySoft);
    root.style.setProperty('--border-soft', theme.borderSoft);
    root.style.setProperty('--btn-soft-shadow', theme.btnSoftShadow);
    root.style.setProperty('--dot-color', theme.dotColor);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.bgCream);

    if (getRuntimePlatform() === 'android') {
      void StatusBar.setBackgroundColor({ color: theme.bgCream }).catch(() => {});
    }
  }, [settings.theme]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void storageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(next));
      return next;
    });
  }, []);

  const rememberMask = useCallback((pointId: string, signature: string) => {
    setLastMasks((prev) => {
      const next = { ...prev, [pointId]: signature };
      void storageSet(STORAGE_KEYS.LAST_MASKS, JSON.stringify(next));
      return next;
    });
  }, []);

  const recordAttempt = useCallback(
    (pointId: string, outcome: ReviewOutcome, missedWords: string[] = [], isReviewSession = false) => {
      const now = Date.now();

      setEbbinghaus((prev) => {
        const updated = applyReviewOutcome(prev[pointId], pointId, outcome, missedWords, now);
        const next = { ...prev };
        if (updated) {
          next[pointId] = updated;
        }
        void storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(next));
        return next;
      });

      setPracticedIds((prev) => {
        if (prev.includes(pointId)) return prev;
        const next = [...prev, pointId];
        void storageSet(STORAGE_KEYS.PRACTICED_IDS, JSON.stringify(next));
        return next;
      });

      const today = getTodayKey();
      setDailyStats((prev) => {
        const cur = prev[today] ?? { date: today, practicedCount: 0, correctCount: 0, reviewedCount: 0 };
        const next: Record<string, DailyStats> = {
          ...prev,
          [today]: {
            date: today,
            practicedCount: cur.practicedCount + 1,
            correctCount: cur.correctCount + (outcome === 'correct' ? 1 : 0),
            reviewedCount: cur.reviewedCount + (isReviewSession ? 1 : 0),
          },
        };
        void storageSet(STORAGE_KEYS.DAILY_STATS, JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const removeWrongItem = useCallback((pointId: string) => {
    setEbbinghaus((prev) => {
      const next = { ...prev };
      delete next[pointId];
      void storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(next));
      return next;
    });
  }, []);

  const resetAllProgress = useCallback(() => {
    setEbbinghaus({});
    setPracticedIds([]);
    setDailyStats({});
    setLastMasks({});
    void storageSet(STORAGE_KEYS.EBBINGHAUS, '{}');
    void storageSet(STORAGE_KEYS.PRACTICED_IDS, '[]');
    void storageSet(STORAGE_KEYS.DAILY_STATS, '{}');
    void storageSet(STORAGE_KEYS.LAST_MASKS, '{}');
    showToast('学习记录已清空，重新出发加油！');
  }, [showToast]);

  const triggerCheckUpdate = useCallback(
    async (manual = false): Promise<UpdateCheckResult> => {
      setCheckingUpdate(true);
      try {
        const res = await checkServerUpdate(settings.updateServerUrl, bank.dataVersion);
        setUpdateCheck(res);
        if (res.hasAppUpdate || res.hasBundleUpdate || res.hasDataUpdate) {
          if (manual) {
            setBannerForcedVisible(true);
          }
        } else if (manual) {
          if (res.error) {
            showToast(res.error);
          } else {
            showToast('当前已是最新版本和最新题库啦');
          }
        }
        return res;
      } finally {
        setCheckingUpdate(false);
      }
    },
    [settings.updateServerUrl, bank.dataVersion, showToast]
  );

  // 自动检查更新：应用启动 + 每 60 秒轮询 + App 从后台切回前台时立即检查
  useEffect(() => {
    if (!ready || !settings.autoCheckUpdate) return;
    const t0 = window.setTimeout(() => {
      void triggerCheckUpdate(false);
    }, 1200);

    const interval = window.setInterval(() => {
      void triggerCheckUpdate(false);
    }, 60_000);

    let capListenerHandle: { remove: () => Promise<void> } | null = null;
    if (getRuntimePlatform() !== 'web') {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          if (pendingApkFile) {
            void retryInstallDownloadedApk(pendingApkFile)
              .then((r) => {
                if (r.status === 'installing') {
                  setPendingApkFile(null);
                  showToast('正在调起系统安装...');
                }
              })
              .catch(() => {});
          } else {
            void triggerCheckUpdate(false);
          }
        }
      }).then((h) => {
        capListenerHandle = h;
      });
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerCheckUpdate(false);
      }
    };
    if (getRuntimePlatform() === 'web') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      window.clearTimeout(t0);
      window.clearInterval(interval);
      if (capListenerHandle) void capListenerHandle.remove();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [ready, settings.autoCheckUpdate, triggerCheckUpdate, pendingApkFile, showToast]);

  const showTopUpdateBanner = useMemo(() => {
    if (!updateCheck?.manifest) return false;
    if (!updateCheck.hasAppUpdate && !updateCheck.hasBundleUpdate && !updateCheck.hasDataUpdate) {
      return false;
    }
    if (updateCheck.manifest.forceUpdate) return true;
    if (bannerForcedVisible) return true;
    const key = getUpdateKey(updateCheck.manifest);
    return key !== settings.dismissedUpdateKey;
  }, [updateCheck, bannerForcedVisible, settings.dismissedUpdateKey]);

  const dismissUpdateBanner = useCallback(() => {
    setBannerForcedVisible(false);
    if (updateCheck?.manifest && !updateCheck.manifest.forceUpdate) {
      updateSettings({ dismissedUpdateKey: getUpdateKey(updateCheck.manifest) });
    }
  }, [updateCheck, updateSettings]);

  const performUpdateNow = useCallback(async () => {
    const manifest = updateCheck?.manifest;
    if (!manifest) return;

    // 1. 优先：~200KB 极速前端热更新（秒级生效，免重新装包！）
    if (updateCheck.hasBundleUpdate && !updateCheck.hasAppUpdate) {
      setDownloadingApk(true);
      setDownloadProgress({ progress: 0, downloadedBytes: 0, totalBytes: 0, stage: 'ota' });
      try {
        await performWebBundleOtaUpdate(settings.updateServerUrl, manifest, (prog) =>
          setDownloadProgress(prog)
        );
        showToast('热更新完成，正在刷新...');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '热更新失败');
      } finally {
        setDownloadingApk(false);
        setDownloadProgress(null);
      }
      return;
    }

    // 2. 纯题库数据热更新
    if (updateCheck.hasDataUpdate) {
      setUpdatingData(true);
      try {
        const nextBank = await fetchRemoteKnowledgeBank(settings.updateServerUrl, manifest.dataUrl);
        setBank(nextBank);
        await storageSet(STORAGE_KEYS.REMOTE_BANK, JSON.stringify(nextBank));
        showToast(`题库已热更新至 v${nextBank.dataVersion}（共 ${nextBank.items.length} 条考点）`);
        setUpdateCheck((prev) => (prev ? { ...prev, hasDataUpdate: false } : prev));
        if (!updateCheck.hasAppUpdate) {
          setBannerForcedVisible(false);
          return;
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '题库更新失败');
        return;
      } finally {
        setUpdatingData(false);
      }
    }

    // 2. 如果有 App 客户端安装包更新
    if (updateCheck.hasAppUpdate) {
      // 若之前已下载完成，等待系统开启“安装未知应用”权限后用户再点一次，直接续装免重下！
      if (pendingApkFile) {
        try {
          const r = await retryInstallDownloadedApk(pendingApkFile);
          if (r.status === 'installing') {
            setPendingApkFile(null);
            showToast('正在调起系统安装...');
          } else {
            showToast('请先打开“允许安装未知应用”开关');
          }
          return;
        } catch {
          setPendingApkFile(null);
        }
      }

      setDownloadingApk(true);
      setDownloadProgress({ progress: 0, downloadedBytes: 0, totalBytes: 0 });
      try {
        const res = await performAppPackageUpdate(
          settings.updateServerUrl,
          manifest,
          (prog) => setDownloadProgress(prog)
        );
        if (res.status === 'installing') {
          setPendingApkFile(null);
          showToast('下载完成，正在调起安装...');
        } else if (res.status === 'need_permission') {
          setPendingApkFile(res.fileName ?? null);
          showToast('请开启“允许安装未知应用”，返回后自动安装');
        } else {
          showToast(
            getRuntimePlatform() === 'ios' ? '已打开 iOS 更新页' : '已打开下载链接'
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '下载更新失败');
      } finally {
        setDownloadingApk(false);
        setDownloadProgress(null);
      }
    }
  }, [updateCheck, settings.updateServerUrl, pendingApkFile, showToast]);

  const pointsById = useMemo(() => {
    const map = new Map<string, KnowledgePoint>();
    for (const item of bank.items) {
      map.set(item.id, item);
    }
    return map;
  }, [bank]);

  const todayStats = useMemo<DailyStats>(() => {
    const today = getTodayKey();
    return dailyStats[today] ?? { date: today, practicedCount: 0, correctCount: 0, reviewedCount: 0 };
  }, [dailyStats]);

  const streakDays = useMemo(() => {
    let streak = 0;
    const d = new Date();
    for (let i = 0; i < 365; i++) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if ((dailyStats[k]?.practicedCount ?? 0) > 0) {
        streak += 1;
      } else if (i > 0) {
        break;
      }
      d.setDate(d.getDate() - 1);
    }
    return streak;
  }, [dailyStats]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      bank,
      pointsById,
      ebbinghaus,
      practicedIds,
      dailyStats,
      todayStats,
      streakDays,
      settings,
      lastMasks,
      updateCheck,
      checkingUpdate,
      updatingData,
      downloadingApk,
      downloadProgress,
      pendingApkFile,
      showTopUpdateBanner,
      toastMessage,
      showToast,
      updateSettings,
      recordAttempt,
      rememberMask,
      removeWrongItem,
      resetAllProgress,
      triggerCheckUpdate,
      dismissUpdateBanner,
      performUpdateNow,
    }),
    [
      ready,
      bank,
      pointsById,
      ebbinghaus,
      practicedIds,
      dailyStats,
      todayStats,
      streakDays,
      settings,
      lastMasks,
      updateCheck,
      checkingUpdate,
      updatingData,
      downloadingApk,
      downloadProgress,
      pendingApkFile,
      showTopUpdateBanner,
      toastMessage,
      showToast,
      updateSettings,
      recordAttempt,
      rememberMask,
      removeWrongItem,
      resetAllProgress,
      triggerCheckUpdate,
      dismissUpdateBanner,
      performUpdateNow,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
