/**
 * Spotlight Command Bar (Cmd+Shift+J / Ctrl+Shift+J).
 * Fast, minimal keyboard launcher for IG Insights actions and @username jumps.
 * 100% policy-safe: zero automated follows, unfollows, likes, DMs, or posts.
 */

(() => {
  const core = globalThis.__odysseyCore || {};
  const STORAGE_KEY = core.STORAGE_KEY || 'ig_insights_state_v2';
  const OVERLAY_ID = 'ig-insights-jarvis-overlay';
  const COMPOSE_PILL_ID = 'ig-insights-jarvis-compose-pill';

  function detectPlatform() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes('instagram.com')) return 'instagram';
    if (h.includes('x.com') || h.includes('twitter.com')) return 'x';
    if (h.includes('linkedin.com')) return 'linkedin';
    if (h.includes('youtube.com')) return 'youtube';
    if (h.includes('tiktok.com')) return 'tiktok';
    if (h.includes('threads.net')) return 'threads';
    return 'instagram';
  }

  function extractPlatformSection(packText, platform) {
    if (!packText) return '';
    const map = {
      instagram: /\[INSTAGRAM REEL\]([\s\S]*?)(?=\n\[|$)/i,
      x: /\[X \/ TWITTER THREAD[^\]]*\]([\s\S]*?)(?=\n\[|$)/i,
      linkedin: /\[LINKEDIN POST\]([\s\S]*?)(?=\n\[|$)/i,
      youtube: /\[YOUTUBE SHORTS[^\]]*\]([\s\S]*?)(?=\n\[|$)/i,
    };
    const m = packText.match(map[platform] || map.instagram);
    return (m ? m[1] : packText).trim();
  }

  function findActiveComposer() {
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.getAttribute('contenteditable') === 'true')) {
      return active;
    }
    return document.querySelector(
      'div[role="textbox"][contenteditable="true"], textarea[aria-label*="caption" i], textarea[placeholder*="caption" i], textarea[placeholder*="post" i]'
    );
  }

  function insertText(el, text) {
    if (typeof core.insertTextIntoComposer === 'function') {
      return core.insertTextIntoComposer(el, text);
    }
    if (!el || !text) return false;
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
    return true;
  }

  async function loadDraftContext() {
    try {
      const res = typeof core.safeStorageGet === 'function'
        ? await core.safeStorageGet(STORAGE_KEY)
        : await chrome.storage.local.get(STORAGE_KEY);
      const state = res[STORAGE_KEY] || {};
      const accounts = Array.isArray(state.accounts) ? state.accounts : [];
      const acc = accounts.find((a) => a.id === state.activeAccountId) || accounts[0] || {};
      const queue = Array.isArray(acc.jarvisQueue) ? acc.jarvisQueue.filter((q) => !q.used) : [];
      const top = queue[0];
      const platform = detectPlatform();
      const draft = top ? extractPlatformSection(top.pack, platform) : (state.captionDraft || '');
      return { draft, queueCount: queue.length, platform };
    } catch {
      return { draft: '', queueCount: 0, platform: detectPlatform() };
    }
  }

  async function toggleCommandBar() {
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) {
      existing.remove();
      return;
    }

    const ctx = await loadDraftContext();
    const isLight = (() => {
      const bg = (window.getComputedStyle(document.body || document.documentElement).backgroundColor || '').match(/\d+/g);
      if (bg && bg.length >= 3) {
        return ((Number(bg[0]) * 299 + Number(bg[1]) * 587 + Number(bg[2]) * 114) / 1000) > 160;
      }
      return Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches);
    })();

    const palette = isLight
      ? {
          bg: 'rgba(242,242,247,0.58)',
          card: 'rgba(255,255,255,0.88)',
          border: 'rgba(0,0,0,0.1)',
          text: '#1d1d1f',
          muted: 'rgba(60,60,67,0.62)',
          active: 'rgba(0,0,0,0.07)',
          kbd: 'rgba(0,0,0,0.06)',
        }
      : {
          bg: 'rgba(8,8,10,0.62)',
          card: 'rgba(28,28,30,0.88)',
          border: 'rgba(255,255,255,0.16)',
          text: '#f5f5f7',
          muted: 'rgba(235,235,245,0.56)',
          active: 'rgba(255,255,255,0.12)',
          kbd: 'rgba(255,255,255,0.08)',
        };

    const actions = [
      {
        title: 'Open Dashboard',
        sub: 'Unfollowers & account cleanup',
        kbd: '',
        run: () => core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' }),
      },
      {
        title: 'Go to DMs',
        sub: 'Open direct inbox',
        kbd: '',
        run: () => { window.location.href = 'https://www.instagram.com/direct/inbox/'; },
      },
      {
        title: 'Hide Counts',
        sub: document.documentElement.classList.contains('odyssey-zero-number-zen')
          ? 'Currently hidden — click to show'
          : 'Hide likes & follower counts',
        kbd: 'Alt+Z',
        run: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', altKey: true, bubbles: true })),
      },
      {
        title: 'Pause Instagram',
        sub: 'Open the focus gate',
        kbd: 'Alt+G',
        run: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', altKey: true, bubbles: true })),
      },
      {
        title: 'Insert Saved Draft',
        sub: ctx.draft ? `${ctx.queueCount || 1} draft ready` : 'No saved draft yet',
        kbd: '',
        run: async () => {
          const composer = findActiveComposer();
          if (composer && ctx.draft) {
            insertText(composer, ctx.draft);
          } else if (ctx.draft) {
            try { await navigator.clipboard.writeText(ctx.draft); } catch {}
          }
        },
      },
      {
        title: 'Open Brand Deals',
        sub: 'Deals & invoices',
        kbd: '',
        run: () => core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/deals' }),
      },
      {
        title: 'Focus & Circles',
        sub: 'Daily cap & inner-circle check-ins',
        kbd: '',
        run: () => core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/focus' }),
      },
    ];

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:${palette.bg};backdrop-filter:blur(22px) saturate(140%);-webkit-backdrop-filter:blur(22px) saturate(140%);display:flex;align-items:flex-start;justify-content:center;padding-top:16vh;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text",sans-serif;`;

    const card = document.createElement('div');
    card.style.cssText = `width:min(520px,92vw);background:${palette.card};color:${palette.text};border:0.5px solid ${palette.border};border-radius:18px;box-shadow:0 28px 70px rgba(0,0,0,0.48);overflow:hidden;`;

    const inputWrap = document.createElement('div');
    inputWrap.style.cssText = `display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:0.5px solid ${palette.border};`;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Search actions or @username…';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.style.cssText = `flex:1;min-width:0;background:transparent;border:none;outline:none;color:${palette.text};font-size:15px;font-weight:500;letter-spacing:-0.01em;`;

    const escChip = document.createElement('span');
    escChip.textContent = 'ESC';
    escChip.style.cssText = `font-size:10px;font-weight:600;color:${palette.muted};background:${palette.kbd};padding:3px 6px;border-radius:6px;letter-spacing:0.04em;`;

    inputWrap.append(input, escChip);

    const listEl = document.createElement('div');
    listEl.style.cssText = 'padding:6px;display:flex;flex-direction:column;gap:2px;max-height:320px;overflow-y:auto;';

    let filtered = [...actions];
    let selectedIndex = 0;

    const getVisibleItems = (query) => {
      const q = String(query || '').trim();
      const handleMatch = q.replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
      const low = q.toLowerCase();
      const matches = low
        ? actions.filter((a) => `${a.title} ${a.sub}`.toLowerCase().includes(low))
        : [...actions];

      if (q.startsWith('@') && handleMatch.length >= 1) {
        matches.unshift({
          title: `Open @${handleMatch}`,
          sub: 'Jump straight to Instagram profile',
          kbd: 'Enter',
          run: () => { window.location.href = `https://www.instagram.com/${encodeURIComponent(handleMatch)}/`; },
        });
      }
      return matches;
    };

    const executeItem = (item) => {
      if (!item) return;
      overlay.remove();
      item.run();
    };

    const renderList = () => {
      listEl.innerHTML = '';
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.textContent = 'No matching actions. Try typing @username.';
        empty.style.cssText = `padding:14px 12px;font-size:13px;color:${palette.muted};text-align:center;`;
        listEl.appendChild(empty);
        return;
      }
      if (selectedIndex >= filtered.length) selectedIndex = 0;
      if (selectedIndex < 0) selectedIndex = filtered.length - 1;

      filtered.forEach((item, idx) => {
        const row = document.createElement('button');
        row.type = 'button';
        const isActive = idx === selectedIndex;
        row.style.cssText = `display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;text-align:left;padding:10px 12px;border-radius:11px;border:none;background:${isActive ? palette.active : 'transparent'};color:${palette.text};cursor:pointer;font-family:inherit;transition:background 0.1s ease;`;

        const left = document.createElement('div');
        left.style.cssText = 'display:flex;flex-direction:column;gap:1px;min-width:0;';
        const titleEl = document.createElement('span');
        titleEl.textContent = item.title;
        titleEl.style.cssText = 'font-size:13.5px;font-weight:500;letter-spacing:-0.01em;';
        const subEl = document.createElement('span');
        subEl.textContent = item.sub;
        subEl.style.cssText = `font-size:11.5px;color:${palette.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
        left.append(titleEl, subEl);

        row.appendChild(left);

        if (item.kbd) {
          const kbd = document.createElement('span');
          kbd.textContent = item.kbd;
          kbd.style.cssText = `font-size:10.5px;font-weight:600;color:${palette.muted};background:${palette.kbd};padding:2px 6px;border-radius:6px;flex-shrink:0;`;
          row.appendChild(kbd);
        }

        row.addEventListener('mouseenter', () => {
          selectedIndex = idx;
          renderList();
        });
        row.addEventListener('click', () => executeItem(item));
        listEl.appendChild(row);
      });
    };

    input.addEventListener('input', () => {
      filtered = getVisibleItems(input.value);
      selectedIndex = 0;
      renderList();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        overlay.remove();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % Math.max(1, filtered.length);
        renderList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIndex = (selectedIndex - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length);
        renderList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        executeItem(filtered[selectedIndex]);
      }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.remove();
    });

    card.append(inputWrap, listEl);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    renderList();
    input.focus();
  }

  function attachComposeHelper() {
    // Never clutter Instagram DMs with a floating bottom-left compose pill
    if (window.location.pathname.startsWith('/direct')) {
      document.getElementById(COMPOSE_PILL_ID)?.remove();
      return;
    }
    const composer = findActiveComposer();
    if (!composer || document.getElementById(COMPOSE_PILL_ID)) return;
    const pill = document.createElement('button');
    pill.id = COMPOSE_PILL_ID;
    pill.type = 'button';
    pill.textContent = 'Insert Draft';
    pill.style.cssText = 'position:fixed;left:18px;bottom:18px;z-index:9998;padding:6px 12px;border-radius:999px;border:0.5px solid rgba(255,255,255,0.16);background:rgba(28,28,30,0.82);backdrop-filter:blur(18px);color:#f5f5f7;font-size:12px;font-weight:500;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.36);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif;';
    pill.addEventListener('click', async () => {
      const ctx = await loadDraftContext();
      const target = findActiveComposer();
      if (target && ctx.draft) {
        insertText(target, ctx.draft);
        pill.textContent = 'Draft inserted';
        setTimeout(() => { pill.textContent = 'Insert Draft'; }, 1400);
      } else {
        toggleCommandBar();
      }
    });
    document.body.appendChild(pill);
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      toggleCommandBar();
    }
  });

  if (core.isExtAlive?.() && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'TOGGLE_JARVIS_PALETTE') {
        toggleCommandBar();
      }
    });
  }

  let composeTimer = null;
  const scheduleComposeCheck = () => {
    if (composeTimer) clearTimeout(composeTimer);
    composeTimer = setTimeout(attachComposeHelper, 1500);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleComposeCheck);
  } else {
    scheduleComposeCheck();
  }
  const obs = new MutationObserver(scheduleComposeCheck);
  if (document.body) obs.observe(document.body, { childList: true, subtree: true });
})();
