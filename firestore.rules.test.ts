import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Static structural assertion suite verifying the "Dirty Dozen" security gates
 * encoded in firestore.rules (no Firebase Emulator daemon required in CI container).
 */
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

test('firestore.rules exists and declares rules_version 2 with default deny catch-all', () => {
  const src = fs.readFileSync(rulesPath, 'utf8');
  assert.match(src, /rules_version\s*=\s*'2';/);
  assert.match(src, /match\s+\/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules enforces verified ownership, path ID validation, and strict collection coverage', () => {
  const src = fs.readFileSync(rulesPath, 'utf8');
  assert.match(src, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(src, /function isValidId\(id\)/);
  assert.match(src, /\^\[a-zA-Z0-9_\\\\-\]\+\$/);
  for (const col of [
    'match /users/{userId}',
    'match /settings/{settingId}',
    'match /conversations/{conversationId}',
    'match /messages/{messageId}',
    'match /voiceSessions/{sessionId}',
    'match /memories/{memoryId}',
    'match /apiUsage/{usageId}',
    'match /sessions/{sessionId}',
    'match /subscriptions/{subId}',
  ]) {
    assert.ok(src.includes(col), `Missing match block: ${col}`);
  }
});

test('firestore.rules locks roles, timestamps, terminal voice sessions, revoked device sessions, and immutable logs', () => {
  const src = fs.readFileSync(rulesPath, 'utf8');
  assert.match(src, /data\.role\s*==\s*'user'/);
  assert.match(src, /incoming\(\)\.createdAt\s*==\s*request\.time/);
  assert.match(src, /existing\(\)\.status\s*!=\s*'ended'/);
  assert.match(src, /existing\(\)\.revoked\s*==\s*false/);
  assert.match(src, /listVal\.size\(\)\s*<=\s*12/);
  assert.ok(!/allow\s+(read|list):\s*if\s+isSignedIn\(\)\s*;/.test(src), 'Blanket signed-in read detected');
});
