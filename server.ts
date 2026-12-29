import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  bootstrapOwnerFromEnv,
  getDb,
  getSettings,
  hasOwnerAccount,
  mapAnnouncement,
  mapAuditLog,
  mapLoginHistory,
  mapPublicUser,
  mapScanRecord,
  updateSettingSection,
  writeAuditLog,
  writeLoginHistory,
  type DbSessionRow,
  type DbUserRow,
} from './server/db.ts';
import {
  SlidingWindowRateLimiter,
  buildOtpAuthUri,
  canModifyUser,
  generateBase32Secret,
  generateOpaqueToken,
  hasPermission,
  hashPassword,
  hashToken,
  isOwner,
  isValidOriginForCsrf,
  safeEqual,
  sanitizePlainText,
  verifyPassword,
  verifyTotp,
} from './server/security.ts';
import { normalizeTarget, runDigitalFootprintScan } from './server/scanner.ts';
import type { AdminPermission, PublicUser } from './src/lib/types.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE_NAME = 'dg_session';
const PROCESS_STARTED_AT = Date.now();

const loginRateLimiter = new SlidingWindowRateLimiter(12, 15 * 60 * 1000);
const registerRateLimiter = new SlidingWindowRateLimiter(8, 15 * 60 * 1000);
const setupRateLimiter = new SlidingWindowRateLimiter(5, 15 * 60 * 1000);
const scanRateLimiter = new SlidingWindowRateLimiter(30, 60 * 60 * 1000);

interface AuthContext {
  session: DbSessionRow;
  user: DbUserRow;
  publicUser: PublicUser;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const VALID_PERMISSIONS: AdminPermission[] = [
  'view_users',
  'manage_users',
  'view_scans',
  'view_audit_logs',
  'manage_announcements',
  'view_system_health',
];

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress ?? 'unknown').slice(0, 64);
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string, maxAgeSeconds: number): void {
  const secure = isHttpsRequest(req);
  if (secure) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`
    );
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  if (secure) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
    );
  }
}

function readAuthFromRequest(req: Request): AuthContext | null {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawToken || typeof rawToken !== 'string') return null;

  const db = getDb();
  const idHash = hashToken(rawToken);
  const session = db
    .prepare('SELECT * FROM sessions WHERE id_hash = ? LIMIT 1')
    .get(idHash) as unknown as DbSessionRow | undefined;

  if (!session) return null;

  const nowMs = Date.now();
  if (new Date(session.expires_at).getTime() <= nowMs) {
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
    return null;
  }

  const user = db
    .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
    .get(session.user_id) as unknown as DbUserRow | undefined;

  if (!user || user.status !== 'active') {
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
    return null;
  }

  // Opportunistic last_seen_at update
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').run(
    new Date(nowMs).toISOString(),
    idHash
  );

  return {
    session,
    user,
    publicUser: mapPublicUser(user),
  };
}

function createSession(req: Request, res: Response, user: DbUserRow): { csrfToken: string; expiresAt: string } {
  const db = getDb();
  const settings = getSettings();
  const rawToken = generateOpaqueToken(32);
  const idHash = hashToken(rawToken);
  const csrfToken = generateOpaqueToken(24);
  const now = new Date();
  const timeoutMinutes = Math.max(15, Math.min(1440, settings.security.sessionTimeoutMinutes || 120));
  const expiresAt = new Date(now.getTime() + timeoutMinutes * 60_000).toISOString();

  // Remove expired sessions periodically
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());

  db.prepare(
    `INSERT INTO sessions (id_hash, user_id, csrf_token, ip_address, user_agent, created_at, expires_at, last_seen_at, reauth_until)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(
    idHash,
    user.id,
    csrfToken,
    getClientIp(req),
    String(req.headers['user-agent'] ?? 'unknown').slice(0, 240),
    now.toISOString(),
    expiresAt,
    now.toISOString()
  );

  setSessionCookie(req, res, rawToken, timeoutMinutes * 60);
  return { csrfToken, expiresAt };
}

function buildSessionPayload(auth: AuthContext) {
  const reauthActive = Boolean(
    auth.session.reauth_until && new Date(auth.session.reauth_until).getTime() > Date.now()
  );
  return {
    user: auth.publicUser,
    csrfToken: auth.session.csrf_token,
    expiresAt: auth.session.expires_at,
    reauthActive,
    reauthUntil: reauthActive ? auth.session.reauth_until : null,
  };
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const auth = readAuthFromRequest(req);
  if (!auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  req.auth = auth;
  next();
}

function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  const origin = req.headers.origin ? String(req.headers.origin) : undefined;
  if (!isValidOriginForCsrf(origin, host)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const headerToken = String(req.headers['x-csrf-token'] ?? '');
  if (!headerToken || !safeEqual(headerToken, req.auth.session.csrf_token)) {
    res.status(403).json({ error: 'Invalid or missing CSRF token.' });
    return;
  }
  next();
}

function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth || !isOwner(req.auth.publicUser)) {
    if (req.auth) {
      writeAuditLog({
        actorUserId: req.auth.user.id,
        actorEmail: req.auth.user.email,
        actorRole: req.auth.user.role,
        action: 'UNAUTHORIZED_OWNER_ACCESS_ATTEMPT',
        resourceType: 'endpoint',
        resourceId: req.path,
        details: { method: req.method },
        ipAddress: getClientIp(req),
        severity: 'critical',
      });
    }
    res.status(403).json({ error: 'Owner authorization required.' });
    return;
  }
  next();
}

function requirePermission(permission: AdminPermission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || !hasPermission(req.auth.publicUser, permission)) {
      res.status(403).json({ error: `Permission required: ${permission}.` });
      return;
    }
    next();
  };
}

function requireReauth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const until = req.auth.session.reauth_until;
  if (!until || new Date(until).getTime() <= Date.now()) {
    res.status(428).json({
      error: 'Recent owner re-authentication required for this sensitive operation.',
      code: 'REAUTH_REQUIRED',
    });
    return;
  }
  next();
}

function validatePasswordPolicy(password: string, minLength: number): string | null {
  if (typeof password !== 'string' || password.length < minLength) {
    return `Password must be at least ${minLength} characters long.`;
  }
  if (password.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  if (!hasUpper || !hasLower || !hasDigit) {
    return 'Password must include uppercase letters, lowercase letters, and at least one number.';
  }
  return null;
}

const EmailSchema = z.string().trim().toLowerCase().email().max(160);

async function startServer() {
  getDb();
  const envStatus = await bootstrapOwnerFromEnv();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  // Practical security headers (never set X-Frame-Options so iframe preview works cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  // --- Public bootstrap endpoint ---
  app.get('/api/public/bootstrap', (req, res) => {
    const db = getDb();
    const settings = getSettings();
    const auth = readAuthFromRequest(req);
    const announcements = db
      .prepare('SELECT * FROM announcements WHERE active = 1 ORDER BY created_at DESC LIMIT 5')
      .all()
      .map((r) => mapAnnouncement(r as Record<string, unknown>));

    const userCount = (db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number }).count;
    const scanCount = (db.prepare('SELECT COUNT(*) as count FROM scans').get() as { count: number }).count;

    const activePolicies = [
      settings.security.maxFailedLogins > 0,
      settings.security.lockoutMinutes > 0,
      settings.security.sessionTimeoutMinutes > 0,
      settings.security.minPasswordLength >= 8,
    ].filter(Boolean).length;

    res.json({
      ownerSetupRequired: !hasOwnerAccount(),
      branding: settings.branding,
      allowPublicRegistration: settings.security.allowPublicRegistration,
      minPasswordLength: settings.security.minPasswordLength,
      announcements,
      stats: {
        protectedAccounts: userCount,
        completedScans: scanCount,
        activePolicies,
      },
      authenticated: Boolean(auth),
      session: auth ? buildSessionPayload(auth) : null,
    });
  });

  // --- One-time Owner Setup (strictly locked once an OWNER exists or env var configured) ---
  app.post('/api/auth/setup-owner', async (req, res) => {
    const ip = getClientIp(req);
    const rl = setupRateLimiter.check(`setup:${ip}`);
    if (!rl.allowed) {
      res.status(429).json({ error: `Too many setup attempts. Retry in ${rl.retryAfterSeconds}s.` });
      return;
    }

    if (hasOwnerAccount() || envStatus.configuredViaEnv) {
      res.status(403).json({ error: 'Owner account is already initialized.' });
      return;
    }

    const parsed = z
      .object({
        email: EmailSchema,
        displayName: z.string().trim().min(2).max(80),
        password: z.string().min(10).max(128),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid email, display name, and strong password (10+ characters).' });
      return;
    }

    const policyError = validatePasswordPolicy(parsed.data.password, Math.max(10, getSettings().security.minPasswordLength));
    if (policyError) {
      res.status(400).json({ error: policyError });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(parsed.data.password);
    const id = crypto.randomUUID();

    try {
      db.exec('BEGIN IMMEDIATE');
      const existingOwner = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'OWNER'").get() as { count: number };
      if (existingOwner.count > 0) {
        db.exec('ROLLBACK');
        res.status(403).json({ error: 'Owner account already initialized.' });
        return;
      }

      db.prepare(
        `INSERT INTO users (id, email, display_name, role, status, password_hash, permissions_json, mfa_enabled, failed_attempts, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, 'OWNER', 'active', ?, '[]', 0, 0, ?, ?, ?)`
      ).run(id, parsed.data.email, sanitizePlainText(parsed.data.displayName, 80), passwordHash, now, now, now);
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      const message = err instanceof Error && err.message.includes('UNIQUE')
        ? 'An account with this email already exists.'
        : 'Unable to initialize owner account.';
      res.status(409).json({ error: message });
      return;
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(id) as unknown as DbUserRow;
    const session = createSession(req, res, user);
    const reauthUntil = new Date(Date.now() + 10 * 60_000).toISOString();
    db.prepare('UPDATE sessions SET reauth_until = ? WHERE user_id = ?').run(reauthUntil, user.id);

    writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'OWNER_ACCOUNT_CLAIMED',
      resourceType: 'user',
      resourceId: user.id,
      details: { method: 'one_time_first_run_setup' },
      ipAddress: ip,
      severity: 'critical',
    });

    writeLoginHistory({
      userId: user.id,
      email: user.email,
      role: user.role,
      outcome: 'success',
      ipAddress: ip,
      userAgent: String(req.headers['user-agent'] ?? 'unknown'),
      reason: 'Initial owner setup completed',
    });

    res.status(201).json({
      user: mapPublicUser(user),
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
      reauthActive: true,
      reauthUntil,
    });
  });

  // --- Public Registration (ALWAYS creates role='USER', ignores any role/permissions fields) ---
  app.post('/api/auth/register', async (req, res) => {
    const ip = getClientIp(req);
    const settings = getSettings();

    if (!settings.security.allowPublicRegistration) {
      res.status(403).json({ error: 'Public registration is currently disabled by the owner.' });
      return;
    }

    const rl = registerRateLimiter.check(`register:${ip}`);
    if (!rl.allowed) {
      res.status(429).json({ error: `Too many registration attempts. Retry in ${rl.retryAfterSeconds}s.` });
      return;
    }

    const parsed = z
      .object({
        email: EmailSchema,
        displayName: z.string().trim().min(2).max(80),
        password: z.string().min(1).max(128),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid email, display name (2+ chars), and password.' });
      return;
    }

    const policyError = validatePasswordPolicy(parsed.data.password, settings.security.minPasswordLength);
    if (policyError) {
      res.status(400).json({ error: policyError });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(parsed.data.email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(parsed.data.password);

    db.prepare(
      `INSERT INTO users (id, email, display_name, role, status, password_hash, permissions_json, mfa_enabled, failed_attempts, last_login_at, created_at, updated_at)
       VALUES (?, ?, ?, 'USER', 'active', ?, '[]', 0, 0, ?, ?, ?)`
    ).run(id, parsed.data.email, sanitizePlainText(parsed.data.displayName, 80), passwordHash, now, now, now);

    const user = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(id) as unknown as DbUserRow;
    const session = createSession(req, res, user);

    writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'USER',
      action: 'USER_REGISTERED',
      resourceType: 'user',
      resourceId: user.id,
      details: { publicSignup: true },
      ipAddress: ip,
      severity: 'info',
    });

    writeLoginHistory({
      userId: user.id,
      email: user.email,
      role: 'USER',
      outcome: 'success',
      ipAddress: ip,
      userAgent: String(req.headers['user-agent'] ?? 'unknown'),
      reason: 'New user registration',
    });

    res.status(201).json({
      user: mapPublicUser(user),
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
      reauthActive: false,
      reauthUntil: null,
    });
  });

  // --- Login (rate limiting, account lockout, scrypt verification, optional/required TOTP MFA) ---
  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const ua = String(req.headers['user-agent'] ?? 'unknown');
    const settings = getSettings();

    const parsed = z
      .object({
        email: EmailSchema,
        password: z.string().min(1).max(128),
        totpCode: z.string().max(12).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email address and password.' });
      return;
    }

    const { email, password, totpCode } = parsed.data;
    const rlIp = loginRateLimiter.check(`login-ip:${ip}`);
    const rlEmail = loginRateLimiter.check(`login-email:${email}`);
    if (!rlIp.allowed || !rlEmail.allowed) {
      const wait = Math.max(rlIp.retryAfterSeconds, rlEmail.retryAfterSeconds);
      writeLoginHistory({
        userId: null,
        email,
        role: 'UNKNOWN',
        outcome: 'rate_limited',
        ipAddress: ip,
        userAgent: ua,
        reason: 'Exceeded login rate limit',
      });
      res.status(429).json({ error: `Too many login attempts. Retry in ${wait} seconds.` });
      return;
    }

    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE email = ? LIMIT 1').get(email) as unknown as DbUserRow | undefined;

    if (!user) {
      // Mitigate simple timing differences with dummy scrypt verification
      await verifyPassword(password, 'scrypt$16384$8$1$00000000000000000000000000000000$' + '0'.repeat(128));
      writeLoginHistory({
        userId: null,
        email,
        role: 'UNKNOWN',
        outcome: 'failed',
        ipAddress: ip,
        userAgent: ua,
        reason: 'Invalid credentials',
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const secs = Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 1000);
      writeLoginHistory({
        userId: user.id,
        email: user.email,
        role: user.role,
        outcome: 'locked',
        ipAddress: ip,
        userAgent: ua,
        reason: 'Attempted login while account locked',
      });
      res.status(423).json({
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(secs / 60)} minute(s).`,
      });
      return;
    }

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      const nextAttempts = user.failed_attempts + 1;
      const maxAttempts = Math.max(3, settings.security.maxFailedLogins || 5);
      const lockoutMinutes = Math.max(1, settings.security.lockoutMinutes || 15);
      const shouldLock = nextAttempts >= maxAttempts;
      const lockedUntil = shouldLock ? new Date(Date.now() + lockoutMinutes * 60_000).toISOString() : null;

      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?').run(
        shouldLock ? 0 : nextAttempts,
        lockedUntil,
        new Date().toISOString(),
        user.id
      );

      writeLoginHistory({
        userId: user.id,
        email: user.email,
        role: user.role,
        outcome: shouldLock ? 'locked' : 'failed',
        ipAddress: ip,
        userAgent: ua,
        reason: shouldLock ? `Locked after ${maxAttempts} failed attempts` : 'Incorrect password',
      });

      if (shouldLock) {
        writeAuditLog({
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'ACCOUNT_LOCKED',
          resourceType: 'user',
          resourceId: user.id,
          details: { lockoutMinutes, failedAttempts: nextAttempts },
          ipAddress: ip,
          severity: 'warning',
        });
      }

      res.status(shouldLock ? 423 : 401).json({
        error: shouldLock
          ? `Account locked for ${lockoutMinutes} minutes after repeated failed attempts.`
          : 'Invalid email or password.',
      });
      return;
    }

    if (user.status === 'suspended') {
      writeLoginHistory({
        userId: user.id,
        email: user.email,
        role: user.role,
        outcome: 'failed',
        ipAddress: ip,
        userAgent: ua,
        reason: 'Account suspended',
      });
      res.status(403).json({ error: 'This account is suspended. Contact the platform owner.' });
      return;
    }

    // Check TOTP MFA when enabled
    if (user.mfa_enabled && user.mfa_secret) {
      if (!totpCode) {
        res.status(200).json({ mfaRequired: true, message: 'Enter your 6-digit authenticator code to finish signing in.' });
        return;
      }
      const mfaOk = verifyTotp(user.mfa_secret, totpCode, 1);
      if (!mfaOk) {
        writeLoginHistory({
          userId: user.id,
          email: user.email,
          role: user.role,
          outcome: 'mfa_failed',
          ipAddress: ip,
          userAgent: ua,
          reason: 'Invalid authenticator code',
        });
        res.status(401).json({ error: 'Invalid 6-digit authenticator code.', mfaRequired: true });
        return;
      }
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?').run(
      now,
      now,
      user.id
    );
    loginRateLimiter.reset(`login-email:${email}`);

    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(user.id) as unknown as DbUserRow;
    const session = createSession(req, res, updatedUser);

    writeLoginHistory({
      userId: user.id,
      email: user.email,
      role: user.role,
      outcome: 'success',
      ipAddress: ip,
      userAgent: ua,
      reason: user.mfa_enabled ? 'Password + MFA verified' : 'Password verified',
    });

    if (user.role === 'OWNER' || user.role === 'ADMIN') {
      writeAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'PRIVILEGED_LOGIN',
        resourceType: 'session',
        resourceId: user.id,
        details: { mfaVerified: Boolean(user.mfa_enabled) },
        ipAddress: ip,
        severity: 'info',
      });
    }

    res.json({
      user: mapPublicUser(updatedUser),
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
      reauthActive: false,
      reauthUntil: null,
    });
  });

  // --- Redeem one-time owner-issued password reset token ---
  app.post('/api/auth/reset-password', async (req, res) => {
    const parsed = z
      .object({
        token: z.string().trim().min(16).max(200),
        newPassword: z.string().min(1).max(128),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid reset token and new password.' });
      return;
    }

    const settings = getSettings();
    const policyErr = validatePasswordPolicy(parsed.data.newPassword, settings.security.minPasswordLength);
    if (policyErr) {
      res.status(400).json({ error: policyErr });
      return;
    }

    const db = getDb();
    const tokenHash = hashToken(parsed.data.token);
    const resetRow = db
      .prepare('SELECT * FROM password_resets WHERE token_hash = ? LIMIT 1')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!resetRow || resetRow.used_at || new Date(resetRow.expires_at).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const now = new Date().toISOString();

    db.prepare('UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL, must_reset_password = 0, updated_at = ? WHERE id = ?').run(
      newHash,
      now,
      resetRow.user_id
    );
    db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(now, resetRow.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(resetRow.user_id);

    writeAuditLog({
      actorUserId: resetRow.user_id,
      actorEmail: 'password-reset-token',
      actorRole: 'USER',
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'user',
      resourceId: resetRow.user_id,
      details: {},
      ipAddress: getClientIp(req),
      severity: 'warning',
    });

    res.json({ ok: true, message: 'Password updated. All previous sessions have been revoked.' });
  });

  // --- Logout ---
  app.post('/api/auth/logout', requireAuth, requireCsrf, (req, res) => {
    const db = getDb();
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(req.auth!.session.id_hash);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- Session check ---
  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json(buildSessionPayload(req.auth!));
  });

  // --- Sensitive operation re-authentication ---
  app.post('/api/auth/reauth', requireAuth, requireCsrf, async (req, res) => {
    const parsed = z
      .object({
        password: z.string().min(1).max(128),
        totpCode: z.string().max(12).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your current password to confirm.' });
      return;
    }

    const user = req.auth!.user;
    const validPassword = await verifyPassword(parsed.data.password, user.password_hash);
    if (!validPassword) {
      writeAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'REAUTH_FAILED',
        resourceType: 'session',
        resourceId: user.id,
        details: {},
        ipAddress: getClientIp(req),
        severity: 'warning',
      });
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    if (user.mfa_enabled && user.mfa_secret) {
      if (!parsed.data.totpCode || !verifyTotp(user.mfa_secret, parsed.data.totpCode, 1)) {
        res.status(401).json({ error: 'Valid 6-digit authenticator code required.' });
        return;
      }
    }

    const reauthUntil = new Date(Date.now() + 10 * 60_000).toISOString();
    getDb()
      .prepare('UPDATE sessions SET reauth_until = ? WHERE id_hash = ?')
      .run(reauthUntil, req.auth!.session.id_hash);

    writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'REAUTH_VERIFIED',
      resourceType: 'session',
      resourceId: user.id,
      details: { expiresAt: reauthUntil },
      ipAddress: getClientIp(req),
      severity: 'info',
    });

    res.json({ reauthActive: true, reauthUntil });
  });

  // --- Self-account profile & security ---
  app.patch('/api/account/profile', requireAuth, requireCsrf, (req, res) => {
    const parsed = z.object({ displayName: z.string().trim().min(2).max(80) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
      return;
    }
    const db = getDb();
    const cleaned = sanitizePlainText(parsed.data.displayName, 80);
    db.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?').run(
      cleaned,
      new Date().toISOString(),
      req.auth!.user.id
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(req.auth!.user.id) as unknown as DbUserRow;
    res.json({ user: mapPublicUser(updated) });
  });

  app.post('/api/account/change-password', requireAuth, requireCsrf, async (req, res) => {
    const parsed = z
      .object({
        currentPassword: z.string().min(1).max(128),
        newPassword: z.string().min(1).max(128),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide current and new passwords.' });
      return;
    }

    const user = req.auth!.user;
    const ok = await verifyPassword(parsed.data.currentPassword, user.password_hash);
    if (!ok) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const policyErr = validatePasswordPolicy(parsed.data.newPassword, getSettings().security.minPasswordLength);
    if (policyErr) {
      res.status(400).json({ error: policyErr });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const db = getDb();
    db.prepare('UPDATE users SET password_hash = ?, must_reset_password = 0, updated_at = ? WHERE id = ?').run(
      newHash,
      new Date().toISOString(),
      user.id
    );
    // Revoke other sessions while keeping current session valid
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?').run(user.id, req.auth!.session.id_hash);

    writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      resourceType: 'user',
      resourceId: user.id,
      details: {},
      ipAddress: getClientIp(req),
      severity: 'info',
    });

    res.json({ ok: true });
  });

  app.get('/api/account/login-history', requireAuth, (req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM login_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(req.auth!.user.id)
      .map((r) => mapLoginHistory(r as Record<string, unknown>));
    res.json({ history: rows });
  });

  // --- TOTP MFA setup & management ---
  app.post('/api/account/mfa/setup', requireAuth, requireCsrf, async (req, res) => {
    const user = req.auth!.user;
    if (user.mfa_enabled) {
      res.status(400).json({ error: 'MFA is already enabled on this account.' });
      return;
    }
    const secret = generateBase32Secret(20);
    const appName = getSettings().branding.appName || 'DIGITAL GHOST';
    const otpauthUri = buildOtpAuthUri(appName, user.email, secret);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      margin: 1,
      width: 200,
      color: { dark: '#00ff88', light: '#050709' },
    });

    getDb()
      .prepare('UPDATE users SET mfa_secret = ?, updated_at = ? WHERE id = ?')
      .run(secret, new Date().toISOString(), user.id);

    res.json({ secret, otpauthUri, qrDataUrl });
  });

  app.post('/api/account/mfa/enable', requireAuth, requireCsrf, (req, res) => {
    const parsed = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter the 6-digit code from your authenticator app.' });
      return;
    }
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(req.auth!.user.id) as unknown as DbUserRow;
    if (!user.mfa_secret) {
      res.status(400).json({ error: 'Start MFA setup first.' });
      return;
    }
    if (!verifyTotp(user.mfa_secret, parsed.data.code, 1)) {
      res.status(400).json({ error: 'That 6-digit code did not match. Check your clock and try again.' });
      return;
    }
    db.prepare('UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      user.id
    );
    writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'MFA_ENABLED',
      resourceType: 'user',
      resourceId: user.id,
      details: {},
      ipAddress: getClientIp(req),
      severity: 'info',
    });
    const updated = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(user.id) as unknown as DbUserRow;
    res.json({ user: mapPublicUser(updated) });
  });

  app.post('/api/account/mfa/disable', requireAuth, requireCsrf, async (req, res) => {
    const parsed = z.object({ password: z.string().min(1).max(128) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Confirm your password to disable MFA.' });
      return;
    }
    const db = getDb();
    const user = req.auth!.user;
    if (!(await verifyPassword(parsed.data.password, user.password_hash))) {
      res.status(401).json({ error: 'Password is incorrect.' });
      return;
    }
    db.prepare('UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      user.id
    );
    writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'MFA_DISABLED',
      resourceType: 'user',
      resourceId: user.id,
      details: {},
      ipAddress: getClientIp(req),
      severity: 'warning',
    });
    const updated = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(user.id) as unknown as DbUserRow;
    res.json({ user: mapPublicUser(updated) });
  });

  // --- Digital Footprint Scans (strictly user-scoped!) ---
  app.get('/api/scans', requireAuth, (req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM scans WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(req.auth!.user.id);
    res.json({ scans: rows.map((r) => mapScanRecord(r as Record<string, unknown>)) });
  });

  app.get('/api/scans/:id', requireAuth, (req, res) => {
    const db = getDb();
    const row = db.prepare('SELECT * FROM scans WHERE id = ? LIMIT 1').get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Scan report not found.' });
      return;
    }
    const isSelf = String(row.user_id) === req.auth!.user.id;
    const canView = isSelf || isOwner(req.auth!.publicUser);
    if (!canView) {
      res.status(403).json({ error: 'You cannot access another user’s private scan report.' });
      return;
    }
    res.json({ scan: mapScanRecord(row) });
  });

  app.post('/api/scans', requireAuth, requireCsrf, async (req, res) => {
    const settings = getSettings();
    const rl = scanRateLimiter.check(`scan:${req.auth!.user.id}`);
    if (!rl.allowed) {
      res.status(429).json({ error: `Hourly scan limit reached. Retry in ${rl.retryAfterSeconds}s.` });
      return;
    }

    const parsed = z
      .object({
        targetType: z.enum(['email', 'username', 'domain']),
        targetValue: z.string().min(1).max(180),
        depth: z.enum(['standard', 'deep']).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Select a target type and enter an identifier to analyze.' });
      return;
    }

    const normalized = normalizeTarget(parsed.data.targetType, parsed.data.targetValue);
    if (!normalized.valid) {
      res.status(400).json({ error: normalized.error ?? 'Invalid target value.' });
      return;
    }

    const depth = parsed.data.depth ?? settings.scanning.defaultScanDepth;
    const enableDns =
      settings.scanning.enableDnsChecks && settings.externalApis.dnsResolverMode === 'system';

    const scanOutput = await runDigitalFootprintScan({
      targetType: parsed.data.targetType,
      targetValue: normalized.value,
      actorLabel: req.auth!.user.email,
      enableDnsChecks: enableDns,
      depth,
    });

    const db = getDb();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO scans (id, user_id, target_type, target_value, risk_score, risk_level, summary, result_json, status, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
    ).run(
      id,
      req.auth!.user.id,
      parsed.data.targetType,
      normalized.value,
      scanOutput.riskScore,
      scanOutput.riskLevel,
      scanOutput.summary,
      JSON.stringify(scanOutput.result),
      scanOutput.durationMs,
      createdAt
    );

    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: req.auth!.user.role,
      action: 'SCAN_COMPLETED',
      resourceType: 'scan',
      resourceId: id,
      details: {
        targetType: parsed.data.targetType,
        riskScore: scanOutput.riskScore,
        riskLevel: scanOutput.riskLevel,
      },
      ipAddress: getClientIp(req),
      severity: scanOutput.riskLevel === 'critical' ? 'warning' : 'info',
    });

    const stored = db.prepare('SELECT * FROM scans WHERE id = ? LIMIT 1').get(id) as Record<string, unknown>;
    res.status(201).json({ scan: mapScanRecord(stored) });
  });

  app.delete('/api/scans/:id', requireAuth, requireCsrf, (req, res) => {
    const db = getDb();
    const row = db.prepare('SELECT id, user_id FROM scans WHERE id = ? LIMIT 1').get(String(req.params.id)) as
      | { id: string; user_id: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Scan record not found.' });
      return;
    }
    if (row.user_id !== req.auth!.user.id && !isOwner(req.auth!.publicUser)) {
      res.status(403).json({ error: 'You cannot delete another user’s scan.' });
      return;
    }
    db.prepare('DELETE FROM scans WHERE id = ?').run(row.id);
    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: req.auth!.user.role,
      action: 'SCAN_DELETED',
      resourceType: 'scan',
      resourceId: row.id,
      details: {},
      ipAddress: getClientIp(req),
      severity: 'info',
    });
    res.json({ ok: true });
  });

  // --- Admin / Owner shared overview (scoped by explicit permissions) ---
  app.get('/api/admin/overview', requireAuth, (req, res) => {
    const actor = req.auth!.publicUser;
    if (actor.role !== 'OWNER' && actor.role !== 'ADMIN') {
      res.status(403).json({ error: 'Administrative authorization required.' });
      return;
    }

    const db = getDb();
    const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const activeUsers = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get() as { c: number }).c;
    const suspendedUsers = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'suspended'").get() as { c: number }).c;
    const totalAdmins = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'ADMIN'").get() as { c: number }).c;
    const totalScans = (db.prepare('SELECT COUNT(*) as c FROM scans').get() as { c: number }).c;

    const since24h = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
    const securityEvents24h = (
      db.prepare('SELECT COUNT(*) as c FROM login_history WHERE created_at >= ?').get(since24h) as { c: number }
    ).c;
    const failedLogins24h = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM login_history WHERE created_at >= ? AND outcome IN ('failed', 'locked', 'mfa_failed', 'rate_limited')"
        )
        .get(since24h) as { c: number }
    ).c;

    const canAudit = hasPermission(actor, 'view_audit_logs');
    const recentAuditLogs = canAudit
      ? db
          .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 30')
          .all()
          .map((r) => mapAuditLog(r as Record<string, unknown>))
      : [];

    const recentSecurityEvents = canAudit
      ? db
          .prepare('SELECT * FROM login_history ORDER BY created_at DESC LIMIT 30')
          .all()
          .map((r) => mapLoginHistory(r as Record<string, unknown>))
      : [];

    const scanRows = db
      .prepare('SELECT substr(created_at, 1, 10) as date, COUNT(*) as scans, AVG(risk_score) as avgRisk FROM scans GROUP BY substr(created_at, 1, 10) ORDER BY date ASC LIMIT 14')
      .all() as Array<{ date: string; scans: number; avgRisk: number }>;

    const roleRows = db
      .prepare('SELECT role, COUNT(*) as count FROM users GROUP BY role')
      .all() as Array<{ role: string; count: number }>;

    const settings = getSettings();
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    res.json({
      totals: {
        totalUsers,
        activeUsers,
        suspendedUsers,
        totalAdmins,
        totalScans,
        securityEvents24h,
        failedLogins24h,
      },
      systemHealth: {
        status: 'operational',
        uptimeSeconds: Math.round((Date.now() - PROCESS_STARTED_AT) / 1000),
        databaseEngine: 'SQLite (WAL mode)',
        databaseReachable: true,
        memoryRssMb: memMb,
        nodeVersion: process.version,
        ownerConfiguredViaEnv: envStatus.configuredViaEnv,
        csrfProtection: true,
        cookieFlags: 'HttpOnly · SameSite · Partitioned (HTTPS)',
      },
      apiStatus: [
        {
          service: 'Core Auth & RBAC Engine',
          status: 'operational',
          detail: 'scrypt hashing, TOTP MFA, session revocation active.',
        },
        {
          service: 'Public DNS Resolver',
          status: settings.scanning.enableDnsChecks && settings.externalApis.dnsResolverMode === 'system' ? 'operational' : 'standby',
          detail: settings.scanning.enableDnsChecks ? 'Timeout-guarded MX/SPF/DMARC checks enabled.' : 'Offline heuristic mode active.',
        },
        {
          service: 'External Breach Feed',
          status: settings.externalApis.breachProviderEnabled && settings.externalApis.breachProviderConfigured ? 'operational' : 'standby',
          detail: settings.externalApis.breachProviderConfigured
            ? `${settings.externalApis.breachProviderName} configured.`
            : 'Not connected — no external breach data simulated.',
        },
      ],
      recentAuditLogs,
      recentSecurityEvents,
      scanVolumeByDay: scanRows.map((r) => ({
        date: r.date,
        scans: Number(r.scans),
        avgRisk: Math.round(Number(r.avgRisk || 0)),
      })),
      roleDistribution: roleRows.map((r) => ({ role: r.role, count: Number(r.count) })),
    });
  });

  // --- Users management (Owner full control, Admin strictly limited by granted permissions) ---
  app.get('/api/admin/users', requireAuth, requirePermission('view_users'), (_req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM users ORDER BY CASE role WHEN \'OWNER\' THEN 0 WHEN \'ADMIN\' THEN 1 ELSE 2 END, created_at DESC')
      .all() as unknown as DbUserRow[];
    res.json({ users: rows.map(mapPublicUser) });
  });

  app.get('/api/admin/scans', requireAuth, requirePermission('view_scans'), (_req, res) => {
    const rows = getDb()
      .prepare(
        `SELECT s.id, s.user_id, u.email as user_email, s.target_type, s.target_value, s.risk_score, s.risk_level, s.summary, s.duration_ms, s.created_at
         FROM scans s LEFT JOIN users u ON u.id = s.user_id
         ORDER BY s.created_at DESC LIMIT 50`
      )
      .all();
    res.json({ scans: rows });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireCsrf, (req, res) => {
    const targetId = String(req.params.id);
    const parsed = z
      .object({
        status: z.enum(['active', 'suspended']).optional(),
        role: z.enum(['OWNER', 'ADMIN', 'USER']).optional(),
        permissions: z.array(z.enum(VALID_PERMISSIONS as [AdminPermission, ...AdminPermission[]])).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update payload.' });
      return;
    }

    const db = getDb();
    const target = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(targetId) as unknown as DbUserRow | undefined;
    if (!target) {
      res.status(404).json({ error: 'Target user not found.' });
      return;
    }

    const guard = canModifyUser({
      actor: req.auth!.publicUser,
      target: { id: target.id, role: target.role },
      requestedRole: parsed.data.role,
      requestedStatus: parsed.data.status,
      requestedPermissions: parsed.data.permissions,
    });

    if (!guard.allowed) {
      writeAuditLog({
        actorUserId: req.auth!.user.id,
        actorEmail: req.auth!.user.email,
        actorRole: req.auth!.user.role,
        action: 'DENIED_USER_MODIFICATION',
        resourceType: 'user',
        resourceId: target.id,
        details: { reason: guard.reason, attempted: parsed.data },
        ipAddress: getClientIp(req),
        severity: 'critical',
      });
      res.status(403).json({ error: guard.reason ?? 'Forbidden.' });
      return;
    }

    // Changing roles or admin permissions requires recent owner re-authentication
    const changingPrivilege = parsed.data.role !== undefined || parsed.data.permissions !== undefined;
    if (changingPrivilege) {
      const reauthUntil = req.auth!.session.reauth_until;
      if (!reauthUntil || new Date(reauthUntil).getTime() <= Date.now()) {
        res.status(428).json({
          error: 'Confirm your owner password to change roles or permissions.',
          code: 'REAUTH_REQUIRED',
        });
        return;
      }
    }

    const nextRole = parsed.data.role ?? target.role;
    const nextStatus = parsed.data.status ?? target.status;
    const nextPermissions =
      nextRole === 'ADMIN'
        ? parsed.data.permissions ?? (JSON.parse(target.permissions_json || '[]') as AdminPermission[])
        : [];

    db.prepare('UPDATE users SET role = ?, status = ?, permissions_json = ?, updated_at = ? WHERE id = ?').run(
      nextRole,
      nextStatus,
      JSON.stringify(nextPermissions),
      new Date().toISOString(),
      target.id
    );

    if (nextStatus === 'suspended') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    }

    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: req.auth!.user.role,
      action: 'USER_UPDATED',
      resourceType: 'user',
      resourceId: target.id,
      details: {
        targetEmail: target.email,
        role: nextRole,
        status: nextStatus,
        permissions: nextPermissions,
      },
      ipAddress: getClientIp(req),
      severity: changingPrivilege || nextStatus === 'suspended' ? 'warning' : 'info',
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(target.id) as unknown as DbUserRow;
    res.json({ user: mapPublicUser(updated) });
  });

  // --- Announcements (Owner or Admin with manage_announcements) ---
  app.get('/api/admin/announcements', requireAuth, (req, res) => {
    if (!hasPermission(req.auth!.publicUser, 'manage_announcements')) {
      res.status(403).json({ error: 'Permission required: manage_announcements.' });
      return;
    }
    const rows = getDb()
      .prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 30')
      .all()
      .map((r) => mapAnnouncement(r as Record<string, unknown>));
    res.json({ announcements: rows });
  });

  app.post('/api/admin/announcements', requireAuth, requireCsrf, (req, res) => {
    if (!hasPermission(req.auth!.publicUser, 'manage_announcements')) {
      res.status(403).json({ error: 'Permission required: manage_announcements.' });
      return;
    }
    const parsed = z
      .object({
        title: z.string().trim().min(3).max(120),
        body: z.string().trim().min(3).max(600),
        severity: z.enum(['info', 'warning', 'critical']).default('info'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid announcement title and message.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    getDb()
      .prepare(
        'INSERT INTO announcements (id, title, body, severity, active, created_by, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
      )
      .run(
        id,
        sanitizePlainText(parsed.data.title, 120),
        sanitizePlainText(parsed.data.body, 600),
        parsed.data.severity,
        req.auth!.user.email,
        now
      );

    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: req.auth!.user.role,
      action: 'ANNOUNCEMENT_CREATED',
      resourceType: 'announcement',
      resourceId: id,
      details: { title: parsed.data.title, severity: parsed.data.severity },
      ipAddress: getClientIp(req),
      severity: 'info',
    });

    const row = getDb().prepare('SELECT * FROM announcements WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ announcement: mapAnnouncement(row) });
  });

  app.patch('/api/admin/announcements/:id', requireAuth, requireCsrf, (req, res) => {
    if (!hasPermission(req.auth!.publicUser, 'manage_announcements')) {
      res.status(403).json({ error: 'Permission required: manage_announcements.' });
      return;
    }
    const parsed = z.object({ active: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide active boolean state.' });
      return;
    }
    const id = String(req.params.id);
    getDb().prepare('UPDATE announcements SET active = ? WHERE id = ?').run(parsed.data.active ? 1 : 0, id);
    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: req.auth!.user.role,
      action: 'ANNOUNCEMENT_TOGGLED',
      resourceType: 'announcement',
      resourceId: id,
      details: { active: parsed.data.active },
      ipAddress: getClientIp(req),
      severity: 'info',
    });
    res.json({ ok: true });
  });

  app.delete('/api/admin/announcements/:id', requireAuth, requireCsrf, (req, res) => {
    if (!hasPermission(req.auth!.publicUser, 'manage_announcements')) {
      res.status(403).json({ error: 'Permission required: manage_announcements.' });
      return;
    }
    const id = String(req.params.id);
    getDb().prepare('DELETE FROM announcements WHERE id = ?').run(id);
    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: req.auth!.user.role,
      action: 'ANNOUNCEMENT_DELETED',
      resourceType: 'announcement',
      resourceId: id,
      details: {},
      ipAddress: getClientIp(req),
      severity: 'warning',
    });
    res.json({ ok: true });
  });

  // --- STRICTLY OWNER-ONLY ENDPOINTS ---
  app.get('/api/owner/settings', requireAuth, requireOwner, (_req, res) => {
    res.json({ settings: getSettings() });
  });

  app.put('/api/owner/settings/:section', requireAuth, requireCsrf, requireOwner, requireReauth, (req, res) => {
    const section = String(req.params.section);
    const current = getSettings();

    if (section === 'branding') {
      const parsed = z
        .object({
          appName: z.string().trim().min(2).max(40),
          tagline: z.string().trim().min(4).max(120),
          accentTheme: z.enum(['emerald', 'cyan', 'purple']),
          maintenanceBanner: z.string().trim().max(240),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid branding configuration.' });
        return;
      }
      updateSettingSection('branding', parsed.data, req.auth!.user.email);
    } else if (section === 'security') {
      const parsed = z
        .object({
          maxFailedLogins: z.number().int().min(3).max(20),
          lockoutMinutes: z.number().int().min(1).max(180),
          sessionTimeoutMinutes: z.number().int().min(15).max(1440),
          requireMfaForAdmins: z.boolean(),
          allowPublicRegistration: z.boolean(),
          minPasswordLength: z.number().int().min(8).max(32),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid security policy values.' });
        return;
      }
      updateSettingSection('security', parsed.data, req.auth!.user.email);
    } else if (section === 'scanning') {
      const parsed = z
        .object({
          maxScansPerHour: z.number().int().min(5).max(500),
          enableDnsChecks: z.boolean(),
          defaultScanDepth: z.enum(['standard', 'deep']),
          retentionDays: z.number().int().min(7).max(365),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid scanning configuration.' });
        return;
      }
      updateSettingSection('scanning', parsed.data, req.auth!.user.email);
    } else if (section === 'subscription') {
      const parsed = z
        .object({
          freeMonthlyScans: z.number().int().min(1).max(500),
          proMonthlyScans: z.number().int().min(10).max(10000),
          proPriceUsd: z.number().int().min(0).max(1000),
          registrationsOpenToProTrial: z.boolean(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid subscription settings.' });
        return;
      }
      updateSettingSection('subscription', parsed.data, req.auth!.user.email);
    } else if (section === 'externalApis') {
      const parsed = z
        .object({
          dnsResolverMode: z.enum(['system', 'offline_heuristic']),
          breachProviderName: z.string().trim().min(1).max(80),
          breachProviderEnabled: z.boolean(),
          breachProviderConfigured: z.boolean(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid external API configuration.' });
        return;
      }
      updateSettingSection('externalApis', { ...current.externalApis, ...parsed.data }, req.auth!.user.email);
    } else {
      res.status(400).json({ error: 'Unknown settings section.' });
      return;
    }

    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: 'OWNER',
      action: `SETTINGS_UPDATED_${section.toUpperCase()}`,
      resourceType: 'settings',
      resourceId: section,
      details: req.body,
      ipAddress: getClientIp(req),
      severity: section === 'security' || section === 'branding' ? 'critical' : 'warning',
    });

    res.json({ settings: getSettings() });
  });

  app.post('/api/owner/users', requireAuth, requireCsrf, requireOwner, requireReauth, async (req, res) => {
    const parsed = z
      .object({
        email: EmailSchema,
        displayName: z.string().trim().min(2).max(80),
        password: z.string().min(1).max(128),
        role: z.enum(['ADMIN', 'USER']),
        permissions: z.array(z.enum(VALID_PERMISSIONS as [AdminPermission, ...AdminPermission[]])).default([]),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Provide valid email, name, password, and role (ADMIN or USER).' });
      return;
    }

    const policyErr = validatePasswordPolicy(parsed.data.password, getSettings().security.minPasswordLength);
    if (policyErr) {
      res.status(400).json({ error: policyErr });
      return;
    }

    const db = getDb();
    if (db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(parsed.data.email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(parsed.data.password);
    const perms = parsed.data.role === 'ADMIN' ? parsed.data.permissions : [];

    db.prepare(
      `INSERT INTO users (id, email, display_name, role, status, password_hash, permissions_json, mfa_enabled, failed_attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, 0, 0, ?, ?)`
    ).run(id, parsed.data.email, sanitizePlainText(parsed.data.displayName, 80), parsed.data.role, passwordHash, JSON.stringify(perms), now, now);

    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: 'OWNER',
      action: 'USER_PROVISIONED',
      resourceType: 'user',
      resourceId: id,
      details: { email: parsed.data.email, role: parsed.data.role, permissions: perms },
      ipAddress: getClientIp(req),
      severity: parsed.data.role === 'ADMIN' ? 'critical' : 'info',
    });

    const user = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(id) as unknown as DbUserRow;
    res.status(201).json({ user: mapPublicUser(user) });
  });

  app.post('/api/owner/users/:id/reset-token', requireAuth, requireCsrf, requireOwner, requireReauth, (req, res) => {
    const db = getDb();
    const target = db.prepare('SELECT id, email, role FROM users WHERE id = ? LIMIT 1').get(String(req.params.id)) as
      | { id: string; email: string; role: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const rawToken = generateOpaqueToken(24);
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60_000).toISOString();

    db.prepare(
      'INSERT INTO password_resets (id, token_hash, user_id, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), tokenHash, target.id, req.auth!.user.email, expiresAt, now.toISOString());

    writeAuditLog({
      actorUserId: req.auth!.user.id,
      actorEmail: req.auth!.user.email,
      actorRole: 'OWNER',
      action: 'PASSWORD_RESET_ISSUED',
      resourceType: 'user',
      resourceId: target.id,
      details: { targetEmail: target.email, expiresAt },
      ipAddress: getClientIp(req),
      severity: 'warning',
    });

    res.json({
      resetToken: rawToken,
      expiresAt,
      targetEmail: target.email,
    });
  });

  app.get('/api/owner/audit-logs', requireAuth, requireOwner, (_req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100')
      .all()
      .map((r) => mapAuditLog(r as Record<string, unknown>));
    res.json({ logs: rows });
  });

  app.get('/api/owner/login-history', requireAuth, requireOwner, (_req, res) => {
    const rows = getDb()
      .prepare('SELECT * FROM login_history ORDER BY created_at DESC LIMIT 100')
      .all()
      .map((r) => mapLoginHistory(r as Record<string, unknown>));
    res.json({ history: rows });
  });

  // Catch-all for unknown /api routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Error handler (never leak stack traces)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server error]', err.message);
    res.status(500).json({ error: 'Internal server error.' });
  });

  // Serve Vite dev middleware in development or static dist/ in production
  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist/index.html'));
  if (isProduction) {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DIGITAL GHOST server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
