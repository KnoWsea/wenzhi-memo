import React from 'react';
import { BookOpen, CalendarClock, Home, Info } from 'lucide-react';

export type TabKey = 'home' | 'review' | 'library' | 'about';

interface BottomNavProps {
  activeTab: TabKey;
  onChange: (tab: TabKey) => void;
  dueCount: number;
  hasUpdateDot: boolean;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onChange,
  dueCount,
  hasUpdateDot,
}) => {
  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; badge?: number; dot?: boolean }> = [
    { key: 'home', label: '背诵', icon: <Home className="h-5 w-5" strokeWidth={2.3} /> },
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
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-soft)] bg-white/95 backdrop-blur-md safe-bottom"
      aria-label="主导航"
    >
      <div className="mx-auto flex max-w-md items-center justify-around px-2 pt-2 pb-1">
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChange(tab.key)}
              className={`relative flex min-h-[48px] min-w-[68px] flex-col items-center justify-center gap-0.5 rounded-2xl px-3 py-1.5 transition-all cursor-pointer ${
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
              <span className="text-[11px] leading-tight">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
