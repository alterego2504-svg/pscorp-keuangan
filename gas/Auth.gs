/**
 * Auth.gs — login memakai akun PSCorp (username & password yang sama), dibaca dari salinan PsUsers.
 * Ganti password tetap dilakukan di PSCorp. Sesi Keuangan disimpan terpisah di spreadsheet Keuangan.
 *
 * Hak akses Keuangan:
 *  - superadmin (PSCorp)          → Superadmin Keuangan
 *  - dir_uk / dir_uu              → Direktur unitnya (menyetujui tagihan yang diterima unitnya)
 *  - admin_uk / admin_uu          → Admin keuangan unitnya. Bila Superadmin menunjuk admin tertentu untuk
 *                                   suatu unit (FinAdmins), hanya admin terpilih yang boleh masuk.
 *  - peran lain                   → tidak punya akses
 */
const DIR_ROLES = ['dir_uk', 'dir_uu'];
const ADMIN_ROLES = ['admin_uk', 'admin_uu'];

function hashPw_(pw, salt) {
  let h = String(pw);
  for (let i = 0; i < 300; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + h, Utilities.Charset.UTF_8));
  }
  return h;
}
function newToken_() { return 'k' + (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
function sessionMs_() { return Math.max(1, Number(getSettings_().sessionDays) || 60) * 86400000; }

function psUser_(id) { return findBy_('PsUsers', 'id', id); }
function company_(id) { return findBy_('PsCompanies', 'id', id); }

/** Admin keuangan terpilih untuk unit; kosong = semua admin unit itu. */
function finAdminIds_(companyId) {
  return readAll_('FinAdmins').filter(function (a) { return a.companyId === companyId; }).map(function (a) { return a.userId; });
}
function isFinAdmin_(u) {
  if (ADMIN_ROLES.indexOf(u.role) < 0) return false;
  const ids = finAdminIds_(u.companyId);
  return !ids.length || ids.indexOf(u.id) >= 0;
}

/** Peran Keuangan untuk akun PSCorp; null = tidak punya akses. */
function finRole_(u) {
  if (!u || u.status !== 'active') return null;
  if (u.role === 'superadmin') return 'superadmin';
  if (DIR_ROLES.indexOf(u.role) >= 0) return 'direktur';
  if (isFinAdmin_(u)) return 'admin';
  return null;
}

function pubUser_(u) {
  const c = company_(u.companyId) || {};
  return { id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, finRole: finRole_(u), companyId: u.companyId || '',
    companyName: c.name || '', companyCode: c.code || '', companyType: c.type || '' };
}

function hLogin_(p, ctx) {
  const username = str_(p.username, 60).toLowerCase();
  const cache = CacheService.getScriptCache();
  const fk = 'fail_' + username;
  const fails = Number(cache.get(fk) || 0);
  if (fails >= 5) throw err_('Terlalu banyak percobaan gagal. Coba lagi 10 menit lagi.');
  const find = function () { return readAll_('PsUsers').find(function (x) { return String(x.username).toLowerCase() === username; }); };
  let u = find();
  // akun baru atau password baru saja diganti di PSCorp → ambil ulang daftar akun sekali
  if (!u || hashPw_(p.password || '', u.salt) !== u.passHash) {
    try { psSync_('users'); u = find(); } catch (e) { /* PSCorp belum terhubung */ }
  }
  if (!u && !psId_()) throw err_('Aplikasi Keuangan belum terhubung ke PSCorp. Superadmin: jalankan setPsDb() di editor Apps Script.');
  if (!u || hashPw_(p.password || '', u.salt) !== u.passHash) {
    cache.put(fk, String(fails + 1), 600);
    throw err_('Username atau password salah (gunakan akun PSCorp)');
  }
  if (u.status !== 'active') throw err_('Akun dinonaktifkan di PSCorp.');
  if (!finRole_(u)) {
    throw err_(ADMIN_ROLES.indexOf(u.role) >= 0 ? 'Akun Anda belum ditunjuk sebagai admin keuangan unit ini. Hubungi Superadmin.'
      : 'Aplikasi Keuangan hanya untuk Direktur, Admin, dan Superadmin.');
  }
  cache.remove(fk);
  const m = ctx.meta || {};
  return withLock_(function () {
    const now = Date.now();
    const sess = { token: newToken_(), userId: u.id, createdAt: now, expiresAt: now + sessionMs_(), lastSeen: now,
      platform: str_(m.platform || 'web', 20), device: str_(m.device, 80), ua: str_(m.ua, 200), revoked: false };
    insert_('Sessions', sess);
    log_(u.id, 'login', sess.platform);
    return { token: sess.token, user: pubUser_(u) };
  });
}

function authenticate_(token) {
  if (!token) throw err_('Silakan login terlebih dahulu', 'AUTH');
  const cache = CacheService.getScriptCache();
  const key = 's_' + token;
  let s = null;
  const c = cache.get(key);
  if (c) s = JSON.parse(c);
  if (!s) s = findBy_('Sessions', 'token', token);
  const now = Date.now();
  if (!s || isTrue_(s.revoked) || Number(s.expiresAt) < now) { cache.remove(key); throw err_('Sesi berakhir, silakan login ulang', 'AUTH'); }
  const u = psUser_(s.userId);
  if (!u || !finRole_(u)) { cache.remove(key); throw err_('Akun tidak lagi memiliki akses Keuangan', 'AUTH'); }
  if (now - Number(s.lastSeen || 0) > 10 * 60 * 1000) {
    const row = findBy_('Sessions', 'token', token);
    if (row) { row.lastSeen = now; row.expiresAt = now + sessionMs_(); update_('Sessions', row); s = row; }
  }
  cache.put(key, JSON.stringify(s), 300);
  return { user: Object.assign({}, u, { finRole: finRole_(u) }), session: s };
}

function hLogout_(p, ctx) {
  const s = findBy_('Sessions', 'token', ctx.token);
  if (s) { s.revoked = true; update_('Sessions', s); }
  CacheService.getScriptCache().remove('s_' + ctx.token);
  return true;
}
