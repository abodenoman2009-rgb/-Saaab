import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chatStreamRequestSchema,
  liveClientMessageSchema,
  sanitizeApiError,
  ttsRequestSchema,
} from '../server/validation';

test('chatStreamRequestSchema enforces non-empty message and fills defaults', () => {
  assert.equal(chatStreamRequestSchema.safeParse({ message: '   ' }).success, false);
  const ok = chatStreamRequestSchema.safeParse({ message: 'مرحباً' });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.languageMode, 'auto');
    assert.equal(ok.data.arabicDialect, 'ar-MSA');
  }
});

test('ttsRequestSchema rejects invalid voice identifiers containing injection characters', () => {
  assert.equal(ttsRequestSchema.safeParse({ text: 'مرحباً', voiceId: '../etc/passwd' }).success, false);
  assert.equal(ttsRequestSchema.safeParse({ text: 'مرحباً', voiceId: 'Charon' }).success, true);
});

test('liveClientMessageSchema validates discriminated union payloads', () => {
  assert.equal(liveClientMessageSchema.safeParse({ type: 'start', voiceId: 'Charon' }).success, true);
  assert.equal(liveClientMessageSchema.safeParse({ type: 'audio', data: 'AAAA' }).success, true);
  assert.equal(liveClientMessageSchema.safeParse({ type: 'interrupt' }).success, true);
  assert.equal(liveClientMessageSchema.safeParse({ type: 'unknown' }).success, false);
});

test('sanitizeApiError maps provider failures without exposing internal secrets', () => {
  const missing = sanitizeApiError(new Error('GEMINI_API_KEY is not configured'));
  assert.equal(missing.status, 503);
  const quota = sanitizeApiError(new Error('429 RESOURCE_EXHAUSTED on key AIzaSecret123'));
  assert.equal(quota.status, 429);
  assert.ok(!quota.message.includes('AIzaSecret123'));
});
