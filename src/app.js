import { extractZipTextFiles, extractZipTextFilesFromBlob } from './zip.js';
import { parseInstagramExportFiles, computeAnalysis, toCsv } from './parser.js';
import { loadState, saveState, updateState, normalizeState, sanitizeBackupState, clearAllState, loadProfileCache, saveProfileCache, PERSONA_MODES, SOCIAL_PLATFORMS, PLATFORM_LABELS } from './storage.js';
import { FREE_LIMITS, BILLING_CONFIG, validateLicenseKey } from './licensing.js';
import { generateCreatorCopy, generatePaStrategy, generateCrossPlatformPack } from './ai.js';
import { escapeHtml, sanitizeUrl, formatDate, formatDateTime, copyToClipboard } from './utils/dom.js';
import { encryptVault, decryptVault } from './utils/vault.js';
import { openFormModal, openConfirmModal } from './components/modal.js';
import { renderPolicy } from './views/policy.js';
import { renderPro, attachProListeners } from './views/pro.js';
import { renderDeals, attachDealsListeners } from './views/deals.js';
import { renderPa, attachPaListeners } from './views/pa.js';
import { computePersonalPaBrief, computePeakAudienceWindow, computeDeadWeightBreakdown, computeDeadWeightScore, computeMutualDragBreakdown, computeMutualDragScore, DATING_INTENT_TAGS, CONNECTION_SOURCES, getIsoWeekKey, computeConnectionsSummary, generateContextOpener, STORY_ARCS, lintCaptionForStory, buildStoryBlueprint, computeStoryEngineSummary } from './pa.js';

const PERSONA_CONFIG = {
  all: { label: 'All Tools', defaultTab: 'notFollowingBack', tabs: null },
  creator: {
    label: 'Creator / Brand',
    defaultTab: 'topEngaged',
    tabs: ['topEngaged', 'warmCollabs', 'loyalFans', 'newFollowersSinceLast', 'mutuals', 'fans', 'savedProfiles', 'notFollowingBack'],
  },
  hygiene: {
    label: 'Audience Hygiene',
    defaultTab: 'cleanupQueue',
    tabs: ['cleanupQueue', 'expired7d', 'prAudit', 'notFollowingBack', 'pending7d', 'offHoursReview', 'unfollowedSinceLast', 'serialChurners', 'whitelisted', 'stalePendingRequests'],
  },
  scout: {
    label: 'Talent Scout',
    defaultTab: 'savedProfiles',
    tabs: ['savedProfiles', 'warmCollabs', 'topEngaged', 'mutuals', 'fans', 'pendingRequests', 'newFollowersSinceLast'],
  },
};

let activeProfileCache = { avatars: {}, profileHistory: {}, lastPostInfo: {} };

function getMergedProfileHistory(account) {
  return { ...(activeProfileCache?.profileHistory || {}), ...(account?.profileHistory || {}) };
}

function getMergedAvatarUrl(username, account) {
  const lower = String(username || '').toLowerCase();
  return account?.avatars?.[lower]?.url
    || account?.avatars?.[username]?.url
    || activeProfileCache?.avatars?.[lower]?.url
    || activeProfileCache?.avatars?.[username]?.url
    || '';
}

async function syncProfileCacheForActiveAccount() {
  const account = getActiveAccount();
  if (!account) return;
  activeProfileCache = await loadProfileCache(account.id);
  const hasAccountCache = Object.keys(account.avatars || {}).length > 0
    || Object.keys(account.profileHistory || {}).length > 0
    || Object.keys(account.lastPostInfo || {}).length > 0;
  if (hasAccountCache) {
    activeProfileCache = await saveProfileCache(account.id, (cur) => ({
      avatars: { ...(cur.avatars || {}), ...(account.avatars || {}) },
      profileHistory: { ...(cur.profileHistory || {}), ...(account.profileHistory || {}) },
      lastPostInfo: { ...(cur.lastPostInfo || {}), ...(account.lastPostInfo || {}) },
    }));
  }
}

function analyzeCaptionHygiene(text = '') {
  const str = String(text || '');
  if (!str.trim()) return '<span class="user-meta">Pre-publish check ready</span>';
  const tags = str.match(/#[\w\u00C0-\u024F]+/g) || [];
  const seen = new Set();
  const dupes = new Set();
  for (const t of tags) {
    const low = t.toLowerCase();
    if (seen.has(low)) dupes.add(low);
    else seen.add(low);
  }
  const warnings = [];
  if (str.length > 2200) warnings.push(`Over 2,200 char limit (+${str.length - 2200})`);
  if (tags.length > 30) warnings.push(`Too many hashtags (${tags.length}/30)`);
  if (dupes.size > 0) warnings.push(`Duplicate hashtag${dupes.size > 1 ? 's' : ''}: ${Array.from(dupes).slice(0, 4).join(', ')}`);
  if (warnings.length === 0) {
    return '<span style="color:var(--success);">Caption hygiene clean (no duplicate hashtags, within limits)</span>';
  }
  return `<span style="color:var(--warning);">${escapeHtml(warnings.join(' · '))}</span>`;
}

let state = {
  accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [] }],
  activeAccountId: 'default',
  theme: 'dark',
  pro: { active: false, licenseKey: '', activatedAt: null },
};
const ACCOUNT_TAGS = [
  'PR Risk', 'Muted', 'Social Obligation', 'Comparison Trigger', 'Inspires Craft', 'Inner Circle', 'Dating', 'Serious', 'Casual', 'Friend First', 'Not a Match', 'Vibe', 'Prospect', 'Outreach Sent', 'Negotiating',
  'Contracted', 'Posted / UGC', 'Client', 'Private', 'Keep',
  'Unfollow', 'Celebrity', 'Inactive',
];

function renderAvatarMarkup(username, account) {
  const letter = escapeHtml(String(username || '?').charAt(0).toUpperCase());
  const avatarUrl = getMergedAvatarUrl(username, account);
  if (!avatarUrl || !/^https?:\/\//i.test(avatarUrl)) {
    return `<div class="avatar">${letter}</div>`;
  }
  return `<div class="avatar-wrap"><img class="avatar-img" src="${escapeHtml(avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" /><div class="avatar avatar-fallback" style="display:none">${letter}</div></div>`;
}

document.addEventListener('error', (e) => {
  const img = e.target;
  if (img instanceof HTMLImageElement && img.classList.contains('avatar-img')) {
    img.style.display = 'none';
    const fb = img.nextElementSibling;
    if (fb) fb.style.display = 'grid';
  }
}, true);

function openShortlistCompareModal(account) {
  document.querySelectorAll('.cmd-palette-overlay').forEach((el) => el.remove());
  const saved = Array.isArray(account?.savedProfiles) ? account.savedProfiles : [];
  const hist = getMergedProfileHistory(account);
  const rows = saved.slice(0, 15).map((u) => {
    const h = hist[u.username] || {};
    const followers = u.followers ?? h.followers ?? null;
    const following = h.following ?? null;
    const ratio = followers !== null && following ? (followers / Math.max(1, following)).toFixed(1) + 'x' : '—';
    const vis = h.isPrivate === true ? 'Private' : h.isPrivate === false ? 'Public' : '—';
    const pr = h.isPrRisk ? 'PR Risk' : 'Clean';
    return { username: u.username, followers: followers !== null ? followers.toLocaleString() : '—', er: u.er !== null && u.er !== undefined ? `${u.er}%` : '—', ratio, vis, pr };
  });

  const overlay = document.createElement('div');
  overlay.className = 'cmd-palette-overlay';
  const box = document.createElement('div');
  box.className = 'cmd-palette-box';
  box.style.width = 'min(700px, 94vw)';
  box.style.padding = '18px';
  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <h3 style="margin:0;">Creator Shortlist Comparison (${rows.length})</h3>
      <div style="display:flex; gap:8px;">
        ${rows.length > 0 ? '<button id="sl-copy-md" type="button" class="btn btn-sm btn-primary">Copy Markdown Table</button>' : ''}
        <button id="sl-close" type="button" class="btn btn-sm"></button>
      </div>
    </div>
    ${rows.length === 0 ? '<p class="user-meta">Save creators to your Watchlist on Instagram to compare them side-by-side here.</p>' : `
      <div style="overflow:auto; max-height:360px;">
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead><tr style="text-align:left; border-bottom:1px solid rgba(255,255,255,0.12); color:#a1a1aa;">
            <th style="padding:6px;">Creator</th><th style="padding:6px;">Followers</th><th style="padding:6px;">ER %</th><th style="padding:6px;">Ratio</th><th style="padding:6px;">Visibility</th><th style="padding:6px;">PR Check</th>
          </tr></thead>
          <tbody>
            ${rows.map((r) => `<tr style="border-bottom:1px solid rgba(255,255,255,0.06);">
              <td style="padding:7px 6px; font-weight:600;">@${escapeHtml(r.username)}</td>
              <td style="padding:7px 6px;">${escapeHtml(r.followers)}</td>
              <td style="padding:7px 6px;">${escapeHtml(r.er)}</td>
              <td style="padding:7px 6px;">${escapeHtml(r.ratio)}</td>
              <td style="padding:7px 6px;">${escapeHtml(r.vis)}</td>
              <td style="padding:7px 6px;">${escapeHtml(r.pr)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `}
  `;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  box.querySelector('#sl-close').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  box.querySelector('#sl-copy-md')?.addEventListener('click', async () => {
    const md = [
      '| Creator | Followers | ER % | Ratio | Visibility | PR |',
      '| --- | --- | --- | --- | --- | --- |',
      ...rows.map((r) => `| @${r.username} | ${r.followers} | ${r.er} | ${r.ratio} | ${r.vis} | ${r.pr} |`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(md);
      box.querySelector('#sl-copy-md').textContent = 'Copied';
    } catch {}
  });
}

function openPaceSettingsModal() {
  document.querySelectorAll('.cmd-palette-overlay').forEach((el) => el.remove());
  const presets = {
    careful: { minWaitSec: 8, maxWaitSec: 12, restEvery: 5, restMinutes: 3, maxPerHour: 20, maxPerDay: 120 },
    balanced: { minWaitSec: 5, maxWaitSec: 8, restEvery: 8, restMinutes: 2, maxPerHour: 25, maxPerDay: 150 },
    fast: { minWaitSec: 4, maxWaitSec: 6, restEvery: 10, restMinutes: 1, maxPerHour: 25, maxPerDay: 150 },
  };
  const cur = { preset: 'careful', ...presets.careful, ...(state.paceSettings || {}) };
  const overlay = document.createElement('div');
  overlay.className = 'cmd-palette-overlay';
  const box = document.createElement('div');
  box.className = 'cmd-palette-box';
  box.style.padding = '18px';
  box.innerHTML = `
    <h3 style="margin:0 0 4px;">Speed &amp; Safety (100% Manual Pacing)</h3>
    <p class="user-meta" style="margin:0 0 12px;">Slower pacing and rest breaks help ensure Instagram never restricts your account.</p>
    <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
      ${[
        ['careful', 'Careful (Recommended)', '8–12s wait · rest 3m every 5 · max 20/hr'],
        ['balanced', 'Balanced', '5–8s wait · rest 2m every 8 · max 25/hr'],
        ['fast', 'Fast', '4–6s wait · rest 1m every 10 · max 25/hr'],
      ].map(([k, title, sub]) => `
        <label style="display:flex; gap:10px; align-items:flex-start; padding:10px 12px; border-radius:10px; border:1px solid ${cur.preset === k ? '#f97316' : 'rgba(255,255,255,0.1)'}; background:${cur.preset === k ? 'rgba(249,115,22,0.1)' : 'rgba(255,255,255,0.03)'}; cursor:pointer;">
          <input type="radio" name="pace-preset" value="${k}" ${cur.preset === k ? 'checked' : ''} style="margin-top:3px;">
          <div><div style="font-weight:600; font-size:13px;">${title}</div><div class="user-meta">${sub}</div></div>
        </label>
      `).join('')}
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
      <label class="user-meta">Min wait (sec)<input id="ps-min-wait" type="number" min="2" max="60" class="input" style="width:100%; margin-top:4px;" value="${cur.minWaitSec}"></label>
      <label class="user-meta">Max wait (sec)<input id="ps-max-wait" type="number" min="2" max="90" class="input" style="width:100%; margin-top:4px;" value="${cur.maxWaitSec}"></label>
      <label class="user-meta">Rest after every (0 = off)<input id="ps-rest-every" type="number" min="0" max="30" class="input" style="width:100%; margin-top:4px;" value="${cur.restEvery}"></label>
      <label class="user-meta">Rest length (min)<input id="ps-rest-min" type="number" min="0" max="30" class="input" style="width:100%; margin-top:4px;" value="${cur.restMinutes}"></label>
    </div>
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:8px;">
      <button id="ps-defaults" type="button" class="btn btn-sm">Restore defaults</button>
      <div style="display:flex; gap:8px;">
        <button id="ps-cancel" type="button" class="btn btn-sm">Cancel</button>
        <button id="ps-save" type="button" class="btn btn-sm btn-primary">Save</button>
      </div>
    </div>
  `;
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  box.querySelectorAll('input[name="pace-preset"]').forEach((r) => {
    r.addEventListener('change', () => {
      const p = presets[r.value] || presets.careful;
      box.querySelector('#ps-min-wait').value = p.minWaitSec;
      box.querySelector('#ps-max-wait').value = p.maxWaitSec;
      box.querySelector('#ps-rest-every').value = p.restEvery;
      box.querySelector('#ps-rest-min').value = p.restMinutes;
    });
  });
  box.querySelector('#ps-defaults').addEventListener('click', () => {
    box.querySelector('input[value="careful"]').checked = true;
    const p = presets.careful;
    box.querySelector('#ps-min-wait').value = p.minWaitSec;
    box.querySelector('#ps-max-wait').value = p.maxWaitSec;
    box.querySelector('#ps-rest-every').value = p.restEvery;
    box.querySelector('#ps-rest-min').value = p.restMinutes;
  });
  box.querySelector('#ps-cancel').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  box.querySelector('#ps-save').addEventListener('click', async () => {
    const preset = box.querySelector('input[name="pace-preset"]:checked')?.value || 'careful';
    const base = presets[preset] || presets.careful;
    state.paceSettings = {
      preset,
      minWaitSec: Math.max(2, Number(box.querySelector('#ps-min-wait').value) || base.minWaitSec),
      maxWaitSec: Math.max(2, Number(box.querySelector('#ps-max-wait').value) || base.maxWaitSec),
      restEvery: Math.max(0, Number(box.querySelector('#ps-rest-every').value) || 0),
      restMinutes: Math.max(0, Number(box.querySelector('#ps-rest-min').value) || 0),
      maxPerHour: base.maxPerHour,
      maxPerDay: base.maxPerDay,
    };
    await saveState(state);
    overlay.remove();
    setBanner('success', `Saved Speed & Safety preset: ${preset.toUpperCase()}.`);
    render();
  });
}

function openDashboardCommandBar() {
  document.querySelectorAll('.cmd-palette-overlay').forEach((el) => el.remove());
  const overlay = document.createElement('div');
  overlay.className = 'cmd-palette-overlay';
  const box = document.createElement('div');
  box.className = 'cmd-palette-box';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'cmd-palette-input';
  input.placeholder = 'Type a command… (e.g. private, pr, 0 mutuals, cut only, guided, backup)';
  const listEl = document.createElement('div');
  listEl.className = 'cmd-palette-list';

  const commands = [
    { label: 'Risky Accounts', hint: 'Tab', run: () => { activeTab = 'prAudit'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'To Unfollow', hint: 'Tab', run: () => { activeTab = 'cleanupQueue'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Mutuals', hint: 'Tab', run: () => { activeTab = 'mutuals'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Filter: Cut Only', hint: 'Toggle', run: () => { cutOnlyFilter = !cutOnlyFilter; render(); } },
    { label: 'Filter: 0 Mutuals', hint: 'Filter', run: () => { mutualsFilter = 'no_mutuals'; render(); } },
    { label: 'Filter: Silent One-Way', hint: 'Filter', run: () => { relationFilter = 'oneway'; render(); } },
    { label: 'Filter: Hide Verified', hint: 'Toggle', run: () => { hideVerifiedFilter = !hideVerifiedFilter; render(); } },
    { label: 'Sort: Suggested Unfollows', hint: 'Sort', run: () => { sortOrder = 'deadweight_desc'; render(); } },
    { label: 'Reset All Filters', hint: 'Clear', run: () => { searchQuery = ''; tagFilter = 'all'; visibilityFilter = 'all'; mutualsFilter = 'all'; relationFilter = 'all'; ageFilter = 'all'; hideVerifiedFilter = false; cutOnlyFilter = false; render(); } },
    { label: 'Toggle Speed Triage (J/K/U/W)', hint: 'Mode', run: () => { triageEnabled = !triageEnabled; triageIndex = 0; render(); } },
    { label: 'Start Guided Cleanup', hint: 'Action', run: () => document.getElementById('start-guided-cleanup-btn')?.click() },
    { label: 'Check Live on IG ↗', hint: 'Action', run: () => document.getElementById('check-live-ig-btn')?.click() },
    { label: 'Export Health Card (PNG)', hint: 'Export', run: () => document.getElementById('export-health-card-btn')?.click() },
    { label: 'Go to Import / Full Backup', hint: 'Route', run: () => { window.location.hash = '#/import'; } },
  ];

  let activeIdx = 0;
  let filtered = [...commands];
  const renderList = () => {
    const q = input.value.trim().toLowerCase();
    filtered = q ? commands.filter((c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)) : [...commands];
    if (activeIdx >= filtered.length) activeIdx = Math.max(0, filtered.length - 1);
    listEl.innerHTML = '';
    filtered.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-palette-item${idx === activeIdx ? ' active' : ''}`;
      btn.innerHTML = `<span>${escapeHtml(cmd.label)}</span><span class="user-meta">${escapeHtml(cmd.hint)}</span>`;
      btn.addEventListener('click', () => { overlay.remove(); cmd.run(); });
      listEl.appendChild(btn);
    });
  };

  input.addEventListener('input', () => { activeIdx = 0; renderList(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { overlay.remove(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(filtered.length - 1, activeIdx + 1); renderList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); renderList(); }
    else if (e.key === 'Enter' && filtered[activeIdx]) { e.preventDefault(); overlay.remove(); filtered[activeIdx].run(); }
  });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  box.append(input, listEl);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  renderList();
  input.focus();
}

document.addEventListener('keydown', async (e) => {
  const tag = (e.target?.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
  if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (!typing && e.key === '/')) {
    e.preventDefault();
    openDashboardCommandBar();
    return;
  }
  if (!triageEnabled) return;
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!currentVisibleTriageList.length) return;
  const key = e.key.toLowerCase();
  const activeAccount = getActiveAccount();
  const item = currentVisibleTriageList[triageIndex];
  if (!activeAccount || !item) return;

  if (key === 'j' || e.key === 'ArrowDown') {
    e.preventDefault();
    triageIndex = Math.min(currentVisibleTriageList.length - 1, triageIndex + 1);
    render();
    document.querySelector(`.user-row[data-triage-idx="${triageIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (key === 'k' || e.key === 'ArrowUp') {
    e.preventDefault();
    triageIndex = Math.max(0, triageIndex - 1);
    render();
    document.querySelector(`.user-row[data-triage-idx="${triageIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (key === 'u') {
    e.preventDefault();
    activeAccount.tags = activeAccount.tags || {};
    activeAccount.mutedProfiles = activeAccount.mutedProfiles || {};
    lastTriageUndo = {
      username: item.username,
      prevTag: activeAccount.tags[item.username] || null,
      prevMuted: activeAccount.mutedProfiles[item.username] || null,
      prevWhitelisted: (activeAccount.whitelist || []).includes(item.username),
      prevDone: (activeAccount.doneUnfollowed || []).includes(item.username),
      prevIndex: triageIndex,
    };
    activeAccount.tags[item.username] = 'Unfollow';
    activeAccount.mutedProfiles[item.username] = Date.now();
    triageCount += 1;
    triageIndex = Math.min(currentVisibleTriageList.length - 1, triageIndex + 1);
    await saveState(state);
    render();
  } else if (key === 'w') {
    e.preventDefault();
    activeAccount.whitelist = Array.isArray(activeAccount.whitelist) ? activeAccount.whitelist : [];
    lastTriageUndo = {
      username: item.username,
      prevTag: (activeAccount.tags || {})[item.username] || null,
      prevMuted: (activeAccount.mutedProfiles || {})[item.username] || null,
      prevWhitelisted: activeAccount.whitelist.includes(item.username),
      prevDone: (activeAccount.doneUnfollowed || []).includes(item.username),
      prevIndex: triageIndex,
    };
    if (activeAccount.whitelist.includes(item.username)) {
      activeAccount.whitelist = activeAccount.whitelist.filter((u) => u !== item.username);
    } else {
      activeAccount.whitelist.push(item.username);
    }
    triageCount += 1;
    triageIndex = Math.min(currentVisibleTriageList.length - 1, triageIndex + 1);
    await saveState(state);
    render();
  } else if (key === 'd') {
    e.preventDefault();
    activeAccount.doneUnfollowed = Array.isArray(activeAccount.doneUnfollowed) ? activeAccount.doneUnfollowed : [];
    lastTriageUndo = {
      username: item.username,
      prevTag: (activeAccount.tags || {})[item.username] || null,
      prevMuted: (activeAccount.mutedProfiles || {})[item.username] || null,
      prevWhitelisted: (activeAccount.whitelist || []).includes(item.username),
      prevDone: activeAccount.doneUnfollowed.includes(item.username),
      prevIndex: triageIndex,
    };
    if (!activeAccount.doneUnfollowed.includes(item.username)) activeAccount.doneUnfollowed.push(item.username);
    triageCount += 1;
    await saveState(state);
    render();
  } else if (key === 'z' && lastTriageUndo) {
    e.preventDefault();
    await performTriageUndo(activeAccount);
  } else if (key === 'o') {
    e.preventDefault();
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: item.href, active: false });
    } else {
      window.open(item.href, '_blank', 'noopener,noreferrer');
    }
  }
});

function buildFollowQueues(account, current) {
  const tagsMap = account.tags || {};
  const followedAtObj = account.followedAt || {};
  const doneSet = new Set(account.doneUnfollowed || []);
  const followerSet = new Set((current?.followers || []).map((u) => u.username));
  const followingMap = new Map((current?.following || []).map((u) => [u.username, u]));
  const now = Date.now();
  const sevenDaysMs = 7 * 86400000;

  const cleanupSet = new Set();
  const cleanupQueue = [];
  const expired7d = [];
  const pending7d = [];
  const offHoursReview = [];
  const prAudit = [];
  const prSet = new Set();
  const wlSet = new Set(account.whitelist || []);

  for (const [uname, ts] of Object.entries(account.prFlags || {})) {
    if (!ts || wlSet.has(uname) || doneSet.has(uname)) continue;
    prSet.add(uname);
    prAudit.push(followingMap.get(uname) || {
      username: uname,
      href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
      timestamp: Math.floor(ts / 1000),
    });
  }
  const mergedHist = getMergedProfileHistory(account);
  for (const u of (current?.following || [])) {
    if (prSet.has(u.username) || wlSet.has(u.username) || doneSet.has(u.username)) continue;
    const histEntry = mergedHist[u.username];
    if (histEntry?.isPrRisk || /(onlyfans|nsfw|xxx|porn|erotic|lingerie|18plus|brazzers|pornhub|chaturbate|forex|casino|betting|1xbet|shitpost|gossip|_backup|_pvt)/i.test(u.username)) {
      prSet.add(u.username);
      prAudit.push(u);
    }
  }

  for (const [uname, ts] of Object.entries(account.offHoursFollows || {})) {
    if (!ts || doneSet.has(uname)) continue;
    offHoursReview.push(followingMap.get(uname) || {
      username: uname,
      href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
      timestamp: Math.floor(ts / 1000),
    });
  }

  for (const [uname, tag] of Object.entries(tagsMap)) {
    if (tag === 'Unfollow' && !doneSet.has(uname) && !followerSet.has(uname) && !wlSet.has(uname)) {
      cleanupSet.add(uname);
      const base = followingMap.get(uname);
      cleanupQueue.push(base || {
        username: uname,
        href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
        timestamp: followedAtObj[uname] ? Math.floor(followedAtObj[uname] / 1000) : 0,
      });
    }
  }

  for (const [uname, ts] of Object.entries(followedAtObj)) {
    if (!ts || followerSet.has(uname) || doneSet.has(uname) || wlSet.has(uname)) continue;
    const entry = followingMap.get(uname) || {
      username: uname,
      href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
      timestamp: Math.floor(ts / 1000),
    };
    if (now - ts >= sevenDaysMs) {
      expired7d.push(entry);
      if (!cleanupSet.has(uname)) {
        cleanupSet.add(uname);
        cleanupQueue.push(entry);
      }
    } else {
      pending7d.push(entry);
    }
  }

  const verifiedKeepCount = (account.whitelist || []).filter((u) => mergedHist[u]?.isVerified).length;
  const queueCtx = { account, followerSet, engagedSet: new Set(), prSet, profileHistory: mergedHist, verifiedKeepCount };
  cleanupQueue.sort((a, b) => computeDeadWeightScore(b.username, queueCtx) - computeDeadWeightScore(a.username, queueCtx));
  expired7d.sort((a, b) => computeDeadWeightScore(b.username, queueCtx) - computeDeadWeightScore(a.username, queueCtx));

  return { cleanupQueue, expired7d, pending7d, offHoursReview, prAudit, prSet, followerSet };
}

function getHourlyDoneCount() {
  try {
    const raw = JSON.parse(sessionStorage.getItem('ig_insights_pace') || '[]');
    const cutoff = Date.now() - 3600 * 1000;
    const recent = Array.isArray(raw) ? raw.filter((t) => t > cutoff) : [];
    sessionStorage.setItem('ig_insights_pace', JSON.stringify(recent));
    return recent.length;
  } catch {
    return 0;
  }
}

function recordHourlyDone() {
  try {
    const raw = JSON.parse(sessionStorage.getItem('ig_insights_pace') || '[]');
    const cutoff = Date.now() - 3600 * 1000;
    const recent = Array.isArray(raw) ? raw.filter((t) => t > cutoff) : [];
    recent.push(Date.now());
    sessionStorage.setItem('ig_insights_pace', JSON.stringify(recent));
  } catch {
    // ignore
  }
}

let activeTab = 'notFollowingBack';
let displayLimit = 100;
let searchDebounceTimer = null;
let dashboardAnalysisCache = null;
let searchQuery = '';
let sortOrder = 'newest';
let tagFilter = 'all';
let ageFilter = 'all';
let visibilityFilter = 'all';
let mutualsFilter = 'all';
let relationFilter = 'all';
let hideVerifiedFilter = false;
let cutOnlyFilter = false;
let showMoreTools = false;
let showLiveEventsFeed = false;
let showStatusDrawer = false;
let triageEnabled = false;
let triageIndex = 0;
let triageCount = 0;
let lastTriageUndo = null;
let currentVisibleTriageList = [];

async function performTriageUndo(activeAccount) {
  if (!lastTriageUndo || !activeAccount) return;
  const u = lastTriageUndo;
  lastTriageUndo = null;
  activeAccount.tags = activeAccount.tags || {};
  activeAccount.mutedProfiles = activeAccount.mutedProfiles || {};
  activeAccount.whitelist = Array.isArray(activeAccount.whitelist) ? activeAccount.whitelist : [];
  activeAccount.doneUnfollowed = Array.isArray(activeAccount.doneUnfollowed) ? activeAccount.doneUnfollowed : [];
  if (u.prevTag) activeAccount.tags[u.username] = u.prevTag;
  else delete activeAccount.tags[u.username];
  if (u.prevMuted) activeAccount.mutedProfiles[u.username] = u.prevMuted;
  else delete activeAccount.mutedProfiles[u.username];
  if (u.prevWhitelisted && !activeAccount.whitelist.includes(u.username)) activeAccount.whitelist.push(u.username);
  else if (!u.prevWhitelisted) activeAccount.whitelist = activeAccount.whitelist.filter((x) => x !== u.username);
  if (u.prevDone && !activeAccount.doneUnfollowed.includes(u.username)) activeAccount.doneUnfollowed.push(u.username);
  else if (!u.prevDone) activeAccount.doneUnfollowed = activeAccount.doneUnfollowed.filter((x) => x !== u.username);
  triageIndex = Math.max(0, u.prevIndex || 0);
  triageCount = Math.max(0, triageCount - 1);
  await saveState(state);
  render();
}



function computeRelationshipTier(username, ctx) {
  const isF = ctx.followerSet.has(username);
  const isEng = ctx.engagedSet.has(username);
  const hasDm = Boolean(ctx.account?.lastDmAt?.[username] || ctx.account?.lastInteractionAt?.[username]);
  const hasReason = Boolean(ctx.account?.followReasons?.[username]);
  if (ctx.account?.whitelist?.includes(username) || (isF && (isEng || hasDm))) {
    return { key: 'inner', label: 'Inner Circle', tone: 'good' };
  }
  if (isF || hasDm || hasReason) {
    return { key: 'warm', label: 'Warm', tone: 'good' };
  }
  if (isEng) {
    return { key: 'quiet', label: 'Quiet Fan', tone: '' };
  }
  return { key: 'oneway', label: 'Silent One-Way', tone: 'warn' };
}

function computeDashboardVerdict(username, ctx) {
  const tag = ctx.account?.tags?.[username] || '';
  if (tag === 'Social Obligation') {
    return { key: 'muted_keep', label: 'Keep (Muted)', tone: '' };
  }
  if (ctx.account?.whitelist?.includes(username)) {
    return { key: 'keep', label: 'Keep', tone: 'good' };
  }
  const isF = ctx.followerSet.has(username);
  if (ctx.prSet.has(username) || ctx.profileHistory?.[username]?.isPrRisk) {
    return { key: 'cut', label: isF ? 'Cut · Remove Follower' : 'Cut (PR Risk)', tone: 'warn' };
  }
  if (ctx.profileHistory?.[username]?.unavailable) {
    return { key: 'cut', label: 'Cut (Gone)', tone: 'warn' };
  }
  const fAt = ctx.account?.followedAt?.[username];
  if (fAt && !isF) {
    const days = Math.max(1, Math.ceil((Date.now() - fAt) / 86400000));
    if (days <= 7) return { key: 'pending', label: `Day ${days}/7`, tone: '' };
  }
  if (!isF) {
    const hasDm = Boolean(ctx.account?.lastDmAt?.[username] || ctx.account?.lastInteractionAt?.[username]);
    const hasReason = Boolean(ctx.account?.followReasons?.[username]);
    if (!hasDm && !hasReason) {
      return { key: 'cut', label: 'Cut (Forgotten)', tone: 'warn' };
    }
    return { key: 'review', label: 'Review', tone: '' };
  }
  if (Number(ctx.mutualDragScore) >= 45) {
    return { key: 'review', label: 'Review Mutual', tone: 'warn' };
  }
  return { key: 'keep', label: 'Mutual', tone: 'good' };
}
let statusBanner = null;
let gridPreviewImages = [];
let showGridSafeZones = true;
let gridAspectRatio = '1:1';
let aiLastOutput = '';
let aiLastSource = '';
let paAiStrategy = '';
let paAiSource = '';
let paCrossPack = '';
let paCrossPackSource = '';
let compareOlderId = '';
let compareNewerId = '';

function logTodayActivity(delta = 1) {
  const key = new Date().toISOString().slice(0, 10);
  state.activityLog = state.activityLog || {};
  state.activityLog[key] = (Number(state.activityLog[key]) || 0) + delta;
}

function computeStreakAndToday(activityLog = {}) {
  const todayKey = new Date().toISOString().slice(0, 10);
  const todayCount = Number(activityLog?.[todayKey]) || 0;
  let streak = 0;
  const d = new Date();
  if (todayCount === 0) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 60; i += 1) {
    const k = d.toISOString().slice(0, 10);
    if ((Number(activityLog?.[k]) || 0) > 0) {
      streak += 1;
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return { streak, todayCount };
}



const DEAL_STATUSES = ['Lead', 'Pitched', 'Negotiating', 'Contracted', 'Delivered', 'Paid'];

const VIRAL_HOOKS = [
  { tag: 'Mistake', text: 'Stop doing this if you want faster results with [topic]:' },
  { tag: 'Secret', text: 'Nobody talks about this 1 trick for [topic]…' },
  { tag: '3-Step List', text: '3 things I wish I knew before starting [topic]:' },
  { tag: 'Transformation', text: 'How I went from [before] to [after] in 30 days:' },
  { tag: 'Unpopular', text: 'Unpopular opinion: [common advice] is actually holding you back.' },
  { tag: 'Storytime', text: 'The moment I realized [lesson] changed everything:' },
  { tag: 'Myth-Buster', text: 'You don’t need [expensive thing] to grow with [topic]—here’s why:' },
];

function getCurrentRoute() {
  const hash = window.location.hash || '#/dashboard';
  const clean = hash.replace(/^#\/?/, '').split('?')[0].toLowerCase();
  return ['dashboard', 'focus', 'pa', 'toolkit', 'deals', 'import', 'history', 'pro', 'policy'].includes(clean) ? clean : 'dashboard';
}

function getActiveAccount() {
  return state.accounts.find((a) => a.id === state.activeAccountId) || state.accounts[0];
}

function isPro() {
  return Boolean(state.pro?.active);
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme === 'light' ? 'light' : 'dark');
}

function setBanner(type, message) {
  statusBanner = { type, message };
}

function clearBanner() {
  statusBanner = null;
}

function getLatestSnapshots() {
  const account = getActiveAccount();
  const sorted = [...(account?.snapshots || [])].sort((a, b) => b.createdAt - a.createdAt);
  return {
    current: sorted[0] || null,
    previous: sorted[1] || null,
    all: sorted,
  };
}

function filterAndSortUsers(list, tagsMap = {}, dealsMap = {}, profileHistory = {}, deadWeightMap = {}, relationMap = {}, verdictMap = {}, mutualDragMap = {}) {
  const q = searchQuery.trim().toLowerCase();
  let filtered = q ? list.filter((u) => u.username.includes(q)) : [...list];
  if (tagFilter === 'untagged') {
    filtered = filtered.filter((u) => !tagsMap[u.username]);
  } else if (tagFilter !== 'all') {
    filtered = filtered.filter((u) => (tagsMap[u.username] || '') === tagFilter);
  }
  if (visibilityFilter === 'public') {
    filtered = filtered.filter((u) => profileHistory?.[u.username]?.isPrivate === false);
  } else if (visibilityFilter === 'private') {
    filtered = filtered.filter((u) => profileHistory?.[u.username]?.isPrivate === true);
  } else if (visibilityFilter === 'unknown') {
    filtered = filtered.filter((u) => typeof profileHistory?.[u.username]?.isPrivate !== 'boolean');
  }
  if (mutualsFilter === 'has_mutuals') {
    filtered = filtered.filter((u) => profileHistory?.[u.username]?.hasMutuals === true);
  } else if (mutualsFilter === 'no_mutuals') {
    filtered = filtered.filter((u) => profileHistory?.[u.username]?.hasMutuals === false);
  }
  if (relationFilter !== 'all') {
    filtered = filtered.filter((u) => relationMap?.[u.username]?.key === relationFilter);
  }
  if (hideVerifiedFilter) {
    filtered = filtered.filter((u) => profileHistory?.[u.username]?.isVerified !== true);
  }
  if (cutOnlyFilter) {
    filtered = filtered.filter((u) => verdictMap?.[u.username]?.key === 'cut');
  }
  if (ageFilter !== 'all') {
    const nowSec = Math.floor(Date.now() / 1000);
    const cutoffDays = ageFilter === '30d' ? 30 : ageFilter === '6m' ? 180 : 365;
    const cutoffSec = nowSec - cutoffDays * 86400;
    filtered = filtered.filter((u) => u.timestamp > 0 && u.timestamp <= cutoffSec);
  }
  if (sortOrder === 'az') {
    filtered.sort((a, b) => a.username.localeCompare(b.username));
  } else if (sortOrder === 'oldest') {
    filtered.sort((a, b) => (a.timestamp - b.timestamp) || a.username.localeCompare(b.username));
  } else if (sortOrder === 'er_desc') {
    filtered.sort((a, b) => ((b.er ?? -1) - (a.er ?? -1)) || a.username.localeCompare(b.username));
  } else if (sortOrder === 'followers_desc') {
    filtered.sort((a, b) => ((b.followers ?? -1) - (a.followers ?? -1)) || a.username.localeCompare(b.username));
  } else if (sortOrder === 'deal_desc') {
    filtered.sort((a, b) => ((dealsMap[b.username]?.amount ?? -1) - (dealsMap[a.username]?.amount ?? -1)) || a.username.localeCompare(b.username));
  } else if (sortOrder === 'deadweight_desc') {
    filtered.sort((a, b) => ((deadWeightMap[b.username] ?? 0) - (deadWeightMap[a.username] ?? 0)) || a.username.localeCompare(b.username));
  } else if (sortOrder === 'mutualdrag_desc') {
    filtered.sort((a, b) => ((mutualDragMap[b.username] ?? 0) - (mutualDragMap[a.username] ?? 0)) || a.username.localeCompare(b.username));
  } else {
    filtered.sort((a, b) => (b.timestamp - a.timestamp) || a.username.localeCompare(b.username));
  }
  return filtered;
}

function renderGrowthChart(snapshots) {
  if (!Array.isArray(snapshots) || snapshots.length < 2) return '';
  const ordered = [...snapshots].sort((a, b) => a.createdAt - b.createdAt).slice(-12);
  const w = 640;
  const h = 150;
  const pad = 22;
  const maxVal = Math.max(
    1,
    ...ordered.map((s) => Math.max(s.followers.length, s.following.length))
  );

  const toPoints = (getter) =>
    ordered
      .map((s, idx) => {
        const x = pad + (idx / Math.max(1, ordered.length - 1)) * (w - pad * 2);
        const y = h - pad - (getter(s) / maxVal) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return `
    <div class="card" style="margin-bottom:20px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <strong>Growth Trend (Last ${ordered.length} Snapshots)</strong>
        <span class="user-meta">
          <span style="color:#3dd6b5;">● Followers</span> &nbsp;
          <span style="color:#ec4899;">● Following</span>
        </span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:140px; display:block;">
        <polyline fill="none" stroke="#3dd6b5" stroke-width="3" points="${toPoints((s) => s.followers.length)}" />
        <polyline fill="none" stroke="#ec4899" stroke-width="2.5" stroke-dasharray="5 4" points="${toPoints((s) => s.following.length)}" />
      </svg>
    </div>
  `;
}

function renderBanner() {
  if (!statusBanner) return '';
  return `<div class="alert alert-${escapeHtml(statusBanner.type)}">${escapeHtml(statusBanner.message)}</div>`;
}

function renderSidebarChrome() {
  const select = document.getElementById('account-select');
  if (select) {
    select.innerHTML = state.accounts
      .map(
        (acc) => {
          const pMap = { instagram: 'IG', threads: 'TH', tiktok: 'TT', twitter: 'X', x: 'X', linkedin: 'LI', youtube: 'YT' };
          const pRaw = (acc.platform || 'instagram').toLowerCase();
          const pTag = pMap[pRaw] || pRaw.slice(0, 2).toUpperCase();
          return `<option value="${escapeHtml(acc.id)}" ${acc.id === state.activeAccountId ? 'selected' : ''}>${escapeHtml(acc.name)} · ${escapeHtml(pTag)}</option>`;
        }
      )
      .join('');
  }
  const personaSelect = document.getElementById('persona-select');
  if (personaSelect) {
    const activeAcc = getActiveAccount();
    const curPersona = PERSONA_MODES.includes(activeAcc?.persona) ? activeAcc.persona : 'all';
    personaSelect.value = curPersona;
  }
  const badge = document.getElementById('pro-nav-badge');
  if (badge) {
    badge.textContent = isPro() ? 'Active' : 'Upgrade';
    badge.style.color = isPro() ? 'var(--success)' : 'var(--accent)';
  }
}

function renderDashboard() {
  const account = getActiveAccount();
  const { current, previous, all } = getLatestSnapshots();

  if (!current) {
    const saved = account.savedProfiles || [];
    const tagsMap = account.tags || {};
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Follower &amp; Unfollower Dashboard</h1>
          <p class="page-subtitle">Profile: <strong>${escapeHtml(account.name)}</strong> — Import your official Data Export or save profiles from Instagram.</p>
        </div>
      </div>
      ${renderBanner()}
      <div class="card empty-state" style="margin-bottom:20px; padding:34px 28px; text-align:center;">
        <div class="section-eyebrow" style="margin-bottom:8px;">100% Local · No Password · Zero Automation</div>
        <h2 style="margin:0 0 10px; font-size:22px; letter-spacing:-0.02em;">See who isn’t following back in 60 seconds</h2>
        <p style="max-width:520px; margin:0 auto 22px; color:var(--text-secondary, rgba(255,255,255,0.72)); line-height:1.5;">
          Everything runs privately in your browser for <strong>${escapeHtml(account.name)}</strong>.
          Request your official <strong>JSON</strong> followers &amp; following export from Meta, then drop the ZIP here.
        </p>
        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; margin-bottom:20px;">
          <a href="#/import" class="btn btn-primary">Import Meta ZIP</a>
          <a href="https://accountscenter.instagram.com/info_and_permissions/dyi/" target="_blank" rel="noopener noreferrer" class="btn">Request Meta Export ↗</a>
          <button id="load-demo-btn" class="btn" type="button">Try Demo Snapshot</button>
        </div>
        <div class="hairline-list" style="max-width:460px; margin:0 auto; text-align:left;">
          <div class="hairline-row"><span class="user-meta"><strong>Step 1.</strong> Meta Accounts Center → Download your information → JSON (All time)</span></div>
          <div class="hairline-row"><span class="user-meta"><strong>Step 2.</strong> Click Import Meta ZIP above to audit not-backs, PR flags, and safe cleanup</span></div>
        </div>
      </div>

      ${saved.length > 0 ? `
        <div class="card">
          <h3 style="margin-top:0;">Saved CRM Watchlist (${saved.length})</h3>
          <div class="user-list">
            ${saved.map((u) => `
              <div class="user-row">
                <div class="user-info">
                  ${renderAvatarMarkup(u.username, account)}
                  <div>
                    <div class="username">@${escapeHtml(u.username)} ${tagsMap[u.username] ? `<span class="policy-pill" style="margin-left:6px;">${escapeHtml(tagsMap[u.username])}</span>` : ''}</div>
                    <div class="user-meta">Saved ${escapeHtml(formatDate(u.timestamp, true))}</div>
                  </div>
                </div>
                <div class="user-actions">
                  <button type="button" class="btn btn-sm btn-danger remove-saved-btn" data-username="${escapeHtml(u.username)}">Remove</button>
                  <a href="${escapeHtml(sanitizeUrl(u.href))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Open Profile ↗</a>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;
  }

  const cacheKey = `${account.id}:${current.id}:${previous?.id || ''}:${account.snapshots.length}:${account.whitelist.length}:${Object.keys(account.tags || {}).length}`;
  if (!dashboardAnalysisCache || dashboardAnalysisCache.key !== cacheKey) {
    const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
    const churnMap = new Map();
    const churnTimelineMap = new Map();
    const loyalCountMap = new Map();
    const userObjMap = new Map();
    const ascSnaps = [...all].reverse();
    ascSnaps.forEach((snap, sIdx) => {
      const fSet = new Set();
      for (const u of (snap.followers || [])) {
        fSet.add(u.username);
        userObjMap.set(u.username, u);
        loyalCountMap.set(u.username, (loyalCountMap.get(u.username) || 0) + 1);
        const curTl = churnTimelineMap.get(u.username) || { firstSeenAt: snap.createdAt, unfollowedAt: null };
        if (!curTl.firstSeenAt) curTl.firstSeenAt = snap.createdAt;
        churnTimelineMap.set(u.username, curTl);
      }
      if (sIdx > 0) {
        const prevSet = new Set((ascSnaps[sIdx - 1].followers || []).map((u) => u.username));
        for (const prevUser of prevSet) {
          if (!fSet.has(prevUser)) {
            churnMap.set(prevUser, (churnMap.get(prevUser) || 0) + 1);
            const tl = churnTimelineMap.get(prevUser) || { firstSeenAt: ascSnaps[sIdx - 1].createdAt, unfollowedAt: snap.createdAt };
            tl.unfollowedAt = snap.createdAt;
            churnTimelineMap.set(prevUser, tl);
          }
        }
        for (const curUser of fSet) {
          if (!prevSet.has(curUser) && churnMap.has(curUser)) {
            churnMap.set(curUser, churnMap.get(curUser) + 1);
          }
        }
      }
    });
    const serialChurners = Array.from(churnMap.entries())
      .filter(([, count]) => count >= 2)
      .map(([uname]) => userObjMap.get(uname))
      .filter(Boolean);
    const loyalFans = ascSnaps.length >= 2
      ? Array.from(loyalCountMap.entries())
          .filter(([, count]) => count === ascSnaps.length)
          .map(([uname]) => userObjMap.get(uname))
          .filter(Boolean)
      : [];
    dashboardAnalysisCache = { key: cacheKey, analysis, serialChurners, loyalFans, churnMap, churnTimelineMap };
  }
  const { analysis, serialChurners, loyalFans, churnMap, churnTimelineMap } = dashboardAnalysisCache;
  const followerDelta = previous ? current.followers.length - previous.followers.length : null;
  const followingDelta = previous ? current.following.length - previous.following.length : null;

  const whitelistedUsers = (current.following || []).filter((u) =>
    account.whitelist.includes(u.username)
  );

  const doneSet = new Set(account.doneUnfollowed || []);
  const pendingNotFollowingBack = analysis.notFollowingBack.filter((u) => !doneSet.has(u.username));
  const { cleanupQueue, expired7d, pending7d, offHoursReview, prAudit, prSet, followerSet } = buildFollowQueues(account, current);

  const mergedProfileHistory = getMergedProfileHistory(account);
  const notFollowingBackPublic = pendingNotFollowingBack.filter((u) => mergedProfileHistory[u.username]?.isPrivate === false);
  const notFollowingBackPrivate = pendingNotFollowingBack.filter((u) => mergedProfileHistory[u.username]?.isPrivate === true);
  const notFollowingBackUnscanned = pendingNotFollowingBack.filter((u) => typeof mergedProfileHistory[u.username]?.isPrivate !== 'boolean');

  const allTabConfig = [
    { key: 'notFollowingBack', label: 'Not Following Back', list: pendingNotFollowingBack },
    { key: 'cleanupQueue', label: 'To Unfollow', list: cleanupQueue },
    { key: 'expired7d', label: 'Expired Grace (7d+)', list: expired7d },
    { key: 'prAudit', label: 'Risky Accounts', list: prAudit },
    { key: 'pending7d', label: 'Pending (7d)', list: pending7d },
    { key: 'offHoursReview', label: 'Off-Hours Review', list: offHoursReview },
    { key: 'unfollowedSinceLast', label: 'Unfollowed You', list: analysis.unfollowedSinceLast },
    { key: 'newFollowersSinceLast', label: 'New Followers', list: analysis.newFollowersSinceLast },
    { key: 'serialChurners', label: 'Serial Churners', list: serialChurners },
    { key: 'loyalFans', label: 'Loyal Fans', list: loyalFans },
    { key: 'fans', label: "You Don't Follow Back", list: analysis.fans },
    { key: 'mutuals', label: 'Mutuals', list: analysis.mutuals },
    { key: 'mutualAudit', label: 'Inactive Mutuals', list: [] },
    { key: 'whitelisted', label: 'Whitelisted', list: whitelistedUsers },
    { key: 'pendingRequests', label: 'Pending Requests', list: analysis.pendingRequests },
    { key: 'stalePendingRequests', label: 'Stale Requests (30d+)', list: analysis.stalePendingRequests },
    { key: 'topEngaged', label: 'Top Engaged', list: analysis.topEngaged },
    { key: 'warmCollabs', label: 'Warm Collabs', list: analysis.warmCollabs },
    { key: 'savedProfiles', label: 'Saved Watchlist', list: account.savedProfiles || [] },
  ];

  const tagsMap = account.tags || {};
  const engagedSet = new Set((analysis.topEngaged || []).map((u) => u.username));
  const verifiedKeepCount = (account.whitelist || []).filter((u) => mergedProfileHistory[u]?.isVerified).length;
  const dwCtx = { followerSet, engagedSet, prSet, account, profileHistory: mergedProfileHistory, verifiedKeepCount };

  const mutualAuditBreakdownMap = {};
  const mutualAudit = [];
  for (const u of (analysis.mutuals || [])) {
    if (doneSet.has(u.username)) continue;
    const bd = computeMutualDragBreakdown(u.username, { ...dwCtx, userTimestamp: u.timestamp });
    mutualAuditBreakdownMap[u.username] = bd;
    if (!bd.shielded && (bd.score >= 25 || bd.severePr || bd.isZeroContext30d || mergedProfileHistory[u.username]?.unavailable)) {
      mutualAudit.push(u);
    }
  }
  mutualAudit.sort((a, b) => (mutualAuditBreakdownMap[b.username]?.score || 0) - (mutualAuditBreakdownMap[a.username]?.score || 0));
  const mutualAuditTab = allTabConfig.find((t) => t.key === 'mutualAudit');
  if (mutualAuditTab) mutualAuditTab.list = mutualAudit;

  const personaKey = PERSONA_MODES.includes(account.persona) ? account.persona : 'all';
  const personaCfg = PERSONA_CONFIG[personaKey] || PERSONA_CONFIG.all;
  const tabConfig = personaCfg.tabs
    ? allTabConfig.filter((t) => personaCfg.tabs.includes(t.key))
    : allTabConfig;

  const activeTabObj = tabConfig.find((t) => t.key === activeTab) || tabConfig[0];
  const deadWeightMap = {};
  const mutualDragMap = {};
  const relationMap = {};
  const verdictMap = {};
  for (const u of activeTabObj.list) {
    const md = mutualAuditBreakdownMap[u.username]
      ? mutualAuditBreakdownMap[u.username].score
      : computeMutualDragScore(u.username, { ...dwCtx, userTimestamp: u.timestamp });
    mutualDragMap[u.username] = md;
    const rowCtx = { ...dwCtx, churnCount: churnMap?.get(u.username) || 0, mutualDragScore: md };
    deadWeightMap[u.username] = computeDeadWeightScore(u.username, rowCtx);
    relationMap[u.username] = computeRelationshipTier(u.username, dwCtx);
    verdictMap[u.username] = computeDashboardVerdict(u.username, rowCtx);
  }
  const visibleUsers = filterAndSortUsers(activeTabObj.list, tagsMap, account.creatorDeals || {}, mergedProfileHistory, deadWeightMap, relationMap, verdictMap, mutualDragMap);
  currentVisibleTriageList = visibleUsers;
  if (triageIndex >= visibleUsers.length) triageIndex = Math.max(0, visibleUsers.length - 1);

  const deltaHtml = (val) => {
    if (val === null) return '<div class="stat-delta">First snapshot</div>';
    if (val === 0) return '<div class="stat-delta">No change since last</div>';
    const cls = val > 0 ? 'up' : 'down';
    const sign = val > 0 ? '+' : '';
    return `<div class="stat-delta ${cls}">${sign}${val} since last snapshot</div>`;
  };

  const followerTimestamps = (current.followers || []).map((u) => u.timestamp).filter((t) => t > 0);
  const oldestFollowerSec = followerTimestamps.length > 0 ? Math.min(...followerTimestamps) : 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const looksLikeOneYearExport =
    (current.followers || []).length >= 20 &&
    oldestFollowerSec > 0 &&
    nowSec - oldestFollowerSec <= 380 * 86400;

  const lastFullSnap = all.find((s) => s.source !== 'live-modal-diff') || current;
  const fullAgeDays = Math.max(0, Math.floor((Date.now() - (lastFullSnap.createdAt || Date.now())) / 86400000));
  const liveEventsSinceFull = (Array.isArray(account.liveEvents) ? account.liveEvents : [])
    .filter((ev) => ev && (ev.at || 0) >= (lastFullSnap.createdAt || 0));

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">${escapeHtml(account.name)} — Dashboard <span class="policy-pill" style="vertical-align:middle; margin-left:6px;">${escapeHtml(personaCfg.label)}</span></h1>
        <p class="page-subtitle">Full snapshot: ${fullAgeDays === 0 ? 'Today' : `${fullAgeDays}d ago`} (${escapeHtml(formatDateTime(lastFullSnap.createdAt))})${account.liveSyncChanges ? ` · <span style="color:#30d158;">● ${account.liveSyncChanges} live updates</span>` : ''}${(() => {
          const { streak, todayCount } = computeStreakAndToday(state.activityLog);
          return ` · ${streak}d streak · Today: ${todayCount}/20`;
        })()}</p>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button id="cmd-palette-btn" class="btn" type="button" title="Quick Command Bar (Cmd+K or /)">⌘K Quick Jump</button>
        <button id="check-live-ig-btn" class="btn" type="button" title="Open Instagram Notifications to auto-sync recent followers live">Check Live on IG ↗</button>
        <a href="#/import" class="btn btn-primary">+ New Snapshot</a>
      </div>
    </div>

    ${renderBanner()}
    ${(() => {
      const brief = computePersonalPaBrief(account, state, activeProfileCache);
      const nowMs = Date.now();
      const dueFollowUps = Object.entries(account.followUps || {}).filter(([, ts]) => ts && ts <= nowMs).map(([u]) => `@${u}`);
      const recentBacks = (account.recentFollowBacks || []).filter((r) => nowMs - r.at <= 14 * 86400000).map((r) => `@${r.username}`);
      const hasWarn = fullAgeDays >= 14 || looksLikeOneYearExport || prAudit.length > 0 || dueFollowUps.length > 0;
      const summaryParts = [
        `${prAudit.length} risky`,
        `${cleanupQueue.length} to unfollow`,
        `${notFollowingBackPublic.length} public / ${notFollowingBackPrivate.length} private`,
      ];
      if (liveEventsSinceFull.length > 0) summaryParts.unshift(`${liveEventsSinceFull.length} live changes`);
      if (fullAgeDays >= 14) summaryParts.push(`baseline ${fullAgeDays}d old`);
      if (looksLikeOneYearExport) summaryParts.push('partial 1y export');
      if (dueFollowUps.length > 0) summaryParts.push(`${dueFollowUps.length} due`);

      const drawerItems = [];
      drawerItems.push(`<div class="hairline-row"><span><strong>Action Center (${escapeHtml(brief.greeting)})</strong> · ${prAudit.length} PR flags · ${cleanupQueue.length} queued cuts</span><a href="#/pa" class="btn btn-sm btn-primary">Open</a></div>`);
      if (liveEventsSinceFull.length > 0) {
        const fBacks = liveEventsSinceFull.filter((e) => e.type === 'follow_back').length;
        const unfs = liveEventsSinceFull.filter((e) => e.type === 'unfollow').length;
        const spotted = liveEventsSinceFull.filter((e) => e.type === 'spot_unfollower').length;
        const lParts = [];
        if (fBacks > 0) lParts.push(`+${fBacks} followed back`);
        if (unfs > 0) lParts.push(`-${unfs} unfollowed`);
        if (spotted > 0) lParts.push(`${spotted} unfollowers spotted`);
        if (lParts.length === 0) lParts.push(`${liveEventsSinceFull.length} live change(s)`);
        const latestEv = liveEventsSinceFull[0];
        const typeLabel = { follow_back: 'Followed Back', unfollow: 'Unfollowed', spot_unfollower: 'Unfollower Spotted', new_following: 'Following' };
        drawerItems.push(`<div class="hairline-row"><span><strong>Live Since Export:</strong> ${escapeHtml(lParts.join(' · '))} · latest @${escapeHtml(latestEv.username)}</span><span style="display:flex; gap:6px;"><button id="toggle-live-events-btn" type="button" class="btn btn-sm">${showLiveEventsFeed ? 'Hide Feed' : `Feed (${liveEventsSinceFull.length})`}</button><button id="clear-live-events-btn" type="button" class="btn btn-sm">Clear</button></span></div>`);
        if (showLiveEventsFeed) {
          drawerItems.push(`<div style="display:flex; flex-direction:column; gap:4px; max-height:180px; overflow:auto; padding:4px 0 8px;">${liveEventsSinceFull.slice(0, 25).map((ev) => `<div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;"><span>${escapeHtml(typeLabel[ev.type] || ev.type)} · <strong>@${escapeHtml(ev.username)}</strong>${ev.followedBackInDays !== undefined && ev.followedBackInDays !== null ? ` (${ev.followedBackInDays}d)` : ''}</span><span style="display:flex; gap:8px; align-items:center;"><span class="user-meta">${escapeHtml(formatDateTime(ev.at))}</span><a href="https://www.instagram.com/${encodeURIComponent(ev.username)}/" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Open</a></span></div>`).join('')}</div>`);
        }
      }
      if (recentBacks.length > 0 || dueFollowUps.length > 0) {
        const fParts = [];
        if (recentBacks.length > 0) fParts.push(`Followed Back: ${escapeHtml(recentBacks.slice(0, 5).join(', '))}`);
        if (dueFollowUps.length > 0) fParts.push(`Due Follow-Ups (${dueFollowUps.length}): ${escapeHtml(dueFollowUps.slice(0, 5).join(', '))}`);
        drawerItems.push(`<div class="hairline-row"><span>${fParts.join(' · ')}</span></div>`);
      }
      if (fullAgeDays >= 14) {
        drawerItems.push(`<div class="hairline-row"><span><strong>Baseline is ${fullAgeDays}d old.</strong> Run Check Live on IG or import a fresh Meta ZIP.</span><a href="#/import" class="btn btn-sm">Import</a></div>`);
      }
      if (looksLikeOneYearExport) {
        drawerItems.push(`<div class="hairline-row"><span><strong>Partial Export:</strong> Followers list spans ~1 year. Re-export with Date range set to All time.</span></div>`);
      }
      const hist = mergedProfileHistory;
      let backSum = 0, backCnt = 0, cutSum = 0, cutCnt = 0;
      for (const [uname, h] of Object.entries(hist)) {
        if (!h?.following || h?.followers === null || h?.followers === undefined) continue;
        const r = h.followers / Math.max(1, h.following);
        if (followerSet.has(uname)) { backSum += r; backCnt += 1; } else { cutSum += r; cutCnt += 1; }
      }
      const dnaPart = (backCnt + cutCnt >= 3)
        ? ` · Follower DNA: Back ${backCnt ? (backSum / backCnt).toFixed(1) : '—'}x vs Not-Back ${cutCnt ? (cutSum / cutCnt).toFixed(1) : '—'}x`
        : '';
      const cleanupImpact = cleanupQueue.length > 0
        ? (() => {
            const curF = current.following.length;
            const afterF = Math.max(0, curF - cleanupQueue.length);
            const curR = (current.followers.length / Math.max(1, curF)).toFixed(2);
            const afterR = (current.followers.length / Math.max(1, afterF)).toFixed(2);
            return ` · After Cleanup: ${curF}→${afterF} (${curR}x→${afterR}x)`;
          })()
        : '';
      drawerItems.push(`<div class="hairline-row"><span><strong>Not Back Split:</strong> ${notFollowingBackPublic.length} Public · ${notFollowingBackPrivate.length} Private · ${notFollowingBackUnscanned.length} Unscanned${dnaPart}${cleanupImpact}</span></div>`);

      return `
        <div class="status-strip">
          <div class="status-strip-row">
            <div class="status-strip-items">
              <span class="status-dot${hasWarn ? ' warn' : ''}" aria-hidden="true"></span>
              <span>${escapeHtml(summaryParts.join(' · '))}</span>
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              <a href="#/focus" class="btn btn-sm">Focus</a>
              <a href="#/pa" class="btn btn-sm">Action Center</a>
              <button id="toggle-status-drawer-btn" type="button" class="btn btn-sm">${showStatusDrawer ? 'Hide Details' : 'Details'}</button>
            </div>
          </div>
          ${showStatusDrawer ? `<div class="status-strip-drawer"><div class="hairline-list">${drawerItems.join('')}</div></div>` : ''}
        </div>
      `;
    })()}

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">Followers</div>
        <div class="stat-value">${current.followers.length.toLocaleString()}</div>
        ${deltaHtml(followerDelta)}
      </div>
      <div class="stat-card">
        <div class="stat-label">Following</div>
        <div class="stat-value">${current.following.length.toLocaleString()}</div>
        ${deltaHtml(followingDelta)}
      </div>
      <div class="stat-card">
        <div class="stat-label">Not Following Back</div>
        <div class="stat-value">${analysis.notFollowingBack.length.toLocaleString()}</div>
        <div class="stat-delta">${analysis.whitelistedCount} whitelisted · ${cleanupQueue.length} queued · ${pending7d.length} pending</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Unfollowed You</div>
        <div class="stat-value">${analysis.unfollowedSinceLast.length.toLocaleString()}</div>
        <div class="stat-delta">${previous ? 'Compared to previous snapshot' : 'Need 2+ snapshots'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Follow-Back Ratio</div>
        <div class="stat-value">${analysis.followBackRatio}%</div>
        <div class="stat-delta">${analysis.mutuals.length.toLocaleString()} mutuals</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Risky Accounts</div>
        <div class="stat-value">${prAudit.length}</div>
        <div class="stat-delta">${doneSet.size} cleaned up · ${cleanupQueue.length} queued</div>
      </div>
    </div>

    ${renderGrowthChart(account.snapshots)}

    ${state.accounts.length > 1 ? `
      <div class="card" style="padding:14px 16px; margin-bottom:14px;">
        <div class="clean-card-head">
          <strong class="clean-card-title">All Workspaces (${state.accounts.length})</strong>
        </div>
        <div class="hairline-list">
          ${state.accounts.map((acc) => {
            const s = [...(acc.snapshots || [])].sort((a, b) => b.createdAt - a.createdAt)[0];
            const fCnt = s?.followers?.length || 0;
            const fgCnt = s?.following?.length || 0;
            const prCnt = Object.keys(acc.prFlags || {}).length;
            return `<div class="hairline-row"><span><strong>${escapeHtml(acc.name)}</strong></span><span class="user-meta">${fCnt} followers · ${fgCnt} following · ${prCnt} PR flags</span></div>`;
          }).join('')}
        </div>
      </div>
    ` : ''}

    ${mutualAudit.length > 0 ? `
      <div class="card" style="padding:14px 16px; margin-bottom:16px;">
        <div class="clean-card-head">
          <strong class="clean-card-title">Inactive Mutuals (${mutualAudit.length})</strong>
          <button id="start-mutual-audit-btn" class="btn btn-sm btn-primary" type="button" data-users="${escapeHtml(mutualAudit.slice(0, 100).map((r) => r.username).join(','))}">Audit Top ${Math.min(100, mutualAudit.length)}</button>
        </div>
        <div class="hairline-list">
          ${mutualAudit.slice(0, 5).map((r) => {
            const bd = mutualAuditBreakdownMap[r.username] || { score: 0, reasons: [] };
            const reasonsText = Array.isArray(bd.reasons) && bd.reasons.length > 0 ? bd.reasons.join(' · ') : '';
            return `
            <div class="hairline-row">
              <span><strong>@${escapeHtml(r.username)}</strong>${reasonsText ? ` <span class="user-meta">${escapeHtml(reasonsText)}</span>` : ''}</span>
              <span class="policy-pill">Score ${bd.score ?? 0}</span>
            </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : ''}

    <div class="card">
      ${(() => {
        const primaryKeys = ['notFollowingBack', 'mutualAudit', 'cleanupQueue', 'prAudit', 'mutuals'];
        const primaryTabs = primaryKeys.map((k) => tabConfig.find((t) => t.key === k)).filter(Boolean);
        const overflowTabs = tabConfig.filter((t) => !primaryKeys.includes(t.key));
        const activeInOverflow = overflowTabs.some((t) => t.key === activeTabObj.key);
        return `
          <div class="segmented-bar" role="tablist">
            <div class="segmented-control">
              ${primaryTabs.map((t) => `
                <button
                  type="button"
                  class="seg-btn tab-btn${t.key === activeTabObj.key ? ' active' : ''}${t.list.length === 0 ? ' is-empty' : ''}"
                  data-tab="${escapeHtml(t.key)}"
                >${escapeHtml(t.label)} <span class="user-meta" style="opacity:0.75;">(${t.list.length.toLocaleString()})</span></button>
              `).join('')}
            </div>
            ${overflowTabs.length > 0 ? `
              <select id="more-tabs-select" class="select${activeInOverflow ? ' btn-primary' : ''}" aria-label="More views">
                <option value="" ${activeInOverflow ? '' : 'selected'}>More Views…</option>
                ${overflowTabs.map((t) => `<option value="${escapeHtml(t.key)}" ${t.key === activeTabObj.key ? 'selected' : ''}>${escapeHtml(t.label)} (${t.list.length.toLocaleString()})</option>`).join('')}
              </select>
            ` : ''}
          </div>
        `;
      })()}

      <div class="toolbar sticky-toolbar" style="flex-direction:column; align-items:stretch; gap:8px;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <input
            id="search-input"
            type="search"
            class="input input-search"
            style="flex:1; min-width:180px;"
            placeholder="Search @username..."
            value="${escapeHtml(searchQuery)}"
          >
          <select id="sort-select" class="select" aria-label="Sort order">
            <option value="newest" ${sortOrder === 'newest' ? 'selected' : ''}>Newest First</option>
            <option value="oldest" ${sortOrder === 'oldest' ? 'selected' : ''}>Oldest First</option>
            <option value="az" ${sortOrder === 'az' ? 'selected' : ''}>Username A–Z</option>
            <option value="er_desc" ${sortOrder === 'er_desc' ? 'selected' : ''}>Highest ER %</option>
            <option value="followers_desc" ${sortOrder === 'followers_desc' ? 'selected' : ''}>Most Followers</option>
            <option value="deal_desc" ${sortOrder === 'deal_desc' ? 'selected' : ''}>Highest Deal ₹</option>
            <option value="deadweight_desc" ${sortOrder === 'deadweight_desc' ? 'selected' : ''}>Suggested Unfollows</option>
            <option value="mutualdrag_desc" ${sortOrder === 'mutualdrag_desc' ? 'selected' : ''}>Low Engagement</option>
          </select>
          ${cleanupQueue.length > 0
            ? `<select id="cleanup-bucket-select" class="select" aria-label="Cleanup bucket" title="Choose which category to clean first">
                <option value="all">All Cuts (${cleanupQueue.length})</option>
                <option value="pr">Risky Accounts</option>
                <option value="tagged">Tagged Unfollow</option>
                <option value="overdue">Expired Grace (7d+)</option>
              </select><button id="start-guided-cleanup-btn" class="btn btn-sm btn-primary" type="button" title="Launch Guided Priority Cleanup (top 100 highest-ROI unfollows with Auto-Refill)">Guided (${Math.min(100, cleanupQueue.length)})</button>`
            : (pendingNotFollowingBack.length > 0 ? `<button id="auto-pick-cuts-btn" class="btn btn-sm btn-primary" type="button" title="Auto-select top 100 highest Dead-Weight cuts & start Guided Cleanup">Pick Top 100</button>` : '')}
          ${pendingNotFollowingBack.length > 0 ? `<button id="start-modal-cleanup-btn" class="btn btn-sm" type="button" title="Open Instagram Following modal with In-Modal Cleanup Mode">Modal Cleanup ↗</button>` : ''}
          <button id="cut-only-btn" class="btn btn-sm${cutOnlyFilter ? ' btn-primary' : ''}" type="button" title="Show only Suggested Unfollow accounts">Cut Only</button>
          <button id="triage-toggle-btn" class="btn btn-sm${triageEnabled ? ' btn-primary' : ''}" type="button" title="Keyboard Speed Triage: J/K move, U unfollow+mute, W whitelist, D done, Z undo, O open">Triage${triageEnabled ? ' (On)' : ''}</button>
          ${(() => {
            const activeCnt = [tagFilter !== 'all', visibilityFilter !== 'all', mutualsFilter !== 'all', relationFilter !== 'all', ageFilter !== 'all', hideVerifiedFilter].filter(Boolean).length;
            return `<button id="toggle-more-tools-btn" class="btn btn-sm${showMoreTools || activeCnt > 0 ? ' btn-primary' : ''}" type="button">Filters &amp; Tools${activeCnt > 0 ? ` (${activeCnt})` : ''} ${showMoreTools ? '▴' : '▾'}</button>`;
          })()}
          ${(searchQuery || tagFilter !== 'all' || visibilityFilter !== 'all' || mutualsFilter !== 'all' || relationFilter !== 'all' || ageFilter !== 'all' || hideVerifiedFilter || cutOnlyFilter) ? `<button id="reset-filters-btn" class="btn btn-sm" type="button" title="Clear all active filters">Reset</button>` : ''}
        </div>
        ${showMoreTools ? `
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; padding-top:8px; border-top:1px solid rgba(255,255,255,0.08);">
            <select id="tag-filter-select" class="select" aria-label="Filter by tag">
              <option value="all" ${tagFilter === 'all' ? 'selected' : ''}>All Tags</option>
              <option value="untagged" ${tagFilter === 'untagged' ? 'selected' : ''}>Untagged</option>
              ${ACCOUNT_TAGS.map((t) => `<option value="${escapeHtml(t)}" ${tagFilter === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
            </select>
            <select id="visibility-filter-select" class="select" aria-label="Filter by account visibility">
              <option value="all" ${visibilityFilter === 'all' ? 'selected' : ''}>All Visibility</option>
              <option value="public" ${visibilityFilter === 'public' ? 'selected' : ''}>Public Only</option>
              <option value="private" ${visibilityFilter === 'private' ? 'selected' : ''}>Private Only</option>
              <option value="unknown" ${visibilityFilter === 'unknown' ? 'selected' : ''}>Unscanned</option>
            </select>
            <select id="mutuals-filter-select" class="select" aria-label="Filter by mutual circle">
              <option value="all" ${mutualsFilter === 'all' ? 'selected' : ''}>All Mutuals</option>
              <option value="has_mutuals" ${mutualsFilter === 'has_mutuals' ? 'selected' : ''}>Has Mutuals</option>
              <option value="no_mutuals" ${mutualsFilter === 'no_mutuals' ? 'selected' : ''}>0 Mutuals</option>
            </select>
            <select id="relation-filter-select" class="select" aria-label="Filter by relationship tier">
              <option value="all" ${relationFilter === 'all' ? 'selected' : ''}>All Tiers</option>
              <option value="inner" ${relationFilter === 'inner' ? 'selected' : ''}>Inner Circle</option>
              <option value="warm" ${relationFilter === 'warm' ? 'selected' : ''}>Warm</option>
              <option value="quiet" ${relationFilter === 'quiet' ? 'selected' : ''}>Quiet Fan</option>
              <option value="oneway" ${relationFilter === 'oneway' ? 'selected' : ''}>Silent One-Way</option>
            </select>
            <select id="age-filter-select" class="select" aria-label="Filter by age">
              <option value="all" ${ageFilter === 'all' ? 'selected' : ''}>Any Age</option>
              <option value="30d" ${ageFilter === '30d' ? 'selected' : ''}>&gt; 30 days ago</option>
              <option value="6m" ${ageFilter === '6m' ? 'selected' : ''}>&gt; 6 months ago</option>
              <option value="1y" ${ageFilter === '1y' ? 'selected' : ''}>&gt; 1 year ago</option>
            </select>
            <button id="hide-verified-btn" class="btn btn-sm${hideVerifiedFilter ? ' btn-primary' : ''}" type="button">Hide Verified</button>
            <select id="bulk-tag-select" class="select" aria-label="Bulk tag filtered">
              <option value="">Bulk Action (${visibleUsers.length})…</option>
              <option value="__mute__">Mute Feed on all (${visibleUsers.length})</option>
              <option value="__mute_kept__">Mute Kept (Work/IRL) in View</option>
              <option value="__clear_tag__">↩ Clear Tags on all (${visibleUsers.length})</option>
              ${ACCOUNT_TAGS.map((t) => `<option value="${escapeHtml(t)}">Tag all (${visibleUsers.length}) as ${escapeHtml(t)}</option>`).join('')}
            </select>
            <button id="pace-settings-btn" class="btn btn-sm" type="button">Speed &amp; Safety (${escapeHtml((state.paceSettings?.preset || 'careful').toUpperCase())})</button>
            ${notFollowingBackUnscanned.length > 0 ? `<button id="inspect-unscanned-btn" class="btn btn-sm" type="button">Inspect 5 ↗</button>` : ''}
            <button id="open-batch-btn" class="btn btn-sm" type="button">Open Next 5 ↗</button>
            ${prAudit.length > 0 ? `<button id="fix-pr-btn" class="btn btn-sm btn-danger" type="button">Fix Top 5 PR ↗</button><button id="tag-all-pr-unfollow-btn" class="btn btn-sm btn-danger" type="button">Tag PR → Unfollow (${prAudit.length})</button>` : ''}
            <button id="copy-handles-btn" class="btn btn-sm" type="button">Copy Handles</button>
            <button id="export-health-card-btn" class="btn btn-sm" type="button">Health Card</button>
            ${doneSet.size > 0 ? `<button id="reset-done-btn" class="btn btn-sm" type="button">Reset Done (${doneSet.size})</button>` : ''}
            <button id="export-csv-btn" class="btn btn-sm" type="button">${isPro() ? 'Export CSV' : 'CSV (Pro)'}</button>
            <button id="export-pdf-btn" class="btn btn-sm" type="button">${isPro() ? 'PDF Report' : 'PDF (Pro)'}</button>
            <span style="display:inline-flex; gap:4px; align-items:center;">
              <input id="safe-keywords-input" class="input" type="text" style="width:170px; padding:4px 8px; font-size:12px;" placeholder="Safe keywords (e.g. dr., mbbs)" value="${escapeHtml((account.safeKeywords || []).join(', '))}" aria-label="Safe keywords" />
              <button id="save-safe-keywords-btn" class="btn btn-sm" type="button" title="Protect matching handles/bios from Auto-Pick & Cleanup Mode">Save</button>
            </span>
          </div>
        ` : ''}
        ${(() => {
          const nowMs = Date.now();
          const paceLog = (Array.isArray(account.unfollowPaceLog) ? account.unfollowPaceLog : []).filter((t) => nowMs - t <= 86400000);
          const hrEntries = paceLog.filter((t) => nowMs - t <= 3600000);
          const hrCount = Math.max(getHourlyDoneCount(), hrEntries.length);
          const dayCount = paceLog.length;
          const fPaceLog = (Array.isArray(account.followPaceLog) ? account.followPaceLog : []).filter((t) => nowMs - t <= 86400000);
          const fHrCount = fPaceLog.filter((t) => nowMs - t <= 3600000).length;
          const fDayCount = fPaceLog.length;
          const net24h = fDayCount - dayCount;
          if (hrCount === 0 && dayCount === 0 && fDayCount === 0) return '';
          const nextStr = hrCount >= 25 && hrEntries.length > 0
            ? ` · next ${new Date(Math.min(...hrEntries) + 3600000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : '';
          const warn = hrCount >= 22 || dayCount >= 135 ? 'style="border-color:var(--warning); color:var(--warning);"' : '';
          const fWarn = fHrCount >= 18 || fDayCount >= 100 ? 'style="border-color:var(--warning); color:var(--warning);"' : '';
          const unfollowPill = (hrCount > 0 || dayCount > 0)
            ? `<span class="policy-pill" ${warn} title="Safe manual pace limits: max 25/hour & 150/day">Safe Pace: ${hrCount}/25 hr · ${dayCount}/150 day${escapeHtml(nextStr)}</span>`
            : '';
          const growthPill = (fDayCount > 0 || dayCount > 0)
            ? `<span class="policy-pill" ${fWarn} title="Rolling 24h net audience growth (+follows / -unfollows)">24h Net: +${fDayCount} / -${dayCount} (${net24h >= 0 ? '+' : ''}${net24h}) · Follow ${fHrCount}/hr</span>`
            : '';
          return `<div style="display:flex; gap:8px; flex-wrap:wrap;">${unfollowPill}${growthPill}</div>`;
        })()}
      </div>

      ${triageEnabled ? `
        <div class="triage-bar floating-triage">
          <span><strong>Speed Triage:</strong> <code>J/K</code> Move · <code>U</code> Unfollow+Mute · <code>W</code> Whitelist · <code>D</code> Done · <code>Z</code> Undo · <code>O</code> Open</span>
          <span style="display:flex; align-items:center; gap:8px;">
            ${lastTriageUndo ? `<button id="triage-undo-btn" class="btn btn-sm" type="button">↩ Undo @${escapeHtml(lastTriageUndo.username)}</button>` : ''}
            <span>Row ${visibleUsers.length > 0 ? triageIndex + 1 : 0}/${visibleUsers.length} · <strong>${triageCount} triaged</strong></span>
          </span>
        </div>
      ` : ''}

      ${visibleUsers.length === 0 ? `
        <div class="empty-state">
          <p>No accounts match this filter${activeTabObj.key === 'unfollowedSinceLast' && !previous ? ' (import a second snapshot later to detect unfollowers)' : ''}.</p>
        </div>
      ` : `
        <div class="user-list">
          ${visibleUsers.slice(0, displayLimit).map((u, idx) => {
            const isWhitelisted = account.whitelist.includes(u.username);
            const currentTag = tagsMap[u.username] || '';
            const noteText = (account.notes || {})[u.username] || '';
            const followReason = (account.followReasons || {})[u.username] || '';
            const lastDmTs = (account.lastDmAt || {})[u.username] || null;
            const followedAtTs = (account.followedAt || {})[u.username] || null;
            const dealObj = (account.creatorDeals || {})[u.username];
            const dealStr = dealObj ? ` · ₹${dealObj.amount}${dealObj.paid ? ' (Paid)' : ''}` : '';
            const reasonStr = followReason ? ` · ${followReason}` : '';
            const dmStr = lastDmTs ? ` · ${Math.max(0, Math.floor((Date.now() - lastDmTs) / 86400000)) === 0 ? 'Today' : `${Math.floor((Date.now() - lastDmTs) / 86400000)}d ago`}` : '';
            const pendStr = (followedAtTs && !followerSet.has(u.username))
              ? (() => {
                  const d = Math.max(1, Math.ceil((Date.now() - followedAtTs) / 86400000));
                  return d <= 7 ? ` · Day ${d}/7` : ` · ${d}d no follow-back`;
                })()
              : '';
            const savedMetrics = [
              u.followers ? `${u.followers.toLocaleString()} followers` : '',
              u.er !== null && u.er !== undefined ? `${u.er}% ER` : '',
              u.email ? u.email : '',
            ].filter(Boolean).join(' · ');
            const metaText = activeTabObj.key === 'topEngaged'
              ? `${u.timestamp} liked post(s)`
              : (savedMetrics || (u.timestamp ? `Recorded ${escapeHtml(formatDate(u.timestamp, true))}` : 'Official Export'));
            return `
              <div class="user-row${triageEnabled && idx === triageIndex ? ' triage-active' : ''}" data-triage-idx="${idx}">
                <div class="user-info">
                  ${renderAvatarMarkup(u.username, account)}
                  <div>
                    <div class="username">@${escapeHtml(u.username)}${(() => {
                      const histU = mergedProfileHistory[u.username];
                      const vis = histU?.isPrivate;
                      const visBadge = vis === true
                        ? ' <span class="policy-pill" style="margin-left:6px;">Private</span>'
                        : vis === false
                          ? ' <span class="policy-pill" style="margin-left:6px;">Public</span>'
                          : '';
                      const verBadge = histU?.isVerified
                        ? ' <span class="policy-pill" style="margin-left:6px; border-color:var(--accent); color:var(--accent);">Verified</span>'
                        : '';
                      const goneBadge = histU?.unavailable
                        ? ' <span class="policy-pill" style="margin-left:6px; border-color:var(--warning, #f59e0b); color:var(--warning, #f59e0b);">Gone / Renamed</span>'
                        : '';
                      const verd = verdictMap[u.username];
                      const dw = deadWeightMap[u.username] ?? 0;
                      let primaryPill = '';
                      if (prSet.has(u.username)) {
                        primaryPill = ' <span class="policy-pill" style="margin-left:6px; border-color:var(--danger); color:var(--danger);">PR Risk</span>';
                      } else if (verd) {
                        const verdStyle = verd.tone === 'warn'
                          ? 'border-color:var(--danger); color:var(--danger);'
                          : verd.tone === 'good'
                            ? 'border-color:var(--success); color:var(--success);'
                            : '';
                        const dwSuffix = dw >= 55 && verd.key === 'cut' ? ` · ${dw}` : '';
                        primaryPill = ` <span class="policy-pill" style="margin-left:6px; ${verdStyle}">${escapeHtml(verd.label)}${dwSuffix}</span>`;
                      }
                      const tl = churnTimelineMap?.get(u.username);
                      const cCnt = churnMap?.get(u.username) || 0;
                      const tlBadge = (tl?.unfollowedAt && (activeTabObj.key === 'unfollowedSinceLast' || activeTabObj.key === 'serialChurners'))
                        ? ` <span class="policy-pill" style="margin-left:6px;">${escapeHtml(formatDate(tl.firstSeenAt))} → ${escapeHtml(formatDate(tl.unfollowedAt))}${cCnt >= 2 ? ` · ${cCnt}x` : ''}</span>`
                        : '';
                      return `${verBadge}${visBadge}${goneBadge}${primaryPill}${tlBadge}`;
                    })()}</div>
                    <div class="user-meta">${escapeHtml(metaText)}${(() => {
                      const histU = mergedProfileHistory[u.username];
                      const subParts = [];
                      if (histU?.hasMutuals === true) subParts.push('Has Mutuals');
                      else if (histU?.hasMutuals === false) subParts.push('0 Mutuals');
                      const rel = relationMap[u.username];
                      if (rel) subParts.push(rel.label.replace(/^[^\w]+/, '').trim());
                      return subParts.length ? ` · ${escapeHtml(subParts.join(' · '))}` : '';
                    })()}${escapeHtml(dealStr)}${escapeHtml(reasonStr)}${escapeHtml(dmStr)}${escapeHtml(pendStr)}${noteText ? ` · <em>${escapeHtml(noteText)}</em>` : ''}</div>
                  </div>
                </div>
                <div class="user-actions">
                  <button
                    type="button"
                    class="btn btn-sm row-note-btn"
                    data-username="${escapeHtml(u.username)}"
                    title="${noteText ? escapeHtml(noteText) : 'Add private note'}"
                  >
                    ${noteText ? 'Note' : ''}
                  </button>
                  <select class="select btn-sm row-tag-select" data-username="${escapeHtml(u.username)}" aria-label="Tag account">
                    <option value="" ${currentTag === '' ? 'selected' : ''}>Tag…</option>
                    ${ACCOUNT_TAGS.map((t) => `<option value="${escapeHtml(t)}" ${currentTag === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                  </select>
                  <button
                    type="button"
                    class="btn btn-sm row-cut-btn${currentTag === 'Unfollow' ? ' btn-danger' : ''}"
                    data-username="${escapeHtml(u.username)}"
                    title="${currentTag === 'Unfollow' ? 'Clear Unfollow tag' : '1-Click Cut: Tag Unfollow + Mute Feed'}"
                  >
                    ${currentTag === 'Unfollow' ? '' : ''}
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm whitelist-toggle"
                    data-username="${escapeHtml(u.username)}"
                  >
                    ${isWhitelisted ? 'Remove Whitelist' : 'Whitelist'}
                  </button>
                  <a
                    href="${escapeHtml(sanitizeUrl(u.href))}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn btn-sm"
                  >
                    Open Profile ↗
                  </a>
                  ${(['notFollowingBack', 'cleanupQueue', 'offHoursReview', 'prAudit'].includes(activeTabObj.key)) ? `
                    <button
                      type="button"
                      class="btn btn-sm mark-done-btn"
                      data-username="${escapeHtml(u.username)}"
                      title="Mark as manually unfollowed"
                    >
                      Done                     </button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('')}
          ${visibleUsers.length > displayLimit ? `<div style="padding:12px; display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <span class="user-meta">Showing ${displayLimit} of ${visibleUsers.length} accounts.</span>
            <button id="load-more-users-btn" type="button" class="btn btn-sm">Show +100 more (${visibleUsers.length - displayLimit} left)</button>
          </div>` : ''}
        </div>
      `}
    </div>
  `;
}

function renderFocus() {
  const account = getActiveAccount();
  const snapshots = [...account.snapshots].sort((a, b) => b.createdAt - a.createdAt);
  const current = snapshots[0] || { followers: [], following: [] };
  const tagsMap = account.tags || {};
  const doneSet = new Set(account.doneUsers || []);
  const mergedProfileHistory = { ...(account.profileHistory || {}), ...(activeProfileCache || {}) };

  const fmtLocalKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayD = new Date();
  const lifeTodayKey = fmtLocalKey(todayD);
  const lg = {
    purposeGate: true,
    dailyCapMinutes: 15,
    createBeforeConsume: true,
    lateNightExit: true,
    dailySeconds: {},
    createdDates: {},
    walkAwayDates: {},
    ...(state.lifeGuard || {}),
  };
  const dailySec = lg.dailySeconds || {};
  const todayMin = Math.floor((Number(dailySec[lifeTodayKey]) || 0) / 60);
  let weekSec = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(todayD);
    d.setDate(d.getDate() - i);
    weekSec += Number(dailySec[fmtLocalKey(d)]) || 0;
  }
  const weekMin = Math.floor(weekSec / 60);
  const capMin = Math.max(5, Math.min(180, Number(lg.dailyCapMinutes) || 15));
  const capHit = todayMin >= capMin;
  const mainDone = Boolean(lg.createdDates?.[lifeTodayKey]);
  const walkDates = lg.walkAwayDates || {};
  let walkStreak = 0;
  const wd = new Date(todayD);
  if (!walkDates[lifeTodayKey]) wd.setDate(wd.getDate() - 1);
  for (let i = 0; i < 60; i += 1) {
    if (walkDates[fmtLocalKey(wd)]) { walkStreak += 1; wd.setDate(wd.getDate() - 1); } else break;
  }
  const walkTotal = Object.values(walkDates).reduce((sum, v) => sum + (Number(v) || 0), 0);

  const circleTags = new Set(['Core Fan', 'Inner Circle', 'Work', 'Work / Peer', 'Work-Life']);
  const wlSetCircle = new Set(account.whitelist || []);
  const circleCandidates = [];
  const seenCircle = new Set();
  const nowMs = Date.now();
  const thirtyDaysMs = 30 * 86400000;
  const addCircle = (uname, reason) => {
    if (!uname || seenCircle.has(uname) || doneSet.has(uname) || tagsMap[uname] === 'Social Obligation') return;
    const lastTs = Number(account.lastDmAt?.[uname]) || 0;
    if (lastTs && (nowMs - lastTs) <= thirtyDaysMs) return;
    seenCircle.add(uname);
    circleCandidates.push({ username: uname, reason, daysAgo: lastTs ? Math.floor((nowMs - lastTs) / 86400000) : null });
  };
  for (const [uname, tag] of Object.entries(tagsMap)) {
    if (circleTags.has(tag)) addCircle(uname, tag);
  }
  for (const uname of wlSetCircle) addCircle(uname, 'Whitelisted');
  circleCandidates.sort((a, b) => (b.daysAgo ?? 9999) - (a.daysAgo ?? 9999));
  const circleList = circleCandidates.slice(0, 5);

  const se = computeStoryEngineSummary(state, account);
  const q = se.todayQuest;
  const doneSlots = (q.build ? 1 : 0) + (q.story ? 1 : 0) + (q.earn ? 1 : 0);
  const heatmapHtml = se.days.map((d) => {
    const bg = d.count === 0 ? 'rgba(255,255,255,0.08)' : d.count === 1 ? 'rgba(48,209,88,0.38)' : d.count === 2 ? 'rgba(48,209,88,0.68)' : '#30d158';
    return `<span title="${escapeHtml(d.key)}: ${d.count}/3 shipped" style="width:11px; height:11px; border-radius:3px; background:${bg}; display:inline-block;"></span>`;
  }).join('');

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Focus &amp; Circles</h1>
        <p class="page-subtitle">Daily attention limits, inner-circle check-ins, relationships, and draft workflow for ${escapeHtml(account.name)}.</p>
      </div>
      <div class="header-actions" style="display:flex; gap:8px; align-items:center;">
        <button id="toggle-personal-modules-btn" type="button" class="btn btn-sm${state.lifeGuard?.showPersonalModules ? ' btn-primary' : ''}">${state.lifeGuard?.showPersonalModules ? 'Hide Personal Modules' : 'Personal Modules'}</button>
        <a href="#/dashboard" class="btn btn-sm">Back to Dashboard</a>
      </div>
    </div>

    ${renderBanner()}

    <div class="two-col-grid">
      <div class="card" style="padding:16px 18px;">
        <div class="clean-card-head">
          <strong class="clean-card-title">Life Guard &amp; Daily Focus</strong>
          <span class="badge ${capHit ? 'badge-danger' : 'badge-info'}">${todayMin}/${capMin}m today · ${weekMin}m / 7d</span>
        </div>
        <div class="pill-row">
          <span class="neutral-pill">Walk-aways: <strong>${walkTotal}</strong>${walkStreak > 0 ? ` · ${walkStreak}d streak` : ''}</span>
          <span class="neutral-pill">Today: <strong>${doneSlots}/3</strong> shipped</span>
          <span class="neutral-pill">Output streak: <strong>${se.streak}d</strong></span>
        </div>
        <div class="hairline-list">
          <label class="hairline-row" style="cursor:pointer;">
            <span>Main thing done today (unlocks feed)</span>
            <input type="checkbox" id="lg-main-thing-check" ${mainDone ? 'checked' : ''}>
          </label>
          <label class="hairline-row" style="cursor:pointer;">
            <span>Purpose Gate (10s pause on IG)</span>
            <input type="checkbox" id="lg-purpose-gate" ${lg.purposeGate !== false ? 'checked' : ''}>
          </label>
          <label class="hairline-row" style="cursor:pointer;">
            <span>Create Before Consume</span>
            <input type="checkbox" id="lg-create-lock" ${lg.createBeforeConsume !== false ? 'checked' : ''}>
          </label>
          <label class="hairline-row" style="cursor:pointer;">
            <span>Late-Night Exit Ramp (11pm–6am)</span>
            <input type="checkbox" id="lg-late-night" ${lg.lateNightExit !== false ? 'checked' : ''}>
          </label>
          <div class="hairline-row">
            <span>Daily cap (minutes)</span>
            <input type="number" id="lg-daily-cap" class="input" min="5" max="180" step="5" value="${capMin}" style="width:72px; padding:4px 8px; text-align:right;" />
          </div>
        </div>
        <div class="clean-divider"></div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <span class="section-eyebrow">Win the Day</span>
          <div class="heatmap-mini">${heatmapHtml}</div>
        </div>
        <div class="hairline-list" style="margin-bottom:10px;">
          <label class="hairline-row" style="cursor:pointer;"><span>1 Build (Skill / Product)</span><input type="checkbox" id="se-quest-build" ${q.build ? 'checked' : ''}></label>
          <label class="hairline-row" style="cursor:pointer;"><span>1 Story (Shareable Proof)</span><input type="checkbox" id="se-quest-story" ${q.story ? 'checked' : ''}></label>
          <label class="hairline-row" style="cursor:pointer;"><span>1 Earn (Value / Offer)</span><input type="checkbox" id="se-quest-earn" ${q.earn ? 'checked' : ''}></label>
        </div>
        <div class="compact-field-row">
          <input id="se-ship-note-input" class="input" type="text" style="flex:1; padding:6px 10px; font-size:12px;" placeholder="1-line proof shipped today…" value="${escapeHtml(q.shipNote || '')}" aria-label="Proof shipped today" />
          <button id="se-ship-note-save" type="button" class="btn btn-sm">Log</button>
        </div>
      </div>

      <div class="card" style="padding:16px 18px;">
        <div class="clean-card-head">
          <strong class="clean-card-title">Circle Check-in</strong>
          <span class="user-meta">Inner Circle &amp; Work</span>
        </div>
        ${circleList.length === 0 ? `
          <div class="user-meta">All inner-circle contacts are up to date, or tag accounts as <strong>Inner Circle</strong> / <strong>Work</strong> on the Dashboard.</div>
        ` : `
          <div class="hairline-list">
            ${circleList.map((c) => `
              <div class="hairline-row">
                <div>
                  <strong>@${escapeHtml(c.username)}</strong>
                  <div class="user-meta">${escapeHtml(c.reason)}${c.daysAgo !== null ? ` · ${c.daysAgo}d ago` : ' · No check-in logged'}</div>
                </div>
                <span style="display:flex; gap:6px; align-items:center;">
                  <a href="https://ig.me/m/${encodeURIComponent(c.username)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">DM ↗</a>
                  <button type="button" class="btn btn-sm circle-checkin-irl-btn" data-user="${escapeHtml(c.username)}">Met IRL</button>
                </span>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    </div>

    ${state.lifeGuard?.showPersonalModules ? `
    ${(() => {
      const conn = computeConnectionsSummary(account, current, mergedProfileHistory);
      const { weekKey, weekly3, chatClocks, lowReciprocity, clarityChecks = [], lessons = [], scorecard } = conn;
      const coolOffDraft = String(state.lifeGuard?.coolOffDraft || '');
      return `
        <div class="card" style="padding:16px 18px; margin-bottom:16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
            <strong style="font-size:14px;">Connections</strong>
            <span class="badge badge-info">Weekly 3 · ${escapeHtml(weekKey)}</span>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; font-size:12px;">
            <span class="policy-pill">Open Loops: <strong>${scorecard.openLoops}/3</strong></span>
            <span class="policy-pill">DM → IRL: <strong>${scorecard.dmToIrlPct !== null ? `${scorecard.dmToIrlPct}%` : '—'}</strong></span>
            <span class="policy-pill">Median Days: <strong>${scorecard.medianDaysToCoffee !== null ? `${scorecard.medianDaysToCoffee}d` : '—'}</strong></span>
            <span class="policy-pill">Clean Exits: <strong>${scorecard.cleanExits}</strong></span>
          </div>
          ${lessons.length > 0 ? `
            <div style="margin-bottom:10px; padding:8px 10px; border-radius:10px; background:rgba(10,132,255,0.08); border:1px solid rgba(10,132,255,0.22); font-size:11.5px;">
              <strong>Recent Lessons (Break Old Patterns):</strong>
              <div style="margin-top:4px; display:flex; flex-direction:column; gap:2px;">
                ${lessons.map((l) => `<div class="user-meta">• ${escapeHtml(l.text)}</div>`).join('')}
              </div>
            </div>
          ` : ''}
          <div class="user-meta" style="margin-bottom:10px;">
            Anti-swipe cap: max 3 quality moves per week · 7-day Chat-to-Coffee clock · Met IRL graduates to Inner Circle.
          </div>

          <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap:12px; margin-bottom:12px;">
            <div style="padding:10px 12px; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08);">
              <strong style="font-size:12px;">This Week's 3 Quality Moves (${weekly3.length}/3)</strong>
              <div style="margin-top:8px; display:flex; flex-direction:column; gap:8px; font-size:12px;">
                ${weekly3.length === 0 ? '<span class="user-meta">Tag profiles as Dating, Vibe, or Serious—or import mutuals—to populate your Weekly 3.</span>' : weekly3.map((c) => {
                  const lowCons = c.flakedPlans >= 2 && c.flakedPlans >= c.keptPlans;
                  return `
                  <div style="display:flex; flex-direction:column; gap:4px; padding-bottom:6px; border-bottom:1px solid rgba(255,255,255,0.06);">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                      <span><strong>@${escapeHtml(c.username)}</strong>${c.tag ? ` <span class="policy-pill" style="margin-left:4px;">${escapeHtml(c.tag)}</span>` : ''}</span>
                      <span>
                        ${c.metIrlAt ? '<span class="policy-pill" style="color:var(--success); border-color:var(--success);">Met IRL </span>' : ''}
                        ${lowCons ? '<span class="policy-pill" style="color:var(--warning); border-color:var(--warning);">Low Consistency</span>' : ''}
                      </span>
                    </div>
                    <div class="user-meta">${escapeHtml(c.trustStrip.join(' · '))}${(c.keptPlans || c.flakedPlans) ? ` · Plans: ${c.keptPlans} kept / ${c.flakedPlans} flaked` : ''}</div>
                    ${c.note ? `<div class="user-meta"><em>Non-negotiable / note: ${escapeHtml(c.note)}</em></div>` : ''}
                    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:2px;">
                      <button type="button" class="btn btn-sm dg-copy-opener-btn" data-username="${escapeHtml(c.username)}">Copy Opener</button>
                      <a href="https://www.instagram.com/${encodeURIComponent(c.username)}/" target="_blank" rel="noopener noreferrer" class="btn btn-sm">DM ↗</a>
                      <button type="button" class="btn btn-sm dg-init-you-btn" data-username="${escapeHtml(c.username)}" title="Log that you initiated a DM">+You</button>
                      <button type="button" class="btn btn-sm dg-init-them-btn" data-username="${escapeHtml(c.username)}" title="Log that they replied or messaged">+Them</button>
                      <button type="button" class="btn btn-sm dg-kept-plan-btn" data-username="${escapeHtml(c.username)}" title="Actions over words: kept a plan">Kept </button>
                      <button type="button" class="btn btn-sm dg-flaked-plan-btn" data-username="${escapeHtml(c.username)}" title="Cancelled or flaked on a plan">Flaked</button>
                      ${!c.metIrlAt ? `<button type="button" class="btn btn-sm dg-met-irl-btn" data-username="${escapeHtml(c.username)}">Met IRL </button>` : ''}
                    </div>
                  </div>
                `; }).join('')}
              </div>
              ${clarityChecks.length > 0 ? `
                <div style="margin-top:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.08);">
                  <strong style="font-size:12px;">Day-21 Clarity Check (${clarityChecks.length})</strong>
                  <div style="margin-top:6px; display:flex; flex-direction:column; gap:6px; font-size:12px;">
                    ${clarityChecks.slice(0, 3).map((cc) => `
                      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span>@${escapeHtml(cc.username)} <span class="user-meta">(${cc.daysSinceMet}d since IRL)</span></span>
                        <span style="display:flex; gap:4px;">
                          <button type="button" class="btn btn-sm dg-copy-clarity-btn" data-username="${escapeHtml(cc.username)}">Copy Script</button>
                          <button type="button" class="btn btn-sm dg-clarity-done-btn" data-username="${escapeHtml(cc.username)}">Aligned </button>
                        </span>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
            </div>

            <div style="padding:10px 12px; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08);">
              <strong style="font-size:12px;">7-Day Follow-Up</strong>
              <div style="margin-top:8px; display:flex; flex-direction:column; gap:8px; font-size:12px;">
                ${chatClocks.length === 0 ? '<span class="user-meta">No active timers. Click <strong>+You</strong> or <strong>+Them</strong> on a Dating/Vibe account to start the 7-day clock.</span>' : chatClocks.slice(0, 5).map((cl) => {
                  const badgeStyle = cl.stage === 'decide' ? 'color:var(--danger); border-color:var(--danger);' : (cl.stage === 'nudge' ? 'color:var(--warning); border-color:var(--warning);' : '');
                  return `
                    <div style="display:flex; flex-direction:column; gap:4px; padding-bottom:6px; border-bottom:1px solid rgba(255,255,255,0.06);">
                      <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span><strong>@${escapeHtml(cl.username)}</strong></span>
                        <span class="policy-pill" style="${badgeStyle}">Day ${cl.daysSinceStart}/7</span>
                      </div>
                      <div class="user-meta">${escapeHtml(cl.hint)} (You: ${cl.initYou} · Them: ${cl.initThem})</div>
                      <div style="display:flex; gap:4px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-sm dg-met-irl-btn" data-username="${escapeHtml(cl.username)}">Met IRL </button>
                        <button type="button" class="btn btn-sm dg-copy-exit-btn" data-username="${escapeHtml(cl.username)}">Copy Kind Exit</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
              ${lowReciprocity.length > 0 ? `
                <div style="margin-top:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.08);">
                  <strong style="font-size:12px; color:var(--warning);">Low Reciprocity Watch (${lowReciprocity.length})</strong>
                  <div style="margin-top:6px; display:flex; flex-direction:column; gap:6px; font-size:12px;">
                    ${lowReciprocity.slice(0, 3).map((lr) => `
                      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                        <span>@${escapeHtml(lr.username)} <span class="user-meta">(You ${lr.initYou} : Them ${lr.initThem})</span></span>
                        <button type="button" class="btn btn-sm dg-not-match-btn" data-username="${escapeHtml(lr.username)}">Not a Match</button>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
            </div>
          </div>

          <div style="margin-bottom:10px; padding:10px 12px; border-radius:10px; background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.08);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
              <strong style="font-size:12px;">Cool-Off Scratchpad (Draft Locally Before Sending)</strong>
              <span class="user-meta" style="font-size:11px;">Sleep on emotional texts.</span>
            </div>
            <textarea id="dg-cooloff-text" class="input" rows="2" style="width:100%; font-size:12px; resize:vertical; margin-bottom:6px;" placeholder="Write the reactive draft here instead of sending it at 1 AM…">${escapeHtml(coolOffDraft)}</textarea>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button id="dg-save-cooloff-btn" type="button" class="btn btn-sm">Save Draft</button>
              <button id="dg-copy-repair-btn" type="button" class="btn btn-sm">Copy Repair Script</button>
              ${coolOffDraft ? '<button id="dg-clear-cooloff-btn" type="button" class="btn btn-sm">Clear</button>' : ''}
            </div>
          </div>

          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; padding-top:8px; border-top:1px solid rgba(255,255,255,0.08);">
            <input id="dg-handle-input" class="input" type="text" style="width:130px; padding:4px 8px; font-size:12px;" placeholder="@username" aria-label="Connection username" />
            <select id="dg-source-input" class="select" style="padding:4px 8px; font-size:12px;" aria-label="Connection source">
              ${CONNECTION_SOURCES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
            </select>
            <select id="dg-intent-input" class="select" style="padding:4px 8px; font-size:12px;" aria-label="Connection intent">
              ${DATING_INTENT_TAGS.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
            </select>
            <input id="dg-note-input" class="input" type="text" style="flex:1; min-width:150px; padding:4px 8px; font-size:12px;" placeholder="Non-negotiable / how you met (private)" aria-label="Private compatibility note" />
            <button id="dg-add-intent-btn" type="button" class="btn btn-sm btn-primary">Save Intent</button>
          </div>
        </div>
      `;
    })()}

    <div class="card" style="padding:16px 18px; margin-bottom:16px;">
      <div class="clean-card-head">
        <strong class="clean-card-title">Story Draft &amp; Earn Loop</strong>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <span class="neutral-pill">Earned: <strong>₹${se.totalEarnedInr.toLocaleString()}</strong></span>
          <span class="neutral-pill">Open Leads: <strong>${se.openLeads}</strong></span>
          ${se.vaultCount > 0 ? `<button id="se-remix-vault-btn" type="button" class="btn btn-sm">Copy Vault (${se.vaultCount})</button>` : ''}
        </div>
      </div>
      <div class="two-col-grid" style="margin-bottom:0;">
        <div>
          <div class="section-eyebrow">Story Draft</div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            <select id="se-arc-select" class="select" style="padding:6px 10px; font-size:12px;" aria-label="Story arc">
              ${STORY_ARCS.map((a) => `<option value="${escapeHtml(a.key)}" ${se.lastArc === a.key ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
            </select>
            <input id="se-topic-input" class="input" type="text" style="padding:6px 10px; font-size:12px;" placeholder="Setup: what you tried to do…" />
            <input id="se-detail-input" class="input" type="text" style="padding:6px 10px; font-size:12px;" placeholder="Turning point / messy middle…" />
            <input id="se-payoff-input" class="input" type="text" style="padding:6px 10px; font-size:12px;" placeholder="Takeaway / rule someone can steal…" />
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button id="se-copy-story-btn" type="button" class="btn btn-sm btn-primary">Copy Story Draft</button>
              <button id="se-save-vault-btn" type="button" class="btn btn-sm">Save to Vault</button>
            </div>
          </div>
        </div>
        <div>
          <div class="section-eyebrow">Earn Loop (Lead → Sample → Paid)</div>
          <div class="compact-field-row" style="margin-bottom:${se.leads.length > 0 ? '8px' : '0'};">
            <input id="se-lead-target" class="input" type="text" style="width:120px; padding:6px 8px; font-size:12px;" placeholder="@handle / name" />
            <input id="se-lead-offer" class="input" type="text" style="flex:1; min-width:120px; padding:6px 8px; font-size:12px;" placeholder="Problem solved / offer" />
            <input id="se-lead-amount" class="input" type="number" min="0" style="width:84px; padding:6px 8px; font-size:12px;" placeholder="₹" />
            <button id="se-add-lead-btn" type="button" class="btn btn-sm btn-primary">Add</button>
          </div>
          ${se.leads.length > 0 ? `<div class="hairline-list">
            ${se.leads.map((l) => {
              const nextStage = l.stage === 'Lead' ? 'Sample' : l.stage === 'Sample' ? 'Paid' : 'Lead';
              return `<div class="hairline-row">
                <span><strong>${escapeHtml(l.target)}</strong> · ${escapeHtml(l.offer)}${Number(l.amountInr) > 0 ? ` · <strong>₹${Number(l.amountInr).toLocaleString()}</strong>` : ''}</span>
                <span style="display:flex; gap:4px; align-items:center;">
                  <button type="button" class="btn btn-sm se-lead-stage-btn" data-id="${escapeHtml(l.id)}" data-next="${nextStage}">${escapeHtml(l.stage)} → ${nextStage}</button>
                  <button type="button" class="btn btn-sm se-lead-del-btn" data-id="${escapeHtml(l.id)}" title="Remove">×</button>
                </span>
              </div>`;
            }).join('')}
          </div>` : '<div class="user-meta" style="margin-top:8px;">No active leads yet. Add one outreach or offer above.</div>'}
        </div>
      </div>
    </div>
    ` : `
      <div class="card" style="padding:14px 16px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
        <span class="user-meta">Optional <strong>Connections</strong>, <strong>Story Draft</strong>, and <strong>Earn Loop</strong> modules are hidden to keep Focus distraction-free.</span>
        <button id="enable-personal-modules-btn" type="button" class="btn btn-sm">Show Modules</button>
      </div>
    `}
  `;
}

function renderImport() {
  const account = getActiveAccount();
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Import Data Export (${escapeHtml(account.name)})</h1>
        <p class="page-subtitle">Upload your official ZIP archive or JSON files from Meta Accounts Center.</p>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <a href="https://accountscenter.instagram.com/info_and_permissions/dyi/" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Request Meta Export ↗</a>
        <button id="remind-export-btn" class="btn" type="button" title="Set a 15-minute desktop reminder to download your Meta export">Remind in 15m</button>
      </div>
    </div>

    ${renderBanner()}

    ${!isPro() && account.snapshots.length >= FREE_LIMITS.maxSnapshotsPerAccount ? `
      <div class="alert alert-info">
        Free plan keeps your latest ${FREE_LIMITS.maxSnapshotsPerAccount} snapshots per profile (oldest auto-rotated on new import).
        <a href="#/pro" style="color:var(--accent); text-decoration:underline;">Upgrade to Pro</a> for unlimited history.
      </div>
    ` : ''}

    <div class="card">
      <p id="local-storage-status" class="user-meta" aria-live="polite">Checking local extension data…</p>
      <div id="dropzone" class="dropzone" tabindex="0" role="button" aria-label="Upload official social export files">
        <h3 style="margin:0 0 8px;">Drop your official <code>.zip</code>, <code>.json</code>, <code>.js</code>, or <code>.csv</code> export here</h3>
        <p style="color:var(--text-muted); margin:0 0 16px;">
          Supports <strong>Instagram</strong>, <strong>Threads</strong>, <strong>TikTok</strong> (<code>user_data_tiktok.json</code>), <strong>X / Twitter</strong> (<code>follower.js</code>, <code>following.js</code>), <strong>LinkedIn</strong> (<code>Connections.csv</code>), and <strong>YouTube</strong> (<code>subscriptions.csv</code>).
        </p>
        <input id="file-input" type="file" accept=".zip,.json,.js,.html,.csv" multiple hidden>
        <button id="pick-files-btn" class="btn btn-primary" type="button">Choose Files</button>
      </div>

      <div class="steps-grid">
        <div class="step-card">
          <div class="step-num">1</div>
          <strong>Open Accounts Center</strong>
          <p class="user-meta">In Instagram, go to Settings → Accounts Center → Your information and permissions → Export your information.</p>
        </div>
        <div class="step-card">
          <div class="step-num">2</div>
          <strong>Select Followers &amp; Following</strong>
          <p class="user-meta">Choose "Some of your information" → "Followers and following" (under Connections) for a fast download.</p>
        </div>
        <div class="step-card">
          <div class="step-num">3</div>
          <strong>Set Date Range to All Time</strong>
          <p class="user-meta">Choose <strong>Date range → All time</strong> (Meta defaults to Last year, which misses older followers!) and Format: <strong>JSON</strong> (or HTML).</p>
        </div>
        <div class="step-card">
          <div class="step-num">4</div>
          <strong>Import &amp; Compare</strong>
          <p class="user-meta">Drop the full or partial ZIP here — media &amp; DMs are skipped automatically. Import again weekly to track unfollowers.</p>
        </div>
      </div>

      <div style="margin-top:16px; padding-top:14px; border-top:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
        <span class="user-meta" style="font-weight:600;">Backup, Vault &amp; Demo</span>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button id="load-demo-btn" class="btn" type="button">Load Demo Snapshot</button>
          <button id="export-backup-btn" class="btn" type="button" title="Download full local workspace backup (.json)">Export Backup</button>
          <input id="restore-backup-input" type="file" accept=".json" hidden>
          <button id="restore-backup-btn" class="btn" type="button" title="Restore full workspace backup (.json)">Restore Backup</button>
          <button id="export-vault-btn" class="btn" type="button" title="Export password-encrypted cross-browser sync file (.igvault)">Export .igvault</button>
          <input id="import-vault-input" type="file" accept=".igvault,.json" hidden>
          <button id="import-vault-btn" class="btn" type="button" title="Import encrypted .igvault from Chrome, Firefox, or Edge">Import .igvault</button>
        </div>
      </div>
    </div>
  `;
}

function renderToolkit() {
  const prefs = state.desktopPrefs || {};
  const snippets = state.dmSnippets || [];

  const prefItems = [
    { key: 'saveMedia', label: 'Save Media', desc: 'Show a Save button on visible photos & direct videos on instagram.com.' },
    { key: 'videoPlayer', label: 'Enhanced Video Player', desc: 'Add seek bar, playback speed (1x–2x), J/L ±5s shortcuts & PNG frame capture.' },
    { key: 'photoViewer', label: 'Full-Window Photo Viewer', desc: 'Show a Zoom button on photos (or press Z) for full-window lightbox zoom.' },
    { key: 'creatorDrawer', label: 'On-Page Creator Drawer (Alt+I)', desc: 'Show a floating Toolkit button on instagram.com for quick DM snippets.' },
    { key: 'mobileFrame', label: 'Mobile Frame Preview', desc: 'Center instagram.com in a 430px phone-width layout on desktop.' },
    { key: 'dmPrivacyBlur', label: 'DM Privacy Blur', desc: 'Blur DM previews & messages until hovered for safe screen-sharing.' },
    { key: 'zenMode', label: 'Zen Mode', desc: 'Hide public like & view counts on instagram.com for calm browsing.' },
    { key: 'focusMode', label: 'Focus Mode (Alt+F)', desc: 'Hide Reels & Explore tabs on instagram.com for distraction-free work.' },
    { key: 'hideReels', label: 'Hide Reels Tab', desc: 'Remove Reels navigation links on desktop.' },
    { key: 'hideExplore', label: 'Hide Explore Tab', desc: 'Remove Explore navigation links on desktop.' },
    { key: 'oledDark', label: 'OLED Pure Black', desc: 'Use pure #000000 background on Instagram desktop.' },
    { key: 'wideDMs', label: 'Wider DM Workspace', desc: 'Expand the desktop DM layout width.' },
    { key: 'wideFeed', label: 'Wide-Screen Feed', desc: 'Widen feed posts on large desktop monitors.' },
    { key: 'cinemaMode', label: 'Cinema / Theater Mode (C)', desc: 'Dim sidebars and focus on centered posts & Reels.' },
    { key: 'storyHoverPause', label: 'Story Hover-Pause', desc: 'Pause Stories automatically while your mouse hovers over the video.' },
  ];

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Settings &amp; Toolkit</h1>
        <p class="page-subtitle">Safe visual polish for instagram.com, Grid Previewer, and local DM snippets.</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <a href="#/pro" class="btn">Pro &amp; Backup</a>
        <a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open Instagram Desktop ↗</a>
      </div>
    </div>

    ${renderBanner()}

    <div class="card" style="margin-bottom:20px;">
      <h3 style="margin-top:0;">Instagram Desktop UI Polish</h3>
      <div class="user-list">
        ${prefItems.map((item) => `
          <div class="user-row">
            <div>
              <div class="username">${escapeHtml(item.label)}</div>
              <div class="user-meta">${escapeHtml(item.desc)}</div>
            </div>
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
              <input type="checkbox" class="desktop-pref-toggle" data-pref="${escapeHtml(item.key)}" ${prefs[item.key] ? 'checked' : ''}>
              <span>${prefs[item.key] ? 'On' : 'Off'}</span>
            </label>
          </div>
        `).join('')}
        <div class="user-row">
          <div>
            <div class="username">Weekly Snapshot Reminder</div>
            <div class="user-meta">Show an extension badge every 7 days reminding you to import a fresh export.</div>
          </div>
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" id="weekly-reminder-toggle" ${state.weeklyReminder ? 'checked' : ''}>
            <span>${state.weeklyReminder ? 'On' : 'Off'}</span>
          </label>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
        <div>
          <h3 style="margin:0;">3-Column Visual Grid Previewer</h3>
          <p class="user-meta" style="margin:2px 0 0;">Preview up to 9 upcoming posts or Reel covers in a 3-column Instagram grid locally.</p>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <select id="grid-aspect-select" class="select btn-sm" aria-label="Grid crop aspect ratio">
            <option value="1:1" ${gridAspectRatio === '1:1' ? 'selected' : ''}>1:1 Square</option>
            <option value="4:5" ${gridAspectRatio === '4:5' ? 'selected' : ''}>4:5 Portrait</option>
          </select>
          <label style="display:flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;">
            <input type="checkbox" id="grid-safe-zone-toggle" ${showGridSafeZones ? 'checked' : ''}> Safe-Zone Guides
          </label>
          <input id="grid-preview-input" type="file" accept="image/*" multiple hidden>
          <button id="grid-preview-add-btn" class="btn btn-sm btn-primary" type="button">+ Select Images</button>
          ${gridPreviewImages.length > 0 ? `<button id="grid-preview-clear-btn" class="btn btn-sm btn-danger" type="button">Clear</button>` : ''}
        </div>
      </div>
      <div class="grid-preview-3col">
        ${Array.from({ length: Math.max(6, Math.min(9, gridPreviewImages.length || 6)) }).map((_, i) => `
          <div class="grid-preview-cell" draggable="true" data-grid-idx="${i}" style="aspect-ratio:${gridAspectRatio === '4:5' ? '4 / 5' : '1 / 1'}; cursor:${gridPreviewImages[i] ? 'grab' : 'default'};" title="${gridPreviewImages[i] ? 'Drag to reorder grid slot' : `Slot ${i + 1}`}">
            ${gridPreviewImages[i] ? `<img src="${escapeHtml(gridPreviewImages[i])}" alt="Grid item ${i + 1}">` : `Slot ${i + 1}`}
            ${showGridSafeZones && gridPreviewImages[i] ? '<div class="grid-safe-zone" title="4:5 / 9:16 Safe Zone"></div>' : ''}
          </div>
        `).join('')}
      </div>
    </div>

    <div class="card">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
        <h3 style="margin:0;">DM Quick-Reply Snippets</h3>
        <button id="add-snippet-btn" class="btn btn-sm" type="button">+ Add Snippet</button>
      </div>
      <p class="user-meta" style="margin-top:0;">Click Copy to paste into Instagram DMs manually. ${!isPro() ? '(Free plan: up to 3 snippets)' : ''}</p>
      <div class="user-list">
        ${snippets.map((s) => `
          <div class="user-row" style="align-items:flex-start;">
            <div style="min-width:0;">
              <div class="username">${escapeHtml(s.title)}</div>
              <div class="user-meta">${escapeHtml(s.body)}</div>
            </div>
            <div class="user-actions">
              <button type="button" class="btn btn-sm copy-snippet-btn" data-body="${escapeHtml(s.body)}">Copy</button>
              <button type="button" class="btn btn-sm btn-danger delete-snippet-btn" data-id="${escapeHtml(s.id)}">×</button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}



function renderHistory() {
  const account = getActiveAccount();
  const { all } = getLatestSnapshots();

  let diffHtml = '';
  if (all.length >= 2) {
    const older = all.find((s) => s.id === compareOlderId) || all[1];
    const newer = all.find((s) => s.id === compareNewerId) || all[0];
    const diffAnalysis = computeAnalysis(newer, older, account.whitelist);
    const netDelta = newer.followers.length - older.followers.length;

    diffHtml = `
      <div class="card" style="margin-bottom:20px;">
        <h3 style="margin-top:0;">Compare Any Two Snapshots</h3>
        <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin-bottom:14px;">
          <select id="compare-older-select" class="select">
            ${all.map((s, idx) => `<option value="${escapeHtml(s.id)}" ${s.id === older.id ? 'selected' : ''}>From: #${all.length - idx} (${escapeHtml(formatDateTime(s.createdAt))})</option>`).join('')}
          </select>
          <span>→</span>
          <select id="compare-newer-select" class="select">
            ${all.map((s, idx) => `<option value="${escapeHtml(s.id)}" ${s.id === newer.id ? 'selected' : ''}>To: #${all.length - idx} (${escapeHtml(formatDateTime(s.createdAt))})</option>`).join('')}
          </select>
        </div>
        <div class="stats-grid" style="margin-bottom:0;">
          <div class="stat-card">
            <div class="stat-label">Net Follower Change</div>
            <div class="stat-value">${netDelta >= 0 ? `+${netDelta}` : netDelta}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">New Followers</div>
            <div class="stat-value" style="color:var(--success);">+${diffAnalysis.newFollowersSinceLast.length}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Unfollowed You</div>
            <div class="stat-value" style="color:var(--danger);">-${diffAnalysis.unfollowedSinceLast.length}</div>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Snapshot History (${escapeHtml(account.name)})</h1>
        <p class="page-subtitle">Compare your saved local exports over time.</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        ${all.filter((s) => s.source === 'live-modal-diff').length > 1 ? `<button id="compact-live-snaps-btn" class="btn" type="button" title="Keep all full Meta exports + latest live diff and prune intermediate live diffs">Compact Live Diffs</button>` : ''}
        ${all.length > 0 ? `<button id="clear-all-btn" class="btn btn-danger" type="button">Clear All Local Data</button>` : ''}
      </div>
    </div>

    ${renderBanner()}
    ${diffHtml}

    <div class="card">
      ${all.length === 0 ? `
        <div class="empty-state">
          <p>No snapshots saved yet. <a href="#/import" style="color:var(--accent); text-decoration:underline;">Import your first export</a>.</p>
        </div>
      ` : `
        <div class="user-list">
          ${all.map((snap, idx) => `
            <div class="user-row">
              <div>
                <div class="username">Snapshot #${all.length - idx} — ${escapeHtml(formatDateTime(snap.createdAt))} <span class="policy-pill" style="margin-left:6px;">${snap.source === 'live-modal-diff' ? 'Live Diff' : 'Full Meta Export'}</span></div>
                <div class="user-meta">
                  ${snap.followers.length} followers · ${snap.following.length} following · Source: ${escapeHtml(snap.label || (snap.source === 'live-modal-diff' ? 'Live Modal Diff' : 'Official Export'))}
                </div>
              </div>
              <div class="user-actions">
                <button type="button" class="btn btn-sm btn-danger delete-snap-btn" data-id="${escapeHtml(snap.id)}">Delete</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}



function reconcileAccountOnSnapshot(account, snapshot) {
  const followerSet = new Set((snapshot.followers || []).map((u) => u.username));
  const followingSet = new Set((snapshot.following || []).map((u) => u.username));
  const reqSet = new Set((snapshot.pendingRequests || []).map((u) => u.username));
  const now = Date.now();
  const thirtyDaysMs = 30 * 86400000;

  account.tags = account.tags || {};
  account.doneUnfollowed = Array.isArray(account.doneUnfollowed) ? account.doneUnfollowed : [];
  account.recentFollowBacks = Array.isArray(account.recentFollowBacks) ? account.recentFollowBacks : [];

  if (account.followedAt) {
    for (const uname of Object.keys(account.followedAt)) {
      if (followerSet.has(uname)) {
        delete account.followedAt[uname];
        if (account.tags[uname] === 'Unfollow') delete account.tags[uname];
        if (!account.recentFollowBacks.some((r) => r.username === uname)) {
          account.recentFollowBacks.unshift({ username: uname, at: now });
        }
      }
    }
    account.recentFollowBacks = account.recentFollowBacks.slice(0, 20);
  }

  for (const [uname, tag] of Object.entries(account.tags)) {
    if (tag !== 'Unfollow') continue;
    if (followerSet.has(uname)) {
      delete account.tags[uname];
    } else if (!followingSet.has(uname)) {
      delete account.tags[uname];
      if (!account.doneUnfollowed.includes(uname)) account.doneUnfollowed.push(uname);
    }
  }

  if (account.requestedProfiles) {
    for (const [uname, ts] of Object.entries(account.requestedProfiles)) {
      if (followingSet.has(uname) || followerSet.has(uname) || (now - ts >= thirtyDaysMs && !reqSet.has(uname))) {
        delete account.requestedProfiles[uname];
      }
    }
  }
}

function pushSnapshotToAccount(account, snapshot) {
  account.snapshots.push(snapshot);
  account.liveSyncChanges = 0;
  reconcileAccountOnSnapshot(account, snapshot);
  if (!isPro() && account.snapshots.length > FREE_LIMITS.maxSnapshotsPerAccount) {
    account.snapshots.sort((a, b) => b.createdAt - a.createdAt);
    account.snapshots = account.snapshots.slice(0, FREE_LIMITS.maxSnapshotsPerAccount);
  }
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function shouldExtractZipEntry(name) {
  const n = name.toLowerCase();
  const base = n.split('/').pop() || n;
  if (n.includes('__macosx/')) return false;
  if (base.endsWith('.csv')) {
    return base === 'connections.csv' || base === 'subscriptions.csv' || base.includes('follower') || base.includes('following');
  }
  if (!(base.endsWith('.json') || base.endsWith('.js') || base.endsWith('.html'))) {
    return false;
  }
  return (
    n.includes('followers_and_following') ||
    n.includes('connections/') ||
    base.startsWith('followers') ||
    base.startsWith('following') ||
    base.startsWith('follower') ||
    base.includes('recently_unfollowed') ||
    base.includes('pending_follow_requests') ||
    base.includes('user_data_tiktok') ||
    base.includes('top_accounts') ||
    base.includes('most_engaged')
  );
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const statusEl = document.getElementById('local-storage-status');
  const setStatus = (msg) => {
    if (statusEl) statusEl.textContent = msg;
  };

  try {
    const jsonTexts = [];
    let label = files.map((f) => f.name).join(', ');

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip')) {
        setStatus(`Scanning ${file.name} (${formatFileSize(file.size)}) — skipping media & DMs…`);
        let extracted;
        if (typeof file.slice === 'function') {
          extracted = await extractZipTextFilesFromBlob(file, shouldExtractZipEntry, (info) => {
            if (info.phase === 'scanned') {
              setStatus(`Scanned ${info.totalEntries} archive entries — reading ${info.matchedCount} connection file(s)…`);
            } else if (info.phase === 'extracted') {
              const shortName = String(info.fileName || '').split('/').pop();
              setStatus(`Reading ${shortName} (${formatFileSize(info.size)})…`);
            }
          });
        } else {
          const buffer = await file.arrayBuffer();
          extracted = await extractZipTextFiles(buffer, shouldExtractZipEntry);
        }
        jsonTexts.push(...extracted);
        label = file.name;
      } else if (
        lower.endsWith('.json') ||
        lower.endsWith('.js') ||
        lower.endsWith('.html') ||
        lower.endsWith('.csv')
      ) {
        const text = await file.text();
        jsonTexts.push({ name: file.name, text, size: file.size });
      }
    }

    const parsed = parseInstagramExportFiles(jsonTexts);
    if (parsed.matchedFiles.length === 0 || (parsed.followers.length === 0 && parsed.following.length === 0)) {
      const fileSummary = files.map((f) => `${f.name} (${formatFileSize(f.size)})`).join(', ');
      const sample = jsonTexts.slice(0, 5).map((f) => f.name.split('/').pop()).join(', ');
      setBanner(
        'error',
        `No follower/following export files matched in ${fileSummary} (${jsonTexts.length} connection file(s) scanned${sample ? `: ${sample}` : ''}). Make sure "Followers and following" was selected when exporting.`
      );
      render();
      return;
    }

    const account = getActiveAccount();
    const nextSnap = {
      id: `snap_${Date.now()}`,
      createdAt: Date.now(),
      platform: parsed.platform || 'instagram',
      label,
      followers: parsed.followers,
      following: parsed.following,
      recentlyUnfollowed: parsed.recentlyUnfollowed,
      pendingRequests: parsed.pendingRequests,
      topEngaged: parsed.topEngaged || [],
    };

    const commitImport = async () => {
      state = await updateState((draft) => {
        const target = (draft.accounts || []).find((a) => a.id === account.id) || draft.accounts?.[0];
        if (target) pushSnapshotToAccount(target, nextSnap);
        return true;
      });
      if (typeof chrome !== 'undefined' && chrome.action && chrome.action.setBadgeText) {
        chrome.action.setBadgeText({ text: '' });
      }
      const matchedSummary = parsed.matchedFiles.map((f) => f.split('/').pop()).slice(0, 4).join(', ');
      setBanner(
        'success',
        `Imported ${parsed.followers.length} followers and ${parsed.following.length} following (${(parsed.platform || 'instagram').toUpperCase()}) into ${account.name}${matchedSummary ? ` from ${matchedSummary}` : ''}.`
      );
      window.location.hash = '#/dashboard';
      render();
    };

    if ((account.snapshots || []).length > 0) {
      const latestExisting = [...account.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
      const diff = computeAnalysis(nextSnap, latestExisting, account.whitelist, account.tags || {});
      openConfirmModal({
        title: `Confirm Snapshot Import (${account.name})`,
        message: `Preview diff vs latest snapshot: +${diff.newFollowersSinceLast.length} new followers, -${diff.unfollowedSinceLast.length} unfollowers, and ${diff.pendingRequests.length} pending requests.`,
        confirmLabel: 'Commit Snapshot',
        onConfirm: commitImport,
      });
      return;
    }

    await commitImport();
  } catch (err) {
    setBanner('error', err?.message || 'Failed to parse the selected files.');
    render();
  }
}

async function loadDemoSnapshot() {
  const account = getActiveAccount();
  const nowSec = Math.floor(Date.now() / 1000);
  const demoPrev = {
    id: `demo_prev_${Date.now() - 1000}`,
    createdAt: Date.now() - 7 * 86400 * 1000,
    label: 'Demo Snapshot (7 days ago)',
    followers: [
      { username: 'alex_creates', href: 'https://www.instagram.com/alex_creates/', timestamp: nowSec - 900000 },
      { username: 'maya.studio', href: 'https://www.instagram.com/maya.studio/', timestamp: nowSec - 850000 },
      { username: 'dev_sam', href: 'https://www.instagram.com/dev_sam/', timestamp: nowSec - 800000 },
      { username: 'former_follower', href: 'https://www.instagram.com/former_follower/', timestamp: nowSec - 750000 },
    ],
    following: [
      { username: 'alex_creates', href: 'https://www.instagram.com/alex_creates/', timestamp: nowSec - 900000 },
      { username: 'maya.studio', href: 'https://www.instagram.com/maya.studio/', timestamp: nowSec - 850000 },
      { username: 'nasa', href: 'https://www.instagram.com/nasa/', timestamp: nowSec - 700000 },
      { username: 'design_daily', href: 'https://www.instagram.com/design_daily/', timestamp: nowSec - 650000 },
    ],
    recentlyUnfollowed: [],
    pendingRequests: [],
  };

  const demoCurr = {
    id: `demo_curr_${Date.now()}`,
    createdAt: Date.now(),
    label: 'Demo Snapshot (Today)',
    followers: [
      { username: 'alex_creates', href: 'https://www.instagram.com/alex_creates/', timestamp: nowSec - 900000 },
      { username: 'maya.studio', href: 'https://www.instagram.com/maya.studio/', timestamp: nowSec - 850000 },
      { username: 'dev_sam', href: 'https://www.instagram.com/dev_sam/', timestamp: nowSec - 800000 },
      { username: 'new_fan_2026', href: 'https://www.instagram.com/new_fan_2026/', timestamp: nowSec - 3600 },
    ],
    following: [
      { username: 'alex_creates', href: 'https://www.instagram.com/alex_creates/', timestamp: nowSec - 900000 },
      { username: 'maya.studio', href: 'https://www.instagram.com/maya.studio/', timestamp: nowSec - 850000 },
      { username: 'nasa', href: 'https://www.instagram.com/nasa/', timestamp: nowSec - 700000 },
      { username: 'design_daily', href: 'https://www.instagram.com/design_daily/', timestamp: nowSec - 650000 },
      { username: 'former_follower', href: 'https://www.instagram.com/former_follower/', timestamp: nowSec - 600000 },
    ],
    recentlyUnfollowed: [],
    pendingRequests: [
      { username: 'private_chef_nyc', href: 'https://www.instagram.com/private_chef_nyc/', timestamp: nowSec - 86400 },
    ],
  };

  pushSnapshotToAccount(account, demoPrev);
  pushSnapshotToAccount(account, demoCurr);
  await saveState(state);
  setBanner('success', 'Loaded two demo snapshots so you can explore unfollowers, non-followers, and history.');
  window.location.hash = '#/dashboard';
  render();
}

function attachListeners(route) {
  if (route === 'focus') {
    const togglePersonalModules = async () => {
      state.lifeGuard = { ...(state.lifeGuard || {}), showPersonalModules: !state.lifeGuard?.showPersonalModules };
      state = await saveState(state);
      render();
    };
    const togglePmBtn = document.getElementById('toggle-personal-modules-btn');
    if (togglePmBtn) togglePmBtn.addEventListener('click', togglePersonalModules);
    const enablePmBtn = document.getElementById('enable-personal-modules-btn');
    if (enablePmBtn) enablePmBtn.addEventListener('click', togglePersonalModules);
    const ensureLifeGuard = () => {
      state.lifeGuard = {
        purposeGate: true,
        dailyCapMinutes: 15,
        createBeforeConsume: true,
        lateNightExit: true,
        dailySeconds: {},
        createdDates: {},
        walkAwayDates: {},
        ...(state.lifeGuard || {}),
      };
      return state.lifeGuard;
    };
    const fmtLgToday = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const lgMainCheck = document.getElementById('lg-main-thing-check');
    if (lgMainCheck) {
      lgMainCheck.addEventListener('change', async () => {
        const lg = ensureLifeGuard();
        const k = fmtLgToday();
        lg.createdDates = { ...(lg.createdDates || {}) };
        if (lgMainCheck.checked) lg.createdDates[k] = true;
        else delete lg.createdDates[k];
        state = await saveState(state);
        render();
      });
    }
    const lgPurposeGate = document.getElementById('lg-purpose-gate');
    if (lgPurposeGate) {
      lgPurposeGate.addEventListener('change', async () => {
        const lg = ensureLifeGuard();
        lg.purposeGate = lgPurposeGate.checked;
        state = await saveState(state);
        render();
      });
    }
    const lgCreateLock = document.getElementById('lg-create-lock');
    if (lgCreateLock) {
      lgCreateLock.addEventListener('change', async () => {
        const lg = ensureLifeGuard();
        lg.createBeforeConsume = lgCreateLock.checked;
        state = await saveState(state);
        render();
      });
    }
    const lgLateNight = document.getElementById('lg-late-night');
    if (lgLateNight) {
      lgLateNight.addEventListener('change', async () => {
        const lg = ensureLifeGuard();
        lg.lateNightExit = lgLateNight.checked;
        state = await saveState(state);
        render();
      });
    }
    const lgDailyCap = document.getElementById('lg-daily-cap');
    if (lgDailyCap) {
      lgDailyCap.addEventListener('change', async () => {
        const lg = ensureLifeGuard();
        lg.dailyCapMinutes = Math.max(5, Math.min(180, Math.round(Number(lgDailyCap.value) || 15)));
        state = await saveState(state);
        render();
      });
    }
    document.querySelectorAll('.circle-checkin-irl-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        account.lastDmAt = account.lastDmAt || {};
        account.lastDmAt[username] = Date.now();
        state = await saveState(state);
        setBanner('success', `Logged IRL check-in with @${username}.`);
        render();
      });
    });

    const ensureDgLog = (username) => {
      account.datingGuard = account.datingGuard || { weeklyPicks: {}, logs: {} };
      account.datingGuard.logs = account.datingGuard.logs || {};
      account.datingGuard.logs[username] = account.datingGuard.logs[username] || {
        firstDmAt: null,
        lastDmAt: null,
        initiatedYou: 0,
        initiatedThem: 0,
        lastInitiator: '',
        metIrlAt: null,
      };
      return account.datingGuard.logs[username];
    };

    document.querySelectorAll('.dg-copy-opener-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const opener = generateContextOpener(username, account, getMergedProfileHistory(account));
        try {
          await navigator.clipboard.writeText(opener);
          setBanner('success', `Copied context opener for @${username}.`);
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    });

    document.querySelectorAll('.dg-copy-exit-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const log = ensureDgLog(username);
        log.exitedAt = Date.now();
        const lesson = window.prompt('Optional 1-line lesson for next time (Cancel to skip):');
        if (lesson && lesson.trim()) {
          account.datingGuard = account.datingGuard || { weeklyPicks: {}, logs: {}, lessons: [] };
          account.datingGuard.lessons = Array.isArray(account.datingGuard.lessons) ? account.datingGuard.lessons : [];
          account.datingGuard.lessons.unshift({ username, text: lesson.trim().slice(0, 180), at: Date.now() });
          account.datingGuard.lessons = account.datingGuard.lessons.slice(0, 20);
        }
        state = await saveState(state);
        const msg = `Hey — enjoyed chatting, just being honest that I'm not feeling the right match right now. Wishing you the best!`;
        try {
          await navigator.clipboard.writeText(msg);
          setBanner('success', `Copied kind exit note for @${username} & logged clean exit.`);
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    });

    document.querySelectorAll('.dg-kept-plan-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const log = ensureDgLog(username);
        log.keptPlans = (Number(log.keptPlans) || 0) + 1;
        log.lastDmAt = Date.now();
        account.lastDmAt = account.lastDmAt || {};
        account.lastDmAt[username] = Date.now();
        state = await saveState(state);
        setBanner('success', `Logged Kept Plan for @${username} (${log.keptPlans} kept).`);
        render();
      });
    });

    document.querySelectorAll('.dg-flaked-plan-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const log = ensureDgLog(username);
        log.flakedPlans = (Number(log.flakedPlans) || 0) + 1;
        state = await saveState(state);
        setBanner('info', `Logged Flaked plan for @${username} (${log.flakedPlans} flaked).`);
        render();
      });
    });

    document.querySelectorAll('.dg-copy-clarity-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const msg = `Hey — really enjoyed getting to know you so far. Just wanted to check in honestly: what are you looking for right now so we're on the same page?`;
        try {
          await navigator.clipboard.writeText(msg);
          setBanner('success', `Copied Day-21 clarity script for @${username}.`);
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    });

    document.querySelectorAll('.dg-clarity-done-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const log = ensureDgLog(username);
        log.clarityDoneAt = Date.now();
        state = await saveState(state);
        setBanner('success', `Marked clarity conversation aligned for @${username}.`);
        render();
      });
    });

    const dgSaveCooloffBtn = document.getElementById('dg-save-cooloff-btn');
    if (dgSaveCooloffBtn) {
      dgSaveCooloffBtn.addEventListener('click', async () => {
        const text = String(document.getElementById('dg-cooloff-text')?.value || '');
        state.lifeGuard = state.lifeGuard || {};
        state.lifeGuard.coolOffDraft = text.slice(0, 600);
        state = await saveState(state);
        setBanner('success', 'Saved cool-off draft locally. Sleep on it before sending.');
        render();
      });
    }

    const dgCopyRepairBtn = document.getElementById('dg-copy-repair-btn');
    if (dgCopyRepairBtn) {
      dgCopyRepairBtn.addEventListener('click', async () => {
        const msg = `Hey — I want to talk through what happened calmly instead of reacting. When it happened I felt [feeling]. Can we find a quick time to sort it out?`;
        try {
          await navigator.clipboard.writeText(msg);
          setBanner('success', 'Copied calm repair script.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }

    const dgClearCooloffBtn = document.getElementById('dg-clear-cooloff-btn');
    if (dgClearCooloffBtn) {
      dgClearCooloffBtn.addEventListener('click', async () => {
        state.lifeGuard = state.lifeGuard || {};
        state.lifeGuard.coolOffDraft = '';
        state = await saveState(state);
        render();
      });
    }

    document.querySelectorAll('.dg-init-you-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const nowTs = Date.now();
        const log = ensureDgLog(username);
        if (!log.firstDmAt) log.firstDmAt = nowTs;
        log.lastDmAt = nowTs;
        log.initiatedYou = (Number(log.initiatedYou) || 0) + 1;
        log.lastInitiator = 'you';
        account.lastDmAt = account.lastDmAt || {};
        account.lastDmAt[username] = nowTs;
        state = await saveState(state);
        setBanner('success', `Logged DM sent to @${username} (${log.initiatedYou} by you).`);
        render();
      });
    });

    document.querySelectorAll('.dg-init-them-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const nowTs = Date.now();
        const log = ensureDgLog(username);
        if (!log.firstDmAt) log.firstDmAt = nowTs;
        log.lastDmAt = nowTs;
        log.initiatedThem = (Number(log.initiatedThem) || 0) + 1;
        log.lastInitiator = 'them';
        account.lastDmAt = account.lastDmAt || {};
        account.lastDmAt[username] = nowTs;
        state = await saveState(state);
        setBanner('success', `Logged reply/DM from @${username}.`);
        render();
      });
    });

    document.querySelectorAll('.dg-met-irl-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const nowTs = Date.now();
        const log = ensureDgLog(username);
        log.metIrlAt = nowTs;
        log.lastDmAt = nowTs;
        account.lastDmAt = account.lastDmAt || {};
        account.lastDmAt[username] = nowTs;
        account.tags = account.tags || {};
        if (!['Inner Circle', 'Core Fan', 'Work', 'Work / Peer', 'Work-Life'].includes(account.tags[username] || '')) {
          account.tags[username] = 'Inner Circle';
        }
        state = await saveState(state);
        setBanner('success', `Marked @${username} as Met IRL (graduated to Inner Circle)`);
        render();
      });
    });

    document.querySelectorAll('.dg-not-match-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        const log = ensureDgLog(username);
        log.exitedAt = Date.now();
        account.tags = account.tags || {};
        account.mutedProfiles = account.mutedProfiles || {};
        account.tags[username] = 'Not a Match';
        account.mutedProfiles[username] = Date.now();
        state = await saveState(state);
        setBanner('info', `Tagged @${username} as Not a Match & muted locally.`);
        render();
      });
    });

    const dgAddIntentBtn = document.getElementById('dg-add-intent-btn');
    if (dgAddIntentBtn) {
      dgAddIntentBtn.addEventListener('click', async () => {
        const rawHandle = String(document.getElementById('dg-handle-input')?.value || '').trim().replace(/^@/, '').toLowerCase();
        const intent = String(document.getElementById('dg-intent-input')?.value || 'Dating');
        const source = String(document.getElementById('dg-source-input')?.value || 'IG');
        const note = String(document.getElementById('dg-note-input')?.value || '').trim();
        if (!rawHandle) {
          setBanner('info', 'Enter an @username to log intent.');
          render();
          return;
        }
        account.tags = account.tags || {};
        account.tags[rawHandle] = intent;
        const log = ensureDgLog(rawHandle);
        log.source = source;
        if (note) {
          account.notes = account.notes || {};
          account.notes[rawHandle] = note;
        }
        state = await saveState(state);
        setBanner('success', `Saved @${rawHandle} (${source}) as "${intent}"${note ? ' with private note' : ''}.`);
        render();
      });
    }

    const ensureStoryEngine = () => {
      state.storyEngine = {
        dailyQuests: {},
        earnLeads: [],
        storyVault: [],
        lastArc: 'problem_payoff',
        ...(state.storyEngine || {}),
      };
      return state.storyEngine;
    };
    const seTodayKey = fmtLgToday();
    const bindQuestToggle = (id, field) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', async () => {
        const se = ensureStoryEngine();
        se.dailyQuests = { ...(se.dailyQuests || {}) };
        const prev = { build: false, story: false, earn: false, shipNote: '', ...(se.dailyQuests[seTodayKey] || {}) };
        prev[field] = el.checked;
        se.dailyQuests[seTodayKey] = prev;
        state = await saveState(state);
        render();
      });
    };
    bindQuestToggle('se-quest-build', 'build');
    bindQuestToggle('se-quest-story', 'story');
    bindQuestToggle('se-quest-earn', 'earn');

    const seShipNoteSave = document.getElementById('se-ship-note-save');
    if (seShipNoteSave) {
      seShipNoteSave.addEventListener('click', async () => {
        const text = String(document.getElementById('se-ship-note-input')?.value || '').trim().slice(0, 140);
        if (!text) return;
        const se = ensureStoryEngine();
        se.dailyQuests = { ...(se.dailyQuests || {}) };
        const prev = { build: false, story: false, earn: false, shipNote: '', ...(se.dailyQuests[seTodayKey] || {}) };
        prev.shipNote = text;
        prev.build = true;
        se.dailyQuests[seTodayKey] = prev;
        account.proofOfWorkLog = Array.isArray(account.proofOfWorkLog) ? account.proofOfWorkLog : [];
        account.proofOfWorkLog.unshift({ title: text, category: 'craft', date: seTodayKey, at: Date.now() });
        account.proofOfWorkLog = account.proofOfWorkLog.slice(0, 100);
        state = await saveState(state);
        setBanner('success', `Logged today's proof of work: "${text}"`);
        render();
      });
    }

    const seArcSelect = document.getElementById('se-arc-select');
    if (seArcSelect) {
      seArcSelect.addEventListener('change', async () => {
        const se = ensureStoryEngine();
        se.lastArc = seArcSelect.value;
        state = await saveState(state);
      });
    }

    const getSeDraft = () => buildStoryBlueprint({
      arc: document.getElementById('se-arc-select')?.value || 'problem_payoff',
      topic: document.getElementById('se-topic-input')?.value || '',
      detail: document.getElementById('se-detail-input')?.value || '',
      payoff: document.getElementById('se-payoff-input')?.value || '',
    });

    const seCopyStoryBtn = document.getElementById('se-copy-story-btn');
    if (seCopyStoryBtn) {
      seCopyStoryBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(getSeDraft());
          setBanner('success', 'Copied living story draft to clipboard.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }

    const seSaveVaultBtn = document.getElementById('se-save-vault-btn');
    if (seSaveVaultBtn) {
      seSaveVaultBtn.addEventListener('click', async () => {
        const draft = getSeDraft();
        const se = ensureStoryEngine();
        se.storyVault = Array.isArray(se.storyVault) ? se.storyVault : [];
        se.storyVault.unshift({ id: `sv_${Date.now()}`, text: draft, arc: se.lastArc || 'problem_payoff', createdAt: Date.now() });
        se.storyVault = se.storyVault.slice(0, 50);
        state = await saveState(state);
        setBanner('success', 'Saved story draft to your local Vault.');
        render();
      });
    }

    const seLintInput = document.getElementById('se-lint-input');
    const seLintResult = document.getElementById('se-lint-result');
    if (seLintInput && seLintResult) {
      seLintInput.addEventListener('input', () => {
        const res = lintCaptionForStory(seLintInput.value);
        if (!seLintInput.value.trim()) {
          seLintResult.textContent = 'Flags flat filler (good vibes, grateful, link in bio) & missing numbers/tension.';
          return;
        }
        const parts = [`Score ${res.score}/100`];
        if (res.flatFlags.length) parts.push(`Flat filler: ${res.flatFlags.join(', ')}`);
        if (res.missing.length) parts.push(`Missing: ${res.missing.join(' · ')}`);
        if (res.ok) parts.push('Strong living story — specific & grounded.');
        seLintResult.textContent = parts.join(' · ');
      });
    }

    const seCopySparkBtn = document.getElementById('se-copy-spark-btn');
    if (seCopySparkBtn) {
      seCopySparkBtn.addEventListener('click', async () => {
        const seSum = computeStoryEngineSummary(state, account);
        try {
          await navigator.clipboard.writeText(seSum.spark);
          setBanner('success', 'Copied today\'s creative spark prompt.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }

    const seRemixVaultBtn = document.getElementById('se-remix-vault-btn');
    if (seRemixVaultBtn) {
      seRemixVaultBtn.addEventListener('click', async () => {
        const vault = ensureStoryEngine().storyVault || [];
        if (!vault.length) return;
        const pick = vault[Math.floor(Math.random() * vault.length)];
        try {
          await navigator.clipboard.writeText(pick.text);
          setBanner('success', 'Copied a random saved story from your Vault to remix.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }

    const seAddLeadBtn = document.getElementById('se-add-lead-btn');
    if (seAddLeadBtn) {
      seAddLeadBtn.addEventListener('click', async () => {
        const target = String(document.getElementById('se-lead-target')?.value || '').trim();
        const offer = String(document.getElementById('se-lead-offer')?.value || '').trim();
        const amountInr = Math.max(0, Number(document.getElementById('se-lead-amount')?.value) || 0);
        if (!target || !offer) {
          setBanner('info', 'Enter who you can help and the offer/problem solved.');
          render();
          return;
        }
        const se = ensureStoryEngine();
        se.earnLeads = Array.isArray(se.earnLeads) ? se.earnLeads : [];
        se.earnLeads.unshift({ id: `el_${Date.now()}`, target: target.slice(0, 80), offer: offer.slice(0, 120), stage: 'Lead', amountInr, createdAt: Date.now() });
        se.earnLeads = se.earnLeads.slice(0, 50);
        state = await saveState(state);
        setBanner('success', `Added Earn Lead: ${target}`);
        render();
      });
    }

    document.querySelectorAll('.se-lead-stage-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const next = btn.dataset.next;
        const se = ensureStoryEngine();
        se.earnLeads = (se.earnLeads || []).map((l) => (l.id === id ? { ...l, stage: next } : l));
        state = await saveState(state);
        render();
      });
    });

    document.querySelectorAll('.se-lead-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const se = ensureStoryEngine();
        se.earnLeads = (se.earnLeads || []).filter((l) => l.id !== id);
        state = await saveState(state);
        render();
      });
    });

    return;
  }

  const account = getActiveAccount();
  const demoBtn = document.getElementById('load-demo-btn');
  if (demoBtn) {
    demoBtn.addEventListener('click', loadDemoSnapshot);
  }

  if (route === 'dashboard') {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        displayLimit = 100;
        render();
      });
    });

    const loadMoreBtn = document.getElementById('load-more-users-btn');
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', () => {
        displayLimit += 100;
        render();
      });
    }

    const searchInput = document.getElementById('search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
          searchDebounceTimer = null;
          displayLimit = 100;
          render();
          const nextInput = document.getElementById('search-input');
          if (nextInput) {
            nextInput.focus();
            nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
          }
        }, 120);
      });
    }

    const sortSelect = document.getElementById('sort-select');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        sortOrder = e.target.value;
        render();
      });
    }

    const tagFilterSelect = document.getElementById('tag-filter-select');
    if (tagFilterSelect) {
      tagFilterSelect.addEventListener('change', (e) => {
        tagFilter = e.target.value;
        render();
      });
    }

    const ageFilterSelect = document.getElementById('age-filter-select');
    if (ageFilterSelect) {
      ageFilterSelect.addEventListener('change', (e) => {
        ageFilter = e.target.value;
        render();
      });
    }

    const visibilityFilterSelect = document.getElementById('visibility-filter-select');
    if (visibilityFilterSelect) {
      visibilityFilterSelect.addEventListener('change', (e) => {
        visibilityFilter = e.target.value;
        render();
      });
    }

    const mutualsFilterSelect = document.getElementById('mutuals-filter-select');
    if (mutualsFilterSelect) {
      mutualsFilterSelect.addEventListener('change', (e) => {
        mutualsFilter = e.target.value;
        render();
      });
    }

    const relationFilterSelect = document.getElementById('relation-filter-select');
    if (relationFilterSelect) {
      relationFilterSelect.addEventListener('change', (e) => {
        relationFilter = e.target.value;
        render();
      });
    }

    const triageToggleBtn = document.getElementById('triage-toggle-btn');
    if (triageToggleBtn) {
      triageToggleBtn.addEventListener('click', () => {
        triageEnabled = !triageEnabled;
        if (triageEnabled) triageIndex = 0;
        render();
      });
    }

    const triageUndoBtn = document.getElementById('triage-undo-btn');
    if (triageUndoBtn) {
      triageUndoBtn.addEventListener('click', () => performTriageUndo(account));
    }

    const hideVerifiedBtn = document.getElementById('hide-verified-btn');
    if (hideVerifiedBtn) {
      hideVerifiedBtn.addEventListener('click', () => {
        hideVerifiedFilter = !hideVerifiedFilter;
        render();
      });
    }

    const cutOnlyBtn = document.getElementById('cut-only-btn');
    if (cutOnlyBtn) {
      cutOnlyBtn.addEventListener('click', () => {
        cutOnlyFilter = !cutOnlyFilter;
        render();
      });
    }

    const resetFiltersBtn = document.getElementById('reset-filters-btn');
    if (resetFiltersBtn) {
      resetFiltersBtn.addEventListener('click', () => {
        searchQuery = '';
        tagFilter = 'all';
        visibilityFilter = 'all';
        mutualsFilter = 'all';
        relationFilter = 'all';
        ageFilter = 'all';
        hideVerifiedFilter = false;
        cutOnlyFilter = false;
        render();
      });
    }

    const copyHandlesBtn = document.getElementById('copy-handles-btn');
    if (copyHandlesBtn) {
      copyHandlesBtn.addEventListener('click', async () => {
        if (!currentVisibleTriageList.length) return;
        const text = currentVisibleTriageList.map((u) => `@${u.username}`).join('\n');
        try {
          await navigator.clipboard.writeText(text);
          setBanner('success', `Copied ${currentVisibleTriageList.length} @handle(s) to clipboard.`);
          render();
        } catch {}
      });
    }

    const toggleLiveBtn = document.getElementById('toggle-live-events-btn');
    if (toggleLiveBtn) {
      toggleLiveBtn.addEventListener('click', () => {
        showLiveEventsFeed = !showLiveEventsFeed;
        render();
      });
    }

    const clearLiveBtn = document.getElementById('clear-live-events-btn');
    if (clearLiveBtn) {
      clearLiveBtn.addEventListener('click', async () => {
        account.liveEvents = [];
        await saveState(state);
        showLiveEventsFeed = false;
        render();
      });
    }

    const guidedBtn = document.getElementById('start-guided-cleanup-btn');
    if (guidedBtn) {
      guidedBtn.addEventListener('click', async () => {
        const { current } = getLatestSnapshots();
        if (!current) return;
        const { cleanupQueue, prSet } = buildFollowQueues(account, current);
        const bucket = document.getElementById('cleanup-bucket-select')?.value || 'all';
        const safeKws = (Array.isArray(account.safeKeywords) ? account.safeKeywords : []).map((k) => String(k || '').trim().toLowerCase()).filter(Boolean);
        const isSafeKw = (u) => safeKws.some((k) => u.includes(k));
        let filtered = cleanupQueue.filter((u) => !isSafeKw(u.username));
        if (bucket === 'pr') filtered = filtered.filter((u) => prSet.has(u.username));
        else if (bucket === 'tagged') filtered = filtered.filter((u) => account.tags?.[u.username] === 'Unfollow');
        else if (bucket === 'overdue') filtered = filtered.filter((u) => Boolean(account.followedAt?.[u.username] && Date.now() - account.followedAt[u.username] >= 7 * 86400000));
        if (filtered.length === 0) {
          setBanner('info', `No accounts match the "${bucket}" cleanup bucket.`);
          render();
          return;
        }
        const queue = filtered.slice(0, 100).map((u) => u.username);
        account.guidedCleanupQueue = queue;
        if (typeof account.guidedAutoRefill !== 'boolean') account.guidedAutoRefill = true;
        await saveState(state);
        const targetUrl = `https://www.instagram.com/${encodeURIComponent(queue[0])}/?ig_guided=1`;
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url: targetUrl, active: true });
        } else {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        }
      });
    }

    const saveSafeKwBtn = document.getElementById('save-safe-keywords-btn');
    if (saveSafeKwBtn) {
      saveSafeKwBtn.addEventListener('click', async () => {
        const raw = document.getElementById('safe-keywords-input')?.value || '';
        account.safeKeywords = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        await saveState(state);
        setBanner('success', `Saved ${account.safeKeywords.length} safe keyword(s) protected from cleanup.`);
        render();
      });
    }

    const modalCleanupBtn = document.getElementById('start-modal-cleanup-btn');
    if (modalCleanupBtn) {
      modalCleanupBtn.addEventListener('click', () => {
        const handle = String(account.handle || '').replace(/^@/, '').trim();
        const igOrigin = 'https://' + 'www.instagram.com';
        const targetUrl = handle
          ? `${igOrigin}/${encodeURIComponent(handle)}/following/?ig_modal_cleanup=1`
          : `${igOrigin}/?ig_modal_cleanup=1`;
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url: targetUrl, active: true });
        } else {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        }
      });
    }

    const autoPickBtn = document.getElementById('auto-pick-cuts-btn');
    if (autoPickBtn) {
      autoPickBtn.addEventListener('click', async () => {
        const { current, previous } = getLatestSnapshots();
        if (!current) return;
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const doneSet = new Set(account.doneUnfollowed || []);
        const wlSet = new Set(account.whitelist || []);
        const safeKws = (Array.isArray(account.safeKeywords) ? account.safeKeywords : []).map((k) => String(k || '').trim().toLowerCase()).filter(Boolean);
        const engagedSet = new Set((analysis.topEngaged || []).map((u) => u.username));
        const { prSet, followerSet } = buildFollowQueues(account, current);
        const dwCtx = { followerSet, engagedSet, prSet, account };
        const candidates = analysis.notFollowingBack
          .filter((u) => {
            if (doneSet.has(u.username) || wlSet.has(u.username)) return false;
            if (safeKws.some((k) => u.username.includes(k))) return false;
            const fAt = account.followedAt?.[u.username];
            if (fAt && (Date.now() - fAt) < 7 * 86400000) return false;
            if (account.lastDmAt?.[u.username] || account.lastInteractionAt?.[u.username] || account.followReasons?.[u.username]) return false;
            return true;
          })
          .map((u) => ({ username: u.username, dw: computeDeadWeightScore(u.username, dwCtx) }))
          .sort((a, b) => b.dw - a.dw)
          .slice(0, 100)
          .map((x) => x.username);
        if (candidates.length === 0) {
          setBanner('info', 'No eligible cold dead-weight accounts to auto-pick.');
          render();
          return;
        }
        account.tags = account.tags || {};
        candidates.forEach((u) => { account.tags[u] = 'Unfollow'; });
        account.guidedCleanupQueue = candidates;
        if (typeof account.guidedAutoRefill !== 'boolean') account.guidedAutoRefill = true;
        await saveState(state);
        const targetUrl = `https://www.instagram.com/${encodeURIComponent(candidates[0])}/?ig_guided=1`;
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url: targetUrl, active: true });
        } else {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        }
      });
    }

    document.querySelectorAll('.row-cut-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        account.tags = account.tags || {};
        account.mutedProfiles = account.mutedProfiles || {};
        if (account.tags[username] === 'Unfollow') {
          delete account.tags[username];
          delete account.mutedProfiles[username];
        } else {
          account.tags[username] = 'Unfollow';
          account.mutedProfiles[username] = Date.now();
        }
        await saveState(state);
        render();
      });
    });

    const cmdPaletteBtn = document.getElementById('cmd-palette-btn');
    if (cmdPaletteBtn) {
      cmdPaletteBtn.addEventListener('click', openDashboardCommandBar);
    }

    const paceSettingsBtn = document.getElementById('pace-settings-btn');
    if (paceSettingsBtn) {
      paceSettingsBtn.addEventListener('click', openPaceSettingsModal);
    }

    const toggleMoreToolsBtn = document.getElementById('toggle-more-tools-btn');
    if (toggleMoreToolsBtn) {
      toggleMoreToolsBtn.addEventListener('click', () => {
        showMoreTools = !showMoreTools;
        render();
      });
    }

    const toggleStatusDrawerBtn = document.getElementById('toggle-status-drawer-btn');
    if (toggleStatusDrawerBtn) {
      toggleStatusDrawerBtn.addEventListener('click', () => {
        showStatusDrawer = !showStatusDrawer;
        render();
      });
    }

    const moreTabsSelect = document.getElementById('more-tabs-select');
    if (moreTabsSelect) {
      moreTabsSelect.addEventListener('change', () => {
        if (!moreTabsSelect.value) return;
        activeTab = moreTabsSelect.value;
        displayLimit = PAGE_SIZE;
        triageIndex = 0;
        render();
      });
    }

    const startMutualAuditBtn = document.getElementById('start-mutual-audit-btn');
    if (startMutualAuditBtn) {
      startMutualAuditBtn.addEventListener('click', async () => {
        const list = (startMutualAuditBtn.dataset.users || '').split(',').filter(Boolean).slice(0, 100);
        if (list.length === 0) return;
        account.guidedCleanupQueue = list;
        account.guidedMode = 'mutualAudit';
        await saveState(state);
        const targetUrl = `https://www.instagram.com/${encodeURIComponent(list[0])}/?ig_guided=1`;
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url: targetUrl, active: true });
        } else {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        }
      });
    }

    document.querySelectorAll('.mutual-mute-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        account.tags = account.tags || {};
        account.mutedProfiles = account.mutedProfiles || {};
        account.tags[username] = 'Social Obligation';
        account.mutedProfiles[username] = Date.now();
        await saveState(state);
        setBanner('success', `Marked @${username} as Social Obligation (Mute, keep follow).`);
        render();
      });
    });

    document.querySelectorAll('.mutual-cut-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        account.tags = account.tags || {};
        account.mutedProfiles = account.mutedProfiles || {};
        account.tags[username] = 'Unfollow';
        account.mutedProfiles[username] = Date.now();
        await saveState(state);
        setBanner('success', `Queued mutual @${username} for Unfollow & Mute.`);
        render();
      });
    });

    const queueDeadBtn = document.getElementById('queue-top-deadweight-btn');
    if (queueDeadBtn) {
      queueDeadBtn.addEventListener('click', async () => {
        const list = (queueDeadBtn.dataset.users || '').split(',').filter(Boolean);
        if (list.length === 0) return;
        account.tags = account.tags || {};
        account.mutedProfiles = account.mutedProfiles || {};
        const nowTs = Date.now();
        list.forEach((u) => {
          account.tags[u] = 'Unfollow';
          account.mutedProfiles[u] = nowTs;
        });
        await saveState(state);
        setBanner('success', `Queued ${list.length} top dead-weight account(s) for Unfollow & Mute.`);
        render();
      });
    }

    const checkLiveBtn = document.getElementById('check-live-ig-btn');
    if (checkLiveBtn) {
      checkLiveBtn.addEventListener('click', () => {
        const url = 'https://www.instagram.com/notifications/?ig_live_check=1';
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
          chrome.tabs.create({ url, active: true });
        } else {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      });
    }

    const inspectUnscannedBtn = document.getElementById('inspect-unscanned-btn');
    if (inspectUnscannedBtn) {
      inspectUnscannedBtn.addEventListener('click', () => {
        const { current, previous } = getLatestSnapshots();
        if (!current) return;
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const doneSet = new Set(account.doneUnfollowed || []);
        const unscanned = analysis.notFollowingBack
          .filter((u) => !doneSet.has(u.username) && typeof account.profileHistory?.[u.username]?.isPrivate !== 'boolean')
          .slice(0, 5);
        unscanned.forEach((u) => {
          if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
            chrome.tabs.create({ url: u.href, active: false });
          } else {
            window.open(u.href, '_blank', 'noopener,noreferrer');
          }
        });
      });
    }

    const healthCardBtn = document.getElementById('export-health-card-btn');
    if (healthCardBtn) {
      healthCardBtn.addEventListener('click', () => {
        const { current, previous } = getLatestSnapshots();
        if (!current) return;
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const doneSet = new Set(account.doneUnfollowed || []);
        const { prAudit } = buildFollowQueues(account, current);

        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 420;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#09090b';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.strokeStyle = '#27272a';
        ctx.lineWidth = 2;
        ctx.strokeRect(18, 18, c.width - 36, c.height - 36);

        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText('IG INSIGHTS · AUDIENCE HEALTH CARD', 44, 58);

        ctx.fillStyle = '#fafafa';
        ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(account.name || 'Main Account', 44, 98);

        ctx.fillStyle = '#a1a1aa';
        ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(`Snapshot: ${new Date(current.createdAt || Date.now()).toLocaleDateString()}`, 44, 126);

        const kpis = [
          ['PR RISK FLAGS', `${prAudit.length}`],
          ['FOLLOW-BACK %', `${analysis.followBackRatio}%`],
          ['FOLLOWERS', current.followers.length.toLocaleString()],
          ['FOLLOWING', current.following.length.toLocaleString()],
          ['MUTUALS', analysis.mutuals.length.toLocaleString()],
          ['PR FLAGGED / CLEANED', `${prAudit.length} / ${doneSet.size}`],
        ];
        kpis.forEach(([label, val], idx) => {
          const col = idx % 3;
          const row = Math.floor(idx / 3);
          const x = 44 + col * 245;
          const y = 185 + row * 92;
          ctx.fillStyle = '#71717a';
          ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillText(label, x, y);
          ctx.fillStyle = '#f4f4f5';
          ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillText(val, x, y + 32);
        });

        const link = document.createElement('a');
        link.download = `ig-health-card-${new Date().toISOString().slice(0, 10)}.png`;
        link.href = c.toDataURL('image/png');
        link.click();
      });
    }

    const bulkTagSelect = document.getElementById('bulk-tag-select');
    if (bulkTagSelect) {
      bulkTagSelect.addEventListener('change', async (e) => {
        const chosenTag = e.target.value;
        if (!chosenTag) return;
        const { current, previous } = getLatestSnapshots();
        if (!current) return;
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const doneSet = new Set(account.doneUnfollowed || []);
        const whitelistedUsers = (current.following || []).filter((u) => account.whitelist.includes(u.username));
        const { cleanupQueue, expired7d, pending7d, offHoursReview, prAudit } = buildFollowQueues(account, current);
        const pendingNotBack = analysis.notFollowingBack.filter((u) => !doneSet.has(u.username));
        const map = {
          ...analysis,
          notFollowingBack: pendingNotBack,
          cleanupQueue,
          expired7d,
          pending7d,
          offHoursReview,
          prAudit,
          whitelisted: whitelistedUsers,
          savedProfiles: account.savedProfiles || [],
        };
        const rows = filterAndSortUsers(map[activeTab] || [], account.tags || {}, account.creatorDeals || {}, account.profileHistory || {});
        account.tags = account.tags || {};
        account.mutedProfiles = account.mutedProfiles || {};
        if (chosenTag === '__mute__') {
          const nowTs = Date.now();
          rows.forEach((u) => { account.mutedProfiles[u.username] = nowTs; });
          await saveState(state);
          setBanner('success', `Muted Home Feed for ${rows.length} account(s).`);
        } else if (chosenTag === '__mute_kept__') {
          const nowTs = Date.now();
          const keptTargets = rows.filter((u) => account.tags[u.username] === 'Keep' || (account.followReasons?.[u.username] || []).some((r) => /work|irl/i.test(r)));
          keptTargets.forEach((u) => { account.mutedProfiles[u.username] = nowTs; });
          await saveState(state);
          setBanner(keptTargets.length > 0 ? 'success' : 'info', keptTargets.length > 0 ? `Muted Home Feed for ${keptTargets.length} Keep / Work / IRL account(s) without unfollowing.` : 'No Keep / Work / IRL accounts in current view.');
        } else if (chosenTag === '__clear_tag__') {
          rows.forEach((u) => { delete account.tags[u.username]; });
          await saveState(state);
          setBanner('info', `Cleared tags on ${rows.length} account(s).`);
        } else {
          rows.forEach((u) => {
            account.tags[u.username] = chosenTag;
          });
          await saveState(state);
          setBanner('success', `Tagged ${rows.length} account(s) as ${chosenTag}.`);
        }
        render();
      });
    }

    const resetDoneBtn = document.getElementById('reset-done-btn');
    if (resetDoneBtn) {
      resetDoneBtn.addEventListener('click', async () => {
        account.doneUnfollowed = [];
        await saveState(state);
        setBanner('info', 'Reset manually checked-off accounts.');
        render();
      });
    }

    document.querySelectorAll('.mark-done-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        account.doneUnfollowed = Array.isArray(account.doneUnfollowed) ? account.doneUnfollowed : [];
        if (!account.doneUnfollowed.includes(username)) {
          account.doneUnfollowed.push(username);
          recordHourlyDone();
          await saveState(state);
        }
        render();
      });
    });

    document.querySelectorAll('.row-note-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const username = btn.dataset.username;
        if (!username) return;
        account.notes = account.notes || {};
        openFormModal({
          title: `Private Note for @${username}`,
          subtitle: 'Stored locally on your device only.',
          fields: [
            {
              key: 'note',
              label: 'Note',
              type: 'textarea',
              rows: 3,
              value: account.notes[username] || '',
              placeholder: 'e.g., Met at creator meetup, follow up next month…',
            },
          ],
          submitLabel: 'Save Note',
          onSubmit: async ({ note }) => {
            if (note.trim()) {
              account.notes[username] = note.trim();
            } else {
              delete account.notes[username];
            }
            await saveState(state);
            render();
          },
        });
      });
    });

    document.querySelectorAll('.row-tag-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const username = sel.dataset.username;
        if (!username) return;
        account.tags = account.tags || {};
        if (sel.value) {
          account.tags[username] = sel.value;
        } else {
          delete account.tags[username];
        }
        await saveState(state);
        render();
      });
    });

    document.querySelectorAll('.whitelist-toggle').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        if (!username) return;
        if (account.whitelist.includes(username)) {
          account.whitelist = account.whitelist.filter((u) => u !== username);
        } else {
          account.whitelist.push(username);
        }
        await saveState(state);
        render();
      });
    });

    document.querySelectorAll('.remove-saved-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        account.savedProfiles = (account.savedProfiles || []).filter((p) => p.username !== username);
        await saveState(state);
        render();
      });
    });

    const openBatchBtn = document.getElementById('open-batch-btn');
    if (openBatchBtn) {
      openBatchBtn.addEventListener('click', () => {
        const { current, previous } = getLatestSnapshots();
        if (!current) return;
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const whitelistedUsers = (current.following || []).filter((u) => account.whitelist.includes(u.username));
        const { cleanupQueue, expired7d, pending7d, offHoursReview, prAudit } = buildFollowQueues(account, current);
        const pendingNotBack = analysis.notFollowingBack.filter((u) => !new Set(account.doneUnfollowed || []).has(u.username));
        const map = {
          ...analysis,
          notFollowingBack: pendingNotBack,
          cleanupQueue,
          expired7d,
          pending7d,
          offHoursReview,
          prAudit,
          whitelisted: whitelistedUsers,
          savedProfiles: account.savedProfiles || [],
        };
        const rows = filterAndSortUsers(map[activeTab] || [], account.tags || {}, account.creatorDeals || {}, account.profileHistory || {}).slice(0, 5);
        rows.forEach((u) => {
          if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
            chrome.tabs.create({ url: u.href, active: false });
          } else {
            window.open(u.href, '_blank', 'noopener,noreferrer');
          }
        });
      });
    }

    const fixPrBtn = document.getElementById('fix-pr-btn');
    if (fixPrBtn) {
      fixPrBtn.addEventListener('click', () => {
        const { current } = getLatestSnapshots();
        if (!current) return;
        const { prAudit } = buildFollowQueues(account, current);
        prAudit.slice(0, 5).forEach((u) => {
          if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
            chrome.tabs.create({ url: u.href, active: false });
          } else {
            window.open(u.href, '_blank', 'noopener,noreferrer');
          }
        });
      });
    }

    const tagAllPrBtn = document.getElementById('tag-all-pr-unfollow-btn');
    if (tagAllPrBtn) {
      tagAllPrBtn.addEventListener('click', async () => {
        const { current } = getLatestSnapshots();
        if (!current) return;
        const { prAudit } = buildFollowQueues(account, current);
        if (prAudit.length === 0) return;
        account.tags = account.tags || {};
        prAudit.forEach((u) => {
          account.tags[u.username] = 'Unfollow';
        });
        await saveState(state);
        activeTab = 'cleanupQueue';
        setBanner('success', `Queued ${prAudit.length} PR-risk account(s) for Unfollow.`);
        render();
      });
    }

    const csvBtn = document.getElementById('export-csv-btn');
    if (csvBtn) {
      csvBtn.addEventListener('click', () => {
        if (!isPro()) {
          setBanner('info', 'CSV Export is a Pro feature. Activate a Pro license below to export.');
          window.location.hash = '#/pro';
          return;
        }
        const { current, previous } = getLatestSnapshots();
        if (!current) return;
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const whitelistedUsers = (current.following || []).filter((u) => account.whitelist.includes(u.username));
        const { cleanupQueue, expired7d, pending7d, offHoursReview, prAudit } = buildFollowQueues(account, current);
        const pendingNotBack = analysis.notFollowingBack.filter((u) => !new Set(account.doneUnfollowed || []).has(u.username));
        const map = {
          ...analysis,
          notFollowingBack: pendingNotBack,
          cleanupQueue,
          expired7d,
          pending7d,
          offHoursReview,
          prAudit,
          whitelisted: whitelistedUsers,
          savedProfiles: account.savedProfiles || [],
        };
        const rows = filterAndSortUsers(map[activeTab] || [], account.tags || {}, account.creatorDeals || {}, account.profileHistory || {}).map((u) => ({
          ...u,
          tag: (account.tags || {})[u.username] || '',
          followReason: (account.followReasons || {})[u.username] || '',
          lastDmAt: (account.lastDmAt || {})[u.username] || null,
          note: (account.notes || {})[u.username] || '',
        }));
        const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ig-${activeTab}-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      });
    }

    const pdfBtn = document.getElementById('export-pdf-btn');
    if (pdfBtn) {
      pdfBtn.addEventListener('click', () => {
        if (!isPro()) {
          setBanner('info', 'PDF Audit Reports are a Pro feature. Activate a Pro license below to export.');
          window.location.hash = '#/pro';
          return;
        }
        window.print();
      });
    }
  }

  if (route === 'import') {
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('file-input');
    const pickBtn = document.getElementById('pick-files-btn');
    const remindExportBtn = document.getElementById('remind-export-btn');
    const exportBackupBtn = document.getElementById('export-backup-btn');
    const restoreBackupBtn = document.getElementById('restore-backup-btn');
    const restoreBackupInput = document.getElementById('restore-backup-input');
    const storageStatus = document.getElementById('local-storage-status');
    if (storageStatus && typeof chrome !== 'undefined' && chrome.storage?.local?.getBytesInUse) {
      chrome.storage.local.getBytesInUse(null).then((bytes) => {
        storageStatus.textContent = `Local extension data: ${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      }).catch(() => { storageStatus.textContent = 'Local storage usage is unavailable in this browser.'; });
    }

    if (remindExportBtn) {
      remindExportBtn.addEventListener('click', () => {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'SCHEDULE_EXPORT_REMINDER', minutes: 15 });
        }
        setBanner('success', 'Reminder set: Jarvis will notify you in 15 minutes to download your Meta export.');
        render();
      });
    }

    if (exportBackupBtn) {
      exportBackupBtn.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(sanitizeBackupState(state), null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ig-insights-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      });
    }
    if (restoreBackupBtn && restoreBackupInput) {
      restoreBackupBtn.addEventListener('click', () => restoreBackupInput.click());
      restoreBackupInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          if (!parsed || !Array.isArray(parsed.accounts) || parsed.accounts.length === 0) {
            setBanner('error', 'Invalid backup JSON file.');
            render();
            return;
          }
          const normalized = normalizeState(parsed);
          if (!normalized.pro?.active) {
            normalized.accounts = normalized.accounts.slice(0, FREE_LIMITS.maxAccounts).map((acc) => ({
              ...acc,
              snapshots: [...(acc.snapshots || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, FREE_LIMITS.maxSnapshotsPerAccount),
            }));
            if (!normalized.accounts.some((a) => a.id === normalized.activeAccountId)) {
              normalized.activeAccountId = normalized.accounts[0]?.id || 'default';
            }
          }
          state = await saveState(normalized);
          dashboardAnalysisCache = null;
          setBanner('success', 'Restored workspace backup successfully.');
          render();
        } catch {
          setBanner('error', 'Failed to parse backup file.');
          render();
        }
      });
    }

    const exportVaultBtn = document.getElementById('export-vault-btn');
    const importVaultBtn = document.getElementById('import-vault-btn');
    const importVaultInput = document.getElementById('import-vault-input');
    if (exportVaultBtn) {
      exportVaultBtn.addEventListener('click', async () => {
        const pass = window.prompt('Set a passphrase (4+ chars) to encrypt your .igvault sync file:');
        if (!pass) return;
        try {
          const payload = await encryptVault(sanitizeBackupState(state), pass);
          const blob = new Blob([payload], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `ig-insights-sync-${new Date().toISOString().slice(0, 10)}.igvault`;
          a.click();
          URL.revokeObjectURL(url);
          setBanner('success', 'Exported encrypted .igvault for Chrome/Firefox/Edge sync.');
          render();
        } catch (err) {
          setBanner('error', err?.message || 'Vault encryption failed.');
          render();
        }
      });
    }
    if (importVaultBtn && importVaultInput) {
      importVaultBtn.addEventListener('click', () => importVaultInput.click());
      importVaultInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const pass = window.prompt('Enter your .igvault passphrase to decrypt:');
        if (!pass) return;
        try {
          const parsed = await decryptVault(await file.text(), pass);
          if (!parsed || !Array.isArray(parsed.accounts) || parsed.accounts.length === 0) {
            throw new Error('Invalid vault contents.');
          }
          state = await saveState(normalizeState(parsed));
          dashboardAnalysisCache = null;
          setBanner('success', 'Imported encrypted .igvault workspace successfully.');
          render();
        } catch {
          setBanner('error', 'Incorrect passphrase or corrupted .igvault file.');
          render();
        }
      });
    }

    if (pickBtn && fileInput) {
      pickBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        fileInput.click();
      });
    }
    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        handleFiles(e.dataTransfer.files);
      });
      fileInput.addEventListener('change', (e) => handleFiles(e.target.files));
    }
  }

  if (route === 'history') {
    document.querySelectorAll('.delete-snap-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        account.snapshots = account.snapshots.filter((s) => s.id !== id);
        await saveState(state);
        setBanner('info', 'Snapshot deleted.');
        render();
      });
    });

    const compactLiveBtn = document.getElementById('compact-live-snaps-btn');
    if (compactLiveBtn) {
      compactLiveBtn.addEventListener('click', async () => {
        const liveSnaps = (account.snapshots || []).filter((s) => s.source === 'live-modal-diff').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        if (liveSnaps.length <= 1) return;
        const keepLiveId = liveSnaps[0].id;
        const before = account.snapshots.length;
        account.snapshots = account.snapshots.filter((s) => s.source !== 'live-modal-diff' || s.id === keepLiveId);
        const removed = before - account.snapshots.length;
        dashboardAnalysisCache = null;
        await saveState(state);
        setBanner('success', `Compacted ${removed} intermediate live diff snapshot(s).`);
        render();
      });
    }

    const clearBtn = document.getElementById('clear-all-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        openConfirmModal({
          title: 'Clear All Local Data?',
          message: 'This permanently deletes all saved snapshots, whitelists, notes, and caches from local storage on this browser.',
          confirmLabel: 'Clear Everything',
          danger: true,
          onConfirm: async () => {
            await clearAllState();
            state = {
              accounts: [{ id: 'default', name: 'Main Account', persona: 'all', snapshots: [], whitelist: [] }],
              activeAccountId: 'default',
              theme: state.theme,
              pro: state.pro,
            };
            dashboardAnalysisCache = null;
            await saveState(state);
            setBanner('info', 'All local snapshots and whitelist data cleared.');
            render();
          },
        });
      });
    }
    const olderSel = document.getElementById('compare-older-select');
    const newerSel = document.getElementById('compare-newer-select');
    if (olderSel) {
      olderSel.addEventListener('change', () => {
        compareOlderId = olderSel.value;
        render();
      });
    }
    if (newerSel) {
      newerSel.addEventListener('change', () => {
        compareNewerId = newerSel.value;
        render();
      });
    }
  }

  if (route === 'toolkit') {
    document.querySelectorAll('.desktop-pref-toggle').forEach((input) => {
      input.addEventListener('change', async () => {
        const key = input.dataset.pref;
        state.desktopPrefs = { ...(state.desktopPrefs || {}), [key]: input.checked };
        await saveState(state);
        render();
      });
    });

    const reminderToggle = document.getElementById('weekly-reminder-toggle');
    if (reminderToggle) {
      reminderToggle.addEventListener('change', async () => {
        state.weeklyReminder = reminderToggle.checked;
        await saveState(state);
        if (typeof chrome !== 'undefined' && chrome.alarms) {
          if (state.weeklyReminder) {
            chrome.alarms.create('ig_insights_weekly_reminder', { periodInMinutes: 10080 });
          } else {
            chrome.alarms.clear('ig_insights_weekly_reminder');
            if (chrome.action?.setBadgeText) chrome.action.setBadgeText({ text: '' });
          }
        }
        render();
      });
    }

    const gridInput = document.getElementById('grid-preview-input');
    const gridAddBtn = document.getElementById('grid-preview-add-btn');
    const gridClearBtn = document.getElementById('grid-preview-clear-btn');
    if (gridAddBtn && gridInput) {
      gridAddBtn.addEventListener('click', () => gridInput.click());
      gridInput.addEventListener('change', () => {
        const files = Array.from(gridInput.files || []).slice(0, 9);
        files.forEach((f) => {
          if (gridPreviewImages.length < 9) {
            gridPreviewImages.push(URL.createObjectURL(f));
          }
        });
        render();
      });
    }
    if (gridClearBtn) {
      gridClearBtn.addEventListener('click', () => {
        gridPreviewImages.forEach((u) => URL.revokeObjectURL(u));
        gridPreviewImages = [];
        render();
      });
    }
    let dragGridIdx = null;
    document.querySelectorAll('.grid-preview-cell[data-grid-idx]').forEach((cell) => {
      cell.addEventListener('dragstart', (e) => {
        const idx = Number(cell.dataset.gridIdx);
        if (!gridPreviewImages[idx]) {
          e.preventDefault();
          return;
        }
        dragGridIdx = idx;
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      cell.addEventListener('dragover', (e) => {
        if (dragGridIdx === null) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      });
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        const targetIdx = Number(cell.dataset.gridIdx);
        if (dragGridIdx === null || Number.isNaN(targetIdx) || dragGridIdx === targetIdx) {
          dragGridIdx = null;
          return;
        }
        if (targetIdx < gridPreviewImages.length) {
          const moved = gridPreviewImages.splice(dragGridIdx, 1)[0];
          gridPreviewImages.splice(targetIdx, 0, moved);
          dragGridIdx = null;
          render();
        }
        dragGridIdx = null;
      });
    });

    const addSnipBtn = document.getElementById('add-snippet-btn');
    if (addSnipBtn) {
      addSnipBtn.addEventListener('click', () => {
        if (!isPro() && (state.dmSnippets || []).length >= 3) {
          setBanner('info', 'Free plan supports up to 3 DM snippets. Upgrade to Pro for unlimited snippets.');
          window.location.hash = '#/pro';
          return;
        }
        openFormModal({
          title: 'Add DM Quick-Reply Snippet',
          fields: [
            { key: 'title', label: 'Snippet Title', placeholder: 'e.g., Media Kit Reply', required: true },
            { key: 'body', label: 'Message Text', type: 'textarea', rows: 4, placeholder: 'Write your quick reply…', required: true },
          ],
          submitLabel: 'Save Snippet',
          onSubmit: async ({ title, body }) => {
            if (!title.trim() || !body.trim()) return;
            state.dmSnippets = [...(state.dmSnippets || []), { id: `snip_${Date.now()}`, title: title.trim(), body: body.trim() }];
            await saveState(state);
            setBanner('success', 'DM snippet saved.');
            render();
          },
        });
      });
    }

    document.querySelectorAll('.copy-snippet-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.body || '');
          setBanner('success', 'Copied DM snippet to clipboard.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    });

    document.querySelectorAll('.delete-snippet-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        state.dmSnippets = (state.dmSnippets || []).filter((s) => s.id !== id);
        await saveState(state);
        render();
      });
    });


    const safeZoneToggle = document.getElementById('grid-safe-zone-toggle');
    if (safeZoneToggle) {
      safeZoneToggle.addEventListener('change', () => {
        showGridSafeZones = safeZoneToggle.checked;
        render();
      });
    }

    const gridAspectSelect = document.getElementById('grid-aspect-select');
    if (gridAspectSelect) {
      gridAspectSelect.addEventListener('change', () => {
        gridAspectRatio = gridAspectSelect.value === '4:5' ? '4:5' : '1:1';
        render();
      });
    }


  }

  if (route === 'pa') {
    attachPaListeners({
      account,
      state,
      profileCache: activeProfileCache,
      saveState,
      setBanner,
      render,
      generatePaStrategy,
      generateCrossPlatformPack,
      onApplyTab: (tab) => { activeTab = tab; displayLimit = 100; },
      onStrategyGenerated: (text, source) => { paAiStrategy = text; paAiSource = source; },
      onCrossPackGenerated: (text, source) => { paCrossPack = text; paCrossPackSource = source; },
    });
  }


  if (route === 'deals') {
    attachDealsListeners({ account, state, saveState, setBanner, render, openFormModal, openShortlistCompareModal });
  }

  if (route === 'pro') {
    attachProListeners({ state, saveState, validateLicenseKey, setBanner, render });
  }
}

function render() {
  renderSidebarChrome();
  const route = getCurrentRoute();
  document.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.route === route);
  });

  const main = document.getElementById('app-main');
  if (route === 'pa') {
    main.innerHTML = renderPa({
      account: getActiveAccount(),
      state,
      profileCache: activeProfileCache,
      aiStrategy: paAiStrategy,
      aiSource: paAiSource,
      crossPack: paCrossPack,
      crossPackSource: paCrossPackSource,
      renderBanner,
    });

  } else if (route === 'focus') {
    main.innerHTML = renderFocus();
  } else if (route === 'toolkit') {
    main.innerHTML = renderToolkit();
  } else if (route === 'deals') {
    main.innerHTML = renderDeals({ account: getActiveAccount(), dealStatuses: DEAL_STATUSES, renderBanner });
  } else if (route === 'import') {
    main.innerHTML = renderImport();
  } else if (route === 'history') {
    main.innerHTML = renderHistory();
  } else if (route === 'pro') {
    main.innerHTML = renderPro({ state, isPro, freeLimits: FREE_LIMITS, billingConfig: BILLING_CONFIG, renderBanner });
  } else if (route === 'policy') {
    main.innerHTML = renderPolicy();
  } else {
    main.innerHTML = renderDashboard();
  }

  attachListeners(route);
  clearBanner();
}

async function init() {
  state = await loadState();
  await syncProfileCacheForActiveAccount();
  applyTheme();

  // Periodic 7-day license re-verification when a live billing provider is configured
  const sevenDaysMs = 7 * 86400 * 1000;
  if (
    state.pro?.active &&
    BILLING_CONFIG.provider !== 'offline' &&
    Date.now() - (state.pro.lastVerifiedAt || 0) > sevenDaysMs
  ) {
    validateLicenseKey(state.pro.licenseKey).then(async (res) => {
      if (res.valid) {
        state.pro.lastVerifiedAt = Date.now();
        await saveState(state);
      } else if (!res.networkError) {
        state.pro = { active: false, licenseKey: '', activatedAt: null, lastVerifiedAt: null };
        await saveState(state);
        setBanner('info', 'Your Pro license expired or was refunded.');
        render();
      }
    });
  }

  if (!window.location.hash) {
    window.location.hash = '#/dashboard';
  }

  document.getElementById('theme-toggle').addEventListener('click', async () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    applyTheme();
    await saveState(state);
  });

  document.getElementById('account-select').addEventListener('change', async (e) => {
    state.activeAccountId = e.target.value;
    await saveState(state);
    await syncProfileCacheForActiveAccount();
    render();
  });

  const personaSelect = document.getElementById('persona-select');
  if (personaSelect) {
    personaSelect.addEventListener('change', async (e) => {
      const acc = getActiveAccount();
      if (!acc) return;
      acc.persona = PERSONA_MODES.includes(e.target.value) ? e.target.value : 'all';
      activeTab = PERSONA_CONFIG[acc.persona]?.defaultTab || 'notFollowingBack';
      displayLimit = 100;
      await saveState(state);
      setBanner('info', `Switched workspace persona to "${PERSONA_CONFIG[acc.persona]?.label || acc.persona}".`);
      render();
    });
  }

  document.getElementById('add-account-btn').addEventListener('click', () => {
    if (!isPro() && state.accounts.length >= FREE_LIMITS.maxAccounts) {
      setBanner('info', 'Multi-account workspaces require Pro. Activate a license key below to add more profiles.');
      window.location.hash = '#/pro';
      return;
    }
    openFormModal({
      title: 'Add Social Profile',
      subtitle: 'Create a separate local workspace for any social platform.',
      fields: [
        { key: 'name', label: 'Profile Label', placeholder: 'e.g., @brand_account', required: true },
        { key: 'platform', label: 'Platform (instagram, x, linkedin, youtube, tiktok, threads)', value: 'instagram', placeholder: 'instagram' },
      ],
      submitLabel: 'Create Profile',
      onSubmit: async ({ name, platform }) => {
        if (!name.trim()) return;
        const cleanPlat = String(platform || 'instagram').trim().toLowerCase();
        const id = `acc_${Date.now()}`;
        state.accounts.push({
          id,
          name: name.trim(),
          platform: SOCIAL_PLATFORMS.includes(cleanPlat) ? cleanPlat : 'instagram',
          persona: 'all',
          snapshots: [],
          whitelist: [],
        });
        state.activeAccountId = id;
        await saveState(state);
        await syncProfileCacheForActiveAccount();
        render();
      },
    });
  });

  window.addEventListener('hashchange', render);
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    let liveReloadTimer = null;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || (!changes.ig_insights_state_v2 && !changes.ig_insights_cache_v1)) return;
      if (liveReloadTimer) clearTimeout(liveReloadTimer);
      liveReloadTimer = setTimeout(async () => {
        liveReloadTimer = null;
        const activeEl = document.activeElement;
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) return;
        const y = window.scrollY;
        state = await loadState();
        await syncProfileCacheForActiveAccount();
        applyTheme();
        dashboardAnalysisCache = null;
        render();
        window.scrollTo(0, y);
      }, 180);
    });
  }
  render();
}

init();
