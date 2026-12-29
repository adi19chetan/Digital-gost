export type UserRole = 'OWNER' | 'ADMIN' | 'USER' | 'GUEST';
export type UserStatus = 'active' | 'suspended';

export type AdminPermission =
  | 'view_users'
  | 'manage_users'
  | 'view_scans'
  | 'view_audit_logs'
  | 'manage_announcements'
  | 'view_system_health';

export const ALL_ADMIN_PERMISSIONS: ReadonlyArray<{
  key: AdminPermission;
  label: string;
  description: string;
}> = [
  {
    key: 'view_users',
    label: 'View user accounts',
    description: 'Read user directory and account statuses.',
  },
  {
    key: 'manage_users',
    label: 'Suspend or reactivate users',
    description: 'Suspend or reactivate standard USER accounts only.',
  },
  {
    key: 'view_scans',
    label: 'View scan metadata',
    description: 'Inspect aggregated scan logs without modifying owner records.',
  },
  {
    key: 'view_audit_logs',
    label: 'View audit logs',
    description: 'Read platform security and administrative audit entries.',
  },
  {
    key: 'manage_announcements',
    label: 'Manage announcements',
    description: 'Publish or toggle platform-wide user announcements.',
  },
  {
    key: 'view_system_health',
    label: 'View system health',
    description: 'Monitor database status, uptime, and API availability.',
  },
];

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: Exclude<UserRole, 'GUEST'>;
  status: UserStatus;
  permissions: AdminPermission[];
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  mustResetPassword?: boolean;
}

export interface SessionInfo {
  user: PublicUser;
  csrfToken: string;
  expiresAt: string;
  reauthActive: boolean;
  reauthUntil: string | null;
}

export interface BrandingSettings {
  appName: string;
  tagline: string;
  accentTheme: 'emerald' | 'cyan' | 'purple';
  maintenanceBanner: string;
}

export interface SecurityPolicy {
  maxFailedLogins: number;
  lockoutMinutes: number;
  sessionTimeoutMinutes: number;
  requireMfaForAdmins: boolean;
  allowPublicRegistration: boolean;
  minPasswordLength: number;
}

export interface ScanConfig {
  maxScansPerHour: number;
  enableDnsChecks: boolean;
  defaultScanDepth: 'standard' | 'deep';
  retentionDays: number;
}

export interface SubscriptionSettings {
  freeMonthlyScans: number;
  proMonthlyScans: number;
  proPriceUsd: number;
  registrationsOpenToProTrial: boolean;
}

export interface ExternalApiConfig {
  dnsResolverMode: 'system' | 'offline_heuristic';
  breachProviderName: string;
  breachProviderEnabled: boolean;
  breachProviderConfigured: boolean;
}

export interface GlobalSettings {
  branding: BrandingSettings;
  security: SecurityPolicy;
  scanning: ScanConfig;
  subscription: SubscriptionSettings;
  externalApis: ExternalApiConfig;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical';
  active: boolean;
  createdBy: string;
  createdAt: string;
}

export type ScanTargetType = 'email' | 'username' | 'domain';

export interface ScanFinding {
  id: string;
  category: string;
  severity: 'low' | 'moderate' | 'elevated' | 'critical';
  title: string;
  detail: string;
  remediation: string;
  status: 'open' | 'mitigated' | 'informational';
}

export interface DiscoveredProfile {
  platform: string;
  handle: string;
  category: string;
  status: 'signal_detected' | 'manual_review' | 'low_probability';
  confidence: number;
  riskNote: string;
}

export interface ExposureCheck {
  vector: string;
  status: 'clear' | 'review' | 'attention';
  summary: string;
  recommendation: string;
}

export interface TimelineEvent {
  id: string;
  timestamp: string;
  label: string;
  detail: string;
  severity: 'info' | 'warning' | 'high';
}

export interface NetworkNode {
  id: string;
  label: string;
  group: 'target' | 'identity' | 'infrastructure' | 'exposure' | 'protection';
  risk: number;
  x: number;
  y: number;
  detail: string;
}

export interface NetworkEdge {
  from: string;
  to: string;
  label: string;
}

export interface TerminalLogLine {
  timestamp: string;
  tag: string;
  level: 'info' | 'ok' | 'warn' | 'alert';
  message: string;
}

export interface ScanResultPayload {
  findings: ScanFinding[];
  profiles: DiscoveredProfile[];
  exposures: ExposureCheck[];
  timeline: TimelineEvent[];
  networkNodes: NetworkNode[];
  networkEdges: NetworkEdge[];
  terminalLogs: TerminalLogLine[];
  scoreBreakdown: Array<{ label: string; score: number; max: number }>;
  methodologyNote: string;
  dnsStatus?: {
    checked: boolean;
    mxRecords: string[];
    hasSpf: boolean;
    hasDmarc: boolean;
    note: string;
  };
}

export interface ScanRecord {
  id: string;
  userId: string;
  userEmail?: string;
  targetType: ScanTargetType;
  targetValue: string;
  riskScore: number;
  riskLevel: 'low' | 'moderate' | 'elevated' | 'critical';
  summary: string;
  status: 'completed';
  durationMs: number;
  createdAt: string;
  result: ScanResultPayload;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  details: Record<string, unknown>;
  ipAddress: string;
  severity: 'info' | 'warning' | 'critical';
  createdAt: string;
}

export interface LoginHistoryEntry {
  id: string;
  userId: string | null;
  email: string;
  role: string;
  outcome: 'success' | 'failed' | 'locked' | 'mfa_failed' | 'rate_limited';
  ipAddress: string;
  userAgent: string;
  reason: string;
  createdAt: string;
}

export interface BootstrapResponse {
  ownerSetupRequired: boolean;
  branding: BrandingSettings;
  allowPublicRegistration: boolean;
  minPasswordLength: number;
  announcements: Announcement[];
  stats: {
    protectedAccounts: number;
    completedScans: number;
    activePolicies: number;
  };
  authenticated: boolean;
  session: SessionInfo | null;
}

export interface AdminOverviewResponse {
  totals: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    totalAdmins: number;
    totalScans: number;
    securityEvents24h: number;
    failedLogins24h: number;
  };
  systemHealth: {
    status: 'operational' | 'degraded';
    uptimeSeconds: number;
    databaseEngine: string;
    databaseReachable: boolean;
    memoryRssMb: number;
    nodeVersion: string;
    ownerConfiguredViaEnv: boolean;
    csrfProtection: boolean;
    cookieFlags: string;
  };
  apiStatus: Array<{
    service: string;
    status: 'operational' | 'standby' | 'offline';
    detail: string;
  }>;
  recentAuditLogs: AuditLogEntry[];
  recentSecurityEvents: LoginHistoryEntry[];
  scanVolumeByDay: Array<{ date: string; scans: number; avgRisk: number }>;
  roleDistribution: Array<{ role: string; count: number }>;
}
