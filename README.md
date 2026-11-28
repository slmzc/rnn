# Early Viral Coin Radar v0.7.0

Static PWA that ranks new Solana tokens into an investigation queue. Research tool only: no wallets, signing or trading, and a score never means a token is safe. See `CHANGELOG.md`.

## Deploy (GitHub Pages via Actions)
1. Push to `main`. In Settings → Pages set Source to **GitHub Actions**.
2. The workflow runs `node scripts/build.js`, which injects version (from `package.json`), build time and git short SHA into `build-info.js` and publishes `dist/`. Settings → About in the app shows them. Without the build step the header shows "unbuilt (dev)".
3. Release: bump `version` in `package.json`, add a `## [x.y.z]` section to `CHANGELOG.md`, push, then `git tag vX.Y.Z && git push --tags`. The build fails if the tag and `package.json` disagree. Never move an existing tag.
4. Rollback: Actions → Deploy → Run workflow → enter the previous tag. (The untagged pre-0.2.0 baseline has no build script; to roll back to it, push it to a branch and deploy that way.)

Local: `node scripts/build.js && cd dist && python3 -m http.server 8000`.

## X attention (needs your own Worker)
GitHub Pages is static, so the X API token must live server-side. `worker/x-proxy.js` is a Cloudflare Worker adapter.
1. Create a Worker, paste `worker/x-proxy.js`.
2. Add secret `X_BEARER_TOKEN` (needs X API access that includes recent search; check current price and limits), secret `PROXY_KEY` (any random string), and variable `ALLOWED_ORIGIN` (e.g. `https://<user>.github.io`, no path).
3. In the app: Settings → X proxy URL = the Worker URL, X proxy access key = your `PROXY_KEY` (kept only in your browser). Then Early Attention → Scan X.

How it works: one query per token (contract address plus token name and your verified aliases), last 6 hours, up to 300 posts. Reposts count as a ratio, not as mentions. Metrics: mentions 15m/1h/6h, unique authors, new-author ratio, baseline from the previous 5 hours, duplicate-text share, top-author share, young-account share. Posts matching only a name/alias rather than the contract mark identity as uncertain (review it manually in the token detail).

## Honest status
- **Not yet verified against live X data.** Worker logic was tested only with mocked posts. Treat X integration as unproven until you see real, traceable numbers (each token links to its top posts).
- If more than 300 posts match, the window is "capped": baseline is unreliable, so the score is dampened and flagged.
- Searching by address can miss posts that only contain shortened links.
- Alerts fire only while the app is open. Telegram/email need a scheduled server job (not included).
- Lock/burn evidence, creator holdings, sell simulation and wallet clustering remain UNKNOWN. Holder concentration includes pool vaults.
- Discovery relies on DexScreener profiles/boosts, so it is biased toward tokens whose teams registered a profile.

## 50x Opportunity Hunter (v0.3.0)
Own tab with configurable screening (default $5M–$10M market cap, 100M–1B supply, $100K liquidity, FDV/MC preferred at 2× or below). Candidates carry a status and are kept one per token. Details: `docs/ARCHITECTURE.md`; release checks: `docs/REGRESSION.md`.
Before merging a release: `git checkout -b dev/v0.3.0`, test on a Vercel preview, then merge and `git tag v0.3.0`. Roadmap milestones M2–M13 are not built yet.

## X Assist (v0.6.0)
Free manual X research: search-link generator plus a Paste Analyzer. For paid, automated data use the Worker (see "X attention"). Costs per X docs at the time of writing: $0.005 per post read, $0.010 per user read, $0.005 per Counts request; check the Developer Console.

## v0.7.0 additions
GMGN links (token and wallet pages), outcome tracking in the Hunter tab, and JSON backup/restore in Settings. Back up before clearing browser data; all state lives in this browser.
