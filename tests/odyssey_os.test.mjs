import test from 'node:test';
import assert from 'node:assert/strict';

import { TRUTH_PERSONAS, stripJargon, deliverBrutalTruth, getDayOneChecklist } from '../src/truth_engine.js';
import { evaluateSignalValue } from '../src/signal_firewall.js';
import { normalizeState, sanitizeBackupState } from '../src/storage.js';
import { applyStatePatch } from '../src/state_patch.js';
import '../content/raga_engine.js';
import '../content/odyssey_core.js';

const ragaEngine = globalThis.__odysseyRaga;
const odysseyCore = globalThis.__odysseyCore;

test('stripJargon translates social metric jargon into plain human language', () => {
  const input = 'Low ER with PR Risk and Dead Weight from Inbound Fans.';
  const out = stripJargon(input);
  assert.match(out, /real attention/i);
  assert.match(out, /reputation cost/i);
  assert.match(out, /silent noise/i);
  assert.match(out, /people who follow you first/i);
});

test('deliverBrutalTruth supports eddie, hank, and stoic personas', () => {
  assert.ok(TRUTH_PERSONAS.eddie && TRUTH_PERSONAS.hank && TRUTH_PERSONAS.stoic);
  const eddie = deliverBrutalTruth('not_following_back', 'eddie', { count: 12 });
  const hank = deliverBrutalTruth('not_following_back', 'hank', { count: 12 });
  const stoic = deliverBrutalTruth('not_following_back', 'stoic', { count: 12 });
  assert.match(eddie, /12/);
  assert.match(hank, /12/);
  assert.match(stoic, /Attention/i);
});

test('getDayOneChecklist returns 3 immediate Day-1 steps with progress', () => {
  const steps = getDayOneChecklist(
    { snapshots: [{ createdAt: 1 }], doneUnfollowed: ['a', 'b'], proofOfWorkLog: [] },
    { desktopPrefs: { hideReels: true } }
  );
  assert.equal(steps.length, 3);
  assert.equal(steps[0].done, false);
  assert.equal(steps[0].progress, '2/5');
  assert.equal(steps[1].done, true);
  assert.equal(steps[1].progress, 'Locked');
  assert.equal(steps[2].done, false);
});

test('evaluateSignalValue respects allowlist, blocklist, and offline patterns', () => {
  const allow = evaluateSignalValue({
    username: 'dr_smith',
    bioText: 'Celebrity news',
    allowlist: ['dr_smith'],
  });
  assert.equal(allow.blocked, false);

  const customBlock = evaluateSignalValue({
    username: 'noise_page',
    blocklist: ['noise_page'],
  });
  assert.equal(customBlock.blocked, true);
  assert.equal(customBlock.source, 'user');

  const offline = evaluateSignalValue({
    username: 'daily_gossip_hq',
    bioText: 'Breaking celebrity news & paparazzi updates',
  });
  assert.equal(offline.blocked, true);
  assert.equal(offline.category, 'celebrity');

  const clean = evaluateSignalValue({
    username: 'anupam_craft',
    bioText: 'Building medical tools and practicing classical music.',
  });
  assert.equal(clean.blocked, false);
});

test('Prahar Raga maps all 6 time-of-day windows and returns contextual wisdom', () => {
  assert.equal(ragaEngine.getPraharRaga(5).id, 'bhairav');
  assert.equal(ragaEngine.getPraharRaga(9).id, 'ahir_bhairav');
  assert.equal(ragaEngine.getPraharRaga(14).id, 'bhimpalasi');
  assert.equal(ragaEngine.getPraharRaga(17).id, 'yaman');
  assert.equal(ragaEngine.getPraharRaga(21).id, 'darbari');
  assert.equal(ragaEngine.getPraharRaga(1).id, 'malkauns');
  assert.equal(ragaEngine.getPraharRaga(9, 'yaman').id, 'yaman');
  assert.equal(ragaEngine.setRagaVolume(0.25), 0.25);
  assert.equal(ragaEngine.getRagaState(9, 'yaman').raga.id, 'yaman');

  const wisdom = ragaEngine.getContextualWisdom('vanity', 0);
  assert.ok(wisdom.source && wisdom.line);
});

test('normalizeState and sanitizeBackupState handle odysseyPrefs and redact API keys', () => {
  const state = normalizeState({
    odysseyPrefs: {
      truthPersona: 'hank',
      jargonFree: true,
      signalFirewall: true,
      ragaVolume: 0.3,
      ragaMode: 'drone',
      ragaOverride: 'yaman',
      tmdbApiKey: 'secret-tmdb-key',
      customDirectoryUrl: 'https://example.com/dir',
      customDirectoryKey: 'secret-dir-key',
      signalAllowlist: ['friend1'],
    },
  });
  assert.equal(state.odysseyPrefs.truthPersona, 'hank');
  assert.equal(state.odysseyPrefs.ragaVolume, 0.3);
  assert.equal(state.odysseyPrefs.ragaMode, 'drone');
  assert.equal(state.odysseyPrefs.ragaOverride, 'yaman');
  assert.equal(state.odysseyPrefs.tmdbApiKey, 'secret-tmdb-key');

  const backup = sanitizeBackupState(state);
  assert.equal(backup.odysseyPrefs.tmdbApiKey, '');
  assert.equal(backup.odysseyPrefs.customDirectoryKey, '');
  assert.equal(backup.odysseyPrefs.customDirectoryUrl, 'https://example.com/dir');
  assert.deepEqual(backup.odysseyPrefs.signalAllowlist, ['friend1']);
});

test('applyStatePatch logProofOfWork records work and marks create habit', () => {
  const draft = normalizeState({});
  const now = new Date('2026-12-09T10:00:00Z').getTime();
  const outcome = applyStatePatch(draft, {
    op: 'logProofOfWork',
    title: 'Shipped Odyssey OS upgrade',
    category: 'craft',
    date: '2026-12-09',
  }, now);

  assert.equal(outcome.changed, true);
  assert.equal(outcome.result.total, 1);
  assert.equal(draft.accounts[0].proofOfWorkLog[0].title, 'Shipped Odyssey OS upgrade');
  assert.ok(draft.accounts[0].lifeHabits.completed.includes('create'));
});

test('deliverBrutalTruth covers late_night_scroll and zero_output_day triggers', () => {
  const late = deliverBrutalTruth('late_night_scroll', 'eddie');
  const zero = deliverBrutalTruth('zero_output_day', 'hank');
  assert.ok(late.length > 10);
  assert.ok(zero.length > 10);
});

test('auditCaptionForReach and stripSlopFromCaption catch and clean AI slop & bait', () => {
  const dirty = "Let's dive in to this game-changer!\nComment YES and link in bio for more.";
  const audit = odysseyCore.auditCaptionForReach(dirty);
  assert.ok(audit.slopHits.length >= 2);
  assert.ok(audit.baitHits.length >= 2);
  assert.equal(audit.grade, 'D');

  const cleaned = odysseyCore.stripSlopFromCaption(dirty);
  assert.doesNotMatch(cleaned, /game-changer/i);
  assert.doesNotMatch(cleaned, /let's dive in/i);
});

test('analyzeContractClauses flags perpetuity, exclusivity, and whitelisting with counter-offer', () => {
  const brief = 'Brand requests worldwide perpetual usage rights, 90 days whitelisting, category exclusivity, and Net-90 payment.';
  const res = odysseyCore.analyzeContractClauses(brief, 'eddie');
  assert.equal(res.riskLevel, 'CRITICAL');
  assert.ok(res.recommendedMultiplier >= 3.0);
  assert.ok(res.flags.length >= 4);
  assert.match(res.counterOfferDm, /Net-15/i);
});

test('computeLeveragePricing scales ask and floor with whitelisting, exclusivity, and perpetuity', () => {
  const base = odysseyCore.computeLeveragePricing({ followers: 20000, er: 3.5, avgViews: 10000 });
  const taxed = odysseyCore.computeLeveragePricing({
    followers: 20000,
    er: 3.5,
    avgViews: 10000,
    whitelistingDays: 30,
    exclusivityMonths: 3,
    perpetual: true,
  });
  assert.ok(taxed.totalAsk > base.totalAsk);
  assert.equal(taxed.floorWalkAway, Math.round(taxed.totalAsk * 0.8));
});

test('generateContextDmReplies adapts to gifted offers and rate inquiries', () => {
  const gifted = odysseyCore.generateContextDmReplies({ lastIncoming: 'Would you do a gifted collab for exposure?', persona: 'hank' });
  assert.equal(gifted.length, 3);
  assert.match(gifted[0].text, /rate card/i);

  const rate = odysseyCore.generateContextDmReplies({ lastIncoming: 'What is your pricing for 1 Reel?', persona: 'eddie' });
  assert.equal(rate.length, 3);
  assert.match(rate[0].text, /scope/i);
});

test('buildCrossPlatformArbitrage generates IG, X, LinkedIn, and YouTube Shorts formats', () => {
  const out = odysseyCore.buildCrossPlatformArbitrage('Stop chasing vanity metrics and ship daily.');
  assert.match(out, /\[IG Carousel \/ Reel\]/);
  assert.match(out, /\[X Thread Opener\]/);
  assert.match(out, /\[LinkedIn Insight\]/);
  assert.match(out, /\[YouTube Shorts 2s Hook\]/);
});

test('evaluateZeroContextMutual flags stranger mutuals and clears when context exists', () => {
  const stranger = odysseyCore.evaluateZeroContextMutual({
    username: 'random_stranger',
    isMutual: true,
    bioText: 'Cafe vibes and sunsets',
  });
  assert.equal(stranger.isZeroContext, true);
  assert.match(stranger.reason, /0 DMs/);

  const withReason = odysseyCore.evaluateZeroContextMutual({
    username: 'random_stranger',
    isMutual: true,
    followReasons: { random_stranger: 'Met at conference' },
  });
  assert.equal(withReason.isZeroContext, false);

  const whitelisted = odysseyCore.evaluateZeroContextMutual({
    username: 'random_stranger',
    isMutual: true,
    whitelist: ['random_stranger'],
  });
  assert.equal(whitelisted.isZeroContext, false);
});

test('evaluateSignalValue offNicheFilter flags personal diary accounts and allows niche craft', () => {
  const offNiche = odysseyCore.evaluateSignalValue({
    username: 'acreamymoonx',
    bioText: 'Farhaaa swan emoji cafe photos',
    offNicheFilter: true,
  });
  assert.equal(offNiche.blocked, true);
  assert.equal(offNiche.category, 'off_niche');

  const craft = odysseyCore.evaluateSignalValue({
    username: 'dr_craft',
    bioText: 'Medical resident building open-source software',
    offNicheFilter: true,
  });
  assert.equal(craft.blocked, false);
});

test('applyOnboardingMode returns tailored prefs and life preset for calm and student modes', () => {
  const calm = odysseyCore.applyOnboardingMode('calm', 'coffee, photography');
  assert.equal(calm.odysseyPrefsPatch.onboardingDone, true);
  assert.equal(calm.odysseyPrefsPatch.userMode, 'calm');
  assert.equal(calm.desktopPrefsPatch.hideReels, true);
  assert.deepEqual(calm.odysseyPrefsPatch.nicheKeywords, ['coffee', 'photography']);
  assert.ok(odysseyCore.LIFE_HABIT_PRESETS[calm.lifePreset].length >= 4);

  const student = odysseyCore.applyOnboardingMode('student', []);
  assert.equal(student.lifePreset, 'student');
  assert.equal(student.desktopPrefsPatch.zenMode, true);
});

test('detectDmScamSignals flags fake Meta support and account takeover lures', () => {
  const phish = odysseyCore.detectDmScamSignals('Urgent from Meta Support: your account will be disabled for copyright infringement.');
  assert.equal(phish.flagged, true);
  assert.equal(phish.riskLevel, 'CRITICAL');

  const clean = odysseyCore.detectDmScamSignals('Hey! Loved your latest post, are you free to collaborate next week?');
  assert.equal(clean.flagged, false);
});

test('computeReachBaselineStatus distinguishes surge, normal variance, and throttle', () => {
  const recent = [{ likes: 100, comments: 5 }, { likes: 120, comments: 5 }, { likes: 110, comments: 5 }];
  const surge = odysseyCore.computeReachBaselineStatus(250, 10, recent);
  assert.equal(surge.status, 'SURGE');

  const throttled = odysseyCore.computeReachBaselineStatus(20, 1, recent);
  assert.equal(throttled.status, 'THROTTLED');

  const normal = odysseyCore.computeReachBaselineStatus(115, 5, recent);
  assert.equal(normal.status, 'NORMAL');
});

test('buildResetHudPatch restores creatorDrawer, clears zappedSelectors, and sets balanced density', () => {
  const patch = odysseyCore.buildResetHudPatch();
  assert.equal(patch.desktopPrefsPatch.creatorDrawer, true);
  assert.deepEqual(patch.desktopPrefsPatch.zappedSelectors, []);
  assert.equal(patch.odysseyPrefsPatch.uiDensity, 'balanced');
});
