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

document.getElementById('go-dashboard').addEventListener('click', () => openRoute('dashboard'));
document.getElementById('go-toolkit').addEventListener('click', () => openRoute('toolkit'));
