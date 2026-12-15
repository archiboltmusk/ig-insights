/**
 * Applies user-selected visual & media UX enhancements on instagram.com desktop web.
 * Strictly operates on already-rendered DOM elements — never reads cookies,
 * never calls private Instagram APIs, and never automates follow/unfollow/DM actions.
 */

const STORAGE_KEY = 'ig_insights_state_v2';
const PLANNED_GRID_KEY = 'ig_insights_planned_grid';
let lastRoutePath = window.location.pathname;
let lastFollowSource = '';

function safeStorageGet(key) {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.storage?.local) {
      return new Promise(() => {});
    }
    return Promise.resolve(chrome.storage.local.get(key)).catch(() => new Promise(() => {}));
  } catch {
    return new Promise(() => {});
  }
}

const CLASS_MAP = {
  focusMode: 'ig-insights-focus-mode',
  hideReels: 'ig-insights-hide-reels',
  hideExplore: 'ig-insights-hide-explore',
  hideSuggested: 'ig-insights-hide-suggested',
  oledDark: 'ig-insights-oled-dark',
  wideDMs: 'ig-insights-wide-dms',
  wideFeed: 'ig-insights-wide-feed',
  cinemaMode: 'ig-insights-cinema-mode',
  mobileFrame: 'ig-insights-mobile-frame',
  dmPrivacyBlur: 'ig-insights-dm-blur',
  zenMode: 'ig-insights-zen-mode',
  cleanView: 'ig-insights-clean-view',
  dimNotBackFeed: 'ig-insights-dim-notback',
  hideSponsored: 'ig-insights-hide-sponsored',
  autoBlurPr: 'ig-insights-auto-blur',
  hidePrFeed: 'ig-insights-hide-pr-feed',
  calmExplore: 'ig-insights-calm-explore',
};

let currentPrefs = {
  focusMode: false,
  hideReels: false,
  hideExplore: false,
  hideSuggested: false,
  oledDark: false,
  wideDMs: false,
  wideFeed: false,
  cinemaMode: false,
  storyHoverPause: true,
  mobileFrame: false,
  dmPrivacyBlur: false,
  zenMode: false,
  cleanView: false,
  dimNotBackFeed: false,
  hideSponsored: true,
  saveMedia: true,
  videoPlayer: true,
  photoViewer: true,
  creatorDrawer: true,
  gridBadges: true,
  autoScanGrid: true,
  offHoursGuard: true,
  ignorePinned: false,
  customFiltersText: '',
  zappedSelectors: [],
  calmExplore: false,
  uiMode: 'studio',
  currency: 'USD',
  nichePreset: 'creator',
};

let sessionShieldCount = 0;

let autoScannedUser = '';

let lastHoveredVideo = null;
let lastHoveredMediaBar = null;
let lastHoveredGridImg = null;
let drawerOpen = false;
let cachedState = null;
let openIntelForUser = null;
let activeProfileStats = null;
let activeProfileIsPrRisk = false;
let sessionCleanedCount = 0;
let activeIntelTab = 'overview';
let scanRafId = null;
const profileTileCache = new Map();
const profileAltCache = new Map();
const profileCommentQuality = new Map();
const profileCaptionCraft = new Map();
const profileFollowerCountCache = new Map();
const profileLastPostCache = new Map();
const knownGridRiskCache = new Map();
let knownPrRiskUsers = new Set();
let knownPrReviewUsers = new Set();
const FOLLOW_BTN_RE = /^(Follow|Follow Back|Seguir|Seguindo|S'abonner|Suivre|Folgen|Segui)$/i;
const LIKE_SVG_SEL = 'svg[aria-label="Like"], svg[aria-label="Me gusta"], svg[aria-label="J\'aime"], svg[aria-label="Gefällt mir"], svg[aria-label="Curtir"]';
const visitedProfileSession = {};
let activeProfileRefreshFn = null;

function syncPrRiskCaches(acc) {
  const nextSet = new Set();
  const nextRev = new Set();
  if (acc) {
    const wl = new Set(Array.isArray(acc.whitelist) ? acc.whitelist : []);
    for (const u of Object.keys(acc.prFlags || {})) if (!wl.has(u)) nextSet.add(u);
    for (const u of Object.keys(acc.prAutoFlags || {})) if (!wl.has(u)) nextSet.add(u);
    for (const [u, t] of Object.entries(acc.tags || {})) {
      if (t === 'PR Risk' && !wl.has(u)) nextSet.add(u);
      else if (t === 'PR Review' && !wl.has(u)) nextRev.add(u);
    }
    for (const u of Object.keys(acc.prReviewFlags || {})) if (!wl.has(u)) nextRev.add(u);
    for (const [u, info] of Object.entries(acc.gridRiskCache || {})) {
      knownGridRiskCache.set(u, info);
      if (info?.isPrRisk && !wl.has(u)) nextSet.add(u);
      else if (info?.isPrReview && !wl.has(u)) nextRev.add(u);
    }
  }
  knownPrRiskUsers = nextSet;
  knownPrReviewUsers = nextRev;
}

function getProfileUsernameFromPath() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  const candidate = (parts[0] || '').toLowerCase();
  if (!candidate || reserved.has(candidate)) return '';
  if (parts.length === 1) return candidate;
  if (parts.length === 2 && ['reels', 'tagged', 'reposts', 'channel'].includes(parts[1].toLowerCase())) return candidate;
  return '';
}

function parseCompactCount(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/,/g, '').trim().toLowerCase();
  const m = cleaned.match(/^([\d.]+)\s*([kmb])?$/);
  if (!m) return null;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  const mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'b' ? 1e9 : 1;
  return Math.round(num * mult);
}

function formatCompactCount(num) {
  if (num === null || num === undefined || !Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return `${sign}${Math.round(abs)}`;
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return String(h);
}

function extractProfileHeaderStats(header) {
  const text = (header.innerText || '').replace(/\s+/g, ' ');
  const postsMatch = text.match(/([\d.,]+\s*[kmb]?)\s+posts?/i);
  const followersMatch = text.match(/([\d.,]+\s*[kmb]?)\s+followers?/i);
  const followingMatch = text.match(/([\d.,]+\s*[kmb]?)\s+following/i);

  let posts = postsMatch ? parseCompactCount(postsMatch[1]) : null;
  let followers = followersMatch ? parseCompactCount(followersMatch[1]) : null;
  let following = followingMatch ? parseCompactCount(followingMatch[1]) : null;

  // Multi-language DOM fallback when UI is not in English
  if (followers === null) {
    const fLink = header.querySelector('a[href*="/followers"]');
    const numMatch = (fLink?.innerText || '').match(/([\d.,]+\s*[kmb]?)/i);
    if (numMatch) followers = parseCompactCount(numMatch[1]);
  }
  if (following === null) {
    const fgLink = header.querySelector('a[href*="/following"]');
    const numMatch = (fgLink?.innerText || '').match(/([\d.,]+\s*[kmb]?)/i);
    if (numMatch) following = parseCompactCount(numMatch[1]);
  }
  if (posts === null) {
    const firstStat = header.querySelector('ul li');
    const numMatch = (firstStat?.innerText || '').match(/([\d.,]+\s*[kmb]?)/i);
    if (numMatch) posts = parseCompactCount(numMatch[1]);
  }
  const ratio = followers !== null && following !== null ? followers / Math.max(1, following) : null;
  const mutualLink = header.querySelector('a[href*="mutual"]');
  const hasMutuals = Boolean(mutualLink);
  const mutualText = (mutualLink?.innerText || '').trim();
  const andMoreMatch = mutualText.match(/\band\s+(\d+)\s+more\b/i);
  const mutualCount = !hasMutuals
    ? 0
    : andMoreMatch
      ? (mutualText.includes(',') ? 2 : 1) + parseInt(andMoreMatch[1], 10)
      : mutualText.includes(',')
        ? 2
        : 1;
  const hasMultipleMutuals = mutualCount >= 2;
  const isVerified = Boolean(header.querySelector('svg[aria-label*="Verified" i]'));
  const curHandle = getProfileUsernameFromPath();
  const nameSpan = Array.from(header.querySelectorAll('span')).find((sp) => {
    if (sp.children.length > 0 || sp.closest('h1, h2')) return false;
    const t = (sp.textContent || '').trim();
    return t.length >= 3 && t.length <= 48 && t.toLowerCase() !== curHandle && !/^\d/.test(t) && !/posts?|followers?|following|note\.\.\./i.test(t);
  });
  const displayName = (nameSpan?.textContent || '').trim();

  const bioSection = Array.from(header.querySelectorAll('section, div')).filter((el) => {
    const t = (el.innerText || '').trim();
    return t.length > 0 && t.length < 600 && !el.querySelector('header');
  });
  const bioText = bioSection.map((el) => el.innerText || '').join('\n').trim();
  const emailMatch = bioText.match(/(?:^|[\s:;,(\[])([a-zA-Z0-9][a-zA-Z0-9._%+-]*@[a-zA-Z0-9.-]+\.(?:com|in|co\.in|co|org|net|io|me|info|biz|agency|mgmt|studio|uk|us|ca|au))\b/i);
  const email = emailMatch ? emailMatch[1] : null;
  const collabSignals = /\b(dm|collab|collaboration|pr|inquiries|inquiry|booking|business|contact|sponsor)\b/i.test(bioText);
  const bioMentions = [];
  const seenMentions = new Set();
  for (const m of bioText.matchAll(/(?:^|[\s(\[/,])@([a-zA-Z0-9._]{1,30})/g)) {
    const handle = m[1].replace(/\.+$/, '').toLowerCase();
    if (handle && !/\.(com|in|co|org|net|io|me|info|biz|uk|us|ca|au)$/i.test(handle) && !seenMentions.has(handle)) {
      seenMentions.add(handle);
      bioMentions.push(handle);
    }
  }
  const mainText = (document.querySelector('main')?.innerText || '').slice(0, 1500);
  const isPrivate = /\bthis (account|profile) is private\b/i.test(mainText);
  const hasActiveStory = Boolean(header.querySelector('canvas, [aria-label*="story" i]'));

  const externalLinks = [];
  const seenDomains = new Set();
  header.querySelectorAll('a[href]').forEach((a) => {
    const rawHref = a.getAttribute('href') || '';
    if (!rawHref.startsWith('http')) return;
    try {
      let targetUrl = new URL(rawHref);
      if (targetUrl.hostname.endsWith('instagram.com') && targetUrl.pathname.startsWith('/l.php') || targetUrl.hostname === 'l.instagram.com') {
        const uParam = targetUrl.searchParams.get('u');
        if (uParam) targetUrl = new URL(uParam);
      }
      if (!targetUrl.hostname.endsWith('instagram.com')) {
        const domain = targetUrl.hostname.replace(/^www\./, '');
        if (!seenDomains.has(domain)) {
          seenDomains.add(domain);
          externalLinks.push({ domain, href: targetUrl.href });
        }
      }
    } catch {
      // ignore malformed URL
    }
  });

  const highlightTitles = [];
  const seenHl = new Set();
  document.querySelectorAll('main ul li').forEach((li) => {
    if (li.closest('article, nav, .ig-insights-profile-bar, .ig-insights-intel-card') || li.querySelector('a[href*="/p/"], a[href*="/reel/"]')) return;
    if (!li.querySelector('img')) return;
    const txt = (li.innerText || '').trim().split('\n')[0]?.trim() || '';
    if (txt && txt.length <= 32 && !seenHl.has(txt.toLowerCase())) {
      seenHl.add(txt.toLowerCase());
      if (highlightTitles.length < 12) highlightTitles.push(txt);
    }
  });

  const bioHandleTags = bioMentions
    .filter((h) => h !== curHandle)
    .map((handle) => {
      const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const line = bioText.split('\n').find((l) => new RegExp(`@${escaped}\\b`, 'i').test(l)) || '';
      const isBackup = /^(?:with\.|priv|pvt|spam|alt\.|backup|diary|finsta|dump|only\.|life\.|more\.|notes\.|by\.)|_(?:pvt|priv|spam|alt|backup|dump|2|ii)$/i.test(handle)
        || /\b(2nd|second|backup|spam|priv|pvt|personal|alt|unfiltered|bts|raw|real\s*me|close\s*friends)\b/i.test(line);
      const isBrand = !isBackup && /\b(owner|founder|co-founder|creator|brand|studio|shop|store|agency|page|podcast|label|business|work)\b|\bat\s+@/i.test(line);
      return {
        handle,
        kind: isBackup ? 'backup' : isBrand ? 'brand' : 'mention',
        label: isBackup ? '2nd Handle' : isBrand ? 'Brand / Side' : 'Mention',
      };
    });

  return {
    posts,
    followers,
    following,
    ratio,
    hasMutuals,
    mutualCount,
    hasMultipleMutuals,
    isVerified,
    displayName,
    bioText,
    bioHash: simpleHash(bioText.slice(0, 400)),
    email,
    collabSignals,
    bioMentions,
    bioHandleTags,
    isPrivate,
    hasActiveStory,
    externalLinks,
    highlightTitles,
  };
}

function parseTileStats(tile) {
  const href = tile.getAttribute('href') || '';
  const scope = (tile.parentElement && tile.parentElement.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]').length === 1)
    ? tile.parentElement
    : tile;
  const isReel = href.includes('/reel/') || Boolean(scope.querySelector('svg[aria-label*="Reel" i], svg[aria-label*="Clip" i], svg[aria-label*="Video" i]'));
  const isCarousel = Boolean(scope.querySelector('svg[aria-label*="Carousel" i], svg[aria-label*="Multiple" i]'));
  const isPinned = Boolean(scope.querySelector('svg[aria-label*="Pinned" i], svg[aria-label*="Pin" i]'));

  const combinedText = [
    scope.innerText || '',
    tile.getAttribute('aria-label') || '',
    ...Array.from(scope.querySelectorAll('[aria-label]')).map((el) => el.getAttribute('aria-label') || ''),
  ].join(' ').replace(/\s+/g, ' ');

  let likes = null;
  let comments = null;
  let hiddenLikes = /and others|hidden/i.test(combinedText);
  const isAd = /paid partnership|#ad\b|#sponsored\b|#collab\b/i.test(combinedText);

  const likesExplicit = combinedText.match(/([\d.,]+\s*[kmb]?)\s+likes?/i);
  const commentsExplicit = combinedText.match(/([\d.,]+\s*[kmb]?)\s+comments?/i);
  if (likesExplicit) likes = parseCompactCount(likesExplicit[1]);
  if (commentsExplicit) comments = parseCompactCount(commentsExplicit[1]);

  if (likes === null && comments === null) {
    const nums = [];
    scope.querySelectorAll('ul li, span').forEach((el) => {
      if (el.children.length > 0) return;
      const t = (el.textContent || '').trim();
      if (/^[\d.,]+\s*[kmb]?$/i.test(t)) {
        const val = parseCompactCount(t);
        if (val !== null) nums.push(val);
      }
    });
    const onReelsTab = window.location.pathname.includes('/reels');
    if (nums.length >= 2 && !(onReelsTab && !likesExplicit)) {
      likes = nums[0];
      comments = nums[1];
    } else if (nums.length === 1 && !isReel && !onReelsTab) {
      comments = nums[0];
    }
  }

  return { href, isReel, isCarousel, isPinned, isAd, likes, comments, hiddenLikes };
}

function scanVisibleProfileGrid(username, followersCount) {
  const tiles = Array.from(document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]'));
  let reels = 0;
  let carousels = 0;
  let photos = 0;
  let hiddenLikesCount = 0;
  const likeValues = [];
  const commentValues = [];
  const formatBuckets = { reels: [], carousels: [], photos: [] };
  let topPostHref = null;
  let topPostScore = -1;
  let topDiscussHref = null;
  let topDiscussRatio = 0;
  let adPostCount = 0;

  const tileEntries = tiles.map((tile) => {
    const href = tile.getAttribute('href') || '';
    const cacheKey = `${username}:${href}`;
    const parsed = parseTileStats(tile);
    const prev = profileTileCache.get(cacheKey);
    const altText = (tile.querySelector('img')?.alt || '').trim();
    const merged = {
      href,
      isReel: parsed.isReel,
      isCarousel: parsed.isCarousel,
      isPinned: parsed.isPinned,
      isAd: parsed.isAd || Boolean(prev?.isAd),
      likes: parsed.likes !== null ? parsed.likes : (prev?.likes ?? null),
      comments: parsed.comments !== null ? parsed.comments : (prev?.comments ?? null),
      hiddenLikes: parsed.hiddenLikes || Boolean(prev?.hiddenLikes),
    };
    profileTileCache.set(cacheKey, merged);
    if (username && href) {
      let userAltMap = profileAltCache.get(username);
      if (!userAltMap) {
        userAltMap = new Map();
        profileAltCache.set(username, userAltMap);
      }
      const prevAlt = userAltMap.get(href);
      userAltMap.set(href, {
        alt: altText || prevAlt?.alt || '',
        isPinned: merged.isPinned || Boolean(prevAlt?.isPinned),
      });
    }
    if (merged.isAd) adPostCount += 1;

    if (merged.isReel) reels += 1;
    else if (merged.isCarousel) carousels += 1;
    else photos += 1;

    const excludePinned = Boolean(currentPrefs.ignorePinned && merged.isPinned);
    if (merged.hiddenLikes && merged.likes === null) hiddenLikesCount += 1;
    if (!excludePinned && merged.likes !== null) {
      likeValues.push(merged.likes);
      const eng = merged.likes + (merged.comments || 0);
      if (merged.isReel) formatBuckets.reels.push(eng);
      else if (merged.isCarousel) formatBuckets.carousels.push(eng);
      else formatBuckets.photos.push(eng);
    }
    if (!excludePinned && merged.comments !== null) commentValues.push(merged.comments);

    const score = (merged.likes || 0) + (merged.comments || 0) * 3;
    if (score > 0 && score > topPostScore) {
      topPostScore = score;
      topPostHref = href;
    }
    if (merged.comments !== null && merged.comments >= 5 && merged.likes && merged.likes >= 20) {
      const discussRatio = merged.comments / merged.likes;
      if (discussRatio > topDiscussRatio) {
        topDiscussRatio = discussRatio;
        topDiscussHref = href;
      }
    }

    return { tile, ...merged };
  });

  const avgOf = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const toEr = (arr) => (followersCount && followersCount > 0 && arr.length ? (avgOf(arr) / followersCount) * 100 : null);
  const formatRoi = {
    reelsER: toEr(formatBuckets.reels),
    carouselsER: toEr(formatBuckets.carousels),
    photosER: toEr(formatBuckets.photos),
  };

  const totalTiles = tiles.length;
  const avgLikes = avgOf(likeValues);
  const avgComments = avgOf(commentValues);
  const sortedLikes = [...likeValues].sort((a, b) => a - b);
  const medianLikes = sortedLikes.length ? sortedLikes[Math.floor(sortedLikes.length / 2)] : null;
  const maxLikes = sortedLikes.length ? sortedLikes[sortedLikes.length - 1] : null;
  const spikeDriven = Boolean(medianLikes && medianLikes > 0 && maxLikes / medianLikes >= 6);

  let engagementRate = null;
  let engagementTier = null;
  if (followersCount && followersCount > 0 && avgLikes !== null) {
    engagementRate = ((avgLikes + (avgComments || 0)) / followersCount) * 100;
    if (engagementRate >= 4) {
      engagementTier = { label: `🔥 ${engagementRate.toFixed(1)}% ER`, tone: 'good', desc: 'High active engagement (>4%)' };
    } else if (engagementRate >= 1) {
      engagementTier = { label: `✓ ${engagementRate.toFixed(1)}% ER`, tone: 'good', desc: 'Healthy organic engagement (1%–4%)' };
    } else if (engagementRate >= 0.5) {
      engagementTier = { label: `• ${engagementRate.toFixed(2)}% ER`, tone: 'neutral', desc: 'Moderate engagement (0.5%–1%)' };
    } else {
      engagementTier = { label: `⚠ ${engagementRate.toFixed(2)}% Low ER`, tone: 'warn', desc: 'Too many followers vs low likes (<0.5%)' };
    }
  }

  // Momentum (Rising vs Fading / Past Peak) & Comeback Diagnosis
  const pinnedLikes = tileEntries.filter((e) => e.isPinned && e.likes !== null).map((e) => e.likes);
  const unpinnedLikes = tileEntries.filter((e) => !e.isPinned && e.likes !== null).map((e) => e.likes);
  const pinnedER = (followersCount && followersCount > 0 && pinnedLikes.length > 0)
    ? (avgOf(pinnedLikes) / followersCount) * 100
    : null;
  const recentER = (followersCount && followersCount > 0 && unpinnedLikes.length > 0)
    ? (avgOf(unpinnedLikes) / followersCount) * 100
    : null;
  const newestLikes = unpinnedLikes.slice(0, 5);
  const olderLikes = unpinnedLikes.slice(5);
  let momentum = null;
  if (pinnedLikes.length > 0 && unpinnedLikes.length >= 2) {
    const pAvg = avgOf(pinnedLikes);
    const uAvg = avgOf(unpinnedLikes);
    if (pAvg > 0 && uAvg / pAvg < 0.25) {
      momentum = { label: '📉 Fading (Past Peak)', tone: 'warn', code: 'fading' };
    }
  }
  if (!momentum && newestLikes.length >= 2 && olderLikes.length >= 2) {
    const nAvg = avgOf(newestLikes);
    const oAvg = avgOf(olderLikes);
    if (oAvg > 0 && nAvg / oAvg >= 1.5) {
      momentum = { label: '📈 Rising', tone: 'good', code: 'rising' };
    } else if (oAvg > 0 && nAvg / oAvg <= 0.55) {
      momentum = { label: '📉 Fading', tone: 'warn', code: 'fading' };
    }
  }
  if (!momentum && unpinnedLikes.length >= 2 && followersCount >= 25000 && ((avgOf(unpinnedLikes) / followersCount) * 100) < 0.4) {
    momentum = { label: '📉 Fading (Low Recent)', tone: 'warn', code: 'fading' };
  }
  if (!momentum && unpinnedLikes.length >= 3) {
    momentum = { label: '• Steady', tone: 'neutral', code: 'steady' };
  }

  let comebackTip = null;
  if (momentum?.code === 'fading' || engagementTier?.tone === 'warn') {
    const reelsPct = totalTiles > 0 ? (reels / totalTiles) * 100 : 0;
    if (reelsPct < 20) {
      comebackTip = 'Low Reels mix — test short Reels/Carousels';
    } else if (avgLikes && avgLikes > 0 && (avgComments || 0) / avgLikes < 0.01) {
      comebackTip = 'Low comment depth (<1%) — add question CTAs';
    } else if (spikeDriven) {
      comebackTip = 'Spike-reliant — build repeatable series';
    } else {
      comebackTip = 'Refresh 125-char hooks & reply to early comments';
    }
  }

  const userAltEntries = Array.from((profileAltCache.get(username) || new Map()).values());
  const accumulatedAlts = userAltEntries.map((v) => v.alt).filter(Boolean).join(' ');
  const pinnedAlts = userAltEntries.filter((v) => v.isPinned && v.alt).map((v) => v.alt).join(' ');
  const unpinnedAltEntries = userAltEntries.filter((v) => !v.isPinned && v.alt);
  const recentAlts = unpinnedAltEntries.slice(0, 9).map((v) => v.alt).join(' ');
  const legacyAlts = unpinnedAltEntries.slice(9).map((v) => v.alt).join(' ');

  return {
    totalTiles,
    reels,
    carousels,
    photos,
    sampledLikesCount: likeValues.length,
    hiddenLikes: hiddenLikesCount > 0 && likeValues.length === 0,
    avgLikes,
    avgComments,
    medianLikes,
    medianER: (followersCount && followersCount > 0 && medianLikes !== null) ? ((medianLikes + (avgComments || 0)) / followersCount) * 100 : null,
    maxLikes,
    spikeDriven,
    engagementRate,
    engagementTier,
    pinnedER,
    recentER,
    formatRoi,
    momentum,
    comebackTip,
    adPostCount,
    topPostHref,
    topDiscussHref,
    tileEntries,
    accumulatedAlts,
    pinnedAlts,
    recentAlts,
    legacyAlts,
    seenAltCount: userAltEntries.length,
  };
}

function computeSnapshotRetention(username, snapshots = []) {
  if (!username || !Array.isArray(snapshots) || snapshots.length === 0) return null;
  const sorted = [...snapshots].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const fmtMonth = (ts) => {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  };
  let firstFollowedAt = null;
  let lastFollowedAt = null;
  let unfollowedAt = null;
  for (const snap of sorted) {
    const isF = (snap.followers || []).some((u) => u.username === username);
    if (isF) {
      if (!firstFollowedAt) firstFollowedAt = snap.createdAt;
      lastFollowedAt = snap.createdAt;
      unfollowedAt = null;
    } else if (lastFollowedAt && !unfollowedAt) {
      unfollowedAt = snap.createdAt;
    }
  }
  if (unfollowedAt) return { label: `Unfollowed ~${fmtMonth(unfollowedAt)}`, tone: 'warn' };
  if (firstFollowedAt) return { label: `Since ${fmtMonth(firstFollowedAt)}`, tone: 'good' };
  return null;
}

function computeFollowingSince(username, snapshots = []) {
  if (!username || !Array.isArray(snapshots) || snapshots.length === 0) return null;
  const sorted = [...snapshots].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  let streakStart = null;
  for (const snap of sorted) {
    const isFg = (snap.following || []).some((u) => u.username === username);
    if (isFg) {
      if (!streakStart) streakStart = snap.createdAt;
    } else {
      streakStart = null;
    }
  }
  if (!streakStart) return null;
  const d = new Date(streakStart);
  const label = d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const days = Math.max(0, Math.floor((Date.now() - streakStart) / 86400000));
  return { label: `Since ${label}`, days };
}

function computeFollowerCohortInsights(activeAcc) {
  const snaps = Array.isArray(activeAcc?.snapshots) ? activeAcc.snapshots : [];
  const hist = activeAcc?.profileHistory || {};
  if (!snaps.length || !Object.keys(hist).length) return null;
  const latest = [...snaps].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[snaps.length - 1];
  const followerSet = new Set((latest?.followers || []).map((u) => u.username));
  const followingSet = new Set((latest?.following || []).map((u) => u.username));

  let backCount = 0;
  let notBackCount = 0;
  let sumRatioBack = 0;
  let sumRatioNotBack = 0;
  let lowRatioBack = 0;
  let lowRatioTotal = 0;
  let highRatioBack = 0;
  let highRatioTotal = 0;

  for (const [uname, entry] of Object.entries(hist)) {
    if (!followingSet.has(uname) && !followerSet.has(uname)) continue;
    if (entry?.followers === null || entry?.followers === undefined || !entry?.following) continue;
    const ratio = entry.followers / Math.max(1, entry.following);
    const isBack = followerSet.has(uname);
    if (isBack) {
      backCount += 1;
      sumRatioBack += ratio;
    } else if (followingSet.has(uname)) {
      notBackCount += 1;
      sumRatioNotBack += ratio;
    }
    if (ratio <= 1.5) {
      lowRatioTotal += 1;
      if (isBack) lowRatioBack += 1;
    } else if (ratio >= 2.5) {
      highRatioTotal += 1;
      if (isBack) highRatioBack += 1;
    }
  }

  const totalSampled = backCount + notBackCount;
  if (totalSampled === 0) return null;
  return {
    totalSampled,
    backCount,
    notBackCount,
    followBackRate: Math.round((backCount / totalSampled) * 100),
    avgRatioBack: backCount > 0 ? (sumRatioBack / backCount).toFixed(1) : '—',
    avgRatioNotBack: notBackCount > 0 ? (sumRatioNotBack / notBackCount).toFixed(1) : '—',
    lowRatioRate: lowRatioTotal >= 3 ? Math.round((lowRatioBack / lowRatioTotal) * 100) : null,
    highRatioRate: highRatioTotal >= 3 ? Math.round((highRatioBack / highRatioTotal) * 100) : null,
  };
}

async function purgeProfileFromFeed(username) {
  try {
    const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
      op: 'togglePurgeProfile',
      username,
    });
    if (!res?.ok) return;
    if (res.result?.purged) {
      highlightNativeFollowingButton();
      sessionCleanedCount += 1;
      showInsightsToast(`👎 Purged & Muted · 🧹 ${sessionCleanedCount} queued`);
    } else {
      showInsightsToast(`↩ Cleared Purge on @${username}`);
    }
  } catch {}
}

const pendingAvatarCache = new Map();
let avatarFlushTimer = null;

function cacheAvatarBatch(entries) {
  let added = false;
  for (const [rawUser, rawUrl] of entries || []) {
    const u = String(rawUser || '').trim().toLowerCase();
    const url = String(rawUrl || '').trim();
    if (!u || !url || !/^https?:\/\//i.test(url)) continue;
    const prev = pendingAvatarCache.get(u);
    if (prev !== url) {
      pendingAvatarCache.set(u, url);
      added = true;
    }
  }
  if (!added || avatarFlushTimer) return;
  avatarFlushTimer = setTimeout(async () => {
    avatarFlushTimer = null;
    if (pendingAvatarCache.size === 0) return;
    const batch = Array.from(pendingAvatarCache.entries());
    pendingAvatarCache.clear();
    try {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'cacheAvatars',
        entries: batch,
      });
    } catch {}
  }, 1500);
}

function highlightNativeFollowingButton() {
  const header = document.querySelector('main header');
  if (!header) return;
  const btn = Array.from(header.querySelectorAll('button')).find(
    (b) => !b.closest('.ig-insights-profile-bar') && /^(Following|Requested)$/i.test((b.textContent || '').trim())
  );
  if (!btn) return;
  btn.style.outline = '2px solid #ef4444';
  btn.style.outlineOffset = '2px';
  btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => {
    btn.style.outline = '';
    btn.style.outlineOffset = '';
  }, 3500);
}

function computeFollowBackOdds(stats, grid, lastPost, isFollower, isFollowing, docCheck, hasDmHistory = false, activeAcc = null) {
  if (isFollower) {
    return { pct: 100, label: '✓ Follows You', tone: 'good', warmUpTip: null };
  }
  if (isFollowing && !isFollower) {
    return {
      pct: 0,
      label: hasDmHistory ? '⚠ Not Back (Has DM)' : '⚠ 0 Return (Not Back · 0 DMs)',
      tone: 'warn',
      warmUpTip: hasDmHistory
        ? 'Already following with DM history — decide Keep or Unfollow'
        : 'Already following, not following back & 0 DMs — cleanup candidate',
    };
  }
  let score = 48;
  if (stats.ratio !== null) {
    if (stats.ratio < 0.7) score += 22;
    else if (stats.ratio <= 1.3) score += 16;
    else if (stats.ratio <= 2.2) score += 4;
    else if (stats.ratio <= 4.0) score -= 12;
    else score -= 28;
  }
  if (stats.following !== null) {
    if (stats.following <= 800) score += 8;
    else if (stats.following <= 1500) score += 3;
    else if (stats.following > 2500) score -= 18;
  }
  if (stats.followers !== null) {
    if (stats.followers >= 10000) score -= 20;
    else if (stats.followers >= 3000) score -= 10;
    else if (stats.followers < 1500) score += 6;
  }
  if (lastPost && Number.isFinite(lastPost.daysSincePost)) {
    if (lastPost.daysSincePost <= 14) score += 10;
    else if (lastPost.daysSincePost >= 365) score -= 35;
    else if (lastPost.daysSincePost >= 90) score -= 20;
  }
  if (stats.hasActiveStory) score += 7;
  if (grid?.avgLikes !== null && grid?.avgLikes !== undefined) {
    if (grid.avgLikes <= 120 && (stats.following || 0) <= 800) score += 10;
    else if (grid.avgLikes >= 400) score -= 10;
  }
  if (stats.hasMutuals) score += 16;
  const bio = `${stats.displayName || ''}\n${stats.bioText || ''}`;
  if (docCheck || /🩺|🦷/.test(bio)) score += 6;
  if (stats.hasMutuals && (docCheck || /🩺|🦷|kolkata|calcutta|mumbai|delhi|bengaluru|bangalore|guwahati|tripura/i.test(bio))) {
    score += 6;
  }
  if (stats.isPrivate && !stats.hasMutuals && (stats.ratio || 0) > 2.5) score -= 10;

  const cohort = computeFollowerCohortInsights(activeAcc);
  if (cohort && cohort.totalSampled >= 5 && stats.ratio !== null) {
    if (stats.ratio <= 1.5 && cohort.lowRatioRate !== null) {
      score += Math.max(-12, Math.min(12, Math.round((cohort.lowRatioRate - 50) * 0.25)));
    } else if (stats.ratio >= 2.5 && cohort.highRatioRate !== null) {
      score += Math.max(-15, Math.min(8, Math.round((cohort.highRatioRate - 30) * 0.25)));
    }
  }

  const pct = Math.max(5, Math.min(95, Math.round(score)));
  let label = `• Moderate (~${pct}%)`;
  let tone = '';
  if (pct >= 72) {
    label = `🔥 High (~${pct}%)`;
    tone = 'good';
  } else if (pct >= 52) {
    label = `✓ Good (~${pct}%)`;
    tone = 'good';
  } else if (pct < 32) {
    label = `⚠ Low (~${pct}%)`;
    tone = 'warn';
  }

  let warmUpTip = null;
  if (!isFollowing) {
    if (pct >= 72) warmUpTip = 'Low-noise peer — high reciprocity likelihood';
    else if (pct >= 52 && !stats.hasMutuals) {
      warmUpTip = stats.hasActiveStory
        ? 'Reply to their active Story first, then follow'
        : 'Like 1–2 recent posts, wait 15m, then follow';
    } else if (pct >= 32 && !stats.hasMutuals) {
      warmUpTip = 'Engage on a post or Story first — cold follow is low-odds';
    } else if (pct < 32) {
      warmUpTip = 'High ratio / notification noise — cold follow unlikely to return';
    } else {
      warmUpTip = 'Shared mutuals boost familiarity — clean follow';
    }
  } else if (pct >= 52) {
    warmUpTip = 'Likely to follow back within 7 days';
  }

  return { pct, label, tone, warmUpTip };
}

function computeProfileIntel(stats, grid, isFollower, isFollowing) {
  const nicheSignalText = `${stats.bioText || ''}\n${(stats.highlightTitles || []).join(' ')}\n${grid?.accumulatedAlts || ''}`;
  const isCosplayFashion = /\b(cosplay|comiccon|comic\s*con|fitcheck|fit\s*check|ootd|lookbook|streetwear|styling)\b/i.test(nicheSignalText);
  const isEditorialModel = /\b(polaroids?|editorial|femina|brand\s*shoot|campaign|commercial\s*model)\b/i.test(nicheSignalText);

  let archetype = 'Peer / Personal';
  if (stats.following !== null && stats.followers !== null && stats.following > 2000 && (stats.ratio || 0) < 0.35) {
    archetype = stats.isPrivate ? 'Lurker / Burner Risk' : 'Mass-Follower Risk';
  } else if (stats.isPrivate && (stats.posts || 0) <= 2 && (stats.following || 0) > 800) {
    archetype = 'Lurker / Burner Risk';
  } else if (grid.engagementTier?.tone === 'warn' && stats.followers >= 10000) {
    archetype = 'Low-Engagement / Inflated';
  } else if (isEditorialModel && (stats.followers || 0) >= 2000) {
    archetype = 'Editorial / Brand Model';
  } else if (isCosplayFashion && (stats.followers || 0) >= 1500) {
    archetype = 'Cosplay / Fashion Creator';
  } else if (stats.email || stats.collabSignals || (stats.externalLinks.length > 0 && stats.isVerified)) {
    archetype = stats.followers >= 25000 ? 'Creator / Business' : 'Brand / Business';
  } else if (stats.followers !== null && stats.followers >= 10000 && (stats.ratio || 0) >= 3) {
    archetype = stats.isPrivate ? 'Selective Private' : 'Creator / Influencer';
  } else if (stats.isPrivate && grid.totalTiles === 0) {
    archetype = (stats.ratio || 0) > 5 ? 'Selective Private' : 'Private Personal';
  }

  let rec = null;
  if (isFollower && isFollowing) {
    rec = { label: 'Mutual', tone: 'good', reason: 'You already follow each other.' };
  } else if (isFollower && !isFollowing) {
    rec = { label: 'Follow Back', tone: 'good', reason: 'They already follow you in your snapshot.' };
  } else if (stats.isPrivate && grid.totalTiles === 0) {
    if ((stats.posts !== null && stats.posts <= 2 && (stats.following || 0) > 500) || ((stats.following || 0) > 2000 && (stats.ratio || 0) < 0.35)) {
      rec = { label: '👻 Burner Risk', tone: 'warn', reason: `Private with ${stats.posts ?? '?'} posts & ${stats.following ?? '?'} following — likely lurker/bot.` };
    } else if (stats.posts !== null && stats.posts <= 2 && (stats.followers || 0) >= 50 && (stats.ratio || 0) >= 0.45 && (stats.ratio || 0) <= 2.5 && (stats.following || 0) <= 500) {
      rec = { label: '🔒 Story-Only Private', tone: 'good', reason: `Balanced private peer (${stats.followers} followers / ${stats.following} following, 0 grid posts — likely Stories-only).` };
    } else if (stats.followers !== null && stats.ratio !== null && stats.ratio > 5 && stats.followers >= 1000) {
      rec = { label: '🔒 Selective', tone: 'neutral', reason: `Private with ${stats.ratio.toFixed(1)}x ratio — low chance of accepting strangers.` };
    } else {
      rec = { label: '🔒 Real Person', tone: 'good', reason: `Active private profile (${stats.posts ?? '?'} posts${stats.hasMutuals ? ', mutuals' : ''}) — likely real person.` };
    }
  } else if (stats.posts !== null && stats.posts <= 2) {
    rec = { label: 'Skip', tone: 'warn', reason: `Low activity (${stats.posts} posts).` };
  } else if (stats.following !== null && stats.followers !== null && stats.following > 2500 && stats.followers < 300) {
    rec = { label: 'Skip', tone: 'warn', reason: `Spam-like ratio (${stats.followers} followers / ${stats.following} following).` };
  } else if (grid.engagementTier?.tone === 'warn' && stats.followers >= 5000) {
    rec = {
      label: '⚠ Low Likes',
      tone: 'warn',
      reason: `${formatCompactCount(stats.followers)} followers but avg ${formatCompactCount(grid.avgLikes)} likes (${grid.engagementRate.toFixed(2)}% ER).`,
    };
  } else if (stats.followers !== null && stats.following !== null && stats.followers >= 3000 && stats.ratio > 5) {
    rec = {
      label: 'Content Only',
      tone: stats.ratio >= 8 ? 'warn' : 'neutral',
      reason: `High ratio (${stats.ratio.toFixed(1)}x) — unlikely to follow back.${grid.engagementTier ? ` ${grid.engagementTier.desc}.` : ''}`,
    };
  } else if (stats.followers !== null && stats.following !== null) {
    rec = {
      label: '✓ Follow',
      tone: 'good',
      reason: `Active peer (${stats.posts ?? '?'} posts, ${stats.ratio.toFixed(1)}x ratio${stats.hasMutuals ? ', mutuals' : ''}).`,
    };
  }

  return { archetype, rec };
}

function classifyContentPrRisk(text = '') {
  const s = String(text || '');
  if (!s.trim()) return null;
  if (/\b(drunk|wasted|hangover|blackout\s*drunk|tequila|vodka|whiskey|scotch|bourbon|booze|beer\s*pong|keg\s*stand|chugging|bar\s*crawl|bottle\s*service|get\s*lit|hammered|day\s*drinking|shots\s*on\s*me)\b/i.test(s)
    || (/🍺|🍻|🥃|🍸|🍾/.test(s) && /\b(party|club|night\s*out|drunk|wasted|shots|drinks|hangover)\b/i.test(s))) {
    return { category: 'Alcohol / Drunk Promo', reason: 'Alcohol, binge-drinking, or drunk-promotion signals.' };
  }
  if (/\b(weed|marijuana|cannabis|420\s*friendly|stoner|blunt|bong\s*rip|dab\s*pen|thc|vape\s*nation|vaping|juul|elfbar|shrooms|psilocybin|mdma|ecstasy|molly|cocaine|ketamine|lsd|xanax|codeine|hookah|shisha|smoke\s*sesh|roll\s*up\s*a\s*joint)\b/i.test(s)) {
    return { category: 'Drugs / Vaping Promo', reason: 'Recreational drugs, cannabis, or vaping promotion signals.' };
  }
  if (/\b(they\s*don'?t\s*want\s*you\s*to\s*know|mainstream\s*media\s*won'?t|100%\s*proven\s*cure|miracle\s*cure|doctors\s*hate\s*this|big\s*pharma\s*cover|illuminati|deep\s*state|chemtrails|plandemic|forwarded\s*as\s*received|share\s*before\s*(?:it'?s\s*)?deleted|wake\s*up\s*sheeple|fact\s*check:\s*false)\b/i.test(s)) {
    return { category: 'Fake News / Misinfo', reason: 'Unverified conspiracy, miracle-cure, or fake-news clickbait signals.' };
  }
  return null;
}

function matchesCustomFilter(text = '') {
  const raw = String(currentPrefs.customFiltersText || '');
  if (!raw.trim()) return '';
  const hay = String(text || '').toLowerCase();
  const rules = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  for (const r of rules) {
    const clean = r.replace(/^@/, '').toLowerCase();
    if (clean.length >= 2 && hay.includes(clean)) return r;
  }
  return '';
}

async function autoMarkLifeProgress({ habit = '', mission = null } = {}) {
  try {
    await window.__odysseyCore?.sendStatePatch?.({
      op: 'markLifeProgress',
      habit: habit || null,
      mission: mission !== null && Number.isFinite(Number(mission)) ? Number(mission) : null,
    });
  } catch {}
}

async function generateOnDeviceReplies(contextText, fallbacks = []) {
  try {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (lm && typeof lm.create === 'function') {
      const session = await lm.create();
      const raw = await session.prompt(
        `Write 3 short, friendly, natural Instagram replies (max 10 words each) separated by | for this post context:\n"${String(contextText || '').slice(0, 220)}"`
      );
      const parts = String(raw || '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3);
      if (parts.length > 0) return parts;
    }
  } catch {}
  return fallbacks;
}

function detectPrRiskSignals(stats, altTexts = '', grid = null, isFollower = false) {
  const hasSplitAlts = Boolean(grid && (grid.recentAlts || grid.legacyAlts));
  const activeAlts = hasSplitAlts
    ? [grid?.pinnedAlts || '', grid?.recentAlts || ''].filter(Boolean).join(' ')
    : [altTexts, grid?.accumulatedAlts || ''].filter(Boolean).join(' ');
  const legacyAlts = grid?.legacyAlts || '';
  const mergedAlts = [activeAlts, legacyAlts].filter(Boolean).join(' ');
  const pinnedAlts = grid?.pinnedAlts || '';
  const bio = `${stats.displayName || ''}\n${stats.bioText || ''}`;
  const domains = (stats.externalLinks || []).map((l) => `${l.domain} ${l.href}`).join(' ');
  const combined = `${bio}\n${domains}`;
  const hasXLink = (stats.externalLinks || []).some((l) => /(?:^|\.)(?:x|twitter)\.com$/i.test(l.domain));
  const curHandle = getProfileUsernameFromPath();
  const hasWriterCraft = Boolean(profileCaptionCraft.get(curHandle)?.isWriter);
  if (/\b(onlyfans|onlyfuns|only\s*fans|fansly|fanvue|manyvids|chaturbate|stripchat|myfreecams|mfc\.app|avn\s*awards?|livejasmin|brazzers|brazzersofficial|pornhub|xvideos|xnxx|bangbros|realitykings|naughtyamerica|vixen|blacked|tushy|evilangel|penthouse|hustler|playboy|boudoir|semi.?nude|nude\s*art|art\s*nude|implied\s*nude|nudity|topless|free\s*the\s*(?:nipple|breast)|freethenipple|nipple|braless|no\s*bra|sheer|see\s*through|micro\s*bikini|thong|uncensored|fetish|bdsm|nsfw|18\+|21\+|porn|erotic|escort|call\s*girl|incall|outcall|paid\s*meet|sugar\s*baby|spoil\s*me|naughty|horny|moan(?:ing)?|yoni|tantric|(?:sensual|erotic|boob|pussy)\s*massage|boob(?:s|ies)?|pussy|fingering|asmr\s*moan|rosetoy|important\s*\.coms?|adult\s*(?:star|film|actress|actor|model|content|service)|private\s*show|video\s*call\s*service|glamour\s*model|lingerie\s*model|bikini\s*model|spicy\s*(?:content|page|link)|exclusive\s*(?:content|pics|videos)|backup\s*18)\b|🔞|🌶️/i.test(`${combined}\n${curHandle}`)
    || /[a-z0-9._]xxx\b/i.test(`${combined}\n${curHandle}`)
    || /\brosetoy/i.test(`${combined}\n${curHandle}`)
    || (/\bcome\s+here\s+often\?/i.test(bio) && ((stats.ratio || 0) >= 3 || (stats.posts !== null && stats.posts <= 15)))
    || (/\beverywhere\s+else\b/i.test(bio) && (/😘|💋|💕|🔞/.test(bio) || (stats.ratio || 0) >= 20))) {
    return { isPrRisk: true, reason: 'Adult, nudity-art, boudoir, or coded adult-link signals.' };
  }
  const isPaidShootModel = /\b(freelancemodel|paid\s*shoots?|dm\s*(?:me\s*)?(?:only\s*)?for\s*(?:paid\s*)?shoots?)\b/i.test(combined)
    && ((stats.ratio || 0) >= 10 || (stats.followers || 0) >= 5000);
  if (isPaidShootModel) {
    return { isPrRisk: true, reason: 'High-ratio freelance/paid-shoot model signals.' };
  }
  const bodyShowRe = /\b(bikini|swimwear|lingerie|underwear|bra|braless|cleavage|corset|bodysuit|thong|sheer|topless|nudity|boudoir|nipple)\b/gi;
  const borderlineRe = /\b(fishnet|stockings|lace|strapless|backless|bedroom|bed|couch|sofa|mirror\s*selfie|crop\s*top|tube\s*top|camisole|mesh|transparent|low\s*cut|satin|silk|midriff|thigh|corset|bodysuit|bralette|bikini|lingerie|cleavage|sheer|boudoir|hourglass|bodycon|undress)\b/gi;
  const activeBodyHits = (`${activeAlts}\n${bio}`).match(bodyShowRe)?.length || 0;
  const legacyBodyHits = (legacyAlts.match(bodyShowRe) || []).length;
  const bodyShowHits = activeBodyHits;
  if (activeBodyHits >= 2) {
    return { isPrRisk: true, reason: 'Heavy glamour/body-exposing grid or bio signals.' };
  }
  const pinnedBodyHits = (pinnedAlts.match(borderlineRe) || []).length;
  const activeBorderlineHits = (`${activeAlts}\n${bio}`).match(borderlineRe)?.length || 0;
  const legacyBorderlineHits = (legacyAlts.match(borderlineRe) || []).length;
  const deepBorderlineHits = activeBorderlineHits;
  const hasFlirtEmojiPre = /💋|🍑|🍒|👅|💦/.test(bio);
  const isGymThirst = /\b(gym|fitness|fitgirl|workout|yoga|pilates|stretch(?:ing)?|flexib(?:le|ility)|leggings)\b/i.test(`${bio}\n${curHandle}`)
    && !/\b(coach|trainer|nutrition|diet|powerlift|deadlift|squat|marathon|athlete|physio|ryt\s*\d+|certified\s+instructor)\b/i.test(bio)
    && (bodyShowHits >= 1 || (hasFlirtEmojiPre && !stats.hasMutuals) || (grid && grid.avgLikes >= 5000 && grid.avgComments !== null && (grid.avgComments / Math.max(1, grid.avgLikes)) < 0.008));
  if (isGymThirst) {
    return { isPrRisk: true, reason: 'Fitness/yoga thirst-bait or low-comment-depth signals.' };
  }
  const hasProvocativeCue = /\b(don'?t\s*stop|touch\s*me|bad\s*girl|spoil\s*me|make\s*me|kiss\s*me|finger(?:ing)?)\b/i.test(`${bio}\n${altTexts}`);
  if (hasProvocativeCue && (bodyShowHits >= 1 || hasFlirtEmojiPre || !stats.hasMutuals)) {
    return { isPrRisk: true, reason: 'Suggestive/provocative caption or thirst-bait signals.' };
  }
  const hasFunnelDomain = /(linktr\.ee|beacons\.ai|allmylinks|hoo\.be|link\.me|taplink|solo\.to|bio\.site|direct\.me|fanvue|passes\.com|syke\.club|fanfix|unfiltrd|loyalfans|loyal\.fans|brandarmy|admireme)/i.test(`${domains} ${bio}`);
  const hasBaitCue = /\b(exclusives?|bts|spicy|18\+|backup|dm\s*for\s*(?:promo|collab|paid)|vip(?:\s*club)?|subscribe|private\s*(?:page|club)|uncensored)\b/i.test(bio);
  if (hasFunnelDomain && (hasBaitCue || (bodyShowHits >= 2 && !stats.hasMutuals))) {
    return { isPrRisk: true, reason: 'Link-in-bio funnel paired with thirst-bait/promo cues.' };
  }
  if (/\b(forex|crypto\s*signals?|binary\s*options?|passive\s*income|trading\s*guru|dm\s*for\s*mentorship|10x\s*returns?|signals?\s*group)\b/i.test(combined)) {
    return { isPrRisk: true, reason: 'Crypto/Forex signal or hustle-scam signals.' };
  }
  if (/\b(casino|betting|aviator|1xbet|stake\.com|jackpot|slot\s*games?|gambling|dream11\s*tips)\b/i.test(combined)) {
    return { isPrRisk: true, reason: 'Betting/casino/gambling promo signals.' };
  }
  const contentRisk = classifyContentPrRisk(`${combined}\n${curHandle}\n${activeAlts}`);
  if (contentRisk) {
    return { isPrRisk: true, reason: contentRisk.reason };
  }
  if (!stats.hasMutuals && (/(snapchat\.com\/add|add\s*my\s*snap|dm\s*for\s*(?:rates|meet|meetup)|t\.me\/)/i.test(combined) || /(_backup|_pvt|_priv|_spam|_nsfw|finsta)/i.test(getProfileUsernameFromPath()))) {
    return { isPrRisk: true, reason: 'Anonymous/solicitation link or burner handle with 0 mutuals.' };
  }
  if (!stats.hasMutuals && /\b(gossip|spill\s*the\s*tea|dank|shitpost|troll\s*page|fanpage|fan\s*page|daily\s*dose|viral\s*clips)\b/i.test(combined)) {
    return { isPrRisk: true, reason: 'Anonymous gossip/meme/noise page with 0 mutuals.' };
  }
  const hlText = (stats.highlightTitles || []).join(' ');
  const highlightBait = /\b(onlyfuns|onlyfans|hoe|hoemies|hoe-?mieees|baddie|18\+|nsfw|lingerie|bikini|shots|drunk|modell?ing\w*|ai\s*recreations?|after\s*dark|intimate|boudoir)\b|\${2,}/i.test(hlText);
  const glamourNightHits = ((activeAlts || '').match(/\b(bed|bedroom|lace|smoking|cigarette|cocktail|mirror|bikini|lingerie|corset)\b/gi) || []).length;
  const isLowRatioPeer = isFollower || (stats.ratio !== null && stats.ratio < 2.0 && (stats.followers || 0) < 3000);
  const isStudentOrMedBio = /\b(med\s*student|medical\s*student|mbbs|bds|student\s+at|university|college)\b|@[a-z0-9._]*edu\b/i.test(bio);
  const hasMedCreds = /\b(dr\.|mbbs|md|phd|hospital|surgery|intern|physician|surgeon)\b/i.test(`${bio}\n${activeAlts}`);
  const craftGridHits = (`${bio}\n${activeAlts}`).match(/\b(painting|sketch|commissions?|studio|camera|canvas|easel|illustration|watercolor|charcoal)\b/gi)?.length || 0;
  const hasCraftOrMedSignals = hasMedCreds || craftGridHits >= 2;
  const persistedRisk = knownGridRiskCache.get(curHandle);
  if (persistedRisk?.isPrRisk && !isLowRatioPeer && !isStudentOrMedBio && !hasCraftOrMedSignals) {
    return { isPrRisk: true, reason: persistedRisk.reason || 'Persisted deep-scroll PR Risk signals.' };
  }
  const sampledLikesArr = (grid?.tileEntries || []).filter((e) => !e.isPinned).map((e) => e.likes).filter((v) => v !== null && v > 0);
  const sortedLikesArr = [...sampledLikesArr].sort((a, b) => a - b);
  const medianLike = sortedLikesArr.length ? sortedLikesArr[Math.floor(sortedLikesArr.length / 2)] : 1;
  const erSkew = sampledLikesArr.length >= 4 ? Math.max(...sampledLikesArr) / Math.max(1, medianLike) : 1;
  if ((stats.ratio || 0) >= 100 && /\bmy\s*links?\b/i.test(hlText) && (activeBodyHits + legacyBodyHits + activeBorderlineHits + legacyBorderlineHits >= 1)) {
    return { isPrRisk: true, reason: 'Extreme ratio (>=100x) with link highlight & glamour/swimwear grid.' };
  }
  if (highlightBait && (glamourNightHits >= 1 || (stats.ratio || 0) >= 3)) {
    return { isPrRisk: true, reason: 'Suggestive Story Highlight & glamour/nightlife grid signals.' };
  }
  if (!isLowRatioPeer && !isStudentOrMedBio && !hasCraftOrMedSignals && (glamourNightHits >= 4 || (activeBorderlineHits >= 4 && !hasWriterCraft))) {
    return { isPrRisk: true, reason: 'Boudoir / glamour-heavy active grid signals.' };
  }
  if (!isLowRatioPeer && !isStudentOrMedBio && !hasCraftOrMedSignals && (stats.ratio || 0) >= 3.0 && (stats.followers || 0) >= 2000 && (glamourNightHits >= 2 || activeBorderlineHits >= 2) && erSkew >= 4) {
    return { isPrRisk: true, reason: `Boudoir/glamour ER skew (${erSkew.toFixed(1)}x vs median).` };
  }
  if ((stats.ratio || 0) >= 10 && glamourNightHits >= 1 && !/\b(dr\.?|doctor|mbbs|md|phd|engineer|developer|founder|scientist|author)\b/i.test(bio)) {
    return { isPrRisk: true, reason: 'High-ratio (>=10x) glamour/nightlife profile signals.' };
  }
  if (glamourNightHits >= 3 && (stats.ratio || 0) >= 3) {
    return { isPrRisk: false, isPrReview: true, reason: 'Glamour, bedroom, or nightlife-heavy grid signals.' };
  }
  const hasGlamourHandleOrBio = /(?:^|[\W_])(curvy|busty|thicc|sensual)(?:[\W_]|$)/i.test(`${curHandle} ${bio}`) || /\btrying\s+to\s+bare\b|\bbare\s+(?:it|all|skin|body)\b/i.test(bio);
  if (hasGlamourHandleOrBio && ((stats.ratio || 0) >= 4 || glamourNightHits >= 1)) {
    return { isPrRisk: true, reason: 'Glamour/body-bait handle or bio with high ratio/grid signals.' };
  }
  const hasCommentMagnet = Boolean(
    grid && grid.avgComments !== null && grid.avgLikes !== null
    && grid.avgComments >= Math.max(40, grid.avgLikes * 0.6)
    && (stats.ratio || 0) >= 4
    && !/\b(giveaway|contest|tag\s+friends)\b/i.test(bio)
  );
  if (hasCommentMagnet) {
    return { isPrRisk: true, reason: 'Comment-magnet anomaly (comments >= 60% of likes) on high-ratio account.' };
  }
  const hasFlirtEmoji = /💋|🍑|🍒|👅|💦/.test(bio);
  const reelsHeavy = Boolean(grid && grid.totalTiles >= 6 && grid.reels / grid.totalTiles >= 0.8);
  const lowSubstanceBait = Boolean(
    grid && grid.avgLikes >= 500 && grid.avgComments !== null
    && (grid.avgComments / Math.max(1, grid.avgLikes)) < 0.008
    && (bodyShowHits >= 2 || hasFlirtEmoji || (grid.spikeDriven && (stats.ratio || 0) >= 4))
  );
  if ((grid?.spikeDriven && hasFlirtEmoji && !stats.hasMutuals) || (lowSubstanceBait && bodyShowHits >= 2 && !stats.hasMutuals)) {
    return { isPrRisk: true, reason: 'Spike-driven suggestive bait with low comment substance.' };
  }
  if (lowSubstanceBait) {
    return { isPrRisk: false, isPrReview: true, reason: 'Low-substance bait: high likes vs minimal real comments.' };
  }
  if (hasFlirtEmoji && !hasWriterCraft && ((stats.following || 0) > 1800 || reelsHeavy || hasXLink || deepBorderlineHits >= 1)) {
    return { isPrRisk: false, isPrReview: true, reason: 'Suggestive bio emoji paired with X/glamour or high-following signals.' };
  }
  if (pinnedBodyHits >= 1 && (bodyShowHits >= 1 || hasFlirtEmojiPre || hasXLink || deepBorderlineHits >= 2)) {
    return { isPrRisk: false, isPrReview: true, reason: 'Pinned post & grid show borderline glamour/suggestive signals.' };
  }
  if (deepBorderlineHits >= 3 && !hasWriterCraft) {
    return { isPrRisk: false, isPrReview: true, reason: `Recent grid (${deepBorderlineHits} borderline/glamour signals).` };
  }
  const legacyTotalHits = legacyBodyHits + legacyBorderlineHits;
  if (legacyTotalHits >= 5 || legacyBodyHits >= 3) {
    return { isPrRisk: true, reason: `Heavy glamour/body-exposing pattern across deep grid (${legacyTotalHits} signals).` };
  }
  if (activeBodyHits === 0 && activeBorderlineHits === 0 && pinnedBodyHits === 0 && (legacyBodyHits >= 1 || legacyBorderlineHits >= 2)) {
    return { isPrRisk: false, isLegacyOnly: true, reason: 'Older posts had bold/glamour shoots, but recent grid & bio are clean.' };
  }
  return null;
}

function computeIntentionalFeedVerdict(stats, isFollower, isFollowing, lastPost, docCheck, isWhitelisted = false, altTexts = '', followedAtTs = null, grid = null, hasDmHistory = false, hasFollowReason = false) {
  const bio = `${stats.displayName || ''}\n${stats.bioText || ''}`;
  const selfieHits = ((altTexts || '').match(/\b(selfie|glasses|cat|smiling|mirror|portrait)\b/gi) || []).length;
  const craftHits = ((altTexts || '').match(/\b(film|shoot|camera|cinema|studio|set|painting|sketch|design|book|stage|conference)\b/gi) || []).length;
  const isPersonalSelfieGrid = !docCheck && ((selfieHits >= 2 && craftHits === 0) || ((stats.ratio || 0) >= 8 && craftHits === 0));
  const isStrongCraft = Boolean(docCheck) || /🩺|🦷/.test(bio) || /\b(dr\.|mbbs|md|post\s*doc|postdoc|phd|iit|iim|scientist|scholar|founder|engineer|developer|educator|professor|surgeon|physician)\b/i.test(bio)
    || ((stats.ratio || 0) < 15 && /\bdoctor\b/i.test(bio))
    || (!isPersonalSelfieGrid && Boolean(stats.externalLinks?.length) && /\b(writer|author|builder|artist|illustrator|comic|comics|cartoon|filmmaker|director|cinematographer|teacher|designer|storyteller|researcher|poet)\b/i.test(bio));
  const isCraftOrPeer = isStrongCraft || /\b(writer|author|builder|artist|illustrator|comic|comics|cartoon|filmmaker|director|cinematographer|teacher|designer|storyteller|researcher|poet)\b/i.test(bio);
  const isForgottenFollow = Boolean(isFollowing && !isFollower && !hasDmHistory && !hasFollowReason && !isWhitelisted);
  const isNoisePage = /\b(meme|memes|shitpost|troll|fanpage|fan page|backup|clips|viral|daily dose)\b/i.test(bio);
  const isLifestyleClutter = /\b(honeymoon|bikini|swimwear|lingerie|selfie|beach|resort)\b/i.test(`${bio}\n${altTexts || ''}`);
  const isModelBio = /\b(model|top\s*model|supermodel|pageant|dm\s+for\s+shoots?|shoot\s*\/\s*collab)\b/i.test(bio) && !isCraftOrPeer;
  const isOneWayModel = isModelBio && ((stats.ratio || 0) >= 4 || (stats.followers || 0) >= 3000);
  const prRisk = detectPrRiskSignals(stats, altTexts, grid, isFollower);

  if (isWhitelisted) {
    return { label: '🛡 Whitelisted (Keep)', tone: 'good', reason: 'Protected in your Whitelist.' };
  }
  if (prRisk?.isPrRisk && !docCheck) {
    return { label: '⚠ PR Risk: Public Image', tone: 'warn', reason: prRisk.reason };
  }
  if (prRisk?.isPrReview && !isCraftOrPeer) {
    return { label: '⚖ PR Review: Glamour / Emoji', tone: 'neutral', reason: prRisk.reason };
  }
  if (prRisk?.isLegacyOnly && !isCraftOrPeer && !isFollowing) {
    return { label: '🕰 Legacy Grid Only', tone: 'neutral', reason: prRisk.reason };
  }
  if (isFollowing && !isFollower && isOneWayModel) {
    return { label: '✂ Unfollow: One-Way Model', tone: 'warn', reason: 'High-ratio Model/shoot account not following back.' };
  }
  if (!isFollowing && !isFollower && !stats.hasMutuals && isModelBio && (stats.ratio || 0) >= 2.0) {
    return { label: `⚠ Skip: Model (${stats.ratio.toFixed(1)}x)`, tone: 'warn', reason: 'Model/pageant account with 0 mutuals & low follow-back value.' };
  }
  if (isFollowing && !isFollower && followedAtTs) {
    const daysSinceFollowed = (Date.now() - followedAtTs) / 86400000;
    if (daysSinceFollowed < 7) {
      const dayNum = Math.max(1, Math.ceil(daysSinceFollowed));
      return { label: `⏳ Pending Back (Day ${dayNum}/7)`, tone: 'neutral', reason: '7-day follow-back grace window active.' };
    }
  }
  if (lastPost && lastPost.daysSincePost >= 365) {
    return { label: '✂ Unfollow: Dead (>1yr)', tone: 'warn', reason: 'Stopped posting over 1 year ago.' };
  }
  if (stats.posts !== null && stats.posts <= 2) {
    return { label: '✂ Unfollow: Inactive', tone: 'warn', reason: 'Very low post count (<= 2 posts).' };
  }
  if (isFollowing && isNoisePage && !isFollower) {
    return { label: '✂ Unfollow: Noise/Meme', tone: 'warn', reason: 'Meme/noise account pulling focus.' };
  }
  if (isFollowing && !isFollower && !isCraftOrPeer && isLifestyleClutter) {
    return { label: '✂ Unfollow: Lifestyle Clutter', tone: 'warn', reason: 'One-way lifestyle/curiosity follow.' };
  }
  if (isFollowing && !isFollower && !stats.hasMutuals && !isCraftOrPeer && (stats.followers || 0) >= 10000 && (stats.ratio || 0) > 5) {
    return { label: '✂ Unfollow: One-Way Clutter', tone: 'warn', reason: 'One-way large account with no mutual/craft link.' };
  }
  if (isFollowing && !isFollower && !stats.hasMutuals && !isStrongCraft) {
    if (!hasDmHistory && !followedAtTs) {
      return { label: '✂ Unfollow: One-Way (0 Return)', tone: 'warn', reason: 'Not following back, 0 mutuals, and 0 DMs.' };
    }
    if (stats.ratio !== null && stats.ratio <= 1.5 && (stats.following || 0) <= 1800 && (!lastPost || lastPost.daysSincePost <= 30)) {
      return { label: '⏳ Watch: Active 1:1 Peer', tone: 'neutral', reason: `Reciprocal ${stats.ratio.toFixed(1)}x peer — click Track 7d or give it a few days.` };
    }
    return { label: '✂ Unfollow: Not Back (Personal)', tone: 'warn', reason: 'Not following back, no mutuals, and personal account.' };
  }
  if (isFollowing && !isFollower && !isCraftOrPeer) {
    if ((stats.ratio || 0) >= 4) {
      return { label: '✂ Unfollow: One-Way (High Ratio)', tone: 'warn', reason: `Public Signal: ${stats.ratio.toFixed(1)}x one-way follow · No craft/peer link.` };
    }
    if (isForgottenFollow && !followedAtTs) {
      return { label: '✂ Unfollow: Forgotten (0 DMs)', tone: 'warn', reason: 'Not following back, 0 DMs & no saved Why? reason.' };
    }
    return { label: '⚖ Review: Not Back (Mutuals)', tone: 'neutral', reason: 'Not following you back — keep only if real-life friend/work peer.' };
  }
  if (isCraftOrPeer) {
    if (!isFollower && !docCheck && isPersonalSelfieGrid) {
      if (isForgottenFollow && !followedAtTs) {
        return { label: '✂ Unfollow: Forgotten (0 DMs)', tone: 'warn', reason: 'Personal/selfie grid, not following back, 0 DMs & no saved Why? reason.' };
      }
      if (!isFollowing && (stats.ratio || 0) >= 8) {
        return { label: `⚠ High-Ratio Aesthetic (${stats.ratio.toFixed(1)}x)`, tone: 'warn', reason: 'High ratio & personal/selfie grid despite category label.' };
      }
      return { label: '⚖ Review: Craft Bio / Personal Grid', tone: 'neutral', reason: 'Bio mentions craft/role, but grid looks personal/selfie-heavy.' };
    }
    return { label: isFollowing ? '★ Keep: Craft / Peer' : '★ Follow: Craft / Peer', tone: 'good', reason: 'Doctor, builder, writer, artist, or educator.' };
  }
  if (isFollower && stats.hasMutuals) {
    return { label: '✓ Keep: Real Circle', tone: 'good', reason: 'Mutual connection with shared circle.' };
  }
  if (!isFollowing && !isFollower && !isCraftOrPeer && ((!stats.hasMutuals && (stats.ratio || 0) >= 2.5) || (!stats.hasMultipleMutuals && (stats.ratio || 0) >= 8) || (stats.ratio || 0) >= 20)) {
    const mutNote = stats.hasMultipleMutuals ? 'Extreme ratio' : stats.hasMutuals ? 'Only 1 mutual' : '0 mutuals';
    return { label: `⚠ Low Follow-Back Value (${stats.ratio.toFixed(1)}x)`, tone: 'warn', reason: `${mutNote} and ${stats.ratio.toFixed(1)}x ratio — unlikely to follow back.` };
  }
  return null;
}

function recordAndDiffProfileHistory(username, stats, activeAcc) {
  if (!username || stats.followers === null) return [];
  const session = visitedProfileSession[username];
  if (session) return session.deltas;
  const prCheck = detectPrRiskSignals(stats);

  const prev = activeAcc?.profileHistory?.[username] || null;
  const deltas = [];
  if (prev) {
    if (typeof prev.isPrivate === 'boolean' && prev.isPrivate !== stats.isPrivate) {
      deltas.push(stats.isPrivate ? '🔒 Went Private' : '🔓 Went Public!');
    }
    if (prev.followers !== null && stats.followers !== prev.followers) {
      const d = stats.followers - prev.followers;
      deltas.push(`${d > 0 ? '+' : ''}${formatCompactCount(d)} followers`);
    }
    if (prev.following !== null && stats.following !== null && stats.following !== prev.following) {
      const d = stats.following - prev.following;
      deltas.push(`${d > 0 ? '+' : ''}${formatCompactCount(d)} following`);
    }
    if (prev.posts !== null && stats.posts !== null && stats.posts !== prev.posts) {
      const d = stats.posts - prev.posts;
      deltas.push(`${d > 0 ? '+' : ''}${d} posts`);
    } else if (prev.posts !== null && stats.posts === prev.posts && prev.updatedAt && (Date.now() - prev.updatedAt >= 30 * 86400000)) {
      deltas.push('💤 Dormant (30d+ no posts)');
    }
    if (prev.bioHash && stats.bioHash && prev.bioHash !== stats.bioHash) {
      const prevMentions = Array.isArray(prev.bioMentions) ? prev.bioMentions : [];
      const curMentions = Array.isArray(stats.bioMentions) ? stats.bioMentions : [];
      const removedMentions = prevMentions.filter((m) => !curMentions.includes(m));
      const addedMentions = curMentions.filter((m) => !prevMentions.includes(m));
      const prevDomains = Array.isArray(prev.externalDomains) ? prev.externalDomains.join(',') : '';
      const curDomains = (stats.externalLinks || []).map((l) => l.domain).join(',');
      if (removedMentions.length > 0) deltas.push(`💔 Bio @${removedMentions[0]} removed`);
      if (addedMentions.length > 0) deltas.push(`🔗 Bio @${addedMentions[0]} added`);
      if (prevDomains !== curDomains) deltas.push('🔗 Bio link changed');
      if (removedMentions.length === 0 && addedMentions.length === 0 && prevDomains === curDomains) {
        deltas.push('Bio updated');
      }
    }
  }

  visitedProfileSession[username] = { deltas };

  const shouldWrite = !prev
    || (Date.now() - (prev.updatedAt || 0) > 3600 * 1000)
    || deltas.length > 0;

  if (shouldWrite) {
    window.__odysseyCore?.sendStatePatch?.({
      op: 'upsertProfileHistory',
      username,
      entry: {
        followers: stats.followers,
        following: stats.following,
        posts: stats.posts,
        bioHash: stats.bioHash,
        bioMentions: Array.isArray(stats.bioMentions) ? stats.bioMentions.slice(0, 5) : [],
        externalDomains: (stats.externalLinks || []).map((l) => l.domain).slice(0, 3),
        isPrivate: stats.isPrivate,
        hasMutuals: Boolean(stats.hasMutuals),
        isVerified: Boolean(stats.isVerified),
        isPrRisk: Boolean(prCheck?.isPrRisk),
      },
    }).catch(() => {});
  }

  return deltas;
}

function autoSweepVisibleGrid(username, onComplete) {
  const tiles = Array.from(document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]')).slice(0, 18);
  let idx = 0;
  const step = () => {
    if (idx >= tiles.length) {
      setTimeout(onComplete, 140);
      return;
    }
    const tile = tiles[idx++];
    const scope = (tile.parentElement && tile.parentElement.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]').length === 1)
      ? tile.parentElement
      : tile;
    for (const target of [scope, tile]) {
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
      target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: true }));
      if (typeof PointerEvent !== 'undefined') {
        target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true }));
        target.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, cancelable: true }));
      }
    }
    setTimeout(() => {
      for (const target of [tile, scope]) {
        target.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: true }));
      }
      step();
    }, 45);
  };
  step();
}

function getGridBadgeLayer() {
  let layer = document.getElementById('ig-insights-badge-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'ig-insights-badge-layer';
    document.body.appendChild(layer);
  }
  return layer;
}

function renderGridPostBadges(username, stats, grid, onTileHoverRefresh) {
  const layer = getGridBadgeLayer();
  if (document.querySelector('div[role="dialog"]')) {
    layer.style.display = 'none';
    return;
  }
  layer.style.display = '';
  const odyPrefsGrid = cachedState?.odysseyPrefs || {};
  const showGridBadges = currentPrefs.gridBadges !== false && (odyPrefsGrid.uiDensity === 'warroom' || (odyPrefsGrid.onboardingDone && odyPrefsGrid.userMode === 'creator'));
  if (!showGridBadges) {
    layer.innerHTML = '';
  }

  const activeKeys = new Set();

  grid.tileEntries.forEach((entry) => {
    const { tile, href, likes, comments } = entry;
    const scope = (tile.parentElement && tile.parentElement.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]').length === 1)
      ? tile.parentElement
      : tile;

    if (!scope.dataset.igInsightsHoverBound) {
      scope.dataset.igInsightsHoverBound = '1';

      const trySampleNow = () => {
        const parsed = parseTileStats(tile);
        if (parsed.likes !== null || parsed.comments !== null) {
          const cacheKey = `${username}:${href}`;
          const prev = profileTileCache.get(cacheKey);
          if (!prev || prev.likes !== parsed.likes || prev.comments !== parsed.comments) {
            requestAnimationFrame(onTileHoverRefresh);
          }
          return true;
        }
        return false;
      };

      const onEnter = () => {
        lastHoveredGridImg = tile.querySelector('img');
        if (trySampleNow()) return;
        let done = false;
        const obs = new MutationObserver(() => {
          if (done) return;
          if (trySampleNow()) {
            done = true;
            obs.disconnect();
          }
        });
        obs.observe(scope, { childList: true, subtree: true, characterData: true });
        requestAnimationFrame(() => {
          if (!done && trySampleNow()) {
            done = true;
            obs.disconnect();
          }
        });
        setTimeout(() => {
          if (!done) obs.disconnect();
        }, 650);
      };

      scope.addEventListener('pointerenter', onEnter, { passive: true });
      scope.addEventListener('mouseleave', () => {
        if (lastHoveredGridImg && scope.contains(lastHoveredGridImg)) {
          lastHoveredGridImg = null;
        }
      }, { passive: true });

      if (!scope.querySelector(':scope > .ig-insights-tile-flag')) {
        ensureRelativeContainer(scope);
        const flagBtn = document.createElement('button');
        flagBtn.type = 'button';
        flagBtn.className = 'ig-insights-tile-flag';
        flagBtn.textContent = '⚑';
        flagBtn.title = entry.isPinned
          ? 'Flag Pinned Post as Borderline / PR Review (Shift+click for PR Risk)'
          : 'Flag Grid Post as Borderline / PR Review (Shift+click for PR Risk)';
        flagBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.tags = acc.tags || {};
            acc.prFlags = acc.prFlags || {};
            acc.prReviewFlags = acc.prReviewFlags || {};
            acc.flaggedTiles = acc.flaggedTiles || {};
            const list = Array.isArray(acc.flaggedTiles[username]) ? acc.flaggedTiles[username] : [];
            if (!list.includes(href)) list.push(href);
            acc.flaggedTiles[username] = list;
            const where = entry.isPinned ? 'Pinned Post' : 'Deep Grid';
            if (e.shiftKey || list.length >= 2) {
              acc.prFlags[username] = Date.now();
              acc.tags[username] = 'PR Risk';
              flagBtn.classList.add('flagged');
              showInsightsToast(list.length >= 2 && !e.shiftKey
                ? `⚠ ${list.length} Unsafe Tiles Flagged -> Auto PR Risk`
                : `⚠ Flagged ${where} -> PR Risk`);
            } else {
              acc.prReviewFlags[username] = { at: Date.now(), source: where, href };
              if (!acc.tags[username] || acc.tags[username] === 'PR Review') {
                acc.tags[username] = 'PR Review';
              }
              flagBtn.classList.add('flagged');
              showInsightsToast(`⚖ Flagged ${where} (${list.length}/2 -> PR Review)`);
            }
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
            requestAnimationFrame(() => onTileHoverRefresh?.());
          } catch {}
        });
        scope.appendChild(flagBtn);
      }
    }

    if (!showGridBadges) return;
    if (likes === null && comments === null && href !== grid.topPostHref && href !== grid.topDiscussHref) return;

    const rect = tile.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40 || rect.bottom < 0 || rect.top < 48 || rect.top > window.innerHeight) return;

    const parts = [];
    const isTop = href === grid.topPostHref;
    const isTopTalk = href === grid.topDiscussHref && !isTop;
    if (isTop) parts.push('★ Top');
    else if (isTopTalk) parts.push('💬 Top Talk');
    if (likes !== null && stats.followers && stats.followers > 0) {
      const postEr = (((likes + (comments || 0)) / stats.followers) * 100);
      parts.push(`${postEr >= 1 ? postEr.toFixed(1) : postEr.toFixed(2)}%`);
    } else if (likes !== null) {
      parts.push(`♥ ${formatCompactCount(likes)}`);
    }
    if (comments !== null && likes && likes > 0 && comments / likes >= 0.05) {
      parts.push(`💬 ${formatCompactCount(comments)}`);
    }
    if (!parts.length) return;

    const text = parts.join(' · ');
    activeKeys.add(href);
    let badge = layer.querySelector(`.ig-insights-grid-badge[data-href="${CSS.escape(href)}"]`);
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'ig-insights-grid-badge';
      badge.dataset.href = href;
      layer.appendChild(badge);
    }
    const isAboveAvg = !isTop && likes !== null && grid.avgLikes && likes >= grid.avgLikes * 1.15;
    badge.classList.toggle('top', isTop);
    badge.classList.toggle('above', Boolean(isAboveAvg));
    if (badge.textContent !== text) badge.textContent = text;
    badge.style.left = `${Math.round(rect.left + 8)}px`;
    badge.style.top = `${Math.round(rect.top + 8)}px`;
  });

  if (showGridBadges) {
    layer.querySelectorAll('.ig-insights-grid-badge').forEach((el) => {
      if (!activeKeys.has(el.dataset.href)) el.remove();
    });
  }
}

function evaluateDoctorCredentials(stats) {
  const fullText = `${document.querySelector('main header')?.innerText || ''}\n${stats.bioText || ''}`;
  const sanitized = fullText.replace(/\bdm\s+(for|me|us|to|@|collab|promo|promotion|inquir|work|business)\b/gi, '');
  const specialistRe = /\b(ophthalmologist|pediatrician|gynecologist|obstetrician|orthopedic|orthopaedic|psychiatrist|neurologist|radiologist|anesthetist|anaesthetist|pathologist|urologist|nephrologist|pulmonologist|dermatologist|cardiologist|surgeon|physician|dentist)\b/i;
  const claimsDr = /\b(dr\.?|doctor|mbbs|dnb|mch|bds|mds|doms|dgo|dch)\b/i.test(sanitized)
    || specialistRe.test(sanitized)
    || /\b(MD|MS)\b/.test(sanitized);
  if (!claimsDr) return null;

  const hasDegree = /\b(mbbs|dnb|mch|bds|mds|bams|bhms|doms|dgo|dch)\b/i.test(sanitized)
    || /\b(MD|MS|DM)\b/.test(sanitized);
  const hasSpecialty = specialistRe.test(sanitized);
  const hasInstitution = /\b(college|hospital|aiims|pgimer|jipmer|nimhans|afmc|sgpgi|jnm|comjnmh|cmc|kmc|pgi|medical|clinic|institute|university|govt|inicet|radiodiagnosis|resident|fellow)\b/i.test(sanitized);
  const hasRegNo = /\b(reg|nmc|mci|wbmc|dmc|mmc|kmc)[\s.:#-]*\d{4,}/i.test(sanitized);

  if ((hasDegree || hasSpecialty) && (hasInstitution || hasRegNo)) {
    return {
      label: hasRegNo ? '🩺 Verified Signals (Degree+Reg)' : '🩺 Strong Creds (Degree+Inst)',
      tone: 'good',
      claimsDr: true,
    };
  }
  if (hasDegree) {
    return { label: '🩺 Partial Creds (Degree only)', tone: 'neutral', claimsDr: true };
  }
  if (hasSpecialty) {
    return { label: '🩺 Specialist Signal', tone: 'neutral', claimsDr: true };
  }
  return { label: '⚠ Unverified "Dr." Claim', tone: 'warn', claimsDr: true };
}

function extractDatingVibeSignals(stats, grid, isFollower, isFollowing, topTopics) {
  const combined = `${stats.bioText || ''} ${grid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' ')}`.toLowerCase();
  const vibeMap = [
    ['☕ Coffee', /\b(coffee|cafe|caffeinated|espresso|latte|matcha|chai|boba)\b|☕/],
    ['✈ Travel', /\b(travel|wander|trip|flight|explore|mountain|beach)\b|✈|🌍/],
    ['🎵 Music', /\b(music|singer|guitar|piano|spotify|dj|concert)\b|🎵|🎶/],
    ['🏋️ Fitness', /\b(gym|fitness|workout|run|yoga|pilates|lifting)\b|🏋|🏃/],
    ['📚 Books', /\b(book|read|author|novel|poetry|writer|editor)\b|📚|📖/],
    ['🐾 Pets', /\b(dog|cat|puppy|pet|golden)\b|🐶|🐱|🐾/],
    ['🎨 Art', /\b(art|design|paint|sketch|photo|camera)\b|🎨|📸/],
    ['🎬 Cinema', /\b(cinema|film|movie|movies|director|cinephile|netflix|anime)\b|🎬/],
    ['🎮 Gaming', /\b(gaming|gamer|valorant|ps5|xbox|esports)\b|🎮/],
    ['💃 Dance', /\b(dance|dancer|choreograph|theatre|drama)\b|💃/],
    ['👗 Fashion', /\b(fashion|style|thrift|ootd|outfit|skincare)\b|👗/],
    ['🏍 Rides', /\b(bike|biker|rider|motorcycle|cars|supercar)\b|🏍|🏎/],
    ['✨ Astro', /\b(astrology|zodiac|tarot|manifest|spiritual)\b|🔮/],
    ['🍜 Foodie', /\b(food|cook|bake|chef|brunch|sushi|biryani)\b|🍜|🍕/],
  ];
  const vibes = vibeMap.filter(([, re]) => re.test(combined)).map(([label]) => label).slice(0, 5);
  const bioOnly = (stats.bioText || '').replace(/\b(wedding|bridal)\s+(photographer|planner|choreographer|makeup|artist|designer|stylist|vendor)\b/gi, '');
  const isCoupleOrTaken = /\b(married|husband|wife|hubby|wifey|engaged|fiance|fiancée|honeymoon|anniversary|boyfriend|girlfriend|soulmate)\b|💍/i.test(bioOnly);
  if (isCoupleOrTaken) vibes.unshift('💍 Couple / Taken');

  let replyOdds = 'Moderate';
  let replyTone = '';
  if (isCoupleOrTaken) {
    replyOdds = 'Taken / Couple';
    replyTone = 'warn';
  } else if (isFollower && isFollowing) {
    replyOdds = 'High (Mutual)';
    replyTone = 'good';
  } else if (isFollower) {
    replyOdds = 'High (Follows You)';
    replyTone = 'good';
  } else if (stats.hasMutuals && (stats.ratio || 0) < 3) {
    replyOdds = 'Good (Mutuals)';
    replyTone = 'good';
  } else if ((stats.followers || 0) >= 25000 || (stats.ratio || 0) > 6) {
    replyOdds = 'Low (High Ratio)';
    replyTone = 'warn';
  }

  const icebreakers = [];
  if (evaluateDoctorCredentials(stats)) {
    icebreakers.push('Hey Dr.! Fellow med here — how is practice going lately?');
  }
  if (topTopics.length > 0) {
    icebreakers.push(`Hey! Saw your posts around ${topTopics[0]} — what got you into it?`);
  }
  if (vibes.length > 0) {
    const cleanVibe = vibes[0].replace(/^[^\w]+\s*/, '').toLowerCase();
    icebreakers.push(`Quick question — best spot for ${cleanVibe} you've found lately?`);
  }
  if (icebreakers.length === 0) {
    icebreakers.push(stats.hasMutuals ? 'Hey! Looks like we have mutuals — how do you know them?' : 'Hey! Loved your feed vibe — how is your week going?');
  }

  return { vibes, replyOdds, replyTone, icebreakers };
}

function extractPublicBioClues(stats) {
  const bio = stats.bioText || '';
  const eduMatch = bio.match(/\b(iit|iim|nit|bits|ju|du|jnu|bhu|aiims|presidency|st\.?\s*xavier'?s|jadavpur|amity|vit|manipal|srm|christ|ashoka|symbiosis|nift|nid|ajkmcrc|jmi|b\.?tech|m\.?tech|b\.?sc|m\.?sc|bba|mba|mbbs|bds|ll\.?b|ph\.?d|b\.?com|student(?:\s+at\s+[a-z0-9._-]+)?|alumnus|alumni|class\s+of\s+'?\d{2,4})\b/i);
  const education = eduMatch ? eduMatch[0].trim() : null;

  let ageHint = null;
  const yearMatch = bio.match(/(?:\bsince|born|estd?\.?|class\s+of)\s*(19[89]\d|200[0-8])\b/i)
    || bio.match(/\b(19[89]\d|200[0-8])\b(?=\s*(?:🎂|🍰|✨|🐣))/);
  if (yearMatch) {
    const yr = parseInt(yearMatch[1], 10);
    const approxAge = new Date().getFullYear() - yr;
    if (approxAge >= 16 && approxAge <= 60) ageHint = `~${approxAge} yrs (${yr})`;
  } else {
    const bdayMatch = bio.match(/(?:🎂|🍰)\s*(\d{1,2}\s+[A-Za-z]{3,9}|[A-Za-z]{3,9}\s+\d{1,2})/);
    if (bdayMatch) ageHint = `🎂 ${bdayMatch[1]}`;
  }
  const zodiacMatch = bio.match(/\b(Aries|Taurus|Gemini|Cancer|Leo|Virgo|Libra|Scorpio|Sagittarius|Capricorn|Aquarius|Pisces)\b|([♈♉♊♋♌♍♎♏♐♑♒♓])/i);
  if (zodiacMatch) {
    const z = zodiacMatch[1] || zodiacMatch[2];
    ageHint = ageHint ? `${ageHint} · ${z}` : z;
  }

  const mgrMatch = bio.match(/\b(?:managed|handled|run|admin)\s+by\s+@([a-zA-Z0-9._]{1,30})/i);
  const managedBy = mgrMatch ? `@${mgrMatch[1].toLowerCase()}` : null;

  let bioStatus = null;
  if (/\b(divorced|separated)\b/i.test(bio)) bioStatus = 'Divorced / Separated';
  else if (/\b(happily\s+single|forever\s+single|single\s*(?:&|and|\||$))\b/i.test(bio)) bioStatus = 'Single (Bio)';

  return { education, ageHint, managedBy, bioStatus };
}

function openInlineModal({ title, fields, onSave, onDelete }) {
  document.querySelectorAll('.ig-insights-inline-modal').forEach((el) => el.remove());
  const overlay = document.createElement('div');
  overlay.className = 'ig-insights-cmd-overlay ig-insights-inline-modal';
  const box = document.createElement('div');
  box.className = 'ig-insights-cmd-box';
  box.style.padding = '16px';
  box.style.display = 'flex';
  box.style.flexDirection = 'column';
  box.style.gap = '10px';

  const heading = document.createElement('strong');
  heading.textContent = title;
  heading.style.fontSize = '14px';
  heading.style.color = '#f8fafc';
  box.appendChild(heading);

  const inputs = {};
  for (const f of fields) {
    const lbl = document.createElement('label');
    lbl.style.display = 'flex';
    lbl.style.flexDirection = 'column';
    lbl.style.gap = '4px';
    lbl.style.fontSize = '12px';
    lbl.style.color = '#94a3b8';
    lbl.textContent = f.label;
    const el = f.type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
    if (f.type !== 'textarea') el.type = f.type || 'text';
    else el.rows = 4;
    el.value = f.value ?? '';
    el.placeholder = f.placeholder || '';
    el.style.background = '#0f1216';
    el.style.color = '#f8fafc';
    el.style.border = '1px solid #2b313a';
    el.style.borderRadius = '8px';
    el.style.padding = '8px 10px';
    el.style.fontSize = '13px';
    lbl.appendChild(el);
    if (Array.isArray(f.presets) && f.presets.length > 0) {
      const pRow = document.createElement('div');
      pRow.style.display = 'flex';
      pRow.style.flexWrap = 'wrap';
      pRow.style.gap = '5px';
      pRow.style.marginTop = '4px';
      for (const pText of f.presets) {
        const pb = document.createElement('button');
        pb.type = 'button';
        pb.className = 'ig-insights-intel-chip';
        pb.textContent = pText;
        pb.addEventListener('click', () => { el.value = pText; el.focus(); });
        pRow.appendChild(pb);
      }
      lbl.appendChild(pRow);
    }
    box.appendChild(lbl);
    inputs[f.key] = el;
  }

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.justifyContent = 'flex-end';
  actions.style.gap = '8px';

  if (onDelete) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'ig-insights-pill-btn';
    delBtn.style.marginRight = 'auto';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      await onDelete();
      overlay.remove();
    });
    actions.appendChild(delBtn);
  }

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'ig-insights-pill-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => overlay.remove());

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'ig-insights-pill-btn';
  saveBtn.style.background = '#10b981';
  saveBtn.style.color = '#06281e';
  saveBtn.textContent = 'Save';
  saveBtn.addEventListener('click', async () => {
    const values = {};
    for (const f of fields) values[f.key] = inputs[f.key].value;
    await onSave(values);
    overlay.remove();
  });

  actions.append(cancelBtn, saveBtn);
  box.appendChild(actions);
  overlay.appendChild(box);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') overlay.remove();
  });
  document.body.appendChild(overlay);
  const firstInput = Object.values(inputs)[0];
  if (firstInput) firstInput.focus();
}

function extractRegionalSignals(stats, altTexts) {
  const raw = `${stats.bioText || ''}\n${altTexts || ''}`;
  const cities = ['Mumbai', 'Bombay', 'Delhi', 'Bengaluru', 'Bangalore', 'Kolkata', 'Calcutta', 'Kalyani', 'Purulia', 'Tripura', 'Agartala', 'Hyderabad', 'Chennai', 'Madras', 'Pune', 'Ahmedabad', 'Jaipur', 'Chandigarh', 'Lucknow', 'Kochi', 'Guwahati', 'Surat', 'Indore', 'Noida', 'Gurgaon', 'Varanasi', 'Banaras', 'Trivandrum', 'London', 'Dubai', 'New York', 'Toronto', 'Singapore'];
  const cityHit = cities.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(raw));
  const pinAfter = raw.match(/📍[ \t]*([A-Za-z][A-Za-z ,.-]{2,24})/);
  const pinBefore = raw.match(/([A-Za-z][A-Za-z ,.-]{2,24})[ \t]*📍/);
  const rawPin = (pinAfter?.[1] || pinBefore?.[1] || '').trim().split('\n')[0].trim();
  const uiWords = /^(following|follow|message|posts|followers|requested|edit profile)$/i;
  const pinCity = rawPin && !uiWords.test(rawPin) ? rawPin : null;
  const city = cityHit || pinCity;

  let lang = 'English';
  if (/[\u0900-\u097F]/.test(raw)) lang = 'Hindi / Devanagari';
  else if (/[\u0980-\u09FF]/.test(raw)) lang = 'Bengali';
  else if (/[\u0B80-\u0BFF]/.test(raw)) lang = 'Tamil';
  else if (/[\u0C00-\u0C7F]/.test(raw)) lang = 'Telugu';
  else if (/\b(bhai|yaar|dost|kya|hai|nahi|mast|bohot|namaste)\b/i.test(raw)) lang = 'Hinglish';

  if (!city && lang === 'English') return null;
  return city ? `📍 ${city} · ${lang}` : lang;
}

function computeCreatorPotential(stats, grid, lastPost, docCheck, topTopics, altTexts) {
  const typicalLikes = (grid.spikeDriven && grid.medianLikes !== null) ? grid.medianLikes : (grid.avgLikes || 0);
  const commentDepth = typicalLikes > 0 ? (grid.avgComments || 0) / typicalLikes : 0;
  const hasPinned = Boolean(grid.tileEntries?.some((e) => e.isPinned));
  const psych = Math.max(0, Math.min(20,
    4
    + (commentDepth >= 0.03 ? 8 : commentDepth >= 0.012 ? 5 : 1)
    + ((stats.bioText || '').length >= 30 ? 4 : 1)
    + (hasPinned ? 4 : 0)
  ));

  let behav = 10;
  if (lastPost && Number.isFinite(lastPost.daysSincePost)) {
    if (lastPost.daysSincePost <= 14) behav += 5;
    else if (lastPost.daysSincePost >= 365) behav -= 8;
    else if (lastPost.daysSincePost >= 90) behav -= 5;
  }
  if (!grid.spikeDriven && grid.sampledLikesCount >= 3) behav += 4;
  else if (grid.spikeDriven) behav -= 3;
  if (/Rising|Steady/i.test(grid.momentum?.label || '')) behav += 2;
  else if (/Fading/i.test(grid.momentum?.label || '')) behav -= 2;
  behav = Math.max(0, Math.min(20, behav));

  const reelsPct = grid.totalTiles > 0 ? grid.reels / grid.totalTiles : 0;
  const carPct = grid.totalTiles > 0 ? grid.carousels / grid.totalTiles : 0;
  const setup = Math.max(0, Math.min(20,
    4
    + (reelsPct >= 0.3 ? 8 : reelsPct > 0 ? 4 : 0)
    + (carPct >= 0.2 ? 5 : carPct > 0 ? 2 : 0)
    + (grid.totalTiles >= 6 ? 3 : 1)
  ));

  const qual = Math.max(0, Math.min(20,
    4
    + (stats.email ? 4 : 0)
    + ((stats.externalLinks || []).length > 0 ? 4 : 0)
    + ((stats.ratio || 0) >= 2.0 ? 4 : (stats.ratio || 0) >= 1.0 ? 2 : 0)
    + ((docCheck || stats.collabSignals || stats.isVerified) ? 4 : 0)
  ));

  const ctaHits = (`${stats.bioText || ''} ${altTexts || ''}`.match(/\?|\b(save|comment|share|link|how|why|part|tips|guide|steps|lesson)\b/gi) || []).length;
  const script = Math.max(0, Math.min(20,
    5
    + (ctaHits >= 3 ? 8 : ctaHits >= 1 ? 4 : 0)
    + ((topTopics?.length || 0) >= 2 ? 7 : (topTopics?.length || 0) === 1 ? 3 : 0)
  ));

  const score = psych + behav + setup + qual + script;
  let label = `• ${score}/100 (Developing)`;
  let tone = '';
  if (score >= 78) { label = `🚀 ${score}/100 (Breakout)`; tone = 'good'; }
  else if (score >= 58) { label = `📈 ${score}/100 (High Upside)`; tone = 'good'; }
  else if (score < 38) { label = `⚠ ${score}/100 (Low Momentum)`; tone = 'warn'; }

  const pillars = [
    ['psych', psych, 'Add stronger opening hooks & pinned proof posts'],
    ['behav', behav, 'Post consistently (avoid 90d+ gaps & one-off spikes)'],
    ['setup', setup, 'Add 30%+ Reels & Carousels for non-follower reach'],
    ['qual', qual, 'Add bio email/link & clear positioning for brand deals'],
    ['script', script, 'Use question CTAs & repeatable niche topics in captions'],
  ].sort((a, b) => a[1] - b[1]);

  return {
    score,
    label,
    tone,
    psych,
    behav,
    setup,
    qual,
    script,
    splitText: `🧠 ${psych} · ⚡ ${behav} · 🎥 ${setup} · 💎 ${qual} · ✍️ ${script}`,
    unlock: pillars[0][2],
  };
}

function buildIntelCard(username, stats, grid, intel, deltas, activeAcc, isFollower, isFollowing, onToggleGridBadges) {
  const card = document.createElement('div');
  card.className = 'ig-insights-intel-card';
  card.dataset.user = username;

  const isLockedPrivate = stats.isPrivate && grid.totalTiles === 0;
  const docCheck = evaluateDoctorCredentials(stats);
  const lastPost = activeAcc?.lastPostInfo?.[username] || profileLastPostCache.get(username) || null;
  const isWhitelistedPre = Array.isArray(activeAcc?.whitelist) && activeAcc.whitelist.includes(username);
  const followedAtTs = activeAcc?.followedAt?.[username] || null;
  const gridAltPre = grid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' ');
  const hasDmPre = Boolean(activeAcc?.lastDmAt?.[username]);
  const hasReasonPre = Boolean(activeAcc?.followReasons?.[username]);
  const curation = computeIntentionalFeedVerdict(stats, isFollower, isFollowing, lastPost, docCheck, isWhitelistedPre, gridAltPre, followedAtTs, grid, hasDmPre, hasReasonPre);
  if ((curation?.label?.startsWith('⚠ PR Risk') || curation?.label === '✂ Unfollow: One-Way Model') && isFollowing && !isWhitelistedPre && !activeAcc?.prFlags?.[username]) {
    safeStorageGet(STORAGE_KEY).then((res) => {
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return;
      acc.prFlags = acc.prFlags || {};
      acc.prFlags[username] = Date.now();
      acc.tags = acc.tags || {};
      if (!acc.tags[username]) acc.tags[username] = 'Unfollow';
      return chrome.storage.local.set({ [STORAGE_KEY]: cur });
    }).catch(() => {});
  }
  const followBackOdds = computeFollowBackOdds(stats, grid, lastPost, isFollower, isFollowing, docCheck, hasDmPre, activeAcc);

  const isOwnProfile = Boolean(
    document.querySelector('main header a[href*="/accounts/edit/"]')
    || /\bEdit profile\b/i.test(document.querySelector('main header')?.innerText || '')
  );
  const verdictEl = document.createElement('div');
  let verdictTone = '';
  let verdictText = '';
  const prCnt = Object.keys(activeAcc?.prFlags || {}).length;
  const unfollowTaggedCnt = Object.values(activeAcc?.tags || {}).filter((t) => t === 'Unfollow').length;
  const whitelistCnt = Array.isArray(activeAcc?.whitelist) ? activeAcc.whitelist.length : 0;
  const mutedCnt = Object.keys(activeAcc?.mutedProfiles || {}).length;
  const ownCohort = isOwnProfile ? computeFollowerCohortInsights(activeAcc) : null;
  if (isOwnProfile) {
    const latestSnapOwn = activeAcc?.snapshots?.length
      ? [...activeAcc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
      : null;
    const ownFollowingSet = new Set((latestSnapOwn?.following || []).map((u) => u.username));
    const inboundFanCount = (latestSnapOwn?.followers || []).filter((u) => !ownFollowingSet.has(u.username)).length;
    const followingPrCount = (latestSnapOwn?.following || []).filter((u) => knownPrRiskUsers.has(u.username)).length;
    const prSelfScore = Math.max(5, Math.min(99, Math.round(75 + Math.min(15, (stats.ratio || 1) * 10) + Math.min(5, whitelistCnt) - Math.min(35, followingPrCount * 8 + prCnt * 2) - Math.min(15, unfollowTaggedCnt))));
    const drift = window.__odysseyCore?.computeSnapshotDrift?.({
      headerFollowers: stats.followers,
      headerFollowing: stats.following,
      snapshotFollowers: (latestSnapOwn?.followers || []).length,
      snapshotFollowing: (latestSnapOwn?.following || []).length,
    });
    const driftPart = drift?.hasDrift
      ? ` · ⚠ Drift (${drift.followersDelta !== null && Math.abs(drift.followersDelta) >= 3 ? `${drift.followersDelta > 0 ? '+' : ''}${drift.followersDelta} fol` : ''}${drift.followersDelta !== null && Math.abs(drift.followersDelta) >= 3 && drift.followingDelta !== null && Math.abs(drift.followingDelta) >= 3 ? ' / ' : ''}${drift.followingDelta !== null && Math.abs(drift.followingDelta) >= 3 ? `${drift.followingDelta > 0 ? '+' : ''}${drift.followingDelta} fg` : ''})`
      : '';
    verdictTone = followingPrCount > 0 || prCnt > 0 || drift?.hasDrift ? 'warn' : 'good';
    verdictText = `👑 Authority & PR Audit: ${prSelfScore}/100 · ${followingPrCount} PR in Following · ${inboundFanCount} Inbound Fans · ${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : ''}${driftPart}`;

    // Continuous passive own-profile monitoring (serialized via background queue)
    const pinnedOwn = grid.tileEntries.filter((e) => e.isPinned).length;
    const reelsOwnPct = grid.totalTiles > 0 ? Math.round((grid.reels / grid.totalTiles) * 100) : null;
    const prevOwn = activeAcc?.ownMonitor || null;
    const ownChanged = !prevOwn
      || prevOwn.followers !== stats.followers
      || prevOwn.following !== stats.following
      || prevOwn.posts !== stats.posts
      || (Date.now() - (prevOwn.updatedAt || 0) > 10 * 60 * 1000);
    if (ownChanged && stats.followers !== null) {
      window.__odysseyCore?.sendStatePatch?.({
        platform: 'instagram',
        ownMonitor: {
          followers: stats.followers,
          following: stats.following,
          posts: stats.posts,
          ratio: stats.ratio,
          engagementRate: grid.engagementRate,
          medianER: grid.medianER,
          reelsPct: reelsOwnPct,
          pinnedCount: pinnedOwn,
        },
        lastMonitoredAt: Date.now(),
      }).catch(() => {});
    }
  } else if (isLockedPrivate) {
    verdictTone = intel.rec?.tone || '';
    verdictText = `🔒 Private profile · ${intel.rec?.reason || intel.archetype}`;
  } else if (curation?.tone === 'warn') {
    verdictTone = 'warn';
    const isManualPr = Boolean(activeAcc?.prFlags?.[username] && !isWhitelistedPre);
    verdictText = (isManualPr && !curation.label.startsWith('⚠ PR Risk'))
      ? `⚠ PR Risk · ${curation.label} · ${curation.reason}`
      : `${curation.label} · ${curation.reason}`;
  } else if (curation?.label?.startsWith('⚖ PR Review') || activeAcc?.prReviewFlags?.[username] || activeAcc?.tags?.[username] === 'PR Review') {
    verdictTone = 'warn';
    verdictText = curation?.label?.startsWith('⚖ PR Review')
      ? `${curation.label} · ${curation.reason}`
      : `⚖ PR Review · Flagged (${activeAcc?.prReviewFlags?.[username]?.source || 'Grid'})`;
  } else if (grid.engagementTier?.tone === 'warn') {
    verdictTone = 'warn';
    verdictText = `⚠ Low Engagement: ${formatCompactCount(stats.followers)} followers vs ${formatCompactCount(grid.avgLikes)} avg likes${grid.spikeDriven ? ' · Spike-driven' : ''}`;
  } else if (grid.engagementTier?.tone === 'good') {
    if (grid.sampledLikesCount >= 3) {
      verdictTone = 'good';
      const erHeadline = (grid.spikeDriven && grid.medianER !== null)
        ? `~${grid.medianER.toFixed(1)}% typical ER (Spike-driven)`
        : `${grid.engagementRate.toFixed(1)}% ER · Consistent`;
      verdictText = `✅ Strong Creator: ${erHeadline} · ${intel.archetype}`;
    } else {
      verdictText = `📊 Partial Sample (${grid.sampledLikesCount} post${grid.sampledLikesCount === 1 ? '' : 's'}) · Click Rescan for full ER`;
    }
  } else {
    verdictText = `${intel.archetype} · ${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x ratio` : 'Profile Intel'}${stats.collabSignals ? ' · Collab open' : ''}`;
  }
  const odyPrefs = cachedState?.odysseyPrefs || {};
  if (odyPrefs.jargonFree !== false && window.__odysseyCore?.stripJargon) {
    verdictText = window.__odysseyCore.stripJargon(verdictText);
  }
  verdictEl.className = `ig-insights-intel-verdict${verdictTone ? ` ${verdictTone}` : ''}`;
  verdictEl.textContent = verdictText;
  card.appendChild(verdictEl);

  if (!isOwnProfile && odyPrefs.signalFirewall !== false && window.__odysseyCore?.evaluateSignalValue) {
    const sigRes = window.__odysseyCore.evaluateSignalValue({
      username,
      bioText: `${stats.bioText || ''} ${document.querySelector('main header')?.innerText || ''}`,
      externalLinks: stats.externalLinks || [],
      allowlist: [...(activeAcc?.whitelist || []), ...(odyPrefs.signalAllowlist || [])],
      blocklist: odyPrefs.signalBlocklist || [],
      cachedVerdict: cachedState?.signalCache?.[username] || null,
      offNicheFilter: Boolean(odyPrefs.offNicheFilter),
      nicheKeywords: odyPrefs.nicheKeywords || [],
    });
    const applyProfileSignalVeil = (verdictObj) => {
      if (!verdictObj?.blocked || card.querySelector('.odyssey-signal-veil')) return;
      const veil = document.createElement('div');
      veil.className = 'odyssey-signal-veil';
      const msg = document.createElement('span');
      const persona = odyPrefs.truthPersona || 'eddie';
      const truthLine = window.__odysseyCore?.deliverBrutalTruth?.('celebrity_noise', persona, { handle: username }) || verdictObj.reason;
      msg.textContent = `🛡 ${truthLine}`;
      const acts = document.createElement('div');
      acts.style.cssText = 'display:flex;gap:6px;flex-shrink:0;';
      const showBtn = document.createElement('button');
      showBtn.type = 'button';
      showBtn.className = 'odyssey-tactical-btn';
      showBtn.textContent = 'Show';
      const allowBtn = document.createElement('button');
      allowBtn.type = 'button';
      allowBtn.className = 'odyssey-tactical-btn';
      allowBtn.textContent = 'Allowlist';
      const gridRoot = document.querySelector('main article') || document.querySelector('main div[role="tablist"]')?.parentElement?.nextElementSibling;
      if (gridRoot && !sessionStorage.getItem(`odyssey_sig_allow_${username}`)) {
        gridRoot.style.filter = 'blur(18px) grayscale(1)';
        gridRoot.style.opacity = '0.18';
      }
      showBtn.addEventListener('click', () => {
        sessionStorage.setItem(`odyssey_sig_allow_${username}`, '1');
        if (gridRoot) { gridRoot.style.filter = ''; gridRoot.style.opacity = ''; }
        veil.remove();
      });
      allowBtn.addEventListener('click', async () => {
        const nextAllow = Array.from(new Set([...(odyPrefs.signalAllowlist || []), username]));
        await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { signalAllowlist: nextAllow } });
        if (gridRoot) { gridRoot.style.filter = ''; gridRoot.style.opacity = ''; }
        veil.remove();
        showInsightsToast(`✓ Allowlisted @${username}`);
      });
      acts.append(showBtn, allowBtn);
      veil.append(msg, acts);
      card.prepend(veil);
    };
    if (sigRes.blocked) {
      applyProfileSignalVeil(sigRes);
    } else if ((odyPrefs.tmdbApiKey || odyPrefs.customDirectoryUrl) && !cachedState?.signalCache?.[username]) {
      window.__odysseyCore?.safeSendMessage?.({
        type: 'ODYSSEY_CHECK_SIGNAL',
        query: username,
        displayName: stats.displayName || username,
      })?.then((resp) => {
        if (resp?.ok && resp.verdict?.blocked) applyProfileSignalVeil(resp.verdict);
      })?.catch?.(() => {});
    }
  }

  const tabBar = document.createElement('div');
  tabBar.className = 'ig-insights-intel-tabs';
  const tabDefs = [
    ['overview', 'Overview'],
    ['brand', 'Brand / Deals'],
    ['social', 'Social / Vibe'],
  ];
  const tabBtns = [];

  const gridBox = document.createElement('div');
  gridBox.className = 'ig-insights-intel-grid';

  const addMetric = (label, value, tone = '', tab = 'overview', tooltip = '') => {
    const item = document.createElement('div');
    item.className = 'ig-insights-intel-metric';
    item.dataset.tab = tab;
    if (tooltip) item.title = tooltip;
    const k = document.createElement('span');
    k.className = 'ig-insights-intel-k';
    k.textContent = label;
    const v = document.createElement('span');
    v.className = `ig-insights-intel-v${tone ? ` ${tone}` : ''}`;
    if (value instanceof Node) {
      v.appendChild(value);
    } else {
      v.textContent = value;
    }
    item.append(k, v);
    gridBox.appendChild(item);
  };

  if (isOwnProfile) {
    const latestSnapOwn = activeAcc?.snapshots?.length
      ? [...activeAcc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
      : null;
    const ownFollowingSet = new Set((latestSnapOwn?.following || []).map((u) => u.username));
    const inboundFanCount = (latestSnapOwn?.followers || []).filter((u) => !ownFollowingSet.has(u.username)).length;
    const followingPrCount = (latestSnapOwn?.following || []).filter((u) => knownPrRiskUsers.has(u.username)).length;
    const pinnedCount = grid.tileEntries.filter((e) => e.isPinned).length;
    addMetric('Following Hygiene', followingPrCount === 0 ? '✓ 0 PR Risk' : `⚠ ${followingPrCount} PR Risk`, followingPrCount === 0 ? 'good' : 'warn', 'overview', 'PR Risk accounts currently in your public Following list');
    addMetric('Inbound Fans', `${inboundFanCount} following you`, inboundFanCount > 0 ? 'good' : '', 'overview', 'Accounts following you that you do not follow back');
    addMetric('Pinned 3 Pillars', `${pinnedCount}/3 pinned`, pinnedCount >= 3 ? 'good' : '', 'overview', 'Pin your top 3 status, craft, and portrait posts');
  }

  if (isLockedPrivate) {
    addMetric('Privacy', '🔒 Private Account');
    addMetric('Posts', stats.posts !== null ? formatCompactCount(stats.posts) : '—');
    addMetric(
      'Follower Ratio',
      stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—',
      stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500 ? 'warn' : ''
    );
    const displayArchetype = (intel.archetype === 'Brand / Business' && (curation?.tone === 'warn' || curation?.label?.startsWith('⚖ PR Review')))
      ? 'Personal Glamour'
      : intel.archetype;
    addMetric('Archetype', displayArchetype);
    addMetric('Request Outlook', intel.rec?.label || '—', intel.rec?.tone || '');
    addMetric('Mutuals', stats.hasMutuals ? '✓ Shared mutuals' : 'None visible', stats.hasMutuals ? 'good' : '');
  } else {
    addMetric(
      'Engagement',
      (grid.spikeDriven && grid.medianER !== null)
        ? `~${grid.medianER.toFixed(1)}% typical (mean ${grid.engagementRate.toFixed(1)}%)`
        : grid.engagementTier
          ? grid.engagementTier.label
          : grid.hiddenLikes
            ? '🙈 Hidden Likes'
            : 'Hover post to sample',
      (grid.spikeDriven && grid.medianER !== null && grid.medianER < 1) ? 'warn' : (grid.engagementTier?.tone || '')
    );
    const clPct = (grid.avgLikes && grid.avgLikes > 0 && grid.avgComments !== null)
      ? (grid.avgComments / grid.avgLikes) * 100
      : null;
    const clNote = clPct !== null ? ` · ${clPct.toFixed(1)}% C/L` : '';
    const clTone = clPct !== null ? (clPct >= 3 ? 'good' : clPct < 0.8 && grid.avgLikes >= 300 ? 'warn' : '') : '';
    addMetric(
      (grid.spikeDriven && grid.medianLikes !== null) ? 'Typical Likes / Comments' : 'Avg Likes / Comments',
      (grid.spikeDriven && grid.medianLikes !== null)
        ? `${formatCompactCount(grid.medianLikes)} / ${formatCompactCount(grid.avgComments ?? 0)} (mean ${formatCompactCount(grid.avgLikes)})${clNote}`
        : grid.avgLikes !== null
          ? `${formatCompactCount(grid.avgLikes)} / ${formatCompactCount(grid.avgComments ?? 0)}${clNote}`
          : '—',
      clTone,
      'overview',
      clPct !== null ? `Comment-to-Like depth: ${clPct.toFixed(1)}% (>=3% = engaged community)` : ''
    );
    if (grid.pinnedER !== null && grid.recentER !== null) {
      const pinSkew = grid.recentER > 0 && grid.pinnedER / grid.recentER >= 1.5;
      addMetric(
        'Pinned vs Recent',
        `📌 ${grid.pinnedER.toFixed(1)}% vs ${grid.recentER.toFixed(1)}%`,
        pinSkew ? 'warn' : 'good',
        'overview',
        'Average ER on pinned posts vs unpinned recent posts'
      );
    }
    addMetric(
      'Follower Ratio',
      stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—',
      stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500 ? 'warn' : ''
    );
    const displayArchetype = (intel.archetype === 'Brand / Business' && (curation?.tone === 'warn' || curation?.label?.startsWith('⚖ PR Review')))
      ? 'Personal Glamour'
      : intel.archetype;
    addMetric('Archetype', displayArchetype);

    if (grid.totalTiles > 0) {
      const rPct = Math.round((grid.reels / grid.totalTiles) * 100);
      const cPct = Math.round((grid.carousels / grid.totalTiles) * 100);
      const pPct = Math.max(0, 100 - rPct - cPct);
      const mixWrap = document.createElement('div');
      const mixBar = document.createElement('div');
      mixBar.className = 'ig-insights-mix-bar';
      for (const [cls, pct] of [['reels', rPct], ['car', cPct], ['img', pPct]]) {
        if (pct <= 0) continue;
        const seg = document.createElement('span');
        seg.className = `ig-insights-mix-seg ${cls}`;
        seg.style.width = `${pct}%`;
        mixBar.appendChild(seg);
      }
      const mixLegend = document.createElement('span');
      mixLegend.className = 'ig-insights-mix-legend';
      mixLegend.textContent = `R ${rPct}% · C ${cPct}% · I ${pPct}%`;
      mixWrap.append(mixBar, mixLegend);
      addMetric('Content Mix', mixWrap, '', 'overview', `${rPct}% Reels · ${cPct}% Carousels · ${pPct}% Images`);
    }

    addMetric(
      'Consistency',
      grid.sampledLikesCount >= 3
        ? (grid.spikeDriven ? '⚡ Spike-Driven' : '✓ Consistent')
        : 'Need ≥3 posts',
      grid.spikeDriven ? 'warn' : grid.sampledLikesCount >= 3 ? 'good' : ''
    );

    const roiParts = [];
    if (grid.formatRoi?.reelsER !== null) roiParts.push(`Reels ${grid.formatRoi.reelsER.toFixed(1)}%`);
    if (grid.formatRoi?.carouselsER !== null) roiParts.push(`Car ${grid.formatRoi.carouselsER.toFixed(1)}%`);
    if (grid.formatRoi?.photosER !== null) roiParts.push(`Img ${grid.formatRoi.photosER.toFixed(1)}%`);
    if (roiParts.length > 0) {
      addMetric('Format ROI', roiParts.join(' · '), '', 'brand');
      const rankedFormats = [
        ['Reels', grid.formatRoi?.reelsER],
        ['Carousels', grid.formatRoi?.carouselsER],
        ['Photos', grid.formatRoi?.photosER],
      ].filter(([, v]) => v !== null && v > 0).sort((a, b) => b[1] - a[1]);
      if (rankedFormats.length >= 2) {
        const [winName, winVal] = rankedFormats[0];
        const [lowName, lowVal] = rankedFormats[rankedFormats.length - 1];
        const mult = (winVal / lowVal).toFixed(1);
        if (Number(mult) >= 1.2) {
          addMetric('Format Winner', `🏆 ${winName} (${mult}x vs ${lowName})`, 'good', 'brand');
        }
      }
    }

    // Brand Collab Audit: Creator Trust Score & Fair Post Value
    let trust = 70;
    if (grid.engagementRate !== null) {
      if (grid.engagementRate >= 4) trust += 20;
      else if (grid.engagementRate >= 1) trust += 10;
      else if (grid.engagementRate < 0.5) trust -= 35;
    }
    if (grid.spikeDriven) trust -= 15;
    if (stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500) trust -= 25;
    if (stats.email || stats.collabSignals) trust += 5;
    trust = Math.max(5, Math.min(99, trust));
    addMetric('Brand Trust', `${trust}/100`, trust >= 75 ? 'good' : trust < 45 ? 'warn' : '', 'brand');

    // HypeAuditor-style Audience Authenticity Score (0-100)
    const commentDepthVal = (grid.avgComments !== null && grid.avgLikes) ? (grid.avgComments / Math.max(1, grid.avgLikes)) * 100 : 0;
    let authScore = 78;
    if (grid.spikeDriven) authScore -= 18;
    else if (grid.engagementRate !== null && grid.engagementRate > 0) authScore += 8;
    if (commentDepthVal >= 2.5) authScore += 10;
    else if (commentDepthVal > 0 && commentDepthVal < 0.6) authScore -= 14;
    if (stats.ratio !== null && stats.ratio < 0.35 && (stats.following || 0) > 1500) authScore -= 16;
    else authScore += 4;
    authScore = Math.max(10, Math.min(99, Math.round(authScore)));
    const authTier = authScore >= 85 ? 'Organic' : authScore >= 65 ? 'Healthy' : 'Review';
    addMetric('Audience Auth', `${authScore}/100 (${authTier})`, authScore >= 85 ? 'good' : authScore < 65 ? 'warn' : '', 'brand');

    if (grid.avgLikes !== null) {
      const rateBaseLikes = (grid.spikeDriven && grid.medianLikes !== null) ? grid.medianLikes : grid.avgLikes;
      const bioLower = (stats.bioText || '').toLowerCase();
      const nicheMult = /\b(finance|invest|crypto|saas|tech|ai|business|startup|real estate|doctor|ca|law)\b/i.test(bioLower)
        ? 1.8
        : /\b(beauty|skincare|makeup|fitness|nutrition|fashion|coach)\b/i.test(bioLower)
          ? 1.3
          : 1.0;
      const lowRate = Math.max(15, Math.round(rateBaseLikes * 0.08 * nicheMult));
      const highRate = Math.max(lowRate + 20, Math.round(rateBaseLikes * 0.18 * nicheMult));
      const typNote = grid.spikeDriven && grid.medianLikes !== null ? 'typical · ' : '';
      const curCode = ['USD', 'INR', 'EUR', 'GBP'].includes(currentPrefs.currency) ? currentPrefs.currency : 'USD';
      const curSym = curCode === 'EUR' ? '€' : curCode === 'GBP' ? '£' : curCode === 'INR' ? '₹' : '$';
      const curMult = curCode === 'INR' ? 84 : curCode === 'EUR' ? 0.92 : curCode === 'GBP' ? 0.79 : 1;
      addMetric('Est. Post Value', `${curSym}${formatCompactCount(Math.round(lowRate * curMult))}–${curSym}${formatCompactCount(Math.round(highRate * curMult))}${(typNote || nicheMult > 1) ? ` (${typNote}${nicheMult}x)` : ''}`, '', 'brand');

      if (curCode === 'INR') {
        const inrLow = Math.max(1500, Math.round((rateBaseLikes * 6.5 * nicheMult) / 500) * 500);
        const inrHigh = Math.max(inrLow + 1500, Math.round((rateBaseLikes * 14 * nicheMult) / 500) * 500);
        const adRights = Math.round(inrHigh * 1.5);
        const rateLabel = grid.reels === 0
          ? (grid.carousels > grid.photos ? 'INR Carousel Rate' : 'INR Post Rate')
          : 'INR Reel Rate';
        addMetric(rateLabel, `₹${formatCompactCount(inrLow)}–₹${formatCompactCount(inrHigh)} (Ad: ₹${formatCompactCount(adRights)})`, '', 'brand');
      }
    }

    if (grid.engagementRate !== null && grid.engagementRate >= 10 && !stats.email && stats.externalLinks.length === 0 && grid.reels === 0) {
      addMetric('Brand Fit', 'Visual/Aesthetic — test affiliate first', 'warn', 'brand');
    }

    const cq = activeAcc?.commentQuality?.[username] || profileCommentQuality.get(username);
    if (cq) {
      addMetric('Comment Quality', `${cq.realPct}% Real · ${cq.leadCount} Leads`, cq.realPct >= 55 ? 'good' : 'warn', 'brand');
    }

    if (grid.momentum) {
      const recentLikes = grid.tileEntries.filter((e) => !e.isPinned && e.likes !== null).slice(0, 10).map((e) => e.likes).reverse();
      if (recentLikes.length >= 3) {
        const maxSpark = Math.max(...recentLikes, 1);
        const mWrap = document.createElement('span');
        mWrap.className = 'ig-insights-momentum-row';
        const mText = document.createElement('span');
        mText.textContent = grid.momentum.label;
        const spark = document.createElement('span');
        spark.className = 'ig-insights-sparkline';
        for (const lk of recentLikes) {
          const barEl = document.createElement('span');
          barEl.className = `ig-insights-spark-bar${grid.avgLikes && lk >= grid.avgLikes ? ' high' : ''}`;
          barEl.style.height = `${Math.max(3, Math.round((lk / maxSpark) * 13))}px`;
          spark.appendChild(barEl);
        }
        mWrap.append(mText, spark);
        addMetric('Momentum', mWrap, grid.momentum.tone, 'overview', 'Recent posts trend (oldest → newest)');
      } else {
        addMetric('Momentum', grid.momentum.label, grid.momentum.tone);
      }
    }
    if (grid.comebackTip) {
      addMetric('Comeback Fix', grid.comebackTip);
    } else if (grid.totalTiles >= 6 && grid.reels === 0) {
      addMetric('Discovery Tip', '0% Reels — add Reels for non-follower reach');
    }
    if (grid.adPostCount >= 3) {
      addMetric('Ad Density', `⚠ High (${grid.adPostCount} ads)`, 'warn', 'brand');
    }
  }

  const retention = computeSnapshotRetention(username, activeAcc?.snapshots);
  if (retention) {
    addMetric('Retention', retention.label, retention.tone);
  }
  const followingSince = isFollowing ? computeFollowingSince(username, activeAcc?.snapshots) : null;
  const followReason = activeAcc?.followReasons?.[username] || '';
  if (followingSince || followReason) {
    const parts = [];
    if (followingSince) parts.push(followingSince.label);
    if (followReason) parts.push(followReason);
    const exactFollowedTs = activeAcc?.followedAt?.[username] || null;
    const exactDateTip = exactFollowedTs ? `Exact: ${new Date(exactFollowedTs).toLocaleString()}` : 'First seen in your Following snapshots';
    addMetric('Following Since', parts.join(' · '), followReason ? 'good' : '', 'overview', followReason ? `Follow reason: ${followReason} · ${exactDateTip}` : exactDateTip);

    const warmSignal = stats.hasMutuals ? 'Shared Mutuals (Warm)' : (activeAcc?.dossiers?.[username]?.schoolWork ? `Local: ${activeAcc.dossiers[username].schoolWork}` : 'Cold (Meet IRL first)');
    addMetric('Warm Circle', warmSignal, stats.hasMutuals ? 'good' : '', 'social');
  }

  // Topic & Niche Keywords Extractor
  const altTexts = grid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' ');
  const cleanUserAlpha = username.replace(/[^a-z]/g, '');
  const displayTokens = (stats.displayName || '').toLowerCase().match(/[a-z]{3,20}/g) || [];
  const stopWords = new Set(['photo', 'image', 'shared', 'with', 'from', 'that', 'this', 'your', 'have', 'more', 'about', 'there', 'their', 'which', 'would', 'when', 'what', 'been', 'will', 'into', 'just', 'like', 'some', 'people', 'text', 'says', 'person', 'standing', 'smiling', 'wearing', 'indoors', 'outdoors', 'instagram', 'facebook', 'youtube', 'threads', 'twitter', 'linkedin', 'linktr', 'whatsapp', 'gmail', 'https', 'http', 'note', 'notes', 'post', 'posts', 'reel', 'reels', 'followers', 'following', 'trending', 'tagging', 'message', 'shoots', 'model', 'video', 'audio', 'sent', 'follow', 'back', 'crying', 'worst', 'devil', 'explore', 'viral', 'foryou', 'foryoupage', 'instagood', 'instadaily', 'reelsindia', username, cleanUserAlpha, ...displayTokens]);
  const topicCounts = new Map();
  for (const rawW of `${stats.bioText || ''} ${altTexts}`.toLowerCase().match(/[a-z]{4,18}/g) || []) {
    if (stopWords.has(rawW) || /^fyp/.test(rawW) || /(.)\1{3,}/.test(rawW) || (cleanUserAlpha.length >= 4 && cleanUserAlpha.includes(rawW))) continue;
    topicCounts.set(rawW, (topicCounts.get(rawW) || 0) + 1);
  }
  const topTopics = Array.from(topicCounts.entries())
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([w]) => w);
  if (topTopics.length > 0) {
    addMetric('Top Topics', topTopics.join(' · '));
  }

  let creatorPot = null;
  if (!isLockedPrivate) {
    creatorPot = computeCreatorPotential(stats, grid, lastPost, docCheck, topTopics, altTexts);
    addMetric(
      'Creator Potential',
      creatorPot.label,
      creatorPot.tone,
      'brand',
      `Psych ${creatorPot.psych}/20 · Behav ${creatorPot.behav}/20 · Setup ${creatorPot.setup}/20 · Qual ${creatorPot.qual}/20 · Script ${creatorPot.script}/20`
    );
    addMetric('5-Pillar Split (/20)', creatorPot.splitText, '', 'brand', 'Psychology · Behaviour · Setup · Quality · Scripting');
    addMetric('#1 Growth Unlock', creatorPot.unlock, '', 'brand');
    const bmPot = cachedState?.benchmarkProfile?.potential;
    if (bmPot && cachedState?.benchmarkProfile?.username !== username) {
      const diff = creatorPot.score - bmPot.score;
      const gaps = [
        ['Psych', creatorPot.psych - bmPot.psych],
        ['Behav', creatorPot.behav - bmPot.behav],
        ['Setup', creatorPot.setup - bmPot.setup],
        ['Qual', creatorPot.qual - bmPot.qual],
        ['Script', creatorPot.script - bmPot.script],
      ].sort((a, b) => a[1] - b[1]);
      addMetric(
        `vs @${cachedState.benchmarkProfile.username}`,
        `${diff >= 0 ? `+${diff}` : diff} pts (${gaps[0][0]} ${gaps[0][1] >= 0 ? `+${gaps[0][1]}` : gaps[0][1]})`,
        diff >= 0 ? 'good' : 'warn',
        'brand'
      );
    }
  }

  const vibeSignals = extractDatingVibeSignals(stats, grid, isFollower, isFollowing, topTopics);
  if (vibeSignals.vibes.length > 0) {
    const vibeList = document.createElement('div');
    vibeList.className = 'ig-insights-vibe-list';
    for (const vTag of vibeSignals.vibes) {
      const pill = document.createElement('span');
      pill.className = 'ig-insights-vibe-pill';
      pill.textContent = vTag;
      vibeList.appendChild(pill);
    }
    addMetric('Vibe Tags', vibeList, '', 'social');
  }
  addMetric('Reply Odds', vibeSignals.replyOdds, vibeSignals.replyTone, 'social');
  addMetric('Follow-Back Odds', followBackOdds.label, followBackOdds.tone, 'social', followBackOdds.warmUpTip || '');
  if (!isFollower) {
    addMetric('Follow-Back Odds', followBackOdds.label, followBackOdds.tone, 'overview', followBackOdds.warmUpTip || '');
  }
  if (followBackOdds.warmUpTip) {
    addMetric('Warm-Up Tip', followBackOdds.warmUpTip, '', 'social');
  }
  const lastDmTs = activeAcc?.lastDmAt?.[username] || null;
  if (lastDmTs) {
    const dmDays = Math.max(0, Math.floor((Date.now() - lastDmTs) / 86400000));
    addMetric('Last DM', dmDays === 0 ? '💬 Today' : `💬 ${dmDays}d ago`, dmDays <= 14 ? 'good' : '', 'social');
  } else if (isFollowing && !isFollower && !followReason && !isWhitelistedPre) {
    addMetric('Memory / DMs', '👻 Forgotten (0 DMs · No Why)', 'warn', 'overview', 'No saved Why? reason and 0 DMs in your local history.');
  }

  const regionalLabel = extractRegionalSignals(stats, altTexts);
  if (regionalLabel) {
    addMetric('Region / Lang', regionalLabel, '', 'overview');
  }

  const bioClues = extractPublicBioClues(stats);
  if (bioClues.education) addMetric('Education', `🎓 ${bioClues.education}`, '', 'social');
  if (bioClues.ageHint) addMetric('Age / Zodiac', bioClues.ageHint, '', 'social');
  if (bioClues.managedBy) {
    addMetric('Account Mgr', `👤 ${bioClues.managedBy}`, 'warn', 'overview', 'Bio states this account is managed by another handle');
    addMetric('Account Mgr', `👤 ${bioClues.managedBy}`, 'warn', 'social');
  }
  if (bioClues.bioStatus) addMetric('Bio Status', bioClues.bioStatus, '', 'social');

  const dossier = activeAcc?.dossiers?.[username] || null;
  if (dossier) {
    if (dossier.schoolWork) addMetric('College / Work', `🎓 ${dossier.schoolWork}`, 'good', 'social');
    if (dossier.birthday) addMetric('Birthday / Age', `🎂 ${dossier.birthday}`, '', 'social');
    if (dossier.relationship) addMetric('Status (Saved)', dossier.relationship, '', 'social');
    if (dossier.likesDislikes) addMetric('Likes / Dislikes', dossier.likesDislikes, '', 'social');
  }

  const localDocStatus = activeAcc?.verifiedDocs?.[username] || '';
  if (docCheck) {
    const docVal = localDocStatus === 'verified'
      ? '✓ Authenticated Dr (Local)'
      : localDocStatus === 'suspect'
        ? '⚠ Marked Suspect'
        : docCheck.label;
    const docTone = localDocStatus === 'verified' ? 'good' : localDocStatus === 'suspect' ? 'warn' : docCheck.tone;
    addMetric('Medical Creds', docVal, docTone, 'social');
  }

  if (lastPost && Number.isFinite(lastPost.daysSincePost)) {
    const d = lastPost.daysSincePost;
    if (d >= 365) {
      addMetric('Last Post', `🕸 ${Math.floor(d / 30)}mo ago (>1yr)`, 'warn');
    } else if (d >= 90) {
      addMetric('Last Post', `⏸ ${Math.floor(d / 30)}mo ago`, 'warn');
    } else {
      addMetric('Last Post', `${d}d ago`, 'good');
    }
  }

  if (curation) {
    const cPill = document.createElement('span');
    cPill.className = `ig-insights-status-pill${curation.tone ? ` ${curation.tone}` : ''}`;
    cPill.textContent = curation.label.replace(/\s*\([^)]+\)/, '');
    addMetric('Feed Curation', cPill, curation.tone, 'overview', `${curation.label} — ${curation.reason}`);
  }
  const prReasonObj = !isWhitelistedPre ? detectPrRiskSignals(stats, gridAltPre, grid) : null;
  if (prReasonObj?.isPrRisk || prReasonObj?.isPrReview) {
    addMetric('PR Trigger', prReasonObj.reason, 'warn', 'overview');
  }
  if (isOwnProfile) {
    addMetric('Circle Hygiene', `${whitelistCnt} Safe · ${mutedCnt} Muted · ${unfollowTaggedCnt} Cut`, prCnt > 0 ? 'warn' : 'good', 'overview', 'Your local Following-list hygiene');
    if (ownCohort) {
      addMetric('Follower DNA', `Back ${ownCohort.avgRatioBack}x vs Cut ${ownCohort.avgRatioNotBack}x (${ownCohort.followBackRate}%)`, ownCohort.followBackRate >= 50 ? 'good' : '', 'overview', `Based on ${ownCohort.totalSampled} visited profiles in your Following/Followers`);
    }
    if (cachedState?.paPrefs?.autoShowOwnProfilePa !== false) {
      const paTip = prCnt > 0 || unfollowTaggedCnt > 0
        ? `🛡 Clean ${prCnt + unfollowTaggedCnt} flagged/PR follow(s) to lift ratio`
        : grid.totalTiles > 0 && (grid.reels / grid.totalTiles) < 0.25
          ? '🚀 Ship a 3-sec hook Reel to boost non-follower reach'
          : '🚀 Reply to early comments & new followers within 24h';
      addMetric('🎩 Personal PA', paTip, prCnt > 0 ? 'warn' : 'good', 'overview', 'Open Personal PA Briefing in Dashboard for full PR & Growth plan');
    }
  }

  card.appendChild(tabBar);
  card.appendChild(gridBox);

  // Quick-Extractor & Delta Row
  const chipsRow = document.createElement('div');
  chipsRow.className = 'ig-insights-intel-chips';

  if (stats.email) {
    const emailBtn = document.createElement('button');
    emailBtn.type = 'button';
    emailBtn.className = 'ig-insights-intel-chip';
    emailBtn.textContent = `✉ ${stats.email}`;
    emailBtn.title = 'Copy email from bio';
    emailBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(stats.email);
        emailBtn.textContent = '✓ Email copied';
        setTimeout(() => { emailBtn.textContent = `✉ ${stats.email}`; }, 1200);
      } catch {}
    });
    chipsRow.appendChild(emailBtn);
  }

  for (const mention of (stats.bioMentions || []).slice(0, 3)) {
    const mLink = document.createElement('a');
    mLink.className = 'ig-insights-intel-chip';
    mLink.href = `https://www.instagram.com/${encodeURIComponent(mention)}/`;
    mLink.textContent = `@${mention}`;
    mLink.title = 'Open mentioned profile';
    chipsRow.appendChild(mLink);
  }

  for (const link of stats.externalLinks.slice(0, 2)) {
    const a = document.createElement('a');
    a.className = 'ig-insights-intel-chip';
    a.href = link.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `🔗 ${link.domain}`;
    chipsRow.appendChild(a);
  }

  if (stats.collabSignals) {
    const sig = document.createElement('span');
    sig.className = 'ig-insights-intel-chip';
    sig.textContent = '💼 Collab/DM open';
    chipsRow.appendChild(sig);
  }

  const briefBtn = document.createElement('button');
  briefBtn.type = 'button';
  briefBtn.className = 'ig-insights-intel-chip';
  briefBtn.textContent = '📋 Copy Brief';
  briefBtn.title = 'Copy Slack/Notion-ready creator brief';
  briefBtn.addEventListener('click', async () => {
    const lines = [
      `Creator: @${username} (https://www.instagram.com/${username}/)`,
      `Followers: ${formatCompactCount(stats.followers)} | Ratio: ${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—'} | Archetype: ${intel.archetype}`,
      `Engagement: ${grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}% ER` : 'Not sampled'} | Avg Likes: ${formatCompactCount(grid.avgLikes)}`,
      `Email: ${stats.email || 'None in bio'} | Links: ${stats.externalLinks.map((l) => l.domain).join(', ') || 'None'}`,
      `Verdict: ${verdictText}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      briefBtn.textContent = '✓ Brief copied';
      setTimeout(() => { briefBtn.textContent = '📋 Copy Brief'; }, 1200);
    } catch {}
  });
  chipsRow.appendChild(briefBtn);

  const cardBtn = document.createElement('button');
  cardBtn.type = 'button';
  cardBtn.className = 'ig-insights-intel-chip';
  cardBtn.textContent = '🖼 Export Card';
  cardBtn.title = 'Download PNG Brand Audit Report Card';
  cardBtn.addEventListener('click', () => {
    const c = document.createElement('canvas');
    c.width = 760;
    c.height = 380;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, c.width - 32, c.height - 32);

    ctx.fillStyle = '#3dd6b5';
    ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('IG INSIGHTS · BRAND AUDIT REPORT CARD', 40, 56);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`@${username}`, 40, 96);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(verdictText.slice(0, 80), 40, 128);

    const cardBaseLikes = (grid.spikeDriven && grid.medianLikes !== null) ? grid.medianLikes : grid.avgLikes;
    const cardErVal = (grid.spikeDriven && grid.medianER !== null) ? grid.medianER : grid.engagementRate;
    const kpis = [
      ['FOLLOWERS', formatCompactCount(stats.followers)],
      ['ENG. RATE', cardErVal !== null ? `${cardErVal.toFixed(2)}%${grid.spikeDriven ? ' (typ)' : ''}` : '—'],
      ['TYPICAL LIKES', formatCompactCount(cardBaseLikes)],
      ['RATIO', stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—'],
      ['INR RATE', cardBaseLikes !== null ? `₹${formatCompactCount(Math.max(1500, Math.round((cardBaseLikes * 6.5) / 500) * 500))}–₹${formatCompactCount(Math.max(3000, Math.round((cardBaseLikes * 14) / 500) * 500))}` : '—'],
      ['ARCHETYPE', intel.archetype],
    ];
    kpis.forEach(([label, val], i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 40 + col * 235;
      const y = 185 + row * 78;
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(String(val), x, y + 28);
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`Generated ${new Date().toLocaleDateString()} · IG Insights`, 40, 344);

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `ig-audit-${username}.png`;
    a.click();
  });
  chipsRow.appendChild(cardBtn);

  // India Creator Deal & Net-30 Invoice Tracker
  const existingDeal = activeAcc?.creatorDeals?.[username] || null;
  const dealBtn = document.createElement('button');
  dealBtn.type = 'button';
  const isOverdue = Boolean(existingDeal && !existingDeal.paid && existingDeal.dueAt < Date.now());
  dealBtn.className = `ig-insights-intel-chip${existingDeal ? (existingDeal.paid ? ' good' : isOverdue ? ' warn' : '') : ''}`;
  if (!existingDeal) {
    dealBtn.textContent = '₹ Log Deal';
  } else if (existingDeal.paid) {
    dealBtn.textContent = `✓ Paid ₹${formatCompactCount(existingDeal.amount)}`;
  } else {
    const daysLeft = Math.ceil((existingDeal.dueAt - Date.now()) / 86400000);
    dealBtn.textContent = daysLeft < 0
      ? `🔴 Overdue ${Math.abs(daysLeft)}d (₹${formatCompactCount(existingDeal.amount)})`
      : `₹${formatCompactCount(existingDeal.amount)} · Due ${daysLeft}d`;
  }
  dealBtn.addEventListener('click', () => {
    const curDeal = activeAcc?.creatorDeals?.[username] || null;
    const curDueDays = curDeal ? Math.max(1, Math.round((curDeal.dueAt - Date.now()) / 86400000)) : 30;
    openInlineModal({
      title: `Deal & Invoice Tracker — @${username}`,
      fields: [
        { key: 'amount', label: 'Deal Amount (₹)', type: 'number', value: curDeal ? String(curDeal.amount) : '10000' },
        { key: 'days', label: 'Net Due (days from today)', type: 'number', value: String(curDueDays) },
        { key: 'paid', label: 'Status ("paid" or "pending")', type: 'text', value: curDeal?.paid ? 'paid' : 'pending' },
      ],
      onSave: async (vals) => {
        const amt = parseInt(String(vals.amount || '').replace(/[^\d]/g, ''), 10);
        const days = parseInt(String(vals.days || '30').replace(/[^\d-]/g, ''), 10);
        if (!Number.isFinite(amt) || amt <= 0) return;
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], creatorDeals: {} }], activeAccountId: 'default' };
        const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
        const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
        if (!acc) return;
        acc.creatorDeals = acc.creatorDeals || {};
        acc.creatorDeals[username] = {
          amount: amt,
          dueAt: Date.now() + (Number.isFinite(days) ? days : 30) * 86400000,
          paid: /^paid$/i.test(String(vals.paid || '').trim()),
          createdAt: curDeal?.createdAt || Date.now(),
        };
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      },
      onDelete: curDeal ? async () => {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (acc?.creatorDeals?.[username]) {
          delete acc.creatorDeals[username];
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        }
      } : null,
    });
  });
  chipsRow.appendChild(dealBtn);

  // Hinge/Bumble-style Icebreakers & 24h Match Timer
  if (vibeSignals.icebreakers.length > 0) {
    const iceBtn = document.createElement('button');
    iceBtn.type = 'button';
    iceBtn.className = 'ig-insights-intel-chip';
    iceBtn.textContent = '💌 Copy Icebreaker';
    iceBtn.title = vibeSignals.icebreakers[0];
    let iceIdx = 0;
    iceBtn.addEventListener('click', async () => {
      const msg = vibeSignals.icebreakers[iceIdx % vibeSignals.icebreakers.length];
      iceIdx += 1;
      try {
        await navigator.clipboard.writeText(msg);
        iceBtn.textContent = `✓ Copied (${iceIdx}/${vibeSignals.icebreakers.length})`;
        setTimeout(() => { iceBtn.textContent = '💌 Copy Icebreaker'; }, 1300);
      } catch {}
    });
    chipsRow.appendChild(iceBtn);
  }

  const vibeTimerTs = activeAcc?.vibeTimers?.[username] || null;
  const vibeTimerBtn = document.createElement('button');
  vibeTimerBtn.type = 'button';
  const vibeExpired = Boolean(vibeTimerTs && vibeTimerTs < Date.now());
  vibeTimerBtn.className = `ig-insights-intel-chip${vibeTimerTs ? (vibeExpired ? ' warn' : ' good') : ''}`;
  if (!vibeTimerTs) {
    vibeTimerBtn.textContent = '⏳ 24h Match Timer';
  } else if (vibeExpired) {
    vibeTimerBtn.textContent = '⏰ 24h Window Ended';
  } else {
    const hrsLeft = Math.max(1, Math.ceil((vibeTimerTs - Date.now()) / 3600000));
    vibeTimerBtn.textContent = `⏳ ${hrsLeft}h left to DM`;
  }
  vibeTimerBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], vibeTimers: {} }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.vibeTimers = acc.vibeTimers || {};
      if (acc.vibeTimers[username]) delete acc.vibeTimers[username];
      else acc.vibeTimers[username] = Date.now() + 86400000;
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(vibeTimerBtn);

  const buildCleanSearchName = (rawName, handle) => {
    const ascii = String(rawName || '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/[|•·~_]+/g, ' ')
      .replace(/^dr\.?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const tokens = ascii.split(' ').filter(Boolean);
    const singleLetters = tokens.filter((t) => t.length === 1).length;
    if (ascii.length >= 4 && singleLetters <= 1 && !/[^\x20-\x7E]/.test(String(rawName || '')) ) {
      return ascii;
    }
    const handleClean = String(handle || '')
      .replace(/^dr[._]+/i, '')
      .replace(/[._\d]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return handleClean.length >= 3 ? handleClean : (ascii || handle);
  };

  // Doctor Authentication: NMC Registry, LinkedIn & Practo/Web Cross-Check
  if (docCheck) {
    const cleanName = buildCleanSearchName(stats.displayName, username);
    const nmcLink = document.createElement('a');
    nmcLink.className = 'ig-insights-intel-chip';
    nmcLink.href = 'https://www.nmc.org.in/information-desk/indian-medical-register/';
    nmcLink.target = '_blank';
    nmcLink.rel = 'noopener noreferrer';
    nmcLink.textContent = '🩺 Verify NMC ↗';
    chipsRow.appendChild(nmcLink);

    const liLink = document.createElement('a');
    liLink.className = 'ig-insights-intel-chip';
    liLink.href = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(cleanName)}`;
    liLink.target = '_blank';
    liLink.rel = 'noopener noreferrer';
    liLink.textContent = 'in Verify LinkedIn ↗';
    chipsRow.appendChild(liLink);

    const webLink = document.createElement('a');
    webLink.className = 'ig-insights-intel-chip';
    webLink.href = `https://www.google.com/search?q=${encodeURIComponent(`"${cleanName}" (MBBS OR MD OR Doctor OR NMC OR Practo)`)}`;
    webLink.target = '_blank';
    webLink.rel = 'noopener noreferrer';
    webLink.textContent = 'G Verify Practo/Web ↗';
    chipsRow.appendChild(webLink);

    const authDocBtn = document.createElement('button');
    authDocBtn.type = 'button';
    authDocBtn.className = `ig-insights-intel-chip${localDocStatus === 'verified' ? ' good' : ''}`;
    authDocBtn.textContent = localDocStatus === 'verified'
      ? '✓ Auth Dr'
      : localDocStatus === 'suspect'
        ? '⚠ Suspect Dr'
        : '🩺 Mark Auth Dr';
    authDocBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], verifiedDocs: {} }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.verifiedDocs = acc.verifiedDocs || {};
        if (!acc.verifiedDocs[username]) acc.verifiedDocs[username] = 'verified';
        else if (acc.verifiedDocs[username] === 'verified') acc.verifiedDocs[username] = 'suspect';
        else delete acc.verifiedDocs[username];
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      } catch {}
    });
    chipsRow.appendChild(authDocBtn);
  } else {
    const searchName = buildCleanSearchName(stats.displayName, username);
    const liLink = document.createElement('a');
    liLink.className = 'ig-insights-intel-chip';
    liLink.href = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(searchName)}`;
    liLink.target = '_blank';
    liLink.rel = 'noopener noreferrer';
    liLink.textContent = 'in LinkedIn ↗';
    liLink.title = 'Search schooling, college & work on LinkedIn';
    chipsRow.appendChild(liLink);

    const webLink = document.createElement('a');
    webLink.className = 'ig-insights-intel-chip';
    webLink.href = `https://www.google.com/search?q=${encodeURIComponent(`"${searchName}" OR "${username}"`)}`;
    webLink.target = '_blank';
    webLink.rel = 'noopener noreferrer';
    webLink.textContent = 'G Web ↗';
    webLink.title = 'Search public mentions & portfolios on Google';
    chipsRow.appendChild(webLink);
  }

  const threadsLink = document.createElement('a');
  threadsLink.className = 'ig-insights-intel-chip';
  threadsLink.href = `https://www.threads.net/@${encodeURIComponent(username)}`;
  threadsLink.target = '_blank';
  threadsLink.rel = 'noopener noreferrer';
  threadsLink.textContent = '@ Threads ↗';
  threadsLink.title = 'Check matching handle on Threads';
  chipsRow.appendChild(threadsLink);

  const avatarImg = Array.from(document.querySelectorAll('main header img')).find((img) => {
    const r = img.getBoundingClientRect();
    return r.width >= 70 && r.height >= 70;
  });
  const avatarSrc = avatarImg?.currentSrc || avatarImg?.src || '';
  if (avatarSrc && avatarSrc.startsWith('http')) {
    const lensLink = document.createElement('a');
    lensLink.className = 'ig-insights-intel-chip';
    lensLink.href = `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(avatarSrc)}`;
    lensLink.target = '_blank';
    lensLink.rel = 'noopener noreferrer';
    lensLink.textContent = '🖼 Avatar ↗';
    lensLink.title = 'Reverse-image check avatar via Google Lens';
    chipsRow.appendChild(lensLink);
  }

  // Green Flags / Red Flags & Profile Improvement Checklist
  let flagsBox = null;
  const flagsBtn = document.createElement('button');
  flagsBtn.type = 'button';
  flagsBtn.className = 'ig-insights-intel-chip';
  flagsBtn.textContent = '🚩 Flags & Fixes';
  flagsBtn.addEventListener('click', () => {
    if (flagsBox && flagsBox.isConnected) {
      flagsBox.remove();
      flagsBox = null;
      return;
    }
    const greens = [];
    const reds = [];
    const fixes = [];

    if (grid.engagementRate !== null && grid.engagementRate >= 3) greens.push(`Strong engagement (${grid.engagementRate.toFixed(1)}% ER)`);
    if (grid.sampledLikesCount >= 3 && !grid.spikeDriven) greens.push('Consistent likes across posts');
    if (docCheck?.tone === 'good' || localDocStatus === 'verified') greens.push('Authentic medical degree + institution');
    if (stats.hasMutuals) greens.push('Shared mutual connections');
    if (stats.email || stats.collabSignals) greens.push('Collab / contact ready');

    if (lastPost && lastPost.daysSincePost >= 365) {
      reds.push(`Stopped posting >1 year ago (${Math.floor(lastPost.daysSincePost / 30)}mo)`);
      fixes.push('Run a 2-week comeback sprint: 3 short Reels + 1 Carousel/week');
    } else if (lastPost && lastPost.daysSincePost >= 90) {
      reds.push(`Quiet for ${Math.floor(lastPost.daysSincePost / 30)} months`);
      fixes.push('Restart with 2–3 short Reels to wake up feed distribution');
    }
    if (grid.spikeDriven && /\b(model|dm\s+for\s+shoots?)\b/i.test(stats.bioText || '')) {
      reds.push('⚠ Aesthetic / Bait (Low Substance): Spike-driven Model/shoot feed');
      fixes.push('Unfollow if curating a high-signal, peer/craft-focused feed');
    }
    if (grid.avgLikes && grid.avgLikes >= 50 && (grid.avgComments || 0) / grid.avgLikes < 0.015) {
      reds.push(`Low comment depth (${Math.round(grid.avgLikes)} likes vs ${Math.round(grid.avgComments || 0)} comments)`);
      fixes.push('End every caption with a question CTA & reply within 1h');
    }
    if (stats.following && stats.following > 2000 && (stats.ratio || 0) < 1.5) {
      reds.push(`Heavy following (${formatCompactCount(stats.following)} following, ${stats.ratio?.toFixed(1)}x ratio)`);
      fixes.push('Prune non-reciprocal/inactive follows (<30/hr Safe Pace)');
    }
    if (docCheck?.tone === 'warn') {
      reds.push('Unverified "Dr." claim — missing degree/college/reg no.');
      fixes.push('Add recognized degree + college/NMC reg no. or verify on NMC');
    }
    if (grid.engagementRate !== null && grid.engagementRate < 0.5) {
      reds.push(`Very low ER (${grid.engagementRate.toFixed(2)}%)`);
      fixes.push('Audit ghost followers & switch to high-retention Reels');
    }
    if (!stats.email && !stats.collabSignals && stats.bioText.length < 40) {
      fixes.push('Sharpen bio: state clear niche + who you help + contact');
    }

    flagsBox = document.createElement('div');
    flagsBox.className = 'ig-insights-compare-table';
    const addLine = (txt, color) => {
      const d = document.createElement('div');
      d.style.cssText = `font-size:11px;color:${color};line-height:1.35;`;
      d.textContent = txt;
      flagsBox.appendChild(d);
    };
    greens.forEach((g) => addLine(`✅ ${g}`, '#4ade80'));
    reds.forEach((r) => addLine(`🚩 ${r}`, '#f87171'));
    fixes.forEach((fx) => addLine(`🛠 Fix: ${fx}`, '#60a5fa'));
    if (!greens.length && !reds.length && !fixes.length) {
      addLine('Hover/scan grid posts or open a post to run full flags & fixes.', '#a1a1aa');
    }
    card.appendChild(flagsBox);
  });
  chipsRow.appendChild(flagsBtn);

  if (isLockedPrivate) {
    const reqTs = activeAcc?.requestedProfiles?.[username] || null;
    const reqBtn = document.createElement('button');
    reqBtn.type = 'button';
    reqBtn.className = `ig-insights-intel-chip${reqTs ? ' good' : ''}`;
    const formatReqText = (ts) => {
      if (!ts) return '⏳ Mark Requested';
      const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
      return days === 0 ? '⏳ Requested today' : `⏳ Requested ${days}d ago`;
    };
    reqBtn.textContent = formatReqText(reqTs);
    reqBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], requestedProfiles: {} }], activeAccountId: 'default' };
        const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
        const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
        if (!acc) return;
        acc.requestedProfiles = acc.requestedProfiles || {};
        if (acc.requestedProfiles[username]) {
          delete acc.requestedProfiles[username];
        } else {
          acc.requestedProfiles[username] = Date.now();
        }
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      } catch {}
    });
    chipsRow.appendChild(reqBtn);
  }

  if (deltas.length > 0) {
    const dChip = document.createElement('span');
    dChip.className = 'ig-insights-intel-chip good';
    dChip.textContent = `Since last visit: ${deltas.join(' · ')}`;
    chipsRow.appendChild(dChip);
  }

  if (!isLockedPrivate) {
    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'ig-insights-intel-chip good';
    scanBtn.textContent = grid.sampledLikesCount > 0 ? `⚡ Rescan (${grid.sampledLikesCount})` : '⚡ Scan Grid';
    scanBtn.title = 'Auto-sweep visible grid posts (~0.5s)';
    scanBtn.addEventListener('click', () => {
      scanBtn.textContent = 'Scanning…';
      scanBtn.disabled = true;
      autoSweepVisibleGrid(username, () => {
        if (onToggleGridBadges) onToggleGridBadges('refresh');
      });
    });
    chipsRow.appendChild(scanBtn);

    const pinFilterBtn = document.createElement('button');
    pinFilterBtn.type = 'button';
    pinFilterBtn.className = `ig-insights-intel-chip${currentPrefs.ignorePinned ? ' good' : ''}`;
    pinFilterBtn.textContent = currentPrefs.ignorePinned ? '📌 Pinned: Off' : '📌 Pinned: On';
    pinFilterBtn.title = 'Toggle whether pinned posts are included in ER calculations';
    pinFilterBtn.addEventListener('click', () => togglePrefKey('ignorePinned'));
    chipsRow.appendChild(pinFilterBtn);

    const badgeToggle = document.createElement('button');
    badgeToggle.type = 'button';
    badgeToggle.className = `ig-insights-intel-chip${currentPrefs.gridBadges !== false ? ' good' : ''}`;
    badgeToggle.textContent = currentPrefs.gridBadges !== false ? '🏷 Badges: On' : '🏷 Badges: Off';
    badgeToggle.title = 'Toggle engagement badges on profile grid thumbnails';
    badgeToggle.addEventListener('click', () => onToggleGridBadges('badges'));
    chipsRow.appendChild(badgeToggle);

    const filterModes = [
      ['all', '🎛 Filter: All'],
      ['top', '🎛 Filter: ★ Top'],
      ['talk', '🎛 Filter: 💬 Talk'],
      ['reels', '🎛 Filter: ▶ Reels'],
    ];
    let filterIdx = 0;
    const gridFilterBtn = document.createElement('button');
    gridFilterBtn.type = 'button';
    gridFilterBtn.className = 'ig-insights-intel-chip';
    gridFilterBtn.textContent = filterModes[0][1];
    gridFilterBtn.title = 'Spotlight Top, Discussed, or Reel posts on the profile grid';
    gridFilterBtn.addEventListener('click', () => {
      filterIdx = (filterIdx + 1) % filterModes.length;
      const [mode, lbl] = filterModes[filterIdx];
      gridFilterBtn.textContent = lbl;
      gridFilterBtn.classList.toggle('good', mode !== 'all');
      grid.tileEntries.forEach((entry) => {
        let keep = true;
        if (mode === 'top') keep = Boolean(entry.href === grid.topPostHref || (entry.likes !== null && grid.avgLikes && entry.likes >= grid.avgLikes * 1.15));
        else if (mode === 'talk') keep = Boolean(entry.href === grid.topDiscussHref || (entry.comments !== null && entry.likes && entry.comments / Math.max(1, entry.likes) >= 0.04));
        else if (mode === 'reels') keep = Boolean(entry.isReel);
        entry.tile.style.opacity = keep ? '' : '0.16';
        entry.tile.style.transition = 'opacity 0.15s ease';
      });
    });
    chipsRow.appendChild(gridFilterBtn);

    if (grid.topPostHref) {
      const topPostLink = document.createElement('a');
      topPostLink.className = 'ig-insights-intel-chip good';
      topPostLink.href = `https://www.instagram.com${grid.topPostHref}`;
      topPostLink.target = '_blank';
      topPostLink.rel = 'noopener noreferrer';
      topPostLink.textContent = '★ #1 Post ↗';
      topPostLink.title = 'Open highest-performing visible post';
      chipsRow.appendChild(topPostLink);
    }
  }

  // Whitelist Shield
  const isWhitelisted = Array.isArray(activeAcc?.whitelist) && activeAcc.whitelist.includes(username);
  const wlBtn = document.createElement('button');
  wlBtn.type = 'button';
  wlBtn.className = `ig-insights-intel-chip${isWhitelisted ? ' good' : ''}`;
  wlBtn.textContent = isWhitelisted ? '🛡 Whitelisted' : '🛡 Whitelist';
  wlBtn.title = 'Protect from Not-Following-Back cleanup lists';
  wlBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
      const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
      if (!acc) return;
      acc.whitelist = Array.isArray(acc.whitelist) ? acc.whitelist : [];
      const idx = acc.whitelist.indexOf(username);
      if (idx >= 0) acc.whitelist.splice(idx, 1);
      else acc.whitelist.push(username);
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(wlBtn);

  const isCoreFan = activeAcc?.tags?.[username] === 'Core Fan';
  const coreFanBtn = document.createElement('button');
  coreFanBtn.type = 'button';
  coreFanBtn.className = `ig-insights-intel-chip${isCoreFan ? ' good' : ''}`;
  coreFanBtn.textContent = isCoreFan ? '⭐ Core Fan' : '☆ Core Fan';
  coreFanBtn.title = 'Add to your First 50 True Fans circle (warm up before posting)';
  coreFanBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.tags = acc.tags || {};
      if (acc.tags[username] === 'Core Fan') delete acc.tags[username];
      else acc.tags[username] = 'Core Fan';
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      coreFanBtn.textContent = acc.tags[username] === 'Core Fan' ? '⭐ Core Fan' : '☆ Core Fan';
      coreFanBtn.classList.toggle('good', acc.tags[username] === 'Core Fan');
    } catch {}
  });
  chipsRow.appendChild(coreFanBtn);

  const aiVerdictBtn = document.createElement('button');
  aiVerdictBtn.type = 'button';
  aiVerdictBtn.className = 'ig-insights-intel-chip';
  aiVerdictBtn.textContent = '✨ AI Verdict';
  aiVerdictBtn.title = 'Ask Chrome Built-in AI: Keep vs Unfollow + custom DM opener';
  aiVerdictBtn.addEventListener('click', async () => {
    aiVerdictBtn.textContent = '✨ …';
    const ctx = `@${username} (${stats.ratio ?? '?'}x ratio, ${grid.engagementRate ?? '?'}% ER, ${isFollower ? 'Follows you' : isFollowing ? 'Not back' : 'Not following'}, bio: "${(stats.bioText || '').slice(0, 100)}")`;
    const [advice] = await generateOnDeviceReplies(ctx, [
      isFollowing && !isFollower
        ? `Unfollow or Save privately (${stats.ratio ?? '?'}x ratio, 0 DMs) unless you know @${username} IRL.`
        : `Keep & reply to a Story with a genuine question about ${(stats.bioText || 'their latest post').slice(0, 40)}.`,
    ]);
    aiVerdictBtn.textContent = '✨ AI Verdict';
    showInsightsToast(`✨ ${advice}`);
  });
  chipsRow.appendChild(aiVerdictBtn);

  if (isFollowing && !isFollower) {
    const unfSaveBtn = document.createElement('button');
    unfSaveBtn.type = 'button';
    unfSaveBtn.className = 'ig-insights-intel-chip warn';
    unfSaveBtn.textContent = '✂+Save';
    unfSaveBtn.title = 'Tag Unfollow AND save privately to Watchlist';
    unfSaveBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.tags = acc.tags || {};
        acc.tags[username] = 'Unfollow';
        acc.savedProfiles = Array.isArray(acc.savedProfiles) ? acc.savedProfiles : [];
        if (!acc.savedProfiles.some((p) => p.username === username)) {
          acc.savedProfiles.unshift({ username, href: `https://www.instagram.com/${encodeURIComponent(username)}/`, timestamp: Math.floor(Date.now() / 1000) });
        }
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        unfSaveBtn.textContent = '✓ Queued+Saved';
        showInsightsToast(`✂+Save: @${username} queued for Unfollow & saved privately`);
      } catch {}
    });
    chipsRow.appendChild(unfSaveBtn);
  }

  const isPrFlagged = Boolean(activeAcc?.prFlags?.[username] || activeAcc?.tags?.[username] === 'PR Risk');
  const prFlagBtn = document.createElement('button');
  prFlagBtn.type = 'button';
  prFlagBtn.className = `ig-insights-intel-chip${isPrFlagged ? ' good' : ''}`;
  prFlagBtn.textContent = isPrFlagged ? '✓ PR Flagged' : '⚠ Flag PR';
  prFlagBtn.title = 'Flag as PR Risk (adds to PR Audit & enables Like-Guard)';
  prFlagBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.prFlags = acc.prFlags || {};
      acc.prReviewFlags = acc.prReviewFlags || {};
      acc.tags = acc.tags || {};
      if (acc.prFlags[username] || acc.tags[username] === 'PR Risk') {
        delete acc.prFlags[username];
        delete acc.prReviewFlags[username];
        if (acc.tags[username] === 'PR Risk' || acc.tags[username] === 'Unfollow') delete acc.tags[username];
      } else {
        acc.prFlags[username] = Date.now();
        acc.tags[username] = 'PR Risk';
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(prFlagBtn);

  const reauditBtn = document.createElement('button');
  reauditBtn.type = 'button';
  reauditBtn.className = 'ig-insights-intel-chip';
  reauditBtn.textContent = '🧹 Re-audit PR';
  reauditBtn.title = 'Clear stale pre-v9.9.46 PR flags on Mutual friends & verified Craft/Med profiles';
  reauditBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return;
      const latest = Array.isArray(acc.snapshots) && acc.snapshots.length
        ? [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
        : null;
      const followerSet = new Set((latest?.followers || []).map((u) => u.username));
      const followingSet = new Set((latest?.following || []).map((u) => u.username));
      let cleared = 0;
      const candidateUsers = new Set([
        ...Object.keys(acc.prFlags || {}),
        ...Object.keys(acc.prAutoFlags || {}),
      ]);
      for (const u of candidateUsers) {
        const isMut = followerSet.has(u) && followingSet.has(u);
        const gridRisk = acc.gridRiskCache?.[u];
        const hist = acc.profileHistory?.[u];
        const isSafeMedOrCraft = /\b(med\s*student|mbbs|bds|dr\.|hospital|surgery|intern)\b/i.test(`${hist?.displayName || ''} ${hist?.bioText || ''}`);
        if ((isMut && !gridRisk?.isPrRisk) || (isSafeMedOrCraft && !gridRisk?.isPrRisk)) {
          if (acc.prFlags?.[u]) { delete acc.prFlags[u]; cleared += 1; }
          if (acc.prAutoFlags?.[u]) { delete acc.prAutoFlags[u]; cleared += 1; }
          if (acc.tags?.[u] === 'PR Risk' || (acc.autoTaggedUnfollow?.[u] && acc.tags?.[u] === 'Unfollow')) {
            delete acc.tags[u];
          }
          if (acc.autoTaggedUnfollow?.[u]) delete acc.autoTaggedUnfollow[u];
        }
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      syncPrRiskCaches(acc);
      reauditBtn.textContent = cleared > 0 ? `✓ Cleared ${cleared}` : '✓ Clean';
      showInsightsToast(cleared > 0 ? `🧹 Cleared ${cleared} stale PR flags` : '✓ No stale PR flags found');
      onToggleBadges?.('refresh');
    } catch {}
  });
  chipsRow.appendChild(reauditBtn);

  const exportAuditBtn = document.createElement('button');
  exportAuditBtn.type = 'button';
  exportAuditBtn.className = 'ig-insights-intel-chip';
  exportAuditBtn.textContent = '📥 Audit CSV';
  exportAuditBtn.title = 'Download 1-click Brand & Creator Audit CSV for this profile';
  exportAuditBtn.addEventListener('click', () => {
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const clVal = (grid.avgLikes && grid.avgLikes > 0 && grid.avgComments !== null)
      ? `${((grid.avgComments / grid.avgLikes) * 100).toFixed(1)}%`
      : '';
    const row = [
      username,
      stats.displayName || '',
      stats.followers ?? '',
      stats.following ?? '',
      stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '',
      grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}%` : '',
      grid.medianER !== null ? `${grid.medianER.toFixed(2)}%` : '',
      grid.pinnedER !== null ? `${grid.pinnedER.toFixed(2)}%` : '',
      grid.recentER !== null ? `${grid.recentER.toFixed(2)}%` : '',
      grid.avgLikes !== null ? Math.round(grid.avgLikes) : '',
      grid.avgComments !== null ? Math.round(grid.avgComments) : '',
      clVal,
      intel.archetype || '',
      grid.momentum?.label || '',
      (topTopics || []).join(' | '),
      lastPost?.dateStr || '',
      curation?.label || 'Clean',
    ];
    const headers = [
      'Username', 'Display Name', 'Followers', 'Following', 'Ratio',
      'ER %', 'Median ER %', 'Pinned ER %', 'Recent ER %',
      'Avg Likes', 'Avg Comments', 'Comment Depth %', 'Archetype',
      'Momentum', 'Top Topics', 'Last Post', 'Status',
    ];
    const csv = `${headers.map(csvEsc).join(',')}\n${row.map(csvEsc).join(',')}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const dl = document.createElement('a');
    dl.href = url;
    dl.download = `${username}-brand-audit.csv`;
    document.body.appendChild(dl);
    dl.click();
    dl.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showInsightsToast(`📥 Exported ${username}-brand-audit.csv`);
  });
  chipsRow.appendChild(exportAuditBtn);

  const exportPdfBtn = document.createElement('button');
  exportPdfBtn.type = 'button';
  exportPdfBtn.className = 'ig-insights-intel-chip';
  exportPdfBtn.textContent = '📄 Audit PDF';
  exportPdfBtn.title = 'Open printable / Save-as-PDF Brand Audit Report';
  exportPdfBtn.addEventListener('click', () => {
    const clVal = (grid.avgLikes && grid.avgLikes > 0 && grid.avgComments !== null)
      ? `${((grid.avgComments / grid.avgLikes) * 100).toFixed(1)}%`
      : '—';
    const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const rowsHtml = [
      ['Followers / Following', `${formatCompactCount(stats.followers)} / ${formatCompactCount(stats.following)} (${stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—'})`],
      ['Engagement Rate', grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}%${grid.medianER !== null ? ` (median ${grid.medianER.toFixed(2)}%)` : ''}` : '—'],
      ['Pinned vs Recent ER', (grid.pinnedER !== null && grid.recentER !== null) ? `${grid.pinnedER.toFixed(1)}% vs ${grid.recentER.toFixed(1)}%` : '—'],
      ['Avg Likes / Comments', grid.avgLikes !== null ? `${formatCompactCount(grid.avgLikes)} / ${formatCompactCount(grid.avgComments ?? 0)} (${clVal} C/L)` : '—'],
      ['Archetype & Momentum', `${intel.archetype || '—'} · ${grid.momentum?.label || '—'}`],
      ['Top Topics', (topTopics || []).join(', ') || '—'],
      ['Last Post', lastPost?.dateStr || '—'],
      ['Curation / Safety', curation?.label || 'Clean'],
    ].map(([k, v]) => `<tr><th>${escHtml(k)}</th><td>${escHtml(v)}</td></tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>@${escHtml(username)} — Brand Audit</title><style>
      body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:32px;color:#111827}
      h1{font-size:20px;margin:0 0 4px}p{color:#6b7280;margin:0 0 18px;font-size:13px}
      table{width:100%;border-collapse:collapse;font-size:13px}
      th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #e5e7eb}
      th{width:34%;color:#4b5563;font-weight:600}
    </style></head><body>
      <h1>@${escHtml(username)} ${stats.displayName ? `(${escHtml(stats.displayName)})` : ''}</h1>
      <p>IG Insights Brand &amp; Creator Audit · Generated ${new Date().toLocaleDateString()}</p>
      <table>${rowsHtml}</table>
    </body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const w = window.open(blobUrl, '_blank', 'width=760,height=840');
    if (!w) {
      URL.revokeObjectURL(blobUrl);
      showInsightsToast('Allow popups to open printable PDF report');
      return;
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  });
  chipsRow.appendChild(exportPdfBtn);

  const prLegacyCheck = detectPrRiskSignals(stats, gridAltPre, grid);
  const isLegacyCleared = Boolean(activeAcc?.legacyCleared?.[username]);
  if (prLegacyCheck?.isLegacyOnly || isLegacyCleared) {
    const legacyBtn = document.createElement('button');
    legacyBtn.type = 'button';
    legacyBtn.className = `ig-insights-intel-chip${isLegacyCleared ? ' good' : ''}`;
    legacyBtn.textContent = isLegacyCleared ? '✓ Legacy Cleared' : '✓ Clear Legacy';
    legacyBtn.title = 'Ignore older bold shoots on this profile when recent posts are clean';
    legacyBtn.addEventListener('click', async () => {
      try {
        await window.__odysseyCore?.sendStatePatch?.({
          op: 'mergeAccountMap',
          mapKey: 'legacyCleared',
          ...(isLegacyCleared ? { remove: [username] } : { set: { [username]: Date.now() } }),
        });
        onToggleBadges?.('refresh');
      } catch {}
    });
    chipsRow.appendChild(legacyBtn);
  }

  if (!isFollower) {
    const trackBtn = document.createElement('button');
    trackBtn.type = 'button';
    trackBtn.className = `ig-insights-intel-chip${followedAtTs ? ' good' : ''}`;
    if (followedAtTs) {
      const days = Math.max(1, Math.ceil((Date.now() - followedAtTs) / 86400000));
      trackBtn.textContent = days < 7 ? `⏳ Pending (${days}/7d)` : `⌛ Followed (${days}d)`;
    } else {
      trackBtn.textContent = '⏳ Track 7d';
    }
    trackBtn.title = 'Start/clear 7-day follow-back grace window before flagging Unfollow';
    trackBtn.addEventListener('click', async () => {
      try {
        await window.__odysseyCore?.sendStatePatch?.({
          op: 'mergeAccountMap',
          mapKey: 'followedAt',
          ...(followedAtTs ? { remove: [username] } : { set: { [username]: Date.now() } }),
        });
      } catch {}
    });
    chipsRow.appendChild(trackBtn);
  }

  if (isFollowing) {
    const curReason = activeAcc?.followReasons?.[username] || '';
    const whyBtn = document.createElement('button');
    whyBtn.type = 'button';
    whyBtn.className = `ig-insights-intel-chip${curReason ? ' good' : ''}`;
    whyBtn.textContent = curReason ? `❓ ${curReason}` : '❓ Why?';
    whyBtn.title = 'Save why you followed this account (IRL, Mutual, Reel, Craft, Random)';
    whyBtn.addEventListener('click', () => {
      openInlineModal({
        title: `Why did you follow @${username}?`,
        fields: [
          {
            key: 'reason',
            label: 'Reason (e.g. IRL, Mutual, Reel, Craft, Random)',
            type: 'text',
            value: curReason,
            placeholder: 'From reel, mutual friend, work peer...',
            presets: ['IRL / Friend', 'Work / Peer', 'Mutuals', 'From Reel', 'Craft / Inspo'],
          },
        ],
        onSave: async (vals) => {
          const nextReason = String(vals.reason || '').trim();
          await window.__odysseyCore?.sendStatePatch?.({
            op: 'mergeAccountMap',
            mapKey: 'followReasons',
            ...(nextReason ? { set: { [username]: nextReason } } : { remove: [username] }),
          });
        },
        onDelete: curReason ? async () => {
          await window.__odysseyCore?.sendStatePatch?.({
            op: 'mergeAccountMap',
            mapKey: 'followReasons',
            remove: [username],
          });
        } : null,
      });
    });
    chipsRow.appendChild(whyBtn);
  }

  if (isFollowing) {
    const isMutedProf = Boolean(activeAcc?.mutedProfiles?.[username] || activeAcc?.tags?.[username] === 'Muted');
    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = `ig-insights-intel-chip${isMutedProf ? ' good' : ''}`;
    muteBtn.textContent = isMutedProf ? '🔇 Muted in Feed' : '🔇 Mute Feed';
    muteBtn.title = 'Hide this account\'s posts from your Home Feed locally without unfollowing';
    muteBtn.addEventListener('click', async () => {
      try {
        await window.__odysseyCore?.sendStatePatch?.({ op: 'toggleMuteProfile', username });
      } catch {}
    });
    chipsRow.appendChild(muteBtn);

    const isTaggedUnfollow = activeAcc?.tags?.[username] === 'Unfollow';
    const unfBtn = document.createElement('button');
    unfBtn.type = 'button';
    unfBtn.className = `ig-insights-intel-chip${isTaggedUnfollow ? ' good' : ''}`;
    unfBtn.textContent = isTaggedUnfollow ? '✓ Tagged Unfollow' : '✂ Tag Unfollow';
    unfBtn.title = 'Tag as Unfollow & highlight Following button';
    unfBtn.addEventListener('click', async () => {
      try {
        const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
          op: 'toggleTag',
          username,
          tag: 'Unfollow',
          toggle: true,
        });
        if (res?.ok && res.result?.active) highlightNativeFollowingButton();
      } catch {}
    });
    chipsRow.appendChild(unfBtn);

    const isPurged = isTaggedUnfollow && isMutedProf;
    const purgeBtn = document.createElement('button');
    purgeBtn.type = 'button';
    purgeBtn.className = `ig-insights-intel-chip${isPurged ? ' good' : ' warn'}`;
    purgeBtn.textContent = isPurged ? '✓ Purged' : '👎 Purge';
    purgeBtn.title = '1-Click Purge: Tag Unfollow + Mute Feed + Highlight Following button';
    purgeBtn.addEventListener('click', () => purgeProfileFromFeed(username));
    chipsRow.appendChild(purgeBtn);
  }

  // Follow-Up Reminder (+7d)
  const followUpTs = activeAcc?.followUps?.[username] || null;
  const fuBtn = document.createElement('button');
  fuBtn.type = 'button';
  fuBtn.className = `ig-insights-intel-chip${followUpTs ? ' good' : ''}`;
  fuBtn.textContent = followUpTs
    ? `📅 Due ${new Date(followUpTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
    : '📅 +7d Follow-Up';
  fuBtn.addEventListener('click', async () => {
    try {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'mergeAccountMap',
        mapKey: 'followUps',
        ...(followUpTs ? { remove: [username] } : { set: { [username]: Date.now() + 7 * 86400000 } }),
      });
    } catch {}
  });
  chipsRow.appendChild(fuBtn);

  // Pin Benchmark & Side-by-Side Compare
  const bench = cachedState?.benchmarkProfile || null;
  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.className = `ig-insights-intel-chip${bench?.username === username ? ' good' : ''}`;
  pinBtn.textContent = bench?.username === username ? '📌 Pinned Benchmark' : '📌 Pin Benchmark';
  pinBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      if (cur.benchmarkProfile?.username === username) {
        delete cur.benchmarkProfile;
      } else {
        cur.benchmarkProfile = {
          username,
          followers: stats.followers,
          following: stats.following,
          ratio: stats.ratio,
          posts: stats.posts,
          engagementRate: grid.engagementRate,
          avgLikes: grid.avgLikes,
          avgComments: grid.avgComments,
          archetype: intel.archetype,
          potential: creatorPot,
        };
      }
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  chipsRow.appendChild(pinBtn);

  let compareEl = null;
  if (bench && bench.username !== username) {
    const cmpBtn = document.createElement('button');
    cmpBtn.type = 'button';
    cmpBtn.className = 'ig-insights-intel-chip';
    cmpBtn.textContent = `⚖ Compare vs @${bench.username}`;
    cmpBtn.addEventListener('click', () => {
      if (compareEl && compareEl.isConnected) {
        compareEl.remove();
        compareEl = null;
        return;
      }
      compareEl = document.createElement('div');
      compareEl.className = 'ig-insights-compare-table';
      const rows = [
        ['Metric', `@${username}`, `@${bench.username}`],
        ['Followers', formatCompactCount(stats.followers), formatCompactCount(bench.followers)],
        ['Ratio', stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '—', bench.ratio !== null ? `${bench.ratio.toFixed(1)}x` : '—'],
        ['Eng. Rate', grid.engagementRate !== null ? `${grid.engagementRate.toFixed(2)}%` : '—', bench.engagementRate !== null ? `${bench.engagementRate.toFixed(2)}%` : '—'],
        ['Avg Likes', formatCompactCount(grid.avgLikes), formatCompactCount(bench.avgLikes)],
        ['Archetype', intel.archetype, bench.archetype || '—'],
      ];
      rows.forEach((r, idx) => {
        const rowDiv = document.createElement('div');
        rowDiv.className = `ig-insights-compare-row${idx === 0 ? ' head' : ''}`;
        r.forEach((cell) => {
          const s = document.createElement('span');
          s.textContent = cell;
          rowDiv.appendChild(s);
        });
        compareEl.appendChild(rowDiv);
      });
      card.appendChild(compareEl);
    });
    chipsRow.appendChild(cmpBtn);
  }

  card.appendChild(chipsRow);

  const brandKeywords = ['Email', 'Brief', 'Export Card', 'Log Deal', 'Paid', 'Overdue', 'Due ', 'Pin Benchmark', 'Compare', 'Collab/DM', '🔗'];
  const socialKeywords = ['@', 'Icebreaker', 'Match Timer', 'Window Ended', 'left to DM', 'Follow-Up', 'NMC', 'LinkedIn', 'Practo', 'Web', 'Threads', 'Avatar', 'Auth Dr', 'Suspect Dr', 'Requested'];
  Array.from(chipsRow.children).forEach((ch) => {
    const txt = ch.textContent || '';
    if (socialKeywords.some((kw) => txt.includes(kw))) {
      ch.dataset.tab = 'social';
    } else if (brandKeywords.some((kw) => txt.includes(kw)) || (ch.tagName === 'BUTTON' && txt.includes('@') && txt.includes('.'))) {
      ch.dataset.tab = 'brand';
    } else {
      ch.dataset.tab = 'overview';
    }
  });

  const applyIntelTab = (nextTab) => {
    activeIntelTab = nextTab;
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === nextTab));
    let visibleCount = 0;
    gridBox.querySelectorAll('.ig-insights-intel-metric').forEach((m) => {
      const show = m.dataset.tab === nextTab;
      m.style.display = show ? '' : 'none';
      if (show) visibleCount++;
    });
    gridBox.classList.toggle('cols-2', visibleCount > 0 && visibleCount <= 4);
    Array.from(chipsRow.children).forEach((ch) => {
      ch.style.display = ch.dataset.tab === nextTab ? '' : 'none';
    });
  };

  for (const [id, label] of tabDefs) {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = `ig-insights-intel-tab${id === activeIntelTab ? ' active' : ''}`;
    tBtn.dataset.tab = id;
    tBtn.textContent = label;
    tBtn.addEventListener('click', () => applyIntelTab(id));
    tabBar.appendChild(tBtn);
    tabBtns.push(tBtn);
  }
  applyIntelTab(activeIntelTab);

  return card;
}

const liveSyncedSelfFollowCache = new Set();
const liveNotifSyncedCache = new Set();

function getOwnInstagramUsername() {
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications', '']);
  const navLinks = Array.from(document.querySelectorAll('nav a[href^="/"], a[href^="/"]'));
  for (const a of navLinks) {
    const m = (a.getAttribute('href') || '').match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
    if (!m || reserved.has(m[1].toLowerCase())) continue;
    const imgAlt = a.querySelector('img')?.getAttribute('alt') || '';
    const hasProfileCue = Boolean(a.closest('nav') && a.querySelector('img'))
      || /\bProfile\b/i.test(a.textContent || '')
      || /profile\s*picture/i.test(imgAlt);
    if (hasProfileCue) {
      const u = m[1].toLowerCase();
      window.__igInsightsOwnUser = u;
      return u;
    }
  }
  return window.__igInsightsOwnUser || cachedState?.ownUsername || '';
}

function enhanceNotificationsFollowSync() {
  const inNotif = window.location.pathname.startsWith('/notifications')
    || Boolean(document.querySelector('div[role="dialog"], section')?.innerText?.includes('started following you'));
  if (!inNotif) return;
  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const wlSet = new Set(activeAcc?.whitelist || []);
  const prFlagsMap = activeAcc?.prFlags || {};

  const containers = document.querySelectorAll('main a[href^="/"], div[role="dialog"] a[href^="/"], nav a[href^="/"]');
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  const newlyFound = [];
  let notifFollowersCount = 0;
  let notifDocsCount = 0;
  let notifPrCount = 0;

  for (const a of containers) {
    const m = (a.getAttribute('href') || '').match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
    if (!m) continue;
    const u = m[1].toLowerCase();
    if (reserved.has(u)) continue;
    const row = a.closest('div[role="button"], li') || a.parentElement?.parentElement?.parentElement || a.parentElement;
    const rowText = row?.innerText || '';
    if (rowText.length < 300 && /started following you/i.test(rowText)) {
      notifFollowersCount += 1;
      const isDoc = verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b|pgimer|aiims)\b/i.test(rowText);
      const isPr = !wlSet.has(u) && Boolean(prFlagsMap[u] || knownPrRiskUsers.has(u));
      if (isDoc) notifDocsCount += 1;
      if (isPr) notifPrCount += 1;

      if (row && !row.querySelector('.ig-insights-notif-pill') && !a.querySelector('img')) {
        const badges = [];
        if (followingSet.has(u)) badges.push('Mutual');
        if (isDoc) badges.push('⚕ Doc');
        if (isPr) badges.push('⚠ PR');
        if (badges.length) {
          const pill = document.createElement('span');
          pill.className = `ig-insights-modal-pill ig-insights-notif-pill ${isPr ? 'warn' : 'good'}`;
          pill.textContent = badges.join(' · ');
          a.insertAdjacentElement('afterend', pill);
        }
      }

      if (latestSnap && !followerSet.has(u) && !liveNotifSyncedCache.has(u)) {
        liveNotifSyncedCache.add(u);
        newlyFound.push(u);
      }
    }
  }

  const notifHost = document.querySelector('div[role="dialog"], main section');
  if (notifHost && notifFollowersCount > 0) {
    let summary = notifHost.querySelector('.ig-insights-notif-summary');
    if (!summary) {
      summary = document.createElement('div');
      summary.className = 'ig-insights-notif-summary';
      summary.style.cssText = 'display:flex;gap:8px;align-items:center;padding:6px 12px;margin:4px 12px 8px;border-radius:8px;background:rgba(0,149,246,0.12);border:1px solid rgba(0,149,246,0.3);color:#93c5fd;font-size:11px;font-weight:600;';
      notifHost.prepend(summary);
    }
    summary.textContent = `🔔 Visible: ${notifFollowersCount} new follower${notifFollowersCount === 1 ? '' : 's'} · ${notifDocsCount} Doc${notifDocsCount === 1 ? '' : 's'} · ${notifPrCount} PR`;
  }

  for (const u of newlyFound.slice(0, 5)) {
    syncLatestSnapshotUser(u, { addFollower: true }).then((ok) => {
      if (ok) showInsightsToast(`🎉 @${u} started following you — synced live!`);
    });
  }
}

const pendingStoryViewers = new Set();
let storyViewerFlushTimer = null;

let lastAmbientAvatarScan = 0;

function enhanceAmbientAvatarSync() {
  const now = Date.now();
  if (now - lastAmbientAvatarScan < 2200) return;
  lastAmbientAvatarScan = now;
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  const batch = [];
  document.querySelectorAll('main article header img, main section img, div[role="dialog"] a[href^="/"] img').forEach((img) => {
    const r = img.getBoundingClientRect();
    if (r.width < 24 || r.width > 90) return;
    const src = img.currentSrc || img.src || '';
    if (!src.startsWith('http')) return;
    const link = img.closest('a[href^="/"]') || img.closest('header')?.querySelector('a[href^="/"]');
    if (!link) return;
    const m = (link.getAttribute('href') || '').match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
    if (!m || reserved.has(m[1].toLowerCase())) return;
    batch.push([m[1].toLowerCase(), src]);
  });
  if (batch.length > 0) cacheAvatarBatch(batch.slice(0, 30));
}

function enhanceStoryViewersSync() {
  if (!window.location.pathname.startsWith('/stories/')) return;
  const dialog = document.querySelector('div[role="dialog"]');
  if (!dialog) return;
  const headText = (dialog.innerText || '').slice(0, 140);
  if (!/\b(Viewers|Seen by)\b/i.test(headText)) return;
  const ownUser = getOwnInstagramUsername();
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications', ownUser]);
  let added = false;
  dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
    const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (pts.length !== 1) return;
    const u = pts[0].toLowerCase();
    if (reserved.has(u) || pendingStoryViewers.has(u)) return;
    pendingStoryViewers.add(u);
    added = true;
  });
  if (!added || storyViewerFlushTimer) return;
  storyViewerFlushTimer = setTimeout(async () => {
    storyViewerFlushTimer = null;
    if (pendingStoryViewers.size === 0) return;
    const batch = Array.from(pendingStoryViewers);
    try {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'recordStoryViewers',
        usernames: batch,
      });
    } catch {}
  }, 1800);
}

function renderLiveCheckBar() {
  if (window.location.search.includes('ig_live_check=1')) {
    try { sessionStorage.setItem('ig_insights_live_check', '1'); } catch {}
  }
  let isActive = false;
  try { isActive = sessionStorage.getItem('ig_insights_live_check') === '1'; } catch {}
  if (!isActive) {
    document.getElementById('ig-insights-live-check-bar')?.remove();
    return;
  }
  if (document.getElementById('ig-insights-live-check-bar')) return;

  const hud = document.createElement('div');
  hud.id = 'ig-insights-live-check-bar';
  hud.className = 'ig-insights-guided-hud';

  const ownUser = getOwnInstagramUsername();
  const inNotif = window.location.pathname.startsWith('/notifications');
  const head = document.createElement('div');
  head.className = 'ig-insights-guided-head';
  head.textContent = inNotif ? '⚡ Live Check · Step 1/2 (Notifications)' : '⚡ Live Check · Step 2/2 (Followers Diff)';

  const sub = document.createElement('div');
  sub.className = 'ig-insights-guided-sub';
  sub.textContent = inNotif
    ? 'Scroll Notifications to auto-sync new followers, then open your profile.'
    : 'Open Followers, scroll down, and click 🔍 Spot Unfollowers.';

  const actions = document.createElement('div');
  actions.className = 'ig-insights-guided-actions';

  if (inNotif && ownUser) {
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ig-insights-intel-chip good';
    nextBtn.textContent = 'Step 2: My Profile →';
    nextBtn.addEventListener('click', () => {
      window.location.href = `https://www.instagram.com/${encodeURIComponent(ownUser)}/?ig_live_check=1`;
    });
    actions.appendChild(nextBtn);
  }

  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'ig-insights-intel-chip';
  doneBtn.textContent = '✓ Done';
  doneBtn.addEventListener('click', () => {
    try { sessionStorage.removeItem('ig_insights_live_check'); } catch {}
    hud.remove();
  });
  actions.appendChild(doneBtn);

  hud.append(head, sub, actions);
  document.body.appendChild(hud);
}

let sessionLiveSyncCount = 0;

function bumpSessionLiveSyncPill(lastMsg = '') {
  sessionLiveSyncCount += 1;
  let pill = document.getElementById('ig-insights-live-pill');
  if (!pill) {
    pill = document.createElement('button');
    pill.id = 'ig-insights-live-pill';
    pill.type = 'button';
    pill.style.cssText = 'position:fixed;left:20px;bottom:20px;z-index:9998;padding:7px 12px;border-radius:999px;border:1px solid rgba(48,209,88,0.45);background:rgba(24,24,27,0.92);backdrop-filter:blur(14px);color:#30d158;font-size:12px;font-weight:600;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.45);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
    pill.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' });
      sessionLiveSyncCount = 0;
      pill.remove();
    });
    document.body.appendChild(pill);
  }
  pill.textContent = `● +${sessionLiveSyncCount} Live Synced ↗`;
  if (lastMsg) pill.title = `${lastMsg} (click to open Dashboard)`;
}

async function syncLatestSnapshotUser(username, opts = {}) {
  if (!username) return false;
  try {
    const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
      op: 'syncSnapshotUser',
      username,
      opts,
    });
    if (!res?.ok) return false;
    if (opts.removeFollowing) {
      try {
        const gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0}');
        gs.unfollowed = (gs.unfollowed || 0) + 1;
        sessionStorage.setItem('ig_insights_guided_stats', JSON.stringify(gs));
        const cfg = res.state?.paceSettings || {};
        const restEvery = Number(cfg.restEvery ?? 5);
        const restMin = Number(cfg.restMinutes ?? 3);
        if (restEvery > 0 && restMin > 0 && gs.unfollowed % restEvery === 0) {
          sessionStorage.setItem('ig_insights_rest_until', String(Date.now() + restMin * 60000));
        }
      } catch {}
    }
    const synced = Boolean(res.result?.synced);
    if (synced) {
      bumpSessionLiveSyncPill(`Synced @${username}`);
    }
    return synced;
  } catch {
    return false;
  }
}

function getUnfollowPaceStatus(acc, paceSettings = null) {
  const cfg = paceSettings || cachedState?.paceSettings || {};
  const maxHr = Math.max(5, Math.min(30, Number(cfg.maxPerHour) || 20));
  const maxDay = Math.max(10, Math.min(200, Number(cfg.maxPerDay) || 120));
  const now = Date.now();
  const log = (Array.isArray(acc?.unfollowPaceLog) ? acc.unfollowPaceLog : []).filter((t) => now - t <= 86400000);
  const hourEntries = log.filter((t) => now - t <= 3600000);
  const hourCount = hourEntries.length;
  const dayCount = log.length;
  const oldestHour = hourEntries.length > 0 ? Math.min(...hourEntries) : now;
  const nextSlotMin = hourCount >= maxHr ? Math.max(1, Math.ceil((oldestHour + 3600000 - now) / 60000)) : 0;
  const nextSlotTime = hourCount >= maxHr
    ? new Date(oldestHour + 3600000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';
  return { hourCount, dayCount, maxHr, maxDay, atHourLimit: hourCount >= maxHr, atDayLimit: dayCount >= maxDay, nextSlotMin, nextSlotTime };
}

function detectInstagramRateLimitNotice() {
  const dialogText = document.querySelector('div[role="dialog"]')?.innerText || '';
  return /\b(try again later|we restrict certain activity|action was blocked|limit how often)\b/i.test(dialogText);
}

let guidedAutoNextTimer = null;
let guidedRestInterval = null;

function renderGuidedCleanupHud(username, activeAcc, isFollowing) {
  if (guidedAutoNextTimer) {
    clearTimeout(guidedAutoNextTimer);
    guidedAutoNextTimer = null;
  }
  if (guidedRestInterval) {
    clearInterval(guidedRestInterval);
    guidedRestInterval = null;
  }
  document.getElementById('ig-insights-guided-hud')?.remove();
  const queue = Array.isArray(activeAcc?.guidedCleanupQueue) ? activeAcc.guidedCleanupQueue : [];
  if (queue.length === 0) return;
  const idx = queue.indexOf(username);
  if (idx === -1 && !window.location.search.includes('ig_guided=1')) return;

  const cfg = cachedState?.paceSettings || { preset: 'careful', minWaitSec: 8, maxWaitSec: 12, restEvery: 5, restMinutes: 3, maxPerHour: 20, maxPerDay: 120 };
  const pace = getUnfollowPaceStatus(activeAcc, cfg);
  const pos = idx >= 0 ? idx : 0;
  const nextUser = queue.find((u, i) => i > pos && !(activeAcc?.doneUnfollowed || []).includes(u))
    || queue.find((u) => u !== username && !(activeAcc?.doneUnfollowed || []).includes(u));
  const autoNextOn = Boolean(activeAcc?.guidedAutoNext);
  const rateLimited = detectInstagramRateLimitNotice();
  let restUntil = 0;
  try { restUntil = Number(sessionStorage.getItem('ig_insights_rest_until') || 0); } catch {}
  const inRest = restUntil > Date.now();

  const hud = document.createElement('div');
  hud.id = 'ig-insights-guided-hud';
  hud.className = 'ig-insights-guided-hud';

  const head = document.createElement('div');
  head.className = 'ig-insights-guided-head';
  head.textContent = `🎯 Guided Cleanup · ${pos + 1}/${queue.length} · @${username}`;

  const goNext = async () => {
    if (guidedAutoNextTimer) {
      clearTimeout(guidedAutoNextTimer);
      guidedAutoNextTimer = null;
    }
    if (nextUser) {
      if (isFollowing) {
        try {
          const gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0}');
          gs.skipped = (gs.skipped || 0) + 1;
          sessionStorage.setItem('ig_insights_guided_stats', JSON.stringify(gs));
        } catch {}
      }
      window.location.href = `https://www.instagram.com/${encodeURIComponent(nextUser)}/?ig_guided=1`;
    } else {
      try {
        await window.__odysseyCore?.sendStatePatch?.({ op: 'setGuidedCleanupQueue', queue: null });
      } catch {}
      let gs = { unfollowed: 0, kept: 0, skipped: 0 };
      try {
        gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0}');
        sessionStorage.removeItem('ig_insights_guided_stats');
      } catch {}
      head.textContent = '🏁 Guided Cleanup Complete';
      status.style.color = '#30d158';
      status.textContent = `Unfollowed ${gs.unfollowed || 0} · Kept ${gs.kept || 0} · Skipped ${gs.skipped || 0}`;
      actions.innerHTML = '';
      const dashBtn = document.createElement('button');
      dashBtn.type = 'button';
      dashBtn.className = 'ig-insights-intel-chip';
      dashBtn.textContent = 'Dashboard ↗';
      dashBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' });
        hud.remove();
      });
      const nextBatchBtn = document.createElement('button');
      nextBatchBtn.type = 'button';
      nextBatchBtn.className = 'ig-insights-intel-chip good';
      nextBatchBtn.textContent = '🎯 Load Next 25 →';
      nextBatchBtn.addEventListener('click', async () => {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY];
          const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
          if (!acc) return;
          const latestSnap = (acc.snapshots || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
          const doneSet = new Set(acc.doneUnfollowed || []);
          const wlSet = new Set(acc.whitelist || []);
          const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
          const nowSeven = Date.now() - 7 * 86400000;
          const tagged = Object.entries(acc.tags || {})
            .filter(([u, t]) => t === 'Unfollow' && !doneSet.has(u) && !wlSet.has(u) && !followerSet.has(u))
            .map(([u]) => u);
          const overdue = Object.entries(acc.followedAt || {})
            .filter(([u, ts]) => ts && ts <= nowSeven && !doneSet.has(u) && !wlSet.has(u) && !followerSet.has(u) && !tagged.includes(u))
            .map(([u]) => u);
          const nextQueue = [...tagged, ...overdue].slice(0, 25);
          if (nextQueue.length === 0) {
            showInsightsToast('🎉 Cleanup Queue is empty!');
            return;
          }
          await window.__odysseyCore?.sendStatePatch?.({ op: 'setGuidedCleanupQueue', queue: nextQueue });
          window.location.href = `https://www.instagram.com/${encodeURIComponent(nextQueue[0])}/?ig_guided=1`;
        } catch {}
      });
      const closeHudBtn = document.createElement('button');
      closeHudBtn.type = 'button';
      closeHudBtn.className = 'ig-insights-intel-chip';
      closeHudBtn.textContent = '✕ Close';
      closeHudBtn.addEventListener('click', () => hud.remove());
      actions.append(nextBatchBtn, dashBtn, closeHudBtn);
    }
  };

  const keepAndNext = async () => {
    try {
      await window.__odysseyCore?.sendStatePatch?.({ op: 'whitelistAndClearUnfollow', username });
    } catch {}
    showInsightsToast(`🛡 Whitelisted @${username}`);
    try {
      const gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0}');
      gs.kept = (gs.kept || 0) + 1;
      sessionStorage.setItem('ig_insights_guided_stats', JSON.stringify(gs));
    } catch {}
    goNext();
  };

  const endGuided = async () => {
    if (guidedAutoNextTimer) {
      clearTimeout(guidedAutoNextTimer);
      guidedAutoNextTimer = null;
    }
    try {
      await window.__odysseyCore?.sendStatePatch?.({ op: 'setGuidedCleanupQueue', queue: null });
    } catch {}
    hud.remove();
  };

  const status = document.createElement('div');
  status.className = 'ig-insights-guided-sub';
  if (rateLimited) {
    status.style.color = '#ff453a';
    status.textContent = '🛑 IG rate-limit notice detected — stop unfollowing for today';
  } else if (inRest) {
    status.style.color = '#ff9f0a';
    const updateRestText = () => {
      const remSec = Math.max(0, Math.ceil((restUntil - Date.now()) / 1000));
      if (remSec <= 0) {
        if (guidedRestInterval) clearInterval(guidedRestInterval);
        try { sessionStorage.removeItem('ig_insights_rest_until'); } catch {}
        status.style.color = '#30d158';
        status.textContent = `✓ Safety rest complete — ready for next`;
        return;
      }
      const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
      const ss = String(remSec % 60).padStart(2, '0');
      status.textContent = `☕ Safety Rest: ${mm}:${ss} remaining (policy-safe pace)`;
    };
    updateRestText();
    guidedRestInterval = setInterval(updateRestText, 1000);
  } else if (pace.atHourLimit || pace.atDayLimit) {
    status.style.color = '#ff453a';
    status.textContent = pace.atDayLimit
      ? `🛑 Daily limit (${pace.dayCount}/${pace.maxDay}) — pause until tomorrow`
      : `⏳ Safe Pace (${pace.hourCount}/${pace.maxHr} hr) — next slot at ${pace.nextSlotTime || `~${pace.nextSlotMin}m`}`;
  } else if (!isFollowing) {
    status.style.color = '#30d158';
    const minW = Math.max(2, Number(cfg.minWaitSec) || 8);
    const maxW = Math.max(minW, Number(cfg.maxWaitSec) || 12);
    const waitSec = Math.round(minW + Math.random() * (maxW - minW));
    status.textContent = autoNextOn && nextUser
      ? `✓ Unfollowed · Next in ${waitSec}s (${cfg.preset || 'careful'})…`
      : `✓ Unfollowed · Pace ${pace.hourCount}/${pace.maxHr} hr · ${pace.dayCount}/${pace.maxDay} day`;
    if (autoNextOn && nextUser) {
      guidedAutoNextTimer = setTimeout(goNext, waitSec * 1000);
    }
  } else {
    status.textContent = `Tap Following ▾ → Unfollow · ${cfg.preset || 'careful'} (${pace.hourCount}/${pace.maxHr} hr)`;
    highlightNativeFollowingButton();
  }

  const actions = document.createElement('div');
  actions.className = 'ig-insights-guided-actions';

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'ig-insights-intel-chip good';
  nextBtn.textContent = nextUser ? `Next: @${nextUser} →` : '✓ Finish Queue';
  nextBtn.addEventListener('click', goNext);

  const keepBtn = document.createElement('button');
  keepBtn.type = 'button';
  keepBtn.className = 'ig-insights-intel-chip';
  keepBtn.textContent = '🛡 Keep (W)';
  keepBtn.title = 'Whitelist this profile & advance to next';
  keepBtn.addEventListener('click', keepAndNext);

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `ig-insights-intel-chip${autoNextOn ? ' good' : ''}`;
  autoBtn.textContent = autoNextOn ? '⚡ Auto-Next: On' : '⚡ Auto-Next: Off';
  autoBtn.title = 'Automatically advance 2s after manual Unfollow';
  autoBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (acc) {
        acc.guidedAutoNext = !acc.guidedAutoNext;
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
    } catch {}
  });

  const endBtn = document.createElement('button');
  endBtn.type = 'button';
  endBtn.className = 'ig-insights-intel-chip';
  endBtn.textContent = '✕ End';
  endBtn.addEventListener('click', endGuided);

  hud.dataset.goNext = '1';
  hud._guidedHandlers = { goNext, keepAndNext, endGuided };

  actions.append(nextBtn, keepBtn, autoBtn, endBtn);
  hud.append(head, status, actions);
  document.body.appendChild(hud);
}

function maybeAutoSweepGrid(username, stats, grid, onRefresh) {
  const targetSample = (stats.followers || 0) >= 10000 ? 12 : 6;
  if (
    currentPrefs.autoScanGrid === false ||
    stats.isPrivate ||
    grid.totalTiles === 0 ||
    grid.sampledLikesCount >= Math.min(targetSample, grid.totalTiles) ||
    autoScannedUser === username
  ) {
    return;
  }
  autoScannedUser = username;
  setTimeout(() => {
    if (getProfileUsernameFromPath() === username) {
      autoSweepVisibleGrid(username, onRefresh);
    }
  }, 650);
}

function bindPrRiskClickGuard(el, actionLabel, targetHandle, force = false) {
  if (!el || el.dataset.igInsightsPrGuard) return;
  el.dataset.igInsightsPrGuard = '1';
  if (force) el.dataset.igInsightsForceGuard = '1';
  el.addEventListener('click', (e) => {
    if (!activeProfileIsPrRisk && el.dataset.igInsightsForceGuard !== '1') return;
    if (el.dataset.igInsightsPrConfirmed === '1') {
      delete el.dataset.igInsightsPrConfirmed;
      return;
    }
    if (actionLabel.startsWith('Liking')) {
      if (!el.querySelector(LIKE_SVG_SEL)) return;
    } else if (!FOLLOW_BTN_RE.test((el.textContent || '').trim())) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const who = targetHandle ? `@${targetHandle}` : 'this PR Risk account';
    if (window.confirm(`⚠ PR Risk (${who}): ${actionLabel} is public to your followers.\n\nClick OK to proceed anyway, or Cancel to stay private.`)) {
      el.dataset.igInsightsPrConfirmed = '1';
      el.click();
    }
  }, { capture: true });
}

function updateStickyScrollBar(username, statusText = '', isWarn = false) {
  let bar = document.querySelector('.ig-insights-sticky-bar');
  if (!username || window.scrollY <= 420) {
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'ig-insights-sticky-bar';
    document.body.appendChild(bar);
  }
  const isBlurred = document.documentElement.classList.contains('ig-insights-blur-grid');
  const sig = `${username}:${statusText}:${isWarn ? '1' : '0'}:${isBlurred ? '1' : '0'}`;
  if (bar.dataset.sig === sig) return;
  bar.dataset.sig = sig;
  bar.replaceChildren();

  const handleEl = document.createElement('span');
  handleEl.className = `ig-insights-sticky-status${isWarn ? ' warn' : ''}`;
  handleEl.textContent = `@${username}${statusText ? ` · ${statusText}` : ''}`;

  const blurBtn = document.createElement('button');
  blurBtn.type = 'button';
  blurBtn.className = `ig-insights-sticky-btn${isBlurred ? ' active' : ''}`;
  blurBtn.textContent = isBlurred ? '👁 Unblur' : '🙈 Blur';
  blurBtn.title = 'Blur grid photos (unblurs on hover)';
  blurBtn.addEventListener('click', () => {
    document.documentElement.classList.toggle('ig-insights-blur-grid');
    updateStickyScrollBar(username, statusText, isWarn);
  });

  const prBtn = document.createElement('button');
  prBtn.type = 'button';
  prBtn.className = 'ig-insights-sticky-btn warn';
  prBtn.textContent = '⚑ PR';
  prBtn.title = `Flag @${username} as PR Risk`;
  prBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.prFlags = acc.prFlags || {};
      acc.tags = acc.tags || {};
      acc.prFlags[username] = Date.now();
      acc.tags[username] = 'PR Risk';
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      showInsightsToast(`⚠ Flagged @${username} -> PR Risk`);
      activeProfileRefreshFn?.fn?.();
    } catch {}
  });

  const topBtn = document.createElement('button');
  topBtn.type = 'button';
  topBtn.className = 'ig-insights-sticky-btn';
  topBtn.textContent = '↑ Top';
  topBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  bar.append(handleEl, blurBtn, prBtn, topBtn);
}

function enhanceProfilePage() {
  const username = getProfileUsernameFromPath();
  if (!username) {
    openIntelForUser = null;
    activeProfileIsPrRisk = false;
    activeProfileRefreshFn = null;
    document.documentElement.classList.remove('ig-insights-blur-grid');
    document.querySelectorAll('.ig-insights-sticky-bar').forEach((el) => el.remove());
    const layer = document.getElementById('ig-insights-badge-layer');
    if (layer) layer.innerHTML = '';
    return;
  }

  const header = document.querySelector('main header');
  if (!header) return;

  const headerAvatar = Array.from(header.querySelectorAll('img')).find((img) => {
    const r = img.getBoundingClientRect();
    return r.width >= 70 && r.height >= 70;
  });
  if (headerAvatar) {
    const avSrc = headerAvatar.currentSrc || headerAvatar.src || '';
    if (avSrc.startsWith('http')) cacheAvatarBatch([[username, avSrc]]);
  }

  // 1. Profile Picture Zoom
  if (currentPrefs.photoViewer) {
    const avatar = headerAvatar;
    if (avatar && !avatar.dataset.igInsightsAvatarBound) {
      const parent = ensureRelativeContainer(avatar);
      if (parent && !parent.querySelector(':scope > .ig-insights-avatar-zoom')) {
        avatar.dataset.igInsightsAvatarBound = '1';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ig-insights-avatar-zoom';
        btn.textContent = '⤢';
        btn.title = 'Zoom profile picture';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openPhotoLightbox(avatar.currentSrc || avatar.src);
        });
        parent.appendChild(btn);
      }
    }
  }

  // 2. Native-style Segmented Profile Bar (placed in bio/username column, not under avatar)
  const section =
    Array.from(header.querySelectorAll('section')).find((s) => s.querySelector('h1, h2')) ||
    header;
  if (section.querySelector(`.ig-insights-profile-bar[data-user="${username}"]`)) {
    const scrollStats = extractProfileHeaderStats(header);
    const scrollGrid = scanVisibleProfileGrid(username, scrollStats.followers);
    const refreshScroll = () => {
      const s = extractProfileHeaderStats(header);
      const g = scanVisibleProfileGrid(username, s.followers);
      renderGridPostBadges(username, s, g, () => {});
      const existingBar = section.querySelector(`.ig-insights-profile-bar[data-user="${username}"]`);
      const nowFollowingDom = Array.from((document.querySelector('main') || header).querySelectorAll('button, div[role="button"]')).some((b) => !b.closest('.ig-insights-profile-bar, .ig-insights-intel-card, article, nav') && /^Following\b/i.test((b.textContent || '').trim()));
      const barNeedsMutualFlip = Boolean(existingBar && nowFollowingDom && /Follows you|Follow Back/i.test(existingBar.textContent || '') && !/Mutual/i.test(existingBar.textContent || ''));
      if (existingBar && (g.sampledLikesCount > 0 || barNeedsMutualFlip)) {
        existingBar.remove();
        document.querySelectorAll('.ig-insights-intel-card').forEach((el) => el.remove());
        enhanceProfilePage();
      }
    };
    renderGridPostBadges(username, scrollStats, scrollGrid, refreshScroll);
    maybeAutoSweepGrid(username, scrollStats, scrollGrid, refreshScroll);
    return;
  }
  document.querySelectorAll('.ig-insights-profile-bar, .ig-insights-intel-card').forEach((el) => el.remove());

  const bar = document.createElement('div');
  bar.className = 'ig-insights-profile-bar';
  bar.dataset.user = username;

  try {
    const pvKey = 'ig_insights_pv_count';
    const n = Number(sessionStorage.getItem(pvKey) || 0) + 1;
    sessionStorage.setItem(pvKey, String(n));
    if (n === 12) {
      showInsightsToast('🌿 12 profiles viewed — go live your life IRL (gym, walk, coffee, real people)!');
    }
  } catch {}

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }

  let isFollower = latestSnap ? (latestSnap.followers || []).some((u) => u.username === username) : false;
  let isFollowing = latestSnap ? (latestSnap.following || []).some((u) => u.username === username) : false;
  const scopeRoot = document.querySelector('main') || header;
  const headerBtnsPre = Array.from(scopeRoot.querySelectorAll('button, div[role="button"]')).filter((b) => !b.closest('.ig-insights-profile-bar, .ig-insights-intel-card, article, nav'));
  const hasFollowBackBtnPre = headerBtnsPre.some((b) => /^Follow\s+Back$/i.test((b.textContent || '').trim()));
  const hasFollowOrBackBtnPre = headerBtnsPre.some((b) => /^Follow(\s+Back)?$/i.test((b.textContent || '').trim()));
  const domFollowsYouPre = /\bfollows you\b/i.test(header.innerText || '');
  const domRequestedPre = headerBtnsPre.some((b) => /^Requested$/i.test((b.textContent || '').trim()));
  const domFollowingPre = headerBtnsPre.some((b) => /^Following\b/i.test((b.textContent || '').trim()));
  if (domFollowingPre && !isFollowing) isFollowing = true;

  if ((hasFollowBackBtnPre || domFollowsYouPre) && !isFollower) {
    isFollower = true;
    if (!liveSyncedSelfFollowCache.has(username)) {
      liveSyncedSelfFollowCache.add(username);
      syncLatestSnapshotUser(username, { addFollower: true }).then((ok) => {
        if (ok) showInsightsToast(`🎉 @${username} follows you (synced)!`);
      });
    }
  }
  if (domFollowingPre && !isFollowing) {
    isFollowing = true;
    syncLatestSnapshotUser(username, { addFollowing: true });
  } else if (latestSnap && isFollowing && hasFollowOrBackBtnPre && !liveSyncedSelfFollowCache.has(`unf:${username}`)) {
    isFollowing = false;
    liveSyncedSelfFollowCache.add(`unf:${username}`);
    syncLatestSnapshotUser(username, { removeFollowing: true }).then((ok) => {
      if (ok) showInsightsToast(`✓ Synced unfollow: @${username}`);
    });
  }
  renderGuidedCleanupHud(username, activeAcc, isFollowing);

  const stats = extractProfileHeaderStats(header);
  if (stats.followers !== null) profileFollowerCountCache.set(username, stats.followers);
  const grid = scanVisibleProfileGrid(username, stats.followers);
  activeProfileStats = {
    username,
    followers: stats.followers,
    following: stats.following,
    posts: stats.posts,
    er: grid.engagementRate,
    avgLikes: grid.avgLikes,
  };
  const intel = computeProfileIntel(stats, grid, isFollower, isFollowing);
  const deltas = recordAndDiffProfileHistory(username, stats, activeAcc);

  if (latestSnap) {
    const statusEl = document.createElement('span');
    statusEl.className = 'ig-insights-seg-item';
    statusEl.style.cursor = 'default';
    const dot = document.createElement('span');
    dot.className = 'ig-insights-dot';
    let label = 'New';
    if (isFollower && isFollowing) {
      const zcm = window.__odysseyCore?.evaluateZeroContextMutual?.({
        username,
        isMutual: true,
        tags: activeAcc?.tags,
        notes: activeAcc?.notes,
        whitelist: activeAcc?.whitelist,
        dmNeedsReply: activeAcc?.dmNeedsReply,
        lastDmAt: activeAcc?.lastDmAt,
        followReasons: activeAcc?.followReasons,
        lastInteractionAt: activeAcc?.lastInteractionAt,
        followedAt: activeAcc?.followedAt,
        bioText: stats.bioText,
        nicheKeywords: cachedState?.odysseyPrefs?.nicheKeywords || [],
      });
      if (zcm?.isZeroContext) {
        dot.classList.add('review');
        label = '❓ 0-Context Mutual';
        statusEl.title = `${zcm.reason} — click ✂ or 👎 to cut`;
      } else {
        dot.classList.add('good');
        label = 'Mutual';
      }
    } else if (isFollower) {
      dot.classList.add('good');
      label = 'Follows you';
    } else if (isFollowing) {
      dot.classList.add('warn');
      label = 'Not back';
      statusEl.style.cursor = 'pointer';
      statusEl.title = 'They just followed you? Click to sync into Followers & flip to Mutual';
      statusEl.addEventListener('click', async () => {
        const ok = await syncLatestSnapshotUser(username, { addFollower: true });
        if (ok) showInsightsToast(`🎉 @${username} synced to Followers!`);
      });
    } else if (domRequestedPre) {
      label = '⏳ Requested';
      statusEl.title = 'Follow request pending (private account)';
    }
    statusEl.appendChild(dot);
    statusEl.appendChild(document.createTextNode(label));
    bar.appendChild(statusEl);
    if (isFollowing) {
      const quickUnfBtn = document.createElement('button');
      quickUnfBtn.type = 'button';
      const isTaggedUnf = activeAcc?.tags?.[username] === 'Unfollow';
      quickUnfBtn.className = `ig-insights-seg-item${isTaggedUnf ? ' active' : ''}`;
      quickUnfBtn.textContent = isTaggedUnf ? '✓✂' : '✂';
      quickUnfBtn.title = isTaggedUnf ? 'Tagged Unfollow (click to clear)' : 'Tag Unfollow & highlight Following button';
      quickUnfBtn.addEventListener('click', async () => {
        try {
          const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
            op: 'toggleTag',
            username,
            tag: 'Unfollow',
            toggle: true,
          });
          if (res?.ok && res.result?.active) {
            highlightNativeFollowingButton();
            sessionCleanedCount += 1;
            showInsightsToast(`✂ Tagged Unfollow · 🧹 ${sessionCleanedCount} queued this session`);
          }
        } catch {}
      });
      bar.appendChild(quickUnfBtn);

      const quickPurgeBtn = document.createElement('button');
      quickPurgeBtn.type = 'button';
      const isQuickPurged = isTaggedUnf && Boolean(activeAcc?.mutedProfiles?.[username]);
      quickPurgeBtn.className = `ig-insights-seg-item${isQuickPurged ? ' active' : ''}`;
      quickPurgeBtn.textContent = isQuickPurged ? '✓👎' : '👎';
      quickPurgeBtn.title = isQuickPurged ? 'Purged & Muted (click to clear)' : '1-Click Purge: Tag Unfollow + Mute Feed + Highlight Following';
      quickPurgeBtn.addEventListener('click', () => purgeProfileFromFeed(username));
      bar.appendChild(quickPurgeBtn);

      const isExpandedProfile = cachedState?.odysseyPrefs?.uiDensity === 'warroom' || (cachedState?.odysseyPrefs?.onboardingDone && cachedState?.odysseyPrefs?.userMode === 'creator');
      if (!isFollower && isExpandedProfile) {
        const checkBackBtn = document.createElement('button');
        checkBackBtn.type = 'button';
        checkBackBtn.className = 'ig-insights-seg-item';
        checkBackBtn.textContent = '🔍';
        checkBackBtn.title = `Check if @${username} follows you back (opens Following list to auto-detect your handle)`;
        checkBackBtn.addEventListener('click', () => {
          const fgLink = header.querySelector('a[href*="/following"]');
          if (fgLink) {
            fgLink.click();
            const ownU = getOwnInstagramUsername();
            showInsightsToast(ownU ? `🔍 Search "@${ownU}" in list — auto-detects Mutual!` : '🔍 Search your handle in Following list');
          } else {
            const ownU = getOwnInstagramUsername();
            navigator.clipboard?.writeText(username).catch(() => {});
            window.__odysseyCore?.sendStatePatch?.({ rootFields: { pendingCheckUser: username } }).catch(() => {});
            if (ownU) {
              showInsightsToast(`📋 Copied "${username}" — paste in your Followers search!`);
              window.open(`https://www.instagram.com/${encodeURIComponent(ownU)}/followers/`, '_blank', 'noopener');
            } else {
              showInsightsToast(`📋 Copied "${username}" — open your Followers list & paste!`);
            }
          }
        });
        bar.appendChild(checkBackBtn);
      }
    }
  } else if (cachedState?.odysseyPrefs?.uiDensity === 'warroom' || (cachedState?.odysseyPrefs?.onboardingDone && cachedState?.odysseyPrefs?.userMode === 'creator')) {
    const importLink = document.createElement('button');
    importLink.type = 'button';
    importLink.className = 'ig-insights-seg-item';
    const dot = document.createElement('span');
    dot.className = 'ig-insights-dot good';
    importLink.appendChild(dot);
    importLink.appendChild(document.createTextNode('Import ↗'));
    importLink.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/import' });
    });
    bar.appendChild(importLink);
  }

  // Clickable "Should I Follow?" / Profile Intel Toggle Pill
  const recBtn = document.createElement('button');
  recBtn.type = 'button';
  recBtn.className = 'ig-insights-seg-item';
  const recDot = document.createElement('span');
  const recLabelNode = document.createTextNode('');
  recBtn.appendChild(recDot);
  recBtn.appendChild(recLabelNode);

  let intelCardEl = null;
  const updateRecPill = (curGrid, curIntel) => {
    const isOpen = Boolean(intelCardEl && intelCardEl.isConnected);
    const arrow = isOpen ? '▴' : '▾';
    recBtn.classList.toggle('active', isOpen);
    const lastPostPre = activeAcc?.lastPostInfo?.[username] || profileLastPostCache.get(username) || null;
    const docPre = evaluateDoctorCredentials(stats);
    const prPre = detectPrRiskSignals(stats, curGrid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' '), curGrid, isFollower);
    const manualPrReview = Boolean(activeAcc?.prReviewFlags?.[username] || activeAcc?.tags?.[username] === 'PR Review');
    const isSkipModelPill = !isFollowing && !isFollower && !stats.hasMutuals
      && /\b(model|top\s*model|supermodel|pageant|dm\s+for\s+shoots?|shoot\s*\/\s*collab)\b/i.test(`${stats.displayName || ''}\n${stats.bioText || ''}`)
      && (stats.ratio || 0) >= 2.0;
    const fbOdds = (!isFollower && !isFollowing) ? computeFollowBackOdds(stats, curGrid, lastPostPre, isFollower, isFollowing, docPre, Boolean(activeAcc?.lastDmAt?.[username]), activeAcc) : null;
    const showFbOdds = Boolean(!prPre?.isPrRisk && !isSkipModelPill && fbOdds && (!curIntel.rec || curIntel.rec.label === '✓ Follow' || curIntel.rec.label === '🔒 Real Person' || curIntel.rec.label === '🔒 Story-Only Private'));
    const altPrePill = curGrid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' ');
    const wlPrePill = Array.isArray(activeAcc?.whitelist) && activeAcc.whitelist.includes(username);
    const curationPrePill = computeIntentionalFeedVerdict(stats, isFollower, isFollowing, lastPostPre, docPre, wlPrePill, altPrePill, activeAcc?.followedAt?.[username] || null, curGrid, Boolean(activeAcc?.lastDmAt?.[username]), Boolean(activeAcc?.followReasons?.[username]));
    const haloBroken = Boolean(curGrid.spikeDriven && curGrid.medianER !== null && ((stats.ratio || 0) >= 4 || prPre?.isPrRisk));
    const isReviewPill = Boolean(!prPre?.isPrRisk && !isSkipModelPill && !isFollowing && (prPre?.isPrReview || manualPrReview));
    const tone = (prPre?.isPrRisk || isSkipModelPill || haloBroken || curationPrePill?.tone === 'warn' || curIntel.rec?.tone === 'warn')
      ? 'warn'
      : isReviewPill
        ? 'review'
        : (showFbOdds ? fbOdds.tone : (curIntel.rec?.tone || curGrid.engagementTier?.tone || ''));
    recDot.className = `ig-insights-dot${tone === 'good' ? ' good' : tone === 'warn' ? ' warn' : tone === 'review' ? ' review' : ''}`;
    const erLabel = haloBroken
      ? `~${curGrid.medianER.toFixed(1)}% typical (${curGrid.sampledLikesCount}) ${arrow}`
      : (curGrid.engagementTier
          ? `${curGrid.engagementTier.label}${curGrid.sampledLikesCount ? ` (${curGrid.sampledLikesCount})` : ''} ${arrow}`
          : (stats.isPrivate && curGrid.totalTiles === 0 ? `🔒 Private ${arrow}` : `📊 Intel ${arrow}`));
    if (prPre?.isPrRisk) {
      recLabelNode.textContent = `⚠ PR Risk${stats.ratio !== null ? ` · ${stats.ratio.toFixed(1)}x` : ''} ${arrow}`;
      recBtn.title = prPre.reason;
    } else if (isSkipModelPill) {
      recLabelNode.textContent = `⚠ Skip: Model · ${stats.ratio.toFixed(1)}x ${arrow}`;
      recBtn.title = 'Model/pageant account with 0 mutuals & low follow-back value';
    } else if ((prPre?.isPrReview || manualPrReview) && !isFollowing) {
      recLabelNode.textContent = `⚖ PR Review ${arrow}`;
      recBtn.title = prPre?.reason || `Manually flagged (${activeAcc?.prReviewFlags?.[username]?.source || 'Grid'})`;
    } else if (showFbOdds) {
      recLabelNode.textContent = `${fbOdds.label}${stats.ratio !== null ? ` · ${stats.ratio.toFixed(1)}x` : ''} ${arrow}`;
      recBtn.title = fbOdds.warmUpTip || curIntel.rec?.reason || 'Follow-back likelihood';
    } else if (!isFollowing && (curIntel.rec?.label === 'Content Only' || curationPrePill?.label?.startsWith('⚠ Low Follow-Back Value'))) {
      const ratioStr = stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '';
      const erVal = curGrid.engagementRate !== null && curGrid.sampledLikesCount > 0
        ? (curGrid.spikeDriven && curGrid.medianER !== null ? curGrid.medianER : curGrid.engagementRate)
        : null;
      const erStr = erVal !== null ? `${curGrid.spikeDriven ? '~' : ''}${erVal.toFixed(1)}% ER` : (curGrid.engagementTier?.label || '');
      const isWarnRatio = (stats.ratio || 0) >= 8 || curationPrePill?.tone === 'warn';
      const parts = [ratioStr, erStr || (isWarnRatio ? 'Low Odds' : 'Content Only')].filter(Boolean);
      recLabelNode.textContent = `${isWarnRatio ? '⚠ ' : ''}${parts.join(' · ')} ${arrow}`;
      recBtn.title = curationPrePill?.reason || curIntel.rec?.reason || 'Click to expand Profile Intel';
    } else {
      recLabelNode.textContent = (!isFollowing && curIntel.rec)
        ? `${curIntel.rec.label} ${arrow}`
        : erLabel;
      recBtn.title = curIntel.rec?.reason || 'Click to expand Profile Intel';
    }
    const subWarn = section.querySelector('.ig-insights-substrip-warn');
    if (subWarn) subWarn.hidden = isOpen;
  };
  updateRecPill(grid, intel);

  // Auto-expand truncated bio ("... more") so full bio signals (PR Risk, Education, etc.) are scanned immediately
  const bioMoreBtn = Array.from(section.querySelectorAll('button, div[role="button"], span[role="button"]')).find((el) => {
    if (el.closest('.ig-insights-profile-bar, nav')) return false;
    return /^more$/i.test((el.textContent || '').trim());
  });
  if (bioMoreBtn && !bioMoreBtn.dataset.igInsightsExpanded) {
    bioMoreBtn.dataset.igInsightsExpanded = '1';
    bioMoreBtn.click();
    setTimeout(() => {
      if (getProfileUsernameFromPath() === username) {
        const oldBar = section.querySelector(`.ig-insights-profile-bar[data-user="${username}"]`);
        if (oldBar) {
          oldBar.remove();
          document.querySelectorAll('.ig-insights-intel-card').forEach((el) => el.remove());
          enhanceProfilePage();
        }
      }
    }, 180);
  }

  // Visual Follow Button Guard on PR Risk profiles & Auto-Queue followed PR Risk accounts
  const isWhitelistedBar = Array.isArray(activeAcc?.whitelist) && activeAcc.whitelist.includes(username);
  const prPreBar = detectPrRiskSignals(stats, grid.tileEntries.map((e) => e.tile.querySelector('img')?.alt || '').join(' '), grid, isFollower);
  const manualPr = Boolean(activeAcc?.prFlags?.[username] || activeAcc?.tags?.[username] === 'PR Risk');
  const manualPrReviewBar = Boolean(activeAcc?.prReviewFlags?.[username] || activeAcc?.tags?.[username] === 'PR Review');
  const isReviewGuard = Boolean((prPreBar?.isPrReview || manualPrReviewBar) && !prPreBar?.isPrRisk && !manualPr && !isWhitelistedBar);
  activeProfileIsPrRisk = Boolean((prPreBar?.isPrRisk || manualPr || (currentPrefs.strictPrGuard && isReviewGuard)) && !isWhitelistedBar);
  if (currentPrefs.autoBlurPr && (activeProfileIsPrRisk || isReviewGuard)) {
    document.documentElement.classList.add('ig-insights-blur-grid');
  }
  const isCraftAutoGuard = /\b(dr\.|mbbs|md|phd|hospital|surgery|intern|artist|painting|sketch|commissions?|photography|writer|author|engineer|developer)\b/i.test(`${stats.displayName || ''}\n${stats.bioText || ''}`);
  if (prPreBar?.isPrRisk && isFollowing && !isFollower && !isCraftAutoGuard && !isWhitelistedBar && (!activeAcc?.prAutoFlags?.[username] || !activeAcc?.tags?.[username])) {
    const nowTs = Date.now();
    window.__odysseyCore?.sendStatePatch?.({
      op: 'mergeAccountMap',
      mapKey: 'prAutoFlags',
      set: { [username]: nowTs },
      preserveExisting: true,
    }).catch(() => {});
    if (!activeAcc?.tags?.[username]) {
      window.__odysseyCore?.sendStatePatch?.({ op: 'toggleTag', username, tag: 'Unfollow', toggle: false }).catch(() => {});
      window.__odysseyCore?.sendStatePatch?.({ op: 'mergeAccountMap', mapKey: 'autoTaggedUnfollow', set: { [username]: 1 } }).catch(() => {});
    }
  } else if (!prPreBar?.isPrRisk && activeAcc?.prAutoFlags?.[username]) {
    window.__odysseyCore?.sendStatePatch?.({ op: 'mergeAccountMap', mapKey: 'prAutoFlags', remove: [username] }).catch(() => {});
    if (activeAcc?.autoTaggedUnfollow?.[username]) {
      if (activeAcc?.tags?.[username] === 'Unfollow') {
        window.__odysseyCore?.sendStatePatch?.({ op: 'toggleTag', username, tag: 'Unfollow', toggle: true }).catch(() => {});
      }
      window.__odysseyCore?.sendStatePatch?.({ op: 'mergeAccountMap', mapKey: 'autoTaggedUnfollow', remove: [username] }).catch(() => {});
    }
  }
  if (prPreBar?.isPrRisk) knownPrRiskUsers.add(username);
  else if (prPreBar?.isPrReview) knownPrReviewUsers.add(username);
  if ((prPreBar?.isPrRisk || prPreBar?.isPrReview) && ((grid.seenAltCount || 0) >= 4 || prPreBar?.isPrRisk)) {
    const prevSavedRisk = activeAcc?.gridRiskCache?.[username];
    if (!prevSavedRisk || Boolean(prevSavedRisk.isPrRisk) !== Boolean(prPreBar.isPrRisk)) {
      const nextRiskEntry = {
        isPrRisk: Boolean(prPreBar.isPrRisk),
        isPrReview: Boolean(prPreBar.isPrReview),
        reason: prPreBar.reason || '',
        updatedAt: Date.now(),
      };
      knownGridRiskCache.set(username, nextRiskEntry);
      window.__odysseyCore?.sendStatePatch?.({
        op: 'mergeAccountMap',
        mapKey: 'gridRiskCache',
        set: { [username]: nextRiskEntry },
      }).catch(() => {});
    }
  }

  // Guard "Suggested for you" Follow buttons on PR Risk profiles or explicit adult-brand suggestions
  document.querySelectorAll('main button').forEach((sBtn) => {
    if (sBtn.closest('header, .ig-insights-profile-bar, .ig-insights-intel-card') || sBtn.dataset.igInsightsSugGuard) return;
    if (!/^Follow$/i.test((sBtn.textContent || '').trim())) return;
    const card = sBtn.closest('li, div[role="listitem"]') || sBtn.parentElement?.parentElement;
    const cardLink = card?.querySelector('a[href^="/"]');
    const sugHandle = (cardLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
    const isAdultSug = /(brazzers|naughtyamerica|onlyfans|fansly|chaturbate|pornhub|xvideos|stripchat|myfreecams)/i.test(sugHandle);
    if (activeProfileIsPrRisk || isAdultSug) {
      sBtn.dataset.igInsightsSugGuard = '1';
      sBtn.style.border = '2px solid #ef4444';
      sBtn.title = '⚠ PR Risk suggestion — public Follow requires confirmation';
      if (card) card.style.opacity = '0.72';
      bindPrRiskClickGuard(sBtn, 'Following suggested account', sugHandle || username, true);
    }
  });

  // Auto-track Follow button click for 7-day Follow-Back Grace Window
  header.querySelectorAll('button').forEach((btn) => {
    if (btn.closest('.ig-insights-profile-bar') || btn.dataset.igInsightsFollowBound) return;
    const txt = (btn.textContent || '').trim();
    if (/^(Follow|Follow Back)$/i.test(txt)) {
      if (activeProfileIsPrRisk && !isFollowing) {
        btn.style.border = '2px solid #ef4444';
        btn.style.boxShadow = '0 0 0 1px rgba(239, 68, 68, 0.35)';
        btn.title = '⚠ PR Risk — consider Save (private watchlist) instead of public Follow';
        bindPrRiskClickGuard(btn, 'Following', username);
      } else if (isReviewGuard && !isFollowing) {
        btn.style.border = '2px solid #f59e0b';
        btn.style.boxShadow = '0 0 0 1px rgba(245, 158, 11, 0.3)';
        btn.title = '⚖ PR Review — following is public; review grid before following';
      }
      btn.dataset.igInsightsFollowBound = '1';
      btn.addEventListener('click', async () => {
        try {
          const nowTs = Date.now();
          const hrNow = new Date().getHours();
          const isOffHours = hrNow >= 23 || hrNow < 5;
          await window.__odysseyCore?.sendStatePatch?.({
            op: 'mergeAccountMap',
            mapKey: 'followedAt',
            set: { [username]: nowTs },
          });
          await window.__odysseyCore?.sendStatePatch?.({
            op: 'mergeAccountMap',
            mapKey: 'followReasons',
            preserveExisting: true,
            set: { [username]: `Auto: ${new Date(nowTs).toLocaleDateString()} (${document.referrer ? 'Link' : 'Profile'})` },
          });
          if (isOffHours && !stats.hasMutuals) {
            await window.__odysseyCore?.sendStatePatch?.({
              op: 'mergeAccountMap',
              mapKey: 'offHoursFollows',
              set: { [username]: nowTs },
            });
            if (currentPrefs.offHoursGuard !== false) {
              showInsightsToast(`🌙 Off-Hours Follow logged: @${username}`);
            }
          }
          const reason = (isOffHours && !stats.hasMutuals) ? 'Off-Hours Follow' : (lastFollowSource || '');
          if (reason) {
            await window.__odysseyCore?.sendStatePatch?.({
              op: 'mergeAccountMap',
              mapKey: 'followReasons',
              set: { [username]: reason },
              preserveExisting: true,
            });
          }
          await syncLatestSnapshotUser(username, { addFollowing: true });
        } catch {}
      });
    }
  });

  const toggleGridBadges = async (mode = 'badges') => {
    if (mode === 'refresh') {
      refreshIntelView();
      return;
    }
    await togglePrefKey('gridBadges');
  };
  const refreshIntelView = () => {
    const freshGrid = scanVisibleProfileGrid(username, stats.followers);
    const freshIntel = computeProfileIntel(stats, freshGrid, isFollower, isFollowing);
    updateRecPill(freshGrid, freshIntel);
    renderGridPostBadges(username, stats, freshGrid, refreshIntelView);
    if (intelCardEl && intelCardEl.isConnected) {
      const nextCard = buildIntelCard(username, stats, freshGrid, freshIntel, deltas, activeAcc, isFollower, isFollowing, toggleGridBadges);
      intelCardEl.replaceWith(nextCard);
      intelCardEl = nextCard;
    }
    const refreshStatusText = (recLabelNode.textContent || '').replace(/[▴▾]/g, '').trim();
    const refreshIsWarn = recDot.classList.contains('warn');
    updateStickyScrollBar(username, refreshStatusText, refreshIsWarn);
  };
  activeProfileRefreshFn = { username, prevCount: grid.seenAltCount || 0, fn: refreshIntelView };
  if (!window.__igInsightsScrollPrBound) {
    window.__igInsightsScrollPrBound = true;
    let scrollTimer = null;
    window.addEventListener('scroll', () => {
      const curUserNow = getProfileUsernameFromPath();
      if (!curUserNow || window.scrollY <= 420) {
        updateStickyScrollBar('', '', false);
      }
      if (!activeProfileRefreshFn || scrollTimer) return;
      scrollTimer = setTimeout(() => {
        scrollTimer = null;
        if (!activeProfileRefreshFn) return;
        const curUser = getProfileUsernameFromPath();
        if (curUser !== activeProfileRefreshFn.username) {
          updateStickyScrollBar('', '', false);
          return;
        }
        activeProfileRefreshFn.fn();
        activeProfileRefreshFn.prevCount = (profileAltCache.get(curUser) || new Map()).size;
      }, 380);
    }, { passive: true });
  }

  const openIntelCard = () => {
    const freshGrid = scanVisibleProfileGrid(username, stats.followers);
    const freshIntel = computeProfileIntel(stats, freshGrid, isFollower, isFollowing);
    intelCardEl = buildIntelCard(username, stats, freshGrid, freshIntel, deltas, activeAcc, isFollower, isFollowing, toggleGridBadges);
    bar.insertAdjacentElement('afterend', intelCardEl);
    openIntelForUser = username;
    updateRecPill(freshGrid, freshIntel);
  };

  recBtn.addEventListener('click', () => {
    if (intelCardEl && intelCardEl.isConnected) {
      intelCardEl.remove();
      intelCardEl = null;
      openIntelForUser = null;
      updateRecPill(scanVisibleProfileGrid(username, stats.followers), intel);
      return;
    }
    openIntelCard();
  });
  bar.appendChild(recBtn);
  const isSimpleMode = currentPrefs.uiMode === 'simple';
  if (!isSimpleMode && !(stats.isPrivate && grid.totalTiles === 0) && grid.totalTiles > 0) {
    const quickScanBtn = document.createElement('button');
    quickScanBtn.type = 'button';
    quickScanBtn.className = 'ig-insights-seg-item';
    quickScanBtn.textContent = grid.sampledLikesCount > 0 ? `⚡${grid.sampledLikesCount}` : '⚡';
    quickScanBtn.title = 'Scan visible grid posts for instant ER badges';
    quickScanBtn.addEventListener('click', () => {
      quickScanBtn.textContent = '…';
      quickScanBtn.disabled = true;
      autoSweepVisibleGrid(username, () => {
        quickScanBtn.disabled = false;
        refreshIntelView('refresh');
      });
    });
    bar.appendChild(quickScanBtn);
  }
  const pinnedBarCount = grid.tileEntries.filter((e) => e.isPinned).length;
  if (!isSimpleMode && pinnedBarCount > 0) {
    const pinChip = document.createElement('span');
    pinChip.className = 'ig-insights-seg-item';
    pinChip.style.cursor = 'default';
    pinChip.textContent = `📌${pinnedBarCount}`;
    pinChip.title = `${pinnedBarCount} pinned post${pinnedBarCount === 1 ? '' : 's'} at top of grid`;
    bar.appendChild(pinChip);
  }
  if (!isSimpleMode && (stats.collabSignals || stats.email)) {
    const collabChip = document.createElement('span');
    collabChip.className = 'ig-insights-seg-item active';
    collabChip.style.cursor = 'default';
    collabChip.textContent = '💼';
    collabChip.title = 'Bio signals collab / business inquiries open';
    bar.appendChild(collabChip);
  }
  if (openIntelForUser === username) {
    queueMicrotask(() => {
      if (bar.isConnected && !intelCardEl) openIntelCard();
    });
  }

  renderGridPostBadges(username, stats, grid, refreshIntelView);
  maybeAutoSweepGrid(username, stats, grid, refreshIntelView);

  const savedList = Array.isArray(activeAcc?.savedProfiles) ? activeAcc.savedProfiles : [];
  const isSaved = savedList.some((p) => p.username === username);
  const saveCrmBtn = document.createElement('button');
  saveCrmBtn.type = 'button';
  const coolingOff = !isFollowing && !isFollower && ((stats.ratio || 0) >= 2.5 || prPreBar?.isPrRisk);
  saveCrmBtn.className = `ig-insights-seg-item${coolingOff && !isSaved ? ' active' : ''}`;
  saveCrmBtn.textContent = isSaved ? '✓ Saved' : 'Save';
  saveCrmBtn.title = isSaved
    ? 'Saved privately in local Watchlist (not on your public Following list)'
    : coolingOff
      ? '⏳ 24h Cooling-Off Rule: Save privately first instead of impulse-following publicly'
      : 'Save privately to local Watchlist without following publicly';
  saveCrmBtn.addEventListener('click', async () => {
    try {
      const freshGrid = scanVisibleProfileGrid(username, stats.followers);
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'toggleSavedProfile',
        username,
        profile: {
          username,
          href: `https://www.instagram.com/${encodeURIComponent(username)}/`,
          timestamp: Math.floor(Date.now() / 1000),
          followers: stats.followers,
          er: freshGrid.engagementRate !== null ? Number(freshGrid.engagementRate.toFixed(2)) : null,
          avgLikes: freshGrid.avgLikes !== null ? Math.round(freshGrid.avgLikes) : null,
          email: stats.email || '',
          link: stats.externalLinks?.[0]?.href || '',
        },
      });
    } catch {
      // ignore
    }
  });
  bar.appendChild(saveCrmBtn);

  const tagSel = document.createElement('select');
  const currentTag = activeAcc?.tags?.[username] || '';
  tagSel.className = `ig-insights-seg-select${currentTag ? ' has-tag' : ''}`;
  tagSel.title = currentTag ? `Tag: ${currentTag}` : 'Assign CRM/vibe tag';
  for (const optVal of ['', 'PR Risk', 'PR Review', 'Muted', 'Inner Circle', 'Vibe', 'Looks', 'Fitness', 'Clean Eats', 'Grooming', 'Work-Life', 'Prospect', 'Outreach Sent', 'Negotiating', 'Contracted', 'Posted / UGC', 'Client', 'Private', 'Keep', 'Unfollow', 'Celebrity', 'Inactive']) {
    const opt = document.createElement('option');
    opt.value = optVal;
    opt.textContent = optVal || '+ Tag';
    opt.selected = currentTag === optVal;
    tagSel.appendChild(opt);
  }
  tagSel.addEventListener('change', async () => {
    tagSel.classList.toggle('has-tag', Boolean(tagSel.value));
    tagSel.title = tagSel.value ? `Tag: ${tagSel.value}` : 'Assign CRM/vibe tag';
    try {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'setProfileTag',
        username,
        tag: tagSel.value,
      });
    } catch {
      // ignore
    }
  });
  bar.appendChild(tagSel);

  const existingNote = activeAcc?.notes?.[username] || '';
  const existingDossier = activeAcc?.dossiers?.[username] || {};
  const hasDossier = Boolean(
    existingNote || existingDossier.schoolWork || existingDossier.birthday || existingDossier.relationship || existingDossier.likesDislikes
  );
  const noteBtn = document.createElement('button');
  noteBtn.type = 'button';
  noteBtn.className = `ig-insights-seg-item${hasDossier ? ' active' : ''}`;
  noteBtn.appendChild(document.createTextNode('✎'));
  if (hasDossier) {
    const nDot = document.createElement('span');
    nDot.className = 'ig-insights-note-dot';
    noteBtn.appendChild(nDot);
  }
  noteBtn.title = existingNote ? `Note: ${existingNote}` : hasDossier ? 'Dossier saved (click to edit)' : `Add local dossier / note for @${username}`;
  noteBtn.addEventListener('click', () => {
    openInlineModal({
      title: `Local Dossier — @${username}`,
      fields: [
        { key: 'schoolWork', label: 'College / School / Work', type: 'text', value: existingDossier.schoolWork || '', placeholder: 'e.g. JU, St. Xavier\'s, Software Engineer' },
        { key: 'birthday', label: 'Birthday / Age', type: 'text', value: existingDossier.birthday || '', placeholder: 'e.g. 14 Oct · ~24' },
        { key: 'relationship', label: 'Relationship Status', type: 'text', value: existingDossier.relationship || '', placeholder: 'e.g. Single, Married, Taken' },
        { key: 'likesDislikes', label: 'Likes / Dislikes', type: 'text', value: existingDossier.likesDislikes || '', placeholder: 'e.g. Likes coffee, cats; dislikes clubs' },
        { key: 'note', label: 'Notes (stored locally)', type: 'textarea', value: existingNote, placeholder: 'Collab details, context, how you met...' },
      ],
      onSave: async (vals) => {
        const nextNote = String(vals.note || '').trim();
        const nextDossier = {
          schoolWork: String(vals.schoolWork || '').trim(),
          birthday: String(vals.birthday || '').trim(),
          relationship: String(vals.relationship || '').trim(),
          likesDislikes: String(vals.likesDislikes || '').trim(),
        };
        const anyDossier = Object.values(nextDossier).some(Boolean);
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, notes: {}, dossiers: {}, savedProfiles: [] }], activeAccountId: 'default' };
        const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
        const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
        if (!acc) return;
        acc.notes = acc.notes || {};
        acc.dossiers = acc.dossiers || {};
        if (nextNote) acc.notes[username] = nextNote;
        else delete acc.notes[username];
        if (anyDossier) acc.dossiers[username] = nextDossier;
        else delete acc.dossiers[username];
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      },
      onDelete: hasDossier ? async () => {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        let changed = false;
        if (acc?.notes?.[username]) { delete acc.notes[username]; changed = true; }
        if (acc?.dossiers?.[username]) { delete acc.dossiers[username]; changed = true; }
        if (changed) await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      } : null,
    });
  });
  bar.appendChild(noteBtn);

  const copyHandleBtn = document.createElement('button');
  copyHandleBtn.type = 'button';
  copyHandleBtn.className = 'ig-insights-seg-item';
  copyHandleBtn.textContent = '@';
  copyHandleBtn.title = `Copy @${username}`;
  copyHandleBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(`@${username}`);
      copyHandleBtn.textContent = '✓';
      setTimeout(() => { copyHandleBtn.textContent = '@'; }, 1200);
    } catch {
      // ignore
    }
  });
  bar.appendChild(copyHandleBtn);

  if (activeProfileIsPrRisk || isReviewGuard) {
    const blurBarBtn = document.createElement('button');
    blurBarBtn.type = 'button';
    blurBarBtn.className = `ig-insights-seg-item${document.documentElement.classList.contains('ig-insights-blur-grid') ? ' active' : ''}`;
    blurBarBtn.textContent = '🙈';
    blurBarBtn.title = 'Toggle Safe Blur on grid photos (Shift+click to toggle Auto-Blur on PR profiles)';
    blurBarBtn.addEventListener('click', async (e) => {
      const next = !document.documentElement.classList.contains('ig-insights-blur-grid');
      document.documentElement.classList.toggle('ig-insights-blur-grid', next);
      blurBarBtn.classList.toggle('active', next);
      if (e.shiftKey) {
        await togglePrefKey('autoBlurPr');
        showInsightsToast(currentPrefs.autoBlurPr ? '🙈 Auto-Blur enabled for PR Risk/Review' : '👁 Auto-Blur disabled');
      }
    });
    bar.appendChild(blurBarBtn);
  }

  section.appendChild(bar);

  section.querySelectorAll('.ig-insights-substrip').forEach((el) => el.remove());
  const showHighRatioWarn = !isFollowing && !isFollower && (stats.ratio || 0) >= 8;
  const showMutualChip = (stats.mutualCount || 0) >= 3;
  const isDatingRed = Boolean(isPrRisk || (Number.isFinite(stats.ratio) && stats.ratio > 10));
  const isDatingGreen = !isDatingRed && Boolean((isFollower || stats.mutualCount > 0) && (!Number.isFinite(stats.ratio) || stats.ratio <= 3));
  const datingVerdict = isDatingRed
    ? { label: '🚩 Red Flag', cls: 'warn', tip: isPrRisk ? 'PR Risk flagged — avoid public chasing' : `High ${stats.ratio.toFixed(1)}x one-way ratio` }
    : isDatingGreen
      ? { label: '💚 Green Flag', cls: '', tip: 'Balanced ratio + mutual/follower connection' }
      : { label: '💛 Mixed', cls: '', tip: 'Moderate ratio — check DM effort before investing' };

  if (showHighRatioWarn || showMutualChip || username) {
    const subStrip = document.createElement('div');
    subStrip.className = 'ig-insights-substrip';
    const datingChip = document.createElement('span');
    datingChip.className = `ig-insights-substrip-chip${datingVerdict.cls ? ` ${datingVerdict.cls}` : ''}`;
    datingChip.textContent = datingVerdict.label;
    datingChip.title = datingVerdict.tip;
    subStrip.appendChild(datingChip);

    const dateTagBtn = document.createElement('button');
    dateTagBtn.type = 'button';
    dateTagBtn.className = 'ig-insights-substrip-chip';
    dateTagBtn.style.cursor = 'pointer';
    const curDateTag = activeAcc?.tags?.[username] || '';
    dateTagBtn.textContent = curDateTag === 'Green Flag' ? '💚 Saved: Date' : (curDateTag === 'Pass' ? '🚩 Saved: Pass' : '💚/🚩 Mark');
    dateTagBtn.title = 'Click to cycle private dating tag (Green Flag / Pass)';
    dateTagBtn.addEventListener('click', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY];
        const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
        if (!acc) return;
        acc.tags = acc.tags || {};
        const nextTag = acc.tags[username] === 'Green Flag' ? 'Pass' : 'Green Flag';
        acc.tags[username] = nextTag;
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        dateTagBtn.textContent = nextTag === 'Green Flag' ? '💚 Saved: Date' : '🚩 Saved: Pass';
        showInsightsToast(`${nextTag === 'Green Flag' ? '💚' : '🚩'} Marked @${username} -> ${nextTag}`);
      } catch {}
    });
    subStrip.appendChild(dateTagBtn);

    if (showHighRatioWarn) {
      const warnChip = document.createElement('span');
      warnChip.className = 'ig-insights-substrip-chip warn ig-insights-substrip-warn';
      warnChip.hidden = Boolean(intelCardEl && intelCardEl.isConnected);
      warnChip.textContent = `⚠ ${stats.ratio.toFixed(1)}x One-Way · Low Follow-Back Odds`;
      warnChip.title = 'High follower-to-following ratio — consider Save instead of public Follow';
      subStrip.appendChild(warnChip);
    }
    if (showMutualChip) {
      const mutChip = document.createElement('span');
      mutChip.className = 'ig-insights-substrip-chip';
      mutChip.textContent = `👥 ${stats.mutualCount}+ Mutuals`;
      mutChip.title = 'Mutual connections visible in your circle';
      subStrip.appendChild(mutChip);
    }
    section.appendChild(subStrip);
  }
}

function enhanceStoryMentions() {
  const isStory = window.location.pathname.startsWith('/stories');
  document.documentElement.classList.toggle('ig-insights-on-stories', isStory);
  if (!isStory) return;

  const section = document.querySelector('section');
  if (!section) return;

  const reserved = new Set(['stories', 'explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'notifications']);
  const mentionLinks = Array.from(section.querySelectorAll('a[href^="/"]')).filter((a) => {
    if (a.closest('header') || a.closest('.ig-insights-story-mentions')) return false;
    const parts = a.getAttribute('href').split('?')[0].split('/').filter(Boolean);
    return parts.length === 1 && !reserved.has(parts[0].toLowerCase());
  });

  // Ensure native mention sticker overlays aren't blocked by video controls or story tap-next handlers
  for (const a of mentionLinks) {
    if (!a.dataset.igInsightsMentionBound) {
      a.dataset.igInsightsMentionBound = '1';
      a.style.pointerEvents = 'auto';
      a.style.zIndex = '9998';
      a.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    }
  }

  // Also surface clickable @mention pills at the top-left of the story video
  const video = section.querySelector('video');
  if (!video || mentionLinks.length === 0) return;
  const container = ensureRelativeContainer(video);
  if (!container) return;

  const usernames = Array.from(
    new Set(
      mentionLinks.map((a) => a.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0].toLowerCase())
    )
  );
  const key = usernames.join(',');
  const existingBar = container.querySelector(':scope > .ig-insights-story-mentions');
  if (existingBar && existingBar.dataset.mentions === key) return;
  if (existingBar) existingBar.remove();

  const bar = document.createElement('div');
  bar.className = 'ig-insights-story-mentions';
  bar.dataset.mentions = key;
  for (const u of usernames) {
    const link = document.createElement('a');
    link.href = `https://www.instagram.com/${encodeURIComponent(u)}/`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'ig-insights-pill-btn';
    link.style.textDecoration = 'none';
    link.textContent = `@${u} ↗`;
    link.addEventListener('click', (e) => e.stopPropagation());
    bar.appendChild(link);
  }
  container.appendChild(bar);
}

function applyDesktopPrefs(prefs = {}) {
  currentPrefs = { ...currentPrefs, ...prefs };
  const root = document.documentElement;
  const onDirect = window.location.pathname.startsWith('/direct');
  root.classList.toggle('ig-insights-on-direct', onDirect);
  for (const [key, cls] of Object.entries(CLASS_MAP)) {
    root.classList.toggle(cls, Boolean(currentPrefs[key]));
  }
  if (document.body) {
    document.body.classList.toggle('odyssey-density-ghost', cachedState?.odysseyPrefs?.uiDensity === 'ghost');
  }
  scanMediaElements();
  syncCreatorDrawerFab();
  if (onDirect && typeof scanDmScamAndCache === 'function') scanDmScamAndCache();
}

function openPhotoLightbox(srcOrList, startIndex = 0) {
  const list = Array.isArray(srcOrList) ? srcOrList.filter(Boolean) : [srcOrList].filter(Boolean);
  if (list.length === 0) return;

  let currentIndex = Math.max(0, Math.min(startIndex, list.length - 1));
  const existing = document.querySelector('.ig-insights-lightbox');
  if (existing) existing.remove();

  document.documentElement.classList.add('ig-insights-lightbox-open');
  const overlay = document.createElement('div');
  overlay.className = 'ig-insights-lightbox';

  const img = document.createElement('img');
  img.src = list[currentIndex];
  img.alt = 'Full-window photo preview';
  img.draggable = false;

  let scale = 1;
  let panX = 0;
  let panY = 0;
  let isDragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let panStartX = 0;
  let panStartY = 0;
  let lastSwipeAt = 0;

  const zoomReadout = document.createElement('span');
  zoomReadout.className = 'ig-insights-lightbox-zoom-val';

  const clampPan = () => {
    if (scale <= 1.01) {
      panX = 0;
      panY = 0;
      return;
    }
    const maxX = ((img.clientWidth || window.innerWidth * 0.8) * (scale - 1)) / 2 + 120;
    const maxY = ((img.clientHeight || window.innerHeight * 0.8) * (scale - 1)) / 2 + 120;
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  };

  const applyTransform = (animate = false) => {
    clampPan();
    img.style.transition = animate ? 'transform 0.16s ease' : 'none';
    img.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    img.style.cursor = scale > 1.01 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in';
    zoomReadout.textContent = `${scale.toFixed(1)}x`;
  };

  const setZoomAt = (nextScale, clientX = window.innerWidth / 2, clientY = window.innerHeight / 2, animate = false) => {
    const clamped = Math.max(1, Math.min(5, nextScale));
    if (clamped <= 1.02) {
      scale = 1;
      panX = 0;
      panY = 0;
      applyTransform(animate);
      return;
    }
    const cx = clientX - window.innerWidth / 2;
    const cy = clientY - window.innerHeight / 2;
    const factor = clamped / scale;
    panX = cx - (cx - panX) * factor;
    panY = cy - (cy - panY) * factor;
    scale = clamped;
    applyTransform(animate);
  };

  img.addEventListener('click', (e) => {
    e.stopPropagation();
    if (dragMoved) {
      dragMoved = false;
      return;
    }
  });

  img.addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (scale > 1.05) setZoomAt(1, e.clientX, e.clientY, true);
    else setZoomAt(2.5, e.clientX, e.clientY, true);
  });

  img.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || scale <= 1.01) return;
    e.preventDefault();
    e.stopPropagation();
    isDragging = true;
    dragMoved = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    panStartX = panX;
    panStartY = panY;
    img.setPointerCapture?.(e.pointerId);
    applyTransform(false);
  });

  img.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
    panX = panStartX + dx;
    panY = panStartY + dy;
    applyTransform(false);
  });

  const endDrag = () => {
    if (!isDragging) return;
    isDragging = false;
    applyTransform(false);
  };
  img.addEventListener('pointerup', endDrag);
  img.addEventListener('pointercancel', endDrag);

  overlay.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      const next = scale * Math.exp(-e.deltaY * 0.012);
      setZoomAt(next, e.clientX, e.clientY, false);
      return;
    }
    if (scale > 1.01) {
      panX -= e.deltaX;
      panY -= e.deltaY;
      applyTransform(false);
      return;
    }
    if (list.length > 1 && Math.abs(e.deltaX) > 36 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.4) {
      const now = Date.now();
      if (now - lastSwipeAt > 480) {
        lastSwipeAt = now;
        updateSlide(e.deltaX > 0 ? currentIndex + 1 : currentIndex - 1);
      }
    }
  }, { passive: false });

  const counterEl = document.createElement('div');
  counterEl.className = 'ig-insights-lightbox-counter';

  const updateSlide = (nextIdx) => {
    currentIndex = (nextIdx + list.length) % list.length;
    setZoomAt(1, window.innerWidth / 2, window.innerHeight / 2, false);
    img.src = list[currentIndex];
    counterEl.textContent = `${currentIndex + 1} / ${list.length}`;
  };

  const closeBtn = document.createElement('button');
  closeBtn.className = 'ig-insights-lightbox-close';
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close photo viewer');

  const close = () => {
    overlay.remove();
    document.documentElement.classList.remove('ig-insights-lightbox-open');
    window.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === '0') setZoomAt(1, window.innerWidth / 2, window.innerHeight / 2, true);
    if (e.key === '+' || e.key === '=') setZoomAt(scale + 0.5, window.innerWidth / 2, window.innerHeight / 2, true);
    if (e.key === '-') setZoomAt(scale - 0.5, window.innerWidth / 2, window.innerHeight / 2, true);
    if (list.length > 1 && e.key === 'ArrowLeft') updateSlide(currentIndex - 1);
    if (list.length > 1 && e.key === 'ArrowRight') updateSlide(currentIndex + 1);
  };

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });
  overlay.addEventListener('click', () => {
    if (dragMoved) {
      dragMoved = false;
      return;
    }
    close();
  });
  window.addEventListener('keydown', onKey);

  const zoomHud = document.createElement('div');
  zoomHud.className = 'ig-insights-lightbox-zoom-hud';
  zoomHud.addEventListener('click', (e) => e.stopPropagation());
  const mkZoomBtn = (txt, title, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = txt;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  zoomHud.append(
    mkZoomBtn('−', 'Zoom out (-)', () => setZoomAt(scale - 0.5, window.innerWidth / 2, window.innerHeight / 2, true)),
    zoomReadout,
    mkZoomBtn('+', 'Zoom in (+)', () => setZoomAt(scale + 0.5, window.innerWidth / 2, window.innerHeight / 2, true)),
    mkZoomBtn('Reset', 'Reset zoom (0)', () => setZoomAt(1, window.innerWidth / 2, window.innerHeight / 2, true))
  );
  applyTransform(false);

  overlay.appendChild(img);
  overlay.appendChild(zoomHud);

  if (list.length > 1) {
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'ig-insights-lightbox-nav prev';
    prevBtn.textContent = '‹';
    prevBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      updateSlide(currentIndex - 1);
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ig-insights-lightbox-nav next';
    nextBtn.textContent = '›';
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      updateSlide(currentIndex + 1);
    });

    counterEl.textContent = `${currentIndex + 1} / ${list.length}`;
    overlay.appendChild(prevBtn);
    overlay.appendChild(nextBtn);
    overlay.appendChild(counterEl);
  }

  if (currentPrefs.saveMedia) {
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ig-insights-pill-btn';
    saveBtn.textContent = '↓ Save';
    saveBtn.style.position = 'fixed';
    saveBtn.style.top = '18px';
    saveBtn.style.right = '70px';
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadMediaUrl(list[currentIndex], 'jpg');
    });
    overlay.appendChild(saveBtn);
  }
  overlay.appendChild(closeBtn);
  document.body.appendChild(overlay);
}

async function downloadMediaUrl(url, ext) {
  if (!url || url.startsWith('blob:')) {
    window.alert('This video uses a chunked browser stream (MSE). You can download your own original media via Meta Accounts Center Export.');
    return;
  }
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `ig-media-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function ensureRelativeContainer(el) {
  const parent = el.parentElement;
  if (!parent) return null;
  const style = window.getComputedStyle(parent);
  if (style.position === 'static') {
    parent.style.position = 'relative';
  }
  return parent;
}

function resolveVisiblePhotoSrc(bar, fallbackImg) {
  const scope =
    bar.closest('div[role="presentation"]') ||
    bar.closest('article') ||
    bar.parentElement ||
    fallbackImg?.closest('div[role="presentation"], article') ||
    fallbackImg?.parentElement ||
    document.documentElement;

  const rectTarget = bar.parentElement || fallbackImg?.parentElement || document.documentElement;
  const scopeRect = rectTarget.getBoundingClientRect();
  const imgs = Array.from(scope.querySelectorAll('img')).filter((el) => {
    if (el.closest('header') || /profile picture/i.test(el.alt || '')) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 200 && r.height >= 200;
  });

  let bestImg = fallbackImg;
  let bestArea = -1;

  for (const el of imgs) {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      continue;
    }
    const r = el.getBoundingClientRect();
    const xOverlap = Math.max(0, Math.min(r.right, scopeRect.right, window.innerWidth) - Math.max(r.left, scopeRect.left, 0));
    const yOverlap = Math.max(0, Math.min(r.bottom, scopeRect.bottom, window.innerHeight) - Math.max(r.top, scopeRect.top, 0));
    const area = xOverlap * yOverlap;
    if (area > bestArea) {
      bestArea = area;
      bestImg = el;
    }
  }

  return bestImg ? (bestImg.currentSrc || bestImg.src) : '';
}

function resolveCarouselGallery(bar, fallbackImg) {
  const activeSrc = resolveVisiblePhotoSrc(bar, fallbackImg);
  const scope =
    bar.closest('div[role="presentation"]') ||
    bar.closest('article') ||
    bar.parentElement ||
    fallbackImg?.closest('div[role="presentation"], article') ||
    fallbackImg?.parentElement ||
    document.documentElement;

  const srcs = Array.from(
    new Set(
      Array.from(scope.querySelectorAll('img'))
        .filter((el) => {
          if (el.closest('header') || /profile picture/i.test(el.alt || '')) return false;
          const r = el.getBoundingClientRect();
          return r.width >= 200 && r.height >= 200;
        })
        .map((el) => el.currentSrc || el.src)
        .filter(Boolean)
    )
  );
  if (srcs.length === 0 && activeSrc) return { list: [activeSrc], index: 0 };
  const idx = Math.max(0, srcs.indexOf(activeSrc));
  return { list: srcs, index: idx };
}

function attachPhotoControls(img) {
  if (img.dataset.igInsightsBound) return;
  const rect = img.getBoundingClientRect();
  if (rect.width < 220 || rect.height < 220) return;
  // Never attach to profile/repost avatars or profile grid thumbnails (Z key zooms grid tiles)
  if (img.closest('header') || /profile picture/i.test(img.alt || '')) return;
  if (img.closest('main a[href*="/p/"], main a[href*="/reel/"]') && !img.closest('article, div[role="dialog"]')) return;

  const host = img.closest('article') || img.closest('div[role="dialog"]');
  const container = host || ensureRelativeContainer(img);
  if (!container) return;
  if (host && window.getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }
  img.dataset.igInsightsBound = '1';

  const postScope = img.closest('article') || img.closest('div[role="presentation"]') || container;
  if (postScope.querySelector('.ig-insights-media-bar')) return;

  const bar = document.createElement('div');
  bar.className = 'ig-insights-media-bar';

  if (currentPrefs.photoViewer) {
    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'ig-insights-pill-btn';
    zoomBtn.textContent = '⤢ Zoom';
    zoomBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const gal = resolveCarouselGallery(bar, img);
      openPhotoLightbox(gal.list, gal.index);
    });
    bar.appendChild(zoomBtn);
  }
  if (currentPrefs.saveMedia) {
    const galAll = resolveCarouselGallery(bar, img);
    if (galAll.list.length > 1) {
      const saveAllBtn = document.createElement('button');
      saveAllBtn.type = 'button';
      saveAllBtn.className = 'ig-insights-pill-btn';
      saveAllBtn.textContent = `⬇ All (${galAll.list.length})`;
      saveAllBtn.title = 'Download all loaded slides in this carousel';
      saveAllBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        galAll.list.forEach((src, idx) => {
          setTimeout(() => {
            const a = document.createElement('a');
            a.href = src;
            a.download = `ig-slide-${idx + 1}.jpg`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.click();
          }, idx * 180);
        });
        showInsightsToast(`⬇ Saving ${galAll.list.length} carousel slides`);
      });
      bar.appendChild(saveAllBtn);
    }
  }

  container.addEventListener('mouseenter', () => {
    lastHoveredMediaBar = bar;
  });
  if (bar.children.length > 0) {
    container.appendChild(bar);
  } else {
    bar.style.display = 'none';
    container.appendChild(bar);
  }
}

function attachVideoControls(video) {
  if (video.dataset.igInsightsVideoBound) return;
  const host = video.closest('article') || video.closest('div[role="dialog"]');
  const container = host || ensureRelativeContainer(video);
  if (!container) return;
  if (host && window.getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }
  if (container.querySelector(':scope > .ig-insights-video-bar')) {
    video.dataset.igInsightsVideoBound = '1';
    return;
  }
  video.dataset.igInsightsVideoBound = '1';

  // Remember preferred video volume, mute & playback speed across posts/Reels
  try {
    const savedVol = Number(localStorage.getItem('ig_insights_vol'));
    if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
      video.volume = savedVol;
    }
    const savedMuted = localStorage.getItem('ig_insights_muted');
    if (savedMuted === '1' || savedMuted === '0') {
      video.muted = savedMuted === '1';
    }
    const savedRate = Number(localStorage.getItem('ig_insights_rate'));
    if (Number.isFinite(savedRate) && savedRate >= 0.5 && savedRate <= 3) {
      video.playbackRate = savedRate;
    }
  } catch {
    // ignore
  }
  video.addEventListener('volumechange', () => {
    try {
      localStorage.setItem('ig_insights_vol', String(video.volume));
      localStorage.setItem('ig_insights_muted', video.muted ? '1' : '0');
    } catch {
      // ignore
    }
  });
  video.addEventListener('ratechange', () => {
    try {
      localStorage.setItem('ig_insights_rate', String(video.playbackRate));
    } catch {
      // ignore
    }
  });

  video.addEventListener('mouseenter', () => {
    lastHoveredVideo = video;
    if (currentPrefs.storyHoverPause && window.location.pathname.startsWith('/stories') && !video.paused) {
      video.dataset.igInsightsHoverPaused = '1';
      video.pause();
    }
  });
  video.addEventListener('mouseleave', () => {
    if (video.dataset.igInsightsHoverPaused === '1' && video.dataset.igInsightsFreeze !== '1') {
      delete video.dataset.igInsightsHoverPaused;
      video.play().catch(() => {});
    }
  });

  if (currentPrefs.videoPlayer) {
    if (!window.location.pathname.startsWith('/reels')) {
      video.controls = true;
    }

    const bar = document.createElement('div');
    bar.className = 'ig-insights-video-bar';

    const freezeBtn = document.createElement('button');
    freezeBtn.type = 'button';
    freezeBtn.textContent = '⏸';
    freezeBtn.title = 'Freeze / Unfreeze playback';
    freezeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (video.dataset.igInsightsFreeze === '1') {
        delete video.dataset.igInsightsFreeze;
        freezeBtn.classList.remove('active');
        freezeBtn.textContent = '⏸';
        video.play().catch(() => {});
      } else {
        video.dataset.igInsightsFreeze = '1';
        freezeBtn.classList.add('active');
        freezeBtn.textContent = '▶';
        video.pause();
      }
    });
    bar.appendChild(freezeBtn);

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = '-5s';
    backBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      video.currentTime = Math.max(0, video.currentTime - 5);
    });
    bar.appendChild(backBtn);

    const speeds = [1, 1.25, 1.5, 2];
    const speedBtns = [];
    for (const rate of speeds) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${rate}x`;
      if (video.playbackRate === rate) btn.classList.add('active');
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        video.playbackRate = rate;
        speedBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
      speedBtns.push(btn);
      bar.appendChild(btn);
    }

    const fwdBtn = document.createElement('button');
    fwdBtn.type = 'button';
    fwdBtn.textContent = '+5s';
    fwdBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      video.currentTime = Math.min(video.duration || video.currentTime + 5, video.currentTime + 5);
    });
    bar.appendChild(fwdBtn);

    const snapBtn = document.createElement('button');
    snapBtn.type = 'button';
    snapBtn.textContent = '📷';
    snapBtn.title = 'Capture video frame as PNG';
    snapBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 720;
        canvas.height = video.videoHeight || 1280;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `ig-frame-${Date.now()}.png`;
        a.click();
      } catch {
        window.alert('Could not capture frame due to browser media security restrictions.');
      }
    });
    bar.appendChild(snapBtn);

    if (document.pictureInPictureEnabled) {
      const pipBtn = document.createElement('button');
      pipBtn.type = 'button';
      pipBtn.textContent = 'PiP';
      pipBtn.title = 'Picture-in-Picture (V)';
      pipBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          if (document.pictureInPictureElement === video) {
            await document.exitPictureInPicture();
          } else {
            await video.requestPictureInPicture();
          }
        } catch {
          // Ignore if browser blocks PiP
        }
      });
      bar.appendChild(pipBtn);
    }

    container.appendChild(bar);
  }
}

function enhancePostComments() {
  const isPostPage = /^\/(p|reel)\//.test(window.location.pathname);
  const dialog = document.querySelector('div[role="dialog"]');
  if (!isPostPage && !dialog) {
    document.querySelectorAll('.ig-insights-comment-bar').forEach((el) => el.remove());
    return;
  }

  const root = dialog || document.querySelector('main article') || document.querySelector('main');
  if (!root) return;

  if (activeProfileIsPrRisk) {
    const modalWho = (root.querySelector('header a[href^="/"]')?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || getProfileUsernameFromPath();
    root.querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]').forEach((svg) => {
      const btn = svg.closest('button, div[role="button"]');
      if (btn) {
        if (!btn.dataset.igInsightsLikeGuard) {
          btn.dataset.igInsightsLikeGuard = '1';
          btn.style.outline = '1.5px solid rgba(239, 68, 68, 0.75)';
          btn.style.borderRadius = '50%';
          btn.title = '⚠ PR Risk — liking this post is public to your followers';
        }
        bindPrRiskClickGuard(btn, 'Liking this post', modalWho);
      }
    });
    root.querySelectorAll('header button').forEach((fBtn) => {
      if (/^(Follow|Follow Back)$/i.test((fBtn.textContent || '').trim())) {
        if (!fBtn.dataset.igInsightsModalFollowGuard) {
          fBtn.dataset.igInsightsModalFollowGuard = '1';
          fBtn.style.border = '1.5px solid #ef4444';
          fBtn.style.borderRadius = '6px';
          fBtn.style.padding = '2px 8px';
          fBtn.title = '⚠ PR Risk — Following is public';
        }
        bindPrRiskClickGuard(fBtn, 'Following', modalWho);
      }
    });
  }

  // Capture post timestamp for 1-year+ inactivity detection
  const timeEl = root.querySelector('time[datetime]');
  if (timeEl) {
    const dtMs = Date.parse(timeEl.getAttribute('datetime') || '');
    const authorElTime = root.querySelector('header a[href^="/"]');
    const pAuthor = (authorElTime ? authorElTime.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();
    if (pAuthor && Number.isFinite(dtMs)) {
      const daysSincePost = Math.max(0, Math.floor((Date.now() - dtMs) / 86400000));
      const existingLp = profileLastPostCache.get(pAuthor);
      if (!existingLp || daysSincePost < existingLp.daysSincePost) {
        const nextLp = { daysSincePost, dateStr: timeEl.textContent || '', updatedAt: Date.now() };
        profileLastPostCache.set(pAuthor, nextLp);
        safeStorageGet(STORAGE_KEY).then((res) => {
          const cur = res[STORAGE_KEY];
          const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
          if (!acc) return;
          acc.lastPostInfo = acc.lastPostInfo || {};
          acc.lastPostInfo[pAuthor] = nextLp;
          return chrome.storage.local.set({ [STORAGE_KEY]: cur });
        }).catch(() => {});
      }
    }
  }

  const authorElTop = root.querySelector('header a[href^="/"]');
  const postAuthorTop = (authorElTop ? authorElTop.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();

  const FOOD_KB_MODAL = [
    { re: /\b(devilled?\s*crab|crab)\b/i, name: 'Devilled Crab', p1: 650, p2: 950, c2: '₹1,800–₹2,600', k: 480, p: 28, c: 18, f: 32, alg: ['Shellfish', 'Dairy', 'Gluten'], nv: true, swap: 'Greek yogurt + panko air-fry saves ~160 kcal', steps: ['Sauté onion, garlic & chilli in butter.', 'Fold in crab meat, mustard & Worcestershire.', 'Top with crumbs & cheese, broil until golden.'], groc: '250g crab meat, onion, garlic, butter, mustard, breadcrumbs, cheese, lime' },
    { re: /\b(khao\s*suey|khau\s*suey|laksa)\b/i, name: 'Khao Suey', p1: 520, p2: 780, c2: '₹1,500–₹2,200', k: 620, p: 26, c: 58, f: 30, alg: ['Egg', 'Peanuts', 'Gluten'], nv: false, swap: 'Light coconut milk + skip fried noodle crunch (-220 kcal)', steps: ['Simmer ginger, garlic & turmeric in coconut milk.', 'Add chicken or tofu 10m; pour over noodles.', 'Top with egg, peanuts & lime.'], groc: '200g noodles, 400ml coconut milk, ginger-garlic, turmeric, chicken/tofu, eggs, peanuts, lime' },
    { re: /\b(sushi|salmon|tuna|avocado\s*roll|maki)\b/i, name: 'Sushi Roll (6–8 pcs)', p1: 680, p2: 1150, c2: '₹2,000–₹3,200', k: 360, p: 22, c: 44, f: 10, alg: ['Fish', 'Soy'], nv: true, swap: 'Light on spicy mayo or cucumber wrap (-140 kcal)', steps: ['Season sushi rice with rice vinegar.', 'Roll with salmon/tuna & avocado in nori.', 'Slice wet, serve with soy & wasabi.'], groc: 'Sushi rice, nori, 150g salmon/tuna, avocado, cucumber, rice vinegar, soy sauce' },
    { re: /\b(skewer|kebab|kabab|tikka|bbq\s*chicken)\b/i, name: 'BBQ Chicken Skewers', p1: 450, p2: 720, c2: '₹1,400–₹2,000', k: 390, p: 38, c: 16, f: 18, alg: ['Dairy'], nv: true, swap: 'Chicken breast + hung curd marinade = 42g protein (~310 kcal)', steps: ['Marinate chicken in yogurt, paprika, garlic & lemon 30m.', 'Grill or air-fry 12–14m at 200°C with peppers.', 'Serve with warm flatbread & mint chutney.'], groc: '300g chicken, Greek yogurt, smoked paprika, lemon, bell pepper, flatbread' },
    { re: /\b(mutton|lamb|kosha|curry)\b/i, name: 'Spiced Mutton Curry', p1: 580, p2: 890, c2: '₹1,500–₹2,400', k: 590, p: 32, c: 14, f: 44, alg: [], nv: true, swap: 'Trim fat & use 1 tbsp mustard oil (-180 kcal)', steps: ['Marinate mutton with yogurt, turmeric & mustard oil.', 'Caramelize onions, add spices & mutton.', 'Slow-braise 45–60m until tender.'], groc: '350g mutton, 3 onions, mustard oil, ginger-garlic, yogurt, garam masala' },
    { re: /\b(chocolate\s*cake|cake|brownie|tiramisu|dessert)\b/i, name: 'Artisan Chocolate Cake', p1: 350, p2: 620, c2: '₹900–₹1,600', k: 460, p: 6, c: 54, f: 25, alg: ['Dairy', 'Gluten', 'Egg'], nv: false, swap: 'Share 1 slice for two + black coffee (~230 kcal/half)', steps: ['Melt 70% dark chocolate + butter.', 'Fold into eggs, sugar, flour & cocoa.', 'Bake 22m at 175°C, chill & glaze.'], groc: '150g dark chocolate, butter, eggs, sugar, flour, cocoa powder' },
    { re: /\b(cocktail|achar|negroni|mojito|margarita|gin)\b/i, name: 'Craft Cocktail', p1: 550, p2: 900, c2: '₹2,000–₹3,200', k: 210, p: 0, c: 18, f: 0, alg: ['Alcohol'], nv: false, swap: 'Soda lengthener / zero-proof base (~60–110 kcal)', steps: ['Shake 45ml spirit, 20ml citrus & 15ml spiced syrup with ice.', 'Double-strain into chilled glass & garnish.'], groc: '45ml spirit/botanical base, lime, spiced syrup, ice' },
    { re: /\b(cold\s*brew|coffee|espresso|latte|matcha)\b/i, name: 'Specialty Cold Brew', p1: 240, p2: 420, c2: '₹700–₹1,200', k: 75, p: 1, c: 16, f: 0, alg: [], nv: false, swap: 'Unsweetened or tender coconut water (<80 kcal)', steps: ['Steep 60g coarse coffee in 500ml cold water 14–16h.', 'Filter & pour over ice or inside tender coconut.'], groc: '60g coffee, 1 tender coconut or 500ml water, ice' },
  ];

  const openFoodIntelCard = (modalDialog, mBar, captionText, postAuthorTop) => {
    const existingCard = modalDialog.querySelector('.ig-insights-food-card');
    if (existingCard) { existingCard.remove(); return; }
    const locEl = modalDialog.querySelector('a[href*="/explore/locations/"]');
    const locText = (locEl?.textContent || '').trim();
    const alts = Array.from(modalDialog.querySelectorAll('img[alt]')).map((i) => i.alt || '').join(' ');
    const rules = Array.isArray(cachedState?.dietaryRules) ? cachedState.dietaryRules : [];
    const renderFoodCard = (queryStr) => {
      const atM = queryStr.match(/([A-Za-z0-9'&\-\s]{2,32})\s*@\s*([A-Za-z0-9'&\-\s]{2,32})/);
      const dishName = atM ? atM[1].trim() : (FOOD_KB_MODAL.find((x) => x.re.test(queryStr))?.name || 'Signature Dish');
      const venueName = atM ? atM[2].trim() : (locText || postAuthorTop);
      const item = FOOD_KB_MODAL.find((x) => x.re.test(`${dishName} ${captionText} ${alts}`)) || {
        name: dishName, p1: 380, p2: 680, c2: '₹1,200–₹1,800', k: 440, p: 18, c: 46, f: 20, alg: ['Dairy'], nv: /\b(chicken|mutton|fish|crab|egg|salmon|tuna)\b/i.test(queryStr),
        swap: 'Sauce on the side & extra greens (-150 kcal)', steps: ['Prep fresh protein/veg & aromatics.', 'Sear with spices & glaze.', 'Plate warm with citrus & herbs.'], groc: '250g main protein/veg, onion, garlic, herbs, lime, spices',
      };
      const fine = /\b(finedine|mocambo|olterra|peter\s*hu|bonne\s*femme|taj|oberoi)\b/i.test(`${venueName} ${captionText}`) ? 1.15 : 1;
      const pMin = Math.round((item.p1 * fine) / 10) * 10;
      const pMax = Math.round((item.p2 * fine) / 10) * 10;
      const avoid = (rules.includes('Vegetarian') && item.nv) || (rules.includes('No Shellfish') && item.alg.includes('Shellfish')) || (rules.includes('Alcohol-Free') && item.alg.includes('Alcohol'));
      const mod = !avoid && ((rules.includes('Gluten-Free') && item.alg.includes('Gluten')) || (rules.includes('High Protein') && item.p < 20) || (rules.includes('Low Sugar') && item.c >= 45));
      const guard = avoid ? '🔴 Avoid' : mod ? '🟡 Ask/Modify' : '🟢 Fits Diet';
      const city = locText.split(',')[0].trim() || (/kolkata/i.test(captionText) ? 'Kolkata' : 'Your City');
      const card = modalDialog.querySelector('.ig-insights-food-card') || document.createElement('div');
      card.className = 'ig-insights-food-card';
      card.style.cssText = 'margin:8px 12px;padding:10px 12px;border-radius:10px;background:#18181b;border:1px solid rgba(255,255,255,0.14);font-size:12px;color:#e4e4e7;display:flex;flex-direction:column;gap:7px;';
      card.textContent = '';
      const topRow = document.createElement('div');
      topRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';
      const titleEl = document.createElement('strong');
      titleEl.textContent = `🍽 Food & Place Intel (${city})`;
      const guardPill = document.createElement('span');
      guardPill.style.cssText = 'padding:2px 7px;border-radius:999px;background:rgba(255,255,255,0.08);font-size:11px;';
      guardPill.textContent = guard;
      topRow.append(titleEl, guardPill);

      const qRow = document.createElement('div');
      qRow.style.cssText = 'display:flex;gap:6px;';
      const qIn = document.createElement('input');
      qIn.type = 'text';
      qIn.value = `${dishName} @ ${venueName}`;
      qIn.style.cssText = 'flex:1;background:#09090b;color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:6px;padding:4px 8px;font-size:12px;';
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'ig-insights-modal-btn';
      upBtn.textContent = 'Update';
      upBtn.addEventListener('click', () => renderFoodCard(qIn.value));
      qRow.append(qIn, upBtn);

      const statsEl = document.createElement('div');
      statsEl.textContent = `💰 ₹${pMin}–₹${pMax} (For 2: ${item.c2}) · 🔥 ${item.k} kcal (P ${item.p}g · C ${item.c}g · F ${item.f}g) · 🚶 ${Math.max(10, Math.round(item.k / 4.5))}m walk`;
      card.append(topRow, qRow, statsEl);

      if (item.alg.length) {
        const algEl = document.createElement('div');
        algEl.style.color = '#fbbf24';
        algEl.textContent = `⚠ Allergens: ${item.alg.join(', ')}`;
        card.appendChild(algEl);
      }
      const swapEl = document.createElement('div');
      swapEl.style.color = '#a1a1aa';
      swapEl.textContent = `Swap: ${item.swap}`;
      const recEl = document.createElement('div');
      recEl.style.color = '#a1a1aa';
      recEl.textContent = `Recipe: ${item.steps.join(' ')}`;
      card.append(swapEl, recEl);
      const actRow = document.createElement('div');
      actRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
      const mapBtn = document.createElement('button');
      mapBtn.type = 'button';
      mapBtn.className = 'ig-insights-modal-btn';
      mapBtn.textContent = '🗺 Open Food Map';
      mapBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/food' });
      });
      const grocBtn = document.createElement('button');
      grocBtn.type = 'button';
      grocBtn.className = 'ig-insights-modal-btn';
      grocBtn.textContent = '📋 Groceries';
      grocBtn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(`${dishName} Groceries: ${item.groc}`); showInsightsToast('📋 Copied grocery list'); } catch {}
      });
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'ig-insights-modal-btn';
      saveBtn.textContent = '🔖 Save Spot';
      saveBtn.addEventListener('click', async () => {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [] }], activeAccountId: 'default' };
          cur.foodBucketList = Array.isArray(cur.foodBucketList) ? cur.foodBucketList : [];
          cur.foodBucketList.unshift({ id: `food_${Date.now()}`, dish: dishName, venue: venueName, city, priceRange: `₹${pMin} – ₹${pMax}`, priceMid: Math.round((pMin + pMax) / 2), kcal: item.k, savedAt: Date.now() });
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          showInsightsToast(`🔖 Saved ${dishName} @ ${venueName} (${city})`);
        } catch {}
      });
      const stealBtn = document.createElement('button');
      stealBtn.type = 'button';
      stealBtn.className = 'ig-insights-modal-btn';
      stealBtn.textContent = '✨ Steal Format';
      stealBtn.addEventListener('click', async () => {
        try {
          const tpl = `My ${city} food dump — spots that never miss.\n.\nOverlay: "${dishName.toUpperCase()} @ ${venueName.toUpperCase()}"\n.\n#${city.toLowerCase().replace(/\s+/g, '')}foodies #finedine #foodhopping #musttry\n.\n[ ${city.toLowerCase()} food spots, hidden gems, signature dishes, dessert, must try ]`;
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [] }], activeAccountId: 'default' };
          cur.captionDraft = tpl;
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          showInsightsToast('✨ Food-dump format sent to Toolkit Caption Draft');
        } catch {}
      });
      actRow.append(mapBtn, grocBtn, saveBtn, stealBtn);
      card.appendChild(actRow);
      if (!card.parentElement) mBar.insertAdjacentElement('afterend', card);
    };
    renderFoodCard(`${captionText} ${alts} ${locText}`);
  };

  // Post Modal Mini-Bar: Post ER %, Caption Craft (word count), and 1-click Craft / Flag
  const modalHeader = root.querySelector('header');
  if (modalHeader && postAuthorTop) {
    const captionNode = Array.from(root.querySelectorAll('h1, ul li:first-child span')).find((el) => {
      if (el.closest('header, nav, .ig-insights-modal-bar, .ig-insights-comment-bar')) return false;
      const t = (el.innerText || '').trim();
      return t.length >= 25 && !/^\d+\s+likes?$/i.test(t) && !/^Liked by/i.test(t);
    });
    const captionText = (captionNode?.innerText || '').trim();
    const captionWords = captionText ? captionText.split(/\s+/).filter(Boolean).length : 0;
    const isPromoSpam = /#ad\b|#sponsored\b|\bgiveaway\b|\blink in bio\b/i.test(captionText);
    const isWriterPost = !isPromoSpam && (captionWords >= 40 || (captionWords >= 25 && captionText.includes('\n')));
    if (isWriterPost) {
      profileCaptionCraft.set(postAuthorTop, { words: captionWords, isWriter: true, updatedAt: Date.now() });
    }

    const rootTxt = (root.innerText || '').replace(/\s+/g, ' ');
    let postLikes = null;
    const likedByOthers = rootTxt.match(/Liked by\s+\S+\s+and\s+([\d.,]+)\s+others/i);
    const likesCountMatch = rootTxt.match(/([\d.,]+\s*[kmb]?)\s+likes?/i);
    if (likedByOthers) {
      const n = parseCompactCount(likedByOthers[1]);
      if (n !== null) postLikes = n + 1;
    } else if (likesCountMatch) {
      postLikes = parseCompactCount(likesCountMatch[1]);
    }
    const cachedFollowers = profileFollowerCountCache.get(postAuthorTop) || null;
    const postErStr = (postLikes !== null && cachedFollowers && cachedFollowers > 0)
      ? `${((postLikes / cachedFollowers) * 100).toFixed(1)}% ER`
      : (postLikes !== null ? `♥ ${formatCompactCount(postLikes)}` : '');

    const modalAlt = Array.from(root.querySelectorAll('img[alt]')).map((i) => i.alt || '').join(' ');
    const modalContentPr = classifyContentPrRisk(`${postAuthorTop} ${rootTxt} ${modalAlt}`);
    const modalAdultPr = /\b(moan(?:ing)?|yoni|tantric|(?:sensual|erotic|boob|pussy)\s*massage|boob(?:s|ies)?|pussy|fingering|horny|asmr\s*moan|onlyfans|lingerie|boudoir|nsfw)\b/i.test(`${postAuthorTop} ${rootTxt} ${modalAlt}`);
    const isModalPr = Boolean(activeProfileIsPrRisk || knownPrRiskUsers.has(postAuthorTop) || modalContentPr || modalAdultPr);
    if (isModalPr) root.dataset.igInsightsPr = '1';
    else delete root.dataset.igInsightsPr;

    const modalSig = `${postAuthorTop}:${postErStr}:${captionWords}:${isModalPr ? '1' : '0'}`;
    let mBar = root.querySelector('.ig-insights-modal-bar');
    if (!mBar || mBar.dataset.sig !== modalSig) {
      if (mBar) mBar.remove();
      mBar = document.createElement('div');
      mBar.className = 'ig-insights-modal-bar';
      mBar.dataset.sig = modalSig;

      if (isModalPr) {
        const prPill = document.createElement('span');
        prPill.className = 'ig-insights-modal-pill warn';
        prPill.textContent = `⚠ ${modalContentPr ? modalContentPr.category : 'PR Risk'} · Guard Active`;
        mBar.appendChild(prPill);
      }
      if (postErStr) {
        const erChip = document.createElement('span');
        erChip.className = 'ig-insights-modal-pill';
        erChip.textContent = postLikes !== null && cachedFollowers ? `🔥 ${postErStr} (${formatCompactCount(postLikes)})` : postErStr;
        mBar.appendChild(erChip);
      }
      if (captionWords >= 20) {
        const wChip = document.createElement('span');
        wChip.className = `ig-insights-modal-pill${isWriterPost ? ' good' : ''}`;
        wChip.textContent = isWriterPost ? `✍ ${captionWords}w Writing` : `📝 ${captionWords}w`;
        wChip.title = isWriterPost ? 'Long-form original writing detected — boosts Writer/Craft signal' : 'Caption word count';
        mBar.appendChild(wChip);
      }

      if (!activeProfileIsPrRisk) {
        const craftBtn = document.createElement('button');
        craftBtn.type = 'button';
        craftBtn.className = 'ig-insights-modal-btn';
        craftBtn.textContent = '★ Craft';
        craftBtn.title = `Mark @${postAuthorTop} as Writer / Craft`;
        craftBtn.addEventListener('click', async () => {
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.followReasons = acc.followReasons || {};
            acc.followReasons[postAuthorTop] = 'Writer / Craft';
            if (acc.prFlags?.[postAuthorTop]) delete acc.prFlags[postAuthorTop];
            if (acc.prReviewFlags?.[postAuthorTop]) delete acc.prReviewFlags[postAuthorTop];
            profileCaptionCraft.set(postAuthorTop, { words: Math.max(40, captionWords), isWriter: true, updatedAt: Date.now() });
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
            craftBtn.textContent = '✓ Craft';
            showInsightsToast(`★ Marked @${postAuthorTop} as Writer / Craft`);
          } catch {}
        });
        mBar.appendChild(craftBtn);
      }

      const flagBtn = document.createElement('button');
      flagBtn.type = 'button';
      flagBtn.className = 'ig-insights-modal-btn warn';
      flagBtn.textContent = '⚑ Flag';
      flagBtn.title = `Flag @${postAuthorTop} as PR Review (Shift+click for PR Risk)`;
      flagBtn.addEventListener('click', async (e) => {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
          const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
          if (!acc) return;
          acc.tags = acc.tags || {};
          acc.prFlags = acc.prFlags || {};
          acc.prReviewFlags = acc.prReviewFlags || {};
          if (e.shiftKey) {
            acc.prFlags[postAuthorTop] = Date.now();
            acc.tags[postAuthorTop] = 'PR Risk';
            flagBtn.textContent = '⚠ PR Risk';
            showInsightsToast(`⚠ Flagged @${postAuthorTop} -> PR Risk`);
          } else {
            acc.prReviewFlags[postAuthorTop] = { at: Date.now(), source: 'Post Modal', href: window.location.pathname };
            acc.tags[postAuthorTop] = 'PR Review';
            flagBtn.textContent = '⚖ PR Review';
            showInsightsToast(`⚖ Flagged @${postAuthorTop} -> PR Review`);
          }
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        } catch {}
      });

      const foodBtn = document.createElement('button');
      foodBtn.type = 'button';
      foodBtn.className = 'ig-insights-modal-btn';
      foodBtn.textContent = '🍽 Food';
      foodBtn.title = 'Food & Place Intel: ₹ Price, Location, Calories, Recipe & Save Spot';
      foodBtn.addEventListener('click', () => {
        openFoodIntelCard(modalDialog, mBar, captionText, postAuthorTop);
      });

      mBar.append(foodBtn, flagBtn);
      const headerRow = modalHeader.parentElement;
      const insertAnchor = (headerRow && getComputedStyle(headerRow).display === 'flex' && getComputedStyle(headerRow).flexDirection !== 'column')
        ? headerRow
        : modalHeader;
      insertAnchor.insertAdjacentElement('afterend', mBar);
    }
  }

  const list = Array.from(root.querySelectorAll('ul')).find((ul) => {
    if (ul.closest('header, nav')) return false;
    if (ul.querySelectorAll(':scope > li').length < 1) return false;
    if (ul.querySelector('video')) return false;
    const hasLargeMedia = Array.from(ul.querySelectorAll('img')).some((img) => img.getBoundingClientRect().width >= 100);
    if (hasLargeMedia) return false;
    return /\bReply\b/i.test(ul.innerText || '') || Boolean(ul.querySelector('time[datetime]'));
  });
  if (!list) return;

  const allItems = Array.from(list.querySelectorAll(':scope > li'));
  const items = allItems.filter((li, idx) => !(idx === 0 && allItems.length > 1 && !/\bReply\b/i.test(li.innerText || '')));
  if (items.length < 1) return;

  let botCount = 0;
  let leadCount = 0;
  let realCount = 0;
  const leadItems = [];

  for (const li of items) {
    const raw = (li.innerText || '').trim();
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    const body = lines.slice(1).join(' ').replace(/\b\d+[smhdw]\b|\bReply\b|\bSee translation\b/gi, '').trim();
    if (!body) continue;

    const noEmoji = body.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\s!?.,]+/gu, '');
    const words = body.split(/\s+/).filter(Boolean);
    const isMultilingualReal = /\b(likhechish|sundor|shundor|darun|khub|bhalo|osadharon|bahut|acha|mast|pyaari|zabardast)\b/i.test(body);
    const isGeneric = !isMultilingualReal && words.length <= 2 && /^(nice|fire|love|cool|wow|amazing|great|super|awesome|cute|lit|dm|check|follow|good|best|top)$/i.test(noEmoji);
    const isBot = !isMultilingualReal && (noEmoji.length === 0 || isGeneric);
    const isLead = /\?/.test(body) || /\b(price|cost|how much|link|where|buy|order|collab|available|tutorial|details|send)\b/i.test(body);

    if (isLead) {
      leadCount += 1;
      leadItems.push(li);
    } else if (isBot) {
      botCount += 1;
    } else {
      realCount += 1;
    }
  }

  const total = botCount + leadCount + realCount;
  if (total === 0) return;

  const sig = `${total}:${botCount}:${leadCount}`;
  const existingBar = list.parentElement?.querySelector(':scope > .ig-insights-comment-bar');
  if (existingBar && existingBar.dataset.sig === sig) return;
  if (existingBar) existingBar.remove();

  const bar = document.createElement('div');
  bar.className = 'ig-insights-comment-bar';
  bar.dataset.sig = sig;

  const realPct = Math.round(((realCount + leadCount) / total) * 100);
  const botPct = 100 - realPct;
  const authorEl = root.querySelector('header a[href^="/"]');
  const postAuthor = (authorEl ? authorEl.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();
  if (postAuthor) {
    const prevCq = profileCommentQuality.get(postAuthor);
    const nextCq = { realPct, botPct, leadCount, total, updatedAt: Date.now() };
    profileCommentQuality.set(postAuthor, nextCq);
    if (!prevCq || prevCq.total !== total || prevCq.realPct !== realPct || prevCq.leadCount !== leadCount) {
      safeStorageGet(STORAGE_KEY).then((res) => {
        const cur = res[STORAGE_KEY];
        const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
        if (!acc) return;
        acc.commentQuality = acc.commentQuality || {};
        acc.commentQuality[postAuthor] = nextCq;
        const ownUser = getOwnInstagramUsername();
        if (ownUser && postAuthor === ownUser) {
          acc.lastInteractionAt = acc.lastInteractionAt || {};
          const nowTs = Date.now();
          const resSet = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications', ownUser]);
          root.querySelectorAll('a[href^="/"]').forEach((a) => {
            const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
            if (pts.length !== 1) return;
            const cu = pts[0].toLowerCase();
            if (!resSet.has(cu)) acc.lastInteractionAt[cu] = nowTs;
          });
        }
        const keys = Object.keys(acc.commentQuality);
        if (keys.length > 200) {
          keys.sort((a, b) => (acc.commentQuality[a].updatedAt || 0) - (acc.commentQuality[b].updatedAt || 0));
          for (const k of keys.slice(0, keys.length - 200)) delete acc.commentQuality[k];
        }
        return chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }).catch(() => {});
    }
  }
  const summary = document.createElement('span');
  summary.textContent = `💬 ${total} comments · ${realPct}% Real · ${botPct}% Bot/Emoji · ${leadCount} Leads`;
  bar.appendChild(summary);

  const capText = (allItems[0]?.innerText || '').trim();
  if (capText) {
    const hook125 = capText.split('\n').slice(0, 2).join(' ').slice(0, 125);
    const hType = /\?/.test(hook125)
      ? 'Question'
      : /^\d+\b|\b(3|5|7|top|best)\b/i.test(hook125)
        ? 'List'
        : /\b(secret|nobody|stop|mistake|truth|never|why)\b/i.test(hook125)
          ? 'Curiosity'
          : /\b(when|how i|story|moment|day)\b/i.test(hook125)
            ? 'Story'
            : 'Statement';
    const hScore = Math.min(10, 4 + (/\?/.test(hook125) ? 2 : 0) + (hType !== 'Statement' ? 2 : 0) + (hook125.length >= 35 && hook125.length <= 125 ? 2 : 1));
    const hookPill = document.createElement('span');
    hookPill.className = 'ig-insights-intel-chip';
    hookPill.style.cursor = 'default';
    hookPill.textContent = `✍️ Hook: ${hType} (${hScore}/10)`;
    hookPill.title = hook125;
    bar.appendChild(hookPill);

    const saveHookBtn = document.createElement('button');
    saveHookBtn.type = 'button';
    saveHookBtn.className = 'ig-insights-intel-chip';
    saveHookBtn.textContent = '🎵 Save Hook';
    saveHookBtn.title = 'Save this post/Reel audio & opening hook to your Swipe Vault';
    saveHookBtn.addEventListener('click', async () => {
      const audioName = (root.querySelector('a[href*="/reels/audio/"], a[href*="/audio/"]')?.innerText || '').replace(/\s+/g, ' ').trim();
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [] }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.swipeVault = Array.isArray(acc.swipeVault) ? acc.swipeVault : [];
        acc.swipeVault.unshift({ handle: postAuthor || 'creator', hook: hook125, audio: audioName || 'Original Audio', savedAt: Date.now() });
        acc.swipeVault = acc.swipeVault.slice(0, 60);
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        saveHookBtn.textContent = '✓ Saved';
        showInsightsToast('🎵 Saved hook & audio to Swipe Vault');
        autoMarkLifeProgress({ mission: 2 });
      } catch {}
    });
    bar.appendChild(saveHookBtn);
  }

  if (leadCount > 0) {
    const hlBtn = document.createElement('button');
    hlBtn.type = 'button';
    hlBtn.className = 'ig-insights-intel-chip good';
    hlBtn.textContent = `🎯 Highlight ${leadCount} Lead${leadCount > 1 ? 's' : ''}`;
    hlBtn.addEventListener('click', () => {
      leadItems.forEach((li) => li.classList.toggle('ig-insights-lead-highlight'));
    });
    bar.appendChild(hlBtn);

    const copyLeadsBtn = document.createElement('button');
    copyLeadsBtn.type = 'button';
    copyLeadsBtn.className = 'ig-insights-intel-chip';
    copyLeadsBtn.textContent = '📋 Copy Leads';
    copyLeadsBtn.addEventListener('click', async () => {
      const leadText = leadItems.map((li) => (li.innerText || '').replace(/\s+/g, ' ').trim()).join('\n');
      try {
        await navigator.clipboard.writeText(leadText);
        copyLeadsBtn.textContent = '✓ Leads copied';
        setTimeout(() => { copyLeadsBtn.textContent = '📋 Copy Leads'; }, 1200);
      } catch {}
    });
    bar.appendChild(copyLeadsBtn);

    const addLeadDealBtn = document.createElement('button');
    addLeadDealBtn.type = 'button';
    addLeadDealBtn.className = 'ig-insights-intel-chip good';
    addLeadDealBtn.textContent = '💼 + Deal';
    addLeadDealBtn.title = 'Add first lead commenter to Brand Deal CRM';
    addLeadDealBtn.addEventListener('click', async () => {
      const firstLead = leadItems[0];
      const leadLink = firstLead?.querySelector('a[href^="/"]');
      const leadHandle = (leadLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || 'lead_inquiry';
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], deals: [] }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (!acc) return;
        acc.deals = Array.isArray(acc.deals) ? acc.deals : [];
        acc.deals.unshift({ id: `deal_${Date.now()}`, brand: `@${leadHandle}`, handle: leadHandle, status: 'Lead', rate: 250, deliverable: '1 Reel + 2 Stories', dueDate: '' });
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        addLeadDealBtn.textContent = '✓ Added';
        showInsightsToast(`💼 Added @${leadHandle} to Brand Deals`);
        autoMarkLifeProgress({ mission: 0 });
      } catch {}
    });
    bar.appendChild(addLeadDealBtn);
  }

  const aiReplyBtn = document.createElement('button');
  aiReplyBtn.type = 'button';
  aiReplyBtn.className = 'ig-insights-intel-chip';
  aiReplyBtn.textContent = '✨ AI Replies';
  aiReplyBtn.title = 'Generate 3 quick replies using Chrome Built-in AI (or offline fallback)';
  aiReplyBtn.addEventListener('click', async () => {
    aiReplyBtn.textContent = '✨ Thinking…';
    const replies = await generateOnDeviceReplies(capText, [
      'Appreciate you! Which part helped most?',
      'Thanks for the love — DM me if you want the checklist!',
      '100% agree, glad this resonated 🙌',
    ]);
    aiReplyBtn.remove();
    replies.forEach((r) => {
      const rChip = document.createElement('button');
      rChip.type = 'button';
      rChip.className = 'ig-insights-intel-chip good';
      rChip.textContent = `💬 ${r.slice(0, 32)}${r.length > 32 ? '…' : ''}`;
      rChip.title = `Click to copy: ${r}`;
      rChip.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(r);
          showInsightsToast('💬 Copied AI reply');
        } catch {}
      });
      bar.appendChild(rChip);
    });
  });
  bar.appendChild(aiReplyBtn);

  const filterModes = [['all', 'All'], ['questions', '❓ Questions'], ['mutuals', 'Mutuals']];
  let activeCommentFilter = 'all';
  const filterBtns = [];
  const applyCommentFilter = (mode) => {
    activeCommentFilter = mode;
    filterBtns.forEach((b) => b.classList.toggle('good', b.dataset.mode === mode));
    const accs = cachedState?.accounts || [];
    const activeAccC = accs.find((a) => a.id === cachedState?.activeAccountId) || accs[0];
    const snapC = activeAccC?.snapshots?.length ? [...activeAccC.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0] : null;
    const fSet = new Set((snapC?.followers || []).map((u) => u.username));
    const fgSet = new Set((snapC?.following || []).map((u) => u.username));
    for (const li of items) {
      let show = true;
      if (mode === 'questions') show = leadItems.includes(li);
      else if (mode === 'mutuals') {
        const uLink = li.querySelector('a[href^="/"]');
        const uName = (uLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
        show = Boolean(uName && fSet.has(uName) && fgSet.has(uName));
      }
      li.style.display = show ? '' : 'none';
    }
  };
  for (const [mKey, mLbl] of filterModes) {
    const fBtn = document.createElement('button');
    fBtn.type = 'button';
    fBtn.className = `ig-insights-intel-chip${mKey === 'all' ? ' good' : ''}`;
    fBtn.dataset.mode = mKey;
    fBtn.textContent = mLbl;
    fBtn.addEventListener('click', () => applyCommentFilter(mKey));
    filterBtns.push(fBtn);
    bar.appendChild(fBtn);
  }

  const kwInput = document.createElement('input');
  kwInput.type = 'text';
  kwInput.placeholder = 'Keyword: LINK, PRICE…';
  kwInput.style.cssText = 'background:#0f1216;color:#f8fafc;border:1px solid #2b313a;border-radius:999px;padding:3px 8px;font-size:11px;width:120px;outline:none;';
  const copyHandlesBtn = document.createElement('button');
  copyHandlesBtn.type = 'button';
  copyHandlesBtn.className = 'ig-insights-intel-chip';
  copyHandlesBtn.textContent = '📋 Copy @Handles';
  copyHandlesBtn.addEventListener('click', async () => {
    const kw = kwInput.value.trim().toLowerCase();
    const sourceItems = kw
      ? items.filter((li) => (li.innerText || '').toLowerCase().includes(kw))
      : leadItems;
    const handles = Array.from(new Set(
      sourceItems.map((li) => {
        const a = li.querySelector('a[href^="/"]');
        const h = a ? a.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : ((li.innerText || '').split('\n')[0] || '').trim();
        return h ? `@${h.replace(/^@/, '')}` : '';
      }).filter(Boolean)
    ));
    if (!handles.length) {
      copyHandlesBtn.textContent = 'None matched';
      setTimeout(() => { copyHandlesBtn.textContent = '📋 Copy @Handles'; }, 1200);
      return;
    }
    try {
      await navigator.clipboard.writeText(handles.join(' '));
      copyHandlesBtn.textContent = `✓ ${handles.length} copied`;
      setTimeout(() => { copyHandlesBtn.textContent = '📋 Copy @Handles'; }, 1200);
    } catch {}
  });
  bar.append(kwInput, copyHandlesBtn);

  const saveHookBtn = document.createElement('button');
  saveHookBtn.type = 'button';
  saveHookBtn.className = 'ig-insights-intel-chip';
  saveHookBtn.textContent = '💾 Save Hook';
  saveHookBtn.addEventListener('click', async () => {
    try {
      const postUrl = window.location.href.split('?')[0];
      const authorLink = root.querySelector('header a[href^="/"]');
      const author = authorLink ? authorLink.getAttribute('href').replace(/\//g, '') : 'creator';
      const captionRaw = (allItems[0]?.innerText || root.innerText || '').split('\n').slice(0, 3).join(' ').trim();
      const hook = captionRaw.slice(0, 140) || postUrl;
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      cur.swipeFile = Array.isArray(cur.swipeFile) ? cur.swipeFile : [];
      if (!cur.swipeFile.some((s) => s.url === postUrl)) {
        cur.swipeFile.unshift({
          url: postUrl,
          author,
          hook,
          category: postUrl.includes('/reel/') ? 'Reels' : 'Posts',
          savedAt: Date.now(),
        });
        cur.swipeFile = cur.swipeFile.slice(0, 100);
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
      saveHookBtn.textContent = '✓ Saved';
      setTimeout(() => { saveHookBtn.textContent = '💾 Save Hook'; }, 1200);
    } catch {}
  });
  bar.appendChild(saveHookBtn);

  const pinNoteBtn = document.createElement('button');
  pinNoteBtn.type = 'button';
  pinNoteBtn.className = 'ig-insights-intel-chip';
  pinNoteBtn.textContent = '📌 Pin to Note';
  pinNoteBtn.addEventListener('click', async () => {
    try {
      const postUrl = window.location.href.split('?')[0];
      const authorLink = root.querySelector('header a[href^="/"]');
      const pAuthor = (authorLink ? authorLink.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0] : getProfileUsernameFromPath()).toLowerCase();
      if (!pAuthor) return;
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, notes: {}, savedProfiles: [] }], activeAccountId: 'default' };
      const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
      if (!acc) return;
      acc.notes = acc.notes || {};
      const existing = acc.notes[pAuthor] || '';
      if (!existing.includes(postUrl)) {
        acc.notes[pAuthor] = existing ? `${existing} | ${postUrl}` : `Ref: ${postUrl}`;
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
      pinNoteBtn.textContent = '✓ Pinned';
      setTimeout(() => { pinNoteBtn.textContent = '📌 Pin to Note'; }, 1200);
    } catch {}
  });
  bar.appendChild(pinNoteBtn);

  list.parentElement?.insertBefore(bar, list);
}

function enhanceDirectThread() {
  if (!window.location.pathname.startsWith('/direct')) {
    document.querySelectorAll('.ig-insights-dm-context').forEach((el) => el.remove());
    return;
  }

  const main = document.querySelector('main');
  if (!main) return;

  const reserved = new Set(['direct', 'explore', 'reels', 'accounts', 'stories', 'p', 'reel']);
  const partnerLink = Array.from(main.querySelectorAll('a[href^="/"]')).find((a) => {
    const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    return parts.length === 1 && !reserved.has(parts[0].toLowerCase()) && a.getBoundingClientRect().top < 140;
  });
  if (!partnerLink) return;

  const username = partnerLink.getAttribute('href').split('?')[0].split('/').filter(Boolean)[0].toLowerCase();
  const existing = main.querySelector(`.ig-insights-dm-context[data-user="${username}"]`);
  if (existing) return;
  main.querySelectorAll('.ig-insights-dm-context').forEach((el) => el.remove());

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const prevDmAt = activeAcc?.lastDmAt?.[username] || 0;
  if (Date.now() - prevDmAt > 6 * 3600 * 1000) {
    safeStorageGet(STORAGE_KEY).then((res) => {
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return;
      acc.lastDmAt = acc.lastDmAt || {};
      acc.lastDmAt[username] = Date.now();
      return chrome.storage.local.set({ [STORAGE_KEY]: cur });
    }).catch(() => {});
  }
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }
  const isFollower = latestSnap ? (latestSnap.followers || []).some((u) => u.username === username) : false;
  const isFollowing = latestSnap ? (latestSnap.following || []).some((u) => u.username === username) : false;
  const tag = activeAcc?.tags?.[username] || '';
  const note = activeAcc?.notes?.[username] || '';

  const strip = document.createElement('div');
  strip.className = 'ig-insights-dm-context';
  strip.dataset.user = username;

  const statusText = latestSnap
    ? (isFollower && isFollowing ? 'Mutual' : isFollower ? 'Follows you' : isFollowing ? 'Not back' : 'New')
    : 'No snapshot';
  const info = document.createElement('span');
  info.textContent = `@${username} · ${statusText}${tag ? ` · [${tag}]` : ''}${note ? ` · "${note.slice(0, 48)}${note.length > 48 ? '…' : ''}"` : ''}`;
  strip.appendChild(info);

  const tplSel = document.createElement('select');
  tplSel.className = 'ig-insights-seg-select';
  tplSel.style.cssText = 'border:1px solid #2b313a;border-radius:999px;padding:3px 8px;font-size:11px;';
  for (const [val, label] of [
    ['intro', 'Intro'],
    ['paid', 'Paid Pitch'],
    ['affiliate', 'Affiliate Test'],
    ['invoice', 'Invoice Nudge'],
    ['reply', 'Collab Reply'],
  ]) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = label;
    tplSel.appendChild(o);
  }

  const draftBtn = document.createElement('button');
  draftBtn.type = 'button';
  draftBtn.className = 'ig-insights-intel-chip good';
  draftBtn.textContent = '✨ Insert';
  draftBtn.addEventListener('click', async () => {
    const templates = {
      intro: note
        ? `Hey @${username}! Following up on ${note.slice(0, 40)} — hope your week is going great!`
        : `Hey @${username}! Loved your recent posts — wanted to connect here.`,
      paid: `Hey @${username}! We love your content & engagement. Are you open to a paid Reel/Carousel collab this month?`,
      affiliate: `Hey @${username}! Would love to send you our product + a 15% affiliate code so you earn on every order. Interested?`,
      invoice: `Hey! Just checking in on our invoice for @${username} — could you share an update on the payout date?`,
      reply: `Hey @${username}! Thanks for reaching out — sharing the details & link right here:`,
    };
    const opener = templates[tplSel.value] || templates.intro;
    const box = document.querySelector('div[role="textbox"][contenteditable="true"], textarea[placeholder*="Message"]');
    if (box) {
      box.focus();
      document.execCommand('insertText', false, opener);
      draftBtn.textContent = '✓ Drafted';
    } else {
      try {
        await navigator.clipboard.writeText(opener);
        draftBtn.textContent = '✓ Copied';
      } catch {}
    }
    setTimeout(() => { draftBtn.textContent = '✨ Insert'; }, 1200);
  });
  strip.append(tplSel, draftBtn);

  const needsReply = Boolean(activeAcc?.dmNeedsReply?.[username]);
  const replyFlagBtn = document.createElement('button');
  replyFlagBtn.type = 'button';
  replyFlagBtn.className = `ig-insights-intel-chip${needsReply ? ' good' : ''}`;
  replyFlagBtn.textContent = needsReply ? '⏰ Flagged: Reply' : '⏰ Needs Reply';
  replyFlagBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [], dmNeedsReply: {} }], activeAccountId: 'default' };
      const accs = Array.isArray(cur.accounts) ? cur.accounts : [];
      const acc = accs.find((a) => a.id === cur.activeAccountId) || accs[0];
      if (!acc) return;
      acc.dmNeedsReply = acc.dmNeedsReply || {};
      if (acc.dmNeedsReply[username]) delete acc.dmNeedsReply[username];
      else acc.dmNeedsReply[username] = Date.now();
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
    } catch {}
  });
  strip.appendChild(replyFlagBtn);

  const headerContainer = partnerLink.closest('div[style], header') || partnerLink.parentElement?.parentElement;
  if (headerContainer && headerContainer.parentElement) {
    headerContainer.parentElement.insertBefore(strip, headerContainer.nextSibling);
  }
}

function enhanceFollowListModal() {
  const dialog = document.querySelector('div[role="dialog"]');
  if (!dialog) return;

  const firstLine = (dialog.innerText || '').trim().split('\n')[0]?.trim() || '';
  if (
    !/^(Following|Followers|Likes)$/i.test(firstLine)
    || dialog.querySelector('input[placeholder*="comment" i], textarea[placeholder*="comment" i]')
  ) return;
  const heading = firstLine;

  if (!dialog.dataset.igInsightsModalFilter) {
    dialog.dataset.igInsightsModalFilter = 'all';
  }
  const modalAvatarBatch = [];
  for (const link of dialog.querySelectorAll('a[href^="/"]')) {
    const img = link.querySelector('img');
    if (!img) continue;
    const m = (link.getAttribute('href') || '').match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
    if (!m) continue;
    const src = img.currentSrc || img.src || '';
    if (src.startsWith('http')) modalAvatarBatch.push([m[1], src]);
  }
  if (modalAvatarBatch.length > 0) cacheAvatarBatch(modalAvatarBatch);
  const ownModalUser = getOwnInstagramUsername();
  const profModalUser = getProfileUsernameFromPath();
  if ((/^Following$/i.test(heading) && ownModalUser && profModalUser && profModalUser !== ownModalUser)
    || (/^Followers$/i.test(heading) && ownModalUser && profModalUser === ownModalUser)) {
    const isOwnFollowersModal = /^Followers$/i.test(heading) && profModalUser === ownModalUser;
    const runSelfCheck = () => {
      const searchInp = dialog.querySelector('input[type="search"], input[placeholder*="Search" i]');
      const typedTarget = (searchInp?.value || '').trim().replace(/^@/, '').toLowerCase();
      const targetUser = isOwnFollowersModal
        ? (typedTarget || cachedState?.pendingCheckUser || '')
        : ownModalUser;
      if (!targetUser) return;
      const foundTarget = Array.from(dialog.querySelectorAll('a[href^="/"]')).some((a) => {
        const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
        return pts.length === 1 && pts[0].toLowerCase() === targetUser;
      });
      let selfBadge = dialog.querySelector('.ig-insights-self-check-banner');
      if (foundTarget && (!isOwnFollowersModal || typedTarget)) {
        if (!selfBadge) {
          selfBadge = document.createElement('div');
          selfBadge.className = 'ig-insights-self-check-banner';
          selfBadge.style.cssText = 'padding:6px 12px;background:rgba(16,185,129,0.16);color:#6ee7b7;font-size:12px;font-weight:700;border-bottom:1px solid rgba(16,185,129,0.3);';
          dialog.querySelector('.ig-insights-modal-filter-bar')?.insertAdjacentElement('afterend', selfBadge) || dialog.prepend(selfBadge);
        }
        const syncWho = isOwnFollowersModal ? targetUser : profModalUser;
        selfBadge.textContent = `✓ @${syncWho} follows you back! (Synced to Mutual)`;
        if (!liveSyncedSelfFollowCache.has(syncWho)) {
          liveSyncedSelfFollowCache.add(syncWho);
          syncLatestSnapshotUser(syncWho, { addFollower: true });
        }
      } else if (/no results found/i.test(dialog.innerText || '') && typedTarget.includes(targetUser)) {
        if (!selfBadge) {
          selfBadge = document.createElement('div');
          selfBadge.className = 'ig-insights-self-check-banner';
          selfBadge.style.cssText = 'padding:6px 12px;background:rgba(239,68,68,0.16);color:#fca5a5;font-size:12px;font-weight:700;border-bottom:1px solid rgba(239,68,68,0.3);';
          dialog.querySelector('.ig-insights-modal-filter-bar')?.insertAdjacentElement('afterend', selfBadge) || dialog.prepend(selfBadge);
        }
        const checkWho = isOwnFollowersModal ? targetUser : profModalUser;
        selfBadge.textContent = `✕ @${checkWho} does NOT follow you back`;
      }
    };
    runSelfCheck();
    if (!dialog.dataset.igInsightsSelfObs) {
      dialog.dataset.igInsightsSelfObs = '1';
      let t = null;
      const sched = () => {
        if (t) clearTimeout(t);
        t = setTimeout(runSelfCheck, 160);
      };
      dialog.addEventListener('input', sched, true);
      const mObs = new MutationObserver(sched);
      mObs.observe(dialog, { childList: true, subtree: true });
    }
  }
  if (knownPrRiskUsers.size > 0) {
    dialog.querySelectorAll('button').forEach((rowBtn) => {
      if (rowBtn.closest('.ig-insights-modal-filter-bar, .ig-insights-follow-bar') || rowBtn.dataset.igInsightsModalRowGuard) return;
      if (!FOLLOW_BTN_RE.test((rowBtn.textContent || '').trim())) return;
      const row = rowBtn.closest('div[role="listitem"], li') || rowBtn.parentElement?.parentElement;
      const rowLink = row?.querySelector('a[href^="/"]');
      const rowUser = (rowLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
      if (rowUser && knownPrRiskUsers.has(rowUser)) {
        rowBtn.dataset.igInsightsModalRowGuard = '1';
        rowBtn.style.border = '2px solid #ef4444';
        rowBtn.title = `⚠ PR Risk (@${rowUser}) — public Follow requires confirmation`;
        bindPrRiskClickGuard(rowBtn, 'Following', rowUser, true);
      }
    });
  }
  const activeModalFilter = dialog.dataset.igInsightsModalFilter;

  if (!dialog.querySelector('.ig-insights-modal-filter-bar')) {
    const fBar = document.createElement('div');
    fBar.className = 'ig-insights-modal-filter-bar';
    fBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;padding:6px 12px;border-bottom:1px solid rgba(255,255,255,0.08);background:#1c1c1e;';
    for (const [fKey, fLabel] of [
      ['all', 'All'],
      ['notback', 'Not back'],
      ['inbound', '💚 Inbound'],
      ['mutuals', 'Mutuals'],
      ['unfollow', '✂ Unfollow'],
      ['pr', '⚠ PR'],
      ['verified', '✓ Verified'],
      ['docs', '⚕ Docs'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ig-insights-intel-chip${activeModalFilter === fKey ? ' good' : ''}`;
      b.dataset.mfilter = fKey;
      b.dataset.baseLabel = fLabel;
      b.textContent = fLabel;
      b.addEventListener('click', () => {
        dialog.dataset.igInsightsModalFilter = fKey;
        fBar.querySelectorAll('button').forEach((btn) => btn.classList.toggle('good', btn.dataset.mfilter === fKey));
        enhanceFollowListModal();
      });
      fBar.appendChild(b);
    }
    const isOwnModal = Boolean(
      document.querySelector('main header a[href*="/accounts/edit/"]')
      || /\bEdit profile\b/i.test(document.querySelector('main header')?.innerText || '')
    );
    if (isOwnModal && /\b(Followers|Following)\b/i.test(heading)) {
      const isFollowersModal = /\bFollowers\b/i.test(heading);
      const syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'ig-insights-intel-chip good';
      syncBtn.textContent = '🔄 Sync Visible';
      syncBtn.title = `Merge visible ${isFollowersModal ? 'followers' : 'following'} into your latest snapshot`;
      syncBtn.addEventListener('click', async () => {
        try {
          const targetRole = isFollowersModal ? 'followers' : 'following';
          const reservedSync = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
          const users = [];
          const seen = new Set();
          dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
            if (a.querySelector('img')) return;
            const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
            if (pts.length !== 1) return;
            const uname = pts[0].toLowerCase();
            if (reservedSync.has(uname) || seen.has(uname)) return;
            seen.add(uname);
            users.push({
              username: uname,
              href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
              timestamp: Math.floor(Date.now() / 1000),
            });
          });
          const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
            op: 'upsertModalUsers',
            role: targetRole,
            users,
          });
          const added = Number(res?.result?.added) || 0;
          syncBtn.textContent = added > 0 ? `✓ Synced +${added}` : '✓ Up to date';
          setTimeout(() => { syncBtn.textContent = '🔄 Sync Visible'; }, 1800);
        } catch {}
      });
      fBar.appendChild(syncBtn);

      if (knownPrRiskUsers.size > 0) {
        dialog.querySelectorAll('button').forEach((rowBtn) => {
          if (rowBtn.closest('.ig-insights-follow-bar') || rowBtn.dataset.igInsightsModalRowGuard) return;
          if (!/^Follow(\s+Back)?$/i.test((rowBtn.textContent || '').trim())) return;
          const row = rowBtn.closest('div[role="listitem"], li') || rowBtn.parentElement?.parentElement;
          const rowLink = row?.querySelector('a[href^="/"]');
          const rowUser = (rowLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
          if (rowUser && knownPrRiskUsers.has(rowUser)) {
            rowBtn.dataset.igInsightsModalRowGuard = '1';
            rowBtn.style.border = '2px solid #ef4444';
            rowBtn.title = `⚠ PR Risk (@${rowUser}) — public Follow requires confirmation`;
            bindPrRiskClickGuard(rowBtn, 'Following', rowUser, true);
          }
        });
      }

      if (isFollowersModal) {
        const spotUnfBtn = document.createElement('button');
        spotUnfBtn.type = 'button';
        spotUnfBtn.className = 'ig-insights-intel-chip warn';
        spotUnfBtn.textContent = '🔍 Spot Unfollowers';
        spotUnfBtn.title = 'Scroll your full Followers list, then click to diff against your snapshot & detect unfollowers';
        spotUnfBtn.addEventListener('click', async () => {
          try {
            const res = await safeStorageGet(STORAGE_KEY);
            const cur = res[STORAGE_KEY];
            const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
            if (!acc || !Array.isArray(acc.snapshots) || acc.snapshots.length === 0) return;
            const latest = [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
            const reservedSpot = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
            const modalSeen = new Map();
            dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
              const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
              if (parts.length !== 1) return;
              const uname = parts[0].toLowerCase();
              if (reservedSpot.has(uname) || modalSeen.has(uname)) return;
              modalSeen.set(uname, {
                username: uname,
                href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
                timestamp: Math.floor(Date.now() / 1000),
              });
            });
            const prevFollowers = latest.followers || [];
            const prevFollowerMap = new Map(prevFollowers.map((u) => [u.username, u]));
            for (const [uname, obj] of modalSeen.entries()) {
              const prevObj = prevFollowerMap.get(uname);
              if (prevObj) modalSeen.set(uname, prevObj);
            }

            const headerEl = document.querySelector('main header');
            const expectedHeaderCount = headerEl ? extractProfileHeaderStats(headerEl)?.followers : null;
            const scrollEl = Array.from(dialog.querySelectorAll('div')).find((el) => {
              if (el.scrollHeight <= el.clientHeight + 24) return false;
              const oy = getComputedStyle(el).overflowY || '';
              return oy === 'auto' || oy === 'scroll';
            }) || dialog;
            const reachedScrollEnd = scrollEl.scrollHeight <= scrollEl.clientHeight + 24
              || (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 40);

            const guard = window.__odysseyCore?.evaluateCompleteScanGuard?.({
              capturedCount: modalSeen.size,
              expectedHeaderCount,
              snapshotCount: prevFollowers.length,
              reachedScrollEnd,
            }) || { allowDestructiveDiff: true, capturedCount: modalSeen.size, expectedCount: prevFollowers.length };

            if (!guard.allowDestructiveDiff) {
              const upRes = await window.__odysseyCore?.sendStatePatchWithResult?.({
                op: 'upsertModalUsers',
                role: 'followers',
                users: Array.from(modalSeen.values()),
              });
              const added = Number(upRes?.result?.added) || 0;
              const why = guard.reason === 'scroll_incomplete' ? 'Scroll to the very bottom' : 'Count mismatch vs profile header';
              showInsightsToast(`🛡 Partial scan (${guard.capturedCount}/${guard.expectedCount}) — Upserted${added > 0 ? ` +${added}` : ''} only. ${why} to diff unfollowers.`);
              return;
            }

            const missing = prevFollowers.filter((u) => !modalSeen.has(u.username));
            if (missing.length === 0) {
              await window.__odysseyCore?.sendStatePatch?.({
                op: 'upsertModalUsers',
                role: 'followers',
                users: Array.from(modalSeen.values()),
              });
              showInsightsToast('✓ 0 unfollowers spotted vs snapshot');
              return;
            }
            await window.__odysseyCore?.sendStatePatch?.({
              op: 'commitFollowersDiff',
              followers: Array.from(modalSeen.values()),
              missingUsernames: missing.map((u) => u.username),
            });
            showInsightsToast(`⚠ ${missing.length} unfollower(s) spotted: ${missing.slice(0, 3).map((u) => `@${u.username}`).join(', ')}`);
          } catch {}
        });
        fBar.appendChild(spotUnfBtn);
      } else {
        const recFgBtn = document.createElement('button');
        recFgBtn.type = 'button';
        recFgBtn.className = 'ig-insights-intel-chip warn';
        recFgBtn.textContent = '🔍 Reconcile Following';
        recFgBtn.title = 'Scroll your full Following list to the bottom, then click to reconcile unfollows done elsewhere';
        recFgBtn.addEventListener('click', async () => {
          try {
            const res = await safeStorageGet(STORAGE_KEY);
            const cur = res[STORAGE_KEY];
            const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
            if (!acc || !Array.isArray(acc.snapshots) || acc.snapshots.length === 0) return;
            const latest = [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
            const reservedFg = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
            const modalSeen = new Map();
            dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
              const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
              if (parts.length !== 1) return;
              const uname = parts[0].toLowerCase();
              if (reservedFg.has(uname) || modalSeen.has(uname)) return;
              modalSeen.set(uname, {
                username: uname,
                href: `https://www.instagram.com/${encodeURIComponent(uname)}/`,
                timestamp: Math.floor(Date.now() / 1000),
              });
            });
            const prevFollowing = latest.following || [];
            const prevFgMap = new Map(prevFollowing.map((u) => [u.username, u]));
            for (const [uname] of modalSeen.entries()) {
              const prevObj = prevFgMap.get(uname);
              if (prevObj) modalSeen.set(uname, prevObj);
            }

            const headerEl = document.querySelector('main header');
            const expectedHeaderCount = headerEl ? extractProfileHeaderStats(headerEl)?.following : null;
            const scrollEl = Array.from(dialog.querySelectorAll('div')).find((el) => {
              if (el.scrollHeight <= el.clientHeight + 24) return false;
              const oy = getComputedStyle(el).overflowY || '';
              return oy === 'auto' || oy === 'scroll';
            }) || dialog;
            const reachedScrollEnd = scrollEl.scrollHeight <= scrollEl.clientHeight + 24
              || (scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 40);

            const guard = window.__odysseyCore?.evaluateCompleteScanGuard?.({
              capturedCount: modalSeen.size,
              expectedHeaderCount,
              snapshotCount: prevFollowing.length,
              reachedScrollEnd,
            }) || { allowDestructiveDiff: true, capturedCount: modalSeen.size, expectedCount: prevFollowing.length };

            if (!guard.allowDestructiveDiff) {
              const upRes = await window.__odysseyCore?.sendStatePatchWithResult?.({
                op: 'upsertModalUsers',
                role: 'following',
                users: Array.from(modalSeen.values()),
              });
              const added = Number(upRes?.result?.added) || 0;
              const why = guard.reason === 'scroll_incomplete' ? 'Scroll to the very bottom' : 'Count mismatch vs profile header';
              showInsightsToast(`🛡 Partial scan (${guard.capturedCount}/${guard.expectedCount}) — Upserted${added > 0 ? ` +${added}` : ''} only. ${why} to reconcile Following.`);
              return;
            }

            const missing = prevFollowing.filter((u) => !modalSeen.has(u.username));
            if (missing.length === 0) {
              await window.__odysseyCore?.sendStatePatch?.({
                op: 'upsertModalUsers',
                role: 'following',
                users: Array.from(modalSeen.values()),
              });
              showInsightsToast('✓ Following list is 100% in sync');
              return;
            }
            await window.__odysseyCore?.sendStatePatch?.({
              op: 'commitFollowingDiff',
              following: Array.from(modalSeen.values()),
              missingUsernames: missing.map((u) => u.username),
            });
            showInsightsToast(`✓ Reconciled ${missing.length} unfollowed account(s) from Following`);
          } catch {}
        });
        fBar.appendChild(recFgBtn);
      }
    }
    const exportModalCsvBtn = document.createElement('button');
    exportModalCsvBtn.type = 'button';
    exportModalCsvBtn.className = 'ig-insights-intel-chip';
    exportModalCsvBtn.textContent = '⬇ CSV';
    exportModalCsvBtn.title = 'Export currently visible/filtered accounts to CSV';
    exportModalCsvBtn.addEventListener('click', () => {
      const rows = [['username', 'status']];
      dialog.querySelectorAll('a[href^="/"]').forEach((a) => {
        if (a.querySelector('img')) return;
        const rEl = a.closest('div[role="listitem"], li') || a.parentElement?.parentElement?.parentElement;
        if (!rEl || rEl.style.display === 'none') return;
        const pts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
        if (pts.length !== 1) return;
        const st = rEl.querySelector('.ig-insights-modal-pill')?.textContent || 'Visible';
        rows.push([pts[0].toLowerCase(), st.replace(/,/g, ' ')]);
      });
      const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const dl = document.createElement('a');
      dl.href = url;
      dl.download = `ig-modal-${(dialog.dataset.igInsightsModalFilter || 'all')}-${new Date().toISOString().slice(0, 10)}.csv`;
      dl.click();
      URL.revokeObjectURL(url);
      showInsightsToast(`⬇ Exported ${rows.length - 1} accounts`);
    });
    fBar.appendChild(exportModalCsvBtn);
    const searchInput = dialog.querySelector('input');
    if (searchInput && searchInput.parentElement) {
      searchInput.parentElement.insertAdjacentElement('afterend', fBar);
    } else {
      dialog.prepend(fBar);
    }
  }

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const wlSet = new Set(activeAcc?.whitelist || []);
  const tagsMap = activeAcc?.tags || {};
  const savedSet = new Set((activeAcc?.savedProfiles || []).map((p) => p.username));
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const prFlagsMap = activeAcc?.prFlags || {};

  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  const userLinks = Array.from(dialog.querySelectorAll('a[href^="/"]')).filter((a) => {
    const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    return parts.length === 1 && !reserved.has(parts[0].toLowerCase()) && !a.querySelector('img');
  });

  const counts = { all: 0, notback: 0, inbound: 0, mutuals: 0, unfollow: 0, pr: 0, verified: 0, docs: 0 };
  const profileUser = getProfileUsernameFromPath();
  const ownUser = getOwnInstagramUsername();

  if (ownUser && profileUser === ownUser && /\b(Followers|Following)\b/i.test(heading) && latestSnap) {
    const isFollowersM = /\bFollowers\b/i.test(heading);
    const tKey = isFollowersM ? 'followers' : 'following';
    const curSet = isFollowersM ? followerSet : followingSet;
    const newlySeen = [];
    for (const link of userLinks) {
      const uname = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase();
      if (uname && !curSet.has(uname) && !liveNotifSyncedCache.has(`modal:${tKey}:${uname}`)) {
        liveNotifSyncedCache.add(`modal:${tKey}:${uname}`);
        newlySeen.push(uname);
      }
    }
    if (newlySeen.length > 0) {
      Promise.all(newlySeen.slice(0, 15).map((u) => syncLatestSnapshotUser(u, isFollowersM ? { addFollower: true } : { addFollowing: true }))).then((results) => {
        const cnt = results.filter(Boolean).length;
        if (cnt > 0) showInsightsToast(`🔄 Auto-synced +${cnt} ${tKey}`);
      });
    }
  }

  if (/^Following$/i.test(heading) && profileUser && ownUser && profileUser !== ownUser && !followerSet.has(profileUser) && !liveSyncedSelfFollowCache.has(profileUser)) {
    const seesOwnHandle = userLinks.some((a) => {
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      return parts[0]?.toLowerCase() === ownUser;
    });
    if (seesOwnHandle) {
      liveSyncedSelfFollowCache.add(profileUser);
      syncLatestSnapshotUser(profileUser, { addFollower: true }).then((ok) => {
        if (ok) showInsightsToast(`🎉 @${profileUser} follows you! Synced live`);
      });
    }
  }
  if (/^Followers$/i.test(heading) && profileUser && ownUser && profileUser !== ownUser && !followingSet.has(profileUser) && !liveSyncedSelfFollowCache.has(`fg:${profileUser}`)) {
    const seesOwnHandle = userLinks.some((a) => {
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      return parts[0]?.toLowerCase() === ownUser;
    });
    if (seesOwnHandle) {
      liveSyncedSelfFollowCache.add(`fg:${profileUser}`);
      syncLatestSnapshotUser(profileUser, { addFollowing: true });
    }
  }

  for (const link of userLinks) {
    const row = link.closest('div[role="listitem"]') || link.parentElement?.parentElement?.parentElement;
    if (!row) continue;

    const u = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0].toLowerCase();
    const rowText = row.innerText || '';
    const isDoc = verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b|pgimer|aiims)\b/i.test(rowText);
    const rowNativeBtnTxt = (Array.from(row.querySelectorAll('button')).find((b) => !b.closest('.ig-insights-modal-act'))?.textContent || '').trim();
    const isF = followerSet.has(u) || /^Follow\s+Back$/i.test(rowNativeBtnTxt);
    const isFg = followingSet.has(u) || /^Following\b/i.test(rowNativeBtnTxt);
    const isMutual = Boolean(latestSnap && isF && isFg);
    const isNotBack = Boolean(latestSnap && !isF && isFg);
    const isInbound = Boolean((latestSnap && isF && !isFg) || /\bFollows you\b/i.test(rowText));
    const isVerifiedRow = Boolean(row.querySelector('svg[aria-label*="Verified" i]'));
    const isTaggedUnf = tagsMap[u] === 'Unfollow';
    const isPrRow = !wlSet.has(u) && Boolean(
      prFlagsMap[u]
      || knownPrRiskUsers.has(u)
      || /(onlyfans|nsfw|xxx|porn|erotic|lingerie|18plus|brazzers|pornhub|chaturbate|\b(?:bitch|slut|whore|hoe)\b)/i.test(`${u} ${rowText}`)
      || classifyContentPrRisk(`${u} ${rowText}`)
      || /🔞|🌶️/.test(rowText)
    );

    counts.all += 1;
    if (isNotBack) counts.notback += 1;
    if (isInbound) counts.inbound += 1;
    if (isMutual) counts.mutuals += 1;
    if (isTaggedUnf) counts.unfollow += 1;
    if (isPrRow) counts.pr += 1;
    if (isVerifiedRow) counts.verified += 1;
    if (isDoc) counts.docs += 1;

    if (isNotBack || isPrRow) {
      row.style.borderLeft = '2px solid rgba(239, 68, 68, 0.55)';
      row.style.paddingLeft = '6px';
    }

    if (!row.querySelector('.ig-insights-modal-pill')) {
      const pill = document.createElement('span');
      pill.className = 'ig-insights-modal-pill';

      let label = '';
      if (latestSnap) {
        if (isMutual) {
          pill.classList.add('good');
          label = 'Mutual';
        } else if (isF) {
          pill.classList.add('good');
          label = 'Follows you';
        } else if (isFg) {
          pill.classList.add('warn');
          label = 'Not back';
        }
      }
      if (isPrRow) {
        pill.classList.remove('good');
        pill.classList.add('warn');
        label = label ? `${label} · ⚠ PR` : '⚠ PR';
      }

      const parts = [];
      if (label) parts.push(label);
      if (isDoc) parts.push('⚕ Doc');
      if (wlSet.has(u)) parts.push('🛡');
      if (parts.length) {
        pill.textContent = parts.join(' · ');
        link.insertAdjacentElement('afterend', pill);
      }

      const actWrap = pill.parentElement || link.parentElement;
      if (actWrap && !row.querySelector('.ig-insights-modal-act') && u !== ownUser) {
        const unfChip = document.createElement('button');
        unfChip.type = 'button';
        unfChip.className = `ig-insights-modal-pill ig-insights-modal-act${isTaggedUnf ? ' warn' : ''}`;
        unfChip.style.cursor = 'pointer';
        unfChip.textContent = isTaggedUnf ? '✓✂' : '✂';
        unfChip.title = `Tag @${u} as Unfollow`;
        unfChip.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || {};
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.tags = acc.tags || {};
            if (acc.tags[u] === 'Unfollow') delete acc.tags[u];
            else acc.tags[u] = 'Unfollow';
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          } catch {}
        });

        const saveChip = document.createElement('button');
        saveChip.type = 'button';
        const isSavedRow = savedSet.has(u);
        saveChip.className = `ig-insights-modal-pill ig-insights-modal-act${isSavedRow ? ' good' : ''}`;
        saveChip.style.cursor = 'pointer';
        saveChip.textContent = isSavedRow ? '★' : '☆';
        saveChip.title = `Save @${u} privately to Watchlist`;
        saveChip.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || {};
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.savedProfiles = Array.isArray(acc.savedProfiles) ? acc.savedProfiles : [];
            const idx = acc.savedProfiles.findIndex((p) => p.username === u);
            if (idx >= 0) acc.savedProfiles.splice(idx, 1);
            else acc.savedProfiles.unshift({ username: u, href: `https://www.instagram.com/${encodeURIComponent(u)}/`, timestamp: Math.floor(Date.now() / 1000) });
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          } catch {}
        });

        const wlChip = document.createElement('button');
        wlChip.type = 'button';
        const isWlRow = wlSet.has(u);
        wlChip.className = `ig-insights-modal-pill ig-insights-modal-act${isWlRow ? ' good' : ''}`;
        wlChip.style.cursor = 'pointer';
        wlChip.textContent = '🛡';
        wlChip.title = isWlRow ? `Remove @${u} from Whitelist` : `Whitelist @${u} (protect from Unfollow)`;
        wlChip.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            const res = await chrome.storage.local.get(STORAGE_KEY);
            const cur = res[STORAGE_KEY] || {};
            const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
            if (!acc) return;
            acc.whitelist = Array.isArray(acc.whitelist) ? acc.whitelist : [];
            if (acc.whitelist.includes(u)) acc.whitelist = acc.whitelist.filter((x) => x !== u);
            else acc.whitelist.push(u);
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          } catch {}
        });

        const actsSpan = document.createElement('span');
        actsSpan.className = 'ig-insights-modal-acts';
        actsSpan.style.cssText = 'display:inline-flex;align-items:center;gap:2px;flex-shrink:0;vertical-align:middle;';
        actsSpan.append(unfChip, saveChip, wlChip);
        actWrap.appendChild(actsSpan);
      }
    }

    const showRow = activeModalFilter === 'all'
      || (activeModalFilter === 'notback' && isNotBack)
      || (activeModalFilter === 'inbound' && isInbound)
      || (activeModalFilter === 'mutuals' && isMutual)
      || (activeModalFilter === 'unfollow' && isTaggedUnf)
      || (activeModalFilter === 'pr' && isPrRow)
      || (activeModalFilter === 'verified' && isVerifiedRow)
      || (activeModalFilter === 'docs' && isDoc);
    row.style.display = showRow ? '' : 'none';
  }

  const fBarEl = dialog.querySelector('.ig-insights-modal-filter-bar');
  if (fBarEl) {
    fBarEl.querySelectorAll('button[data-mfilter]').forEach((b) => {
      const k = b.dataset.mfilter;
      const base = b.dataset.baseLabel || b.textContent;
      const c = counts[k] ?? 0;
      b.textContent = c > 0 ? `${base} (${c})` : base;
    });
    let livePill = fBarEl.querySelector('.ig-insights-modal-live-pill');
    if (!livePill) {
      livePill = document.createElement('span');
      livePill.className = 'ig-insights-intel-chip ig-insights-modal-live-pill';
      livePill.style.cursor = 'default';
      fBarEl.appendChild(livePill);
    }
    livePill.textContent = `🖼 ${modalAvatarBatch.length} av · ${counts.notback} not back`;
  }
}

function enhanceFeedAndSuggestedTags() {
  if (window.location.pathname.startsWith('/direct')) return;

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const tagsObj = activeAcc?.tags || {};
  const wlSet = new Set(activeAcc?.whitelist || []);
  const prFlagsFeed = activeAcc?.prFlags || {};
  const mutedFeed = activeAcc?.mutedProfiles || {};
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const prFlagsMap = activeAcc?.prFlags || {};
  const wlSetModal = new Set(activeAcc?.whitelist || []);
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);

  // 1. Home Feed Article Headers
  document.querySelectorAll('main article').forEach((article) => {
    if (article.dataset.igInsightsFeedTagged) return;
    const headerText = (article.querySelector('header')?.innerText || '').trim();
    if (/\b(Sponsored|Paid partnership)\b/i.test(headerText) || /\bSuggested for you\b/i.test(article.innerText.slice(0, 140))) {
      article.dataset.igInsightsSponsored = '1';
    }
    const authorLink = Array.from(article.querySelectorAll('a[href^="/"]')).find((a) => {
      if (a.querySelector('img')) return false;
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      return parts.length === 1 && !reserved.has(parts[0].toLowerCase());
    });
    if (!authorLink) return;
    article.dataset.igInsightsFeedTagged = '1';

    const u = (authorLink.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0].toLowerCase();
    const rowNativeBtnTxt = (Array.from(article.querySelectorAll('button')).find((b) => !b.closest('.ig-insights-modal-act'))?.textContent || '').trim();
    const isF = followerSet.has(u) || /^Follow\s+Back$/i.test(rowNativeBtnTxt);
    const isFg = followingSet.has(u) || /^Following\b/i.test(rowNativeBtnTxt);
    const isTaggedUnf = tagsObj[u] === 'Unfollow';
    const isPrFeed = Boolean(prFlagsFeed[u] && !wlSet.has(u));
    const isMutedFeed = Boolean(mutedFeed[u] || tagsObj[u] === 'Muted');
    if (isMutedFeed) article.dataset.igInsightsMuted = '1';
    const isNotBack = Boolean((latestSnap && !isF && isFg) || isTaggedUnf || isPrFeed);
    if (isNotBack) article.dataset.igInsightsNotback = '1';
    if (isPrFeed) {
      article.dataset.igInsightsPr = '1';
      article.querySelectorAll('img, video').forEach((media) => {
        if (media.closest('header')) return;
        const r = media.getBoundingClientRect();
        if (r.width >= 140) {
          media.style.filter = 'blur(18px)';
          media.style.transition = 'filter 0.2s ease';
          media.dataset.igInsightsBlurred = '1';
        }
      });
      article.querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]').forEach((svg) => {
        const btn = svg.closest('button, div[role="button"]');
        if (btn && !btn.dataset.igInsightsLikeGuard) {
          btn.dataset.igInsightsLikeGuard = '1';
          btn.style.outline = '1.5px solid rgba(239, 68, 68, 0.75)';
          btn.style.borderRadius = '50%';
          btn.title = '⚠ PR Risk — liking this post is blocked by PR Like-Guard';
        }
      });
    }

    const parts = [];
    let tone = (isTaggedUnf || isPrFeed) ? 'warn' : '';
    if (latestSnap) {
      if (isF && isFg) {
        const zcmFeed = window.__odysseyCore?.evaluateZeroContextMutual?.({
          username: u,
          isMutual: true,
          tags: tagsObj,
          notes: activeAcc?.notes,
          whitelist: activeAcc?.whitelist,
          dmNeedsReply: activeAcc?.dmNeedsReply,
          lastDmAt: activeAcc?.lastDmAt,
          followReasons: activeAcc?.followReasons,
          lastInteractionAt: activeAcc?.lastInteractionAt,
          followedAt: activeAcc?.followedAt,
        });
        if (zcmFeed?.isZeroContext) { parts.push('0-Context'); tone = 'warn'; }
        else { parts.push('Mutual'); tone = 'good'; }
      }
      else if (isF) { parts.push('Follows you'); tone = 'good'; }
      else if (isFg) { parts.push('Not back'); tone = 'warn'; }
    }
    if (isPrFeed) { parts.push('PR Risk'); tone = 'warn'; }
    const isPeerFeed = /\b(dr[._]|phd|md\b|founder|engineer|writer|author|artist|educator)\b/i.test(`${u} ${headerText}`);
    if (verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u)) parts.push('Doc');
    else if (isPeerFeed && !isPrFeed) { parts.push('Peer'); if (!tone) tone = 'good'; }
    if (tagsObj[u]) parts.push(tagsObj[u]);
    if (wlSet.has(u)) parts.push('WL');

    if (parts.length > 0 && !authorLink.parentElement?.querySelector('.ig-insights-modal-pill')) {
      const pill = document.createElement('span');
      pill.className = `ig-insights-modal-pill${tone ? ` ${tone}` : ''}`;
      pill.textContent = parts.join(' · ');
      authorLink.insertAdjacentElement('afterend', pill);
    }

    if (!authorLink.parentElement?.querySelector('.ig-insights-feed-why')) {
      const whyFeedBtn = document.createElement('button');
      whyFeedBtn.type = 'button';
      whyFeedBtn.className = 'ig-insights-modal-pill ig-insights-feed-why';
      whyFeedBtn.style.cursor = 'pointer';
      whyFeedBtn.textContent = '?';
      whyFeedBtn.title = `Why do I follow @${u}?`;
      whyFeedBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const reason = activeAcc?.followReasons?.[u] || activeAcc?.notes?.[u] || (activeAcc?.followedAt?.[u] ? `Followed ${new Date(activeAcc.followedAt[u]).toLocaleDateString()}` : 'No saved context — pre-snapshot follow');
        showInsightsToast(`@${u}: ${reason}`);
      });
      authorLink.parentElement?.appendChild(whyFeedBtn);
    }

    if ((isFg || isNotBack) && !authorLink.parentElement?.querySelector('.ig-insights-feed-quicktag')) {
      const qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 'ig-insights-modal-pill ig-insights-feed-quicktag';
      qBtn.style.cursor = 'pointer';
      qBtn.textContent = tagsObj[u] === 'Unfollow' ? 'Unfollow ✓' : 'Cut';
      qBtn.title = `Quick-tag @${u} as Unfollow`;
      qBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await window.__odysseyCore?.sendStatePatch?.({ op: 'toggleTag', username: u, tag: 'Unfollow', toggle: true });
        showInsightsToast(`Updated Unfollow tag for @${u}`);
      });
      authorLink.parentElement?.appendChild(qBtn);
    }
  });

  // 2. Suggested-for-You Sidebar & Profile Carousel
  const suggestedContainers = Array.from(document.querySelectorAll('div, aside, section')).filter((el) => {
    const t = el.innerText || '';
    const r = el.getBoundingClientRect();
    return t.includes('Suggested for you') && el.querySelectorAll('a[href^="/"]').length >= 2 && r.width > 180 && r.height < 650;
  });
  const aside = suggestedContainers[suggestedContainers.length - 1] || null;
  if (aside) {
    Array.from(aside.querySelectorAll('a[href^="/"]')).forEach((a) => {
      if (a.querySelector('img')) return;
      const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
      if (parts.length !== 1 || reserved.has(parts[0].toLowerCase())) return;
      const row = a.closest('li') || a.parentElement?.parentElement?.parentElement;
      if (!row || row.querySelector('.ig-insights-modal-pill')) return;
      const u = parts[0].toLowerCase();
      const rowText = row.innerText || '';
      if (/\b(Switch|See all)\b/i.test(rowText)) return;
      const isDoc = verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b)\b/i.test(rowText);
      const isPeerSug = !isDoc && /\b(phd|iit|iim|scientist|founder|engineer|writer|author|artist|educator|professor)\b/i.test(rowText);
      const hasMut = /followed by/i.test(rowText);
      const isF = followerSet.has(u);
      const isFg = followingSet.has(u);
      const badges = [];
      let tone = '';
      if (isF && isFg) { badges.push('Mutual'); tone = 'good'; }
      else if (isF) { badges.push('Follows you'); tone = 'good'; }
      if (isDoc) { badges.push('⚕ Doc'); tone = 'good'; }
      else if (isPeerSug) { badges.push('★ Peer'); tone = 'good'; }
      else if (hasMut) { badges.push('Mutuals'); tone = 'good'; }
      if (badges.length === 0) return;

      const pill = document.createElement('span');
      pill.className = `ig-insights-modal-pill${tone ? ` ${tone}` : ''}`;
      pill.textContent = badges.join(' · ');
      a.insertAdjacentElement('afterend', pill);
    });
  }
}

function enhanceReelsOverlay() {
  if (!window.location.pathname.startsWith('/reels')) return;
  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const verifiedDocs = activeAcc?.verifiedDocs || {};
  const reserved = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);

  document.querySelectorAll('main a[href^="/"]').forEach((a) => {
    if (a.closest('nav, header, div[role="dialog"]') || a.querySelector('img')) return;
    const parts = (a.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (parts.length !== 1) return;
    const u = parts[0].toLowerCase();
    if (reserved.has(u)) return;
    const row = a.closest('div') || a.parentElement;
    if (!row) return;

    if (!row.querySelector('.ig-insights-modal-pill')) {
      const badges = [];
      let tone = '';
      if (latestSnap) {
        const isF = followerSet.has(u);
        const isFg = followingSet.has(u);
        if (isF && isFg) { badges.push('Mutual'); tone = 'good'; }
        else if (isF) { badges.push('Follows you'); tone = 'good'; }
        else if (isFg) { badges.push('Not back'); tone = 'warn'; }
      }
      const nearText = (a.closest('section, article, div')?.innerText || '').slice(0, 260);
      const reelWrap = a.closest('section, article') || row.parentElement?.parentElement;
      const reelContentPr = classifyContentPrRisk(`${u} ${nearText}`);
      const reelAdultPr = /\b(moan(?:ing)?|yoni|tantric|(?:sensual|erotic|boob|pussy)\s*massage|boob(?:s|ies)?|pussy|fingering|horny|asmr\s*moan|onlyfans|lingerie|boudoir|nsfw)\b/i.test(`${u} ${nearText}`);
      const reelTrendPr = /(#(?:spicy|vip|18\+|onlyfans|linkinbio|dmforpromo|followforfollow|thirsttrap|baddie|lingerie)|link\s*in\s*bio|dm\s*for\s*(?:promo|collab|vip)|subscribe\s*to\s*my)/i.test(nearText);
      const toggleReelBlur = (wrap, forceBlur) => {
        const video = wrap?.querySelector('video');
        if (!video) return false;
        const next = typeof forceBlur === 'boolean' ? forceBlur : wrap.dataset.igInsightsBlurred !== '1';
        video.style.filter = next ? 'blur(22px) brightness(0.65)' : '';
        video.style.transition = 'filter 0.2s ease';
        wrap.dataset.igInsightsBlurred = next ? '1' : '0';
        return next;
      };
      if (knownPrRiskUsers.has(u) || reelContentPr || reelAdultPr || reelTrendPr) {
        if (reelWrap) {
          reelWrap.dataset.igInsightsPr = '1';
          toggleReelBlur(reelWrap, true);
        }
        badges.push(reelContentPr ? `⚠ ${reelContentPr.category}` : (reelTrendPr ? '⚠ Promo/Trend' : '⚠ PR'));
        tone = 'warn';
      } else if (verifiedDocs[u] === 'verified' || /(?:^|[_.\s])dr[._][a-z]/i.test(u) || /\b(dr\.?\s*[a-z]{2,}|mbbs|md\b|bds\b|medicine|neet|usmle|pgimer|aiims)\b/i.test(nearText)) {
        badges.push('⚕ Doc');
        if (!tone) tone = 'good';
      }
      if (badges.length > 0) {
        const pill = document.createElement('span');
        pill.className = `ig-insights-modal-pill${tone ? ` ${tone}` : ''}`;
        pill.style.marginTop = '3px';
        pill.style.marginLeft = '4px';
        pill.textContent = badges.join(' · ');
        a.insertAdjacentElement('afterend', pill);
      }
    }

    const followBtn = Array.from(row.parentElement?.querySelectorAll('button, [role="button"]') || []).find(
      (b) => /^(Follow|Follow Back)$/i.test((b.textContent || '').trim())
    );
    const anchorTarget = followBtn || a;
    if (anchorTarget && !row.parentElement?.querySelector('.ig-insights-reels-pr-btn')) {
      const reelWrap = a.closest('section, article') || row.parentElement?.parentElement;
      const nearText = (a.closest('section, article, div')?.innerText || '').slice(0, 260);
      const setReelBlurState = (blurred) => {
        const video = reelWrap?.querySelector('video');
        if (!video) return false;
        video.style.filter = blurred ? 'blur(22px) brightness(0.65)' : '';
        video.style.transition = 'filter 0.2s ease';
        reelWrap.dataset.igInsightsBlurred = blurred ? '1' : '0';
        blurBtn.textContent = blurred ? '👁 Unblur' : '👁 Blur';
        return blurred;
      };
      const sampleReelVisual = async (video) => {
        let frameBlob = null;
        let skinRatio = 0;
        try {
          if (video && video.videoWidth > 0 && video.videoHeight > 0) {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = Math.max(90, Math.round((video.videoHeight / video.videoWidth) * 160));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
              let skinPixels = 0;
              const totalPixels = canvas.width * canvas.height;
              for (let i = 0; i < imgData.length; i += 4) {
                const r = imgData[i];
                const g = imgData[i + 1];
                const b = imgData[i + 2];
                if (r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15 && (Math.max(r, g, b) - Math.min(r, g, b)) > 15) {
                  skinPixels += 1;
                }
              }
              skinRatio = skinPixels / totalPixels;
              frameBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
            }
          }
        } catch {}
        return { frameBlob, skinRatio };
      };
      const persistReelPrFlag = async () => {
        knownPrRiskUsers.add(u);
        if (reelWrap) reelWrap.dataset.igInsightsPr = '1';
        prBtn.textContent = '⚠ PR';
        setReelBlurState(true);
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
          const acc = (cur.accounts || []).find((x) => x.id === cur.activeAccountId) || cur.accounts?.[0];
          if (!acc) return;
          acc.prFlags = acc.prFlags || {};
          acc.tags = acc.tags || {};
          acc.prFlags[u] = Date.now();
          acc.tags[u] = 'PR Risk';
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          showInsightsToast(`⚠ Flagged @${u} -> PR Risk`);
        } catch {}
      };

      const prBtn = document.createElement('button');
      prBtn.type = 'button';
      prBtn.className = 'ig-insights-intel-chip ig-insights-reels-pr-btn';
      prBtn.style.cssText = 'margin-left:6px;padding:2px 7px;font-size:11px;';
      prBtn.textContent = knownPrRiskUsers.has(u) ? '⚠ PR' : '⚑ PR';
      prBtn.title = `Flag @${u} as PR Risk (blocks public likes/follows & blurs video)`;
      prBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await persistReelPrFlag();
      });

      const blurBtn = document.createElement('button');
      blurBtn.type = 'button';
      blurBtn.className = 'ig-insights-intel-chip ig-insights-reels-blur-btn';
      blurBtn.style.cssText = 'margin-left:4px;padding:2px 7px;font-size:11px;';
      blurBtn.textContent = reelWrap?.dataset.igInsightsBlurred === '1' ? '👁 Unblur' : '👁 Blur';
      blurBtn.title = 'Toggle video blur for this Reel';
      blurBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setReelBlurState(reelWrap?.dataset.igInsightsBlurred !== '1');
      });

      const aiBtn = document.createElement('button');
      aiBtn.type = 'button';
      aiBtn.className = 'ig-insights-intel-chip ig-insights-reels-ai-btn';
      aiBtn.style.cssText = 'margin-left:4px;padding:2px 7px;font-size:11px;';
      aiBtn.textContent = '✨ AI';
      aiBtn.title = 'Run on-device AI PR Risk check on this Reel';
      aiBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        aiBtn.textContent = '✨ ...';
        const video = reelWrap?.querySelector('video');
        const { frameBlob, skinRatio } = await sampleReelVisual(video);

        const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
        if (lm && typeof lm.create === 'function') {
          try {
            const session = await lm.create({ expectedInputs: frameBlob ? [{ type: 'image' }, { type: 'text' }] : [{ type: 'text' }] }).catch(() => lm.create());
            const promptText = `Classify this Instagram Reel as RISK (thirst-trap, cleavage/NSFW, promo/OnlyFans, engagement-bait) or SAFE. Reply with one word: RISK or SAFE.\nAccount: @${u}\nContext: "${nearText.slice(0, 220)}"`;
            const raw = frameBlob
              ? await session.prompt([{ role: 'user', content: [{ type: 'text', value: promptText }, { type: 'image', value: frameBlob }] }]).catch(() => session.prompt(promptText))
              : await session.prompt(promptText);
            const verdict = String(raw || '').trim().toUpperCase();
            if (verdict.includes('RISK') || skinRatio >= 0.42) {
              aiBtn.textContent = '✨ RISK';
              await persistReelPrFlag();
              return;
            }
            aiBtn.textContent = '✨ Safe';
            showInsightsToast(`✨ AI: @${u} looks safe`);
            return;
          } catch {}
        }

        if (skinRatio >= 0.42) {
          aiBtn.textContent = '✨ RISK';
          await persistReelPrFlag();
        } else {
          aiBtn.textContent = '✨ AI';
          showInsightsToast('Chrome Built-in AI unavailable — use ⚑ PR or 👁 Blur manually');
        }
      });

      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'ig-insights-intel-chip ig-insights-reels-skip-btn';
      skipBtn.style.cssText = 'margin-left:4px;padding:2px 7px;font-size:11px;';
      const isAutoSkipOn = () => {
        try { return localStorage.getItem('ig_insights_reels_autoskip') === '1'; } catch { return false; }
      };
      const syncSkipBtn = () => {
        skipBtn.textContent = isAutoSkipOn() ? '⏭ Skip: On' : '⏭ Skip: Off';
      };
      syncSkipBtn();
      skipBtn.title = 'Auto-skip PR / Visual Risk Reels';
      skipBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const next = !isAutoSkipOn();
        try { localStorage.setItem('ig_insights_reels_autoskip', next ? '1' : '0'); } catch {}
        syncSkipBtn();
        showInsightsToast(next ? '⏭ Auto-Skip PR Reels: ON' : '⏭ Auto-Skip PR Reels: OFF');
      });

      const triggerAutoSkipIfEnabled = () => {
        if (!isAutoSkipOn()) return;
        const nextBtn = document.querySelector('button[aria-label*="Next" i], svg[aria-label*="Down chevron" i]')?.closest('button')
          || document.querySelector('button[aria-label*="Down" i]');
        if (nextBtn) nextBtn.click();
        else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
      };

      [prBtn, blurBtn, aiBtn, skipBtn].forEach((btn) => {
        btn.style.position = 'relative';
        btn.style.zIndex = '5';
      });
      anchorTarget.insertAdjacentElement('afterend', skipBtn);
      anchorTarget.insertAdjacentElement('afterend', aiBtn);
      anchorTarget.insertAdjacentElement('afterend', blurBtn);
      anchorTarget.insertAdjacentElement('afterend', prBtn);

      if (reelWrap && !reelWrap.dataset.igInsightsAutoVisualChecked) {
        reelWrap.dataset.igInsightsAutoVisualChecked = '1';
        if (reelWrap.dataset.igInsightsPr === '1') {
          setTimeout(triggerAutoSkipIfEnabled, 450);
        } else {
          [500, 2000, 4000].forEach((delay) => {
            setTimeout(async () => {
              if (reelWrap.dataset.igInsightsPr === '1') return;
              const video = reelWrap.querySelector('video');
              const { skinRatio } = await sampleReelVisual(video);
              if (skinRatio >= 0.42) {
                reelWrap.dataset.igInsightsPr = '1';
                setReelBlurState(true);
                prBtn.textContent = '⚠ Visual Risk';
                triggerAutoSkipIfEnabled();
              }
            }, delay);
          });
        }
      }
    }
    if (followBtn && !followBtn.dataset.igInsightsReelsFollowBound) {
      followBtn.dataset.igInsightsReelsFollowBound = '1';
      followBtn.addEventListener('click', async () => {
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY];
          const acc = (cur?.accounts || []).find((x) => x.id === cur?.activeAccountId) || cur?.accounts?.[0];
          if (acc) {
            acc.followedAt = acc.followedAt || {};
            acc.followedAt[u] = Date.now();
            acc.followReasons = acc.followReasons || {};
            if (!acc.followReasons[u]) acc.followReasons[u] = 'From Reel';
            await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          }
          await syncLatestSnapshotUser(u, { addFollowing: true });
        } catch {}
      });
    }
  });
}

function applyZenModeTargets() {
  if (!currentPrefs.zenMode) {
    document.querySelectorAll('[data-ig-zen-count], [data-ig-zen-scoped]').forEach((el) => {
      delete el.dataset.igZenCount;
      delete el.dataset.igZenScoped;
    });
    return;
  }

  const tagNumericLeaf = (container) => {
    if (!container || container.querySelector('img, canvas')) return false;
    const leaves = Array.from(container.querySelectorAll('span')).filter((sp) => (
      sp.children.length === 0 && /^[\d.,]+\s*[kmb]?$/i.test((sp.textContent || '').trim())
    ));
    if (leaves.length > 0) {
      leaves.forEach((sp) => { sp.dataset.igZenCount = '1'; });
      container.dataset.igZenScoped = '1';
      return true;
    }
    return false;
  };

  // 1. Profile header follower/following counts (never touch Story Highlights or "Followed by..." mutuals)
  const header = document.querySelector('main header');
  if (header) {
    header.querySelectorAll('a[href*="/followers/"]:not([href*="mutual"]), a[href*="/following/"]').forEach((a) => {
      if (a.closest('.ig-insights-profile-bar, .ig-insights-intel-card') || a.querySelector('img, canvas')) return;
      if (/^Followed by\b/i.test((a.innerText || '').trim())) return;
      if (!tagNumericLeaf(a)) {
        a.dataset.igZenCount = '1';
      }
    });
    header.querySelectorAll('ul:not(:has(img)):not(:has(canvas)) li:nth-child(2), ul:not(:has(img)):not(:has(canvas)) li:nth-child(3)').forEach((li) => {
      if (li.closest('.ig-insights-profile-bar, .ig-insights-intel-card') || li.querySelector('img, canvas')) return;
      if (/^Followed by\b/i.test((li.innerText || '').trim())) return;
      if (!tagNumericLeaf(li)) {
        li.dataset.igZenCount = '1';
      }
    });
  }

  // 2. Post & Modal like counts ("923 others", "1,204 likes") — never blur liker mini-avatars or "Liked by username"
  document.querySelectorAll('a[href*="/liked_by/"]').forEach((a) => {
    if (a.querySelector('img, canvas')) return;
    const txt = (a.innerText || '').trim();
    if (/^[\d.,]+\s*[kmb]?\s*(likes?|others?)$/i.test(txt) || /^[\d.,]+\s*[kmb]?$/i.test(txt)) {
      a.dataset.igZenCount = '1';
    } else {
      a.dataset.igZenScoped = '1';
      a.querySelectorAll('span').forEach((sp) => {
        if (sp.children.length === 0 && /^[\d.,]+\s*[kmb]?\s*(likes?|others?)$/i.test((sp.textContent || '').trim())) {
          sp.dataset.igZenCount = '1';
        }
      });
    }
  });

  document.querySelectorAll('article section span, article section button, div[role="dialog"] section span, div[role="dialog"] section button').forEach((el) => {
    if (el.children.length > 0 || el.closest('.ig-insights-modal-bar, .ig-insights-food-card, .ig-insights-comment-bar')) return;
    const txt = (el.textContent || '').trim();
    if (/^[\d.,]+\s*[kmb]?\s+(likes?|views?|plays?)$/i.test(txt)) {
      el.dataset.igZenCount = '1';
    }
  });

  // 3. Reel & Grid view/like count overlays (skip our own .ig-insights-grid-badge)
  document.querySelectorAll('main a[href*="/reel/"] span, main a[href*="/p/"] span').forEach((sp) => {
    if (sp.children.length > 0 || sp.closest('.ig-insights-grid-badge, .ig-insights-media-bar')) return;
    if (/^\d[\d.,]*\s*[kmb]?$/i.test((sp.textContent || '').trim())) {
      sp.dataset.igZenCount = '1';
    }
  });
}

function scanMediaElements() {
  applyZenModeTargets();
  if (Array.isArray(currentPrefs.zappedSelectors) && currentPrefs.zappedSelectors.length) {
    for (const sel of currentPrefs.zappedSelectors) {
      try {
        document.querySelectorAll(sel).forEach((el) => {
          if (!el.closest('.ig-insights-drawer, .ig-insights-profile-bar, .ig-insights-toast')) el.style.display = 'none';
        });
      } catch {}
    }
  }
  document.querySelectorAll('main article').forEach((art) => {
    const a = art.querySelector('header a[href^="/"], a[href^="/"]');
    const author = (a?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
    if (!author) return;
    const artAlt = Array.from(art.querySelectorAll('img[alt]')).map((i) => i.alt || '').join(' ');
    const artTxt = `${(art.innerText || '').slice(0, 900)} ${artAlt}`;
    if (matchesCustomFilter(`${author} ${artTxt}`)) {
      if (!art.dataset.igInsightsCustomBlocked) {
        art.dataset.igInsightsCustomBlocked = '1';
        sessionShieldCount += 1;
      }
      art.style.display = 'none';
      return;
    }
    const isSuggested = /\bSuggested for you\b/i.test(artTxt);
    const followBtn = Array.from(art.querySelectorAll('button, div[role="button"]')).find((b) => !b.closest('.ig-insights-feed-pr-btn') && FOLLOW_BTN_RE.test((b.textContent || '').trim()));

    if (!art.dataset.igInsightsPrChecked) {
      art.dataset.igInsightsPrChecked = '1';
      const nums = [];
      art.querySelectorAll('section button span, section a span').forEach((sp) => {
        if (sp.children.length > 0) return;
        const t = (sp.textContent || '').trim();
        if (/^[\d.,]+\s*[kmb]?$/i.test(t)) {
          const v = parseCompactCount(t);
          if (v !== null) nums.push(v);
        }
      });
      const postLikes = nums[0] ?? null;
      const postComments = nums[1] ?? null;
      const postShares = nums[3] ?? nums[2] ?? null;
      const isYogaFitnessBait = Boolean(
        isSuggested
        && /(yoga|pilates|stretch|flexib|fitness|gym|workout)/i.test(`${author} ${artTxt}`)
        && postLikes !== null && postLikes >= 5000 && postComments !== null && (postComments / Math.max(1, postLikes)) < 0.008
      );
      const isAiContent = /\b(AI content|Made with AI)\b/i.test(artTxt);
      const isAiBait = Boolean(
        isAiContent
        && ((postLikes !== null && postLikes >= 1000) || (postShares !== null && postLikes !== null && postShares >= postLikes))
      );
      const isAdultFeedBait = /\b(moan(?:ing)?|yoni|tantric|(?:sensual|erotic|boob|pussy)\s*massage|boob(?:s|ies)?|pussy|fingering|horny|asmr\s*moan|onlyfans|lingerie|boudoir|nsfw)\b/i.test(`${author} ${artTxt}`);
      const contentPrFeed = classifyContentPrRisk(`${author} ${artTxt}`);
      const isStrictReview = currentPrefs.strictPrGuard && knownPrReviewUsers.has(author);
      if (knownPrRiskUsers.has(author) || isStrictReview || (currentPrefs.guardSuggestedLikes && isSuggested && followBtn) || isYogaFitnessBait || isAiBait || isAdultFeedBait || contentPrFeed) {
        if (!art.dataset.igInsightsPr) sessionShieldCount += 1;
        art.dataset.igInsightsPr = '1';
        const likeBtn = art.querySelector(LIKE_SVG_SEL)?.closest('button, div[role="button"]');
        if (likeBtn && !likeBtn.dataset.igInsightsLikeGuard) {
          likeBtn.dataset.igInsightsLikeGuard = '1';
          likeBtn.style.outline = '1.5px solid rgba(239, 68, 68, 0.75)';
          likeBtn.style.borderRadius = '50%';
          likeBtn.title = contentPrFeed ? `⚠ ${contentPrFeed.category} — likes are public` : isAiBait ? '🤖 AI Bait Guard — likes are public' : isYogaFitnessBait ? '⚖ PR Watch (low comment depth) — likes are public' : '⚠ PR Risk Guard — likes are public';
        }
      } else if (knownPrReviewUsers.has(author)) {
        art.dataset.igInsightsPrReview = '1';
        const likeBtn = art.querySelector(LIKE_SVG_SEL)?.closest('button, div[role="button"]');
        if (likeBtn && !likeBtn.dataset.igInsightsLikeGuard) {
          likeBtn.dataset.igInsightsLikeGuard = '1';
          likeBtn.style.outline = '1.5px solid rgba(245, 158, 11, 0.75)';
          likeBtn.style.borderRadius = '50%';
          likeBtn.title = '⚖ PR Review — following/liking is public';
        }
      }
    }

    if ((isSuggested || followBtn) && followBtn && !art.querySelector('.ig-insights-feed-pr-btn')) {
      const prBtn = document.createElement('button');
      prBtn.type = 'button';
      prBtn.className = 'ig-insights-intel-chip ig-insights-feed-pr-btn';
      prBtn.style.cssText = 'margin-left:6px;padding:2px 7px;font-size:11px;';
      prBtn.textContent = knownPrRiskUsers.has(author) ? '⚠ PR' : knownPrReviewUsers.has(author) ? '⚖ PR Review' : '⚑ PR';
      prBtn.title = `Flag @${author} as PR Risk (blocks public likes/follows)`;
      prBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        art.dataset.igInsightsPr = '1';
        knownPrRiskUsers.add(author);
        prBtn.textContent = '⚠ PR';
        const likeBtn = art.querySelector(LIKE_SVG_SEL)?.closest('button, div[role="button"]');
        if (likeBtn) {
          likeBtn.style.outline = '1.5px solid rgba(239, 68, 68, 0.75)';
          likeBtn.style.borderRadius = '50%';
        }
        try {
          const res = await chrome.storage.local.get(STORAGE_KEY);
          const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
          const acc = (cur.accounts || []).find((x) => x.id === cur.activeAccountId) || cur.accounts?.[0];
          if (!acc) return;
          acc.prFlags = acc.prFlags || {};
          acc.tags = acc.tags || {};
          acc.prFlags[author] = Date.now();
          acc.tags[author] = 'PR Risk';
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
          showInsightsToast(`⚠ Flagged @${author} -> PR Risk`);
        } catch {}
      });
      followBtn.insertAdjacentElement('afterend', prBtn);
    }
  });

  // Scan Home Feed & Right Sidebar "Suggested for you" rows (PR/profanity guard, Doc tag, My Filters)
  document.querySelectorAll('button').forEach((sBtn) => {
    if (sBtn.closest('header, nav, article, div[role="dialog"], .ig-insights-profile-bar, .ig-insights-intel-card, .ig-insights-drawer, .ig-insights-home-todo') || sBtn.dataset.igInsightsSideSug) return;
    if (!/^Follow$/i.test((sBtn.textContent || '').trim())) return;
    sBtn.dataset.igInsightsSideSug = '1';
    const card = sBtn.closest('li, div[role="listitem"]') || sBtn.parentElement?.parentElement;
    if (!card) return;
    const cardLink = card.querySelector('a[href^="/"]');
    const sugHandle = (cardLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean)[0]?.toLowerCase() || '';
    const cardTxt = (card.innerText || '').slice(0, 240);

    if (matchesCustomFilter(`${sugHandle} ${cardTxt}`)) {
      sessionShieldCount += 1;
      card.style.display = 'none';
      return;
    }

    const isProfaneOrAdult = /\b(bitch|slut|whore|hoe|nsfw|18\+|onlyfans|fansly|chaturbate|pornhub|xvideos|stripchat|myfreecams)\b/i.test(`${sugHandle} ${cardTxt}`);
    const contentPrSug = classifyContentPrRisk(`${sugHandle} ${cardTxt}`);
    if (knownPrRiskUsers.has(sugHandle) || isProfaneOrAdult || contentPrSug) {
      sessionShieldCount += 1;
      sBtn.style.border = '2px solid #ef4444';
      sBtn.title = `⚠ PR Risk suggestion (${contentPrSug?.category || 'Explicit/PR'}) — Follow requires confirmation`;
      card.style.opacity = '0.68';
      bindPrRiskClickGuard(sBtn, 'Following suggested account', sugHandle || 'suggested', true);
      if (cardLink && !card.querySelector('.ig-insights-modal-pill')) {
        const pill = document.createElement('span');
        pill.className = 'ig-insights-modal-pill warn';
        pill.textContent = '⚠ PR';
        cardLink.insertAdjacentElement('afterend', pill);
      }
    } else if (/(?:^|[_.\s])dr[._][a-z]/i.test(sugHandle) || /\bdr\.?\s+[a-z]{2,}/i.test(cardTxt)) {
      if (cardLink && !card.querySelector('.ig-insights-modal-pill')) {
        const pill = document.createElement('span');
        pill.className = 'ig-insights-modal-pill good';
        pill.textContent = '⚕ Doc';
        cardLink.insertAdjacentElement('afterend', pill);
      }
    }
  });
  const curPath = window.location.pathname;
  if (curPath.startsWith('/accounts/')) window.__igInsightsOwnUser = '';
  if (curPath !== lastRoutePath) {
    if (lastRoutePath.startsWith('/reels')) lastFollowSource = 'From Reel';
    else if (lastRoutePath.startsWith('/explore')) lastFollowSource = 'From Explore';
    else if (lastRoutePath === '/' || lastRoutePath === '') lastFollowSource = 'From Feed';
    else {
      const prevParts = lastRoutePath.split('/').filter(Boolean);
      const reservedSrc = new Set(['direct', 'accounts', 'stories', 'p', 'reel', 'notifications']);
      if (prevParts.length >= 1 && !reservedSrc.has(prevParts[0].toLowerCase())) {
        const curUser = getProfileUsernameFromPath();
        if (prevParts[0].toLowerCase() !== curUser) {
          lastFollowSource = `Via @${prevParts[0].toLowerCase()}`;
        }
      }
    }
    lastRoutePath = curPath;
  }
  document.documentElement.classList.toggle('ig-insights-on-direct', curPath.startsWith('/direct'));
  if (currentPrefs.photoViewer || currentPrefs.saveMedia) {
    document.querySelectorAll('article img, main img').forEach(attachPhotoControls);
  }
  if (currentPrefs.videoPlayer || currentPrefs.saveMedia) {
    document.querySelectorAll('video').forEach(attachVideoControls);
  }
  enhanceProfilePage();
  enhanceStoryMentions();
  enhancePostComments();
  enhanceDirectThread();
  enhanceFollowListModal();
  enhanceNotificationsFollowSync();
  enhanceStoryViewersSync();
  enhanceAmbientAvatarSync();
  renderLiveCheckBar();
  enhanceFeedAndSuggestedTags();
  enhanceReelsOverlay();
  renderHomeLifeTodoWidget();
  filterFeedWithSignalFirewall();
  renderOdysseyIntentionalGate();
  checkOdysseyTruthTriggers();
  renderOdysseyTacticalPill();
}

function filterFeedWithSignalFirewall() {
  const odyPrefs = cachedState?.odysseyPrefs || {};
  if (odyPrefs.signalFirewall === false || !window.__odysseyCore?.evaluateSignalValue) return;
  const acc = (cachedState?.accounts || []).find((a) => a.id === cachedState?.activeAccountId) || cachedState?.accounts?.[0];
  const allowlist = [...(acc?.whitelist || []), ...(odyPrefs.signalAllowlist || [])];
  const blocklist = odyPrefs.signalBlocklist || [];
  const signalCache = cachedState?.signalCache || {};
  const persona = odyPrefs.truthPersona || 'eddie';

  // 1. Home & Profile Feed articles
  document.querySelectorAll('main article').forEach((article) => {
    if (article.dataset.odysseySignalChecked) return;
    article.dataset.odysseySignalChecked = '1';
    const userLink = article.querySelector('header a[href^="/"]');
    const parts = (userLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (parts.length !== 1) return;
    const handle = parts[0].toLowerCase();
    const res = window.__odysseyCore.evaluateSignalValue({
      username: handle,
      bioText: article.innerText?.slice(0, 400) || '',
      allowlist,
      blocklist,
      cachedVerdict: signalCache[handle] || null,
    });
    if (!res.blocked) return;
    article.dataset.odysseySignalFiltered = '1';
    const veil = document.createElement('div');
    veil.className = 'odyssey-signal-veil';
    const msg = document.createElement('span');
    const truth = window.__odysseyCore.deliverBrutalTruth?.('celebrity_noise', persona, { handle }) || res.reason;
    msg.textContent = `🛡 @${handle} · ${truth}`;
    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.className = 'odyssey-tactical-btn';
    showBtn.textContent = 'Show';
    showBtn.addEventListener('click', () => {
      delete article.dataset.odysseySignalFiltered;
      veil.remove();
    });
    veil.append(msg, showBtn);
    article.prepend(veil);
  });

  // 2. Explore tiles (scan img.alt when on /explore)
  if (window.location.pathname.startsWith('/explore')) {
    document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]').forEach((tile) => {
      if (tile.dataset.odysseyExploreChecked) return;
      tile.dataset.odysseyExploreChecked = '1';
      const img = tile.querySelector('img[alt]');
      const altText = img?.getAttribute('alt') || '';
      if (!altText) return;
      const res = window.__odysseyCore.evaluateSignalValue({
        username: '',
        bioText: altText,
        allowlist,
        blocklist,
      });
      if (!res.blocked) return;
      tile.dataset.odysseyExploreFiltered = '1';
      if (getComputedStyle(tile).position === 'static') tile.style.position = 'relative';
      const veil = document.createElement('div');
      veil.className = 'odyssey-explore-veil';
      const lbl = document.createElement('span');
      lbl.textContent = `🛡 ${res.category || 'Noise'} filtered`;
      const showBtn = document.createElement('button');
      showBtn.type = 'button';
      showBtn.className = 'odyssey-tactical-btn';
      showBtn.textContent = 'Show';
      showBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        delete tile.dataset.odysseyExploreFiltered;
        veil.remove();
      });
      veil.append(lbl, showBtn);
      tile.appendChild(veil);
    });
  }

  // 3. Suggested for you cards
  document.querySelectorAll('aside a[href^="/"], main a[href^="/"]').forEach((link) => {
    const row = link.closest('li') || link.closest('div[role="button"]')?.parentElement;
    if (!row || row.dataset.odysseySuggestedChecked) return;
    const containerText = row.closest('aside, section, div')?.innerText || '';
    if (!/Suggested/i.test(containerText)) return;
    row.dataset.odysseySuggestedChecked = '1';
    const parts = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (parts.length !== 1) return;
    const handle = parts[0].toLowerCase();
    const res = window.__odysseyCore.evaluateSignalValue({
      username: handle,
      bioText: row.innerText?.slice(0, 240) || '',
      allowlist,
      blocklist,
      cachedVerdict: signalCache[handle] || null,
    });
    if (res.blocked) {
      row.dataset.odysseySuggestedFiltered = '1';
    }
  });
}

function renderOdysseyIntentionalGate() {
  const path = window.location.pathname || '';
  const isGateRoute = path.startsWith('/reels') || path.startsWith('/explore');
  const existing = document.getElementById('odyssey-intentional-gate');
  if (!isGateRoute) {
    window.__odysseyGateUnlocked = false;
    if (existing) existing.remove();
    return;
  }
  if (!currentPrefs.intentionalGate || window.__odysseyGateUnlocked || existing || !document.body) return;

  const gate = document.createElement('div');
  gate.id = 'odyssey-intentional-gate';
  gate.className = 'odyssey-intentional-gate';

  const card = document.createElement('div');
  card.className = 'odyssey-gate-card';

  const title = document.createElement('div');
  title.className = 'odyssey-gate-title';
  title.textContent = path.startsWith('/reels') ? '⚡ Intentional Gate · Reels' : '⚡ Intentional Gate · Explore';

  const wisdom = window.__odysseyRaga?.getContextualWisdom?.('scroll_impulse', odysseyWisdomIdx)
    || { line: 'You have power over your mind—not outside events.', source: 'Marcus Aurelius' };
  const wisdomBox = document.createElement('div');
  wisdomBox.className = 'odyssey-gate-wisdom';
  wisdomBox.textContent = `"${wisdom.line}" — ${wisdom.source}`;

  const actions = document.createElement('div');
  actions.className = 'odyssey-gate-actions';

  const ragaBtn = document.createElement('button');
  ragaBtn.type = 'button';
  ragaBtn.className = 'odyssey-gate-btn';
  const curPrefs = cachedState?.odysseyPrefs || {};
  const raga = window.__odysseyRaga?.getPraharRaga?.(new Date().getHours(), curPrefs.ragaOverride || 'auto');
  ragaBtn.textContent = `▶ Play ${raga?.name || 'Prahar Raga'}`;
  ragaBtn.addEventListener('click', async () => {
    const opts = {
      hour: new Date().getHours(),
      ragaId: curPrefs.ragaOverride || 'auto',
      volume: Number.isFinite(Number(curPrefs.ragaVolume)) ? Number(curPrefs.ragaVolume) : 0.18,
      droneOnly: curPrefs.ragaMode === 'drone',
    };
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_TOGGLE', ...opts });
        if (res && res.supported !== false) {
          ragaBtn.textContent = res.playing ? `◉ ${res.raga?.name || 'Playing'}` : `▶ Play ${res.raga?.name || 'Prahar Raga'}`;
          return;
        }
      } catch {}
    }
    const out = window.__odysseyRaga?.toggleRagaAudio?.(opts.hour, opts);
    if (out) ragaBtn.textContent = out.playing ? `◉ ${out.raga.name}` : `▶ Play ${out.raga.name}`;
  });

  const continueBtn = document.createElement('button');
  continueBtn.type = 'button';
  continueBtn.className = 'odyssey-gate-btn primary';
  continueBtn.disabled = true;
  let secs = 5;
  continueBtn.textContent = `Breathe… Continue (${secs}s)`;
  const timer = setInterval(() => {
    secs -= 1;
    if (secs <= 0) {
      clearInterval(timer);
      continueBtn.disabled = false;
      continueBtn.textContent = 'Continue Intentionally';
    } else {
      continueBtn.textContent = `Breathe… Continue (${secs}s)`;
    }
  }, 1000);
  continueBtn.addEventListener('click', () => {
    clearInterval(timer);
    window.__odysseyGateUnlocked = true;
    gate.remove();
  });

  const leaveBtn = document.createElement('button');
  leaveBtn.type = 'button';
  leaveBtn.className = 'odyssey-gate-btn';
  leaveBtn.textContent = '← Return to Work / Home';
  leaveBtn.addEventListener('click', () => {
    clearInterval(timer);
    window.location.href = 'https://www.instagram.com/';
  });

  actions.append(ragaBtn, continueBtn, leaveBtn);
  card.append(title, wisdomBox, actions);
  gate.appendChild(card);
  document.body.appendChild(gate);
}

function checkOdysseyTruthTriggers() {
  if (!window.__odysseyCore?.deliverBrutalTruth) return;
  window.__odysseyTruthShown = window.__odysseyTruthShown || { lateNight: false, zeroOutput: false };
  window.__odysseyViewedProfiles = window.__odysseyViewedProfiles || new Set();

  const curProfile = getProfileUsernameFromPath();
  if (curProfile) window.__odysseyViewedProfiles.add(curProfile);

  const odyPrefs = cachedState?.odysseyPrefs || {};
  const persona = odyPrefs.truthPersona || 'eddie';
  const hr = new Date().getHours();

  if (!window.__odysseyTruthShown.lateNight && (hr >= 23 || hr < 4)) {
    window.__odysseyTruthShown.lateNight = true;
    const msg = window.__odysseyCore.deliverBrutalTruth('late_night_scroll', persona);
    if (msg) showInsightsToast(`⚡ ${msg}`);
    return;
  }

  if (!window.__odysseyTruthShown.zeroOutput && window.__odysseyViewedProfiles.size >= 10) {
    const acc = (cachedState?.accounts || []).find((a) => a.id === cachedState?.activeAccountId) || cachedState?.accounts?.[0];
    const todayKey = new Date().toISOString().slice(0, 10);
    const shippedToday = (acc?.proofOfWorkLog || []).some((w) => w?.date === todayKey || (w?.at && new Date(w.at).toISOString().slice(0, 10) === todayKey));
    if (!shippedToday) {
      window.__odysseyTruthShown.zeroOutput = true;
      const msg = window.__odysseyCore.deliverBrutalTruth('zero_output_day', persona);
      if (msg) showInsightsToast(`⚡ ${msg}`);
    }
  }
}

let odysseyWisdomIdx = 0;
let odysseyOffscreenRagaPlaying = null;
function renderOdysseyTacticalPill() {
  if (!window.__odysseyRaga || !document.body) return;
  let pill = document.getElementById('odyssey-tactical-pill');
  const odyPrefs = cachedState?.odysseyPrefs || {};
  const persona = ['eddie', 'hank', 'stoic'].includes(odyPrefs.truthPersona) ? odyPrefs.truthPersona : 'eddie';
  const ragaOpts = {
    ragaId: odyPrefs.ragaOverride || 'auto',
    volume: Number.isFinite(Number(odyPrefs.ragaVolume)) ? Number(odyPrefs.ragaVolume) : 0.18,
    droneOnly: odyPrefs.ragaMode === 'drone',
  };
  const raga = window.__odysseyRaga.getPraharRaga(new Date().getHours(), ragaOpts.ragaId);
  const playing = odysseyOffscreenRagaPlaying !== null ? odysseyOffscreenRagaPlaying : window.__odysseyRaga.isRagaPlaying();
  const showRagaPill = Boolean(playing || odyPrefs.ragaAuto || (odyPrefs.onboardingDone && (odyPrefs.uiDensity === 'warroom' || odyPrefs.userMode === 'creator' || odyPrefs.userMode === 'student')));
  if (!showRagaPill) {
    if (pill) pill.remove();
    return;
  }
  const hr = new Date().getHours();
  const wisdomCtx = hr >= 23 || hr < 4 ? 'late_night' : (window.location.pathname.startsWith('/reels') ? 'scroll_impulse' : 'work_focus');
  const wisdom = window.__odysseyRaga.getContextualWisdom(wisdomCtx, odysseyWisdomIdx);

  if (odyPrefs.ragaAuto && !playing && !window.__odysseyRagaAutoBound) {
    window.__odysseyRagaAutoBound = true;
    const autoStart = async () => {
      document.removeEventListener('pointerdown', autoStart, true);
      document.removeEventListener('keydown', autoStart, true);
      const curPrefs = cachedState?.odysseyPrefs || {};
      if (!curPrefs.ragaAuto) return;
      const opts = {
        hour: new Date().getHours(),
        ragaId: curPrefs.ragaOverride || 'auto',
        volume: Number.isFinite(Number(curPrefs.ragaVolume)) ? Number(curPrefs.ragaVolume) : 0.18,
        droneOnly: curPrefs.ragaMode === 'drone',
      };
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          const res = await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_START', ...opts });
          if (res && res.supported !== false) {
            odysseyOffscreenRagaPlaying = Boolean(res.playing);
            renderOdysseyTacticalPill();
            return;
          }
        } catch {}
      }
      if (window.__odysseyRaga && !window.__odysseyRaga.isRagaPlaying()) {
        const started = window.__odysseyRaga.startRagaAudio(opts.hour, opts);
        if (started) renderOdysseyTacticalPill();
      }
    };
    document.addEventListener('pointerdown', autoStart, { capture: true, once: true });
    document.addEventListener('keydown', autoStart, { capture: true, once: true });
  }

  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'odyssey-tactical-pill';
    pill.className = 'odyssey-tactical-pill';

    const ragaBtn = document.createElement('button');
    ragaBtn.type = 'button';
    ragaBtn.className = 'odyssey-tactical-btn';
    ragaBtn.dataset.role = 'raga';
    ragaBtn.addEventListener('click', async () => {
      const curPrefs = cachedState?.odysseyPrefs || {};
      const opts = {
        hour: new Date().getHours(),
        ragaId: curPrefs.ragaOverride || 'auto',
        volume: Number.isFinite(Number(curPrefs.ragaVolume)) ? Number(curPrefs.ragaVolume) : 0.18,
        droneOnly: curPrefs.ragaMode === 'drone',
      };
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          const res = await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_TOGGLE', ...opts });
          if (res && res.supported !== false) {
            odysseyOffscreenRagaPlaying = Boolean(res.playing);
            const rInfo = res.raga || raga;
            ragaBtn.classList.toggle('active', odysseyOffscreenRagaPlaying);
            ragaBtn.textContent = odysseyOffscreenRagaPlaying ? `◉ ${rInfo.name}` : `◎ ${rInfo.name}`;
            showInsightsToast(odysseyOffscreenRagaPlaying ? `🎵 ${rInfo.name} · ${rInfo.mood}` : '🔇 Raga paused');
            return;
          }
        } catch {}
      }
      const out = window.__odysseyRaga.toggleRagaAudio(opts.hour, opts);
      ragaBtn.classList.toggle('active', out.playing);
      ragaBtn.textContent = out.playing ? `◉ ${out.raga.name}` : `◎ ${out.raga.name}`;
      showInsightsToast(out.playing ? `🎵 ${out.raga.name} · ${out.raga.mood}` : '🔇 Raga paused');
    });

    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'odyssey-tactical-btn';
    modeBtn.dataset.role = 'ragaMode';
    modeBtn.title = 'Click: Toggle Tanpura+Alap / Drone Only · Shift+Click: Cycle Raga';
    modeBtn.addEventListener('click', async (e) => {
      const curPrefs = cachedState?.odysseyPrefs || {};
      const isPlayingNow = odysseyOffscreenRagaPlaying !== null ? odysseyOffscreenRagaPlaying : window.__odysseyRaga.isRagaPlaying();
      if (e.shiftKey) {
        const list = ['auto', ...window.__odysseyRaga.PRAHAR_RAGAS.map((r) => r.id)];
        const nextId = list[(list.indexOf(curPrefs.ragaOverride || 'auto') + 1) % list.length];
        await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { ragaOverride: nextId } });
        if (isPlayingNow) {
          const opts = {
            hour: new Date().getHours(),
            ragaId: nextId,
            volume: Number.isFinite(Number(curPrefs.ragaVolume)) ? Number(curPrefs.ragaVolume) : 0.18,
            droneOnly: curPrefs.ragaMode === 'drone',
          };
          if (odysseyOffscreenRagaPlaying) {
            await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_START', ...opts }).catch(() => {});
          } else {
            window.__odysseyRaga.startRagaAudio(opts.hour, opts);
          }
        }
        const nextRaga = window.__odysseyRaga.getPraharRaga(new Date().getHours(), nextId);
        showInsightsToast(nextId === 'auto' ? `🎵 Prahar Auto (${nextRaga.name})` : `🎵 ${nextRaga.name}`);
      } else {
        const nextMode = curPrefs.ragaMode === 'drone' ? 'alap' : 'drone';
        await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { ragaMode: nextMode } });
        if (isPlayingNow) {
          const opts = {
            hour: new Date().getHours(),
            ragaId: curPrefs.ragaOverride || 'auto',
            volume: Number.isFinite(Number(curPrefs.ragaVolume)) ? Number(curPrefs.ragaVolume) : 0.18,
            droneOnly: nextMode === 'drone',
          };
          if (odysseyOffscreenRagaPlaying) {
            await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_START', ...opts }).catch(() => {});
          } else {
            window.__odysseyRaga.startRagaAudio(opts.hour, opts);
          }
        }
        showInsightsToast(nextMode === 'drone' ? '🎵 Tanpura Drone Only' : '🎵 Tanpura + Raga Alap');
      }
      renderOdysseyTacticalPill();
    });

    const personaBtn = document.createElement('button');
    personaBtn.type = 'button';
    personaBtn.className = 'odyssey-tactical-btn';
    personaBtn.dataset.role = 'persona';
    personaBtn.title = 'Cycle Truth Persona: Eddie Morra / Hank Moody / Ancient Stoic';
    personaBtn.addEventListener('click', async () => {
      const order = ['eddie', 'hank', 'stoic'];
      const curP = cachedState?.odysseyPrefs?.truthPersona || 'eddie';
      const nextP = order[(order.indexOf(curP) + 1) % order.length];
      await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { truthPersona: nextP } });
      const label = nextP === 'eddie' ? 'Eddie' : (nextP === 'hank' ? 'Hank' : 'Stoic');
      personaBtn.textContent = label;
      showInsightsToast(`⚡ Truth Mode: ${label}`);
    });

    const winBtn = document.createElement('button');
    winBtn.type = 'button';
    winBtn.className = 'odyssey-tactical-btn';
    winBtn.dataset.role = 'win';
    winBtn.textContent = '+ Win';
    winBtn.title = 'Log Proof of Work today';
    winBtn.addEventListener('click', async () => {
      const title = window.prompt('What real work did you ship today?');
      if (!title || !title.trim()) return;
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'logProofOfWork',
        title: title.trim(),
        category: 'craft',
      });
      showInsightsToast(`🏆 Logged Win: ${title.trim().slice(0, 48)}`);
    });

    const wisdomEl = document.createElement('span');
    wisdomEl.className = 'odyssey-tactical-wisdom';
    wisdomEl.dataset.role = 'wisdom';
    wisdomEl.title = 'Click for next Ancient Wisdom verse';
    wisdomEl.addEventListener('click', () => {
      odysseyWisdomIdx += 1;
      const w = window.__odysseyRaga.getContextualWisdom(wisdomCtx, odysseyWisdomIdx);
      wisdomEl.textContent = `${w.line} — ${w.source}`;
    });

    pill.append(ragaBtn, modeBtn, personaBtn, winBtn, wisdomEl);
    document.body.appendChild(pill);

    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_STATUS', hour: hr, ragaId: ragaOpts.ragaId })
        .then((res) => {
          if (res && res.supported !== false) {
            odysseyOffscreenRagaPlaying = Boolean(res.playing);
            renderOdysseyTacticalPill();
          }
        })
        .catch(() => {});
    }
  }

  const ragaBtn = pill.querySelector('[data-role="raga"]');
  const modeBtn = pill.querySelector('[data-role="ragaMode"]');
  const personaBtn = pill.querySelector('[data-role="persona"]');
  const wisdomEl = pill.querySelector('[data-role="wisdom"]');
  if (ragaBtn) {
    ragaBtn.classList.toggle('active', Boolean(playing));
    ragaBtn.textContent = playing ? `◉ ${raga.name}` : `◎ ${raga.name}`;
    ragaBtn.title = `${raga.prahar} — ${raga.mood} (100% local Web Audio)`;
  }
  if (modeBtn) {
    modeBtn.textContent = ragaOpts.droneOnly ? 'Drone' : 'Alap';
  }
  if (personaBtn) {
    personaBtn.textContent = persona === 'eddie' ? 'Eddie' : (persona === 'hank' ? 'Hank' : 'Stoic');
  }
  if (wisdomEl) {
    wisdomEl.textContent = `${wisdom.line} — ${wisdom.source}`;
  }
}

function maybeShowOnboardingWizard(forceOpen = false) {
  if (document.querySelector('.odyssey-onboard-backdrop')) return;
  const ody = cachedState?.odysseyPrefs || {};
  if (!forceOpen && ody.onboardingDone) return;

  const core = window.__odysseyCore || {};
  const modes = core.ONBOARDING_MODES || {};
  let selectedMode = ody.userMode || 'creator';

  const backdrop = document.createElement('div');
  backdrop.className = 'odyssey-onboard-backdrop';
  const card = document.createElement('div');
  card.className = 'odyssey-onboard-card';

  const title = document.createElement('strong');
  title.style.fontSize = '16px';
  title.textContent = '⚡ Welcome to Odyssey OS — Pick Your Mode';
  const sub = document.createElement('div');
  sub.style.cssText = 'font-size:12px;color:#a1a1aa;line-height:1.45;';
  sub.textContent = 'Personalize Instagram in 10 seconds. 100% local — you can switch modes anytime.';

  const grid = document.createElement('div');
  grid.className = 'odyssey-mode-grid';
  const modeBtns = [];
  for (const [mId, mInfo] of Object.entries(modes)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `odyssey-mode-card${mId === selectedMode ? ' active' : ''}`;
    b.dataset.mode = mId;
    const h = document.createElement('div');
    h.style.cssText = 'font-weight:700;font-size:12.5px;margin-bottom:3px;';
    h.textContent = mInfo.label;
    const d = document.createElement('div');
    d.style.cssText = 'font-size:11px;color:#a1a1aa;line-height:1.35;';
    d.textContent = mInfo.desc;
    b.append(h, d);
    b.addEventListener('click', () => {
      selectedMode = mId;
      modeBtns.forEach((mb) => mb.classList.toggle('active', mb.dataset.mode === mId));
    });
    modeBtns.push(b);
    grid.appendChild(b);
  }

  const kwInput = document.createElement('input');
  kwInput.type = 'text';
  kwInput.placeholder = 'Your interest / niche keywords (comma-separated, e.g. medicine, code, music, photography)...';
  kwInput.value = Array.isArray(ody.nicheKeywords) ? ody.nicheKeywords.join(', ') : '';
  kwInput.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(5,6,8,0.6);color:#f5f5f7;font-size:12px;';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
  const skipBtn = document.createElement('button');
  skipBtn.type = 'button';
  skipBtn.className = 'ig-insights-pill-btn';
  skipBtn.textContent = 'Skip';
  skipBtn.addEventListener('click', async () => {
    backdrop.remove();
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({ op: 'setOdysseyPrefs', prefs: { onboardingDone: true } });
    }
  });
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'ig-insights-pill-btn';
  saveBtn.style.cssText = 'background:#f5f5f7;color:#050608;font-weight:700;border-color:#ffffff;';
  saveBtn.textContent = 'Activate Mode';
  saveBtn.addEventListener('click', async () => {
    const applied = typeof core.applyOnboardingMode === 'function'
      ? core.applyOnboardingMode(selectedMode, kwInput.value)
      : { odysseyPrefsPatch: { onboardingDone: true, userMode: selectedMode }, desktopPrefsPatch: {} };
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({ op: 'setOdysseyPrefs', prefs: applied.odysseyPrefsPatch });
    }
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      cur.desktopPrefs = { ...(cur.desktopPrefs || {}), ...applied.desktopPrefsPatch };
      await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      applyDesktopPrefs(cur.desktopPrefs);
    } catch {}
    backdrop.remove();
    showInsightsToast(`⚡ Activated ${modes[selectedMode]?.label || selectedMode}`);
  });

  actions.append(skipBtn, saveBtn);
  card.append(title, sub, grid, kwInput, actions);
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
}

function scanDmScamAndCache() {
  if (!window.location.pathname.startsWith('/direct')) return;
  const core = window.__odysseyCore || {};
  const dmShieldOn = cachedState?.odysseyPrefs?.dmScamShield !== false;
  const bubbles = Array.from(document.querySelectorAll('div[role="row"] div[dir="auto"], main div[dir="auto"]'));
  const latestTexts = [];
  for (const el of bubbles) {
    const txt = (el.textContent || '').trim();
    if (txt.length < 10 || txt.length > 600) continue;
    latestTexts.push(txt);
    if (dmShieldOn && !el.dataset.odysseyScamChecked && typeof core.detectDmScamSignals === 'function') {
      el.dataset.odysseyScamChecked = '1';
      const res = core.detectDmScamSignals(txt);
      if (res?.flagged && !el.parentElement?.querySelector('.odyssey-dm-scam-badge')) {
        const badge = document.createElement('div');
        badge.className = 'odyssey-dm-scam-badge';
        badge.textContent = `⚠ ${res.riskLevel}: ${res.reason}`;
        el.insertAdjacentElement('beforebegin', badge);
      }
    }
  }
  if (latestTexts.length > 0) {
    try {
      localStorage.setItem('ig_insights_dm_cache_v1', JSON.stringify({
        path: window.location.pathname,
        preview: latestTexts.slice(-5),
        at: Date.now(),
      }));
    } catch {}
  }
}

function stripLeadingEmoji(str = '') {
  return String(str || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').trim() || String(str || '').trim();
}

function createOdysseySvg(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const paths = {
    users: [
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
      'M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'.replace('-8', '8').replace('M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0 8z', ''),
    ],
    message: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
    eye: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z'],
    sliders: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M2 14h4', 'M10 8h4', 'M18 16h4'],
    sparkles: ['M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z'],
  };
  if (kind === 'users') {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '9');
    c.setAttribute('cy', '7');
    c.setAttribute('r', '4');
    svg.append(p, c);
  } else if (kind === 'eye') {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '3');
    svg.append(p, c);
  } else {
    for (const d of (paths[kind] || paths.sparkles)) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
  }
  return svg;
}

function renderHomeFeedIntentionBar() {
  if (window.location.pathname !== '/' && window.location.pathname !== '') return;
  const mainEl = document.querySelector('main');
  if (!mainEl || mainEl.querySelector('.odyssey-feed-intention-bar')) return;

  const bar = document.createElement('div');
  bar.className = 'odyssey-feed-intention-bar';

  const isFollowingFeed = window.location.search.includes('variant=following');

  const folBtn = document.createElement('button');
  folBtn.type = 'button';
  folBtn.className = `odyssey-seg-btn${isFollowingFeed ? ' active' : ''}`;
  folBtn.append(createOdysseySvg('users'), document.createTextNode(isFollowingFeed ? 'Following' : 'Following Only'));
  folBtn.addEventListener('click', () => {
    window.location.href = isFollowingFeed ? 'https://www.instagram.com/' : 'https://www.instagram.com/?variant=following';
  });

  const dmBtn = document.createElement('button');
  dmBtn.type = 'button';
  dmBtn.className = 'odyssey-seg-btn';
  dmBtn.append(createOdysseySvg('message'), document.createTextNode('DMs'));
  dmBtn.title = 'Jump straight to DMs without scrolling the feed';
  dmBtn.addEventListener('click', () => {
    window.location.href = 'https://www.instagram.com/direct/inbox/';
  });

  const densities = ['balanced', 'ghost', 'warroom'];
  let curDensity = cachedState?.odysseyPrefs?.uiDensity || 'balanced';
  const denBtn = document.createElement('button');
  denBtn.type = 'button';
  denBtn.className = 'odyssey-seg-btn';
  const denLabel = document.createTextNode(curDensity);
  denBtn.append(createOdysseySvg('eye'), denLabel);
  denBtn.addEventListener('click', async () => {
    curDensity = densities[(densities.indexOf(curDensity) + 1) % densities.length];
    denLabel.textContent = curDensity;
    if (document.body) document.body.classList.toggle('odyssey-density-ghost', curDensity === 'ghost');
    await window.__odysseyCore?.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { uiDensity: curDensity } });
    showInsightsToast(`Density: ${curDensity}`);
  });

  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = 'odyssey-seg-btn';
  modeBtn.append(createOdysseySvg('sliders'), document.createTextNode('Mode'));
  modeBtn.addEventListener('click', () => maybeShowOnboardingWizard(true));

  const div1 = document.createElement('span');
  div1.className = 'odyssey-seg-div';
  const div2 = document.createElement('span');
  div2.className = 'odyssey-seg-div';
  const div3 = document.createElement('span');
  div3.className = 'odyssey-seg-div';

  bar.append(folBtn, div1, dmBtn, div2, denBtn, div3, modeBtn);
  mainEl.prepend(bar);
}

function renderHomeLifeTodoWidget() {
  if (window.location.pathname !== '/' && window.location.pathname !== '') return;
  renderHomeFeedIntentionBar();
  maybeShowOnboardingWizard(false);

  const host = Array.from(document.querySelectorAll('div, aside')).find((el) => {
    const t = el.innerText || '';
    const r = el.getBoundingClientRect();
    return t.includes('Suggested for you') && r.width >= 240 && r.width <= 420 && r.left > window.innerWidth * 0.5;
  });
  if (!host) return;

  // Purge right-sidebar "Suggested for you" clutter when enabled or in Everyday Calm mode
  const shouldPurgeSug = Boolean(currentPrefs.hideSuggested || cachedState?.odysseyPrefs?.userMode === 'calm');
  for (const child of Array.from(host.children)) {
    if (child.classList?.contains('ig-insights-home-todo')) continue;
    if ((child.innerText || '').includes('Suggested for you')) {
      child.style.display = shouldPurgeSug ? 'none' : '';
    }
  }

  if (host.querySelector('.ig-insights-home-todo')) return;

  const odyPrefsHome = cachedState?.odysseyPrefs || {};
  const showLifeCard = Boolean(odyPrefsHome.onboardingDone && (odyPrefsHome.uiDensity === 'warroom' || odyPrefsHome.userMode === 'creator' || odyPrefsHome.userMode === 'student'));
  if (!showLifeCard) {
    host.querySelector('.ig-insights-home-todo')?.remove();
    return;
  }

  const core = window.__odysseyCore || {};
  const presets = core.LIFE_HABIT_PRESETS || {};
  let activePreset = cachedState?.odysseyPrefs?.lifePreset || 'creator';
  let customItems = Array.isArray(cachedState?.odysseyPrefs?.customLifeItems) ? [...cachedState.odysseyPrefs.customLifeItems] : [];

  const box = document.createElement('div');
  box.className = 'ig-insights-home-todo';

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:10px;';
  const titleWrap = document.createElement('div');
  titleWrap.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const title = document.createElement('span');
  title.style.cssText = 'font-weight:600;color:#f5f5f7;font-size:12px;';
  title.textContent = 'Life & Focus';
  const countBadge = document.createElement('span');
  countBadge.style.cssText = 'font-size:11px;color:#71717a;font-variant-numeric:tabular-nums;';
  countBadge.textContent = '0/0';
  titleWrap.append(title, countBadge);

  const headRight = document.createElement('div');
  headRight.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const presetSel = document.createElement('select');
  presetSel.className = 'odyssey-ghost-select';
  for (const [pKey, pLbl] of [['everyday', 'Everyday'], ['creator', 'Creator'], ['student', 'Student'], ['armor', 'Armor'], ['custom', 'Custom']]) {
    const o = document.createElement('option');
    o.value = pKey;
    o.textContent = pLbl;
    o.selected = pKey === activePreset;
    presetSel.appendChild(o);
  }

  const aiBtn = document.createElement('button');
  aiBtn.type = 'button';
  aiBtn.className = 'odyssey-icon-btn';
  aiBtn.appendChild(createOdysseySvg('sparkles'));
  aiBtn.title = 'Refresh daily checklist using Chrome Built-in AI';
  headRight.append(presetSel, aiBtn);
  head.append(titleWrap, headRight);

  const list = document.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

  const progWrap = document.createElement('div');
  progWrap.style.cssText = 'height:2px;border-radius:999px;background:rgba(255,255,255,0.06);overflow:hidden;margin-bottom:12px;';
  const progFill = document.createElement('div');
  progFill.style.cssText = 'height:100%;width:0%;background:rgba(245,245,247,0.85);transition:width 0.25s cubic-bezier(0.16,1,0.3,1);';
  progWrap.appendChild(progFill);

  const renderItems = async (overrideItems = null) => {
    list.replaceChildren();
    const todayKey = new Date().toISOString().slice(0, 10);
    const accs = cachedState?.accounts || [];
    const acc = accs.find((a) => a.id === cachedState?.activeAccountId) || accs[0];
    const done = acc?.lifeHabits?.date === todayKey && Array.isArray(acc.lifeHabits.completed) ? acc.lifeHabits.completed : [];
    const presetItems = activePreset === 'custom'
      ? customItems
      : (presets[activePreset] || presets.creator || []);
    const items = overrideItems || (acc?.aiDailyTodos?.date === todayKey && Array.isArray(acc.aiDailyTodos.items) ? acc.aiDailyTodos.items : presetItems);
    const doneCount = items.filter(([k]) => done.includes(k)).length;
    countBadge.textContent = `${doneCount}/${items.length}`;
    progFill.style.width = `${items.length ? Math.round((doneCount / items.length) * 100) : 0}%`;

    for (const [k, lbl] of items) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
      const leftLbl = document.createElement('label');
      leftLbl.style.cssText = 'display:flex;align-items:center;gap:9px;cursor:pointer;flex:1;color:#d4d4d8;font-size:12px;';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'odyssey-chk';
      chk.checked = done.includes(k);
      chk.addEventListener('change', async () => {
        await autoMarkLifeProgress({ habit: k });
      });
      const txt = document.createElement('span');
      txt.textContent = stripLeadingEmoji(lbl);
      leftLbl.append(chk, txt);
      row.appendChild(leftLbl);

      if (activePreset === 'custom') {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'odyssey-icon-btn';
        rm.style.cssText = 'width:18px;height:18px;font-size:11px;border:none;background:transparent;';
        rm.textContent = '×';
        rm.addEventListener('click', async () => {
          customItems = customItems.filter(([ck]) => ck !== k);
          await core.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { customLifeItems: customItems } });
          renderItems();
        });
        row.appendChild(rm);
      }
      list.appendChild(row);
    }
  };
  renderItems();

  presetSel.addEventListener('change', async () => {
    activePreset = presetSel.value;
    await core.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { lifePreset: activePreset } });
    renderItems();
  });

  const addRow = document.createElement('div');
  addRow.style.cssText = 'margin-top:10px;';
  const addInput = document.createElement('input');
  addInput.type = 'text';
  addInput.className = 'odyssey-inline-input';
  addInput.placeholder = 'Add habit… (Enter)';
  const commitNewHabit = async () => {
    const val = addInput.value.trim();
    if (!val) return;
    if (activePreset !== 'custom') {
      customItems = [...(presets[activePreset] || presets.creator || []), ...customItems];
      activePreset = 'custom';
      presetSel.value = 'custom';
    }
    customItems.push([`c_${Date.now()}`, val]);
    customItems = customItems.slice(0, 12);
    addInput.value = '';
    await core.sendStatePatch?.({ op: 'setOdysseyPrefs', prefs: { lifePreset: 'custom', customLifeItems: customItems } });
    renderItems();
  };
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitNewHabit();
    }
  });
  addRow.appendChild(addInput);

  aiBtn.addEventListener('click', async () => {
    aiBtn.style.opacity = '0.45';
    const raw = await generateOnDeviceReplies(`Daily ${activePreset} habit checklist`, [
      '30m walk | 2.5L water | 50m deep work | Screen off 10 PM',
    ]);
    const todayKey = new Date().toISOString().slice(0, 10);
    const parsed = raw[0]?.includes('|')
      ? raw[0].split('|').map((s, i) => [`ai_${i}`, s.trim()]).filter(([, s]) => s)
      : (presets[activePreset] || presets.creator);
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (acc) {
        acc.aiDailyTodos = { date: todayKey, items: parsed };
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
      }
    } catch {}
    aiBtn.style.opacity = '1';
    renderItems(parsed);
    showInsightsToast('Updated Life & Focus checklist');
  });

  box.append(head, progWrap, list, addRow);
  host.appendChild(box);
}

async function syncFromStorage() {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    cachedState = result[STORAGE_KEY] || null;
    applyDesktopPrefs(cachedState?.desktopPrefs || {});
  } catch {
    // Ignore if storage is unavailable
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) {
    document.querySelectorAll('.ig-insights-media-bar, .ig-insights-video-bar, .ig-insights-avatar-zoom, .ig-insights-profile-bar, .ig-insights-intel-card, .ig-insights-grid-badge, .ig-insights-comment-bar, .ig-insights-dm-context, .ig-insights-modal-pill').forEach((el) => el.remove());
    document.querySelectorAll('[data-ig-insights-feed-tagged]').forEach((el) => delete el.dataset.igInsightsFeedTagged);
    document.querySelectorAll('[data-ig-insights-bound]').forEach((el) => delete el.dataset.igInsightsBound);
    document.querySelectorAll('[data-ig-insights-video-bound]').forEach((el) => delete el.dataset.igInsightsVideoBound);
    document.querySelectorAll('[data-ig-insights-avatar-bound]').forEach((el) => delete el.dataset.igInsightsAvatarBound);
    cachedState = changes[STORAGE_KEY].newValue || null;
    applyDesktopPrefs(cachedState?.desktopPrefs || {});
    requestAnimationFrame(() => {
      try {
        enhanceProfilePage();
        enhanceFollowListModal();
      } catch {}
    });
  }
});

async function toggleCreatorDrawer() {
  window.__odysseySessionStart = window.__odysseySessionStart || Date.now();
  const existing = document.querySelector('.ig-insights-drawer');
  if (existing) {
    existing.remove();
    drawerOpen = false;
    return;
  }

  drawerOpen = true;
  const core = window.__odysseyCore || {};
  const todayKey = typeof core.getLocalDateKey === 'function'
    ? core.getLocalDateKey()
    : new Date().toISOString().slice(0, 10);

  let state = {};
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    state = res[STORAGE_KEY] || {};
  } catch {
    state = {};
  }

  const accs = Array.isArray(state.accounts) ? state.accounts : [];
  const activeAcc = accs.find((a) => a.id === state.activeAccountId) || accs[0];
  const persona = state?.odysseyPrefs?.truthPersona || 'eddie';

  const drawer = document.createElement('div');
  drawer.className = 'ig-insights-drawer';

  // Header
  const head = document.createElement('div');
  head.className = 'ig-insights-drawer-head';
  const title = document.createElement('strong');
  title.textContent = '⚡ Odyssey War Room (Alt+I)';
  const headActions = document.createElement('div');
  headActions.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const dashBtn = document.createElement('button');
  dashBtn.type = 'button';
  dashBtn.textContent = '📊 Dashboard';
  dashBtn.className = 'ig-insights-pill-btn';
  dashBtn.title = 'Open full IG Insights Dashboard (index.html#/dashboard)';
  dashBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' });
  });
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.className = 'ig-insights-pill-btn';
  closeBtn.addEventListener('click', () => {
    drawer.remove();
    drawerOpen = false;
  });
  headActions.append(dashBtn, closeBtn);
  head.append(title, headActions);
  drawer.appendChild(head);

  // Consumption-vs-Output Meter
  const meterBar = document.createElement('div');
  meterBar.className = 'odyssey-drawer-meter';
  const powLog = Array.isArray(activeAcc?.proofOfWorkLog) ? activeAcc.proofOfWorkLog : [];
  let shippedToday = powLog.filter((w) => w?.date === todayKey).length;
  const minsOnIg = Math.max(1, Math.round((Date.now() - window.__odysseySessionStart) / 60000));
  const meterText = document.createElement('span');
  const updateMeterText = () => {
    const mins = Math.max(1, Math.round((Date.now() - window.__odysseySessionStart) / 60000));
    meterText.textContent = `⏱ ${mins}m on IG · ${shippedToday} shipped today`;
  };
  updateMeterText();
  const winBtn = document.createElement('button');
  winBtn.type = 'button';
  winBtn.className = 'ig-insights-intel-chip good';
  winBtn.textContent = '+ Win';
  winBtn.title = 'Log 1 real-world Proof-of-Work win today';
  winBtn.addEventListener('click', async () => {
    const winTitle = window.prompt('What real work did you ship today?', 'Shipped focused work');
    if (!winTitle || !winTitle.trim()) return;
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({
        op: 'logProofOfWork',
        title: winTitle.trim(),
        category: 'craft',
        date: todayKey,
      });
    }
    shippedToday += 1;
    updateMeterText();
    showInsightsToast('✅ Win logged to Proof-of-Work');
  });
  meterBar.append(meterText, winBtn);
  drawer.appendChild(meterBar);

  // Workspace selector (if multiple accounts)
  if (accs.length > 1) {
    const accRow = document.createElement('div');
    accRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
    const accLbl = document.createElement('span');
    accLbl.style.cssText = 'font-size:11px;color:#94a3b8;';
    accLbl.textContent = 'Workspace:';
    const accSel = document.createElement('select');
    accSel.className = 'ig-insights-seg-select';
    accSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;flex:1;';
    for (const a of accs) {
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = a.name || a.id;
      opt.selected = a.id === activeAcc?.id;
      accSel.appendChild(opt);
    }
    accSel.addEventListener('change', async () => {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || {};
        cur.activeAccountId = accSel.value;
        await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        drawer.remove();
        drawerOpen = false;
        toggleCreatorDrawer();
      } catch {}
    });
    accRow.append(accLbl, accSel);
    drawer.appendChild(accRow);
  }

  // 3-Tab Bar
  const tabBar = document.createElement('div');
  tabBar.className = 'ig-insights-drawer-tabs';
  const drawerTabBtns = [];
  for (const [tKey, tLabel] of [
    ['xray', '⚡ Live X-Ray'],
    ['craft', '✍ Craft & Leverage'],
    ['warroom', '🛡 War Room'],
  ]) {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = 'ig-insights-drawer-tab';
    tBtn.dataset.tab = tKey;
    tBtn.textContent = tLabel;
    drawerTabBtns.push(tBtn);
    tabBar.appendChild(tBtn);
  }
  drawer.appendChild(tabBar);

  // Helper: Find active composer & insert or copy
  const insertOrCopy = async (text, label = 'Text') => {
    const composer = document.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"], textarea:not(.ig-insights-drawer textarea)');
    if (composer && typeof core.insertTextIntoComposer === 'function' && core.insertTextIntoComposer(composer, text)) {
      showInsightsToast(`✅ ${label} inserted into composer`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showInsightsToast(`📋 ${label} copied to clipboard`);
    } catch {
      showInsightsToast(`⚠️ Could not copy ${label}`);
    }
  };

  // =========================================================================
  // TAB 1: ⚡ LIVE X-RAY
  // =========================================================================

  // 1A. Context-Aware DM Counter-Move
  const dmCard = document.createElement('div');
  dmCard.className = 'ig-insights-drawer-card';
  dmCard.dataset.drawerTab = 'xray';
  const dmHead = document.createElement('div');
  dmHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
  const dmTitle = document.createElement('strong');
  dmTitle.textContent = 'DM Counter-Move';
  const dmBadge = document.createElement('span');
  dmBadge.style.cssText = 'font-size:10px;color:#94a3b8;';
  const isDirect = window.location.pathname.startsWith('/direct');
  dmBadge.textContent = isDirect ? 'Live Thread' : 'Tactical Simulator';
  dmHead.append(dmTitle, dmBadge);
  dmCard.appendChild(dmHead);

  const readLastVisibleDm = () => {
    if (!isDirect) return '';
    const nodes = Array.from(document.querySelectorAll('div[role="row"] div[dir="auto"], main div[dir="auto"]'));
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const t = (nodes[i].textContent || '').trim();
      if (t.length >= 6 && t.length <= 400 && !/^(Seen|Active|Today|Yesterday|\d{1,2}:\d{2})/i.test(t)) {
        return t;
      }
    }
    return '';
  };

  const dmInput = document.createElement('input');
  dmInput.type = 'text';
  dmInput.placeholder = 'Last incoming DM (auto-reads on /direct/ or paste here)...';
  dmInput.value = readLastVisibleDm();
  dmInput.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:6px;';
  dmCard.appendChild(dmInput);

  const dmRepliesBox = document.createElement('div');
  dmRepliesBox.style.cssText = 'display:flex;flex-direction:column;gap:5px;';
  const renderDmReplies = () => {
    dmRepliesBox.innerHTML = '';
    const replies = typeof core.generateContextDmReplies === 'function'
      ? core.generateContextDmReplies({ lastIncoming: dmInput.value, persona })
      : [];
    for (const r of replies) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'odyssey-dm-reply-btn';
      const lbl = document.createElement('strong');
      lbl.style.cssText = 'display:block;font-size:10px;color:#3dd6b5;margin-bottom:2px;';
      lbl.textContent = r.label;
      const body = document.createElement('span');
      body.textContent = r.text;
      btn.append(lbl, body);
      btn.addEventListener('click', () => insertOrCopy(r.text, r.label));
      dmRepliesBox.appendChild(btn);
    }
  };
  dmInput.addEventListener('input', renderDmReplies);
  renderDmReplies();
  dmCard.appendChild(dmRepliesBox);
  drawer.appendChild(dmCard);

  // 1B. Shadow CRM & Warmth Radar
  const currentProfile = getProfileUsernameFromPath();
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
    : null;
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const tagsObj = activeAcc?.tags || {};
  const notesObj = activeAcc?.notes || {};
  const reqObj = activeAcc?.requestedProfiles || {};
  const fuObj = activeAcc?.followUps || {};
  const followedAtObj = activeAcc?.followedAt || {};
  const lastIntObj = activeAcc?.lastInteractionAt || {};
  const savedSet = new Set((activeAcc?.savedProfiles || []).map((p) => p.username));

  const crmRadarCard = document.createElement('div');
  crmRadarCard.className = 'ig-insights-drawer-card';
  crmRadarCard.dataset.drawerTab = 'xray';
  const radarTitle = document.createElement('strong');
  radarTitle.style.cssText = 'display:block;margin-bottom:6px;';
  radarTitle.textContent = currentProfile ? `Shadow CRM · @${currentProfile}` : 'Shadow CRM & Warmth Radar';
  crmRadarCard.appendChild(radarTitle);

  if (!currentProfile) {
    const hint = document.createElement('div');
    hint.style.cssText = 'font-size:11px;color:#94a3b8;';
    hint.textContent = 'Open any Instagram profile to see Follow-Back Odds, Warmth Radar, Watchlist & Receipt Vault.';
    crmRadarCard.appendChild(hint);
  } else {
    const isFollower = followerSet.has(currentProfile);
    const isFollowing = followingSet.has(currentProfile);
    const relStatus = isFollower && isFollowing
      ? 'Mutual'
      : isFollowing
        ? 'Not Following Back'
        : isFollower
          ? 'Inbound Fan'
          : 'Not in Snapshot';
    const lastTs = lastIntObj[currentProfile] || followedAtObj[currentProfile] || reqObj[currentProfile] || 0;
    const daysSince = lastTs ? Math.max(0, Math.floor((Date.now() - lastTs) / 86400000)) : null;

    const statsLine = document.createElement('div');
    statsLine.style.cssText = 'font-size:11px;color:#d4d4d8;margin-bottom:6px;line-height:1.4;';
    const statParts = [`Status: ${relStatus}`];
    if (activeProfileStats?.followers) statParts.push(`Followers: ${formatCompactCount(activeProfileStats.followers)}`);
    if (activeProfileStats?.er != null) statParts.push(`Attention: ${activeProfileStats.er}%`);
    if (daysSince !== null) statParts.push(`Last touch: ${daysSince}d ago`);
    statsLine.textContent = statParts.join(' · ');
    crmRadarCard.appendChild(statsLine);

    const actionRow = document.createElement('div');
    actionRow.className = 'odyssey-drawer-pill-row';
    actionRow.style.marginBottom = '6px';

    const warmBtn = document.createElement('button');
    warmBtn.type = 'button';
    warmBtn.className = 'ig-insights-intel-chip';
    warmBtn.textContent = '🔥 1-Click Warm-Up';
    warmBtn.addEventListener('click', async () => {
      if (typeof core.sendStatePatch === 'function') {
        await core.sendStatePatch({ op: 'mergeAccountMap', mapKey: 'lastInteractionAt', set: { [currentProfile]: Date.now() } });
      }
      warmBtn.textContent = '✓ Warmed Today';
      showInsightsToast(`🔥 Logged warm-up with @${currentProfile}`);
    });

    const watchBtn = document.createElement('button');
    watchBtn.type = 'button';
    let isSaved = savedSet.has(currentProfile);
    watchBtn.className = `ig-insights-intel-chip${isSaved ? ' good' : ''}`;
    watchBtn.textContent = isSaved ? '👁 Watching' : '👁 Watchlist';
    watchBtn.addEventListener('click', async () => {
      if (typeof core.sendStatePatch === 'function') {
        const res = await core.sendStatePatchWithResult({
          op: 'toggleSavedProfile',
          username: currentProfile,
          profile: {
            username: currentProfile,
            followers: activeProfileStats?.followers ?? null,
            er: activeProfileStats?.er ?? null,
          },
        });
        isSaved = Boolean(res?.result?.saved ?? !isSaved);
      } else {
        isSaved = !isSaved;
      }
      watchBtn.classList.toggle('good', isSaved);
      watchBtn.textContent = isSaved ? '👁 Watching' : '👁 Watchlist';
    });

    const tagSel = document.createElement('select');
    tagSel.className = 'ig-insights-seg-select';
    tagSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;font-size:11px;padding:2px 6px;';
    for (const tOpt of ['', 'Inner Circle', 'Client', 'Vibe', 'PR Risk', 'Unfollow']) {
      const o = document.createElement('option');
      o.value = tOpt;
      o.textContent = tOpt ? `Tag: ${tOpt}` : 'Tag: None';
      o.selected = (tagsObj[currentProfile] || '') === tOpt;
      tagSel.appendChild(o);
    }
    tagSel.addEventListener('change', async () => {
      if (typeof core.sendStatePatch === 'function') {
        await core.sendStatePatch({ op: 'setProfileTag', username: currentProfile, tag: tagSel.value });
      }
      showInsightsToast(tagSel.value ? `🏷 Tagged @${currentProfile} as ${tagSel.value}` : `🏷 Cleared tag for @${currentProfile}`);
    });

    actionRow.append(warmBtn, watchBtn, tagSel);
    crmRadarCard.appendChild(actionRow);

    // Receipt Vault
    const receiptArea = document.createElement('textarea');
    receiptArea.rows = 2;
    receiptArea.placeholder = `Receipt Vault for @${currentProfile} (context, promises, quotes)...`;
    receiptArea.value = notesObj[currentProfile] || '';
    const receiptSave = document.createElement('button');
    receiptSave.type = 'button';
    receiptSave.className = 'ig-insights-pill-btn';
    receiptSave.style.marginTop = '5px';
    receiptSave.textContent = '🧾 Save Receipt';
    receiptSave.addEventListener('click', async () => {
      const rawNote = receiptArea.value.trim();
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const finalNote = rawNote && !rawNote.startsWith('[') ? `[${stamp}] ${rawNote}` : rawNote;
      receiptArea.value = finalNote;
      if (typeof core.sendStatePatch === 'function') {
        if (finalNote) {
          await core.sendStatePatch({ op: 'mergeAccountMap', mapKey: 'notes', set: { [currentProfile]: finalNote } });
        } else {
          await core.sendStatePatch({ op: 'mergeAccountMap', mapKey: 'notes', remove: [currentProfile] });
        }
      }
      showInsightsToast(`🧾 Receipt saved for @${currentProfile}`);
    });
    crmRadarCard.append(receiptArea, receiptSave);
  }
  drawer.appendChild(crmRadarCard);

  // 1C. Brand-vs-Creator Asymmetry Killer (Pricing + Contract BS Detector)
  const asymCard = document.createElement('div');
  asymCard.className = 'ig-insights-drawer-card';
  asymCard.dataset.drawerTab = 'xray';
  const asymTitle = document.createElement('strong');
  asymTitle.style.cssText = 'display:block;margin-bottom:6px;';
  asymTitle.textContent = 'Brand-vs-Creator Asymmetry Killer';
  asymCard.appendChild(asymTitle);

  const priceInputs = document.createElement('div');
  priceInputs.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;';
  const folInput = document.createElement('input');
  folInput.type = 'number';
  folInput.min = '500';
  folInput.placeholder = 'Followers';
  folInput.value = String(activeProfileStats?.followers || 15000);
  const viewsInput = document.createElement('input');
  viewsInput.type = 'number';
  viewsInput.min = '0';
  viewsInput.placeholder = 'Avg Views';
  viewsInput.value = '8000';
  priceInputs.append(folInput, viewsInput);
  asymCard.appendChild(priceInputs);

  let wlDays = 0;
  let exMonths = 0;
  let isPerp = false;

  const levRow = document.createElement('div');
  levRow.className = 'odyssey-drawer-pill-row';
  levRow.style.marginBottom = '6px';

  const wlSel = document.createElement('select');
  wlSel.className = 'ig-insights-seg-select';
  wlSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;font-size:11px;padding:2px 6px;';
  for (const [d, lbl] of [[0, 'Whitelist: 0d'], [30, 'Whitelist: 30d'], [90, 'Whitelist: 90d']]) {
    const o = document.createElement('option');
    o.value = String(d);
    o.textContent = lbl;
    wlSel.appendChild(o);
  }
  const exSel = document.createElement('select');
  exSel.className = 'ig-insights-seg-select';
  exSel.style.cssText = 'border:1px solid #2b313a;border-radius:8px;font-size:11px;padding:2px 6px;';
  for (const [m, lbl] of [[0, 'Exclusivity: 0m'], [3, 'Exclusivity: 3m'], [6, 'Exclusivity: 6m']]) {
    const o = document.createElement('option');
    o.value = String(m);
    o.textContent = lbl;
    exSel.appendChild(o);
  }
  const perpBtn = document.createElement('button');
  perpBtn.type = 'button';
  perpBtn.className = 'ig-insights-intel-chip';
  perpBtn.textContent = 'Perpetuity Tax';

  const priceOut = document.createElement('div');
  priceOut.style.cssText = 'font-size:11.5px;font-weight:700;color:#6ee7b7;margin-bottom:8px;';
  const updatePricing = () => {
    wlDays = Number(wlSel.value) || 0;
    exMonths = Number(exSel.value) || 0;
    const res = typeof core.computeLeveragePricing === 'function'
      ? core.computeLeveragePricing({
          followers: Number(folInput.value) || 1000,
          er: activeProfileStats?.er || 3.5,
          avgViews: Number(viewsInput.value) || 0,
          whitelistingDays: wlDays,
          exclusivityMonths: exMonths,
          perpetual: isPerp,
        })
      : { totalAsk: 0, floorWalkAway: 0, baseReel: 0, storySet: 0 };
    priceOut.textContent = `Ask: $${res.totalAsk.toLocaleString()} · Floor: $${res.floorWalkAway.toLocaleString()} (Reel $${res.baseReel} · Story $${res.storySet})`;
  };
  folInput.addEventListener('input', updatePricing);
  viewsInput.addEventListener('input', updatePricing);
  wlSel.addEventListener('change', updatePricing);
  exSel.addEventListener('change', updatePricing);
  perpBtn.addEventListener('click', () => {
    isPerp = !isPerp;
    perpBtn.classList.toggle('good', isPerp);
    updatePricing();
  });
  levRow.append(wlSel, exSel, perpBtn);
  asymCard.append(levRow, priceOut);
  updatePricing();

  // Contract & Brief BS Detector
  const contractArea = document.createElement('textarea');
  contractArea.rows = 3;
  contractArea.placeholder = 'Paste brand brief or contract clause (detects perpetuity, exclusivity, Net-60/90, unlimited revisions)...';
  const contractMeta = document.createElement('div');
  contractMeta.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-top:6px;';
  const riskBadge = document.createElement('span');
  riskBadge.className = 'odyssey-risk-badge clean';
  riskBadge.textContent = 'CLEAN';
  const multLabel = document.createElement('span');
  multLabel.style.cssText = 'font-size:11px;color:#94a3b8;';
  multLabel.textContent = 'Scope: 1.00x';
  contractMeta.append(riskBadge, multLabel);

  const clauseBox = document.createElement('div');
  clauseBox.className = 'odyssey-clause-box';
  clauseBox.textContent = 'Paste a brief above to audit predatory clauses.';

  const counterBtn = document.createElement('button');
  counterBtn.type = 'button';
  counterBtn.className = 'ig-insights-pill-btn';
  counterBtn.style.marginTop = '6px';
  counterBtn.textContent = '⚔️ Insert / Copy Counter-Offer DM';

  let lastCounterDm = '';
  const runContractAudit = () => {
    const res = typeof core.analyzeContractClauses === 'function'
      ? core.analyzeContractClauses(contractArea.value, persona)
      : { riskLevel: 'CLEAN', recommendedMultiplier: 1, summary: '', counterOfferDm: '' };
    riskBadge.className = `odyssey-risk-badge ${String(res.riskLevel || 'clean').toLowerCase()}`;
    riskBadge.textContent = res.riskLevel || 'CLEAN';
    multLabel.textContent = `Scope: ${Number(res.recommendedMultiplier || 1).toFixed(2)}x`;
    clauseBox.textContent = res.summary || 'No predatory clauses detected.';
    lastCounterDm = res.counterOfferDm || '';
  };
  contractArea.addEventListener('input', runContractAudit);
  counterBtn.addEventListener('click', () => {
    if (!lastCounterDm) runContractAudit();
    insertOrCopy(lastCounterDm, 'Counter-Offer DM');
  });
  asymCard.append(contractArea, contractMeta, clauseBox, counterBtn);
  drawer.appendChild(asymCard);

  // =========================================================================
  // TAB 2: ✍ CRAFT & LEVERAGE
  // =========================================================================

  // 2A. Anti-Slop Hook & Reach Killer Studio
  const studioCard = document.createElement('div');
  studioCard.className = 'ig-insights-drawer-card';
  studioCard.dataset.drawerTab = 'craft';
  const studioHead = document.createElement('div');
  studioHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
  const studioTitle = document.createElement('strong');
  studioTitle.textContent = 'Anti-Slop Hook & Reach Studio';
  const gradeBadge = document.createElement('span');
  gradeBadge.className = 'odyssey-risk-badge clean';
  gradeBadge.textContent = 'Grade A';
  studioHead.append(studioTitle, gradeBadge);
  studioCard.appendChild(studioHead);

  const captionArea = document.createElement('textarea');
  captionArea.rows = 4;
  captionArea.placeholder = 'Write your hook (<125 chars) and body...';
  captionArea.value = typeof state.captionDraft === 'string' ? state.captionDraft : '';
  studioCard.appendChild(captionArea);

  const auditLine = document.createElement('div');
  auditLine.style.cssText = 'font-size:11px;color:#d4d4d8;margin-top:6px;line-height:1.4;';
  studioCard.appendChild(auditLine);

  const runCaptionAudit = () => {
    const a = typeof core.auditCaptionForReach === 'function'
      ? core.auditCaptionForReach(captionArea.value)
      : { grade: 'A', score: 100, firstLineLen: 0, slopHits: [], baitHits: [], hashtags: 0, issues: [] };
    gradeBadge.textContent = `${a.grade} (${a.score})`;
    gradeBadge.className = `odyssey-risk-badge ${a.grade === 'A' ? 'clean' : a.grade === 'B' ? 'warn' : a.grade === 'C' ? 'high' : 'critical'}`;
    const issueTxt = a.issues?.length ? ` · ${a.issues[0]}` : ' · Clean signal';
    auditLine.textContent = `Hook: ${a.firstLineLen}/125 · Slop: ${a.slopHits.length} · Bait: ${a.baitHits.length} · Tags: ${a.hashtags}${issueTxt}`;
  };
  captionArea.addEventListener('input', () => {
    runCaptionAudit();
    chrome.storage.local.get(STORAGE_KEY).then((r) => {
      const cur = r[STORAGE_KEY] || {};
      cur.captionDraft = captionArea.value;
      chrome.storage.local.set({ [STORAGE_KEY]: cur }).catch(() => {});
    }).catch(() => {});
  });
  runCaptionAudit();

  const studioBtns = document.createElement('div');
  studioBtns.className = 'odyssey-drawer-pill-row';
  studioBtns.style.marginTop = '6px';

  const stripBtn = document.createElement('button');
  stripBtn.type = 'button';
  stripBtn.className = 'ig-insights-pill-btn';
  stripBtn.textContent = '✨ Strip Slop';
  stripBtn.addEventListener('click', () => {
    if (typeof core.stripSlopFromCaption === 'function') {
      captionArea.value = core.stripSlopFromCaption(captionArea.value);
      runCaptionAudit();
      showInsightsToast('✨ Stripped AI-slop phrasing');
    }
  });
  const copyCapBtn = document.createElement('button');
  copyCapBtn.type = 'button';
  copyCapBtn.className = 'ig-insights-pill-btn';
  copyCapBtn.textContent = '📋 Copy';
  copyCapBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(captionArea.value);
      showInsightsToast('📋 Caption copied');
    } catch {}
  });
  const insCapBtn = document.createElement('button');
  insCapBtn.type = 'button';
  insCapBtn.className = 'ig-insights-pill-btn';
  insCapBtn.textContent = '↗ Insert';
  insCapBtn.addEventListener('click', () => insertOrCopy(captionArea.value, 'Caption'));
  studioBtns.append(stripBtn, copyCapBtn, insCapBtn);
  studioCard.appendChild(studioBtns);
  drawer.appendChild(studioCard);

  // 2B. 4-Platform Arbitrage Launcher
  const arbCard = document.createElement('div');
  arbCard.className = 'ig-insights-drawer-card';
  arbCard.dataset.drawerTab = 'craft';
  const arbHead = document.createElement('div');
  arbHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
  const arbTitle = document.createElement('strong');
  arbTitle.textContent = '4-Platform Arbitrage Launcher';
  const splitBtn = document.createElement('button');
  splitBtn.type = 'button';
  splitBtn.className = 'ig-insights-intel-chip good';
  splitBtn.textContent = '⚡ Split to 4 Platforms';
  arbHead.append(arbTitle, splitBtn);
  arbCard.appendChild(arbHead);

  const arbOut = document.createElement('div');
  arbOut.className = 'odyssey-arbitrage-out';
  arbOut.hidden = true;
  const copyArbBtn = document.createElement('button');
  copyArbBtn.type = 'button';
  copyArbBtn.className = 'ig-insights-pill-btn';
  copyArbBtn.style.marginTop = '6px';
  copyArbBtn.hidden = true;
  copyArbBtn.textContent = '📋 Copy All 4 Formats';
  splitBtn.addEventListener('click', () => {
    const out = typeof core.buildCrossPlatformArbitrage === 'function'
      ? core.buildCrossPlatformArbitrage(captionArea.value)
      : captionArea.value;
    arbOut.textContent = out;
    arbOut.hidden = false;
    copyArbBtn.hidden = false;
  });
  copyArbBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(arbOut.textContent || '');
      showInsightsToast('📋 4-platform pack copied');
    } catch {}
  });
  arbCard.append(arbOut, copyArbBtn);
  drawer.appendChild(arbCard);

  // 2D. Reach Baseline & Photographer Safe-Crop Guard
  const reachCard = document.createElement('div');
  reachCard.className = 'ig-insights-drawer-card';
  reachCard.dataset.drawerTab = 'craft';
  const reachTitle = document.createElement('strong');
  reachTitle.style.cssText = 'display:block;margin-bottom:6px;';
  reachTitle.textContent = 'Reach Baseline & Safe-Crop Guard';
  const reachLine = document.createElement('div');
  reachLine.style.cssText = 'font-size:11px;color:#d4d4d8;margin-bottom:6px;';
  const histEntries = Object.values(activeAcc?.profileHistory || {}).slice(-10);
  const latestLikes = Number(activeProfileStats?.avgLikes || 0);
  const reachRes = typeof core.computeReachBaselineStatus === 'function'
    ? core.computeReachBaselineStatus(latestLikes, 0, histEntries.map((h) => ({ likes: h?.avgLikes || 0, comments: 0 })))
    : { summary: 'Open your profile to compare 30d reach baseline' };
  reachLine.textContent = reachRes.summary;
  const cropRow = document.createElement('div');
  cropRow.className = 'odyssey-drawer-pill-row';
  const cropInfo = document.createElement('div');
  cropInfo.style.cssText = 'font-size:10.5px;color:#94a3b8;margin-top:5px;';
  cropInfo.textContent = 'Safe-Crop: 4:5 (1080×1350) max feed height · 3:4 (1080×1440) grid · 1:1 center safe zone';
  for (const [cLbl, cTip] of [['4:5 Feed', '1080×1350px · Max vertical feed real estate'], ['3:4 Grid', '1080×1440px · Matches new IG vertical profile grid'], ['1:1 Safe', '1080×1080px · Keep text/faces inside center square']]) {
    const cb = document.createElement('button');
    cb.type = 'button';
    cb.className = 'ig-insights-intel-chip';
    cb.textContent = cLbl;
    cb.addEventListener('click', () => { cropInfo.textContent = cTip; });
    cropRow.appendChild(cb);
  }
  reachCard.append(reachTitle, reachLine, cropRow, cropInfo);
  drawer.appendChild(reachCard);

  // 2C. Swipe Vault & Principle Extractor
  const swipeCard = document.createElement('div');
  swipeCard.className = 'ig-insights-drawer-card';
  swipeCard.dataset.drawerTab = 'craft';
  const swipeTitle = document.createElement('strong');
  swipeTitle.style.cssText = 'display:block;margin-bottom:6px;';
  swipeTitle.textContent = 'Swipe Vault & Hook Bank';
  swipeCard.appendChild(swipeTitle);

  const vaultItems = [
    ...(Array.isArray(activeAcc?.swipeVault) ? activeAcc.swipeVault : []).map((v) => ({
      handle: v.handle || 'creator',
      text: v.hook || '',
      audio: v.audio || '',
    })),
    ...(Array.isArray(state.swipeFile) ? state.swipeFile : []).map((s) => ({
      handle: s.author || 'saved',
      text: s.caption || s.hook || '',
      url: s.url || '',
    })),
  ].filter((x) => x.text);

  if (vaultItems.length === 0) {
    const emptySwipe = document.createElement('div');
    emptySwipe.style.cssText = 'font-size:11px;color:#94a3b8;';
    emptySwipe.textContent = 'No saved hooks yet. Save any post hook from the feed overlay to load it here.';
    swipeCard.appendChild(emptySwipe);
  } else {
    const swipeListEl = document.createElement('div');
    swipeListEl.style.cssText = 'display:flex;flex-direction:column;gap:6px;max-height:170px;overflow-y:auto;';
    for (const item of vaultItems.slice(0, 20)) {
      const row = document.createElement('div');
      row.style.cssText = 'padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:11px;';
      const meta = document.createElement('div');
      meta.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;';
      const who = document.createElement('span');
      who.style.cssText = 'color:#3dd6b5;font-weight:600;';
      who.textContent = `@${item.handle}`;
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'ig-insights-intel-chip';
      loadBtn.textContent = 'Load into Studio';
      loadBtn.addEventListener('click', () => {
        captionArea.value = item.text;
        runCaptionAudit();
        showInsightsToast('✍ Loaded hook into Studio');
      });
      meta.append(who, loadBtn);
      const txt = document.createElement('div');
      txt.style.color = '#e4e4e7';
      txt.textContent = item.text.slice(0, 140);
      row.append(meta, txt);
      swipeListEl.appendChild(row);
    }
    swipeCard.appendChild(swipeListEl);
  }
  drawer.appendChild(swipeCard);

  // =========================================================================
  // TAB 3: 🛡 WAR ROOM
  // =========================================================================

  // 3-Step Day-1 Starter Card (shown before onboarding or when CRM/snapshots are empty)
  const hasAnyCrmOrSnap = Boolean(
    activeAcc?.snapshots?.length
    || activeAcc?.savedProfiles?.length
    || Object.keys(activeAcc?.tags || {}).length
  );
  if (!state?.odysseyPrefs?.onboardingDone || !hasAnyCrmOrSnap) {
    const starterCard = document.createElement('div');
    starterCard.className = 'ig-insights-drawer-card';
    starterCard.dataset.drawerTab = 'warroom';

    const sTitle = document.createElement('strong');
    sTitle.style.cssText = 'display:block;margin-bottom:6px;';
    sTitle.textContent = 'Day-1 Quick Start (3 Steps)';

    const sSteps = document.createElement('div');
    sSteps.style.cssText = 'font-size:11.5px;color:#d4d4d8;line-height:1.55;margin-bottom:8px;';
    sSteps.innerHTML = '1. <b>Pick your mode</b> (Calm, Creator, Student, or Armor)<br>2. <b>Clean 3 unwanted follows</b> (click ✂ or 👎 on any profile)<br>3. <b>Optional:</b> Import your Meta <code>.zip</code> for full history';

    const sActions = document.createElement('div');
    sActions.className = 'odyssey-drawer-pill-row';
    const pickModeBtn = document.createElement('button');
    pickModeBtn.type = 'button';
    pickModeBtn.className = 'ig-insights-intel-chip good';
    pickModeBtn.textContent = '🎛 1. Choose Mode';
    pickModeBtn.addEventListener('click', () => {
      drawer.remove();
      drawerOpen = false;
      maybeShowOnboardingWizard(true);
    });
    const importZipBtn = document.createElement('button');
    importZipBtn.type = 'button';
    importZipBtn.className = 'ig-insights-intel-chip';
    importZipBtn.textContent = '📥 3. Import .zip';
    importZipBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/import' });
    });
    sActions.append(pickModeBtn, importZipBtn);
    starterCard.append(sTitle, sSteps, sActions);
    drawer.appendChild(starterCard);
  }

  // 3A. CRM Pipeline & Follow-Up Queue
  if (activeAcc) {
    const crmCard = document.createElement('div');
    crmCard.className = 'ig-insights-drawer-card';
    crmCard.dataset.drawerTab = 'warroom';

    const crmHead = document.createElement('strong');
    crmHead.style.cssText = 'display:block;margin-bottom:6px;';
    crmHead.textContent = 'CRM Pipeline & Follow-Up Queue';
    crmCard.appendChild(crmHead);

    const dmReplyObj = activeAcc.dmNeedsReply || {};
    const dealsObj = activeAcc.creatorDeals || {};
    const prFlagsObj = activeAcc.prFlags || {};
    const wlSet = new Set(activeAcc.whitelist || []);
    const allUsers = Array.from(new Set([
      ...savedSet,
      ...Object.keys(tagsObj),
      ...Object.keys(notesObj),
      ...Object.keys(reqObj),
      ...Object.keys(fuObj),
      ...Object.keys(dmReplyObj),
      ...Object.keys(dealsObj),
      ...Object.keys(followedAtObj),
      ...Object.keys(prFlagsObj),
    ]));

    let activeFilter = 'All';
    const getFilteredUsers = () => {
      if (activeFilter === '0-Context') {
        return Array.from(followingSet)
          .filter((u) => followerSet.has(u))
          .filter((u) => Boolean(core.evaluateZeroContextMutual?.({
            username: u,
            isMutual: true,
            tags: tagsObj,
            notes: notesObj,
            whitelist: activeAcc.whitelist,
            dmNeedsReply: dmReplyObj,
            lastDmAt: activeAcc.lastDmAt,
            followReasons: activeAcc.followReasons,
            lastInteractionAt: lastIntObj,
            followedAt: followedAtObj,
          })?.isZeroContext));
      }
      return allUsers.filter((u) => {
        if (activeFilter === 'Watchlist') return savedSet.has(u);
        if (activeFilter === 'PR Risk') return Boolean(prFlagsObj[u]) && !wlSet.has(u);
        if (activeFilter === 'Unfollow') {
          const expired7d = followedAtObj[u] && (Date.now() - followedAtObj[u] >= 7 * 86400000) && !followerSet.has(u);
          return tagsObj[u] === 'Unfollow' || Boolean(expired7d);
        }
        if (activeFilter === 'Due') return Boolean(fuObj[u]);
        if (activeFilter === 'Clients') return tagsObj[u] === 'Client';
        if (activeFilter === 'DM') return Boolean(dmReplyObj[u]);
        return true;
      });
    };

    const filterRow = document.createElement('div');
    filterRow.className = 'ig-insights-intel-chips';
    filterRow.style.cssText = 'margin-top:0;padding-top:0;border-top:none;margin-bottom:8px;';

    const listBox = document.createElement('div');
    listBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;max-height:190px;overflow-y:auto;';

    const renderCrmList = () => {
      listBox.innerHTML = '';
      const filtered = getFilteredUsers();
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'color:#94a3b8;font-size:11px;';
        empty.textContent = 'No profiles in this filter yet.';
        listBox.appendChild(empty);
        return;
      }
      for (const u of filtered.slice(0, 25)) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
        const link = document.createElement('a');
        link.href = `https://www.instagram.com/${encodeURIComponent(u)}/`;
        link.textContent = `@${u}${tagsObj[u] ? ` [${tagsObj[u]}]` : ''}`;
        link.style.cssText = 'color:#3dd6b5;text-decoration:none;font-weight:600;font-size:11.5px;';
        const meta = document.createElement('span');
        meta.style.cssText = 'color:#94a3b8;font-size:10.5px;';
        const parts = [];
        if (wlSet.has(u)) parts.push('🛡');
        if (reqObj[u]) parts.push(`⏳${Math.max(0, Math.floor((Date.now() - reqObj[u]) / 86400000))}d`);
        if (fuObj[u]) parts.push(`📅${new Date(fuObj[u]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
        meta.textContent = parts.join(' ');
        row.append(link, meta);
        listBox.appendChild(row);
      }
    };

    for (const f of ['All', '0-Context', 'Watchlist', 'PR Risk', 'Unfollow', 'Due', 'Clients', 'DM']) {
      const fBtn = document.createElement('button');
      fBtn.type = 'button';
      fBtn.className = `ig-insights-intel-chip${f === activeFilter ? ' good' : ''}`;
      fBtn.textContent = f;
      fBtn.addEventListener('click', () => {
        activeFilter = f;
        filterRow.querySelectorAll('button').forEach((b) => b.classList.toggle('good', b.textContent === f));
        renderCrmList();
      });
      filterRow.appendChild(fBtn);
    }

    const nextQueueBtn = document.createElement('button');
    nextQueueBtn.type = 'button';
    nextQueueBtn.className = 'ig-insights-intel-chip';
    nextQueueBtn.textContent = 'Next ⏭';
    nextQueueBtn.addEventListener('click', () => {
      const list = getFilteredUsers();
      if (!list.length) return;
      const curUser = getProfileUsernameFromPath();
      const idx = curUser ? list.indexOf(curUser) : -1;
      const nextUser = list[(idx + 1) % list.length];
      window.location.href = `https://www.instagram.com/${encodeURIComponent(nextUser)}/`;
    });
    filterRow.appendChild(nextQueueBtn);

    const csvBtn = document.createElement('button');
    csvBtn.type = 'button';
    csvBtn.className = 'ig-insights-intel-chip';
    csvBtn.textContent = '⬇ CSV';
    csvBtn.addEventListener('click', () => {
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const savedMap = new Map((activeAcc.savedProfiles || []).map((p) => [p.username, p]));
      const lines = ['username,tag,followers,er_pct,note,whitelisted,profile_url'];
      for (const u of allUsers) {
        const sp = savedMap.get(u) || {};
        lines.push([
          esc(u),
          esc(tagsObj[u] || ''),
          esc(sp.followers ?? ''),
          esc(sp.er ?? ''),
          esc(notesObj[u] || ''),
          esc(wlSet.has(u) ? 'yes' : 'no'),
          esc(`https://www.instagram.com/${encodeURIComponent(u)}/`),
        ].join(','));
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ig-insights-crm-${Date.now()}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    filterRow.appendChild(csvBtn);

    crmCard.append(filterRow, listBox);
    renderCrmList();
    drawer.appendChild(crmCard);
  }

  // 3B. Quick Stealth & Reset (minimal 1-row toggles)
  const stealthCard = document.createElement('div');
  stealthCard.className = 'ig-insights-drawer-card';
  stealthCard.dataset.drawerTab = 'warroom';
  const stealthTitle = document.createElement('strong');
  stealthTitle.style.cssText = 'display:block;margin-bottom:6px;';
  stealthTitle.textContent = 'Quick Stealth & Reset';
  stealthCard.appendChild(stealthTitle);

  const stealthRow = document.createElement('div');
  stealthRow.className = 'odyssey-drawer-pill-row';

  const makeStealthToggle = (prefKey, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ig-insights-intel-chip${currentPrefs[prefKey] ? ' good' : ''}`;
    b.textContent = `${label}: ${currentPrefs[prefKey] ? 'On' : 'Off'}`;
    b.addEventListener('click', async () => {
      await togglePrefKey(prefKey);
      b.classList.toggle('good', Boolean(currentPrefs[prefKey]));
      b.textContent = `${label}: ${currentPrefs[prefKey] ? 'On' : 'Off'}`;
    });
    return b;
  };

  const zapBtn = document.createElement('button');
  zapBtn.type = 'button';
  zapBtn.className = 'ig-insights-intel-chip';
  zapBtn.textContent = '⚡ Zap (Alt+Z)';
  zapBtn.addEventListener('click', () => {
    drawer.remove();
    drawerOpen = false;
    startElementZapper();
  });

  const resetZapBtn = document.createElement('button');
  resetZapBtn.type = 'button';
  resetZapBtn.className = 'ig-insights-intel-chip';
  const zapCount = Array.isArray(currentPrefs.zappedSelectors) ? currentPrefs.zappedSelectors.length : 0;
  resetZapBtn.textContent = `↺ Reset Zapped (${zapCount})`;
  resetZapBtn.addEventListener('click', async () => {
    currentPrefs.zappedSelectors = [];
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      await chrome.storage.local.set({ [STORAGE_KEY]: { ...cur, desktopPrefs: { ...(cur.desktopPrefs || {}), zappedSelectors: [] } } });
      resetZapBtn.textContent = '↺ Reset Zapped (0)';
      showInsightsToast('↺ Cleared zapped elements — refresh to restore');
    } catch {}
  });

  const restoreHudBtn = document.createElement('button');
  restoreHudBtn.type = 'button';
  restoreHudBtn.className = 'ig-insights-intel-chip good';
  restoreHudBtn.textContent = '↺ Restore All HUD';
  restoreHudBtn.title = 'Restore ✦ button, clear zapped elements, and reset density to balanced';
  restoreHudBtn.addEventListener('click', () => resetOdysseyHud());
  stealthRow.appendChild(restoreHudBtn);

  let offNicheOn = Boolean(state?.odysseyPrefs?.offNicheFilter);
  const offNicheBtn = document.createElement('button');
  offNicheBtn.type = 'button';
  offNicheBtn.className = `ig-insights-intel-chip${offNicheOn ? ' good' : ''}`;
  offNicheBtn.textContent = `Off-Niche Filter: ${offNicheOn ? 'On' : 'Off'}`;
  offNicheBtn.addEventListener('click', async () => {
    offNicheOn = !offNicheOn;
    offNicheBtn.classList.toggle('good', offNicheOn);
    offNicheBtn.textContent = `Off-Niche Filter: ${offNicheOn ? 'On' : 'Off'}`;
    if (typeof core.sendStatePatch === 'function') {
      await core.sendStatePatch({ op: 'setOdysseyPrefs', prefs: { offNicheFilter: offNicheOn } });
    }
    showInsightsToast(offNicheOn ? '🛡 Off-Niche Filter enabled' : 'Off-Niche Filter disabled');
  });

  const modeWizardBtn = document.createElement('button');
  modeWizardBtn.type = 'button';
  modeWizardBtn.className = 'ig-insights-intel-chip';
  modeWizardBtn.textContent = '🎛 Mode / Onboard';
  modeWizardBtn.addEventListener('click', () => {
    drawer.remove();
    drawerOpen = false;
    maybeShowOnboardingWizard(true);
  });

  const blackBoxBtn = document.createElement('button');
  blackBoxBtn.type = 'button';
  blackBoxBtn.className = 'ig-insights-intel-chip good';
  blackBoxBtn.textContent = '🛡 Black-Box Backup';
  blackBoxBtn.title = 'Export local CRM, Receipt Vault & Following snapshot (.json)';
  blackBoxBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const payload = JSON.stringify(res[STORAGE_KEY] || {}, null, 2);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ig-insights-blackbox-${todayKey}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showInsightsToast('🛡 Exported local Black-Box backup');
    } catch {}
  });

  stealthRow.append(
    makeStealthToggle('cleanView', 'Clean View'),
    makeStealthToggle('zenMode', 'Zen Zero-Numbers'),
    makeStealthToggle('dimNonMutuals', 'Dim Not-Back'),
    offNicheBtn,
    zapBtn,
    resetZapBtn,
    modeWizardBtn,
    blackBoxBtn
  );
  stealthCard.appendChild(stealthRow);
  drawer.appendChild(stealthCard);

  // Tab switching
  const applyDrawerTab = (tabKey) => {
    drawer.dataset.activeTab = tabKey;
    for (const tb of drawerTabBtns) {
      tb.classList.toggle('active', tb.dataset.tab === tabKey);
    }
    for (const child of Array.from(drawer.children)) {
      if (!child.dataset.drawerTab) continue;
      child.hidden = child.dataset.drawerTab !== tabKey;
    }
  };
  for (const tb of drawerTabBtns) {
    tb.addEventListener('click', () => applyDrawerTab(tb.dataset.tab));
  }
  applyDrawerTab('xray');

  document.body.appendChild(drawer);
}
function syncCreatorDrawerFab() {
  const existingFab = document.querySelector('.ig-insights-drawer-fab');
  if (!currentPrefs.creatorDrawer) {
    if (existingFab) existingFab.remove();
    const existingDrawer = document.querySelector('.ig-insights-drawer');
    if (existingDrawer) existingDrawer.remove();
    drawerOpen = false;
    return;
  }
  if (!existingFab && document.body) {
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'ig-insights-drawer-fab';
    fab.textContent = '✦';
    fab.title = 'Odyssey War Room (⌥I on Mac / Alt+I)';
    fab.addEventListener('click', toggleCreatorDrawer);
    document.body.appendChild(fab);
  }
}

async function resetOdysseyHud() {
  try {
    const patch = window.__odysseyCore?.buildResetHudPatch?.() || {
      desktopPrefsPatch: { creatorDrawer: true, zappedSelectors: [] },
      odysseyPrefsPatch: { uiDensity: 'balanced' },
    };
    const res = await chrome.storage.local.get(STORAGE_KEY);
    const cur = res[STORAGE_KEY] || {};
    const nextState = {
      ...cur,
      desktopPrefs: { ...(cur.desktopPrefs || {}), ...patch.desktopPrefsPatch },
      odysseyPrefs: { ...(cur.odysseyPrefs || {}), ...patch.odysseyPrefsPatch },
    };
    await chrome.storage.local.set({ [STORAGE_KEY]: nextState });
    cachedState = nextState;
    applyDesktopPrefs(nextState.desktopPrefs);
    syncCreatorDrawerFab();
    renderOdysseyTacticalPill();
    renderHomeLifeTodoWidget();
    showInsightsToast('↺ HUD restored — ✦ drawer & balanced view active');
  } catch {}
}

async function togglePrefKey(prefKey) {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const state = result[STORAGE_KEY] || {};
    const prefs = { ...(state.desktopPrefs || {}) };
    prefs[prefKey] = !prefs[prefKey];
    if (prefKey === 'focusMode' && !prefs.focusMode) {
      prefs.hideReels = false;
      prefs.hideExplore = false;
    }
    await chrome.storage.local.set({
      [STORAGE_KEY]: { ...state, desktopPrefs: prefs },
    });
  } catch {
    // Ignore
  }
}

function openCommandPalette() {
  const existing = document.querySelector('.ig-insights-cmd-overlay');
  if (existing) {
    existing.remove();
    return;
  }

  const overlay = document.createElement('div');
  overlay.className = 'ig-insights-cmd-overlay';
  const box = document.createElement('div');
  box.className = 'ig-insights-cmd-box';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'ig-insights-cmd-input';
  input.placeholder = 'Type a command or @username (Esc to close)…';
  const listEl = document.createElement('div');
  listEl.className = 'ig-insights-cmd-list';

  box.appendChild(input);
  box.appendChild(listEl);
  overlay.appendChild(box);

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;
  const dmTexts = Array.from(main.querySelectorAll('div[role="row"] div[dir="auto"]'))
    .slice(-12)
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 0 && t.length < 400);
  const avgDmLen = dmTexts.length ? dmTexts.reduce((s, t) => s + t.length, 0) / dmTexts.length : 0;
  const dmQuestions = dmTexts.filter((t) => t.includes('?')).length;
  const dmEffortLabel = dmTexts.length >= 3
    ? (avgDmLen >= 22 || dmQuestions >= 2 ? '💬 High Effort' : '🧊 Dry / Breadcrumb')
    : '';
  if (dmEffortLabel) {
    const effortChip = document.createElement('span');
    effortChip.className = 'ig-insights-dm-context ig-insights-substrip-chip';
    effortChip.dataset.user = username;
    effortChip.style.cssText = 'position:fixed;top:64px;right:20px;z-index:9999;';
    effortChip.textContent = `@${username} · ${dmEffortLabel}`;
    effortChip.title = `Avg msg ${Math.round(avgDmLen)} chars · ${dmQuestions} questions in recent messages`;
    main.appendChild(effortChip);
  }

  const baseCommands = [
    { label: 'Toggle Focus Mode (Alt+F)', hint: currentPrefs.focusMode ? 'On' : 'Off', run: () => togglePrefKey('focusMode') },
    { label: 'Toggle Cinema / Theater Mode (C)', hint: currentPrefs.cinemaMode ? 'On' : 'Off', run: () => togglePrefKey('cinemaMode') },
    { label: 'Toggle Clean Screenshot Mode', hint: currentPrefs.cleanView ? 'On' : 'Off', run: () => togglePrefKey('cleanView') },
    { label: 'Toggle Zen Mode', hint: currentPrefs.zenMode ? 'On' : 'Off', run: () => togglePrefKey('zenMode') },
    { label: 'Toggle Mobile Frame', hint: currentPrefs.mobileFrame ? 'On' : 'Off', run: () => togglePrefKey('mobileFrame') },
    { label: 'Toggle Wide Feed', hint: currentPrefs.wideFeed ? 'On' : 'Off', run: () => togglePrefKey('wideFeed') },
    { label: 'Toggle DM Privacy Blur', hint: currentPrefs.dmPrivacyBlur ? 'On' : 'Off', run: () => togglePrefKey('dmPrivacyBlur') },
    { label: 'Open Creator Toolkit Drawer (Alt+I)', hint: 'On-page', run: () => toggleCreatorDrawer() },
    { label: '↺ Restore All HUD Buttons & Reset Zapped', hint: 'Safety Net', run: () => resetOdysseyHud() },
    { label: 'Open Audience Dashboard', hint: 'New tab', run: () => chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/dashboard' }) },
    { label: 'Open Brand Deal Pipeline', hint: 'New tab', run: () => chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/deals' }) },
    { label: 'Open Direct Messages', hint: '/direct/inbox/', run: () => { window.location.href = 'https://www.instagram.com/direct/inbox/'; } },
    { label: 'Import Data Export', hint: 'New tab', run: () => chrome.runtime.sendMessage({ type: 'OPEN_ROUTE', path: 'index.html#/import' }) },
  ];

  const userSet = new Set();
  (activeAcc?.savedProfiles || []).forEach((u) => userSet.add(u.username));
  Object.keys(activeAcc?.tags || {}).forEach((u) => userSet.add(u));
  Object.keys(activeAcc?.notes || {}).forEach((u) => userSet.add(u));
  Object.keys(activeAcc?.followUps || {}).forEach((u) => userSet.add(u));
  Object.keys(activeAcc?.dmNeedsReply || {}).forEach((u) => userSet.add(u));
  (latestSnap?.followers || []).slice(0, 150).forEach((u) => userSet.add(u.username));
  (latestSnap?.following || []).slice(0, 150).forEach((u) => userSet.add(u.username));

  const userCommands = Array.from(userSet).map((u) => {
    const tag = activeAcc?.tags?.[u] || '';
    const note = activeAcc?.notes?.[u] || '';
    const hint = [tag, note].filter(Boolean).join(' · ') || 'Open profile';
    return {
      label: `@${u}`,
      hint: hint.slice(0, 48),
      run: () => { window.location.href = `https://www.instagram.com/${encodeURIComponent(u)}/`; },
    };
  });

  const swipeCommands = (cachedState?.swipeFile || []).slice(0, 40).map((s) => ({
    label: `💾 [${s.category}] @${s.author}: ${(s.hook || '').slice(0, 38)}`,
    hint: 'Swipe File',
    run: () => window.open(s.url, '_blank', 'noopener,noreferrer'),
  }));

  const allItems = [...baseCommands, ...userCommands, ...swipeCommands];
  let selectedIdx = 0;
  let visibleItems = [];

  const renderList = () => {
    const q = input.value.trim().toLowerCase();
    visibleItems = (q
      ? allItems.filter((it) => it.label.toLowerCase().includes(q) || it.hint.toLowerCase().includes(q))
      : baseCommands).slice(0, 12);
    selectedIdx = Math.min(selectedIdx, Math.max(0, visibleItems.length - 1));
    listEl.innerHTML = '';
    visibleItems.forEach((it, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ig-insights-cmd-item${idx === selectedIdx ? ' active' : ''}`;
      const left = document.createElement('span');
      left.textContent = it.label;
      const right = document.createElement('span');
      right.style.fontSize = '11px';
      right.style.color = '#94a3b8';
      right.textContent = it.hint;
      btn.appendChild(left);
      btn.appendChild(right);
      btn.addEventListener('click', () => {
        overlay.remove();
        it.run();
      });
      listEl.appendChild(btn);
    });
  };

  input.addEventListener('input', () => {
    selectedIdx = 0;
    renderList();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      overlay.remove();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = (selectedIdx + 1) % Math.max(1, visibleItems.length);
      renderList();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = (selectedIdx - 1 + Math.max(1, visibleItems.length)) % Math.max(1, visibleItems.length);
      renderList();
    } else if (e.key === 'Enter' && visibleItems[selectedIdx]) {
      e.preventDefault();
      const chosen = visibleItems[selectedIdx];
      overlay.remove();
      chosen.run();
    }
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });

  document.body.appendChild(overlay);
  renderList();
  input.focus();
}

window.addEventListener('keydown', async (e) => {
  const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
  const isTyping = tag === 'input' || tag === 'textarea' || e.target?.isContentEditable;

  // Cmd+K / Ctrl+K opens Spotlight Command Palette
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCommandPalette();
    return;
  }

  // Option+I (Mac) / Alt+I toggles On-Page Odyssey War Room Drawer
  if (e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'KeyI' || e.key.toLowerCase() === 'i')) {
    e.preventDefault();
    toggleCreatorDrawer();
    return;
  }

  // Option+F (Mac) / Alt+F toggles Focus Mode
  if (e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'KeyF' || e.key.toLowerCase() === 'f')) {
    e.preventDefault();
    togglePrefKey('focusMode');
    return;
  }

  if (!isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase();
    // ? = Keyboard Shortcuts Cheatsheet
    if (e.key === '?') {
      e.preventDefault();
      const existingHelp = document.querySelector('.ig-insights-shortcuts-modal');
      if (existingHelp) { existingHelp.remove(); return; }
      const overlay = document.createElement('div');
      overlay.className = 'ig-insights-cmd-overlay ig-insights-shortcuts-modal';
      const box = document.createElement('div');
      box.className = 'ig-insights-cmd-box';
      box.style.cssText = 'padding:16px 18px;max-width:420px;display:flex;flex-direction:column;gap:8px;color:#f5f5f5;font-size:12px;';
      const rows = [
        ['Cmd / Ctrl + K', 'Open Command Palette'],
        ['Alt + I', 'Toggle Floating Insights Drawer'],
        ['J / N · K / P', 'Next / Previous Home Feed Post'],
        ['T', 'Scroll to Top'],
        ['Z', 'High-Res Lightbox Gallery (← / →)'],
        ['S', 'Save Hovered Photo'],
        ['Space · M', 'Play / Pause · Mute Visible Video'],
        ['J / L / V', 'Seek -5s / +5s / Picture-in-Picture (hover)'],
        ['C', 'Toggle Cinema Mode'],
      ];
      const title = document.createElement('strong');
      title.textContent = 'IG Insights — Keyboard Shortcuts';
      title.style.fontSize = '14px';
      box.appendChild(title);
      for (const [keyLbl, desc] of rows) {
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);';
        const ks = document.createElement('code');
        ks.textContent = keyLbl;
        ks.style.cssText = 'background:#262626;padding:2px 6px;border-radius:5px;color:#60a5fa;font-size:11px;';
        const ds = document.createElement('span');
        ds.textContent = desc;
        ds.style.color = '#a8a8a8';
        r.append(ks, ds);
        box.appendChild(r);
      }
      overlay.appendChild(box);
      overlay.addEventListener('click', (ev) => { if (ev.target === overlay) overlay.remove(); });
      window.addEventListener('keydown', function onEsc(ev) {
        if (ev.key === 'Escape') { overlay.remove(); window.removeEventListener('keydown', onEsc); }
      });
      document.body.appendChild(overlay);
      return;
    }
    // C = Cinema / Theater Mode
    if (k === 'c') {
      togglePrefKey('cinemaMode');
      return;
    }
    // Z = Quick-Zoom hovered grid post image with ← / → gallery across visible grid
    if (k === 'z' && lastHoveredGridImg && currentPrefs.photoViewer) {
      const gridImgs = Array.from(document.querySelectorAll('main a[href*="/p/"] img, main a[href*="/reel/"] img'))
        .map((img) => img.currentSrc || img.src)
        .filter(Boolean);
      const curSrc = lastHoveredGridImg.currentSrc || lastHoveredGridImg.src;
      const idx = Math.max(0, gridImgs.indexOf(curSrc));
      openPhotoLightbox(gridImgs.length > 0 ? gridImgs : curSrc, idx);
      return;
    }
    // Feed navigation: T = Top, N/J = Next post, P/K = Previous post
    if (k === 't') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (k === 'n' || k === 'p' || ((k === 'j' || k === 'k') && !lastHoveredVideo)) {
      const goNext = k === 'n' || k === 'j';
      const articles = Array.from(document.querySelectorAll('main article'));
      if (articles.length > 0) {
        const target = goNext
          ? articles.find((a) => a.getBoundingClientRect().top > 40)
          : [...articles].reverse().find((a) => a.getBoundingClientRect().top < -40);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
    }
    // Space = Play/Pause visible video, M = Mute visible video (even without hover)
    if (e.code === 'Space' && !document.querySelector('.ig-insights-lightbox, .ig-insights-cmd-overlay')) {
      const visVid = lastHoveredVideo || Array.from(document.querySelectorAll('video')).find((v) => {
        const r = v.getBoundingClientRect();
        return r.width > 120 && r.top < window.innerHeight * 0.8 && r.bottom > window.innerHeight * 0.2;
      });
      if (visVid) {
        e.preventDefault();
        if (visVid.paused) visVid.play().catch(() => {});
        else visVid.pause();
        return;
      }
    }
    if (k === 'm' && !lastHoveredVideo) {
      const visVid = Array.from(document.querySelectorAll('video')).find((v) => {
        const r = v.getBoundingClientRect();
        return r.width > 120 && r.top < window.innerHeight * 0.8 && r.bottom > window.innerHeight * 0.2;
      });
      if (visVid) {
        visVid.muted = !visVid.muted;
        return;
      }
    }
    // Z = Zoom hovered photo, S = Save hovered photo
    if (k === 'z' && currentPrefs.photoViewer && lastHoveredMediaBar) {
      const gal = resolveCarouselGallery(lastHoveredMediaBar, null);
      openPhotoLightbox(gal.list, gal.index);
      return;
    }
    if (k === 's' && currentPrefs.saveMedia && lastHoveredMediaBar) {
      downloadMediaUrl(resolveVisiblePhotoSrc(lastHoveredMediaBar, null), 'jpg');
      return;
    }
    // Turbo Profile Shortcuts: W = Whitelist, U = Tag Unfollow
    const profUser = getProfileUsernameFromPath();
    if (profUser && (k === 'w' || k === 'u')) {
      try {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        const cur = res[STORAGE_KEY] || { accounts: [{ id: 'default', name: 'Main Account', snapshots: [], whitelist: [], tags: {}, savedProfiles: [] }], activeAccountId: 'default' };
        const acc = (cur.accounts || []).find((a) => a.id === cur.activeAccountId) || cur.accounts?.[0];
        if (acc) {
          if (k === 'w') {
            acc.whitelist = Array.isArray(acc.whitelist) ? acc.whitelist : [];
            const idx = acc.whitelist.indexOf(profUser);
            if (idx >= 0) {
              acc.whitelist.splice(idx, 1);
              showInsightsToast(`Removed @${profUser} from Whitelist`);
            } else {
              acc.whitelist.push(profUser);
              showInsightsToast(`🛡 Whitelisted @${profUser}`);
            }
          } else {
            acc.tags = acc.tags || {};
            if (acc.tags[profUser] === 'Unfollow') {
              delete acc.tags[profUser];
              showInsightsToast(`Cleared Unfollow tag on @${profUser}`);
            } else {
              acc.tags[profUser] = 'Unfollow';
              highlightNativeFollowingButton();
              sessionCleanedCount += 1;
              showInsightsToast(`✂ Tagged Unfollow: @${profUser} · 🧹 ${sessionCleanedCount} queued`);
            }
          }
          await chrome.storage.local.set({ [STORAGE_KEY]: cur });
        }
      } catch {}
      return;
    }
    // Video shortcuts J (-5s) / L (+5s) / M (mute)
    if (currentPrefs.videoPlayer && lastHoveredVideo) {
      if (k === 'j') {
        lastHoveredVideo.currentTime = Math.max(0, lastHoveredVideo.currentTime - 5);
      } else if (k === 'l') {
        lastHoveredVideo.currentTime = Math.min(lastHoveredVideo.duration || lastHoveredVideo.currentTime + 5, lastHoveredVideo.currentTime + 5);
      } else if (k === 'm') {
        lastHoveredVideo.muted = !lastHoveredVideo.muted;
      } else if (k === 'v' && document.pictureInPictureEnabled) {
        if (document.pictureInPictureElement === lastHoveredVideo) {
          document.exitPictureInPicture().catch(() => {});
        } else {
          lastHoveredVideo.requestPictureInPicture().catch(() => {});
        }
      }
    }
  }
});

function showInsightsToast(msg) {
  document.querySelectorAll('.ig-insights-toast').forEach((el) => el.remove());
  const toast = document.createElement('div');
  toast.className = 'ig-insights-toast';
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 1800);
}

// Instant @username Hover X-Ray Card
let hoverXRayTimer = null;
let hoverXRayCard = null;
const removeHoverXRay = () => {
  if (hoverXRayTimer) { clearTimeout(hoverXRayTimer); hoverXRayTimer = null; }
  if (hoverXRayCard) { hoverXRayCard.remove(); hoverXRayCard = null; }
};
document.addEventListener('mouseover', (e) => {
  const link = e.target?.closest?.('a[href^="/"]');
  if (!link || link.closest('nav, .ig-insights-profile-bar, .ig-insights-intel-card, .ig-insights-drawer')) return;
  const parts = (link.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
  const reservedHover = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'notifications']);
  if (parts.length !== 1 || reservedHover.has(parts[0].toLowerCase())) return;
  const u = parts[0].toLowerCase();
  if (u === getProfileUsernameFromPath()) return;

  removeHoverXRay();
  hoverXRayTimer = setTimeout(() => {
    const accs = cachedState?.accounts || [];
    const activeAcc = accs.find((a) => a.id === cachedState?.activeAccountId) || accs[0];
    if (!activeAcc) return;
    const snap = activeAcc.snapshots?.length ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0] : null;
    const isF = snap ? (snap.followers || []).some((x) => x.username === u) : false;
    const isFg = snap ? (snap.following || []).some((x) => x.username === u) : false;
    const tag = activeAcc.tags?.[u] || '';
    const reason = activeAcc.followReasons?.[u] || '';
    const note = activeAcc.notes?.[u] || '';
    const dossier = activeAcc.dossiers?.[u] || null;
    const dmTs = activeAcc.lastDmAt?.[u] || null;
    const hasCustom = Boolean(tag || reason || note || dossier || dmTs || (snap && (isF || isFg)));
    if (!hasCustom) return;

    const card = document.createElement('div');
    card.className = 'ig-insights-hover-card';
    const head = document.createElement('div');
    head.className = 'ig-insights-hover-head';
    const handle = document.createElement('span');
    handle.textContent = `@${u}`;
    const status = document.createElement('span');
    status.style.color = (isF && isFg) || isF ? '#4ade80' : isFg ? '#f87171' : '#a8a8a8';
    status.textContent = snap ? (isF && isFg ? 'Mutual' : isF ? 'Follows you' : isFg ? 'Not back' : 'New') : '';
    head.append(handle, status);
    card.appendChild(head);

    const lines = [];
    if (tag) lines.push(`🏷 Tag: ${tag}`);
    if (reason) lines.push(`❓ Why: ${reason}`);
    if (dossier?.schoolWork) lines.push(`🎓 ${dossier.schoolWork}`);
    if (dossier?.birthday) lines.push(`🎂 ${dossier.birthday}`);
    if (dmTs) {
      const d = Math.max(0, Math.floor((Date.now() - dmTs) / 86400000));
      lines.push(`💬 Last DM: ${d === 0 ? 'Today' : `${d}d ago`}`);
    }
    if (note) lines.push(`📝 ${note.slice(0, 80)}${note.length > 80 ? '…' : ''}`);
    for (const l of lines) {
      const m = document.createElement('div');
      m.className = 'ig-insights-hover-meta';
      m.textContent = l;
      card.appendChild(m);
    }
    const rect = link.getBoundingClientRect();
    card.style.left = `${Math.min(window.innerWidth - 260, Math.max(8, Math.round(rect.left)))}px`;
    card.style.top = `${Math.min(window.innerHeight - 160, Math.round(rect.bottom + 6))}px`;
    document.body.appendChild(card);
    hoverXRayCard = card;
  }, 240);
}, true);
document.addEventListener('mouseout', (e) => {
  if (e.target?.closest?.('a[href^="/"]')) removeHoverXRay();
}, true);

document.addEventListener('keydown', (e) => {
  const hud = document.getElementById('ig-insights-guided-hud');
  if (!hud || !hud._guidedHandlers) return;
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'n' || e.key === 'Enter') {
    e.preventDefault();
    hud._guidedHandlers.goNext();
  } else if (k === 'w') {
    e.preventDefault();
    hud._guidedHandlers.keepAndNext();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    hud._guidedHandlers.endGuided();
  }
});

document.addEventListener('click', (e) => {
  const prArticle = e.target?.closest?.('[data-ig-insights-pr="1"]');
  const inDialog = Boolean(e.target?.closest?.('div[role="dialog"]'));
  const likeBtn = e.target?.closest?.('button, div[role="button"]');
  if (likeBtn && likeBtn.querySelector(LIKE_SVG_SEL) && !e.target?.closest?.('.ig-insights-profile-bar, .ig-insights-intel-card')) {
    if ((activeProfileIsPrRisk && (inDialog || e.target?.closest?.('main'))) || prArticle) {
      e.preventDefault();
      e.stopPropagation();
      showInsightsToast('🛡 PR Like-Guard: Like blocked (likes are public)');
      return;
    }
  }
  const followBtn = e.target?.closest?.('button');
  if (followBtn && !followBtn.closest('.ig-insights-profile-bar, .ig-insights-intel-card, .ig-insights-cmd-overlay') && FOLLOW_BTN_RE.test((followBtn.textContent || '').trim())) {
    if ((activeProfileIsPrRisk && (inDialog || e.target?.closest?.('main'))) || prArticle) {
      if (!window.confirm('⚠ PR Risk detected on this profile/post. Follow anyway?')) {
        e.preventDefault();
        e.stopPropagation();
        showInsightsToast('🚫 PR Follow-Guard: Follow blocked');
        return;
      }
    }
  }

  const btn = e.target?.closest?.('div[role="dialog"] button, div[role="dialog"] div[role="button"]');
  if (!btn || btn.closest('.ig-insights-cmd-overlay, .ig-insights-follow-bar')) return;
  const btnTxt = (btn.textContent || '').trim();
  if (/^(Following|Requested)$/i.test(btnTxt)) {
    const row = btn.closest('div[role="listitem"], li') || btn.parentElement?.parentElement;
    const rowLink = row?.querySelector('a[href^="/"]');
    const rowParts = (rowLink?.getAttribute('href') || '').split('?')[0].split('/').filter(Boolean);
    if (rowParts.length === 1) {
      window.__odysseyPendingModalUnfollow = { username: rowParts[0].toLowerCase(), at: Date.now() };
    }
  } else if (/^Unfollow$/i.test(btnTxt)) {
    const dlg = btn.closest('div[role="dialog"]');
    const pending = window.__odysseyPendingModalUnfollow && (Date.now() - window.__odysseyPendingModalUnfollow.at < 20000)
      ? window.__odysseyPendingModalUnfollow.username
      : '';
    const links = Array.from(dlg?.querySelectorAll('a[href^="/"]') || []).map((a) => a.getAttribute('href') || '');
    const imgAlts = Array.from(dlg?.querySelectorAll('img[alt]') || []).map((img) => img.getAttribute('alt') || '');
    const targetUser = window.__odysseyCore?.extractUnfollowDialogTarget?.({
      dialogText: dlg?.innerText || dlg?.textContent || '',
      links,
      imgAlts,
      fallbackHandle: getProfileUsernameFromPath(),
      pendingModalHandle: pending,
    }) || getProfileUsernameFromPath();
    window.__odysseyPendingModalUnfollow = null;
    if (targetUser) {
      syncLatestSnapshotUser(targetUser, { removeFollowing: true }).then((ok) => {
        if (ok) showInsightsToast(`✓ Synced unfollow: @${targetUser}`);
      });
    }
  }
}, true);

document.addEventListener('dblclick', (e) => {
  const prArticle = e.target?.closest?.('[data-ig-insights-pr="1"]');
  const inDialog = Boolean(e.target?.closest?.('div[role="dialog"]'));
  if ((activeProfileIsPrRisk && (inDialog || e.target?.closest?.('main'))) || prArticle) {
    if (e.target?.closest?.('img, video, div[role="button"], article')) {
      e.preventDefault();
      e.stopPropagation();
      showInsightsToast('🛡 PR Like-Guard: Double-tap blocked (likes are public)');
    }
  }
}, true);

function startElementZapper() {
  if (window.__igInsightsZapperActive) return;
  window.__igInsightsZapperActive = true;
  let hovered = null;
  let prevOutline = '';
  showInsightsToast('⚡ Zapper Active: Click any IG block to hide permanently (Esc to cancel)');
  const clearHover = () => {
    if (hovered) {
      hovered.style.outline = prevOutline;
      hovered = null;
    }
  };
  const onMove = (e) => {
    const t = e.target;
    if (!t || t.closest?.('.ig-insights-drawer, .ig-insights-profile-bar, .ig-insights-toast')) return;
    if (t !== hovered) {
      clearHover();
      hovered = t;
      prevOutline = t.style.outline || '';
      t.style.outline = '2px dashed #ef4444';
    }
  };
  const stop = () => {
    window.__igInsightsZapperActive = false;
    clearHover();
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      stop();
      showInsightsToast('Zapper cancelled');
    }
  };
  const onClick = async (e) => {
    const t = e.target;
    if (!t || t.closest?.('.ig-insights-drawer, .ig-insights-profile-bar, .ig-insights-toast')) return;
    e.preventDefault();
    e.stopPropagation();
    const tag = t.tagName.toLowerCase();
    const aria = t.getAttribute('aria-label');
    const role = t.getAttribute('role');
    const sel = aria
      ? `${tag}[aria-label="${aria.replace(/"/g, '\\"')}"]`
      : role
        ? `${tag}[role="${role}"]`
        : t.id
          ? `#${CSS.escape(t.id)}`
          : `${tag}`;
    t.style.display = 'none';
    stop();
    const nextList = [...(Array.isArray(currentPrefs.zappedSelectors) ? currentPrefs.zappedSelectors : [])];
    if (!nextList.includes(sel)) nextList.push(sel);
    currentPrefs.zappedSelectors = nextList;
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY] || {};
      await chrome.storage.local.set({ [STORAGE_KEY]: { ...cur, desktopPrefs: { ...(cur.desktopPrefs || {}), zappedSelectors: nextList } } });
      showInsightsToast(`⚡ Zapped (${sel}) — hidden permanently`);
    } catch {}
  };
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
}

document.addEventListener('keydown', (e) => {
  const tag = (e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

  if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyZ') {
    e.preventDefault();
    startElementZapper();
    return;
  }
  if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyC') {
    e.preventDefault();
    togglePrefKey('cleanView').then(() => {
      showInsightsToast(currentPrefs.cleanView ? '🧼 Clean View: ON' : '🧼 Clean View: OFF');
    });
    return;
  }
  if (!e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && (e.key === 'j' || e.key === 'k') && (window.location.pathname === '/' || window.location.pathname === '')) {
    const arts = Array.from(document.querySelectorAll('main article')).filter((a) => a.style.display !== 'none');
    if (arts.length) {
      e.preventDefault();
      const curIdx = arts.findIndex((a) => a.getBoundingClientRect().top >= -40);
      const nextIdx = e.key === 'j'
        ? Math.min(arts.length - 1, Math.max(0, curIdx + 1))
        : Math.max(0, (curIdx <= 0 ? 1 : curIdx) - 1);
      arts[nextIdx]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return;
  }
  if (!e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.key === 's' && getProfileUsernameFromPath()) {
    const saveBtn = document.querySelector('.ig-insights-profile-bar button[title*="Watchlist"]');
    if (saveBtn) {
      e.preventDefault();
      saveBtn.click();
    }
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key !== 'l' && e.key !== 'L') || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
  const visiblePrEl = Array.from(document.querySelectorAll('[data-ig-insights-pr="1"]')).some((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 80 && r.top < window.innerHeight - 80;
  });
  if (activeProfileIsPrRisk || visiblePrEl) {
    e.preventDefault();
    e.stopPropagation();
    showInsightsToast('🛡 PR Like-Guard: Keyboard Like blocked (likes are public)');
  }
}, true);

const observer = new MutationObserver(() => {
  if (scanRafId) return;
  scanRafId = requestAnimationFrame(() => {
    scanRafId = null;
    scanMediaElements();
  });
});
observer.observe(document.documentElement, { childList: true, subtree: true });

document.addEventListener('load', (e) => {
  if (e.target && e.target.tagName === 'IMG' && (currentPrefs.photoViewer || currentPrefs.saveMedia)) {
    attachPhotoControls(e.target);
  }
}, true);

let scrollTimer = null;
window.addEventListener('scroll', () => {
  if (scrollTimer) return;
  scrollTimer = requestAnimationFrame(() => {
    scrollTimer = null;
    scanMediaElements();
  });
}, { passive: true });

syncFromStorage();
