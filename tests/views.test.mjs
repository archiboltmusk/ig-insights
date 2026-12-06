import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDealInvoiceHtml } from '../src/views/deals.js';
import { renderPolicy } from '../src/views/policy.js';

test('buildDealInvoiceHtml renders escaped deal fields and invoice metadata', () => {
  const html = buildDealInvoiceHtml(
    {
      id: 'deal_123456',
      brand: 'Acme & Co <Studio>',
      handle: 'acmestudio',
      rate: 1250,
      deliverable: '2 Reels + 1 Story',
      dueDate: 'Dec 20',
      status: 'Contracted',
    },
    'Creator <Main>'
  );

  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /INV-123456/);
  assert.match(html, /Acme &amp; Co &lt;Studio&gt;/);
  assert.match(html, /Creator &lt;Main&gt;/);
  assert.match(html, /@acmestudio/);
  assert.match(html, /\$1,250/);
  assert.match(html, /2 Reels \+ 1 Story/);
  assert.match(html, /Dec 20/);
  assert.match(html, /Contracted/);
});

test('renderPolicy outputs zero-risk compliance sections', () => {
  const html = renderPolicy();
  assert.match(html, /Zero-Risk Account Guarantee/);
  assert.match(html, /Instagram Terms of Use Compliance/);
  assert.match(html, /Minimal, Transparent Extension Permissions/);
  assert.match(html, /unlimitedStorage/);
  assert.match(html, /notifications/);
  assert.match(html, /idle/);
  assert.match(html, /100% Local Processing/);
});
