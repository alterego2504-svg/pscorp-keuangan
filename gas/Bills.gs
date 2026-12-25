/**
 * Bills.gs — dua fase penagihan internal:
 *   FASE 1 TAGIHAN : Admin penagih (unit pemilik layanan) membuat tagihan untuk satu pengajuan → Direktur
 *                    unit penerima menyetujui, atau menolak dengan catatan → penagih merevisi atau membatalkan.
 *   FASE 2 INVOICE : dari tagihan yang disetujui, invoice dibuat per termin (DP / Termin 2 / Pelunasan, tidak harus
 *                    berurutan) → penerima mengunggah bukti bayar → penagih menandai Lunas (atau mengembalikan).
 * Status tagihan : menunggu → disetujui | ditolak → (revisi → menunggu) | batal
 * Status invoice : terkirim → verifikasi → lunas   (atau kembali ke terkirim bila bukti ditolak; batal)
 */
const TERMS = [{ key: 'dp', label: 'DP' }, { key: 't2', label: 'Termin 2' }, { key: 'lunas', label: 'Pelunasan' }];
const BILL_LABEL = { menunggu: 'Menunggu persetujuan', disetujui: 'Disetujui', ditolak: 'Ditolak', batal: 'Dibatalkan' };

/* ---------- Hak akses ---------- */
function isOwnerAdmin_(u, b) { return u.finRole === 'admin' && u.companyId === b.ownerId; }
function isPayerAdmin_(u, b) { return u.finRole === 'admin' && (u.companyId === b.companyId || u.companyId === b.approverId) && u.companyId !== b.ownerId; }
function isApproverDir_(u, b) { return u.finRole === 'direktur' && u.companyId === b.approverId; }
function canSeeBill_(u, b) {
  if (u.finRole === 'superadmin') return true;
  return [b.ownerId, b.companyId, b.approverId].indexOf(u.companyId) >= 0;
}
function sideOf_(u, b) { return u.finRole === 'superadmin' ? 'super' : u.companyId === b.ownerId ? 'owner' : 'payer'; }

/* ---------- Hitungan ---------- */
function round_(n) { return Math.round(Number(n) || 0); }

/**
 * amount = nilai layanan (DPP). PPN menambah total tagihan; PPh hanya perkiraan potongan oleh pembayar (dipotong di luar aplikasi).
 * terms: [{key:'dp'|'t2', mode:'pct'|'nom', value}] — Pelunasan selalu ada dan otomatis = sisa total.
 */
function calcBill_(p) {
  const set = getSettings_();
  const amount = round_(p.amount);
  if (!(amount > 0)) throw err_('Nilai tagihan harus lebih dari 0');
  const ppnOn = !!p.ppnOn, pphOn = !!p.pphOn;
  const ppnRate = ppnOn ? num_(p.ppnRate === undefined || p.ppnRate === '' ? set.ppnRate : p.ppnRate) : 0;
  const pphRate = pphOn ? num_(p.pphRate === undefined || p.pphRate === '' ? set.pphRate : p.pphRate) : 0;
  if (ppnRate < 0 || ppnRate > 50 || pphRate < 0 || pphRate > 50) throw err_('Persentase pajak tidak valid');
  const ppn = round_(amount * ppnRate / 100), pph = round_(amount * pphRate / 100);
  const total = amount + ppn;
  const inTerms = Array.isArray(p.terms) ? p.terms : [];
  const terms = [];
  let used = 0;
  ['dp', 't2'].forEach(function (k) {
    const t = inTerms.find(function (x) { return x && x.key === k; });
    if (!t) return;
    const mode = t.mode === 'pct' ? 'pct' : 'nom', value = num_(t.value);
    if (!(value > 0)) throw err_('Nilai ' + (k === 'dp' ? 'DP' : 'Termin 2') + ' harus lebih dari 0');
    if (mode === 'pct' && value >= 100) throw err_('Persentase termin harus di bawah 100%');
    const amt = mode === 'pct' ? round_(total * value / 100) : round_(value);
    terms.push({ key: k, label: k === 'dp' ? 'DP' : 'Termin 2', mode: mode, value: value, amount: amt });
    used += amt;
  });
  if (used >= total) throw err_('Jumlah DP dan Termin 2 harus lebih kecil dari total tagihan, agar ada Pelunasan');
  terms.push({ key: 'lunas', label: 'Pelunasan', mode: 'sisa', value: 0, amount: total - used });
  return { amount: amount, ppnOn: ppnOn, ppnRate: ppnRate, pphOn: pphOn, pphRate: pphRate, ppn: ppn, pph: pph, total: total, terms: terms };
}

function hist_(b, u, act, note) {
  const h = parseJson_(b.history, []);
  h.push({ at: Date.now(), by: u.name, act: act, note: str_(note, 500) });
  b.history = h.slice(-40);
}

/** Nomor dokumen dari pola: {KODE} {TAHUN} {BULAN} {BULAN_ROMAWI} {NO}. Panggil di dalam withLock_. */
const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
function docNumber_(pattern, kind, ownerId, reset) {
  const c = company_(ownerId) || {};
  const d = ymd_(Date.now());
  const y = d.slice(0, 4), mm = d.slice(5, 7);
  const scope = reset === 'year' ? y : y + mm;
  const n = nextCounter_(kind + ':' + ownerId + ':' + scope);
  return String(pattern || '{KODE}/{TAHUN}/{BULAN}/{NO}')
    .replace(/\{KODE\}/g, c.code || 'UNIT').replace(/\{TAHUN\}/g, y).replace(/\{BULAN_ROMAWI\}/g, ROMAWI[Number(mm) - 1])
    .replace(/\{BULAN\}/g, mm).replace(/\{NO\}/g, ('000' + n).slice(-Math.max(3, String(n).length)));
}

/* ---------- Data keluar ---------- */
function billOut_(b, invs) {
  return {
    id: b.id, no: b.no, requestId: b.requestId, reqCode: b.reqCode, serviceName: b.serviceName, clientName: b.clientName,
    ownerId: b.ownerId, companyId: b.companyId, approverId: b.approverId, periode: b.periode,
    amount: num_(b.amount), ppnOn: isTrue_(b.ppnOn), ppnRate: num_(b.ppnRate), pphOn: isTrue_(b.pphOn), pphRate: num_(b.pphRate),
    ppn: num_(b.ppn), pph: num_(b.pph), total: num_(b.total), terms: parseJson_(b.terms, []), note: b.note || '', status: b.status,
    rejectNote: b.rejectNote || '', revision: num_(b.revision), createdByName: b.createdByName, createdAt: num_(b.createdAt), updatedAt: num_(b.updatedAt),
    approvedByName: b.approvedByName || '', approvedAt: num_(b.approvedAt), rejectedByName: b.rejectedByName || '', rejectedAt: num_(b.rejectedAt),
    cancelledAt: num_(b.cancelledAt), cancelNote: b.cancelNote || '', reqFlag: b.reqFlag || '', history: parseJson_(b.history, []),
    invoiceIds: (invs || []).filter(function (i) { return i.billId === b.id && i.status !== 'batal'; }).map(function (i) { return i.id; })
  };
}

function invOut_(i) {
  return {
    id: i.id, no: i.no, billId: i.billId, ownerId: i.ownerId, companyId: i.companyId, approverId: i.approverId, termKey: i.termKey,
    termLabel: i.termLabel, amount: num_(i.amount), periode: i.periode, status: i.status, hasPdf: !!i.pdfId, issuedAt: num_(i.issuedAt),
    issuedByName: i.issuedByName, dueDate: String(i.dueDate || ''), proofs: parseJson_(i.proofs, []).map(function (f) { return { id: f.id, name: f.name, mime: f.mime }; }),
    proofAt: num_(i.proofAt), proofByName: i.proofByName || '', proofNote: i.proofNote || '', paidAt: num_(i.paidAt), paidByName: i.paidByName || '',
    payNote: i.payNote || '', returnNote: i.returnNote || '', updatedAt: num_(i.updatedAt), history: parseJson_(i.history, [])
  };
}

function activeBillOf_(requestId) {
  return readAll_('Bills').find(function (b) { return b.requestId === requestId && b.status !== 'batal'; }) || null;
}

/* ---------- FASE 1: Tagihan ---------- */
/** payload: {opId, requestId} (baru) atau {id} (revisi) + {amount, ppnOn, ppnRate, pphOn, pphRate, terms, note} */
function hBillSave_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, u.id, function () {
    return withLock_(function () {
      const c = calcBill_(p);
      const now = Date.now(), set = getSettings_();
      if (p.id) {
        const b = findBy_('Bills', 'id', p.id);
        if (!b) throw err_('Tagihan tidak ditemukan');
        if (!isOwnerAdmin_(u, b)) throw err_('Hanya admin keuangan unit penagih yang bisa merevisi', 'FORBIDDEN');
        if (b.status !== 'ditolak' && b.status !== 'menunggu') throw err_('Tagihan berstatus ' + (BILL_LABEL[b.status] || b.status) + ' tidak bisa direvisi');
        Object.assign(b, c, { terms: c.terms, note: str_(p.note, 1000), status: 'menunggu', revision: num_(b.revision) + 1, periode: periodOf_(now), updatedAt: now });
        hist_(b, u, 'Revisi', p.note);
        update_('Bills', b);
        notifyBill_(b, 'Tagihan direvisi: ' + b.no, b.serviceName + ' · ' + rp_(b.total) + '. Mohon diperiksa dan disetujui.', ['approver', 'payer'], u.id);
        return billOut_(b, []);
      }
      const r = findBy_('Reqs', 'id', p.requestId);
      if (!r) throw err_('Pengajuan tidak ditemukan. Tunggu sinkron PSCorp berikutnya atau minta Superadmin menekan "Sinkron sekarang".');
      if (u.finRole !== 'admin' || u.companyId !== r.ownerId) throw err_('Hanya admin keuangan unit pemilik layanan yang bisa membuat tagihan', 'FORBIDDEN');
      if (r.status === PS_STATUS.HOLD) throw err_('Pengajuan sedang Hold di PSCorp, belum bisa ditagih');
      if (BILLABLE.indexOf(r.status) < 0) throw err_('Pengajuan berstatus ' + r.status + ' tidak bisa ditagih');
      if (activeBillOf_(r.id)) throw err_('Pengajuan ini sudah memiliki tagihan');
      const b = Object.assign({
        id: uid_('B'), no: docNumber_(set.billPattern, 'TG', r.ownerId, set.invoiceReset), requestId: r.id, reqCode: r.code, serviceName: r.serviceName,
        clientName: r.clientName, ownerId: r.ownerId, companyId: r.companyId, approverId: r.approverId || r.companyId, periode: periodOf_(now)
      }, c, { note: str_(p.note, 1000), status: 'menunggu', rejectNote: '', revision: 0, createdBy: u.id, createdByName: u.name, createdAt: now, updatedAt: now, reqFlag: '' });
      hist_(b, u, 'Tagihan dibuat', p.note);
      insert_('Bills', b);
      log_(u.id, 'bill.create', b.no + ' ' + r.code);
      notifyBill_(b, 'Tagihan baru: ' + b.no, b.serviceName + ' (' + b.reqCode + ') · ' + rp_(b.total) + '. Mohon diperiksa dan disetujui.', ['approver', 'payer'], u.id);
      return billOut_(b, []);
    });
  });
}

/** payload: {id, act: approve|reject|cancel, note} */
function hBillAct_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    const b = findBy_('Bills', 'id', p.id);
    if (!b || !canSeeBill_(u, b)) throw err_('Tagihan tidak ditemukan');
    const now = Date.now(), note = str_(p.note, 1000);
    const invs = readAll_('Invoices').filter(function (i) { return i.billId === b.id && i.status !== 'batal'; });
    switch (p.act) {
      case 'approve':
        if (!isApproverDir_(u, b)) throw err_('Hanya Direktur unit penerima yang bisa menyetujui', 'FORBIDDEN');
        if (b.status !== 'menunggu') throw err_('Tagihan tidak sedang menunggu persetujuan');
        Object.assign(b, { status: 'disetujui', approvedByName: u.name, approvedAt: now, updatedAt: now });
        hist_(b, u, 'Disetujui', note);
        update_('Bills', b);
        notifyBill_(b, 'Tagihan disetujui: ' + b.no, 'Disetujui oleh ' + u.name + '. Invoice sudah bisa dibuat.', ['owner'], u.id);
        break;
      case 'reject':
        if (!isApproverDir_(u, b)) throw err_('Hanya Direktur unit penerima yang bisa menolak', 'FORBIDDEN');
        if (b.status !== 'menunggu') throw err_('Tagihan tidak sedang menunggu persetujuan');
        if (!note) throw err_('Tuliskan alasan penolakan');
        Object.assign(b, { status: 'ditolak', rejectNote: note, rejectedByName: u.name, rejectedAt: now, updatedAt: now });
        hist_(b, u, 'Ditolak', note);
        update_('Bills', b);
        notifyBill_(b, 'Tagihan ditolak: ' + b.no, 'Alasan: ' + note + '. Silakan revisi atau batalkan tagihan.', ['owner'], u.id);
        break;
      case 'cancel':
        if (!isOwnerAdmin_(u, b)) throw err_('Hanya admin keuangan unit penagih yang bisa membatalkan', 'FORBIDDEN');
        if (b.status === 'batal') throw err_('Tagihan sudah dibatalkan');
        if (invs.length) throw err_('Tagihan sudah memiliki invoice. Batalkan invoice yang belum dibayar terlebih dahulu.');
        if (!note) throw err_('Tuliskan alasan pembatalan');
        Object.assign(b, { status: 'batal', cancelledAt: now, cancelledByName: u.name, cancelNote: note, updatedAt: now });
        hist_(b, u, 'Dibatalkan', note);
        update_('Bills', b);
        notifyBill_(b, 'Tagihan dibatalkan: ' + b.no, 'Alasan: ' + note, ['approver', 'payer'], u.id);
        break;
      default: throw err_('Aksi tidak dikenal');
    }
    return billOut_(b, invs);
  });
}

/* ---------- FASE 2: Invoice ---------- */
function finFolder_(sub) {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('FIN_FOLDER_ID');
  let root;
  try { root = id ? DriveApp.getFolderById(id) : null; } catch (e) { root = null; }
  if (!root) { root = DriveApp.createFolder('Keuangan PSCorp – Berkas'); props.setProperty('FIN_FOLDER_ID', root.getId()); }
  if (!sub) return root;
  const it = root.getFoldersByName(sub);
  return it.hasNext() ? it.next() : root.createFolder(sub);
}

function addDays_(ymd, n) { return ymd_(Date.parse(ymd + 'T12:00:00+07:00') + n * 86400000); }

/** payload: {opId, billId, termKey, no? (mode manual), dueDate?} */
function hInvoiceCreate_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, u.id, function () {
    return withLock_(function () {
      const b = findBy_('Bills', 'id', p.billId);
      if (!b || !canSeeBill_(u, b)) throw err_('Tagihan tidak ditemukan');
      if (!isOwnerAdmin_(u, b)) throw err_('Hanya admin keuangan unit penagih yang bisa membuat invoice', 'FORBIDDEN');
      if (b.status !== 'disetujui') throw err_('Invoice hanya bisa dibuat dari tagihan yang sudah disetujui');
      const r = findBy_('Reqs', 'id', b.requestId);
      if (b.reqFlag === 'hold' || (r && r.status === PS_STATUS.HOLD)) throw err_('Pengajuan sedang Hold di PSCorp, invoice belum bisa dibuat');
      if (b.reqFlag === 'batal') throw err_('Pengajuan sudah dibatalkan di PSCorp');
      const term = parseJson_(b.terms, []).find(function (t) { return t.key === p.termKey; });
      if (!term) throw err_('Termin tidak ada di tagihan ini');
      const invs = readAll_('Invoices').filter(function (i) { return i.billId === b.id && i.status !== 'batal'; });
      if (invs.some(function (i) { return i.termKey === term.key; })) throw err_('Invoice ' + term.label + ' sudah dibuat');
      const set = getSettings_();
      let no;
      if (set.invoiceMode === 'manual') {
        no = str_(p.no, 60);
        if (!no) throw err_('Isi nomor invoice');
        if (readAll_('Invoices').some(function (i) { return i.no === no && i.status !== 'batal'; })) throw err_('Nomor invoice ' + no + ' sudah dipakai');
      } else no = docNumber_(set.invoicePattern, 'INV', b.ownerId, set.invoiceReset);
      const now = Date.now();
      const due = /^\d{4}-\d{2}-\d{2}$/.test(String(p.dueDate || '')) ? String(p.dueDate) : addDays_(ymd_(now), Math.max(0, num_(set.dueDays) || 14));
      const inv = { id: uid_('I'), no: no, billId: b.id, ownerId: b.ownerId, companyId: b.companyId, approverId: b.approverId, termKey: term.key, termLabel: term.label,
        amount: term.amount, periode: b.periode, status: 'terkirim', pdfId: '', issuedAt: now, issuedByName: u.name, dueDate: due, proofs: [], updatedAt: now };
      hist_(inv, u, 'Invoice dibuat', '');
      inv.pdfId = makeInvoicePdf_(inv, b);
      insert_('Invoices', inv);
      log_(u.id, 'invoice.create', no + ' ' + b.no);
      notifyBill_(b, 'Invoice ' + term.label + ': ' + no, b.serviceName + ' · ' + rp_(term.amount) + ', jatuh tempo ' + fmtDate_(Date.parse(due + 'T12:00:00+07:00')) +
        '. Lakukan pembayaran lalu unggah bukti bayar.', ['payer', 'approver'], u.id);
      return invOut_(inv);
    });
  });
}

/** payload: {id, act: paid|return|cancel, note} — oleh admin keuangan unit penagih. */
function hInvoiceAct_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    const inv = findBy_('Invoices', 'id', p.id);
    const b = inv && findBy_('Bills', 'id', inv.billId);
    if (!inv || !b || !canSeeBill_(u, b)) throw err_('Invoice tidak ditemukan');
    if (!isOwnerAdmin_(u, b)) throw err_('Hanya admin keuangan unit penagih', 'FORBIDDEN');
    const now = Date.now(), note = str_(p.note, 1000);
    if (p.act === 'paid') {
      if (inv.status === 'lunas') throw err_('Invoice sudah lunas');
      if (inv.status !== 'verifikasi' || !parseJson_(inv.proofs, []).length) throw err_('Belum ada bukti bayar dari penerima tagihan');
      Object.assign(inv, { status: 'lunas', paidAt: now, paidByName: u.name, payNote: note, updatedAt: now });
      hist_(inv, u, 'Ditandai lunas', note);
      update_('Invoices', inv);
      notifyBill_(b, 'Lunas: ' + inv.no, inv.termLabel + ' ' + rp_(inv.amount) + ' sudah diterima. Terima kasih.', ['payer'], u.id);
    } else if (p.act === 'return') {
      if (inv.status !== 'verifikasi') throw err_('Tidak ada bukti bayar yang menunggu pemeriksaan');
      if (!note) throw err_('Tuliskan alasan bukti bayar dikembalikan');
      Object.assign(inv, { status: 'terkirim', returnNote: note, updatedAt: now });
      hist_(inv, u, 'Bukti bayar dikembalikan', note);
      update_('Invoices', inv);
      notifyBill_(b, 'Bukti bayar dikembalikan: ' + inv.no, 'Alasan: ' + note + '. Mohon unggah ulang bukti yang benar.', ['payer'], u.id);
    } else if (p.act === 'cancel') {
      if (inv.status !== 'terkirim' || parseJson_(inv.proofs, []).length) throw err_('Invoice yang sudah ada bukti bayarnya tidak bisa dibatalkan');
      if (!note) throw err_('Tuliskan alasan pembatalan');
      Object.assign(inv, { status: 'batal', cancelledAt: now, updatedAt: now });
      hist_(inv, u, 'Invoice dibatalkan', note);
      update_('Invoices', inv);
      notifyBill_(b, 'Invoice dibatalkan: ' + inv.no, 'Alasan: ' + note, ['payer', 'approver'], u.id);
    } else throw err_('Aksi tidak dikenal');
    return invOut_(inv);
  });
}

/** payload: {id, files:[{name, mime, data(base64)}], note} — oleh admin keuangan unit penerima. Maks. 3 berkas × 5 MB. */
function hInvoiceProof_(p, ctx) {
  const u = ctx.user;
  const files = (Array.isArray(p.files) ? p.files : []).slice(0, 3);
  if (!files.length) throw err_('Pilih berkas bukti bayar');
  const ok = /^(image\/(png|jpe?g|webp|heic)|application\/pdf)$/;
  const saved = files.map(function (f) {
    if (!ok.test(String(f.mime))) throw err_('Bukti bayar harus berupa foto atau PDF');
    const bytes = Utilities.base64Decode(String(f.data || ''));
    if (bytes.length > 5 * 1024 * 1024) throw err_('Ukuran berkas maksimal 5 MB');
    return { name: str_(f.name, 120) || 'bukti', mime: f.mime, bytes: bytes };
  });
  return withLock_(function () {
    const inv = findBy_('Invoices', 'id', p.id);
    const b = inv && findBy_('Bills', 'id', inv.billId);
    if (!inv || !b || !canSeeBill_(u, b)) throw err_('Invoice tidak ditemukan');
    if (!isPayerAdmin_(u, b)) throw err_('Hanya admin keuangan unit penerima tagihan yang bisa mengunggah bukti bayar', 'FORBIDDEN');
    if (inv.status !== 'terkirim') throw err_(inv.status === 'lunas' ? 'Invoice sudah lunas' : 'Bukti bayar sedang diperiksa penagih');
    const folder = finFolder_('Bukti Bayar');
    const list = saved.map(function (f) {
      const file = folder.createFile(Utilities.newBlob(f.bytes, f.mime, inv.no.replace(/[\\/]/g, '-') + ' - ' + f.name));
      return { id: file.getId(), name: f.name, mime: f.mime };
    });
    const now = Date.now();
    Object.assign(inv, { status: 'verifikasi', proofs: list, proofAt: now, proofByName: u.name, proofNote: str_(p.note, 500), returnNote: '', updatedAt: now });
    hist_(inv, u, 'Bukti bayar diunggah', p.note);
    update_('Invoices', inv);
    notifyBill_(b, 'Bukti bayar masuk: ' + inv.no, u.name + ' mengunggah bukti bayar ' + inv.termLabel + ' ' + rp_(inv.amount) + '. Periksa lalu tandai lunas.', ['owner'], u.id);
    return invOut_(inv);
  });
}

/** payload: {id (invoice), fileId?} → PDF invoice, atau berkas bukti bayar bila fileId diisi. */
function hInvoiceFile_(p, ctx) {
  const inv = findBy_('Invoices', 'id', p.id);
  const b = inv && findBy_('Bills', 'id', inv.billId);
  if (!inv || !b || !canSeeBill_(ctx.user, b)) throw err_('Invoice tidak ditemukan');
  let fid = inv.pdfId, name = inv.no.replace(/[\\/]/g, '-') + '.pdf', mime = 'application/pdf';
  if (p.fileId) {
    const f = parseJson_(inv.proofs, []).find(function (x) { return x.id === p.fileId; });
    if (!f) throw err_('Berkas tidak ditemukan');
    fid = f.id; name = f.name; mime = f.mime;
  } else if (!fid) {
    fid = withLock_(function () { const row = findBy_('Invoices', 'id', inv.id); row.pdfId = makeInvoicePdf_(row, b); update_('Invoices', row); return row.pdfId; });
  }
  const bytes = DriveApp.getFileById(fid).getBlob().getBytes();
  return { name: name, mime: mime, data: Utilities.base64Encode(bytes) };
}
