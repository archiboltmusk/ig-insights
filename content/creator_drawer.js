// IG Insights — Creator Drawer & Floating Action Button
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals at runtime: currentPrefs, showInsightsToast,
// sendStatePatch, resetOdysseyHud, togglePrefKey, startElementZapper.

async function toggleCreatorDrawer() {
  window.__odysseySessionStart = window.__odysseySessionStart || Date.now();
  const existing = document.querySelector('.ig-insights-drawer');
  if (existing) {
    existing.remove();
    drawerOpen = false;
    return;
  }

  drawerOpen = true;
  const core = window.__odysseyCore || {};
  const todayKey = typeof core.getLocalDateKey === 'function'
    ? core.getLocalDateKey()
    : new Date().toISOString().slice(0, 10);

  let state = {};
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    state = res[STORAGE_KEY] || {};
  } catch {
    state = {};
  }

  const accs = Array.isArray(state.accounts) ? state.accounts : [];
  const activeAcc = accs.find((a) => a.id === state.activeAccountId) || accs[0];
  const persona = state?.odysseyPrefs?.truthPersona || 'eddie';

  const drawer = document.createElement('div');
  drawer.className = 'ig-insights-drawer';

  // Header
  const head = document.createElement('div');
  head.className = 'ig-insights-drawer-head';
  const title = document.createElement('strong');
  title.textContent = 'IG Insights';
  const headActions = document.createElement('div');
  headActions.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const dashBtn = document.createElement('button');
  dashBtn.type = 'button';
  dashBtn.textContent = 'Dashboard';
  dashBtn.className = 'ig-insights-pill-btn';
  dashBtn.title = 'Open full IG Insights Dashboard (index.html#/dashboard)';
  dashBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' });
  });
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.className = 'ig-insights-pill-btn';
  closeBtn.addEventListener('click', () => {
    drawer.remove();
    drawerOpen = false;
  });
  headActions.append(dashBtn, closeBtn);
  head.append(title, headActions);
  drawer.appendChild(head);

  // Consumption-vs-Output Meter
  const meterBar = document.createElement('div');
  meterBar.className = 'odyssey-drawer-meter';
  const powLog = Array.isArray(activeAcc?.proofOfWorkLog) ? activeAcc.proofOfWorkLog : [];
  let shippedToday = powLog.filter((w) => w?.date === todayKey).length;
  const minsOnIg = Math.max(1, Math.round((Date.now() - window.__odysseySessionStart) / 60000));
  const meterText = document.createElement('span');
  const updateMeterText = () => {
    const mins = Math.max(1, Math.round((Date.now() - window.__odysseySessionStart) / 60000));
    meterText.textContent = `${mins}m today · ${shippedToday} posted`;
  };
  updateMeterText();
  const winBtn = document.createElement('button');
  winBtn.type = 'button';
  winBtn.className = 'ig-insights-intel-chip good';
  winBtn.textContent = '+ Log';
  winBtn.title = 'Log 1 real-world Proof-of-Work win today';
  winBtn.addEventListener('click', async () => {
    const winTitle = window.prompt('What real work did you ship today?', 'Shipped focused work');
    if (!winTitle || !winTitle.trim()) return;
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({
        op: 'logProofOfWork',
        title: winTitle.trim(),
        category: 'craft',
        date: todayKey,
      });
    }
    shippedToday += 1;
    updateMeterText();
    showInsightsToast('Win logged to Proof-of-Work');
  });
  meterBar.append(meterText, winBtn);
  drawer.appendChild(meterBar);

  // Workspace selector (if multiple accounts)
  if (accs.length > 1) {
    const accRow = document.createElement('div');
    accRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
    const accLbl = document.createElement('span');
    accLbl.style.cssText = 'font-size:11px;color:#94a3b8;';
    accLbl.textContent = 'Workspace:';
    const accSel = document.createElement('select');
    accSel.className = 'ig-insights-seg-select';
    accSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;flex:1;';
    for (const a of accs) {
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = a.name || a.id;
      opt.selected = a.id === activeAcc?.id;
      accSel.appendChild(opt);
    }
    accSel.addEventListener('change', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        cur.activeAccountId = accSel.value;
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        drawer.remove();
        drawerOpen = false;
        toggleCreatorDrawer();
      } catch {}
    });
    accRow.append(accLbl, accSel);
    drawer.appendChild(accRow);
  }

  // 3-Tab Bar
  const tabBar = document.createElement('div');
  tabBar.className = 'ig-insights-drawer-tabs';
  const drawerTabBtns = [];
  for (const [tKey, tLabel] of [
    ['xray', 'Live'],
    ['craft', 'Studio'],
    ['warroom', 'Queue'],
  ]) {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = 'ig-insights-drawer-tab';
    tBtn.dataset.tab = tKey;
    tBtn.textContent = tLabel;
    drawerTabBtns.push(tBtn);
    tabBar.appendChild(tBtn);
  }
  drawer.appendChild(tabBar);

  // Helper: Find active composer & insert or copy
  const insertOrCopy = async (text, label = 'Text') => {
    const composer = document.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"], textarea:not(.ig-insights-drawer textarea)');
    if (composer && typeof core.insertTextIntoComposer === 'function' && core.insertTextIntoComposer(composer, text)) {
      showInsightsToast(`${label} inserted into composer`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showInsightsToast(`${label} copied to clipboard`);
    } catch {
      showInsightsToast(`Could not copy ${label}`);
    }
  };

  // =========================================================================
  // TAB 1: ⚡ LIVE X-RAY
  // =========================================================================

  // 1A. Context-Aware DM Counter-Move
  const dmCard = document.createElement('div');
  dmCard.className = 'ig-insights-drawer-card';
  dmCard.dataset.drawerTab = 'xray';
  const dmHead = document.createElement('div');
  dmHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
  const dmTitle = document.createElement('strong');
  dmTitle.textContent = 'Reply Drafts';
  const dmBadge = document.createElement('span');
  dmBadge.style.cssText = 'font-size:10px;color:#94a3b8;';
  const isDirect = window.location.pathname.startsWith('/direct');
  dmBadge.textContent = isDirect ? 'Live Thread' : 'Draft';
  dmHead.append(dmTitle, dmBadge);
  dmCard.appendChild(dmHead);

  const readLastVisibleDm = () => {
    if (!isDirect) return '';
    const nodes = Array.from(document.querySelectorAll('div[role="row"] div[dir="auto"], main div[dir="auto"]'));
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const t = (nodes[i].textContent || '').trim();
      if (t.length >= 6 && t.length <= 400 && !/^(Seen|Active|Today|Yesterday|\d{1,2}:\d{2})/i.test(t)) {
        return t;
      }
    }
    return '';
  };

  const dmInput = document.createElement('input');
  dmInput.type = 'text';
  dmInput.placeholder = 'Last incoming DM (auto-reads on /direct/ or paste here)...';
  dmInput.value = readLastVisibleDm();
  dmInput.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:6px;';
  dmCard.appendChild(dmInput);

  const dmRepliesBox = document.createElement('div');
  dmRepliesBox.style.cssText = 'display:flex;flex-direction:column;gap:5px;';
  const renderDmReplies = () => {
    dmRepliesBox.innerHTML = '';
    const replies = typeof core.generateContextDmReplies === 'function'
      ? core.generateContextDmReplies({ lastIncoming: dmInput.value, persona })
      : [];
    for (const r of replies) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'odyssey-dm-reply-btn';
      const lbl = document.createElement('strong');
      lbl.style.cssText = 'display:block;font-size:10px;color:#3dd6b5;margin-bottom:2px;';
      lbl.textContent = r.label;
      const body = document.createElement('span');
      body.textContent = r.text;
      btn.append(lbl, body);
      btn.addEventListener('click', () => insertOrCopy(r.text, r.label));
      dmRepliesBox.appendChild(btn);
    }
  };
  dmInput.addEventListener('input', renderDmReplies);
  renderDmReplies();
  dmCard.appendChild(dmRepliesBox);
  drawer.appendChild(dmCard);

  // 1B. Shadow CRM & Warmth Radar
  const currentProfile = getProfileUsernameFromPath();
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
    : null;
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const tagsObj = activeAcc?.tags || {};
  const notesObj = activeAcc?.notes || {};
  const reqObj = activeAcc?.requestedProfiles || {};
  const fuObj = activeAcc?.followUps || {};
  const followedAtObj = activeAcc?.followedAt || {};
  const lastIntObj = activeAcc?.lastInteractionAt || {};
  const savedSet = new Set((activeAcc?.savedProfiles || []).map((p) => p.username));

  const crmRadarCard = document.createElement('div');
  crmRadarCard.className = 'ig-insights-drawer-card';
  crmRadarCard.dataset.drawerTab = 'xray';
  const radarTitle = document.createElement('strong');
  radarTitle.style.cssText = 'display:block;margin-bottom:6px;';
  radarTitle.textContent = currentProfile ? `Notes · @${currentProfile}` : 'Profile Notes';
  crmRadarCard.appendChild(radarTitle);

  if (!currentProfile) {
    const hint = document.createElement('div');
    hint.style.cssText = 'font-size:11px;color:#94a3b8;';
    hint.textContent = 'Open any Instagram profile to see Follow-Back Odds, Warmth Radar, Watchlist & Receipt Vault.';
    crmRadarCard.appendChild(hint);
  } else {
    const isFollower = followerSet.has(currentProfile);
    const isFollowing = followingSet.has(currentProfile);
    const relStatus = isFollower && isFollowing
      ? 'Mutual'
      : isFollowing
        ? 'Not Following Back'
        : isFollower
          ? 'Inbound Fan'
          : 'Not in Snapshot';
    const lastTs = lastIntObj[currentProfile] || followedAtObj[currentProfile] || reqObj[currentProfile] || 0;
    const daysSince = lastTs ? Math.max(0, Math.floor((Date.now() - lastTs) / 86400000)) : null;

    const statsLine = document.createElement('div');
    statsLine.style.cssText = 'font-size:11px;color:#d4d4d8;margin-bottom:6px;line-height:1.4;';
    const statParts = [`Status: ${relStatus}`];
    if (activeProfileStats?.followers) statParts.push(`Followers: ${formatCompactCount(activeProfileStats.followers)}`);
    if (activeProfileStats?.er != null) statParts.push(`Attention: ${activeProfileStats.er}%`);
    if (daysSince !== null) statParts.push(`Last touch: ${daysSince}d ago`);
    statsLine.textContent = statParts.join(' · ');
    crmRadarCard.appendChild(statsLine);

    const actionRow = document.createElement('div');
    actionRow.className = 'odyssey-drawer-pill-row';
    actionRow.style.marginBottom = '6px';

    const warmBtn = document.createElement('button');
    warmBtn.type = 'button';
    warmBtn.className = 'ig-insights-intel-chip';
    warmBtn.textContent = '1-Click Warm-Up';
    warmBtn.addEventListener('click', async () => {
      if (typeof core.sendStatePatch === 'function') {
        await core.sendStatePatch({ op: 'mergeAccountMap', mapKey: 'lastInteractionAt', set: { [currentProfile]: Date.now() } });
      }
      warmBtn.textContent = '✓ Warmed Today';
      showInsightsToast(`Logged warm-up with @${currentProfile}`);
    });

    const watchBtn = document.createElement('button');
    watchBtn.type = 'button';
    let isSaved = savedSet.has(currentProfile);
    watchBtn.className = `ig-insights-intel-chip${isSaved ? ' good' : ''}`;
    watchBtn.textContent = isSaved ? 'Watching' :'Watchlist';
    watchBtn.addEventListener('click', async () => {
      if (typeof core.sendStatePatch === 'function') {
        const res = await core.sendStatePatchWithResult({
          op: 'toggleSavedProfile',
          username: currentProfile,
          profile: {
            username: currentProfile,
            followers: activeProfileStats?.followers ?? null,
            er: activeProfileStats?.er ?? null,
          },
        });
        isSaved = Boolean(res?.result?.saved ?? !isSaved);
      } else {
        isSaved = !isSaved;
      }
      watchBtn.classList.toggle('good', isSaved);
      watchBtn.textContent = isSaved ? 'Watching' :'Watchlist';
    });

    const tagSel = document.createElement('select');
    tagSel.className = 'ig-insights-seg-select';
    tagSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;font-size:11px;padding:2px 6px;';
    for (const tOpt of ['', 'Inner Circle', 'Client', 'Vibe', 'PR Risk', 'Unfollow']) {
      const o = document.createElement('option');
      o.value = tOpt;
      o.textContent = tOpt ? `Tag: ${tOpt}` : 'Tag: None';
      o.selected = (tagsObj[currentProfile] || '') === tOpt;
      tagSel.appendChild(o);
    }
    tagSel.addEventListener('change', async () => {
      if (typeof core.sendStatePatch === 'function') {
        await core.sendStatePatch({ op: 'setProfileTag', username: currentProfile, tag: tagSel.value });
      }
      showInsightsToast(tagSel.value ? `Tagged @${currentProfile} as ${tagSel.value}`:`Cleared tag for @${currentProfile}`);
    });

    actionRow.append(warmBtn, watchBtn, tagSel);
    crmRadarCard.appendChild(actionRow);

    // Receipt Vault
    const receiptArea = document.createElement('textarea');
    receiptArea.rows = 2;
    receiptArea.placeholder = `Receipt Vault for @${currentProfile} (context, promises, quotes)...`;
    receiptArea.value = notesObj[currentProfile] || '';
    const receiptSave = document.createElement('button');
    receiptSave.type = 'button';
    receiptSave.className = 'ig-insights-pill-btn';
    receiptSave.style.marginTop = '5px';
    receiptSave.textContent = 'Save Receipt';
    receiptSave.addEventListener('click', async () => {
      const rawNote = receiptArea.value.trim();
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const finalNote = rawNote && !rawNote.startsWith('[') ? `[${stamp}] ${rawNote}` : rawNote;
      receiptArea.value = finalNote;
      if (typeof core.sendStatePatch === 'function') {
        if (finalNote) {
          await core.sendStatePatch({ op: 'mergeAccountMap', mapKey: 'notes', set: { [currentProfile]: finalNote } });
        } else {
          await core.sendStatePatch({ op: 'mergeAccountMap', mapKey: 'notes', remove: [currentProfile] });
        }
      }
      showInsightsToast(`Receipt saved for @${currentProfile}`);
    });
    crmRadarCard.append(receiptArea, receiptSave);
  }
  drawer.appendChild(crmRadarCard);

  // 1C. Brand-vs-Creator Asymmetry Killer (Pricing + Contract BS Detector)
  const asymCard = document.createElement('div');
  asymCard.className = 'ig-insights-drawer-card';
  asymCard.dataset.drawerTab = 'xray';
  const asymTitle = document.createElement('strong');
  asymTitle.style.cssText = 'display:block;margin-bottom:6px;';
  asymTitle.textContent = 'Rate & Contract Check';
  asymCard.appendChild(asymTitle);

  const priceInputs = document.createElement('div');
  priceInputs.className = 'ig-drawer-field-grid';
  const makeLabeledInput = (labelText, inputEl) => {
    const wrap = document.createElement('label');
    wrap.className = 'ig-drawer-field';
    const lbl = document.createElement('span');
    lbl.className = 'ig-drawer-field-label';
    lbl.textContent = labelText;
    wrap.append(lbl, inputEl);
    return wrap;
  };
  const folInput = document.createElement('input');
  folInput.type = 'number';
  folInput.min = '500';
  folInput.placeholder = '15000';
  folInput.value = String(activeProfileStats?.followers || 15000);
  const viewsInput = document.createElement('input');
  viewsInput.type = 'number';
  viewsInput.min = '0';
  viewsInput.placeholder = '8000';
  viewsInput.value = '8000';
  priceInputs.append(makeLabeledInput('Followers', folInput), makeLabeledInput('Avg Views', viewsInput));
  asymCard.appendChild(priceInputs);

  let wlDays = 0;
  let exMonths = 0;
  let isPerp = false;

  const levRow = document.createElement('div');
  levRow.className = 'odyssey-drawer-pill-row';
  levRow.style.marginBottom = '6px';

  const wlSel = document.createElement('select');
  wlSel.className = 'ig-insights-seg-select';
  wlSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;font-size:11px;padding:2px 6px;';
  for (const [d, lbl] of [[0, 'Whitelist: 0d'], [30, 'Whitelist: 30d'], [90, 'Whitelist: 90d']]) {
    const o = document.createElement('option');
    o.value = String(d);
    o.textContent = lbl;
    wlSel.appendChild(o);
  }
  const exSel = document.createElement('select');
  exSel.className = 'ig-insights-seg-select';
  exSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;font-size:11px;padding:2px 6px;';
  for (const [m, lbl] of [[0, 'Exclusivity: 0m'], [3, 'Exclusivity: 3m'], [6, 'Exclusivity: 6m']]) {
    const o = document.createElement('option');
    o.value = String(m);
    o.textContent = lbl;
    exSel.appendChild(o);
  }
  const perpBtn = document.createElement('button');
  perpBtn.type = 'button';
  perpBtn.className = 'ig-insights-intel-chip';
  perpBtn.textContent = 'Perpetuity';

  const priceOut = document.createElement('div');
  priceOut.style.cssText = 'font-size:11.5px;font-weight:700;color:#6ee7b7;margin-bottom:8px;';
  const updatePricing = () => {
    wlDays = Number(wlSel.value) || 0;
    exMonths = Number(exSel.value) || 0;
    const res = typeof core.computeLeveragePricing === 'function'
      ? core.computeLeveragePricing({
          followers: Number(folInput.value) || 1000,
          er: activeProfileStats?.er || 3.5,
          avgViews: Number(viewsInput.value) || 0,
          whitelistingDays: wlDays,
          exclusivityMonths: exMonths,
          perpetual: isPerp,
        })
      : { totalAsk: 0, floorWalkAway: 0, baseReel: 0, storySet: 0 };
    priceOut.textContent = `Ask: $${res.totalAsk.toLocaleString()} · Floor: $${res.floorWalkAway.toLocaleString()} (Reel $${res.baseReel} · Story $${res.storySet})`;
  };
  folInput.addEventListener('input', updatePricing);
  viewsInput.addEventListener('input', updatePricing);
  wlSel.addEventListener('change', updatePricing);
  exSel.addEventListener('change', updatePricing);
  perpBtn.addEventListener('click', () => {
    isPerp = !isPerp;
    perpBtn.classList.toggle('good', isPerp);
    updatePricing();
  });
  const priceRow = document.createElement('div');
  priceRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;';
  priceOut.style.marginBottom = '0';
  const copyQuoteBtn = document.createElement('button');
  copyQuoteBtn.type = 'button';
  copyQuoteBtn.className = 'ig-insights-intel-chip';
  copyQuoteBtn.style.cssText = 'flex-shrink:0;white-space:nowrap;';
  copyQuoteBtn.textContent = 'Copy Quote';
  copyQuoteBtn.addEventListener('click', () => {
    const terms = [
      wlDays > 0 ? `${wlDays}d whitelisting` : '',
      exMonths > 0 ? `${exMonths}m exclusivity` : '',
      isPerp ? 'perpetuity fee included' : '',
    ].filter(Boolean).join(', ');
    const quoteText = `${priceOut.textContent}${terms ? ` · Terms: ${terms}` : ''}`;
    navigator.clipboard?.writeText(quoteText).catch(() => {});
    showInsightsToast('Quote copied to clipboard');
  });
  priceRow.append(priceOut, copyQuoteBtn);
  levRow.append(wlSel, exSel, perpBtn);
  asymCard.append(levRow, priceRow);
  updatePricing();

  // Contract & Brief BS Detector
  const contractArea = document.createElement('textarea');
  contractArea.rows = 3;
  contractArea.placeholder = 'Paste brand brief or contract clause (detects perpetuity, exclusivity, Net-60/90, unlimited revisions)...';
  const contractMeta = document.createElement('div');
  contractMeta.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-top:6px;';
  const riskBadge = document.createElement('span');
  riskBadge.className = 'odyssey-risk-badge clean';
  riskBadge.textContent = 'CLEAN';
  const multLabel = document.createElement('span');
  multLabel.style.cssText = 'font-size:11px;color:#94a3b8;';
  multLabel.textContent = 'Scope: 1.00x';
  contractMeta.append(riskBadge, multLabel);

  const clauseBox = document.createElement('div');
  clauseBox.className = 'odyssey-clause-box';
  clauseBox.textContent = 'Paste a brief above to audit predatory clauses.';

  const counterBtn = document.createElement('button');
  counterBtn.type = 'button';
  counterBtn.className = 'ig-insights-pill-btn';
  counterBtn.style.marginTop = '6px';
  counterBtn.textContent = 'Insert / Copy Counter-Offer DM';

  let lastCounterDm = '';
  const runContractAudit = () => {
    const res = typeof core.analyzeContractClauses === 'function'
      ? core.analyzeContractClauses(contractArea.value, persona)
      : { riskLevel: 'CLEAN', recommendedMultiplier: 1, summary: '', counterOfferDm: '' };
    riskBadge.className = `odyssey-risk-badge ${String(res.riskLevel || 'clean').toLowerCase()}`;
    riskBadge.textContent = res.riskLevel || 'CLEAN';
    multLabel.textContent = `Scope: ${Number(res.recommendedMultiplier || 1).toFixed(2)}x`;
    clauseBox.textContent = res.summary || 'No predatory clauses detected.';
    lastCounterDm = res.counterOfferDm || '';
  };
  contractArea.addEventListener('input', runContractAudit);
  counterBtn.addEventListener('click', () => {
    if (!lastCounterDm) runContractAudit();
    insertOrCopy(lastCounterDm, 'Counter-Offer DM');
  });
  asymCard.append(contractArea, contractMeta, clauseBox, counterBtn);
  drawer.appendChild(asymCard);

  // =========================================================================
  // TAB 2: ✍ CRAFT & LEVERAGE
  // =========================================================================

  // 2A. Anti-Slop Hook & Reach Killer Studio
  const studioCard = document.createElement('div');
  studioCard.className = 'ig-insights-drawer-card';
  studioCard.dataset.drawerTab = 'craft';
  const studioHead = document.createElement('div');
  studioHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
  const studioTitle = document.createElement('strong');
  studioTitle.textContent = 'Caption Studio';
  const gradeBadge = document.createElement('span');
  gradeBadge.className = 'odyssey-risk-badge clean';
  gradeBadge.textContent = 'Grade A';
  studioHead.append(studioTitle, gradeBadge);
  studioCard.appendChild(studioHead);

  const captionArea = document.createElement('textarea');
  captionArea.rows = 4;
  captionArea.placeholder = 'Write your hook (<125 chars) and body...';
  captionArea.value = typeof state.captionDraft === 'string' ? state.captionDraft : '';
  studioCard.appendChild(captionArea);

  const auditLine = document.createElement('div');
  auditLine.style.cssText = 'font-size:11px;color:#d4d4d8;margin-top:6px;line-height:1.4;';
  studioCard.appendChild(auditLine);

  const runCaptionAudit = () => {
    const a = typeof core.auditCaptionForReach === 'function'
      ? core.auditCaptionForReach(captionArea.value)
      : { grade: 'A', score: 100, firstLineLen: 0, slopHits: [], baitHits: [], hashtags: 0, issues: [] };
    gradeBadge.textContent = `${a.grade} (${a.score})`;
    gradeBadge.className = `odyssey-risk-badge ${a.grade === 'A' ? 'clean' : a.grade === 'B' ? 'warn' : a.grade === 'C' ? 'high' : 'critical'}`;
    const issueTxt = a.issues?.length ? ` · ${a.issues[0]}` : ' · Clean signal';
    auditLine.textContent = `Hook: ${a.firstLineLen}/125 · Slop: ${a.slopHits.length} · Bait: ${a.baitHits.length} · Tags: ${a.hashtags}${issueTxt}`;
  };
  captionArea.addEventListener('input', () => {
    runCaptionAudit();
    chrome.storage.local.get(STORAGE_KEY).then((r) => {
      const cur = r[STORAGE_KEY] || {};
      cur.captionDraft = captionArea.value;
      chrome.storage.local.set({ [STORAGE_KEY]: cur }).catch(() => {});
    }).catch(() => {});
  });
  runCaptionAudit();

  const studioBtns = document.createElement('div');
  studioBtns.className = 'odyssey-drawer-pill-row';
  studioBtns.style.marginTop = '6px';

  const stripBtn = document.createElement('button');
  stripBtn.type = 'button';
  stripBtn.className = 'ig-insights-pill-btn';
  stripBtn.textContent = 'Clean Copy';
  stripBtn.addEventListener('click', () => {
    if (typeof core.stripSlopFromCaption === 'function') {
      captionArea.value = core.stripSlopFromCaption(captionArea.value);
      runCaptionAudit();
      showInsightsToast('Stripped AI-slop phrasing');
    }
  });
  const copyCapBtn = document.createElement('button');
  copyCapBtn.type = 'button';
  copyCapBtn.className = 'ig-insights-pill-btn';
  copyCapBtn.textContent = 'Copy';
  copyCapBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(captionArea.value);
      showInsightsToast('Caption copied');
    } catch {}
  });
  const insCapBtn = document.createElement('button');
  insCapBtn.type = 'button';
  insCapBtn.className = 'ig-insights-pill-btn';
  insCapBtn.textContent = '↗ Insert';
  insCapBtn.addEventListener('click', () => insertOrCopy(captionArea.value, 'Caption'));
  studioBtns.append(stripBtn, copyCapBtn, insCapBtn);
  studioCard.appendChild(studioBtns);
  drawer.appendChild(studioCard);

  // 2B. 4-Platform Arbitrage Launcher
  const arbCard = document.createElement('div');
  arbCard.className = 'ig-insights-drawer-card';
  arbCard.dataset.drawerTab = 'craft';
  const arbHead = document.createElement('div');
  arbHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
  const arbTitle = document.createElement('strong');
  arbTitle.textContent = 'Repurpose';
  const splitBtn = document.createElement('button');
  splitBtn.type = 'button';
  splitBtn.className = 'ig-insights-intel-chip good';
  splitBtn.textContent = 'Split to 4 Platforms';
  arbHead.append(arbTitle, splitBtn);
  arbCard.appendChild(arbHead);

  const arbOut = document.createElement('div');
  arbOut.className = 'odyssey-arbitrage-out';
  arbOut.hidden = true;
  const copyArbBtn = document.createElement('button');
  copyArbBtn.type = 'button';
  copyArbBtn.className = 'ig-insights-pill-btn';
  copyArbBtn.style.marginTop = '6px';
  copyArbBtn.hidden = true;
  copyArbBtn.textContent = 'Copy All 4 Formats';
  splitBtn.addEventListener('click', () => {
    const out = typeof core.buildCrossPlatformArbitrage === 'function'
      ? core.buildCrossPlatformArbitrage(captionArea.value)
      : captionArea.value;
    arbOut.textContent = out;
    arbOut.hidden = false;
    copyArbBtn.hidden = false;
  });
  copyArbBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(arbOut.textContent || '');
      showInsightsToast('4-platform pack copied');
    } catch {}
  });
  arbCard.append(arbOut, copyArbBtn);
  drawer.appendChild(arbCard);

  // 2D. Reach Baseline & Photographer Safe-Crop Guard
  const reachCard = document.createElement('div');
  reachCard.className = 'ig-insights-drawer-card';
  reachCard.dataset.drawerTab = 'craft';
  const reachTitle = document.createElement('strong');
  reachTitle.style.cssText = 'display:block;margin-bottom:6px;';
  reachTitle.textContent = 'Reach Baseline & Safe-Crop Guard';
  const reachLine = document.createElement('div');
  reachLine.style.cssText = 'font-size:11px;color:#d4d4d8;margin-bottom:6px;';
  const histEntries = Object.values(activeAcc?.profileHistory || {}).slice(-10);
  const latestLikes = Number(activeProfileStats?.avgLikes || 0);
  const reachRes = typeof core.computeReachBaselineStatus === 'function'
    ? core.computeReachBaselineStatus(latestLikes, 0, histEntries.map((h) => ({ likes: h?.avgLikes || 0, comments: 0 })))
    : { summary: 'Open your profile to compare 30d reach baseline' };
  reachLine.textContent = reachRes.summary;
  const cropRow = document.createElement('div');
  cropRow.className = 'odyssey-drawer-pill-row';
  const cropInfo = document.createElement('div');
  cropInfo.style.cssText = 'font-size:10.5px;color:#94a3b8;margin-top:5px;';
  cropInfo.textContent = 'Safe-Crop: 4:5 (1080×1350) max feed height · 3:4 (1080×1440) grid · 1:1 center safe zone';
  for (const [cLbl, cTip] of [['4:5 Feed', '1080×1350px · Max vertical feed real estate'], ['3:4 Grid', '1080×1440px · Matches new IG vertical profile grid'], ['1:1 Safe', '1080×1080px · Keep text/faces inside center square']]) {
    const cb = document.createElement('button');
    cb.type = 'button';
    cb.className = 'ig-insights-intel-chip';
    cb.textContent = cLbl;
    cb.addEventListener('click', () => { cropInfo.textContent = cTip; });
    cropRow.appendChild(cb);
  }
  reachCard.append(reachTitle, reachLine, cropRow, cropInfo);
  drawer.appendChild(reachCard);

  // 2C. Swipe Vault & Principle Extractor
  const swipeCard = document.createElement('div');
  swipeCard.className = 'ig-insights-drawer-card';
  swipeCard.dataset.drawerTab = 'craft';
  const swipeTitle = document.createElement('strong');
  swipeTitle.style.cssText = 'display:block;margin-bottom:6px;';
  swipeTitle.textContent = 'Saved Hooks';
  swipeCard.appendChild(swipeTitle);

  const vaultItems = [
    ...(Array.isArray(activeAcc?.swipeVault) ? activeAcc.swipeVault : []).map((v) => ({
      handle: v.handle || 'creator',
      text: v.hook || '',
      audio: v.audio || '',
    })),
    ...(Array.isArray(state.swipeFile) ? state.swipeFile : []).map((s) => ({
      handle: s.author || 'saved',
      text: s.caption || s.hook || '',
      url: s.url || '',
    })),
  ].filter((x) => x.text);

  if (vaultItems.length === 0) {
    const emptySwipe = document.createElement('div');
    emptySwipe.style.cssText = 'font-size:11px;color:#94a3b8;';
    emptySwipe.textContent = 'No saved hooks yet. Save any post hook from the feed overlay to load it here.';
    swipeCard.appendChild(emptySwipe);
  } else {
    const swipeListEl = document.createElement('div');
    swipeListEl.style.cssText = 'display:flex;flex-direction:column;gap:6px;max-height:170px;overflow-y:auto;';
    for (const item of vaultItems.slice(0, 20)) {
      const row = document.createElement('div');
      row.style.cssText = 'padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:11px;';
      const meta = document.createElement('div');
      meta.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;';
      const who = document.createElement('span');
      who.style.cssText = 'color:#3dd6b5;font-weight:600;';
      who.textContent = `@${item.handle}`;
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'ig-insights-intel-chip';
      loadBtn.textContent = 'Load into Studio';
      loadBtn.addEventListener('click', () => {
        captionArea.value = item.text;
        runCaptionAudit();
        showInsightsToast('Loaded hook into Studio');
      });
      meta.append(who, loadBtn);
      const txt = document.createElement('div');
      txt.style.color = '#e4e4e7';
      txt.textContent = item.text.slice(0, 140);
      row.append(meta, txt);
      swipeListEl.appendChild(row);
    }
    swipeCard.appendChild(swipeListEl);
  }
  drawer.appendChild(swipeCard);

  // =========================================================================
  // TAB 3: 🛡 WAR ROOM
  // =========================================================================

  // 3-Step Day-1 Starter Card (shown before onboarding or when CRM/snapshots are empty)
  const hasAnyCrmOrSnap = Boolean(
    activeAcc?.snapshots?.length
    || activeAcc?.savedProfiles?.length
    || Object.keys(activeAcc?.tags || {}).length
  );
  if (!state?.odysseyPrefs?.onboardingDone || !hasAnyCrmOrSnap) {
    const starterCard = document.createElement('div');
    starterCard.className = 'ig-insights-drawer-card';
    starterCard.dataset.drawerTab = 'warroom';

    const sTitle = document.createElement('strong');
    sTitle.style.cssText = 'display:block;margin-bottom:6px;';
    sTitle.textContent = 'Day-1 Quick Start (3 Steps)';

    const sSteps = document.createElement('div');
    sSteps.style.cssText = 'font-size:11.5px;color:#d4d4d8;line-height:1.55;margin-bottom:8px;';
    sSteps.innerHTML = '1. <b>Pick your mode</b> (Calm, Creator, Student, or Armor)<br>2. <b>Clean 3 unwanted follows</b> (click ✂ or 👎 on any profile)<br>3. <b>Optional:</b> Import your Meta <code>.zip</code> for full history';

    const sActions = document.createElement('div');
    sActions.className = 'odyssey-drawer-pill-row';
    const pickModeBtn = document.createElement('button');
    pickModeBtn.type = 'button';
    pickModeBtn.className = 'ig-insights-intel-chip good';
    pickModeBtn.textContent = '1. Choose Mode';
    pickModeBtn.addEventListener('click', () => {
      drawer.remove();
      drawerOpen = false;
      maybeShowOnboardingWizard(true);
    });
    const importZipBtn = document.createElement('button');
    importZipBtn.type = 'button';
    importZipBtn.className = 'ig-insights-intel-chip';
    importZipBtn.textContent = '3. Import .zip';
    importZipBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/import' });
    });
    sActions.append(pickModeBtn, importZipBtn);
    starterCard.append(sTitle, sSteps, sActions);
    drawer.appendChild(starterCard);
  }

  // 3A. CRM Pipeline & Follow-Up Queue
  if (activeAcc) {
    const crmCard = document.createElement('div');
    crmCard.className = 'ig-insights-drawer-card';
    crmCard.dataset.drawerTab = 'warroom';

    const crmHead = document.createElement('strong');
    crmHead.style.cssText = 'display:block;margin-bottom:6px;';
    crmHead.textContent = 'Follow-Up Queue';
    crmCard.appendChild(crmHead);

    const dmReplyObj = activeAcc.dmNeedsReply || {};
    const dealsObj = activeAcc.creatorDeals || {};
    const prFlagsObj = activeAcc.prFlags || {};
    const wlSet = new Set(activeAcc.whitelist || []);
    const allUsers = Array.from(new Set([
      ...savedSet,
      ...Object.keys(tagsObj),
      ...Object.keys(notesObj),
      ...Object.keys(reqObj),
      ...Object.keys(fuObj),
      ...Object.keys(dmReplyObj),
      ...Object.keys(dealsObj),
      ...Object.keys(followedAtObj),
      ...Object.keys(prFlagsObj),
    ]));

    let activeFilter = 'All';
    const getFilteredUsers = () => {
      if (activeFilter === 'No Context') {
        return Array.from(followingSet)
          .filter((u) => followerSet.has(u))
          .filter((u) => Boolean(core.evaluateZeroContextMutual?.({
            username: u,
            isMutual: true,
            tags: tagsObj,
            notes: notesObj,
            whitelist: activeAcc.whitelist,
            dmNeedsReply: dmReplyObj,
            lastDmAt: activeAcc.lastDmAt,
            followReasons: activeAcc.followReasons,
            lastInteractionAt: lastIntObj,
            followedAt: followedAtObj,
          })?.isZeroContext));
      }
      return allUsers.filter((u) => {
        if (activeFilter === 'Watchlist') return savedSet.has(u);
        if (activeFilter === 'PR Risk') return Boolean(prFlagsObj[u]) && !wlSet.has(u);
        if (activeFilter === 'Unfollow') {
          const expired7d = followedAtObj[u] && (Date.now() - followedAtObj[u] >= 7 * 86400000) && !followerSet.has(u);
          return tagsObj[u] === 'Unfollow' || Boolean(expired7d);
        }
        if (activeFilter === 'Due') return Boolean(fuObj[u]);
        if (activeFilter === 'Clients') return tagsObj[u] === 'Client';
        if (activeFilter === 'DM') return Boolean(dmReplyObj[u]);
        return true;
      });
    };

    const queueSearch = document.createElement('input');
    queueSearch.type = 'search';
    queueSearch.className = 'ig-drawer-search';
    queueSearch.placeholder = 'Search @handle or tag...';
    queueSearch.addEventListener('input', () => renderCrmList());
    crmCard.appendChild(queueSearch);

    const filterRow = document.createElement('div');
    filterRow.className = 'ig-insights-intel-chips';
    filterRow.style.cssText = 'margin-top:0;padding-top:0;border-top:none;margin-bottom:8px;';

    const listBox = document.createElement('div');
    listBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;max-height:190px;overflow-y:auto;';

    const renderCrmList = () => {
      listBox.innerHTML = '';
      const q = (queueSearch.value || '').trim().toLowerCase().replace(/^@/, '');
      const filtered = getFilteredUsers().filter((u) => {
        if (!q) return true;
        return u.toLowerCase().includes(q) || String(tagsObj[u] || '').toLowerCase().includes(q);
      });
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'color:#94a3b8;font-size:11px;';
        empty.textContent = 'No profiles in this filter yet.';
        listBox.appendChild(empty);
        return;
      }
      for (const u of filtered.slice(0, 25)) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
        const link = document.createElement('a');
        link.href = `https://www.instagram.com/${encodeURIComponent(u)}/`;
        link.textContent = `@${u}`;
        link.style.cssText = 'color:#3dd6b5;text-decoration:none;font-weight:600;font-size:11.5px;';
        const meta = document.createElement('span');
        meta.style.cssText = 'color:#94a3b8;font-size:10.5px;';
        const parts = [];
        if (wlSet.has(u)) parts.push('');
        if (tagsObj[u]) parts.push(String(tagsObj[u]));
        if (reqObj[u]) parts.push(`${Math.max(0, Math.floor((Date.now() - reqObj[u]) / 86400000))}d`);
        if (fuObj[u]) parts.push(`${new Date(fuObj[u]).toLocaleDateString(undefined, { month:'short', day:'numeric' })}`);
        meta.textContent = parts.join(' ');
        row.append(link, meta);
        listBox.appendChild(row);
      }
    };

    for (const f of ['All', 'No Context', 'Watchlist', 'PR Risk', 'Unfollow', 'Due', 'Clients', 'DM']) {
      const fBtn = document.createElement('button');
      fBtn.type = 'button';
      fBtn.className = `ig-insights-intel-chip${f === activeFilter ? ' good' : ''}`;
      fBtn.textContent = f;
      fBtn.addEventListener('click', () => {
        activeFilter = f;
        filterRow.querySelectorAll('button').forEach((b) => b.classList.toggle('good', b.textContent === f));
        renderCrmList();
      });
      filterRow.appendChild(fBtn);
    }

    const nextQueueBtn = document.createElement('button');
    nextQueueBtn.type = 'button';
    nextQueueBtn.className = 'ig-insights-intel-chip';
    nextQueueBtn.textContent = 'Next';
    nextQueueBtn.addEventListener('click', () => {
      const list = getFilteredUsers();
      if (!list.length) return;
      const curUser = getProfileUsernameFromPath();
      const idx = curUser ? list.indexOf(curUser) : -1;
      const nextUser = list[(idx + 1) % list.length];
      window.location.href = `https://www.instagram.com/${encodeURIComponent(nextUser)}/`;
    });
    filterRow.appendChild(nextQueueBtn);

    const csvBtn = document.createElement('button');
    csvBtn.type = 'button';
    csvBtn.className = 'ig-insights-intel-chip';
    csvBtn.textContent = '⬇ CSV';
    csvBtn.addEventListener('click', () => {
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const savedMap = new Map((activeAcc.savedProfiles || []).map((p) => [p.username, p]));
      const lines = ['username,tag,followers,er_pct,note,whitelisted,profile_url'];
      for (const u of allUsers) {
        const sp = savedMap.get(u) || {};
        lines.push([
          esc(u),
          esc(tagsObj[u] || ''),
          esc(sp.followers ?? ''),
          esc(sp.er ?? ''),
          esc(notesObj[u] || ''),
          esc(wlSet.has(u) ? 'yes' : 'no'),
          esc(`https://www.instagram.com/${encodeURIComponent(u)}/`),
        ].join(','));
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ig-insights-crm-${Date.now()}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    filterRow.appendChild(csvBtn);

    crmCard.append(filterRow, listBox);
    renderCrmList();
    drawer.appendChild(crmCard);
  }

  // 3B. Quick Stealth & Reset (minimal 1-row toggles)
  const stealthCard = document.createElement('div');
  stealthCard.className = 'ig-insights-drawer-card';
  stealthCard.dataset.drawerTab = 'warroom';
  const stealthTitle = document.createElement('strong');
  stealthTitle.style.cssText = 'display:block;margin-bottom:6px;';
  stealthTitle.textContent = 'Quick Controls';
  stealthCard.appendChild(stealthTitle);

  const stealthRow = document.createElement('div');
  stealthRow.className = 'odyssey-drawer-pill-row';

  const makeStealthToggle = (prefKey, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ig-insights-intel-chip${currentPrefs[prefKey] ? ' good' : ''}`;
    b.textContent = `${label}: ${currentPrefs[prefKey] ? 'On' : 'Off'}`;
    b.addEventListener('click', async () => {
      await togglePrefKey(prefKey);
      b.classList.toggle('good', Boolean(currentPrefs[prefKey]));
      b.textContent = `${label}: ${currentPrefs[prefKey] ? 'On' : 'Off'}`;
    });
    return b;
  };

  const zapBtn = document.createElement('button');
  zapBtn.type = 'button';
  zapBtn.className = 'ig-insights-intel-chip';
  zapBtn.textContent = 'Hide Element';
  zapBtn.addEventListener('click', () => {
    drawer.remove();
    drawerOpen = false;
    startElementZapper();
  });

  const resetZapBtn = document.createElement('button');
  resetZapBtn.type = 'button';
  resetZapBtn.className = 'ig-insights-intel-chip';
  const zapCount = Array.isArray(currentPrefs.zappedSelectors) ? currentPrefs.zappedSelectors.length : 0;
  resetZapBtn.textContent = `Restore Hidden (${zapCount})`;
  resetZapBtn.addEventListener('click', async () => {
    currentPrefs.zappedSelectors = [];
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      await chrome.storage.local.set({ [STORAGE_KEY]: { ...cur, desktopPrefs: { ...(cur.desktopPrefs || {}), zappedSelectors: [] } } });
      resetZapBtn.textContent = 'Restore Hidden (0)';
      showInsightsToast('Cleared hidden elements — refresh to restore');
    } catch {}
  });

  const restoreHudBtn = document.createElement('button');
  restoreHudBtn.type = 'button';
  restoreHudBtn.className = 'ig-insights-intel-chip good';
  restoreHudBtn.textContent = '↺ Restore All HUD';
  restoreHudBtn.title = 'Restore button, clear zapped elements, and reset density to balanced';
  restoreHudBtn.addEventListener('click', () => resetOdysseyHud());
  stealthRow.appendChild(restoreHudBtn);

  let offNicheOn = Boolean(state?.odysseyPrefs?.offNicheFilter);
  const offNicheBtn = document.createElement('button');
  offNicheBtn.type = 'button';
  offNicheBtn.className = `ig-insights-intel-chip${offNicheOn ? ' good' : ''}`;
  offNicheBtn.textContent = `Off-Niche Filter: ${offNicheOn ? 'On' : 'Off'}`;
  offNicheBtn.addEventListener('click', async () => {
    offNicheOn = !offNicheOn;
    offNicheBtn.classList.toggle('good', offNicheOn);
    offNicheBtn.textContent = `Off-Niche Filter: ${offNicheOn ? 'On' : 'Off'}`;
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({ op: 'setOdysseyPrefs', prefs: { offNicheFilter: offNicheOn } });
    }
    showInsightsToast(offNicheOn ? 'Off-Niche Filter enabled' :'Off-Niche Filter disabled');
  });

  const modeWizardBtn = document.createElement('button');
  modeWizardBtn.type = 'button';
  modeWizardBtn.className = 'ig-insights-intel-chip';
  modeWizardBtn.textContent = 'Setup Guide';
  modeWizardBtn.addEventListener('click', () => {
    drawer.remove();
    drawerOpen = false;
    maybeShowOnboardingWizard(true);
  });

  const blackBoxBtn = document.createElement('button');
  blackBoxBtn.type = 'button';
  blackBoxBtn.className = 'ig-insights-intel-chip good';
  blackBoxBtn.textContent = 'Export Backup';
  blackBoxBtn.title = 'Export local CRM, Receipt Vault & Following snapshot (.json)';
  blackBoxBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const payload = JSON.stringify(res[STORAGE_KEY] || {}, null, 2);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ig-insights-backup-${todayKey}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showInsightsToast('Exported local backup');
    } catch {}
  });

  stealthRow.append(
    makeStealthToggle('cleanView', 'Clean View'),
    makeStealthToggle('zenMode', 'Hide Counts'),
    makeStealthToggle('dimNonMutuals', 'Dim Non-Mutuals'),
    offNicheBtn,
    zapBtn,
    resetZapBtn,
    modeWizardBtn,
    blackBoxBtn
  );
  stealthCard.appendChild(stealthRow);
  drawer.appendChild(stealthCard);

  // Tab switching
  const applyDrawerTab = (tabKey) => {
    drawer.dataset.activeTab = tabKey;
    for (const tb of drawerTabBtns) {
      tb.classList.toggle('active', tb.dataset.tab === tabKey);
    }
    for (const child of Array.from(drawer.children)) {
      if (!child.dataset.drawerTab) continue;
      child.hidden = child.dataset.drawerTab !== tabKey;
    }
  };
  for (const tb of drawerTabBtns) {
    tb.addEventListener('click', () => applyDrawerTab(tb.dataset.tab));
  }
  applyDrawerTab('xray');

  document.body.appendChild(drawer);
  const onDrawerKeydown = (ev) => {
    if (ev.key === 'Escape' && document.body.contains(drawer)) {
      drawer.remove();
      drawerOpen = false;
      document.removeEventListener('keydown', onDrawerKeydown);
    }
  };
  document.addEventListener('keydown', onDrawerKeydown);
}
function syncCreatorDrawerFab() {
  const existingFab = document.querySelector('.ig-insights-drawer-fab');
  if (!currentPrefs.creatorDrawer) {
    if (existingFab) existingFab.remove();
    const existingDrawer = document.querySelector('.ig-insights-drawer');
    if (existingDrawer) existingDrawer.remove();
    drawerOpen = false;
    return;
  }
  if (!existingFab && document.body) {
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'ig-insights-drawer-fab';
    fab.textContent = '';
    fab.title = 'IG Insights (⌥I / Alt+I)';
    fab.addEventListener('click', toggleCreatorDrawer);
    document.body.appendChild(fab);
  }
}

