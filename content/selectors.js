/**
 * Centralized Instagram DOM Selector Registry & Health Diagnostics.
 * Loaded before content/ig_enhance.js in manifest.json (zero build step)
 * and importable in Node tests via createRequire.
 */
(function initIgInsightsSelectors(root) {
  const IG_SELECTORS = {
    mainHeader: 'main header',
    profileStatsList: 'main header ul:not(:has(img)):not(:has(canvas))',
    highlightLists: 'main header ul:has(img), main ul:has(img)',
    followersLink: 'a[href*="/followers/"]:not([href*="mutual"])',
    followingLink: 'a[href*="/following/"]',
    likedByCountLink: 'a[href*="/liked_by/"]:not(:has(img)):not(:has(canvas))',
    postDialog: 'div[role="dialog"]',
    feedArticle: 'main article',
    gridPostTile: 'main a[href*="/p/"], main a[href*="/reel/"]',
    storySection: 'section',
  };

  function isHighlightList(ul) {
    if (!ul || typeof ul.querySelector !== 'function') return false;
    if (ul.closest && ul.closest('.ig-insights-profile-bar, .ig-insights-intel-card')) return true;
    return Boolean(ul.querySelector('img, canvas'));
  }

  function isMutualFollowersElement(el) {
    if (!el) return false;
    const href = typeof el.getAttribute === 'function' ? (el.getAttribute('href') || '') : '';
    if (/mutual/i.test(href)) return true;
    const txt = (el.innerText || el.textContent || '').trim();
    return /^Followed by\b/i.test(txt);
  }

  function checkIgSelectorHealth(doc = (typeof document !== 'undefined' ? document : null)) {
    if (!doc || typeof doc.querySelector !== 'function') {
      return { ok: false, total: 0, healthy: 0, checks: [] };
    }
    const entries = Object.entries(IG_SELECTORS);
    const checks = entries.map(([name, selector]) => {
      let valid = true;
      let matched = false;
      try {
        matched = Boolean(doc.querySelector(selector));
      } catch {
        valid = false;
      }
      return { name, selector, valid, matched };
    });
    const healthy = checks.filter((c) => c.valid).length;
    return {
      ok: healthy === checks.length,
      total: checks.length,
      healthy,
      checks,
    };
  }

  const api = {
    IG_SELECTORS,
    isHighlightList,
    isMutualFollowersElement,
    checkIgSelectorHealth,
  };

  if (root && typeof root === 'object') {
    root.__igInsightsSelectors = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
