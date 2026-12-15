import { extractZipTextFiles } from './zip.js';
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
import { renderPa, attachPaListeners, renderFood, attachFoodListeners } from './views/pa.js';
let foodPreviewIntel = null;
import { computePersonalPaBrief, computePeakAudienceWindow, computeDeadWeightBreakdown, computeDeadWeightScore } from './pa.js';
import { computeDynamicRateCard } from './jarvis.js';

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
    tabs: ['cleanupQueue', 'prAudit', 'notFollowingBack', 'notFollowingBackPublic', 'notFollowingBackPrivate', 'notFollowingBackUnscanned', 'pending7d', 'offHoursReview', 'unfollowedSinceLast', 'serialChurners', 'whitelisted', 'stalePendingRequests'],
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
    return '<span style="color:var(--success);">✓ Caption hygiene clean (no duplicate hashtags, within limits)</span>';
  }
  return `<span style="color:var(--warning);">⚠ ${escapeHtml(warnings.join(' · '))}</span>`;
}

let state = {
  accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [] }],
  activeAccountId: 'default',
  theme: 'dark',
  pro: { active: false, licenseKey: '', activatedAt: null },
};
const ACCOUNT_TAGS = [
  'PR Risk', 'Muted', 'Inner Circle', 'Vibe', 'Prospect', 'Outreach Sent', 'Negotiating',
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
    const pr = h.isPrRisk ? '⚠ PR Risk' : '✓ Clean';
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
      <h3 style="margin:0;">⚖️ Creator Shortlist Comparison (${rows.length})</h3>
      <div style="display:flex; gap:8px;">
        ${rows.length > 0 ? '<button id="sl-copy-md" type="button" class="btn btn-sm btn-primary">📋 Copy Markdown Table</button>' : ''}
        <button id="sl-close" type="button" class="btn btn-sm">✕</button>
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
      box.querySelector('#sl-copy-md').textContent = '✓ Copied';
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
    { label: 'Not Back · Public', hint: 'Tab', run: () => { activeTab = 'notFollowingBackPublic'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Not Back · Private', hint: 'Tab', run: () => { activeTab = 'notFollowingBackPrivate'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Not Back · Unscanned', hint: 'Tab', run: () => { activeTab = 'notFollowingBackUnscanned'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'PR Audit', hint: 'Tab', run: () => { activeTab = 'prAudit'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Cleanup Queue', hint: 'Tab', run: () => { activeTab = 'cleanupQueue'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Mutuals', hint: 'Tab', run: () => { activeTab = 'mutuals'; window.location.hash = '#/dashboard'; render(); } },
    { label: 'Filter: Cut Only', hint: 'Toggle', run: () => { cutOnlyFilter = !cutOnlyFilter; render(); } },
    { label: 'Filter: 0 Mutuals', hint: 'Filter', run: () => { mutualsFilter = 'no_mutuals'; render(); } },
    { label: 'Filter: Silent One-Way', hint: 'Filter', run: () => { relationFilter = 'oneway'; render(); } },
    { label: 'Filter: Hide Verified', hint: 'Toggle', run: () => { hideVerifiedFilter = !hideVerifiedFilter; render(); } },
    { label: 'Sort: Dead-Weight (High→Low)', hint: 'Sort', run: () => { sortOrder = 'deadweight_desc'; render(); } },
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

  return { cleanupQueue, pending7d, offHoursReview, prAudit, prSet, followerSet };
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
    return { key: 'inner', label: '💎 Inner Circle', tone: 'good' };
  }
  if (isF || hasDm || hasReason) {
    return { key: 'warm', label: '🟢 Warm', tone: 'good' };
  }
  if (isEng) {
    return { key: 'quiet', label: '🟡 Quiet Fan', tone: '' };
  }
  return { key: 'oneway', label: '🔴 Silent One-Way', tone: 'warn' };
}

function computeDashboardVerdict(username, ctx) {
  if (ctx.account?.whitelist?.includes(username)) {
    return { key: 'keep', label: '🛡 Keep', tone: 'good' };
  }
  if (ctx.prSet.has(username) || ctx.profileHistory?.[username]?.isPrRisk) {
    return { key: 'cut', label: '✂ Cut (PR Risk)', tone: 'warn' };
  }
  const fAt = ctx.account?.followedAt?.[username];
  if (fAt && !ctx.followerSet.has(username)) {
    const days = Math.max(1, Math.ceil((Date.now() - fAt) / 86400000));
    if (days <= 7) return { key: 'pending', label: `⏳ Day ${days}/7`, tone: '' };
  }
  if (!ctx.followerSet.has(username)) {
    const hasDm = Boolean(ctx.account?.lastDmAt?.[username] || ctx.account?.lastInteractionAt?.[username]);
    const hasReason = Boolean(ctx.account?.followReasons?.[username]);
    if (!hasDm && !hasReason) {
      return { key: 'cut', label: '✂ Cut (Forgotten)', tone: 'warn' };
    }
    return { key: 'review', label: '⚖ Review', tone: '' };
  }
  return { key: 'keep', label: '✓ Mutual', tone: 'good' };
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
  return ['dashboard', 'pa', 'food', 'toolkit', 'deals', 'import', 'history', 'pro', 'policy'].includes(clean) ? clean : 'dashboard';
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

function filterAndSortUsers(list, tagsMap = {}, dealsMap = {}, profileHistory = {}, deadWeightMap = {}, relationMap = {}, verdictMap = {}) {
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
          const pTag = (acc.platform || 'instagram').toUpperCase();
          return `<option value="${escapeHtml(acc.id)}" ${acc.id === state.activeAccountId ? 'selected' : ''}>[${escapeHtml(pTag)}] ${escapeHtml(acc.name)}</option>`;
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
      <div class="card empty-state" style="margin-bottom:20px;">
        <h2>No Snapshot for ${escapeHtml(account.name)}</h2>
        <p style="max-width: 520px; margin: 10px auto 22px;">
          To stay 100% compliant with Instagram's Terms of Use, this extension never scrapes your account or automates unfollows.
          Upload your official JSON export from Meta Accounts Center, or start bookmarking profiles directly on Instagram.
        </p>
        <div style="display:flex; gap:12px; justify-content:center; flex-wrap:wrap;">
          <a href="#/import" class="btn btn-primary">Import Export</a>
          <a href="https://accountscenter.instagram.com/info_and_permissions/dyi/" target="_blank" rel="noopener noreferrer" class="btn">Request Meta Export ↗</a>
          <button id="load-demo-btn" class="btn" type="button">Load Demo Snapshot</button>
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
  const { cleanupQueue, pending7d, offHoursReview, prAudit, prSet, followerSet } = buildFollowQueues(account, current);

  const mergedProfileHistory = getMergedProfileHistory(account);
  const notFollowingBackPublic = pendingNotFollowingBack.filter((u) => mergedProfileHistory[u.username]?.isPrivate === false);
  const notFollowingBackPrivate = pendingNotFollowingBack.filter((u) => mergedProfileHistory[u.username]?.isPrivate === true);
  const notFollowingBackUnscanned = pendingNotFollowingBack.filter((u) => typeof mergedProfileHistory[u.username]?.isPrivate !== 'boolean');

  const allTabConfig = [
    { key: 'notFollowingBack', label: 'Not Following Back', list: pendingNotFollowingBack },
    { key: 'notFollowingBackPublic', label: 'Not Back · Public', list: notFollowingBackPublic },
    { key: 'notFollowingBackPrivate', label: 'Not Back · Private', list: notFollowingBackPrivate },
    { key: 'notFollowingBackUnscanned', label: 'Not Back · Unscanned', list: notFollowingBackUnscanned },
    { key: 'cleanupQueue', label: 'Cleanup Queue', list: cleanupQueue },
    { key: 'prAudit', label: 'PR Audit', list: prAudit },
    { key: 'pending7d', label: 'Pending (7d)', list: pending7d },
    { key: 'offHoursReview', label: 'Off-Hours Review', list: offHoursReview },
    { key: 'unfollowedSinceLast', label: 'Unfollowed You', list: analysis.unfollowedSinceLast },
    { key: 'newFollowersSinceLast', label: 'New Followers', list: analysis.newFollowersSinceLast },
    { key: 'serialChurners', label: 'Serial Churners', list: serialChurners },
    { key: 'loyalFans', label: 'Loyal Fans', list: loyalFans },
    { key: 'fans', label: "You Don't Follow Back", list: analysis.fans },
    { key: 'mutuals', label: 'Mutuals', list: analysis.mutuals },
    { key: 'whitelisted', label: 'Whitelisted', list: whitelistedUsers },
    { key: 'pendingRequests', label: 'Pending Requests', list: analysis.pendingRequests },
    { key: 'stalePendingRequests', label: 'Stale Requests (30d+)', list: analysis.stalePendingRequests },
    { key: 'topEngaged', label: 'Top Engaged', list: analysis.topEngaged },
    { key: 'warmCollabs', label: 'Warm Collabs', list: analysis.warmCollabs },
    { key: 'savedProfiles', label: 'Saved Watchlist', list: account.savedProfiles || [] },
  ];

  const personaKey = PERSONA_MODES.includes(account.persona) ? account.persona : 'all';
  const personaCfg = PERSONA_CONFIG[personaKey] || PERSONA_CONFIG.all;
  const tabConfig = personaCfg.tabs
    ? allTabConfig.filter((t) => personaCfg.tabs.includes(t.key))
    : allTabConfig;

  const tagsMap = account.tags || {};
  const activeTabObj = tabConfig.find((t) => t.key === activeTab) || tabConfig[0];
  const engagedSet = new Set((analysis.topEngaged || []).map((u) => u.username));
  const verifiedKeepCount = (account.whitelist || []).filter((u) => mergedProfileHistory[u]?.isVerified).length;
  const dwCtx = { followerSet, engagedSet, prSet, account, profileHistory: mergedProfileHistory, verifiedKeepCount };
  const deadWeightMap = {};
  const relationMap = {};
  const verdictMap = {};
  for (const u of activeTabObj.list) {
    const rowCtx = { ...dwCtx, churnCount: churnMap?.get(u.username) || 0 };
    deadWeightMap[u.username] = computeDeadWeightScore(u.username, rowCtx);
    relationMap[u.username] = computeRelationshipTier(u.username, dwCtx);
    verdictMap[u.username] = computeDashboardVerdict(u.username, dwCtx);
  }
  const visibleUsers = filterAndSortUsers(activeTabObj.list, tagsMap, account.creatorDeals || {}, mergedProfileHistory, deadWeightMap, relationMap, verdictMap);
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
          return ` · 🔥 ${streak}d streak · Today: ${todayCount}/20`;
        })()}</p>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button id="cmd-palette-btn" class="btn" type="button" title="Quick Command Bar (Cmd+K or /)">⌘K Quick Jump</button>
        <button id="check-live-ig-btn" class="btn" type="button" title="Open Instagram Notifications to auto-sync recent followers live">⚡ Check Live on IG ↗</button>
        <a href="#/import" class="btn btn-primary">+ New Snapshot</a>
      </div>
    </div>

    ${renderBanner()}
    ${(() => {
      const brief = computePersonalPaBrief(account, state, activeProfileCache);
      const topPr = brief.prSuggestions[0];
      const topGrowth = brief.growthSuggestions[0];
      return `
        <div class="alert alert-info" style="margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <div>
            <strong>🎩 Personal PA (${escapeHtml(brief.greeting)}):</strong>
            PR <strong>${brief.prScore}/100</strong> · Popularity <strong>${brief.popularityScore}/100</strong>
            ${topPr ? ` · 🛡 ${escapeHtml(topPr.title)}` : ''}
            ${topGrowth ? ` · 🚀 ${escapeHtml(topGrowth.title)}` : ''}
          </div>
          <a href="#/pa" class="btn btn-sm btn-primary">Open PA Briefing →</a>
        </div>
      `;
    })()}
    ${liveEventsSinceFull.length > 0 ? (() => {
      const fBacks = liveEventsSinceFull.filter((e) => e.type === 'follow_back').length;
      const unfs = liveEventsSinceFull.filter((e) => e.type === 'unfollow').length;
      const spotted = liveEventsSinceFull.filter((e) => e.type === 'spot_unfollower').length;
      const latestEv = liveEventsSinceFull[0];
      const parts = [];
      if (fBacks > 0) parts.push(`+${fBacks} followed back`);
      if (unfs > 0) parts.push(`-${unfs} unfollowed`);
      if (spotted > 0) parts.push(`${spotted} unfollowers spotted`);
      if (parts.length === 0) parts.push(`${liveEventsSinceFull.length} live change(s)`);
      const typeLabel = { follow_back: '🎉 Followed Back', unfollow: '✂ Unfollowed', spot_unfollower: '⚠ Unfollower Spotted', new_following: '+ Following' };
      const feedHtml = showLiveEventsFeed ? `
        <div style="margin-top:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.1); display:flex; flex-direction:column; gap:4px; max-height:180px; overflow:auto;">
          ${liveEventsSinceFull.slice(0, 25).map((ev) => `
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;">
              <span>${escapeHtml(typeLabel[ev.type] || ev.type)} · <strong>@${escapeHtml(ev.username)}</strong></span>
              <span style="display:flex; gap:8px; align-items:center;">
                <span class="user-meta">${escapeHtml(formatDateTime(ev.at))}</span>
                <a href="https://www.instagram.com/${encodeURIComponent(ev.username)}/" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Open ↗</a>
              </span>
            </div>
          `).join('')}
        </div>
      ` : '';
      return `<div class="alert alert-info">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span><strong>● Live Since Full Export:</strong> ${escapeHtml(parts.join(' · '))} · latest: <code>@${escapeHtml(latestEv.username)}</code></span>
          <span style="display:flex; gap:6px;">
            <button id="toggle-live-events-btn" type="button" class="btn btn-sm">${showLiveEventsFeed ? 'Hide ▴' : `Details (${liveEventsSinceFull.length}) ▾`}</button>
            <button id="clear-live-events-btn" type="button" class="btn btn-sm">Clear</button>
          </span>
        </div>
        ${feedHtml}
      </div>`;
    })() : ''}
    ${fullAgeDays >= 14 ? `<div class="alert alert-info"><strong>Baseline Export is ${fullAgeDays}d old:</strong> Run <strong>⚡ Check Live on IG ↗</strong> + <strong>🔍 Spot Unfollowers</strong> or import a fresh Meta ZIP for a full baseline.</div>` : ''}
    ${(() => {
      const nowMs = Date.now();
      const dueFollowUps = Object.entries(account.followUps || {}).filter(([, ts]) => ts && ts <= nowMs).map(([u]) => `@${u}`);
      const recentBacks = (account.recentFollowBacks || []).filter((r) => nowMs - r.at <= 14 * 86400000).map((r) => `@${r.username}`);
      const parts = [];
      if (recentBacks.length > 0) parts.push(`<strong>Followed Back:</strong> ${escapeHtml(recentBacks.slice(0, 5).join(', '))}`);
      if (dueFollowUps.length > 0) parts.push(`<strong>Due Follow-Ups (${dueFollowUps.length}):</strong> ${escapeHtml(dueFollowUps.slice(0, 5).join(', '))}`);
      if (cleanupQueue.length > 0) parts.push(`<strong>Cleanup Queue:</strong> ${cleanupQueue.length} ready to review`);
      if (parts.length === 0) return '';
      return `<div class="alert alert-info">${parts.join(' · ')}</div>`;
    })()}
    ${looksLikeOneYearExport ? `
      <div class="alert alert-info">
        <strong>Partial Export Detected:</strong> Your followers list only spans the last ~1 year. If older followers appear as "Not back", re-export from Meta Accounts Center with <strong>Date range → All time</strong>.
      </div>
    ` : ''}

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
        <div class="stat-label">PR Reputation</div>
        <div class="stat-value">${computePersonalPaBrief(account, state, activeProfileCache).prScore}/100</div>
        <div class="stat-delta">${prAudit.length} PR flagged · ${doneSet.size} cleaned up</div>
      </div>
    </div>

    ${renderGrowthChart(account.snapshots)}

    ${(() => {
      const peak = computePeakAudienceWindow(account, current);
      const bestTimeHtml = peak && peak.top3?.length > 0
        ? `<div class="card" style="padding:12px 14px; margin-bottom:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:13px;">🕒 Best Time to Post (Recency-Weighted)</strong>
              <span class="policy-pill">${escapeHtml(peak.confidence)} confidence (${peak.rawCount} signals)</span>
            </div>
            <div class="user-meta" style="margin-top:4px;">Peak audience windows: ${peak.top3.map(([w, c]) => `<strong>${escapeHtml(w)}</strong> (${c})`).join(' · ')}</div>
          </div>`
        : '';
      const rosterHtml = state.accounts.length > 1
        ? `<div class="card" style="padding:12px 14px; margin-bottom:14px;">
            <strong style="font-size:13px;">🏢 All Workspaces Roster (${state.accounts.length})</strong>
            <div style="margin-top:8px; display:flex; flex-direction:column; gap:4px; font-size:12px;">
              ${state.accounts.map((acc) => {
                const s = [...(acc.snapshots || [])].sort((a, b) => b.createdAt - a.createdAt)[0];
                const fCnt = s?.followers?.length || 0;
                const fgCnt = s?.following?.length || 0;
                const prCnt = Object.keys(acc.prFlags || {}).length;
                const pipe = (acc.deals || []).reduce((sum, d) => sum + (Number(d.rate) || 0), 0);
                return `<div style="display:flex; justify-content:space-between;"><span><strong>${escapeHtml(acc.name)}</strong>${acc.id === account.id ? ' (Active)' : ''}</span><span class="user-meta">${fCnt.toLocaleString()} followers · ${fgCnt.toLocaleString()} following · ${prCnt} PR · \$${pipe.toLocaleString()}</span></div>`;
              }).join('')}
            </div>
          </div>`
        : '';
      return `${bestTimeHtml}${rosterHtml}`;
    })()}

    ${(() => {
      const todayKey = new Date().toISOString().slice(0, 10);
      const dt = account.dashboardTodos || {};
      const doneList = dt.date === todayKey && Array.isArray(dt.done) ? dt.done : [];
      const prTotal = Object.keys(account.prFlags || {}).filter((u) => !doneSet.has(u)).length;
      const notBackTotal = pendingNotFollowingBack.length;
      const inboundTotal = (analysis.fansNotFollowedBack || []).length;
      const snapAgeDays = current?.createdAt ? Math.floor((Date.now() - current.createdAt) / 86400000) : 99;
      const erVal = Number(account.ownMonitor?.engagementRate) || 0;
      const todos = [];
      if (prTotal > 0) todos.push(['pr_clean', `🛡 Clean ${prTotal} PR-Risk account(s) from Following`, 'High PR Impact']);
      if (notBackTotal > 20) todos.push(['ratio_trim', `✂ Trim ${Math.min(15, notBackTotal)} Not-Back accounts (${notBackTotal} pending)`, 'Ratio Boost']);
      if (erVal > 0 && erVal < 3.0) todos.push(['er_boost', `🔥 Boost ER (${erVal.toFixed(1)}% → 3.0%+): Reply to every comment in 60m`, 'Reach Boost']);
      if (inboundTotal > 0) todos.push(['inbound_check', `💚 Review ${inboundTotal} Inbound Fans who already follow you`, 'Easy Mutuals']);
      if (snapAgeDays >= 7) todos.push(['snap_refresh', `📥 Import fresh Meta JSON export (${snapAgeDays}d old)`, 'Data Accuracy']);
      todos.push(['ship_post', `🎬 Ship 1 Reel (2s hook) or Carousel in your Peak Window`, 'Daily Growth']);
      const doneCountTodo = todos.filter(([k]) => doneList.includes(k)).length;
      return `
        <div class="card" style="margin-bottom:16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <strong style="font-size:14px;">📋 Profile Performance To-Do List</strong>
            <span class="badge badge-info">${doneCountTodo}/${todos.length} Done Today</span>
          </div>
          <div class="user-list">
            ${todos.map(([k, label, tag]) => `
              <label class="user-row" style="cursor:pointer;">
                <span class="username" style="font-weight:500;">${escapeHtml(label)} <span class="badge" style="margin-left:6px; font-size:10px;">${escapeHtml(tag)}</span></span>
                <input type="checkbox" class="dash-todo-check" data-todo="${k}" ${doneList.includes(k) ? 'checked' : ''}>
              </label>
            `).join('')}
          </div>
        </div>`;
    })()}

    ${(() => {
      const topTrue = [...analysis.mutuals]
        .map((u) => {
          let s = 1;
          if (engagedSet.has(u.username)) s += 3;
          if (account.lastDmAt?.[u.username]) s += 3;
          if (account.lastInteractionAt?.[u.username]) s += 2;
          if (account.whitelist?.includes(u.username)) s += 2;
          return { u, s };
        })
        .sort((a, b) => b.s - a.s)
        .slice(0, 5);
      const topDead = [...pendingNotFollowingBack]
        .filter((u) => !account.whitelist?.includes(u.username))
        .map((u) => ({ u, dw: computeDeadWeightScore(u.username, dwCtx) }))
        .sort((a, b) => b.dw - a.dw)
        .slice(0, 5);
      if (topTrue.length === 0 && topDead.length === 0) return '';
      return `
        <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin-bottom:16px;">
          <div class="card" style="padding:12px 14px;">
            <strong style="font-size:13px;">💎 Top True Supporters</strong>
            <div style="margin-top:8px; display:flex; flex-direction:column; gap:5px; font-size:12px;">
              ${topTrue.map(({ u, s }) => `<div style="display:flex; justify-content:space-between;"><span>@${escapeHtml(u.username)} <span class="user-meta">(score ${s})</span></span><a href="${escapeHtml(sanitizeUrl(u.href))}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);">Open ↗</a></div>`).join('') || '<span class="user-meta">No mutuals yet</span>'}
            </div>
          </div>
          <div class="card" style="padding:12px 14px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong style="font-size:13px;">💀 Top Dead-Weight Cuts</strong>
              ${topDead.length > 0 ? `<button id="queue-top-deadweight-btn" class="btn btn-sm btn-danger" type="button" data-users="${escapeHtml(topDead.map((x) => x.u.username).join(','))}">✂ Queue All ${topDead.length}</button>` : ''}
            </div>
            <div style="margin-top:8px; display:flex; flex-direction:column; gap:5px; font-size:12px;">
              ${topDead.map(({ u, dw }) => `<div style="display:flex; justify-content:space-between;"><span>@${escapeHtml(u.username)} <span style="color:var(--warning);">(💀 ${dw})</span></span><a href="${escapeHtml(sanitizeUrl(u.href))}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);">Open ↗</a></div>`).join('') || '<span class="user-meta">Zero dead-weight accounts</span>'}
            </div>
          </div>
        </div>
      `;
    })()}

    ${(() => {
      const hist = mergedProfileHistory;
      let backSum = 0;
      let backCnt = 0;
      let cutSum = 0;
      let cutCnt = 0;
      for (const [uname, h] of Object.entries(hist)) {
        if (!h?.following || h?.followers === null || h?.followers === undefined) continue;
        const r = h.followers / Math.max(1, h.following);
        if (followerSet.has(uname)) { backSum += r; backCnt += 1; }
        else { cutSum += r; cutCnt += 1; }
      }
      const dnaPart = (backCnt + cutCnt >= 3)
        ? ` · <strong>Follower DNA:</strong> Back avg ${backCnt ? (backSum / backCnt).toFixed(1) : '—'}x vs Not-Back ${cutCnt ? (cutSum / cutCnt).toFixed(1) : '—'}x`
        : '';
      const cleanupImpact = cleanupQueue.length > 0
        ? (() => {
            const curF = current.following.length;
            const afterF = Math.max(0, curF - cleanupQueue.length);
            const curR = (current.followers.length / Math.max(1, curF)).toFixed(2);
            const afterR = (current.followers.length / Math.max(1, afterF)).toFixed(2);
            return ` · <strong>After Cleanup:</strong> Following ${curF}→${afterF} (${curR}x→${afterR}x)`;
          })()
        : '';
      return `<div class="alert alert-info" style="margin-bottom:16px;">
        <strong>Not Back Split:</strong> 🌐 ${notFollowingBackPublic.length} Public · 🔒 ${notFollowingBackPrivate.length} Private · ❓ ${notFollowingBackUnscanned.length} Unscanned · <strong>PR Risk:</strong> ⚠ ${prAudit.length}${dnaPart}${cleanupImpact}
      </div>`;
    })()}

    <div class="card">
      <div class="tabs" role="tablist">
        ${tabConfig.map((t) => `
          <button
            type="button"
            class="tab-btn${t.key === activeTabObj.key ? ' active' : ''}${t.list.length === 0 ? ' is-empty' : ''}"
            data-tab="${escapeHtml(t.key)}"
          >
            ${escapeHtml(t.label)} (${t.list.length.toLocaleString()})
          </button>
        `).join('')}
      </div>

      <div class="toolbar" style="flex-direction:column; align-items:stretch; gap:8px;">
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
            <option value="deadweight_desc" ${sortOrder === 'deadweight_desc' ? 'selected' : ''}>💀 Dead-Weight (High→Low)</option>
          </select>
          ${cleanupQueue.length > 0
            ? `<button id="start-guided-cleanup-btn" class="btn btn-sm btn-primary" type="button" title="Launch Guided Priority Cleanup (top 25 highest-ROI unfollows)">🎯 Guided (${Math.min(25, cleanupQueue.length)})</button>`
            : (pendingNotFollowingBack.length > 0 ? `<button id="auto-pick-cuts-btn" class="btn btn-sm btn-primary" type="button" title="Auto-select top 25 highest Dead-Weight cuts & start Guided Cleanup">🪄 Auto-Pick 25 Cuts</button>` : '')}
          <button id="cut-only-btn" class="btn btn-sm${cutOnlyFilter ? ' btn-primary' : ''}" type="button" title="Show only Recommended Cut accounts">✂ Cut Only</button>
          <button id="triage-toggle-btn" class="btn btn-sm${triageEnabled ? ' btn-primary' : ''}" type="button" title="Keyboard Speed Triage: J/K move, U unfollow+mute, W whitelist, D done, Z undo, O open">⚡ Triage${triageEnabled ? ' (On)' : ''}</button>
          ${(() => {
            const activeCnt = [tagFilter !== 'all', visibilityFilter !== 'all', mutualsFilter !== 'all', relationFilter !== 'all', ageFilter !== 'all', hideVerifiedFilter].filter(Boolean).length;
            return `<button id="toggle-more-tools-btn" class="btn btn-sm${showMoreTools || activeCnt > 0 ? ' btn-primary' : ''}" type="button">⚙ Filters &amp; Tools${activeCnt > 0 ? ` (${activeCnt})` : ''} ${showMoreTools ? '▴' : '▾'}</button>`;
          })()}
          ${(searchQuery || tagFilter !== 'all' || visibilityFilter !== 'all' || mutualsFilter !== 'all' || relationFilter !== 'all' || ageFilter !== 'all' || hideVerifiedFilter || cutOnlyFilter) ? `<button id="reset-filters-btn" class="btn btn-sm" type="button" title="Clear all active filters">✕ Reset</button>` : ''}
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
              <option value="public" ${visibilityFilter === 'public' ? 'selected' : ''}>🌐 Public Only</option>
              <option value="private" ${visibilityFilter === 'private' ? 'selected' : ''}>🔒 Private Only</option>
              <option value="unknown" ${visibilityFilter === 'unknown' ? 'selected' : ''}>❓ Unscanned</option>
            </select>
            <select id="mutuals-filter-select" class="select" aria-label="Filter by mutual circle">
              <option value="all" ${mutualsFilter === 'all' ? 'selected' : ''}>All Mutuals</option>
              <option value="has_mutuals" ${mutualsFilter === 'has_mutuals' ? 'selected' : ''}>👥 Has Mutuals</option>
              <option value="no_mutuals" ${mutualsFilter === 'no_mutuals' ? 'selected' : ''}>🧊 0 Mutuals</option>
            </select>
            <select id="relation-filter-select" class="select" aria-label="Filter by relationship tier">
              <option value="all" ${relationFilter === 'all' ? 'selected' : ''}>All Tiers</option>
              <option value="inner" ${relationFilter === 'inner' ? 'selected' : ''}>💎 Inner Circle</option>
              <option value="warm" ${relationFilter === 'warm' ? 'selected' : ''}>🟢 Warm</option>
              <option value="quiet" ${relationFilter === 'quiet' ? 'selected' : ''}>🟡 Quiet Fan</option>
              <option value="oneway" ${relationFilter === 'oneway' ? 'selected' : ''}>🔴 Silent One-Way</option>
            </select>
            <select id="age-filter-select" class="select" aria-label="Filter by age">
              <option value="all" ${ageFilter === 'all' ? 'selected' : ''}>Any Age</option>
              <option value="30d" ${ageFilter === '30d' ? 'selected' : ''}>&gt; 30 days ago</option>
              <option value="6m" ${ageFilter === '6m' ? 'selected' : ''}>&gt; 6 months ago</option>
              <option value="1y" ${ageFilter === '1y' ? 'selected' : ''}>&gt; 1 year ago</option>
            </select>
            <button id="hide-verified-btn" class="btn btn-sm${hideVerifiedFilter ? ' btn-primary' : ''}" type="button">✓ Hide Verified</button>
            <select id="bulk-tag-select" class="select" aria-label="Bulk tag filtered">
              <option value="">Bulk Action (${visibleUsers.length})…</option>
              <option value="__mute__">🔇 Mute Feed on all (${visibleUsers.length})</option>
              <option value="__clear_tag__">↩ Clear Tags on all (${visibleUsers.length})</option>
              ${ACCOUNT_TAGS.map((t) => `<option value="${escapeHtml(t)}">Tag all (${visibleUsers.length}) as ${escapeHtml(t)}</option>`).join('')}
            </select>
            <button id="pace-settings-btn" class="btn btn-sm" type="button">🛡 Speed &amp; Safety (${escapeHtml((state.paceSettings?.preset || 'careful').toUpperCase())})</button>
            ${notFollowingBackUnscanned.length > 0 ? `<button id="inspect-unscanned-btn" class="btn btn-sm" type="button">🔎 Inspect 5 ↗</button>` : ''}
            <button id="open-batch-btn" class="btn btn-sm" type="button">Open Next 5 ↗</button>
            ${prAudit.length > 0 ? `<button id="fix-pr-btn" class="btn btn-sm btn-danger" type="button">Fix Top 5 PR ↗</button><button id="tag-all-pr-unfollow-btn" class="btn btn-sm btn-danger" type="button">✂ Tag PR → Unfollow (${prAudit.length})</button>` : ''}
            <button id="copy-handles-btn" class="btn btn-sm" type="button">📋 Copy Handles</button>
            <button id="export-health-card-btn" class="btn btn-sm" type="button">🪞 Health Card</button>
            ${doneSet.size > 0 ? `<button id="reset-done-btn" class="btn btn-sm" type="button">Reset Done (${doneSet.size})</button>` : ''}
            <button id="export-csv-btn" class="btn btn-sm" type="button">${isPro() ? 'Export CSV' : 'CSV (Pro)'}</button>
            <button id="export-pdf-btn" class="btn btn-sm" type="button">${isPro() ? 'PDF Report' : 'PDF (Pro)'}</button>
          </div>
        ` : ''}
        ${(() => {
          const nowMs = Date.now();
          const paceLog = (Array.isArray(account.unfollowPaceLog) ? account.unfollowPaceLog : []).filter((t) => nowMs - t <= 86400000);
          const hrEntries = paceLog.filter((t) => nowMs - t <= 3600000);
          const hrCount = Math.max(getHourlyDoneCount(), hrEntries.length);
          const dayCount = paceLog.length;
          if (hrCount === 0 && dayCount === 0) return '';
          const nextStr = hrCount >= 25 && hrEntries.length > 0
            ? ` · next ${new Date(Math.min(...hrEntries) + 3600000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : '';
          const warn = hrCount >= 22 || dayCount >= 135 ? 'style="border-color:var(--warning); color:var(--warning);"' : '';
          return `<div><span class="policy-pill" ${warn} title="Safe manual pace limits: max 25/hour & 150/day">Safe Pace: ${hrCount}/25 hr · ${dayCount}/150 day${escapeHtml(nextStr)}</span></div>`;
        })()}
      </div>

      ${triageEnabled ? `
        <div class="triage-bar">
          <span><strong>⚡ Speed Triage:</strong> <code>J/K</code> Move · <code>U</code> Unfollow+Mute · <code>W</code> Whitelist · <code>D</code> Done · <code>Z</code> Undo · <code>O</code> Open</span>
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
            const reasonStr = followReason ? ` · ❓ ${followReason}` : '';
            const dmStr = lastDmTs ? ` · 💬 ${Math.max(0, Math.floor((Date.now() - lastDmTs) / 86400000)) === 0 ? 'Today' : `${Math.floor((Date.now() - lastDmTs) / 86400000)}d ago`}` : '';
            const pendStr = (followedAtTs && !followerSet.has(u.username))
              ? (() => {
                  const d = Math.max(1, Math.ceil((Date.now() - followedAtTs) / 86400000));
                  return d <= 7 ? ` · ⏳ Day ${d}/7` : ` · ⌛ ${d}d no back`;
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
                        ? ' <span class="policy-pill" style="margin-left:6px;">🔒 Private</span>'
                        : vis === false
                          ? ' <span class="policy-pill" style="margin-left:6px;">🌐 Public</span>'
                          : '';
                      const verBadge = histU?.isVerified
                        ? ' <span class="policy-pill" style="margin-left:6px; border-color:var(--accent); color:var(--accent);">✓ Verified</span>'
                        : '';
                      const verd = verdictMap[u.username];
                      const dw = deadWeightMap[u.username] ?? 0;
                      let primaryPill = '';
                      if (prSet.has(u.username)) {
                        primaryPill = ' <span class="policy-pill" style="margin-left:6px; border-color:var(--danger); color:var(--danger);">⚠ PR Risk</span>';
                      } else if (verd) {
                        const verdStyle = verd.tone === 'warn'
                          ? 'border-color:var(--danger); color:var(--danger);'
                          : verd.tone === 'good'
                            ? 'border-color:var(--success); color:var(--success);'
                            : '';
                        const dwSuffix = dw >= 55 && verd.key === 'cut' ? ` · 💀 ${dw}` : '';
                        primaryPill = ` <span class="policy-pill" style="margin-left:6px; ${verdStyle}">${escapeHtml(verd.label)}${dwSuffix}</span>`;
                      }
                      const tl = churnTimelineMap?.get(u.username);
                      const cCnt = churnMap?.get(u.username) || 0;
                      const tlBadge = (tl?.unfollowedAt && (activeTabObj.key === 'unfollowedSinceLast' || activeTabObj.key === 'serialChurners'))
                        ? ` <span class="policy-pill" style="margin-left:6px;">📅 ${escapeHtml(formatDate(tl.firstSeenAt))} → ${escapeHtml(formatDate(tl.unfollowedAt))}${cCnt >= 2 ? ` · 🔁 ${cCnt}x` : ''}</span>`
                        : '';
                      return `${verBadge}${visBadge}${primaryPill}${tlBadge}`;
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
                    ${noteText ? '✎ Note' : '✎'}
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
                    ${currentTag === 'Unfollow' ? '✓✂' : '✂'}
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
                  ${(['notFollowingBack', 'notFollowingBackPublic', 'notFollowingBackPrivate', 'notFollowingBackUnscanned', 'cleanupQueue', 'offHoursReview', 'prAudit'].includes(activeTabObj.key)) ? `
                    <button
                      type="button"
                      class="btn btn-sm mark-done-btn"
                      data-username="${escapeHtml(u.username)}"
                      title="Mark as manually unfollowed"
                    >
                      Done ✓
                    </button>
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
        <button id="remind-export-btn" class="btn" type="button" title="Set a 15-minute desktop reminder to download your Meta export">⏰ Remind in 15m</button>
        <button id="load-demo-btn" class="btn" type="button">Load Demo Snapshot</button>
        <button id="export-backup-btn" class="btn" type="button" title="Download full local workspace backup (.json)">💾 Export Backup</button>
        <input id="restore-backup-input" type="file" accept=".json" hidden>
        <button id="restore-backup-btn" class="btn" type="button" title="Restore full workspace backup (.json)">♻ Restore Backup</button>
        <button id="export-vault-btn" class="btn" type="button" title="Export password-encrypted cross-browser sync file (.igvault)">🔐 Export .igvault</button>
        <input id="import-vault-input" type="file" accept=".igvault,.json" hidden>
        <button id="import-vault-btn" class="btn" type="button" title="Import encrypted .igvault from Chrome, Firefox, or Edge">🔓 Import .igvault</button>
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
          <p class="user-meta">Set <strong>Date range → All time</strong> (Meta defaults to Last year, which misses older followers!) and Format to <strong>JSON</strong> (or HTML).</p>
        </div>
        <div class="step-card">
          <div class="step-num">4</div>
          <strong>Import &amp; Compare</strong>
          <p class="user-meta">Upload the ZIP here. Import again weekly or monthly to track exact unfollowers over time.</p>
        </div>
      </div>
    </div>
  `;
}

function renderToolkit() {
  const prefs = state.desktopPrefs || {};
  const snippets = state.dmSnippets || [];
  const draft = state.captionDraft || '';
  const bioDraft = state.bioDraft || '';
  const hashtagCount = (draft.match(/#[\w\u00C0-\u024F]+/g) || []).length;

  const prefItems = [
    { key: 'saveMedia', label: 'Save Media', desc: 'Show a Save button on visible photos & direct videos on instagram.com.' },
    { key: 'videoPlayer', label: 'Enhanced Video Player', desc: 'Add seek bar, playback speed (1x–2x), J/L ±5s shortcuts & 📷 PNG frame capture.' },
    { key: 'photoViewer', label: 'Full-Window Photo Viewer', desc: 'Show a Zoom button on photos (or press Z) for full-window lightbox zoom.' },
    { key: 'creatorDrawer', label: 'On-Page Creator Drawer (Alt+I)', desc: 'Show a floating Toolkit button on instagram.com for quick DM snippets & captions.' },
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
        <h1 class="page-title">Desktop &amp; Creator Toolkit</h1>
        <p class="page-subtitle">Safe visual polish for instagram.com plus local DM snippets &amp; caption drafts.</p>
      </div>
      <a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open Instagram Desktop ↗</a>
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
      ${(() => {
        const activeAcc = getActiveAccount();
        const bioPreview = (state.bioDraft || '').trim() || 'Your Instagram bio preview will appear here...';
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px; margin-bottom:12px; border:1px solid var(--border); border-radius:10px; background:rgba(255,255,255,0.02); flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1;">
              <div class="avatar" style="width:44px; height:44px; font-size:16px;">${escapeHtml(String(activeAcc?.name || 'I').charAt(0).toUpperCase())}</div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:14px;">@${escapeHtml(activeAcc?.name || 'creator')}</div>
                <div class="user-meta" style="white-space:pre-wrap; margin-top:2px;">${escapeHtml(bioPreview)}</div>
              </div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <span class="policy-pill">📌 Pin 1</span>
              <span class="policy-pill">📌 Pin 2</span>
              <span class="policy-pill">📌 Pin 3</span>
            </div>
          </div>
        `;
      })()}
      <div class="grid-preview-3col">
        ${Array.from({ length: Math.max(6, Math.min(9, gridPreviewImages.length || 6)) }).map((_, i) => `
          <div class="grid-preview-cell" draggable="true" data-grid-idx="${i}" style="aspect-ratio:${gridAspectRatio === '4:5' ? '4 / 5' : '1 / 1'}; cursor:${gridPreviewImages[i] ? 'grab' : 'default'};" title="${gridPreviewImages[i] ? 'Drag to reorder grid slot' : `Slot ${i + 1}`}">
            ${gridPreviewImages[i] ? `<img src="${escapeHtml(gridPreviewImages[i])}" alt="Grid item ${i + 1}">` : `Slot ${i + 1}`}
            ${showGridSafeZones && gridPreviewImages[i] ? '<div class="grid-safe-zone" title="4:5 / 9:16 Safe Zone"></div>' : ''}
          </div>
        `).join('')}
      </div>
    </div>

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));">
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

      <div class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
          <h3 style="margin:0;">Caption &amp; Hashtag Draft</h3>
          <button id="copy-caption-btn" class="btn btn-sm" type="button">Copy Caption</button>
        </div>
        <textarea id="caption-draft-input" class="input" rows="8" style="width:100%; resize:vertical; font-family:inherit;" placeholder="Write your next Instagram post or Reel caption...">${escapeHtml(draft)}</textarea>
        <div class="user-meta" style="margin-top:8px; display:flex; justify-content:space-between;">
          <span id="caption-char-count">${draft.length} / 2,200 chars</span>
          <span id="caption-hash-count">${hashtagCount} / 30 hashtags</span>
        </div>
        <div id="caption-hygiene-output" style="margin-top:6px; font-size:12px;">${analyzeCaptionHygiene(draft)}</div>
      </div>

      <div class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
          <h3 style="margin:0;">Profile Bio Draft</h3>
          <button id="copy-bio-btn" class="btn btn-sm" type="button">Copy Bio</button>
        </div>
        <textarea id="bio-draft-input" class="input" rows="5" style="width:100%; resize:vertical; font-family:inherit;" placeholder="Draft your Instagram bio (150 chars max)...">${escapeHtml(bioDraft)}</textarea>
        <div class="user-meta" style="margin-top:8px; display:flex; justify-content:space-between;">
          <span id="bio-char-count">${bioDraft.length} / 150 chars</span>
          <span>${bioDraft.length > 150 ? 'Over Instagram limit' : 'Within limit'}</span>
        </div>
      </div>

      <div class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
          <h3 style="margin:0;">Hashtag Sets</h3>
          <button id="add-hashtag-set-btn" class="btn btn-sm" type="button">+ Add Set</button>
        </div>
        <p class="user-meta" style="margin-top:0;">Append saved hashtag groups to your Caption Draft without duplicates.</p>
        <div class="user-list">
          ${(state.hashtagSets || []).map((hs) => `
            <div class="user-row" style="align-items:flex-start;">
              <div style="min-width:0;">
                <div class="username">${escapeHtml(hs.name)}</div>
                <div class="user-meta">${escapeHtml(hs.tags)}</div>
              </div>
              <div class="user-actions">
                <button type="button" class="btn btn-sm append-hashtag-btn" data-tags="${escapeHtml(hs.tags)}">Append</button>
                <button type="button" class="btn btn-sm btn-danger delete-hashtag-btn" data-id="${escapeHtml(hs.id)}">×</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px;">
          <h3 style="margin:0;">Brand Pitch / Media Kit</h3>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button id="copy-pitch-btn" class="btn btn-sm" type="button">Copy Pitch</button>
            <button id="save-pitch-snippet-btn" class="btn btn-sm" type="button">Save as DM Snippet</button>
            <button id="download-media-kit-btn" class="btn btn-sm btn-primary" type="button">Download Media Kit</button>
          </div>
        </div>
        <textarea id="brand-pitch-output" class="input" rows="6" style="width:100%; resize:vertical; font-family:inherit;">${escapeHtml(
          (() => {
            const { current } = getLatestSnapshots();
            const acc = getActiveAccount();
            const followers = current ? current.followers.length.toLocaleString() : '1,000+';
            const bioLine = bioDraft.trim() ? `\nAbout me: ${bioDraft.trim()}` : '';
            return `Hi! I'm ${acc.name} (${followers} followers on Instagram).${bioLine}\n\nI'd love to collaborate on an upcoming Reel or Story campaign. Happy to share my media kit and rates—let me know if you're open to a partnership!`;
          })()
        )}</textarea>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Viral 3-Second Hook Bank</h3>
        <p class="user-meta" style="margin-top:0;">Click Use Hook to prepend to your Caption Draft.</p>
        <div class="user-list">
          ${VIRAL_HOOKS.map((h) => `
            <div class="user-row" style="align-items:flex-start;">
              <div style="min-width:0;">
                <div class="username">${escapeHtml(h.tag)}</div>
                <div class="user-meta">${escapeHtml(h.text)}</div>
              </div>
              <button type="button" class="btn btn-sm use-hook-btn" data-hook="${escapeHtml(h.text)}">Use Hook</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Sponsorship Rate Estimator</h3>
        <p class="user-meta" style="margin-top:0;">Estimate fair Reel &amp; Story rates before replying to brands.</p>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <label class="user-meta">Followers
            <input id="rate-followers-input" type="number" class="input" style="width:100%; margin-top:4px;" value="${(() => {
              const { current } = getLatestSnapshots();
              return current ? current.followers.length : 5000;
            })()}">
          </label>
          <label class="user-meta">Avg Reel Views
            <input id="rate-views-input" type="number" class="input" style="width:100%; margin-top:4px;" value="3000">
          </label>
          <label style="display:flex; align-items:center; gap:8px; font-size:12px;">
            <input id="rate-usage-checkbox" type="checkbox"> Include 30-day Paid Usage Rights (+40%)
          </label>
          <div id="rate-estimate-output" class="alert alert-info" style="margin-bottom:0;"></div>
        </div>
      </div>

      <div class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
          <h3 style="margin:0;">Weekly Posting Checklist</h3>
          <button id="add-weekly-slot-btn" class="btn btn-sm" type="button">+ Add Slot</button>
        </div>
        <p class="user-meta" style="margin-top:0;">Stay consistent in 15 minutes a day without burnout.</p>
        <div class="user-list">
          ${(state.weeklyPlan || []).map((wp) => `
            <div class="user-row">
              <label style="display:flex; align-items:center; gap:10px; cursor:pointer; min-width:0;">
                <input type="checkbox" class="weekly-slot-toggle" data-id="${escapeHtml(wp.id)}" ${wp.done ? 'checked' : ''}>
                <div style="${wp.done ? 'text-decoration:line-through; opacity:0.6;' : ''}">
                  <div class="username">${escapeHtml(wp.day)}</div>
                  <div class="user-meta">${escapeHtml(wp.topic)}</div>
                </div>
              </label>
              <button type="button" class="btn btn-sm btn-danger delete-weekly-slot-btn" data-id="${escapeHtml(wp.id)}">×</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">On-Device AI Hook &amp; Caption Co-Pilot</h3>
        <p class="user-meta" style="margin-top:0;">Uses Chrome Built-In AI, an optional Gemini API key, or offline creator templates.</p>
        <div style="display:flex; flex-direction:column; gap:8px;">
          <input id="ai-topic-input" type="text" class="input" placeholder="1-line idea (e.g., morning gym routine for students)">
          <input id="ai-apikey-input" type="password" class="input" placeholder="Optional Gemini API key (saved locally)" value="${escapeHtml(state.aiApiKey || '')}">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button id="ai-generate-btn" class="btn btn-sm btn-primary" type="button">Generate Hooks &amp; Caption</button>
            ${aiLastOutput ? `<button id="ai-send-draft-btn" class="btn btn-sm" type="button">Send to Caption Draft</button>` : ''}
          </div>
          ${aiLastOutput ? `
            <div class="user-meta">Source: <strong>${escapeHtml(aiLastSource)}</strong></div>
            <textarea class="input" rows="7" readonly style="width:100%; font-family:inherit;">${escapeHtml(aiLastOutput)}</textarea>
          ` : ''}
        </div>
      </div>

      <div class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
          <h3 style="margin:0;">30-Day Consistency Heatmap</h3>
          <button id="log-win-btn" class="btn btn-sm btn-primary" type="button">+ Log Today’s Win</button>
        </div>
        <p class="user-meta" style="margin-top:0;">Auto-tracks posts, deals, and cleanups over the last 30 days.</p>
        <div class="heatmap-grid">
          ${Array.from({ length: 30 }).map((_, idx) => {
            const d = new Date(Date.now() - (29 - idx) * 86400 * 1000);
            const key = d.toISOString().slice(0, 10);
            const count = Number((state.activityLog || {})[key]) || 0;
            const lvl = count >= 4 ? 'l3' : count >= 2 ? 'l2' : count >= 1 ? 'l1' : '';
            return `<div class="heatmap-cell ${lvl}" title="${escapeHtml(key)}: ${count} action(s)"></div>`;
          }).join('')}
        </div>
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
        ${all.filter((s) => s.source === 'live-modal-diff').length > 1 ? `<button id="compact-live-snaps-btn" class="btn" type="button" title="Keep all full Meta exports + latest live diff and prune intermediate live diffs">🗜 Compact Live Diffs</button>` : ''}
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
                <div class="username">Snapshot #${all.length - idx} — ${escapeHtml(formatDateTime(snap.createdAt))} <span class="policy-pill" style="margin-left:6px;">${snap.source === 'live-modal-diff' ? '⚡ Live Diff' : '📦 Full Meta Export'}</span></div>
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

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;
  const totalBytes = files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  if (totalBytes > 500 * 1024 * 1024) {
    setBanner('error', 'These files total more than 500 MB. Choose the Followers and following export only, or split the import into smaller files.');
    render();
    return;
  }

  try {
    const jsonTexts = [];
    let label = files.map((f) => f.name).join(', ');

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip')) {
        const buffer = await file.arrayBuffer();
        const extracted = await extractZipTextFiles(
          buffer,
          (name) => {
            const n = name.toLowerCase();
            return n.endsWith('.json') || n.endsWith('.js') || n.endsWith('.html');
          }
        );
        jsonTexts.push(...extracted);
        label = file.name;
      } else if (lower.endsWith('.json') || lower.endsWith('.js') || lower.endsWith('.html')) {
        const text = await file.text();
        jsonTexts.push({ name: file.name, text });
      }
    }

    const parsed = parseInstagramExportFiles(jsonTexts);
    if (parsed.matchedFiles.length === 0 || (parsed.followers.length === 0 && parsed.following.length === 0)) {
      const sample = jsonTexts.slice(0, 5).map((f) => f.name.split('/').pop()).join(', ');
      setBanner(
        'error',
        `No follower/following export files matched (${jsonTexts.length} text files scanned${sample ? `: ${sample}` : ''}). Make sure "Followers and following" was selected when exporting.`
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
      setBanner(
        'success',
        `Imported ${parsed.followers.length} followers and ${parsed.following.length} following (${(parsed.platform || 'instagram').toUpperCase()}) into ${account.name}.`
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
        const { cleanupQueue } = buildFollowQueues(account, current);
        if (cleanupQueue.length === 0) return;
        const queue = cleanupQueue.slice(0, 25).map((u) => u.username);
        account.guidedCleanupQueue = queue;
        await saveState(state);
        const targetUrl = `https://www.instagram.com/${encodeURIComponent(queue[0])}/?ig_guided=1`;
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
        const engagedSet = new Set((analysis.topEngaged || []).map((u) => u.username));
        const { prSet, followerSet } = buildFollowQueues(account, current);
        const dwCtx = { followerSet, engagedSet, prSet, account };
        const candidates = analysis.notFollowingBack
          .filter((u) => {
            if (doneSet.has(u.username) || wlSet.has(u.username)) return false;
            const fAt = account.followedAt?.[u.username];
            if (fAt && (Date.now() - fAt) < 7 * 86400000) return false;
            if (account.lastDmAt?.[u.username] || account.lastInteractionAt?.[u.username] || account.followReasons?.[u.username]) return false;
            return true;
          })
          .map((u) => ({ username: u.username, dw: computeDeadWeightScore(u.username, dwCtx) }))
          .sort((a, b) => b.dw - a.dw)
          .slice(0, 25)
          .map((x) => x.username);
        if (candidates.length === 0) {
          setBanner('info', 'No eligible cold dead-weight accounts to auto-pick.');
          render();
          return;
        }
        account.tags = account.tags || {};
        candidates.forEach((u) => { account.tags[u] = 'Unfollow'; });
        account.guidedCleanupQueue = candidates;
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

    document.querySelectorAll('.dash-todo-check').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const key = chk.dataset.todo;
        if (!key) return;
        const todayKey = new Date().toISOString().slice(0, 10);
        const prev = account.dashboardTodos || {};
        let done = prev.date === todayKey && Array.isArray(prev.done) ? [...prev.done] : [];
        if (chk.checked && !done.includes(key)) done.push(key);
        if (!chk.checked) done = done.filter((k) => k !== key);
        account.dashboardTodos = { date: todayKey, done };
        state = await saveState(state);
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
        const prScore = computePersonalPaBrief(account, state, activeProfileCache).prScore;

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
        ctx.fillText('IG INSIGHTS · PR & AUDIENCE HEALTH CARD', 44, 58);

        ctx.fillStyle = '#fafafa';
        ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(account.name || 'Main Account', 44, 98);

        ctx.fillStyle = '#a1a1aa';
        ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(`Snapshot: ${new Date(current.createdAt || Date.now()).toLocaleDateString()}`, 44, 126);

        const kpis = [
          ['PR REPUTATION', `${prScore}/100`],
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
        const { cleanupQueue, pending7d, offHoursReview, prAudit } = buildFollowQueues(account, current);
        const pendingNotBack = analysis.notFollowingBack.filter((u) => !doneSet.has(u.username));
        const map = {
          ...analysis,
          notFollowingBack: pendingNotBack,
          notFollowingBackPublic: pendingNotBack.filter((u) => account.profileHistory?.[u.username]?.isPrivate === false),
          notFollowingBackPrivate: pendingNotBack.filter((u) => account.profileHistory?.[u.username]?.isPrivate === true),
          notFollowingBackUnscanned: pendingNotBack.filter((u) => typeof account.profileHistory?.[u.username]?.isPrivate !== 'boolean'),
          cleanupQueue,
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
        const { cleanupQueue, pending7d, offHoursReview, prAudit } = buildFollowQueues(account, current);
        const pendingNotBack = analysis.notFollowingBack.filter((u) => !new Set(account.doneUnfollowed || []).has(u.username));
        const map = {
          ...analysis,
          notFollowingBack: pendingNotBack,
          notFollowingBackPublic: pendingNotBack.filter((u) => account.profileHistory?.[u.username]?.isPrivate === false),
          notFollowingBackPrivate: pendingNotBack.filter((u) => account.profileHistory?.[u.username]?.isPrivate === true),
          notFollowingBackUnscanned: pendingNotBack.filter((u) => typeof account.profileHistory?.[u.username]?.isPrivate !== 'boolean'),
          cleanupQueue,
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
        const { cleanupQueue, pending7d, offHoursReview, prAudit } = buildFollowQueues(account, current);
        const pendingNotBack = analysis.notFollowingBack.filter((u) => !new Set(account.doneUnfollowed || []).has(u.username));
        const map = {
          ...analysis,
          notFollowingBack: pendingNotBack,
          notFollowingBackPublic: pendingNotBack.filter((u) => account.profileHistory?.[u.username]?.isPrivate === false),
          notFollowingBackPrivate: pendingNotBack.filter((u) => account.profileHistory?.[u.username]?.isPrivate === true),
          notFollowingBackUnscanned: pendingNotBack.filter((u) => typeof account.profileHistory?.[u.username]?.isPrivate !== 'boolean'),
          cleanupQueue,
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

    const captionInput = document.getElementById('caption-draft-input');
    if (captionInput) {
      captionInput.addEventListener('input', async () => {
        state.captionDraft = captionInput.value;
        const charEl = document.getElementById('caption-char-count');
        const hashEl = document.getElementById('caption-hash-count');
        const hygieneEl = document.getElementById('caption-hygiene-output');
        const tags = (captionInput.value.match(/#[\w\u00C0-\u024F]+/g) || []).length;
        if (charEl) charEl.textContent = `${captionInput.value.length} / 2,200 chars`;
        if (hashEl) hashEl.textContent = `${tags} / 30 hashtags`;
        if (hygieneEl) hygieneEl.innerHTML = analyzeCaptionHygiene(captionInput.value);
        await saveState(state);
      });
    }

    const copyCapBtn = document.getElementById('copy-caption-btn');
    if (copyCapBtn && captionInput) {
      copyCapBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(captionInput.value);
          setBanner('success', 'Caption copied to clipboard.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }

    const bioInput = document.getElementById('bio-draft-input');
    if (bioInput) {
      bioInput.addEventListener('input', async () => {
        state.bioDraft = bioInput.value;
        const bioCharEl = document.getElementById('bio-char-count');
        if (bioCharEl) bioCharEl.textContent = `${bioInput.value.length} / 150 chars`;
        await saveState(state);
      });
    }

    const copyBioBtn = document.getElementById('copy-bio-btn');
    if (copyBioBtn && bioInput) {
      copyBioBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(bioInput.value);
          setBanner('success', 'Bio copied to clipboard.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }

    const pitchOutput = document.getElementById('brand-pitch-output');
    const copyPitchBtn = document.getElementById('copy-pitch-btn');
    const savePitchBtn = document.getElementById('save-pitch-snippet-btn');
    if (copyPitchBtn && pitchOutput) {
      copyPitchBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(pitchOutput.value);
          setBanner('success', 'Brand pitch copied to clipboard.');
        } catch {
          setBanner('error', 'Clipboard permission denied.');
        }
        render();
      });
    }
    if (savePitchBtn && pitchOutput) {
      savePitchBtn.addEventListener('click', async () => {
        if (!isPro() && (state.dmSnippets || []).length >= 3) {
          setBanner('info', 'Free plan supports up to 3 DM snippets. Upgrade to Pro for unlimited snippets.');
          window.location.hash = '#/pro';
          return;
        }
        state.dmSnippets = [
          ...(state.dmSnippets || []),
          { id: `snip_${Date.now()}`, title: 'Brand Pitch', body: pitchOutput.value.trim() },
        ];
        await saveState(state);
        setBanner('success', 'Saved Brand Pitch to DM Quick-Reply Snippets (available in Alt+I drawer).');
        render();
      });
    }

    const addHashBtn = document.getElementById('add-hashtag-set-btn');
    if (addHashBtn) {
      addHashBtn.addEventListener('click', () => {
        openFormModal({
          title: 'Add Hashtag Set',
          fields: [
            { key: 'name', label: 'Set Name', placeholder: 'e.g., Fitness Reels', required: true },
            { key: 'tags', label: 'Hashtags (space-separated)', type: 'textarea', rows: 3, placeholder: '#fitness #gym #reels', required: true },
          ],
          submitLabel: 'Save Set',
          onSubmit: async ({ name, tags }) => {
            if (!name.trim() || !tags.trim()) return;
            state.hashtagSets = [...(state.hashtagSets || []), { id: `ht_${Date.now()}`, name: name.trim(), tags: tags.trim() }];
            await saveState(state);
            setBanner('success', 'Hashtag set saved.');
            render();
          },
        });
      });
    }

    document.querySelectorAll('.append-hashtag-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const incoming = (btn.dataset.tags || '').split(/\s+/).filter(Boolean);
        const existingSet = new Set((state.captionDraft || '').split(/\s+/).map((w) => w.toLowerCase()));
        const uniqueToAdd = incoming.filter((t) => !existingSet.has(t.toLowerCase()));
        if (uniqueToAdd.length > 0) {
          const spacer = (state.captionDraft || '').trim() ? '\n\n' : '';
          state.captionDraft = `${(state.captionDraft || '').trimEnd()}${spacer}${uniqueToAdd.join(' ')}`;
          await saveState(state);
        }
        setBanner('success', `Appended ${uniqueToAdd.length} unique hashtag(s) to Caption Draft.`);
        render();
      });
    });

    document.querySelectorAll('.delete-hashtag-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        state.hashtagSets = (state.hashtagSets || []).filter((hs) => hs.id !== id);
        await saveState(state);
        render();
      });
    });

    document.querySelectorAll('.use-hook-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const hook = btn.dataset.hook || '';
        if (!hook) return;
        const current = (state.captionDraft || '').trim();
        state.captionDraft = current ? `${hook}\n\n${current}` : hook;
        await saveState(state);
        setBanner('success', 'Hook added to top of Caption Draft.');
        render();
      });
    });

    const rateFollowers = document.getElementById('rate-followers-input');
    const rateViews = document.getElementById('rate-views-input');
    const rateUsage = document.getElementById('rate-usage-checkbox');
    const rateOut = document.getElementById('rate-estimate-output');
    const updateRateEstimate = () => {
      if (!rateFollowers || !rateViews || !rateUsage || !rateOut) return;
      const brief = computePersonalPaBrief(account, state, activeProfileCache);
      const card = computeDynamicRateCard(account, brief, {
        followers: Math.max(0, Number(rateFollowers.value) || 0),
        avgViews: Math.max(0, Number(rateViews.value) || 0),
        usageRights: rateUsage.checked,
      });
      rateOut.innerHTML = `Suggested Reel Rate: <strong>\$${card.reelRate.toLocaleString()} – \$${card.reelMaxRate.toLocaleString()}</strong> · Story Set: <strong>~\$${card.storySetRate.toLocaleString()}</strong> <span class="user-meta">(PR-calibrated ${card.tierLabel})</span>`;
    };
    if (rateFollowers && rateViews && rateUsage) {
      updateRateEstimate();
      rateFollowers.addEventListener('input', updateRateEstimate);
      rateViews.addEventListener('input', updateRateEstimate);
      rateUsage.addEventListener('change', updateRateEstimate);
    }

    const addWeeklyBtn = document.getElementById('add-weekly-slot-btn');
    if (addWeeklyBtn) {
      addWeeklyBtn.addEventListener('click', () => {
        openFormModal({
          title: 'Add Weekly Posting Slot',
          fields: [
            { key: 'day', label: 'Day', placeholder: 'e.g., Sat', required: true },
            { key: 'topic', label: 'Post Idea / Format', placeholder: 'e.g., 3-Second Hook Reel', required: true },
          ],
          submitLabel: 'Add Slot',
          onSubmit: async ({ day, topic }) => {
            if (!day.trim() || !topic.trim()) return;
            state.weeklyPlan = [...(state.weeklyPlan || []), { id: `wp_${Date.now()}`, day: day.trim(), topic: topic.trim(), done: false }];
            await saveState(state);
            render();
          },
        });
      });
    }

    document.querySelectorAll('.weekly-slot-toggle').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const item = (state.weeklyPlan || []).find((wp) => wp.id === cb.dataset.id);
        if (!item) return;
        item.done = cb.checked;
        if (cb.checked) logTodayActivity(1);
        await saveState(state);
        render();
      });
    });

    document.querySelectorAll('.delete-weekly-slot-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.weeklyPlan = (state.weeklyPlan || []).filter((wp) => wp.id !== btn.dataset.id);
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

    const mediaKitBtn = document.getElementById('download-media-kit-btn');
    if (mediaKitBtn) {
      mediaKitBtn.addEventListener('click', () => {
        const { current, previous } = getLatestSnapshots();
        const analysis = computeAnalysis(current, previous, account.whitelist, account.tags || {});
        const followers = current ? current.followers.length.toLocaleString() : '1,000+';
        const following = current ? current.following.length.toLocaleString() : '500+';
        const ratio = current ? `${analysis.followBackRatio}%` : '—';
        const rateSummary = document.getElementById('rate-estimate-output')?.textContent || 'Custom rates available on request';
        const bio = escapeHtml(state.bioDraft || 'Creator & Digital Storyteller');
        const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${escapeHtml(account.name)} — Creator Media Kit</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;background:#0b0d14;color:#f1f5f9;margin:0;padding:40px 20px}.wrap{max-width:720px;margin:0 auto;background:#131724;border:1px solid #262f47;border-radius:16px;padding:32px}h1{margin:0 0 6px}p{color:#94a3b8;line-height:1.6}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.card{background:#171c2b;border:1px solid #262f47;border-radius:12px;padding:16px}.val{font-size:24px;font-weight:700;margin-top:4px;color:#3dd6b5}</style>
</head><body><div class="wrap"><h1>${escapeHtml(account.name)}</h1><p>${bio}</p>
<div class="grid"><div class="card"><div>Followers</div><div class="val">${followers}</div></div>
<div class="card"><div>Following</div><div class="val">${following}</div></div>
<div class="card"><div>Mutual Ratio</div><div class="val">${ratio}</div></div></div>
<div class="card"><strong>Estimated Partnership Rates</strong><p style="margin:6px 0 0;color:#f1f5f9;">${escapeHtml(rateSummary)}</p></div>
</div></body></html>`;
        const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `creator-media-kit-${new Date().toISOString().slice(0, 10)}.html`;
        a.click();
        URL.revokeObjectURL(url);
      });
    }

    const aiKeyInput = document.getElementById('ai-apikey-input');
    if (aiKeyInput) {
      aiKeyInput.addEventListener('input', async () => {
        state.aiApiKey = aiKeyInput.value.trim();
        await saveState(state);
      });
    }

    const aiGenBtn = document.getElementById('ai-generate-btn');
    const aiTopicInput = document.getElementById('ai-topic-input');
    if (aiGenBtn && aiTopicInput) {
      aiGenBtn.addEventListener('click', async () => {
        aiGenBtn.disabled = true;
        aiGenBtn.textContent = 'Generating…';
        try {
          const res = await generateCreatorCopy(aiTopicInput.value, state.aiApiKey, {
            bioDraft: state.bioDraft,
            hashtagSets: state.hashtagSets,
            accountName: account?.name,
          });
          aiLastOutput = res.text;
          aiLastSource = res.source;
          logTodayActivity(1);
          await saveState(state);
        } catch (err) {
          setBanner('error', err?.message || 'Enter a topic first.');
        }
        render();
      });
    }

    const aiSendBtn = document.getElementById('ai-send-draft-btn');
    if (aiSendBtn && aiLastOutput) {
      aiSendBtn.addEventListener('click', async () => {
        state.captionDraft = aiLastOutput;
        await saveState(state);
        setBanner('success', 'AI output sent to Caption Draft.');
        render();
      });
    }

    const logWinBtn = document.getElementById('log-win-btn');
    if (logWinBtn) {
      logWinBtn.addEventListener('click', async () => {
        logTodayActivity(1);
        await saveState(state);
        setBanner('success', 'Logged today’s creator win!');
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

  if (route === 'food') {
    attachFoodListeners({
      state,
      saveState,
      setBanner,
      render,
      onPreviewUpdate: (next) => {
        if (next !== undefined) foodPreviewIntel = next;
        return foodPreviewIntel;
      },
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
  } else if (route === 'food') {
    main.innerHTML = renderFood({
      state,
      previewIntel: foodPreviewIntel,
      renderBanner,
    });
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
