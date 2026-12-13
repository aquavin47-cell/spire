# midcap — bot paper pullback mid-cap

Bot **paper terpisah** dari nixon. Tidak ada wallet, tidak ada jalur live,
tidak ada private key. Aturan persis backtest v2
(`midcap_pullback_backtest_v2`, n=205, expectancy +3,41%/trade, WR 45,4%,
train +2,84% / test +4,26% — survivorship bias ada, belum bukti live).

## Aturan (tidak diubah dari backtest)

- Universe: pool Solana trending + PumpSwap/Raydium, FDV $80K–$700K,
  volume 24j ≥ $15K, watchlist maks 60 pool.
- Entry (candle 15m tertutup): MC $100K–$500K, pullback 25–60% dari high
  24 jam, support disentuh ≥2x dalam 12 jam (tol 3%, pantulan ≥8%),
  candle hijau, low menyentuh support+3%, close di support −3%..+5%.
- Exit: TP +30% / SL −15% (SL dicek dulu bila dua-duanya kena di candle
  yang sama) / time-stop 24 jam. Biaya model round-trip 1%.
- Cooldown 24 jam per pool sesudah entry.
- Paper: modal acuan $1.000, size $100/trade, maks 5 posisi bersamaan
  (batas risiko asisten; backtest tidak membatasi posisi bersamaan).

## Data

Default GeckoTerminal publik (gratis, tanpa key), poll 15 menit,
discovery 30 menit, request diserialkan jeda 3 detik + retry backoff 429, 429 = berhenti
siklus itu. `DATA_SOURCE=coingecko` + `COINGECKO_API_KEY` di `.env`
opsional tapi polling membakar kredit Demo — tidak disarankan.

## Jalan di VPS

```
cd ~ && git clone https://github.com/aquavin47-cell/midcap.git
```
```
cd ~/midcap && npm test
```
```
pm2 start src/index.js --name midcap -- --midcap
```

Mini App gelap elegan ala TradeXpro: `http://<IP-VPS>:8789/` (sidebar,
kartu saldo/PnL/cash/open, tabel watchlist + recent orders; detail dilipat). State persisten di `data/state.json`,
log di `data/midcap.jsonl`. Kill switch entry: file `data/KILL` atau
`MIDCAP_KILL_SWITCH=1` (posisi terbuka tetap dievaluasi exit).
Stop hanya bot ini: `pkill -f "src/index.js --midcap"` atau `pm2 stop midcap`.

## Nilai hasil

Target ≥100 trade paper sebelum dinilai ulang. Expectancy >+1% sesudah
biaya, bertahan tanpa 3 trade terbaik, lintas sesi beda jam. Di bawah itu
tetap paper. Jangan ubah TP/SL dari hasil paper awal (overfit).
