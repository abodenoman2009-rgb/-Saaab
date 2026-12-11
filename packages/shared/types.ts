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
  voiceId: string;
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

export const DEFAULT_VOICE_ID = 'Charon';

export function createDefaultSettings(userId: string): UserSettings {
  return {
    userId,
    voiceId: DEFAULT_VOICE_ID,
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

export const CURATED_MALE_VOICES: VoicePreset[] = [
  {
    id: 'Charon',
    displayName: 'Charon',
    arabicLabel: 'شارون — دافئ وهادئ',
    gender: 'male',
    toneAr: 'صوت شاب هادئ وواضح بنبرة دافئة ومريحة للحوار اليومي والنصائح.',
    toneEn: 'Warm, calm, poised young male voice suited for everyday conversation.',
    recommended: true,
  },
  {
    id: 'Orus',
    displayName: 'Orus',
    arabicLabel: 'أوروس — واثق ورصين',
    gender: 'male',
    toneAr: 'نبرة رجولية شابة متزنة وواثقة، ممتازة للشرح والمناقشات الجادة.',
    toneEn: 'Confident, firm young male voice suited for explanations and analysis.',
    recommended: true,
  },
  {
    id: 'Puck',
    displayName: 'Puck',
    arabicLabel: 'باك — ودود وحيوي',
    gender: 'male',
    toneAr: 'صوت شاب مرن وطبيعي بحيوية لطيفة دون مبالغة.',
    toneEn: 'Friendly, expressive young male tone with natural conversational flow.',
    recommended: true,
  },
  {
    id: 'Fenrir',
    displayName: 'Fenrir',
    arabicLabel: 'فنرير — عميق وحضور قوي',
    gender: 'male',
    toneAr: 'صوت واضح وعميق ومستقر يناسب القراءة الطويلة والتفكير العميق.',
    toneEn: 'Clear, rich baritone voice ideal for deep discussions and reading.',
  },
  {
    id: 'Alnilam',
    displayName: 'Alnilam',
    arabicLabel: 'النظام — نقي ومباشر',
    gender: 'male',
    toneAr: 'مخارج حروف دقيقة وإيقاع متوسط واضح بالعربية والإنجليزية.',
    toneEn: 'Crisp articulation with steady pacing across Arabic and English.',
  },
  {
    id: 'Achird',
    displayName: 'Achird',
    arabicLabel: 'أشيرد — لطيف وقرِيب',
    gender: 'male',
    toneAr: 'صوت ودي مريح وقريب للمحادثات المسائية والعصف الذهني.',
    toneEn: 'Approachable, soft-spoken male voice for brainstorming and reflection.',
  },
  {
    id: 'Enceladus',
    displayName: 'Enceladus',
    arabicLabel: 'إنسيلادوس — ناعم ومتأمل',
    gender: 'male',
    toneAr: 'هادئ وخفيف النبرة يبعث على الطمأنينة والتركيز.',
    toneEn: 'Soft, calm male delivery tuned for focus and composure.',
  },
  {
    id: 'Iapetus',
    displayName: 'Iapetus',
    arabicLabel: 'إيابيتوس — متماسك وواضح',
    gender: 'male',
    toneAr: 'صوت متماسك ونقي مثالي للتلخيص والأعمال التقنية.',
    toneEn: 'Clean, composed voice geared toward technical help and summaries.',
  },
];
