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

  function evaluateSignalValue({ username = '', bioText = '', externalLinks = [], allowlist = [], blocklist = [], cachedVerdict = null, offNicheFilter = false, nicheKeywords = [] } = {}) {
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
    if (offNicheFilter) {
      const nicheList = (Array.isArray(nicheKeywords) && nicheKeywords.length > 0)
        ? nicheKeywords
        : ['medicine', 'medical', 'doctor', 'clinic', 'code', 'software', 'engineer', 'build', 'music', 'raga', 'art', 'design', 'science', 'research'];
      const hasNicheMatch = nicheList.some((kw) => combined.includes(String(kw).toLowerCase()));
      if (!hasNicheMatch) {
        return {
          blocked: true,
          category: 'off_niche',
          reason: 'Off-niche personal diary — filtered out of focus',
          source: 'off-niche-filter',
        };
      }
    }
    return { blocked: false, category: null, reason: '', source: '' };
  }

  function evaluateZeroContextMutual({
    username = '',
    isMutual = false,
    tags = {},
    notes = {},
    whitelist = [],
    dmNeedsReply = {},
    lastDmAt = {},
    followReasons = {},
    lastInteractionAt = {},
    followedAt = {},
    bioText = '',
    nicheKeywords = [],
  } = {}) {
    const handle = String(username || '').trim().replace(/^@/, '').toLowerCase();
    if (!handle || !isMutual) return { isZeroContext: false, reason: '', daysFollowed: null };
    const wlSet = new Set((Array.isArray(whitelist) ? whitelist : []).map((u) => String(u).trim().toLowerCase()));
    if (wlSet.has(handle)) return { isZeroContext: false, reason: 'Whitelisted', daysFollowed: null };
    const tag = String(tags?.[handle] || '');
    if (tag && tag !== 'Unfollow') return { isZeroContext: false, reason: `Tagged ${tag}`, daysFollowed: null };
    if (notes?.[handle] || dmNeedsReply?.[handle] || lastDmAt?.[handle] || lastInteractionAt?.[handle] || followReasons?.[handle]) {
      return { isZeroContext: false, reason: 'Has saved context', daysFollowed: null };
    }
    if (Array.isArray(nicheKeywords) && nicheKeywords.length > 0 && bioText) {
      const lowBio = String(bioText).toLowerCase();
      if (nicheKeywords.some((kw) => lowBio.includes(String(kw).toLowerCase()))) {
        return { isZeroContext: false, reason: 'Matches niche keywords', daysFollowed: null };
      }
    }
    const ts = Number(followedAt?.[handle] || 0);
    const daysFollowed = ts > 0 ? Math.max(0, Math.floor((Date.now() - ts) / 86400000)) : null;
    const ageStr = daysFollowed !== null ? `${daysFollowed}d ago` : 'Pre-snapshot follow';
    return {
      isZeroContext: true,
      reason: `0 DMs · 0 notes · ${ageStr} · No saved Why? reason`,
      daysFollowed,
    };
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

  const SLOP_PHRASES = [
    'game-changer', 'game changer', 'unlock', 'delve', 'tapestry', 'leverage',
    'synergy', 'elevate your', 'in today\'s fast-paced', 'let\'s dive in', 'dive deep',
    'secret sauce', 'level up', 'paradigm shift', 'supercharge', 'revolutionize',
  ];

  const REACH_BAIT_PHRASES = [
    'comment yes', 'comment below', 'link in bio', 'follow for more', 'dm me',
    'tag 3 friends', 'share this with', 'save this post', 'double tap',
  ];

  function auditCaptionForReach(text = '') {
    const raw = String(text || '');
    const trimmed = raw.trim();
    const lines = trimmed ? trimmed.split(/\r?\n/) : [];
    const firstLine = (lines[0] || '').trim();
    const firstLineLen = firstLine.length;
    const hookOk = firstLineLen > 0 && firstLineLen <= 125;
    const low = raw.toLowerCase();
    const slopHits = SLOP_PHRASES.filter((p) => low.includes(p));
    const baitHits = REACH_BAIT_PHRASES.filter((p) => low.includes(p));
    const hashtags = (raw.match(/#[a-z0-9_]+/gi) || []).length;
    const issues = [];
    if (!firstLine) issues.push('Missing opening hook');
    else if (firstLineLen > 125) issues.push(`Hook truncates at 125 chars (${firstLineLen})`);
    if (slopHits.length > 0) issues.push(`AI-slop phrasing: ${slopHits.slice(0, 2).join(', ')}`);
    if (baitHits.length > 0) issues.push(`Reach-throttled bait: ${baitHits.slice(0, 2).join(', ')}`);
    if (hashtags > 8) issues.push(`Too many hashtags (${hashtags} > 8)`);
    if (lines.length < 2 && trimmed.length > 180) issues.push('Wall of text — add line breaks');

    let score = 100;
    if (!firstLine) score -= 35;
    if (firstLineLen > 125) score -= 18;
    score -= slopHits.length * 14;
    score -= baitHits.length * 15;
    if (hashtags > 8) score -= 12;
    if (lines.length < 2 && trimmed.length > 180) score -= 10;
    score = Math.max(0, Math.min(100, score));
    const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D';
    return { score, grade, issues, slopHits, baitHits, hashtags, firstLineLen, hookOk };
  }

  function stripSlopFromCaption(text = '') {
    let out = String(text || '');
    for (const p of SLOP_PHRASES) {
      const re = new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
      out = out.replace(re, '').replace(/\s{2,}/g, ' ');
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }

  function analyzeContractClauses(text = '', persona = 'eddie') {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    const flags = [];
    let mult = 1.0;

    if (/\b(perpetuity|perpetual|forever|in perpetuity|worldwide perpetual)\b/.test(low)) {
      flags.push({ level: 'CRITICAL', label: 'Perpetual Rights', advice: 'Never give lifetime ad rights for a flat fee. Cap at 90 days or add +150%.' });
      mult += 1.5;
    }
    if (/\b(exclusiv\w*|non-compete|competitor\w*)\b/.test(low)) {
      flags.push({ level: 'HIGH', label: 'Category Exclusivity', advice: 'Locks out competing income. Charge +50% per 30 days of exclusivity.' });
      mult += 0.5;
    }
    if (/\b(whitelist\w*|paid media|spark ads|dark post|usage rights|ad spend)\b/.test(low)) {
      flags.push({ level: 'HIGH', label: 'Paid Ad Usage / Whitelisting', advice: 'They are running paid ads on your face. Add +35% per 30 days.' });
      mult += 0.35;
    }
    if (/\b(net\s*60|net\s*90|net-60|net-90|gifted|exposure|no budget)\b/.test(low)) {
      flags.push({ level: 'WARN', label: 'Delayed / Unpaid Terms', advice: 'Counter with 50% upfront / Net-15 on delivery (zero free work).' });
    }
    if (/\b(unlimited revisions|raw files|raw footage)\b/.test(low)) {
      flags.push({ level: 'WARN', label: 'Scope Creep Trap', advice: 'Cap at 2 revision rounds; charge +40% for raw source files.' });
      mult += 0.25;
    }

    const riskLevel = flags.some((f) => f.level === 'CRITICAL')
      ? 'CRITICAL'
      : flags.some((f) => f.level === 'HIGH')
        ? 'HIGH'
        : flags.length > 0 ? 'WARN' : 'CLEAN';

    const fixes = flags.map((f) => `• ${f.label}: ${f.advice}`).join('\n');
    const counterByPersona = {
      eddie: `Appreciate the brief. To move forward cleanly, we'll cap usage at 30 days, limit revisions to 2 rounds, and set Net-15 payment (50% on kickoff). Adjusted rate reflects a ${mult.toFixed(2)}x scope multiplier.`,
      hank: `Love the product, hate the fine print. Strip the perpetuity/unlimited revisions, keep usage to 30 days, and pay Net-15—otherwise we're both wasting time.`,
      stoic: `I value clear boundaries. Let us align on a 30-day usage window, two revision rounds, and Net-15 terms at ${mult.toFixed(2)}x base scope.`,
    };
    return {
      riskLevel,
      flags,
      recommendedMultiplier: Number(mult.toFixed(2)),
      summary: fixes || 'No predatory clauses detected.',
      counterOfferDm: flags.length > 0 ? (counterByPersona[persona] || counterByPersona.eddie) : 'Terms look clean—confirm deliverable dates and Net-15 invoice.',
    };
  }

  function computeLeveragePricing({ followers = 0, er = 3.5, avgViews = 0, whitelistingDays = 0, exclusivityMonths = 0, perpetual = false } = {}) {
    const f = Math.max(500, Number(followers) || 1000);
    const e = Math.max(0.5, Number(er) || 3.5);
    const v = Math.max(0, Number(avgViews) || 0);
    const baseByReach = Math.round((f / 1000) * 28 * (0.7 + Math.min(2.0, e / 3.5)));
    const baseByViews = v > 0 ? Math.round((v / 1000) * 18) : 0;
    const baseReel = Math.max(150, Math.round(Math.max(baseByReach, baseByViews) / 10) * 10);
    const storySet = Math.max(75, Math.round((baseReel * 0.4) / 10) * 10);
    const usageFee = Math.round(baseReel * 0.35 * (Math.max(0, Number(whitelistingDays) || 0) / 30));
    const exclusivityFee = Math.round(baseReel * 0.5 * Math.max(0, Number(exclusivityMonths) || 0));
    const perpetualTax = perpetual ? Math.round(baseReel * 1.5) : 0;
    const totalAsk = baseReel + usageFee + exclusivityFee + perpetualTax;
    const floorWalkAway = Math.round(totalAsk * 0.8);
    return { baseReel, storySet, usageFee, exclusivityFee, perpetualTax, totalAsk, floorWalkAway };
  }

  function generateContextDmReplies({ lastIncoming = '', persona = 'eddie' } = {}) {
    const low = String(lastIncoming || '').toLowerCase();
    const isGiftedOrLowball = /\b(gift|free|exposure|budget|collab|discount|barter)\b/.test(low);
    const isRateAsk = /\b(rate|price|pricing|quote|cost|media kit|how much)\b/.test(low);

    if (isGiftedOrLowball) {
      return [
        {
          label: 'Hold Frame (Paid)',
          text: persona === 'hank'
            ? 'Flattered, but my rent doesn’t accept exposure. Happy to send my paid Reel + Story rate card if you have real budget.'
            : 'Thanks for reaching out. I only partner on paid deliverables with clear usage terms—happy to share my rate card if there’s budget.',
        },
        {
          label: 'Hybrid Counter',
          text: 'I don’t do unpaid gifted posts, but I can offer a discounted UGC-only test clip with 30-day usage. Want the numbers?',
        },
        {
          label: 'Clean Decline',
          text: 'Appreciate the offer, passing on gifted collaborations right now to focus on core work.',
        },
      ];
    }
    if (isRateAsk) {
      return [
        {
          label: 'Anchor High + Scope',
          text: 'Before quoting, let’s lock scope: is this 1 Reel + Story frame, and do you need 30-day paid usage or exclusivity?',
        },
        {
          label: 'Send Media Kit',
          text: 'My base Reel package starts with organic delivery + 2 revision rounds (Net-15). Happy to tailor a quote once you share target dates.',
        },
        {
          label: 'Quick Call',
          text: 'Drop the brief & timeline here—if it’s a fit I’ll send a clean 1-page rate breakdown today.',
        },
      ];
    }
    return [
      {
        label: 'Next Step',
        text: 'Got it. What’s the exact outcome and timeline you’re aiming for?',
      },
      {
        label: 'High-Status Acknowledge',
        text: 'Solid—let me review my calendar and circle back with a concrete plan.',
      },
      {
        label: 'Keep It Moving',
        text: 'Makes sense. Send over the specifics whenever you’re ready.',
      },
    ];
  }

  function buildCrossPlatformArbitrage(seedText = '') {
    const clean = String(seedText || '').trim() || 'One hard-won lesson from shipping real work today.';
    const firstLine = clean.split(/\r?\n/)[0].slice(0, 110);
    return [
      `[IG Carousel / Reel]\nHook: ${firstLine}\nSlide 2: Why most people miss this.\nSlide 3: The exact 3-step fix.\nSave this for your next build.`,
      `[X Thread Opener]\n${firstLine}\n\nMost people overcomplicate this. Here is the stripped-down playbook (1/5):`,
      `[LinkedIn Insight]\n${firstLine}\n\nWhat changed when I stopped chasing vanity metrics and focused on proof-of-work:\n→ Cut noise\n→ Shipped daily\n→ Measured real leverage`,
      `[YouTube Shorts 2s Hook]\n"Stop doing this if you want real results:" → Show the before/after in the first 2 seconds: ${firstLine}`,
    ].join('\n\n---\n\n');
  }

  const LIFE_HABIT_PRESETS = {
    everyday: [
      ['move', '🚶 20m Walk / Stretch'],
      ['water', '💧 2.5L Water'],
      ['connect', '💬 Message 1 Real Friend'],
      ['sunset', '🌙 Screen Off 10 PM'],
    ],
    creator: [
      ['workout', '🏋️ Workout + 8k–10k steps'],
      ['nutrition', '🥩 High protein + 3L water'],
      ['skincare', '🧴 AM SPF 50 + PM skincare'],
      ['sleep', '😴 7.5h+ sleep · 45m offline AM'],
      ['create', '🎬 Ship 1 Reel / Carousel + reply 60m'],
    ],
    student: [
      ['focus', '📚 2x 50m Deep Study Blocks'],
      ['recall', '🧠 Active Recall / Anki Review'],
      ['move', '🏋️ 30m Exercise + Walk'],
      ['sleep', '😴 7.5h+ Sleep · Zero Midnight Scroll'],
    ],
    armor: [
      ['prune', '✂️ Cut 3 Zero-Context Mutuals'],
      ['vault', '🛡 Weekly .igvault Backup'],
      ['create', '⚡ Log 1 Real-World Win'],
      ['sunset', '🌙 Digital Sunset < 10 PM'],
    ],
  };

  const ONBOARDING_MODES = {
    calm: {
      label: '🧘 Everyday Calm',
      desc: 'Hide Suggested posts, Ads & Reels. Keep only real friends.',
      lifePreset: 'everyday',
      uiDensity: 'balanced',
      desktopPrefs: { cleanView: true, hideAds: true, hideSuggested: true, hideReels: true },
      offNicheFilter: true,
    },
    creator: {
      label: '🎨 Creator & Photographer',
      desc: 'Hook & Reach Studio, 4:5/3:4 safe-crop, and Deal Calculator.',
      lifePreset: 'creator',
      uiDensity: 'warroom',
      desktopPrefs: { cleanView: true, hideAds: true, hideSuggested: true, gridBadges: true, autoSweepGrid: true },
      offNicheFilter: false,
    },
    student: {
      label: '📚 Student & Deep-Work',
      desc: 'Lock Reels & Explore, enable Prahar Raga focus, track study wins.',
      lifePreset: 'student',
      uiDensity: 'balanced',
      desktopPrefs: { cleanView: true, hideAds: true, hideSuggested: true, hideReels: true, calmExplore: true, zenMode: true },
      offNicheFilter: true,
    },
    armor: {
      label: '🛡 Privacy & Account Armor',
      desc: 'Zero-Context Mutual cleanup, DM Scam Shield & .igvault backups.',
      lifePreset: 'armor',
      uiDensity: 'balanced',
      desktopPrefs: { cleanView: true, hideAds: true, hideSuggested: true, guardSuggestedLikes: true },
      offNicheFilter: true,
    },
  };

  function applyOnboardingMode(modeId = 'creator', customKeywords = []) {
    const mode = ONBOARDING_MODES[modeId] || ONBOARDING_MODES.creator;
    const cleanKw = (Array.isArray(customKeywords) ? customKeywords : String(customKeywords || '').split(','))
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 30);
    return {
      odysseyPrefsPatch: {
        onboardingDone: true,
        userMode: ONBOARDING_MODES[modeId] ? modeId : 'creator',
        uiDensity: mode.uiDensity,
        lifePreset: mode.lifePreset,
        offNicheFilter: mode.offNicheFilter,
        nicheKeywords: cleanKw,
        dmScamShield: true,
      },
      desktopPrefsPatch: { ...mode.desktopPrefs },
      lifePreset: mode.lifePreset,
    };
  }

  function detectDmScamSignals(text = '') {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    if (!low) return { flagged: false, riskLevel: 'CLEAN', reason: '' };
    if (/(copyright infringement|account will be (disabled|suspended|deleted)|meta support|instagram support team|appeal form|verify your badge|blue tick fee)/i.test(low)) {
      return { flagged: true, riskLevel: 'CRITICAL', reason: 'Fake Meta Support / Account Suspension phishing lure' };
    }
    if (/(send (me )?(the )?(\d{4,6}|login|recovery) code|screenshot.*link|help me vote|ambassador.*(shipping|paypal|cashapp)|crypto.*guaranteed|whatsapp.*\+\d{7,})/i.test(low)) {
      return { flagged: true, riskLevel: 'HIGH', reason: 'Account takeover / ambassador fee / off-platform scam pattern' };
    }
    if (/(bit\.ly|tinyurl|t\.me\/|wa\.me\/)/i.test(low) && /\b(urgent|click|verify|prize|collab|won)\b/i.test(low)) {
      return { flagged: true, riskLevel: 'WARN', reason: 'Shortened link + urgency lure — verify sender before clicking' };
    }
    return { flagged: false, riskLevel: 'CLEAN', reason: '' };
  }

  function computeReachBaselineStatus(currentLikes = 0, currentComments = 0, recentPosts = []) {
    const curScore = Math.max(0, Number(currentLikes) || 0) + Math.max(0, Number(currentComments) || 0) * 4;
    const scores = (Array.isArray(recentPosts) ? recentPosts : [])
      .map((p) => Math.max(0, Number(p?.likes) || 0) + Math.max(0, Number(p?.comments) || 0) * 4)
      .filter((n) => n > 0)
      .sort((a, b) => a - b);
    if (scores.length < 3) {
      return { status: 'NORMAL', ratio: 1, baseline: curScore, summary: 'Need 3+ recent posts for baseline' };
    }
    const mid = Math.floor(scores.length / 2);
    const baseline = scores.length % 2 === 0 ? Math.round((scores[mid - 1] + scores[mid]) / 2) : scores[mid];
    const ratio = Number((curScore / Math.max(1, baseline)).toFixed(2));
    if (ratio >= 1.5) return { status: 'SURGE', ratio, baseline, summary: `🚀 ${ratio}x above 30d median (${baseline})` };
    if (ratio <= 0.45) return { status: 'THROTTLED', ratio, baseline, summary: `⚠ ${ratio}x of median (${baseline}) — possible non-follower throttle` };
    return { status: 'NORMAL', ratio, baseline, summary: `✓ Normal variance (${ratio}x of ${baseline} median)` };
  }

  function buildResetHudPatch() {
    return {
      desktopPrefsPatch: {
        creatorDrawer: true,
        zappedSelectors: [],
      },
      odysseyPrefsPatch: {
        uiDensity: 'balanced',
      },
    };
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
    evaluateZeroContextMutual,
    stripJargon,
    deliverBrutalTruth,
    detectNegationAwareSentiment,
    insertTextIntoComposer,
    createOdysseyShadowHost,
    triggerSacredPause,
    auditCaptionForReach,
    stripSlopFromCaption,
    analyzeContractClauses,
    computeLeveragePricing,
    generateContextDmReplies,
    buildCrossPlatformArbitrage,
    LIFE_HABIT_PRESETS,
    ONBOARDING_MODES,
    applyOnboardingMode,
    detectDmScamSignals,
    computeReachBaselineStatus,
    buildResetHudPatch,
  };

  if (root && typeof root === 'object') {
    root.__odysseyCore = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
