import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { BrandingSettings, SessionInfo } from '../lib/types';
import { GhostLogo } from './GhostLogo';
import { MatrixRain } from './MatrixRain';

export type AuthMode = 'login' | 'register' | 'setup' | 'reset';

interface AuthScreenProps {
  mode: AuthMode;
  branding: BrandingSettings;
  ownerSetupRequired: boolean;
  allowPublicRegistration: boolean;
  minPasswordLength: number;
  onChangeMode: (mode: AuthMode) => void;
  onBackHome: () => void;
  onAuthenticated: (session: SessionInfo, ownerJustClaimed?: boolean) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  mode,
  branding,
  ownerSetupRequired,
  allowPublicRegistration,
  minPasswordLength,
  onChangeMode,
  onBackHome,
  onAuthenticated,
}) => {
  const effectiveMode: AuthMode = mode === 'setup' && !ownerSetupRequired ? 'login' : mode;

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const resetMessages = () => {
    setError('');
    setNotice('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      if (effectiveMode === 'setup') {
        const session = await apiRequest<SessionInfo>('/api/auth/setup-owner', {
          method: 'POST',
          body: { email, displayName, password },
        });
        onAuthenticated(session, true);
        return;
      }

      if (effectiveMode === 'register') {
        const session = await apiRequest<SessionInfo>('/api/auth/register', {
          method: 'POST',
          body: { email, displayName, password },
        });
        onAuthenticated(session);
        return;
      }

      if (effectiveMode === 'reset') {
        const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: { token: resetToken, newPassword: password },
        });
        setNotice(res.message);
        setPassword('');
        setResetToken('');
        onChangeMode('login');
        return;
      }

      // login
      const res = await apiRequest<SessionInfo & { mfaRequired?: boolean; message?: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { email, password, totpCode: mfaRequired ? totpCode : undefined },
        }
      );

      if (res.mfaRequired) {
        setMfaRequired(true);
        setNotice(res.message ?? 'Enter your 6-digit authenticator code.');
        return;
      }

      onAuthenticated(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.mfaRequired) setMfaRequired(true);
      } else {
        setError('Unable to reach authentication service.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050709] text-slate-100 grid grid-cols-1 lg:grid-cols-2 dg-crt-overlay">
      {/* Left architectural vault panel */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden border-r border-white/10 p-10 bg-[#040608]">
        <img
          src="/src/assets/images/auth_vault_backdrop_1798564447808.jpg"
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <MatrixRain opacity={0.28} density={0.75} className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050709] via-[#050709]/35 to-[#050709]/70" />

        <div className="relative z-10 flex items-center gap-3">
          <GhostLogo size={38} />
          <span className="font-display text-xl font-bold tracking-wider text-white dg-glitch">
            {branding.appName}
          </span>
        </div>

        <div className="relative z-10 max-w-md">
          <h2 className="font-display text-3xl font-semibold leading-tight text-white">
            Zero-trust access for every analyst and owner action.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Sessions are stored server-side with HTTP-only cookies, scrypt password hashing, rate limiting, account lockout, and CSRF verification. Public sign-up always receives the standard USER role.
          </p>
        </div>
      </aside>

      {/* Right auth form */}
      <main className="relative flex flex-col justify-center items-center p-6 sm:p-10 dg-grid-bg dg-circuit-bg">
        <div className="w-full max-w-md">
          <button
            type="button"
            onClick={onBackHome}
            className="mb-8 inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to home</span>
          </button>

          <div className="dg-hud-card dg-scan-line rounded-xl p-7">
            <div className="flex items-center gap-3 mb-6">
              <GhostLogo size={36} className="lg:hidden" />
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  {effectiveMode === 'setup'
                    ? 'Claim owner account'
                    : effectiveMode === 'register'
                    ? 'Create analyst account'
                    : effectiveMode === 'reset'
                    ? 'Redeem reset token'
                    : 'Sign in'}
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  {effectiveMode === 'setup'
                    ? 'One-time initialization — locks immediately after claim'
                    : effectiveMode === 'register'
                    ? 'Creates a standard USER account with private scan history'
                    : effectiveMode === 'reset'
                    ? 'Enter the one-time token issued by the platform owner'
                    : 'Authenticate to access your intelligence workspace'}
                </p>
              </div>
            </div>

            {effectiveMode === 'setup' && (
              <div className="mb-5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex gap-2.5">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  No OWNER account is configured yet. Set a strong unique password to initialize the exclusive owner role. For headless deployments, set <code className="font-mono">OWNER_EMAIL</code> and <code className="font-mono">OWNER_PASSWORD</code> in Secrets.
                </span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {effectiveMode !== 'reset' && (
                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={mfaRequired && effectiveMode === 'login'}
                    placeholder="you@example.org"
                    className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88] disabled:opacity-60"
                  />
                </div>
              )}

              {(effectiveMode === 'register' || effectiveMode === 'setup') && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Display name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={effectiveMode === 'setup' ? 'Platform Owner' : 'Alex Mercer'}
                    className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
                  />
                </div>
              )}

              {effectiveMode === 'reset' && (
                <div>
                  <label htmlFor="auth-reset-token" className="block text-xs font-medium text-slate-300 mb-1.5">
                    One-time reset token
                  </label>
                  <input
                    id="auth-reset-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste owner-issued token"
                    className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
                  />
                </div>
              )}

              {!(mfaRequired && effectiveMode === 'login') && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                    {effectiveMode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={effectiveMode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        effectiveMode === 'login'
                          ? 'Enter password'
                          : `${Math.max(minPasswordLength, effectiveMode === 'setup' ? 10 : minPasswordLength)}+ chars, upper, lower, digit`
                      }
                      className="w-full rounded-lg border border-white/15 bg-[#05080b] pl-3.5 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mfaRequired && effectiveMode === 'login' && (
                <div>
                  <label htmlFor="auth-totp" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Authenticator code (6 digits)
                  </label>
                  <input
                    id="auth-totp"
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full rounded-lg border border-[#00ff88]/50 bg-[#05080b] px-3.5 py-2.5 font-mono text-base tracking-[0.35em] text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setMfaRequired(false);
                      setTotpCode('');
                    }}
                    className="mt-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Use a different account
                  </button>
                </div>
              )}

              {notice && (
                <p className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200 flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </p>
              )}

              {error && (
                <p
                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="dg-btn-primary w-full rounded-lg px-4 py-2.5 text-sm cursor-pointer disabled:opacity-60"
              >
                {loading
                  ? 'Processing...'
                  : effectiveMode === 'setup'
                  ? 'Initialize Owner Account'
                  : effectiveMode === 'register'
                  ? 'Create Account'
                  : effectiveMode === 'reset'
                  ? 'Update Password'
                  : mfaRequired
                  ? 'Verify Code & Sign In'
                  : 'Sign In'}
              </button>
            </form>

            {/* Mode switches (NO public owner registration link when already initialized!) */}
            <div className="mt-6 border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              {effectiveMode === 'login' ? (
                <>
                  {allowPublicRegistration ? (
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        setMfaRequired(false);
                        onChangeMode('register');
                      }}
                      className="text-[#00ff88] hover:underline cursor-pointer"
                    >
                      Create analyst account
                    </button>
                  ) : (
                    <span className="text-slate-500">Registration closed by owner</span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      onChangeMode('reset');
                    }}
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Reset password</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setMfaRequired(false);
                    onChangeMode('login');
                  }}
                  className="text-[#00ff88] hover:underline cursor-pointer"
                >
                  Already have an account? Sign in
                </button>
              )}
              {ownerSetupRequired && effectiveMode !== 'setup' && (
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    onChangeMode('setup');
                  }}
                  className="text-amber-300 hover:underline cursor-pointer"
                >
                  Claim owner setup
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
