import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';

interface ReauthModalProps {
  open: boolean;
  mfaEnabled: boolean;
  onClose: () => void;
  onVerified: (reauthUntil: string) => void;
  reason?: string;
}

export const ReauthModal: React.FC<ReauthModalProps> = ({
  open,
  mfaEnabled,
  onClose,
  onVerified,
  reason = 'This action modifies protected platform settings or privileges.',
}) => {
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Enter your current password to continue.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ reauthActive: boolean; reauthUntil: string }>('/api/auth/reauth', {
        method: 'POST',
        body: { password, totpCode: mfaEnabled ? totpCode : undefined },
      });
      setPassword('');
      setTotpCode('');
      onVerified(res.reauthUntil);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reauth-title"
    >
      <div className="dg-glass w-full max-w-md rounded-xl p-6 shadow-2xl border border-[#00ff88]/30">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#00ff88]/10 text-[#00ff88]">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 id="reauth-title" className="font-display text-lg font-semibold text-white">
                Confirm owner identity
              </h2>
              <p className="text-xs text-slate-400">Re-authentication valid for 10 minutes</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm text-slate-300">{reason}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="reauth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
              Current password
            </label>
            <input
              id="reauth-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
              placeholder="Enter password"
              autoFocus
            />
          </div>

          {mfaEnabled && (
            <div>
              <label htmlFor="reauth-totp" className="block text-xs font-medium text-slate-300 mb-1.5">
                Authenticator code (6 digits)
              </label>
              <input
                id="reauth-totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2.5 font-mono text-sm tracking-[0.3em] text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
                placeholder="000000"
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer disabled:opacity-60"
            >
              {loading ? 'Verifying...' : 'Verify Identity'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
