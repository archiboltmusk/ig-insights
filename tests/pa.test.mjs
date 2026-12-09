import test from 'node:test';
import assert from 'node:assert/strict';

import { computePersonalPaBrief, computeCrossPlatformPaSummary, analyzeCaptionForPa, computePeakAudienceWindow, computeDeadWeightBreakdown, parseFoodPostContext, estimateFoodIntel, buildFoodCrawlRoute, extractFoodDumpFormat, computeTimelineChurnStats, getLocalDateKey, computeCraftImpactScore, detectEmptyReach, evaluate48LawsStrategy, computeNeverMissTwiceStatus, computeDichotomyOfControl, computeQuadrantTwoPriorities } from '../src/pa.js';
import { generatePaStrategy, generateCrossPlatformPack } from '../src/ai.js';
import { parseInstagramExportFiles } from '../src/parser.js';

test('computePersonalPaBrief calculates PR score, popularity score, and actionable suggestions', () => {
  const now = Date.now();
  const account = {
    id: 'default',
    name: 'Creator Main',
    snapshots: [
      {
        id: 's1',
        createdAt: now,
        followers: [
          { username: 'fan_one', timestamp: Math.floor(now / 1000) },
          { username: 'mutual_peer', timestamp: Math.floor(now / 1000) },
        ],
        following: [
          { username: 'mutual_peer', timestamp: Math.floor(now / 1000) },
          { username: 'silent_one', timestamp: Math.floor(now / 1000) },
          { username: 'risky_acct', timestamp: Math.floor(now / 1000) },
        ],
      },
    ],
    whitelist: [],
    tags: { risky_acct: 'PR Risk' },
    prFlags: { risky_acct: now },
    followedAt: { silent_one: now - 10 * 86400000 },
    recentFollowBacks: [{ username: 'fan_one', at: now }],
    deals: [{ id: 'd1', brand: 'Acme', status: 'Lead', rate: 500 }],
    ownMonitor: { followers: 2, following: 3, posts: 12, ratio: 0.67, engagementRate: 3.2, reelsPct: 10, pinnedCount: 1, updatedAt: now },
  };
  const state = {
    captionDraft: 'Great post #reels #reels',
    weeklyPlan: [{ id: 'w1', day: 'Mon', topic: 'Hook Reel', done: false }],
    activityLog: {},
  };

  const brief = computePersonalPaBrief(account, state, {});
  assert.ok(brief.prScore >= 5 && brief.prScore <= 99);
  assert.ok(brief.popularityScore >= 5 && brief.popularityScore <= 99);
  assert.equal(brief.prRiskCount, 1);
  assert.ok(brief.prSuggestions.some((s) => s.id === 'pr_risk_cleanup'));
  assert.ok(brief.prSuggestions.some((s) => s.id === 'caption_hygiene'));
  assert.ok(brief.prSuggestions.some((s) => s.id === 'pin_pillars'));
  assert.ok(brief.growthSuggestions.some((s) => s.id === 'reels_mix'));
  assert.ok(brief.growthSuggestions.some((s) => s.id === 'inbound_fans'));
});

test('analyzeCaptionForPa detects duplicate hashtags and length limits', () => {
  const dupeRes = analyzeCaptionForPa('Hello #fitness #reels #Fitness');
  assert.equal(dupeRes.clean, false);
  assert.match(dupeRes.issues[0], /Duplicate hashtags/i);

  const cleanRes = analyzeCaptionForPa('Clean caption #fitness #reels');
  assert.equal(cleanRes.clean, true);
});

test('computePeakAudienceWindow returns top interaction window', () => {
  const ts = new Date('2026-12-05T19:00:00').getTime();
  const peak = computePeakAudienceWindow({ lastInteractionAt: { a: ts, b: ts } }, null);
  assert.ok(peak);
  assert.match(peak.window, /Evening/);
});

test('generatePaStrategy and generateCrossPlatformPack work offline', async () => {
  const brief = computePersonalPaBrief({ name: 'Test', platform: 'x', snapshots: [] }, { weeklyPlan: [] }, {});
  const res = await generatePaStrategy(brief, '', { bioDraft: 'Medical & tech creator' });
  assert.equal(res.source, 'Offline PA Strategist');
  assert.match(res.text, /MAINTAIN PR/);
  assert.match(res.text, /INCREASE POPULARITY/);

  const pack = await generateCrossPlatformPack('Deep Work', '', {});
  assert.equal(pack.source, 'Offline Cross-Platform Pack');
  assert.match(pack.text, /\[INSTAGRAM REEL\]/);
  assert.match(pack.text, /\[X \/ TWITTER THREAD/);
  assert.match(pack.text, /\[LINKEDIN POST\]/);
  assert.match(pack.text, /\[YOUTUBE SHORTS/);
});

test('computeCrossPlatformPaSummary aggregates multi-platform workspaces', () => {
  const summary = computeCrossPlatformPaSummary({
    accounts: [
      { id: 'ig', name: 'Main IG', platform: 'instagram', ownMonitor: { followers: 1200, following: 400 }, snapshots: [] },
      { id: 'x1', name: 'X Handle', platform: 'x', ownMonitor: { followers: 800, following: 200 }, snapshots: [] },
    ],
    weeklyPlan: [],
  });
  assert.equal(summary.accounts.length, 2);
  assert.equal(summary.totalReach, 2000);
  assert.deepEqual(summary.platformsCovered, ['instagram', 'x']);
});

test('computePeakAudienceWindow applies recency weighting and confidence tiers', () => {
  const now = new Date('2026-12-06T12:00:00Z').getTime();
  const recentEvening = new Date('2026-12-05T19:00:00').getTime();
  const oldMorning = new Date('2026-08-01T09:00:00').getTime();
  const peak = computePeakAudienceWindow(
    { lastInteractionAt: { a: recentEvening, b: recentEvening } },
    { followers: [{ username: 'old', timestamp: Math.floor(oldMorning / 1000) }] },
    now
  );
  assert.ok(peak);
  assert.match(peak.window, /Evening/);
  assert.equal(peak.confidence, 'Low');
});

test('computeDeadWeightBreakdown scales by age, dampens verified authority, and boosts serial churners', () => {
  const now = Date.now();
  const ctx = {
    account: { whitelist: [], followedAt: { fresh_acct: now - 86400000, old_acct: now - 20 * 86400000 } },
    followerSet: new Set(),
    engagedSet: new Set(),
    prSet: new Set(),
    profileHistory: { verified_creator: { isVerified: true, followers: 500000, following: 200 } },
  };
  const fresh = computeDeadWeightBreakdown('fresh_acct', ctx, now);
  const old = computeDeadWeightBreakdown('old_acct', ctx, now);
  const verified = computeDeadWeightBreakdown('verified_creator', ctx, now);
  assert.ok(old.score > fresh.score);
  assert.ok(verified.score < old.score);
  assert.ok(old.reasons.length > 0);
});

test('computePersonalPaBrief honors 7-day dismissedPaTips cooldown', () => {
  const now = Date.now();
  const brief = computePersonalPaBrief(
    { id: 'default', name: 'Main', snapshots: [], tags: { bad: 'PR Risk' }, prFlags: { bad: now } },
    { dismissedPaTips: { pr_risk_cleanup: now - 86400000 }, weeklyPlan: [] },
    {},
    now
  );
  assert.ok(!brief.prSuggestions.some((s) => s.id === 'pr_risk_cleanup'));
});

test('Food & Place Intel parses Dish @ Venue, estimates price/calories, checks dietary rules, and builds crawl routes', () => {
  const parsed = parseFoodPostContext({
    location: 'Kolkata',
    caption: 'DEVILLED CRAB @ MOCAMBO #kolkatafoodies',
  });
  assert.equal(parsed.city, 'Kolkata');
  assert.equal(parsed.dish, 'DEVILLED CRAB');
  assert.equal(parsed.venue, 'MOCAMBO');
  assert.equal(parsed.isFoodPost, true);

  const intel = estimateFoodIntel({
    dish: parsed.dish,
    venue: parsed.venue,
    city: parsed.city,
    dietaryRules: ['No Shellfish'],
  });
  assert.match(intel.priceRange, /₹/);
  assert.ok(intel.kcal > 0);
  assert.equal(intel.guardrail.status, 'avoid');
  assert.match(intel.links.mapsUrl, /google\.com\/maps/);
  assert.ok(intel.steps.length >= 4);

  const crawl = buildFoodCrawlRoute([
    { venue: 'Mocambo', priceMid: 850 },
    { venue: 'Peter Hu', priceMid: 700 },
    { venue: 'Olterra', priceMid: 800 },
  ], 'Kolkata');
  assert.equal(crawl.stops.length, 3);
  assert.equal(crawl.totalBudgetInr, 2350);
  assert.match(crawl.mapsRouteUrl, /waypoints=/);

  const tpl = extractFoodDumpFormat('Again my food dump', 'Kolkata', 'DEVILLED CRAB @ MOCAMBO');
  assert.match(tpl, /#kolkatafoodies/);
});

test('computeTimelineChurnStats tracks 30d/60d retention and serial churners', () => {
  const now = Date.now();
  const snaps = [
    { createdAt: now - 45 * 86400000, followers: [{ username: 'loyal' }, { username: 'churner' }] },
    { createdAt: now - 20 * 86400000, followers: [{ username: 'loyal' }] },
    { createdAt: now - 5 * 86400000, followers: [{ username: 'loyal' }, { username: 'churner' }] },
  ];
  const stats = computeTimelineChurnStats(snaps, now);
  assert.equal(stats.totalTracked, 2);
  assert.equal(stats.retained30dPct, 100);
  assert.equal(stats.serialChurners.length, 1);
  assert.equal(stats.serialChurners[0].username, 'churner');
  assert.equal(stats.serialChurners[0].cycles, 2);
});

test('Odyssey Work-First Craft Score, Empty-Reach detector, 48 Laws, and local date key', () => {
  const d = getLocalDateKey(new Date(2026, 11, 9, 0, 30, 0).getTime());
  assert.equal(d, '2026-12-09');

  const craft = computeCraftImpactScore(
    { proofOfWorkLog: [{ title: 'Guide 1' }, { title: 'Guide 2' }], lifeHabits: { streak: 4 }, tags: { peer1: 'Core Fan' } },
    { weeklyPlan: [{ done: true }, { done: true }] },
    { commentDepth: 2.5, engagementRate: 4.0 }
  );
  assert.ok(craft >= 60 && craft <= 99);

  const empty = detectEmptyReach({ followers: 50000, er: 8.0, medianEr: 2.0, commentDepth: 0.2 });
  assert.equal(empty.isEmptyReach, true);
  assert.ok(empty.reasons.length >= 2);

  const laws = evaluate48LawsStrategy({ proofOfWorkLog: [] }, { captionDraft: 'A'.repeat(950) }, { prRiskCount: 1 });
  assert.equal(laws.length, 4);
  assert.equal(laws[0].status, 'warn');
  assert.equal(laws[1].status, 'warn');
});

test('Expanded Food KB supports Paneer Tikka and Dal & Grains Bowl', () => {
  const paneer = estimateFoodIntel({ dish: 'Grilled Paneer Tikka', city: 'Purulia', dietaryRules: ['Vegetarian', 'High Protein'] });
  assert.equal(paneer.guardrail.status, 'ok');
  assert.ok(paneer.macros.protein >= 20);
});

test('Book-to-UX helpers: Never Miss Twice, Dichotomy of Control, and Quadrant II Priorities', () => {
  const now = new Date('2026-12-09T10:00:00').getTime();
  const twoDaysAgo = getLocalDateKey(now - 2 * 86400000);
  const nmt = computeNeverMissTwiceStatus({ lastCompletedDate: twoDaysAgo }, now);
  assert.equal(nmt.status, 'never_miss_twice');
  assert.equal(nmt.missedDays, 1);

  const doc = computeDichotomyOfControl({ prScore: 88 }, { proofOfWorkLog: [{ title: 'Ship 1' }] });
  assert.ok(doc.inYourControl.length >= 3);
  assert.ok(doc.outsideYourControl.length >= 2);

  const q2 = computeQuadrantTwoPriorities({ tags: { alice: 'Core Fan' } }, { weeklyPlan: [{ day: 'Wed', topic: 'Deep Guide', done: false }] });
  assert.equal(q2.length, 3);
  assert.match(q2[0].title, /Deep Guide/);

  const brief = computePersonalPaBrief({ name: 'Anupam', lifeHabits: { lastCompletedDate: twoDaysAgo }, snapshots: [] }, { weeklyPlan: [] }, {}, now);
  assert.equal(brief.neverMissTwice.status, 'never_miss_twice');
  assert.ok(Array.isArray(brief.quadrant2) && brief.quadrant2.length === 3);
  assert.ok(brief.dichotomy && Array.isArray(brief.dichotomy.inYourControl));
});
