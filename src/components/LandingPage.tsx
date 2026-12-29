import React from 'react';
import { ArrowRight, ShieldCheck, Radar, KeyRound } from 'lucide-react';
import type { Announcement, BrandingSettings } from '../lib/types';
import { GhostLogo } from './GhostLogo';
import { MatrixRain } from './MatrixRain';
import { ScrambleText } from './ScrambleText';

interface LandingPageProps {
  branding: BrandingSettings;
  ownerSetupRequired: boolean;
  stats: {
    protectedAccounts: number;
    completedScans: number;
    activePolicies: number;
  };
  announcements: Announcement[];
  onNavigateAuth: (mode: 'login' | 'register' | 'setup') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  branding,
  ownerSetupRequired,
  stats,
  announcements,
  onNavigateAuth,
}) => {
  return (
    <div className="min-h-screen bg-[#050709] text-slate-100 flex flex-col dg-crt-overlay">
      {/* Three-zone top bar contract */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050709]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-wider text-white whitespace-nowrap shrink-0 dg-glitch"
          >
            <GhostLogo size={30} />
            <span>{branding.appName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#capabilities" className="hover:text-[#00ff88] transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#governance" className="hover:text-[#00ff88] transition-colors whitespace-nowrap shrink-0">
              Governance
            </a>
            <a href="#security" className="hover:text-[#00ff88] transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onNavigateAuth(ownerSetupRequired ? 'setup' : 'login')}
            className="dg-btn-primary rounded-lg px-4 py-2 text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            {ownerSetupRequired ? 'Claim Owner' : 'Sign In'}
          </button>
        </div>
      </header>

      {branding.maintenanceBanner && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-2 text-center text-xs text-amber-200">
          {branding.maintenanceBanner}
        </div>
      )}

      {announcements.length > 0 && (
        <div className="border-b border-cyan-500/20 bg-cyan-500/5 px-6 py-2 text-center text-xs text-cyan-200">
          <span className="font-semibold">{announcements[0].title}:</span> {announcements[0].body}
        </div>
      )}

      {/* Hero Section */}
      <main id="top" className="flex-1">
        <section className="relative overflow-hidden border-b border-white/10">
          <img
            src="/src/assets/images/hero_command_center_1798564447513.jpg"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-50"
          />
          <MatrixRain opacity={0.34} density={0.85} className="absolute inset-0 h-full w-full" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#050709]/72 via-[#050709]/56 to-[#050709]" />

          <div className="relative z-10 mx-auto max-w-7xl px-6 py-24 md:py-32">
            <div className="max-w-3xl">
              <div className="mb-6 inline-flex items-center gap-3">
                <GhostLogo size={48} />
                <span className="font-mono text-xs dg-accent-text dg-phosphor">
                  Cybersecurity Intelligence · Owner-Governed RBAC
                </span>
              </div>

              <h1
                className="font-display font-bold tracking-tight text-white leading-[1.06] dg-glitch"
                style={{ fontSize: 'clamp(2.35rem, 4.6vw, 4rem)', textWrap: 'balance' }}
              >
                <ScrambleText text="Map your digital footprint before exposure becomes a breach." durationMs={850} />
              </h1>

              <p className="mt-6 max-w-2xl text-base md:text-lg leading-relaxed text-slate-300">
                {branding.tagline}. Analyse email, username, and domain attack surfaces inside a role-protected intelligence workspace with live audit trails and owner-only governance.
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigateAuth(ownerSetupRequired ? 'setup' : 'login')}
                  className="dg-btn-primary inline-flex items-center gap-2 rounded-lg px-6 py-3 text-sm whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{ownerSetupRequired ? 'Initialize Owner Account' : 'Open Command Centre'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('register')}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-6 py-3 text-sm font-medium text-slate-100 hover:border-[#00ff88]/50 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Create Analyst Account
                </button>
              </div>
              {ownerSetupRequired && (
                <p className="mt-4 font-mono text-xs text-[#00ff88]">
                  First-run setup active: claim the single OWNER account before sharing this instance.
                </p>
              )}
            </div>

            {/* Real backend-derived platform counters */}
            <div className="mt-16 grid grid-cols-1 sm:grid-cols-3 gap-6 border-t border-white/10 pt-8 max-w-3xl">
              <div>
                <p className="font-mono text-3xl font-bold tabular-nums text-white">{stats.protectedAccounts}</p>
                <p className="mt-1 text-xs text-slate-400">Registered accounts in SQLite store</p>
              </div>
              <div>
                <p className="font-mono text-3xl font-bold tabular-nums text-[#00ff88]">{stats.completedScans}</p>
                <p className="mt-1 text-xs text-slate-400">Completed footprint analyses</p>
              </div>
              <div>
                <p className="font-mono text-3xl font-bold tabular-nums text-cyan-300">{stats.activePolicies}</p>
                <p className="mt-1 text-xs text-slate-400">Active lockout & session policies</p>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="mx-auto max-w-7xl px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl md:text-3xl font-semibold text-white">
              Real intelligence workflows, no simulated noise.
            </h2>
            <p className="mt-3 text-sm md:text-base text-slate-400">
              Every risk score, DNS record check, and audit log entry is produced on the server and persisted in SQLite.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
            <article className="dg-hud-card dg-glass-hover dg-scan-line rounded-xl p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-[#00ff88]/10 text-[#00ff88]">
                <Radar className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-semibold text-white">Footprint & DNS Discovery</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Inspect emails, usernames, and domains for biographical leakage, disposable mail exposure, role prefixes, MX records, SPF, and DMARC policies.
              </p>
            </article>

            <article id="governance" className="dg-hud-card dg-glass-hover rounded-xl p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-purple-500/15 text-purple-300">
                <KeyRound className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-semibold text-white">Owner-Only Control Centre</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Separate OWNER, ADMIN, USER, and GUEST access enforced strictly on every backend endpoint. Admins can never override owner permissions.
              </p>
            </article>

            <article id="security" className="dg-hud-card dg-glass-hover rounded-xl p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-semibold text-white">Defence-in-Depth Controls</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                scrypt password hashing, RFC 6238 TOTP MFA, HTTP-only sessions, CSRF header verification, login rate limiting, lockout protection, and re-authentication.
              </p>
            </article>
          </div>
        </section>

        {/* Honest security posture note */}
        <section className="border-t border-white/10 bg-[#070b10]">
          <div className="mx-auto max-w-7xl px-6 py-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="max-w-2xl">
              <h3 className="font-display text-base font-semibold text-white">Transparent Security Posture</h3>
              <p className="mt-1.5 text-sm text-slate-400">
                No web application is impossible to compromise. Digital Ghost documents practical server-side protections and clearly flags external integrations—such as third-party breach databases—when not connected.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="rounded-lg border border-white/15 px-5 py-2.5 text-xs font-medium text-slate-200 hover:border-[#00ff88]/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In to Workspace
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 px-6 py-6 text-center text-xs text-slate-500">
        {branding.appName} · Role-protected cybersecurity intelligence workspace
      </footer>
    </div>
  );
};
