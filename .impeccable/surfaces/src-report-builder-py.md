---
version: 1
slug: "src-report-builder-py"
primary_target: "src/report_builder.py"
related_targets: ["tmat_report.py","src/parser.py","src/state_tracker.py"]
---

# Surface Brief: Email Laporan Harian TMAT Netra360

- **Scope & Mode:** `src/report_builder.py` (menghasilkan `email_body.html`, `error_body.html`, dan subjek email) — Visitor mode: `operate` (code-led).
- **Audience & Job:** Tim teknis dan operator lapangan pemantauan TMAT KPN Plantations membuka email lewat HP Gmail pukul 07.00 WIB di cahaya terang untuk langsung mengetahui alat mana yang berhenti mengirim atau terlambat, lokasi PT/Estate/Blok, lama berhenti, dan mengetuk satu tautan ke tampilan baterai dan sinyal di Netra360.
- **Constraints:** Inline-CSS HTML email aman untuk Gmail Android/iOS/Web; Bahasa Indonesia polos EYD (`bahasa-indonesia-plain`, sentence case, desimal koma, tanggal penuh, jam pakai titik, evaluasi RASA); `antislop` DURING (nol em dash `—` sesuai R-02, WCAG AA/AAA terukur, target sentuh >= 44px, nol scroll horizontal di bagian prioritas HP, nol emoji dekoratif, nol kartu KPI 4 kotak seragam).

## Direction contract

**THESIS:** Email pantauan lapangan ini menolak pola notifikasi SaaS umum yang menaruh 4 kartu angka seragam dan rekap tabel sebelum masalah; daftar blok alat bermasalah menjadi layar pertama yang langsung menyita perhatian dan memberi satu ketukan ke data baterai serta sinyal per IMEI.

**OWN-WORLD:** Panduan Lapangan Tropis — latar luar abu-hijau tipis (`#EFF2F0`), lembar utama putih bersih (`#FFFFFF`), kepala hijau pinus gelap (`#14332B`), tinta arang (`#111827`), serta warna merah bata tua (`#991B1B` di atas `#FEF2F2`) yang dikhususkan mutlak untuk alat `Tidak kirim` dan tombol aksinya; angka telemetri rata tabular (`'SFMono-Regular', Menlo, Consolas, 'Roboto Mono', monospace`) pada waktu terakhir kirim dan nilai TMAT baik di blok prioritas maupun tabel; urutan lokasi mengutamakan identifikasi teknisi `PT · Estate · Blok` dengan `Wilayah` sebagai baris pendukung tanpa label ganda.

**STORY:** Dalam 5 detik di layar ponsel, teknisi membaca kalimat ringkas jumlah alat bermasalah, melihat blok mana yang berhenti paling lama, membaca waktu terakhir kirim dan angka TMAT dalam Bahasa Indonesia polos, lalu langsung mengetuk tombol `Cek baterai dan sinyal` untuk membuka `TMAT Single View` di Netra360 atau menelusuri ringkasan per PT dan 57 alat di bawahnya.

**FIRST VIEWPORT:** Di 390px maupun desktop, kepala hijau pinus ringkas (`Pantauan TMAT pagi` + tanggal/jam WIB EYD) langsung diikuti blok peringatan merah berbingkai yang memuat kalimat ringkas + daftar blok prioritas alat bermasalah (lokasi `PT · Estate · Blok`, label teks `Tidak kirim`/`Terlambat`, durasi berhenti menonjol 18px, waktu terakhir kirim & TMAT, serta tombol `Cek baterai dan sinyal` tinggi >= 44px); pada kondisi 0 masalah diganti blok konfirmasi hijau tenang.

**FORM:** Panduan Lapangan Tropis, candidate #4 of 7, `seed:9f8caad0849f9882`.

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
