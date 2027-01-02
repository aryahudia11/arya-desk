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
let API = 'https://fapi.binance.com';
const MON = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const DAYS = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const CK = ['Pola rapi (flag/wedge/triangle) di H4','H4 sudah close, entry setelah close','Breakout valid di H4 (engulfing)','EMA 50 di atas EMA 200 (H2)','SL di bawah swing/ekor terakhir','Entry di body kotak / zona SnR','RR minimal 3 (dihitung dengan angka)','BTC searah dengan posisi','Bukan H-1 / hari H berita besar','SL lewat Position TP/SL, sisa order dibatalkan'];

/* ---------- state ---------- */
const DEF = {cap: 793, risk: 1, fee: 0.35, target: 3, start: 793, idr: 18000, url: '', key: '', theme: '', autoM: 5, autoS: 1, relay: '', cp: {start: '2027-01', eq0: 1051.18, topIdr: 5000000, topFrom: '2027-07', ret: 3, risk: 1, months: 36}, bal: 1082.87, balAt: '2027-01-02', dep: [{d: '2025-09-07', usd: 1000, idr: null, note: 'Deposit awal belajar trading (tanggal perkiraan, ubah kalau beda)'}, {d: '2026-10-01', usd: 277.75, idr: 5000000, note: 'BCA → Indodax → Binance'}, {d: '2026-11-01', usd: 275.23, idr: 5000000, note: 'BCA → Indodax → Binance'}]};
let S = Object.assign({}, DEF, LS.get('settings', {}));
if (S.relay && /^https:\/\//.test(S.relay)) API = S.relay.replace(/\/+$/, '');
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
const big = v => v >= 1e12 ? '$' + n2(v / 1e12, 2) + ' T' : v >= 1e9 ? '$' + n2(v / 1e9, 2) + ' M' : v >= 1e6 ? '$' + n2(v / 1e6, 1) + ' jt' : '$' + n2(v / 1e3, 0) + ' rb';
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
dlg.addEventListener('close', () => { if (typeof CD !== 'undefined') CD.sym = null; });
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
const metaObj = () => ({settings: Object.assign({}, S, {url: undefined, key: undefined}), watch: W, habit: H, events: EV, pb: PB, alerts: AL, hb: HB});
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
    if (Array.isArray(j.trades) && j.trades.length) { T = j.trades; setTimeout(() => { fixDates(); applyOrd(); applyPx(); }, 0); }
    if (j.meta) {
      const m = j.meta;
      if (m.settings) S = Object.assign({}, S, m.settings, {url: S.url, key: S.key});
      if (Array.isArray(m.watch)) W = m.watch;
      if (m.habit) H = m.habit;
      if (Array.isArray(m.events)) EV = m.events;
      if (Array.isArray(m.pb) && m.pb.length) { PB = m.pb; LS.set('pb', PB); }
      if (Array.isArray(m.alerts)) { AL = m.alerts; LS.set('alerts', AL); }
      if (Array.isArray(m.hb) && m.hb.length) { HB = m.hb; LS.set('hb', HB); }
    }
    saveLocal(); applyTheme(); setSync('Tersinkron', 'ok'); render();
    if (!silent) toast('Data diambil dari Google Sheet');
  } catch (e) { setSync('Gagal sinkron', 'err'); if (!silent) toast('Gagal: ' + e.message); }
}
const saveTrade = t => { const i = T.findIndex(x => x.id === t.id); if (i >= 0) T[i] = t; else T.push(t); saveLocal(); queue({action: 'upsert', payload: {trade: t}}); };

// Perbaikan tanggal sesuai Binance Position History (30 Des 2026). Hanya diterapkan kalau tanggal lama masih sama.
const DATEFIX = [
  ['t26-095', '2026-10-10T08:42', '2026-10-10T23:58', '2026-10-11T23:57'], ['t26-096', '2026-10-10T15:00', '2026-10-10T16:57', '2026-10-12T19:55'],
  ['t26-097', '2026-10-13T20:56', '2026-10-13T20:56', '2026-10-13T21:41'], ['t26-104', '2026-10-21T21:24', '2026-10-21T21:24', '2026-10-22T06:01'],
  ['t26-108', '2026-10-25T19:00', '2026-10-25T19:05', '2026-10-25T22:38'], ['t26-109', '2026-10-26T09:27', '2026-10-26T09:27', '2026-10-26T20:20'],
  ['t26-115', '2026-10-31T23:00', '2026-11-01T05:07', '2026-11-01T21:24'], ['t26-117', '2026-11-17T19:07', '2026-11-17T19:07', '2026-11-19T10:40'],
  ['t26-118', '2026-11-27T07:07', '2026-11-27T07:05', '2026-11-28T02:17'], ['t26-120', '2026-12-02T05:40', '2026-12-02T05:40', '2026-12-02T13:20'],
  ['t26-128', '2026-12-17T22:20', '2026-12-17T22:20', '2026-12-18T14:43'], ['t26-130', '2026-12-09T11:06', '2026-12-19T20:11', '2026-12-20T05:20'],
  ['t26-134', '2026-12-09T11:06', '2026-12-25T17:19', '2026-12-25T17:44'], ['t26-135', '2026-12-09T11:06', '2026-12-25T17:59', '2026-12-25T22:29']];
function fixDates() {
  let n = 0;
  DATEFIX.forEach(([id, oldE, e, x]) => { const t = T.find(z => z.id === id); if (!t || (t.entry || '').slice(0, 16) !== oldE) return; if (t.entry === e && t.exit === x) return; saveTrade(Object.assign({}, t, {entry: e, exit: x, updated: new Date().toISOString()})); n++; });
  if (n) { toast(`${n} tanggal trade diperbaiki sesuai riwayat Binance`); try { route(); } catch (e) {} }
  return n;
}

// Data dari Binance Order History (Sep 2025 – Okt 2026): harga asli, SL/TP dari order, koreksi koin/sisi/tanggal, dan trade 2025 yang belum tercatat.
const ORD = {"fix":{"t26-006":{"ep":0.005389,"xp":0.00560507,"qty":46947.0},"t26-008":{"ep":0.14901,"xp":0.14718,"qty":2201.0},"t26-007":{"ep":0.01122,"xp":0.01106,"qty":25311.0},"t26-009":{"ep":0.2505,"xp":0.25017546,"qty":754.0},"t26-010":{"ep":280.73,"xp":275.78,"qty":0.854},"t26-011":{"ep":2.214,"xp":2.181,"qty":117.54},"t26-012":{"ep":0.3163,"xp":0.3123,"qty":1024.3},"t26-013":{"ep":0.09007,"xp":0.08873602,"qty":3075.0,"entry":"2026-05-27T23:41","exit":"2026-05-28T04:44"},"t26-014":{"ep":0.0049776,"xp":0.00499392,"qty":42429.0},"t26-015":{"ep":1.981,"xp":2.066,"qty":43.9},"t26-016":{"ep":2.361,"xp":2.31840966,"qty":90.88},"t26-018":{"ep":0.0386,"xp":0.0380285,"qty":5715.0},"t26-017":{"ep":0.03228,"xp":0.03224472,"qty":6556.0},"t26-019":{"ep":1.9247,"xp":2.1033,"qty":69.6},"t26-020":{"ep":520.42,"xp":513.35666667,"qty":0.57},"t26-021":{"ep":0.19177,"xp":0.24432778,"qty":185.0},"t26-022":{"ep":0.4871,"xp":0.5562,"qty":130.0},"t26-023":{"ep":0.04507,"xp":0.04308186,"qty":2010.0},"t26-024":{"ep":1.6206,"xp":1.4576,"qty":53.6},"t26-025":{"ep":0.3208,"xp":0.3342,"qty":298.0},"t26-026":{"ep":67.2,"xp":67.01,"qty":2.58},"t26-027":{"ep":0.4925,"xp":0.4541,"qty":80.0},"t26-028":{"ep":0.1064,"xp":0.1027,"qty":1142.0},"t26-029":{"ep":0.01848,"xp":0.01826537,"qty":19053.0},"t26-030":{"ep":2.726,"xp":2.769,"qty":173.8},"t26-031":{"ep":0.6533,"xp":0.74689394,"qty":99.0},"t26-032":{"ep":0.008323,"xp":0.00831749,"qty":32515.0},"t26-033":{"ep":29.15,"xp":29.14,"qty":8.16},"t26-034":{"ep":0.01822913,"xp":0.0195,"qty":6348.0},"t26-035":{"ep":0.02787,"xp":0.02786738,"qty":12121.6},"t26-036":{"ep":0.07876,"xp":0.07523942,"qty":1152.6},"t26-038":{"ep":0.3958,"xp":0.4331,"qty":214.0},"t26-039":{"ep":0.07645692,"xp":0.07639,"qty":3635.0},"t26-040":{"ep":0.0003237,"xp":0.0003296,"qty":689570.0},"t26-041":{"ep":0.0001528,"xp":0.0001562,"qty":1176505.0},"t26-042":{"ep":0.41474561,"xp":0.41028198,"qty":888.0},"t26-043":{"ep":1.687,"xp":1.68605116,"qty":181.8},"t26-044":{"ep":8.828,"xp":8.64835426,"qty":22.3},"t26-045":{"ep":1.7577,"xp":1.758188,"qty":110.0},"t26-046":{"ep":25.7,"xp":25.73408,"qty":12.5},"t26-047":{"ep":0.00876366,"xp":0.00899,"qty":18099.0},"t26-048":{"ep":0.2106,"xp":0.20545765,"qty":784.0},"t26-049":{"ep":0.03822,"xp":0.04036,"qty":1860.0},"t26-050":{"ep":0.03717,"xp":0.03451378,"qty":1495.0},"t26-051":{"ep":0.47244,"xp":0.47406,"qty":138.0},"t26-052":{"ep":0.03063,"xp":0.03731,"qty":1785.0},"t26-053":{"ep":0.0202,"xp":0.02441,"qty":2898.0},"t26-054":{"ep":0.019905,"xp":0.01931323,"qty":6992.0},"t26-055":{"ep":0.0588,"xp":0.06095,"qty":1852.0,"entry":"2026-07-24T23:35"},"t26-056":{"ep":0.17087,"xp":0.17080515,"qty":1156.0},"t26-057":{"ep":0.1824,"xp":0.18002616,"qty":1739.0},"t26-058":{"ep":64848.3,"xp":64605.1,"qty":0.017},"t26-059":{"ep":0.01192,"xp":0.01175,"qty":28583.0},"t26-060":{"ep":0.389,"xp":0.4671,"qty":154.0,"exit":"2026-08-01T20:06"},"t26-062":{"ep":0.01346,"xp":0.01403,"qty":21046.0},"t26-063":{"ep":0.01601,"xp":0.01714786,"qty":11108.0},"t26-064":{"ep":0.02894,"xp":0.03241283,"qty":3539.0},"t26-065":{"ep":0.0368,"xp":0.03521,"qty":2878.0},"t26-066":{"ep":3.758,"xp":3.63647273,"qty":33.0},"t26-067":{"ep":0.08664,"xp":0.08529664,"qty":3175.0},"t26-068":{"ep":9.51,"xp":9.346,"qty":27.2},"t26-069":{"ep":0.04834,"xp":0.0452393,"qty":1230.0},"t26-070":{"ep":0.6879,"xp":0.73354675,"qty":263.1},"t26-071":{"ep":0.05752,"xp":0.06819,"qty":1162.5},"t26-072":{"ep":1355.82,"xp":1336.66,"qty":0.219},"t26-073":{"ep":6.696,"xp":6.855,"qty":75.4},"t26-075":{"ep":1207.52,"xp":1300.0,"qty":0.14},"t26-076":{"ep":0.2594,"xp":0.2914,"qty":341.9},"t26-077":{"ep":0.02331,"xp":0.02241,"qty":4444.0},"t26-078":{"ep":0.09061,"xp":0.08891,"qty":2353.0},"t26-079":{"ep":0.000565,"xp":0.0005465,"qty":216230.0},"t26-081":{"ep":0.5156,"xp":0.50160827,"qty":266.0},"t26-082":{"ep":0.018216,"xp":0.0176038,"qty":6655.0},"t26-083":{"ep":0.11384,"xp":0.10614623,"qty":520.0},"t26-084":{"ep":0.002788,"xp":0.00297565,"qty":65570.0},"t26-085":{"ep":1.235,"xp":1.17164,"qty":62.5},"t26-086":{"ep":0.6562,"xp":0.6403,"qty":275.0},"t26-088":{"ep":0.08716,"xp":0.09427682,"qty":1716.0,"entry":"2026-09-22T23:15","exit":"2026-09-23T00:01"},"t26-087":{"ep":0.08643,"xp":0.09197,"qty":2150.0,"entry":"2026-09-21T21:41","exit":"2026-09-23T06:20"},"t26-089":{"ep":0.4343,"xp":0.4127,"qty":195.0},"t26-090":{"ep":0.3321,"xp":0.3299,"qty":444.4,"exit":"2026-10-01T07:00","gross":0.98,"fee":0.12,"net":0.86},"t26-091":{"ep":1.1653,"xp":1.1382,"qty":147.5,"entry":"2026-10-01T01:06"},"t26-092":{"ep":0.7957,"xp":0.7859,"qty":660.8},"t26-093":{"ep":0.03181,"xp":0.03057863,"qty":6663.0},"t26-094":{"ep":0.1425,"xp":0.14241619,"qty":3304.0},"t26-095":{"ep":0.03171,"xp":0.03288,"qty":6894.0},"t26-096":{"ep":0.003786,"xp":0.00350578,"qty":55839.0},"t26-097":{"ep":0.02325,"xp":0.02334025,"qty":12388.0},"t26-098":{"ep":0.2079,"xp":0.2005,"qty":1101.0},"t26-099":{"ep":0.07257,"xp":0.06872634,"qty":2190.0},"t26-100":{"ep":0.10054,"xp":0.09433813,"qty":1285.1},"t26-101":{"ep":0.05773,"xp":0.05625613,"qty":5431.0},"t26-102":{"ep":0.6086,"xp":0.6084,"qty":217.0},"t26-103":{"ep":0.004714,"xp":0.004706,"qty":134361.0,"gross":-1.07,"fee":0.51,"net":-1.58},"t26-104":{"ep":0.1226,"xp":0.12253512,"qty":2332.0},"t26-105":{"ep":0.06911,"xp":0.06781,"qty":6721.0},"t26-106":{"ep":766.74,"xp":765.7,"qty":7.38,"gross":-7.68,"fee":4.52,"net":-12.2},"t26-107":{"ep":101.47,"xp":101.76,"qty":28.31,"entry":"2026-10-25T05:03","exit":"2026-10-25T05:37"},"t26-108":{"ep":0.004257,"xp":0.00462415,"qty":64477.0},"t26-109":{"ep":0.9385,"xp":0.97327689,"qty":264.0},"t26-110":{"ep":0.16827,"xp":0.16830771,"qty":2059.7},"t26-111":{"ep":0.01608,"xp":0.01594806,"qty":21432.0},"t26-112":{"ep":250.27,"xp":256.1,"qty":1.367},"t26-113":{"ep":0.08036,"xp":0.0778,"qty":3171.0},"t26-114":{"ep":7.061,"xp":7.273,"qty":37.0},"t26-037":{"pair":"AERGO","side":"long","ep":0.04050713,"xp":0.03952959,"qty":4210.0,"entry":"2026-06-15T19:53","exit":"2026-06-16T21:23"},"t26-061":{"pair":"TRUMP","side":"short","ep":1.471,"xp":1.485,"qty":285.62,"entry":"2026-08-05T01:15","exit":"2026-08-05T03:39"},"t26-074":{"pair":"RED","side":"short","ep":0.1074,"xp":0.1127,"qty":869.0,"entry":"2026-09-01T07:42","exit":"2026-09-01T15:09"},"t26-080":{"pair":"CFX","side":"short","ep":0.0491,"xp":0.04582827,"qty":3669.0,"entry":"2026-09-09T22:57","exit":"2026-09-10T23:17"},"t26-001":{"ex":"Lainnya (bukan Binance)"},"t26-002":{"ex":"Lainnya (bukan Binance)"},"t26-003":{"ex":"Lainnya (bukan Binance)"},"t26-004":{"ex":"Lainnya (bukan Binance)"},"t26-005":{"ex":"Lainnya (bukan Binance)"}},"new":[{"id":"b25-001","status":"loss","pair":"SOMI","side":"long","ex":"Binance","strat":"","entry":"2025-09-08T08:32","exit":"2025-09-08T10:02","risk":9.97,"rr":null,"lev":"","grade":"","fee":0.13,"tf":"H1","gross":-11.15,"net":-11.28,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.6793,"xp":1.5655,"qty":98.0,"sl":1.5776},{"id":"b25-002","status":"win","pair":"XNY","side":"long","ex":"Binance","strat":"","entry":"2025-09-08T08:32","exit":"2025-09-08T15:47","risk":9.88,"rr":null,"lev":"","grade":"","fee":0.15,"tf":"H1","gross":10.07,"net":9.92,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.0092,"xp":0.00971471,"qty":19565.0,"sl":0.008695},{"id":"b25-003","status":"loss","pair":"BAS","side":"long","ex":"Binance","strat":"","entry":"2025-09-08T08:47","exit":"2025-09-08T09:48","risk":9.86,"rr":null,"lev":"","grade":"","fee":0.24,"tf":"H1","gross":-10.3,"net":-10.54,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.023509,"xp":0.02270217,"qty":12761.0,"sl":0.022736},{"id":"b25-004","status":"loss","pair":"SOL","side":"long","ex":"Binance","strat":"","entry":"2025-09-08T10:18","exit":"2025-09-11T20:39","risk":10.05,"rr":14.39,"lev":"","grade":"","fee":2.2,"tf":"H1","gross":-8.71,"net":-10.91,"ck":[],"note":"Diimpor dari Binance Order History","ep":207.76,"xp":214.89844706,"qty":13.23,"sl":207.0,"tp":218.7},{"id":"b25-005","status":"win","pair":"1000PEPE","side":"long","ex":"Binance","strat":"","entry":"2025-09-10T00:02","exit":"2025-09-11T02:37","risk":8.36,"rr":4.9,"lev":"","grade":"","fee":0.6,"tf":"H1","gross":6.87,"net":6.27,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.0102291,"xp":0.0103239,"qty":72433.0,"sl":0.0101137,"tp":0.0107951},{"id":"b25-006","status":"win","pair":"XRP","side":"long","ex":"Binance","strat":"","entry":"2025-09-10T17:17","exit":"2025-09-11T02:20","risk":9.97,"rr":null,"lev":"","grade":"","fee":0.63,"tf":"H1","gross":6.29,"net":5.66,"ck":[],"note":"Diimpor dari Binance Order History","ep":2.9616,"xp":2.9852,"qty":266.7,"sl":2.9242},{"id":"b25-007","status":"loss","pair":"XRP","side":"long","ex":"Binance","strat":"","entry":"2025-09-11T06:51","exit":"2025-09-11T19:30","risk":9.98,"rr":null,"lev":"","grade":"","fee":1.6,"tf":"H1","gross":-7.56,"net":-9.16,"ck":[],"note":"Diimpor dari Binance Order History","ep":2.9792,"xp":2.968,"qty":674.6,"sl":2.9644},{"id":"b25-008","status":"loss","pair":"ENA","side":"long","ex":"Binance","strat":"","entry":"2025-09-11T12:12","exit":"2025-09-11T18:56","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.66,"tf":"H1","gross":-13.67,"net":-14.33,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.7788,"xp":0.766,"qty":1068.0},{"id":"b25-009","status":"win","pair":"BIO","side":"long","ex":"Binance","strat":"","entry":"2025-09-11T21:18","exit":"2025-09-11T23:30","risk":9.94,"rr":4.03,"lev":"","grade":"","fee":0.45,"tf":"H1","gross":34.07,"net":33.62,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.1439,"xp":0.15280802,"qty":3825.0,"sl":0.1413,"tp":0.15438},{"id":"b25-010","status":"win","pair":"SAGA","side":"long","ex":"Binance","strat":"","entry":"2025-09-12T17:59","exit":"2025-09-14T20:01","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.41,"tf":"H1","gross":9.94,"net":9.53,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.259,"xp":0.26404974,"qty":1969.1,"tp":0.2692},{"id":"b25-011","status":"loss","pair":"ARC","side":"long","ex":"Binance","strat":"","entry":"2025-09-12T20:00","exit":"2025-09-12T21:41","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.24,"tf":"H1","gross":-12.22,"net":-12.46,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.02157,"xp":0.02072,"qty":14371.0},{"id":"b25-012","status":"bep","pair":"TON","side":"long","ex":"Binance","strat":"","entry":"2025-09-13T13:52","exit":"2025-09-13T20:51","risk":9.98,"rr":null,"lev":"","grade":"","fee":0.31,"tf":"H1","gross":-0.64,"net":-0.95,"ck":[],"note":"Diimpor dari Binance Order History","ep":3.221,"xp":3.21573952,"qty":121.7,"sl":3.139},{"id":"b25-013","status":"loss","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-13T15:54","exit":"2025-09-14T16:19","risk":9.97,"rr":null,"lev":"","grade":"","fee":0.23,"tf":"H1","gross":-5.91,"net":-6.14,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.6764,"xp":0.6626,"qty":428.0,"sl":0.6531},{"id":"b25-014","status":"loss","pair":"ACH","side":"long","ex":"Binance","strat":"","entry":"2025-09-13T20:03","exit":"2025-09-14T00:02","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.3,"tf":"H1","gross":-10.09,"net":-10.39,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.020938,"xp":0.020388,"qty":18339.0},{"id":"b25-015","status":"bep","pair":"TON","side":"long","ex":"Binance","strat":"","entry":"2025-09-13T21:32","exit":"2025-09-13T22:30","risk":10.0,"rr":2.01,"lev":"","grade":"","fee":1.31,"tf":"H1","gross":-0.57,"net":-1.88,"ck":[],"note":"Diimpor dari Binance Order History","ep":3.2364,"xp":3.23528629,"qty":507.5,"sl":3.2167,"tp":3.276},{"id":"b25-016","status":"bep","pair":"MANTA","side":"long","ex":"Binance","strat":"","entry":"2025-09-13T21:54","exit":"2025-09-13T22:30","risk":9.7,"rr":2.14,"lev":"","grade":"","fee":0.5,"tf":"H1","gross":-0.47,"net":-0.97,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.2235,"xp":0.22333014,"qty":2772.8,"sl":0.22,"tp":0.231},{"id":"b25-017","status":"loss","pair":"AGT","side":"long","ex":"Binance","strat":"","entry":"2025-09-13T23:09","exit":"2025-09-14T00:14","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.34,"tf":"H1","gross":-15.25,"net":-15.59,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.007045,"xp":0.00679517,"qty":61036.0},{"id":"b25-018","status":"loss","pair":"USTC","side":"long","ex":"Binance","strat":"","entry":"2025-09-14T06:29","exit":"2025-09-14T11:18","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.38,"tf":"H1","gross":-10.15,"net":-10.53,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.013783,"xp":0.01348837,"qty":34462.0},{"id":"b25-019","status":"loss","pair":"LPT","side":"long","ex":"Binance","strat":"","entry":"2025-09-14T15:50","exit":"2025-09-14T16:17","risk":9.94,"rr":null,"lev":"","grade":"","fee":0.49,"tf":"H1","gross":-3.23,"net":-3.72,"ck":[],"note":"Diimpor dari Binance Order History","ep":7.227,"xp":7.189,"qty":85.0,"sl":7.11},{"id":"b25-020","status":"bep","pair":"XPL","side":"short","ex":"Binance","strat":"","entry":"2025-09-14T23:19","exit":"2025-09-15T07:09","risk":9.91,"rr":3.05,"lev":"","grade":"","fee":0.44,"tf":"H1","gross":-0.57,"net":-1.01,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.6492,"xp":0.64986721,"qty":854.0,"sl":0.6608,"tp":0.6138},{"id":"b25-021","status":"win","pair":"BTR","side":"long","ex":"Binance","strat":"","entry":"2025-09-15T10:21","exit":"2025-09-15T13:18","risk":9.72,"rr":2.07,"lev":"","grade":"","fee":0.08,"tf":"H1","gross":3.48,"net":3.4,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.11051,"xp":0.11433514,"qty":909.0,"sl":0.09982,"tp":0.13262},{"id":"b25-022","status":"loss","pair":"VELVET","side":"long","ex":"Binance","strat":"","entry":"2025-09-15T10:37","exit":"2025-09-15T11:57","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.18,"tf":"H1","gross":-10.64,"net":-10.82,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.15502,"xp":0.148,"qty":1515.0},{"id":"b25-023","status":"loss","pair":"ENA","side":"long","ex":"Binance","strat":"","entry":"2025-09-15T13:29","exit":"2025-09-15T15:37","risk":9.93,"rr":null,"lev":"","grade":"","fee":0.26,"tf":"H1","gross":-4.88,"net":-5.14,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.7531,"xp":0.7417,"qty":428.0,"sl":0.7299},{"id":"b25-024","status":"loss","pair":"ETH","side":"long","ex":"Binance","strat":"","entry":"2025-09-19T00:35","exit":"2025-09-19T10:42","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.76,"tf":"H1","gross":-11.12,"net":-11.88,"ck":[],"note":"Diimpor dari Binance Order History","ep":4596.44,"xp":4543.0,"qty":0.208},{"id":"b25-025","status":"win","pair":"ASTER","side":"long","ex":"Binance","strat":"","entry":"2025-09-20T12:45","exit":"2025-09-23T08:28","risk":9.95,"rr":12.71,"lev":"","grade":"","fee":0.17,"tf":"H1","gross":59.65,"net":59.48,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.8943,"xp":1.20616396,"qty":199.0,"sl":0.8443,"tp":1.53},{"id":"b25-026","status":"loss","pair":"HYPE","side":"long","ex":"Binance","strat":"","entry":"2025-09-21T07:37","exit":"2025-09-21T22:38","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.25,"tf":"H1","gross":-9.99,"net":-10.24,"ck":[],"note":"Diimpor dari Binance Order History","ep":53.7,"xp":52.035,"qty":6.0},{"id":"b25-027","status":"loss","pair":"PUMP","side":"long","ex":"Binance","strat":"","entry":"2025-09-21T22:55","exit":"2025-09-22T10:53","risk":9.98,"rr":null,"lev":"","grade":"","fee":0.1,"tf":"H1","gross":-9.24,"net":-9.34,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.006801,"xp":0.006296,"qty":18306.0,"sl":0.006256},{"id":"b25-028","status":"loss","pair":"PENGU","side":"long","ex":"Binance","strat":"","entry":"2025-09-22T13:00","exit":"2025-09-23T10:05","risk":10.0,"rr":4.5,"lev":"","grade":"","fee":0.07,"tf":"H1","gross":-4.85,"net":-4.92,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.030904,"xp":0.029209,"qty":2863.0,"sl":0.027411,"tp":0.04661},{"id":"b25-029","status":"bep","pair":"VIRTUAL","side":"long","ex":"Binance","strat":"","entry":"2025-09-22T13:02","exit":"2025-09-24T10:29","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.06,"tf":"H1","gross":-0.03,"net":-0.09,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.0682,"xp":1.0678,"qty":73.0,"sl":0.9312},{"id":"b25-030","status":"loss","pair":"WLFI","side":"long","ex":"Binance","strat":"","entry":"2025-09-22T13:02","exit":"2025-09-23T10:00","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.16,"tf":"H1","gross":-10.12,"net":-10.28,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.2069,"xp":0.1964,"qty":964.0},{"id":"b25-031","status":"bep","pair":"STBL","side":"long","ex":"Binance","strat":"","entry":"2025-09-25T22:16","exit":"2025-09-26T07:34","risk":10.02,"rr":4.99,"lev":"","grade":"","fee":0.1,"tf":"H1","gross":-0.19,"net":-0.29,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.43873,"xp":0.43807486,"qty":286.0,"sl":0.4037,"tp":0.61358},{"id":"b25-032","status":"loss","pair":"ETH","side":"long","ex":"Binance","strat":"","entry":"2025-09-25T23:29","exit":"2025-09-26T00:21","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.34,"tf":"H1","gross":-10.23,"net":-10.57,"ck":[],"note":"Diimpor dari Binance Order History","ep":3964.99,"xp":3872.0,"qty":0.11},{"id":"b25-033","status":"bep","pair":"ETH","side":"long","ex":"Binance","strat":"","entry":"2025-09-26T09:30","exit":"2025-09-26T14:23","risk":30.04,"rr":3.01,"lev":"","grade":"","fee":0.74,"tf":"H1","gross":0.28,"net":-0.46,"ck":[],"note":"Diimpor dari Binance Order History","ep":3943.19,"xp":3944.39,"qty":0.235,"sl":3815.34,"tp":4327.65},{"id":"b25-034","status":"bep","pair":"FLUID","side":"long","ex":"Binance","strat":"","entry":"2025-09-26T11:34","exit":"2025-09-26T13:10","risk":30.25,"rr":null,"lev":"","grade":"","fee":0.18,"tf":"H1","gross":-0.07,"net":-0.25,"ck":[],"note":"Diimpor dari Binance Order History","ep":6.303,"xp":6.30091268,"qty":35.5,"sl":5.451},{"id":"b25-035","status":"bep","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-26T18:07","exit":"2025-09-26T19:19","risk":30.0,"rr":3.51,"lev":"","grade":"","fee":0.31,"tf":"H1","gross":-6.49,"net":-6.8,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.1493,"xp":1.12998839,"qty":336.0,"sl":1.06,"tp":1.463},{"id":"b25-036","status":"loss","pair":"XPL","side":"short","ex":"Binance","strat":"","entry":"2025-09-26T19:24","exit":"2025-09-26T19:29","risk":29.98,"rr":3.01,"lev":"","grade":"","fee":0.83,"tf":"H1","gross":-23.12,"net":-23.95,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.1294,"xp":1.155,"qty":903.0,"sl":1.1626,"tp":1.0294},{"id":"b25-037","status":"loss","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-26T19:37","exit":"2025-09-26T19:40","risk":30.03,"rr":3.0,"lev":"","grade":"","fee":0.61,"tf":"H1","gross":-14.06,"net":-14.67,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.21268352,"xp":1.1904,"qty":631.0,"sl":1.1651,"tp":1.3553},{"id":"b25-038","status":"bep","pair":"ASTER","side":"long","ex":"Binance","strat":"","entry":"2025-09-26T21:00","exit":"2025-09-26T21:58","risk":28.69,"rr":3.18,"lev":"","grade":"","fee":0.29,"tf":"H1","gross":1.95,"net":1.66,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.9516,"xp":1.94129048,"qty":187.0,"sl":1.7982,"tp":2.4391},{"id":"b25-039","status":"bep","pair":"STBL","side":"long","ex":"Binance","strat":"","entry":"2025-09-27T11:06","exit":"2025-09-28T15:29","risk":19.96,"rr":null,"lev":"","grade":"","fee":0.12,"tf":"H1","gross":-0.01,"net":-0.13,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.40275,"xp":0.40272484,"qty":378.0,"sl":0.34994},{"id":"b25-040","status":"loss","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-27T13:05","exit":"2025-09-27T19:07","risk":29.24,"rr":null,"lev":"","grade":"","fee":0.6,"tf":"H1","gross":-51.26,"net":-51.86,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.51081781,"xp":1.4105,"qty":511.0,"sl":1.4536},{"id":"b25-041","status":"bep","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-27T23:07","exit":"2025-09-28T18:22","risk":20.1,"rr":3.98,"lev":"","grade":"","fee":0.31,"tf":"H1","gross":0.2,"net":-0.11,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.4537,"xp":1.45443134,"qty":268.0,"sl":1.3787,"tp":1.7523},{"id":"b25-042","status":"bep","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-30T07:15","exit":"2025-09-30T07:40","risk":19.92,"rr":null,"lev":"","grade":"","fee":0.29,"tf":"H1","gross":0.77,"net":0.48,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.197,"xp":1.1995,"qty":306.0,"sl":1.1319},{"id":"b25-043","status":"win","pair":"SOL","side":"long","ex":"Binance","strat":"","entry":"2025-09-30T11:39","exit":"2025-10-08T07:32","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.31,"tf":"H1","gross":15.05,"net":14.74,"ck":[],"note":"Diimpor dari Binance Order History","ep":211.0,"xp":219.41,"qty":1.79,"sl":183.0},{"id":"b25-044","status":"loss","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-09-30T11:50","exit":"2025-09-30T15:53","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.32,"tf":"H1","gross":-23.8,"net":-24.12,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.1614,"xp":1.0936,"qty":351.0},{"id":"b25-045","status":"win","pair":"ASTER","side":"long","ex":"Binance","strat":"","entry":"2025-10-01T17:14","exit":"2025-10-01T19:32","risk":20.0,"rr":3.0,"lev":"","grade":"","fee":0.85,"tf":"H1","gross":11.59,"net":10.74,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.6823,"xp":1.70067179,"qty":631.0,"sl":1.6506,"tp":1.7773},{"id":"b25-046","status":"win","pair":"ASTER","side":"long","ex":"Binance","strat":"","entry":"2025-10-01T21:41","exit":"2025-10-02T03:34","risk":19.97,"rr":3.01,"lev":"","grade":"","fee":0.83,"tf":"H1","gross":10.26,"net":9.43,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.6402,"xp":1.65648746,"qty":630.0,"sl":1.6085,"tp":1.7355},{"id":"b25-047","status":"win","pair":"HYPE","side":"long","ex":"Binance","strat":"","entry":"2025-10-02T15:13","exit":"2025-10-02T21:20","risk":20.0,"rr":null,"lev":"","grade":"","fee":1.27,"tf":"H1","gross":10.42,"net":9.15,"ck":[],"note":"Diimpor dari Binance Order History","ep":48.694,"xp":49.0148894,"qty":32.46,"sl":48.078},{"id":"b25-048","status":"loss","pair":"BTC","side":"short","ex":"Binance","strat":"","entry":"2025-10-02T19:24","exit":"2025-10-02T20:45","risk":10.0,"rr":null,"lev":"","grade":"","fee":3.63,"tf":"H1","gross":-20.55,"net":-24.18,"ck":[],"note":"Diimpor dari Binance Order History","ep":118993.0,"xp":119533.7,"qty":0.038},{"id":"b25-049","status":"bep","pair":"BTC","side":"short","ex":"Binance","strat":"","entry":"2025-10-02T23:11","exit":"2025-10-03T21:01","risk":10.0,"rr":null,"lev":"","grade":"","fee":1.83,"tf":"H1","gross":0.28,"net":-1.55,"ck":[],"note":"Diimpor dari Binance Order History","ep":120105.0,"xp":120090.2,"qty":0.019,"sl":125344.0},{"id":"b25-050","status":"loss","pair":"WLFI","side":"long","ex":"Binance","strat":"","entry":"2025-10-05T10:40","exit":"2025-10-07T20:43","risk":19.99,"rr":null,"lev":"","grade":"","fee":0.23,"tf":"H1","gross":-23.4,"net":-23.63,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.203,"xp":0.1872,"qty":1481.0,"sl":0.1895},{"id":"b25-051","status":"loss","pair":"CELO","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T04:56","exit":"2025-10-07T15:30","risk":10.49,"rr":null,"lev":"","grade":"","fee":0.08,"tf":"H1","gross":-10.04,"net":-10.12,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.434,"xp":0.39,"qty":228.1,"sl":0.388},{"id":"b25-052","status":"loss","pair":"XPL","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T09:02","exit":"2025-10-08T07:32","risk":20.99,"rr":2.5,"lev":"","grade":"","fee":0.07,"tf":"H1","gross":-14.12,"net":-14.19,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.0604,"xp":0.8923,"qty":84.0,"sl":0.8105,"tp":1.685},{"id":"b25-053","status":"loss","pair":"FLUID","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T09:12","exit":"2025-10-08T07:32","risk":20.3,"rr":null,"lev":"","grade":"","fee":0.14,"tf":"H1","gross":-8.42,"net":-8.56,"ck":[],"note":"Diimpor dari Binance Order History","ep":6.832,"xp":6.51189354,"qty":26.3,"sl":6.06},{"id":"b25-054","status":"bep","pair":"ASTER","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T09:18","exit":"2025-10-08T07:32","risk":30.44,"rr":null,"lev":"","grade":"","fee":0.08,"tf":"H1","gross":-0.6,"net":-0.68,"ck":[],"note":"Diimpor dari Binance Order History","ep":2.0502,"xp":2.0384,"qty":51.0,"sl":1.4534},{"id":"b25-055","status":"bep","pair":"HYPE","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T09:34","exit":"2025-10-08T07:32","risk":30.67,"rr":null,"lev":"","grade":"","fee":0.15,"tf":"H1","gross":-8.18,"net":-8.33,"ck":[],"note":"Diimpor dari Binance Order History","ep":46.997,"xp":44.941,"qty":3.98,"sl":39.292},{"id":"b25-056","status":"loss","pair":"DOGE","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T11:12","exit":"2025-10-08T07:32","risk":20.09,"rr":4.0,"lev":"","grade":"","fee":0.1,"tf":"H1","gross":-8.59,"net":-8.69,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.26502,"xp":0.24716,"qty":481.0,"sl":0.22325,"tp":0.43209},{"id":"b25-057","status":"bep","pair":"1000PEPE","side":"long","ex":"Binance","strat":"","entry":"2025-10-07T15:03","exit":"2025-10-07T15:10","risk":19.95,"rr":null,"lev":"","grade":"","fee":1.03,"tf":"H1","gross":-3.12,"net":-4.15,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.0099243,"xp":0.0099003,"qty":129983.0,"sl":0.0097708},{"id":"b25-058","status":"loss","pair":"HYPE","side":"long","ex":"Binance","strat":"","entry":"2025-10-11T04:13","exit":"2025-10-11T04:16","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.3,"tf":"H1","gross":-54.96,"net":-55.26,"ck":[],"note":"Diimpor dari Binance Order History","ep":40.0,"xp":34.56938538,"qty":10.12},{"id":"b25-059","status":"bep","pair":"GIGGLE","side":"long","ex":"Binance","strat":"","entry":"2025-10-11T19:20","exit":"2025-10-12T02:50","risk":10.09,"rr":3.0,"lev":"","grade":"","fee":0.08,"tf":"H1","gross":-0.6,"net":-0.68,"ck":[],"note":"Diimpor dari Binance Order History","ep":116.71,"xp":116.05,"qty":0.91,"sl":105.62,"tp":149.99},{"id":"b25-060","status":"bep","pair":"HYPE","side":"long","ex":"Binance","strat":"","entry":"2025-10-12T14:45","exit":"2025-10-14T17:33","risk":19.99,"rr":4.38,"lev":"","grade":"","fee":0.2,"tf":"H1","gross":0.04,"net":-0.16,"ck":[],"note":"Diimpor dari Binance Order History","ep":37.83,"xp":37.836,"qty":6.62,"sl":34.81,"tp":51.06},{"id":"b25-061","status":"win","pair":"GIGGLE","side":"long","ex":"Binance","strat":"","entry":"2025-10-12T15:06","exit":"2025-10-12T20:51","risk":19.92,"rr":2.01,"lev":"","grade":"","fee":0.18,"tf":"H1","gross":39.84,"net":39.66,"ck":[],"note":"Diimpor dari Binance Order History","ep":126.0,"xp":150.0,"qty":1.66,"sl":114.0,"tp":150.16},{"id":"b25-062","status":"loss","pair":"ZEC","side":"long","ex":"Binance","strat":"","entry":"2025-10-12T15:41","exit":"2025-10-12T16:07","risk":20.0,"rr":2.0,"lev":"","grade":"","fee":0.58,"tf":"H1","gross":-13.99,"net":-14.57,"ck":[],"note":"Diimpor dari Binance Order History","ep":278.45,"xp":273.10779221,"qty":2.618,"sl":270.81,"tp":293.73},{"id":"b25-063","status":"bep","pair":"BTC","side":"short","ex":"Binance","strat":"","entry":"2025-10-12T17:49","exit":"2025-10-12T21:46","risk":20.42,"rr":null,"lev":"","grade":"","fee":1.79,"tf":"H1","gross":-0.46,"net":-2.25,"ck":[],"note":"Diimpor dari Binance Order History","ep":111600.0,"xp":111623.2,"qty":0.02,"sl":112621.0},{"id":"b25-064","status":"win","pair":"4","side":"long","ex":"Binance","strat":"","entry":"2025-10-13T11:36","exit":"2025-10-13T12:57","risk":10.1,"rr":2.98,"lev":"","grade":"","fee":0.17,"tf":"H1","gross":20.31,"net":20.14,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.16381,"xp":0.18004663,"qty":1251.0,"sl":0.15574,"tp":0.18787},{"id":"b25-065","status":"win","pair":"IN","side":"long","ex":"Binance","strat":"","entry":"2025-10-13T13:38","exit":"2025-10-13T14:30","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.64,"tf":"H1","gross":20.87,"net":20.23,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.18646,"xp":0.19136383,"qty":4255.0,"sl":0.18411},{"id":"b25-066","status":"bep","pair":"ZEREBRO","side":"long","ex":"Binance","strat":"","entry":"2025-10-14T23:17","exit":"2025-10-15T00:26","risk":9.99,"rr":5.01,"lev":"","grade":"","fee":0.36,"tf":"H1","gross":0.38,"net":0.02,"ck":[],"note":"Diimpor dari Binance Order History","ep":0.04013,"xp":0.0401643,"qty":11101.0,"sl":0.03923,"tp":0.04464},{"id":"b25-067","status":"loss","pair":"ETH","side":"long","ex":"Binance","strat":"","entry":"2025-10-14T23:58","exit":"2025-10-15T00:01","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.92,"tf":"H1","gross":-11.0,"net":-11.92,"ck":[],"note":"Diimpor dari Binance Order History","ep":4087.69,"xp":4048.96,"qty":0.284},{"id":"b25-068","status":"bep","pair":"HYPE","side":"long","ex":"Binance","strat":"","entry":"2025-10-15T00:01","exit":"2025-10-15T01:40","risk":10.0,"rr":5.01,"lev":"","grade":"","fee":0.95,"tf":"H1","gross":-0.15,"net":-1.1,"ck":[],"note":"Diimpor dari Binance Order History","ep":39.742,"xp":39.73711825,"qty":30.02,"sl":39.409,"tp":41.41},{"id":"b25-069","status":"loss","pair":"BTC","side":"short","ex":"Binance","strat":"","entry":"2025-10-16T08:51","exit":"2025-10-16T10:21","risk":10.0,"rr":null,"lev":"","grade":"","fee":1.87,"tf":"H1","gross":-10.39,"net":-12.26,"ck":[],"note":"Diimpor dari Binance Order History","ep":111134.6,"xp":111629.3,"qty":0.021},{"id":"b25-070","status":"loss","pair":"ASTER","side":"long","ex":"Binance","strat":"","entry":"2025-10-16T14:11","exit":"2025-10-16T16:29","risk":10.0,"rr":null,"lev":"","grade":"","fee":0.29,"tf":"H1","gross":-10.69,"net":-10.98,"ck":[],"note":"Diimpor dari Binance Order History","ep":1.3236,"xp":1.2853,"qty":279.0}]};
function applyOrd() {
  let n = 0, add = 0; const ids = new Set(T.map(t => t.id));
  T = T.map(t => { const f = ORD.fix[t.id]; if (!f || Object.keys(f).every(k => t[k] === f[k] || (k === 'entry' || k === 'exit') && t.ep)) return t; n++; return Object.assign({}, t, f, {updated: new Date().toISOString()}); });
  ORD.new.forEach(t => { if (!ids.has(t.id)) { T.push(Object.assign({}, t, {updated: new Date().toISOString()})); add++; } });
  if (n || add) { saveLocal(); if (S.url) queue({action: 'replace', payload: {trades: T}}); toast(`Data Binance masuk: ${n} trade diperbarui, ${add} trade 2025 ditambahkan`); }
  return n + add;
}
// Harga entry/exit & ukuran posisi dari Binance Position History (Jul–Des 2026): [koin, sisi, buka, tutup, entry, exit, qty, pnl]
const PX = [["CHILLGUY","short","2026-06-30T22:41","2026-07-01T10:53",0.00876366,0.00899,18099.0,-4.0966],["APR","long","2026-07-05T05:29","2026-07-05T13:00",0.2106,0.20545765,784.0,-4.0316],["PYTH","short","2026-07-04T11:03","2026-07-05T20:04",0.03822,0.04036,1860.0,-3.9804],["PLAY","long","2026-07-20T14:54","2026-07-20T15:35",0.03717,0.03451378,1495.0,-3.971],["ALLO","long","2026-07-21T08:53","2026-07-22T04:06",0.47244,0.47406,138.0,0.2236],["ESPORTS","long","2026-07-23T23:41","2026-07-24T04:18",0.03063,0.03731,1785.0,11.9238],["CAP","long","2026-07-22T19:02","2026-07-24T08:07",0.0202,0.02441,2898.0,12.2006],["Q","long","2026-07-23T18:40","2026-07-24T17:03",0.019905,0.01931323,6992.0,-4.1377],["BIRB","short","2026-07-24T23:26","2026-07-27T03:36",0.0588,0.06095,1852.0,-3.9818],["SYRUP","short","2026-07-28T00:15","2026-07-28T16:32",0.17087,0.17080515,1156.0,0.075],["CFG","long","2026-07-31T06:39","2026-07-31T08:47",0.1824,0.18002616,1739.0,-4.1281],["BTC","long","2026-07-31T06:43","2026-07-31T08:47",64848.3,64605.1,0.017,-4.1344],["RARE","long","2026-07-31T20:39","2026-07-31T21:06",0.01192,0.01175,28583.0,-4.8591],["UAI","long","2026-08-01T11:14","2026-08-01T20:06",0.389,0.4671,154.0,12.0274],["TRUMP","short","2026-08-05T01:15","2026-08-05T03:39",1.471,1.485,285.62,-3.9987],["SAGA","long","2026-08-06T14:41","2026-08-07T01:58",0.01346,0.01403,21046.0,11.9962],["1000000BOB","long","2026-08-05T13:58","2026-08-07T16:24",0.01601,0.01714786,11108.0,12.6394],["SIREN","long","2026-08-07T13:31","2026-08-07T23:42",0.02894,0.03241283,3539.0,12.2903],["KERNEL","long","2026-08-12T18:28","2026-08-13T05:01",0.0368,0.03521,2878.0,-4.576],["BANANA","long","2026-08-13T15:55","2026-08-13T23:08",3.758,3.63647273,33.0,-4.0104],["SUPER","long","2026-08-18T01:32","2026-08-18T09:44",0.08664,0.08529664,3175.0,-4.2652],["LINK","long","2026-08-18T07:10","2026-08-18T09:46",9.51,9.346,27.2,-4.4608],["RECALL","long","2026-08-12T04:23","2026-08-18T13:07",0.04834,0.0452393,1230.0,-3.8139],["QTUM","long","2026-08-18T21:10","2026-08-20T15:12",0.6879,0.73354675,263.1,12.0097],["LA","long","2026-08-20T23:13","2026-08-22T10:47",0.05752,0.06819,1162.5,12.4039],["XPD","long","2026-08-25T09:05","2026-08-25T15:04",1355.82,1336.66,0.219,-4.196],["COPPER","long","2026-08-25T01:09","2026-08-26T09:51",6.696,6.855,75.4,11.9886],["RED","short","2026-09-01T07:42","2026-09-01T15:09",0.1074,0.1127,869.0,-4.6057],["OPENAI","long","2026-08-27T22:37","2026-09-03T06:55",1207.52,1300.0,0.14,12.9472],["FORM","long","2026-09-02T01:38","2026-09-05T00:38",0.2594,0.2914,341.9,10.9408],["MERL","long","2026-09-08T01:29","2026-09-09T18:43",0.02331,0.02241,4444.0,-3.9996],["DOGE","long","2026-09-09T20:36","2026-09-09T22:11",0.09061,0.08891,2353.0,-4.0001],["MEME","long","2026-09-09T01:48","2026-09-09T22:22",0.000565,0.0005465,216230.0,-4.0003],["CFX","short","2026-09-09T22:57","2026-09-10T23:17",0.0491,0.04582827,3669.0,12.004],["RUNE","long","2026-09-15T10:14","2026-09-15T20:35",0.5156,0.50160827,266.0,-3.7218],["DODOX","long","2026-09-15T23:13","2026-09-16T01:33",0.018216,0.0176038,6655.0,-4.0742],["PUNDIX","long","2026-09-16T12:50","2026-09-17T17:21",0.11384,0.10614623,520.0,-4.0008],["GUN","long","2026-09-20T08:11","2026-09-20T10:10",0.002788,0.00297565,65570.0,12.3042],["RIVER","long","2026-09-19T08:21","2026-09-20T17:31",1.235,1.17164,62.5,-3.96],["TRADOOR","long","2026-09-20T06:49","2026-09-20T20:22",0.6562,0.6403,275.0,-4.3725],["DUSK","long","2026-09-22T23:15","2026-09-23T00:01",0.08716,0.09427682,1716.0,12.2125],["RIF","long","2026-09-21T21:41","2026-09-23T06:20",0.08643,0.09197,2150.0,11.911],["WLD","long","2026-09-21T22:35","2026-09-23T21:13",0.4343,0.4127,195.0,-4.212],["CYBER","short","2026-09-29T23:07","2026-10-01T07:00",0.3321,0.3299,444.4,0.9777],["SUI","long","2026-10-01T01:06","2026-10-01T21:48",1.1653,1.1382,147.5,-3.9973],["APT","long","2026-10-05T04:57","2026-10-05T11:32",0.7957,0.7859,660.8,-6.4758],["MERL","long","2026-10-05T23:17","2026-10-06T08:59",0.03181,0.03057863,6663.0,-8.2046],["KNC","long","2026-10-06T08:42","2026-10-07T09:00",0.1425,0.14241619,3304.0,-0.2769],["MERL","long","2026-10-10T23:58","2026-10-11T23:57",0.03171,0.03288,6894.0,8.066],["FIGHT","short","2026-10-10T16:57","2026-10-12T19:55",0.003786,0.00350578,55839.0,15.6471],["CGPT","long","2026-10-13T20:56","2026-10-13T21:41",0.02325,0.02334025,12388.0,1.118],["SOMI","long","2026-10-13T22:44","2026-10-14T16:24",0.2079,0.2005,1101.0,-8.1474],["VELVET","long","2026-10-14T23:41","2026-10-15T09:22",0.07257,0.06872634,2190.0,-8.4176],["LUMIA","long","2026-10-16T01:16","2026-10-16T08:12",0.10054,0.09433813,1285.1,-7.97],["H","long","2026-10-18T04:23","2026-10-18T12:27",0.05773,0.05625613,5431.0,-8.0046],["TIA","long","2026-10-19T11:29","2026-10-21T08:00",0.6086,0.6084,217.0,-0.0434],["JASMY","long","2026-10-21T12:21","2026-10-21T20:32",0.004714,0.004706,134361.0,-1.0749],["ON","long","2026-10-21T21:24","2026-10-22T06:01",0.1226,0.12253512,2332.0,-0.1513],["ERA","long","2026-10-22T14:38","2026-10-22T15:07",0.06911,0.06781,6721.0,-8.7373],["SPY","long","2026-10-22T18:06","2026-10-22T21:26",766.74,765.7,7.38,-7.6752],["SOL","short","2026-10-25T05:03","2026-10-25T05:37",101.47,101.76,28.31,-8.2099],["REZ","long","2026-10-25T19:05","2026-10-25T22:38",0.004257,0.00462415,64477.0,23.6729],["M","long","2026-10-26T09:27","2026-10-26T20:20",0.9385,0.97327689,264.0,9.1811],["ARB","short","2026-10-27T14:48","2026-10-27T19:29",0.16827,0.16830771,2059.7,-0.0777],["PLUME","short","2026-10-27T04:35","2026-10-27T19:51",0.01608,0.01594806,21432.0,2.8278],["TAO","short","2026-10-27T21:31","2026-10-28T06:47",250.27,256.1,1.367,-7.9696],["ERA","long","2026-10-28T21:39","2026-10-28T23:22",0.08036,0.0778,3171.0,-8.1178],["UNI","short","2026-10-28T20:30","2026-10-29T03:01",7.061,7.273,37.0,-7.844],["APR","long","2026-11-01T05:07","2026-11-01T21:24",0.05347,0.06647,2196.0,28.548],["PIEVERSE","long","2026-11-05T00:18","2026-11-05T17:36",1.1752,1.32,320.0,46.336],["FF","long","2026-11-17T19:07","2026-11-19T10:40",0.10063,0.09827147,3361.0,-7.927],["1000LUNC","long","2026-11-27T07:05","2026-11-28T02:17",0.04518,0.0451761,6700.0,-0.0261],["SEI","long","2026-11-30T04:37","2026-11-30T19:13",0.03686,0.03625087,11311.0,-6.8899],["W","long","2026-12-02T05:40","2026-12-02T13:20",0.008962,0.00899661,43474.6,1.5047],["HYPE","long","2026-12-02T15:52","2026-12-03T04:45",66.766,65.3403162,7.78,-11.0918],["INTW","long","2026-12-04T09:37","2026-12-04T12:17",5.927,5.63,35.3,-10.4841],["LIGHT","long","2026-12-05T00:04","2026-12-05T04:44",0.248,0.2324,706.0,-11.0136],["LLY","long","2026-12-07T01:53","2026-12-07T08:00",1433.69,1424.56242038,1.57,-14.3303],["ZETA","long","2026-12-09T11:06","2026-12-09T14:35",0.05582,0.04753086,1345.0,-11.1489],["XMR","long","2026-12-08T23:31","2026-12-09T21:41",335.85,358.83944921,1.398,32.1392],["SANTOS","long","2026-12-14T22:44","2026-12-15T00:49",0.29288322,0.28455232,1195.6,-9.9604],["JOE","long","2026-12-17T22:20","2026-12-18T14:43",0.02262,0.02261285,20229.0,-0.1447],["LINK","long","2026-12-19T21:09","2026-12-19T23:19",8.011,7.964,126.75,-5.9573],["VVV","long","2026-12-19T20:11","2026-12-20T05:20",28.098,29.16670936,19.13,20.4444],["INX","long","2026-12-20T21:41","2026-12-21T04:47",0.003181,0.00319184,164369.0,1.7811],["VVV","long","2026-12-22T12:18","2026-12-22T19:47",29.684,28.78988372,12.47,-11.1496],["BTC","long","2026-12-22T12:25","2026-12-23T03:28",45217.9,46450.0,0.018,22.1778],["BIGTIME","long","2026-12-25T17:19","2026-12-25T17:44",0.00402,0.004036,33266.0,0.5323],["BIGTIME","long","2026-12-25T17:59","2026-12-25T22:29",0.00402,0.00396396,371200.0,-20.8015],["FLOW","long","2026-12-26T05:43","2026-12-26T16:49",0.01247,0.0122,39002.4,-10.5306],["PIEVERSE","long","2026-12-28T16:32","2026-12-28T20:34",4.5163,4.51541538,91.0,-0.0805],["ALGO","short","2026-12-28T23:56","2026-12-29T03:26",0.10362,0.10617,4207.3,-10.7286]];
const wibMs = s => Date.parse(String(s).slice(0, 16) + ':00+07:00');
function pxFind(t) {
  if (!t.pair || !t.entry) return null;
  const e = t.entry.slice(0, 16), cand = PX.filter(p => p[0] === t.pair && p[1] === t.side);
  const ex = cand.find(p => p[2] === e); if (ex) return {p: ex, exact: true};
  let best = null, bd = 3 * 864e5; cand.forEach(p => { const d = Math.abs(wibMs(p[2]) - wibMs(e)); if (d < bd) { bd = d; best = p; } });
  return best ? {p: best, exact: false} : null;
}
function applyPx() {
  let n = 0; const used = new Set(T.filter(t => t.ep).map(t => t.pair + t.entry));
  T = T.map(t => {
    if (t.ep || t.status === 'open') return t; const m = pxFind(t); if (!m) return t; const [, , o, c, ep, xp, qty] = m.p;
    if (used.has(t.pair + o) && !m.exact) return t; used.add(t.pair + o); n++;
    return Object.assign({}, t, {ep, xp, qty}, m.exact ? {} : {entry: o, exit: c}, {updated: new Date().toISOString()});
  });
  if (n) { saveLocal(); if (S.url) queue({action: 'replace', payload: {trades: T}}); toast(`${n} trade dilengkapi harga dari Binance, chart otomatis siap`); }
  return n;
}
// Entry, SL, TP sebuah trade. SL = entry ∓ risk/qty, TP = entry ± RR × jarak SL.
function planOf(t) {
  if (!t.ep) return null;
  const sg = t.side === 'short' ? -1 : 1, d = t.qty && t.risk ? t.risk / t.qty : null;
  const sl = t.sl || (d ? t.ep - sg * d : null), tp = t.tp || (sl && t.rr ? t.ep + sg * Math.abs(t.ep - sl) * t.rr : null);
  return {entry: t.ep, exit: t.xp, sl, tp, real: !!t.sl};
}
const TFI = {H4: '4h', H2: '2h', H1: '1h', M15: '15m', M5: '5m', D1: '1d'}, TFMS = {'4h': 144e5, '2h': 72e5, '1h': 36e5, '15m': 9e5, '5m': 3e5, '1d': 864e5};
async function klinesAt(sym, tf, endMs, lim) {
  const q = `symbol=${sym}&interval=${tf}&limit=${lim}&endTime=${endMs}`, mp = a => a.map(k => ({t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7]}));
  const tries = [];
  if (!SPOTMODE) tries.push(() => getJ(`${API}/fapi/v1/klines?${q}`, 6e5));
  if (DATASRC === 'bybit') tries.push(() => getJ(`${API}/okx/klines?${q}`, 6e5));
  tries.push(() => getJ(`${SPOT}/api/v3/klines?${q}`, 6e5));
  let err; for (const f of tries) { try { const k = mp(await f()); if (k.length > 20) return k; } catch (e) { err = e; } }
  throw err || new Error('data candle tidak ditemukan');
}
async function autoCharts(t, box) {
  if (!t.entry || !t.exit || t.status === 'open') { box.innerHTML = '<p class="note">Chart otomatis muncul setelah trade selesai (ada tanggal exit).</p>'; return; }
  const tf = TFI[t.tf] || '1h', ms = TFMS[tf], e0 = wibMs(t.entry), x0 = wibMs(t.exit);
  const after = 12, barsTrade = Math.ceil((x0 - e0) / ms) + 1, lim = Math.min(1000, 230 + 60 + barsTrade + after);
  box.innerHTML = '<p class="note">Memuat candle ' + esc(t.pair) + ' ' + tf.toUpperCase() + '…</p>';
  await probe();
  let k; try { k = await klinesAt(t.pair + 'USDT', tf, x0 + after * ms, lim); } catch (e) { box.innerHTML = '<p class="note">Candle ' + esc(t.pair) + ' tidak tersedia (koin mungkin sudah delisting): ' + esc(e.message) + '</p>'; return; }
  const ie = k.findIndex(c => c.t + ms > e0), ix = k.findIndex(c => c.t + ms > x0);
  if (ie < 0) { box.innerHTML = '<p class="note">Candle di sekitar tanggal entry tidak tersedia.</p>'; return; }
  const P = planOf(t) || {entry: k[ie].o, exit: ix >= 0 ? k[ix].c : null}, est = !t.ep;
  const lines = [{p: P.entry, col: '#e6e9ef', label: 'Entry'}];
  if (P.sl) lines.push({p: P.sl, col: '#ff5c72', label: 'SL'}); if (P.tp) lines.push({p: P.tp, col: '#22e39a', label: 'TP'});
  const kb = k.slice(0, ie), ka = k.slice(0, (ix >= 0 ? ix : k.length - 1) + after + 1);
  const res = t.status === 'win' ? ['g', 'WIN'] : t.status === 'loss' ? ['r', 'LOSS'] : ['', 'BEP'];
  box.innerHTML = `<div class="grid g2" style="gap:12px">
    <div><div class="row" style="justify-content:space-between"><b>📸 Before · setup saat entry</b><span class="note">${tf.toUpperCase()} · ${esc(t.entry.replace('T', ' '))}</span></div><svg class="spark" id="acB" height="300" style="width:100%"></svg></div>
    <div><div class="row" style="justify-content:space-between"><b>🏁 After · hasil</b><span><span class="tag ${res[0]}">${res[1]}</span> <span class="note">exit ${esc(t.exit.replace('T', ' '))}${P.exit ? ' @ ' + price(P.exit) : ''}</span></span></div><svg class="spark" id="acA" height="300" style="width:100%"></svg></div></div>
    <p class="note" style="margin-top:6px">${est ? '⚠ Harga entry perkiraan dari candle (trade ini tidak ada di file Binance), SL/TP tidak digambar.' : `Entry ${price(P.entry)} · SL ${price(P.sl)} · TP ${price(P.tp)} · RR 1:${n2(t.rr || (P.sl && P.tp ? Math.abs(P.tp - P.entry) / Math.abs(P.entry - P.sl) : 0), 1)} — ${P.real ? 'SL' + (t.tp ? ' & TP' : '') + ' dari order asli di Binance.' : 'dihitung dari harga Binance, ukuran posisi & risk.'}`} Sumber candle: ${DATASRC === 'bybit' ? 'Bybit/OKX futures' : 'Binance'}.</p>`;
  requestAnimationFrame(() => {
    const sB = box.querySelector('#acB'), sA = box.querySelector('#acA');
    if (kb.length > 5) drawCandles(sB, kb, {show: 80, future: 22, emas: [50, 200], rr: P.sl && P.tp ? {entry: P.entry, sl: P.sl, tp: P.tp, rr: t.rr || Math.abs(P.tp - P.entry) / Math.abs(P.entry - P.sl)} : null, lines: P.sl ? [] : [{p: P.entry, col: '#e6e9ef', label: 'Entry'}]});
    const showA = Math.min(ka.length, Math.max(70, barsTrade + after + 45)), st = ka.length - showA;
    const lo = Math.min(...ka.slice(st).map(c => c.l)), hi = Math.max(...ka.slice(st).map(c => c.h));
    const vmark = (i, lab, col, top) => ({i0: i, i1: i, p0: top ? hi : lo, p1: top ? lo : hi, col, w: 1, dash: '3 3', label: lab});
    drawCandles(sA, ka, {show: showA, emas: [50, 200], lines, segs: [vmark(ie, 'Entry', '#9b6bff', true)].concat(ix >= 0 ? [vmark(ix, 'Exit', res[0] === 'g' ? '#22e39a' : res[0] === 'r' ? '#ff5c72' : '#e6e9ef')] : [])});
  });
}
const delTrade = id => { T = T.filter(x => x.id !== id); saveLocal(); queue({action: 'delete', payload: {id}}); };
const saveMeta = () => { saveLocal(); clearTimeout(saveMeta.t); saveMeta.t = setTimeout(() => queue({action: 'meta', payload: {meta: metaObj()}}), 800); };

/* ---------- Binance data ---------- */
const cache = {};
// Batas Binance: 2400 "berat" per menit. Aplikasi menjaga pemakaiannya di bawah ~1500 supaya tidak diblokir sementara.
const WLOG = [];
const wOf = u => /klines/.test(u) ? (/limit=(\d+)/.test(u) && +RegExp.$1 >= 500 ? 5 : 2) : /ticker\/24hr(?!\?symbol)|premiumIndex(?!\?symbol)/.test(u) ? 40 : /exchangeInfo/.test(u) ? 1 : /binance/.test(u) ? 1 : 0;
async function budget(w) {
  if (!w) return;
  for (;;) { const now = Date.now(); while (WLOG.length && now - WLOG[0][0] > 60000) WLOG.shift(); const used = WLOG.reduce((a, x) => a + x[1], 0); if (used + w <= 1500) { WLOG.push([now, w]); return; } await new Promise(r => setTimeout(r, 1500)); }
}
let COOL = 0;
async function getJ(url, ttl = 0) {
  const c = cache[url];
  if (c && Date.now() - c.t < ttl) return c.d;
  if (/binance/.test(url) && Date.now() < COOL) throw new Error('Binance sedang membatasi permintaan, tunggu ' + Math.ceil((COOL - Date.now()) / 1000) + ' detik');
  await budget(wOf(url));
  let r;
  try { r = await fetch(url); } catch (e) { if (/fapi\.binance/.test(url)) probe.p = null; throw e; }
  if (r.status === 429 || r.status === 418) { COOL = Date.now() + (r.status === 418 ? 300000 : 70000); throw new Error('Binance membatasi permintaan (terlalu sering scan). Tunggu ' + (r.status === 418 ? '5 menit' : '1 menit')); }
  if (!r.ok) { let m = ''; try { const j = await r.json(); m = j.msg || j.message || ''; } catch (e) {} throw new Error('HTTP ' + r.status + (m ? ' ' + String(m).slice(0, 80) : '')); }
  const d = await r.json();
  cache[url] = {t: Date.now(), d};
  return d;
}
// Kalau fapi.binance.com diblokir provider, pakai data Binance Spot (data-api.binance.vision).
const SPOT = 'https://data-api.binance.vision';
let SPOTMODE = false, DATASRC = 'binance';
const probe = () => probe.p || (probe.p = (async () => { try { const c = new AbortController(); setTimeout(() => c.abort(), 6000); const r = await fetch(API + '/fapi/v1/time', {cache: 'no-store', signal: c.signal}); SPOTMODE = !r.ok; if (r.ok) { try { const j = await r.json(); DATASRC = j.source || 'binance'; } catch (e) {} } } catch (e) { SPOTMODE = true; } return SPOTMODE; })());
const FUT_NOTE = '<div class="note">Data futures (funding, OI, long/short) tidak bisa dimuat: <b>fapi.binance.com diblokir provider internetmu</b>. Aktifkan DNS aman Cloudflare di chrome://settings/security, lalu muat ulang.</div>';
const spotBanner = () => !SPOTMODE && DATASRC === 'bybit' ? '<div class="banner g"><b>Data futures lewat relay: Bybit USDT Perpetual.</b><span>Binance diblokir di jaringanmu, jadi candle, volume, funding dan OI diambil dari Bybit. Bentuk chart hampir sama dengan Binance, tapi harga & volume sedikit berbeda dan daftar koinnya tidak 100% sama. Cocokkan di TradingView sebelum entry. Top trader & rasio taker tidak tersedia.</span></div>' : SPOTMODE ? '<div class="banner y"><b>Mode cadangan: data Binance Spot.</b><span>Server Binance Futures diblokir di jaringanmu, jadi chart dibaca dari pasangan spot (polanya hampir sama). Koin yang hanya ada di futures tidak ikut. Untuk data futures lengkap, aktifkan DNS aman Cloudflare di chrome://settings/security.</span></div>' : '';
const klines = async (sym, tf, lim = 300) => (await probe(), SPOTMODE ? getJ(`${SPOT}/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${Math.min(lim, 1000)}`, 60000) : getJ(`${API}/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${lim}`, 60000)).then(a => a.map(k => ({t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7]})));
const klinesSpot = (sym, tf, lim = 300) => getJ(`${SPOT}/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${Math.min(lim, 1000)}`, 60000).then(a => a.map(k => ({t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7]})));
// Ambil candle: relay dulu, kalau gagal coba lagi pelan, lalu cadangan Binance Spot.
const klinesOkx = (sym, tf, lim) => getJ(`${API}/okx/klines?symbol=${sym}&interval=${tf}&limit=${lim}`, 60000).then(a => a.map(k => ({t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7]})));
const klinesSafe = async (sym, tf, lim) => {
  let err;
  try { return await klines(sym, tf, lim); } catch (e) { err = e; }
  await new Promise(r => setTimeout(r, 2500));
  try { return await klines(sym, tf, lim); } catch (e) { err = e; }
  if (SPOTMODE) throw err;
  if (DATASRC === 'bybit') { try { const k = await klinesOkx(sym, tf, lim); if (k.length) { k.src = 'okx'; return k; } } catch (e) { err = new Error('Bybit: ' + err.message + ' · ' + e.message); } }
  try { const k = await klinesSpot(sym, tf, lim); k.src = 'spot'; return k; } catch (e) { throw new Error(err.message + ' · Binance Spot juga tidak ada'); }
};
const tickers = async (fresh) => (await probe(), getJ(SPOTMODE ? SPOT + '/api/v3/ticker/24hr' : API + '/fapi/v1/ticker/24hr', fresh ? 0 : 60000));
const tick1 = async sym => (await probe(), getJ((SPOTMODE ? SPOT + '/api/v3' : API + '/fapi/v1') + '/ticker/24hr?symbol=' + sym, 30000));
const priceAll = async () => (await probe(), getJ((SPOTMODE ? SPOT + '/api/v3' : API + '/fapi/v1') + '/ticker/price', 0));
const STABLE = /^(USDC|FDUSD|TUSD|USDP|BUSD|DAI|EUR|AEUR|EURI|USD1|XUSD|BFUSD|USDE|PYUSD|RLUSD|UST|PAX|GBP|TRY|BRL)$/;
async function exInfo() {
  if (await probe()) {
    const tk = await tickers();
    return tk.filter(t => t.symbol.endsWith('USDT') && +t.quoteVolume > 0).map(t => ({s: t.symbol, b: t.symbol.slice(0, -4), ut: '', st: '', ob: 0}))
      .filter(x => !STABLE.test(x.b) && !/(UP|DOWN|BULL|BEAR)$/.test(x.b));
  }
  const c = LS.get('exinfo', null);
  if (c && c.src === DATASRC && Date.now() - c.t < 6 * 3600e3) return c.d;
  const j = await getJ(API + '/fapi/v1/exchangeInfo');
  const d = j.symbols.filter(s => s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT' && s.status === 'TRADING')
    .map(s => ({s: s.symbol, b: s.baseAsset, ut: s.underlyingType || '', st: (s.underlyingSubType || []).join(','), ob: s.onboardDate || 0}));
  LS.set('exinfo', {t: Date.now(), d, src: DATASRC});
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


/* ---------- compounding ---------- */
const addM = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const MONF = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const ymTxt = ym => { const [y, m] = ym.split('-'); return MON[+m - 1] + ' ' + y; };
function cpRows() {
  const c = Object.assign({start: '2027-01', eq0: 1051.18, topIdr: 5000000, topFrom: '2027-07', ret: 3, risk: 1, months: 36}, S.cp || {});
  const kurs = +S.idr || 18000, topUsd = c.topIdr / kurs, nowM = localDay().slice(0, 7);
  const depIn = ym => (S.dep || []).filter(x => (x.d || '').slice(0, 7) === ym).reduce((s, x) => s + (+x.usd || 0), 0);
  const pnlIn = ym => T.filter(t => t.status !== 'open' && !/bukan binance/i.test(t.ex || '') && ((t.exit || t.entry || '').slice(0, 7) === ym)).reduce((s, t) => s + (+t.net || 0), 0);
  const nIn = ym => T.filter(t => t.status !== 'open' && ((t.exit || t.entry || '').slice(0, 7) === ym)).length;
  let tE = c.eq0, aE = c.eq0; const rows = [];
  for (let i = 0; i < c.months; i++) {
    const ym = addM(c.start, i), topP = ym >= c.topFrom ? topUsd : 0;
    const tB = tE + topP, tEnd = tB * (1 + c.ret / 100);
    const past = ym <= nowM, r = {i: i + 1, ym, topP, tStart: tE, tB, tEnd, now: ym === nowM, past};
    if (past) { const topA = depIn(ym), aB = aE + topA, pnl = pnlIn(ym); Object.assign(r, {aStart: aE, topA, aB, pnl, ret: aB ? pnl / aB * 100 : 0, aEnd: aB + pnl, risk: aB * c.risk / 100, n: nIn(ym)}); aE = r.aEnd; }
    rows.push(r); tE = tEnd;
  }
  return {c, rows, topUsd, kurs};
}
const curEq = () => { const {rows, c} = cpRows(); const p = rows.filter(r => r.past); return p.length ? p[p.length - 1].aB : (S.bal || c.eq0); };
function renderCompound() {
  const {c, rows, topUsd, kurs} = cpRows(), past = rows.filter(r => r.past), last = past[past.length - 1], nowR = rows.find(r => r.now);
  const topTot = past.reduce((s, r) => s + r.topA, 0), pnlTot = past.reduce((s, r) => s + r.pnl, 0);
  const eqNow = last ? last.aEnd : c.eq0, tgtNow = last ? last.tEnd : c.eq0, gap = eqNow - tgtNow;
  const kpi = (k, v, n, cl) => `<div class="kpi"><span>${k}</span><b class="${cl || ''}">${v}</b>${n ? `<small>${n}</small>` : ''}</div>`;
  $('#cpKpis').innerHTML = kpi('Modal awal', usd(c.eq0), 'mulai ' + ymTxt(c.start))
    + kpi('Total top up', usd(topTot), `${past.filter(r => r.topA).length}× · rencana ${idr(c.topIdr)}/bln mulai ${ymTxt(c.topFrom)}`)
    + kpi('Profit trading', usd(pnlTot), past.length ? `${past.reduce((s, r) => s + r.n, 0)} trade sejak ${ymTxt(c.start)}` : 'belum ada', cls(pnlTot))
    + kpi('Equity sekarang', usd(eqNow), `modal + top up + profit`)
    + (nowR && nowR.past ? kpi('Target bulan ini', '+' + usd(nowR.tB * c.ret / 100), `profit bulan ini <span class="${cls(nowR.pnl)}">${usd(nowR.pnl)}</span> (${n2(nowR.pnl / (nowR.tB * c.ret / 100 || 1) * 100, 0)}% tercapai)`) : kpi('Target equity', usd(tgtNow), `selisih <span class="${cls(gap)}">${usd(gap)}</span>`))
    + kpi('Risk per trade', usd(nowR ? nowR.risk : eqNow * c.risk / 100), `${n2(c.risk, 1)}% × equity awal bulan`);
  // grafik
  const svg = $('#cpCh'), w = svg.clientWidth || 800, hh = 260, p = 56, n = rows.length;
  const tg = [c.eq0].concat(rows.map(r => r.tEnd)), ac = [c.eq0].concat(rows.map(r => r.past ? r.aEnd : null)), md = [c.eq0].concat(rows.map((r, i) => rows.slice(0, i + 1).reduce((s, x) => s + (x.past ? x.topA : x.topP), 0) + c.eq0));
  const vals = tg.concat(ac.filter(v => v != null)), mx = Math.max(...vals), mn = 0;
  const sx = i => p + i / n * (w - p - 16), sy = v => hh - 26 - (v - mn) / ((mx - mn) || 1) * (hh - 46);
  const ln = (a, col, dash, wd) => { const pts = a.map((v, i) => v == null ? null : sx(i).toFixed(1) + ',' + sy(v).toFixed(1)).filter(Boolean); return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="${wd || 2.2}" ${dash ? 'stroke-dasharray="6 5"' : ''}/>` : ''; };
  let g = ''; for (let q = 0; q <= 4; q++) { const v = mx * q / 4; g += `<line x1="${p}" x2="${w - 16}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--line)" stroke-width=".6"/><text x="4" y="${sy(v) + 4}">${usd(v, 0)}</text>`; }
  rows.forEach((r, i) => { if (r.ym.endsWith('-01') || i === 0) g += `<text x="${sx(i + 1)}" y="${hh - 6}" text-anchor="middle">${ymTxt(r.ym)}</text>`; });
  svg.innerHTML = g + ln(md, '#f7b955', 1, 1.6) + ln(tg, 'var(--mute)', 1) + ln(ac, 'var(--up)', 0, 3);
  $('#cpChNote').innerHTML = `<span style="color:var(--mute)">┅ target ${n2(c.ret, 1)}%/bln</span> · <span style="color:var(--up)">━ aktual</span> · <span style="color:#f7b955">┅ uang yang disetor</span> · akhir rencana ${usd(rows[rows.length - 1].tEnd, 0)}`;
  // tabel
  let yr = '';
  $('#cpT').innerHTML = `<thead><tr><th>No</th><th>Bulan</th><th class="n">Equity awal</th><th class="n">Top up</th><th class="n">Modal trading</th><th class="n">Risk/trade</th><th class="n">PnL</th><th class="n">Return</th><th class="n">Equity akhir</th><th class="n">Target</th><th class="n">Selisih</th></tr></thead><tbody>` + rows.map(r => {
    let pre = ''; const y = r.ym.slice(0, 4); if (y !== yr) { yr = y; pre = `<tr class="yr"><td colspan="11" data-l="">${y}</td></tr>`; }
    if (!r.past) return pre + `<tr class="fut"><td>${r.i}</td><td>${ymTxt(r.ym)}</td><td class="n">${usd(r.tStart)}</td><td class="n">${r.topP ? usd(r.topP) : '–'}</td><td class="n">${usd(r.tB)}</td><td class="n">${usd(r.tB * c.risk / 100)}</td><td class="n note">+${usd(r.tB * c.ret / 100)}</td><td class="n note">${n2(c.ret, 1)}%</td><td class="n">–</td><td class="n"><b>${usd(r.tEnd)}</b></td><td class="n">–</td></tr>`;
    const d = r.aEnd - r.tEnd;
    return pre + `<tr class="${r.now ? 'now' : ''}"><td>${r.i}</td><td><b>${ymTxt(r.ym)}</b>${r.now ? ' <span class="tag k">berjalan</span>' : ''}</td><td class="n">${usd(r.aStart)}</td><td class="n">${r.topA ? `<b>${usd(r.topA)}</b>` : r.topP ? '<span class="dn">belum</span>' : '–'}</td><td class="n">${usd(r.aB)}</td><td class="n"><b>${usd(r.risk)}</b></td><td class="n ${cls(r.pnl)}"><b>${usd(r.pnl)}</b><br><span class="note">${r.n} trade</span></td><td class="n ${cls(r.ret)}">${sgn(r.ret, 1)}%</td><td class="n"><b>${usd(r.aEnd)}</b></td><td class="n">${usd(r.tEnd)}</td><td class="n ${r.now ? '' : cls(d)}">${r.now ? `<span class="note">${n2(r.pnl / (r.tB * c.ret / 100 || 1) * 100, 0)}% dari target</span>` : usd(d)}</td></tr>`;
  }).join('') + '</tbody>';
  $('#cpRule').innerHTML = `<h2>Aturan tetap (metode baku)</h2><div class="list" style="margin-top:8px">
    <div class="row" style="justify-content:flex-start;gap:10px"><span class="ckic g">1</span><span>Risk per trade <b>${n2(c.risk, 1)}%</b> dari modal trading awal bulan. Bulan ini: <b>${usd(nowR ? nowR.risk : eqNow * c.risk / 100)}</b>. Top up dan profit otomatis menaikkan risk bulan berikutnya, rugi otomatis menurunkannya.</span></div>
    <div class="row" style="justify-content:flex-start;gap:10px"><span class="ckic g">2</span><span>Setup tetap sama: 2HH+2HL, flag 18–36 jam di zona flip, entry setelah break + candle close, <b>RR ≥ 3</b>, searah BTC.</span></div>
    <div class="row" style="justify-content:flex-start;gap:10px"><span class="ckic g">3</span><span>Batas: maks 3 trade/hari, −2R/hari, −5R/minggu, 3 loss beruntun = istirahat. Tidak order saat H-1 & hari H CPI/FOMC.</span></div>
    <div class="row" style="justify-content:flex-start;gap:10px"><span class="ckic y">4</span><span>Top up: setiap setor, catat di <b>Dashboard → Modal & saldo → Ubah deposit</b> (cukup isi tanggal & Rupiah). Tabel ini langsung ikut berubah.</span></div>
    <div class="row" style="justify-content:flex-start;gap:10px"><span class="ckic y">5</span><span>Profit <b>tidak ditarik</b> selama masa uji: semua digulung supaya efek compounding terlihat.</span></div></div>`;
  $('#cpSet').onclick = cpForm;
}
function cpForm() {
  const c = Object.assign({}, cpRows().c);
  openDlg('Atur rencana compounding', `<form id="cpF"><div class="form">
    <label class="f">Mulai uji (bulan)<input type="month" name="start" value="${esc(c.start)}"></label>
    <label class="f">Modal awal (USD)<input type="number" step="0.01" name="eq0" value="${c.eq0}"></label>
    <label class="f">Top up per bulan (Rp)<input type="number" name="topIdr" value="${c.topIdr}"></label>
    <label class="f">Top up mulai (bulan)<input type="month" name="topFrom" value="${esc(c.topFrom)}"></label>
    <label class="f">Target return per bulan (%)<input type="number" step="0.1" name="ret" value="${c.ret}"></label>
    <label class="f">Risk per trade (%)<input type="number" step="0.1" name="risk" value="${c.risk}"></label>
    <label class="f">Lama rencana (bulan)<input type="number" name="months" value="${c.months}"></label>
    <label class="f">Kurs USD (Rp)<input type="number" name="idr" value="${S.idr || 18000}"></label></div>
    <div class="chips" style="margin-top:12px"><button class="btn pri" type="submit">Simpan</button><button class="btn" type="button" id="cpC">Batal</button></div></form>`);
  $('#cpC').onclick = () => dlg.close();
  $('#cpF').onsubmit = e => { e.preventDefault(); const f = e.target.elements; S.cp = {start: f.start.value, eq0: +f.eq0.value, topIdr: +f.topIdr.value, topFrom: f.topFrom.value, ret: +f.ret.value, risk: +f.risk.value, months: Math.max(1, Math.min(120, +f.months.value))}; S.idr = +f.idr.value || 18000; saveMeta(); dlg.close(); toast('Rencana disimpan'); renderCompound(); };
}

/* ---------- router ---------- */
const VIEWS = ['dashboard', 'market', 'sektor', 'screener', 'jurnal', 'compounding', 'playbook', 'rutinitas', 'pengaturan'];
let cur = '';
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
  cur = v;
  $$('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + v));
  ({dashboard: renderDash, market: renderMarket, sektor: renderSector, screener: renderScreener, jurnal: renderJournal, compounding: renderCompound, playbook: renderPlaybook, rutinitas: renderRoutine, pengaturan: renderSettings})[v]();
  window.scrollTo(0, 0);
  updTick();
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

// Rekap modal: deposit → hasil trading (jurnal Binance) → saldo seharusnya vs saldo nyata.
function renderModal() {
  const el = $('#modalCard'); if (!el) return;
  const dep = (S.dep || []).slice().sort((a, b) => (a.d || '').localeCompare(b.d || ''));
  const totUsd = dep.reduce((s, x) => s + (+x.usd || 0), 0), totIdr = dep.reduce((s, x) => s + (+x.idr || 0), 0);
  const first = dep[0] ? dep[0].d : '';
  const bn = T.filter(t => t.status !== 'open' && !/bukan binance/i.test(t.ex || '') && (!first || (t.entry || '') >= first));
  const pnl = bn.reduce((s, t) => s + (+t.net || 0), 0), fee = bn.reduce((s, t) => s + (+t.fee || 0), 0);
  const byY = {}; bn.forEach(t => { const y = (t.entry || '').slice(0, 4); byY[y] = (byY[y] || 0) + (+t.net || 0); });
  const should = totUsd + pnl, bal = S.bal != null && S.bal !== '' ? +S.bal : null, diff = bal != null ? bal - should : null;
  const other = T.filter(t => /bukan binance/i.test(t.ex || ''));
  el.innerHTML = `<div class="row"><h2>💰 Modal & saldo</h2><span class="sp"></span><button class="btn sm" id="depEdit">Ubah deposit / saldo</button></div>
  <div class="mdl">
    <div class="b"><span>Total deposit</span><b>${usd(totUsd)}</b><small>${dep.length}× setor${totIdr ? ' · termasuk ' + idr(totIdr) : ''}</small></div>
    <div class="eq">${pnl >= 0 ? '+' : '−'}</div>
    <div class="b"><span>Hasil trading (Binance)</span><b class="${cls(pnl)}">${usd(pnl)}</b><small>${bn.length} trade sejak ${first ? fmtD(first) : 'awal'} · fee ${usd(fee)}</small></div>
    <div class="eq">=</div>
    <div class="b"><span>Saldo seharusnya</span><b>${usd(should)}</b><small>${totUsd ? `${sgn(pnl / totUsd * 100, 1)}% dari modal` : ''}</small></div>
    <div class="b" style="border-color:${diff == null ? 'var(--line)' : diff < -1 ? 'var(--dn)' : 'var(--up)'}"><span>Saldo sekarang (Binance)</span><b>${bal == null ? '–' : usd(bal)}</b><small>${bal == null ? 'Isi lewat tombol “Ubah deposit / saldo”' : `selisih <b class="${cls(diff)}">${usd(diff)}</b>${S.balAt ? ' · dicek ' + esc(S.balAt) : ''}`}</small></div>
  </div>
  <table class="stack" id="depT"><thead><tr><th>Tanggal</th><th class="n">Rupiah</th><th class="n">USD</th><th>Keterangan</th></tr></thead><tbody>
  ${dep.map(x => `<tr><td>${esc(fmtD(x.d))}</td><td class="n">${x.idr ? idr(x.idr) : '–'}</td><td class="n"><b>${usd(+x.usd || 0)}</b></td><td class="note">${esc(x.note || '')}</td></tr>`).join('')}
  </tbody></table>
  <p class="note" style="margin-top:8px">Per tahun: ${Object.keys(byY).sort().map(y => `${y} <b class="${cls(byY[y])}">${usd(byY[y])}</b>`).join(' · ')}.
  ${diff != null && Math.abs(diff) > 1 ? ` Selisih ${usd(diff)} biasanya dari funding fee, fee yang tidak tercatat, trade di luar jurnal, atau saldo yang dipakai di Spot/exchange lain.` : ''}
  ${other.length ? ` ${other.length} trade di exchange lain (${other.map(t => t.pair).join(', ')}) tidak dihitung.` : ''}</p>`;
  $('#depEdit').onclick = depForm;
}
const idr = v => 'Rp' + Number(v).toLocaleString('id-ID');
const fmtD = d => { if (!d) return '–'; const x = new Date(d + 'T00:00'); return `${pad(x.getDate())} ${MON[x.getMonth()]} ${x.getFullYear()}`; };
function depForm() {
  const rows = (S.dep || []).map(x => Object.assign({}, x));
  const rowH = (x, i) => `<div class="form" data-i="${i}" style="grid-template-columns:140px 1fr 1fr 2fr auto;align-items:end;gap:8px;margin-bottom:6px">
    <label class="f">Tanggal<input type="date" name="d" value="${esc(x.d || '')}"></label>
    <label class="f">Rupiah<input type="number" name="idr" value="${x.idr ?? ''}" placeholder="opsional"></label>
    <label class="f">USD<input type="number" step="0.01" name="usd" value="${x.usd ?? ''}" required></label>
    <label class="f">Keterangan<input name="note" value="${esc(x.note || '')}"></label>
    <button class="btn sm del" type="button" data-del="${i}">✕</button></div>`;
  openDlg('Deposit & saldo', `<form id="depF"><div id="depRows">${rows.map(rowH).join('')}</div>
    <button class="btn sm" type="button" id="depAdd">+ Tambah deposit</button>
    <h3 style="margin:16px 0 6px">Saldo sekarang</h3><p class="note">Lihat di Binance → Assets → <b>Futures (USDⓈ-M) → Margin Balance</b>, atau total semua wallet kalau ingin dibandingkan dengan semua deposit.</p>
    <div class="form"><label class="f">Saldo (USD)<input type="number" step="0.01" name="bal" value="${S.bal ?? ''}"></label><label class="f">Tanggal cek<input type="date" name="balAt" value="${esc(S.balAt || localDay())}"></label></div>
    <p class="note">Rupiah → USD otomatis pakai kurs Rp${Number(S.idr || 18000).toLocaleString('id-ID')} kalau kolom USD kosong.</p>
    <div class="chips" style="margin-top:12px"><button class="btn pri" type="submit">Simpan</button><button class="btn" type="button" id="depC">Batal</button></div></form>`);
  const f = $('#depF'), read = () => [...f.querySelectorAll('#depRows [data-i]')].map(r => { const g = n => r.querySelector(`[name=${n}]`).value; const i = g('idr') === '' ? null : +g('idr'); return {d: g('d'), idr: i, usd: g('usd') === '' ? (i ? +(i / (S.idr || 18000)).toFixed(2) : 0) : +g('usd'), note: g('note')}; });
  f.onclick = e => { const d = e.target.closest('[data-del]'); if (d) { const r = read(); r.splice(+d.dataset.del, 1); $('#depRows').innerHTML = r.map(rowH).join(''); } };
  $('#depAdd').onclick = () => { const r = read(); r.push({d: localDay(), idr: null, usd: null, note: ''}); $('#depRows').innerHTML = r.map(rowH).join(''); };
  $('#depC').onclick = () => dlg.close();
  f.onsubmit = e => { e.preventDefault(); S.dep = read().filter(x => x.d && (x.usd || x.idr)); S.bal = f.elements.bal.value === '' ? null : +f.elements.bal.value; S.balAt = f.elements.balAt.value; saveMeta(); dlg.close(); toast('Deposit & saldo disimpan'); renderModal(); };
}
function renderDash() {
  renderModal();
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
  ].concat(extraKpis(list));
  $('#dKpis').innerHTML = k.map(x => `<div class="kpi"><span>${x[0]}</span><b>${x[1]}</b><small>${x[2]}</small></div>`).join('');
  drawEquity(list); drawRadar(list);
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
  svg.innerHTML = `<defs><linearGradient id="eqF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${last >= 0 ? '#22e39a' : '#ff5c72'}" stop-opacity=".45"/><stop offset="1" stop-color="${last >= 0 ? '#00a3ff' : '#ff8a3d'}" stop-opacity="0"/></linearGradient><linearGradient id="eqS" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#00a3ff"/><stop offset="1" stop-color="${last >= 0 ? '#22e39a' : '#ff5c72'}"/></linearGradient></defs>
    <line x1="${p}" x2="${w - 10}" y1="${sy(0)}" y2="${sy(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>
    <path d="${d} L${sx(pts.length - 1)} ${sy(mn)} L${sx(0)} ${sy(mn)}Z" fill="url(#eqF)"/>
    <path d="${d}" fill="none" stroke="url(#eqS)" stroke-width="2.6"/>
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

/* ---------- strip ringkasan di atas ---------- */
function updTick() {
  const el = $('#tick'); if (!el) return;
  const f = LS.get('fngv', null), dom = LS.get('domNow', null) || (LS.get('dom', []) || []).slice(-1)[0], sc = LS.get('scan', null), fr = LS.get('frBTC', null), v = btcVerdict(BTC);
  const T = (l, val, sub, g) => `<div class="t" style="--tc:${g}"><span>${l}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const items = [];
  if (BTC) items.push(T('BTC', '$' + price(BTC.price), `<span class="${cls(BTC.chg)}">${pct(BTC.chg, 2)}</span> 24j`, 'var(--g3)'));
  const mb = marketBias(); items.push(T('Rekomendasi', `<span class="${mb.col === 'g' ? 'up' : mb.col === 'r' ? 'dn' : ''}" style="${mb.col === 'y' ? 'color:var(--warn)' : ''}">${mb.act}</span>`, 'skor ' + (mb.score > 0 ? '+' : '') + mb.score, mb.col === 'g' ? 'var(--g6)' : mb.col === 'r' ? 'var(--g5)' : 'var(--g3)'));
  items.push(T('Arah BTC (H4)', esc(v.label), v.risk && v.risk !== '–' ? 'risk ' + esc(v.risk) : '', 'var(--g3)'));
  const lm = LS.get('lastM', 0); if (lm) items.push(T('Update', fmtHM(lm) + ' WIB', ago(lm), 'var(--g4)'));
  if (f != null) items.push(T('Fear & Greed', `<span style="color:${f <= 44 ? 'var(--dn)' : f <= 55 ? 'var(--warn)' : 'var(--up)'}">${f}</span>`, f <= 24 ? 'Takut ekstrem' : f <= 44 ? 'Takut' : f <= 55 ? 'Netral' : f <= 75 ? 'Serakah' : 'Serakah ekstrem', 'var(--g2)'));
  if (dom) { items.push(T('BTC.D', n2(dom.btc, 2) + '%', '', 'var(--g3)')); items.push(T('USDT.D', n2(dom.usdt, 2) + '%', '', 'var(--g1)')); items.push(T('TOTAL3', big(dom.t3), '', 'var(--g2)')); }
  if (fr != null) items.push(T('Funding BTC', `<span class="${fr > 0.03 ? 'dn' : fr < 0 ? 'up' : ''}">${sgn(fr, 4)}%</span>`, '', 'var(--g4)'));
  if (sc && sc.br) items.push(T('Breadth H4', n2(sc.br.h4, 0) + '%', 'di atas EMA21', 'var(--g6)'));
  const ns = newsStatus(); items.push(T('Berita', ns.block ? '<span class="dn">Jangan order</span>' : '<span class="up">Aman</span>', '', ns.block ? 'var(--g5)' : 'var(--g1)'));
  el.innerHTML = items.join('');
  if (cur === 'market') renderBias();
}
/* ---------- waktu update & jadwal otomatis ---------- */
const fmtFull = t => { const d = new Date(t); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} WIB`; };
const fmtHM = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'baru saja' : m < 60 ? m + ' menit lalu' : Math.floor(m / 60) + ' jam ' + (m % 60) + ' menit lalu'; };
const nextScanAt = () => { const n = +S.autoS || 0; if (!n) return null; const d = new Date(); d.setMinutes(2, 0, 0); while (d.getTime() <= Date.now() || d.getHours() % n) d.setTime(d.getTime() + 3600e3); return d.getTime(); };
function updLines() {
  const lm = LS.get('lastM', 0), m = +S.autoM || 0, sc = LS.get('scan', null), ns = nextScanAt();
  const mu = $('#mUpd'); if (mu) mu.innerHTML = `<span><span class="dot"></span>Terakhir diperbarui: <b>${lm ? fmtFull(lm) : '–'}</b> ${lm ? `<span class="note">(${ago(lm)})</span>` : ''}</span><span>Update otomatis: <b>${m ? 'tiap ' + m + ' menit' : 'mati'}</b>${m && lm ? ` · berikutnya <b>${fmtHM(lm + m * 60000)} WIB</b>` : ''}</span><span class="note">Ubah di Pengaturan → Update otomatis</span>`;
  const su = $('#scUpd'); if (su) su.innerHTML = `<span><span class="dot"></span>Scan terakhir: <b>${sc ? fmtFull(sc.t) : 'belum pernah'}</b> ${sc ? `<span class="note">(${ago(sc.t)})</span>` : ''}</span><span>Scan otomatis: <b>${+S.autoS ? 'tiap ' + S.autoS + ' jam' : 'mati'}</b>${ns ? ` · berikutnya <b>${fmtHM(ns)} WIB</b>` : ''}</span><span class="note">Pola dibaca dari candle H1 yang sudah close. Candle berikutnya close ${fmtHM(Math.ceil((Date.now() + 1) / 3600e3) * 3600e3)} WIB.</span>`;
}
async function autoTick() {
  const m = +S.autoM || 0, lm = LS.get('lastM', 0);
  if (m && Date.now() - lm >= m * 60000 && document.visibilityState !== 'hidden') {
    try { await loadBTC(true); loadFNG(); loadDom(); LS.set('lastM', Date.now()); if (cur === 'market') renderMarket(); } catch (e) {}
  }
  const ns = LS.get('nextScan', 0);
  if (+S.autoS && ns && Date.now() >= ns && !scanning) { LS.set('nextScan', nextScanAt()); runScan(); }
  else if (+S.autoS && !ns) LS.set('nextScan', nextScanAt());
  updLines();
}
/* ---------- rekomendasi arah market ---------- */
function marketBias() {
  const f = [], add = (name, val, pts, det) => f.push({name, val, pts, det});
  if (BTC) {
    const d1 = BTC.ST['1d'].dir, d4 = BTC.ST['4h'].dir, e4 = BTC.T['4h'].up;
    add('Struktur BTC 1D', BTC.ST['1d'].s, d1 * 25, 'Arah besar (pasangan entry H1)');
    add('Struktur BTC H4', BTC.ST['4h'].s, d4 * 20, 'Konfirmasi arah menengah');
    add('EMA 50/200 BTC H4', e4 == null ? '–' : e4 ? '50 > 200' : '50 < 200', e4 == null ? 0 : e4 ? 10 : -10, 'Filter tren trade plan');
  } else add('BTC', 'memuat…', 0, '');
  const sc = LS.get('scan', null);
  if (sc && sc.br) { const b = sc.br.h4; add('Market breadth H4', n2(b, 0) + '% di atas EMA21', b >= 60 ? 15 : b <= 40 ? -15 : 0, b >= 60 ? 'Mayoritas koin kuat' : b <= 40 ? 'Mayoritas koin lemah' : 'Campuran'); }
  else add('Market breadth H4', 'jalankan scan', 0, 'Belum ada data');
  const hist = LS.get('dom', []), now = LS.get('domNow', null), old = hist.slice().reverse().find(x => Date.now() - x.t >= 20 * 3600e3);
  if (now && old) { const d = now.usdt - old.usdt; add('USDT.D 24 jam', sgn(d, 2) + ' poin', d < -0.05 ? 10 : d > 0.05 ? -10 : 0, d < -0.05 ? 'Uang masuk ke kripto' : d > 0.05 ? 'Uang keluar ke stablecoin' : 'Datar'); }
  else add('USDT.D 24 jam', now ? n2(now.usdt, 2) + '%' : '–', 0, 'Riwayat 24 jam belum cukup');
  const fr = LS.get('frBTC', null);
  if (fr != null) add('Funding BTC', sgn(fr, 4) + '%', fr > 0.03 ? -5 : fr < 0 ? 5 : 0, fr > 0.03 ? 'Long terlalu ramai' : fr < 0 ? 'Short ramai (rawan squeeze naik)' : 'Normal');
  const fg = LS.get('fngv', null);
  const score = Math.max(-100, Math.min(100, f.reduce((p, x) => p + x.pts, 0)));
  const act = score >= 30 ? 'LONG' : score <= -30 ? 'SHORT' : score >= 10 ? 'LONG SELEKTIF' : score <= -10 ? 'SHORT SELEKTIF' : 'TUNGGU';
  const notes = [];
  if (fg != null && fg <= 20) notes.push(`Fear & Greed ${fg} (takut ekstrem): hindari short di harga bawah, tunggu pantulan ke supply.`);
  if (fg != null && fg >= 80) notes.push(`Fear & Greed ${fg} (serakah ekstrem): jangan kejar long, ambil profit lebih disiplin.`);
  const ns = newsStatus(); if (ns.block) notes.push(ns.txt + ' → tidak ada order baru.');
  return {score, act, f, notes, col: act.startsWith('LONG') ? 'g' : act.startsWith('SHORT') ? 'r' : 'y'};
}
function renderBias() {
  const el = $('#biasBox'); if (!el) return;
  const b = marketBias(), pos = (b.score + 100) / 2;
  const txt = {LONG: 'Cari setup LONG (bull flag / falling wedge di demand + trendline naik). Short hanya kalau polanya sangat jelas.', SHORT: 'Cari setup SHORT (bear flag / rising wedge di supply + trendline turun). Tidak ada long.', 'LONG SELEKTIF': 'Condong naik tapi belum kuat. Long hanya di koin dengan pola paling rapi, risk 0,5%.', 'SHORT SELEKTIF': 'Condong turun tapi belum kuat. Short hanya di koin dengan pola paling rapi, risk 0,5%.', TUNGGU: 'Arah belum jelas. Tunggu, atau ambil hanya pola A+ dengan risk kecil.'}[b.act];
  el.innerHTML = `<div class="card" style="--bar:${b.col === 'g' ? 'var(--g6)' : b.col === 'r' ? 'var(--g5)' : 'var(--g3)'}"><h2>Rekomendasi arah hari ini</h2><div class="bias">
    <div><div class="note" style="text-transform:uppercase;letter-spacing:.06em">Arah</div><div class="big ${b.col === 'g' ? 'up' : b.col === 'r' ? 'dn' : ''}" style="${b.col === 'y' ? 'color:var(--warn)' : ''}">${b.act}</div>
      <div class="meter"><i style="left:calc(${pos}% - 3px)"></i></div><div class="row note"><span>SHORT −100</span><b style="color:var(--ink)">${b.score > 0 ? '+' : ''}${b.score}</b><span>+100 LONG</span></div>
      <p style="margin:10px 0 0">${esc(txt)}</p>${b.notes.map(n => `<div class="banner y" style="margin:8px 0 0;padding:8px 10px">${esc(n)}</div>`).join('')}</div>
    <div class="scroll"><table><thead><tr><th class="name">Faktor</th><th>Kondisi</th><th class="n">Poin</th><th>Arti</th></tr></thead><tbody>${b.f.map(x => `<tr><td class="name"><b>${esc(x.name)}</b></td><td>${esc(x.val)}</td><td class="n ${x.pts > 0 ? 'up' : x.pts < 0 ? 'dn' : ''}"><b>${x.pts > 0 ? '▲ +' + x.pts : x.pts < 0 ? '▼ ' + x.pts : '• 0'}</b></td><td class="note">${esc(x.det)}</td></tr>`).join('')}</tbody></table>
    <p class="note">Poin positif = mendukung long, negatif = mendukung short. ≥ +30 LONG · ≤ −30 SHORT · di antaranya selektif/tunggu. Dihitung ulang setiap data market diperbarui.</p></div></div></div>`;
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
const fmtDay = d => { const x = parseDay(d); return DAYS[x.getDay()] + ' ' + x.getDate() + ' ' + MON[x.getMonth()] + ' ' + x.getFullYear(); };
function newsStatus(day = wibDay()) {
  const tom = localDay(new Date(parseDay(day).getTime() + 86400e3));
  const ev = allEvents().filter(e => !e.low);
  const today = ev.filter(e => e.d === day), h1 = ev.filter(e => e.d === tom);
  if (today.length) return {block: true, txt: 'Hari H: ' + today.map(e => e.n + ' ' + e.t + ' WIB').join(', ')};
  if (h1.length) return {block: true, txt: 'H-1: besok ' + h1.map(e => e.n + ' ' + e.t + ' WIB').join(', ')};
  const next = ev.find(e => e.d > day);
  return {block: false, txt: next ? 'Berita besar berikutnya: ' + next.n + ', ' + fmtDay(next.d) + ' ' + next.t + ' WIB' : 'Tidak ada berita besar terjadwal'};
}
const TFS = [['15m', 'M15', 300], ['30m', 'M30', 300], ['1h', 'H1', 499], ['4h', 'H4', 300], ['1d', '1D', 300], ['1w', '1W', 200]];
let BTC = null, btcTf = '1h';
async function loadBTC(force) {
  if (!force && BTC && Date.now() - BTC.t < 120000) return BTC;
  const K = {}, T = {}, ST = {}, SR = {};
  await Promise.all(TFS.map(async ([tf, , lim]) => { K[tf] = await klines('BTCUSDT', tf, lim); }));
  K['2h'] = AD.agg(K['1h'], 2);
  for (const tf of ['15m', '30m', '1h', '2h', '4h', '1d', '1w']) {
    const k = K[tf]; T[tf] = AD.trendEMA(k); const st = AD.structure(k, tf === '1w' || tf === '1d' ? 2 : 3); ST[tf] = st;
    const c = k[k.length - 1].c, a = AD.atr(k) || c * 0.01;
    const res = st.piv.filter(p => p.type === 'H' && p.p > c).sort((x, y) => x.p - y.p)[0] || null;
    const sup = st.piv.filter(p => p.type === 'L' && p.p < c).sort((x, y) => y.p - x.p)[0] || null;
    SR[tf] = {res: res && [res.p - 0.25 * a, res.p], sup: sup && [sup.p, sup.p + 0.25 * a], c};
  }
  const tk = await tick1('BTCUSDT');
  const k4 = K['4h'], atrNow = AD.atr(k4, 14), atrLong = AD.atr(k4, 100);
  BTC = {t: Date.now(), K, T, ST, SR, price: +tk.lastPrice, chg: +tk.priceChangePercent, vol: atrLong ? atrNow / atrLong : 1,
    ch7: (K['1d'][K['1d'].length - 1].c / K['1d'][K['1d'].length - 8].c - 1) * 100};
  updTick();
  return BTC;
}
function btcVerdict(b) {
  if (!b) return {txt: 'Belum ada data BTC', c: '', dir: 'side', label: '–', risk: '–'};
  const d1 = b.ST['1h'].dir, d4 = b.ST['4h'].dir, dD = b.ST['1d'].dir, e2 = b.T['2h'].up, e4 = b.T['4h'].up;
  let label, c, dir, risk, txt;
  if (d4 === 1 && dD === 1) { label = 'Naik'; c = 'g'; dir = 'up'; risk = S.risk + '%'; txt = 'H4 dan 1D naik. Long boleh, pilih setup terbaik.'; }
  else if (d4 === 1) { label = 'Naik (lemah)'; c = 'y'; dir = 'up'; risk = '0,3–0,5%'; txt = 'H4 naik, 1D belum naik. Long boleh dengan risk kecil, ambil profit lebih cepat.'; }
  else if (d4 === -1 && dD === -1) { label = 'Turun'; c = 'r'; dir = 'down'; risk = S.risk + '% (short)'; txt = 'H4 dan 1D turun. Utamakan short, tidak ada long.'; }
  else if (d4 === -1) { label = 'Turun (lemah)'; c = 'r'; dir = 'down'; risk = '0,3–0,5%'; txt = 'H4 turun, 1D belum turun. Short boleh dengan risk kecil, jangan long.'; }
  else { label = 'Sideways'; c = 'y'; dir = 'side'; risk = '0,3%'; txt = 'H4 belum punya arah jelas. Tunggu, atau pilih koin yang trennya jelas sendiri.'; }
  const plan = e2 === false && e4 === false ? 'Filter trade plan (EMA 50/200 H2 & H4): turun → tidak ada long.' : e2 && e4 ? 'Filter trade plan (EMA 50/200 H2 & H4): naik.' : 'Filter trade plan (EMA 50/200): H2 dan H4 belum searah.';
  if (e2 === false && e4 === false && dir === 'up') { dir = 'side'; c = 'y'; }
  return {txt, c, dir, label, risk, plan};
}
const stTag = s => `<span class="tag ${s.startsWith('Naik') ? 'g' : s.startsWith('Turun') ? 'r' : 'y'}">${esc(s)}</span>`;
async function renderMarket(force) {
  const ns = newsStatus();
  probe().then(() => { const el = $('#spotBanM'); if (el) el.innerHTML = spotBanner(); });
  $('#newsBanner').innerHTML = `<div id="spotBanM"></div><div class="banner ${ns.block ? 'r' : 'g'}"><b>${ns.block ? 'Tidak ada order baru hari ini.' : 'Tidak ada berita besar hari ini atau besok.'}</b><span>${esc(ns.txt)}</span></div>`;
  renderEvents();
  $('#btcTf').innerHTML = TFS.map(([t, l]) => `<button class="chip ${t === btcTf ? 'on' : ''}" data-tf="${t}">${l}</button>`).join('');
  try {
    await loadBTC(force); LS.set('lastM', Date.now()); renderBias(); updLines();
    const v = btcVerdict(BTC), st = await stats(sortT(T));
    $('#btcTime').textContent = 'update ' + new Date(BTC.t).toLocaleTimeString('id-ID', {hour: '2-digit', minute: '2-digit'});
    const fng = LS.get('fngv', null), fund = BTC.fund;
    const tips = [v.txt, `Risk per trade disarankan: ${v.risk}.`];
    if (fng != null && fng <= 20) tips.push('Fear & Greed takut ekstrem: hindari short di harga bawah, tunggu konfirmasi.');
    if (fng != null && fng >= 80) tips.push('Serakah ekstrem: jangan kejar harga, ambil profit lebih disiplin.');
    if (BTC.vol > 1.4) tips.push('Volatilitas tinggi: beri jarak SL lebih lebar dan kecilkan ukuran posisi.');
    if (st.curL >= 3) tips.push(`Kamu sedang ${st.curL} loss beruntun: istirahat dulu.`);
    $('#btcBox').innerHTML = `<div class="row"><b style="font-size:28px">$${price(BTC.price)}</b><span><span class="${cls(BTC.chg)}">${pct(BTC.chg, 2)} 24j</span> · <span class="${cls(BTC.ch7)}">${pct(BTC.ch7, 1)} 7h</span></span></div>
      <div class="banner ${v.c}" style="margin:0"><b>${esc(v.label)}</b><span>${esc(v.txt)}</span></div>
      <div class="scroll"><table><thead><tr><th>TF</th><th>Struktur</th><th>EMA 21</th><th>EMA 50/200</th></tr></thead><tbody>${[['15m', 'M15'], ['30m', 'M30'], ['1h', 'H1'], ['4h', 'H4'], ['1d', '1D'], ['1w', '1W']].map(([tf, l]) => { const s = BTC.ST[tf], t = BTC.T[tf]; return `<tr${tf.endsWith('m') ? ' style="opacity:.75"' : ''}><td><b>${l}</b>${tf.endsWith('m') ? ' <span class="note">info</span>' : ''}</td><td>${stTag(s.s)}${s.brk ? ` <span class="note">${esc(s.brk)}</span>` : ''}</td><td>${t.d21 == null ? '–' : `<span class="${cls(t.d21)}">${t.d21 > 0 ? 'Di atas' : 'Di bawah'} ${pct(t.d21)}</span>`}</td><td>${t.up == null ? '–' : `<span class="tag ${t.up ? 'g' : 'r'}">${t.up ? '50 > 200' : '50 < 200'}</span>`}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="note">${esc(v.plan)} Volatilitas H4: ${BTC.vol > 1.4 ? 'tinggi' : BTC.vol < 0.7 ? 'rendah' : 'normal'} (ATR ${n2(BTC.vol, 2)}× rata-rata).</p>
      <h3>Saran aksi</h3><ul style="margin:0;padding-left:18px">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
    $('#srBox').innerHTML = [['1h', 'H1'], ['4h', 'H4'], ['1d', '1D'], ['1w', '1W']].map(([tf, l]) => { const r = BTC.SR[tf]; const d = x => x ? pct((x / r.c - 1) * 100, 1) : ''; return `<div class="row" style="align-items:flex-start"><b style="width:36px">${l}</b><span style="flex:1"><span class="dn">Resistance ${r.res ? '$' + price(r.res[0]) + '–' + price(r.res[1]) : '–'}</span> <span class="note">${r.res ? d(r.res[0]) : ''}</span><br><span class="up">Support ${r.sup ? '$' + price(r.sup[0]) + '–' + price(r.sup[1]) : '–'}</span> <span class="note">${r.sup ? d(r.sup[1]) : ''}</span></span></div>`; }).join('');
    drawBTCChart();
  } catch (e) { $('#btcBox').innerHTML = apiErr(e); }
  loadFNG(); loadFut(); loadUnlocks(); loadMovers(); loadDom(); renderBreadth(); loadFunding(); loadOI(); renderCorr(); loadChain();
}
const apiErr = e => `<div class="banner r" style="margin:0">Gagal memuat data (${esc(e.message)}). Penyebab paling sering: koneksi putus sebentar, terlalu sering scan (Binance membatasi sementara), atau jaringan memblokir binance.com. Tunggu 1–2 menit lalu coba lagi. Kalau tetap gagal, ganti jaringan (misalnya hotspot HP).</div>`;
function drawBTCChart() {
  if (!BTC) return;
  const k = BTC.K[btcTf], r = BTC.SR[btcTf];
  drawCandles($('#btcChart'), k, {show: 110, emas: [21, 50, 200], lines: [r.res && {p: r.res[1], col: 'var(--dn)'}, r.sup && {p: r.sup[0], col: 'var(--up)'}].filter(Boolean)});
}
$('#btcTf').onclick = e => { const b = e.target.closest('[data-tf]'); if (!b) return; btcTf = b.dataset.tf; $$('#btcTf .chip').forEach(c => c.classList.toggle('on', c === b)); drawBTCChart(); };
const EMA_COL = {21: '#e0a100', 50: '#2f6bff', 200: '#e5484d'};
function drawCandles(svg, k, o = {}) {
  const show = o.show || 110, fut = o.future || 0, w = svg.clientWidth || 600, h = +svg.getAttribute('height') || 260, p = 8, right = 70;
  const c = k.map(x => x.c), st = Math.max(0, k.length - show), ks = k.slice(st);
  const E = (o.emas || [50, 200]).map(n => [n, AD.ema(c, n)]);
  const vals = ks.flatMap(x => [x.h, x.l]);
  (o.lines || []).forEach(l => vals.push(l.p)); if (o.zone) vals.push(o.zone.top, o.zone.bot); if (o.rr) vals.push(o.rr.tp, o.rr.sl);
  let hi = Math.max(...vals), lo = Math.min(...vals); const pad0 = (hi - lo) * 0.05; hi += pad0; lo -= pad0;
  const cw = (w - right - p) / (ks.length + fut), sy = v => p + (hi - v) / ((hi - lo) || 1) * (h - 2 * p - 14), sx = i => p + i * cw + cw / 2, xEnd = w - right;
  let g = '';
  // grid
  for (let q = 1; q < 5; q++) { const yy = p + (h - 2 * p - 14) * q / 5; g += `<line x1="${p}" x2="${xEnd}" y1="${yy}" y2="${yy}" stroke="var(--line)" stroke-width=".6"/>`; }
  if (o.zone) { const zi = Math.max(0, (o.zone.i || 0) - st); g += `<rect x="${sx(zi) - cw / 2}" y="${sy(o.zone.top)}" width="${xEnd - sx(zi) + cw / 2}" height="${Math.max(2, sy(o.zone.bot) - sy(o.zone.top))}" fill="#16d0e8" opacity=".18"/><line x1="${sx(zi)}" x2="${xEnd}" y1="${sy(o.zone.top)}" y2="${sy(o.zone.top)}" stroke="#16d0e8" stroke-width=".8"/><line x1="${sx(zi)}" x2="${xEnd}" y1="${sy(o.zone.bot)}" y2="${sy(o.zone.bot)}" stroke="#16d0e8" stroke-width=".8"/><text x="${sx(zi) + 4}" y="${sy(o.zone.top) - 4}" style="fill:#16d0e8;font-size:10px">Zona SnR flip</text>`; }
  if (o.rr) { const x0 = sx(ks.length - 1), r = o.rr, up = r.tp > r.entry; g += `<rect x="${x0}" y="${sy(Math.max(r.entry, r.tp))}" width="${xEnd - x0}" height="${Math.abs(sy(r.tp) - sy(r.entry))}" fill="#22e39a" opacity=".22"/><rect x="${x0}" y="${sy(Math.max(r.entry, r.sl))}" width="${xEnd - x0}" height="${Math.abs(sy(r.sl) - sy(r.entry))}" fill="#ff5c72" opacity=".25"/><text x="${x0 + 4}" y="${sy(r.tp) + (up ? 12 : -4)}" style="fill:var(--up);font-size:10px;font-weight:700">TP ${n2(Math.abs(r.tp - r.entry) / r.entry * 100, 2)}% · ${n2(r.rr, 2)}R</text><text x="${x0 + 4}" y="${sy(r.sl) + (up ? 12 : -4)}" style="fill:var(--dn);font-size:10px;font-weight:700">SL ${n2(Math.abs(r.entry - r.sl) / r.entry * 100, 2)}%</text>`; }
  ks.forEach((x, i) => { const up = x.c >= x.o, col = up ? 'var(--up)' : 'var(--dn)'; g += `<line x1="${sx(i)}" x2="${sx(i)}" y1="${sy(x.h)}" y2="${sy(x.l)}" stroke="${col}"/><rect x="${sx(i) - cw * .35}" y="${Math.min(sy(x.o), sy(x.c))}" width="${Math.max(1, cw * .7)}" height="${Math.max(1, Math.abs(sy(x.o) - sy(x.c)))}" fill="${col}"/>`; });
  const span = hi - lo;
  E.forEach(([n, a]) => { let seg = [], segs = []; a.slice(st).forEach((v, i) => { if (v == null || v > hi + span * 0.15 || v < lo - span * 0.15) { if (seg.length > 1) segs.push(seg); seg = []; } else seg.push(sx(i).toFixed(1) + ',' + Math.max(0, Math.min(h - 14, sy(v))).toFixed(1)); }); if (seg.length > 1) segs.push(seg); segs.forEach(sg => g += `<polyline points="${sg.join(' ')}" fill="none" stroke="${EMA_COL[n] || '#888'}" stroke-width="1.3" opacity=".8"/>`); });
  (o.segs || []).forEach(q => { const a0 = q.i0 - st, a1 = q.i1 - st; if (a1 < 0) return; const b0 = Math.max(0, a0), v0 = q.p0 + (q.p1 - q.p0) * (b0 - a0) / ((a1 - a0) || 1); g += `<line x1="${sx(b0)}" y1="${sy(v0)}" x2="${Math.min(xEnd, sx(a1))}" y2="${sy(q.p1)}" stroke="${q.col}" stroke-width="${q.w || 2}" ${q.dash ? `stroke-dasharray="${q.dash}"` : ''}/>${q.label ? `<text x="${sx(b0) + 4}" y="${sy(v0) + 14}" style="fill:${q.col};font-size:10px">${esc(q.label)}</text>` : ''}`; });
  let lastY = -99; (o.lines || []).slice().sort((x, y) => y.p - x.p).forEach(l => { const ly = Math.max(sy(l.p) + 4, lastY + 12); lastY = ly; g += `<line x1="${p}" x2="${xEnd}" y1="${sy(l.p)}" y2="${sy(l.p)}" stroke="${l.col}" stroke-dasharray="5 4" stroke-width="1.2"/><text x="${xEnd + 4}" y="${ly}" style="fill:${l.col}">${l.label ? esc(l.label) + ' ' : ''}${price(l.p)}</text>`; });
  const last = ks[ks.length - 1];
  const nearL = (o.lines || []).some(l => Math.abs(sy(l.p) - sy(last.c)) < 12);
  g += `<line x1="${p}" x2="${xEnd}" y1="${sy(last.c)}" y2="${sy(last.c)}" stroke="var(--mute)" stroke-dasharray="2 3"/>${nearL ? '' : `<text x="${xEnd + 4}" y="${sy(last.c) + 4}" style="fill:var(--ink)">${price(last.c)}</text>`}<text x="${xEnd + 4}" y="${sy(hi) + 10}">${price(hi)}</text><text x="${xEnd + 4}" y="${sy(lo)}">${price(lo)}</text>`;
  if (o.mark) o.mark.forEach(mk => { const ii = mk.i - st; if (ii < 0) return; g += `<text x="${sx(ii)}" y="${sy(mk.p) + (mk.below ? 16 : -8)}" text-anchor="middle" style="fill:${mk.col || 'var(--ink)'};font-size:10px;font-weight:700">${esc(mk.t)}</text>`; });
  const d0 = new Date(ks[0].t), d1 = new Date(last.t);
  g += `<text x="${p}" y="${h - 2}">${d0.getDate()} ${MON[d0.getMonth()]}</text><text x="${sx(ks.length - 1)}" y="${h - 2}" text-anchor="end">${d1.getDate()} ${MON[d1.getMonth()]} ${pad(d1.getHours())}:00</text>`;
  svg.innerHTML = g;
}
function gauge(v) {
  const cx = 130, cy = 120, r = 95, pt = a => [cx + r * Math.cos(Math.PI * (1 - a)), cy - r * Math.sin(Math.PI * (1 - a))];
  const seg = [['#ff4f6d', 0, .25], ['#ff8a3d', .25, .45], ['#ffc145', .45, .55], ['#9be15d', .55, .75], ['#22e39a', .75, 1]];
  const arcs = seg.map(([c, a, b]) => { const [x1, y1] = pt(a + .006), [x2, y2] = pt(b - .006); return `<path d="M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}" stroke="${c}" stroke-width="16" fill="none" stroke-linecap="round"/>`; }).join('');
  const [nx, ny] = pt(v / 100);
  return `<svg class="gauge" viewBox="0 0 260 140" width="100%" height="150" role="img" aria-label="Fear and Greed ${v}">${arcs}<line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="var(--ink)" stroke-width="4" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="7" fill="var(--ink)"/><text x="20" y="138">0</text><text x="232" y="138">100</text></svg>`;
}
async function loadFNG() {
  try {
    const j = await getJ('https://api.alternative.me/fng/?limit=30', 600000), d = j.data, v = +d[0].value;
    LS.set('fngv', v); updTick();
    const lab = v <= 24 ? 'Takut ekstrem' : v <= 44 ? 'Takut' : v <= 55 ? 'Netral' : v <= 75 ? 'Serakah' : 'Serakah ekstrem';
    const col = v <= 44 ? 'var(--dn)' : v <= 55 ? 'var(--warn)' : 'var(--up)';
    const sp = d.slice().reverse().map(x => +x.value), sw = 260, shh = 40;
    $('#fng').innerHTML = `<div class="row"><b style="font-size:40px;color:${col}">${v}</b><span><b>${lab}</b><br><span class="note">Kemarin ${d[1].value} · 7 hari lalu ${d[7] ? d[7].value : '–'} · 30 hari lalu ${d[29] ? d[29].value : '–'}</span></span></div>
      ${gauge(v)}
      <svg viewBox="0 0 ${sw} ${shh}" width="100%" height="44" preserveAspectRatio="none"><polyline points="${sp.map((x, i) => (i / (sp.length - 1) * sw).toFixed(1) + ',' + (shh - x / 100 * shh).toFixed(1)).join(' ')}" fill="none" stroke="${col}" stroke-width="2"/></svg>
      <p class="note">Sumber: alternative.me. Takut ekstrem sering muncul dekat dasar, tapi bukan sinyal entry sendiri.</p>`;
  } catch (e) { $('#fng').innerHTML = '<div class="note">Fear &amp; Greed tidak bisa dimuat sekarang.</div>'; }
}
// Top trader (akun besar) Binance: pengganti gratis data whale.
async function topTrader(sym) {
  if (await probe()) return null;
  const h = await getJ(`${API}/futures/data/topLongShortPositionRatio?symbol=${sym}&period=1h&limit=25`, 600000);
  if (!h || !h.length) return null;
  const now = +h[h.length - 1].longShortRatio, prev = +h[0].longShortRatio, lp = +h[h.length - 1].longAccount * 100, ch = (now / prev - 1) * 100;
  const txt = ch > 5 ? 'Akun besar menambah long dalam 24 jam (tanda akumulasi).' : ch < -5 ? 'Akun besar mengurangi long / menambah short dalam 24 jam (tanda distribusi).' : 'Posisi akun besar relatif tetap dalam 24 jam.';
  return {now, prev, ch, lp, txt};
}
// Jadwal token unlock (cliff) 30 hari dari dataset terbuka DefiLlama. File besar, jadi disimpan 12 jam.
async function unlocks(force) {
  const c = LS.get('unl', null);
  if (!force && c && Date.now() - c.t < 12 * 3600e3) return c.d;
  const j = await (await fetch('https://defillama-datasets.llama.fi/emissionsIndex')).json(), now = Date.now() / 1000, out = [];
  (j.data || []).forEach(x => {
    const tp = x.tokenPrice && x.tokenPrice[0]; if (!tp || !tp.symbol) return;
    const ev = (x.events || []).filter(e => e.unlockType === 'cliff' && e.timestamp > now && e.timestamp < now + 30 * 86400);
    if (!ev.length) return;
    const tok = ev.reduce((a, e) => a + (e.noOfTokens || []).reduce((p, q) => p + (+q || 0), 0), 0), usd = tok * (+tp.price || 0);
    if (usd < 2e5) return;
    out.push({s: String(tp.symbol).toUpperCase(), n: x.name, d: ev[0].timestamp * 1000, usd, pct: x.circSupply ? tok / x.circSupply * 100 : null});
  });
  out.sort((a, b) => a.d - b.d);
  LS.set('unl', {t: Date.now(), d: out});
  return out;
}
const unlockOf = b => { const c = LS.get('unl', null); if (!c) return null; const k = b.replace(/^1000+|^1M/, ''); return c.d.find(u => u.s === k && u.d - Date.now() < 14 * 864e5 && (u.pct == null || u.pct >= 1)) || null; };
async function loadUnlocks(force) {
  const box = $('#unlBox'); if (!box) return;
  try {
    const l = await unlocks(force), tk = LS.get('exinfo', null), onB = new Set(tk ? tk.d.map(x => x.b.replace(/^1000+|^1M/, '')) : []);
    const rows = l.slice().sort((a, b) => b.usd - a.usd).slice(0, 15).sort((a, b) => a.d - b.d);
    box.innerHTML = rows.length ? `<div class="scroll"><table><thead><tr><th>Tanggal</th><th class="name">Koin</th><th class="n">Nilai</th><th class="n">% beredar</th></tr></thead><tbody>${rows.map(u => { const d = new Date(u.d), days = Math.ceil((u.d - Date.now()) / 864e5); return `<tr><td>${d.getDate()} ${MON[d.getMonth()]} <span class="note">(${days} hari lagi)</span></td><td class="name"><b>${esc(u.s)}</b>${onB.has(u.s) ? ' <span class="tag">Binance</span>' : ''}<br><span class="note">${esc(u.n)}</span></td><td class="n">${big(u.usd)}</td><td class="n ${u.pct >= 2 ? 'dn' : ''}">${u.pct == null ? '–' : n2(u.pct, 2) + '%'}</td></tr>`; }).join('')}</tbody></table></div><p class="note">Unlock besar (≥ 2% dari beredar) sering menekan harga beberapa hari sebelum dan sesudahnya. Di Screener koin seperti ini ditandai ⚠️. Sumber: DefiLlama, diperbarui tiap 12 jam.</p>` : '<div class="note">Tidak ada unlock besar dalam 30 hari.</div>';
  } catch (e) { box.innerHTML = '<div class="note">Jadwal unlock tidak bisa dimuat sekarang.</div>'; }
}
async function loadFut() {
  try {
    if (await probe()) { $('#futBox').innerHTML = FUT_NOTE; return; }
    const [pi, oiH, ls, tk, tt] = await Promise.all([
      getJ(API + '/fapi/v1/premiumIndex?symbol=BTCUSDT', 60000),
      getJ(API + '/futures/data/openInterestHist?symbol=BTCUSDT&period=4h&limit=7', 300000),
      getJ(API + '/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=4h&limit=1', 300000),
      getJ(API + '/futures/data/takerlongshortRatio?symbol=BTCUSDT&period=4h&limit=1', 300000).catch(() => null),
      topTrader('BTCUSDT').catch(() => null)
    ]);
    const fr = +pi.lastFundingRate * 100; LS.set('frBTC', fr); updTick();
    const oiNow = +oiH[oiH.length - 1].sumOpenInterestValue, oiOld = +oiH[0].sumOpenInterestValue, lsr = +ls[0].longShortRatio, tr = tk && tk[0] ? +tk[0].buySellRatio : null, oiCh = (oiNow / oiOld - 1) * 100;
    const item = (k, v, note) => `<div class="row"><span>${k}</span><b>${v}</b></div><div class="note" style="margin-top:-6px">${note}</div>`;
    const pc = BTC ? BTC.chg : 0;
    $('#futBox').innerHTML =
      item('Funding rate', `<span class="${fr > 0.03 ? 'dn' : fr < 0 ? 'up' : ''}">${sgn(fr, 4)}%</span>`, fr > 0.03 ? 'Positif tinggi: long ramai, rawan flush ke bawah.' : fr < 0 ? 'Negatif: short ramai, rawan short squeeze.' : 'Normal.') +
      item('Open interest', big(oiNow), `24 jam ${pct(oiCh, 1)}. ${oiCh > 2 && pc > 0 ? 'OI naik + harga naik: long baru masuk, tren ada tenaga.' : oiCh > 2 && pc < 0 ? 'OI naik + harga turun: short baru masuk.' : oiCh < -2 ? 'OI turun: posisi ditutup, gerakan kurang bertenaga.' : 'Datar: belum ada posisi baru yang meyakinkan.'}`) +
      item('Rasio akun long/short', n2(lsr, 2), lsr > 1.5 ? 'Akun long jauh lebih banyak: hati-hati turun mendadak.' : lsr < 0.8 ? 'Akun short lebih banyak.' : 'Seimbang.') +
      (tr != null ? item('Rasio taker beli/jual (4j)', n2(tr, 2), tr > 1 ? 'Pembeli agresif lebih banyak.' : 'Penjual agresif lebih banyak.') : '') + (DATASRC === 'bybit' ? '<p class="note">Sumber: Bybit Futures (lewat relay).</p>' : '') +
      (tt ? item('Top trader long/short (pengganti whale)', `${n2(tt.now, 2)} <span class="note">${n2(tt.lp, 0)}% long</span>`, `24 jam ${pct(tt.ch, 1)}. ${tt.txt}`) : '');
  } catch (e) { $('#futBox').innerHTML = apiErr(e); }
}
async function cryptoTickers() {
  const [tk, info] = await Promise.all([tickers(), exInfo()]), ok = new Map(info.filter(isCrypto).map(x => [x.s, x]));
  return tk.filter(t => ok.has(t.symbol)).map(t => ({s: t.symbol, b: ok.get(t.symbol).b, ch: +t.priceChangePercent, v: +t.quoteVolume, p: +t.lastPrice}));
}
async function loadMovers() {
  try {
    const l = (await cryptoTickers()).filter(t => t.v >= 3e6);
    const up = l.slice().sort((a, b) => b.ch - a.ch).slice(0, 6), dn = l.slice().sort((a, b) => a.ch - b.ch).slice(0, 6);
    const li = a => a.map(x => `<div class="row"><b>${esc(x.b)}</b><span class="note">${big(x.v)}</span><span class="${cls(x.ch)}">${pct(x.ch)}</span></div>`).join('');
    $('#movers').innerHTML = `<div class="list"><h3>Naik</h3>${li(up)}</div><div class="list"><h3>Turun</h3>${li(dn)}</div>`;
  } catch (e) { $('#movers').innerHTML = apiErr(e); }
}
async function loadDom() {
  try {
    const j = (await getJ('https://api.coingecko.com/api/v3/global', 600000)).data;
    const tot = j.total_market_cap.usd, bp = j.market_cap_percentage.btc, ep = j.market_cap_percentage.eth, up = j.market_cap_percentage.usdt || 0;
    const snap = {t: Date.now(), btc: bp, usdt: up, eth: ep, tot, t3: tot * (1 - (bp + ep) / 100)};
    LS.set('domNow', snap); updTick();
    let hist = LS.get('dom', []); if (!hist.length || Date.now() - hist[hist.length - 1].t > 3600e3) { hist.push(snap); hist = hist.slice(-400); LS.set('dom', hist); }
    const ago = h => hist.slice().reverse().find(x => Date.now() - x.t >= h * 3600e3 * 0.9);
    const d1 = ago(24), d7 = ago(24 * 7);
    const ch = (k, o, pts) => o ? (pts ? sgn(snap[k] - o[k], 2) + ' poin' : pct((snap[k] / o[k] - 1) * 100, 2)) : '–';
    const rows = [['USDT.D', n2(up, 2) + '%', 'usdt', 1], ['BTC.D', n2(bp, 2) + '%', 'btc', 1], ['ETH.D', n2(ep, 2) + '%', 'eth', 1], ['TOTAL', big(tot), 'tot', 0], ['TOTAL3', big(snap.t3), 't3', 0]];
    let season = 'Belum cukup data riwayat (buka halaman ini beberapa kali sehari). Sementara pakai perubahan market cap 24 jam.';
    if (d1) {
      const dB = snap.btc - d1.btc, dU = snap.usdt - d1.usdt, dT3 = snap.t3 / d1.t3 - 1;
      season = dU < 0 && dB > 0 ? 'BTC season: uang masuk kripto dan BTC paling kuat. Koin kecil sering ketinggalan, fokus BTC dan koin besar.'
        : dU < 0 && dB < 0 && dT3 > 0 ? 'Altcoin menguat: USDT.D dan BTC.D turun, TOTAL3 naik. Fase bagus untuk altcoin dengan struktur naik.'
        : dU > 0 ? 'Risk-off: USDT.D naik, uang keluar ke stablecoin. Kurangi long, utamakan short atau tunggu.' : 'Campur: belum ada arah jelas, tunggu.';
    }
    $('#domBox').innerHTML = `<div class="scroll"><table><thead><tr><th></th><th class="n">Sekarang</th><th class="n">24j</th><th class="n">7h</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${r[0]}</b></td><td class="n">${r[1]}</td><td class="n">${ch(r[2], d1, r[3])}</td><td class="n">${ch(r[2], d7, r[3])}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">Market cap total 24 jam: <span class="${cls(j.market_cap_change_percentage_24h_usd)}">${pct(j.market_cap_change_percentage_24h_usd, 2)}</span></p>
      <div class="banner" style="margin:0">${esc(season)}</div><p class="note">USDT.D turun = uang masuk kripto. BTC.D naik = BTC lebih kuat dari altcoin. TOTAL3 naik = altcoin selain BTC/ETH ikut naik. Sumber: CoinGecko.</p>`;
  } catch (e) { $('#domBox').innerHTML = '<div class="note">Data dominance (CoinGecko) tidak bisa dimuat sekarang. Coba lagi beberapa menit lagi.</div>'; }
}
function renderBreadth() {
  const sc = LS.get('scan', null), box = $('#breadthBox');
  if (!sc || !sc.br) { box.innerHTML = '<div class="note">Jalankan scan di tab Screener dulu.</div>'; return; }
  const b = sc.br, hist = LS.get('breadth', []);
  const k = (l, v, s) => `<div class="kpi"><span>${l}</span><b>${v}</b><small>${s || ''}</small></div>`;
  const sw = 300, shh = 60, line = key => hist.length > 1 ? `<polyline points="${hist.map((x, i) => (i / (hist.length - 1) * sw).toFixed(1) + ',' + (shh - x[key] / 100 * shh).toFixed(1)).join(' ')}" fill="none" stroke="${key === 'h4' ? 'var(--acc)' : 'var(--warn)'}" stroke-width="2"/>` : '';
  box.innerHTML = `<div class="kpis" style="margin:0">${k('Di atas EMA21 H4', n2(b.h4, 1) + '%')}${k('Di atas EMA21 H1', n2(b.h1, 1) + '%', 'momentum pendek')}${k('Struktur H4 naik vs turun', `<span class="up">${b.up}</span> vs <span class="dn">${b.dn}</span>`, b.side + ' sideways/transisi')}${k('Koin hijau 24j', n2(b.green, 1) + '%', 'median ' + pct(b.med, 2))}${k('Koin dihitung', b.n, 'vol ≥ ' + big(sc.min))}</div>
    ${hist.length > 1 ? `<svg viewBox="0 0 ${sw} ${shh}" width="100%" height="64" preserveAspectRatio="none"><line x1="0" x2="${sw}" y1="${shh / 2}" y2="${shh / 2}" stroke="var(--line)" stroke-dasharray="4 4"/>${line('h4')}${line('h1')}</svg><p class="note"><span style="color:var(--acc)">━</span> % di atas EMA21 H4 · <span style="color:var(--warn)">━</span> H1 · garis putus = 50%. Riwayat dari scan-scanmu.</p>` : ''}
    <div class="banner ${b.h4 >= 60 ? 'g' : b.h4 <= 40 ? 'r' : 'y'}" style="margin:0">${b.h4 >= 70 ? 'Market sehat: mayoritas koin kuat.' : b.h4 >= 50 ? 'Cukup sehat: pilih koin yang strukturnya paling rapi.' : b.h4 >= 40 ? 'Lemah: kenaikan altcoin lebih gampang gagal.' : 'Mayoritas koin lemah: hindari long altcoin.'}</div>`;
}
async function loadFunding() {
  try {
    if (await probe()) { $('#fundBox').innerHTML = FUT_NOTE; return; }
    const [pi, fi, l] = await Promise.all([getJ(API + '/fapi/v1/premiumIndex', 120000), getJ(API + '/fapi/v1/fundingInfo', 3600e3).catch(() => []), cryptoTickers()]);
    const iv = Object.fromEntries((fi || []).map(x => [x.symbol, x.fundingIntervalHours || 8])), vol = new Map(l.filter(t => t.v >= 1e6).map(t => [t.s, t]));
    const rows = pi.filter(x => vol.has(x.symbol)).map(x => { const h = iv[x.symbol] || 8, r = +x.lastFundingRate * 100; return {b: vol.get(x.symbol).b, r8: r * 8 / h, h, ch: vol.get(x.symbol).ch}; });
    const pos = rows.slice().sort((a, b) => b.r8 - a.r8).slice(0, 8), neg = rows.slice().sort((a, b) => a.r8 - b.r8).slice(0, 8);
    const li = a => a.map(x => `<div class="row"><b>${esc(x.b)}</b><span class="note">${x.h}j · 24j ${pct(x.ch)}</span><span class="${x.r8 > 0 ? 'dn' : 'up'}">${sgn(x.r8, 3)}%</span></div>`).join('');
    $('#fundBox').innerHTML = `<div class="list"><h3>Paling positif</h3>${li(pos)}</div><div class="list"><h3>Paling negatif</h3>${li(neg)}</div>`;
  } catch (e) { $('#fundBox').innerHTML = apiErr(e); }
}
async function loadOI() {
  try {
    if (await probe()) { $('#oiBox').innerHTML = FUT_NOTE; return; }
    const l = (await cryptoTickers()).sort((a, b) => b.v - a.v).slice(0, 40);
    const rows = (await pool(l, 5, async x => { const h = await getJ(`${API}/futures/data/openInterestHist?symbol=${x.s}&period=1h&limit=25`, 600000); const a = +h[0].sumOpenInterestValue, z = +h[h.length - 1].sumOpenInterestValue; return {...x, oi: z, oiCh: (z / a - 1) * 100}; })).filter(r => r && !r.err);
    const mean = r => r.oiCh > 0 && r.ch > 0 ? 'Long baru masuk' : r.oiCh > 0 && r.ch < 0 ? 'Short baru masuk' : r.oiCh < 0 && r.ch > 0 ? 'Short ditutup (squeeze)' : 'Long ditutup';
    rows.sort((a, b) => Math.abs(b.oiCh) - Math.abs(a.oiCh));
    $('#oiBox').innerHTML = `<div class="scroll"><table><thead><tr><th class="name">Koin</th><th class="n">OI 24j</th><th class="n">Harga 24j</th><th class="n">OI</th><th>Artinya</th></tr></thead><tbody>${rows.slice(0, 12).map(r => `<tr><td class="name"><b>${esc(r.b)}</b>${(c => c ? `<br><span class="note">${esc(c)}</span>` : '')((SEC_ALL[r.b] || SEC_ALL[r.b.replace(/^1000+|^1M/, '')] || [])[0])}</td><td class="n ${cls(r.oiCh)}">${pct(r.oiCh)}</td><td class="n ${cls(r.ch)}">${pct(r.ch)}</td><td class="n">${big(r.oi)}</td><td>${esc(mean(r))}</td></tr>`).join('')}</tbody></table></div>`;
  } catch (e) { $('#oiBox').innerHTML = apiErr(e); }
}
let corrTab = 'ikut';
function renderCorr() {
  const sc = LS.get('scan', null);
  $('#corrTabs').innerHTML = [['ikut', 'Paling ikut BTC'], ['lepas', 'Lepas dari BTC'], ['beta', 'Beta tinggi']].map(([k, l]) => `<button class="chip ${k === corrTab ? 'on' : ''}" data-c="${k}">${l}</button>`).join('');
  if (!sc) { $('#corrBox').innerHTML = '<div class="note">Jalankan scan di tab Screener dulu.</div>'; return; }
  let r = sc.rows.filter(x => x.corr != null && x.v >= 5e6 && x.b !== 'BTC');
  r = corrTab === 'ikut' ? r.sort((a, b) => b.corr - a.corr) : corrTab === 'lepas' ? r.sort((a, b) => Math.abs(a.corr) - Math.abs(b.corr)) : r.sort((a, b) => b.beta - a.beta);
  $('#corrBox').innerHTML = `<div class="scroll"><table><thead><tr><th class="name">Koin</th><th class="n">Korelasi</th><th class="n">Beta</th><th class="n">24j</th><th class="n">Volume</th></tr></thead><tbody>${r.slice(0, 10).map(x => `<tr><td class="name"><b>${esc(x.b)}</b></td><td class="n">${n2(x.corr, 2)}</td><td class="n">${n2(x.beta, 2)}×</td><td class="n ${cls(x.ch)}">${pct(x.ch)}</td><td class="n">${big(x.v)}</td></tr>`).join('')}</tbody></table></div>`;
}
$('#corrTabs').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; corrTab = b.dataset.c; renderCorr(); };
async function loadChain() {
  const box = $('#chainBox'), parts = [];
  try {
    const sc = await getJ('https://stablecoins.llama.fi/stablecoincharts/all', 3600e3), v = sc.map(x => +(x.totalCirculatingUSD && x.totalCirculatingUSD.peggedUSD || 0)).filter(Boolean);
    const now = v[v.length - 1], d7 = v[v.length - 8], d30 = v[v.length - 31], sp = v.slice(-90), mn = Math.min(...sp), mx = Math.max(...sp);
    parts.push(`<h3>Market cap stablecoin</h3><div class="row"><b style="font-size:22px">${big(now)}</b><span class="note">7h <span class="${cls(now - d7)}">${pct((now / d7 - 1) * 100, 2)}</span> · 30h <span class="${cls(now - d30)}">${pct((now / d30 - 1) * 100, 2)}</span></span></div><svg viewBox="0 0 300 50" width="100%" height="50" preserveAspectRatio="none"><polyline points="${sp.map((x, i) => (i / (sp.length - 1) * 300).toFixed(1) + ',' + (48 - (x - mn) / ((mx - mn) || 1) * 46).toFixed(1)).join(' ')}" fill="none" stroke="var(--acc)" stroke-width="2"/></svg><p class="note">Supply stablecoin naik = ada uang baru siap masuk kripto.</p>`);
  } catch (e) { parts.push('<p class="note">Data stablecoin tidak bisa dimuat.</p>'); }
  try {
    const ch = (await getJ('https://api.llama.fi/v2/chains', 3600e3)).sort((a, b) => b.tvl - a.tvl), tot = ch.reduce((s, x) => s + (x.tvl || 0), 0);
    parts.push(`<h3>TVL DeFi · ${big(tot)}</h3>${ch.slice(0, 8).map(x => `<div class="row" style="gap:8px"><span style="width:110px">${esc(x.name)}</span><div class="barh" style="flex:1"><i style="width:${x.tvl / ch[0].tvl * 100}%"></i></div><span class="note" style="width:86px;text-align:right">${big(x.tvl)}</span></div>`).join('')}<p class="note">TVL = dana yang dikunci di aplikasi DeFi. Chain dengan TVL naik kencang biasanya koin-koinnya ikut ramai.</p>`);
  } catch (e) { parts.push('<p class="note">Data TVL tidak bisa dimuat.</p>'); }
  try {
    const d = await getJ('https://api.llama.fi/overview/dexs?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true', 3600e3);
    parts.push(`<h3>Volume DEX 24 jam</h3><div class="row"><b style="font-size:20px">${big(d.total24h)}</b><span class="note">vs kemarin <span class="${cls(d.change_1d)}">${pct(d.change_1d, 2)}</span>${d.change_7d != null ? ` · 7h <span class="${cls(d.change_7d)}">${pct(d.change_7d, 2)}</span>` : ''}</span></div>${(d.protocols || []).sort((a, b) => (b.total24h || 0) - (a.total24h || 0)).slice(0, 5).map(x => `<div class="row"><span>${esc(x.name)}</span><span class="note">${big(x.total24h || 0)}</span></div>`).join('')}`);
  } catch (e) {}
  try {
    const f = await getJ('https://api.llama.fi/overview/fees?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true', 3600e3);
    parts.push(`<h3>Fees protokol (7 hari)</h3>${(f.protocols || []).sort((a, b) => (b.total7d || 0) - (a.total7d || 0)).slice(0, 6).map(x => `<div class="row"><span>${esc(x.name)}</span><span class="note">${big(x.total7d || 0)}</span></div>`).join('')}<p class="note">Fees besar dan naik = aplikasinya benar-benar dipakai.</p>`);
  } catch (e) {}
  box.innerHTML = parts.join('') || '<div class="note">Data on-chain tidak bisa dimuat sekarang.</div>';
}
function renderEvents() {
  const day = wibDay(), ev = allEvents().filter(e => e.d >= localDay(new Date(parseDay(day).getTime() - 86400e3)));
  $('#events').innerHTML = ev.slice(0, 14).map(e => `<div class="row"><span><b>${esc(fmtDay(e.d))}</b> <span class="mute">${esc(e.t)} WIB</span><br>${esc(e.n)}</span>${e.fixed ? `<span class="tag ${e.low ? '' : 'r'}">${e.low ? 'rendah' : 'besar'}</span>` : `<button class="btn sm del" data-ev="${e.i}">Hapus</button>`}</div>`).join('') || '<div class="note">Tidak ada jadwal.</div>';
}
$('#events').onclick = e => { const b = e.target.closest('[data-ev]'); if (!b) return; EV.splice(+b.dataset.ev, 1); saveMeta(); renderEvents(); };
$('#addEvent').onclick = () => {
  openDlg('Tambah jadwal berita', `<div class="form"><label class="f">Tanggal (WIB)<input type="date" id="evD"></label><label class="f">Jam (WIB)<input type="time" id="evT" value="19:30"></label><label class="f" style="grid-column:1/-1">Nama berita<input id="evN" placeholder="mis. NFP, PCE, pidato Ketua Fed"></label></div><button class="btn pri" id="evSave" style="margin-top:12px">Simpan</button>`);
  $('#evSave').onclick = () => { const d = $('#evD').value, n = $('#evN').value.trim(); if (!d || !n) return toast('Isi tanggal dan nama'); EV.push({d, t: $('#evT').value || '00:00', n}); saveMeta(); dlg.close(); renderMarket(); };
};
$('#mRefresh').onclick = () => { Object.keys(cache).forEach(k => delete cache[k]); renderMarket(true); };

/* =========================================================
   SEKTOR
   ========================================================= */
const SECT = {
  'AI': 'FET TAO RENDER WLD VIRTUAL AIXBT ARKM GRASS IO PHA NMR AIO COOKIE GRIFFAIN SWARMS ZEREBRO GOAT ACT AVAAI KAITO SAHARA UAI CGPT AI16Z ALCH TURBO RECALL AIOT BLUAI SKYAI VANA PROVE ALLO NEWT',
  'Meme': 'DOGE 1000PEPE 1000SHIB 1000BONK WIF 1000FLOKI FARTCOIN TRUMP PENGU PNUT POPCAT MEW BRETT NEIRO MOODENG 1000CHEEMS BOME MEME USELESS JELLYJELLY PIPPIN CHILLGUY BANANAS31 1000SATS 1000RATS DOGS MELANIA 1MBABYDOGE BROCCOLI714 GIGGLE PEOPLE BULLA 1000LUNC HAJIMI PUMP SPX MUBARAK TST',
  'Layer 1': 'BTC ETH SOL BNB XRP ADA AVAX DOT NEAR SUI APT TRX TON ATOM ICP ALGO HBAR XLM LTC BCH ETC SEI KAS INJ TIA EGLD FIL HYPE MON S BERA XTZ KAIA IOTA FLOW CELO NEO QTUM ZIL ONE MINA ROSE VET THETA KSM XPL 0G SOMI',
  'Privacy': 'ZEC XMR DASH ZEN ROSE SCRT DUSK',
  'Layer 2': 'ARB OP POL STRK ZK MANTA METIS IMX LINEA SCR TAIKO MOVE LSK SOPH ZRO W AXL STG CELR SKL BLAST MERL B2 HEMI',
  'DeFi': 'UNI AAVE CRV LDO PENDLE ENA JUP RAYSOL DYDX GMX SUSHI 1INCH COMP SKY SNX CAKE MORPHO EIGEN ETHFI AERO JTO COW EUL RESOLV SYRUP LISTA HAEDAL DEXE YFI UMA RUNE ORCA DRIFT KMNO FLUID USUAL FF SPK WLFI BANK',
  'Perp DEX': 'ASTER AVNT APEX F ORDER LIGHTER HYPE DYDX GMX DRIFT JUP',
  'RWA': 'ONDO PLUME OM MANTRA CFG POLYX TRU LIT',
  'Gaming & NFT': 'AXS SAND MANA GALA APE PIXEL BIGTIME ILV YGG SUPER MAGIC PORTAL XAI ALICE GMT ENJ BEAMX NOT HMSTR CATI MAVIA ACE BLUR ANIME',
  'Infra & Oracle': 'LINK PYTH API3 BAND GRT TRB AR STORJ ANKR RLC AKT THE SSV ENS ICNT WAL NIL',
  'Exchange': 'BNB OKB CRO GT KCS LEO BGB'
};
const SEC_OF = {}; Object.entries(SECT).forEach(([k, v]) => v.split(' ').forEach(c => SEC_OF[c] = SEC_OF[c] || k));
const SEC_ALL = {}; Object.entries(SECT).forEach(([k, v]) => v.split(' ').forEach(c => [c, c.replace(/^1000+|^1M/, '')].forEach((x, j) => { if (j && x === c) return; (SEC_ALL[x] = SEC_ALL[x] || []).push(k); })));
const PAL = ['#00a86b', '#2f6bff', '#e5484d', '#e0a100', '#8e4ec6', '#12a594', '#d6409f', '#f76b15', '#6e56cf', '#889096', '#0091ff'];
async function renderSector(force) {
  try {
    if (force) Object.keys(cache).forEach(k => delete cache[k]);
    const tk = await tickers(), map = {};
    tk.forEach(t => { if (!t.symbol.endsWith('USDT')) return; const b = t.symbol.slice(0, -4); if (+t.quoteVolume < 1e6) return; (SEC_ALL[b] || []).forEach(sec => (map[sec] = map[sec] || []).push({b, ch: +t.priceChangePercent, v: +t.quoteVolume})); });
    const scan = LS.get('scan', null), rowOf = scan ? Object.fromEntries(scan.rows.map(r => [r.b, r])) : {};
    const rows = Object.entries(map).map(([k, a]) => ({k, a, avg: a.reduce((s, x) => s + x.ch, 0) / a.length, vw: a.reduce((s, x) => s + x.ch * x.v, 0) / a.reduce((s, x) => s + x.v, 0), green: a.filter(x => x.ch > 0).length,
      upT: scan ? a.filter(x => rowOf[x.b] && rowOf[x.b].st4 && rowOf[x.b].st4.dir === 1).length : null, entry: scan ? a.filter(x => rowOf[x.b] && ['entry', 'siap'].includes(rowOf[x.b].sig)).map(x => x.b) : []})).sort((a, b) => b.avg - a.avg);
    const mx = Math.max(1, ...rows.map(r => Math.abs(r.avg)));
    const best = rows[0], worst = rows[rows.length - 1];
    $('#secTitle').textContent = best ? `Rotasi sektor: ${best.k} paling kuat` : 'Rotasi sektor';
    $('#sectorBars').innerHTML = rows.map(r => `<div class="row" style="gap:10px"><b style="width:120px">${esc(r.k)}</b><div style="flex:1;display:flex"><div style="width:50%;display:flex;justify-content:flex-end">${r.avg < 0 ? `<i style="display:block;height:16px;border-radius:4px;width:${-r.avg / mx * 100}%;background:var(--dn)"></i>` : ''}</div><div style="width:50%">${r.avg >= 0 ? `<i style="display:block;height:16px;border-radius:4px;width:${r.avg / mx * 100}%;background:var(--up)"></i>` : ''}</div></div><span class="${cls(r.avg)}" style="width:70px;text-align:right">${pct(r.avg, 2)}</span></div>`).join('') + (best && worst ? `<p class="note">Terkuat ${esc(best.k)} (${pct(best.avg, 2)}), terlemah ${esc(worst.k)} (${pct(worst.avg, 2)}). Cari setup long di sektor kuat, short di sektor lemah.</p>` : '');
    $('#sectorCards').innerHTML = rows.map(r => { const s = r.a.slice().sort((a, b) => b.ch - a.ch); return `<div class="card"><div class="row"><h3>${esc(r.k)}</h3><span class="${cls(r.avg)}">${pct(r.avg, 2)}</span></div><p class="note">${r.green}/${r.a.length} koin hijau · tertimbang volume ${pct(r.vw, 2)}${r.upT != null ? ` · ${r.upT} struktur H4 naik` : ''}</p>${r.entry.length ? `<p class="note"><b>Sinyal screener:</b> ${r.entry.map(esc).join(', ')}</p>` : ''}<div class="list">${s.slice(0, 3).map(x => `<div class="row"><span>${esc(x.b)}</span><span class="${cls(x.ch)}">${pct(x.ch)}</span></div>`).join('')}${s.length > 3 ? s.slice(-2).reverse().map(x => `<div class="row"><span>${esc(x.b)}</span><span class="${cls(x.ch)}">${pct(x.ch)}</span></div>`).join('') : ''}</div></div>`; }).join('');
    drawSecLine(rows.map(r => r.k), scan);
  } catch (e) { $('#sectorBars').innerHTML = apiErr(e); }
}
function drawSecLine(names, scan) {
  const svg = $('#secChart'), w = svg.clientWidth || 600, h = 260, p = 40;
  if (!scan || !scan.rows.some(r => r.c24)) { svg.innerHTML = `<text x="${w / 2}" y="${h / 2}" text-anchor="middle">Jalankan scan di Screener dulu</text>`; $('#secLegend').innerHTML = ''; return; }
  const series = names.map((k, i) => { const m = scan.rows.filter(r => r.c24 && (SEC_ALL[r.b] || []).includes(k)); if (m.length < 2) return null; const n = m[0].c24.length; const avg = Array.from({length: n}, (_, j) => m.reduce((s, r) => s + (r.c24[j] || 0), 0) / m.length); return {k, avg, col: PAL[i % PAL.length]}; }).filter(Boolean);
  if (!series.length) { svg.innerHTML = ''; return; }
  const all = series.flatMap(s => s.avg), mn = Math.min(0, ...all), mx = Math.max(0, ...all), n = series[0].avg.length;
  const sx = i => p + i / (n - 1) * (w - p - 10), sy = v => 10 + (mx - v) / ((mx - mn) || 1) * (h - 40);
  svg.innerHTML = `<line x1="${p}" x2="${w - 10}" y1="${sy(0)}" y2="${sy(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>` + series.map(s => `<polyline points="${s.avg.map((v, i) => sx(i).toFixed(1) + ',' + sy(v).toFixed(1)).join(' ')}" fill="none" stroke="${s.col}" stroke-width="2"/>`).join('') + `<text x="4" y="${sy(mx) + 4}">${pct(mx, 1)}</text><text x="4" y="${sy(mn) + 4}">${pct(mn, 1)}</text><text x="${p}" y="${h - 8}">24 jam lalu</text><text x="${w - 10}" y="${h - 8}" text-anchor="end">sekarang</text>`;
  $('#secLegend').innerHTML = series.map(s => `<span class="tag" style="border-left:4px solid ${s.col}">${esc(s.k)} ${pct(s.avg[s.avg.length - 1], 1)}</span>`).join('');
}
$('#sRefresh').onclick = () => renderSector(true);

/* =========================================================
   SCREENER
   ========================================================= */
let scFilter = 'aktif', scanning = false;
const KCACHE = {};
const SIG = {entry: ['Entry', 'g', 0], siap: ['Siap-siap', 'y', 1], pantau: ['Pantau', '', 2], skip: ['–', '', 3]};
const tier = v => v >= 15e6 ? ['1%', 'g'] : v >= 3e6 ? ['0,5%', 'y'] : ['Skip', 'r'];
async function pool(items, n, fn, prog) {
  let i = 0, done = 0; const out = [];
  await Promise.all(Array.from({length: n}, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = {err: e.message, ...items[k]}; } done++; prog && prog(done, items.length); } }));
  return out;
}
const srcTxt = g => { const o = g.filter(r => r.src === 'okx').map(r => r.b), s = g.filter(r => r.src === 'spot').map(r => r.b); return (o.length ? ` · ${o.length} koin dari OKX Futures (${o.join(', ')})` : '') + (s.length ? ` · ${s.length} koin dari Binance Spot (${s.join(', ')})` : ''); };
const retry = async (f, n = 3) => { for (let a = 0; a < n; a++) { try { return await f(); } catch (e) { if (a === n - 1) throw e; await new Promise(r => setTimeout(r, (DATASRC === 'bybit' ? 1500 : 700) * (a + 1))); } } };
const slim = (x, a) => ({s: x.s, b: x.b, v: x.v, ch: x.ch, ob: x.ob, tfi: x.tfi, p: a.t1.c, side: a.side, st: {s: a.st.s, brk: a.st.brk, dir: a.st.dir, strong: a.st.strong}, st4: a.st4,
  zs: {txt: a.zs.txt, code: a.zs.code, dist: a.zs.dist}, z: a.z && {top: a.z.top, bot: a.z.bot, kind: a.z.kind, tests: a.z.tests, fresh: a.z.fresh}, pl: a.pl, score: a.score, grade: a.grade, sig: a.sig, why: a.why,
  cp: a.cp && {bars: a.cp.bars, pattern: a.cp.pattern, ok: a.cp.ok}, fz: a.fs && {z: !!a.fs.zoneOk, t: !!a.fs.tlOk, b: !!a.fs.breakout, n: (a.fs.checks || []).filter(c => c.ok === true).length, m: (a.fs.checks || []).length}, rec: a.rec && a.rec.act, t2up: a.t2.up, d21: a.t1.d21, d21h4: a.t4.d21, atrPct: a.atrPct, pb: a.pb.ok});
async function runScan() {
  if (scanning) return; scanning = true;
  const min = +$('#scVol').value, tf = $('#scTF').value, btn = $('#scRun'); btn.disabled = true; btn.textContent = 'Scanning…';
  try {
    $('#scProg').textContent = 'Mengambil daftar koin…';
    const [info, tk, kb] = await retry(() => Promise.all([exInfo(), tickers(true), klines('BTCUSDT', '1h', 499)]), 3);
    const tradfi = $('#scTradfi').checked; LS.set('tradfi', tradfi);
    const ok = new Map(info.filter(x => tradfi || isCrypto(x)).map(x => [x.s, x]));
    const list = tk.filter(t => ok.has(t.symbol) && +t.quoteVolume >= min).map(t => ({s: t.symbol, b: ok.get(t.symbol).b, v: +t.quoteVolume, ch: +t.priceChangePercent, ob: ok.get(t.symbol).ob, tfi: !isCrypto(ok.get(t.symbol))})).sort((a, b) => b.v - a.v);
    unlocks().catch(() => {});
    const FR = new Map(); try { (await getJ(API + '/fapi/v1/premiumIndex', 120000)).forEach(x => FR.set(x.symbol, +x.lastFundingRate * 100)); } catch (e) {}
    const btcR = AD.rets(kb.slice(-73)), btcT = kb[kb.length - 1].t;
    const rows = await pool(list, DATASRC === 'bybit' ? 2 : 6, async x => {
      const k1 = await klinesSafe(x.s, '1h', 499); if (k1.length < 120) throw new Error('data kurang');
      KCACHE[x.s + '1h'] = k1;
      let k4 = null, a = AD.analyze(k1, null, {tf});
      if (tf === '4h' || a.sig !== 'skip' || a.score >= 45) { try { k4 = await klinesSafe(x.s, '4h', 300); KCACHE[x.s + '4h'] = k4; a = AD.analyze(k1, k4, {tf}); } catch (e) {} }
      const r = slim(x, a); if (k1.src) r.src = k1.src; if (FR.has(x.s)) r.fr = FR.get(x.s);
      r.ch1 = (k1[k1.length - 1].c / k1[k1.length - 2].c - 1) * 100;
      if (k1[k1.length - 1].t === btcT) { const pc = AD.pearson(AD.rets(k1.slice(-73)), btcR); if (pc) { r.corr = +pc.corr.toFixed(3); r.beta = +pc.beta.toFixed(3); } }
      const base = k1[k1.length - 25] && k1[k1.length - 25].c; if (base) r.c24 = k1.slice(-25).map(q => +((q.c / base - 1) * 100).toFixed(2));
      return r;
    }, (d, t) => $('#scProg').textContent = `Membaca chart ${d} dari ${t} koin…`);
    for (let i = 0; i < rows.length; i++) if (rows[i] && rows[i].err) { $('#scProg').textContent = `Mencoba ulang ${list[i].b}…`; await new Promise(r => setTimeout(r, 4000)); try { const k1 = await klinesSafe(list[i].s, '1h', 499), k4 = await klinesSafe(list[i].s, '4h', 300).catch(() => null); KCACHE[list[i].s + '1h'] = k1; KCACHE[list[i].s + '4h'] = k4; const a = AD.analyze(k1, k4, {tf}); const r = slim(list[i], a); if (k1.src) r.src = k1.src; if (FR.has(list[i].s)) r.fr = FR.get(list[i].s); r.ch1 = (k1[k1.length - 1].c / k1[k1.length - 2].c - 1) * 100; rows[i] = r; } catch (e) {} }
    const good = rows.filter(r => !r.err), failed = rows.filter(r => r.err).map(r => r.b), whyFail = rows.filter(r => r.err).slice(0, 3).map(r => r.b + ': ' + r.err).join(' | ');
    const chs = good.map(r => r.ch).sort((a, b) => a - b);
    const br = {n: good.length, h1: good.filter(r => r.d21 > 0).length / (good.length || 1) * 100, h4: good.filter(r => r.d21h4 > 0).length / (good.length || 1) * 100,
      up: good.filter(r => r.st4 && r.st4.dir === 1).length, dn: good.filter(r => r.st4 && r.st4.dir === -1).length, green: good.filter(r => r.ch > 0).length / (good.length || 1) * 100, med: chs[Math.floor(chs.length / 2)] || 0};
    br.side = br.n - br.up - br.dn;
    const hist = LS.get('breadth', []); hist.push({t: Date.now(), h4: +br.h4.toFixed(1), h1: +br.h1.toFixed(1)}); LS.set('breadth', hist.slice(-120));
    LS.set('scan', {t: Date.now(), min, tf, rows: good, failed, br}); if (+S.autoS) LS.set('nextScan', nextScanAt());
    const ns = good.filter(r => r.sig === 'entry').length, nsp = good.filter(r => r.sig === 'siap').length;
    $('#scProg').textContent = `Selesai: ${good.length} koin dibaca${failed.length ? ', gagal: ' + failed.join(', ') + ' (alasan: ' + whyFail + ')' : ', tidak ada yang gagal'}${srcTxt(good)}. ${ns} Entry, ${nsp} Siap-siap.`;
  } catch (e) { $('#scProg').innerHTML = /membatasi/.test(e.message) ? `<div class="banner y" style="margin:0">${esc(e.message)}. Hasil scan terakhir tetap ditampilkan di bawah.</div>` : apiErr(e); }
  scanning = false; btn.disabled = false; btn.textContent = 'Scan sekarang';
  updLines(); updTick();
  drawScan();
}
function renderScreener() {
  $('#scTradfi').checked = LS.get('tradfi', false);
  const sc = LS.get('scan', null);
  $('#scFilter').innerHTML = [['aktif', 'Semua sinyal'], ['pola', '📐 Pola ✅ ≥18 jam'], ['entry', 'Entry'], ['siap', 'Siap-siap'], ['pantau', 'Pantau'], ['long', 'Long'], ['short', 'Short'], ['watch', '★ Watchlist'], ['all', 'Semua koin']].map(([k, l]) => `<button class="chip ${k === scFilter ? 'on' : ''}" data-f="${k}">${l}</button>`).join('');
  const v = btcVerdict(BTC), ns = newsStatus();
  probe().then(() => { const el = $('#spotBanS'); if (el) el.innerHTML = spotBanner(); });
  $('#scBanner').innerHTML = `<div id="spotBanS"></div><div class="banner ${v.c}"><b>Filter BTC: ${esc(v.label)}.</b> ${esc(v.txt)} <span class="note">${ns.block ? '· ' + esc(ns.txt) + ' → tidak ada order baru.' : ''}</span></div>`;
  if (!BTC) loadBTC().then(() => cur === 'screener' && renderScreener()).catch(() => {});
  if (sc) { $('#scProg').textContent = `Scan terakhir ${new Date(sc.t).toLocaleString('id-ID', {dateStyle: 'medium', timeStyle: 'short'})} · ${sc.rows.length} koin (vol ≥ ${big(sc.min)}, struktur ${sc.tf === '4h' ? 'H4' : 'H1'})${sc.failed && sc.failed.length ? ' · gagal: ' + sc.failed.join(', ') : ''}.`; if (sc.tf) $('#scTF').value = sc.tf; }
  renderAlerts();
  updLines();
  drawScan();
}
const polaCell = (cp, fz) => !cp || !cp.bars ? '<span class="note">–</span>' : `<span class="tag ${cp.ok ? 'g' : /lanjut|Belum|Baru|Masih/.test(cp.pattern) ? '' : 'y'}">${esc(cp.pattern)}</span> <span class="note">${cp.bars} jam ${cp.ok ? '✅' : cp.bars >= 10 && cp.bars < 18 ? '🟡' : '❌'}</span>${fz ? `<br><span class="note" title="Zona SnR · Trendline · Break">${fz.z ? '🟢' : '⚪'}Zona ${fz.t ? '🟢' : '⚪'}TL ${fz.b ? '🟢' : '⏳'}Break · ${fz.n}/${fz.m}</span>` : ''}`;
const stCell = r => `<span class="tag ${r.st.dir === 1 ? 'g' : r.st.dir === -1 ? 'r' : 'y'}">${esc(r.st.s)}</span>${r.st.brk ? `<br><span class="note">${esc(r.st.brk)}</span>` : ''}`;
const zsCls = c => ({rej: 'g', in: 'g', near: 'y', toward: '', far: '', left: '', broken: 'r', none: ''})[c] || '';
function drawScan() {
  const sc = LS.get('scan', null), tb = $('#scTable tbody');
  if (!sc || !sc.rows[0] || !sc.rows[0].st) { tb.innerHTML = ''; $('#scEmpty').hidden = false; $('#scEmpty').textContent = sc ? 'Format scan lama. Tekan "Scan sekarang".' : 'Tekan "Scan sekarang" untuk mulai.'; return; }
  const q = $('#scSearch').value.trim().toUpperCase(), v = btcVerdict(BTC), only = $('#scBtc').checked;
  let rows = sc.rows.filter(r => !q || r.b.includes(q));
  if (scFilter === 'aktif') rows = rows.filter(r => r.sig !== 'skip');
  if (scFilter === 'pola') rows = rows.filter(r => r.cp && r.cp.ok);
  if (['entry', 'siap', 'pantau'].includes(scFilter)) rows = rows.filter(r => r.sig === scFilter);
  if (scFilter === 'long') rows = rows.filter(r => r.side === 1 && r.sig !== 'skip');
  if (scFilter === 'short') rows = rows.filter(r => r.side === -1 && r.sig !== 'skip');
  if (scFilter === 'watch') rows = rows.filter(r => W.includes(r.b));
  if (only && v.dir !== 'side') rows = rows.filter(r => r.side === (v.dir === 'up' ? 1 : -1));
  if ($('#scSort') && $('#scSort').value === 'vol') rows.sort((a, b) => b.v - a.v); else rows.sort((a, b) => SIG[a.sig][2] - SIG[b.sig][2] || ((b.cp && b.cp.ok) - (a.cp && a.cp.ok)) || b.score - a.score || b.v - a.v);
  $('#scEmpty').hidden = rows.length > 0; $('#scEmpty').textContent = rows.length ? '' : 'Tidak ada koin di filter ini.';
  const now = Date.now();
  CURLIST = rows.map(r => r.s);
  tb.innerHTML = rows.slice(0, 400).map(r => { const s = SIG[r.sig], ti = tier(r.v), isNew = r.ob && now - r.ob < 90 * 864e5, sideTxt = r.side === 1 ? 'LONG' : r.side === -1 ? 'SHORT' : ''; return `<tr class="click" data-s="${esc(r.s)}">
    <td><button class="btn sm ghost" data-w="${esc(r.b)}" aria-label="Watchlist">${W.includes(r.b) ? '★' : '☆'}</button></td>
    <td class="name"><b>${esc(r.b)}</b>${(c => c ? `<span class="note" style="display:block">${esc(c)}</span>` : '')((SEC_ALL[r.b] || SEC_ALL[r.b.replace(/^1000+|^1M/, '')] || [])[0])}${r.tfi ? ' <span class="tag" style="background:rgba(155,107,255,.18);color:#b99bff">Saham/komoditas</span>' : ''}${isNew ? ' <span class="tag y">baru</span>' : ''}${(u => u ? ` <span class="tag r" title="Token unlock ${new Date(u.d).toLocaleDateString('id-ID')}">⚠️ unlock ${Math.max(0, Math.ceil((u.d - Date.now()) / 864e5))} hari</span>` : '')(unlockOf(r.b))}</td>
    <td class="n">${price(r.p)}</td><td class="n ${cls(r.ch1)}">${pct(r.ch1)}</td><td class="n ${cls(r.ch)}">${pct(r.ch)}</td>
    <td>${stCell(r)}</td>
    <td><span class="tag ${zsCls(r.zs.code)}">${esc(r.zs.txt)}</span>${r.zs.dist != null && !['rej', 'in', 'broken'].includes(r.zs.code) ? `<br><span class="note">${n2(r.zs.dist, 1)} ATR</span>` : ''}</td>
    <td>${polaCell(r.cp, r.fz)}</td>
    <td>${r.sig === 'skip' ? '<span class="note">–</span>' : `<span class="tag ${r.sig === 'entry' ? (r.side === 1 ? 'g' : 'r') : s[1]}">${r.sig === 'entry' ? sideTxt : s[0]}</span>${r.sig !== 'entry' ? `<br><span class="note">${sideTxt}</span>` : ''}`}</td>
    <td><b>${r.grade !== '–' ? esc(r.grade) + ' ' : ''}${r.score}</b></td>
    <td>${r.t2up == null ? '–' : `<span class="tag ${r.t2up ? 'g' : 'r'}">${r.t2up ? '50 > 200' : '50 < 200'}</span>`}</td>
    <td class="n ${r.pl && r.pl.rr >= 3 ? 'up' : ''}">${r.pl ? n2(r.pl.rr, 1) + (r.pl.proj ? '*' : '') : '–'}</td>
    <td class="n">${big(r.v)}</td><td class="n ${r.fr == null ? '' : r.fr >= 0.05 || r.fr < -0.03 ? 'dn' : ''}">${r.fr == null ? '–' : n2(r.fr, 4) + '%'}</td><td><span class="tag ${ti[1]}">${ti[0]}</span></td></tr>`; }).join('');
}
$('#scRun').onclick = runScan;
$('#scSearch').oninput = drawScan;
$('#scSort').value = LS.get('scSort', 'sig'); $('#scSort').onchange = () => { LS.set('scSort', $('#scSort').value); drawScan(); };
$('#scBtc').onchange = drawScan;
$('#scFilter').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; scFilter = b.dataset.f; $$('#scFilter .chip').forEach(c => c.classList.toggle('on', c === b)); drawScan(); };
$('#scTable').onclick = e => {
  const w = e.target.closest('[data-w]');
  if (w) { e.stopPropagation(); toggleWatch(w.dataset.w); drawScan(); return; }
  const tr = e.target.closest('tr[data-s]'); if (tr) coinDetail(tr.dataset.s);
};
const toggleWatch = b => { W = W.includes(b) ? W.filter(x => x !== b) : W.concat(b); saveMeta(); };
let CURLIST = [], CD = {sym: null, tf: null, tok: 0};
const getK = async sym => { if (!KCACHE[sym + '1h']) KCACHE[sym + '1h'] = await klinesSafe(sym, '1h', 499); if (!KCACHE[sym + '4h']) KCACHE[sym + '4h'] = await klinesSafe(sym, '4h', 300); return [KCACHE[sym + '1h'], KCACHE[sym + '4h']]; };
function navCoin(step) {
  if (!CURLIST.length) return;
  const i = CURLIST.indexOf(CD.sym), j = i < 0 ? 0 : Math.max(0, Math.min(CURLIST.length - 1, i + step));
  if (j === i) { toast(step > 0 ? 'Sudah koin terakhir di daftar' : 'Sudah koin pertama di daftar'); return; }
  coinDetail(CURLIST[j], CD.tf);
}
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return;
  const inCoin = dlg.open && CD.sym && $('#cdChart');
  const keyN = e.key === 'PageDown' || (inCoin && e.key === 'ArrowRight'), keyP = e.key === 'PageUp' || (inCoin && e.key === 'ArrowLeft');
  if (!keyN && !keyP) return;
  if (inCoin) { e.preventDefault(); navCoin(keyN ? 1 : -1); }
  else if (!dlg.open && cur === 'screener' && CURLIST.length) { e.preventDefault(); coinDetail(CURLIST[0]); }
});
async function coinDetail(sym, tf) {
  const sc = LS.get('scan', {rows: [], tf: '1h'}), r0 = sc.rows.find(x => x.s === sym) || {s: sym, b: sym.replace(/USDT$/, '')};
  tf = tf || CD.tf || sc.tf || '1h';
  const tok = ++CD.tok; CD.sym = sym; CD.tf = tf;
  const idx = CURLIST.indexOf(sym), navTxt = idx >= 0 ? `${idx + 1} / ${CURLIST.length}` : '';
  if (!(KCACHE[sym + '1h'] && KCACHE[sym + '4h'])) {
    if (dlg.open && $('#cdChart')) { $('#dlgTitle').textContent = `${r0.b} · memuat… ${navTxt}`; }
    else openDlg(r0.b + ' / USDT perpetual', '<div class="empty">Memuat chart…</div>');
  }
  let k1, k4;
  try { [k1, k4] = await getK(sym); } catch (e) { if (tok === CD.tok) { openDlg(r0.b, apiErr(e)); } return; }
  if (tok !== CD.tok) return;
  if (!dlg.open) dlg.showModal();
  $('#dlgTitle').innerHTML = `<span style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><button class="btn sm" id="cdPrev" title="Page Up / ←">◀ PgUp</button><b>${esc(r0.b)}</b><span class="note">${navTxt}</span><button class="btn sm" id="cdNext" title="Page Down / →">PgDn ▶</button></span>`;
  const a = AD.analyze(k1, k4, {tf: tf === '4h' ? '4h' : '1h'}), r = Object.assign({}, r0, slim(r0, a)), fs = a.fs || {checks: []};
  const kShow = tf === '4h' ? k4 : tf === '2h' ? AD.agg(k1, 2) : k1, same = tf !== '2h';
  const sideTxt = a.side === 1 ? 'LONG' : a.side === -1 ? 'SHORT' : '–', pl = a.pl, z = a.z, st = a.st;
  const recCol = a.sig === 'entry' ? (a.side === 1 ? 'g' : 'r') : a.sig === 'siap' ? 'y' : '';
  const lastT = new Date(kShow[kShow.length - 1].t), nextClose = new Date(Math.ceil((Date.now() + 1) / 3600e3) * 3600e3);
  const ck = c => c.ok === true ? '<span class="ckic g">✓</span>' : c.ok === 'part' ? '<span class="ckic y">~</span>' : '<span class="ckic r">✕</span>';
  const done = fs.checks.filter(c => c.ok === true).length;
  const item = (k, v, n) => `<div class="row" style="align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--line)"><span class="mute" style="width:130px">${k}</span><span style="flex:1;text-align:right"><b>${v}</b>${n ? `<br><span class="note">${n}</span>` : ''}</span></div>`;
  $('#dlgBody').innerHTML = `
    <div class="banner ${recCol}" style="margin:0 0 12px;align-items:center">
      <div style="display:flex;flex-direction:column;gap:2px;min-width:150px"><span class="note" style="text-transform:uppercase;letter-spacing:.06em">Rekomendasi</span><b style="font-size:26px">${esc(a.rec.act)}</b><span class="note">Skor ${a.grade !== '–' ? a.grade + ' · ' : ''}${a.score}/100 · ${done}/${fs.checks.length} syarat</span></div>
      <span style="flex:1">${esc(a.rec.txt)}</span>
    </div>
    <div class="chips" style="margin-bottom:8px">${r.v ? `<span class="tag">Volume ${big(r.v)}</span><span class="tag ${tier(r.v)[1]}">Risk ${tier(r.v)[0]}</span>` : ''}<span class="tag">Data candle terakhir ${pad(lastT.getHours())}:00 WIB</span><span class="tag">Candle H1 berikutnya close ${pad(nextClose.getHours())}:00 WIB</span><span style="flex:1"></span>${[['1h', 'H1'], ['2h', 'H2'], ['4h', 'H4']].map(([t, l]) => `<button class="chip ${t === tf ? 'on' : ''}" data-tf="${t}">${l}</button>`).join('')}</div>
    <svg id="cdChart" width="100%" height="380" role="img" aria-label="Chart ${esc(r.b)}"></svg>
    <div class="chips" style="margin:6px 0 12px;font-size:12px"><span><b style="color:#9b6bff">━</b> trendline</span><span><b style="color:var(--ink)">━</b> garis pola (kompresi)</span><span><b style="color:#16d0e8">▬</b> zona SnR flip</span><span><b style="color:#22e39a">▬</b> target</span><span><b style="color:#ff5c72">▬</b> stop loss</span><span class="note">EMA 21 kuning · 50 biru · 200 merah</span></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:14px">
      <div class="card" style="--bar:var(--g2)"><h2>Checklist pola WIN (${done}/${fs.checks.length})</h2>
        <p class="note">Dibandingkan dengan pola trade WIN kamu: tren + trendline → impuls → flag/wedge 18–36 jam → titik temu zona SnR + trendline → break.</p>
        <div class="list">${fs.checks.map(c => `<div class="row" style="align-items:flex-start;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)">${ck(c)}<span style="flex:1"><b>${esc(c.label)}</b><br><span class="note">${esc(c.detail)}</span></span><span class="note">${c.pts}/${c.max}</span></div>`).join('') || '<div class="note">Struktur sideways: tidak ada pola yang dicek.</div>'}
        ${(a.pen || []).map(t => `<div class="row" style="gap:10px;padding:6px 0"><span class="ckic r">−</span><span class="note">${esc(t)}</span></div>`).join('')}</div></div>
      <div class="card" style="--bar:var(--g1)"><h2>Rencana ${sideTxt}</h2>
        ${pl ? item('Entry', price(pl.entry), pl.waitBreak ? `Tunggu candle H1 close ${a.side === 1 ? 'di atas' : 'di bawah'} garis pola, lalu entry` : 'Garis pola sudah ditembus') + item('Stop loss', `<span class="dn">${price(pl.sl)}</span>`, `${n2(pl.slPct, 2)}% dari entry · di ${a.side === 1 ? 'bawah' : 'atas'} zona/trendline`) + item('Take profit', `<span class="up">${price(pl.tp)}</span>`, pl.proj ? 'Proyeksi 3R' : `${a.side === 1 ? 'High' : 'Low'} sebelumnya / tinggi tiang flag`) + item('RR', `<span class="${pl.rr >= 3 ? 'up' : 'dn'}" style="font-size:20px">${n2(pl.rr, 2)}</span>`, 'Minimal 3 sesuai trade plan') : '<p class="note">Belum ada rencana.</p>'}
        <h3 style="margin-top:12px">Konteks</h3>
        ${item('Struktur ' + (tf === '4h' ? 'H4' : 'H1'), esc(st.s) + (st.brk ? ' · ' + esc(st.brk) : ''), `High: ${st.highs.map(price).join(' → ')}<br>Low: ${st.lows.map(price).join(' → ')}`)}
        ${item('Struktur H4', esc(a.st4.s))}
        ${item('EMA 50/200 H2', a.t2.up == null ? '–' : a.t2.up ? '50 > 200 (naik)' : '50 < 200 (turun)', `Harga vs EMA21 H1 ${pct(a.t1.d21)} · vs EMA200 H4 ${pct(a.t4.d200)}`)}
        ${item('Zona', z ? `${price(z.bot)}–${price(z.top)}` : '–', z ? `${z.fresh ? 'Fresh' : 'Dites ' + z.tests + '×'} · ${esc(a.zs.txt)}` : '')}
        ${(u => u ? item('Token unlock', `<span class="dn">⚠️ ${new Date(u.d).toLocaleDateString('id-ID', {day: 'numeric', month: 'short'})}</span>`, `${big(u.usd)}${u.pct != null ? ' · ' + n2(u.pct, 2) + '% dari beredar' : ''}`) : '')(unlockOf(r.b))}
        <div id="cdWhale"></div>
      </div>
    </div>
    <div class="card" id="cdFut" style="--bar:var(--g3);margin-top:14px"><h2>Data futures · ala CoinGlass</h2><div class="empty">Memuat OI, funding, volume…</div></div>
    <div class="chips" style="margin:14px 0"><a class="btn sm" href="https://www.tradingview.com/chart/?symbol=${DATASRC === 'bybit' ? 'BYBIT' : 'BINANCE'}:${esc(sym)}.P&interval=${tf === '4h' ? 240 : tf === '2h' ? 120 : 60}" target="_blank" rel="noopener">Buka di TradingView</a><a class="btn sm" href="https://www.binance.com/en/futures/${esc(sym)}" target="_blank" rel="noopener">Buka di Binance</a><button class="btn sm" id="cdWatch">${W.includes(r.b) ? '★ Di watchlist' : '☆ Watchlist'}</button><button class="btn sm" id="cdAlert">Pasang alert</button><button class="btn sm" id="cdLog">Catat di jurnal</button></div>
    <p class="note">Hasil baca otomatis dari candle Binance, bisa meleset. Selalu cocokkan dengan chart TradingView sebelum entry. Keputusan tetap di kamu.</p>
    <h3>Kalkulator posisi</h3><div class="form" id="cdCalc" style="margin-top:8px"></div><div id="cdOut" class="list" style="margin-top:10px"></div>`;
  const segs = [];
  if (same && fs.tl) segs.push({i0: fs.tl.i1, i1: fs.tl.i2, p0: fs.tl.p1, p1: fs.tl.p2, col: '#9b6bff', w: 2.2, label: 'trendline'});
  if (same && fs.lines) { segs.push({i0: fs.lines.i0, i1: fs.lines.i1, p0: fs.lines.h0, p1: fs.lines.h1, col: 'var(--ink)', w: 2}); segs.push({i0: fs.lines.i0, i1: fs.lines.i1, p0: fs.lines.l0, p1: fs.lines.l1, col: 'var(--ink)', w: 2}); }
  const mark = same && fs.P != null ? [{i: fs.P, p: a.side === 1 ? kShow[fs.P].h : kShow[fs.P].l, t: a.side === 1 ? 'puncak' : 'lembah', below: a.side !== 1, col: 'var(--warn)'}] : [];
  drawCandles($('#cdChart'), kShow, {show: 110, future: 14, emas: [21, 50, 200], segs, mark, rr: pl && {entry: pl.entry, sl: pl.sl, tp: pl.tp, rr: pl.rr}, lines: pl ? [{p: pl.entry, col: 'var(--mute)', label: 'E'}] : [], zone: z && same && {top: z.top, bot: z.bot, side: a.side, i: z.i != null ? z.i : kShow.length - 40}});
  calcForm('#cdCalc', '#cdOut', pl ? pl.entry : kShow[kShow.length - 1].c, r, pl);
  $('#cdPrev').onclick = () => navCoin(-1); $('#cdNext').onclick = () => navCoin(1);
  $('#dlgBody').scrollTop = 0; dlg.scrollTop = 0;
  if (idx >= 0) [1, 2, -1].forEach(d => { const n = CURLIST[idx + d]; if (n && !KCACHE[n + '4h']) getK(n).catch(() => {}); });
  $$('#dlgBody [data-tf]').forEach(b => b.onclick = () => coinDetail(sym, b.dataset.tf));
  $('#cdWatch').onclick = () => { toggleWatch(r.b); $('#cdWatch').textContent = W.includes(r.b) ? '★ Di watchlist' : '☆ Watchlist'; drawScan(); };
  $('#cdAlert').onclick = () => alertForm(r.b, sym, a.t1.c, pl);
  futCard(sym, r.b, k1, tok).catch(e => { const el = $('#cdFut'); if (el) el.innerHTML = '<h2>Data futures</h2><p class="note">Gagal memuat: ' + esc(e.message) + '</p>'; });
  topTrader(sym).then(tt => { const el = $('#cdWhale'); if (el && tt) el.innerHTML = item('Top trader Binance', `${n2(tt.now, 2)} <span class="note">(${n2(tt.lp, 0)}% long)</span>`, `24 jam ${pct(tt.ch, 1)}. ${tt.txt}`); }).catch(() => {});
  $('#cdLog').onclick = () => { const g = n => parseFloat(($('#cdCalc [name=' + n + ']') || {}).value) || null; const e = g('e'), sl = g('sl'); tradeForm({pair: r.b, side: e && sl && sl > e ? 'short' : 'long', rr: calcState.rr ? +calcState.rr.toFixed(2) : null, risk: calcState.risk ? +calcState.risk.toFixed(2) : null, status: 'open', tf: 'H1', setup: a.side === -1 ? 'short' : 'h1', pola: fs.valid ? fs.pattern : '', grade: a.grade === 'A+' ? 'A+' : a.grade === 'B' || a.grade === 'A' ? 'B' : '', note: `Screener: ${fs.pattern || ''} ${fs.flagBars || 0} jam, ${done}/${fs.checks.length} syarat, skor ${a.score}. Entry ${e ? price(e) : '-'} SL ${sl ? price(sl) : '-'} TP ${g('tp') ? price(g('tp')) : '-'}`}); };
}

// Data futures per koin (mirip kolom CoinGlass): harga, funding, volume, OI, market cap, kategori.
const MCAP = {};
async function mcapOf(b) {
  const s = b.replace(/^1000+|^1M/, '').toLowerCase();
  if (MCAP[s] && Date.now() - MCAP[s].t < 3600e3) return MCAP[s].d;
  const l = await getJ(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&symbols=${s}`, 3600e3).catch(() => []);
  const d = (Array.isArray(l) ? l : []).sort((x, y) => (y.market_cap || 0) - (x.market_cap || 0))[0] || null;
  MCAP[s] = {t: Date.now(), d}; return d;
}
function oiRead(pc, oc) {
  if (pc == null || oc == null) return '';
  const up = pc >= 0, oup = oc >= 0;
  if (Math.abs(oc) < 1) return 'OI hampir tidak berubah: belum ada posisi baru yang besar.';
  if (up && oup) return 'Harga naik + OI naik: posisi LONG baru masuk. Tren naik didukung uang baru.';
  if (!up && oup) return 'Harga turun + OI naik: posisi SHORT baru masuk. Tekanan jual didukung uang baru.';
  if (up && !oup) return 'Harga naik + OI turun: short ditutup (short squeeze), bukan pembeli baru. Hati-hati naiknya bisa cepat habis.';
  return 'Harga turun + OI turun: long ditutup / kena likuidasi. Biasanya tekanan jual mulai habis.';
}
async function futCard(sym, b, k1, tok) {
  const [t, pi, fi, oi, mc] = await Promise.all([
    tick1(sym).catch(() => null),
    getJ(`${API}/fapi/v1/premiumIndex?symbol=${sym}`, 60000).catch(() => null),
    getJ(`${API}/fapi/v1/fundingInfo`, 3600e3).catch(() => []),
    getJ(`${API}/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=25`, 300000).catch(() => null),
    mcapOf(b)
  ]);
  if (tok !== CD.tok) return;
  const el = $('#cdFut'); if (!el) return;
  const v24 = k1.slice(-24).reduce((s, k) => s + k.v, 0), vPrev = k1.slice(-48, -24).reduce((s, k) => s + k.v, 0), vCh = vPrev ? (v24 / vPrev - 1) * 100 : null;
  const fr = pi ? +pi.lastFundingRate * 100 : null, fh = ((fi || []).find(x => x.symbol === sym) || {}).fundingIntervalHours || 8;
  let oiNow = null, oi1 = null, oi24 = null;
  if (oi && oi.length > 1) { const v = oi.map(x => +x.sumOpenInterestValue); oiNow = v[v.length - 1]; oi1 = (oiNow / v[v.length - 2] - 1) * 100; oi24 = (oiNow / v[0] - 1) * 100; }
  const pc = t ? +t.priceChangePercent : null, price1 = t ? +t.lastPrice : k1[k1.length - 1].c;
  const cat = (SEC_ALL[b] || SEC_ALL[b.replace(/^1000+|^1M/, '')] || []);
  const frTxt = fr == null ? '' : fr >= 0.05 ? 'Sangat tinggi: long terlalu ramai, rawan dijatuhkan.' : fr > 0.01 ? 'Positif: long membayar short.' : fr < -0.03 ? 'Sangat negatif: short terlalu ramai, rawan short squeeze.' : fr < 0 ? 'Negatif: short membayar long.' : 'Normal.';
  const tile = (k, v, n, c) => `<div class="kpi"><span>${k}</span><b class="${c || ''}">${v}</b>${n ? `<small>${n}</small>` : ''}</div>`;
  el.innerHTML = `<h2>Data futures · ala CoinGlass</h2>
    <div class="kpis" style="margin:8px 0;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
      ${tile('Harga', price(price1), pc != null ? `<span class="${cls(pc)}">${pct(pc)}</span> 24 jam` : '')}
      ${tile('Funding rate', fr == null ? '–' : n2(fr, 4) + '%', `tiap ${fh} jam`, fr == null ? '' : fr >= 0.05 || fr < -0.03 ? 'dn' : fr >= 0 ? 'up' : 'dn')}
      ${tile('Volume 24j', big(t && +t.quoteVolume ? +t.quoteVolume : v24), vCh != null ? `<span class="${cls(vCh)}">${pct(vCh)}</span> vs 24j sebelumnya` : '')}
      ${tile('Open Interest', oiNow ? big(oiNow) : '–', oi1 != null ? `1j <span class="${cls(oi1)}">${pct(oi1)}</span> · 24j <span class="${cls(oi24)}">${pct(oi24)}</span>` : 'tidak tersedia')}
      ${tile('Market cap', mc && mc.market_cap ? big(mc.market_cap) : '–', mc && mc.market_cap_rank ? 'Peringkat #' + mc.market_cap_rank : 'CoinGecko')}
      ${tile('Kategori', `<span style="font-size:17px">${cat.length ? esc(cat.join(' · ')) : 'Lainnya'}</span>`, cat.length ? '' : 'belum ada di daftar sektor')}
    </div>
    <div class="list">
      ${oi24 != null ? `<div class="row" style="gap:10px;padding:6px 0;border-bottom:1px solid var(--line);justify-content:flex-start;text-align:left"><span class="ckic ${pc >= 0 === oi24 >= 0 ? 'g' : 'y'}">i</span><span><b>Baca OI 24 jam:</b> ${oiRead(pc, oi24)}</span></div>` : ''}
      ${fr != null ? `<div class="row" style="gap:10px;padding:6px 0;border-bottom:1px solid var(--line);justify-content:flex-start;text-align:left"><span class="ckic ${fr >= 0.05 || fr < -0.03 ? 'r' : 'g'}">i</span><span><b>Funding:</b> ${frTxt}</span></div>` : ''}
      <div class="row" style="gap:10px;padding:6px 0;justify-content:flex-start;text-align:left"><span class="ckic y">i</span><span class="note">Sumber: ${DATASRC === 'bybit' ? 'Bybit Futures (lewat relay)' : 'Binance Futures'} · market cap dari CoinGecko. Likuidasi 24 jam tidak tersedia gratis: <a href="https://www.coinglass.com/currencies/${esc(b.replace(/^1000+/, ''))}" target="_blank" rel="noopener">lihat di CoinGlass</a>.</span></div>
    </div>`;
}
let calcState = {};
function calcForm(box, out, last, r, pl) {
  const f = $(box), pr = v => v ? +(+v).toPrecision(6) : '';
  f.innerHTML = `<label class="f">Modal (USD)<input name="cap" type="number" step="0.01" value="${S.cap}"></label><label class="f">Risk %<input name="rk" type="number" step="0.1" value="${r && r.v && r.v < 15e6 ? Math.min(S.risk, 0.5) : S.risk}"></label><label class="f">Entry<input name="e" type="number" step="any" value="${pr(last)}"></label><label class="f">Stop loss<input name="sl" type="number" step="any" value="${pl ? pr(pl.sl) : ''}"></label><label class="f">Take profit<input name="tp" type="number" step="any" value="${pl ? pr(pl.tp) : ''}"></label><label class="f">Fee (USD)<input name="fee" type="number" step="0.01" value="${S.fee}"></label>`;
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

/* ---------- alert harga ---------- */
let AL = LS.get('alerts', []);
const saveAL = () => { LS.set('alerts', AL); saveMeta(); };
function alertForm(b, sym, now, pl) {
  const sug = pl ? [[pl.entry, 'Entry'], [pl.sl, 'SL'], [pl.tp, 'TP']] : [];
  openDlg('Alert harga ' + b, `<p class="note">Harga sekarang ${price(now)}. Alert dicek tiap 1 menit selama aplikasi ini terbuka di browser (tidak jalan kalau aplikasi ditutup).</p>
    <div class="form"><label class="f">Harga<input id="alP" type="number" step="any" value="${pl ? +(+pl.entry).toPrecision(6) : +(+now).toPrecision(6)}"></label><label class="f">Catatan<input id="alN" placeholder="mis. retest zona"></label></div>
    ${sug.length ? `<div class="chips" style="margin-top:8px">${sug.map(([p, l]) => `<button class="chip" data-p="${p}">${l} ${price(p)}</button>`).join('')}</div>` : ''}
    <button class="btn pri" id="alSave" style="margin-top:12px">Simpan alert</button>`);
  $$('#dlgBody [data-p]').forEach(x => x.onclick = () => $('#alP').value = +(+x.dataset.p).toPrecision(6));
  $('#alSave').onclick = () => {
    const p = parseFloat($('#alP').value); if (!p) return toast('Isi harga');
    AL.push({id: Date.now().toString(36), b, s: sym, p, dir: p >= now ? 'up' : 'down', n: $('#alN').value.trim(), t: Date.now()}); saveAL();
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    dlg.close(); toast('Alert dipasang'); renderAlerts();
  };
}
function renderAlerts() {
  const box = $('#alertBox'); if (!box) return;
  box.innerHTML = AL.length ? `<div class="card" style="margin-bottom:14px"><div class="row"><h2>Alert harga aktif</h2><span class="note">dicek tiap 1 menit selama aplikasi terbuka</span></div><div class="list" style="margin-top:6px">${AL.map(a => `<div class="row"><span><b>${esc(a.b)}</b> ${a.dir === 'up' ? 'naik ke ≥' : 'turun ke ≤'} ${price(a.p)}${a.n ? ` <span class="note">· ${esc(a.n)}</span>` : ''}</span><button class="btn sm del" data-al="${a.id}">Hapus</button></div>`).join('')}</div></div>` : '';
}
$('#alertBox').onclick = e => { const b = e.target.closest('[data-al]'); if (!b) return; AL = AL.filter(a => a.id !== b.dataset.al); saveAL(); renderAlerts(); };
async function checkAlerts() {
  if (!AL.length) return;
  try {
    const px = await priceAll(), m = Object.fromEntries(px.map(x => [x.symbol, +x.price]));
    const hit = AL.filter(a => m[a.s] != null && (a.dir === 'up' ? m[a.s] >= a.p : m[a.s] <= a.p));
    if (!hit.length) return;
    hit.forEach(a => { const msg = `${a.b} ${a.dir === 'up' ? 'naik ke' : 'turun ke'} ${price(m[a.s])} (alert ${price(a.p)})${a.n ? ' · ' + a.n : ''}`; toast('🔔 ' + msg); try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Alert ' + a.b, {body: msg, icon: 'icon-192.png'}); } catch (e) {} });
    AL = AL.filter(a => !hit.includes(a)); saveAL(); renderAlerts();
  } catch (e) {}
}

const POLA = ['Bull flag', 'Falling wedge', 'Ascending triangle', 'Symmetrical triangle', 'Descending triangle', 'Rectangle (range)', 'Bear flag', 'Rising wedge', 'Breakout trendline', 'Flip zona (SnR)', 'Lainnya'];
// pola trade: yang diisi, atau ditebak dari catatan lama
const polaOf = t => { if (t.pola) return t.pola; const n = (t.note || '') + ' ' + (t.strat || ''); const sh = t.side === 'short';
  if (/wedge/i.test(n)) return sh ? 'Rising wedge' : 'Falling wedge';
  if (/triang|segitiga/i.test(n)) return /ascend|naik/i.test(n) ? 'Ascending triangle' : /descend/i.test(n) ? 'Descending triangle' : 'Symmetrical triangle';
  if (/flag|bendera/i.test(n)) return sh ? 'Bear flag' : 'Bull flag';
  if (/trend ?line|\btl\b/i.test(n)) return 'Breakout trendline';
  if (/rectang|range|kotak/i.test(n)) return 'Rectangle (range)';
  if (/flip|snr|s\/r/i.test(n)) return 'Flip zona (SnR)';
  return ''; };
const SHOTS = [['img', 'Before (sebelum entry)'], ['imgR', 'Running (posisi jalan)'], ['imgA', 'After (kena TP / SL)']];
const shotImg = u => { if (!/^https:\/\//.test(u || '')) return ''; const m = u.match(/tradingview\.com\/x\/([A-Za-z0-9]+)/); if (m) return `https://s3.tradingview.com/snapshots/${m[1][0].toLowerCase()}/${m[1]}.png`; if (/\.(png|jpe?g|webp|gif)(\?|$)/i.test(u) || /i\.imgur\.com|s3\.tradingview\.com/.test(u)) return u; const d = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/); if (d) return `https://drive.google.com/thumbnail?id=${d[1]}&sz=w800`; return ''; };
/* =========================================================
   JURNAL
   ========================================================= */
function renderJournal() {
  const yS = $('#jYear'), mS = $('#jMonth');
  if (yS.options.length !== years().length + 1) { fillYearMonth(yS, mS); const has = T.some(t => (t.entry || '').startsWith(yS.value)); if (!has) yS.value = ''; }
  const jsS = $('#jSetup'), jsv = jsS.value; jsS.innerHTML = '<option value="">Semua setup</option>' + PB.map(p => `<option value="${esc(p.id)}" ${p.id === jsv ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const y = yS.value, m = mS.value, st = $('#jStatus').value, q = $('#jSearch').value.trim().toUpperCase(), su = jsS.value;
  const list = filtered(y, m).filter(t => (!st || t.status === st) && (!su || setupOf(t) === su) && (!q || (t.pair || '').toUpperCase().includes(q))).reverse();
  const s = stats(list);
  $('#jSub').textContent = `${list.length} trade · net ${usd(s.net)} · ${sgn(s.totR, 2)}R`;
  $('#jEmpty').hidden = list.length > 0;
  // Kelompok per bulan (terbaru di atas), nomor urut 1..n per bulan sesuai urutan waktu.
  const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const dupKey = t => (t.entry || '') + '|' + (t.exit || ''), dupN = {}; T.forEach(t => { if (t.entry) dupN[dupKey(t)] = (dupN[dupKey(t)] || 0) + 1; });
  const groups = []; list.forEach(t => { const k = (t.entry || '').slice(0, 7) || 'tanpa'; let g = groups[groups.length - 1]; if (!g || g.k !== k) groups.push(g = {k, items: []}); g.items.push(t); });
  const allMon = {}; sortT(T).forEach(t => { const k = (t.entry || '').slice(0, 7); (allMon[k] = allMon[k] || []).push(t.id); });
  const dur = t => { if (!t.entry || !t.exit) return ''; const m = Math.round((new Date(t.exit) - new Date(t.entry)) / 6e4); if (!(m > 0)) return ''; return m >= 1440 ? `${Math.floor(m / 1440)}h ${Math.floor(m % 1440 / 60)}j` : `${Math.floor(m / 60)}j ${m % 60}m`; };
  const stIc = s => s === 'win' ? ['g', '✓', 'WIN'] : s === 'loss' ? ['r', '✕', 'LOSS'] : s === 'open' ? ['k', '●', 'OPEN'] : ['', '=', 'BEP'];
  const maxR = 3.5;
  const COLL = LS.get('jColl', {});
  $('#jTable tbody').innerHTML = groups.map(g => {
    const s2 = stats(g.items), [yy, mm] = g.k.split('-'), name = mm ? `${['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'][+mm - 1]} ${yy}` : 'Tanpa tanggal', col = COLL[g.k];
    const wrBar = s2.wr != null ? `<span class="jwr"><i style="width:${s2.wr}%"></i></span>` : '';
    const head = `<tr class="jmon ${s2.net >= 0 ? 'pos' : 'neg'}" data-m="${esc(g.k)}"><td colspan="12" data-l="">
      <div class="jmh"><span class="jmt">${col ? '▸' : '▾'} ${esc(name)}</span>
      <span class="jmc"><b>${g.items.length}</b> trade</span>
      <span class="jmc"><span class="up">${s2.w}W</span> · <span class="dn">${s2.l}L</span> · ${s2.b}BEP${s2.open ? ' · ' + s2.open + ' open' : ''}</span>
      <span class="jmc">WR <b>${s2.wr == null ? '–' : n2(s2.wr, 0) + '%'}</b> ${wrBar}</span>
      <span class="jmc">Total <b class="${cls(s2.totR)}">${sgn(s2.totR, 2)}R</b></span>
      <span class="jmc">Net <b class="${cls(s2.net)}">${usd(s2.net)}</b></span>
      <span class="jmc">Terbaik <b class="up">${usd(s2.best)}</b> · Terburuk <b class="dn">${usd(s2.worst)}</b></span></div></td></tr>`;
    if (col) return head;
    return head + g.items.map(t => {
      const r = R(t), ck = (t.ck || []).filter(v => v != null), okN = ck.filter(Boolean).length, [sc, si, stx] = stIc(t.status);
      const no = (allMon[g.k] || []).indexOf(t.id) + 1, d = t.entry ? new Date(t.entry) : null, nimg = [t.img, t.imgR, t.imgA].filter(Boolean).length;
      const dup = t.entry && dupN[dupKey(t)] > 1;
      const rw = r == null || t.status === 'open' ? 0 : Math.min(Math.abs(r), maxR) / maxR * 50;
      return `<tr class="click jrow ${sc}" data-id="${esc(t.id)}">
      <td class="jno">#${pad(no)}</td>
      <td class="jdt">${d ? `<b>${HARI[d.getDay()]}, ${pad(d.getDate())} ${MON[d.getMonth()].slice(0, 3)}</b><br><span class="note">${pad(d.getHours())}:${pad(d.getMinutes())}${dur(t) ? ' · ' + dur(t) : ''}</span>` : '–'}${dup ? `<br><span class="tag y" title="Tanggal & jam sama persis dengan trade lain, kemungkinan salah salin. Klik untuk edit.">⚠ cek tanggal</span>` : ''}</td>
      <td class="name"><b>${esc(t.pair)}</b>${nimg ? ` <span class="note" title="foto">📷${nimg}</span>` : ''}${t.exit && t.status !== 'open' ? ` <span class="note" title="chart otomatis before/after">📈</span>` : ''}<br><span class="note">${esc(t.tf || '')}${t.grade ? ' · ' + esc(t.grade) : ''}</span></td>
      <td>${t.side === 'short' ? '<span class="tag r">▼ Short</span>' : '<span class="tag g">▲ Long</span>'}</td>
      <td><span class="jst ${sc}"><i>${si}</i>${stx}</span></td>
      <td class="n">${t.rr != null ? '1 : ' + n2(+t.rr, 1) : '–'}</td>
      <td class="n">${t.risk != null ? usd(t.risk) : '–'}</td>
      <td class="n ${cls(t.net)}"><b>${t.status === 'open' ? '–' : usd(t.net)}</b>${t.fee ? `<br><span class="note">fee ${usd(t.fee)}</span>` : ''}</td>
      <td class="jr"><div class="rb"><span class="${r >= 0 ? 'p' : 'm'}" style="width:${rw}%"></span></div><b class="${cls(r)}">${r == null || t.status === 'open' ? '–' : sgn(r, 2) + 'R'}</b></td>
      <td>${ck.length ? `<span class="tag ${okN === ck.length ? 'g' : 'r'}">${okN}/${ck.length}</span>` : '<span class="note">–</span>'}</td>
      <td class="jnote">${polaOf(t) ? `<span class="tag" style="margin-right:6px">${esc(polaOf(t))}</span>` : ''}<span class="note">${esc(t.note || '')}</span></td></tr>`; }).join('');
  }).join('');
}
['#jYear', '#jMonth', '#jStatus', '#jSetup'].forEach(id => $(id).onchange = renderJournal);
$('#jSearch').oninput = renderJournal;
$('#jTable').onclick = e => { const h = e.target.closest('tr.jmon'); if (h) { const c = LS.get('jColl', {}); c[h.dataset.m] = !c[h.dataset.m]; LS.set('jColl', c); return renderJournal(); } const tr = e.target.closest('tr[data-id]'); if (tr) tradeForm(T.find(t => t.id === tr.dataset.id)); };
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
    <label class="f">Pola<select name="pola"><option value="">Belum diisi</option>${POLA.map(p => `<option ${p === polaOf(t) ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
    <label class="f">Setup (playbook)<select name="setup">${opt(PB.map(p => [p.id, p.name]), setupOf(t))}</select></label>
    <label class="f">Strategi<input name="strat" value="${esc(t.strat || '')}"></label>
    <label class="f">Exchange<input name="ex" value="${esc(t.ex || '')}"></label>
    <label class="f">Risk (USD, 1R)<input name="risk" type="number" step="0.01" value="${t.risk ?? (curEq() * ((S.cp && S.cp.risk) || S.risk) / 100).toFixed(2)}"></label>
    <label class="f">RR rencana<input name="rr" type="number" step="0.01" value="${t.rr ?? ''}"></label>
    <label class="f">Leverage<input name="lev" value="${esc(t.lev || '')}" placeholder="mis. 20x"></label>
    <label class="f">Gross PnL (USD)<input name="gross" type="number" step="0.01" value="${t.gross ?? ''}"></label>
    <label class="f">Fee (USD)<input name="fee" type="number" step="0.01" value="${t.fee ?? ''}"></label>
    <label class="f">Net PnL (USD)<input name="net" type="number" step="0.01" value="${t.net ?? ''}" placeholder="otomatis: gross − fee"></label>
  </div>
  <h3 style="margin:14px 0 8px">Checklist trade plan</h3><div class="grid g2" style="gap:6px">${CK.map((c, i) => `<label class="ck"><input type="checkbox" name="ck${i}" ${t.ck && t.ck[i] ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div>
  <label class="f" style="margin-top:12px">Analisis / catatan<textarea name="note" placeholder="Kenapa masuk, apa yang benar, apa yang salah">${esc(t.note || '')}</textarea></label>
  ${isNew ? '' : '<h3 style="margin:14px 0 6px">Chart otomatis (Before / After)</h3><div id="tfAuto"></div>'}
  <h3 style="margin:14px 0 4px">Foto chart manual (opsional)</h3><p class="note">Di TradingView tekan ikon kamera 📷 → <b>Salin link</b>, lalu tempel di sini. Link gambar lain (Google Drive, Imgur) juga boleh.</p>
  <div class="grid g3" style="gap:10px">${SHOTS.map(([k, l]) => `<div><label class="f">${l}<input name="${k}" value="${esc(t[k] || (k === 'img' ? '' : ''))}" placeholder="https://www.tradingview.com/x/…"></label><div class="shot" data-for="${k}"></div></div>`).join('')}</div>
  <div id="tfR" class="note" style="margin-top:10px"></div>
  <div class="chips" style="margin-top:14px"><button class="btn pri" type="submit">Simpan</button>${isNew ? '' : '<button class="btn del" type="button" id="tfDel">Hapus</button>'}<button class="btn" type="button" id="tfCancel">Batal</button></div></form>`);
  const f = $('#tf');
  const live = () => {
    SHOTS.forEach(([k, l]) => { const u = shotImg(f.elements[k].value.trim()), box = f.querySelector(`.shot[data-for="${k}"]`); box.innerHTML = u ? `<a href="${esc(f.elements[k].value.trim())}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${l}" loading="lazy" style="width:100%;max-height:170px;object-fit:cover;border-radius:8px;margin-top:6px;border:1px solid var(--line)" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'note',textContent:'Pratinjau tidak tersedia, link tetap tersimpan'}))"></a>` : ''; });
    const n = f.elements.net.value !== '' ? +f.elements.net.value : f.elements.gross.value !== '' ? +f.elements.gross.value - (+f.elements.fee.value || 0) : null, rk = +f.elements.risk.value;
    $('#tfR').innerHTML = n != null && rk ? `Hasil: <b class="${cls(n)}">${usd(n)} = ${sgn(n / rk, 2)}R</b> (net ÷ risk ${usd(rk)})` : 'R dihitung otomatis setelah PnL diisi.';
  };
  f.addEventListener('input', live); live();
  if (!isNew) autoCharts(t, $('#tfAuto')).catch(e => { $('#tfAuto').innerHTML = '<p class="note">' + esc(e.message) + '</p>'; });
  $('#tfCancel').onclick = () => dlg.close();
  if (!isNew) $('#tfDel').onclick = async () => { if (await ask('Hapus trade ' + t.pair + ' tanggal ' + t.entry.slice(0, 10) + '? Tidak bisa dikembalikan.', 'Hapus')) { delTrade(t.id); toast('Trade dihapus'); render(); } };
  f.onsubmit = e => {
    e.preventDefault();
    const g = n => f.elements[n].value, num = n => g(n) === '' ? null : +g(n);
    const old = t.ck || [];
    const nt = {id: t.id || 't' + Date.now().toString(36), pair: g('pair').trim().toUpperCase().replace(/USDT(\.P)?$/, ''), side: g('side'), status: g('status'), grade: g('grade'), entry: g('entry'), exit: g('exit'), tf: g('tf'), pola: g('pola'), setup: g('setup'), strat: g('strat'), ex: g('ex'),
      risk: num('risk'), rr: num('rr'), lev: g('lev'), gross: num('gross'), fee: num('fee'), net: num('net'), img: g('img').trim(), imgR: g('imgR').trim(), imgA: g('imgA').trim(), note: g('note'), ep: t.ep, xp: t.xp, qty: t.qty, sl: t.sl, tp: t.tp,
      ck: CK.map((c, i) => f.elements['ck' + i].checked ? true : (!isNew && old[i] == null ? null : false))};
    if (nt.net == null && nt.gross != null) nt.net = +(nt.gross - (nt.fee || 0)).toFixed(4);
    if (nt.status !== 'open' && nt.net == null) return toast('Isi Net PnL atau Gross PnL dulu');
    saveTrade(nt); dlg.close(); toast('Trade disimpan'); render();
  };
}
const CSV_COLS = ['id', 'entry', 'exit', 'pair', 'side', 'status', 'grade', 'tf', 'strat', 'ex', 'risk', 'rr', 'lev', 'gross', 'fee', 'net', 'note', 'img', 'imgR', 'imgA', 'setup', 'pola'];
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
   PLAYBOOK
   ========================================================= */
const PB_DEF = [
  {id: 'flag', name: 'Flag di zona flip (H4)', side: 'long', desc: 'Setup utama trade plan: flag/wedge rapi di atas bekas resistance.', rules: ['EMA 50 di atas EMA 200 (H2)', 'Pola menyempit ≥ 1 hari di atas zona flip', 'Puncak besar terakhir ditembus body close', 'Entry retest setelah H4 close engulfing', 'SL di bawah zona, RR ≥ 3']},
  {id: 'h1', name: 'Struktur H1: 2 HH + 2 HL', side: 'long', desc: 'Dari screener: tren H1 naik rapi, pullback ke demand / zona SnR flip dengan trendline.', rules: ['2 higher high + 2 higher low di H1', 'Pullback menyempit ke demand (flip / higher low)', 'Rejection atau break trendline pullback', 'SL di bawah zona, TP di high berikutnya, RR ≥ 3', 'H2 EMA 50 > 200, BTC tidak turun']},
  {id: 'short', name: 'Short di supply (2 LH + 2 LL)', side: 'short', desc: 'Kebalikan setup long: tren turun, harga naik pelan ke supply.', rules: ['EMA 50 di bawah EMA 200 (H2)', '2 lower high + 2 lower low', 'Pullback naik menyempit ke supply / bekas support', 'Entry setelah rejection / engulfing turun', 'SL di atas zona, RR ≥ 3']},
  {id: 'bt', name: 'Breakout trendline', side: 'long', desc: 'Breakout garis tren turun setelah kompresi.', rules: ['Kompresi jelas, garis tren ≥ 3 sentuhan', 'Breakout dengan body close', 'Retest garis / zona', 'RR ≥ 3']}
];
let PB = LS.get('pb', null); if (!Array.isArray(PB) || !PB.length) PB = PB_DEF.map(x => ({...x}));
const savePB = () => { LS.set('pb', PB); saveMeta(); };
const setupOf = t => t.setup || (t.strat === 'Breakout Trendline' ? 'bt' : t.side === 'short' ? 'short' : 'flag');
const followed = t => { const ck = (t.ck || []).filter(v => v != null); return ck.length >= 4 && ck.every(Boolean); };
function renderPlaybook() {
  const c = sortT(T).filter(closed), s = stats(c);
  const fol = c.filter(followed), sf = stats(fol), nf = stats(c.filter(t => !followed(t)));
  $('#pbKpis').innerHTML = [
    ['Setup', PB.length, 'aturan tertulis'],
    ['Trade sesuai aturan', c.length ? n2(fol.length / c.length * 100, 0) + '%' : '–', `${fol.length} dari ${c.length} trade`],
    ['Sesuai aturan', `<span class="${cls(sf.net)}">${usd(sf.net)}</span>`, `WR ${sf.wr == null ? '–' : n2(sf.wr, 0) + '%'} · ${sgn(sf.totR, 1)}R`],
    ['Melanggar aturan', `<span class="${cls(nf.net)}">${usd(nf.net)}</span>`, `WR ${nf.wr == null ? '–' : n2(nf.wr, 0) + '%'} · ${sgn(nf.totR, 1)}R`]
  ].map(x => `<div class="kpi"><span>${x[0]}</span><b>${x[1]}</b><small>${x[2]}</small></div>`).join('');
  $('#pbCards').innerHTML = PB.map((p, i) => {
    const l = c.filter(t => setupOf(t) === p.id), st = stats(l), f = l.filter(followed).length;
    let e = 0; const pts = [0].concat(l.map(t => (e += R(t) || 0))), mn = Math.min(...pts), mx = Math.max(...pts);
    const spark = pts.length > 2 ? `<svg viewBox="0 0 200 44" width="100%" height="44" preserveAspectRatio="none"><polyline points="${pts.map((v, j) => (j / (pts.length - 1) * 200).toFixed(1) + ',' + (42 - (v - mn) / ((mx - mn) || 1) * 40).toFixed(1)).join(' ')}" fill="none" stroke="${e >= 0 ? 'var(--up)' : 'var(--dn)'}" stroke-width="2"/></svg>` : `<p class="note">${l.length ? 'Grafik muncul setelah 2 trade.' : 'Belum ada trade dengan setup ini.'}</p>`;
    return `<div class="card"><div class="row"><h3>${esc(p.name)}</h3><span class="tag ${p.side === 'short' ? 'r' : 'g'}">${p.side === 'short' ? 'Short' : 'Long'}</span></div><p class="note">${esc(p.desc || '')}</p>
      <ol style="margin:6px 0;padding-left:18px">${p.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0"><div class="kpi"><span>Trade</span><b>${st.n}</b><small>WR ${st.wr == null ? '–' : n2(st.wr, 0) + '%'}</small></div><div class="kpi"><span>Total R</span><b class="${cls(st.totR)}">${sgn(st.totR, 1)}R</b><small>rata-rata ${st.avgR == null ? '–' : sgn(st.avgR, 2) + 'R'}</small></div><div class="kpi"><span>PnL</span><b class="${cls(st.net)}">${usd(st.net)}</b></div><div class="kpi"><span>Sesuai aturan</span><b>${st.n ? n2(f / st.n * 100, 0) + '%' : '–'}</b></div></div>
      ${spark}<div class="chips" style="margin-top:8px"><button class="btn sm" data-pe="${i}">Ubah</button></div></div>`;
  }).join('');
  renderPola();
}
function renderPola() {
  const c = sortT(T).filter(closed), g = {};
  c.forEach(t => { const p = polaOf(t) || 'Belum diisi'; (g[p] = g[p] || []).push(t); });
  const rows = Object.entries(g).map(([p, l]) => { const st = stats(l), best = l.filter(t => t.status === 'win').sort((a, b) => (R(b) || 0) - (R(a) || 0))[0]; return {p, l, st, best}; })
    .sort((a, b) => (a.p === 'Belum diisi') - (b.p === 'Belum diisi') || b.st.totR - a.st.totR);
  const mx = Math.max(1, ...rows.map(r => Math.abs(r.st.totR)));
  $('#pbPola').innerHTML = `<div class="scroll"><table><thead><tr><th class="name">Pola</th><th class="n">Trade</th><th class="n">Win</th><th class="n">WR</th><th>Total R</th><th class="n">PnL</th><th>Menang terbaik</th></tr></thead><tbody>${rows.map(r => `<tr class="click" data-pola="${esc(r.p)}"><td class="name"><b>${esc(r.p)}</b></td><td class="n">${r.st.n}</td><td class="n up">${r.st.w}</td><td class="n">${r.st.wr == null ? '–' : n2(r.st.wr, 0) + '%'}</td><td><div class="row" style="gap:6px"><div class="barh" style="width:80px;flex:none"><i style="width:${Math.abs(r.st.totR) / mx * 100}%;background:${r.st.totR >= 0 ? 'var(--g6)' : 'var(--g5)'}"></i></div><b class="${cls(r.st.totR)}">${sgn(r.st.totR, 1)}R</b></div></td><td class="n ${cls(r.st.net)}">${usd(r.st.net)}</td><td>${r.best ? `${esc(r.best.pair)} <span class="up">${sgn(R(r.best), 1)}R</span>` : '–'}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">${g['Belum diisi'] ? g['Belum diisi'].length + ' trade lama belum ada polanya. Buka trade di Jurnal lalu pilih Pola supaya statistik ini makin akurat. ' : ''}Trade baru dari Screener otomatis terisi polanya. Klik baris untuk melihat trade-nya.</p>`;
  const wins = c.filter(t => t.status === 'win').reverse().slice(0, 12);
  $('#pbWins').innerHTML = wins.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px">${wins.map(t => { const u = shotImg(t.imgA || t.img || t.imgR); return `<button class="kpi" data-id="${esc(t.id)}" style="text-align:left;cursor:pointer;color:inherit;--kg:var(--g6)">${u ? `<img src="${esc(u)}" alt="" loading="lazy" style="width:100%;height:84px;object-fit:cover;border-radius:8px;margin-bottom:6px" onerror="this.remove()">` : ''}<span>${esc((t.entry || '').slice(0, 10))} · ${t.side === 'short' ? 'Short' : 'Long'} · ${esc(t.tf || '')}</span><b>${esc(t.pair)} <span class="up" style="font-size:16px">${sgn(R(t), 2)}R</span></b><small>${esc(polaOf(t) || 'Pola belum diisi')} · ${usd(t.net)}</small></button>`; }).join('')}</div>` : '<div class="note">Belum ada trade menang.</div>';
}
$('#pbPola').onclick = e => { const tr = e.target.closest('[data-pola]'); if (!tr) return; const p = tr.dataset.pola; const l = sortT(T).filter(t => closed(t) && (polaOf(t) || 'Belum diisi') === p).reverse();
  openDlg('Trade dengan pola ' + p, `<div class="list">${l.map(t => `<div class="row click" data-id="${esc(t.id)}" style="cursor:pointer;padding:6px;border-bottom:1px solid var(--line)"><span><b>${esc(t.pair)}</b> <span class="note">${esc((t.entry || '').slice(0, 10))} · ${t.side === 'short' ? 'Short' : 'Long'}</span></span><span class="tag ${t.status === 'win' ? 'g' : t.status === 'loss' ? 'r' : ''}">${esc(t.status.toUpperCase())}</span><b class="${cls(t.net)}">${sgn(R(t), 2)}R</b></div>`).join('')}</div>`);
  $$('#dlgBody [data-id]').forEach(x => x.onclick = () => tradeForm(T.find(t => t.id === x.dataset.id))); };
$('#pbWins').onclick = e => { const b = e.target.closest('[data-id]'); if (b) tradeForm(T.find(t => t.id === b.dataset.id)); };
$('#pbCards').onclick = e => { const b = e.target.closest('[data-pe]'); if (b) pbForm(+b.dataset.pe); };
$('#pbAdd').onclick = () => pbForm(-1);
function pbForm(i) {
  const p = i >= 0 ? PB[i] : {id: 'p' + Date.now().toString(36), name: '', side: 'long', desc: '', rules: []};
  openDlg(i >= 0 ? 'Ubah setup' : 'Setup baru', `<div class="form"><label class="f">Nama<input id="pbN" value="${esc(p.name)}"></label><label class="f">Arah<select id="pbS"><option value="long" ${p.side === 'long' ? 'selected' : ''}>Long</option><option value="short" ${p.side === 'short' ? 'selected' : ''}>Short</option></select></label><label class="f" style="grid-column:1/-1">Keterangan<input id="pbD" value="${esc(p.desc || '')}"></label><label class="f" style="grid-column:1/-1">Aturan (satu per baris)<textarea id="pbR" rows="6">${esc(p.rules.join('\n'))}</textarea></label></div>
    <div class="chips" style="margin-top:12px"><button class="btn pri" id="pbSave">Simpan</button>${i >= 0 ? '<button class="btn del" id="pbDel">Hapus</button>' : ''}</div>`);
  $('#pbSave').onclick = () => { const n = $('#pbN').value.trim(); if (!n) return toast('Isi nama'); Object.assign(p, {name: n, side: $('#pbS').value, desc: $('#pbD').value.trim(), rules: $('#pbR').value.split('\n').map(x => x.trim()).filter(Boolean)}); if (i < 0) PB.push(p); savePB(); dlg.close(); renderPlaybook(); };
  if (i >= 0) $('#pbDel').onclick = async () => { if (await ask('Hapus setup "' + p.name + '"? Trade lama tetap ada.', 'Hapus')) { PB.splice(i, 1); savePB(); renderPlaybook(); } };
}

/* ---------- skor trader (dashboard) ---------- */
function traderScore(list) {
  const c = list.filter(closed), s = stats(list);
  if (c.length < 5) return null;
  const clamp = v => Math.max(0, Math.min(100, v));
  const byM = {}; c.forEach(t => { const k = t.entry.slice(0, 7); byM[k] = (byM[k] || 0) + (t.net || 0); });
  const mv = Object.values(byM), cons = mv.length ? mv.filter(v => v > 0).length / mv.length * 100 : 0;
  const recov = s.dd ? clamp(Math.max(0, s.net) / s.dd * 50) : 100;
  const parts = [
    ['Win rate', clamp((s.wr || 0) / 60 * 100), n2(s.wr, 0) + '%'],
    ['Profit factor', clamp(((s.pf || 0) - 0.5) / 1.5 * 100), s.pf == null ? '–' : n2(s.pf, 2)],
    ['Drawdown', clamp(100 - s.dd / S.start * 100 * 5), pct(-s.dd / S.start * 100, 1)],
    ['Rasio win/loss', clamp((s.avgW && s.avgL ? s.avgW / -s.avgL : 0) / 3 * 100), s.avgW && s.avgL ? n2(s.avgW / -s.avgL, 2) : '–'],
    ['Konsistensi', cons, `${mv.filter(v => v > 0).length}/${mv.length} bulan hijau`],
    ['Pulih', recov, s.dd ? n2(Math.max(0, s.net) / s.dd, 2) + '× DD' : '–']
  ];
  return {parts, score: Math.round(parts.reduce((a, p) => a + p[1], 0) / parts.length)};
}
function drawRadar(list) {
  const ts = traderScore(list), svg = $('#radar');
  if (!ts) { svg.innerHTML = '<text x="130" y="115" text-anchor="middle">Minimal 5 trade</text>'; $('#tsVal').textContent = '–'; $('#tsList').innerHTML = ''; return; }
  const cx = 130, cy = 115, R0 = 82, n = ts.parts.length, ang = i => -Math.PI / 2 + i * 2 * Math.PI / n, pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
  let g = [25, 50, 75, 100].map(l => `<polygon points="${ts.parts.map((_, i) => pt(i, R0 * l / 100).join(',')).join(' ')}" fill="none" stroke="var(--line)"/>`).join('');
  g += ts.parts.map((p, i) => { const [x, y] = pt(i, R0 + 14); return `<line x1="${cx}" y1="${cy}" x2="${pt(i, R0)[0]}" y2="${pt(i, R0)[1]}" stroke="var(--line)"/><text x="${x}" y="${y + 4}" text-anchor="${Math.abs(x - cx) < 5 ? 'middle' : x > cx ? 'start' : 'end'}" font-size="10">${esc(p[0])}</text>`; }).join('');
  g += `<polygon points="${ts.parts.map((p, i) => pt(i, R0 * p[1] / 100).join(',')).join(' ')}" fill="var(--acc)" fill-opacity=".25" stroke="var(--acc)" stroke-width="2"/>`;
  svg.innerHTML = g;
  $('#tsVal').innerHTML = `<span class="${ts.score >= 60 ? 'up' : ts.score >= 40 ? '' : 'dn'}">${ts.score}</span><span class="mute" style="font-size:14px">/100</span>`;
  $('#tsList').innerHTML = ts.parts.map(p => `<div class="row"><span>${esc(p[0])}</span><span class="note">${p[2]}</span><b style="width:34px;text-align:right">${Math.round(p[1])}</b></div>`).join('');
}
function extraKpis(list) {
  const c = list.filter(closed), s = stats(list);
  const ev = c.length ? s.net / c.length : null, evR = s.avgR;
  const byD = {}; c.forEach(t => { const d = t.entry.slice(0, 10); byD[d] = (byD[d] || 0) + (t.net || 0); });
  const dv = Object.values(byD), dw = dv.filter(v => v > 0).length;
  return [
    ['Expected value', `<span class="${cls(ev)}">${usd(ev)}</span>`, `per trade · ${evR == null ? '–' : sgn(evR, 2) + 'R'}`],
    ['Hari hijau', dv.length ? n2(dw / dv.length * 100, 0) + '%' : '–', `${dw} dari ${dv.length} hari trading`]
  ];
}

/* ---------- kebiasaan harian ---------- */
const HB_DEF = ['Tidak entry tanpa SL', 'Isi jurnal setelah close', 'Tidak lebih dari 3 trade', 'Tidak balas dendam setelah loss', 'Review chart sebelum tidur'];
let HB = LS.get('hb', null); if (!Array.isArray(HB) || !HB.length) HB = HB_DEF.slice();
function habitDay(d) { const h = H[d]; if (!h) return null; const m = (h.c || []).filter(Boolean).length / MORNING.length, k = HB.length ? (h.hb || []).filter(Boolean).length / HB.length : 0; return (h.c && h.c.some(Boolean)) || (h.hb && h.hb.some(Boolean)) ? (m + k) / 2 * 100 : null; }
function renderHabits() {
  const day = wibDay(), h = H[day] || {c: [], mood: []}, days = Array.from({length: 7}, (_, i) => localDay(new Date(parseDay(day).getTime() - (6 - i) * 864e5)));
  let streak = 0; for (let i = 0; i < 400; i++) { const d = localDay(new Date(parseDay(day).getTime() - i * 864e5)), v = habitDay(d); if (v != null && v >= 70) streak++; else if (i > 0 || v != null) break; }
  const sc = days.map(habitDay), avg = sc.filter(v => v != null), score = avg.length ? avg.reduce((a, b) => a + b, 0) / 7 : 0;
  $('#rScore').textContent = `Skor kebiasaan 7 hari: ${Math.round(score)} · streak ${streak} hari`;
  $('#hbBox').innerHTML = HB.map((x, i) => `<label class="ck"><input type="checkbox" data-hb="${i}" ${(h.hb || [])[i] ? 'checked' : ''}> <span>${esc(x)}</span><span style="flex:1"></span><span class="note">${days.map(d => (H[d] && (H[d].hb || [])[i]) ? '●' : '○').join('')}</span></label>`).join('') +
    `<div class="row" style="gap:4px;margin-top:6px">${days.map((d, i) => `<div style="flex:1;text-align:center"><div style="height:40px;display:flex;align-items:flex-end"><i style="display:block;width:100%;border-radius:4px;height:${Math.max(3, (sc[i] || 0) * 0.4)}px;background:${(sc[i] || 0) >= 70 ? 'var(--acc)' : 'var(--line)'}"></i></div><span class="note">${DAYS[parseDay(d).getDay()].slice(0, 3)}</span></div>`).join('')}</div><p class="note">Hari dihitung "patuh" kalau skor checklist pagi + kebiasaan ≥ 70.</p>`;
}
$('#hbBox').addEventListener('change', e => { const c = e.target.closest('[data-hb]'); if (!c) return; const day = wibDay(); H[day] = H[day] || {c: [], mood: []}; H[day].hb = H[day].hb || []; H[day].hb[+c.dataset.hb] = c.checked; saveMeta(); renderHabits(); });
$('#hbEdit').onclick = () => {
  openDlg('Ubah kebiasaan harian', `<label class="f">Satu kebiasaan per baris<textarea id="hbT" rows="8">${esc(HB.join('\n'))}</textarea></label><button class="btn pri" id="hbSave" style="margin-top:12px">Simpan</button>`);
  $('#hbSave').onclick = () => { const v = $('#hbT').value.split('\n').map(x => x.trim()).filter(Boolean); if (!v.length) return toast('Minimal satu'); HB = v; LS.set('hb', HB); saveMeta(); dlg.close(); renderHabits(); };
};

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
  renderHabits();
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
  $('#sUrl').value = S.url; $('#sKey').value = S.key; $('#sAutoM').value = String(S.autoM ?? 5); $('#sRelay').value = S.relay || ''; $('#sRelayMsg').textContent = S.relay ? 'Relay aktif: data futures lewat ' + S.relay : (SPOTMODE ? 'Binance Futures diblokir di jaringan ini. Pasang relay supaya data futures muncul.' : 'Tidak memakai relay.'); $('#sAutoS').value = String(S.autoS ?? 1);
  $('#themeChips').innerHTML = [['', 'Ikuti perangkat'], ['light', 'Terang'], ['dark', 'Gelap']].map(([k, l]) => `<button class="chip ${S.theme === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('');
  $('#sMsg').textContent = S.url ? (Q.length ? Q.length + ' perubahan menunggu dikirim.' : 'Tersambung.') : 'Belum tersambung: data hanya tersimpan di perangkat ini.';
}
$('#sSave').onclick = () => { S.cap = +$('#sCap').value || S.cap; S.risk = +$('#sRisk').value || S.risk; S.fee = +$('#sFee').value; S.target = +$('#sTarget').value; S.start = +$('#sStart').value || S.start; S.idr = +$('#sIdr').value || S.idr; saveMeta(); toast('Pengaturan disimpan'); };
$('#sRelaySave').onclick = async () => {
  const v = $('#sRelay').value.trim().replace(/\/+$/, '');
  if (v && !/^https:\/\/[^/]+$/.test(v)) { $('#sRelayMsg').textContent = 'Alamat harus seperti https://nama.akunmu.workers.dev (tanpa garis miring di belakang).'; return; }
  if (v) { $('#sRelayMsg').textContent = 'Mengetes relay…'; try { const r = await fetch(v + '/fapi/v1/time', {cache: 'no-store'}); const j = await r.json(); if (!j.serverTime) throw new Error(JSON.stringify(j).slice(0, 80)); const k = await (await fetch(v + '/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=5', {cache: 'no-store'})).json(); if (!Array.isArray(k) || !k.length) throw new Error('data candle kosong: ' + JSON.stringify(k).slice(0, 80)); } catch (e) { $('#sRelayMsg').textContent = 'Relay belum bisa dipakai: ' + e.message; return; } }
  S.relay = v; saveMeta(); $('#sRelayMsg').textContent = v ? 'Relay berhasil. Aplikasi dimuat ulang…' : 'Relay dimatikan. Aplikasi dimuat ulang…'; setTimeout(() => location.reload(), 800);
};
$('#sAutoSave').onclick = () => { S.autoM = +$('#sAutoM').value; S.autoS = +$('#sAutoS').value; LS.set('nextScan', nextScanAt() || 0); saveMeta(); toast('Update otomatis disimpan'); updLines(); };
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
fixDates(); applyOrd(); applyPx();
if (S.cp && S.cp.eq0 === 1082.87) { S.cp.eq0 = 1051.18; saveMeta(); } // modal futures saja (tanpa koin Spot)
route();
loadBTC().then(() => { LS.set('lastM', Date.now()); updTick(); }).catch(() => {}); loadFNG(); loadDom();
setInterval(autoTick, 20000); setInterval(updLines, 30000);
if (S.url) pull(true).then(flush); else setSync('Lokal');
addEventListener('online', flush);
setInterval(checkAlerts, 60000); setTimeout(checkAlerts, 5000);
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (cur === 'dashboard') renderDash(); if (cur === 'market') drawBTCChart(); }, 250); });
}
