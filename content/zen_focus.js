// IG Insights — Odyssey Focus, Signal Firewall, Onboarding & DM Scam Scanner
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals at runtime: cachedState, currentPrefs,
// showInsightsToast, sendStatePatch.

function filterFeedWithSignalFirewall() {
  const odyPrefs = cachedState?.odysseyPrefs || {};
  if (odyPrefs.signalFirewall === false || !window.__odysseyCore?.evaluateSignalValue) return;
  const acc = (cachedState?.accounts || []).find((a) => a.id === cachedState?.activeAccountId) || cachedState?.accounts?.[0];
  const allowlist = [...(acc?.whitelist || []), ...(odyPrefs.signalAllowlist || [])];
  const blocklist = odyPrefs.signalBlocklist || [];
  const signalCache = cachedState?.signalCache || {};
  const persona = odyPrefs.truthPersona || 'eddie';

  // 1. Home & Profile Feed articles
  document.querySelectorAll('main article').forEach((article) => {
    if (article.dataset.odysseySignalChecked) return;
    article.dataset.odysseySignalChecked = '1';
    const userLink = article.querySelector('header a[href^="/"]');
    const parts = (userLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (parts.length !== 1) return;
    const handle = parts[0].toLowerCase();
    const res = window.__odysseyCore.evaluateSignalValue({
      username: handle,
      bioText: article.innerText?.slice(0, 400) || '',
      allowlist,
      blocklist,
      cachedVerdict: signalCache[handle] || null,
    });
    if (!res.blocked) return;
    article.dataset.odysseySignalFiltered = '1';
    const veil = document.createElement('div');
    veil.className = 'odyssey-signal-veil';
    const msg = document.createElement('span');
    const truth = window.__odysseyCore.deliverBrutalTruth?.('celebrity_noise', persona, { handle }) || res.reason;
    msg.textContent = `@${handle} · ${truth}`;
    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.className = 'odyssey-tactical-btn';
    showBtn.textContent = 'Show';
    showBtn.addEventListener('click', () => {
      delete article.dataset.odysseySignalFiltered;
      veil.remove();
    });
    veil.append(msg, showBtn);
    article.prepend(veil);
  });

  // 2. Explore tiles (scan img.alt when on /explore)
  if (window.location.pathname.startsWith('/explore')) {
    document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]').forEach((tile) => {
      if (tile.dataset.odysseyExploreChecked) return;
      tile.dataset.odysseyExploreChecked = '1';
      const img = tile.querySelector('img[alt]');
      const altText = img?.getAttribute('alt') || '';
      if (!altText) return;
      const res = window.__odysseyCore.evaluateSignalValue({
        username: '',
        bioText: altText,
        allowlist,
        blocklist,
      });
      if (!res.blocked) return;
      tile.dataset.odysseyExploreFiltered = '1';
      if (getComputedStyle(tile).position === 'static') tile.style.position = 'relative';
      const veil = document.createElement('div');
      veil.className = 'odyssey-explore-veil';
      const lbl = document.createElement('span');
      lbl.textContent = `${res.category || 'Noise'} filtered`;
      const showBtn = document.createElement('button');
      showBtn.type = 'button';
      showBtn.className = 'odyssey-tactical-btn';
      showBtn.textContent = 'Show';
      showBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        delete tile.dataset.odysseyExploreFiltered;
        veil.remove();
      });
      veil.append(lbl, showBtn);
      tile.appendChild(veil);
    });
  }

  // 3. Suggested for you cards
  document.querySelectorAll('aside a[href^="/"], main a[href^="/"]').forEach((link) => {
    const row = link.closest('li') || link.closest('div[role="button"]')?.parentElement;
    if (!row || row.dataset.odysseySuggestedChecked) return;
    const containerText = row.closest('aside, section, div')?.innerText || '';
    if (!/Suggested/i.test(containerText)) return;
    row.dataset.odysseySuggestedChecked = '1';
    const parts = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (parts.length !== 1) return;
    const handle = parts[0].toLowerCase();
    const res = window.__odysseyCore.evaluateSignalValue({
      username: handle,
      bioText: row.innerText?.slice(0, 240) || '',
      allowlist,
      blocklist,
      cachedVerdict: signalCache[handle] || null,
    });
    if (res.blocked) {
      row.dataset.odysseySuggestedFiltered = '1';
    }
  });
}

function renderOdysseyIntentionalGate() {
  const path = window.location.pathname || '';
  const isGateRoute = path.startsWith('/reels') || path.startsWith('/explore');
  const existing = document.getElementById('odyssey-intentional-gate');
  if (!isGateRoute) {
    window.__odysseyGateUnlocked = false;
    if (existing) existing.remove();
    return;
  }
  if (!currentPrefs.intentionalGate || window.__odysseyGateUnlocked || existing || !document.body) return;

  const gate = document.createElement('div');
  gate.id = 'odyssey-intentional-gate';
  gate.className = 'odyssey-intentional-gate';

  const card = document.createElement('div');
  card.className = 'odyssey-gate-card';

  const title = document.createElement('div');
  title.className = 'odyssey-gate-title';
  title.textContent = path.startsWith('/reels') ? 'Intentional Gate · Reels' : 'Intentional Gate · Explore';

  const wisdomBox = document.createElement('div');
  wisdomBox.className = 'odyssey-gate-wisdom';
  wisdomBox.textContent = 'Intentional pause: confirm you are opening this feed for a specific purpose.';

  const actions = document.createElement('div');
  actions.className = 'odyssey-gate-actions';

  const continueBtn = document.createElement('button');
  continueBtn.type = 'button';
  continueBtn.className = 'odyssey-gate-btn primary';
  continueBtn.disabled = true;
  let secs = 5;
  continueBtn.textContent = `Breathe… Continue (${secs}s)`;
  const timer = setInterval(() => {
    secs -= 1;
    if (secs <= 0) {
      clearInterval(timer);
      continueBtn.disabled = false;
      continueBtn.textContent = 'Continue Intentionally';
    } else {
      continueBtn.textContent = `Breathe… Continue (${secs}s)`;
    }
  }, 1000);
  continueBtn.addEventListener('click', () => {
    clearInterval(timer);
    window.__odysseyGateUnlocked = true;
    gate.remove();
  });

  const leaveBtn = document.createElement('button');
  leaveBtn.type = 'button';
  leaveBtn.className = 'odyssey-gate-btn';
  leaveBtn.textContent = '← Return to Work / Home';
  leaveBtn.addEventListener('click', () => {
    clearInterval(timer);
    window.location.href = 'https://www.instagram.com/';
  });

  actions.append(continueBtn, leaveBtn);
  card.append(title, wisdomBox, actions);
  gate.appendChild(card);
  document.body.appendChild(gate);
}


function maybeShowOnboardingWizard(forceOpen = false) {
  if (document.querySelector('.odyssey-onboard-backdrop')) return;
  const ody = cachedState?.odysseyPrefs || {};
  if (!forceOpen && ody.onboardingDone) return;

  const core = window.__odysseyCore || {};
  const modes = core.ONBOARDING_MODES || {};
  let selectedMode = ody.userMode || 'creator';

  const backdrop = document.createElement('div');
  backdrop.className = 'odyssey-onboard-backdrop';
  const card = document.createElement('div');
  card.className = 'odyssey-onboard-card';

  const title = document.createElement('strong');
  title.style.fontSize = '16px';
  title.textContent = 'Welcome to Odyssey OS — Pick Your Mode';
  const sub = document.createElement('div');
  sub.style.cssText = 'font-size:12px;color:#a1a1aa;line-height:1.45;';
  sub.textContent = 'Personalize Instagram in 10 seconds. 100% local — you can switch modes anytime.';

  const grid = document.createElement('div');
  grid.className = 'odyssey-mode-grid';
  const modeBtns = [];
  for (const [mId, mInfo] of Object.entries(modes)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `odyssey-mode-card${mId === selectedMode ? ' active' : ''}`;
    b.dataset.mode = mId;
    const h = document.createElement('div');
    h.style.cssText = 'font-weight:700;font-size:12.5px;margin-bottom:3px;';
    h.textContent = mInfo.label;
    const d = document.createElement('div');
    d.style.cssText = 'font-size:11px;color:#a1a1aa;line-height:1.35;';
    d.textContent = mInfo.desc;
    b.append(h, d);
    b.addEventListener('click', () => {
      selectedMode = mId;
      modeBtns.forEach((mb) => mb.classList.toggle('active', mb.dataset.mode === mId));
    });
    modeBtns.push(b);
    grid.appendChild(b);
  }

  const kwInput = document.createElement('input');
  kwInput.type = 'text';
  kwInput.placeholder = 'Your interest / niche keywords (comma-separated, e.g. medicine, code, music, photography)...';
  kwInput.value = Array.isArray(ody.nicheKeywords) ? ody.nicheKeywords.join(', ') : '';
  kwInput.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(5,6,8,0.6);color:#f5f5f7;font-size:12px;';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
  const skipBtn = document.createElement('button');
  skipBtn.type = 'button';
  skipBtn.className = 'ig-insights-pill-btn';
  skipBtn.textContent = 'Skip';
  skipBtn.addEventListener('click', async () => {
    backdrop.remove();
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({ op: 'setOdysseyPrefs', prefs: { onboardingDone: true } });
    }
  });
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'ig-insights-pill-btn';
  saveBtn.style.cssText = 'background:#f5f5f7;color:#050608;font-weight:700;border-color:#ffffff;';
  saveBtn.textContent = 'Activate Mode';
  saveBtn.addEventListener('click', async () => {
    const applied = typeof core.applyOnboardingMode === 'function'
      ? core.applyOnboardingMode(selectedMode, kwInput.value)
      : { odysseyPrefsPatch: { onboardingDone: true, userMode: selectedMode }, desktopPrefsPatch: {} };
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({ op: 'setOdysseyPrefs', prefs: applied.odysseyPrefsPatch });
    }
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      cur.desktopPrefs = { ...(cur.desktopPrefs || {}), ...applied.desktopPrefsPatch };
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      applyDesktopPrefs(cur.desktopPrefs);
    } catch {}
    backdrop.remove();
    showInsightsToast(`Activated ${modes[selectedMode]?.label || selectedMode}`);
  });

  actions.append(skipBtn, saveBtn);
  card.append(title, sub, grid, kwInput, actions);
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
}

function scanDmScamAndCache() {
  if (!window.location.pathname.startsWith('/direct')) return;
  const core = window.__odysseyCore || {};
  const dmShieldOn = cachedState?.odysseyPrefs?.dmScamShield !== false;
  const bubbles = Array.from(document.querySelectorAll('div[role="row"] div[dir="auto"], main div[dir="auto"]'));
  const latestTexts = [];
  for (const el of bubbles) {
    const txt = (el.textContent || '').trim();
    if (txt.length < 10 || txt.length > 600) continue;
    latestTexts.push(txt);
    if (dmShieldOn && !el.dataset.odysseyScamChecked && typeof core.detectDmScamSignals === 'function') {
      el.dataset.odysseyScamChecked = '1';
      const res = core.detectDmScamSignals(txt);
      if (res?.flagged && !el.parentElement?.querySelector('.odyssey-dm-scam-badge')) {
        const badge = document.createElement('div');
        badge.className = 'odyssey-dm-scam-badge';
        badge.textContent = `${res.riskLevel}: ${res.reason}`;
        el.insertAdjacentElement('beforebegin', badge);
      }
    }
  }
  if (latestTexts.length > 0) {
    try {
      localStorage.setItem('ig_insights_dm_cache_v1', JSON.stringify({
        path: window.location.pathname,
        preview: latestTexts.slice(-5),
        at: Date.now(),
      }));
    } catch {}
  }
}

function stripLeadingEmoji(str = '') {
  return String(str || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').trim() || String(str || '').trim();
}

function createOdysseySvg(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const paths = {
    users: [
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
      'M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'.replace('-8', '8').replace('M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0 8z', ''),
    ],
    message: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
    eye: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z'],
    sliders: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M2 14h4', 'M10 8h4', 'M18 16h4'],
    sparkles: ['M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z'],
  };
  if (kind === 'users') {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '9');
    c.setAttribute('cy', '7');
    c.setAttribute('r', '4');
    svg.append(p, c);
  } else if (kind === 'eye') {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '3');
    svg.append(p, c);
  } else {
    for (const d of (paths[kind] || paths.sparkles)) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
  }
  return svg;
}

function renderHomeFeedIntentionBar() {
  if (window.location.pathname !== '/' && window.location.pathname !== '') return;
  const mainEl = document.querySelector('main');
  if (!mainEl || mainEl.querySelector('.odyssey-feed-intention-bar')) return;

  const bar = document.createElement('div');
  bar.className = 'odyssey-feed-intention-bar';

  const isFollowingFeed = window.location.search.includes('variant=following');

  const folBtn = document.createElement('button');
  folBtn.type = 'button';
  folBtn.className = `odyssey-seg-btn${isFollowingFeed ? ' active' : ''}`;
  folBtn.append(createOdysseySvg('users'), document.createTextNode(isFollowingFeed ? 'Following' : 'Following Only'));
  folBtn.addEventListener('click', () => {
    window.location.href = isFollowingFeed ? 'https://www.instagram.com/' : 'https://www.instagram.com/?variant=following';
  });

  const dmBtn = document.createElement('button');
  dmBtn.type = 'button';
  dmBtn.className = 'odyssey-seg-btn';
  dmBtn.append(createOdysseySvg('message'), document.createTextNode('DMs'));
  dmBtn.title = 'Jump straight to DMs without scrolling the feed';
  dmBtn.addEventListener('click', () => {
    window.location.href = 'https://www.instagram.com/direct/inbox/';
  });

  const densities = ['balanced', 'ghost', 'warroom'];
  let curDensity = cachedState?.odysseyPrefs?.uiDensity || 'balanced';
  const denBtn = document.createElement('button');
  denBtn.type = 'button';
  denBtn.className = 'odyssey-seg-btn';
  const denLabel = document.createTextNode(curDensity);
  denBtn.append(createOdysseySvg('eye'), denLabel);
  denBtn.addEventListener('click', async () => {
    curDensity = densities[(densities.indexOf(curDensity) + 1) % densities.length];
    denLabel.textContent = curDensity;
    if (document.body) document.body.classList.toggle('odyssey-density-ghost', curDensity === 'ghost');
    await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { uiDensity: curDensity } });
    showInsightsToast(`Density: ${curDensity}`);
  });

  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = 'odyssey-seg-btn';
  modeBtn.append(createOdysseySvg('sliders'), document.createTextNode('Mode'));
  modeBtn.addEventListener('click', () => maybeShowOnboardingWizard(true));

  const div1 = document.createElement('span');
  div1.className = 'odyssey-seg-div';
  const div2 = document.createElement('span');
  div2.className = 'odyssey-seg-div';
  const div3 = document.createElement('span');
  div3.className = 'odyssey-seg-div';

  bar.append(folBtn, div1, dmBtn, div2, denBtn, div3, modeBtn);
  mainEl.prepend(bar);
}

function renderHomeLifeTodoWidget() {
  if (window.location.pathname !== '/' && window.location.pathname !== '') return;
  renderHomeFeedIntentionBar();
  maybeShowOnboardingWizard(false);

  const host = Array.from(document.querySelectorAll('div, aside')).find((el) => {
    const t = el.innerText || '';
    const r = el.getBoundingClientRect();
    return t.includes('Suggested for you') && r.width >= 240 && r.width <= 420 && r.left > window.innerWidth * 0.5;
  });
  if (!host) return;

  // Purge right-sidebar "Suggested for you" clutter when enabled or in Everyday Calm mode
  const shouldPurgeSug = Boolean(currentPrefs.hideSuggested || cachedState?.odysseyPrefs?.userMode === 'calm');
  for (const child of Array.from(host.children)) {
    if (child.classList?.contains('ig-insights-home-todo')) continue;
    if ((child.innerText || '').includes('Suggested for you')) {
      child.style.display = shouldPurgeSug ? 'none' : '';
    }
  }

  if (host.querySelector('.ig-insights-home-todo')) return;

  const odyPrefsHome = cachedState?.odysseyPrefs || {};
  const showLifeCard = Boolean(odyPrefsHome.onboardingDone && (odyPrefsHome.uiDensity === 'warroom' || odyPrefsHome.userMode === 'creator' || odyPrefsHome.userMode === 'student'));
  if (!showLifeCard) {
    host.querySelector('.ig-insights-home-todo')?.remove();
    return;
  }

  const core = window.__odysseyCore || {};
  const presets = core.LIFE_HABIT_PRESETS || {};
  let activePreset = cachedState?.odysseyPrefs?.lifePreset || 'creator';
  let customItems = Array.isArray(cachedState?.odysseyPrefs?.customLifeItems) ? [...cachedState.odysseyPrefs.customLifeItems] : [];

  const box = document.createElement('div');
  box.className = 'ig-insights-home-todo';

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:10px;';
  const titleWrap = document.createElement('div');
  titleWrap.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const title = document.createElement('span');
  title.style.cssText = 'font-weight:600;color:#f5f5f7;font-size:12px;';
  title.textContent = 'Life & Focus';
  const countBadge = document.createElement('span');
  countBadge.style.cssText = 'font-size:11px;color:#71717a;font-variant-numeric:tabular-nums;';
  countBadge.textContent = '0/0';
  titleWrap.append(title, countBadge);

  const headRight = document.createElement('div');
  headRight.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const presetSel = document.createElement('select');
  presetSel.className = 'odyssey-ghost-select';
  for (const [pKey, pLbl] of [['everyday', 'Everyday'], ['creator', 'Creator'], ['student', 'Student'], ['armor', 'Armor'], ['custom', 'Custom']]) {
    const o = document.createElement('option');
    o.value = pKey;
    o.textContent = pLbl;
    o.selected = pKey === activePreset;
    presetSel.appendChild(o);
  }

  const aiBtn = document.createElement('button');
  aiBtn.type = 'button';
  aiBtn.className = 'odyssey-icon-btn';
  aiBtn.appendChild(createOdysseySvg('sparkles'));
  aiBtn.title = 'Refresh daily checklist using Chrome Built-in AI';
  headRight.append(presetSel, aiBtn);
  head.append(titleWrap, headRight);

  const list = document.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

  const progWrap = document.createElement('div');
  progWrap.style.cssText = 'height:2px;border-radius:999px;background:rgba(255,255,255,0.06);overflow:hidden;margin-bottom:12px;';
  const progFill = document.createElement('div');
  progFill.style.cssText = 'height:100%;width:0%;background:rgba(245,245,247,0.85);transition:width 0.25s cubic-bezier(0.16,1,0.3,1);';
  progWrap.appendChild(progFill);

  const renderItems = async (overrideItems = null) => {
    list.replaceChildren();
    const todayKey = new Date().toISOString().slice(0, 10);
    const accs = cachedState?.accounts || [];
    const acc = accs.find((a) => a.id === cachedState?.activeAccountId) || accs[0];
    const done = acc?.lifeHabits?.date === todayKey && Array.isArray(acc.lifeHabits.completed) ? acc.lifeHabits.completed : [];
    const presetItems = activePreset === 'custom'
      ? customItems
      : (presets[activePreset] || presets.creator || []);
    const items = overrideItems || (acc?.aiDailyTodos?.date === todayKey && Array.isArray(acc.aiDailyTodos.items) ? acc.aiDailyTodos.items : presetItems);
    const doneCount = items.filter(([k]) => done.includes(k)).length;
    countBadge.textContent = `${doneCount}/${items.length}`;
    progFill.style.width = `${items.length ? Math.round((doneCount / items.length) * 100) : 0}%`;

    for (const [k, lbl] of items) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
      const leftLbl = document.createElement('label');
      leftLbl.style.cssText = 'display:flex;align-items:center;gap:9px;cursor:pointer;flex:1;color:#d4d4d8;font-size:12px;';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'odyssey-chk';
      chk.checked = done.includes(k);
      chk.addEventListener('change', async () => {
        await autoMarkLifeProgress({ habit: k });
      });
      const txt = document.createElement('span');
      txt.textContent = stripLeadingEmoji(lbl);
      leftLbl.append(chk, txt);
      row.appendChild(leftLbl);

      if (activePreset === 'custom') {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'odyssey-icon-btn';
        rm.style.cssText = 'width:18px;height:18px;font-size:11px;border:none;background:transparent;';
        rm.textContent = '×';
        rm.addEventListener('click', async () => {
          customItems = customItems.filter(([ck]) => ck !== k);
          await core.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { customLifeItems: customItems } });
          renderItems();
        });
        row.appendChild(rm);
      }
      list.appendChild(row);
    }
  };
  renderItems();

  presetSel.addEventListener('change', async () => {
    activePreset = presetSel.value;
    await core.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { lifePreset: activePreset } });
    renderItems();
  });

  const addRow = document.createElement('div');
  addRow.style.cssText = 'margin-top:10px;';
  const addInput = document.createElement('input');
  addInput.type = 'text';
  addInput.className = 'odyssey-inline-input';
  addInput.placeholder = 'Add habit… (Enter)';
  const commitNewHabit = async () => {
    const val = addInput.value.trim();
    if (!val) return;
    if (activePreset !== 'custom') {
      customItems = [...(presets[activePreset] || presets.creator || []), ...customItems];
      activePreset = 'custom';
      presetSel.value = 'custom';
    }
    customItems.push([`c_${Date.now()}`, val]);
    customItems = customItems.slice(0, 12);
    addInput.value = '';
    await core.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { lifePreset: 'custom', customLifeItems: customItems } });
    renderItems();
  };
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitNewHabit();
    }
  });
  addRow.appendChild(addInput);

  aiBtn.addEventListener('click', async () => {
    aiBtn.style.opacity = '0.45';
    const raw = await generateOnDeviceReplies(`Daily ${activePreset} habit checklist`, [
      '30m walk | 2.5L water | 50m deep work | Screen off 10 PM',
    ]);
    const todayKey = new Date().toISOString().slice(0, 10);
    const parsed = raw[0]?.includes('|')
      ? raw[0].split('|').map((s, i) => [`ai_${i}`, s.trim()]).filter(([, s]) => s)
      : (presets[activePreset] || presets.creator);
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (acc) {
        acc.aiDailyTodos = { date: todayKey, items: parsed };
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
    } catch {}
    aiBtn.style.opacity = '1';
    renderItems(parsed);
    showInsightsToast('Updated Life & Focus checklist');
  });

  box.append(head, progWrap, list, addRow);
  host.appendChild(box);
}

