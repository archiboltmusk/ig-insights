import test from 'node:test';
import assert from 'node:assert/strict';

import { TRUTH_PERSONAS, stripJargon, deliverBrutalTruth, getDayOneChecklist } from '../src/truth_engine.js';
import { evaluateSignalValue } from '../src/signal_firewall.js';
import { normalizeState, sanitizeBackupState } from '../src/storage.js';
import { applyStatePatch } from '../src/state_patch.js';
import '../content/raga_engine.js';

const ragaEngine = globalThis.__odysseyRaga;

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
