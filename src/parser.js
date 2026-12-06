/**
 * Multi-platform official Data Export parser and snapshot comparison engine.
 * Supports:
 *  - Instagram (Meta Accounts Center JSON: followers_*.json, following.json, etc.)
 *  - TikTok (Official JSON: user_data_tiktok.json)
 *  - X / Twitter (Official Archive JS/JSON: follower.js, following.js)
 */

export function extractUsernameFromHref(href) {
  if (!href || typeof href !== 'string') return '';
  try {
    const url = new URL(href);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    if (parts[0] === '_u' && parts[1]) return parts[1];
    return parts[0];
  } catch {
    return '';
  }
}

export function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;

  const sld = Array.isArray(entry.string_list_data) && entry.string_list_data[0]
    ? entry.string_list_data[0]
    : {};

  const rawHref = typeof sld.href === 'string' ? sld.href : '';
  const rawName =
    (typeof sld.value === 'string' && sld.value.trim()) ||
    (typeof entry.title === 'string' && entry.title.trim()) ||
    extractUsernameFromHref(rawHref);

  const username = rawName.replace(/^@/, '').trim().toLowerCase();
  if (!username) return null;

  const timestamp = typeof sld.timestamp === 'number' && Number.isFinite(sld.timestamp)
    ? sld.timestamp
    : 0;

  const href = rawHref && rawHref.startsWith('http')
    ? rawHref.replace('/_u/', '/')
    : `https://www.instagram.com/${encodeURIComponent(username)}/`;

  return { username, href, timestamp };
}

function parseEntryList(entries) {
  if (!Array.isArray(entries)) return [];
  const map = new Map();
  for (const raw of entries) {
    const item = normalizeEntry(raw);
    if (!item) continue;
    const existing = map.get(item.username);
    if (!existing || item.timestamp > existing.timestamp) {
      map.set(item.username, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.timestamp - a.timestamp) || a.username.localeCompare(b.username));
}

function parseTikTokDate(dateStr) {
  if (!dateStr) return 0;
  const ms = Date.parse(dateStr);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function parseTikTokList(list) {
  if (!Array.isArray(list)) return [];
  const map = new Map();
  for (const item of list) {
    const rawName = item?.UserName || item?.Username || item?.username || '';
    const username = String(rawName).replace(/^@/, '').trim().toLowerCase();
    if (!username) continue;
    const timestamp = parseTikTokDate(item?.Date || item?.date);
    const href = `https://www.tiktok.com/@${encodeURIComponent(username)}`;
    const existing = map.get(username);
    if (!existing || timestamp > existing.timestamp) {
      map.set(username, { username, href, timestamp });
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.timestamp - a.timestamp) || a.username.localeCompare(b.username));
}

function parseXArchiveArray(text, kind) {
  // X archive files look like: window.YTD.follower.part0 = [ { "follower": { "accountId": "123", "userLink": "..." } } ]
  const cleaned = text.replace(/^\s*window\.YTD\.[a-zA-Z0-9_.]+\s*=\s*/, '').trim();
  const arr = JSON.parse(cleaned);
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const row of arr) {
    const obj = row?.[kind] || row;
    const accountId = String(obj?.accountId || '').trim();
    if (!accountId) continue;
    const href = obj?.userLink || `https://x.com/i/user/${encodeURIComponent(accountId)}`;
    out.push({
      username: `id_${accountId}`,
      href,
      timestamp: 0,
    });
  }
  return out;
}

function parseInstagramHtmlEntries(htmlText) {
  const entries = [];
  const hrefRegex = /href=["'](https?:\/\/(?:www\.)?instagram\.com\/(?:_u\/)?([^"'/?#]+)\/?)["'][^>]*>[^<]*<\/a>(?:\s*<\/div>\s*<div[^>]*>\s*([^<]+?)\s*<\/div>)?/gi;
  let match;
  while ((match = hrefRegex.exec(htmlText)) !== null) {
    const href = match[1];
    const username = decodeURIComponent(match[2] || '').trim().toLowerCase();
    if (!username || ['_u', 'explore', 'reels', 'accounts', 'direct'].includes(username)) continue;
    let timestamp = 0;
    if (match[3]) {
      const parsedMs = Date.parse(match[3].trim());
      if (Number.isFinite(parsedMs)) {
        timestamp = Math.floor(parsedMs / 1000);
      }
    }
    entries.push({
      string_list_data: [{ href, value: username, timestamp }],
    });
  }
  return entries;
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseLinkedInConnectionsCsv(csvText) {
  const lines = String(csvText || '').split(/\r?\n/).filter((l) => l.trim());
  const headerIdx = lines.findIndex((l) => /first name/i.test(l) && /last name/i.test(l));
  if (headerIdx === -1) return [];
  const headers = splitCsvLine(lines[headerIdx]).map((h) => h.toLowerCase());
  const fnIdx = headers.findIndex((h) => h.includes('first name'));
  const lnIdx = headers.findIndex((h) => h.includes('last name'));
  const urlIdx = headers.findIndex((h) => h === 'url' || h.includes('profile'));
  const dateIdx = headers.findIndex((h) => h.includes('connected on'));
  const out = [];
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const url = urlIdx >= 0 ? cols[urlIdx] || '' : '';
    const fullName = [fnIdx >= 0 ? cols[fnIdx] : '', lnIdx >= 0 ? cols[lnIdx] : ''].filter(Boolean).join(' ').trim();
    const slugMatch = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
    const username = (slugMatch ? slugMatch[1] : fullName.toLowerCase().replace(/[^a-z0-9]+/g, '_')).replace(/^_+|_+$/g, '');
    if (!username) continue;
    const ms = dateIdx >= 0 && cols[dateIdx] ? Date.parse(cols[dateIdx]) : NaN;
    out.push({
      username,
      href: url.startsWith('http') ? url : `https://www.linkedin.com/in/${encodeURIComponent(username)}/`,
      timestamp: Number.isFinite(ms) ? Math.floor(ms / 1000) : 0,
    });
  }
  return out;
}

function parseYouTubeSubscriptionsCsv(csvText) {
  const lines = String(csvText || '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const urlIdx = headers.findIndex((h) => h.includes('channel url') || h === 'url');
  const titleIdx = headers.findIndex((h) => h.includes('channel title') || h.includes('title'));
  const idIdx = headers.findIndex((h) => h.includes('channel id'));
  if (urlIdx === -1 && titleIdx === -1 && idIdx === -1) return [];
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const rawTitle = (titleIdx >= 0 ? cols[titleIdx] : '') || (idIdx >= 0 ? cols[idIdx] : '');
    const rawUrl = urlIdx >= 0 ? cols[urlIdx] : '';
    const username = String(rawTitle || '').trim().toLowerCase().replace(/\s+/g, '_').replace(/^@/, '');
    if (!username) continue;
    out.push({
      username,
      href: rawUrl.startsWith('http') ? rawUrl : `https://www.youtube.com/channel/${encodeURIComponent(cols[idIdx] || username)}`,
      timestamp: 0,
    });
  }
  return out;
}

/**
 * Parse official export files from Instagram (JSON/HTML), TikTok, X, LinkedIn CSV, YouTube Takeout CSV, or Threads.
 * @param {Array<{ name: string, text: string }>} files
 */
export function parseInstagramExportFiles(files) {
  const followerEntries = [];
  const followingEntries = [];
  const unfollowedEntries = [];
  const pendingEntries = [];
  const tiktokFollowers = [];
  const tiktokFollowing = [];
  const xFollowers = [];
  const xFollowing = [];
  const linkedinConnections = [];
  const youtubeSubscriptions = [];
  const likedMap = new Map();
  const matchedFiles = [];
  let isThreadsExport = false;

  for (const file of files) {
    const lowerFull = file.name.toLowerCase();
    const baseName = lowerFull.split('/').pop();
    if (lowerFull.includes('threads')) isThreadsExport = true;

    // LinkedIn & YouTube CSV exports
    if (baseName.endsWith('.csv')) {
      if (baseName === 'connections.csv' || (/first name/i.test(file.text.slice(0, 300)) && /connected on/i.test(file.text.slice(0, 300)))) {
        const parsedLi = parseLinkedInConnectionsCsv(file.text);
        if (parsedLi.length > 0) {
          linkedinConnections.push(...parsedLi);
          matchedFiles.push(file.name);
        }
      } else if (baseName === 'subscriptions.csv' || /channel id/i.test(file.text.slice(0, 200))) {
        const parsedYt = parseYouTubeSubscriptionsCsv(file.text);
        if (parsedYt.length > 0) {
          youtubeSubscriptions.push(...parsedYt);
          matchedFiles.push(file.name);
        }
      }
      continue;
    }

    // X (Twitter) JS/JSON archive
    if (/^follower(_part\d+)?\.js(on)?$/.test(baseName)) {
      try {
        xFollowers.push(...parseXArchiveArray(file.text, 'follower'));
        matchedFiles.push(file.name);
      } catch {
        // ignore invalid
      }
      continue;
    }
    if (/^following(_part\d+)?\.js(on)?$/.test(baseName) && file.text.includes('window.YTD.following')) {
      try {
        xFollowing.push(...parseXArchiveArray(file.text, 'following'));
        matchedFiles.push(file.name);
      } catch {
        // ignore invalid
      }
      continue;
    }

    // Instagram official HTML exports (Meta default format when JSON wasn't selected)
    if (baseName.endsWith('.html')) {
      if (/^followers(_\d+)?\.html$/.test(baseName)) {
        followerEntries.push(...parseInstagramHtmlEntries(file.text));
        matchedFiles.push(file.name);
      } else if (/^following(_\d+)?\.html$/.test(baseName)) {
        followingEntries.push(...parseInstagramHtmlEntries(file.text));
        matchedFiles.push(file.name);
      } else if (/^recently_unfollowed_(accounts|profiles)\.html$/.test(baseName)) {
        unfollowedEntries.push(...parseInstagramHtmlEntries(file.text));
        matchedFiles.push(file.name);
      } else if (baseName === 'pending_follow_requests.html') {
        pendingEntries.push(...parseInstagramHtmlEntries(file.text));
        matchedFiles.push(file.name);
      }
      continue;
    }

    if (!baseName.endsWith('.json')) continue;

    let data;
    try {
      data = JSON.parse(file.text);
    } catch {
      continue;
    }

    // TikTok official user_data_tiktok.json
    const ttActivity = data?.Activity || data?.['Your Activity'];
    if (ttActivity && (ttActivity['Follower List'] || ttActivity['Following List'])) {
      const fans = ttActivity['Follower List']?.FansList || [];
      const following = ttActivity['Following List']?.Following || [];
      tiktokFollowers.push(...parseTikTokList(fans));
      tiktokFollowing.push(...parseTikTokList(following));
      matchedFiles.push(file.name);
      continue;
    }

    // Instagram official JSON files
    if (/^followers(_\d+)?\.json$/.test(baseName)) {
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.relationships_followers)
          ? data.relationships_followers
          : [];
      followerEntries.push(...list);
      matchedFiles.push(file.name);
    } else if (/^following(_\d+)?\.json$/.test(baseName)) {
      const list = Array.isArray(data?.relationships_following)
        ? data.relationships_following
        : Array.isArray(data)
          ? data
          : [];
      followingEntries.push(...list);
      matchedFiles.push(file.name);
    } else if (baseName === 'recently_unfollowed_accounts.json' || baseName === 'recently_unfollowed_profiles.json') {
      const list = Array.isArray(data?.relationships_unfollowed_users)
        ? data.relationships_unfollowed_users
        : Array.isArray(data)
          ? data
          : [];
      unfollowedEntries.push(...list);
      matchedFiles.push(file.name);
    } else if (baseName === 'pending_follow_requests.json') {
      const list = Array.isArray(data?.relationships_follow_requests_sent)
        ? data.relationships_follow_requests_sent
        : Array.isArray(data)
          ? data
          : [];
      pendingEntries.push(...list);
      matchedFiles.push(file.name);
    } else if (baseName === 'liked_posts.json') {
      const list = Array.isArray(data?.likes_media_likes) ? data.likes_media_likes : [];
      for (const item of list) {
        const u = String(item?.title || '').replace(/^@/, '').trim().toLowerCase();
        if (!u) continue;
        likedMap.set(u, (likedMap.get(u) || 0) + 1);
      }
      matchedFiles.push(file.name);
    }
  }

  if (linkedinConnections.length > 0) {
    return {
      platform: 'linkedin',
      followers: linkedinConnections,
      following: linkedinConnections,
      recentlyUnfollowed: [],
      pendingRequests: [],
      matchedFiles,
    };
  }

  if (youtubeSubscriptions.length > 0) {
    return {
      platform: 'youtube',
      followers: [],
      following: youtubeSubscriptions,
      recentlyUnfollowed: [],
      pendingRequests: [],
      matchedFiles,
    };
  }

  if (tiktokFollowers.length > 0 || tiktokFollowing.length > 0) {
    return {
      platform: 'tiktok',
      followers: tiktokFollowers,
      following: tiktokFollowing,
      recentlyUnfollowed: [],
      pendingRequests: [],
      matchedFiles,
    };
  }

  if (xFollowers.length > 0 || xFollowing.length > 0) {
    return {
      platform: 'x',
      followers: xFollowers,
      following: xFollowing,
      recentlyUnfollowed: [],
      pendingRequests: [],
      matchedFiles,
    };
  }

  const topEngaged = Array.from(likedMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 100)
    .map(([username, likes]) => ({
      username,
      href: `https://www.${isThreadsExport ? 'threads.net/@' : 'instagram.com/'}${encodeURIComponent(username)}${isThreadsExport ? '' : '/'}`,
      timestamp: likes,
    }));

  return {
    platform: isThreadsExport ? 'threads' : 'instagram',
    followers: parseEntryList(followerEntries),
    following: parseEntryList(followingEntries),
    recentlyUnfollowed: parseEntryList(unfollowedEntries),
    pendingRequests: parseEntryList(pendingEntries),
    topEngaged,
    matchedFiles,
  };
}

export function computeAnalysis(currentSnapshot, previousSnapshot = null, whitelist = [], tagsMap = {}) {
  if (!currentSnapshot) {
    return {
      notFollowingBack: [],
      fans: [],
      mutuals: [],
      unfollowedSinceLast: [],
      newFollowersSinceLast: [],
      recentlyUnfollowed: [],
      pendingRequests: [],
      stalePendingRequests: [],
      topEngaged: [],
      warmCollabs: [],
      followBackRatio: 0,
      whitelistedCount: 0,
    };
  }

  const whitelistSet = new Set((whitelist || []).map((u) => u.toLowerCase()));
  const followerMap = new Map((currentSnapshot.followers || []).map((u) => [u.username, u]));
  const followingMap = new Map((currentSnapshot.following || []).map((u) => [u.username, u]));

  const notFollowingBack = [];
  const mutuals = [];
  let whitelistedCount = 0;

  for (const user of currentSnapshot.following || []) {
    if (followerMap.has(user.username)) {
      mutuals.push(user);
    } else if (whitelistSet.has(user.username)) {
      whitelistedCount += 1;
    } else {
      notFollowingBack.push(user);
    }
  }

  const fans = [];
  for (const user of currentSnapshot.followers || []) {
    if (!followingMap.has(user.username)) {
      fans.push(user);
    }
  }

  let unfollowedSinceLast = [];
  let newFollowersSinceLast = [];

  if (previousSnapshot) {
    const prevFollowers = previousSnapshot.followers || [];
    const prevFollowerMap = new Map(prevFollowers.map((u) => [u.username, u]));

    unfollowedSinceLast = prevFollowers.filter((u) => !followerMap.has(u.username));
    newFollowersSinceLast = (currentSnapshot.followers || []).filter((u) => !prevFollowerMap.has(u.username));
  }

  const thirtyDaysAgoSec = Math.floor(Date.now() / 1000) - 30 * 86400;
  const pendingRequests = currentSnapshot.pendingRequests || [];
  const stalePendingRequests = pendingRequests.filter((u) => u.timestamp > 0 && u.timestamp < thirtyDaysAgoSec);
  const totalFollowing = (currentSnapshot.following || []).length;
  const followBackRatio = totalFollowing > 0 ? Math.round((mutuals.length / totalFollowing) * 100) : 0;

  const engagedSet = new Map((currentSnapshot.topEngaged || []).map((u) => [u.username, u.timestamp]));
  const warmCollabs = mutuals
    .filter((u) => engagedSet.has(u.username) || ['Client', 'Keep'].includes(tagsMap?.[u.username] || ''))
    .sort((a, b) => (engagedSet.get(b.username) || 0) - (engagedSet.get(a.username) || 0));

  return {
    notFollowingBack,
    fans,
    mutuals,
    unfollowedSinceLast,
    newFollowersSinceLast,
    recentlyUnfollowed: currentSnapshot.recentlyUnfollowed || [],
    pendingRequests,
    stalePendingRequests,
    topEngaged: currentSnapshot.topEngaged || [],
    warmCollabs,
    followBackRatio,
    whitelistedCount,
  };
}

export function toCsv(rows) {
  const escape = (val) => {
    const str = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const hasMeta = rows.some((r) => r.tag || r.followReason || r.lastDmAt || r.note);
  const header = (hasMeta
    ? ['username', 'profile_url', 'timestamp_iso', 'tag', 'follow_reason', 'last_dm_iso', 'note']
    : ['username', 'profile_url', 'timestamp_iso']
  ).join(',');
  const lines = rows.map((r) => {
    const iso = r.timestamp ? new Date(r.timestamp * 1000).toISOString() : '';
    const base = [escape(r.username), escape(r.href), escape(iso)];
    if (hasMeta) {
      const dmIso = r.lastDmAt ? new Date(r.lastDmAt).toISOString() : '';
      base.push(escape(r.tag || ''), escape(r.followReason || ''), escape(dmIso), escape(r.note || ''));
    }
    return base.join(',');
  });
  return [header, ...lines].join('\n');
}
