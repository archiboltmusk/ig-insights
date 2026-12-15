# Social PA & IG Insights — Jarvis Creator Suite (v18.0.0)

[![CI](https://github.com/archiboltmusk/ig-insights/actions/workflows/ci.yml/badge.svg)](https://github.com/archiboltmusk/ig-insights/actions/workflows/ci.yml)

**Social PA & IG Insights** is a **100% local, policy-compliant Chrome Manifest V3 extension** designed to level up every part of your Instagram game — combining **On-Page Profile & ER Audits**, **Food & Place Intel (`🍽 Food` + `#/food`)**, a **3-Tab Creator Studio (`Alt+I`)**, **Jarvis Autonomous PA (`Cmd+Shift+J`)**, **Brand-Safety / PR Risk Guards**, and **Meta-Export Unfollower Tracking** with zero OAuth logins, zero external servers, and zero automated bot actions.

🌐 **Website:** https://archiboltmusk.github.io/ig-insights/ *(enable GitHub Pages from `main` → `/docs`)*  
📦 **Direct Download:** [`dist/ig-insights-v18.0.0-chromium.zip`](dist/ig-insights-v18.0.0-chromium.zip) · 🦊 [`dist/ig-insights-v18.0.0-firefox.zip`](dist/ig-insights-v18.0.0-firefox.zip)

---

## Why Use This?
- **Audit Anyone in 1 Second:** See live Engagement Rate (`ER %`), Median vs. Spike-Driven ER, `Pinned vs. Recent ER`, Comment Depth (`C/L %`), `Follow-Back Odds`, `Brand Trust`, `Est. Post Value`, and export 1-click **Audit CSV** & **Audit PDF** reports.
- **Plan a Cohesive 9-Tile Grid (`Alt+I` → Studio):** Drag-and-drop up to 9 upcoming posts directly onto your live Instagram profile grid with automatic brightness/warmth cohesion checks and persistent local storage.
- **Protect Your Public PR & Image:** Detects adult/boudoir/AI-bait/low-substance thirst-trap profiles and feed posts, guards `Follow`, `Follow Back`, `Like`, double-tap, and keyboard `L`, blurs avatars cleanly with **Auto-Blur PR**, and supports **Hide PR Posts** in feed.
- **Track Unfollowers & Inbound Fans Safely:** Parses Meta's official **Download Your Information (JSON)** export 100% client-side, plus live `🔍` check-back auto-detection inside `Following`/`Followers` modals and an **`Inbound`** filter for followers you don't follow back.
- **Jarvis PA & Multi-Platform Copilot (`Cmd+Shift+J`):** Morning briefings, overnight content draft queue, 1-click compose injector across **Instagram, X, LinkedIn, YouTube, TikTok, and Threads**, Brand Deal CRM + invoice generator, and voice mode.
- **Map-Style Touchpad Lightbox & Mobile View:** Pinch-to-zoom anchored at cursor, 2-finger trackpad panning, 2-finger horizontal slide swipe, and a clean 460px Mobile Frame preview.

---

## Quick Installation (Chrome / Edge / Brave)
1. Download [`dist/ig-insights-v18.0.0-chromium.zip`](dist/ig-insights-v18.0.0-chromium.zip) and unzip it (or clone this repo).
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the folder containing `manifest.json`.
5. Open `instagram.com`:
   - Press **`Alt+I`** for the **IG Insights Toolkit** (`CRM` | `Studio` | `Controls`).
   - Press **`Cmd+Shift+J`** (`Ctrl+Shift+J` on Windows/Linux) for the **Jarvis Command Palette**.
   - Click the extension icon → **Open Dashboard** (`index.html#/dashboard`).

---

## How to Import Your Meta Follower Snapshot
1. Instagram → **Settings** → **Accounts Center** → **Your information and permissions** → **Export your information**.
2. Choose **Some of your information** → select **Followers and following** → Format: **JSON**.
3. Download the `.zip` and drop it into **IG Insights → Import** (`index.html#/import`).

---

## Development, Tests & Packaging
```bash
npm test    # Syntax checks + 23 ESM unit tests + 9 PR/Intel regression tests
npm run build   # Builds dist/ig-insights-v18.0.0-chromium.zip & dist/ig-insights-v18.0.0-firefox.zip
```

## Privacy & Policy Compliance
Follower snapshots, profile notes, imports, and drafts stay in local browser storage. Optional Gemini, TMDB, custom-directory, webhook, and update-check features make network requests when used; the relevant text, search query, or briefing is sent to the selected provider. See [PRIVACY.md](PRIVACY.md) for details. Never reads session cookies, never calls private Instagram APIs, and never automates likes/follows/DMs.
