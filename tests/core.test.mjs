import test from 'node:test';
import assert from 'node:assert/strict';

import '../content/odyssey_core.js';
import { escapeHtml, sanitizeUrl, formatDate } from '../src/utils/dom.js';
import { normalizeState, sanitizeBackupState, PERSONA_MODES } from '../src/storage.js';
import { toCsv } from '../src/parser.js';
import { encryptVault, decryptVault } from '../src/utils/vault.js';
import { idbSet, idbGet, idbDelete } from '../src/utils/idb.js';
import { getLicensingSecurityStatus } from '../src/licensing.js';

const odysseyCore = globalThis.__odysseyCore;

test('dom utils: escapeHtml and sanitizeUrl', () => {
  assert.equal(escapeHtml('a & b "c"'), 'a &amp; b &quot;c&quot;');
  assert.equal(sanitizeUrl('https://example.com/user/'), 'https://example.com/user/');
  assert.equal(sanitizeUrl('http://example.com/path'), 'http://example.com/path');
  assert.equal(sanitizeUrl('ftp://example.com/file'), '#');
  assert.equal(sanitizeUrl('', '/fallback'), '/fallback');
  assert.equal(formatDate(0), '—');
});

test('storage: normalizeState defaults, v1 migration, and persona validation', () => {
  const fresh = normalizeState(null);
  assert.equal(fresh.accounts.length, 1);
  assert.equal(fresh.accounts[0].persona, 'all');
  assert.ok(PERSONA_MODES.includes('creator'));

  const v1 = normalizeState({
    snapshots: [{ id: 's1', followers: [], following: [] }],
    whitelist: ['friend'],
    theme: 'light',
  });
  assert.equal(v1.theme, 'light');
  assert.equal(v1.accounts[0].snapshots.length, 1);
  assert.deepEqual(v1.accounts[0].whitelist, ['friend']);

  const badPersona = normalizeState({
    accounts: [{ id: 'a1', name: 'A1', persona: 'invalid_mode' }],
  });
  assert.equal(badPersona.accounts[0].persona, 'all');

  const withDismissed = normalizeState({
    dismissedPaTips: { pr_risk_cleanup: 123456 },
  });
  assert.equal(withDismissed.dismissedPaTips.pr_risk_cleanup, 123456);
});

test('storage: sanitizeBackupState redacts aiApiKey and webhookUrl', () => {
  const clean = sanitizeBackupState({
    aiApiKey: 'AIzaSecret123',
    jarvisPrefs: { webhookUrl: 'https://hooks.slack.com/services/secret' },
  });
  assert.equal(clean.aiApiKey, '');
  assert.equal(clean.jarvisPrefs.webhookUrl, '');
});

test('parser: toCsv neutralizes formula injection prefixes', () => {
  const csv = toCsv([
    { username: 'alice', href: 'https://instagram.com/alice/', timestamp: 0, note: '=CMD()', tag: '+123', followReason: '@test' },
  ]);
  assert.match(csv, /"'=CMD\(\)"/);
  assert.match(csv, /"'\+123"/);
  assert.match(csv, /"'@test"/);
});

test('vault: encryptVault and decryptVault round-trip state with AES-GCM', async () => {
  const sample = { accounts: [{ id: 'default', name: 'Main', snapshots: [] }], activeAccountId: 'default' };
  const encrypted = await encryptVault(sample, 'secret-pass');
  assert.doesNotMatch(encrypted, /"Main"/);
  const decrypted = await decryptVault(encrypted, 'secret-pass');
  assert.deepEqual(decrypted, sample);
  await assert.rejects(() => decryptVault(encrypted, 'wrong-pass'));
});

test('idb: idbSet, idbGet, and idbDelete round-trip snapshots cleanly', async () => {
  await idbSet('snap_1', { followers: ['alice'] });
  const got = await idbGet('snap_1');
  assert.deepEqual(got, { followers: ['alice'] });
  await idbDelete('snap_1');
  assert.equal(await idbGet('snap_1'), null);
});

test('odyssey_core: negation-aware sentiment ignores negated phrases and licensing reports status', () => {
  const res = odysseyCore.detectNegationAwareSentiment([
    'Not a scam at all, super helpful!',
    'This is never fake, love your work.',
  ]);
  assert.equal(res.flagged, false);
  assert.equal(res.hits, 0);

  const lic = getLicensingSecurityStatus();
  assert.equal(typeof lic.productionReady, 'boolean');
  assert.ok(Array.isArray(lic.warnings));
});
