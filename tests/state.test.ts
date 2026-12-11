import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getReconnectDelayMs,
  INITIAL_AUTH_STATE,
  reduceAuthState,
  transitionCompanionState,
  validateEmailPasswordInput,
} from '../packages/shared/state';

test('companion voice state machine handles live start, speaking, barge-in interrupt, and reconnect', () => {
  let state = transitionCompanionState('idle', { type: 'START_LIVE' });
  assert.equal(state, 'connecting');
  state = transitionCompanionState(state, { type: 'LIVE_READY' });
  assert.equal(state, 'listening');
  state = transitionCompanionState(state, { type: 'SPEAKING_START' });
  assert.equal(state, 'speaking');
  state = transitionCompanionState(state, { type: 'INTERRUPT', liveActive: true });
  assert.equal(state, 'listening');
  state = transitionCompanionState(state, { type: 'DISCONNECTED', willRetry: true });
  assert.equal(state, 'reconnecting');
  state = transitionCompanionState(state, { type: 'STOP' });
  assert.equal(state, 'idle');
});

test('reduceAuthState never logs out an authenticated user if profile hydration fails', () => {
  const signedIn = reduceAuthState(INITIAL_AUTH_STATE, {
    type: 'AUTH_SIGNED_IN',
    uid: 'user-123',
    email: 'karim@example.com',
    displayName: 'Karim',
    emailVerified: true,
  });
  assert.equal(signedIn.status, 'authenticated');

  const afterError = reduceAuthState(signedIn, {
    type: 'PROFILE_HYDRATION_FAILED',
    message: 'Temporary offline error',
  });
  assert.equal(afterError.status, 'authenticated');
  assert.equal(afterError.uid, 'user-123');
  assert.equal(afterError.hydrationError, 'Temporary offline error');

  const recovered = reduceAuthState(afterError, {
    type: 'PROFILE_HYDRATED',
    displayName: 'Karim N.',
  });
  assert.equal(recovered.status, 'authenticated');
  assert.equal(recovered.hydrationError, null);
  assert.equal(recovered.displayName, 'Karim N.');
});

test('validateEmailPasswordInput rejects empty or malformed inputs', () => {
  assert.ok(validateEmailPasswordInput({ email: '', password: '', mode: 'login', lang: 'ar' }));
  assert.ok(validateEmailPasswordInput({ email: 'bad-email', password: 'password123', mode: 'login', lang: 'en' }));
  assert.ok(validateEmailPasswordInput({ email: 'a@b.com', password: 'short', mode: 'register', displayName: 'Ali', lang: 'ar' }));
  assert.ok(validateEmailPasswordInput({ email: 'a@b.com', password: 'password123', mode: 'register', displayName: 'A', lang: 'en' }));
  assert.equal(validateEmailPasswordInput({ email: 'a@b.com', password: 'password123', mode: 'login', lang: 'ar' }), null);
  assert.equal(validateEmailPasswordInput({ email: 'a@b.com', password: '', mode: 'reset', lang: 'ar' }), null);
});

test('getReconnectDelayMs scales exponentially with an upper cap', () => {
  assert.ok(getReconnectDelayMs(0) < getReconnectDelayMs(1));
  assert.ok(getReconnectDelayMs(1) < getReconnectDelayMs(2));
  assert.ok(getReconnectDelayMs(10) <= 8000);
});
