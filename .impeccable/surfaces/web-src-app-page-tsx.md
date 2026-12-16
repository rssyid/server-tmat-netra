---
version: 1
slug: "web-src-app-page-tsx"
primary_target: "web/src/app/page.tsx"
related_targets:
  - "web/src/app/perangkat/[imei]/page.tsx"
  - "web/src/app/bandingkan/page.tsx"
---

# Surface Brief: Dasbor Pemantauan TMAT Netra360

- **Scope & Mode:** `web/src/app/page.tsx`, `web/src/app/perangkat/[imei]/page.tsx`, dan `web/src/app/bandingkan/page.tsx` (aplikasi pemantauan 57 stasiun TMAT di Kalimantan Barat dan Riau). Visitor mode: `operate` (code-led).
- **Audience & Job:** Tim teknis, operator lapangan, dan manajer kebun KPN Plantations memantau pengiriman data sensor TMAT secara langsung di ponsel lapangan maupun desktop kantor, menyaring alat bermasalah berdasarkan PT/status/zona secara sinkron, melompat antar-alat di halaman detail tanpa kehilangan filter, dan membandingkan tren hidrologi antarstasiun.
- **Constraints:** Bahasa Indonesia polos EYD (`bahasa-indonesia-plain`, sentence case, tanpa tanda pisah em dash, tanggal penuh, jam bertitik WIB, desimal koma, seluruh angka/jumlah wajib digit numerik), kepatuhan `antislop` DURING (`ENERGY 2 / RHYTHM 2 / MOTION 1`), mode terang siang hari WCAG AA/AAA, target sentuh minimal 44px, status selalu berpasangan dengan label teks eksplisit, serta identitas visual baru **Peta Kontur Agronomi**.

## Direction contract

**THESIS:** Dasbor operasional berbasis lembar Peta Kontur Agronomi yang menolak tumpukan vertikal panjang dan kartu KPI seragam; menyatukan triage masalah, filter global tersinkron URL, dan ruang kerja bertab (`Daftar perangkat`, `Peta sebaran`, `Rekap 10 PT`) untuk 57 stasiun TMAT.

**OWN-WORLD:** Dasar batu kapur sejuk (`#F6F7F4`), panel putih (`#FFFFFF`) dan slate lembut (`#EDF1EE`) berbingkai 1px (`#C9D3CE` struktural, `#6B7E7A` kontrol interaktif), radius 4px/6px tanpa shadow berat, bilah atas hijau sungai (`#0D4A45`) dengan teks sekunder `#CBE5E1`, biru batimetri (`#165B8C`) khusus data air/hujan, merah `#B42318` eksklusif `Tidak kirim`/kering, okre `#B45309` untuk `Terlambat`, hijau kanopi `#166534` untuk `Aktif`. Tipografi `Public Sans Variable`, `Azeret Mono Variable` (`tabular-nums`), dan `Archivo Variable` hemat pada `h1`/kode lokasi. Signature move: penggaris skala kedalaman PP 57/2016 (`-60 cm` s.d. `0 cm`, marka `-40` & `-10 cm`) inline pada setiap alat.

**STORY:** Operator langsung menangkap alat bermasalah di layar pertama, menyaring seluruh 57 stasiun secara sinkron antara daftar/peta/rekap PT, melompat antar-alat di halaman detail bertab tanpa kehilangan filter, serta membandingkan 2 sampai 4 alat dengan grafik langsung terlihat di `/bandingkan`.

**FIRST VIEWPORT:** Bilah kepala hijau sungai `#0D4A45` (merek, Ringkasan/Bandingkan, jam WIB, Segarkan data) langsung diikuti strip angka status klik-saring, pita prioritas alat bermasalah (dengan skala TMAT dan tombol Lihat detail/+ Bandingkan/Netra360), baris ringkas analisis AI yang dapat dibuka-tutup, bilah filter global, dan tab ruang kerja.

**FORM:** Peta Kontur Agronomi, candidate #1 (Impeccable's Pick), `seed:7df4df3fd0c0f6f1`.

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
