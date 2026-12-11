import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePreviewUrl } from '../packages/shared/preview.ts';

test('validatePreviewUrl accepts valid HTTPS URLs and prepends https when omitted', () => {
  const a = validatePreviewUrl('example.com/demo', 'ar');
  assert.equal(a.ok, true);
  assert.equal(a.url, 'https://example.com/demo');

  const b = validatePreviewUrl('https://wikipedia.org', 'en');
  assert.equal(b.ok, true);
  assert.equal(b.url, 'https://wikipedia.org/');
});

test('validatePreviewUrl blocks unsafe schemes and private network addresses', () => {
  assert.equal(validatePreviewUrl('javascript:alert(1)', 'en').ok, false);
  assert.equal(validatePreviewUrl('data:text/html,<h1>x</h1>', 'en').ok, false);
  assert.equal(validatePreviewUrl('http://example.com', 'ar').ok, false);
  assert.equal(validatePreviewUrl('https://localhost:3000', 'ar').ok, false);
  assert.equal(validatePreviewUrl('https://127.0.0.1/admin', 'en').ok, false);
  assert.equal(validatePreviewUrl('https://192.168.1.1', 'en').ok, false);
  assert.equal(validatePreviewUrl('', 'ar').ok, false);
});
