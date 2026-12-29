import { useState } from 'react';
import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { auth, authPersistenceReady } from '../lib/firebase';

interface AdminAccessGateProps {
  authState: 'unauthenticated' | 'unverified' | 'unauthorized';
  user: User | null;
  onRefreshAccess: () => Promise<void>;
}

function mapAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google Sign-In in Firebase Authentication settings.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase. Check your internet connection.';
    default:
      return err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.';
  }
}

export function AdminAccessGate({
  authState,
  user,
  onRefreshAccess,
}: AdminAccessGateProps) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleGoogleSignIn() {
    setError('');
    setBusy(true);
    try {
      await authPersistenceReady;
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh() {
    setError('');
    setBusy(true);
    try {
      await user?.reload();
      await onRefreshAccess();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setError('');
    await signOut(auth);
  }

  return (
    <div className="min-h-screen bg-[#06070A] text-[#F4F6FA] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-[420px] animate-panel-enter">
        {/* Brand header */}
        <div className="mb-8 text-center">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#0D1017] border border-[#1E2636] text-[#2F7BFF] mb-4">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1
            className="text-2xl font-bold tracking-tight text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            RaviEditCo Admin
          </h1>
          <p className="mt-2 text-sm text-[#8B95A7]">
            {authState === 'unauthenticated' &&
              'Sign in with an approved Google account to manage portfolio videos.'}
            {authState === 'unverified' &&
              'A verified Google account is required to access this workspace.'}
            {authState === 'unauthorized' &&
              'This Google account does not have admin permission.'}
          </p>
        </div>

        {/* Access Card */}
        <div className="bg-[#0D1017] border border-[#1E2636] rounded-xl p-6 space-y-4">
          {authState === 'unauthenticated' && (
            <>
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={busy}
                className="w-full h-11 rounded-lg bg-white hover:bg-neutral-100 disabled:opacity-60 text-[#0B0E14] text-sm font-semibold transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0B0E14]" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                {busy ? 'Signing in...' : 'Continue with Google'}
              </button>

              {error && (
                <p
                  role="alert"
                  className="text-xs text-red-400 leading-relaxed flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </p>
              )}

              <p className="text-[11px] text-[#5C6678] text-center leading-relaxed">
                Restricted to approved RaviEditCo Google accounts only. Your session stays signed in
                across browser restarts.
              </p>
            </>
          )}

          {(authState === 'unverified' || authState === 'unauthorized') && user && (
            <div className="space-y-4">
              <div className="rounded-lg bg-[#06070A] border border-red-500/30 p-3.5 text-xs space-y-1.5">
                <p className="font-medium text-red-400 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  Access Restricted
                </p>
                <p className="text-[#8B95A7] leading-relaxed">
                  Signed in as <span className="text-white">{user.email}</span>. Please sign out and
                  continue with one of the approved RaviEditCo admin Google accounts.
                </p>
              </div>

              {error && (
                <p role="alert" className="text-xs text-red-400 flex items-start gap-2 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </p>
              )}

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full h-10 rounded-lg bg-[#2F7BFF] hover:bg-[#4A8FFF] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Switch Google Account
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={busy}
                  className="w-full h-10 rounded-lg border border-[#1E2636] hover:bg-[#121722] text-[#D6DCE8] text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Check Access Again
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 text-center">
          <a
            href="/"
            className="text-xs text-[#8B95A7] hover:text-white transition-colors underline-offset-4 hover:underline"
          >
            Back to public portfolio
          </a>
        </div>
      </div>
    </div>
  );
}
