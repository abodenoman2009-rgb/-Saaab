import { useMemo, useState } from 'react';
import { AlertCircle, Loader2, Pin, Plus, Search, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import { rankMemories } from '../../packages/shared/memorySearch';
import type { MemoryCategory, MemoryItem, UILanguage } from '../../packages/shared/types';
import { searchMemoriesSemantic } from '../lib/api';

interface MemoryViewProps {
  t: Dictionary;
  lang: UILanguage;
  memories: MemoryItem[];
  memoryEnabled: boolean;
  onToggleMemoryEnabled: (enabled: boolean) => void;
  onAddMemory: (content: string, category: MemoryCategory) => { ok: boolean; reason?: string };
  onTogglePin: (id: string) => void;
  onDeleteMemory: (id: string) => void;
  canExtract: boolean;
  onExtractFromActiveChat: () => Promise<number>;
}

const CATEGORIES: MemoryCategory[] = ['identity', 'preference', 'goal', 'project', 'fact'];

export function MemoryView({
  t,
  lang,
  memories,
  memoryEnabled,
  onToggleMemoryEnabled,
  onAddMemory,
  onTogglePin,
  onDeleteMemory,
  canExtract,
  onExtractFromActiveChat,
}: MemoryViewProps) {
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [filterCat, setFilterCat] = useState<MemoryCategory | 'all'>('all');
  const [queryText, setQueryText] = useState('');
  const [semanticIds, setSemanticIds] = useState<string[] | null>(null);
  const [searchingSemantic, setSearchingSemantic] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const visibleMemories = useMemo(() => {
    const byCategory =
      filterCat === 'all' ? memories : memories.filter((m) => m.category === filterCat);
    const trimmed = queryText.trim();
    if (!trimmed) {
      return [...byCategory].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
      );
    }
    if (semanticIds) {
      const order = new Map(semanticIds.map((id, i) => [id, i]));
      return byCategory
        .filter((m) => order.has(m.id))
        .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
    }
    return rankMemories(byCategory, trimmed, { limit: 100, includePinned: false });
  }, [memories, filterCat, queryText, semanticIds]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (trimmed.length < 2) {
      setFeedback({
        kind: 'error',
        text: lang === 'ar' ? 'يرجى كتابة معلومة واضحة (حرفين على الأقل).' : 'Please enter at least 2 characters.',
      });
      return;
    }
    const result = onAddMemory(trimmed, category);
    if (!result.ok) {
      setFeedback({ kind: 'error', text: result.reason || t.sensitiveBlocked });
      return;
    }
    setContent('');
    setSemanticIds(null);
    setFeedback({ kind: 'info', text: t.savedToMemory });
    window.setTimeout(() => setFeedback(null), 2200);
  };

  const handleSemanticSearch = async () => {
    const trimmed = queryText.trim();
    if (!trimmed || memories.length === 0) {
      setSemanticIds(null);
      return;
    }
    setSearchingSemantic(true);
    try {
      const res = await searchMemoriesSemantic(trimmed, memories);
      setSemanticIds(res.results.map((r) => r.id));
    } catch {
      setSemanticIds(null);
    } finally {
      setSearchingSemantic(false);
    }
  };

  const handleExtract = async () => {
    setExtracting(true);
    setFeedback(null);
    try {
      const added = await onExtractFromActiveChat();
      setFeedback({
        kind: 'info',
        text:
          added > 0
            ? lang === 'ar'
              ? `تمت إضافة ${added} من الذكريات المفيدة من المحادثة الحالية.`
              : `Added ${added} helpful memories from the active conversation.`
            : lang === 'ar'
              ? 'لم تُرصد معلومات دائمة جديدة للحفظ في المحادثة الحالية.'
              : 'No new durable memories were found in the current conversation.',
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: lang === 'ar' ? 'تعذّر تحليل المحادثة حالياً.' : 'Could not analyze the active conversation right now.',
      });
    } finally {
      setExtracting(false);
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
        month: 'short',
        day: 'numeric',
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {t.memoryTitle}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              {t.memorySubtitle}
            </p>
          </div>
          {canExtract && (
            <button
              type="button"
              onClick={handleExtract}
              disabled={extracting || !memoryEnabled}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0F1525] hover:border-indigo-500/60 text-sm font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              {extracting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4 text-indigo-500" />}
              <span>{extracting ? t.memoryExtracting : t.memoryExtractBtn}</span>
            </button>
          )}
        </div>

        {/* Master memory toggle */}
        <div className="flex items-center justify-between gap-4 py-4 border-y border-slate-200/80 dark:border-white/[0.08]">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.memoryToggleLabel}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.memoryToggleDesc}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={memoryEnabled}
            aria-label={t.memoryToggleLabel}
            onClick={() => onToggleMemoryEnabled(!memoryEnabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              memoryEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                memoryEnabled
                  ? 'ltr:translate-x-6 rtl:-translate-x-6'
                  : 'ltr:translate-x-1 rtl:-translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Add memory form */}
        <form onSubmit={handleAdd} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="memory-content-input" className="sr-only">
              {t.memoryAddPlaceholder}
            </label>
            <input
              id="memory-content-input"
              type="text"
              value={content}
              maxLength={600}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t.memoryAddPlaceholder}
              className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-white dark:bg-[#0F1525] border border-slate-200/90 dark:border-white/[0.10] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
            />
            <label htmlFor="memory-category-select" className="sr-only">
              {lang === 'ar' ? 'تصنيف الذكرى' : 'Memory category'}
            </label>
            <select
              id="memory-category-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
              className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#0F1525] border border-slate-200/90 dark:border-white/[0.10] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t.memoryCategories[cat]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="h-11 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t.memoryAddButton}</span>
            </button>
          </div>

          {feedback && (
            <p
              role={feedback.kind === 'error' ? 'alert' : 'status'}
              className={`text-xs flex items-center gap-1.5 ${
                feedback.kind === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-indigo-600 dark:text-indigo-400'
              }`}
            >
              {feedback.kind === 'error' && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
              <span>{feedback.text}</span>
            </p>
          )}
        </form>

        {/* Search & category filter bar */}
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
              <label htmlFor="memory-search-input" className="sr-only">
                {t.memorySearchPlaceholder}
              </label>
              <input
                id="memory-search-input"
                type="search"
                value={queryText}
                onChange={(e) => {
                  setQueryText(e.target.value);
                  setSemanticIds(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSemanticSearch();
                  }
                }}
                placeholder={t.memorySearchPlaceholder}
                className="w-full h-10 ps-10 pe-3 rounded-xl bg-slate-100/90 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>
            {queryText.trim().length > 0 && (
              <button
                type="button"
                onClick={handleSemanticSearch}
                disabled={searchingSemantic}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
              >
                {searchingSemantic && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{lang === 'ar' ? 'بحث دلالي' : 'Semantic search'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04] w-fit max-w-full">
            <button
              type="button"
              onClick={() => setFilterCat('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filterCat === 'all'
                  ? 'bg-white dark:bg-[#151D30] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.memoryAll} ({memories.length})
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterCat === cat
                    ? 'bg-white dark:bg-[#151D30] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.memoryCategories[cat]}
              </button>
            ))}
          </div>
        </div>

        {/* Memory list */}
        {visibleMemories.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-white/60 dark:bg-[#0D1321] px-6 py-12 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {t.memoryEmpty}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200/80 dark:divide-white/[0.07] border-y border-slate-200/80 dark:border-white/[0.07]">
            {visibleMemories.map((item) => (
              <li key={item.id} className="py-4 flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <p className="text-[0.95rem] text-slate-900 dark:text-slate-100 leading-relaxed break-words">
                    {item.content}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{t.memoryCategories[item.category]}</span>
                    {item.pinned && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                          {lang === 'ar' ? 'مثبّتة' : 'Pinned'}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatDate(item.updatedAt)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTogglePin(item.id)}
                    aria-label={`${item.pinned ? t.memoryUnpin : t.memoryPin}: ${item.content.slice(0, 32)}`}
                    className={`h-9 w-9 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
                      item.pinned
                        ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10'
                        : 'text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <Pin className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMemory(item.id)}
                    aria-label={`${t.delete}: ${item.content.slice(0, 32)}`}
                    className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          <ShieldCheck className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
          <span>{t.memoryPrivacyNote}</span>
        </p>
      </div>
    </div>
  );
}
