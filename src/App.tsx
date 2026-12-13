import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Globe, Menu, Moon, Sun } from 'lucide-react';
import { TRANSLATIONS } from '../packages/shared/i18n';
import { extractKeywords } from '../packages/shared/memorySearch';
import {
  containsSensitiveInfo,
  detectLanguage,
  estimateTokensRough,
  mergeConversationMode,
  normalizeConversationTitle,
  stripMarkdownForSpeech,
} from '../packages/shared/persona';
import { INITIAL_AUTH_STATE, reduceAuthState } from '../packages/shared/state';
import { mergeMessagesByIdAsc, type SyncStatus } from '../packages/shared/sync';
import {
  CURATED_VOICES,
  type ActiveView,
  type ApiUsageEntry,
  type AttachmentKind,
  type AttachmentSummary,
  type Conversation,
  type MemoryCategory,
  type MemoryItem,
  type Message,
  type MultimodalTaskMode,
  type PendingAttachment,
  type ThemeMode,
  type UILanguage,
  type UserSettings,
  type VoicePreset,
  type VoiceType,
} from '../packages/shared/types';
import { MAX_ATTACHMENTS_PER_MESSAGE } from '../packages/shared/multimodal';
import { getVoiceCharacter } from '../packages/shared/voiceProfiles';
import { AccountView } from './components/AccountView';
import { CompanionView } from './components/CompanionView';
import { MemoryView } from './components/MemoryView';
import { Sidebar } from './components/Sidebar';
import { UsageView } from './components/UsageView';
import { VoiceSettingsView } from './components/VoiceSettingsView';
import { useVoiceEngine } from './hooks/useVoiceEngine';
import {
  extractMemoriesFromChat,
  fetchVoiceCatalog,
  inspectMultimodalForVoice,
  streamChatReply,
  type UsagePayload,
} from './lib/api';
import {
  prepareImageForLiveVision,
  preparePendingAttachment,
  revokePendingAttachmentUrls,
  toWireAttachment,
} from './lib/multimodalClient';
import {
  auth,
  firebaseAuthActions,
  mapFirestoreSyncError,
  testFirestoreConnection,
} from './lib/firebase';
import {
  clearGuestWorkspace,
  cloudRepo,
  createGuestWorkspace,
  generateSafeId,
  hydrateCloudWorkspace,
  loadCloudMessages,
  loadGuestWorkspace,
  saveChildPitchEnabled,
  saveGuestWorkspace,
  saveSelectedVoiceId,
  saveSelectedVoiceType,
  subscribeCloudMessages,
  subscribeCloudWorkspace,
  syncLocalWorkspaceToCloud,
  type WorkspaceSnapshot,
} from './lib/storage';

export default function App() {
  const [authState, dispatchAuth] = useReducer(reduceAuthState, INITIAL_AUTH_STATE);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => loadGuestWorkspace());
  const [activeView, setActiveView] = useState<ActiveView>('companion');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [voices, setVoices] = useState<VoicePreset[]>(CURATED_VOICES);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cloudReadyUid, setCloudReadyUid] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [taskMode, setTaskMode] = useState<MultimodalTaskMode>('analyze');
  const [targetLanguage, setTargetLanguage] = useState('English');
  const [isAnalyzingMedia, setIsAnalyzingMedia] = useState(false);

  const pendingAttachmentsRef = useRef<PendingAttachment[]>(pendingAttachments);
  pendingAttachmentsRef.current = pendingAttachments;
  const queuedVoiceMediaRef = useRef<{
    label: string;
    kind: AttachmentKind;
    extractedText?: string;
    userQuestion?: string;
    imageBase64Jpeg?: string;
  } | null>(null);
  const speakerMutedRef = useRef(speakerMuted);
  speakerMutedRef.current = speakerMuted;
  const streamAbortRef = useRef<AbortController | null>(null);
  const streamRequestIdRef = useRef(0);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const activeConvIdRef = useRef(activeConversationId);
  activeConvIdRef.current = activeConversationId;
  const authRef = useRef(authState);
  authRef.current = authState;

  const isCloudWritable =
    authState.status === 'authenticated' && Boolean(authState.uid) && authState.emailVerified;
  const isCloudWritableRef = useRef(isCloudWritable);
  isCloudWritableRef.current = isCloudWritable;

  const lang: UILanguage = workspace.profile.uiLanguage;
  const theme: ThemeMode = workspace.profile.theme;
  const t = TRANSLATIONS[lang];

  // Sync HTML dir, lang, and Tailwind v4 dark class
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.classList.toggle('dark', theme === 'dark');
  }, [lang, theme]);

  // Persist guest workspace cleanly to localStorage
  useEffect(() => {
    if (authState.status === 'guest' || (authState.status === 'authenticated' && !authState.emailVerified)) {
      saveGuestWorkspace(workspace);
    }
  }, [authState.status, authState.emailVerified, workspace]);

  const markCloudSynced = useCallback(() => {
    setSyncStatus('synced');
    setSyncError(null);
    setLastSyncedAt(new Date().toISOString());
  }, []);

  const reportCloudWriteError = useCallback((error: unknown) => {
    const uiLang = workspaceRef.current.profile.uiLanguage;
    setSyncStatus('error');
    setSyncError(mapFirestoreSyncError(error, uiLang));
  }, []);

  // Load voice catalog & verify Firestore connectivity once
  useEffect(() => {
    void testFirestoreConnection();
    fetchVoiceCatalog()
      .then((list) => {
        if (list.length > 0) setVoices(list);
      })
      .catch(() => {
        // curated male voices already populated
      });
  }, []);

  const runCloudHydration = useCallback(
    async (
      user: { uid: string; email: string | null; displayName: string | null; emailVerified: boolean },
      options?: { preserveActive?: boolean; pushCurrentWorkspace?: boolean },
    ) => {
      setSyncStatus('syncing');
      setSyncError(null);
      setSyncNotice(null);
      const uiLang = workspaceRef.current.profile.uiLanguage;
      try {
        const { snapshot: cloudSnapshot, isNewAccount } = await hydrateCloudWorkspace({
          uid: user.uid,
          email: user.email ?? '',
          displayName: user.displayName ?? '',
          emailVerified: user.emailVerified,
          fallbackTheme: workspaceRef.current.profile.theme,
          fallbackLang: uiLang,
        });

        let finalSnapshot = cloudSnapshot;
        if (user.emailVerified) {
          const guestSnapshot = loadGuestWorkspace();
          const localSource = options?.pushCurrentWorkspace ? workspaceRef.current : guestSnapshot;
          const migration = await syncLocalWorkspaceToCloud({
            uid: user.uid,
            local: localSource,
            cloud: cloudSnapshot,
            isNewAccount,
          });
          finalSnapshot = {
            ...migration.merged,
            messagesByConv: options?.preserveActive
              ? { ...workspaceRef.current.messagesByConv, ...migration.merged.messagesByConv }
              : migration.merged.messagesByConv,
          };

          if (migration.uploadedConversations > 0 || migration.uploadedMemories > 0) {
            setSyncNotice(
              uiLang === 'ar'
                ? `تمت مزامنة ${migration.uploadedConversations} محادثة و${migration.uploadedMemories} ذكرى محلية مع حسابك السحابي.`
                : `Synced ${migration.uploadedConversations} local conversation(s) and ${migration.uploadedMemories} memory item(s) to your account.`,
            );
          }

          if (!migration.hadErrors) {
            clearGuestWorkspace();
            markCloudSynced();
          } else {
            setSyncStatus('error');
            setSyncError(
              uiLang === 'ar'
                ? 'تم تحميل حسابك، لكن تعذّر رفع بعض العناصر المحلية. اضغط على «مزامنة الآن» لإعادة المحاولة.'
                : 'Your account loaded, but some local items could not be uploaded yet. Tap Sync now to retry.',
            );
          }
          setCloudReadyUid(user.uid);
        } else {
          setSyncStatus('idle');
          setCloudReadyUid(null);
        }

        setWorkspace(finalSnapshot);
        if (!options?.preserveActive) {
          setActiveConversationId(null);
        }
        dispatchAuth({ type: 'PROFILE_HYDRATED', displayName: finalSnapshot.profile.displayName });
      } catch (error) {
        const message = mapFirestoreSyncError(error, uiLang);
        setSyncStatus('error');
        setSyncError(message);
        // Never sign out on transient profile/Firestore hydration errors
        dispatchAuth({
          type: 'PROFILE_HYDRATION_FAILED',
          message,
        });
      }
    },
    [markCloudSynced],
  );

  // Network presence listener with automatic sync recovery when back online
  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      if (auth.currentUser && auth.currentUser.emailVerified) {
        void runCloudHydration(auth.currentUser, {
          preserveActive: true,
          pushCurrentWorkspace: true,
        });
      }
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [runCloudHydration]);

  // Firebase Auth listener (stable, single subscription)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setCloudReadyUid(null);
        setSyncStatus('idle');
        setSyncError(null);
        setSyncNotice(null);
        setLastSyncedAt(null);
        dispatchAuth({ type: 'AUTH_SIGNED_OUT' });
        setWorkspace(loadGuestWorkspace());
        setActiveConversationId(null);
        return;
      }
      dispatchAuth({
        type: 'AUTH_SIGNED_IN',
        uid: user.uid,
        email: user.email,
        displayName: user.displayName ?? '',
        emailVerified: user.emailVerified,
      });
      void runCloudHydration(user);
    });
    return unsubscribe;
  }, [runCloudHydration]);

  // Bounded live cross-device sync for conversations, memories, and preferences
  useEffect(() => {
    if (!isCloudWritable || !authState.uid || cloudReadyUid !== authState.uid) return;
    return subscribeCloudWorkspace(authState.uid, {
      onConversations: (conversations) => {
        setWorkspace((prev) => ({ ...prev, conversations }));
      },
      onMemories: (memories) => {
        setWorkspace((prev) => ({ ...prev, memories }));
      },
      onSettings: (settings) => {
        setWorkspace((prev) => ({ ...prev, settings }));
      },
      onSynced: markCloudSynced,
      onError: reportCloudWriteError,
    });
  }, [authState.uid, cloudReadyUid, isCloudWritable, markCloudSynced, reportCloudWriteError]);

  // Bounded live sync for the active conversation while not streaming locally
  useEffect(() => {
    if (!isCloudWritable || !authState.uid || cloudReadyUid !== authState.uid) return;
    if (!activeConversationId || isStreaming) return;
    const convId = activeConversationId;
    return subscribeCloudMessages(authState.uid, convId, {
      onMessages: (cloudMsgs) => {
        setWorkspace((prev) => ({
          ...prev,
          messagesByConv: {
            ...prev.messagesByConv,
            [convId]: mergeMessagesByIdAsc(cloudMsgs, prev.messagesByConv[convId] ?? [], 200),
          },
        }));
      },
      onError: reportCloudWriteError,
    });
  }, [activeConversationId, authState.uid, cloudReadyUid, isCloudWritable, isStreaming, reportCloudWriteError]);

  // Lazy-load cloud conversation messages when selected
  const handleSelectConversation = useCallback(async (conversationId: string) => {
    setActiveConversationId(conversationId);
    setErrorBanner(null);
    const uid = authRef.current.uid;
    if (
      authRef.current.status === 'authenticated' &&
      uid &&
      !workspaceRef.current.messagesByConv[conversationId]
    ) {
      try {
        const loaded = await loadCloudMessages(uid, conversationId);
        setWorkspace((prev) => ({
          ...prev,
          messagesByConv: { ...prev.messagesByConv, [conversationId]: loaded },
        }));
      } catch {
        setErrorBanner(
          workspaceRef.current.profile.uiLanguage === 'ar'
            ? 'تعذّر تحميل رسائل هذه المحادثة.'
            : 'Could not load messages for this conversation.',
        );
      }
    }
  }, []);

  const recordUsage = useCallback((payload: UsagePayload) => {
    const ownerId = isCloudWritableRef.current && authRef.current.uid ? authRef.current.uid : 'guest';
    const entry: ApiUsageEntry = {
      id: generateSafeId(),
      userId: ownerId,
      ...payload,
      createdAt: new Date().toISOString(),
    };
    setWorkspace((prev) => ({
      ...prev,
      usage: [entry, ...prev.usage].slice(0, 120),
    }));
    if (isCloudWritableRef.current && authRef.current.uid) {
      void cloudRepo.addUsage(authRef.current.uid, entry).then(markCloudSynced).catch(reportCloudWriteError);
    }
  }, [markCloudSynced, reportCloudWriteError]);

  const ensureConversation = useCallback(
    async (seedText: string, mode: 'text' | 'voice'): Promise<Conversation> => {
      const currentId = activeConvIdRef.current;
      const existing = currentId
        ? workspaceRef.current.conversations.find((c) => c.id === currentId)
        : undefined;
      if (existing) return existing;

      const ownerId =
        isCloudWritableRef.current && authRef.current.uid ? authRef.current.uid : 'guest';
      const now = new Date().toISOString();
      const conv: Conversation = {
        id: generateSafeId(),
        userId: ownerId,
        title: normalizeConversationTitle(seedText, workspaceRef.current.profile.uiLanguage),
        lastMessagePreview: seedText.replace(/\s+/g, ' ').trim().slice(0, 140),
        lastMode: mode,
        messageCount: 0,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({
        ...prev,
        conversations: [conv, ...prev.conversations],
        messagesByConv: { ...prev.messagesByConv, [conv.id]: [] },
      }));
      setActiveConversationId(conv.id);
      activeConvIdRef.current = conv.id;

      if (isCloudWritableRef.current && authRef.current.uid) {
        await cloudRepo.createConversation(authRef.current.uid, conv).then(markCloudSynced).catch(reportCloudWriteError);
      }
      return conv;
    },
    [markCloudSynced, reportCloudWriteError],
  );

  // Commit spoken turns from Gemini Live directly into the active unified conversation
  const handleLiveTurnCommitted = useCallback(
    async (turn: { userText: string; assistantText: string; voiceId: string }) => {
      const seed = turn.userText || turn.assistantText;
      if (!seed) return;
      const conv = await ensureConversation(seed, 'voice');
      const ownerId =
        isCloudWritableRef.current && authRef.current.uid ? authRef.current.uid : 'guest';
      const now = new Date().toISOString();
      const additions: Message[] = [];

      if (turn.userText) {
        additions.push({
          id: generateSafeId(),
          userId: ownerId,
          conversationId: conv.id,
          role: 'user',
          content: turn.userText,
          mode: 'voice',
          language: detectLanguage(turn.userText, 'ar'),
          tokenCount: estimateTokensRough(turn.userText),
          createdAt: now,
        });
      }
      if (turn.assistantText) {
        additions.push({
          id: generateSafeId(),
          userId: ownerId,
          conversationId: conv.id,
          role: 'assistant',
          content: turn.assistantText,
          mode: 'voice',
          language: detectLanguage(turn.assistantText, 'ar'),
          voiceId: turn.voiceId,
          tokenCount: estimateTokensRough(turn.assistantText),
          createdAt: new Date(Date.now() + 5).toISOString(),
        });
      }

      if (additions.length === 0) return;

      const latestPreview = additions[additions.length - 1].content
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);
      let updatedCount = conv.messageCount + additions.length;
      let updatedMode = mergeConversationMode(conv.lastMode, 'voice', conv.messageCount);

      setWorkspace((prev) => {
        const prevList = prev.messagesByConv[conv.id] ?? [];
        const nextList = [...prevList, ...additions];
        updatedCount = nextList.length;
        const found = prev.conversations.find((c) => c.id === conv.id);
        updatedMode = mergeConversationMode(found?.lastMode ?? null, 'voice', prevList.length);
        const nextConvs = prev.conversations
          .map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  lastMessagePreview: latestPreview,
                  lastMode: updatedMode,
                  messageCount: updatedCount,
                  updatedAt: now,
                }
              : c,
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return {
          ...prev,
          conversations: nextConvs,
          messagesByConv: { ...prev.messagesByConv, [conv.id]: nextList },
        };
      });

      if (isCloudWritableRef.current && authRef.current.uid) {
        const uid = authRef.current.uid;
        for (const m of additions) {
          await cloudRepo.addMessage(uid, m).catch(reportCloudWriteError);
        }
        await cloudRepo
          .updateConversation(uid, conv.id, {
            lastMessagePreview: latestPreview,
            lastMode: updatedMode,
            messageCount: updatedCount,
          })
          .then(markCloudSynced)
          .catch(reportCloudWriteError);
      }
    },
    [ensureConversation, markCloudSynced, reportCloudWriteError],
  );

  const handleLiveSessionEnded = useCallback(
    (summary: {
      durationSec: number;
      turnCount: number;
      interruptionsCount: number;
      voiceId: string;
      usage: UsagePayload;
    }) => {
      recordUsage(summary.usage);
      const cid = activeConvIdRef.current;
      if (isCloudWritableRef.current && authRef.current.uid && cid) {
        const uid = authRef.current.uid;
        const now = new Date().toISOString();
        void cloudRepo
          .logVoiceSession(uid, {
            id: generateSafeId(),
            userId: uid,
            conversationId: cid,
            voiceId: summary.voiceId,
            provider: 'gemini-live',
            status: 'ended',
            durationSec: summary.durationSec,
            interruptionsCount: summary.interruptionsCount,
            turnCount: summary.turnCount,
            startedAt: now,
            updatedAt: now,
          })
          .catch(() => {});
      }
    },
    [recordUsage],
  );

  const effectiveVoiceSettings = useMemo(
    () => ({
      ...workspace.settings,
      volume: speakerMuted ? 0 : workspace.settings.volume,
    }),
    [workspace.settings, speakerMuted],
  );

  const handleVoiceChangedByAssistant = useCallback(
    (voiceType: VoiceType, voiceId: string) => {
      saveSelectedVoiceType(voiceType);
      saveSelectedVoiceId(voiceId);
      setWorkspace((prev) => {
        const next: UserSettings = {
          ...prev.settings,
          voiceType,
          voiceId,
          updatedAt: new Date().toISOString(),
        };
        if (isCloudWritableRef.current && authRef.current.uid) {
          void cloudRepo
            .saveSettings(authRef.current.uid, next)
            .then(markCloudSynced)
            .catch(reportCloudWriteError);
        }
        return { ...prev, settings: next };
      });
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const handleBargeInInterrupted = useCallback(() => {
    streamRequestIdRef.current += 1;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setIsStreaming(false);
  }, []);

  const voice = useVoiceEngine({
    settings: effectiveVoiceSettings,
    onLiveTurnCommitted: handleLiveTurnCommitted,
    onLiveSessionEnded: handleLiveSessionEnded,
    onVoiceChangedByAssistant: handleVoiceChangedByAssistant,
    onBargeInInterrupted: handleBargeInInterrupted,
    onUsageRecorded: recordUsage,
    onError: (msg) => setErrorBanner(msg),
  });

  const activeMessages = useMemo(
    () => (activeConversationId ? workspace.messagesByConv[activeConversationId] ?? [] : []),
    [activeConversationId, workspace.messagesByConv],
  );

  const handleAddMemory = useCallback(
    (content: string, category: MemoryCategory, source: MemoryItem['source'] = 'manual') => {
      const trimmed = content.trim();
      if (containsSensitiveInfo(trimmed)) {
        setErrorBanner(TRANSLATIONS[workspaceRef.current.profile.uiLanguage].sensitiveBlocked);
        return { ok: false, reason: TRANSLATIONS[workspaceRef.current.profile.uiLanguage].sensitiveBlocked };
      }
      const ownerId =
        isCloudWritableRef.current && authRef.current.uid ? authRef.current.uid : 'guest';
      const now = new Date().toISOString();
      const item: MemoryItem = {
        id: generateSafeId(),
        userId: ownerId,
        category,
        content: trimmed.slice(0, 600),
        source,
        pinned: category === 'identity',
        keywords: extractKeywords(trimmed, 10),
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({
        ...prev,
        memories: [item, ...prev.memories],
      }));
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.addMemory(authRef.current.uid, item).then(markCloudSynced).catch(reportCloudWriteError);
      }
      return { ok: true };
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const clearPendingAttachments = useCallback(() => {
    setPendingAttachments((prev) => {
      revokePendingAttachmentUrls(prev);
      return [];
    });
  }, []);

  useEffect(() => {
    return () => {
      revokePendingAttachmentUrls(pendingAttachmentsRef.current);
    };
  }, []);

  // Automatically push queued attachment context once Live Voice finishes connecting
  useEffect(() => {
    if (!voice.liveActive || !queuedVoiceMediaRef.current) return;
    const queued = queuedVoiceMediaRef.current;
    queuedVoiceMediaRef.current = null;
    voice.sendLiveMediaContext(queued);
  }, [voice, voice.liveActive]);

  const handleFilesSelected = useCallback(
    async (files: FileList | File[], replaceIndex?: number) => {
      const incoming = Array.from(files);
      if (incoming.length === 0) return;
      setErrorBanner(null);

      const uiLang = workspaceRef.current.profile.uiLanguage;
      const current = pendingAttachmentsRef.current;

      if (typeof replaceIndex === 'number' && replaceIndex >= 0 && replaceIndex < current.length) {
        const res = await preparePendingAttachment(incoming[0], uiLang, generateSafeId());
        if (!res.ok) {
          setErrorBanner(res.error);
          return;
        }
        setPendingAttachments((prev) => {
          const next = [...prev];
          const replaced = next[replaceIndex];
          if (replaced) revokePendingAttachmentUrls([replaced]);
          next[replaceIndex] = res.attachment;
          return next;
        });
        return;
      }

      const availableSlots = Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - current.length);
      if (availableSlots === 0) {
        setErrorBanner(
          uiLang === 'ar'
            ? `يمكنك إرفاق ${MAX_ATTACHMENTS_PER_MESSAGE} ملفات بحد أقصى في الرسالة الواحدة.`
            : `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`,
        );
        return;
      }

      const accepted: PendingAttachment[] = [];
      for (const file of incoming.slice(0, availableSlots)) {
        const res = await preparePendingAttachment(file, uiLang, generateSafeId());
        if (!res.ok) {
          setErrorBanner(res.error);
        } else {
          accepted.push(res.attachment);
        }
      }
      if (accepted.length > 0) {
        setPendingAttachments((prev) => [...prev, ...accepted].slice(0, MAX_ATTACHMENTS_PER_MESSAGE));
      }
    },
    [],
  );

  const handleRemoveAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => {
      const removed = prev.filter((item) => item.id === id);
      if (removed.length > 0) revokePendingAttachmentUrls(removed);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const buildVoiceMediaPayload = useCallback(
    async (attachment: PendingAttachment, userQuestion?: string) => {
      if (attachment.kind === 'image') {
        const frame = await prepareImageForLiveVision(attachment, 1024);
        return {
          label: attachment.name,
          kind: 'image' as const,
          userQuestion,
          imageBase64Jpeg: frame.base64Jpeg,
        };
      }
      const inspected = await inspectMultimodalForVoice(toWireAttachment(attachment));
      if (inspected.usage) {
        recordUsage(inspected.usage);
      }
      return {
        label: inspected.name,
        kind: inspected.kind,
        extractedText: inspected.extractedText,
        userQuestion,
      };
    },
    [recordUsage],
  );

  const handleDiscussAttachmentVoice = useCallback(
    async (attachment: PendingAttachment) => {
      setErrorBanner(null);
      if (!navigator.onLine) {
        setErrorBanner(t.offlineBanner);
        return;
      }
      setIsAnalyzingMedia(true);
      try {
        const payload = await buildVoiceMediaPayload(attachment);
        if (voice.liveActive) {
          voice.sendLiveMediaContext(payload);
        } else {
          queuedVoiceMediaRef.current = payload;
          void voice.startLiveVoice({
            preferredName: workspaceRef.current.profile.preferredName,
            memories: workspaceRef.current.memories,
            recentMessages: (activeConvIdRef.current
              ? workspaceRef.current.messagesByConv[activeConvIdRef.current] ?? []
              : []
            ).slice(-8),
          });
        }
        handleRemoveAttachment(attachment.id);
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'تعذّر تجهيز المرفق للجلسة الصوتية.',
        );
      } finally {
        setIsAnalyzingMedia(false);
      }
    },
    [buildVoiceMediaPayload, handleRemoveAttachment, t.offlineBanner, voice],
  );

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      const currentAttachments = pendingAttachmentsRef.current;
      if (!text && currentAttachments.length === 0) return;
      setErrorBanner(null);

      // Forward text (or attached media + text) straight into active Live session mid-call
      if (voice.liveActive) {
        if (currentAttachments.length > 0) {
          if (!navigator.onLine) {
            setErrorBanner(t.offlineBanner);
            return;
          }
          setIsAnalyzingMedia(true);
          try {
            const first = currentAttachments[0];
            const payload = await buildVoiceMediaPayload(first, text);
            voice.sendLiveMediaContext(payload);
            clearPendingAttachments();
          } catch (err) {
            setErrorBanner(
              err instanceof Error ? err.message : 'تعذّر إرسال المرفق إلى الجلسة الصوتية.',
            );
          } finally {
            setIsAnalyzingMedia(false);
          }
          return;
        }
        if (text && voice.sendLiveText(text)) {
          return;
        }
      }

      // Cancel any earlier streaming reply or TTS playback immediately when interrupted with a new request
      const wasStreamingInterrupted = Boolean(streamAbortRef.current);
      if (streamAbortRef.current) {
        streamRequestIdRef.current += 1;
        streamAbortRef.current.abort();
        streamAbortRef.current = null;
      }

      if (!navigator.onLine) {
        setErrorBanner(t.offlineBanner);
        return;
      }

      const wireAttachments = currentAttachments.map(toWireAttachment);
      const attachmentSummaries: AttachmentSummary[] | undefined =
        currentAttachments.length > 0
          ? currentAttachments.map((a) => ({
              id: a.id,
              name: a.name,
              mimeType: a.mimeType,
              sizeBytes: a.sizeBytes,
              kind: a.kind,
            }))
          : undefined;
      const displayContent =
        text ||
        (currentAttachments.length === 1
          ? `[${currentAttachments[0].kind === 'image' ? 'صورة' : 'ملف'}: ${currentAttachments[0].name}]`
          : `[مرفقات: ${currentAttachments.map((a) => a.name).join('، ')}]`);

      if (currentAttachments.length > 0) {
        clearPendingAttachments();
      }

      voice.stopTtsPlayback();
      const conv = await ensureConversation(displayContent, 'text');
      const ownerId =
        isCloudWritableRef.current && authRef.current.uid ? authRef.current.uid : 'guest';
      const rawPriorMessages = workspaceRef.current.messagesByConv[conv.id] ?? [];
      let completedHistory = rawPriorMessages.filter(
        (m) => m.content.trim().length > 0 && !m.streaming,
      );
      if (wasStreamingInterrupted) {
        // When the previous request was cut short mid-generation, stop history at the last
        // completed assistant reply so the model answers only the new interrupting prompt.
        const lastCompletedAssistantIdx = completedHistory.map((m) => m.role).lastIndexOf('assistant');
        completedHistory =
          lastCompletedAssistantIdx >= 0
            ? completedHistory.slice(0, lastCompletedAssistantIdx + 1)
            : [];
      }
      const priorMessages = completedHistory;

      const userMsg: Message = {
        id: generateSafeId(),
        userId: ownerId,
        conversationId: conv.id,
        role: 'user',
        content: displayContent,
        mode: 'text',
        language: detectLanguage(displayContent, 'ar'),
        tokenCount: estimateTokensRough(displayContent),
        createdAt: new Date().toISOString(),
        ...(attachmentSummaries ? { attachments: attachmentSummaries } : {}),
      };

      const assistantId = generateSafeId();
      const assistantDraft: Message = {
        id: assistantId,
        userId: ownerId,
        conversationId: conv.id,
        role: 'assistant',
        content: '',
        mode: 'text',
        language: detectLanguage(displayContent, 'ar'),
        tokenCount: 0,
        createdAt: new Date(Date.now() + 5).toISOString(),
        streaming: true,
      };

      const nextMode = mergeConversationMode(conv.lastMode, 'text', priorMessages.length);
      setWorkspace((prev) => {
        const cleanedPrev = (prev.messagesByConv[conv.id] ?? []).filter(
          (m) => !(m.streaming && m.content.trim().length === 0),
        );
        return {
          ...prev,
          conversations: prev.conversations
            .map((c) =>
              c.id === conv.id
                ? {
                    ...c,
                    lastMessagePreview: displayContent.slice(0, 140),
                    lastMode: nextMode,
                    messageCount: cleanedPrev.length + 1,
                    updatedAt: userMsg.createdAt,
                  }
                : c,
            )
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          messagesByConv: {
            ...prev.messagesByConv,
            [conv.id]: [...cleanedPrev, userMsg, assistantDraft],
          },
        };
      });

      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.addMessage(authRef.current.uid, userMsg).catch(reportCloudWriteError);
      }

      const myStreamId = ++streamRequestIdRef.current;
      const abort = new AbortController();
      streamAbortRef.current = abort;
      setIsStreaming(true);
      if (wireAttachments.length > 0) setIsAnalyzingMedia(true);
      voice.setCompanionState('thinking');

      let accumulated = '';
      try {
        const s = workspaceRef.current.settings;
        const result = await streamChatReply({
          message: text,
          attachments: wireAttachments,
          taskMode,
          targetLanguage,
          history: priorMessages.slice(-28),
          memories: s.memoryEnabled ? workspaceRef.current.memories : [],
          preferredName: workspaceRef.current.profile.preferredName,
          languageMode: s.languageMode,
          arabicDialect: s.arabicDialect,
          toneStyle: s.toneStyle,
          thinkingMode: s.thinkingMode,
          voiceType: s.voiceType,
          signal: abort.signal,
          onDelta: (delta) => {
            if (myStreamId !== streamRequestIdRef.current || abort.signal.aborted) return;
            accumulated += delta;
            const snapshotText = accumulated;
            setWorkspace((prev) => ({
              ...prev,
              messagesByConv: {
                ...prev.messagesByConv,
                [conv.id]: (prev.messagesByConv[conv.id] ?? []).map((m) =>
                  m.id === assistantId ? { ...m, content: snapshotText } : m,
                ),
              },
            }));
          },
        });

        if (myStreamId !== streamRequestIdRef.current || abort.signal.aborted) {
          return;
        }

        const finalText = (result.text || accumulated).trim();
        const finalTokens = result.usage?.outputTokens || estimateTokensRough(finalText);
        const finalAssistant: Message = {
          ...assistantDraft,
          content: finalText,
          language: detectLanguage(finalText, 'ar'),
          tokenCount: finalTokens,
          streaming: false,
        };

        setWorkspace((prev) => {
          const list = (prev.messagesByConv[conv.id] ?? [])
            .map((m) => (m.id === assistantId ? finalAssistant : m))
            .filter((m) => m.content.length > 0);
          return {
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === conv.id
                ? {
                    ...c,
                    lastMessagePreview: finalText.replace(/\s+/g, ' ').slice(0, 140) || c.lastMessagePreview,
                    lastMode: nextMode,
                    messageCount: list.length,
                    updatedAt: new Date().toISOString(),
                  }
                : c,
            ),
            messagesByConv: { ...prev.messagesByConv, [conv.id]: list },
          };
        });

        if (result.usage) {
          recordUsage(result.usage);
        }

        if (isCloudWritableRef.current && authRef.current.uid && finalText) {
          const uid = authRef.current.uid;
          await cloudRepo.addMessage(uid, finalAssistant).catch(reportCloudWriteError);
          await cloudRepo
            .updateConversation(uid, conv.id, {
              lastMessagePreview: finalText.replace(/\s+/g, ' ').slice(0, 140),
              lastMode: nextMode,
              messageCount: priorMessages.length + 2,
            })
            .then(markCloudSynced)
            .catch(reportCloudWriteError);
        }

        if (
          workspaceRef.current.settings.autoSpeakReplies &&
          !speakerMutedRef.current &&
          finalText &&
          !abort.signal.aborted &&
          myStreamId === streamRequestIdRef.current
        ) {
          void voice.speakText(finalText, assistantId);
        } else if (myStreamId === streamRequestIdRef.current) {
          voice.setCompanionState('idle');
        }
      } catch (err) {
        const wasAborted = abort.signal.aborted;
        const partial = accumulated.trim();
        setWorkspace((prev) => {
          const list = (prev.messagesByConv[conv.id] ?? [])
            .map((m) => (m.id === assistantId ? { ...m, content: partial, streaming: false } : m))
            .filter((m) => m.id !== assistantId || m.content.length > 0);
          return {
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === conv.id ? { ...c, messageCount: list.length } : c,
            ),
            messagesByConv: { ...prev.messagesByConv, [conv.id]: list },
          };
        });
        if (myStreamId === streamRequestIdRef.current) {
          if (!wasAborted) {
            setErrorBanner(
              err instanceof Error ? err.message : 'تعذّر توليد الرد. يرجى المحاولة مرة أخرى.',
            );
            voice.setCompanionState('error');
          } else {
            voice.setCompanionState('idle');
          }
        }
      } finally {
        if (myStreamId === streamRequestIdRef.current) {
          streamAbortRef.current = null;
          setIsStreaming(false);
          setIsAnalyzingMedia(false);
        }
      }
    },
    [
      buildVoiceMediaPayload,
      clearPendingAttachments,
      ensureConversation,
      markCloudSynced,
      recordUsage,
      reportCloudWriteError,
      t.offlineBanner,
      targetLanguage,
      taskMode,
      voice,
    ],
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      const previousVoiceId = workspaceRef.current.settings.voiceId;
      const previousVoiceType = workspaceRef.current.settings.voiceType;
      if (patch.voiceId) {
        saveSelectedVoiceId(patch.voiceId);
      }
      if (patch.voiceType) {
        saveSelectedVoiceType(patch.voiceType);
      }
      if (typeof patch.childPitchEnabled === 'boolean') {
        saveChildPitchEnabled(patch.childPitchEnabled);
      }
      setWorkspace((prev) => {
        const next: UserSettings = {
          ...prev.settings,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        if (isCloudWritableRef.current && authRef.current.uid) {
          void cloudRepo.saveSettings(authRef.current.uid, next).then(markCloudSynced).catch(reportCloudWriteError);
        }
        return { ...prev, settings: next };
      });
      const nextVoiceId = patch.voiceId ?? previousVoiceId;
      const nextVoiceType = patch.voiceType ?? previousVoiceType;
      if (nextVoiceId !== previousVoiceId || nextVoiceType !== previousVoiceType) {
        const isLive =
          voice.liveActive ||
          voice.companionState === 'connecting' ||
          voice.companionState === 'reconnecting';
        if (isLive) {
          const snap = workspaceRef.current;
          const cid = activeConvIdRef.current;
          const recent = cid ? (snap.messagesByConv[cid] ?? []).slice(-10) : [];
          voice.switchLiveVoice(
            nextVoiceId,
            {
              preferredName: snap.profile.preferredName,
              memories: snap.memories,
              recentMessages: recent,
            },
            nextVoiceType,
          );
        } else if (voice.playingMessageId?.startsWith('preview-')) {
          voice.stopTtsPlayback();
        }
      }
    },
    [markCloudSynced, reportCloudWriteError, voice],
  );

  const handleUpdateProfile = useCallback(
    (patch: Partial<{ preferredName: string; theme: ThemeMode; uiLanguage: UILanguage }>) => {
      const currentProfile = workspaceRef.current.profile;
      setWorkspace((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...patch, updatedAt: new Date().toISOString() },
      }));
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo
          .updateProfile(authRef.current.uid, patch, currentProfile)
          .then(markCloudSynced)
          .catch(reportCloudWriteError);
      }
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const handleRenameConversation = useCallback(
    (id: string, title: string) => {
      const cleaned = normalizeConversationTitle(title, workspaceRef.current.profile.uiLanguage);
      setWorkspace((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === id ? { ...c, title: cleaned, updatedAt: new Date().toISOString() } : c,
        ),
      }));
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo
          .updateConversation(authRef.current.uid, id, { title: cleaned })
          .then(markCloudSynced)
          .catch(reportCloudWriteError);
      }
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const handleDeleteConversation = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const nextMsgs = { ...prev.messagesByConv };
        delete nextMsgs[id];
        return {
          ...prev,
          conversations: prev.conversations.filter((c) => c.id !== id),
          messagesByConv: nextMsgs,
        };
      });
      if (activeConvIdRef.current === id) {
        setActiveConversationId(null);
      }
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.deleteConversation(authRef.current.uid, id).then(markCloudSynced).catch(reportCloudWriteError);
      }
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const handleToggleMemoryPin = useCallback(
    (id: string) => {
      const target = workspaceRef.current.memories.find((m) => m.id === id);
      if (!target) return;
      const nextPinned = !target.pinned;
      setWorkspace((prev) => ({
        ...prev,
        memories: prev.memories.map((m) =>
          m.id === id ? { ...m, pinned: nextPinned, updatedAt: new Date().toISOString() } : m,
        ),
      }));
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo
          .toggleMemoryPin(authRef.current.uid, id, nextPinned)
          .then(markCloudSynced)
          .catch(reportCloudWriteError);
      }
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const handleDeleteMemory = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        memories: prev.memories.filter((m) => m.id !== id),
      }));
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.deleteMemory(authRef.current.uid, id).then(markCloudSynced).catch(reportCloudWriteError);
      }
    },
    [markCloudSynced, reportCloudWriteError],
  );

  const handleExtractFromActiveChat = useCallback(async (): Promise<number> => {
    if (activeMessages.length === 0) return 0;
    const existing = workspaceRef.current.memories.map((m) => m.content);
    const res = await extractMemoriesFromChat(activeMessages, existing);
    if (res.usage) recordUsage(res.usage);
    let added = 0;
    for (const item of res.items) {
      const outcome = handleAddMemory(item.content, item.category, 'conversation');
      if (outcome.ok) added += 1;
    }
    return added;
  }, [activeMessages, handleAddMemory, recordUsage]);

  const handlePreviewVoice = useCallback(
    (voiceId: string, voiceType?: VoiceType) => {
      const targetType = voiceType ?? workspaceRef.current.settings.voiceType;
      const profile = getVoiceCharacter(targetType);
      const sample = lang === 'ar' ? profile.previewSampleAr : profile.previewSampleEn;
      void voice.speakText(sample, `preview-${voiceId}`, voiceId, targetType);
    },
    [lang, voice],
  );

  const handleExportData = useCallback(() => {
    const blob = new Blob([JSON.stringify(workspaceRef.current, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `rafiq-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  const activeTitle = (() => {
    if (activeView === 'companion') {
      const conv = activeConversationId
        ? workspace.conversations.find((c) => c.id === activeConversationId)
        : null;
      return conv ? conv.title : t.brand;
    }
    if (activeView === 'memory') return t.navMemory;
    if (activeView === 'voice') return t.navVoice;
    if (activeView === 'usage') return t.navUsage;
    return t.navAccount;
  })();

  return (
    <div className="min-h-dvh h-dvh flex rafiq-stage-bg text-[#0b1a2e] dark:text-[#e8f3ff] overflow-hidden">
      <Sidebar
        t={t}
        lang={lang}
        openMobile={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        activeView={activeView}
        onSelectView={setActiveView}
        conversations={workspace.conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        onNewConversation={() => {
          voice.stopTtsPlayback();
          if (voice.liveActive) voice.stopLiveVoice();
          streamAbortRef.current?.abort();
          setActiveConversationId(null);
          setErrorBanner(null);
        }}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        authState={authState}
        preferredName={workspace.profile.preferredName}
        syncStatus={syncStatus}
      />

      <div className="flex-1 min-w-0 flex flex-col h-dvh">
        {/* Clean compact top bar (52px height) */}
        <header className="h-[52px] shrink-0 px-4 sm:px-6 border-b border-slate-200/80 dark:border-white/[0.08] bg-white/70 dark:bg-[#0b0d11]/70 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t.openMenu}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] shrink-0 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            {activeView !== 'companion' && (
              <button
                type="button"
                onClick={() => setActiveView('companion')}
                className="h-8 px-2.5 rounded-lg text-xs font-semibold text-[#1a6fd1] dark:text-[#6cc3ff] hover:bg-slate-200/60 dark:hover:bg-white/[0.08] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? '← المحادثة' : '← Chat'}
              </button>
            )}
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
              {activeTitle}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleUpdateProfile({ uiLanguage: lang === 'ar' ? 'en' : 'ar' })}
              aria-label={lang === 'ar' ? 'Switch interface to English' : 'تبديل الواجهة إلى العربية'}
              className="h-9 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{t.toggleLang}</span>
            </button>
            <button
              type="button"
              onClick={() => handleUpdateProfile({ theme: theme === 'dark' ? 'light' : 'dark' })}
              aria-label={t.toggleTheme}
              className="h-9 w-9 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 flex flex-col">
          {activeView === 'companion' && (
            <CompanionView
              t={t}
              lang={lang}
              theme={theme}
              preferredName={workspace.profile.preferredName}
              messages={activeMessages}
              companionState={isStreaming ? 'thinking' : voice.companionState}
              audioLevelRef={voice.audioLevelRef}
              liveActive={voice.liveActive}
              muted={voice.muted}
              onToggleMute={() => voice.setMuted((m) => !m)}
              speakerMuted={speakerMuted}
              onToggleSpeakerMute={() =>
                setSpeakerMuted((prev) => {
                  const next = !prev;
                  if (next) voice.stopTtsPlayback();
                  return next;
                })
              }
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              isStreaming={isStreaming}
              isDictating={voice.isDictating}
              isTranscribing={voice.isTranscribing}
              playingMessageId={voice.playingMessageId}
              loadingMessageId={voice.loadingMessageId}
              isOnline={isOnline}
              networkLag={voice.networkLag}
              voiceType={workspace.settings.voiceType}
              switchingVoiceType={voice.switchingVoiceType}
              errorBanner={errorBanner}
              onDismissError={() => setErrorBanner(null)}
              onSendMessage={handleSendMessage}
              onStopStreaming={() => streamAbortRef.current?.abort()}
              onStartLiveVoice={() => {
                setErrorBanner(null);
                void voice.startLiveVoice({
                  preferredName: workspace.profile.preferredName,
                  memories: workspace.memories,
                  recentMessages: activeMessages.slice(-8),
                });
              }}
              onStopLiveVoice={voice.stopLiveVoice}
              onInterrupt={voice.interruptAssistant}
              onSpeakMessage={(text, id) => void voice.speakText(text, id)}
              onStopAudio={voice.stopTtsPlayback}
              onToggleDictation={(cb) => void voice.toggleDictation(cb)}
              onSaveMemory={(snippet) =>
                handleAddMemory(stripMarkdownForSpeech(snippet), 'fact', 'assistant').ok
              }
              onSelectView={setActiveView}
              onNewConversation={() => {
                voice.stopTtsPlayback();
                if (voice.liveActive) voice.stopLiveVoice();
                streamAbortRef.current?.abort();
                setActiveConversationId(null);
                setErrorBanner(null);
              }}
              onToggleTheme={() =>
                handleUpdateProfile({ theme: theme === 'dark' ? 'light' : 'dark' })
              }
              onToggleLang={() =>
                handleUpdateProfile({ uiLanguage: lang === 'ar' ? 'en' : 'ar' })
              }
              pendingAttachments={pendingAttachments}
              taskMode={taskMode}
              targetLanguage={targetLanguage}
              isAnalyzingMedia={isAnalyzingMedia}
              onFilesSelected={(files, replaceIndex) => void handleFilesSelected(files, replaceIndex)}
              onRemoveAttachment={handleRemoveAttachment}
              onChangeTaskMode={setTaskMode}
              onChangeTargetLanguage={setTargetLanguage}
              onDiscussAttachmentVoice={(att) => void handleDiscussAttachmentVoice(att)}
              onSendLiveVideoFrame={voice.sendLiveVideoFrame}
              onReportError={(msg) => setErrorBanner(msg)}
            />
          )}

          {activeView === 'memory' && (
            <MemoryView
              t={t}
              lang={lang}
              memories={workspace.memories}
              memoryEnabled={workspace.settings.memoryEnabled}
              onToggleMemoryEnabled={(enabled) => handleUpdateSettings({ memoryEnabled: enabled })}
              onAddMemory={(c, cat) => handleAddMemory(c, cat, 'manual')}
              onTogglePin={handleToggleMemoryPin}
              onDeleteMemory={handleDeleteMemory}
              canExtract={activeMessages.length >= 2}
              onExtractFromActiveChat={handleExtractFromActiveChat}
            />
          )}

          {activeView === 'voice' && (
            <VoiceSettingsView
              t={t}
              lang={lang}
              settings={workspace.settings}
              voices={voices}
              onUpdateSettings={handleUpdateSettings}
              playingId={voice.playingMessageId}
              loadingId={voice.loadingMessageId}
              onPreviewVoice={handlePreviewVoice}
            />
          )}

          {activeView === 'usage' && (
            <UsageView
              t={t}
              lang={lang}
              usage={workspace.usage}
              onClearUsage={() => {
                setWorkspace((prev) => ({ ...prev, usage: [] }));
                if (isCloudWritable && authState.uid) {
                  void cloudRepo.clearCollection(authState.uid, 'apiUsage').catch(() => {});
                }
              }}
            />
          )}

          {activeView === 'account' && (
            <AccountView
              t={t}
              lang={lang}
              theme={theme}
              authState={authState}
              syncStatus={syncStatus}
              syncError={syncError}
              syncNotice={syncNotice}
              lastSyncedAt={lastSyncedAt}
              preferredName={workspace.profile.preferredName}
              sessions={workspace.sessions}
              onSavePreferredName={(name) => handleUpdateProfile({ preferredName: name })}
              onChangeTheme={(nextTheme) => handleUpdateProfile({ theme: nextTheme })}
              onChangeLang={(nextLang) => handleUpdateProfile({ uiLanguage: nextLang })}
              onRetryHydration={() => {
                if (auth.currentUser) {
                  void runCloudHydration(auth.currentUser, {
                    preserveActive: true,
                    pushCurrentWorkspace: true,
                  });
                }
              }}
              onRefreshVerification={async () => {
                const refreshed = await firebaseAuthActions.reloadCurrentUser();
                if (!refreshed) return false;
                if (refreshed.emailVerified) {
                  dispatchAuth({
                    type: 'AUTH_SIGNED_IN',
                    uid: refreshed.uid,
                    email: refreshed.email,
                    displayName: refreshed.displayName ?? '',
                    emailVerified: true,
                  });
                  await runCloudHydration(refreshed, {
                    preserveActive: true,
                    pushCurrentWorkspace: false,
                  });
                  return true;
                }
                return false;
              }}
              onSignOut={async () => {
                voice.stopLiveVoice();
                voice.stopTtsPlayback();
                await firebaseAuthActions.logOut();
              }}
              onSignOutAll={async () => {
                if (isCloudWritable && authState.uid) {
                  await cloudRepo.revokeAllSessions(authState.uid, workspace.sessions).catch(() => {});
                }
                voice.stopLiveVoice();
                voice.stopTtsPlayback();
                await firebaseAuthActions.logOut();
              }}
              onExportData={handleExportData}
              onClearChats={async () => {
                const ids = workspace.conversations.map((c) => c.id);
                setWorkspace((prev) => ({ ...prev, conversations: [], messagesByConv: {} }));
                setActiveConversationId(null);
                if (isCloudWritable && authState.uid) {
                  for (const cid of ids) {
                    await cloudRepo.deleteConversation(authState.uid, cid);
                  }
                }
              }}
              onClearMemories={async () => {
                setWorkspace((prev) => ({ ...prev, memories: [] }));
                if (isCloudWritable && authState.uid) {
                  await cloudRepo.clearCollection(authState.uid, 'memories');
                }
              }}
              onDeleteAccount={async () => {
                const uid = authState.uid;
                const ids = workspace.conversations.map((c) => c.id);
                if (uid && authState.emailVerified) {
                  await cloudRepo.deleteAllUserData(uid, ids);
                }
                await firebaseAuthActions.deleteCurrentUser();
                setWorkspace(createGuestWorkspace());
                setActiveConversationId(null);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
