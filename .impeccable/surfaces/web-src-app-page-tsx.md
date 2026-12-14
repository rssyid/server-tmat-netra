---
version: 1
slug: "web-src-app-page-tsx"
primary_target: "web/src/app/page.tsx"
related_targets: []
---

# Surface Brief: Dasbor Pemantauan TMAT Netra360

- **Scope & Mode:** `web/src/app/page.tsx` (halaman utama pemantauan 57 stasiun TMAT di Kalimantan Barat dan Riau). Visitor mode: `operate` (code-led).
- **Audience & Job:** Tim teknis, operator lapangan, dan manajer kebun KPN Plantations memantau pengiriman data sensor TMAT secara langsung, memilah alat bermasalah berdasarkan PT dan status, membandingkan tren hidrologi antarstasiun, serta membaca ringkasan analisis Bahasa Indonesia polos sebelum mengambil tindakan lapangan.
- **Constraints:** Bahasa Indonesia polos EYD (`bahasa-indonesia-plain`, sentence case, tanpa tanda pisah em dash, tanggal penuh, jam bertitik WIB, desimal koma), kepatuhan `antislop` DURING, kontras siang hari WCAG AA/AAA, target sentuh minimal 44px, status selalu berpasangan dengan label teks eksplisit, serta tata letak Neo-Brutalism Lapangan Tropis yang tegas dan terstruktur.

## Direction contract

**THESIS:** Dasbor operasional ini menolak tampilan kartu metrik SaaS yang seragam dan lunak; layar utama memakai gaya Neo-Brutalism Lapangan Tropis dengan garis batas hitam 2px yang tegas, bayangan padat tanpa blur, serta hirarki piramida terbalik yang menonjolkan alat bermasalah, peta sebaran stasiun, grafik TMAT, dan analisis hidrologi Bahasa Indonesia polos dalam satu aliran kerja.

**OWN-WORLD:** Neo-Brutalism Lapangan Tropis di atas kanvas krem lapangan (`#F5F2EB`), kartu putih bersih (`#FFFFFF`) berbingkai hitam pekat (`#111111`) dengan offset shadow keras, bilah kepala hijau pinus gelap (`#14332B`), penanda kuning sinyal (`#FACC15`), aksen semantik merah (`#B91C1C`/`#FEE2E2`) khusus status `Tidak kirim`, kuning tua (`#92400E`/`#FEF3C7`) untuk `Terlambat`, hijau kanopi (`#14532D`/`#DCFCE7`) untuk `Aktif`, dan biru hidro (`#1D4ED8`/`#DBEAFE`) untuk kedalaman air. Tipografi memakai `Archivo` untuk judul, `Public Sans` untuk isi, dan `Azeret Mono` (`tabular-nums`) untuk nilai telemetri dan jam WIB.

**STORY:** Dalam beberapa detik setelah membuka dasbor, operator memahami kondisi kirim seluruh stasiun, menyaring blok `Tidak kirim` atau `Terlambat` per PT atau wilayah, membuka detail stasiun dengan grafik historis dan metrik hidrologi (`24h`, `7d`, `30d`), membandingkan antarstasiun, dan menindaklanjuti langkah lapangan yang direkomendasikan.

**FIRST VIEWPORT:** Di desktop dan ponsel, bilah kepala hijau pinus (`Pantauan TMAT Netra360`, waktu pembaruan terakhir WIB, dan tombol muat ulang data) langsung diikuti jalur status prioritas dan kartu ringkasan operasional yang menegaskan jumlah alat bermasalah, filter cepat PT/status, serta pratinjau daftar stasiun dan peta lokasi yang langsung bisa diklik tanpa melewati banner dekoratif.

**FORM:** Neo-Brutalism Lapangan Tropis, `seed: none (pinned)` "neo brutalism" "bahasa-indonesia-plain".

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
