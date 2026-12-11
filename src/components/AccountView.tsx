import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Loader2,
  LogOut,
  Monitor,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import { validateEmailPasswordInput } from '../../packages/shared/state';
import type { SyncStatus } from '../../packages/shared/sync';
import type {
  AuthSessionState,
  ThemeMode,
  UILanguage,
  UserSessionInfo,
} from '../../packages/shared/types';
import { firebaseAuthActions, mapAuthErrorMessage } from '../lib/firebase';

interface AccountViewProps {
  t: Dictionary;
  lang: UILanguage;
  theme: ThemeMode;
  authState: AuthSessionState;
  syncStatus: SyncStatus;
  syncError: string | null;
  syncNotice: string | null;
  lastSyncedAt: string | null;
  preferredName: string;
  sessions: UserSessionInfo[];
  onSavePreferredName: (name: string) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeLang: (lang: UILanguage) => void;
  onRetryHydration: () => void;
  onRefreshVerification: () => Promise<boolean>;
  onSignOut: () => Promise<void>;
  onSignOutAll: () => Promise<void>;
  onExportData: () => void;
  onClearChats: () => Promise<void>;
  onClearMemories: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

export function AccountView({
  t,
  lang,
  theme,
  authState,
  syncStatus,
  syncError,
  syncNotice,
  lastSyncedAt,
  preferredName,
  sessions,
  onSavePreferredName,
  onChangeTheme,
  onChangeLang,
  onRetryHydration,
  onRefreshVerification,
  onSignOut,
  onSignOutAll,
  onExportData,
  onClearChats,
  onClearMemories,
  onDeleteAccount,
}: AccountViewProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const [nameDraft, setNameDraft] = useState(preferredName);
  const [nameSaved, setNameSaved] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'chats' | 'memories' | 'account' | null>(null);
  const [dangerBusy, setDangerBusy] = useState(false);

  useEffect(() => {
    setNameDraft(preferredName);
  }, [preferredName]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthMsg(null);
    try {
      await firebaseAuthActions.signInWithGoogle();
    } catch (error) {
      setAuthMsg({ kind: 'error', text: mapAuthErrorMessage(error, lang) });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateEmailPasswordInput({
      email,
      password,
      mode: authTab,
      displayName: fullName,
      lang,
    });
    if (validationError) {
      setAuthMsg({ kind: 'error', text: validationError });
      return;
    }

    setAuthBusy(true);
    setAuthMsg(null);
    try {
      if (authTab === 'login') {
        await firebaseAuthActions.signInWithEmail(email, password);
      } else if (authTab === 'register') {
        await firebaseAuthActions.registerWithEmail(email, password, fullName);
        setAuthMsg({ kind: 'info', text: t.verifyEmailNotice });
      } else {
        await firebaseAuthActions.resetPassword(email);
        setAuthMsg({ kind: 'info', text: t.resetSent });
      }
    } catch (error) {
      setAuthMsg({ kind: 'error', text: mapAuthErrorMessage(error, lang) });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setAuthBusy(true);
    setAuthMsg(null);
    try {
      await firebaseAuthActions.sendVerification();
      setAuthMsg({
        kind: 'info',
        text: lang === 'ar' ? 'أُعيد إرسال رسالة التحقق إلى بريدك الإلكتروني.' : 'Verification email sent again.',
      });
    } catch (error) {
      setAuthMsg({ kind: 'error', text: mapAuthErrorMessage(error, lang) });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    setAuthBusy(true);
    setAuthMsg(null);
    try {
      const verified = await onRefreshVerification();
      setAuthMsg({
        kind: 'info',
        text: verified
          ? lang === 'ar'
            ? 'تم تأكيد بريدك الإلكتروني وجرى تفعيل المزامنة السحابية.'
            : 'Email verified. Cloud sync is now active.'
          : lang === 'ar'
            ? 'لم يتم تأكيد البريد الإلكتروني بعد. افتح الرابط المرسل إلى بريدك ثم أعد المحاولة.'
            : 'Your email is not verified yet. Open the link in your inbox and check again.',
      });
    } catch (error) {
      setAuthMsg({ kind: 'error', text: mapAuthErrorMessage(error, lang) });
    } finally {
      setAuthBusy(false);
    }
  };

  const runDangerAction = async (kind: 'chats' | 'memories' | 'account') => {
    setDangerBusy(true);
    setAuthMsg(null);
    try {
      if (kind === 'chats') await onClearChats();
      else if (kind === 'memories') await onClearMemories();
      else await onDeleteAccount();
      setConfirmAction(null);
    } catch (error) {
      setAuthMsg({ kind: 'error', text: mapAuthErrorMessage(error, lang) });
    } finally {
      setDangerBusy(false);
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-8">
      <div className="max-w-3xl mx-auto space-y-10">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {t.accountTitle}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {t.accountSubtitle}
          </p>
        </div>

        {/* Auth Card */}
        {authState.status !== 'authenticated' ? (
          <section className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1321] p-6 space-y-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.guestNoticeTitle}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.guestNoticeBody}
              </p>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={authBusy}
              className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {authBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{t.signInGoogle}</span>
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="h-px flex-1 bg-slate-200 dark:bg-white/[0.08]" />
              <span>{t.orEmail}</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-white/[0.08]" />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04]">
              {(['login', 'register', 'reset'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setAuthTab(tab);
                    setAuthMsg(null);
                  }}
                  className={`flex-1 py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    authTab === tab
                      ? 'bg-white dark:bg-[#161E32] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab === 'login' ? t.tabLogin : tab === 'register' ? t.tabRegister : t.tabReset}
                </button>
              ))}
            </div>

            <form onSubmit={handleEmailSubmit} noValidate className="space-y-4">
              {authTab === 'register' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t.nameLabel}
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080B12] border border-slate-200 dark:border-white/[0.10] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.emailLabel}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080B12] border border-slate-200 dark:border-white/[0.10] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {authTab !== 'reset' && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t.passwordLabel}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    dir="ltr"
                    autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080B12] border border-slate-200 dark:border-white/[0.10] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {authMsg && (
                <p
                  role={authMsg.kind === 'error' ? 'alert' : 'status'}
                  className={`text-xs leading-relaxed flex items-start gap-2 ${
                    authMsg.kind === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-indigo-600 dark:text-indigo-400'
                  }`}
                >
                  {authMsg.kind === 'error' && <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />}
                  <span>{authMsg.text}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-11 px-4 rounded-xl border border-slate-300 dark:border-white/[0.14] bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              >
                {authTab === 'login'
                  ? t.loginBtn
                  : authTab === 'register'
                    ? t.registerBtn
                    : t.resetBtn}
              </button>
            </form>
          </section>
        ) : (
          <section className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1321] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-base font-semibold text-slate-900 dark:text-white truncate">
                  {authState.displayName || authState.email}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5" dir="ltr">
                  {authState.email}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {authState.emailVerified && (
                  <button
                    type="button"
                    onClick={onRetryHydration}
                    disabled={syncStatus === 'syncing'}
                    className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.12] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-4 w-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                    <span>
                      {syncStatus === 'syncing'
                        ? lang === 'ar'
                          ? 'جارٍ المزامنة…'
                          : 'Syncing…'
                        : lang === 'ar'
                          ? 'مزامنة الآن'
                          : 'Sync now'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{t.signOut}</span>
                </button>
              </div>
            </div>

            {authState.emailVerified && lastSyncedAt && !syncError && !authState.hydrationError && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? `المزامنة السحابية مفعّلة · آخر تحديث ${formatDate(lastSyncedAt)}`
                  : `Cloud sync active · Last synced ${formatDate(lastSyncedAt)}`}
              </p>
            )}

            {syncNotice && (
              <p role="status" className="text-xs text-indigo-600 dark:text-indigo-300 leading-relaxed">
                {syncNotice}
              </p>
            )}

            {!authState.emailVerified && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  {t.verifyEmailNotice}
                </p>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleCheckVerification}
                    disabled={authBusy}
                    className="text-xs font-medium text-amber-900 dark:text-amber-100 underline underline-offset-4 whitespace-nowrap cursor-pointer"
                  >
                    {lang === 'ar' ? 'تم التفعيل، تحقّق الآن' : 'I verified, check now'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={authBusy}
                    className="text-xs font-medium text-amber-800/80 dark:text-amber-200/80 hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                  >
                    {t.resendVerify}
                  </button>
                </div>
              </div>
            )}

            {(authState.hydrationError || syncError) && (
              <div
                role="alert"
                className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/35 p-4 flex items-center justify-between gap-3"
              >
                <p className="text-xs text-red-700 dark:text-red-200 break-words leading-relaxed">
                  {syncError || authState.hydrationError}
                </p>
                <button
                  type="button"
                  onClick={onRetryHydration}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-800 dark:text-red-100 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.retryConnection}</span>
                </button>
              </div>
            )}

            {authMsg && (
              <p className={`text-xs ${authMsg.kind === 'error' ? 'text-red-500' : 'text-indigo-500 dark:text-indigo-300'}`}>
                {authMsg.text}
              </p>
            )}
          </section>
        )}

        {/* Profile & Interface Preferences */}
        <section className="space-y-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.profileHeading}
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSavePreferredName(nameDraft.trim());
              setNameSaved(true);
              window.setTimeout(() => setNameSaved(false), 2000);
            }}
            className="space-y-2"
          >
            <label htmlFor="preferred-name-input" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              {t.preferredNameLabel}
            </label>
            <div className="flex gap-2.5">
              <input
                id="preferred-name-input"
                type="text"
                maxLength={80}
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="flex-1 h-11 px-3.5 rounded-xl bg-white dark:bg-[#0F1525] border border-slate-200/90 dark:border-white/[0.10] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="h-11 px-5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {nameSaved && <Check className="h-4 w-4" />}
                <span>{nameSaved ? t.savedLabel : t.save}</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.preferredNameHint}</p>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                {t.toggleTheme}
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04]">
                {(['dark', 'light'] as ThemeMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeTheme(mode)}
                    className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      theme === mode
                        ? 'bg-white dark:bg-[#161E32] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {mode === 'dark' ? t.themeDark : t.themeLight}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'لغة الواجهة' : 'Interface language'}
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.04]">
                {(['ar', 'en'] as UILanguage[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onChangeLang(code)}
                    className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      lang === code
                        ? 'bg-white dark:bg-[#161E32] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {code === 'ar' ? 'العربية' : 'English'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Active Devices & Sessions */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.sessionsHeading}
            </h2>
            {authState.status === 'authenticated' && (
              <button
                type="button"
                onClick={onSignOutAll}
                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline underline-offset-4 cursor-pointer"
              >
                {t.signOutAll}
              </button>
            )}
          </div>
          <ul className="divide-y divide-slate-200/80 dark:divide-white/[0.07] border-y border-slate-200/80 dark:border-white/[0.07]">
            {sessions.map((s) => (
              <li key={s.id} className="py-3.5 flex items-center justify-between gap-4 text-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <Monitor className="h-4 w-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.deviceLabel}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {s.platform} · {formatDate(s.lastSeenAt)}
                    </p>
                  </div>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  {s.revoked ? t.revokedLabel : s.current ? t.currentDevice : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Privacy & Data Management */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.privacyHeading}
          </h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onExportData}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0D1321] text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.05] inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>{t.exportData}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmAction('chats')}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-red-400 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              <span>{t.clearAllChats}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmAction('memories')}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-white/[0.12] text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-red-400 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              <span>{t.clearAllMemories}</span>
            </button>

            {authState.status === 'authenticated' && (
              <button
                type="button"
                onClick={() => setConfirmAction('account')}
                className="h-10 px-4 rounded-xl border border-red-300 dark:border-red-900/70 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>{t.deleteAccount}</span>
              </button>
            )}
          </div>

          {confirmAction && (
            <div
              role="alertdialog"
              aria-label={t.privacyHeading}
              className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <p className="text-sm text-red-700 dark:text-red-200">
                {confirmAction === 'chats'
                  ? t.confirmClearChats
                  : confirmAction === 'memories'
                    ? t.confirmClearMemories
                    : t.confirmDeleteAccount}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={dangerBusy}
                  onClick={() => runDangerAction(confirmAction)}
                  className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {dangerBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{t.delete}</span>
                </button>
                <button
                  type="button"
                  disabled={dangerBusy}
                  onClick={() => setConfirmAction(null)}
                  className="h-9 px-3 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
