/**
 * Local-only storage layer using chrome.storage.local (with localStorage fallback).
 * Features:
 *  - Serialized write queue (`updateState`) to prevent concurrent read-modify-write races
 *  - Separated heavy profile cache (`ig_insights_cache_v1`) to keep main state fast
 *  - Multi-account profiles with Persona modes (`all` | `creator` | `hygiene` | `scout`)
 */

export const STORAGE_KEY = 'ig_insights_state_v2';
export const CACHE_KEY = 'ig_insights_cache_v1';
const LEGACY_KEY = 'ig_insights_state_v1';

export const PERSONA_MODES = ['all', 'creator', 'hygiene', 'scout'];
export const SOCIAL_PLATFORMS = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube', 'threads'];
export const PLATFORM_LABELS = {
  instagram: 'Instagram',
  x: 'X / Twitter',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  threads: 'Threads',
};

const DEFAULT_ACCOUNT = {
  id: 'default',
  name: 'Main Account',
  platform: 'instagram',
  persona: 'all',
  snapshots: [],
  whitelist: [],
  tags: {},
  notes: {},
  deals: [],
  savedProfiles: [],
  doneUnfollowed: [],
  jarvisQueue: [],
  proofOfWorkLog: [],
  wellnessLog: { date: '', completed: [] },
};

const DEFAULT_DESKTOP_PREFS = {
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
  saveMedia: true,
  videoPlayer: true,
  photoViewer: true,
  creatorDrawer: true,
  zenMode: false,
  gridBadges: true,
  ignorePinned: false,
  cleanView: false,
  dimNotBackFeed: false,
  focusTimerMinutes: 0,
  hideCommentsCompact: false,
  zeroNumberZen: false,
  intentionalGate: false,
};

const DEFAULT_SNIPPETS = [
  { id: 'snip_1', title: 'Collab / Brand Inquiry', body: 'Hey! Thanks for reaching out. Could you share your campaign brief, timeline, and budget?' },
  { id: 'snip_2', title: 'Gifted → Paid Counter', body: 'Thanks so much for the gifted offer! My organic Reel packages start at $150 (usage rights optional). Happy to share my media kit if you have a campaign budget!' },
  { id: 'snip_3', title: 'Thank You Reply', body: 'Appreciate the support! Glad you enjoyed the post.' },
];

const DEFAULT_WEEKLY_PLAN = [
  { id: 'wp_1', day: 'Mon', topic: '3-Second Hook Reel (Mistake / Tip)', done: false },
  { id: 'wp_2', day: 'Wed', topic: 'Carousel (Step-by-Step Guide)', done: false },
  { id: 'wp_3', day: 'Fri', topic: 'Behind-the-Scenes / Storytime', done: false },
];

const DEFAULT_HASHTAG_SETS = [
  { id: 'ht_1', name: 'Reels Growth', tags: '#reels #instagramreels #creator #contentcreator #explore' },
  { id: 'ht_2', name: 'Behind the Scenes', tags: '#bts #workflow #creativeprocess #dayinthelife' },
];

const DEFAULT_STATE = {
  accounts: [DEFAULT_ACCOUNT],
  activeAccountId: 'default',
  theme: 'dark',
  desktopPrefs: DEFAULT_DESKTOP_PREFS,
  dmSnippets: DEFAULT_SNIPPETS,
  hashtagSets: DEFAULT_HASHTAG_SETS,
  weeklyPlan: DEFAULT_WEEKLY_PLAN,
  captionDraft: '',
  bioDraft: '',
  aiApiKey: '',
  activityLog: {},
  dismissedPaTips: {},
  actionHistory: [],
  foodBucketList: [],
  dietaryRules: [],
  weeklyReminder: false,
  jarvisPrefs: {
    morningBriefEnabled: true,
    morningBriefHour: 9,
    peakWindowNudge: true,
    voiceBriefEnabled: true,
    autoDraftTopics: ['Creator growth workflow', 'Behind-the-scenes lessons', 'Quick actionable tip'],
    webhookUrl: '',
    lastBriefDate: '',
    lastBackupAt: 0,
    lastWebhookAt: 0,
  },
  odysseyPrefs: {
    onboardingDone: false,
    userMode: 'creator',
    uiDensity: 'balanced',
    lifePreset: 'creator',
    customLifeItems: [],
    dmScamShield: true,
    dmOnlyMode: false,
    offNicheFilter: false,
    nicheKeywords: [],
    truthPersona: 'eddie',
    jargonFree: true,
    signalFirewall: true,
    ragaAuto: false,
    ragaVolume: 0.18,
    ragaMode: 'alap',
    ragaOverride: 'auto',
    tmdbApiKey: '',
    customDirectoryUrl: '',
    customDirectoryKey: '',
    signalAllowlist: [],
    signalBlocklist: [],
  },
  signalCache: {},
  lifeGuard: {
    purposeGate: true,
    dailyCapMinutes: 15,
    createBeforeConsume: true,
    lateNightExit: true,
    dailySeconds: {},
    createdDates: {},
    walkAwayDates: {},
    coolOffDraft: '',
  },
  storyEngine: {
    dailyQuests: {},
    earnLeads: [],
    storyVault: [],
    lastArc: 'problem_payoff',
  },
  launchpad: {
    niche: '',
    pillars: ['', '', ''],
    startedAt: 0,
    dailyLog: {},
    scriptDraft: { hook: '', value: '', cta: '', hashtags: '' },
  },
  pro: {
    active: false,
    licenseKey: '',
    activatedAt: null,
    lastVerifiedAt: null,
  },
};

let writeQueue = Promise.resolve();

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_STATE);
  }

  // Migrate v1 single-account shape if present
  if (!Array.isArray(raw.accounts) && Array.isArray(raw.snapshots)) {
    return {
      ...structuredClone(DEFAULT_STATE),
      accounts: [
        {
          ...structuredClone(DEFAULT_ACCOUNT),
          snapshots: raw.snapshots || [],
          whitelist: raw.whitelist || [],
        },
      ],
      activeAccountId: 'default',
      theme: raw.theme === 'light' ? 'light' : 'dark',
    };
  }

  const accounts = Array.isArray(raw.accounts) && raw.accounts.length > 0
    ? raw.accounts.map((acc) => ({
        ...acc,
        id: String(acc.id || 'default'),
        name: String(acc.name || 'Account'),
        platform: SOCIAL_PLATFORMS.includes(acc.platform) ? acc.platform : 'instagram',
        persona: PERSONA_MODES.includes(acc.persona) ? acc.persona : 'all',
        snapshots: Array.isArray(acc.snapshots) ? acc.snapshots : [],
        whitelist: Array.isArray(acc.whitelist) ? acc.whitelist : [],
        tags: acc.tags && typeof acc.tags === 'object' ? acc.tags : {},
        notes: acc.notes && typeof acc.notes === 'object' ? acc.notes : {},
        deals: Array.isArray(acc.deals) ? acc.deals : [],
        creatorDeals: acc.creatorDeals && typeof acc.creatorDeals === 'object' && !Array.isArray(acc.creatorDeals) ? acc.creatorDeals : {},
        followUps: acc.followUps && typeof acc.followUps === 'object' ? acc.followUps : {},
        requestedProfiles: acc.requestedProfiles && typeof acc.requestedProfiles === 'object' ? acc.requestedProfiles : {},
        profileHistory: acc.profileHistory && typeof acc.profileHistory === 'object' ? acc.profileHistory : {},
        commentQuality: acc.commentQuality && typeof acc.commentQuality === 'object' ? acc.commentQuality : {},
        dmNeedsReply: acc.dmNeedsReply && typeof acc.dmNeedsReply === 'object' ? acc.dmNeedsReply : {},
        vibeTimers: acc.vibeTimers && typeof acc.vibeTimers === 'object' ? acc.vibeTimers : {},
        lastPostInfo: acc.lastPostInfo && typeof acc.lastPostInfo === 'object' ? acc.lastPostInfo : {},
        verifiedDocs: acc.verifiedDocs && typeof acc.verifiedDocs === 'object' ? acc.verifiedDocs : {},
        savedProfiles: Array.isArray(acc.savedProfiles) ? acc.savedProfiles : [],
        doneUnfollowed: Array.isArray(acc.doneUnfollowed) ? acc.doneUnfollowed : [],
        liveEvents: Array.isArray(acc.liveEvents) ? acc.liveEvents : [],
        ownMonitor: acc.ownMonitor && typeof acc.ownMonitor === 'object' ? acc.ownMonitor : null,
        lastMonitoredAt: Number(acc.lastMonitoredAt) || 0,
        paDigest: acc.paDigest && typeof acc.paDigest === 'object' ? acc.paDigest : null,
        jarvisQueue: Array.isArray(acc.jarvisQueue) ? acc.jarvisQueue : [],
        proofOfWorkLog: Array.isArray(acc.proofOfWorkLog) ? acc.proofOfWorkLog.slice(0, 100) : [],
        wellnessLog: acc.wellnessLog && typeof acc.wellnessLog === 'object' ? acc.wellnessLog : { date: '', completed: [] },
      }))
    : [structuredClone(DEFAULT_ACCOUNT)];

  const activeExists = accounts.some((a) => a.id === raw.activeAccountId);

  return {
    accounts,
    activeAccountId: activeExists ? raw.activeAccountId : accounts[0].id,
    theme: raw.theme === 'light' ? 'light' : 'dark',
    desktopPrefs: { ...DEFAULT_DESKTOP_PREFS, ...(raw.desktopPrefs || {}) },
    swipeFile: Array.isArray(raw.swipeFile) ? raw.swipeFile : [],
    benchmarkProfile: raw.benchmarkProfile && typeof raw.benchmarkProfile === 'object' ? raw.benchmarkProfile : null,
    dmSnippets: Array.isArray(raw.dmSnippets) ? raw.dmSnippets : structuredClone(DEFAULT_SNIPPETS),
    hashtagSets: Array.isArray(raw.hashtagSets) ? raw.hashtagSets : structuredClone(DEFAULT_HASHTAG_SETS),
    weeklyPlan: Array.isArray(raw.weeklyPlan) ? raw.weeklyPlan : structuredClone(DEFAULT_WEEKLY_PLAN),
    captionDraft: typeof raw.captionDraft === 'string' ? raw.captionDraft : '',
    bioDraft: typeof raw.bioDraft === 'string' ? raw.bioDraft : '',
    pendingCheckUser: typeof raw.pendingCheckUser === 'string' ? raw.pendingCheckUser : '',
    aiApiKey: typeof raw.aiApiKey === 'string' ? raw.aiApiKey : '',
    activityLog: raw.activityLog && typeof raw.activityLog === 'object' ? raw.activityLog : {},
    dismissedPaTips: raw.dismissedPaTips && typeof raw.dismissedPaTips === 'object' ? raw.dismissedPaTips : {},
    actionHistory: Array.isArray(raw.actionHistory) ? raw.actionHistory.slice(0, 20) : [],
    foodBucketList: Array.isArray(raw.foodBucketList) ? raw.foodBucketList : [],
    dietaryRules: Array.isArray(raw.dietaryRules) ? raw.dietaryRules : [],
    paceSettings: raw.paceSettings && typeof raw.paceSettings === 'object' ? raw.paceSettings : {
      preset: 'careful',
      minWaitSec: 8,
      maxWaitSec: 12,
      restEvery: 5,
      restMinutes: 3,
      maxPerHour: 20,
      maxPerDay: 120,
    },
    weeklyReminder: Boolean(raw.weeklyReminder),
    paPrefs: {
      autoShowOwnProfilePa: raw.paPrefs?.autoShowOwnProfilePa !== false,
      badgeAlerts: raw.paPrefs?.badgeAlerts !== false,
      weeklyUnfollowVeil: Boolean(raw.paPrefs?.weeklyUnfollowVeil),
    },
    jarvisPrefs: {
      morningBriefEnabled: raw.jarvisPrefs?.morningBriefEnabled !== false,
      morningBriefHour: Number.isFinite(Number(raw.jarvisPrefs?.morningBriefHour)) ? Number(raw.jarvisPrefs.morningBriefHour) : 9,
      peakWindowNudge: raw.jarvisPrefs?.peakWindowNudge !== false,
      voiceBriefEnabled: raw.jarvisPrefs?.voiceBriefEnabled !== false,
      autoDraftTopics: Array.isArray(raw.jarvisPrefs?.autoDraftTopics)
        ? raw.jarvisPrefs.autoDraftTopics
        : ['Creator growth workflow', 'Behind-the-scenes lessons', 'Quick actionable tip'],
      webhookUrl: typeof raw.jarvisPrefs?.webhookUrl === 'string' && /^https:\/\//i.test(raw.jarvisPrefs.webhookUrl.trim()) ? raw.jarvisPrefs.webhookUrl.trim() : '',
      lastBriefDate: typeof raw.jarvisPrefs?.lastBriefDate === 'string' ? raw.jarvisPrefs.lastBriefDate : '',
      lastBackupAt: Number(raw.jarvisPrefs?.lastBackupAt) || 0,
      lastWebhookAt: Number(raw.jarvisPrefs?.lastWebhookAt) || 0,
    },
    odysseyPrefs: {
      onboardingDone: Boolean(raw.odysseyPrefs?.onboardingDone),
      userMode: ['calm', 'creator', 'student', 'armor'].includes(raw.odysseyPrefs?.userMode) ? raw.odysseyPrefs.userMode : 'creator',
      uiDensity: ['ghost', 'balanced', 'warroom'].includes(raw.odysseyPrefs?.uiDensity) ? raw.odysseyPrefs.uiDensity : 'balanced',
      lifePreset: ['everyday', 'creator', 'student', 'armor', 'custom'].includes(raw.odysseyPrefs?.lifePreset) ? raw.odysseyPrefs.lifePreset : 'creator',
      customLifeItems: Array.isArray(raw.odysseyPrefs?.customLifeItems) ? raw.odysseyPrefs.customLifeItems.slice(0, 12) : [],
      dmScamShield: raw.odysseyPrefs?.dmScamShield !== false,
      dmOnlyMode: Boolean(raw.odysseyPrefs?.dmOnlyMode),
      offNicheFilter: Boolean(raw.odysseyPrefs?.offNicheFilter),
      nicheKeywords: Array.isArray(raw.odysseyPrefs?.nicheKeywords) ? raw.odysseyPrefs.nicheKeywords.slice(0, 30) : [],
      truthPersona: ['eddie', 'hank', 'stoic'].includes(raw.odysseyPrefs?.truthPersona) ? raw.odysseyPrefs.truthPersona : 'eddie',
      jargonFree: raw.odysseyPrefs?.jargonFree !== false,
      signalFirewall: raw.odysseyPrefs?.signalFirewall !== false,
      ragaAuto: Boolean(raw.odysseyPrefs?.ragaAuto),
      ragaVolume: Number.isFinite(Number(raw.odysseyPrefs?.ragaVolume)) ? Math.max(0.02, Math.min(0.5, Number(raw.odysseyPrefs.ragaVolume))) : 0.18,
      ragaMode: raw.odysseyPrefs?.ragaMode === 'drone' ? 'drone' : 'alap',
      ragaOverride: typeof raw.odysseyPrefs?.ragaOverride === 'string' && raw.odysseyPrefs.ragaOverride ? raw.odysseyPrefs.ragaOverride : 'auto',
      tmdbApiKey: typeof raw.odysseyPrefs?.tmdbApiKey === 'string' ? raw.odysseyPrefs.tmdbApiKey : '',
      customDirectoryUrl: typeof raw.odysseyPrefs?.customDirectoryUrl === 'string' && /^https:\/\//i.test(raw.odysseyPrefs.customDirectoryUrl.trim()) ? raw.odysseyPrefs.customDirectoryUrl.trim() : '',
      customDirectoryKey: typeof raw.odysseyPrefs?.customDirectoryKey === 'string' ? raw.odysseyPrefs.customDirectoryKey : '',
      signalAllowlist: Array.isArray(raw.odysseyPrefs?.signalAllowlist) ? raw.odysseyPrefs.signalAllowlist : [],
      signalBlocklist: Array.isArray(raw.odysseyPrefs?.signalBlocklist) ? raw.odysseyPrefs.signalBlocklist : [],
    },
    signalCache: raw.signalCache && typeof raw.signalCache === 'object' ? raw.signalCache : {},
    lifeGuard: {
      purposeGate: raw.lifeGuard?.purposeGate !== false,
      dailyCapMinutes: Number.isFinite(Number(raw.lifeGuard?.dailyCapMinutes))
        ? Math.max(5, Math.min(180, Math.round(Number(raw.lifeGuard.dailyCapMinutes))))
        : 15,
      createBeforeConsume: raw.lifeGuard?.createBeforeConsume !== false,
      lateNightExit: raw.lifeGuard?.lateNightExit !== false,
      dailySeconds: raw.lifeGuard?.dailySeconds && typeof raw.lifeGuard.dailySeconds === 'object' ? raw.lifeGuard.dailySeconds : {},
      createdDates: raw.lifeGuard?.createdDates && typeof raw.lifeGuard.createdDates === 'object' ? raw.lifeGuard.createdDates : {},
      walkAwayDates: raw.lifeGuard?.walkAwayDates && typeof raw.lifeGuard.walkAwayDates === 'object' ? raw.lifeGuard.walkAwayDates : {},
      coolOffDraft: typeof raw.lifeGuard?.coolOffDraft === 'string' ? raw.lifeGuard.coolOffDraft.slice(0, 600) : '',
    },
    storyEngine: {
      dailyQuests: raw.storyEngine?.dailyQuests && typeof raw.storyEngine.dailyQuests === 'object' ? raw.storyEngine.dailyQuests : {},
      earnLeads: Array.isArray(raw.storyEngine?.earnLeads) ? raw.storyEngine.earnLeads.slice(0, 50) : [],
      storyVault: Array.isArray(raw.storyEngine?.storyVault) ? raw.storyEngine.storyVault.slice(0, 50) : [],
      lastArc: typeof raw.storyEngine?.lastArc === 'string' ? raw.storyEngine.lastArc : 'problem_payoff',
    },
    launchpad: {
      niche: typeof raw.launchpad?.niche === 'string' ? raw.launchpad.niche.slice(0, 80) : '',
      pillars: Array.isArray(raw.launchpad?.pillars)
        ? [0, 1, 2].map((i) => String(raw.launchpad.pillars[i] || '').slice(0, 48))
        : ['', '', ''],
      startedAt: Number(raw.launchpad?.startedAt) || 0,
      dailyLog: raw.launchpad?.dailyLog && typeof raw.launchpad.dailyLog === 'object' ? raw.launchpad.dailyLog : {},
      scriptDraft: {
        hook: typeof raw.launchpad?.scriptDraft?.hook === 'string' ? raw.launchpad.scriptDraft.hook.slice(0, 260) : '',
        value: typeof raw.launchpad?.scriptDraft?.value === 'string' ? raw.launchpad.scriptDraft.value.slice(0, 1200) : '',
        cta: typeof raw.launchpad?.scriptDraft?.cta === 'string' ? raw.launchpad.scriptDraft.cta.slice(0, 220) : '',
        hashtags: typeof raw.launchpad?.scriptDraft?.hashtags === 'string' ? raw.launchpad.scriptDraft.hashtags.slice(0, 260) : '',
      },
    },
    pro: {
      active: Boolean(raw.pro?.active),
      licenseKey: String(raw.pro?.licenseKey || ''),
      activatedAt: raw.pro?.activatedAt || null,
      lastVerifiedAt: raw.pro?.lastVerifiedAt || null,
    },
  };
}

export async function loadState() {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get([STORAGE_KEY, LEGACY_KEY]);
    return normalizeState(result[STORAGE_KEY] || result[LEGACY_KEY]);
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    return normalizeState(raw ? JSON.parse(raw) : null);
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function recordActionHistory(state, entry = {}) {
  if (!state || typeof state !== 'object') return;
  const list = Array.isArray(state.actionHistory) ? state.actionHistory : [];
  list.unshift({
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    type: String(entry.type || 'action'),
    label: String(entry.label || 'Updated setting'),
    undoData: entry.undoData ?? null,
  });
  state.actionHistory = list.slice(0, 20);
}

export function sanitizeBackupState(state) {
  const copy = normalizeState(state);
  copy.aiApiKey = '';
  if (copy.jarvisPrefs) copy.jarvisPrefs.webhookUrl = '';
  if (copy.odysseyPrefs) {
    copy.odysseyPrefs.tmdbApiKey = '';
    copy.odysseyPrefs.customDirectoryKey = '';
  }
  return copy;
}

export async function saveState(state) {
  const payload = normalizeState(state);
  const run = async () => {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [STORAGE_KEY]: payload });
      return payload;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return payload;
  };
  writeQueue = writeQueue.then(run, run);
  return writeQueue;
}

/**
 * Atomically read, mutate, and persist state through the serialized write queue.
 * @param {(draft: ReturnType<typeof normalizeState>) => void | boolean | Promise<void | boolean>} mutator
 */
export async function updateState(mutator) {
  const task = async () => {
    const current = await loadState();
    const res = await mutator(current);
    if (res === false) return current;
    const payload = normalizeState(current);
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [STORAGE_KEY]: payload });
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
    return payload;
  };
  writeQueue = writeQueue.then(task, task);
  return writeQueue;
}

export async function loadProfileCache(accountId = 'default') {
  try {
    if (hasChromeStorage()) {
      const res = await chrome.storage.local.get(CACHE_KEY);
      return res[CACHE_KEY]?.[accountId] || { avatars: {}, profileHistory: {}, lastPostInfo: {} };
    }
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed?.[accountId] || { avatars: {}, profileHistory: {}, lastPostInfo: {} };
  } catch {
    return { avatars: {}, profileHistory: {}, lastPostInfo: {} };
  }
}

export async function saveProfileCache(accountId = 'default', patchFn) {
  const task = async () => {
    let all = {};
    try {
      if (hasChromeStorage()) {
        const res = await chrome.storage.local.get(CACHE_KEY);
        all = res[CACHE_KEY] || {};
      } else {
        const raw = localStorage.getItem(CACHE_KEY);
        all = raw ? JSON.parse(raw) : {};
      }
    } catch {
      all = {};
    }
    const cur = all[accountId] || { avatars: {}, profileHistory: {}, lastPostInfo: {} };
    const next = (await patchFn(cur)) || cur;
    all[accountId] = next;
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [CACHE_KEY]: all });
    } else {
      localStorage.setItem(CACHE_KEY, JSON.stringify(all));
    }
    return next;
  };
  writeQueue = writeQueue.then(task, task);
  return writeQueue;
}

export async function clearAllState() {
  const task = async () => {
    if (hasChromeStorage()) {
      await chrome.storage.local.remove([STORAGE_KEY, LEGACY_KEY, CACHE_KEY]);
      return;
    }
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_KEY);
    localStorage.removeItem(CACHE_KEY);
  };
  writeQueue = writeQueue.then(task, task);
  return writeQueue;
}
