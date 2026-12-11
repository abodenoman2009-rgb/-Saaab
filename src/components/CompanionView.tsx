import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  AudioWaveform,
  Hand,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Square,
  Volume2,
  WifiOff,
} from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import type { CompanionState, Message, ThemeMode, UILanguage } from '../../packages/shared/types';
import { AcousticOrb } from './AcousticOrb';
import { MessageItem } from './MessageItem';

interface CompanionViewProps {
  t: Dictionary;
  lang: UILanguage;
  theme: ThemeMode;
  preferredName: string;
  messages: Message[];
  companionState: CompanionState;
  audioLevelRef: { current: number };
  liveActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  liveInputTranscript: string;
  liveOutputTranscript: string;
  isStreaming: boolean;
  isDictating: boolean;
  isTranscribing: boolean;
  playingMessageId: string | null;
  loadingMessageId: string | null;
  isOnline: boolean;
  errorBanner: string | null;
  onDismissError: () => void;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  onStartLiveVoice: () => void;
  onStopLiveVoice: () => void;
  onInterrupt: () => void;
  onSpeakMessage: (text: string, messageId: string) => void;
  onStopAudio: () => void;
  onToggleDictation: (onTranscript: (text: string) => void) => void;
  onSaveMemory: (content: string) => boolean;
}

export function CompanionView({
  t,
  lang,
  theme,
  preferredName,
  messages,
  companionState,
  audioLevelRef,
  liveActive,
  muted,
  onToggleMute,
  liveInputTranscript,
  liveOutputTranscript,
  isStreaming,
  isDictating,
  isTranscribing,
  playingMessageId,
  loadingMessageId,
  isOnline,
  errorBanner,
  onDismissError,
  onSendMessage,
  onStopStreaming,
  onStartLiveVoice,
  onStopLiveVoice,
  onInterrupt,
  onSpeakMessage,
  onStopAudio,
  onToggleDictation,
  onSaveMemory,
}: CompanionViewProps) {
  const [draft, setDraft] = useState('');
  const [isCompactViewport, setIsCompactViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 639px)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setIsCompactViewport(e.matches);
    setIsCompactViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const showLiveStage =
    liveActive || companionState === 'connecting' || companionState === 'reconnecting';
  const hasMessages = messages.length > 0;
  const isSpeakingAny = companionState === 'speaking' || playingMessageId !== null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, messages[messages.length - 1]?.content]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [draft]);

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    setDraft('');
    onSendMessage(trimmed);
  };

  const renderStateIcon = () => {
    if (companionState === 'connecting' || companionState === 'reconnecting' || companionState === 'thinking') {
      return <Loader2 className="h-4 w-4 animate-spin text-indigo-500 dark:text-indigo-400" />;
    }
    if (companionState === 'listening') {
      return <Mic className="h-4 w-4 text-blue-500 dark:text-blue-400" />;
    }
    if (companionState === 'speaking') {
      return <Volume2 className="h-4 w-4 text-violet-500 dark:text-violet-400" />;
    }
    if (companionState === 'error') {
      return <AlertCircle className="h-4 w-4 text-red-500" />;
    }
    return <AudioWaveform className="h-4 w-4 text-slate-400" />;
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      {/* Offline or API / Mic error notifications */}
      {!isOnline && (
        <div
          role="status"
          className="mx-auto mt-3 max-w-3xl w-[calc(100%-2rem)] rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 flex items-center gap-2.5 text-sm text-amber-800 dark:text-amber-200"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t.offlineBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="mx-auto mt-3 max-w-3xl w-[calc(100%-2rem)] rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/45 px-4 py-2.5 flex items-center justify-between gap-3 text-sm text-red-700 dark:text-red-200"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{errorBanner}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {companionState === 'error' && (
              <button
                type="button"
                onClick={onStartLiveVoice}
                className="text-xs font-medium underline underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                {t.retryConnection}
              </button>
            )}
            <button
              type="button"
              onClick={onDismissError}
              aria-label={t.cancel}
              className="text-xs opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Stage content: Live Voice | Active Thread | Centered Sanctuary */}
      {showLiveStage ? (
        <section
          aria-label={t.startLiveVoice}
          className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col items-center text-center"
        >
          <div className="max-w-xl w-full flex flex-col items-center my-auto">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 mb-6">
              {renderStateIcon()}
              <span>{t.states[companionState]}</span>
            </div>

            <AcousticOrb
              state={companionState}
              audioLevelRef={audioLevelRef}
              size={isCompactViewport ? 204 : 248}
              theme={theme}
              onClick={companionState === 'speaking' ? onInterrupt : onToggleMute}
              ariaLabel={companionState === 'speaking' ? t.interrupt : muted ? t.unmuteMic : t.muteMic}
            />

            <p className="mt-6 text-sm text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
              {t.liveBannerHint}
            </p>

            {(liveInputTranscript || liveOutputTranscript) && (
              <div className="mt-7 w-full space-y-3 text-start rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0E1424] p-5">
                {liveInputTranscript && (
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t.youSaid}
                    </p>
                    <p className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                      {liveInputTranscript}
                    </p>
                  </div>
                )}
                {liveOutputTranscript && (
                  <div className={liveInputTranscript ? 'pt-3 border-t border-slate-200/70 dark:border-white/[0.07]' : ''}>
                    <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 mb-1">
                      {t.rafiqSpeaking}
                    </p>
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                      {liveOutputTranscript}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? t.unmuteMic : t.muteMic}
                className={`h-12 px-5 rounded-xl border text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  muted
                    ? 'border-amber-400/70 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0F1526] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                }`}
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{muted ? t.unmuteMic : t.muteMic}</span>
              </button>

              {companionState === 'speaking' && (
                <button
                  type="button"
                  onClick={onInterrupt}
                  className="h-12 px-5 rounded-xl border border-indigo-400/50 bg-indigo-500/12 text-indigo-700 dark:text-indigo-200 text-sm font-medium inline-flex items-center gap-2 hover:bg-indigo-500/20 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Hand className="h-4 w-4" />
                  <span>{t.interrupt}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onStopLiveVoice}
                className="h-12 px-5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <PhoneOff className="h-4 w-4" />
                <span>{t.endLiveVoice}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onStopLiveVoice}
              className="mt-4 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline underline-offset-4 cursor-pointer"
            >
              {t.continueInText}
            </button>
          </div>
        </section>
      ) : hasMessages ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Compact ambient orb strip maintaining companion presence */}
          <div className="shrink-0 border-b border-slate-200/70 dark:border-white/[0.06] bg-white/70 dark:bg-[#0A0F1B]/75 backdrop-blur-sm">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <AcousticOrb
                  state={isStreaming ? 'thinking' : companionState}
                  audioLevelRef={audioLevelRef}
                  size={44}
                  theme={theme}
                />
                <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                  {renderStateIcon()}
                  <span className="truncate">
                    {isTranscribing
                      ? t.transcribing
                      : isStreaming
                        ? t.states.thinking
                        : t.states[companionState]}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isSpeakingAny && (
                  <button
                    type="button"
                    onClick={onStopAudio}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-white/[0.12] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>{t.stopAudio}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStartLiveVoice}
                  className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <AudioWaveform className="h-3.5 w-3.5" />
                  <span>{t.startLiveVoice}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Unified scrollable voice + text history */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-7">
            <div className="max-w-3xl mx-auto space-y-7">
              {messages.map((msg) => (
                <MessageItem
                  key={msg.id}
                  message={msg}
                  t={t}
                  lang={lang}
                  isPlaying={playingMessageId === msg.id}
                  isLoadingAudio={loadingMessageId === msg.id}
                  onSpeak={onSpeakMessage}
                  onSaveMemory={onSaveMemory}
                />
              ))}
              {isStreaming && messages[messages.length - 1]?.content === '' && (
                <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                  <span>{t.states.thinking}</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>
        </div>
      ) : (
        /* Centered Voice-First Sanctuary */
        <section className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 sm:py-9 flex flex-col items-center">
          <div className="max-w-2xl w-full flex flex-col items-center text-center my-auto">
            <AcousticOrb
              state={isTranscribing ? 'thinking' : companionState}
              audioLevelRef={audioLevelRef}
              size={isCompactViewport ? 148 : 204}
              theme={theme}
              onClick={onStartLiveVoice}
              ariaLabel={
                lang === 'ar'
                  ? 'تفعيل المحادثة الصوتية عبر الكرة التفاعلية'
                  : 'Activate live voice conversation via orb'
              }
            />

            <div className="mt-3 sm:mt-4 inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              {renderStateIcon()}
              <span>{isTranscribing ? t.transcribing : t.states[companionState]}</span>
            </div>

            <h1 className="mt-2.5 sm:mt-3 text-2xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight">
              {t.heroHeadline(preferredName)}
            </h1>

            <p className="mt-2 sm:mt-2.5 text-sm sm:text-[0.95rem] text-slate-600 dark:text-slate-400 max-w-xl [text-wrap:balance] leading-relaxed">
              {t.heroSubline}
            </p>

            <div className="mt-5 sm:mt-6">
              <button
                type="button"
                onClick={onStartLiveVoice}
                className="h-11 sm:h-12 px-6 rounded-full bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 text-white text-sm font-medium inline-flex items-center gap-2.5 shadow-lg shadow-indigo-950/25 transition-transform duration-200 hover:scale-[1.015] active:scale-[0.985] whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#080B12]"
              >
                <Mic className="h-4 w-4" />
                <span>{t.startLiveVoice}</span>
              </button>
            </div>

            <div className="mt-6 sm:mt-9 w-full grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
              {t.starters.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onSendMessage(item.prompt)}
                  className="w-full min-w-0 text-start rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white/80 dark:bg-[#0E1422] hover:border-indigo-400/60 dark:hover:border-indigo-500/50 px-3.5 py-2.5 sm:px-4 sm:py-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.label}
                  </span>
                  <span className="mt-0.5 sm:mt-1 block truncate text-xs text-slate-500 dark:text-slate-400">
                    {item.prompt}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Docked Unified Composer */}
      <div className="shrink-0 px-4 sm:px-6 pb-4 pt-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className="max-w-3xl mx-auto rounded-2xl border border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#0F1525] p-2.5 focus-within:border-indigo-500/70 transition-colors"
        >
          <label htmlFor="rafiq-message-input" className="sr-only">
            {t.composerPlaceholder}
          </label>
          <textarea
            id="rafiq-message-input"
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={isTranscribing ? t.transcribing : t.composerPlaceholder}
            className="w-full resize-none bg-transparent px-2.5 py-2 text-[0.95rem] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none max-h-42 leading-relaxed"
          />

          <div className="mt-1 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onToggleDictation((spoken) => {
                    setDraft((prev) => (prev ? `${prev} ${spoken}` : spoken));
                    textareaRef.current?.focus();
                  })
                }
                disabled={isTranscribing || showLiveStage}
                aria-label={isDictating ? t.stopDictate : t.dictate}
                className={`h-10 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isDictating
                    ? 'bg-red-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : isDictating ? (
                  <Square className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">
                  {isDictating ? t.stopDictate : t.dictate}
                </span>
              </button>

              {!showLiveStage && (
                <button
                  type="button"
                  onClick={onStartLiveVoice}
                  aria-label={
                    lang === 'ar'
                      ? 'الانتقال إلى المحادثة الصوتية المباشرة'
                      : 'Switch to live voice conversation'
                  }
                  className="h-10 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <AudioWaveform className="h-4 w-4" />
                  <span className="hidden sm:inline">{t.modeVoice}</span>
                </button>
              )}

              {isSpeakingAny && !showLiveStage && (
                <button
                  type="button"
                  onClick={onStopAudio}
                  aria-label={t.stopAudio}
                  className="h-10 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span className="hidden sm:inline">{t.stopAudio}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  aria-label={t.stopGenerating}
                  className="h-10 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>{t.stopGenerating}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  aria-label={t.send}
                  className="h-10 w-10 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white inline-flex items-center justify-center hover:opacity-95 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
