/* Keuangan PSCorp — Beranda, Siap ditagih, Tagihan (FASE 1). */
'use strict';

function myUnit() { return DB.me ? DB.me.companyId : ''; }
function sideLabel(b) { return role() === 'superadmin' ? compName(b.ownerId) + ' → ' + compName(b.companyId) : b.ownerId === myUnit() ? 'Dikirim ke ' + compName(b.companyId) : 'Dari ' + compName(b.ownerId); }
function isOwner(b) { return role() === 'admin' && b.ownerId === myUnit(); }
function isPayerAdmin(b) { return role() === 'admin' && b.ownerId !== myUnit() && (b.companyId === myUnit() || b.approverId === myUnit()); }
function isApprover(b) { return role() === 'direktur' && b.approverId === myUnit(); }
function readyReqs() { return DB.reqs.filter(function (r) { return !r.billId && (role() === 'superadmin' || r.ownerId === myUnit()) && r.status !== 'Hold' && r.status !== 'Tidak Aktif' && r.status !== 'Dibatalkan'; }); }

function billRow(b) {
  var pay = billPay(b);
  var st = pay.lunas ? '<span class="kst kst-ok">Lunas</span>' : chip(BILL_ST, b.status);
  return '<div class="bill" data-bill="' + esc(b.id) + '"><div class="m"><div class="side">' + esc(sideLabel(b)) + '</div><div class="t">' + esc(b.serviceName) + '</div>' +
    '<div class="s">' + esc(b.no) + ' · ' + esc(b.reqCode) + (b.clientName ? ' · ' + esc(b.clientName) : '') + ' · ' + periodLabel(b.periode) + '</div>' +
    (b.reqFlag ? '<div class="s" style="color:var(--err)">' + ic('alert', 'sm') + ' Pengajuan ' + (b.reqFlag === 'hold' ? 'sedang Hold' : 'dibatalkan') + ' di PSCorp</div>' : '') +
    '</div><div class="r"><b class="money">' + rp(b.total) + '</b>' + st + (b.status === 'disetujui' && !pay.lunas && pay.paid ? '<span class="xs muted">Terbayar ' + rp(pay.paid) + '</span>' : '') + '</div></div>';
}

/* ---------------- Beranda ---------------- */
var PageHome = {
  keep: true,
  render: function (v) {
    var u = DB.me || {}, r = role(), mine = function (b) { return r === 'superadmin' || [b.ownerId, b.companyId, b.approverId].indexOf(u.companyId) >= 0; };
    var bills = DB.bills.filter(mine), invs = DB.invoices;
    var out = invs.filter(function (i) { return i.status !== 'lunas' && i.status !== 'batal'; });
    var kpis = [];
    if (r === 'admin') {
      kpis.push(['Siap ditagih', readyReqs().length, 'ready', true]);
      kpis.push(['Menunggu persetujuan', bills.filter(function (b) { return b.status === 'menunggu'; }).length, 'bills/menunggu']);
      kpis.push(['Piutang (dikirim)', rp(out.filter(function (i) { return i.ownerId === u.companyId; }).reduce(function (a, i) { return a + i.amount; }, 0)), 'invoices/terkirim']);
      kpis.push(['Tagihan harus dibayar', rp(out.filter(function (i) { return i.ownerId !== u.companyId; }).reduce(function (a, i) { return a + i.amount; }, 0)), 'invoices/terkirim']);
    } else if (r === 'direktur') {
      kpis.push(['Perlu persetujuan', bills.filter(function (b) { return b.approverId === u.companyId && b.status === 'menunggu'; }).length, 'bills/menunggu', true]);
      kpis.push(['Tagihan diterima', bills.filter(function (b) { return b.ownerId !== u.companyId; }).length, 'bills']);
      kpis.push(['Tagihan dikirim', bills.filter(function (b) { return b.ownerId === u.companyId; }).length, 'bills']);
      kpis.push(['Belum dibayar', rp(out.reduce(function (a, i) { return a + i.amount; }, 0)), 'invoices/terkirim']);
    } else {
      kpis.push(['Periode berjalan', periodLabel(DB.currentPeriod), 'periods', true]);
      kpis.push(['Siap ditagih (semua unit)', readyReqs().length, 'ready']);
      kpis.push(['Menunggu persetujuan', bills.filter(function (b) { return b.status === 'menunggu'; }).length, 'bills/menunggu']);
      kpis.push(['Piutang semua unit', rp(out.reduce(function (a, i) { return a + i.amount; }, 0)), 'invoices/terkirim']);
    }
    var cut = DB.periods.find(function (p) { return p.id === DB.currentPeriod; });
    v.innerHTML = '<div class="kpi">' + kpis.map(function (k) { return '<div class="k' + (k[3] ? ' hl' : '') + '" data-go="' + k[2] + '"><small>' + esc(k[0]) + '</small><b class="money">' + esc(String(k[1])) + '</b></div>'; }).join('') + '</div>' +
      '<div class="note mt">' + ic('calendar', 'sm') + ' Periode berjalan <b>' + periodLabel(DB.currentPeriod) + '</b> · ' + (cut && cut.cutoff ? 'cut off ' + fmtIso(cut.cutoff) : 'cut off belum ditentukan Superadmin') + '</div>' +
      '<div class="card mt"><div class="between mb"><h2 style="margin:0">MyTask</h2><span class="muted">' + DB.tasks.length + '</span></div>' +
      (DB.tasks.length ? '<div class="list">' + DB.tasks.map(function (t) {
        return '<div class="li" data-go="' + esc(t.link) + '"><div class="ic">' + ic(t.type === 'approve' ? 'check' : t.type === 'bayar' ? 'upload' : t.type === 'verif' ? 'eye' : t.type === 'cutoff' ? 'calendar' : t.type === 'ps' ? 'alert' : 'file') + '</div>' +
          '<div style="flex:1;min-width:0"><div class="t">' + esc(t.title) + '</div><div class="s">' + esc(t.sub || '') + '</div></div>' + ic('right') + '</div>';
      }).join('') + '</div>' : emptyHtml('task', 'Tidak ada yang menunggu tindakan Anda')) + '</div>' +
      '<div class="card mt"><div class="between mb"><h2 style="margin:0">Tagihan terbaru</h2><a href="#/bills" class="linkbtn xs">Lihat semua</a></div>' +
      (bills.length ? bills.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, 5).map(billRow).join('') : emptyHtml('file', 'Belum ada tagihan')) + '</div>';
    v.onclick = function (e) { var t = e.target.closest('[data-go],[data-bill]'); if (!t) return; Router.go(t.dataset.go || 'bill/' + t.dataset.bill); };
  }
};

/* ---------------- Siap ditagih ---------------- */
var PageReady = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { q: '' };
    var q = st.q.toLowerCase();
    var hold = DB.reqs.filter(function (r) { return !r.billId && r.status === 'Hold' && (role() === 'superadmin' || r.ownerId === myUnit()); });
    var list = readyReqs().filter(function (r) { return !q || (r.code + ' ' + r.serviceName + ' ' + r.clientName + ' ' + compName(r.companyId)).toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return (b.finishedAt || b.startedAt) - (a.finishedAt || a.startedAt); });
    v.innerHTML = '<div class="head"><h2>Siap ditagih</h2><span class="muted">' + list.length + ' pengajuan</span></div>' +
      '<div class="search mb">' + ic('search') + '<input id="q" type="search" placeholder="Cari kode, layanan, klien, unit" value="' + esc(st.q) + '"></div>' +
      '<div class="note mb">Pengajuan berstatus <b>Proses</b> atau <b>Selesai</b> di PSCorp yang belum punya tagihan. Data diperbarui dari PSCorp tiap 30 menit.</div>' +
      '<div class="card">' + (list.length ? list.map(function (r) {
        return '<div class="bill" data-req="' + esc(r.id) + '"><div class="m"><div class="side">' + esc(compName(r.companyId)) + (r.approverId !== r.companyId ? ' (penyetuju ' + esc(compName(r.approverId)) + ')' : '') + '</div>' +
          '<div class="t">' + esc(r.serviceName) + '</div><div class="s">' + esc(r.code) + ' · ' + esc(r.clientName || '-') + ' · ' + esc(r.createdByName || '') + '</div></div>' +
          '<div class="r"><span class="kst ' + (r.status === 'Selesai' ? 'kst-ok' : 'kst-info') + '">' + esc(r.status) + '</span>' +
          (role() === 'admin' ? '<button class="btn primary sm" data-new="' + esc(r.id) + '" type="button">Buat tagihan</button>' : '') + '</div></div>';
      }).join('') : emptyHtml('check', 'Semua pengajuan sudah ditagih')) + '</div>' +
      (hold.length ? '<div class="card mt"><h3 style="margin:0 0 6px">Sedang Hold (belum bisa ditagih)</h3>' + hold.map(function (r) {
        return '<div class="bill"><div class="m"><div class="t">' + esc(r.serviceName) + '</div><div class="s">' + esc(r.code) + ' · ' + esc(compName(r.companyId)) + '</div></div><div class="r"><span class="kst kst-wait">Hold</span></div></div>';
      }).join('') + '</div>' : '');
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageReady.render(v); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    v.onclick = function (e) { var t = e.target.closest('[data-new]'); if (t) Router.go('bill/new/' + t.dataset.new); };
  }
};

/* ---------------- Daftar tagihan ---------------- */
var PageBills = {
  keep: true,
  render: function (v, params) {
    var st = v._st = v._st || { tab: params[0] || 'all', side: 'all', q: '' };
    var tabs = [['all', 'Semua'], ['menunggu', 'Menunggu'], ['ditolak', 'Ditolak'], ['disetujui', 'Disetujui'], ['lunas', 'Lunas'], ['batal', 'Dibatalkan']];
    var q = st.q.toLowerCase(), u = myUnit();
    var list = DB.bills.filter(function (b) {
      var pay = billPay(b);
      var okTab = st.tab === 'all' ? b.status !== 'batal' : st.tab === 'lunas' ? pay.lunas : st.tab === 'disetujui' ? b.status === 'disetujui' && !pay.lunas : b.status === st.tab;
      var okSide = st.side === 'all' || (st.side === 'out' ? b.ownerId === u : b.ownerId !== u);
      return okTab && okSide && (!q || (b.no + ' ' + b.reqCode + ' ' + b.serviceName + ' ' + b.clientName + ' ' + compName(b.ownerId) + ' ' + compName(b.companyId)).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    v.innerHTML = '<div class="head"><h2>Tagihan</h2><span class="muted">' + list.length + '</span></div>' +
      '<div class="search mb">' + ic('search') + '<input id="q" type="search" placeholder="Cari nomor, layanan, klien, unit" value="' + esc(st.q) + '"></div>' +
      (role() !== 'superadmin' ? '<div class="chips">' + [['all', 'Semua sisi'], ['out', 'Dikirim'], ['in', 'Diterima']].map(function (t) { return '<button class="chip' + (st.side === t[0] ? ' on' : '') + '" data-side="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' : '') +
      '<div class="chips">' + tabs.map(function (t) { return '<button class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card">' + (list.length ? list.map(billRow).join('') : emptyHtml('file', 'Tidak ada tagihan')) + '</div>';
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageBills.render(v, params); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-tab],[data-side],[data-bill]'); if (!t) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; PageBills.render(v, params); }
      else if (t.dataset.side) { st.side = t.dataset.side; PageBills.render(v, params); }
      else Router.go('bill/' + t.dataset.bill);
    };
  }
};

/* ---------------- Formulir tagihan (baru / revisi) ---------------- */
function calcLocal(f) {
  var amount = Math.round(Number(f.amount) || 0);
  var ppn = f.ppnOn ? Math.round(amount * (Number(f.ppnRate) || 0) / 100) : 0, pph = f.pphOn ? Math.round(amount * (Number(f.pphRate) || 0) / 100) : 0;
  var total = amount + ppn, used = 0, terms = [], err = '';
  ['dp', 't2'].forEach(function (k) {
    var t = f.terms[k]; if (!t.on) return;
    var val = Number(t.value) || 0, amt = t.mode === 'pct' ? Math.round(total * val / 100) : Math.round(val);
    if (!(val > 0)) err = 'Isi nilai ' + (k === 'dp' ? 'DP' : 'Termin 2');
    if (t.mode === 'pct' && val >= 100) err = 'Persentase termin harus di bawah 100%';
    terms.push({ key: k, label: k === 'dp' ? 'DP' : 'Termin 2', amount: amt, mode: t.mode, value: val }); used += amt;
  });
  if (amount > 0 && used >= total) err = 'DP + Termin 2 harus lebih kecil dari total, agar ada Pelunasan';
  terms.push({ key: 'lunas', label: 'Pelunasan', amount: total - used });
  return { amount: amount, ppn: ppn, pph: pph, total: total, terms: terms, err: amount > 0 ? err : 'Isi nilai tagihan' };
}
function moneyInput(val, oninput) {
  var inp = el('input', { inputmode: 'numeric', placeholder: '0', value: val ? String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '' });
  inp.addEventListener('input', function () {
    var n = inp.value.replace(/\D/g, ''); inp.value = n ? n.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''; oninput(Number(n) || 0);
  });
  return inp;
}

var PageBillForm = {
  render: function (v, params) {
    var editId = params[0] === 'edit' ? params[1] : '', reqId = params[0] === 'new' ? params[1] : '';
    var b = editId ? billById(editId) : null, r = reqById(reqId) || (b && reqById(b.requestId));
    if ((editId && !b) || (!editId && !r)) { v.innerHTML = emptyHtml('alert', 'Data tidak ditemukan. Tarik untuk sinkron ulang.'); return; }
    var cfg = DB.cfg || {};
    var t0 = function (k) { var t = b && b.terms.find(function (x) { return x.key === k; }); return { on: !!t, mode: t ? t.mode : 'pct', value: t ? t.value : '' }; };
    var f = { amount: b ? b.amount : 0, ppnOn: b ? b.ppnOn : false, ppnRate: b && b.ppnOn ? b.ppnRate : cfg.ppnRate, pphOn: b ? b.pphOn : false, pphRate: b && b.pphOn ? b.pphRate : cfg.pphRate,
      terms: { dp: t0('dp'), t2: t0('t2') }, note: b ? b.note : '' };
    var info = b || r;
    var sum = el('div', { class: 'sumbox' });
    var paint = function () {
      var c = calcLocal(f);
      sum.innerHTML = '<div class="row2"><span>Nilai layanan (DPP)</span><b class="money">' + rp(c.amount) + '</b></div>' +
        (f.ppnOn ? '<div class="row2"><span>PPN ' + esc(f.ppnRate) + '%</span><b class="money">' + rp(c.ppn) + '</b></div>' : '') +
        '<div class="row2 tot"><span>Total tagihan</span><b class="money">' + rp(c.total) + '</b></div>' +
        c.terms.map(function (t) { return '<div class="row2 sub"><span>' + t.label + (t.mode === 'pct' ? ' (' + t.value + '%)' : '') + '</span><span class="money">' + rp(t.amount) + '</span></div>'; }).join('') +
        (f.pphOn ? '<div class="row2 sub"><span>PPh ' + esc(f.pphRate) + '% (perkiraan, dipotong pembayar)</span><span class="money">' + rp(c.pph) + '</span></div>' : '') +
        (c.err && c.amount > 0 ? '<div class="note err mt">' + esc(c.err) + '</div>' : '');
    };
    var sw = function (label, key, rateKey) {
      var rate = el('input', { type: 'number', step: '0.01', min: 0, max: 50, value: f[rateKey], style: 'width:90px', oninput: function (e) { f[rateKey] = e.target.value; paint(); } });
      var row = el('div', { class: 'tax-row' },
        el('label', { class: 'switch-row' }, el('span', null, label), el('span', null, el('input', { type: 'checkbox', checked: f[key], onchange: function (e) { f[key] = e.target.checked; rate.disabled = !f[key]; paint(); } }), el('span', { class: 'sw' }))),
        el('span', { class: 'tax-rate' }, rate, ' %'));
      rate.disabled = !f[key];
      return row;
    };
    var termRow = function (k, label) {
      var t = f.terms[k];
      var inBox = el('div', { class: 'term-in', hidden: !t.on },
        el('select', { onchange: function (e) { t.mode = e.target.value; paint(); } }, el('option', { value: 'pct', selected: t.mode === 'pct' }, 'Persen (%)'), el('option', { value: 'nom', selected: t.mode === 'nom' }, 'Nominal (Rp)')),
        el('input', { type: 'number', min: 0, step: 'any', value: t.value, placeholder: 'Nilai', oninput: function (e) { t.value = e.target.value; paint(); } }));
      return el('div', null, el('label', { class: 'opt', style: 'margin-bottom:0' }, el('input', { type: 'checkbox', checked: t.on, onchange: function (e) { t.on = e.target.checked; inBox.hidden = !t.on; paint(); } }), el('span', null, label)), inBox);
    };
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', onclick: function () { history.back(); }, html: ic('left') }), el('h2', null, b ? 'Revisi tagihan' : 'Buat tagihan')),
      el('div', { class: 'card' },
        el('div', { class: 'side' }, 'Ditagihkan ke ' + compName(info.companyId) + (info.approverId !== info.companyId ? ' · disetujui Direktur ' + compName(info.approverId) : '')),
        el('div', { class: 'b', style: 'font-size:17px;margin-top:4px' }, info.serviceName),
        el('div', { class: 'muted' }, (info.reqCode || info.code) + ' · ' + (info.clientName || '-')),
        b && b.rejectNote ? el('div', { class: 'note err mt' }, 'Ditolak: ' + b.rejectNote) : null),
      el('div', { class: 'card mt' },
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nilai tagihan (Rp)', el('span', { class: 'req' }, ' *')), el('div', { class: 'help' }, 'Ditentukan admin penagih untuk pengajuan ini (sebelum pajak).'), moneyInput(f.amount, function (n) { f.amount = n; paint(); })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Pajak (opsional — sistem membantu menghitung)'), sw('PPN', 'ppnOn', 'ppnRate'), el('div', { style: 'height:8px' }), sw('PPh (dipotong pembayar)', 'pphOn', 'pphRate')),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Termin pembayaran'), el('div', { class: 'help' }, 'Pilih DP dan/atau Termin 2 bila perlu. Pelunasan selalu ada dan otomatis = sisa total.'),
          termRow('dp', 'DP'), termRow('t2', 'Termin 2'), el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: true, disabled: true }), el('span', null, 'Pelunasan (sisa)'))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan untuk penerima (opsional)'), el('textarea', { placeholder: 'Mis. rincian pekerjaan yang ditagihkan', oninput: function (e) { f.note = e.target.value; } }, f.note || '')),
        sum,
        el('button', { class: 'btn primary block mt', type: 'button', onclick: function (e) {
          var c = calcLocal(f); if (c.err) return toast(c.err, 'err');
          var payload = { amount: c.amount, ppnOn: f.ppnOn, ppnRate: f.ppnRate, pphOn: f.pphOn, pphRate: f.pphRate, note: f.note,
            terms: ['dp', 't2'].filter(function (k) { return f.terms[k].on; }).map(function (k) { return { key: k, mode: f.terms[k].mode, value: Number(f.terms[k].value) }; }) };
          if (b) payload.id = b.id; else { payload.requestId = r.id; payload.opId = 'b' + Date.now() + Math.random().toString(36).slice(2, 6); }
          act(e.currentTarget, 'bill.save', payload, b ? 'Revisi dikirim ke Direktur penerima' : 'Tagihan dikirim untuk disetujui').then(function (res) { Router.go('bill/' + res.id); }).catch(function () {});
        } }, b ? 'Kirim revisi' : 'Kirim tagihan')));
    paint();
  }
};

/* ---------------- Detail tagihan ---------------- */
function histHtml(h) {
  return h && h.length ? '<div class="hist">' + h.slice().reverse().map(function (x) { return '<div class="h"><span class="d">' + fmtDate(x.at, true) + '</span><span><b>' + esc(x.act) + '</b> · ' + esc(x.by) + (x.note ? '<br><span class="muted">' + esc(x.note) + '</span>' : '') + '</span></div>'; }).join('') + '</div>' : '';
}

var PageBill = {
  render: function (v, params) {
    var b = billById(params[0]);
    if (!b) { v.innerHTML = emptyHtml('alert', 'Tagihan tidak ditemukan'); return; }
    var pay = billPay(b), invs = pay.invs;
    var termHtml = b.terms.map(function (t) {
      var inv = invs.find(function (i) { return i.termKey === t.key; });
      return '<div class="term"><div class="m"><b>' + esc(t.label) + '</b>' + (t.mode === 'pct' ? ' <span class="muted">(' + t.value + '%)</span>' : '') + '<div class="xs muted">' +
        (inv ? esc(inv.no) + ' · jatuh tempo ' + fmtIso(inv.dueDate) : 'Belum diinvoice') + '</div></div><b class="money">' + rp(t.amount) + '</b>' +
        (inv ? '<a href="#/invoice/' + esc(inv.id) + '">' + chip(INV_ST, inv.status) + '</a>' : isOwner(b) && b.status === 'disetujui' && !b.reqFlag ? '<button class="btn primary sm" data-inv="' + t.key + '" type="button">Buat invoice</button>' : '') + '</div>';
    }).join('');
    var flag = b.reqFlag === 'hold' ? 'Pengajuan sedang <b>Hold</b> di PSCorp. Invoice baru belum bisa dibuat sampai pekerjaan dilanjutkan.' :
      b.reqFlag === 'batal' ? 'Pengajuan sudah <b>dibatalkan</b> di PSCorp setelah ditagih. Periksa kembali tagihan ini.' : '';
    var acts = [];
    if (isApprover(b) && b.status === 'menunggu') acts.push('<button class="btn danger" data-a="reject" type="button">Tolak</button><button class="btn primary" data-a="approve" type="button">Setujui tagihan</button>');
    if (isOwner(b) && (b.status === 'ditolak' || b.status === 'menunggu')) acts.push('<button class="btn" data-a="edit" type="button">' + (b.status === 'ditolak' ? 'Revisi tagihan' : 'Ubah tagihan') + '</button>');
    if (isOwner(b) && b.status !== 'batal' && !invs.length) acts.push('<button class="btn danger" data-a="cancel" type="button">Batalkan tagihan</button>');
    v.innerHTML = '<div class="head"><button class="iconbtn" type="button" data-back="1">' + ic('left') + '</button><h2>' + esc(b.no) + '</h2>' + (pay.lunas ? '<span class="kst kst-ok">Lunas</span>' : chip(BILL_ST, b.status)) + '</div>' +
      (flag ? '<div class="note warn mb flag">' + ic('alert') + '<span>' + flag + '</span></div>' : '') +
      (b.status === 'ditolak' ? '<div class="note err mb"><b>Ditolak ' + esc(b.rejectedByName) + ':</b> ' + esc(b.rejectNote) + '</div>' : '') +
      (b.status === 'batal' ? '<div class="note mb"><b>Dibatalkan:</b> ' + esc(b.cancelNote) + '</div>' : '') +
      '<div class="card"><dl class="kv"><dt>Layanan</dt><dd>' + esc(b.serviceName) + '</dd><dt>Kode pengajuan</dt><dd>' + esc(b.reqCode) + '</dd><dt>Klien</dt><dd>' + esc(b.clientName || '-') + '</dd>' +
      '<dt>Unit penagih</dt><dd>' + esc(compName(b.ownerId)) + '</dd><dt>Unit penerima</dt><dd>' + esc(compName(b.companyId)) + '</dd>' +
      (b.approverId !== b.companyId ? '<dt>Penyetuju</dt><dd>Direktur ' + esc(compName(b.approverId)) + '</dd>' : '') +
      '<dt>Periode</dt><dd>' + periodLabel(b.periode) + '</dd><dt>Dibuat</dt><dd>' + esc(b.createdByName) + ' · ' + fmtDate(b.createdAt) + (b.revision ? ' · revisi ke-' + b.revision : '') + '</dd>' +
      (b.approvedAt ? '<dt>Disetujui</dt><dd>' + esc(b.approvedByName) + ' · ' + fmtDate(b.approvedAt) + '</dd>' : '') +
      (b.note ? '<dt>Catatan</dt><dd>' + esc(b.note) + '</dd>' : '') + '</dl></div>' +
      '<div class="card mt"><div class="sumbox"><div class="row2"><span>Nilai layanan (DPP)</span><b class="money">' + rp(b.amount) + '</b></div>' +
      (b.ppnOn ? '<div class="row2"><span>PPN ' + b.ppnRate + '%</span><b class="money">' + rp(b.ppn) + '</b></div>' : '') +
      '<div class="row2 tot"><span>Total tagihan</span><b class="money">' + rp(b.total) + '</b></div>' +
      (b.pphOn ? '<div class="row2 sub"><span>PPh ' + b.pphRate + '% (perkiraan, dipotong pembayar di luar aplikasi)</span><span class="money">' + rp(b.pph) + '</span></div>' : '') +
      (b.status === 'disetujui' ? '<div class="row2 sub"><span>Terbayar</span><span class="money">' + rp(pay.paid) + ' dari ' + rp(b.total) + '</span></div>' : '') + '</div>' +
      '<h3 style="margin:16px 0 4px">Termin</h3>' + termHtml + '</div>' +
      (acts.length ? '<div class="card mt"><div class="row" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">' + acts.join('') + '</div></div>' : '') +
      '<div class="card mt"><h3 style="margin:0 0 6px">Riwayat</h3>' + histHtml(b.history) + '</div>';
    v.onclick = function (e) {
      var t = e.target.closest('[data-a],[data-inv],[data-back]'); if (!t) return;
      if (t.dataset.back) return history.back();
      if (t.dataset.inv) return invoiceCreateDlg(b, t.dataset.inv, t);
      var a = t.dataset.a;
      if (a === 'edit') return Router.go('bill/edit/' + b.id);
      if (a === 'approve') return confirmDlg('Setujui tagihan ' + b.no + ' sebesar ' + rp(b.total) + '? Setelah disetujui, penagih dapat membuat invoice.', 'Setujui', { danger: false })
        .then(function (ok) { if (ok) act(t, 'bill.act', { id: b.id, act: 'approve' }, 'Tagihan disetujui').catch(function () {}); });
      if (a === 'reject') return formDlg('Tolak tagihan', [{ key: 'note', label: 'Alasan penolakan', type: 'textarea', required: true, placeholder: 'Mis. nilai tidak sesuai kesepakatan, seharusnya …' }], 'Tolak tagihan')
        .then(function (r) { if (r) act(t, 'bill.act', { id: b.id, act: 'reject', note: r.note }, 'Tagihan ditolak, penagih diberi tahu').catch(function () {}); });
      if (a === 'cancel') return formDlg('Batalkan tagihan', [{ key: 'note', label: 'Alasan pembatalan', type: 'textarea', required: true }], 'Batalkan tagihan')
        .then(function (r) { if (r) act(t, 'bill.act', { id: b.id, act: 'cancel', note: r.note }, 'Tagihan dibatalkan').catch(function () {}); });
    };
  }
};

function invoiceCreateDlg(b, termKey, btn) {
  var t = b.terms.find(function (x) { return x.key === termKey; });
  var due = new Date(Date.now() + (Number(DB.cfg.dueDays) || 14) * 864e5);
  var fields = [{ type: 'note', text: 'Invoice ' + t.label + ' sebesar ' + rp(t.amount) + ' untuk ' + compName(b.companyId) + '. Informasinya dikirim ke penerima tagihan.' }];
  if (DB.cfg.invoiceMode === 'manual') fields.push({ key: 'no', label: 'Nomor invoice', required: true, placeholder: 'Sesuai format perusahaan' });
  fields.push({ key: 'dueDate', label: 'Jatuh tempo', type: 'date', value: isoDate(due), required: true });
  formDlg('Buat invoice ' + t.label, fields, 'Buat & kirim invoice').then(function (r) {
    if (!r) return;
    act(btn, 'invoice.create', { opId: 'i' + Date.now() + Math.random().toString(36).slice(2, 6), billId: b.id, termKey: termKey, no: r.no, dueDate: r.dueDate }, 'Invoice dibuat dan dikirim')
      .then(function (inv) { Router.go('invoice/' + inv.id); }).catch(function () {});
  });
}
