/* Arya Trading Desk — semua logika aplikasi.
   Data market: API publik Binance Futures (tanpa login, tanpa API key).
   Data jurnal: disimpan di browser (localStorage) dan, kalau diisi, disinkron ke Google Sheet lewat Apps Script. */
{
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem('ad_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ad_' + k, JSON.stringify(v)); } catch {} }
};
const API = 'https://fapi.binance.com';
const MON = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const DAYS = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const CK = ['Pola rapi (flag/wedge/triangle) di H4','H4 sudah close, entry setelah close','Breakout valid di H4 (engulfing)','EMA 50 di atas EMA 200 (H2)','SL di bawah swing/ekor terakhir','Entry di body kotak / zona SnR','RR minimal 3 (dihitung dengan angka)','BTC searah dengan posisi','Bukan H-1 / hari H berita besar','SL lewat Position TP/SL, sisa order dibatalkan'];

/* ---------- state ---------- */
const DEF = {cap: 793, risk: 1, fee: 0.35, target: 3, start: 793, idr: 18000, url: '', key: '', theme: ''};
let S = Object.assign({}, DEF, LS.get('settings', {}));
let T = LS.get('trades', null);
if (!Array.isArray(T)) { T = (window.SEED_TRADES || []).slice(); LS.set('trades', T); }
let W = LS.get('watch', []);
let H = LS.get('habit', {});
let EV = LS.get('events', []);
let Q = LS.get('queue', []);

const saveLocal = () => { LS.set('trades', T); LS.set('watch', W); LS.set('habit', H); LS.set('events', EV); LS.set('settings', S); };

/* ---------- helpers ---------- */
const n2 = (v, d = 2) => (v == null || isNaN(v)) ? '–' : Number(v).toLocaleString('id-ID', {minimumFractionDigits: d, maximumFractionDigits: d});
const usd = (v, d = 2) => (v == null || isNaN(v)) ? '–' : (v < 0 ? '−$' : '$') + n2(Math.abs(v), d);
const sgn = (v, d = 2) => (v == null || isNaN(v)) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + n2(Math.abs(v), d);
const pct = (v, d = 1) => (v == null || isNaN(v)) ? '–' : sgn(v, d) + '%';
const cls = v => v > 0 ? 'up' : v < 0 ? 'dn' : '';
const big = v => v >= 1e9 ? '$' + n2(v / 1e9, 2) + ' M' : v >= 1e6 ? '$' + n2(v / 1e6, 1) + ' jt' : '$' + n2(v / 1e3, 0) + ' rb';
const price = v => { if (v == null) return '–'; const a = Math.abs(v); const d = a >= 1000 ? 1 : a >= 1 ? 4 : a >= 0.01 ? 5 : 7; return Number(v).toLocaleString('id-ID', {maximumFractionDigits: d}); };
const pad = x => String(x).padStart(2, '0');
const localDay = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const wibNow = () => { const d = new Date(Date.now() + (7 * 60 + new Date().getTimezoneOffset()) * 60000); return d; };
const wibDay = () => localDay(wibNow());
const parseDay = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const toast = msg => { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 2600); };
const R = t => (t.risk ? (t.net ?? 0) / t.risk : null);
const closed = t => ['win', 'loss', 'bep'].includes(t.status);
const sortT = a => a.slice().sort((x, y) => (x.entry || '').localeCompare(y.entry || ''));
const years = () => [...new Set(T.map(t => (t.entry || '').slice(0, 4)).filter(Boolean).concat([String(new Date().getFullYear()), '2027']))].sort();

/* ---------- dialog ---------- */
const dlg = $('#dlg');
const openDlg = (title, html) => { $('#dlgTitle').textContent = title; $('#dlgBody').innerHTML = html; if (!dlg.open) dlg.showModal(); };
$('#dlgClose').onclick = () => dlg.close();
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const ask = (msg, okText = 'Ya, lanjut') => new Promise(res => {
  openDlg('Konfirmasi', `<p>${esc(msg)}</p><div class="chips"><button class="btn pri" id="askOk">${esc(okText)}</button><button class="btn" id="askNo">Batal</button></div>`);
  $('#askOk').onclick = () => { dlg.close(); res(true); };
  $('#askNo').onclick = () => { dlg.close(); res(false); };
});

/* ---------- theme ---------- */
const applyTheme = () => { if (S.theme) document.documentElement.dataset.theme = S.theme; else delete document.documentElement.dataset.theme; };
applyTheme();

/* ---------- sync (Google Sheet lewat Apps Script) ---------- */
const syncEl = $('#syncState');
const setSync = (txt, c = '') => { syncEl.textContent = txt; syncEl.className = 'sync ' + c; };
async function api(action, payload = {}) {
  const r = await fetch(S.url, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify(Object.assign({key: S.key, action}, payload))});
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Gagal');
  return j;
}
const metaObj = () => ({settings: Object.assign({}, S, {url: undefined, key: undefined}), watch: W, habit: H, events: EV});
function queue(op) { Q.push(op); LS.set('queue', Q); flush(); }
async function flush() {
  if (!S.url) { setSync('Lokal'); return; }
  if (!Q.length) { setSync('Tersinkron', 'ok'); return; }
  setSync('Menyimpan…');
  try {
    while (Q.length) { const op = Q[0]; await api(op.action, op.payload); Q.shift(); LS.set('queue', Q); }
    setSync('Tersinkron', 'ok');
  } catch (e) { setSync('Belum tersinkron', 'err'); }
}
async function pull(silent) {
  if (!S.url) return;
  setSync('Mengambil…');
  try {
    const j = await api('list');
    if (Array.isArray(j.trades) && j.trades.length) T = j.trades;
    if (j.meta) {
      const m = j.meta;
      if (m.settings) S = Object.assign({}, S, m.settings, {url: S.url, key: S.key});
      if (Array.isArray(m.watch)) W = m.watch;
      if (m.habit) H = m.habit;
      if (Array.isArray(m.events)) EV = m.events;
    }
    saveLocal(); applyTheme(); setSync('Tersinkron', 'ok'); render();
    if (!silent) toast('Data diambil dari Google Sheet');
  } catch (e) { setSync('Gagal sinkron', 'err'); if (!silent) toast('Gagal: ' + e.message); }
}
const saveTrade = t => { const i = T.findIndex(x => x.id === t.id); if (i >= 0) T[i] = t; else T.push(t); saveLocal(); queue({action: 'upsert', payload: {trade: t}}); };
const delTrade = id => { T = T.filter(x => x.id !== id); saveLocal(); queue({action: 'delete', payload: {id}}); };
const saveMeta = () => { saveLocal(); clearTimeout(saveMeta.t); saveMeta.t = setTimeout(() => queue({action: 'meta', payload: {meta: metaObj()}}), 800); };

/* ---------- Binance data ---------- */
const cache = {};
async function getJ(url, ttl = 0) {
  const c = cache[url];
  if (c && Date.now() - c.t < ttl) return c.d;
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = await r.json();
  cache[url] = {t: Date.now(), d};
  return d;
}
const klines = (sym, tf, lim = 300) => getJ(`${API}/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${lim}`, 60000).then(a => a.map(k => ({t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7]})));
const tickers = () => getJ(API + '/fapi/v1/ticker/24hr', 60000);
async function exInfo() {
  const c = LS.get('exinfo', null);
  if (c && Date.now() - c.t < 6 * 3600e3) return c.d;
  const j = await getJ(API + '/fapi/v1/exchangeInfo');
  const d = j.symbols.filter(s => s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT' && s.status === 'TRADING')
    .map(s => ({s: s.symbol, b: s.baseAsset, ut: s.underlyingType || '', st: (s.underlyingSubType || []).join(','), ob: s.onboardDate || 0}));
  LS.set('exinfo', {t: Date.now(), d});
  return d;
}
const NON_CRYPTO = new Set('NVDA,TSLA,AAPL,AMZN,MSFT,META,GOOGL,AMD,INTC,MU,MSTR,COIN,HOOD,CRCL,PLTR,ORCL,AVGO,TSM,QQQ,SPY,TQQQ,SQQQ,SOXL,SOXS,SNDK,SKHYNIX,SAMSUNG,XAU,XAG,XAUT,PAXG,CL,BZ,NATGAS,COPPER,XPT,XPD,EWY,EWT,EWZS,EIDO,KORU,MSTU,NVDL,BMNR,CRWV,NBIS,MRVL,BABA,TENCENT,HK0700,HK1810,ASML,DJT,CRWD,APP,AMC,MRNA,UNH,KO,PFE,NFLX,EBAY,KLAC,WDC,LRCX,AMAT,IBM,SHOP,DELL,QCOM,ARM,NOW,PATH,ASTS,PANW,MDB,GTLB,RIVN,TEAM,IBKR,DIS,CAT,MARA,CVNA,SONY,IONQ,ADBE,CRDO,SNPS,ALAB,NET,BAC,SOXX,ZM,XOM,RKLB,USDC,BTCDOM,DEFI,USDBRL,SPCX,SKHY,SNXX,DRAM,MUU,SKUU,SKDD,STXX,UVXY,INX,OPENAI,MINIMAX,ZHIPU,UNITREE,POPMART,BYD,CXMT,LLY,TEM,AAOI,COHR,LITE,VRT,IREN,AXTI,CIEN,TER,WEN,GLW,ONDS,RDDT,SHAZ,QNTX,VKTX,HUT,CBRS,CHIP'.split(','));
const isCrypto = x => !NON_CRYPTO.has(x.b.replace(/^1000+|^1M/, '').replace(/^1000/, '')) && !NON_CRYPTO.has(x.b) && (!x.ut || x.ut === 'COIN') && !/TRADFI|STOCK|EQUITY|COMMOD|METAL|FOREX|INDEX|PRE/i.test(x.st);

function ema(v, n) {
  const out = new Array(v.length).fill(null);
  if (v.length < n) return out;
  let s = 0; for (let i = 0; i < n; i++) s += v[i];
  let e = s / n; out[n - 1] = e; const a = 2 / (n + 1);
  for (let i = n; i < v.length; i++) { e = v[i] * a + e * (1 - a); out[i] = e; }
  return out;
}
function metrics(k) {
  const c = k.map(x => x.c), e50 = ema(c, 50), e200 = ema(c, 200), L = c.length - 1;
  if (L < 200 || e200[L] == null) return null;
  const up = e50[L] > e200[L];
  let cross = null;
  for (let i = L; i > 200; i--) if ((e50[i] > e200[i]) !== up) { cross = L - i; break; }
  const last12 = k.slice(-12), hi = Math.max(...last12.map(x => x.h)), lo = Math.min(...last12.map(x => x.l));
  const p60 = c[Math.max(0, L - 60)];
  return {up, cross, c: c[L], e50: e50[L], e200: e200[L], dE50: (c[L] / e50[L] - 1) * 100, dE200: (c[L] / e200[L] - 1) * 100, rng: (hi / lo - 1) * 100, ch5: (c[L] / p60 - 1) * 100};
}
const trendOf = m => !m ? 'Data kurang' : (m.up && m.c > m.e50) ? 'Naik' : (!m.up && m.c < m.e50) ? 'Turun' : 'Transisi';

/* ---------- router ---------- */
const VIEWS = ['dashboard', 'market', 'sektor', 'screener', 'jurnal', 'rutinitas', 'pengaturan'];
let cur = '';
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
  cur = v;
  $$('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + v));
  ({dashboard: renderDash, market: renderMarket, sektor: renderSector, screener: renderScreener, jurnal: renderJournal, rutinitas: renderRoutine, pengaturan: renderSettings})[v]();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
const render = () => route();

/* =========================================================
   DASHBOARD
   ========================================================= */
let calM = null;
function filtered(y, m) { return sortT(T).filter(t => (!y || (t.entry || '').startsWith(y)) && (!m || (t.entry || '').slice(5, 7) === m)); }
function stats(list) {
  const c = list.filter(closed);
  const w = c.filter(t => t.status === 'win'), l = c.filter(t => t.status === 'loss'), b = c.filter(t => t.status === 'bep');
  const net = c.reduce((s, t) => s + (t.net || 0), 0);
  const gw = c.filter(t => t.net > 0).reduce((s, t) => s + t.net, 0), gl = -c.filter(t => t.net < 0).reduce((s, t) => s + t.net, 0);
  const rs = c.map(R).filter(x => x != null);
  let eq = 0, peak = 0, dd = 0, cl = 0, maxCl = 0;
  c.forEach(t => { eq += t.net || 0; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); if (t.status === 'loss') { cl++; maxCl = Math.max(maxCl, cl); } else if (t.status === 'win') cl = 0; });
  let curL = 0; for (let i = c.length - 1; i >= 0; i--) { if (c[i].status === 'loss') curL++; else if (c[i].status === 'win') break; }
  return {n: c.length, open: list.length - c.length, w: w.length, l: l.length, b: b.length, net, gw, gl, pf: gl ? gw / gl : null,
    wr: (w.length + l.length) ? w.length / (w.length + l.length) * 100 : null, wrAll: c.length ? w.length / c.length * 100 : null,
    avgW: w.length ? w.reduce((s, t) => s + t.net, 0) / w.length : null, avgL: l.length ? l.reduce((s, t) => s + t.net, 0) / l.length : null,
    best: c.length ? Math.max(...c.map(t => t.net || 0)) : null, worst: c.length ? Math.min(...c.map(t => t.net || 0)) : null,
    totR: rs.reduce((s, x) => s + x, 0), avgR: rs.length ? rs.reduce((s, x) => s + x, 0) / rs.length : null, dd, maxCl, curL,
    fees: c.reduce((s, t) => s + (t.fee || 0), 0)};
}
function fillYearMonth(ySel, mSel, keepAll = true) {
  const ys = years(), yv = ySel.value || LS.get('dYear', String(new Date().getFullYear()));
  ySel.innerHTML = (keepAll ? '<option value="">Semua tahun</option>' : '') + ys.map(y => `<option ${y === yv ? 'selected' : ''}>${y}</option>`).join('');
  const mv = mSel.value;
  mSel.innerHTML = '<option value="">Semua bulan</option>' + MON.map((m, i) => `<option value="${pad(i + 1)}" ${pad(i + 1) === mv ? 'selected' : ''}>${m}</option>`).join('');
}
function renderDash() {
  const yS = $('#dYear'), mS = $('#dMonth');
  if (!yS.options.length) {
    fillYearMonth(yS, mS);
    const has = T.some(t => (t.entry || '').startsWith(yS.value));
    if (!has) yS.value = (years().filter(y => T.some(t => (t.entry || '').startsWith(y))).pop() || '');
  }
  const y = yS.value, m = mS.value, list = filtered(y, m), s = stats(list);
  $('#dTitle').textContent = 'Performa ' + (m ? MON[+m - 1] + ' ' : '') + (y || 'semua tahun');
  $('#dSub').textContent = `${s.n} trade selesai${s.open ? ', ' + s.open + ' masih open' : ''}. Return dihitung dari modal ${usd(S.start, 0)} (ubah di Pengaturan).`;
  const k = [
    ['Net PnL', `<span class="${cls(s.net)}">${usd(s.net)}</span>`, `${pct(s.net / S.start * 100, 2)} dari modal · ≈ Rp ${n2(s.net * S.idr, 0)}`],
    ['Total R', `<span class="${cls(s.totR)}">${sgn(s.totR, 2)}R</span>`, `rata-rata ${sgn(s.avgR, 2)}R per trade`],
    ['Win rate', s.wr == null ? '–' : n2(s.wr, 1) + '%', `${s.w} win · ${s.l} loss · ${s.b} BEP`],
    ['Profit factor', s.pf == null ? '–' : n2(s.pf, 2), `${usd(s.gw)} untung · ${usd(-s.gl)} rugi`],
    ['Rata-rata win / loss', `${usd(s.avgW)} / <span class="dn">${usd(s.avgL)}</span>`, s.avgW && s.avgL ? 'rasio ' + n2(s.avgW / -s.avgL, 2) : ''],
    ['Max drawdown', `<span class="dn">${usd(-s.dd)}</span>`, `${pct(-s.dd / S.start * 100, 1)} dari modal`],
    ['Loss beruntun', `${s.curL} <span class="mute" style="font-size:14px">sekarang</span>`, `terpanjang ${s.maxCl} kali`],
    ['Total fee', usd(s.fees), s.n ? usd(s.fees / s.n) + ' per trade' : '']
  ];
  $('#dKpis').innerHTML = k.map(x => `<div class="kpi"><span>${x[0]}</span><b>${x[1]}</b><small>${x[2]}</small></div>`).join('');
  drawEquity(list);
  // month bars
  const byM = {};
  filtered(y, '').filter(closed).forEach(t => { const k = t.entry.slice(0, 7); byM[k] = (byM[k] || 0) + (t.net || 0); });
  const mk = Object.keys(byM).sort(), mx = Math.max(1, ...mk.map(k => Math.abs(byM[k])));
  $('#monthBars').innerHTML = mk.length ? mk.map(k => `<div class="row" style="gap:8px"><span style="width:72px" class="note">${MON[+k.slice(5) - 1]} ${k.slice(2, 4)}</span><div style="flex:1;display:flex;${byM[k] < 0 ? 'justify-content:flex-end;' : ''}"><div style="width:50%;display:flex;justify-content:${byM[k] < 0 ? 'flex-end' : 'flex-start'}"><i style="display:block;height:14px;border-radius:4px;width:${Math.abs(byM[k]) / mx * 100}%;background:${byM[k] < 0 ? 'var(--dn)' : 'var(--up)'}"></i></div></div><b class="${cls(byM[k])}" style="width:84px;text-align:right">${usd(byM[k])}</b></div>`).join('') : '<div class="empty">Belum ada data.</div>';
  // calendar
  if (!calM) { const last = list.filter(closed).pop(); calM = (m && y) ? y + '-' + m : last ? last.entry.slice(0, 7) : localDay().slice(0, 7); }
  drawCal();
  // checklist
  const c = list.filter(closed), full = c.filter(t => (t.ck || []).filter(v => v != null).length >= 4 && (t.ck || []).every(v => v !== false)), part = c.filter(t => (t.ck || []).some(v => v === false));
  const st1 = stats(full), st2 = stats(part);
  const viol = CK.map((name, i) => { const lossV = c.filter(t => t.status === 'loss' && t.ck && t.ck[i] === false).length; return [name, lossV]; }).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#ckStats').innerHTML = `
    <div class="grid g2" style="gap:10px"><div class="kpi"><span>Checklist lengkap</span><b>${st1.wr == null ? '–' : n2(st1.wr, 0) + '%'}</b><small>${st1.n} trade · ${usd(st1.net)}</small></div>
    <div class="kpi"><span>Ada yang dilanggar</span><b class="dn">${st2.wr == null ? '–' : n2(st2.wr, 0) + '%'}</b><small>${st2.n} trade · ${usd(st2.net)}</small></div></div>
    ${viol.length ? '<h3 style="margin-top:6px">Paling sering dilanggar saat loss</h3>' + viol.map(v => `<div class="row"><span>${esc(v[0])}</span><span class="tag r">${v[1]}×</span></div>`).join('') : ''}`;
  // breakdown
  const grp = (f, title) => { const g = {}; c.forEach(t => { const k = f(t) || '–'; (g[k] = g[k] || []).push(t); }); return `<h3>${title}</h3>` + Object.entries(g).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => { const s = stats(v); return `<div class="row"><span>${esc(k)} <span class="mute">· ${v.length} trade · WR ${s.wr == null ? '–' : n2(s.wr, 0) + '%'}</span></span><b class="${cls(s.net)}">${usd(s.net)}</b></div>`; }).join(''); };
  $('#breakdown').innerHTML = c.length ? grp(t => t.tf, 'Timeframe entry') + grp(t => t.side === 'short' ? 'Short' : 'Long', 'Arah') + grp(t => DAYS[parseDay(t.entry).getDay()], 'Hari entry') + grp(t => t.grade || 'Tanpa label', 'Label setup') : '<div class="empty">Belum ada data.</div>';
  drawForecast(y);
}
function drawEquity(list) {
  const svg = $('#eqChart'), w = svg.clientWidth || 600, h = 240, p = 34;
  const c = list.filter(closed); let e = 0; const pts = [0].concat(c.map(t => (e += t.net || 0)));
  if (c.length < 2) { svg.innerHTML = `<text x="${w / 2}" y="${h / 2}" text-anchor="middle">Belum cukup trade</text>`; return; }
  const mn = Math.min(...pts), mx = Math.max(...pts), sy = v => h - p - (v - mn) / ((mx - mn) || 1) * (h - 2 * p), sx = i => p + i / (pts.length - 1) * (w - p - 10);
  const d = pts.map((v, i) => (i ? 'L' : 'M') + sx(i).toFixed(1) + ' ' + sy(v).toFixed(1)).join('');
  const last = pts[pts.length - 1];
  svg.innerHTML = `<line x1="${p}" x2="${w - 10}" y1="${sy(0)}" y2="${sy(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>
    <path d="${d} L${sx(pts.length - 1)} ${sy(mn)} L${sx(0)} ${sy(mn)}Z" fill="${last >= 0 ? 'var(--up)' : 'var(--dn)'}" opacity=".12"/>
    <path d="${d}" fill="none" stroke="${last >= 0 ? 'var(--up)' : 'var(--dn)'}" stroke-width="2.2"/>
    <text x="4" y="${sy(mx) + 4}">${usd(mx, 0)}</text><text x="4" y="${sy(mn) + 4}">${usd(mn, 0)}</text>
    <text x="${p}" y="${h - 8}">${esc(c[0].entry.slice(0, 10))}</text><text x="${w - 10}" y="${h - 8}" text-anchor="end">${esc(c[c.length - 1].entry.slice(0, 10))}</text>`;
  $('#eqNote').textContent = 'PnL kumulatif ' + usd(last);
}
function drawCal() {
  const [y, m] = calM.split('-').map(Number), first = new Date(y, m - 1, 1), dim = new Date(y, m, 0).getDate();
  $('#calLbl').textContent = MON[m - 1] + ' ' + y;
  const byD = {};
  T.filter(closed).forEach(t => { if (t.entry.startsWith(calM)) { const d = +t.entry.slice(8, 10); (byD[d] = byD[d] || {n: 0, v: 0}); byD[d].n++; byD[d].v += t.net || 0; } });
  const off = (first.getDay() + 6) % 7;
  let html = ['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(d => `<div class="h">${d}</div>`).join('') + '<div class="x"></div>'.repeat(off);
  for (let d = 1; d <= dim; d++) { const x = byD[d]; html += `<div class="${x ? (x.v > 0 ? 'w' : x.v < 0 ? 'l' : '') : ''}"><span class="mute">${d}</span>${x ? `<b class="${cls(x.v)}">${sgn(x.v, 1)}</b><span class="mute">${x.n} trade</span>` : ''}</div>`; }
  const tot = Object.values(byD).reduce((s, x) => s + x.v, 0);
  $('#cal').innerHTML = html;
  $('#calLbl').textContent += ' · ' + usd(tot);
}
$('#calPrev').onclick = () => { const [y, m] = calM.split('-').map(Number); const d = new Date(y, m - 2, 1); calM = d.getFullYear() + '-' + pad(d.getMonth() + 1); drawCal(); };
$('#calNext').onclick = () => { const [y, m] = calM.split('-').map(Number); const d = new Date(y, m, 1); calM = d.getFullYear() + '-' + pad(d.getMonth() + 1); drawCal(); };
$('#dYear').onchange = () => { LS.set('dYear', $('#dYear').value); calM = null; renderDash(); };
$('#dMonth').onchange = () => { calM = null; renderDash(); };
function drawForecast(y) {
  const yr = y || '2027', svg = $('#fcChart'), w = svg.clientWidth || 600, h = 220, p = 40;
  const tgt = [S.start], act = [S.start]; let e = S.start;
  for (let i = 0; i < 12; i++) {
    tgt.push(tgt[i] * (1 + S.target / 100));
    const mm = yr + '-' + pad(i + 1);
    const monthNet = T.filter(t => closed(t) && t.entry.startsWith(mm)).reduce((s, t) => s + (t.net || 0), 0);
    e += monthNet; act.push(mm <= localDay().slice(0, 7) ? e : null);
  }
  const vals = tgt.concat(act.filter(v => v != null)), mn = Math.min(...vals), mx = Math.max(...vals);
  const sx = i => p + i / 12 * (w - p - 10), sy = v => h - 28 - (v - mn) / ((mx - mn) || 1) * (h - 50);
  const line = (a, col, dash) => { const pts = a.map((v, i) => v == null ? null : sx(i).toFixed(1) + ',' + sy(v).toFixed(1)).filter(Boolean); return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="2.2" ${dash ? 'stroke-dasharray="5 5"' : ''}/>` : ''; };
  svg.innerHTML = line(tgt, 'var(--mute)', 1) + line(act, 'var(--acc)') + MON.map((mo, i) => i % 2 ? '' : `<text x="${sx(i + 1)}" y="${h - 8}" text-anchor="middle">${mo}</text>`).join('') + `<text x="4" y="${sy(mx) + 4}">${usd(mx, 0)}</text><text x="4" y="${sy(mn) + 4}">${usd(mn, 0)}</text>`;
  const lastA = act.filter(v => v != null).pop(), lastI = act.map((v, i) => v != null ? i : -1).filter(i => i >= 0).pop() || 0;
  $('#fcNote').textContent = yr;
  $('#fcText').innerHTML = `Garis putus-putus: target ${n2(S.target, 1)}% per bulan dari ${usd(S.start, 0)} (akhir tahun ${usd(tgt[12], 0)}). Garis hijau: equity aktual ${usd(lastA)} vs target ${usd(tgt[lastI])}.`;
}

/* =========================================================
   MARKET
   ========================================================= */
const EVENTS_2027 = [
  ['2027-01-13', '20:30', 'CPI AS (Des 2026)'], ['2027-01-28', '02:00', 'FOMC: keputusan suku bunga'],
  ['2027-02-11', '20:30', 'CPI AS (Jan)'], ['2027-03-10', '20:30', 'CPI AS (Feb)'], ['2027-03-18', '01:00', 'FOMC: keputusan + proyeksi'],
  ['2027-04-13', '19:30', 'CPI AS (Mar)'], ['2027-04-29', '01:00', 'FOMC: keputusan suku bunga'], ['2027-05-12', '19:30', 'CPI AS (Apr)'],
  ['2027-06-10', '19:30', 'CPI AS (Mei)'], ['2027-06-10', '01:00', 'FOMC: keputusan + proyeksi'], ['2027-07-14', '19:30', 'CPI AS (Jun)'],
  ['2027-07-29', '01:00', 'FOMC: keputusan suku bunga'], ['2027-08-11', '19:30', 'CPI AS (Jul)'], ['2027-09-14', '19:30', 'CPI AS (Agu)'],
  ['2027-09-16', '01:00', 'FOMC: keputusan + proyeksi'], ['2027-10-14', '19:30', 'CPI AS (Sep)'], ['2027-10-28', '01:00', 'FOMC (diskusi strategi, tanpa keputusan)', 'low'],
  ['2027-11-10', '20:30', 'CPI AS (Okt)'], ['2027-11-18', '02:00', 'FOMC: keputusan + proyeksi'], ['2027-12-10', '20:30', 'CPI AS (Nov)'],
  ['2028-01-27', '02:00', 'FOMC: keputusan suku bunga']
];
const allEvents = () => EVENTS_2027.map(e => ({d: e[0], t: e[1], n: e[2], low: e[3] === 'low', fixed: true})).concat(EV.map((e, i) => ({...e, i}))).sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t));
function newsStatus(day = wibDay()) {
  const tom = localDay(new Date(parseDay(day).getTime() + 86400e3));
  const ev = allEvents().filter(e => !e.low);
  const today = ev.filter(e => e.d === day), h1 = ev.filter(e => e.d === tom);
  if (today.length) return {block: true, txt: 'Hari H: ' + today.map(e => e.n + ' ' + e.t + ' WIB').join(', ')};
  if (h1.length) return {block: true, txt: 'H-1: besok ' + h1.map(e => e.n + ' ' + e.t + ' WIB').join(', ')};
  const next = ev.find(e => e.d > day);
  return {block: false, txt: next ? 'Berita besar berikutnya: ' + next.n + ', ' + fmtDay(next.d) + ' ' + next.t + ' WIB' : 'Tidak ada berita besar terjadwal'};
}
const fmtDay = d => { const x = parseDay(d); return DAYS[x.getDay()] + ' ' + x.getDate() + ' ' + MON[x.getMonth()] + ' ' + x.getFullYear(); };
let BTC = LS.get('btc', null), btcTf = '2h';
async function loadBTC() {
  const tfs = ['1h', '2h', '4h', '1d'], res = {};
  await Promise.all(tfs.map(async tf => { const k = await klines('BTCUSDT', tf, 300); res[tf] = metrics(k); }));
  const tk = await getJ(API + '/fapi/v1/ticker/24hr?symbol=BTCUSDT', 30000);
  BTC = {t: Date.now(), tf: res, price: +tk.lastPrice, chg: +tk.priceChangePercent};
  LS.set('btc', BTC);
  return BTC;
}
function btcVerdict(b) {
  if (!b) return {txt: 'Belum ada data BTC', c: ''};
  const h2 = trendOf(b.tf['2h']), h4 = trendOf(b.tf['4h']);
  if (h2 === 'Naik' && h4 === 'Naik') return {txt: 'BTC naik di H2 dan H4: long boleh, pilih setup terbaik.', c: 'g', dir: 'up'};
  if (h2 === 'Turun' && h4 === 'Turun') return {txt: 'BTC turun di H2 dan H4: utamakan short, tidak ada long.', c: 'r', dir: 'down'};
  return {txt: `BTC transisi (H2 ${h2.toLowerCase()}, H4 ${h4.toLowerCase()}): tunggu arah jelas, risk kecil.`, c: 'y', dir: 'side'};
}
async function renderMarket(force) {
  const ns = newsStatus();
  $('#newsBanner').innerHTML = `<div class="banner ${ns.block ? 'r' : 'g'}"><b>${ns.block ? 'Tidak ada order baru hari ini.' : 'Tidak ada berita besar hari ini atau besok.'}</b><span>${esc(ns.txt)}</span></div>`;
  renderEvents();
  $('#btcTf').innerHTML = ['1h', '2h', '4h', '1d'].map(t => `<button class="chip ${t === btcTf ? 'on' : ''}" data-tf="${t}">${t.toUpperCase()}</button>`).join('');
  try {
    if (force || !BTC || Date.now() - BTC.t > 120000) await loadBTC();
    const v = btcVerdict(BTC);
    $('#btcTime').textContent = 'update ' + new Date(BTC.t).toLocaleTimeString('id-ID', {hour: '2-digit', minute: '2-digit'});
    $('#btcBox').innerHTML = `<div class="row"><b style="font-size:28px">$${price(BTC.price)}</b><span class="${cls(BTC.chg)}">${pct(BTC.chg, 2)} 24j</span></div>
      <div class="banner ${v.c}" style="margin:0">${esc(v.txt)}</div>
      ${['1h', '2h', '4h', '1d'].map(tf => { const m = BTC.tf[tf], tr = trendOf(m); return `<div class="row"><span>${tf.toUpperCase()}</span><span class="tag ${tr === 'Naik' ? 'g' : tr === 'Turun' ? 'r' : 'y'}">${tr}</span><span class="note">ke EMA50 ${m ? pct(m.dE50) : '–'} · ke EMA200 ${m ? pct(m.dE200) : '–'}</span></div>`; }).join('')}`;
    drawBTCChart();
  } catch (e) { $('#btcBox').innerHTML = apiErr(e); }
  loadFNG(); loadFut(); loadMovers();
}
const apiErr = e => `<div class="banner r" style="margin:0">Gagal memuat data Binance (${esc(e.message)}). Cek koneksi internet. Kalau jaringanmu memblokir binance.com, coba data seluler atau DNS lain.</div>`;
async function drawBTCChart() {
  try { const k = await klines('BTCUSDT', btcTf, 300); drawCandles($('#btcChart'), k); } catch (e) {}
}
$('#btcTf').onclick = e => { const b = e.target.closest('[data-tf]'); if (!b) return; btcTf = b.dataset.tf; $$('#btcTf .chip').forEach(c => c.classList.toggle('on', c === b)); drawBTCChart(); };
function drawCandles(svg, k, show = 110) {
  const w = svg.clientWidth || 600, h = +svg.getAttribute('height') || 260, p = 8, right = 62;
  const c = k.map(x => x.c), e50 = ema(c, 50), e200 = ema(c, 200), st = Math.max(0, k.length - show), ks = k.slice(st);
  const hi = Math.max(...ks.map(x => x.h), ...e50.slice(st).filter(Boolean), ...e200.slice(st).filter(Boolean)), lo = Math.min(...ks.map(x => x.l), ...e50.slice(st).filter(Boolean), ...e200.slice(st).filter(Boolean));
  const cw = (w - right - p) / ks.length, sy = v => p + (hi - v) / ((hi - lo) || 1) * (h - 2 * p - 14), sx = i => p + i * cw + cw / 2;
  let g = '';
  ks.forEach((x, i) => { const up = x.c >= x.o, col = up ? 'var(--up)' : 'var(--dn)'; g += `<line x1="${sx(i)}" x2="${sx(i)}" y1="${sy(x.h)}" y2="${sy(x.l)}" stroke="${col}"/><rect x="${sx(i) - cw * .35}" y="${Math.min(sy(x.o), sy(x.c))}" width="${Math.max(1, cw * .7)}" height="${Math.max(1, Math.abs(sy(x.o) - sy(x.c)))}" fill="${col}"/>`; });
  const ln = (arr, col) => { const pts = arr.slice(st).map((v, i) => v == null ? null : sx(i).toFixed(1) + ',' + sy(v).toFixed(1)).filter(Boolean); return `<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="1.8"/>`; };
  const last = ks[ks.length - 1];
  svg.innerHTML = g + ln(e50, '#2f6bff') + ln(e200, '#e5484d') + `<line x1="${p}" x2="${w - right}" y1="${sy(last.c)}" y2="${sy(last.c)}" stroke="var(--mute)" stroke-dasharray="3 3"/><text x="${w - right + 4}" y="${sy(last.c) + 4}">${price(last.c)}</text><text x="${w - right + 4}" y="${sy(hi) + 10}">${price(hi)}</text><text x="${w - right + 4}" y="${sy(lo)}">${price(lo)}</text><text x="${p}" y="${h - 2}"><tspan fill="#2f6bff">━ EMA 50</tspan>  <tspan fill="#e5484d">━ EMA 200</tspan></text>`;
}
async function loadFNG() {
  try {
    const j = await getJ('https://api.alternative.me/fng/?limit=30', 600000), d = j.data, v = +d[0].value;
    const lab = v <= 24 ? 'Takut ekstrem' : v <= 44 ? 'Takut' : v <= 55 ? 'Netral' : v <= 75 ? 'Serakah' : 'Serakah ekstrem';
    const col = v <= 44 ? 'var(--dn)' : v <= 55 ? 'var(--warn)' : 'var(--up)';
    const sp = d.slice().reverse().map(x => +x.value), sw = 260, shh = 40;
    $('#fng').innerHTML = `<div class="row"><b style="font-size:40px;color:${col}">${v}</b><span><b>${lab}</b><br><span class="note">Kemarin ${d[1].value} · 7 hari lalu ${d[7] ? d[7].value : '–'} · 30 hari lalu ${d[29] ? d[29].value : '–'}</span></span></div>
      <div class="barh" style="height:10px"><i style="width:${v}%;background:${col}"></i></div>
      <svg viewBox="0 0 ${sw} ${shh}" width="100%" height="44" preserveAspectRatio="none"><polyline points="${sp.map((x, i) => (i / (sp.length - 1) * sw).toFixed(1) + ',' + (shh - x / 100 * shh).toFixed(1)).join(' ')}" fill="none" stroke="${col}" stroke-width="2"/></svg>
      <p class="note">Sumber: alternative.me. Takut ekstrem sering muncul dekat dasar, tapi bukan sinyal entry sendiri.</p>`;
  } catch (e) { $('#fng').innerHTML = '<div class="note">Fear &amp; Greed tidak bisa dimuat sekarang.</div>'; }
}
async function loadFut() {
  try {
    const [pi, oiH, ls, tk] = await Promise.all([
      getJ(API + '/fapi/v1/premiumIndex?symbol=BTCUSDT', 60000),
      getJ(API + '/futures/data/openInterestHist?symbol=BTCUSDT&period=4h&limit=7', 300000),
      getJ(API + '/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=4h&limit=1', 300000),
      getJ(API + '/futures/data/takerlongshortRatio?symbol=BTCUSDT&period=4h&limit=1', 300000)
    ]);
    const fr = +pi.lastFundingRate * 100, oiNow = +oiH[oiH.length - 1].sumOpenInterestValue, oiOld = +oiH[0].sumOpenInterestValue, lsr = +ls[0].longShortRatio, tr = +tk[0].buySellRatio;
    const item = (k, v, note) => `<div class="row"><span>${k}</span><b>${v}</b></div><div class="note" style="margin-top:-6px">${note}</div>`;
    $('#futBox').innerHTML =
      item('Funding rate', `<span class="${fr > 0.03 ? 'dn' : fr < 0 ? 'up' : ''}">${sgn(fr, 4)}%</span>`, fr > 0.03 ? 'Positif tinggi: long ramai, rawan flush ke bawah.' : fr < 0 ? 'Negatif: short ramai, rawan short squeeze.' : 'Normal.') +
      item('Open interest', big(oiNow), `24 jam ${pct((oiNow / oiOld - 1) * 100, 1)}. OI naik + harga naik = tren sehat; OI naik + harga turun = short menumpuk.`) +
      item('Rasio akun long/short', n2(lsr, 2), lsr > 1.5 ? 'Akun long jauh lebih banyak: hati-hati turun mendadak.' : lsr < 0.8 ? 'Akun short lebih banyak.' : 'Seimbang.') +
      item('Rasio taker beli/jual (4j)', n2(tr, 2), tr > 1 ? 'Pembeli agresif lebih banyak.' : 'Penjual agresif lebih banyak.');
  } catch (e) { $('#futBox').innerHTML = apiErr(e); }
}
async function loadMovers() {
  try {
    const [tk, info] = await Promise.all([tickers(), exInfo()]), ok = new Set(info.filter(isCrypto).map(x => x.s));
    const l = tk.filter(t => ok.has(t.symbol) && +t.quoteVolume >= 3e6).map(t => ({s: t.symbol.replace('USDT', ''), ch: +t.priceChangePercent, v: +t.quoteVolume}));
    const up = l.slice().sort((a, b) => b.ch - a.ch).slice(0, 6), dn = l.slice().sort((a, b) => a.ch - b.ch).slice(0, 6);
    const li = a => a.map(x => `<div class="row"><b>${esc(x.s)}</b><span class="note">${big(x.v)}</span><span class="${cls(x.ch)}">${pct(x.ch)}</span></div>`).join('');
    const breadth = l.filter(x => x.ch > 0).length / (l.length || 1) * 100;
    $('#movers').innerHTML = `<div class="list"><h3>Naik</h3>${li(up)}</div><div class="list"><h3>Turun</h3>${li(dn)}</div><p class="note" style="grid-column:1/-1">${n2(breadth, 0)}% dari ${l.length} koin sedang hijau dalam 24 jam.</p>`;
  } catch (e) { $('#movers').innerHTML = apiErr(e); }
}
function renderEvents() {
  const day = wibDay(), ev = allEvents().filter(e => e.d >= localDay(new Date(parseDay(day).getTime() - 86400e3)));
  $('#events').innerHTML = ev.slice(0, 14).map(e => `<div class="row"><span><b>${esc(fmtDay(e.d))}</b> <span class="mute">${esc(e.t)} WIB</span><br>${esc(e.n)}</span>${e.fixed ? `<span class="tag ${e.low ? '' : 'r'}">${e.low ? 'rendah' : 'besar'}</span>` : `<button class="btn sm del" data-ev="${e.i}">Hapus</button>`}</div>`).join('') || '<div class="note">Tidak ada jadwal.</div>';
}
$('#events').onclick = async e => { const b = e.target.closest('[data-ev]'); if (!b) return; EV.splice(+b.dataset.ev, 1); saveMeta(); renderEvents(); };
$('#addEvent').onclick = () => {
  openDlg('Tambah jadwal berita', `<div class="form"><label class="f">Tanggal (WIB)<input type="date" id="evD"></label><label class="f">Jam (WIB)<input type="time" id="evT" value="19:30"></label><label class="f" style="grid-column:1/-1">Nama berita<input id="evN" placeholder="mis. NFP, PCE, pidato Ketua Fed"></label></div><button class="btn pri" id="evSave" style="margin-top:12px">Simpan</button>`);
  $('#evSave').onclick = () => { const d = $('#evD').value, n = $('#evN').value.trim(); if (!d || !n) return toast('Isi tanggal dan nama'); EV.push({d, t: $('#evT').value || '00:00', n}); saveMeta(); dlg.close(); renderMarket(); };
};
$('#mRefresh').onclick = () => { Object.keys(cache).forEach(k => delete cache[k]); renderMarket(true); };

/* =========================================================
   SEKTOR
   ========================================================= */
const SECT = {
  'AI': 'FET TAO RENDER WLD VIRTUAL AIXBT ARKM GRASS IO PHA NMR AIO COOKIE GRIFFAIN SWARMS ZEREBRO GOAT ACT AVAAI KAITO SAHARA UAI CGPT AI16Z ALCH TURBO RECALL AIOT BLUAI SKYAI VANA PROVE ALLO',
  'Meme': 'DOGE 1000PEPE 1000SHIB 1000BONK WIF 1000FLOKI FARTCOIN TRUMP PENGU PNUT POPCAT MEW BRETT NEIRO MOODENG 1000CHEEMS BOME MEME USELESS JELLYJELLY PIPPIN CHILLGUY BANANAS31 1000SATS 1000RATS DOGS MELANIA 1MBABYDOGE BROCCOLI714 GIGGLE PEOPLE BULLA 1000LUNC HAJIMI PUMP',
  'Layer 1': 'BTC ETH SOL BNB XRP ADA AVAX DOT NEAR SUI APT TRX TON ATOM ICP ALGO HBAR XLM LTC BCH ETC SEI KAS INJ TIA EGLD FIL HYPE MON S BERA XTZ KAIA IOTA FLOW CELO NEO QTUM ZIL ONE MINA ROSE VET THETA KSM ZEC XMR DASH BSV RVN CFX CKB IOST ONT ZEN XVG STX XPL 0G SOMI',
  'Layer 2': 'ARB OP POL STRK ZK MANTA METIS IMX LINEA SCR TAIKO MOVE LSK SOPH ZRO W AXL STG CELR SKL BLAST MERL B2 HEMI',
  'DeFi': 'UNI AAVE CRV LDO PENDLE ENA JUP RAYSOL DYDX GMX SUSHI 1INCH COMP SKY SNX CAKE MORPHO EIGEN ETHFI AERO JTO COW EUL RESOLV SYRUP LISTA HAEDAL DEXE YFI UMA RUNE ORCA DRIFT KMNO FLUID ASTER AVNT USUAL FF SPK WLFI BANK',
  'RWA': 'ONDO PLUME OM MANTRA CFG POLYX TRU LIT',
  'Gaming & NFT': 'AXS SAND MANA GALA APE PIXEL BIGTIME ILV YGG SUPER MAGIC PORTAL XAI ALICE GMT ENJ BEAMX NOT HMSTR CATI MAVIA ACE BLUR ANIME',
  'Infra & Oracle': 'LINK PYTH API3 BAND GRT TRB AR STORJ ANKR RLC AKT THE SSV ENS ICNT WAL NIL'
};
const SEC_OF = {}; Object.entries(SECT).forEach(([k, v]) => v.split(' ').forEach(c => SEC_OF[c] = SEC_OF[c] || k));
async function renderSector(force) {
  try {
    if (force) Object.keys(cache).forEach(k => delete cache[k]);
    const tk = await tickers(), map = {};
    tk.forEach(t => { if (!t.symbol.endsWith('USDT')) return; const b = t.symbol.slice(0, -4), sec = SEC_OF[b]; if (!sec || +t.quoteVolume < 1e6) return; (map[sec] = map[sec] || []).push({b, ch: +t.priceChangePercent, v: +t.quoteVolume}); });
    const scan = LS.get('scan', null), upSet = scan ? new Set(scan.rows.filter(r => r.m2 && r.m2.up).map(r => r.b)) : null;
    const rows = Object.entries(map).map(([k, a]) => ({k, a, avg: a.reduce((s, x) => s + x.ch, 0) / a.length, vw: a.reduce((s, x) => s + x.ch * x.v, 0) / a.reduce((s, x) => s + x.v, 0), green: a.filter(x => x.ch > 0).length, upT: upSet ? a.filter(x => upSet.has(x.b)).length : null})).sort((a, b) => b.avg - a.avg);
    const mx = Math.max(1, ...rows.map(r => Math.abs(r.avg)));
    $('#sectorBars').innerHTML = rows.map(r => `<div class="row" style="gap:10px"><b style="width:130px">${esc(r.k)}</b><div style="flex:1;display:flex"><div style="width:50%;display:flex;justify-content:flex-end">${r.avg < 0 ? `<i style="display:block;height:16px;border-radius:4px;width:${-r.avg / mx * 100}%;background:var(--dn)"></i>` : ''}</div><div style="width:50%">${r.avg >= 0 ? `<i style="display:block;height:16px;border-radius:4px;width:${r.avg / mx * 100}%;background:var(--up)"></i>` : ''}</div></div><span class="${cls(r.avg)}" style="width:70px;text-align:right">${pct(r.avg, 2)}</span></div>`).join('');
    $('#sectorCards').innerHTML = rows.map(r => { const s = r.a.slice().sort((a, b) => b.ch - a.ch); return `<div class="card"><div class="row"><h3>${esc(r.k)}</h3><span class="${cls(r.avg)}">${pct(r.avg, 2)}</span></div><p class="note">${r.green}/${r.a.length} koin hijau · tertimbang volume ${pct(r.vw, 2)}${r.upT != null ? ` · ${r.upT} uptrend H2 (scan terakhir)` : ''}</p><div class="list">${s.slice(0, 3).map(x => `<div class="row"><span>${esc(x.b)}</span><span class="up">${pct(x.ch)}</span></div>`).join('')}${s.slice(-2).reverse().map(x => `<div class="row"><span>${esc(x.b)}</span><span class="${cls(x.ch)}">${pct(x.ch)}</span></div>`).join('')}</div></div>`; }).join('');
  } catch (e) { $('#sectorBars').innerHTML = apiErr(e); }
}
$('#sRefresh').onclick = () => renderSector(true);

/* =========================================================
   SCREENER
   ========================================================= */
let scFilter = 'all', scanning = false;
const KCACHE = {};
const LABELS = {siapL: ['Siap long', 'g'], pantauL: ['Pantau long', ''], cross: ['Baru cross', 'y'], siapS: ['Siap short', 'r'], pantauS: ['Pantau short', ''], pump: ['Pump / jauh', 'y'], skip: ['Skip', '']};
function labelOf(m2, m4) {
  if (!m2) return 'skip';
  if (m2.up) {
    if (m2.dE50 > 8 || m2.ch5 > 40) return 'pump';
    if (m2.cross != null && m2.cross <= 12 && m2.dE50 < 5) return 'cross';
    if (m2.dE50 >= -1.5 && m2.dE50 <= 3.5 && m2.rng <= 9 && m4 && m4.up && m4.dE200 > 0) return 'siapL';
    return 'pantauL';
  }
  if (m2.dE50 <= 0.5 && m2.dE50 >= -4 && m2.rng <= 8) return (m4 && !m4.up && m4.dE200 < 0) ? 'siapS' : 'pantauS';
  return 'skip';
}
const tier = v => v >= 15e6 ? ['1%', 'g'] : v >= 3e6 ? ['0,5%', 'y'] : ['Skip', 'r'];
async function pool(items, n, fn, prog) {
  let i = 0, done = 0; const out = [];
  await Promise.all(Array.from({length: n}, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = {err: e.message, ...items[k]}; } done++; prog && prog(done, items.length); } }));
  return out;
}
async function runScan() {
  if (scanning) return; scanning = true;
  const min = +$('#scVol').value, btn = $('#scRun'); btn.disabled = true; btn.textContent = 'Scanning…';
  try {
    $('#scProg').textContent = 'Mengambil daftar koin…';
    const [info, tk] = await Promise.all([exInfo(), getJ(API + '/fapi/v1/ticker/24hr', 0)]);
    const ok = new Map(info.filter(isCrypto).map(x => [x.s, x]));
    const list = tk.filter(t => ok.has(t.symbol) && +t.quoteVolume >= min).map(t => ({s: t.symbol, b: ok.get(t.symbol).b, v: +t.quoteVolume, ch: +t.priceChangePercent, ob: ok.get(t.symbol).ob})).sort((a, b) => b.v - a.v);
    const fetchOne = async x => {
      for (let a = 0; a < 3; a++) { try { const k = await klines(x.s, '2h', 300); if (k.length >= 210) return k; } catch (e) { await new Promise(r => setTimeout(r, 600)); } }
      throw new Error('gagal muat');
    };
    const rows = await pool(list, 6, async x => {
      const k2 = await fetchOne(x); KCACHE[x.s + '2h'] = k2;
      const m2 = metrics(k2);
      let m4 = null;
      if (m2 && (m2.up || m2.dE50 > -4)) { try { const k4 = await klines(x.s, '4h', 300); KCACHE[x.s + '4h'] = k4; m4 = metrics(k4); } catch (e) {} }
      return {...x, m2, m4, lab: labelOf(m2, m4)};
    }, (d, t) => $('#scProg').textContent = `Membaca chart ${d} dari ${t} koin…`);
    const failed = rows.filter(r => r.err).map(r => r.b);
    LS.set('scan', {t: Date.now(), min, rows: rows.filter(r => !r.err), failed});
    $('#scProg').textContent = `Selesai: ${rows.length - failed.length} koin dibaca${failed.length ? ', gagal: ' + failed.join(', ') : ', tidak ada yang gagal'}.`;
  } catch (e) { $('#scProg').innerHTML = apiErr(e); }
  scanning = false; btn.disabled = false; btn.textContent = 'Scan sekarang';
  drawScan();
}
function renderScreener() {
  const sc = LS.get('scan', null);
  $('#scFilter').innerHTML = [['all', 'Semua'], ['siap', 'Siap'], ['long', 'Long'], ['short', 'Short'], ['watch', '★ Watchlist']].map(([k, l]) => `<button class="chip ${k === scFilter ? 'on' : ''}" data-f="${k}">${l}</button>`).join('');
  const v = btcVerdict(BTC), ns = newsStatus();
  $('#scBanner').innerHTML = `<div class="banner ${v.c}"><b>Filter BTC:</b> ${esc(v.txt)} <span class="note">${ns.block ? '· ' + esc(ns.txt) + ' → tidak ada order baru.' : ''}</span></div>`;
  if (!BTC) loadBTC().then(() => cur === 'screener' && renderScreener()).catch(() => {});
  if (sc) $('#scProg').textContent = `Scan terakhir ${new Date(sc.t).toLocaleString('id-ID', {dateStyle: 'medium', timeStyle: 'short'})} · ${sc.rows.length} koin (vol ≥ ${big(sc.min)})${sc.failed && sc.failed.length ? ' · gagal: ' + sc.failed.join(', ') : ''}.`;
  drawScan();
}
function drawScan() {
  const sc = LS.get('scan', null), tb = $('#scTable tbody');
  if (!sc) { tb.innerHTML = ''; $('#scEmpty').hidden = false; return; }
  const q = $('#scSearch').value.trim().toUpperCase(), order = ['siapL', 'siapS', 'cross', 'pantauL', 'pantauS', 'pump', 'skip'];
  let rows = sc.rows.filter(r => !q || r.b.includes(q));
  if (scFilter === 'siap') rows = rows.filter(r => r.lab === 'siapL' || r.lab === 'siapS');
  if (scFilter === 'long') rows = rows.filter(r => ['siapL', 'pantauL', 'cross'].includes(r.lab));
  if (scFilter === 'short') rows = rows.filter(r => ['siapS', 'pantauS'].includes(r.lab));
  if (scFilter === 'watch') rows = rows.filter(r => W.includes(r.b));
  rows.sort((a, b) => order.indexOf(a.lab) - order.indexOf(b.lab) || b.v - a.v);
  $('#scEmpty').hidden = rows.length > 0; $('#scEmpty').textContent = rows.length ? '' : 'Tidak ada koin di filter ini.';
  const now = Date.now();
  tb.innerHTML = rows.slice(0, 400).map(r => { const m = r.m2, L = LABELS[r.lab], ti = tier(r.v), isNew = r.ob && now - r.ob < 90 * 864e5; return `<tr class="click" data-s="${esc(r.s)}">
    <td><button class="btn sm ghost" data-w="${esc(r.b)}" aria-label="Watchlist">${W.includes(r.b) ? '★' : '☆'}</button></td>
    <td class="name"><b>${esc(r.b)}</b>${isNew ? ' <span class="tag y">baru</span>' : ''}</td>
    <td><span class="tag ${L[1]}">${L[0]}</span></td>
    <td class="n">${big(r.v)}</td><td class="n ${cls(r.ch)}">${pct(r.ch)}</td>
    <td>${m ? `<span class="tag ${m.up ? 'g' : 'r'}">${m.up ? '50 > 200' : '50 < 200'}</span>${m.cross != null && m.cross <= 24 ? ` <span class="note">${m.cross} bar</span>` : ''}` : '–'}</td>
    <td class="n">${m ? pct(m.dE50) : '–'}</td><td class="n">${m ? n2(m.rng, 1) + '%' : '–'}</td><td class="n ${m ? cls(m.ch5) : ''}">${m ? pct(m.ch5) : '–'}</td>
    <td>${r.m4 ? `<span class="tag ${r.m4.up ? 'g' : 'r'}">${trendOf(r.m4)}</span>` : '<span class="note">–</span>'}</td>
    <td><span class="tag ${ti[1]}">${ti[0]}</span></td></tr>`; }).join('');
}
$('#scRun').onclick = runScan;
$('#scSearch').oninput = drawScan;
$('#scFilter').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; scFilter = b.dataset.f; $$('#scFilter .chip').forEach(c => c.classList.toggle('on', c === b)); drawScan(); };
$('#scTable').onclick = e => {
  const w = e.target.closest('[data-w]');
  if (w) { e.stopPropagation(); const b = w.dataset.w; W = W.includes(b) ? W.filter(x => x !== b) : W.concat(b); saveMeta(); drawScan(); return; }
  const tr = e.target.closest('tr[data-s]'); if (tr) coinDetail(tr.dataset.s);
};
async function coinDetail(sym, tf = '2h') {
  const sc = LS.get('scan', {rows: []}), r = sc.rows.find(x => x.s === sym) || {s: sym, b: sym.replace('USDT', '')};
  const L = LABELS[r.lab] || ['–', ''];
  openDlg(r.b + ' / USDT perpetual', `<div class="chips" style="margin-bottom:8px"><span class="tag ${L[1]}">${L[0]}</span>${r.v ? `<span class="tag">${big(r.v)}</span><span class="tag ${tier(r.v)[1]}">Risk ${tier(r.v)[0]}</span>` : ''}<span style="flex:1"></span><button class="chip ${tf === '2h' ? 'on' : ''}" data-tf="2h">H2</button><button class="chip ${tf === '4h' ? 'on' : ''}" data-tf="4h">H4</button><button class="chip ${tf === '1h' ? 'on' : ''}" data-tf="1h">H1</button></div>
    <svg id="cdChart" width="100%" height="300" role="img" aria-label="Chart ${esc(r.b)}"></svg>
    <div class="chips" style="margin:8px 0 14px"><a class="btn sm" href="https://www.tradingview.com/chart/?symbol=BINANCE:${esc(sym)}.P" target="_blank" rel="noopener">Buka di TradingView</a><a class="btn sm" href="https://www.binance.com/en/futures/${esc(sym)}" target="_blank" rel="noopener">Buka di Binance</a><button class="btn sm" id="cdLog">Catat di jurnal</button></div>
    <h3>Hitung entry</h3><div class="form" id="cdCalc" style="margin-top:8px"></div><div id="cdOut" class="list" style="margin-top:10px"></div>`);
  $$('#dlgBody [data-tf]').forEach(b => b.onclick = () => coinDetail(sym, b.dataset.tf));
  try { const k = KCACHE[sym + tf] || await klines(sym, tf, 300); KCACHE[sym + tf] = k; drawCandles($('#cdChart'), k, 120); calcForm('#cdCalc', '#cdOut', k[k.length - 1].c, r); }
  catch (e) { $('#cdChart').outerHTML = apiErr(e); }
  $('#cdLog').onclick = () => { const v = id => +($('#cdCalc [name=' + id + ']') || {}).value || null; tradeForm({pair: r.b, side: v('e') && v('sl') && v('sl') > v('e') ? 'short' : 'long', rr: calcState.rr ? +calcState.rr.toFixed(2) : null, risk: calcState.risk ? +calcState.risk.toFixed(2) : null, status: 'open', tf: 'H4'}); };
}
let calcState = {};
function calcForm(box, out, last, r) {
  const f = $(box);
  f.innerHTML = `<label class="f">Modal (USD)<input name="cap" type="number" step="0.01" value="${S.cap}"></label><label class="f">Risk %<input name="rk" type="number" step="0.1" value="${r && r.v && r.v < 15e6 ? Math.min(S.risk, 0.5) : S.risk}"></label><label class="f">Entry<input name="e" type="number" step="any" value="${last ? +last.toPrecision(5) : ''}"></label><label class="f">Stop loss<input name="sl" type="number" step="any"></label><label class="f">Take profit<input name="tp" type="number" step="any"></label><label class="f">Fee (USD)<input name="fee" type="number" step="0.01" value="${S.fee}"></label>`;
  const go = () => {
    const g = n => parseFloat(f.querySelector(`[name=${n}]`).value);
    const cap = g('cap'), rk = g('rk'), e = g('e'), sl = g('sl'), tp = g('tp'), fee = g('fee') || 0;
    const risk = cap * rk / 100, slp = e && sl ? Math.abs(e - sl) / e * 100 : null, size = slp ? (risk - fee) / (slp / 100) : null;
    const rr = e && sl && tp ? Math.abs(tp - e) / Math.abs(e - sl) : null, side = e && sl ? (sl < e ? 'Long' : 'Short') : '';
    calcState = {risk, rr};
    const v = btcVerdict(BTC), ns = newsStatus(), warn = [];
    if (rr != null && rr < 3) warn.push('RR di bawah 3: skip sesuai trade plan.');
    if (r && r.v && r.v < 3e6) warn.push('Volume di bawah $3 juta: skip.');
    if (side === 'Long' && v.dir === 'down') warn.push('BTC turun: tidak ada long.');
    if (ns.block) warn.push(ns.txt + ' → tidak ada order baru.');
    const st = stats(sortT(T)); if (st.curL >= 3) warn.push(`Kamu sedang ${st.curL} loss beruntun: masa istirahat.`);
    if (slp != null && slp < 0.6) warn.push('SL sangat dekat (< 0,6%): beri jarak dari zona.');
    $(out).innerHTML = (slp ? `<div class="kpis" style="margin:0"><div class="kpi"><span>Risk</span><b>${usd(risk)}</b><small>${side}</small></div><div class="kpi"><span>Jarak SL</span><b>${n2(slp, 2)}%</b></div><div class="kpi"><span>Ukuran posisi</span><b>${usd(size)}</b><small>≈ ${n2(size / e, size / e > 100 ? 0 : 3)} koin</small></div><div class="kpi"><span>RR</span><b class="${rr >= 3 ? 'up' : 'dn'}">${rr ? n2(rr, 2) : '–'}</b><small>${rr ? 'target ' + usd(risk * rr) : 'isi TP'}</small></div></div>
      <p class="note">Margin di leverage 10x: ${usd(size / 10)} · 20x: ${usd(size / 20)}. Leverage tidak mengubah rugi kalau kena SL, yang menentukan adalah ukuran posisi.</p>` : '<p class="note">Isi entry dan stop loss.</p>') +
      warn.map(w => `<div class="banner r" style="margin:0">${esc(w)}</div>`).join('') +
      (slp ? '<div class="banner" style="margin:0">Setelah order terisi penuh: pasang SL lewat <b>Position TP/SL</b> (Stop Market). Kalau menutup manual sebelum order penuh, batalkan sisa order di Open Orders.</div>' : '');
  };
  f.oninput = go; go();
}

/* =========================================================
   JURNAL
   ========================================================= */
function renderJournal() {
  const yS = $('#jYear'), mS = $('#jMonth');
  if (!yS.options.length) { fillYearMonth(yS, mS); const has = T.some(t => (t.entry || '').startsWith(yS.value)); if (!has) yS.value = ''; }
  const y = yS.value, m = mS.value, st = $('#jStatus').value, q = $('#jSearch').value.trim().toUpperCase();
  const list = filtered(y, m).filter(t => (!st || t.status === st) && (!q || (t.pair || '').toUpperCase().includes(q))).reverse();
  const s = stats(list);
  $('#jSub').textContent = `${list.length} trade · net ${usd(s.net)} · ${sgn(s.totR, 2)}R`;
  $('#jEmpty').hidden = list.length > 0;
  $('#jTable tbody').innerHTML = list.map(t => { const r = R(t), ck = (t.ck || []).filter(v => v != null), okN = ck.filter(Boolean).length; return `<tr class="click" data-id="${esc(t.id)}">
    <td>${esc((t.entry || '').slice(0, 10))}</td><td class="name"><b>${esc(t.pair)}</b></td><td>${t.side === 'short' ? '<span class="tag r">Short</span>' : '<span class="tag g">Long</span>'}</td>
    <td><span class="tag ${t.status === 'win' ? 'g' : t.status === 'loss' ? 'r' : t.status === 'open' ? 'k' : ''}">${esc((t.status || '').toUpperCase())}</span></td><td>${esc(t.tf)}</td>
    <td class="n">${t.rr ?? '–'}</td><td class="n">${t.risk != null ? n2(t.risk) : '–'}</td><td class="n ${cls(t.net)}">${t.status === 'open' ? '–' : usd(t.net)}</td><td class="n ${cls(r)}">${r == null || t.status === 'open' ? '–' : sgn(r, 2)}</td>
    <td>${ck.length ? `<span class="tag ${okN === ck.length ? 'g' : 'r'}">${okN}/${ck.length}</span>` : '–'}</td><td style="max-width:260px;overflow:hidden;text-overflow:ellipsis">${esc(t.note)}</td></tr>`; }).join('');
}
['#jYear', '#jMonth', '#jStatus'].forEach(id => $(id).onchange = renderJournal);
$('#jSearch').oninput = renderJournal;
$('#jTable').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) tradeForm(T.find(t => t.id === tr.dataset.id)); };
$('#jAdd').onclick = () => tradeForm({});
function tradeForm(t0) {
  const t = Object.assign({id: '', status: 'open', side: 'long', ex: 'Binance', strat: 'Trend Continue', tf: 'H4', grade: 'A+', ck: [], entry: '', exit: ''}, t0);
  const isNew = !t.id;
  if (!t.entry) { const d = wibNow(); t.entry = localDay(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  const opt = (arr, v) => arr.map(a => `<option value="${esc(a[0])}" ${a[0] === v ? 'selected' : ''}>${esc(a[1])}</option>`).join('');
  openDlg(isNew ? 'Trade baru' : 'Edit trade ' + t.pair, `<form id="tf"><div class="form">
    <label class="f">Koin<input name="pair" required value="${esc(t.pair || '')}" placeholder="mis. ZEREBRO" autocapitalize="characters"></label>
    <label class="f">Posisi<select name="side">${opt([['long', 'Long'], ['short', 'Short']], t.side)}</select></label>
    <label class="f">Status<select name="status">${opt([['open', 'Open'], ['win', 'Win'], ['loss', 'Loss'], ['bep', 'BEP']], t.status)}</select></label>
    <label class="f">Label setup<select name="grade">${opt([['A+', 'A+'], ['B', 'B'], ['Flip', 'Flip'], ['', 'Lainnya']], t.grade)}</select></label>
    <label class="f">Entry (WIB)<input name="entry" type="datetime-local" value="${esc(t.entry)}"></label>
    <label class="f">Exit (WIB)<input name="exit" type="datetime-local" value="${esc(t.exit || '')}"></label>
    <label class="f">Timeframe entry<select name="tf">${opt([['H4', 'H4'], ['H2', 'H2'], ['H1', 'H1'], ['M15', 'M15'], ['M5', 'M5']], t.tf)}</select></label>
    <label class="f">Strategi<input name="strat" value="${esc(t.strat || '')}"></label>
    <label class="f">Exchange<input name="ex" value="${esc(t.ex || '')}"></label>
    <label class="f">Risk (USD, 1R)<input name="risk" type="number" step="0.01" value="${t.risk ?? (S.cap * S.risk / 100).toFixed(2)}"></label>
    <label class="f">RR rencana<input name="rr" type="number" step="0.01" value="${t.rr ?? ''}"></label>
    <label class="f">Leverage<input name="lev" value="${esc(t.lev || '')}" placeholder="mis. 20x"></label>
    <label class="f">Gross PnL (USD)<input name="gross" type="number" step="0.01" value="${t.gross ?? ''}"></label>
    <label class="f">Fee (USD)<input name="fee" type="number" step="0.01" value="${t.fee ?? ''}"></label>
    <label class="f">Net PnL (USD)<input name="net" type="number" step="0.01" value="${t.net ?? ''}" placeholder="otomatis: gross − fee"></label>
    <label class="f">Link screenshot<input name="img" value="${esc(t.img || '')}" placeholder="https://…"></label>
  </div>
  <h3 style="margin:14px 0 8px">Checklist trade plan</h3><div class="grid g2" style="gap:6px">${CK.map((c, i) => `<label class="ck"><input type="checkbox" name="ck${i}" ${t.ck && t.ck[i] ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div>
  <label class="f" style="margin-top:12px">Analisis / catatan<textarea name="note" placeholder="Kenapa masuk, apa yang benar, apa yang salah">${esc(t.note || '')}</textarea></label>
  ${t.img && /^https:\/\//.test(t.img) ? `<p><a href="${esc(t.img)}" target="_blank" rel="noopener">Lihat screenshot</a></p>` : ''}
  <div class="chips" style="margin-top:14px"><button class="btn pri" type="submit">Simpan</button>${isNew ? '' : '<button class="btn del" type="button" id="tfDel">Hapus</button>'}<button class="btn" type="button" id="tfCancel">Batal</button></div></form>`);
  const f = $('#tf');
  $('#tfCancel').onclick = () => dlg.close();
  if (!isNew) $('#tfDel').onclick = async () => { if (await ask('Hapus trade ' + t.pair + ' tanggal ' + t.entry.slice(0, 10) + '? Tidak bisa dikembalikan.', 'Hapus')) { delTrade(t.id); toast('Trade dihapus'); render(); } };
  f.onsubmit = e => {
    e.preventDefault();
    const g = n => f.elements[n].value, num = n => g(n) === '' ? null : +g(n);
    const old = t.ck || [];
    const nt = {id: t.id || 't' + Date.now().toString(36), pair: g('pair').trim().toUpperCase().replace(/USDT(\.P)?$/, ''), side: g('side'), status: g('status'), grade: g('grade'), entry: g('entry'), exit: g('exit'), tf: g('tf'), strat: g('strat'), ex: g('ex'),
      risk: num('risk'), rr: num('rr'), lev: g('lev'), gross: num('gross'), fee: num('fee'), net: num('net'), img: g('img').trim(), note: g('note'),
      ck: CK.map((c, i) => f.elements['ck' + i].checked ? true : (!isNew && old[i] == null ? null : false))};
    if (nt.net == null && nt.gross != null) nt.net = +(nt.gross - (nt.fee || 0)).toFixed(4);
    if (nt.status !== 'open' && nt.net == null) return toast('Isi Net PnL atau Gross PnL dulu');
    saveTrade(nt); dlg.close(); toast('Trade disimpan'); render();
  };
}
const CSV_COLS = ['id', 'entry', 'exit', 'pair', 'side', 'status', 'grade', 'tf', 'strat', 'ex', 'risk', 'rr', 'lev', 'gross', 'fee', 'net', 'note', 'img'];
const toCSV = list => [CSV_COLS.concat(CK.map((c, i) => 'ck' + (i + 1))).join(',')].concat(list.map(t => CSV_COLS.map(k => t[k]).concat(CK.map((c, i) => t.ck ? t.ck[i] : '')).map(v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(','))).join('\n');
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
$('#jExport').onclick = () => download('jurnal-' + localDay() + '.csv', '\ufeff' + toCSV(sortT(T)), 'text/csv');
function parseCSV(text) {
  const rows = []; let row = [], v = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { v += '"'; i++; } else if (c === '"') q = false; else v += c; } else if (c === '"') q = true; else if (c === ',') { row.push(v); v = ''; } else if (c === '\n') { row.push(v.replace(/\r$/, '')); rows.push(row); row = []; v = ''; } else v += c; }
  if (v || row.length) { row.push(v); rows.push(row); }
  return rows;
}

/* =========================================================
   RUTINITAS
   ========================================================= */
const MORNING = ['Cek arah BTC H2 dan H4', 'Cek kalender berita (H-1 / hari H = tidak order)', 'Bukan masa istirahat (3 loss beruntun)', 'Tidur cukup (≥ 6 jam)', 'Tidak sedang ingin balas rugi'];
const MOODS = ['Tenang', 'Fokus', 'Semangat', 'Cemas', 'FOMO', 'Kesal', 'Capek', 'Terlalu pede', 'Mau balas loss'];
function renderRoutine() {
  const day = wibDay(), h = H[day] || {c: [], mood: []}, v = btcVerdict(BTC), ns = newsStatus(), st = stats(sortT(T));
  const todayT = T.filter(t => (t.entry || '').startsWith(day)), todayR = todayT.filter(closed).reduce((s, t) => s + (R(t) || 0), 0);
  const wk = new Date(parseDay(day).getTime() - ((parseDay(day).getDay() + 6) % 7) * 864e5), wkS = localDay(wk);
  const weekR = T.filter(t => closed(t) && t.entry.slice(0, 10) >= wkS).reduce((s, t) => s + (R(t) || 0), 0);
  const bad = h.mood && h.mood.some(m => ['Cemas', 'FOMO', 'Kesal', 'Capek', 'Terlalu pede', 'Mau balas loss'].includes(m));
  const stop = ns.block || st.curL >= 3 || todayR <= -2 || weekR <= -5 || todayT.length >= 3;
  $('#rSub').textContent = fmtDay(day) + ' (WIB)';
  $('#rBanner').innerHTML = `<div class="banner ${stop ? 'r' : bad ? 'y' : 'g'}"><b>${stop ? 'Hari ini: jangan buka posisi baru.' : bad ? 'Boleh trading, tapi kurangi risk ke 0,5%.' : 'Boleh trading sesuai plan.'}</b><span>${[ns.block ? ns.txt : '', st.curL >= 3 ? st.curL + ' loss beruntun: istirahat dulu.' : '', todayR <= -2 ? 'Batas rugi harian −2R tercapai.' : '', weekR <= -5 ? 'Batas rugi mingguan −5R tercapai.' : '', todayT.length >= 3 ? 'Sudah 3 trade hari ini.' : ''].filter(Boolean).map(esc).join(' ')}</span></div>`;
  $('#rChecklist').innerHTML = MORNING.map((m, i) => `<label class="ck"><input type="checkbox" data-c="${i}" ${h.c[i] ? 'checked' : ''}> <span>${esc(m)}${i === 0 && BTC ? `<br><span class="note">${esc(v.txt)}</span>` : ''}${i === 1 ? `<br><span class="note">${esc(ns.txt)}</span>` : ''}</span></label>`).join('') +
    `<h3 style="margin-top:6px">Kondisi emosi</h3><div class="chips">${MOODS.map(m => `<button class="chip ${h.mood && h.mood.includes(m) ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    <label class="f">Catatan hari ini<textarea id="rNote" placeholder="Rencana, review akhir hari">${esc(h.note || '')}</textarea></label>`;
  const g = (k, val, lim, ok, note) => `<div class="row"><span>${k}</span><b class="${ok ? 'up' : 'dn'}">${val}</b></div>${lim != null ? `<div class="barh"><i style="width:${Math.min(100, lim)}%;background:${ok ? 'var(--acc)' : 'var(--dn)'}"></i></div>` : ''}<div class="note" style="margin-top:-4px">${note}</div>`;
  $('#rGuard').innerHTML = g('Trade hari ini', todayT.length + ' / 3', todayT.length / 3 * 100, todayT.length < 3, 'Maksimal 3 trade per hari.') +
    g('R hari ini', sgn(todayR, 2) + 'R', Math.abs(Math.min(0, todayR)) / 2 * 100, todayR > -2, 'Stop trading kalau rugi −2R hari ini.') +
    g('R minggu ini', sgn(weekR, 2) + 'R', Math.abs(Math.min(0, weekR)) / 5 * 100, weekR > -5, 'Stop sampai Senin kalau rugi −5R minggu ini.') +
    g('Loss beruntun', String(st.curL), st.curL / 3 * 100, st.curL < 3, '3 loss beruntun = masa istirahat, review jurnal dulu.');
  calcForm('#calc', '#calcOut', null, null);
  $('#rules').innerHTML = [
    ['Tren', 'H2: EMA 50 di atas EMA 200 (short: kebalikannya). Harga dekat EMA 50, tidak parabolik.'],
    ['Pola', 'Flag / wedge / triangle rapi, menyempit ≥ 1 hari, duduk di atas zona flip (bekas resistance jadi support).'],
    ['Konfirmasi', 'Puncak besar terakhir ditembus dengan body close. Entry di retest setelah H4 close bullish engulfing.'],
    ['SL dan TP', 'SL sedikit di bawah zona, beri jarak. TP di resistance berikutnya. RR minimal 3, dihitung dengan angka.'],
    ['Resistance di jalan', 'Sudah ditembus body close lalu bertahan = lemah, boleh. Hanya wick, belum ditembus, atau EMA 200 H4 di atas entry = kuat, skip.'],
    ['Zona', 'Zona ramai = skip, kecuali harga keluar dengan candle tegas lalu pullback rapi di atas atap range.'],
    ['Volume', '≥ $15 juta: risk 1%. $3–15 juta: risk 0,5%. < $3 juta: skip.'],
    ['Filter', 'BTC turun = utamakan short. H-1 dan hari H berita besar = tidak ada order baru. 3 loss beruntun = istirahat.'],
    ['Eksekusi', 'Setelah terisi penuh, SL lewat Position TP/SL (Stop Market). Tutup manual sebelum penuh = batalkan sisa order.']
  ].map(r => `<div><b>${esc(r[0])}</b><div class="note">${esc(r[1])}</div></div>`).join('');
}
$('#rChecklist').addEventListener('change', e => { const c = e.target.closest('[data-c]'); if (!c) return; const day = wibDay(); H[day] = H[day] || {c: [], mood: []}; H[day].c[+c.dataset.c] = c.checked; saveMeta(); });
$('#rChecklist').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; const day = wibDay(); H[day] = H[day] || {c: [], mood: []}; const m = b.dataset.m; H[day].mood = H[day].mood.includes(m) ? H[day].mood.filter(x => x !== m) : H[day].mood.concat(m); saveMeta(); renderRoutine(); });
$('#rChecklist').addEventListener('input', e => { if (e.target.id !== 'rNote') return; const day = wibDay(); H[day] = H[day] || {c: [], mood: []}; H[day].note = e.target.value; saveMeta(); });

/* =========================================================
   PENGATURAN
   ========================================================= */
function renderSettings() {
  $('#sCap').value = S.cap; $('#sRisk').value = S.risk; $('#sFee').value = S.fee; $('#sTarget').value = S.target; $('#sStart').value = S.start; $('#sIdr').value = S.idr;
  $('#sUrl').value = S.url; $('#sKey').value = S.key;
  $('#themeChips').innerHTML = [['', 'Ikuti perangkat'], ['light', 'Terang'], ['dark', 'Gelap']].map(([k, l]) => `<button class="chip ${S.theme === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('');
  $('#sMsg').textContent = S.url ? (Q.length ? Q.length + ' perubahan menunggu dikirim.' : 'Tersambung.') : 'Belum tersambung: data hanya tersimpan di perangkat ini.';
}
$('#sSave').onclick = () => { S.cap = +$('#sCap').value || S.cap; S.risk = +$('#sRisk').value || S.risk; S.fee = +$('#sFee').value; S.target = +$('#sTarget').value; S.start = +$('#sStart').value || S.start; S.idr = +$('#sIdr').value || S.idr; saveMeta(); toast('Pengaturan disimpan'); };
$('#themeChips').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; S.theme = b.dataset.t; applyTheme(); saveMeta(); renderSettings(); };
$('#sConnect').onclick = async () => {
  S.url = $('#sUrl').value.trim(); S.key = $('#sKey').value.trim(); saveLocal();
  if (!/^https:\/\/script\.google\.com\//.test(S.url)) { $('#sMsg').textContent = 'Link harus diawali https://script.google.com/'; return; }
  $('#sMsg').textContent = 'Menghubungkan…';
  try {
    const j = await api('list');
    if (j.trades && j.trades.length) { $('#sMsg').textContent = `Tersambung. Sheet berisi ${j.trades.length} trade.`; await pull(true); }
    else { $('#sMsg').textContent = 'Tersambung. Sheet masih kosong, mengirim data dari perangkat ini…'; await api('replace', {trades: T}); await api('meta', {meta: metaObj()}); $('#sMsg').textContent = `Tersambung. ${T.length} trade dikirim ke Sheet.`; }
    Q = []; LS.set('queue', Q); setSync('Tersinkron', 'ok');
  } catch (e) { $('#sMsg').textContent = 'Gagal: ' + e.message + '. Cek link, kunci, dan akses "Siapa saja" di Apps Script.'; setSync('Gagal sinkron', 'err'); }
};
$('#sPush').onclick = async () => { if (!S.url) return toast('Sambungkan dulu'); if (!await ask('Timpa semua data di Google Sheet dengan data di perangkat ini (' + T.length + ' trade)?', 'Timpa Sheet')) return; try { await api('replace', {trades: T}); await api('meta', {meta: metaObj()}); Q = []; LS.set('queue', Q); toast('Semua data terkirim'); setSync('Tersinkron', 'ok'); } catch (e) { toast('Gagal: ' + e.message); } };
$('#sPull').onclick = async () => { if (!S.url) return toast('Sambungkan dulu'); if (!await ask('Ganti data di perangkat ini dengan data dari Google Sheet?', 'Ambil dari Sheet')) return; pull(); };
$('#bExport').onclick = () => download('arya-desk-cadangan-' + localDay() + '.json', JSON.stringify({v: 1, trades: T, meta: metaObj()}, null, 1), 'application/json');
$('#bImport').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); if (!Array.isArray(j.trades)) throw new Error('format salah');
    if (!await ask(`Pulihkan ${j.trades.length} trade dari file? Data di perangkat ini akan diganti.`, 'Pulihkan')) return;
    T = j.trades; if (j.meta) { W = j.meta.watch || W; H = j.meta.habit || H; EV = j.meta.events || EV; if (j.meta.settings) S = Object.assign({}, S, j.meta.settings, {url: S.url, key: S.key}); }
    saveLocal(); if (S.url) { queue({action: 'replace', payload: {trades: T}}); queue({action: 'meta', payload: {meta: metaObj()}}); }
    $('#bMsg').textContent = 'Dipulihkan: ' + T.length + ' trade.'; } catch (err) { $('#bMsg').textContent = 'Gagal membaca file: ' + err.message; }
  e.target.value = '';
};
$('#cImport').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const rows = parseCSV((await f.text()).replace(/^\ufeff/, '')).filter(r => r.length > 3), hd = rows.shift().map(h => h.trim());
    const add = rows.map(r => { const o = {}; hd.forEach((h, i) => o[h] = r[i]); const t = {ck: []}; CSV_COLS.forEach(k => { if (o[k] !== undefined) t[k] = ['risk', 'rr', 'gross', 'fee', 'net'].includes(k) ? (o[k] === '' ? null : +o[k]) : o[k]; }); CK.forEach((c, i) => { const v = o['ck' + (i + 1)]; t.ck[i] = v === 'true' ? true : v === 'false' ? false : null; }); t.id = t.id || 'c' + Math.random().toString(36).slice(2, 9); return t; }).filter(t => t.pair);
    if (!await ask(`Tambahkan / perbarui ${add.length} trade dari CSV?`, 'Impor')) return;
    add.forEach(t => { const i = T.findIndex(x => x.id === t.id); if (i >= 0) T[i] = t; else T.push(t); });
    saveLocal(); if (S.url) queue({action: 'replace', payload: {trades: T}});
    $('#bMsg').textContent = add.length + ' trade diimpor.';
  } catch (err) { $('#bMsg').textContent = 'Gagal membaca CSV: ' + err.message; }
  e.target.value = '';
};

/* ---------- start ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
route();
if (S.url) pull(true).then(flush); else setSync('Lokal');
addEventListener('online', flush);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (cur === 'dashboard') renderDash(); }, 250); });
}
