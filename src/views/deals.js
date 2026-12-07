import { escapeHtml } from '../utils/dom.js';
import { computeDynamicRateCard } from '../jarvis.js';

/**
 * Brand Deal Pipeline & Invoice generator view.
 */
export function renderDeals({ account, dealStatuses, renderBanner }) {
  const deals = account.deals || [];
  const activeDeals = deals.filter((d) => d.status !== 'Paid');
  const paidDeals = deals.filter((d) => d.status === 'Paid');
  const pipelineValue = activeDeals.reduce((sum, d) => sum + (Number(d.rate) || 0), 0);
  const earnedValue = paidDeals.reduce((sum, d) => sum + (Number(d.rate) || 0), 0);

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Brand Deal Pipeline (${escapeHtml(account.name)})</h1>
        <p class="page-subtitle">Track sponsorships, deliverables, rates, and generate invoices locally.</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="export-media-kit-btn" class="btn" type="button">📄 Media Kit</button>
        <button id="compare-shortlist-btn" class="btn" type="button">⚖️ Shortlist Compare</button>
        <button id="export-deals-csv-btn" class="btn" type="button">Export Deals CSV</button>
        <button id="add-deal-btn" class="btn btn-primary" type="button">+ Add Deal</button>
      </div>
    </div>

    ${renderBanner()}

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">Active Deals</div>
        <div class="stat-value">${activeDeals.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Pipeline Value</div>
        <div class="stat-value">$${pipelineValue.toLocaleString()}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Total Earned (Paid)</div>
        <div class="stat-value" style="color:var(--success);">$${earnedValue.toLocaleString()}</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <strong style="font-size:13px;">📊 Campaign ROI &amp; CPM Calculator</strong>
      <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-top:8px;">
        <label class="user-meta">Spend ($)<input id="roi-spend" type="number" min="0" class="input" style="width:110px; display:block; margin-top:4px;" value="${pipelineValue || earnedValue || 250}"></label>
        <label class="user-meta">Views<input id="roi-views" type="number" min="0" class="input" style="width:120px; display:block; margin-top:4px;" value="25000"></label>
        <label class="user-meta">Revenue ($)<input id="roi-rev" type="number" min="0" class="input" style="width:120px; display:block; margin-top:4px;" value="900"></label>
        <div id="roi-output" style="font-size:13px; font-weight:600; padding:8px 0;">CPM: $10.00 · ROAS: 3.60x · Net: +$650</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <strong style="font-size:13px;">🎯 Nano / Micro UGC &amp; Gifted-to-Paid Pitch Pack</strong>
      <p class="user-meta" style="margin:4px 0 10px;">Land deals at any follower count by pitching UGC video rights &amp; authentic testing instead of just shoutouts.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-sm deal-pitch-copy" data-kind="ugc">🎬 Copy UGC Rights Pitch</button>
        <button type="button" class="btn btn-sm deal-pitch-copy" data-kind="gifted">🎁 Copy Gifted Collab Pitch</button>
        <button type="button" class="btn btn-sm deal-pitch-copy" data-kind="upgrade">📈 Copy Gifted → Paid Upgrade</button>
      </div>
    </div>

    <div class="card">
      ${deals.length === 0 ? `
        <div class="empty-state">
          <p>No brand deals tracked yet. Click <strong>+ Add Deal</strong> to log your first sponsorship or outreach.</p>
        </div>
      ` : `
        <div class="user-list">
          ${deals.map((d) => `
            <div class="user-row">
              <div style="min-width:0;">
                <div class="username">${escapeHtml(d.brand)} ${d.handle ? `<span class="user-meta">(@${escapeHtml(d.handle)})</span>` : ''}</div>
                <div class="user-meta">
                  <strong>$${Number(d.rate || 0).toLocaleString()}</strong> · ${escapeHtml(d.deliverable || 'Reel / Story')} ${d.dueDate ? `· Due ${escapeHtml(d.dueDate)}` : ''}
                </div>
                <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:6px;">
                  ${['script', 'draft', 'live', 'invoice'].map((cp) => {
                    const done = Boolean(d.checkpoints?.[cp]);
                    return `<button type="button" class="btn btn-sm deal-cp-btn${done ? ' btn-primary' : ''}" data-id="${escapeHtml(d.id)}" data-cp="${cp}" style="padding:2px 8px; font-size:11px;">${done ? '✓ ' : ''}${cp.charAt(0).toUpperCase() + cp.slice(1)}</button>`;
                  }).join('')}
                </div>
              </div>
              <div class="user-actions">
                <button type="button" class="btn btn-sm deal-brief-btn" data-id="${escapeHtml(d.id)}" title="Copy creator brief">📋 Brief</button>
                <button type="button" class="btn btn-sm deal-invoice-btn" data-id="${escapeHtml(d.id)}" title="Download print-ready HTML invoice">📄 Invoice</button>
                <select class="select btn-sm deal-status-select" data-id="${escapeHtml(d.id)}" aria-label="Deal status">
                  ${dealStatuses.map((st) => `<option value="${escapeHtml(st)}" ${d.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-sm btn-danger delete-deal-btn" data-id="${escapeHtml(d.id)}">×</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

export function buildDealInvoiceHtml(deal, accountName) {
  const issued = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const invNum = `INV-${String(deal.id || Date.now()).replace(/[^0-9]/g, '').slice(-6) || '001'}`;
  const amount = Number(deal.rate || 0).toLocaleString();
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>${escapeHtml(invNum)} — ${escapeHtml(deal.brand)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 0; padding: 40px 24px; background: #f8fafc; }
  .sheet { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 36px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #f1f5f9; padding-bottom: 20px; margin-bottom: 24px; }
  h1 { margin: 0; font-size: 24px; }
  .muted { color: #64748b; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin: 20px 0; }
  th, td { text-align: left; padding: 12px 8px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
  th { color: #475569; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
  .total { text-align: right; font-size: 20px; font-weight: 700; margin-top: 16px; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; } }
</style></head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <h1>INVOICE</h1>
        <div class="muted">${escapeHtml(invNum)} · Issued ${escapeHtml(issued)}</div>
      </div>
      <div style="text-align:right;">
        <strong>From:</strong> ${escapeHtml(accountName || 'Creator')}<br>
        <span class="muted">Status: ${escapeHtml(deal.status || 'Lead')}</span>
      </div>
    </div>
    <p><strong>Bill To:</strong> ${escapeHtml(deal.brand)} ${deal.handle ? `(@${escapeHtml(deal.handle)})` : ''}</p>
    <table>
      <thead><tr><th>Deliverable</th><th>Due Date</th><th style="text-align:right;">Amount (USD)</th></tr></thead>
      <tbody>
        <tr>
          <td>${escapeHtml(deal.deliverable || '1 Reel + 2 Stories')}</td>
          <td>${escapeHtml(deal.dueDate || 'Upon completion')}</td>
          <td style="text-align:right;">$${escapeHtml(amount)}</td>
        </tr>
      </tbody>
    </table>
    <div class="total">Total Due: $${escapeHtml(amount)} USD</div>
  </div>
</body></html>`;
}

export function buildCreatorMediaKitHtml(account = {}, rateCard = null) {
  const rc = rateCard || computeDynamicRateCard(account);
  const name = account.name || 'Creator Studio';
  const paidBrands = (account.deals || [])
    .filter((d) => d.status === 'Paid' || d.status === 'Contracted')
    .slice(0, 6)
    .map((d) => escapeHtml(d.brand))
    .join(' · ');
  const issued = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>Creator Media Kit — ${escapeHtml(name)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 40px 24px; background: #f8fafc; }
  .kit { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 40px; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #e2e8f0; padding-bottom: 20px; margin-bottom: 24px; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #eff6ff; color: #1d4ed8; font-size: 12px; font-weight: 700; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 28px; }
  .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; }
  .lbl { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .val { font-size: 24px; font-weight: 800; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { text-align: left; padding: 12px 10px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
  th { font-size: 12px; text-transform: uppercase; color: #475569; }
  @media print { body { background: #fff; padding: 0; } .kit { border: none; } }
</style></head>
<body>
  <div class="kit">
    <div class="head">
      <div>
        <span class="badge">${escapeHtml(rc.tierLabel)} Creator · Media Kit</span>
        <h1 style="margin:8px 0 4px;">${escapeHtml(name)}</h1>
        <div style="color:#64748b; font-size:13px;">Updated ${escapeHtml(issued)} · 100% Verified Local Metrics</div>
      </div>
    </div>
    <div class="stats">
      <div class="box"><div class="lbl">Followers</div><div class="val">${escapeHtml(Number(rc.followers || 0).toLocaleString())}</div></div>
      <div class="box"><div class="lbl">Engagement Rate</div><div class="val">${escapeHtml(String(rc.engagementRate))}%</div></div>
      <div class="box"><div class="lbl">Creator Tier</div><div class="val">${escapeHtml(rc.tierLabel)}</div></div>
    </div>
    <h3 style="margin:0 0 8px;">Sponsored Partnership Rate Card (USD)</h3>
    <table>
      <thead><tr><th>Package</th><th>Deliverables</th><th style="text-align:right;">Standard Rate</th></tr></thead>
      <tbody>
        <tr><td>Dedicated Reel</td><td>1× Vertical Reel + Usage Link</td><td style="text-align:right;"><strong>$${escapeHtml(rc.reelRate.toLocaleString())}–$${escapeHtml(rc.reelMaxRate.toLocaleString())}</strong></td></tr>
        <tr><td>Story Sequence</td><td>3–4× Frames + Link Sticker</td><td style="text-align:right;"><strong>$${escapeHtml(rc.storySetRate.toLocaleString())}</strong></td></tr>
        <tr><td>Cross-Platform Bundle</td><td>IG Reel + X / Threads / TikTok Cut</td><td style="text-align:right;"><strong>$${escapeHtml(rc.crossPlatformBundle.toLocaleString())}</strong></td></tr>
      </tbody>
    </table>
    ${paidBrands ? `<p style="margin-top:24px; color:#475569; font-size:13px;"><strong>Past &amp; Active Partners:</strong> ${paidBrands}</p>` : ''}
  </div>
</body></html>`;
}

export function attachDealsListeners({ account, state, saveState, setBanner, render, openFormModal, openShortlistCompareModal }) {
  const mediaKitBtn = document.getElementById('export-media-kit-btn');
  if (mediaKitBtn) {
    mediaKitBtn.addEventListener('click', () => {
      const html = buildCreatorMediaKitHtml(account);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = String(account.name || 'creator').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `media-kit-${slug}-${new Date().toISOString().slice(0, 10)}.html`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner('success', 'Exported Creator Media Kit HTML. Open in browser and Print → Save as PDF.');
      render();
    });
  }
  const compareSlBtn = document.getElementById('compare-shortlist-btn');
  if (compareSlBtn) {
    compareSlBtn.addEventListener('click', () => openShortlistCompareModal(account));
  }

  const roiSpend = document.getElementById('roi-spend');
  const roiViews = document.getElementById('roi-views');
  const roiRev = document.getElementById('roi-rev');
  const roiOut = document.getElementById('roi-output');
  const updateRoi = () => {
    if (!roiSpend || !roiViews || !roiRev || !roiOut) return;
    const sp = Math.max(0, Number(roiSpend.value) || 0);
    const vw = Math.max(0, Number(roiViews.value) || 0);
    const rv = Math.max(0, Number(roiRev.value) || 0);
    const cpm = vw > 0 ? ((sp / vw) * 1000).toFixed(2) : '—';
    const roas = sp > 0 ? (rv / sp).toFixed(2) : '—';
    const net = Math.round(rv - sp);
    roiOut.textContent = `CPM: $${cpm} · ROAS: ${roas}x · Net: ${net >= 0 ? `+$${net}` : `-$${Math.abs(net)}`}`;
  };
  [roiSpend, roiViews, roiRev].forEach((el) => el?.addEventListener('input', updateRoi));
  updateRoi();

  document.querySelectorAll('.deal-pitch-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = account.name || 'Creator';
      const rc = computeDynamicRateCard(account);
      const templates = {
        ugc: `Hi [Brand Team], I love [Product] and create high-retention vertical Reels for ${rc.tierLabel.toLowerCase()} audiences (${rc.engagementRate}% ER). I'd love to shoot 2 raw UGC video hooks + 1 edited Reel you can run in paid ads — no posting required. Happy to send concepts & rates! — ${name}`,
        gifted: `Hi [Brand Team], I genuinely use products in the [Niche] space and would love to test [Product] for 14 days. If it's a fit for my audience (${rc.engagementRate}% ER), I'll share an honest Story + Reel breakdown (disclosed #gifted). Let me know where to send my shipping info! — ${name}`,
        upgrade: `Hi [Brand Team], thanks again for sending [Product]! My audience loved the breakdown (${rc.engagementRate}% ER). Since it drove strong saves & replies, I'd love to propose a paid 1-Reel + 3-Story bundle ($${rc.reelRate}) with 30-day usage rights. Want me to send over 2 hook concepts? — ${name}`,
      };
      const text = templates[btn.dataset.kind] || templates.ugc;
      try {
        await navigator.clipboard.writeText(text);
        setBanner('success', 'Copied brand pitch template to clipboard.');
        render();
      } catch {}
    });
  });

  document.querySelectorAll('.deal-cp-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deal = (account.deals || []).find((d) => d.id === btn.dataset.id);
      if (!deal) return;
      deal.checkpoints = deal.checkpoints || {};
      deal.checkpoints[btn.dataset.cp] = !deal.checkpoints[btn.dataset.cp];
      await saveState(state);
      render();
    });
  });

  document.querySelectorAll('.deal-brief-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deal = (account.deals || []).find((d) => d.id === btn.dataset.id);
      if (!deal) return;
      const cps = ['script', 'draft', 'live', 'invoice'].map((c) => `${deal.checkpoints?.[c] ? '[x]' : '[ ]'} ${c}`).join(' · ');
      const text = `Brand: ${deal.brand}${deal.handle ? ` (@${deal.handle})` : ''}\nDeliverable: ${deal.deliverable || 'Reel / Story'}\nRate: $${deal.rate || 0}\nDue: ${deal.dueDate || 'TBD'}\nStatus: ${deal.status}\nCheckpoints: ${cps}`;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = '✓ Copied';
        setTimeout(() => { btn.textContent = '📋 Brief'; }, 1200);
      } catch {}
    });
  });

  document.querySelectorAll('.deal-invoice-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const deal = (account.deals || []).find((d) => d.id === btn.dataset.id);
      if (!deal) return;
      const html = buildDealInvoiceHtml(deal, account.name);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = String(deal.brand || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `invoice-${slug}-${new Date().toISOString().slice(0, 10)}.html`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner('success', `Generated invoice for ${deal.brand}. Open in browser and Print → Save as PDF.`);
      render();
    });
  });

  const addDealBtn = document.getElementById('add-deal-btn');
  if (addDealBtn) {
    addDealBtn.addEventListener('click', () => {
      openFormModal({
        title: 'Add Brand Deal',
        fields: [
          { key: 'brand', label: 'Brand Name', placeholder: 'e.g., Nike, Notion', required: true },
          { key: 'handle', label: 'Brand Instagram @handle (optional)', placeholder: 'nike' },
          { key: 'rate', label: 'Deal Rate (USD)', type: 'number', value: '250', placeholder: '250' },
          { key: 'deliverable', label: 'Deliverable', value: '1 Reel + 2 Stories', placeholder: '1 Reel + 2 Stories' },
          { key: 'dueDate', label: 'Due Date (optional)', placeholder: 'e.g., Dec 10' },
        ],
        submitLabel: 'Add Deal',
        onSubmit: async ({ brand, handle, rate, deliverable, dueDate }) => {
          if (!brand.trim()) return;
          const cleanHandle = handle.replace(/^@/, '').trim();
          const cleanRate = Math.max(0, Number(String(rate).replace(/[^0-9.]/g, '')) || 0);
          account.deals = Array.isArray(account.deals) ? account.deals : [];
          account.deals.unshift({
            id: `deal_${Date.now()}`,
            brand: brand.trim(),
            handle: cleanHandle,
            status: 'Lead',
            rate: cleanRate,
            deliverable: deliverable.trim() || '1 Reel',
            dueDate: dueDate.trim(),
            createdAt: Date.now(),
          });
          await saveState(state);
          setBanner('success', `Added ${brand.trim()} to Brand Deal Pipeline.`);
          render();
        },
      });
    });
  }

  document.querySelectorAll('.deal-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const deal = (account.deals || []).find((d) => d.id === sel.dataset.id);
      if (!deal) return;
      deal.status = sel.value;
      await saveState(state);
      render();
    });
  });

  document.querySelectorAll('.delete-deal-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      account.deals = (account.deals || []).filter((d) => d.id !== btn.dataset.id);
      await saveState(state);
      render();
    });
  });

  const exportDealsBtn = document.getElementById('export-deals-csv-btn');
  if (exportDealsBtn) {
    exportDealsBtn.addEventListener('click', () => {
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['brand', 'handle', 'status', 'rate_usd', 'deliverable', 'due_date'].join(',');
      const lines = (account.deals || []).map((d) =>
        [esc(d.brand), esc(d.handle), esc(d.status), esc(d.rate), esc(d.deliverable), esc(d.dueDate)].join(',')
      );
      const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ig-brand-deals-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }
}
