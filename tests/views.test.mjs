import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDealInvoiceHtml, buildCreatorMediaKitHtml } from '../src/views/deals.js';
import { renderPolicy } from '../src/views/policy.js';
import { renderPa } from '../src/views/pa.js';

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

test('buildCreatorMediaKitHtml renders creator stats, rate card, and escaped partners', () => {
  const html = buildCreatorMediaKitHtml({
    name: 'Anupam <Creator>',
    ownMonitor: { followers: 48000, engagementRate: 4.2 },
    deals: [{ brand: 'Notion & Co', status: 'Paid' }],
  });
  assert.match(html, /Creator Media Kit/);
  assert.match(html, /Anupam &lt;Creator&gt;/);
  assert.match(html, /48,000/);
  assert.match(html, /4\.2%/);
  assert.match(html, /Notion &amp; Co/);
});

test('renderPa includes Best-Life & Creator Operating System habits and playbooks', () => {
  const html = renderPa({
    account: {
      id: 'default',
      name: 'Main',
      snapshots: [],
      whitelist: [],
      tags: {},
      deals: [],
      swipeVault: [{ handle: 'nike', hook: '3 mistakes every runner makes', audio: 'Original Audio' }],
    },
    state: { accounts: [], paPrefs: {}, jarvisPrefs: {} },
    profileCache: {},
    renderBanner: () => '',
  });
  assert.match(html, /Best-Life &amp; Creator Operating System/);
  assert.match(html, /Follow-Back Predictor/);
  assert.match(html, /Winning Content Cadence/);
  assert.match(html, /Copy Honest Brand-Deal Pitch/);
  assert.match(html, /Audio &amp; Hook Swipe Vault/);
  assert.match(html, /3 mistakes every runner makes/);
  assert.match(html, /Influencer Growth Engine/);
  assert.match(html, /Auto-Generated 7-Day Content Calendar/);
});
