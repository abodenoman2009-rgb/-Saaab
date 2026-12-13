import type { LanguageMode } from './types';

export type VoiceType = 'male' | 'female' | 'child_boy' | 'child_girl';

export const DEFAULT_VOICE_TYPE: VoiceType = 'female';
export const MIN_CHILD_PITCH_SEMITONES = 0;
export const MAX_CHILD_PITCH_SEMITONES = 4;

export interface VoiceCharacterConfig {
  type: VoiceType;
  /** Gemini prebuiltVoiceConfig.voiceName — edit here to change the voice mapped to this character */
  voiceId: string;
  /** Subtle upward pitch shift in semitones (clamped to 0..4) when the optional child effect is turned on */
  childPitchSemitones: number;
  isChild: boolean;
  grammaticalGender: 'masculine' | 'feminine';
  nameAr: string;
  nameEn: string;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  previewSampleAr: string;
  previewSampleEn: string;
}

/**
 * Editable voice mapping table used by voice commands (`change_voice`),
 * the Voice Settings character selector, dynamic system instructions, and TTS previews.
 */
export const VOICE_CHARACTER_TABLE: Record<VoiceType, VoiceCharacterConfig> = {
  male: {
    type: 'male',
    voiceId: 'Charon',
    childPitchSemitones: 0,
    isChild: false,
    grammaticalGender: 'masculine',
    nameAr: 'رفيق',
    nameEn: 'Rafiq',
    labelAr: 'رجل — هادئ ورزين',
    labelEn: 'Man — Calm & composed',
    descriptionAr: 'صوت ذكوري دافئ وهادئ يتحدث بصيغة المذكر.',
    descriptionEn: 'Warm, calm male voice speaking with composed clarity.',
    previewSampleAr: 'أهلاً بك، أنا رفيق. أنا مستعد دائماً لمساعدتك بهدوء ووضوح، كيف يمكنني خدمتك اليوم؟',
    previewSampleEn: 'Hello, I am Rafiq. I am ready to help you calmly and clearly — how can I assist today?',
  },
  female: {
    type: 'female',
    voiceId: 'Aoede',
    childPitchSemitones: 0,
    isChild: false,
    grammaticalGender: 'feminine',
    nameAr: 'رفيقة',
    nameEn: 'Rafiqa',
    labelAr: 'امرأة — ناعم وواضح',
    labelEn: 'Woman — Soft & clear',
    descriptionAr: 'صوت أنثوي لطيف وناعم وواضح يتحدث بصيغة المؤنث.',
    descriptionEn: 'Soft, gentle, clear female voice with natural warmth.',
    previewSampleAr: 'أهلاً بك، أنا رفيقة. أنا مستعدة دائماً وسعيدة بالحديث معك اليوم، كيف يمكنني مساعدتك؟',
    previewSampleEn: 'Hello, I am Rafiqa. I am ready and happy to talk with you today — how can I help?',
  },
  child_boy: {
    type: 'child_boy',
    voiceId: 'Puck',
    childPitchSemitones: 3,
    isChild: true,
    grammaticalGender: 'masculine',
    nameAr: 'رفيق الصغير',
    nameEn: 'Little Rafiq',
    labelAr: 'طفل — مرح وبسيط',
    labelEn: 'Boy (child) — Playful & simple',
    descriptionAr: 'أقرب صوت شبابي بأسلوب طفولي مرح وبسيط بصيغة المذكر.',
    descriptionEn: 'Youthful voice with a cheerful, simple, polite boyish style.',
    previewSampleAr: 'أهلاً يا صديقي! أنا جاهز للحديث معك ومساعدتك بكل سرور!',
    previewSampleEn: 'Hi friend! I am ready to chat and help you out!',
  },
  child_girl: {
    type: 'child_girl',
    voiceId: 'Leda',
    childPitchSemitones: 3.5,
    isChild: true,
    grammaticalGender: 'feminine',
    nameAr: 'رفيقة الصغيرة',
    nameEn: 'Little Rafiqa',
    labelAr: 'طفلة — مرحة ولطيفة',
    labelEn: 'Girl (child) — Cheerful & gentle',
    descriptionAr: 'أقرب صوت أنثوي شبابي بأسلوب طفولي مرح وبسيط بصيغة المؤنث.',
    descriptionEn: 'Soft youthful voice with a cheerful, simple, polite girlish style.',
    previewSampleAr: 'مرحباً يا صديقي! أنا متحمسة جداً للحديث معك، بماذا نبدأ اليوم؟',
    previewSampleEn: 'Hi there! I am super excited to chat with you — where should we start?',
  },
};

export const VOICE_TYPES_ORDER: VoiceType[] = ['female', 'male', 'child_girl', 'child_boy'];

const VALID_VOICE_TYPES = new Set<string>(VOICE_TYPES_ORDER);
const MALE_VOICE_IDS = new Set(['charon', 'puck', 'orus', 'fenrir']);

export function isVoiceType(value: unknown): value is VoiceType {
  return typeof value === 'string' && VALID_VOICE_TYPES.has(value);
}

export function getVoiceCharacter(voiceType?: VoiceType): VoiceCharacterConfig {
  if (voiceType && isVoiceType(voiceType)) {
    return VOICE_CHARACTER_TABLE[voiceType];
  }
  return VOICE_CHARACTER_TABLE[DEFAULT_VOICE_TYPE];
}

export function isChildVoiceType(voiceType?: VoiceType): boolean {
  return getVoiceCharacter(voiceType).isChild;
}

export function clampChildPitchSemitones(semitones: number): number {
  if (!Number.isFinite(semitones)) return 0;
  return Math.max(MIN_CHILD_PITCH_SEMITONES, Math.min(MAX_CHILD_PITCH_SEMITONES, semitones));
}

export function getEffectivePitchSemitones(
  voiceType: VoiceType | undefined,
  childPitchEnabled: boolean,
): number {
  if (!childPitchEnabled) return 0;
  const profile = getVoiceCharacter(voiceType);
  if (!profile.isChild) return 0;
  return clampChildPitchSemitones(profile.childPitchSemitones);
}

export function inferVoiceTypeFromVoiceId(voiceId: string): VoiceType {
  const normalized = voiceId.trim().toLowerCase();
  if (MALE_VOICE_IDS.has(normalized)) return 'male';
  return 'female';
}

export function parseChangeVoiceArgs(args: unknown): VoiceType | null {
  if (!args || typeof args !== 'object') return null;
  const record = args as Record<string, unknown>;
  const raw = record.voice_type;
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return isVoiceType(normalized) ? normalized : null;
}

export function buildVoiceSwitchGreetingPrompt(
  voiceType: VoiceType,
  languageMode: LanguageMode,
  preferredName?: string,
): string {
  const cleanName = preferredName?.trim();
  const nameHintAr = cleanName ? ` ونادِ المستخدم باسم "${cleanName}" إن كان مناسباً` : '';
  const nameHintEn = cleanName ? ` Addressing the user as "${cleanName}" is welcome.` : '';

  if (languageMode === 'en') {
    const toneByType: Record<VoiceType, string> = {
      male: 'your calm, composed male voice',
      female: 'your soft, clear female voice',
      child_boy: 'your cheerful, simple, polite young boy voice',
      child_girl: 'your cheerful, gentle, polite young girl voice',
    };
    return `[System event: The voice switch just succeeded. Greet the user immediately in one short, natural sentence using ${toneByType[voiceType]}, confirming the new voice is active and ready to continue our conversation.${nameHintEn}]`;
  }

  const personaByType: Record<VoiceType, string> = {
    male: 'بصوتك الذكوري الهادئ والرزين وبصيغة المذكر (مثال: "أهلاً، تم تغيير الصوت إلى صوت رجل، أنا جاهز نكمل حديثنا")',
    female: 'بصوتكِ الأنثوي الناعم والواضح وبصيغة المؤنث (مثال: "أهلاً، تم تغيير الصوت، أنا جاهزة لنكمل حديثنا")',
    child_boy: 'بأسلوبك الطفولي المرح والبسيط وبصيغة المذكر (مثال: "أهلاً! صار صوتي مثل طفل الآن، أنا جاهز نكمل!")',
    child_girl: 'بأسلوبكِ الطفولي المرح واللطيف وبصيغة المؤنث (مثال: "مرحباً! صار صوتي مثل طفلة الآن، أنا جاهزة نكمل!")',
  };

  return `[حدث نظام: اكتمل تغيير الصوت بنجاح الآن. رحّب بالمستخدم فوراً بجملة عربية قصيرة واحدة ولطيفة ${personaByType[voiceType]}، دون شرح تقني ودون مطالبة المستخدم بإعادة ما سبق، واستعد لمتابعة نفس المحادثة.${nameHintAr}]`;
}
