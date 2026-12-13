// Aturan persis backtest v2 (midcap_pullback_backtest_v2.py, n=205).
// Candle 15m: [tsDetik, open, high, low, close, volumeUsd], urut naik.
export const RULES = {
  mcMin: 100000, mcMax: 500000,
  pullbackMin: 0.25, pullbackMax: 0.60,
  tp: 0.30, sl: -0.15, timeStopCandles: 96, // 24 jam
  costPct: 1, cooldownSec: 24 * 3600,
};

// Port persis find_support() backtest: swing low 12 jam (48 candle) sebelum
// candle sinyal, disentuh >=2x (tol 3%, gap >=2 candle), pantulan >=8%.
export function findSupport(l, h, i) {
  const lows = [];
  for (let j = Math.max(2, i - 48); j < i - 1; j++) {
    const win = l.slice(j - 2, j + 3);
    if (l[j] <= Math.min(...win)) lows.push([l[j], j]);
  }
  let best = null;
  for (const [lvl] of lows) {
    const touches = [];
    for (const [lj, j] of lows) {
      if (Math.abs(lj / lvl - 1) <= 0.03 && (!touches.length || j - touches[touches.length - 1] >= 2)) touches.push(j);
    }
    if (touches.length >= 2) {
      const bounce = Math.max(...h.slice(touches[0], i));
      if (bounce >= lvl * 1.08 && (!best || touches.length > best.touches)) best = { level: lvl, touches: touches.length };
    }
  }
  return best;
}

// Evaluasi satu candle tertutup indeks i. scale = fdvUsd / hargaTerakhir
// (supply diasumsikan konstan, sama seperti backtest).
export function evaluateSignal(rows, i, scale, cfg = RULES) {
  if (i < 96 || !rows[i] || !(scale > 0)) return null;
  const [, o, , low, c] = rows[i];
  if (!(c > 0)) return null;
  const mc = c * scale;
  if (mc < cfg.mcMin || mc > cfg.mcMax) return null;
  const high24 = Math.max(...rows.slice(i - 96, i).map(r => r[2]));
  if (!(high24 > 0)) return null;
  const depth = 1 - c / high24;
  if (depth < cfg.pullbackMin || depth > cfg.pullbackMax) return null;
  const l = rows.map(r => r[3]), h = rows.map(r => r[2]);
  const sup = findSupport(l, h, i);
  if (!sup) return null;
  if (!(c > o && low <= sup.level * 1.03 && c >= sup.level * 0.97 && c <= sup.level * 1.05)) return null;
  return { ts: rows[i][0], entryPrice: c, mc, depth, support: sup.level, touches: sup.touches, high24 };
}

// Exit persis simulate() backtest: candle sesudah entry, SL dicek sebelum TP
// bila dua-duanya kena di candle yang sama, time-stop 96 candle di close.
export function checkExit(rows, entryTs, entryPrice, cfg = RULES) {
  const after = rows.filter(r => r[0] > entryTs);
  for (let k = 0; k < Math.min(after.length, cfg.timeStopCandles); k++) {
    const [, , hi, lo] = after[k];
    if (lo <= entryPrice * (1 + cfg.sl)) return { reason: 'sl', ts: after[k][0], exitPrice: entryPrice * (1 + cfg.sl), grossPct: cfg.sl * 100, netPct: cfg.sl * 100 - cfg.costPct, holdCandles: k + 1 };
    if (hi >= entryPrice * (1 + cfg.tp)) return { reason: 'tp', ts: after[k][0], exitPrice: entryPrice * (1 + cfg.tp), grossPct: cfg.tp * 100, netPct: cfg.tp * 100 - cfg.costPct, holdCandles: k + 1 };
  }
  if (after.length >= cfg.timeStopCandles) {
    const r = after[cfg.timeStopCandles - 1];
    const grossPct = (r[4] / entryPrice - 1) * 100;
    return { reason: 'time', ts: r[0], exitPrice: r[4], grossPct, netPct: grossPct - cfg.costPct, holdCandles: cfg.timeStopCandles };
  }
  return null;
}
