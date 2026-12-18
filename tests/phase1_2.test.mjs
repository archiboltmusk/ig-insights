import test from 'node:test';
import assert from 'node:assert/strict';

import '../content/odyssey_core.js';
import { applyStatePatch } from '../src/state_patch.js';
import { normalizeState, updateState, clearAllState } from '../src/storage.js';

const odysseyCore = globalThis.__odysseyCore;

function makeMemoryStorage() {
  const store = new Map();
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
  };
}

test('Phase 1: applyStatePatch syncSnapshotUser handles follow, unfollow, and follow_back', () => {
  const state = normalizeState({
    accounts: [{
      id: 'default',
      name: 'Main',
      snapshots: [{ id: 's1', createdAt: 1000, followers: [], following: [{ username: 'alice' }] }],
      tags: { alice: 'Unfollow' },
      prFlags: { alice: 'risk' },
      followedAt: { alice: 900 },
    }],
    activeAccountId: 'default',
  });

  const now = new Date('2026-12-09T10:00:00Z').getTime();
  const resAdd = applyStatePatch(state, { op: 'syncSnapshotUser', username: '@Bob', opts: { addFollowing: true } }, now);
  assert.equal(resAdd.changed, true);
  assert.equal(resAdd.result.synced, true);
  assert.ok(state.accounts[0].snapshots[0].following.some((u) => u.username === 'bob'));

  const resUnf = applyStatePatch(state, { op: 'syncSnapshotUser', username: 'alice', opts: { removeFollowing: true } }, now);
  assert.equal(resUnf.changed, true);
  assert.equal(state.accounts[0].snapshots[0].following.some((u) => u.username === 'alice'), false);
  assert.ok(state.accounts[0].doneUnfollowed.includes('alice'));
  assert.equal(state.accounts[0].tags.alice, undefined);
  assert.equal(state.accounts[0].prFlags.alice, undefined);
  assert.equal(state.accounts[0].followedAt.alice, undefined);
  assert.ok(state.accounts[0].unfollowPaceLog.length >= 1);

  const resBack = applyStatePatch(state, { op: 'syncSnapshotUser', username: 'bob', opts: { addFollower: true } }, now);
  assert.equal(resBack.changed, true);
  assert.ok(state.accounts[0].snapshots[0].followers.some((u) => u.username === 'bob'));
});

test('Phase 1: applyStatePatch upsertModalUsers never deletes existing users and commitFollowersDiff records unfollowers', () => {
  const state = normalizeState({
    accounts: [{
      id: 'default',
      name: 'Main',
      snapshots: [{
        id: 's1',
        createdAt: 1000,
        followers: [{ username: 'alice' }, { username: 'bob' }],
        following: [{ username: 'carol' }],
      }],
    }],
    activeAccountId: 'default',
  });

  const upsert = applyStatePatch(state, {
    op: 'upsertModalUsers',
    role: 'followers',
    users: [{ username: 'bob' }, { username: 'dave' }],
  }, 2000);
  assert.equal(upsert.changed, true);
  assert.equal(upsert.result.added, 1);
  assert.deepEqual(
    state.accounts[0].snapshots[0].followers.map((u) => u.username).sort(),
    ['alice', 'bob', 'dave'],
  );

  const diff = applyStatePatch(state, {
    op: 'commitFollowersDiff',
    followers: [{ username: 'bob' }, { username: 'dave' }],
    missingUsernames: ['alice'],
  }, 3000);
  assert.equal(diff.changed, true);
  assert.equal(diff.result.unfollowersCount, 1);
  assert.equal(state.accounts[0].snapshots.length, 2);
  assert.equal(state.accounts[0].liveEvents[0].type, 'spot_unfollower');
  assert.equal(state.accounts[0].liveEvents[0].username, 'alice');
});

test('Phase 1: serialized updateState + applyStatePatch preserves all concurrent mutations without races', async () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = makeMemoryStorage();
  try {
    await clearAllState();
    const ops = Array.from({ length: 10 }, (_, i) => updateState((draft) => {
      const out = applyStatePatch(draft, {
        op: 'mergeAccountMap',
        mapKey: 'followedAt',
        set: { [`user_${i}`]: 1000 + i },
      }, 2000 + i);
      return out.changed;
    }));
    const results = await Promise.all(ops);
    const finalState = results[results.length - 1];
    for (let i = 0; i < 10; i += 1) {
      assert.equal(finalState.accounts[0].followedAt[`user_${i}`], 1000 + i);
    }
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('Phase 2A: extractUnfollowDialogTarget resolves modal unfollow target accurately over fallback handle', () => {
  assert.equal(
    odysseyCore.extractUnfollowDialogTarget({
      dialogText: 'If you change your mind, you will have to request to follow @target_creator again. Unfollow',
      fallbackHandle: 'my_own_handle',
    }),
    'target_creator',
  );

  assert.equal(
    odysseyCore.extractUnfollowDialogTarget({
      dialogText: 'Unfollow?',
      links: ['/explore/', '/modal_link_user/'],
      fallbackHandle: 'my_own_handle',
    }),
    'modal_link_user',
  );

  assert.equal(
    odysseyCore.extractUnfollowDialogTarget({
      dialogText: 'Unfollow?',
      imgAlts: ["avatar_user's profile picture"],
      fallbackHandle: 'my_own_handle',
    }),
    'avatar_user',
  );

  assert.equal(
    odysseyCore.extractUnfollowDialogTarget({
      dialogText: 'Unfollow?',
      pendingModalHandle: '@stashed_row_user',
      fallbackHandle: 'my_own_handle',
    }),
    'stashed_row_user',
  );
});

test('Phase 2B: evaluateCompleteScanGuard blocks partial scans and permits complete reconciled scans', () => {
  const incompleteScroll = odysseyCore.evaluateCompleteScanGuard({
    capturedCount: 95,
    expectedHeaderCount: 100,
    snapshotCount: 100,
    reachedScrollEnd: false,
  });
  assert.equal(incompleteScroll.allowDestructiveDiff, false);
  assert.equal(incompleteScroll.reason, 'scroll_incomplete');

  const countMismatch = odysseyCore.evaluateCompleteScanGuard({
    capturedCount: 60,
    expectedHeaderCount: 120,
    snapshotCount: 70,
    reachedScrollEnd: true,
  });
  assert.equal(countMismatch.allowDestructiveDiff, false);
  assert.equal(countMismatch.reason, 'count_mismatch');

  const completeScan = odysseyCore.evaluateCompleteScanGuard({
    capturedCount: 94,
    expectedHeaderCount: 100,
    snapshotCount: 102,
    reachedScrollEnd: true,
  });
  assert.equal(completeScan.allowDestructiveDiff, true);
  assert.equal(completeScan.reason, 'ok');
});

test('Phase 3: commitFollowingDiff, setProfileTag, toggleMuteProfile, toggleSavedProfile, and ownMonitor liveEvents', () => {
  const state = normalizeState({
    accounts: [{
      id: 'default',
      name: 'Main',
      platform: 'instagram',
      ownMonitor: { followers: 100, following: 50, updatedAt: 1000 },
      snapshots: [{
        id: 's1',
        createdAt: 1000,
        followers: [{ username: 'fan1' }],
        following: [{ username: 'alice' }, { username: 'bob' }],
      }],
      tags: { bob: 'Unfollow' },
      followedAt: { bob: 500 },
    }],
    activeAccountId: 'default',
  });

  const mon = applyStatePatch(state, { platform: 'instagram', ownMonitor: { followers: 104, following: 50 } }, 2000);
  assert.equal(mon.changed, true);
  assert.equal(state.accounts[0].liveEvents[0].type, 'own_follower_gain');
  assert.equal(state.accounts[0].liveEvents[0].username, '+4 followers');

  const fgDiff = applyStatePatch(state, {
    op: 'commitFollowingDiff',
    following: [{ username: 'alice' }],
    missingUsernames: ['bob'],
  }, 3000);
  assert.equal(fgDiff.changed, true);
  assert.equal(fgDiff.result.unfollowedCount, 1);
  assert.ok(state.accounts[0].doneUnfollowed.includes('bob'));
  assert.equal(state.accounts[0].tags.bob, undefined);
  assert.equal(state.accounts[0].followedAt.bob, undefined);

  applyStatePatch(state, { op: 'setProfileTag', username: 'carol', tag: 'PR Risk' }, 4000);
  assert.equal(state.accounts[0].tags.carol, 'PR Risk');
  assert.ok(state.accounts[0].prFlags.carol);

  applyStatePatch(state, { op: 'toggleMuteProfile', username: 'dave' }, 5000);
  assert.equal(state.accounts[0].tags.dave, 'Muted');
  assert.ok(state.accounts[0].mutedProfiles.dave);

  const saved1 = applyStatePatch(state, { op: 'toggleSavedProfile', username: 'erin', profile: { followers: 500 } }, 6000);
  assert.equal(saved1.result.saved, true);
  assert.equal(state.accounts[0].savedProfiles.length, 1);
  const saved2 = applyStatePatch(state, { op: 'toggleSavedProfile', username: 'erin' }, 7000);
  assert.equal(saved2.result.saved, false);
  assert.equal(state.accounts[0].savedProfiles.length, 0);
});

test('Phase 3: computeSnapshotDrift detects header vs snapshot drift cleanly', () => {
  const noDrift = odysseyCore.computeSnapshotDrift({
    headerFollowers: 101,
    headerFollowing: 51,
    snapshotFollowers: 100,
    snapshotFollowing: 50,
  });
  assert.equal(noDrift.hasDrift, false);

  const withDrift = odysseyCore.computeSnapshotDrift({
    headerFollowers: 108,
    headerFollowing: 45,
    snapshotFollowers: 100,
    snapshotFollowing: 50,
  });
  assert.equal(withDrift.hasDrift, true);
  assert.equal(withDrift.followersDelta, 8);
  assert.equal(withDrift.followingDelta, -5);
});

test('Post-Follow Upgrades: followPaceLog, followedBackInDays, wasMuted, and follow_back liveEvents', () => {
  const now = new Date('2026-12-16T10:00:00Z').getTime();
  const threeDaysAgo = now - 3 * 86400000;
  const state = normalizeState({
    accounts: [{
      id: 'default',
      name: 'Main',
      snapshots: [{ id: 's1', createdAt: 1000, followers: [], following: [] }],
      followedAt: { carol: threeDaysAgo },
      mutedProfiles: { carol: threeDaysAgo },
    }],
    activeAccountId: 'default',
  });

  const resFollow = applyStatePatch(state, {
    op: 'syncSnapshotUser',
    username: 'dave',
    opts: { addFollowing: true },
  }, now);
  assert.equal(resFollow.changed, true);
  assert.equal(state.accounts[0].followPaceLog.length, 1);
  assert.equal(state.accounts[0].liveEvents[0].type, 'new_following');
  assert.equal(state.accounts[0].liveEvents[0].username, 'dave');

  const resBack = applyStatePatch(state, {
    op: 'syncSnapshotUser',
    username: 'carol',
    opts: { addFollower: true },
  }, now);
  assert.equal(resBack.changed, true);
  assert.equal(resBack.result.followedBackInDays, 3);
  assert.equal(resBack.result.wasMuted, true);
  assert.equal(state.accounts[0].followedAt.carol, undefined);
  assert.equal(state.accounts[0].liveEvents[0].type, 'follow_back');
  assert.equal(state.accounts[0].liveEvents[0].username, 'carol');
  assert.equal(state.accounts[0].liveEvents[0].followedBackInDays, 3);
  assert.equal(state.accounts[0].liveEvents[0].wasMuted, true);
});
