# Privacy Policy — IG Insights — Social Hygiene & PA

**Effective Date:** December 20, 2026

## 1. Local by Default
IG Insights does **not** collect, transmit, sell, or share your Instagram credentials, session cookies, follower/following lists, DMs, or browsing history.

## 2. Local Processing and Optional Network Features
- Official Meta Data Export files (`.zip`, `.json`, `.js`) are parsed strictly inside your browser.
- Snapshots, watchlists, tags, DM snippets, Swipe File hooks, planned grid drafts, and hygiene queues are stored locally on your device using `chrome.storage.local`.
- Client-side DOM enhancements run strictly on already-rendered elements on `https://www.instagram.com/*`.
- Optional Gemini copy generation sends only the entered topic and selected bio/context directly to Google's Gemini API (`generativelanguage.googleapis.com`) **only** when you supply your own API key. Offline templates are provided if you leave this unused.
- Optional custom webhook or directory features request runtime permission only for the HTTPS host you configure; if declined, no request is sent.

## 3. Extension Permissions
- `storage` & `unlimitedStorage`: Persist local snapshots, watchlists, grid drafts, and preferences even for large accounts.
- `alarms`: Powers optional export reminders, morning briefings, and focus/hygiene scheduling.
- `notifications`: Displays local desktop alerts for scheduled briefings, PR sentinel warnings, or reminder triggers.
- `idle`: Detects user idle state to avoid interrupting active sessions and to surface morning briefings when you return.
- `host_permissions` (`https://generativelanguage.googleapis.com/*`): Used solely for optional user-configured Gemini copy generation.
- `optional_host_permissions` (`https://*/*`): Requested only at runtime for user-configured HTTPS endpoints (such as custom webhooks or license verification).
- The extension does **not** request `cookies`, `tabs`, or `webRequest`.

## 4. Optional Pro License Verification
If you purchase and activate a Pro license key, only your license key is sent directly to the configured payment verification provider (e.g., Lemon Squeezy or Gumroad) to verify license status.

## 5. Deleting Your Data
You can delete individual snapshots or clear all stored data anytime from **Snapshot History → Clear All Local Data**, or by uninstalling the extension.
