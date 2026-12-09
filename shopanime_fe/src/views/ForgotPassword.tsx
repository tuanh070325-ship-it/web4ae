import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, Eye, EyeOff, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiPost, clearAuthToken } from '../lib/api';
import type {
  ApiResponse,
  CompletePasswordResetResponse,
  ForgotPasswordSessionResponse,
  VerifyResetCodeResponse,
} from '../lib/types';

const RESET_SESSION_STORAGE_KEY = 'akibacore.passwordResetSession';

interface StoredResetSession {
  email: string;
  rid: string;
  clientSessionToken: string;
  expiresAt: string;
  cooldownUntil: number;
  resetGrantToken?: string;
}

function readStoredSession(): StoredResetSession | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = sessionStorage.getItem(RESET_SESSION_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredResetSession>;
    if (
      typeof parsed.email === 'string' &&
      typeof parsed.rid === 'string' &&
      typeof parsed.clientSessionToken === 'string' &&
      typeof parsed.expiresAt === 'string'
    ) {
      return {
        email: parsed.email,
        rid: parsed.rid,
        clientSessionToken: parsed.clientSessionToken,
        expiresAt: parsed.expiresAt,
        cooldownUntil: typeof parsed.cooldownUntil === 'number' ? parsed.cooldownUntil : 0,
        resetGrantToken: typeof parsed.resetGrantToken === 'string' ? parsed.resetGrantToken : undefined,
      };
    }
  } catch {
    // Ignore corrupted sessionStorage value
  }
  return null;
}

function writeStoredSession(session: StoredResetSession | null) {
  if (typeof window === 'undefined') {
    return;
  }
  if (!session) {
    sessionStorage.removeItem(RESET_SESSION_STORAGE_KEY);
    return;
  }
  sessionStorage.setItem(RESET_SESSION_STORAGE_KEY, JSON.stringify(session));
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ForgotPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialEmail = searchParams.get('email') || '';

  const [session, setSession] = useState<StoredResetSession | null>(() => readStoredSession());
  const [email, setEmail] = useState<string>(() => readStoredSession()?.email || initialEmail);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const step: 1 | 2 | 3 = useMemo(() => {
    if (!session) {
      return 1;
    }
    if (session.resetGrantToken) {
      return 3;
    }
    return 2;
  }, [session]);

  const remainingSeconds = useMemo(() => {
    if (!session?.expiresAt) {
      return 0;
    }
    return Math.max(0, Math.floor((new Date(session.expiresAt).getTime() - nowMs) / 1000));
  }, [nowMs, session?.expiresAt]);

  const cooldownRemaining = useMemo(() => {
    if (!session?.cooldownUntil) {
      return 0;
    }
    return Math.max(0, Math.ceil((session.cooldownUntil - nowMs) / 1000));
  }, [nowMs, session?.cooldownUntil]);

  const isExpired = session !== null && remainingSeconds <= 0;

  const requestReset = async (targetEmail: string) => {
    const trimmed = targetEmail.trim().toLowerCase();
    if (!trimmed) {
      setError('Please enter your account email address.');
      return;
    }
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const response = await apiPost<ApiResponse<ForgotPasswordSessionResponse>>('/auth/forgot-password', {
        email: trimmed,
      });
      const nextSession: StoredResetSession = {
        email: trimmed,
        rid: response.data.rid,
        clientSessionToken: response.data.client_session_token,
        expiresAt: response.data.expires_at,
        cooldownUntil: Date.now() + Number(response.data.cooldown_seconds || 30) * 1000,
      };
      setSession(nextSession);
      writeStoredSession(nextSession);
      setDigits(['', '', '', '', '', '']);
      setNowMs(Date.now());
      setInfoMessage('An email with a 6-digit verification code and password reset link (valid for 15 minutes) has been sent.');
      window.setTimeout(() => digitRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await requestReset(email);
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    const digit = rawValue.replace(/\D/g, '').slice(-1);
    setDigits((current) => {
      const next = [...current];
      next[index] = digit;
      return next;
    });
    if (digit && index < 5) {
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (/^\d$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (digits[index]) {
        event.currentTarget.select();
      }
      return;
    }

    if (event.key === 'Backspace') {
      event.preventDefault();
      if (digits[index]) {
        setDigits((current) => {
          const next = [...current];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        setDigits((current) => {
          const next = [...current];
          next[index - 1] = '';
          return next;
        });
        digitRefs.current[index - 1]?.focus();
      }
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      digitRefs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault();
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) {
      return;
    }
    event.preventDefault();
    if (pasted.length === 1) {
      setDigits((current) => {
        const next = [...current];
        next[index] = pasted;
        return next;
      });
      if (index < 5) {
        digitRefs.current[index + 1]?.focus();
      }
      return;
    }
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setDigits(next);
    const focusIndex = Math.min(5, pasted.length);
    digitRefs.current[focusIndex]?.focus();
  };

  const handleVerifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) {
      return;
    }
    if (isExpired) {
      setError('The 6-digit verification code for this session has expired. Please request a new code.');
      return;
    }
    const code = digits.join('');
    if (code.length !== 6) {
      setError('Please enter all 6 verification digits.');
      return;
    }

    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const response = await apiPost<ApiResponse<VerifyResetCodeResponse>>('/auth/forgot-password/verify-code', {
        rid: session.rid,
        client_session_token: session.clientSessionToken,
        code,
      });
      const updatedSession: StoredResetSession = {
        ...session,
        expiresAt: response.data.expires_at || session.expiresAt,
        resetGrantToken: response.data.reset_grant_token,
      };
      setSession(updatedSession);
      writeStoredSession(updatedSession);
      setInfoMessage('Session and 6-digit code verified. Please set your new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '6-digit code verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session?.resetGrantToken) {
      return;
    }
    if (isExpired) {
      setError('This password reset session has expired. Please request a new code.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Password confirmation does not match.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await apiPost<CompletePasswordResetResponse>('/auth/forgot-password/reset', {
        rid: session.rid,
        client_session_token: session.clientSessionToken,
        reset_grant_token: session.resetGrantToken,
        new_password: newPassword,
      });
      writeStoredSession(null);
      clearAuthToken();
      window.dispatchEvent(new Event('akibacore:unauthorized'));
      navigate('/login?reset=1', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetToEmailStep = () => {
    writeStoredSession(null);
    setSession(null);
    setDigits(['', '', '', '', '', '']);
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setInfoMessage(null);
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-black px-4 py-10 font-sans text-white">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(116deg,#030303_0%,#150006_38%,#050505_76%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_14%,rgba(255,0,56,0.32),transparent_30%),radial-gradient(circle_at_86%_20%,rgba(255,0,56,0.14),transparent_30%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#e63946]" />

      <div className="relative z-10 w-full max-w-[460px]">
        <div className="relative overflow-hidden rounded-xl border border-[#2e333d] bg-[#101116] p-6 shadow-[0_32px_90px_rgba(0,0,0,0.62)] sm:p-8">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#e63946]" />

          <div className="mb-6 flex items-center justify-between">
            <Link to="/login" className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400 transition-colors hover:text-white">
              <ArrowLeft className="h-4 w-4" />
              Back to Login
            </Link>
            {session && (
              <span className="rounded border border-[#2e333d] bg-[#1a1b22] px-2.5 py-1 font-mono text-[11px] font-bold text-zinc-400">
                Session #{session.rid.slice(0, 8).toUpperCase()}
              </span>
            )}
          </div>

          <div className="mb-6 text-center">
            <Link to="/" className="mb-4 inline-flex items-center justify-center gap-2.5 text-2xl font-black text-white">
              <img src="/img/logo_4k_icon.svg" alt="" className="h-9 w-9 object-contain" />
              <span>AkibaCore</span>
            </Link>
            <h1 className="text-2xl font-black text-white">
              {step === 1 && 'Forgot Password?'}
              {step === 2 && 'Enter 6-Digit Code'}
              {step === 3 && 'Set New Password'}
            </h1>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              {step === 1 && 'Enter your registered email to receive a password reset link and a 6-digit verification code via email.'}
              {step === 2 && (
                <>
                  Enter the 6-digit code sent to <span className="font-semibold text-white">{session?.email}</span> or click the reset link directly in your email.
                </>
              )}
              {step === 3 && 'Create a new password. All existing login sessions across every device will be signed out automatically.'}
            </p>
          </div>

          {session && (
            <div
              className={`mb-5 flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs font-semibold ${
                isExpired
                  ? 'border-red-500/40 bg-red-500/10 text-red-300'
                  : 'border-[#2e333d] bg-[#1a1b22] text-zinc-300'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#e63946]" />
                {isExpired ? 'Verification session expired' : 'Time remaining:'}
              </span>
              <span className="font-mono text-sm font-black text-white">{formatCountdown(remainingSeconds)}</span>
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs font-semibold leading-5 text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{infoMessage}</span>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-500/35 bg-red-500/12 px-3.5 py-3 text-xs font-semibold leading-5 text-[#ff8aa0]">
              {error}
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="mb-2 block text-xs font-black uppercase tracking-widest text-zinc-400">
                  Account Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    id="reset-email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="kaito@example.com"
                    autoComplete="email"
                    className="h-12 w-full rounded-lg border border-[#2e333d] bg-[#1a1b22] pl-10 pr-4 text-sm font-semibold text-white placeholder-zinc-500 outline-none transition-colors focus:border-[#e63946]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#e63946] px-4 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Mail className="h-4 w-4" />
                {submitting ? 'Sending request...' : 'Send Reset Code & Link'}
              </button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleVerifyCode} className="space-y-5">
              <div>
                <label className="mb-2.5 block text-center text-xs font-black uppercase tracking-widest text-zinc-400">
                  6-Digit Session Verification Code
                </label>
                <div className="flex justify-center gap-2 sm:gap-2.5">
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        digitRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      value={digit}
                      disabled={submitting || isExpired}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => handleDigitChange(index, event.target.value)}
                      onKeyDown={(event) => handleDigitKeyDown(index, event)}
                      onPaste={(event) => handleDigitPaste(index, event)}
                      aria-label={`Verification digit ${index + 1}`}
                      className="h-12 w-11 shrink-0 rounded-lg border border-[#2e333d] bg-[#1a1b22] p-0 text-center font-mono text-xl font-black leading-none tabular-nums text-white outline-none transition-colors focus:border-[#e63946] disabled:opacity-50 sm:h-14 sm:w-12"
                    />
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || isExpired || digits.join('').length !== 6}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#e63946] px-4 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
              >
                <ShieldCheck className="h-4 w-4" />
                {submitting ? 'Verifying session & code...' : 'Verify 6-Digit Code'}
              </button>

              <div className="flex items-center justify-between border-t border-[#2e333d] pt-4 text-xs">
                <button
                  type="button"
                  onClick={resetToEmailStep}
                  className="font-semibold text-zinc-400 transition-colors hover:text-white"
                >
                  Change email address
                </button>
                <button
                  type="button"
                  disabled={submitting || cooldownRemaining > 0}
                  onClick={() => void requestReset(session?.email || email)}
                  className="inline-flex items-center gap-1.5 font-bold text-[#e63946] transition-colors hover:text-[#ff4d5a] disabled:cursor-not-allowed disabled:text-zinc-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {cooldownRemaining > 0 ? `Resend in ${cooldownRemaining}s` : 'Resend new code'}
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label htmlFor="new-password" className="mb-2 block text-xs font-black uppercase tracking-widest text-zinc-400">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    className="h-12 w-full rounded-lg border border-[#2e333d] bg-[#1a1b22] px-4 pr-11 text-sm font-semibold text-white placeholder-zinc-500 outline-none transition-colors focus:border-[#e63946]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-zinc-400 hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="confirm-password" className="mb-2 block text-xs font-black uppercase tracking-widest text-zinc-400">
                  Confirm New Password
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                  className="h-12 w-full rounded-lg border border-[#2e333d] bg-[#1a1b22] px-4 text-sm font-semibold text-white placeholder-zinc-500 outline-none transition-colors focus:border-[#e63946]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || isExpired}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#e63946] px-4 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
              >
                <KeyRound className="h-4 w-4" />
                {submitting ? 'Updating & signing out old sessions...' : 'Save New Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
