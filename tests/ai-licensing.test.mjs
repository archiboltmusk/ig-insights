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

test('licensing: rejects empty/demo keys in production and validates Dodo response', async () => {
  const origFetch = globalThis.fetch;
  try {
    assert.equal(BILLING_CONFIG.provider, 'dodo');
    assert.equal(BILLING_CONFIG.allowDemoKey, false);
    assert.equal((await validateLicenseKey('')).valid, false);

    // Mock Dodo Payments public validation endpoint
    globalThis.fetch = async (url, opts) => {
      assert.equal(url, 'https://live.dodopayments.com/licenses/validate');
      const body = JSON.parse(opts.body);
      return {
        json: async () => ({ valid: body.license_key === 'test-valid-dodo-key' }),
      };
    };

    assert.equal((await validateLicenseKey(BILLING_CONFIG.demoKey)).valid, false);
    assert.equal((await validateLicenseKey('BAD-KEY')).valid, false);
    assert.equal((await validateLicenseKey('test-valid-dodo-key')).valid, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});
