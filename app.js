'use strict';
/* Early Viral Coin Radar: static, client-only. No keys, wallets or signing. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const DEF = { minLiq: 10000, minAgeMin: 15, maxAgeH: 72, minMcap: 50000, maxMcap: 2000000,
  rpc: 'https://api.mainnet-beta.solana.com', social: '', socialKey: '', scanTop: 8, alertAccel: 3, alertGrowth: 2, alertMinAuthors: 15, alertCooldown: 60 };
const DS = 'https://api.dexscreener.com';
let cfg = { ...DEF, ...LS.get('cfg', {}) }, watch = LS.get('watch', {}), risk = LS.get('risk', {}), soc = LS.get('soc', {});
let rows = [], tab = 'radar', fetchedAt = 0, err = '', hidden = 0, openAddr = null, busy = false, scanning = false;
const BI = window.BUILD_INFO || { version: 'unbuilt', time: '', id: 'local', notes: 'Run node scripts/build.js to inject version metadata.' };
let sortBy = LS.get('sort', 'score'), hist = LS.get('hist', {}), alerts = LS.get('alerts', []), alias = LS.get('alias', {}), review = LS.get('review', {}), health = {}, scanMsg = '';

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
async function discover() {
  const [p, b] = await Promise.allSettled([j(DS + '/token-profiles/latest/v1'), j(DS + '/token-boosts/latest/v1')]);
  if (p.status === 'rejected' && b.status === 'rejected') throw p.reason;
  const sol = a => (a.status === 'fulfilled' && Array.isArray(a.value) ? a.value : []).filter(x => x.chainId === 'solana' && x.tokenAddress);
  const boosts = sol(b), boosted = new Set(boosts.map(x => x.tokenAddress));
  const addrs = [...new Set([...sol(p), ...boosts].map(x => x.tokenAddress).concat(Object.keys(watch)))];
  const chunks = [];
  for (let i = 0; i < addrs.length; i += 30) chunks.push(addrs.slice(i, i + 30));
  const res = await Promise.allSettled(chunks.map(c => j(`${DS}/tokens/v1/solana/${c.join(',')}`)));
  const best = {};
  for (const r of res) if (r.status === 'fulfilled' && Array.isArray(r.value)) for (const pr of r.value) {
    const a = pr.baseToken?.address;                       // one row per token: keep the deepest pool
    if (a && (!best[a] || (pr.liquidity?.usd || 0) > (best[a].liquidity?.usd || 0))) best[a] = pr;
  }
  return Object.values(best).map(pr => build(pr, boosted.has(pr.baseToken.address)));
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
    av += 20;
    add('On-chain: authorities and top-10 holders', (rk.mint ? 0 : 6) + (rk.freeze ? 0 : 4) + (rk.top10 == null ? 0 : rk.top10 <= .3 ? 10 : rk.top10 <= .5 ? 6 : rk.top10 <= .7 ? 3 : 0), 20);
    if (rk.mint) flags.push('Mint authority is active: supply can be inflated');
    if (rk.freeze) flags.push('Freeze authority is active: wallets can be frozen');
    if (rk.top10 > .8) P('Top 10 holders own over 80% (may include pool vaults)', 10);
    else if (rk.top10 > .6) P('Top 10 holders own over 60% (may include pool vaults)', 5);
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
const build = (p, boosted) => { const a = p.baseToken.address, o = { a, p, boosted, ...score(p, boosted, risk[a]) }; o.att = attention(o); return o; };
const rescore = () => { rows = rows.map(r => build(r.p, r.boosted)); };

/* M4: on-chain checks straight from a Solana RPC (UNKNOWN until run). */
async function rpc(method, params) {
  const r = await j(cfg.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  if (r.error) throw new Error(r.error.message);
  return r.result;
}
async function runRisk(a) {
  const [acc, sup, big] = await Promise.all([rpc('getAccountInfo', [a, { encoding: 'jsonParsed' }]), rpc('getTokenSupply', [a]), rpc('getTokenLargestAccounts', [a])]);
  const i = acc?.value?.data?.parsed?.info;
  if (!i) throw new Error('Not a readable SPL token mint');
  const total = Number(sup.value.amount), top = big.value.slice(0, 10).reduce((s, x) => s + Number(x.amount), 0);
  risk[a] = { t: Date.now(), mint: i.mintAuthority || null, freeze: i.freezeAuthority || null, top10: total ? top / total : null };
  LS.set('risk', risk); health.rpc = { ok: true, t: Date.now() };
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
  const C = [], h24 = p.txns?.h24, liq = p.liquidity?.usd, mc = p.marketCap ?? p.fdv, c = (n, st, note) => C.push({ n, s: st, note });
  c('Mint authority', rk ? (rk.mint ? 'FLAG' : 'PASS') : 'UNKNOWN', rk ? (rk.mint ? 'Active' : 'Revoked') : 'On-chain check not run');
  c('Freeze authority', rk ? (rk.freeze ? 'FLAG' : 'PASS') : 'UNKNOWN', rk ? (rk.freeze ? 'Active' : 'None') : 'On-chain check not run');
  c('Holder concentration', rk && rk.top10 != null ? (rk.top10 > .6 ? 'FLAG' : 'PASS') : 'UNKNOWN', rk && rk.top10 != null ? `Top 10 hold ${(rk.top10 * 100).toFixed(0)}% (includes pool vaults)` : 'On-chain check not run');
  c('Sell restriction', h24 && h24.sells === 0 && h24.buys >= 20 ? 'FLAG' : 'UNKNOWN', 'Trade-count heuristic only; no sell simulation run');
  c('Liquidity depth', liq == null ? 'UNKNOWN' : liq >= cfg.minLiq ? 'PASS' : 'FLAG', fmt(liq));
  c('Liquidity vs market cap', liq && mc ? (liq / mc < .02 ? 'FLAG' : 'PASS') : 'UNKNOWN', liq && mc ? ((liq / mc) * 100).toFixed(1) + '%' : 'Missing data');
  c('Liquidity lock / burn', 'UNKNOWN', 'Not implemented yet');
  c('Creator / deployer holdings', 'UNKNOWN', 'Not implemented yet');
  return C;
}
const riskChip = r => { const f = r.checks.filter(c => c.s === 'FLAG').length, u = r.checks.filter(c => c.s === 'UNKNOWN').length; return `<span class="chip ${f ? 'bad' : ''}">${f ? f + ' flag' + (f > 1 ? 's' : '') + ' · ' : ''}${u} unknown</span>`; };
/* U6: alerts evaluated when a scan lands. In-app only: they fire while the app is open. */
function afterSocial(a) {
  const r = rows.find(x => x.a === a), s = soc[a]; if (!r?.att) return;
  const h = hist[a] = hist[a] || []; if (!h.length || s.t - h[h.length - 1].t > 3e5) h.push({ t: s.t, m: s.m1h, s: r.att.total });
  hist[a] = h.slice(-30); LS.set('hist', hist);
  const acc = (s.m1h + 1) / (s.baseMentionsHr + 1), gr = (s.authors1h + 1) / (s.baseAuthorsHr + 1), last = alerts.find(x => x.a === a);
  if (acc >= cfg.alertAccel && gr >= cfg.alertGrowth && s.authors1h >= cfg.alertMinAuthors && !r.att.uncertain && (!last || s.t - last.t > cfg.alertCooldown * 6e4)) {
    const f = r.checks.filter(c => c.s === 'FLAG').length, u = r.checks.filter(c => c.s === 'UNKNOWN').length;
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
<p class="mute">Age ${ago(ageMin(p.pairCreatedAt))} · 1h volume ${fmt(p.volume?.h1)} · X data ${ago((Date.now() - s.t) / 6e4)} old · ${s.sample} posts${s.capped ? ' (capped)' : ''}</p></div>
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
<h4>Provider status</h4><ul class="r">${pv('DexScreener', health.dex)}${pv('Solana RPC', health.rpc)}${pv('X proxy', health.x, !cfg.social)}</ul>
<h2>Alert rules</h2>${f('alertAccel', 'Mentions vs baseline, at least (×)')}${f('alertGrowth', 'Unique authors vs baseline, at least (×)')}${f('alertMinAuthors', 'Minimum unique authors in 1h')}${f('alertCooldown', 'Cooldown per token (minutes)')}
<p class="mute">Alerts fire while the app is open. Telegram and email need a scheduled server job and are not included.</p>
<div class="row"><button data-act="save">Save settings</button><button data-act="reset">Reset to defaults</button></div>
<h2>About</h2><ul class="r"><li><span>Version</span><b>${esc(BI.version)}</b></li><li><span>Build time</span><b>${esc(BI.time || '—')}</b></li><li><span>Build ID</span><b>${esc(BI.id)}</b></li></ul>
<h4>Release notes</h4><p class="mute" style="white-space:pre-wrap">${esc(String(BI.notes).replace(/`/g, ''))}</p>`;
    return;
  }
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
  const ext = (h, l) => `<a href="${h}" target="_blank" rel="noopener noreferrer">${l}</a>`;
  const clr = '<button data-act="rv" data-v="">Clear review</button>', st = $('#dlg').open ? $('#dlg').scrollTop : 0;
  const xs = !s ? `<p class="mute">UNKNOWN. ${cfg.social ? 'Not scanned yet.' : 'X source not configured (Settings).'}</p>`
    : !at ? `<p class="mute">You marked this as the wrong token, so its X data is ignored.</p><div class="row">${clr}</div>`
    : `<p class="chips"><span class="chip ${cls(at.label)}">Attention ${at.total} · ${at.label}</span><span class="chip">${at.conf} confidence</span>${at.uncertain ? '<span class="chip warn">identity uncertain</span>' : ''}</p>
${li([['Mentions 15m / 1h / 6h', `${+s.m15} / ${+s.m1h} / ${+s.m6h}`], ['Unique authors 1h / 6h', `${+s.authors1h} / ${+s.authors6h}`], ['New-author ratio', pc(s.newAuthorRatio)], ['Repeat-author ratio', pc(s.repeatAuthorRatio)], ['Engagement, last hour', +s.eng1h], ['Reposts / replies (share of 1h activity)', `${pc(s.repostRatio)} / ${pc(s.replyRatio)}`], ['Duplicate text / top author / accounts under 30d', `${pc(s.dupRatio)} / ${pc(s.topAuthorShare)} / ${pc(s.newAccountRatio)}`]])}
<p class="mute">Source ${esc(s.source)} · collected ${new Date(s.t).toLocaleTimeString()} · ${+s.sample} posts${s.capped ? ' · CAPPED: older hours incomplete, baseline unreliable' : ''} · matched by contract ${+s.contractPosts}, by name/alias only ${+s.aliasOnlyPosts}. Quality figures are indicators, not bot verdicts.</p>
<h4>Attention score breakdown</h4><ul class="r">${at.R.map(x => `<li><span>${esc(x.t)}</span><b>${x.pts >= 0 ? '+' : ''}${x.pts.toFixed(1)}${x.max ? ' / ' + x.max : ''}</b></li>`).join('')}</ul>
${spark(hist[a])}<p>${(s.links || []).filter(u => /^https:\/\/x\.com\/i\/status\/\d+$/.test(u)).slice(0, 5).map((u, i) => ext(u, 'top post ' + (i + 1))).join(' · ')}</p>
<div class="row"><button data-act="rv" data-v="ok">Identity looks right</button><button data-act="rv" data-v="bad">Wrong token</button>${review[a] ? clr : ''}</div>`;
  $('#dlg').innerHTML = `<h2>${esc(b.symbol)} <small class="mute">${esc(b.name)}</small></h2>
<p class="chips"><span class="chip ${cls(r.label)}">${r.label}</span><span class="chip">Overall ${r.total}</span><span class="chip">${r.conf} confidence</span>${r.boosted ? '<span class="chip warn">boosted</span>' : ''}</p>
${r.flags.map(f => `<p class="flag">⚠ ${esc(f)}</p>`).join('')}
<h4>X attention</h4>${xs}${cfg.social ? '<div class="row"><button data-act="social">Check X attention</button></div>' : ''}
<label for="alias">Verified aliases (comma-separated; searched together with the contract)</label><input id="alias" value="${esc((alias[a] || []).join(', '))}"><div class="row"><button data-act="alias">Save aliases</button></div>
<h4>Risk checks</h4><ul class="r">${r.checks.map(c => `<li><span>${esc(c.n)} <small class="mute">${esc(c.note)}</small></span><b class="${c.s === 'FLAG' ? 'flag' : ''}">${c.s}</b></li>`).join('')}</ul><div class="row"><button data-act="risk">${risk[a] ? 'Re-run' : 'Run'} on-chain check</button></div>
<h4>Market</h4>${li([['Pair age', ago(ageMin(p.pairCreatedAt))], ['Liquidity / FDV', `${fmt(p.liquidity?.usd)} / ${fmt(p.fdv)}`], ['Volume 1h / 6h / 24h', `${fmt(p.volume?.h1)} / ${fmt(p.volume?.h6)} / ${fmt(p.volume?.h24)}`], ['1h buys / sells', t.h1 ? t.h1.buys + ' / ' + t.h1.sells : '—'], ['DEX', esc(p.dexId)]])}
<h4>Overall score breakdown</h4><ul class="r">${r.R.map(x => `<li><span>${esc(x.t)}</span><b>${x.pts >= 0 ? '+' : ''}${x.pts.toFixed(1)}${x.max ? ' / ' + x.max : ''}</b></li>`).join('')}</ul>
<p class="mute">Points earned over points available (${r.avail} of 50), minus penalties. Components without data are left out, not counted as zero. X attention is scored separately.</p>
<h4>Sources</h4><p>${ext(esc(p.url), 'DexScreener')} · ${ext('https://solscan.io/token/' + encodeURIComponent(a), 'Solscan')} · ${ext('https://x.com/search?q=' + encodeURIComponent(a) + '&f=live', 'X search by contract')}</p>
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
  const body = list().map(r => { const x = soc[r.a], t = r.att; return [r.p.baseToken.symbol, r.p.baseToken.name, r.a, r.p.pairAddress, r.p.dexId, Math.round(ageMin(r.p.pairCreatedAt) ?? ''), r.p.liquidity?.usd, r.p.marketCap ?? r.p.fdv, r.p.volume?.h1, r.total, r.conf, r.label, r.checks.filter(c => c.s === 'FLAG').map(c => c.n).join('; '), r.checks.filter(c => c.s === 'UNKNOWN').length, t?.total, t?.label, t?.conf, x?.m15, x?.m1h, x?.m6h, x?.authors1h, x?.newAuthorRatio?.toFixed(2), x?.dupRatio?.toFixed(2), x?.topAuthorShare?.toFixed(2), x?.sample, x?.collectedAt, r.p.url, new Date(fetchedAt).toISOString()].map(q).join(','); });
  const u = URL.createObjectURL(new Blob([[head.join(','), ...body].join('\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: u, download: 'coin-radar.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
async function load() {
  if (busy) return; busy = true; render();
  try { rows = await discover(); fetchedAt = Date.now(); err = ''; health.dex = { ok: true, t: fetchedAt }; } catch (x) { err = String(x.message || x); health.dex = { ok: false, t: Date.now(), msg: err }; }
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
  if (act === 'notify') return window.Notification ? Notification.requestPermission().then(render) : undefined;
  if (act === 'alias') { alias[openAddr] = $('#alias').value.split(',').map(v => v.trim()).filter(Boolean).slice(0, 3); LS.set('alias', alias); $('#derr').textContent = 'Aliases saved. Re-run the X check to apply them.'; return; }
  if (act === 'rv') { if (T.dataset.v) review[openAddr] = T.dataset.v; else delete review[openAddr]; LS.set('review', review); rescore(); detail(openAddr); return render(); }
  if (act === 'close') return $('#dlg').close();
  if (act === 'risk') return task(runRisk, openAddr);
  if (act === 'social') return task(runSocial, openAddr, rows.find(r => r.a === openAddr)?.p.baseToken.symbol);
  if (act === 'note') { const n = $('#note').value; watch[openAddr] = { t: watch[openAddr]?.t || Date.now(), note: n, status: $('#wstat').value }; LS.set('watch', watch); $('#dlg').close(); return render(); }
  if (act === 'save') { for (const k of Object.keys(DEF)) { const el = $('#' + k); cfg[k] = typeof DEF[k] === 'number' ? (+el.value || DEF[k]) : el.value.trim() || (k === 'rpc' ? DEF.rpc : ''); } LS.set('cfg', cfg); rescore(); tab = 'radar'; return render(); }
  if (act === 'reset') { cfg = { ...DEF }; LS.set('cfg', cfg); return render(); }
  const c = T.closest('.card'); if (c) open(c.dataset.a);
});
document.addEventListener('change', e => { if (e.target.id === 'sort') { sortBy = e.target.value; LS.set('sort', sortBy); render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList?.contains('card')) open(e.target.dataset.a); });
setInterval(() => { if (!document.hidden && tab !== 'settings' && !$('#dlg').open) load(); else status(); }, 60000);
$('#ver').textContent = 'v' + BI.version + (BI.version === 'unbuilt' ? ' (dev)' : '');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render(); load();
