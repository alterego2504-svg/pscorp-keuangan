/**
 * Notify.gs — notifikasi di aplikasi + email antrean (jatah email milik akun Keuangan, terpisah dari PSCorp).
 */
function unitUsers_(companyId, which) {
  return readAll_('PsUsers').filter(function (u) {
    if (u.status !== 'active' || u.companyId !== companyId) return false;
    return which === 'dir' ? DIR_ROLES.indexOf(u.role) >= 0 : isFinAdmin_(u);
  });
}

/**
 * Pihak terkait tagihan:
 *  owner    = admin keuangan unit penagih     ownerDir = direktur unit penagih
 *  payer    = admin keuangan unit penerima (unit pengaju + unit penyetuju)
 *  approver = direktur unit penyetuju (menyetujui tagihan)
 */
function billParties_(b, sides) {
  const m = {};
  const add = function (list) { list.forEach(function (u) { m[u.id] = u; }); };
  sides.forEach(function (s) {
    if (s === 'owner') add(unitUsers_(b.ownerId, 'admin'));
    if (s === 'ownerDir') add(unitUsers_(b.ownerId, 'dir'));
    if (s === 'payer') { add(unitUsers_(b.companyId, 'admin')); if (b.approverId !== b.companyId) add(unitUsers_(b.approverId, 'admin')); }
    if (s === 'approver') add(unitUsers_(b.approverId, 'dir'));
  });
  return Object.keys(m).map(function (k) { return m[k]; });
}

function notifyUsers_(users, title, body, link, actorId) {
  const now = Date.now();
  const set = getSettings_();
  users.filter(function (u) { return u.id !== actorId; }).forEach(function (u) {
    insert_('Notifications', { id: uid_('N'), userId: u.id, title: str_(title, 150), body: str_(body, 500), link: link || '', read: false, createdAt: now });
    if (isTrue_(set.emailOn) && u.email) queueMail_(u.email, title, body, link);
  });
}

function notifyBill_(b, title, body, sides, actorId) { notifyUsers_(billParties_(b, sides), title, body, 'bill/' + b.id, actorId); }

/** Ke semua pemegang peran Keuangan tertentu (opsional dibatasi satu unit). */
function notifyRoles_(roles, companyId, title, body, link) {
  const users = readAll_('PsUsers').filter(function (u) { return (!companyId || u.companyId === companyId) && roles.indexOf(finRole_(u)) >= 0; });
  notifyUsers_(users, title, body, link);
}

function queueMail_(to, subject, body, link) {
  const set = getSettings_();
  const html = '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e3e8f0;border-radius:12px;padding:22px">' +
    '<div style="font-weight:bold;color:#1e3a6e;font-size:17px;margin-bottom:10px">' + esc_(set.appName) + '</div>' +
    '<div style="font-size:15px;font-weight:bold;margin-bottom:6px">' + esc_(subject) + '</div>' +
    '<div style="font-size:14px;color:#334;line-height:1.5">' + esc_(body) + '</div>' +
    '<div style="font-size:12px;color:#889;margin-top:18px">Buka aplikasi Keuangan PSCorp untuk melihat rinciannya.</div></div>';
  insert_('MailQueue', { id: uid_('M'), to: to, subject: '[Keuangan PSCorp] ' + subject, html: html, createdAt: Date.now(), sentAt: '', error: '' });
}

/** Kirim antrean email sesuai sisa kuota harian; sisanya dikirim pada putaran berikutnya. */
function flushMail_() {
  const pending = readAll_('MailQueue').filter(function (m) { return !m.sentAt && !m.error; });
  if (!pending.length) return 0;
  let left = 0;
  try { left = MailApp.getRemainingDailyQuota(); } catch (e) { left = 0; }
  let sent = 0;
  pending.slice(0, Math.max(0, left)).forEach(function (m) {
    try { MailApp.sendEmail({ to: m.to, subject: m.subject, htmlBody: m.html }); m.sentAt = Date.now(); sent++; }
    catch (e) { m.error = String(e.message || e).slice(0, 200); }
    update_('MailQueue', m);
  });
  return sent;
}

function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

function notifsOf_(userId) {
  return readAll_('Notifications').filter(function (n) { return n.userId === userId; })
    .sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }).slice(0, 80)
    .map(function (n) { return { id: n.id, title: n.title, body: n.body, link: n.link, read: isTrue_(n.read), createdAt: Number(n.createdAt) }; });
}

function hNotifRead_(p, ctx) {
  const ids = Array.isArray(p.ids) ? p.ids : null;
  withLock_(function () {
    readAll_('Notifications').filter(function (n) { return n.userId === ctx.user.id && !isTrue_(n.read) && (!ids || ids.indexOf(n.id) >= 0); })
      .forEach(function (n) { n.read = true; update_('Notifications', n); });
  });
  return true;
}
