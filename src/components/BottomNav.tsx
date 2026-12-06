import React from 'react';
import { BookOpen, CalendarClock, Headphones, Home, Info } from 'lucide-react';
import { Mascot } from './Mascot';

export type TabKey = 'home' | 'audio' | 'review' | 'library' | 'about';

interface BottomNavProps {
  activeTab: TabKey;
  onChange: (tab: TabKey) => void;
  dueCount: number;
  hasUpdateDot: boolean;
  showAudioTab?: boolean;
}

/**
 * 自适应双形态导航：
 * - 手机端 (<768px)：底部圆润导航栏
 * - 平板 / iPad (≥768px)：左侧可爱悬浮侧边栏，释放纵向背诵空间
 */
export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChange,
  dueCount,
  hasUpdateDot,
  showAudioTab = false,
}) => {
  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; badge?: number; dot?: boolean }> = [
    { key: 'home', label: '背诵', icon: <Home className="h-5 w-5" strokeWidth={2.3} /> },
    ...(showAudioTab
      ? [{ key: 'audio' as TabKey, label: '磨耳朵', icon: <Headphones className="h-5 w-5" strokeWidth={2.3} /> }]
      : []),
    {
      key: 'review',
      label: '遗忘曲线',
      icon: <CalendarClock className="h-5 w-5" strokeWidth={2.3} />,
      badge: dueCount > 0 ? dueCount : undefined,
    },
    { key: 'library', label: '资料库', icon: <BookOpen className="h-5 w-5" strokeWidth={2.3} /> },
    {
      key: 'about',
      label: '关于',
      icon: <Info className="h-5 w-5" strokeWidth={2.3} />,
      dot: hasUpdateDot,
    },
  ];

  return (
    <>
      {/* 手机端底部导航 */}
      <nav
        className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-soft)] bg-white/95 backdrop-blur-md safe-bottom"
        aria-label="主导航"
      >
        <div className="mx-auto flex max-w-md items-center justify-around gap-0.5 px-1.5 pt-2 pb-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChange(tab.key)}
                className={`relative flex flex-1 min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-1.5 py-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--primary-soft)] text-[var(--primary)] font-bold'
                    : 'text-[#836C5B] hover:bg-[var(--bg-cream)] font-medium'
                }`}
              >
                <div className="relative">
                  {tab.icon}
                  {tab.badge !== undefined && (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E54865] px-1 text-[10px] font-extrabold text-white tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                  {tab.dot && (
                    <span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--primary)] ring-2 ring-white" />
                  )}
                </div>
                <span className="text-[11px] leading-tight whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 平板 / iPad 左侧悬浮侧边栏 */}
      <aside
        className="hidden md:flex fixed left-4 top-4 bottom-4 z-40 w-48 lg:w-56 flex-col justify-between rounded-[28px] border-1.5 border-[var(--border-soft)] bg-white/95 backdrop-blur-md p-4 shadow-[0_8px_24px_rgba(139,94,60,0.08)]"
        aria-label="平板主导航"
      >
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-1 pt-1">
            <Mascot mood="happy" size={46} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-base font-extrabold text-[#433226] truncate">老丢丢背诵</div>
              <div className="text-[11px] font-bold text-[#A08A78]">搞搞 &amp; 九月陪学</div>
            </div>
          </div>

          <div className="space-y-1.5">
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => onChange(tab.key)}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-3 text-sm transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-dark)] font-extrabold'
                      : 'text-[#836C5B] hover:bg-[var(--bg-cream)] font-bold'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {tab.icon}
                    <span>{tab.label}</span>
                  </div>
                  {tab.badge !== undefined && (
                    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#E54865] px-1.5 text-[11px] font-extrabold text-white tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                  {tab.dot && (
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--primary)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </>
  );
};
