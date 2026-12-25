/* Keuangan PSCorp — Login, Laporan, Periode, Pengaturan, Notifikasi, Akun. */
'use strict';

var PageLogin = {
  pub: true,
  render: function (v) {
    var tag = function (cls) { return '<div class="tag' + (cls ? ' ' + cls : '') + '"><span class="txt">#KolaborasiMajuBersama</span><svg viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true"><path class="s1" d="M6 16 C 70 8, 150 6, 230 9 S 360 13, 394 7"/><path class="s2" d="M120 22 C 190 16, 260 15, 330 18"/></svg></div>'; };
    v.innerHTML = '<div class="lgp" id="lgp"><div class="hero"><div class="copy">' + tag('') + '<small>Keuangan PSCorp · Pencatatan &amp; penagihan internal</small></div>' +
      '<div class="team"><img src="img/team-1.webp" alt=""><img src="img/team-2.webp" alt=""><img src="img/team-3.webp" alt=""></div></div>' +
      '<div class="side"><form class="card login" id="lf"><div class="logo"><img src="img/logo.png" alt="PSCorp"></div>' +
      '<div class="ctw">' + tag('ctag') + '</div>' +
      '<div class="fld"><label class="lbl">Username PSCorp</label><input name="u" autocomplete="username" autocapitalize="none" required></div>' +
      '<div class="fld"><label class="lbl">Password PSCorp</label><input name="p" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn primary block" id="lb">Masuk</button>' +
      '<p class="muted sm" style="text-align:center;margin:16px 0 0">Keuangan PSCorp · gunakan akun PSCorp Anda. Khusus Direktur, Admin keuangan, dan Superadmin. Ganti password dilakukan di aplikasi PSCorp.</p></form></div></div>';
    var lg = $('#lgp', v);
    Bumper.whenGone(function () { requestAnimationFrame(function () { lg.classList.add('on'); }); });
    $('#lf', v).onsubmit = function (e) {
      e.preventDefault(); var b = $('#lb', v); busy(b, true);
      API.call('auth.login', { username: e.target.u.value, password: e.target.p.value }).then(function (r) { return App.loggedIn(r); })
        .catch(function (er) { busy(b, false); toast(er.message, 'err'); });
    };
  }
};

/* ---------------- Laporan ---------------- */
var PageReport = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { year: Number(String(DB.currentPeriod || isoDate()).slice(0, 4)), data: null, loading: false };
    var load = function () {
      st.loading = true; paint();
      API.call('report.get', { year: st.year }).then(function (d) { st.data = d; }).catch(function (e) { toast(e.message, 'err'); }).finally(function () { st.loading = false; paint(); });
    };
    var paint = function () {
      var d = st.data, years = []; for (var y = st.year + 1; y >= st.year - 3; y--) years.push(y);
      var head = '<div class="head"><h2>Laporan</h2><div class="grow"></div><select id="yr" style="width:auto">' + years.map(function (y) { return '<option' + (y === st.year ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select>' +
        '<button class="btn" id="xls" type="button">' + ic('download', 'sm') + ' Excel</button></div>' +
        '<div class="note mb">Tahun kerja Januari–Desember. ' + (role() === 'superadmin' ? 'Semua unit.' : 'Unit ' + esc(DB.me.companyName) + ' sebagai penagih dan penerima.') + '</div>';
      if (!d || d.year !== st.year) { v.innerHTML = head + loadingHtml(); bind(); return; }
      var tot = d.months.reduce(function (a, m) { ['billTotal', 'approved', 'invoiced', 'paid'].forEach(function (k) { a[k] = (a[k] || 0) + m[k]; }); return a; }, {});
      var ag = d.aging, agT = ag.a30 + ag.a60 + ag.a90 + ag.over;
      v.innerHTML = head +
        '<div class="kpi"><div class="k hl"><small>Total tagihan ' + d.year + '</small><b class="money">' + rp(tot.billTotal) + '</b></div><div class="k"><small>Disetujui</small><b class="money">' + rp(tot.approved) + '</b></div>' +
        '<div class="k"><small>Terbayar</small><b class="money">' + rp(tot.paid) + '</b></div><div class="k"><small>Piutang</small><b class="money">' + rp(agT) + '</b></div></div>' +
        '<div class="card mt" style="overflow-x:auto"><h3 style="margin:0 0 8px">Per periode</h3><table class="ptbl"><tr><th>Periode</th><th>Cut off</th><th>Tagihan</th><th>Total</th><th>Diinvoice</th><th>Terbayar</th><th>Piutang</th></tr>' +
        d.months.map(function (m) { return '<tr><td>' + periodLabel(m.periode) + (m.closed ? ' <span class="kst kst-off">Ditutup</span>' : '') + '</td><td>' + (m.cutoff ? fmtIso(m.cutoff) : '-') + '</td><td>' + m.bills + '</td><td>' + rp(m.billTotal) + '</td><td>' + rp(m.invoiced) + '</td><td>' + rp(m.paid) + '</td><td>' + rp(m.invoiced - m.paid) + '</td></tr>'; }).join('') + '</table></div>' +
        '<div class="card mt"><h3 style="margin:0 0 8px">Umur piutang</h3><div class="sumbox">' + [['0–30 hari', ag.a30], ['31–60 hari', ag.a60], ['61–90 hari', ag.a90], ['Lebih dari 90 hari', ag.over]].map(function (x) { return '<div class="row2"><span>' + x[0] + '</span><b class="money">' + rp(x[1]) + '</b></div>'; }).join('') + '</div></div>' +
        '<div class="card mt"><h3 style="margin:0 0 8px">Per unit (penagih → penerima)</h3>' + (d.units.length ? d.units.map(function (u) { return '<div class="prow"><div class="m"><b>' + esc(compName(u.ownerId)) + ' → ' + esc(compName(u.companyId)) + '</b><div class="xs muted">' + u.count + ' tagihan · terbayar ' + rp(u.paid) + '</div></div><b class="money">' + rp(u.total) + '</b></div>'; }).join('') : emptyHtml('grid', 'Belum ada data')) + '</div>' +
        '<div class="card mt"><h3 style="margin:0 0 8px">Per layanan</h3>' + (d.services.length ? d.services.map(function (s) { return '<div class="prow"><div class="m"><b>' + esc(s.name) + '</b><div class="xs muted">' + s.count + ' tagihan</div></div><b class="money">' + rp(s.total) + '</b></div>'; }).join('') : emptyHtml('grid', 'Belum ada data')) + '</div>';
      bind();
    };
    var bind = function () {
      $('#yr', v).onchange = function (e) { st.year = Number(e.target.value); load(); };
      $('#xls', v).onclick = function (e) { var b = e.currentTarget; busy(b, true); API.call('report.export', { year: st.year }).then(openFile).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); }); };
    };
    if (!st.data || st.data.year !== st.year || v._rev !== DB.rev) { v._rev = DB.rev; load(); } else paint();
  }
};

/* ---------------- Periode & cut off (Superadmin) ---------------- */
var PagePeriods = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { year: Number(String(DB.currentPeriod || isoDate()).slice(0, 4)) };
    var rows = [];
    for (var m = 1; m <= 12; m++) {
      var key = st.year + '-' + (m < 10 ? '0' : '') + m, p = DB.periods.find(function (x) { return x.id === key; }) || {};
      var cur = key === DB.currentPeriod;
      rows.push('<div class="prow"><div class="m"><b>' + periodLabel(key) + '</b>' + (m === 12 ? ' <span class="xs muted">· cut off akhir tahun</span>' : '') +
        '<div class="xs muted">' + (p.cutoff ? 'Cut off ' + fmtIso(p.cutoff) + (p.setByName ? ' · diatur ' + esc(p.setByName) : '') : 'Cut off belum ditentukan') + '</div></div>' +
        (p.closed ? '<span class="kst kst-off">Ditutup</span>' : cur ? '<span class="kst kst-info">Berjalan</span>' : '') +
        (role() === 'superadmin' && !p.closed ? '<button class="btn sm" data-set="' + key + '" type="button">' + (p.cutoff ? 'Ubah' : 'Atur') + '</button>' : '') + '</div>');
    }
    v.innerHTML = '<div class="head"><h2>Periode &amp; cut off</h2><div class="grow"></div><select id="yr" style="width:auto">' + [st.year - 1, st.year, st.year + 1].map(function (y) { return '<option' + (y === st.year ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select></div>' +
      '<div class="note mb">Tanggal cut off ditentukan Superadmin setiap bulan sesuai kesepakatan. Tagihan baru atau revisi masuk periode yang masih terbuka; setelah cut off terlewati, periode ditutup. Cut off Desember menutup tahun kerja.</div>' +
      '<div class="card">' + rows.join('') + '</div>';
    $('#yr', v).onchange = function (e) { st.year = Number(e.target.value); PagePeriods.render(v); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-set]'); if (!t) return;
      var key = t.dataset.set, p = DB.periods.find(function (x) { return x.id === key; }) || {};
      formDlg('Cut off ' + periodLabel(key), [{ type: 'note', text: 'Pilih tanggal antara 1 bulan ini dan 15 bulan berikutnya. Kosongkan untuk menghapus.' },
        { key: 'cutoff', label: 'Tanggal cut off', type: 'date', value: p.cutoff || '' }], 'Simpan').then(function (r) {
        if (!r) return;
        act(t, 'period.save', { year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)), cutoff: r.cutoff }, 'Cut off disimpan').catch(function () {});
      });
    };
  }
};

/* ---------------- Pengaturan (Superadmin) ---------------- */
var PageSettings = {
  render: function (v) {
    v.innerHTML = loadingHtml();
    API.call('settings.get').then(function (d) { PageSettings.paint(v, d); }).catch(function (e) { v.innerHTML = emptyHtml('alert', e.message); });
  },
  paint: function (v, d) {
    var s = d.settings, ps = d.ps, val = {};
    var inp = function (k, label, help, type) {
      val[k] = s[k];
      return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), help ? el('div', { class: 'help' }, help) : null,
        type === 'textarea' ? el('textarea', { oninput: function (e) { val[k] = e.target.value; } }, s[k] || '') :
          el('input', { type: type || 'text', value: s[k] == null ? '' : s[k], oninput: function (e) { val[k] = e.target.value; } }));
    };
    var sel = function (k, label, opts) { val[k] = s[k]; return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), el('select', { onchange: function (e) { val[k] = e.target.value; } }, opts.map(function (o) { return el('option', { value: o[0], selected: String(s[k]) === o[0] }, o[1]); }))); };
    var logoPrev = el('img', { class: 'logo-prev', src: s.kopLogo || 'img/logo.png', alt: '' });
    val.kopLogo = s.kopLogo;
    var logoIn = el('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: function (e) {
      var f = e.target.files[0]; if (!f) return;
      if (f.size > 32 * 1024) { toast('Logo maksimal ±30 KB (perkecil dulu ukurannya)', 'err'); logoIn.value = ''; return; }
      var r = new FileReader(); r.onload = function () { val.kopLogo = r.result; logoPrev.src = r.result; }; r.readAsDataURL(f);
    } });
    var psId = { v: '' };
    var units = DB.companies.filter(function (c) { return c.status !== 'disabled'; });
    var adminBox = el('div', null, units.map(function (c) {
      var admins = (DB.admins || []).filter(function (a) { return a.companyId === c.id; });
      if (!admins.length) return null;
      var chosen = (DB.finAdmins || []).filter(function (a) { return a.companyId === c.id; }).map(function (a) { return a.userId; });
      return el('div', { class: 'prow' }, el('div', { class: 'm' }, el('b', null, c.name),
        el('div', { class: 'xs muted' }, chosen.length ? 'Admin keuangan: ' + admins.filter(function (a) { return chosen.indexOf(a.id) >= 0; }).map(function (a) { return a.name; }).join(', ') : 'Semua admin unit (' + admins.length + ')')),
        el('button', { class: 'btn sm', type: 'button', onclick: function (e) {
          var pick = {}; chosen.forEach(function (id) { pick[id] = 1; });
          var btn = e.currentTarget;
          modal({ title: 'Admin keuangan ' + c.name, body: el('div', null, el('div', { class: 'note mb' }, 'Centang admin yang memegang keuangan unit ini. Tanpa centang = semua admin unit boleh.'),
            admins.map(function (a) { return el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: !!pick[a.id], onchange: function (ev) { if (ev.target.checked) pick[a.id] = 1; else delete pick[a.id]; } }), el('span', null, a.name + ' (' + a.username + ')')); })),
            actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (close) { close(); act(btn, 'admins.save', { companyId: c.id, userIds: Object.keys(pick) }, 'Admin keuangan disimpan').then(function () { PageSettings.render(v); }).catch(function () {}); } }] });
        } }, 'Pilih'));
    }));
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('h2', null, 'Pengaturan')),
      el('div', { class: 'card' }, el('h3', { style: 'margin:0 0 6px' }, 'Koneksi PSCorp (hanya baca)'),
        el('div', { class: ps.error ? 'note err mb' : 'note mb' }, ps.psDbId ? (ps.error ? 'Sinkron terakhir gagal: ' + ps.error : 'Terhubung. Sinkron terakhir ' + (ps.syncAt ? fmtDate(ps.syncAt, true) : '-') + ' · otomatis tiap 30 menit.') : 'Belum terhubung ke spreadsheet PSCorp.'),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID atau URL spreadsheet utama PSCorp'), el('div', { class: 'help' }, 'Bagikan spreadsheet itu ke akun Keuangan sebagai Pelihat. Data PSCorp tidak pernah diubah.'),
          el('input', { placeholder: ps.psDbId || 'https://docs.google.com/spreadsheets/d/…', oninput: function (e) { psId.v = e.target.value; } })),
        el('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
          el('button', { class: 'btn', type: 'button', onclick: function (e) { if (!psId.v) return toast('Isi ID spreadsheet PSCorp', 'err'); act(e.currentTarget, 'settings.save', { psDbId: psId.v }, 'Terhubung ke PSCorp').then(function () { PageSettings.render(v); }).catch(function () {}); } }, 'Simpan koneksi'),
          el('button', { class: 'btn primary', type: 'button', onclick: function (e) { act(e.currentTarget, 'ps.sync', {}, 'Sinkron PSCorp selesai').then(function () { PageSettings.render(v); }).catch(function () {}); } }, icEl('refresh', 'sm'), ' Sinkron sekarang'))),
      el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 6px' }, 'Admin keuangan per unit'), adminBox.childNodes.length ? adminBox : el('p', { class: 'muted' }, 'Belum ada akun admin (tunggu sinkron PSCorp).')),
      el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 6px' }, 'Nomor dokumen & tagihan'),
        sel('invoiceMode', 'Nomor invoice', [['auto', 'Otomatis dari pola'], ['manual', 'Diisi manual oleh admin']]),
        inp('invoicePattern', 'Pola nomor invoice', 'Penanda: {KODE} kode unit penagih, {TAHUN}, {BULAN}, {BULAN_ROMAWI}, {NO} nomor urut.'),
        inp('billPattern', 'Pola nomor tagihan', 'Penanda sama seperti invoice.'),
        sel('invoiceReset', 'Nomor urut direset', [['month', 'Setiap bulan'], ['year', 'Setiap tahun']]),
        inp('dueDays', 'Jatuh tempo bawaan (hari setelah invoice)', null, 'number'),
        el('div', { class: 'grid2' }, inp('ppnRate', 'PPN bawaan (%)', null, 'number'), inp('pphRate', 'PPh bawaan (%)', null, 'number'))),
      el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 6px' }, 'Kop surat invoice (universal)'),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Logo (PNG/JPG, maks. ±30 KB)'), el('div', { class: 'row', style: 'gap:12px;align-items:center' }, logoPrev, logoIn)),
        inp('kopName', 'Nama'), inp('kopAddress', 'Alamat', null, 'textarea'), el('div', { class: 'grid2' }, inp('kopPhone', 'Telepon'), inp('kopEmail', 'Email')),
        inp('signTitle', 'Salam penutup di kolom tanda tangan'), inp('footNote', 'Catatan kaki invoice', null, 'textarea'),
        el('div', { class: 'help', style: 'margin:4px 0 8px' }, 'Simpan pengaturan dulu bila ada perubahan, lalu lihat contohnya.'),
        el('button', { class: 'btn', type: 'button', onclick: function (e) { var b = e.currentTarget; busy(b, true); API.call('invoice.preview').then(openFile).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); }); } }, icEl('eye', 'sm'), ' Lihat contoh invoice')),
      el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 6px' }, 'Notifikasi'),
        el('label', { class: 'switch-row' }, el('span', null, 'Kirim email pemberitahuan'), el('span', null, el('input', { type: 'checkbox', checked: String(s.emailOn) !== 'false', onchange: function (e) { val.emailOn = e.target.checked; } }), el('span', { class: 'sw' })))),
      el('button', { class: 'btn primary block mt', type: 'button', onclick: function (e) {
        act(e.currentTarget, 'settings.save', { settings: val }, 'Pengaturan disimpan').then(function (r) { PageSettings.paint(v, r); }).catch(function () {});
      } }, 'Simpan pengaturan'));
  }
};

/* ---------------- Notifikasi & Akun ---------------- */
var PageNotif = {
  render: function (v) {
    v.innerHTML = '<div class="head"><h2>Notifikasi</h2><div class="grow"></div>' + (DB.unread ? '<button class="linkbtn xs" id="all" type="button">Tandai semua dibaca</button>' : '') + '</div>' +
      '<div class="card">' + (DB.notifs.length ? '<div class="list">' + DB.notifs.map(function (n) {
        return '<div class="li' + (n.read ? '' : ' unread') + '" data-n="' + esc(n.id) + '" data-link="' + esc(n.link || '') + '"><div class="ic">' + ic('bell') + '</div><div style="flex:1;min-width:0"><div class="t">' + esc(n.title) + '</div><div class="s">' + esc(n.body) + '</div><div class="s">' + ago(n.createdAt) + '</div></div></div>';
      }).join('') + '</div>' : emptyHtml('bell', 'Belum ada notifikasi')) + '</div>';
    var all = $('#all', v); if (all) all.onclick = function () { API.call('notif.read', {}).then(function () { return Sync.run(); }).catch(function () {}); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-n]'); if (!t) return;
      var n = DB.notifs.find(function (x) { return x.id === t.dataset.n; });
      if (n && !n.read) { n.read = true; DB.unread = Math.max(0, DB.unread - 1); App.badges(); API.call('notif.read', { ids: [n.id] }).catch(function () {}); }
      if (t.dataset.link) Router.go(t.dataset.link);
    };
  }
};

var PageAccount = {
  render: function (v) {
    var u = DB.me || {};
    var dark = document.documentElement.classList.contains('dark');
    v.innerHTML = '<div class="head"><h2>Akun</h2></div><div class="card"><div class="row" style="gap:14px;align-items:center"><div class="avatar" style="width:56px;height:56px;font-size:20px">' + esc(initials(u.name)) + '</div>' +
      '<div><b style="font-size:17px">' + esc(u.name) + '</b><div class="muted">' + esc(u.username) + ' · ' + esc(App.roleLabel()) + '</div><div class="muted">' + esc(u.companyName || 'Semua unit') + '</div></div></div>' +
      '<div class="note mt">Akun ini memakai username &amp; password PSCorp. Ganti password lewat aplikasi PSCorp.</div>' +
      '<label class="switch-row mt"><span>' + ic('moon', 'sm') + ' Mode gelap</span><span><input type="checkbox" id="dk"' + (dark ? ' checked' : '') + '><span class="sw"></span></span></label>' +
      '<button class="btn block mt" id="rs" type="button">' + ic('refresh', 'sm') + ' Sinkron ulang</button>' +
      (Native.available ? '<button class="btn block mt" id="nt" type="button">' + ic('bell', 'sm') + ' Tes notifikasi</button>' : '') +
      '<button class="btn danger block mt" id="lo" type="button">' + ic('logout', 'sm') + ' Keluar</button></div>';
    $('#dk', v).onchange = function (e) { document.documentElement.classList.toggle('dark', e.target.checked); LS.set('theme', e.target.checked ? 'dark' : 'light'); };
    $('#rs', v).onclick = function (e) { var b = e.currentTarget; busy(b, true); Sync.run().then(function () { toast('Data diperbarui'); }).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); }); };
    var nt = $('#nt', v); if (nt) nt.onclick = function () {
      busy(nt, true);
      API.call('notif.test').then(function (r) {
        Sync.run().catch(function () {});
        if (Native.kind === 'windows') return toast('Notifikasi tes dikirim, tunggu muncul dari tray (±1 menit)');
        var rows = [['Pengirim push (Firebase)', r.saProblem ? '✗ ' + r.saProblem : '✓ proyek ' + r.project + ' · ' + r.mode],
          ['Token push dari aplikasi', r.appToken ? '✓ ada' : '✗ belum ada (izinkan notifikasi, buka ulang aplikasi)'],
          ['HP terdaftar di server', r.withToken ? '✓ ' + r.withToken + ' perangkat' : '✗ belum'],
          ['Jawaban server Firebase', r.results.length ? r.results.join('; ') : '-']];
        modal({ title: 'Hasil tes notifikasi', body: '<dl class="kv">' + rows.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl>' +
          '<p class="xs muted" style="margin-top:12px">Kirim tangkapan layar ini bila notifikasi belum muncul.</p>', actions: [{ label: 'Tutup', cls: 'primary' }] });
      }).catch(function (e) { toast(e.message, 'err'); }).finally(function () { busy(nt, false); });
    };
    $('#lo', v).onclick = function () { confirmDlg('Keluar dari aplikasi Keuangan di perangkat ini?', 'Keluar').then(function (ok) { if (ok) App.logout(); }); };
  }
};
