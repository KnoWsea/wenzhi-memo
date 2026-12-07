import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  User,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { DEFAULT_SYNC_REPO, parseSyncInput } from '../engine/syncService';
import { readClipboardTextSafe } from '../engine/updateService';
import { Mascot } from '../components/Mascot';

export const AuthGatePage: React.FC = () => {
  const { syncConfig, saveSyncConfig, loginAccount, registerAccount, showToast } = useAppStore();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [syncInput, setSyncInput] = useState('');
  const [editingSyncKey, setEditingSyncKey] = useState(!syncConfig);
  const [autoFilledNotice, setAutoFilledNotice] = useState(false);

  const tryApplyClipboardSync = useCallback(
    async (silent = true) => {
      try {
        const txt = await readClipboardTextSafe();
        if (!txt) {
          if (!silent) showToast('请长按下方输入框手动粘贴邀请链接');
          return;
        }
        const parsed = parseSyncInput(txt);
        if (!parsed) {
          if (!silent) showToast('剪贴板里暂未识别到邀请链接');
          return;
        }
        setSyncInput(txt.trim());
        await saveSyncConfig(txt.trim());
        setEditingSyncKey(false);
        setAutoFilledNotice(true);
        showToast('已一键激活家庭配置，直接注册或登录即可！');
      } catch {
        if (!silent) showToast('请长按下方输入框手动粘贴邀请链接');
      }
    },
    [saveSyncConfig, showToast]
  );

  useEffect(() => {
    if (syncConfig) {
      setEditingSyncKey(false);
      return;
    }
    // 刚通过带口令的下载页安装打开时，自动尝试从剪贴板识别并填入同步口令
    void tryApplyClipboardSync(true);
    const onFocus = () => {
      if (!syncConfig) void tryApplyClipboardSync(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [syncConfig, tryApplyClipboardSync]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const needSyncInput = !syncConfig || editingSyncKey;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!username.trim()) {
      setErrorMsg('请输入用户名');
      return;
    }
    if (!password) {
      setErrorMsg('请输入密码');
      return;
    }
    if (mode === 'register') {
      if (password.length < 4) {
        setErrorMsg('密码至少 4 位字符');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('两次输入的密码不一致');
        return;
      }
    }
    if (needSyncInput && !syncInput.trim() && !syncConfig) {
      setErrorMsg('首次使用请先粘贴家人发来的下载链接激活（仅需一次，免填 Token）');
      return;
    }

    setSubmitting(true);
    try {
      const overrideSync = needSyncInput && syncInput.trim() ? syncInput.trim() : undefined;
      if (mode === 'login') {
        await loginAccount(username, password, overrideSync);
      } else {
        await registerAccount(username, password, overrideSync);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-mochi-dots safe-top safe-bottom flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm md:max-w-md space-y-4">
        {/* 头部品牌 */}
        <div className="text-center space-y-2">
          <Mascot
            mood={submitting ? 'study' : errorMsg ? 'oops' : 'happy'}
            size={96}
            className="mx-auto animate-float-gentle"
          />
          <h1 className="text-2xl font-extrabold tracking-tight text-[#433226]">老丢丢背诵</h1>
          <p className="text-xs font-bold text-[#836C5B]">
            搞搞陪学 &amp; 九月督学 · 手机与平板无缝切换
          </p>
        </div>

        {/* 登录 / 注册主卡片 */}
        <form onSubmit={(e) => void handleSubmit(e)} className="mochi-card p-5 md:p-6 space-y-4">
          {/* 模式切换 */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-cream)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`rounded-xl py-2 text-sm font-extrabold transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-[var(--primary)] text-white shadow-xs'
                  : 'text-[#836C5B]'
              }`}
            >
              登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`rounded-xl py-2 text-sm font-extrabold transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-[var(--primary)] text-white shadow-xs'
                  : 'text-[#836C5B]'
              }`}
            >
              注册账号
            </button>
          </div>

          {/* 家庭免填激活状态 / 首次粘贴链接激活 */}
          {syncConfig && !editingSyncKey ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#CBEFD9] bg-[#EFFCF4] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-[#259164] min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {autoFilledNotice ? '已免填激活云同步，直接注册/登录即可' : `已激活家庭云同步 (${syncConfig.repo})`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingSyncKey(true)}
                className="shrink-0 font-extrabold text-[#4F92F5] cursor-pointer"
              >
                更换
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-[#C7DFFC] bg-[#F4F8FF] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#2B4C7E]">
                  <KeyRound className="h-3.5 w-3.5 text-[#4F92F5]" />
                  <span>{syncConfig ? '更换家庭同步配置' : '粘贴邀请链接激活（免填 Token）'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void tryApplyClipboardSync(false)}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#3272D4] cursor-pointer"
                  >
                    <ClipboardPaste className="h-3 w-3" />
                    粘贴链接激活
                  </button>
                  {syncConfig && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSyncKey(false);
                        setSyncInput('');
                      }}
                      className="text-[11px] font-bold text-[#836C5B] cursor-pointer"
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={syncInput}
                onChange={(e) => setSyncInput(e.target.value)}
                placeholder="粘贴收到的下载链接或 LDD1:... 口令"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-[#C7DFFC] bg-white px-3 py-2 text-xs font-semibold text-[#433226] placeholder:text-[#B39E8C] outline-none focus:border-[#4F92F5]"
              />
              <p className="text-[11px] font-semibold text-[#5E7BA3] leading-relaxed">
                在已登录设备点「关于 → 邀请家人 → 复制下载链接」发过来即可免填激活（默认同步 {syncConfig?.repo || DEFAULT_SYNC_REPO}，激活一次永久生效）。
              </p>
            </div>
          )}

          {/* 用户名 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#5D493A]">用户名</label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A08A78]" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="起个名字，如 小明 / laodiudiu"
                autoComplete="username"
                maxLength={20}
                className="w-full rounded-2xl border-2 border-[var(--border-soft)] bg-[var(--bg-cream)] pl-10 pr-3.5 py-2.5 text-sm font-bold text-[#433226] placeholder:text-[#B8A595] outline-none focus:border-[var(--primary)] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* 密码 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#5D493A]">密码</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A08A78]" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? '设置至少 4 位密码' : '输入账号密码'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                className="w-full rounded-2xl border-2 border-[var(--border-soft)] bg-[var(--bg-cream)] pl-10 pr-10 py-2.5 text-sm font-bold text-[#433226] placeholder:text-[#B8A595] outline-none focus:border-[var(--primary)] focus:bg-white transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A08A78] hover:text-[#433226] cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* 注册确认密码 */}
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#5D493A]">确认密码</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#A08A78]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="再次输入密码"
                  autoComplete="new-password"
                  className="w-full rounded-2xl border-2 border-[var(--border-soft)] bg-[var(--bg-cream)] pl-10 pr-3.5 py-2.5 text-sm font-bold text-[#433226] placeholder:text-[#B8A595] outline-none focus:border-[var(--primary)] focus:bg-white transition-colors"
                />
              </div>
            </div>
          )}

          {/* 错误提示 */}
          {errorMsg && (
            <div className="rounded-xl border border-[#FAD2DB] bg-[#FFF2F5] px-3 py-2 text-xs font-bold text-[#D13352]">
              {errorMsg}
            </div>
          )}

          {/* 提交按钮 */}
          <button
            type="submit"
            disabled={submitting}
            className="mochi-btn-primary w-full py-3.5 text-sm md:text-base font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Cloud className="h-4 w-4" />
            )}
            {submitting
              ? mode === 'login'
                ? '正在登录并同步进度...'
                : '正在创建云端账号...'
              : mode === 'login'
                ? '登录并继续背诵'
                : '注册并开启云同步'}
          </button>
        </form>

        <p className="text-center text-[11px] font-bold text-[#A08A78]">
          登录一次后本机自动记住账号，下次打开直接进入背诵
        </p>
      </div>
    </div>
  );
};
