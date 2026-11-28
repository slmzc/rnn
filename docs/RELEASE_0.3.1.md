# Release 0.3.1 notes
Fix release for the 50x Hunter rank (see CHANGELOG).

## Test results (sandbox, not a browser)
- Syntax check: pass. Hunter tests: unverified FDV/MC (market cap = FDV or missing) is excluded from the rank and shown as "unverified"; real ratios (1.5x, 3x) are still scored, 3x lowers rank; FDV/MC sort puts verified ratios first. Render smoke test for all five tabs, token detail and CSV export: no exception.
## Not tested
Real browser, mobile layout, live provider responses.
## Rollback
Promote the previous Vercel deployment (0.3.0) to Production, or redeploy tag v0.3.0.
