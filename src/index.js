import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from './data.js';
import { PaperEngine } from './paper.js';
import { startMiniApp } from './miniapp.js';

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
  const events = eng.processPool({ pool: 'DEMO', name: 'DEMO / SOL', scale: 200000 }, rows);
  console.log('[midcap] demo events:', events.map(([k, v]) => k + ':' + (v.decision || v.exitReason || '')).join(' '));
  console.log('[midcap] demo stats:', JSON.stringify(eng.stats()));
  if (!eng.state.closed.length) { console.error('[midcap] demo GAGAL: tidak ada trade tertutup'); process.exit(1); }
  console.log('[midcap] demo PASS (paper)');
}

async function smoke() {
  const ds = new DataSource();
  const pools = await ds.discover(cfg);
  console.log(`[midcap] smoke sumber=${ds.kind} watchlist=${pools.length} panggilan=${ds.calls} error=${ds.errors}`);
  if (pools[0]) {
    const rows = await ds.candles(pools[0].pool);
    console.log(`[midcap] smoke pool pertama ${pools[0].name} fdv=$${Math.round(pools[0].fdv)} candle15m=${rows.length}`);
  }
}

async function main() {
  const eng = new PaperEngine(cfg, dataDir);
  const ds = new DataSource();
  startMiniApp(cfg.miniapp_port, () => eng.publicState({ kind: ds.kind, calls: ds.calls, errors: ds.errors, rateLimited: ds.rateLimited, lastError: ds.lastError }));
  console.log(`[midcap] mulai: PAPER dipaksa (tidak ada jalur live), MC $100K-$500K pullback 25-60% support, TP+30/SL-15/time24j, biaya 1%, size $${cfg.size_usd}, maks ${cfg.max_positions} posisi, sumber ${ds.kind}, poll ${cfg.poll_minutes} menit`);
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
      for (const info of eng.state.watchlist) {
        try {
          const rows = await ds.candles(info.pool);
          if (rows.length) {
            // Skala MC diperbarui dari harga candle terakhir vs FDV discovery.
            info.scale = info.fdv / rows[rows.length - 1][4];
            for (const [kind, v] of eng.processPool(info, rows)) {
              console.log(`[midcap] ${kind} ${v.name} ${v.decision || v.exitReason || ''} MC $${v.mc || '-'}`);
            }
          }
        } catch (e) {
          if (e.status === 429) { console.log('[midcap] 429, siklus berhenti, lanjut poll berikut'); break; }
        }
      }
      eng.state.cycles++; eng.state.lastCycleAt = Date.now(); eng.save();
      const s = eng.stats();
      console.log(`[midcap] siklus ${eng.state.cycles}: saldo paper $${s.balanceUsd} PnL $${s.pnlUsd} trade ${s.trades} terbuka ${s.open} sinyal ${s.signals}`);
    } catch (e) { console.error('[midcap] siklus error:', e.message); }
    running = false;
  }
  await cycle();
  setInterval(cycle, cfg.poll_minutes * 60000);
}

const arg = process.argv[2];
if (arg === '--demo') demo();
else if (arg === '--smoke') smoke().catch(e => { console.error('[midcap] smoke gagal:', e.message); process.exit(1); });
else main().catch(e => { console.error('[midcap] fatal:', e); process.exit(1); });
