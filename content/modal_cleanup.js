// IG Insights — Follow List Modal & Cleanup HUD
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals at runtime: cachedState, showInsightsToast,
// getProfileUsernameFromPath, sendStatePatch, safeStorageGet.

function enhanceFollowListModal() {
  const dialog = document.querySelector('div[role="dialog"]');
  if (!dialog) return;

  const firstLine = (dialog.innerText || '').trim().split('\n')[0]?.trim() || '';
  if (
    !/^(Following|Followers|Likes)$/i.test(firstLine)
    || dialog.querySelector('input[placeholder*="comment" i], textarea[placeholder*="comment" i]')
  ) return;
  const heading = firstLine;

  if (!dialog.dataset.igInsightsModalFilter) {
    dialog.dataset.igInsightsModalFilter = 'all';
  }
  const modalAvatarBatch = [];
  for (const link of dialog.querySelectorAll('a[href^="/"]')) {
    const img = link.querySelector('img');
    if (!img) continue;
    const m = (link.getAttribute('href') || '').match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
    if (!m) continue;
    const src = img.currentSrc || img.src || '';
    if (src.startsWith('http')) modalAvatarBatch.push([m[1], src]);
  }
  if (modalAvatarBatch.length > 0) cacheAvatarBatch(modalAvatarBatch);
  const ownModalUser = getOwnInstagramUsername();
  const profModalUser = getProfileUsernameFromPath();
  if ((/^Following$/i.test(heading) && ownModalUser && profModalUser && profModalUser !== ownModalUser)
    || (/^Followers$/i.test(heading) && ownModalUser && profModalUser === ownModalUser)) {
    const isOwnFollowersModal = /^Followers$/i.test(heading) && profModalUser === ownModalUser;
    const runSelfCheck = () => {
      const searchInp = dialog.querySelector('input[type="search"], input[placeholder*="Search" i]');
      const typedTarget = (searchInp?.value || '').trim().replace(/^@/, '').toLowerCase();
      const targetUser = isOwnFollowersModal
        ? (typedTarget || cachedState?.pendingCheckUser || '')
        : ownModalUser;
      if (!targetUser) return;
      const foundTarget = Array.from(dialog.querySelectorAll('a[href^="/"]')).some((a) => {
        const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
        return pts.length === 1 && pts[0].toLowerCase() === targetUser;
      });
      let selfBadge = dialog.querySelector('.ig-insights-self-check-banner');
      if (foundTarget && (!isOwnFollowersModal || typedTarget)) {
        if (!selfBadge) {
          selfBadge = document.createElement('div');
          selfBadge.className = 'ig-insights-self-check-banner';
          selfBadge.style.cssText = 'padding:6px 12px;background:rgba(16,185,129,0.16);color:#6ee7b7;font-size:12px;font-weight:700;border-bottom:1px solid rgba(16,185,129,0.3);';
          dialog.querySelector('.ig-insights-modal-filter-bar')?.insertAdjacentElement('afterend', selfBadge) || dialog.prepend(selfBadge);
        }
        const syncWho = isOwnFollowersModal ? targetUser : profModalUser;
        selfBadge.textContent = `✓ @${syncWho} follows you back! (Synced to Mutual)`;
        if (!liveSyncedSelfFollowCache.has(syncWho)) {
          liveSyncedSelfFollowCache.add(syncWho);
          syncLatestSnapshotUser(syncWho, { addFollower: true });
        }
      } else if (/no results found/i.test(dialog.innerText || '') && typedTarget.includes(targetUser)) {
        if (!selfBadge) {
          selfBadge = document.createElement('div');
          selfBadge.className = 'ig-insights-self-check-banner';
          selfBadge.style.cssText = 'padding:6px 12px;background:rgba(239,68,68,0.16);color:#fca5a5;font-size:12px;font-weight:700;border-bottom:1px solid rgba(239,68,68,0.3);';
          dialog.querySelector('.ig-insights-modal-filter-bar')?.insertAdjacentElement('afterend', selfBadge) || dialog.prepend(selfBadge);
        }
        const checkWho = isOwnFollowersModal ? targetUser : profModalUser;
        selfBadge.textContent = `✕ @${checkWho} does NOT follow you back`;
      }
    };
    runSelfCheck();
    if (!dialog.dataset.igInsightsSelfObs) {
      dialog.dataset.igInsightsSelfObs = '1';
      let t = null;
      const sched = () => {
        if (t) clearTimeout(t);
        t = setTimeout(runSelfCheck, 160);
      };
      dialog.addEventListener('input', sched, true);
      const mObs = new MutationObserver(sched);
      mObs.observe(dialog, { childList: true, subtree: true });
    }
  }
  if (knownPrRiskUsers.size > 0) {
    dialog.querySelectorAll('button').forEach((rowBtn) => {
      if (rowBtn.closest('.ig-insights-modal-filter-bar, .ig-insights-follow-bar') || rowBtn.dataset.igInsightsModalRowGuard) return;
      if (!FOLLOW_BTN_RE.test((rowBtn.textContent || '').trim())) return;
      const row = rowBtn.closest('div[role="listitem"], li') || rowBtn.parentElement?.parentElement;
      const rowLink = row?.querySelector('a[href^="/"]');
      const rowUser = (rowLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
      if (rowUser && knownPrRiskUsers.has(rowUser)) {
        rowBtn.dataset.igInsightsModalRowGuard = '1';
        rowBtn.style.border = '2px solid #ef4444';
        rowBtn.title = `PR Risk (@${rowUser}) — public Follow requires confirmation`;
        bindPrRiskClickGuard(rowBtn, 'Following', rowUser, true);
      }
    });
  }
  const activeModalFilter = dialog.dataset.igInsightsModalFilter;

  if (!dialog.querySelector('.ig-insights-modal-filter-bar')) {
    const fBar = document.createElement('div');
    fBar.className = 'ig-insights-modal-filter-bar';
    fBar.style.cssText = 'position:sticky;top:0;z-index:20;display:flex;flex-wrap:wrap;gap:5px;padding:6px 12px;border-bottom:1px solid rgba(255,255,255,0.08);background:rgba(28,28,30,0.92);backdrop-filter:blur(12px);';
    for (const [fKey, fLabel] of [
      ['all', 'All'],
      ['notback', 'Not back'],
      ['expired7d', '⏳ Expired 7d+'],
      ['zeromutuals', '0 Mutuals'],
      ['inbound', 'Inbound'],
      ['mutuals', 'Mutuals'],
      ['unfollow', 'Unfollow'],
      ['pr', 'PR'],
      ['verified', '✓ Verified'],
      ['docs', 'Docs'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ig-insights-intel-chip${activeModalFilter === fKey ? ' good' : ''}`;
      b.dataset.mfilter = fKey;
      b.dataset.baseLabel = fLabel;
      b.textContent = fLabel;
      b.addEventListener('click', () => {
        dialog.dataset.igInsightsModalFilter = fKey;
        fBar.querySelectorAll('button').forEach((btn) => btn.classList.toggle('good', btn.dataset.mfilter === fKey));
        enhanceFollowListModal();
      });
      fBar.appendChild(b);
    }
    const isOwnModal = Boolean(
      document.querySelector('main header a[href*="/accounts/edit/"]')
      || /\bEdit profile\b/i.test(document.querySelector('main header')?.innerText || '')
    );
    if (isOwnModal && /\b(Followers|Following)\b/i.test(heading)) {
      const isFollowersModal = /\bFollowers\b/i.test(heading);
      const syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'ig-insights-intel-chip good';
      syncBtn.textContent = 'Sync Visible';
      syncBtn.title = `Merge visible ${isFollowersModal ? 'followers' : 'following'} into your latest snapshot`;
      syncBtn.addEventListener('click', async () => {
        try {
          const targetRole = isFollowersModal ? 'followers' : 'following';
          const reservedSync = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
          const users = [];
          const seen = new Set();
          dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
            if (a.querySelector('img')) return;
            const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
            if (pts.length !== 1) return;
            const uname = pts[0].toLowerCase();
            if (reservedSync.has(uname) || seen.has(uname)) return;
            seen.add(uname);
            users.push({
              username: uname,
              href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
              timestamp: Math.floor(Date.now() / 1000),
            });
          });
          const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
            op: 'upsertModalUsers',
            role: targetRole,
            users,
          });
          const added = Number(res?.result?.added) || 0;
          syncBtn.textContent = added > 0 ? `✓ Synced +${added}` : '✓ Up to date';
          setTimeout(() => { syncBtn.textContent = 'Sync Visible'; }, 1800);
        } catch {}
      });
      fBar.appendChild(syncBtn);

      if (knownPrRiskUsers.size > 0) {
        dialog.querySelectorAll('button').forEach((rowBtn) => {
          if (rowBtn.closest('.ig-insights-follow-bar') || rowBtn.dataset.igInsightsModalRowGuard) return;
          if (!/^Follow(\s+Back)?$/i.test((rowBtn.textContent || '').trim())) return;
          const row = rowBtn.closest('div[role="listitem"], li') || rowBtn.parentElement?.parentElement;
          const rowLink = row?.querySelector('a[href^="/"]');
          const rowUser = (rowLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
          if (rowUser && knownPrRiskUsers.has(rowUser)) {
            rowBtn.dataset.igInsightsModalRowGuard = '1';
            rowBtn.style.border = '2px solid #ef4444';
            rowBtn.title = `PR Risk (@${rowUser}) — public Follow requires confirmation`;
            bindPrRiskClickGuard(rowBtn, 'Following', rowUser, true);
          }
        });
      }

      if (isFollowersModal) {
        const spotUnfBtn = document.createElement('button');
        spotUnfBtn.type = 'button';
        spotUnfBtn.className = 'ig-insights-intel-chip warn';
        spotUnfBtn.textContent = 'Spot Unfollowers';
        spotUnfBtn.title = 'Scroll your full Followers list, then click to diff against your snapshot & detect unfollowers';
        spotUnfBtn.addEventListener('click', async () => {
          try {
            const res = await safeStorageGet(STORAGE_KEY);
            const cur = res[STORAGE_KEY];
            const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
            if (!acc || !Array.isArray(acc.snapshots) || acc.snapshots.length === 0) return;
            const latest = [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
            const reservedSpot = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
            const modalSeen = new Map();
            dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
              const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
              if (parts.length !== 1) return;
              const uname = parts[0].toLowerCase();
              if (reservedSpot.has(uname) || modalSeen.has(uname)) return;
              modalSeen.set(uname, {
                username: uname,
                href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
                timestamp: Math.floor(Date.now() / 1000),
              });
            });
            const prevFollowers = latest.followers || [];
            const prevFollowerMap = new Map(prevFollowers.map((u) => [u.username, u]));
            for (const [uname, obj] of modalSeen.entries()) {
              const prevObj = prevFollowerMap.get(uname);
              if (prevObj) modalSeen.set(uname, prevObj);
            }

            const headerEl = document.querySelector('main header');
            const expectedHeaderCount = headerEl ? extractProfileHeaderStats(headerEl)?.followers : null;
            const scrollEl = Array.from(dialog.querySelectorAll('div')).find((el) => {
              if (el.scrollHeight <= el.clientHeight + 24) return false;
              const oy = getComputedStyle(el).overflowY || '';
              return oy === 'auto' || oy === 'scroll';
            }) || dialog;
            const reachedScrollEnd = scrollEl.scrollHeight <= scrollEl.clientHeight + 24
              || (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 40);

            const guard = window.__odysseyCore?.evaluateCompleteScanGuard?.({
              capturedCount: modalSeen.size,
              expectedHeaderCount,
              snapshotCount: prevFollowers.length,
              reachedScrollEnd,
            }) || { allowDestructiveDiff: true, capturedCount: modalSeen.size, expectedCount: prevFollowers.length };

            if (!guard.allowDestructiveDiff) {
              const upRes = await window.__odysseyCore?.sendStatePatchWithResult?.({
                op: 'upsertModalUsers',
                role: 'followers',
                users: Array.from(modalSeen.values()),
              });
              const added = Number(upRes?.result?.added) || 0;
              const why = guard.reason === 'scroll_incomplete' ? 'Scroll to the very bottom' : 'Count mismatch vs profile header';
              showInsightsToast(`Partial scan (${guard.capturedCount}/${guard.expectedCount}) — Upserted${added > 0 ? `+${added}`:''} only. ${why} to diff unfollowers.`);
              return;
            }

            const missing = prevFollowers.filter((u) => !modalSeen.has(u.username));
            if (missing.length === 0) {
              await window.__odysseyCore?.sendStatePatch?.({
                op: 'upsertModalUsers',
                role: 'followers',
                users: Array.from(modalSeen.values()),
              });
              showInsightsToast('✓ 0 unfollowers spotted vs snapshot');
              return;
            }
            await window.__odysseyCore?.sendStatePatch?.({
              op: 'commitFollowersDiff',
              followers: Array.from(modalSeen.values()),
              missingUsernames: missing.map((u) => u.username),
            });
            showInsightsToast(`${missing.length} unfollower(s) spotted: ${missing.slice(0, 3).map((u) => `@${u.username}`).join(', ')}`);
          } catch {}
        });
        fBar.appendChild(spotUnfBtn);
      } else {
        const recFgBtn = document.createElement('button');
        recFgBtn.type = 'button';
        recFgBtn.className = 'ig-insights-intel-chip warn';
        recFgBtn.textContent = 'Reconcile Following';
        recFgBtn.title = 'Scroll your full Following list to the bottom, then click to reconcile unfollows done elsewhere';
        recFgBtn.addEventListener('click', async () => {
          try {
            const res = await safeStorageGet(STORAGE_KEY);
            const cur = res[STORAGE_KEY];
            const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
            if (!acc || !Array.isArray(acc.snapshots) || acc.snapshots.length === 0) return;
            const latest = [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
            const reservedFg = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
            const modalSeen = new Map();
            dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
              const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
              if (parts.length !== 1) return;
              const uname = parts[0].toLowerCase();
              if (reservedFg.has(uname) || modalSeen.has(uname)) return;
              modalSeen.set(uname, {
                username: uname,
                href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
                timestamp: Math.floor(Date.now() / 1000),
              });
            });
            const prevFollowing = latest.following || [];
            const prevFgMap = new Map(prevFollowing.map((u) => [u.username, u]));
            for (const [uname] of modalSeen.entries()) {
              const prevObj = prevFgMap.get(uname);
              if (prevObj) modalSeen.set(uname, prevObj);
            }

            const headerEl = document.querySelector('main header');
            const expectedHeaderCount = headerEl ? extractProfileHeaderStats(headerEl)?.following : null;
            const scrollEl = Array.from(dialog.querySelectorAll('div')).find((el) => {
              if (el.scrollHeight <= el.clientHeight + 24) return false;
              const oy = getComputedStyle(el).overflowY || '';
              return oy === 'auto' || oy === 'scroll';
            }) || dialog;
            const reachedScrollEnd = scrollEl.scrollHeight <= scrollEl.clientHeight + 24
              || (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 40);

            const guard = window.__odysseyCore?.evaluateCompleteScanGuard?.({
              capturedCount: modalSeen.size,
              expectedHeaderCount,
              snapshotCount: prevFollowing.length,
              reachedScrollEnd,
            }) || { allowDestructiveDiff: true, capturedCount: modalSeen.size, expectedCount: prevFollowing.length };

            if (!guard.allowDestructiveDiff) {
              const upRes = await window.__odysseyCore?.sendStatePatchWithResult?.({
                op: 'upsertModalUsers',
                role: 'following',
                users: Array.from(modalSeen.values()),
              });
              const added = Number(upRes?.result?.added) || 0;
              const why = guard.reason === 'scroll_incomplete' ? 'Scroll to the very bottom' : 'Count mismatch vs profile header';
              showInsightsToast(`Partial scan (${guard.capturedCount}/${guard.expectedCount}) — Upserted${added > 0 ? `+${added}`:''} only. ${why} to reconcile Following.`);
              return;
            }

            const missing = prevFollowing.filter((u) => !modalSeen.has(u.username));
            if (missing.length === 0) {
              await window.__odysseyCore?.sendStatePatch?.({
                op: 'upsertModalUsers',
                role: 'following',
                users: Array.from(modalSeen.values()),
              });
              showInsightsToast('✓ Following list is 100% in sync');
              return;
            }
            await window.__odysseyCore?.sendStatePatch?.({
              op: 'commitFollowingDiff',
              following: Array.from(modalSeen.values()),
              missingUsernames: missing.map((u) => u.username),
            });
            showInsightsToast(`✓ Reconciled ${missing.length} unfollowed account(s) from Following`);
          } catch {}
        });
        fBar.appendChild(recFgBtn);
      }
    }
    const exportModalCsvBtn = document.createElement('button');
    exportModalCsvBtn.type = 'button';
    exportModalCsvBtn.className = 'ig-insights-intel-chip';
    exportModalCsvBtn.textContent = '⬇ CSV';
    exportModalCsvBtn.title = 'Export currently visible/filtered accounts to CSV';
    exportModalCsvBtn.addEventListener('click', () => {
      const rows = [['username', 'status']];
      dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
        if (a.querySelector('img')) return;
        const rEl = a.closest('div[role="listitem"], li') || a.parentElement?.parentElement?.parentElement;
        if (!rEl || rEl.style.display === 'none') return;
        const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
        if (pts.length !== 1) return;
        const st = rEl.querySelector('.ig-insights-modal-pill')?.textContent || 'Visible';
        rows.push([pts[0].toLowerCase(), st.replace(/,/g, ' ')]);
      });
      const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const dl = document.createElement('a');
      dl.href = url;
      dl.download = `ig-modal-${(dialog.dataset.igInsightsModalFilter || 'all')}-${new Date().toISOString().slice(0, 10)}.csv`;
      dl.click();
      URL.revokeObjectURL(url);
      showInsightsToast(`⬇ Exported ${rows.length - 1} accounts`);
    });
    fBar.appendChild(exportModalCsvBtn);
    if (/\bFollowing\b/i.test(heading)) {
      if (window.location.search.includes('ig_modal_cleanup=1') && dialog.dataset.igInsightsCleanupAutoInit !== '1') {
        dialog.dataset.igInsightsCleanupAutoInit = '1';
        dialog.dataset.igInsightsCleanupMode = '1';
      }
      const cleanupToggleBtn = document.createElement('button');
      cleanupToggleBtn.type = 'button';
      cleanupToggleBtn.dataset.cleanupToggle = '1';
      cleanupToggleBtn.className = `ig-insights-intel-chip${dialog.dataset.igInsightsCleanupMode === '1' ? ' warn' : ''}`;
      cleanupToggleBtn.textContent = dialog.dataset.igInsightsCleanupMode === '1' ? 'Cleanup: On' :'Cleanup Mode';
      cleanupToggleBtn.title = 'Dim Mutual/Whitelisted accounts, focus next cut, and track unfollow pace right inside this modal';
      cleanupToggleBtn.addEventListener('click', () => {
        dialog.dataset.igInsightsCleanupMode = dialog.dataset.igInsightsCleanupMode === '1' ? '' : '1';
        cleanupToggleBtn.textContent = dialog.dataset.igInsightsCleanupMode === '1' ? 'Cleanup: On' :'Cleanup Mode';
        cleanupToggleBtn.classList.toggle('warn', dialog.dataset.igInsightsCleanupMode === '1');
        enhanceFollowListModal();
        if (dialog.dataset.igInsightsCleanupMode === '1') focusNextModalCutRow(dialog);
      });
      fBar.appendChild(cleanupToggleBtn);
    }
    const searchInput = dialog.querySelector('input');
    if (searchInput && searchInput.parentElement) {
      searchInput.parentElement.insertAdjacentElement('afterend', fBar);
    } else {
      dialog.prepend(fBar);
    }
  }

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const wlSet = new Set(activeAcc?.whitelist || []);
  const tagsMap = activeAcc?.tags || {};
  const savedSet = new Set((activeAcc?.savedProfiles || []).map((p) => p.username));
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const prFlagsMap = activeAcc?.prFlags || {};

  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  const userLinks = Array.from(dialog.querySelectorAll('a[href^="/"]')).filter((a) => {
    const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    return parts.length === 1 && !reserved.has(parts[0].toLowerCase()) && !a.querySelector('img');
  });

  const isCleanupActive = dialog.dataset.igInsightsCleanupMode === '1';
  if (isCleanupActive && !dialog.dataset.igInsightsCleanupCutsFirst) {
    dialog.dataset.igInsightsCleanupCutsFirst = '1';
  }
  const cutsFirstOn = isCleanupActive && dialog.dataset.igInsightsCleanupCutsFirst === '1';
  dialog.classList.toggle('ig-insights-modal-cleanup-active', isCleanupActive);
  dialog.classList.toggle('ig-insights-modal-hide-safe', isCleanupActive && dialog.dataset.igInsightsCleanupHideSafe === '1');
  dialog.classList.toggle('ig-insights-modal-cuts-first', cutsFirstOn);
  let cleanupCutsCount = 0;
  const counts = { all: 0, notback: 0, expired7d: 0, zeromutuals: 0, inbound: 0, mutuals: 0, unfollow: 0, pr: 0, verified: 0, docs: 0 };
  const followedAtMap = activeAcc?.followedAt || {};
  const nowModalMs = Date.now();
  const profileUser = getProfileUsernameFromPath();
  const ownUser = getOwnInstagramUsername();

  if (ownUser && profileUser === ownUser && /\b(Followers|Following)\b/i.test(heading) && latestSnap) {
    const isFollowersM = /\bFollowers\b/i.test(heading);
    const tKey = isFollowersM ? 'followers' : 'following';
    const curSet = isFollowersM ? followerSet : followingSet;
    const newlySeen = [];
    for (const link of userLinks) {
      const uname = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase();
      if (uname && !curSet.has(uname) && !liveNotifSyncedCache.has(`modal:${tKey}:${uname}`)) {
        liveNotifSyncedCache.add(`modal:${tKey}:${uname}`);
        newlySeen.push(uname);
      }
    }
    if (newlySeen.length > 0) {
      Promise.all(newlySeen.slice(0, 15).map((u) => syncLatestSnapshotUser(u, isFollowersM ? { addFollower: true } : { addFollowing: true }))).then((results) => {
        const cnt = results.filter(Boolean).length;
        if (cnt > 0) showInsightsToast(`Auto-synced +${cnt} ${tKey}`);
      });
    }
  }

  if (/^Following$/i.test(heading) && profileUser && ownUser && profileUser !== ownUser && !followerSet.has(profileUser) && !liveSyncedSelfFollowCache.has(profileUser)) {
    const seesOwnHandle = userLinks.some((a) => {
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      return parts[0]?.toLowerCase() === ownUser;
    });
    if (seesOwnHandle) {
      liveSyncedSelfFollowCache.add(profileUser);
      syncLatestSnapshotUser(profileUser, { addFollower: true }).then((ok) => {
        if (ok) showInsightsToast(`@${profileUser} follows you! Synced live`);
      });
    }
  }
  if (/^Followers$/i.test(heading) && profileUser && ownUser && profileUser !== ownUser && !followingSet.has(profileUser) && !liveSyncedSelfFollowCache.has(`fg:${profileUser}`)) {
    const seesOwnHandle = userLinks.some((a) => {
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      return parts[0]?.toLowerCase() === ownUser;
    });
    if (seesOwnHandle) {
      liveSyncedSelfFollowCache.add(`fg:${profileUser}`);
      syncLatestSnapshotUser(profileUser, { addFollowing: true });
    }
  }

  for (const link of userLinks) {
    const row = link.closest('div[role="listitem"]') || link.parentElement?.parentElement?.parentElement;
    if (!row) continue;

    const u = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0].toLowerCase();
    const rowText = row.innerText || '';
    const isDoc = verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b|pgimer|aiims)\b/i.test(rowText);
    const rowNativeBtnTxt = (Array.from(row.querySelectorAll('button')).find((b) => !b.closest('.ig-insights-modal-act'))?.textContent || '').trim();
    const isF = followerSet.has(u) || /^Follow\s+Back$/i.test(rowNativeBtnTxt);
    const isFg = followingSet.has(u) || /^Following\b/i.test(rowNativeBtnTxt);
    const isMutual = Boolean(latestSnap && isF && isFg);
    const isNotBack = Boolean(latestSnap && !isF && isFg);
    const isExpired7d = Boolean(isNotBack && followedAtMap[u] && (nowModalMs - followedAtMap[u] >= 7 * 86400000));
    const isZeroMutuals = Boolean(isNotBack && !/\bfollowed by\b/i.test(rowText));
    const isInbound = Boolean((latestSnap && isF && !isFg) || /\bFollows you\b/i.test(rowText));
    const isVerifiedRow = Boolean(row.querySelector('svg[aria-label*="Verified" i]'));
    const isTaggedUnf = tagsMap[u] === 'Unfollow';
    const isPrRow = !wlSet.has(u) && Boolean(
      prFlagsMap[u]
      || knownPrRiskUsers.has(u)
      || /(onlyfans|nsfw|xxx|porn|erotic|lingerie|18plus|brazzers|pornhub|chaturbate|\b(?:bitch|slut|whore|hoe)\b)/i.test(`${u} ${rowText}`)
      || classifyContentPrRisk(`${u} ${rowText}`)
      || /🔞|🌶️/.test(rowText)
    );

    counts.all += 1;
    if (isNotBack) counts.notback += 1;
    if (isExpired7d) counts.expired7d += 1;
    if (isZeroMutuals) counts.zeromutuals += 1;
    if (isInbound) counts.inbound += 1;
    if (isMutual) counts.mutuals += 1;
    if (isTaggedUnf) counts.unfollow += 1;
    if (isPrRow) counts.pr += 1;
    if (isVerifiedRow) counts.verified += 1;
    if (isDoc) counts.docs += 1;

    if (isNotBack || isPrRow) {
      row.style.borderLeft = '2px solid rgba(239, 68, 68, 0.55)';
      row.style.paddingLeft = '6px';
    }

    if (!row.querySelector('.ig-insights-modal-pill')) {
      const pill = document.createElement('span');
      pill.className = 'ig-insights-modal-pill';

      let label = '';
      if (latestSnap) {
        if (isMutual) {
          pill.classList.add('good');
          label = 'Mutual';
        } else if (isF) {
          pill.classList.add('good');
          label = 'Follows you';
        } else if (isFg) {
          pill.classList.add('warn');
          label = 'Not back';
        }
      }
      if (isPrRow) {
        pill.classList.remove('good');
        pill.classList.add('warn');
        label = label ? `${label} · PR`:'PR';
      }

      const parts = [];
      if (label) parts.push(label);
      if (isExpired7d) parts.push('⏳ 7d+');
      if (isDoc) parts.push('Doc');
      if (wlSet.has(u)) parts.push('');
      if (parts.length) {
        pill.textContent = parts.join(' · ');
        link.insertAdjacentElement('afterend', pill);
      }

      const actWrap = pill.parentElement || link.parentElement;
      if (actWrap && !row.querySelector('.ig-insights-modal-act') && u !== ownUser) {
        const unfChip = document.createElement('button');
        unfChip.type = 'button';
        unfChip.className = `ig-insights-modal-pill ig-insights-modal-act${isTaggedUnf ? ' warn' : ''}`;
        unfChip.style.cursor = 'pointer';
        unfChip.textContent = isTaggedUnf ? '✓' :'';
        unfChip.title = `Tag @${u} as Unfollow`;
        unfChip.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || {};
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.tags = acc.tags || {};
            if (acc.tags[u] === 'Unfollow') delete acc.tags[u];
            else acc.tags[u] = 'Unfollow';
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          } catch {}
        });

        const saveChip = document.createElement('button');
        saveChip.type = 'button';
        const isSavedRow = savedSet.has(u);
        saveChip.className = `ig-insights-modal-pill ig-insights-modal-act${isSavedRow ? ' good' : ''}`;
        saveChip.style.cursor = 'pointer';
        saveChip.textContent = isSavedRow ? '★' : '☆';
        saveChip.title = `Save @${u} privately to Watchlist`;
        saveChip.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || {};
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.savedProfiles = Array.isArray(acc.savedProfiles) ? acc.savedProfiles : [];
            const idx = acc.savedProfiles.findIndex((p) => p.username === u);
            if (idx >= 0) acc.savedProfiles.splice(idx, 1);
            else acc.savedProfiles.unshift({ username: u, href: `https://www.instagram.com/${encodeURIComponent(u)}/`, timestamp: Math.floor(Date.now() / 1000) });
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          } catch {}
        });

        const wlChip = document.createElement('button');
        wlChip.type = 'button';
        const isWlRow = wlSet.has(u);
        wlChip.className = `ig-insights-modal-pill ig-insights-modal-act${isWlRow ? ' good' : ''}`;
        wlChip.style.cursor = 'pointer';
        wlChip.textContent = '';
        wlChip.title = isWlRow ? `Remove @${u} from Whitelist` : `Whitelist @${u} (protect from Unfollow)`;
        wlChip.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || {};
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.whitelist = Array.isArray(acc.whitelist) ? acc.whitelist : [];
            if (acc.whitelist.includes(u)) acc.whitelist = acc.whitelist.filter((x) => x !== u);
            else acc.whitelist.push(u);
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          } catch {}
        });

        const actsSpan = document.createElement('span');
        actsSpan.className = 'ig-insights-modal-acts';
        actsSpan.style.cssText = 'display:inline-flex;align-items:center;gap:2px;flex-shrink:0;vertical-align:middle;';
        actsSpan.append(unfChip, saveChip, wlChip);
        actWrap.appendChild(actsSpan);
      }
    }

    const hasFollowingBtn = /^Following\b/i.test(rowNativeBtnTxt);
    const isSafeProtected = wlSet.has(u) || isSafeKeywordProtected(u, rowText, activeAcc);
    const isCutRow = hasFollowingBtn && !isSafeProtected && (isTaggedUnf || isPrRow || isNotBack);
    const isSafeRow = !isCutRow;
    row.dataset.igUsername = u;
    row.classList.toggle('ig-insights-modal-row-cut', Boolean(isCleanupActive && isCutRow));
    row.classList.toggle('ig-insights-modal-row-safe', Boolean(isCleanupActive && isSafeRow));
    if (cutsFirstOn && row.parentElement && row.parentElement.style.display !== 'flex') {
      row.parentElement.style.display = 'flex';
      row.parentElement.style.flexDirection = 'column';
    }
    if (isCutRow) cleanupCutsCount += 1;

    const showRow = activeModalFilter === 'all'
      || (activeModalFilter === 'notback' && isNotBack)
      || (activeModalFilter === 'expired7d' && isExpired7d)
      || (activeModalFilter === 'zeromutuals' && isZeroMutuals)
      || (activeModalFilter === 'inbound' && isInbound)
      || (activeModalFilter === 'mutuals' && isMutual)
      || (activeModalFilter === 'unfollow' && isTaggedUnf)
      || (activeModalFilter === 'pr' && isPrRow)
      || (activeModalFilter === 'verified' && isVerifiedRow)
      || (activeModalFilter === 'docs' && isDoc);
    row.style.display = showRow ? '' : 'none';
  }

  const fBarEl = dialog.querySelector('.ig-insights-modal-filter-bar');
  if (fBarEl) {
    fBarEl.querySelectorAll('button[data-mfilter]').forEach((b) => {
      const k = b.dataset.mfilter;
      const base = b.dataset.baseLabel || b.textContent;
      const c = counts[k] ?? 0;
      b.textContent = c > 0 ? `${base} (${c})` : base;
    });
    const cToggle = fBarEl.querySelector('button[data-cleanup-toggle]');
    if (cToggle) {
      cToggle.textContent = isCleanupActive ? 'Cleanup: On' :'Cleanup Mode';
      cToggle.classList.toggle('warn', isCleanupActive);
    }
    let livePill = fBarEl.querySelector('.ig-insights-modal-live-pill');
    if (!livePill) {
      livePill = document.createElement('span');
      livePill.className = 'ig-insights-intel-chip ig-insights-modal-live-pill';
      livePill.style.cursor = 'default';
      fBarEl.appendChild(livePill);
    }
    livePill.textContent = `${modalAvatarBatch.length} av · ${counts.notback} not back`;
  }
  renderModalCleanupHud(dialog, activeAcc, cleanupCutsCount);
}

function getModalScrollContainer(dialog) {
  return Array.from(dialog?.querySelectorAll('div') || []).find((el) => {
    if (el.scrollHeight <= el.clientHeight + 24) return false;
    const oy = getComputedStyle(el).overflowY || '';
    return oy === 'auto' || oy === 'scroll';
  }) || null;
}

function focusNextModalCutRow(dialog) {
  if (!dialog) return false;
  dialog.querySelectorAll('.ig-insights-cleanup-focus').forEach((el) => el.classList.remove('ig-insights-cleanup-focus'));
  const cutRows = Array.from(dialog.querySelectorAll('.ig-insights-modal-row-cut')).filter((r) => r.style.display !== 'none');
  for (const row of cutRows) {
    const nativeBtn = Array.from(row.querySelectorAll('button')).find((b) => !b.closest('.ig-insights-modal-act, .ig-insights-modal-acts') && /^Following\b/i.test((b.textContent || '').trim()));
    if (nativeBtn) {
      dialog._igFocusedCutUser = row.dataset.igUsername || '';
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      nativeBtn.classList.add('ig-insights-cleanup-focus');
      try { nativeBtn.focus({ preventScroll: true }); } catch {}
      return true;
    }
  }
  dialog._igFocusedCutUser = '';
  const scrollEl = getModalScrollContainer(dialog);
  if (scrollEl) {
    scrollEl.scrollBy({ top: 550, behavior: 'smooth' });
    showInsightsToast('⬇ Scrolling modal to load more accounts…');
  }
  return false;
}

async function whitelistFocusedModalCutRow(dialog) {
  const uname = dialog?._igFocusedCutUser || '';
  if (!uname) {
    focusNextModalCutRow(dialog);
    return;
  }
  try {
    await window.__odysseyCore?.sendStatePatch?.({ op: 'whitelistAndClearUnfollow', username: uname });
  } catch {}
  showInsightsToast(`Whitelisted @${uname}`);
  setTimeout(() => {
    enhanceFollowListModal();
    focusNextModalCutRow(dialog);
  }, 150);
}

let modalAutoScrollTimer = null;
function toggleModalAutoScroll(dialog) {
  if (modalAutoScrollTimer) {
    clearInterval(modalAutoScrollTimer);
    modalAutoScrollTimer = null;
    renderModalCleanupHud(dialog, null, dialog.querySelectorAll('.ig-insights-modal-row-cut').length);
    return;
  }
  const scrollEl = getModalScrollContainer(dialog);
  if (!scrollEl) {
    showInsightsToast('Scroll list not ready yet');
    return;
  }
  let ticks = 0;
  modalAutoScrollTimer = setInterval(() => {
    ticks += 1;
    const activeDlg = document.querySelector('div[role="dialog"].ig-insights-modal-cleanup-active');
    const cutsNow = activeDlg ? activeDlg.querySelectorAll('.ig-insights-modal-row-cut').length : 0;
    const atBottom = scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 24;
    if (!activeDlg || cutsNow >= 35 || atBottom || ticks >= 25) {
      clearInterval(modalAutoScrollTimer);
      modalAutoScrollTimer = null;
      if (activeDlg) {
        enhanceFollowListModal();
        showInsightsToast(cutsNow >= 35 ? `✓ Loaded ${cutsNow} cuts` : '✓ Finished loading rows');
      }
      return;
    }
    scrollEl.scrollBy({ top: 480, behavior: 'smooth' });
  }, 450);
  renderModalCleanupHud(dialog, null, dialog.querySelectorAll('.ig-insights-modal-row-cut').length);
}

function renderModalCleanupHud(dialog, activeAcc, cutsVisible) {
  const existing = dialog.querySelector('.ig-insights-modal-cleanup-hud');
  if (dialog.dataset.igInsightsCleanupMode !== '1') {
    if (modalAutoScrollTimer) { clearInterval(modalAutoScrollTimer); modalAutoScrollTimer = null; }
    existing?.remove();
    return;
  }
  const acc = activeAcc || (cachedState?.accounts || []).find((a) => a.id === cachedState?.activeAccountId) || cachedState?.accounts?.[0];
  const pace = getUnfollowPaceStatus(acc);
  const rateLimited = detectInstagramRateLimitNotice();
  const lockedOut = rateLimited || pace.atHourLimit || pace.atDayLimit;
  const sessionCnt = Number(window.__odysseyModalCleanupSessionCount || 0);
  const hideSafe = dialog.dataset.igInsightsCleanupHideSafe === '1';
  const cutsFirst = dialog.dataset.igInsightsCleanupCutsFirst === '1';

  const latestSnap = acc?.snapshots?.length ? [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] : null;
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const doneSet = new Set(acc?.doneUnfollowed || []);
  const wlSet = new Set(acc?.whitelist || []);
  const pendingBacklog = (latestSnap?.following || []).filter((u) => !followerSet.has(u.username) && !doneSet.has(u.username) && !wlSet.has(u.username)).length;
  const etaDays = pendingBacklog > 0 ? Math.max(1, Math.ceil(pendingBacklog / pace.maxDay)) : 0;
  const dayPct = Math.min(100, Math.round((pace.dayCount / pace.maxDay) * 100));

  let hud = existing;
  if (!hud) {
    hud = document.createElement('div');
    hud.className = 'ig-insights-modal-cleanup-hud';
    const fBarEl = dialog.querySelector('.ig-insights-modal-filter-bar');
    if (fBarEl) fBarEl.insertAdjacentElement('afterend', hud);
    else dialog.prepend(hud);
  }
  hud.innerHTML = '';

  const stats = document.createElement('div');
  stats.className = 'ig-insights-modal-cleanup-stats';
  if (rateLimited) {
    stats.style.color = '#ff453a';
    stats.textContent = 'IG rate-limit notice detected — stop unfollowing for today';
  } else if (pace.atDayLimit || pace.atHourLimit) {
    stats.style.color = '#ff9f0a';
    stats.textContent = pace.atDayLimit
      ? `Daily limit (${pace.dayCount}/${pace.maxDay}) · ${cutsVisible} cuts visible`
      : `⏳ Cooldown (${pace.hourCount}/${pace.maxHr} hr) · next slot ${pace.nextSlotTime || `~${pace.nextSlotMin}m`}`;
  } else {
    stats.textContent = `${cutsVisible} cuts · Session: ${sessionCnt} · ${pace.hourCount}/${pace.maxHr} hr`;
  }

  const acts = document.createElement('div');
  acts.className = 'ig-insights-modal-cleanup-actions';

  const cutsFirstBtn = document.createElement('button');
  cutsFirstBtn.type = 'button';
  cutsFirstBtn.className = `ig-insights-intel-chip${cutsFirst ? ' good' : ''}`;
  cutsFirstBtn.textContent = cutsFirst ? '⬆ Cuts First' : '↕ Default Order';
  cutsFirstBtn.title = 'Float Not-Back, PR Risk, and Unfollow rows to the top';
  cutsFirstBtn.addEventListener('click', () => {
    dialog.dataset.igInsightsCleanupCutsFirst = cutsFirst ? '0' : '1';
    enhanceFollowListModal();
  });

  const hideSafeBtn = document.createElement('button');
  hideSafeBtn.type = 'button';
  hideSafeBtn.className = `ig-insights-intel-chip${hideSafe ? ' good' : ''}`;
  hideSafeBtn.textContent = hideSafe ? 'Safe Hidden (H)' :'Hide Safe (H)';
  hideSafeBtn.title = 'Hide Mutual & Whitelisted rows (Shortcut: H)';
  hideSafeBtn.addEventListener('click', () => {
    dialog.dataset.igInsightsCleanupHideSafe = hideSafe ? '' : '1';
    enhanceFollowListModal();
  });

  const scrollBtn = document.createElement('button');
  scrollBtn.type = 'button';
  scrollBtn.className = `ig-insights-intel-chip${modalAutoScrollTimer ? ' warn' : ''}`;
  scrollBtn.textContent = modalAutoScrollTimer ? '⏹ Stop Scroll' : '⏬ Load More';
  scrollBtn.title = 'Smoothly scroll modal to load more cut candidates';
  scrollBtn.addEventListener('click', () => toggleModalAutoScroll(dialog));

  const keepFocusBtn = document.createElement('button');
  keepFocusBtn.type = 'button';
  keepFocusBtn.className = 'ig-insights-intel-chip';
  keepFocusBtn.textContent = 'Keep (W)';
  keepFocusBtn.title = 'Whitelist focused account & advance (Shortcut: W)';
  keepFocusBtn.addEventListener('click', () => whitelistFocusedModalCutRow(dialog));

  const nextCutBtn = document.createElement('button');
  nextCutBtn.type = 'button';
  nextCutBtn.className = 'ig-insights-intel-chip warn';
  nextCutBtn.textContent = lockedOut ? '⏳ Cooldown' : 'Next Cut ↓ (N)';
  nextCutBtn.disabled = lockedOut;
  if (lockedOut) nextCutBtn.style.opacity = '0.45';
  nextCutBtn.title = lockedOut
    ? 'Paused for safe pace / rate-limit cooldown'
    : 'Scroll to & focus next Following button (Shortcuts: N / Space / ↓)';
  nextCutBtn.addEventListener('click', () => focusNextModalCutRow(dialog));

  acts.append(cutsFirstBtn, hideSafeBtn, scrollBtn, keepFocusBtn, nextCutBtn);

  const quotaWrap = document.createElement('div');
  quotaWrap.className = 'ig-insights-modal-quota-wrap';
  const quotaLabel = document.createElement('span');
  quotaLabel.textContent = `Today: ${pace.dayCount}/${pace.maxDay}${etaDays > 0 ? ` · Backlog ~${pendingBacklog} (~${etaDays}d left)` : ''}`;
  const quotaBar = document.createElement('div');
  quotaBar.className = 'ig-insights-modal-quota-bar';
  const quotaFill = document.createElement('div');
  quotaFill.className = 'ig-insights-modal-quota-fill';
  quotaFill.style.width = `${dayPct}%`;
  quotaBar.appendChild(quotaFill);
  quotaWrap.append(quotaLabel, quotaBar);

  hud.append(stats, acts, quotaWrap);
}

if (!window.__odysseyModalCleanupKeyBound) {
  window.__odysseyModalCleanupKeyBound = true;
  document.addEventListener('keydown', (e) => {
    const dlg = document.querySelector('div[role="dialog"].ig-insights-modal-cleanup-active');
    if (!dlg) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 'n' || k === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusNextModalCutRow(dlg);
    } else if (k === 'w') {
      e.preventDefault();
      whitelistFocusedModalCutRow(dlg);
    } else if (k === 'h') {
      e.preventDefault();
      dlg.dataset.igInsightsCleanupHideSafe = dlg.dataset.igInsightsCleanupHideSafe === '1' ? '' : '1';
      enhanceFollowListModal();
    }
  });
}

