# Architecture (as of v0.7.0)

Static, client-only PWA (no framework, no database). Hosted on Vercel or GitHub Pages from `dist/`, produced by `node scripts/build.js`.

| File | Role |
|---|---|
| `index.html` | Shell, styles, nav (Radar, Early Attention, 50x Hunter, X Assist, Watchlist, Settings) |
| `app.js` | All logic: discovery, scoring, risk checks, attention, hunter, alerts, UI |
| `sw.js` | Service worker (network-first, same-origin only; provider calls are never cached) |
| `scripts/build.js` | Injects `build-info.js` (version from `package.json`, git ID, time, release notes) and copies to `dist/` |
| `worker/x-proxy.js` | Cloudflare Worker: X API recent-search adapter. The X token lives only there |

## Data sources
- **DexScreener** (public, no key): latest profiles, latest boosts, top boosts, pair metrics (`/tokens/v1/solana/...`). Source of all market numbers.
- **GeckoTerminal** (public): trending and new Solana pools, used only to find extra token addresses. CORS behaviour not verified from a browser; failure degrades to DexScreener-only discovery.
- **Solana RPC** (default public endpoint, configurable): `getAccountInfo`, `getTokenSupply`, `getTokenLargestAccounts`, `getMultipleAccounts` on demand (holder owners, Token-2022 extensions).
- **X** via your Worker (optional). Not verified against live data.

## Storage (browser localStorage only)
`cfg`, `watch`, `risk`, `soc`, `hist`, `alerts`, `alias`, `review`, `cand` (hunter candidates), `tk` (sourced tokenomics), `out` (outcome tracking), `sort`, `hshow`, `hsort`.

## Secrets
No provider secret is in client code. The X token is a Worker secret; the optional proxy key is typed by the user and stays in their browser.

## Known limitations
- Discovery covers DexScreener and GeckoTerminal feeds, not the whole chain.
- Supply is an estimate (FDV ÷ price) until the on-chain check runs; circulating supply is not verified.
- Holder analysis only sees the 20 largest token accounts and identifies only known pool owners and burn addresses. Sell simulation, LP lock/burn, deployer history and wallet clusters are UNKNOWN (need providers).
- Alerts fire only while the app is open. No server-side history; data lives in one browser.
- Not built yet: M2 remaining (automatic allocation/vesting/unlock data), M3 advanced on-chain, M4 smart money, M6 narratives, M7 AI analyst, M8 unified score, M9 catalysts, M10 server monitoring, M11 backtesting, M12 portfolio, M13 optimization.

## X Assist
Client-side only. Builds x.com search URLs and parses pasted text (handle line followed by a time token starts a post; fallback splits on blank lines). Saves optional `soc` records with `source: "manual-paste"` and an `unk` list of fields that are unknown.

## Outcomes and backup
`out[address]` stores first-seen price, rank and liquidity plus first observations after 1/7/30 days. Backup whitelist is `BK` in `app.js`; the X proxy key is excluded from exports. GMGN is link-only (`gmgn.ai/sol/token/<mint>` and `gmgn.ai/sol/address/<wallet>`).
