import { escapeHtml, sanitizeUrl, formatDateTime } from '../utils/dom.js';

/**
 * Pro plan & license activation view.
 */
export function renderPro({ state, isPro, freeLimits, billingConfig, renderBanner }) {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">IG Insights Pro</h1>
        <p class="page-subtitle">Unlock multi-account workspaces, unlimited history, and CSV exports.</p>
      </div>
    </div>

    ${renderBanner()}

    <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));">
      <div class="card">
        <h3 style="margin-top:0;">Free Plan</h3>
        <p class="user-meta">Everything needed for personal checks.</p>
        <ul style="padding-left:18px; color:var(--text-muted);">
          <li>1 Instagram profile</li>
          <li>Up to ${freeLimits.maxSnapshotsPerAccount} rolling snapshots (unfollower diff included)</li>
          <li>All relationship tabs &amp; whitelist</li>
          <li>100% local &amp; policy-safe</li>
        </ul>
      </div>

      <div class="card" style="border-color: rgba(236, 72, 153, 0.5);">
        <h3 style="margin-top:0;">Lifetime Pro — ₹499 Launch <span class="user-meta" style="font-size:13px; font-weight:400;">(<del>₹1,799</del> · ₹799 India PPP · $19 Global)</span> ${isPro() ? '<span style="color:var(--success); font-size:13px;">(Active)</span>' : ''}</h3>
        <p class="user-meta">One-time lifetime unlock for creators &amp; freelancers — zero ₹4,000+/mo subscriptions.</p>
        <ul style="padding-left:18px;">
          <li><strong>Unlimited</strong> Instagram &amp; social profiles</li>
          <li><strong>Unlimited</strong> historical snapshots</li>
          <li><strong>CSV &amp; PDF Exports</strong> for any tab or filtered list</li>
          <li><strong>Unlimited</strong> DM snippets &amp; priority schema updates</li>
        </ul>
        <div style="margin-top:16px; display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <a href="${escapeHtml(sanitizeUrl(billingConfig.checkoutUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
            Get Pro License (₹499 / $19) ↗
          </a>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:16px;">
      <h3 style="margin-top:0;">Activate License Key</h3>
      ${isPro() ? `
        <p class="user-meta">Active key: <code>${escapeHtml(state.pro.licenseKey)}</code> (activated ${escapeHtml(formatDateTime(state.pro.activatedAt))})</p>
        <button id="deactivate-pro-btn" class="btn btn-danger btn-sm" type="button">Deactivate License</button>
      ` : `
        <p class="user-meta">
          Enter your Pro license key below. For local testing before connecting Lemon Squeezy / Gumroad, you can use demo key <code>${escapeHtml(billingConfig.demoKey)}</code>.
        </p>
        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:10px;">
          <input id="license-key-input" type="text" class="input" style="min-width:260px;" placeholder="IGPRO-XXXX-XXXX-XXXX">
          <button id="activate-pro-btn" class="btn btn-primary" type="button">Activate</button>
        </div>
      `}
    </div>
  `;
}

export function attachProListeners({ state, saveState, validateLicenseKey, setBanner, render }) {
  const activateBtn = document.getElementById('activate-pro-btn');
  const keyInput = document.getElementById('license-key-input');
  if (activateBtn && keyInput) {
    activateBtn.addEventListener('click', async () => {
      const res = await validateLicenseKey(keyInput.value);
      if (!res.valid) {
        setBanner('error', res.reason || 'Invalid license key.');
        render();
        return;
      }
      state.pro = {
        active: true,
        licenseKey: keyInput.value.trim().toUpperCase(),
        activatedAt: Date.now(),
        lastVerifiedAt: Date.now(),
      };
      await saveState(state);
      setBanner('success', 'IG Insights Pro activated! Unlimited profiles, history, and CSV exports unlocked.');
      render();
    });
  }

  const deactivateBtn = document.getElementById('deactivate-pro-btn');
  if (deactivateBtn) {
    deactivateBtn.addEventListener('click', async () => {
      state.pro = { active: false, licenseKey: '', activatedAt: null };
      await saveState(state);
      setBanner('info', 'Pro license deactivated on this device.');
      render();
    });
  }
}
