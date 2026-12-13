import assert from 'node:assert';
import fs from 'node:fs';
import { evaluateSignal, checkExit, findSupport } from '../src/strategy.js';
import { PaperEngine } from '../src/paper.js';
import { renderMiniApp } from '../src/miniapp.js';
import { evaluateSecurity, summarizeRugCheck, SecurityChecker } from '../src/security.js';
import { mintFromPool, DataSource, discoveryUrls } from '../src/data.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Baris sintetis sama seperti demo: support 1.0 disentuh 2x, pantulan, sinyal hijau.
function rows() {
  const r = [], t0 = 1700000000;
  for (let i = 0; i < 130; i++) {
    let p = 2.0;
    if (i >= 40) p = 2.0 - (i - 40) * 0.012;
    if (i === 60 || i === 80) p = 1.0;
    if (i > 60 && i < 70) p = 1.12;
    if (i >= 97) p = 1.0;
    r.push([t0 + i * 900, p, p * 1.01, p * 0.99, p, 1000]);
  }
  r[120] = [t0 + 120 * 900, 1.0, 1.03, 0.995, 1.02, 1000];
  r[121] = [t0 + 121 * 900, 1.02, 1.35, 1.01, 1.30, 1000];
  return r;
}
const r = rows();
const sig = evaluateSignal(r, 120, 200000);
ok(sig && sig.mc >= 100000 && sig.mc <= 500000, 'sinyal MC dalam band');
ok(sig.depth >= 0.25 && sig.depth <= 0.60, 'pullback 25-60%');
ok(sig.touches >= 2, 'support >=2 sentuhan');
ok(!evaluateSignal(r, 120, 10000), 'MC di bawah band ditolak');
ok(!evaluateSignal(r, 120, 1000000), 'MC di atas band ditolak');
ok(!evaluateSignal(r, 50, 200000), 'candle <96 ditolak');
const red = rows(); red[120][1] = 1.04; red[120][4] = 1.02;
ok(!evaluateSignal(red, 120, 200000), 'candle merah ditolak');

// Exit: TP, SL, SL-dulu-bila-dua-kena, time-stop.
ok(checkExit(r, r[120][0], 1.02).reason === 'tp', 'TP kena');
ok(checkExit(r, r[120][0], 1.02).netPct === 29, 'TP net +29 sesudah biaya 1%');
const both = [[1000, 1, 1.5, 0.5, 1, 0]];
ok(checkExit(both, 0, 1).reason === 'sl', 'SL dicek sebelum TP');
const flat = Array.from({ length: 96 }, (_, i) => [(i + 1) * 900, 1, 1.01, 0.99, 1.05, 0]);
const t = checkExit(flat, 0, 1);
ok(t.reason === 'time' && Math.abs(t.netPct - 4) < 1e-9, 'time-stop 24j close - biaya');
ok(checkExit(flat.slice(0, 10), 0, 1) === null, 'belum exit sebelum 96 candle');

// Engine: order, exit, cooldown, persistensi.
const cfg = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const dir = fs.mkdtempSync('/tmp/midcap-test-');
const cleanSec = evaluateSecurity(
  { devPct: 0, insiderPct: 0, snipedPct: 18, totalHolders: 800, largestPct: 4, scoreNormalised: 12, rugged: false, mintAuthority: null, freezeAuthority: null },
  { mcUsd: 204000, volumeUsd: 400000 }, {});
ok(cleanSec.pass, 'filter keamanan clean lolos');
const eng = new PaperEngine(cfg, dir);
eng.processPool({ pool: 'P1', mint: 'M1', name: 'P1 / SOL', scale: 200000 }, r, cleanSec, { mode: 'replay' });
ok(eng.state.closed.length === 1 && eng.state.closed[0].exitReason === 'tp', 'engine order+exit TP');
const cl = eng.state.closed[0];
ok(cl.entryMc === 204000 && cl.exitMc === Math.round(204000 * 1.3), 'detail order MC open->close TP');
ok(cl.pullbackPct >= 25 && cl.pullbackPct <= 60 && cl.high24Mc > cl.entryMc && cl.supportMc > 0, 'detail pullback % + high24 MC + support MC');
ok(cl.tpMc === Math.round(cl.entryMc * 1.3) && cl.slMc === Math.round(cl.entryMc * 0.85) && cl.grossPct === 30 && cl.netPct === 29, 'detail target TP/SL MC + gross/net');
ok(eng.stats().balanceUsd === 1029, 'saldo paper 1000+29');
eng.save();
const eng2 = new PaperEngine(cfg, dir);
ok(eng2.state.closed.length === 1, 'state persisten sesudah restart');
eng2.processPool({ pool: 'P1', mint: 'M1', name: 'P1 / SOL', scale: 200000 }, r, cleanSec, { mode: 'replay' });
ok(eng2.state.signals.length === 1, 'candle lama tidak dievaluasi ulang');

// Mini App gelap elegan ala TradeXpro: sidebar, KPI, watchlist, orders.
const html = renderMiniApp();
ok(html.includes('PAPER TRADING') && html.includes('Saldo paper') && html.includes('Open position'), 'miniapp badge + kartu utama');
ok(html.includes('MY WATCH LIST') && html.includes('RECENT ORDERS') && html.includes('#07090d'), 'miniapp gelap watchlist+orders');
ok(html.includes('MC ') && html.includes('Pullback entry') && html.includes('high 24j') && html.includes('Unrealized net') && html.includes('TP +30% di MC'), 'miniapp detail order MC/pullback/target');
ok(html.includes('data-view="orders"') && html.includes('id="view-orders"') && html.includes('ordersFull') && html.includes('Detail lengkap di menu Orders'), 'detail di menu Orders, recent orders simpel');
ok(Array.isArray(eng.publicState().watch), 'state watchlist untuk tabel');
ok(!html.includes('private'), 'miniapp tanpa data sensitif');


// Filter keamanan rata-rata (bukan ketat): contoh clean user.
const base = { devPct: 0, insiderPct: 0, snipedPct: 18, totalHolders: 800, largestPct: 4, scoreNormalised: 12, rugged: false, mintAuthority: null, freezeAuthority: null };
const ctx = { mcUsd: 250000, volumeUsd: 400000 };
ok(evaluateSecurity(base, ctx, {}).pass, 'dev0 insider0 sniped18 fee besar lolos');
ok(evaluateSecurity({ ...base, devPct: 2.5, insiderPct: 3 }, ctx, {}).pass, 'rata-rata: dev2,5 insider3 tetap lolos');
ok(!evaluateSecurity({ ...base, devPct: 8 }, ctx, {}).pass, 'dev tinggi ditolak');
ok(!evaluateSecurity({ ...base, insiderPct: 12 }, ctx, {}).pass, 'insider tinggi ditolak');
ok(!evaluateSecurity({ ...base, snipedPct: 45 }, ctx, {}).pass, 'sniped 45% ditolak (contoh user)');
ok(evaluateSecurity({ ...base, snipedPct: 29 }, ctx, {}).pass, 'sniped 29% lolos');
ok(!evaluateSecurity({ ...base, snipedPct: 30 }, ctx, {}).pass, 'sniped tepat 30% ditolak (<30)');
ok(!evaluateSecurity(base, { mcUsd: 500000, volumeUsd: 10000 }, {}).pass, 'MC besar fee kecil ditolak');
ok(!evaluateSecurity({ ...base, rugged: true }, ctx, {}).pass, 'rugged ditolak');
ok(!evaluateSecurity({ ...base, freezeAuthority: 'X' }, ctx, {}).pass, 'freeze authority aktif ditolak');
ok(!evaluateSecurity(null, ctx, {}).pass, 'RugCheck tidak tersedia = unverified ditolak');
ok(evaluateSecurity({ ...base, scoreNormalised: null, totalHolders: null }, ctx, {}).pass, 'field minor hilang hanya peringatan (rata-rata)');
// summarizeRugCheck: dev/insider/sniped proxy top10 ex-known.
const sum = summarizeRugCheck({
  mint: 'M', creator: 'C', creatorBalance: 0, token: { supply: 1000000, mintAuthority: null, freezeAuthority: null },
  totalHolders: 500, rugged: false, score_normalised: 10,
  knownAccounts: { POOL: { type: 'AMM' } },
  topHolders: [{ owner: 'POOL', pct: 40 }, ...Array.from({ length: 10 }, (_, i) => ({ owner: 'H' + i, pct: 2 }))],
  insiderNetworks: [],
});
ok(sum.devPct === 0 && sum.insiderPct === 0 && sum.snipedPct === 20, 'summarize dev0 insider0 sniped proxy top10=20');
ok(mintFromPool({ relationships: { base_token: { data: { id: 'solana_11111111111111111111111111111111' } } } }) === '11111111111111111111111111111111', 'mint dari relationships pool');
// Engine menolak sinyal kotor, tidak membuka order.
const engDirty = new PaperEngine(cfg, fs.mkdtempSync('/tmp/midcap-dirty-'));
const dirty = evaluateSecurity({ ...base, snipedPct: 45 }, ctx, {});
engDirty.processPool({ pool: 'P2', mint: 'M2', name: 'P2 / SOL', scale: 200000 }, r, dirty, { mode: 'replay' });
ok(engDirty.state.open.length === 0 && engDirty.state.closed.length === 0, 'sinyal kotor tidak jadi order');
ok(engDirty.state.signals[0].decision === 'ditolak_filter_keamanan', 'keputusan ditolak_filter_keamanan tercatat');
ok(engDirty.stats().securityRejected === 1, 'statistik securityRejected');
// Checker cache: kandidat sama tidak fetch RugCheck dua kali.
let fetches = 0;
const checker = new SecurityChecker(cfg, { fetchFn: async () => { fetches++; return { ok: true, json: async () => ({ mint: 'M', creator: 'C', creatorBalance: 0, token: { supply: 1000, mintAuthority: null, freezeAuthority: null }, totalHolders: 500, rugged: false, score_normalised: 5, topHolders: Array.from({ length: 10 }, (_, i) => ({ owner: 'H' + i, pct: 1 })), insiderNetworks: [] }) }; } });
const c1 = await checker.check({ pool: 'P', mint: 'Mint111111111111111111111111111111111' }, ctx);
const c2 = await checker.check({ pool: 'P', mint: 'Mint111111111111111111111111111111111' }, ctx);
ok(c1.pass && c2.pass && fetches === 1 && checker.stats().cacheHits === 1, 'checker cache RugCheck 60 menit');

console.log(`midcap test PASS (${n} check)`);

// Pacing Gecko: maks 28 req/menit (<30), paralel, watchlist lebar, sweep cepat.
ok(cfg.max_requests_per_minute === 28 && cfg.watchlist_max === 120 && cfg.poll_seconds === 30, 'config pacing 28/menit watchlist 120 jeda sweep 30 detik');
ok(cfg.watchlist_max / cfg.max_requests_per_minute + cfg.poll_seconds / 60 < 5, 'siklus per pool di bawah 5 menit');
ok(discoveryUrls(cfg).length === 25, 'discovery 25 request (trending 5 + 2 DEX x 10)');
let inFlight = 0, maxInFlight = 0;
const fakeFetch = async () => { inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); await new Promise(r => setTimeout(r, 70)); inFlight--; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [] }) }; };
const ds = new DataSource({}, cfg, { fetchFn: fakeFetch, intervalMs: 30, concurrency: 2 });
ok(ds.maxReqPerMin === 28 && Math.ceil(60000 / 28) >= 2143, 'pacing default 28/menit interval >=2143ms');
const t0 = Date.now();
await Promise.all(Array.from({ length: 5 }, (_, i) => ds.get('/x' + i)));
ok(Date.now() - t0 >= 110, 'start request dispacing, tidak burst');
ok(maxInFlight === 2, 'request paralel sampai batas concurrency');
ok(ds.calls === 5 && ds.errors === 0, 'semua request pacing sukses');
console.log(`midcap pacing test PASS (${n} check total)`);

// Forward murni: sinyal historis pool baru TIDAK dibuka retroaktif;
// hanya candle tertutup terakhir yang baru tutup yang jadi order.
const engFwd = new PaperEngine(cfg, fs.mkdtempSync('/tmp/midcap-fwd-'));
engFwd.processPool({ pool: 'PF', mint: 'MF', name: 'PF / SOL', scale: 200000 }, r, cleanSec,
  { nowSec: r[121][0] + 900 + 86400 });
ok(engFwd.state.signals.length === 0 && engFwd.state.open.length === 0 && engFwd.state.closed.length === 0,
  'forward: replay historis ditolak, sampel paper tidak terkontaminasi');
const engFresh = new PaperEngine(cfg, fs.mkdtempSync('/tmp/midcap-fresh-'));
const freshRows = r.slice(0, 121); // candle sinyal = candle tertutup terakhir
engFresh.processPool({ pool: 'PN', mint: 'MN', name: 'PN / SOL', scale: 200000 }, freshRows, cleanSec,
  { nowSec: freshRows[120][0] + 900 + 120 });
ok(engFresh.state.open.length === 1 && engFresh.state.closed.length === 0, 'forward: sinyal candle terakhir baru tutup jadi order terbuka');
ok(engFresh.state.signals[0].forward === true && engFresh.state.signals[0].signalAgeSec === 120, 'forward: sinyal dilabeli forward + umur sinyal');
console.log(`midcap forward test PASS (${n} check total)`);
