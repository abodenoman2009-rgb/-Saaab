import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompanionSystemInstruction,
  buildTtsStylePrompt,
  containsSensitiveInfo,
  detectLanguage,
  estimateUsageCostUsd,
  mergeConversationMode,
  normalizeConversationTitle,
  stripMarkdownForSpeech,
} from '../packages/shared/persona';
import { CURATED_VOICES, DEFAULT_VOICE_ID } from '../packages/shared/types';
import {
  buildVoiceSwitchGreetingPrompt,
  clampChildPitchSemitones,
  getEffectivePitchSemitones,
  MAX_CHILD_PITCH_SEMITONES,
  parseChangeVoiceArgs,
  VOICE_CHARACTER_TABLE,
} from '../packages/shared/voiceProfiles';
import { liveStartMessageSchema } from '../server/validation';

test('detectLanguage accurately classifies Arabic and English text', () => {
  assert.equal(detectLanguage('مرحباً رفيق، كيف حالك اليوم؟'), 'ar');
  assert.equal(detectLanguage('Hello Rafiq, help me refactor this hook.'), 'en');
  assert.equal(detectLanguage('12345', 'ar'), 'ar');
  assert.equal(detectLanguage('   ', 'en'), 'en');
});

test('containsSensitiveInfo blocks credentials, OTP phrasing, API keys, and card numbers', () => {
  assert.equal(containsSensitiveInfo('My favorite programming language is TypeScript'), false);
  assert.equal(containsSensitiveInfo('اسمي كريم وأحب القهوة المختصة'), false);
  assert.equal(containsSensitiveInfo('AIzaSyD-exampleSecretKey1234567890'), true);
  assert.equal(containsSensitiveInfo('كلمة المرور الخاصة بي هي 99887766'), true);
  assert.equal(containsSensitiveInfo('4532 1234 5678 9012'), true);
  assert.equal(containsSensitiveInfo('password: supersecretvalue'), true);
});

test('buildCompanionSystemInstruction embeds dialect, preferred name, memories, and voice context', () => {
  const prompt = buildCompanionSystemInstruction({
    preferredName: 'كريم',
    languageMode: 'auto',
    arabicDialect: 'ar-Gulf',
    toneStyle: 'balanced',
    isVoiceSession: true,
    memories: [
      {
        id: 'm1',
        userId: 'u1',
        category: 'project',
        content: 'يبني تطبيق رفيق الذكي',
        source: 'manual',
        pinned: true,
        keywords: ['تطبيق'],
        createdAt: '',
        updatedAt: '',
      },
    ],
    recentMessages: [{ role: 'user', content: 'نكمل الحديث عن التصميم', mode: 'text' }],
  });

  assert.match(prompt, /كريم/);
  assert.match(prompt, /خليجي/);
  assert.match(prompt, /يبني تطبيق رفيق الذكي/);
  assert.match(prompt, /نكمل الحديث عن التصميم/);
  assert.match(prompt, /رفيقة/);
  assert.match(prompt, /صيغة المؤنث/);
  assert.match(prompt, /لا تدّعي أبداً أنك إنسان حقيقي/);
});

test('default voice is soft female Aoede with Leda and Zephyr alternatives', () => {
  assert.equal(DEFAULT_VOICE_ID, 'Aoede');
  const byId = new Map(CURATED_VOICES.map((v) => [v.id, v]));
  assert.equal(byId.get('Aoede')?.gender, 'female');
  assert.equal(byId.get('Leda')?.gender, 'female');
  assert.equal(byId.get('Zephyr')?.gender, 'female');
});

test('stripMarkdownForSpeech removes code fences and links cleanly', () => {
  const cleaned = stripMarkdownForSpeech('## عنوان\nاقرأ [الرابط](https://example.com) و `const x = 1` ```js\nalert(1)\n```');
  assert.ok(!cleaned.includes('```'));
  assert.ok(!cleaned.includes('https://example.com'));
  assert.match(cleaned, /عنوان/);
  assert.match(cleaned, /الرابط/);
});

test('buildTtsStylePrompt adapts soft female tone style', () => {
  assert.match(buildTtsStylePrompt('friendly', 'ar'), /female/i);
  assert.match(buildTtsStylePrompt('friendly', 'ar'), /warmly/i);
  assert.match(buildTtsStylePrompt('focused', 'en'), /seriously/i);
});

test('normalizeConversationTitle trims markdown and bounds length', () => {
  assert.equal(normalizeConversationTitle('   ', 'ar'), 'محادثة جديدة');
  assert.equal(normalizeConversationTitle('**خطة الأسبوع**', 'ar'), 'خطة الأسبوع');
  assert.ok(normalizeConversationTitle('أ'.repeat(90), 'ar').length <= 58);
});

test('mergeConversationMode tracks seamless text + voice switching', () => {
  assert.equal(mergeConversationMode(null, 'text', 0), 'text');
  assert.equal(mergeConversationMode('text', 'text', 2), 'text');
  assert.equal(mergeConversationMode('text', 'voice', 2), 'mixed');
  assert.equal(mergeConversationMode('voice', 'text', 1), 'mixed');
});

test('estimateUsageCostUsd returns non-negative precise USD estimates', () => {
  assert.ok(estimateUsageCostUsd({ kind: 'chat', inputTokens: 1000, outputTokens: 500 }) > 0);
  assert.ok(estimateUsageCostUsd({ kind: 'tts', ttsChars: 500 }) > 0);
  assert.ok(estimateUsageCostUsd({ kind: 'live', audioSeconds: 60 }) > 0);
  assert.equal(estimateUsageCostUsd({ kind: 'chat', inputTokens: -10, outputTokens: 0 }), 0);
});

test('VOICE_CHARACTER_TABLE maps all four voice types to expected voices and genders', () => {
  assert.equal(VOICE_CHARACTER_TABLE.male.voiceId, 'Charon');
  assert.equal(VOICE_CHARACTER_TABLE.male.grammaticalGender, 'masculine');
  assert.equal(VOICE_CHARACTER_TABLE.male.isChild, false);

  assert.equal(VOICE_CHARACTER_TABLE.female.voiceId, 'Aoede');
  assert.equal(VOICE_CHARACTER_TABLE.female.grammaticalGender, 'feminine');
  assert.equal(VOICE_CHARACTER_TABLE.female.isChild, false);

  assert.equal(VOICE_CHARACTER_TABLE.child_boy.voiceId, 'Puck');
  assert.equal(VOICE_CHARACTER_TABLE.child_boy.grammaticalGender, 'masculine');
  assert.equal(VOICE_CHARACTER_TABLE.child_boy.isChild, true);

  assert.equal(VOICE_CHARACTER_TABLE.child_girl.voiceId, 'Leda');
  assert.equal(VOICE_CHARACTER_TABLE.child_girl.grammaticalGender, 'feminine');
  assert.equal(VOICE_CHARACTER_TABLE.child_girl.isChild, true);
});

test('parseChangeVoiceArgs validates and normalizes voice_type arguments strictly', () => {
  assert.equal(parseChangeVoiceArgs({ voice_type: 'male' }), 'male');
  assert.equal(parseChangeVoiceArgs({ voice_type: ' FEMALE ' }), 'female');
  assert.equal(parseChangeVoiceArgs({ voice_type: 'child_boy' }), 'child_boy');
  assert.equal(parseChangeVoiceArgs({ voice_type: 'Child_Girl' }), 'child_girl');
  assert.equal(parseChangeVoiceArgs({ voice_type: 'robot' }), null);
  assert.equal(parseChangeVoiceArgs({ voiceType: 'male' }), null);
  assert.equal(parseChangeVoiceArgs(null), null);
});

test('child pitch shift stays disabled by default, applies only to child voices, and clamps to max semitones', () => {
  assert.equal(MAX_CHILD_PITCH_SEMITONES, 4);
  assert.equal(getEffectivePitchSemitones('child_boy', false), 0);
  assert.equal(getEffectivePitchSemitones('child_girl', false), 0);
  assert.equal(getEffectivePitchSemitones('male', true), 0);
  assert.equal(getEffectivePitchSemitones('female', true), 0);

  const boyShift = getEffectivePitchSemitones('child_boy', true);
  const girlShift = getEffectivePitchSemitones('child_girl', true);
  assert.ok(boyShift >= 2 && boyShift <= 4);
  assert.ok(girlShift >= 2 && girlShift <= 4);

  assert.equal(clampChildPitchSemitones(12), 4);
  assert.equal(clampChildPitchSemitones(-3), 0);
  assert.equal(clampChildPitchSemitones(Number.NaN), 0);
});

test('buildCompanionSystemInstruction switches Arabic grammatical gender and registers change_voice guidance', () => {
  const malePrompt = buildCompanionSystemInstruction({
    languageMode: 'ar',
    arabicDialect: 'ar-MSA',
    toneStyle: 'balanced',
    voiceType: 'male',
    isVoiceSession: true,
    memories: [],
  });
  assert.match(malePrompt, /صيغة المذكر/);
  assert.match(malePrompt, /رفيق/);
  assert.match(malePrompt, /change_voice/);

  const girlPrompt = buildCompanionSystemInstruction({
    languageMode: 'ar',
    arabicDialect: 'ar-MSA',
    toneStyle: 'friendly',
    voiceType: 'child_girl',
    isVoiceSession: true,
    memories: [],
  });
  assert.match(girlPrompt, /صيغة المؤنث/);
  assert.match(girlPrompt, /رفيقة الصغيرة/);
  assert.match(girlPrompt, /طفول/);
});

test('buildVoiceSwitchGreetingPrompt and liveStartMessageSchema accept voice switching fields', () => {
  const greetingAr = buildVoiceSwitchGreetingPrompt('child_boy', 'ar', 'سعد');
  assert.match(greetingAr, /طفل/);
  assert.match(greetingAr, /سعد/);

  const parsed = liveStartMessageSchema.parse({
    type: 'start',
    voiceType: 'child_girl',
    voiceId: 'Leda',
    languageMode: 'ar',
    arabicDialect: 'ar-MSA',
    toneStyle: 'balanced',
    greetingPrompt: greetingAr,
    recentMessages: [{ role: 'user', content: 'مرحباً' }],
  });
  assert.equal(parsed.voiceType, 'child_girl');
  assert.equal(parsed.voiceId, 'Leda');
  assert.equal(parsed.greetingPrompt, greetingAr);
});

