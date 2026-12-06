function openRoute(route) {
  const url = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL
    ? chrome.runtime.getURL(`index.html#/${route}`)
    : `../index.html#/${route}`;
  window.location.href = url;
}

const params = new URLSearchParams(window.location.search);
if (params.get('reason') === 'install') {
  const note = document.getElementById('install-note');
  if (note) {
    note.textContent = 'Thanks for installing IG Insights Early Access! All data stays 100% local.';
  }
}

const STORAGE_KEY = 'ig_insights_state_v2';
const nicheSel = document.getElementById('welcome-niche');
const currSel = document.getElementById('welcome-currency');

async function saveWelcomePrefs() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    const res = await chrome.storage.local.get(STORAGE_KEY);
    const cur = res[STORAGE_KEY] || {};
    const niche = nicheSel?.value || 'creator';
    cur.desktopPrefs = {
      ...(cur.desktopPrefs || {}),
      nichePreset: niche,
      uiMode: niche === 'privacy' ? 'simple' : 'studio',
      currency: currSel?.value || 'USD',
    };
    await chrome.storage.local.set({ [STORAGE_KEY]: cur });
  } catch {}
}

nicheSel?.addEventListener('change', saveWelcomePrefs);
currSel?.addEventListener('change', saveWelcomePrefs);

document.getElementById('go-dashboard').addEventListener('click', () => openRoute('dashboard'));
document.getElementById('go-toolkit').addEventListener('click', () => openRoute('toolkit'));
