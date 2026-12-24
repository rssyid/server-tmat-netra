# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Dua kelompok pengguna utama di perkebunan KPN Plantations (Kalimantan Barat dan Riau) yang sama pentingnya:

1. Operator dan tim teknis kantor di desktop yang memantau matriks TMAT 24 jam per PT, membaca grafik multi-hari (TMAT, kelembapan tanah, curah hujan), dan mengunduh data Excel.
2. Teknisi lapangan di ponsel (sering di bawah cahaya terang dengan sinyal GSM atau Starlink terbatas) yang membuka halaman untuk langsung mengecek alat bermasalah, melihat status jaringan serta tren 24 jam, membuka Netra360, dan menyalin laporan ke WhatsApp.

## Product Purpose

Menyediakan halaman arsip TMAT per jam berbasis SQLite yang ringan, cepat muat, dan tanpa proses build di VPS ([serve.py](file:///home/antigravity/rssyid/server-tmat-netra/serve.py) dan [grafik.js](file:///home/antigravity/rssyid/server-tmat-netra/assets/grafik.js)), berdampingan dengan pengambil data per jam ([archive_hourly.py](file:///home/antigravity/rssyid/server-tmat-netra/archive_hourly.py)), ekspor Excel ([ekspor.py](file:///home/antigravity/rssyid/server-tmat-netra/ekspor.py)), serta skrip laporan WhatsApp ([wa_harian.py](file:///home/antigravity/rssyid/server-tmat-netra/wa_harian.py) dan [wa_menu.py](file:///home/antigravity/rssyid/server-tmat-netra/wa_menu.py)).

## Positioning

Berbeda dari dasbor Grafana yang berat di sinyal lapangan atau tampilan berita yang menyembunyikan data di layar kecil, halaman ini menempatkan ringkasan kondisi dan daftar `Perlu dicek` di bagian paling atas, menyediakan tombol satu ketuk `Salin teks WhatsApp` dan tautan langsung ke Netra360, menampilkan matriks 24 jam penuh di desktop, serta mengubah matriks menjadi baris ringkas berisi TMAT, baterai, jaringan, dan pita 24 jam di layar HP.

## Operating Context

- Berjalan di VPS memakai Python standar (`ThreadingHTTPServer`) membaca SQLite mode baca-saja (`data/tmat.db`) yang diisi tiap jam pada menit ke-10 oleh `archive_hourly.py`.
- Tanpa build step dan tanpa CDN eksternal; memakai font lokal `Mona Sans` dan `JetBrains Mono` di `assets/fonts/` dengan cache panjang agar tetap ringan pada sambungan GSM/Starlink.
- Skrip WhatsApp harian (`wa_harian.py`) dan menu bot (`wa_menu.py`) mengimpor langsung fungsi data dan format teks dari `serve.py`.

## Capabilities and Constraints

- Sumber data: Grafana `TMAT Multi View` (`datalab.netra360.id`, `orgId=19`), memantau stasiun di wilayah `Kalbar` dan `Riau`.
- Ambang status pengiriman: `Aktif` (`<= 3 jam`), `Terlambat` (`> 3` sampai `24 jam`), `Tidak kirim` (`> 24 jam`), `Tidak ada data` (belum ada di arsip).
- Ambang baterai (SOC): `Lemah` (`< 30%`), `Waspada` (`30` sampai `50%`), `Normal` (`> 50%`).
- Ambang jaringan (RTT): `Baik` (`< 150 ms`), `Waspada` (`150` sampai `500 ms`), `Lemah` (`> 500 ms`).
- Ambang zona TMAT KPN: `Kering` (`< -40 cm`), `Ideal` (`-40` sampai `-10 cm`), `Sangat dangkal` (`> -10 cm`).
- Tautan detail perangkat eksternal: `https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view?orgId=19&var-station=<IMEI>`.
- Aturan bahasa: Bahasa Indonesia polos EYD (`bahasa-indonesia-plain`, sentence case, tanpa tanda pisah em dash, tanggal penuh `24 Desember 2026`, jam bertitik `16.00 WIB`, desimal koma `-36,6 cm`, ejaan baku `kelembapan`).

## Product Principles

1. Alat yang perlu dicek selalu tampil di layar pertama, lengkap dengan nilai TMAT terakhir, penyebab gangguan, tombol `Salin teks WhatsApp`, dan tautan `Buka Netra360`.
2. Informasi jaringan dan tren 24 jam tidak boleh hilang pada layar HP (`<= 900px`).
3. Bahasa Indonesia polos, aktif, dan bebas campuran istilah Inggris yang tidak perlu.
4. Siap dibaca di bawah cahaya terang lapangan: kontras WCAG AA/AAA, status selalu menggabungkan warna dan label teks eksplisit, serta target sentuh minimal `44px`.
5. Arsitektur ringkas: jaga kontrak `archive_hourly.py`, `wa_harian.py`, `wa_menu.py`, dan `ekspor.py` tetap stabil.

## Accessibility & Inclusion

- Kontras teks minimum WCAG AA (`>= 4,5:1` teks normal, `>= 3:1` teks besar dan batas kontrol).
- Status pengiriman, baterai, jaringan, dan zona TMAT selalu membawa label teks eksplisit selain warna.
- Seluruh tombol, filter chip, select, dan input tanggal memiliki tinggi sentuh minimum `44px`, fokus keyboard jelas, dan menghormati `prefers-reduced-motion: reduce`.
