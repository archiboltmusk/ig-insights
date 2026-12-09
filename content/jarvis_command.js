/**
 * Odyssey Jarvis Command Palette (Cmd+Shift+J / Ctrl+Shift+J), Browser-Native Voice Mode,
 * 1-Click Compose Box Draft Injector + Law 4 Conciseness & Caption Hygiene Check,
 * and Negation-Aware No-Argument Sentiment Sentinel (Law 9) across all platforms.
 *
 * 100% policy-safe: never automates Follow, Unfollow, Like, DM, or Publish clicks.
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
    const rx = map[platform] || map.instagram;
    const m = packText.match(rx);
    return (m ? m[1] : packText).trim();
  }

  function analyzeHygieneLocal(text) {
    const str = String(text || '');
    if (!str.trim()) return { clean: true, summary: 'Empty draft' };
    const tags = str.match(/#[\w\u00C0-\u024F]+/g) || [];
    const seen = new Set();
    const dupes = [];
    for (const t of tags) {
      const low = t.toLowerCase();
      if (seen.has(low)) dupes.push(low);
      else seen.add(low);
    }
    const issues = [];
    if (str.length > 2200) issues.push(`Over 2,200 chars (+${str.length - 2200})`);
    if (tags.length > 30) issues.push(`Too many hashtags (${tags.length}/30)`);
    if (dupes.length > 0) issues.push(`Duplicate hashtags: ${dupes.slice(0, 3).join(', ')}`);
    // Law 4: Always Say Less Than Necessary
    if (str.length > 900 && !str.includes('\n\n')) {
      issues.push('Law 4: Dense wall of text — trim or break into crisp lines');
    }
    return {
      clean: issues.length === 0,
      summary: issues.length === 0 ? `✓ Hygiene & Law 4 clean (${str.length} chars · ${tags.length} tags)` : `⚠ ${issues.join(' · ')}`,
    };
  }

  function scanVisibleSentiment() {
    const nodes = document.querySelectorAll('article span, [data-testid="tweetText"], .ytd-comment-renderer #content-text, [role="dialog"] span');
    const comments = [];
    for (let i = 0; i < Math.min(nodes.length, 60); i += 1) {
      const txt = (nodes[i].textContent || '').trim();
      if (txt.length >= 12 && txt.length <= 400) comments.push(txt);
    }
    if (typeof core.detectNegationAwareSentiment === 'function') {
      const res = core.detectNegationAwareSentiment(comments);
      return { flagged: res.flagged, hits: res.hits, total: res.total, terms: res.matchedTerms.slice(0, 4) };
    }
    return { flagged: false, hits: 0, total: comments.length, terms: [] };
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

  async function loadJarvisContext() {
    try {
      const res = typeof core.safeStorageGet === 'function'
        ? await core.safeStorageGet(STORAGE_KEY)
        : await chrome.storage.local.get(STORAGE_KEY);
      const state = res[STORAGE_KEY] || {};
      const accounts = Array.isArray(state.accounts) ? state.accounts : [];
      const acc = accounts.find((a) => a.id === state.activeAccountId) || accounts[0] || {};
      const queue = Array.isArray(acc.jarvisQueue) ? acc.jarvisQueue.filter((q) => !q.used) : [];
      const digest = acc.paDigest || {};
      const deals = Array.isArray(acc.deals) ? acc.deals : [];
      const overdue = deals.filter((d) => d && d.status !== 'Paid' && d.dueAt && new Date(d.dueAt).getTime() < Date.now()).length;
      return { state, acc, queue, digest, overdue, platform: detectPlatform() };
    } catch {
      return { state: {}, acc: {}, queue: [], digest: {}, overdue: 0, platform: detectPlatform() };
    }
  }

  function speakText(text) {
    if (!('speechSynthesis' in window) || !text) return false;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.04;
    window.speechSynthesis.speak(utter);
    return true;
  }

  async function toggleJarvisOverlay() {
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) {
      existing.remove();
      return;
    }

    const ctx = await loadJarvisContext();
    const sentiment = scanVisibleSentiment();
    const topDraft = ctx.queue[0];
    const platformDraft = topDraft ? extractPlatformSection(topDraft.pack, ctx.platform) : (ctx.state.captionDraft || '');

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(2,6,23,0.72);backdrop-filter:blur(8px);display:flex;align-items:flex-start;justify-content:center;padding-top:10vh;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

    const box = document.createElement('div');
    box.style.cssText = 'width:min(620px,92vw);background:#0f172a;color:#f8fafc;border:1px solid rgba(56,189,248,0.35);border-radius:16px;padding:18px;box-shadow:0 24px 64px rgba(0,0,0,0.65);';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;';
    const title = document.createElement('div');
    title.style.cssText = 'font-weight:700;font-size:15px;';
    title.textContent = `🧭 Odyssey Command Bar · ${ctx.acc.name || 'Creator'} (${ctx.platform.toUpperCase()})`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.style.cssText = 'background:transparent;border:1px solid rgba(148,163,184,0.3);color:#cbd5e1;border-radius:8px;padding:4px 9px;cursor:pointer;';
    closeBtn.addEventListener('click', () => overlay.remove());
    header.append(title, closeBtn);

    const statusLine = document.createElement('div');
    statusLine.style.cssText = 'font-size:12px;color:#94a3b8;background:rgba(30,41,59,0.75);padding:10px 12px;border-radius:10px;margin-bottom:12px;line-height:1.5;';
    statusLine.textContent = `Craft: ${ctx.digest.craftScore ?? '—'}/100 · PR: ${ctx.digest.prScore ?? '—'}/100 · ${ctx.queue.length} queued draft(s) · ${ctx.overdue} overdue deal(s)` +
      (ctx.digest.topPr ? ` · Top PR: ${ctx.digest.topPr}` : '') +
      (sentiment.flagged ? ` · 🛡 Law 9 Sentinel: Heated thread (${sentiment.terms.join(', ')}) — win by shipping work, not arguing` : '');

    const cmdInput = document.createElement('input');
    cmdInput.type = 'text';
    cmdInput.placeholder = 'Ask Odyssey: "brief", "inject", "deals", "pa", "hygiene", "work"...';
    cmdInput.style.cssText = 'width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:#020617;color:#f8fafc;font-size:13px;margin-bottom:12px;outline:none;';

    const feedback = document.createElement('div');
    feedback.style.cssText = 'font-size:12px;color:#38bdf8;margin-bottom:10px;min-height:16px;';

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';

    const makeBtn = (label, onClick, primary = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = primary
        ? 'padding:8px 12px;border-radius:9px;border:none;background:#0ea5e9;color:#020617;font-weight:700;font-size:12px;cursor:pointer;'
        : 'padding:8px 12px;border-radius:9px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#f8fafc;font-weight:600;font-size:12px;cursor:pointer;';
      b.addEventListener('click', onClick);
      return b;
    };

    const briefScript = `Odyssey brief. Craft score is ${ctx.digest.craftScore ?? 65} out of 100. PR score is ${ctx.digest.prScore ?? 70} out of 100. ${ctx.digest.topPr || ''} ${ctx.digest.topGrowth || ''}`;

    const runTextCommand = (raw) => {
      const q = String(raw || '').toLowerCase();
      if (q.includes('brief') || q.includes('speak')) {
        speakText(briefScript);
        feedback.textContent = briefScript;
      } else if (q.includes('inject') || q.includes('draft')) {
        const composer = findActiveComposer();
        if (composer && platformDraft) {
          const doInject = () => {
            insertText(composer, platformDraft);
            feedback.textContent = `Injected draft. ${analyzeHygieneLocal(platformDraft).summary}`;
          };
          if (sentiment.flagged && typeof core.triggerSacredPause === 'function') {
            core.triggerSacredPause('Heated thread detected — does replying here build who you are becoming?', doInject);
          } else {
            doInject();
          }
        } else {
          feedback.textContent = 'Open a post/caption box first, or click Copy in Personal PA.';
        }
      } else if (q.includes('hygiene') || q.includes('check')) {
        const composer = findActiveComposer();
        const txt = composer ? (composer.value || composer.textContent || '') : platformDraft;
        feedback.textContent = analyzeHygieneLocal(txt).summary;
      } else if (q.includes('work')) {
        const note = cmdInput.value.replace(/^work\s*/i, '').trim() || 'Shipped original work on ' + ctx.platform;
        core.sendStatePatch?.({ proofOfWork: { title: note, platform: ctx.platform } });
        feedback.textContent = `Logged Proof of Work: "${note}"`;
      } else if (q.includes('deal')) {
        core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/deals' });
        overlay.remove();
      } else {
        core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/pa' });
        overlay.remove();
      }
    };

    btnRow.append(
      makeBtn('🔊 Speak Brief', () => {
        const ok = speakText(briefScript);
        feedback.textContent = ok ? 'Speaking Odyssey briefing…' : 'Speech synthesis unavailable in this browser.';
      }, true),
      makeBtn('⚡ 2-Min Craft', () => {
        const note = cmdInput.value.trim() || `2-Min Craft Sprint on ${ctx.platform}`;
        core.sendStatePatch?.({ proofOfWork: { title: note, platform: ctx.platform } });
        feedback.textContent = `✓ Atomic Habit logged: "${note}"`;
      }),
      makeBtn('🎙 Voice Cmd', () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
          feedback.textContent = 'Voice recognition not supported here — type a command above.';
          return;
        }
        const rec = new SR();
        rec.lang = 'en-US';
        feedback.textContent = 'Listening… say "brief", "inject", "deals", or "PA"';
        rec.onresult = (ev) => {
          const spoken = ev.results?.[0]?.[0]?.transcript || '';
          cmdInput.value = spoken;
          runTextCommand(spoken);
        };
        rec.start();
      }),
      makeBtn('✨ Inject Draft', () => {
        const composer = findActiveComposer();
        if (!composer) {
          navigator.clipboard?.writeText(platformDraft || '').catch(() => {});
          feedback.textContent = 'No open compose box found — copied draft to clipboard instead.';
          return;
        }
        const doInject = () => {
          insertText(composer, platformDraft || 'Ready to ship today!');
          feedback.textContent = analyzeHygieneLocal(platformDraft).summary;
        };
        if (sentiment.flagged && typeof core.triggerSacredPause === 'function') {
          core.triggerSacredPause('Heated thread detected — breathe 3s before replying.', doInject);
        } else {
          doInject();
        }
      }),
      makeBtn('🧘 Zero-Number Zen (Alt+Z)', () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', altKey: true, bubbles: true }));
        const on = document.documentElement.classList.contains('odyssey-zero-number-zen');
        feedback.textContent = on ? 'Karma Yoga Zero-Number Zen: ON (counts hidden)' : 'Karma Yoga Zero-Number Zen: OFF';
      }),
      makeBtn('🚪 Deep Work Gate (Alt+G)', () => {
        overlay.remove();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', altKey: true, bubbles: true }));
      }),
      makeBtn('📋 Open Odyssey PA ↗', () => {
        core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/pa' });
        overlay.remove();
      }),
      makeBtn('💼 Brand Deals ↗', () => {
        core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/deals' });
        overlay.remove();
      })
    );

    cmdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') overlay.remove();
      if (e.key === 'Enter') runTextCommand(cmdInput.value);
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.remove();
    });

    box.append(header, statusLine, cmdInput, feedback, btnRow);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    cmdInput.focus();
  }

  function attachComposeHelper() {
    const composer = findActiveComposer();
    if (!composer || document.getElementById(COMPOSE_PILL_ID)) return;
    const pill = document.createElement('button');
    pill.id = COMPOSE_PILL_ID;
    pill.type = 'button';
    pill.textContent = '🧭 Odyssey Draft + Law 4 Check';
    pill.style.cssText = 'position:fixed;left:18px;bottom:18px;z-index:9998;padding:7px 12px;border-radius:999px;border:1px solid rgba(56,189,248,0.45);background:rgba(15,23,42,0.92);color:#f8fafc;font-size:12px;font-weight:600;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.4);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
    pill.addEventListener('click', async () => {
      const ctx = await loadJarvisContext();
      const top = ctx.queue[0];
      const draft = top ? extractPlatformSection(top.pack, ctx.platform) : (ctx.state.captionDraft || '');
      const target = findActiveComposer();
      if (target && draft) {
        const sentiment = scanVisibleSentiment();
        const doInject = () => {
          insertText(target, draft);
          const h = analyzeHygieneLocal(draft);
          pill.textContent = h.clean ? '✓ Draft Injected (Clean)' : `⚠ ${h.summary}`;
        };
        if (sentiment.flagged && typeof core.triggerSacredPause === 'function') {
          core.triggerSacredPause('Heated thread detected — breathe 3s before posting.', doInject);
        } else {
          doInject();
        }
      } else {
        toggleJarvisOverlay();
      }
    });
    document.body.appendChild(pill);
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      toggleJarvisOverlay();
    }
  });

  if (core.isExtAlive?.() && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'TOGGLE_JARVIS_PALETTE') {
        toggleJarvisOverlay();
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
