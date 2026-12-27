/**
 * Arya Trading Desk — penghubung ke Google Sheet (gratis).
 * Cara pasang ada di PANDUAN.html langkah 3.
 * 1. Ganti KUNCI di bawah dengan kata rahasia milikmu (bebas, tanpa spasi).
 * 2. Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.
 */
const KUNCI = 'ganti-dengan-kunci-rahasiamu';

const SHEET_TRADES = 'Jurnal App';
const SHEET_META = 'Meta App';
const SHEET_REKAP = 'Rekap Bulanan';
const COLS = ['id', 'entry', 'exit', 'pair', 'side', 'status', 'setup', 'grade', 'tf', 'risk', 'rr', 'gross', 'fee', 'net', 'R', 'note', 'foto_before', 'foto_running', 'foto_after', 'json', 'updated'];
const SETUP_NAMA = {flag: 'Flag di zona flip (H4)', h1: 'Struktur H1 2HH+2HL', short: 'Short di supply', bt: 'Breakout trendline'};

function doGet() {
  return out({ok: true, info: 'Arya Trading Desk API aktif. Gunakan dari aplikasi.'});
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    if (req.key !== KUNCI) return out({ok: false, error: 'Kunci salah'});
    switch (req.action) {
      case 'list': return out({ok: true, trades: readTrades(), meta: readMeta()});
      case 'upsert': upsert(req.trade); rekap(); return out({ok: true});
      case 'delete': removeRow(req.id); rekap(); return out({ok: true});
      case 'replace': replaceAll(req.trades || []); rekap(); return out({ok: true, count: (req.trades || []).length});
      case 'meta': writeMeta(req.meta || {}); return out({ok: true});
      default: return out({ok: false, error: 'Aksi tidak dikenal'});
    }
  } catch (err) {
    return out({ok: false, error: String(err)});
  } finally {
    lock.releaseLock();
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function sheet(name, header) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (header) { sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold'); sh.setFrozenRows(1); }
  }
  return sh;
}

function rowOf(t) {
  const extra = {R: t.risk && t.net != null && t.status !== 'open' ? Math.round(t.net / t.risk * 100) / 100 : '', setup: SETUP_NAMA[t.setup || (t.strat === 'Breakout Trendline' ? 'bt' : t.side === 'short' ? 'short' : 'flag')] || t.setup, foto_before: t.img || '', foto_running: t.imgR || '', foto_after: t.imgA || ''};
  return COLS.map(c => c === 'json' ? JSON.stringify(t) : c === 'updated' ? new Date() : c in extra ? extra[c] : (t[c] === undefined || t[c] === null ? '' : t[c]));
}

function readTrades() {
  const sh = sheet(SHEET_TRADES, COLS), n = sh.getLastRow();
  if (n < 2) return [];
  const j = COLS.indexOf('json') + 1;
  return sh.getRange(2, j, n - 1, 1).getValues().map(r => { try { return JSON.parse(r[0]); } catch (e) { return null; } }).filter(Boolean);
}

function findRow(sh, id) {
  const n = sh.getLastRow();
  if (n < 2) return -1;
  const ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function upsert(t) {
  if (!t || !t.id) throw new Error('Trade tanpa id');
  const sh = sheet(SHEET_TRADES, COLS), r = findRow(sh, t.id), row = rowOf(t);
  if (r > 0) sh.getRange(r, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
}

function removeRow(id) {
  const sh = sheet(SHEET_TRADES, COLS), r = findRow(sh, id);
  if (r > 0) sh.deleteRow(r);
}

function replaceAll(trades) {
  const sh = sheet(SHEET_TRADES, COLS);
  sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(COLS.length, sh.getLastColumn())).clearContent();
  if (trades.length) sh.getRange(2, 1, trades.length, COLS.length).setValues(trades.map(rowOf));
}

function readMeta() {
  const sh = sheet(SHEET_META), n = sh.getLastRow();
  if (n < 1) return null;
  const txt = sh.getRange(1, 1, n, 1).getValues().map(r => r[0]).join('');
  try { return JSON.parse(txt); } catch (e) { return null; }
}

function writeMeta(meta) {
  const sh = sheet(SHEET_META), txt = JSON.stringify(meta), parts = [];
  for (let i = 0; i < txt.length; i += 40000) parts.push([txt.slice(i, i + 40000)]);
  sh.clearContents();
  if (parts.length) sh.getRange(1, 1, parts.length, 1).setValues(parts);
}

// Rekap Bulanan: dibuat ulang otomatis setiap ada trade disimpan / dihapus.
// Bisa juga dijalankan manual: pilih fungsi "rekap" lalu tekan Run.
function rekap() {
  const BLN = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const trades = readTrades().filter(t => ['win', 'loss', 'bep'].includes(t.status) && t.entry).sort((a, b) => String(a.entry).localeCompare(String(b.entry)));
  const g = {};
  trades.forEach(t => { const k = String(t.entry).slice(0, 7); (g[k] = g[k] || []).push(t); });
  const head = ['Bulan', 'Trade', 'Win', 'Loss', 'BEP', 'Win rate', 'Total R', 'Rata-rata R', 'Gross', 'Fee', 'Net PnL', 'Kumulatif', 'Profit factor', 'Terbaik', 'Terburuk', 'Long', 'Short'];
  const rows = []; let cum = 0;
  Object.keys(g).sort().forEach(k => {
    const a = g[k], w = a.filter(t => t.status === 'win').length, l = a.filter(t => t.status === 'loss').length, b = a.length - w - l;
    const net = a.reduce((s, t) => s + (+t.net || 0), 0), rs = a.filter(t => t.risk).map(t => (+t.net || 0) / t.risk);
    const gw = a.filter(t => t.net > 0).reduce((s, t) => s + +t.net, 0), gl = -a.filter(t => t.net < 0).reduce((s, t) => s + +t.net, 0);
    cum += net;
    rows.push([BLN[+k.slice(5) - 1] + ' ' + k.slice(0, 4), a.length, w, l, b, w + l ? w / (w + l) : '', rs.reduce((s, x) => s + x, 0), rs.length ? rs.reduce((s, x) => s + x, 0) / rs.length : '',
      a.reduce((s, t) => s + (+t.gross || 0), 0), a.reduce((s, t) => s + (+t.fee || 0), 0), net, cum, gl ? gw / gl : '', Math.max.apply(null, a.map(t => +t.net || 0)), Math.min.apply(null, a.map(t => +t.net || 0)),
      a.filter(t => t.side !== 'short').length, a.filter(t => t.side === 'short').length]);
  });
  if (rows.length) {
    const T = rows.reduce((s, r) => { [1, 2, 3, 4, 6, 8, 9, 10, 15, 16].forEach(i => s[i] = (s[i] || 0) + (+r[i] || 0)); return s; }, []);
    rows.push(['TOTAL', T[1], T[2], T[3], T[4], T[2] + T[3] ? T[2] / (T[2] + T[3]) : '', T[6], T[1] ? T[6] / T[1] : '', T[8], T[9], T[10], cum, '', '', '', T[15], T[16]]);
  }
  const sh = sheet(SHEET_REKAP);
  sh.clear();
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#e6f6ef');
  sh.setFrozenRows(1);
  if (!rows.length) return;
  sh.getRange(2, 1, rows.length, head.length).setValues(rows);
  sh.getRange(2, 6, rows.length, 1).setNumberFormat('0%');
  sh.getRange(2, 7, rows.length, 2).setNumberFormat('+0.00"R";-0.00"R";0"R"');
  sh.getRange(2, 9, rows.length, 4).setNumberFormat('$#,##0.00;-$#,##0.00');
  sh.getRange(2, 13, rows.length, 1).setNumberFormat('0.00');
  sh.getRange(2, 14, rows.length, 2).setNumberFormat('$#,##0.00;-$#,##0.00');
  sh.getRange(rows.length + 1, 1, 1, head.length).setFontWeight('bold');
  const rules = [
    SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0).setFontColor('#00a86b').setRanges([sh.getRange(2, 11, rows.length, 2), sh.getRange(2, 7, rows.length, 1)]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberLessThan(0).setFontColor('#e5484d').setRanges([sh.getRange(2, 11, rows.length, 2), sh.getRange(2, 7, rows.length, 1)]).build()
  ];
  sh.setConditionalFormatRules(rules);
  sh.autoResizeColumns(1, head.length);
}
