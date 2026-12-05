/**
 * Local-only storage layer using chrome.storage.local (with localStorage fallback).
 * Supports multi-account profiles and local Pro license state.
 */

const STORAGE_KEY = 'ig_insights_state_v2';
const LEGACY_KEY = 'ig_insights_state_v1';

const DEFAULT_ACCOUNT = {
  id: 'default',
  name: 'Main Account',
  snapshots: [],
  whitelist: [],
  tags: {},
  notes: {},
  deals: [],
  savedProfiles: [],
  doneUnfollowed: [],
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
  weeklyReminder: false,
  pro: {
    active: false,
    licenseKey: '',
    activatedAt: null,
    lastVerifiedAt: null,
  },
};

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_STATE);
  }

  // Migrate v1 single-account shape if present
  if (!Array.isArray(raw.accounts) && Array.isArray(raw.snapshots)) {
    return {
      accounts: [
        {
          id: 'default',
          name: 'Main Account',
          snapshots: raw.snapshots || [],
          whitelist: raw.whitelist || [],
        },
      ],
      activeAccountId: 'default',
      theme: raw.theme === 'light' ? 'light' : 'dark',
      pro: { active: false, licenseKey: '', activatedAt: null },
    };
  }

  const accounts = Array.isArray(raw.accounts) && raw.accounts.length > 0
    ? raw.accounts.map((acc) => ({
        ...acc,
        id: String(acc.id || 'default'),
        name: String(acc.name || 'Account'),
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
    aiApiKey: typeof raw.aiApiKey === 'string' ? raw.aiApiKey : '',
    activityLog: raw.activityLog && typeof raw.activityLog === 'object' ? raw.activityLog : {},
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

export async function saveState(state) {
  const payload = normalizeState(state);
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [STORAGE_KEY]: payload });
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export async function clearAllState() {
  if (hasChromeStorage()) {
    await chrome.storage.local.remove([STORAGE_KEY, LEGACY_KEY]);
    return;
  }
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LEGACY_KEY);
}
