/**
 * MV3 Service Worker:
 *  - Opens onboarding welcome page on first install
 *  - Runs continuous local PA & hygiene sweeps
 *  - Runs Jarvis Autopilot (overnight draft queue, morning desktop notifications, webhook bridge, idle-return briefs)
 *  - Handles Cmd+Shift+J global command palette shortcut
 */

import { loadState, updateState, STORAGE_KEY } from './src/storage.js';
import { computePersonalPaBrief, getLocalDateKey } from './src/pa.js';
import { generateCrossPlatformPack } from './src/ai.js';
import { buildMorningJarvisBrief, formatWebhookPayload } from './src/jarvis.js';
import { applyStatePatch } from './src/state_patch.js';
import { queryExternalDirectories } from './src/signal_firewall.js';

const REMINDER_ALARM = 'ig_insights_weekly_reminder';
const DAILY_SWEEP_ALARM = 'ig_insights_daily_sweep';
const PA_MONITOR_ALARM = 'ig_insights_pa_monitor';
const JARVIS_BRIEF_ALARM = 'ig_insights_jarvis_brief';
const JARVIS_SNOOZE_ALARM = 'ig_insights_jarvis_snooze';
const EXPORT_READY_ALARM = 'ig_insights_export_ready';
const HEALTH_KEY = 'ig_insights_health_v1';

async function recordHealth(task, error = null) {
  try {
    const stored = await chrome.storage.local.get(HEALTH_KEY);
    const health = stored[HEALTH_KEY] || {};
    health[task] = { at: Date.now(), ok: !error, message: error ? String(error.message || error).slice(0, 180) : 'Completed' };
    await chrome.storage.local.set({ [HEALTH_KEY]: health });
  } catch { /* health reporting must not interrupt background work */ }
}

async function syncReminderBadge() {
  try {
    const state = await loadState();
    if (state?.paPrefs?.badgeAlerts === false) {
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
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
    await updateState((state) => {
      const accs = Array.isArray(state?.accounts) ? state.accounts : [];
      if (accs.length === 0) return false;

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

        const brief = computePersonalPaBrief(acc, state);
        acc.paDigest = {
          updatedAt: now,
          prScore: brief.prScore,
          popularityScore: brief.popularityScore,
          craftScore: brief.craftScore,
          topPr: brief.prSuggestions?.[0]?.title || '',
          topGrowth: brief.growthSuggestions?.[0]?.title || '',
        };
        changed = true;
      }

      return changed;
    });
    await syncReminderBadge();
    await recordHealth('localSweep');
  } catch {
    await recordHealth('localSweep', 'Could not update local account summaries.');
  }
}

async function runJarvisAutopilot(forceNotify = false) {
  try {
    const state = await loadState();
    const accs = Array.isArray(state?.accounts) ? state.accounts : [];
    const activeAcc = accs.find((a) => a.id === state?.activeAccountId) || accs[0];
    if (!activeAcc) return;

    // 1. Refill overnight 4-platform draft queue up to 3 unused items
    const topics = Array.isArray(state.jarvisPrefs?.autoDraftTopics) && state.jarvisPrefs.autoDraftTopics.length > 0
      ? state.jarvisPrefs.autoDraftTopics
      : ['Creator growth workflow', 'Behind-the-scenes lessons', 'Quick actionable tip'];
    const existingUnused = (activeAcc.jarvisQueue || []).filter((q) => !q.used);
    const swipeTopic = activeAcc.swipeVault?.[0]?.hook ? String(activeAcc.swipeVault[0].hook).slice(0, 80) : '';
    const effectiveTopics = swipeTopic ? [swipeTopic, ...topics] : topics;
    const needed = Math.max(0, 3 - existingUnused.length);
    const newDrafts = [];
    for (let i = 0; i < needed; i += 1) {
      const topic = effectiveTopics[(existingUnused.length + i) % effectiveTopics.length];
      try {
        const res = await generateCrossPlatformPack(topic, state.aiApiKey, { bioDraft: state.bioDraft });
        newDrafts.push({
          id: `jq_${Date.now()}_${i}`,
          topic,
          pack: res.text,
          source: res.source,
          createdAt: Date.now(),
          used: false,
        });
      } catch {
        // ignore single draft error
      }
    }

    const now = Date.now();
    const todayStr = getLocalDateKey(now);
    const curHour = new Date(now).getHours();
    const briefHour = Number.isFinite(Number(state.jarvisPrefs?.morningBriefHour)) ? Number(state.jarvisPrefs.morningBriefHour) : 9;
    const shouldNotify = Boolean(
      forceNotify ||
      (state.jarvisPrefs?.morningBriefEnabled !== false &&
        curHour >= briefHour &&
        state.jarvisPrefs?.lastBriefDate !== todayStr)
    );

    const jb = buildMorningJarvisBrief(activeAcc, state, {}, now);

    if (shouldNotify && chrome.notifications?.create) {
      chrome.notifications.create('jarvis_morning_brief', {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: jb.notificationTitle,
        message: jb.notificationBody,
        buttons: [{ title: 'Open Jarvis Brief' }, { title: 'Snooze 2h' }],
        priority: 1,
      });
    }

    const webhookUrl = String(state.jarvisPrefs?.webhookUrl || '').trim();
    const shouldWebhook = Boolean(
      webhookUrl &&
      /^https:\/\//i.test(webhookUrl) &&
      (forceNotify || (now - (state.jarvisPrefs?.lastWebhookAt || 0) >= 20 * 3600000))
    );
    if (shouldWebhook) {
      try {
        const response = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formatWebhookPayload(jb, activeAcc)),
        });
        if (!response.ok) throw new Error(`Webhook returned ${response.status}`);
        await recordHealth('webhook');
      } catch {
        await recordHealth('webhook', 'Delivery failed. Check the endpoint and network access.');
      }
    }

    if (newDrafts.length > 0 || shouldNotify || shouldWebhook) {
      await updateState((draft) => {
        const target = (draft.accounts || []).find((a) => a.id === activeAcc.id) || draft.accounts?.[0];
        if (target && newDrafts.length > 0) {
          target.jarvisQueue = [...(target.jarvisQueue || []).filter((q) => !q.used), ...newDrafts].slice(0, 6);
        }
        if (shouldNotify) {
          draft.jarvisPrefs.lastBriefDate = todayStr;
        }
        if (shouldWebhook) {
          draft.jarvisPrefs.lastWebhookAt = now;
        }
        return true;
      });
    }
    await recordHealth('jarvis');
  } catch {
    await recordHealth('jarvis', 'Briefing or draft generation failed. Check AI settings and network access.');
  }
}

function ensureMonitorAlarms() {
  try {
    chrome.alarms.create(DAILY_SWEEP_ALARM, { periodInMinutes: 720 });
    chrome.alarms.create(PA_MONITOR_ALARM, { periodInMinutes: 360 });
    chrome.alarms.create(JARVIS_BRIEF_ALARM, { periodInMinutes: 60 });
  } catch {
    // ignore
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    const url = chrome.runtime.getURL('pages/welcome.html?reason=install');
    chrome.tabs.create({ url });
  }
  ensureMonitorAlarms();
  runDailyLocalSweep();
  runJarvisAutopilot(false);
});

chrome.runtime.onStartup.addListener(() => {
  ensureMonitorAlarms();
  runDailyLocalSweep();
  runJarvisAutopilot(false);
});

if (chrome.idle?.onStateChanged) {
  chrome.idle.setDetectionInterval?.(300);
  chrome.idle.onStateChanged.addListener((newState) => {
    if (newState === 'active') {
      runJarvisAutopilot(false);
    }
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) {
    syncReminderBadge();
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REMINDER_ALARM) {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#ec4899' });
  } else if (alarm.name === DAILY_SWEEP_ALARM || alarm.name === PA_MONITOR_ALARM) {
    runDailyLocalSweep();
  } else if (alarm.name === JARVIS_BRIEF_ALARM) {
    runJarvisAutopilot(false);
  } else if (alarm.name === JARVIS_SNOOZE_ALARM) {
    runJarvisAutopilot(true);
  } else if (alarm.name === EXPORT_READY_ALARM) {
    if (chrome.notifications?.create) {
      chrome.notifications.create('jarvis_export_ready', {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: '📦 Meta Export Ready to Import',
        message: 'Check your email for Meta’s ZIP download link, then drop it into IG Insights.',
        priority: 1,
      });
    }
  } else {
    syncReminderBadge();
  }
});

if (chrome.notifications?.onClicked) {
  chrome.notifications.onClicked.addListener((notifId) => {
    if (notifId === 'jarvis_morning_brief') {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/pa') });
      chrome.notifications.clear(notifId);
    } else if (notifId === 'jarvis_export_ready') {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/import') });
      chrome.notifications.clear(notifId);
    }
  });
}

if (chrome.notifications?.onButtonClicked) {
  chrome.notifications.onButtonClicked.addListener((notifId, btnIdx) => {
    if (notifId !== 'jarvis_morning_brief') return;
    chrome.notifications.clear(notifId);
    if (btnIdx === 0) {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/pa') });
    } else if (btnIdx === 1) {
      chrome.alarms.create(JARVIS_SNOOZE_ALARM, { delayInMinutes: 120 });
    }
  });
}

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'toggle-jarvis-palette') return;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_JARVIS_PALETTE' }, () => {
          if (chrome.runtime.lastError) {
            chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/pa') });
          }
        });
      } else {
        chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/pa') });
      }
    } catch {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/pa') });
    }
  });
}

async function ensureOffscreenRagaDocument() {
  if (typeof chrome?.offscreen?.createDocument !== 'function') return false;
  try {
    if (typeof chrome.runtime?.getContexts === 'function') {
      const existing = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL('offscreen.html')],
      });
      if (Array.isArray(existing) && existing.length > 0) return true;
    }
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Play ambient Prahar Raga focus audio across tabs without interruption.',
    });
    return true;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'OPEN_ROUTE' && msg.path) {
    chrome.tabs.create({ url: chrome.runtime.getURL(msg.path) });
  } else if (msg?.type === 'JARVIS_BRIEF_NOW') {
    runJarvisAutopilot(true);
  } else if (msg?.type === 'SCHEDULE_EXPORT_REMINDER') {
    chrome.alarms.create(EXPORT_READY_ALARM, { delayInMinutes: Number(msg.minutes) || 15 });
  } else if (
    msg?.type === 'ODYSSEY_RAGA_TOGGLE'
    || msg?.type === 'ODYSSEY_RAGA_STATUS'
    || msg?.type === 'ODYSSEY_RAGA_VOLUME'
    || msg?.type === 'ODYSSEY_RAGA_START'
    || msg?.type === 'ODYSSEY_RAGA_STOP'
  ) {
    (async () => {
      if (typeof chrome?.offscreen?.createDocument !== 'function') {
        sendResponse({ ok: true, supported: false });
        return;
      }
      const ready = await ensureOffscreenRagaDocument();
      if (!ready) {
        sendResponse({ ok: false, supported: false });
        return;
      }
      const forwardType = msg.type.replace('ODYSSEY_RAGA_', 'OFFSCREEN_RAGA_');
      try {
        const res = await chrome.runtime.sendMessage({ ...msg, type: forwardType });
        sendResponse({ ...(res || { ok: true }), supported: true });
      } catch {
        sendResponse({ ok: false, supported: false });
      }
    })();
    return true;
  } else if (msg?.type === 'ODYSSEY_STATE_PATCH' && msg.patch && typeof msg.patch === 'object') {
    let opResult = null;
    updateState((draft) => {
      const outcome = applyStatePatch(draft, msg.patch, Date.now());
      opResult = outcome.result;
      return outcome.changed;
    }).then((next) => {
      sendResponse({ ok: true, state: next, result: opResult });
    }).catch(() => {
      sendResponse({ ok: false });
    });
    return true;
  } else if (msg?.type === 'ODYSSEY_CHECK_SIGNAL' && msg.query) {
    (async () => {
      try {
        const st = await loadState();
        const prefs = st.odysseyPrefs || {};
        const q = String(msg.query || '').trim().toLowerCase();
        if (st.signalCache?.[q]) {
          sendResponse({ ok: true, verdict: st.signalCache[q] });
          return;
        }
        if (!prefs.tmdbApiKey && !prefs.customDirectoryUrl) {
          sendResponse({ ok: true, verdict: null });
          return;
        }
        const verdict = await queryExternalDirectories({
          query: msg.displayName || q,
          tmdbApiKey: prefs.tmdbApiKey || '',
          customDirectoryUrl: prefs.customDirectoryUrl || '',
          customDirectoryKey: prefs.customDirectoryKey || '',
        });
        if (verdict) {
          await updateState((draft) => applyStatePatch(draft, { op: 'cacheSignalVerdict', username: q, verdict }).changed);
        }
        sendResponse({ ok: true, verdict: verdict || null });
      } catch {
        sendResponse({ ok: false, verdict: null });
      }
    })();
    return true;
  }
});
