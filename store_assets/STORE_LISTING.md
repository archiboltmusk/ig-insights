# Multi-Store Submission & Launch Kit — Social PA & IG Insights (v17.0.0)

## Ready-to-Upload Store Packages
Run `npm run build` to generate:
- **Chrome Web Store / Edge Add-ons / Opera Add-ons / Brave:** `dist/ig-insights-v17.0.0-chromium.zip` (and `dist/ig-insights-v17.0.0.zip`)
- **Firefox Add-ons (AMO):** `dist/ig-insights-v17.0.0-firefox.zip` (includes `browser_specific_settings.gecko` + `data_collection_permissions: { required: ["none"] }` + `background.scripts`)

## Store Visual Assets (`store_assets/`)
- `icon128.png` (`icons/icon128.png`) — 128×128 Store Icon
- `promo_440x280.png` — 440×280 Small Promo Tile
- `marquee_1400x560.png` — 1400×560 Marquee Promo Tile
- `screenshot_1_audit.png` — 1280×800 Screenshot 1: 1-Second Profile & ER Audit
- `screenshot_2_studio.png` — 1280×800 Screenshot 2: 9-Tile Grid Planner (`Alt+I`)
- `screenshot_3_pr_guard.png` — 1280×800 Screenshot 3: PR Risk Sentinel & Auto-Blur
- `screenshot_4_jarvis.png` — 1280×800 Screenshot 4: Jarvis Command Palette (`Cmd+Shift+J`)
- `screenshot_5_unfollowers.png` — 1280×800 Screenshot 5: 100% Local Meta-Export Tracker

---

## 1. Chrome Web Store / Edge / Opera Listing Copy

- **Title (38 chars):** `Social PA & IG Insights — Jarvis Suite`
- **Summary (129 chars):** `Local Instagram audit, 9-tile grid planner, PR risk guard, unfollower tracker & Jarvis PA (Cmd+Shift+J). Zero cookies or servers.`
- **Category:** Productivity (Secondary: Social & Communication)
- **Website:** `https://archiboltmusk.github.io/ig-insights/`
- **Privacy Policy URL:** `https://archiboltmusk.github.io/ig-insights/privacy.html`
- **Support / Source URL:** `https://github.com/archiboltmusk/ig-insights/issues`

### Detailed Description
Level up your Instagram & creator workflow with **100% local, zero-cookie, policy-compliant** analytics, brand-safety guards, and an autonomous Jarvis-style Personal Assistant.

**1. Audit Any Profile in 1 Second**
- Live Engagement Rate (`ER %`), Median vs. Spike ER, Pinned vs. Recent ER, Comment Depth (`C/L %`), Brand Trust Score, and Est. Post Value.
- Export clean **Audit CSV** and **Audit PDF** reports in one click.

**2. 9-Tile Grid Studio (`Alt+I`)**
- Drag-and-drop up to 9 upcoming posts directly onto your live Instagram grid with automatic brightness and warmth cohesion scoring.

**3. Brand-Safety & PR Risk Sentinel**
- Flags high-risk AI-bait and low-substance posts in real time.
- Guards `Follow`, `Follow Back`, `Like`, double-tap, and `L` key actions with confirmation prompts.
- Includes **Auto-Blur PR**, **Hide PR Feed Posts**, and **DM Privacy Blur** for screen-sharing.

**4. 100% Local Unfollower & Inbound Fan Tracker**
- Drop Meta's official **Download Your Information (JSON)** ZIP export — parsed 100% client-side.
- Compare snapshots over time, discover **Inbound** fans you don't follow back, and export CSVs.

**5. Jarvis Autonomous PA (`Cmd+Shift+J` / `Ctrl+Shift+J`)**
- Morning briefings, overnight content draft queue, Brand Deal CRM + invoice generator, and 1-click compose across **Instagram, X, LinkedIn, YouTube, TikTok, and Threads**.

**Privacy Guarantee:** Zero external servers, zero telemetry, zero session cookies, and zero automated likes/follows/DMs.

---

## 2. Chrome Web Store Reviewer Justifications (Privacy Practices Tab)

- **Single Purpose:** Provide local creator analytics, grid planning, brand-safety guards, and draft workflow tools inside the browser without external servers or automation.
- **`storage` & `unlimitedStorage`:** Persist user-imported Meta Data Export snapshots, CRM watchlists, grid drafts, and local preferences in `chrome.storage.local`.
- **`alarms`:** Schedule optional local export reminders, morning briefings, and draft queue checks.
- **`notifications`:** Display local desktop notifications for scheduled briefings and reminder alerts.
- **`idle`:** Check user idle state so scheduled briefings appear only when the user is active or returns.
- **Content Scripts (`instagram.com`, `x.com`, `twitter.com`, `linkedin.com`, `youtube.com`, `studio.youtube.com`, `tiktok.com`, `threads.net`):** Run strictly on already-rendered DOM elements to display inline audit metrics, grid previews, PR guards, and user-triggered compose injection. Never reads `cookies` or calls private APIs.
- **Remote Code:** None. All scripts are bundled locally inside the extension package.
- **Data Usage Certification:** No user data is collected, sold, or transferred to third parties.

---

## 3. Firefox Add-ons (AMO) Reviewer Notes

- Package: `dist/ig-insights-v17.0.0-firefox.zip`
- Manifest uses MV3 `background.scripts` (`type: "module"`) and `browser_specific_settings.gecko` with `data_collection_permissions.required: ["none"]`.
- All ZIP/JSON parsing, analytics, and UI rendering run 100% locally with zero remote code execution (`CSP: script-src 'self'; object-src 'self';`).

---

## 4. Launch Buzz Kit (Product Hunt / X / LinkedIn)

**Tagline (58 chars):**
`100% local Instagram audit, grid studio & Jarvis creator PA`

**Launch Post:**
> Most Instagram tools ask for your password, risk your account with private API scraping, and charge \$29/mo.
>
> We built **Social PA & IG Insights (v17.0.0)** — 100% local, open-source, zero cookies:
> - 1-second profile ER & Brand Trust audit + CSV/PDF export
> - 9-tile live grid planner (`Alt+I`)
> - PR Risk Sentinel & Auto-Blur guard
> - Client-side Meta ZIP unfollower tracker
> - Jarvis Command Bar (`Cmd+Shift+J`) across IG, X, LinkedIn, YouTube, TikTok & Threads
>
> Live site & download: https://archiboltmusk.github.io/ig-insights/
