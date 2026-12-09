/**
 * Jarvis Autonomous Engine:
 *  - Morning Briefing & Spoken Summary
 *  - VIP Reciprocity Radar
 *  - Automated Brand Deal Follow-Up Drafts & Dynamic Rate Card
 *  - PR Crisis De-escalation Playbook & Comment Sentiment Sentinel
 *  - Webhook Payload Formatter (Slack / Discord / Generic)
 */

import { computePersonalPaBrief } from './pa.js';

export function computeVipReciprocityNudges(account = {}, now = Date.now()) {
  const whitelist = Array.isArray(account?.whitelist) ? account.whitelist : [];
  const lastInt = account?.lastInteractionAt || {};
  const lastDm = account?.lastDmAt || {};
  const fourteenDaysMs = 14 * 86400000;

  const nudges = [];
  for (const username of whitelist) {
    const lastTs = Math.max(Number(lastInt[username]) || 0, Number(lastDm[username]) || 0);
    if (!lastTs || (now - lastTs >= fourteenDaysMs)) {
      const daysAgo = lastTs ? Math.floor((now - lastTs) / 86400000) : null;
      nudges.push({
        username,
        daysAgo,
        reason: daysAgo !== null ? `No interaction in ${daysAgo}d` : 'No logged interaction yet',
        href: `https://www.instagram.com/${encodeURIComponent(username)}/`,
      });
    }
  }
  return nudges.slice(0, 10);
}

export function computeDealFollowUpDrafts(account = {}, now = Date.now()) {
  const deals = Array.isArray(account?.deals) ? account.deals : [];
  const creatorDeals = account?.creatorDeals && typeof account.creatorDeals === 'object' ? account.creatorDeals : {};
  const threeDaysMs = 3 * 86400000;
  const followUps = [];

  for (const d of deals) {
    if (!d || d.status === 'Paid') continue;
    const dueMs = d.dueAt ? new Date(d.dueAt).getTime() : 0;
    const updatedMs = Number(d.updatedAt || d.createdAt) || 0;
    const isOverdue = dueMs > 0 && dueMs < now;
    const isStalePitch = ['Lead', 'Pitched', 'Negotiating'].includes(d.status) && updatedMs > 0 && (now - updatedMs >= threeDaysMs);

    if (isOverdue || isStalePitch) {
      const brand = d.brand || 'Partner';
      const deliverable = d.deliverable || 'campaign';
      const rateStr = d.rate ? `$${Number(d.rate).toLocaleString()}` : 'our agreed rate';
      const subject = isOverdue
        ? `Payment Follow-Up: ${brand} (${deliverable})`
        : `Quick Follow-Up: ${brand} x ${account.name || 'Creator'} Collaboration`;
      const body = isOverdue
        ? `Hi ${brand} team,\n\nHope you're having a great week! Following up on the invoice for ${deliverable} (${rateStr}), which was due on ${new Date(dueMs).toLocaleDateString()}. Could you share an update on the payout status?\n\nBest,\n${account.name || 'Creator'}`
        : `Hi ${brand} team,\n\nJust bumping my previous note regarding the ${deliverable} partnership! I have a couple of open content slots this month and would love to collaborate.\n\nBest,\n${account.name || 'Creator'}`;
      followUps.push({
        id: d.id || brand,
        brand,
        status: d.status || 'Lead',
        type: isOverdue ? 'Payment Overdue' : 'Stale Pitch',
        subject,
        body,
        mailto: `mailto:${encodeURIComponent(d.contactEmail || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
      });
    }
  }

  for (const [uname, cd] of Object.entries(creatorDeals)) {
    if (!cd || cd.paid) continue;
    if (cd.dueAt && cd.dueAt < now) {
      const subject = `Invoice Reminder: @${uname}`;
      const body = `Hi @${uname},\n\nFriendly reminder on our pending invoice ($${Number(cd.amount || 0).toLocaleString()}). Let me know once processed!\n\nThanks,\n${account.name || 'Creator'}`;
      followUps.push({
        id: `cd_${uname}`,
        brand: `@${uname}`,
        status: 'Unpaid',
        type: 'Payment Overdue',
        subject,
        body,
        mailto: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
      });
    }
  }

  return followUps;
}

export function computeDynamicRateCard(account = {}, brief = null, opts = {}) {
  const own = account?.ownMonitor || {};
  const snaps = Array.isArray(account?.snapshots) ? account.snapshots : [];
  const latest = snaps.length ? [...snaps].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] : null;
  const followers = Number.isFinite(Number(opts.followers)) ? Number(opts.followers) : (own.followers ?? latest?.followers?.length ?? brief?.followersCount ?? 0);
  const er = Number.isFinite(Number(own.engagementRate)) ? Number(own.engagementRate) : 2.5;
  const erMultiplier = Math.max(0.8, Math.min(2.2, er / 2.5));
  const prTrustMult = brief?.prScore != null ? Math.max(0.9, Math.min(1.15, 0.9 + (brief.prScore / 100) * 0.25)) : 1;
  const avgViews = Number(opts.avgViews) || 0;
  const viewComponent = avgViews > 0 ? avgViews * 0.025 : 0;
  const followerComponent = Math.max(1000, followers) * 0.015 * erMultiplier;
  const usageMult = opts.usageRights ? 1.4 : 1;
  const workValueScore = Math.max(10, Math.min(100, Math.round((erMultiplier * 35) + ((brief?.craftScore ?? 50) * 0.45) + ((brief?.prScore ?? 70) * 0.2))));
  const base = Math.max(75, Math.round(((followerComponent + viewComponent) * prTrustMult * usageMult) / 10) * 10);
  return {
    followers,
    engagementRate: Number(er.toFixed(2)),
    workValueScore,
    reelRate: base,
    reelMaxRate: Math.round((base * 1.5) / 10) * 10,
    storySetRate: Math.round((base * 0.45) / 10) * 10,
    crossPlatformBundle: Math.round((base * 1.75) / 10) * 10,
    tierLabel: followers >= 100000 ? 'Macro' : followers >= 10000 ? 'Mid-Tier' : followers >= 1000 ? 'Micro' : 'Nano',
  };
}

export function buildPrDeescalationPlaybook(targetHandle = 'account', reason = 'PR risk or heated thread') {
  const handle = String(targetHandle || 'account').replace(/^@/, '');
  return {
    target: handle,
    reason,
    responses: [
      {
        tone: 'Diplomatic',
        text: `Appreciate you sharing your perspective — I always aim to keep things constructive here. Wishing you the best!`,
      },
      {
        tone: 'Witty',
        text: `Fair take! Good thing we don't all have to agree on everything to have a solid week.`,
      },
      {
        tone: 'Firm Boundary',
        text: `Happy to discuss ideas respectfully, but personal attacks aren't welcome on this page. Keeping the space constructive.`,
      },
    ],
    checklist: [
      `Mute or Restrict @${handle} rather than engaging in a public back-and-forth`,
      `Pin 1 positive/clarifying comment to anchor the top of the thread`,
      `Review Following list for any off-brand associations`,
    ],
  };
}

const NEGATIVE_KEYWORDS = [
  'scam', 'fraud', 'fake', 'trash', 'worst', 'cringe', 'unfollow', 'spam', 'bot',
  'clickbait', 'liar', 'disappointed', 'terrible', 'horrible', 'sellout', 'blocked',
  '🚩', '💩', '🤮', '🤡',
];
const NEGATION_TOKENS = new Set(['not', 'no', 'never', 'isnt', "isn't", 'wasnt', "wasn't", 'dont', "don't", 'hardly', 'zero']);

export function detectCommentSentimentAnomaly(comments = [], opts = {}) {
  const list = Array.isArray(comments) ? comments.filter((c) => typeof c === 'string' && c.trim()) : [];
  if (list.length === 0) return { flagged: false, hits: 0, total: 0, matchedTerms: [] };

  const allowSet = new Set((opts.customAllowTerms || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));
  const terms = [
    ...NEGATIVE_KEYWORDS,
    ...(opts.customBlockTerms || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean),
  ].filter((t) => !allowSet.has(t));

  let hits = 0;
  const matched = new Set();
  for (const text of list) {
    const low = text.toLowerCase();
    const tokens = low.split(/[^a-z0-9']+/).filter(Boolean);
    let rowHit = false;
    for (const kw of terms) {
      const isEmoji = /[^a-z0-9]/i.test(kw);
      if (isEmoji) {
        if (low.includes(kw)) {
          matched.add(kw);
          rowHit = true;
        }
        continue;
      }
      const idx = tokens.indexOf(kw);
      if (idx === -1) continue;
      const prevSlice = tokens.slice(Math.max(0, idx - 3), idx);
      if (prevSlice.some((t) => NEGATION_TOKENS.has(t))) continue;
      matched.add(kw);
      rowHit = true;
    }
    if (rowHit) hits += 1;
  }
  const ratio = hits / list.length;
  return {
    flagged: hits >= 3 || (list.length >= 4 && ratio >= 0.35),
    hits,
    total: list.length,
    matchedTerms: Array.from(matched),
  };
}

export function buildMorningJarvisBrief(account = {}, state = {}, profileCache = {}, now = Date.now()) {
  const brief = computePersonalPaBrief(account, state, profileCache);
  const vipNudges = computeVipReciprocityNudges(account, now);
  const dealFollowUps = computeDealFollowUpDrafts(account, now);
  const rateCard = computeDynamicRateCard(account, brief);
  const queueCount = Array.isArray(account?.jarvisQueue) ? account.jarvisQueue.filter((q) => !q.used).length : 0;

  const urgentCount = dealFollowUps.length + (brief.prRiskCount > 0 ? 1 : 0);
  const topPr = brief.prSuggestions[0]?.title || 'PR hygiene clean';
  const topGrowth = brief.growthSuggestions[0]?.title || 'Stay consistent today';

  const notificationTitle = urgentCount > 0
    ? `🎩 Jarvis Brief: ${urgentCount} urgent item${urgentCount > 1 ? 's' : ''} (${account.name || 'Main'})`
    : `🎩 Jarvis Morning Brief — PR ${brief.prScore}/100 · Pop ${brief.popularityScore}/100`;

  const notificationBody = [
    `PR: ${topPr}`,
    `Growth: ${topGrowth}`,
    dealFollowUps.length > 0 ? `${dealFollowUps.length} deal follow-up(s) ready` : null,
    queueCount > 0 ? `${queueCount} pre-drafted pack(s) queued` : null,
  ].filter(Boolean).join(' · ');

  const socialPrompts = [
    'Message 1 real friend to meet for a walk or coffee today.',
    'Leave 3 genuinely helpful comments on peers’ original work.',
    'Share 1 behind-the-scenes lesson from real craft—skip vanity metrics.',
  ];
  const realWorldSocialPrompt = socialPrompts[new Date(now).getDay() % socialPrompts.length];

  const spokenScript = [
    `${brief.greeting}. Here is your Odyssey briefing for ${account.name || 'your main account'}.`,
    `Your craft impact score is ${brief.craftScore} out of 100, and your PR reputation score is ${brief.prScore} out of 100.`,
    `Top PR priority: ${topPr}.`,
    `Top craft move: ${topGrowth}.`,
    dealFollowUps.length > 0 ? `You have ${dealFollowUps.length} brand deal follow-up${dealFollowUps.length > 1 ? 's' : ''} drafted and ready.` : '',
    vipNudges.length > 0 ? `${vipNudges.length} VIP creator peer${vipNudges.length > 1 ? 's' : ''} haven't heard from you in over two weeks.` : '',
    queueCount > 0 ? `You have ${queueCount} pre-generated multi-platform content pack${queueCount > 1 ? 's' : ''} ready to inject.` : '',
  ].filter(Boolean).join(' ');

  return {
    brief,
    vipNudges,
    dealFollowUps,
    rateCard,
    queueCount,
    urgentCount,
    realWorldSocialPrompt,
    notificationTitle,
    notificationBody,
    spokenScript,
  };
}

export function formatWebhookPayload(jarvisBrief, account = {}) {
  const b = jarvisBrief?.brief || {};
  const lines = [
    `🎩 *Jarvis Social PA Briefing — ${account.name || 'Main Account'}*`,
    `• *PR Score:* ${b.prScore ?? 0}/100 | *Popularity:* ${b.popularityScore ?? 0}/100 | *Ratio:* ${b.curRatio ?? 1}x`,
    `• *Top PR Move:* ${b.prSuggestions?.[0]?.title || 'All clear'}`,
    `• *Top Growth Move:* ${b.growthSuggestions?.[0]?.title || 'Ship 1 post today'}`,
    jarvisBrief?.dealFollowUps?.length ? `• *Brand Deals:* ${jarvisBrief.dealFollowUps.length} follow-up draft(s) ready` : null,
    jarvisBrief?.queueCount ? `• *Draft Queue:* ${jarvisBrief.queueCount} multi-platform pack(s) ready` : null,
  ].filter(Boolean).join('\n');

  return {
    text: lines,
    content: lines,
  };
}

/**
 * Computes a 0-100 Audience Authenticity Score from engagement consistency,
 * comment depth, and brand-safety / PR risk signals.
 */
export function computeAudienceAuthenticityScore(metrics = {}) {
  const er = Number(metrics.er) || 0;
  const medianEr = Number(metrics.medianEr) || er;
  const commentDepth = Number(metrics.commentDepth) || 0;
  const prRiskRatio = Number(metrics.prRiskRatio) || 0;

  let score = 78;
  const flags = [];

  if (medianEr > 0 && er > medianEr * 2.2) {
    score -= 18;
    flags.push('Spike-driven ER');
  } else if (medianEr > 0 && er > 0) {
    score += 8;
  }

  if (commentDepth >= 2.5) {
    score += 10;
  } else if (commentDepth > 0 && commentDepth < 0.6) {
    score -= 14;
    flags.push('Low comment depth');
  }

  if (prRiskRatio >= 0.3) {
    score -= 16;
    flags.push('Elevated PR/bait ratio');
  } else {
    score += 4;
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const tier = clamped >= 85 ? 'Verified Organic' : clamped >= 65 ? 'Healthy' : 'Review Recommended';
  return { score: clamped, tier, flags };
}
