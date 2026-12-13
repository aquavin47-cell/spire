// Discovery + candle 15m. Default GeckoTerminal publik (gratis, tanpa key);
// CoinGecko Onchain opsional via DATA_SOURCE=coingecko + COINGECKO_API_KEY
// (bentuk respons sama, tapi polling membakar kredit Demo).
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Mint base token dari relationships GeckoTerminal/CoinGecko:
// id berbentuk "solana_<mint>". Tanpa mint, RugCheck tidak bisa jalan.
export function mintFromPool(p) {
  const id = p?.relationships?.base_token?.data?.id || '';
  const mint = String(id).replace(/^solana_/, '');
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) ? mint : null;
}

// URL discovery: trending + PumpSwap/Raydium lebih dalam supaya
// watchlist lebar (120 pool) terisi token yang benar-benar likuid.
export function discoveryUrls(cfg = {}) {
  const urls = [];
  for (let pg = 1; pg <= (cfg.discovery_trending_pages ?? 5); pg++) urls.push(`/networks/solana/trending_pools?page=${pg}`);
  for (const dex of ['pumpswap', 'raydium']) for (let pg = 1; pg <= (cfg.discovery_dex_pages ?? 10); pg++) urls.push(`/networks/solana/dexes/${dex}/pools?page=${pg}`);
  return urls;
}

export class DataSource {
  // Pacing start-to-start: batas publik GeckoTerminal ~30 req/menit,
  // dipakai maks 28/menit (margin aman) dengan beberapa request paralel
  // supaya latensi jaringan tidak membuang budget. CoinGecko dibatasi
  // 10/menit karena polling membakar kredit Demo.
  constructor(env = process.env, cfg = {}, opts = {}) {
    this.kind = (env.DATA_SOURCE || 'geckoterminal').toLowerCase();
    this.key = env.COINGECKO_API_KEY || '';
    if (this.kind === 'coingecko' && !this.key) this.kind = 'geckoterminal';
    this.base = this.kind === 'coingecko'
      ? 'https://api.coingecko.com/api/v3/onchain'
      : 'https://api.geckoterminal.com/api/v2';
    const wanted = cfg.max_requests_per_minute ?? 28;
    this.maxReqPerMin = this.kind === 'coingecko' ? Math.min(wanted, 10) : Math.min(wanted, 28);
    this.intervalMs = opts.intervalMs ?? Math.ceil(60000 / this.maxReqPerMin);
    this.concurrency = opts.concurrency ?? cfg.request_concurrency ?? 6;
    this.fetchFn = opts.fetchFn || fetch;
    this.calls = 0; this.errors = 0; this.rateLimited = 0; this.lastError = null;
    this._active = 0; this._queue = []; this._nextStart = 0; this._pauseUntil = 0; this._timer = null;
  }
  _pump() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    while (this._queue.length && this._active < this.concurrency) {
      const wait = Math.max(this._nextStart, this._pauseUntil) - Date.now();
      if (wait > 0) { this._timer = setTimeout(() => this._pump(), wait); return; }
      this._active++;
      this._nextStart = Date.now() + this.intervalMs;
      this._queue.shift()();
    }
    if (this._queue.length && !this._timer) this._timer = setTimeout(() => this._pump(), this.intervalMs);
  }
  _acquire() { return new Promise(r => { this._queue.push(r); this._pump(); }); }
  _release() { this._active--; this._pump(); }
  async get(path) {
    try {
      const headers = { Accept: 'application/json' };
      if (this.kind === 'coingecko') headers['x-cg-demo-api-key'] = this.key;
      for (let attempt = 0; attempt < 3; attempt++) {
        await this._acquire();
        try {
          this.calls++;
          const res = await this.fetchFn(this.base + path, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
          if (res.status === 429) {
            this.rateLimited++;
            const retryAfter = Number(res.headers?.get?.('retry-after') || 0) * 1000;
            // Jeda global sampai jendela rate-limit lewat, bukan retry membabi buta.
            this._pauseUntil = Math.max(this._pauseUntil, Date.now() + Math.min(Math.max(retryAfter, 60000), 120000));
            continue;
          }
          if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${path}`), { status: res.status });
          return await res.json();
        } finally { this._release(); }
      }
      throw Object.assign(new Error('rate limited 429'), { status: 429 });
    } catch (e) { this.errors++; this.lastError = String(e.message || e); throw e; }
  }
  // Universe sama seperti backtest: trending + pumpswap/raydium,
  // FDV $80K-$700K (buffer), vol24 >= $15K, dedupe per pool.
  async discover(cfg) {
    const pools = new Map();
    let rateLimited = false;
    await Promise.all(discoveryUrls(cfg).map(async url => {
      if (rateLimited) return;
      try {
        const d = await this.get(url);
        for (const p of d.data || []) {
          const a = p.attributes || {};
          const fdv = Number(a.fdv_usd || 0), vol = Number(a.volume_usd?.h24 || 0);
          const price = Number(a.base_token_price_usd || 0);
          if (!a.address || !(price > 0)) continue;
          // Sinyal butuh 96 candle 15m (24 jam); pool lebih muda tidak bisa sinyal.
          const created = Date.parse(a.pool_created_at || '');
          if (Number.isFinite(created) && Date.now() - created < 24 * 3600 * 1000) continue;
          if (fdv >= cfg.discovery_fdv_min_usd && fdv <= cfg.discovery_fdv_max_usd && vol >= cfg.discovery_vol24_min_usd) {
            pools.set(a.address, { pool: a.address, mint: mintFromPool(p), name: a.name || a.address.slice(0, 8), fdv, vol24: vol, price, scale: fdv / price, dex: url.includes('dexes') ? url.split('/')[4] : 'trending' });
          }
        }
      } catch (e) { if (e.status === 429) rateLimited = true; }
    }));
    // Dedupe per base token (pool bervolume terbesar menang) supaya
    // 120 slot watchlist = 120 token, bukan pool ganda token yang sama.
    const seenMint = new Set(); const out = [];
    for (const p of [...pools.values()].sort((x, y) => y.vol24 - x.vol24)) {
      if (p.mint) { if (seenMint.has(p.mint)) continue; seenMint.add(p.mint); }
      out.push(p);
      if (out.length >= cfg.watchlist_max) break;
    }
    return out;
  }
  // Resolve mint untuk watchlist lama yang belum punya mint.
  async poolMint(info) {
    if (info?.mint) return info.mint;
    const d = await this.get(`/networks/solana/pools/${info.pool}?include=base_token`);
    return mintFromPool(d.data);
  }
  // Candle 15m tertutup saja (candle berjalan dibuang), urut naik.
  async candles(pool, nowSec = Math.floor(Date.now() / 1000)) {
    const d = await this.get(`/networks/solana/pools/${pool}/ohlcv/minute?aggregate=15&limit=200&currency=usd`);
    const rows = (d.data?.attributes?.ohlcv_list || [])
      .map(r => [Number(r[0]), Number(r[1]), Number(r[2]), Number(r[3]), Number(r[4]), Number(r[5] || 0)])
      .filter(r => r[0] + 900 <= nowSec && r[4] > 0)
      .sort((a, b) => a[0] - b[0]);
    return rows;
  }
}
