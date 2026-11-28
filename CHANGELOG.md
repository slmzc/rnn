# Changelog

## [0.7.0] - 2026-11-28
- GMGN links: GMGN token page in token detail, in X Assist (new "Analytics links" list with DexScreener, GMGN, Solscan, GeckoTerminal) and in the Hunter CSV; GMGN wallet pages for the largest unidentified holders. Links only; no GMGN data is fetched (its API needs a key).
- Outcome tracking: every candidate is recorded at first sight (price, rank, liquidity) and re-observed while the app is open; the Hunter tab shows 1/7/30-day changes and a rank-bucket summary with survivorship warnings.
- Backup: export and import of your watchlist, candidates, notes, tokenomics entries and outcomes as a JSON file. The X proxy key is never exported; imports are validated and replace current data after confirmation.
- Paste Analyzer: a "How I read your paste" panel shows the first parsed posts so you can verify the parser.
- Discovery keeps the 150 most recent candidates (last 31 days) refreshed so outcomes can be observed.

## [0.6.0] - 2026-11-28
- Added X Assist, a free and manual way to research a token on X without the paid API: one-click X search links (contract address, ticker, name, last hour, without reposts, with links, 5+ likes, replies) and a Paste Analyzer for text you copy from X search results.
- The Paste Analyzer reports mentions per window, distinct authors, near-identical posts, top-author share, repeat authors, promotional wording, link share and contract-address share, with plain-language warnings. Parsing is approximate and covers only what was pasted.
- A paste can be saved as a manual, low-confidence attention snapshot: unknown fields are shown as n/a, the sample is marked capped, and when there is too little history the baseline is neutral so no acceleration credit is given. Manual snapshots never trigger alerts.
- The app does not fetch anything from X in this mode. X search operators are X's own and may change.

## [0.5.0] - 2026-11-28
- Roadmap M3, partial: Advanced On-chain Risk using free Solana RPC only. Statuses are now PASS, FAIL, WARNING, UNKNOWN (FLAG renamed FAIL).
- Holder analysis: owners of the 20 largest token accounts are resolved; identified liquidity pools (pair address, Raydium authorities) and burn addresses are separated; the remaining top-10 owners are "unidentified" and never treated as safe. Overall and tokenomics scores use this adjusted figure.
- Token-2022 extension checks: permanent delegate, non-transferable, frozen-by-default accounts and transfer fee of 10% or more fail; smaller transfer fee, transfer hook and pausable warn. A FAIL here forces the HIGH RISK/REJECT label.
- Mint and freeze authority addresses are shown; largest unidentified owners link to Solscan.
- New explicit UNKNOWN rows: sell simulation, LP lock/burn, deployer/creator wallet and holdings, wallet clusters. These need providers that are not integrated.
- Tokens checked before this version show "re-run the on-chain check" for the new rows.

## [0.4.0] - 2026-11-28
- Roadmap M2, partial: Tokenomics Intelligence. Score v1.0 (supply structure 20, FDV/market cap 20, unlock risk 25, insider allocation 20, utility 15; weights configurable in Settings and the version is shown). Only verified (on-chain) or sourced (manual with https link) inputs count; components without data show "no data", earn no points (the score is out of 100 across all weights) and lower confidence; the number of assessable points is displayed.
- Risk indicators: unverified supply, active mint authority, concentrated top-10 wallets, supply discrepancy, large unlock within 30 days, high insider allocation, unknown allocation.
- On-chain check now also records the top-1 holder share.
- Hunter cards show the tokenomics score; sort by tokenomics; CSV includes it.
- Not available automatically (manual entry only): allocations, vesting, unlock dates, emissions, burns, utility. Circulating supply stays unverified.

## [0.3.1] - 2026-11-28
- Fixed: Hunter rank no longer awards the FDV/market cap points when the ratio is unverified. DexScreener frequently reports market cap equal to FDV, so a 1.00x ratio is now shown as "unverified" and excluded from the rank (the rank is scaled over the checks that have data). Ranks of tokens that previously looked alike now spread out.
- CSV export writes "unverified" instead of 1.00 in that case; FDV/MC sorting puts unverified tokens last.
- Known limitation unchanged: real circulating supply needs a tokenomics source (roadmap M2).

## [0.3.0] - 2026-11-28
- Added the 50x Opportunity Hunter tab (roadmap M1), separate from Radar: configurable filters (market cap, total supply, liquidity, preferred FDV/market cap), three presets, interim ranking with breakdown, sorting, statuses (New, Research, Watch, High Priority, Rejected, Archived), rejection reasons, one record per token address, Watchlist integration, CSV export, timestamps and data-source references, 5x/10x/20x/50x scenarios.
- Discovery now also uses DexScreener top boosts and GeckoTerminal trending/new pools (extra token addresses only; market data still comes from DexScreener).
- Total supply shown as an estimate (FDV / price) and replaced by the on-chain value after the on-chain check; mismatches over 10% are flagged.
- Added docs/ARCHITECTURE.md and docs/REGRESSION.md (roadmap M0).
- Limitations: interim rank is not the Opportunity Score (M8) and never estimates the chance of 50x; discovery is not the whole chain; GeckoTerminal browser access unverified.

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
