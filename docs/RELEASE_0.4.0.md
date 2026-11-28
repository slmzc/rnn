# Release 0.4.0 notes (roadmap M2, partial)
## Test results (sandbox, not a browser)
Syntax pass. Tokenomics cases: with no verified or sourced data the score is low (only assessable components earn points); on-chain only scores supply structure with Low confidence; active mint authority lowers the score and flags; sourced healthy inputs score high with higher coverage; a large unlock inside 30 days plus high insider share scores low and flags; manual figures without a source link are ignored. Render smoke test of all tabs, detail and CSV export: no exception.
## Not tested / not available
Browser and mobile behaviour; live data. No automatic source for allocations, vesting, unlock dates, emissions or burns; those are manual and sourced. Circulating supply remains unverified.
## Rollback
Promote the previous Vercel deployment (0.3.1) or redeploy tag v0.3.1. Saved tokenomics (`tk`) stays in the browser and is ignored by older versions.
