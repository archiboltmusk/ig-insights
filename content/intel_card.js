// IG Insights — Profile Intelligence Card UI
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals from ig_enhance.js at runtime.

function buildIntelCard(username, stats, grid, intel, deltas, activeAcc, isFollower, isFollowing, onToggleGridBadges) {
  const card = document.createElement('div');
  card.className = 'ig-insights-intel-card';
  card.dataset.user = username;

  const isLockedPrivate = stats.isPrivate && grid.totalTiles === 0;
  const docCheck = evaluateDoctorCredentials(stats);
  const lastPost = activeAcc?.lastPostInfo?.[username] || profileLastPostCache.get(username) || null;
  const isWhitelistedPre = Array.isArray(activeAcc?.whitelist) && activeAcc.whitelist.includes(username);
  const followedAtTs = activeAcc?.followedAt?.[username] || null;
  const gridAltPre = grid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' ');
  const hasDmPre = Boolean(activeAcc?.lastDmAt?.[username]);
  const hasReasonPre = Boolean(activeAcc?.followReasons?.[username]);
  const curation = computeIntentionalFeedVerdict(stats, isFollower, isFollowing, lastPost, docCheck, isWhitelistedPre, gridAltPre, followedAtTs, grid, hasDmPre, hasReasonPre);
  if ((curation?.label?.startsWith('PR Risk') || curation?.label === 'Unfollow: One-Way Model') && isFollowing && !isWhitelistedPre && !activeAcc?.prFlags?.[username]) {
    safeStorageGet(STORAGE_KEY).then((res) => {
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return;
      acc.prFlags = acc.prFlags || {};
      acc.prFlags[username] = Date.now();
      acc.tags = acc.tags || {};
      if (!acc.tags[username]) acc.tags[username] = 'Unfollow';
      return chrome.storage.local.set({ [STORAGE_KEY]: cur });
    }).catch(() => {});
  }
  const followBackOdds = computeFollowBackOdds(stats, grid, lastPost, isFollower, isFollowing, docCheck, hasDmPre, activeAcc);

  const isOwnProfile = Boolean(
    document.querySelector('main header a[href*="/accounts/edit/"]')
    || /\bEdit profile\b/i.test(document.querySelector('main header')?.innerText || '')
  );
  const verdictEl = document.createElement('div');
  let verdictTone = '';
  let verdictText = '';
  const prCnt = Object.keys(activeAcc?.prFlags || {}).length;
  const unfollowTaggedCnt = Object.values(activeAcc?.tags || {}).filter((t) => t === 'Unfollow').length;
  const whitelistCnt = Array.isArray(activeAcc?.whitelist) ? activeAcc.whitelist.length : 0;
  const mutedCnt = Object.keys(activeAcc?.mutedProfiles || {}).length;
  const ownCohort = isOwnProfile ? computeFollowerCohortInsights(activeAcc) : null;
  if (isOwnProfile) {
    const latestSnapOwn = activeAcc?.snapshots?.length
      ? [...activeAcc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
      : null;
    const ownFollowingSet = new Set((latestSnapOwn?.following || []).map((u) => u.username));
    const inboundFanCount = (latestSnapOwn?.followers || []).filter((u) => !ownFollowingSet.has(u.username)).length;
    const followingPrCount = (latestSnapOwn?.following || []).filter((u) => knownPrRiskUsers.has(u.username)).length;
    const prSelfScore = Math.max(5, Math.min(99, Math.round(75 + Math.min(15, (stats.ratio || 1) * 10) + Math.min(5, whitelistCnt) - Math.min(35, followingPrCount * 8 + prCnt * 2) - Math.min(15, unfollowTaggedCnt))));
    const drift = window.__odysseyCore?.computeSnapshotDrift?.({
      headerFollowers: stats.followers,
      headerFollowing: stats.following,
      snapshotFollowers: (latestSnapOwn?.followers || []).length,
      snapshotFollowing: (latestSnapOwn?.following || []).length,
    });
    const driftPart = drift?.hasDrift
      ? `· Drift (${drift.followersDelta !== null && Math.abs(drift.followersDelta) >= 3 ? `${drift.followersDelta > 0 ? '+' :''}${drift.followersDelta} fol`:''}${drift.followersDelta !== null && Math.abs(drift.followersDelta) >= 3 && drift.followingDelta !== null && Math.abs(drift.followingDelta) >= 3 ? ' / ' :''}${drift.followingDelta !== null && Math.abs(drift.followingDelta) >= 3 ? `${drift.followingDelta > 0 ? '+' :''}${drift.followingDelta} fg`:''})`
      : '';
    verdictTone = followingPrCount > 0 || prCnt > 0 || drift?.hasDrift ? 'warn' : 'good';
    verdictText = `Authority & PR Audit: ${prSelfScore}/100 · ${followingPrCount} PR in Following · ${inboundFanCount} Inbound Fans · ${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x`:''}${driftPart}`;

    // Continuous passive own-profile monitoring (serialized via background queue)
    const pinnedOwn = grid.tileEntries.filter((e) => e.isPinned).length;
    const reelsOwnPct = grid.totalTiles > 0 ? Math.round((grid.reels / grid.totalTiles) * 100) : null;
    const prevOwn = activeAcc?.ownMonitor || null;
    const ownChanged = !prevOwn
      || prevOwn.followers !== stats.followers
      || prevOwn.following !== stats.following
      || prevOwn.posts !== stats.posts
      || (Date.now() - (prevOwn.updatedAt || 0) > 10 * 60 * 1000);
    if (ownChanged && stats.followers !== null) {
      window.__odysseyCore?.sendStatePatch?.({
        platform: 'instagram',
        ownMonitor: {
          followers: stats.followers,
          following: stats.following,
          posts: stats.posts,
          ratio: stats.ratio,
          engagementRate: grid.engagementRate,
          medianER: grid.medianER,
          reelsPct: reelsOwnPct,
          pinnedCount: pinnedOwn,
        },
        lastMonitoredAt: Date.now(),
      }).catch(() => {});
    }
  } else if (isLockedPrivate) {
    verdictTone = intel.rec?.tone || '';
    verdictText = `Private profile · ${intel.rec?.reason || intel.archetype}`;
  } else if (curation?.tone === 'warn') {
    verdictTone = 'warn';
    const isManualPr = Boolean(activeAcc?.prFlags?.[username] && !isWhitelistedPre);
    verdictText = (isManualPr && !curation.label.startsWith('PR Risk'))
      ? `PR Risk · ${curation.label} · ${curation.reason}`
      : `${curation.label} · ${curation.reason}`;
  } else if (curation?.label?.startsWith('PR Review') || activeAcc?.prReviewFlags?.[username] || activeAcc?.tags?.[username] === 'PR Review') {
    verdictTone = 'warn';
    verdictText = curation?.label?.startsWith('PR Review')
      ? `${curation.label} · ${curation.reason}`
      :`PR Review · Flagged (${activeAcc?.prReviewFlags?.[username]?.source || 'Grid'})`;
  } else if (grid.engagementTier?.tone === 'warn') {
    verdictTone = 'warn';
    verdictText = `Low Engagement: ${formatCompactCount(stats.followers)} followers vs ${formatCompactCount(grid.avgLikes)} avg likes${grid.spikeDriven ? ' · Spike-driven' :''}`;
  } else if (grid.engagementTier?.tone === 'good') {
    if (grid.sampledLikesCount >= 3) {
      verdictTone = 'good';
      const erHeadline = (grid.spikeDriven && grid.medianER !== null)
        ? `~${grid.medianER.toFixed(1)}% typical ER (Spike-driven)`
        : `${grid.engagementRate.toFixed(1)}% ER · Consistent`;
      verdictText = `Strong Creator: ${erHeadline} · ${intel.archetype}`;
    } else {
      verdictText = `Partial Sample (${grid.sampledLikesCount} post${grid.sampledLikesCount === 1 ? '' :'s'}) · Click Rescan for full ER`;
    }
  } else {
    verdictText = `${intel.archetype} · ${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x ratio` : 'Profile Intel'}${stats.collabSignals ? ' · Collab open' : ''}`;
  }
  const odyPrefs = cachedState?.odysseyPrefs || {};
  if (odyPrefs.jargonFree !== false && window.__odysseyCore?.stripJargon) {
    verdictText = window.__odysseyCore.stripJargon(verdictText);
  }
  verdictEl.className = `ig-insights-intel-verdict${verdictTone ? ` ${verdictTone}` : ''}`;
  verdictEl.textContent = verdictText;
  card.appendChild(verdictEl);

  if (!isOwnProfile && odyPrefs.signalFirewall !== false && window.__odysseyCore?.evaluateSignalValue) {
    const sigRes = window.__odysseyCore.evaluateSignalValue({
      username,
      bioText: `${stats.bioText || ''} ${document.querySelector('main header')?.innerText || ''}`,
      externalLinks: stats.externalLinks || [],
      allowlist: [...(activeAcc?.whitelist || []), ...(odyPrefs.signalAllowlist || [])],
      blocklist: odyPrefs.signalBlocklist || [],
      cachedVerdict: cachedState?.signalCache?.[username] || null,
      offNicheFilter: Boolean(odyPrefs.offNicheFilter),
      nicheKeywords: odyPrefs.nicheKeywords || [],
    });
    const applyProfileSignalVeil = (verdictObj) => {
      if (!verdictObj?.blocked || card.querySelector('.odyssey-signal-veil')) return;
      const veil = document.createElement('div');
      veil.className = 'odyssey-signal-veil';
      const msg = document.createElement('span');
      const persona = odyPrefs.truthPersona || 'eddie';
      const truthLine = window.__odysseyCore?.deliverBrutalTruth?.('celebrity_noise', persona, { handle: username }) || verdictObj.reason;
      msg.textContent = `${truthLine}`;
      const acts = document.createElement('div');
      acts.style.cssText = 'display:flex;gap:6px;flex-shrink:0;';
      const showBtn = document.createElement('button');
      showBtn.type = 'button';
      showBtn.className = 'odyssey-tactical-btn';
      showBtn.textContent = 'Show';
      const allowBtn = document.createElement('button');
      allowBtn.type = 'button';
      allowBtn.className = 'odyssey-tactical-btn';
      allowBtn.textContent = 'Allowlist';
      const gridRoot = document.querySelector('main article') || document.querySelector('main div[role="tablist"]')?.parentElement?.nextElementSibling;
      if (gridRoot && !sessionStorage.getItem(`odyssey_sig_allow_${username}`)) {
        gridRoot.style.filter = 'blur(18px) grayscale(1)';
        gridRoot.style.opacity = '0.18';
      }
      showBtn.addEventListener('click', () => {
        sessionStorage.setItem(`odyssey_sig_allow_${username}`, '1');
        if (gridRoot) { gridRoot.style.filter = ''; gridRoot.style.opacity = ''; }
        veil.remove();
      });
      allowBtn.addEventListener('click', async () => {
        const nextAllow = Array.from(new Set([...(odyPrefs.signalAllowlist || []), username]));
        await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { signalAllowlist: nextAllow } });
        if (gridRoot) { gridRoot.style.filter = ''; gridRoot.style.opacity = ''; }
        veil.remove();
        showInsightsToast(`✓ Allowlisted @${username}`);
      });
      acts.append(showBtn, allowBtn);
      veil.append(msg, acts);
      card.prepend(veil);
    };
    if (sigRes.blocked) {
      applyProfileSignalVeil(sigRes);
    } else if ((odyPrefs.tmdbApiKey || odyPrefs.customDirectoryUrl) && !cachedState?.signalCache?.[username]) {
      window.__odysseyCore?.safeSendMessage?.({
        type: 'ODYSSEY_CHECK_SIGNAL',
        query: username,
        displayName: stats.displayName || username,
      })?.then((resp) => {
        if (resp?.ok && resp.verdict?.blocked) applyProfileSignalVeil(resp.verdict);
      })?.catch?.(() => {});
    }
  }

  const tabBar = document.createElement('div');
  tabBar.className = 'ig-insights-intel-tabs';
  const tabDefs = [
    ['overview', 'Overview'],
    ['brand', 'Brand / Deals'],
    ['social', 'Social / Vibe'],
  ];
  const tabBtns = [];

  const gridBox = document.createElement('div');
  gridBox.className = 'ig-insights-intel-grid';

  const addMetric = (label, value, tone = '', tab = 'overview', tooltip = '') => {
    const item = document.createElement('div');
    item.className = 'ig-insights-intel-metric';
    item.dataset.tab = tab;
    if (tooltip) item.title = tooltip;
    const k = document.createElement('span');
    k.className = 'ig-insights-intel-k';
    k.textContent = label;
    const v = document.createElement('span');
    v.className = `ig-insights-intel-v${tone ? ` ${tone}` : ''}`;
    if (value instanceof Node) {
      v.appendChild(value);
    } else {
      v.textContent = value;
    }
    item.append(k, v);
    gridBox.appendChild(item);
  };

  if (isOwnProfile) {
    const latestSnapOwn = activeAcc?.snapshots?.length
      ? [...activeAcc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
      : null;
    const ownFollowingSet = new Set((latestSnapOwn?.following || []).map((u) => u.username));
    const inboundFanCount = (latestSnapOwn?.followers || []).filter((u) => !ownFollowingSet.has(u.username)).length;
    const followingPrCount = (latestSnapOwn?.following || []).filter((u) => knownPrRiskUsers.has(u.username)).length;
    const pinnedCount = grid.tileEntries.filter((e) => e.isPinned).length;
    addMetric('Following Hygiene', followingPrCount === 0 ? '✓ 0 PR Risk' :`${followingPrCount} PR Risk`, followingPrCount === 0 ? 'good' :'warn', 'overview', 'PR Risk accounts currently in your public Following list');
    addMetric('Inbound Fans', `${inboundFanCount} following you`, inboundFanCount > 0 ? 'good' : '', 'overview', 'Accounts following you that you do not follow back');
    addMetric('Pinned 3 Pillars', `${pinnedCount}/3 pinned`, pinnedCount >= 3 ? 'good' : '', 'overview', 'Pin your top 3 status, craft, and portrait posts');
  }

  if (isLockedPrivate) {
    addMetric('Privacy', 'Private Account');
    addMetric('Posts', stats.posts !== null ? formatCompactCount(stats.posts) : '—');
    addMetric(
      'Follower Ratio',
      stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—',
      stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500 ? 'warn' : ''
    );
    const displayArchetype = (intel.archetype === 'Brand / Business' && (curation?.tone === 'warn' || curation?.label?.startsWith('PR Review')))
      ? 'Personal Glamour'
      : intel.archetype;
    addMetric('Archetype', displayArchetype);
    addMetric('Request Outlook', intel.rec?.label || '—', intel.rec?.tone || '');
    addMetric('Mutuals', stats.hasMutuals ? '✓ Shared mutuals' : 'None visible', stats.hasMutuals ? 'good' : '');
  } else {
    addMetric(
      'Engagement',
      (grid.spikeDriven && grid.medianER !== null)
        ? `~${grid.medianER.toFixed(1)}% typical (mean ${grid.engagementRate.toFixed(1)}%)`
        : grid.engagementTier
          ? grid.engagementTier.label
          : grid.hiddenLikes
            ? 'Hidden Likes'
            : 'Hover post to sample',
      (grid.spikeDriven && grid.medianER !== null && grid.medianER < 1) ? 'warn' : (grid.engagementTier?.tone || '')
    );
    const clPct = (grid.avgLikes && grid.avgLikes > 0 && grid.avgComments !== null)
      ? (grid.avgComments / grid.avgLikes) * 100
      : null;
    const clNote = clPct !== null ? ` · ${clPct.toFixed(1)}% C/L` : '';
    const clTone = clPct !== null ? (clPct >= 3 ? 'good' : clPct < 0.8 && grid.avgLikes >= 300 ? 'warn' : '') : '';
    addMetric(
      (grid.spikeDriven && grid.medianLikes !== null) ? 'Typical Likes / Comments' : 'Avg Likes / Comments',
      (grid.spikeDriven && grid.medianLikes !== null)
        ? `${formatCompactCount(grid.medianLikes)} / ${formatCompactCount(grid.avgComments ?? 0)} (mean ${formatCompactCount(grid.avgLikes)})${clNote}`
        : grid.avgLikes !== null
          ? `${formatCompactCount(grid.avgLikes)} / ${formatCompactCount(grid.avgComments ?? 0)}${clNote}`
          : '—',
      clTone,
      'overview',
      clPct !== null ? `Comment-to-Like depth: ${clPct.toFixed(1)}% (>=3% = engaged community)` : ''
    );
    if (grid.pinnedER !== null && grid.recentER !== null) {
      const pinSkew = grid.recentER > 0 && grid.pinnedER / grid.recentER >= 1.5;
      addMetric(
        'Pinned vs Recent',
        `${grid.pinnedER.toFixed(1)}% vs ${grid.recentER.toFixed(1)}%`,
        pinSkew ? 'warn' : 'good',
        'overview',
        'Average ER on pinned posts vs unpinned recent posts'
      );
    }
    addMetric(
      'Follower Ratio',
      stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—',
      stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500 ? 'warn' : ''
    );
    const displayArchetype = (intel.archetype === 'Brand / Business' && (curation?.tone === 'warn' || curation?.label?.startsWith('PR Review')))
      ? 'Personal Glamour'
      : intel.archetype;
    addMetric('Archetype', displayArchetype);

    if (grid.totalTiles > 0) {
      const rPct = Math.round((grid.reels / grid.totalTiles) * 100);
      const cPct = Math.round((grid.carousels / grid.totalTiles) * 100);
      const pPct = Math.max(0, 100 - rPct - cPct);
      const mixWrap = document.createElement('div');
      const mixBar = document.createElement('div');
      mixBar.className = 'ig-insights-mix-bar';
      for (const [cls, pct] of [['reels', rPct], ['car', cPct], ['img', pPct]]) {
        if (pct <= 0) continue;
        const seg = document.createElement('span');
        seg.className = `ig-insights-mix-seg ${cls}`;
        seg.style.width = `${pct}%`;
        mixBar.appendChild(seg);
      }
      const mixLegend = document.createElement('span');
      mixLegend.className = 'ig-insights-mix-legend';
      mixLegend.textContent = `R ${rPct}% · C ${cPct}% · I ${pPct}%`;
      mixWrap.append(mixBar, mixLegend);
      addMetric('Content Mix', mixWrap, '', 'overview', `${rPct}% Reels · ${cPct}% Carousels · ${pPct}% Images`);
    }

    addMetric(
      'Consistency',
      grid.sampledLikesCount >= 3
        ? (grid.spikeDriven ? 'Spike-Driven' :'✓ Consistent')
        : 'Need ≥3 posts',
      grid.spikeDriven ? 'warn' : grid.sampledLikesCount >= 3 ? 'good' : ''
    );

    const roiParts = [];
    if (grid.formatRoi?.reelsER !== null) roiParts.push(`Reels ${grid.formatRoi.reelsER.toFixed(1)}%`);
    if (grid.formatRoi?.carouselsER !== null) roiParts.push(`Car ${grid.formatRoi.carouselsER.toFixed(1)}%`);
    if (grid.formatRoi?.photosER !== null) roiParts.push(`Img ${grid.formatRoi.photosER.toFixed(1)}%`);
    if (roiParts.length > 0) {
      addMetric('Format ROI', roiParts.join(' · '), '', 'brand');
      const rankedFormats = [
        ['Reels', grid.formatRoi?.reelsER],
        ['Carousels', grid.formatRoi?.carouselsER],
        ['Photos', grid.formatRoi?.photosER],
      ].filter(([, v]) => v !== null && v > 0).sort((a, b) => b[1] - a[1]);
      if (rankedFormats.length >= 2) {
        const [winName, winVal] = rankedFormats[0];
        const [lowName, lowVal] = rankedFormats[rankedFormats.length - 1];
        const mult = (winVal / lowVal).toFixed(1);
        if (Number(mult) >= 1.2) {
          addMetric('Format Winner', `${winName} (${mult}x vs ${lowName})`, 'good', 'brand');
        }
      }
    }

    // Brand Collab Audit: Creator Trust Score & Fair Post Value
    let trust = 70;
    if (grid.engagementRate !== null) {
      if (grid.engagementRate >= 4) trust += 20;
      else if (grid.engagementRate >= 1) trust += 10;
      else if (grid.engagementRate < 0.5) trust -= 35;
    }
    if (grid.spikeDriven) trust -= 15;
    if (stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500) trust -= 25;
    if (stats.email || stats.collabSignals) trust += 5;
    const hasPrRiskFlag = Boolean(
      (activeAcc?.prFlags?.[username] && !isWhitelistedPre) ||
      activeAcc?.tags?.[username] === 'PR Risk' ||
      (curation?.label && curation.label.startsWith('PR Risk'))
    );
    if (hasPrRiskFlag) trust = Math.min(trust, 40);
    trust = Math.max(5, Math.min(99, trust));
    addMetric('Brand Trust (Est.)', hasPrRiskFlag ? `${trust}/100 · Flagged` : `${trust}/100`, hasPrRiskFlag || trust < 45 ? 'warn' : trust >= 75 ? 'good' : '', 'brand');

    // HypeAuditor-style Audience Authenticity Score (0-100)
    const commentDepthVal = (grid.avgComments !== null && grid.avgLikes) ? (grid.avgComments / Math.max(1, grid.avgLikes)) * 100 : 0;
    let authScore = 78;
    if (grid.spikeDriven) authScore -= 18;
    else if (grid.engagementRate !== null && grid.engagementRate > 0) authScore += 8;
    if (commentDepthVal >= 2.5) authScore += 10;
    else if (commentDepthVal > 0 && commentDepthVal < 0.6) authScore -= 14;
    if (stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500) authScore -= 16;
    else authScore += 4;
    authScore = Math.max(10, Math.min(99, Math.round(authScore)));
    const authTier = authScore >= 85 ? 'Organic' : authScore >= 65 ? 'Healthy' : 'Review';
    addMetric('Audience Auth (Est.)', `${authScore}/100 (${authTier})`, authScore >= 85 ? 'good' : authScore < 65 ? 'warn' : '', 'brand');

    if (grid.avgLikes !== null) {
      const rateBaseLikes = (grid.spikeDriven && grid.medianLikes !== null) ? grid.medianLikes : grid.avgLikes;
      const bioLower = (stats.bioText || '').toLowerCase();
      const nicheMult = /\b(finance|invest|crypto|saas|tech|ai|business|startup|real estate|doctor|ca|law)\b/i.test(bioLower)
        ? 1.8
        : /\b(beauty|skincare|makeup|fitness|nutrition|fashion|coach)\b/i.test(bioLower)
          ? 1.3
          : 1.0;
      const lowRate = Math.max(15, Math.round(rateBaseLikes * 0.08 * nicheMult));
      const highRate = Math.max(lowRate + 20, Math.round(rateBaseLikes * 0.18 * nicheMult));
      const typNote = grid.spikeDriven && grid.medianLikes !== null ? 'typical · ' : '';
      const curCode = ['USD', 'INR', 'EUR', 'GBP'].includes(currentPrefs.currency) ? currentPrefs.currency : 'USD';
      const curSym = curCode === 'EUR' ? '€' : curCode === 'GBP' ? '£' : curCode === 'INR' ? '₹' : '$';
      const curMult = curCode === 'INR' ? 84 : curCode === 'EUR' ? 0.92 : curCode === 'GBP' ? 0.79 : 1;
      addMetric('Post Value (Est.)', `${curSym}${formatCompactCount(Math.round(lowRate * curMult))}–${curSym}${formatCompactCount(Math.round(highRate * curMult))}${(typNote || nicheMult > 1) ? ` (${typNote}${nicheMult}x)` : ''}`, '', 'brand');

      if (curCode === 'INR') {
        const inrLow = Math.max(1500, Math.round((rateBaseLikes * 6.5 * nicheMult) / 500) * 500);
        const inrHigh = Math.max(inrLow + 1500, Math.round((rateBaseLikes * 14 * nicheMult) / 500) * 500);
        const adRights = Math.round(inrHigh * 1.5);
        const rateLabel = grid.reels === 0
          ? (grid.carousels > grid.photos ? 'INR Carousel Rate' : 'INR Post Rate')
          : 'INR Reel Rate';
        addMetric(rateLabel, `₹${formatCompactCount(inrLow)}–₹${formatCompactCount(inrHigh)} (Ad: ₹${formatCompactCount(adRights)})`, '', 'brand');
      }
    }

    if (grid.engagementRate !== null && grid.engagementRate >= 10 && !stats.email && stats.externalLinks.length === 0 && grid.reels === 0) {
      addMetric('Brand Fit', 'Visual/Aesthetic — test affiliate first', 'warn', 'brand');
    }

    const cq = activeAcc?.commentQuality?.[username] || profileCommentQuality.get(username);
    if (cq) {
      addMetric('Comment Quality', `${cq.realPct}% Real · ${cq.leadCount} Leads`, cq.realPct >= 55 ? 'good' : 'warn', 'brand');
    }

    if (grid.momentum) {
      const recentLikes = grid.tileEntries.filter((e) => !e.isPinned && e.likes !== null).slice(0, 10).map((e) => e.likes).reverse();
      if (recentLikes.length >= 3) {
        const maxSpark = Math.max(...recentLikes, 1);
        const mWrap = document.createElement('span');
        mWrap.className = 'ig-insights-momentum-row';
        const mText = document.createElement('span');
        mText.textContent = grid.momentum.label;
        const spark = document.createElement('span');
        spark.className = 'ig-insights-sparkline';
        for (const lk of recentLikes) {
          const barEl = document.createElement('span');
          barEl.className = `ig-insights-spark-bar${grid.avgLikes && lk >= grid.avgLikes ? ' high' : ''}`;
          barEl.style.height = `${Math.max(3, Math.round((lk / maxSpark) * 13))}px`;
          spark.appendChild(barEl);
        }
        mWrap.append(mText, spark);
        addMetric('Momentum', mWrap, grid.momentum.tone, 'overview', 'Recent posts trend (oldest → newest)');
      } else {
        addMetric('Momentum', grid.momentum.label, grid.momentum.tone);
      }
    }
    if (grid.comebackTip) {
      addMetric('Comeback Fix', grid.comebackTip);
    } else if (grid.totalTiles >= 6 && grid.reels === 0) {
      addMetric('Discovery Tip', '0% Reels — add Reels for non-follower reach');
    }
    if (grid.adPostCount >= 3) {
      addMetric('Ad Density', `High (${grid.adPostCount} ads)`, 'warn', 'brand');
    }
  }

  const retention = computeSnapshotRetention(username, activeAcc?.snapshots);
  if (retention) {
    addMetric('Retention', retention.label, retention.tone);
  }
  const followingSince = isFollowing ? computeFollowingSince(username, activeAcc?.snapshots) : null;
  const followReason = activeAcc?.followReasons?.[username] || '';
  if (followingSince || followReason) {
    const parts = [];
    if (followingSince) parts.push(followingSince.label);
    if (followReason) parts.push(followReason);
    const exactFollowedTs = activeAcc?.followedAt?.[username] || null;
    const exactDateTip = exactFollowedTs ? `Exact: ${new Date(exactFollowedTs).toLocaleString()}` : 'First seen in your Following snapshots';
    addMetric('Following Since', parts.join(' · '), followReason ? 'good' : '', 'overview', followReason ? `Follow reason: ${followReason} · ${exactDateTip}` : exactDateTip);

    const warmSignal = stats.hasMutuals ? 'Shared Mutuals (Warm)' : (activeAcc?.dossiers?.[username]?.schoolWork ? `Local: ${activeAcc.dossiers[username].schoolWork}` : 'Cold (Meet IRL first)');
    addMetric('Warm Circle', warmSignal, stats.hasMutuals ? 'good' : '', 'social');
  }

  // Topic & Niche Keywords Extractor
  const altTexts = grid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' ');
  const cleanUserAlpha = username.replace(/[^a-z]/g, '');
  const displayTokens = (stats.displayName || '').toLowerCase().match(/[a-z]{3,20}/g) || [];
  const stopWords = new Set(['photo', 'image', 'shared', 'with', 'from', 'that', 'this', 'your', 'have', 'more', 'about', 'there', 'their', 'which', 'would', 'when', 'what', 'been', 'will', 'into', 'just', 'like', 'some', 'people', 'text', 'says', 'person', 'standing', 'smiling', 'wearing', 'indoors', 'outdoors', 'instagram', 'facebook', 'youtube', 'threads', 'twitter', 'linkedin', 'linktr', 'whatsapp', 'gmail', 'https', 'http', 'note', 'notes', 'post', 'posts', 'reel', 'reels', 'followers', 'following', 'trending', 'tagging', 'message', 'shoots', 'model', 'video', 'audio', 'sent', 'follow', 'back', 'crying', 'worst', 'devil', 'explore', 'viral', 'foryou', 'foryoupage', 'instagood', 'instadaily', 'reelsindia', username, cleanUserAlpha, ...displayTokens]);
  const topicCounts = new Map();
  for (const rawW of `${stats.bioText || ''} ${altTexts}`.toLowerCase().match(/[a-z]{4,18}/g) || []) {
    if (stopWords.has(rawW) || /^fyp/.test(rawW) || /(.)\1{3,}/.test(rawW) || (cleanUserAlpha.length >= 4 && cleanUserAlpha.includes(rawW))) continue;
    topicCounts.set(rawW, (topicCounts.get(rawW) || 0) + 1);
  }
  const topTopics = Array.from(topicCounts.entries())
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([w]) => w);
  if (topTopics.length > 0) {
    addMetric('Top Topics', topTopics.join(' · '));
  }

  let creatorPot = null;
  if (!isLockedPrivate) {
    creatorPot = computeCreatorPotential(stats, grid, lastPost, docCheck, topTopics, altTexts);
    addMetric(
      'Potential (Est.)',
      creatorPot.label,
      creatorPot.tone,
      'brand',
      `Psych ${creatorPot.psych}/20 · Behav ${creatorPot.behav}/20 · Setup ${creatorPot.setup}/20 · Qual ${creatorPot.qual}/20 · Script ${creatorPot.script}/20`
    );
    addMetric('Content Factors', 'Hover for split', '', 'brand', `Psychology · Behaviour · Setup · Quality · Scripting (${creatorPot.splitText})`);
    addMetric('#1 Growth Unlock', creatorPot.unlock, '', 'brand');
    const bmPot = cachedState?.benchmarkProfile?.potential;
    if (bmPot && cachedState?.benchmarkProfile?.username !== username) {
      const diff = creatorPot.score - bmPot.score;
      const gaps = [
        ['Psych', creatorPot.psych - bmPot.psych],
        ['Behav', creatorPot.behav - bmPot.behav],
        ['Setup', creatorPot.setup - bmPot.setup],
        ['Qual', creatorPot.qual - bmPot.qual],
        ['Script', creatorPot.script - bmPot.script],
      ].sort((a, b) => a[1] - b[1]);
      addMetric(
        `vs @${cachedState.benchmarkProfile.username}`,
        `${diff >= 0 ? `+${diff}` : diff} pts (${gaps[0][0]} ${gaps[0][1] >= 0 ? `+${gaps[0][1]}` : gaps[0][1]})`,
        diff >= 0 ? 'good' : 'warn',
        'brand'
      );
    }
  }

  const vibeSignals = extractDatingVibeSignals(stats, grid, isFollower, isFollowing, topTopics);
  if (vibeSignals.vibes.length > 0) {
    const vibeList = document.createElement('div');
    vibeList.className = 'ig-insights-vibe-list';
    for (const vTag of vibeSignals.vibes) {
      const pill = document.createElement('span');
      pill.className = 'ig-insights-vibe-pill';
      pill.textContent = vTag;
      vibeList.appendChild(pill);
    }
    addMetric('Vibe Tags', vibeList, '', 'social');
  }
  addMetric('Reply Odds', vibeSignals.replyOdds, vibeSignals.replyTone, 'social');
  addMetric('Follow-Back Odds', followBackOdds.label, followBackOdds.tone, 'social', followBackOdds.warmUpTip || '');
  if (!isFollower) {
    addMetric('Follow-Back Odds', followBackOdds.label, followBackOdds.tone, 'overview', followBackOdds.warmUpTip || '');
  }
  if (followBackOdds.warmUpTip) {
    addMetric('Warm-Up Tip', followBackOdds.warmUpTip, '', 'social');
  }
  const lastDmTs = activeAcc?.lastDmAt?.[username] || null;
  if (lastDmTs) {
    const dmDays = Math.max(0, Math.floor((Date.now() - lastDmTs) / 86400000));
    addMetric('Last DM', dmDays === 0 ? 'Today' :`${dmDays}d ago`, dmDays <= 14 ? 'good' :'', 'social');
  } else if (isFollowing && !isFollower && !followReason && !isWhitelistedPre) {
    addMetric('Memory / DMs', 'Forgotten (0 DMs · No Why)', 'warn', 'overview', 'No saved Why? reason and 0 DMs in your local history.');
  }

  const regionalLabel = extractRegionalSignals(stats, altTexts);
  if (regionalLabel) {
    addMetric('Region / Lang', regionalLabel, '', 'overview');
  }

  const bioClues = extractPublicBioClues(stats);
  if (bioClues.education) addMetric('Education', `${bioClues.education}`, '', 'social');
  if (bioClues.ageHint) addMetric('Age / Zodiac', bioClues.ageHint, '', 'social');
  if (bioClues.managedBy) {
    addMetric('Account Mgr', `${bioClues.managedBy}`, 'warn', 'overview', 'Bio states this account is managed by another handle');
    addMetric('Account Mgr', `${bioClues.managedBy}`, 'warn', 'social');
  }
  if (bioClues.bioStatus) addMetric('Bio Status', bioClues.bioStatus, '', 'social');

  const dossier = activeAcc?.dossiers?.[username] || null;
  if (dossier) {
    if (dossier.schoolWork) addMetric('College / Work', `${dossier.schoolWork}`, 'good', 'social');
    if (dossier.birthday) addMetric('Birthday / Age', `${dossier.birthday}`, '', 'social');
    if (dossier.relationship) addMetric('Status (Saved)', dossier.relationship, '', 'social');
    if (dossier.likesDislikes) addMetric('Likes / Dislikes', dossier.likesDislikes, '', 'social');
  }

  const localDocStatus = activeAcc?.verifiedDocs?.[username] || '';
  if (docCheck) {
    const docVal = localDocStatus === 'verified'
      ? '✓ Authenticated Dr (Local)'
      : localDocStatus === 'suspect'
        ? 'Marked Suspect'
        : docCheck.label;
    const docTone = localDocStatus === 'verified' ? 'good' : localDocStatus === 'suspect' ? 'warn' : docCheck.tone;
    addMetric('Medical Creds', docVal, docTone, 'social');
  }

  if (lastPost && Number.isFinite(lastPost.daysSincePost)) {
    const d = lastPost.daysSincePost;
    if (d >= 365) {
      addMetric('Last Post', `${Math.floor(d / 30)}mo ago (>1yr)`, 'warn');
    } else if (d >= 90) {
      addMetric('Last Post', `⏸ ${Math.floor(d / 30)}mo ago`, 'warn');
    } else {
      addMetric('Last Post', `${d}d ago`, 'good');
    }
  }

  if (curation) {
    const cPill = document.createElement('span');
    cPill.className = `ig-insights-status-pill${curation.tone ? ` ${curation.tone}` : ''}`;
    cPill.textContent = curation.label.replace(/\s*\([^)]+\)/, '');
    addMetric('Feed Curation', cPill, curation.tone, 'overview', `${curation.label} — ${curation.reason}`);
  }
  const prReasonObj = !isWhitelistedPre ? detectPrRiskSignals(stats, gridAltPre, grid) : null;
  if (prReasonObj?.isPrRisk || prReasonObj?.isPrReview) {
    addMetric('PR Trigger', prReasonObj.reason, 'warn', 'overview');
  }
  if (isOwnProfile) {
    addMetric('Circle Hygiene', `${whitelistCnt} Safe · ${mutedCnt} Muted · ${unfollowTaggedCnt} Cut`, prCnt > 0 ? 'warn' : 'good', 'overview', 'Your local Following-list hygiene');
    if (ownCohort) {
      addMetric('Follower DNA', `Back ${ownCohort.avgRatioBack}x vs Cut ${ownCohort.avgRatioNotBack}x (${ownCohort.followBackRate}%)`, ownCohort.followBackRate >= 50 ? 'good' : '', 'overview', `Based on ${ownCohort.totalSampled} visited profiles in your Following/Followers`);
    }
    if (cachedState?.paPrefs?.autoShowOwnProfilePa !== false) {
      const paTip = prCnt > 0 || unfollowTaggedCnt > 0
        ? `Clean ${prCnt + unfollowTaggedCnt} flagged/PR follow(s) to lift ratio`
        : grid.totalTiles > 0 && (grid.reels / grid.totalTiles) < 0.25
          ? 'Ship a 3-sec hook Reel to boost non-follower reach'
          :'Reply to early comments & new followers within 24h';
      addMetric('Personal PA', paTip, prCnt > 0 ? 'warn' :'good', 'overview', 'Open Personal PA Briefing in Dashboard for full PR & Growth plan');
    }
  }

  card.appendChild(tabBar);
  card.appendChild(gridBox);

  // Quick-Extractor & Delta Row
  const chipsRow = document.createElement('div');
  chipsRow.className = 'ig-insights-intel-chips';

  if (stats.email) {
    const emailBtn = document.createElement('button');
    emailBtn.type = 'button';
    emailBtn.className = 'ig-insights-intel-chip';
    emailBtn.textContent = `${stats.email}`;
    emailBtn.title = 'Copy email from bio';
    emailBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(stats.email);
        emailBtn.textContent = '✓ Email copied';
        setTimeout(() => { emailBtn.textContent = `${stats.email}`; }, 1200);
      } catch {}
    });
    chipsRow.appendChild(emailBtn);
  }

  for (const mention of (stats.bioMentions || []).slice(0, 3)) {
    const mLink = document.createElement('a');
    mLink.className = 'ig-insights-intel-chip';
    mLink.href = `https://www.instagram.com/${encodeURIComponent(mention)}/`;
    mLink.textContent = `@${mention}`;
    mLink.title = 'Open mentioned profile';
    chipsRow.appendChild(mLink);
  }

  for (const link of stats.externalLinks.slice(0, 2)) {
    const a = document.createElement('a');
    a.className = 'ig-insights-intel-chip';
    a.href = link.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${link.domain}`;
    chipsRow.appendChild(a);
  }

  if (stats.collabSignals) {
    const sig = document.createElement('span');
    sig.className = 'ig-insights-intel-chip';
    sig.textContent = 'Collab/DM open';
    chipsRow.appendChild(sig);
  }

  const briefBtn = document.createElement('button');
  briefBtn.type = 'button';
  briefBtn.className = 'ig-insights-intel-chip';
  briefBtn.textContent = 'Copy Brief';
  briefBtn.title = 'Copy Slack/Notion-ready creator brief';
  briefBtn.addEventListener('click', async () => {
    const lines = [
      `Creator: @${username} (https://www.instagram.com/${username}/)`,
      `Followers: ${formatCompactCount(stats.followers)} | Ratio: ${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—'} | Archetype: ${intel.archetype}`,
      `Engagement: ${grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}% ER` : 'Not sampled'} | Avg Likes: ${formatCompactCount(grid.avgLikes)}`,
      `Email: ${stats.email || 'None in bio'} | Links: ${stats.externalLinks.map((l) => l.domain).join(', ') || 'None'}`,
      `Verdict: ${verdictText}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      briefBtn.textContent = '✓ Brief copied';
      setTimeout(() => { briefBtn.textContent = 'Copy Brief'; }, 1200);
    } catch {}
  });
  chipsRow.appendChild(briefBtn);

  const cardBtn = document.createElement('button');
  cardBtn.type = 'button';
  cardBtn.className = 'ig-insights-intel-chip';
  cardBtn.textContent = 'Export Card';
  cardBtn.title = 'Download PNG Brand Audit Report Card';
  cardBtn.addEventListener('click', () => {
    const c = document.createElement('canvas');
    c.width = 760;
    c.height = 380;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, c.width - 32, c.height - 32);

    ctx.fillStyle = '#3dd6b5';
    ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('IG INSIGHTS · BRAND AUDIT REPORT CARD', 40, 56);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`@${username}`, 40, 96);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(verdictText.slice(0, 80), 40, 128);

    const cardBaseLikes = (grid.spikeDriven && grid.medianLikes !== null) ? grid.medianLikes : grid.avgLikes;
    const cardErVal = (grid.spikeDriven && grid.medianER !== null) ? grid.medianER : grid.engagementRate;
    const kpis = [
      ['FOLLOWERS', formatCompactCount(stats.followers)],
      ['ENG. RATE', cardErVal !== null ? `${cardErVal.toFixed(2)}%${grid.spikeDriven ? ' (typ)' : ''}` : '—'],
      ['TYPICAL LIKES', formatCompactCount(cardBaseLikes)],
      ['RATIO', stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—'],
      ['INR RATE', cardBaseLikes !== null ? `₹${formatCompactCount(Math.max(1500, Math.round((cardBaseLikes * 6.5) / 500) * 500))}–₹${formatCompactCount(Math.max(3000, Math.round((cardBaseLikes * 14) / 500) * 500))}` : '—'],
      ['ARCHETYPE', intel.archetype],
    ];
    kpis.forEach(([label, val], i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 40 + col * 235;
      const y = 185 + row * 78;
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(String(val), x, y + 28);
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`Generated ${new Date().toLocaleDateString()} · IG Insights`, 40, 344);

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `ig-audit-${username}.png`;
    a.click();
  });
  chipsRow.appendChild(cardBtn);

  // India Creator Deal & Net-30 Invoice Tracker
  const existingDeal = activeAcc?.creatorDeals?.[username] || null;
  const dealBtn = document.createElement('button');
  dealBtn.type = 'button';
  const isOverdue = Boolean(existingDeal && !existingDeal.paid && existingDeal.dueAt < Date.now());
  dealBtn.className = `ig-insights-intel-chip${existingDeal ? (existingDeal.paid ? ' good' : isOverdue ? ' warn' : '') : ''}`;
  if (!existingDeal) {
    dealBtn.textContent = '₹ Log Deal';
  } else if (existingDeal.paid) {
    dealBtn.textContent = `✓ Paid ₹${formatCompactCount(existingDeal.amount)}`;
  } else {
    const daysLeft = Math.ceil((existingDeal.dueAt - Date.now()) / 86400000);
    dealBtn.textContent = daysLeft < 0
      ? `Overdue ${Math.abs(daysLeft)}d (₹${formatCompactCount(existingDeal.amount)})`
      : `₹${formatCompactCount(existingDeal.amount)} · Due ${daysLeft}d`;
  }
  dealBtn.addEventListener('click', () => {
    const curDeal = activeAcc?.creatorDeals?.[username] || null;
    const curDueDays = curDeal ? Math.max(1, Math.round((curDeal.dueAt - Date.now()) / 86400000)) : 30;
    openInlineModal({
      title: `Deal & Invoice Tracker — @${username}`,
      fields: [
        { key: 'amount', label: 'Deal Amount (₹)', type: 'number', value: curDeal ? String(curDeal.amount) : '10000' },
        { key: 'days', label: 'Net Due (days from today)', type: 'number', value: String(curDueDays) },
        { key: 'paid', label: 'Status ("paid" or "pending")', type: 'text', value: curDeal?.paid ? 'paid' : 'pending' },
      ],
      onSave: async (vals) => {
        const amt = parseInt(String(vals.amount || '').replace(/[^\d]/g, ''), 10);
        const days = parseInt(String(vals.days || '30').replace(/[^\d-]/g, ''), 10);
        if (!Number.isFinite(amt) || amt <= 0) return;
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], creatorDeals: {} }], activeAccountId: 'default' };
        const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
        const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
        if (!acc) return;
        acc.creatorDeals = acc.creatorDeals || {};
        acc.creatorDeals[username] = {
          amount: amt,
          dueAt: Date.now() + (Number.isFinite(days) ? days : 30) * 86400000,
          paid: /^paid$/i.test(String(vals.paid || '').trim()),
          createdAt: curDeal?.createdAt || Date.now(),
        };
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      },
      onDelete: curDeal ? async () => {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (acc?.creatorDeals?.[username]) {
          delete acc.creatorDeals[username];
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        }
      } : null,
    });
  });
  chipsRow.appendChild(dealBtn);

  // Hinge/Bumble-style Icebreakers & 24h Match Timer
  if (vibeSignals.icebreakers.length > 0) {
    const iceBtn = document.createElement('button');
    iceBtn.type = 'button';
    iceBtn.className = 'ig-insights-intel-chip';
    iceBtn.textContent = 'Copy Icebreaker';
    iceBtn.title = vibeSignals.icebreakers[0];
    let iceIdx = 0;
    iceBtn.addEventListener('click', async () => {
      const msg = vibeSignals.icebreakers[iceIdx % vibeSignals.icebreakers.length];
      iceIdx += 1;
      try {
        await navigator.clipboard.writeText(msg);
        iceBtn.textContent = `✓ Copied (${iceIdx}/${vibeSignals.icebreakers.length})`;
        setTimeout(() => { iceBtn.textContent = 'Copy Icebreaker'; }, 1300);
      } catch {}
    });
    chipsRow.appendChild(iceBtn);
  }

  const vibeTimerTs = activeAcc?.vibeTimers?.[username] || null;
  const vibeTimerBtn = document.createElement('button');
  vibeTimerBtn.type = 'button';
  const vibeExpired = Boolean(vibeTimerTs && vibeTimerTs < Date.now());
  vibeTimerBtn.className = `ig-insights-intel-chip${vibeTimerTs ? (vibeExpired ? ' warn' : ' good') : ''}`;
  if (!vibeTimerTs) {
    vibeTimerBtn.textContent = '⏳ 24h Match Timer';
  } else if (vibeExpired) {
    vibeTimerBtn.textContent = '⏰ 24h Window Ended';
  } else {
    const hrsLeft = Math.max(1, Math.ceil((vibeTimerTs - Date.now()) / 3600000));
    vibeTimerBtn.textContent = `⏳ ${hrsLeft}h left to DM`;
  }
  vibeTimerBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], vibeTimers: {} }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.vibeTimers = acc.vibeTimers || {};
      if (acc.vibeTimers[username]) delete acc.vibeTimers[username];
      else acc.vibeTimers[username] = Date.now() + 86400000;
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(vibeTimerBtn);

  const buildCleanSearchName = (rawName, handle) => {
    const ascii = String(rawName || '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/[|•·~_]+/g, ' ')
      .replace(/^dr\.?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const tokens = ascii.split(' ').filter(Boolean);
    const singleLetters = tokens.filter((t) => t.length === 1).length;
    if (ascii.length >= 4 && singleLetters <= 1 && !/[^\x20-\x7E]/.test(String(rawName || '')) ) {
      return ascii;
    }
    const handleClean = String(handle || '')
      .replace(/^dr[._]+/i, '')
      .replace(/[._\d]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return handleClean.length >= 3 ? handleClean : (ascii || handle);
  };

  // Doctor Authentication: NMC Registry, LinkedIn & Practo/Web Cross-Check
  if (docCheck) {
    const cleanName = buildCleanSearchName(stats.displayName, username);
    const nmcLink = document.createElement('a');
    nmcLink.className = 'ig-insights-intel-chip';
    nmcLink.href = 'https://www.nmc.org.in/information-desk/indian-medical-register/';
    nmcLink.target = '_blank';
    nmcLink.rel = 'noopener noreferrer';
    nmcLink.textContent = 'Verify NMC ↗';
    chipsRow.appendChild(nmcLink);

    const liLink = document.createElement('a');
    liLink.className = 'ig-insights-intel-chip';
    liLink.href = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(cleanName)}`;
    liLink.target = '_blank';
    liLink.rel = 'noopener noreferrer';
    liLink.textContent = 'in Verify LinkedIn ↗';
    chipsRow.appendChild(liLink);

    const webLink = document.createElement('a');
    webLink.className = 'ig-insights-intel-chip';
    webLink.href = `https://www.google.com/search?q=${encodeURIComponent(`"${cleanName}" (MBBS OR MD OR Doctor OR NMC OR Practo)`)}`;
    webLink.target = '_blank';
    webLink.rel = 'noopener noreferrer';
    webLink.textContent = 'G Verify Practo/Web ↗';
    chipsRow.appendChild(webLink);

    const authDocBtn = document.createElement('button');
    authDocBtn.type = 'button';
    authDocBtn.className = `ig-insights-intel-chip${localDocStatus === 'verified' ? ' good' : ''}`;
    authDocBtn.textContent = localDocStatus === 'verified'
      ? '✓ Auth Dr'
      : localDocStatus === 'suspect'
        ? 'Suspect Dr'
        :'Mark Auth Dr';
    authDocBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], verifiedDocs: {} }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.verifiedDocs = acc.verifiedDocs || {};
        if (!acc.verifiedDocs[username]) acc.verifiedDocs[username] = 'verified';
        else if (acc.verifiedDocs[username] === 'verified') acc.verifiedDocs[username] = 'suspect';
        else delete acc.verifiedDocs[username];
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      } catch {}
    });
    chipsRow.appendChild(authDocBtn);
  } else {
    const searchName = buildCleanSearchName(stats.displayName, username);
    const liLink = document.createElement('a');
    liLink.className = 'ig-insights-intel-chip';
    liLink.href = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(searchName)}`;
    liLink.target = '_blank';
    liLink.rel = 'noopener noreferrer';
    liLink.textContent = 'in LinkedIn ↗';
    liLink.title = 'Search schooling, college & work on LinkedIn';
    chipsRow.appendChild(liLink);

    const webLink = document.createElement('a');
    webLink.className = 'ig-insights-intel-chip';
    webLink.href = `https://www.google.com/search?q=${encodeURIComponent(`"${searchName}" OR "${username}"`)}`;
    webLink.target = '_blank';
    webLink.rel = 'noopener noreferrer';
    webLink.textContent = 'G Web ↗';
    webLink.title = 'Search public mentions & portfolios on Google';
    chipsRow.appendChild(webLink);
  }

  const threadsLink = document.createElement('a');
  threadsLink.className = 'ig-insights-intel-chip';
  threadsLink.href = `https://www.threads.net/@${encodeURIComponent(username)}`;
  threadsLink.target = '_blank';
  threadsLink.rel = 'noopener noreferrer';
  threadsLink.textContent = '@ Threads ↗';
  threadsLink.title = 'Check matching handle on Threads';
  chipsRow.appendChild(threadsLink);

  const avatarImg = Array.from(document.querySelectorAll('main header img')).find((img) => {
    const r = img.getBoundingClientRect();
    return r.width >= 70 && r.height >= 70;
  });
  const avatarSrc = avatarImg?.currentSrc || avatarImg?.src || '';
  if (avatarSrc && avatarSrc.startsWith('http')) {
    const lensLink = document.createElement('a');
    lensLink.className = 'ig-insights-intel-chip';
    lensLink.href = `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(avatarSrc)}`;
    lensLink.target = '_blank';
    lensLink.rel = 'noopener noreferrer';
    lensLink.textContent = 'Avatar ↗';
    lensLink.title = 'Reverse-image check avatar via Google Lens';
    chipsRow.appendChild(lensLink);
  }

  // Green Flags / Red Flags & Profile Improvement Checklist
  let flagsBox = null;
  const flagsBtn = document.createElement('button');
  flagsBtn.type = 'button';
  flagsBtn.className = 'ig-insights-intel-chip';
  flagsBtn.textContent = 'Flags & Fixes';
  flagsBtn.addEventListener('click', () => {
    if (flagsBox && flagsBox.isConnected) {
      flagsBox.remove();
      flagsBox = null;
      return;
    }
    const greens = [];
    const reds = [];
    const fixes = [];

    if (grid.engagementRate !== null && grid.engagementRate >= 3) greens.push(`Strong engagement (${grid.engagementRate.toFixed(1)}% ER)`);
    if (grid.sampledLikesCount >= 3 && !grid.spikeDriven) greens.push('Consistent likes across posts');
    if (docCheck?.tone === 'good' || localDocStatus === 'verified') greens.push('Authentic medical degree + institution');
    if (stats.hasMutuals) greens.push('Shared mutual connections');
    if (stats.email || stats.collabSignals) greens.push('Collab / contact ready');

    if (lastPost && lastPost.daysSincePost >= 365) {
      reds.push(`Stopped posting >1 year ago (${Math.floor(lastPost.daysSincePost / 30)}mo)`);
      fixes.push('Run a 2-week comeback sprint: 3 short Reels + 1 Carousel/week');
    } else if (lastPost && lastPost.daysSincePost >= 90) {
      reds.push(`Quiet for ${Math.floor(lastPost.daysSincePost / 30)} months`);
      fixes.push('Restart with 2–3 short Reels to wake up feed distribution');
    }
    if (grid.spikeDriven && /\b(model|dm\s+for\s+shoots?)\b/i.test(stats.bioText || '')) {
      reds.push('Aesthetic / Bait (Low Substance): Spike-driven Model/shoot feed');
      fixes.push('Unfollow if curating a high-signal, peer/craft-focused feed');
    }
    if (grid.avgLikes && grid.avgLikes >= 50 && (grid.avgComments || 0) / grid.avgLikes < 0.015) {
      reds.push(`Low comment depth (${Math.round(grid.avgLikes)} likes vs ${Math.round(grid.avgComments || 0)} comments)`);
      fixes.push('End every caption with a question CTA & reply within 1h');
    }
    if (stats.following && stats.following > 2000 && (stats.ratio || 0) < 1.5) {
      reds.push(`Heavy following (${formatCompactCount(stats.following)} following, ${stats.ratio?.toFixed(1)}x ratio)`);
      fixes.push('Prune non-reciprocal/inactive follows (<30/hr Safe Pace)');
    }
    if (docCheck?.tone === 'warn') {
      reds.push('Unverified "Dr." claim — missing degree/college/reg no.');
      fixes.push('Add recognized degree + college/NMC reg no. or verify on NMC');
    }
    if (grid.engagementRate !== null && grid.engagementRate < 0.5) {
      reds.push(`Very low ER (${grid.engagementRate.toFixed(2)}%)`);
      fixes.push('Audit ghost followers & switch to high-retention Reels');
    }
    if (!stats.email && !stats.collabSignals && stats.bioText.length < 40) {
      fixes.push('Sharpen bio: state clear niche + who you help + contact');
    }

    flagsBox = document.createElement('div');
    flagsBox.className = 'ig-insights-compare-table';
    const addLine = (txt, color) => {
      const d = document.createElement('div');
      d.style.cssText = `font-size:11px;color:${color};line-height:1.35;`;
      d.textContent = txt;
      flagsBox.appendChild(d);
    };
    greens.forEach((g) => addLine(`${g}`, '#4ade80'));
    reds.forEach((r) => addLine(`${r}`, '#f87171'));
    fixes.forEach((fx) => addLine(`Fix: ${fx}`, '#60a5fa'));
    if (!greens.length && !reds.length && !fixes.length) {
      addLine('Hover/scan grid posts or open a post to run full flags & fixes.', '#a1a1aa');
    }
    card.appendChild(flagsBox);
  });
  chipsRow.appendChild(flagsBtn);

  if (isLockedPrivate) {
    const reqTs = activeAcc?.requestedProfiles?.[username] || null;
    const reqBtn = document.createElement('button');
    reqBtn.type = 'button';
    reqBtn.className = `ig-insights-intel-chip${reqTs ? ' good' : ''}`;
    const formatReqText = (ts) => {
      if (!ts) return '⏳ Mark Requested';
      const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
      return days === 0 ? '⏳ Requested today' : `⏳ Requested ${days}d ago`;
    };
    reqBtn.textContent = formatReqText(reqTs);
    reqBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], requestedProfiles: {} }], activeAccountId: 'default' };
        const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
        const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
        if (!acc) return;
        acc.requestedProfiles = acc.requestedProfiles || {};
        if (acc.requestedProfiles[username]) {
          delete acc.requestedProfiles[username];
        } else {
          acc.requestedProfiles[username] = Date.now();
        }
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      } catch {}
    });
    chipsRow.appendChild(reqBtn);
  }

  if (deltas.length > 0) {
    const dChip = document.createElement('span');
    dChip.className = 'ig-insights-intel-chip good';
    dChip.textContent = `Since last visit: ${deltas.join(' · ')}`;
    chipsRow.appendChild(dChip);
  }

  if (!isLockedPrivate) {
    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'ig-insights-intel-chip good';
    scanBtn.textContent = grid.sampledLikesCount > 0 ? `Rescan (${grid.sampledLikesCount})`:'Scan Grid';
    scanBtn.title = 'Auto-sweep visible grid posts (~0.5s)';
    scanBtn.addEventListener('click', () => {
      scanBtn.textContent = 'Scanning…';
      scanBtn.disabled = true;
      autoSweepVisibleGrid(username, () => {
        if (onToggleGridBadges) onToggleGridBadges('refresh');
      });
    });
    chipsRow.appendChild(scanBtn);

    const pinFilterBtn = document.createElement('button');
    pinFilterBtn.type = 'button';
    pinFilterBtn.className = `ig-insights-intel-chip${currentPrefs.ignorePinned ? ' good' : ''}`;
    pinFilterBtn.textContent = currentPrefs.ignorePinned ? 'Pinned: Off' :'Pinned: On';
    pinFilterBtn.title = 'Toggle whether pinned posts are included in ER calculations';
    pinFilterBtn.addEventListener('click', () => togglePrefKey('ignorePinned'));
    chipsRow.appendChild(pinFilterBtn);

    const badgeToggle = document.createElement('button');
    badgeToggle.type = 'button';
    badgeToggle.className = `ig-insights-intel-chip${currentPrefs.gridBadges !== false ? ' good' : ''}`;
    badgeToggle.textContent = currentPrefs.gridBadges !== false ? 'Badges: On' :'Badges: Off';
    badgeToggle.title = 'Toggle engagement badges on profile grid thumbnails';
    badgeToggle.addEventListener('click', () => onToggleGridBadges('badges'));
    chipsRow.appendChild(badgeToggle);

    const filterModes = [
      ['all', 'Filter: All'],
      ['top', 'Filter: ★ Top'],
      ['talk', 'Filter: Talk'],
      ['reels', 'Filter: ▶ Reels'],
    ];
    let filterIdx = 0;
    const gridFilterBtn = document.createElement('button');
    gridFilterBtn.type = 'button';
    gridFilterBtn.className = 'ig-insights-intel-chip';
    gridFilterBtn.textContent = filterModes[0][1];
    gridFilterBtn.title = 'Spotlight Top, Discussed, or Reel posts on the profile grid';
    gridFilterBtn.addEventListener('click', () => {
      filterIdx = (filterIdx + 1) % filterModes.length;
      const [mode, lbl] = filterModes[filterIdx];
      gridFilterBtn.textContent = lbl;
      gridFilterBtn.classList.toggle('good', mode !== 'all');
      grid.tileEntries.forEach((entry) => {
        let keep = true;
        if (mode === 'top') keep = Boolean(entry.href === grid.topPostHref || (entry.likes !== null && grid.avgLikes && entry.likes >= grid.avgLikes * 1.15));
        else if (mode === 'talk') keep = Boolean(entry.href === grid.topDiscussHref || (entry.comments !== null && entry.likes && entry.comments / Math.max(1, entry.likes) >= 0.04));
        else if (mode === 'reels') keep = Boolean(entry.isReel);
        entry.tile.style.opacity = keep ? '' : '0.16';
        entry.tile.style.transition = 'opacity 0.15s ease';
      });
    });
    chipsRow.appendChild(gridFilterBtn);

    if (grid.topPostHref) {
      const topPostLink = document.createElement('a');
      topPostLink.className = 'ig-insights-intel-chip good';
      topPostLink.href = `https://www.instagram.com${grid.topPostHref}`;
      topPostLink.target = '_blank';
      topPostLink.rel = 'noopener noreferrer';
      topPostLink.textContent = '★ #1 Post ↗';
      topPostLink.title = 'Open highest-performing visible post';
      chipsRow.appendChild(topPostLink);
    }
  }

  // Whitelist Shield
  const isWhitelisted = Array.isArray(activeAcc?.whitelist) && activeAcc.whitelist.includes(username);
  const wlBtn = document.createElement('button');
  wlBtn.type = 'button';
  wlBtn.className = `ig-insights-intel-chip${isWhitelisted ? ' good' : ''}`;
  wlBtn.textContent = isWhitelisted ? 'Whitelisted' :'Whitelist';
  wlBtn.title = 'Protect from Not-Following-Back cleanup lists';
  wlBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
      const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
      if (!acc) return;
      acc.whitelist = Array.isArray(acc.whitelist) ? acc.whitelist : [];
      const idx = acc.whitelist.indexOf(username);
      if (idx >= 0) acc.whitelist.splice(idx, 1);
      else acc.whitelist.push(username);
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(wlBtn);

  const isCoreFan = activeAcc?.tags?.[username] === 'Core Fan';
  const coreFanBtn = document.createElement('button');
  coreFanBtn.type = 'button';
  coreFanBtn.className = `ig-insights-intel-chip${isCoreFan ? ' good' : ''}`;
  coreFanBtn.textContent = isCoreFan ? '⭐ Core Fan' : '☆ Core Fan';
  coreFanBtn.title = 'Add to your First 50 True Fans circle (warm up before posting)';
  coreFanBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.tags = acc.tags || {};
      if (acc.tags[username] === 'Core Fan') delete acc.tags[username];
      else acc.tags[username] = 'Core Fan';
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      coreFanBtn.textContent = acc.tags[username] === 'Core Fan' ? '⭐ Core Fan' : '☆ Core Fan';
      coreFanBtn.classList.toggle('good', acc.tags[username] === 'Core Fan');
    } catch {}
  });
  chipsRow.appendChild(coreFanBtn);

  const aiVerdictBtn = document.createElement('button');
  aiVerdictBtn.type = 'button';
  aiVerdictBtn.className = 'ig-insights-intel-chip';
  aiVerdictBtn.textContent = 'AI Verdict';
  aiVerdictBtn.title = 'Ask Chrome Built-in AI: Keep vs Unfollow + custom DM opener';
  aiVerdictBtn.addEventListener('click', async () => {
    aiVerdictBtn.textContent = ' …';
    const ctx = `@${username} (${stats.ratio ?? '?'}x ratio, ${grid.engagementRate ?? '?'}% ER, ${isFollower ? 'Follows you' : isFollowing ? 'Not back' : 'Not following'}, bio: "${(stats.bioText || '').slice(0, 100)}")`;
    const [advice] = await generateOnDeviceReplies(ctx, [
      isFollowing && !isFollower
        ? `Unfollow or Save privately (${stats.ratio ?? '?'}x ratio, 0 DMs) unless you know @${username} IRL.`
        : `Keep & reply to a Story with a genuine question about ${(stats.bioText || 'their latest post').slice(0, 40)}.`,
    ]);
    aiVerdictBtn.textContent = 'AI Verdict';
    showInsightsToast(`${advice}`);
  });
  chipsRow.appendChild(aiVerdictBtn);

  if (isFollowing && !isFollower) {
    const unfSaveBtn = document.createElement('button');
    unfSaveBtn.type = 'button';
    unfSaveBtn.className = 'ig-insights-intel-chip warn';
    unfSaveBtn.textContent = '+Save';
    unfSaveBtn.title = 'Tag Unfollow AND save privately to Watchlist';
    unfSaveBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.tags = acc.tags || {};
        acc.tags[username] = 'Unfollow';
        acc.savedProfiles = Array.isArray(acc.savedProfiles) ? acc.savedProfiles : [];
        if (!acc.savedProfiles.some((p) => p.username === username)) {
          acc.savedProfiles.unshift({ username, href: `https://www.instagram.com/${encodeURIComponent(username)}/`, timestamp: Math.floor(Date.now() / 1000) });
        }
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        unfSaveBtn.textContent = '✓ Queued+Saved';
        showInsightsToast(`+Save: @${username} queued for Unfollow & saved privately`);
      } catch {}
    });
    chipsRow.appendChild(unfSaveBtn);
  }

  const isPrFlagged = Boolean(activeAcc?.prFlags?.[username] || activeAcc?.tags?.[username] === 'PR Risk');
  const prFlagBtn = document.createElement('button');
  prFlagBtn.type = 'button';
  prFlagBtn.className = `ig-insights-intel-chip${isPrFlagged ? ' good' : ''}`;
  prFlagBtn.textContent = isPrFlagged ? '✓ PR Flagged' :'Flag PR';
  prFlagBtn.title = 'Flag as PR Risk (adds to PR Audit & enables Like-Guard)';
  prFlagBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.prFlags = acc.prFlags || {};
      acc.prReviewFlags = acc.prReviewFlags || {};
      acc.tags = acc.tags || {};
      if (acc.prFlags[username] || acc.tags[username] === 'PR Risk') {
        delete acc.prFlags[username];
        delete acc.prReviewFlags[username];
        if (acc.tags[username] === 'PR Risk' || acc.tags[username] === 'Unfollow') delete acc.tags[username];
      } else {
        acc.prFlags[username] = Date.now();
        acc.tags[username] = 'PR Risk';
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(prFlagBtn);

  const reauditBtn = document.createElement('button');
  reauditBtn.type = 'button';
  reauditBtn.className = 'ig-insights-intel-chip';
  reauditBtn.textContent = 'Re-audit PR';
  reauditBtn.title = 'Clear stale pre-v9.9.46 PR flags on Mutual friends & verified Craft/Med profiles';
  reauditBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return;
      const latest = Array.isArray(acc.snapshots) && acc.snapshots.length
        ? [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
        : null;
      const followerSet = new Set((latest?.followers || []).map((u) => u.username));
      const followingSet = new Set((latest?.following || []).map((u) => u.username));
      let cleared = 0;
      const candidateUsers = new Set([
        ...Object.keys(acc.prFlags || {}),
        ...Object.keys(acc.prAutoFlags || {}),
      ]);
      for (const u of candidateUsers) {
        const isMut = followerSet.has(u) && followingSet.has(u);
        const gridRisk = acc.gridRiskCache?.[u];
        const hist = acc.profileHistory?.[u];
        const isSafeMedOrCraft = /\b(med\s*student|mbbs|bds|dr\.|hospital|surgery|intern)\b/i.test(`${hist?.displayName || ''} ${hist?.bioText || ''}`);
        if ((isMut && !gridRisk?.isPrRisk) || (isSafeMedOrCraft && !gridRisk?.isPrRisk)) {
          if (acc.prFlags?.[u]) { delete acc.prFlags[u]; cleared += 1; }
          if (acc.prAutoFlags?.[u]) { delete acc.prAutoFlags[u]; cleared += 1; }
          if (acc.tags?.[u] === 'PR Risk' || (acc.autoTaggedUnfollow?.[u] && acc.tags?.[u] === 'Unfollow')) {
            delete acc.tags[u];
          }
          if (acc.autoTaggedUnfollow?.[u]) delete acc.autoTaggedUnfollow[u];
        }
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      syncPrRiskCaches(acc);
      reauditBtn.textContent = cleared > 0 ? `✓ Cleared ${cleared}` : '✓ Clean';
      showInsightsToast(cleared > 0 ? `Cleared ${cleared} stale PR flags`:'✓ No stale PR flags found');
      onToggleBadges?.('refresh');
    } catch {}
  });
  chipsRow.appendChild(reauditBtn);

  const exportAuditBtn = document.createElement('button');
  exportAuditBtn.type = 'button';
  exportAuditBtn.className = 'ig-insights-intel-chip';
  exportAuditBtn.textContent = 'Audit CSV';
  exportAuditBtn.title = 'Download 1-click Brand & Creator Audit CSV for this profile';
  exportAuditBtn.addEventListener('click', () => {
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const clVal = (grid.avgLikes && grid.avgLikes > 0 && grid.avgComments !== null)
      ? `${((grid.avgComments / grid.avgLikes) * 100).toFixed(1)}%`
      : '';
    const row = [
      username,
      stats.displayName || '',
      stats.followers ?? '',
      stats.following ?? '',
      stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '',
      grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}%` : '',
      grid.medianER !== null ? `${grid.medianER.toFixed(2)}%` : '',
      grid.pinnedER !== null ? `${grid.pinnedER.toFixed(2)}%` : '',
      grid.recentER !== null ? `${grid.recentER.toFixed(2)}%` : '',
      grid.avgLikes !== null ? Math.round(grid.avgLikes) : '',
      grid.avgComments !== null ? Math.round(grid.avgComments) : '',
      clVal,
      intel.archetype || '',
      grid.momentum?.label || '',
      (topTopics || []).join(' | '),
      lastPost?.dateStr || '',
      curation?.label || 'Clean',
    ];
    const headers = [
      'Username', 'Display Name', 'Followers', 'Following', 'Ratio',
      'ER %', 'Median ER %', 'Pinned ER %', 'Recent ER %',
      'Avg Likes', 'Avg Comments', 'Comment Depth %', 'Archetype',
      'Momentum', 'Top Topics', 'Last Post', 'Status',
    ];
    const csv = `${headers.map(csvEsc).join(',')}\n${row.map(csvEsc).join(',')}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const dl = document.createElement('a');
    dl.href = url;
    dl.download = `${username}-brand-audit.csv`;
    document.body.appendChild(dl);
    dl.click();
    dl.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showInsightsToast(`Exported ${username}-brand-audit.csv`);
  });
  chipsRow.appendChild(exportAuditBtn);

  const exportPdfBtn = document.createElement('button');
  exportPdfBtn.type = 'button';
  exportPdfBtn.className = 'ig-insights-intel-chip';
  exportPdfBtn.textContent = 'Audit PDF';
  exportPdfBtn.title = 'Open printable / Save-as-PDF Brand Audit Report';
  exportPdfBtn.addEventListener('click', () => {
    const clVal = (grid.avgLikes && grid.avgLikes > 0 && grid.avgComments !== null)
      ? `${((grid.avgComments / grid.avgLikes) * 100).toFixed(1)}%`
      : '—';
    const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const rowsHtml = [
      ['Followers / Following', `${formatCompactCount(stats.followers)} / ${formatCompactCount(stats.following)} (${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—'})`],
      ['Engagement Rate', grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}%${grid.medianER !== null ? ` (median ${grid.medianER.toFixed(2)}%)` : ''}` : '—'],
      ['Pinned vs Recent ER', (grid.pinnedER !== null && grid.recentER !== null) ? `${grid.pinnedER.toFixed(1)}% vs ${grid.recentER.toFixed(1)}%` : '—'],
      ['Avg Likes / Comments', grid.avgLikes !== null ? `${formatCompactCount(grid.avgLikes)} / ${formatCompactCount(grid.avgComments ?? 0)} (${clVal} C/L)` : '—'],
      ['Archetype & Momentum', `${intel.archetype || '—'} · ${grid.momentum?.label || '—'}`],
      ['Top Topics', (topTopics || []).join(', ') || '—'],
      ['Last Post', lastPost?.dateStr || '—'],
      ['Curation / Safety', curation?.label || 'Clean'],
    ].map(([k, v]) => `<tr><th>${escHtml(k)}</th><td>${escHtml(v)}</td></tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>@${escHtml(username)} — Brand Audit</title><style>
      body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:32px;color:#111827}
      h1{font-size:20px;margin:0 0 4px}p{color:#6b7280;margin:0 0 18px;font-size:13px}
      table{width:100%;border-collapse:collapse;font-size:13px}
      th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #e5e7eb}
      th{width:34%;color:#4b5563;font-weight:600}
    </style></head><body>
      <h1>@${escHtml(username)} ${stats.displayName ? `(${escHtml(stats.displayName)})` : ''}</h1>
      <p>IG Insights Brand &amp; Creator Audit · Generated ${new Date().toLocaleDateString()}</p>
      <table>${rowsHtml}</table>
    </body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const w = window.open(blobUrl, '_blank', 'width=760,height=840');
    if (!w) {
      URL.revokeObjectURL(blobUrl);
      showInsightsToast('Allow popups to open printable PDF report');
      return;
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  });
  chipsRow.appendChild(exportPdfBtn);

  const prLegacyCheck = detectPrRiskSignals(stats, gridAltPre, grid);
  const isLegacyCleared = Boolean(activeAcc?.legacyCleared?.[username]);
  if (prLegacyCheck?.isLegacyOnly || isLegacyCleared) {
    const legacyBtn = document.createElement('button');
    legacyBtn.type = 'button';
    legacyBtn.className = `ig-insights-intel-chip${isLegacyCleared ? ' good' : ''}`;
    legacyBtn.textContent = isLegacyCleared ? '✓ Legacy Cleared' : '✓ Clear Legacy';
    legacyBtn.title = 'Ignore older bold shoots on this profile when recent posts are clean';
    legacyBtn.addEventListener('click', async () => {
      try {
        await window.__odysseyCore?.sendStatePatch?.({
          op: 'mergeAccountMap',
          mapKey: 'legacyCleared',
          ...(isLegacyCleared ? { remove: [username] } : { set: { [username]: Date.now() } }),
        });
        onToggleBadges?.('refresh');
      } catch {}
    });
    chipsRow.appendChild(legacyBtn);
  }

  if (!isFollower) {
    const trackBtn = document.createElement('button');
    trackBtn.type = 'button';
    trackBtn.className = `ig-insights-intel-chip${followedAtTs ? ' good' : ''}`;
    if (followedAtTs) {
      const days = Math.max(1, Math.ceil((Date.now() - followedAtTs) / 86400000));
      trackBtn.textContent = days < 7 ? `⏳ Pending (${days}/7d)` : `⌛ Followed (${days}d)`;
    } else {
      trackBtn.textContent = '⏳ Track 7d';
    }
    trackBtn.title = 'Start/clear 7-day follow-back grace window before flagging Unfollow';
    trackBtn.addEventListener('click', async () => {
      try {
        await window.__odysseyCore?.sendStatePatch?.({
          op: 'mergeAccountMap',
          mapKey: 'followedAt',
          ...(followedAtTs ? { remove: [username] } : { set: { [username]: Date.now() } }),
        });
      } catch {}
    });
    chipsRow.appendChild(trackBtn);
  }

  if (isFollowing) {
    const curReason = activeAcc?.followReasons?.[username] || '';
    const whyBtn = document.createElement('button');
    whyBtn.type = 'button';
    whyBtn.className = `ig-insights-intel-chip${curReason ? ' good' : ''}`;
    whyBtn.textContent = curReason ? `${curReason}`:'Why?';
    whyBtn.title = 'Save why you followed this account (IRL, Mutual, Reel, Craft, Random)';
    whyBtn.addEventListener('click', () => {
      openInlineModal({
        title: `Why did you follow @${username}?`,
        fields: [
          {
            key: 'reason',
            label: 'Reason (e.g. IRL, Mutual, Reel, Craft, Random)',
            type: 'text',
            value: curReason,
            placeholder: 'From reel, mutual friend, work peer...',
            presets: ['IRL / Friend', 'Work / Peer', 'Mutuals', 'From Reel', 'Craft / Inspo'],
          },
        ],
        onSave: async (vals) => {
          const nextReason = String(vals.reason || '').trim();
          await window.__odysseyCore?.sendStatePatch?.({
            op: 'mergeAccountMap',
            mapKey: 'followReasons',
            ...(nextReason ? { set: { [username]: nextReason } } : { remove: [username] }),
          });
        },
        onDelete: curReason ? async () => {
          await window.__odysseyCore?.sendStatePatch?.({
            op: 'mergeAccountMap',
            mapKey: 'followReasons',
            remove: [username],
          });
        } : null,
      });
    });
    chipsRow.appendChild(whyBtn);
  }

  if (isFollowing) {
    const isMutedProf = Boolean(activeAcc?.mutedProfiles?.[username] || activeAcc?.tags?.[username] === 'Muted');
    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = `ig-insights-intel-chip${isMutedProf ? ' good' : ''}`;
    muteBtn.textContent = isMutedProf ? 'Muted in Feed' :'Mute Feed';
    muteBtn.title = 'Hide this account\'s posts from your Home Feed locally without unfollowing';
    muteBtn.addEventListener('click', async () => {
      try {
        await window.__odysseyCore?.sendStatePatch?.({ op: 'toggleMuteProfile', username });
      } catch {}
    });
    chipsRow.appendChild(muteBtn);

    const isTaggedUnfollow = activeAcc?.tags?.[username] === 'Unfollow';
    const unfBtn = document.createElement('button');
    unfBtn.type = 'button';
    unfBtn.className = `ig-insights-intel-chip${isTaggedUnfollow ? ' good' : ''}`;
    unfBtn.textContent = isTaggedUnfollow ? 'Tagged Unfollow' : 'Tag Unfollow';
    unfBtn.title = 'Tag as Unfollow & highlight Following button';
    unfBtn.addEventListener('click', async () => {
      try {
        const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
          op: 'toggleTag',
          username,
          tag: 'Unfollow',
          toggle: true,
        });
        if (res?.ok && res.result?.active) highlightNativeFollowingButton();
      } catch {}
    });
    chipsRow.appendChild(unfBtn);

    const isPurged = isTaggedUnfollow && isMutedProf;
    const purgeBtn = document.createElement('button');
    purgeBtn.type = 'button';
    purgeBtn.className = `ig-insights-intel-chip${isPurged ? ' good' : ' warn'}`;
    purgeBtn.textContent = isPurged ? '✓ Purged' :'Purge';
    purgeBtn.title = '1-Click Purge: Tag Unfollow + Mute Feed + Highlight Following button';
    purgeBtn.addEventListener('click', () => purgeProfileFromFeed(username));
    chipsRow.appendChild(purgeBtn);
  }

  // Follow-Up Reminder (+7d)
  const followUpTs = activeAcc?.followUps?.[username] || null;
  const fuBtn = document.createElement('button');
  fuBtn.type = 'button';
  fuBtn.className = `ig-insights-intel-chip${followUpTs ? ' good' : ''}`;
  fuBtn.textContent = followUpTs
    ? `Due ${new Date(followUpTs).toLocaleDateString(undefined, { month:'short', day:'numeric' })}`
    :' +7d Follow-Up';
  fuBtn.addEventListener('click', async () => {
    try {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'mergeAccountMap',
        mapKey: 'followUps',
        ...(followUpTs ? { remove: [username] } : { set: { [username]: Date.now() + 7 * 86400000 } }),
      });
    } catch {}
  });
  chipsRow.appendChild(fuBtn);

  // Pin Benchmark & Side-by-Side Compare
  const bench = cachedState?.benchmarkProfile || null;
  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.className = `ig-insights-intel-chip${bench?.username === username ? ' good' : ''}`;
  pinBtn.textContent = bench?.username === username ? 'Pinned Benchmark' :'Pin Benchmark';
  pinBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      if (cur.benchmarkProfile?.username === username) {
        delete cur.benchmarkProfile;
      } else {
        cur.benchmarkProfile = {
          username,
          followers: stats.followers,
          following: stats.following,
          ratio: stats.ratio,
          posts: stats.posts,
          engagementRate: grid.engagementRate,
          avgLikes: grid.avgLikes,
          avgComments: grid.avgComments,
          archetype: intel.archetype,
          potential: creatorPot,
        };
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(pinBtn);

  let compareEl = null;
  if (bench && bench.username !== username) {
    const cmpBtn = document.createElement('button');
    cmpBtn.type = 'button';
    cmpBtn.className = 'ig-insights-intel-chip';
    cmpBtn.textContent = `Compare vs @${bench.username}`;
    cmpBtn.addEventListener('click', () => {
      if (compareEl && compareEl.isConnected) {
        compareEl.remove();
        compareEl = null;
        return;
      }
      compareEl = document.createElement('div');
      compareEl.className = 'ig-insights-compare-table';
      const rows = [
        ['Metric', `@${username}`, `@${bench.username}`],
        ['Followers', formatCompactCount(stats.followers), formatCompactCount(bench.followers)],
        ['Ratio', stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—', bench.ratio !== null ? `${bench.ratio.toFixed(1)}x` : '—'],
        ['Eng. Rate', grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}%` : '—', bench.engagementRate !== null ? `${bench.engagementRate.toFixed(2)}%` : '—'],
        ['Avg Likes', formatCompactCount(grid.avgLikes), formatCompactCount(bench.avgLikes)],
        ['Archetype', intel.archetype, bench.archetype || '—'],
      ];
      rows.forEach((r, idx) => {
        const rowDiv = document.createElement('div');
        rowDiv.className = `ig-insights-compare-row${idx === 0 ? ' head' : ''}`;
        r.forEach((cell) => {
          const s = document.createElement('span');
          s.textContent = cell;
          rowDiv.appendChild(s);
        });
        compareEl.appendChild(rowDiv);
      });
      card.appendChild(compareEl);
    });
    chipsRow.appendChild(cmpBtn);
  }

  card.appendChild(chipsRow);

  const brandKeywords = ['Email', 'Brief', 'Export Card', 'Log Deal', 'Paid', 'Overdue', 'Due ', 'Pin Benchmark', 'Compare', 'Collab/DM', 'Audit CSV', 'Audit PDF'];
  const socialKeywords = ['@', 'Icebreaker', 'Match Timer', 'Window Ended', 'left to DM', 'Follow-Up', 'NMC', 'LinkedIn', 'Practo', 'Web', 'Threads', 'Avatar', 'Auth Dr', 'Suspect Dr', 'Requested'];
  Array.from(chipsRow.children).forEach((ch) => {
    const txt = ch.textContent || '';
    if (socialKeywords.some((kw) => txt.includes(kw))) {
      ch.dataset.tab = 'social';
    } else if (brandKeywords.some((kw) => txt.includes(kw)) || (ch.tagName === 'BUTTON' && txt.includes('@') && txt.includes('.'))) {
      ch.dataset.tab = 'brand';
    } else {
      ch.dataset.tab = 'overview';
    }
  });

  const applyIntelTab = (nextTab) => {
    activeIntelTab = nextTab;
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === nextTab));
    let visibleCount = 0;
    gridBox.querySelectorAll('.ig-insights-intel-metric').forEach((m) => {
      const show = m.dataset.tab === nextTab;
      m.style.display = show ? '' : 'none';
      if (show) visibleCount++;
    });
    gridBox.classList.toggle('cols-2', visibleCount > 0 && visibleCount <= 4);
    Array.from(chipsRow.children).forEach((ch) => {
      ch.style.display = ch.dataset.tab === nextTab ? '' : 'none';
    });
  };

  for (const [id, label] of tabDefs) {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = `ig-insights-intel-tab${id === activeIntelTab ? ' active' : ''}`;
    tBtn.dataset.tab = id;
    tBtn.textContent = label;
    tBtn.addEventListener('click', () => applyIntelTab(id));
    tabBar.appendChild(tBtn);
    tabBtns.push(tBtn);
  }
  applyIntelTab(activeIntelTab);

  return card;
}

