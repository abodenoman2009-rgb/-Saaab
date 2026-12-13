import type { VoiceType } from './voiceProfiles';
export type { VoiceType } from './voiceProfiles';

export type UILanguage = 'ar' | 'en';
export type ThemeMode = 'dark' | 'light';
export type LanguageMode = 'auto' | 'ar' | 'en';
export type ArabicDialect =
  | 'ar-MSA'
  | 'ar-Gulf'
  | 'ar-Levantine'
  | 'ar-Egyptian'
  | 'ar-Maghrebi';
export type ToneStyle = 'balanced' | 'friendly' | 'focused';
export type ThinkingMode = 'fast' | 'deep';
export type MessageMode = 'text' | 'voice';
export type ConversationMode = 'text' | 'voice' | 'mixed';
export type MemoryCategory = 'identity' | 'preference' | 'goal' | 'project' | 'fact';
export type MemorySource = 'manual' | 'assistant' | 'conversation';
export type UsageKind = 'chat' | 'tts' | 'stt' | 'live' | 'memory';
export type ActiveView = 'companion' | 'memory' | 'voice' | 'usage' | 'account';
export type AttachmentKind = 'image' | 'pdf' | 'document';
export type MultimodalTaskMode = 'analyze' | 'ocr' | 'translate' | 'solve' | 'summarize';

export interface AttachmentSummary {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: AttachmentKind;
}

export interface WireAttachment {
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: AttachmentKind;
  base64Data?: string;
  extractedText?: string;
}

export interface PendingAttachment extends AttachmentSummary {
  previewUrl?: string;
  base64Data: string;
  extractedText?: string;
}

export type CompanionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'error';

export interface UserProfile {
  userId: string;
  email: string;
  displayName: string;
  preferredName: string;
  theme: ThemeMode;
  uiLanguage: UILanguage;
  role: 'user';
  createdAt: string;
  updatedAt: string;
}

export interface UserSettings {
  userId: string;
  voiceType: VoiceType;
  voiceId: string;
  childPitchEnabled: boolean;
  voiceProvider: 'gemini';
  speechRate: number;
  volume: number;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
  thinkingMode: ThinkingMode;
  continuousVoice: boolean;
  interruptible: boolean;
  autoSpeakReplies: boolean;
  memoryEnabled: boolean;
  noiseSuppression: boolean;
  saveAudioConsent: boolean;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  lastMessagePreview: string;
  lastMode: ConversationMode;
  messageCount: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  userId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  mode: MessageMode;
  language: string;
  voiceId?: string;
  tokenCount: number;
  createdAt: string;
  streaming?: boolean;
  attachments?: AttachmentSummary[];
}

export interface VoiceSession {
  id: string;
  userId: string;
  conversationId: string;
  voiceId: string;
  provider: 'gemini-live';
  status: 'active' | 'ended';
  durationSec: number;
  interruptionsCount: number;
  turnCount: number;
  startedAt: string;
  updatedAt: string;
}

export interface MemoryItem {
  id: string;
  userId: string;
  category: MemoryCategory;
  content: string;
  source: MemorySource;
  pinned: boolean;
  keywords: string[];
  embedding?: number[];
  createdAt: string;
  updatedAt: string;
}

export interface ApiUsageEntry {
  id: string;
  userId: string;
  kind: UsageKind;
  model: string;
  inputTokens: number;
  outputTokens: number;
  audioSeconds: number;
  ttsChars: number;
  estimatedCostUsd: number;
  createdAt: string;
}

export interface UserSessionInfo {
  id: string;
  userId: string;
  deviceLabel: string;
  platform: string;
  revoked: boolean;
  current?: boolean;
  createdAt: string;
  lastSeenAt: string;
}

export interface VoicePreset {
  id: string;
  displayName: string;
  arabicLabel: string;
  gender: 'male' | 'female' | 'neutral';
  toneAr: string;
  toneEn: string;
  accent?: string;
  pitch?: string;
  recommended?: boolean;
}

export interface AuthSessionState {
  status: 'loading' | 'guest' | 'authenticated';
  uid: string | null;
  email: string | null;
  displayName: string;
  emailVerified: boolean;
  hydrationError: string | null;
}

export const DEFAULT_VOICE_ID = 'Aoede';

export function createDefaultSettings(userId: string): UserSettings {
  return {
    userId,
    voiceType: 'female',
    voiceId: DEFAULT_VOICE_ID,
    childPitchEnabled: false,
    voiceProvider: 'gemini',
    speechRate: 1.0,
    volume: 0.92,
    languageMode: 'auto',
    arabicDialect: 'ar-MSA',
    toneStyle: 'balanced',
    thinkingMode: 'fast',
    continuousVoice: true,
    interruptible: true,
    autoSpeakReplies: false,
    memoryEnabled: true,
    noiseSuppression: true,
    saveAudioConsent: false,
    updatedAt: new Date().toISOString(),
  };
}

export const CURATED_VOICES: VoicePreset[] = [
  {
    id: 'Aoede',
    displayName: 'Aoede',
    arabicLabel: 'آيودي — ناعم وهادئ (افتراضي)',
    gender: 'female',
    toneAr: 'صوت أنثوي ناعم وهادئ وطبيعي بنبرة دافئة ومريحة للحديث اليومي والاستماع الطويل.',
    toneEn: 'Soft, calm, natural female voice with warm clarity for everyday conversation.',
    recommended: true,
  },
  {
    id: 'Leda',
    displayName: 'Leda',
    arabicLabel: 'ليدا — ناعم وشبابي',
    gender: 'female',
    toneAr: 'صوت شابّة ناعم ولطيف بنبرة ودودة وانسيابية واضحة بالعربية والإنجليزية.',
    toneEn: 'Soft, youthful, gentle female voice with smooth conversational flow.',
    recommended: true,
  },
  {
    id: 'Zephyr',
    displayName: 'Zephyr',
    arabicLabel: 'زيفير — مشرق وواضح',
    gender: 'female',
    toneAr: 'صوت أنثوي مشرق ونقي بمخارج حروف واضحة وإيقاع متوسط متزن.',
    toneEn: 'Bright, crisp, articulate female voice with clear moderate pacing.',
    recommended: true,
  },
  {
    id: 'Kore',
    displayName: 'Kore',
    arabicLabel: 'كوري — دافئ وواثق',
    gender: 'female',
    toneAr: 'نبرة أنثوية متزنة وواثقة تناسب الشرح المبسط وتنظيم الأفكار.',
    toneEn: 'Warm, poised, confident female voice ideal for clear explanations.',
  },
  {
    id: 'Callirrhoe',
    displayName: 'Callirrhoe',
    arabicLabel: 'كاليروي — رقيق ومريح',
    gender: 'female',
    toneAr: 'صوت هادئ ورقيق يبعث على الراحة في المحادثات الهادئة والنصائح.',
    toneEn: 'Gentle, soothing female voice suited for relaxed, comforting chats.',
  },
  {
    id: 'Autonoe',
    displayName: 'Autonoe',
    arabicLabel: 'أوتونوي — هادئ وموزون',
    gender: 'female',
    toneAr: 'إيقاع هادئ وواضح يناسب القراءة والتلخيص والتركيز.',
    toneEn: 'Serene, balanced female delivery great for summaries and focus.',
  },
  {
    id: 'Charon',
    displayName: 'Charon',
    arabicLabel: 'شارون — دافئ وهادئ',
    gender: 'male',
    toneAr: 'صوت هادئ وواضح بنبرة دافئة كخيار إضافي.',
    toneEn: 'Warm, calm, poised male voice as an additional option.',
  },
  {
    id: 'Puck',
    displayName: 'Puck',
    arabicLabel: 'باك — ودود وحيوي',
    gender: 'male',
    toneAr: 'صوت مرن وودود بحيوية لطيفة كخيار إضافي.',
    toneEn: 'Friendly, expressive male voice as an additional option.',
  },
  {
    id: 'Orus',
    displayName: 'Orus',
    arabicLabel: 'أوروس — واثق ورصين',
    gender: 'male',
    toneAr: 'نبرة متزنة وواثقة للشرح والمناقشات الجادة.',
    toneEn: 'Confident, firm male voice suited for analysis.',
  },
  {
    id: 'Fenrir',
    displayName: 'Fenrir',
    arabicLabel: 'فنرير — عميق وواضح',
    gender: 'male',
    toneAr: 'صوت عميق ومستقر يناسب القراءة الطويلة.',
    toneEn: 'Clear, deeper male voice suited for reading.',
  },
];

