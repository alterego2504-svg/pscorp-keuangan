/* Keuangan PSCorp — Invoice & pembayaran (FASE 2). */
'use strict';

function invRow(i) {
  var b = billById(i.billId) || {};
  var side = role() === 'superadmin' ? compName(i.ownerId) + ' → ' + compName(i.companyId) : i.ownerId === myUnit() ? 'Dikirim ke ' + compName(i.companyId) : 'Dari ' + compName(i.ownerId);
  var late = i.status === 'terkirim' && i.dueDate && i.dueDate < isoDate();
  return '<div class="bill" data-inv="' + esc(i.id) + '"><div class="m"><div class="side">' + esc(side) + '</div><div class="t">' + esc(i.no) + ' · ' + esc(i.termLabel) + '</div>' +
    '<div class="s">' + esc(b.serviceName || '') + ' · ' + esc(b.no || '') + '</div><div class="s"' + (late ? ' style="color:var(--err)"' : '') + '>Jatuh tempo ' + fmtIso(i.dueDate) + (late ? ' · lewat' : '') + '</div></div>' +
    '<div class="r"><b class="money">' + rp(i.amount) + '</b>' + chip(INV_ST, i.status) + '</div></div>';
}

var PageInvoices = {
  keep: true,
  render: function (v, params) {
    var st = v._st = v._st || { tab: params[0] || 'all', side: 'all', q: '' };
    var tabs = [['all', 'Semua'], ['terkirim', 'Belum dibayar'], ['verifikasi', 'Bukti diperiksa'], ['lunas', 'Lunas']];
    var q = st.q.toLowerCase(), u = myUnit();
    var list = DB.invoices.filter(function (i) {
      var b = billById(i.billId) || {};
      return i.status !== 'batal' && (st.tab === 'all' || i.status === st.tab) && (st.side === 'all' || (st.side === 'out' ? i.ownerId === u : i.ownerId !== u)) &&
        (!q || (i.no + ' ' + (b.no || '') + ' ' + (b.serviceName || '') + ' ' + compName(i.ownerId) + ' ' + compName(i.companyId)).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var due = list.filter(function (i) { return i.status !== 'lunas'; }).reduce(function (a, i) { return a + i.amount; }, 0);
    v.innerHTML = '<div class="head"><h2>Invoice</h2><span class="muted">' + list.length + ' · belum lunas ' + rp(due) + '</span></div>' +
      '<div class="search mb">' + ic('search') + '<input id="q" type="search" placeholder="Cari nomor invoice/tagihan, layanan, unit" value="' + esc(st.q) + '"></div>' +
      (role() !== 'superadmin' ? '<div class="chips">' + [['all', 'Semua sisi'], ['out', 'Dikirim'], ['in', 'Diterima']].map(function (t) { return '<button class="chip' + (st.side === t[0] ? ' on' : '') + '" data-side="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' : '') +
      '<div class="chips">' + tabs.map(function (t) { return '<button class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card">' + (list.length ? list.map(invRow).join('') : emptyHtml('sheet', 'Tidak ada invoice')) + '</div>';
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageInvoices.render(v, params); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-tab],[data-side],[data-inv]'); if (!t) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; PageInvoices.render(v, params); }
      else if (t.dataset.side) { st.side = t.dataset.side; PageInvoices.render(v, params); }
      else Router.go('invoice/' + t.dataset.inv);
    };
  }
};

function readFileB64(file) {
  return new Promise(function (res, rej) {
    var r = new FileReader();
    r.onload = function () { res({ name: file.name, mime: file.type || 'application/octet-stream', data: String(r.result).split(',')[1] || '' }); };
    r.onerror = function () { rej(new Error('Berkas tidak bisa dibaca')); };
    r.readAsDataURL(file);
  });
}

function proofDlg(inv, btn) {
  var files = [], note = '';
  var list = el('div', { class: 'xs muted', style: 'margin-top:8px' }, 'Belum ada berkas dipilih');
  var input = el('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, onchange: function (e) {
    files = Array.prototype.slice.call(e.target.files || []).slice(0, 3);
    var big = files.find(function (f) { return f.size > 5 * 1024 * 1024; });
    if (big) { toast(big.name + ' lebih dari 5 MB', 'err'); files = []; input.value = ''; }
    list.textContent = files.length ? files.map(function (f) { return f.name + ' (' + fmtSize(f.size) + ')'; }).join(', ') : 'Belum ada berkas dipilih';
  } });
  modal({ title: 'Unggah bukti bayar', body: el('div', null,
    el('div', { class: 'note mb' }, inv.no + ' · ' + inv.termLabel + ' · ' + rp(inv.amount)),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Bukti bayar (foto/PDF, maks. 3 berkas × 5 MB)', el('span', { class: 'req' }, ' *')), input, list),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan (opsional)'), el('textarea', { placeholder: 'Mis. transfer dari rekening …, tanggal …', oninput: function (e) { note = e.target.value; } }))),
    actions: [{ label: 'Batal' }, { label: 'Kirim bukti', cls: 'primary', onClick: function (close, ev) {
      if (!files.length) return toast('Pilih berkas bukti bayar', 'err');
      var b2 = ev.currentTarget; busy(b2, true);
      Promise.all(files.map(readFileB64)).then(function (arr) {
        return act(btn, 'invoice.proof', { id: inv.id, files: arr, note: note }, 'Bukti bayar terkirim ke penagih');
      }).then(function () { close(); }).catch(function (e) { busy(b2, false); if (!e.code) toast(e.message, 'err'); });
    } }] });
}

var PageInvoice = {
  render: function (v, params) {
    var i = invById(params[0]);
    if (!i) { v.innerHTML = emptyHtml('alert', 'Invoice tidak ditemukan'); return; }
    var b = billById(i.billId) || {};
    var owner = role() === 'admin' && i.ownerId === myUnit();
    var payer = role() === 'admin' && i.ownerId !== myUnit() && (i.companyId === myUnit() || i.approverId === myUnit());
    var acts = [];
    if (payer && i.status === 'terkirim') acts.push('<button class="btn primary" data-a="proof" type="button">' + ic('upload', 'sm') + ' Unggah bukti bayar</button>');
    if (owner && i.status === 'verifikasi') acts.push('<button class="btn danger" data-a="return" type="button">Kembalikan bukti</button><button class="btn primary" data-a="paid" type="button">Tandai lunas</button>');
    if (owner && i.status === 'terkirim' && !i.proofs.length) acts.push('<button class="btn danger" data-a="cancel" type="button">Batalkan invoice</button>');
    var late = i.status === 'terkirim' && i.dueDate && i.dueDate < isoDate();
    v.innerHTML = '<div class="head"><button class="iconbtn" type="button" data-back="1">' + ic('left') + '</button><h2>' + esc(i.no) + '</h2>' + chip(INV_ST, i.status) + '</div>' +
      (i.returnNote && i.status === 'terkirim' ? '<div class="note err mb"><b>Bukti bayar dikembalikan:</b> ' + esc(i.returnNote) + '</div>' : '') +
      (late ? '<div class="note warn mb">Invoice ini sudah melewati jatuh tempo ' + fmtIso(i.dueDate) + '.</div>' : '') +
      '<div class="card"><div class="between"><div><div class="side">' + esc(i.termLabel) + '</div><div class="b money" style="font-size:24px">' + rp(i.amount) + '</div></div>' +
      '<button class="btn" data-a="pdf" type="button">' + ic('download', 'sm') + ' Unduh PDF</button></div>' +
      '<dl class="kv mt"><dt>No. tagihan</dt><dd><a href="#/bill/' + esc(b.id) + '">' + esc(b.no || '-') + '</a></dd><dt>Layanan</dt><dd>' + esc(b.serviceName || '-') + '</dd>' +
      '<dt>Unit penagih</dt><dd>' + esc(compName(i.ownerId)) + '</dd><dt>Unit penerima</dt><dd>' + esc(compName(i.companyId)) + '</dd>' +
      '<dt>Tanggal</dt><dd>' + fmtDate(i.issuedAt) + ' · ' + esc(i.issuedByName) + '</dd><dt>Jatuh tempo</dt><dd>' + fmtIso(i.dueDate) + '</dd><dt>Periode</dt><dd>' + periodLabel(i.periode) + '</dd>' +
      (i.paidAt ? '<dt>Lunas</dt><dd>' + fmtDate(i.paidAt) + ' · ' + esc(i.paidByName) + (i.payNote ? ' · ' + esc(i.payNote) : '') + '</dd>' : '') + '</dl></div>' +
      '<div class="card mt"><h3 style="margin:0 0 6px">Bukti bayar</h3>' + (i.proofs.length ? i.proofs.map(function (f) {
        return '<div class="prow"><div class="ic">' + ic(/pdf/.test(f.mime) ? 'file' : 'camera') + '</div><div class="m"><b>' + esc(f.name) + '</b><div class="xs muted">' + esc(i.proofByName) + ' · ' + fmtDate(i.proofAt, true) + (i.proofNote ? ' · ' + esc(i.proofNote) : '') + '</div></div>' +
          '<button class="btn sm" data-file="' + esc(f.id) + '" type="button">Buka</button></div>';
      }).join('') : '<p class="muted" style="margin:0">' + (payer ? 'Setelah membayar, unggah bukti transfer di sini.' : 'Belum ada bukti bayar dari penerima tagihan.') + '</p>') + '</div>' +
      (acts.length ? '<div class="card mt"><div class="row" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">' + acts.join('') + '</div></div>' : '') +
      '<div class="card mt"><h3 style="margin:0 0 6px">Riwayat</h3>' + histHtml(i.history) + '</div>';
    v.onclick = function (e) {
      var t = e.target.closest('[data-a],[data-file],[data-back]'); if (!t) return;
      if (t.dataset.back) return history.back();
      if (t.dataset.file) { busy(t, true); return API.call('invoice.file', { id: i.id, fileId: t.dataset.file }).then(openFile).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(t, false); }); }
      var a = t.dataset.a;
      if (a === 'pdf') { busy(t, true); return API.call('invoice.file', { id: i.id }).then(openFile).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(t, false); }); }
      if (a === 'proof') return proofDlg(i, t);
      if (a === 'paid') return formDlg('Tandai lunas', [{ type: 'note', text: 'Pastikan dana ' + rp(i.amount) + ' sudah diterima sesuai bukti bayar.' }, { key: 'note', label: 'Catatan (opsional)', type: 'textarea' }], 'Tandai lunas')
        .then(function (r) { if (r) act(t, 'invoice.act', { id: i.id, act: 'paid', note: r.note }, 'Invoice ditandai lunas').catch(function () {}); });
      if (a === 'return') return formDlg('Kembalikan bukti bayar', [{ key: 'note', label: 'Alasan', type: 'textarea', required: true, placeholder: 'Mis. nominal tidak sesuai' }], 'Kembalikan')
        .then(function (r) { if (r) act(t, 'invoice.act', { id: i.id, act: 'return', note: r.note }, 'Bukti dikembalikan ke penerima').catch(function () {}); });
      if (a === 'cancel') return formDlg('Batalkan invoice', [{ key: 'note', label: 'Alasan pembatalan', type: 'textarea', required: true }], 'Batalkan invoice')
        .then(function (r) { if (r) act(t, 'invoice.act', { id: i.id, act: 'cancel', note: r.note }, 'Invoice dibatalkan').catch(function () {}); });
    };
  }
};
