// Cloudflare Worker: server-side X API v2 recent-search adapter for Early Viral Coin Radar.
// Secrets/vars: X_BEARER_TOKEN (secret), ALLOWED_ORIGIN (e.g. https://user.github.io), PROXY_KEY (secret, sent as x-proxy-key).
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const avg = a => a.reduce((s, x) => s + x, 0) / (a.length || 1), r1 = n => Math.round(n * 10) / 10;
export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || 'null', 'Access-Control-Allow-Headers': 'x-proxy-key', 'Vary': 'Origin' };
    const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!env.X_BEARER_TOKEN) return out({ error: 'X_BEARER_TOKEN is not set' }, 503);
    if (env.PROXY_KEY && req.headers.get('x-proxy-key') !== env.PROXY_KEY) return out({ error: 'bad proxy key' }, 401);
    const u = new URL(req.url), q = u.searchParams.get('q') || '';
    if (!B58.test(q)) return out({ error: 'q must be a Solana token address' }, 400);
    const alias = (u.searchParams.get('alias') || '').split(',').map(s => s.trim().replace(/["\\]/g, '')).filter(s => s.length >= 3 && s.length <= 40).slice(0, 4);
    const query = '(' + [q, ...alias].map(s => `"${s}"`).join(' OR ') + ')';
    const t0 = Date.now(), posts = [], users = {}; let next, pages = 0;
    do {
      const qs = new URLSearchParams({ query, max_results: '100', start_time: new Date(t0 - 6 * 36e5).toISOString(), 'tweet.fields': 'created_at,author_id,public_metrics,referenced_tweets,entities', expansions: 'author_id', 'user.fields': 'created_at' });
      if (next) qs.set('next_token', next);
      const r = await fetch('https://api.x.com/2/tweets/search/recent?' + qs, { headers: { Authorization: 'Bearer ' + env.X_BEARER_TOKEN } });
      if (!r.ok) return out({ error: `X API ${r.status}`, detail: (await r.text()).slice(0, 200) }, r.status === 429 ? 429 : 502);
      const d = await r.json(); posts.push(...(d.data || [])); for (const x of d.includes?.users || []) users[x.id] = x; next = d.meta?.next_token;
    } while (next && ++pages < 3);
    const age = x => (t0 - Date.parse(x.created_at)) / 6e4, isRt = x => x.referenced_tweets?.some(t => t.type === 'retweeted');
    const own = posts.filter(x => !isRt(x));                          // reposts are counted as a ratio, not as mentions
    const win = m => own.filter(x => age(x) <= m), au = a => new Set(a.map(x => x.author_id));
    const w15 = win(15), w1 = win(60), w6 = win(360), a1 = au(w1), prior = au(own.filter(x => age(x) > 60));
    const hrs = [1, 2, 3, 4, 5].map(i => own.filter(x => age(x) > 60 * i && age(x) <= 60 * (i + 1)));
    const per = {}; for (const x of w1) per[x.author_id] = (per[x.author_id] || 0) + 1;
    const norm = x => x.text.toLowerCase().replace(/https?:\S+|@\w+|\d+/g, '').replace(/\s+/g, ' ').trim();
    const all1 = posts.filter(x => age(x) <= 60), n1 = Math.max(w1.length, 1);
    const eng = x => Object.values(x.public_metrics || {}).reduce((s, v) => s + (+v || 0), 0);
    const hasCa = x => (x.text + JSON.stringify(x.entities?.urls || [])).includes(q), ca = own.filter(hasCa).length;
    return out({
      source: 'x-api-v2-recent-search', collectedAt: new Date(t0).toISOString(), sample: own.length, capped: !!next,
      m15: w15.length, m1h: w1.length, m6h: w6.length, authors1h: a1.size, authors6h: au(w6).size,
      baseMentionsHr: r1(avg(hrs.map(h => h.length))), baseAuthorsHr: r1(avg(hrs.map(h => au(h).size))),
      newAuthorRatio: [...a1].filter(x => !prior.has(x)).length / Math.max(a1.size, 1),
      repeatAuthorRatio: Object.values(per).filter(n => n > 1).length / Math.max(a1.size, 1),
      topAuthorShare: Math.max(0, ...Object.values(per)) / n1,
      dupRatio: w1.length ? 1 - new Set(w1.map(norm)).size / w1.length : 0,
      newAccountRatio: [...a1].filter(id => users[id] && t0 - Date.parse(users[id].created_at) < 30 * 864e5).length / Math.max(a1.size, 1),
      repostRatio: all1.filter(isRt).length / Math.max(all1.length, 1),
      replyRatio: w1.filter(x => x.referenced_tweets?.some(t => t.type === 'replied_to')).length / n1,
      eng1h: w1.reduce((s, x) => s + eng(x), 0), contractPosts: ca, aliasOnlyPosts: own.length - ca,
      links: [...w1].sort((x, y) => eng(y) - eng(x)).slice(0, 5).map(x => 'https://x.com/i/status/' + x.id)
    });
  }
};
