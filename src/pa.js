/**
 * Personal PA (Personal Assistant) Engine for PR Maintenance & Popularity Growth.
 * 100% local & policy-compliant: analyzes official export snapshots, live passive
 * DOM observations (ownMonitor, profileHistory, lastPostInfo), and creator toolkit state.
 */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function getLocalDateKey(now = Date.now()) {
  const d = new Date(now);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computePeakAudienceWindow(account = {}, currentSnapshot = null, now = Date.now()) {
  const buckets = new Map();
  let totalWeight = 0;
  let rawCount = 0;
  const addTs = (ms, baseWeight = 1) => {
    if (!ms || !Number.isFinite(ms)) return;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return;
    const ageDays = Math.max(0, (now - ms) / 86400000);
    const decay = Math.pow(0.5, ageDays / 30);
    const w = baseWeight * decay;
    const h = d.getHours();
    const slot = h < 6 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
    const key = `${DAYS[d.getDay()]} ${slot}`;
    buckets.set(key, (buckets.get(key) || 0) + w);
    totalWeight += w;
    rawCount += 1;
  };
  for (const u of currentSnapshot?.followers || []) {
    if (u.timestamp > 0) addTs(u.timestamp * 1000, 1);
  }
  for (const ts of Object.values(account?.lastInteractionAt || {})) {
    addTs(ts, 3);
  }
  const ranked = Array.from(buckets.entries())
    .map(([win, w]) => [win, Number(w.toFixed(2))])
    .sort((a, b) => b[1] - a[1]);
  if (!ranked[0]) return null;
  const confidence = totalWeight >= 30 ? 'High' : totalWeight >= 10 ? 'Medium' : 'Low';
  return { window: ranked[0][0], count: ranked[0][1], rawCount, confidence, top3: ranked.slice(0, 3) };
}

export function computeDeadWeightBreakdown(username, ctx = {}, now = Date.now()) {
  if (ctx.account?.whitelist?.includes(username)) {
    return { score: 0, reasons: ['Whitelisted'] };
  }
  let score = 0;
  const reasons = [];
  const hist = ctx.profileHistory?.[username] || {};

  if (!ctx.followerSet?.has(username)) {
    const fAt = ctx.account?.followedAt?.[username];
    if (fAt) {
      const days = Math.max(0, (now - fAt) / 86400000);
      const scaled = days < 2 ? 0 : Math.min(35, Math.round((days / 14) * 35));
      score += scaled;
      if (scaled > 0) reasons.push(`No follow-back (${Math.floor(days)}d)`);
    } else {
      score += 35;
      reasons.push('No follow-back');
    }
  }
  if (!ctx.engagedSet?.has(username)) {
    score += 20;
  }
  const hasAnyInteraction = Boolean(
    ctx.account?.lastDmAt?.[username]
    || ctx.account?.lastInteractionAt?.[username]
    || ctx.account?.followReasons?.[username]
  );
  if (!hasAnyInteraction) {
    score += 20;
    reasons.push('0 DMs');
  }
  if (ctx.prSet?.has(username) || hist?.isPrRisk) {
    score += 25;
    reasons.push('PR Risk');
  }
  if ((ctx.churnCount || 0) >= 2) {
    score += 20;
    reasons.push(`Serial churner (${ctx.churnCount}x)`);
  }
  const isGhost = (hist?.following >= 3000 && (hist?.followers ?? 0) < 200)
    || (hist?.hasMutuals === false && hist?.isPrivate === true);
  if (isGhost) {
    score += 10;
    reasons.push('0 mutuals / ghost ratio');
  }

  const highAuthority = Boolean(hist?.isVerified)
    || (hist?.followers && hist?.following && (hist.followers / Math.max(1, hist.following)) >= 10);
  if (highAuthority) {
    const extra = (ctx.verifiedKeepCount || 0) >= 3 && hist?.isVerified ? 15 : 0;
    score -= (25 + extra);
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: reasons.slice(0, 3),
  };
}

export function computeDeadWeightScore(username, ctx = {}, now = Date.now()) {
  return computeDeadWeightBreakdown(username, ctx, now).score;
}

export function analyzeCaptionForPa(text = '') {
  const str = String(text || '');
  if (!str.trim()) return { issues: [], clean: true };
  const tags = str.match(/#[\w\u00C0-\u024F]+/g) || [];
  const seen = new Set();
  const dupes = new Set();
  for (const t of tags) {
    const low = t.toLowerCase();
    if (seen.has(low)) dupes.add(low);
    else seen.add(low);
  }
  const issues = [];
  if (str.length > 2200) issues.push(`Caption over 2,200 char limit (+${str.length - 2200})`);
  if (tags.length > 30) issues.push(`Too many hashtags (${tags.length}/30)`);
  if (dupes.size > 0) issues.push(`Duplicate hashtags: ${Array.from(dupes).slice(0, 3).join(', ')}`);
  if (str.length > 900 && !str.includes('\n\n')) issues.push('Law 4 (Say Less): Break dense text into crisp lines');
  return { issues, clean: issues.length === 0 };
}

export function computeCraftImpactScore(account = {}, state = {}, ownMonitor = null) {
  const weeklyDone = (state?.weeklyPlan || []).filter((w) => w.done).length;
  const weeklyTotal = Math.max(1, (state?.weeklyPlan || []).length);
  const workShipped = Array.isArray(account?.proofOfWorkLog) ? account.proofOfWorkLog.length : 0;
  const streak = Number(account?.lifeHabits?.streak) || 0;
  const commentDepth = Number(ownMonitor?.commentDepth) || 0;
  const er = Number(ownMonitor?.engagementRate) || 0;
  const coreFans = Object.values(account?.tags || {}).filter((t) => t === 'Core Fan').length;

  const depthPts = commentDepth > 0 ? Math.min(28, commentDepth * 9) : Math.min(16, er * 4);
  const workPts = Math.min(26, workShipped * 3 + Math.round((weeklyDone / weeklyTotal) * 14));
  const consistencyPts = Math.min(20, streak * 3 + (workShipped > 0 ? 4 : 0));
  const peerPts = Math.min(16, Math.round(Math.log2(coreFans + 1) * 4));
  return Math.max(5, Math.min(99, Math.round(10 + depthPts + workPts + consistencyPts + peerPts)));
}

export function detectEmptyReach(metrics = {}) {
  const followers = Number(metrics.followers) || 0;
  const er = Number(metrics.er) || 0;
  const medianEr = Number(metrics.medianEr) || er;
  const commentDepth = Number(metrics.commentDepth) || 0;
  const reasons = [];
  if (followers >= 10000 && commentDepth > 0 && commentDepth < 0.5) {
    reasons.push('High follower count with shallow comment depth (<0.5%)');
  }
  if (medianEr > 0 && er > medianEr * 2.2) {
    reasons.push('Spike-driven ER (one viral outlier masks weak baseline)');
  }
  return {
    isEmptyReach: reasons.length > 0,
    reasons,
    verdict: reasons.length > 0
      ? 'Vanity Reach Alert — fame comes from consistent craft, not passive follower count'
      : 'Grounded Reach — engagement aligns with real work',
  };
}

export function evaluate48LawsStrategy(account = {}, state = {}, ctx = {}) {
  const caption = String(state?.captionDraft || '');
  const prRisks = Number(ctx.prRiskCount) || 0;
  const offHours = Number(ctx.offHoursCount) || 0;
  const todayKey = getLocalDateKey(ctx.now || Date.now());
  const todayWorks = (account?.proofOfWorkLog || []).filter((w) => getLocalDateKey(w.at) === todayKey).length;
  return [
    {
      law: 'Law 4 · Say Less Than Necessary',
      status: caption.length > 900 && !caption.includes('\n\n') ? 'warn' : 'ok',
      advice: caption.length > 900 && !caption.includes('\n\n')
        ? 'Trim your draft—concise clarity commands more authority than over-explaining.'
        : 'Keep captions crisp, intentional, and free of defensive disclaimers.',
    },
    {
      law: 'Law 5 · Guard Your Reputation',
      status: prRisks > 0 || offHours > 0 ? 'warn' : 'ok',
      advice: prRisks > 0
        ? `Clear ${prRisks} PR-risk association(s) immediately; reputation is your primary moat.`
        : 'Public associations and like-history are clean.',
    },
    {
      law: 'Law 9 · Win Through Actions, Never Argument',
      status: 'ok',
      advice: 'Never debate critics in comment threads—answer by shipping undeniable work.',
    },
    {
      law: 'Law 16 · Use Absence to Increase Respect',
      status: todayWorks > 2 ? 'warn' : 'ok',
      advice: todayWorks > 2
        ? 'Avoid flooding feeds—scarcity and high craft make every release an event.'
        : 'Publish only worthy work; protect deep offline focus.',
    },
  ];
}

export function computeNeverMissTwiceStatus(lifeHabits = {}, now = Date.now()) {
  const todayKey = getLocalDateKey(now);
  const yesterdayKey = getLocalDateKey(now - 86400000);
  const twoDaysAgoKey = getLocalDateKey(now - 2 * 86400000);
  const completedToday = lifeHabits?.date === todayKey && Array.isArray(lifeHabits.completed) ? lifeHabits.completed.length : 0;
  const last = lifeHabits?.lastCompletedDate || '';

  if (completedToday >= 6 || last === todayKey) {
    return { status: 'on_track', badge: '✓ Chain Intact', message: 'Today locked in — keep the chain unbroken.', missedDays: 0 };
  }
  if (last === yesterdayKey) {
    return { status: 'due_today', badge: '🔥 Protect Streak', message: 'Yesterday done — finish today’s habits to extend your streak.', missedDays: 0 };
  }
  if (last === twoDaysAgoKey) {
    return { status: 'never_miss_twice', badge: '⚡ Never Miss Twice', message: 'Missed 1 day — Atomic Habits rule: never miss twice! Reclaim momentum today.', missedDays: 1 };
  }
  return { status: 'fresh_start', badge: '🌱 2-Min Start', message: 'Begin with one 2-minute Clean · Fit · Craft habit today.', missedDays: last ? 2 : 0 };
}

export function computeDichotomyOfControl(brief = {}, account = {}) {
  const shipped = Array.isArray(account?.proofOfWorkLog) ? account.proofOfWorkLog.length : 0;
  return {
    inYourControl: [
      `Daily Craft & Proof of Work (${shipped} shipped)`,
      `PR Hygiene & Following Quality (Score ${brief?.prScore ?? 0}/100)`,
      'Clean · Fit · Socially Active daily habits',
      'Calm, concise communication (Law 4 & Law 9)',
    ],
    outsideYourControl: [
      'Algorithmic reach spikes & Explore placement',
      'Day-to-day unfollow noise (use Weekly Unfollow Veil)',
      'Passive follower count fluctuations',
    ],
  };
}

export function computeQuadrantTwoPriorities(account = {}, state = {}) {
  const items = [];
  const nextSlot = (state?.weeklyPlan || []).find((w) => !w.done);
  if (nextSlot) {
    items.push({ title: `Ship Quadrant II Craft: ${nextSlot.day} — ${nextSlot.topic}`, reason: 'High-leverage creation compounds long-term authority.' });
  } else {
    items.push({ title: 'Ship 1 evergreen Proof-of-Work asset (guide, reel, or project)', reason: 'Compounding work outlasts daily feed noise.' });
  }
  const coreFans = Object.values(account?.tags || {}).filter((t) => t === 'Core Fan').length;
  items.push({
    title: coreFans > 0 ? `Nurture ${Math.min(5, coreFans)} Core Fan peer relationships` : 'Tag 3 respected peers as Core Fans & leave thoughtful notes',
    reason: 'Real-world social capital beats passive follower volume.',
  });
  items.push({
    title: 'Protect 45m offline health & deep focus block before opening feeds',
    reason: 'Clean physique and clear mind fuel sharper creative output.',
  });
  return items.slice(0, 3);
}

export function computePersonalPaBrief(account = {}, state = {}, profileCache = {}, now = Date.now()) {
  const snaps = Array.isArray(account?.snapshots)
    ? [...account.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    : [];
  const current = snaps[0] || null;
  const previous = snaps[1] || null;

  const mergedHist = { ...(profileCache?.profileHistory || {}), ...(account?.profileHistory || {}) };
  const doneSet = new Set(account?.doneUnfollowed || []);
  const wlSet = new Set(account?.whitelist || []);
  const followerSet = new Set((current?.followers || []).map((u) => u.username));
  const followingList = current?.following || [];
  const followerList = current?.followers || [];

  const ownMonitor = account?.ownMonitor || null;
  const followersCount = ownMonitor?.followers ?? followerList.length;
  const followingCount = ownMonitor?.following ?? followingList.length;
  const curRatio = followingCount > 0 ? followersCount / followingCount : (followersCount > 0 ? followersCount : 1);

  const notFollowingBack = followingList.filter((u) => !followerSet.has(u.username) && !wlSet.has(u.username) && !doneSet.has(u.username));
  const fans = followerList.filter((u) => !followingList.some((fg) => fg.username === u.username));

  // PR Risk accounts currently in Following or flagged
  const prRiskSet = new Set();
  for (const [u, ts] of Object.entries(account?.prFlags || {})) {
    if (ts && !wlSet.has(u) && !doneSet.has(u)) prRiskSet.add(u);
  }
  for (const [u, ts] of Object.entries(account?.prAutoFlags || {})) {
    if (ts && !wlSet.has(u) && !doneSet.has(u)) prRiskSet.add(u);
  }
  for (const u of followingList) {
    if (wlSet.has(u.username) || doneSet.has(u.username)) continue;
    const h = mergedHist[u.username];
    if (h?.isPrRisk || account?.tags?.[u.username] === 'PR Risk') {
      prRiskSet.add(u.username);
    }
  }

  const offHoursCount = Object.entries(account?.offHoursFollows || {}).filter(([u, ts]) => ts && !doneSet.has(u)).length;
  const overdue7dCount = Object.entries(account?.followedAt || {})
    .filter(([u, ts]) => ts && (now - ts >= 7 * 86400000) && !followerSet.has(u) && !wlSet.has(u) && !doneSet.has(u))
    .length;
  const coldOneWayCount = notFollowingBack.filter((u) => !account?.lastDmAt?.[u.username] && !account?.followReasons?.[u.username]).length;
  const captionCheck = analyzeCaptionForPa(state?.captionDraft || '');

  // PR Reputation Score (0-100)
  const docBoost = Object.keys(account?.verifiedDocs || {}).length * 2 + doneSet.size * 0.5;
  const ratioPts = Math.min(18, curRatio * 12);
  const mutualsCount = followerList.filter((u) => followingList.some((fg) => fg.username === u.username)).length;
  const followBackPct = followingList.length > 0 ? Math.round((mutualsCount / followingList.length) * 100) : 0;
  const fbPts = Math.min(20, followBackPct * 0.25);
  const prPenalty = Math.min(38, prRiskSet.size * 5) + Math.min(12, offHoursCount * 2) + (captionCheck.clean ? 0 : 4);
  const prScore = Math.max(5, Math.min(99, Math.round(58 + fbPts + ratioPts + Math.min(10, docBoost) - prPenalty)));

  // Popularity & Growth Score (0-100)
  const todayKey = getLocalDateKey(now);
  const todayActions = Number(state?.activityLog?.[todayKey]) || 0;
  const weeklyDone = (state?.weeklyPlan || []).filter((w) => w.done).length;
  const weeklyTotal = (state?.weeklyPlan || []).length;
  const erVal = ownMonitor?.engagementRate ?? null;
  const erPts = erVal !== null ? Math.min(25, erVal * 5) : 10;
  const fanPts = fans.length > 0 ? Math.min(15, Math.round(Math.log2(fans.length + 1) * 3)) : 0;
  const cadencePts = Math.min(15, (todayActions > 0 ? 6 : 0) + (weeklyTotal > 0 ? Math.round((weeklyDone / weeklyTotal) * 9) : 5));
  const prevFollowers = (previous?.followers || []).length;
  const netGrowth = previous ? followerList.length - prevFollowers : 0;
  const daysBetween = previous && current?.createdAt && previous?.createdAt
    ? Math.max(1, (current.createdAt - previous.createdAt) / 86400000)
    : 7;
  const dailyVelocityPct = previous ? (netGrowth / Math.max(100, prevFollowers)) * 100 / daysBetween : 0;
  const momentumPts = previous
    ? (dailyVelocityPct > 0 ? Math.min(12, Math.round(dailyVelocityPct * 40)) : dailyVelocityPct < 0 ? -5 : 4)
    : 4;
  const popularityScore = Math.max(5, Math.min(99, Math.round(35 + erPts + fanPts + cadencePts + momentumPts + Math.min(10, curRatio * 4))));

  const cutBatch = Math.min(25, prRiskSet.size + coldOneWayCount);
  const projectedRatio = followingCount > cutBatch ? Number((followersCount / Math.max(1, followingCount - cutBatch)).toFixed(2)) : Number(curRatio.toFixed(2));
  const peakWindow = computePeakAudienceWindow(account, current, now);

  const prSuggestions = [];
  const growthSuggestions = [];

  if (prRiskSet.size > 0) {
    prSuggestions.push({
      id: 'pr_risk_cleanup',
      category: 'pr',
      priority: 'High',
      title: `Remove ${prRiskSet.size} PR-Risk account${prRiskSet.size > 1 ? 's' : ''} from Following`,
      detail: 'Publicly following high-risk/off-brand accounts lowers brand trust and public perception.',
      impact: '+PR Score · Cleaner public profile',
      route: '#/dashboard',
      tab: 'prAudit',
      ctaLabel: 'Review PR Audit →',
    });
  }

  if (offHoursCount > 0) {
    prSuggestions.push({
      id: 'off_hours_review',
      category: 'pr',
      priority: 'Medium',
      title: `Audit ${offHoursCount} off-hours impulse follow${offHoursCount > 1 ? 's' : ''}`,
      detail: 'Late-night cold follows with 0 mutuals often become silent one-way clutter.',
      impact: 'Tighter social circle',
      route: '#/dashboard',
      tab: 'offHoursReview',
      ctaLabel: 'Review Off-Hours →',
    });
  }

  if (overdue7dCount > 0 || coldOneWayCount >= 5) {
    const targetCount = overdue7dCount > 0 ? overdue7dCount : Math.min(25, coldOneWayCount);
    prSuggestions.push({
      id: 'ratio_hygiene',
      category: 'pr',
      priority: overdue7dCount > 0 ? 'High' : 'Medium',
      title: `Prune ${targetCount} silent one-way follow${targetCount > 1 ? 's' : ''} (0 DMs)`,
      detail: `Lifts your follower ratio from ${curRatio.toFixed(2)}x to ~${projectedRatio.toFixed(2)}x at a policy-safe manual pace.`,
      impact: `${curRatio.toFixed(2)}x → ${projectedRatio.toFixed(2)}x ratio`,
      route: '#/dashboard',
      tab: 'cleanupQueue',
      ctaLabel: 'Open Cleanup Queue →',
    });
  }

  if (!captionCheck.clean) {
    prSuggestions.push({
      id: 'caption_hygiene',
      category: 'pr',
      priority: 'Medium',
      title: 'Fix pre-publish caption hygiene issues',
      detail: captionCheck.issues.join(' · '),
      impact: 'Avoid spammy/truncated posts',
      route: '#/toolkit',
      ctaLabel: 'Fix in Toolkit →',
    });
  }

  if (ownMonitor && ownMonitor.pinnedCount !== undefined && ownMonitor.pinnedCount < 3) {
    prSuggestions.push({
      id: 'pin_pillars',
      category: 'pr',
      priority: 'Tip',
      title: `Pin ${3 - ownMonitor.pinnedCount} more authority post${3 - ownMonitor.pinnedCount > 1 ? 's' : ''} (${ownMonitor.pinnedCount}/3)`,
      detail: 'Your top 3 pinned posts act as your instant PR billboard for visitors and brands.',
      impact: 'Stronger first impression',
      route: 'https://www.instagram.com/',
      external: true,
      ctaLabel: 'Open Instagram ↗',
    });
  }

  if (prSuggestions.length === 0) {
    prSuggestions.push({
      id: 'pr_clean',
      category: 'pr',
      priority: 'Tip',
      title: 'PR hygiene is in great shape — run a quick live check',
      detail: 'Visit Notifications or your own profile on instagram.com to keep live monitoring fresh.',
      impact: 'Stay ahead of unfollows',
      route: 'https://www.instagram.com/notifications/?ig_live_check=1',
      external: true,
      ctaLabel: 'Check Live on IG ↗',
    });
  }

  // Growth / Popularity Suggestions
  const dueFollowUps = Object.entries(account?.followUps || {}).filter(([, ts]) => ts && ts <= now).length;
  const recentBacks = (account?.recentFollowBacks || []).filter((r) => now - r.at <= 14 * 86400000).length;
  if (dueFollowUps > 0 || recentBacks > 0) {
    growthSuggestions.push({
      id: 'engage_warm',
      category: 'growth',
      priority: 'High',
      title: `Reply to ${recentBacks} new follow-back${recentBacks === 1 ? '' : 's'} & ${dueFollowUps} due follow-up${dueFollowUps === 1 ? '' : 's'}`,
      detail: 'Early DM replies and comment threads within 24h boost story views and feed ranking.',
      impact: 'Higher story & Reel reach',
      route: '#/dashboard',
      tab: 'newFollowersSinceLast',
      ctaLabel: 'View New Followers →',
    });
  }

  if (todayActions === 0 || (weeklyTotal > 0 && weeklyDone < weeklyTotal)) {
    const nextSlot = (state?.weeklyPlan || []).find((w) => !w.done);
    growthSuggestions.push({
      id: 'posting_cadence',
      category: 'growth',
      priority: 'High',
      title: nextSlot ? `Ship today's content slot: ${nextSlot.day} — ${nextSlot.topic}` : 'Publish 1 high-retention Reel or Carousel today',
      detail: peakWindow
        ? `Your audience peaks around ${peakWindow.window}. Use the AI Hook Co-Pilot to draft a 3-second hook.`
        : 'Consistent 3x/week Reels + Carousels drive non-follower discovery.',
      impact: peakWindow ? `Peak: ${peakWindow.window}` : '+Reach & Discovery',
      route: '#/toolkit',
      ctaLabel: 'Draft in Toolkit →',
    });
  }

  if (ownMonitor && ownMonitor.reelsPct !== null && ownMonitor.reelsPct < 25) {
    growthSuggestions.push({
      id: 'reels_mix',
      category: 'growth',
      priority: 'Medium',
      title: `Increase Reels share (currently ${ownMonitor.reelsPct}% of visible grid)`,
      detail: 'Aim for 30%+ short Reels with a clear 3-second hook to reach non-followers on Explore.',
      impact: '+Non-follower reach',
      route: '#/toolkit',
      ctaLabel: 'Generate Reel Hooks →',
    });
  }

  if (fans.length > 0) {
    growthSuggestions.push({
      id: 'inbound_fans',
      category: 'growth',
      priority: 'Medium',
      title: `Engage with ${fans.length} inbound fan${fans.length > 1 ? 's' : ''} who already follow you`,
      detail: 'Liking or replying to peers who already follow you builds loyal commenters without bloating Following.',
      impact: 'Deeper comment velocity',
      route: '#/dashboard',
      tab: 'fans',
      ctaLabel: 'View Inbound Fans →',
    });
  }

  const activeDeals = (account?.deals || []).filter((d) => d.status !== 'Paid').length;
  if (activeDeals > 0) {
    growthSuggestions.push({
      id: 'brand_deals_followup',
      category: 'growth',
      priority: 'Tip',
      title: `Advance ${activeDeals} active brand deal${activeDeals > 1 ? 's' : ''} in pipeline`,
      detail: 'Send briefs, follow up on pending pitches, or export an HTML invoice for delivered work.',
      impact: 'Monetize your reach',
      route: '#/deals',
      ctaLabel: 'Open Brand Deals →',
    });
  } else if (followersCount >= 500 && curRatio >= 1) {
    growthSuggestions.push({
      id: 'pitch_brands',
      category: 'growth',
      priority: 'Tip',
      title: 'Pitch 2 aligned brands using your Media Kit',
      detail: 'Your follower ratio is healthy — export your Media Kit in Toolkit and log outreach in Brand Deals.',
      impact: 'Turn popularity into deals',
      route: '#/deals',
      ctaLabel: 'Open Brand Deals →',
    });
  }

  const platform = account?.platform || current?.platform || 'instagram';
  const platformTips = {
    x: { title: 'Turn top insight into a 3-post X thread', detail: 'High-signal threads + replies in your niche drive profile clicks and follower conversion.' },
    linkedin: { title: 'Publish 1 case-study post & reply to 5 peer posts', detail: 'Thoughtful comments on industry posts outperform cold connection requests.' },
    youtube: { title: 'Repurpose your best hook into a YouTube Short', detail: 'Pair every Short with a pinned comment linking to your deeper video or newsletter.' },
    tiktok: { title: 'Cross-post your top vertical Reel to TikTok', detail: 'Test a 3-second text hook to capture non-follower For You feed discovery.' },
    threads: { title: 'Spark 2 open-ended conversation threads', detail: 'Threads rewards authentic replies and question prompts over polished promos.' },
  };
  if (platform !== 'instagram' && platformTips[platform]) {
    growthSuggestions.unshift({
      id: `platform_${platform}_move`,
      category: 'growth',
      priority: 'High',
      title: platformTips[platform].title,
      detail: platformTips[platform].detail,
      impact: `Tailored for ${platform.toUpperCase()}`,
      route: '#/pa',
      ctaLabel: 'Use Repurposer ↓',
    });
  }

  const lastMonitoredAt = Math.max(
    Number(account?.lastMonitoredAt) || 0,
    Number(ownMonitor?.updatedAt) || 0,
    Number(account?.liveEvents?.[0]?.at) || 0
  ) || null;

  const dismissed = state?.dismissedPaTips || {};
  const sevenDaysMs = 7 * 86400000;
  const notDismissed = (item) => !dismissed[item.id] || (now - Number(dismissed[item.id]) >= sevenDaysMs);
  const filteredPr = prSuggestions.filter(notDismissed);
  const filteredGrowth = growthSuggestions.filter(notDismissed);
  const finalPrSuggestions = filteredPr.length > 0 ? filteredPr : [{
    id: 'pr_snoozed',
    category: 'pr',
    priority: 'Tip',
    title: 'Active PR suggestions snoozed',
    detail: 'Dismissed tips stay hidden for 7 days. Visit Instagram Notifications anytime for fresh updates.',
    impact: 'Snoozed 7d',
    route: '#/dashboard',
    tab: 'prAudit',
    ctaLabel: 'Open Dashboard →',
  }];
  const finalGrowthSuggestions = filteredGrowth.length > 0 ? filteredGrowth : [{
    id: 'growth_snoozed',
    category: 'growth',
    priority: 'Tip',
    title: 'Active growth suggestions snoozed',
    detail: 'Dismissed tips stay hidden for 7 days. Keep shipping consistently!',
    impact: 'Snoozed 7d',
    route: '#/toolkit',
    ctaLabel: 'Open Toolkit →',
  }];

  const hr = new Date(now).getHours();
  const greeting = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  const topPr = finalPrSuggestions[0];
  const topGrowth = finalGrowthSuggestions[0];

  const craftScore = computeCraftImpactScore(account, state, ownMonitor);
  const emptyReach = detectEmptyReach({
    followers: followersCount,
    er: ownMonitor?.engagementRate ?? 0,
    medianEr: ownMonitor?.medianEr ?? ownMonitor?.engagementRate ?? 0,
    commentDepth: ownMonitor?.commentDepth ?? 0,
  });
  const law48 = evaluate48LawsStrategy(account, state, { prRiskCount: prRiskSet.size, offHoursCount, now });

  const neverMissTwice = computeNeverMissTwiceStatus(account?.lifeHabits || {}, now);
  const dichotomy = computeDichotomyOfControl({ prScore }, account);
  const quadrant2 = computeQuadrantTwoPriorities(account, state);

  return {
    greeting,
    platform,
    prScore,
    popularityScore,
    craftScore,
    emptyReach,
    law48,
    neverMissTwice,
    dichotomy,
    quadrant2,
    followersCount,
    followingCount,
    curRatio: Number(curRatio.toFixed(2)),
    projectedRatio,
    followBackPct,
    prRiskCount: prRiskSet.size,
    coldOneWayCount,
    fansCount: fans.length,
    peakWindow,
    ownMonitor,
    lastMonitoredAt,
    liveEventsCount: Array.isArray(account?.liveEvents) ? account.liveEvents.length : 0,
    scannedProfilesCount: Object.keys(mergedHist).length,
    hasSnapshot: Boolean(current),
    prSuggestions: finalPrSuggestions,
    growthSuggestions: finalGrowthSuggestions,
    headline: `${greeting}: PR ${prScore}/100 · Popularity ${popularityScore}/100. Top PR move: ${topPr?.title || 'PR hygiene clean'}. Top Growth move: ${topGrowth?.title || 'Stay consistent today.'}`,
  };
}

export function computeCrossPlatformPaSummary(state = {}, profileCacheByAccount = {}) {
  const accounts = Array.isArray(state?.accounts) ? state.accounts : [];
  const items = accounts.map((acc) => {
    const cache = profileCacheByAccount[acc.id] || profileCacheByAccount || {};
    const brief = computePersonalPaBrief(acc, state, cache);
    return {
      id: acc.id,
      name: acc.name,
      platform: brief.platform,
      prScore: brief.prScore,
      popularityScore: brief.popularityScore,
      followersCount: brief.followersCount,
      followingCount: brief.followingCount,
      curRatio: brief.curRatio,
      lastMonitoredAt: brief.lastMonitoredAt,
    };
  });
  const count = Math.max(1, items.length);
  return {
    accounts: items,
    avgPrScore: Math.round(items.reduce((s, a) => s + a.prScore, 0) / count),
    avgPopularityScore: Math.round(items.reduce((s, a) => s + a.popularityScore, 0) / count),
    totalReach: items.reduce((s, a) => s + (a.followersCount || 0), 0),
    platformsCovered: Array.from(new Set(items.map((a) => a.platform))),
  };
}

const FOOD_KB = [
  { match: /\b(devilled?\s*crab|crab)\b/i, name: 'Devilled Crab', priceMin: 650, priceMax: 950, costForTwo: '₹1,800 – ₹2,600', kcal: 480, protein: 28, carbs: 18, fat: 32, allergens: ['Shellfish', 'Dairy', 'Egg', 'Gluten'], nonVeg: true, steps: ['Sauté onion, garlic, and green chilli in butter until golden.', 'Fold in fresh crab meat, Worcestershire sauce, mustard, and a splash of cream.', 'Spoon back into crab shells, top with breadcrumbs & cheese, and broil until golden.', 'Serve hot with lime wedges.'], swap: 'Use Greek yogurt + light mayo and air-fry with panko to cut ~160 kcal.', groceries: ['250g crab meat', '1 onion', '4 cloves garlic', '2 tbsp butter', '1 tsp mustard', '2 tbsp breadcrumbs', '30g cheese', '1 lime'] },
  { match: /\b(khao\s*suey|khau\s*suey|laksa)\b/i, name: 'Khao Suey', priceMin: 520, priceMax: 780, costForTwo: '₹1,500 – ₹2,200', kcal: 620, protein: 26, carbs: 58, fat: 30, allergens: ['Egg', 'Peanuts', 'Gluten'], nonVeg: false, steps: ['Simmer ginger, garlic, turmeric, and curry paste in coconut milk.', 'Add chicken or tofu and simmer 10 minutes.', 'Ladle over boiled noodles and top with egg, peanuts, and lime.'], swap: 'Use light coconut milk and skip fried noodle crunch to save ~220 kcal.', groceries: ['200g noodles', '400ml coconut milk', 'Ginger-garlic paste', 'Turmeric', '150g chicken or tofu', '2 eggs', 'Roasted peanuts', '1 lime'] },
  { match: /\b(sushi|salmon|tuna|avocado\s*roll|maki|sashimi)\b/i, name: 'Sushi Roll (6–8 pcs)', priceMin: 680, priceMax: 1150, costForTwo: '₹2,000 – ₹3,200', kcal: 360, protein: 22, carbs: 44, fat: 10, allergens: ['Fish', 'Soy', 'Sesame'], nonVeg: true, steps: ['Season sushi rice with rice vinegar and salt.', 'Spread on nori with salmon/tuna and avocado.', 'Roll tightly, slice with a wet knife, and serve with soy and wasabi.'], swap: 'Pick brown rice or cucumber wrap and go light on spicy mayo to save ~140 kcal.', groceries: ['1 cup sushi rice', '3 nori sheets', '150g salmon or tuna', '1 avocado', '1 cucumber', 'Rice vinegar', 'Soy sauce'] },
  { match: /\b(paneer|cottage\s*cheese)\b/i, name: 'Grilled Paneer Tikka', priceMin: 280, priceMax: 480, costForTwo: '₹900 – ₹1,400', kcal: 360, protein: 24, carbs: 12, fat: 24, allergens: ['Dairy'], nonVeg: false, steps: ['Cube 200g paneer and marinate in hung curd, ajwain, turmeric, and chilli.', 'Grill or air-fry 12 min with bell peppers and onions.', 'Finish with chaat masala and lemon.'], swap: 'Use low-fat paneer + mint chutney for 28g protein under 300 kcal.', groceries: ['200g paneer', 'Hung curd', 'Bell pepper', 'Onion', '1 lemon', 'Spices'] },
  { match: /\b(khichdi|dal|lentil|poha|idli|sambar|sprouts|chana|oats)\b/i, name: 'High-Protein Dal & Grains Bowl', priceMin: 140, priceMax: 280, costForTwo: '₹400 – ₹750', kcal: 340, protein: 18, carbs: 52, fat: 6, allergens: [], nonVeg: false, steps: ['Simmer moong/masoor dal with turmeric and ginger.', 'Temper lightly with cumin and garlic in 1 tsp ghee.', 'Serve warm with steamed rice, idli, or roasted chana salad.'], swap: 'Add 100g boiled sprouts or Greek yogurt to push protein past 28g.', groceries: ['1 cup moong/masoor dal', 'Turmeric & cumin', 'Ginger & garlic', 'Sprouts or curd'] },
  { match: /\b(skewer|kebab|kabab|tikka|bbq\s*chicken|tandoori)\b/i, name: 'BBQ Chicken Skewers', priceMin: 450, priceMax: 720, costForTwo: '₹1,400 – ₹2,000', kcal: 390, protein: 38, carbs: 16, fat: 18, allergens: ['Dairy'], nonVeg: true, steps: ['Marinate chicken in yogurt, smoked paprika, garlic, and lemon 30 min.', 'Thread with peppers and grill or air-fry 12–14 min at 200°C.', 'Serve over warm flatbread with mint chutney.'], swap: 'Use chicken breast + hung curd marinade for a 42g-protein, ~310 kcal plate.', groceries: ['300g boneless chicken', 'Greek yogurt', 'Smoked paprika', '1 lemon', '1 bell pepper', 'Flatbread', 'Coriander'] },
  { match: /\b(mutton|lamb|kosha|curry|rogan|nihari)\b/i, name: 'Spiced Mutton Curry', priceMin: 580, priceMax: 890, costForTwo: '₹1,500 – ₹2,400', kcal: 590, protein: 32, carbs: 14, fat: 44, allergens: [], nonVeg: true, steps: ['Marinate mutton with yogurt, turmeric, and mustard oil.', 'Caramelize sliced onions, add whole spices and mutton.', 'Slow-braise 45–60 min until tender and finish with garam masala.'], swap: 'Trim visible fat and use 1 tbsp mustard oil instead of ghee to cut ~180 kcal.', groceries: ['350g mutton', '3 onions', 'Mustard oil', 'Ginger-garlic paste', 'Yogurt', 'Garam masala'] },
  { match: /\b(chocolate\s*cake|cake|brownie|tiramisu|dessert|pastry|cheesecake)\b/i, name: 'Artisan Chocolate Cake', priceMin: 350, priceMax: 620, costForTwo: '₹900 – ₹1,600', kcal: 460, protein: 6, carbs: 54, fat: 25, allergens: ['Dairy', 'Gluten', 'Egg', 'Nuts'], nonVeg: false, steps: ['Melt 70% dark chocolate with butter.', 'Fold into whisked eggs, sugar, flour, and cocoa.', 'Bake 22–25 min at 175°C, chill, and glaze.'], swap: 'Share 1 slice for two or pair with black coffee (~230 kcal per half).', groceries: ['150g dark chocolate', '100g butter', '2 eggs', '80g sugar', '60g flour', 'Cocoa powder'] },
  { match: /\b(cocktail|achar|negroni|mojito|margarita|gin|whiskey|pub|bar)\b/i, name: 'Craft Cocktail', priceMin: 550, priceMax: 900, costForTwo: '₹2,000 – ₹3,200', kcal: 210, protein: 0, carbs: 18, fat: 0, allergens: ['Alcohol'], nonVeg: false, steps: ['Shake 45ml base spirit, 20ml citrus, and 15ml spiced syrup with ice.', 'Double-strain into a chilled glass and garnish.'], swap: 'Ask for soda-water lengthener or zero-proof base (~60–110 kcal).', groceries: ['45ml spirit or zero-proof base', '1 lime', '15ml spiced syrup', 'Ice cubes'] },
  { match: /\b(cold\s*brew|coffee|espresso|latte|matcha|cafe|cappuccino)\b/i, name: 'Specialty Cold Brew', priceMin: 240, priceMax: 420, costForTwo: '₹700 – ₹1,200', kcal: 75, protein: 1, carbs: 16, fat: 0, allergens: [], nonVeg: false, steps: ['Steep 60g coarse coffee in 500ml cold water 14–16h.', 'Filter and pour over ice or inside a chilled tender coconut.'], swap: 'Order unsweetened or with tender coconut water (<80 kcal).', groceries: ['60g coarse coffee', '1 tender coconut or 500ml water', 'Ice cubes'] },
];

export const DIETARY_RULES = ['Vegetarian', 'High Protein', 'No Shellfish', 'Gluten-Free', 'Low Sugar', 'Alcohol-Free'];
const KNOWN_CITIES = ['kolkata', 'mumbai', 'delhi', 'bengaluru', 'bangalore', 'hyderabad', 'chennai', 'pune', 'goa', 'jaipur', 'ahmedabad', 'purulia', 'london', 'new york', 'tokyo', 'dubai'];

export function parseFoodPostContext({ caption = '', location = '', imageAlts = '', dishOverride = '' } = {}) {
  const combined = `${dishOverride}\n${location}\n${caption}\n${imageAlts}`.trim();
  const low = combined.toLowerCase();
  let city = String(location || '').split(',')[0].trim();
  if (!city) {
    const foundCity = KNOWN_CITIES.find((c) => low.includes(c));
    if (foundCity) city = foundCity.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  const venueMatches = [];
  const atPattern = /([A-Za-z0-9'&\- ]{2,32})[ \t]*@[ \t]*([A-Za-z0-9'&\- ]{2,32})/g;
  let m;
  while ((m = atPattern.exec(combined)) !== null) {
    const d = m[1].trim();
    const v = m[2].trim();
    if (d && v && !v.includes('.')) venueMatches.push({ dish: d, venue: v });
  }
  const detectedDish = dishOverride.trim() || venueMatches[0]?.dish || (FOOD_KB.find((item) => item.match.test(combined))?.name) || 'Chef Special Dish';
  const detectedVenue = venueMatches[0]?.venue || '';
  return {
    city: city || 'Your City',
    dish: detectedDish,
    venue: detectedVenue,
    allSpots: venueMatches,
    isFoodPost: Boolean(dishOverride.trim() || venueMatches.length > 0 || FOOD_KB.some((item) => item.match.test(combined)) || /\b(food|foodie|cafe|finedine|restaurant|dish|menu|biryani|sushi|kabab|dessert|crab|mutton|cocktail|brunch|dinner|lunch)\b/i.test(combined)),
  };
}
export function estimateFoodIntel({ dish = '', venue = '', city = 'Your City', caption = '', dietaryRules = [] } = {}) {
  const hay = `${dish} ${caption}`.trim();
  const kb = FOOD_KB.find((item) => item.match.test(hay)) || {
    name: dish || 'Chef Special',
    priceMin: 400,
    priceMax: 750,
    costForTwo: '₹1,200 – ₹2,000',
    kcal: 420,
    protein: 20,
    carbs: 40,
    fat: 18,
    allergens: [],
    nonVeg: false,
    steps: [
      'Prep fresh aromatics and your primary protein or vegetables.',
      'Sear or simmer with signature spices and glaze until balanced.',
      'Plate warm and finish with fresh herbs and lime.',
    ],
    swap: 'Ask for sauces on the side and pair with a light greens starter (~140 kcal saved).',
    groceries: ['Primary protein or veggies', 'Onion, garlic & ginger', 'Signature spice blend', 'Fresh herbs & lime'],
  };

  const rules = Array.isArray(dietaryRules) ? dietaryRules : [];
  const avoidReasons = [];
  const cautionReasons = [];
  if (rules.includes('Vegetarian') && kb.nonVeg) avoidReasons.push('Non-Veg dish');
  if (rules.includes('No Shellfish') && kb.allergens.includes('Shellfish')) avoidReasons.push('Contains Shellfish');
  if (rules.includes('Gluten-Free') && kb.allergens.includes('Gluten')) avoidReasons.push('Contains Gluten');
  if (rules.includes('Alcohol-Free') && kb.allergens.includes('Alcohol')) avoidReasons.push('Contains Alcohol');
  if (rules.includes('Low Sugar') && (kb.carbs >= 45 || /cake|dessert|cocktail/i.test(kb.name))) cautionReasons.push('Higher sugar/carbs');
  if (rules.includes('High Protein') && kb.protein < 20) cautionReasons.push('Lower protein (<20g)');

  const status = avoidReasons.length > 0 ? 'avoid' : cautionReasons.length > 0 ? 'caution' : 'ok';
  const reasons = [...avoidReasons, ...cautionReasons];
  const badge = status === 'avoid'
    ? `🔴 Avoid · ${avoidReasons[0]}`
    : status === 'caution'
      ? `🟡 Caution · ${cautionReasons[0]}`
      : '🟢 Fits Your Rules';

  const q = encodeURIComponent(`${venue || dish || kb.name} ${city}`.trim());
  const mapsUrl = ['https:', '', 'www.google.com', 'maps', 'search', `?api=1&query=${q}`].join('/');
  const zomatoUrl = ['https:', '', 'www.zomato.com', 'search', `?q=${q}`].join('/');
  const swiggyUrl = ['https:', '', 'www.swiggy.com', 'search', `?query=${q}`].join('/');

  return {
    dish: dish || kb.name,
    venue: venue || 'Local Spot',
    city: city || 'Your City',
    priceRange: `₹${kb.priceMin.toLocaleString()} – ₹${kb.priceMax.toLocaleString()}`,
    priceMid: Math.round((kb.priceMin + kb.priceMax) / 2),
    costForTwo: kb.costForTwo,
    kcal: kb.kcal,
    macros: { protein: kb.protein, carbs: kb.carbs, fat: kb.fat },
    walkMinutes: Math.max(10, Math.round(kb.kcal / 6.5)),
    allergens: kb.allergens,
    guardrail: { status, badge, reasons },
    steps: kb.steps,
    swap: kb.swap,
    groceries: kb.groceries,
    links: { mapsUrl, zomatoUrl, swiggyUrl },
  };
}

export function buildFoodCrawlRoute(spots = [], city = '') {
  const stops = (Array.isArray(spots) ? spots : []).filter((s) => s && (s.venue || s.dish));
  const totalBudgetInr = stops.reduce((sum, s) => sum + (Number(s.priceMid) || 600), 0);
  if (stops.length === 0) {
    return { stops: [], totalBudgetInr: 0, mapsRouteUrl: '' };
  }
  const fmt = (s) => encodeURIComponent(`${s.venue || s.dish}${city ? ` ${city}` : ''}`.trim());
  const origin = fmt(stops[0]);
  const destination = fmt(stops[stops.length - 1]);
  const mids = stops.slice(1, -1).map(fmt).join('%7C');
  const base = ['https:', '', 'www.google.com', 'maps', 'dir', '?api=1'].join('/');
  const mapsRouteUrl = `${base}&origin=${origin}&destination=${destination}${mids ? `&waypoints=${mids}` : ''}`;
  return { stops, totalBudgetInr, mapsRouteUrl };
}

export function extractFoodDumpFormat(caption = '', location = '', dishLabel = '') {
  const cleanCity = (String(location || '').split(',')[0].trim() || 'city');
  const citySlug = cleanCity.toLowerCase().replace(/[^a-z0-9]/g, '') || 'city';
  const headline = dishLabel ? `${dishLabel.toUpperCase()}` : 'DISH NAME @ VENUE NAME';
  return [
    `Slide Overlay: ${headline}`,
    `Caption: My ${cleanCity} food dump — saving the spots actually worth a revisit.`,
    '.',
    `#${citySlug}foodies #finedine #cafe #foodhopping #musttry`,
    '.',
    `[ ${cleanCity.toLowerCase()} food spots, heritage dining, hidden gems, sushi, grill, dessert, cocktail, follow for more ]`,
  ].join('\n');
}

export function computeTimelineChurnStats(snapshots = [], now = Date.now()) {
  const sorted = Array.isArray(snapshots)
    ? [...snapshots].filter((s) => s && Array.isArray(s.followers)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    : [];
  if (sorted.length === 0) {
    return { totalTracked: 0, retained30dPct: null, retained60dPct: null, retained90dPct: null, serialChurners: [] };
  }

  const history = new Map();
  let prevSet = new Set();
  for (const snap of sorted) {
    const ts = Number(snap.createdAt) || now;
    const curSet = new Set((snap.followers || []).map((u) => u.username).filter(Boolean));
    for (const u of curSet) {
      const rec = history.get(u) || { firstSeenAt: ts, lastSeenAt: ts, cycles: 0, active: true };
      if (!rec.active) rec.cycles += 1;
      rec.lastSeenAt = ts;
      rec.active = true;
      history.set(u, rec);
    }
    for (const u of prevSet) {
      if (!curSet.has(u)) {
        const rec = history.get(u);
        if (rec && rec.active) {
          rec.cycles += 1;
          rec.active = false;
        }
      }
    }
    prevSet = curSet;
  }

  const cohortPct = (days) => {
    const cutoff = now - days * 86400000;
    const cohort = Array.from(history.values()).filter((r) => r.firstSeenAt <= cutoff);
    if (cohort.length === 0) return null;
    const kept = cohort.filter((r) => r.active).length;
    return Math.round((kept / cohort.length) * 100);
  };

  const serialChurners = Array.from(history.entries())
    .filter(([, r]) => r.cycles >= 2)
    .map(([username, r]) => ({ username, cycles: r.cycles, lastSeenAt: r.lastSeenAt, active: r.active }))
    .sort((a, b) => b.cycles - a.cycles)
    .slice(0, 15);

  return {
    totalTracked: history.size,
    retained30dPct: cohortPct(30),
    retained60dPct: cohortPct(60),
    retained90dPct: cohortPct(90),
    serialChurners,
  };
}

export function computeMutualDragBreakdown(username, ctx = {}, now = Date.now()) {
  const account = ctx.account || {};
  const tagsMap = account.tags || {};
  const tag = tagsMap[username] || '';
  const wl = Array.isArray(account.whitelist) ? account.whitelist : [];
  const safeKws = (Array.isArray(account.safeKeywords) ? account.safeKeywords : [])
    .map((k) => String(k || '').trim().toLowerCase())
    .filter(Boolean);
  const unameLow = String(username || '').toLowerCase();

  const isShielded = wl.includes(username)
    || tag === 'Inner Circle'
    || tag === 'Keep'
    || tag === 'Social Obligation'
    || safeKws.some((k) => unameLow.includes(k));

  if (isShielded) {
    return { score: 0, reasons: [], severePr: false, isZeroContext30d: false, shielded: true };
  }

  const hist = (ctx.profileHistory || account.profileHistory || {})[username] || {};
  const prSet = ctx.prSet instanceof Set ? ctx.prSet : new Set();
  const engagedSet = ctx.engagedSet instanceof Set ? ctx.engagedSet : new Set();
  const hasDm = Boolean(account.lastDmAt?.[username] || account.lastInteractionAt?.[username]);
  const hasReason = Boolean(account.followReasons?.[username]);
  const hasContext = hasDm || hasReason;
  const fAt = Number(account.followedAt?.[username]) || 0;
  const isOlder30d = fAt > 0
    ? (now - fAt >= 30 * 86400000)
    : (Number(ctx.userTimestamp) > 0 ? (now - Number(ctx.userTimestamp) * 1000 >= 30 * 86400000) : false);

  let score = 0;
  const reasons = [];
  const severePr = Boolean(prSet.has(username) || hist.isPrRisk);

  if (severePr) {
    score += 40;
    reasons.push('PR Risk');
  }
  if (hist.unavailable) {
    score += 35;
    reasons.push('Gone / Renamed');
  }
  if (!hasContext) {
    score += 20;
    reasons.push('No context');
  }
  if (hist.hasMutuals === false) {
    score += 15;
    reasons.push('0 mutuals');
  }
  if (account.offHoursFollows?.[username]) {
    score += 15;
    reasons.push('Off-hours');
  }
  if (!engagedSet.has(username)) {
    score += 10;
    reasons.push('0 likes');
  }
  const isZeroContext30d = !hasContext && !engagedSet.has(username) && isOlder30d;
  if (isZeroContext30d) {
    score += 10;
    reasons.push('30d+ silent');
  }

  return {
    score: Math.min(100, score),
    reasons,
    severePr,
    isZeroContext30d,
    shielded: false,
  };
}

export function computeMutualDragScore(username, ctx = {}, now = Date.now()) {
  return computeMutualDragBreakdown(username, ctx, now).score;
}

export const DATING_INTENT_TAGS = ['Dating', 'Serious', 'Casual', 'Friend First', 'Not a Match', 'Vibe'];
export const CONNECTION_SOURCES = ['IG', 'Mutual', 'IRL', 'Hinge', 'Bumble', 'Other'];

export function getIsoWeekKey(now = Date.now()) {
  const d = new Date(now);
  const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function generateContextOpener(username, account = {}, profileHistory = {}) {
  const reason = String(account?.followReasons?.[username] || '').trim();
  const note = String(account?.notes?.[username] || '').trim();
  const hasMutuals = profileHistory?.[username]?.hasMutuals === true;
  if (note) {
    return `Hey — I remembered "${note.slice(0, 60)}" and wanted to ask how that's been going lately?`;
  }
  if (reason) {
    return `Hey — since we connected around ${reason.slice(0, 60)}, what's something good you've been into lately?`;
  }
  if (hasMutuals) {
    return `Hey — looks like we share a few mutuals! Always good to actually say hi instead of just scrolling past. What keeps you busy these days?`;
  }
  return `Hey — I'm trying to actually talk to interesting people here instead of just lurking. What's the highlight of your week so far?`;
}

export function computeConnectionsSummary(account = {}, current = null, profileHistory = {}, now = Date.now()) {
  const tagsMap = account.tags || {};
  const dg = account.datingGuard || {};
  const logs = dg.logs || {};
  const weekKey = getIsoWeekKey(now);
  const activeIntentSet = new Set(['Dating', 'Serious', 'Casual', 'Friend First', 'Vibe']);
  const excludeTags = new Set(['Not a Match', 'Unfollow', 'Social Obligation', 'PR Risk']);
  const prFlags = account.prFlags || {};
  const doneSet = new Set(account.doneUnfollowed || []);

  const mutualSet = new Set();
  const followerSet = new Set((current?.followers || []).map((u) => u.username));
  for (const u of (current?.following || [])) {
    if (followerSet.has(u.username)) mutualSet.add(u.username);
  }

  const buildTrustStrip = (uname) => {
    const hist = profileHistory[uname] || {};
    const src = String(logs[uname]?.source || '').trim();
    const parts = [];
    if (src) parts.push(`Source: ${src}`);
    if (hist.hasMutuals === true) parts.push('Shared mutuals');
    if (account.followReasons?.[uname]) parts.push(`Met: ${String(account.followReasons[uname]).slice(0, 28)}`);
    if (hist.isPrRisk || prFlags[uname]) parts.push('⚠ PR Flag');
    else parts.push('Clean PR');
    if (mutualSet.has(uname)) parts.push('Mutual');
    return parts;
  };

  const candidates = new Set();
  for (const [uname, tag] of Object.entries(tagsMap)) {
    if (activeIntentSet.has(tag) && !doneSet.has(uname)) candidates.add(uname);
  }
  for (const uname of mutualSet) {
    if (!doneSet.has(uname) && !excludeTags.has(tagsMap[uname] || '')) candidates.add(uname);
  }

  const scored = Array.from(candidates)
    .filter((uname) => !excludeTags.has(tagsMap[uname] || '') && !profileHistory[uname]?.unavailable && !prFlags[uname] && !profileHistory[uname]?.isPrRisk)
    .map((uname) => {
      const tag = tagsMap[uname] || '';
      const hist = profileHistory[uname] || {};
      const log = logs[uname] || {};
      let score = 0;
      if (activeIntentSet.has(tag)) score += 40;
      if (hist.hasMutuals === true) score += 20;
      if (account.followReasons?.[uname]) score += 15;
      if (account.notes?.[uname]) score += 15;
      if (!log.metIrlAt) score += 5;
      if (mutualSet.has(uname)) score += 10;
      return {
        username: uname,
        tag,
        score,
        trustStrip: buildTrustStrip(uname),
        metIrlAt: log.metIrlAt || null,
        note: account.notes?.[uname] || '',
        keptPlans: Number(log.keptPlans) || 0,
        flakedPlans: Number(log.flakedPlans) || 0,
      };
    })
    .sort((a, b) => b.score - a.score || a.username.localeCompare(b.username));

  const savedPick = Array.isArray(dg.weeklyPicks?.[weekKey]) ? dg.weeklyPicks[weekKey] : null;
  let weekly3;
  if (savedPick && savedPick.length > 0) {
    weekly3 = savedPick.slice(0, 3).map((uname) => {
      const found = scored.find((s) => s.username === uname);
      if (found) return found;
      const log = logs[uname] || {};
      return {
        username: uname,
        tag: tagsMap[uname] || '',
        score: 0,
        trustStrip: buildTrustStrip(uname),
        metIrlAt: log.metIrlAt || null,
        note: account.notes?.[uname] || '',
        keptPlans: Number(log.keptPlans) || 0,
        flakedPlans: Number(log.flakedPlans) || 0,
      };
    });
  } else {
    weekly3 = scored.slice(0, 3);
  }

  const chatClocks = [];
  const lowReciprocity = [];
  const allTracked = new Set([...Object.keys(logs), ...Object.entries(tagsMap).filter(([, t]) => activeIntentSet.has(t)).map(([u]) => u)]);

  for (const uname of allTracked) {
    if (doneSet.has(uname) || tagsMap[uname] === 'Not a Match' || tagsMap[uname] === 'Social Obligation') continue;
    const log = logs[uname] || {};
    const firstDmAt = Number(log.firstDmAt || account.lastDmAt?.[uname]) || 0;
    const lastDmAt = Number(log.lastDmAt || account.lastDmAt?.[uname]) || 0;
    const initYou = Number(log.initiatedYou) || 0;
    const initThem = Number(log.initiatedThem) || 0;

    if (activeIntentSet.has(tagsMap[uname] || '') && firstDmAt > 0 && !log.metIrlAt) {
      const daysSinceStart = Math.max(0, Math.floor((now - firstDmAt) / 86400000));
      let stage = 'warm';
      let hint = 'Keep it light & specific.';
      if (daysSinceStart >= 7) {
        stage = 'decide';
        hint = 'Day 7+: Ask to meet IRL or send a kind exit.';
      } else if (daysSinceStart >= 4) {
        stage = 'nudge';
        hint = 'Good vibe — move toward a coffee/walk ask.';
      }
      chatClocks.push({
        username: uname,
        tag: tagsMap[uname] || '',
        daysSinceStart,
        stage,
        hint,
        initYou,
        initThem,
        lastInitiator: log.lastInitiator || '',
      });
    }

    const daysSinceLast = lastDmAt > 0 ? Math.floor((now - lastDmAt) / 86400000) : 0;
    if ((initYou >= 3 && initThem === 0) || (log.lastInitiator === 'you' && initYou >= 2 && daysSinceLast >= 10 && !log.metIrlAt)) {
      lowReciprocity.push({
        username: uname,
        tag: tagsMap[uname] || '',
        initYou,
        initThem,
        daysSinceLast,
      });
    }
  }

  chatClocks.sort((a, b) => b.daysSinceStart - a.daysSinceStart);
  lowReciprocity.sort((a, b) => b.initYou - a.initYou || b.daysSinceLast - a.daysSinceLast);

  const startedLogs = Object.values(logs).filter((l) => l && Number(l.firstDmAt) > 0);
  const metLogs = startedLogs.filter((l) => Number(l.metIrlAt) > 0);
  const dmToIrlPct = startedLogs.length > 0 ? Math.round((metLogs.length / startedLogs.length) * 100) : null;
  const durations = metLogs
    .map((l) => Math.max(0, Math.round((Number(l.metIrlAt) - Number(l.firstDmAt)) / 86400000)))
    .sort((a, b) => a - b);
  const medianDaysToCoffee = durations.length > 0 ? durations[Math.floor(durations.length / 2)] : null;
  const cleanExits = Object.values(logs).filter((l) => l && Number(l.exitedAt) > 0).length;

  const clarityChecks = [];
  for (const [uname, log] of Object.entries(logs)) {
    if (!log || !Number(log.metIrlAt) || Number(log.clarityDoneAt) || Number(log.exitedAt)) continue;
    if (doneSet.has(uname) || tagsMap[uname] === 'Not a Match') continue;
    const daysSinceMet = Math.floor((now - Number(log.metIrlAt)) / 86400000);
    if (daysSinceMet >= 21) {
      clarityChecks.push({
        username: uname,
        daysSinceMet,
        keptPlans: Number(log.keptPlans) || 0,
        flakedPlans: Number(log.flakedPlans) || 0,
      });
    }
  }
  clarityChecks.sort((a, b) => b.daysSinceMet - a.daysSinceMet);

  const lessons = (Array.isArray(dg.lessons) ? dg.lessons : []).slice(0, 3);

  return {
    weekKey,
    weekly3,
    chatClocks,
    lowReciprocity,
    clarityChecks,
    lessons,
    scorecard: {
      openLoops: chatClocks.length,
      dmToIrlPct,
      medianDaysToCoffee,
      cleanExits,
    },
  };
}

export const STORY_ARCS = [
  { key: 'problem_payoff', label: 'Problem → Messy Middle → Payoff', hook: 'Most people quit right before this part:' },
  { key: 'before_rule', label: 'Before → Turning Point → Rule', hook: 'One moment changed how I do this forever:' },
  { key: 'mistake_fix', label: '1 Mistake → Cost → Fix', hook: 'This mistake cost me time (and how I fixed it):' },
  { key: 'day_build', label: 'Day X of Building Y', hook: 'Today looked boring until this happened:' },
];

export const CREATIVE_SPARKS = [
  'Show the tool, desk, or messy sketch you used — not the finished result.',
  'Tell a 3-slide story with zero face selfies — only hands, notes, or moments.',
  'Document one failure or roadblock from today in under 40 honest words.',
  'Ask one person building something real what they struggled with this week.',
  'Share the exact number behind one small win (minutes, reps, ₹, or lessons).',
  'Turn a question someone asked you in DMs into a crisp 3-line story.',
  'Compare what you thought would work vs. what actually worked in real life.',
];

const FLAT_FILLER_PATTERNS = [
  { re: /\bgood vibes\b/i, label: 'good vibes' },
  { re: /\b(grateful|blessed|blessing)\b/i, label: 'grateful/blessed' },
  { re: /\blink in bio\b/i, label: 'link in bio' },
  { re: /\b(new post|dump|vibes)\b/i, label: 'generic label' },
  { re: /\blife lately\b/i, label: 'life lately' },
  { re: /\bhustle\b/i, label: 'hustle cliché' },
];

export function lintCaptionForStory(text = '') {
  const str = String(text || '').trim();
  if (!str) return { score: 0, flatFlags: [], missing: ['Start with a draft caption to check story tension.'], ok: false };
  const flatFlags = FLAT_FILLER_PATTERNS.filter((p) => p.re.test(str)).map((p) => p.label);
  const missing = [];
  if (!/\d/.test(str)) missing.push('Add 1 concrete number (time, ₹, count, or days)');
  if (!/\b(but|until|instead|however|mistake|failed|broke|stopped|changed|realized|cost|learned)\b/i.test(str)) {
    missing.push('Add tension or a turning point (but, until, mistake, changed…)');
  }
  if (str.split(/\s+/).length < 12) missing.push('Too short for a story — add 1 sensory or real-world detail');
  const score = Math.max(10, Math.min(100, 100 - flatFlags.length * 18 - missing.length * 22));
  return { score, flatFlags, missing, ok: flatFlags.length === 0 && missing.length === 0 };
}

export function buildStoryBlueprint({ arc = 'problem_payoff', topic = '', detail = '', payoff = '' } = {}) {
  const meta = STORY_ARCS.find((a) => a.key === arc) || STORY_ARCS[0];
  const t = String(topic || '').trim() || '[what you were trying to do]';
  const d = String(detail || '').trim() || '[the messy middle / obstacle / exact moment]';
  const p = String(payoff || '').trim() || '[what changed / rule someone can steal]';
  return `${meta.hook}\n\n1. Setup: ${t}\n2. Turning point: ${d}\n3. Takeaway: ${p}\n\nWhat would you have done differently?`;
}

export function computeStoryEngineSummary(state = {}, account = {}, now = Date.now()) {
  const se = state?.storyEngine || {};
  const quests = se.dailyQuests && typeof se.dailyQuests === 'object' ? se.dailyQuests : {};
  const todayKey = getLocalDateKey(now);
  const todayQuest = { build: false, story: false, earn: false, shipNote: '', ...(quests[todayKey] || {}) };

  const days = [];
  for (let i = 13; i >= 0; i -= 1) {
    const key = getLocalDateKey(now - i * 86400000);
    const q = quests[key] || {};
    const count = (q.build ? 1 : 0) + (q.story ? 1 : 0) + (q.earn ? 1 : 0);
    days.push({ key, count, active: count > 0 });
  }

  let streak = 0;
  const startOffset = todayQuest.build || todayQuest.story || todayQuest.earn ? 0 : 1;
  for (let i = startOffset; i < 60; i += 1) {
    const q = quests[getLocalDateKey(now - i * 86400000)] || {};
    if (q.build || q.story || q.earn) streak += 1;
    else break;
  }

  const dayOfYear = Math.floor((now - new Date(new Date(now).getFullYear(), 0, 0).getTime()) / 86400000);
  const spark = CREATIVE_SPARKS[Math.abs(dayOfYear) % CREATIVE_SPARKS.length];

  const leads = Array.isArray(se.earnLeads) ? se.earnLeads : [];
  const totalEarnedInr = leads.filter((l) => l.stage === 'Paid').reduce((s, l) => s + (Number(l.amountInr) || 0), 0);
  const openLeads = leads.filter((l) => l.stage !== 'Paid').length;

  const vault = Array.isArray(se.storyVault) ? se.storyVault : [];
  const inspiresCount = Object.values(account?.tags || {}).filter((t) => t === 'Inspires Craft').length;

  return {
    todayKey,
    todayQuest,
    days,
    streak,
    spark,
    leads: leads.slice(0, 8),
    totalEarnedInr,
    openLeads,
    vaultCount: vault.length,
    vault,
    inspiresCount,
    lastArc: typeof se.lastArc === 'string' ? se.lastArc : 'problem_payoff',
  };
}



