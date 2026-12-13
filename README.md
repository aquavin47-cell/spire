# midcap — bot paper pullback mid-cap

Bot **paper terpisah** dari nixon. Tidak ada wallet, tidak ada jalur live,
tidak ada private key. Aturan pullback persis backtest v2 + filter
keamanan token rata-rata (di bawah; populasi sinyal berubah dari
backtest, hasil paper tidak sebanding langsung dengan +3,41%).
(`midcap_pullback_backtest_v2`, n=205, expectancy +3,41%/trade, WR 45,4%,
train +2,84% / test +4,26% — survivorship bias ada, belum bukti live).

## Aturan (tidak diubah dari backtest)

- Universe: pool Solana trending + PumpSwap/Raydium, FDV $80K–$700K,
  volume 24j ≥ $15K, watchlist maks 120 pool (dedupe per base token).
- Entry (candle 15m tertutup): MC $100K–$500K, pullback 25–60% dari high
  24 jam, support disentuh ≥2x dalam 12 jam (tol 3%, pantulan ≥8%),
  candle hijau, low menyentuh support+3%, close di support −3%..+5%.
- Exit: TP +30% / SL −15% (SL dicek dulu bila dua-duanya kena di candle
  yang sama) / time-stop 24 jam. Biaya model round-trip 1%.
- Cooldown 24 jam per pool sesudah entry.

## Filter keamanan (rata-rata, jangan ketat)

Saring sampah ambil berlian, contoh clean user: dev hold rendah,
insiders 0% (sudah buang barang), fees paid lumayan (jangan MC
besar fee kecil), sniped tinggi (45%) tunggu turun under 20-30%.
Dicek hanya pada kandidat sinyal via RugCheck publik tanpa key
(cache 60 menit/mint), bukan 120 watchlist tiap siklus:

- Dev (creator balance) ≤ 3% supply.
- Insiders (insiderNetworks RugCheck) ≤ 5% — target 0%, toleransi
  rata-rata.
- Sniped < 30%. RugCheck tidak punya field sniped GMGN: proksi
  jujur = top10 holder ex-pool/known (dilabeli `sniped_proxy`,
  bukan angka GMGN).
- Fee/MC proxy ≥ 0,0003 (0,03%): volume candle teramati ~50 jam
  x tarif fee DEX ~0,25% / MC. Lower bound jendela pendek, bukan
  lifetime fees paid GMGN; ambang sengaja rendah.
- RugCheck: tidak rugged, mint/freeze authority renounced,
  score ≤ 70, holder terbesar ≤ 15%. Holders <50 / score hilang
  hanya peringatan.
- Report RugCheck tidak tersedia / dev-insider-sniped tidak
  terukur = ditolak `ditolak_filter_unverified`; gagal ambang =
  `ditolak_filter_keamanan`. Sinyal tertolak tetap tercatat
  beserta metriknya di log/Mini App supaya biaya saringan terukur.
- Ambang di `config.json` (`security_*`).
- Paper: modal acuan $1.000, size $100/trade, maks 5 posisi bersamaan
  (batas risiko asisten; backtest tidak membatasi posisi bersamaan).

## Data

Default GeckoTerminal publik (gratis, tanpa key), batas publik
~30 req/menit dimaksimalkan dengan pacing start-to-start maks
28 req/menit (margin aman) + 6 request paralel supaya latensi tidak
membuang budget. Siklus 5 menit: sweep candle 120 pool pada
28 req/menit ~4,3 menit + jeda 30 detik antar sweep, jadi tiap pool
dicek tiap ~4,8 menit (dulu 60 pool tiap 15 menit). Discovery sejam
sekali (trending 5 halaman + PumpSwap/Raydium 10 halaman/DEX =
25 request); sweep yang berbarengan discovery ~5,7 menit. Posisi
terbuka dicek duluan tiap sweep. Kena 429 = jeda global 60 detik
(hormati Retry-After) lalu retry; gagal terus = berhenti sweep itu.
Catatan jujur: candle sinyal tetap 15m tertutup — sweep lebih cepat
menangkap candle close/exit TP-SL lebih awal dan watchlist lebih
lebar menambah peluang sinyal, tapi tidak menciptakan sinyal baru
per pool di antara candle. `DATA_SOURCE=coingecko` + `COINGECKO_API_KEY` di `.env`
opsional tapi polling membakar kredit Demo — tidak disarankan.

## Jalan di VPS

```
cd ~ && git clone https://github.com/aquavin47-cell/spire.git
```
```
cd ~/spire && npm test
```
```
pm2 start src/index.js --name midcap -- --midcap
```
Update sesudahnya:
```
cd ~/spire && git pull
```
```
pm2 restart midcap --update-env
```

Mini App gelap elegan ala TradeXpro: `http://<IP-VPS>:8789/` (sidebar,
kartu saldo/PnL/cash/open, tabel watchlist + recent orders; detail dilipat).
Sub-baris tiap order: waktu open/close, MC open→sekarang/close,
pullback % dari high 24j (MC), support (MC) + jumlah sentuhan, target
TP/SL dalam MC, unrealized/gross/net %, PnL $, size, hold, alasan exit,
dan metrik keamanan (dev/insider/sniped proxy/fee-MC). State persisten di `data/state.json`,
log di `data/midcap.jsonl`. Kill switch entry: file `data/KILL` atau
`MIDCAP_KILL_SWITCH=1` (posisi terbuka tetap dievaluasi exit).
Stop hanya bot ini: `pkill -f "src/index.js --midcap"` atau `pm2 stop midcap`.

## Nilai hasil

Target ≥100 trade paper sebelum dinilai ulang. Expectancy >+1% sesudah
biaya, bertahan tanpa 3 trade terbaik, lintas sesi beda jam. Di bawah itu
tetap paper. Jangan ubah TP/SL dari hasil paper awal (overfit).
