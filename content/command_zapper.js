// IG Insights — Command Palette, Toast, Hover X-Ray & Element Zapper
// Extracted from content/ig_enhance.js. Loaded before ig_enhance.js in manifest.json.
// Depends on isolated-world globals at runtime: cachedState, currentPrefs,
// toggleCreatorDrawer, togglePrefKey, resetOdysseyHud, sendStatePatch.

function openCommandPalette() {
  const existing = document.querySelector('.ig-insights-cmd-overlay');
  if (existing) {
    existing.remove();
    return;
  }

  const overlay = document.createElement('div');
  overlay.className = 'ig-insights-cmd-overlay';
  const box = document.createElement('div');
  box.className = 'ig-insights-cmd-box';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'ig-insights-cmd-input';
  input.placeholder = 'Type a command or @username (Esc to close)…';
  const listEl = document.createElement('div');
  listEl.className = 'ig-insights-cmd-list';

  box.appendChild(input);
  box.appendChild(listEl);
  overlay.appendChild(box);

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;

  const baseCommands = [
    { label: 'Toggle Focus Mode (Alt+F)', hint: currentPrefs.focusMode ? 'On' : 'Off', run: () => togglePrefKey('focusMode') },
    { label: 'Toggle Cinema / Theater Mode (C)', hint: currentPrefs.cinemaMode ? 'On' : 'Off', run: () => togglePrefKey('cinemaMode') },
    { label: 'Toggle Clean Screenshot Mode', hint: currentPrefs.cleanView ? 'On' : 'Off', run: () => togglePrefKey('cleanView') },
    { label: 'Toggle Zen Mode', hint: currentPrefs.zenMode ? 'On' : 'Off', run: () => togglePrefKey('zenMode') },
    { label: 'Toggle Mobile Frame', hint: currentPrefs.mobileFrame ? 'On' : 'Off', run: () => togglePrefKey('mobileFrame') },
    { label: 'Toggle Wide Feed', hint: currentPrefs.wideFeed ? 'On' : 'Off', run: () => togglePrefKey('wideFeed') },
    { label: 'Toggle DM Privacy Blur', hint: currentPrefs.dmPrivacyBlur ? 'On' : 'Off', run: () => togglePrefKey('dmPrivacyBlur') },
    { label: 'Open Creator Toolkit Drawer (Alt+I)', hint: 'On-page', run: () => toggleCreatorDrawer() },
    { label: '↺ Restore All HUD Buttons & Reset Zapped', hint: 'Safety Net', run: () => resetOdysseyHud() },
    { label: 'Open Audience Dashboard', hint: 'New tab', run: () => chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' }) },
    { label: 'Open Brand Deal Pipeline', hint: 'New tab', run: () => chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/deals' }) },
    { label: 'Open Direct Messages', hint: '/direct/inbox/', run: () => { window.location.href = 'https://www.instagram.com/direct/inbox/'; } },
    { label: 'Import Data Export', hint: 'New tab', run: () => chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/import' }) },
  ];

  const userSet = new Set();
  (activeAcc?.savedProfiles || []).forEach((u) => userSet.add(u.username));
  Object.keys(activeAcc?.tags || {}).forEach((u) => userSet.add(u));
  Object.keys(activeAcc?.notes || {}).forEach((u) => userSet.add(u));
  Object.keys(activeAcc?.followUps || {}).forEach((u) => userSet.add(u));
  Object.keys(activeAcc?.dmNeedsReply || {}).forEach((u) => userSet.add(u));
  (latestSnap?.followers || []).slice(0, 150).forEach((u) => userSet.add(u.username));
  (latestSnap?.following || []).slice(0, 150).forEach((u) => userSet.add(u.username));

  const userCommands = Array.from(userSet).map((u) => {
    const tag = activeAcc?.tags?.[u] || '';
    const note = activeAcc?.notes?.[u] || '';
    const hint = [tag, note].filter(Boolean).join(' · ') || 'Open profile';
    return {
      label: `@${u}`,
      hint: hint.slice(0, 48),
      run: () => { window.location.href = `https://www.instagram.com/${encodeURIComponent(u)}/`; },
    };
  });

  const swipeCommands = (cachedState?.swipeFile || []).slice(0, 40).map((s) => ({
    label:`[${s.category}] @${s.author}: ${(s.hook || '').slice(0, 38)}`,
    hint: 'Swipe File',
    run: () => window.open(s.url, '_blank', 'noopener,noreferrer'),
  }));

  const allItems = [...baseCommands, ...userCommands, ...swipeCommands];
  let selectedIdx = 0;
  let visibleItems = [];

  const renderList = () => {
    const q = input.value.trim().toLowerCase();
    visibleItems = (q
      ? allItems.filter((it) => it.label.toLowerCase().includes(q) || it.hint.toLowerCase().includes(q))
      : baseCommands).slice(0, 12);
    selectedIdx = Math.min(selectedIdx, Math.max(0, visibleItems.length - 1));
    listEl.innerHTML = '';
    visibleItems.forEach((it, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ig-insights-cmd-item${idx === selectedIdx ? ' active' : ''}`;
      const left = document.createElement('span');
      left.textContent = it.label;
      const right = document.createElement('span');
      right.style.fontSize = '11px';
      right.style.color = '#94a3b8';
      right.textContent = it.hint;
      btn.appendChild(left);
      btn.appendChild(right);
      btn.addEventListener('click', () => {
        overlay.remove();
        it.run();
      });
      listEl.appendChild(btn);
    });
  };

  input.addEventListener('input', () => {
    selectedIdx = 0;
    renderList();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      overlay.remove();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = (selectedIdx + 1) % Math.max(1, visibleItems.length);
      renderList();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = (selectedIdx - 1 + Math.max(1, visibleItems.length)) % Math.max(1, visibleItems.length);
      renderList();
    } else if (e.key === 'Enter' && visibleItems[selectedIdx]) {
      e.preventDefault();
      const chosen = visibleItems[selectedIdx];
      overlay.remove();
      chosen.run();
    }
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });

  document.body.appendChild(overlay);
  renderList();
  input.focus();
}

window.addEventListener('keydown', async (e) => {
  const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
  const isTyping = tag === 'input' || tag === 'textarea' || e.target?.isContentEditable;

  // Cmd+K / Ctrl+K opens Spotlight Command Palette
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCommandPalette();
    return;
  }

  // Option+I (Mac) / Alt+I toggles On-Page Odyssey War Room Drawer
  if (e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'KeyI' || e.key.toLowerCase() === 'i')) {
    e.preventDefault();
    toggleCreatorDrawer();
    return;
  }

  // Option+F (Mac) / Alt+F toggles Focus Mode
  if (e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'KeyF' || e.key.toLowerCase() === 'f')) {
    e.preventDefault();
    togglePrefKey('focusMode');
    return;
  }

  if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase();
    // ? = Keyboard Shortcuts Cheatsheet
    if (e.key === '?') {
      e.preventDefault();
      const existingHelp = document.querySelector('.ig-insights-shortcuts-modal');
      if (existingHelp) { existingHelp.remove(); return; }
      const overlay = document.createElement('div');
      overlay.className = 'ig-insights-cmd-overlay ig-insights-shortcuts-modal';
      const box = document.createElement('div');
      box.className = 'ig-insights-cmd-box';
      box.style.cssText = 'padding:16px 18px;max-width:420px;display:flex;flex-direction:column;gap:8px;color:#f5f5f5;font-size:12px;';
      const rows = [
        ['Cmd / Ctrl + K', 'Open Command Palette'],
        ['Alt + I', 'Toggle Floating Insights Drawer'],
        ['J / N · K / P', 'Next / Previous Home Feed Post'],
        ['T', 'Scroll to Top'],
        ['Z', 'High-Res Lightbox Gallery (← / →)'],
        ['S', 'Save Hovered Photo'],
        ['Space · M', 'Play / Pause · Mute Visible Video'],
        ['J / L / V', 'Seek -5s / +5s / Picture-in-Picture (hover)'],
        ['C', 'Toggle Cinema Mode'],
      ];
      const title = document.createElement('strong');
      title.textContent = 'IG Insights — Keyboard Shortcuts';
      title.style.fontSize = '14px';
      box.appendChild(title);
      for (const [keyLbl, desc] of rows) {
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);';
        const ks = document.createElement('code');
        ks.textContent = keyLbl;
        ks.style.cssText = 'background:#262626;padding:2px 6px;border-radius:5px;color:#60a5fa;font-size:11px;';
        const ds = document.createElement('span');
        ds.textContent = desc;
        ds.style.color = '#a8a8a8';
        r.append(ks, ds);
        box.appendChild(r);
      }
      overlay.appendChild(box);
      overlay.addEventListener('click', (ev) => { if (ev.target === overlay) overlay.remove(); });
      window.addEventListener('keydown', function onEsc(ev) {
        if (ev.key === 'Escape') { overlay.remove(); window.removeEventListener('keydown', onEsc); }
      });
      document.body.appendChild(overlay);
      return;
    }
    // C = Cinema / Theater Mode
    if (k === 'c') {
      togglePrefKey('cinemaMode');
      return;
    }
    // Z = Quick-Zoom hovered grid post image with ← / → gallery across visible grid
    if (k === 'z' && lastHoveredGridImg && currentPrefs.photoViewer) {
      const gridImgs = Array.from(document.querySelectorAll('main a[href*="/p/"] img, main a[href*="/reel/"] img'))
        .map((img) => img.currentSrc || img.src)
        .filter(Boolean);
      const curSrc = lastHoveredGridImg.currentSrc || lastHoveredGridImg.src;
      const idx = Math.max(0, gridImgs.indexOf(curSrc));
      openPhotoLightbox(gridImgs.length > 0 ? gridImgs : curSrc, idx);
      return;
    }
    // Feed navigation: T = Top, N/J = Next post, P/K = Previous post
    if (k === 't') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (k === 'n' || k === 'p' || ((k === 'j' || k === 'k') && !lastHoveredVideo)) {
      const goNext = k === 'n' || k === 'j';
      const articles = Array.from(document.querySelectorAll('main article'));
      if (articles.length > 0) {
        const target = goNext
          ? articles.find((a) => a.getBoundingClientRect().top > 40)
          : [...articles].reverse().find((a) => a.getBoundingClientRect().top < -40);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
    }
    // Space = Play/Pause visible video, M = Mute visible video (even without hover)
    if (e.code === 'Space' && !document.querySelector('.ig-insights-lightbox, .ig-insights-cmd-overlay')) {
      const visVid = lastHoveredVideo || Array.from(document.querySelectorAll('video')).find((v) => {
        const r = v.getBoundingClientRect();
        return r.width > 120 && r.top < window.innerHeight * 0.8 && r.bottom > window.innerHeight * 0.2;
      });
      if (visVid) {
        e.preventDefault();
        if (visVid.paused) visVid.play().catch(() => {});
        else visVid.pause();
        return;
      }
    }
    if (k === 'm' && !lastHoveredVideo) {
      const visVid = Array.from(document.querySelectorAll('video')).find((v) => {
        const r = v.getBoundingClientRect();
        return r.width > 120 && r.top < window.innerHeight * 0.8 && r.bottom > window.innerHeight * 0.2;
      });
      if (visVid) {
        visVid.muted = !visVid.muted;
        return;
      }
    }
    // Z = Zoom hovered photo, S = Save hovered photo
    if (k === 'z' && currentPrefs.photoViewer && lastHoveredMediaBar) {
      const gal = resolveCarouselGallery(lastHoveredMediaBar, null);
      openPhotoLightbox(gal.list, gal.index);
      return;
    }
    if (k === 's' && currentPrefs.saveMedia && lastHoveredMediaBar) {
      downloadMediaUrl(resolveVisiblePhotoSrc(lastHoveredMediaBar, null), 'jpg');
      return;
    }
    // Turbo Profile Shortcuts: W = Whitelist, U = Tag Unfollow
    const profUser = getProfileUsernameFromPath();
    if (profUser && (k === 'w' || k === 'u')) {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (acc) {
          if (k === 'w') {
            acc.whitelist = Array.isArray(acc.whitelist) ? acc.whitelist : [];
            const idx = acc.whitelist.indexOf(profUser);
            if (idx >= 0) {
              acc.whitelist.splice(idx, 1);
              showInsightsToast(`Removed @${profUser} from Whitelist`);
            } else {
              acc.whitelist.push(profUser);
              showInsightsToast(`Whitelisted @${profUser}`);
            }
          } else {
            acc.tags = acc.tags || {};
            if (acc.tags[profUser] === 'Unfollow') {
              delete acc.tags[profUser];
              showInsightsToast(`Cleared Unfollow tag on @${profUser}`);
            } else {
              acc.tags[profUser] = 'Unfollow';
              highlightNativeFollowingButton();
              sessionCleanedCount += 1;
              showInsightsToast(`Tagged Unfollow: @${profUser} · ${sessionCleanedCount} queued`);
            }
          }
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        }
      } catch {}
      return;
    }
    // Video shortcuts J (-5s) / L (+5s) / M (mute)
    if (currentPrefs.videoPlayer && lastHoveredVideo) {
      if (k === 'j') {
        lastHoveredVideo.currentTime = Math.max(0, lastHoveredVideo.currentTime - 5);
      } else if (k === 'l') {
        lastHoveredVideo.currentTime = Math.min(lastHoveredVideo.duration || lastHoveredVideo.currentTime + 5, lastHoveredVideo.currentTime + 5);
      } else if (k === 'm') {
        lastHoveredVideo.muted = !lastHoveredVideo.muted;
      } else if (k === 'v' && document.pictureInPictureEnabled) {
        if (document.pictureInPictureElement === lastHoveredVideo) {
          document.exitPictureInPicture().catch(() => {});
        } else {
          lastHoveredVideo.requestPictureInPicture().catch(() => {});
        }
      }
    }
  }
});

function showInsightsToast(msg) {
  document.querySelectorAll('.ig-insights-toast').forEach((el) => el.remove());
  const toast = document.createElement('div');
  toast.className = 'ig-insights-toast';
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 1800);
}

// Instant @username Hover X-Ray Card
let hoverXRayTimer = null;
let hoverXRayCard = null;
const removeHoverXRay = () => {
  if (hoverXRayTimer) { clearTimeout(hoverXRayTimer); hoverXRayTimer = null; }
  if (hoverXRayCard) { hoverXRayCard.remove(); hoverXRayCard = null; }
};
document.addEventListener('mouseover', (e) => {
  const link = e.target?.closest?.('a[href^="/"]');
  if (!link || link.closest('nav, .ig-insights-profile-bar, .ig-insights-intel-card, .ig-insights-drawer')) return;
  const parts = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
  const reservedHover = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  if (parts.length !== 1 || reservedHover.has(parts[0].toLowerCase())) return;
  const u = parts[0].toLowerCase();
  if (u === getProfileUsernameFromPath()) return;

  removeHoverXRay();
  hoverXRayTimer = setTimeout(() => {
    const accs = cachedState?.accounts || [];
    const activeAcc = accs.find((a) => a.id === cachedState?.activeAccountId) || accs[0];
    if (!activeAcc) return;
    const snap = activeAcc.snapshots?.length ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0] : null;
    const isF = snap ? (snap.followers || []).some((x) => x.username === u) : false;
    const isFg = snap ? (snap.following || []).some((x) => x.username === u) : false;
    const tag = activeAcc.tags?.[u] || '';
    const reason = activeAcc.followReasons?.[u] || '';
    const note = activeAcc.notes?.[u] || '';
    const dossier = activeAcc.dossiers?.[u] || null;
    const dmTs = activeAcc.lastDmAt?.[u] || null;
    const hasCustom = Boolean(tag || reason || note || dossier || dmTs || (snap && (isF || isFg)));
    if (!hasCustom) return;

    const card = document.createElement('div');
    card.className = 'ig-insights-hover-card';
    const head = document.createElement('div');
    head.className = 'ig-insights-hover-head';
    const handle = document.createElement('span');
    handle.textContent = `@${u}`;
    const status = document.createElement('span');
    status.style.color = (isF && isFg) || isF ? '#4ade80' : isFg ? '#f87171' : '#a8a8a8';
    status.textContent = snap ? (isF && isFg ? 'Mutual' : isF ? 'Follows you' : isFg ? 'Not back' : 'New') : '';
    head.append(handle, status);
    card.appendChild(head);

    const lines = [];
    if (tag) lines.push(`Tag: ${tag}`);
    if (reason) lines.push(`Why: ${reason}`);
    if (dossier?.schoolWork) lines.push(`${dossier.schoolWork}`);
    if (dossier?.birthday) lines.push(`${dossier.birthday}`);
    if (dmTs) {
      const d = Math.max(0, Math.floor((Date.now() - dmTs) / 86400000));
      lines.push(`Last DM: ${d === 0 ? 'Today' :`${d}d ago`}`);
    }
    if (note) lines.push(`${note.slice(0, 80)}${note.length > 80 ? '…' :''}`);
    for (const l of lines) {
      const m = document.createElement('div');
      m.className = 'ig-insights-hover-meta';
      m.textContent = l;
      card.appendChild(m);
    }
    const rect = link.getBoundingClientRect();
    card.style.left = `${Math.min(window.innerWidth - 260, Math.max(8, Math.round(rect.left)))}px`;
    card.style.top = `${Math.min(window.innerHeight - 160, Math.round(rect.bottom + 6))}px`;
    document.body.appendChild(card);
    hoverXRayCard = card;
  }, 240);
}, true);
document.addEventListener('mouseout', (e) => {
  if (e.target?.closest?.('a[href^="/"]')) removeHoverXRay();
}, true);

document.addEventListener('keydown', (e) => {
  const hud = document.getElementById('ig-insights-guided-hud');
  if (!hud || !hud._guidedHandlers) return;
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'n' || e.key === 'Enter') {
    e.preventDefault();
    hud._guidedHandlers.goNext();
  } else if (k === 'w') {
    e.preventDefault();
    hud._guidedHandlers.keepAndNext();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    hud._guidedHandlers.endGuided();
  }
});

document.addEventListener('click', (e) => {
  const prArticle = e.target?.closest?.('[data-ig-insights-pr="1"]');
  const inDialog = Boolean(e.target?.closest?.('div[role="dialog"]'));
  const likeBtn = e.target?.closest?.('button, div[role="button"]');
  if (likeBtn && likeBtn.querySelector(LIKE_SVG_SEL) && !e.target?.closest?.('.ig-insights-profile-bar, .ig-insights-intel-card')) {
    if ((activeProfileIsPrRisk && (inDialog || e.target?.closest?.('main'))) || prArticle) {
      e.preventDefault();
      e.stopPropagation();
      showInsightsToast('PR Like-Guard: Like blocked (likes are public)');
      return;
    }
  }
  const followBtn = e.target?.closest?.('button');
  if (followBtn && !followBtn.closest('.ig-insights-profile-bar, .ig-insights-intel-card, .ig-insights-cmd-overlay') && FOLLOW_BTN_RE.test((followBtn.textContent || '').trim())) {
    if ((activeProfileIsPrRisk && (inDialog || e.target?.closest?.('main'))) || prArticle) {
      if (!window.confirm('PR Risk detected on this profile/post. Follow anyway?')) {
        e.preventDefault();
        e.stopPropagation();
        showInsightsToast('PR Follow-Guard: Follow blocked');
        return;
      }
    }
  }

  const btn = e.target?.closest?.('div[role="dialog"] button, div[role="dialog"] div[role="button"]');
  if (!btn || btn.closest('.ig-insights-cmd-overlay, .ig-insights-follow-bar')) return;
  const btnTxt = (btn.textContent || '').trim();
  if (/^(Following|Requested)$/i.test(btnTxt)) {
    const row = btn.closest('div[role="listitem"], li') || btn.parentElement?.parentElement;
    const rowLink = row?.querySelector('a[href^="/"]');
    const rowParts = (rowLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (rowParts.length === 1) {
      window.__odysseyPendingModalUnfollow = { username: rowParts[0].toLowerCase(), at: Date.now() };
    }
    const activeCleanupDlg = btn.closest('div[role="dialog"]');
    if (activeCleanupDlg?.dataset?.igInsightsCleanupMode === '1') {
      let tries = 0;
      const focusConfirm = () => {
        tries += 1;
        const confirmBtn = Array.from(document.querySelectorAll('div[role="dialog"] button')).find((b) => /^Unfollow$/i.test((b.textContent || '').trim()));
        if (confirmBtn) {
          confirmBtn.classList.add('ig-insights-cleanup-focus');
          try { confirmBtn.focus(); } catch {}
          return;
        }
        if (tries < 15) setTimeout(focusConfirm, 80);
      };
      setTimeout(focusConfirm, 80);
    }
  } else if (/^Unfollow$/i.test(btnTxt)) {
    const dlg = btn.closest('div[role="dialog"]');
    const pending = window.__odysseyPendingModalUnfollow && (Date.now() - window.__odysseyPendingModalUnfollow.at < 20000)
      ? window.__odysseyPendingModalUnfollow.username
      : '';
    const links = Array.from(dlg?.querySelectorAll('a[href^="/"]') || []).map((a) => a.getAttribute('href') || '');
    const imgAlts = Array.from(dlg?.querySelectorAll('img[alt]') || []).map((img) => img.getAttribute('alt') || '');
    const targetUser = window.__odysseyCore?.extractUnfollowDialogTarget?.({
      dialogText: dlg?.innerText || dlg?.textContent || '',
      links,
      imgAlts,
      fallbackHandle: getProfileUsernameFromPath(),
      pendingModalHandle: pending,
    }) || getProfileUsernameFromPath();
    window.__odysseyPendingModalUnfollow = null;
    if (targetUser) {
      syncLatestSnapshotUser(targetUser, { removeFollowing: true }).then((ok) => {
        if (ok) showInsightsToast(`✓ Synced unfollow: @${targetUser}`);
        const cleanupDlg = document.querySelector('div[role="dialog"].ig-insights-modal-cleanup-active');
        if (cleanupDlg) {
          window.__odysseyModalCleanupSessionCount = (window.__odysseyModalCleanupSessionCount || 0) + 1;
          setTimeout(() => {
            enhanceFollowListModal();
            focusNextModalCutRow(cleanupDlg);
          }, 220);
        }
      });
    }
  }
}, true);

document.addEventListener('dblclick', (e) => {
  const prArticle = e.target?.closest?.('[data-ig-insights-pr="1"]');
  const inDialog = Boolean(e.target?.closest?.('div[role="dialog"]'));
  if ((activeProfileIsPrRisk && (inDialog || e.target?.closest?.('main'))) || prArticle) {
    if (e.target?.closest?.('img, video, div[role="button"], article')) {
      e.preventDefault();
      e.stopPropagation();
      showInsightsToast('PR Like-Guard: Double-tap blocked (likes are public)');
    }
  }
}, true);

function startElementZapper() {
  if (window.__igInsightsZapperActive) return;
  window.__igInsightsZapperActive = true;
  let hovered = null;
  let prevOutline = '';
  showInsightsToast('Zapper Active: Click any IG block to hide permanently (Esc to cancel)');
  const clearHover = () => {
    if (hovered) {
      hovered.style.outline = prevOutline;
      hovered = null;
    }
  };
  const onMove = (e) => {
    const t = e.target;
    if (!t || t.closest?.('.ig-insights-drawer, .ig-insights-profile-bar, .ig-insights-toast')) return;
    if (t !== hovered) {
      clearHover();
      hovered = t;
      prevOutline = t.style.outline || '';
      t.style.outline = '2px dashed #ef4444';
    }
  };
  const stop = () => {
    window.__igInsightsZapperActive = false;
    clearHover();
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      stop();
      showInsightsToast('Zapper cancelled');
    }
  };
  const onClick = async (e) => {
    const t = e.target;
    if (!t || t.closest?.('.ig-insights-drawer, .ig-insights-profile-bar, .ig-insights-toast')) return;
    e.preventDefault();
    e.stopPropagation();
    const tag = t.tagName.toLowerCase();
    const aria = t.getAttribute('aria-label');
    const role = t.getAttribute('role');
    const sel = aria
      ? `${tag}[aria-label="${aria.replace(/"/g, '\\"')}"]`
      : role
        ? `${tag}[role="${role}"]`
        : t.id
          ? `#${CSS.escape(t.id)}`
          : `${tag}`;
    t.style.display = 'none';
    stop();
    const nextList = [...(Array.isArray(currentPrefs.zappedSelectors) ? currentPrefs.zappedSelectors : [])];
    if (!nextList.includes(sel)) nextList.push(sel);
    currentPrefs.zappedSelectors = nextList;
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      await chrome.storage.local.set({ [STORAGE_KEY]: { ...cur, desktopPrefs: { ...(cur.desktopPrefs || {}), zappedSelectors: nextList } } });
      showInsightsToast(`Zapped (${sel}) — hidden permanently`);
    } catch {}
  };
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
}

document.addEventListener('keydown', (e) => {
  const tag = (e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

  if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyZ') {
    e.preventDefault();
    startElementZapper();
    return;
  }
  if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyC') {
    e.preventDefault();
    togglePrefKey('cleanView').then(() => {
      showInsightsToast(currentPrefs.cleanView ? 'Clean View: ON' :'Clean View: OFF');
    });
    return;
  }
  if (!e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && (e.key === 'j' || e.key === 'k') && (window.location.pathname === '/' || window.location.pathname === '')) {
    const arts = Array.from(document.querySelectorAll('main article')).filter((a) => a.style.display !== 'none');
    if (arts.length) {
      e.preventDefault();
      const curIdx = arts.findIndex((a) => a.getBoundingClientRect().top >= -40);
      const nextIdx = e.key === 'j'
        ? Math.min(arts.length - 1, Math.max(0, curIdx + 1))
        : Math.max(0, (curIdx <= 0 ? 1 : curIdx) - 1);
      arts[nextIdx]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return;
  }
  if (!e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.key === 's' && getProfileUsernameFromPath()) {
    const saveBtn = document.querySelector('.ig-insights-profile-bar button[title*="Watchlist"]');
    if (saveBtn) {
      e.preventDefault();
      saveBtn.click();
    }
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key !== 'l' && e.key !== 'L') || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
  const visiblePrEl = Array.from(document.querySelectorAll('[data-ig-insights-pr="1"]')).some((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 80 && r.top < window.innerHeight - 80;
  });
  if (activeProfileIsPrRisk || visiblePrEl) {
    e.preventDefault();
    e.stopPropagation();
    showInsightsToast('PR Like-Guard: Keyboard Like blocked (likes are public)');
  }
}, true);

