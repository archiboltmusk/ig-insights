// IG Insights — Feed Suggested Tags & Reels Overlay
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals at runtime: cachedState, showInsightsToast,
// sendStatePatch, classifyContentPrRisk.

function enhanceFeedAndSuggestedTags() {
  if (window.location.pathname.startsWith('/direct')) return;

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const tagsObj = activeAcc?.tags || {};
  const wlSet = new Set(activeAcc?.whitelist || []);
  const prFlagsFeed = activeAcc?.prFlags || {};
  const mutedFeed = activeAcc?.mutedProfiles || {};
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const prFlagsMap = activeAcc?.prFlags || {};
  const wlSetModal = new Set(activeAcc?.whitelist || []);
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);

  // 1. Home Feed Article Headers
  document.querySelectorAll('main article').forEach((article) => {
    if (article.dataset.igInsightsFeedTagged) return;
    const headerText = (article.querySelector('header')?.innerText || '').trim();
    if (/\b(Sponsored|Paid partnership)\b/i.test(headerText) || /\bSuggested for you\b/i.test(article.innerText.slice(0, 140))) {
      article.dataset.igInsightsSponsored = '1';
    }
    const authorLink = Array.from(article.querySelectorAll('a[href^="/"]')).find((a) => {
      if (a.querySelector('img')) return false;
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      return parts.length === 1 && !reserved.has(parts[0].toLowerCase());
    });
    if (!authorLink) return;
    article.dataset.igInsightsFeedTagged = '1';

    const u = (authorLink.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0].toLowerCase();
    const rowNativeBtnTxt = (Array.from(article.querySelectorAll('button')).find((b) => !b.closest('.ig-insights-modal-act'))?.textContent || '').trim();
    const isF = followerSet.has(u) || /^Follow\s+Back$/i.test(rowNativeBtnTxt);
    const isFg = followingSet.has(u) || /^Following\b/i.test(rowNativeBtnTxt);
    const isTaggedUnf = tagsObj[u] === 'Unfollow';
    const isPrFeed = Boolean(prFlagsFeed[u] && !wlSet.has(u));
    const isMutedFeed = Boolean(mutedFeed[u] || tagsObj[u] === 'Muted');
    if (isMutedFeed) article.dataset.igInsightsMuted = '1';
    const isNotBack = Boolean((latestSnap && !isF && isFg) || isTaggedUnf || isPrFeed);
    if (isNotBack) article.dataset.igInsightsNotback = '1';
    if (isPrFeed) {
      article.dataset.igInsightsPr = '1';
      article.querySelectorAll('img, video').forEach((media) => {
        if (media.closest('header')) return;
        const r = media.getBoundingClientRect();
        if (r.width >= 140) {
          media.style.filter = 'blur(18px)';
          media.style.transition = 'filter 0.2s ease';
          media.dataset.igInsightsBlurred = '1';
        }
      });
      article.querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]').forEach((svg) => {
        const btn = svg.closest('button, div[role="button"]');
        if (btn && !btn.dataset.igInsightsLikeGuard) {
          btn.dataset.igInsightsLikeGuard = '1';
          btn.style.outline = '1.5px solid rgba(239, 68, 68, 0.75)';
          btn.style.borderRadius = '50%';
          btn.title = 'PR Risk — liking this post is blocked by PR Like-Guard';
        }
      });
    }

    const parts = [];
    let tone = (isTaggedUnf || isPrFeed) ? 'warn' : '';
    if (latestSnap) {
      if (isF && isFg) {
        const zcmFeed = window.__odysseyCore?.evaluateZeroContextMutual?.({
          username: u,
          isMutual: true,
          tags: tagsObj,
          notes: activeAcc?.notes,
          whitelist: activeAcc?.whitelist,
          dmNeedsReply: activeAcc?.dmNeedsReply,
          lastDmAt: activeAcc?.lastDmAt,
          followReasons: activeAcc?.followReasons,
          lastInteractionAt: activeAcc?.lastInteractionAt,
          followedAt: activeAcc?.followedAt,
        });
        if (zcmFeed?.isZeroContext) { parts.push('0-Context'); tone = 'warn'; }
        else { parts.push('Mutual'); tone = 'good'; }
      }
      else if (isF) { parts.push('Follows you'); tone = 'good'; }
      else if (isFg) { parts.push('Not back'); tone = 'warn'; }
    }
    if (isPrFeed) { parts.push('PR Risk'); tone = 'warn'; }
    const isPeerFeed = /\b(dr[._]|phd|md\b|founder|engineer|writer|author|artist|educator)\b/i.test(`${u} ${headerText}`);
    if (verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u)) parts.push('Doc');
    else if (isPeerFeed && !isPrFeed) { parts.push('Peer'); if (!tone) tone = 'good'; }
    if (tagsObj[u]) parts.push(tagsObj[u]);
    if (wlSet.has(u)) parts.push('WL');

    if (parts.length > 0 && !authorLink.parentElement?.querySelector('.ig-insights-modal-pill')) {
      const pill = document.createElement('span');
      pill.className = `ig-insights-modal-pill${tone ? ` ${tone}` : ''}`;
      pill.textContent = parts.join(' · ');
      authorLink.insertAdjacentElement('afterend', pill);
    }

    if (!authorLink.parentElement?.querySelector('.ig-insights-feed-why')) {
      const whyFeedBtn = document.createElement('button');
      whyFeedBtn.type = 'button';
      whyFeedBtn.className = 'ig-insights-modal-pill ig-insights-feed-why';
      whyFeedBtn.style.cursor = 'pointer';
      whyFeedBtn.textContent = '?';
      whyFeedBtn.title = `Why do I follow @${u}?`;
      whyFeedBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const reason = activeAcc?.followReasons?.[u] || activeAcc?.notes?.[u] || (activeAcc?.followedAt?.[u] ? `Followed ${new Date(activeAcc.followedAt[u]).toLocaleDateString()}` : 'No saved context — pre-snapshot follow');
        showInsightsToast(`@${u}: ${reason}`);
      });
      authorLink.parentElement?.appendChild(whyFeedBtn);
    }

    if ((isFg || isNotBack) && !authorLink.parentElement?.querySelector('.ig-insights-feed-quicktag')) {
      const qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 'ig-insights-modal-pill ig-insights-feed-quicktag';
      qBtn.style.cursor = 'pointer';
      qBtn.textContent = tagsObj[u] === 'Unfollow' ? 'Unfollow ✓' : 'Cut';
      qBtn.title = `Quick-tag @${u} as Unfollow`;
      qBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await window.__odysseyCore?.sendStatePatch?.({ op: 'toggleTag', username: u, tag: 'Unfollow', toggle: true });
        showInsightsToast(`Updated Unfollow tag for @${u}`);
      });
      authorLink.parentElement?.appendChild(qBtn);
    }
  });

  // 2. Suggested-for-You Sidebar & Profile Carousel
  const suggestedContainers = Array.from(document.querySelectorAll('div, aside, section')).filter((el) => {
    const t = el.innerText || '';
    const r = el.getBoundingClientRect();
    return t.includes('Suggested for you') && el.querySelectorAll('a[href^="/"]').length >= 2 && r.width > 180 && r.height < 650;
  });
  const aside = suggestedContainers[suggestedContainers.length - 1] || null;
  if (aside) {
    Array.from(aside.querySelectorAll('a[href^="/"]')).forEach((a) => {
      if (a.querySelector('img')) return;
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      if (parts.length !== 1 || reserved.has(parts[0].toLowerCase())) return;
      const row = a.closest('li') || a.parentElement?.parentElement?.parentElement;
      if (!row || row.querySelector('.ig-insights-modal-pill')) return;
      const u = parts[0].toLowerCase();
      const rowText = row.innerText || '';
      if (/\b(Switch|See all)\b/i.test(rowText)) return;
      const isDoc = verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b)\b/i.test(rowText);
      const isPeerSug = !isDoc && /\b(phd|iit|iim|scientist|founder|engineer|writer|author|artist|educator|professor)\b/i.test(rowText);
      const hasMut = /followed by/i.test(rowText);
      const isF = followerSet.has(u);
      const isFg = followingSet.has(u);
      const badges = [];
      let tone = '';
      if (isF && isFg) { badges.push('Mutual'); tone = 'good'; }
      else if (isF) { badges.push('Follows you'); tone = 'good'; }
      if (isDoc) { badges.push('Doc'); tone = 'good'; }
      else if (isPeerSug) { badges.push('★ Peer'); tone = 'good'; }
      else if (hasMut) { badges.push('Mutuals'); tone = 'good'; }
      if (badges.length === 0) return;

      const pill = document.createElement('span');
      pill.className = `ig-insights-modal-pill${tone ? ` ${tone}` : ''}`;
      pill.textContent = badges.join(' · ');
      a.insertAdjacentElement('afterend', pill);
    });
  }
}

function enhanceReelsOverlay() {
  if (!window.location.pathname.startsWith('/reels')) return;
  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);

  document.querySelectorAll('main a[href^="/"]').forEach((a) => {
    if (a.closest('nav, header, div[role="dialog"]') || a.querySelector('img')) return;
    const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (parts.length !== 1) return;
    const u = parts[0].toLowerCase();
    if (reserved.has(u)) return;
    const row = a.closest('div') || a.parentElement;
    if (!row) return;

    if (!row.querySelector('.ig-insights-modal-pill')) {
      const badges = [];
      let tone = '';
      if (latestSnap) {
        const isF = followerSet.has(u);
        const isFg = followingSet.has(u);
        if (isF && isFg) { badges.push('Mutual'); tone = 'good'; }
        else if (isF) { badges.push('Follows you'); tone = 'good'; }
        else if (isFg) { badges.push('Not back'); tone = 'warn'; }
      }
      const nearText = (a.closest('section, article, div')?.innerText || '').slice(0, 260);
      const reelWrap = a.closest('section, article') || row.parentElement?.parentElement;
      const reelContentPr = classifyContentPrRisk(`${u} ${nearText}`);
      const reelAdultPr = /\b(moan(?:ing)?|yoni|tantric|(?:sensual|erotic|boob|pussy)\s*massage|boob(?:s|ies)?|pussy|fingering|horny|asmr\s*moan|onlyfans|lingerie|boudoir|nsfw)\b/i.test(`${u} ${nearText}`);
      const reelTrendPr = /(#(?:spicy|vip|18\+|onlyfans|linkinbio|dmforpromo|followforfollow|thirsttrap|baddie|lingerie)|link\s*in\s*bio|dm\s*for\s*(?:promo|collab|vip)|subscribe\s*to\s*my)/i.test(nearText);
      const toggleReelBlur = (wrap, forceBlur) => {
        const video = wrap?.querySelector('video');
        if (!video) return false;
        const next = typeof forceBlur === 'boolean' ? forceBlur : wrap.dataset.igInsightsBlurred !== '1';
        video.style.filter = next ? 'blur(22px) brightness(0.65)' : '';
        video.style.transition = 'filter 0.2s ease';
        wrap.dataset.igInsightsBlurred = next ? '1' : '0';
        return next;
      };
      if (knownPrRiskUsers.has(u) || reelContentPr || reelAdultPr || reelTrendPr) {
        if (reelWrap) {
          reelWrap.dataset.igInsightsPr = '1';
          toggleReelBlur(reelWrap, true);
        }
        badges.push(reelContentPr ? `${reelContentPr.category}`: (reelTrendPr ? 'Promo/Trend' :'PR'));
        tone = 'warn';
      } else if (verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b|medicine|neet|usmle|pgimer|aiims)\b/i.test(nearText)) {
        badges.push('Doc');
        if (!tone) tone = 'good';
      }
      if (badges.length > 0) {
        const pill = document.createElement('span');
        pill.className = `ig-insights-modal-pill${tone ? ` ${tone}` : ''}`;
        pill.style.marginTop = '3px';
        pill.style.marginLeft = '4px';
        pill.textContent = badges.join(' · ');
        a.insertAdjacentElement('afterend', pill);
      }
    }

    const followBtn = Array.from(row.parentElement?.querySelectorAll('button, [role="button"]') || []).find(
      (b) => /^(Follow|Follow Back)$/i.test((b.textContent || '').trim())
    );
    const anchorTarget = followBtn || a;
    if (anchorTarget && !row.parentElement?.querySelector('.ig-insights-reels-pr-btn')) {
      const reelWrap = a.closest('section, article') || row.parentElement?.parentElement;
      const nearText = (a.closest('section, article, div')?.innerText || '').slice(0, 260);
      const setReelBlurState = (blurred) => {
        const video = reelWrap?.querySelector('video');
        if (!video) return false;
        video.style.filter = blurred ? 'blur(22px) brightness(0.65)' : '';
        video.style.transition = 'filter 0.2s ease';
        reelWrap.dataset.igInsightsBlurred = blurred ? '1' : '0';
        blurBtn.textContent = blurred ? 'Unblur' :'Blur';
        return blurred;
      };
      const sampleReelVisual = async (video) => {
        let frameBlob = null;
        let skinRatio = 0;
        try {
          if (video && video.videoWidth > 0 && video.videoHeight > 0) {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = Math.max(90, Math.round((video.videoHeight / video.videoWidth) * 160));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
              let skinPixels = 0;
              const totalPixels = canvas.width * canvas.height;
              for (let i = 0; i < imgData.length; i += 4) {
                const r = imgData[i];
                const g = imgData[i + 1];
                const b = imgData[i + 2];
                if (r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15 && (Math.max(r, g, b) - Math.min(r, g, b)) > 15) {
                  skinPixels += 1;
                }
              }
              skinRatio = skinPixels / totalPixels;
              frameBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
            }
          }
        } catch {}
        return { frameBlob, skinRatio };
      };
      const persistReelPrFlag = async () => {
        knownPrRiskUsers.add(u);
        if (reelWrap) reelWrap.dataset.igInsightsPr = '1';
        prBtn.textContent = 'PR';
        setReelBlurState(true);
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
          const acc = (cur.accounts || []).find((x) => x.id === cur.activeAccountId) || cur.accounts?.[0];
          if (!acc) return;
          acc.prFlags = acc.prFlags || {};
          acc.tags = acc.tags || {};
          acc.prFlags[u] = Date.now();
          acc.tags[u] = 'PR Risk';
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          showInsightsToast(`Flagged @${u} -> PR Risk`);
        } catch {}
      };

      const prBtn = document.createElement('button');
      prBtn.type = 'button';
      prBtn.className = 'ig-insights-intel-chip ig-insights-reels-pr-btn';
      prBtn.style.cssText = 'margin-left:6px;padding:2px 7px;font-size:11px;';
      prBtn.textContent = knownPrRiskUsers.has(u) ? 'PR' :'PR';
      prBtn.title = `Flag @${u} as PR Risk (blocks public likes/follows & blurs video)`;
      prBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await persistReelPrFlag();
      });

      const blurBtn = document.createElement('button');
      blurBtn.type = 'button';
      blurBtn.className = 'ig-insights-intel-chip ig-insights-reels-blur-btn';
      blurBtn.style.cssText = 'margin-left:4px;padding:2px 7px;font-size:11px;';
      blurBtn.textContent = reelWrap?.dataset.igInsightsBlurred === '1' ? 'Unblur' :'Blur';
      blurBtn.title = 'Toggle video blur for this Reel';
      blurBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setReelBlurState(reelWrap?.dataset.igInsightsBlurred !== '1');
      });

      const aiBtn = document.createElement('button');
      aiBtn.type = 'button';
      aiBtn.className = 'ig-insights-intel-chip ig-insights-reels-ai-btn';
      aiBtn.style.cssText = 'margin-left:4px;padding:2px 7px;font-size:11px;';
      aiBtn.textContent = 'AI';
      aiBtn.title = 'Run on-device AI PR Risk check on this Reel';
      aiBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        aiBtn.textContent = ' ...';
        const video = reelWrap?.querySelector('video');
        const { frameBlob, skinRatio } = await sampleReelVisual(video);

        const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
        if (lm && typeof lm.create === 'function') {
          try {
            const session = await lm.create({ expectedInputs: frameBlob ? [{ type: 'image' }, { type: 'text' }] : [{ type: 'text' }] }).catch(() => lm.create());
            const promptText = `Classify this Instagram Reel as RISK (thirst-trap, cleavage/NSFW, promo/OnlyFans, engagement-bait) or SAFE. Reply with one word: RISK or SAFE.\nAccount: @${u}\nContext: "${nearText.slice(0, 220)}"`;
            const raw = frameBlob
              ? await session.prompt([{ role: 'user', content: [{ type: 'text', value: promptText }, { type: 'image', value: frameBlob }] }]).catch(() => session.prompt(promptText))
              : await session.prompt(promptText);
            const verdict = String(raw || '').trim().toUpperCase();
            if (verdict.includes('RISK') || skinRatio >= 0.42) {
              aiBtn.textContent = 'RISK';
              await persistReelPrFlag();
              return;
            }
            aiBtn.textContent = 'Safe';
            showInsightsToast(`AI: @${u} looks safe`);
            return;
          } catch {}
        }

        if (skinRatio >= 0.42) {
          aiBtn.textContent = 'RISK';
          await persistReelPrFlag();
        } else {
          aiBtn.textContent = 'AI';
          showInsightsToast('Chrome Built-in AI unavailable — use PR or Blur manually');
        }
      });

      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'ig-insights-intel-chip ig-insights-reels-skip-btn';
      skipBtn.style.cssText = 'margin-left:4px;padding:2px 7px;font-size:11px;';
      const isAutoSkipOn = () => {
        try { return localStorage.getItem('ig_insights_reels_autoskip') === '1'; } catch { return false; }
      };
      const syncSkipBtn = () => {
        skipBtn.textContent = isAutoSkipOn() ? '⏭ Skip: On' : '⏭ Skip: Off';
      };
      syncSkipBtn();
      skipBtn.title = 'Auto-skip PR / Visual Risk Reels';
      skipBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const next = !isAutoSkipOn();
        try { localStorage.setItem('ig_insights_reels_autoskip', next ? '1' : '0'); } catch {}
        syncSkipBtn();
        showInsightsToast(next ? '⏭ Auto-Skip PR Reels: ON' : '⏭ Auto-Skip PR Reels: OFF');
      });

      const triggerAutoSkipIfEnabled = () => {
        if (!isAutoSkipOn()) return;
        const nextBtn = document.querySelector('button[aria-label*="Next" i], svg[aria-label*="Down chevron" i]')?.closest('button')
          || document.querySelector('button[aria-label*="Down" i]');
        if (nextBtn) nextBtn.click();
        else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
      };

      [prBtn, blurBtn, aiBtn, skipBtn].forEach((btn) => {
        btn.style.position = 'relative';
        btn.style.zIndex = '5';
      });
      anchorTarget.insertAdjacentElement('afterend', skipBtn);
      anchorTarget.insertAdjacentElement('afterend', aiBtn);
      anchorTarget.insertAdjacentElement('afterend', blurBtn);
      anchorTarget.insertAdjacentElement('afterend', prBtn);

      if (reelWrap && reelWrap.dataset.igInsightsAutoVisualChecked !== u) {
        reelWrap.dataset.igInsightsAutoVisualChecked = u;
        if (reelWrap.dataset.igInsightsPr === '1') {
          setTimeout(triggerAutoSkipIfEnabled, 450);
        } else {
          [500, 2000, 4000].forEach((delay) => {
            setTimeout(async () => {
              if (reelWrap.dataset.igInsightsPr === '1') return;
              const video = reelWrap.querySelector('video');
              const { skinRatio } = await sampleReelVisual(video);
              if (skinRatio >= 0.42) {
                reelWrap.dataset.igInsightsPr = '1';
                setReelBlurState(true);
                prBtn.textContent = 'Visual Risk';
                triggerAutoSkipIfEnabled();
              }
            }, delay);
          });
        }
      }
    }
    if (followBtn && !followBtn.dataset.igInsightsReelsFollowBound) {
      followBtn.dataset.igInsightsReelsFollowBound = '1';
      followBtn.addEventListener('click', async () => {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY];
          const acc = (cur?.accounts || []).find((x) => x.id === cur?.activeAccountId) || cur?.accounts?.[0];
          if (acc) {
            acc.followedAt = acc.followedAt || {};
            acc.followedAt[u] = Date.now();
            acc.followReasons = acc.followReasons || {};
            if (!acc.followReasons[u]) acc.followReasons[u] = 'From Reel';
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          }
          await syncLatestSnapshotUser(u, { addFollowing: true });
        } catch {}
      });
    }
  });
}

