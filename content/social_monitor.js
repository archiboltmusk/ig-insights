/**
 * Passive multi-platform Social PA DOM monitor for X, LinkedIn, YouTube, TikTok, and Threads.
 * Strictly reads already-rendered DOM elements — never accesses cookies, never calls private APIs,
 * and never performs automated follow, unfollow, like, or DM actions.
 */

(() => {
  const STORAGE_KEY = 'ig_insights_state_v2';

  function detectPlatform() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes('x.com') || h.includes('twitter.com')) return 'x';
    if (h.includes('linkedin.com')) return 'linkedin';
    if (h.includes('youtube.com')) return 'youtube';
    if (h.includes('tiktok.com')) return 'tiktok';
    if (h.includes('threads.net')) return 'threads';
    return '';
  }

  function parseCompact(raw) {
    if (!raw) return null;
    const cleaned = String(raw).replace(/,/g, '').trim().toLowerCase();
    const m = cleaned.match(/([\d.]+)\s*([kmb])?/);
    if (!m) return null;
    const num = parseFloat(m[1]);
    if (!Number.isFinite(num)) return null;
    const mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'b' ? 1e9 : 1;
    return Math.round(num * mult);
  }

  function extractPlatformStats(platform) {
    const text = (document.body?.innerText || '').slice(0, 6000).replace(/\s+/g, ' ');
    if (platform === 'x') {
      const fg = text.match(/([\d.,]+\s*[KMB]?)\s+Following\b/i);
      const fl = text.match(/([\d.,]+\s*[KMB]?)\s+Followers?\b/i);
      const followers = fl ? parseCompact(fl[1]) : null;
      const following = fg ? parseCompact(fg[1]) : null;
      return followers !== null ? { followers, following, ratio: following ? followers / Math.max(1, following) : null } : null;
    }
    if (platform === 'linkedin') {
      const fl = text.match(/([\d.,]+\s*[KMB]?)\s+followers?\b/i);
      const cn = text.match(/([\d.,]+\s*[KMB]?)\s+connections?\b/i);
      const followers = fl ? parseCompact(fl[1]) : (cn ? parseCompact(cn[1]) : null);
      const following = cn ? parseCompact(cn[1]) : null;
      return followers !== null ? { followers, following, ratio: following ? followers / Math.max(1, following) : null } : null;
    }
    if (platform === 'youtube') {
      const sub = text.match(/([\d.,]+\s*[KMB]?)\s+subscribers?\b/i);
      const followers = sub ? parseCompact(sub[1]) : null;
      return followers !== null ? { followers, following: null, ratio: null } : null;
    }
    if (platform === 'tiktok') {
      const fg = text.match(/([\d.,]+\s*[KMB]?)\s+Following\b/i);
      const fl = text.match(/([\d.,]+\s*[KMB]?)\s+Followers?\b/i);
      const followers = fl ? parseCompact(fl[1]) : null;
      const following = fg ? parseCompact(fg[1]) : null;
      return followers !== null ? { followers, following, ratio: following ? followers / Math.max(1, following) : null } : null;
    }
    if (platform === 'threads') {
      const fl = text.match(/([\d.,]+\s*[KMB]?)\s+followers?\b/i);
      const followers = fl ? parseCompact(fl[1]) : null;
      return followers !== null ? { followers, following: null, ratio: null } : null;
    }
    return null;
  }

  function renderPaPill(platform, stats) {
    if (!stats || document.getElementById('ig-insights-social-pa-pill')) return;
    const labels = { x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', threads: 'Threads' };
    const pill = document.createElement('button');
    pill.id = 'ig-insights-social-pa-pill';
    pill.type = 'button';
    pill.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:9998;padding:8px 13px;border-radius:999px;border:1px solid rgba(61,214,181,0.45);background:rgba(15,23,42,0.92);backdrop-filter:blur(12px);color:#f8fafc;font-size:12px;font-weight:600;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.4);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
    const fStr = stats.followers !== null ? stats.followers.toLocaleString() : '—';
    const rStr = stats.ratio !== null ? ` · ${stats.ratio.toFixed(1)}x` : '';
    pill.textContent = `🎩 ${labels[platform] || platform} PA: ${fStr}${rStr} ↗`;
    pill.title = 'Open Personal PA Briefing';
    pill.addEventListener('click', () => {
      try {
        chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/pa' });
      } catch {}
    });
    document.body.appendChild(pill);
  }

  async function syncPassiveSnapshot() {
    const platform = detectPlatform();
    if (!platform) return;
    const stats = extractPlatformStats(platform);
    if (!stats) return;
    renderPaPill(platform, stats);

    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      if (!cur || !Array.isArray(cur.accounts)) return;
      const acc = cur.accounts.find((a) => a.platform === platform)
        || cur.accounts.find((a) => a.id === cur.activeAccountId)
        || cur.accounts[0];
      if (!acc) return;

      const prev = acc.ownMonitor;
      const changed = !prev
        || prev.followers !== stats.followers
        || prev.following !== stats.following
        || (Date.now() - (prev.updatedAt || 0) > 10 * 60 * 1000);
      if (!changed) return;

      if (acc.platform === platform || cur.accounts.length === 1) {
        acc.ownMonitor = {
          ...(acc.ownMonitor || {}),
          followers: stats.followers,
          following: stats.following,
          ratio: stats.ratio,
          updatedAt: Date.now(),
        };
      }
      acc.lastMonitoredAt = Date.now();
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {
      // ignore
    }
  }

  let timer = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(syncPassiveSnapshot, 1800);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', schedule);
  } else {
    schedule();
  }
  const obs = new MutationObserver(schedule);
  if (document.body) obs.observe(document.body, { childList: true, subtree: true });
})();
