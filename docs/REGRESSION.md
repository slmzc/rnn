# Regression checklist (run before every release)

Mark each item PASS / FAIL with the build ID. Existing behaviour must not regress.

**Shell**: header shows version; Settings → About shows version, build time, build ID, release notes; all 5 tabs open.
**Radar**: tokens load; filters apply; sort control persists; star adds to Watchlist; card opens detail at the top.
**Detail**: overall breakdown; risk checks show PASS/FAIL/WARNING/UNKNOWN (unrun = UNKNOWN); "Run on-chain check" updates the table; note and watchlist status save.
**Watchlist**: starred tokens appear, notes persist after reload.
**Early Attention**: without proxy shows "not configured" and no numbers; with proxy, numbers match the linked top posts.
**50x Hunter**: default preset applies; presets and custom filters change results; status change persists; Rejected requires a reason; Watch/High Priority adds to Watchlist; no duplicate tokens; CSV export opens; scenarios show 5×/10×/20×/50×.
**Backup/outcomes/GMGN**: export downloads JSON without the proxy key; importing an exported file restores data after confirmation and a bad file is rejected; outcomes appear under the Hunter list; GMGN links open the token and wallet pages.
**X Assist**: links open on x.com in a new tab; pasting sample text shows recognized post counts; warnings appear for duplicates/promo/top-author; saving creates a manual snapshot with n/a fields and no alerts.
**On-chain risk**: after "Run on-chain check" holder concentration shows identified pools/burns separately; Token-2022 extension rows appear when relevant; unidentified owners link to Solscan; failing extensions force HIGH RISK.
**Tokenomics**: unrun on-chain shows "no data"; saving without an https source is rejected; a sourced entry changes the score; weights in Settings change it; clearing removes it.
**Settings**: save/reset work; provider status shows OK/Failed/Not configured correctly.
**Alerts**: rule fires once per cooldown; entry opens the right token.
**Security**: no keys in `app.js`/repo; X proxy key only in browser storage.
**Deploy**: build ID matches the commit; previous release can be redeployed (rollback below).

Rollback: Vercel → Deployments → previous deployment → Promote to Production (or Redeploy). GitHub Pages: Actions → Deploy → Run workflow with the previous tag.
