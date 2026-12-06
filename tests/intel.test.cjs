const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'content', 'ig_enhance.js'), 'utf8');

let currentPath = '/test_user/';
const noop = () => {};
const fakeEl = () => ({
  style: {},
  dataset: {},
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  querySelector: () => null,
  querySelectorAll: () => [],
  appendChild: noop,
  append: noop,
  addEventListener: noop,
  remove: noop,
});

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  requestAnimationFrame: noop,
  URL,
  CSS: { escape: (s) => String(s) },
  window: {
    location: { get pathname() { return currentPath; } },
    addEventListener: noop,
    innerWidth: 1280,
    innerHeight: 800,
    scrollY: 0,
  },
  document: {
    documentElement: fakeEl(),
    body: fakeEl(),
    head: fakeEl(),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: fakeEl,
    addEventListener: noop,
    getElementById: () => null,
  },
  chrome: {
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener: noop },
    },
    runtime: {
      sendMessage: noop,
      getURL: (p) => `chrome-extension://test/${p}`,
    },
  },
  MutationObserver: class { observe() {} disconnect() {} },
  navigator: { clipboard: { writeText: async () => {} } },
  Node: function () {},
};
sandbox.globalThis = sandbox;

vm.runInNewContext(src, sandbox, { filename: 'ig_enhance.js' });

const {
  detectPrRiskSignals,
  computeProfileIntel,
  computeIntentionalFeedVerdict,
} = sandbox;

function runTests() {
  // 1. pratzzzz__ (real doctor + artist, viral pinned art post) -> NOT PR Risk
  currentPath = '/pratzzzz__/';
  const pratStats = {
    displayName: 'Dr. Pratileema Dutta',
    bioText: 'we, half dust, half deity\nPhotography: @_pdlicht',
    followers: 8864,
    following: 792,
    ratio: 11.2,
    hasMutuals: false,
    externalLinks: [],
    highlightTitles: ['Layouts', 'Toffee&Chuku'],
  };
  const pratGrid = {
    totalTiles: 12,
    reels: 3,
    carousels: 8,
    photos: 1,
    avgLikes: 2800,
    avgComments: 122,
    engagementRate: 33.2,
    spikeDriven: true,
    tileEntries: [
      { isPinned: true, likes: 70000 },
      { isPinned: false, likes: 2800 },
      { isPinned: false, likes: 2400 },
      { isPinned: false, likes: 2500 },
      { isPinned: false, likes: 1247 },
    ],
  };
  const pratPr = detectPrRiskSignals(pratStats, 'painting sketch portrait', pratGrid, false);
  assert.strictEqual(Boolean(pratPr?.isPrRisk), false, 'pratzzzz__ should not be flagged PR Risk');

  // 2. ipss.d (0.9x mutual med student with 1 low-like post) -> NOT PR Risk
  currentPath = '/ipss.d/';
  const ipssStats = {
    displayName: 'ipshita',
    bioText: 'med student',
    followers: 508,
    following: 541,
    ratio: 0.9,
    hasMutuals: true,
    externalLinks: [],
    highlightTitles: [],
  };
  const ipssGrid = {
    totalTiles: 12,
    avgLikes: 187,
    avgComments: 15,
    tileEntries: [
      { isPinned: false, likes: 10 },
      { isPinned: false, likes: 246 },
      { isPinned: false, likes: 210 },
      { isPinned: false, likes: 190 },
    ],
  };
  const ipssPr = detectPrRiskSignals(ipssStats, 'mirror selfie', ipssGrid, true);
  assert.strictEqual(Boolean(ipssPr?.isPrRisk), false, 'ipss.d should not be flagged PR Risk');

  // 3. anoushka.iyer (3.0x university student @uscedu) -> NOT PR Risk
  currentPath = '/anoushka.iyer/';
  const uscStats = {
    displayName: 'anoushka',
    bioText: 'newyorkcity & @uscedu\nanoushkaaiyer1@outlook.com',
    followers: 6230,
    following: 2078,
    ratio: 3.0,
    hasMutuals: false,
    externalLinks: [{ domain: 'pin.it', href: 'https://pin.it/64qJCVNNr' }],
    highlightTitles: [],
  };
  const uscGrid = {
    totalTiles: 12,
    avgLikes: 450,
    avgComments: 60,
    tileEntries: [
      { isPinned: false, likes: 700 },
      { isPinned: false, likes: 480 },
      { isPinned: false, likes: 420 },
      { isPinned: false, likes: 28 },
    ],
  };
  const uscPr = detectPrRiskSignals(uscStats, 'mirror selfie crop top corset', uscGrid, false);
  assert.strictEqual(Boolean(uscPr?.isPrRisk), false, 'anoushka.iyer (@uscedu) should not be flagged PR Risk');

  // 4. specialneedsrosetoy1 (rosetoy + important .coms + Doctor category) -> PR Risk
  currentPath = '/specialneedsrosetoy1/';
  const roseStats = {
    displayName: 'lily',
    bioText: 'Doctor\nLA|20\nsecretly a reddit moderator\nlilibet saunders on the important .coms',
    followers: 53000,
    following: 346,
    ratio: 153.2,
    hasMutuals: false,
    externalLinks: [],
    highlightTitles: ['george', 'me', 'my garden :)', 'my links'],
  };
  const rosePr = detectPrRiskSignals(roseStats, 'bikini', { totalTiles: 12, tileEntries: [] }, false);
  assert.strictEqual(Boolean(rosePr?.isPrRisk), true, 'specialneedsrosetoy1 should be flagged PR Risk');

  // 5. xhazelheartx (Hazelheartxxx everywhere else) -> PR Risk
  currentPath = '/xhazelheartx/';
  const hazelStats = {
    displayName: 'Hazel Heart',
    bioText: 'Oh and Hazelheartxxx everywhere else 😘',
    followers: 97000,
    following: 331,
    ratio: 293.1,
    hasMutuals: false,
    externalLinks: [],
    highlightTitles: [],
  };
  assert.strictEqual(Boolean(detectPrRiskSignals(hazelStats, '', { totalTiles: 8, tileEntries: [] }, false)?.isPrRisk), true);

  // 6. ambujanaik (Exclusives+BTS + syke.club) -> PR Risk
  currentPath = '/ambujanaik/';
  const ambujaStats = {
    displayName: 'Ambuja Naik',
    bioText: 'Fashion • Lifestyle • Jury\nExclusives+BTS',
    followers: 413000,
    following: 327,
    ratio: 1263.0,
    hasMutuals: false,
    externalLinks: [{ domain: 'ambujanaikofficial.syke.club', href: 'https://ambujanaikofficial.syke.club' }],
    highlightTitles: [],
  };
  assert.strictEqual(Boolean(detectPrRiskSignals(ambujaStats, '', { totalTiles: 12, tileEntries: [] }, false)?.isPrRisk), true);

  // 7. bokul_belle_222 (2.7x boudoir active grid) -> PR Risk
  currentPath = '/bokul_belle_222/';
  const bokulStats = {
    displayName: 'Octavia Rose',
    bioText: 'Musings for myself.',
    followers: 8747,
    following: 3259,
    ratio: 2.7,
    hasMutuals: true,
    externalLinks: [],
    highlightTitles: ['AI recreations', 'Club 27'],
  };
  const bokulGrid = {
    totalTiles: 12,
    pinnedAlts: 'mirror lace',
    recentAlts: 'bed smoking mirror lace',
    legacyAlts: '',
    tileEntries: [],
  };
  assert.strictEqual(Boolean(detectPrRiskSignals(bokulStats, 'bed mirror lace', bokulGrid, true)?.isPrRisk), true);

  // 8. _kayverse._ (45.4x Cosplay / Fashion Creator with 3 mutuals) -> Low Follow-Back Value
  currentPath = '/_kayverse._/';
  const kayStats = {
    displayName: 'K.',
    bioText: 'An eye for beauty.',
    followers: 10300,
    following: 227,
    ratio: 45.4,
    hasMutuals: true,
    mutualCount: 3,
    hasMultipleMutuals: true,
    externalLinks: [],
    highlightTitles: ['fitcheck 2.0', 'Me core v2'],
  };
  const kayGrid = { totalTiles: 12, engagementRate: 6.8, engagementTier: { label: '🔥 6.8% ER', tone: 'good' }, tileEntries: [] };
  const kayIntel = computeProfileIntel(kayStats, kayGrid, false, false);
  assert.strictEqual(kayIntel.archetype, 'Cosplay / Fashion Creator');
  const kayVerdict = computeIntentionalFeedVerdict(kayStats, false, false, null, null, false, '', null, kayGrid);
  assert.ok(kayVerdict?.label?.includes('Low Follow-Back Value'), 'Expected Low Follow-Back Value at 45.4x');

  // 9. Legacy-only bold grid (clean pinned + recent, bold legacy only) -> isLegacyOnly, NOT isPrRisk
  currentPath = '/shifted_clean/';
  const legStats = { displayName: 'Clean Now', bioText: 'Travel & coffee', followers: 4000, following: 800, ratio: 5.0, hasMutuals: false, externalLinks: [], highlightTitles: [] };
  const legGrid = { totalTiles: 15, pinnedAlts: 'coffee', recentAlts: 'travel cafe sunset', legacyAlts: 'bikini lingerie', tileEntries: [] };
  const legRes = detectPrRiskSignals(legStats, '', legGrid, false);
  assert.strictEqual(Boolean(legRes?.isLegacyOnly), true);
  assert.strictEqual(Boolean(legRes?.isPrRisk), false);

  // 10. classifyContentPrRisk catches Alcohol, Drugs/Vaping, and Fake News without false positives
  const { classifyContentPrRisk } = sandbox;
  assert.strictEqual(classifyContentPrRisk('Bottle service & tequila shots all night')?.category, 'Alcohol / Drunk Promo');
  assert.strictEqual(classifyContentPrRisk('420 friendly smoke sesh with dab pen')?.category, 'Drugs / Vaping Promo');
  assert.strictEqual(classifyContentPrRisk('Miracle cure doctors hate this! Share before deleted')?.category, 'Fake News / Misinfo');
  assert.strictEqual(classifyContentPrRisk('Morning rounds at AIIMS hospital, then black coffee'), null);

  console.log('ALL_INTEL_TESTS_PASSED (10/10)');
}

runTests();
