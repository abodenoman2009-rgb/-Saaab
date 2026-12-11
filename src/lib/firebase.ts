import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  deleteUser,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

function createFirestoreClient(): Firestore {
  try {
    // Auto-detect long polling avoids silent offline stalls inside sandboxed iframes or strict proxies.
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_QUOTA_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore client appears offline. Verify Firebase configuration.');
    }
  }
}

export const firebaseAuthActions = {
  signInWithGoogle: () => signInWithPopup(auth, googleProvider),
  signInWithEmail: (email: string, password: string) =>
    signInWithEmailAndPassword(auth, email.trim(), password),
  async registerWithEmail(email: string, password: string, displayName: string) {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
    await sendEmailVerification(cred.user);
    return cred;
  },
  sendVerification: async () => {
    if (!auth.currentUser) throw new Error('Not signed in.');
    await sendEmailVerification(auth.currentUser);
  },
  reloadCurrentUser: async () => {
    if (!auth.currentUser) return null;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    return auth.currentUser;
  },
  resetPassword: (email: string) => sendPasswordResetEmail(auth, email.trim()),
  logOut: () => signOut(auth),
  deleteCurrentUser: async () => {
    if (!auth.currentUser) throw new Error('Not signed in.');
    await deleteUser(auth.currentUser);
  },
};

export function mapAuthErrorMessage(error: unknown, lang: 'ar' | 'en'): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const isAr = lang === 'ar';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return isAr ? 'تم إغلاق نافذة تسجيل الدخول قبل الإكمال.' : 'Sign-in window was closed before completing.';
    case 'auth/popup-blocked':
      return isAr
        ? 'حظر المتصفح النافذة المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة.'
        : 'Your browser blocked the sign-in popup. Please allow popups and retry.';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      return isAr
        ? `النطاق الحالي (${host}) غير مضاف ضمن النطاقات المصرّح بها في إعدادات المصادقة لمشروع Firebase.`
        : `This domain (${host}) is not listed under Authorized domains in Firebase Authentication settings.`;
    }
    case 'auth/network-request-failed':
      return isAr
        ? 'تعذّر الاتصال بخدمة تسجيل الدخول. تحقّق من اتصالك بالإنترنت ثم أعد المحاولة.'
        : 'Could not reach the sign-in service. Check your connection and try again.';
    case 'auth/web-storage-unsupported':
      return isAr
        ? 'المتصفح يمنع تخزين الجلسة في هذه النافذة. فعّل ملفات تعريف الارتباط أو افتح التطبيق في تبويب مستقل.'
        : 'Browser storage is blocked in this frame. Enable storage/cookies or open the app in a separate tab.';
    case 'auth/operation-not-allowed':
      return isAr
        ? 'تسجيل الدخول بالبريد الإلكتروني وكلمة المرور غير مفعّل بعد في مشروع Firebase. يمكنك المتابعة بحساب Google أو تفعيل Email/Password من Firebase Console → Authentication.'
        : 'Email/password sign-in is not enabled yet in Firebase. Continue with Google or enable Email/Password in Firebase Console → Authentication.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return isAr
        ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
        : 'Incorrect email address or password.';
    case 'auth/email-already-in-use':
      return isAr
        ? 'هذا البريد الإلكتروني مستخدم بالفعل. جرّب تسجيل الدخول أو استعادة كلمة المرور.'
        : 'This email is already registered. Try signing in or resetting your password.';
    case 'auth/weak-password':
      return isAr ? 'كلمة المرور ضعيفة جداً. اختر كلمة مرور أقوى.' : 'Password is too weak. Please choose a stronger one.';
    case 'auth/too-many-requests':
      return isAr
        ? 'محاولات متكررة كثيرة. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.'
        : 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/requires-recent-login':
      return isAr
        ? 'لحماية حسابك، يرجى تسجيل الخروج ثم الدخول مجدداً قبل حذف الحساب.'
        : 'For your security, please sign out and sign in again before deleting your account.';
    default:
      return isAr
        ? 'تعذّر إتمام عملية المصادقة. يرجى المحاولة مرة أخرى.'
        : 'Authentication could not be completed. Please try again.';
  }
}

export function mapFirestoreSyncError(error: unknown, lang: 'ar' | 'en'): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const isAr = lang === 'ar';

  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return isAr
      ? `تم بلوغ الحد اليومي المجاني لقاعدة البيانات السحابية. يتجدد الحد غداً، أو يمكنك الترقية من: ${FIREBASE_QUOTA_UPGRADE_URL}`
      : `Daily free cloud database quota reached. It resets tomorrow, or upgrade here: ${FIREBASE_QUOTA_UPGRADE_URL}`;
  }
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return isAr
      ? 'تم رفض المزامنة بسبب صلاحيات الوصول. تأكّد من تفعيل بريدك الإلكتروني ثم اضغط على «مزامنة الآن».'
      : 'Sync was denied by database permissions. Verify your email address and tap Sync now.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return isAr
      ? 'لا يمكن الوصول إلى السحابة حالياً. تبقى محادثاتك محفوظة محلياً وستُعاد المزامنة عند عودة الاتصال.'
      : 'Cloud storage is temporarily unreachable. Your work stays safe here and will sync once connected.';
  }
  return isAr
    ? 'أنت مسجّل الدخول، لكن تعذّر إكمال المزامنة السحابية الآن. يمكنك إعادة المحاولة دون فقدان جلستك.'
    : 'You remain signed in, though cloud sync hit a temporary issue. Retry whenever ready.';
}
