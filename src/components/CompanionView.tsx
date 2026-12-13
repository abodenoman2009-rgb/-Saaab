import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowUp,
  AudioWaveform,
  BarChart3,
  BookmarkCheck,
  BookmarkPlus,
  Brain,
  Camera,
  Check,
  ChevronLeft,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Hand,
  History,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  Moon,
  PanelRight,
  Paperclip,
  PhoneOff,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  Sun,
  SwitchCamera,
  UserCircle2,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import {
  formatFileSize,
  MIN_LIVE_VISION_FRAME_INTERVAL_MS,
} from '../../packages/shared/multimodal';
import { stripMarkdownForSpeech } from '../../packages/shared/persona';
import { validatePreviewUrl } from '../../packages/shared/preview';
import type {
  ActiveView,
  CompanionState,
  Message,
  MultimodalTaskMode,
  PendingAttachment,
  ThemeMode,
  UILanguage,
  VoiceType,
} from '../../packages/shared/types';
import { getVoiceCharacter } from '../../packages/shared/voiceProfiles';
import { captureCameraFrameAsJpeg } from '../lib/multimodalClient';
import { CompanionAvatar } from './CompanionAvatar';
import { GlassBottomDock, type DockTab } from './GlassBottomDock';
import { MessageItem } from './MessageItem';
import { SoundwaveBars } from './SoundwaveBars';

type DiscoverSection = 'starters' | 'history' | 'preview';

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
  networkLag?: boolean;
  voiceType?: VoiceType;
  switchingVoiceType?: VoiceType | null;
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
  onSelectView: (view: ActiveView) => void;
  onNewConversation: () => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  pendingAttachments: PendingAttachment[];
  taskMode: MultimodalTaskMode;
  targetLanguage: string;
  isAnalyzingMedia: boolean;
  onFilesSelected: (files: FileList | File[], replaceIndex?: number) => void;
  onRemoveAttachment: (id: string) => void;
  onChangeTaskMode: (mode: MultimodalTaskMode) => void;
  onChangeTargetLanguage: (language: string) => void;
  onDiscussAttachmentVoice: (attachment: PendingAttachment) => void;
  onSendLiveVideoFrame?: (base64Jpeg: string, source?: 'camera' | 'image', force?: boolean) => boolean;
  onReportError?: (message: string) => void;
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
  networkLag = false,
  voiceType = 'female',
  switchingVoiceType = null,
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
  onSelectView,
  onNewConversation,
  onToggleTheme,
  onToggleLang,
  pendingAttachments,
  taskMode,
  targetLanguage,
  isAnalyzingMedia,
  onFilesSelected,
  onRemoveAttachment,
  onChangeTaskMode,
  onChangeTargetLanguage,
  onDiscussAttachmentVoice,
  onSendLiveVideoFrame,
  onReportError,
}: CompanionViewProps) {
  const [dockTab, setDockTab] = useState<DockTab>('chat');
  const [discoverSection, setDiscoverSection] = useState<DiscoverSection>('starters');
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [copiedReply, setCopiedReply] = useState(false);
  const [savedReplyMem, setSavedReplyMem] = useState(false);

  const [previewInput, setPreviewInput] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraBusy, setCameraBusy] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceIndexRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const historyEndRef = useRef<HTMLDivElement | null>(null);

  const isSpeakingAny = companionState === 'speaking' || playingMessageId !== null;
  const isListeningLive = liveActive && companionState === 'listening' && !muted;
  const isLiveSessionOpen =
    liveActive || companionState === 'connecting' || companionState === 'reconnecting';
  const hasComposerContent = draft.trim().length > 0 || pendingAttachments.length > 0;

  const latestAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i];
    }
    return null;
  }, [messages]);

  const latestUser = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i];
    }
    return null;
  }, [messages]);

  const defaultWelcome = useMemo(() => {
    const cleanName = preferredName.trim();
    if (lang === 'ar') {
      return cleanName
        ? `أهلاً بك يا ${cleanName}، أنا بأفضل حال.. كيف يمضي يومك وهل هناك ما يمكنني مساعدتك فيه اليوم؟`
        : 'أنا بأفضل حال، شكراً لسؤالك المتواصل.. كيف يمضي يومك وهل هناك ما يمكنني مساعدتك فيه اليوم؟';
    }
    return cleanName
      ? `Doing great, ${cleanName}. How is your day going, and is there anything I can help you with today?`
      : 'I am doing great, thanks for checking in. How is your day going, and how can I help you today?';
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

  const activeCharacter = getVoiceCharacter(voiceType);
  const isMascVoice = activeCharacter.grammaticalGender === 'masculine';

  const statusHeading = (() => {
    if (switchingVoiceType) return t.switchingVoiceLabel;
    if (isSpeakingAny) {
      return lang === 'ar'
        ? isMascVoice || !liveActive
          ? 'رفيقك يتحدث'
          : 'رفيقتك تتحدث'
        : 'Your companion is speaking';
    }
    if (isDictating) return lang === 'ar' ? 'جارٍ الاستماع لتحويل الصوت…' : 'Listening for dictation…';
    if (isTranscribing) return lang === 'ar' ? 'جارٍ تحويل الصوت إلى نص…' : 'Transcribing voice…';
    if (companionState === 'connecting' || companionState === 'reconnecting') {
      return lang === 'ar' ? 'جارٍ الاتصال…' : 'Connecting…';
    }
    if (isListeningLive) {
      return lang === 'ar'
        ? isMascVoice
          ? 'رفيقك يستمع'
          : 'رفيقتك تستمع'
        : 'Your companion is listening';
    }
    if (liveActive && muted) return lang === 'ar' ? 'الميكروفون مكتوم' : 'Mic muted';
    if (isStreaming || companionState === 'thinking') {
      return lang === 'ar'
        ? isMascVoice
          ? 'رفيقك يفكّر…'
          : 'رفيقتك تفكّر…'
        : 'Thinking…';
    }
    if (companionState === 'error') return lang === 'ar' ? 'تعذّر الاتصال' : 'Connection issue';
    return lang === 'ar' ? 'رفيقك يتحدث' : 'Your Companion Speaks';
  })();

  useEffect(() => {
    if (dockTab === 'discover' && discoverSection === 'history') {
      historyEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [dockTab, discoverSection, messages.length, messages[messages.length - 1]?.content]);

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraBusy(false);
  };

  const startCamera = async (facing: 'environment' | 'user' = cameraFacing) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onReportError?.(
        lang === 'ar'
          ? 'المتصفح الحالي لا يدعم الوصول إلى الكاميرا.'
          : 'Camera access is not supported in this browser.',
      );
      return;
    }
    setCameraBusy(true);
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraFacing(facing);
      setCameraActive(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      onReportError?.(
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? lang === 'ar'
            ? 'لم يُمنح إذن الكاميرا. اسمح بالوصول للكاميرا من المتصفح ثم أعد المحاولة.'
            : 'Camera permission was denied. Please allow camera access and try again.'
          : lang === 'ar'
            ? 'تعذّر تشغيل الكاميرا على هذا الجهاز.'
            : 'Could not start the camera on this device.',
      );
      setCameraActive(false);
    } finally {
      setCameraBusy(false);
    }
  };

  const handleToggleCamera = () => {
    if (cameraActive) {
      stopCamera();
    } else {
      void startCamera(cameraFacing);
    }
  };

  const handleFlipCamera = () => {
    const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
    void startCamera(nextFacing);
  };

  const handleSnapCameraFrame = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const captured = captureCameraFrameAsJpeg(videoEl, 1280, 0.86);
    if (!captured) {
      onReportError?.(
        lang === 'ar'
          ? 'انتظر لحظة حتى تصبح صورة الكاميرا جاهزة ثم حاول مجدداً.'
          : 'Wait a moment for the camera preview to stabilize before snapping.',
      );
      return;
    }
    const byteString = atob(captured.base64Data);
    const bytes = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      bytes[i] = byteString.charCodeAt(i);
    }
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
    const file = new File([bytes], `camera-${stamp}.jpg`, { type: 'image/jpeg' });
    onFilesSelected([file]);
  };

  useEffect(() => {
    if (cameraActive && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  useEffect(() => {
    if (!cameraActive || !liveActive || !onSendLiveVideoFrame) return;
    const sendLatest = () => {
      if (!videoRef.current) return;
      const frame = captureCameraFrameAsJpeg(videoRef.current, 1024, 0.76);
      if (frame) {
        onSendLiveVideoFrame(frame.base64Data, 'camera', false);
      }
    };
    const warmup = window.setTimeout(sendLatest, 350);
    const timer = window.setInterval(sendLatest, MIN_LIVE_VISION_FRAME_INTERVAL_MS);
    return () => {
      window.clearTimeout(warmup);
      window.clearInterval(timer);
    };
  }, [cameraActive, liveActive, onSendLiveVideoFrame]);

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => track.stop());
        cameraStreamRef.current = null;
      }
    };
  }, []);

  const handleSubmitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed && pendingAttachments.length === 0) return;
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
    setDockTab('chat');
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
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

  const openHistoryPanel = () => {
    setDockTab('discover');
    setDiscoverSection('history');
  };

  const primaryMicLabel = isSpeakingAny && liveActive
    ? t.interrupt
    : isLiveSessionOpen
      ? t.endLiveVoice
      : lang === 'ar'
        ? 'تحدث مع رفيقك'
        : 'Talk to companion';

  const latestReplyId = latestAssistant?.id ?? 'welcome-greeting';
  const isPlayingLatest = playingMessageId === latestReplyId;
  const isLoadingLatest = loadingMessageId === latestReplyId;

  const composerBar = (
    <div className="shrink-0 w-full max-w-[540px] mx-auto px-4 pb-2.5 pt-1">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        data-testid="multimodal-file-input"
        accept="image/*,.pdf,.docx,.txt,.md,.markdown,.csv,.json,.xml,.html,.rtf,.log"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            const replaceIdx = replaceIndexRef.current;
            replaceIndexRef.current = null;
            onFilesSelected(files, replaceIdx ?? undefined);
          }
          e.target.value = '';
        }}
      />

      {(cameraActive || pendingAttachments.length > 0) && (
        <div className="mb-2 space-y-2">
          {cameraActive && (
            <div
              data-testid="live-camera-preview"
              className="rafiq-glass rounded-2xl p-2.5 flex items-center gap-3"
            >
              <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-950/70 border border-white/15">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
                <span className="absolute top-1 start-1 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{liveActive ? 'LIVE' : 'CAM'}</span>
                </span>
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[11px] font-medium text-slate-700 dark:text-[#d8e8fb] leading-snug line-clamp-2">
                  {liveActive ? t.cameraLiveBadge : t.cameraNeedsVoiceHint}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSnapCameraFrame}
                    className="h-7 px-2.5 rounded-lg bg-[#3b86e6]/20 hover:bg-[#3b86e6]/30 border border-[#68bdff]/35 text-[11px] font-semibold text-[#1a6fd1] dark:text-[#8fd3ff] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="h-3 w-3" />
                    <span>{t.cameraSnapToChat}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFlipCamera}
                    aria-label={t.cameraFlip}
                    className="h-7 px-2 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 text-[11px] font-medium text-slate-700 dark:text-[#c7d7eb] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <SwitchCamera className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t.cameraFlip}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="stop-camera-btn"
                    onClick={stopCamera}
                    className="h-7 px-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-[11px] font-semibold text-red-700 dark:text-red-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <VideoOff className="h-3 w-3" />
                    <span>{t.cameraStop}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div
              data-testid="attachment-preview-strip"
              className="rafiq-glass rounded-2xl p-2.5 space-y-2"
            >
              <div className="space-y-1.5">
                {pendingAttachments.map((att, idx) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2.5 rounded-xl bg-white/40 dark:bg-white/[0.04] border border-slate-900/10 dark:border-white/10 p-1.5"
                  >
                    {att.kind === 'image' && att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-11 w-11 shrink-0 rounded-lg object-cover border border-white/15"
                      />
                    ) : (
                      <div className="h-11 w-11 shrink-0 rounded-lg bg-[#3b86e6]/18 border border-[#68bdff]/30 grid place-items-center text-[#1d72d8] dark:text-[#78c8ff]">
                        <FileText className="h-5 w-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 dark:text-[#eef5ff] truncate">
                        {att.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#98a6b9]">
                        {formatFileSize(att.sizeBytes, lang)} ·{' '}
                        {isAnalyzingMedia ? t.analyzingMedia : t.privacyMediaHint}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDiscussAttachmentVoice(att)}
                        disabled={isAnalyzingMedia}
                        aria-label={t.shareWithVoice}
                        title={t.shareWithVoice}
                        className="h-8 px-2 rounded-lg bg-[#3b86e6]/18 hover:bg-[#3b86e6]/28 border border-[#68bdff]/35 text-[11px] font-semibold text-[#1a6fd1] dark:text-[#8fd3ff] inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {isAnalyzingMedia ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <AudioWaveform className="h-3 w-3" />
                        )}
                        <span className="hidden sm:inline">{t.shareWithVoice}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          replaceIndexRef.current = idx;
                          fileInputRef.current?.click();
                        }}
                        aria-label={t.replaceFile}
                        title={t.replaceFile}
                        className="h-8 w-8 rounded-lg grid place-items-center text-slate-600 dark:text-[#a8b6cb] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(att.id)}
                        aria-label={t.removeFile}
                        title={t.removeFile}
                        className="h-8 w-8 rounded-lg grid place-items-center text-slate-600 dark:text-[#a8b6cb] hover:text-red-500 dark:hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <select
                  aria-label="Task mode"
                  data-testid="multimodal-task-mode"
                  value={taskMode}
                  onChange={(e) => onChangeTaskMode(e.target.value as MultimodalTaskMode)}
                  className="h-7 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/15 px-2 text-[11px] font-medium text-slate-800 dark:text-[#e6f0fc] focus:outline-none focus:ring-1 focus:ring-[#68bdff] cursor-pointer"
                >
                  <option value="analyze" className="text-slate-900">{t.taskModeAnalyze}</option>
                  <option value="ocr" className="text-slate-900">{t.taskModeOcr}</option>
                  <option value="translate" className="text-slate-900">{t.taskModeTranslate}</option>
                  <option value="solve" className="text-slate-900">{t.taskModeSolve}</option>
                  <option value="summarize" className="text-slate-900">{t.taskModeSummarize}</option>
                </select>

                {taskMode === 'translate' && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#b6c6db]">
                    <span>{t.targetLangLabel}</span>
                    <select
                      aria-label={t.targetLangLabel}
                      data-testid="multimodal-target-language"
                      value={targetLanguage}
                      onChange={(e) => onChangeTargetLanguage(e.target.value)}
                      className="h-7 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/15 px-2 text-[11px] font-medium text-slate-800 dark:text-[#e6f0fc] focus:outline-none focus:ring-1 focus:ring-[#68bdff] cursor-pointer"
                    >
                      <option value="العربية" className="text-slate-900">العربية</option>
                      <option value="English" className="text-slate-900">English</option>
                      <option value="Français" className="text-slate-900">Français</option>
                      <option value="Español" className="text-slate-900">Español</option>
                      <option value="Deutsch" className="text-slate-900">Deutsch</option>
                      <option value="Türkçe" className="text-slate-900">Türkçe</option>
                    </select>
                  </label>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (hasComposerContent) {
            handleSubmitDraft();
          } else if (isStreaming) {
            onStopStreaming();
          } else {
            onToggleDictation((spoken) => {
              setDraft((prev) => (prev ? `${prev} ${spoken}` : spoken));
              inputRef.current?.focus();
            });
          }
        }}
        className="rafiq-glass flex items-center gap-1.5 rounded-full ps-1.5 pe-2.5 py-1.5 transition-colors focus-within:border-[#68bdff]/70"
      >
        <button
          id="rafiq-composer-action-btn"
          type="submit"
          disabled={isTranscribing || isAnalyzingMedia}
          aria-label={
            hasComposerContent
              ? t.send
              : isStreaming
                ? t.stopGenerating
                : isDictating
                  ? t.stopDictate
                  : t.dictate
          }
          className={`h-[38px] w-[38px] shrink-0 rounded-full grid place-items-center transition-all duration-150 hover:scale-[1.04] active:scale-[0.96] disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0d11] ${
            isDictating
              ? 'bg-red-500 text-white hover:bg-red-400'
              : hasComposerContent
                ? 'bg-[#3b86e6] text-white hover:bg-[#4e96f2]'
                : isStreaming
                  ? 'bg-amber-400 text-[#0b0d11]'
                  : 'bg-[#2a3b56] text-[#90ceff] border border-[#68bdff]/35 hover:bg-[#33486a]'
          }`}
        >
          {isTranscribing || isAnalyzingMedia ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin" />
          ) : hasComposerContent ? (
            <ArrowUp className="h-[19px] w-[19px]" />
          ) : isStreaming || isDictating ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Mic className="h-[18px] w-[18px]" />
          )}
        </button>

        <label htmlFor="rafiq-message-input" className="sr-only">
          {lang === 'ar' ? 'الرسالة' : 'Message'}
        </label>
        <input
          id="rafiq-message-input"
          ref={inputRef}
          type="text"
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            isTranscribing
              ? t.transcribing
              : isAnalyzingMedia
                ? t.analyzingMedia
                : lang === 'ar'
                  ? 'أكتب رسالة أو تحدث...'
                  : 'Type a message or speak...'
          }
          autoComplete="off"
          aria-label={lang === 'ar' ? 'الرسالة' : 'Message'}
          className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-[15px] text-slate-900 dark:text-[#eef5ff] placeholder:text-slate-500 dark:placeholder:text-[#a2aab8] focus:outline-none"
        />

        {draft.trim().length > 0 && !isStreaming && !isDictating && (
          <button
            type="button"
            onClick={() =>
              onToggleDictation((spoken) => {
                setDraft((prev) => (prev ? `${prev} ${spoken}` : spoken));
                inputRef.current?.focus();
              })
            }
            disabled={isTranscribing}
            aria-label={t.dictate}
            title={t.dictate}
            className="h-8 w-8 shrink-0 rounded-full text-slate-500 dark:text-[#a8b6cb] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 grid place-items-center transition-colors cursor-pointer"
          >
            <Mic className="h-[16px] w-[16px]" />
          </button>
        )}

        <button
          id="rafiq-attach-btn"
          type="button"
          onClick={() => {
            replaceIndexRef.current = null;
            fileInputRef.current?.click();
          }}
          aria-label={t.attachFile}
          title={t.attachFile}
          className={`h-8 w-8 shrink-0 rounded-full grid place-items-center transition-colors cursor-pointer ${
            pendingAttachments.length > 0
              ? 'text-[#1d72d8] dark:text-[#78c8ff] bg-[#4da8f7]/15'
              : 'text-slate-500 dark:text-[#a8b6cb] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10'
          }`}
        >
          <Paperclip className="h-[16px] w-[16px]" />
        </button>

        <button
          id="rafiq-camera-btn"
          type="button"
          onClick={handleToggleCamera}
          disabled={cameraBusy}
          aria-label={cameraActive ? t.cameraStop : t.cameraStart}
          title={cameraActive ? t.cameraStop : t.cameraStart}
          aria-pressed={cameraActive}
          className={`h-8 w-8 shrink-0 rounded-full grid place-items-center transition-colors cursor-pointer disabled:opacity-50 ${
            cameraActive
              ? 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/18 border border-emerald-400/40'
              : 'text-slate-500 dark:text-[#a8b6cb] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10'
          }`}
        >
          {cameraBusy ? (
            <Loader2 className="h-[16px] w-[16px] animate-spin" />
          ) : (
            <Camera className="h-[16px] w-[16px]" />
          )}
        </button>
      </form>
    </div>
  );

  return (
    <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Subtle luxury room bokeh lights across the stage canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden opacity-75 dark:opacity-100"
      >
        <div className="hidden dark:block absolute -top-16 end-[8%] h-72 w-40 rounded-full bg-[#d8af6d]/12 blur-3xl" />
        <div className="hidden dark:block absolute top-10 start-[7%] h-64 w-48 rounded-full bg-[#87947d]/10 blur-3xl" />
        <div className="hidden dark:block absolute bottom-20 left-1/2 -translate-x-1/2 h-56 w-[460px] rounded-full bg-[#4ca3f5]/10 blur-3xl" />
      </div>

      {/* Floating top utility buttons matching reference corner icons */}
      <div className="relative z-20 shrink-0 w-full max-w-[680px] mx-auto px-4 sm:px-6 pt-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={openHistoryPanel}
          aria-label={lang === 'ar' ? 'سجل المحادثة' : 'Conversation history'}
          title={lang === 'ar' ? 'سجل المحادثة' : 'Conversation history'}
          className={`rafiq-glass-circle h-10 w-10 sm:h-11 sm:w-11 rounded-full grid place-items-center transition-transform hover:scale-[1.04] active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] ${
            dockTab === 'discover' && discoverSection === 'history'
              ? 'text-[#3b86e6] dark:text-[#78c8ff] border-[#68bdff]/60'
              : 'text-slate-700 dark:text-[#eef5ff]'
          }`}
        >
          <History className="h-[19px] w-[19px]" />
        </button>

        {dockTab !== 'chat' && (
          <button
            type="button"
            onClick={() => setDockTab('chat')}
            className="rafiq-glass h-9 px-4 rounded-full text-xs font-semibold text-slate-800 dark:text-[#e5effa] hover:border-[#68bdff]/55 transition-colors cursor-pointer"
          >
            {lang === 'ar' ? 'العودة إلى رفيقك' : 'Back to companion'}
          </button>
        )}

        <button
          type="button"
          onClick={() => onSelectView('voice')}
          aria-label={t.voiceTitle}
          title={t.voiceTitle}
          className="rafiq-glass-circle h-10 w-10 sm:h-11 sm:w-11 rounded-full grid place-items-center text-slate-700 dark:text-[#eef5ff] transition-transform hover:scale-[1.04] active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff]"
        >
          <Settings className="h-[19px] w-[19px]" />
        </button>
      </div>

      {/* Offline, Voice-Switch, Lag & Error Status Banners */}
      {!isOnline && (
        <div
          role="status"
          className="relative z-20 mx-auto mt-1.5 max-w-[480px] w-[calc(100%-2rem)] rounded-2xl border border-amber-400/50 bg-amber-500/15 backdrop-blur-md px-4 py-1.5 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-100"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t.offlineBanner}</span>
        </div>
      )}

      {isOnline && switchingVoiceType && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-switching-indicator"
          className="relative z-20 mx-auto mt-1.5 max-w-[480px] w-[calc(100%-2rem)] rounded-2xl border border-[#68bdff]/45 bg-[#68bdff]/14 backdrop-blur-md px-4 py-1.5 flex items-center justify-center gap-2 text-xs text-sky-900 dark:text-[#cfeaff]"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>{t.switchingVoiceLabel}</span>
        </div>
      )}

      {isOnline && !switchingVoiceType && (liveActive || companionState === 'reconnecting') && networkLag && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-network-lag"
          className="relative z-20 mx-auto mt-1.5 max-w-[480px] w-[calc(100%-2rem)] rounded-2xl border border-[#68bdff]/40 bg-[#68bdff]/12 backdrop-blur-md px-4 py-1.5 flex items-center justify-center gap-2 text-xs text-sky-900 dark:text-[#cfeaff]"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>
            {companionState === 'reconnecting'
              ? lang === 'ar'
                ? 'جارٍ إعادة الاتصال الصوتي…'
                : 'Reconnecting voice…'
              : lang === 'ar'
                ? 'تأخر مؤقت في الشبكة — جارٍ تثبيت الصوت…'
                : 'Network delay — stabilizing audio…'}
          </span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="relative z-20 mx-auto mt-1.5 max-w-[480px] w-[calc(100%-2rem)] rounded-2xl border border-red-400/45 bg-red-500/15 backdrop-blur-md px-4 py-2 flex items-center justify-between gap-3 text-xs text-red-900 dark:text-red-100"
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

      {/* TAB 1: Main Portrait & Interactive Companion Stage */}
      {dockTab === 'chat' && (
        <section
          role="tabpanel"
          id="panel-chat"
          aria-labelledby="dock-tab-chat"
          className="relative z-10 flex-1 min-h-0 flex flex-col"
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-3 pt-1 pb-1 flex flex-col items-center">
            <div className="w-full max-w-[560px] flex flex-col items-center my-auto">
              {/* Primary Visual Anchor: Realistic Portrait inside circular halo */}
              <CompanionAvatar
                state={isStreaming ? 'thinking' : companionState}
                isSpeaking={isSpeakingAny}
                audioLevelRef={audioLevelRef}
                theme={theme}
                onClick={handlePrimaryMicPress}
                ariaLabel={
                  lang === 'ar'
                    ? 'شخصية رفيقك — اضغط للتحدث أو المقاطعة'
                    : 'Your AI companion portrait — click to speak or interrupt'
                }
              />

              {/* Centered sky-blue mic emblem + flanking title soundwaves + Main Headline */}
              <div className="relative -mt-3 sm:-mt-4 w-full max-w-[400px] flex flex-col items-center">
                <div className="relative w-full flex items-center justify-center h-9">
                  <SoundwaveBars
                    state={isStreaming ? 'thinking' : companionState}
                    isSpeaking={isSpeakingAny}
                    audioLevelRef={audioLevelRef}
                    theme={theme}
                    variant="title"
                    className="w-[340px] sm:w-[390px] h-9"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 m-auto h-7 w-7 rounded-full bg-[#5eb8ff]/20 border border-[#72c6ff]/50 grid place-items-center text-[#1d72d8] dark:text-[#86d2ff] shadow-[0_0_16px_rgba(94,186,255,0.45)]"
                  >
                    <Mic className="h-3.5 w-3.5" />
                  </span>
                </div>

                <h1 className="rafiq-status-glow -mt-0.5 text-[27px] sm:text-[32px] font-extrabold tracking-tight text-center leading-tight">
                  {statusHeading}
                </h1>
              </div>

              {/* Glassmorphic Conversation Panel */}
              <div className="rafiq-glass w-[calc(100%-1.5rem)] max-w-[490px] mt-2.5 rounded-[22px] px-4 sm:px-5 py-3.5 text-center transition-all">
                {(liveInputTranscript.trim() || (latestUser?.content && !bubbleOpen)) && (
                  <p className="mb-2 pb-1.5 border-b border-slate-900/10 dark:border-white/10 text-xs text-slate-600 dark:text-[#a8b4c4] line-clamp-1">
                    {liveInputTranscript.trim()
                      ? lang === 'ar'
                        ? `أنت: ${liveInputTranscript.trim()}`
                        : `You: ${liveInputTranscript.trim()}`
                      : lang === 'ar'
                        ? `أنت: ${latestUser!.content}`
                        : `You: ${latestUser!.content}`}
                  </p>
                )}

                {bubbleOpen ? (
                  <div className="max-h-[26vh] overflow-y-auto text-start space-y-3 pe-1">
                    {messages.length > 0 ? (
                      messages.slice(-6).map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-relaxed ${
                            m.role === 'user'
                              ? 'bg-[#3b86e6]/18 border border-[#5eb8ff]/25 text-slate-900 dark:text-[#eef6ff] ms-6'
                              : 'bg-white/45 dark:bg-white/[0.05] border border-slate-900/10 dark:border-white/10 text-slate-900 dark:text-[#f2f6fc] rafiq-prose'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-[#98a6b9]">
                            <span>{m.role === 'user' ? t.youSaid : t.rafiqSpeaking}</span>
                            <span>{m.mode === 'voice' ? t.modeVoice : t.modeText}</span>
                          </div>
                          {m.role === 'assistant' ? (
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                a: ({ href, children }) =>
                                  isSafeLink(href) ? (
                                    <a
                                      href={href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-[#1659ad] dark:text-[#6bc4ff] underline underline-offset-4"
                                    >
                                      {children}
                                    </a>
                                  ) : (
                                    <span>{children}</span>
                                  ),
                              }}
                            >
                              {m.content}
                            </ReactMarkdown>
                          ) : (
                            <>
                              {m.attachments && m.attachments.length > 0 && (
                                <div className="mb-1.5 flex flex-wrap gap-1.5">
                                  {m.attachments.map((att) => (
                                    <span
                                      key={att.id}
                                      className="inline-flex items-center gap-1 rounded-md bg-white/40 dark:bg-white/10 px-2 py-0.5 text-[11px] font-medium"
                                    >
                                      <FileText className="h-3 w-3 shrink-0" />
                                      <span className="max-w-[140px] truncate">{att.name}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                              <p className="whitespace-pre-wrap break-words">{m.content}</p>
                            </>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="text-[15px] leading-[1.7] text-slate-900 dark:text-[#eef5ff] rafiq-prose">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {activeReplyMarkdown}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                ) : (
                  <p
                    data-testid="companion-reply-preview"
                    className="text-[15px] sm:text-[15.5px] leading-[1.7] text-slate-900 dark:text-[#eef4fc] line-clamp-2"
                  >
                    {activeReplyPlain}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => setBubbleOpen((prev) => !prev)}
                  aria-expanded={bubbleOpen}
                  className="mt-2 inline-flex items-center justify-center gap-1 text-[13.5px] font-semibold text-[#1a6fd1] dark:text-[#6cc3ff] hover:opacity-85 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] rounded-md px-2 py-0.5"
                >
                  <span>
                    {bubbleOpen
                      ? lang === 'ar'
                        ? 'إخفاء الرد'
                        : 'Hide reply'
                      : lang === 'ar'
                        ? 'عرض الرد بالكامل'
                        : 'Show full reply'}
                  </span>
                  <ChevronLeft
                    className={`h-4 w-4 transition-transform duration-200 ${
                      bubbleOpen ? '-rotate-90' : ''
                    } ${lang === 'en' ? 'rotate-180' : ''}`}
                  />
                </button>

                {bubbleOpen && !isStreaming && activeReplyPlain.length > 0 && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-900/10 dark:border-white/10 flex flex-wrap items-center justify-center gap-1.5">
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
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-[#dce9f8] hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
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
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-[#dce9f8] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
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
                      className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-[#dce9f8] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {savedReplyMem ? (
                        <BookmarkCheck className="h-3.5 w-3.5 text-[#68bdff]" />
                      ) : (
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      )}
                      <span>{savedReplyMem ? t.savedToMemory : t.saveToMemory}</span>
                    </button>

                    {messages.length > 0 && (
                      <button
                        type="button"
                        onClick={openHistoryPanel}
                        className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[#1a6fd1] dark:text-[#6cc3ff] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'كل المحادثة' : 'Full thread'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Three-Button Voice Deck with Animated Flanking Soundwaves */}
              <div className="relative w-full max-w-[440px] flex items-center justify-center py-4 sm:py-5">
                <SoundwaveBars
                  state={isStreaming ? 'thinking' : companionState}
                  isSpeaking={isSpeakingAny}
                  audioLevelRef={audioLevelRef}
                  theme={theme}
                  variant="deck"
                  className="pointer-events-none absolute inset-0 m-auto w-[340px] sm:w-[420px] h-[76px]"
                />

                <div dir="ltr" className="relative z-10 flex items-center justify-center gap-6 sm:gap-9">
                  <button
                    id="rafiq-keyboard-btn"
                    type="button"
                    onClick={handleFocusKeyboard}
                    aria-label={lang === 'ar' ? 'الكتابة بلوحة المفاتيح' : 'Keyboard input'}
                    className="rafiq-glass-circle h-12 w-12 sm:h-[54px] sm:w-[54px] rounded-full text-slate-700 dark:text-[#eef5ff] grid place-items-center hover:border-[#68bdff]/60 transition-transform hover:scale-[1.04] active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                  >
                    <Keyboard className="h-[21px] w-[21px]" />
                  </button>

                  <button
                    id="rafiq-live-mic-btn"
                    type="button"
                    onClick={handlePrimaryMicPress}
                    aria-label={primaryMicLabel}
                    aria-pressed={isLiveSessionOpen}
                    className={`rafiq-mic-btn h-[78px] w-[78px] sm:h-[88px] sm:w-[88px] rounded-full text-white grid place-items-center transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7bc8ff] focus-visible:ring-offset-4 focus-visible:ring-offset-transparent ${
                      isListeningLive ||
                      isSpeakingAny ||
                      companionState === 'connecting' ||
                      companionState === 'reconnecting'
                        ? 'rafiq-mic-listening'
                        : ''
                    }`}
                  >
                    {companionState === 'connecting' || companionState === 'reconnecting' ? (
                      <Loader2 className="h-8 w-8 animate-spin" />
                    ) : liveActive && companionState === 'speaking' ? (
                      <Hand className="h-8 w-8" />
                    ) : isLiveSessionOpen ? (
                      <PhoneOff className="h-8 w-8" />
                    ) : (
                      <Mic className="h-9 w-9" />
                    )}
                  </button>

                  <button
                    id="rafiq-speaker-toggle"
                    type="button"
                    onClick={onToggleSpeakerMute}
                    aria-label={
                      speakerMuted
                        ? lang === 'ar'
                          ? 'تشغيل الصوت'
                          : 'Unmute audio'
                        : lang === 'ar'
                          ? 'إيقاف الصوت'
                          : 'Mute audio'
                    }
                    aria-pressed={speakerMuted}
                    className={`rafiq-glass-circle h-12 w-12 sm:h-[54px] sm:w-[54px] rounded-full grid place-items-center transition-transform hover:scale-[1.04] active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#68bdff] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
                      speakerMuted
                        ? '!border-amber-400/75 text-amber-600 dark:text-amber-300'
                        : 'text-slate-700 dark:text-[#eef5ff] hover:border-[#68bdff]/60'
                    }`}
                  >
                    {speakerMuted ? (
                      <VolumeX className="h-[21px] w-[21px]" />
                    ) : (
                      <Volume2 className="h-[21px] w-[21px]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Active live-call mute/camera/hangup strip */}
              {liveActive && (
                <div className="-mt-1 mb-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                      muted
                        ? 'border-amber-400 bg-amber-400/15 text-amber-700 dark:text-amber-200'
                        : 'rafiq-glass text-slate-800 dark:text-[#dce9f8] hover:border-[#68bdff]/60'
                    }`}
                  >
                    {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    <span>{muted ? t.unmuteMic : t.muteMic}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleCamera}
                    disabled={cameraBusy}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-50 ${
                      cameraActive
                        ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                        : 'rafiq-glass text-slate-800 dark:text-[#dce9f8] hover:border-[#68bdff]/60'
                    }`}
                  >
                    {cameraActive ? <VideoOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                    <span>{cameraActive ? t.cameraStop : t.cameraStart}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onStopLiveVoice}
                    className="h-8 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border border-red-400/45 bg-red-500/15 text-red-700 dark:text-red-200 hover:bg-red-500/25 transition-colors cursor-pointer"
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

      {/* TAB 2: Discover (Smart Starters + Conversation History + Live Preview) */}
      {dockTab === 'discover' && (
        <section
          role="tabpanel"
          id="panel-discover"
          aria-labelledby="dock-tab-discover"
          className="relative z-10 flex-1 min-h-0 flex flex-col"
        >
          <div className="shrink-0 w-full max-w-[680px] mx-auto px-4 pt-2 pb-2">
            <div className="rafiq-glass grid grid-cols-3 gap-1 p-1 rounded-2xl">
              {(
                [
                  {
                    id: 'starters' as const,
                    label: lang === 'ar' ? 'ابدأ موضوعاً' : 'Starters',
                    icon: Sparkles,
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
                    label: lang === 'ar' ? 'معاينة موقع' : 'Preview',
                    icon: PanelRight,
                  },
                ] as const
              ).map((sub) => {
                const SubIcon = sub.icon;
                const active = discoverSection === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setDiscoverSection(sub.id)}
                    className={`h-9 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#3b86e6] text-white shadow-sm'
                        : 'text-slate-600 dark:text-[#a8b4c4] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <SubIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{sub.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {discoverSection === 'starters' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-3">
              <div className="max-w-[680px] mx-auto space-y-4">
                <div className="text-center space-y-1">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'استكشف قدرات رفيقك' : 'Explore what we can do'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-[#9ea8b8]">
                    {lang === 'ar'
                      ? 'اختر بطاقة للبدء فوراً أو اسأل بأي صياغة عربية أو إنجليزية.'
                      : 'Tap any suggestion to start right away, or write your own prompt.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {t.starters.map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      onClick={() => {
                        setDockTab('chat');
                        onSendMessage(starter.prompt);
                      }}
                      className="rafiq-glass rounded-[20px] p-4 text-start hover:border-[#68bdff]/60 transition-all hover:-translate-y-0.5 cursor-pointer group"
                    >
                      <p className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-[#2f7fe0] dark:group-hover:text-[#7bc8ff] transition-colors">
                        {starter.label}
                      </p>
                      <p className="mt-1.5 text-xs text-slate-600 dark:text-[#9da8b8] leading-relaxed line-clamp-2">
                        {starter.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {discoverSection === 'history' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4">
              <div className="max-w-2xl mx-auto space-y-5">
                {messages.length === 0 ? (
                  <div className="rafiq-glass rounded-[22px] py-12 px-6 text-center space-y-2">
                    <p className="text-base font-bold text-slate-900 dark:text-white">
                      {lang === 'ar' ? 'لا توجد رسائل في هذه الجلسة بعد' : 'No messages in this thread yet'}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-[#98a6b9]">
                      {lang === 'ar'
                        ? 'اكتب رسالة في الأسفل أو عد إلى «محادثة» للتحدث بالصوت مباشرة.'
                        : 'Type below or switch to Chat to talk live with your companion.'}
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className="rafiq-glass rounded-[20px] px-4 py-3.5"
                    >
                      <MessageItem
                        message={msg}
                        t={t}
                        lang={lang}
                        isPlaying={playingMessageId === msg.id}
                        isLoadingAudio={loadingMessageId === msg.id}
                        onSpeak={onSpeakMessage}
                        onSaveMemory={onSaveMemory}
                      />
                    </div>
                  ))
                )}
                {isStreaming && messages[messages.length - 1]?.content === '' && (
                  <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-[#98a6b9]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#68bdff]" />
                    <span>{t.states.thinking}</span>
                  </div>
                )}
                <div ref={historyEndRef} />
              </div>
            </div>
          )}

          {discoverSection === 'preview' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col items-center text-center gap-3">
              <div className="max-w-2xl w-full flex-1 min-h-0 flex flex-col items-center gap-3">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'معاينة موقعك' : 'Preview your site'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-[#98a6b9] max-w-md leading-relaxed">
                  {lang === 'ar'
                    ? 'ضع هنا رابط موقعك أو عرضاً مباشراً (HTTPS) لعرضه بأمان داخل الجلسة.'
                    : 'Enter a secure HTTPS URL to inspect safely alongside your companion.'}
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
                    className="flex-1 min-w-0 bg-transparent px-2 py-1 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-[#98a6b9] focus:outline-none"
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
                      className="h-8 w-8 rounded-full grid place-items-center text-slate-500 dark:text-[#98a6b9] hover:text-white cursor-pointer"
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
                  <div className="w-full flex-1 min-h-[280px] flex flex-col gap-2">
                    <div className="w-full flex-1 min-h-[260px] rounded-[20px] overflow-hidden border border-white/15 bg-white">
                      <iframe
                        src={previewUrl}
                        title={lang === 'ar' ? 'معاينة الموقع' : 'Website preview'}
                        sandbox="allow-scripts allow-forms allow-popups"
                        referrerPolicy="no-referrer"
                        className="w-full h-full border-0"
                      />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#98a6b9] flex items-center justify-center gap-1.5">
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? 'بعض المواقع تمنع عرضها داخل الإطارات المضمّنة لأسباب أمنية.'
                          : 'Some external sites block embedded frame previews.'}
                      </span>
                    </p>
                  </div>
                ) : (
                  <div className="rafiq-glass w-full flex-1 min-h-[190px] max-h-[55%] rounded-[20px] grid place-items-center text-sm text-slate-500 dark:text-[#98a6b9] px-6">
                    {lang === 'ar' ? 'منطقة المعاينة' : 'Preview area'}
                  </div>
                )}
              </div>
            </div>
          )}

          {discoverSection !== 'preview' && composerBar}
        </section>
      )}

      {/* TAB 3: More Hub (Voice, Memory, Usage, Account, Quick Controls) */}
      {dockTab === 'more' && (
        <section
          role="tabpanel"
          id="panel-more"
          aria-labelledby="dock-tab-more"
          className="relative z-10 flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4"
        >
          <div className="max-w-[680px] mx-auto space-y-5">
            <div className="text-center space-y-1">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'الأدوات والإعدادات' : 'Tools & Workspace'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-[#98a6b9]">
                {lang === 'ar'
                  ? 'وصول سريع لجميع صفحات الصوت والذاكرة والاستهلاك والحساب.'
                  : 'Quick access to voice settings, personal memory, usage, and account.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  view: 'voice' as const,
                  title: t.navVoice,
                  desc:
                    lang === 'ar'
                      ? 'اختيار شخصية الصوت (رجل / امرأة / طفل / طفلة) وسرعة الكلام'
                      : 'Voice persona, presets, dialect, and speed tuning',
                  icon: AudioWaveform,
                },
                {
                  view: 'memory' as const,
                  title: t.navMemory,
                  desc:
                    lang === 'ar'
                      ? 'إدارة التفاصيل والملاحظات التي يتذكرها رفيقك'
                      : 'Manage personal details remembered across chats',
                  icon: Brain,
                },
                {
                  view: 'usage' as const,
                  title: t.navUsage,
                  desc:
                    lang === 'ar'
                      ? 'سجل الرموز ودقائق المحادثة الصوتية والتكلفة التقديرية'
                      : 'Tokens, voice minutes, and estimated usage cost',
                  icon: BarChart3,
                },
                {
                  view: 'account' as const,
                  title: t.navAccount,
                  desc:
                    lang === 'ar'
                      ? 'تسجيل الدخول والمزامنة السحابية والخصوصية'
                      : 'Sign in, cloud sync, sessions, and data export',
                  icon: UserCircle2,
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.view}
                    type="button"
                    onClick={() => onSelectView(card.view)}
                    className="rafiq-glass rounded-[20px] p-4 flex items-start gap-3.5 text-start hover:border-[#68bdff]/60 transition-all hover:-translate-y-0.5 cursor-pointer"
                  >
                    <span className="h-10 w-10 rounded-xl bg-[#4da8f7]/18 border border-[#68bdff]/30 text-[#1d72d8] dark:text-[#78c8ff] grid place-items-center shrink-0">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {card.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-[#98a6b9] leading-relaxed">
                        {card.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rafiq-glass rounded-[20px] p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  onNewConversation();
                  setDockTab('chat');
                }}
                className="h-11 px-3 rounded-xl hover:bg-slate-900/5 dark:hover:bg-white/[0.08] text-xs font-semibold text-slate-800 dark:text-[#e8f2ff] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="h-4 w-4 text-[#3b86e6] dark:text-[#68bdff]" />
                <span>{t.newChat}</span>
              </button>

              <button
                type="button"
                onClick={onToggleLang}
                className="h-11 px-3 rounded-xl hover:bg-slate-900/5 dark:hover:bg-white/[0.08] text-xs font-semibold text-slate-800 dark:text-[#e8f2ff] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Globe className="h-4 w-4 text-[#3b86e6] dark:text-[#68bdff]" />
                <span>{lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                className="h-11 px-3 rounded-xl hover:bg-slate-900/5 dark:hover:bg-white/[0.08] text-xs font-semibold text-slate-800 dark:text-[#e8f2ff] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-amber-300" />
                ) : (
                  <Moon className="h-4 w-4 text-[#3b86e6]" />
                )}
                <span>{theme === 'dark' ? t.themeLight : t.themeDark}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Signature Frosted Bottom Navigation Dock */}
      <GlassBottomDock
        lang={lang}
        activeTab={dockTab}
        onSelectTab={setDockTab}
        messageCount={messages.length}
      />
    </div>
  );
}
