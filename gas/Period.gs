/**
 * Period.gs — periode tahun kerja Januari–Desember dengan cut off bulanan.
 * Tanggal cut off tiap bulan ditentukan Superadmin sesuai kesepakatan (boleh berbeda tiap bulan, boleh lewat
 * awal bulan berikutnya). Cut off Desember = penutupan tahun kerja.
 *
 * Aturan periode sebuah tagihan (dicap saat dibuat atau direvisi):
 *  - tanggal hari itu ≤ cut off bulan sebelumnya  → periode bulan sebelumnya (cut off yang mundur ke awal bulan)
 *  - tanggal hari itu > cut off bulan ini          → periode bulan berikutnya
 *  - selain itu                                    → periode bulan ini
 * Periode "ditutup" bila cut off-nya sudah diisi dan sudah terlewati; tagihan baru/revisi masuk periode yang masih terbuka.
 */
function ymd_(ms) { return Utilities.formatDate(new Date(Number(ms)), tz_(), 'yyyy-MM-dd'); }
function monthKey_(y, m) { return y + '-' + (m < 10 ? '0' : '') + m; }
function shiftKey_(key, delta) {
  let y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)) + delta;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  return monthKey_(y, m);
}
function cutoffOf_(key) {
  const p = findBy_('Periods', 'id', key);
  return p && p.cutoff ? String(p.cutoff) : '';
}
function periodOf_(ms) {
  const d = ymd_(ms || Date.now()), mk = d.slice(0, 7);
  const prev = shiftKey_(mk, -1), cPrev = cutoffOf_(prev), cNow = cutoffOf_(mk);
  if (cPrev && d <= cPrev) return prev;
  if (cNow && d > cNow) return shiftKey_(mk, 1);
  return mk;
}
function isClosed_(key) {
  const c = cutoffOf_(key);
  return !!c && ymd_(Date.now()) > c;
}
const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function periodLabel_(key) { return key ? BULAN_ID[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4) : '-'; }

function periodsOut_() {
  return readAll_('Periods').map(function (p) {
    return { id: p.id, year: Number(p.year), month: Number(p.month), cutoff: String(p.cutoff || ''), setByName: p.setByName, setAt: Number(p.setAt) || 0, closed: isClosed_(p.id) };
  });
}

/** payload: {year, month, cutoff:'yyyy-MM-dd' | ''} — khusus Superadmin. */
function hPeriodSave_(p, ctx) {
  const y = Number(p.year), m = Number(p.month);
  if (!(y >= 2020 && y <= 2100) || !(m >= 1 && m <= 12)) throw err_('Periode tidak valid');
  const key = monthKey_(y, m);
  const cutoff = str_(p.cutoff, 10);
  if (cutoff && !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) throw err_('Tanggal cut off tidak valid');
  if (isClosed_(key)) throw err_('Periode ' + periodLabel_(key) + ' sudah ditutup (cut off terlewati), tidak bisa diubah');
  if (cutoff) {
    const start = key + '-01', limit = shiftKey_(key, 1) + '-15';
    if (cutoff < start || cutoff > limit) throw err_('Cut off ' + periodLabel_(key) + ' harus antara 1 ' + BULAN_ID[m - 1] + ' dan 15 ' + BULAN_ID[m % 12] + '.');
    const prev = cutoffOf_(shiftKey_(key, -1)), next = cutoffOf_(shiftKey_(key, 1));
    if (prev && cutoff <= prev) throw err_('Cut off harus setelah cut off bulan sebelumnya (' + prev + ')');
    if (next && cutoff >= next) throw err_('Cut off harus sebelum cut off bulan berikutnya (' + next + ')');
    if (cutoff < ymd_(Date.now())) throw err_('Tanggal cut off sudah lewat. Pilih hari ini atau tanggal setelahnya.');
  }
  return withLock_(function () {
    const row = findBy_('Periods', 'id', key);
    const rec = { id: key, year: y, month: m, cutoff: cutoff, setByName: ctx.user.name, setAt: Date.now() };
    if (row) { Object.assign(row, rec); update_('Periods', row); } else insert_('Periods', rec);
    log_(ctx.user.id, 'period.save', key + ' ' + (cutoff || '(dikosongkan)'));
    if (cutoff) {
      const title = m === 12 ? 'Cut off akhir tahun ' + y : 'Cut off ' + periodLabel_(key);
      notifyRoles_(['admin', 'direktur'], null, title, 'Cut off ' + periodLabel_(key) + ' ditetapkan ' + fmtDate_(Date.parse(cutoff + 'T12:00:00+07:00')) +
        '. Tagihan untuk periode ini harus dibuat paling lambat tanggal tersebut.', 'periods');
    }
    return periodsOut_();
  });
}
