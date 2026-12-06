import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeVipReciprocityNudges,
  computeDealFollowUpDrafts,
  computeDynamicRateCard,
  buildPrDeescalationPlaybook,
  detectCommentSentimentAnomaly,
  buildMorningJarvisBrief,
  formatWebhookPayload,
  computeAudienceAuthenticityScore,
} from '../src/jarvis.js';

test('computeVipReciprocityNudges flags whitelist peers without interaction in 14+ days', () => {
  const now = Date.now();
  const nudges = computeVipReciprocityNudges({
    whitelist: ['active_vip', 'cold_vip', 'untracked_vip'],
    lastInteractionAt: {
      active_vip: now - 2 * 86400000,
      cold_vip: now - 20 * 86400000,
    },
  }, now);

  assert.equal(nudges.length, 2);
  assert.ok(nudges.some((n) => n.username === 'cold_vip'));
  assert.ok(nudges.some((n) => n.username === 'untracked_vip'));
  assert.ok(!nudges.some((n) => n.username === 'active_vip'));
});

test('computeDealFollowUpDrafts generates overdue and stale pitch follow-ups', () => {
  const now = Date.now();
  const drafts = computeDealFollowUpDrafts({
    name: 'Anupam',
    deals: [
      { id: 'd1', brand: 'Acme', status: 'Delivered', deliverable: '1 Reel', rate: 400, dueAt: now - 86400000 },
      { id: 'd2', brand: 'BetaCo', status: 'Pitched', deliverable: 'Story Set', updatedAt: now - 5 * 86400000 },
      { id: 'd3', brand: 'PaidBrand', status: 'Paid', rate: 500, dueAt: now - 86400000 },
    ],
  }, now);

  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].type, 'Payment Overdue');
  assert.equal(drafts[1].type, 'Stale Pitch');
  assert.match(drafts[0].mailto, /^mailto:/);
});

test('computeDynamicRateCard scales rates by followers and ER', () => {
  const card = computeDynamicRateCard({
    ownMonitor: { followers: 20000, engagementRate: 5.0 },
  });
  assert.equal(card.tierLabel, 'Mid-Tier');
  assert.ok(card.reelRate > card.storySetRate);
  assert.ok(card.crossPlatformBundle > card.reelRate);
});

test('buildPrDeescalationPlaybook and detectCommentSentimentAnomaly work cleanly', () => {
  const playbook = buildPrDeescalationPlaybook('troll_acct');
  assert.equal(playbook.responses.length, 3);
  assert.equal(playbook.checklist.length, 3);

  const spike = detectCommentSentimentAnomaly([
    'This looks fake and trash',
    'Total scam alert',
    'Worst post ever, unfollow',
    'Nice video!',
  ]);
  assert.equal(spike.flagged, true);
  assert.equal(spike.hits, 3);
});

test('buildMorningJarvisBrief and formatWebhookPayload produce complete outputs', () => {
  const now = Date.now();
  const account = {
    id: 'default',
    name: 'Creator Main',
    platform: 'instagram',
    whitelist: ['vip_peer'],
    deals: [{ id: 'd1', brand: 'Acme', status: 'Delivered', rate: 300, dueAt: now - 1000 }],
    jarvisQueue: [{ id: 'jq1', topic: 'Focus', pack: 'Draft', used: false }],
    snapshots: [],
  };
  const jb = buildMorningJarvisBrief(account, { weeklyPlan: [] }, {}, now);
  assert.ok(jb.urgentCount >= 1);
  assert.match(jb.spokenScript, /PR reputation score/);
  const payload = formatWebhookPayload(jb, account);
  assert.match(payload.text, /Jarvis Social PA Briefing/);
  assert.equal(payload.text, payload.content);
});

test('detectCommentSentimentAnomaly handles negations and custom allow/block terms', () => {
  const negated = detectCommentSentimentAnomaly([
    'This is not a scam at all!',
    'No spam here, genuinely helpful',
    'Never seen a fake claim from them',
  ]);
  assert.equal(negated.flagged, false);
  assert.equal(negated.hits, 0);

  const custom = detectCommentSentimentAnomaly(
    ['Total rugpull alert', 'Another rugpull', 'rugpull vibes'],
    { customBlockTerms: ['rugpull'] }
  );
  assert.equal(custom.flagged, true);
  assert.equal(custom.hits, 3);
});

test('computeDynamicRateCard incorporates avgViews, usageRights, and PR trust', () => {
  const baseCard = computeDynamicRateCard({ ownMonitor: { followers: 10000, engagementRate: 2.5 } }, { prScore: 80 }, { avgViews: 5000, usageRights: false });
  const usageCard = computeDynamicRateCard({ ownMonitor: { followers: 10000, engagementRate: 2.5 } }, { prScore: 80 }, { avgViews: 5000, usageRights: true });
  assert.ok(usageCard.reelRate > baseCard.reelRate);
  assert.ok(usageCard.reelMaxRate > usageCard.reelRate);
});

test('computeAudienceAuthenticityScore rewards organic depth and penalizes spike-driven ER', () => {
  const organic = computeAudienceAuthenticityScore({ er: 3.4, medianEr: 3.1, commentDepth: 3.2, prRiskRatio: 0.05 });
  assert.ok(organic.score >= 85);
  assert.equal(organic.tier, 'Verified Organic');

  const risky = computeAudienceAuthenticityScore({ er: 8.5, medianEr: 1.5, commentDepth: 0.3, prRiskRatio: 0.45 });
  assert.ok(risky.score < 65);
  assert.ok(risky.flags.includes('Spike-driven ER'));
});
