# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Tim teknis dan operator lapangan pemantauan tinggi muka air tanah (TMAT) perkebunan KPN Plantations (Kalimantan Barat dan Riau). Mereka membuka email laporan pagi pukul 07.00 WIB lewat aplikasi Gmail di ponsel, sering kali di lapangan atau di bawah cahaya terang, untuk langsung menentukan blok mana yang perlu pengecekan sinyal, baterai, atau fisik alat hari itu.

## Product Purpose

Memberi laporan harian otomatis setiap pukul 07.00 WIB tentang kapan terakhir kali setiap sensor TMAT mengirim data pada tabel Historical TMAT / Water Table (cm) di datalab.netra360.id. Keberhasilan berarti teknisi lapangan langsung menangkap seluruh alat yang berhenti mengirim atau terlambat pada layar pertama ponsel dalam hitungan detik, mengetahui lokasi persis (PT, Estate, Blok), lama berhenti, nilai TMAT terakhir, serta dapat langsung membuka halaman detail baterai dan sinyal alat tersebut di Netra360.

## Positioning

Tidak seperti notifikasi Grafana mentah atau laporan korporat umum yang menyembunyikan masalah di balik tabel panjang, laporan ini menaruh daftar blok alat bermasalah di urutan paling atas, memetakan nama stasiun otomatis ke kode PT/Estate/Blok resmi (termasuk pengecualian seperti PLD/PLDK dan SUM/SUMK), mencari mundur hingga all-time jika alat mati lebih dari 7 hari, melacak perubahan status sejak kemarin, dan menautkan setiap alat bermasalah langsung ke tampilan baterai dan sinyal (TMAT Single View berdasarkan IMEI).

## Operating Context

- Pengiriman harian pukul 07.00 WIB (Asia/Jakarta) melalui automasi Antigravity dan plugin Gmail (dengan fallback draft otomatis bila mode unattended aktif, serta opsi SMTP di `.env`).
- Email HTML inline-CSS yang wajib tampil rapi di Gmail Android, Gmail iOS, dan Gmail Web tanpa bergantung pada JavaScript atau stylesheet eksternal.
- Lampiran wajib berupa buku kerja Excel (`.xlsx`) 3 sheet (`Alat Bermasalah`, `Semua Alat`, `Rekap per PT`) untuk arsip dan pengolahan lanjut.
- Subjek email wajib aman dari karakter khusus shell Windows (`"`, `%`, `&`, `|`, `<`, `>`).

## Capabilities and Constraints

- Sumber data aktual: Grafana v11.5.2 `TMAT Multi View` (`orgId=19`, datasource InfluxDB `new_nsense_2_db`), saat ini memantau 57 stasiun di wilayah `Kalbar` dan `Riau` pada 10 PT (`BAS`, `GAN`, `JJP`, `NJP`, `PANP`, `PLD`, `PTW`, `SAM`, `SUM`, `THIP`).
- Ambang status: `Aktif` (3 jam terakhir atau lebih baru), `Terlambat` (lebih dari 3 sampai 24 jam), `Tidak kirim` (lebih dari 24 jam atau belum pernah mengirim data).
- Tautan detail alat: `https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view?orgId=19&var-station=<IMEI>`.
- State harian tersimpan di `state/last_run_state.json` untuk mendeteksi `Baru tidak kirim`, `Baru terlambat`, `Kembali aktif`, `Membaik`, `Masih tidak kirim`, `Masih terlambat`, `Tetap aktif`, `Alat baru`, atau `Data pertama`.
- Email error terpisah dikirim bila pengambilan data tetap gagal setelah 3 kali percobaan ulang.
- Aturan bahasa & penulisan yang mengikat: Bahasa Indonesia polos (`bahasa-indonesia-plain`, EYD, sentence case, format tanggal `11 Desember 2026`, jam pakai titik `07.00 WIB`, desimal koma `-36,6 cm`, piramida terbalik, evaluasi RASA) dan kepatuhan penuh `antislop` mode DURING (termasuk larangan tanda pisah em dash `—` sesuai R-02).

## Evidence on Hand

- Data live terverifikasi dari `datalab.netra360.id` per 11 Desember 2026 pukul 17.15 WIB: 57 alat total (55 aktif, 0 terlambat, 2 tidak kirim: `THIP EBO - 75-11` terakhir 7 Desember 2026 pukul 05.00 WIB dengan TMAT -36,6 cm; `THIP BEL - 49-33` terakhir 10 Desember 2026 pukul 09.00 WIB dengan TMAT -44,9 cm).
- Belum ada logo resmi perusahaan atau aset gambar yang diberikan pengguna; desain tidak boleh mengarang logo, angka fiktif, atau klaim yang tidak berasal dari data nyata.

## Product Principles

1. Alat bermasalah selalu muncul paling atas dan menjadi fokus utama layar pertama ponsel.
2. Satu ketukan dari laporan menuju aksi: setiap alat bermasalah langsung tertaut ke tampilan baterai dan sinyal di Netra360.
3. Bahasa Indonesia polos, lugas, dan akurat: bisa dipahami teknisi lapangan pada bacaan pertama tanpa jargon birokrasi atau istilah Inggris yang tidak perlu.
4. Dapat dibaca di cahaya terang lapangan: kontras tinggi (WCAG AA/AAA), tanpa geser samping pada bagian prioritas, dan status selalu dijelaskan dengan teks (tidak pernah warna saja).
5. Jujur pada data: tampilkan hanya angka, status, dan perubahan nyata dari sensor, termasuk kondisi kosong (semua aktif) dan kondisi gagal ambil data yang jelas langkah berikutnya.

## Accessibility & Inclusion

- Kontras teks minimum WCAG AA (4,5:1 teks normal, 3:1 teks besar dan batas komponen) untuk keterbacaan di luar ruangan pada layar ponsel.
- Status tidak pernah mengandalkan warna saja; selalu berpasangan dengan label teks eksplisit (`Tidak kirim`, `Terlambat`, `Aktif`).
- Target sentuh tautan/tombol minimal 44x44 px di ponsel dengan jarak antar tautan yang jelas.
- Format angka, tanggal, dan waktu ramah dyscalculia serta konsisten EYD (tanpa tumpukan angka dalam satu kalimat, bulan ditulis penuh, pemisah desimal koma).
