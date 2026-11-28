# Release 0.3.0 notes

## Test results (run in a sandbox, not a browser)
- Syntax check of `app.js`, `sw.js`: pass.
- Hunter logic with sample pairs: in-band token ranked high; market cap, liquidity and supply out of band excluded; FDV/MC above preference lowers rank without excluding; unknown supply never passes the band filter; one candidate record per token address; on-chain supply replaces the estimate.
- Render smoke test (all five tabs, token detail, CSV export) with stubbed DOM: no exceptions.
- A rank bug (clamped to 0–1) and a wrong rank denominator were found and fixed during testing.

## Not tested
Real browser behaviour, mobile layout, live DexScreener/GeckoTerminal/RPC/X responses (GeckoTerminal CORS in particular).

## Rollback
Redeploy the previous Vercel deployment (Promote to Production), or redeploy tag v0.2.1 via the Pages workflow. Local data (`cand`, `watch`) is unaffected by rollback.
