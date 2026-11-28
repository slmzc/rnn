# Release 0.5.0 notes (roadmap M3, partial)
## Test results (sandbox with mocked RPC responses, not a browser, not live data)
- Syntax pass. Holder analysis: a pool owned by the pair address (40%) and the incinerator (10%) were separated; the five remaining owners were reported as unidentified (25%) and not treated as safe.
- Token-2022: a permanent delegate forces HIGH RISK/REJECT labelling; a 5% transfer fee warns; unknown extensions are listed, not scored. Legacy SPL token shows PASS with "no extensions".
- Render smoke test of all tabs, token detail and CSV export: no exception.
## Not tested / not available
Live RPC behaviour (public endpoints may rate-limit `getMultipleAccounts`; use a dedicated RPC URL in Settings if so), mobile layout. Only the 20 largest token accounts are visible. Pools are identified only via the pair address and two Raydium authorities, so other pool types may appear as "unidentified". Not integrated: sell simulation (a swap quote is not a simulation, and Jupiter now requires an API key, so it would need a server-side proxy), LP lock/burn, deployer history, wallet clusters.
## Rollback
Promote the previous Vercel deployment (0.4.0) or redeploy tag v0.4.0. Stored `risk` records from older versions remain readable.
