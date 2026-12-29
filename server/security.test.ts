import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SlidingWindowRateLimiter,
  canModifyUser,
  generateBase32Secret,
  generateTotp,
  hasPermission,
  hashPassword,
  isValidOriginForCsrf,
  verifyPassword,
  verifyTotp,
} from './security';

test('scrypt password hashing verifies correct password and rejects wrong one', async () => {
  const hash = await hashPassword('GhostVault#2026');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyPassword('GhostVault#2026', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
  assert.equal(await verifyPassword('GhostVault#2026', 'invalid-hash'), false);
});

test('TOTP MFA generates and verifies 6-digit RFC 6238 tokens', () => {
  const secret = generateBase32Secret(20);
  const ts = 1_760_000_000_000;
  const code = generateTotp(secret, ts);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotp(secret, code, 1, ts), true);
  assert.equal(verifyTotp(secret, code, 1, ts + 29_000), true);
  assert.equal(verifyTotp(secret, '000000', 0, ts), code === '000000');
  assert.equal(verifyTotp(secret, 'abc', 1, ts), false);
});

test('RBAC permission helper grants owner everything and scopes admins strictly', () => {
  const owner = { role: 'OWNER' as const, status: 'active' as const, permissions: [] };
  const admin = { role: 'ADMIN' as const, status: 'active' as const, permissions: ['view_users' as const] };
  const suspendedOwner = { role: 'OWNER' as const, status: 'suspended' as const, permissions: [] };
  const user = { role: 'USER' as const, status: 'active' as const, permissions: [] };

  assert.equal(hasPermission(owner, 'manage_users'), true);
  assert.equal(hasPermission(owner, 'view_audit_logs'), true);
  assert.equal(hasPermission(admin, 'view_users'), true);
  assert.equal(hasPermission(admin, 'manage_users'), false);
  assert.equal(hasPermission(user, 'view_users'), false);
  assert.equal(hasPermission(suspendedOwner, 'view_users'), false);
});

test('canModifyUser prevents privilege escalation and protects OWNER account', () => {
  const owner = { id: 'o1', role: 'OWNER' as const, status: 'active' as const, permissions: [] };
  const admin = { id: 'a1', role: 'ADMIN' as const, status: 'active' as const, permissions: ['manage_users' as const] };
  const user = { id: 'u1', role: 'USER' as const, status: 'active' as const, permissions: [] };

  // Admin cannot modify owner
  assert.equal(
    canModifyUser({ actor: admin, target: owner, requestedStatus: 'suspended' }).allowed,
    false
  );
  // Admin cannot promote user to ADMIN or OWNER
  assert.equal(
    canModifyUser({ actor: admin, target: user, requestedRole: 'ADMIN' }).allowed,
    false
  );
  assert.equal(
    canModifyUser({ actor: admin, target: user, requestedRole: 'OWNER' }).allowed,
    false
  );
  // Admin with manage_users can suspend standard USER
  assert.equal(
    canModifyUser({ actor: admin, target: user, requestedStatus: 'suspended' }).allowed,
    true
  );
  // Owner cannot be suspended or demoted
  assert.equal(
    canModifyUser({ actor: owner, target: owner, requestedStatus: 'suspended' }).allowed,
    false
  );
  assert.equal(
    canModifyUser({ actor: owner, target: owner, requestedRole: 'ADMIN' }).allowed,
    false
  );
  // Owner cannot escalate another user to OWNER via API
  assert.equal(
    canModifyUser({ actor: owner, target: user, requestedRole: 'OWNER' }).allowed,
    false
  );
  // Owner can promote standard USER to ADMIN
  assert.equal(
    canModifyUser({ actor: owner, target: user, requestedRole: 'ADMIN', requestedPermissions: ['view_users'] }).allowed,
    true
  );
});

test('SlidingWindowRateLimiter blocks after maxAttempts and recovers after window', () => {
  const limiter = new SlidingWindowRateLimiter(3, 60_000);
  assert.equal(limiter.check('ip:1', 1000).allowed, true);
  assert.equal(limiter.check('ip:1', 2000).allowed, true);
  assert.equal(limiter.check('ip:1', 3000).allowed, true);
  const blocked = limiter.check('ip:1', 4000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  assert.equal(limiter.check('ip:1', 62_000).allowed, true);
});

test('isValidOriginForCsrf validates matching host and rejects cross-origin', () => {
  assert.equal(isValidOriginForCsrf('https://app.example.com', 'app.example.com'), true);
  assert.equal(isValidOriginForCsrf('https://evil.example.com', 'app.example.com'), false);
  assert.equal(isValidOriginForCsrf('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isValidOriginForCsrf(undefined, 'localhost:3000'), true);
});
