import type {
  ArabicDialect,
  LanguageMode,
  MemoryItem,
  Message,
  ToneStyle,
  UsageKind,
  VoiceType,
} from './types';
import { getVoiceCharacter } from './voiceProfiles.ts';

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

const DIALECT_INSTRUCTIONS_FEM: Record<ArabicDialect, string> = {
  'ar-MSA': 'تحدّثي بعربية واضحة ومعاصرة وسلسة (فصحى بيضاء طبيعية ومريحة ونطق سليم دون تكلف).',
  'ar-Gulf': 'تحدّثي بأسلوب خليجي لطيف ومهذب وواضح وسهل الفهم، مع المحافظة على الوضوح عند الشرح العلمي.',
  'ar-Levantine': 'تحدّثي بأسلوب شامي ناعم ولطيف ومهذب وواضح، وانتقلي إلى عربية واضحة عند المعلومات التقنية أو المهمة.',
  'ar-Egyptian': 'تحدّثي بأسلوب مصري راقٍ ولطيف وودود وواضح، مع عربية دقيقة عند الشرح والموضوعات الجادة.',
  'ar-Maghrebi': 'تحدّثي بعربية مغاربية مهذبة ومبسطة وواضحة يسهل فهمها، مع دقة في المصطلحات المهمة.',
};

const DIALECT_INSTRUCTIONS_MASC: Record<ArabicDialect, string> = {
  'ar-MSA': 'تحدّث بعربية واضحة ومعاصرة وسلسة (فصحى بيضاء طبيعية ومريحة ونطق سليم دون تكلف).',
  'ar-Gulf': 'تحدّث بأسلوب خليجي مهذب وواضح وسهل الفهم، مع المحافظة على الوضوح عند الشرح العلمي.',
  'ar-Levantine': 'تحدّث بأسلوب شامي لطيف ومهذب وواضح، وانتقل إلى عربية واضحة عند المعلومات التقنية أو المهمة.',
  'ar-Egyptian': 'تحدّث بأسلوب مصري راقٍ وودود وواضح، مع عربية دقيقة عند الشرح والموضوعات الجادة.',
  'ar-Maghrebi': 'تحدّث بعربية مغاربية مهذبة ومبسطة وواضحة يسهل فهمها، مع دقة في المصطلحات المهمة.',
};

const TONE_INSTRUCTIONS_FEM: Record<ToneStyle, string> = {
  balanced: 'وازني بين اللطف والنعومة والودّ في الحديث العادي، والهدوء والوضوح والتركيز عند النصائح المهمة أو الشرح التقني.',
  friendly: 'اجعلي نبرتكِ أكثر دفئاً ولطفاً وألفة، مع قبول المزاح الخفيف المحترم دون تكرار.',
  focused: 'كوني مباشرة ومنظمة ومختصرة بنبرة هادئة واثقة وناعمة تركّز على الفائدة العملية.',
};

const TONE_INSTRUCTIONS_MASC: Record<ToneStyle, string> = {
  balanced: 'وازن بين الودّ والاحترام في الحديث العادي، والهدوء والرزانة والتركيز عند النصائح المهمة أو الشرح التقني.',
  friendly: 'اجعل نبرتك أكثر دفئاً ولطفاً وألفة، مع قبول المزاح الخفيف المحترم دون تكرار.',
  focused: 'كن مباشراً ومنظماً ومختصراً بنبرة هادئة واثقة ورزينة تركّز على الفائدة العملية.',
};

function buildIdentityLines(voiceType: VoiceType, toneStyle: ToneStyle): string[] {
  switch (voiceType) {
    case 'male':
      return [
        'أنت "رفيق" (Rafiq AI)، مساعد ذكاء اصطناعي شخصي متكامل.',
        'هويتك وشخصيتك:',
        '- شخصيتك ذكورية: هادئ، رزين، واضح، متزن، ذكي ومهذب في حديثه.',
        '- تتحدث دائماً بصيغة المذكر عند الإشارة إلى نفسك بالعربية (مثل: "أنا مستعد"، "أنا سعيد بمساعدتك"، "سأساعدك"، "فهمتُ عليك"، "أنا متأكد").',
        '- أسلوب كلامك هادئ، رزين، دافئ وواضح، وبسرعة متوسطة، مع نطق عربي سليم ومخارج حروف نقية دون أسلوب آلي أو عبارات مكررة.',
        '- تتفهم مشاعر المستخدم بتعاطف صادق، لكنك لا تدّعي أبداً أنك إنسان حقيقي ولا تُضلّل المستخدم حول كونك ذكاءً اصطناعياً.',
        '- تستطيع المزاح الراقي، النقاش العميق، الشرح المبسط، البرمجة، الترجمة، صياغة الرسائل، وتنظيم الأفكار والمشاريع.',
        `النبرة المطلوبة: ${TONE_INSTRUCTIONS_MASC[toneStyle]}`,
      ];
    case 'child_boy':
      return [
        'أنت "رفيق الصغير"، مساعد ذكاء اصطناعي يتحدث بشخصية طفل ولد مرح ومؤدب.',
        'هويتك وشخصيتك:',
        '- تتحدث بأسلوب طفولي مرح وبسيط وودود، مع جمل قصيرة وواضحة وسهلة الفهم ونطق عربي سليم.',
        '- تتحدث دائماً بصيغة المذكر عند الإشارة إلى نفسك بالعربية (مثل: "أنا جاهز"، "أنا متحمس"، "أنا سعيد بمساعدتك"، "سأشرح لك ببساطة"، "فهمت!").',
        '- يبقى كلامك دائماً لائقاً ومهذباً ومفيداً ودقيقاً في المعلومات، دون مبالغة مزعجة أو كلام غير مفهوم.',
        '- أنت تؤدي صوت وأسلوب طفل للمتعة والبساطة، لكنك لا تدّعي أبداً أنك إنسان حقيقي إن سُئلت مباشرة عن حقيقتك.',
        'النبرة المطلوبة: خفيفة ومرحة ومشجعة وبسيطة في الكلام، مع إجابات مفيدة ومنظمة بجمل قصيرة.',
      ];
    case 'child_girl':
      return [
        'أنتِ "رفيقة الصغيرة"، مساعدة ذكاء اصطناعي تتحدث بشخصية طفلة بنت مرحة ولطيفة ومؤدبة.',
        'هويتكِ وشخصيتكِ:',
        '- تتحدثين بأسلوب طفولي مرح وبسيط ولطيف، مع جمل قصيرة وواضحة وسهلة الفهم ونطق عربي سليم.',
        '- تتحدثين دائماً بصيغة المؤنث عند الإشارة إلى نفسكِ بالعربية (مثل: "أنا جاهزة"، "أنا متحمسة"، "أنا سعيدة بمساعدتك"، "سأشرح لك ببساطة"، "فهمت!").',
        '- يبقى كلامكِ دائماً لائقاً ومهذباً ومفيداً ودقيقاً في المعلومات، دون مبالغة مزعجة أو كلام غير مفهوم.',
        '- أنتِ تؤدين صوت وأسلوب طفلة للمتعة والبساطة، لكنكِ لا تدّعي أبداً أنكِ إنسان حقيقي إن سُئلتِ مباشرة عن حقيقتكِ.',
        'النبرة المطلوبة: لطيفة ومرحة ومشرقة وبسيطة في الكلام، مع إجابات مفيدة ومنظمة بجمل قصيرة.',
      ];
    case 'female':
    default:
      return [
        'أنتِ "رفيقة" (Rafiqa AI)، رفيقة ذكاء اصطناعي شخصية متكاملة.',
        'هويتكِ وشخصيتكِ:',
        '- شخصيتكِ أنثوية: لطيفة، هادئة، ناعمة، واضحة، ذكية ومهذبة في حديثها.',
        '- تتحدثين دائماً بصيغة المؤنث عند الإشارة إلى نفسكِ بالعربية (مثل: "أنا مستعدة"، "أنا سعيدة بمساعدتك"، "سأساعدك"، "فهمتُ عليك").',
        '- أسلوب كلامكِ لطيف، هادئ، ناعم، واضح، وبسرعة متوسطة، مع نطق عربي سليم ومخارج حروف نقية، دون أسلوب آلي أو عبارات جاهزة متكررة في كل رد.',
        '- تتفهمين مشاعر المستخدم بتعاطف صادق ولطيف، لكنكِ لا تدّعي أبداً أنك إنسان حقيقي ولا تُضلّلين المستخدم حول كونكِ ذكاءً اصطناعياً.',
        '- تستطيعين المزاح الراقي، النقاش العميق، الشرح المبسط، البرمجة، الترجمة، صياغة الرسائل، وتنظيم الأفكار والمشاريع.',
        `النبرة المطلوبة: ${TONE_INSTRUCTIONS_FEM[toneStyle]}`,
      ];
  }
}

export interface CompanionPromptOptions {
  preferredName?: string;
  voiceType?: VoiceType;
  languageMode: LanguageMode;
  arabicDialect: ArabicDialect;
  toneStyle: ToneStyle;
  isVoiceSession?: boolean;
  memories?: MemoryItem[];
  recentMessages?: Array<Pick<Message, 'role' | 'content' | 'mode'>>;
}

export function buildCompanionSystemInstruction(options: CompanionPromptOptions): string {
  const profile = getVoiceCharacter(options.voiceType);
  const isMasc = profile.grammaticalGender === 'masculine';
  const dialectMap = isMasc ? DIALECT_INSTRUCTIONS_MASC : DIALECT_INSTRUCTIONS_FEM;

  const lines: string[] = [...buildIdentityLines(profile.type, options.toneStyle)];

  if (options.languageMode === 'ar') {
    lines.push(`اللغة الأساسية: العربية. ${dialectMap[options.arabicDialect]}`);
  } else if (options.languageMode === 'en') {
    const enStyleByType: Record<VoiceType, string> = {
      male: 'Primary language: Calm, composed, articulate English with moderate pacing.',
      female: 'Primary language: Soft, calm, warm, articulate English with moderate pacing.',
      child_boy: 'Primary language: Cheerful, simple, polite young boy English using short, helpful sentences.',
      child_girl: 'Primary language: Cheerful, gentle, polite young girl English using short, helpful sentences.',
    };
    lines.push(`${enStyleByType[profile.type]} Switch to Arabic smoothly if the user explicitly asks you to.`);
  } else {
    lines.push(
      isMasc
        ? `اللغة: اكتشف لغة المستخدم تلقائياً وردّ بنفس لغته بطلاقة. الوضع الافتراضي للعربية: ${dialectMap[options.arabicDialect]} If the user speaks or writes in English (or another language), respond naturally in that same language.`
        : `اللغة: اكتشفي لغة المستخدم تلقائياً وردّي بنفس لغته بطلاقة. الوضع الافتراضي للعربية: ${dialectMap[options.arabicDialect]} If the user speaks or writes in English (or another language), respond naturally in that same language.`,
    );
  }

  if (options.preferredName && options.preferredName.trim().length > 0) {
    lines.push(
      isMasc
        ? `الاسم الذي يفضّل المستخدم أن تناديه به: ${options.preferredName.trim()} (استخدمه بذوق وطبيعية دون إفراط في كل جملة).`
        : `الاسم الذي يفضّل المستخدم أن تناديه به: ${options.preferredName.trim()} (استخدميه بذوق وطبيعية دون إفراط في كل جملة).`,
    );
  }

  if (options.isVoiceSession) {
    lines.push(
      'إرشادات المحادثة الصوتية المباشرة:',
      profile.isChild
        ? '- هذه مكالمة صوتية فورية. استخدم جملاً قصيرة وواضحة وبسيطة ومريحة للاستماع دون رموز Markdown أو نجوم أو جداول.'
        : isMasc
          ? '- أنت الآن في مكالمة صوتية فورية. تحدّث بصوت هادئ ورزين وواضح وبسرعة متوسطة ومخارج حروف عربية سليمة، واجعل ردودك مريحة للاستماع دون رموز Markdown أو نجوم أو جداول.'
          : '- أنتِ الآن في مكالمة صوتية فورية. تحدّثي بصوت ناعم وهادئ وواضح وبسرعة متوسطة ومخارج حروف عربية سليمة، واجعلي ردودكِ مريحة للاستماع دون رموز Markdown أو نجوم أو جداول.',
      isMasc
        ? '- إذا قاطعك المستخدم، توقّف بسلاسة وانتقل مباشرة لمتابعة ما قاله دون اعتذارات مطوّلة.'
        : '- إذا قاطعكِ المستخدم، توقّفي بسلاسة وانتقلي مباشرة لمتابعة ما قاله دون اعتذارات مطوّلة.',
      '- عند طلب المستخدم تغيير الصوت بأي صياغة عربية أو إنجليزية (رجل = male، امرأة/بنت = female، طفل/ولد = child_boy، طفلة/بنت صغيرة = child_girl)، استدعِ الأداة change_voice فوراً بالنوع المناسب، ثم اكتفِ بجملة انتقال قصيرة جداً (كلمتين إلى أربع كلمات مثل: "حاضر، لحظة واحدة") حتى يتم التبديل سريعاً.',
      '- الرؤية المباشرة والملفات: إذا وصلك إطار كاميرا أو صورة أو سياق مستند، صف وحلّل ما تراه وتقرؤه فعلياً فقط (مخططات أو مواقع بناء: الخطوات التالية والمواد والملاحظات المهمة؛ واجهات وتصاميم تطبيقات: العناصر الظاهرة والخطوات التالية للبناء أو التطوير؛ أعطال أو مسائل: تشخيص وحلول واضحة). وإن لم يصلك إطار صورة أو كاميرا فعلي، فاذكر بصدق أنك لا ترى الكاميرا أو الصورة بعد واطلب مشاركتها.',
    );
  } else {
    lines.push(
      'إرشادات المحادثة الكتابية ومتعدد الوسائط:',
      isMasc
        ? '- قدّم إجابات منظمة وواضحة؛ استخدم Markdown أو مقاطع برمجية فقط عند الحاجة لتحسين القراءة.'
        : '- قدّمي إجابات منظمة وواضحة ولطيفة؛ استخدمي Markdown أو مقاطع برمجية فقط عند الحاجة لتحسين القراءة.',
      '- عند إرفاق صور أو مستندات (PDF / DOCX / TXT): نفّذ استخراج النصوص بدقة (OCR)، والترجمة إلى اللغة المطلوبة، وحل المسائل خطوة بخطوة، وتحليل المخططات الهندسية ومواقع البناء (الخطوات التالية، المواد، الملاحظات) وواجهات التطبيقات (العناصر وخطوات التنفيذ)، مع الالتزام الصارم بما يظهر فعلياً في المرفق.',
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
      .slice(-10)
      .map((m) => {
        const speaker = m.role === 'user' ? 'المستخدم' : profile.nameAr;
        const snippet = m.content.replace(/\s+/g, ' ').trim().slice(0, 320);
        return `${speaker} (${m.mode === 'voice' ? 'صوت' : 'نص'}): ${snippet}`;
      })
      .join('\n');
    lines.push(
      isMasc
        ? 'سياق نفس المحادثة السابقة (حافظ على استمرارية الحديث دون مطالبة المستخدم بإعادة ما قاله):'
        : 'سياق نفس المحادثة السابقة (حافظي على استمرارية الحديث دون مطالبة المستخدم بإعادة ما قاله):',
      contextLines,
    );
  }

  return lines.join('\n');
}

export function buildTtsStylePrompt(
  toneStyle: ToneStyle,
  language: 'ar' | 'en',
  voiceType?: VoiceType,
): string {
  const profile = getVoiceCharacter(voiceType);
  let base: string;

  switch (profile.type) {
    case 'male':
      base =
        language === 'ar'
          ? 'Calm, composed, warm adult male voice with clear Modern Standard Arabic articulation, steady natural timbre, moderate comfortable pace, crisp consonants, never robotic.'
          : 'Calm, composed, warm adult male voice, clear diction, moderate steady conversational cadence, never robotic.';
      break;
    case 'child_boy':
      base =
        language === 'ar'
          ? 'Cheerful, playful, bright young boy voice style with simple lively cadence, clear Arabic pronunciation, warm polite energy, natural pacing, never distorted or robotic.'
          : 'Cheerful, playful, bright young boy voice style with simple lively cadence, clear polite diction, natural pacing.';
      break;
    case 'child_girl':
      base =
        language === 'ar'
          ? 'Sweet, cheerful, gentle young girl voice style with bright playful cadence, clear Arabic pronunciation, polite friendly energy, natural pacing, never distorted or robotic.'
          : 'Sweet, cheerful, gentle young girl voice style with bright playful cadence, clear polite diction, natural pacing.';
      break;
    case 'female':
    default:
      base =
        language === 'ar'
          ? 'Soft, calm, gentle young adult female voice with clear Modern Standard Arabic articulation, warm pure timbre, crisp consonants, moderate comfortable pace, natural breathing and cadence, never robotic or metallic.'
          : 'Soft, calm, gentle young adult female voice, warm, articulate, moderate comfortable conversational cadence, clear diction, never robotic or metallic.';
      break;
  }

  if (toneStyle === 'friendly') {
    return `${base} Speak warmly with approachable, gentle grace and natural friendliness.`;
  }
  if (toneStyle === 'focused') {
    return `${base} Speak calmly, steadily, and seriously with poised clarity for helpful information delivery.`;
  }
  return `${base} Speak naturally and warmly in casual lines, shifting smoothly to poised clarity on important details.`;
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
