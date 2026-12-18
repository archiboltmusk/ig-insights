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
      engagementTier = { label:`${engagementRate.toFixed(1)}% ER`, tone:'good', desc:'High active engagement (>4%)' };
    } else if (engagementRate >= 1) {
      engagementTier = { label: `✓ ${engagementRate.toFixed(1)}% ER`, tone: 'good', desc: 'Healthy organic engagement (1%–4%)' };
    } else if (engagementRate >= 0.5) {
      engagementTier = { label: `• ${engagementRate.toFixed(2)}% ER`, tone: 'neutral', desc: 'Moderate engagement (0.5%–1%)' };
    } else {
      engagementTier = { label:`${engagementRate.toFixed(2)}% Low ER`, tone:'warn', desc:'Too many followers vs low likes (<0.5%)' };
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
      momentum = { label:'Fading (Past Peak)', tone:'warn', code:'fading' };
    }
  }
  if (!momentum && newestLikes.length >= 2 && olderLikes.length >= 2) {
    const nAvg = avgOf(newestLikes);
    const oAvg = avgOf(olderLikes);
    if (oAvg > 0 && nAvg / oAvg >= 1.5) {
      momentum = { label:'Rising', tone:'good', code:'rising' };
    } else if (oAvg > 0 && nAvg / oAvg <= 0.55) {
      momentum = { label:'Fading', tone:'warn', code:'fading' };
    }
  }
  if (!momentum && unpinnedLikes.length >= 2 && followersCount >= 25000 && ((avgOf(unpinnedLikes) / followersCount) * 100) < 0.4) {
    momentum = { label:'Fading (Low Recent)', tone:'warn', code:'fading' };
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
      showInsightsToast(`Purged & Muted · ${sessionCleanedCount} queued`);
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
      label: hasDmHistory ? 'Not Back (Has DM)' :'0 Return (Not Back · 0 DMs)',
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
    label = `High (~${pct}%)`;
    tone = 'good';
  } else if (pct >= 52) {
    label = `✓ Good (~${pct}%)`;
    tone = 'good';
  } else if (pct < 32) {
    label = `Low (~${pct}%)`;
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
      rec = { label:'Burner Risk', tone:'warn', reason:`Private with ${stats.posts ?? '?'} posts & ${stats.following ?? '?'} following — likely lurker/bot.`};
    } else if (stats.posts !== null && stats.posts <= 2 && (stats.followers || 0) >= 50 && (stats.ratio || 0) >= 0.45 && (stats.ratio || 0) <= 2.5 && (stats.following || 0) <= 500) {
      rec = { label:'Story-Only Private', tone:'good', reason:`Balanced private peer (${stats.followers} followers / ${stats.following} following, 0 grid posts — likely Stories-only).`};
    } else if (stats.followers !== null && stats.ratio !== null && stats.ratio > 5 && stats.followers >= 1000) {
      rec = { label:'Selective', tone:'neutral', reason:`Private with ${stats.ratio.toFixed(1)}x ratio — low chance of accepting strangers.`};
    } else {
      rec = { label:'Real Person', tone:'good', reason:`Active private profile (${stats.posts ?? '?'} posts${stats.hasMutuals ? ', mutuals' :''}) — likely real person.`};
    }
  } else if (stats.posts !== null && stats.posts <= 2) {
    rec = { label: 'Skip', tone: 'warn', reason: `Low activity (${stats.posts} posts).` };
  } else if (stats.following !== null && stats.followers !== null && stats.following > 2500 && stats.followers < 300) {
    rec = { label: 'Skip', tone: 'warn', reason: `Spam-like ratio (${stats.followers} followers / ${stats.following} following).` };
  } else if (grid.engagementTier?.tone === 'warn' && stats.followers >= 5000) {
    rec = {
      label:'Low Likes',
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
      label: 'Follow',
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
  const ctx = String(contextText || '').slice(0, 240);
  try {
    const lm = globalThis.LanguageModel || globalThis.ai?.languageModel;
    if (lm && typeof lm.create === 'function') {
      const systemPrompt = 'You are a sharp, calm, socially calibrated communication coach. Replies must be concise (max 12 words), playful, non-needy, outcome-detached, and natural—never desperate, never over-complimenting.';
      const session = await lm.create({ systemPrompt }).catch(() => lm.create());
      const raw = await session.prompt(
        `Write 3 distinct, natural Instagram replies separated by | for this context:\n"${ctx}"`
      );
      const parts = String(raw || '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3);
      if (parts.length > 0) return parts;
    }
  } catch {}
  if (/\?/.test(ctx)) {
    return [
      "You're cute when you act curious — let's grab coffee this week",
      'Good question. Tell me over a drink on Thursday?',
      'Keep guessing — I like a little mystery',
    ];
  }
  if (ctx.trim().length > 0 && ctx.trim().length < 18) {
    return [
      'Short and mysterious — I respect it',
      'Busy week? Let me know when you are free for coffee',
      'Less texting, more real-world energy',
    ];
  }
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
    return { label:'Whitelisted (Keep)', tone:'good', reason:'Protected in your Whitelist.' };
  }
  if (prRisk?.isPrRisk && !docCheck) {
    return { label:'PR Risk: Public Image', tone:'warn', reason: prRisk.reason };
  }
  if (prRisk?.isPrReview && !isCraftOrPeer) {
    return { label:'PR Review: Glamour / Emoji', tone:'neutral', reason: prRisk.reason };
  }
  if (prRisk?.isLegacyOnly && !isCraftOrPeer && !isFollowing) {
    return { label:'Legacy Grid Only', tone:'neutral', reason: prRisk.reason };
  }
  if (isFollowing && !isFollower && isOneWayModel) {
    return { label:'Unfollow: One-Way Model', tone:'warn', reason:'High-ratio Model/shoot account not following back.' };
  }
  if (!isFollowing && !isFollower && !stats.hasMutuals && isModelBio && (stats.ratio || 0) >= 2.0) {
    return { label:`Skip: Model (${stats.ratio.toFixed(1)}x)`, tone:'warn', reason:'Model/pageant account with 0 mutuals & low follow-back value.' };
  }
  if (isFollowing && !isFollower && followedAtTs) {
    const daysSinceFollowed = (Date.now() - followedAtTs) / 86400000;
    if (daysSinceFollowed < 7) {
      const dayNum = Math.max(1, Math.ceil(daysSinceFollowed));
      return { label: `⏳ Pending Back (Day ${dayNum}/7)`, tone: 'neutral', reason: '7-day follow-back grace window active.' };
    }
  }
  if (lastPost && lastPost.daysSincePost >= 365) {
    return { label:'Unfollow: Dead (>1yr)', tone:'warn', reason:'Stopped posting over 1 year ago.' };
  }
  if (stats.posts !== null && stats.posts <= 2) {
    return { label:'Unfollow: Inactive', tone:'warn', reason:'Very low post count (<= 2 posts).' };
  }
  if (isFollowing && isNoisePage && !isFollower) {
    return { label:'Unfollow: Noise/Meme', tone:'warn', reason:'Meme/noise account pulling focus.' };
  }
  if (isFollowing && !isFollower && !isCraftOrPeer && isLifestyleClutter) {
    return { label:'Unfollow: Lifestyle Clutter', tone:'warn', reason:'One-way lifestyle/curiosity follow.' };
  }
  if (isFollowing && !isFollower && !stats.hasMutuals && !isCraftOrPeer && (stats.followers || 0) >= 10000 && (stats.ratio || 0) > 5) {
    return { label:'Unfollow: One-Way Clutter', tone:'warn', reason:'One-way large account with no mutual/craft link.' };
  }
  if (isFollowing && !isFollower && !stats.hasMutuals && !isStrongCraft) {
    if (!hasDmHistory && !followedAtTs) {
      return { label:'Unfollow: One-Way (0 Return)', tone:'warn', reason:'Not following back, 0 mutuals, and 0 DMs.' };
    }
    if (stats.ratio !== null && stats.ratio <= 1.5 && (stats.following || 0) <= 1800 && (!lastPost || lastPost.daysSincePost <= 30)) {
      return { label: '⏳ Watch: Active 1:1 Peer', tone: 'neutral', reason: `Reciprocal ${stats.ratio.toFixed(1)}x peer — click Track 7d or give it a few days.` };
    }
    return { label:'Unfollow: Not Back (Personal)', tone:'warn', reason:'Not following back, no mutuals, and personal account.' };
  }
  if (isFollowing && !isFollower && !isCraftOrPeer) {
    if ((stats.ratio || 0) >= 4) {
      return { label:'Unfollow: One-Way (High Ratio)', tone:'warn', reason:`Public Signal: ${stats.ratio.toFixed(1)}x one-way follow · No craft/peer link.`};
    }
    if (isForgottenFollow && !followedAtTs) {
      return { label:'Unfollow: Forgotten (0 DMs)', tone:'warn', reason:'Not following back, 0 DMs & no saved Why? reason.' };
    }
    return { label:'Review: Not Back (Mutuals)', tone:'neutral', reason:'Not following you back — keep only if real-life friend/work peer.' };
  }
  if (isCraftOrPeer) {
    if (!isFollower && !docCheck && isPersonalSelfieGrid) {
      if (isForgottenFollow && !followedAtTs) {
        return { label:'Unfollow: Forgotten (0 DMs)', tone:'warn', reason:'Personal/selfie grid, not following back, 0 DMs & no saved Why? reason.' };
      }
      if (!isFollowing && (stats.ratio || 0) >= 8) {
        return { label:`High-Ratio Aesthetic (${stats.ratio.toFixed(1)}x)`, tone:'warn', reason:'High ratio & personal/selfie grid despite category label.' };
      }
      return { label:'Review: Craft Bio / Personal Grid', tone:'neutral', reason:'Bio mentions craft/role, but grid looks personal/selfie-heavy.' };
    }
    return { label: isFollowing ? '★ Keep: Craft / Peer' : '★ Follow: Craft / Peer', tone: 'good', reason: 'Doctor, builder, writer, artist, or educator.' };
  }
  if (isFollower && stats.hasMutuals) {
    return { label: '✓ Keep: Real Circle', tone: 'good', reason: 'Mutual connection with shared circle.' };
  }
  if (!isFollowing && !isFollower && !isCraftOrPeer && ((!stats.hasMutuals && (stats.ratio || 0) >= 2.5) || (!stats.hasMultipleMutuals && (stats.ratio || 0) >= 8) || (stats.ratio || 0) >= 20)) {
    const mutNote = stats.hasMultipleMutuals ? 'Extreme ratio' : stats.hasMutuals ? 'Only 1 mutual' : '0 mutuals';
    return { label:`Low Follow-Back Value (${stats.ratio.toFixed(1)}x)`, tone:'warn', reason:`${mutNote} and ${stats.ratio.toFixed(1)}x ratio — unlikely to follow back.`};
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
      deltas.push(stats.isPrivate ? 'Went Private' :'Went Public!');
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
      deltas.push('Dormant (30d+ no posts)');
    }
    if (prev.bioHash && stats.bioHash && prev.bioHash !== stats.bioHash) {
      const prevMentions = Array.isArray(prev.bioMentions) ? prev.bioMentions : [];
      const curMentions = Array.isArray(stats.bioMentions) ? stats.bioMentions : [];
      const removedMentions = prevMentions.filter((m) => !curMentions.includes(m));
      const addedMentions = curMentions.filter((m) => !prevMentions.includes(m));
      const prevDomains = Array.isArray(prev.externalDomains) ? prev.externalDomains.join(',') : '';
      const curDomains = (stats.externalLinks || []).map((l) => l.domain).join(',');
      if (removedMentions.length > 0) deltas.push(`Bio @${removedMentions[0]} removed`);
      if (addedMentions.length > 0) deltas.push(`Bio @${addedMentions[0]} added`);
      if (prevDomains !== curDomains) deltas.push('Bio link changed');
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
        flagBtn.textContent = '';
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
                ? `${list.length} Unsafe Tiles Flagged -> Auto PR Risk`
                :`Flagged ${where} -> PR Risk`);
            } else {
              acc.prReviewFlags[username] = { at: Date.now(), source: where, href };
              if (!acc.tags[username] || acc.tags[username] === 'PR Review') {
                acc.tags[username] = 'PR Review';
              }
              flagBtn.classList.add('flagged');
              showInsightsToast(`Flagged ${where} (${list.length}/2 -> PR Review)`);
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
    else if (isTopTalk) parts.push('Top Talk');
    if (likes !== null && stats.followers && stats.followers > 0) {
      const postEr = (((likes + (comments || 0)) / stats.followers) * 100);
      parts.push(`${postEr >= 1 ? postEr.toFixed(1) : postEr.toFixed(2)}%`);
    } else if (likes !== null) {
      parts.push(`♥ ${formatCompactCount(likes)}`);
    }
    if (comments !== null && likes && likes > 0 && comments / likes >= 0.05) {
      parts.push(`${formatCompactCount(comments)}`);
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
      label: hasRegNo ? 'Verified Signals (Degree+Reg)' :'Strong Creds (Degree+Inst)',
      tone: 'good',
      claimsDr: true,
    };
  }
  if (hasDegree) {
    return { label:'Partial Creds (Degree only)', tone:'neutral', claimsDr: true };
  }
  if (hasSpecialty) {
    return { label:'Specialist Signal', tone:'neutral', claimsDr: true };
  }
  return { label:'Unverified "Dr."Claim', tone:'warn', claimsDr: true };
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
  if (isCoupleOrTaken) vibes.unshift('Couple / Taken');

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
    if (bdayMatch) ageHint = `${bdayMatch[1]}`;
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
  return city ? `${city} · ${lang}`: lang;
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
  if (score >= 78) { label = `${score}/100 (Breakout)`; tone = 'good'; }
  else if (score >= 58) { label = `${score}/100 (High Upside)`; tone = 'good'; }
  else if (score < 38) { label = `${score}/100 (Low Momentum)`; tone = 'warn'; }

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
    splitText:`${psych} · ${behav} · ${setup} · ${qual} · ${script}`,
    unlock: pillars[0][2],
  };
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
        if (isDoc) badges.push('Doc');
        if (isPr) badges.push('PR');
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
    summary.textContent = `Visible: ${notifFollowersCount} new follower${notifFollowersCount === 1 ? '' :'s'} · ${notifDocsCount} Doc${notifDocsCount === 1 ? '' :'s'} · ${notifPrCount} PR`;
  }

  for (const u of newlyFound.slice(0, 5)) {
    syncLatestSnapshotUser(u, { addFollower: true }).then((ok) => {
      if (ok) showInsightsToast(`@${u} started following you — synced live!`);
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
    :'Open Followers, scroll down, and click Spot Unfollowers.';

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
    if (opts.addFollower && res.result?.followedBackInDays !== null && res.result?.followedBackInDays !== undefined) {
      showFollowBackCelebrationPill(username, res.result.followedBackInDays, Boolean(res.result.wasMuted));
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

function getFollowPaceStatus(acc, paceSettings = null) {
  const cfg = paceSettings || cachedState?.paceSettings || {};
  const maxHr = Math.max(5, Math.min(30, Number(cfg.maxFollowsPerHour) || 20));
  const maxDay = Math.max(10, Math.min(200, Number(cfg.maxFollowsPerDay) || 80));
  const now = Date.now();
  const fLog = (Array.isArray(acc?.followPaceLog) ? acc.followPaceLog : []).filter((t) => now - t <= 86400000);
  const uLog = (Array.isArray(acc?.unfollowPaceLog) ? acc.unfollowPaceLog : []).filter((t) => now - t <= 86400000);
  const hourCount = fLog.filter((t) => now - t <= 3600000).length;
  const dayCount = fLog.length;
  const unfollowDayCount = uLog.length;
  const net24h = dayCount - unfollowDayCount;
  return {
    hourCount,
    dayCount,
    unfollowDayCount,
    net24h,
    maxHr,
    maxDay,
    atHourLimit: hourCount >= maxHr,
    atDayLimit: dayCount >= maxDay,
    nearLimit: hourCount >= Math.floor(maxHr * 0.8) || dayCount >= Math.floor(maxDay * 0.85),
  };
}

function inferAutoBucketTag(stats = {}) {
  const hay = `${stats.category || ''} ${stats.fullName || ''} ${stats.bio || ''}`.toLowerCase();
  if (!hay.trim()) return null;
  if (/\b(md|mbbs|doctor|dr\.|med|medical|clinic|surgeon|resident|pgimer|aiims|neet|physician|hospital|nurse)\b/i.test(hay)) return 'Med/Peer';
  if (/\b(founder|ceo|co-?founder|building|startup|saas|indie|cto|entrepreneur|venture)\b/i.test(hay)) return 'Founder';
  if (/\b(creator|filmmaker|photographer|artist|designer|writer|author|podcast|youtube|editorial)\b/i.test(hay)) return 'Creator';
  if (/\b(kolkata|purulia|bengal|delhi|mumbai|bangalore|bengaluru|local|club|community|run club)\b/i.test(hay)) return 'Local';
  return null;
}

function buildWarmIcebreaker(username, stats = {}, grid = {}) {
  const cat = (stats.category || '').trim();
  const topKw = Array.isArray(grid?.topTopics) && grid.topTopics.length ? grid.topTopics[0] : '';
  if (stats.hasMutuals) {
    return `Hey! Saw we have mutuals and your ${cat ? cat.toLowerCase() + ' ' : ''}work caught my eye — great to connect!`;
  }
  if (topKw) {
    return `Hey! Loved your recent posts on ${topKw} — glad I came across your page.`;
  }
  return `Hey @${username}, really liked your page — excited to follow along!`;
}

function showPostFollowPill({ username, stats = {}, grid = {}, isFollower = false, isFollowing = false, activeAcc = null } = {}) {
  if (!username) return;
  document.querySelectorAll('.ig-insights-post-follow-pill').forEach((el) => el.remove());
  const pace = getFollowPaceStatus(activeAcc);
  const suggestedTag = inferAutoBucketTag(stats);
  const docCheck = evaluateDoctorCredentials(stats, username);
  const lastPost = activeAcc?.lastPostInfo?.[username] || null;
  const fbOdds = computeFollowBackOdds(stats, grid, lastPost, isFollower, isFollowing, docCheck, false, activeAcc);
  const showIcebreaker = Boolean(stats.hasMutuals || fbOdds.pct >= 52);

  const pill = document.createElement('div');
  pill.className = 'ig-insights-post-follow-pill';
  pill.setAttribute('role', 'status');

  const head = document.createElement('div');
  head.className = 'ig-insights-pf-head';
  const title = document.createElement('div');
  title.className = 'ig-insights-pf-title';
  title.textContent = `✓ Following @${username}`;

  const meta = document.createElement('div');
  meta.className = 'ig-insights-pf-meta';
  const budgetBadge = document.createElement('span');
  budgetBadge.className = `ig-insights-pf-budget${pace.nearLimit || pace.atHourLimit || pace.atDayLimit ? ' warn' : ''}`;
  const netSign = pace.net24h >= 0 ? '+' : '';
  budgetBadge.textContent = `+${pace.dayCount}/${pace.maxDay} · -${pace.unfollowDayCount} = ${netSign}${pace.net24h}`;
  budgetBadge.title = `24h Follow Budget: ${pace.dayCount}/${pace.maxDay} (${pace.hourCount}/${pace.maxHr}/hr) · Net ${netSign}${pace.net24h}`;
  if (pace.atHourLimit || pace.atDayLimit) {
    budgetBadge.textContent += 'Slow';
  }
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ig-insights-pf-close';
  closeBtn.textContent = '✕';
  closeBtn.title = 'Dismiss';
  meta.append(budgetBadge, closeBtn);
  head.append(title, meta);
  pill.appendChild(head);

  // Row 1: Why + Auto-Bucket Tag
  const row1 = document.createElement('div');
  row1.className = 'ig-insights-pf-row';
  const whyLbl = document.createElement('span');
  whyLbl.className = 'ig-insights-pf-label';
  whyLbl.textContent = 'Why:';
  row1.appendChild(whyLbl);

  const currentReason = activeAcc?.followReasons?.[username] || '';
  for (const r of ['IRL', 'Work', 'Reel', 'Inspo']) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `ig-insights-pf-chip${currentReason === r ? ' active' : ''}`;
    chip.textContent = r;
    chip.addEventListener('click', async () => {
      row1.querySelectorAll('[data-pf-why]').forEach((b) => b.classList.remove('active'));
      chip.classList.add('active');
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'mergeAccountMap',
        mapKey: 'followReasons',
        set: { [username]: r },
      });
    });
    chip.dataset.pfWhy = r;
    row1.appendChild(chip);
  }

  if (suggestedTag) {
    const tagChip = document.createElement('button');
    tagChip.type = 'button';
    const isTagged = activeAcc?.tags?.[username] === suggestedTag;
    tagChip.className = `ig-insights-pf-chip${isTagged ? ' good' : ''}`;
    tagChip.textContent = isTagged ? `✓ ${suggestedTag}`:`${suggestedTag}`;
    tagChip.title = `One-tap tag @${username} as ${suggestedTag}`;
    tagChip.addEventListener('click', async () => {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'setProfileTag',
        username,
        tag: suggestedTag,
      });
      tagChip.classList.add('good');
      tagChip.textContent = `✓ ${suggestedTag}`;
    });
    row1.appendChild(tagChip);
  }
  pill.appendChild(row1);

  // Row 2: Follow Quietly, +7d Follow-Up, 24h DM Timer, Icebreaker
  const row2 = document.createElement('div');
  row2.className = 'ig-insights-pf-row';

  const hintEl = document.createElement('div');
  hintEl.className = 'ig-insights-pf-hint';
  hintEl.style.display = 'none';

  let isMutedNow = Boolean(activeAcc?.mutedProfiles?.[username]);
  const quietBtn = document.createElement('button');
  quietBtn.type = 'button';
  quietBtn.className = `ig-insights-pf-chip${isMutedNow ? ' warn' : ''}`;
  quietBtn.textContent = isMutedNow ? 'Quietly: On' :'Follow Quietly';
  quietBtn.addEventListener('click', async () => {
    const res = await window.__odysseyCore?.sendStatePatchWithResult?.({
      op: 'toggleMuteProfile',
      username,
    });
    isMutedNow = Boolean(res?.result?.muted ?? !isMutedNow);
    quietBtn.classList.toggle('warn', isMutedNow);
    quietBtn.textContent = isMutedNow ? 'Quietly: On' :'Follow Quietly';
    hintEl.style.display = isMutedNow ? 'block' : 'none';
    if (isMutedNow) {
      hintEl.textContent = 'Flagged Quietly locally — tap Following → Mute Posts & Stories in IG to silence feed.';
    }
  });
  row2.appendChild(quietBtn);

  let hasFollowUp = Boolean(activeAcc?.followUps?.[username]);
  const fuBtn = document.createElement('button');
  fuBtn.type = 'button';
  fuBtn.className = `ig-insights-pf-chip${hasFollowUp ? ' good' : ''}`;
  fuBtn.textContent = hasFollowUp ? '✓ +7d Check' :' +7d Follow-Up';
  fuBtn.addEventListener('click', async () => {
    hasFollowUp = !hasFollowUp;
    await window.__odysseyCore?.sendStatePatch?.({
      op: 'mergeAccountMap',
      mapKey: 'followUps',
      ...(hasFollowUp ? { set: { [username]: Date.now() + 7 * 86400000 } } : { remove: [username] }),
    });
    fuBtn.classList.toggle('good', hasFollowUp);
    fuBtn.textContent = hasFollowUp ? '✓ +7d Check' :' +7d Follow-Up';
  });
  row2.appendChild(fuBtn);

  let hasDmTimer = Boolean(activeAcc?.vibeTimers?.[username]);
  const timerBtn = document.createElement('button');
  timerBtn.type = 'button';
  timerBtn.className = `ig-insights-pf-chip${hasDmTimer ? ' active' : ''}`;
  timerBtn.textContent = hasDmTimer ? '⏳ 24h Timer On' : '⏳ 24h DM Timer';
  timerBtn.addEventListener('click', async () => {
    hasDmTimer = !hasDmTimer;
    await window.__odysseyCore?.sendStatePatch?.({
      op: 'mergeAccountMap',
      mapKey: 'vibeTimers',
      ...(hasDmTimer ? { set: { [username]: Date.now() + 86400000 } } : { remove: [username] }),
    });
    timerBtn.classList.toggle('active', hasDmTimer);
    timerBtn.textContent = hasDmTimer ? '⏳ 24h Timer On' : '⏳ 24h DM Timer';
  });
  row2.appendChild(timerBtn);

  if (showIcebreaker) {
    const iceBtn = document.createElement('button');
    iceBtn.type = 'button';
    iceBtn.className = 'ig-insights-pf-chip good';
    iceBtn.textContent = `Icebreaker (${fbOdds.pct}%)`;
    iceBtn.title = 'Copy warm DM opener & start 24h timer';
    iceBtn.addEventListener('click', async () => {
      const opener = buildWarmIcebreaker(username, stats, grid);
      try { await navigator.clipboard.writeText(opener); } catch {}
      if (!hasDmTimer) {
        hasDmTimer = true;
        await window.__odysseyCore?.sendStatePatch?.({
          op: 'mergeAccountMap',
          mapKey: 'vibeTimers',
          set: { [username]: Date.now() + 86400000 },
        });
        timerBtn.classList.add('active');
        timerBtn.textContent = '⏳ 24h Timer On';
      }
      iceBtn.textContent = '✓ Copied Opener';
      hintEl.style.display = 'block';
      hintEl.textContent = `Copied: "${opener}"`;
    });
    row2.appendChild(iceBtn);
  }
  pill.appendChild(row2);
  pill.appendChild(hintEl);

  let dismissTimer = null;
  const removePill = () => {
    if (dismissTimer) clearTimeout(dismissTimer);
    pill.classList.remove('visible');
    setTimeout(() => pill.remove(), 240);
  };
  const scheduleDismiss = (ms = 6500) => {
    if (dismissTimer) clearTimeout(dismissTimer);
    dismissTimer = setTimeout(removePill, ms);
  };
  closeBtn.addEventListener('click', removePill);
  pill.addEventListener('mouseenter', () => { if (dismissTimer) clearTimeout(dismissTimer); });
  pill.addEventListener('mouseleave', () => scheduleDismiss(3000));

  document.body.appendChild(pill);
  requestAnimationFrame(() => pill.classList.add('visible'));
  scheduleDismiss(6500);
}

function showFollowBackCelebrationPill(username, followedBackInDays, wasMuted = false) {
  if (!username) return;
  document.querySelectorAll('.ig-insights-celebration-pill').forEach((el) => el.remove());
  const pill = document.createElement('div');
  pill.className = 'ig-insights-celebration-pill';
  pill.setAttribute('role', 'status');

  const head = document.createElement('div');
  head.className = 'ig-insights-pf-head';
  const title = document.createElement('div');
  title.className = 'ig-insights-pf-title';
  title.textContent = `@${username} followed back in ${followedBackInDays}d!`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ig-insights-pf-close';
  closeBtn.textContent = '✕';
  head.append(title, closeBtn);
  pill.appendChild(head);

  const row = document.createElement('div');
  row.className = 'ig-insights-pf-row';
  const coreBtn = document.createElement('button');
  coreBtn.type = 'button';
  coreBtn.className = 'ig-insights-pf-chip good';
  coreBtn.textContent = '⭐ Promote to Core Fan';
  coreBtn.addEventListener('click', async () => {
    await window.__odysseyCore?.sendStatePatch?.({
      op: 'setProfileTag',
      username,
      tag: 'Core Fan',
    });
    coreBtn.textContent = '✓ Core Fan';
  });
  row.appendChild(coreBtn);

  if (wasMuted) {
    const unmuteBtn = document.createElement('button');
    unmuteBtn.type = 'button';
    unmuteBtn.className = 'ig-insights-pf-chip active';
    unmuteBtn.textContent = 'Unmute Feed';
    unmuteBtn.addEventListener('click', async () => {
      await window.__odysseyCore?.sendStatePatch?.({
        op: 'toggleMuteProfile',
        username,
      });
      unmuteBtn.textContent = '✓ Unmuted';
      unmuteBtn.disabled = true;
    });
    row.appendChild(unmuteBtn);
  }
  pill.appendChild(row);

  let timer = null;
  const removePill = () => {
    if (timer) clearTimeout(timer);
    pill.classList.remove('visible');
    setTimeout(() => pill.remove(), 240);
  };
  const scheduleDismiss = (ms = 8000) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(removePill, ms);
  };
  closeBtn.addEventListener('click', removePill);
  pill.addEventListener('mouseenter', () => { if (timer) clearTimeout(timer); });
  pill.addEventListener('mouseleave', () => scheduleDismiss(3000));

  document.body.appendChild(pill);
  requestAnimationFrame(() => pill.classList.add('visible'));
  scheduleDismiss(8000);
}

function detectInstagramRateLimitNotice() {
  const dialogText = document.querySelector('div[role="dialog"]')?.innerText || '';
  return /\b(try again later|we restrict certain activity|action was blocked|limit how often)\b/i.test(dialogText);
}

let guidedAutoNextTimer = null;
let guidedRestInterval = null;

function isSafeKeywordProtected(username, rowText, acc) {
  const kws = Array.isArray(acc?.safeKeywords) ? acc.safeKeywords : [];
  if (kws.length === 0) return false;
  const hay = `${String(username || '').toLowerCase()} ${String(rowText || '').toLowerCase()}`;
  return kws.some((k) => {
    const needle = String(k || '').trim().toLowerCase();
    return Boolean(needle && hay.includes(needle));
  });
}

function buildNextGuidedBatch(acc, limit = 100) {
  if (!acc) return [];
  const latestSnap = (acc.snapshots || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const doneSet = new Set(acc.doneUnfollowed || []);
  const wlSet = new Set(acc.whitelist || []);
  const followerSet = new Set((latestSnap?.followers || []).map((u) => u.username));
  const followingSet = new Set((latestSnap?.following || []).map((u) => u.username));
  const nowSeven = Date.now() - 7 * 86400000;
  const seen = new Set();
  const batch = [];
  const pushIfEligible = (u) => {
    const handle = String(u || '').toLowerCase();
    if (!handle || seen.has(handle) || doneSet.has(handle) || wlSet.has(handle) || followerSet.has(handle) || isSafeKeywordProtected(handle, '', acc)) return;
    if (acc.profileHistory?.[handle]?.unavailable) return;
    if (followingSet.size > 0 && !followingSet.has(handle)) return;
    seen.add(handle);
    batch.push(handle);
  };
  Object.entries(acc.tags || {}).forEach(([u, t]) => { if (t === 'Unfollow') pushIfEligible(u); });
  Object.keys(acc.prFlags || {}).forEach((u) => pushIfEligible(u));
  Object.entries(acc.followedAt || {}).forEach(([u, ts]) => { if (ts && ts <= nowSeven) pushIfEligible(u); });
  (latestSnap?.following || []).forEach((u) => pushIfEligible(u.username));
  return batch.slice(0, limit);
}

function isInstagramPageUnavailable() {
  const text = (document.querySelector('main')?.innerText || document.body?.innerText || '').trim();
  return /sorry,\s*this page isn['’]t available|the link you followed may be broken|profile isn['’]t available/i.test(text);
}

function renderGuidedResumePill(activeAcc) {
  document.getElementById('ig-insights-guided-resume-pill')?.remove();
  if (document.getElementById('ig-insights-guided-hud')) return;
  const queue = Array.isArray(activeAcc?.guidedCleanupQueue) ? activeAcc.guidedCleanupQueue : [];
  if (queue.length === 0) return;
  const doneSet = new Set(activeAcc?.doneUnfollowed || []);
  const nextTarget = queue.find((u) => !doneSet.has(u));
  if (!nextTarget) return;
  const doneCount = queue.filter((u) => doneSet.has(u)).length;

  const pill = document.createElement('button');
  pill.id = 'ig-insights-guided-resume-pill';
  pill.type = 'button';
  pill.className = 'ig-insights-guided-hud';
  pill.style.cssText = 'cursor:pointer;display:flex;align-items:center;gap:8px;padding:10px 14px;font-size:12px;font-weight:600;color:#f5f5f7;border:1px solid rgba(48,209,88,0.45);';
  pill.textContent = `▶ Resume Guided (${doneCount + 1}/${queue.length} → @${nextTarget})`;
  pill.title = 'Jump back into your active Guided Cleanup queue';
  pill.addEventListener('click', () => {
    window.location.href = `https://www.instagram.com/${encodeURIComponent(nextTarget)}/?ig_guided=1`;
  });
  document.body?.appendChild(pill);
}

function renderGuidedCleanupHud(username, activeAcc, isFollowing, opts = {}) {
  const pageUnavailable = Boolean(opts?.pageUnavailable);
  if (guidedAutoNextTimer) {
    clearTimeout(guidedAutoNextTimer);
    guidedAutoNextTimer = null;
  }
  if (guidedRestInterval) {
    clearInterval(guidedRestInterval);
    guidedRestInterval = null;
  }
  document.getElementById('ig-insights-guided-resume-pill')?.remove();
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
  const autoRefillOn = activeAcc?.guidedAutoRefill !== false;
  const rateLimited = !pageUnavailable && detectInstagramRateLimitNotice();
  let restUntil = 0;
  try { restUntil = Number(sessionStorage.getItem('ig_insights_rest_until') || 0); } catch {}
  const inRest = restUntil > Date.now();

  const hud = document.createElement('div');
  hud.id = 'ig-insights-guided-hud';
  hud.className = 'ig-insights-guided-hud';

  const isMutualAudit = activeAcc?.guidedMode === 'mutualAudit';
  const head = document.createElement('div');
  head.className = 'ig-insights-guided-head';
  head.textContent = isMutualAudit
    ? `Mutual Audit · ${pos + 1}/${queue.length} · @${username}`
    :`Guided Cleanup · ${pos + 1}/${queue.length} · @${username}`;

  if (isMutualAudit) {
    const promptEl = document.createElement('div');
    promptEl.className = 'ig-insights-guided-sub';
    promptEl.style.color = '#fbbf24';
    promptEl.textContent = `If you met @${username} today, would you follow them? Keep, Mute, or Unfollow.`;
    hud.appendChild(promptEl);
  }

  const loadNextBatchAndGo = async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (!acc) return false;
      const nextQueue = buildNextGuidedBatch(acc, 100);
      if (nextQueue.length === 0) return false;
      await window.__odysseyCore?.sendStatePatch?.({ op: 'setGuidedCleanupQueue', queue: nextQueue });
      window.location.href = `https://www.instagram.com/${encodeURIComponent(nextQueue[0])}/?ig_guided=1`;
      return true;
    } catch {
      return false;
    }
  };

  const goNext = async () => {
    if (guidedAutoNextTimer) {
      clearTimeout(guidedAutoNextTimer);
      guidedAutoNextTimer = null;
    }
    if (nextUser) {
      if (isFollowing && !pageUnavailable) {
        try {
          const gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0,"gone":0}');
          gs.skipped = (gs.skipped || 0) + 1;
          sessionStorage.setItem('ig_insights_guided_stats', JSON.stringify(gs));
        } catch {}
      }
      window.location.href = `https://www.instagram.com/${encodeURIComponent(nextUser)}/?ig_guided=1`;
    } else {
      if (autoRefillOn && !rateLimited && !inRest && !pace.atHourLimit && !pace.atDayLimit) {
        status.style.color = '#30d158';
        status.textContent = 'Auto-refilling next 100 cuts…';
        const refilled = await loadNextBatchAndGo();
        if (refilled) return;
      }
      try {
        await window.__odysseyCore?.sendStatePatch?.({ op: 'setGuidedCleanupQueue', queue: null });
      } catch {}
      let gs = { unfollowed: 0, kept: 0, skipped: 0, gone: 0 };
      try {
        gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0,"gone":0}');
        sessionStorage.removeItem('ig_insights_guided_stats');
      } catch {}
      head.textContent = 'Guided Cleanup Complete';
      status.style.color = '#30d158';
      status.textContent = `Unfollowed ${gs.unfollowed || 0} · Kept ${gs.kept || 0} · Skipped ${gs.skipped || 0}${gs.gone ? ` · Unavailable ${gs.gone}` : ''}`;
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
      nextBatchBtn.textContent = 'Load Next 100 →';
      nextBatchBtn.addEventListener('click', async () => {
        const ok = await loadNextBatchAndGo();
        if (!ok) showInsightsToast('Cleanup Queue is empty!');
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
    showInsightsToast(`Whitelisted @${username}`);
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

  const markGoneAndNext = async () => {
    if (guidedAutoNextTimer) {
      clearTimeout(guidedAutoNextTimer);
      guidedAutoNextTimer = null;
    }
    try {
      await window.__odysseyCore?.sendStatePatch?.({ op: 'markProfileUnavailable', username });
    } catch {}
    try {
      const gs = JSON.parse(sessionStorage.getItem('ig_insights_guided_stats') || '{"unfollowed":0,"kept":0,"skipped":0,"gone":0}');
      gs.gone = (gs.gone || 0) + 1;
      sessionStorage.setItem('ig_insights_guided_stats', JSON.stringify(gs));
    } catch {}
    showInsightsToast(`Marked @${username} unavailable & skipped`);
    await goNext();
  };

  const status = document.createElement('div');
  status.className = 'ig-insights-guided-sub';
  if (pageUnavailable) {
    status.style.color = '#ff9f0a';
    if (autoNextOn && nextUser) {
      status.textContent = 'Account unavailable / deleted · Marking gone & next in 2s… (0 pace used)';
      guidedAutoNextTimer = setTimeout(markGoneAndNext, 2000);
    } else {
      status.textContent = 'Account unavailable / deleted (0 pace used) · Skip to mark gone & continue';
    }
  } else if (rateLimited) {
    status.style.color = '#ff453a';
    status.textContent = 'IG rate-limit notice detected — stop unfollowing for today';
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
      status.textContent = `Safety Rest: ${mm}:${ss} remaining (policy-safe pace)`;
    };
    updateRestText();
    guidedRestInterval = setInterval(updateRestText, 1000);
  } else if (pace.atHourLimit || pace.atDayLimit) {
    status.style.color = '#ff453a';
    status.textContent = pace.atDayLimit
      ? `Daily limit (${pace.dayCount}/${pace.maxDay}) — pause until tomorrow`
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
  nextBtn.textContent = pageUnavailable
    ? (nextUser ? 'Skip & Mark Gone →' : 'Mark Gone & Finish')
    : (nextUser ? `Next: @${nextUser} →` : '✓ Finish Queue');
  nextBtn.addEventListener('click', pageUnavailable ? markGoneAndNext : goNext);

  const keepBtn = document.createElement('button');
  keepBtn.type = 'button';
  keepBtn.className = 'ig-insights-intel-chip';
  keepBtn.textContent = 'Keep (W)';
  keepBtn.title = 'Whitelist this profile & advance to next';
  keepBtn.addEventListener('click', keepAndNext);

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `ig-insights-intel-chip${autoNextOn ? ' good' : ''}`;
  autoBtn.textContent = autoNextOn ? 'Auto-Next: On' :'Auto-Next: Off';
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

  const refillBtn = document.createElement('button');
  refillBtn.type = 'button';
  refillBtn.className = `ig-insights-intel-chip${autoRefillOn ? ' good' : ''}`;
  refillBtn.textContent = autoRefillOn ? 'Refill: On' :'Refill: Off';
  refillBtn.title = 'Automatically refill next 100 cuts when batch finishes';
  refillBtn.addEventListener('click', async () => {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const cur = res[STORAGE_KEY];
      const acc = (cur?.accounts || []).find((a) => a.id === cur?.activeAccountId) || cur?.accounts?.[0];
      if (acc) {
        acc.guidedAutoRefill = acc.guidedAutoRefill === false;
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

  actions.append(nextBtn, keepBtn, autoBtn, refillBtn, endBtn);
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
    if (window.confirm(`PR Risk (${who}): ${actionLabel} is public to your followers.\n\nClick OK to proceed anyway, or Cancel to stay private.`)) {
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
  blurBtn.textContent = isBlurred ? 'Unblur' :'Blur';
  blurBtn.title = 'Blur grid photos (unblurs on hover)';
  blurBtn.addEventListener('click', () => {
    document.documentElement.classList.toggle('ig-insights-blur-grid');
    updateStickyScrollBar(username, statusText, isWarn);
  });

  const prBtn = document.createElement('button');
  prBtn.type = 'button';
  prBtn.className = 'ig-insights-sticky-btn warn';
  prBtn.textContent = 'PR';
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
      showInsightsToast(`Flagged @${username} -> PR Risk`);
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
  const accountsEarly = cachedState?.accounts || [];
  const activeAccEarly = accountsEarly.find((a) => a.id === cachedState?.activeAccountId) || accountsEarly[0];
  const queueEarly = Array.isArray(activeAccEarly?.guidedCleanupQueue) ? activeAccEarly.guidedCleanupQueue : [];
  if (!username) {
    openIntelForUser = null;
    activeProfileIsPrRisk = false;
    activeProfileRefreshFn = null;
    document.documentElement.classList.remove('ig-insights-blur-grid');
    document.querySelectorAll('.ig-insights-sticky-bar').forEach((el) => el.remove());
    const layer = document.getElementById('ig-insights-badge-layer');
    if (layer) layer.innerHTML = '';
    renderGuidedResumePill(activeAccEarly);
    return;
  }

  const header = document.querySelector('main header');
  if (!header) {
    const inGuided = window.location.search.includes('ig_guided=1') || queueEarly.includes(username);
    if (inGuided && isInstagramPageUnavailable()) {
      renderGuidedCleanupHud(username, activeAccEarly, false, { pageUnavailable: true });
    } else if (queueEarly.length > 0 && isInstagramPageUnavailable()) {
      renderGuidedResumePill(activeAccEarly);
    }
    return;
  }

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
  document.documentElement.classList.remove('ig-insights-show-profile-stats');
  document.querySelectorAll('.ig-insights-profile-bar, .ig-insights-intel-card').forEach((el) => el.remove());

  const bar = document.createElement('div');
  bar.className = 'ig-insights-profile-bar';
  bar.dataset.user = username;

  try {
    const pvKey = 'ig_insights_pv_count';
    const n = Number(sessionStorage.getItem(pvKey) || 0) + 1;
    sessionStorage.setItem(pvKey, String(n));
    if (n === 12) {
      showInsightsToast('12 profiles viewed — go live your life IRL (gym, walk, coffee, real people)!');
    }
  } catch {}

  const accounts = cachedState?.accounts || [];
  const activeAcc = accounts.find((a) => a.id === cachedState?.activeAccountId) || accounts[0];
  syncPrRiskCaches(activeAcc);
  const latestSnap = activeAcc?.snapshots?.length
    ? [...activeAcc.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0]
    : null;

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
        if (ok) showInsightsToast(`@${username} follows you (synced)!`);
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
        label = '0-Context Mutual';
        statusEl.title = `${zcm.reason} — click or to cut`;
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
        if (ok) showInsightsToast(`@${username} synced to Followers!`);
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
      quickUnfBtn.textContent = isTaggedUnf ? '✓' :'';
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
            showInsightsToast(`Tagged Unfollow · ${sessionCleanedCount} queued this session`);
          }
        } catch {}
      });
      bar.appendChild(quickUnfBtn);

      const quickPurgeBtn = document.createElement('button');
      quickPurgeBtn.type = 'button';
      const isQuickPurged = isTaggedUnf && Boolean(activeAcc?.mutedProfiles?.[username]);
      quickPurgeBtn.className = `ig-insights-seg-item${isQuickPurged ? ' active' : ''}`;
      quickPurgeBtn.textContent = isQuickPurged ? '✓' :'';
      quickPurgeBtn.title = isQuickPurged ? 'Purged & Muted (click to clear)' : '1-Click Purge: Tag Unfollow + Mute Feed + Highlight Following';
      quickPurgeBtn.addEventListener('click', () => purgeProfileFromFeed(username));
      bar.appendChild(quickPurgeBtn);

      const isExpandedProfile = cachedState?.odysseyPrefs?.uiDensity === 'warroom' || (cachedState?.odysseyPrefs?.onboardingDone && cachedState?.odysseyPrefs?.userMode === 'creator');
      if (!isFollower && isExpandedProfile) {
        const checkBackBtn = document.createElement('button');
        checkBackBtn.type = 'button';
        checkBackBtn.className = 'ig-insights-seg-item';
        checkBackBtn.textContent = '';
        checkBackBtn.title = `Check if @${username} follows you back (opens Following list to auto-detect your handle)`;
        checkBackBtn.addEventListener('click', () => {
          const fgLink = header.querySelector('a[href*="/following"]');
          if (fgLink) {
            fgLink.click();
            const ownU = getOwnInstagramUsername();
            showInsightsToast(ownU ? `Search "@${ownU}"in list — auto-detects Mutual!`:'Search your handle in Following list');
          } else {
            const ownU = getOwnInstagramUsername();
            navigator.clipboard?.writeText(username).catch(() => {});
            window.__odysseyCore?.sendStatePatch?.({ rootFields: { pendingCheckUser: username } }).catch(() => {});
            if (ownU) {
              showInsightsToast(`Copied "${username}" — paste in your Followers search!`);
              window.open(`https://www.instagram.com/${encodeURIComponent(ownU)}/followers/`, '_blank', 'noopener');
            } else {
              showInsightsToast(`Copied "${username}" — open your Followers list & paste!`);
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
    const showFbOdds = Boolean(!prPre?.isPrRisk && !isSkipModelPill && fbOdds && (!curIntel.rec || curIntel.rec.label === 'Follow' || curIntel.rec.label === 'Real Person' || curIntel.rec.label === 'Story-Only Private'));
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
          : (stats.isPrivate && curGrid.totalTiles === 0 ? `Private ${arrow}`:`Intel ${arrow}`));
    if (prPre?.isPrRisk) {
      recLabelNode.textContent = `PR Risk${stats.ratio !== null ? `· ${stats.ratio.toFixed(1)}x`:''} ${arrow}`;
      recBtn.title = prPre.reason;
    } else if (isSkipModelPill) {
      recLabelNode.textContent = `Skip: Model · ${stats.ratio.toFixed(1)}x ${arrow}`;
      recBtn.title = 'Model/pageant account with 0 mutuals & low follow-back value';
    } else if ((prPre?.isPrReview || manualPrReview) && !isFollowing) {
      recLabelNode.textContent = `PR Review ${arrow}`;
      recBtn.title = prPre?.reason || `Manually flagged (${activeAcc?.prReviewFlags?.[username]?.source || 'Grid'})`;
    } else if (showFbOdds) {
      recLabelNode.textContent = `${fbOdds.label}${stats.ratio !== null ? ` · ${stats.ratio.toFixed(1)}x` : ''} ${arrow}`;
      recBtn.title = fbOdds.warmUpTip || curIntel.rec?.reason || 'Follow-back likelihood';
    } else if (!isFollowing && (curIntel.rec?.label === 'Content Only' || curationPrePill?.label?.startsWith('Low Follow-Back Value'))) {
      const ratioStr = stats.ratio !== null ? `${stats.ratio.toFixed(1)}x` : '';
      const erVal = curGrid.engagementRate !== null && curGrid.sampledLikesCount > 0
        ? (curGrid.spikeDriven && curGrid.medianER !== null ? curGrid.medianER : curGrid.engagementRate)
        : null;
      const erStr = erVal !== null ? `${curGrid.spikeDriven ? '~' : ''}${erVal.toFixed(1)}% ER` : (curGrid.engagementTier?.label || '');
      const isWarnRatio = (stats.ratio || 0) >= 8 || curationPrePill?.tone === 'warn';
      const parts = [ratioStr, erStr || (isWarnRatio ? 'Low Odds' : 'Content Only')].filter(Boolean);
      recLabelNode.textContent = `${isWarnRatio ? ' ' :''}${parts.join('')} ${arrow}`;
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
      sBtn.title = 'PR Risk suggestion — public Follow requires confirmation';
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
        btn.title = 'PR Risk — consider Save (private watchlist) instead of public Follow';
        bindPrRiskClickGuard(btn, 'Following', username);
      } else if (isReviewGuard && !isFollowing) {
        btn.style.border = '2px solid #f59e0b';
        btn.style.boxShadow = '0 0 0 1px rgba(245, 158, 11, 0.3)';
        btn.title = 'PR Review — following is public; review grid before following';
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
              showInsightsToast(`Off-Hours Follow logged: @${username}`);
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
          showPostFollowPill({ username, stats, grid, isFollower, isFollowing, activeAcc });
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
    quickScanBtn.textContent = grid.sampledLikesCount > 0 ? `${grid.sampledLikesCount}`:'';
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
    pinChip.textContent = `${pinnedBarCount}`;
    pinChip.title = `${pinnedBarCount} pinned post${pinnedBarCount === 1 ? '' : 's'} at top of grid`;
    bar.appendChild(pinChip);
  }
  if (!isSimpleMode && (stats.collabSignals || stats.email)) {
    const collabChip = document.createElement('span');
    collabChip.className = 'ig-insights-seg-item active';
    collabChip.style.cursor = 'default';
    collabChip.textContent = '';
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
  noteBtn.appendChild(document.createTextNode(''));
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
    blurBarBtn.textContent = '';
    blurBarBtn.title = 'Toggle Safe Blur on grid photos (Shift+click to toggle Auto-Blur on PR profiles)';
    blurBarBtn.addEventListener('click', async (e) => {
      const next = !document.documentElement.classList.contains('ig-insights-blur-grid');
      document.documentElement.classList.toggle('ig-insights-blur-grid', next);
      blurBarBtn.classList.toggle('active', next);
      if (e.shiftKey) {
        await togglePrefKey('autoBlurPr');
        showInsightsToast(currentPrefs.autoBlurPr ? 'Auto-Blur enabled for PR Risk/Review' :'Auto-Blur disabled');
      }
    });
    bar.appendChild(blurBarBtn);
  }

  section.appendChild(bar);

  section.querySelectorAll('.ig-insights-substrip').forEach((el) => el.remove());
  const showHighRatioWarn = !isFollowing && !isFollower && (stats.ratio || 0) >= 8;
  const showMutualChip = (stats.mutualCount || 0) >= 3;
  if (!bar.querySelector('.ig-insights-stats-toggle')) {
    const statsToggle = document.createElement('button');
    statsToggle.type = 'button';
    statsToggle.className = 'ig-insights-stats-toggle';
    const syncStatsLabel = () => {
      const open = document.documentElement.classList.contains('ig-insights-show-profile-stats');
      statsToggle.textContent = open ? 'Hide Insights ▴' : 'Insights ▾';
    };
    syncStatsLabel();
    statsToggle.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.documentElement.classList.toggle('ig-insights-show-profile-stats');
      syncStatsLabel();
    });
    bar.appendChild(statsToggle);
  }

  const isDatingRed = Boolean(activeProfileIsPrRisk || (Number.isFinite(stats.ratio) && stats.ratio > 10));
  const bioDramaSignal = /\b(patriarchy|mansplain|feminis[tm]|toxic\s+masculinity|cancel|woke|red\s*pill|high\s*value\s*(?:man|woman)|pronouns?)\b/i.test(stats.bioText || '');
  const isDatingGreen = !isDatingRed && !isReviewGuard && !bioDramaSignal && (stats.posts === null || stats.posts > 0) && Boolean((isFollower || stats.mutualCount > 0) && (!Number.isFinite(stats.ratio) || stats.ratio <= 3));
  const ratioTag = Number.isFinite(stats.ratio) ? `${stats.ratio.toFixed(1)}x` : '';
  const datingVerdict = isDatingRed
    ? { label:`Red Flag (${activeProfileIsPrRisk ? 'PR Risk' :`${ratioTag} ratio`})`, cls:'warn', tip: activeProfileIsPrRisk ? 'PR Risk flagged — avoid public chasing' :`High ${ratioTag} one-way ratio`}
    : isDatingGreen
      ? { label:`Green Flag (${stats.mutualCount > 0 ? `${stats.mutualCount}+ mutuals`:'Follows you'}${ratioTag ? `· ${ratioTag}`:''})`, cls:'', tip:'Balanced ratio + mutual/follower connection' }
      : { label:`Mixed (${bioDramaSignal ? 'Bio: Polarizing' : (isReviewGuard ? 'PR Review' : (stats.posts === 0 ? '0 posts' : (ratioTag ? `${ratioTag} · Check DM`:'Check DM')))})`, cls:'', tip:'Moderate/unverified signal — check DM effort before investing' };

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
    dateTagBtn.textContent = curDateTag === 'Green Flag' ? 'Saved: Date' : (curDateTag === 'Pass' ? 'Saved: Pass' : 'Date / Pass');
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
        dateTagBtn.textContent = nextTag === 'Green Flag' ? 'Saved: Date' : 'Saved: Pass';
        showInsightsToast(`Marked @${username} -> ${nextTag}`);
      } catch {}
    });
    subStrip.appendChild(dateTagBtn);

    if (showHighRatioWarn) {
      const warnChip = document.createElement('span');
      warnChip.className = 'ig-insights-substrip-chip warn ig-insights-substrip-warn';
      warnChip.hidden = Boolean(intelCardEl && intelCardEl.isConnected);
      warnChip.textContent = `${stats.ratio.toFixed(1)}x One-Way · Low Follow-Back Odds`;
      warnChip.title = 'High follower-to-following ratio — consider Save instead of public Follow';
      subStrip.appendChild(warnChip);
    }
    if (showMutualChip) {
      const mutChip = document.createElement('span');
      mutChip.className = 'ig-insights-substrip-chip';
      mutChip.textContent = `${stats.mutualCount}+ Mutuals`;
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
  const iceBtn = document.createElement('button');
  iceBtn.type = 'button';
  iceBtn.className = 'ig-insights-pill-btn';
  iceBtn.textContent = 'Icebreaker';
  iceBtn.title = 'Generate a natural story reply opener & copy to clipboard';
  iceBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    iceBtn.textContent = ' ...';
    const ctx = (section.innerText || '').slice(0, 180);
    const replies = await generateOnDeviceReplies(ctx, [
      'Okay wait, where is this spot? Looks unreal',
      'Love the vibe here — how was your day going?',
      'This actually made me smile, good energy',
    ]);
    const pick = replies[Math.floor(Math.random() * replies.length)] || replies[0];
    try { await navigator.clipboard.writeText(pick); } catch {}
    iceBtn.textContent = 'Copied!';
    showInsightsToast(`Copied opener:"${pick}"`);
    setTimeout(() => { iceBtn.textContent = 'Icebreaker'; }, 1800);
  });
  bar.appendChild(iceBtn);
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
          likeBtn.title = contentPrFeed ? `${contentPrFeed.category} — likes are public`: isAiBait ? 'AI Bait Guard — likes are public' : isYogaFitnessBait ? 'PR Watch (low comment depth) — likes are public' :'PR Risk Guard — likes are public';
        }
      } else if (knownPrReviewUsers.has(author)) {
        art.dataset.igInsightsPrReview = '1';
        const likeBtn = art.querySelector(LIKE_SVG_SEL)?.closest('button, div[role="button"]');
        if (likeBtn && !likeBtn.dataset.igInsightsLikeGuard) {
          likeBtn.dataset.igInsightsLikeGuard = '1';
          likeBtn.style.outline = '1.5px solid rgba(245, 158, 11, 0.75)';
          likeBtn.style.borderRadius = '50%';
          likeBtn.title = 'PR Review — following/liking is public';
        }
      }
    }

    if ((isSuggested || followBtn) && followBtn && !art.querySelector('.ig-insights-feed-pr-btn')) {
      const prBtn = document.createElement('button');
      prBtn.type = 'button';
      prBtn.className = 'ig-insights-intel-chip ig-insights-feed-pr-btn';
      prBtn.style.cssText = 'margin-left:6px;padding:2px 7px;font-size:11px;';
      prBtn.textContent = knownPrRiskUsers.has(author) ? 'PR' : knownPrReviewUsers.has(author) ? 'PR Review' :'PR';
      prBtn.title = `Flag @${author} as PR Risk (blocks public likes/follows)`;
      prBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        art.dataset.igInsightsPr = '1';
        knownPrRiskUsers.add(author);
        prBtn.textContent = 'PR';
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
          showInsightsToast(`Flagged @${author} -> PR Risk`);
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
      sBtn.title = `PR Risk suggestion (${contentPrSug?.category || 'Explicit/PR'}) — Follow requires confirmation`;
      card.style.opacity = '0.68';
      bindPrRiskClickGuard(sBtn, 'Following suggested account', sugHandle || 'suggested', true);
      if (cardLink && !card.querySelector('.ig-insights-modal-pill')) {
        const pill = document.createElement('span');
        pill.className = 'ig-insights-modal-pill warn';
        pill.textContent = 'PR';
        cardLink.insertAdjacentElement('afterend', pill);
      }
    } else if (/(?:^|[_.\s])dr[._][a-z]/i.test(sugHandle) || /\bdr\.?\s+[a-z]{2,}/i.test(cardTxt)) {
      if (cardLink && !card.querySelector('.ig-insights-modal-pill')) {
        const pill = document.createElement('span');
        pill.className = 'ig-insights-modal-pill good';
        pill.textContent = 'Doc';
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
    renderHomeLifeTodoWidget();
    showInsightsToast('↺ HUD restored — drawer & balanced view active');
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

const initialSync = syncFromStorage();
if (initialSync && typeof initialSync.then === 'function') {
  initialSync.then(() => {
    if (typeof setTimeout === 'function' && typeof renderLifeGuardOverlays === 'function') setTimeout(renderLifeGuardOverlays, 300);
  });
}

// Quick DM Privacy Blur toggle (Alt+B) on /direct/ pages
document.addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.key.toLowerCase() !== 'b') return;
  if (!window.location.pathname.startsWith('/direct')) return;
  e.preventDefault();
  document.documentElement.classList.toggle('ig-insights-dm-blur');
});

