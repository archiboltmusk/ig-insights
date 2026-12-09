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
