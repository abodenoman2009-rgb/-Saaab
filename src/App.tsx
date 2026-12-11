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
import {
  CURATED_MALE_VOICES,
  type ActiveView,
  type ApiUsageEntry,
  type Conversation,
  type MemoryCategory,
  type MemoryItem,
  type Message,
  type ThemeMode,
  type UILanguage,
  type UserSettings,
  type VoicePreset,
} from '../packages/shared/types';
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
  streamChatReply,
  type UsagePayload,
} from './lib/api';
import { auth, firebaseAuthActions, testFirestoreConnection } from './lib/firebase';
import {
  cloudRepo,
  createGuestWorkspace,
  generateSafeId,
  hydrateCloudWorkspace,
  loadCloudMessages,
  loadGuestWorkspace,
  saveGuestWorkspace,
  type WorkspaceSnapshot,
} from './lib/storage';

export default function App() {
  const [authState, dispatchAuth] = useReducer(reduceAuthState, INITIAL_AUTH_STATE);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => loadGuestWorkspace());
  const [activeView, setActiveView] = useState<ActiveView>('companion');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [voices, setVoices] = useState<VoicePreset[]>(CURATED_MALE_VOICES);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  const streamAbortRef = useRef<AbortController | null>(null);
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

  // Network presence listener
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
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
    async (user: { uid: string; email: string | null; displayName: string | null; emailVerified: boolean }) => {
      try {
        const snapshot = await hydrateCloudWorkspace({
          uid: user.uid,
          email: user.email ?? '',
          displayName: user.displayName ?? '',
          emailVerified: user.emailVerified,
          fallbackTheme: workspaceRef.current.profile.theme,
          fallbackLang: workspaceRef.current.profile.uiLanguage,
        });
        setWorkspace(snapshot);
        setActiveConversationId(null);
        dispatchAuth({ type: 'PROFILE_HYDRATED', displayName: snapshot.profile.displayName });
      } catch {
        // Never sign out on transient profile/Firestore hydration errors
        dispatchAuth({
          type: 'PROFILE_HYDRATION_FAILED',
          message:
            workspaceRef.current.profile.uiLanguage === 'ar'
              ? 'أنت مسجّل الدخول، لكن تعذّر تحميل بياناتك السحابية الآن. يمكنك إعادة المحاولة دون فقدان جلستك.'
              : 'You remain signed in, though cloud sync hit a temporary issue. Retry whenever ready.',
        });
      }
    },
    [],
  );

  // Firebase Auth listener (stable, single subscription)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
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
      void cloudRepo.addUsage(authRef.current.uid, entry).catch(() => {});
    }
  }, []);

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
        await cloudRepo.createConversation(authRef.current.uid, conv).catch(() => {});
      }
      return conv;
    },
    [],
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
          await cloudRepo.addMessage(uid, m).catch(() => {});
        }
        await cloudRepo
          .updateConversation(uid, conv.id, {
            lastMessagePreview: latestPreview,
            lastMode: updatedMode,
            messageCount: updatedCount,
          })
          .catch(() => {});
      }
    },
    [ensureConversation],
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

  const voice = useVoiceEngine({
    settings: workspace.settings,
    onLiveTurnCommitted: handleLiveTurnCommitted,
    onLiveSessionEnded: handleLiveSessionEnded,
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
        void cloudRepo.addMemory(authRef.current.uid, item).catch(() => {});
      }
      return { ok: true };
    },
    [],
  );

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isStreaming) return;
      setErrorBanner(null);

      // Forward straight into active Gemini Live session if user types mid-call
      if (voice.liveActive && voice.sendLiveText(text)) {
        return;
      }

      if (!navigator.onLine) {
        setErrorBanner(t.offlineBanner);
        return;
      }

      voice.stopTtsPlayback();
      const conv = await ensureConversation(text, 'text');
      const ownerId =
        isCloudWritableRef.current && authRef.current.uid ? authRef.current.uid : 'guest';
      const priorMessages = workspaceRef.current.messagesByConv[conv.id] ?? [];

      const userMsg: Message = {
        id: generateSafeId(),
        userId: ownerId,
        conversationId: conv.id,
        role: 'user',
        content: text,
        mode: 'text',
        language: detectLanguage(text, 'ar'),
        tokenCount: estimateTokensRough(text),
        createdAt: new Date().toISOString(),
      };

      const assistantId = generateSafeId();
      const assistantDraft: Message = {
        id: assistantId,
        userId: ownerId,
        conversationId: conv.id,
        role: 'assistant',
        content: '',
        mode: 'text',
        language: detectLanguage(text, 'ar'),
        tokenCount: 0,
        createdAt: new Date(Date.now() + 5).toISOString(),
        streaming: true,
      };

      const nextMode = mergeConversationMode(conv.lastMode, 'text', priorMessages.length);
      setWorkspace((prev) => ({
        ...prev,
        conversations: prev.conversations
          .map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  lastMessagePreview: text.slice(0, 140),
                  lastMode: nextMode,
                  messageCount: priorMessages.length + 1,
                  updatedAt: userMsg.createdAt,
                }
              : c,
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        messagesByConv: {
          ...prev.messagesByConv,
          [conv.id]: [...priorMessages, userMsg, assistantDraft],
        },
      }));

      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.addMessage(authRef.current.uid, userMsg).catch(() => {});
      }

      const abort = new AbortController();
      streamAbortRef.current = abort;
      setIsStreaming(true);
      voice.setCompanionState('thinking');

      let accumulated = '';
      try {
        const s = workspaceRef.current.settings;
        const result = await streamChatReply({
          message: text,
          history: priorMessages.slice(-28),
          memories: s.memoryEnabled ? workspaceRef.current.memories : [],
          preferredName: workspaceRef.current.profile.preferredName,
          languageMode: s.languageMode,
          arabicDialect: s.arabicDialect,
          toneStyle: s.toneStyle,
          thinkingMode: s.thinkingMode,
          signal: abort.signal,
          onDelta: (delta) => {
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
          await cloudRepo.addMessage(uid, finalAssistant).catch(() => {});
          await cloudRepo
            .updateConversation(uid, conv.id, {
              lastMessagePreview: finalText.replace(/\s+/g, ' ').slice(0, 140),
              lastMode: nextMode,
              messageCount: priorMessages.length + 2,
            })
            .catch(() => {});
        }

        if (workspaceRef.current.settings.autoSpeakReplies && finalText && !abort.signal.aborted) {
          void voice.speakText(finalText, assistantId);
        } else {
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
        if (!wasAborted) {
          setErrorBanner(
            err instanceof Error ? err.message : 'تعذّر توليد الرد. يرجى المحاولة مرة أخرى.',
          );
          voice.setCompanionState('error');
        } else {
          voice.setCompanionState('idle');
        }
      } finally {
        streamAbortRef.current = null;
        setIsStreaming(false);
      }
    },
    [ensureConversation, isStreaming, recordUsage, t.offlineBanner, voice],
  );

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    setWorkspace((prev) => {
      const next: UserSettings = {
        ...prev.settings,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.saveSettings(authRef.current.uid, next).catch(() => {});
      }
      return { ...prev, settings: next };
    });
  }, []);

  const handleUpdateProfile = useCallback(
    (patch: Partial<{ preferredName: string; theme: ThemeMode; uiLanguage: UILanguage }>) => {
      setWorkspace((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...patch, updatedAt: new Date().toISOString() },
      }));
      if (isCloudWritableRef.current && authRef.current.uid) {
        void cloudRepo.updateProfile(authRef.current.uid, patch).catch(() => {});
      }
    },
    [],
  );

  const handleRenameConversation = useCallback((id: string, title: string) => {
    const cleaned = normalizeConversationTitle(title, workspaceRef.current.profile.uiLanguage);
    setWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, title: cleaned, updatedAt: new Date().toISOString() } : c,
      ),
    }));
    if (isCloudWritableRef.current && authRef.current.uid) {
      void cloudRepo.updateConversation(authRef.current.uid, id, { title: cleaned }).catch(() => {});
    }
  }, []);

  const handleDeleteConversation = useCallback((id: string) => {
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
      void cloudRepo.deleteConversation(authRef.current.uid, id).catch(() => {});
    }
  }, []);

  const handleToggleMemoryPin = useCallback((id: string) => {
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
      void cloudRepo.toggleMemoryPin(authRef.current.uid, id, nextPinned).catch(() => {});
    }
  }, []);

  const handleDeleteMemory = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      memories: prev.memories.filter((m) => m.id !== id),
    }));
    if (isCloudWritableRef.current && authRef.current.uid) {
      void cloudRepo.deleteMemory(authRef.current.uid, id).catch(() => {});
    }
  }, []);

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
    (voiceId: string) => {
      const sample =
        lang === 'ar'
          ? 'أهلاً بك، أنا رفيق. سعيد بالحديث معك اليوم، كيف أقدر أساعدك؟'
          : 'Hello, I am Rafiq. Great to talk with you today — what is on your mind?';
      void voice.speakText(sample, `preview-${voiceId}`, voiceId);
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
      return conv ? conv.title : t.brandSubtitle === 'Rafiq AI' ? 'Rafiq AI' : t.brand;
    }
    if (activeView === 'memory') return t.navMemory;
    if (activeView === 'voice') return t.navVoice;
    if (activeView === 'usage') return t.navUsage;
    return t.navAccount;
  })();

  return (
    <div className="min-h-dvh h-dvh flex bg-[#F6F7FB] dark:bg-[#080B12] text-slate-900 dark:text-[#EEF2FF] overflow-hidden">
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
      />

      <div className="flex-1 min-w-0 flex flex-col h-dvh">
        {/* Clean compact top bar (56px height) */}
        <header className="h-14 shrink-0 px-4 sm:px-6 border-b border-slate-200/80 dark:border-white/[0.07] bg-[#F6F7FB]/90 dark:bg-[#080B12]/90 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t.openMenu}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.06] shrink-0 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">
              {activeTitle}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleUpdateProfile({ uiLanguage: lang === 'ar' ? 'en' : 'ar' })}
              aria-label={lang === 'ar' ? 'Switch interface to English' : 'تبديل الواجهة إلى العربية'}
              className="h-9 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.06] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{t.toggleLang}</span>
            </button>
            <button
              type="button"
              onClick={() => handleUpdateProfile({ theme: theme === 'dark' ? 'light' : 'dark' })}
              aria-label={t.toggleTheme}
              className="h-9 w-9 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.06] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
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
              liveInputTranscript={voice.liveInputTranscript}
              liveOutputTranscript={voice.liveOutputTranscript}
              isStreaming={isStreaming}
              isDictating={voice.isDictating}
              isTranscribing={voice.isTranscribing}
              playingMessageId={voice.playingMessageId}
              loadingMessageId={voice.loadingMessageId}
              isOnline={isOnline}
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
              preferredName={workspace.profile.preferredName}
              sessions={workspace.sessions}
              onSavePreferredName={(name) => handleUpdateProfile({ preferredName: name })}
              onChangeTheme={(nextTheme) => handleUpdateProfile({ theme: nextTheme })}
              onChangeLang={(nextLang) => handleUpdateProfile({ uiLanguage: nextLang })}
              onRetryHydration={() => {
                if (auth.currentUser) {
                  void runCloudHydration(auth.currentUser);
                }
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
