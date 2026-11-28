# Changelog

## [0.2.1] - 2026-11-28
- Settings: added a "Provider status" heading; release notes no longer show stray backticks.
- Radar and Watchlist: added a sort control (score, newest, liquidity, 1h volume), remembered between visits.
- Refresh button shows a busy state and is disabled while loading.
- Token detail now opens at the top instead of scrolled to the middle, and keeps its scroll position after a check.
- Narrow phones: stat grid and title resize to avoid overflow.

## [0.2.0] - 2026-11-27
- Added visible app version, build time and build ID (Settings → About) injected at build time.
- Added Early Attention tab: X mention windows (15m/1h/6h), unique authors, new-author ratio, baseline comparison, quality indicators, separate attention score v2 with breakdown and trend.
- Added X adapter Worker (`worker/x-proxy.js`) that keeps the X API token server-side. Not verified against live X data until you deploy it and see real results.
- Added PASS / FLAG / UNKNOWN risk checks; unavailable checks stay UNKNOWN.
- Added identity matching by contract address first, with name/alias-only matches marked uncertain and a manual review path.
- Added in-app alert rules with cooldowns and history (fires only while the app is open; Telegram/email not included).
- Social data no longer feeds the overall score; it has its own score.
- Extended CSV export, watchlist status, provider status panel.

## Baseline (untagged)
The deployment before this update had no version metadata. It is recorded as untagged rather than given an invented version.
