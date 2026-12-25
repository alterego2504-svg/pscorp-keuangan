# Keuangan PSCorp

Aplikasi pencatatan & penagihan internal untuk pengajuan PSCorp yang sudah **Proses/Selesai**.
Berjalan di akun Google terpisah; data PSCorp hanya **dibaca** (akses Pelihat) dan tidak pernah diubah.

## Pasang (Tahap 1: PWA)
1. Di akun Google Keuangan, buat proyek Apps Script baru, tempel isi `Keuangan-Code.gs`.
2. Jalankan fungsi `setup()` sekali (izinkan akses).
3. Bagikan spreadsheet utama PSCorp ke akun Keuangan sebagai **Pelihat**.
4. Jalankan `setPsDb("URL spreadsheet PSCorp")` dari editor → sinkron pertama.
5. Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone) → salin URL `/exec`.
6. Repo GitHub `pscorp-keuangan`: unggah isi folder ini, isi Secret `GAS_URL`, aktifkan Settings → Pages → Source: GitHub Actions.
7. Buka `https://<akun>.github.io/pscorp-keuangan/` dan masuk dengan akun PSCorp.
