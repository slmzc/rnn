# Release 0.7.0 notes
## Test results (sandbox with stubbed DOM and synthetic data, not a browser, not live data)
- Outcome tracking: a candidate is recorded with price/rank/liquidity; after simulated 8 days and a 2x price, the 1-day and 7-day observations are set and 30-day is not; the summary shows the change and the survivorship warning.
- Backup: export contains no proxy key; import restores sections and keeps the current proxy key; a wrong file and wrongly typed sections are rejected. Only top-level types are validated.
- GMGN URLs are built as gmgn.ai/sol/token/<mint> and gmgn.ai/sol/address/<wallet> (format seen in public integrations; not opened in a browser). Paste Analyzer shows how the first posts were read. Render smoke test: no exception.
## Not tested
Real browser, mobile layout, real x.com copy format, live data. GMGN links assume GMGN keeps its URL scheme. GMGN data (smart money, holder tags) is not integrated: its API needs a key and would go through a server-side proxy.
## Rollback
Promote the previous Vercel deployment (0.6.0) or redeploy tag v0.6.0. New storage key `out` is ignored by older versions.
