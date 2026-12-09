/**
 * Passive multi-platform Odyssey Social PA DOM monitor for X, LinkedIn, YouTube, TikTok, and Threads.
 * Strictly reads already-rendered DOM elements — never accesses cookies, never calls private APIs,
 * and never performs automated follow, unfollow, like, or DM actions.
 *
 * Routes state updates through background.js's serialized updateState() queue to prevent race conditions.
 */

(() => {
  const core = globalThis.__odysseyCore || {};
  const STORAGE_KEY = core.STORAGE_KEY || 'ig_insights_state_v2';
  let lastSyncedKey = '';
  let lastSyncedAt = 0;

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

  function extractFromSelectors(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const txt = el.getAttribute('aria-label') || el.textContent || '';
        const val = parseCompact(txt);
        if (val !== null) return val;
      } catch {}
    }
    return null;
  }

  function extractPlatformStats(platform) {
    // 1. Prefer semantic DOM selectors (independent of bio length or localization)
    if (platform === 'x') {
      const followers = extractFromSelectors(['a[href$="/verified_followers"]', 'a[href$="/followers"]']);
      const following = extractFromSelectors(['a[href$="/following"]']);
      if (followers !== null) {
        return { followers, following, ratio: following ? followers / Math.max(1, following) : null };
      }
    }
    if (platform === 'youtube') {
      const followers = extractFromSelectors(['#subscriber-count', 'yt-content-metadata-view-model']);
      if (followers !== null) return { followers, following: null, ratio: null };
    }
    if (platform === 'tiktok') {
      const followers = extractFromSelectors(['[data-e2e="followers-count"]']);
      const following = extractFromSelectors(['[data-e2e="following-count"]']);
      if (followers !== null) {
        return { followers, following, ratio: following ? followers / Math.max(1, following) : null };
      }
    }

    // 2. Fallback to full header/main text (no 6,000-char cutoff)
    const rootEl = document.querySelector('main') || document.body;
    const text = (rootEl?.innerText || '').slice(0, 24000).replace(/\s+/g, ' ');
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

  let socialWisdomIdx = 0;
  function renderOdysseySocialPill() {
    const rApi = globalThis.__odysseyRaga;
    if (!rApi || !document.body) return;
    let pill = document.getElementById('odyssey-tactical-pill');
    const hr = new Date().getHours();
    const raga = rApi.getPraharRaga(hr, 'auto');
    const wisdom = rApi.getContextualWisdom('work_focus', socialWisdomIdx);
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'odyssey-tactical-pill';
      pill.className = 'odyssey-tactical-pill';

      const ragaBtn = document.createElement('button');
      ragaBtn.type = 'button';
      ragaBtn.className = 'odyssey-tactical-btn';
      ragaBtn.dataset.role = 'raga';
      ragaBtn.textContent = `◎ ${raga.name}`;
      ragaBtn.title = `${raga.prahar} — ${raga.mood}`;
      ragaBtn.addEventListener('click', async () => {
        const opts = { hour: new Date().getHours(), ragaId: 'auto', volume: 0.18, droneOnly: false };
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          try {
            const res = await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_TOGGLE', ...opts });
            if (res && res.supported !== false) {
              ragaBtn.classList.toggle('active', Boolean(res.playing));
              ragaBtn.textContent = res.playing ? `◉ ${res.raga?.name || raga.name}` : `◎ ${res.raga?.name || raga.name}`;
              return;
            }
          } catch {}
        }
        const out = rApi.toggleRagaAudio(opts.hour, opts);
        ragaBtn.classList.toggle('active', out.playing);
        ragaBtn.textContent = out.playing ? `◉ ${out.raga.name}` : `◎ ${out.raga.name}`;
      });

      const wisdomEl = document.createElement('span');
      wisdomEl.className = 'odyssey-tactical-wisdom';
      wisdomEl.textContent = `${wisdom.line} — ${wisdom.source}`;
      wisdomEl.title = 'Click for next Ancient Wisdom verse';
      wisdomEl.addEventListener('click', () => {
        socialWisdomIdx += 1;
        const w = rApi.getContextualWisdom('work_focus', socialWisdomIdx);
        wisdomEl.textContent = `${w.line} — ${w.source}`;
      });

      pill.append(ragaBtn, wisdomEl);
      document.body.appendChild(pill);

      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_STATUS', hour: hr, ragaId: 'auto' })
          .then((res) => {
            if (res && res.supported !== false) {
              ragaBtn.classList.toggle('active', Boolean(res.playing));
              ragaBtn.textContent = res.playing ? `◉ ${res.raga?.name || raga.name}` : `◎ ${res.raga?.name || raga.name}`;
            }
          })
          .catch(() => {});
      }
    }
  }

  function renderPaPill(platform, stats) {
    if (!stats || !document.body) return;
    const labels = { x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', threads: 'Threads' };
    let pill = document.getElementById('ig-insights-social-pa-pill');
    if (!pill) {
      pill = document.createElement('button');
      pill.id = 'ig-insights-social-pa-pill';
      pill.type = 'button';
      pill.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:9998;padding:8px 13px;border-radius:999px;border:1px solid rgba(255,255,255,0.16);background:rgba(10,12,16,0.78);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);box-shadow:inset 0 1px 0 rgba(255,255,255,0.16),0 10px 28px rgba(0,0,0,0.55);color:#f5f5f7;font-size:12px;font-weight:600;cursor:pointer;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Roboto,sans-serif;';
      pill.title = 'Open Odyssey Personal PA Briefing';
      pill.addEventListener('click', () => {
        core.safeSendMessage?.({ type: 'OPEN_ROUTE', path: 'index.html#/pa' });
      });
      document.body.appendChild(pill);
    }
    const fStr = stats.followers !== null ? stats.followers.toLocaleString() : '—';
    const rStr = stats.ratio !== null ? ` · ${stats.ratio.toFixed(1)}x` : '';
    pill.textContent = `🧭 ${labels[platform] || platform} PA: ${fStr}${rStr} ↗`;
  }

  async function syncPassiveSnapshot() {
    renderOdysseySocialPill();
    const platform = detectPlatform();
    if (!platform) return;
    const stats = extractPlatformStats(platform);
    if (!stats) return;
    renderPaPill(platform, stats);

    const key = `${platform}:${stats.followers}:${stats.following}`;
    if (key === lastSyncedKey && Date.now() - lastSyncedAt < 10 * 60 * 1000) return;

    if (typeof core.sendStatePatch === 'function') {
      const ok = await core.sendStatePatch({
        platform,
        ownMonitor: stats,
        lastMonitoredAt: Date.now(),
      });
      if (ok) {
        lastSyncedKey = key;
        lastSyncedAt = Date.now();
      }
      return;
    }

    try {
      const res = await core.safeStorageGet?.(STORAGE_KEY);
      if (res?.[STORAGE_KEY]) {
        lastSyncedKey = key;
        lastSyncedAt = Date.now();
      }
    } catch {}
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
