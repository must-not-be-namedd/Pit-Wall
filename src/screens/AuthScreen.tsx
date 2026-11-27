import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  User as UserIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { validateEmailAddress } from '../../shared/emailValidation';
import { PitWallLogo } from '../components/MotorsportMotifs';
import { useAuth } from '../context/AuthContext';
import { useSound } from '../context/SoundContext';

export function AuthScreen({ onBackToWelcome }: { onBackToWelcome: () => void }) {
  const {
    firebaseUser,
    authError,
    isLocalPreviewHost,
    clearAuthError,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendResetEmail,
    resendVerificationEmail,
    refreshAuthUser,
    logout,
  } = useAuth();

  const {
    soundEnabled,
    setSoundEnabled,
    playCue,
    triggerEngineRev,
  } = useSound();

  // Play the signature F1 "DRH-BRH!" rev when entering Login / Sign Up
  useEffect(() => {
    if (soundEnabled) {
      playCue('engine_drh_brh');
    }
  }, []);

  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>(
    isLocalPreviewHost ? 'signup' : 'login'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [emailTouched, setEmailTouched] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const emailValidation = validateEmailAddress(email);
  const showInlineEmailError =
    email.trim().length > 0 &&
    !emailValidation.valid &&
    (emailTouched || (email.includes('@') && email.split('@')[1]?.includes('.')));

  // If signed in with email/password but email is not verified yet, show clear verification screen
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen pitwall-grid-bg text-[#E6EBF5] flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#0E1A30] border border-[#1E3254] rounded-xl p-8 space-y-5">
          <PitWallLogo />
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-white">Verify Your Email</h1>
            <p className="text-sm text-[#94A3B8]">
              Pit Wall enforces verified student accounts before writing private examination records. We sent a verification link to{' '}
              <span className="text-[#E6EBF5] font-medium">{firebaseUser.email}</span>.
            </p>
          </div>

          {infoMessage && (
            <div className="p-3 rounded-lg bg-[#00A9A5]/15 border border-[#00A9A5]/40 text-xs text-[#E6EBF5] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#00A9A5] shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <div className="space-y-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setInfoMessage(null);
                try {
                  await refreshAuthUser();
                  setInfoMessage('Checked verification status. If you clicked the link, you will enter Race Control automatically.');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4" />
              I Verified My Email — Continue
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setInfoMessage(null);
                try {
                  await resendVerificationEmail();
                  setInfoMessage('Verification email re-sent. Check your inbox and spam folder.');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full px-4 py-2.5 rounded-lg bg-[#12213C] hover:bg-[#162849] border border-[#1E3254] text-sm font-medium text-[#E6EBF5] transition-colors"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full px-4 py-2 rounded-lg text-xs text-[#94A3B8] hover:text-white transition-colors"
            >
              Sign Out & Use Another Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setLocalError(null);
    setInfoMessage(null);
    setEmailTouched(true);

    const check = validateEmailAddress(email);
    if (!check.valid) {
      setLocalError(check.error || 'Please enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendResetEmail(check.normalized);
        setInfoMessage('Password reset email sent if an account exists for this address.');
        setMode('login');
      } else if (mode === 'signup') {
        if (password.length < 6) {
          setLocalError('Password must be at least 6 characters.');
          return;
        }
        await registerWithEmail(name, check.normalized, password);
      } else {
        await signInWithEmail(check.normalized, password);
      }
    } catch {
      // Handled via authError state
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    clearAuthError();
    setInfoMessage(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch {
      // Handled via authError state
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen pitwall-grid-bg text-[#E6EBF5] flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-6 py-5 flex items-center justify-between gap-3">
        <button type="button" onClick={onBackToWelcome} aria-label="Back to Pit Wall Welcome">
          <PitWallLogo />
        </button>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={triggerEngineRev}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] text-[11px] font-display font-bold tracking-wider text-[#F9C846] transition-colors"
            title="Play F1 engine startup rev"
          >
            DRH-BRH!
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            aria-label={soundEnabled ? 'Mute race car sound' : 'Unmute race car sound'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] text-xs text-[#CBD5E1] hover:text-white transition-colors"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#22D3EE]" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#64748B]" />
            )}
            <span className="font-mono-tabular text-[11px]">
              {soundEnabled ? 'Engine ON' : 'Muted'}
            </span>
          </button>
          <button
            type="button"
            onClick={onBackToWelcome}
            className="text-sm text-[#94A3B8] hover:text-white transition-colors pl-1"
          >
            Back
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-8">
        <div className="max-w-md w-full bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6">
          {/* Segmented Log In / Sign Up Switch */}
          {mode !== 'reset' && (
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#081020] border border-[#1E3254]" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => {
                  setMode('login');
                  clearAuthError();
                  setInfoMessage(null);
                }}
                className={`py-2 text-sm font-semibold rounded-md transition-colors ${
                  mode === 'login' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => {
                  setMode('signup');
                  clearAuthError();
                  setInfoMessage(null);
                }}
                className={`py-2 text-sm font-semibold rounded-md transition-colors ${
                  mode === 'signup' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          <div className="text-center space-y-1">
            <h1 className="font-display text-2xl font-bold text-white">
              {mode === 'login' ? 'Welcome Back' : mode === 'signup' ? 'Create Account' : 'Reset Password'}
            </h1>
            <p className="text-sm text-[#94A3B8]">
              {mode === 'login'
                ? 'Enter Race Control to access your saved debriefs'
                : mode === 'signup'
                ? 'Start your evidence-backed exam preparation'
                : 'Enter your email to receive a reset link'}
            </p>
          </div>

          {/* Primary Google Authentication (Configured automatically on deployed Firebase domains) */}
          {mode !== 'reset' && (
            <>
              {isLocalPreviewHost && (
                <div className="p-3 rounded-lg bg-[#102A56]/60 border border-[#2D68BA]/50 text-xs text-[#CBD5E1] leading-relaxed">
                  <strong className="text-[#22D3EE]">Local Preview Auth Ready:</strong> Use{' '}
                  <strong className="text-white">Sign Up</strong> or <strong className="text-white">Log In</strong> with any email &amp; password below — backed by Pit Wall’s local server auth &amp; persistent storage (live Gemini analysis &amp; Engineer’s Radio fully enabled).
                </div>
              )}

              {!isLocalPreviewHost && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGoogle()}
                    className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg bg-white hover:bg-[#E6EBF5] text-[#081020] font-semibold text-sm transition-colors disabled:opacity-50"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4-3.1z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.1c.94-2.84 3.59-4.95 6.71-4.95z"
                      />
                    </svg>
                    Continue with Google
                  </button>

                  <div className="flex items-center gap-3 text-xs text-[#64748B]">
                    <div className="flex-1 h-px bg-[#1E3254]" />
                    <span>or with email</span>
                    <div className="flex-1 h-px bg-[#1E3254]" />
                  </div>
                </>
              )}
            </>
          )}

          {infoMessage && (
            <div className="p-3 rounded-lg bg-[#00A9A5]/15 border border-[#00A9A5]/40 text-xs text-[#E6EBF5] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#00A9A5] shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {(localError || authError) && (
            <div role="alert" className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{localError || authError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Khushi Nataraj"
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white placeholder-[#64748B] focus:border-[#3B82F6] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  aria-invalid={showInlineEmailError}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setLocalError(null);
                  }}
                  onBlur={() => setEmailTouched(true)}
                  placeholder="student@gmail.com"
                  className={`w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#081020] border text-sm text-white placeholder-[#64748B] focus:outline-none ${
                    showInlineEmailError
                      ? 'border-[#F9C846] focus:border-[#F9C846]'
                      : 'border-[#1E3254] focus:border-[#3B82F6]'
                  }`}
                />
              </div>
              {showInlineEmailError && (
                <div className="mt-2 p-2.5 rounded-lg bg-[#F9C846]/10 border border-[#F9C846]/40 text-xs text-[#FDE68A] space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-[#F9C846] shrink-0 mt-0.5" />
                    <span>{emailValidation.error}</span>
                  </div>
                  {emailValidation.suggestion && (
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(emailValidation.suggestion!);
                        setLocalError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F9C846] hover:bg-[#FBD46D] text-[#081020] text-[11px] font-bold transition-colors"
                    >
                      Fix typo → {emailValidation.suggestion}
                    </button>
                  )}
                </div>
              )}
            </div>

            {mode !== 'reset' && (
              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white placeholder-[#64748B] focus:border-[#3B82F6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#E6EBF5]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {busy
                ? 'Authenticating…'
                : mode === 'login'
                ? 'Log In'
                : mode === 'signup'
                ? 'Create Account'
                : 'Send Reset Link'}
              {!busy && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="text-center">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  clearAuthError();
                  setInfoMessage(null);
                }}
                className="text-xs text-[#94A3B8] hover:text-[#E6EBF5] transition-colors"
              >
                Forgot Password?
              </button>
            ) : mode === 'reset' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  clearAuthError();
                }}
                className="text-xs text-[#94A3B8] hover:text-[#E6EBF5] transition-colors"
              >
                Back to Log In
              </button>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
