/**
 * Report.gs — laporan per periode (Januari–Desember): tagihan, invoice, terbayar, piutang & umurnya, ekspor Excel.
 * Cakupan: Superadmin semua unit; Direktur/Admin hanya unitnya (sebagai penagih dan sebagai penerima).
 */
function reportScope_(u, b) { return u.finRole === 'superadmin' || b.ownerId === u.companyId || b.companyId === u.companyId || b.approverId === u.companyId; }

function reportData_(u, year) {
  const yr = String(year || ymd_(Date.now()).slice(0, 4));
  const bills = readAll_('Bills').filter(function (b) { return String(b.periode).slice(0, 4) === yr && b.status !== 'batal' && reportScope_(u, b); });
  const billIds = {}; bills.forEach(function (b) { billIds[b.id] = b; });
  const invs = readAll_('Invoices').filter(function (i) { return billIds[i.billId] && i.status !== 'batal'; });
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const key = monthKey_(Number(yr), m);
    const bs = bills.filter(function (b) { return b.periode === key; });
    const is = invs.filter(function (i) { return billIds[i.billId].periode === key; });
    const sum = function (list, f) { return list.reduce(function (a, x) { return a + num_(f ? f(x) : x.total); }, 0); };
    months.push({
      periode: key, cutoff: cutoffOf_(key), closed: isClosed_(key),
      bills: bs.length, billTotal: sum(bs), approved: sum(bs.filter(function (b) { return b.status === 'disetujui'; })),
      waiting: sum(bs.filter(function (b) { return b.status === 'menunggu' || b.status === 'ditolak'; })),
      invoiced: sum(is, function (i) { return i.amount; }), paid: sum(is.filter(function (i) { return i.status === 'lunas'; }), function (i) { return i.amount; })
    });
  }
  const now = Date.now();
  const aging = { a30: 0, a60: 0, a90: 0, over: 0 };
  invs.filter(function (i) { return i.status !== 'lunas'; }).forEach(function (i) {
    const days = Math.floor((now - num_(i.issuedAt)) / 86400000);
    const k = days <= 30 ? 'a30' : days <= 60 ? 'a60' : days <= 90 ? 'a90' : 'over';
    aging[k] += num_(i.amount);
  });
  const byUnit = {};
  bills.forEach(function (b) {
    const k = b.ownerId + '>' + b.companyId;
    const x = byUnit[k] = byUnit[k] || { ownerId: b.ownerId, companyId: b.companyId, total: 0, paid: 0, count: 0 };
    x.total += num_(b.total); x.count++;
  });
  invs.filter(function (i) { return i.status === 'lunas'; }).forEach(function (i) { const b = billIds[i.billId]; byUnit[b.ownerId + '>' + b.companyId].paid += num_(i.amount); });
  const bySvc = {};
  bills.forEach(function (b) { const x = bySvc[b.serviceName] = bySvc[b.serviceName] || { name: b.serviceName, count: 0, total: 0 }; x.count++; x.total += num_(b.total); });
  return { year: Number(yr), months: months, aging: aging, units: Object.keys(byUnit).map(function (k) { return byUnit[k]; }),
    services: Object.keys(bySvc).map(function (k) { return bySvc[k]; }).sort(function (a, b) { return b.total - a.total; }), bills: bills, invoices: invs };
}

function hReport_(p, ctx) {
  const d = reportData_(ctx.user, p.year);
  delete d.bills; delete d.invoices;
  return d;
}

function xlsx_(fileName, tabs) {
  const tmp = SpreadsheetApp.create('Rekap Keuangan ' + Date.now());
  try {
    tabs.forEach(function (t, i) {
      const sh = i === 0 ? tmp.getSheets()[0] : tmp.insertSheet();
      sh.setName(t.name);
      const w = t.rows[0].length;
      const rows = t.rows.map(function (r) { return r.concat(Array(Math.max(0, w - r.length)).fill('')).slice(0, w); });
      sh.getRange(1, 1, rows.length, w).setValues(rows);
      sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#e8eef6');
      sh.setFrozenRows(1);
      sh.autoResizeColumns(1, w);
    });
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw err_('Ekspor gagal (' + res.getResponseCode() + ')');
    return { name: fileName, data: Utilities.base64Encode(res.getContent()), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  } finally {
    DriveApp.getFileById(tmp.getId()).setTrashed(true);
  }
}

function hExport_(p, ctx) {
  const d = reportData_(ctx.user, p.year);
  const cn = function (id) { const c = company_(id); return c ? c.name : id; };
  const st = { menunggu: 'Menunggu persetujuan', disetujui: 'Disetujui', ditolak: 'Ditolak', terkirim: 'Terkirim', verifikasi: 'Bukti diperiksa', lunas: 'Lunas' };
  const bills = [['Periode', 'No. tagihan', 'Kode pengajuan', 'Layanan', 'Klien', 'Unit penagih', 'Unit penerima', 'Nilai (DPP)', 'PPN', 'PPh (perkiraan)', 'Total', 'Status', 'Disetujui oleh', 'Dibuat']]
    .concat(d.bills.map(function (b) { return [periodLabel_(b.periode), b.no, b.reqCode, b.serviceName, b.clientName, cn(b.ownerId), cn(b.companyId), num_(b.amount), num_(b.ppn), num_(b.pph), num_(b.total), st[b.status] || b.status, b.approvedByName || '', fmtDate_(b.createdAt, 'dd/MM/yyyy')]; }));
  const bmap = {}; d.bills.forEach(function (b) { bmap[b.id] = b; });
  const invs = [['Periode', 'No. invoice', 'No. tagihan', 'Termin', 'Unit penagih', 'Unit penerima', 'Jumlah', 'Status', 'Tanggal', 'Jatuh tempo', 'Lunas']]
    .concat(d.invoices.map(function (i) { return [periodLabel_(i.periode), i.no, bmap[i.billId].no, i.termLabel, cn(i.ownerId), cn(i.companyId), num_(i.amount), st[i.status] || i.status, fmtDate_(i.issuedAt, 'dd/MM/yyyy'), String(i.dueDate || ''), i.paidAt ? fmtDate_(i.paidAt, 'dd/MM/yyyy') : '']; }));
  const sum = [['Periode', 'Cut off', 'Jumlah tagihan', 'Total tagihan', 'Disetujui', 'Menunggu/ditolak', 'Diinvoice', 'Terbayar', 'Piutang']]
    .concat(d.months.map(function (m) { return [periodLabel_(m.periode), m.cutoff || '-', m.bills, m.billTotal, m.approved, m.waiting, m.invoiced, m.paid, m.invoiced - m.paid]; }));
  const info = [['Laporan Keuangan PSCorp'], ['Tahun kerja', String(d.year)], ['Dibuat', fmtDate_(Date.now(), 'dd MMMM yyyy HH:mm')], ['Oleh', ctx.user.name],
    ['Cakupan', ctx.user.finRole === 'superadmin' ? 'Semua unit' : cn(ctx.user.companyId) + ' (sebagai penagih dan penerima)']];
  return xlsx_('Keuangan PSCorp ' + d.year + '.xlsx', [{ name: 'Ringkasan', rows: sum }, { name: 'Tagihan', rows: bills }, { name: 'Invoice', rows: invs }, { name: 'Info', rows: info }]);
}
