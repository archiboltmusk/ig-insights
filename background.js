/**
 * MV3 Service Worker: opens the onboarding welcome page on first install
 * and manages optional weekly snapshot reminder badges via chrome.alarms.
 */

const REMINDER_ALARM = 'ig_insights_weekly_reminder';
const DAILY_SWEEP_ALARM = 'ig_insights_daily_sweep';
const STORAGE_KEY = 'ig_insights_state_v2';

async function syncReminderBadge() {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    const state = res[STORAGE_KEY];
    const accs = Array.isArray(state?.accounts) ? state.accounts : [];
    const activeAcc = accs.find((a) => a.id === state?.activeAccountId) || accs[0];
    if (!activeAcc) return;

    const now = Date.now();
    const overdueDeals = Object.values(activeAcc.creatorDeals || {}).filter((d) => d && !d.paid && d.dueAt && d.dueAt < now).length;
    const dueFollowUps = Object.values(activeAcc.followUps || {}).filter((ts) => ts && ts <= now).length;
    const doneSet = new Set(activeAcc.doneUnfollowed || []);
    const wlSet = new Set(activeAcc.whitelist || []);
    const unfollowCount = Object.entries(activeAcc.tags || {}).filter(([u, t]) => t === 'Unfollow' && !doneSet.has(u)).length;
    const prCount = Object.keys(activeAcc.prFlags || {}).filter((u) => !doneSet.has(u) && !wlSet.has(u) && activeAcc.tags?.[u] !== 'Unfollow').length;
    const totalDue = overdueDeals + dueFollowUps + unfollowCount + prCount;

    await chrome.action.setBadgeText({ text: totalDue > 0 ? String(totalDue) : '' });
    if (totalDue > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    }
  } catch {
    // ignore
  }
}

async function runDailyLocalSweep() {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    const state = res[STORAGE_KEY];
    const accs = Array.isArray(state?.accounts) ? state.accounts : [];
    if (accs.length === 0) return;

    const now = Date.now();
    const sevenDaysMs = 7 * 86400000;
    const thirtyDaysMs = 30 * 86400000;
    let changed = false;

    for (const acc of accs) {
      const snaps = Array.isArray(acc.snapshots) ? acc.snapshots : [];
      const latestSnap = snaps.length ? [...snaps].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] : null;
      const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
      const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
      const wlSet = new Set(acc.whitelist || []);
      acc.tags = acc.tags || {};

      for (const [uname, ts] of Object.entries(acc.followedAt || {})) {
        if (!ts || followerSet.has(uname) || wlSet.has(uname)) continue;
        if (now - ts >= sevenDaysMs && !acc.tags[uname]) {
          acc.tags[uname] = 'Unfollow';
          changed = true;
        }
      }

      for (const [uname, ts] of Object.entries(acc.requestedProfiles || {})) {
        if (!ts) continue;
        if (followingSet.has(uname) || followerSet.has(uname) || (now - ts >= thirtyDaysMs)) {
          delete acc.requestedProfiles[uname];
          changed = true;
        }
      }
    }

    if (changed) {
      await chrome.storage.local.set({ [STORAGE_KEY]: state });
    }
    await syncReminderBadge();
  } catch {
    // ignore
  }
}

function ensureDailySweepAlarm() {
  try {
    chrome.alarms.create(DAILY_SWEEP_ALARM, { periodInMinutes: 720 });
  } catch {
    // ignore
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    const url = chrome.runtime.getURL('pages/welcome.html?reason=install');
    chrome.tabs.create({ url });
  }
  ensureDailySweepAlarm();
  runDailyLocalSweep();
});

chrome.runtime.onStartup.addListener(() => {
  ensureDailySweepAlarm();
  runDailyLocalSweep();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) {
    syncReminderBadge();
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REMINDER_ALARM) {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#ec4899' });
  } else if (alarm.name === DAILY_SWEEP_ALARM) {
    runDailyLocalSweep();
  } else {
    syncReminderBadge();
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'OPEN_ROUTE' && msg.path) {
    chrome.tabs.create({ url: chrome.runtime.getURL(msg.path) });
  }
});
