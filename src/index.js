import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from './data.js';
import { PaperEngine } from './paper.js';
import { startMiniApp } from './miniapp.js';
import { evaluateSignal } from './strategy.js';
import { SecurityChecker, evaluateSecurity } from './security.js';

// Kandidat sinyal forward pool ini: hanya candle tertutup terakhir yang
// baru tutup (<=30 menit) dan belum dievaluasi — sama persis dengan yang
// akan dibuka PaperEngine mode forward, supaya cek keamanan tidak
// terbuang untuk sinyal historis/replay.
function peekSignal(eng, info, rows, nowSec = Math.floor(Date.now() / 1000)) {
  const i = rows.length - 1;
  if (i < 96) return null;
  if (rows[i][0] <= (eng.state.lastEvaluated[info.pool] || 0)) return null;
  if (nowSec - (rows[i][0] + 900) > 1800) return null;
  return evaluateSignal(rows, i, info.scale);
}

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
// .env sederhana (tanpa dependency); nilai .env menang atas env proses lama.
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*)$/);
    if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
} catch {}

const dataDir = path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });

// Demo sintetis: sinyal pullback support lalu TP, tanpa jaringan.
function demo() {
  const rows = []; const t0 = 1700000000;
  for (let i = 0; i < 130; i++) {
    let p = 2.0;
    if (i >= 40) p = 2.0 - (i - 40) * 0.012; // turun ke ~1.0
    if (i === 60 || i === 80) p = 1.0;      // sentuh support 2x
    if (i > 60 && i < 70) p = 1.12;         // pantulan >=8%
    if (i >= 97) p = 1.0;
    rows.push([t0 + i * 900, p, p * 1.01, p * 0.99, p, 1000]);
  }
  // Candle sinyal hijau di support, lalu naik kena TP.
  rows[120] = [t0 + 120 * 900, 1.0, 1.03, 0.995, 1.02, 1000];
  rows[121] = [t0 + 121 * 900, 1.02, 1.35, 1.01, 1.30, 1000];
  const eng = new PaperEngine(cfg, fs.mkdtempSync('/tmp/midcap-demo-'));
  const clean = evaluateSecurity(
    { devPct: 0, insiderPct: 0, snipedPct: 18, snipedSource: 'demo', totalHolders: 800, largestPct: 4, scoreNormalised: 12, rugged: false, mintAuthority: null, freezeAuthority: null },
    { mcUsd: 204000, volumeUsd: 400000 }, {});
  const events = eng.processPool({ pool: 'DEMO', mint: 'DEMO', name: 'DEMO / SOL', scale: 200000 }, rows, clean, { mode: 'replay' });
  console.log('[midcap] demo events:', events.map(([k, v]) => k + ':' + (v.decision || v.exitReason || '')).join(' '));
  console.log('[midcap] demo stats:', JSON.stringify(eng.stats()));
  if (!eng.state.closed.length) { console.error('[midcap] demo GAGAL: tidak ada trade tertutup'); process.exit(1); }
  console.log('[midcap] demo PASS (paper)');
}

async function smoke() {
  const ds = new DataSource(process.env, cfg);
  const pools = await ds.discover(cfg);
  console.log(`[midcap] smoke sumber=${ds.kind} watchlist=${pools.length} panggilan=${ds.calls} error=${ds.errors}`);
  if (pools[0]) {
    const rows = await ds.candles(pools[0].pool);
    console.log(`[midcap] smoke pool pertama ${pools[0].name} fdv=$${Math.round(pools[0].fdv)} candle15m=${rows.length} mint=${pools[0].mint || '-'}`);
    const checker = new SecurityChecker(cfg, { resolveMint: i => ds.poolMint(i) });
    const vol = rows.reduce((a, r) => a + (r[5] || 0), 0);
    const sec = await checker.check(pools[0], { mcUsd: pools[0].fdv, volumeUsd: vol });
    console.log(`[midcap] smoke keamanan pass=${sec.pass} alasan=${[...sec.reasons, ...sec.unverified].join(',') || '-'} dev=${sec.metrics.devPct}% insider=${sec.metrics.insiderPct}% snipedProxy=${sec.metrics.snipedPct}% feeMcRatio=${sec.metrics.feeMcRatio}`);
  }
}

async function main() {
  const eng = new PaperEngine(cfg, dataDir);
  const ds = new DataSource(process.env, cfg);
  const checker = new SecurityChecker(cfg, { resolveMint: i => ds.poolMint(i) });
  startMiniApp(cfg.miniapp_port, () => eng.publicState({ kind: ds.kind, calls: ds.calls, errors: ds.errors, rateLimited: ds.rateLimited, lastError: ds.lastError, maxReqPerMin: ds.maxReqPerMin, security: checker.stats() }));
  console.log(`[midcap] mulai: PAPER dipaksa (tidak ada jalur live), MC $100K-$500K pullback 25-60% support, TP+30/SL-15/time24j, biaya 1%, size $${cfg.size_usd}, maks ${cfg.max_positions} posisi, sumber ${ds.kind} maks ${ds.maxReqPerMin} req/menit paralel ${ds.concurrency}, watchlist maks ${cfg.watchlist_max} pool, siklus ~5 menit/pool (jeda antar sweep ${cfg.poll_seconds ?? 30} detik), filter keamanan rata-rata RugCheck kandidat saja: dev<=${cfg.security_max_dev_pct ?? 3}% insiders<=${cfg.security_max_insider_pct ?? 5}% snipedProxy<${cfg.security_max_sniped_pct ?? 30}% fee/MCproxy>=${cfg.security_min_fee_mc_ratio ?? 0.0003} score<=${cfg.security_max_score ?? 70}`);
  let running = false;
  async function cycle() {
    if (running) return; running = true;
    try {
      const now = Date.now();
      if (!eng.state.lastDiscoveryAt || now - eng.state.lastDiscoveryAt > cfg.discovery_minutes * 60000 || !eng.state.watchlist.length) {
        const found = await ds.discover(cfg);
        const keep = eng.state.watchlist.filter(w => eng.state.open.some(p => p.pool === w.pool) && !found.some(f => f.pool === w.pool));
        eng.state.watchlist = [...found, ...keep];
        eng.state.lastDiscoveryAt = now;
        console.log(`[midcap] discovery: watchlist ${eng.state.watchlist.length} pool`);
      }
      // Sweep paralel lewat pacing DataSource (maks 28 req/menit):
      // posisi terbuka dicek duluan supaya exit TP/SL tidak menunggu
      // 120 pool, sisanya urut volume discovery.
      const openPools = new Set(eng.state.open.map(p => p.pool));
      const queue = [...eng.state.watchlist].sort((a, b) => (openPools.has(b.pool) ? 1 : 0) - (openPools.has(a.pool) ? 1 : 0));
      let stopped429 = false;
      const workers = Array.from({ length: Math.min(cfg.request_concurrency ?? 6, queue.length) }, async () => {
        while (queue.length && !stopped429) {
          const info = queue.shift();
          try {
            const rows = await ds.candles(info.pool);
            if (rows.length) {
              // scale = supply (fdv/price saat discovery), BUKAN fdv/close
              // terakhir — itu membuat MC sinyal selalu = FDV discovery
              // yang basi sampai 1 jam. Bentuk ini juga menyembuhkan
              // watchlist lama di state.json yang scale-nya sudah tertimpa.
              if (info.fdv > 0 && info.price > 0) info.scale = info.fdv / info.price;
              let security = null;
              const cand = peekSignal(eng, info, rows);
              if (cand) {
                const vol = rows.reduce((a, r) => a + (r[5] || 0), 0);
                security = await checker.check(info, { mcUsd: cand.mc, volumeUsd: vol });
                console.log(`[midcap] keamanan ${info.name} pass=${security.pass} alasan=${[...security.reasons, ...security.unverified].join(',') || '-'} dev=${security.metrics.devPct}% insider=${security.metrics.insiderPct}% snipedProxy=${security.metrics.snipedPct}% feeMcRatio=${security.metrics.feeMcRatio}`);
              }
              for (const [kind, v] of eng.processPool(info, rows, security)) {
                // Exit: tampilkan MC entry -> MC exit (sebelumnya hanya
                // MC entry, terbaca seolah exit di MC yang sama).
                const mcTxt = kind === 'exit' ? `MC $${v.entryMc || v.mc || '-'} -> $${v.exitMc || '-'}` : `MC $${v.mc || '-'}`;
                console.log(`[midcap] ${kind} ${v.name} ${v.decision || v.exitReason || ''} ${mcTxt}`);
              }
            }
          } catch (e) {
            if (e.status === 429) { stopped429 = true; console.log('[midcap] 429, siklus berhenti, lanjut sweep berikut'); }
          }
        }
      });
      await Promise.all(workers);
      eng.state.cycles++; eng.state.lastCycleAt = Date.now(); eng.save();
      const s = eng.stats();
      console.log(`[midcap] siklus ${eng.state.cycles}: saldo paper $${s.balanceUsd} PnL $${s.pnlUsd} trade ${s.trades} terbuka ${s.open} sinyal ${s.signals}`);
    } catch (e) { console.error('[midcap] siklus error:', e.message); }
    running = false;
  }
  // Siklus 5 menit: sweep 120 pool pada 28 req/menit ~4,3 menit
  // + jeda 30 detik = tiap pool dicek tiap ~4,8 menit (dulu 15).
  // Sweep yang berbarengan discovery sejam sekali ~5,7 menit.
  for (;;) {
    await cycle();
    await new Promise(r => setTimeout(r, (cfg.poll_seconds ?? 30) * 1000));
  }
}

const arg = process.argv[2];
if (arg === '--demo') demo();
else if (arg === '--smoke') smoke().catch(e => { console.error('[midcap] smoke gagal:', e.message); process.exit(1); });
else main().catch(e => { console.error('[midcap] fatal:', e); process.exit(1); });
