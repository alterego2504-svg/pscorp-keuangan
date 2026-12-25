/* Keuangan PSCorp — navigasi per peran, rute, boot. */
'use strict';
var NAVS = {
  admin: [['home', 'Beranda', 'home'], ['ready', 'Siap ditagih', 'list'], ['bills', 'Tagihan', 'file'], ['invoices', 'Invoice', 'sheet'], ['report', 'Laporan', 'grid']],
  direktur: [['home', 'Beranda', 'home'], ['bills', 'Tagihan', 'file'], ['invoices', 'Invoice', 'sheet'], ['report', 'Laporan', 'grid']],
  superadmin: [['home', 'Beranda', 'home'], ['bills', 'Tagihan', 'file'], ['invoices', 'Invoice', 'sheet'], ['report', 'Laporan', 'grid'], ['periods', 'Periode', 'calendar'], ['ready', 'Siap ditagih', 'list'], ['settings', 'Pengaturan', 'settings']]
};
var NAV_MAIN = 4;
function guard(page, roles) { page.roles = roles; return page; }
Router.add(/^login$/, PageLogin);
Router.add(/^home$/, PageHome);
Router.add(/^ready$/, guard(PageReady, ['admin', 'superadmin']));
Router.add(/^bills(?:\/(menunggu|ditolak|disetujui|lunas|batal))?$/, PageBills);
Router.add(/^bill\/(new|edit)\/(.+)$/, guard(PageBillForm, ['admin']));
Router.add(/^bill\/(.+)$/, PageBill);
Router.add(/^invoices(?:\/(terkirim|verifikasi|lunas))?$/, PageInvoices);
Router.add(/^invoice\/(.+)$/, PageInvoice);
Router.add(/^report$/, PageReport);
Router.add(/^periods$/, PagePeriods);
Router.add(/^settings$/, guard(PageSettings, ['superadmin']));
Router.add(/^notif$/, PageNotif);
Router.add(/^account$/, PageAccount);

var App = {
  home: function () { return S.token ? 'home' : 'login'; },
  roleLabel: function () { return { admin: 'Admin keuangan', direktur: 'Direktur', superadmin: 'Superadmin' }[role()] || ''; },
  nav: function (path) {
    var u = DB.me; if (!u) return;
    var top = path.split('/')[0], items = NAVS[role()] || [];
    var cur = { bill: 'bills', invoice: 'invoices' }[top] || top;
    var link = function (n) { return '<a href="#/' + n[0] + '" class="' + (cur === n[0] ? 'on' : '') + '" title="' + esc(n[1]) + '">' + icNav(n[2]) + '<span class="nl">' + esc(n[1]) + '</span>' + (n[0] === 'home' ? '<span class="badge navy" data-badge="tasks" hidden></span>' : '') + '</a>'; };
    var main = items.length > 5 ? items.slice(0, NAV_MAIN) : items, rest = items.length > 5 ? items.slice(NAV_MAIN) : [];
    var moreHtml = rest.length ? '<a href="#" data-more="1" class="' + (rest.some(function (n) { return n[0] === cur; }) ? 'on' : '') + '" title="Lainnya">' + icNav('more') + '<span class="nl">Lainnya</span></a>' : '';
    $('#topnav').innerHTML = main.map(link).join('') + moreHtml;
    $('#bottomnav').innerHTML = main.map(link).join('') + moreHtml;
    $$('[data-more]').forEach(function (m) { m.onclick = function (e) { e.preventDefault(); App.moreSheet(rest, cur); }; });
    $('#topbar').hidden = false; $('#bottomnav').hidden = false;
    $('#uname').textContent = u.name; $('#urole').textContent = App.roleLabel() + (u.companyCode ? ' · ' + u.companyCode : '');
    $('#btnAvatar').textContent = initials(u.name);
    App.badges();
  },
  moreSheet: function (rest, cur) {
    var back = el('div', { class: 'mback msheet-back', onclick: function (e) { if (e.target === back) close(); } });
    var close = function () { back.classList.remove('in'); setTimeout(function () { back.remove(); }, 220); };
    back.append(el('div', { class: 'msheet' }, el('div', { class: 'sh-grab' }), el('div', { class: 'sh-t' }, 'Menu lainnya'),
      el('div', { class: 'sh-grid' }, rest.map(function (n) { return el('a', { class: 'sh-it' + (cur === n[0] ? ' on' : ''), href: '#/' + n[0], onclick: close, html: '<span class="sh-ic">' + ic(n[2]) + '</span><span>' + esc(n[1]) + '</span>' }); }))));
    $('#modalRoot').append(back); requestAnimationFrame(function () { back.classList.add('in'); });
  },
  badges: function () {
    var bell = $('#btnBell'); if (!bell) return;
    bell.innerHTML = ic('bell') + (DB.unread ? '<span class="badge">' + (DB.unread > 99 ? '99+' : DB.unread) + '</span>' : '');
    $$('[data-badge="tasks"]').forEach(function (b) { b.hidden = !DB.tasks.length; b.textContent = DB.tasks.length; });
  },
  loggedIn: function (r) {
    S.token = r.token; LS.set('token', r.token);
    if (Native.available) Native.call('token.set', { token: r.token }).catch(function () {});
    DB = emptyDb(); DB.me = r.user; LS.set('db', DB);
    Router.reset(); $('#views').innerHTML = '';
    Bumper.start(); document.body.classList.remove('auth');
    return Sync.run().catch(function () {}).then(function () {
      Router.go('home');
      return Bumper.done().then(function () { toast('Selamat datang, ' + r.user.name, 'ok'); });
    });
  },
  logoutLocal: function (expired) {
    S.token = null; LS.del('token'); LS.del('db'); DB = emptyDb();
    if (Native.available) Native.call('token.clear').catch(function () {});
    Router.reset(); $('#topbar').hidden = true; $('#bottomnav').hidden = true;
    if (expired) toast('Sesi berakhir, silakan login ulang', 'err');
    Router.go('login');
  },
  logout: function () { API.call('auth.logout').catch(function () {}).finally(function () { App.logoutLocal(false); }); }
};

/* ---------- Pembaruan tampilan (PWA: cek version.json tiap 30 menit) ---------- */
var UiUpdate = {
  base: 0, bar: null,
  reload: function () { if (Native.available) Native.call('reloadUi').catch(function () { location.reload(); }); else location.reload(); },
  offer: function () {
    if (document.visibilityState === 'hidden') return UiUpdate.reload();
    if (UiUpdate.bar && UiUpdate.bar.isConnected) return;
    UiUpdate.bar = el('div', { class: 'upd-bar', role: 'status' }, icEl('refresh', 'sm'), el('span', null, 'Tampilan baru tersedia'),
      el('button', { type: 'button', class: 'btn primary sm', onclick: UiUpdate.reload }, 'Muat ulang'),
      el('button', { type: 'button', class: 'upd-x', title: 'Nanti', onclick: function () { UiUpdate.bar.remove(); UiUpdate.later = Date.now(); } }, icEl('x', 'sm')));
    document.body.append(UiUpdate.bar);
  },
  ver: function () { return fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return j && Number(j.version) || 0; }).catch(function () { return 0; }); },
  watchWeb: function () {
    if (Native.available || location.protocol !== 'https:') return;
    UiUpdate.ver().then(function (v) { UiUpdate.base = v; });
    var check = function () {
      if (!UiUpdate.base || !navigator.onLine || (UiUpdate.later && Date.now() - UiUpdate.later < 30 * 60e3)) return;
      UiUpdate.ver().then(function (v) { if (v > UiUpdate.base) UiUpdate.offer(); });
    };
    setInterval(check, 30 * 60e3);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
  }
};

(function boot() {
  $('#btnBell').onclick = function () { Router.go('notif'); };
  $('#btnAvatar').onclick = function () { Router.go('account'); };
  // token FCM bisa datang kapan saja (juga sebelum aplikasi siap) → dengarkan sejak awal
  Bus.on('native', function (m) { if (m.event === 'fcm' && m.token) { S.fcm = m.token; if (S.token) Sync.run().catch(function () {}); } });
  // APK/EXE: ID perangkat & token FCM dari aplikasi native (dipakai push Android dan tray Windows)
  if (Native.available) {
    var ready = Native.call('info').then(function (i) { if (i && i.deviceId) { S.device = i.deviceId; LS.set('device', i.deviceId); } if (i && i.fcm) S.fcm = i.fcm; }).catch(function () {});
    if (!S.token) ready = ready.then(function () { return Native.call('token.get'); }).then(function (t) { if (t && t.token) { S.token = t.token; LS.set('token', t.token); } }).catch(function () {});
    return ready.then(start);
  }
  start();
})();
function start() {
  // bumper tampil saat aplikasi dibuka, lalu hilang begitu tampilan siap
  if (S.token && DB.me) { Router.render(); Bumper.done(); Sync.run().catch(function () {}); }
  else if (S.token) Sync.run().then(function () { Router.render(); Bumper.done(); }).catch(function () { Router.render(); Bumper.done(); });
  else { Router.render(); Bumper.done(); }
  setInterval(Sync.check, Math.max(20, Number(DB.cfg && DB.cfg.pollSeconds) || 60) * 1000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') Sync.check(); });
  Bus.on('native', function (m) {
    if (m.event === 'resume' || m.event === 'push') Sync.run().catch(function () {});
    if (m.event === 'go' && m.link) Router.go(m.link);
    if (m.event === 'uiUpdate') UiUpdate.offer();
  });
  UiUpdate.watchWeb();
  if (!Native.available && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
}
