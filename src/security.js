// Filter keamanan token mid-cap — RATA-RATA, jangan ketat (user
// 2026-12-13: "saring sampah ambil berlian" + "filter rata-rata saja
// jangan ketat"). Contoh clean user: dev hold rendah, insiders 0%
// (sudah buang barang), fees paid lumayan (jangan MC besar fee
// kecil), sniped 45% terlalu tinggi -> tunggu turun under 20-30%.
//
// Sumber gratis: RugCheck publik tanpa key (dev/creator balance,
// insiderNetworks, topHolders, mint/freeze authority, rugged,
// score). Dua metrik GMGN tidak tersedia gratis, dipakai proksi
// jujur dan dilabeli proxy di semua output:
// - sniped%: RugCheck tidak punya field sniped. Proksi = top10
//   holder ex-pool/known (konsentrasi yang masih dipegang wallet
//   terbesar; sniped yang masih hold masuk di sini). Bukan angka
//   GMGN. Bila report suatu saat memuat field sniped eksplisit,
//   field itu yang dipakai.
// - fees paid: lifetime fees GMGN tidak tersedia. Proksi = volume
//   candle teramati (jendela ~50 jam) x tarif fee DEX ~0,25%,
//   dibandingkan ke MC (feeMcRatio). Lower bound, bukan lifetime.
//   Ambang sengaja rendah (rata-rata) karena jendela pendek.
//
// Unverified: report RugCheck tidak tersedia / dev / insider /
// sniped tidak terukur = ditolak (tidak bisa membuktikan clean).
// Field minor hilang (score/holders/largest) hanya peringatan,
// tidak menolak — filter rata-rata, bukan ketat.

export const SECURITY_DEFAULTS = {
  maxDevPct: 3,          // dev rendah (contoh clean ~0%, toleransi rata-rata)
  maxInsiderPct: 5,      // target insiders 0%, toleransi kecil
  maxSnipedPct: 30,      // sniped harus < 30% (user: under 20-30%)
  minFeeMcRatio: 0.0003, // fee proxy >= 0,03% MC (jendela ~50j, lower bound)
  feeRate: 0.0025,       // tarif fee DEX aproksimasi 0,25% volume
  minHolders: 50,        // peringatan saja bila di bawah / tidak terindeks
  maxLargestPct: 15,     // holder terbesar rata-rata
  maxScoreNormalised: 70, // RugCheck score (0-100, makin tinggi makin berisiko)
  cacheMinutes: 60,
};

export function securityCfg(cfg = {}) {
  return {
    maxDevPct: cfg.security_max_dev_pct ?? SECURITY_DEFAULTS.maxDevPct,
    maxInsiderPct: cfg.security_max_insider_pct ?? SECURITY_DEFAULTS.maxInsiderPct,
    maxSnipedPct: cfg.security_max_sniped_pct ?? SECURITY_DEFAULTS.maxSnipedPct,
    minFeeMcRatio: cfg.security_min_fee_mc_ratio ?? SECURITY_DEFAULTS.minFeeMcRatio,
    feeRate: cfg.security_fee_rate ?? SECURITY_DEFAULTS.feeRate,
    minHolders: cfg.security_min_holders ?? SECURITY_DEFAULTS.minHolders,
    maxLargestPct: cfg.security_max_largest_pct ?? SECURITY_DEFAULTS.maxLargestPct,
    maxScoreNormalised: cfg.security_max_score ?? SECURITY_DEFAULTS.maxScoreNormalised,
    cacheMinutes: cfg.security_cache_minutes ?? SECURITY_DEFAULTS.cacheMinutes,
  };
}

function explicitSniped(report) {
  for (const k of ['snipedPct', 'sniped_pct', 'sniperPct', 'snipersPct', 'sniped']) {
    const v = Number(report?.[k]);
    if (Number.isFinite(v)) return v;
  }
  return null;
}

export function summarizeRugCheck(report) {
  if (!report || typeof report !== 'object') return null;
  const known = report.knownAccounts || {};
  const isKnown = h => !!(known[h.owner] || known[h.address]);
  const holdersRaw = (report.topHolders || []).filter(h => !isKnown(h));
  const holders = holdersRaw.filter(h => Number.isFinite(h.pct))
    .sort((a, b) => b.pct - a.pct);
  const need = Math.min(10, report.totalHolders || 0);
  const coverageOk = holders.length >= need && holders.length === holdersRaw.length && holders.length > 0;
  const top10Pct = coverageOk ? holders.slice(0, 10).reduce((a, h) => a + h.pct, 0) : null;
  const supply = report.token?.supply;
  const devPct = supply && report.creatorBalance != null
    ? 100 * report.creatorBalance / supply : null;
  const insiderPct = Array.isArray(report.insiderNetworks)
    ? report.insiderNetworks.reduce((a, n) => a + (n.tokenAmountPct || 0), 0)
    : null; // field hilang = tidak diketahui, bukan 0
  const sniped = explicitSniped(report);
  return {
    source: 'rugcheck-public',
    mint: report.mint || null,
    totalHolders: report.totalHolders ?? null,
    top10Pct: top10Pct == null ? null : +top10Pct.toFixed(2),
    largestPct: holders.length ? +holders[0].pct.toFixed(2) : null,
    holderCoverage: holders.length,
    creator: report.creator || null,
    devPct: devPct == null ? null : +devPct.toFixed(3),
    insiderPct: insiderPct == null ? null : +insiderPct.toFixed(2),
    insiderClusters: Array.isArray(report.insiderNetworks) ? report.insiderNetworks.length : null,
    // Proksi sniped = top10 ex-pool bila field eksplisit tidak ada.
    snipedPct: sniped != null ? +sniped.toFixed(2)
      : (top10Pct == null ? null : +top10Pct.toFixed(2)),
    snipedSource: sniped != null ? 'rugcheck-field' : 'proxy_top10_ex_pool_bukan_gmgn',
    // Authority bisa di top-level atau di report.token; undefined =
    // tidak diketahui, null = renounced, string = aktif.
    mintAuthority: report.mintAuthority !== undefined ? report.mintAuthority : report.token?.mintAuthority,
    freezeAuthority: report.freezeAuthority !== undefined ? report.freezeAuthority : report.token?.freezeAuthority,
    rugged: report.rugged === undefined ? undefined : !!report.rugged,
    scoreNormalised: report.score_normalised ?? null,
    risks: Array.isArray(report.risks)
      ? report.risks.map(r => `${r.name || '?'}[${r.level || '?'}]`).slice(0, 8) : [],
  };
}

// ctx: {mcUsd, volumeUsd} volume = jumlah volume candle teramati.
export function evaluateSecurity(metrics, ctx = {}, cfg = {}) {
  const f = { ...SECURITY_DEFAULTS, ...cfg };
  const reasons = [], unverified = [], warnings = [];
  const estFeeUsd = Number.isFinite(ctx.volumeUsd) ? ctx.volumeUsd * f.feeRate : null;
  const feeMcRatio = estFeeUsd != null && ctx.mcUsd > 0 ? estFeeUsd / ctx.mcUsd : null;
  const m = {
    ...(metrics || {}),
    estFeeUsd: estFeeUsd == null ? null : +estFeeUsd.toFixed(2),
    feeMcRatio: feeMcRatio == null ? null : +feeMcRatio.toFixed(6),
    feeSource: 'proxy_volume_candle_x_tarif_dex_bukan_lifetime_gmgn',
    volumeUsdWindow: Number.isFinite(ctx.volumeUsd) ? Math.round(ctx.volumeUsd) : null,
  };
  if (!metrics) {
    unverified.push('rugcheck_tidak_tersedia');
  } else {
    if (metrics.rugged === undefined) warnings.push('rugged_belum_terindeks');
    else if (metrics.rugged) reasons.push('rugged');
    if (metrics.mintAuthority === undefined || metrics.freezeAuthority === undefined)
      unverified.push('authority_belum_terindeks');
    else if (metrics.mintAuthority || metrics.freezeAuthority)
      reasons.push('mint/freeze_authority_aktif');
    if (!Number.isFinite(metrics.devPct)) unverified.push('dev_belum_terindeks');
    else if (metrics.devPct > f.maxDevPct) reasons.push(`dev_${metrics.devPct}%>${f.maxDevPct}%`);
    if (!Number.isFinite(metrics.insiderPct)) unverified.push('insider_belum_terindeks');
    else if (metrics.insiderPct > f.maxInsiderPct) reasons.push(`insider_${metrics.insiderPct}%>${f.maxInsiderPct}%`);
    if (!Number.isFinite(metrics.snipedPct)) unverified.push('sniped_belum_terindeks');
    else if (metrics.snipedPct >= f.maxSnipedPct) reasons.push(`sniped_proxy_${metrics.snipedPct}%>=${f.maxSnipedPct}%`);
    // Minor: peringatan / rata-rata, bukan penolak keras sendirian
    // kecuali konsentrasi ekstrem.
    if (!Number.isFinite(metrics.totalHolders)) warnings.push('holders_belum_terindeks');
    else if (metrics.totalHolders < f.minHolders) warnings.push(`holders_${metrics.totalHolders}<${f.minHolders}`);
    if (Number.isFinite(metrics.largestPct) && metrics.largestPct > f.maxLargestPct)
      reasons.push(`largest_${metrics.largestPct}%>${f.maxLargestPct}%`);
    if (!Number.isFinite(metrics.scoreNormalised)) warnings.push('score_belum_terindeks');
    else if (metrics.scoreNormalised > f.maxScoreNormalised)
      reasons.push(`score_${metrics.scoreNormalised}>${f.maxScoreNormalised}`);
  }
  if (!Number.isFinite(feeMcRatio)) unverified.push('fee_proxy_tidak_terukur');
  else if (feeMcRatio < f.minFeeMcRatio)
    reasons.push(`fee_mc_ratio_${feeMcRatio.toFixed(5)}<${f.minFeeMcRatio}`);
  return {
    pass: reasons.length === 0 && unverified.length === 0,
    reasons, unverified, warnings, metrics: m,
    thresholds: {
      maxDevPct: f.maxDevPct, maxInsiderPct: f.maxInsiderPct,
      maxSnipedPct: f.maxSnipedPct, minFeeMcRatio: f.minFeeMcRatio,
      maxScoreNormalised: f.maxScoreNormalised,
    },
  };
}

export async function fetchRugCheck(mint, fetchFn = fetch, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs); timer.unref?.();
  try {
    const r = await fetchFn(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`, {
      headers: { accept: 'application/json' }, signal: ctrl.signal, redirect: 'error',
    });
    if (!r.ok) { const e = new Error(`rugcheck http ${r.status}`); e.status = r.status; throw e; }
    return summarizeRugCheck(await r.json());
  } finally { clearTimeout(timer); }
}

// Hanya kandidat sinyal yang dicek (bukan 60 watchlist tiap siklus),
// cache per mint supaya RugCheck tidak dihajar.
export class SecurityChecker {
  constructor(cfg = {}, { fetchFn = fetch, resolveMint = null } = {}) {
    this.f = securityCfg(cfg);
    this.fetchFn = fetchFn;
    this.resolveMint = resolveMint;
    this.cache = new Map();
    this.calls = 0; this.errors = 0; this.cacheHits = 0; this.lastError = null;
  }
  async check(info, ctx = {}) {
    let mint = info?.mint || null;
    if (!mint && this.resolveMint) {
      try { mint = await this.resolveMint(info); if (mint) info.mint = mint; }
      catch (e) { this.errors++; this.lastError = String(e.message || e); }
    }
    if (!mint) {
      return evaluateSecurity(null, ctx, this.f);
    }
    const hit = this.cache.get(mint);
    if (hit && Date.now() - hit.at < this.f.cacheMinutes * 60000) {
      this.cacheHits++;
      // Fee ratio tergantung MC/volume sinyal ini: nilai ulang dari
      // metrik RugCheck cache, bukan hasil lama mentah.
      return evaluateSecurity(hit.metrics, ctx, this.f);
    }
    try {
      this.calls++;
      const metrics = await fetchRugCheck(mint, this.fetchFn);
      if (metrics) this.cache.set(mint, { at: Date.now(), metrics });
      return evaluateSecurity(metrics, ctx, this.f);
    } catch (e) {
      this.errors++; this.lastError = String(e.message || e);
      // Cache kegagalan singkat (5 menit) supaya kandidat berulang
      // tidak menghajar RugCheck yang sedang down.
      this.cache.set(mint, { at: Date.now() - (this.f.cacheMinutes - 5) * 60000, metrics: null });
      return evaluateSecurity(null, ctx, this.f);
    }
  }
  stats() {
    return { calls: this.calls, errors: this.errors, cacheHits: this.cacheHits, lastError: this.lastError };
  }
}
