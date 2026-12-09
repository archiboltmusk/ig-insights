/**
 * Odyssey Truth Engine:
 *  - Jargon-free human translations of social metrics
 *  - Brutally honest Eddie Morra (Limitless) & Hank Moody (Californication) personas
 *  - Day-1 immediate 3-step action checklist
 */

export const TRUTH_PERSONAS = {
  eddie: {
    id: 'eddie',
    label: 'Eddie Morra',
    tagline: 'Pure clarity. Zero wasted motion.',
  },
  hank: {
    id: 'hank',
    label: 'Hank Moody',
    tagline: 'Unvarnished truth. No sugarcoating.',
  },
  stoic: {
    id: 'stoic',
    label: 'Ancient Stoic',
    tagline: 'Detached discipline. Quiet power.',
  },
};

const JARGON_MAP = [
  [/\bengagement rate\b|\bER\b/gi, 'real attention'],
  [/\bPR Risk\b/gi, 'reputation cost'],
  [/\bPR Review\b/gi, 'worth checking'],
  [/\bDead Weight\b/gi, 'silent noise'],
  [/\bInbound Fans\b/gi, 'people who follow you first'],
  [/\bEmpty Reach\b/gi, 'views with zero real-world output'],
  [/\bCohort Retention\b/gi, 'who actually stayed'],
  [/\bFollow-Back Grace Window\b/gi, '7-day check'],
];

export function stripJargon(text) {
  let out = String(text || '');
  for (const [re, rep] of JARGON_MAP) {
    out = out.replace(re, rep);
  }
  return out;
}

const TRUTH_LINES = {
  not_following_back: {
    eddie: (ctx) => `${ctx.count || 'These'} accounts don't know you exist. Cut the asymmetry and reclaim your feed.`,
    hank: (ctx) => `You're orbiting ${ctx.count || 'strangers'} who couldn't pick you out of a lineup. Hit Unfollow and keep your dignity.`,
    stoic: () => 'Attention is your life force. Stop handing it to people who offer nothing in return.',
  },
  late_night_scroll: {
    eddie: () => 'It is past midnight. Your willpower is depleted and your output tomorrow is dropping. Close the tab.',
    hank: () => 'Nothing good happens on a glowing rectangle at 1 AM. Go to sleep before you embarrass your morning self.',
    stoic: () => 'Night belongs to rest. Tomorrow’s clarity is forged by closing the screen tonight.',
  },
  celebrity_noise: {
    eddie: (ctx) => `${ctx.handle ? `@${ctx.handle}` : 'This celebrity'} sells spectacle, not leverage. Filtered out of sight.`,
    hank: (ctx) => `Another rich stranger living a scripted life while yours sits on pause. Skip it.`,
    stoic: () => 'Admire craft, never spectacle. Return to your own work.',
  },
  adult_distraction: {
    eddie: () => 'Cheap dopamine destroys focus for the next 3 hours. Blocked.',
    hank: () => 'You already know how this story ends—bored, foggy, and 40 minutes poorer. Walk away.',
    stoic: () => 'Master your impulses, or they will master your destiny.',
  },
  zero_output_day: {
    eddie: () => 'Zero real-world work logged today. Stop consuming other people’s highlight reels and ship one thing.',
    hank: () => 'All this scrolling and nothing to show for it. Write a page, lift something heavy, or call someone real.',
    stoic: () => 'Do not confuse motion with progress. Build one tangible thing today.',
  },
  vanity_check: {
    eddie: () => 'Checking follower counts every hour adds zero value to your craft.',
    hank: () => 'Refreshing numbers like a slot machine won’t make the work any better.',
    stoic: () => 'You have power over your work, never over the applause.',
  },
  first_run_day1: {
    eddie: () => 'Day 1: Cut 5 noise accounts, lock Reels/Explore, and log 1 real-world win.',
    hank: () => 'Day 1: Clear the junk out of your feed and do one thing today you can actually respect.',
    stoic: () => 'Day 1: Remove the unnecessary so the essential can breathe.',
  },
};

export function deliverBrutalTruth(situation = 'first_run_day1', persona = 'eddie', context = {}) {
  const mode = TRUTH_PERSONAS[persona] ? persona : 'eddie';
  const bucket = TRUTH_LINES[situation] || TRUTH_LINES.first_run_day1;
  const fn = bucket[mode] || bucket.eddie;
  return fn(context || {});
}

export function getDayOneChecklist(acc = {}, state = {}) {
  const latestSnap = Array.isArray(acc.snapshots) && acc.snapshots.length > 0
    ? [...acc.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
    : null;
  const doneUnfollowed = Array.isArray(acc.doneUnfollowed) ? acc.doneUnfollowed.length : 0;
  const prefs = state.desktopPrefs || {};
  const feedLocked = Boolean(prefs.hideReels || prefs.hideExplore || prefs.focusMode);
  const powCount = Array.isArray(acc.proofOfWorkLog) ? acc.proofOfWorkLog.length : 0;

  return [
    {
      id: 'day1_cut_noise',
      title: 'Cut 5 accounts that add zero value',
      done: doneUnfollowed >= 5 || !latestSnap,
      progress: `${Math.min(5, doneUnfollowed)}/5`,
      actionLabel: latestSnap ? 'Open Cleanup' : 'Sync Followers',
    },
    {
      id: 'day1_lock_feed',
      title: 'Hide Reels & Explore noise',
      done: feedLocked,
      progress: feedLocked ? 'Locked' : 'Open',
      actionLabel: 'Lock Feed',
    },
    {
      id: 'day1_proof',
      title: 'Log 1 real-world win (work, workout, or craft)',
      done: powCount >= 1,
      progress: powCount >= 1 ? 'Done' : '0/1',
      actionLabel: 'Log Win',
    },
  ];
}
