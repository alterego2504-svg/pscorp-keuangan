/**
 * Db.gs — Keuangan PSCorp: Google Sheets sebagai database (gratis), milik akun Google Keuangan.
 * Data PSCorp hanya DIBACA (lihat Source.gs) lalu disalin ke tabel Ps* dan Reqs di sini.
 * Waktu disimpan sebagai angka epoch (ms); objek/array disimpan sebagai JSON.
 */
const SHEETS = {
  Settings: ['key', 'value'],
  Sessions: ['token', 'userId', 'createdAt', 'expiresAt', 'lastSeen', 'platform', 'device', 'ua', 'revoked'],
  // salinan dari PSCorp (ditimpa tiap sinkron)
  PsUsers: ['id', 'username', 'name', 'email', 'role', 'companyId', 'status', 'passHash', 'salt'],
  PsCompanies: ['id', 'name', 'code', 'type', 'parentId', 'address', 'phone', 'email', 'status'],
  Reqs: ['id', 'code', 'serviceId', 'serviceName', 'ownerId', 'companyId', 'approverId', 'clientName', 'createdByName', 'status',
    'createdAt', 'startedAt', 'finishedAt', 'cancelledAt', 'psUpdatedAt'],
  // data Keuangan
  FinAdmins: ['companyId', 'userId', 'createdAt'],
  Bills: ['id', 'no', 'requestId', 'reqCode', 'serviceName', 'clientName', 'ownerId', 'companyId', 'approverId', 'periode',
    'amount', 'ppnOn', 'ppnRate', 'pphOn', 'pphRate', 'ppn', 'pph', 'total', 'terms', 'note', 'status', 'rejectNote', 'revision',
    'createdBy', 'createdByName', 'createdAt', 'updatedAt', 'approvedByName', 'approvedAt', 'rejectedByName', 'rejectedAt',
    'cancelledAt', 'cancelledByName', 'cancelNote', 'reqFlag', 'history'],
  Invoices: ['id', 'no', 'billId', 'ownerId', 'companyId', 'approverId', 'termKey', 'termLabel', 'amount', 'periode', 'status', 'pdfId',
    'issuedAt', 'issuedByName', 'dueDate', 'proofs', 'proofAt', 'proofByName', 'proofNote', 'paidAt', 'paidByName', 'payNote',
    'returnNote', 'updatedAt', 'cancelledAt', 'history'],
  Periods: ['id', 'year', 'month', 'cutoff', 'setByName', 'setAt'],
  Notifications: ['id', 'userId', 'title', 'body', 'link', 'read', 'createdAt'],
  MailQueue: ['id', 'to', 'subject', 'html', 'createdAt', 'sentAt', 'error'],
  Counters: ['key', 'n'],
  Ops: ['opId', 'userId', 'result', 'createdAt'],
  Logs: ['ts', 'userId', 'action', 'detail']
};

const CACHED_TABLES = ['Settings', 'PsUsers', 'PsCompanies', 'FinAdmins', 'Periods'];
const VERSIONED_TABLES = ['Settings', 'PsUsers', 'PsCompanies', 'Reqs', 'FinAdmins', 'Bills', 'Invoices', 'Periods', 'Notifications'];
let _ss = null;
const _mem = {};

function ss_() {
  if (_ss) return _ss;
  const id = PropertiesService.getScriptProperties().getProperty('FIN_DB_ID');
  if (id) return (_ss = SpreadsheetApp.openById(id));
  throw new Error('Database Keuangan belum di-setup. Jalankan fungsi setup() dari editor Apps Script.');
}

function sheet_(name) {
  const book = ss_();
  let sh = book.getSheetByName(name);
  if (!sh && SHEETS[name]) {
    sh = book.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  if (!sh) throw new Error('Sheet ' + name + ' tidak ditemukan. Jalankan setup() lagi.');
  return sh;
}

/* Sheets mengubah teks tanggal "2027-01-25" menjadi sel tanggal → dikembalikan ke teks saat dibaca. */
const ISO_DATE_COLS = ['cutoff', 'dueDate'];
function tz_() { return Session.getScriptTimeZone() || 'Asia/Jakarta'; }
function cellVal_(col, v) {
  if (!(v instanceof Date)) return v;
  if (ISO_DATE_COLS.indexOf(col) >= 0) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return v.getTime();
}

function readAll_(name) {
  if (_mem[name]) return _mem[name];
  const cached = CACHED_TABLES.indexOf(name) >= 0;
  if (cached) {
    const c = CacheService.getScriptCache().get('tbl_' + name);
    if (c) { try { return (_mem[name] = JSON.parse(c)); } catch (e) { /* baca ulang */ } }
  }
  const sh = sheet_(name);
  const cols = SHEETS[name];
  const last = sh.getLastRow();
  let rows = [];
  if (last >= 2) {
    rows = sh.getRange(2, 1, last - 1, cols.length).getValues().map(function (r, i) {
      const o = { _row: i + 2 };
      cols.forEach(function (c, j) { o[c] = cellVal_(c, r[j]); });
      return o;
    });
  }
  if (cached) { try { CacheService.getScriptCache().put('tbl_' + name, JSON.stringify(rows), 120); } catch (e) { /* >100KB */ } }
  return (_mem[name] = rows);
}

function bust_(name) {
  delete _mem[name];
  const c = CacheService.getScriptCache();
  if (CACHED_TABLES.indexOf(name) >= 0) c.remove('tbl_' + name);
  if (VERSIONED_TABLES.indexOf(name) >= 0) {
    const now = String(Date.now());
    c.putAll({ ['tv_' + name]: now, ver: now }, 21600);
  }
}

function dataVersion_() {
  const c = CacheService.getScriptCache();
  let v = c.get('ver');
  if (!v) { v = String(Date.now()); c.put('ver', v, 21600); }
  return Number(v);
}

function rowValues_(name, obj) {
  return SHEETS[name].map(function (c) {
    const v = obj[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    // teks seperti "2027-01" / "0812..." tetap teks (tidak diubah Sheets menjadi tanggal/angka)
    if (typeof v === 'string' && /^(\d{4}-\d{2}(-\d{2})?|0\d+|\+\d+)$/.test(v)) return "'" + v;
    return v;
  });
}

function insert_(name, obj) { sheet_(name).appendRow(rowValues_(name, obj)); bust_(name); return obj; }

function update_(name, obj) {
  if (!obj || !obj._row) throw new Error('Baris tidak valid untuk ' + name);
  sheet_(name).getRange(obj._row, 1, 1, SHEETS[name].length).setValues([rowValues_(name, obj)]);
  bust_(name);
  return obj;
}

/** Ganti seluruh isi tabel (dipakai untuk salinan data PSCorp). */
function replaceAll_(name, list) {
  const sh = sheet_(name), cols = SHEETS[name];
  const last = sh.getLastRow();
  if (last >= 2) sh.deleteRows(2, last - 1);
  if (list.length) sh.getRange(2, 1, list.length, cols.length).setValues(list.map(function (o) { return rowValues_(name, o); }));
  bust_(name);
}

function findBy_(name, key, val) {
  const s = String(val);
  return readAll_(name).find(function (r) { return String(r[key]) === s; }) || null;
}

function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function parseJson_(s, def) {
  if (s === '' || s === null || s === undefined) return def;
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch (e) { return def; }
}
function str_(v, n) { return String(v === null || v === undefined ? '' : v).trim().slice(0, n || 500); }
function num_(v) { const n = Number(v); return isFinite(n) ? n : 0; }
function uid_(prefix) { return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function err_(msg, code) { const e = new Error(msg); e.code = code || 'ERR'; return e; }

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(25000); } catch (e) { throw err_('Server sedang sibuk, coba lagi sebentar', 'BUSY'); }
  try { return fn(); } finally { lock.releaseLock(); }
}

/** Idempotensi: permintaan yang sama (opId) tidak diproses dua kali walau dikirim ulang. */
function once_(opId, userId, fn) {
  if (!opId) return fn();
  const done = findBy_('Ops', 'opId', opId);
  if (done) return parseJson_(done.result, null);
  const res = fn();
  insert_('Ops', { opId: str_(opId, 60), userId: userId, result: JSON.stringify(res === undefined ? null : res), createdAt: Date.now() });
  return res;
}

function log_(userId, action, detail) {
  try { sheet_('Logs').appendRow([Date.now(), userId || '', action, String(detail || '').slice(0, 500)]); } catch (e) { /* abaikan */ }
}

function fmtDate_(ms, pattern) { return Utilities.formatDate(new Date(Number(ms)), tz_(), pattern || 'dd MMM yyyy'); }

/** Nomor urut atomik (panggil di dalam withLock_). */
function nextCounter_(key) {
  const r = findBy_('Counters', 'key', key);
  if (r) { r.n = num_(r.n) + 1; update_('Counters', r); return r.n; }
  insert_('Counters', { key: key, n: 1 });
  return 1;
}

/* ---------- Pengaturan ---------- */
const DEFAULT_SETTINGS = {
  appName: 'Keuangan PSCorp',
  sessionDays: 60,
  pollSeconds: 60,
  ppnRate: 11,
  pphRate: 2,
  invoiceMode: 'auto',                                  // auto | manual
  invoicePattern: 'INV/{KODE}/{TAHUN}/{BULAN}/{NO}',
  invoiceReset: 'month',                                // month | year
  billPattern: 'TG/{KODE}/{TAHUN}/{BULAN}/{NO}',
  dueDays: 14,
  emailOn: true,
  kopName: 'PSCorp',
  kopAddress: '',
  kopPhone: '',
  kopEmail: '',
  kopLogo: '',                                           // data URL gambar
  signTitle: 'Hormat kami,',
  footNote: 'Pembayaran ditransfer ke rekening yang tercantum. Mohon unggah bukti bayar melalui aplikasi Keuangan PSCorp.'
};

function getSettings_() {
  const out = Object.assign({}, DEFAULT_SETTINGS);
  try { readAll_('Settings').forEach(function (r) { if (r.key) out[r.key] = r.value; }); } catch (e) { /* belum setup */ }
  return out;
}

function saveSettings_(obj) {
  const rows = readAll_('Settings');
  Object.keys(obj).forEach(function (k) {
    const r = rows.find(function (x) { return x.key === k; });
    if (r) { r.value = obj[k]; update_('Settings', r); } else insert_('Settings', { key: k, value: obj[k] });
  });
  bust_('Settings');
}
