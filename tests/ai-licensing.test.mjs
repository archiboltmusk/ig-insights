import test from 'node:test';
import assert from 'node:assert/strict';

import { generateCreatorCopy } from '../src/ai.js';
import { validateLicenseKey, BILLING_CONFIG } from '../src/licensing.js';

test('ai: offline copy generator weaves bioDraft and hashtagSets', async () => {
  await assert.rejects(() => generateCreatorCopy('   '), /Enter a 1-line topic/);
  const res = await generateCreatorCopy('coffee brewing', '', {
    bioDraft: 'Daily pour-over recipes for busy mornings',
    hashtagSets: [{ name: 'Coffee', tags: '#specialtycoffee #pourover' }],
    accountName: '@brew_lab',
  });
  assert.equal(res.source, 'Offline Creator Templates');
  assert.ok(res.text.includes('coffee brewing'));
  assert.ok(res.text.includes('Daily pour-over recipes for busy mornings'));
  assert.ok(res.text.includes('#specialtycoffee'));
});

test('licensing: validates demo key and rejects invalid inputs', async () => {
  assert.equal((await validateLicenseKey('')).valid, false);
  assert.equal((await validateLicenseKey(BILLING_CONFIG.demoKey)).valid, true);
  assert.equal((await validateLicenseKey('BAD-KEY')).valid, false);
});
