import { escapeHtml, sanitizeUrl, formatDateTime } from '../utils/dom.js';
import { computeCrossPlatformPaSummary, computeTimelineChurnStats, computePeakAudienceWindow, getLocalDateKey, DIETARY_RULES, parseFoodPostContext, estimateFoodIntel, buildFoodCrawlRoute } from '../pa.js';
import { buildMorningJarvisBrief, buildPrDeescalationPlaybook, formatWebhookPayload } from '../jarvis.js';
import { PLATFORM_LABELS, sanitizeBackupState, recordActionHistory } from '../storage.js';
import { TRUTH_PERSONAS, deliverBrutalTruth, getDayOneChecklist } from '../truth_engine.js';
import { encryptVault } from '../utils/vault.js';
import '../../content/raga_engine.js';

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
  const oPrefs = state.odysseyPrefs || { truthPersona: 'eddie', jargonFree: true, signalFirewall: true, ragaAuto: false, ragaVolume: 0.18, ragaMode: 'alap', ragaOverride: 'auto', tmdbApiKey: '', customDirectoryUrl: '', customDirectoryKey: '' };
  const curHour = new Date().getHours();
  const ragaApi = globalThis.__odysseyRaga;
  const ragaList = ragaApi?.PRAHAR_RAGAS || [];
  const activeRaga = ragaApi?.getPraharRaga?.(curHour, oPrefs.ragaOverride || 'auto') || { id: 'ahir_bhairav', name: 'Raga Ahir Bhairav', prahar: 'Prahar', mood: 'Focus' };
  const ragaPlaying = Boolean(ragaApi?.isRagaPlaying?.());
  const truthSituation = (curHour >= 23 || curHour < 4)
    ? 'late_night_scroll'
    : (brief.coldOneWayCount > 0 ? 'not_following_back' : 'first_run_day1');
  const truthMirror = deliverBrutalTruth(truthSituation, oPrefs.truthPersona, { count: brief.coldOneWayCount });
  const day1Checklist = getDayOneChecklist(account, state);

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">🧭 Odyssey Craft &amp; Social PA (${escapeHtml(account.name)}) <span class="policy-pill" style="vertical-align:middle; margin-left:6px;">${escapeHtml(platLabel)}</span></h1>
        <p class="page-subtitle">
          ${escapeHtml(brief.greeting)} · Press <code>Cmd+Shift+J</code> anywhere on social media ·
          <span style="color:${brief.lastMonitoredAt ? '#30d158' : 'var(--text-muted)'};">
            ● Monitor ${brief.lastMonitoredAt ? `Active (${escapeHtml(formatRelativeTime(brief.lastMonitoredAt))})` : 'Waiting for site visit'}
          </span>
        </p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="jarvis-speak-btn" class="btn" type="button">🔊 Speak Brief</button>
        <button id="jarvis-notify-btn" class="btn" type="button">🔔 Trigger Briefing</button>
        <a href="https://www.instagram.com/notifications/?ig_live_check=1" target="_blank" rel="noopener noreferrer" class="btn">⚡ Sync Live ↗</a>
        <button id="pa-generate-plan-btn" class="btn btn-primary" type="button">🤖 Generate Today's PA Plan</button>
      </div>
    </div>

    ${renderBanner()}

    <div class="card" style="margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div>
          <strong>🦇 Odyssey OS — Day-1 Clarity, Truth Mode &amp; Signal Firewall</strong>
          <div class="user-meta">Liquid Glass tactical HUD · Zero jargon · Harsh truth (${escapeHtml(TRUTH_PERSONAS[oPrefs.truthPersona]?.label || 'Eddie Morra')})</div>
        </div>
        <select id="odyssey-persona-select" class="input" style="width:auto; min-width:170px;">
          ${Object.values(TRUTH_PERSONAS).map((p) => `<option value="${escapeHtml(p.id)}" ${oPrefs.truthPersona === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
        </select>
      </div>
      <div class="alert alert-info" style="margin-bottom:12px;">
        <strong>Brutal Truth Mirror:</strong> ${escapeHtml(truthMirror)}
      </div>
      <div class="user-list" style="margin-bottom:12px;">
        ${day1Checklist.map((step) => `
          <div class="user-row">
            <span class="username">${step.done ? '✓' : '○'} ${escapeHtml(step.title)}</span>
            <span class="policy-pill">${escapeHtml(step.progress)}</span>
          </div>
        `).join('')}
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
        <div class="user-row" style="flex-direction:column; align-items:stretch; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <div class="username">🎵 Prahar Raga &amp; Focus Audio (${escapeHtml(activeRaga.name)})</div>
              <div class="user-meta">${escapeHtml(activeRaga.prahar)} · ${escapeHtml(activeRaga.mood)} · 100% local Tanpura &amp; Alap</div>
            </div>
            <button id="odyssey-raga-toggle-btn" type="button" class="btn btn-sm ${ragaPlaying ? 'btn-primary' : ''}">${ragaPlaying ? '⏸ Pause Raga' : '▶ Play Raga'}</button>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; align-items:center;">
            <select id="odyssey-raga-select" class="input">
              <option value="auto" ${(oPrefs.ragaOverride || 'auto') === 'auto' ? 'selected' : ''}>Auto (Current Prahar)</option>
              ${ragaList.map((r) => `<option value="${escapeHtml(r.id)}" ${oPrefs.ragaOverride === r.id ? 'selected' : ''}>${escapeHtml(r.name)} (${escapeHtml(r.prahar)})</option>`).join('')}
            </select>
            <select id="odyssey-raga-mode" class="input">
              <option value="alap" ${(oPrefs.ragaMode || 'alap') === 'alap' ? 'selected' : ''}>Tanpura + Raga Alap</option>
              <option value="drone" ${oPrefs.ragaMode === 'drone' ? 'selected' : ''}>Tanpura Drone Only</option>
            </select>
            <label style="display:flex; align-items:center; gap:6px; font-size:12px;">
              <span>Vol</span>
              <input id="odyssey-raga-volume" type="range" min="0.04" max="0.45" step="0.02" value="${Number(oPrefs.ragaVolume ?? 0.18)}" style="flex:1;">
            </label>
            <label style="display:flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;">
              <input id="odyssey-raga-auto" type="checkbox" ${oPrefs.ragaAuto ? 'checked' : ''}>
              <span>Auto-play on IG</span>
            </label>
          </div>
        </div>
        <div class="user-row">
          <div>
            <div class="username">Intentional Scroll Gate (/reels &amp; /explore)</div>
            <div class="user-meta">Require a 5-second breath pause + Ancient Wisdom check before entering Reels or Explore.</div>
          </div>
          <input type="checkbox" id="odyssey-gate-toggle" ${state.desktopPrefs?.intentionalGate ? 'checked' : ''}>
        </div>
        <div class="user-row" style="flex-direction:column; align-items:stretch; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <div class="username">🛡 Signal Firewall Manager (${Object.values(state.signalCache || {}).filter((v) => v?.blocked).length} cached blocks)</div>
              <div class="user-meta">Manage permanent Allowlist &amp; Blocklist handles, or export an AES-256 encrypted backup.</div>
            </div>
            <button id="odyssey-vault-export-btn" type="button" class="btn btn-sm">🔐 Export Encrypted Vault</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <input id="odyssey-firewall-handle" type="text" class="input" style="flex:1; min-width:160px;" placeholder="@handle to allow or block">
            <button id="odyssey-allow-add-btn" type="button" class="btn btn-sm">+ Allowlist</button>
            <button id="odyssey-block-add-btn" type="button" class="btn btn-sm">+ Blocklist</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${(oPrefs.signalAllowlist || []).map((h) => `<button type="button" class="btn btn-sm odyssey-allow-rm-btn" data-handle="${escapeHtml(h)}" title="Remove from Allowlist">✓ @${escapeHtml(h)} ×</button>`).join('')}
            ${(oPrefs.signalBlocklist || []).map((h) => `<button type="button" class="btn btn-sm btn-danger odyssey-block-rm-btn" data-handle="${escapeHtml(h)}" title="Remove from Blocklist">✕ @${escapeHtml(h)} ×</button>`).join('')}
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

    ${!brief.hasSnapshot && (state.foodBucketList || []).length === 0 ? `
      <div class="card" style="margin-bottom:16px; border-color:rgba(56,189,248,0.4);">
        <h3 style="margin-top:0;">🚀 60-Second Quick-Start Checklist</h3>
        <div class="user-list">
          <div class="user-row">
            <span class="username">1. Import your official Meta JSON Export (or browse Instagram for passive Live Sync)</span>
            <a href="#/import" class="btn btn-sm btn-primary">Open Import →</a>
          </div>
          <div class="user-row">
            <span class="username">2. Set your Dietary Rules &amp; save dishes with 🍽 Food on any IG post</span>
            <a href="#/food" class="btn btn-sm">Open Food Map →</a>
          </div>
          <div class="user-row">
            <span class="username">3. Press <code>Cmd+Shift+J</code> anywhere on Instagram for Jarvis Command Palette</span>
            <span class="policy-pill">Zero-Cookie Local</span>
          </div>
        </div>
      </div>
    ` : ''}

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">PR Reputation</div>
        <div class="stat-value" style="color:${brief.prScore >= 75 ? 'var(--success)' : brief.prScore < 55 ? 'var(--danger)' : 'var(--warning)'};">${brief.prScore}/100</div>
        <div class="stat-delta">${brief.prRiskCount} PR risks · ${brief.coldOneWayCount} cold one-way</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Craft &amp; Impact Score</div>
        <div class="stat-value" style="color:${brief.craftScore >= 70 ? 'var(--success)' : 'var(--accent)'};">${brief.craftScore ?? brief.popularityScore}/100</div>
        <div class="stat-delta">${(account.proofOfWorkLog || []).length} works shipped · ${escapeHtml(brief.emptyReach?.isEmptyReach ? '⚠ Empty Reach' : 'Grounded')}</div>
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
          <strong>🤖 Today's PA Strategy (${escapeHtml(aiSource || 'PA')})</strong>
          <button id="pa-copy-plan-btn" type="button" class="btn btn-sm">Copy Plan</button>
        </div>
        <textarea id="pa-plan-output" class="input" rows="8" readonly style="width:100%; font-family:inherit;">${escapeHtml(aiStrategy)}</textarea>
      </div>
    ` : ''}

    <div class="card" style="margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
        <strong>⚖️ 48 Laws Strategic Guardrails &amp; Real-World Mission</strong>
        <span class="policy-pill">Famous by Work · Not Follower Vanity</span>
      </div>
      <div class="user-meta" style="margin-bottom:10px;">🤝 <strong>Today’s Real-World Social Move:</strong> ${escapeHtml(jb.realWorldSocialPrompt || 'Leave 3 thoughtful comments on peers’ original work.')}</div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px;">
        ${(brief.law48 || []).map((l) => `
          <div class="stat-card" style="padding:10px; border-color:${l.status === 'warn' ? 'var(--warning)' : 'var(--border)'};">
            <div class="stat-label" style="color:${l.status === 'warn' ? 'var(--warning)' : 'var(--success)'};">${escapeHtml(l.law)}</div>
            <div class="user-meta" style="margin-top:4px;">${escapeHtml(l.advice)}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); margin-bottom:16px;">
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
          <strong>🎯 Quadrant II Priorities (7 Habits)</strong>
          <span class="policy-pill">Important · Not Urgent</span>
        </div>
        <div class="user-list">
          ${(brief.quadrant2 || []).map((q, idx) => `
            <div class="user-row">
              <div>
                <div class="username">${idx + 1}. ${escapeHtml(q.title)}</div>
                <div class="user-meta">${escapeHtml(q.reason)}</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
          <strong>🏛 Stoic Dichotomy of Control</strong>
          <span class="policy-pill">Marcus Aurelius</span>
        </div>
        <div class="user-meta" style="margin-bottom:6px;"><strong style="color:var(--success);">In Your Control:</strong> ${escapeHtml((brief.dichotomy?.inYourControl || []).join(' · '))}</div>
        <div class="user-meta"><strong style="color:var(--text-muted);">Release Noise:</strong> ${escapeHtml((brief.dichotomy?.outsideYourControl || []).join(' · '))}</div>
      </div>
    </div>

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); margin-bottom:20px;">
      <div class="card">
        <h3 style="margin-top:0;">🛡 Maintain PR (${brief.prSuggestions.length})</h3>
        <p class="user-meta" style="margin-top:0;">Protect public perception, following-list hygiene, and caption quality.</p>
        <div class="user-list">
          ${brief.prSuggestions.map(renderSuggestionCard).join('')}
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">🚀 Increase Popularity (${brief.growthSuggestions.length})</h3>
        <p class="user-meta" style="margin-top:0;">Daily moves to grow reach, engagement depth, and brand momentum.</p>
        <div class="user-list">
          ${brief.growthSuggestions.map(renderSuggestionCard).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div>
          <h3 style="margin:0;">⚡ Overnight Draft Queue (${queue.length})</h3>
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
                <button type="button" class="btn btn-sm jarvis-done-queue-btn" data-id="${escapeHtml(item.id)}">Mark Used ✓</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); margin-bottom:20px;">
      <div class="card">
        <h3 style="margin-top:0;">💼 Auto-Drafted Deal Follow-Ups (${jb.dealFollowUps.length})</h3>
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
        <h3 style="margin-top:0;">🤝 VIP Reciprocity Radar (${jb.vipNudges.length})</h3>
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
      <h3 style="margin-top:0;">🛡 PR Crisis De-Escalation Playbook</h3>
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
          <h3 style="margin:0;">📊 Competitor Benchmark vs. You (@${escapeHtml(state.benchmarkProfile.username)})</h3>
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
      <h3 style="margin-top:0;">📌 Saved Swipe File &amp; Timeless Principle Vault (${(state.swipeFile || []).length})</h3>
      <p class="user-meta" style="margin-top:0;">Naval Ravikant rule: extract the timeless principle behind each saved post—repurpose or send to Draft.</p>
      ${(state.swipeFile || []).length === 0 ? '<p class="user-meta">No saved posts yet. Click "Save to Swipe File" on any Instagram post.</p>' : `
        <div class="user-list">
          ${(state.swipeFile || []).slice(0, 8).map((s, idx) => `
            <div class="user-row" style="align-items:flex-start; gap:10px;">
              <div style="min-width:0; flex:1;">
                <div class="username">${escapeHtml(s.author ? `@${s.author}` : 'Saved Post')}</div>
                <div class="user-meta">${escapeHtml((s.caption || s.hook || s.url || '').slice(0, 160))}</div>
                <input type="text" class="input pa-swipe-principle-input" data-idx="${idx}" value="${escapeHtml(s.principle || '')}" placeholder="💡 Timeless principle (e.g., Specific knowledge beats generic hustle)" style="margin-top:6px; width:100%; font-size:12px;">
              </div>
              <div class="user-actions">
                <button type="button" class="btn btn-sm btn-primary pa-swipe-repurpose-btn" data-idx="${idx}">Repurpose</button>
                <button type="button" class="btn btn-sm pa-swipe-draft-btn" data-idx="${idx}">To Draft</button>
                <button type="button" class="btn btn-sm btn-danger pa-swipe-del-btn" data-idx="${idx}">×</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>

    ${crossSummary.accounts.length > 1 ? `
      <div class="card" style="margin-bottom:20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <strong>🌐 Cross-Platform Rollup (${crossSummary.accounts.length} Workspaces · ${crossSummary.totalReach.toLocaleString()} Total Reach)</strong>
          <span class="user-meta">Avg PR: <strong>${crossSummary.avgPrScore}/100</strong> · Avg Popularity: <strong>${crossSummary.avgPopularityScore}/100</strong></span>
        </div>
        <div class="user-list">
          ${crossSummary.accounts.map((a) => `
            <div class="user-row">
              <div>
                <div class="username">${escapeHtml(a.name)} <span class="policy-pill" style="margin-left:6px;">${escapeHtml(PLATFORM_LABELS[a.platform] || a.platform)}</span></div>
                <div class="user-meta">${a.followersCount.toLocaleString()} followers · ${a.curRatio}x ratio</div>
              </div>
              <div class="user-meta">PR <strong>${a.prScore}/100</strong> · Pop <strong>${a.popularityScore}/100</strong></div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    <div class="card" style="margin-bottom:20px;">
      <h3 style="margin-top:0;">🌐 1-Click Cross-Platform Content Repurposer</h3>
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
        <h3 style="margin:0;">⚙️ Jarvis Automation &amp; Webhook Settings</h3>
        <button id="jarvis-backup-now-btn" type="button" class="btn btn-sm">💾 Export Workspace Backup</button>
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
      const todayKey = getLocalDateKey();
      const lh = account.lifeHabits || {};
      const completed = lh.date === todayKey && Array.isArray(lh.completed) ? lh.completed : [];
      const streak = Number(lh.streak) || 0;
      const habits = [
        ['workout', '🏋️ Workout + 8k–10k Steps (posture & lean frame)'],
        ['nutrition', '🥩 High Protein (1.6g/kg) + 3L Water (zero liquid sugar)'],
        ['skincare', '🧴 AM SPF 50 + PM Cleanser & Retinoid/Moisturizer'],
        ['sleep', '😴 7.5h+ Sleep + 45m Offline Morning before Instagram'],
        ['create', '🎬 Reel/Carousel Progress + 60m Comment Replies'],
        ['pr_clean', '🛡 Zero PR-Risk Likes (no thirst-traps, alcohol, drugs, fake news)'],
      ];
      const pct = Math.round((completed.length / habits.length) * 100);
      return `
      <div class="card" style="margin-top:16px;">
        <div class="card-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <span>🏆 Best-Life &amp; Creator Operating System</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            <span class="policy-pill" title="${escapeHtml(brief.neverMissTwice?.message || '')}">${escapeHtml(brief.neverMissTwice?.badge || '🌱 2-Min Start')}</span>
            <span class="badge badge-success" style="font-size:12px;">Today: ${pct}% (${completed.length}/${habits.length}) · 🔥 ${streak}d Streak</span>
          </div>
        </div>
        <div style="display:flex; gap:4px; align-items:center; margin-bottom:10px;" title="7-Day Integrity & Focus Streak">
          ${Array.from({ length: 7 }, (_, i) => {
            const active = i < Math.min(7, streak || (pct === 100 ? 1 : 0));
            return `<span style="width:18px;height:8px;border-radius:3px;background:${active ? '#10b981' : 'rgba(255,255,255,0.1)'};display:inline-block;"></span>`;
          }).join('')}
          <span class="user-meta" style="margin-left:6px;">7-Day Integrity Streak</span>
        </div>
        <p class="user-meta" style="margin:0 0 12px;">Great content documents a great life. Lock in your bare-minimum physique, skin, focus, and clean-PR habits daily.</p>
        <div class="user-list" style="margin-bottom:14px;">
          ${habits.map(([key, label]) => `
            <label class="user-row" style="cursor:pointer;">
              <span class="username" style="font-weight:500;">${label}</span>
              <input type="checkbox" class="life-habit-check" data-habit="${key}" ${completed.includes(key) ? 'checked' : ''}>
            </label>
          `).join('')}
        </div>
        <div class="stats-grid" style="margin-bottom:12px;">
          <div class="stat-card">
            <div class="stat-label">Follow-Back Predictor</div>
            <div class="user-meta" style="margin-top:6px;">Ratio <strong>&lt; 2.0x</strong> + <strong>2+ Mutuals</strong> + <strong>C/L &gt; 2.5%</strong> = High odds (~75–95%). Save <strong>&gt; 5x</strong> accounts privately instead.</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Winning Content Cadence</div>
            <div class="user-meta" style="margin-top:6px;"><strong>3 Reels</strong> (Shares, 2s hook) + <strong>2 Carousels</strong> (Saves, Grade A/B) + <strong>3 Pinned Pillars</strong> (Craft, Story, Portrait).</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Things to Avoid</div>
            <div class="user-meta" style="margin-top:6px;">No engagement pods, no unverified promos, no deleting posts early, and keep <strong>PR Like-Guard</strong> ON.</div>
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <button id="copy-ethical-pitch-btn" class="btn btn-sm btn-primary" type="button">💼 Copy Honest Brand-Deal Pitch</button>
          <a href="#/deals" class="btn btn-sm">📄 Open Media Kit &amp; Deals</a>
        </div>
      </div>`;
    })()}

    ${(() => {
      const vault = Array.isArray(account.swipeVault) ? account.swipeVault : [];
      return `
      <div class="card" style="margin-top:16px;">
        <div class="card-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <span>🎵 Audio &amp; Hook Swipe Vault</span>
          <span class="user-meta">${vault.length} saved</span>
        </div>
        ${vault.length === 0 ? `
          <div class="user-meta">Click <strong>🎵 Save Hook</strong> on any post or Reel comment bar on Instagram to save winning opening hooks &amp; trending audio here.</div>
        ` : `
          <div class="user-list">
            ${vault.slice(0, 15).map((v, idx) => `
              <div class="user-row" style="align-items:flex-start; gap:10px;">
                <div style="flex:1; min-width:0;">
                  <div class="username">@${escapeHtml(v.handle || 'creator')} · <span style="color:var(--accent); font-weight:500;">${escapeHtml(v.audio || 'Original Audio')}</span></div>
                  <div class="user-meta" style="margin-top:3px;">${escapeHtml(v.hook || '')}</div>
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                  <button type="button" class="btn btn-sm swipe-copy-btn" data-idx="${idx}">Copy</button>
                  <button type="button" class="btn btn-sm swipe-del-btn" data-idx="${idx}">×</button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>`;
    })()}

    ${(() => {
      const latestSnap = Array.isArray(account.snapshots) && account.snapshots.length
        ? [...account.snapshots].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]
        : null;
      const followersCount = Number(account.ownMonitor?.followers) || latestSnap?.followers?.length || 0;
      const tier = followersCount >= 10000
        ? { name: '10K+ Monetize', missions: ['Pitch 2 brands with your Media Kit PDF', 'Ship 1 high-retention Reel from Swipe Vault', 'Audit & reply to every top comment in 60m'] }
        : followersCount >= 1000
          ? { name: '1K–10K Breakout', missions: ['Warm up 5 Core Fans 15m before posting', 'Publish 1 save-worthy Carousel or Reel', 'Pitch 1 UGC / Gifted-to-Paid brand collab'] }
          : { name: '0–1K Foundation', missions: ['Leave 5 thoughtful comments on niche peers', 'Optimize your 3-Second Bio in Alt+I Studio', 'Save 2 winning hooks to your Swipe Vault'] };
      const todayKey = getLocalDateKey();
      const dm = account.dailyMissions || {};
      const doneMissions = dm.date === todayKey && Array.isArray(dm.completed) ? dm.completed : [];
      const coreFans = Object.values(account.tags || {}).filter((t) => t === 'Core Fan').length;
      const peak = computePeakAudienceWindow(account, latestSnap);
      const vault = Array.isArray(account.swipeVault) ? account.swipeVault : [];
      const daysPlan = [
        ['Mon', 'Reel', vault[0]?.hook || '2-sec pattern interrupt + niche lesson'],
        ['Tue', 'Carousel', vault[1]?.hook || 'Step-by-step saveable checklist (5–7 slides)'],
        ['Wed', 'Stories', 'Behind-the-scenes + 1 interactive Poll'],
        ['Thu', 'Reel', vault[2]?.hook || 'Contrarian truth / myth-buster in your niche'],
        ['Fri', 'Carousel', 'Case study or personal story + soft CTA'],
        ['Sat', 'Reel', 'Fast 10s visual transformation / day-in-life'],
        ['Sun', 'Recap', 'Weekly reflection + Q&A box for next week ideas'],
      ];
      return `
      <div class="card" style="margin-top:16px;">
        <div class="card-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <span>🚀 Influencer Growth Engine (${escapeHtml(tier.name)})</span>
          <span class="badge badge-info" style="font-size:12px;">⭐ Core Fans: ${coreFans}/50 · ⏰ Best Window: ${escapeHtml(peak?.windowLabel || '7–9 PM')}</span>
        </div>
        <div class="user-list" style="margin-bottom:14px;">
          ${tier.missions.map((m, i) => `
            <label class="user-row" style="cursor:pointer;">
              <span class="username" style="font-weight:500;">Mission ${i + 1}: ${escapeHtml(m)}</span>
              <input type="checkbox" class="daily-mission-check" data-midx="${i}" ${doneMissions.includes(i) ? 'checked' : ''}>
            </label>
          `).join('')}
        </div>
        <div class="user-meta" style="margin-bottom:8px;"><strong>Auto-Generated 7-Day Content Calendar</strong> (woven from your Swipe Vault &amp; peak window):</div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:8px;">
          ${daysPlan.map(([day, fmt, idea]) => `
            <div class="stat-card" style="padding:10px;">
              <div class="stat-label">${day} · ${fmt}</div>
              <div class="user-meta" style="margin-top:4px;">${escapeHtml(String(idea).slice(0, 72))}</div>
            </div>
          `).join('')}
        </div>
      </div>`;
    })()}

    ${(() => {
      const churn = computeTimelineChurnStats(account.snapshots || []);
      if (churn.totalTracked === 0) return '';
      return `
      <div class="card" style="margin-top:16px;">
        <h3 style="margin-top:0;">📉 Timeline Retention &amp; Serial Churners (${churn.totalTracked.toLocaleString()} tracked)</h3>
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
  const requestHostAccess = async (rawUrl) => {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== 'https:') return false;
      return Boolean(await chrome.permissions.request({ origins: [`https://${url.hostname}/*`] }));
    } catch { return false; }
  };
  const oPersonaSel = document.getElementById('odyssey-persona-select');
  if (oPersonaSel) {
    oPersonaSel.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), truthPersona: oPersonaSel.value };
      await saveState(state);
      setBanner('success', `Truth Persona switched to ${TRUTH_PERSONAS[oPersonaSel.value]?.label || oPersonaSel.value}.`);
      render();
    });
  }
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
  const ragaToggleBtn = document.getElementById('odyssey-raga-toggle-btn');
  if (ragaToggleBtn) {
    ragaToggleBtn.addEventListener('click', () => {
      const rApi = globalThis.__odysseyRaga;
      if (!rApi) return;
      const curP = state.odysseyPrefs || {};
      const out = rApi.toggleRagaAudio(new Date().getHours(), {
        ragaId: curP.ragaOverride || 'auto',
        volume: Number.isFinite(Number(curP.ragaVolume)) ? Number(curP.ragaVolume) : 0.18,
        droneOnly: curP.ragaMode === 'drone',
      });
      setBanner('info', out.playing ? `Playing ${out.raga.name} (${out.raga.mood}).` : 'Raga paused.');
      render();
    });
  }
  const ragaSel = document.getElementById('odyssey-raga-select');
  if (ragaSel) {
    ragaSel.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), ragaOverride: ragaSel.value };
      await saveState(state);
      const rApi = globalThis.__odysseyRaga;
      if (rApi?.isRagaPlaying?.()) {
        rApi.startRagaAudio(new Date().getHours(), {
          ragaId: ragaSel.value,
          volume: Number(state.odysseyPrefs.ragaVolume ?? 0.18),
          droneOnly: state.odysseyPrefs.ragaMode === 'drone',
        });
      }
      render();
    });
  }
  const ragaModeSel = document.getElementById('odyssey-raga-mode');
  if (ragaModeSel) {
    ragaModeSel.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), ragaMode: ragaModeSel.value };
      await saveState(state);
      const rApi = globalThis.__odysseyRaga;
      if (rApi?.isRagaPlaying?.()) {
        rApi.startRagaAudio(new Date().getHours(), {
          ragaId: state.odysseyPrefs.ragaOverride || 'auto',
          volume: Number(state.odysseyPrefs.ragaVolume ?? 0.18),
          droneOnly: ragaModeSel.value === 'drone',
        });
      }
      render();
    });
  }
  const ragaVol = document.getElementById('odyssey-raga-volume');
  if (ragaVol) {
    ragaVol.addEventListener('input', () => {
      globalThis.__odysseyRaga?.setRagaVolume?.(Number(ragaVol.value));
    });
    ragaVol.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), ragaVolume: Number(ragaVol.value) };
      globalThis.__odysseyRaga?.setRagaVolume?.(Number(ragaVol.value));
      await saveState(state);
    });
  }
  const ragaAutoChk = document.getElementById('odyssey-raga-auto');
  if (ragaAutoChk) {
    ragaAutoChk.addEventListener('change', async () => {
      state.odysseyPrefs = { ...(state.odysseyPrefs || {}), ragaAuto: ragaAutoChk.checked };
      await saveState(state);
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

  document.querySelectorAll('.swipe-copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const item = (account.swipeVault || [])[idx];
      if (!item) return;
      try {
        await navigator.clipboard.writeText(`${item.hook || ''}\n[Audio: ${item.audio || 'Original Audio'}]`);
        setBanner('success', `Copied hook from @${item.handle || 'creator'}.`);
        render();
      } catch {}
    });
  });

  document.querySelectorAll('.swipe-del-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      if (!Array.isArray(account.swipeVault) || idx < 0 || idx >= account.swipeVault.length) return;
      account.swipeVault.splice(idx, 1);
      await saveState(state);
      render();
    });
  });

  document.querySelectorAll('.daily-mission-check').forEach((chk) => {
    chk.addEventListener('change', async () => {
      const idx = Number(chk.dataset.midx);
      if (!Number.isFinite(idx)) return;
      const todayKey = getLocalDateKey();
      const prev = account.dailyMissions || {};
      let completed = prev.date === todayKey && Array.isArray(prev.completed) ? [...prev.completed] : [];
      if (chk.checked && !completed.includes(idx)) completed.push(idx);
      if (!chk.checked) completed = completed.filter((i) => i !== idx);
      account.dailyMissions = { date: todayKey, completed };
      await saveState(state);
      render();
    });
  });

  document.querySelectorAll('.life-habit-check').forEach((chk) => {
    chk.addEventListener('change', async () => {
      const key = chk.dataset.habit;
      if (!key) return;
      const todayKey = getLocalDateKey();
      const prev = account.lifeHabits || {};
      let completed = prev.date === todayKey && Array.isArray(prev.completed) ? [...prev.completed] : [];
      if (chk.checked && !completed.includes(key)) completed.push(key);
      if (!chk.checked) completed = completed.filter((k) => k !== key);
      let streak = Number(prev.streak) || 0;
      let lastCompletedDate = prev.lastCompletedDate || '';
      if (completed.length === 6 && lastCompletedDate !== todayKey) {
        const yesterday = getLocalDateKey(Date.now() - 86400000);
        streak = lastCompletedDate === yesterday ? streak + 1 : 1;
        lastCompletedDate = todayKey;
      }
      account.lifeHabits = { date: todayKey, completed, streak, lastCompletedDate };
      await saveState(state);
      render();
    });
  });

  const pitchBtn = document.getElementById('copy-ethical-pitch-btn');
  if (pitchBtn) {
    pitchBtn.addEventListener('click', async () => {
      const jb = buildMorningJarvisBrief(account, state, profileCache);
      const rc = jb.rateCard || {};
      const pitch = `Hi [Brand Team], I genuinely use [Product] and would love to partner on an authentic Reel + Story sequence. My account (${account.name || 'Creator'}) holds a ${rc.engagementRate ?? 3.5}% ER across ${(rc.followers || 0).toLocaleString()} followers with an organic Audience Authenticity focus (always disclosed with #ad). Happy to share my Media Kit & concept — best, ${account.name || 'Creator'}`;
      try {
        await navigator.clipboard.writeText(pitch);
        setBanner('success', 'Copied honest brand-deal pitch to clipboard.');
        render();
      } catch {}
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

export function renderFood({ state, previewIntel, renderBanner }) {
  const list = Array.isArray(state.foodBucketList) ? state.foodBucketList : [];
  const rules = Array.isArray(state.dietaryRules) ? state.dietaryRules : [];
  const cities = Array.from(new Set(list.map((s) => s.city).filter(Boolean)));
  const activeCity = state._foodCityFilter || 'All';
  const visible = activeCity === 'All' ? list : list.filter((s) => s.city === activeCity);
  const crawl = buildFoodCrawlRoute(visible, activeCity === 'All' ? (visible[0]?.city || '') : activeCity);

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">🍽 City Food Bucket List &amp; Nutrition Intel</h1>
        <p class="page-subtitle">Save dishes from Instagram posts, check ₹ prices, calories, recipes, and launch multi-stop Food Crawl routes.</p>
      </div>
      ${crawl.stops.length > 0 ? `
        <a href="${escapeHtml(sanitizeUrl(crawl.mapsRouteUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
          🗺 Launch ${crawl.stops.length}-Stop Crawl (Est. ₹${crawl.totalBudgetInr.toLocaleString()}) ↗
        </a>
      ` : ''}
    </div>

    ${renderBanner()}

    <div class="card" style="margin-bottom:18px;">
      <h3 style="margin-top:0;">🥗 Dietary Guardrail Profile</h3>
      <p class="user-meta" style="margin-top:0;">Toggle your personal rules — every Instagram food post and saved dish is auto-badged 🟢 / 🟡 / 🔴.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        ${DIETARY_RULES.map((r) => {
          const active = rules.includes(r);
          return `<button type="button" class="btn btn-sm ${active ? 'btn-primary' : ''} food-rule-toggle" data-rule="${escapeHtml(r)}">${active ? '✓ ' : ''}${escapeHtml(r)}</button>`;
        }).join('')}
      </div>
    </div>

    <div class="card" style="margin-bottom:18px;">
      <h3 style="margin-top:0;">🔎 Instant Dish, Price, Calorie &amp; Recipe Analyzer</h3>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
        <input id="food-query-input" type="text" class="input" style="flex:2; min-width:220px;" placeholder="e.g. Devilled Crab @ Mocambo" value="${escapeHtml(previewIntel?.rawQuery || '')}">
        <input id="food-city-input" type="text" class="input" style="flex:1; min-width:140px;" placeholder="City (e.g. Kolkata)" value="${escapeHtml(previewIntel?.city || 'Kolkata')}">
        <button id="food-analyze-btn" type="button" class="btn btn-primary">Analyze Dish</button>
      </div>
      ${previewIntel ? `
        <div class="alert alert-info" style="margin-bottom:10px;">
          <strong>${escapeHtml(previewIntel.dish)}</strong> @ <strong>${escapeHtml(previewIntel.venue)}</strong> (${escapeHtml(previewIntel.city)})
          · <span class="policy-pill">${escapeHtml(previewIntel.guardrail.badge)}</span>
          <div style="margin-top:6px;">
            💰 <strong>${escapeHtml(previewIntel.priceRange)}</strong> (For Two: ${escapeHtml(previewIntel.costForTwo)})
            · 🔥 <strong>${previewIntel.kcal} kcal</strong> (P ${previewIntel.macros.protein}g · C ${previewIntel.macros.carbs}g · F ${previewIntel.macros.fat}g)
            · 🚶 ${previewIntel.walkMinutes} min walk
            ${previewIntel.allergens.length ? ` · ⚠ Allergens: ${escapeHtml(previewIntel.allergens.join(', '))}` : ''}
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
          <button id="food-save-preview-btn" type="button" class="btn btn-sm btn-primary">🔖 Save to Bucket List</button>
          <button id="food-copy-grocery-btn" type="button" class="btn btn-sm">📋 Copy Grocery List</button>
          <a href="${escapeHtml(sanitizeUrl(previewIntel.links.mapsUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">📍 Maps ↗</a>
          <a href="${escapeHtml(sanitizeUrl(previewIntel.links.zomatoUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">🍽 Zomato ↗</a>
          <a href="${escapeHtml(sanitizeUrl(previewIntel.links.swiggyUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">🛵 Swiggy ↗</a>
        </div>
        <div class="user-meta"><strong>Healthy Swap:</strong> ${escapeHtml(previewIntel.swap)}</div>
        <ol style="margin:8px 0 0; padding-left:18px; font-size:12px; color:var(--text-muted);">
          ${previewIntel.steps.map((st) => `<li>${escapeHtml(st)}</li>`).join('')}
        </ol>
      ` : ''}
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
        <h3 style="margin:0;">📍 Saved Food Spots (${visible.length})</h3>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${activeCity === 'All' ? 'btn-primary' : ''} food-city-filter" data-city="All">All (${list.length})</button>
          ${cities.map((c) => `<button type="button" class="btn btn-sm ${activeCity === c ? 'btn-primary' : ''} food-city-filter" data-city="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}
        </div>
      </div>
      ${visible.length === 0 ? '<p class="user-meta">No saved food spots yet. Click <strong>🍽 Food</strong> on any Instagram post or analyze a dish above!</p>' : `
        <div class="user-list">
          ${visible.map((s, idx) => {
            const liveCheck = estimateFoodIntel({ ...s, dietaryRules: rules });
            return `
              <div class="user-row" style="align-items:flex-start;">
                <div style="min-width:0; flex:1;">
                  <div class="username">${escapeHtml(s.dish)} @ ${escapeHtml(s.venue)} <span class="policy-pill" style="margin-left:6px;">${escapeHtml(s.city || 'City')}</span> <span class="policy-pill" style="margin-left:4px;">${escapeHtml(liveCheck.guardrail.badge)}</span></div>
                  <div class="user-meta">${escapeHtml(s.priceRange || liveCheck.priceRange)} · ${s.kcal || liveCheck.kcal} kcal · P ${liveCheck.macros.protein}g / C ${liveCheck.macros.carbs}g / F ${liveCheck.macros.fat}g</div>
                </div>
                <div class="user-actions">
                  <a href="${escapeHtml(sanitizeUrl(liveCheck.links.mapsUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Maps ↗</a>
                  <button type="button" class="btn btn-sm btn-danger food-del-btn" data-id="${escapeHtml(s.id || String(idx))}">×</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

export function attachFoodListeners({ state, saveState, setBanner, render, onPreviewUpdate }) {
  document.querySelectorAll('.food-rule-toggle').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rule = btn.dataset.rule;
      state.dietaryRules = Array.isArray(state.dietaryRules) ? state.dietaryRules : [];
      if (state.dietaryRules.includes(rule)) {
        state.dietaryRules = state.dietaryRules.filter((r) => r !== rule);
      } else {
        state.dietaryRules.push(rule);
      }
      await saveState(state);
      render();
    });
  });

  document.querySelectorAll('.food-city-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      state._foodCityFilter = btn.dataset.city || 'All';
      render();
    });
  });

  const analyzeBtn = document.getElementById('food-analyze-btn');
  const queryInput = document.getElementById('food-query-input');
  const cityInput = document.getElementById('food-city-input');
  if (analyzeBtn && queryInput) {
    analyzeBtn.addEventListener('click', () => {
      const rawQuery = queryInput.value.trim();
      const city = (cityInput?.value || 'Kolkata').trim();
      if (!rawQuery) return;
      const parsed = parseFoodPostContext({ dishOverride: rawQuery, location: city });
      const intel = estimateFoodIntel({
        dish: parsed.dish,
        venue: parsed.venue || rawQuery,
        city: parsed.city,
        dietaryRules: state.dietaryRules || [],
      });
      onPreviewUpdate({ ...intel, rawQuery });
      render();
    });
  }

  const savePreviewBtn = document.getElementById('food-save-preview-btn');
  if (savePreviewBtn) {
    savePreviewBtn.addEventListener('click', async () => {
      const intel = onPreviewUpdate();
      if (!intel) return;
      state.foodBucketList = Array.isArray(state.foodBucketList) ? state.foodBucketList : [];
      state.foodBucketList.unshift({
        id: `food_${Date.now()}`,
        dish: intel.dish,
        venue: intel.venue,
        city: intel.city,
        priceRange: intel.priceRange,
        priceMid: intel.priceMid,
        kcal: intel.kcal,
        savedAt: Date.now(),
      });
      await saveState(state);
      setBanner('success', `Saved ${intel.dish} @ ${intel.venue} to your ${intel.city} Food Bucket List!`);
      render();
    });
  }

  const copyGroceryBtn = document.getElementById('food-copy-grocery-btn');
  if (copyGroceryBtn) {
    copyGroceryBtn.addEventListener('click', async () => {
      const intel = onPreviewUpdate();
      if (!intel) return;
      try {
        await navigator.clipboard.writeText(`${intel.dish} Grocery List:\n- ${intel.groceries.join('\n- ')}`);
        setBanner('success', 'Copied grocery list to clipboard!');
      } catch {
        setBanner('error', 'Clipboard permission denied.');
      }
      render();
    });
  }

  document.querySelectorAll('.food-del-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      state.foodBucketList = (state.foodBucketList || []).filter((s, idx) => (s.id || String(idx)) !== id);
      await saveState(state);
      render();
    });
  });
}
