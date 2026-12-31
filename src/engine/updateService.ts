import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import type { KnowledgeBank, UpdateCheckResult, VersionManifest } from '../types';

export const CURRENT_APP_VERSION = '1.0.47';
export const CURRENT_VERSION_CODE = 108;
export const CURRENT_BUNDLE_VERSION = '1.0.47';
export const DEFAULT_GITHUB_REPO = 'KnoWsea/wenzhi-memo';

const envMeta = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};
export const IS_BETA_CHANNEL = envMeta.VITE_CHANNEL === 'beta';
export const EFFECTIVE_APP_VERSION = envMeta.VITE_BETA_VERSION || CURRENT_APP_VERSION;
export const EFFECTIVE_BUNDLE_VERSION = envMeta.VITE_BETA_VERSION || CURRENT_BUNDLE_VERSION;
export const BETA_ACCOUNT_KEYS = new Set(['bingbing']);
export const BETA_MANIFEST_URL = 'https://knowsea.github.io/wenzhi-memo/beta/version.json';

export function isCanaryAccount(usernameKey?: string | null): boolean {
  if (!usernameKey) return false;
  return BETA_ACCOUNT_KEYS.has(usernameKey.trim().toLowerCase());
}

/**
 * 音频朗读与磨耳朵连播已正式全量开放给所有账号
 */
export function isAudioFeatureEnabled(_usernameKey?: string | null): boolean {
  return true;
}

export interface ApkDownloadProgress {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  stage?: 'apk' | 'ota';
}

export interface ApkInstallResult {
  status: 'installing' | 'need_permission';
  filePath?: string;
}

export interface WebBundleApplyResult {
  status: 'applied';
  bundleVersion: string;
  path?: string;
}

interface ApkUpdaterPlugin {
  downloadAndInstall(options: {
    url?: string;
    urls?: string[];
    fileName?: string;
  }): Promise<ApkInstallResult>;
  downloadAndApplyWebBundle(options: {
    url?: string;
    urls?: string[];
    deltaUrl?: string;
    deltaUrls?: string[];
    baseVersionCode?: number;
    bundleVersion: string;
  }): Promise<WebBundleApplyResult>;
  installDownloaded(options: { fileName?: string }): Promise<ApkInstallResult>;
  readClipboardText(): Promise<{ text?: string }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: ApkDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

/**
 * 优先走 Android 原生 ClipboardManager（绕过 WebView 静默权限拦截），
 * 网页/iOS 退回 navigator.clipboard.readText()
 */
export async function readClipboardTextSafe(): Promise<string> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ApkUpdater')) {
    try {
      const res = await ApkUpdater.readClipboardText();
      if (res && typeof res.text === 'string' && res.text.trim()) {
        return res.text;
      }
    } catch {
      // fallback to browser clipboard API
    }
  }
  try {
    if (navigator.clipboard?.readText) {
      return (await navigator.clipboard.readText()) || '';
    }
  } catch {
    // ignore permission denied
  }
  return '';
}

export function getRuntimePlatform(): 'android' | 'ios' | 'web' {
  const p = Capacitor.getPlatform();
  if (p === 'android' || p === 'ios') return p;
  return 'web';
}

export function normalizeSource(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function parseGithubRepo(source: string): { owner: string; repo: string } | null {
  const cleaned = normalizeSource(source)
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '');
  const m = cleaned.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

function buildVersionCandidateUrls(source: string, ts: number, useBetaChannel = false): string[] {
  const gh = parseGithubRepo(source);
  if (gh) {
    const ownerLower = gh.owner.toLowerCase();
    const manifestRel = useBetaChannel ? 'beta/version.json' : 'version.json';
    const raw = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/${manifestRel}`;
    return [
      `https://gh-proxy.org/${raw}?t=${ts}`,
      `https://gh-proxy.com/${raw}?t=${ts}`,
      `https://${ownerLower}.github.io/${gh.repo}/${manifestRel}?t=${ts}`,
      `https://edgeone.gh-proxy.com/${raw}?t=${ts}`,
      `https://hk.gh-proxy.com/${raw}?t=${ts}`,
    ];
  }
  const base = normalizeSource(source);
  if (base.endsWith('.json')) {
    return [`${base}${base.includes('?') ? '&' : '?'}t=${ts}`];
  }
  return [`${base}/api/version?t=${ts}`, `${base}/version.json?t=${ts}`];
}

function buildDataCandidateUrls(source: string, dataUrl: string, ts: number): string[] {
  if (/^https?:\/\//i.test(dataUrl)) {
    const sep = dataUrl.includes('?') ? '&' : '?';
    return [`${dataUrl}${sep}t=${ts}`];
  }
  const gh = parseGithubRepo(source);
  if (gh) {
    const rel = (dataUrl || 'knowledge-bank.json').replace(/^\/+/, '');
    const ownerLower = gh.owner.toLowerCase();
    const raw = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/${rel}`;
    return [
      `https://gh-proxy.org/${raw}?t=${ts}`,
      `https://gh-proxy.com/${raw}?t=${ts}`,
      `https://hk.gh-proxy.com/${raw}?t=${ts}`,
      `https://edgeone.gh-proxy.com/${raw}?t=${ts}`,
      `https://${ownerLower}.github.io/${gh.repo}/${rel}?t=${ts}`,
      `https://ghfast.top/${raw}?t=${ts}`,
    ];
  }
  const base = normalizeSource(source);
  const path = dataUrl.startsWith('/') ? dataUrl : `/${dataUrl || 'knowledge-bank.json'}`;
  return [`${base}${path}?t=${ts}`];
}

/**
 * 构造 APK 多国内加速节点列表，交由原生并行测速挑最快的下载！
 */
function buildApkMirrorUrls(source: string, manifest: VersionManifest): string[] {
  const list: string[] = [];
  const add = (u?: string) => {
    if (u && u.trim() && !list.includes(u.trim())) list.push(u.trim());
  };

  if (Array.isArray(manifest.androidDownloadUrls)) {
    manifest.androidDownloadUrls.forEach(add);
  }
  if (manifest.androidDownloadUrl) {
    add(resolvePackageUrl(source, manifest.androidDownloadUrl));
  }
  const gh = parseGithubRepo(source || DEFAULT_GITHUB_REPO);
  if (gh && manifest.appVersion) {
    const tag = `v${manifest.appVersion}`;
    const fname = `wenzhi-memo-${tag}.apk`;
    const rawApk = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/releases/${fname}`;
    add(`https://gh-proxy.org/${rawApk}`);
    add(`https://gh-proxy.com/${rawApk}`);
    add(`https://${gh.owner.toLowerCase()}.github.io/${gh.repo}/releases/${fname}`);
    const ghReleaseDirect = `https://github.com/${gh.owner}/${gh.repo}/releases/download/${tag}/${fname}`;
    add(`https://gh-proxy.org/${ghReleaseDirect}`);
    add(`https://gh-proxy.com/${ghReleaseDirect}`);
    add(`https://hk.gh-proxy.com/${ghReleaseDirect}`);
    add(`https://edgeone.gh-proxy.com/${ghReleaseDirect}`);
    add(`https://ghfast.top/${ghReleaseDirect}`);
  }
  return list;
}

/**
 * 构造极速 OTA 前端热更新包多加速镜像列表（优先实测国内高速线路，淘汰失效慢节点）
 */
function buildOtaBundleMirrorUrls(source: string, manifest: VersionManifest): string[] {
  const list: string[] = [];
  const add = (u?: string) => {
    if (u && u.trim() && !list.includes(u.trim())) list.push(u.trim());
  };

  const rel = (manifest.bundleUrl || (manifest.bundleVersion ? `ota/bundle-v${manifest.bundleVersion}.zip` : ''))
    .replace(/^\/+/, '');
  const gh = parseGithubRepo(source || DEFAULT_GITHUB_REPO);
  if (gh && rel) {
    const raw = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/${rel}`;
    add(`https://gh-proxy.com/${raw}`);
    add(`https://edgeone.gh-proxy.com/${raw}`);
    add(`https://gh-proxy.org/${raw}`);
    add(`https://${gh.owner.toLowerCase()}.github.io/${gh.repo}/${rel}`);
    add(`https://hk.gh-proxy.com/${raw}`);
  } else if (rel) {
    add(resolvePackageUrl(source, rel));
  }
  if (Array.isArray(manifest.bundleUrls)) {
    manifest.bundleUrls.forEach(add);
  }
  return list;
}

function buildOtaDeltaMirrorUrls(source: string, manifest: VersionManifest): string[] {
  const list: string[] = [];
  const add = (u?: string) => {
    if (u && u.trim() && !list.includes(u.trim())) list.push(u.trim());
  };
  const rel = (manifest.deltaBundleUrl || '').replace(/^\/+/, '');
  const gh = parseGithubRepo(source || DEFAULT_GITHUB_REPO);
  if (gh && rel) {
    const raw = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/${rel}`;
    add(`https://gh-proxy.com/${raw}`);
    add(`https://edgeone.gh-proxy.com/${raw}`);
    add(`https://gh-proxy.org/${raw}`);
    add(`https://${gh.owner.toLowerCase()}.github.io/${gh.repo}/${rel}`);
    add(`https://hk.gh-proxy.com/${raw}`);
  } else if (rel) {
    add(resolvePackageUrl(source, rel));
  }
  if (Array.isArray(manifest.deltaBundleUrls)) {
    manifest.deltaBundleUrls.forEach(add);
  }
  return list;
}

export function resolvePackageUrl(source: string, rawUrl: string): string {
  if (!rawUrl) return '';
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const gh = parseGithubRepo(source);
  if (gh) {
    return `https://github.com/${gh.owner}/${gh.repo}/releases/latest`;
  }
  const base = normalizeSource(source);
  const path = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${base}${path}`;
}

/**
 * 严格版本比较（支持 1.0.6 / 2026.12.05.2 等点分数字），避免 CDN 短暂缓存旧版本时误弹降级提示
 */
export function isRemoteVersionNewer(remote?: string, local?: string): boolean {
  if (!remote) return false;
  if (!local) return true;
  const rParts = remote.split('.').map((n) => parseInt(n, 10) || 0);
  const lParts = local.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(rParts.length, lParts.length);
  for (let i = 0; i < len; i++) {
    const r = rParts[i] ?? 0;
    const l = lParts[i] ?? 0;
    if (r > l) return true;
    if (r < l) return false;
  }
  return false;
}

function isManifestNewer(a: VersionManifest, b: VersionManifest): boolean {
  if (a.versionCode !== b.versionCode) return a.versionCode > b.versionCode;
  if (isRemoteVersionNewer(a.bundleVersion, b.bundleVersion)) return true;
  if (isRemoteVersionNewer(b.bundleVersion, a.bundleVersion)) return false;
  return isRemoteVersionNewer(a.dataVersion, b.dataVersion);
}

export async function checkServerUpdate(
  source: string,
  currentDataVersion: string,
  _usernameKey?: string | null
): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();
  const effectiveSource = normalizeSource(source) || DEFAULT_GITHUB_REPO;
  const useBeta = IS_BETA_CHANNEL;
  const urls = buildVersionCandidateUrls(effectiveSource, checkedAt, useBeta);
  const platform = getRuntimePlatform();

  const evaluate = (data: VersionManifest) => {
    const hasAppUpdate = platform !== 'web' && data.versionCode > CURRENT_VERSION_CODE;
    const hasBundleUpdate = Boolean(
      !hasAppUpdate &&
        isRemoteVersionNewer(data.bundleVersion, EFFECTIVE_BUNDLE_VERSION) &&
        (data.bundleUrl || (data.bundleUrls && data.bundleUrls.length > 0) || platform === 'web')
    );
    const hasDataUpdate = Boolean(
      !hasBundleUpdate && isRemoteVersionNewer(data.dataVersion, currentDataVersion)
    );
    return { hasAppUpdate, hasBundleUpdate, hasDataUpdate };
  };

  // 多节点并发竞速：谁先返回新版本立刻响应，彻底消除串行等待超时
  const raced = await new Promise<{ manifest: VersionManifest | null; lastError: string }>((resolve) => {
    let settled = false;
    let remaining = urls.length;
    let best: VersionManifest | null = null;
    let lastError = '网络异常';
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const controllers: AbortController[] = [];

    const finish = () => {
      if (settled) return;
      settled = true;
      if (graceTimer !== null) clearTimeout(graceTimer);
      controllers.forEach((c) => c.abort());
      resolve({ manifest: best, lastError });
    };

    for (const url of urls) {
      const controller = new AbortController();
      controllers.push(controller);
      const timer = setTimeout(() => controller.abort(), 4500);

      fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal })
        .then(async (res) => {
          clearTimeout(timer);
          if (!res.ok) {
            lastError = `HTTP ${res.status}`;
            return null;
          }
          const data = (await res.json()) as VersionManifest;
          if (!data || typeof data.versionCode !== 'number') {
            lastError = '清单格式异常';
            return null;
          }
          return data;
        })
        .catch((err) => {
          clearTimeout(timer);
          lastError = err instanceof Error ? err.message : '连接超时';
          return null;
        })
        .then((data) => {
          remaining -= 1;
          if (settled) return;
          if (data) {
            if (!best || isManifestNewer(data, best)) {
              best = data;
            }
            const flags = evaluate(best);
            if (flags.hasAppUpdate || flags.hasBundleUpdate || flags.hasDataUpdate) {
              finish();
              return;
            }
            if (graceTimer === null) {
              graceTimer = setTimeout(finish, 450);
            }
          }
          if (remaining <= 0) finish();
        });
    }
  });

  if (raced.manifest) {
    const flags = evaluate(raced.manifest);
    return {
      ...flags,
      manifest: raced.manifest,
      checkedAt,
    };
  }

  return {
    hasAppUpdate: false,
    hasBundleUpdate: false,
    hasDataUpdate: false,
    manifest: null,
    checkedAt,
    error: `检查失败（${raced.lastError}）`,
  };
}

export async function fetchRemoteKnowledgeBank(
  source: string,
  dataUrl: string
): Promise<KnowledgeBank> {
  const effectiveSource = normalizeSource(source) || DEFAULT_GITHUB_REPO;
  const urls = buildDataCandidateUrls(effectiveSource, dataUrl, Date.now());
  let lastErr = '下载失败';

  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      const bank = (await res.json()) as KnowledgeBank;
      if (bank && Array.isArray(bank.items) && bank.items.length > 0) {
        return bank;
      }
      lastErr = '题库校验失败';
    } catch (e) {
      lastErr = e instanceof Error ? e.message : '网络失败';
    }
  }
  throw new Error(`题库更新失败（${lastErr}）`);
}

/**
 * ~200KB 极速前端热更新：
 * - Android 原生：下载 zip -> 解压 -> 切换 WebView 根目录并秒级重载
 * - iOS PWA / Web：清除缓存并直接刷新加载最新页面
 */
export async function performWebBundleOtaUpdate(
  source: string,
  manifest: VersionManifest,
  onProgress?: (p: ApkDownloadProgress) => void
): Promise<'applied' | 'reloaded'> {
  const platform = getRuntimePlatform();
  if (platform === 'android' && Capacitor.isPluginAvailable('ApkUpdater')) {
    const urls = buildOtaBundleMirrorUrls(source, manifest);
    const deltaUrls = buildOtaDeltaMirrorUrls(source, manifest);
    if (urls.length === 0 || !manifest.bundleVersion) {
      throw new Error('缺少热更新资源包地址');
    }
    let listener: PluginListenerHandle | null = null;
    try {
      if (onProgress) {
        listener = await ApkUpdater.addListener('downloadProgress', onProgress);
      }
      await ApkUpdater.downloadAndApplyWebBundle({
        urls,
        deltaUrls: deltaUrls.length > 0 ? deltaUrls : undefined,
        baseVersionCode: manifest.deltaBaseVersionCode || 0,
        bundleVersion: manifest.bundleVersion,
      });
      return 'applied';
    } finally {
      if (listener) await listener.remove();
    }
  }

  // Web / iOS PWA：清空 Service Worker 缓存、预拉取最新 HTML 并强制刷新
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.update().catch(() => {})));
  }
  await fetch('./index.html', { cache: 'reload' }).catch(() => {});
  window.location.reload();
  return 'reloaded';
}

/**
 * Android 原生多节点加速下载 APK 并直接调起系统安装；iOS / Web 跳转对应更新链接。
 */
export async function performAppPackageUpdate(
  source: string,
  manifest: VersionManifest,
  onProgress?: (p: ApkDownloadProgress) => void
): Promise<{ status: 'installing' | 'need_permission' | 'opened_browser'; fileName?: string }> {
  const platform = getRuntimePlatform();

  if (platform === 'android' && Capacitor.isPluginAvailable('ApkUpdater')) {
    const urls = buildApkMirrorUrls(source, manifest);
    if (urls.length === 0) throw new Error('未配置下载地址');
    const fileName = `laodiudiu-v${manifest.appVersion}.apk`;
    let listener: PluginListenerHandle | null = null;
    try {
      if (onProgress) {
        listener = await ApkUpdater.addListener('downloadProgress', onProgress);
      }
      const res = await ApkUpdater.downloadAndInstall({ urls, fileName });
      return { status: res.status, fileName };
    } finally {
      if (listener) {
        await listener.remove();
      }
    }
  }

  const rawUrl = platform === 'ios' ? manifest.iosDownloadUrl : manifest.androidDownloadUrl;
  const targetUrl = resolvePackageUrl(source || DEFAULT_GITHUB_REPO, rawUrl);
  if (!targetUrl) throw new Error('未配置下载链接');

  if (platform === 'android' || platform === 'ios') {
    await Browser.open({ url: targetUrl });
  } else {
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }
  return { status: 'opened_browser' };
}

export async function retryInstallDownloadedApk(fileName: string): Promise<ApkInstallResult> {
  return ApkUpdater.installDownloaded({ fileName });
}

export function getUpdateKey(manifest: VersionManifest): string {
  return `${manifest.versionCode}@${manifest.bundleVersion || ''}@${manifest.dataVersion}`;
}
