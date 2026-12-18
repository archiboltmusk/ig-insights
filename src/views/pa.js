import { escapeHtml, formatDateTime } from '../utils/dom.js';
import { computeCrossPlatformPaSummary, computeTimelineChurnStats } from '../pa.js';
import { buildMorningJarvisBrief, buildPrDeescalationPlaybook, formatWebhookPayload } from '../jarvis.js';
import { PLATFORM_LABELS, sanitizeBackupState, recordActionHistory } from '../storage.js';
import { encryptVault } from '../utils/vault.js';

function formatRelativeTime(ts) {
  if (!ts) return 'Not yet synced';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function renderSuggestionCard(item) {
  const badgeColor = item.priority === 'High'
    ? 'border-color:var(--danger); color:var(--danger);'
    : item.priority === 'Medium'
      ? 'border-color:var(--warning); color:var(--warning);'
      : 'border-color:var(--success); color:var(--success);';

  const actionBtn = item.external
    ? `<a href="${escapeHtml(item.route)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary">${escapeHtml(item.ctaLabel)}</a>`
    : `<button type="button" class="btn btn-sm btn-primary pa-action-btn" data-route="${escapeHtml(item.route)}" data-tab="${escapeHtml(item.tab || '')}">${escapeHtml(item.ctaLabel)}</button>`;

  return `
    <div class="user-row" style="align-items:flex-start; gap:12px;">
      <div style="min-width:0; flex:1;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="policy-pill" style="${badgeColor}">${escapeHtml(item.priority)}</span>
          <strong style="font-size:13px;">${escapeHtml(item.title)}</strong>
        </div>
        <div class="user-meta" style="margin-top:4px;">${escapeHtml(item.detail)}</div>
        <div class="user-meta" style="margin-top:4px; color:var(--accent);">${escapeHtml(item.impact)}</div>
      </div>
      <div class="user-actions">
        ${actionBtn}
        <button type="button" class="btn btn-sm pa-dismiss-tip-btn" data-tip-id="${escapeHtml(item.id)}" title="Snooze this suggestion for 7 days">×</button>
      </div>
    </div>
  `;
}

export function renderPa({ account, state, profileCache, aiStrategy, aiSource, crossPack, crossPackSource, renderBanner }) {
  const jb = buildMorningJarvisBrief(account, state, profileCache);
  const brief = jb.brief;
  const crossSummary = computeCrossPlatformPaSummary(state, profileCache);
  const paPrefs = state.paPrefs || { autoShowOwnProfilePa: true, badgeAlerts: true };
  const jarvisPrefs = state.jarvisPrefs || {};
  const own = brief.ownMonitor;
  const platLabel = PLATFORM_LABELS[brief.platform] || brief.platform.toUpperCase();
  const queue = (account.jarvisQueue || []).filter((q) => !q.used);
  const playbook = buildPrDeescalationPlaybook(account.name || 'creator');
  const oPrefs = state.odysseyPrefs || { jargonFree: true, signalFirewall: true, tmdbApiKey: '', customDirectoryUrl: '', customDirectoryKey: '' };
  const lp = state.launchpad || { niche: '', pillars: ['', '', ''], startedAt: 0, dailyLog: {}, scriptDraft: { hook: '', value: '', cta: '', hashtags: '' } };
  const lpDraft = lp.scriptDraft || { hook: '', value: '', cta: '', hashtags: '' };
  const lpDateKey = (offsetDays = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const lpTodayKey = lpDateKey(0);
  const lpTodayChecks = new Set(Array.isArray(lp.dailyLog?.[lpTodayKey]) ? lp.dailyLog[lpTodayKey] : []);
  const lpDays = Array.from({ length: 30 }, (_, i) => {
    const key = lpDateKey(i - 29);
    const doneCount = Array.isArray(lp.dailyLog?.[key]) ? lp.dailyLog[key].length : 0;
    return { key, doneCount, isToday: i === 29 };
  });
  const lpActiveDays = lpDays.filter((d) => d.doneCount > 0).length;
  let lpStreak = 0;
  let lpMissedInRow = 0;
  for (let i = lpDays.length - 1; i >= 0; i -= 1) {
    if (lpDays[i].doneCount > 0) {
      lpStreak += 1;
      lpMissedInRow = 0;
    } else if (i === lpDays.length - 1) {
      continue;
    } else {
      lpMissedInRow += 1;
      if (lpMissedInRow >= 2) break;
    }
  }
  const lpProgressPct = Math.min(100, Math.round((lpActiveDays / 30) * 100));
  const lpHookLen = (lpDraft.hook || '').trim().length;
  const lpTagCount = ((lpDraft.hashtags || '').match(/#[a-z0-9_]+/gi) || []).length;
  const lpSlopTerms = ['game-changer', 'game changer', 'unlock', 'delve', 'tapestry', 'leverage', 'synergy', 'dive deep', 'secret sauce', 'level up', 'paradigm shift', 'supercharge', 'revolutionize'];
  const lpFullText = [lpDraft.hook, lpDraft.value, lpDraft.cta, lpDraft.hashtags].filter(Boolean).join('\n').toLowerCase();
  const lpSlopHits = lpSlopTerms.filter((t) => lpFullText.includes(t));
  const lpFoldPreview = (lpDraft.hook || 'Your opening hook appears here before the "...more" cut.').trim();
  const lpFoldCut = lpFoldPreview.length > 125 ? `${lpFoldPreview.slice(0, 125)}… more` : lpFoldPreview;
  const lpPreScore = Math.max(0, Math.min(100,
    100
    - (lpHookLen === 0 ? 30 : lpHookLen > 125 ? 18 : 0)
    - ((lpDraft.value || '').trim().length === 0 ? 20 : 0)
    - ((lpDraft.cta || '').trim().length === 0 ? 15 : 0)
    - (lpTagCount > 5 ? 12 : 0)
    - (lpSlopHits.length * 12)
  ));

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Action Center (${escapeHtml(account.name)}) <span class="policy-pill" style="vertical-align:middle; margin-left:6px;">${escapeHtml(platLabel)}</span></h1>
        <p class="page-subtitle">
          ${escapeHtml(brief.greeting)} · Press <code>Cmd+Shift+J</code> anywhere on social media ·
          <span style="color:${brief.lastMonitoredAt ? '#30d158' : 'var(--text-muted)'};">
            ● Monitor ${brief.lastMonitoredAt ? `Active (${escapeHtml(formatRelativeTime(brief.lastMonitoredAt))})` : 'Waiting for site visit'}
          </span>
        </p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="jarvis-speak-btn" class="btn" type="button">Speak Brief</button>
        <button id="jarvis-notify-btn" class="btn" type="button">Trigger Briefing</button>
        <a href="https://www.instagram.com/notifications/?ig_live_check=1" target="_blank" rel="noopener noreferrer" class="btn">Sync Live ↗</a>
        <button id="pa-generate-plan-btn" class="btn btn-primary" type="button">Generate Today's PA Plan</button>
      </div>
    </div>

    ${renderBanner()}

    <div class="card" style="margin-bottom:16px;">
      <div class="clean-card-head">
        <div>
          <h3 class="clean-card-title" style="margin:0;">30-Day Launchpad</h3>
          <div class="user-meta">One niche, 3 daily habits, and a pre-flight Reel hook &amp; safe-zone check before you post.</div>
        </div>
        <div class="pill-row">
          <span class="neutral-pill">Day <strong>${lpActiveDays}/30</strong></span>
          <span class="neutral-pill">Streak <strong>${lpStreak}d</strong></span>
          <span class="neutral-pill">Pre-flight <strong>${lpPreScore}/100</strong></span>
        </div>
      </div>

      <div style="width:100%; height:6px; border-radius:999px; background:var(--bg-hover); overflow:hidden; margin-bottom:14px;">
        <div style="width:${lpProgressPct}%; height:100%; background:var(--accent-grad); border-radius:999px; transition:width 0.25s ease;"></div>
      </div>

      <div class="two-col-grid" style="margin-bottom:0;">
        <div>
          <div class="section-eyebrow">Sprint Tracker</div>
          <input id="lp-niche-input" type="text" class="input" style="width:100%; margin-bottom:8px;" value="${escapeHtml(lp.niche || '')}" placeholder="Your 1 niche (e.g., Minimal desk setups &amp; deep work)">
          <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; margin-bottom:12px;">
            <input type="text" class="input lp-pillar-input" data-idx="0" value="${escapeHtml(lp.pillars?.[0] || '')}" placeholder="Pillar 1">
            <input type="text" class="input lp-pillar-input" data-idx="1" value="${escapeHtml(lp.pillars?.[1] || '')}" placeholder="Pillar 2">
            <input type="text" class="input lp-pillar-input" data-idx="2" value="${escapeHtml(lp.pillars?.[2] || '')}" placeholder="Pillar 3">
          </div>
          <div class="hairline-list" style="margin-bottom:12px;">
            <label class="hairline-row" style="cursor:pointer;">
              <span>1 Reel or Carousel shipped</span>
              <input type="checkbox" class="lp-daily-check" data-task="post" ${lpTodayChecks.has('post') ? 'checked' : ''}>
            </label>
            <label class="hairline-row" style="cursor:pointer;">
              <span>3 thoughtful comments on peer creators</span>
              <input type="checkbox" class="lp-daily-check" data-task="comments" ${lpTodayChecks.has('comments') ? 'checked' : ''}>
            </label>
            <label class="hairline-row" style="cursor:pointer;">
              <span>1 Story check-in or poll prompt</span>
              <input type="checkbox" class="lp-daily-check" data-task="story" ${lpTodayChecks.has('story') ? 'checked' : ''}>
            </label>
          </div>
          <div class="section-eyebrow">Last 30 Days (Never Miss Twice)</div>
          <div class="heatmap-grid" aria-label="30-day sprint heatmap">
            ${lpDays.map((d) => {
              const lvl = d.doneCount >= 3 ? 'l3' : d.doneCount === 2 ? 'l2' : d.doneCount === 1 ? 'l1' : '';
              return `<span class="heatmap-cell ${lvl}" title="${escapeHtml(d.key)}: ${d.doneCount}/3 completed" style="${d.isToday ? 'outline:1.5px solid var(--accent); outline-offset:1px;' : ''}"></span>`;
            }).join('')}
          </div>
        </div>

        <div>
          <div class="section-eyebrow">3-Beat Reel Hook &amp; Pre-Flight</div>
          <div style="display:grid; grid-template-columns:minmax(0, 1fr) 128px; gap:12px; align-items:start;">
            <div style="display:flex; flex-direction:column; gap:8px;">
              <div>
                <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text-muted); margin-bottom:4px;">
                  <span>0–2s Hook</span>
                  <span id="lp-hook-count" style="color:${lpHookLen > 125 ? 'var(--warning)' : 'var(--text-muted)'}; font-variant-numeric:tabular-nums;">${lpHookLen}/125</span>
                </div>
                <input id="lp-hook-input" type="text" class="input" style="width:100%;" value="${escapeHtml(lpDraft.hook || '')}" placeholder="Stop losing reach in the first 2 seconds...">
              </div>
              <textarea id="lp-value-input" class="input" rows="3" style="width:100%; font-family:inherit; resize:vertical;" placeholder="3–20s Value / tension loop (short, punchy lines)">${escapeHtml(lpDraft.value || '')}</textarea>
              <input id="lp-cta-input" type="text" class="input" style="width:100%;" value="${escapeHtml(lpDraft.cta || '')}" placeholder="Final 3s prompt (e.g., Save this for your next post)">
              <div>
                <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text-muted); margin-bottom:4px;">
                  <span>Hashtags (keep to 3–5 focused tags)</span>
                  <span id="lp-tag-count" style="color:${lpTagCount > 5 ? 'var(--warning)' : 'var(--text-muted)'}; font-variant-numeric:tabular-nums;">${lpTagCount}/5</span>
                </div>
                <input id="lp-tags-input" type="text" class="input" style="width:100%;" value="${escapeHtml(lpDraft.hashtags || '')}" placeholder="#creator #reels #workflow">
              </div>
              <div style="padding:8px 10px; border-radius:10px; background:var(--bg-elevated); border:1px solid var(--border-subtle); font-size:11.5px; color:var(--text-muted);">
                <strong style="color:var(--text);">125-char fold:</strong> <span id="lp-fold-preview">${escapeHtml(lpFoldCut)}</span>
              </div>
              <div id="lp-slop-note" class="user-meta" style="color:${lpSlopHits.length ? 'var(--warning)' : 'var(--success)'};">
                ${lpSlopHits.length ? `AI-slop phrases found: ${escapeHtml(lpSlopHits.slice(0, 3).join(', '))}` : 'Clean copy — no AI-slop filler detected.'}
              </div>
              <div class="compact-field-row">
                <button id="lp-strip-slop-btn" type="button" class="btn btn-sm">Strip Slop</button>
                <button id="lp-copy-caption-btn" type="button" class="btn btn-sm">Copy Caption</button>
                <button id="lp-send-draft-btn" type="button" class="btn btn-sm btn-primary">Save to Draft</button>
              </div>
            </div>

            <div aria-label="9:16 Reels safe-zone preview" style="position:relative; width:128px; aspect-ratio:9 / 16; border-radius:16px; background:linear-gradient(180deg, rgba(10,132,255,0.22) 0%, rgba(20,24,34,0.92) 100%); border:1px solid var(--border); overflow:hidden; flex-shrink:0;">
              <div style="position:absolute; top:0; left:0; right:0; height:12%; background:rgba(255,69,58,0.18); border-bottom:1px dashed rgba(255,69,58,0.5); font-size:8.5px; color:rgba(255,255,255,0.75); display:grid; place-items:center;">Top UI</div>
              <div style="position:absolute; top:12%; bottom:24%; left:6%; right:20%; display:flex; align-items:center; justify-content:center; padding:6px; text-align:center; border:1px dashed rgba(48,209,88,0.75); border-radius:8px; font-size:9.5px; font-weight:600; line-height:1.25; color:#f5f5f7; overflow:hidden; word-break:break-word;">
                <span id="lp-safezone-text">${escapeHtml(lpFoldPreview.slice(0, 72))}</span>
              </div>
              <div style="position:absolute; top:38%; bottom:24%; right:0; width:18%; background:rgba(255,159,10,0.18); border-left:1px dashed rgba(255,159,10,0.55); font-size:8px; color:rgba(255,255,255,0.75); display:grid; place-items:center; writing-mode:vertical-rl;">Rail</div>
              <div style="position:absolute; bottom:0; left:0; right:0; height:24%; background:rgba(255,69,58,0.2); border-top:1px dashed rgba(255,69,58,0.55); font-size:8.5px; color:rgba(255,255,255,0.78); display:grid; place-items:center; text-align:center; padding:2px;">Caption Dead Zone</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div style="margin-bottom:10px;">
        <strong>Signal Firewall &amp; Focus Guard</strong>
        <div class="user-meta">Keep your feed clean, strip metric jargon, and manage your encrypted vault.</div>
      </div>
      <div class="user-list">
        <div class="user-row">
          <div>
            <div class="username">Jargon-Free Mode</div>
            <div class="user-meta">Translate metric jargon into plain human reality across profile cards and briefings.</div>
          </div>
          <input type="checkbox" id="odyssey-jargon-toggle" ${oPrefs.jargonFree !== false ? 'checked' : ''}>
        </div>
        <div class="user-row">
          <div>
            <div class="username">Signal Firewall</div>
            <div class="user-meta">Collapse low-value celebrity, gossip, and distraction accounts behind a monochrome veil.</div>
          </div>
          <input type="checkbox" id="odyssey-firewall-toggle" ${oPrefs.signalFirewall !== false ? 'checked' : ''}>
        </div>
        <div class="user-row">
          <div>
            <div class="username">Intentional Scroll Gate (/reels &amp; /explore)</div>
            <div class="user-meta">Require a 5-second breath pause before entering Reels or Explore.</div>
          </div>
          <input type="checkbox" id="odyssey-gate-toggle" ${state.desktopPrefs?.intentionalGate ? 'checked' : ''}>
        </div>
        <div class="user-row" style="flex-direction:column; align-items:stretch; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <div class="username">Signal Firewall Manager (${Object.values(state.signalCache || {}).filter((v) => v?.blocked).length} cached blocks)</div>
              <div class="user-meta">Manage permanent Allowlist &amp; Blocklist handles, or export an AES-256 encrypted backup.</div>
            </div>
            <button id="odyssey-vault-export-btn" type="button" class="btn btn-sm">Export Encrypted Vault</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <input id="odyssey-firewall-handle" type="text" class="input" style="flex:1; min-width:160px;" placeholder="@handle to allow or block">
            <button id="odyssey-allow-add-btn" type="button" class="btn btn-sm">+ Allowlist</button>
            <button id="odyssey-block-add-btn" type="button" class="btn btn-sm">+ Blocklist</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${(oPrefs.signalAllowlist || []).map((h) => `<button type="button" class="btn btn-sm odyssey-allow-rm-btn" data-handle="${escapeHtml(h)}" title="Remove from Allowlist">@${escapeHtml(h)} ×</button>`).join('')}
            ${(oPrefs.signalBlocklist || []).map((h) => `<button type="button" class="btn btn-sm btn-danger odyssey-block-rm-btn" data-handle="${escapeHtml(h)}" title="Remove from Blocklist">@${escapeHtml(h)} ×</button>`).join('')}
          </div>
          <details><summary class="user-meta">Recent automated flags — review and clear</summary>
            <div style="display:grid; gap:6px; margin-top:8px;">
              ${Object.entries(state.signalCache || {}).filter(([, v]) => v?.blocked).slice(-8).reverse().map(([h, v]) => `<div class="user-row"><span>@${escapeHtml(h)} · ${escapeHtml(v.reason || 'Matched a filter')}</span><button type="button" class="btn btn-sm odyssey-cache-allow-btn" data-handle="${escapeHtml(h)}">Allow &amp; clear</button></div>`).join('') || '<span class="user-meta">No cached flags to review.</span>'}
            </div>
          </details>
        </div>
        <div class="user-row" style="flex-direction:column; align-items:stretch; gap:6px;">
          <div class="username">Optional Directory Enrichment (TMDB / Custom Directory API)</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:8px;">
            <input id="odyssey-tmdb-key" type="password" class="input" value="${escapeHtml(oPrefs.tmdbApiKey || '')}" placeholder="TMDB API Key (optional)">
            <input id="odyssey-dir-url" type="url" class="input" value="${escapeHtml(oPrefs.customDirectoryUrl || '')}" placeholder="Custom https:// directory URL (optional)">
            <input id="odyssey-dir-key" type="password" class="input" value="${escapeHtml(oPrefs.customDirectoryKey || '')}" placeholder="Directory Bearer Key (optional)">
          </div>
        </div>
      </div>
    </div>

    ${!brief.hasSnapshot ? `
      <div class="card" style="margin-bottom:16px; border-color:rgba(56,189,248,0.4);">
        <h3 style="margin-top:0;">Quick-Start Checklist</h3>
        <div class="user-list">
          <div class="user-row">
            <span class="username">1. Import your official Meta JSON Export (or browse Instagram for passive Live Sync)</span>
            <a href="#/import" class="btn btn-sm btn-primary">Open Import →</a>
          </div>
          <div class="user-row">
            <span class="username">2. Press <code>Cmd+Shift+J</code> anywhere on Instagram for the Command Palette</span>
            <span class="policy-pill">Zero-Cookie Local</span>
          </div>
        </div>
      </div>
    ` : ''}

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">PR Safety Flags</div>
        <div class="stat-value" style="color:${brief.prRiskCount === 0 ? 'var(--success)' : 'var(--danger)'};">${brief.prRiskCount}</div>
        <div class="stat-delta">${brief.prSuggestions.length} PR actions · ${brief.coldOneWayCount} cold one-way</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Pending Triage</div>
        <div class="stat-value" style="color:var(--accent);">${brief.coldOneWayCount}</div>
        <div class="stat-delta">${(account.doneUnfollowed || []).length} unfollowed · ${(account.whitelist || []).length} whitelisted</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Value Rate Card (${escapeHtml(jb.rateCard.tierLabel)})</div>
        <div class="stat-value">$${jb.rateCard.reelRate.toLocaleString()}</div>
        <div class="stat-delta">Work Value ${jb.rateCard.workValueScore ?? 65}/100 · Story $${jb.rateCard.storySetRate.toLocaleString()}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Autopilot Queue</div>
        <div class="stat-value">${queue.length}/3</div>
        <div class="stat-delta">${jb.dealFollowUps.length} deal nudges · ${jb.vipNudges.length} VIP check-ins</div>
      </div>
    </div>

    ${own ? `
      <div class="alert alert-info" style="margin-bottom:16px;">
        <strong>Live Own-Profile Monitor:</strong>
        ${own.followers !== null ? `${own.followers.toLocaleString()} followers` : ''}
        ${own.following !== null ? ` · ${own.following.toLocaleString()} following` : ''}
        ${own.engagementRate != null ? ` · ${own.engagementRate.toFixed(2)}% ER` : ''}
        ${own.reelsPct != null ? ` · ${own.reelsPct}% Reels` : ''}
        ${own.pinnedCount != null ? ` · ${own.pinnedCount}/3 pinned` : ''}
        ${brief.peakWindow ? ` · Peak window: <strong>${escapeHtml(brief.peakWindow.window)}</strong> (${escapeHtml(brief.peakWindow.confidence || 'Low')} confidence)` : ''}
        <span class="user-meta"> (Updated ${escapeHtml(formatDateTime(own.updatedAt))})</span>
      </div>
    ` : ''}

    ${aiStrategy ? `
      <div class="card" style="margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong>Today's PA Strategy (${escapeHtml(aiSource || 'PA')})</strong>
          <button id="pa-copy-plan-btn" type="button" class="btn btn-sm">Copy Plan</button>
        </div>
        <textarea id="pa-plan-output" class="input" rows="8" readonly style="width:100%; font-family:inherit;">${escapeHtml(aiStrategy)}</textarea>
      </div>
    ` : ''}

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); margin-bottom:20px;">
      <div class="card">
        <h3 style="margin-top:0;">Maintain PR (${brief.prSuggestions.length})</h3>
        <p class="user-meta" style="margin-top:0;">Protect public perception, following-list hygiene, and caption quality.</p>
        <div class="user-list">
          ${brief.prSuggestions.map(renderSuggestionCard).join('')}
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Growth &amp; Engagement (${brief.growthSuggestions.length})</h3>
        <p class="user-meta" style="margin-top:0;">Daily moves to grow reach, engagement depth, and brand momentum.</p>
        <div class="user-list">
          ${brief.growthSuggestions.map(renderSuggestionCard).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div>
          <h3 style="margin:0;">Overnight Draft Queue (${queue.length})</h3>
          <p class="user-meta" style="margin:2px 0 0;">Pre-generated 4-platform packs ready for 1-click injection into any social compose box.</p>
        </div>
        <button id="jarvis-refill-queue-btn" type="button" class="btn btn-sm btn-primary">Refill Queue Now</button>
      </div>
      ${queue.length === 0 ? '<p class="user-meta">Queue is empty. Click "Refill Queue Now" to pre-generate 3 cross-platform packs.</p>' : `
        <div class="user-list">
          ${queue.map((item) => `
            <div class="user-row" style="align-items:flex-start; gap:10px;">
              <div style="min-width:0; flex:1;">
                <div class="username">${escapeHtml(item.topic)} <span class="policy-pill" style="margin-left:6px;">${escapeHtml(item.source || 'Jarvis')}</span></div>
                <div class="user-meta" style="white-space:pre-wrap; max-height:72px; overflow:hidden;">${escapeHtml((item.pack || '').slice(0, 220))}…</div>
              </div>
              <div class="user-actions">
                <button type="button" class="btn btn-sm jarvis-copy-queue-btn" data-id="${escapeHtml(item.id)}">Copy</button>
                <button type="button" class="btn btn-sm jarvis-done-queue-btn" data-id="${escapeHtml(item.id)}">Mark Used </button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); margin-bottom:20px;">
      <div class="card">
        <h3 style="margin-top:0;">Auto-Drafted Deal Follow-Ups (${jb.dealFollowUps.length})</h3>
        <p class="user-meta" style="margin-top:0;">Overdue invoices and 3+ day stale pitches ready to send.</p>
        ${jb.dealFollowUps.length === 0 ? '<p class="user-meta">All brand deals are up to date.</p>' : `
          <div class="user-list">
            ${jb.dealFollowUps.map((d) => `
              <div class="user-row" style="align-items:flex-start;">
                <div style="min-width:0; flex:1;">
                  <div class="username">${escapeHtml(d.brand)} <span class="policy-pill" style="margin-left:6px;">${escapeHtml(d.type)}</span></div>
                  <div class="user-meta">${escapeHtml(d.subject)}</div>
                </div>
                <div class="user-actions">
                  <button type="button" class="btn btn-sm jarvis-copy-deal-btn" data-body="${escapeHtml(d.body)}">Copy</button>
                  <a href="${escapeHtml(d.mailto)}" class="btn btn-sm btn-primary">Email ↗</a>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>

      <div class="card">
        <h3 style="margin-top:0;">VIP Reciprocity Radar (${jb.vipNudges.length})</h3>
        <p class="user-meta" style="margin-top:0;">Whitelisted peers with 14+ days since your last logged interaction.</p>
        ${jb.vipNudges.length === 0 ? '<p class="user-meta">No cold VIP peers right now (add peers to Whitelist to track).</p>' : `
          <div class="user-list">
            ${jb.vipNudges.slice(0, 6).map((v) => `
              <div class="user-row">
                <div>
                  <div class="username">@${escapeHtml(v.username)}</div>
                  <div class="user-meta">${escapeHtml(v.reason)}</div>
                </div>
                <a href="${escapeHtml(v.href)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Engage ↗</a>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <h3 style="margin-top:0;">PR Crisis De-Escalation Playbook</h3>
      <p class="user-meta" style="margin-top:0;">Ready-to-copy calibrated replies if a thread heats up or a PR flag triggers.</p>
      <div class="user-list">
        ${playbook.responses.map((r) => `
          <div class="user-row">
            <div style="min-width:0; flex:1;">
              <div class="username">${escapeHtml(r.tone)}</div>
              <div class="user-meta">${escapeHtml(r.text)}</div>
            </div>
            <button type="button" class="btn btn-sm jarvis-copy-deal-btn" data-body="${escapeHtml(r.text)}">Copy</button>
          </div>
        `).join('')}
      </div>
    </div>

    ${state.benchmarkProfile ? `
      <div class="card" style="margin-bottom:20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <h3 style="margin:0;">Competitor Benchmark vs. You (@${escapeHtml(state.benchmarkProfile.username)})</h3>
          <button id="pa-bench-clear-btn" type="button" class="btn btn-sm">Clear Benchmark</button>
        </div>
        <div class="stats-grid" style="margin-bottom:0;">
          <div class="stat-card">
            <div class="stat-label">Benchmark Followers</div>
            <div class="stat-value">${Number(state.benchmarkProfile.followers || 0).toLocaleString()}</div>
            <div class="stat-delta">You: ${brief.followersCount.toLocaleString()}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Benchmark ER %</div>
            <div class="stat-value">${state.benchmarkProfile.er != null ? `${Number(state.benchmarkProfile.er).toFixed(2)}%` : '—'}</div>
            <div class="stat-delta">You: ${own?.engagementRate != null ? `${own.engagementRate.toFixed(2)}%` : 'Visit own IG'}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Benchmark Potential</div>
            <div class="stat-value">${escapeHtml(String(state.benchmarkProfile.potential || '—'))}</div>
            <div class="stat-delta">Saved on Instagram</div>
          </div>
        </div>
      </div>
    ` : ''}

    <div class="card" style="margin-bottom:20px;">
      <h3 style="margin-top:0;">Saved Swipe File &amp; Timeless Principle Vault (${(state.swipeFile || []).length})</h3>
      <p class="user-meta" style="margin-top:0;">Naval Ravikant rule: extract the timeless principle behind each saved post—repurpose or send to Draft.</p>
      ${(state.swipeFile || []).length === 0 ? '<p class="user-meta">No saved posts yet. Click "Save to Swipe File" on any Instagram post.</p>' : `
        <div class="user-list">
          ${(state.swipeFile || []).slice(0, 8).map((s, idx) => {
            const ht = s.hookType || '';
            return `
            <div class="user-row" style="align-items:flex-start; gap:10px;">
              <div style="min-width:0; flex:1;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                  <div class="username">${escapeHtml(s.author ? `@${s.author}` : 'Saved Post')}</div>
                  <select class="select pa-swipe-hook-select" data-idx="${idx}" style="font-size:11px; padding:3px 8px; min-width:104px;" aria-label="Hook type">
                    <option value="" ${ht === '' ? 'selected' : ''}>Untagged</option>
                    <option value="contrarian" ${ht === 'contrarian' ? 'selected' : ''}>Contrarian</option>
                    <option value="listicle" ${ht === 'listicle' ? 'selected' : ''}>Listicle</option>
                    <option value="story" ${ht === 'story' ? 'selected' : ''}>Story</option>
                    <option value="howto" ${ht === 'howto' ? 'selected' : ''}>How-To</option>
                  </select>
                </div>
                <div class="user-meta">${escapeHtml((s.caption || s.hook || s.url || '').slice(0, 160))}</div>
                <input type="text" class="input pa-swipe-principle-input" data-idx="${idx}" value="${escapeHtml(s.principle || '')}" placeholder="Timeless principle (e.g., Specific knowledge beats generic hustle)" style="margin-top:6px; width:100%; font-size:12px;">
              </div>
              <div class="user-actions">
                <button type="button" class="btn btn-sm btn-primary pa-swipe-remix-btn" data-idx="${idx}" title="Adapt into 30-Day Launchpad 3-beat draft">Remix</button>
                <button type="button" class="btn btn-sm pa-swipe-repurpose-btn" data-idx="${idx}">Repurpose</button>
                <button type="button" class="btn btn-sm pa-swipe-draft-btn" data-idx="${idx}">To Draft</button>
                <button type="button" class="btn btn-sm btn-danger pa-swipe-del-btn" data-idx="${idx}">×</button>
              </div>
            </div>
          `;
          }).join('')}
        </div>
      `}
    </div>

    ${crossSummary.accounts.length > 1 ? `
      <div class="card" style="margin-bottom:20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <strong>Account Rollup (${crossSummary.accounts.length} Profiles · ${crossSummary.totalReach.toLocaleString()} Total Reach)</strong>
        </div>
        <div class="user-list">
          ${crossSummary.accounts.map((a) => `
            <div class="user-row">
              <div>
                <div class="username">${escapeHtml(a.name)} <span class="policy-pill" style="margin-left:6px;">${escapeHtml(PLATFORM_LABELS[a.platform] || a.platform)}</span></div>
                <div class="user-meta">${a.followersCount.toLocaleString()} followers · ${a.curRatio}x ratio</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    <div class="card" style="margin-bottom:20px;">
      <h3 style="margin-top:0;">1-Click Cross-Platform Content Repurposer</h3>
      <p class="user-meta" style="margin-top:0;">Turn 1 idea into ready-to-post copy for Instagram Reels, X Threads, LinkedIn, and YouTube Shorts.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
        <input id="pa-repurpose-topic" type="text" class="input" style="flex:1; min-width:220px;" placeholder="Enter 1-line idea (e.g., 3 productivity habits for med students)">
        <button id="pa-repurpose-btn" type="button" class="btn btn-primary">Generate 4-Platform Pack</button>
      </div>
      ${crossPack ? `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span class="user-meta">Source: <strong>${escapeHtml(crossPackSource || 'PA')}</strong></span>
          <button id="pa-copy-pack-btn" type="button" class="btn btn-sm">Copy All 4 Drafts</button>
        </div>
        <textarea id="pa-repurpose-output" class="input" rows="10" readonly style="width:100%; font-family:inherit;">${escapeHtml(crossPack)}</textarea>
      ` : ''}
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <h3 style="margin:0;">Jarvis Automation &amp; Webhook Settings</h3>
        <button id="jarvis-backup-now-btn" type="button" class="btn btn-sm">Export Workspace Backup</button>
      </div>
      <div class="user-list">
        <div class="user-row">
          <div>
            <div class="username">Morning Desktop Briefing Notification</div>
            <div class="user-meta">Fires once daily at your preferred hour (or when returning from idle) with Snooze &amp; Open actions.</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <input id="jarvis-brief-hour" type="number" min="0" max="23" class="input" style="width:68px;" value="${Number(jarvisPrefs.morningBriefHour ?? 9)}" title="Briefing hour (0-23)">
            <input type="checkbox" id="jarvis-morning-toggle" ${jarvisPrefs.morningBriefEnabled !== false ? 'checked' : ''}>
          </div>
        </div>
        <div class="user-row" style="flex-direction:column; align-items:stretch; gap:6px;">
          <div class="username">Overnight Auto-Draft Topics (comma-separated)</div>
          <input id="jarvis-topics-input" type="text" class="input" value="${escapeHtml((jarvisPrefs.autoDraftTopics || []).join(', '))}" placeholder="Creator growth workflow, Behind-the-scenes lessons">
        </div>
        <div class="user-row" style="flex-direction:column; align-items:stretch; gap:6px;">
          <div class="username">Phone / Slack / Discord Webhook Bridge URL (Optional)</div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input id="jarvis-webhook-input" type="url" class="input" style="flex:1;" value="${escapeHtml(jarvisPrefs.webhookUrl || '')}" placeholder="https://hooks.slack.com/services/... or Discord webhook">
            <button id="jarvis-test-webhook-btn" type="button" class="btn btn-sm">Test Webhook</button>
          </div>
        </div>
        <div class="user-row">
          <div>
            <div class="username">Auto-show PA Brief on Own Instagram Profile</div>
            <div class="user-meta">Display top PR &amp; Popularity advice inside the Intel Card when viewing your own profile.</div>
          </div>
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" id="pa-own-profile-toggle" ${paPrefs.autoShowOwnProfilePa !== false ? 'checked' : ''}>
            <span>${paPrefs.autoShowOwnProfilePa !== false ? 'On' : 'Off'}</span>
          </label>
        </div>
        <div class="user-row">
          <div>
            <div class="username">Extension Badge Alerts for Due PR &amp; Growth Tasks</div>
            <div class="user-meta">Background monitor checks every 6 hours and updates the extension icon badge count.</div>
          </div>
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" id="pa-badge-alerts-toggle" ${paPrefs.badgeAlerts !== false ? 'checked' : ''}>
            <span>${paPrefs.badgeAlerts !== false ? 'On' : 'Off'}</span>
          </label>
        </div>
        <div class="user-row">
          <div>
            <div class="username">Weekly Unfollow Veil (Stoic Detachment)</div>
            <div class="user-meta">Batch unfollow/churn reviews once a week instead of reacting to daily follower noise.</div>
          </div>
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
            <input type="checkbox" id="pa-unfollow-veil-toggle" ${paPrefs.weeklyUnfollowVeil ? 'checked' : ''}>
            <span>${paPrefs.weeklyUnfollowVeil ? 'On' : 'Off'}</span>
          </label>
        </div>
      </div>
    </div>



    ${(() => {
      const churn = computeTimelineChurnStats(account.snapshots || []);
      if (churn.totalTracked === 0) return '';
      return `
      <div class="card" style="margin-top:16px;">
        <h3 style="margin-top:0;">Timeline Retention &amp; Serial Churners (${churn.totalTracked.toLocaleString()} tracked)</h3>
        <div class="stats-grid" style="margin-bottom:${churn.serialChurners.length ? '12px' : '0'};">
          <div class="stat-card"><div class="stat-label">30-Day Retention</div><div class="stat-value">${churn.retained30dPct !== null ? `${churn.retained30dPct}%` : '—'}</div></div>
          <div class="stat-card"><div class="stat-label">60-Day Retention</div><div class="stat-value">${churn.retained60dPct !== null ? `${churn.retained60dPct}%` : '—'}</div></div>
          <div class="stat-card"><div class="stat-label">90-Day Retention</div><div class="stat-value">${churn.retained90dPct !== null ? `${churn.retained90dPct}%` : '—'}</div></div>
        </div>
        ${churn.serialChurners.length > 0 ? `
          <div class="user-list">
            ${churn.serialChurners.slice(0, 6).map((c) => `
              <div class="user-row">
                <span class="username">@${escapeHtml(c.username)}</span>
                <span class="policy-pill" style="border-color:var(--warning); color:var(--warning);">${c.cycles} churn cycles</span>
              </div>
            `).join('')}
          </div>
        ` : '<p class="user-meta" style="margin:0;">No repeat follow/unfollow churners detected across your snapshots.</p>'}
      </div>`;
    })()}

    ${(state.actionHistory || []).length > 0 ? `
      <div class="card" style="margin-top:16px;">
        <h3 style="margin-top:0;">↩ Recent Actions &amp; Undo Log (${(state.actionHistory || []).length})</h3>
        <div class="user-list">
          ${(state.actionHistory || []).slice(0, 8).map((act) => `
            <div class="user-row">
              <div>
                <div class="username">${escapeHtml(act.label)}</div>
                <div class="user-meta">${escapeHtml(formatRelativeTime(act.at))}</div>
              </div>
              ${act.undoData ? `<button type="button" class="btn btn-sm pa-undo-action-btn" data-id="${escapeHtml(act.id)}">Undo</button>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

export function attachPaListeners({ account, state, profileCache, saveState, setBanner, render, generatePaStrategy, generateCrossPlatformPack, onApplyTab, onStrategyGenerated, onCrossPackGenerated }) {
  const ensureLaunchpad = () => {
    if (!state.launchpad || typeof state.launchpad !== 'object') {
      state.launchpad = { niche: '', pillars: ['', '', ''], startedAt: 0, dailyLog: {}, scriptDraft: { hook: '', value: '', cta: '', hashtags: '' } };
    }
    if (!Array.isArray(state.launchpad.pillars)) state.launchpad.pillars = ['', '', ''];
    if (!state.launchpad.dailyLog || typeof state.launchpad.dailyLog !== 'object') state.launchpad.dailyLog = {};
    if (!state.launchpad.scriptDraft || typeof state.launchpad.scriptDraft !== 'object') {
      state.launchpad.scriptDraft = { hook: '', value: '', cta: '', hashtags: '' };
    }
    return state.launchpad;
  };
  const lpSlopTerms = ['game-changer', 'game changer', 'unlock', 'delve', 'tapestry', 'leverage', 'synergy', 'dive deep', 'secret sauce', 'level up', 'paradigm shift', 'supercharge', 'revolutionize'];
  const lpTodayKey = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const lpNicheEl = document.getElementById('lp-niche-input');
  if (lpNicheEl) {
    lpNicheEl.addEventListener('change', async () => {
      ensureLaunchpad().niche = lpNicheEl.value.trim();
      await saveState(state);
    });
  }
  document.querySelectorAll('.lp-pillar-input').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const idx = Number(inp.dataset.idx);
      const lp = ensureLaunchpad();
      if (idx >= 0 && idx < 3) lp.pillars[idx] = inp.value.trim();
      await saveState(state);
    });
  });
  document.querySelectorAll('.lp-daily-check').forEach((cb) => {
    cb.addEventListener('change', async () => {
      const task = cb.dataset.task;
      if (!task) return;
      const lp = ensureLaunchpad();
      const set = new Set(Array.isArray(lp.dailyLog[lpTodayKey]) ? lp.dailyLog[lpTodayKey] : []);
      if (cb.checked) set.add(task);
      else set.delete(task);
      lp.dailyLog[lpTodayKey] = Array.from(set);
      if (!lp.startedAt) lp.startedAt = Date.now();
      await saveState(state);
      render();
    });
  });
  const lpHookEl = document.getElementById('lp-hook-input');
  const lpValEl = document.getElementById('lp-value-input');
  const lpCtaEl = document.getElementById('lp-cta-input');
  const lpTagsEl = document.getElementById('lp-tags-input');
  const lpSyncLivePreview = () => {
    const hook = lpHookEl?.value || '';
    const value = lpValEl?.value || '';
    const cta = lpCtaEl?.value || '';
    const hashtags = lpTagsEl?.value || '';
    const hookLen = hook.trim().length;
    const tagCount = (hashtags.match(/#[a-z0-9_]+/gi) || []).length;
    const hookCntEl = document.getElementById('lp-hook-count');
    if (hookCntEl) {
      hookCntEl.textContent = `${hookLen}/125`;
      hookCntEl.style.color = hookLen > 125 ? 'var(--warning)' : 'var(--text-muted)';
    }
    const tagCntEl = document.getElementById('lp-tag-count');
    if (tagCntEl) {
      tagCntEl.textContent = `${tagCount}/5`;
      tagCntEl.style.color = tagCount > 5 ? 'var(--warning)' : 'var(--text-muted)';
    }
    const foldEl = document.getElementById('lp-fold-preview');
    const preview = hook.trim() || 'Your opening hook appears here before the "...more" cut.';
    if (foldEl) foldEl.textContent = preview.length > 125 ? `${preview.slice(0, 125)}… more` : preview;
    const safeEl = document.getElementById('lp-safezone-text');
    if (safeEl) safeEl.textContent = preview.slice(0, 72);
    const slopEl = document.getElementById('lp-slop-note');
    if (slopEl) {
      const low = [hook, value, cta, hashtags].join('\n').toLowerCase();
      const hits = lpSlopTerms.filter((t) => low.includes(t));
      slopEl.style.color = hits.length ? 'var(--warning)' : 'var(--success)';
      slopEl.textContent = hits.length ? `AI-slop phrases found: ${hits.slice(0, 3).join(', ')}` : 'Clean copy — no AI-slop filler detected.';
    }
  };
  const lpPersistDraft = async () => {
    const lp = ensureLaunchpad();
    lp.scriptDraft = {
      hook: lpHookEl?.value || '',
      value: lpValEl?.value || '',
      cta: lpCtaEl?.value || '',
      hashtags: lpTagsEl?.value || '',
    };
    await saveState(state);
  };
  [lpHookEl, lpValEl, lpCtaEl, lpTagsEl].forEach((el) => {
    if (!el) return;
    el.addEventListener('input', lpSyncLivePreview);
    el.addEventListener('change', lpPersistDraft);
  });
  const lpStripBtn = document.getElementById('lp-strip-slop-btn');
  if (lpStripBtn) {
    lpStripBtn.addEventListener('click', async () => {
      const clean = (txt) => {
        let out = String(txt || '');
        for (const p of lpSlopTerms) {
          const re = new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
          out = out.replace(re, '').replace(/\s{2,}/g, ' ');
        }
        return out.replace(/\n{3,}/g, '\n\n').trim();
      };
      if (lpHookEl) lpHookEl.value = clean(lpHookEl.value);
      if (lpValEl) lpValEl.value = clean(lpValEl.value);
      if (lpCtaEl) lpCtaEl.value = clean(lpCtaEl.value);
      lpSyncLivePreview();
      await lpPersistDraft();
      setBanner('success', 'Stripped AI-slop filler phrases from your script.');
      render();
    });
  }
  const lpBuildCaption = () => [lpHookEl?.value, lpValEl?.value, lpCtaEl?.value, lpTagsEl?.value]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join('\n\n');
  const lpCopyBtn = document.getElementById('lp-copy-caption-btn');
  if (lpCopyBtn) {
    lpCopyBtn.addEventListener('click', async () => {
      const txt = lpBuildCaption();
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        setBanner('success', 'Copied Reel caption to clipboard.');
      } catch {
        setBanner('error', 'Clipboard permission denied.');
      }
      render();
    });
  }
  const lpSendBtn = document.getElementById('lp-send-draft-btn');
  if (lpSendBtn) {
    lpSendBtn.addEventListener('click', async () => {
      const txt = lpBuildCaption();
      if (!txt) return;
      await lpPersistDraft();
      state.captionDraft = txt;
      await saveState(state);
      setBanner('success', 'Saved 3-beat script to Caption Draft in Toolkit.');
      render();
    });
  }

  const requestHostAccess = async (rawUrl) => {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== 'https:') return false;
      return Boolean(await chrome.permissions.request({ origins: [`https://${url.hostname}/*`] }));
    } catch { return false; }
  };
  const oJargonToggle = document.getElementById('odyssey-jargon-toggle');
  if (oJargonToggle) {
    oJargonToggle.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), jargonFree: oJargonToggle.checked };
      await saveState(state);
      render();
    });
  }
  const oFirewallToggle = document.getElementById('odyssey-firewall-toggle');
  if (oFirewallToggle) {
    oFirewallToggle.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), signalFirewall: oFirewallToggle.checked };
      await saveState(state);
      render();
    });
  }
  const oTmdbKey = document.getElementById('odyssey-tmdb-key');
  if (oTmdbKey) {
    oTmdbKey.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), tmdbApiKey: oTmdbKey.value.trim() };
      await saveState(state);
      setBanner('success', 'Saved optional TMDB API key.');
      render();
    });
  }
  const oDirUrl = document.getElementById('odyssey-dir-url');
  if (oDirUrl) {
    oDirUrl.addEventListener('change', async () => {
      const value = oDirUrl.value.trim();
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), customDirectoryUrl: value };
      await saveState(state);
      const granted = await requestHostAccess(value);
      setBanner(granted ? 'success' : 'info', granted ? 'Saved directory URL and granted access to this host.' : 'Saved URL. Directory lookups need permission for this HTTPS host.');
      render();
    });
  }
  const oDirKey = document.getElementById('odyssey-dir-key');
  if (oDirKey) {
    oDirKey.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), customDirectoryKey: oDirKey.value.trim() };
      await saveState(state);
      setBanner('success', 'Saved optional directory key.');
      render();
    });
  }

  const gateToggle = document.getElementById('odyssey-gate-toggle');
  if (gateToggle) {
    gateToggle.addEventListener('change', async () => {
      state.desktopPrefs = { ...(state.desktopPrefs || {}), intentionalGate: gateToggle.checked };
      await saveState(state);
      setBanner('info', gateToggle.checked ? 'Intentional Scroll Gate enabled for /reels and /explore.' : 'Intentional Scroll Gate disabled.');
      render();
    });
  }
  const fwHandleInp = document.getElementById('odyssey-firewall-handle');
  const allowAddBtn = document.getElementById('odyssey-allow-add-btn');
  const blockAddBtn = document.getElementById('odyssey-block-add-btn');
  const normHandle = (raw) => String(raw || '').trim().replace(/^@/, '').toLowerCase();
  if (allowAddBtn && fwHandleInp) {
    allowAddBtn.addEventListener('click', async () => {
      const h = normHandle(fwHandleInp.value);
      if (!h) return;
      const cur = state.odysseyPrefs || {};
      const allow = Array.from(new Set([...(cur.signalAllowlist || []), h]));
      const block = (cur.signalBlocklist || []).filter((x) => x !== h);
      state.odysseyPrefs = { ...cur, signalAllowlist: allow, signalBlocklist: block };
      await saveState(state);
      setBanner('success', `Added @${h} to Signal Allowlist.`);
      render();
    });
  }
  if (blockAddBtn && fwHandleInp) {
    blockAddBtn.addEventListener('click', async () => {
      const h = normHandle(fwHandleInp.value);
      if (!h) return;
      const cur = state.odysseyPrefs || {};
      const block = Array.from(new Set([...(cur.signalBlocklist || []), h]));
      const allow = (cur.signalAllowlist || []).filter((x) => x !== h);
      state.odysseyPrefs = { ...cur, signalBlocklist: block, signalAllowlist: allow };
      await saveState(state);
      setBanner('success', `Added @${h} to Signal Blocklist.`);
      render();
    });
  }
  document.querySelectorAll('.odyssey-allow-rm-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const h = btn.dataset.handle;
      const cur = state.odysseyPrefs || {};
      state.odysseyPrefs = { ...cur, signalAllowlist: (cur.signalAllowlist || []).filter((x) => x !== h) };
      await saveState(state);
      render();
    });
  });
  document.querySelectorAll('.odyssey-block-rm-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const h = btn.dataset.handle;
      const cur = state.odysseyPrefs || {};
      state.odysseyPrefs = { ...cur, signalBlocklist: (cur.signalBlocklist || []).filter((x) => x !== h) };
      await saveState(state);
      render();
    });
  });
  document.querySelectorAll('.odyssey-cache-allow-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const h = btn.dataset.handle;
      const cur = state.odysseyPrefs || {};
      state.odysseyPrefs = { ...cur, signalAllowlist: Array.from(new Set([...(cur.signalAllowlist || []), h])) };
      delete state.signalCache?.[h];
      await saveState(state);
      setBanner('success', `Allowed @${h}; its cached flag was cleared.`);
      render();
    });
  });
  const vaultExportBtn = document.getElementById('odyssey-vault-export-btn');
  if (vaultExportBtn) {
    vaultExportBtn.addEventListener('click', async () => {
      const pass = window.prompt('Enter a passphrase (min 4 characters) to encrypt your .igvault backup:');
      if (!pass) return;
      try {
        const cipherJson = await encryptVault(sanitizeBackupState(state), pass);
        const blob = new Blob([cipherJson], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `odyssey-vault-${new Date().toISOString().slice(0, 10)}.igvault`;
        a.click();
        URL.revokeObjectURL(url);
        setBanner('success', 'Exported AES-256 encrypted .igvault backup.');
      } catch (err) {
        setBanner('error', err?.message || 'Vault encryption failed.');
      }
      render();
    });
  }



  document.querySelectorAll('.pa-dismiss-tip-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tipId = btn.dataset.tipId;
      if (!tipId) return;
      state.dismissedPaTips = { ...(state.dismissedPaTips || {}), [tipId]: Date.now() };
      recordActionHistory(state, { type: 'snooze_tip', label: `Snoozed PA tip (${tipId})`, undoData: { tipId } });
      await saveState(state);
      setBanner('info', 'Snoozed PA suggestion for 7 days.');
      render();
    });
  });

  document.querySelectorAll('.pa-undo-action-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const idx = (state.actionHistory || []).findIndex((a) => a.id === id);
      if (idx < 0) return;
      const act = state.actionHistory[idx];
      if (act.type === 'snooze_tip' && act.undoData?.tipId && state.dismissedPaTips) {
        delete state.dismissedPaTips[act.undoData.tipId];
      }
      state.actionHistory.splice(idx, 1);
      await saveState(state);
      setBanner('success', `Undid: ${act.label}`);
      render();
    });
  });

  document.querySelectorAll('.pa-action-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const route = btn.dataset.route || '#/dashboard';
      const tab = btn.dataset.tab || '';
      if (tab && typeof onApplyTab === 'function') onApplyTab(tab);
      window.location.hash = route;
    });
  });

  const speakBtn = document.getElementById('jarvis-speak-btn');
  if (speakBtn) {
    speakBtn.addEventListener('click', () => {
      const jb = buildMorningJarvisBrief(account, state, profileCache);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(jb.spokenScript);
        u.rate = 1.04;
        window.speechSynthesis.speak(u);
        setBanner('info', 'Speaking Jarvis Morning Briefing…');
      } else {
        setBanner('error', 'Speech synthesis is not supported in this browser.');
      }
      render();
    });
  }

  const notifyBtn = document.getElementById('jarvis-notify-btn');
  if (notifyBtn) {
    notifyBtn.addEventListener('click', () => {
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: 'JARVIS_BRIEF_NOW' });
        setBanner('success', 'Triggered Jarvis background briefing & queue check.');
      } else {
        setBanner('info', 'Desktop notifications run inside the Chrome extension service worker.');
      }
      render();
    });
  }

  const refillBtn = document.getElementById('jarvis-refill-queue-btn');
  if (refillBtn && typeof generateCrossPlatformPack === 'function') {
    refillBtn.addEventListener('click', async () => {
      refillBtn.disabled = true;
      refillBtn.textContent = 'Generating…';
      const topics = state.jarvisPrefs?.autoDraftTopics?.length
        ? state.jarvisPrefs.autoDraftTopics
        : ['Creator growth workflow', 'Behind-the-scenes lessons', 'Quick actionable tip'];
      const unused = (account.jarvisQueue || []).filter((q) => !q.used);
      const needed = Math.max(0, 3 - unused.length);
      for (let i = 0; i < needed; i += 1) {
        const topic = topics[(unused.length + i) % topics.length];
        const res = await generateCrossPlatformPack(topic, state.aiApiKey, { bioDraft: state.bioDraft });
        unused.push({ id: `jq_${Date.now()}_${i}`, topic, pack: res.text, source: res.source, createdAt: Date.now(), used: false });
      }
      account.jarvisQueue = unused;
      await saveState(state);
      setBanner('success', `Jarvis draft queue ready (${unused.length}/3 packs).`);
      render();
    });
  }

  document.querySelectorAll('.jarvis-copy-queue-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = (account.jarvisQueue || []).find((q) => q.id === btn.dataset.id);
      if (!item) return;
      try {
        await navigator.clipboard.writeText(item.pack || '');
        setBanner('success', `Copied "${item.topic}" 4-platform pack to clipboard.`);
      } catch {
        setBanner('error', 'Clipboard permission denied.');
      }
      render();
    });
  });

  document.querySelectorAll('.jarvis-done-queue-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = (account.jarvisQueue || []).find((q) => q.id === btn.dataset.id);
      if (item) {
        item.used = true;
        await saveState(state);
      }
      render();
    });
  });

  document.querySelectorAll('.jarvis-copy-deal-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.body || '');
        setBanner('success', 'Copied ready-to-send text to clipboard.');
      } catch {
        setBanner('error', 'Clipboard permission denied.');
      }
      render();
    });
  });

  const morningToggle = document.getElementById('jarvis-morning-toggle');
  const briefHour = document.getElementById('jarvis-brief-hour');
  const topicsInput = document.getElementById('jarvis-topics-input');
  const webhookInput = document.getElementById('jarvis-webhook-input');
  const testWebhookBtn = document.getElementById('jarvis-test-webhook-btn');
  const backupBtn = document.getElementById('jarvis-backup-now-btn');

  if (morningToggle) {
    morningToggle.addEventListener('change', async () => {
      state.jarvisPrefs = { ...(state.jarvisPrefs || {}), morningBriefEnabled: morningToggle.checked };
      await saveState(state);
      render();
    });
  }
  if (briefHour) {
    briefHour.addEventListener('change', async () => {
      const h = Math.max(0, Math.min(23, Number(briefHour.value) || 9));
      state.jarvisPrefs = { ...(state.jarvisPrefs || {}), morningBriefHour: h };
      await saveState(state);
    });
  }
  if (topicsInput) {
    topicsInput.addEventListener('change', async () => {
      const list = topicsInput.value.split(',').map((s) => s.trim()).filter(Boolean);
      state.jarvisPrefs = { ...(state.jarvisPrefs || {}), autoDraftTopics: list };
      await saveState(state);
      setBanner('success', 'Saved overnight auto-draft topics.');
      render();
    });
  }
  if (webhookInput) {
    webhookInput.addEventListener('change', async () => {
      state.jarvisPrefs = { ...(state.jarvisPrefs || {}), webhookUrl: webhookInput.value.trim() };
      await saveState(state);
    });
  }
  if (testWebhookBtn) {
    testWebhookBtn.addEventListener('click', async () => {
      const url = (webhookInput?.value || state.jarvisPrefs?.webhookUrl || '').trim();
      if (!/^https:\/\//i.test(url)) {
        setBanner('error', 'Enter a valid https:// webhook URL first.');
        render();
        return;
      }
      state.jarvisPrefs = { ...(state.jarvisPrefs || {}), webhookUrl: url };
      await saveState(state);
      try {
        if (!(await requestHostAccess(url))) {
          setBanner('info', 'Webhook access was not granted; no request was sent.');
          render();
          return;
        }
        const jb = buildMorningJarvisBrief(account, state, profileCache);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formatWebhookPayload(jb, account)),
        });
        setBanner(res.ok ? 'success' : 'error', res.ok ? 'Test Jarvis briefing sent to webhook!' : `Webhook returned HTTP ${res.status}`);
      } catch (err) {
        setBanner('error', err?.message || 'Webhook request failed.');
      }
      render();
    });
  }
  if (backupBtn) {
    backupBtn.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(sanitizeBackupState(state), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `social-pa-jarvis-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  const genBtn = document.getElementById('pa-generate-plan-btn');
  if (genBtn) {
    genBtn.addEventListener('click', async () => {
      genBtn.disabled = true;
      genBtn.textContent = 'Planning…';
      try {
        const jb = buildMorningJarvisBrief(account, state, profileCache);
        const res = await generatePaStrategy(jb.brief, state.aiApiKey, { bioDraft: state.bioDraft });
        onStrategyGenerated(res.text, res.source);
      } catch (err) {
        setBanner('error', err?.message || 'Could not generate PA plan.');
      }
      render();
    });
  }

  const copyBtn = document.getElementById('pa-copy-plan-btn');
  const planOut = document.getElementById('pa-plan-output');
  if (copyBtn && planOut) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(planOut.value);
        setBanner('success', 'Copied today’s PA strategy to clipboard.');
      } catch {
        setBanner('error', 'Clipboard permission denied.');
      }
      render();
    });
  }

  const repBtn = document.getElementById('pa-repurpose-btn');
  const repTopic = document.getElementById('pa-repurpose-topic');
  if (repBtn && repTopic && typeof generateCrossPlatformPack === 'function') {
    repBtn.addEventListener('click', async () => {
      repBtn.disabled = true;
      repBtn.textContent = 'Generating…';
      try {
        const res = await generateCrossPlatformPack(repTopic.value, state.aiApiKey, { bioDraft: state.bioDraft });
        onCrossPackGenerated(res.text, res.source);
      } catch (err) {
        setBanner('error', err?.message || 'Enter a topic first.');
      }
      render();
    });
  }

  const copyPackBtn = document.getElementById('pa-copy-pack-btn');
  const packOut = document.getElementById('pa-repurpose-output');
  if (copyPackBtn && packOut) {
    copyPackBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(packOut.value);
        setBanner('success', 'Copied 4-platform content pack to clipboard.');
      } catch {
        setBanner('error', 'Clipboard permission denied.');
      }
      render();
    });
  }

  const ownToggle = document.getElementById('pa-own-profile-toggle');
  if (ownToggle) {
    ownToggle.addEventListener('change', async () => {
      state.paPrefs = { ...(state.paPrefs || {}), autoShowOwnProfilePa: ownToggle.checked };
      await saveState(state);
      render();
    });
  }

  const badgeToggle = document.getElementById('pa-badge-alerts-toggle');
  if (badgeToggle) {
    badgeToggle.addEventListener('change', async () => {
      state.paPrefs = { ...(state.paPrefs || {}), badgeAlerts: badgeToggle.checked };
      await saveState(state);
      render();
    });
  }

  const veilToggle = document.getElementById('pa-unfollow-veil-toggle');
  if (veilToggle) {
    veilToggle.addEventListener('change', async () => {
      state.paPrefs = { ...(state.paPrefs || {}), weeklyUnfollowVeil: veilToggle.checked };
      await saveState(state);
      render();
    });
  }

  document.querySelectorAll('.pa-swipe-principle-input').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const idx = Number(inp.dataset.idx);
      if (!Array.isArray(state.swipeFile) || !state.swipeFile[idx]) return;
      state.swipeFile[idx].principle = inp.value.trim();
      await saveState(state);
      setBanner('success', 'Saved timeless principle to Swipe Vault.');
      render();
    });
  });

  const clearBenchBtn = document.getElementById('pa-bench-clear-btn');
  if (clearBenchBtn) {
    clearBenchBtn.addEventListener('click', async () => {
      state.benchmarkProfile = null;
      await saveState(state);
      setBanner('info', 'Cleared competitor benchmark.');
      render();
    });
  }

  document.querySelectorAll('.pa-swipe-draft-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const item = (state.swipeFile || [])[idx];
      if (!item) return;
      state.captionDraft = item.caption || item.hook || item.url || '';
      await saveState(state);
      setBanner('success', 'Sent saved Swipe File post to Caption Draft in Toolkit.');
      render();
    });
  });

  document.querySelectorAll('.pa-swipe-repurpose-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const item = (state.swipeFile || [])[idx];
      const topicEl = document.getElementById('pa-repurpose-topic');
      if (!item || !topicEl) return;
      topicEl.value = (item.caption || item.hook || item.url || '').slice(0, 120);
      topicEl.focus();
      document.getElementById('pa-repurpose-btn')?.click();
    });
  });

  document.querySelectorAll('.pa-swipe-hook-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const idx = Number(sel.dataset.idx);
      if (!Array.isArray(state.swipeFile) || !state.swipeFile[idx]) return;
      state.swipeFile[idx].hookType = sel.value;
      await saveState(state);
    });
  });

  document.querySelectorAll('.pa-swipe-remix-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const item = (state.swipeFile || [])[idx];
      if (!item) return;
      const lp = ensureLaunchpad();
      const niche = (lp.niche || '').trim() || 'your niche';
      const core = (item.principle || item.hook || item.caption || 'this habit').trim().replace(/\s+/g, ' ').slice(0, 72);
      const ht = item.hookType || '';
      let hook;
      if (ht === 'contrarian') {
        hook = `Most people in ${niche} get this wrong: ${core}`;
      } else if (ht === 'listicle') {
        hook = `3 quick shifts for ${niche} (starting with this):`;
      } else if (ht === 'story') {
        hook = `I tried this in ${niche}—here is what changed:`;
      } else if (ht === 'howto') {
        hook = `How to fix ${core} in under 60 seconds:`;
      } else {
        hook = `What nobody tells you about ${niche}:`;
      }
      if (hook.length > 120) hook = `${hook.slice(0, 117).trim()}...`;
      const existingTags = (lp.scriptDraft?.hashtags || '').trim();
      const nicheSlug = niche.toLowerCase().replace(/[^a-z0-9]+/g, '');
      const defaultTags = nicheSlug && nicheSlug !== 'yourniche'
        ? `#${nicheSlug.slice(0, 20)} #reels #creator`
        : '#reels #creator';
      lp.scriptDraft = {
        hook,
        value: `1. Name the common mistake.
2. Core shift: ${core}
3. Show one real example from your week.`,
        cta: 'Save this before your next post.',
        hashtags: existingTags || defaultTags,
      };
      await saveState(state);
      const label = ht ? `${ht.charAt(0).toUpperCase()}${ht.slice(1)}` : 'Swipe';
      setBanner('success', `Remixed ${label} hook into your 30-Day Launchpad.`);
      render();
      const hookEl = document.getElementById('lp-hook-input');
      if (hookEl) {
        hookEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        hookEl.focus();
      }
    });
  });

  document.querySelectorAll('.pa-swipe-del-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      if (!Array.isArray(state.swipeFile)) return;
      state.swipeFile.splice(idx, 1);
      await saveState(state);
      render();
    });
  });
}

