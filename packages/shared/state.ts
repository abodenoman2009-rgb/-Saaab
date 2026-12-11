import type { AuthSessionState, CompanionState } from './types';

export type CompanionEvent =
  | { type: 'START_LIVE' }
  | { type: 'LIVE_READY' }
  | { type: 'USER_SPEAKING' }
  | { type: 'THINKING_START' }
  | { type: 'SPEAKING_START' }
  | { type: 'SPEAKING_END'; liveActive: boolean }
  | { type: 'INTERRUPT'; liveActive: boolean }
  | { type: 'DISCONNECTED'; willRetry: boolean }
  | { type: 'ERROR' }
  | { type: 'STOP' };

export function transitionCompanionState(
  current: CompanionState,
  event: CompanionEvent,
): CompanionState {
  switch (event.type) {
    case 'START_LIVE':
      return 'connecting';
    case 'LIVE_READY':
      return 'listening';
    case 'USER_SPEAKING':
      return current === 'idle' ? 'idle' : 'listening';
    case 'THINKING_START':
      return 'thinking';
    case 'SPEAKING_START':
      return 'speaking';
    case 'SPEAKING_END':
      return event.liveActive ? 'listening' : 'idle';
    case 'INTERRUPT':
      return event.liveActive ? 'listening' : 'idle';
    case 'DISCONNECTED':
      return event.willRetry ? 'reconnecting' : 'idle';
    case 'ERROR':
      return 'error';
    case 'STOP':
      return 'idle';
  }
}

export type AuthEvent =
  | {
      type: 'AUTH_SIGNED_IN';
      uid: string;
      email: string | null;
      displayName: string;
      emailVerified: boolean;
    }
  | { type: 'AUTH_SIGNED_OUT' }
  | { type: 'PROFILE_HYDRATION_FAILED'; message: string }
  | { type: 'PROFILE_HYDRATED'; displayName?: string };

export const INITIAL_AUTH_STATE: AuthSessionState = {
  status: 'loading',
  uid: null,
  email: null,
  displayName: '',
  emailVerified: false,
  hydrationError: null,
};

/**
 * Auth lifecycle reducer guaranteeing that transient profile/database hydration
 * failures never sign an authenticated user out automatically.
 */
export function reduceAuthState(
  state: AuthSessionState,
  event: AuthEvent,
): AuthSessionState {
  switch (event.type) {
    case 'AUTH_SIGNED_IN':
      return {
        status: 'authenticated',
        uid: event.uid,
        email: event.email,
        displayName: event.displayName,
        emailVerified: event.emailVerified,
        hydrationError: null,
      };
    case 'AUTH_SIGNED_OUT':
      return {
        status: 'guest',
        uid: null,
        email: null,
        displayName: '',
        emailVerified: false,
        hydrationError: null,
      };
    case 'PROFILE_HYDRATION_FAILED':
      if (state.status !== 'authenticated') return state;
      return {
        ...state,
        hydrationError: event.message,
      };
    case 'PROFILE_HYDRATED':
      if (state.status !== 'authenticated') return state;
      return {
        ...state,
        displayName: event.displayName?.trim() ? event.displayName.trim() : state.displayName,
        hydrationError: null,
      };
  }
}

export function validateEmailPasswordInput(params: {
  email: string;
  password: string;
  mode: 'login' | 'register' | 'reset';
  displayName?: string;
  lang: 'ar' | 'en';
}): string | null {
  const email = params.email.trim();
  const isAr = params.lang === 'ar';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return isAr ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.';
  }
  if (params.mode === 'reset') return null;

  if (params.mode === 'register' && (!params.displayName || params.displayName.trim().length < 2)) {
    return isAr ? 'يرجى إدخال الاسم (حرفين على الأقل).' : 'Please enter your name (at least 2 characters).';
  }
  if (!params.password || params.password.length < 8) {
    return isAr
      ? 'كلمة المرور يجب أن تحتوي على 8 أحرف على الأقل.'
      : 'Password must be at least 8 characters long.';
  }
  return null;
}

export function getReconnectDelayMs(attempt: number, baseMs = 900, maxMs = 8000): number {
  const boundedAttempt = Math.max(0, Math.min(attempt, 5));
  return Math.min(maxMs, Math.round(baseMs * Math.pow(2, boundedAttempt)));
}
