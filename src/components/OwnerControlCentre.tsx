import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  KeyRound,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  ALL_ADMIN_PERMISSIONS,
  type AdminOverviewResponse,
  type AdminPermission,
  type Announcement,
  type AuditLogEntry,
  type GlobalSettings,
  type LoginHistoryEntry,
  type PublicUser,
} from '../lib/types';

interface OwnerControlCentreProps {
  currentUser: PublicUser;
  reauthActive: boolean;
  onRequestReauth: (reason: string, onSuccess: () => void) => void;
  onBrandingChanged: (branding: GlobalSettings['branding']) => void;
  onAnnouncementsChanged: () => void;
}

type OwnerTab = 'overview' | 'users' | 'settings' | 'announcements' | 'audit' | 'posture';

export const OwnerControlCentre: React.FC<OwnerControlCentreProps> = ({
  currentUser,
  reauthActive,
  onRequestReauth,
  onBrandingChanged,
  onAnnouncementsChanged,
}) => {
  const isOwnerUser = currentUser.role === 'OWNER';
  const canViewUsers = isOwnerUser || currentUser.permissions.includes('view_users');
  const canManageUsers = isOwnerUser || currentUser.permissions.includes('manage_users');
  const canViewAudit = isOwnerUser || currentUser.permissions.includes('view_audit_logs');
  const canManageAnnouncements = isOwnerUser || currentUser.permissions.includes('manage_announcements');

  const [tab, setTab] = useState<OwnerTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginHistoryEntry[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  // Provision user form (owner only)
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'USER' | 'ADMIN'>('USER');
  const [newPerms, setNewPerms] = useState<AdminPermission[]>(['view_users']);

  // Issued reset token modal state
  const [issuedReset, setIssuedReset] = useState<{ email: string; token: string; expiresAt: string } | null>(null);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSeverity, setAnnSeverity] = useState<'info' | 'warning' | 'critical'>('info');

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await apiRequest<AdminOverviewResponse>('/api/admin/overview');
      setOverview(ov);

      if (canViewUsers) {
        const uRes = await apiRequest<{ users: PublicUser[] }>('/api/admin/users');
        setUsers(uRes.users);
      }

      if (canManageAnnouncements) {
        const aRes = await apiRequest<{ announcements: Announcement[] }>('/api/admin/announcements');
        setAnnouncements(aRes.announcements);
      }

      if (isOwnerUser) {
        const [sRes, lRes, hRes] = await Promise.all([
          apiRequest<{ settings: GlobalSettings }>('/api/owner/settings'),
          apiRequest<{ logs: AuditLogEntry[] }>('/api/owner/audit-logs'),
          apiRequest<{ history: LoginHistoryEntry[] }>('/api/owner/login-history'),
        ]);
        setSettings(sRes.settings);
        setAuditLogs(lRes.logs);
        setLoginEvents(hRes.history);
      } else if (canViewAudit) {
        setAuditLogs(ov.recentAuditLogs);
        setLoginEvents(ov.recentSecurityEvents);
      }
    } catch (err) {
      notify('err', err instanceof ApiError ? err.message : 'Unable to load control centre data.');
    } finally {
      setLoading(false);
    }
  }, [canManageAnnouncements, canViewAudit, canViewUsers, isOwnerUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const withReauthRetry = async (reason: string, action: () => Promise<void>) => {
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REAUTH_REQUIRED') {
        onRequestReauth(reason, () => {
          action().catch((retryErr) =>
            notify('err', retryErr instanceof ApiError ? retryErr.message : 'Operation failed.')
          );
        });
      } else {
        notify('err', err instanceof ApiError ? err.message : 'Operation failed.');
      }
    }
  };

  const handleToggleUserStatus = async (target: PublicUser) => {
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    await withReauthRetry('Confirm identity to update account status.', async () => {
      const res = await apiRequest<{ user: PublicUser }>(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      notify('ok', `${res.user.email} is now ${res.user.status}.`);
      loadData();
    });
  };

  const handleToggleAdminRole = async (target: PublicUser, role: 'ADMIN' | 'USER') => {
    await withReauthRetry(`Confirm owner identity to change ${target.email} role to ${role}.`, async () => {
      const perms: AdminPermission[] = role === 'ADMIN' ? ['view_users'] : [];
      const res = await apiRequest<{ user: PublicUser }>(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: { role, permissions: perms },
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      notify('ok', `Updated ${res.user.email} to ${role}.`);
    });
  };

  const handleTogglePermission = async (target: PublicUser, perm: AdminPermission) => {
    const exists = target.permissions.includes(perm);
    const nextPerms = exists
      ? target.permissions.filter((p) => p !== perm)
      : [...target.permissions, perm];
    await withReauthRetry(`Confirm owner identity to update permissions for ${target.email}.`, async () => {
      const res = await apiRequest<{ user: PublicUser }>(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        body: { permissions: nextPerms },
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      notify('ok', `Permissions updated for ${res.user.email}.`);
    });
  };

  const handleIssueResetToken = async (target: PublicUser) => {
    await withReauthRetry(`Confirm owner identity to issue a password reset token for ${target.email}.`, async () => {
      const res = await apiRequest<{ resetToken: string; expiresAt: string; targetEmail: string }>(
        `/api/owner/users/${target.id}/reset-token`,
        { method: 'POST' }
      );
      setIssuedReset({ email: res.targetEmail, token: res.resetToken, expiresAt: res.expiresAt });
    });
  };

  const handleProvisionUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await withReauthRetry('Confirm owner identity to provision a new account.', async () => {
      const res = await apiRequest<{ user: PublicUser }>('/api/owner/users', {
        method: 'POST',
        body: {
          email: newEmail,
          displayName: newName,
          password: newPassword,
          role: newRole,
          permissions: newRole === 'ADMIN' ? newPerms : [],
        },
      });
      setUsers((prev) => [res.user, ...prev]);
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      setNewRole('USER');
      notify('ok', `Created ${res.user.role} account for ${res.user.email}.`);
    });
  };

  const handleSaveSettingsSection = async <K extends keyof GlobalSettings>(
    section: K,
    payload: GlobalSettings[K]
  ) => {
    await withReauthRetry(`Confirm owner identity to update global ${section} settings.`, async () => {
      const res = await apiRequest<{ settings: GlobalSettings }>(`/api/owner/settings/${section}`, {
        method: 'PUT',
        body: payload,
      });
      setSettings(res.settings);
      if (section === 'branding') {
        onBrandingChanged(res.settings.branding);
      }
      notify('ok', `Saved global ${section} settings.`);
      loadData();
    });
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ announcement: Announcement }>('/api/admin/announcements', {
        method: 'POST',
        body: { title: annTitle, body: annBody, severity: annSeverity },
      });
      setAnnouncements((prev) => [res.announcement, ...prev]);
      setAnnTitle('');
      setAnnBody('');
      onAnnouncementsChanged();
      notify('ok', 'Announcement published.');
    } catch (err) {
      notify('err', err instanceof ApiError ? err.message : 'Unable to publish announcement.');
    }
  };

  const handleToggleAnnouncement = async (ann: Announcement) => {
    try {
      await apiRequest(`/api/admin/announcements/${ann.id}`, {
        method: 'PATCH',
        body: { active: !ann.active },
      });
      setAnnouncements((prev) => prev.map((a) => (a.id === ann.id ? { ...a, active: !a.active } : a)));
      onAnnouncementsChanged();
    } catch (err) {
      notify('err', err instanceof ApiError ? err.message : 'Unable to toggle announcement.');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await apiRequest(`/api/admin/announcements/${id}`, { method: 'DELETE' });
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      onAnnouncementsChanged();
      notify('ok', 'Announcement deleted.');
    } catch (err) {
      notify('err', err instanceof ApiError ? err.message : 'Unable to delete announcement.');
    }
  };

  const filteredUsers = users.filter(
    (u) =>
      !userSearch.trim() ||
      u.email.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.displayName.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.role.toLowerCase().includes(userSearch.toLowerCase())
  );

  return (
    <div className="space-y-6 dg-fade-up">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            {isOwnerUser ? 'Owner Control Centre' : 'Administrative Console'}
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {isOwnerUser
              ? 'Exclusive platform governance, global policies, RBAC administration, and security audit trail.'
              : `Scoped administrator session · Granted permissions: ${currentUser.permissions.join(', ') || 'none'}`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isOwnerUser && (
            <button
              type="button"
              onClick={() => onRequestReauth('Verify owner identity for sensitive actions.', () => notify('ok', 'Owner re-authentication active for 10 minutes.'))}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                reauthActive
                  ? 'border-[#00ff88]/40 bg-[#00ff88]/10 text-[#00ff88]'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{reauthActive ? 'Owner Verified' : 'Verify Owner'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-200 hover:border-white/30 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-[#00ff88]/40 bg-[#00ff88]/10 text-[#00ff88]'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-[#070b10] p-1.5 overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'Overview', icon: Activity, show: true },
            { id: 'users', label: 'Users & Admins', icon: Users, show: canViewUsers },
            { id: 'settings', label: 'Global Settings', icon: Settings, show: isOwnerUser },
            { id: 'announcements', label: 'Announcements', icon: Megaphone, show: canManageAnnouncements },
            { id: 'audit', label: 'Audit & Security', icon: ScrollText, show: canViewAudit },
            { id: 'posture', label: 'Security Risks', icon: ShieldCheck, show: true },
          ] as const
        )
          .filter((t) => t.show)
          .map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id ? 'dg-accent-bg dg-accent-text' : 'text-slate-400 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
      </div>

      {loading && !overview ? (
        <div className="dg-glass rounded-xl p-10 text-center text-sm text-slate-400">
          Loading control centre data...
        </div>
      ) : null}

      {/* OVERVIEW TAB */}
      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="dg-glass rounded-xl p-5">
              <p className="text-xs text-slate-400">Total Users</p>
              <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-white">
                {overview.totals.totalUsers}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-400">
                {overview.totals.activeUsers} active · {overview.totals.suspendedUsers} suspended
              </p>
            </div>
            <div className="dg-glass rounded-xl p-5">
              <p className="text-xs text-slate-400">Total Scans</p>
              <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#00ff88]">
                {overview.totals.totalScans}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-400">Persisted in SQLite</p>
            </div>
            <div className="dg-glass rounded-xl p-5">
              <p className="text-xs text-slate-400">Administrators</p>
              <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-purple-300">
                {overview.totals.totalAdmins}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-400">Owner-assigned roles</p>
            </div>
            <div className="dg-glass rounded-xl p-5">
              <p className="text-xs text-slate-400">Auth Events (24h)</p>
              <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-cyan-300">
                {overview.totals.securityEvents24h}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-400">
                {overview.totals.failedLogins24h} failed or blocked
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Scan Volume Chart */}
            <section className="dg-glass rounded-xl p-5 lg:col-span-7 flex flex-col">
              <h2 className="font-display text-sm font-semibold text-white mb-1">Scan Activity History</h2>
              <p className="text-xs text-slate-400 mb-4">Real completed scans grouped by UTC date</p>
              <div className="flex-1 min-h-[220px]">
                {overview.scanVolumeByDay.length === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-white/10 text-xs text-slate-500">
                    No scan activity recorded yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.scanVolumeByDay}>
                      <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#070b10',
                          border: '1px solid rgba(148,163,184,0.2)',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="scans" fill="#00ff88" radius={[4, 4, 0, 0]} barSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>

            {/* System Health & API Status */}
            <section className="dg-glass rounded-xl p-5 lg:col-span-5 space-y-5">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">System Health</h2>
                <dl className="mt-3 space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Status</dt>
                    <dd className="font-mono text-[#00ff88] capitalize">{overview.systemHealth.status}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Database</dt>
                    <dd className="font-mono text-slate-200">{overview.systemHealth.databaseEngine}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Uptime / Memory</dt>
                    <dd className="font-mono tabular-nums text-slate-200">
                      {Math.floor(overview.systemHealth.uptimeSeconds / 60)}m · {overview.systemHealth.memoryRssMb} MB
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Node runtime</dt>
                    <dd className="font-mono text-slate-200">{overview.systemHealth.nodeVersion}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Owner env bootstrap</dt>
                    <dd className="font-mono text-slate-200">
                      {overview.systemHealth.ownerConfiguredViaEnv ? 'OWNER_EMAIL set' : 'Claimed setup'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="border-t border-white/10 pt-4">
                <h3 className="font-display text-sm font-semibold text-white mb-2.5">API & Service Status</h3>
                <ul className="space-y-2.5">
                  {overview.apiStatus.map((svc) => (
                    <li key={svc.service} className="text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-200">{svc.service}</span>
                        <span
                          className={`font-mono capitalize ${
                            svc.status === 'operational'
                              ? 'text-[#00ff88]'
                              : svc.status === 'standby'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                          }`}
                        >
                          {svc.status}
                        </span>
                      </div>
                      <p className="text-slate-400 mt-0.5">{svc.detail}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* USERS & ADMINS TAB */}
      {tab === 'users' && canViewUsers && (
        <div className="space-y-6">
          {issuedReset && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-100 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">One-time password reset token for {issuedReset.email}</p>
                <button
                  type="button"
                  onClick={() => setIssuedReset(null)}
                  className="text-amber-300 hover:underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <p className="font-mono break-all rounded-md bg-black/50 p-2.5 text-[#00ff88]">
                {issuedReset.token}
              </p>
              <p className="text-amber-200/80">
                Valid until {new Date(issuedReset.expiresAt).toLocaleString()}. Deliver securely — this token is shown only once and hashed in SQLite.
              </p>
            </div>
          )}

          {isOwnerUser && (
            <section className="dg-glass rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Plus className="h-4 w-4 text-[#00ff88]" />
                <h2 className="font-display text-base font-semibold text-white">Provision User or Administrator</h2>
              </div>
              <form onSubmit={handleProvisionUser} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="email"
                  required
                  aria-label="New account email"
                  placeholder="admin@example.org"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none"
                />
                <input
                  type="text"
                  required
                  aria-label="New account display name"
                  placeholder="Display name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none"
                />
                <input
                  type="password"
                  required
                  aria-label="Initial password"
                  placeholder="Initial strong password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none"
                />
                <select
                  aria-label="Account role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'USER' | 'ADMIN')}
                  className="rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-xs text-white focus:border-[#00ff88] focus:outline-none"
                >
                  <option value="USER">USER (Standard)</option>
                  <option value="ADMIN">ADMIN (Scoped)</option>
                </select>
                <button type="submit" className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer">
                  Create Account
                </button>
              </form>
              {newRole === 'ADMIN' && (
                <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-300">
                  {ALL_ADMIN_PERMISSIONS.map((perm) => (
                    <label key={perm.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newPerms.includes(perm.key)}
                        onChange={() =>
                          setNewPerms((prev) =>
                            prev.includes(perm.key)
                              ? prev.filter((p) => p !== perm.key)
                              : [...prev, perm.key]
                          )
                        }
                        className="accent-[#00ff88]"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="dg-glass rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-white">Account Directory ({filteredUsers.length})</h2>
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search email, name, or role..."
                aria-label="Search accounts"
                className="rounded-lg border border-white/15 bg-[#05080b] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none sm:w-64"
              />
            </div>

            <div className="divide-y divide-white/10">
              {filteredUsers.map((u) => {
                const isTargetOwner = u.role === 'OWNER';
                return (
                  <div key={u.id} className="py-4 first:pt-1 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                          <span className="font-semibold text-white">{u.displayName}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-300">{u.email}</span>
                          <span className="text-slate-600">·</span>
                          <span
                            className={
                              u.role === 'OWNER'
                                ? 'text-[#00ff88]'
                                : u.role === 'ADMIN'
                                ? 'text-purple-300'
                                : 'text-cyan-300'
                            }
                          >
                            {u.role}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className={u.status === 'active' ? 'text-[#00ff88]' : 'text-rose-400'}>
                            {u.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] font-mono text-slate-500">
                          MFA: {u.mfaEnabled ? 'Enabled' : 'Off'} · Created {new Date(u.createdAt).toLocaleDateString()}
                        </p>
                      </div>

                      {!isTargetOwner && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isOwnerUser && (
                            <button
                              type="button"
                              onClick={() => handleToggleAdminRole(u, u.role === 'ADMIN' ? 'USER' : 'ADMIN')}
                              className="rounded-md border border-purple-500/35 px-2.5 py-1.5 text-[11px] text-purple-200 hover:bg-purple-500/15 cursor-pointer"
                            >
                              {u.role === 'ADMIN' ? 'Demote to User' : 'Promote to Admin'}
                            </button>
                          )}
                          {isOwnerUser && (
                            <button
                              type="button"
                              onClick={() => handleIssueResetToken(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-white/15 px-2.5 py-1.5 text-[11px] text-slate-300 hover:border-white/30 cursor-pointer"
                            >
                              <KeyRound className="h-3 w-3" />
                              <span>Reset Token</span>
                            </button>
                          )}
                          {canManageUsers && (isOwnerUser || u.role === 'USER') && (
                            <button
                              type="button"
                              onClick={() => handleToggleUserStatus(u)}
                              className={`rounded-md border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                                u.status === 'active'
                                  ? 'border-rose-500/40 text-rose-300 hover:bg-rose-500/15'
                                  : 'border-[#00ff88]/40 text-[#00ff88] hover:bg-[#00ff88]/10'
                              }`}
                            >
                              {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {isOwnerUser && u.role === 'ADMIN' && (
                      <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-lg bg-[#05080b] border border-white/10 p-3 text-xs">
                        {ALL_ADMIN_PERMISSIONS.map((perm) => (
                          <label key={perm.key} className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={u.permissions.includes(perm.key)}
                              onChange={() => handleTogglePermission(u, perm.key)}
                              className="accent-[#00ff88]"
                            />
                            <span>{perm.label}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* GLOBAL SETTINGS TAB (OWNER ONLY) */}
      {tab === 'settings' && isOwnerUser && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Branding */}
          <section className="dg-glass rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Branding & Theme</h2>
            <div>
              <label htmlFor="set-appname" className="block text-xs text-slate-300 mb-1">Application name</label>
              <input
                id="set-appname"
                type="text"
                value={settings.branding.appName}
                onChange={(e) => setSettings({ ...settings, branding: { ...settings.branding, appName: e.target.value } })}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-tagline" className="block text-xs text-slate-300 mb-1">Tagline</label>
              <input
                id="set-tagline"
                type="text"
                value={settings.branding.tagline}
                onChange={(e) => setSettings({ ...settings, branding: { ...settings.branding, tagline: e.target.value } })}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-theme" className="block text-xs text-slate-300 mb-1">Accent theme</label>
              <select
                id="set-theme"
                value={settings.branding.accentTheme}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    branding: {
                      ...settings.branding,
                      accentTheme: e.target.value as 'emerald' | 'cyan' | 'purple',
                    },
                  })
                }
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              >
                <option value="emerald">Neon Emerald</option>
                <option value="cyan">Cyber Cyan</option>
                <option value="purple">Electric Purple</option>
              </select>
            </div>
            <div>
              <label htmlFor="set-banner" className="block text-xs text-slate-300 mb-1">Maintenance banner (optional)</label>
              <input
                id="set-banner"
                type="text"
                value={settings.branding.maintenanceBanner}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    branding: { ...settings.branding, maintenanceBanner: e.target.value },
                  })
                }
                placeholder="Shown across the top bar when non-empty"
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => handleSaveSettingsSection('branding', settings.branding)}
              className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer"
            >
              Save Branding
            </button>
          </section>

          {/* Security Policy */}
          <section className="dg-glass rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Security Policies</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sec-maxfail" className="block text-xs text-slate-300 mb-1">Max failed logins</label>
                <input
                  id="sec-maxfail"
                  type="number"
                  min={3}
                  max={20}
                  value={settings.security.maxFailedLogins}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      security: { ...settings.security, maxFailedLogins: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="sec-lockout" className="block text-xs text-slate-300 mb-1">Lockout (min)</label>
                <input
                  id="sec-lockout"
                  type="number"
                  min={1}
                  max={180}
                  value={settings.security.lockoutMinutes}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      security: { ...settings.security, lockoutMinutes: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="sec-timeout" className="block text-xs text-slate-300 mb-1">Session timeout (min)</label>
                <input
                  id="sec-timeout"
                  type="number"
                  min={15}
                  max={1440}
                  value={settings.security.sessionTimeoutMinutes}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      security: { ...settings.security, sessionTimeoutMinutes: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="sec-minpw" className="block text-xs text-slate-300 mb-1">Min password length</label>
                <input
                  id="sec-minpw"
                  type="number"
                  min={8}
                  max={32}
                  value={settings.security.minPasswordLength}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      security: { ...settings.security, minPasswordLength: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.security.allowPublicRegistration}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    security: { ...settings.security, allowPublicRegistration: e.target.checked },
                  })
                }
                className="accent-[#00ff88]"
              />
              <span>Allow public USER account registration</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.security.requireMfaForAdmins}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    security: { ...settings.security, requireMfaForAdmins: e.target.checked },
                  })
                }
                className="accent-[#00ff88]"
              />
              <span>Flag MFA requirement policy for administrators</span>
            </label>
            <button
              type="button"
              onClick={() => handleSaveSettingsSection('security', settings.security)}
              className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer"
            >
              Save Security Policies
            </button>
          </section>

          {/* Scanning & External APIs */}
          <section className="dg-glass rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Scanning & External APIs</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="scan-max" className="block text-xs text-slate-300 mb-1">Max scans / hour</label>
                <input
                  id="scan-max"
                  type="number"
                  min={5}
                  max={500}
                  value={settings.scanning.maxScansPerHour}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      scanning: { ...settings.scanning, maxScansPerHour: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="scan-depth" className="block text-xs text-slate-300 mb-1">Default scan depth</label>
                <select
                  id="scan-depth"
                  value={settings.scanning.defaultScanDepth}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      scanning: {
                        ...settings.scanning,
                        defaultScanDepth: e.target.value as 'standard' | 'deep',
                      },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                >
                  <option value="standard">Standard</option>
                  <option value="deep">Deep</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.scanning.enableDnsChecks}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    scanning: { ...settings.scanning, enableDnsChecks: e.target.checked },
                  })
                }
                className="accent-[#00ff88]"
              />
              <span>Enable timeout-guarded public DNS checks (MX / SPF / DMARC)</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleSaveSettingsSection('scanning', settings.scanning)}
                className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer"
              >
                Save Scan Config
              </button>
              <button
                type="button"
                onClick={() =>
                  handleSaveSettingsSection('externalApis', {
                    ...settings.externalApis,
                    dnsResolverMode:
                      settings.externalApis.dnsResolverMode === 'system' ? 'offline_heuristic' : 'system',
                  })
                }
                className="rounded-lg border border-white/15 px-4 py-2 text-xs text-slate-200 hover:bg-white/5 cursor-pointer"
              >
                DNS Mode: {settings.externalApis.dnsResolverMode === 'system' ? 'Live System' : 'Offline Only'}
              </button>
            </div>
          </section>

          {/* Subscription Quotas */}
          <section className="dg-glass rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Subscription Settings</h2>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="sub-free" className="block text-xs text-slate-300 mb-1">Free scans/mo</label>
                <input
                  id="sub-free"
                  type="number"
                  value={settings.subscription.freeMonthlyScans}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      subscription: { ...settings.subscription, freeMonthlyScans: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="sub-pro" className="block text-xs text-slate-300 mb-1">Pro scans/mo</label>
                <input
                  id="sub-pro"
                  type="number"
                  value={settings.subscription.proMonthlyScans}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      subscription: { ...settings.subscription, proMonthlyScans: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="sub-price" className="block text-xs text-slate-300 mb-1">Pro price ($)</label>
                <input
                  id="sub-price"
                  type="number"
                  value={settings.subscription.proPriceUsd}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      subscription: { ...settings.subscription, proPriceUsd: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 font-mono text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSaveSettingsSection('subscription', settings.subscription)}
              className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer"
            >
              Save Subscription Quotas
            </button>
          </section>
        </div>
      )}

      {/* ANNOUNCEMENTS TAB */}
      {tab === 'announcements' && canManageAnnouncements && (
        <div className="space-y-6">
          <section className="dg-glass rounded-xl p-6">
            <h2 className="font-display text-base font-semibold text-white mb-4">Publish Announcement</h2>
            <form onSubmit={handleCreateAnnouncement} className="space-y-3 max-w-2xl">
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  required
                  placeholder="Headline"
                  aria-label="Announcement title"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="flex-1 rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                />
                <select
                  aria-label="Announcement severity"
                  value={annSeverity}
                  onChange={(e) => setAnnSeverity(e.target.value as 'info' | 'warning' | 'critical')}
                  className="rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <textarea
                required
                rows={2}
                placeholder="Write a concise platform announcement..."
                aria-label="Announcement body"
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#05080b] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
              <button type="submit" className="dg-btn-primary rounded-lg px-4 py-2 text-xs cursor-pointer">
                Publish Announcement
              </button>
            </form>
          </section>

          <section className="dg-glass rounded-xl p-6 space-y-3">
            <h2 className="font-display text-base font-semibold text-white">Published Notices</h2>
            {announcements.length === 0 ? (
              <p className="text-xs text-slate-400">No announcements published yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {announcements.map((a) => (
                  <div key={a.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-white">
                        {a.title}{' '}
                        <span className="ml-2 font-mono text-[11px] text-slate-400">
                          {a.severity} · {a.active ? 'active' : 'hidden'}
                        </span>
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">{a.body}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAnnouncement(a)}
                        className="rounded-md border border-white/15 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
                      >
                        {a.active ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete announcement ${a.title}`}
                        onClick={() => handleDeleteAnnouncement(a.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* AUDIT & SECURITY EVENTS TAB */}
      {tab === 'audit' && canViewAudit && (
        <div className="space-y-6">
          <section className="dg-glass rounded-xl p-5 overflow-x-auto">
            <h2 className="font-display text-base font-semibold text-white mb-4">Administrative Audit Log</h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 font-mono text-slate-400">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Actor</th>
                  <th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 pr-4 font-medium">Severity</th>
                  <th className="py-2 font-medium">Resource</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-200">{log.actorEmail}</td>
                    <td className="py-2.5 pr-4 font-mono text-cyan-300">{log.actorRole}</td>
                    <td className="py-2.5 pr-4 font-mono text-white">{log.action}</td>
                    <td
                      className={`py-2.5 pr-4 font-mono ${
                        log.severity === 'critical'
                          ? 'text-rose-400'
                          : log.severity === 'warning'
                          ? 'text-amber-300'
                          : 'text-[#00ff88]'
                      }`}
                    >
                      {log.severity}
                    </td>
                    <td className="py-2.5 font-mono text-slate-400">{log.resourceType}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="dg-glass rounded-xl p-5 overflow-x-auto">
            <h2 className="font-display text-base font-semibold text-white mb-4">Authentication Security Events</h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 font-mono text-slate-400">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Account</th>
                  <th className="py-2 pr-4 font-medium">Outcome</th>
                  <th className="py-2 pr-4 font-medium">IP</th>
                  <th className="py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {loginEvents.map((evt) => (
                  <tr key={evt.id}>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {new Date(evt.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-200">{evt.email}</td>
                    <td
                      className={`py-2.5 pr-4 font-mono ${
                        evt.outcome === 'success' ? 'text-[#00ff88]' : 'text-rose-400'
                      }`}
                    >
                      {evt.outcome}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-400">{evt.ipAddress}</td>
                    <td className="py-2.5 text-slate-400">{evt.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* SECURITY POSTURE & REMAINING RISKS TAB */}
      {tab === 'posture' && (
        <section className="dg-glass rounded-xl p-6 space-y-5 max-w-4xl">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Implemented Controls & Remaining Risks</h2>
            <p className="text-xs text-slate-400 mt-1">
              No internet-facing platform is completely unhackable. Below is an honest summary of active safeguards and operational items to harden before public production launch.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs leading-relaxed">
            <div className="space-y-2">
              <h3 className="font-semibold text-[#00ff88]">Active Server-Side Controls</h3>
              <ul className="space-y-1.5 text-slate-300 list-disc pl-4">
                <li>scrypt memory-hard password hashing with per-user random salt and timing-safe comparison.</li>
                <li>Server-verified HTTP-only session cookies with SHA-256 hashed tokens stored in SQLite.</li>
                <li>CSRF token and Origin header verification on all state-changing API routes.</li>
                <li>Sliding-window rate limiting and configurable account lockout on failed logins.</li>
                <li>Optional RFC 6238 TOTP multi-factor authentication and 10-minute owner re-authentication.</li>
                <li>Parameterized SQLite prepared statements everywhere; zero raw shell execution.</li>
                <li>Strict RBAC enforcement rejecting direct API privilege escalation and unauthorized owner access.</li>
              </ul>
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold text-amber-300">Documented Remaining Risks</h3>
              <ul className="space-y-1.5 text-slate-300 list-disc pl-4">
                <li>Rate limiter buckets live in memory — multi-instance deployments should use a shared store like Redis.</li>
                <li>Email delivery is not wired for automated password resets; the owner delivers one-time reset tokens manually.</li>
                <li>Third-party breach databases require an external API key to provide real historical breach lookups.</li>
                <li>Always set <code className="font-mono">OWNER_EMAIL</code> and <code className="font-mono">OWNER_PASSWORD</code> in Secrets before exposing this app publicly.</li>
                <li>Container SQLite files live locally under <code className="font-mono">data/</code>; back up or move to managed SQL for multi-region durability.</li>
              </ul>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
