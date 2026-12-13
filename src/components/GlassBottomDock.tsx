import { Compass, LayoutGrid, MessageCircle } from 'lucide-react';
import type { UILanguage } from '../../packages/shared/types';

export type DockTab = 'chat' | 'discover' | 'more';

interface GlassBottomDockProps {
  lang: UILanguage;
  activeTab: DockTab;
  onSelectTab: (tab: DockTab) => void;
  messageCount?: number;
}

export function GlassBottomDock({
  lang,
  activeTab,
  onSelectTab,
  messageCount = 0,
}: GlassBottomDockProps) {
  const items: Array<{ id: DockTab; label: string; icon: typeof MessageCircle; badge?: number }> = [
    {
      id: 'chat',
      label: lang === 'ar' ? 'محادثة' : 'Chat',
      icon: MessageCircle,
      badge: messageCount > 0 ? messageCount : undefined,
    },
    {
      id: 'discover',
      label: lang === 'ar' ? 'اكتشاف' : 'Discover',
      icon: Compass,
    },
    {
      id: 'more',
      label: lang === 'ar' ? 'المزيد' : 'More',
      icon: LayoutGrid,
    },
  ];

  return (
    <nav
      role="tablist"
      aria-label={lang === 'ar' ? 'التنقل السفلي' : 'Bottom navigation'}
      className="rafiq-glass-dock shrink-0 w-full max-w-[680px] mx-auto lg:mb-3 lg:rounded-[24px] lg:border lg:border-slate-200/70 dark:lg:border-white/15 rounded-t-[24px]"
    >
      <div className="grid grid-cols-3 items-stretch h-[64px]">
        {items.map((item) => {
          const Icon = item.icon;
          const selected = activeTab === item.id;
          return (
            <button
              key={item.id}
              id={`dock-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-2 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64bfff] focus-visible:ring-inset ${
                selected
                  ? 'text-[#1e6dd4] dark:text-white'
                  : 'text-slate-600 dark:text-[#98a2b3] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {/* Luminous top accent bar on active tab */}
              {selected && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-1/4 h-[2.5px] rounded-full bg-[#4da8f7] dark:bg-[#70c4ff] shadow-[0_0_12px_rgba(96,186,255,0.85)]"
                />
              )}
              <Icon
                className={`h-[20px] w-[20px] shrink-0 transition-transform ${
                  selected ? 'text-[#287ae0] dark:text-[#68bdff] scale-[1.04]' : ''
                }`}
              />
              <span className="text-[12px] font-semibold leading-none tracking-tight">
                {item.label}
                {item.badge !== undefined && item.id === 'chat' ? (
                  <span className="sr-only"> ({item.badge})</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
