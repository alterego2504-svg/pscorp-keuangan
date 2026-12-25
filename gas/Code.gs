/**
 * Code.gs — GAS Keuangan PSCorp sebagai API JSON untuk aplikasi (PWA, lalu APK/EXE di Tahap 2).
 * POST body (text/plain JSON): {action, token, payload, meta}
 * GET  ?api=v → versi data (cek perubahan ringan)
 */
const R_ALL = '*';
const R_SUPER = ['superadmin'];

function routes_() {
  return {
    'auth.login': { roles: 'public', fn: hLogin_ },
    'app.config': { roles: 'public', fn: function () { return publicSettings_(); } },
    'auth.logout': { roles: R_ALL, fn: hLogout_ },
    'sync': { roles: R_ALL, fn: hSync_ },
    'bill.save': { roles: R_ALL, fn: hBillSave_ },
    'bill.act': { roles: R_ALL, fn: hBillAct_ },
    'invoice.create': { roles: R_ALL, fn: hInvoiceCreate_ },
    'invoice.act': { roles: R_ALL, fn: hInvoiceAct_ },
    'invoice.proof': { roles: R_ALL, fn: hInvoiceProof_ },
    'invoice.file': { roles: R_ALL, fn: hInvoiceFile_ },
    'notif.read': { roles: R_ALL, fn: hNotifRead_ },
    'report.get': { roles: R_ALL, fn: hReport_ },
    'report.export': { roles: R_ALL, fn: hExport_ },
    'period.save': { roles: R_SUPER, fn: hPeriodSave_ },
    'settings.get': { roles: R_SUPER, fn: hSettingsGet_ },
    'settings.save': { roles: R_SUPER, fn: hSettingsSave_ },
    'admins.save': { roles: R_SUPER, fn: hAdminsSave_ },
    'ps.sync': { roles: R_SUPER, fn: function () { return psSync_(); } },
    'invoice.preview': { roles: R_SUPER, fn: hInvoicePreview_ }
  };
}

function runOne_(routes, action, payload, base) {
  try {
    const route = routes[action];
    if (!route) throw err_('Aksi tidak dikenal: ' + action);
    const ctx = Object.assign({}, base);
    if (route.roles !== 'public') {
      if (!base.auth) base.auth = authenticate_(base.token);
      const u = base.auth.user;
      if (route.roles !== R_ALL && route.roles.indexOf(u.finRole) < 0) throw err_('Akses ditolak', 'FORBIDDEN');
      ctx.user = u; ctx.session = base.auth.session;
    }
    const data = route.fn(payload || {}, ctx);
    return { ok: true, data: data === undefined ? null : data };
  } catch (e) {
    if (!e.code) console.error(e && e.stack ? e.stack : e);
    return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || 'ERR', data: (e && e.data) || null };
  }
}

function api(req) {
  req = req || {};
  return runOne_(routes_(), req.action, req.payload, { token: req.token || '', meta: req.meta || {} });
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Format permintaan salah' }); }
  return json_(api(req));
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  try { if (p.api === 'v') return json_({ ok: true, v: dataVersion_() }); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  return HtmlService.createHtmlOutput('<h3>Keuangan PSCorp API aktif</h3><p>Buka aplikasi Keuangan PSCorp.</p>').setTitle('Keuangan PSCorp API');
}

function publicSettings_() {
  const s = getSettings_();
  return { appName: s.appName, pollSeconds: Number(s.pollSeconds) || 60, ppnRate: num_(s.ppnRate), pphRate: num_(s.pphRate),
    invoiceMode: s.invoiceMode, dueDays: num_(s.dueDays), kopName: s.kopName };
}

/* ---------- Sinkron ke aplikasi (seluruh data sesuai cakupan akun; data Keuangan kecil) ---------- */
function companiesOut_() {
  return readAll_('PsCompanies').map(function (c) { return { id: c.id, name: c.name, code: c.code, type: c.type, parentId: c.parentId, address: c.address, status: c.status }; });
}

/** Pengajuan siap ditagih oleh unit u (atau semua untuk Superadmin) + pengajuan yang dirujuk tagihan yang terlihat. */
function reqsFor_(u, bills) {
  const active = {}; readAll_('Bills').forEach(function (b) { if (b.status !== 'batal') active[b.requestId] = b.id; });
  const ref = {}; bills.forEach(function (b) { ref[b.requestId] = 1; });
  return readAll_('Reqs').filter(function (r) {
    if (ref[r.id]) return true;
    const mine = u.finRole === 'superadmin' || r.ownerId === u.companyId;
    return mine && !active[r.id] && (BILLABLE.indexOf(r.status) >= 0 || r.status === PS_STATUS.HOLD);
  }).map(function (r) {
    return { id: r.id, code: r.code, serviceName: r.serviceName, ownerId: r.ownerId, companyId: r.companyId, approverId: r.approverId, clientName: r.clientName,
      createdByName: r.createdByName, status: r.status, startedAt: num_(r.startedAt), finishedAt: num_(r.finishedAt), billId: active[r.id] || '' };
  });
}

function tasksFor_(u, bills, invs, reqs) {
  const t = [];
  if (u.finRole === 'admin') {
    const ready = reqs.filter(function (r) { return r.ownerId === u.companyId && !r.billId && BILLABLE.indexOf(r.status) >= 0; });
    if (ready.length) t.push({ type: 'ready', title: ready.length + ' pengajuan siap ditagih', sub: 'Buat tagihan dari pengajuan yang sudah Diproses/Selesai', link: 'ready' });
    bills.filter(function (b) { return b.ownerId === u.companyId; }).forEach(function (b) {
      if (b.status === 'ditolak') t.push({ type: 'revisi', title: 'Revisi tagihan ' + b.no, sub: 'Ditolak: ' + b.rejectNote, link: 'bill/' + b.id, at: b.rejectedAt });
      if (b.status === 'disetujui' && b.reqFlag !== 'hold' && b.reqFlag !== 'batal') {
        const done = invs.filter(function (i) { return i.billId === b.id && i.status !== 'batal'; }).map(function (i) { return i.termKey; });
        const left = b.terms.filter(function (x) { return done.indexOf(x.key) < 0; });
        if (left.length) t.push({ type: 'invoice', title: 'Buat invoice ' + b.no, sub: left.map(function (x) { return x.label; }).join(', ') + ' belum diinvoice', link: 'bill/' + b.id, at: b.approvedAt });
      }
    });
    invs.filter(function (i) { return i.ownerId === u.companyId && i.status === 'verifikasi'; }).forEach(function (i) {
      t.push({ type: 'verif', title: 'Periksa bukti bayar ' + i.no, sub: i.termLabel + ' · ' + rp_(i.amount), link: 'invoice/' + i.id, at: i.proofAt });
    });
    invs.filter(function (i) { return i.ownerId !== u.companyId && (i.companyId === u.companyId || i.approverId === u.companyId) && i.status === 'terkirim'; }).forEach(function (i) {
      t.push({ type: 'bayar', title: 'Bayar & unggah bukti ' + i.no, sub: i.termLabel + ' · ' + rp_(i.amount) + (i.returnNote ? ' · Bukti dikembalikan: ' + i.returnNote : ''), link: 'invoice/' + i.id, at: i.issuedAt });
    });
  }
  if (u.finRole === 'direktur') {
    bills.filter(function (b) { return b.approverId === u.companyId && b.status === 'menunggu'; }).forEach(function (b) {
      t.push({ type: 'approve', title: 'Setujui tagihan ' + b.no, sub: b.serviceName + ' · ' + rp_(b.total), link: 'bill/' + b.id, at: b.updatedAt });
    });
  }
  if (u.finRole === 'superadmin') {
    const key = periodOf_(Date.now());
    if (!cutoffOf_(key)) t.push({ type: 'cutoff', title: 'Tentukan cut off ' + periodLabel_(key), sub: 'Tanggal cut off bulan ini belum diisi', link: 'periods' });
    const ps = psStatus_();
    if (!ps.psDbId) t.push({ type: 'ps', title: 'Hubungkan spreadsheet PSCorp', sub: 'Isi ID spreadsheet PSCorp di Pengaturan', link: 'settings' });
    else if (ps.error) t.push({ type: 'ps', title: 'Sinkron PSCorp gagal', sub: ps.error, link: 'settings' });
  }
  return t.sort(function (a, b) { return num_(b.at) - num_(a.at); });
}

function hSync_(p, ctx) {
  const u = ctx.user;
  const allInv = readAll_('Invoices');
  const billsRaw = readAll_('Bills').filter(function (b) { return canSeeBill_(u, b); });
  const bills = billsRaw.map(function (b) { return billOut_(b, allInv); });
  const ids = {}; bills.forEach(function (b) { ids[b.id] = 1; });
  const invs = allInv.filter(function (i) { return ids[i.billId]; }).map(invOut_);
  const reqs = reqsFor_(u, billsRaw);
  const out = { now: Date.now(), v: dataVersion_(), me: pubUser_(u), cfg: publicSettings_(), companies: companiesOut_(), periods: periodsOut_(),
    currentPeriod: periodOf_(Date.now()), reqs: reqs, bills: bills, invoices: invs, notifs: notifsOf_(u.id) };
  out.unread = out.notifs.filter(function (n) { return !n.read; }).length;
  out.tasks = tasksFor_(u, bills, invs, reqs);
  if (u.finRole === 'superadmin') {
    out.ps = psStatus_();
    out.admins = readAll_('PsUsers').filter(function (x) { return x.status === 'active' && ADMIN_ROLES.indexOf(x.role) >= 0; })
      .map(function (x) { return { id: x.id, name: x.name, username: x.username, companyId: x.companyId }; });
    out.finAdmins = readAll_('FinAdmins').map(function (a) { return { companyId: a.companyId, userId: a.userId }; });
  }
  return out;
}

/* ---------- Pengaturan (Superadmin) ---------- */
const SETTING_KEYS = ['appName', 'ppnRate', 'pphRate', 'invoiceMode', 'invoicePattern', 'invoiceReset', 'billPattern', 'dueDays', 'emailOn',
  'kopName', 'kopAddress', 'kopPhone', 'kopEmail', 'kopLogo', 'signTitle', 'footNote', 'pollSeconds', 'sessionDays'];

function hSettingsGet_() {
  const s = getSettings_(), out = {};
  SETTING_KEYS.forEach(function (k) { out[k] = s[k]; });
  return { settings: out, ps: psStatus_() };
}

function hSettingsSave_(p, ctx) {
  const v = p.settings || {};
  if (p.psDbId !== undefined && str_(p.psDbId)) setPsDb_(p.psDbId);
  const patch = {};
  SETTING_KEYS.forEach(function (k) { if (v[k] !== undefined) patch[k] = k === 'kopLogo' ? String(v[k] || '').slice(0, 45000) : typeof v[k] === 'boolean' ? v[k] : str_(v[k], 2000); });
  if (patch.invoiceMode && ['auto', 'manual'].indexOf(patch.invoiceMode) < 0) throw err_('Mode nomor invoice tidak valid');
  if (patch.invoiceReset && ['month', 'year'].indexOf(patch.invoiceReset) < 0) throw err_('Pilihan reset nomor tidak valid');
  ['invoicePattern', 'billPattern'].forEach(function (k) { if (patch[k] !== undefined && patch[k].indexOf('{NO}') < 0) throw err_('Pola nomor harus memuat {NO}'); });
  if (patch.kopLogo && !/^data:image\/(png|jpe?g|webp);base64,/.test(patch.kopLogo)) throw err_('Logo kop harus berupa gambar PNG/JPG (maks. ±30 KB)');
  withLock_(function () { saveSettings_(patch); });
  log_(ctx.user.id, 'settings.save', Object.keys(patch).join(','));
  return hSettingsGet_();
}

/** payload: {companyId, userIds:[]} — admin keuangan terpilih untuk satu unit (kosong = semua admin unit itu). */
function hAdminsSave_(p, ctx) {
  const cid = str_(p.companyId, 60);
  if (!company_(cid)) throw err_('Unit tidak ditemukan');
  const valid = readAll_('PsUsers').filter(function (u) { return u.companyId === cid && ADMIN_ROLES.indexOf(u.role) >= 0; }).map(function (u) { return u.id; });
  const ids = (Array.isArray(p.userIds) ? p.userIds : []).filter(function (id) { return valid.indexOf(id) >= 0; });
  withLock_(function () {
    const keep = readAll_('FinAdmins').filter(function (a) { return a.companyId !== cid; });
    replaceAll_('FinAdmins', keep.map(function (a) { return { companyId: a.companyId, userId: a.userId, createdAt: a.createdAt }; })
      .concat(ids.map(function (id) { return { companyId: cid, userId: id, createdAt: Date.now() }; })));
  });
  log_(ctx.user.id, 'admins.save', cid + ': ' + ids.length);
  return readAll_('FinAdmins').map(function (a) { return { companyId: a.companyId, userId: a.userId }; });
}
