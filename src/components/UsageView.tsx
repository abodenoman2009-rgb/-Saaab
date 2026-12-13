import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import type { ApiUsageEntry, UILanguage } from '../../packages/shared/types';

interface UsageViewProps {
  t: Dictionary;
  lang: UILanguage;
  usage: ApiUsageEntry[];
  onClearUsage: () => void;
}

export function UsageView({ t, lang, usage, onClearUsage }: UsageViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  const totals = useMemo(() => {
    return usage.reduce(
      (acc, entry) => {
        acc.tokens += entry.inputTokens + entry.outputTokens;
        acc.audioSec += entry.audioSeconds;
        acc.ttsChars += entry.ttsChars;
        acc.cost += entry.estimatedCostUsd;
        return acc;
      },
      { tokens: 0, audioSec: 0, ttsChars: 0, cost: 0 },
    );
  }, [usage]);

  const kindLabel = (kind: ApiUsageEntry['kind']) => {
    if (lang === 'en') return kind;
    switch (kind) {
      case 'chat':
        return 'محادثة كتابية';
      case 'tts':
        return 'توليد صوت';
      case 'stt':
        return 'إملاء صوتي';
      case 'live':
        return 'صوت مباشر';
      case 'memory':
        return 'ذاكرة';
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  const kpis = [
    { label: t.usageTotalTokens, value: totals.tokens.toLocaleString('en-US') },
    { label: t.usageVoiceMinutes, value: (totals.audioSec / 60).toFixed(1) },
    { label: t.usageTtsChars, value: totals.ttsChars.toLocaleString('en-US') },
    { label: t.usageEstimatedCost, value: `$${totals.cost.toFixed(4)}` },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {t.usageTitle}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              {t.usageSubtitle}
            </p>
          </div>
          {usage.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.usageClear}</span>
            </button>
          )}
          {confirmClear && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearUsage();
                  setConfirmClear(false);
                }}
                className="h-9 px-3.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium cursor-pointer"
              >
                {t.delete}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="h-9 px-3 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                {t.cancel}
              </button>
            </div>
          )}
        </div>

        {/* 4-column flat summary grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-2xl border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#14171d]/85 p-5"
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
                {kpi.value}
              </p>
            </div>
          ))}
        </div>

        {usage.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.10] bg-white/60 dark:bg-[#14171d]/85 px-6 py-12 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {t.usageEmpty}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#14171d]/85 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 text-start font-medium">{t.usageTableKind}</th>
                  <th className="py-3 px-4 text-start font-medium">{t.usageTableModel}</th>
                  <th className="py-3 px-4 text-end font-medium">{t.usageTableTokens}</th>
                  <th className="py-3 px-4 text-end font-medium">{t.usageTableAudio}</th>
                  <th className="py-3 px-4 text-end font-medium">{t.usageTableCost}</th>
                  <th className="py-3 px-4 text-end font-medium">{t.usageTableTime}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                {usage.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.02]">
                    <td className="py-3 px-4 text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {kindLabel(row.kind)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.model}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-end text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {row.inputTokens || row.outputTokens
                        ? `${row.inputTokens.toLocaleString('en-US')} / ${row.outputTokens.toLocaleString('en-US')}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-end text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {row.audioSeconds > 0
                        ? `${row.audioSeconds}s`
                        : row.ttsChars > 0
                          ? `${row.ttsChars}`
                          : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-end text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                      ${row.estimatedCostUsd.toFixed(5)}
                    </td>
                    <td className="py-3 px-4 text-xs text-end text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatTime(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
