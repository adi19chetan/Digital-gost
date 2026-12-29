import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  AdminPermission,
  Announcement,
  AuditLogEntry,
  GlobalSettings,
  LoginHistoryEntry,
  PublicUser,
  ScanRecord,
  ScanResultPayload,
  ScanTargetType,
  UserStatus,
} from '../src/lib/types.ts';
import { hashPassword } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'digital-ghost.db');

export const DEFAULT_SETTINGS: GlobalSettings = {
  branding: {
    appName: 'DIGITAL GHOST',
    tagline: 'Digital footprint intelligence and privacy defence',
    accentTheme: 'emerald',
    maintenanceBanner: '',
  },
  security: {
    maxFailedLogins: 5,
    lockoutMinutes: 15,
    sessionTimeoutMinutes: 120,
    requireMfaForAdmins: false,
    allowPublicRegistration: true,
    minPasswordLength: 10,
  },
  scanning: {
    maxScansPerHour: 30,
    enableDnsChecks: true,
    defaultScanDepth: 'standard',
    retentionDays: 90,
  },
  subscription: {
    freeMonthlyScans: 15,
    proMonthlyScans: 250,
    proPriceUsd: 29,
    registrationsOpenToProTrial: true,
  },
  externalApis: {
    dnsResolverMode: 'system',
    breachProviderName: 'None connected',
    breachProviderEnabled: false,
    breachProviderConfigured: false,
  },
};

export interface DbUserRow {
  id: string;
  email: string;
  display_name: string;
  role: 'OWNER' | 'ADMIN' | 'USER';
  status: UserStatus;
  password_hash: string;
  permissions_json: string;
  mfa_enabled: number;
  mfa_secret: string | null;
  failed_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  must_reset_password: number;
  created_at: string;
  updated_at: string;
}

export interface DbSessionRow {
  id_hash: string;
  user_id: string;
  csrf_token: string;
  ip_address: string;
  user_agent: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  reauth_until: string | null;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('OWNER', 'ADMIN', 'USER')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      password_hash TEXT NOT NULL,
      permissions_json TEXT NOT NULL DEFAULT '[]',
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      mfa_secret TEXT,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      last_login_at TEXT,
      must_reset_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      csrf_token TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      reauth_until TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK(target_type IN ('email', 'username', 'domain')),
      target_value TEXT NOT NULL,
      risk_score INTEGER NOT NULL,
      risk_level TEXT NOT NULL CHECK(risk_level IN ('low', 'moderate', 'elevated', 'critical')),
      summary TEXT NOT NULL,
      result_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      duration_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'critical')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('success', 'failed', 'locked', 'mfa_failed', 'rate_limited')),
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'critical')),
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_scans_user_created ON scans(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_login_created ON login_history(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);

  dbInstance = db;
  seedDefaultSettings(db);
  return db;
}

function seedDefaultSettings(db: DatabaseSync): void {
  const now = new Date().toISOString();
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value_json, updated_at, updated_by) VALUES (?, ?, ?, ?)'
  );
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    stmt.run(key, JSON.stringify(val), now, 'system');
  }
}

export function mapPublicUser(row: DbUserRow): PublicUser {
  let permissions: AdminPermission[] = [];
  try {
    const parsed = JSON.parse(row.permissions_json);
    if (Array.isArray(parsed)) {
      permissions = parsed.filter((p): p is AdminPermission => typeof p === 'string');
    }
  } catch {
    permissions = [];
  }
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    permissions: row.role === 'OWNER' ? [] : permissions,
    mfaEnabled: Boolean(row.mfa_enabled),
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    mustResetPassword: Boolean(row.must_reset_password),
  };
}

export function hasOwnerAccount(): boolean {
  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'OWNER'").get() as { count: number };
  return row.count > 0;
}

export async function bootstrapOwnerFromEnv(): Promise<{ configuredViaEnv: boolean; ownerExists: boolean }> {
  const db = getDb();
  const envEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.OWNER_PASSWORD ?? '';

  if (envEmail && envPassword.length >= 10) {
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(envPassword);
    const existingOwner = db
      .prepare("SELECT * FROM users WHERE role = 'OWNER' LIMIT 1")
      .get() as unknown as DbUserRow | undefined;

    if (existingOwner) {
      db.prepare(
        'UPDATE users SET email = ?, password_hash = ?, status = ?, updated_at = ? WHERE id = ?'
      ).run(envEmail, passwordHash, 'active', now, existingOwner.id);
    } else {
      const existingByEmail = db
        .prepare('SELECT * FROM users WHERE email = ? LIMIT 1')
        .get(envEmail) as unknown as DbUserRow | undefined;
      if (existingByEmail) {
        db.prepare(
          "UPDATE users SET role = 'OWNER', status = 'active', password_hash = ?, permissions_json = '[]', updated_at = ? WHERE id = ?"
        ).run(passwordHash, now, existingByEmail.id);
      } else {
        const id = crypto.randomUUID();
        db.prepare(
          `INSERT INTO users (id, email, display_name, role, status, password_hash, permissions_json, mfa_enabled, failed_attempts, created_at, updated_at)
           VALUES (?, ?, ?, 'OWNER', 'active', ?, '[]', 0, 0, ?, ?)`
        ).run(id, envEmail, 'Platform Owner', passwordHash, now, now);
      }
    }

    writeAuditLog({
      actorUserId: null,
      actorEmail: 'system',
      actorRole: 'SYSTEM',
      action: 'OWNER_ENV_BOOTSTRAP',
      resourceType: 'user',
      resourceId: envEmail,
      details: { source: 'environment_variables' },
      ipAddress: '127.0.0.1',
      severity: 'info',
    });

    return { configuredViaEnv: true, ownerExists: true };
  }

  return { configuredViaEnv: false, ownerExists: hasOwnerAccount() };
}

export function getSettings(): GlobalSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value_json FROM settings').all() as Array<{
    key: string;
    value_json: string;
  }>;
  const merged: GlobalSettings = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value_json);
      if (row.key === 'branding' && parsed && typeof parsed === 'object') {
        merged.branding = { ...merged.branding, ...parsed };
      } else if (row.key === 'security' && parsed && typeof parsed === 'object') {
        merged.security = { ...merged.security, ...parsed };
      } else if (row.key === 'scanning' && parsed && typeof parsed === 'object') {
        merged.scanning = { ...merged.scanning, ...parsed };
      } else if (row.key === 'subscription' && parsed && typeof parsed === 'object') {
        merged.subscription = { ...merged.subscription, ...parsed };
      } else if (row.key === 'externalApis' && parsed && typeof parsed === 'object') {
        merged.externalApis = { ...merged.externalApis, ...parsed };
      }
    } catch {
      // Ignore malformed settings row and keep safe defaults
    }
  }
  return merged;
}

export function updateSettingSection<K extends keyof GlobalSettings>(
  key: K,
  value: GlobalSettings[K],
  updatedBy: string
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).run(key, JSON.stringify(value), now, updatedBy);
}

export function writeAuditLog(entry: {
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  details: Record<string, unknown>;
  ipAddress: string;
  severity: 'info' | 'warning' | 'critical';
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_email, actor_role, action, resource_type, resource_id, details_json, ip_address, severity, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    entry.actorUserId,
    entry.actorEmail,
    entry.actorRole,
    entry.action,
    entry.resourceType,
    entry.resourceId,
    JSON.stringify(entry.details ?? {}),
    entry.ipAddress,
    entry.severity,
    new Date().toISOString()
  );
}

export function writeLoginHistory(entry: {
  userId: string | null;
  email: string;
  role: string;
  outcome: 'success' | 'failed' | 'locked' | 'mfa_failed' | 'rate_limited';
  ipAddress: string;
  userAgent: string;
  reason: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO login_history (id, user_id, email, role, outcome, ip_address, user_agent, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    entry.userId,
    entry.email,
    entry.role,
    entry.outcome,
    entry.ipAddress,
    entry.userAgent.slice(0, 240),
    entry.reason.slice(0, 240),
    new Date().toISOString()
  );
}

export function mapAuditLog(row: Record<string, unknown>): AuditLogEntry {
  let details: Record<string, unknown> = {};
  try {
    details = JSON.parse(String(row.details_json ?? '{}'));
  } catch {
    details = {};
  }
  return {
    id: String(row.id),
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorEmail: String(row.actor_email),
    actorRole: String(row.actor_role),
    action: String(row.action),
    resourceType: String(row.resource_type),
    resourceId: row.resource_id ? String(row.resource_id) : null,
    details,
    ipAddress: String(row.ip_address),
    severity: (row.severity as AuditLogEntry['severity']) ?? 'info',
    createdAt: String(row.created_at),
  };
}

export function mapLoginHistory(row: Record<string, unknown>): LoginHistoryEntry {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    email: String(row.email),
    role: String(row.role),
    outcome: (row.outcome as LoginHistoryEntry['outcome']) ?? 'failed',
    ipAddress: String(row.ip_address),
    userAgent: String(row.user_agent),
    reason: String(row.reason),
    createdAt: String(row.created_at),
  };
}

export function mapAnnouncement(row: Record<string, unknown>): Announcement {
  return {
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    severity: (row.severity as Announcement['severity']) ?? 'info',
    active: Boolean(row.active),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
  };
}

export function mapScanRecord(row: Record<string, unknown>): ScanRecord {
  let result: ScanResultPayload;
  try {
    result = JSON.parse(String(row.result_json));
  } catch {
    result = {
      findings: [],
      profiles: [],
      exposures: [],
      timeline: [],
      networkNodes: [],
      networkEdges: [],
      terminalLogs: [],
      scoreBreakdown: [],
      methodologyNote: 'Scan payload unavailable.',
    };
  }
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userEmail: row.user_email ? String(row.user_email) : undefined,
    targetType: row.target_type as ScanTargetType,
    targetValue: String(row.target_value),
    riskScore: Number(row.risk_score),
    riskLevel: row.risk_level as ScanRecord['riskLevel'],
    summary: String(row.summary),
    status: 'completed',
    durationMs: Number(row.duration_ms),
    createdAt: String(row.created_at),
    result,
  };
}
