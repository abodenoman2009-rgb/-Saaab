import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookmarkCheck, BookmarkPlus, Check, Copy, FileText, Image as ImageIcon, Loader2, Square, Volume2 } from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import { formatFileSize } from '../../packages/shared/multimodal';
import type { Message, UILanguage } from '../../packages/shared/types';

interface MessageItemProps {
  message: Message;
  t: Dictionary;
  lang: UILanguage;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  onSpeak: (text: string, messageId: string) => void;
  onSaveMemory: (content: string) => boolean;
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function MessageItem({
  message,
  t,
  lang,
  isPlaying,
  isLoadingAudio,
  onSpeak,
  onSaveMemory,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [savedMem, setSavedMem] = useState(false);

  const isUser = message.role === 'user';
  const formattedTime = (() => {
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(message.createdAt));
    } catch {
      return '';
    }
  })();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleRemember = () => {
    const snippet = message.content.replace(/\s+/g, ' ').trim().slice(0, 280);
    const ok = onSaveMemory(snippet);
    if (ok) {
      setSavedMem(true);
      window.setTimeout(() => setSavedMem(false), 2400);
    }
  };

  if (isUser) {
    return (
      <article className="flex flex-col items-end">
        <div className="max-w-[85%] sm:max-w-[74%] rounded-2xl px-4 py-3 bg-gradient-to-br from-[#3b86e6] to-[#2567c2] text-white text-[0.96rem] leading-relaxed whitespace-pre-wrap break-words shadow-sm">
          {message.attachments && message.attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {message.attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 border border-white/20 px-2 py-0.5 text-[11px] font-medium text-white/95"
                >
                  {att.kind === 'image' ? (
                    <ImageIcon className="h-3 w-3 shrink-0" />
                  ) : (
                    <FileText className="h-3 w-3 shrink-0" />
                  )}
                  <span className="max-w-[160px] truncate">{att.name}</span>
                  <span className="opacity-75">· {formatFileSize(att.sizeBytes, lang)}</span>
                </span>
              ))}
            </div>
          )}
          {message.content}
        </div>
        <div className="mt-1.5 px-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>{message.mode === 'voice' ? t.modeVoice : t.modeText}</span>
          {formattedTime && (
            <>
              <span aria-hidden="true">·</span>
              <span>{formattedTime}</span>
            </>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className="flex flex-col items-start">
      <div className="flex items-center gap-2 mb-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{t.rafiqSpeaking}</span>
        <span aria-hidden="true">·</span>
        <span>{message.mode === 'voice' ? t.modeVoice : t.modeText}</span>
        {formattedTime && (
          <>
            <span aria-hidden="true">·</span>
            <span>{formattedTime}</span>
          </>
        )}
      </div>

      <div className="w-full max-w-none text-slate-800 dark:text-slate-100 rafiq-prose">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) =>
              isSafeHref(href) ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#1659ad] dark:text-[#5ec8ff] underline underline-offset-4 hover:opacity-80"
                >
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              ),
          }}
        >
          {message.content}
        </ReactMarkdown>
      </div>

      {!message.streaming && message.content.trim().length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => onSpeak(message.content, message.id)}
            aria-label={isPlaying ? t.stopAudio : `${t.listen}`}
            className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] ${
              isPlaying
                ? 'bg-[#3b86e6] text-white'
                : 'text-slate-500 dark:text-[#98a6b9] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08]'
            }`}
          >
            {isLoadingAudio ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t.loadingVoice}</span>
              </>
            ) : isPlaying ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span>{t.stopAudio}</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5" />
                <span>{t.listen}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            aria-label={copied ? t.copied : t.copy}
            className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-[#98a6b9] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? t.copied : t.copy}</span>
          </button>

          <button
            type="button"
            onClick={handleRemember}
            aria-label={savedMem ? t.savedToMemory : t.saveToMemory}
            className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-[#98a6b9] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff]"
          >
            {savedMem ? (
              <BookmarkCheck className="h-3.5 w-3.5 text-[#3b86e6] dark:text-[#68bdff]" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5" />
            )}
            <span>{savedMem ? t.savedToMemory : t.saveToMemory}</span>
          </button>
        </div>
      )}
    </article>
  );
}
