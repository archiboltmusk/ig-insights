/**
 * Modular Focus Timer, Auto-Grayscale, Smart Comment Auto-Hide (Alt+H),
 * Selector Health & Anonymized Bug Report module for instagram.com.
 */
(function initFocusAndZen() {
  const STORAGE_KEY = 'ig_insights_state_v2';
  const TIMER_KEY = 'ig_insights_focus_timer_v1';
  let prefs = { focusTimerMinutes: 0, hideCommentsCompact: false };
  let commentOverride = null;

  function applyModes() {
    const root = document.documentElement;
    const isNarrow = window.innerWidth < 900;
    const hideComments = commentOverride !== null ? commentOverride : Boolean(prefs.hideCommentsCompact && isNarrow);
    root.classList.toggle('ig-insights-hide-comments', hideComments);
  }

  function tickFocusTimer() {
    const limitMin = Number(prefs.focusTimerMinutes) || 0;
    const isDistractingRoute = /^\/(reels|explore)\b/.test(window.location.pathname);
    if (limitMin <= 0 || !isDistractingRoute) {
      document.documentElement.classList.remove('ig-insights-grayscale');
      document.getElementById('ig-insights-focus-pill')?.remove();
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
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
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'ig-insights-focus-pill';
      pill.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;padding:5px 10px;border-radius:999px;background:rgba(24,24,27,0.92);border:1px solid rgba(255,255,255,0.16);color:#f5f5f5;font-size:11px;font-weight:600;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
      document.body.appendChild(pill);
    }
    const usedMin = Math.floor(rec.sec / 60);
    pill.textContent = overLimit
      ? `⏸ Focus Limit (${usedMin}/${limitMin}m · Grayscale)`
      : `⏱ ${usedMin}/${limitMin}m Focus`;
    pill.style.borderColor = overLimit ? '#ef4444' : 'rgba(255,255,255,0.16)';
  }

  function syncFromStorage() {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.storage?.local) return;
      chrome.storage.local.get(STORAGE_KEY).then((res) => {
        const dp = res?.[STORAGE_KEY]?.desktopPrefs || {};
        prefs = {
          focusTimerMinutes: Number(dp.focusTimerMinutes) || 0,
          hideCommentsCompact: Boolean(dp.hideCommentsCompact),
        };
        applyModes();
      }).catch(() => {});
    } catch {}
  }

  window.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      commentOverride = !document.documentElement.classList.contains('ig-insights-hide-comments');
      applyModes();
    }
  });
  window.addEventListener('resize', applyModes, { passive: true });

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) syncFromStorage();
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'IG_SELECTOR_HEALTH') {
        const health = globalThis.__igInsightsSelectors?.checkIgSelectorHealth(document) || { ok: false, healthy: 0, total: 0, checks: [] };
        const routeType = /^\/(p|reel)\//.test(window.location.pathname) ? '/post-or-reel/'
          : /^\/(explore|reels|direct|notifications)\b/.test(window.location.pathname) ? `/${window.location.pathname.split('/')[1]}/`
          : window.location.pathname === '/' ? '/home/' : '/profile/';
        const ver = chrome.runtime.getManifest?.()?.version || '17.0.0';
        const report = [
          `Extension: Social PA & IG Insights v${ver}`,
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
