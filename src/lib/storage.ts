import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { extractKeywords } from '../../packages/shared/memorySearch';
import {
  isCustomizedSettings,
  mergeMessagesByIdAsc,
  mergeRecordsByIdDesc,
  selectGuestItemsToUpload,
} from '../../packages/shared/sync';
import {
  createDefaultSettings,
  DEFAULT_VOICE_ID,
  type ApiUsageEntry,
  type Conversation,
  type MemoryItem,
  type Message,
  type ThemeMode,
  type UILanguage,
  type UserProfile,
  type UserSessionInfo,
  type UserSettings,
  type VoiceSession,
  type VoiceType,
} from '../../packages/shared/types';
import {
  DEFAULT_VOICE_TYPE,
  getVoiceCharacter,
  inferVoiceTypeFromVoiceId,
  isVoiceType,
} from '../../packages/shared/voiceProfiles';
import { db, handleFirestoreError, OperationType } from './firebase';

const GUEST_STORAGE_KEY = 'rafiq_ai_workspace_v1';
const DEVICE_SESSION_ID_KEY = 'rafiq_ai_device_session_id';
const SELECTED_VOICE_STORAGE_KEY = 'rafiqa_selected_voice';
const SELECTED_VOICE_TYPE_STORAGE_KEY = 'rafiqa_selected_voice_type';
const CHILD_PITCH_ENABLED_STORAGE_KEY = 'rafiqa_child_pitch_enabled';

export function loadSavedVoiceId(): string | null {
  try {
    const saved = window.localStorage.getItem(SELECTED_VOICE_STORAGE_KEY)?.trim();
    if (saved && /^[a-zA-Z0-9_\-]{1,80}$/.test(saved)) {
      return saved;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSelectedVoiceId(voiceId: string): void {
  const cleaned = voiceId.trim();
  if (!/^[a-zA-Z0-9_\-]{1,80}$/.test(cleaned)) return;
  try {
    window.localStorage.setItem(SELECTED_VOICE_STORAGE_KEY, cleaned);
  } catch {
    // ignore storage restriction errors
  }
}

export function loadSavedVoiceType(): VoiceType | null {
  try {
    const saved = window.localStorage.getItem(SELECTED_VOICE_TYPE_STORAGE_KEY)?.trim();
    return isVoiceType(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function saveSelectedVoiceType(voiceType: VoiceType): void {
  if (!isVoiceType(voiceType)) return;
  try {
    window.localStorage.setItem(SELECTED_VOICE_TYPE_STORAGE_KEY, voiceType);
  } catch {
    // ignore storage restriction errors
  }
}

export function loadSavedChildPitchEnabled(): boolean {
  try {
    return window.localStorage.getItem(CHILD_PITCH_ENABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveChildPitchEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(CHILD_PITCH_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage restriction errors
  }
}

export interface WorkspaceSnapshot {
  profile: UserProfile;
  settings: UserSettings;
  conversations: Conversation[];
  messagesByConv: Record<string, Message[]>;
  memories: MemoryItem[];
  usage: ApiUsageEntry[];
  sessions: UserSessionInfo[];
}

export function generateSafeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateDeviceSessionId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_SESSION_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) return existing;
    const created = `sess-${generateSafeId()}`;
    window.localStorage.setItem(DEVICE_SESSION_ID_KEY, created);
    return created;
  } catch {
    return `sess-${generateSafeId()}`;
  }
}

function detectDeviceDescriptor(): { deviceLabel: string; platform: string } {
  if (typeof navigator === 'undefined') {
    return { deviceLabel: 'Web Browser', platform: 'Web' };
  }
  const ua = navigator.userAgent;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Safari\//.test(ua) && !/Chrome\//.test(ua)
        ? 'Safari'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : 'Browser';
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : 'Linux';
  return {
    deviceLabel: `${browser} · ${os}`,
    platform: isMobile ? 'Mobile Web' : 'Desktop Web',
  };
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

export function createGuestWorkspace(): WorkspaceSnapshot {
  const now = new Date().toISOString();
  const device = detectDeviceDescriptor();
  return {
    profile: {
      userId: 'guest',
      email: '',
      displayName: '',
      preferredName: '',
      theme: 'dark',
      uiLanguage: 'ar',
      role: 'user',
      createdAt: now,
      updatedAt: now,
    },
    settings: createDefaultSettings('guest'),
    conversations: [],
    messagesByConv: {},
    memories: [],
    usage: [],
    sessions: [
      {
        id: getOrCreateDeviceSessionId(),
        userId: 'guest',
        deviceLabel: device.deviceLabel,
        platform: device.platform,
        revoked: false,
        current: true,
        createdAt: now,
        lastSeenAt: now,
      },
    ],
  };
}

export function loadGuestWorkspace(): WorkspaceSnapshot {
  const fallback = createGuestWorkspace();
  const explicitVoice = loadSavedVoiceId();
  const explicitVoiceType = loadSavedVoiceType();
  const savedChildPitch = loadSavedChildPitchEnabled();

  if (explicitVoiceType) {
    fallback.settings.voiceType = explicitVoiceType;
    fallback.settings.voiceId = explicitVoice ?? getVoiceCharacter(explicitVoiceType).voiceId;
  } else if (explicitVoice) {
    fallback.settings.voiceId = explicitVoice;
    fallback.settings.voiceType = inferVoiceTypeFromVoiceId(explicitVoice);
  }
  fallback.settings.childPitchEnabled = savedChildPitch;

  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
    const mergedSettings: UserSettings = {
      ...fallback.settings,
      ...(parsed.settings ?? {}),
      userId: 'guest',
    };
    if (explicitVoice) {
      mergedSettings.voiceId = explicitVoice;
    } else if (explicitVoiceType) {
      mergedSettings.voiceId = getVoiceCharacter(explicitVoiceType).voiceId;
    } else if (mergedSettings.voiceId === 'Charon' && !isVoiceType(parsed.settings?.voiceType)) {
      // Seamlessly upgrade the legacy male default to the soft female Aoede voice
      mergedSettings.voiceId = DEFAULT_VOICE_ID;
      mergedSettings.voiceType = DEFAULT_VOICE_TYPE;
    }
    if (explicitVoiceType) {
      mergedSettings.voiceType = explicitVoiceType;
    } else if (!isVoiceType(mergedSettings.voiceType)) {
      mergedSettings.voiceType = inferVoiceTypeFromVoiceId(mergedSettings.voiceId);
    }
    mergedSettings.childPitchEnabled =
      savedChildPitch || Boolean(parsed.settings?.childPitchEnabled === true && window.localStorage.getItem(CHILD_PITCH_ENABLED_STORAGE_KEY) !== 'false');
    return {
      profile: { ...fallback.profile, ...(parsed.profile ?? {}), userId: 'guest', role: 'user' },
      settings: mergedSettings,
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      messagesByConv:
        parsed.messagesByConv && typeof parsed.messagesByConv === 'object'
          ? parsed.messagesByConv
          : {},
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      usage: Array.isArray(parsed.usage) ? parsed.usage : [],
      sessions: fallback.sessions,
    };
  } catch {
    return fallback;
  }
}

export function saveGuestWorkspace(snapshot: WorkspaceSnapshot): void {
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota overflow in restricted environments
  }
}

export function clearGuestWorkspace(): void {
  try {
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // ignore storage restriction errors
  }
}

function mapConversationDoc(uid: string, id: string, d: Record<string, unknown>): Conversation {
  return {
    id,
    userId: uid,
    title: String(d.title ?? 'محادثة'),
    lastMessagePreview: String(d.lastMessagePreview ?? ''),
    lastMode: d.lastMode === 'voice' || d.lastMode === 'mixed' ? d.lastMode : 'text',
    messageCount: typeof d.messageCount === 'number' ? d.messageCount : 0,
    archived: Boolean(d.archived ?? false),
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

function mapMemoryDoc(uid: string, id: string, d: Record<string, unknown>): MemoryItem {
  const category = String(d.category ?? 'fact');
  return {
    id,
    userId: uid,
    category: (['identity', 'preference', 'goal', 'project', 'fact'].includes(category)
      ? category
      : 'fact') as MemoryItem['category'],
    content: String(d.content ?? ''),
    source: d.source === 'assistant' || d.source === 'conversation' ? d.source : 'manual',
    pinned: Boolean(d.pinned ?? false),
    keywords: Array.isArray(d.keywords) ? d.keywords.map(String).slice(0, 12) : [],
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

function mapSettingsDoc(uid: string, d: Record<string, unknown>): UserSettings {
  const base = createDefaultSettings(uid);
  const dialect = String(d.arabicDialect ?? 'ar-MSA');
  const voiceId = String(d.voiceId ?? base.voiceId);
  const voiceType = loadSavedVoiceType() ?? inferVoiceTypeFromVoiceId(voiceId);
  return {
    ...base,
    voiceType,
    voiceId,
    childPitchEnabled: loadSavedChildPitchEnabled(),
    voiceProvider: 'gemini',
    speechRate: typeof d.speechRate === 'number' ? d.speechRate : base.speechRate,
    volume: typeof d.volume === 'number' ? d.volume : base.volume,
    languageMode: d.languageMode === 'ar' || d.languageMode === 'en' ? d.languageMode : 'auto',
    arabicDialect: (['ar-MSA', 'ar-Gulf', 'ar-Levantine', 'ar-Egyptian', 'ar-Maghrebi'].includes(dialect)
      ? dialect
      : 'ar-MSA') as UserSettings['arabicDialect'],
    toneStyle: d.toneStyle === 'friendly' || d.toneStyle === 'focused' ? d.toneStyle : 'balanced',
    thinkingMode: d.thinkingMode === 'deep' ? 'deep' : 'fast',
    continuousVoice: Boolean(d.continuousVoice ?? true),
    interruptible: Boolean(d.interruptible ?? true),
    autoSpeakReplies: Boolean(d.autoSpeakReplies ?? false),
    memoryEnabled: Boolean(d.memoryEnabled ?? true),
    noiseSuppression: Boolean(d.noiseSuppression ?? true),
    saveAudioConsent: Boolean(d.saveAudioConsent ?? false),
    updatedAt: toIso(d.updatedAt),
  };
}

function mapMessageDoc(
  uid: string,
  conversationId: string,
  id: string,
  d: Record<string, unknown>,
): Message {
  return {
    id,
    userId: uid,
    conversationId,
    role: d.role === 'assistant' ? 'assistant' : 'user',
    content: String(d.content ?? ''),
    mode: d.mode === 'voice' ? 'voice' : 'text',
    language: String(d.language ?? 'ar'),
    voiceId: typeof d.voiceId === 'string' ? d.voiceId : undefined,
    tokenCount: Number(d.tokenCount ?? 0),
    createdAt: toIso(d.createdAt),
  };
}

export interface HydrateCloudResult {
  snapshot: WorkspaceSnapshot;
  isNewAccount: boolean;
}

export async function hydrateCloudWorkspace(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  fallbackTheme: ThemeMode;
  fallbackLang: UILanguage;
}): Promise<HydrateCloudResult> {
  const { uid, email, displayName, emailVerified, fallbackTheme, fallbackLang } = params;
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  let isNewAccount = false;

  let profile: UserProfile;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const d = snap.data();
      profile = {
        userId: uid,
        email: String(d.email ?? email),
        displayName: String(d.displayName ?? displayName),
        preferredName: String(d.preferredName ?? ''),
        theme: d.theme === 'light' ? 'light' : 'dark',
        uiLanguage: d.uiLanguage === 'en' ? 'en' : 'ar',
        role: 'user',
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    } else {
      isNewAccount = true;
      const now = new Date().toISOString();
      profile = {
        userId: uid,
        email: email.slice(0, 254),
        displayName: (displayName || email.split('@')[0] || '').slice(0, 120),
        preferredName: (displayName.split(' ')[0] || '').slice(0, 80),
        theme: fallbackTheme,
        uiLanguage: fallbackLang,
        role: 'user',
        createdAt: now,
        updatedAt: now,
      };
      if (emailVerified) {
        await setDoc(userRef, {
          userId: uid,
          email: profile.email,
          displayName: profile.displayName,
          preferredName: profile.preferredName,
          theme: profile.theme,
          uiLanguage: profile.uiLanguage,
          role: 'user',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const settingsPath = `users/${uid}/settings/preferences`;
  const settingsRef = doc(db, 'users', uid, 'settings', 'preferences');
  let settings = createDefaultSettings(uid);
  try {
    const sSnap = await getDoc(settingsRef);
    if (sSnap.exists()) {
      const d = sSnap.data();
      const hydratedVoiceId = String(d.voiceId ?? settings.voiceId);
      settings = {
        ...settings,
        voiceType: loadSavedVoiceType() ?? inferVoiceTypeFromVoiceId(hydratedVoiceId),
        voiceId: hydratedVoiceId,
        childPitchEnabled: loadSavedChildPitchEnabled(),
        voiceProvider: 'gemini',
        speechRate: typeof d.speechRate === 'number' ? d.speechRate : settings.speechRate,
        volume: typeof d.volume === 'number' ? d.volume : settings.volume,
        languageMode: d.languageMode === 'ar' || d.languageMode === 'en' ? d.languageMode : 'auto',
        arabicDialect: ['ar-MSA', 'ar-Gulf', 'ar-Levantine', 'ar-Egyptian', 'ar-Maghrebi'].includes(d.arabicDialect)
          ? d.arabicDialect
          : 'ar-MSA',
        toneStyle: d.toneStyle === 'friendly' || d.toneStyle === 'focused' ? d.toneStyle : 'balanced',
        thinkingMode: d.thinkingMode === 'deep' ? 'deep' : 'fast',
        continuousVoice: Boolean(d.continuousVoice ?? true),
        interruptible: Boolean(d.interruptible ?? true),
        autoSpeakReplies: Boolean(d.autoSpeakReplies ?? false),
        memoryEnabled: Boolean(d.memoryEnabled ?? true),
        noiseSuppression: Boolean(d.noiseSuppression ?? true),
        saveAudioConsent: Boolean(d.saveAudioConsent ?? false),
        updatedAt: toIso(d.updatedAt),
      };
    } else if (emailVerified) {
      const { updatedAt: _u, ...rest } = settings;
      await setDoc(settingsRef, { ...rest, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, settingsPath);
  }

  // Register/heartbeat current device session
  const currentSessionId = getOrCreateDeviceSessionId();
  if (emailVerified) {
    const sessRef = doc(db, 'users', uid, 'sessions', currentSessionId);
    const device = detectDeviceDescriptor();
    try {
      const existingSess = await getDoc(sessRef);
      if (existingSess.exists()) {
        if (existingSess.data().revoked === false) {
          await updateDoc(sessRef, { lastSeenAt: serverTimestamp() });
        }
      } else {
        await setDoc(sessRef, {
          userId: uid,
          deviceLabel: device.deviceLabel.slice(0, 120),
          platform: device.platform.slice(0, 60),
          revoked: false,
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        });
      }
      const subRef = doc(db, 'users', uid, 'subscriptions', 'current');
      const subSnap = await getDoc(subRef);
      if (!subSnap.exists()) {
        await setDoc(subRef, {
          userId: uid,
          plan: 'personal',
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/sessions/${currentSessionId}`);
    }
  }

  const [convSnap, memSnap, usageSnap, sessionsSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'users', uid, 'conversations'),
        where('userId', '==', uid),
        limit(40),
      ),
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, `users/${uid}/conversations`)),
    getDocs(
      query(
        collection(db, 'users', uid, 'memories'),
        where('userId', '==', uid),
        limit(100),
      ),
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, `users/${uid}/memories`)),
    getDocs(
      query(
        collection(db, 'users', uid, 'apiUsage'),
        where('userId', '==', uid),
        limit(60),
      ),
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, `users/${uid}/apiUsage`)),
    getDocs(
      query(
        collection(db, 'users', uid, 'sessions'),
        where('userId', '==', uid),
        limit(20),
      ),
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, `users/${uid}/sessions`)),
  ]);

  const conversations: Conversation[] = convSnap.docs.map((docSnap) => {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      userId: uid,
      title: String(d.title ?? 'محادثة'),
      lastMessagePreview: String(d.lastMessagePreview ?? ''),
      lastMode: d.lastMode === 'voice' || d.lastMode === 'mixed' ? d.lastMode : 'text',
      messageCount: typeof d.messageCount === 'number' ? d.messageCount : 0,
      archived: Boolean(d.archived ?? false),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const memories: MemoryItem[] = memSnap.docs.map((docSnap) => {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      userId: uid,
      category: ['identity', 'preference', 'goal', 'project', 'fact'].includes(d.category)
        ? d.category
        : 'fact',
      content: String(d.content ?? ''),
      source: d.source === 'assistant' || d.source === 'conversation' ? d.source : 'manual',
      pinned: Boolean(d.pinned ?? false),
      keywords: Array.isArray(d.keywords) ? d.keywords.map(String).slice(0, 12) : [],
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const usage: ApiUsageEntry[] = usageSnap.docs.map((docSnap) => {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      userId: uid,
      kind: ['chat', 'tts', 'stt', 'live', 'memory'].includes(d.kind) ? d.kind : 'chat',
      model: String(d.model ?? ''),
      inputTokens: Number(d.inputTokens ?? 0),
      outputTokens: Number(d.outputTokens ?? 0),
      audioSeconds: Number(d.audioSeconds ?? 0),
      ttsChars: Number(d.ttsChars ?? 0),
      estimatedCostUsd: Number(d.estimatedCostUsd ?? 0),
      createdAt: toIso(d.createdAt),
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const sessions: UserSessionInfo[] = sessionsSnap.docs.map((docSnap) => {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      userId: uid,
      deviceLabel: String(d.deviceLabel ?? 'Web'),
      platform: String(d.platform ?? 'Web'),
      revoked: Boolean(d.revoked ?? false),
      current: docSnap.id === currentSessionId,
      createdAt: toIso(d.createdAt),
      lastSeenAt: toIso(d.lastSeenAt),
    };
  }).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));

  return {
    snapshot: {
      profile,
      settings,
      conversations,
      messagesByConv: {},
      memories,
      usage,
      sessions,
    },
    isNewAccount,
  };
}

export interface MigrationSummary {
  merged: WorkspaceSnapshot;
  uploadedConversations: number;
  uploadedMemories: number;
  hadErrors: boolean;
}

export async function syncLocalWorkspaceToCloud(params: {
  uid: string;
  local: WorkspaceSnapshot;
  cloud: WorkspaceSnapshot;
  isNewAccount: boolean;
}): Promise<MigrationSummary> {
  const { uid, local, cloud, isNewAccount } = params;
  const plan = selectGuestItemsToUpload({
    uid,
    localConversations: local.conversations,
    localMessagesByConv: local.messagesByConv,
    localMemories: local.memories,
    localUsage: local.usage,
    cloudConversations: cloud.conversations,
    cloudMemories: cloud.memories,
    cloudUsage: cloud.usage,
    idFactory: generateSafeId,
  });

  let hadErrors = false;
  let uploadedConversations = 0;
  let uploadedMemories = 0;
  const uploadedMessagesByConv: Record<string, Message[]> = { ...cloud.messagesByConv };

  for (const conv of plan.conversations) {
    try {
      await cloudRepo.createConversation(uid, conv);
      uploadedConversations += 1;
      const convMsgs = plan.messages.filter((m) => m.conversationId === conv.id);
      for (const msg of convMsgs) {
        try {
          await cloudRepo.addMessage(uid, msg);
        } catch {
          hadErrors = true;
        }
      }
      uploadedMessagesByConv[conv.id] = mergeMessagesByIdAsc(
        convMsgs,
        uploadedMessagesByConv[conv.id] ?? [],
        200,
      );
    } catch {
      hadErrors = true;
    }
  }

  for (const mem of plan.memories) {
    try {
      await cloudRepo.addMemory(uid, mem);
      uploadedMemories += 1;
    } catch {
      hadErrors = true;
    }
  }

  for (const entry of plan.usage) {
    try {
      await cloudRepo.addUsage(uid, entry);
    } catch {
      hadErrors = true;
    }
  }

  let mergedProfile = cloud.profile;
  if (!cloud.profile.preferredName && local.profile.preferredName.trim()) {
    const nextName = local.profile.preferredName.trim().slice(0, 80);
    mergedProfile = { ...cloud.profile, preferredName: nextName };
    try {
      await cloudRepo.updateProfile(uid, { preferredName: nextName }, mergedProfile);
    } catch {
      hadErrors = true;
    }
  }

  let mergedSettings = cloud.settings;
  if (isNewAccount && isCustomizedSettings(local.settings)) {
    mergedSettings = { ...local.settings, userId: uid };
    try {
      await cloudRepo.saveSettings(uid, mergedSettings);
    } catch {
      hadErrors = true;
    }
  }

  return {
    merged: {
      profile: mergedProfile,
      settings: mergedSettings,
      conversations: mergeRecordsByIdDesc(
        cloud.conversations,
        plan.conversations,
        (c) => c.updatedAt,
        40,
      ),
      messagesByConv: uploadedMessagesByConv,
      memories: mergeRecordsByIdDesc(cloud.memories, plan.memories, (m) => m.updatedAt, 100),
      usage: mergeRecordsByIdDesc(cloud.usage, plan.usage, (u) => u.createdAt, 60),
      sessions: cloud.sessions,
    },
    uploadedConversations,
    uploadedMemories,
    hadErrors,
  };
}

export function subscribeCloudWorkspace(
  uid: string,
  handlers: {
    onConversations: (conversations: Conversation[]) => void;
    onMemories: (memories: MemoryItem[]) => void;
    onSettings: (settings: UserSettings) => void;
    onSynced: () => void;
    onError: (error: unknown) => void;
  },
): () => void {
  const reportListenerError = (error: unknown, op: OperationType, path: string) => {
    try {
      handleFirestoreError(error, op, path);
    } catch (wrapped) {
      handlers.onError(wrapped);
    }
  };

  const convPath = `users/${uid}/conversations`;
  const unsubConvs = onSnapshot(
    query(collection(db, 'users', uid, 'conversations'), where('userId', '==', uid), limit(40)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapConversationDoc(uid, d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      handlers.onConversations(list);
      handlers.onSynced();
    },
    (error) => reportListenerError(error, OperationType.LIST, convPath),
  );

  const memPath = `users/${uid}/memories`;
  const unsubMems = onSnapshot(
    query(collection(db, 'users', uid, 'memories'), where('userId', '==', uid), limit(100)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapMemoryDoc(uid, d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      handlers.onMemories(list);
      handlers.onSynced();
    },
    (error) => reportListenerError(error, OperationType.LIST, memPath),
  );

  const settingsPath = `users/${uid}/settings/preferences`;
  const unsubSettings = onSnapshot(
    doc(db, 'users', uid, 'settings', 'preferences'),
    (snap) => {
      if (snap.exists()) {
        handlers.onSettings(mapSettingsDoc(uid, snap.data() as Record<string, unknown>));
        handlers.onSynced();
      }
    },
    (error) => reportListenerError(error, OperationType.GET, settingsPath),
  );

  return () => {
    unsubConvs();
    unsubMems();
    unsubSettings();
  };
}

export function subscribeCloudMessages(
  uid: string,
  conversationId: string,
  handlers: {
    onMessages: (messages: Message[]) => void;
    onError: (error: unknown) => void;
  },
): () => void {
  const path = `users/${uid}/conversations/${conversationId}/messages`;
  return onSnapshot(
    query(
      collection(db, 'users', uid, 'conversations', conversationId, 'messages'),
      where('userId', '==', uid),
      limit(200),
    ),
    (snap) => {
      const list = snap.docs
        .map((d) => mapMessageDoc(uid, conversationId, d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      handlers.onMessages(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    },
  );
}

export async function loadCloudMessages(uid: string, conversationId: string): Promise<Message[]> {
  const path = `users/${uid}/conversations/${conversationId}/messages`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'conversations', conversationId, 'messages'),
        where('userId', '==', uid),
        limit(200),
      ),
    );
    return snap.docs
      .map((docSnap) =>
        mapMessageDoc(uid, conversationId, docSnap.id, docSnap.data() as Record<string, unknown>),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export const cloudRepo = {
  async updateProfile(
    uid: string,
    patch: Partial<Pick<UserProfile, 'displayName' | 'preferredName' | 'theme' | 'uiLanguage'>>,
    fallbackProfile?: Pick<UserProfile, 'email' | 'displayName' | 'preferredName' | 'theme' | 'uiLanguage'>,
  ) {
    const path = `users/${uid}`;
    const ref = doc(db, 'users', uid);
    const cleaned: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.displayName !== undefined) cleaned.displayName = patch.displayName.slice(0, 120);
    if (patch.preferredName !== undefined) cleaned.preferredName = patch.preferredName.slice(0, 80);
    if (patch.theme !== undefined) cleaned.theme = patch.theme;
    if (patch.uiLanguage !== undefined) cleaned.uiLanguage = patch.uiLanguage;
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, cleaned);
      } else {
        await setDoc(ref, {
          userId: uid,
          email: (fallbackProfile?.email ?? '').slice(0, 254),
          displayName: (patch.displayName ?? fallbackProfile?.displayName ?? '').slice(0, 120),
          preferredName: (patch.preferredName ?? fallbackProfile?.preferredName ?? '').slice(0, 80),
          theme: patch.theme ?? fallbackProfile?.theme ?? 'dark',
          uiLanguage: patch.uiLanguage ?? fallbackProfile?.uiLanguage ?? 'ar',
          role: 'user',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async saveSettings(uid: string, settings: UserSettings) {
    const path = `users/${uid}/settings/preferences`;
    try {
      await setDoc(doc(db, 'users', uid, 'settings', 'preferences'), {
        userId: uid,
        voiceId: settings.voiceId.slice(0, 80),
        voiceProvider: 'gemini',
        speechRate: Math.max(0.7, Math.min(1.5, settings.speechRate)),
        volume: Math.max(0, Math.min(1, settings.volume)),
        languageMode: settings.languageMode,
        arabicDialect: settings.arabicDialect,
        toneStyle: settings.toneStyle,
        thinkingMode: settings.thinkingMode,
        continuousVoice: Boolean(settings.continuousVoice),
        interruptible: Boolean(settings.interruptible),
        autoSpeakReplies: Boolean(settings.autoSpeakReplies),
        memoryEnabled: Boolean(settings.memoryEnabled),
        noiseSuppression: Boolean(settings.noiseSuppression),
        saveAudioConsent: Boolean(settings.saveAudioConsent),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async createConversation(uid: string, conv: Conversation) {
    const path = `users/${uid}/conversations/${conv.id}`;
    try {
      await setDoc(doc(db, 'users', uid, 'conversations', conv.id), {
        userId: uid,
        title: conv.title.trim().slice(0, 160) || 'محادثة',
        lastMessagePreview: conv.lastMessagePreview.slice(0, 280),
        lastMode: conv.lastMode,
        messageCount: Math.max(0, Math.min(50000, Math.round(conv.messageCount))),
        archived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async updateConversation(
    uid: string,
    conversationId: string,
    patch: Partial<Pick<Conversation, 'title' | 'lastMessagePreview' | 'lastMode' | 'messageCount'>>,
  ) {
    const path = `users/${uid}/conversations/${conversationId}`;
    const cleaned: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) cleaned.title = patch.title.trim().slice(0, 160) || 'محادثة';
    if (patch.lastMessagePreview !== undefined) {
      cleaned.lastMessagePreview = patch.lastMessagePreview.slice(0, 280);
    }
    if (patch.lastMode !== undefined) cleaned.lastMode = patch.lastMode;
    if (patch.messageCount !== undefined) {
      cleaned.messageCount = Math.max(0, Math.min(50000, Math.round(patch.messageCount)));
    }
    try {
      await updateDoc(doc(db, 'users', uid, 'conversations', conversationId), cleaned);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteConversation(uid: string, conversationId: string) {
    const path = `users/${uid}/conversations/${conversationId}`;
    try {
      const msgsSnap = await getDocs(
        query(
          collection(db, 'users', uid, 'conversations', conversationId, 'messages'),
          where('userId', '==', uid),
          limit(400),
        ),
      );
      const batch = writeBatch(db);
      msgsSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'users', uid, 'conversations', conversationId));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async addMessage(uid: string, msg: Message) {
    const content = msg.content.trim().slice(0, 16000);
    if (!content) return;
    const path = `users/${uid}/conversations/${msg.conversationId}/messages/${msg.id}`;
    const payload: Record<string, unknown> = {
      userId: uid,
      conversationId: msg.conversationId,
      role: msg.role,
      content,
      mode: msg.mode,
      language: msg.language.slice(0, 24),
      tokenCount: Math.max(0, Math.min(500000, Math.round(msg.tokenCount))),
      createdAt: serverTimestamp(),
    };
    if (msg.voiceId) {
      payload.voiceId = msg.voiceId.slice(0, 80);
    }
    try {
      await setDoc(
        doc(db, 'users', uid, 'conversations', msg.conversationId, 'messages', msg.id),
        payload,
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async addMemory(uid: string, item: MemoryItem) {
    const content = item.content.trim().slice(0, 600);
    if (content.length < 2) return;
    const path = `users/${uid}/memories/${item.id}`;
    const keywords = (item.keywords.length > 0 ? item.keywords : extractKeywords(content))
      .map((k) => k.slice(0, 40))
      .slice(0, 12);
    try {
      await setDoc(doc(db, 'users', uid, 'memories', item.id), {
        userId: uid,
        category: item.category,
        content,
        source: item.source,
        pinned: Boolean(item.pinned),
        keywords,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async toggleMemoryPin(uid: string, memoryId: string, pinned: boolean) {
    const path = `users/${uid}/memories/${memoryId}`;
    try {
      await updateDoc(doc(db, 'users', uid, 'memories', memoryId), {
        pinned,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteMemory(uid: string, memoryId: string) {
    const path = `users/${uid}/memories/${memoryId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'memories', memoryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async addUsage(uid: string, entry: ApiUsageEntry) {
    const path = `users/${uid}/apiUsage/${entry.id}`;
    try {
      await setDoc(doc(db, 'users', uid, 'apiUsage', entry.id), {
        userId: uid,
        kind: entry.kind,
        model: entry.model.trim().slice(0, 80) || 'gemini',
        inputTokens: Math.max(0, Math.min(5000000, Math.round(entry.inputTokens))),
        outputTokens: Math.max(0, Math.min(5000000, Math.round(entry.outputTokens))),
        audioSeconds: Math.max(0, Math.min(86400, Math.round(entry.audioSeconds))),
        ttsChars: Math.max(0, Math.min(200000, Math.round(entry.ttsChars))),
        estimatedCostUsd: Math.max(0, Math.min(1000, Number(entry.estimatedCostUsd.toFixed(6)))),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async logVoiceSession(uid: string, session: VoiceSession) {
    const path = `users/${uid}/voiceSessions/${session.id}`;
    const ref = doc(db, 'users', uid, 'voiceSessions', session.id);
    try {
      await setDoc(ref, {
        userId: uid,
        conversationId: session.conversationId,
        voiceId: session.voiceId.trim().slice(0, 80) || DEFAULT_VOICE_ID,
        provider: 'gemini-live',
        status: 'active',
        durationSec: 0,
        interruptionsCount: 0,
        turnCount: 0,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (session.status === 'ended') {
        await updateDoc(ref, {
          status: 'ended',
          durationSec: Math.max(0, Math.min(86400, Math.round(session.durationSec))),
          interruptionsCount: Math.max(0, Math.min(10000, Math.round(session.interruptionsCount))),
          turnCount: Math.max(0, Math.min(10000, Math.round(session.turnCount))),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async revokeAllSessions(uid: string, sessions: UserSessionInfo[]) {
    const batch = writeBatch(db);
    let count = 0;
    for (const s of sessions) {
      if (!s.revoked) {
        batch.update(doc(db, 'users', uid, 'sessions', s.id), {
          revoked: true,
          lastSeenAt: serverTimestamp(),
        });
        count += 1;
      }
    }
    if (count > 0) {
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/sessions`);
      }
    }
  },

  async clearCollection(uid: string, subName: 'memories' | 'apiUsage' | 'voiceSessions' | 'sessions') {
    const path = `users/${uid}/${subName}`;
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, subName), where('userId', '==', uid), limit(300)),
      );
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async deleteAllUserData(uid: string, conversationIds: string[]) {
    for (const cid of conversationIds) {
      await cloudRepo.deleteConversation(uid, cid);
    }
    await Promise.all([
      cloudRepo.clearCollection(uid, 'memories'),
      cloudRepo.clearCollection(uid, 'apiUsage'),
      cloudRepo.clearCollection(uid, 'voiceSessions'),
      cloudRepo.clearCollection(uid, 'sessions'),
    ]);
    await deleteDoc(doc(db, 'users', uid, 'settings', 'preferences')).catch(() => {});
    await deleteDoc(doc(db, 'users', uid, 'subscriptions', 'current')).catch(() => {});
    await deleteDoc(doc(db, 'users', uid)).catch(() => {});
  },
};
