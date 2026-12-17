# Panduan Pemicu Google Apps Script dan Bot Telegram

Google Apps Script bekerja gratis menggunakan akun Google Anda untuk dua tugas:
1. Menjalankan laporan pagi otomatis sekitar pukul 06.15 WIB setiap hari (ditambah cadangan pukul 06.45 WIB dengan pengaman anti-dobel).
2. Menerima perintah dan klik menu bertingkat dari bot Telegram Anda kapan saja.

---

## Bagian 1: Jadwal Pagi Otomatis (Sudah Berjalan jika Pernah Setup Sebelumnya)

Jika Anda sudah pernah memasang `trigger_tmat.gs` sebelumnya, cukup perbarui kode `Code.gs` dan lanjutkan ke Bagian 2. Jika belum pernah sama sekali, ikuti empat langkah ini.

### Langkah 1: Buat Token GitHub (Fine-Grained PAT)

1. Buka [halaman pembuatan token baru GitHub](https://github.com/settings/personal-access-tokens/new).
2. Isi **Token name**, misalnya `apps-script-tmat-trigger`.
3. Pilih **Expiration**, misalnya 1 tahun.
4. Pada bagian **Repository access**, pilih **Only select repositories**, lalu pilih `rssyid/tmat-monitor`.
5. Pada bagian **Repository permissions**, ubah **Actions** menjadi **Read and write** (bagian lain biarkan No access).
6. Pilih **Generate token**, lalu salin token tersebut.

### Langkah 2: Tempel Kode ke Google Apps Script

1. Buka [Google Apps Script](https://script.google.com/) menggunakan akun Google Anda (`rasyid.dalimunthe@gmail.com`).
2. Pilih **New project** dan beri nama proyek, misalnya `Pemicu Laporan TMAT`.
3. Hapus semua kode bawaan pada file `Code.gs`, salin seluruh isi file `apps-script/trigger_tmat.gs` ke dalamnya, lalu simpan (`Ctrl+S`).

### Langkah 3: Simpan Token GitHub di Script Properties

1. Pilih ikon **Project Settings** (roda gigi di panel kiri).
2. Gulir ke bagian **Script Properties**, lalu pilih **Add script property**.
3. Isi **Property** dengan `GITHUB_PAT` dan **Value** dengan token GitHub dari Langkah 1, lalu pilih **Save script properties**.

### Langkah 4: Pasang Jadwal Harian

1. Kembali ke menu **Editor** (`</>`).
2. Pada daftar fungsi di bilah atas editor, pilih `setupDailyTrigger`, lalu pilih **Run** dan izinkan akses saat Google meminta persetujuan pertama kali.
3. Pilih `testTriggerConnection`, lalu pilih **Run**.
4. Cek tab **Actions** pada repositori GitHub Anda: run uji coba berstatus sukses akan muncul sekitar 20 detik kemudian tanpa mengirim email maupun pesan Telegram.

---

## Bagian 2: Setup Bot Telegram dan Menu Bertingkat dari Nol

### Langkah 1: Buat Bot Baru di Telegram

1. Buka aplikasi Telegram, cari akun resmi bernama `@BotFather` (bertanda centang biru).
2. Ketuk **Start** lalu kirim perintah `/newbot`.
3. Ketik nama tampilan bot, misalnya `Pantauan TMAT KPN`.
4. Ketik username bot (harus berakhiran `bot` dan unik), misalnya `tmat_kpn_monitor_bot`.
5. `@BotFather` akan mengirim pesan berisi **token akses HTTP API**. Simpan token tersebut dengan aman dan jangan bagikan ke orang lain atau kirim ke chat umum.

### Langkah 2: Dapatkan Chat ID Telegram Penerima Laporan Otomatis

Semua user Telegram dapat langsung memakai bot untuk `/menu`, `/cek`, dan `/data7`. Namun Anda tetap butuh Chat ID penerima laporan pagi otomatis (jadwal harian GitHub Actions):

1. Cari bot baru yang baru saja Anda buat di Telegram (lewat link `t.me/<username_bot>` dari pesan `@BotFather`), lalu ketuk **Start**.
2. Buka tab baru di browser dan kunjungi `https://api.telegram.org/bot<TOKEN_BOT_ANDA>/getUpdates` (ganti `<TOKEN_BOT_ANDA>` dengan token dari Langkah 1).
3. Cari bagian `"chat":{"id":123456789,...}`. Angka di setelah `"id":` itulah `TELEGRAM_CHAT_ID` Anda. Jika hasilnya masih kosong `{"ok":true,"result":[]}`, kirim sembarang pesan teks misalnya `halo` ke bot Anda lalu muat ulang halaman browser.
4. Sebagai alternatif yang lebih mudah tanpa melihat JSON, Anda bisa melewati langkah ini sebentar dan memakai perintah `/id` atau `/bantuan` ke bot setelah Langkah 5 selesai; bot akan langsung menampilkan angka Chat ID Anda.

### Langkah 3: Tambahkan Secret Telegram di GitHub

1. Buka [pengaturan Secrets Actions di GitHub](https://github.com/rssyid/tmat-monitor/settings/secrets/actions).
2. Pilih **New repository secret**.
3. Isi **Name** dengan `TELEGRAM_BOT_TOKEN` dan **Secret** dengan token bot dari Langkah 1, lalu pilih **Add secret**.
4. Pilih **New repository secret** lagi.
5. Isi **Name** dengan `TELEGRAM_CHAT_ID` dan **Secret** dengan angka Chat ID dari Langkah 2, lalu pilih **Add secret**.

### Langkah 4: Perbarui Kode dan Isi Properti di Google Apps Script

1. Buka proyek **Pemicu Laporan TMAT** di [Google Apps Script](https://script.google.com/).
2. Ganti seluruh isi `Code.gs` dengan isi terbaru file `apps-script/trigger_tmat.gs`, lalu simpan (`Ctrl+S`).
3. Buka **Project Settings** > **Script Properties** > **Edit script properties**.
4. Tambahkan properti berikut:
   - `TELEGRAM_BOT_TOKEN`: token bot dari Langkah 1
   - `REFRESH_PIN`: kode PIN rahasia **6 digit angka** (misalnya `482910`) untuk mengunci perintah dan menu `/segarkan` serta `/kirim_semua` agar tidak bisa dijalankan sembarang user
   - `TELEGRAM_CHAT_ID`: (opsional di Apps Script) angka Chat ID dari Langkah 2 (jika lebih dari satu penerima, pisahkan dengan tanda koma)
5. Pilih **Save script properties**.

### Langkah 5: Deploy Sebagai Web App

Agar Telegram dapat mengirim klik tombol dan perintah Anda ke Google Apps Script secara gratis:

1. Di pojok kanan atas editor Apps Script, pilih **Deploy** > **New deployment**.
2. Di sebelah **Select type**, pilih ikon roda gigi, lalu pilih **Web app**.
3. Isi **Description**, misalnya `Webhook Telegram TMAT`.
4. Pada **Execute as**, pilih **Me**.
5. Pada **Who has access**, pilih **Anyone**.
6. Pilih **Deploy** (izinkan akses jika Google meminta otorisasi ulang).
7. Salin **Web app URL** yang berakhiran `/exec`.
8. Buka kembali **Project Settings** > **Script Properties**, tambahkan properti baru bernama `WEB_APP_URL`, isi nilainya dengan URL `/exec` tersebut, lalu pilih **Save script properties**.

### Langkah 6: Daftarkan Webhook dan Menu Perintah Telegram

1. Kembali ke **Editor** (`</>`).
2. Pada daftar pilihan fungsi di bagian atas, pilih `setupTelegramWebhook`, lalu pilih **Run**.
3. Pastikan pada panel **Execution log** muncul tulisan `Hasil setWebhook ok=true` dan `Hasil setMyCommands ok=true`.

### Langkah 7: Uji Menu Bertingkat di Telegram

1. Buka chat bot Anda di Telegram dan kirim `/menu`.
2. Ketuk tombol **Cek kondisi terakhir per PT >**.
3. Ketuk tombol **Riau (2 PT) >**, lalu ketuk **THIP**.
4. Bot langsung menampilkan pesan konfirmasi, dan sekitar 25 detik kemudian akan masuk 1 pesan teks polos khusus PT THIP yang siap langsung Anda salin atau teruskan ke WhatsApp.

### Memperbarui kode Web App di kemudian hari

1. Tempel kode terbaru dari `apps-script/trigger_tmat.gs` ke `Code.gs` di Google Apps Script, lalu simpan (`Ctrl+S`).
2. Pilih **Deploy** > **Manage deployments**, lalu ketuk ikon **Edit** (pensil) pada deployment yang aktif.
3. Ubah **Version** menjadi **New version**, lalu pilih **Deploy** agar URL `/exec` tetap sama.
4. Kembali ke **Editor**, jalankan fungsi `setupTelegramWebhook` sekali untuk membersihkan antrean pesan lama, lalu jalankan `checkTelegramWebhookStatus` bila ingin memastikan `pending_update_count` sudah `0`.

---

## Bagian 3: Setup Database Google Sheets (Balas Instan 1 Detik)

Google Sheets menyimpan hasil setiap run GitHub Actions pada 6 tab (`latest_stations`, `latest_pt_messages`, `history_runs`, `history_stations`, `latest_avail_7d_stations`, dan `latest_avail_7d_messages`) sehingga permintaan status alat maupun ketersediaan 7 hari per PT di menu Telegram membalas sekitar satu detik tanpa menunggu Netra360.

### Langkah 1: Perbarui Kode dan Versi Web App

1. Pastikan Anda sudah menempel kode terbaru dari `apps-script/trigger_tmat.gs` ke `Code.gs` dan menyimpannya.
2. Pilih **Deploy** > **Manage deployments** > ikon **Edit** (pensil) > ubah **Version** menjadi **New version** > pilih **Deploy**.

### Langkah 2: Buat Database 6 Tab dan Perbarui Perintah Bot

1. Di **Editor**, pilih fungsi `setupSheetsDatabase`, lalu pilih **Run** dan izinkan akses Google Sheets saat Google meminta persetujuan.
2. Skrip akan membuat file `Database Pantauan TMAT Netra360` (atau menambahkan 2 tab ketersediaan 7 hari jika file sudah ada) sekaligus menyimpan properti `SPREADSHEET_ID` dan `GAS_INGEST_SECRET`.
3. Pilih fungsi `setupTelegramWebhook`, lalu pilih **Run** sekali lagi agar menu perintah (`/menu`, `/cek`, `/data7`, `/segarkan`, `/kirim_semua`, `/bantuan`) aktif di Telegram.

### Langkah 3: Simpan Dua Secret Baru di GitHub (Lewati Jika Sudah Pernah)

1. Buka **Project Settings** > **Script Properties** di Google Apps Script, lalu salin nilai `WEB_APP_URL` dan `GAS_INGEST_SECRET`.
2. Buka [pengaturan Secrets Actions di GitHub](https://github.com/rssyid/tmat-monitor/settings/secrets/actions).
3. Tambahkan secret `GAS_WEB_APP_URL` berisi URL `/exec` dari `WEB_APP_URL`.
4. Tambahkan secret `GAS_INGEST_SECRET` berisi nilai `GAS_INGEST_SECRET`.

### Langkah 4: Isi Data Pertama dan Uji Menu Instan

1. Buka bot Telegram Anda, kirim `/menu`, ketuk **Segarkan data dari Netra360 (~25 dtk) >**, lalu ketuk **Segarkan database saja (tanpa kirim pesan)** atau **Segarkan database dan Telegram**.
2. Setelah progress bar selesai 100%, buka `/menu` lalu coba ketuk **Status alat per PT (Instan) >** dan **Ketersediaan 7 hari per PT (Instan) >** (atau ketik `/data7 THIP`). Pesan siap salin ke WhatsApp akan muncul dalam sekitar satu detik.
