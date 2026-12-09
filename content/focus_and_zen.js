/**
 * Odyssey Clean · Fit · Socially Active Focus Module:
 *  - Daily Reels/Explore Focus Timer with Auto-Grayscale & Creation-to-Consumption Gate
 *  - Deep Work Intentional Entry Gate (Alt+G)
 *  - Karma Yoga Zero-Number Zen Mode (Alt+Z)
 *  - 45-minute Posture & Hydration Nudge (Fit)
 *  - Smart Comment Auto-Hide (Alt+H)
 *  - Selector Health & Anonymized Bug Report module for instagram.com
 */
(function initFocusAndZen() {
  const core = globalThis.__odysseyCore || {};
  const STORAGE_KEY = core.STORAGE_KEY || 'ig_insights_state_v2';
  const TIMER_KEY = 'ig_insights_focus_timer_v1';
  const POSTURE_KEY = 'odyssey_posture_nudge_v1';
  const SESSION_KEY = 'odyssey_deep_work_session_v1';
  let prefs = { focusTimerMinutes: 0, hideCommentsCompact: false, zeroNumberZen: false, intentionalGate: false };
  let commentOverride = null;
  let zeroZenOverride = null;
  let sessionSeconds = 0;
  let gateShown = false;

  function localDateKey() {
    if (typeof core.getLocalDateKey === 'function') return core.getLocalDateKey();
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function applyModes() {
    const root = document.documentElement;
    const isNarrow = window.innerWidth < 900;
    const hideComments = commentOverride !== null ? commentOverride : Boolean(prefs.hideCommentsCompact && isNarrow);
    root.classList.toggle('ig-insights-hide-comments', hideComments);

    const zeroZen = zeroZenOverride !== null ? zeroZenOverride : Boolean(prefs.zeroNumberZen);
    root.classList.toggle('odyssey-zero-number-zen', zeroZen);
  }

  function openIntentionalGate(force = false) {
    if (!force && gateShown) return;
    if (!force && !prefs.intentionalGate) return;
    gateShown = true;
    try {
      const active = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (!force && active && active.endsAt > Date.now()) return;
    } catch {}

    const existing = document.getElementById('odyssey-intent-gate');
    if (existing) existing.remove();
    if (!document.body) return;

    const overlay = document.createElement('div');
    overlay.id = 'odyssey-intent-gate';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(2,6,23,0.84);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
    const card = document.createElement('div');
    card.style.cssText = 'width:min(440px,92vw);background:#0f172a;color:#f8fafc;border:1px solid rgba(56,189,248,0.35);border-radius:18px;padding:22px;box-shadow:0 24px 64px rgba(0,0,0,0.65);';
    card.innerHTML = '';

    const k = document.createElement('div');
    k.style.cssText = 'font-size:11px;color:#38bdf8;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;';
    k.textContent = 'Deep Work Entry Gate · Cal Newport';

    const h = document.createElement('div');
    h.style.cssText = 'font-size:16px;font-weight:700;margin-bottom:8px;';
    h.textContent = 'What are you here to ship or check?';

    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:12px;color:#94a3b8;margin-bottom:14px;';
    sub.textContent = 'Pick a focused time-box. When it ends, Odyssey nudges you back to real life.';

    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';

    const startSession = (label, minutes) => {
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ label, endsAt: Date.now() + minutes * 60000 }));
      } catch {}
      overlay.remove();
    };

    [
      ['Ship Work (10m)', 10],
      ['Reply to Peers (5m)', 5],
      ['Local / Food Research (5m)', 5],
    ].forEach(([label, mins]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'padding:8px 12px;border-radius:10px;border:none;background:#0ea5e9;color:#020617;font-weight:700;font-size:12px;cursor:pointer;';
      b.addEventListener('click', () => startSession(label, mins));
      btns.appendChild(b);
    });

    const skip = document.createElement('button');
    skip.type = 'button';
    skip.textContent = 'Dismiss';
    skip.style.cssText = 'padding:8px 12px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#cbd5e1;font-weight:600;font-size:12px;cursor:pointer;';
    skip.addEventListener('click', () => overlay.remove());
    btns.appendChild(skip);

    card.append(k, h, sub, btns);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  function tickDeepWorkSession() {
    try {
      const active = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (!active || !active.endsAt) return;
      if (Date.now() >= active.endsAt && !active.completed) {
        active.completed = true;
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(active));
        document.documentElement.classList.add('ig-insights-grayscale');
        let pill = document.getElementById('ig-insights-focus-pill');
        if (!pill && document.body) {
          pill = document.createElement('div');
          pill.id = 'ig-insights-focus-pill';
          pill.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;padding:6px 12px;border-radius:999px;background:rgba(24,24,27,0.94);border:1px solid #10b981;color:#f5f5f5;font-size:11px;font-weight:600;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
          document.body.appendChild(pill);
        }
        if (pill) pill.textContent = `✓ ${active.label} Complete — Return to Real Life`;
      }
    } catch {}
  }

  function maybeShowPostureNudge() {
    sessionSeconds += 5;
    if (sessionSeconds < 45 * 60) return;
    sessionSeconds = 0;
    try {
      const last = Number(localStorage.getItem(POSTURE_KEY) || 0);
      if (Date.now() - last < 40 * 60000) return;
      localStorage.setItem(POSTURE_KEY, String(Date.now()));
    } catch {}

    let banner = document.getElementById('odyssey-posture-nudge');
    if (!banner && document.body) {
      banner = document.createElement('div');
      banner.id = 'odyssey-posture-nudge';
      banner.style.cssText = 'position:fixed;bottom:56px;right:16px;z-index:9999;padding:8px 12px;border-radius:12px;background:rgba(15,23,42,0.95);border:1px solid rgba(16,185,129,0.45);color:#f8fafc;font-size:12px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.45);font-family:-apple-system,BlinkMacSystemFont,sans-serif;display:flex;align-items:center;gap:8px;';
      const msg = document.createElement('span');
      msg.textContent = '💧 Fit Check: Stand up, fix posture, drink water & walk 2 min.';
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.textContent = 'Done ✓';
      okBtn.style.cssText = 'background:#10b981;color:#022c22;border:none;border-radius:8px;padding:3px 8px;font-weight:700;cursor:pointer;font-size:11px;';
      okBtn.addEventListener('click', () => {
        core.sendStatePatch?.({ wellnessCheck: 'hydration' });
        banner.remove();
      });
      banner.append(msg, okBtn);
      document.body.appendChild(banner);
    }
  }

  function tickFocusTimer() {
    maybeShowPostureNudge();
    tickDeepWorkSession();

    const limitMin = Number(prefs.focusTimerMinutes) || 0;
    const isDistractingRoute = /^\/(reels|explore)\b/.test(window.location.pathname);
    if (limitMin <= 0 || !isDistractingRoute) {
      document.documentElement.classList.remove('ig-insights-grayscale');
      document.getElementById('ig-insights-focus-pill')?.remove();
      return;
    }
    const today = localDateKey();
    let rec = { date: today, sec: 0 };
    try {
      const parsed = JSON.parse(localStorage.getItem(TIMER_KEY) || '{}');
      if (parsed.date === today && Number.isFinite(parsed.sec)) rec = parsed;
    } catch {}
    rec.sec += 5;
    try { localStorage.setItem(TIMER_KEY, JSON.stringify(rec)); } catch {}

    const limitSec = limitMin * 60;
    const overLimit = rec.sec >= limitSec;
    document.documentElement.classList.toggle('ig-insights-grayscale', overLimit);

    let pill = document.getElementById('ig-insights-focus-pill');
    if (!pill && document.body) {
      pill = document.createElement('div');
      pill.id = 'ig-insights-focus-pill';
      pill.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;padding:6px 12px;border-radius:999px;background:rgba(24,24,27,0.94);border:1px solid rgba(255,255,255,0.16);color:#f5f5f5;font-size:11px;font-weight:600;font-family:-apple-system,BlinkMacSystemFont,sans-serif;display:flex;align-items:center;gap:8px;';
      document.body.appendChild(pill);
    }
    if (pill) {
      const usedMin = Math.floor(rec.sec / 60);
      pill.textContent = overLimit
        ? `⏸ Clean Limit (${usedMin}/${limitMin}m · Grayscale) — Ship 1 Work or Walk`
        : `⏱ ${usedMin}/${limitMin}m Focus`;
      pill.style.borderColor = overLimit ? '#ef4444' : 'rgba(255,255,255,0.16)';
    }
  }

  function syncFromStorage() {
    const reader = typeof core.safeStorageGet === 'function'
      ? core.safeStorageGet(STORAGE_KEY)
      : (typeof chrome !== 'undefined' && chrome.runtime?.id && chrome.storage?.local
          ? chrome.storage.local.get(STORAGE_KEY)
          : Promise.resolve({}));

    Promise.resolve(reader).then((res) => {
      const dp = res?.[STORAGE_KEY]?.desktopPrefs || {};
      prefs = {
        focusTimerMinutes: Number(dp.focusTimerMinutes) || 0,
        hideCommentsCompact: Boolean(dp.hideCommentsCompact),
        zeroNumberZen: Boolean(dp.zeroNumberZen),
        intentionalGate: Boolean(dp.intentionalGate),
      };
      applyModes();
      openIntentionalGate(false);
    }).catch(() => {});
  }

  window.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      commentOverride = !document.documentElement.classList.contains('ig-insights-hide-comments');
      applyModes();
    } else if (e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      zeroZenOverride = !document.documentElement.classList.contains('odyssey-zero-number-zen');
      applyModes();
    } else if (e.altKey && (e.key === 'g' || e.key === 'G')) {
      e.preventDefault();
      openIntentionalGate(true);
    }
  });
  window.addEventListener('resize', applyModes, { passive: true });

  if (core.isExtAlive?.() && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) syncFromStorage();
    });
  }

  if (core.isExtAlive?.() && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'IG_SELECTOR_HEALTH') {
        const health = globalThis.__igInsightsSelectors?.checkIgSelectorHealth(document) || { ok: false, healthy: 0, total: 0, checks: [] };
        const routeType = /^\/(p|reel)\//.test(window.location.pathname) ? '/post-or-reel/'
          : /^\/(explore|reels|direct|notifications)\b/.test(window.location.pathname) ? `/${window.location.pathname.split('/')[1]}/`
          : window.location.pathname === '/' ? '/home/' : '/profile/';
        const ver = chrome.runtime.getManifest?.()?.version || '18.0.0';
        const report = [
          `Extension: Odyssey — Craft & Social PA v${ver}`,
          `Route Type: ${routeType}`,
          `Viewport: ${window.innerWidth}x${window.innerHeight}`,
          `Selector Health: ${health.healthy}/${health.total} valid`,
          `Failing Selectors: ${health.checks.filter((c) => !c.valid).map((c) => c.name).join(', ') || 'None'}`,
        ].join('\n');
        sendResponse({ health, report });
      }
    });
  }

  syncFromStorage();
  setInterval(tickFocusTimer, 5000);
})();
