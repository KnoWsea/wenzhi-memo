import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import type { KnowledgeBank, UpdateCheckResult, VersionManifest } from '../types';

export const CURRENT_APP_VERSION = '1.0.3';
export const CURRENT_VERSION_CODE = 103;
export const DEFAULT_GITHUB_REPO = 'KnoWsea/wenzhi-memo';

export interface ApkDownloadProgress {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface ApkInstallResult {
  status: 'installing' | 'need_permission';
  filePath?: string;
}

interface ApkUpdaterPlugin {
  downloadAndInstall(options: { url: string; fileName?: string }): Promise<ApkInstallResult>;
  installDownloaded(options: { fileName?: string }): Promise<ApkInstallResult>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: ApkDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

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

function buildVersionCandidateUrls(source: string, ts: number): string[] {
  const gh = parseGithubRepo(source);
  if (gh) {
    const ownerLower = gh.owner.toLowerCase();
    return [
      `https://${ownerLower}.github.io/${gh.repo}/version.json?t=${ts}`,
      `https://cdn.jsdelivr.net/gh/${gh.owner}/${gh.repo}@main/docs/version.json?t=${ts}`,
      `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/version.json?t=${ts}`,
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
    return [
      `https://${ownerLower}.github.io/${gh.repo}/${rel}?t=${ts}`,
      `https://cdn.jsdelivr.net/gh/${gh.owner}/${gh.repo}@main/docs/${rel}?t=${ts}`,
      `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/main/docs/${rel}?t=${ts}`,
    ];
  }
  const base = normalizeSource(source);
  const path = dataUrl.startsWith('/') ? dataUrl : `/${dataUrl || 'knowledge-bank.json'}`;
  return [`${base}${path}?t=${ts}`];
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

export async function checkServerUpdate(
  source: string,
  currentDataVersion: string
): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();
  const effectiveSource = normalizeSource(source) || DEFAULT_GITHUB_REPO;
  const urls = buildVersionCandidateUrls(effectiveSource, checkedAt);
  let lastError = '网络异常';

  for (const url of urls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
      const data = (await res.json()) as VersionManifest;
      if (!data || typeof data.versionCode !== 'number') {
        lastError = '清单格式异常';
        continue;
      }

      const hasAppUpdate = data.versionCode > CURRENT_VERSION_CODE;
      const hasDataUpdate = Boolean(data.dataVersion && data.dataVersion !== currentDataVersion);

      return {
        hasAppUpdate,
        hasDataUpdate,
        manifest: data,
        checkedAt,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : '连接超时';
    }
  }

  return {
    hasAppUpdate: false,
    hasDataUpdate: false,
    manifest: null,
    checkedAt,
    error: `检查失败（${lastError}）`,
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
 * Android 原生应用内下载 APK 并直接调起系统安装；iOS / Web 跳转对应更新链接。
 */
export async function performAppPackageUpdate(
  source: string,
  manifest: VersionManifest,
  onProgress?: (p: ApkDownloadProgress) => void
): Promise<{ status: 'installing' | 'need_permission' | 'opened_browser'; fileName?: string }> {
  const platform = getRuntimePlatform();
  const rawUrl = platform === 'ios' ? manifest.iosDownloadUrl : manifest.androidDownloadUrl;
  const targetUrl = resolvePackageUrl(source || DEFAULT_GITHUB_REPO, rawUrl);
  if (!targetUrl) {
    throw new Error('未配置下载链接');
  }

  if (platform === 'android' && Capacitor.isPluginAvailable('ApkUpdater')) {
    const fileName = `laodiudiu-v${manifest.appVersion}.apk`;
    let listener: PluginListenerHandle | null = null;
    try {
      if (onProgress) {
        listener = await ApkUpdater.addListener('downloadProgress', onProgress);
      }
      const res = await ApkUpdater.downloadAndInstall({ url: targetUrl, fileName });
      return { status: res.status, fileName };
    } finally {
      if (listener) {
        await listener.remove();
      }
    }
  }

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
  return `${manifest.versionCode}@${manifest.dataVersion}`;
}
