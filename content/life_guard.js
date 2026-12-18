// IG Insights — Life Guard Module
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals from ig_enhance.js at runtime: cachedState, showInsightsToast.

// ==========================================================================
// Life Guard: Purpose Gate, Time-Cost Mirror, Create-First Lock & Exit Ramp
// ==========================================================================
const LIFE_GUARD_SKIP = () => {
  const s = window.location.search || '';
  return s.includes('ig_guided=1') || s.includes('ig_live_check=1') || s.includes('ig_modal_cleanup=1');
};

function getLifeTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getLifeGuardCfg() {
  const raw = cachedState?.lifeGuard || {};
  return {
    purposeGate: raw.purposeGate !== false,
    dailyCapMinutes: Number.isFinite(Number(raw.dailyCapMinutes)) ? Math.max(5, Math.min(180, Number(raw.dailyCapMinutes))) : 15,
    createBeforeConsume: raw.createBeforeConsume !== false,
    lateNightExit: raw.lateNightExit !== false,
    dailySeconds: raw.dailySeconds && typeof raw.dailySeconds === 'object' ? raw.dailySeconds : {},
    createdDates: raw.createdDates && typeof raw.createdDates === 'object' ? raw.createdDates : {},
    walkAwayDates: raw.walkAwayDates && typeof raw.walkAwayDates === 'object' ? raw.walkAwayDates : {},
  };
}

function getLifeWeeklySeconds(ds) {
  const now = new Date();
  let total = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    total += Number(ds?.[k]) || 0;
  }
  return total;
}

function isLifeLateNight() {
  const hr = new Date().getHours();
  return hr >= 23 || hr < 6;
}

function isLifeConsumptionPage() {
  const p = window.location.pathname || '/';
  return p === '/' || p === '' || p.startsWith('/explore') || p.startsWith('/reels');
}

function closeCurrentIgTab(logWalkAway = true) {
  if (logWalkAway) {
    try { window.__odysseyCore?.sendStatePatch?.({ op: 'recordWalkAway' }); } catch {}
  }
  try { chrome.runtime.sendMessage({ type: 'CLOSE_CURRENT_TAB' }); } catch { window.close(); }
}

function pauseAllPageVideos() {
  document.querySelectorAll('video').forEach((v) => {
    try { v.pause(); v.muted = true; } catch {}
  });
}

function renderLifeGuardOverlays() {
  if (!cachedState || LIFE_GUARD_SKIP()) return;
  const lg = getLifeGuardCfg();
  const todayKey = getLifeTodayKey();
  const path = window.location.pathname || '/';
  const inDirect = path.startsWith('/direct');
  let purpose = '';
  try { purpose = sessionStorage.getItem('ig_life_purpose') || ''; } catch {}
  if (inDirect && !purpose) {
    purpose = 'dms';
    try { sessionStorage.setItem('ig_life_purpose', 'dms'); } catch {}
  }
  document.documentElement.classList.toggle('ig-life-dms-only', purpose === 'dms');

  const lateNight = lg.lateNightExit && isLifeLateNight();
  document.documentElement.classList.toggle('ig-life-late-night', lateNight);
  if (lateNight && isLifeConsumptionPage()) pauseAllPageVideos();

  // 1. Purpose Gate (once per tab session)
  if (lg.purposeGate && !purpose && !document.getElementById('ig-life-purpose-overlay')) {
    const overlay = document.createElement('div');
    overlay.id = 'ig-life-purpose-overlay';
    const bodyBg = (window.getComputedStyle(document.body || document.documentElement).backgroundColor || '').match(/\d+/g);
    const isLightBg = bodyBg && bodyBg.length >= 3
      ? ((Number(bodyBg[0]) * 299 + Number(bodyBg[1]) * 587 + Number(bodyBg[2]) * 114) / 1000) > 160
      : window.matchMedia?.('(prefers-color-scheme: light)').matches;
    overlay.className = `ig-life-overlay${isLightBg ? ' is-light' : ''}`;
    const card = document.createElement('div');
    card.className = 'ig-life-card';
    const lateWarn = isLifeLateNight()
      ? `<div class="ig-life-late">It’s late — decide on new chats in the morning.</div>`
      : '';
    card.innerHTML = `
      <div class="ig-life-head">
        <div class="ig-life-title">Stay intentional.</div>
        <div class="ig-life-sub">Feed &amp; Reels stay hidden in DM mode.</div>
      </div>
      ${lateWarn}
      <div class="ig-life-actions">
        <button type="button" class="ig-life-btn primary" data-purpose="dms">Open DMs</button>
        <div class="ig-life-row">
          <button type="button" class="ig-life-btn" data-purpose="lookup">Search</button>
          <button type="button" class="ig-life-btn" data-purpose="break">10m Break</button>
        </div>
        <form id="ig-life-jump-form" class="ig-life-jump-form" hidden>
          <input id="ig-life-jump-input" class="ig-life-jump-input" type="text" placeholder="@username and press Enter" autocomplete="off" spellcheck="false" />
          <button type="submit" class="ig-life-btn primary" style="padding:9px 14px; font-size:13px;">Go</button>
        </form>
      </div>
      <button type="button" class="ig-life-link" data-purpose="close">Close tab</button>
    `;
    card.querySelectorAll('button[data-purpose]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset.purpose;
        if (chosen === 'close') {
          closeCurrentIgTab(true);
          return;
        }
        if (chosen === 'lookup') {
          const jumpForm = card.querySelector('#ig-life-jump-form');
          const jumpInput = card.querySelector('#ig-life-jump-input');
          if (jumpForm && jumpInput) {
            jumpForm.hidden = false;
            jumpInput.focus();
            return;
          }
        }
        const normalizedPurpose = chosen === 'weekly3' ? 'dms' : chosen;
        try {
          sessionStorage.setItem('ig_life_purpose', normalizedPurpose);
          if (chosen === 'break') {
            sessionStorage.setItem('ig_life_break_end', String(Date.now() + 10 * 60000));
          }
        } catch {}
        overlay.remove();
        if (normalizedPurpose === 'dms' && !inDirect) {
          window.location.href = 'https://www.instagram.com/direct/inbox/';
          return;
        }
        if (chosen === 'lookup') {
          const searchLink = document.querySelector('a[href*="/explore/"], svg[aria-label="Search"]')?.closest('a, button, div[role="button"]');
          if (searchLink) searchLink.click();
        }
        renderLifeGuardOverlays();
      });
    });
    const onPurposeKey = (e) => {
      if (!document.getElementById('ig-life-purpose-overlay')) {
        document.removeEventListener('keydown', onPurposeKey);
        return;
      }
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      const map = { '1': 'dms', '2': 'lookup', '3': 'break', Escape: 'close' };
      const target = map[e.key];
      if (!target) return;
      e.preventDefault();
      document.removeEventListener('keydown', onPurposeKey);
      card.querySelector(`button[data-purpose="${target}"]`)?.click();
    };
    document.addEventListener('keydown', onPurposeKey);
    const jumpForm = card.querySelector('#ig-life-jump-form');
    const jumpInput = card.querySelector('#ig-life-jump-input');
    if (jumpForm && jumpInput) {
      jumpForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const handle = String(jumpInput.value || '').trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
        if (!handle) {
          jumpInput.focus();
          return;
        }
        try { sessionStorage.setItem('ig_life_purpose', 'lookup'); } catch {}
        document.removeEventListener('keydown', onPurposeKey);
        overlay.remove();
        window.location.href = `https://www.instagram.com/${encodeURIComponent(handle)}/`;
      });
    }
    overlay.appendChild(card);
    document.body?.appendChild(overlay);
    return;
  }

  // 2. Create Before Consume Lock (keeps /direct/ unlocked)
  const mainDone = Boolean(lg.createdDates[todayKey]);
  const existingCreateLock = document.getElementById('ig-life-create-lock');
  if (lg.createBeforeConsume && !mainDone && isLifeConsumptionPage() && !inDirect && purpose !== 'lookup') {
    if (!existingCreateLock) {
      pauseAllPageVideos();
      const overlay = document.createElement('div');
      overlay.id = 'ig-life-create-lock';
      overlay.className = 'ig-life-overlay';
      const card = document.createElement('div');
      card.className = 'ig-life-card';
      card.innerHTML = `
        <div class="ig-life-title">Finish your main thing first</div>
        <div class="ig-life-sub">DMs stay unlocked. Feed, Reels, and Explore unlock once today's core work is done.</div>
        <div class="ig-life-actions">
          <button type="button" class="ig-life-btn primary" id="ig-life-done-btn">Main thing done</button>
          <button type="button" class="ig-life-btn" id="ig-life-go-dms-btn">Go to DMs instead</button>
          <button type="button" class="ig-life-link" id="ig-life-lock-close-btn">Close tab</button>
        </div>
      `;
      card.querySelector('#ig-life-done-btn').addEventListener('click', async () => {
        await window.__odysseyCore?.sendStatePatch?.({ op: 'markMainThingDone', done: true });
        overlay.remove();
        showInsightsToast('✓ Unlocked for today — enjoy intentionally');
      });
      card.querySelector('#ig-life-go-dms-btn').addEventListener('click', () => {
        window.location.href = 'https://www.instagram.com/direct/inbox/';
      });
      card.querySelector('#ig-life-lock-close-btn').addEventListener('click', () => closeCurrentIgTab(true));
      overlay.appendChild(card);
      document.body?.appendChild(overlay);
    }
    return;
  }
  if (existingCreateLock) existingCreateLock.remove();

  // 3. Time-Cost Mirror & Late-Night Exit Ramp Pill
  const todaySec = Number(lg.dailySeconds[todayKey]) || 0;
  const todayMin = Math.floor(todaySec / 60);
  const weekMin = Math.floor(getLifeWeeklySeconds(lg.dailySeconds) / 60);
  let overrideUntil = 0;
  let breakEnd = 0;
  try {
    overrideUntil = Number(sessionStorage.getItem('ig_life_cap_override') || 0);
    breakEnd = Number(sessionStorage.getItem('ig_life_break_end') || 0);
  } catch {}
  const capReached = todayMin >= lg.dailyCapMinutes && Date.now() > overrideUntil && isLifeConsumptionPage();
  const breakExpired = breakEnd > 0 && Date.now() >= breakEnd && isLifeConsumptionPage();
  document.documentElement.classList.toggle('ig-life-cap-reached', capReached || breakExpired);
  if (capReached || breakExpired) pauseAllPageVideos();

  let pill = document.getElementById('ig-life-time-pill');
  const shouldShowPill = todayMin >= 10 || lateNight || capReached || breakEnd > 0;
  if (!shouldShowPill) {
    if (pill) pill.remove();
    return;
  }
  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'ig-life-time-pill';
    pill.className = 'ig-life-time-pill';
    document.body?.appendChild(pill);
  }
  pill.classList.toggle('warn', capReached || breakExpired || lateNight);
  const hrsText = weekMin >= 60 ? `${(weekMin / 60).toFixed(1)}h` : `${weekMin}m`;
  const eqBlocks = weekMin >= 90 ? ` (≈${Math.floor(weekMin / 90)} deep block${Math.floor(weekMin / 90) === 1 ? '' : 's'})` : '';
  const breakRem = breakEnd > Date.now() ? ` · Break ${Math.ceil((breakEnd - Date.now()) / 60000)}m` : '';
  const msg = lateNight
    ? `Late night · ${todayMin}m today`
    : (capReached || breakExpired)
      ? `Cap hit (${todayMin}m/${lg.dailyCapMinutes}m) · ${hrsText}/wk${eqBlocks}`
      : `${todayMin}m today · ${hrsText} this week${eqBlocks}${breakRem}`;

  const sig = `${msg}|${capReached || breakExpired ? '1' : '0'}|${lateNight ? '1' : '0'}`;
  if (pill.dataset.sig === sig) return;
  pill.dataset.sig = sig;
  pill.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = msg;
  pill.appendChild(span);

  if (capReached || breakExpired) {
    const extBtn = document.createElement('button');
    extBtn.type = 'button';
    extBtn.className = 'ig-life-pill-action';
    extBtn.textContent = '+5m';
    extBtn.addEventListener('click', () => {
      try {
        sessionStorage.setItem('ig_life_cap_override', String(Date.now() + 5 * 60000));
        if (breakExpired) sessionStorage.removeItem('ig_life_break_end');
      } catch {}
      pill.dataset.sig = '';
      renderLifeGuardOverlays();
    });
    pill.appendChild(extBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ig-life-pill-action';
  closeBtn.textContent = 'Close IG Tab';
  closeBtn.addEventListener('click', () => closeCurrentIgTab(true));
  pill.appendChild(closeBtn);
}

let lifeGuardTickAcc = 0;
if (typeof setInterval === 'function') {
  setInterval(() => {
    if (document.hidden || !cachedState) return;
    lifeGuardTickAcc += 15;
    if (lifeGuardTickAcc >= 15) {
      const flushed = lifeGuardTickAcc;
      lifeGuardTickAcc = 0;
      const todayKey = getLifeTodayKey();
      if (cachedState.lifeGuard) {
        cachedState.lifeGuard.dailySeconds = cachedState.lifeGuard.dailySeconds || {};
        cachedState.lifeGuard.dailySeconds[todayKey] = (Number(cachedState.lifeGuard.dailySeconds[todayKey]) || 0) + flushed;
      }
      window.__odysseyCore?.sendStatePatch?.({ op: 'recordIgSeconds', seconds: flushed }).catch?.(() => {});
    }
    renderLifeGuardOverlays();
  }, 15000);
}
