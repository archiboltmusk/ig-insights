/**
 * Policy & Privacy compliance view.
 */

export function renderPolicy() {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Instagram &amp; Privacy Policy Compliance</h1>
        <p class="page-subtitle">How this extension protects your Instagram account and your data.</p>
      </div>
    </div>

    <div class="card" style="display:flex; flex-direction:column; gap:16px;">
      <div class="alert alert-info">
        <strong>Zero-Risk Account Guarantee:</strong> This extension never accesses <code>instagram.com</code> cookies, never calls private/undocumented Instagram APIs, and never performs automated unfollowing.
      </div>

      <div>
        <h3 style="margin:0 0 6px;">1. Instagram Terms of Use Compliance</h3>
        <p style="color:var(--text-muted); margin:0;">
          Instagram's Terms of Use prohibit automated scraping, unauthorized API access, and bot-driven mass unfollowing.
          Instead, this extension uses Meta's official <strong>Download Your Information (JSON)</strong> workflow and opens standard profile links so you stay in full manual control.
        </p>
      </div>

      <div>
        <h3 style="margin:0 0 6px;">2. Minimal, Transparent Extension Permissions</h3>
        <p style="color:var(--text-muted); margin:0;">
          This extension requests only <code>storage</code>, <code>unlimitedStorage</code>, <code>alarms</code>, <code>notifications</code>, and <code>idle</code> to store snapshots locally, schedule optional reminders/morning briefings, and alert you when idle.
          Content scripts run strictly on already-rendered DOM elements on Instagram and supported creator platforms (X, LinkedIn, YouTube, TikTok, Threads).
          It never requests <code>cookies</code>, <code>tabs</code>, or <code>webRequest</code>.
        </p>
      </div>

      <div>
        <h3 style="margin:0 0 6px;">3. 100% Local Processing &amp; Zero Telemetry</h3>
        <p style="color:var(--text-muted); margin:0;">
          All ZIP extraction and JSON parsing happen strictly inside your browser. No usernames, follower lists, or analytics ever leave your device.
        </p>
      </div>
    </div>
  `;
}
