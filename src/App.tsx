import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  UserCog,
  X,
} from 'lucide-react';
import { apiRequest, setCsrfToken } from './lib/api';
import type {
  Announcement,
  BootstrapResponse,
  BrandingSettings,
  ScanRecord,
  SessionInfo,
  TerminalLogLine,
} from './lib/types';
import { GhostLogo } from './components/GhostLogo';
import { MatrixRain } from './components/MatrixRain';
import { LandingPage } from './components/LandingPage';
import { AuthScreen, type AuthMode } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { OwnerControlCentre } from './components/OwnerControlCentre';
import { AccountSettings } from './components/AccountSettings';
import { ReauthModal } from './components/ReauthModal';

type AppPage = 'dashboard' | 'owner' | 'account';

function timeNow(): string {
  return new Date().toISOString().slice(11, 19);
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [branding, setBranding] = useState<BrandingSettings>({
    appName: 'DIGITAL GHOST',
    tagline: 'Digital footprint intelligence and privacy defence',
    accentTheme: 'emerald',
    maintenanceBanner: '',
  });
  const [ownerSetupRequired, setOwnerSetupRequired] = useState(false);
  const [allowPublicRegistration, setAllowPublicRegistration] = useState(true);
  const [minPasswordLength, setMinPasswordLength] = useState(10);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [stats, setStats] = useState({ protectedAccounts: 0, completedScans: 0, activePolicies: 4 });

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [view, setView] = useState<'landing' | 'auth' | 'app'>('landing');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [page, setPage] = useState<AppPage>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [activeScan, setActiveScan] = useState<ScanRecord | null>(null);
  const [sessionLogs, setSessionLogs] = useState<TerminalLogLine[]>([]);

  const [reauthModal, setReauthModal] = useState<{
    open: boolean;
    reason: string;
    onVerified?: () => void;
  }>({ open: false, reason: '' });

  // Apply dynamic owner-controlled accent theme on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-accent', branding.accentTheme || 'emerald');
    document.title = `${branding.appName} — Cybersecurity Intelligence Command Centre`;
  }, [branding.accentTheme, branding.appName]);

  const loadScans = useCallback(async () => {
    try {
      const res = await apiRequest<{ scans: ScanRecord[] }>('/api/scans');
      setScans(res.scans);
      setActiveScan((prev) => prev ?? res.scans[0] ?? null);
    } catch {
      setScans([]);
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiRequest<BootstrapResponse>('/api/public/bootstrap');
      setBranding(data.branding);
      setOwnerSetupRequired(data.ownerSetupRequired);
      setAllowPublicRegistration(data.allowPublicRegistration);
      setMinPasswordLength(data.minPasswordLength);
      setAnnouncements(data.announcements);
      setStats(data.stats);

      if (data.authenticated && data.session) {
        setCsrfToken(data.session.csrfToken);
        setSession(data.session);
        setView('app');
        setSessionLogs([
          {
            timestamp: timeNow(),
            tag: 'SYSTEM INITIALIZED',
            level: 'info',
            message: `${data.branding.appName} command centre loaded.`,
          },
          {
            timestamp: timeNow(),
            tag: 'AUTHENTICATION VERIFIED',
            level: 'ok',
            message: `Active session for ${data.session.user.email} (${data.session.user.role}).`,
          },
        ]);
        await loadScans();

        // Guard hash routes strictly by role
        if (window.location.hash === '#owner' && (data.session.user.role === 'OWNER' || data.session.user.role === 'ADMIN')) {
          setPage('owner');
        }
      } else {
        setCsrfToken(null);
        setSession(null);
        // Never let unauthenticated visitors bypass into dashboard/owner via URL hash
        if (window.location.hash === '#owner' || window.location.hash === '#dashboard') {
          window.history.replaceState(null, '', '#');
        }
        setView('landing');
      }
    } finally {
      setLoading(false);
    }
  }, [loadScans]);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  // Enforce RBAC client guard whenever hash changes manually
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#owner') {
        if (session?.user.role === 'OWNER' || session?.user.role === 'ADMIN') {
          setPage('owner');
        } else {
          setPage('dashboard');
          window.history.replaceState(null, '', '#dashboard');
        }
      } else if (window.location.hash === '#account' && session) {
        setPage('account');
      } else if (window.location.hash === '#dashboard' && session) {
        setPage('dashboard');
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [session]);

  const handleAuthenticated = async (newSession: SessionInfo, ownerJustClaimed = false) => {
    setCsrfToken(newSession.csrfToken);
    setSession(newSession);
    if (ownerJustClaimed) {
      setOwnerSetupRequired(false);
    }
    setSessionLogs([
      {
        timestamp: timeNow(),
        tag: 'SYSTEM INITIALIZED',
        level: 'info',
        message: `${branding.appName} session established.`,
      },
      {
        timestamp: timeNow(),
        tag: 'AUTHENTICATION VERIFIED',
        level: 'ok',
        message: `Signed in as ${newSession.user.email} (${newSession.user.role}).`,
      },
    ]);
    setView('app');
    setPage(ownerJustClaimed ? 'owner' : 'dashboard');
    window.history.replaceState(null, '', ownerJustClaimed ? '#owner' : '#dashboard');
    await loadScans();
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear client state even if session already expired
    }
    setCsrfToken(null);
    setSession(null);
    setScans([]);
    setActiveScan(null);
    setSessionLogs([]);
    setPage('dashboard');
    setView('landing');
    window.history.replaceState(null, '', '#');
  };

  const navigatePage = (next: AppPage) => {
    if (next === 'owner' && session?.user.role !== 'OWNER' && session?.user.role !== 'ADMIN') {
      return;
    }
    setPage(next);
    setMobileMenuOpen(false);
    window.history.replaceState(null, '', `#${next}`);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050709] flex flex-col items-center justify-center gap-4 text-slate-300">
        <GhostLogo size={54} />
        <p className="font-mono text-xs tracking-wider text-[#00ff88]">INITIALIZING DIGITAL GHOST...</p>
      </div>
    );
  }

  if (view === 'landing') {
    return (
      <LandingPage
        branding={branding}
        ownerSetupRequired={ownerSetupRequired}
        stats={stats}
        announcements={announcements}
        onNavigateAuth={(mode) => {
          setAuthMode(mode);
          setView('auth');
        }}
      />
    );
  }

  if (view === 'auth' || !session) {
    return (
      <AuthScreen
        mode={authMode}
        branding={branding}
        ownerSetupRequired={ownerSetupRequired}
        allowPublicRegistration={allowPublicRegistration}
        minPasswordLength={minPasswordLength}
        onChangeMode={setAuthMode}
        onBackHome={() => setView('landing')}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const canOpenAdminConsole = session.user.role === 'OWNER' || session.user.role === 'ADMIN';

  const navItems: Array<{ id: AppPage; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Intelligence Hub', icon: LayoutDashboard },
    ...(canOpenAdminConsole
      ? [{
          id: 'owner' as AppPage,
          label: session.user.role === 'OWNER' ? 'Owner Control' : 'Admin Console',
          icon: ShieldAlert,
        }]
      : []),
    { id: 'account', label: 'Account & MFA', icon: UserCog },
  ];

  return (
    <div className="min-h-screen bg-[#050709] text-slate-100 flex relative dg-crt-overlay">
      {/* Subtle background ambience */}
      <div className="fixed inset-0 dg-circuit-bg pointer-events-none opacity-85" />
      <MatrixRain opacity={0.11} density={0.62} className="fixed inset-0 h-full w-full pointer-events-none" />

      {/* Sidebar (Desktop) */}
      <aside className="hidden lg:flex sticky top-0 h-screen z-20 w-64 shrink-0 flex-col border-r border-white/10 bg-[#060a0e]/92 backdrop-blur-xl">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-white/10">
          <GhostLogo size={34} />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold tracking-wider text-white truncate dg-glitch">
              {branding.appName}
            </p>
            <p className="font-mono text-[10px] dg-accent-text dg-phosphor">{session.user.role}</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigatePage(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'dg-accent-bg dg-accent-text'
                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{session.user.displayName}</p>
            <p className="font-mono text-[11px] text-slate-400 truncate">{session.user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-64 bg-[#060a0e] border-r border-white/10 flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <GhostLogo size={28} />
                <span className="font-display text-sm font-bold text-white">{branding.appName}</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigatePage(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium cursor-pointer ${
                      page === item.id
                        ? 'dg-accent-bg dg-accent-text'
                        : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/10 bg-[#050709]/85 backdrop-blur-md px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-white/10 p-2 text-slate-300 hover:text-white cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="font-mono text-xs text-slate-400 truncate">
              {branding.appName} /{' '}
              <span className="text-slate-100">
                {page === 'dashboard'
                  ? 'Intelligence Hub'
                  : page === 'owner'
                  ? session.user.role === 'OWNER'
                    ? 'Owner Control'
                    : 'Admin Console'
                  : 'Account & MFA'}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative">
              <button
                type="button"
                aria-label="Toggle announcements"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/5 p-2 text-slate-300 hover:border-white/25 hover:text-white cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {announcements.length > 0 && (
                  <span className="ml-1 font-mono text-[10px] dg-accent-text tabular-nums">
                    {announcements.length}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-white/15 bg-[#080d12] p-4 shadow-2xl z-40">
                  <h3 className="font-display text-sm font-semibold text-white mb-2">
                    Platform Announcements
                  </h3>
                  {announcements.length === 0 ? (
                    <p className="text-xs text-slate-400">No active announcements.</p>
                  ) : (
                    <ul className="space-y-2.5 divide-y divide-white/10">
                      {announcements.map((a) => (
                        <li key={a.id} className="pt-2.5 first:pt-0 text-xs">
                          <p className="font-semibold text-white">{a.title}</p>
                          <p className="text-slate-400 mt-0.5">{a.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigatePage('account')}
              className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:border-[#00ff88]/40 cursor-pointer whitespace-nowrap"
            >
              <span>{session.user.displayName}</span>
              <span className="font-mono text-[10px] dg-accent-text">{session.user.role}</span>
            </button>
          </div>
        </header>

        {branding.maintenanceBanner && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-2 text-xs text-amber-200">
            {branding.maintenanceBanner}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {page === 'dashboard' && (
            <DashboardView
              scans={scans}
              activeScan={activeScan}
              sessionLogs={sessionLogs}
              onSelectScan={setActiveScan}
              onScanCreated={(scan) => {
                setScans((prev) => [scan, ...prev]);
                setActiveScan(scan);
              }}
              onScanDeleted={(id) => {
                setScans((prev) => {
                  const next = prev.filter((s) => s.id !== id);
                  if (activeScan?.id === id) setActiveScan(next[0] ?? null);
                  return next;
                });
              }}
              onClearLogs={() => setSessionLogs([])}
            />
          )}

          {page === 'owner' && canOpenAdminConsole && (
            <OwnerControlCentre
              currentUser={session.user}
              reauthActive={session.reauthActive}
              onRequestReauth={(reason, onVerified) =>
                setReauthModal({ open: true, reason, onVerified })
              }
              onBrandingChanged={(nextBranding) => setBranding(nextBranding)}
              onAnnouncementsChanged={async () => {
                const data = await apiRequest<BootstrapResponse>('/api/public/bootstrap');
                setAnnouncements(data.announcements);
              }}
            />
          )}

          {page === 'account' && (
            <AccountSettings
              user={session.user}
              onUserUpdated={(updatedUser) =>
                setSession((prev) => (prev ? { ...prev, user: updatedUser } : prev))
              }
            />
          )}
        </main>
      </div>

      <ReauthModal
        open={reauthModal.open}
        mfaEnabled={session.user.mfaEnabled}
        reason={reauthModal.reason}
        onClose={() => setReauthModal({ open: false, reason: '' })}
        onVerified={(reauthUntil) => {
          setSession((prev) =>
            prev ? { ...prev, reauthActive: true, reauthUntil } : prev
          );
          const cb = reauthModal.onVerified;
          setReauthModal({ open: false, reason: '' });
          if (cb) cb();
        }}
      />
    </div>
  );
}
