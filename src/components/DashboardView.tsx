import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Download,
  Globe,
  Mail,
  Radar,
  Search,
  Shield,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { ScanRecord, ScanTargetType, TerminalLogLine } from '../lib/types';
import { RiskScoreGauge } from './RiskScoreGauge';
import { NetworkMap } from './NetworkMap';
import { TerminalPanel } from './TerminalPanel';

interface DashboardViewProps {
  scans: ScanRecord[];
  activeScan: ScanRecord | null;
  sessionLogs: TerminalLogLine[];
  onSelectScan: (scan: ScanRecord) => void;
  onScanCreated: (scan: ScanRecord) => void;
  onScanDeleted: (id: string) => void;
  onClearLogs: () => void;
}

type DetailTab = 'findings' | 'profiles' | 'exposure' | 'timeline' | 'history';

const SEVERITY_STYLES = {
  low: 'text-[#00ff88]',
  moderate: 'text-cyan-300',
  elevated: 'text-amber-300',
  critical: 'text-rose-400',
};

const BAR_COLORS = ['#00ff88', '#22d3ee', '#a855f7', '#f59e0b'];

export const DashboardView: React.FC<DashboardViewProps> = ({
  scans,
  activeScan,
  sessionLogs,
  onSelectScan,
  onScanCreated,
  onScanDeleted,
  onClearLogs,
}) => {
  const [targetType, setTargetType] = useState<ScanTargetType>('email');
  const [targetValue, setTargetValue] = useState('');
  const [depth, setDepth] = useState<'standard' | 'deep'>('standard');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTab>('findings');
  const [historyFilter, setHistoryFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | 'low' | 'moderate' | 'elevated' | 'critical'>('all');

  const combinedLogs = useMemo(() => {
    const base = [...sessionLogs];
    if (activeScan) {
      return [...base, ...activeScan.result.terminalLogs];
    }
    return base;
  }, [sessionLogs, activeScan]);

  const filteredHistory = useMemo(() => {
    return scans.filter((s) => {
      const matchesText =
        !historyFilter.trim() ||
        s.targetValue.toLowerCase().includes(historyFilter.toLowerCase()) ||
        s.targetType.toLowerCase().includes(historyFilter.toLowerCase());
      const matchesLevel = levelFilter === 'all' || s.riskLevel === levelFilter;
      return matchesText && matchesLevel;
    });
  }, [scans, historyFilter, levelFilter]);

  const avgRisk = useMemo(() => {
    if (scans.length === 0) return null;
    return Math.round(scans.reduce((acc, s) => acc + s.riskScore, 0) / scans.length);
  }, [scans]);

  const handleRunScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setScanError('');
    if (!targetValue.trim()) {
      setScanError('Enter an email, username, or domain to analyze.');
      return;
    }

    setScanning(true);
    setScanProgress(18);
    const timer = window.setInterval(() => {
      setScanProgress((p) => (p >= 88 ? p : p + 14));
    }, 180);

    try {
      const res = await apiRequest<{ scan: ScanRecord }>('/api/scans', {
        method: 'POST',
        body: { targetType, targetValue: targetValue.trim(), depth },
      });
      setScanProgress(100);
      onScanCreated(res.scan);
      setTargetValue('');
      setActiveTab('findings');
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Scan request failed.');
    } finally {
      window.clearInterval(timer);
      setTimeout(() => {
        setScanning(false);
        setScanProgress(0);
      }, 260);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/scans/${id}`, { method: 'DELETE' });
      onScanDeleted(id);
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Unable to delete scan.');
    }
  };

  const handleExportReport = () => {
    if (!activeScan) return;
    const blob = new Blob([JSON.stringify(activeScan, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `digital-ghost-report-${activeScan.targetType}-${activeScan.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 dg-fade-up">
      {/* Live Scan Composer */}
      <section className="dg-hud-card dg-scan-line rounded-xl p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Intelligence Dashboard</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Analyze an identifier using deterministic structural heuristics and timeout-guarded DNS checks.
            </p>
          </div>
          {activeScan && (
            <button
              type="button"
              onClick={handleExportReport}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-[#00ff88]/50 hover:text-white whitespace-nowrap shrink-0 cursor-pointer self-start md:self-auto"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Report</span>
            </button>
          )}
        </div>

        <form onSubmit={handleRunScan} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'email', label: 'Email', icon: Mail },
                { id: 'username', label: 'Username', icon: UserIcon },
                { id: 'domain', label: 'Domain', icon: Globe },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = targetType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTargetType(opt.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'dg-accent-bg dg-accent-border dg-accent-text'
                      : 'border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}

            <div className="sm:ml-auto flex items-center gap-1 rounded-lg border border-white/10 bg-[#05080b] p-1">
              {(['standard', 'deep'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDepth(d)}
                  className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    depth === d ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <label htmlFor="scan-target-input" className="sr-only">
                Target identifier to scan
              </label>
              <input
                id="scan-target-input"
                type="text"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder={
                  targetType === 'email'
                    ? 'analyst@example.org'
                    : targetType === 'username'
                    ? '@security_handle'
                    : 'example.org'
                }
                className="w-full rounded-lg border border-white/15 bg-[#05080b] pl-10 pr-4 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none focus:ring-1 focus:ring-[#00ff88]"
              />
            </div>
            <button
              type="submit"
              disabled={scanning}
              className="dg-btn-primary inline-flex items-center justify-center gap-2 rounded-lg px-6 py-2.5 text-sm whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Radar className="h-4 w-4" />
              <span>{scanning ? 'Scanning...' : 'Run Scan'}</span>
            </button>
          </div>

          {scanning && (
            <div className="space-y-1.5" aria-live="polite">
              <div className="flex items-center justify-between font-mono text-[11px] text-[#00ff88]">
                <span>Analysing {targetType} surface...</span>
                <span className="tabular-nums">{scanProgress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#00ff88]"
                  style={{
                    width: `${scanProgress}%`,
                    transition: 'width 180ms ease',
                    boxShadow: '0 0 12px #00ff88',
                  }}
                />
              </div>
            </div>
          )}

          {scanError && (
            <p className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300" role="alert">
              {scanError}
            </p>
          )}
        </form>
      </section>

      {/* Top Metrics & Activity Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Digital Risk Score Gauge */}
        <section className="dg-hud-card rounded-xl p-5 lg:col-span-3 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Risk Snapshot</h2>
            <p className="font-mono text-[11px] text-slate-400 mt-0.5 truncate">
              {activeScan ? activeScan.targetValue : 'No active target'}
            </p>
          </div>
          <RiskScoreGauge
            score={activeScan ? activeScan.riskScore : null}
            level={activeScan ? activeScan.riskLevel : null}
          />
          <div className="border-t border-white/10 pt-3 flex items-center justify-between text-xs text-slate-400">
            <span>Saved scans</span>
            <span className="font-mono font-semibold tabular-nums text-white">{scans.length}</span>
          </div>
        </section>

        {/* Risk Breakdown Bar Chart */}
        <section className="dg-hud-card rounded-xl p-5 lg:col-span-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">Exposure Vector Breakdown</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeScan
                  ? `${activeScan.durationMs}ms server run · Avg history score ${avgRisk ?? '—'}`
                  : 'Run a scan to populate vector scores'}
              </p>
            </div>
          </div>
          <div className="flex-1 min-h-[210px]">
            {activeScan ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeScan.result.scoreBreakdown}
                  layout="vertical"
                  margin={{ top: 4, right: 16, bottom: 4, left: 8 }}
                >
                  <XAxis type="number" domain={[0, 100]} stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={136}
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#070b10',
                      border: '1px solid rgba(148,163,184,0.2)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Bar dataKey="score" radius={[0, 4, 4, 0]} barSize={20}>
                    {activeScan.result.scoreBreakdown.map((_entry, index) => (
                      <Cell key={`cell-${index}`} fill={BAR_COLORS[index % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-white/10 p-6 text-center text-xs text-slate-500">
                Vector breakdown chart appears immediately after your first completed scan.
              </div>
            )}
          </div>
        </section>

        {/* Live Activity Terminal */}
        <div className="lg:col-span-4">
          <TerminalPanel
            logs={combinedLogs}
            title="Live Scan Terminal"
            onClear={onClearLogs}
          />
        </div>
      </div>

      {/* Interactive Digital Footprint Network Map */}
      <NetworkMap
        nodes={activeScan?.result.networkNodes ?? []}
        edges={activeScan?.result.networkEdges ?? []}
        targetLabel={activeScan?.targetValue}
      />

      {/* Detailed Tabbed Intelligence Panels */}
      <section className="dg-hud-card rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center gap-1 border-b border-white/10 bg-[#060a0e] px-4 py-2.5 overflow-x-auto">
          {(
            [
              { id: 'findings', label: 'Privacy Centre' },
              { id: 'profiles', label: 'Public Profiles' },
              { id: 'exposure', label: 'Email Exposure' },
              { id: 'timeline', label: 'Ghost Timeline' },
              { id: 'history', label: `History (${scans.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'dg-accent-bg dg-accent-text'
                  : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-6">
          {activeTab === 'findings' && (
            <div className="space-y-4">
              {!activeScan ? (
                <p className="text-sm text-slate-400">
                  Run your first scan to populate prioritized privacy controls and remediation actions.
                </p>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                    <div>
                      <p className="text-sm text-slate-200">{activeScan.summary}</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">
                        {activeScan.result.methodologyNote}
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-white/10">
                    {activeScan.result.findings.map((finding) => (
                      <div key={finding.id} className="py-4 first:pt-1 last:pb-1 flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div className="space-y-1 max-w-3xl">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                            <span className={`font-semibold uppercase ${SEVERITY_STYLES[finding.severity]}`}>
                              {finding.severity}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{finding.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{finding.status}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-white">{finding.title}</h3>
                          <p className="text-xs leading-relaxed text-slate-400">{finding.detail}</p>
                        </div>
                        <div className="md:max-w-xs rounded-lg bg-[#05080b] border border-white/10 p-3 text-xs text-slate-300 shrink-0">
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#00ff88] mb-1">
                            <Shield className="h-3.5 w-3.5" />
                            Recommended fix
                          </span>
                          <p className="text-slate-400 leading-relaxed">{finding.remediation}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'profiles' && (
            <div>
              {!activeScan ? (
                <p className="text-sm text-slate-400">No profile discovery signals yet. Run a scan to inspect candidate platforms.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400 font-mono">
                        <th className="py-2.5 pr-4 font-medium">Platform</th>
                        <th className="py-2.5 pr-4 font-medium">Candidate Handle</th>
                        <th className="py-2.5 pr-4 font-medium">Category</th>
                        <th className="py-2.5 pr-4 font-medium">Assessment</th>
                        <th className="py-2.5 pr-4 font-medium text-right">Likelihood</th>
                        <th className="py-2.5 font-medium">Action Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {activeScan.result.profiles.map((p) => (
                        <tr key={p.platform} className="hover:bg-white/[0.02]">
                          <td className="py-3 pr-4 font-medium text-white">{p.platform}</td>
                          <td className="py-3 pr-4 font-mono text-cyan-300">{p.handle}</td>
                          <td className="py-3 pr-4 text-slate-400">{p.category}</td>
                          <td className="py-3 pr-4 font-mono">
                            <span
                              className={
                                p.status === 'signal_detected'
                                  ? 'text-amber-300'
                                  : p.status === 'manual_review'
                                  ? 'text-cyan-300'
                                  : 'text-slate-400'
                              }
                            >
                              {p.status.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums text-white">
                            {p.confidence}%
                          </td>
                          <td className="py-3 text-slate-400 max-w-sm">{p.riskNote}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'exposure' && (
            <div className="space-y-3">
              {!activeScan ? (
                <p className="text-sm text-slate-400">Run a scan to view email exposure and DNS posture checks.</p>
              ) : (
                <>
                  {activeScan.result.dnsStatus && (
                    <div className="rounded-lg border border-white/10 bg-[#05080b] p-4 mb-4">
                      <p className="font-display text-sm font-semibold text-white">Public DNS Inspection</p>
                      <p className="mt-1 text-xs text-slate-400">{activeScan.result.dnsStatus.note}</p>
                      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 font-mono text-xs">
                        <span className={activeScan.result.dnsStatus.hasSpf ? 'text-[#00ff88]' : 'text-amber-300'}>
                          SPF: {activeScan.result.dnsStatus.hasSpf ? 'Present' : 'Not observed'}
                        </span>
                        <span className={activeScan.result.dnsStatus.hasDmarc ? 'text-[#00ff88]' : 'text-rose-400'}>
                          DMARC: {activeScan.result.dnsStatus.hasDmarc ? 'Present' : 'Not observed'}
                        </span>
                        <span className="text-slate-300">
                          MX records: {activeScan.result.dnsStatus.mxRecords.length}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="divide-y divide-white/10">
                    {activeScan.result.exposures.map((exp, idx) => (
                      <div key={`${exp.vector}-${idx}`} className="py-3.5 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 font-mono text-xs">
                            <span className="font-semibold text-white">{exp.vector}</span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span
                              className={
                                exp.status === 'clear'
                                  ? 'text-[#00ff88]'
                                  : exp.status === 'attention'
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                              }
                            >
                              {exp.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-400">{exp.summary}</p>
                        </div>
                        <p className="text-xs text-slate-300 sm:max-w-xs shrink-0">{exp.recommendation}</p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'timeline' && (
            <div className="space-y-4">
              {!activeScan ? (
                <p className="text-sm text-slate-400">Your Ghost Timeline populates automatically as scans complete.</p>
              ) : (
                <ol className="divide-y divide-white/10">
                  {activeScan.result.timeline.map((evt) => (
                    <li key={evt.id} className="py-3.5 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                          <span className="tabular-nums">{new Date(evt.timestamp).toLocaleString()}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              evt.severity === 'high'
                                ? 'text-rose-400'
                                : evt.severity === 'warning'
                                ? 'text-amber-300'
                                : 'text-cyan-300'
                            }
                          >
                            {evt.severity}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-white">{evt.label}</p>
                        <p className="text-xs text-slate-400">{evt.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <input
                  type="text"
                  aria-label="Filter investigation history"
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  placeholder="Search target or type..."
                  className="flex-1 rounded-lg border border-white/15 bg-[#05080b] px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-[#00ff88] focus:outline-none"
                />
                <div className="flex items-center gap-1 overflow-x-auto">
                  {(['all', 'low', 'moderate', 'elevated', 'critical'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setLevelFilter(lvl)}
                      className={`rounded-md px-2.5 py-1.5 text-xs capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                        levelFilter === lvl
                          ? 'bg-white/15 text-white'
                          : 'text-slate-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">No matching scans found in your private history.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400 font-mono">
                        <th className="py-2.5 pr-4 font-medium">Target</th>
                        <th className="py-2.5 pr-4 font-medium">Type</th>
                        <th className="py-2.5 pr-4 font-medium text-right">Risk Score</th>
                        <th className="py-2.5 pr-4 font-medium">Level</th>
                        <th className="py-2.5 pr-4 font-medium">Completed</th>
                        <th className="py-2.5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredHistory.map((item) => (
                        <tr
                          key={item.id}
                          className={`hover:bg-white/[0.03] ${activeScan?.id === item.id ? 'bg-white/[0.04]' : ''}`}
                        >
                          <td className="py-3 pr-4 font-mono text-white">{item.targetValue}</td>
                          <td className="py-3 pr-4 capitalize text-slate-400">{item.targetType}</td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums font-semibold text-white">
                            {item.riskScore}
                          </td>
                          <td className={`py-3 pr-4 font-mono capitalize ${SEVERITY_STYLES[item.riskLevel]}`}>
                            {item.riskLevel}
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums text-slate-400">
                            {new Date(item.createdAt).toLocaleString()}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectScan(item);
                                setActiveTab('findings');
                              }}
                              className="mr-2 text-[#00ff88] hover:underline cursor-pointer"
                            >
                              Inspect
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete scan ${item.targetValue}`}
                              onClick={() => handleDelete(item.id)}
                              className="inline-flex items-center p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
