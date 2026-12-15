import type {
  AuthSession,
  ClozeSpan,
  CloudUserFile,
  ConfuseGroup,
  DailyStats,
  EbbinghausRecord,
  KnowledgePoint,
  StudyTask,
  StudyTaskOccurrence,
  SyncConfig,
  UserProgressPayload,
} from '../types';
import { CURRENT_APP_VERSION, getRuntimePlatform } from './updateService';

export const DEFAULT_SYNC_REPO = 'KnoWsea/wenzhi-memo-sync';
const SYNC_BRANCH = 'main';
const INVITE_PREFIX = 'LDD1:';
const PWA_BASE_URL = 'https://knowsea.github.io/wenzhi-memo/app/';
export const DOWNLOAD_BASE_URL = 'https://knowsea.github.io/wenzhi-memo/';

// ============================================================
// 纯 TypeScript 标准 SHA-256（跨 Android/iOS/Web/HTTP 100% 一致）
// ============================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(input: string): string {
  const data = new TextEncoder().encode(input);
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hashPassword(password: string, salt: string): string {
  let acc = sha256Hex(`ldd-v1:${salt}:${password}`);
  for (let i = 0; i < 1500; i++) {
    acc = sha256Hex(`${acc}:${salt}:${i}`);
  }
  return `v1:${acc}`;
}

// ============================================================
// UTF-8 Base64 与 专属同步口令 / 链接编解码
// ============================================================

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function toBase64Url(text: string): string {
  return utf8ToBase64(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToUtf8(padded + '='.repeat(padLen));
}

export function normalizeRepoName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  return cleaned || DEFAULT_SYNC_REPO;
}

export function encodeSyncCode(repo: string, token: string): string {
  const payload = JSON.stringify({ r: normalizeRepoName(repo), t: token.trim() });
  return `${INVITE_PREFIX}${toBase64Url(payload)}`;
}

export function buildSyncInviteLink(repo: string, token: string): string {
  return `${PWA_BASE_URL}#sync=${encodeSyncCode(repo, token)}`;
}

export function buildDownloadLinkWithSync(repo?: string, token?: string): string {
  if (token && token.trim()) {
    return `${DOWNLOAD_BASE_URL}#sync=${encodeSyncCode(repo || DEFAULT_SYNC_REPO, token)}`;
  }
  return DOWNLOAD_BASE_URL;
}

/**
 * 兼容 4 种输入：
 * 1) 完整下载/专属链接：https://knowsea.github.io/wenzhi-memo/#sync=LDD1:...
 * 2) 紧凑同步口令：LDD1:...
 * 3) 原始 GitHub Token：github_pat_... / ghp_...（自动绑定默认私有库 KnoWsea/wenzhi-memo-sync）
 * 4) owner/repo|token
 */
export function parseSyncInput(raw: string, fallbackRepo = DEFAULT_SYNC_REPO): SyncConfig | null {
  let text = raw.trim();
  if (!text) return null;

  // 若用户粘贴了一整段带文字的分享消息，优先提取里面的 #sync= / #setup= / LDD1: / github_pat_
  const hashMatch = text.match(/[?#&](?:sync|setup)=([A-Za-z0-9:%._-]+)/);
  if (hashMatch) {
    try {
      text = decodeURIComponent(hashMatch[1]);
    } catch {
      text = hashMatch[1];
    }
  } else {
    const lddMatch = text.match(/LDD1:[A-Za-z0-9_-]+/);
    if (lddMatch) {
      text = lddMatch[0];
    } else {
      const patMatch = text.match(/(?:github_pat_[A-Za-z0-9_]+|gh[pous]_[A-Za-z0-9_]+)/);
      if (patMatch && !text.includes('|')) {
        text = patMatch[0];
      }
    }
  }

  if (text.startsWith(INVITE_PREFIX)) {
    try {
      const parsed = JSON.parse(fromBase64Url(text.slice(INVITE_PREFIX.length))) as {
        r?: string;
        t?: string;
      };
      if (parsed?.t && parsed.t.trim().length >= 10) {
        return {
          repo: normalizeRepoName(parsed.r || fallbackRepo),
          token: parsed.t.trim(),
          updatedAt: Date.now(),
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  if (text.includes('|')) {
    const [r, t] = text.split('|', 2);
    if (t && t.trim().length >= 10) {
      return {
        repo: normalizeRepoName(r || fallbackRepo),
        token: t.trim(),
        updatedAt: Date.now(),
      };
    }
    return null;
  }

  if (text.length >= 16 && !/\s/.test(text)) {
    return {
      repo: normalizeRepoName(fallbackRepo),
      token: text,
      updatedAt: Date.now(),
    };
  }

  return null;
}

/**
 * 页面打开时检查 URL #sync=... / #setup=...，自动导入后按端安全清理地址栏
 * （iOS Safari 浏览器态保留地址栏参数，确保「添加到主屏幕」时桌面图标自带家庭配置）
 */
export function extractSyncConfigFromLocation(): SyncConfig | null {
  if (typeof window === 'undefined') return null;
  const combined = `${window.location.hash || ''}&${window.location.search || ''}`;
  if (!/(?:sync|setup)=/.test(combined)) return null;
  const parsed = parseSyncInput(`#${combined.replace(/^[?#&]+/, '')}`);
  if (parsed) {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isIOS =
      /iPhone|iPad|iPod/i.test(ua) ||
      (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone =
      Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
      Boolean(typeof navigator !== 'undefined' && (navigator as { standalone?: boolean }).standalone);
    if (!(isIOS && !isStandalone)) {
      try {
        const cleanUrl = `${window.location.pathname}`;
        window.history.replaceState(null, '', cleanUrl);
      } catch {
        // ignore
      }
    }
  }
  return parsed;
}

// ============================================================
// 用户名规范与设备标签
// ============================================================

export function validateUsername(raw: string): { ok: true; username: string; usernameKey: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 20) {
    return { ok: false, error: '用户名长度需为 2~20 个字符' };
  }
  if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]+$/.test(trimmed)) {
    return { ok: false, error: '用户名仅支持中文、字母、数字、下划线或短横线' };
  }
  return {
    ok: true,
    username: trimmed,
    usernameKey: trimmed.toLowerCase(),
  };
}

export function getDeviceLabel(): string {
  const platform = getRuntimePlatform();
  if (platform === 'android') return `Android App v${CURRENT_APP_VERSION}`;
  if (platform === 'ios') return `iOS App v${CURRENT_APP_VERSION}`;
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/iPad|Macintosh/i.test(ua) && 'ontouchend' in document) return `iPad PWA v${CURRENT_APP_VERSION}`;
    if (/iPhone/i.test(ua)) return `iPhone PWA v${CURRENT_APP_VERSION}`;
    if (/Android/i.test(ua)) return `Android Web v${CURRENT_APP_VERSION}`;
  }
  return `Web v${CURRENT_APP_VERSION}`;
}

// ============================================================
// GitHub Contents API 通信层（仅使用 CORS 允许头 + 防缓存时间戳）
// ============================================================

function splitOwnerRepo(repo: string): { owner: string; name: string } {
  const cleaned = normalizeRepoName(repo);
  const m = cleaned.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) {
    throw new Error('同步仓库格式无效，应为 用户名/仓库名');
  }
  return { owner: m[1], name: m[2] };
}

async function githubFetch(
  url: string,
  token: string,
  init: RequestInit = {},
  timeoutMs = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token.trim()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (init.body) {
      headers['Content-Type'] = 'application/json';
    }
    return await fetch(url, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('连接 GitHub 超时，请检查网络后重试');
    }
    throw new Error('网络暂不可达，请检查网络连接');
  } finally {
    window.clearTimeout(timer);
  }
}

export async function verifySyncConfig(config: SyncConfig): Promise<{ repoFullName: string; isPrivate: boolean }> {
  const { owner, name } = splitOwnerRepo(config.repo);
  const res = await githubFetch(`https://api.github.com/repos/${owner}/${name}`, config.token);
  if (res.status === 401) {
    throw new Error('同步口令无效或已过期，请检查后重新粘贴');
  }
  if (res.status === 403) {
    throw new Error('同步口令缺少该仓库的读写权限');
  }
  if (res.status === 404) {
    throw new Error(`找不到仓库 ${owner}/${name}，或口令未授权访问该私有仓库`);
  }
  if (!res.ok) {
    throw new Error(`验证同步仓库失败（HTTP ${res.status}）`);
  }
  const data = (await res.json()) as { full_name?: string; private?: boolean };
  return {
    repoFullName: data.full_name || `${owner}/${name}`,
    isPrivate: Boolean(data.private),
  };
}

interface RemoteUserLookup {
  exists: boolean;
  file?: CloudUserFile;
  sha?: string;
}

async function fetchCloudUser(config: SyncConfig, usernameKey: string): Promise<RemoteUserLookup> {
  const { owner, name } = splitOwnerRepo(config.repo);
  const encodedFile = encodeURIComponent(`${usernameKey}.json`);
  const url = `https://api.github.com/repos/${owner}/${name}/contents/users/${encodedFile}?ref=${SYNC_BRANCH}&t=${Date.now()}`;
  const res = await githubFetch(url, config.token);

  if (res.status === 404) {
    return { exists: false };
  }
  if (res.status === 401) {
    throw new Error('同步口令无效或已失效，请在“关于”重新配置');
  }
  if (res.status === 403) {
    throw new Error('同步口令权限不足或请求受限，请稍后再试');
  }
  if (!res.ok) {
    throw new Error(`读取云端进度失败（HTTP ${res.status}）`);
  }

  const body = (await res.json()) as { content?: string; sha?: string; download_url?: string };
  let jsonText = '';
  if (body.content) {
    jsonText = base64ToUtf8(body.content);
  } else if (body.download_url) {
    const rawRes = await githubFetch(body.download_url, config.token);
    if (!rawRes.ok) throw new Error('读取云端用户文件失败');
    jsonText = await rawRes.text();
  } else {
    throw new Error('云端用户数据为空');
  }

  const parsed = JSON.parse(jsonText) as CloudUserFile;
  if (!parsed || parsed.schemaVersion !== 1 || !parsed.progress) {
    throw new Error('云端用户数据格式异常');
  }
  return { exists: true, file: parsed, sha: body.sha };
}

async function putCloudUser(
  config: SyncConfig,
  file: CloudUserFile,
  sha: string | undefined,
  message: string
): Promise<{ ok: true; sha: string } | { ok: false; conflict: boolean; error: string }> {
  const { owner, name } = splitOwnerRepo(config.repo);
  const encodedFile = encodeURIComponent(`${file.usernameKey}.json`);
  const url = `https://api.github.com/repos/${owner}/${name}/contents/users/${encodedFile}`;

  const payload: Record<string, unknown> = {
    message,
    content: utf8ToBase64(JSON.stringify(file, null, 2)),
    branch: SYNC_BRANCH,
  };
  if (sha) {
    payload.sha = sha;
  }

  const res = await githubFetch(url, config.token, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

  if (res.status === 409 || res.status === 422) {
    return { ok: false, conflict: true, error: '云端版本已更新，正在重新合并...' };
  }
  if (res.status === 401) {
    return { ok: false, conflict: false, error: '同步口令无效或已过期' };
  }
  if (res.status === 403) {
    return { ok: false, conflict: false, error: '同步口令缺少 Contents 写入权限' };
  }
  if (!res.ok) {
    return { ok: false, conflict: false, error: `上传进度失败（HTTP ${res.status}）` };
  }

  const data = (await res.json()) as { content?: { sha?: string } };
  return { ok: true, sha: data.content?.sha || sha || '' };
}

// ============================================================
// 多设备智能增量合并（防覆盖、防删除复活）
// ============================================================

export function hasMeaningfulProgress(p: UserProgressPayload): boolean {
  return (
    Object.keys(p.ebbinghaus).length > 0 ||
    p.practicedIds.length > 0 ||
    Object.keys(p.dailyStats).length > 0 ||
    Object.keys(p.studyTasks || {}).length > 0 ||
    Object.keys(p.customPoints || {}).length > 0 ||
    Object.keys(p.customBlanks || {}).length > 0 ||
    Object.keys(p.customQaAnswers || {}).length > 0
  );
}

function stableProgressSignature(p: UserProgressPayload): string {
  const sortedEb = Object.keys(p.ebbinghaus)
    .sort()
    .map((k) => {
      const r = p.ebbinghaus[k];
      return [k, r.stage, r.wrongCount, r.correctStreak, r.lastWrongAt, r.lastReviewedAt, r.nextReviewAt, r.mastered ? 1 : 0, r.missedWords.join(',')];
    });
  const sortedStats = Object.keys(p.dailyStats)
    .sort()
    .map((k) => {
      const s = p.dailyStats[k];
      return [k, s.practicedCount, s.correctCount, s.reviewedCount];
    });
  const sortedDel = Object.keys(p.deletedWrongAt || {})
    .sort()
    .map((k) => [k, p.deletedWrongAt[k]]);
  const sortedLastCorrect = Object.keys(p.lastCorrectAt || {})
    .sort()
    .map((k) => [k, p.lastCorrectAt?.[k] || 0]);
  const sortedSnooze = Object.keys(p.snoozedUntil || {})
    .sort()
    .map((k) => [k, p.snoozedUntil?.[k] || 0, p.snoozedUpdatedAt?.[k] || 0]);
  const sortedNotes = Object.keys(p.notes || {})
    .sort()
    .map((k) => [k, p.notes?.[k] || '', p.notesUpdatedAt?.[k] || 0]);
  const sortedConfuse = Object.keys(p.confuseGroups || {})
    .sort()
    .map((k) => {
      const g = p.confuseGroups![k];
      return [k, g.name, g.tip || '', g.pointIds.join(','), g.updatedAt];
    });
  const sortedDelConfuse = Object.keys(p.deletedConfuseGroupAt || {})
    .sort()
    .map((k) => [k, p.deletedConfuseGroupAt?.[k] || 0]);
  const sortedStudyTasks = Object.keys(p.studyTasks || {})
    .sort()
    .map((k) => {
      const t = p.studyTasks![k];
      const sortedLogs = Object.keys(t.logs || {})
        .sort()
        .map((dk) => {
          const o = t.logs[dk];
          return [
            dk,
            o.status,
            o.elapsedSec || 0,
            o.timerStartedAt || 0,
            o.timerMode || 'stopwatch',
            o.pomodoroSec || 0,
            o.completedAt || 0,
            o.summary || '',
            o.skipped ? 1 : 0,
            o.updatedAt || 0,
          ];
        });
      return [
        k,
        t.title,
        t.date,
        t.startTime || '',
        t.endTime || '',
        t.repeat,
        t.repeatUntil || '',
        t.category,
        t.plannedMinutes,
        t.note || '',
        t.updatedAt,
        sortedLogs,
      ];
    });
  const sortedDelStudyTasks = Object.keys(p.deletedStudyTaskAt || {})
    .sort()
    .map((k) => [k, p.deletedStudyTaskAt?.[k] || 0]);
  const sortedCustomBlanks = Object.keys(p.customBlanks || {})
    .sort()
    .map((k) => [
      k,
      (p.customBlanks?.[k] || []).map((b) => [b.start, b.end, b.text, (b.distractors || []).join('|')]),
      p.customBlanksUpdatedAt?.[k] || 0,
    ]);
  const sortedCustomBlanksTs = Object.keys(p.customBlanksUpdatedAt || {})
    .sort()
    .map((k) => [k, p.customBlanksUpdatedAt?.[k] || 0]);
  const sortedCustomQaAnswers = Object.keys(p.customQaAnswers || {})
    .sort()
    .map((k) => [k, p.customQaAnswers?.[k] || [], p.customQaAnswersUpdatedAt?.[k] || 0]);
  const sortedCustomQaAnswersTs = Object.keys(p.customQaAnswersUpdatedAt || {})
    .sort()
    .map((k) => [k, p.customQaAnswersUpdatedAt?.[k] || 0]);
  const sortedCustomPoints = Object.keys(p.customPoints || {})
    .sort()
    .map((k) => {
      const pt = p.customPoints![k];
      return [
        k,
        pt.chapter,
        pt.section,
        pt.topic,
        pt.title,
        pt.content,
        pt.kind || 'cloze',
        (pt.blanks || []).map((b) => [b.start, b.end, b.text]),
        (pt.options || []).map((o) => [o.key, o.text]),
        (pt.correctAnswers || []).join(','),
        (pt.answerPoints || []).join('\n'),
        pt.examTip || '',
        pt.updatedAt || pt.createdAt || 0,
      ];
    });
  const sortedDelCustomPoints = Object.keys(p.deletedCustomPointAt || {})
    .sort()
    .map((k) => [k, p.deletedCustomPointAt?.[k] || 0]);
  return JSON.stringify({
    eb: sortedEb,
    pr: [...p.practicedIds].sort(),
    st: sortedStats,
    del: sortedDel,
    lc: sortedLastCorrect,
    sn: sortedSnooze,
    nt: sortedNotes,
    cg: sortedConfuse,
    dcg: sortedDelConfuse,
    tk: sortedStudyTasks,
    dtk: sortedDelStudyTasks,
    cb: sortedCustomBlanks,
    cbt: sortedCustomBlanksTs,
    cqa: sortedCustomQaAnswers,
    cqat: sortedCustomQaAnswersTs,
    cp: sortedCustomPoints,
    dcp: sortedDelCustomPoints,
    rst: p.resetAt || 0,
    pref: p.preferences,
  });
}

export function mergeUserProgress(
  local: UserProgressPayload,
  remote: UserProgressPayload
): {
  merged: UserProgressPayload;
  changedFromLocal: boolean;
  changedFromRemote: boolean;
} {
  const localReset = local.resetAt || 0;
  const remoteReset = remote.resetAt || 0;

  let merged: UserProgressPayload;

  // 若某台设备执行了全量清空，且清空时间晚于另一端所有修改，则尊重最新清空
  if (remoteReset > localReset && remoteReset > local.updatedAt) {
    merged = { ...remote };
  } else if (localReset > remoteReset && localReset > remote.updatedAt) {
    merged = { ...local };
  } else {
    // 1. 合并删除墓碑
    const deletedWrongAt: Record<string, number> = { ...(remote.deletedWrongAt || {}) };
    for (const [id, ts] of Object.entries(local.deletedWrongAt || {})) {
      deletedWrongAt[id] = Math.max(deletedWrongAt[id] || 0, ts);
    }

    // 2. 合并艾宾浩斯错题记录（按最新复习/做错时间取胜，剔除已被更晚删除的条目）
    const ebbinghaus: Record<string, EbbinghausRecord> = {};
    const allPointIds = new Set([
      ...Object.keys(local.ebbinghaus || {}),
      ...Object.keys(remote.ebbinghaus || {}),
    ]);
    for (const id of allPointIds) {
      const a = local.ebbinghaus?.[id];
      const b = remote.ebbinghaus?.[id];
      let chosen: EbbinghausRecord;
      if (a && !b) {
        chosen = a;
      } else if (!a && b) {
        chosen = b;
      } else if (a && b) {
        const aTime = Math.max(a.lastReviewedAt || 0, a.lastWrongAt || 0);
        const bTime = Math.max(b.lastReviewedAt || 0, b.lastWrongAt || 0);
        if (aTime > bTime) {
          chosen = a;
        } else if (bTime > aTime) {
          chosen = b;
        } else if (a.stage !== b.stage) {
          chosen = a.stage > b.stage ? a : b;
        } else {
          chosen = a.wrongCount >= b.wrongCount ? a : b;
        }
      } else {
        continue;
      }

      const recTime = Math.max(chosen.lastReviewedAt || 0, chosen.lastWrongAt || 0);
      const delTime = deletedWrongAt[id] || 0;
      if (delTime > recTime) {
        continue;
      }
      ebbinghaus[id] = chosen;
    }

    // 3. 合并已背题库集合（取并集）
    const practicedIds = Array.from(
      new Set([...(remote.practicedIds || []), ...(local.practicedIds || [])])
    );

    // 4. 合并每日统计（同日期取较大值，避免覆盖）
    const dailyStats: Record<string, DailyStats> = {};
    const allDates = new Set([
      ...Object.keys(local.dailyStats || {}),
      ...Object.keys(remote.dailyStats || {}),
    ]);
    for (const date of allDates) {
      const a = local.dailyStats?.[date];
      const b = remote.dailyStats?.[date];
      if (a && !b) {
        dailyStats[date] = a;
      } else if (!a && b) {
        dailyStats[date] = b;
      } else if (a && b) {
        const practicedCount = Math.max(a.practicedCount, b.practicedCount);
        const correctCount = Math.min(practicedCount, Math.max(a.correctCount, b.correctCount));
        const reviewedCount = Math.max(a.reviewedCount, b.reviewedCount);
        dailyStats[date] = { date, practicedCount, correctCount, reviewedCount };
      }
    }

    // 5. 合并最近答对时间（取较新时间戳，保障多端 24 小时冷却同步）
    const lastCorrectAt: Record<string, number> = { ...(remote.lastCorrectAt || {}) };
    for (const [id, ts] of Object.entries(local.lastCorrectAt || {})) {
      lastCorrectAt[id] = Math.max(lastCorrectAt[id] || 0, ts);
    }

    // 6. 合并「已记熟」静默截止时间（按最新操作时间 snoozedUpdatedAt 胜出，支持跨设备恢复出题）
    const snoozedUntil: Record<string, number> = {};
    const snoozedUpdatedAt: Record<string, number> = {};
    const allSnoozeIds = new Set([
      ...Object.keys(local.snoozedUntil || {}),
      ...Object.keys(remote.snoozedUntil || {}),
      ...Object.keys(local.snoozedUpdatedAt || {}),
      ...Object.keys(remote.snoozedUpdatedAt || {}),
    ]);
    for (const id of allSnoozeIds) {
      const lUp = local.snoozedUpdatedAt?.[id] || 0;
      const rUp = remote.snoozedUpdatedAt?.[id] || 0;
      const lVal = local.snoozedUntil?.[id] || 0;
      const rVal = remote.snoozedUntil?.[id] || 0;
      if (lUp > rUp) {
        snoozedUpdatedAt[id] = lUp;
        if (lVal > 0) snoozedUntil[id] = lVal;
      } else if (rUp > lUp) {
        snoozedUpdatedAt[id] = rUp;
        if (rVal > 0) snoozedUntil[id] = rVal;
      } else {
        const bestVal = Math.max(lVal, rVal);
        if (bestVal > 0) snoozedUntil[id] = bestVal;
        if (lUp > 0) snoozedUpdatedAt[id] = lUp;
      }
    }

    // 7. 合并每道题的个人备注（按最新修改时间 notesUpdatedAt 胜出，支持跨设备编辑与清空）
    const notes: Record<string, string> = {};
    const notesUpdatedAt: Record<string, number> = {};
    const allNoteIds = new Set([
      ...Object.keys(local.notes || {}),
      ...Object.keys(remote.notes || {}),
      ...Object.keys(local.notesUpdatedAt || {}),
      ...Object.keys(remote.notesUpdatedAt || {}),
    ]);
    for (const id of allNoteIds) {
      const lUp = local.notesUpdatedAt?.[id] || 0;
      const rUp = remote.notesUpdatedAt?.[id] || 0;
      const lVal = (local.notes?.[id] || '').trim();
      const rVal = (remote.notes?.[id] || '').trim();
      if (lUp > rUp) {
        notesUpdatedAt[id] = lUp;
        if (lVal) notes[id] = lVal;
      } else if (rUp > lUp) {
        notesUpdatedAt[id] = rUp;
        if (rVal) notes[id] = rVal;
      } else {
        const chosen = lVal || rVal;
        if (chosen) notes[id] = chosen;
        if (lUp > 0) notesUpdatedAt[id] = lUp;
      }
    }

    // 8. 合并易混对比组（按最新 updatedAt 胜出，剔除已被更晚删除的组）
    const deletedConfuseGroupAt: Record<string, number> = { ...(remote.deletedConfuseGroupAt || {}) };
    for (const [id, ts] of Object.entries(local.deletedConfuseGroupAt || {})) {
      deletedConfuseGroupAt[id] = Math.max(deletedConfuseGroupAt[id] || 0, ts);
    }
    const confuseGroups: Record<string, ConfuseGroup> = {};
    const allGroupIds = new Set([
      ...Object.keys(local.confuseGroups || {}),
      ...Object.keys(remote.confuseGroups || {}),
    ]);
    for (const id of allGroupIds) {
      const a = local.confuseGroups?.[id];
      const b = remote.confuseGroups?.[id];
      let chosen: ConfuseGroup | undefined;
      if (a && !b) chosen = a;
      else if (!a && b) chosen = b;
      else if (a && b) chosen = (a.updatedAt || 0) >= (b.updatedAt || 0) ? a : b;
      if (!chosen) continue;
      const delTs = deletedConfuseGroupAt[id] || 0;
      if (delTs > (chosen.updatedAt || 0)) continue;
      confuseGroups[id] = chosen;
    }

    // 8.5 合并学习计划任务（元信息与每日执行记录均按 updatedAt 胜出，带删除墓碑防复活）
    const deletedStudyTaskAt: Record<string, number> = { ...(remote.deletedStudyTaskAt || {}) };
    for (const [id, ts] of Object.entries(local.deletedStudyTaskAt || {})) {
      deletedStudyTaskAt[id] = Math.max(deletedStudyTaskAt[id] || 0, ts);
    }
    const studyTasks: Record<string, StudyTask> = {};
    const allTaskIds = new Set([
      ...Object.keys(local.studyTasks || {}),
      ...Object.keys(remote.studyTasks || {}),
    ]);
    for (const id of allTaskIds) {
      const a = local.studyTasks?.[id];
      const b = remote.studyTasks?.[id];
      let base: StudyTask | undefined;
      if (a && !b) {
        base = { ...a, logs: { ...(a.logs || {}) } };
      } else if (!a && b) {
        base = { ...b, logs: { ...(b.logs || {}) } };
      } else if (a && b) {
        const metaWinner = (a.updatedAt || 0) >= (b.updatedAt || 0) ? a : b;
        const mergedLogs: Record<string, StudyTaskOccurrence> = {};
        const logDates = new Set([
          ...Object.keys(a.logs || {}),
          ...Object.keys(b.logs || {}),
        ]);
        for (const dk of logDates) {
          const la = a.logs?.[dk];
          const lb = b.logs?.[dk];
          if (la && !lb) mergedLogs[dk] = la;
          else if (!la && lb) mergedLogs[dk] = lb;
          else if (la && lb) {
            mergedLogs[dk] = (la.updatedAt || 0) >= (lb.updatedAt || 0) ? la : lb;
          }
        }
        base = {
          ...metaWinner,
          logs: mergedLogs,
          updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0),
        };
      }
      if (!base) continue;
      const latestLogTs = Object.values(base.logs || {}).reduce(
        (mx, o) => Math.max(mx, o.updatedAt || 0),
        0
      );
      const taskLatestTs = Math.max(base.updatedAt || 0, latestLogTs);
      const delTs = deletedStudyTaskAt[id] || 0;
      if (delTs > taskLatestTs) continue;
      studyTasks[id] = base;
    }

    // 8.6 合并用户手动调整的单题挖空（按最新操作时间 customBlanksUpdatedAt 胜出，支持跨设备恢复默认）
    const customBlanks: Record<string, ClozeSpan[]> = {};
    const customBlanksUpdatedAt: Record<string, number> = {};
    const allCbIds = new Set([
      ...Object.keys(local.customBlanks || {}),
      ...Object.keys(remote.customBlanks || {}),
      ...Object.keys(local.customBlanksUpdatedAt || {}),
      ...Object.keys(remote.customBlanksUpdatedAt || {}),
    ]);
    for (const id of allCbIds) {
      const lUp = local.customBlanksUpdatedAt?.[id] || 0;
      const rUp = remote.customBlanksUpdatedAt?.[id] || 0;
      const lVal = local.customBlanks?.[id];
      const rVal = remote.customBlanks?.[id];
      if (lUp > rUp) {
        customBlanksUpdatedAt[id] = lUp;
        if (lVal && lVal.length > 0) customBlanks[id] = lVal;
      } else if (rUp > lUp) {
        customBlanksUpdatedAt[id] = rUp;
        if (rVal && rVal.length > 0) customBlanks[id] = rVal;
      } else {
        const chosen = (lVal && lVal.length > 0 ? lVal : rVal) || undefined;
        if (chosen && chosen.length > 0) customBlanks[id] = chosen;
        if (lUp > 0) customBlanksUpdatedAt[id] = lUp;
      }
    }

    // 8.6.5 合并用户手动编辑的问答题参考答案（按最新操作时间 customQaAnswersUpdatedAt 胜出，支持跨设备恢复默认）
    const customQaAnswers: Record<string, string[]> = {};
    const customQaAnswersUpdatedAt: Record<string, number> = {};
    const allCqaIds = new Set([
      ...Object.keys(local.customQaAnswers || {}),
      ...Object.keys(remote.customQaAnswers || {}),
      ...Object.keys(local.customQaAnswersUpdatedAt || {}),
      ...Object.keys(remote.customQaAnswersUpdatedAt || {}),
    ]);
    for (const id of allCqaIds) {
      const lUp = local.customQaAnswersUpdatedAt?.[id] || 0;
      const rUp = remote.customQaAnswersUpdatedAt?.[id] || 0;
      const lVal = local.customQaAnswers?.[id];
      const rVal = remote.customQaAnswers?.[id];
      if (lUp > rUp) {
        customQaAnswersUpdatedAt[id] = lUp;
        if (lVal && lVal.length > 0) customQaAnswers[id] = lVal;
      } else if (rUp > lUp) {
        customQaAnswersUpdatedAt[id] = rUp;
        if (rVal && rVal.length > 0) customQaAnswers[id] = rVal;
      } else {
        const chosen = (lVal && lVal.length > 0 ? lVal : rVal) || undefined;
        if (chosen && chosen.length > 0) customQaAnswers[id] = chosen;
        if (lUp > 0) customQaAnswersUpdatedAt[id] = lUp;
      }
    }

    // 8.7 合并用户手动新建的自建卡片（按 updatedAt 胜出，带删除墓碑防复活）
    const deletedCustomPointAt: Record<string, number> = { ...(remote.deletedCustomPointAt || {}) };
    for (const [id, ts] of Object.entries(local.deletedCustomPointAt || {})) {
      deletedCustomPointAt[id] = Math.max(deletedCustomPointAt[id] || 0, ts);
    }
    const customPoints: Record<string, KnowledgePoint> = {};
    const allCpIds = new Set([
      ...Object.keys(local.customPoints || {}),
      ...Object.keys(remote.customPoints || {}),
    ]);
    for (const id of allCpIds) {
      const a = local.customPoints?.[id];
      const b = remote.customPoints?.[id];
      let chosen: KnowledgePoint | undefined;
      if (a && !b) chosen = a;
      else if (!a && b) chosen = b;
      else if (a && b) {
        const aTs = a.updatedAt || a.createdAt || 0;
        const bTs = b.updatedAt || b.createdAt || 0;
        chosen = aTs >= bTs ? a : b;
      }
      if (!chosen) continue;
      const ts = chosen.updatedAt || chosen.createdAt || 0;
      const delTs = deletedCustomPointAt[id] || 0;
      if (delTs > ts) continue;
      customPoints[id] = { ...chosen, isCustom: true };
    }

    // 9. 合并上次挖空签名与偏好（以更新时间较新者优先）
    const localNewer = (local.updatedAt || 0) >= (remote.updatedAt || 0);
    const lastMasks = localNewer
      ? { ...(remote.lastMasks || {}), ...(local.lastMasks || {}) }
      : { ...(local.lastMasks || {}), ...(remote.lastMasks || {}) };
    const preferences = localNewer
      ? { ...(remote.preferences || {}), ...(local.preferences || {}) }
      : { ...(local.preferences || {}), ...(remote.preferences || {}) };

    merged = {
      ebbinghaus,
      practicedIds,
      dailyStats,
      lastMasks,
      preferences,
      deletedWrongAt,
      lastCorrectAt,
      snoozedUntil,
      snoozedUpdatedAt,
      notes,
      notesUpdatedAt,
      confuseGroups,
      deletedConfuseGroupAt,
      studyTasks,
      deletedStudyTaskAt,
      customBlanks,
      customBlanksUpdatedAt,
      customQaAnswers,
      customQaAnswersUpdatedAt,
      customPoints,
      deletedCustomPointAt,
      resetAt: Math.max(localReset, remoteReset),
      updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0),
    };
  }

  const localSig = stableProgressSignature(local);
  const remoteSig = stableProgressSignature(remote);
  const mergedSig = stableProgressSignature(merged);

  return {
    merged,
    changedFromLocal: mergedSig !== localSig,
    changedFromRemote: mergedSig !== remoteSig,
  };
}

// ============================================================
// 注册 / 登录 / 双向同步 主入口
// ============================================================

export async function registerCloudAccount(
  config: SyncConfig,
  rawUsername: string,
  password: string,
  initialProgress: UserProgressPayload
): Promise<{ session: AuthSession; file: CloudUserFile }> {
  const checked = validateUsername(rawUsername);
  if (!checked.ok) throw new Error(checked.error);
  if (password.length < 4) throw new Error('密码至少需要 4 位字符');

  const existing = await fetchCloudUser(config, checked.usernameKey);
  if (existing.exists) {
    throw new Error('该用户名已被注册，请直接登录或换一个用户名');
  }

  const now = Date.now();
  const salt = generateSalt();
  const pwdHash = hashPassword(password, salt);

  const file: CloudUserFile = {
    schemaVersion: 1,
    username: checked.username,
    usernameKey: checked.usernameKey,
    passwordSalt: salt,
    passwordHash: pwdHash,
    createdAt: now,
    updatedAt: now,
    lastDevice: getDeviceLabel(),
    progress: {
      ...initialProgress,
      updatedAt: initialProgress.updatedAt || now,
    },
  };

  const put = await putCloudUser(
    config,
    file,
    undefined,
    `feat(user): register ${checked.username}`
  );
  if (!put.ok) {
    if (put.conflict) {
      throw new Error('该用户名刚刚已被注册，请换一个用户名或直接登录');
    }
    throw new Error(put.error);
  }

  return {
    session: {
      username: file.username,
      usernameKey: file.usernameKey,
      passwordSalt: salt,
      passwordHash: pwdHash,
      loggedInAt: now,
      lastSyncedAt: now,
      remoteSha: put.sha,
    },
    file,
  };
}

export async function loginCloudAccount(
  config: SyncConfig,
  rawUsername: string,
  password: string
): Promise<{ session: AuthSession; file: CloudUserFile }> {
  const checked = validateUsername(rawUsername);
  if (!checked.ok) throw new Error(checked.error);
  if (!password) throw new Error('请输入密码');

  const lookup = await fetchCloudUser(config, checked.usernameKey);
  if (!lookup.exists || !lookup.file) {
    throw new Error('账号不存在，请先切换到“注册账号”');
  }

  const candidateHash = hashPassword(password, lookup.file.passwordSalt);
  if (candidateHash !== lookup.file.passwordHash) {
    throw new Error('密码不正确，请重新输入');
  }

  const now = Date.now();
  return {
    session: {
      username: lookup.file.username,
      usernameKey: lookup.file.usernameKey,
      passwordSalt: lookup.file.passwordSalt,
      passwordHash: lookup.file.passwordHash,
      loggedInAt: now,
      lastSyncedAt: now,
      remoteSha: lookup.sha || null,
    },
    file: lookup.file,
  };
}

export interface CloudSyncOutcome {
  status: 'ok' | 'auth_invalid';
  mergedProgress: UserProgressPayload;
  remoteSha: string | null;
  syncedAt: number;
  pulled: boolean;
  pushed: boolean;
}

/**
 * 双向同步：
 * 1) 先拉取 GitHub 私有仓库最新进度
 * 2) 智能合并本地与云端进度
 * 3) 若合并结果比云端更新（或远端不存在），写回 GitHub；遇 409 SHA 冲突自动重试合并
 */
export async function syncUserProgressWithCloud(
  config: SyncConfig,
  session: AuthSession,
  localProgress: UserProgressPayload
): Promise<CloudSyncOutcome> {
  let currentLocal = localProgress;

  for (let attempt = 0; attempt < 3; attempt++) {
    const lookup = await fetchCloudUser(config, session.usernameKey);
    const now = Date.now();

    if (!lookup.exists || !lookup.file) {
      // 远端文件不存在（例如被清理后重推），用本机记住的凭证重建
      const recreated: CloudUserFile = {
        schemaVersion: 1,
        username: session.username,
        usernameKey: session.usernameKey,
        passwordSalt: session.passwordSalt,
        passwordHash: session.passwordHash,
        createdAt: session.loggedInAt || now,
        updatedAt: now,
        lastDevice: getDeviceLabel(),
        progress: { ...currentLocal, updatedAt: Math.max(currentLocal.updatedAt || 0, now) },
      };
      const put = await putCloudUser(
        config,
        recreated,
        undefined,
        `sync(${session.username}): restore progress`
      );
      if (put.ok) {
        return {
          status: 'ok',
          mergedProgress: recreated.progress,
          remoteSha: put.sha,
          syncedAt: now,
          pulled: false,
          pushed: true,
        };
      }
      if (put.conflict && attempt < 2) continue;
      throw new Error(put.error);
    }

    // 校验密码哈希一致性（防止其它设备修改密码后覆盖）
    if (lookup.file.passwordHash !== session.passwordHash) {
      return {
        status: 'auth_invalid',
        mergedProgress: currentLocal,
        remoteSha: lookup.sha || null,
        syncedAt: now,
        pulled: false,
        pushed: false,
      };
    }

    const { merged, changedFromLocal, changedFromRemote } = mergeUserProgress(
      currentLocal,
      lookup.file.progress
    );

    if (!changedFromRemote) {
      // 云端已经包含全部最新数据，无需无意义的 Git commit
      return {
        status: 'ok',
        mergedProgress: merged,
        remoteSha: lookup.sha || session.remoteSha,
        syncedAt: now,
        pulled: changedFromLocal,
        pushed: false,
      };
    }

    const updatedFile: CloudUserFile = {
      ...lookup.file,
      updatedAt: now,
      lastDevice: getDeviceLabel(),
      progress: {
        ...merged,
        updatedAt: Math.max(merged.updatedAt || 0, now),
      },
    };

    const put = await putCloudUser(
      config,
      updatedFile,
      lookup.sha,
      `sync(${session.username}): ${Object.keys(merged.ebbinghaus).length} wrong / ${merged.practicedIds.length} practiced`
    );

    if (put.ok) {
      return {
        status: 'ok',
        mergedProgress: updatedFile.progress,
        remoteSha: put.sha,
        syncedAt: now,
        pulled: changedFromLocal,
        pushed: true,
      };
    }

    if (put.conflict && attempt < 2) {
      currentLocal = merged;
      continue;
    }
    throw new Error(put.error);
  }

  throw new Error('同步冲突重试次数过多，请稍后重试');
}
