/**
 * Source.gs — membaca data PSCorp (HANYA BACA).
 * Akun Keuangan diberi akses "Pelihat" ke spreadsheet utama PSCorp; ID-nya disimpan di Script Property PS_DB_ID.
 * Kolom dibaca berdasarkan NAMA header, jadi penambahan kolom baru di PSCorp tidak merusak aplikasi ini.
 * Tidak ada satu pun fungsi di sini yang menulis ke spreadsheet PSCorp.
 */
const PS_STATUS = { PROSES: 'Proses', HOLD: 'Hold', KEMBALI: 'Kembali Proses', SELESAI: 'Selesai', NONAKTIF: 'Tidak Aktif', BATAL: 'Dibatalkan', TOLAK: 'Ditolak' };
/** Status yang boleh ditagih. Hold tidak bisa ditagih; Tidak Aktif tidak ditagih lagi (sudah ditagih saat Selesai). */
const BILLABLE = [PS_STATUS.PROSES, PS_STATUS.KEMBALI, PS_STATUS.SELESAI];
/** Status yang disalin ke Keuangan (selain Pemberkasan): agar perubahan setelah ditagih tetap terpantau. */
const MIRRORED = [PS_STATUS.PROSES, PS_STATUS.HOLD, PS_STATUS.KEMBALI, PS_STATUS.SELESAI, PS_STATUS.NONAKTIF, PS_STATUS.BATAL, PS_STATUS.TOLAK];

function psId_() { return PropertiesService.getScriptProperties().getProperty('PS_DB_ID') || ''; }

function psOpen_() {
  const id = psId_();
  if (!id) throw err_('ID spreadsheet PSCorp belum diatur. Superadmin: isi di Pengaturan.', 'PS_DB');
  try { return SpreadsheetApp.openById(id); }
  catch (e) { throw err_('Spreadsheet PSCorp tidak bisa dibuka. Pastikan sudah dibagikan ke akun Keuangan sebagai Pelihat.', 'PS_DB'); }
}

/** Baca satu sheet PSCorp menjadi daftar objek berdasarkan header baris pertama. */
function psRead_(book, name) {
  const sh = book.getSheetByName(name);
  if (!sh) throw err_('Sheet "' + name + '" tidak ditemukan di spreadsheet PSCorp. Periksa ID spreadsheet.', 'PS_DB');
  const last = sh.getLastRow();
  if (last < 2) return [];
  const nc = typeof sh.getLastColumn === 'function' ? sh.getLastColumn() : sh.getMaxColumns();
  const vals = sh.getRange(1, 1, last, nc).getValues();
  const head = vals[0].map(function (h) { return String(h).trim(); });
  return vals.slice(1).map(function (r) {
    const o = {};
    head.forEach(function (h, j) { if (h) o[h] = r[j] instanceof Date ? r[j].getTime() : r[j]; });
    return o;
  }).filter(function (o) { return o.id; });
}

/** Simpan ID spreadsheet PSCorp (boleh tempel URL lengkap). Harus bisa dibuka dan berisi sheet Requests. */
function setPsDb_(raw) {
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(raw);
  const id = m ? m[1] : str_(raw, 120);
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) throw err_('ID spreadsheet PSCorp tidak valid');
  if (id === PropertiesService.getScriptProperties().getProperty('FIN_DB_ID')) throw err_('Itu spreadsheet Keuangan sendiri, bukan spreadsheet PSCorp');
  let book;
  try { book = SpreadsheetApp.openById(id); } catch (e) { throw err_('Spreadsheet tidak bisa dibuka. Bagikan dulu ke akun Keuangan sebagai Pelihat.'); }
  if (!book.getSheetByName('Requests') || !book.getSheetByName('Users')) throw err_('Spreadsheet itu bukan database utama PSCorp (sheet Requests/Users tidak ada)');
  PropertiesService.getScriptProperties().setProperty('PS_DB_ID', id);
  return id;
}

/**
 * Sinkron dari PSCorp → tabel PsUsers, PsCompanies, Reqs. Dijalankan trigger tiap 30 menit,
 * saat Superadmin menekan "Sinkron sekarang", dan saat login dengan akun yang belum dikenal.
 * only: 'users' untuk menyalin akun saja (lebih cepat).
 */
function psSync_(only) {
  const book = psOpen_();
  const out = {};
  withLock_(function () {
    const users = psRead_(book, 'Users').map(function (u) {
      return { id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, companyId: u.companyId, status: u.status, passHash: u.passHash, salt: u.salt };
    });
    replaceAll_('PsUsers', users);
    out.users = users.length;
    if (only === 'users') return;
    const comps = psRead_(book, 'Companies').map(function (c) {
      return { id: c.id, name: c.name, code: c.code, type: c.type, parentId: c.parentId, address: c.address, phone: c.phone, email: c.email, status: c.status };
    });
    replaceAll_('PsCompanies', comps);
    out.companies = comps.length;
    const billed = {};
    readAll_('Bills').forEach(function (b) { if (b.status !== 'batal') billed[b.requestId] = b; });
    const reqs = psRead_(book, 'Requests').filter(function (r) {
      // pengajuan yang dibatalkan/ditolak hanya disalin bila sudah pernah ditagih (untuk tanda peringatan)
      if (r.status === PS_STATUS.BATAL || r.status === PS_STATUS.TOLAK) return !!billed[r.id];
      return MIRRORED.indexOf(r.status) >= 0;
    }).map(function (r) {
      return { id: r.id, code: r.code, serviceId: r.serviceId, serviceName: r.serviceName, ownerId: r.ownerId, companyId: r.companyId,
        approverId: r.approverId || r.companyId, clientName: r.clientName, createdByName: r.createdByName, status: r.status,
        createdAt: num_(r.createdAt), startedAt: num_(r.startedAt), finishedAt: num_(r.finishedAt), cancelledAt: num_(r.cancelledAt), psUpdatedAt: num_(r.updatedAt) };
    });
    replaceAll_('Reqs', reqs);
    out.requests = reqs.length;
    // tanda pada tagihan bila pengajuan di PSCorp berubah setelah ditagih
    const byId = {}; reqs.forEach(function (r) { byId[r.id] = r; });
    Object.keys(billed).forEach(function (id) {
      const b = billed[id], r = byId[id];
      const flag = !r ? '' : r.status === PS_STATUS.HOLD ? 'hold' : (r.status === PS_STATUS.BATAL || r.status === PS_STATUS.TOLAK) ? 'batal' : '';
      if (String(b.reqFlag || '') !== flag) {
        b.reqFlag = flag; b.updatedAt = Date.now(); update_('Bills', b);
        if (flag === 'batal') notifyBill_(b, 'Pengajuan dibatalkan di PSCorp', b.reqCode + ' sudah dibatalkan setelah ditagih. Periksa tagihan ' + b.no + '.', ['owner']);
      }
    });
  });
  PropertiesService.getScriptProperties().setProperties({ PS_SYNC_AT: String(Date.now()), PS_SYNC_ERR: '' });
  return out;
}

/** Dipanggil trigger berkala. Kesalahan dicatat agar Superadmin melihat peringatan di aplikasi. */
function psSyncJob() {
  try { psSync_(); } catch (e) {
    PropertiesService.getScriptProperties().setProperty('PS_SYNC_ERR', String(e.message || e).slice(0, 300));
    console.warn(e);
  }
  try { flushMail_(); } catch (e) { console.warn(e); }
}

function psStatus_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  return { psDbId: p.PS_DB_ID || '', syncAt: Number(p.PS_SYNC_AT) || 0, error: p.PS_SYNC_ERR || '' };
}
