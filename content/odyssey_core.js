/**
 * Odyssey Core Content-Script Runtime:
 *  - Local calendar date key (fixes UTC vs. local timezone drift)
 *  - Resilient extension context & storage bridge (prevents context-invalidated crashes & write races)
 *  - Negation-aware sentiment anomaly detector (shared with src/jarvis.js rules)
 *  - Modern React/Lexical-safe compose box text injector (replaces deprecated execCommand)
 *  - Shadow DOM host helper for isolated UI overlays
 */
(function initOdysseyCore(root) {
  const STORAGE_KEY = 'ig_insights_state_v2';

  const NEGATIVE_KEYWORDS = [
    'scam', 'fraud', 'fake', 'trash', 'worst', 'cringe', 'unfollow', 'spam', 'bot',
    'clickbait', 'liar', 'disappointed', 'terrible', 'horrible', 'sellout', 'blocked',
    '🚩', '💩', '🤮', '🤡',
  ];
  const NEGATION_TOKENS = new Set([
    'not', 'no', 'never', 'isnt', "isn't", 'wasnt', "wasn't",
    'dont', "don't", 'hardly', 'zero', 'neither', 'without',
  ]);

  function getLocalDateKey(now = Date.now()) {
    const d = new Date(now);
    if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isExtAlive() {
    try {
      return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  }

  async function safeStorageGet(keys = STORAGE_KEY) {
    try {
      if (!isExtAlive() || !chrome.storage?.local) return {};
      return await chrome.storage.local.get(keys);
    } catch {
      return {};
    }
  }

  function safeSendMessage(msg) {
    return new Promise((resolve) => {
      try {
        if (!isExtAlive() || !chrome.runtime?.sendMessage) {
          resolve(null);
          return;
        }
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(res ?? null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  /**
   * Routes state updates through background.js's serialized updateState() queue
   * to prevent concurrent read-modify-write race conditions across tabs/alarms.
   */
  async function sendStatePatch(patchFnOrAction) {
    if (patchFnOrAction && typeof patchFnOrAction === 'object') {
      const res = await safeSendMessage({ type: 'ODYSSEY_STATE_PATCH', patch: patchFnOrAction });
      if (res?.ok) return res.state || true;
    }
    return false;
  }

  async function sendStatePatchWithResult(patchAction) {
    if (patchAction && typeof patchAction === 'object') {
      const res = await safeSendMessage({ type: 'ODYSSEY_STATE_PATCH', patch: patchAction });
      if (res?.ok) return res;
    }
    return null;
  }

  const RESERVED_IG_HANDLES = new Set([
    'explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications', 'about', 'legal', 'privacy',
  ]);

  function extractUnfollowDialogTarget({ dialogText = '', links = [], imgAlts = [], fallbackHandle = '', pendingModalHandle = '' } = {}) {
    const text = String(dialogText || '');
    const atMatch = text.match(/(?:unfollow|from)\s+@([a-z0-9._]{1,30})|@([a-z0-9._]{1,30})/i);
    const rawAt = (atMatch?.[1] || atMatch?.[2] || '').toLowerCase();
    if (rawAt && !RESERVED_IG_HANDLES.has(rawAt)) return rawAt;

    for (const href of Array.isArray(links) ? links : []) {
      const parts = String(href || '').split('?')[0].split('/').filter(Boolean);
      if (parts.length === 1) {
        const u = parts[0].toLowerCase();
        if (u && !RESERVED_IG_HANDLES.has(u)) return u;
      }
    }

    for (const alt of Array.isArray(imgAlts) ? imgAlts : []) {
      const m = String(alt || '').match(/^([a-z0-9._]{1,30})'s profile picture/i);
      if (m && m[1] && !RESERVED_IG_HANDLES.has(m[1].toLowerCase())) return m[1].toLowerCase();
    }

    const pending = String(pendingModalHandle || '').trim().replace(/^@/, '').toLowerCase();
    if (pending && !RESERVED_IG_HANDLES.has(pending)) return pending;

    const fallback = String(fallbackHandle || '').trim().replace(/^@/, '').toLowerCase();
    if (fallback && !RESERVED_IG_HANDLES.has(fallback)) return fallback;
    return '';
  }

  function evaluateCompleteScanGuard({ capturedCount = 0, expectedHeaderCount = null, snapshotCount = 0, reachedScrollEnd = false } = {}) {
    const captured = Math.max(0, Number(capturedCount) || 0);
    const headerExpected = Number(expectedHeaderCount);
    const snapExpected = Math.max(0, Number(snapshotCount) || 0);
    const expectedCount = Number.isFinite(headerExpected) && headerExpected > 0 ? headerExpected : snapExpected;
    const tolerance = Math.max(5, Math.ceil(expectedCount * 0.12));
    const isCountReconciled = expectedCount === 0 || captured >= expectedCount - tolerance;
    const allowDestructiveDiff = Boolean(reachedScrollEnd && isCountReconciled);
    let reason = 'ok';
    if (!reachedScrollEnd) reason = 'scroll_incomplete';
    else if (!isCountReconciled) reason = 'count_mismatch';
    return {
      allowDestructiveDiff,
      reason,
      capturedCount: captured,
      expectedCount,
      tolerance,
      reachedScrollEnd: Boolean(reachedScrollEnd),
      isCountReconciled,
    };
  }

  function computeSnapshotDrift({ headerFollowers = null, headerFollowing = null, snapshotFollowers = 0, snapshotFollowing = 0, threshold = 3 } = {}) {
    const hf = headerFollowers !== null && headerFollowers !== undefined && Number.isFinite(Number(headerFollowers)) ? Number(headerFollowers) : null;
    const hfg = headerFollowing !== null && headerFollowing !== undefined && Number.isFinite(Number(headerFollowing)) ? Number(headerFollowing) : null;
    const sf = Math.max(0, Number(snapshotFollowers) || 0);
    const sfg = Math.max(0, Number(snapshotFollowing) || 0);
    const minDrift = Math.max(1, Number(threshold) || 3);
    const followersDelta = hf !== null ? hf - sf : null;
    const followingDelta = hfg !== null ? hfg - sfg : null;
    const hasDrift = (followersDelta !== null && Math.abs(followersDelta) >= minDrift)
      || (followingDelta !== null && Math.abs(followingDelta) >= minDrift);
    return {
      hasDrift,
      followersDelta,
      followingDelta,
      headerFollowers: hf,
      headerFollowing: hfg,
      snapshotFollowers: sf,
      snapshotFollowing: sfg,
    };
  }

  const DISTRACTION_BIO_PATTERNS = [
    '18+ link', '18+ creator', 'nsfw', 'link in bio 18+', 'spicy link',
    'subscription page 18+', 'tabloid', 'paparazzi', 'gossip', 'reality tv',
    'celebrity news', 'red carpet', 'imdb.com/name/', 'themoviedb.org/person/',
    'fan club', 'bollywood updates', 'hollywood updates', 'entertainment news',
  ];

  function evaluateSignalValue({ username = '', bioText = '', externalLinks = [], allowlist = [], blocklist = [], cachedVerdict = null } = {}) {
    const handle = String(username || '').trim().replace(/^@/, '').toLowerCase();
    if (!handle) return { blocked: false, category: null, reason: '', source: '' };
    const allowSet = new Set((Array.isArray(allowlist) ? allowlist : []).map((u) => String(u).trim().toLowerCase()));
    if (allowSet.has(handle)) return { blocked: false, category: null, reason: 'Allowlisted', source: 'user' };
    const blockSet = new Set((Array.isArray(blocklist) ? blocklist : []).map((u) => String(u).trim().toLowerCase()));
    if (blockSet.has(handle)) return { blocked: true, category: 'custom', reason: 'Blocked by your Signal Firewall', source: 'user' };
    if (cachedVerdict && cachedVerdict.blocked) return cachedVerdict;
    const linksStr = (Array.isArray(externalLinks) ? externalLinks : [])
      .map((l) => (typeof l === 'string' ? l : `${l?.href || ''} ${l?.domain || ''}`))
      .join(' ').toLowerCase();
    const combined = `${handle} ${String(bioText || '').toLowerCase()} ${linksStr}`;
    for (const kw of DISTRACTION_BIO_PATTERNS) {
      if (combined.includes(kw)) {
        return {
          blocked: true,
          category: kw.includes('18+') || kw === 'nsfw' || kw === 'spicy link' ? 'distraction' : 'celebrity',
          reason: `Low-value signal ("${kw}") — filtered out of sight`,
          source: 'offline-index',
        };
      }
    }
    return { blocked: false, category: null, reason: '', source: '' };
  }

  const JARGON_MAP = [
    [/\bengagement rate\b|\bER\b/gi, 'real attention'],
    [/\bPR Risk\b/gi, 'reputation cost'],
    [/\bPR Review\b/gi, 'worth checking'],
    [/\bDead Weight\b/gi, 'silent noise'],
    [/\bInbound Fans\b/gi, 'people who follow you first'],
    [/\bEmpty Reach\b/gi, 'views with zero real-world output'],
  ];

  function stripJargon(text) {
    let out = String(text || '');
    for (const [re, rep] of JARGON_MAP) out = out.replace(re, rep);
    return out;
  }

  function deliverBrutalTruth(situation = 'first_run_day1', persona = 'eddie', context = {}) {
    const lines = {
      not_following_back: {
        eddie: `${context.count || 'These'} accounts don't know you exist. Cut the asymmetry and reclaim your feed.`,
        hank: `You're orbiting ${context.count || 'strangers'} who couldn't pick you out of a lineup. Hit Unfollow.`,
        stoic: 'Attention is your life force. Stop handing it to people who offer nothing in return.',
      },
      late_night_scroll: {
        eddie: 'Past midnight. Willpower is depleted and tomorrow’s output is dropping. Close the tab.',
        hank: 'Nothing good happens on a glowing rectangle at 1 AM. Go to sleep before you regret it.',
        stoic: 'Night belongs to rest. Tomorrow’s clarity is forged by closing the screen tonight.',
      },
      celebrity_noise: {
        eddie: `${context.handle ? `@${context.handle}` : 'This account'} sells spectacle, not leverage. Filtered out of sight.`,
        hank: 'Another stranger living a scripted life while yours sits on pause. Skip it.',
        stoic: 'Admire craft, never spectacle. Return to your own work.',
      },
      first_run_day1: {
        eddie: 'Day 1: Cut 5 noise accounts, lock Reels/Explore, and log 1 real-world win.',
        hank: 'Day 1: Clear the junk out of your feed and do one thing today you can actually respect.',
        stoic: 'Day 1: Remove the unnecessary so the essential can breathe.',
      },
    };
    const bucket = lines[situation] || lines.first_run_day1;
    return bucket[persona] || bucket.eddie;
  }

  function detectNegationAwareSentiment(comments = [], opts = {}) {
    const list = Array.isArray(comments) ? comments.filter((c) => typeof c === 'string' && c.trim()) : [];
    if (list.length === 0) return { flagged: false, hits: 0, total: 0, matchedTerms: [] };

    const allowSet = new Set((opts.customAllowTerms || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));
    const terms = [
      ...NEGATIVE_KEYWORDS,
      ...(opts.customBlockTerms || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean),
    ].filter((t) => !allowSet.has(t));

    let hits = 0;
    const matched = new Set();
    for (const text of list) {
      const low = text.toLowerCase();
      const tokens = low.split(/[^a-z0-9']+/).filter(Boolean);
      let rowHit = false;
      for (const kw of terms) {
        const isEmoji = /[^a-z0-9]/i.test(kw);
        if (isEmoji) {
          if (low.includes(kw)) {
            matched.add(kw);
            rowHit = true;
          }
          continue;
        }
        const idx = tokens.indexOf(kw);
        if (idx === -1) continue;
        const prevSlice = tokens.slice(Math.max(0, idx - 3), idx);
        if (prevSlice.some((t) => NEGATION_TOKENS.has(t))) continue;
        matched.add(kw);
        rowHit = true;
      }
      if (rowHit) hits += 1;
    }
    const ratio = hits / list.length;
    return {
      flagged: hits >= 3 || (list.length >= 4 && ratio >= 0.35),
      hits,
      total: list.length,
      matchedTerms: Array.from(matched),
    };
  }

  /**
   * Inserts text into standard inputs/textareas or React/Lexical contenteditable composers
   * without relying on deprecated document.execCommand as primary mechanism.
   */
  function insertTextIntoComposer(el, text) {
    if (!el || text == null) return false;
    const str = String(text);
    el.focus();

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(el, str);
      } else {
        el.value = str;
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: str, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    // Modern React / Lexical / Draft.js contenteditable composers
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (typeof DataTransfer !== 'undefined' && typeof ClipboardEvent !== 'undefined') {
        const dt = new DataTransfer();
        dt.setData('text/plain', str);
        const pasteEv = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        const handled = !el.dispatchEvent(pasteEv);
        if (handled || (el.textContent || '').includes(str.slice(0, 12))) {
          return true;
        }
      }
      el.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: str,
      }));
      el.textContent = str;
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: str,
      }));
      return true;
    } catch {
      return false;
    }
  }

  function createOdysseyShadowHost(id, cssText = '') {
    let host = document.getElementById(id);
    if (!host) {
      host = document.createElement('div');
      host.id = id;
      document.body.appendChild(host);
    }
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    if (cssText && !shadow.querySelector('style[data-odyssey-style]')) {
      const style = document.createElement('style');
      style.setAttribute('data-odyssey-style', '1');
      style.textContent = cssText;
      shadow.appendChild(style);
    }
    return { host, shadow };
  }

  function triggerSacredPause(promptText = 'Does this build who you are becoming?', onConfirm = null) {
    const existing = document.getElementById('odyssey-sacred-pause');
    if (existing) existing.remove();
    const overlay = document.createElement('div');
    overlay.id = 'odyssey-sacred-pause';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(2,6,23,0.82);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';

    const card = document.createElement('div');
    card.style.cssText = 'width:min(420px,90vw);background:#0f172a;color:#f8fafc;border:1px solid rgba(56,189,248,0.4);border-radius:18px;padding:22px;text-align:center;box-shadow:0 24px 64px rgba(0,0,0,0.65);';
    const quote = document.createElement('div');
    quote.style.cssText = 'font-size:11px;color:#94a3b8;margin-bottom:8px;letter-spacing:0.03em;text-transform:uppercase;';
    quote.textContent = '3-Second Sacred Pause · Viktor Frankl';
    const title = document.createElement('div');
    title.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:14px;line-height:1.4;';
    title.textContent = promptText;
    const countEl = document.createElement('div');
    countEl.style.cssText = 'font-size:28px;font-weight:800;color:#38bdf8;margin-bottom:16px;';
    countEl.textContent = '3';

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;justify-content:center;';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Step Back (Ship Work Instead)';
    cancelBtn.style.cssText = 'padding:8px 12px;border-radius:10px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#f8fafc;font-weight:600;font-size:12px;cursor:pointer;';
    cancelBtn.addEventListener('click', () => overlay.remove());

    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.disabled = true;
    goBtn.textContent = 'Breathe (3s)…';
    goBtn.style.cssText = 'padding:8px 14px;border-radius:10px;border:none;background:#0ea5e9;color:#020617;font-weight:700;font-size:12px;cursor:not-allowed;opacity:0.5;';
    goBtn.addEventListener('click', () => {
      overlay.remove();
      if (typeof onConfirm === 'function') onConfirm();
    });

    row.append(cancelBtn, goBtn);
    card.append(quote, title, countEl, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    let sec = 3;
    const iv = setInterval(() => {
      sec -= 1;
      if (sec <= 0) {
        clearInterval(iv);
        countEl.textContent = '✓';
        goBtn.disabled = false;
        goBtn.style.cursor = 'pointer';
        goBtn.style.opacity = '1';
        goBtn.textContent = 'Proceed Intentionally';
      } else {
        countEl.textContent = String(sec);
        goBtn.textContent = `Breathe (${sec}s)…`;
      }
    }, 1000);
  }

  const api = {
    STORAGE_KEY,
    getLocalDateKey,
    isExtAlive,
    safeStorageGet,
    safeSendMessage,
    sendStatePatch,
    sendStatePatchWithResult,
    extractUnfollowDialogTarget,
    evaluateCompleteScanGuard,
    computeSnapshotDrift,
    evaluateSignalValue,
    stripJargon,
    deliverBrutalTruth,
    detectNegationAwareSentiment,
    insertTextIntoComposer,
    createOdysseyShadowHost,
    triggerSacredPause,
  };

  if (root && typeof root === 'object') {
    root.__odysseyCore = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
