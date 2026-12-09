/**
 * Odyssey Signal Firewall:
 *  - Filters low-value mass-entertainment, gossip, and distraction accounts out of sight
 *  - Zero-network offline heuristic index for instant Day-1 protection
 *  - Optional user-key enrichment for TMDB and user-configured directory APIs (cached locally)
 */

const DISTRACTION_BIO_PATTERNS = [
  '18+ link', '18+ creator', 'nsfw', 'link in bio 18+', 'spicy link',
  'subscription page 18+', 'tabloid', 'paparazzi', 'gossip', 'reality tv',
  'celebrity news', 'red carpet', 'imdb.com/name/', 'themoviedb.org/person/',
  'fan club', 'bollywood updates', 'hollywood updates', 'entertainment news',
];

export function evaluateSignalValue({
  username = '',
  bioText = '',
  externalLinks = [],
  allowlist = [],
  blocklist = [],
  cachedVerdict = null,
} = {}) {
  const handle = String(username || '').trim().replace(/^@/, '').toLowerCase();
  if (!handle) return { blocked: false, category: null, reason: '', source: '' };

  const allowSet = new Set((Array.isArray(allowlist) ? allowlist : []).map((u) => String(u).trim().toLowerCase()));
  if (allowSet.has(handle)) {
    return { blocked: false, category: null, reason: 'Allowlisted', source: 'user' };
  }

  const blockSet = new Set((Array.isArray(blocklist) ? blocklist : []).map((u) => String(u).trim().toLowerCase()));
  if (blockSet.has(handle)) {
    return { blocked: true, category: 'custom', reason: 'Blocked by your Signal Firewall', source: 'user' };
  }

  if (cachedVerdict && cachedVerdict.blocked) {
    return {
      blocked: true,
      category: cachedVerdict.category || 'celebrity',
      reason: cachedVerdict.reason || 'Matched external directory',
      source: cachedVerdict.source || 'cache',
    };
  }

  const linksStr = (Array.isArray(externalLinks) ? externalLinks : [])
    .map((l) => (typeof l === 'string' ? l : `${l?.href || ''} ${l?.domain || ''}`))
    .join(' ')
    .toLowerCase();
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

/**
 * Optional live lookup via user-provided TMDB key or custom directory endpoint (executed in background.js).
 */
export async function queryExternalDirectories({
  query = '',
  tmdbApiKey = '',
  customDirectoryUrl = '',
  customDirectoryKey = '',
} = {}) {
  const q = String(query || '').trim();
  if (!q) return null;

  if (customDirectoryUrl && /^https:\/\//i.test(customDirectoryUrl)) {
    try {
      const sep = customDirectoryUrl.includes('?') ? '&' : '?';
      const headers = { Accept: 'application/json' };
      if (customDirectoryKey) headers.Authorization = `Bearer ${customDirectoryKey}`;
      const res = await fetch(`${customDirectoryUrl}${sep}q=${encodeURIComponent(q)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.results) ? data.results : []);
        const first = list[0];
        if (first?.name || first?.title) {
          return {
            blocked: true,
            category: 'directory',
            reason: `Directory match (${first.name || first.title})`,
            source: 'custom-directory',
          };
        }
      }
    } catch {
      // ignore network/auth errors
    }
  }

  if (tmdbApiKey) {
    try {
      const res = await fetch(`https://api.themoviedb.org/3/search/person?api_key=${encodeURIComponent(tmdbApiKey)}&query=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        const first = Array.isArray(data?.results) ? data.results[0] : null;
        if (first && Number(first.popularity) >= 8) {
          return {
            blocked: true,
            category: 'celebrity',
            reason: `TMDB celebrity match (${first.name})`,
            source: 'tmdb',
          };
        }
      }
    } catch {
      // ignore network/auth errors
    }
  }

  return null;
}
