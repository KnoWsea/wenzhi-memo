import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { StatusBar } from '@capacitor/status-bar';
import bundledBankJson from '../data/knowledge-bank.json';
import { getThemeOption } from '../data/themes';
import type {
  AppSettings,
  AuthSession,
  ChoiceOption,
  ClozeSpan,
  ConfuseGroup,
  DailyStats,
  EbbinghausRecord,
  KnowledgeBank,
  KnowledgePoint,
  QuestionKind,
  StudyTask,
  StudyTaskOccurrence,
  StudyTaskRepeat,
  StudyTimerMode,
  SyncConfig,
  SyncStatus,
  UpdateCheckResult,
  UserProgressPayload,
} from '../types';
import { applyReviewOutcome, type ReviewOutcome } from '../engine/ebbinghaus';
import { DAY_MS, PERMANENT_SNOOZE_UNTIL } from '../engine/queueBuilder';
import {
  addDays,
  DEFAULT_POMODORO_SEC,
  doesTaskOccurOnDate,
  getLiveElapsedSec,
  getTaskOccurrence,
} from '../engine/studyPlanEngine';
import {
  DEFAULT_SYNC_REPO,
  extractSyncConfigFromLocation,
  hasMeaningfulProgress,
  loginCloudAccount,
  mergeUserProgress,
  parseSyncInput,
  registerCloudAccount,
  syncUserProgressWithCloud,
  verifySyncConfig,
} from '../engine/syncService';
import {
  checkServerUpdate,
  DEFAULT_GITHUB_REPO,
  fetchRemoteKnowledgeBank,
  getRuntimePlatform,
  getUpdateKey,
  isRemoteVersionNewer,
  performAppPackageUpdate,
  performWebBundleOtaUpdate,
  readClipboardTextSafe,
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
  SYNC_CONFIG: 'wenzhi_sync_config_v1',
  AUTH_SESSION: 'wenzhi_auth_session_v1',
  PROGRESS_OWNER: 'wenzhi_progress_owner_v1',
  PROGRESS_META: 'wenzhi_progress_meta_v1',
  USER_CACHE_PREFIX: 'wenzhi_user_cache_v1_',
};

const DEBOUNCE_SYNC_MS = 20_000;
const PERIODIC_SYNC_MS = 150_000;

interface ProgressMeta {
  deletedWrongAt: Record<string, number>;
  lastCorrectAt: Record<string, number>;
  snoozedUntil: Record<string, number>;
  snoozedUpdatedAt: Record<string, number>;
  notes: Record<string, string>;
  notesUpdatedAt: Record<string, number>;
  confuseGroups: Record<string, ConfuseGroup>;
  deletedConfuseGroupAt: Record<string, number>;
  studyTasks: Record<string, StudyTask>;
  deletedStudyTaskAt: Record<string, number>;
  customBlanks: Record<string, ClozeSpan[]>;
  customBlanksUpdatedAt: Record<string, number>;
  customQaAnswers: Record<string, string[]>;
  customQaAnswersUpdatedAt: Record<string, number>;
  customPoints: Record<string, KnowledgePoint>;
  deletedCustomPointAt: Record<string, number>;
  resetAt: number;
  updatedAt: number;
}

const EMPTY_META: ProgressMeta = {
  deletedWrongAt: {},
  lastCorrectAt: {},
  snoozedUntil: {},
  snoozedUpdatedAt: {},
  notes: {},
  notesUpdatedAt: {},
  confuseGroups: {},
  deletedConfuseGroupAt: {},
  studyTasks: {},
  deletedStudyTaskAt: {},
  customBlanks: {},
  customBlanksUpdatedAt: {},
  customQaAnswers: {},
  customQaAnswersUpdatedAt: {},
  customPoints: {},
  deletedCustomPointAt: {},
  resetAt: 0,
  updatedAt: 0,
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

async function storageRemove(key: string): Promise<void> {
  try {
    await Preferences.remove({ key });
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(key);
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
  lastCorrectAt: Record<string, number>;
  snoozedUntil: Record<string, number>;
  notes: Record<string, string>;
  confuseGroups: ConfuseGroup[];
  studyTasks: StudyTask[];
  customBlanks: Record<string, ClozeSpan[]>;
  customQaAnswers: Record<string, string[]>;
  customPoints: KnowledgePoint[];
  dailyStats: Record<string, DailyStats>;
  todayStats: DailyStats;
  streakDays: number;
  settings: AppSettings;
  lastMasks: Record<string, string>;
  // 账号与云同步
  syncConfig: SyncConfig | null;
  authSession: AuthSession | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  hasUnsyncedChanges: boolean;
  lastSyncedAt: number | null;
  saveSyncConfig: (rawInput: string, fallbackRepo?: string) => Promise<SyncConfig>;
  loginAccount: (username: string, password: string, rawSyncInput?: string) => Promise<void>;
  registerAccount: (username: string, password: string, rawSyncInput?: string) => Promise<void>;
  logoutAccount: () => Promise<void>;
  syncNow: (manual?: boolean) => Promise<boolean>;
  // 更新检查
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
  snoozePoint: (pointId: string, days: number | null) => void;
  unsnoozePoint: (pointId: string) => void;
  savePointNote: (pointId: string, note: string) => void;
  createConfuseGroup: (name: string, initialPointId?: string, tip?: string) => ConfuseGroup;
  togglePointInConfuseGroup: (groupId: string, pointId: string) => void;
  updateConfuseGroup: (groupId: string, patch: { name?: string; tip?: string }) => void;
  deleteConfuseGroup: (groupId: string) => void;
  // 学习计划（方案 A：轻量日程 + 专注计时）
  createStudyTask: (input: {
    title: string;
    date: string;
    startTime?: string;
    endTime?: string;
    repeat: StudyTaskRepeat;
    repeatUntil?: string;
    category: string;
    plannedMinutes: number;
    note?: string;
  }) => StudyTask;
  updateStudyTask: (
    taskId: string,
    patch: {
      title?: string;
      date?: string;
      startTime?: string;
      endTime?: string;
      repeat?: StudyTaskRepeat;
      repeatUntil?: string;
      category?: string;
      plannedMinutes?: number;
      note?: string;
    }
  ) => void;
  deleteStudyTask: (taskId: string, onlyDateKey?: string) => void;
  startStudyTask: (taskId: string, dateKey: string, mode?: StudyTimerMode) => void;
  pauseStudyTask: (taskId: string, dateKey: string) => void;
  switchStudyTimerMode: (
    taskId: string,
    dateKey: string,
    mode: StudyTimerMode,
    pomodoroMinutes?: number
  ) => void;
  completeStudyTask: (taskId: string, dateKey: string, summary?: string) => void;
  reopenStudyTask: (taskId: string, dateKey: string) => void;
  updateStudyTaskSummary: (taskId: string, dateKey: string, summary: string) => void;
  postponeStudyTask: (taskId: string, fromDateKey: string, toDateKey?: string) => void;
  postponeAllUnfinished: (fromDateKey: string, toDateKey?: string) => number;
  // 手动调整挖空 & 手动新建/编辑/删除自建卡片
  getOriginalBlanks: (pointId: string) => ClozeSpan[];
  saveCustomBlanks: (pointId: string, blanks: ClozeSpan[]) => void;
  resetCustomBlanks: (pointId: string) => void;
  getOriginalQaAnswer: (pointId: string) => string[];
  saveCustomQaAnswer: (pointId: string, answerPoints: string[]) => void;
  resetCustomQaAnswer: (pointId: string) => void;
  createCustomPoint: (input: {
    chapter: string;
    section: string;
    topic: string;
    title?: string;
    content: string;
    kind: QuestionKind;
    blanks?: ClozeSpan[];
    options?: ChoiceOption[];
    correctAnswers?: string[];
    answerPoints?: string[];
    answerKeywords?: string;
    examTip?: string;
    groupIds?: string[];
  }) => KnowledgePoint;
  updateCustomPoint: (
    pointId: string,
    patch: {
      chapter?: string;
      section?: string;
      topic?: string;
      title?: string;
      content?: string;
      kind?: QuestionKind;
      blanks?: ClozeSpan[];
      options?: ChoiceOption[];
      correctAnswers?: string[];
      answerPoints?: string[];
      answerKeywords?: string;
      examTip?: string;
      groupIds?: string[];
    }
  ) => void;
  deleteCustomPoint: (pointId: string) => void;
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
  const [progressMeta, setProgressMeta] = useState<ProgressMeta>(EMPTY_META);

  // 账号 & 云同步状态
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(null);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);

  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingData, setUpdatingData] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<ApkDownloadProgress | null>(null);
  const [pendingApkFile, setPendingApkFile] = useState<string | null>(null);
  const [bannerForcedVisible, setBannerForcedVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 最新值 Ref，保证后台定时同步/切后台同步永远读到最新状态
  const ebbinghausRef = useRef(ebbinghaus);
  const practicedIdsRef = useRef(practicedIds);
  const dailyStatsRef = useRef(dailyStats);
  const settingsRef = useRef(settings);
  const lastMasksRef = useRef(lastMasks);
  const progressMetaRef = useRef(progressMeta);
  const syncConfigRef = useRef(syncConfig);
  const authSessionRef = useRef(authSession);
  const progressOwnerRef = useRef<string>('');
  const dirtyRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const debounceSyncTimerRef = useRef<number | null>(null);

  ebbinghausRef.current = ebbinghaus;
  practicedIdsRef.current = practicedIds;
  dailyStatsRef.current = dailyStats;
  settingsRef.current = settings;
  lastMasksRef.current = lastMasks;
  progressMetaRef.current = progressMeta;
  syncConfigRef.current = syncConfig;
  authSessionRef.current = authSession;

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2800);
  }, []);

  const buildLocalProgressPayload = useCallback((): UserProgressPayload => {
    const s = settingsRef.current;
    const meta = progressMetaRef.current;
    return {
      ebbinghaus: ebbinghausRef.current,
      practicedIds: practicedIdsRef.current,
      dailyStats: dailyStatsRef.current,
      lastMasks: lastMasksRef.current,
      preferences: {
        practiceMode: s.practiceMode,
        clozeDensity: s.clozeDensity,
        theme: s.theme,
      },
      deletedWrongAt: meta.deletedWrongAt || {},
      lastCorrectAt: meta.lastCorrectAt || {},
      snoozedUntil: meta.snoozedUntil || {},
      snoozedUpdatedAt: meta.snoozedUpdatedAt || {},
      notes: meta.notes || {},
      notesUpdatedAt: meta.notesUpdatedAt || {},
      confuseGroups: meta.confuseGroups || {},
      deletedConfuseGroupAt: meta.deletedConfuseGroupAt || {},
      studyTasks: meta.studyTasks || {},
      deletedStudyTaskAt: meta.deletedStudyTaskAt || {},
      customBlanks: meta.customBlanks || {},
      customBlanksUpdatedAt: meta.customBlanksUpdatedAt || {},
      customQaAnswers: meta.customQaAnswers || {},
      customQaAnswersUpdatedAt: meta.customQaAnswersUpdatedAt || {},
      customPoints: meta.customPoints || {},
      deletedCustomPointAt: meta.deletedCustomPointAt || {},
      resetAt: meta.resetAt || 0,
      updatedAt: meta.updatedAt || 0,
    };
  }, []);

  const applyProgressPayload = useCallback(
    async (payload: UserProgressPayload, ownerKey: string) => {
      const nextMeta: ProgressMeta = {
        deletedWrongAt: payload.deletedWrongAt || {},
        lastCorrectAt: payload.lastCorrectAt || {},
        snoozedUntil: payload.snoozedUntil || {},
        snoozedUpdatedAt: payload.snoozedUpdatedAt || {},
        notes: payload.notes || {},
        notesUpdatedAt: payload.notesUpdatedAt || {},
        confuseGroups: payload.confuseGroups || {},
        deletedConfuseGroupAt: payload.deletedConfuseGroupAt || {},
        studyTasks: payload.studyTasks || {},
        deletedStudyTaskAt: payload.deletedStudyTaskAt || {},
        customBlanks: payload.customBlanks || {},
        customBlanksUpdatedAt: payload.customBlanksUpdatedAt || {},
        customQaAnswers: payload.customQaAnswers || {},
        customQaAnswersUpdatedAt: payload.customQaAnswersUpdatedAt || {},
        customPoints: payload.customPoints || {},
        deletedCustomPointAt: payload.deletedCustomPointAt || {},
        resetAt: payload.resetAt || 0,
        updatedAt: payload.updatedAt || Date.now(),
      };
      const nextSettings: AppSettings = {
        ...settingsRef.current,
        practiceMode: payload.preferences?.practiceMode || settingsRef.current.practiceMode,
        clozeDensity: payload.preferences?.clozeDensity || settingsRef.current.clozeDensity,
        theme: payload.preferences?.theme || settingsRef.current.theme,
      };

      ebbinghausRef.current = payload.ebbinghaus || {};
      practicedIdsRef.current = payload.practicedIds || [];
      dailyStatsRef.current = payload.dailyStats || {};
      lastMasksRef.current = payload.lastMasks || {};
      progressMetaRef.current = nextMeta;
      settingsRef.current = nextSettings;
      progressOwnerRef.current = ownerKey;

      setEbbinghaus(ebbinghausRef.current);
      setPracticedIds(practicedIdsRef.current);
      setDailyStats(dailyStatsRef.current);
      setLastMasks(lastMasksRef.current);
      setProgressMeta(nextMeta);
      setSettings(nextSettings);

      await Promise.all([
        storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(ebbinghausRef.current)),
        storageSet(STORAGE_KEYS.PRACTICED_IDS, JSON.stringify(practicedIdsRef.current)),
        storageSet(STORAGE_KEYS.DAILY_STATS, JSON.stringify(dailyStatsRef.current)),
        storageSet(STORAGE_KEYS.LAST_MASKS, JSON.stringify(lastMasksRef.current)),
        storageSet(STORAGE_KEYS.PROGRESS_META, JSON.stringify(nextMeta)),
        storageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(nextSettings)),
        storageSet(STORAGE_KEYS.PROGRESS_OWNER, ownerKey),
      ]);
    },
    []
  );

  // 启动加载本地持久化数据（含记住的上次登录账号 & 专属链接自动导入同步口令）
  useEffect(() => {
    let active = true;
    (async () => {
      const urlSyncConfig = extractSyncConfigFromLocation();
      const [
        ebRaw,
        statsRaw,
        pracRaw,
        setRaw,
        bankRaw,
        masksRaw,
        syncCfgRaw,
        sessionRaw,
        ownerRaw,
        metaRaw,
      ] = await Promise.all([
        storageGet(STORAGE_KEYS.EBBINGHAUS),
        storageGet(STORAGE_KEYS.DAILY_STATS),
        storageGet(STORAGE_KEYS.PRACTICED_IDS),
        storageGet(STORAGE_KEYS.SETTINGS),
        storageGet(STORAGE_KEYS.REMOTE_BANK),
        storageGet(STORAGE_KEYS.LAST_MASKS),
        storageGet(STORAGE_KEYS.SYNC_CONFIG),
        storageGet(STORAGE_KEYS.AUTH_SESSION),
        storageGet(STORAGE_KEYS.PROGRESS_OWNER),
        storageGet(STORAGE_KEYS.PROGRESS_META),
      ]);
      if (!active) return;

      if (ebRaw) {
        try {
          const v = JSON.parse(ebRaw);
          ebbinghausRef.current = v;
          setEbbinghaus(v);
        } catch {}
      }
      if (statsRaw) {
        try {
          const v = JSON.parse(statsRaw);
          dailyStatsRef.current = v;
          setDailyStats(v);
        } catch {}
      }
      if (pracRaw) {
        try {
          const v = JSON.parse(pracRaw);
          practicedIdsRef.current = v;
          setPracticedIds(v);
        } catch {}
      }
      if (setRaw) {
        try {
          const parsed = JSON.parse(setRaw) as Partial<AppSettings>;
          if (parsed.updateServerUrl === 'http://127.0.0.1:3456') {
            parsed.updateServerUrl = DEFAULT_GITHUB_REPO;
          }
          const mergedSet = { ...DEFAULT_SETTINGS, ...parsed };
          settingsRef.current = mergedSet;
          setSettings(mergedSet);
        } catch {}
      }
      if (bankRaw) {
        try {
          const parsed = JSON.parse(bankRaw) as KnowledgeBank;
          const bundled = bundledBankJson as unknown as KnowledgeBank;
          if (parsed?.items?.length > 0 && isRemoteVersionNewer(parsed.dataVersion, bundled.dataVersion)) {
            setBank(parsed);
          } else {
            // 本地缓存题库不比内置题库新时自动清理，避免 OTA 升级后被旧题库覆盖并反复弹窗
            void storageRemove(STORAGE_KEYS.REMOTE_BANK);
          }
        } catch {}
      }
      if (masksRaw) {
        try {
          const v = JSON.parse(masksRaw);
          lastMasksRef.current = v;
          setLastMasks(v);
        } catch {}
      }
      if (metaRaw) {
        try {
          const v = { ...EMPTY_META, ...JSON.parse(metaRaw) } as ProgressMeta;
          progressMetaRef.current = v;
          setProgressMeta(v);
        } catch {}
      }
      progressOwnerRef.current = ownerRaw || '';

      let effectiveSyncCfg: SyncConfig | null = null;
      if (urlSyncConfig) {
        effectiveSyncCfg = urlSyncConfig;
        await storageSet(STORAGE_KEYS.SYNC_CONFIG, JSON.stringify(urlSyncConfig));
      } else if (syncCfgRaw) {
        try {
          const parsed = JSON.parse(syncCfgRaw) as SyncConfig;
          if (parsed?.token) effectiveSyncCfg = parsed;
        } catch {}
      }
      syncConfigRef.current = effectiveSyncCfg;
      setSyncConfig(effectiveSyncCfg);

      if (sessionRaw) {
        try {
          const parsed = JSON.parse(sessionRaw) as AuthSession;
          if (parsed?.usernameKey && parsed?.passwordHash) {
            authSessionRef.current = parsed;
            setAuthSession(parsed);
            if (!progressOwnerRef.current) {
              progressOwnerRef.current = parsed.usernameKey;
              void storageSet(STORAGE_KEYS.PROGRESS_OWNER, parsed.usernameKey);
            }
          }
        } catch {}
      }

      setReady(true);
      if (urlSyncConfig) {
        showToast('已自动激活家庭云同步（免填 Token）！');
      }
    })();

    const onHashChange = () => {
      const cfg = extractSyncConfigFromLocation();
      if (!cfg) return;
      syncConfigRef.current = cfg;
      setSyncConfig(cfg);
      void storageSet(STORAGE_KEYS.SYNC_CONFIG, JSON.stringify(cfg));
      showToast('已自动激活家庭云同步（免填 Token）！');
    };
    window.addEventListener('hashchange', onHashChange);

    return () => {
      active = false;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [showToast]);

  // 首次在未配置状态打开（如刚从带配置的下载页装完 APK）：通过原生剪贴板静默读取 LDD1:... 自动激活
  useEffect(() => {
    if (!ready || syncConfig?.token) return;
    let cancelled = false;
    const tryClipboard = async () => {
      try {
        const txt = await readClipboardTextSafe();
        if (cancelled || !txt) return;
        if (!txt.includes('LDD1:') && !/(?:sync|setup)=/.test(txt)) return;
        const parsed = parseSyncInput(txt);
        if (!parsed?.token) return;
        syncConfigRef.current = parsed;
        setSyncConfig(parsed);
        await storageSet(STORAGE_KEYS.SYNC_CONFIG, JSON.stringify(parsed));
        showToast('已自动识别家庭配置，免填 Token 激活成功！');
      } catch {
        // ignore
      }
    };
    void tryClipboard();
    const onFocus = () => {
      if (!syncConfigRef.current?.token) void tryClipboard();
    };
    window.addEventListener('focus', onFocus);
    let capHandle: { remove: () => Promise<void> } | null = null;
    if (getRuntimePlatform() !== 'web') {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && !syncConfigRef.current?.token) {
          void tryClipboard();
        }
      })
        .then((h) => {
          capHandle = h;
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
      if (capHandle) void capHandle.remove();
    };
  }, [ready, syncConfig?.token, showToast]);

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

  // 立即与 GitHub 双向同步当前登录账号进度
  const syncNow = useCallback(
    async (manual = false): Promise<boolean> => {
      const cfg = syncConfigRef.current;
      const session = authSessionRef.current;
      if (!cfg || !session) {
        if (manual) showToast('请先登录并绑定云同步口令');
        return false;
      }
      if (syncInFlightRef.current) {
        return false;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
        setSyncError('当前离线，恢复网络后将自动同步');
        if (manual) showToast('当前离线，联网后自动同步');
        return false;
      }

      syncInFlightRef.current = true;
      setSyncStatus('syncing');
      setSyncError(null);

      try {
        const localBefore = buildLocalProgressPayload();
        const outcome = await syncUserProgressWithCloud(cfg, session, localBefore);

        if (outcome.status === 'auth_invalid') {
          setSyncStatus('error');
          setSyncError('账号密码已在其他设备变更，请重新登录');
          showToast('密码已变更，请在“关于”重新登录');
          return false;
        }

        if (outcome.pulled) {
          await applyProgressPayload(outcome.mergedProgress, session.usernameKey);
        }

        const updatedSession: AuthSession = {
          ...session,
          lastSyncedAt: outcome.syncedAt,
          remoteSha: outcome.remoteSha,
        };
        authSessionRef.current = updatedSession;
        setAuthSession(updatedSession);
        await storageSet(STORAGE_KEYS.AUTH_SESSION, JSON.stringify(updatedSession));

        // 仅当本次同步期间本地没有产生更新的新修改时才清除 dirty 标记
        if ((progressMetaRef.current.updatedAt || 0) <= localBefore.updatedAt) {
          dirtyRef.current = false;
          setHasUnsyncedChanges(false);
        }

        setSyncStatus('synced');
        setSyncError(null);
        if (manual) {
          if (outcome.pushed && outcome.pulled) {
            showToast('已完成多设备进度合并并同步到 GitHub');
          } else if (outcome.pushed) {
            showToast('学习进度已同步到 GitHub');
          } else if (outcome.pulled) {
            showToast('已拉取其他设备的最新进度');
          } else {
            showToast('云端与本机进度已完全一致');
          }
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '同步失败，稍后自动重试';
        const isOffline =
          (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          msg.includes('网络') ||
          msg.includes('超时');
        setSyncStatus(isOffline ? 'offline' : 'error');
        setSyncError(msg);
        if (manual) showToast(msg);
        return false;
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [applyProgressPayload, buildLocalProgressPayload, showToast]
  );

  // 标记本地进度有变动，并防抖 20 秒自动上传到 GitHub
  const markProgressDirty = useCallback(
    (metaPatch?: Partial<ProgressMeta>) => {
      const now = Date.now();
      const nextMeta: ProgressMeta = {
        deletedWrongAt: metaPatch?.deletedWrongAt ?? progressMetaRef.current.deletedWrongAt,
        lastCorrectAt: metaPatch?.lastCorrectAt ?? progressMetaRef.current.lastCorrectAt,
        snoozedUntil: metaPatch?.snoozedUntil ?? progressMetaRef.current.snoozedUntil,
        snoozedUpdatedAt: metaPatch?.snoozedUpdatedAt ?? progressMetaRef.current.snoozedUpdatedAt,
        notes: metaPatch?.notes ?? progressMetaRef.current.notes,
        notesUpdatedAt: metaPatch?.notesUpdatedAt ?? progressMetaRef.current.notesUpdatedAt,
        confuseGroups: metaPatch?.confuseGroups ?? progressMetaRef.current.confuseGroups,
        deletedConfuseGroupAt:
          metaPatch?.deletedConfuseGroupAt ?? progressMetaRef.current.deletedConfuseGroupAt,
        studyTasks: metaPatch?.studyTasks ?? progressMetaRef.current.studyTasks,
        deletedStudyTaskAt:
          metaPatch?.deletedStudyTaskAt ?? progressMetaRef.current.deletedStudyTaskAt,
        customBlanks: metaPatch?.customBlanks ?? progressMetaRef.current.customBlanks,
        customBlanksUpdatedAt:
          metaPatch?.customBlanksUpdatedAt ?? progressMetaRef.current.customBlanksUpdatedAt,
        customQaAnswers: metaPatch?.customQaAnswers ?? progressMetaRef.current.customQaAnswers,
        customQaAnswersUpdatedAt:
          metaPatch?.customQaAnswersUpdatedAt ?? progressMetaRef.current.customQaAnswersUpdatedAt,
        customPoints: metaPatch?.customPoints ?? progressMetaRef.current.customPoints,
        deletedCustomPointAt:
          metaPatch?.deletedCustomPointAt ?? progressMetaRef.current.deletedCustomPointAt,
        resetAt: metaPatch?.resetAt ?? progressMetaRef.current.resetAt,
        updatedAt: now,
      };
      progressMetaRef.current = nextMeta;
      setProgressMeta(nextMeta);
      void storageSet(STORAGE_KEYS.PROGRESS_META, JSON.stringify(nextMeta));

      if (!authSessionRef.current) return;
      dirtyRef.current = true;
      setHasUnsyncedChanges(true);

      if (debounceSyncTimerRef.current) {
        window.clearTimeout(debounceSyncTimerRef.current);
      }
      debounceSyncTimerRef.current = window.setTimeout(() => {
        debounceSyncTimerRef.current = null;
        if (dirtyRef.current && authSessionRef.current && syncConfigRef.current) {
          void syncNow(false);
        }
      }, DEBOUNCE_SYNC_MS);
    },
    [syncNow]
  );

  // 验证并保存云同步口令
  const saveSyncConfig = useCallback(
    async (rawInput: string, fallbackRepo?: string): Promise<SyncConfig> => {
      const parsed = parseSyncInput(rawInput, fallbackRepo || syncConfigRef.current?.repo || DEFAULT_SYNC_REPO);
      if (!parsed) {
        throw new Error('同步口令格式不正确，请粘贴完整的 LDD1:... 口令或 github_pat_... 令牌');
      }
      await verifySyncConfig(parsed);
      syncConfigRef.current = parsed;
      setSyncConfig(parsed);
      await storageSet(STORAGE_KEYS.SYNC_CONFIG, JSON.stringify(parsed));
      return parsed;
    },
    []
  );

  // 登录已有账号（本机自动记住 + 若本机是老版本升级首次登录则自动合并本地老进度）
  const loginAccount = useCallback(
    async (username: string, password: string, rawSyncInput?: string): Promise<void> => {
      let activeConfig = syncConfigRef.current;
      if (rawSyncInput && rawSyncInput.trim()) {
        activeConfig = await saveSyncConfig(rawSyncInput);
      }
      if (!activeConfig) {
        throw new Error('请先粘贴云同步口令');
      }

      const { session, file } = await loginCloudAccount(activeConfig, username, password);
      let finalProgress = file.progress;
      let shouldPushMerged = false;

      // 情况 1：老版本升级后首次登录（未归属任何账号的本机旧进度），平滑合并到该账号
      const currentLocal = buildLocalProgressPayload();
      const isLegacyUnowned =
        !progressOwnerRef.current && hasMeaningfulProgress(currentLocal);
      if (isLegacyUnowned) {
        const legacyPayload: UserProgressPayload = {
          ...currentLocal,
          updatedAt: Date.now(),
        };
        const { merged, changedFromRemote } = mergeUserProgress(legacyPayload, file.progress);
        finalProgress = merged;
        shouldPushMerged = changedFromRemote;
      } else {
        // 情况 2：本机之前登过同一个账号且有离线未传完的本地缓存，自动合并
        const cachedRaw = await storageGet(`${STORAGE_KEYS.USER_CACHE_PREFIX}${session.usernameKey}`);
        if (cachedRaw) {
          try {
            const cachedPayload = JSON.parse(cachedRaw) as UserProgressPayload;
            const { merged, changedFromRemote } = mergeUserProgress(cachedPayload, file.progress);
            finalProgress = merged;
            shouldPushMerged = changedFromRemote;
          } catch {}
        }
      }

      await applyProgressPayload(finalProgress, session.usernameKey);
      authSessionRef.current = session;
      setAuthSession(session);
      await storageSet(STORAGE_KEYS.AUTH_SESSION, JSON.stringify(session));
      await storageRemove(`${STORAGE_KEYS.USER_CACHE_PREFIX}${session.usernameKey}`);

      dirtyRef.current = shouldPushMerged;
      setHasUnsyncedChanges(shouldPushMerged);
      setSyncStatus('synced');
      setSyncError(null);

      if (shouldPushMerged) {
        void syncNow(false);
        showToast(`欢迎回来，${session.username}！已合并本机记录并同步云端`);
      } else {
        showToast(`欢迎回来，${session.username}！已同步云端进度`);
      }
    },
    [applyProgressPayload, buildLocalProgressPayload, saveSyncConfig, showToast, syncNow]
  );

  // 注册新账号（若本机有老版本未归属进度，自动带入新账号）
  const registerAccount = useCallback(
    async (username: string, password: string, rawSyncInput?: string): Promise<void> => {
      let activeConfig = syncConfigRef.current;
      if (rawSyncInput && rawSyncInput.trim()) {
        activeConfig = await saveSyncConfig(rawSyncInput);
      }
      if (!activeConfig) {
        throw new Error('请先粘贴云同步口令');
      }

      const currentLocal = buildLocalProgressPayload();
      const isLegacyUnowned = !progressOwnerRef.current && hasMeaningfulProgress(currentLocal);
      const initialProgress: UserProgressPayload = isLegacyUnowned
        ? { ...currentLocal, updatedAt: Date.now() }
        : {
            ebbinghaus: {},
            practicedIds: [],
            dailyStats: {},
            lastMasks: {},
            preferences: {
              practiceMode: settingsRef.current.practiceMode,
              clozeDensity: settingsRef.current.clozeDensity,
              theme: settingsRef.current.theme,
            },
            deletedWrongAt: {},
            resetAt: 0,
            updatedAt: Date.now(),
          };

      const { session, file } = await registerCloudAccount(
        activeConfig,
        username,
        password,
        initialProgress
      );

      await applyProgressPayload(file.progress, session.usernameKey);
      authSessionRef.current = session;
      setAuthSession(session);
      await storageSet(STORAGE_KEYS.AUTH_SESSION, JSON.stringify(session));

      dirtyRef.current = false;
      setHasUnsyncedChanges(false);
      setSyncStatus('synced');
      setSyncError(null);
      showToast(`注册成功，欢迎 ${session.username}！`);
    },
    [applyProgressPayload, buildLocalProgressPayload, saveSyncConfig, showToast]
  );

  // 退出当前账号（保留云同步口令，退出前尽力推送最后一次变更 + 本地留备份）
  const logoutAccount = useCallback(async (): Promise<void> => {
    const curSession = authSessionRef.current;
    if (debounceSyncTimerRef.current) {
      window.clearTimeout(debounceSyncTimerRef.current);
      debounceSyncTimerRef.current = null;
    }

    if (curSession && dirtyRef.current && syncConfigRef.current) {
      await Promise.race([
        syncNow(false),
        new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
      ]);
    }

    if (curSession) {
      const snapshot = buildLocalProgressPayload();
      await storageSet(
        `${STORAGE_KEYS.USER_CACHE_PREFIX}${curSession.usernameKey}`,
        JSON.stringify(snapshot)
      );
    }

    authSessionRef.current = null;
    setAuthSession(null);
    await storageRemove(STORAGE_KEYS.AUTH_SESSION);

    // 清空当前活跃进度，避免切换其他用户时串数据
    const emptyPayload: UserProgressPayload = {
      ebbinghaus: {},
      practicedIds: [],
      dailyStats: {},
      lastMasks: {},
      preferences: {
        practiceMode: settingsRef.current.practiceMode,
        clozeDensity: settingsRef.current.clozeDensity,
        theme: settingsRef.current.theme,
      },
      deletedWrongAt: {},
      resetAt: 0,
      updatedAt: 0,
    };
    await applyProgressPayload(emptyPayload, '__logged_out__');

    dirtyRef.current = false;
    setHasUnsyncedChanges(false);
    setSyncStatus('idle');
    setSyncError(null);
    showToast('已安全退出，当前设备已保留同步口令');
  }, [applyProgressPayload, buildLocalProgressPayload, showToast, syncNow]);

  // 自动定时双向同步：启动拉取 + 每 2.5 分钟轮询 + 切前台拉取 / 切后台推送 + 断网重连补传
  useEffect(() => {
    if (!ready || !authSession || !syncConfig) return;

    const startupTimer = window.setTimeout(() => {
      void syncNow(false);
    }, 900);

    const periodicTimer = window.setInterval(() => {
      void syncNow(false);
    }, PERIODIC_SYNC_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (dirtyRef.current) void syncNow(false);
      } else if (document.visibilityState === 'visible') {
        void syncNow(false);
      }
    };

    const onOnline = () => {
      void syncNow(false);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);

    let capSyncHandle: { remove: () => Promise<void> } | null = null;
    if (getRuntimePlatform() !== 'web') {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void syncNow(false);
        } else if (dirtyRef.current) {
          void syncNow(false);
        }
      }).then((h) => {
        capSyncHandle = h;
      });
    }

    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(periodicTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      if (capSyncHandle) void capSyncHandle.remove();
    };
  }, [ready, authSession?.usernameKey, syncConfig?.token, syncConfig?.repo, syncNow]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        settingsRef.current = next;
        void storageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(next));
        return next;
      });
      if (
        patch.practiceMode !== undefined ||
        patch.clozeDensity !== undefined ||
        patch.theme !== undefined
      ) {
        markProgressDirty();
      }
    },
    [markProgressDirty]
  );

  const rememberMask = useCallback((pointId: string, signature: string) => {
    setLastMasks((prev) => {
      const next = { ...prev, [pointId]: signature };
      lastMasksRef.current = next;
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
        ebbinghausRef.current = next;
        void storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(next));
        return next;
      });

      setPracticedIds((prev) => {
        if (prev.includes(pointId)) return prev;
        const next = [...prev, pointId];
        practicedIdsRef.current = next;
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
        dailyStatsRef.current = next;
        void storageSet(STORAGE_KEYS.DAILY_STATS, JSON.stringify(next));
        return next;
      });

      if (outcome === 'correct') {
        markProgressDirty({
          lastCorrectAt: {
            ...progressMetaRef.current.lastCorrectAt,
            [pointId]: now,
          },
        });
      } else {
        if ((progressMetaRef.current.snoozedUntil?.[pointId] ?? 0) > now) {
          const nextSnooze = { ...progressMetaRef.current.snoozedUntil };
          delete nextSnooze[pointId];
          markProgressDirty({
            snoozedUntil: nextSnooze,
            snoozedUpdatedAt: {
              ...progressMetaRef.current.snoozedUpdatedAt,
              [pointId]: now,
            },
          });
        } else {
          markProgressDirty();
        }
      }
    },
    [markProgressDirty]
  );

  const snoozePoint = useCallback(
    (pointId: string, days: number | null) => {
      const now = Date.now();
      const until = days === null ? PERMANENT_SNOOZE_UNTIL : now + days * DAY_MS;

      setPracticedIds((prev) => {
        if (prev.includes(pointId)) return prev;
        const next = [...prev, pointId];
        practicedIdsRef.current = next;
        void storageSet(STORAGE_KEYS.PRACTICED_IDS, JSON.stringify(next));
        return next;
      });

      setEbbinghaus((prev) => {
        const cur = prev[pointId];
        if (!cur) return prev;
        const next = {
          ...prev,
          [pointId]: {
            ...cur,
            stage: Math.max(cur.stage, 8),
            mastered: true,
            lastReviewedAt: now,
            nextReviewAt: Math.max(cur.nextReviewAt, until),
          },
        };
        ebbinghausRef.current = next;
        void storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(next));
        return next;
      });

      markProgressDirty({
        lastCorrectAt: {
          ...progressMetaRef.current.lastCorrectAt,
          [pointId]: now,
        },
        snoozedUntil: {
          ...progressMetaRef.current.snoozedUntil,
          [pointId]: until,
        },
        snoozedUpdatedAt: {
          ...progressMetaRef.current.snoozedUpdatedAt,
          [pointId]: now,
        },
      });

      showToast(
        days === null
          ? '已标为永久记熟，后续不再展示（可在资料库恢复）'
          : `已标为记熟，${days} 天内不再展示（可在资料库恢复）`
      );
    },
    [markProgressDirty, showToast]
  );

  const unsnoozePoint = useCallback(
    (pointId: string) => {
      const now = Date.now();
      const nextSnooze = { ...progressMetaRef.current.snoozedUntil };
      delete nextSnooze[pointId];
      const nextCorrect = { ...progressMetaRef.current.lastCorrectAt };
      delete nextCorrect[pointId];

      markProgressDirty({
        lastCorrectAt: nextCorrect,
        snoozedUntil: nextSnooze,
        snoozedUpdatedAt: {
          ...progressMetaRef.current.snoozedUpdatedAt,
          [pointId]: now,
        },
      });
      showToast('已恢复出题，后续练习将重新出现');
    },
    [markProgressDirty, showToast]
  );

  const savePointNote = useCallback(
    (pointId: string, rawNote: string) => {
      const now = Date.now();
      const cleaned = rawNote.trim();
      const nextNotes = { ...progressMetaRef.current.notes };
      if (cleaned) {
        nextNotes[pointId] = cleaned;
      } else {
        delete nextNotes[pointId];
      }
      markProgressDirty({
        notes: nextNotes,
        notesUpdatedAt: {
          ...progressMetaRef.current.notesUpdatedAt,
          [pointId]: now,
        },
      });
      showToast(cleaned ? '备注已保存（默认收起，点击可展开）' : '已清空这道题的备注');
    },
    [markProgressDirty, showToast]
  );

  const createConfuseGroup = useCallback(
    (rawName: string, initialPointId?: string, rawTip?: string): ConfuseGroup => {
      const now = Date.now();
      const existing = progressMetaRef.current.confuseGroups || {};
      const nextNum = Object.keys(existing).length + 1;
      const name = rawName.trim() || `易混组 ${nextNum}`;
      const id = `cg-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const group: ConfuseGroup = {
        id,
        name,
        pointIds: initialPointId ? [initialPointId] : [],
        ...(rawTip?.trim() ? { tip: rawTip.trim() } : {}),
        createdAt: now,
        updatedAt: now,
      };
      markProgressDirty({
        confuseGroups: {
          ...existing,
          [id]: group,
        },
      });
      showToast(
        initialPointId
          ? `已新建易混组「${name}」并加入本题`
          : `已新建易混组「${name}」`
      );
      return group;
    },
    [markProgressDirty, showToast]
  );

  const togglePointInConfuseGroup = useCallback(
    (groupId: string, pointId: string) => {
      const existing = progressMetaRef.current.confuseGroups || {};
      const target = existing[groupId];
      if (!target) return;
      const now = Date.now();
      const has = target.pointIds.includes(pointId);
      const nextPointIds = has
        ? target.pointIds.filter((id) => id !== pointId)
        : [...target.pointIds, pointId];
      markProgressDirty({
        confuseGroups: {
          ...existing,
          [groupId]: {
            ...target,
            pointIds: nextPointIds,
            updatedAt: now,
          },
        },
      });
      showToast(
        has
          ? `已从「${target.name}」移出`
          : `已加入易混组「${target.name}」（共 ${nextPointIds.length} 题）`
      );
    },
    [markProgressDirty, showToast]
  );

  const updateConfuseGroup = useCallback(
    (groupId: string, patch: { name?: string; tip?: string }) => {
      const existing = progressMetaRef.current.confuseGroups || {};
      const target = existing[groupId];
      if (!target) return;
      const now = Date.now();
      const nextName = patch.name !== undefined ? patch.name.trim() || target.name : target.name;
      const nextTip = patch.tip !== undefined ? patch.tip.trim() : target.tip || '';
      markProgressDirty({
        confuseGroups: {
          ...existing,
          [groupId]: {
            ...target,
            name: nextName,
            ...(nextTip ? { tip: nextTip } : { tip: undefined }),
            updatedAt: now,
          },
        },
      });
      showToast('易混组已更新');
    },
    [markProgressDirty, showToast]
  );

  const deleteConfuseGroup = useCallback(
    (groupId: string) => {
      const existing = progressMetaRef.current.confuseGroups || {};
      const target = existing[groupId];
      if (!target) return;
      const now = Date.now();
      const nextGroups = { ...existing };
      delete nextGroups[groupId];
      markProgressDirty({
        confuseGroups: nextGroups,
        deletedConfuseGroupAt: {
          ...progressMetaRef.current.deletedConfuseGroupAt,
          [groupId]: now,
        },
      });
      showToast(`已删除易混组「${target.name}」`);
    },
    [markProgressDirty, showToast]
  );

  // ============================================================
  // 学习计划任务 CRUD + 专注计时（正计时 / 番茄钟）+ 完成小结 + 顺延
  // ============================================================

  const pauseAllRunningInMap = (
    tasksMap: Record<string, StudyTask>,
    now: number,
    exceptKey?: string
  ): Record<string, StudyTask> => {
    let changed = false;
    const nextMap: Record<string, StudyTask> = { ...tasksMap };
    for (const [tid, t] of Object.entries(tasksMap)) {
      let taskChanged = false;
      const nextLogs: Record<string, StudyTaskOccurrence> = { ...(t.logs || {}) };
      for (const [dk, occ] of Object.entries(t.logs || {})) {
        if (exceptKey && `${tid}::${dk}` === exceptKey) continue;
        if (occ.status === 'in_progress' && occ.timerStartedAt) {
          nextLogs[dk] = {
            ...occ,
            elapsedSec: getLiveElapsedSec(occ, now),
            timerStartedAt: null,
            updatedAt: now,
          };
          taskChanged = true;
          changed = true;
        }
      }
      if (taskChanged) {
        nextMap[tid] = { ...t, logs: nextLogs, updatedAt: now };
      }
    }
    return changed ? nextMap : tasksMap;
  };

  const createStudyTask = useCallback(
    (input: {
      title: string;
      date: string;
      startTime?: string;
      endTime?: string;
      repeat: StudyTaskRepeat;
      repeatUntil?: string;
      category: string;
      plannedMinutes: number;
      note?: string;
    }): StudyTask => {
      const now = Date.now();
      const existing = progressMetaRef.current.studyTasks || {};
      const id = `st-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const plannedMinutes = Math.max(1, Math.min(1440, Math.round(input.plannedMinutes || 30)));
      const cleanStart = input.startTime?.trim() || '';
      const cleanEnd = input.endTime?.trim() || '';
      const task: StudyTask = {
        id,
        title: input.title.trim() || '新学习任务',
        date: input.date,
        ...(cleanStart ? { startTime: cleanStart } : {}),
        ...(cleanEnd ? { endTime: cleanEnd } : {}),
        repeat: input.repeat || 'none',
        ...(input.repeat !== 'none' && input.repeatUntil?.trim()
          ? { repeatUntil: input.repeatUntil.trim() }
          : {}),
        category: input.category.trim() || '背诵',
        plannedMinutes,
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
        logs: {},
        createdAt: now,
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: { ...existing, [id]: task },
      });
      showToast(`已创建学习任务「${task.title}」`);
      return task;
    },
    [markProgressDirty, showToast]
  );

  const updateStudyTask = useCallback(
    (
      taskId: string,
      patch: {
        title?: string;
        date?: string;
        startTime?: string;
        endTime?: string;
        repeat?: StudyTaskRepeat;
        repeatUntil?: string;
        category?: string;
        plannedMinutes?: number;
        note?: string;
      }
    ) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const nextRepeat = patch.repeat ?? target.repeat;
      const nextDate = patch.date ?? target.date;
      const nextLogs = { ...(target.logs || {}) };

      // 单日任务改日期时同步迁移当日执行记录
      if (target.repeat === 'none' && nextRepeat === 'none' && nextDate !== target.date && nextLogs[target.date]) {
        nextLogs[nextDate] = { ...nextLogs[target.date], updatedAt: now };
        delete nextLogs[target.date];
      }

      const nextNote = patch.note !== undefined ? patch.note.trim() : target.note || '';
      const nextStart = patch.startTime !== undefined ? patch.startTime.trim() : target.startTime || '';
      const nextEnd = patch.endTime !== undefined ? patch.endTime.trim() : target.endTime || '';
      const nextUntil =
        nextRepeat === 'none'
          ? ''
          : patch.repeatUntil !== undefined
            ? patch.repeatUntil.trim()
            : target.repeatUntil || '';

      const updated: StudyTask = {
        ...target,
        title: patch.title !== undefined ? patch.title.trim() || target.title : target.title,
        date: nextDate,
        ...(nextStart ? { startTime: nextStart } : { startTime: undefined }),
        ...(nextEnd ? { endTime: nextEnd } : { endTime: undefined }),
        repeat: nextRepeat,
        ...(nextUntil ? { repeatUntil: nextUntil } : { repeatUntil: undefined }),
        category:
          patch.category !== undefined ? patch.category.trim() || target.category : target.category,
        plannedMinutes:
          patch.plannedMinutes !== undefined
            ? Math.max(1, Math.min(1440, Math.round(patch.plannedMinutes)))
            : target.plannedMinutes,
        ...(nextNote ? { note: nextNote } : { note: undefined }),
        logs: nextLogs,
        updatedAt: now,
      };

      markProgressDirty({
        studyTasks: { ...existing, [taskId]: updated },
      });
      showToast('学习任务已更新');
    },
    [markProgressDirty, showToast]
  );

  const deleteStudyTask = useCallback(
    (taskId: string, onlyDateKey?: string) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();

      if (onlyDateKey && target.repeat !== 'none') {
        const occ = getTaskOccurrence(target, onlyDateKey);
        const nextOcc: StudyTaskOccurrence = {
          ...occ,
          elapsedSec: getLiveElapsedSec(occ, now),
          timerStartedAt: null,
          skipped: true,
          updatedAt: now,
        };
        markProgressDirty({
          studyTasks: {
            ...existing,
            [taskId]: {
              ...target,
              logs: { ...(target.logs || {}), [onlyDateKey]: nextOcc },
              updatedAt: now,
            },
          },
        });
        showToast(`已移除 ${onlyDateKey} 当天的「${target.title}」`);
        return;
      }

      const nextTasks = { ...existing };
      delete nextTasks[taskId];
      markProgressDirty({
        studyTasks: nextTasks,
        deletedStudyTaskAt: {
          ...progressMetaRef.current.deletedStudyTaskAt,
          [taskId]: now,
        },
      });
      showToast(`已删除任务「${target.title}」`);
    },
    [markProgressDirty, showToast]
  );

  const startStudyTask = useCallback(
    (taskId: string, dateKey: string, mode?: StudyTimerMode) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const pausedOthers = pauseAllRunningInMap(existing, now, `${taskId}::${dateKey}`);
      const freshTarget = pausedOthers[taskId] || target;
      const occ = getTaskOccurrence(freshTarget, dateKey);

      if (occ.status === 'in_progress' && occ.timerStartedAt) {
        return;
      }

      const nextOcc: StudyTaskOccurrence = {
        ...occ,
        status: 'in_progress',
        elapsedSec: Math.max(0, Math.floor(occ.elapsedSec || 0)),
        timerStartedAt: now,
        timerMode: mode || occ.timerMode || 'stopwatch',
        pomodoroSec: occ.pomodoroSec || DEFAULT_POMODORO_SEC,
        skipped: false,
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: {
          ...pausedOthers,
          [taskId]: {
            ...freshTarget,
            logs: { ...(freshTarget.logs || {}), [dateKey]: nextOcc },
            updatedAt: now,
          },
        },
      });
      showToast(`开始专注「${freshTarget.title}」`);
    },
    [markProgressDirty, showToast]
  );

  const pauseStudyTask = useCallback(
    (taskId: string, dateKey: string) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const occ = getTaskOccurrence(target, dateKey);
      const nextOcc: StudyTaskOccurrence = {
        ...occ,
        status: 'in_progress',
        elapsedSec: getLiveElapsedSec(occ, now),
        timerStartedAt: null,
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: {
          ...existing,
          [taskId]: {
            ...target,
            logs: { ...(target.logs || {}), [dateKey]: nextOcc },
            updatedAt: now,
          },
        },
      });
      showToast('已暂停专注计时');
    },
    [markProgressDirty, showToast]
  );

  const switchStudyTimerMode = useCallback(
    (taskId: string, dateKey: string, mode: StudyTimerMode, pomodoroMinutes?: number) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const occ = getTaskOccurrence(target, dateKey);
      const nextPomodoroSec = pomodoroMinutes
        ? Math.max(5, Math.min(180, Math.round(pomodoroMinutes))) * 60
        : occ.pomodoroSec || DEFAULT_POMODORO_SEC;
      const nextOcc: StudyTaskOccurrence = {
        ...occ,
        timerMode: mode,
        pomodoroSec: nextPomodoroSec,
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: {
          ...existing,
          [taskId]: {
            ...target,
            logs: { ...(target.logs || {}), [dateKey]: nextOcc },
            updatedAt: now,
          },
        },
      });
    },
    [markProgressDirty]
  );

  const completeStudyTask = useCallback(
    (taskId: string, dateKey: string, summary?: string) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const occ = getTaskOccurrence(target, dateKey);
      const cleanedSummary = summary !== undefined ? summary.trim() : occ.summary || '';
      const nextOcc: StudyTaskOccurrence = {
        ...occ,
        status: 'done',
        elapsedSec: getLiveElapsedSec(occ, now),
        timerStartedAt: null,
        completedAt: now,
        ...(cleanedSummary ? { summary: cleanedSummary } : { summary: undefined }),
        skipped: false,
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: {
          ...existing,
          [taskId]: {
            ...target,
            logs: { ...(target.logs || {}), [dateKey]: nextOcc },
            updatedAt: now,
          },
        },
      });
      showToast(`🎉 已完成「${target.title}」！`);
    },
    [markProgressDirty, showToast]
  );

  const reopenStudyTask = useCallback(
    (taskId: string, dateKey: string) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const occ = getTaskOccurrence(target, dateKey);
      const nextOcc: StudyTaskOccurrence = {
        ...occ,
        status: (occ.elapsedSec || 0) > 0 ? 'in_progress' : 'todo',
        timerStartedAt: null,
        completedAt: undefined,
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: {
          ...existing,
          [taskId]: {
            ...target,
            logs: { ...(target.logs || {}), [dateKey]: nextOcc },
            updatedAt: now,
          },
        },
      });
      showToast(`已恢复「${target.title}」为未完成`);
    },
    [markProgressDirty, showToast]
  );

  const updateStudyTaskSummary = useCallback(
    (taskId: string, dateKey: string, summary: string) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const occ = getTaskOccurrence(target, dateKey);
      const cleaned = summary.trim();
      const nextOcc: StudyTaskOccurrence = {
        ...occ,
        ...(cleaned ? { summary: cleaned } : { summary: undefined }),
        updatedAt: now,
      };
      markProgressDirty({
        studyTasks: {
          ...existing,
          [taskId]: {
            ...target,
            logs: { ...(target.logs || {}), [dateKey]: nextOcc },
            updatedAt: now,
          },
        },
      });
      showToast(cleaned ? '完成小结已保存' : '已清空小结');
    },
    [markProgressDirty, showToast]
  );

  const postponeStudyTask = useCallback(
    (taskId: string, fromDateKey: string, toDateKey?: string) => {
      const existing = progressMetaRef.current.studyTasks || {};
      const target = existing[taskId];
      if (!target) return;
      const now = Date.now();
      const destDate = toDateKey || addDays(fromDateKey, 1);
      if (destDate === fromDateKey) return;

      const occ = getTaskOccurrence(target, fromDateKey);
      const settledSec = getLiveElapsedSec(occ, now);

      if (target.repeat === 'none') {
        const nextLogs = { ...(target.logs || {}) };
        delete nextLogs[fromDateKey];
        nextLogs[destDate] = {
          ...occ,
          status: settledSec > 0 ? 'in_progress' : 'todo',
          elapsedSec: settledSec,
          timerStartedAt: null,
          skipped: false,
          updatedAt: now,
        };
        markProgressDirty({
          studyTasks: {
            ...existing,
            [taskId]: {
              ...target,
              date: destDate,
              logs: nextLogs,
              updatedAt: now,
            },
          },
        });
      } else {
        const carryId = `st-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const carryTask: StudyTask = {
          id: carryId,
          title: target.title.endsWith('（顺延）') ? target.title : `${target.title}（顺延）`,
          date: destDate,
          ...(target.startTime ? { startTime: target.startTime } : {}),
          ...(target.endTime ? { endTime: target.endTime } : {}),
          repeat: 'none',
          category: target.category,
          plannedMinutes: target.plannedMinutes,
          ...(target.note ? { note: target.note } : {}),
          logs:
            settledSec > 0
              ? {
                  [destDate]: {
                    ...occ,
                    status: 'in_progress',
                    elapsedSec: settledSec,
                    timerStartedAt: null,
                    skipped: false,
                    updatedAt: now,
                  },
                }
              : {},
          createdAt: now,
          updatedAt: now,
        };
        const skippedOcc: StudyTaskOccurrence = {
          ...occ,
          elapsedSec: 0,
          timerStartedAt: null,
          skipped: true,
          updatedAt: now,
        };
        markProgressDirty({
          studyTasks: {
            ...existing,
            [taskId]: {
              ...target,
              logs: { ...(target.logs || {}), [fromDateKey]: skippedOcc },
              updatedAt: now,
            },
            [carryId]: carryTask,
          },
        });
      }
      showToast(`已将「${target.title}」顺延到 ${destDate}`);
    },
    [markProgressDirty, showToast]
  );

  const postponeAllUnfinished = useCallback(
    (fromDateKey: string, toDateKey?: string): number => {
      const existing = progressMetaRef.current.studyTasks || {};
      const destDate = toDateKey || addDays(fromDateKey, 1);
      if (destDate === fromDateKey) return 0;
      const now = Date.now();
      const nextTasks: Record<string, StudyTask> = { ...existing };
      let moved = 0;

      for (const target of Object.values(existing)) {
        if (!doesTaskOccurOnDate(target, fromDateKey)) continue;
        const occ = getTaskOccurrence(target, fromDateKey);
        if (occ.status === 'done') continue;
        const settledSec = getLiveElapsedSec(occ, now);
        moved += 1;

        if (target.repeat === 'none') {
          const nextLogs = { ...(target.logs || {}) };
          delete nextLogs[fromDateKey];
          nextLogs[destDate] = {
            ...occ,
            status: settledSec > 0 ? 'in_progress' : 'todo',
            elapsedSec: settledSec,
            timerStartedAt: null,
            skipped: false,
            updatedAt: now,
          };
          nextTasks[target.id] = {
            ...target,
            date: destDate,
            logs: nextLogs,
            updatedAt: now,
          };
        } else {
          const carryId = `st-${(now + moved).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          nextTasks[target.id] = {
            ...target,
            logs: {
              ...(target.logs || {}),
              [fromDateKey]: {
                ...occ,
                elapsedSec: 0,
                timerStartedAt: null,
                skipped: true,
                updatedAt: now,
              },
            },
            updatedAt: now,
          };
          nextTasks[carryId] = {
            id: carryId,
            title: target.title.endsWith('（顺延）') ? target.title : `${target.title}（顺延）`,
            date: destDate,
            ...(target.startTime ? { startTime: target.startTime } : {}),
            ...(target.endTime ? { endTime: target.endTime } : {}),
            repeat: 'none',
            category: target.category,
            plannedMinutes: target.plannedMinutes,
            ...(target.note ? { note: target.note } : {}),
            logs:
              settledSec > 0
                ? {
                    [destDate]: {
                      ...occ,
                      status: 'in_progress',
                      elapsedSec: settledSec,
                      timerStartedAt: null,
                      skipped: false,
                      updatedAt: now,
                    },
                  }
                : {},
            createdAt: now + moved,
            updatedAt: now,
          };
        }
      }

      if (moved > 0) {
        markProgressDirty({ studyTasks: nextTasks });
        showToast(`已将 ${moved} 项未完成任务顺延到 ${destDate}`);
      } else {
        showToast('当天任务已全部完成，无需顺延');
      }
      return moved;
    },
    [markProgressDirty, showToast]
  );

  // ============================================================
  // 手动调整挖空（改空） & 手动新建/编辑/删除自建卡片
  // ============================================================

  const getOriginalBlanks = useCallback(
    (pointId: string): ClozeSpan[] => {
      const builtIn = bank.items.find((x) => x.id === pointId);
      if (builtIn) return builtIn.blanks || [];
      const custom = progressMetaRef.current.customPoints?.[pointId];
      return custom?.blanks || [];
    },
    [bank]
  );

  const saveCustomBlanks = useCallback(
    (pointId: string, blanks: ClozeSpan[]) => {
      const now = Date.now();
      const sorted = [...blanks].sort((a, b) => a.start - b.start);
      const existingCustomPt = progressMetaRef.current.customPoints?.[pointId];
      if (existingCustomPt) {
        const nextCustomBlanks = { ...(progressMetaRef.current.customBlanks || {}) };
        delete nextCustomBlanks[pointId];
        markProgressDirty({
          customPoints: {
            ...progressMetaRef.current.customPoints,
            [pointId]: {
              ...existingCustomPt,
              blanks: sorted,
              updatedAt: now,
            },
          },
          customBlanks: nextCustomBlanks,
          customBlanksUpdatedAt: {
            ...progressMetaRef.current.customBlanksUpdatedAt,
            [pointId]: now,
          },
        });
      } else {
        markProgressDirty({
          customBlanks: {
            ...(progressMetaRef.current.customBlanks || {}),
            [pointId]: sorted,
          },
          customBlanksUpdatedAt: {
            ...(progressMetaRef.current.customBlanksUpdatedAt || {}),
            [pointId]: now,
          },
        });
      }
      showToast(`已保存 ${sorted.length} 处自定义挖空`);
    },
    [markProgressDirty, showToast]
  );

  const resetCustomBlanks = useCallback(
    (pointId: string) => {
      const now = Date.now();
      const nextCustomBlanks = { ...(progressMetaRef.current.customBlanks || {}) };
      delete nextCustomBlanks[pointId];
      markProgressDirty({
        customBlanks: nextCustomBlanks,
        customBlanksUpdatedAt: {
          ...(progressMetaRef.current.customBlanksUpdatedAt || {}),
          [pointId]: now,
        },
      });
      showToast('已恢复默认挖空');
    },
    [markProgressDirty, showToast]
  );

  const getOriginalQaAnswer = useCallback(
    (pointId: string): string[] => {
      const builtIn = bank.items.find((x) => x.id === pointId);
      if (builtIn) return builtIn.answerPoints || [];
      const custom = progressMetaRef.current.customPoints?.[pointId];
      return custom?.answerPoints || [];
    },
    [bank]
  );

  const saveCustomQaAnswer = useCallback(
    (pointId: string, answerPoints: string[]) => {
      const cleaned = answerPoints.map((s) => s.trim()).filter(Boolean);
      if (cleaned.length === 0) return;
      const now = Date.now();
      const existingCustomPt = progressMetaRef.current.customPoints?.[pointId];
      if (existingCustomPt) {
        const nextQaMap = { ...(progressMetaRef.current.customQaAnswers || {}) };
        delete nextQaMap[pointId];
        markProgressDirty({
          customPoints: {
            ...progressMetaRef.current.customPoints,
            [pointId]: {
              ...existingCustomPt,
              answerPoints: cleaned,
              updatedAt: now,
            },
          },
          customQaAnswers: nextQaMap,
          customQaAnswersUpdatedAt: {
            ...(progressMetaRef.current.customQaAnswersUpdatedAt || {}),
            [pointId]: now,
          },
        });
      } else {
        markProgressDirty({
          customQaAnswers: {
            ...(progressMetaRef.current.customQaAnswers || {}),
            [pointId]: cleaned,
          },
          customQaAnswersUpdatedAt: {
            ...(progressMetaRef.current.customQaAnswersUpdatedAt || {}),
            [pointId]: now,
          },
        });
      }
      showToast(`已保存 ${cleaned.length} 条参考答案`);
    },
    [markProgressDirty, showToast]
  );

  const resetCustomQaAnswer = useCallback(
    (pointId: string) => {
      const now = Date.now();
      const nextQaMap = { ...(progressMetaRef.current.customQaAnswers || {}) };
      delete nextQaMap[pointId];
      markProgressDirty({
        customQaAnswers: nextQaMap,
        customQaAnswersUpdatedAt: {
          ...(progressMetaRef.current.customQaAnswersUpdatedAt || {}),
          [pointId]: now,
        },
      });
      showToast('已恢复默认参考答案');
    },
    [markProgressDirty, showToast]
  );

  const createCustomPoint = useCallback(
    (input: {
      chapter: string;
      section: string;
      topic: string;
      title?: string;
      content: string;
      kind: QuestionKind;
      blanks?: ClozeSpan[];
      options?: ChoiceOption[];
      correctAnswers?: string[];
      answerPoints?: string[];
      answerKeywords?: string;
      examTip?: string;
      groupIds?: string[];
    }): KnowledgePoint => {
      const now = Date.now();
      const id = `uc-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const isChoice = input.kind === 'choice';
      const isQa = input.kind === 'qa';
      const cleanedContent = input.content.trim();
      const topic = input.topic.trim() || '我的自建卡';
      const chapter = input.chapter.trim() || '自建卡片';
      const section = input.section.trim() || topic;
      const point: KnowledgePoint = {
        id,
        chapter,
        section,
        topic,
        title: input.title?.trim() || topic,
        content: cleanedContent,
        page: 1,
        kind: isChoice ? 'choice' : isQa ? 'qa' : 'cloze',
        blanks: isChoice || isQa ? [] : [...(input.blanks || [])].sort((a, b) => a.start - b.start),
        ...(isChoice
          ? {
              options: input.options || [],
              correctAnswers: input.correctAnswers || [],
              multi: (input.correctAnswers?.length || 0) > 1,
            }
          : {}),
        ...(isQa
          ? {
              answerPoints: (input.answerPoints || []).map((s) => s.trim()).filter(Boolean),
              answerKeywords: input.answerKeywords?.trim() || undefined,
            }
          : {}),
        examTip:
          input.examTip?.trim() ||
          (isChoice
            ? `本题正确答案为 ${(input.correctAnswers || []).join('')}。`
            : isQa
              ? '自建问答题，先口头作答再点击展开参考答案对照复盘。'
              : '自建零散考点，可随时点「改空」微调挖空位置。'),
        isCustom: true,
        createdAt: now,
        updatedAt: now,
      };

      const nextCustomPoints = {
        ...(progressMetaRef.current.customPoints || {}),
        [id]: point,
      };

      let nextGroups = progressMetaRef.current.confuseGroups || {};
      if (input.groupIds && input.groupIds.length > 0) {
        nextGroups = { ...nextGroups };
        for (const gid of input.groupIds) {
          const g = nextGroups[gid];
          if (g && !g.pointIds.includes(id)) {
            nextGroups[gid] = {
              ...g,
              pointIds: [...g.pointIds, id],
              updatedAt: now,
            };
          }
        }
      }

      markProgressDirty({
        customPoints: nextCustomPoints,
        confuseGroups: nextGroups,
      });
      showToast(
        input.groupIds && input.groupIds.length > 0
          ? '已添加自建卡片并归入所选文件夹'
          : '已添加自建卡片，随时可练可改空'
      );
      return point;
    },
    [markProgressDirty, showToast]
  );

  const updateCustomPoint = useCallback(
    (
      pointId: string,
      patch: {
        chapter?: string;
        section?: string;
        topic?: string;
        title?: string;
        content?: string;
        kind?: QuestionKind;
        blanks?: ClozeSpan[];
        options?: ChoiceOption[];
        correctAnswers?: string[];
        answerPoints?: string[];
        answerKeywords?: string;
        examTip?: string;
        groupIds?: string[];
      }
    ) => {
      const existing = progressMetaRef.current.customPoints || {};
      const target = existing[pointId];
      if (!target) return;
      const now = Date.now();
      const nextKind = patch.kind ?? target.kind ?? 'cloze';
      const isChoice = nextKind === 'choice';
      const isQa = nextKind === 'qa';
      const nextAnswers = patch.correctAnswers ?? target.correctAnswers ?? [];
      const updated: KnowledgePoint = {
        ...target,
        chapter: patch.chapter !== undefined ? patch.chapter.trim() || target.chapter : target.chapter,
        section: patch.section !== undefined ? patch.section.trim() || target.section : target.section,
        topic: patch.topic !== undefined ? patch.topic.trim() || target.topic : target.topic,
        title: patch.title !== undefined ? patch.title.trim() || target.title : target.title,
        content: patch.content !== undefined ? patch.content.trim() || target.content : target.content,
        kind: nextKind,
        blanks:
          isChoice || isQa
            ? []
            : [...(patch.blanks ?? target.blanks ?? [])].sort((a, b) => a.start - b.start),
        options: isChoice ? (patch.options ?? target.options ?? []) : undefined,
        correctAnswers: isChoice ? nextAnswers : undefined,
        multi: isChoice ? nextAnswers.length > 1 : undefined,
        answerPoints: isQa
          ? (patch.answerPoints ?? target.answerPoints ?? []).map((s) => s.trim()).filter(Boolean)
          : undefined,
        answerKeywords: isQa
          ? (patch.answerKeywords !== undefined ? patch.answerKeywords.trim() || undefined : target.answerKeywords)
          : undefined,
        examTip: patch.examTip !== undefined ? patch.examTip.trim() : target.examTip,
        isCustom: true,
        updatedAt: now,
      };

      let nextGroups = progressMetaRef.current.confuseGroups || {};
      if (patch.groupIds !== undefined) {
        const wanted = new Set(patch.groupIds);
        nextGroups = { ...nextGroups };
        for (const [gid, g] of Object.entries(nextGroups)) {
          const has = g.pointIds.includes(pointId);
          const shouldHave = wanted.has(gid);
          if (shouldHave && !has) {
            nextGroups[gid] = { ...g, pointIds: [...g.pointIds, pointId], updatedAt: now };
          } else if (!shouldHave && has) {
            nextGroups[gid] = {
              ...g,
              pointIds: g.pointIds.filter((x) => x !== pointId),
              updatedAt: now,
            };
          }
        }
      }

      const nextCustomBlanks = { ...(progressMetaRef.current.customBlanks || {}) };
      delete nextCustomBlanks[pointId];

      markProgressDirty({
        customPoints: { ...existing, [pointId]: updated },
        customBlanks: nextCustomBlanks,
        confuseGroups: nextGroups,
      });
      showToast('自建卡片已更新');
    },
    [markProgressDirty, showToast]
  );

  const deleteCustomPoint = useCallback(
    (pointId: string) => {
      const existing = progressMetaRef.current.customPoints || {};
      const target = existing[pointId];
      if (!target) return;
      const now = Date.now();
      const nextCustomPoints = { ...existing };
      delete nextCustomPoints[pointId];

      const nextCustomBlanks = { ...(progressMetaRef.current.customBlanks || {}) };
      delete nextCustomBlanks[pointId];

      // 顺便从各文件夹中移除该自建卡引用
      const curGroups = progressMetaRef.current.confuseGroups || {};
      const nextGroups: Record<string, ConfuseGroup> = {};
      for (const [gid, g] of Object.entries(curGroups)) {
        if (g.pointIds.includes(pointId)) {
          nextGroups[gid] = {
            ...g,
            pointIds: g.pointIds.filter((x) => x !== pointId),
            updatedAt: now,
          };
        } else {
          nextGroups[gid] = g;
        }
      }

      setEbbinghaus((prev) => {
        if (!prev[pointId]) return prev;
        const next = { ...prev };
        delete next[pointId];
        ebbinghausRef.current = next;
        void storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(next));
        return next;
      });

      markProgressDirty({
        customPoints: nextCustomPoints,
        deletedCustomPointAt: {
          ...(progressMetaRef.current.deletedCustomPointAt || {}),
          [pointId]: now,
        },
        customBlanks: nextCustomBlanks,
        confuseGroups: nextGroups,
        deletedWrongAt: {
          ...(progressMetaRef.current.deletedWrongAt || {}),
          [pointId]: now,
        },
      });
      showToast(`已删除自建卡片「${target.topic}」`);
    },
    [markProgressDirty, showToast]
  );

  const removeWrongItem = useCallback(
    (pointId: string) => {
      const now = Date.now();
      setEbbinghaus((prev) => {
        const next = { ...prev };
        delete next[pointId];
        ebbinghausRef.current = next;
        void storageSet(STORAGE_KEYS.EBBINGHAUS, JSON.stringify(next));
        return next;
      });
      markProgressDirty({
        deletedWrongAt: {
          ...progressMetaRef.current.deletedWrongAt,
          [pointId]: now,
        },
      });
    },
    [markProgressDirty]
  );

  const resetAllProgress = useCallback(() => {
    const now = Date.now();
    ebbinghausRef.current = {};
    practicedIdsRef.current = [];
    dailyStatsRef.current = {};
    lastMasksRef.current = {};
    setEbbinghaus({});
    setPracticedIds([]);
    setDailyStats({});
    setLastMasks({});
    void storageSet(STORAGE_KEYS.EBBINGHAUS, '{}');
    void storageSet(STORAGE_KEYS.PRACTICED_IDS, '[]');
    void storageSet(STORAGE_KEYS.DAILY_STATS, '{}');
    void storageSet(STORAGE_KEYS.LAST_MASKS, '{}');
    markProgressDirty({
      deletedWrongAt: {},
      lastCorrectAt: {},
      snoozedUntil: {},
      snoozedUpdatedAt: {},
      resetAt: now,
    });
    showToast('学习记录已清空，并将在稍后同步到云端');
  }, [markProgressDirty, showToast]);

  const triggerCheckUpdate = useCallback(
    async (manual = false): Promise<UpdateCheckResult> => {
      setCheckingUpdate(true);
      try {
        const res = await checkServerUpdate(
          settings.updateServerUrl,
          bank.dataVersion,
          authSession?.usernameKey
        );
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
    [settings.updateServerUrl, bank.dataVersion, authSession?.usernameKey, showToast]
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

    if (updateCheck.hasAppUpdate) {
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

  const customPointsList = useMemo<KnowledgePoint[]>(
    () =>
      Object.values(progressMeta.customPoints || {})
        .map((pt) => ({ ...pt, isCustom: true }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    [progressMeta.customPoints]
  );

  // 将内置题库 + 用户自建卡片 + 用户手动调整后的挖空/问答答案覆盖，统一合成全局生效的题库
  const effectiveBank = useMemo<KnowledgeBank>(() => {
    const customBlanksMap = progressMeta.customBlanks || {};
    const customQaMap = progressMeta.customQaAnswers || {};
    const mergedBuiltIn = bank.items.map((item) => {
      if (item.kind === 'qa') {
        const qaOverride = customQaMap[item.id];
        if (qaOverride && qaOverride.length > 0) {
          return { ...item, answerPoints: qaOverride };
        }
        return item;
      }
      const override = customBlanksMap[item.id];
      if (override && override.length > 0 && item.kind !== 'choice') {
        return { ...item, blanks: override };
      }
      return item;
    });
    const allItems =
      customPointsList.length > 0 ? [...mergedBuiltIn, ...customPointsList] : mergedBuiltIn;
    return {
      ...bank,
      totalCount: allItems.length,
      items: allItems,
    };
  }, [bank, customPointsList, progressMeta.customBlanks, progressMeta.customQaAnswers]);

  const pointsById = useMemo(() => {
    const map = new Map<string, KnowledgePoint>();
    for (const item of effectiveBank.items) {
      map.set(item.id, item);
    }
    return map;
  }, [effectiveBank]);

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

  const confuseGroupsList = useMemo<ConfuseGroup[]>(
    () =>
      Object.values(progressMeta.confuseGroups || {}).sort(
        (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)
      ),
    [progressMeta.confuseGroups]
  );

  const studyTasksList = useMemo<StudyTask[]>(
    () =>
      Object.values(progressMeta.studyTasks || {}).sort(
        (a, b) => a.createdAt - b.createdAt
      ),
    [progressMeta.studyTasks]
  );

  const lastSyncedAt = authSession?.lastSyncedAt ?? null;

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      bank: effectiveBank,
      pointsById,
      ebbinghaus,
      practicedIds,
      lastCorrectAt: progressMeta.lastCorrectAt,
      snoozedUntil: progressMeta.snoozedUntil,
      notes: progressMeta.notes,
      confuseGroups: confuseGroupsList,
      studyTasks: studyTasksList,
      customBlanks: progressMeta.customBlanks || {},
      customQaAnswers: progressMeta.customQaAnswers || {},
      customPoints: customPointsList,
      dailyStats,
      todayStats,
      streakDays,
      settings,
      lastMasks,
      syncConfig,
      authSession,
      syncStatus,
      syncError,
      hasUnsyncedChanges,
      lastSyncedAt,
      saveSyncConfig,
      loginAccount,
      registerAccount,
      logoutAccount,
      syncNow,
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
      snoozePoint,
      unsnoozePoint,
      savePointNote,
      createConfuseGroup,
      togglePointInConfuseGroup,
      updateConfuseGroup,
      deleteConfuseGroup,
      createStudyTask,
      updateStudyTask,
      deleteStudyTask,
      startStudyTask,
      pauseStudyTask,
      switchStudyTimerMode,
      completeStudyTask,
      reopenStudyTask,
      updateStudyTaskSummary,
      postponeStudyTask,
      postponeAllUnfinished,
      getOriginalBlanks,
      saveCustomBlanks,
      resetCustomBlanks,
      getOriginalQaAnswer,
      saveCustomQaAnswer,
      resetCustomQaAnswer,
      createCustomPoint,
      updateCustomPoint,
      deleteCustomPoint,
      rememberMask,
      removeWrongItem,
      resetAllProgress,
      triggerCheckUpdate,
      dismissUpdateBanner,
      performUpdateNow,
    }),
    [
      ready,
      effectiveBank,
      pointsById,
      ebbinghaus,
      practicedIds,
      progressMeta.lastCorrectAt,
      progressMeta.snoozedUntil,
      progressMeta.notes,
      progressMeta.customBlanks,
      progressMeta.customQaAnswers,
      confuseGroupsList,
      studyTasksList,
      customPointsList,
      dailyStats,
      todayStats,
      streakDays,
      settings,
      lastMasks,
      syncConfig,
      authSession,
      syncStatus,
      syncError,
      hasUnsyncedChanges,
      lastSyncedAt,
      saveSyncConfig,
      loginAccount,
      registerAccount,
      logoutAccount,
      syncNow,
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
      snoozePoint,
      unsnoozePoint,
      savePointNote,
      createConfuseGroup,
      togglePointInConfuseGroup,
      updateConfuseGroup,
      deleteConfuseGroup,
      createStudyTask,
      updateStudyTask,
      deleteStudyTask,
      startStudyTask,
      pauseStudyTask,
      switchStudyTimerMode,
      completeStudyTask,
      reopenStudyTask,
      updateStudyTaskSummary,
      postponeStudyTask,
      postponeAllUnfinished,
      getOriginalBlanks,
      saveCustomBlanks,
      resetCustomBlanks,
      getOriginalQaAnswer,
      saveCustomQaAnswer,
      resetCustomQaAnswer,
      createCustomPoint,
      updateCustomPoint,
      deleteCustomPoint,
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
