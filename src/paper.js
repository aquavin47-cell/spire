import fs from 'node:fs';
import path from 'node:path';
import { evaluateSignal, checkExit, RULES } from './strategy.js';

// Mesin paper: tidak ada wallet, tidak ada jalur live sama sekali.
export class PaperEngine {
  constructor(cfg, dataDir) {
    this.cfg = cfg; this.dataDir = dataDir;
    this.statePath = path.join(dataDir, 'state.json');
    this.logPath = path.join(dataDir, 'midcap.jsonl');
    this.state = this._load();
  }
  _load() {
    try {
      const s = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
      if (s && Array.isArray(s.open) && Array.isArray(s.closed)) return s;
    } catch {}
    return { startedAt: Date.now(), open: [], closed: [], signals: [], lastEntryAt: {}, lastEvaluated: {}, watchlist: [], cycles: 0, lastCycleAt: null, lastDiscoveryAt: null };
  }
  save() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = this.statePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    fs.renameSync(tmp, this.statePath);
  }
  log(event, obj = {}) {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.appendFileSync(this.logPath, JSON.stringify({ event, at: Date.now(), mode: 'paper', ...obj }) + '\n');
    } catch {}
  }
  killActive() {
    return process.env.MIDCAP_KILL_SWITCH === '1' || fs.existsSync(path.join(this.dataDir, 'KILL'));
  }
  // Detail order untuk Mini App/log: MC open->close diturunkan dari rasio
  // harga (supply diasumsikan konstan, sama seperti skala MC sinyal).
  _closedRecord(pos, ex) {
    const entryMc = pos.entryMc || pos.mc || null;
    const exitMc = entryMc && ex.exitPrice && pos.entryPrice ? Math.round(entryMc * ex.exitPrice / pos.entryPrice) : null;
    return { ...pos, entryMc, exitTs: ex.ts, exitReason: ex.reason,
      exitPrice: ex.exitPrice ?? null, exitMc,
      grossPct: ex.grossPct == null ? null : +ex.grossPct.toFixed(2),
      netPct: +ex.netPct.toFixed(2),
      pnlUsd: +(this.cfg.size_usd * ex.netPct / 100).toFixed(2),
      holdHours: +(ex.holdCandles / 4).toFixed(2) };
  }
  // Proses candle tertutup satu pool: exit posisi terbuka dulu, lalu sinyal.
  // Mode forward (default, paper-forward murni): sinyal HANYA dari candle
  // tertutup terakhir dan hanya bila baru tutup (<=30 menit). Candle historis
  // pool yang baru masuk watchlist / terlewat saat bot mati TIDAK dibuka
  // retroaktif — entry di harga lama + exit dari candle yang sudah diketahui
  // adalah replay backtest, bukan bukti paper, dan akan mengotori sampel
  // validasi. Exit posisi yang dibuka forward tetap catch-up (sah).
  // Mode replay hanya untuk demo/test sintetis.
  // security: hasil evaluateSecurity untuk kandidat sinyal siklus ini
  // (null = belum dicek -> ditolak unverified, exit tetap jalan).
  processPool(info, rows, security = null, opts = {}) {
    const mode = opts.mode || 'forward';
    const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
    const events = [];
    const pos = this.state.open.find(p => p.pool === info.pool);
    if (pos) {
      // MC sekarang untuk detail posisi terbuka (close candle terakhir).
      const lastRow = rows[rows.length - 1];
      if (lastRow && lastRow[0] >= pos.entryTs && pos.entryPrice > 0) {
        const entryMc = pos.entryMc || pos.mc || null;
        pos.entryMc = entryMc;
        pos.currentTs = lastRow[0]; pos.currentPrice = lastRow[4];
        pos.currentMc = entryMc ? Math.round(entryMc * lastRow[4] / pos.entryPrice) : null;
        pos.unrealizedPct = +((lastRow[4] / pos.entryPrice - 1) * 100 - RULES.costPct).toFixed(2);
      }
      const ex = checkExit(rows, pos.entryTs, pos.entryPrice);
      if (ex) {
        this.state.open = this.state.open.filter(p => p !== pos);
        const closed = this._closedRecord(pos, ex);
        this.state.closed.push(closed);
        this.log('order_exit', closed); events.push(['exit', closed]);
      }
    }
    const last = this.state.lastEvaluated[info.pool] || 0;
    for (let i = 96; i < rows.length; i++) {
      if (rows[i][0] <= last) continue;
      this.state.lastEvaluated[info.pool] = rows[i][0];
      if (mode === 'forward') {
        // Hanya candle tertutup terakhir, dan tutupnya <=30 menit lalu
        // (sweep ~5 menit + jeda 429; lebih tua dari itu harga entry
        // close candle sudah tidak bisa diambil).
        if (i < rows.length - 1) continue;
        if (nowSec - (rows[i][0] + 900) > 1800) continue;
      }
      const sig = evaluateSignal(rows, i, info.scale);
      if (!sig) continue;
      const rec = { pool: info.pool, mint: info.mint || null, name: info.name, ...sig, mc: Math.round(sig.mc), depth: +sig.depth.toFixed(3),
        forward: mode === 'forward', signalAgeSec: mode === 'forward' ? nowSec - (sig.ts + 900) : null,
        security: security ? { pass: security.pass, reasons: security.reasons, unverified: security.unverified, warnings: security.warnings, metrics: security.metrics } : null };
      const cooldownUntil = (this.state.lastEntryAt[info.pool] || 0) + RULES.cooldownSec;
      let decision = 'order';
      if (!security) decision = 'ditolak_filter_unverified';
      else if (!security.pass) decision = 'ditolak_filter_keamanan';
      else if (this.state.open.some(p => p.pool === info.pool)) decision = 'ditolak_posisi_terbuka';
      else if (sig.ts < cooldownUntil) decision = 'ditolak_cooldown_24j';
      else if (this.killActive()) decision = 'ditolak_kill_switch';
      else if (this.state.open.length >= this.cfg.max_positions) decision = 'ditolak_maks_posisi';
      rec.decision = decision;
      this.state.signals.push(rec);
      if (this.state.signals.length > 500) this.state.signals = this.state.signals.slice(-500);
      this.log('signal', rec); events.push(['signal', rec]);
      if (decision === 'order') {
        const scale = sig.entryPrice > 0 ? sig.mc / sig.entryPrice : 0;
        const p = { pool: info.pool, mint: info.mint || null, name: info.name, entryTs: sig.ts, entryPrice: sig.entryPrice,
          mc: rec.mc, entryMc: rec.mc, depth: rec.depth, pullbackPct: +(rec.depth * 100).toFixed(1),
          high24: sig.high24, high24Mc: scale ? Math.round(sig.high24 * scale) : null,
          support: sig.support, supportMc: scale ? Math.round(sig.support * scale) : null, touches: sig.touches,
          tpMc: Math.round(rec.mc * (1 + RULES.tp)), slMc: Math.round(rec.mc * (1 + RULES.sl)),
          currentTs: sig.ts, currentPrice: sig.entryPrice, currentMc: rec.mc, unrealizedPct: -RULES.costPct,
          sizeUsd: this.cfg.size_usd, security: rec.security };
        this.state.open.push(p);
        this.state.lastEntryAt[info.pool] = sig.ts;
        this.log('order_open', p); events.push(['open', p]);
        // Posisi baru bisa langsung kena exit di candle catch-up berikutnya.
        const ex = checkExit(rows, p.entryTs, p.entryPrice);
        if (ex) {
          this.state.open = this.state.open.filter(x => x !== p);
          const closed = this._closedRecord(p, ex);
          this.state.closed.push(closed);
          this.log('order_exit', closed); events.push(['exit', closed]);
        }
      }
    }
    return events;
  }
  stats() {
    const c = this.state.closed, nets = c.map(x => x.netPct);
    const wins = nets.filter(x => x > 0);
    const pnl = c.reduce((s, x) => s + x.pnlUsd, 0);
    return {
      balanceUsd: +(this.cfg.paper_balance_usd + pnl).toFixed(2),
      pnlUsd: +pnl.toFixed(2), trades: c.length, open: this.state.open.length,
      wr: c.length ? +(wins.length / c.length * 100).toFixed(1) : null,
      expectancyPct: c.length ? +(nets.reduce((a, b) => a + b, 0) / c.length).toFixed(2) : null,
      signals: this.state.signals.length,
      orders: this.state.signals.filter(s => s.decision === 'order').length,
      securityRejected: this.state.signals.filter(s => String(s.decision).startsWith('ditolak_filter')).length,
    };
  }
  publicState(dataStats = {}) {
    const s = this.state;
    return {
      mode: 'paper', startedAt: s.startedAt, cycles: s.cycles,
      lastCycleAt: s.lastCycleAt, lastDiscoveryAt: s.lastDiscoveryAt,
      watchlist: s.watchlist.length, kill: this.killActive(),
      watch: s.watchlist.slice(0, 150).map(w => ({ name: w.name, fdv: Math.round(w.fdv || 0), vol24: Math.round(w.vol24 || 0), dex: w.dex || '-' })),
      stats: this.stats(), data: dataStats,
      open: s.open, closed: s.closed.slice(-20).reverse(),
      signals: s.signals.slice(-20).reverse(),
      rules: 'MC $100K-$500K · pullback 25-60% high 24j · support ≥2x/12j + candle hijau · filter keamanan rata-rata: dev ≤3% · insiders ≤5% (target 0) · sniped proxy <30% · fee/MC proxy ≥0,03% · RugCheck score ≤70, tidak rugged, mint/freeze renounced · TP +30% / SL -15% / time 24j · biaya 1% · cooldown 24j',
    };
  }
}
