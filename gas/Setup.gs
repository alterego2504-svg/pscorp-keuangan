/**
 * Setup.gs — jalankan setup() SEKALI dari editor Apps Script di akun Google Keuangan.
 * Membuat spreadsheet & folder Keuangan, lalu trigger sinkron PSCorp tiap 30 menit.
 * Setelah itu: Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone) → salin URL /exec.
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('FIN_DB_ID');
  if (!id) {
    const book = SpreadsheetApp.create('Keuangan PSCorp – Database');
    id = book.getId();
    props.setProperty('FIN_DB_ID', id);
  }
  _ss = null;
  Object.keys(SHEETS).forEach(function (n) { sheet_(n); });
  // hapus sheet bawaan kosong
  try { const s1 = ss_().getSheetByName('Sheet1') || ss_().getSheetByName('Lembar1'); if (s1 && ss_().getSheets().length > 1) ss_().deleteSheet(s1); } catch (e) { /* abaikan */ }
  finFolder_();
  installTriggers_();
  Logger.log('Keuangan siap. Spreadsheet: ' + ss_().getUrl());
  Logger.log('Langkah berikut: isi ID spreadsheet PSCorp di aplikasi (Pengaturan) atau jalankan setPsDb("URL spreadsheet PSCorp").');
}

/** Bisa dijalankan dari editor: setPsDb('https://docs.google.com/spreadsheets/d/XXXX/edit') lalu sinkron pertama. */
function setPsDb(url) {
  setPsDb_(url);
  Logger.log('Terhubung ke PSCorp. Hasil sinkron: ' + JSON.stringify(psSync_()));
}

function installTriggers_() {
  const have = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  if (have.indexOf('psSyncJob') < 0) ScriptApp.newTrigger('psSyncJob').timeBased().everyMinutes(30).create();
}
