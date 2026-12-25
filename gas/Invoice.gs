/**
 * Invoice.gs — PDF invoice dengan kop surat universal (diatur Superadmin), kolom tanda tangan & stempel.
 * CONTOH SEMENTARA: tata letak akan disesuaikan dengan master format invoice perusahaan.
 */
function rp_(n) {
  const s = String(Math.round(Math.abs(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (Number(n) < 0 ? '-' : '') + 'Rp ' + s;
}

function terbilang_(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  const s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const t = function (x) {
    if (x < 12) return s[x];
    if (x < 20) return t(x - 10) + ' belas';
    if (x < 100) return t(Math.floor(x / 10)) + ' puluh ' + t(x % 10);
    if (x < 200) return 'seratus ' + t(x - 100);
    if (x < 1000) return t(Math.floor(x / 100)) + ' ratus ' + t(x % 100);
    if (x < 2000) return 'seribu ' + t(x - 1000);
    if (x < 1e6) return t(Math.floor(x / 1000)) + ' ribu ' + t(x % 1000);
    if (x < 1e9) return t(Math.floor(x / 1e6)) + ' juta ' + t(x % 1e6);
    if (x < 1e12) return t(Math.floor(x / 1e9)) + ' miliar ' + t(x % 1e9);
    return t(Math.floor(x / 1e12)) + ' triliun ' + t(x % 1e12);
  };
  const r = (n === 0 ? 'nol' : t(n)).replace(/\s+/g, ' ').trim();
  return r.charAt(0).toUpperCase() + r.slice(1) + ' rupiah';
}

function invoiceHtml_(inv, b) {
  const set = getSettings_();
  const own = company_(b.ownerId) || {}, pay = company_(b.companyId) || {};
  const d = function (ms) { return fmtDate_(ms, 'd MMMM yyyy'); };
  const dueMs = inv.dueDate ? Date.parse(inv.dueDate + 'T12:00:00+07:00') : 0;
  const terms = parseJson_(b.terms, []);
  const row = function (k, v, bold) { return '<tr><td style="padding:5px 8px;color:#445">' + k + '</td><td style="padding:5px 8px;text-align:right;' + (bold ? 'font-weight:bold' : '') + '">' + v + '</td></tr>'; };
  const logo = set.kopLogo && /^data:image\//.test(set.kopLogo) ? '<img src="' + set.kopLogo + '" style="height:58px;max-width:140px;object-fit:contain">' : '';
  return '<html><head><meta charset="utf-8"><style>body{font-family:Arial,Helvetica,sans-serif;font-size:11.5pt;color:#1d2433;margin:28px 34px}' +
    'table{border-collapse:collapse;width:100%}.box{border:1px solid #cfd8e6;border-radius:6px;padding:10px 12px}.mut{color:#667}</style></head><body>' +
    // kop surat universal
    '<table><tr><td style="width:150px;vertical-align:middle">' + logo + '</td><td style="vertical-align:middle">' +
    '<div style="font-size:17pt;font-weight:bold;color:#1e3a6e">' + esc_(set.kopName) + '</div>' +
    '<div class="mut" style="font-size:10pt">' + esc_(set.kopAddress) + '</div>' +
    '<div class="mut" style="font-size:10pt">' + [set.kopPhone && 'Telp. ' + esc_(set.kopPhone), set.kopEmail && esc_(set.kopEmail)].filter(String).join(' · ') + '</div></td></tr></table>' +
    '<hr style="border:0;border-top:2.5px solid #1e3a6e;margin:10px 0 2px"><hr style="border:0;border-top:1px solid #1e3a6e;margin:0 0 16px">' +
    '<div style="text-align:center;font-size:16pt;font-weight:bold;letter-spacing:2px">INVOICE</div>' +
    '<div style="text-align:center" class="mut">No. ' + esc_(inv.no) + '</div><br>' +
    '<table><tr><td style="width:50%;vertical-align:top;padding-right:8px"><div class="box"><div class="mut" style="font-size:9.5pt">Kepada</div>' +
    '<b>' + esc_(pay.name || '-') + '</b><div class="mut" style="font-size:10pt">' + esc_(pay.address || '') + '</div></div></td>' +
    '<td style="width:50%;vertical-align:top;padding-left:8px"><div class="box"><table style="font-size:10.5pt">' +
    '<tr><td class="mut">Tanggal</td><td style="text-align:right">' + d(inv.issuedAt) + '</td></tr>' +
    '<tr><td class="mut">Jatuh tempo</td><td style="text-align:right">' + (dueMs ? d(dueMs) : '-') + '</td></tr>' +
    '<tr><td class="mut">Periode</td><td style="text-align:right">' + periodLabel_(inv.periode) + '</td></tr>' +
    '<tr><td class="mut">No. tagihan</td><td style="text-align:right">' + esc_(b.no) + '</td></tr></table></div></td></tr></table><br>' +
    '<table style="border:1px solid #cfd8e6"><tr style="background:#eef3fa"><th style="padding:7px 8px;text-align:left">Uraian</th><th style="padding:7px 8px;text-align:right;width:30%">Jumlah</th></tr>' +
    '<tr><td style="padding:8px">' + esc_(b.serviceName) + '<div class="mut" style="font-size:10pt">Pengajuan ' + esc_(b.reqCode) + (b.clientName ? ' · Klien: ' + esc_(b.clientName) : '') +
    '<br>Unit penagih: ' + esc_(own.name || '-') + '</div></td><td style="padding:8px;text-align:right">' + rp_(b.amount) + '</td></tr></table>' +
    '<table style="margin-top:6px"><tr><td style="width:45%"></td><td><table>' +
    row('Nilai layanan (DPP)', rp_(b.amount)) +
    (isTrue_(b.ppnOn) ? row('PPN ' + num_(b.ppnRate) + '%', rp_(b.ppn)) : '') +
    row('Total tagihan', rp_(b.total), true) +
    (terms.length > 1 ? terms.map(function (t) { return row(esc_(t.label) + (t.mode === 'pct' ? ' (' + t.value + '%)' : ''), rp_(t.amount)); }).join('') : '') +
    '<tr><td colspan="2" style="border-top:2px solid #1e3a6e"></td></tr>' +
    row('<b>Ditagihkan pada invoice ini (' + esc_(inv.termLabel) + ')</b>', rp_(inv.amount), true) +
    (isTrue_(b.pphOn) ? '<tr><td colspan="2" class="mut" style="padding:3px 8px;font-size:9.5pt">PPh ' + num_(b.pphRate) + '% (perkiraan ' + rp_(b.pph) + ') dipotong oleh pembayar sesuai ketentuan, di luar aplikasi.</td></tr>' : '') +
    '</table></td></tr></table>' +
    '<div class="box" style="margin-top:10px;font-size:10.5pt"><span class="mut">Terbilang:</span> <i>' + terbilang_(inv.amount) + '</i></div>' +
    (b.note ? '<div style="margin-top:8px;font-size:10pt"><span class="mut">Catatan:</span> ' + esc_(b.note) + '</div>' : '') +
    '<div class="mut" style="margin-top:8px;font-size:9.5pt">' + esc_(set.footNote) + '</div>' +
    // kolom tanda tangan & stempel
    '<table style="margin-top:28px;text-align:center;font-size:10.5pt"><tr>' +
    '<td style="width:50%;vertical-align:top">Diterima oleh,<br>' + esc_(pay.name || '') +
    '<div style="height:86px;margin:8px 34px;border:1px dashed #b8c3d6;border-radius:6px;color:#aab;font-size:9pt;line-height:86px">Tanda tangan &amp; stempel</div>' +
    '(.................................................)</td>' +
    '<td style="width:50%;vertical-align:top">' + esc_(set.signTitle) + '<br>' + esc_(own.name || '') +
    '<div style="height:86px;margin:8px 34px;border:1px dashed #b8c3d6;border-radius:6px;color:#aab;font-size:9pt;line-height:86px">Tanda tangan &amp; stempel</div>' +
    '(.................................................)</td></tr></table>' +
    '</body></html>';
}

function makeInvoicePdf_(inv, b) {
  const blob = HtmlService.createHtmlOutput(invoiceHtml_(inv, b)).getAs('application/pdf').setName(String(inv.no).replace(/[\\/]/g, '-') + '.pdf');
  return finFolder_('Invoice').createFile(blob).getId();
}

/** Pratinjau invoice contoh untuk Superadmin di Pengaturan (tanpa menyimpan). */
function hInvoicePreview_(p, ctx) {
  const own = readAll_('PsCompanies').find(function (c) { return c.type === 'kerja'; }) || { id: '' };
  const pay = readAll_('PsCompanies').find(function (c) { return c.type === 'usaha'; }) || { id: '' };
  const c = calcBill_({ amount: 15000000, ppnOn: true, pphOn: true, terms: [{ key: 'dp', mode: 'pct', value: 30 }] });
  const b = Object.assign({ no: 'TG/CONTOH/001', reqCode: 'PS-CONTOH', serviceName: 'Layanan Contoh', clientName: 'PT Klien Contoh', ownerId: own.id, companyId: pay.id, note: '' }, c, { terms: c.terms });
  const inv = { no: 'INV/CONTOH/001', issuedAt: Date.now(), dueDate: addDays_(ymd_(Date.now()), 14), periode: periodOf_(Date.now()), termLabel: 'DP', amount: c.terms[0].amount };
  const pdf = HtmlService.createHtmlOutput(invoiceHtml_(inv, b)).getAs('application/pdf');
  return { name: 'Contoh invoice.pdf', mime: 'application/pdf', data: Utilities.base64Encode(pdf.getBytes()) };
}
