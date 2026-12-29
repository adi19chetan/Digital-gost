import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { LoginHistoryEntry, PublicUser } from '../lib/types';

interface AccountSettingsProps {
  user: PublicUser;
  onUserUpdated: (user: PublicUser) => void;
}

export const AccountSettings: React.FC<AccountSettingsProps> = ({ user, onUserUpdated }) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [mfaMsg, setMfaMsg] = useState('');
  const [mfaErr, setMfaErr] = useState('');

  const [history, setHistory] = useState<LoginHistoryEntry[]>([]);

  useEffect(() => {
    setDisplayName(user.displayName);
  }, [user.displayName]);

  useEffect(() => {
    apiRequest<{ history: LoginHistoryEntry[] }>('/api/account/login-history')
      .then((res) => setHistory(res.history))
      .catch(() => setHistory([]));
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr('');
    setProfileMsg('');
    try {
      const res = await apiRequest<{ user: PublicUser }>('/api/account/profile', {
        method: 'PATCH',
        body: { displayName },
      });
      onUserUpdated(res.user);
      setProfileMsg('Profile updated.');
    } catch (err) {
      setProfileErr(err instanceof ApiError ? err.message : 'Update failed.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr('');
    setPwMsg('');
    try {
      await apiRequest('/api/account/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg('Password updated. Other active sessions were signed out.');
    } catch (err) {
      setPwErr(err instanceof ApiError ? err.message : 'Password change failed.');
    }
  };

  const handleStartMfa = async () => {
    setMfaErr('');
    setMfaMsg('');
    try {
      const res = await apiRequest<{ secret: string; otpauthUri: string; qrDataUrl: string }>(
        '/api/account/mfa/setup',
        { method: 'POST' }
      );
      setMfaSetup({ secret: res.secret, qrDataUrl: res.qrDataUrl });
    } catch (err) {
      setMfaErr(err instanceof ApiError ? err.message : 'Unable to start MFA setup.');
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaErr('');
    setMfaMsg('');
    try {
      const res = await apiRequest<{ user: PublicUser }>('/api/account/mfa/enable', {
        method: 'POST',
        body: { code: mfaCode },
      });
      onUserUpdated(res.user);
      setMfaSetup(null);
      setMfaCode('');
      setMfaMsg('Two-factor authentication is now enabled.');
    } catch (err) {
      setMfaErr(err instanceof ApiError ? err.message : 'Verification failed.');
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaErr('');
    setMfaMsg('');
    try {
      const res = await apiRequest<{ user: PublicUser }>('/api/account/mfa/disable', {
        method: 'POST',
        body: { password: disablePassword },
      });
      onUserUpdated(res.user);
      setDisablePassword('');
      setMfaMsg('Two-factor authentication disabled.');
    } catch (err) {
      setMfaErr(err instanceof ApiError ? err.message : 'Unable to disable MFA.');
    }
  };

  return (
    <div className="space-y-6 dg-fade-up max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Account & Security</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          {user.email} · Role: <span className="font-mono text-[#00ff88]">{user.role}</span> · MFA:{' '}
          <span className={user.mfaEnabled ? 'text-[#00ff88]' : 'text-amber-300'}>
            {user.mfaEnabled ? 'Enabled' : 'Not enabled'}
          </span>
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile */}
        <section className="dg-glass rounded-xl p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <UserCheck className="h-4 w-4 text-[#00ff88]" />
            <h2 className="font-display text-base font-semibold text-white">Profile Details</h2>
          </div>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label htmlFor="acc-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Display name
              </label>
              <input
                id="acc-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            {profileMsg && <p className="text-xs text-[#00ff88]">{profileMsg}</p>}
            {profileErr && <p className="text-xs text-rose-400">{profileErr}</p>}
            <button type="submit" className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer">
              Save Profile
            </button>
          </form>
        </section>

        {/* Password */}
        <section className="dg-glass rounded-xl p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <KeyRound className="h-4 w-4 text-cyan-300" />
            <h2 className="font-display text-base font-semibold text-white">Change Password</h2>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label htmlFor="acc-cur-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
                Current password
              </label>
              <input
                id="acc-cur-pw"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="acc-new-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
                New password
              </label>
              <input
                id="acc-new-pw"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Upper, lower, digit required"
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            {pwMsg && <p className="text-xs text-[#00ff88]">{pwMsg}</p>}
            {pwErr && <p className="text-xs text-rose-400">{pwErr}</p>}
            <button type="submit" className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer">
              Update Password
            </button>
          </form>
        </section>
      </div>

      {/* Multi-Factor Authentication */}
      <section className="dg-glass rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-2">
          <ShieldCheck className="h-4 w-4 text-purple-300" />
          <h2 className="font-display text-base font-semibold text-white">Multi-Factor Authentication (TOTP)</h2>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Protect your account with a 6-digit authenticator code compatible with Google Authenticator, Authy, or 1Password.
        </p>

        {!user.mfaEnabled && !mfaSetup && (
          <button
            type="button"
            onClick={handleStartMfa}
            className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer"
          >
            Set Up Authenticator App
          </button>
        )}

        {!user.mfaEnabled && mfaSetup && (
          <div className="flex flex-col md:flex-row gap-6 items-start">
            <img
              src={mfaSetup.qrDataUrl}
              alt="TOTP authenticator QR code"
              className="h-44 w-44 rounded-lg border border-white/15 bg-[#050709] p-1"
            />
            <form onSubmit={handleEnableMfa} className="space-y-3 max-w-sm flex-1">
              <p className="text-xs text-slate-300">
                Scan this QR code or enter the setup key manually:
              </p>
              <p className="font-mono text-xs break-all rounded-md border border-white/15 bg-[#05080b] px-3 py-2 text-[#00ff88]">
                {mfaSetup.secret}
              </p>
              <div>
                <label htmlFor="mfa-verify-code" className="block text-xs font-medium text-slate-300 mb-1">
                  Enter 6-digit verification code
                </label>
                <input
                  id="mfa-verify-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2 font-mono text-sm tracking-[0.3em] text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <button type="submit" className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer">
                  Verify & Enable MFA
                </button>
                <button
                  type="button"
                  onClick={() => setMfaSetup(null)}
                  className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {user.mfaEnabled && (
          <form onSubmit={handleDisableMfa} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 max-w-md">
            <div className="flex-1">
              <label htmlFor="mfa-disable-pw" className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm password to disable MFA
              </label>
              <input
                id="mfa-disable-pw"
                type="password"
                required
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2 text-sm text-white focus:border-rose-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Disable MFA
            </button>
          </form>
        )}

        {mfaMsg && <p className="mt-3 text-xs text-[#00ff88]">{mfaMsg}</p>}
        {mfaErr && <p className="mt-3 text-xs text-rose-400">{mfaErr}</p>}
      </section>

      {/* Login Activity History */}
      <section className="dg-glass rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-white mb-4">Your Login Activity</h2>
        {history.length === 0 ? (
          <p className="text-xs text-slate-400">No login activity recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 font-mono text-slate-400">
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">Outcome</th>
                  <th className="py-2 pr-4 font-medium">IP Address</th>
                  <th className="py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 pr-4 font-mono ${
                        entry.outcome === 'success' ? 'text-[#00ff88]' : 'text-rose-400'
                      }`}
                    >
                      {entry.outcome}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-400">{entry.ipAddress}</td>
                    <td className="py-2.5 text-slate-400">{entry.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
