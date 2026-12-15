# Privacy Policy — IG Insights

**Effective Date:** November 25, 2026

## 1. Local by Default
IG Insights does **not** collect, transmit, sell, or share your Instagram, TikTok, or X credentials, session cookies, follower/following lists, DMs, or browsing history.

## 2. Local Processing and Optional Network Features
- Official Data Export files (`.zip`, `.json`, `.js`) are parsed strictly inside your browser.
- Snapshots, CRM watchlists, tags, DM snippets, Swipe File hooks, planned grid drafts, and Jarvis PA queues are stored locally on your device using `chrome.storage.local`.
- Client-side DOM enhancements and read-only creator monitoring run strictly on already-rendered elements on `instagram.com`, `x.com`, `twitter.com`, `linkedin.com`, `youtube.com`, `studio.youtube.com`, `tiktok.com`, and `threads.net`.
- Optional Gemini copy generation sends the entered topic and selected bio/context to Google's Gemini API when a user has configured a key. Optional TMDB/custom-directory lookups send the searched handle/name to that provider. An enabled webhook receives the generated briefing. The update check requests the public repository manifest. These features can be left unused; AI has an offline fallback.

## 3. Extension Permissions
- `storage` & `unlimitedStorage`: Persist local snapshots, CRM watchlists, grid drafts, and preferences even for large accounts.
- `alarms`: Powers optional export reminders, morning briefings, and overnight draft queue scheduling.
- `notifications`: Displays local desktop alerts for Jarvis briefings, PR sentinel warnings, or reminder triggers.
- `idle`: Detects user idle state to avoid interrupting active sessions and to surface morning briefings when you return.
- `host_permissions` allow requests to Gemini, TMDB, and GitHub's raw content host. Custom directory and webhook settings request optional access to only the configured HTTPS host; if declined, no request is sent.
- The extension does **not** request `cookies`, `tabs`, or `webRequest`.

## 4. Optional Pro License Verification
If you purchase and activate a Pro license key, only your license key is sent to the configured payment verification provider (e.g., Lemon Squeezy or Gumroad) to verify license status.

## 5. Deleting Your Data
You can delete individual snapshots or clear all stored data anytime from **Snapshot History → Clear All Local Data**, or by uninstalling the extension.
