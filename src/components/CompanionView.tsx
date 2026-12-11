import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowUp,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronLeft,
  Copy,
  ExternalLink,
  Hand,
  History,
  Keyboard,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PanelRight,
  PhoneOff,
  Square,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import { stripMarkdownForSpeech } from '../../packages/shared/persona';
import { validatePreviewUrl } from '../../packages/shared/preview';
import type { CompanionState, Message, ThemeMode, UILanguage } from '../../packages/shared/types';
import { CompanionAvatar } from './CompanionAvatar';
import { MessageItem } from './MessageItem';

type StageTab = 'chat' | 'history' | 'preview';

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
  speakerMuted: boolean;
  onToggleSpeakerMute: () => void;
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

function isSafeLink(href?: string): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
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
  speakerMuted,
  onToggleSpeakerMute,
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
  const [stageTab, setStageTab] = useState<StageTab>('chat');
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [copiedReply, setCopiedReply] = useState(false);
  const [savedReplyMem, setSavedReplyMem] = useState(false);

  const [previewInput, setPreviewInput] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const historyEndRef = useRef<HTMLDivElement | null>(null);

  const isSpeakingAny = companionState === 'speaking' || playingMessageId !== null;
  const isListeningLive = liveActive && companionState === 'listening' && !muted;
  const isLiveSessionOpen =
    liveActive || companionState === 'connecting' || companionState === 'reconnecting';

  const latestAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i];
    }
    return null;
  }, [messages]);

  const defaultWelcome = useMemo(() => {
    const cleanName = preferredName.trim();
    if (lang === 'ar') {
      return cleanName
        ? `أهلاً بك يا ${cleanName}، كيف يمضي يومك؟ تحدث معي بالصوت أو اكتب ما يدور في ذهنك وسأساعدك بكل سرور.`
        : 'أنا بأفضل حال، يسعدني حديثك. كيف يمضي يومك وهل هناك ما يمكنني مساعدتك فيه اليوم؟';
    }
    return cleanName
      ? `Good to see you, ${cleanName}. Speak directly or type a message whenever you’re ready.`
      : 'Glad you’re here. How is your day going, and how can I help you right now?';
  }, [lang, preferredName]);

  const activeReplyMarkdown = liveOutputTranscript.trim()
    ? liveOutputTranscript.trim()
    : latestAssistant?.content?.trim()
      ? latestAssistant.content
      : isStreaming
        ? lang === 'ar'
          ? 'جارٍ صياغة الرد…'
          : 'Composing a reply…'
        : defaultWelcome;

  const activeReplyPlain = useMemo(
    () => stripMarkdownForSpeech(activeReplyMarkdown),
    [activeReplyMarkdown],
  );

  const statusHeading = (() => {
    if (isSpeakingAny) return lang === 'ar' ? 'رفيقك يتحدث' : 'Rafiq is speaking';
    if (isDictating) return lang === 'ar' ? 'جارٍ الاستماع للإملاء…' : 'Listening to dictation…';
    if (isTranscribing) return lang === 'ar' ? 'جارٍ تحويل الصوت…' : 'Transcribing voice…';
    if (companionState === 'connecting' || companionState === 'reconnecting') {
      return lang === 'ar' ? 'جارٍ الاتصال…' : 'Connecting…';
    }
    if (isListeningLive) return lang === 'ar' ? 'رفيقك يستمع' : 'Rafiq is listening';
    if (liveActive && muted) return lang === 'ar' ? 'الميكروفون مكتوم' : 'Mic muted';
    if (isStreaming || companionState === 'thinking') {
      return lang === 'ar' ? 'رفيقك يفكّر…' : 'Rafiq is thinking…';
    }
    if (companionState === 'error') return lang === 'ar' ? 'تعذّر الاتصال' : 'Connection issue';
    return lang === 'ar' ? 'اضغط للتحدث' : 'Tap to talk';
  })();

  useEffect(() => {
    if (stageTab === 'history') {
      historyEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [stageTab, messages.length, messages[messages.length - 1]?.content]);

  const handleSubmitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    setDraft('');
    onSendMessage(trimmed);
  };

  const handlePrimaryMicPress = () => {
    if (companionState === 'speaking') {
      onInterrupt();
      return;
    }
    if (playingMessageId !== null) {
      onStopAudio();
      onStartLiveVoice();
      return;
    }
    if (isLiveSessionOpen) {
      onStopLiveVoice();
      return;
    }
    onStartLiveVoice();
  };

  const handleFocusKeyboard = () => {
    inputRef.current?.focus();
    inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleCopyLatest = async () => {
    try {
      await navigator.clipboard.writeText(activeReplyMarkdown);
      setCopiedReply(true);
      window.setTimeout(() => setCopiedReply(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleSaveLatestMemory = () => {
    const snippet = activeReplyPlain.replace(/\s+/g, ' ').trim().slice(0, 280);
    if (!snippet) return;
    if (onSaveMemory(snippet)) {
      setSavedReplyMem(true);
      window.setTimeout(() => setSavedReplyMem(false), 2200);
    }
  };

  const handleLoadPreview = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validatePreviewUrl(previewInput, lang);
    if (!res.ok || !res.url) {
      setPreviewError(res.error ?? (lang === 'ar' ? 'رابط غير صالح.' : 'Invalid URL.'));
      return;
    }
    setPreviewError(null);
    setPreviewUrl(res.url);
    setPreviewInput(res.url);
  };

  const primaryMicLabel = isSpeakingAny && liveActive
    ? t.interrupt
    : isLiveSessionOpen
      ? t.endLiveVoice
      : lang === 'ar'
        ? 'تحدث مع رفيق'
        : 'Talk to Rafiq';

  const latestReplyId = latestAssistant?.id ?? 'welcome-greeting';
  const isPlayingLatest = playingMessageId === latestReplyId;
  const isLoadingLatest = loadingMessageId === latestReplyId;

  const composerBar = (
    <div className="shrink-0 w-full max-w-[468px] mx-auto px-5 pb-3.5 pt-1">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (isStreaming) {
            onStopStreaming();
          } else if (draft.trim()) {
            handleSubmitDraft();
          } else {
            onToggleDictation((spoken) => {
              setDraft((prev) => (prev ? `${prev} ${spoken}` : spoken));
              inputRef.current?.focus();
            });
          }
        }}
        className="rafiq-glass flex items-center gap-2.5 rounded-full ps-4 pe-2 py-2 transition-colors focus-within:border-[#5ec8ff]/70"
      >
        <label htmlFor="rafiq-message-input" className="sr-only">
          {lang === 'ar' ? 'الرسالة' : 'Message'}
        </label>
        <input
          id="rafiq-message-input"
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            isTranscribing
              ? t.transcribing
              : lang === 'ar'
                ? 'اكتب رسالة أو تحدث...'
                : 'Type a message or speak...'
          }
          autoComplete="off"
          aria-label={lang === 'ar' ? 'الرسالة' : 'Message'}
          className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-[15.5px] text-[#0b1a2e] dark:text-[#e8f3ff] placeholder:text-slate-500 dark:placeholder:text-[#8fa7c2] focus:outline-none"
        />
        <button
          type="submit"
          disabled={isTranscribing}
          aria-label={
            isStreaming
              ? t.stopGenerating
              : draft.trim()
                ? t.send
                : isDictating
                  ? t.stopDictate
                  : t.dictate
          }
          className={`h-[38px] w-[38px] shrink-0 rounded-full text-white grid place-items-center transition-transform duration-150 hover:scale-[1.04] active:scale-[0.96] disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] focus-visible:ring-offset-2 focus-visible:ring-offset-[#06101e] ${
            isDictating
              ? 'bg-red-500 hover:bg-red-400'
              : isStreaming
                ? 'bg-[#c9a45a] text-[#06101e]'
                : 'bg-[#3b86e6] hover:bg-[#4e96f2]'
          }`}
        >
          {isTranscribing ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin" />
          ) : isStreaming || isDictating ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : draft.trim() ? (
            <ArrowUp className="h-[19px] w-[19px]" />
          ) : (
            <Mic className="h-[19px] w-[19px]" />
          )}
        </button>
      </form>
    </div>
  );

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      {/* Offline & Error Banners */}
      {!isOnline && (
        <div
          role="status"
          className="mx-auto mt-2.5 max-w-[468px] w-[calc(100%-2.5rem)] rounded-2xl border border-[#c9a45a]/50 bg-[#c9a45a]/15 px-4 py-2 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-100"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t.offlineBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="mx-auto mt-2.5 max-w-[468px] w-[calc(100%-2.5rem)] rounded-2xl border border-red-400/45 bg-red-500/15 backdrop-blur-md px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-900 dark:text-red-100"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-300" />
            <span className="break-words">{errorBanner}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {companionState === 'error' && (
              <button
                type="button"
                onClick={onStartLiveVoice}
                className="font-semibold underline underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                {t.retryConnection}
              </button>
            )}
            <button
              type="button"
              onClick={onDismissError}
              aria-label={t.cancel}
              className="p-0.5 opacity-80 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: Signature Voice Companion Stage */}
      {stageTab === 'chat' && (
        <section
          role="tabpanel"
          id="panel-chat"
          aria-labelledby="tab-chat"
          className="flex-1 min-h-0 flex flex-col"
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-2 pt-2 pb-1 flex flex-col items-center">
            <div className="w-full flex flex-col items-center my-auto">
              <CompanionAvatar
                state={isStreaming ? 'thinking' : companionState}
                isSpeaking={isSpeakingAny}
                audioLevelRef={audioLevelRef}
                theme={theme}
                onClick={handlePrimaryMicPress}
                ariaLabel={
                  lang === 'ar'
                    ? 'شخصية الرفيق — اضغط للتحدث أو المقاطعة'
                    : 'Companion avatar — click to speak or interrupt'
                }
              />

              <h1 className="rafiq-status-glow mt-1 relative z-20 text-[26px] sm:text-[29px] font-extrabold tracking-tight text-center leading-snug">
                {statusHeading}
              </h1>

              {/* Frosted-glass expandable reply bubble */}
              <div className="rafiq-glass w-[calc(100%-2.5rem)] max-w-[440px] mt-3 rounded-[18px] px-[18px] py-3.5 text-center transition-all">
                {liveInputTranscript.trim() && (
                  <p className="mb-2 pb-2 border-b border-[#78b4e6]/20 text-xs text-slate-600 dark:text-[#8fa7c2] line-clamp-1">
                    {lang === 'ar' ? `أنت: ${liveInputTranscript}` : `You: ${liveInputTranscript}`}
                  </p>
                )}

                {bubbleOpen ? (
                  <div className="max-h-[28vh] overflow-y-auto text-start text-[15.5px] leading-[1.7] text-[#0b1a2e] dark:text-[#e8f3ff] rafiq-prose">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ href, children }) =>
                          isSafeLink(href) ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#1659ad] dark:text-[#5ec8ff] underline underline-offset-4"
                            >
                              {children}
                            </a>
                          ) : (
                            <span>{children}</span>
                          ),
                      }}
                    >
                      {activeReplyMarkdown}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <p
                    data-testid="companion-reply-preview"
                    className="text-[15.5px] sm:text-[16px] leading-[1.7] text-[#0b1a2e] dark:text-[#e8f3ff] line-clamp-2"
                  >
                    {activeReplyPlain}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => setBubbleOpen((prev) => !prev)}
                  aria-expanded={bubbleOpen}
                  className="mt-2 inline-flex items-center justify-center gap-1 text-[14px] font-medium text-[#1a6fd1] dark:text-[#5ec8ff] hover:opacity-85 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] rounded-md px-1.5"
                >
                  <ChevronLeft
                    className={`h-4 w-4 transition-transform duration-200 ${
                      bubbleOpen ? '-rotate-90' : ''
                    } ${lang === 'en' ? 'rotate-180' : ''}`}
                  />
                  <span>
                    {bubbleOpen
                      ? lang === 'ar'
                        ? 'إخفاء الرد'
                        : 'Hide reply'
                      : lang === 'ar'
                        ? 'عرض الرد بالكامل'
                        : 'Show full reply'}
                  </span>
                </button>

                {bubbleOpen && !isStreaming && activeReplyPlain.length > 0 && (
                  <div className="mt-2.5 pt-2.5 border-t border-[#78b4e6]/20 flex flex-wrap items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSpeakMessage(activeReplyMarkdown, latestReplyId)}
                      disabled={speakerMuted}
                      title={
                        speakerMuted
                          ? lang === 'ar'
                            ? 'ألغِ كتم الصوت أولاً'
                            : 'Unmute speaker first'
                          : undefined
                      }
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[#0b1a2e] dark:text-[#cfe6fa] hover:bg-[#5ec8ff]/15 disabled:opacity-40 cursor-pointer"
                    >
                      {isLoadingLatest ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isPlayingLatest ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isLoadingLatest
                          ? t.loadingVoice
                          : isPlayingLatest
                            ? t.stopAudio
                            : t.listen}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyLatest}
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[#0b1a2e] dark:text-[#cfe6fa] hover:bg-[#5ec8ff]/15 cursor-pointer"
                    >
                      {copiedReply ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedReply ? t.copied : t.copy}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSaveLatestMemory}
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[#0b1a2e] dark:text-[#cfe6fa] hover:bg-[#5ec8ff]/15 cursor-pointer"
                    >
                      {savedReplyMem ? (
                        <BookmarkCheck className="h-3.5 w-3.5 text-[#5ec8ff]" />
                      ) : (
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      )}
                      <span>{savedReplyMem ? t.savedToMemory : t.saveToMemory}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Three-button centered voice deck */}
              <div className="flex items-center justify-center gap-[18px] py-6 sm:py-7">
                <button
                  type="button"
                  onClick={handleFocusKeyboard}
                  aria-label={lang === 'ar' ? 'لوحة المفاتيح' : 'Keyboard input'}
                  className="rafiq-glass h-[54px] w-[54px] rounded-full text-[#153c6c] dark:text-[#cfe6fa] grid place-items-center hover:border-[#5ec8ff]/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                >
                  <Keyboard className="h-6 w-6" />
                </button>

                <button
                  type="button"
                  onClick={handlePrimaryMicPress}
                  aria-label={primaryMicLabel}
                  aria-pressed={isLiveSessionOpen}
                  className={`rafiq-mic-btn h-[92px] w-[92px] sm:h-[96px] sm:w-[96px] rounded-full border-0 text-white grid place-items-center transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] focus-visible:ring-offset-4 focus-visible:ring-offset-transparent ${
                    isListeningLive || companionState === 'connecting' || companionState === 'reconnecting'
                      ? 'rafiq-mic-listening'
                      : ''
                  }`}
                >
                  {companionState === 'connecting' || companionState === 'reconnecting' ? (
                    <Loader2 className="h-9 w-9 animate-spin" />
                  ) : liveActive && companionState === 'speaking' ? (
                    <Hand className="h-9 w-9" />
                  ) : isLiveSessionOpen ? (
                    <PhoneOff className="h-9 w-9" />
                  ) : (
                    <Mic className="h-10 w-10" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onToggleSpeakerMute}
                  aria-label={
                    speakerMuted
                      ? lang === 'ar'
                        ? 'إلغاء كتم الصوت'
                        : 'Unmute speaker'
                      : lang === 'ar'
                        ? 'كتم الصوت'
                        : 'Mute speaker'
                  }
                  aria-pressed={speakerMuted}
                  className={`rafiq-glass h-[54px] w-[54px] rounded-full grid place-items-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
                    speakerMuted
                      ? '!border-[#c9a45a] text-[#b48935] dark:text-[#c9a45a]'
                      : 'text-[#153c6c] dark:text-[#cfe6fa] hover:border-[#5ec8ff]/60'
                  }`}
                >
                  {speakerMuted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
                </button>
              </div>

              {/* Quiet live-call mic mute control when connected */}
              {liveActive && (
                <div className="-mt-2 mb-2 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                      muted
                        ? 'border-[#c9a45a] bg-[#c9a45a]/15 text-[#c9a45a]'
                        : 'border-[#78b4e6]/30 bg-[#1e3452]/50 text-[#cfe6fa] hover:border-[#5ec8ff]/60'
                    }`}
                  >
                    {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    <span>{muted ? t.unmuteMic : t.muteMic}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStopLiveVoice}
                    className="h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border border-red-400/40 bg-red-500/15 text-red-700 dark:text-red-200 hover:bg-red-500/25 transition-colors cursor-pointer"
                  >
                    <PhoneOff className="h-3.5 w-3.5" />
                    <span>{t.endLiveVoice}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {composerBar}
        </section>
      )}

      {/* TAB 2: Full Unified Conversation Transcript */}
      {stageTab === 'history' && (
        <section
          role="tabpanel"
          id="panel-history"
          aria-labelledby="tab-history"
          className="flex-1 min-h-0 flex flex-col"
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="max-w-2xl mx-auto space-y-6">
              {messages.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <p className="text-lg font-bold text-[#0b1a2e] dark:text-[#e8f3ff]">
                    {lang === 'ar' ? 'لا توجد رسائل في هذه الجلسة بعد' : 'No messages in this thread yet'}
                  </p>
                  <p className="text-sm text-slate-600 dark:text-[#8fa7c2]">
                    {lang === 'ar'
                      ? 'ابدأ بالكتابة أدناه أو ارجع لتبويب «دردشة» للتحدث مع رفيق بالصوت مباشرة.'
                      : 'Write a message below or switch to Chat to speak with Rafiq live.'}
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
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
                ))
              )}
              {isStreaming && messages[messages.length - 1]?.content === '' && (
                <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-[#8fa7c2]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#5ec8ff]" />
                  <span>{t.states.thinking}</span>
                </div>
              )}
              <div ref={historyEndRef} />
            </div>
          </div>

          {composerBar}
        </section>
      )}

      {/* TAB 3: Sandboxed Live Website Preview */}
      {stageTab === 'preview' && (
        <section
          role="tabpanel"
          id="panel-preview"
          aria-labelledby="tab-preview"
          className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-6 flex flex-col items-center text-center gap-3.5"
        >
          <div className="max-w-2xl w-full flex-1 min-h-0 flex flex-col items-center gap-3.5">
            <h2 className="text-2xl font-bold text-[#0b1a2e] dark:text-[#e8f3ff]">
              {lang === 'ar' ? 'معاينة موقعك' : 'Preview your site'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-[#8fa7c2] max-w-md leading-relaxed">
              {lang === 'ar'
                ? 'ضع هنا رابط موقعك أو عرضاً مباشراً (HTTPS) ليراه الزائر بجانب المحادثة.'
                : 'Enter a secure HTTPS website URL or live demo to preview alongside your conversation.'}
            </p>

            <form
              onSubmit={handleLoadPreview}
              noValidate
              className="rafiq-glass w-full max-w-lg flex items-center gap-2 rounded-full ps-4 pe-1.5 py-1.5"
            >
              <label htmlFor="rafiq-preview-url" className="sr-only">
                {lang === 'ar' ? 'رابط الموقع' : 'Website URL'}
              </label>
              <input
                id="rafiq-preview-url"
                type="url"
                dir="ltr"
                value={previewInput}
                onChange={(e) => setPreviewInput(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 min-w-0 bg-transparent px-2 py-1 text-sm text-[#0b1a2e] dark:text-[#e8f3ff] placeholder:text-slate-500 dark:placeholder:text-[#8fa7c2] focus:outline-none"
              />
              {previewUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewUrl(null);
                    setPreviewInput('');
                    setPreviewError(null);
                  }}
                  aria-label={lang === 'ar' ? 'مسح المعاينة' : 'Clear preview'}
                  className="h-8 w-8 rounded-full grid place-items-center text-slate-500 dark:text-[#8fa7c2] hover:text-[#e8f3ff] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="submit"
                className="h-8 px-4 rounded-full bg-[#3b86e6] hover:bg-[#4e96f2] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {lang === 'ar' ? 'عرض' : 'Load'}
              </button>
            </form>

            {previewError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                {previewError}
              </p>
            )}

            {previewUrl ? (
              <div className="w-full flex-1 min-h-[300px] flex flex-col gap-2">
                <div className="w-full flex-1 min-h-[280px] rounded-[20px] overflow-hidden border border-[#78b4e6]/30 bg-white">
                  <iframe
                    src={previewUrl}
                    title={lang === 'ar' ? 'معاينة الموقع' : 'Website preview'}
                    sandbox="allow-scripts allow-forms allow-popups"
                    referrerPolicy="no-referrer"
                    className="w-full h-full border-0"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8fa7c2] flex items-center justify-center gap-1.5">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {lang === 'ar'
                      ? 'بعض المواقع تمنع عرضها داخل الإطارات المضمّنة لأسباب أمنية.'
                      : 'Some external websites block embedded frame previews for security.'}
                  </span>
                </p>
              </div>
            ) : (
              <div className="w-full flex-1 min-h-[220px] max-h-[55%] rounded-[20px] border border-dashed border-[#2f7fe0]/35 dark:border-[#78b4e6]/30 grid place-items-center text-[15px] text-slate-500 dark:text-[#8fa7c2] px-6">
                {lang === 'ar' ? 'منطقة المعاينة' : 'Preview area'}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Signature Bottom Tab Bar with glowing top indicator */}
      <nav
        role="tablist"
        aria-label={lang === 'ar' ? 'أوضاع العرض' : 'View modes'}
        className="shrink-0 flex border-t border-[#2f7fe0]/20 dark:border-[#78b4e6]/28 bg-white/75 dark:bg-[#06101e]/75 backdrop-blur-md"
      >
        {(
          [
            {
              id: 'chat' as const,
              label: lang === 'ar' ? 'دردشة' : 'Chat',
              icon: MessageSquare,
            },
            {
              id: 'history' as const,
              label:
                messages.length > 0
                  ? `${lang === 'ar' ? 'السجل' : 'History'} (${messages.length})`
                  : lang === 'ar'
                    ? 'السجل'
                    : 'History',
              icon: History,
            },
            {
              id: 'preview' as const,
              label: lang === 'ar' ? 'معاينة' : 'Preview',
              icon: PanelRight,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const selected = stageTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              onClick={() => setStageTab(tab.id)}
              className={`flex-1 py-3.5 -mt-px border-t-[3px] text-[15px] sm:text-[16px] font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] focus-visible:ring-inset ${
                selected
                  ? 'border-t-[#2f7fe0] dark:border-t-[#5ec8ff] text-[#0b1a2e] dark:text-white'
                  : 'border-t-transparent text-slate-500 dark:text-[#8fa7c2] hover:text-[#0b1a2e] dark:hover:text-[#e8f3ff]'
              }`}
            >
              <Icon className="h-[19px] w-[19px] shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
