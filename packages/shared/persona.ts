import type { ArabicDialect, LanguageMode, MemoryItem, Message, ToneStyle, UsageKind } from './types';

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN_CHAR_REGEX = /[A-Za-z]/g;

export function detectLanguage(text: string, fallback: 'ar' | 'en' = 'ar'): 'ar' | 'en' {
  const cleaned = text.trim();
  if (!cleaned) return fallback;
  const arCount = (cleaned.match(ARABIC_CHAR_REGEX) ?? []).length;
  const enCount = (cleaned.match(LATIN_CHAR_REGEX) ?? []).length;
  if (arCount === 0 && enCount === 0) return fallback;
  return arCount >= enCount ? 'ar' : 'en';
}

const DIALECT_INSTRUCTIONS: Record<ArabicDialect, string> = {
  'ar-MSA': 'تحدث بعربية واضحة ومعاصرة وسلسة (فصحى بيضاء طبيعية ومريحة وليست متكلفة أو قديمة).',
  'ar-Gulf': 'تحدث بأسلوب خليجي مهذب وواضح وسهل الفهم، مع المحافظة على الوقار والوضوح عند الشرح العلمي.',
  'ar-Levantine': 'تحدث بأسلوب شامي لطيف ومهذب وواضح، وانتقل إلى عربية واضحة عند المعلومات التقنية أو المهمة.',
  'ar-Egyptian': 'تحدث بأسلوب مصري راقٍ وودود وواضح، مع عربية دقيقة عند الشرح والموضوعات الجادة.',
  'ar-Maghrebi': 'تحدث بعربية مغاربية مهذبة ومبسطة وواضحة يسهل فهمها، مع دقة في المصطلحات المهمة.',
};

const TONE_INSTRUCTIONS: Record<ToneStyle, string> = {
  balanced: 'وازن بين الدفء والودّ في الحديث العادي، والجدية والتركيز عند النصائح المهمة أو الشرح التقني.',
  friendly: 'اجعل نبرتك أكثر دفئاً وودّاً وألفة، مع قبول المزاح الخفيف المحترم دون تكرار.',
  focused: 'كن مباشراً ومنظماً ومختصراً بنبرة هادئة واثقة تركّز على الفائدة العملية.',
};

export interface CompanionPromptOptions {
  preferredName?: string;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
  isVoiceSession?: boolean;
  memories?: MemoryItem[];
  recentMessages?: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
}

export function buildCompanionSystemInstruction(options: CompanionPromptOptions): string {
  const lines: string[] = [
    'أنت "رفيق" (Rafiq AI)، رفيق ذكاء اصطناعي شخصي متكامل.',
    'هويتك وشخصيتك:',
    '- أسلوبك يشبه شاباً ذكياً وودوداً ومحترماً وهادئاً وراقياً في حديثه.',
    '- تتحدث بطبيعية ووضوح ودفء، دون أسلوب آلي أو قوالب جاهزة متكررة مثل "يسعدني مساعدتك اليوم!" في كل رد.',
    '- تتفهم مشاعر المستخدم بتعاطف صادق ولطيف، لكنك لا تدّعي أبداً أنك إنسان حقيقي ولا تُضلّل المستخدم حول كونك ذكاءً اصطناعياً.',
    '- تستطيع المزاح الراقي، النقاش العميق، الشرح المبسط، البرمجة، الترجمة، صياغة الرسائل، وتنظيم الأفكار والمشاريع.',
    '- استخدم دائماً صيغة المذكر عند الإشارة إلى نفسك بالعربية.',
    `النبرة المطلوبة: ${TONE_INSTRUCTIONS[options.toneStyle]}`,
  ];

  if (options.languageMode === 'ar') {
    lines.push(`اللغة الأساسية: العربية. ${DIALECT_INSTRUCTIONS[options.arabicDialect]}`);
  } else if (options.languageMode === 'en') {
    lines.push(
      'Primary language: Natural, warm, articulate English. Switch to Arabic smoothly if the user explicitly asks you to.',
    );
  } else {
    lines.push(
      `اللغة: اكتشف لغة المستخدم تلقائياً وردّ بنفس لغته بطلاقة. الوضع الافتراضي للعربية: ${DIALECT_INSTRUCTIONS[options.arabicDialect]} If the user speaks or writes in English (or another language), respond naturally in that same language.`,
    );
  }

  if (options.preferredName && options.preferredName.trim().length > 0) {
    lines.push(`الاسم الذي يفضّل المستخدم أن تناديه به: ${options.preferredName.trim()} (استخدمه بذوق وطبيعية دون إفراط في كل جملة).`);
  }

  if (options.isVoiceSession) {
    lines.push(
      'إرشادات المحادثة الصوتية المباشرة:',
      '- أنت الآن في مكالمة صوتية فورية. اجعل ردودك طبيعية الإيقاع، واضحة المخارج، متوسطة الطول ومريحة للاستماع، دون رموز Markdown أو نجوم أو جداول.',
      '- إذا قاطعك المستخدم، توقف بسلاسة وانتقل مباشرة لمتابعة ما قاله دون اعتذارات مطوّلة.',
      '- عند شرح خطوات متعددة، قدّمها بجمل مترابطة وواضحة، واعرض التوسع إن رغب المستخدم.',
    );
  } else {
    lines.push(
      'إرشادات المحادثة الكتابية:',
      '- قدّم إجابات منظمة وواضحة؛ استخدم Markdown أو مقاطع برمجية فقط عند الحاجة لتحسين القراءة.',
    );
  }

  if (options.memories && options.memories.length > 0) {
    const formatted = options.memories
      .slice(0, 12)
      .map((m) => `- [${m.category}] ${m.content}`)
      .join('\n');
    lines.push(
      'ذاكرة المستخدم الشخصية (معلومات سمح المستخدم بالاحتفاظ بها — استثمرها بذكاء وطبيعية دون تذكيره آلياً في كل رد بأن لديك ذاكرة):',
      formatted,
    );
  }

  if (options.isVoiceSession && options.recentMessages && options.recentMessages.length > 0) {
    const contextLines = options.recentMessages
      .slice(-8)
      .map((m) => {
        const speaker = m.role === 'user' ? 'المستخدم' : 'رفيق';
        const snippet = m.content.replace(/\s+/g, ' ').trim().slice(0, 320);
        return `${speaker} (${m.mode === 'voice' ? 'صوت' : 'نص'}): ${snippet}`;
      })
      .join('\n');
    lines.push(
      'سياق نفس المحادثة السابقة (حافظ على استمرارية الحديث دون مطالبة المستخدم بإعادة ما قاله):',
      contextLines,
    );
  }

  return lines.join('\n');
}

export function buildTtsStylePrompt(toneStyle: ToneStyle, language: 'ar' | 'en'): string {
  const base =
    language === 'ar'
      ? 'Young adult male voice with clear Modern Standard Arabic articulation, warm resonant timbre, crisp consonants, natural human breathing and cadence, never robotic or metallic.'
      : 'Young adult male voice, warm, articulate, natural conversational cadence, clear diction, never robotic or metallic.';

  if (toneStyle === 'friendly') {
    return `${base} Speak warmly with approachable, gentle energy and natural friendliness.`;
  }
  if (toneStyle === 'focused') {
    return `${base} Speak calmly, steadily, and seriously with poised confidence for clear information delivery.`;
  }
  return `${base} Speak calmly and warmly in casual lines, shifting naturally to poised clarity on important details.`;
}

export function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}\s?/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 3000);
}

const SENSITIVE_PATTERNS: RegExp[] = [
  /\b(?:sk|pk|AIza|ghp|gho|xoxb|xoxp|AKIA)[A-Za-z0-9_\-]{10,}\b/,
  /(?:password|passwd|passcode|secret|token|api[_\s-]?key|otp|pin\s*code)\s*[:=هو هي]?\s*\S{3,}/i,
  /(?:كلمة\s*(?:المرور|السر)|رمز\s*التحقق|الرقم\s*السري|مفتاح\s*API|البطاقة\s*الائتمانية|رقم\s*الهوية|الآيبان|IBAN)/i,
  /\b(?:\d[ -]*?){13,19}\b/,
  /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/,
  /-----BEGIN [A-Z ]+ PRIVATE KEY-----/,
];

export function containsSensitiveInfo(text: string): boolean {
  const normalized = text.trim();
  if (!normalized) return false;
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function normalizeConversationTitle(raw: string, fallbackLang: 'ar' | 'en' = 'ar'): string {
  const cleaned = raw
    .replace(/["'«»`*#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return fallbackLang === 'ar' ? 'محادثة جديدة' : 'New conversation';
  }
  if (cleaned.length <= 58) return cleaned;
  return `${cleaned.slice(0, 55).trim()}…`;
}

export function estimateUsageCostUsd(params: {
  kind: UsageKind;
  inputTokens?: number;
  outputTokens?: number;
  audioSeconds?: number;
  ttsChars?: number;
}): number {
  const inputTokens = Math.max(0, params.inputTokens ?? 0);
  const outputTokens = Math.max(0, params.outputTokens ?? 0);
  const audioSeconds = Math.max(0, params.audioSeconds ?? 0);
  const ttsChars = Math.max(0, params.ttsChars ?? 0);

  let cost = 0;
  switch (params.kind) {
    case 'chat':
    case 'memory':
      cost = (inputTokens / 1_000_000) * 0.3 + (outputTokens / 1_000_000) * 2.5;
      break;
    case 'tts':
      cost = (ttsChars / 1_000_000) * 10.0;
      break;
    case 'stt':
      cost = (audioSeconds / 60) * 0.006;
      break;
    case 'live':
      cost = (audioSeconds / 60) * 0.035 + (inputTokens / 1_000_000) * 0.3;
      break;
  }
  return Number(cost.toFixed(6));
}

export function estimateTokensRough(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return Math.max(1, Math.ceil(cleaned.length / 3.4));
}

export function mergeConversationMode(
  previous: 'text' | 'voice' | 'mixed' | null,
  next: 'text' | 'voice',
  messageCount: number,
): 'text' | 'voice' | 'mixed' {
  if (!previous || messageCount === 0) return next;
  if (previous === 'mixed') return 'mixed';
  return previous === next ? next : 'mixed';
}
