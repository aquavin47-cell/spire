import assert from 'node:assert';
import fs from 'node:fs';
import { evaluateSignal, checkExit, findSupport } from '../src/strategy.js';
import { PaperEngine } from '../src/paper.js';
import { renderMiniApp } from '../src/miniapp.js';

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
const eng = new PaperEngine(cfg, dir);
eng.processPool({ pool: 'P1', name: 'P1 / SOL', scale: 200000 }, r);
ok(eng.state.closed.length === 1 && eng.state.closed[0].exitReason === 'tp', 'engine order+exit TP');
ok(eng.stats().balanceUsd === 1029, 'saldo paper 1000+29');
eng.save();
const eng2 = new PaperEngine(cfg, dir);
ok(eng2.state.closed.length === 1, 'state persisten sesudah restart');
eng2.processPool({ pool: 'P1', name: 'P1 / SOL', scale: 200000 }, r);
ok(eng2.state.signals.length === 1, 'candle lama tidak dievaluasi ulang');

// Mini App gelap elegan ala TradeXpro: sidebar, KPI, watchlist, orders.
const html = renderMiniApp();
ok(html.includes('PAPER TRADING') && html.includes('Saldo paper') && html.includes('Posisi terbuka'), 'miniapp badge + kartu utama');
ok(html.includes('MY WATCH LIST') && html.includes('RECENT ORDERS') && html.includes('#07090d'), 'miniapp gelap watchlist+orders');
ok(Array.isArray(eng.publicState().watch), 'state watchlist untuk tabel');
ok(!html.includes('private'), 'miniapp tanpa data sensitif');

console.log(`midcap test PASS (${n} check)`);
