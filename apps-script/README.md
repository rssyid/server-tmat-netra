# Panduan Pemicu Harian Google Apps Script

Penjadwal bawaan `schedule` pada GitHub Actions bisa tertunda berjam-jam saat antrean global padat. Google Apps Script memicu `workflow_dispatch` GitHub secara langsung dan gratis menggunakan akun Google Anda sekitar pukul 06.10 hingga 06.25 WIB setiap pagi (ditambah cadangan pukul 06.45 WIB dengan pengaman anti-dobel).

## Langkah 1: Buat Fine-Grained Token GitHub

1. Buka [halaman pembuatan Fine-Grained Token GitHub](https://github.com/settings/personal-access-tokens/new).
2. Isi **Token name**, misalnya `apps-script-tmat-trigger`.
3. Pilih **Expiration** (misalnya 1 tahun atau sesuai kebijakan Anda).
4. Pada **Repository access**, pilih **Only select repositories**, lalu pilih **`rssyid/tmat-monitor`**.
5. Pada **Repository permissions**, ubah **Actions** menjadi **Read and write** (yang lain biarkan No access).
6. Klik **Generate token**, lalu salin token yang muncul.

## Langkah 2: Tempel Script di Google Apps Script

1. Buka [Google Apps Script](https://script.google.com/) menggunakan akun Google Anda (`rasyid.dalimunthe@gmail.com`).
2. Klik **New project** dan beri nama proyek, misalnya `Pemicu Laporan TMAT`.
3. Hapus isi awal pada `Code.gs`, lalu salin seluruh isi file `trigger_tmat.gs` ke dalamnya dan simpan (`Ctrl+S`).

## Langkah 3: Simpan Token di Properti Skrip

1. Klik ikon **Project Settings** (ikon roda gigi di menu kiri).
2. Gulir ke bagian **Script Properties**, lalu klik **Add script property**.
3. Isi **Property**: `GITHUB_PAT` dan **Value**: tempel token GitHub dari Langkah 1, lalu klik **Save script properties**.

## Langkah 4: Pasang Jadwal dan Uji Koneksi

1. Kembali ke menu **Editor** (`</>`).
2. Di daftar pilihan fungsi di bagian atas editor, pilih **`setupDailyTrigger`**, lalu klik **Run** (izinkan akses saat Google meminta persetujuan pertama kali).
3. Setelah selesai, pilih fungsi **`testTriggerConnection`**, lalu klik **Run**.
4. Periksa tab **Actions** di `https://github.com/rssyid/tmat-monitor/actions`: run baru berstatus sukses akan muncul dalam ~20 detik tanpa mengirim email maupun mengubah branch `state`.
