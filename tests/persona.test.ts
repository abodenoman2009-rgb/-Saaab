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
  assert.match(prompt, /لا تدّعي أبداً أنك إنسان حقيقي/);
});

test('stripMarkdownForSpeech removes code fences and links cleanly', () => {
  const cleaned = stripMarkdownForSpeech('## عنوان\nاقرأ [الرابط](https://example.com) و `const x = 1` ```js\nalert(1)\n```');
  assert.ok(!cleaned.includes('```'));
  assert.ok(!cleaned.includes('https://example.com'));
  assert.match(cleaned, /عنوان/);
  assert.match(cleaned, /الرابط/);
});

test('buildTtsStylePrompt adapts tone style', () => {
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
