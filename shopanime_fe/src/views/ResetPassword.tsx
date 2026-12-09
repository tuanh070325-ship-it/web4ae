import type { FormEvent } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Clock, Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiPost, clearAuthToken } from '../lib/api';
import type {
  ApiResponse,
  CompletePasswordResetResponse,
  ValidateResetLinkResponse,
} from '../lib/types';

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rid = searchParams.get('rid')?.trim() || '';
  const linkToken = searchParams.get('token')?.trim() || '';

  const [validating, setValidating] = useState(true);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!rid || !linkToken) {
      setLinkError('The password reset link is invalid or missing session parameters.');
      setValidating(false);
      return;
    }

    let active = true;
    setValidating(true);
    setLinkError(null);
    apiPost<ApiResponse<ValidateResetLinkResponse>>('/auth/forgot-password/validate-link', {
      rid,
      token: linkToken,
    })
      .then((response) => {
        if (!active) {
          return;
        }
        setExpiresAt(response.data.expires_at);
        setNowMs(Date.now());
      })
      .catch((err) => {
        if (active) {
          setLinkError(err instanceof Error ? err.message : 'This password reset link is no longer valid.');
        }
      })
      .finally(() => {
        if (active) {
          setValidating(false);
        }
      });

    return () => {
      active = false;
    };
  }, [linkToken, rid]);

  const remainingSeconds = useMemo(() => {
    if (!expiresAt) {
      return 0;
    }
    return Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  }, [expiresAt, nowMs]);

  const isExpired = Boolean(expiresAt) && remainingSeconds <= 0;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isExpired) {
      setSubmitError('This password reset link has expired (over 15 minutes). Please request a new link.');
      return;
    }
    if (newPassword.length < 6) {
      setSubmitError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setSubmitError('Password confirmation does not match.');
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      await apiPost<CompletePasswordResetResponse>('/auth/forgot-password/reset', {
        rid,
        link_token: linkToken,
        new_password: newPassword,
      });
      sessionStorage.removeItem('akibacore.passwordResetSession');
      clearAuthToken();
      window.dispatchEvent(new Event('akibacore:unauthorized'));
      navigate('/login?reset=1', { replace: true });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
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
              Login
            </Link>
            {rid && (
              <span className="rounded border border-[#2e333d] bg-[#1a1b22] px-2.5 py-1 font-mono text-[11px] font-bold text-zinc-400">
                Session #{rid.slice(0, 8).toUpperCase()}
              </span>
            )}
          </div>

          <div className="mb-6 text-center">
            <Link to="/" className="mb-4 inline-flex items-center justify-center gap-2.5 text-2xl font-black text-white">
              <img src="/img/logo_4k_icon.svg" alt="" className="h-9 w-9 object-contain" />
              <span>AkibaCore</span>
            </Link>
            <h1 className="text-2xl font-black text-white">Reset Password</h1>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              Set a new password for your account. All previous login sessions will be revoked immediately after saving.
            </p>
          </div>

          {validating ? (
            <div className="py-12 text-center">
              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-[#e63946] border-t-transparent" />
              <p className="text-sm font-semibold text-zinc-400">Validating reset link and expiration...</p>
            </div>
          ) : linkError || isExpired ? (
            <div className="space-y-5 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold leading-6 text-amber-200">
                {linkError || 'This password reset link has expired (over 15 minutes).'}
              </p>
              <Link
                to="/forgot-password"
                className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#e63946] px-5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-red-600"
              >
                Request New Code &amp; Link
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-[#2e333d] bg-[#1a1b22] px-3.5 py-2.5 text-xs font-semibold text-zinc-300">
                <span className="inline-flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#e63946]" />
                  Time remaining:
                </span>
                <span className="font-mono text-sm font-black text-white">{formatCountdown(remainingSeconds)}</span>
              </div>

              {submitError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/12 px-3.5 py-3 text-xs font-semibold leading-5 text-[#ff8aa0]">
                  {submitError}
                </div>
              )}

              <div>
                <label htmlFor="link-new-password" className="mb-2 block text-xs font-black uppercase tracking-widest text-zinc-400">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="link-new-password"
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
                <label htmlFor="link-confirm-password" className="mb-2 block text-xs font-black uppercase tracking-widest text-zinc-400">
                  Confirm New Password
                </label>
                <input
                  id="link-confirm-password"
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
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#e63946] px-4 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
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
