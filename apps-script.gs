/**
 * Arya Trading Desk — penghubung ke Google Sheet (gratis).
 * Cara pasang ada di PANDUAN.html langkah 3.
 * 1. Ganti KUNCI di bawah dengan kata rahasia milikmu (bebas, tanpa spasi).
 * 2. Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.
 */
const KUNCI = 'ganti-dengan-kunci-rahasiamu';

const SHEET_TRADES = 'Jurnal App';
const SHEET_META = 'Meta App';
const COLS = ['id', 'entry', 'exit', 'pair', 'side', 'status', 'grade', 'tf', 'risk', 'rr', 'gross', 'fee', 'net', 'note', 'json', 'updated'];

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
      case 'upsert': upsert(req.trade); return out({ok: true});
      case 'delete': removeRow(req.id); return out({ok: true});
      case 'replace': replaceAll(req.trades || []); return out({ok: true, count: (req.trades || []).length});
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
  return COLS.map(c => c === 'json' ? JSON.stringify(t) : c === 'updated' ? new Date() : (t[c] === undefined || t[c] === null ? '' : t[c]));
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
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, COLS.length).clearContent();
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
