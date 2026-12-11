import { containsSensitiveInfo } from './persona';
import {
  createDefaultSettings,
  type ApiUsageEntry,
  type Conversation,
  type MemoryItem,
  type Message,
  type UserSettings,
} from './types';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function ensureSafeFirestoreId(rawId: string, fallbackId: string): string {
  const trimmed = rawId.trim();
  if (SAFE_DOC_ID_RE.test(trimmed)) return trimmed;
  return SAFE_DOC_ID_RE.test(fallbackId) ? fallbackId : `doc-${Date.now()}`;
}

export function mergeRecordsByIdDesc<T extends { id: string }>(
  primary: T[],
  secondary: T[],
  getSortKey: (item: T) => string,
  maxItems: number,
): T[] {
  const byId = new Map<string, T>();
  for (const item of secondary) {
    byId.set(item.id, item);
  }
  for (const item of primary) {
    const existing = byId.get(item.id);
    if (!existing || getSortKey(item).localeCompare(getSortKey(existing)) >= 0) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => getSortKey(b).localeCompare(getSortKey(a)))
    .slice(0, maxItems);
}

export function mergeMessagesByIdAsc(
  cloud: Message[],
  local: Message[],
  maxItems = 200,
): Message[] {
  const byId = new Map<string, Message>();
  for (const msg of local) {
    if (msg.content.trim().length > 0 || msg.streaming) {
      byId.set(msg.id, msg);
    }
  }
  for (const msg of cloud) {
    byId.set(msg.id, { ...msg, streaming: false });
  }
  const sorted = Array.from(byId.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  return sorted.length > maxItems ? sorted.slice(sorted.length - maxItems) : sorted;
}

export function isCustomizedSettings(settings: UserSettings): boolean {
  const defaults = createDefaultSettings(settings.userId);
  return (
    settings.voiceId !== defaults.voiceId ||
    Math.abs(settings.speechRate - defaults.speechRate) > 0.001 ||
    Math.abs(settings.volume - defaults.volume) > 0.001 ||
    settings.languageMode !== defaults.languageMode ||
    settings.arabicDialect !== defaults.arabicDialect ||
    settings.toneStyle !== defaults.toneStyle ||
    settings.thinkingMode !== defaults.thinkingMode ||
    settings.continuousVoice !== defaults.continuousVoice ||
    settings.interruptible !== defaults.interruptible ||
    settings.autoSpeakReplies !== defaults.autoSpeakReplies ||
    settings.memoryEnabled !== defaults.memoryEnabled ||
    settings.noiseSuppression !== defaults.noiseSuppression ||
    settings.saveAudioConsent !== defaults.saveAudioConsent
  );
}

export interface UploadPlanInput {
  uid: string;
  localConversations: Conversation[];
  localMessagesByConv: Record<string, Message[]>;
  localMemories: MemoryItem[];
  localUsage: ApiUsageEntry[];
  cloudConversations: Conversation[];
  cloudMemories: MemoryItem[];
  cloudUsage: ApiUsageEntry[];
  idFactory: () => string;
}

export interface UploadPlan {
  conversations: Conversation[];
  messages: Message[];
  memories: MemoryItem[];
  usage: ApiUsageEntry[];
}

export function selectGuestItemsToUpload(input: UploadPlanInput): UploadPlan {
  const {
    uid,
    localConversations,
    localMessagesByConv,
    localMemories,
    localUsage,
    cloudConversations,
    cloudMemories,
    cloudUsage,
    idFactory,
  } = input;

  const cloudConvIds = new Set(cloudConversations.map((c) => c.id));
  const cloudMemIds = new Set(cloudMemories.map((m) => m.id));
  const cloudMemTexts = new Set(cloudMemories.map((m) => m.content.trim().toLowerCase()));
  const cloudUsageIds = new Set(cloudUsage.map((u) => u.id));

  const conversations: Conversation[] = [];
  const messages: Message[] = [];

  for (const conv of localConversations.slice(0, 40)) {
    const safeConvId = ensureSafeFirestoreId(conv.id, idFactory());
    if (cloudConvIds.has(safeConvId)) continue;

    const rawMsgs = localMessagesByConv[conv.id] ?? [];
    const safeMsgs: Message[] = [];
    for (const msg of rawMsgs.slice(-200)) {
      const trimmed = msg.content.trim();
      if (!trimmed) continue;
      safeMsgs.push({
        ...msg,
        id: ensureSafeFirestoreId(msg.id, idFactory()),
        userId: uid,
        conversationId: safeConvId,
        content: trimmed,
        streaming: false,
      });
    }

    conversations.push({
      ...conv,
      id: safeConvId,
      userId: uid,
      messageCount: Math.max(conv.messageCount, safeMsgs.length),
    });
    messages.push(...safeMsgs);
    cloudConvIds.add(safeConvId);
  }

  const memories: MemoryItem[] = [];
  for (const mem of localMemories.slice(0, 100)) {
    const safeMemId = ensureSafeFirestoreId(mem.id, idFactory());
    const trimmed = mem.content.trim();
    const norm = trimmed.toLowerCase();
    if (trimmed.length < 2) continue;
    if (containsSensitiveInfo(trimmed)) continue;
    if (cloudMemIds.has(safeMemId) || cloudMemTexts.has(norm)) continue;
    memories.push({
      ...mem,
      id: safeMemId,
      userId: uid,
      content: trimmed,
    });
    cloudMemIds.add(safeMemId);
    cloudMemTexts.add(norm);
  }

  const usage: ApiUsageEntry[] = [];
  for (const entry of localUsage.slice(0, 60)) {
    const safeUsageId = ensureSafeFirestoreId(entry.id, idFactory());
    if (cloudUsageIds.has(safeUsageId)) continue;
    usage.push({
      ...entry,
      id: safeUsageId,
      userId: uid,
    });
    cloudUsageIds.add(safeUsageId);
  }

  return { conversations, messages, memories, usage };
}
