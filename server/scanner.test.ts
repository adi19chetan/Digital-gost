import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTarget, runDigitalFootprintScan } from './scanner';

test('normalizeTarget validates email, username, and domain inputs safely', () => {
  assert.deepEqual(normalizeTarget('email', ' Analyst@Example.ORG '), {
    valid: true,
    value: 'analyst@example.org',
  });
  assert.equal(normalizeTarget('email', 'not-an-email').valid, false);
  assert.deepEqual(normalizeTarget('username', '@Ghost_99'), {
    valid: true,
    value: 'ghost_99',
  });
  assert.equal(normalizeTarget('username', 'a').valid, false);
  assert.deepEqual(normalizeTarget('domain', 'https://Security.Example.org/path'), {
    valid: true,
    value: 'security.example.org',
  });
  assert.equal(normalizeTarget('domain', 'localhost').valid, false);
});

test('runDigitalFootprintScan produces deterministic score, findings, logs, and network graph', async () => {
  const report = await runDigitalFootprintScan({
    targetType: 'email',
    targetValue: 'admin.1994@mailinator.com',
    actorLabel: 'tester@example.org',
    enableDnsChecks: false,
    depth: 'deep',
  });

  assert.ok(report.riskScore >= 40 && report.riskScore <= 96);
  assert.ok(report.result.findings.length >= 2);
  assert.equal(report.result.profiles.length, 6);
  assert.ok(report.result.networkNodes.length >= 5);
  assert.ok(report.result.networkEdges.length >= 5);
  assert.ok(report.result.terminalLogs.some((l) => l.tag === 'SYSTEM INITIALIZED'));
  assert.ok(report.result.terminalLogs.some((l) => l.tag === 'REPORT GENERATED'));
});
