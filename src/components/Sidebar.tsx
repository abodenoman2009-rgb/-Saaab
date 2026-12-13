import { useState } from 'react';
import {
  AudioWaveform,
  BarChart3,
  Brain,
  Check,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import type { SyncStatus } from '../../packages/shared/sync';
import type { ActiveView, AuthSessionState, Conversation, UILanguage } from '../../packages/shared/types';

interface SidebarProps {
  t: Dictionary;
  lang: UILanguage;
  openMobile: boolean;
  onCloseMobile: () => void;
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  authState: AuthSessionState;
  preferredName: string;
  syncStatus?: SyncStatus;
}

export function Sidebar({
  t,
  lang,
  openMobile,
  onCloseMobile,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onRenameConversation,
  onDeleteConversation,
  authState,
  preferredName,
  syncStatus = 'idle',
}: SidebarProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const normalized = search.trim().toLowerCase();
  const filtered = normalized
    ? conversations.filter(
        (c) =>
          c.title.toLowerCase().includes(normalized) ||
          c.lastMessagePreview.toLowerCase().includes(normalized),
      )
    : conversations;

  const navItems: Array<{ id: ActiveView; label: string; icon: typeof MessageSquare }> = [
    { id: 'companion', label: t.navCompanion, icon: MessageSquare },
    { id: 'memory', label: t.navMemory, icon: Brain },
    { id: 'voice', label: t.navVoice, icon: AudioWaveform },
    { id: 'usage', label: t.navUsage, icon: BarChart3 },
    { id: 'account', label: t.navAccount, icon: UserCircle2 },
  ];

  const modeLabel = (mode: Conversation['lastMode']) =>
    mode === 'voice' ? t.modeVoice : mode === 'mixed' ? t.modeMixed : t.modeText;

  const commitRename = (id: string) => {
    const trimmed = draftTitle.trim();
    if (trimmed) onRenameConversation(id, trimmed);
    setEditingId(null);
    setDraftTitle('');
  };

  const displayAccountName =
    authState.status === 'authenticated'
      ? preferredName || authState.displayName || authState.email || t.navAccount
      : preferredName || t.signInCtaSidebar;

  const sidebarBody = (
    <div className="flex h-full flex-col bg-white/88 dark:bg-[#0d0f14]/92 border-e border-slate-200/80 dark:border-white/[0.10] backdrop-blur-xl">
      {/* Brand row */}
      <div className="flex h-[52px] items-center justify-between px-4 border-b border-slate-200/80 dark:border-white/[0.08] shrink-0">
        <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-[#eef6ff] whitespace-nowrap shrink-0">
          {t.brand}
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={t.closeMenu}
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary New Conversation CTA */}
      <div className="p-4 pb-3 space-y-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewConversation();
            onSelectView('companion');
            onCloseMobile();
          }}
          className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-[#58aaf7] to-[#286fd4] hover:from-[#6db7fa] hover:to-[#377ee3] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-[#286fd4]/25 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0d0f14]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{t.newChat}</span>
        </button>

        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 dark:text-[#8f99aa] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <label htmlFor="sidebar-chat-search" className="sr-only">
            {t.searchChats}
          </label>
          <input
            id="sidebar-chat-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchChats}
            className="w-full h-10 ps-9 pe-3 rounded-xl bg-slate-100/90 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.10] text-sm text-slate-900 dark:text-[#eef5ff] placeholder:text-slate-400 dark:placeholder:text-[#8f99aa] focus:outline-none focus:border-[#68bdff] transition-colors"
          />
        </div>
      </div>

      {/* Saved Conversations History */}
      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <p className="px-2 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          {t.conversationsHeading}
        </p>

        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {normalized ? t.noMatchingChats : t.noChats}
          </p>
        ) : (
          <ul className="space-y-1">
            {filtered.map((conv) => {
              const isActive = activeView === 'companion' && conv.id === activeConversationId;
              const isEditing = editingId === conv.id;
              const isConfirming = confirmDeleteId === conv.id;

              if (isEditing) {
                return (
                  <li key={conv.id} className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] flex items-center gap-1">
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(conv.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      aria-label={t.renameChat}
                      autoFocus
                      className="flex-1 min-w-0 h-8 px-2 rounded bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-slate-100 border border-[#53a8f8] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => commitRename(conv.id)}
                      aria-label={t.save}
                      className="h-8 w-8 inline-flex items-center justify-center rounded text-sky-600 dark:text-sky-400 hover:bg-sky-500/10"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      aria-label={t.cancel}
                      className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-white/10"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              }

              if (isConfirming) {
                return (
                  <li key={conv.id} className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/60 space-y-2">
                    <p className="text-xs text-red-700 dark:text-red-200">{t.confirmDeleteChat}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteConversation(conv.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                      >
                        {t.delete}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
                      >
                        {t.cancel}
                      </button>
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={conv.id}
                  className={`group flex items-center gap-1 rounded-lg transition-colors ${
                    isActive
                      ? 'bg-slate-100 dark:bg-white/[0.08] text-slate-900 dark:text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      onSelectView('companion');
                      onCloseMobile();
                    }}
                    className="flex-1 min-w-0 text-start px-2.5 py-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] rounded-lg"
                  >
                    <span className="block truncate text-sm font-medium">{conv.title}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{modeLabel(conv.lastMode)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.messagesCount(conv.messageCount)}</span>
                    </span>
                  </button>
                  <div className="hidden group-hover:flex group-focus-within:flex items-center pe-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(conv.id);
                        setDraftTitle(conv.title);
                      }}
                      aria-label={`${t.renameChat}: ${conv.title}`}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(conv.id)}
                      aria-label={`${t.deleteChat}: ${conv.title}`}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Primary Workspace Navigation */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Primary navigation'}
        className="p-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-0.5 shrink-0"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full h-10 px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] ${
                active
                  ? 'bg-[#3b86e6]/14 dark:bg-[#68bdff]/16 text-[#1860ba] dark:text-[#96d6ff] font-bold'
                  : 'text-slate-600 dark:text-[#98a3b3] hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-[#eef5ff]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <div className="pt-2 mt-2 border-t border-slate-200/70 dark:border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              onSelectView('account');
              onCloseMobile();
            }}
            className="w-full rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff]"
          >
            <span className="truncate font-medium text-slate-700 dark:text-slate-200">
              {displayAccountName}
            </span>
            <span
              className={`shrink-0 whitespace-nowrap ${
                authState.status === 'authenticated' && syncStatus === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : ''
              }`}
            >
              {authState.status === 'authenticated'
                ? !authState.emailVerified
                  ? lang === 'ar'
                    ? 'بانتظار التفعيل'
                    : 'Verify email'
                  : syncStatus === 'syncing'
                    ? lang === 'ar'
                      ? 'جارٍ المزامنة…'
                      : 'Syncing…'
                    : syncStatus === 'error'
                      ? lang === 'ar'
                        ? 'تعذّرت المزامنة'
                        : 'Sync issue'
                      : lang === 'ar'
                        ? 'متزامن'
                        : 'Synced'
                : t.guestLabel}
            </span>
          </button>
        </div>
      </nav>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[276px] shrink-0 h-dvh sticky top-0">
        {sidebarBody}
      </aside>

      {openMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-[min(84vw,300px)] h-dvh shadow-2xl">
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
}
