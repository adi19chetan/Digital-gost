import crypto from 'node:crypto';
import type { AdminPermission, PublicUser, UserRole } from '../src/lib/types.ts';

const SCRYPT_KEYLEN = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Burn comparable time before returning false
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 },
      (err, derivedKey) => {
        if (err) return reject(err);
        resolve(`scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derivedKey.toString('hex')}`);
      }
    );
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!storedHash || typeof storedHash !== 'string') return resolve(false);
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return resolve(false);
    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = parts[4];
    const expectedHex = parts[5];
    if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
      return resolve(false);
    }

    crypto.scrypt(
      password,
      salt,
      expectedHex.length / 2,
      { N: n, r, p, maxmem: 64 * 1024 * 1024 },
      (err, derivedKey) => {
        if (err) return resolve(false);
        try {
          const expected = Buffer.from(expectedHex, 'hex');
          if (expected.length !== derivedKey.length) return resolve(false);
          resolve(crypto.timingSafeEqual(expected, derivedKey));
        } catch {
          resolve(false);
        }
      }
    );
  });
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotp(secretBase32: string, timestampMs = Date.now(), stepSeconds = 30): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secretBase32: string, code: string, window = 1, timestampMs = Date.now()): boolean {
  const normalized = String(code ?? '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotp(secretBase32, timestampMs + delta * 30_000);
    if (safeEqual(candidate, normalized)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(appName: string, email: string, secret: string): string {
  const issuer = encodeURIComponent(appName || 'DIGITAL GHOST');
  const label = encodeURIComponent(`${appName || 'DIGITAL GHOST'}:${email}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function hasPermission(
  user: Pick<PublicUser, 'role' | 'status' | 'permissions'> | null | undefined,
  permission: AdminPermission
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'OWNER') return true;
  if (user.role === 'ADMIN') return user.permissions.includes(permission);
  return false;
}

export function isOwner(user: Pick<PublicUser, 'role' | 'status'> | null | undefined): boolean {
  return Boolean(user && user.status === 'active' && user.role === 'OWNER');
}

export function canModifyUser(params: {
  actor: Pick<PublicUser, 'id' | 'role' | 'status' | 'permissions'>;
  target: Pick<PublicUser, 'id' | 'role'>;
  requestedRole?: UserRole;
  requestedStatus?: 'active' | 'suspended';
  requestedPermissions?: AdminPermission[];
}): { allowed: boolean; reason?: string } {
  const { actor, target, requestedRole, requestedStatus, requestedPermissions } = params;

  if (actor.status !== 'active') {
    return { allowed: false, reason: 'Actor account is suspended.' };
  }

  // Nobody can escalate any account to OWNER via normal API
  if (requestedRole === 'OWNER' && target.role !== 'OWNER') {
    return { allowed: false, reason: 'The OWNER role cannot be assigned through the API.' };
  }

  // Protect the OWNER account from modification or suspension by anyone else
  if (target.role === 'OWNER' && actor.role !== 'OWNER') {
    return { allowed: false, reason: 'Only the owner can manage the owner account.' };
  }

  // Prevent owner self-lockout / self-demotion
  if (target.role === 'OWNER') {
    if (requestedStatus === 'suspended') {
      return { allowed: false, reason: 'The owner account cannot be suspended.' };
    }
    if (requestedRole && requestedRole !== 'OWNER') {
      return { allowed: false, reason: 'The owner role cannot be revoked.' };
    }
  }

  // OWNER has full governance over ADMIN and USER accounts
  if (actor.role === 'OWNER') {
    return { allowed: true };
  }

  // ADMIN checks
  if (actor.role === 'ADMIN') {
    if (!actor.permissions.includes('manage_users')) {
      return { allowed: false, reason: 'Missing manage_users permission.' };
    }
    if (target.role === 'ADMIN' || target.role === 'OWNER') {
      return { allowed: false, reason: 'Admins cannot modify other admins or the owner.' };
    }
    if (requestedRole && requestedRole !== target.role) {
      return { allowed: false, reason: 'Only the owner can change user roles.' };
    }
    if (requestedPermissions !== undefined) {
      return { allowed: false, reason: 'Only the owner can assign administrative permissions.' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'Insufficient role privileges.' };
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  constructor(private readonly maxAttempts: number, private readonly windowMs: number) {}

  check(key: string, nowMs = Date.now()): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const cutoff = nowMs - this.windowMs;
    const hits = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (hits.length >= this.maxAttempts) {
      const oldest = hits[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      this.buckets.set(key, hits);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }
    hits.push(nowMs);
    this.buckets.set(key, hits);
    // Periodic lightweight cleanup to keep memory bounded
    if (this.buckets.size > 5000) {
      for (const [k, list] of this.buckets.entries()) {
        const filtered = list.filter((ts) => ts > cutoff);
        if (filtered.length === 0) this.buckets.delete(k);
        else this.buckets.set(k, filtered);
      }
    }
    return { allowed: true, remaining: Math.max(0, this.maxAttempts - hits.length), retryAfterSeconds: 0 };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

export function sanitizePlainText(input: string, maxLen = 200): string {
  return String(input ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidOriginForCsrf(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser clients / same-origin form posts without Origin; still require X-CSRF-Token
  if (!hostHeader) return false;
  try {
    const originUrl = new URL(originHeader);
    return originUrl.host.toLowerCase() === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}
