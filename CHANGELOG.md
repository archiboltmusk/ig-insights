# Changelog

All notable changes to **Social PA & IG Insights — Jarvis Suite** are documented here.

## [17.0.0] - 2026-12-06
### Added
- **Daily Reels/Explore Focus Time-Box & Auto-Grayscale** (`content/focus_and_zen.js`, `popup.html`, `popup.js`) plus **Smart Comment Auto-Hide (`Alt+H`)**.
- **Timeline Retention & Serial Churner Engine** (`computeTimelineChurnStats` in `src/pa.js`) showing 30/60/90-day cohort retention and repeat churners in Jarvis PA.
- **Anonymized Bug Report & Live Selector Health** button in the extension popup (`IG_SELECTOR_HEALTH`).
- **Context-Invalidation Guard** (`safeStorageGet` in `content/ig_enhance.js`) preventing synchronous `Extension context invalidated` errors on open IG tabs after extension reloads.

## [16.1.0] - 2026-12-06
### Added
- Centralized Instagram DOM selector registry & health diagnostics (`content/selectors.js`).
- Automated DOM fixture & manifest integrity test suite (`tests/dom.test.mjs`) and full-repo `npm run lint` coverage.
- 60-Second Onboarding Checklist and 20-item Undo / Action Audit Log in Personal PA (`src/storage.js`, `src/views/pa.js`).
- MIT `LICENSE`, `.github/ISSUE_TEMPLATE/bug_report.md`, and automated tag-based GitHub Release workflow (`.github/workflows/release.yml`).

### Fixed
- **Zen Mode:** Precision count targeting (`data-ig-zen-count`) prevents blurring Story Highlights, liker mini-avatars, and `"Followed by..."` mutuals, while covering Reel/grid view counts.

## [16.0.0] - 2026-12-06
### Added
- **🍽 Food & Place Intel Suite:** `🍽 Food` button in Instagram post modals + `#/food` (`🍽 Food Map`) dashboard route.
- Dish/Venue/City parser (`parseFoodPostContext`), `₹` price & calorie/macro estimator (`estimateFoodIntel`), Dietary Guardrails (`🟢/🟡/🔴`), recipe steps, grocery list copy, and multi-stop Google Maps Food Crawl route builder (`buildFoodCrawlRoute`).

## [15.0.0] - 2026-12-06
### Added
- Recency-weighted peak audience windows (`computePeakAudienceWindow`), time-scaled & authority-aware Dead-Weight scoring (`computeDeadWeightBreakdown`), negation-aware comment sentiment sentinel, unified dynamic rate card, and 7-day PA tip snooze (`dismissedPaTips`).
- Security & privacy patches: backup redaction of `aiApiKey`/`webhookUrl`, CSV formula-injection neutralization, `https://` webhook enforcement, and India PPP Lifetime Pro pricing (`₹499 Launch`).

## [14.0.0] - 2026-12-05
### Added
- Popup Jarvis PA HUD, Competitor Benchmark & Swipe File, 15m Meta Export reminder, Pre-Commit Diff Preview, and Drag-and-Drop 9-Tile Grid Previewer.
