import http from 'node:http';

// Mini App gelap elegan ala TradeXpro: sidebar, kartu KPI, tabel watchlist
// + recent orders. Simpel: angka utama dulu, detail dilipat.
export function renderMiniApp() {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>MIDCAP — Paper</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;color:#e8ecf4;background:#07090d}
a{color:inherit;text-decoration:none}
.side{position:fixed;inset:0 auto 0 0;width:212px;padding:22px 16px;background:#0b0e14;border-right:1px solid #1b2130;display:flex;flex-direction:column;gap:6px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:19px;margin-bottom:22px}
.dot{width:26px;height:26px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#8ab4ff,#2f6bff 60%,#123a9e);box-shadow:0 0 0 4px #10182b}
.nav{padding:10px 12px;border-radius:10px;color:#9aa6bd;font-size:14px;cursor:pointer;background:none;border:0;text-align:left;font:inherit;width:100%}
.nav.on{background:#141b2a;color:#fff}
.mnav{display:none;gap:8px;overflow-x:auto;padding:12px 0 2px;scrollbar-width:none}
.mnav button{flex:0 0 auto;padding:9px 16px;border-radius:999px;border:1px solid #1e2638;background:#0e121c;color:#9aa6bd;font:inherit;font-size:14px;cursor:pointer}
.mnav button.on{background:#2f6bff;border-color:#2f6bff;color:#fff;font-weight:700}
.view{display:none}.view.on{display:block}
.ord{padding:14px 0;border-bottom:1px solid #161d2c}.ord:last-child{border-bottom:0}
.ord .sub{color:#8b97ad;font-size:13px;line-height:1.7;margin-top:6px}
.side .foot{margin-top:auto;color:#5f6b82;font-size:12px;line-height:1.6}
main{margin-left:212px;padding:20px 22px 44px;max-width:1180px}
.top{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.search{flex:1;min-width:200px;max-width:420px;background:#0e121c;border:1px solid #1e2638;border-radius:999px;padding:10px 16px;color:#e8ecf4;outline:none}
.badge{padding:8px 14px;border-radius:999px;background:#2a2110;color:#ffd166;border:1px solid #57451a;font-size:12px;font-weight:800;letter-spacing:.06em}
.feed{color:#8b97ad;font-size:13px}.feed b{color:#2ee6a8}
.ticker{display:flex;gap:10px;overflow-x:auto;padding:16px 0 4px;scrollbar-width:none}
.chip{flex:0 0 auto;background:#0e121c;border:1px solid #1e2638;border-radius:999px;padding:8px 14px;font-size:13px;color:#c6d0e2}
.chip b{color:#fff}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:16px 0}
.card{background:linear-gradient(180deg,#101623,#0c1019);border:1px solid #1e2638;border-radius:18px;padding:18px}
.card.hl{border-color:#2f6bff;box-shadow:0 0 0 1px #2f6bff inset}
.k{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#8b97ad;font-weight:700}
.v{font-size:30px;font-weight:800;margin-top:8px}
.s{color:#8b97ad;font-size:13px;margin-top:6px;line-height:1.5}
.pill{display:inline-block;margin-top:8px;padding:3px 9px;border-radius:6px;font-size:12px;font-weight:700;background:#0d2b21;color:#2ee6a8}
.pill.red{background:#33161a;color:#ff7a7a}
.pos{color:#2ee6a8}.neg{color:#ff7a7a}
.cols{display:grid;grid-template-columns:1.25fr 1fr;gap:14px}
h2{font-size:16px;letter-spacing:.04em;margin:2px 0 12px}
table{width:100%;border-collapse:collapse;font-size:14px}
th{text-align:left;color:#74819a;font-size:11px;letter-spacing:.12em;text-transform:uppercase;padding:8px 6px;border-bottom:1px solid #1e2638}
td{padding:11px 6px;border-bottom:1px solid #161d2c;vertical-align:top}
tr:last-child td{border-bottom:0}
.name{font-weight:700;word-break:break-all}.mut{color:#74819a;font-size:12px}
.tag{padding:3px 9px;border-radius:6px;font-size:11px;font-weight:800;background:#0d2b21;color:#2ee6a8}
.tag.sell{background:#33161a;color:#ff7a7a}.tag.open{background:#14264d;color:#8ab4ff}
details{margin-top:14px}summary{cursor:pointer;font-weight:800;color:#c6d0e2}
.note{margin-top:16px;padding:15px;border:1px solid #57451a;background:#1c1608;border-radius:16px;color:#e8cf9a;line-height:1.6;font-size:14px}
@media(max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.cols{grid-template-columns:1fr}}
@media(max-width:900px){.side{display:none}main{margin-left:0}.mnav{display:flex}}
@media(max-width:680px){main{padding:16px 14px 40px}.v{font-size:24px}.grid{grid-template-columns:repeat(2,1fr)}}
</style></head><body>
<aside class="side"><div class="logo"><span class="dot"></span>Midcap</div>
<button class="nav on" data-view="dashboard">▦ Dashboard</button><button class="nav" data-view="watchlist">◈ Watchlist</button><button class="nav" data-view="orders">▤ Orders</button><button class="nav" data-view="sinyal">◐ Sinyal</button>
<div class="foot" id="rules"></div></aside>
<main>
<div class="top"><input class="search" id="q" placeholder="⌕  Cari token watchlist…">
<span class="feed" id="feed"></span><span class="badge">PAPER TRADING — bukan live</span></div>
<nav class="mnav"><button class="on" data-view="dashboard">Dashboard</button><button data-view="watchlist">Watchlist</button><button data-view="orders">Orders</button><button data-view="sinyal">Sinyal</button></nav>
<div class="view on" id="view-dashboard">
<div class="ticker" id="ticker"></div>
<section class="grid" id="kpis"></section>
<div class="cols">
<section class="card"><h2>MY WATCH LIST</h2><div id="watch"></div></section>
<section class="card"><h2>RECENT ORDERS</h2><div id="orders"></div><div class="s">Detail lengkap di menu Orders.</div></section>
</div></div>
<div class="view" id="view-watchlist"><section class="card" style="margin-top:16px"><h2>WATCHLIST</h2><div id="watchFull"></div></section></div>
<div class="view" id="view-orders"><section class="card" style="margin-top:16px"><h2>ORDERS — detail lengkap</h2><div id="ordersFull"></div></section></div>
<div class="view" id="view-sinyal"><section class="card" style="margin-top:16px"><h2>SINYAL &amp; DATA</h2><div id="detail"></div></section></div>
<div class="note">Backtest v2: expectancy +3,41%/trade, n=205, WR 45,4% — survivorship bias ada, belum bukti live, bukan janji profit. Paper ini menguji aturan pullback yang sama + filter keamanan rata-rata (dev ≤3%, insiders ≤5%, sniped proxy <30%, fee/MC proxy, RugCheck) — populasi sinyal berubah dari backtest, hasil tidak sebanding langsung.</div>
</main><script>
const $=id=>document.getElementById(id);
const usd=n=>'$'+Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
const big=n=>'$'+Number(n).toLocaleString('en-US',{maximumFractionDigits:0});
const cls=n=>n>0?'pos':n<0?'neg':'';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=ts=>new Date(ts*1000).toLocaleString('id-ID',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
let WATCH=[];
function renderWatch(){
 const q=($('q').value||'').toLowerCase();
 const rows=WATCH.filter(w=>w.name.toLowerCase().includes(q));
 const tbl=list=>list.length?'<table><tr><th>Token</th><th>MC</th><th>Vol 24j</th><th>DEX</th></tr>'+list.map(w=>'<tr><td class="name">'+esc(w.name)+'</td><td>'+big(w.fdv)+'</td><td>'+big(w.vol24)+'</td><td class="mut">'+esc(w.dex)+'</td></tr>').join('')+'</table>':'<div class="s">Watchlist kosong / tidak cocok.</div>';
 $('watch').innerHTML=tbl(rows.slice(0,12))+(rows.length>12?'<div class="s">'+rows.length+' pool terpantau — semua di menu Watchlist.</div>':'');
 $('watchFull').innerHTML=tbl(rows);
}
$('q').addEventListener('input',renderWatch);
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{
 document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('on',x.dataset.view===b.dataset.view));
 document.querySelectorAll('.view').forEach(v=>v.classList.toggle('on',v.id==='view-'+b.dataset.view));
 window.scrollTo(0,0);
}));
async function load(){
 try{
  const s=await(await fetch('/api/state',{cache:'no-store'})).json();
  $('rules').textContent=s.rules;
  $('feed').innerHTML='<b>● Live feed</b> · '+s.watchlist+' pool · siklus '+s.cycles+(s.lastCycleAt?' · '+new Date(s.lastCycleAt).toLocaleTimeString('id-ID'):'')+(s.kill?' · KILL SWITCH':'');
  WATCH=s.watch||[]; renderWatch();
  $('ticker').innerHTML=WATCH.slice(0,8).map(w=>'<span class="chip"><b>'+esc(w.name)+'</b> · '+big(w.fdv)+'</span>').join('');
  const t=s.stats, avail=t.balanceUsd-t.open*100;
  $('kpis').innerHTML=
   '<div class="card"><div class="k">Saldo paper</div><div class="v">'+usd(t.balanceUsd)+'</div><span class="pill'+(t.pnlUsd<0?' red':'')+'">'+(t.pnlUsd>=0?'▲ +':'▼ ')+usd(t.pnlUsd)+' total</span></div>'
  +'<div class="card hl"><div class="k">PnL paper</div><div class="v '+cls(t.pnlUsd)+'">'+(t.pnlUsd>=0?'+':'')+usd(t.pnlUsd)+'</div><div class="s">expectancy '+(t.expectancyPct==null?'—':t.expectancyPct+'%')+' · WR '+(t.wr==null?'—':t.wr+'%')+'</div></div>'
  +'<div class="card"><div class="k">Available cash</div><div class="v">'+usd(avail)+'</div><span class="pill">READY TO INVEST</span></div>'
  +'<div class="card"><div class="k">Open position</div><div class="v pos">'+t.open+'</div><span class="pill">ACTIVE TRADE</span><div class="s">'+t.trades+' trade tertutup · '+t.signals+' sinyal</div></div>';
  const secLine=p=>{const m=p.security&&p.security.metrics;return m?'dev '+(m.devPct??'—')+'% · insider '+(m.insiderPct??'—')+'% · sniped proxy '+(m.snipedPct??'—')+'% · fee/MC '+(m.feeMcRatio??'—'):'';};
  const pull=p=>p.pullbackPct??(p.depth!=null?+(p.depth*100).toFixed(1):null);
  const ord=[...s.open.map(p=>{const em=p.entryMc||p.mc,cm=p.currentMc||em;return {ts:p.entryTs,name:p.name,tag:'BUY',tc:'open',val:'MC '+big(em)+' → '+big(cm),vc:cls(p.unrealizedPct||0),
      sub:'Open '+when(p.entryTs)+' · pullback '+(pull(p)??'—')+'% dari high 24j '+(p.high24Mc?big(p.high24Mc):'—')
        +'<br>Support '+(p.supportMc?big(p.supportMc):'—')+' · sentuh '+(p.touches??'—')+'x · size '+usd(p.sizeUsd||100)
        +'<br>TP +30% di MC '+big(p.tpMc||em*1.3)+' · SL -15% di MC '+big(p.slMc||em*0.85)+' · time-stop 24j'
        +'<br>Unrealized net '+((p.unrealizedPct??0)>=0?'+':'')+(p.unrealizedPct??0)+'% (sesudah biaya 1%)'+(secLine(p)?'<br>'+esc(secLine(p)):'')};}),
             ...s.closed.map(p=>{const em=p.entryMc||p.mc,xm=p.exitMc||Math.round(em*(1+((p.netPct||0)+1)/100));return {ts:p.exitTs||p.entryTs,name:p.name,tag:'SELL',tc:'sell',val:(p.netPct>=0?'+':'')+p.netPct+'%',vc:cls(p.netPct),
      sub:'Open '+when(p.entryTs)+' MC '+big(em)+' → Close '+when(p.exitTs||p.entryTs)+' MC '+big(xm)
        +'<br>Pullback entry '+(pull(p)??'—')+'% dari high 24j '+(p.high24Mc?big(p.high24Mc):'—')+' · support '+(p.supportMc?big(p.supportMc):'—')+' · sentuh '+(p.touches??'—')+'x'
        +'<br>Exit '+esc(String(p.exitReason||'').toUpperCase())+' · hold '+p.holdHours+' jam · gross '+((p.grossPct??((p.netPct||0)+1))>=0?'+':'')+(p.grossPct??((p.netPct||0)+1))+'% · net '+(p.netPct>=0?'+':'')+p.netPct+'% · PnL '+(p.pnlUsd>=0?'+':'')+usd(p.pnlUsd)+' · size '+usd(p.sizeUsd||100)
        +(secLine(p)?'<br>'+esc(secLine(p)):'')};})]
             .sort((a,b)=>b.ts-a.ts).slice(0,12);
  // Recent Orders simpel saja; detail lengkap hanya di menu Orders.
  $('orders').innerHTML=ord.length?'<table><tr><th>Tanggal</th><th>Token</th><th>Type</th><th>Hasil</th></tr>'+ord.slice(0,6).map(o=>'<tr><td class="mut">'+when(o.ts)+'</td><td class="name">'+esc(o.name)+'</td><td><span class="tag '+o.tc+'">'+o.tag+'</span></td><td class="'+(o.vc||'')+'"><b>'+o.val+'</b></td></tr>').join('')+'</table>':'<div class="s">Belum ada order.</div>';
  $('ordersFull').innerHTML=ord.length?ord.map(o=>'<div class="ord"><span class="name">'+esc(o.name)+'</span> <span class="tag '+o.tc+'">'+o.tag+'</span> <b class="'+(o.vc||'')+'">'+o.val+'</b><div class="sub">'+o.sub+'</div></div>').join(''):'<div class="s">Belum ada order.</div>';
  $('detail').innerHTML='<p class="s">Sumber data: '+esc(s.data.kind||'-')+' · panggilan '+(s.data.calls||0)+' · error '+(s.data.errors||0)+' · 429 '+(s.data.rateLimited||0)+' · pacing maks '+(s.data.maxReqPerMin||28)+' req/menit'+(s.data.lastError?'<br>Error terakhir: '+esc(s.data.lastError):'')+(s.data.security?'<br>RugCheck kandidat: panggilan '+s.data.security.calls+' · cache '+s.data.security.cacheHits+' · error '+s.data.security.errors:'')+'</p>'
   +'<h2>Sinyal terakhir</h2>'+(s.signals.length?'<table><tr><th>Token</th><th>MC</th><th>Pullback</th><th>Keputusan</th></tr>'+s.signals.map(x=>{const sec=x.security,m=sec&&sec.metrics||{};const why=sec?[...(sec.reasons||[]),...(sec.unverified||[])].join(', '):'';const met=sec?'dev '+(m.devPct??'—')+'% · insider '+(m.insiderPct??'—')+'% · sniped proxy '+(m.snipedPct??'—')+'% · fee/MC '+(m.feeMcRatio??'—'):'';return '<tr><td><span class="name">'+esc(x.name)+'</span><br><span class="mut">'+when(x.ts)+' · support '+x.touches+'x'+(met?'<br>'+esc(met):'')+'</span></td><td>'+big(x.mc)+'</td><td>'+(x.depth*100).toFixed(0)+'%</td><td class="mut">'+esc(x.decision)+(why?'<br>'+esc(why):'')+'</td></tr>';}).join('')+'</table>':'<div class="s">Belum ada sinyal.</div>');
 }catch(e){$('feed').textContent='Gagal memuat state, mencoba lagi…';}
}
load();setInterval(load,15000);
</script></body></html>`;
}

export function startMiniApp(port, getState) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(getState()));
    } else if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(renderMiniApp());
    } else { res.writeHead(404); res.end('not found'); }
  });
  server.on('error', e => console.error('[midcap] miniapp error:', e.message));
  server.listen(port, () => console.log(`[midcap] miniapp listening:${port}`));
  return server;
}
