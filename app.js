'use strict';
/* Early Viral Coin Radar: static, client-only. No keys, wallets or signing. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const DEF = { minLiq: 10000, minAgeMin: 15, maxAgeH: 72, minMcap: 50000, maxMcap: 2000000,
  rpc: 'https://api.mainnet-beta.solana.com', social: '', socialKey: '', scanTop: 8, alertAccel: 3, alertGrowth: 2, alertMinAuthors: 15, alertCooldown: 60, hMcMin: 5e6, hMcMax: 1e7, hSupMin: 1e8, hSupMax: 1e9, hLiqMin: 1e5, hFdvMax: 2, hCapital: 1000, tkSup: 20, tkFdv: 20, tkUnl: 25, tkIns: 20, tkUtil: 15 };
const DS = 'https://api.dexscreener.com';
let cfg = { ...DEF, ...LS.get('cfg', {}) }, watch = LS.get('watch', {}), risk = LS.get('risk', {}), soc = LS.get('soc', {});
let rows = [], tab = 'radar', fetchedAt = 0, err = '', hidden = 0, openAddr = null, busy = false, scanning = false;
const BI = window.BUILD_INFO || { version: 'unbuilt', time: '', id: 'local', notes: 'Run node scripts/build.js to inject version metadata.' };
let xSel = '', xTxt = '', xMan = {}, xRes = null, xMsg = '', impMsg = '', out = LS.get('out', {});
let sortBy = LS.get('sort', 'score'), cand = LS.get('cand', {}), tk = LS.get('tk', {}), hShow = LS.get('hshow', 'active'), hSort = LS.get('hsort', 'rank'), hist = LS.get('hist', {}), alerts = LS.get('alerts', []), alias = LS.get('alias', {}), review = LS.get('review', {}), health = {}, scanMsg = '';

const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const fmt = n => n == null ? '—' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + n.toFixed(0);
const ageMin = ms => ms ? (Date.now() - ms) / 6e4 : null;
const ago = m => m == null ? '—' : m < 60 ? Math.round(m) + 'm' : m < 2880 ? (m / 60).toFixed(1) + 'h' : (m / 1440).toFixed(1) + 'd';

async function j(url, opt) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  try {
    const r = await fetch(url, { ...opt, signal: c.signal });
    if (!r.ok) throw new Error(r.status + ' from ' + new URL(url).host);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* M2: discovery. Latest DexScreener profiles + boosts on Solana, then pair metrics. */
const SKIP = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
async function discover() {
  const GT = 'https://api.geckoterminal.com/api/v2/networks/solana/';
  const [p, b, tb, gt, gn] = await Promise.allSettled([j(DS + '/token-profiles/latest/v1'), j(DS + '/token-boosts/latest/v1'), j(DS + '/token-boosts/top/v1'), j(GT + 'trending_pools'), j(GT + 'new_pools')]);
  if (p.status === 'rejected' && b.status === 'rejected') throw p.reason;
  const sol = a => (a.status === 'fulfilled' && Array.isArray(a.value) ? a.value : []).filter(x => x.chainId === 'solana' && x.tokenAddress).map(x => x.tokenAddress);
  const gta = a => (a.status === 'fulfilled' ? a.value?.data || [] : []).map(x => String(x.relationships?.base_token?.data?.id || '').replace(/^solana_/, '')).filter(Boolean);
  const srcs = {}, tag = (l, t) => l.forEach(a => { if (!SKIP.has(a)) (srcs[a] ||= new Set()).add(t); }), boosts = sol(b);
  tag(sol(p), 'dp'); tag(boosts, 'db'); tag(sol(tb), 'dt'); tag(gta(gt), 'gt'); tag(gta(gn), 'gn'); tag(Object.keys(watch).concat(Object.entries(cand).filter(([, c]) => Date.now() - c.t < 31 * 864e5).sort((x, y) => y[1].t - x[1].t).slice(0, 150).map(x => x[0])), 'wl');
  health.gt = gt.status === 'fulfilled' || gn.status === 'fulfilled' ? { ok: true, t: Date.now() } : { ok: false, t: Date.now(), msg: String(gt.reason?.message || gt.reason) };
  const boosted = new Set(boosts), addrs = Object.keys(srcs), chunks = [];
  for (let i = 0; i < addrs.length; i += 30) chunks.push(addrs.slice(i, i + 30));
  const res = await Promise.allSettled(chunks.map(c => j(`${DS}/tokens/v1/solana/${c.join(',')}`)));
  const best = {};
  for (const r of res) if (r.status === 'fulfilled' && Array.isArray(r.value)) for (const pr of r.value) {
    const a = pr.baseToken?.address;                       // one row per token (duplicate prevention): keep the deepest pool
    if (a && (!best[a] || (pr.liquidity?.usd || 0) > (best[a].liquidity?.usd || 0))) best[a] = pr;
  }
  return Object.values(best).map(pr => build(pr, boosted.has(pr.baseToken.address), [...(srcs[pr.baseToken.address] || [])]));
}

/* M5: explainable score. Only components with data count; missing data never adds points. */
function score(p, boosted, rk) {
  const R = [], flags = []; let e = 0, av = 0, pen = 0;
  const add = (t, pts, max) => { R.push({ t, pts, max }); e += pts; };
  const P = (t, n) => { pen += n; R.push({ t, pts: -n }); };
  const liq = p.liquidity?.usd, v = p.volume || {}, h1 = p.txns?.h1, h24 = p.txns?.h24, mc = p.marketCap ?? p.fdv;
  av += 20;
  if (v.h1 != null && v.h6 > 0) { const r = v.h1 / (v.h6 / 6); add(`1h volume is ${r.toFixed(1)}× the 6h hourly average`, cl((r - 1) / 2) * 8, 8); }
  else add('Volume trend unavailable', 0, 8);
  if (h1 && h1.buys + h1.sells >= 20) { const b = h1.buys / (h1.buys + h1.sells); add(`${Math.round(b * 100)}% of 1h trades are buys`, cl((b - .45) / .25) * 6, 6); }
  else add('Under 20 trades in 1h: buy pressure unclear', 0, 6);
  add(liq > 0 ? `Liquidity ${fmt(liq)}` : 'Liquidity missing', liq > 0 ? cl(Math.log10(liq / 1e4) / 1.3) * 6 : 0, 6);
  const mkFrac = e / 20;
  av += 10;
  const inf = p.info || {}, so = inf.socials || [], web = inf.websites?.length || 0, has = t => so.some(s => s.type === t);
  const pq = (web ? 3 : 0) + (has('twitter') ? 3 : 0) + (has('telegram') ? 2 : 0) + (so.length + web >= 3 ? 2 : 0);
  add(pq ? 'Project links published (website, X, Telegram)' : 'No project links on DexScreener', pq, 10);
  if (rk) {
    av += 20; const cc = rk.adj10 ?? rk.top10;
    add('On-chain: authorities and top-10 holders', (rk.mint ? 0 : 6) + (rk.freeze ? 0 : 4) + (cc == null ? 0 : cc <= .3 ? 10 : cc <= .5 ? 6 : cc <= .7 ? 3 : 0), 20);
    if (rk.mint) flags.push('Mint authority is active: supply can be inflated');
    if (rk.freeze) flags.push('Freeze authority is active: wallets can be frozen');
    if (cc > .8) P('Top 10 holders (excluding identified pools and burns) own over 80%', 10);
    else if (cc > .6) P('Top 10 holders (excluding identified pools and burns) own over 60%', 5);
    for (const x of extRisks(rk.ext)) if (x.s === 'FAIL') flags.push(x.t);
  }
  if (h24 && h24.sells === 0 && h24.buys >= 20) flags.push(`No sells in 24h across ${h24.buys} buys: possible sell restriction`);
  if (liq && mc && liq / mc < .02) P('Liquidity is under 2% of market cap', 5);
  if (boosted) P('Paid DexScreener boost detected', 5);
  const total = av ? cl(Math.round(100 * e / av) - pen, 0, 100) : 0;
  const conf = av >= 80 ? 'High' : av >= 50 ? 'Medium' : 'Low';
  let label = total >= 60 ? 'INVESTIGATE' : total >= 40 ? 'WATCH' : 'IGNORE';
  if (conf === 'Low' && label === 'INVESTIGATE') label = 'WATCH';   // partial data can't earn the top label
  if (flags.length) label = flags.length > 1 ? 'REJECT' : 'HIGH RISK';
  if (!(liq >= cfg.minLiq)) label = 'REJECT';
  return { total, conf, label, R, flags, avail: av, mkFrac, checks: checks(p, rk) };
}
const build = (p, boosted, src = []) => { const a = p.baseToken.address, o = { a, p, boosted, src, ...score(p, boosted, risk[a]) }; o.att = attention(o); o.sup = supplyOf(p, risk[a]); o.hn = hunter(o); o.tk = tokenomics(o); return o; };
const rescore = () => { rows = rows.map(r => build(r.p, r.boosted, r.src)); };

/* M4: on-chain checks straight from a Solana RPC (UNKNOWN until run). */
async function rpc(method, params) {
  const r = await j(cfg.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  if (r.error) throw new Error(r.error.message);
  return r.result;
}
const BURN = new Set(['1nc1nerator11111111111111111111111111111111', '11111111111111111111111111111111']);
const POOLAUTH = new Set(['5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', 'GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL']);   // Raydium authorities; most other pools own their vaults via the pair address
const KEEP = ['transferFeeConfig', 'permanentDelegate', 'transferHook', 'defaultAccountState', 'pausableConfig'];
async function runRisk(a) {
  const [acc, sup, big] = await Promise.all([rpc('getAccountInfo', [a, { encoding: 'jsonParsed' }]), rpc('getTokenSupply', [a]), rpc('getTokenLargestAccounts', [a])]);
  const i = acc?.value?.data?.parsed?.info;
  if (!i) throw new Error('Not a readable SPL token mint');
  const total = Number(sup.value.amount), top = big.value.slice(0, 10).reduce((s, x) => s + Number(x.amount), 0), pair = rows.find(x => x.a === a)?.p.pairAddress;
  let hold = { adj10: null, pool: null, burn: null };
  try {   // who owns the 20 largest token accounts; pools and burns are separated, everything else stays "unidentified" (never assumed safe)
    const m = await rpc('getMultipleAccounts', [big.value.map(x => x.address), { encoding: 'jsonParsed' }]), by = {};
    big.value.forEach((x, k) => { const o = m?.value?.[k]?.data?.parsed?.info?.owner || x.address; by[o] = (by[o] || 0) + Number(x.amount) / total; });
    let pool = 0, burn = 0; const un = [];
    for (const [o, sh] of Object.entries(by)) { if (BURN.has(o)) burn += sh; else if (o === pair || POOLAUTH.has(o)) pool += sh; else un.push({ o, s: sh }); }
    un.sort((x, y) => y.s - x.s);
    hold = { adj10: un.slice(0, 10).reduce((s, x) => s + x.s, 0), pool, burn, unid: un.slice(0, 5) };
  } catch {}
  risk[a] = { t: Date.now(), mint: i.mintAuthority || null, freeze: i.freezeAuthority || null, top10: total ? top / total : null, top1: total ? Number(big.value[0]?.amount || 0) / total : null, supply: Number(sup.value.uiAmountString) || total / 10 ** (sup.value.decimals || 0), prog: acc.value.owner, ext: (i.extensions || []).map(x => ({ n: x.extension, s: KEEP.includes(x.extension) ? x.state : null })), ...hold };
  LS.set('risk', risk); health.rpc = { ok: true, t: Date.now() };
}
function extRisks(ext) {   // Token-2022 extensions that can change what a holder is able to do
  const o = [];
  for (const x of ext || []) {
    const t = x.s || {};
    if (x.n === 'permanentDelegate' && t.delegate) o.push({ n: 'Permanent delegate', s: 'FAIL', t: "Permanent delegate can move or burn any holder's tokens" });
    else if (x.n === 'nonTransferable') o.push({ n: 'Non-transferable', s: 'FAIL', t: 'Token is non-transferable' });
    else if (x.n === 'defaultAccountState' && t.accountState === 'frozen') o.push({ n: 'Default account state', s: 'FAIL', t: 'New holder accounts start frozen' });
    else if (x.n === 'transferFeeConfig') {
      const bps = Math.max(+t.newerTransferFee?.transferFeeBasisPoints || 0, +t.olderTransferFee?.transferFeeBasisPoints || 0);
      if (bps >= 1000) o.push({ n: 'Transfer fee', s: 'FAIL', t: `Transfer fee of ${bps / 100}% on every transfer` });
      else if (bps > 0) o.push({ n: 'Transfer fee', s: 'WARNING', t: `Transfer fee of ${bps / 100}% on every transfer` });
    } else if (x.n === 'transferHook' && t.programId) o.push({ n: 'Transfer hook', s: 'WARNING', t: 'A custom program runs on every transfer; sell behaviour cannot be verified here' });
    else if (x.n === 'pausableConfig') o.push({ n: 'Pausable', s: 'WARNING', t: 'Transfers can be paused by an authority' });
  }
  return o;
}
/* M3 stub: optional proxy you host (e.g. a Cloudflare Worker holding the X API key). */
async function runSocial(a) {
  const r0 = rows.find(x => x.a === a), al = [r0?.p.baseToken.name, ...(alias[a] || [])].filter(Boolean).slice(0, 4);
  try {
    const d = await j(`${cfg.social}${cfg.social.includes('?') ? '&' : '?'}q=${encodeURIComponent(a)}&alias=${encodeURIComponent(al.join(','))}`, cfg.socialKey ? { headers: { 'x-proxy-key': cfg.socialKey } } : undefined);
    if (!d || !d.source || typeof d.m1h !== 'number') throw new Error('Unexpected response from X proxy');
    soc[a] = { ...d, t: Date.parse(d.collectedAt) || Date.now() }; LS.set('soc', soc);
    health.x = { ok: true, t: Date.now() }; rescore(); afterSocial(a);
  } catch (x) { health.x = { ok: false, t: Date.now(), msg: String(x.message || x) }; throw x; }
}
/* U2/U4: attention score v2, separate from the overall score. Missing data lowers confidence, never raises score. */
function attention(r) {
  const s = soc[r.a]; if (!s || !s.source || review[r.a] === 'bad') return null;
  const sf = cl(s.m1h / 20) * (s.capped ? .5 : 1), R = [];
  const add = (t, f, max) => R.push({ t, pts: f * max, max });
  add(`Mentions ${s.m1h}/1h vs ${s.baseMentionsHr}/h baseline`, cl(Math.log2((s.m1h + 1) / (s.baseMentionsHr + 1)) / 3) * sf, 30);
  add(`Unique authors ${s.authors1h}/1h vs ${s.baseAuthorsHr}/h baseline`, cl(Math.log2((s.authors1h + 1) / (s.baseAuthorsHr + 1)) / 3) * sf, 25);
  add(`Author diversity (${s.authors1h} authors, ${Math.round(s.dupRatio * 100)}% duplicate text)`, cl(s.authors1h / Math.max(s.m1h, 1)) * (1 - s.dupRatio) * sf, 15);
  add('Engagement per post', cl(Math.log10(1 + s.eng1h / Math.max(s.m1h, 1)) / 1.3) * sf, 10);
  add('Market confirmation', r.mkFrac, 10);
  const uncertain = review[r.a] !== 'ok' && s.aliasOnlyPosts > s.contractPosts;
  const dc = (uncertain ? .1 : .4) + (s.capped ? 0 : .2) + cl(s.sample / 50) * .2 + (risk[r.a] ? .2 : 0);
  add('Data confidence (identity, coverage, sample, on-chain checked)', dc, 10);
  const P = (t, n) => R.push({ t, pts: -n });
  if (s.dupRatio > .4) P('Repetitive wording across posts', 10);
  if (s.topAuthorShare > .3) P('One account wrote over 30% of posts', 10);
  if (s.newAccountRatio > .5) P('Over half the authors are accounts under 30 days old', 8);
  if (uncertain) P('Identity uncertain: posts match name/alias more than the contract', 15);
  const total = cl(Math.round(R.reduce((x, y) => x + y.pts, 0)), 0, 100), conf = dc >= .9 ? 'High' : dc >= .5 ? 'Medium' : 'Low';   // High needs identity, coverage, sample and on-chain checks
  let label = total >= 60 ? 'INVESTIGATE' : total >= 40 ? 'WATCH' : 'IGNORE';
  if ((conf === 'Low' || uncertain) && label === 'INVESTIGATE') label = 'WATCH';
  if (r.flags.length || !(r.p.liquidity?.usd >= cfg.minLiq)) label = 'HIGH RISK';   // critical risk or weak liquidity overrides attention
  return { total, conf, label, R, uncertain };
}
/* U5: PASS / FLAG / UNKNOWN. A check that was not run is UNKNOWN, never PASS. */
function checks(p, rk) {
  const C = [], h24 = p.txns?.h24, liq = p.liquidity?.usd, mc = p.marketCap ?? p.fdv, c = (n, st, note) => C.push({ n, s: st, note }), nr = 'On-chain check not run', sh = x => x ? x.slice(0, 4) + '…' + x.slice(-4) : '';
  c('Mint authority', rk ? (rk.mint ? 'FAIL' : 'PASS') : 'UNKNOWN', rk ? (rk.mint ? 'Active: ' + sh(rk.mint) : 'Revoked') : nr);
  c('Freeze authority', rk ? (rk.freeze ? 'FAIL' : 'PASS') : 'UNKNOWN', rk ? (rk.freeze ? 'Active: ' + sh(rk.freeze) : 'None') : nr);
  if (rk && rk.ext) {
    const x = extRisks(rk.ext);
    if (x.length) x.forEach(e => c(e.n, e.s, e.t)); else c('Token program and extensions', 'PASS', rk.ext.length ? 'Token-2022, no known risky extension (' + rk.ext.map(e => e.n).join(', ') + ')' : 'Standard SPL token, no extensions');
  } else c('Token program and extensions', 'UNKNOWN', rk ? 'Re-run the on-chain check (added in v0.5.0)' : nr);
  const cc = rk && (rk.adj10 ?? rk.top10);
  c('Holder concentration', cc == null ? 'UNKNOWN' : cc > .6 ? 'FAIL' : cc > .4 ? 'WARNING' : 'PASS', cc == null ? nr : rk.adj10 != null ? `Top-10 unidentified owners hold ${pct(cc)}; identified pools ${pct(rk.pool)}, burns ${pct(rk.burn)}. Unidentified is not the same as safe` : `Top 10 token accounts hold ${pct(cc)} (pools not separated; re-run for the detailed analysis)`);
  c('Sell restriction (heuristic)', h24 && h24.sells === 0 && h24.buys >= 20 ? 'FAIL' : 'UNKNOWN', 'Trade-count heuristic only');
  c('Sell simulation', 'UNKNOWN', 'Not run: needs a swap-simulation provider (not integrated)');
  c('Liquidity depth', liq == null ? 'UNKNOWN' : liq >= cfg.minLiq ? 'PASS' : 'FAIL', fmt(liq));
  c('Liquidity vs market cap', liq && mc ? (liq / mc < .02 ? 'FAIL' : liq / mc < .05 ? 'WARNING' : 'PASS') : 'UNKNOWN', liq && mc ? ((liq / mc) * 100).toFixed(1) + '%' : 'Missing data');
  c('Liquidity lock / LP burn', 'UNKNOWN', 'Needs an LP-lock data provider (not integrated)');
  c('Deployer / creator wallet and holdings', 'UNKNOWN', 'Needs a transaction indexer (not integrated)');
  c('Wallet clusters / insider links', 'UNKNOWN', 'Not implemented');
  return C;
}
const holders = rk => rk?.unid?.length ? `<p class="mute">Largest unidentified owners (not assumed safe): ${rk.unid.map(u => `<a href="https://solscan.io/account/${encodeURIComponent(u.o)}" target="_blank" rel="noopener noreferrer">${esc(u.o.slice(0, 4))}…${esc(u.o.slice(-4))}</a> (<a href="${gmw(u.o)}" target="_blank" rel="noopener noreferrer">GMGN</a>) ${pct(u.s)}`).join(' · ')}</p>` : '';
const riskChip = r => { const n = k => r.checks.filter(c => c.s === k).length, f = n('FAIL'), w = n('WARNING'), u = n('UNKNOWN'); return `<span class="chip ${f ? 'bad' : w ? 'warn' : ''}">${f ? f + ' fail · ' : ''}${w ? w + ' warn · ' : ''}${u} unknown</span>`; };
/* U6: alerts evaluated when a scan lands. In-app only: they fire while the app is open. */
function afterSocial(a) {
  const r = rows.find(x => x.a === a), s = soc[a]; if (!r?.att) return;
  const h = hist[a] = hist[a] || []; if (!h.length || s.t - h[h.length - 1].t > 3e5) h.push({ t: s.t, m: s.m1h, s: r.att.total });
  hist[a] = h.slice(-30); LS.set('hist', hist);
  const acc = (s.m1h + 1) / (s.baseMentionsHr + 1), gr = (s.authors1h + 1) / (s.baseAuthorsHr + 1), last = alerts.find(x => x.a === a);
  if (acc >= cfg.alertAccel && gr >= cfg.alertGrowth && s.authors1h >= cfg.alertMinAuthors && !r.att.uncertain && (!last || s.t - last.t > cfg.alertCooldown * 6e4)) {
    const f = r.checks.filter(c => c.s === 'FAIL').length, u = r.checks.filter(c => c.s === 'UNKNOWN').length;
    const text = `${s.m1h} mentions/1h (${acc.toFixed(1)}× baseline), ${s.authors1h} authors (${gr.toFixed(1)}×). ${r.att.label}. Risk: ${f} flag(s), ${u} unknown. X data from ${new Date(s.t).toLocaleTimeString()}.`;
    alerts = [{ t: s.t, a, sym: r.p.baseToken.symbol, text }, ...alerts].slice(0, 100); LS.set('alerts', alerts);
    if (window.Notification?.permission === 'granted') try { new Notification('Coin Radar: ' + r.p.baseToken.symbol, { body: text }); } catch {}
  }
}
async function scan() {
  if (!cfg.social || scanning) return; scanning = true; scanMsg = '';
  const q = rows.filter(inRange).sort((x, y) => y.total - x.total).filter(r => !(soc[r.a] && Date.now() - soc[r.a].t < 6e5)).slice(0, cfg.scanTop);
  let n = 0, stopped = false;
  for (const r of q) {
    scanMsg = `Scanning X ${++n}/${q.length}…`; render();
    try { await runSocial(r.a); } catch (x) { scanMsg = 'X scan stopped: ' + (x.message || x); stopped = true; break; }
  }
  if (!stopped) scanMsg = q.length ? `Scanned ${q.length} token(s) at ${new Date().toLocaleTimeString()}` : 'Everything was scanned in the last 10 minutes';
  scanning = false; render();
}

/* M1: 50x Opportunity Hunter. Interim rank only; the unified Opportunity Score arrives in M8. */
const PRE = {
  default: { name: '50x default ($5M–$10M)', hMcMin: 5e6, hMcMax: 1e7, hSupMin: 1e8, hSupMax: 1e9, hLiqMin: 1e5, hFdvMax: 2 },
  wide: { name: 'Wider net ($1M–$25M)', hMcMin: 1e6, hMcMax: 2.5e7, hSupMin: 5e7, hSupMax: 5e9, hLiqMin: 5e4, hFdvMax: 3 },
  micro: { name: 'Micro caps ($0.5M–$5M)', hMcMin: 5e5, hMcMax: 5e6, hSupMin: 1e7, hSupMax: 5e9, hLiqMin: 2.5e4, hFdvMax: 3 }
};
const TK_VER = '1.0', pct = v => Math.round(Number(v) * 100) + '%';
const STAT = ['New', 'Research', 'Watch', 'High Priority', 'Rejected', 'Archived'];
// DexScreener often reports market cap = FDV when circulating supply is unknown, so a ratio of ~1.00 is unverified, not "no dilution".
const fdvMc = p => { const mc = p.marketCap, fd = p.fdv; return mc > 0 && fd > 0 ? { ratio: fd / mc, known: Math.abs(fd / mc - 1) > 0.005 } : { ratio: null, known: false }; };
const compact = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : Number(n).toFixed(0);
const fmtPx = v => v < 0.01 ? v.toPrecision(3) : v.toFixed(4);
const lst = l => `<ul class="r">${l.map(x => `<li><span>${x[0]}</span><b>${x[1]}</b></li>`).join('')}</ul>`;
function supplyOf(p, rk) {   // total supply: on-chain when checked, otherwise an estimate of FDV ÷ price
  const px = +p.priceUsd, fd = p.fdv, mc = p.marketCap ?? p.fdv, d = px > 0 && fd > 0 ? fd / px : null, circ = px > 0 && mc > 0 ? mc / px : null;
  return rk?.supply > 0 ? { total: rk.supply, src: 'on-chain', circ, derived: d } : { total: d, src: d ? 'derived' : 'unknown', circ };
}
function hunter(r) {
  const p = r.p, mc = p.marketCap ?? p.fdv, liq = p.liquidity?.usd, sp = r.sup.total, fm = fdvMc(p), ratio = fm.known ? fm.ratio : null, R = [], rk = risk[r.a]; let na = false;
  const fit = { mc: mc >= cfg.hMcMin && mc <= cfg.hMcMax, sup: sp >= cfg.hSupMin && sp <= cfg.hSupMax, liq: liq >= cfg.hLiqMin };
  const add = (t, pts, max) => R.push({ t, pts, max });
  add(`Market cap ${fmt(mc)} vs band ${fmt(cfg.hMcMin)}–${fmt(cfg.hMcMax)}`, fit.mc ? 10 : 0, 10);
  add(sp ? `Total supply ${compact(sp)} (${r.sup.src}) vs ${compact(cfg.hSupMin)}–${compact(cfg.hSupMax)}` : 'Total supply unknown', fit.sup ? 10 : 0, 10);
  add(`Liquidity ${fmt(liq)} vs minimum ${fmt(cfg.hLiqMin)}`, fit.liq ? 10 : 0, 10);
  if (ratio) add(`FDV / market cap ${ratio.toFixed(2)}× (preferred ${cfg.hFdvMax}× or below)`, 10 * cl(cfg.hFdvMax / ratio), 10);
  else { na = true; R.push({ t: 'FDV / market cap unverified (market cap equals FDV or is missing): not scored', pts: 0, max: 0, na: true }); }
  add('Market momentum and depth', r.mkFrac * 30, 30);
  add('Project links', r.R.find(x => x.max === 10)?.pts || 0, 10);   // reuses the overall score's project-links component
  let av = na ? 70 : 80; if (rk) { av += 20; add('On-chain: authorities and top-10 holders', r.R.find(x => x.max === 20)?.pts || 0, 20); }
  return { rank: cl(Math.round(100 * R.reduce((s, x) => s + x.pts, 0) / av), 0, 100), R, fit, conf: rk && r.sup.src === 'on-chain' ? 'Medium' : 'Low', inBand: fit.mc && fit.sup && fit.liq };
}
function syncCand() {   // one record per token address; created the first time a token passes the hard filters
  let ch = false;
  for (const r of rows) {
    if (!cand[r.a] && r.hn.inBand) { cand[r.a] = { status: 'New', reason: '', t: Date.now() }; ch = true; }
    if (cand[r.a] && !out[r.a]) { out[r.a] = { sym: r.p.baseToken.symbol, name: r.p.baseToken.name, t0: Date.now(), px0: +r.p.priceUsd || null, rank0: r.hn.rank, liq0: r.p.liquidity?.usd ?? null, m: {} }; ch = true; }
  }
  const ks = Object.keys(out); if (ks.length > 500) { ks.sort((x, y) => out[x].t0 - out[y].t0).slice(0, ks.length - 500).forEach(k => delete out[k]); }
  if (ch) { LS.set('cand', cand); LS.set('out', out); }
}
function hlist() {
  const act = ['New', 'Research', 'Watch', 'High Priority'], keep = ['Research', 'Watch', 'High Priority'], mc = r => r.p.marketCap ?? r.p.fdv ?? 0, rt = r => { const f = fdvMc(r.p); return f.known ? f.ratio : 99; };
  const l = rows.filter(r => { const c = cand[r.a]; if (!c) return false; if (hShow === 'all') return true; if (hShow === 'active') return act.includes(c.status) && (r.hn.inBand || keep.includes(c.status)); return c.status === hShow; });
  const k = { rank: r => r.hn.rank, mcap: mc, liq: r => r.p.liquidity?.usd || 0, new: r => cand[r.a].t, fdv: r => -rt(r), tk: r => r.tk.score ?? -1 }[hSort] || (r => r.hn.rank), bad = r => r.label === 'HIGH RISK' || r.label === 'REJECT';
  return l.sort((x, y) => bad(x) - bad(y) || k(y) - k(x));
}
function hcard(r) {
  const p = r.p, b = p.baseToken, h = r.hn, c = cand[r.a], mc = p.marketCap ?? p.fdv, fm = fdvMc(p), ratio = fm.known ? fm.ratio : null, bad = r.label === 'HIGH RISK' || r.label === 'REJECT';
  return `<article class="card" tabindex="0" data-a="${esc(r.a)}">
<div class="ring" style="--s:${h.rank};--c:${bad ? 'var(--bad)' : 'var(--acc)'}"><b>${h.rank}</b></div>
<div class="mid"><h3>${esc(b.symbol)} <small>${esc(b.name)}</small></h3>
<p class="chips"><span class="chip ${c.status === 'High Priority' ? 'INVESTIGATE' : c.status === 'Rejected' ? 'bad' : ''}">${esc(c.status)}</span>${bad ? `<span class="chip bad">${r.label}</span>` : ''}<span class="chip">${h.conf} confidence</span>${h.inBand ? '' : '<span class="chip warn">outside filters</span>'}<span class="chip">${r.tk.score == null ? 'Tokenomics UNKNOWN' : 'Tokenomics ' + r.tk.score + ' · ' + r.tk.conf}</span>${riskChip(r)}</p>
<dl><div><dt>Mkt cap</dt><dd>${fmt(mc)}</dd></div><div><dt>Supply</dt><dd>${r.sup.total ? compact(r.sup.total) + (r.sup.src === 'derived' ? '*' : '') : '—'}</dd></div><div><dt>Liquidity</dt><dd>${fmt(p.liquidity?.usd)}</dd></div><div><dt>FDV/MC</dt><dd>${ratio ? ratio.toFixed(2) + '×' : 'unverified'}</dd></div></dl></div>
<button class="star" data-star="${esc(r.a)}" aria-label="${watch[r.a] ? 'Remove from' : 'Add to'} watchlist">${watch[r.a] ? '★' : '☆'}</button></article>`;
}
function hview() {
  const l = hlist(), f = (k, lb) => `<label for="${k}">${lb}</label><input id="${k}" type="number" value="${cfg[k]}">`;
  const cur = Object.keys(PRE).find(k => Object.keys(PRE[k]).every(x => x === 'name' || cfg[x] === PRE[k][x])) || 'custom';
  const opt = (v, t, s) => `<option value="${v}"${s === v ? ' selected' : ''}>${t}</option>`;
  return `<h2>50x Opportunity Hunter</h2><div class="bar"><button data-act="refresh"${busy ? ' disabled' : ''}>${busy ? 'Refreshing…' : 'Refresh'}</button><label class="mute" for="hpre">Preset</label><select id="hpre">${Object.keys(PRE).map(k => opt(k, PRE[k].name, cur)).join('')}${opt('custom', 'Custom', cur)}</select><label class="mute" for="hshow">Show</label><select id="hshow">${[['active', 'Active'], ['all', 'All'], ...STAT.map(x => [x, x])].map(o => opt(o[0], o[1], hShow)).join('')}</select><label class="mute" for="hsort">Sort</label><select id="hsort">${[['rank', 'Interim rank'], ['mcap', 'Market cap'], ['liq', 'Liquidity'], ['new', 'First seen'], ['fdv', 'FDV/MC'], ['tk', 'Tokenomics']].map(o => opt(o[0], o[1], hSort)).join('')}</select><button data-act="hexp">Export CSV</button></div>
<details><summary>Filters (all configurable)</summary>${f('hMcMin', 'Market cap minimum (USD)')}${f('hMcMax', 'Market cap maximum (USD)')}${f('hSupMin', 'Total supply minimum')}${f('hSupMax', 'Total supply maximum')}${f('hLiqMin', 'Liquidity minimum (USD)')}${f('hFdvMax', 'Preferred FDV / market cap, at most (×; soft, lowers rank only)')}${f('hCapital', 'Hypothetical capital for scenarios (USD)')}<div class="row"><button data-act="happly">Apply filters</button></div></details>
<p class="mute">${l.length} candidates · Solana · market data ${fetchedAt ? new Date(fetchedAt).toLocaleTimeString() : 'not loaded'}. * supply estimated as FDV ÷ price until you run the on-chain check. Discovery covers DexScreener profiles/boosts and GeckoTerminal trending/new pools, not the whole chain. The interim rank is not the Opportunity Score and never estimates the chance of a 50× move.</p>` +
    (err ? `<p class="flag">Could not load data: ${esc(err)}.</p>` : '') + (l.length ? `<div class="grid">${l.map(hcard).join('')}</div>` : `<p class="empty">${busy ? 'Scanning…' : 'No candidates match. Loosen the filters or pick another preset.'}</p>`) + ovw();
}
function hblock(r) {
  const h = r.hn, p = r.p, c = cand[r.a], sp = r.sup, mc = p.marketCap ?? p.fdv, fm = fdvMc(p), ratio = fm.ratio, px = +p.priceUsd, rk = risk[r.a];
  const SL = { dp: 'DexScreener latest profiles', db: 'DexScreener latest boosts', dt: 'DexScreener top boosts', gt: 'GeckoTerminal trending pools', gn: 'GeckoTerminal new pools', wl: 'Your watchlist or candidates' };
  const sc = px > 0 && mc > 0 ? [5, 10, 20, 50].map(n => [`${n}×`, `${fmt(mc * n)} cap · ${fmtPx(px * n)} · ${fmt(cfg.hCapital)} → ${fmt(cfg.hCapital * n)}`]) : [];
  const mis = sp.src === 'on-chain' && sp.derived && Math.abs(sp.derived / sp.total - 1) > .1 ? `<p class="flag">Supply mismatch: DexScreener-derived ${compact(sp.derived)} vs on-chain ${compact(sp.total)}.</p>` : '';
  const why = ['Low liquidity', 'Concentrated holders', 'Mint or freeze authority active', 'Unclear tokenomics', 'Social activity looks artificial', 'Outside my criteria'];
  return `<h4>50x Hunter</h4><p class="chips"><span class="chip">Interim rank ${h.rank}</span><span class="chip">${h.conf} confidence</span>${h.inBand ? '' : '<span class="chip warn">outside current filters</span>'}</p>
<label for="hstat">Candidate status</label><select id="hstat">${STAT.map(s => `<option${(c?.status || 'New') === s ? ' selected' : ''}>${s}</option>`).join('')}</select>
<label for="hreason">Rejection reason (required for Rejected)</label><input id="hreason" list="hr" value="${esc(c?.reason || '')}"><datalist id="hr">${why.map(w => `<option value="${w}">`).join('')}</datalist>
<div class="row"><button data-act="hstat">Save status</button></div>
<ul class="r">${h.R.map(x => `<li><span>${esc(x.t)}</span><b>${x.na ? 'not scored' : x.pts.toFixed(1) + ' / ' + x.max}</b></li>`).join('')}</ul>${mis}
${lst([['Total supply', sp.total ? `${compact(sp.total)} (${sp.src === 'on-chain' ? 'on-chain, verified' : 'estimate: FDV ÷ price, unverified'})` : 'UNKNOWN'], ['Circulating (estimate)', sp.circ ? compact(sp.circ) + ' (DexScreener often sets market cap = FDV)' : 'UNKNOWN'], ['FDV / market cap', ratio ? ratio.toFixed(2) + '×' + (fm.known ? '' : ' (unverified: market cap equals FDV)') : 'UNKNOWN'], ['Price', px > 0 ? '$' + fmtPx(px) : '—']])}
<p class="mute">Illustrative arithmetic, not a forecast. It ignores dilution, slippage, fees and exit liquidity (liquidity is ${mc && p.liquidity?.usd ? ((p.liquidity.usd / mc) * 100).toFixed(1) + '% of market cap' : 'unknown'}).</p>${lst(sc)}
<p class="mute">First seen ${c ? new Date(c.t).toLocaleString() : '—'} · market data ${fetchedAt ? new Date(fetchedAt).toLocaleTimeString() : '—'} · on-chain ${rk ? new Date(rk.t).toLocaleTimeString() : 'not checked'}<br>Found via: ${(r.src || []).map(x => SL[x]).filter(Boolean).join(', ') || '—'}. Market data: DexScreener pairs API.</p>`;
}
/* M2 (partial): tokenomics score v1.0. Only verified or sourced inputs count; no data is shown as "no data", never as zero risk. */
function tokenomics(r) {
  const rk = risk[r.a], m = tk[r.a], fm = fdvMc(r.p), R = [], F = [], W = [cfg.tkSup, cfg.tkFdv, cfg.tkUnl, cfg.tkIns, cfg.tkUtil];
  let e = 0, av = 0;
  const add = (t, f, max) => { R.push({ t, pts: f * max, max }); e += f * max; av += max; };
  const na = (t, max) => R.push({ t, pts: 0, max, na: true });
  const ok = m && /^https:\/\//.test(m.src || '');
  if (rk && r.sup.src === 'on-chain') {
    const cc = rk.adj10 ?? rk.top10;
    add(`Verified supply ${compact(r.sup.total)}; mint ${rk.mint ? 'ACTIVE' : 'revoked'}; top-10 ${rk.adj10 != null ? 'unidentified ' : ''}hold ${cc == null ? '?' : pct(cc)}${rk.top1 != null ? ', top-1 ' + pct(rk.top1) : ''}`, (rk.mint ? .25 : 1) * (cc == null ? .5 : cc <= .5 ? 1 : cc <= .7 ? .6 : .2), cfg.tkSup);
    if (rk.mint) F.push('Mint authority active: supply is not fixed');
    if (cc > .6) F.push(`Top-10 wallets hold ${pct(cc)}${rk.adj10 != null ? ' (unidentified owners)' : ' (may include pool vaults)'}`);
    if (r.sup.derived && Math.abs(r.sup.derived / r.sup.total - 1) > .1) F.push('DexScreener-implied supply differs from on-chain by over 10%');
  } else { na('Supply structure: run the on-chain check', cfg.tkSup); F.push('Total supply is an unverified estimate'); }
  if (fm.known) add(`FDV / market cap ${fm.ratio.toFixed(2)}×`, cl(cfg.hFdvMax / fm.ratio), cfg.tkFdv); else na('FDV / market cap unverified', cfg.tkFdv);
  if (ok && m.unlockPct != null) {
    const d = m.unlockDate ? (Date.parse(m.unlockDate) - Date.now()) / 864e5 : null, soon = d != null && d >= 0 && d <= 30;
    add(m.unlockPct ? `Next unlock ${m.unlockPct}% of supply${d != null ? ' in ' + Math.round(d) + ' days' : ''}` : 'No unlocks reported (sourced)', m.unlockPct ? 1 - cl(m.unlockPct / (soon ? 5 : 15)) : 1, cfg.tkUnl);
    if (soon && m.unlockPct >= 5) F.push(`Large unlock (${m.unlockPct}%) within 30 days`);
  } else na('Unlock risk: no sourced data', cfg.tkUnl);
  if (ok && m.team != null && m.investor != null) {
    const ins = m.team + m.investor; add(`Team + investor allocation ${ins}%`, 1 - cl((ins - 15) / 35), cfg.tkIns);
    if (ins > 40) F.push(`High insider allocation (${ins}%)`);
  } else { na('Insider allocation: no sourced data', cfg.tkIns); F.push('Allocation and vesting are UNKNOWN (no sourced data)'); }
  if (ok && m.util) add(`Utility: ${m.util}`, { Unclear: 0, Some: .5, Clear: 1 }[m.util] ?? 0, cfg.tkUtil); else na('Utility and demand: no sourced data', cfg.tkUtil);
  const cov = av / (W.reduce((a, b) => a + b, 0) || 1);
  const tot = W.reduce((a, b) => a + b, 0) || 1;   // missing data earns no points; the score is out of all weights
  return { score: av ? Math.round(100 * e / tot) : null, assessable: Math.round(100 * av / tot), coverage: cov, conf: cov >= .8 ? 'High' : cov >= .5 ? 'Medium' : 'Low', R, F };
}
function tkblock(r) {
  const t = r.tk, m = tk[r.a] || {}, v = k => esc(m[k] ?? '');
  return `<h4>Tokenomics (score v${TK_VER})</h4><p class="chips"><span class="chip">${t.score == null ? 'No score' : 'Score ' + t.score}</span><span class="chip">${t.assessable} of 100 points assessable</span><span class="chip">${t.conf} confidence</span></p>
${t.F.map(f => `<p class="flag">⚠ ${esc(f)}</p>`).join('')}
<ul class="r">${t.R.map(x => `<li><span>${esc(x.t)}</span><b>${x.na ? 'no data' : x.pts.toFixed(1) + ' / ' + x.max}</b></li>`).join('')}</ul>
<details><summary>Enter sourced tokenomics</summary>
<label for="tkTeam">Team allocation (%)</label><input id="tkTeam" type="number" value="${v('team')}"><label for="tkInv">Investor allocation (%)</label><input id="tkInv" type="number" value="${v('investor')}"><label for="tkTre">Treasury allocation (%)</label><input id="tkTre" type="number" value="${v('treasury')}">
<label for="tkUnlP">Next unlock (% of total supply; 0 = none)</label><input id="tkUnlP" type="number" value="${v('unlockPct')}"><label for="tkUnlD">Next unlock date</label><input id="tkUnlD" type="date" value="${v('unlockDate')}">
<label for="tkUtil">Utility and demand</label><select id="tkUtil">${['', 'Unclear', 'Some', 'Clear'].map(o => `<option${m.util === o || (!m.util && !o) ? ' selected' : ''}>${o}</option>`).join('')}</select>
<label for="tkSrc">Source link (https, required)</label><input id="tkSrc" type="url" value="${v('src')}"><label for="tkNote">Note</label><input id="tkNote" value="${v('note')}">
<div class="row"><button data-act="tksave">Save tokenomics</button><button data-act="tkclear">Clear</button></div></details>
<p class="mute">Figures you enter count only with a source link. No data is never treated as zero risk. Unlocks, vesting and allocations have no free automatic source yet.</p>`;
}
function csvH() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head = ['symbol', 'name', 'token', 'status', 'rejection_reason', 'first_seen', 'interim_rank', 'confidence', 'mcap_usd', 'fdv_usd', 'fdv_mc', 'total_supply', 'supply_source', 'liquidity_usd', 'vol_1h', 'price_usd', 'risk_flags', 'risk_unknown', 'tokenomics_score', 'tokenomics_confidence', 'tokenomics_coverage', 'sources', 'url', 'gmgn_url', 'fetched_at'];
  const body = hlist().map(r => { const p = r.p, c = cand[r.a], mc = p.marketCap ?? p.fdv; return [p.baseToken.symbol, p.baseToken.name, r.a, c.status, c.reason, new Date(c.t).toISOString(), r.hn.rank, r.hn.conf, mc, p.fdv, fdvMc(p).known ? fdvMc(p).ratio.toFixed(2) : 'unverified', r.sup.total, r.sup.src, p.liquidity?.usd, p.volume?.h1, p.priceUsd, r.checks.filter(x => x.s === 'FAIL').map(x => x.n).join('; '), r.checks.filter(x => x.s === 'UNKNOWN').length, r.tk.score, r.tk.conf, Math.round(r.tk.coverage * 100) + '%', (r.src || []).join('+'), p.url, gm(r.a), new Date(fetchedAt).toISOString()].map(q).join(','); });
  const u = URL.createObjectURL(new Blob([[head.join(','), ...body].join('\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: u, download: 'hunter-candidates.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
/* X Assist (v0.6.0): free and manual. Opens X searches and analyzes text the user pastes; nothing is fetched from X. */
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, gm = a => 'https://gmgn.ai/sol/token/' + encodeURIComponent(a), gmw = w => 'https://gmgn.ai/sol/address/' + encodeURIComponent(w);
const PROMO = /\b(\d{2,4}x|gems?|moon(ing|shot)?|lfg|aping|ape in|send it|last chance|don'?t miss|buy now|guaranteed|presale|airdrop)\b|🚀|💎/i;
function tokInfo() {
  const r = rows.find(x => x.a === xSel);
  return r ? { ca: r.a, sym: r.p.baseToken.symbol, name: r.p.baseToken.name } : { ca: xMan.ca || '', sym: xMan.sym || '', name: xMan.name || '' };
}
function xlinks(t) {   // X's own search operators; X may change them without notice
  const q = (x, f) => 'https://x.com/search?q=' + encodeURIComponent(x) + '&src=typed_query' + (f ? '&f=' + f : ''), now = Math.floor(Date.now() / 1000), L = [];
  const sym = String(t.sym).replace(/[^A-Za-z0-9]/g, ''), nm = String(t.name).replace(/["\\]/g, '');
  if (t.ca) L.push(['Contract, latest', q(t.ca, 'live')], ['Contract, top', q(t.ca, 'top')], ['Contract, last hour', q(`${t.ca} since_time:${now - 3600}`, 'live')], ['Contract, without reposts', q(`${t.ca} -filter:nativeretweets`, 'live')], ['Contract, posts with links', q(`${t.ca} filter:links`, 'live')], ['Contract, 5+ likes', q(`${t.ca} min_faves:5`, 'live')], ['Contract, replies only', q(`${t.ca} filter:replies`, 'live')]);
  if (sym) L.push([`$${sym}, latest`, q('$' + sym, 'live')], [`$${sym}, last hour`, q(`$${sym} since_time:${now - 3600}`, 'live')]);
  if (sym && t.ca) L.push(['Ticker and contract together', q(`$${sym} ${t.ca}`, 'live')]);
  if (nm) L.push([`"${nm}", latest`, q(`"${nm}"`, 'live')]);
  return L;
}
function parsePaste(raw, ca) {
  const L = String(raw).replace(/\r/g, '').split('\n').map(x => x.trim()), now = Date.now();
  const H = /^@[A-Za-z0-9_]{1,15}$/, TM = /^(\d+)\s?([smhd])$/, DT = /^([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?$/;
  const toMin = t => { let m = TM.exec(t); if (m) return +m[1] * { s: 1 / 60, m: 1, h: 60, d: 1440 }[m[2]]; m = DT.exec(t); if (!m) return null; let d = Date.parse(`${m[1]} ${m[2]}, ${m[3] || new Date().getFullYear()}`); if (d > now) d = Date.parse(`${m[1]} ${m[2]}, ${new Date().getFullYear() - 1}`); return d ? (now - d) / 6e4 : null; };
  let posts = [], cur = null;
  for (let i = 0; i < L.length; i++) {
    const t = L[i];
    if (H.test(t)) {   // a handle line starts a post when a time token follows within three lines
      const nx = L.slice(i + 1, i + 4), tm = nx.find(x => TM.test(x) || DT.test(x));
      if (tm) { cur = { h: t.toLowerCase(), min: toMin(tm), lines: [] }; posts.push(cur); i += nx.indexOf(tm) + 1; continue; }
    }
    if (cur && t && t !== '·') cur.lines.push(t);
  }
  if (!posts.length) posts = String(raw).replace(/\r/g, '').split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => ({ h: (b.match(/@[A-Za-z0-9_]{1,15}/) || [''])[0].toLowerCase(), min: null, lines: [b] }));
  for (const p of posts) p.text = p.lines.filter(l => !/^[\d.,]+[KM]?$/i.test(l)).join(' ');
  const n = posts.length, timed = posts.filter(p => p.min != null), w = m => timed.filter(p => p.min <= m), au = a => new Set(a.filter(p => p.h).map(p => p.h)), N = Math.max(n, 1);
  const norm = t => t.toLowerCase().replace(/https?:\S+|@\w+|\d+/g, '').replace(/\s+/g, ' ').trim(), per = {};
  for (const p of posts) if (p.h) per[p.h] = (per[p.h] || 0) + 1;
  const maxMin = Math.max(0, ...timed.map(p => p.min)), hrs = Math.min(5, Math.floor((maxMin - 60) / 60)), baseKnown = timed.length >= 10 && hrs >= 2;
  const bs = baseKnown ? timed.filter(p => p.min > 60 && p.min <= 60 + hrs * 60) : [];
  const m = { n, nTimed: timed.length, nAuth: Object.keys(per).length, m15: w(15).length, m1h: w(60).length, m6h: w(360).length, a1: au(w(60)).size, a6: au(w(360)).size, baseKnown,
    baseM: baseKnown ? bs.length / hrs : 0, baseA: baseKnown ? au(bs).size / hrs : 0, dup: n ? 1 - new Set(posts.map(p => norm(p.text))).size / n : 0, top: Math.max(0, ...Object.values(per)) / N,
    repeat: Object.keys(per).length ? Object.values(per).filter(x => x > 1).length / Object.keys(per).length : 0, promo: posts.filter(p => PROMO.test(p.text)).length / N,
    link: posts.filter(p => /https?:\/\/|t\.co\/|\b[\w-]+\.(com|io|fun|xyz|app)\b/i.test(p.text)).length / N, ca: ca ? posts.filter(p => p.text.includes(ca)).length : 0,
    topAuth: Object.entries(per).sort((x, y) => y[1] - x[1]).slice(0, 5), rd: posts.slice(0, 5).map(p => [p.h || '?', p.min == null ? 'no time' : Math.round(p.min) + 'm ago', p.text.slice(0, 90)]), F: [] };
  const F = m.F;
  if (!n) F.push('Nothing recognized in the pasted text.');
  else {
    if (n < 10) F.push(`Small sample (${n} posts): treat as anecdotal.`);
    if (!m.nTimed) F.push('No post times recognized, so time windows are unavailable.');
    if (!m.nAuth) F.push('No author handles recognized, so author metrics are unavailable.');
    else if (m.nAuth < 5 && n >= 10) F.push('Very few distinct authors.');
    if (m.dup > .4) F.push(`${Math.round(m.dup * 100)}% of posts are near-identical.`);
    if (m.top > .3) F.push(`One account wrote ${Math.round(m.top * 100)}% of the posts.`);
    if (m.promo > .5) F.push('Most posts use promotional wording (multipliers, gem, moon, rocket emoji).');
    if (ca && m.ca / n < .5) F.push('Fewer than half the posts contain the contract address: ticker or name collisions are likely.');
  }
  return m;
}
function socFromPaste(m) {
  return { source: 'manual-paste', collectedAt: new Date().toISOString(), t: Date.now(), sample: m.n, capped: true, m15: m.m15, m1h: m.m1h, m6h: m.m6h, authors1h: m.a1, authors6h: m.a6,
    baseMentionsHr: m.baseKnown ? m.baseM : m.m1h, baseAuthorsHr: m.baseKnown ? m.baseA : m.a1, newAuthorRatio: 0, repeatAuthorRatio: m.repeat, topAuthorShare: m.top, dupRatio: m.dup, newAccountRatio: 0,
    repostRatio: 0, replyRatio: 0, eng1h: 0, contractPosts: m.ca, aliasOnlyPosts: m.n - m.ca, links: [], unk: ['newAuthorRatio', 'newAccountRatio', 'repostRatio', 'replyRatio', 'eng1h', 'links'].concat(m.baseKnown ? [] : ['baseline']) };
}
function xres() {
  const m = xRes; if (!m) return xMsg ? `<p class="mute">${esc(xMsg)}</p>` : '';
  return `<h4>Result</h4>${lst([['Posts recognized', `${m.n} (${m.nTimed} with a time, ${m.nAuth} distinct authors)`], ['Mentions 15m / 1h / 6h', `${m.m15} / ${m.m1h} / ${m.m6h}`], ['Unique authors 1h / 6h', `${m.a1} / ${m.a6}`], ['Near-identical posts', pct(m.dup)], ['Top author share', pct(m.top)], ['Repeat authors', pct(m.repeat)], ['Promotional wording', pct(m.promo)], ['Posts with links', pct(m.link)], ['Posts containing the contract address', `${m.ca} of ${m.n}`]])}
${m.topAuth.length ? `<p class="mute">Most frequent authors: ${m.topAuth.map(a => esc(a[0]) + ' (' + a[1] + ')').join(', ')}</p>` : ''}${m.F.map(f => `<p class="flag">⚠ ${esc(f)}</p>`).join('')}
<details><summary>How I read your paste (first 5 posts)</summary><ul class="r">${m.rd.map(x => `<li><span>${esc(x[0])} · ${esc(x[1])}</span><b>${esc(x[2])}</b></li>`).join('')}</ul></details>
<p class="mute">Parsing is approximate and covers only what you copied. ${m.baseKnown ? '' : 'Too little history for a baseline, so no acceleration credit is given when saved. '}</p>
<div class="row"><button data-act="xsave">Save as manual snapshot</button></div>${xMsg ? `<p class="mute">${esc(xMsg)}</p>` : ''}`;
}
function xview() {
  const t = tokInfo(), L = t.ca || t.sym || t.name ? xlinks(t) : [], pick = rows.filter(r => watch[r.a] || cand[r.a]).concat(rows.filter(r => !(watch[r.a] || cand[r.a]))).slice(0, 80);
  return `<h2>X Assist</h2><p class="mute">Free and manual. This opens X searches in new tabs and analyzes text you paste. Nothing is fetched from X by this app, and the search operators are X's own and may change.</p>
<label for="xtok">Token</label><select id="xtok"><option value="">Enter manually…</option>${pick.map(r => `<option value="${esc(r.a)}"${r.a === xSel ? ' selected' : ''}>${esc(r.p.baseToken.symbol)} · ${esc(r.p.baseToken.name)}</option>`).join('')}</select>
${xSel ? '' : `<label for="xca">Contract address</label><input id="xca" value="${esc(xMan.ca || '')}"><label for="xsym">Ticker (optional)</label><input id="xsym" value="${esc(xMan.sym || '')}"><label for="xname">Name (optional)</label><input id="xname" value="${esc(xMan.name || '')}">`}
<h4>Search links</h4>${L.length ? `<ul class="r">${L.map(l => `<li><span>${esc(l[0])}</span><b><a href="${esc(l[1])}" target="_blank" rel="noopener noreferrer">Open on X</a></b></li>`).join('')}</ul>` : '<p class="mute">Pick a token or type a contract address, then re-select to refresh links.</p>'}
${B58.test(t.ca) ? `<h4>Analytics links</h4><ul class="r">${[['DexScreener', rows.find(r => r.a === t.ca)?.p.url || 'https://dexscreener.com/solana/' + t.ca], ['GMGN token page', gm(t.ca)], ['Solscan', 'https://solscan.io/token/' + t.ca], ['GeckoTerminal', 'https://www.geckoterminal.com/solana/tokens/' + t.ca]].map(l => `<li><span>${l[0]}</span><b><a href="${esc(l[1])}" target="_blank" rel="noopener noreferrer">Open</a></b></li>`).join('')}</ul>` : ''}
<h4>Paste analyzer</h4><p class="mute">On X, open one of the searches, scroll to load posts, drag-select just the posts, copy, and paste here. Sidebars and ads pollute the result, so select carefully.</p>
<label for="xpaste">Pasted X results</label><textarea id="xpaste" rows="8">${esc(xTxt)}</textarea><div class="row"><button data-act="xan">Analyze paste</button></div>${xres()}`;
}
/* v0.7.0: outcome tracking (browser-side), backup/restore. */
function trackOutcomes() {   // records what happened to every candidate; only observed while the app is open and the token is still in the feed
  const now = Date.now(); let ch = false;
  for (const r of rows) {
    const o = out[r.a], px = +r.p.priceUsd; if (!o || !(px > 0)) continue;
    o.last = { t: now, px, liq: r.p.liquidity?.usd ?? null }; ch = true;
    for (const [k, d] of [['d1', 1], ['d7', 7], ['d30', 30]]) if (!o.m[k] && now - o.t0 >= d * 864e5) o.m[k] = { t: now, px, liq: o.last.liq };
  }
  if (ch) LS.set('out', out);
}
function ovw() {
  const A = Object.entries(out).map(([a, o]) => ({ a, o })).sort((x, y) => y.o.t0 - x.o.t0), now = Date.now();
  if (!A.length) return '<h3>Outcomes</h3><p class="mute">Tracking starts when a token first becomes a candidate.</p>';
  const ch = (o, e) => e && o.px0 > 0 ? e.px / o.px0 - 1 : null, pcs = v => v == null ? '—' : (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
  const latest = o => ch(o, o.m.d7 || o.m.d1 || o.last), med = a => { const q = a.slice().sort((x, y) => x - y); return q.length ? q[Math.floor((q.length - 1) / 2)] : null; };
  const B = [['Rank 85 or more', o => o.rank0 >= 85], ['Rank 70 to 84', o => o.rank0 >= 70 && o.rank0 < 85], ['Rank under 70', o => o.rank0 < 70]];
  const sum = B.map(([n, f]) => { const v = A.filter(x => f(x.o) && now - x.o.t0 >= 864e5 && latest(x.o) != null).map(x => latest(x.o)); return [n, `${v.length} tokens · median ${pcs(med(v))} · ${v.length ? Math.round(100 * v.filter(x => x > 0).length / v.length) + '% up' : '—'}`]; });
  const lost = A.filter(x => !x.o.last || now - x.o.last.t > 2 * 864e5).length;
  return `<h3>Outcomes (your own tracking)</h3><p class="mute">Price change since each token first became a candidate, at the first observation after 1, 7 and 30 days (the 7-day figure, else 1-day, else latest). It is only observed while this app is open and the token is still listed, so it is biased toward survivors. ${lost} of ${A.length} tracked tokens have no data in the last 2 days (possibly delisted or rugged, or simply not seen).</p>
${lst(sum)}<p class="mute">Small samples and survivorship make this a sanity check on the rank, not proof that it works.</p>
<details><summary>Latest ${Math.min(25, A.length)} tracked tokens</summary><ul class="r">${A.slice(0, 25).map(({ a, o }) => `<li><span>${esc(o.sym)} · rank ${o.rank0} · ${esc(cand[a]?.status || '—')} · ${new Date(o.t0).toLocaleDateString()}</span><b>1d ${pcs(ch(o, o.m.d1))} · 7d ${pcs(ch(o, o.m.d7))} · 30d ${pcs(ch(o, o.m.d30))} · liq ${pcs(o.last && o.liq0 > 0 && o.last.liq != null ? o.last.liq / o.liq0 - 1 : null)}</b></li>`).join('')}</ul></details>`;
}
const BK = { cfg: 'o', watch: 'o', cand: 'o', tk: 'o', alias: 'o', review: 'o', soc: 'o', risk: 'o', hist: 'o', out: 'o', alerts: 'a', sort: 's', hshow: 's', hsort: 's' };
function bexp() {
  const data = {}; for (const k of Object.keys(BK)) { const v = LS.get(k, null); if (v != null) data[k] = v; }
  if (data.cfg) { data.cfg = { ...data.cfg }; delete data.cfg.socialKey; }
  const u = URL.createObjectURL(new Blob([JSON.stringify({ app: 'early-viral-coin-radar', version: BI.version, exportedAt: new Date().toISOString(), data })], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: u, download: `coin-radar-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
async function importBackup(f) {
  if (!f) return;
  try {
    if (f.size > 5e6) throw new Error('file is larger than 5 MB');
    const d = JSON.parse(await f.text());
    if (d?.app !== 'early-viral-coin-radar' || !d.data || typeof d.data !== 'object') throw new Error('not a Coin Radar backup');
    const ok = (k, v) => BK[k] === 'o' ? v && typeof v === 'object' && !Array.isArray(v) : BK[k] === 'a' ? Array.isArray(v) : typeof v === 'string';
    if (!confirm('Replace your current local data with this backup?')) return;
    let n = 0; for (const [k, v] of Object.entries(d.data)) { if (!(k in BK) || !ok(k, v)) continue; if (k === 'cfg') v.socialKey = cfg.socialKey; LS.set(k, v); n++; }
    impMsg = `Imported ${n} sections. Reloading…`; render(); setTimeout(() => location.reload(), 600);
  } catch (x) { impMsg = 'Import failed: ' + (x.message || x); render(); }
}
/* UI */
const col = l => ({ INVESTIGATE: 'var(--acc)', WATCH: 'var(--ok)', IGNORE: 'var(--mute)' }[l] || 'var(--bad)');
const cls = l => l.replace(' ', '');
function inRange(r) {
  const m = ageMin(r.p.pairCreatedAt), mc = r.p.marketCap ?? r.p.fdv;
  return m != null && m >= cfg.minAgeMin && m <= cfg.maxAgeH * 60 && (r.p.liquidity?.usd || 0) >= cfg.minLiq && mc != null && mc >= cfg.minMcap && mc <= cfg.maxMcap;
}
function list() {
  let l = tab === 'watch' ? rows.filter(r => watch[r.a]) : tab === 'attn' ? rows.filter(r => r.att) : rows.filter(inRange);
  hidden = tab === 'radar' ? rows.length - l.length : 0;
  const sc = r => tab === 'attn' ? r.att.total : r.total;
  const key = r => tab === 'attn' || sortBy === 'score' ? sc(r) : sortBy === 'age' ? -(ageMin(r.p.pairCreatedAt) ?? 1e9) : sortBy === 'liq' ? r.p.liquidity?.usd || 0 : r.p.volume?.h1 || 0;
  const bad = r => r.label === 'HIGH RISK' || r.label === 'REJECT';
  return l.sort((x, y) => bad(x) - bad(y) || key(y) - key(x) || (y.p.liquidity?.usd || 0) - (x.p.liquidity?.usd || 0));
}
function card(r) {
  const p = r.p, b = p.baseToken, v1 = p.volume?.h1;
  return `<article class="card" tabindex="0" data-a="${esc(r.a)}">
<div class="ring" style="--s:${r.total};--c:${col(r.label)}"><b>${r.total}</b></div>
<div class="mid"><h3>${esc(b.symbol)} <small>${esc(b.name)}</small></h3>
<p class="chips"><span class="chip ${cls(r.label)}">${r.label}</span><span class="chip">${r.conf} confidence</span>${r.boosted ? '<span class="chip warn">boosted</span>' : ''}${riskChip(r)}${r.att ? `<span class="chip">X ${r.att.total}</span>` : ''}</p>
<dl><div><dt>Age</dt><dd>${ago(ageMin(p.pairCreatedAt))}</dd></div><div><dt>Liquidity</dt><dd>${fmt(p.liquidity?.usd)}</dd></div><div><dt>Mkt cap</dt><dd>${fmt(p.marketCap ?? p.fdv)}</dd></div><div><dt>Vol 1h</dt><dd>${fmt(v1)}</dd></div></dl></div>
<button class="star" data-star="${esc(r.a)}" aria-label="${watch[r.a] ? 'Remove from' : 'Add to'} watchlist">${watch[r.a] ? '★' : '☆'}</button></article>`;
}
function acard(r) {
  const p = r.p, b = p.baseToken, s = soc[r.a], t = r.att;
  return `<article class="card" tabindex="0" data-a="${esc(r.a)}">
<div class="ring" style="--s:${t.total};--c:${col(t.label)}"><b>${t.total}</b></div>
<div class="mid"><h3>${esc(b.symbol)} <small>${esc(b.name)}</small></h3>
<p class="chips"><span class="chip ${cls(t.label)}">${t.label}</span><span class="chip">${t.conf} confidence</span>${t.uncertain ? '<span class="chip warn">identity uncertain</span>' : ''}${riskChip(r)}</p>
<dl><div><dt>Mentions 15m / 1h / 6h</dt><dd>${s.m15} / ${s.m1h} / ${s.m6h}</dd></div><div><dt>Unique authors</dt><dd>${s.authors1h}</dd></div><div><dt>New authors</dt><dd>${Math.round(s.newAuthorRatio * 100)}%</dd></div><div><dt>Liquidity</dt><dd>${fmt(p.liquidity?.usd)}</dd></div></dl>
<p class="mute">Age ${ago(ageMin(p.pairCreatedAt))} · 1h volume ${fmt(p.volume?.h1)} · X data ${ago((Date.now() - s.t) / 6e4)} old · ${s.sample} posts${s.capped ? ' (capped)' : ''}${s.source === 'manual-paste' ? ' · manual paste' : ''}</p></div>
<button class="star" data-star="${esc(r.a)}" aria-label="${watch[r.a] ? 'Remove from' : 'Add to'} watchlist">${watch[r.a] ? '★' : '☆'}</button></article>`;
}
function status() {
  const stale = fetchedAt && Date.now() - fetchedAt > 3e5;
  $('#status').textContent = busy ? 'Loading from DexScreener…' : err ? 'DexScreener request failed' : fetchedAt ? `${rows.length} tokens · market data fetched ${new Date(fetchedAt).toLocaleTimeString()}${stale ? ' · STALE, over 5 minutes old' : ''}` : '';
}
function render() {
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab));
  status();
  const app = $('#app');
  if (tab === 'settings') {
    const f = (k, l, t = 'number') => `<label for="${k}">${l}</label><input id="${k}" type="${t}" value="${esc(cfg[k])}">`;
    const pv = (n, h, off) => `<li><span>${n}</span><b>${off ? 'Not configured' : !h ? 'Not used yet' : h.ok ? 'OK ' + new Date(h.t).toLocaleTimeString() : 'Failed: ' + esc(h.msg)}</b></li>`;
    app.innerHTML = `<h2>Filters</h2>${f('minLiq', 'Minimum liquidity (USD)')}${f('minAgeMin', 'Minimum pair age (minutes)')}${f('maxAgeH', 'Maximum pair age (hours)')}${f('minMcap', 'Minimum market cap / FDV (USD)')}${f('maxMcap', 'Maximum market cap / FDV (USD)')}
<h2>Providers</h2>${f('rpc', 'Solana RPC URL', 'url')}${f('social', 'X proxy (Worker) URL', 'url')}${f('socialKey', 'X proxy access key (stored only in this browser)', 'password')}${f('scanTop', 'Tokens per X scan')}
<h4>Provider status</h4><ul class="r">${pv('DexScreener', health.dex)}${pv('GeckoTerminal', health.gt)}${pv('Solana RPC', health.rpc)}${pv('X proxy', health.x, !cfg.social)}</ul>
<h2>Tokenomics score weights (v${TK_VER})</h2>${f('tkSup', 'Supply structure')}${f('tkFdv', 'FDV / market cap')}${f('tkUnl', 'Unlock risk')}${f('tkIns', 'Insider allocation')}${f('tkUtil', 'Utility and demand')}<h2>Alert rules</h2>${f('alertAccel', 'Mentions vs baseline, at least (×)')}${f('alertGrowth', 'Unique authors vs baseline, at least (×)')}${f('alertMinAuthors', 'Minimum unique authors in 1h')}${f('alertCooldown', 'Cooldown per token (minutes)')}
<p class="mute">Alerts fire while the app is open. Telegram and email need a scheduled server job and are not included.</p>
<div class="row"><button data-act="save">Save settings</button><button data-act="reset">Reset to defaults</button></div>
<h2>Backup</h2><div class="row"><button data-act="bexp">Export backup</button><label class="mute" for="impf">Import backup</label><input id="impf" type="file" accept="application/json"></div><p class="mute">Includes watchlist, candidates, notes, tokenomics entries and outcomes. The X proxy key is never exported. Importing replaces your current data.</p>${impMsg ? `<p class="mute">${esc(impMsg)}</p>` : ''}
<h2>About</h2><ul class="r"><li><span>Version</span><b>${esc(BI.version)}</b></li><li><span>Build time</span><b>${esc(BI.time || '—')}</b></li><li><span>Build ID</span><b>${esc(BI.id)}</b></li></ul>
<h4>Release notes</h4><p class="mute" style="white-space:pre-wrap">${esc(String(BI.notes).replace(/`/g, ''))}</p>`;
    return;
  }
  if (tab === 'xa') { app.innerHTML = xview(); return; }
  if (tab === 'hunt') { app.innerHTML = hview(); return; }
  if (tab === 'attn') {
    const l = list(), as = alerts.slice(0, 10);
    app.innerHTML = `<div class="bar"><button data-act="scan"${cfg.social && !scanning ? '' : ' disabled'}>Scan X for top ${cfg.scanTop}</button><span>${esc(scanMsg) || l.length + ' tokens with X data'}</span></div>` +
      (cfg.social ? '' : '<p class="flag">X source not configured. Deploy the Worker in /worker, then paste its URL in Settings. Nothing is shown here until real data arrives.</p>') +
      (l.length ? `<div class="grid">${l.map(acard).join('')}</div>` : '<p class="empty">No X data yet. Scan to collect attention metrics for the strongest market candidates.</p>') +
      `<h2>Alerts</h2><div class="bar"><button data-act="notify">Enable browser notifications</button></div>` +
      (as.length ? `<ul class="r">${as.map(x => `<li data-al="${esc(x.a)}"><span><b>${esc(x.sym)}</b> ${esc(x.text)}</span><b>${new Date(x.t).toLocaleTimeString()}</b></li>`).join('')}</ul>` : '<p class="mute">No alerts yet. Rules are in Settings.</p>');
    return;
  }
  const l = list();
  app.innerHTML = `<div class="bar"><button data-act="refresh"${busy ? ' disabled' : ''}>${busy ? 'Refreshing…' : 'Refresh'}</button><label class="mute" for="sort">Sort</label><select id="sort">${[['score', 'Score'], ['age', 'Newest'], ['liq', 'Liquidity'], ['vol', '1h volume']].map(o => `<option value="${o[0]}"${sortBy === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select><button data-act="csv">Export CSV</button><span>${l.length} shown${hidden ? `, ${hidden} hidden by filters` : ''}</span></div>` +
    (err ? `<p class="flag">Could not load data: ${esc(err)}. Check your connection and press Refresh.</p>` : '') +
    (l.length ? `<div class="grid">${l.map(card).join('')}</div>` : `<p class="empty">${tab === 'watch' ? 'Nothing on your watchlist yet. Press ☆ on a token to track it.' : busy ? 'Scanning for new Solana tokens…' : 'No tokens match your filters. Loosen them in Settings.'}</p>`);
}
function spark(h) {
  if (!h || h.length < 2) return '<p class="mute">Trend appears after two scans.</p>';
  const mx = Math.max(...h.map(x => x.m), 1), pts = h.map((x, i) => `${(i / (h.length - 1) * 116 + 2).toFixed(1)},${(28 - x.m / mx * 24).toFixed(1)}`).join(' '), d = h[h.length - 1].s - h[h.length - 2].s;
  return `<svg viewBox="0 0 120 30" width="240" height="60" role="img" aria-label="Mentions per hour across scans"><polyline points="${pts}" fill="none" stroke="var(--acc)" stroke-width="2"/></svg><p class="mute">Mentions in the last hour across ${h.length} scans (peak ${mx}). Attention score ${d >= 0 ? '+' : ''}${d} since the previous scan.</p>`;
}
function detail(a) {
  const r = rows.find(x => x.a === a); if (!r) return;
  const p = r.p, b = p.baseToken, s = soc[a], t = p.txns || {}, at = r.att, w = watch[a], pc = v => Math.round(Number(v) * 100) + '%';
  const li = l => `<ul class="r">${l.map(x => `<li><span>${x[0]}</span><b>${x[1]}</b></li>`).join('')}</ul>`;
  const un = k => s?.unk?.includes(k) ? 'n/a (manual paste)' : '';
  const ext = (h, l) => `<a href="${h}" target="_blank" rel="noopener noreferrer">${l}</a>`;
  const clr = '<button data-act="rv" data-v="">Clear review</button>', st = $('#dlg').open ? $('#dlg').scrollTop : 0;
  const xs = !s ? `<p class="mute">UNKNOWN. ${cfg.social ? 'Not scanned yet.' : 'X source not configured (Settings).'}</p>`
    : !at ? `<p class="mute">You marked this as the wrong token, so its X data is ignored.</p><div class="row">${clr}</div>`
    : `<p class="chips"><span class="chip ${cls(at.label)}">Attention ${at.total} · ${at.label}</span><span class="chip">${at.conf} confidence</span>${at.uncertain ? '<span class="chip warn">identity uncertain</span>' : ''}</p>
${li([['Mentions 15m / 1h / 6h', `${+s.m15} / ${+s.m1h} / ${+s.m6h}`], ['Unique authors 1h / 6h', `${+s.authors1h} / ${+s.authors6h}`], ['New-author ratio', un('newAuthorRatio') || pc(s.newAuthorRatio)], ['Repeat-author ratio', pc(s.repeatAuthorRatio)], ['Engagement, last hour', un('eng1h') || +s.eng1h], ['Reposts / replies (share of 1h activity)', un('repostRatio') || `${pc(s.repostRatio)} / ${pc(s.replyRatio)}`], ['Duplicate text / top author / accounts under 30d', `${pc(s.dupRatio)} / ${pc(s.topAuthorShare)} / ${un('newAccountRatio') ? 'n/a' : pc(s.newAccountRatio)}`]])}
<p class="mute">Source ${esc(s.source)} · collected ${new Date(s.t).toLocaleTimeString()} · ${+s.sample} posts${s.capped ? ' · CAPPED: older hours incomplete, baseline unreliable' : ''} · matched by contract ${+s.contractPosts}, by name/alias only ${+s.aliasOnlyPosts}. Quality figures are indicators, not bot verdicts.</p>${un('baseline') ? '<p class="mute">Baseline unavailable: assumed equal to the current hour, so no acceleration credit is given.</p>' : ''}
<h4>Attention score breakdown</h4><ul class="r">${at.R.map(x => `<li><span>${esc(x.t)}</span><b>${x.pts >= 0 ? '+' : ''}${x.pts.toFixed(1)}${x.max ? ' / ' + x.max : ''}</b></li>`).join('')}</ul>
${spark(hist[a])}<p>${(s.links || []).filter(u => /^https:\/\/x\.com\/i\/status\/\d+$/.test(u)).slice(0, 5).map((u, i) => ext(u, 'top post ' + (i + 1))).join(' · ')}</p>
<div class="row"><button data-act="rv" data-v="ok">Identity looks right</button><button data-act="rv" data-v="bad">Wrong token</button>${review[a] ? clr : ''}</div>`;
  $('#dlg').innerHTML = `<h2>${esc(b.symbol)} <small class="mute">${esc(b.name)}</small></h2>
<p class="chips"><span class="chip ${cls(r.label)}">${r.label}</span><span class="chip">Overall ${r.total}</span><span class="chip">${r.conf} confidence</span>${r.boosted ? '<span class="chip warn">boosted</span>' : ''}</p>
${r.flags.map(f => `<p class="flag">⚠ ${esc(f)}</p>`).join('')}
${hblock(r)}${tkblock(r)}<h4>X attention</h4>${xs}${cfg.social ? '<div class="row"><button data-act="social">Check X attention</button></div>' : ''}
<label for="alias">Verified aliases (comma-separated; searched together with the contract)</label><input id="alias" value="${esc((alias[a] || []).join(', '))}"><div class="row"><button data-act="alias">Save aliases</button></div>
<h4>Risk checks</h4><ul class="r">${r.checks.map(c => `<li><span>${esc(c.n)} <small class="mute">${esc(c.note)}</small></span><b class="${c.s === 'FAIL' ? 'flag' : c.s === 'WARNING' ? 'warnc' : ''}">${c.s}</b></li>`).join('')}</ul>${holders(risk[a])}<div class="row"><button data-act="risk">${risk[a] ? 'Re-run' : 'Run'} on-chain check</button></div>
<h4>Market</h4>${li([['Pair age', ago(ageMin(p.pairCreatedAt))], ['Liquidity / FDV', `${fmt(p.liquidity?.usd)} / ${fmt(p.fdv)}`], ['Volume 1h / 6h / 24h', `${fmt(p.volume?.h1)} / ${fmt(p.volume?.h6)} / ${fmt(p.volume?.h24)}`], ['1h buys / sells', t.h1 ? t.h1.buys + ' / ' + t.h1.sells : '—'], ['DEX', esc(p.dexId)]])}
<h4>Overall score breakdown</h4><ul class="r">${r.R.map(x => `<li><span>${esc(x.t)}</span><b>${x.pts >= 0 ? '+' : ''}${x.pts.toFixed(1)}${x.max ? ' / ' + x.max : ''}</b></li>`).join('')}</ul>
<p class="mute">Points earned over points available (${r.avail} of 50), minus penalties. Components without data are left out, not counted as zero. X attention is scored separately.</p>
<h4>Sources</h4><p>${ext(esc(p.url), 'DexScreener')} · ${ext('https://solscan.io/token/' + encodeURIComponent(a), 'Solscan')} · ${ext(gm(a), 'GMGN')} · ${ext('https://x.com/search?q=' + encodeURIComponent(a) + '&f=live', 'X search by contract')}</p>
<p class="mute" style="word-break:break-all">${esc(a)}</p>
<label for="wstat">Watchlist status</label><select id="wstat">${['Researching', 'Waiting', 'Passed'].map(v => `<option${w?.status === v ? ' selected' : ''}>${v}</option>`).join('')}</select>
<label for="note">Notes</label><textarea id="note" rows="3">${esc(w?.note || '')}</textarea>
<p id="derr" class="flag"></p><div class="row"><button data-act="note">${w ? 'Save note' : 'Watch and save note'}</button><button data-act="close">Close</button></div>`;
  const was = $('#dlg').open; if (!was) $('#dlg').showModal();
  $('#dlg').scrollTop = was ? st : 0;   // open at the top; keep position when refreshed in place
}
const open = a => { openAddr = a; detail(a); };
function toggle(a) { if (watch[a]) delete watch[a]; else watch[a] = { t: Date.now(), note: '' }; LS.set('watch', watch); render(); }
function csv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head = ['symbol', 'name', 'token', 'pair', 'dex', 'age_min', 'liquidity_usd', 'mcap_usd', 'vol_1h', 'overall_score', 'confidence', 'label', 'risk_flags', 'risk_unknown', 'attention_score', 'attention_label', 'attention_confidence', 'mentions_15m', 'mentions_1h', 'mentions_6h', 'unique_authors_1h', 'new_author_ratio', 'dup_ratio', 'top_author_share', 'x_sample', 'x_collected_at', 'url', 'fetched_at'];
  const body = list().map(r => { const x = soc[r.a], t = r.att; return [r.p.baseToken.symbol, r.p.baseToken.name, r.a, r.p.pairAddress, r.p.dexId, Math.round(ageMin(r.p.pairCreatedAt) ?? ''), r.p.liquidity?.usd, r.p.marketCap ?? r.p.fdv, r.p.volume?.h1, r.total, r.conf, r.label, r.checks.filter(c => c.s === 'FAIL').map(c => c.n).join('; '), r.checks.filter(c => c.s === 'UNKNOWN').length, t?.total, t?.label, t?.conf, x?.m15, x?.m1h, x?.m6h, x?.authors1h, x?.newAuthorRatio?.toFixed(2), x?.dupRatio?.toFixed(2), x?.topAuthorShare?.toFixed(2), x?.sample, x?.collectedAt, r.p.url, new Date(fetchedAt).toISOString()].map(q).join(','); });
  const u = URL.createObjectURL(new Blob([[head.join(','), ...body].join('\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: u, download: 'coin-radar.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
async function load() {
  if (busy) return; busy = true; render();
  try { rows = await discover(); syncCand(); trackOutcomes(); fetchedAt = Date.now(); err = ''; health.dex = { ok: true, t: fetchedAt }; } catch (x) { err = String(x.message || x); health.dex = { ok: false, t: Date.now(), msg: err }; }
  busy = false; render();
}
async function task(fn, a, sym) {
  $('#derr').textContent = '';
  try { await fn(a, sym); rescore(); detail(a); render(); } catch (x) { if (fn === runRisk) health.rpc = { ok: false, t: Date.now(), msg: String(x.message || x) }; $('#derr').textContent = 'Check failed: ' + (x.message || x); }
}
document.addEventListener('click', e => {
  const T = e.target, s = T.closest('[data-star]');
  if (s) return toggle(s.dataset.star);
  const al = T.closest('[data-al]'); if (al) return open(al.dataset.al);
  if (T.dataset.tab) { tab = T.dataset.tab; return render(); }
  const act = T.dataset.act;
  if (act === 'refresh') return load();
  if (act === 'csv') return csv();
  if (act === 'scan') return scan();
  if (act === 'hexp') return csvH();
  if (act === 'bexp') return bexp();
  if (act === 'xan') { xRes = parsePaste(xTxt, tokInfo().ca); xMsg = xTxt.trim() ? '' : 'Paste some X results first.'; return render(); }
  if (act === 'xsave') {
    const t = tokInfo(); if (!t.ca || !xRes || !xRes.nTimed) { xMsg = 'Needs a contract address and posts with recognized times.'; return render(); }
    soc[t.ca] = socFromPaste(xRes); LS.set('soc', soc); rescore(); xMsg = 'Saved as a manual, low-confidence snapshot. It appears in Early Attention when the token is in the feed.'; return render();
  }
  if (act === 'tkclear') { delete tk[openAddr]; LS.set('tk', tk); rescore(); detail(openAddr); return render(); }
  if (act === 'tksave') {
    const n = id => { const v = $('#' + id).value.trim(); return v === '' ? null : +v; }, src = $('#tkSrc').value.trim();
    const m = { team: n('tkTeam'), investor: n('tkInv'), treasury: n('tkTre'), unlockPct: n('tkUnlP'), unlockDate: $('#tkUnlD').value || null, util: $('#tkUtil').value || null, src, note: $('#tkNote').value.trim().slice(0, 300), t: Date.now() };
    const bad = !/^https:\/\//.test(src) ? 'A https source link is required; unsourced figures are not scored.'
      : [m.team, m.investor, m.treasury, m.unlockPct].some(v => v != null && !(v >= 0 && v <= 100)) || (m.team || 0) + (m.investor || 0) + (m.treasury || 0) > 100 ? 'Percentages must be 0–100 and team + investor + treasury must not exceed 100.' : '';
    if (bad) { $('#derr').textContent = bad; return; }
    tk[openAddr] = m; LS.set('tk', tk); rescore(); detail(openAddr); return render();
  }
  if (act === 'happly') { for (const k of ['hMcMin', 'hMcMax', 'hSupMin', 'hSupMax', 'hLiqMin', 'hFdvMax', 'hCapital']) cfg[k] = +$('#' + k).value || DEF[k]; LS.set('cfg', cfg); rescore(); syncCand(); return render(); }
  if (act === 'hstat') {
    const st = $('#hstat').value, rs = $('#hreason').value.trim();
    if (st === 'Rejected' && !rs) { $('#derr').textContent = 'Add a rejection reason first.'; return; }
    cand[openAddr] = { ...(cand[openAddr] || { t: Date.now() }), status: st, reason: st === 'Rejected' ? rs : '', u: Date.now() }; LS.set('cand', cand);
    if ((st === 'Watch' || st === 'High Priority') && !watch[openAddr]) { watch[openAddr] = { t: Date.now(), note: '', status: 'Researching' }; LS.set('watch', watch); }
    detail(openAddr); return render();
  }
  if (act === 'notify') return window.Notification ? Notification.requestPermission().then(render) : undefined;
  if (act === 'alias') { alias[openAddr] = $('#alias').value.split(',').map(v => v.trim()).filter(Boolean).slice(0, 3); LS.set('alias', alias); $('#derr').textContent = 'Aliases saved. Re-run the X check to apply them.'; return; }
  if (act === 'rv') { if (T.dataset.v) review[openAddr] = T.dataset.v; else delete review[openAddr]; LS.set('review', review); rescore(); detail(openAddr); return render(); }
  if (act === 'close') return $('#dlg').close();
  if (act === 'risk') return task(runRisk, openAddr);
  if (act === 'social') return task(runSocial, openAddr, rows.find(r => r.a === openAddr)?.p.baseToken.symbol);
  if (act === 'note') { const n = $('#note').value; watch[openAddr] = { t: watch[openAddr]?.t || Date.now(), note: n, status: $('#wstat').value }; LS.set('watch', watch); $('#dlg').close(); return render(); }
  if (act === 'save') { for (const k of Object.keys(DEF)) { const el = $('#' + k); if (!el) continue; cfg[k] = typeof DEF[k] === 'number' ? (+el.value || DEF[k]) : el.value.trim() || (k === 'rpc' ? DEF.rpc : ''); } LS.set('cfg', cfg); rescore(); tab = 'radar'; return render(); }
  if (act === 'reset') { cfg = { ...DEF }; LS.set('cfg', cfg); return render(); }
  const c = T.closest('.card'); if (c) open(c.dataset.a);
});
document.addEventListener('change', e => {
  const id = e.target.id, v = e.target.value;
  if (id === 'sort') { sortBy = v; LS.set('sort', v); render(); }
  if (id === 'hshow') { hShow = v; LS.set('hshow', v); render(); }
  if (id === 'hsort') { hSort = v; LS.set('hsort', v); render(); }
  if (id === 'impf') importBackup(e.target.files[0]);
  if (id === 'xtok') { xSel = v; xRes = null; xMsg = ''; render(); }
  if (id === 'hpre' && PRE[v]) { for (const k of Object.keys(PRE[v])) if (k !== 'name') cfg[k] = PRE[v][k]; LS.set('cfg', cfg); rescore(); syncCand(); render(); }
});
document.addEventListener('input', e => { const id = e.target.id; if (id === 'xpaste') xTxt = e.target.value.slice(0, 2e5); else if (id === 'xca' || id === 'xsym' || id === 'xname') xMan[id.slice(1)] = e.target.value.trim(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList?.contains('card')) open(e.target.dataset.a); });
setInterval(() => { if (!document.hidden && tab !== 'settings' && !$('#dlg').open) load(); else status(); }, 60000);
$('#ver').textContent = 'v' + BI.version + (BI.version === 'unbuilt' ? ' (dev)' : '');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render(); load();
