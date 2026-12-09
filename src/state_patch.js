import { getLocalDateKey } from './pa.js';

function getLatestSnapshot(acc) {
  acc.snapshots = Array.isArray(acc.snapshots) ? acc.snapshots : [];
  if (acc.snapshots.length === 0) return null;
  return [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
}

function ensureLatestSnapshot(acc, now) {
  let latest = getLatestSnapshot(acc);
  if (!latest) {
    latest = {
      id: `live-${now}`,
      label: 'Live Snapshot',
      createdAt: now,
      followers: [],
      following: [],
    };
    acc.snapshots.push(latest);
  }
  latest.followers = Array.isArray(latest.followers) ? latest.followers : [];
  latest.following = Array.isArray(latest.following) ? latest.following : [];
  return latest;
}

function normalizeHandle(raw) {
  return String(raw || '').trim().replace(/^@/, '').toLowerCase();
}

const SAFE_ACCOUNT_MAPS = new Set([
  'tags',
  'notes',
  'creatorDeals',
  'followUps',
  'requestedProfiles',
  'profileHistory',
  'commentQuality',
  'dmNeedsReply',
  'vibeTimers',
  'lastPostInfo',
  'verifiedDocs',
  'followedAt',
  'followReasons',
  'offHoursFollows',
  'prFlags',
  'prReviewFlags',
  'prAutoFlags',
  'autoTaggedUnfollow',
  'mutedProfiles',
  'legacyCleared',
  'gridRiskCache',
  'lastInteractionAt',
]);

/**
 * Applies a serialized state patch onto a mutable state draft inside `updateState`.
 * Returns `false` if no changes were made (so storage write is skipped), or `true`
 * (or an object `{ changed, result }` handled by caller) when state was modified.
 */
export function applyStatePatch(draft, patch, now = Date.now()) {
  if (!draft || !patch || typeof patch !== 'object') return { changed: false, result: null };

  const accs = Array.isArray(draft.accounts) ? draft.accounts : [];
  const target = (patch.accountId && accs.find((a) => a.id === patch.accountId))
    || (patch.platform && accs.find((a) => a.platform === patch.platform))
    || accs.find((a) => a.id === draft.activeAccountId)
    || accs[0];

  if (!target) return { changed: false, result: null };

  let changed = false;
  let result = null;

  // Legacy/existing direct patch fields
  if (patch.ownMonitor && (target.platform === patch.platform || accs.length === 1)) {
    const prevFollowers = target.ownMonitor?.followers;
    const nextFollowers = patch.ownMonitor?.followers;
    if (prevFollowers !== null && prevFollowers !== undefined && nextFollowers !== null && nextFollowers !== undefined && nextFollowers !== prevFollowers) {
      const diff = nextFollowers - prevFollowers;
      target.liveEvents = [
        { type: diff > 0 ? 'own_follower_gain' : 'own_follower_drop', username: `${diff > 0 ? '+' : ''}${diff} followers`, at: now },
        ...(Array.isArray(target.liveEvents) ? target.liveEvents : []),
      ].slice(0, 50);
    }
    target.ownMonitor = { ...(target.ownMonitor || {}), ...patch.ownMonitor, updatedAt: now };
    changed = true;
  }
  if (patch.lastMonitoredAt) {
    target.lastMonitoredAt = Number(patch.lastMonitoredAt) || now;
    changed = true;
  }
  if (patch.proofOfWork && typeof patch.proofOfWork === 'object') {
    target.proofOfWorkLog = Array.isArray(target.proofOfWorkLog) ? target.proofOfWorkLog : [];
    target.proofOfWorkLog.unshift({ ...patch.proofOfWork, at: now });
    target.proofOfWorkLog = target.proofOfWorkLog.slice(0, 100);
    changed = true;
  }
  if (patch.wellnessCheck && typeof patch.wellnessCheck === 'string') {
    const today = getLocalDateKey(now);
    const wl = target.wellnessLog && target.wellnessLog.date === today
      ? target.wellnessLog
      : { date: today, completed: [] };
    if (!wl.completed.includes(patch.wellnessCheck)) {
      wl.completed.push(patch.wellnessCheck);
      changed = true;
    }
    target.wellnessLog = wl;
  }

  // Root-level field updates
  if (patch.rootFields && typeof patch.rootFields === 'object') {
    for (const [k, v] of Object.entries(patch.rootFields)) {
      if (k === 'pendingCheckUser') {
        draft.pendingCheckUser = typeof v === 'string' ? v : '';
        changed = true;
      }
    }
  }

  // Structured serialized operations
  switch (patch.op) {
    case 'syncSnapshotUser': {
      const username = normalizeHandle(patch.username);
      if (!username) break;
      const opts = patch.opts && typeof patch.opts === 'object' ? patch.opts : {};
      const latest = ensureLatestSnapshot(target, now);
      const entry = {
        username,
        href: `https://www.instagram.com/${encodeURIComponent(username)}/`,
        timestamp: Math.floor(now / 1000),
      };
      let opChanged = false;

      if (opts.addFollowing && !latest.following.some((u) => u.username === username)) {
        latest.following.unshift(entry);
        target.liveEvents = [{ type: 'new_following', username, at: now }, ...(Array.isArray(target.liveEvents) ? target.liveEvents : [])].slice(0, 50);
        opChanged = true;
      }

      if (opts.removeFollowing) {
        const before = latest.following.length;
        latest.following = latest.following.filter((u) => u.username !== username);
        if (latest.following.length !== before) {
          target.liveEvents = [{ type: 'unfollow', username, at: now }, ...(Array.isArray(target.liveEvents) ? target.liveEvents : [])].slice(0, 50);
          opChanged = true;
        }
        target.doneUnfollowed = Array.isArray(target.doneUnfollowed) ? target.doneUnfollowed : [];
        if (!target.doneUnfollowed.includes(username)) {
          target.doneUnfollowed.push(username);
          opChanged = true;
        }
        if (target.tags?.[username] === 'Unfollow') {
          delete target.tags[username];
          opChanged = true;
        }
        if (target.prFlags?.[username]) {
          delete target.prFlags[username];
          opChanged = true;
        }
        if (target.followedAt?.[username]) {
          delete target.followedAt[username];
          opChanged = true;
        }
        target.unfollowPaceLog = (Array.isArray(target.unfollowPaceLog) ? target.unfollowPaceLog : []).filter((t) => now - t <= 86400000);
        target.unfollowPaceLog.push(now);
        const todayKey = getLocalDateKey(now);
        draft.activityLog = draft.activityLog || {};
        draft.activityLog[todayKey] = (Number(draft.activityLog[todayKey]) || 0) + 1;
        opChanged = true;
      }

      if (opts.addFollower && !latest.followers.some((u) => u.username === username)) {
        latest.followers.unshift(entry);
        target.liveEvents = [{ type: 'follow_back', username, at: now }, ...(Array.isArray(target.liveEvents) ? target.liveEvents : [])].slice(0, 50);
        opChanged = true;
      }

      if (opChanged) {
        target.liveSyncChanges = (target.liveSyncChanges || 0) + 1;
        changed = true;
      }
      result = { synced: opChanged, username };
      break;
    }

    case 'togglePurgeProfile': {
      const username = normalizeHandle(patch.username);
      if (!username) break;
      target.tags = target.tags || {};
      target.mutedProfiles = target.mutedProfiles || {};
      const alreadyPurged = target.tags[username] === 'Unfollow' && Boolean(target.mutedProfiles[username]);
      if (alreadyPurged) {
        delete target.tags[username];
        delete target.mutedProfiles[username];
      } else {
        target.tags[username] = 'Unfollow';
        target.mutedProfiles[username] = now;
      }
      changed = true;
      result = { purged: !alreadyPurged, username };
      break;
    }

    case 'cacheAvatars': {
      const entries = Array.isArray(patch.entries) ? patch.entries : [];
      if (entries.length === 0) break;
      target.avatars = target.avatars || {};
      let avChanged = false;
      for (const pair of entries) {
        const u = normalizeHandle(pair?.[0]);
        const url = String(pair?.[1] || '').trim();
        if (!u || !url || !/^https?:\/\//i.test(url)) continue;
        const existing = target.avatars[u];
        if (!existing || existing.url !== url || (now - (existing.updatedAt || 0) > 6 * 3600 * 1000)) {
          target.avatars[u] = { url, updatedAt: now };
          avChanged = true;
        }
      }
      if (avChanged) {
        const keys = Object.keys(target.avatars);
        if (keys.length > 600) {
          keys.sort((a, b) => (target.avatars[a]?.updatedAt || 0) - (target.avatars[b]?.updatedAt || 0));
          for (const oldKey of keys.slice(0, keys.length - 600)) {
            delete target.avatars[oldKey];
          }
        }
        changed = true;
      }
      break;
    }

    case 'markLifeProgress': {
      const todayKey = getLocalDateKey(now);
      if (patch.habit) {
        const lh = target.lifeHabits || {};
        const completed = lh.date === todayKey && Array.isArray(lh.completed) ? [...lh.completed] : [];
        if (!completed.includes(patch.habit)) {
          completed.push(patch.habit);
          target.lifeHabits = { ...lh, date: todayKey, completed };
          changed = true;
        }
      }
      if (patch.mission !== null && patch.mission !== undefined && Number.isFinite(Number(patch.mission))) {
        const mNum = Number(patch.mission);
        const dm = target.dailyMissions || {};
        const completedM = dm.date === todayKey && Array.isArray(dm.completed) ? [...dm.completed] : [];
        if (!completedM.includes(mNum)) {
          completedM.push(mNum);
          target.dailyMissions = { date: todayKey, completed: completedM };
          changed = true;
        }
      }
      break;
    }

    case 'upsertProfileHistory': {
      const username = normalizeHandle(patch.username);
      if (!username || !patch.entry || typeof patch.entry !== 'object') break;
      target.profileHistory = target.profileHistory || {};
      target.profileHistory[username] = { ...patch.entry, updatedAt: now };
      const keys = Object.keys(target.profileHistory);
      if (keys.length > 200) {
        keys.sort((a, b) => (target.profileHistory[a]?.updatedAt || 0) - (target.profileHistory[b]?.updatedAt || 0));
        for (const oldKey of keys.slice(0, keys.length - 200)) {
          delete target.profileHistory[oldKey];
        }
      }
      changed = true;
      break;
    }

    case 'recordStoryViewers': {
      const usernames = Array.isArray(patch.usernames) ? patch.usernames : [];
      if (usernames.length === 0) break;
      target.lastInteractionAt = target.lastInteractionAt || {};
      let svChanged = false;
      for (const rawU of usernames) {
        const u = normalizeHandle(rawU);
        if (!u) continue;
        if (!target.lastInteractionAt[u] || now - target.lastInteractionAt[u] > 6 * 3600 * 1000) {
          target.lastInteractionAt[u] = now;
          svChanged = true;
        }
      }
      if (svChanged) changed = true;
      break;
    }

    case 'setGuidedCleanupQueue': {
      if (Array.isArray(patch.queue) && patch.queue.length > 0) {
        target.guidedCleanupQueue = patch.queue.map(normalizeHandle).filter(Boolean).slice(0, 100);
        changed = true;
      } else if (target.guidedCleanupQueue) {
        delete target.guidedCleanupQueue;
        changed = true;
      }
      break;
    }

    case 'whitelistAndClearUnfollow': {
      const username = normalizeHandle(patch.username);
      if (!username) break;
      target.whitelist = Array.isArray(target.whitelist) ? target.whitelist : [];
      if (!target.whitelist.includes(username)) {
        target.whitelist.push(username);
        changed = true;
      }
      if (target.tags?.[username] === 'Unfollow') {
        delete target.tags[username];
        changed = true;
      }
      break;
    }

    case 'toggleTag': {
      const username = normalizeHandle(patch.username);
      const tag = String(patch.tag || '').trim();
      if (!username || !tag) break;
      target.tags = target.tags || {};
      if (patch.toggle && target.tags[username] === tag) {
        delete target.tags[username];
        result = { active: false, username, tag };
      } else {
        target.tags[username] = tag;
        result = { active: true, username, tag };
      }
      changed = true;
      break;
    }

    case 'mergeAccountMap': {
      const mapKey = String(patch.mapKey || '');
      if (!SAFE_ACCOUNT_MAPS.has(mapKey)) break;
      target[mapKey] = target[mapKey] && typeof target[mapKey] === 'object' ? target[mapKey] : {};
      if (patch.set && typeof patch.set === 'object') {
        for (const [k, v] of Object.entries(patch.set)) {
          const cleanKey = normalizeHandle(k);
          if (!cleanKey) continue;
          if (patch.preserveExisting && target[mapKey][cleanKey] !== undefined) continue;
          target[mapKey][cleanKey] = v;
          changed = true;
        }
      }
      if (Array.isArray(patch.remove)) {
        for (const k of patch.remove) {
          const cleanKey = normalizeHandle(k);
          if (cleanKey && cleanKey in target[mapKey]) {
            delete target[mapKey][cleanKey];
            changed = true;
          }
        }
      }
      break;
    }

    case 'upsertModalUsers': {
      const role = patch.role === 'following' ? 'following' : 'followers';
      const users = Array.isArray(patch.users) ? patch.users : [];
      if (users.length === 0) break;
      const latest = ensureLatestSnapshot(target, now);
      const seen = new Set(latest[role].map((u) => u.username));
      let added = 0;
      for (const item of users) {
        const uname = normalizeHandle(typeof item === 'string' ? item : item?.username);
        if (!uname || seen.has(uname)) continue;
        seen.add(uname);
        latest[role].unshift({
          username: uname,
          href: (typeof item === 'object' && item?.href) ? item.href : `https://www.instagram.com/${encodeURIComponent(uname)}/`,
          timestamp: (typeof item === 'object' && Number(item?.timestamp)) || Math.floor(now / 1000),
        });
        added += 1;
      }
      if (added > 0) {
        target.liveSyncChanges = (target.liveSyncChanges || 0) + added;
        changed = true;
      }
      result = { added, role };
      break;
    }

    case 'commitFollowersDiff': {
      const followers = Array.isArray(patch.followers) ? patch.followers : [];
      const missingUsernames = Array.isArray(patch.missingUsernames)
        ? patch.missingUsernames.map(normalizeHandle).filter(Boolean)
        : [];
      const latest = getLatestSnapshot(target);
      if (!latest) break;
      target.snapshots.push({
        id: `live_${now}`,
        createdAt: now,
        followers,
        following: latest.following || [],
        source: 'live-modal-diff',
      });
      const spotEvs = missingUsernames.slice(0, 20).map((username) => ({
        type: 'spot_unfollower',
        username,
        at: now,
      }));
      target.liveEvents = [...spotEvs, ...(Array.isArray(target.liveEvents) ? target.liveEvents : [])].slice(0, 50);
      target.liveSyncChanges = (target.liveSyncChanges || 0) + missingUsernames.length;
      changed = true;
      result = { unfollowersCount: missingUsernames.length };
      break;
    }

    case 'commitFollowingDiff': {
      const following = Array.isArray(patch.following) ? patch.following : [];
      const missingUsernames = Array.isArray(patch.missingUsernames)
        ? patch.missingUsernames.map(normalizeHandle).filter(Boolean)
        : [];
      const latest = getLatestSnapshot(target);
      if (!latest) break;
      target.snapshots.push({
        id: `live_${now}`,
        createdAt: now,
        followers: latest.followers || [],
        following,
        source: 'live-following-diff',
      });
      target.doneUnfollowed = Array.isArray(target.doneUnfollowed) ? target.doneUnfollowed : [];
      for (const u of missingUsernames) {
        if (!target.doneUnfollowed.includes(u)) target.doneUnfollowed.push(u);
        if (target.tags?.[u] === 'Unfollow') delete target.tags[u];
        if (target.prFlags?.[u]) delete target.prFlags[u];
        if (target.followedAt?.[u]) delete target.followedAt[u];
      }
      const unfollowEvs = missingUsernames.slice(0, 20).map((username) => ({
        type: 'unfollow',
        username,
        at: now,
      }));
      target.liveEvents = [...unfollowEvs, ...(Array.isArray(target.liveEvents) ? target.liveEvents : [])].slice(0, 50);
      target.liveSyncChanges = (target.liveSyncChanges || 0) + missingUsernames.length;
      changed = true;
      result = { unfollowedCount: missingUsernames.length };
      break;
    }

    case 'setProfileTag': {
      const username = normalizeHandle(patch.username);
      if (!username) break;
      const tag = String(patch.tag || '').trim();
      target.tags = target.tags || {};
      target.prFlags = target.prFlags || {};
      target.mutedProfiles = target.mutedProfiles || {};
      if (tag) {
        target.tags[username] = tag;
        if (tag === 'PR Risk') target.prFlags[username] = now;
        else delete target.prFlags[username];
        if (tag === 'Muted') target.mutedProfiles[username] = now;
        else delete target.mutedProfiles[username];
      } else {
        delete target.tags[username];
        delete target.prFlags[username];
        delete target.mutedProfiles[username];
      }
      changed = true;
      result = { username, tag };
      break;
    }

    case 'toggleMuteProfile': {
      const username = normalizeHandle(patch.username);
      if (!username) break;
      target.mutedProfiles = target.mutedProfiles || {};
      target.tags = target.tags || {};
      const wasMuted = Boolean(target.mutedProfiles[username] || target.tags[username] === 'Muted');
      if (wasMuted) {
        delete target.mutedProfiles[username];
        if (target.tags[username] === 'Muted') delete target.tags[username];
      } else {
        target.mutedProfiles[username] = now;
        target.tags[username] = 'Muted';
      }
      changed = true;
      result = { username, muted: !wasMuted };
      break;
    }

    case 'toggleSavedProfile': {
      const username = normalizeHandle(patch.username);
      if (!username) break;
      target.savedProfiles = Array.isArray(target.savedProfiles) ? target.savedProfiles : [];
      const idx = target.savedProfiles.findIndex((p) => p.username === username);
      let saved = false;
      if (idx >= 0) {
        target.savedProfiles.splice(idx, 1);
      } else {
        const prof = patch.profile && typeof patch.profile === 'object' ? patch.profile : {};
        target.savedProfiles.unshift({ ...prof, username });
        saved = true;
      }
      changed = true;
      result = { username, saved };
      break;
    }

    case 'setOdysseyPrefs': {
      const next = patch.prefs && typeof patch.prefs === 'object' ? patch.prefs : {};
      draft.odysseyPrefs = { ...(draft.odysseyPrefs || {}), ...next };
      changed = true;
      result = { odysseyPrefs: draft.odysseyPrefs };
      break;
    }

    case 'cacheSignalVerdict': {
      const username = normalizeHandle(patch.username);
      if (!username || !patch.verdict || typeof patch.verdict !== 'object') break;
      draft.signalCache = draft.signalCache && typeof draft.signalCache === 'object' ? draft.signalCache : {};
      draft.signalCache[username] = { ...patch.verdict, updatedAt: now };
      const keys = Object.keys(draft.signalCache);
      if (keys.length > 500) {
        keys.sort((a, b) => (draft.signalCache[a]?.updatedAt || 0) - (draft.signalCache[b]?.updatedAt || 0));
        for (const k of keys.slice(0, keys.length - 500)) delete draft.signalCache[k];
      }
      changed = true;
      break;
    }

    case 'logProofOfWork': {
      const title = String(patch.title || '').trim();
      if (!title) break;
      const todayKey = getLocalDateKey(now);
      const entry = {
        title: title.slice(0, 140),
        category: String(patch.category || 'craft').trim() || 'craft',
        date: String(patch.date || todayKey),
        at: now,
      };
      target.proofOfWorkLog = Array.isArray(target.proofOfWorkLog) ? target.proofOfWorkLog : [];
      target.proofOfWorkLog.unshift(entry);
      target.proofOfWorkLog = target.proofOfWorkLog.slice(0, 100);
      const lh = target.lifeHabits || {};
      const completed = lh.date === todayKey && Array.isArray(lh.completed) ? [...lh.completed] : [];
      if (!completed.includes('create')) {
        completed.push('create');
        target.lifeHabits = { ...lh, date: todayKey, completed };
      }
      changed = true;
      result = { entry, total: target.proofOfWorkLog.length };
      break;
    }

    default:
      break;
  }

  return { changed, result };
}
