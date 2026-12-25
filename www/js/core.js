/* PSCorp core — helper, ikon, penyimpanan, jembatan native, API, sinkron, antrean, router. */
'use strict';
var CFG = window.KF_CONFIG || {};

/* ================= Helper ================= */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function el(tag, attrs) {
  var n = document.createElement(tag), kids = Array.prototype.slice.call(arguments, 2), k, v;
  attrs = attrs || {};
  for (k in attrs) {
    v = attrs[k];
    if (v == null || v === false || k === 'value') continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
    else if (k === 'checked') n.checked = !!v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  (function add(list) {
    list.forEach(function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) return add(c);
      n.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
  })(kids);
  if (attrs.value != null) n.value = attrs.value;
  return n;
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function rid(p) { return (p || 'f_') + Math.random().toString(36).slice(2, 7); }
function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40); }
var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
function pad(n) { return (n < 10 ? '0' : '') + n; }
function fmtDate(ms, withTime) {
  if (!ms) return '-';
  var d = new Date(Number(ms));
  return d.getDate() + ' ' + BULAN[d.getMonth()] + ' ' + d.getFullYear() + (withTime ? ' · ' + pad(d.getHours()) + '.' + pad(d.getMinutes()) + ' WIB' : '');
}
function fmtIso(iso) { if (!iso) return '-'; if (typeof iso === 'number' || /^\d{9,}$/.test(String(iso))) iso = isoDate(new Date(Number(iso))); var p = String(iso).split('-'); if (p.length < 3 || isNaN(Number(p[1]))) return String(iso); return Number(p[2]) + ' ' + BULAN[Number(p[1]) - 1] + ' ' + p[0]; }
function isoDate(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function ago(ms) {
  var s = (Date.now() - Number(ms)) / 1000;
  if (s < 60) return 'baru saja'; if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu'; return fmtDate(ms);
}
function fmtSize(b) { if (!Number(arguments[0])) return '0 KB'; b = Number(b) || 0; return b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function greeting() { var h = new Date().getHours(); return h < 11 ? 'Selamat pagi,' : h < 15 ? 'Selamat siang,' : h < 18 ? 'Selamat sore,' : 'Selamat malam,'; }
function initials(n) { return String(n || '?').split(/\s+/).map(function (x) { return x.charAt(0); }).join('').slice(0, 2).toUpperCase(); }
function stClass(s) { return 'st st-' + String(s || '').replace(/\s+/g, ''); }
function stChip(s, label) { return '<span class="' + stClass(s) + '">' + esc(label || s) + '</span>'; }

function toast(msg, type) {
  var t = el('div', { class: 'tst ' + (type || '') }, msg);
  $('#toast').append(t);
  setTimeout(function () { t.remove(); }, type === 'err' ? 4800 : 2600);
}
function modal(opt) {
  var box = el('div', { class: 'modal' + (opt.mini ? ' mini' : '') }, opt.title ? el('h3', null, opt.title) : null);
  if (opt.body) box.append(typeof opt.body === 'string' ? el('div', { html: opt.body }) : opt.body);
  var back = el('div', { class: 'mback' + (opt.mini ? ' center' : ''), onclick: function (e) { if (e.target === back && !opt.sticky) close(); } }, box);
  function close() { back.remove(); if (opt.onClose) opt.onClose(); }
  if (opt.actions) box.append(el('div', { class: 'mact' }, opt.actions.map(function (a) {
    return el('button', { class: 'btn ' + (a.cls || ''), type: 'button', onclick: function (ev) { a.onClick ? a.onClick(close, ev) : close(); } }, a.label);
  })));
  $('#modalRoot').append(back);
  return close;
}
/** Dialog konfirmasi bergaya aplikasi (pengganti confirm() bawaan browser). */
function confirmDlg(msg, ok, o) {
  o = o || {};
  var danger = o.danger != null ? o.danger : /tolak|batal|hapus|keluar|tinggalkan|nonaktif|reset|cabut/i.test(ok || '');
  return new Promise(function (res) {
    var done = false;
    modal({ mini: true, title: o.title || 'Konfirmasi', body: el('p', { class: 'cmsg' }, msg), onClose: function () { if (!done) res(false); },
      actions: [{ label: o.cancel || 'Batal' }, { label: ok || 'Ya, lanjutkan', cls: danger ? 'danger' : 'primary', onClick: function (c) { done = true; res(true); c(); } }] });
    var b = $('#modalRoot .mback:last-child .mact .btn:last-child'); if (b) setTimeout(function () { b.focus(); }, 30);
  });
}
/** Dialog isian singkat (mis. alasan). fields: [{key,label,type,required,value,options}] */
function formDlg(title, fields, okLabel) {
  return new Promise(function (res) {
    var vals = {}, done = false;
    var body = el('div', null, fields.map(function (f) {
      if (f.type === 'note') return el('div', { class: 'note warn', style: 'margin-bottom:12px;padding:10px 12px' }, f.text);
      vals[f.key] = f.value || '';
      var inp;
      if (f.type === 'select') inp = el('select', { onchange: function (e) { vals[f.key] = e.target.value; } }, f.options.map(function (o) { return el('option', { value: o[0], selected: o[0] === f.value }, o[1]); }));
      else if (f.type === 'textarea') inp = el('textarea', { placeholder: f.placeholder || '', oninput: function (e) { vals[f.key] = e.target.value; } });
      else if (f.type === 'checkbox') { vals[f.key] = !!f.value; return el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: !!f.value, onchange: function (e) { vals[f.key] = e.target.checked; } }), el('span', null, f.label)); }
      else inp = el('input', { type: f.type || 'text', value: f.value || '', placeholder: f.placeholder || '', oninput: function (e) { vals[f.key] = e.target.value; } });
      if (f.type === 'select' && f.options[0] && !f.value) vals[f.key] = f.options[0][0];
      return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, f.label, f.required ? el('span', { class: 'req' }, ' *') : null), f.help ? el('div', { class: 'help' }, f.help) : null, inp);
    }));
    modal({ title: title, body: body, onClose: function () { if (!done) res(null); }, actions: [{ label: 'Batal' }, { label: okLabel || 'Simpan', cls: 'primary', onClick: function (c) {
      var miss = fields.find(function (f) { return f.key && f.required && !String(vals[f.key] || '').trim(); });
      if (miss) return toast(miss.label + ' wajib diisi', 'err');
      done = true; res(vals); c();
    } }] });
  });
}
function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.t = btn.innerHTML; btn.innerHTML = '<span class="spin" style="width:18px;height:18px;border-width:2px"></span>'; } else if (btn.dataset.t) btn.innerHTML = btn.dataset.t; }
function loadingHtml() { return '<div class="loading"><div class="spin"></div></div>'; }
function emptyHtml(icon, text) { return '<div class="empty">' + ic(icon) + '<p>' + esc(text) + '</p></div>'; }

/* ================= Ikon (garis) ================= */
function ic(name, cls) { return '<svg class="i ' + (cls || '') + '" viewBox="0 0 256 256" aria-hidden="true"><path d="' + (ICON[name] || ICON.file) + '"/></svg>'; }
/** Ikon menu: garis saat tidak aktif, terisi (fill) saat aktif. */
function icNav(name) { return ic(name, 'r') + '<svg class="i f" viewBox="0 0 256 256" aria-hidden="true"><path d="' + (ICON_FILL[name] || ICON[name] || ICON.file) + '"/></svg>'; }
function bigIc(name) { return '<svg class="big" viewBox="0 0 256 256" aria-hidden="true"><path d="' + (BIG[name] || BIG.document) + '"/></svg>'; }
function icEl(name, cls) { return el('span', { html: ic(name, cls), style: 'display:contents' }); }

/* ================= Penyimpanan permanen ================= */
var LS = {
  get: function (k, d) { try { var v = localStorage.getItem('kf_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem('kf_' + k, JSON.stringify(v)); } catch (e) { console.warn('storage penuh', e); } },
  del: function (k) { try { localStorage.removeItem('kf_' + k); } catch (e) { /* abaikan */ } }
};

/* ================= Event bus ================= */
var Bus = { h: {}, on: function (n, f) { (this.h[n] = this.h[n] || []).push(f); }, off: function (n, f) { this.h[n] = (this.h[n] || []).filter(function (x) { return x !== f; }); }, emit: function (n, d) { (this.h[n] || []).forEach(function (f) { try { f(d); } catch (e) { console.error(e); } }); } };

/* ================= Jembatan native (Android / Windows) ================= */
var Native = (function () {
  var pending = {}, seq = 0, kind = window.PSAndroid ? 'android' : (window.chrome && window.chrome.webview ? 'windows' : null);
  function send(m) { var s = JSON.stringify(m); if (kind === 'android') window.PSAndroid.postMessage(s); else if (kind === 'windows') window.chrome.webview.postMessage(s); }
  window.__psNative = function (m) {
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
    if (m.event) return Bus.emit('native', m);
    var p = pending[m.id]; if (!p) return;
    if (m.progress != null) { if (p.onProgress) p.onProgress(m.progress); return; }
    delete pending[m.id];
    if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error || 'Perintah native gagal'));
  };
  if (kind === 'windows') window.chrome.webview.addEventListener('message', function (e) { window.__psNative(e.data); });
  return {
    kind: kind, available: !!kind,
    call: function (cmd, args, onProgress) {
      if (!kind) return Promise.reject(new Error('Fitur native tidak tersedia di browser'));
      return new Promise(function (resolve, reject) { var id = ++seq; pending[id] = { resolve: resolve, reject: reject, onProgress: onProgress }; send({ id: id, cmd: cmd, args: args || {} }); });
    }
  };
})();

/* ================= Sesi & meta perangkat ================= */

/* ================= Sesi & API ke GAS Keuangan ================= */
var S = { token: LS.get('token', null), device: LS.get('device', null), platform: Native.kind || 'web', fcm: '' };
if (!S.device) { S.device = (Native.kind || 'web') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); LS.set('device', S.device); }
function meta() { return { device: S.device, platform: S.platform, fcm: S.fcm, ua: navigator.userAgent.slice(0, 180) }; }

var API = {
  post: function (body) {
    if (!CFG.API_URL || CFG.API_URL.indexOf('__') === 0) return Promise.reject(Object.assign(new Error('URL API belum diatur (config.js)'), { network: true }));
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) { var x = new Error('Tidak ada koneksi ke server'); x.network = true; x.cause = e; throw x; });
  },
  call: function (action, payload) {
    return API.post({ action: action, token: S.token, payload: payload || {}, meta: meta() }).then(function (r) {
      if (r && r.ok) return r.data;
      var e = new Error((r && r.error) || 'Terjadi kesalahan'); e.code = r && r.code;
      if (e.code === 'AUTH' && action !== 'auth.login') App.logoutLocal(true);
      throw e;
    });
  },
  version: function () { return fetch(CFG.API_URL + '?api=v').then(function (r) { return r.json(); }).then(function (j) { return Number(j.v) || 0; }); }
};

/* ================= Data lokal & sinkron (seluruh data sesuai cakupan akun) ================= */
function emptyDb() { return { v: 0, me: null, cfg: {}, companies: [], periods: [], currentPeriod: '', reqs: [], bills: [], invoices: [], notifs: [], unread: 0, tasks: [], rev: 0 }; }
var DB = LS.get('db', null) || emptyDb();
var saveT = null;
function saveDb() { clearTimeout(saveT); saveT = setTimeout(function () { LS.set('db', DB); }, 150); }
function changed(what) { DB.rev++; saveDb(); Bus.emit('data', what || 'all'); }
function role() { return DB.me ? DB.me.finRole : ''; }
function comp(id) { return DB.companies.find(function (c) { return c.id === id; }) || null; }
function compName(id) { var c = comp(id); return c ? c.name : '-'; }
function billById(id) { return DB.bills.find(function (b) { return b.id === id; }) || null; }
function invById(id) { return DB.invoices.find(function (i) { return i.id === id; }) || null; }
function reqById(id) { return DB.reqs.find(function (r) { return r.id === id; }) || null; }

var Sync = {
  running: null,
  setDot: function (st) { var d = $('#syncDot'); if (d) d.className = 'sync ' + (st || ''); },
  run: function () {
    if (!S.token) return Promise.resolve();
    if (Sync.running) return Sync.running;
    Sync.setDot('busy');
    Sync.running = API.call('sync', {}).then(function (d) {
      ['me', 'cfg', 'companies', 'periods', 'currentPeriod', 'reqs', 'bills', 'invoices', 'notifs', 'unread', 'tasks', 'ps', 'admins', 'finAdmins'].forEach(function (k) { if (d[k] !== undefined) DB[k] = d[k]; });
      DB.v = Number(d.v) || DB.v;
      Sync.setDot(''); $('#offline').hidden = true;
      changed('sync');
    }).catch(function (e) { Sync.setDot(e.network ? 'err' : ''); if (e.network) $('#offline').hidden = false; throw e; })
      .finally(function () { Sync.running = null; });
    return Sync.running;
  },
  check: function () {
    if (!S.token || document.visibilityState !== 'visible') return;
    API.version().then(function (v) { $('#offline').hidden = true; if (v > DB.v) Sync.run().catch(function () {}); }).catch(function () { $('#offline').hidden = false; });
  }
};
window.addEventListener('online', function () { $('#offline').hidden = true; Sync.check(); });

/** Jalankan aksi ke server lalu sinkron; tombol dikunci selama proses. */
function act(btn, action, payload, okMsg) {
  busy(btn, true);
  return API.call(action, payload).then(function (r) { if (okMsg) toast(okMsg); return Sync.run().catch(function () {}).then(function () { return r; }); })
    .catch(function (e) { toast(e.message, 'err'); throw e; }).finally(function () { busy(btn, false); });
}

/** Simpan/buka berkas base64 dari server (PDF invoice, bukti bayar, Excel). */
function openFile(f) {
  if (Native.available) return Native.call('saveFile', { name: f.name, mime: f.mime, parts: [f.data] }).catch(function (e) { if (!/Dibatalkan/.test(e.message)) toast(e.message, 'err'); });
  var bin = atob(f.data), arr = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  var url = URL.createObjectURL(new Blob([arr], { type: f.mime }));
  var a = el('a', { href: url, download: f.name, target: '_blank', rel: 'noopener' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
}

/* ================= Format ================= */
function rp(n) { var v = Math.round(Number(n) || 0); return (v < 0 ? '-' : '') + 'Rp ' + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
var BULAN_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function periodLabel(key) { return key ? BULAN_FULL[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4) : '-'; }
var BILL_ST = { menunggu: ['wait', 'Menunggu persetujuan'], disetujui: ['ok', 'Disetujui'], ditolak: ['bad', 'Ditolak'], batal: ['off', 'Dibatalkan'] };
var INV_ST = { terkirim: ['wait', 'Belum dibayar'], verifikasi: ['info', 'Bukti diperiksa'], lunas: ['ok', 'Lunas'], batal: ['off', 'Dibatalkan'] };
function chip(map, s) { var x = map[s] || ['off', s]; return '<span class="kst kst-' + x[0] + '">' + esc(x[1]) + '</span>'; }
/** Status pembayaran gabungan sebuah tagihan. */
function billPay(b) {
  var invs = DB.invoices.filter(function (i) { return i.billId === b.id && i.status !== 'batal'; });
  var paid = invs.filter(function (i) { return i.status === 'lunas'; }).reduce(function (a, i) { return a + i.amount; }, 0);
  return { invs: invs, paid: paid, invoiced: invs.reduce(function (a, i) { return a + i.amount; }, 0), lunas: b.status === 'disetujui' && paid >= b.total && b.total > 0 };
}

/* ================= Router (keep-alive) ================= */
var Router = {
  routes: [], views: {}, cur: null,
  add: function (re, page) { Router.routes.push([re, page]); },
  path: function () { return (location.hash || '').replace(/^#\/?/, '') || ''; },
  go: function (p) { if (Router.path() === p) Router.render(); else location.hash = '#/' + p; },
  render: function () {
    var path = Router.path();
    if (!path) return Router.go(App.home());
    var hit = null;
    for (var i = 0; i < Router.routes.length; i++) { var m = path.match(Router.routes[i][0]); if (m) { hit = { page: Router.routes[i][1], params: m.slice(1).map(function (x) { return x == null ? '' : decodeURIComponent(x); }) }; break; } }
    if (!hit) return Router.go(App.home());
    var pg = hit.page;
    if (!pg.pub && !S.token) return Router.go('login');
    if (pg.pub && S.token) return Router.go(App.home());
    if (pg.roles && pg.roles.indexOf(role()) < 0) { toast('Menu ini tidak tersedia untuk peran Anda', 'err'); return Router.go(App.home()); }
    document.body.classList.toggle('auth', !!pg.pub);
    if (Router.cur && Router.cur.el) { Router.cur.el.hidden = true; if (!Router.cur.page.keep) { Router.cur.el.remove(); delete Router.views[Router.cur.key]; } }
    var v = Router.views[path];
    if (!v) { v = { key: path, page: pg, params: hit.params, el: el('section', { class: 'view', 'data-route': path }), rev: -1 }; $('#views').append(v.el); Router.views[path] = v; }
    v.el.hidden = false; Router.cur = v;
    App.nav(path);
    if (v.rev !== DB.rev || !pg.keep) Router.paint(v);
    if (!pg.keep) window.scrollTo(0, 0);
  },
  paint: function (v) {
    v.rev = DB.rev;
    try { v.page.render(v.el, v.params, v); } catch (e) { console.error(e); v.el.innerHTML = emptyHtml('alert', e.message); }
  },
  refresh: function () { var v = Router.cur; if (v && v.page.live !== false && v.rev !== DB.rev && !v.page.pub) Router.paint(v); },
  reset: function () { Object.keys(Router.views).forEach(function (k) { Router.views[k].el.remove(); }); Router.views = {}; Router.cur = null; }
};
Bus.on('data', function () { App.badges(); Router.refresh(); });
window.addEventListener('hashchange', function () { Router.render(); });
/* ---------- Baris chip (filter/tab) bisa digeser: chip terpilih selalu terlihat ----------
 * Halaman menggambar ulang barisnya setelah chip ditekan, sehingga geseran kembali ke awal dan chip
 * terpilih yang ada di ujung kanan "hilang". Setelah setiap gambar ulang / klik, baris digeser ke chip aktif. */
var ChipKeep = (function () {
  var last = {};   // posisi geser terakhir per halaman+urutan baris
  function key(row) {
    var view = row.closest('.view'), rows = view ? Array.prototype.slice.call(view.querySelectorAll('.chips')) : [];
    return (view ? view.id || view.dataset.route || '' : '') + ':' + rows.indexOf(row);
  }
  function reveal(row, smooth) {
    if (!row || row.scrollWidth <= row.clientWidth + 2) return;
    var on = row.querySelector('.chip.on'), k = key(row);
    if (last[k] !== undefined && !smooth) row.scrollLeft = last[k];      // pulihkan posisi sebelumnya dulu
    if (on) {
      var l = on.offsetLeft - row.offsetLeft, r = l + on.offsetWidth, pad = 16;
      var target = l - pad < row.scrollLeft ? l - pad : r + pad > row.scrollLeft + row.clientWidth ? r + pad - row.clientWidth : null;
      if (target !== null) { if (smooth && row.scrollTo) row.scrollTo({ left: Math.max(0, target), behavior: 'smooth' }); else row.scrollLeft = Math.max(0, target); }
    }
    last[k] = row.scrollLeft;
  }
  function scan(root) { Array.prototype.forEach.call((root || document).querySelectorAll('.chips'), function (r) { if (!r._ck) { r._ck = 1; r.addEventListener('scroll', function () { last[key(r)] = r.scrollLeft; }, { passive: true }); reveal(r); } }); }
  var pending = false;
  function later() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; scan(); }); }
  document.addEventListener('DOMContentLoaded', function () {
    var views = document.getElementById('views') || document.body;
    new MutationObserver(later).observe(views, { childList: true, subtree: true });
    later();
  });
  // halaman yang hanya mengganti kelas "on" tanpa menggambar ulang
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('.chips .chip'); if (!c) return;
    setTimeout(function () { var row = c.isConnected ? c.parentNode : null; if (row) reveal(row, true); }, 0);
  }, true);
  return { reveal: reveal, scan: scan };
})();
