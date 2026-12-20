# Multi-Store Submission & Launch Kit — IG Insights — Social Hygiene & PA (v18.0.0)

## Ready-to-Upload Store Packages
Run `npm run build` to generate:
- **Chrome Web Store / Edge Add-ons / Opera Add-ons / Brave:** `dist/ig-insights-v18.0.0-chromium.zip` (and `dist/ig-insights-v18.0.0.zip`)
- **Firefox Add-ons (AMO):** `dist/ig-insights-v18.0.0-firefox.zip`

## Store Visual Assets (`store_assets/`)
- `icon128.png` (`icons/icon128.png`) — 128×128 Store Icon
- `promo_440x280.png` — 440×280 Small Promo Tile
- `marquee_1400x560.png` — 1400×560 Marquee Promo Tile
- `screenshot_1_audit.png` — 1280×800 Screenshot 1: 1-Second Profile & ER Audit
- `screenshot_2_studio.png` — 1280×800 Screenshot 2: 9-Tile Grid Planner (`Alt+I`)
- `screenshot_3_pr_guard.png` — 1280×800 Screenshot 3: PR Risk Sentinel & Auto-Blur
- `screenshot_4_jarvis.png` — 1280×800 Screenshot 4: Command Palette (`Cmd+Shift+J`)
- `screenshot_5_unfollowers.png` — 1280×800 Screenshot 5: 100% Local Meta-Export Tracker

---

## 1. Chrome Web Store / Edge / Opera Listing Copy

- **Title (35 chars):** `IG Insights — Social Hygiene & PA`
- **Summary (106 chars):** `Local Instagram hygiene, unfollow triage, PR safety guard, grid planner & daily brief — zero automation.`
- **Category:** Productivity (Secondary: Social & Communication)
- **Website:** Your GitHub Pages URL for `ig-insights`
- **Privacy Policy URL:** Your GitHub Pages URL pointing to `PRIVACY.md`
- **Support / Source URL:** Your `archiboltmusk/ig-insights` GitHub Issues page

### Detailed Description
Clean up your Instagram workflow with **100% local, zero-cookie, policy-compliant** analytics, brand-safety guards, and a daily hygiene assistant — with **zero automated likes, follows, or DMs**.

**1. Audit Any Profile in 1 Second**
- Live Engagement Rate (`ER %`), Median vs. Spike ER, Pinned vs. Recent ER, Comment Depth (`C/L %`), Brand Trust Score, and Est. Post Value.
- Export clean **Audit CSV** and **Audit PDF** reports in one click.

**2. 9-Tile Grid Studio (`Alt+I`)**
- Plan and reorder upcoming posts directly alongside your live Instagram grid with visual cohesion checks.

**3. Brand-Safety & PR Risk Sentinel**
- Flags high-risk AI-bait and low-substance posts in real time.
- Guards `Follow`, `Follow Back`, `Like`, double-tap, and `L` key actions with confirmation prompts.
- Includes **Auto-Blur PR**, **Hide PR Feed Posts**, and **DM Privacy Blur** for screen-sharing.

**4. 100% Local Unfollower & Inbound Fan Tracker**
- Drop Meta's official **Download Your Information (JSON)** ZIP export — parsed 100% client-side.
- Compare snapshots over time (Pro unlocks unlimited accounts and snapshots), discover **Inbound** fans you don't follow back, and export CSVs.

**5. Daily Command Palette (`Cmd+Shift+J` / `Ctrl+Shift+J`)**
- Morning briefings, focus timers (`Zen Focus`), content draft queues, and optional AI copy generation (bring your own Gemini key, or use built-in offline templates).

**Privacy Guarantee:** Zero external tracking servers, zero telemetry, zero session cookies, and zero account automation. Optional network calls occur only if you activate a Pro license key or configure your own Gemini API key / webhook.

---

## 2. Chrome Web Store Reviewer Justifications (Privacy Practices Tab)

- **Single Purpose:** Provide local Instagram hygiene analytics, unfollow triage from user-provided Meta exports, brand-safety guards, and grid/draft planning inside the browser with zero automation.
- **`storage` & `unlimitedStorage`:** Persist user-imported Meta Data Export snapshots, watchlists, grid drafts, and local preferences in `chrome.storage.local`.
- **`alarms`:** Schedule optional local export reminders, morning briefings, and focus/hygiene checks.
- **`notifications`:** Display local desktop notifications for scheduled briefings and reminder alerts.
- **`idle`:** Check user idle state so scheduled briefings appear only when the user is active.
- **Host Permission (`generativelanguage.googleapis.com`):** Used only when a user explicitly configures their own Google Gemini API key to generate creator copy drafts. Unused by default (offline templates included).
- **Optional Host Permission (`https://*/*`):** Requested only at runtime if the user explicitly configures a license verification provider, custom directory lookup, or personal webhook URL.
- **Content Scripts (`instagram.com`):** Run strictly on already-rendered DOM elements to display inline audit metrics, grid previews, focus controls, and PR safety guards. Never reads `cookies` or calls private Instagram APIs.
- **Remote Code:** None. All scripts are bundled locally (`CSP: script-src 'self'; object-src 'self';`).
- **Data Usage Certification:** No user Instagram data, credentials, or browsing history is collected, sold, or transferred to third parties.

---

## 3. Firefox Add-ons (AMO) Reviewer Notes

- Package: `dist/ig-insights-v18.0.0-firefox.zip`
- All ZIP/JSON parsing, analytics, and UI rendering run 100% locally with zero remote code execution (`CSP: script-src 'self'; object-src 'self';`).
- Optional network calls occur only for user-configured Gemini copy generation, user-configured webhooks, or Pro license key verification.

---

## 4. Pre-Publish Billing Checklist (`src/licensing.js`)

Before uploading the final paid build to the Chrome Web Store / Firefox AMO:
1. Create a product on **Lemon Squeezy** (recommended, acts as Merchant of Record for global tax/VAT) or **Gumroad**.
2. In `src/licensing.js`, set:
   - `provider: 'lemonsqueezy'` (or `'gumroad'` + `gumroadProductId`)
   - `allowDemoKey: false`
   - `checkoutUrl: '<YOUR_LIVE_CHECKOUT_URL>'`
3. Run `npm test && npm run build` and upload the fresh zips from `dist/`.

---

## 5. Launch Post Kit (Product Hunt / X / LinkedIn)

**Tagline (59 chars):**
`100% local Instagram hygiene, ER audit & PR guard — zero risk`

**Launch Post:**
> Most Instagram tools ask for your password, risk your account with private API scraping, and charge \$29/mo.
>
> I built **IG Insights (v18.0.0)** — 100% local, zero cookies, zero automation:
> - 1-second profile ER & Brand Trust audit + CSV/PDF export
> - 9-tile live grid planner (`Alt+I`)
> - PR Risk Sentinel & Auto-Blur guard
> - Client-side Meta ZIP unfollower tracker
> - Focus Timer & Command Palette (`Cmd+Shift+J`)
>
> Free core + one-time Pro upgrade for unlimited accounts & snapshots.
