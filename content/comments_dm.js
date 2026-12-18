// IG Insights — Post Comments & Direct Message Thread Enhancements
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals at runtime: cachedState, showInsightsToast,
// openDmPersonaHelper, classifyContentPrRisk, safeStorageGet.

function enhancePostComments() {
  const isPostPage = /^\/(p|reel)\//.test(window.location.pathname);
  const dialog = document.querySelector('div[role="dialog"]');
  if (!isPostPage && !dialog) {
    document.querySelectorAll('.ig-insights-comment-bar').forEach((el) => el.remove());
    return;
  }

  const root = dialog || document.querySelector('main article') || document.querySelector('main');
  if (!root) return;

  if (activeProfileIsPrRisk) {
    const modalWho = (root.querySelector('header a[href^="/"]')?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || getProfileUsernameFromPath();
    root.querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]').forEach((svg) => {
      const btn = svg.closest('button, div[role="button"]');
      if (btn) {
        if (!btn.dataset.igInsightsLikeGuard) {
          btn.dataset.igInsightsLikeGuard = '1';
          btn.style.outline = '1.5px solid rgba(239, 68, 68, 0.75)';
          btn.style.borderRadius = '50%';
          btn.title = 'PR Risk — liking this post is public to your followers';
        }
        bindPrRiskClickGuard(btn, 'Liking this post', modalWho);
      }
    });
    root.querySelectorAll('header button').forEach((fBtn) => {
      if (/^(Follow|Follow Back)$/i.test((fBtn.textContent || '').trim())) {
        if (!fBtn.dataset.igInsightsModalFollowGuard) {
          fBtn.dataset.igInsightsModalFollowGuard = '1';
          fBtn.style.border = '1.5px solid #ef4444';
          fBtn.style.borderRadius = '6px';
          fBtn.style.padding = '2px 8px';
          fBtn.title = 'PR Risk — Following is public';
        }
        bindPrRiskClickGuard(fBtn, 'Following', modalWho);
      }
    });
  }

  // Capture post timestamp for 1-year+ inactivity detection
  const timeEl = root.querySelector('time[datetime]');
  if (timeEl) {
    const dtMs = Date.parse(timeEl.getAttribute('datetime') || '');
    const authorElTime = root.querySelector('header a[href^="/"]');
    const pAuthor = (authorElTime ? authorElTime.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();
    if (pAuthor && Number.isFinite(dtMs)) {
      const daysSincePost = Math.max(0, Math.floor((Date.now() - dtMs) / 86400000));
      const existingLp = profileLastPostCache.get(pAuthor);
      if (!existingLp || daysSincePost < existingLp.daysSincePost) {
        const nextLp = { daysSincePost, dateStr: timeEl.textContent || '', updatedAt: Date.now() };
        profileLastPostCache.set(pAuthor, nextLp);
        safeStorageGet(STORAGE_KEY).then((res) => {
          const cur = res[STORAGE_KEY];
          const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
          if (!acc) return;
          acc.lastPostInfo = acc.lastPostInfo || {};
          acc.lastPostInfo[pAuthor] = nextLp;
          return chrome.storage.local.set({ [STORAGE_KEY]: cur });
        }).catch(() => {});
      }
    }
  }

  const authorElTop = root.querySelector('header a[href^="/"]');
  const postAuthorTop = (authorElTop ? authorElTop.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();


  // Post Modal Mini-Bar: Post ER %, Caption Craft (word count), and 1-click Craft / Flag
  const modalHeader = root.querySelector('header');
  if (modalHeader && postAuthorTop) {
    const captionNode = Array.from(root.querySelectorAll('h1, ul li:first-child span')).find((el) => {
      if (el.closest('header, nav, .ig-insights-modal-bar, .ig-insights-comment-bar')) return false;
      const t = (el.innerText || '').trim();
      return t.length >= 25 && !/^\d+\s+likes?$/i.test(t) && !/^Liked by/i.test(t);
    });
    const captionText = (captionNode?.innerText || '').trim();
    const captionWords = captionText ? captionText.split(/\s+/).filter(Boolean).length : 0;
    const isPromoSpam = /#ad\b|#sponsored\b|\bgiveaway\b|\blink in bio\b/i.test(captionText);
    const isWriterPost = !isPromoSpam && (captionWords >= 40 || (captionWords >= 25 && captionText.includes('\n')));
    if (isWriterPost) {
      profileCaptionCraft.set(postAuthorTop, { words: captionWords, isWriter: true, updatedAt: Date.now() });
    }

    const rootTxt = (root.innerText || '').replace(/\s+/g, ' ');
    let postLikes = null;
    const likedByOthers = rootTxt.match(/Liked by\s+\S+\s+and\s+([\d.,]+)\s+others/i);
    const likesCountMatch = rootTxt.match(/([\d.,]+\s*[kmb]?)\s+likes?/i);
    if (likedByOthers) {
      const n = parseCompactCount(likedByOthers[1]);
      if (n !== null) postLikes = n + 1;
    } else if (likesCountMatch) {
      postLikes = parseCompactCount(likesCountMatch[1]);
    }
    const cachedFollowers = profileFollowerCountCache.get(postAuthorTop) || null;
    const postErStr = (postLikes !== null && cachedFollowers && cachedFollowers > 0)
      ? `${((postLikes / cachedFollowers) * 100).toFixed(1)}% ER`
      : (postLikes !== null ? `♥ ${formatCompactCount(postLikes)}` : '');

    const modalAlt = Array.from(root.querySelectorAll('img[alt]')).map((i) => i.alt || '').join(' ');
    const modalContentPr = classifyContentPrRisk(`${postAuthorTop} ${rootTxt} ${modalAlt}`);
    const modalAdultPr = /\b(moan(?:ing)?|yoni|tantric|(?:sensual|erotic|boob|pussy)\s*massage|boob(?:s|ies)?|pussy|fingering|horny|asmr\s*moan|onlyfans|lingerie|boudoir|nsfw)\b/i.test(`${postAuthorTop} ${rootTxt} ${modalAlt}`);
    const isModalPr = Boolean(activeProfileIsPrRisk || knownPrRiskUsers.has(postAuthorTop) || modalContentPr || modalAdultPr);
    if (isModalPr) root.dataset.igInsightsPr = '1';
    else delete root.dataset.igInsightsPr;

    const modalSig = `${postAuthorTop}:${postErStr}:${captionWords}:${isModalPr ? '1' : '0'}`;
    let mBar = root.querySelector('.ig-insights-modal-bar');
    if (!mBar || mBar.dataset.sig !== modalSig) {
      if (mBar) mBar.remove();
      mBar = document.createElement('div');
      mBar.className = 'ig-insights-modal-bar';
      mBar.dataset.sig = modalSig;

      if (isModalPr) {
        const prPill = document.createElement('span');
        prPill.className = 'ig-insights-modal-pill warn';
        prPill.textContent = `${modalContentPr ? modalContentPr.category :'PR Risk'} · Guard Active`;
        mBar.appendChild(prPill);
      }
      if (postErStr) {
        const erChip = document.createElement('span');
        erChip.className = 'ig-insights-modal-pill';
        erChip.textContent = postLikes !== null && cachedFollowers ? `${postErStr} (${formatCompactCount(postLikes)})`: postErStr;
        mBar.appendChild(erChip);
      }
      if (captionWords >= 20) {
        const wChip = document.createElement('span');
        wChip.className = `ig-insights-modal-pill${isWriterPost ? ' good' : ''}`;
        wChip.textContent = isWriterPost ? `${captionWords}w Writing`:`${captionWords}w`;
        wChip.title = isWriterPost ? 'Long-form original writing detected — boosts Writer/Craft signal' : 'Caption word count';
        mBar.appendChild(wChip);
      }

      if (!activeProfileIsPrRisk) {
        const craftBtn = document.createElement('button');
        craftBtn.type = 'button';
        craftBtn.className = 'ig-insights-modal-btn';
        craftBtn.textContent = '★ Craft';
        craftBtn.title = `Mark @${postAuthorTop} as Writer / Craft`;
        craftBtn.addEventListener('click', async () => {
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.followReasons = acc.followReasons || {};
            acc.followReasons[postAuthorTop] = 'Writer / Craft';
            if (acc.prFlags?.[postAuthorTop]) delete acc.prFlags[postAuthorTop];
            if (acc.prReviewFlags?.[postAuthorTop]) delete acc.prReviewFlags[postAuthorTop];
            profileCaptionCraft.set(postAuthorTop, { words: Math.max(40, captionWords), isWriter: true, updatedAt: Date.now() });
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
            craftBtn.textContent = '✓ Craft';
            showInsightsToast(`★ Marked @${postAuthorTop} as Writer / Craft`);
          } catch {}
        });
        mBar.appendChild(craftBtn);
      }

      const flagBtn = document.createElement('button');
      flagBtn.type = 'button';
      flagBtn.className = 'ig-insights-modal-btn warn';
      flagBtn.textContent = 'Flag';
      flagBtn.title = `Flag @${postAuthorTop} as PR Review (Shift+click for PR Risk)`;
      flagBtn.addEventListener('click', async (e) => {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
          const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
          if (!acc) return;
          acc.tags = acc.tags || {};
          acc.prFlags = acc.prFlags || {};
          acc.prReviewFlags = acc.prReviewFlags || {};
          if (e.shiftKey) {
            acc.prFlags[postAuthorTop] = Date.now();
            acc.tags[postAuthorTop] = 'PR Risk';
            flagBtn.textContent = 'PR Risk';
            showInsightsToast(`Flagged @${postAuthorTop} -> PR Risk`);
          } else {
            acc.prReviewFlags[postAuthorTop] = { at: Date.now(), source: 'Post Modal', href: window.location.pathname };
            acc.tags[postAuthorTop] = 'PR Review';
            flagBtn.textContent = 'PR Review';
            showInsightsToast(`Flagged @${postAuthorTop} -> PR Review`);
          }
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        } catch {}
      });

      mBar.append(flagBtn);
      const headerRow = modalHeader.parentElement;
      const insertAnchor = (headerRow && getComputedStyle(headerRow).display === 'flex' && getComputedStyle(headerRow).flexDirection !== 'column')
        ? headerRow
        : modalHeader;
      insertAnchor.insertAdjacentElement('afterend', mBar);
    }
  }

  const list = Array.from(root.querySelectorAll('ul')).find((ul) => {
    if (ul.closest('header, nav')) return false;
    if (ul.querySelectorAll(':scope > li').length < 1) return false;
    if (ul.querySelector('video')) return false;
    const hasLargeMedia = Array.from(ul.querySelectorAll('img')).some((img) => img.getBoundingClientRect().width >= 100);
    if (hasLargeMedia) return false;
    return /\bReply\b/i.test(ul.innerText || '') || Boolean(ul.querySelector('time[datetime]'));
  });
  if (!list) return;

  const allItems = Array.from(list.querySelectorAll(':scope > li'));
  const items = allItems.filter((li, idx) => !(idx === 0 && allItems.length > 1 && !/\bReply\b/i.test(li.innerText || '')));
  if (items.length < 1) return;

  let botCount = 0;
  let leadCount = 0;
  let realCount = 0;
  const leadItems = [];

  for (const li of items) {
    const raw = (li.innerText || '').trim();
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    const body = lines.slice(1).join(' ').replace(/\b\d+[smhdw]\b|\bReply\b|\bSee translation\b/gi, '').trim();
    if (!body) continue;

    const noEmoji = body.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\s!?.,]+/gu, '');
    const words = body.split(/\s+/).filter(Boolean);
    const isMultilingualReal = /\b(likhechish|sundor|shundor|darun|khub|bhalo|osadharon|bahut|acha|mast|pyaari|zabardast)\b/i.test(body);
    const isGeneric = !isMultilingualReal && words.length <= 2 && /^(nice|fire|love|cool|wow|amazing|great|super|awesome|cute|lit|dm|check|follow|good|best|top)$/i.test(noEmoji);
    const isBot = !isMultilingualReal && (noEmoji.length === 0 || isGeneric);
    const isLead = /\?/.test(body) || /\b(price|cost|how much|link|where|buy|order|collab|available|tutorial|details|send)\b/i.test(body);

    if (isLead) {
      leadCount += 1;
      leadItems.push(li);
    } else if (isBot) {
      botCount += 1;
    } else {
      realCount += 1;
    }
  }

  const total = botCount + leadCount + realCount;
  if (total === 0) return;

  const sig = `${total}:${botCount}:${leadCount}`;
  const existingBar = list.parentElement?.querySelector(':scope > .ig-insights-comment-bar');
  if (existingBar && existingBar.dataset.sig === sig) return;
  if (existingBar) existingBar.remove();

  const bar = document.createElement('div');
  bar.className = 'ig-insights-comment-bar';
  bar.dataset.sig = sig;

  const realPct = Math.round(((realCount + leadCount) / total) * 100);
  const botPct = 100 - realPct;
  const authorEl = root.querySelector('header a[href^="/"]');
  const postAuthor = (authorEl ? authorEl.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();
  if (postAuthor) {
    const prevCq = profileCommentQuality.get(postAuthor);
    const nextCq = { realPct, botPct, leadCount, total, updatedAt: Date.now() };
    profileCommentQuality.set(postAuthor, nextCq);
    if (!prevCq || prevCq.total !== total || prevCq.realPct !== realPct || prevCq.leadCount !== leadCount) {
      safeStorageGet(STORAGE_KEY).then((res) => {
        const cur = res[STORAGE_KEY];
        const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
        if (!acc) return;
        acc.commentQuality = acc.commentQuality || {};
        acc.commentQuality[postAuthor] = nextCq;
        const ownUser = getOwnInstagramUsername();
        if (ownUser && postAuthor === ownUser) {
          acc.lastInteractionAt = acc.lastInteractionAt || {};
          const nowTs = Date.now();
          const resSet = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications', ownUser]);
          root.querySelectorAll('a[href^="/"]').forEach((a) => {
            const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
            if (pts.length !== 1) return;
            const cu = pts[0].toLowerCase();
            if (!resSet.has(cu)) acc.lastInteractionAt[cu] = nowTs;
          });
        }
        const keys = Object.keys(acc.commentQuality);
        if (keys.length > 200) {
          keys.sort((a, b) => (acc.commentQuality[a].updatedAt || 0) - (acc.commentQuality[b].updatedAt || 0));
          for (const k of keys.slice(0, keys.length - 200)) delete acc.commentQuality[k];
        }
        return chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }).catch(() => {});
    }
  }
  const summary = document.createElement('span');
  summary.textContent = `${total} comments · ${realPct}% Real · ${botPct}% Bot/Emoji · ${leadCount} Leads`;
  bar.appendChild(summary);

  const capText = (allItems[0]?.innerText || '').trim();
  if (capText) {
    const hook125 = capText.split('\n').slice(0, 2).join(' ').slice(0, 125);
    const hType = /\?/.test(hook125)
      ? 'Question'
      : /^\d+\b|\b(3|5|7|top|best)\b/i.test(hook125)
        ? 'List'
        : /\b(secret|nobody|stop|mistake|truth|never|why)\b/i.test(hook125)
          ? 'Curiosity'
          : /\b(when|how i|story|moment|day)\b/i.test(hook125)
            ? 'Story'
            : 'Statement';
    const hScore = Math.min(10, 4 + (/\?/.test(hook125) ? 2 : 0) + (hType !== 'Statement' ? 2 : 0) + (hook125.length >= 35 && hook125.length <= 125 ? 2 : 1));
    const hookPill = document.createElement('span');
    hookPill.className = 'ig-insights-intel-chip';
    hookPill.style.cursor = 'default';
    hookPill.textContent = `Hook: ${hType} (${hScore}/10)`;
    hookPill.title = hook125;
    bar.appendChild(hookPill);

    const saveHookBtn = document.createElement('button');
    saveHookBtn.type = 'button';
    saveHookBtn.className = 'ig-insights-intel-chip';
    saveHookBtn.textContent = 'Save Hook';
    saveHookBtn.title = 'Save this post/Reel audio & opening hook to your Swipe Vault';
    saveHookBtn.addEventListener('click', async () => {
      const audioName = (root.querySelector('a[href*="/reels/audio/"], a[href*="/audio/"]')?.innerText || '').replace(/\s+/g, ' ').trim();
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [] }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.swipeVault = Array.isArray(acc.swipeVault) ? acc.swipeVault : [];
        acc.swipeVault.unshift({ handle: postAuthor || 'creator', hook: hook125, audio: audioName || 'Original Audio', savedAt: Date.now() });
        acc.swipeVault = acc.swipeVault.slice(0, 60);
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        saveHookBtn.textContent = '✓ Saved';
        showInsightsToast('Saved hook & audio to Swipe Vault');
        autoMarkLifeProgress({ mission: 2 });
      } catch {}
    });
    bar.appendChild(saveHookBtn);
  }

  if (leadCount > 0) {
    const hlBtn = document.createElement('button');
    hlBtn.type = 'button';
    hlBtn.className = 'ig-insights-intel-chip good';
    hlBtn.textContent = `Highlight ${leadCount} Lead${leadCount > 1 ? 's' :''}`;
    hlBtn.addEventListener('click', () => {
      leadItems.forEach((li) => li.classList.toggle('ig-insights-lead-highlight'));
    });
    bar.appendChild(hlBtn);

    const copyLeadsBtn = document.createElement('button');
    copyLeadsBtn.type = 'button';
    copyLeadsBtn.className = 'ig-insights-intel-chip';
    copyLeadsBtn.textContent = 'Copy Leads';
    copyLeadsBtn.addEventListener('click', async () => {
      const leadText = leadItems.map((li) => (li.innerText || '').replace(/\s+/g, ' ').trim()).join('\n');
      try {
        await navigator.clipboard.writeText(leadText);
        copyLeadsBtn.textContent = '✓ Leads copied';
        setTimeout(() => { copyLeadsBtn.textContent = 'Copy Leads'; }, 1200);
      } catch {}
    });
    bar.appendChild(copyLeadsBtn);

    const addLeadDealBtn = document.createElement('button');
    addLeadDealBtn.type = 'button';
    addLeadDealBtn.className = 'ig-insights-intel-chip good';
    addLeadDealBtn.textContent = ' + Deal';
    addLeadDealBtn.title = 'Add first lead commenter to Brand Deal CRM';
    addLeadDealBtn.addEventListener('click', async () => {
      const firstLead = leadItems[0];
      const leadLink = firstLead?.querySelector('a[href^="/"]');
      const leadHandle = (leadLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || 'lead_inquiry';
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], deals: [] }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.deals = Array.isArray(acc.deals) ? acc.deals : [];
        acc.deals.unshift({ id: `deal_${Date.now()}`, brand: `@${leadHandle}`, handle: leadHandle, status: 'Lead', rate: 250, deliverable: '1 Reel + 2 Stories', dueDate: '' });
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        addLeadDealBtn.textContent = '✓ Added';
        showInsightsToast(`Added @${leadHandle} to Brand Deals`);
        autoMarkLifeProgress({ mission: 0 });
      } catch {}
    });
    bar.appendChild(addLeadDealBtn);
  }

  const aiReplyBtn = document.createElement('button');
  aiReplyBtn.type = 'button';
  aiReplyBtn.className = 'ig-insights-intel-chip';
  aiReplyBtn.textContent = 'AI Replies';
  aiReplyBtn.title = 'Generate 3 quick replies using Chrome Built-in AI (or offline fallback)';
  aiReplyBtn.addEventListener('click', async () => {
    aiReplyBtn.textContent = 'Thinking…';
    const replies = await generateOnDeviceReplies(capText, [
      'Appreciate you! Which part helped most?',
      'Thanks for the love — DM me if you want the checklist!',
      '100% agree, glad this resonated ',
    ]);
    aiReplyBtn.remove();
    replies.forEach((r) => {
      const rChip = document.createElement('button');
      rChip.type = 'button';
      rChip.className = 'ig-insights-intel-chip good';
      rChip.textContent = `${r.slice(0, 32)}${r.length > 32 ? '…' :''}`;
      rChip.title = `Click to copy: ${r}`;
      rChip.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(r);
          showInsightsToast('Copied AI reply');
        } catch {}
      });
      bar.appendChild(rChip);
    });
  });
  bar.appendChild(aiReplyBtn);

  const filterModes = [['all', 'All'], ['questions', 'Questions'], ['mutuals', 'Mutuals']];
  let activeCommentFilter = 'all';
  const filterBtns = [];
  const applyCommentFilter = (mode) => {
    activeCommentFilter = mode;
    filterBtns.forEach((b) => b.classList.toggle('good', b.dataset.mode === mode));
    const accs = cachedState?.accounts || [];
    const activeAccC = accs.find((a) => a.id === cachedState?.activeAccountId) || accs[0];
    const snapC = activeAccC?.snapshots?.length ? [...activeAccC.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0] : null;
    const fSet = new Set((snapC?.followers || []).map((u) => u.username));
    const fgSet = new Set((snapC?.following || []).map((u) => u.username));
    for (const li of items) {
      let show = true;
      if (mode === 'questions') show = leadItems.includes(li);
      else if (mode === 'mutuals') {
        const uLink = li.querySelector('a[href^="/"]');
        const uName = (uLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
        show = Boolean(uName && fSet.has(uName) && fgSet.has(uName));
      }
      li.style.display = show ? '' : 'none';
    }
  };
  for (const [mKey, mLbl] of filterModes) {
    const fBtn = document.createElement('button');
    fBtn.type = 'button';
    fBtn.className = `ig-insights-intel-chip${mKey === 'all' ? ' good' : ''}`;
    fBtn.dataset.mode = mKey;
    fBtn.textContent = mLbl;
    fBtn.addEventListener('click', () => applyCommentFilter(mKey));
    filterBtns.push(fBtn);
    bar.appendChild(fBtn);
  }

  const kwInput = document.createElement('input');
  kwInput.type = 'text';
  kwInput.placeholder = 'Keyword: LINK, PRICE…';
  kwInput.style.cssText = 'background:#0f1216;color:#f8fafc;border:1px solid #2b313a;border-radius:999px;padding:3px 8px;font-size:11px;width:120px;outline:none;';
  const copyHandlesBtn = document.createElement('button');
  copyHandlesBtn.type = 'button';
  copyHandlesBtn.className = 'ig-insights-intel-chip';
  copyHandlesBtn.textContent = 'Copy @Handles';
  copyHandlesBtn.addEventListener('click', async () => {
    const kw = kwInput.value.trim().toLowerCase();
    const sourceItems = kw
      ? items.filter((li) => (li.innerText || '').toLowerCase().includes(kw))
      : leadItems;
    const handles = Array.from(new Set(
      sourceItems.map((li) => {
        const a = li.querySelector('a[href^="/"]');
        const h = a ? a.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : ((li.innerText || '').split('\n')[0] || '').trim();
        return h ? `@${h.replace(/^@/, '')}` : '';
      }).filter(Boolean)
    ));
    if (!handles.length) {
      copyHandlesBtn.textContent = 'None matched';
      setTimeout(() => { copyHandlesBtn.textContent = 'Copy @Handles'; }, 1200);
      return;
    }
    try {
      await navigator.clipboard.writeText(handles.join(' '));
      copyHandlesBtn.textContent = `✓ ${handles.length} copied`;
      setTimeout(() => { copyHandlesBtn.textContent = 'Copy @Handles'; }, 1200);
    } catch {}
  });
  bar.append(kwInput, copyHandlesBtn);

  const saveHookBtn = document.createElement('button');
  saveHookBtn.type = 'button';
  saveHookBtn.className = 'ig-insights-intel-chip';
  saveHookBtn.textContent = 'Save Hook';
  saveHookBtn.addEventListener('click', async () => {
    try {
      const postUrl = window.location.href.split('?')[0];
      const authorLink = root.querySelector('header a[href^="/"]');
      const author = authorLink ? authorLink.getAttribute('href').replace(/\//g, '') : 'creator';
      const captionRaw = (allItems[0]?.innerText || root.innerText || '').split('\n').slice(0, 3).join(' ').trim();
      const hook = captionRaw.slice(0, 140) || postUrl;
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      cur.swipeFile = Array.isArray(cur.swipeFile) ? cur.swipeFile : [];
      if (!cur.swipeFile.some((s) => s.url === postUrl)) {
        cur.swipeFile.unshift({
          url: postUrl,
          author,
          hook,
          category: postUrl.includes('/reel/') ? 'Reels' : 'Posts',
          savedAt: Date.now(),
        });
        cur.swipeFile = cur.swipeFile.slice(0, 100);
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
      saveHookBtn.textContent = '✓ Saved';
      setTimeout(() => { saveHookBtn.textContent = 'Save Hook'; }, 1200);
    } catch {}
  });
  bar.appendChild(saveHookBtn);

  const pinNoteBtn = document.createElement('button');
  pinNoteBtn.type = 'button';
  pinNoteBtn.className = 'ig-insights-intel-chip';
  pinNoteBtn.textContent = 'Pin to Note';
  pinNoteBtn.addEventListener('click', async () => {
    try {
      const postUrl = window.location.href.split('?')[0];
      const authorLink = root.querySelector('header a[href^="/"]');
      const pAuthor = (authorLink ? authorLink.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();
      if (!pAuthor) return;
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, notes: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.notes = acc.notes || {};
      const existing = acc.notes[pAuthor] || '';
      if (!existing.includes(postUrl)) {
        acc.notes[pAuthor] = existing ? `${existing} | ${postUrl}` : `Ref: ${postUrl}`;
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
      pinNoteBtn.textContent = '✓ Pinned';
      setTimeout(() => { pinNoteBtn.textContent = 'Pin to Note'; }, 1200);
    } catch {}
  });
  bar.appendChild(pinNoteBtn);

  list.parentElement?.insertBefore(bar, list);
}

function enhanceDirectThread() {
  if (!window.location.pathname.startsWith('/direct')) {
    document.querySelectorAll('.ig-insights-dm-context').forEach((el) => el.remove());
    return;
  }

  const main = document.querySelector('main');
  if (!main) return;

  const reserved = new Set(['direct', 'explore', 'reels', 'accounts', 'stories', 'p', 'reel']);
  const partnerLink = Array.from(main.querySelectorAll('a[href^="/"]')).find((a) => {
    const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    return parts.length === 1 && !reserved.has(parts[0].toLowerCase()) && a.getBoundingClientRect().top < 140;
  });
  if (!partnerLink) return;

  const username = partnerLink.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0].toLowerCase();
  const existing = main.querySelector(`.ig-insights-dm-context[data-user="${username}"]`);
  if (existing) return;
  main.querySelectorAll('.ig-insights-dm-context').forEach((el) => el.remove());

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const prevDmAt = activeAcc?.lastDmAt?.[username] || 0;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? 'High Effort' :'Dry · Lean Back')
    : '';
  if (dmEffortLabel) {
    const isOrbiter = prevDmAt > 0 && (Date.now() - prevDmAt > 14 * 86400000) && dmEffortLabel.includes('Dry');
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel} (${Math.round(avgDmLen)}ch · ${dmQuestions}?)${isOrbiter ? ' · Orbiter' :''}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);

    const banterBtn = document.createElement('button');
    banterBtn.type = 'button';
    banterBtn.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    banterBtn.dataset.user = username;
    banterBtn.style.cssText = 'position:fixed;top:96px;right:20px;z-index:9999;cursor:pointer;';
    banterBtn.textContent = 'Playful Lead';
    banterBtn.title = 'Generate & copy a confident, playful reply (non-defensive)';
    banterBtn.addEventListener('click', async () => {
      banterBtn.textContent = ' ...';
      const lastMsg = dmTexts[dmTexts.length - 1] || '';
      const replies = await generateOnDeviceReplies(`Instagram DM from @${username}: "${lastMsg}". Write playful, confident, non-defensive replies.`, [
        "You're cute when you act curious — let's grab coffee this week",
        'Less texting, more in-person energy. Free Thursday evening?',
        'Good energy. Tell me something unexpected about your week',
      ]);
      const pick = replies[Math.floor(Math.random() * replies.length)] || replies[0];
      try { await navigator.clipboard.writeText(pick); } catch {}
      banterBtn.textContent = 'Copied!';
      showInsightsToast(`Copied:"${pick}"`);
      setTimeout(() => { banterBtn.textContent = 'Playful Lead'; }, 1800);
    });
    main.appendChild(banterBtn);

    const breatheBtn = document.createElement('button');
    breatheBtn.type = 'button';
    breatheBtn.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    breatheBtn.dataset.user = username;
    breatheBtn.style.cssText = 'position:fixed;top:128px;right:20px;z-index:9999;cursor:pointer;';
    breatheBtn.textContent = 'Breathe';
    breatheBtn.title = 'Outcome-detachment reset: control your frame, not their reply';
    breatheBtn.addEventListener('click', () => {
      showInsightsToast('Breathe. Control your frame & actions — never chase an outcome.');
    });
    main.appendChild(breatheBtn);
  }
  if (Date.now() - prevDmAt > 6 * 3600 * 1000) {
    safeStorageGet(STORAGE_KEY).then((res) => {
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return;
      acc.lastDmAt = acc.lastDmAt || {};
      acc.lastDmAt[username] = Date.now();
      return chrome.storage.local.set({ [STORAGE_KEY]: cur });
    }).catch(() => {});
  }
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const isFollower = latestSnap ? (latestSnap.followers || []).some((u) => u.username === username) : false;
  const isFollowing = latestSnap ? (latestSnap.following || []).some((u) => u.username === username) : false;
  const tag = activeAcc?.tags?.[username] || '';
  const note = activeAcc?.notes?.[username] || '';

  const strip = document.createElement('div');
  strip.className = 'ig-insights-dm-context';
  strip.dataset.user = username;

  const statusText = latestSnap
    ? (isFollower && isFollowing ? 'Mutual' : isFollower ? 'Follows you' : isFollowing ? 'Not back' : 'New')
    : 'No snapshot';
  const info = document.createElement('span');
  info.textContent = `@${username} · ${statusText}${tag ? ` · [${tag}]` : ''}${note ? ` · "${note.slice(0, 48)}${note.length > 48 ? '…' : ''}"` : ''}`;
  strip.appendChild(info);

  const tplSel = document.createElement('select');
  tplSel.className = 'ig-insights-seg-select';
  tplSel.style.cssText = 'border:1px solid #2b313a;border-radius:999px;padding:3px 8px;font-size:11px;';
  for (const [val, label] of [
    ['intro', 'Intro'],
    ['paid', 'Paid Pitch'],
    ['affiliate', 'Affiliate Test'],
    ['invoice', 'Invoice Nudge'],
    ['reply', 'Collab Reply'],
  ]) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = label;
    tplSel.appendChild(o);
  }

  const draftBtn = document.createElement('button');
  draftBtn.type = 'button';
  draftBtn.className = 'ig-insights-intel-chip good';
  draftBtn.textContent = 'Insert';
  draftBtn.addEventListener('click', async () => {
    const templates = {
      intro: note
        ? `Hey @${username}! Following up on ${note.slice(0, 40)} — hope your week is going great!`
        : `Hey @${username}! Loved your recent posts — wanted to connect here.`,
      paid: `Hey @${username}! We love your content & engagement. Are you open to a paid Reel/Carousel collab this month?`,
      affiliate: `Hey @${username}! Would love to send you our product + a 15% affiliate code so you earn on every order. Interested?`,
      invoice: `Hey! Just checking in on our invoice for @${username} — could you share an update on the payout date?`,
      reply: `Hey @${username}! Thanks for reaching out — sharing the details & link right here:`,
    };
    const opener = templates[tplSel.value] || templates.intro;
    const box = document.querySelector('div[role="textbox"][contenteditable="true"], textarea[placeholder*="Message"]');
    if (box) {
      box.focus();
      document.execCommand('insertText', false, opener);
      draftBtn.textContent = 'Drafted';
    } else {
      try {
        await navigator.clipboard.writeText(opener);
        draftBtn.textContent = 'Copied';
      } catch {}
    }
    setTimeout(() => { draftBtn.textContent = 'Insert'; }, 1200);
  });
  strip.append(tplSel, draftBtn);


  const suggestBtn = document.createElement('button');
  suggestBtn.type = 'button';
  suggestBtn.className = 'ig-insights-intel-chip';
  suggestBtn.textContent = 'Suggest Reply';
  suggestBtn.addEventListener('click', () => {
    const existing = document.getElementById('ig-dm-helper-pop');
    if (existing) { existing.remove(); return; }
    openDmPersonaHelper(username);
  });
  strip.appendChild(suggestBtn);

  const needsReply = Boolean(activeAcc?.dmNeedsReply?.[username]);
  const replyFlagBtn = document.createElement('button');
  replyFlagBtn.type = 'button';
  replyFlagBtn.className = `ig-insights-intel-chip${needsReply ? ' good' : ''}`;
  replyFlagBtn.textContent = needsReply ? 'Flagged' : 'Needs Reply';
  replyFlagBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], dmNeedsReply: {} }], activeAccountId: 'default' };
      const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
      const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
      if (!acc) return;
      acc.dmNeedsReply = acc.dmNeedsReply || {};
      if (acc.dmNeedsReply[username]) delete acc.dmNeedsReply[username];
      else acc.dmNeedsReply[username] = Date.now();
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  strip.appendChild(replyFlagBtn);

  const headerContainer = partnerLink.closest('div[style], header') || partnerLink.parentElement?.parentElement;
  if (headerContainer && headerContainer.parentElement) {
    headerContainer.parentElement.insertBefore(strip, headerContainer.nextSibling);
  }
}

