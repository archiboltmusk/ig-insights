import { loadState, updateState } from './src/storage.js';
import { computeAnalysis } from './src/parser.js';
import { computePersonalPaBrief, getLocalDateKey } from './src/pa.js';
import { applyStatePatch } from './src/state_patch.js';
import './content/raga_engine.js';
import './content/odyssey_core.js';

function openExtensionPath(path) {
  const url = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL
    ? chrome.runtime.getURL(path)
    : path;

  if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
    chrome.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function renderAccountTracker(state) {
  const activeAccount =
    state.accounts.find((a) => a.id === state.activeAccountId) || state.accounts[0];
  const sorted = [...(activeAccount?.snapshots || [])].sort((a, b) => b.createdAt - a.createdAt);
  const current = sorted[0] || null;
  const previous = sorted[1] || null;

  const paSub = document.getElementById('pa-hud-sub');
  const paBadge = document.getElementById('pa-hud-badge');
  if (paSub && activeAccount) {
    const brief = computePersonalPaBrief(activeAccount, state);
    const queued = (activeAccount.jarvisQueue || []).filter((q) => !q.used).length;
    paSub.textContent = `PR ${brief.prScore}/100 · Craft ${brief.craftScore ?? brief.popularityScore}/100 · ${queued}/3 drafts`;
    if (paBadge) paBadge.textContent = brief.prRiskCount > 0 ? `${brief.prRiskCount} PR` : 'READY';
  }

  const trackerSub = document.getElementById('tracker-sub');
  const trackerBadge = document.getElementById('tracker-badge');
  if (state.pro?.active && trackerBadge) {
    trackerBadge.textContent = 'ACTIVE';
  }

  const cmdRow = document.getElementById('popup-cmd-row');
  const guidedBtn = document.getElementById('popup-guided-btn');
  const inspectBtn = document.getElementById('popup-inspect-btn');

  if (!current) {
    if (trackerSub) trackerSub.textContent = 'New and lost followers, CSV export';
    if (cmdRow) cmdRow.style.display = 'none';
    return;
  }

  const analysis = computeAnalysis(current, previous, activeAccount.whitelist);
  const doneSet = new Set(activeAccount.doneUnfollowed || []);
  const doneCount = doneSet.size;
  const nowMs = Date.now();
  const hrPace = (Array.isArray(activeAccount.unfollowPaceLog) ? activeAccount.unfollowPaceLog : []).filter((t) => nowMs - t <= 3600000).length;
  const prCount = Object.keys(activeAccount.prFlags || {}).filter((u) => !doneSet.has(u)).length;
  const notBackCount = Math.max(0, analysis.notFollowingBack.length - doneCount);
  if (trackerSub) {
    trackerSub.textContent = `${notBackCount} not back · ${prCount} PR · Pace ${hrPace}/25 hr`;
  }

  if (cmdRow) cmdRow.style.display = 'flex';
  if (guidedBtn) {
    const wlSet = new Set(activeAccount.whitelist || []);
    const followerSet = new Set((current.followers || []).map((u) => u.username));
    const nowSeven = Date.now() - 7 * 86400000;
    const taggedUnf = Object.entries(activeAccount.tags || {})
      .filter(([u, t]) => t === 'Unfollow' && !doneSet.has(u) && !wlSet.has(u) && !followerSet.has(u))
      .map(([u]) => u);
    const overdueUnf = Object.entries(activeAccount.followedAt || {})
      .filter(([u, ts]) => ts && ts <= nowSeven && !doneSet.has(u) && !wlSet.has(u) && !followerSet.has(u) && !taggedUnf.includes(u))
      .map(([u]) => u);
    const queue = [...taggedUnf, ...overdueUnf].slice(0, 25);
    if (queue.length === 0) {
      guidedBtn.disabled = true;
      guidedBtn.style.opacity = '0.5';
      guidedBtn.textContent = '🎯 Guided (0)';
    } else {
      guidedBtn.disabled = false;
      guidedBtn.style.opacity = '1';
      guidedBtn.textContent = `🎯 Guided (${queue.length})`;
      guidedBtn.onclick = async () => {
        await updateState((latest) => {
          const acc = latest.accounts.find((a) => a.id === latest.activeAccountId) || latest.accounts[0];
          if (!acc) return false;
          acc.guidedCleanupQueue = queue;
        });
        const url = `https://www.instagram.com/${encodeURIComponent(queue[0])}/?ig_guided=1`;
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url, active: true });
        else window.open(url, '_blank', 'noopener,noreferrer');
      };
    }
  }
  if (inspectBtn) {
    const unscanned = analysis.notFollowingBack
      .filter((u) => !doneSet.has(u.username) && typeof activeAccount.profileHistory?.[u.username]?.isPrivate !== 'boolean')
      .slice(0, 5);
    if (unscanned.length === 0) {
      inspectBtn.disabled = true;
      inspectBtn.style.opacity = '0.5';
    } else {
      inspectBtn.disabled = false;
      inspectBtn.style.opacity = '1';
      inspectBtn.onclick = () => {
        unscanned.forEach((u) => {
          if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url: u.href, active: false });
          else window.open(u.href, '_blank', 'noopener,noreferrer');
        });
      };
    }
  }
}

async function queryRagaStatus(odysseyPrefs) {
  const rApi = globalThis.__odysseyRaga;
  const ragaId = odysseyPrefs?.ragaOverride || 'auto';
  const fallbackRaga = rApi?.getPraharRaga?.(new Date().getHours(), ragaId) || { name: 'Prahar Raga' };
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_STATUS', ragaId });
      if (res && res.supported !== false) {
        return { playing: Boolean(res.playing), raga: res.raga || fallbackRaga };
      }
    } catch {}
  }
  return { playing: Boolean(rApi?.isRagaPlaying?.()), raga: fallbackRaga };
}

async function initPopup() {
  const versionEl = document.getElementById('popup-version');
  if (versionEl && typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
    versionEl.textContent = `v${chrome.runtime.getManifest().version}`;
  }

  const state = await loadState();
  const prefs = state.desktopPrefs || {};
  const odyPrefs = state.odysseyPrefs || {};

  const syncPrefToggles = (nextPrefs = {}) => {
    document.querySelectorAll('.pref-toggle').forEach((input) => {
      const key = input.dataset.pref;
      input.checked = Boolean(nextPrefs[key]);
    });
  };

  const resetHudBtn = document.getElementById('popup-reset-hud');
  if (resetHudBtn) {
    resetHudBtn.addEventListener('click', async () => {
      const core = globalThis.__odysseyCore;
      const patch = core?.buildResetHudPatch?.() || {
        desktopPrefsPatch: { creatorDrawer: true, zappedSelectors: [] },
        odysseyPrefsPatch: { uiDensity: 'balanced' },
      };
      const next = await updateState((latest) => {
        latest.desktopPrefs = { ...(latest.desktopPrefs || {}), ...patch.desktopPrefsPatch };
        latest.odysseyPrefs = { ...(latest.odysseyPrefs || {}), ...patch.odysseyPrefsPatch };
      });
      syncPrefToggles(next.desktopPrefs || {});
      resetHudBtn.textContent = '✓ Restored';
      setTimeout(() => { resetHudBtn.textContent = '↺ Reset HUD'; }, 1400);
    });
  }

  const modeBtns = Array.from(document.querySelectorAll('.popup-mode-btn'));
  const syncModeBtns = (activeMode) => {
    modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === activeMode));
  };
  syncModeBtns(odyPrefs.userMode || 'creator');
  modeBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const modeId = btn.dataset.mode || 'creator';
      const core = globalThis.__odysseyCore;
      const applied = core?.applyOnboardingMode?.(modeId, odyPrefs.nicheKeywords || []) || {
        odysseyPrefsPatch: { onboardingDone: true, userMode: modeId },
        desktopPrefsPatch: {},
      };
      const next = await updateState((latest) => {
        latest.odysseyPrefs = { ...(latest.odysseyPrefs || {}), ...applied.odysseyPrefsPatch };
        latest.desktopPrefs = { ...(latest.desktopPrefs || {}), ...applied.desktopPrefsPatch };
      });
      syncModeBtns(next.odysseyPrefs?.userMode || modeId);
      syncPrefToggles(next.desktopPrefs || {});
    });
  });

  const accSelect = document.getElementById('popup-account-select');
  if (accSelect && state.accounts.length > 1) {
    accSelect.style.display = 'block';
    accSelect.innerHTML = '';
    state.accounts.forEach((acc) => {
      const opt = document.createElement('option');
      opt.value = acc.id;
      opt.textContent = acc.name;
      opt.selected = acc.id === state.activeAccountId;
      accSelect.appendChild(opt);
    });
    accSelect.addEventListener('change', async () => {
      const next = await updateState((latest) => {
        latest.activeAccountId = accSelect.value;
      });
      renderAccountTracker(next);
    });
  }

  // Odyssey Quick Controls
  const ragaBtn = document.getElementById('popup-raga-btn');
  const syncRagaBtn = (playing, raga) => {
    if (!ragaBtn) return;
    ragaBtn.classList.toggle('active', Boolean(playing));
    ragaBtn.textContent = playing ? `◉ ${raga?.name || 'Raga'}` : `◎ ${raga?.name || 'Raga'}`;
  };
  const initialRaga = await queryRagaStatus(odyPrefs);
  syncRagaBtn(initialRaga.playing, initialRaga.raga);

  if (ragaBtn) {
    ragaBtn.addEventListener('click', async () => {
      const cur = await loadState();
      const o = cur.odysseyPrefs || {};
      const opts = {
        ragaId: o.ragaOverride || 'auto',
        volume: Number.isFinite(Number(o.ragaVolume)) ? Number(o.ragaVolume) : 0.18,
        droneOnly: o.ragaMode === 'drone',
      };
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          const res = await chrome.runtime.sendMessage({ type: 'ODYSSEY_RAGA_TOGGLE', hour: new Date().getHours(), ...opts });
          if (res && res.supported !== false) {
            syncRagaBtn(res.playing, res.raga);
            return;
          }
        } catch {}
      }
      const rApi = globalThis.__odysseyRaga;
      if (rApi?.toggleRagaAudio) {
        const out = rApi.toggleRagaAudio(new Date().getHours(), opts);
        syncRagaBtn(out.playing, out.raga);
      }
    });
  }

  const personaSel = document.getElementById('popup-persona-select');
  if (personaSel) {
    personaSel.value = ['eddie', 'hank', 'stoic'].includes(odyPrefs.truthPersona) ? odyPrefs.truthPersona : 'eddie';
    personaSel.addEventListener('change', async () => {
      await updateState((latest) => {
        latest.odysseyPrefs = { ...(latest.odysseyPrefs || {}), truthPersona: personaSel.value };
      });
    });
  }

  const firewallBtn = document.getElementById('popup-firewall-toggle');
  const syncFirewallBtn = (on) => {
    if (!firewallBtn) return;
    firewallBtn.classList.toggle('active', on);
    firewallBtn.textContent = on ? '🛡 Firewall ON' : '🛡 Firewall OFF';
  };
  syncFirewallBtn(odyPrefs.signalFirewall !== false);
  if (firewallBtn) {
    firewallBtn.addEventListener('click', async () => {
      const next = await updateState((latest) => {
        const curOn = latest.odysseyPrefs?.signalFirewall !== false;
        latest.odysseyPrefs = { ...(latest.odysseyPrefs || {}), signalFirewall: !curOn };
      });
      syncFirewallBtn(next.odysseyPrefs?.signalFirewall !== false);
    });
  }

  const jargonBtn = document.getElementById('popup-jargon-toggle');
  const syncJargonBtn = (on) => {
    if (!jargonBtn) return;
    jargonBtn.classList.toggle('active', on);
    jargonBtn.textContent = on ? '⚡ Jargon-Free ON' : '⚡ Jargon-Free OFF';
  };
  syncJargonBtn(odyPrefs.jargonFree !== false);
  if (jargonBtn) {
    jargonBtn.addEventListener('click', async () => {
      const next = await updateState((latest) => {
        const curOn = latest.odysseyPrefs?.jargonFree !== false;
        latest.odysseyPrefs = { ...(latest.odysseyPrefs || {}), jargonFree: !curOn };
      });
      syncJargonBtn(next.odysseyPrefs?.jargonFree !== false);
    });
  }

  const logWinBtn = document.getElementById('popup-log-win-btn');
  const winRow = document.getElementById('popup-win-row');
  const winInput = document.getElementById('popup-win-input');
  const winSave = document.getElementById('popup-win-save');
  if (logWinBtn && winRow && winInput && winSave) {
    logWinBtn.addEventListener('click', () => {
      winRow.classList.toggle('open');
      if (winRow.classList.contains('open')) winInput.focus();
    });
    const commitWin = async () => {
      const title = winInput.value.trim();
      if (!title) return;
      const next = await updateState((latest) => {
        const outcome = applyStatePatch(latest, {
          op: 'logProofOfWork',
          title,
          category: 'craft',
          date: getLocalDateKey(),
        }, Date.now());
        return outcome.changed;
      });
      winInput.value = '';
      winRow.classList.remove('open');
      logWinBtn.textContent = '✓ Logged';
      renderAccountTracker(next);
      setTimeout(() => { logWinBtn.textContent = '+ Win'; }, 1400);
    };
    winSave.addEventListener('click', commitWin);
    winInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commitWin();
    });
  }

  document.querySelectorAll('.pref-toggle').forEach((input) => {
    const key = input.dataset.pref;
    input.checked = Boolean(prefs[key]);
    input.addEventListener('change', async () => {
      await updateState((latest) => {
        const nextPrefs = { ...(latest.desktopPrefs || {}), [key]: input.checked };
        if (key === 'focusMode' && !input.checked) {
          nextPrefs.hideReels = false;
          nextPrefs.hideExplore = false;
        }
        latest.desktopPrefs = nextPrefs;
      });
    });
  });

  renderAccountTracker(state);

  const paCard = document.getElementById('open-pa');
  if (paCard) {
    paCard.addEventListener('click', () => openExtensionPath('index.html#/pa'));
    paCard.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') openExtensionPath('index.html#/pa');
    });
  }

  const briefBtn = document.getElementById('popup-brief-btn');
  if (briefBtn) {
    briefBtn.addEventListener('click', () => {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: 'JARVIS_BRIEF_NOW' });
        briefBtn.textContent = '✓ Sent!';
        setTimeout(() => { briefBtn.textContent = '🔔 Trigger Brief'; }, 1500);
      }
    });
  }

  const dealsBtn = document.getElementById('popup-deals-btn');
  if (dealsBtn) {
    dealsBtn.addEventListener('click', () => openExtensionPath('index.html#/deals'));
  }

  const dashCard = document.getElementById('open-dashboard');
  dashCard.addEventListener('click', () => openExtensionPath('index.html#/dashboard'));
  dashCard.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') openExtensionPath('index.html#/dashboard');
  });

  const timerSel = document.getElementById('popup-focus-timer');
  if (timerSel) {
    timerSel.value = String(Number(prefs.focusTimerMinutes) || 0);
    timerSel.addEventListener('change', async () => {
      await updateState((latest) => {
        latest.desktopPrefs = { ...(latest.desktopPrefs || {}), focusTimerMinutes: Number(timerSel.value) || 0 };
      });
    });
  }

  const uiModeSel = document.getElementById('popup-ui-mode');
  if (uiModeSel) {
    uiModeSel.value = prefs.uiMode === 'simple' ? 'simple' : 'studio';
    uiModeSel.addEventListener('change', async () => {
      await updateState((latest) => {
        latest.desktopPrefs = { ...(latest.desktopPrefs || {}), uiMode: uiModeSel.value };
      });
    });
  }

  const currencySel = document.getElementById('popup-currency');
  if (currencySel) {
    currencySel.value = ['USD', 'INR', 'EUR', 'GBP'].includes(prefs.currency) ? prefs.currency : 'USD';
    currencySel.addEventListener('change', async () => {
      await updateState((latest) => {
        latest.desktopPrefs = { ...(latest.desktopPrefs || {}), currency: currencySel.value };
      });
    });
  }

  document.getElementById('open-settings').addEventListener('click', () => openExtensionPath('index.html#/toolkit'));
  const bugBtn = document.getElementById('popup-bug-report');
  if (bugBtn) {
    bugBtn.addEventListener('click', async () => {
      let report = `Extension: Odyssey — Craft & Social PA v${chrome.runtime?.getManifest?.()?.version || '18.0.0'}\nOpen an instagram.com tab to include live selector health.`;
      try {
        if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab?.id && /instagram\.com/i.test(tab.url || '')) {
            const res = await chrome.tabs.sendMessage(tab.id, { type: 'IG_SELECTOR_HEALTH' });
            if (res?.report) report = res.report;
          }
        }
      } catch {}
      try {
        const health = (await chrome.storage.local.get('ig_insights_health_v1'))?.ig_insights_health_v1 || {};
        const recent = Object.entries(health).map(([task, value]) => `${task}: ${value.ok ? 'OK' : value.message} (${new Date(value.at).toLocaleString()})`);
        if (recent.length) report += `\n\nRecent background status:\n${recent.join('\n')}`;
      } catch {}
      try {
        await navigator.clipboard.writeText(report);
        bugBtn.textContent = '✓ Copied';
        setTimeout(() => { bugBtn.textContent = 'Diagnostics'; }, 1500);
      } catch {}
    });
  }
  document.getElementById('open-import').addEventListener('click', () => openExtensionPath('index.html#/import'));

  // 24h non-blocking update check for GitHub / sideloaded installs
  (async () => {
    try {
      const curVer = chrome.runtime?.getManifest?.()?.version || '18.0.0';
      const cacheKey = 'ig_insights_update_check';
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      let latestVer = cached && (Date.now() - cached.at < 86400000) ? cached.version : '';
      if (!latestVer) {
        const res = await fetch('https://raw.githubusercontent.com/archiboltmusk/ig-insights/main/manifest.json');
        if (res.ok) {
          const remote = await res.json();
          latestVer = remote?.version || '';
          localStorage.setItem(cacheKey, JSON.stringify({ version: latestVer, at: Date.now() }));
        }
      }
      if (latestVer && latestVer !== curVer) {
        const verEl = document.querySelector('.version');
        if (verEl) {
          const pill = document.createElement('a');
          pill.href = 'https://github.com/archiboltmusk/ig-insights/releases/latest';
          pill.target = '_blank';
          pill.rel = 'noopener noreferrer';
          pill.textContent = `⬆ v${latestVer}`;
          pill.style.cssText = 'margin-left:6px;padding:2px 6px;border-radius:999px;background:rgba(255,255,255,0.14);color:#f5f5f7;font-size:10px;font-weight:700;text-decoration:none;';
          verEl.appendChild(pill);
        }
      }
    } catch {}
  })();

  // Silent selector health watchdog on active instagram.com tab
  (async () => {
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs?.query && bugBtn) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id && /instagram\.com/i.test(tab.url || '')) {
          const res = await chrome.tabs.sendMessage(tab.id, { type: 'IG_SELECTOR_HEALTH' });
          if (res?.report && /\b(0|MISSING)\b/i.test(res.report)) {
            bugBtn.textContent = '⚠ Selector Drift';
            bugBtn.style.color = '#fbbf24';
          }
        }
      }
    } catch {}
  })();
}

initPopup();
