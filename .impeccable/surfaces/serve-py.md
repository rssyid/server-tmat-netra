---
version: 1
slug: "serve-py"
primary_target: "serve.py"
related_targets: ["assets/grafik.js"]
---

# Surface Brief: Arsip TMAT per Jam (serve.py)

- **Scope & Mode:** `serve.py` (halaman `/` matriks 24 jam dan `/stasiun/<imei>` detail stasiun) serta `assets/grafik.js`. Visitor mode: `operate` (code-led).
- **Audience & Job:** Operator kantor (desktop) yang memantau matriks 24 jam seluruh PT, tren grafik, dan ekspor Excel, serta teknisi lapangan (HP di bawah cahaya terang) yang mengecek alat bermasalah, melihat status jaringan serta tren 24 jam, lalu menyalin laporan WhatsApp.
- **Constraints:** Bahasa Indonesia polos EYD (`bahasa-indonesia-plain`, sentence case, tanpa tanda pisah em dash, tanggal penuh, jam bertitik WIB, desimal koma, `kelembapan`), arsitektur Ponytail tanpa build step dan tanpa mengubah `archive_hourly.py`, `wa_harian.py`, `wa_menu.py`, atau `ekspor.py`, mode terang siang hari WCAG AA/AAA, target sentuh >= 44px di HP.

## Direction contract

**THESIS:** Antarmuka utilitas operasional datar ala GitHub, Raycast, dan Notion yang menolak latar abu-abu penuh kotak bertumpuk, 4 kotak KPI pastel, tombol biru generik, dan lencana hijau di baris sehat; menggantinya dengan satu bidang putih utuh, garis sekat 1px presisi, tipografi Mona Sans dan JetBrains Mono lokal, serta status tenang untuk alat normal agar gangguan langsung menonjol.

**OWN-WORLD:** Satu permukaan putih `#FFFFFF` dengan bilah atas tipis `#FAFAFA` berbingkai garis bawah `1px solid #E4E4E7`, lintasan kontrol `#F4F4F5` beritem aktif putih halus, tinta utama `#09090B`, tinta sekunder `#3F3F46` dan `#71717A`, tombol aksi utama hitam arang `#18181B` (maksimal satu per bagian), dan warna semantik yang hanya menyala pada gangguan nyata (`#B91C1C` kritis, `#B45309` waspada, `#9A3412`/`#FFF4ED` zona kering `< -40 cm`, `#1D4ED8`/`#EFF6FF` zona dangkal `> -10 cm` dan hujan). Tipografi lokal `Mona Sans` dan `JetBrains Mono` (`tabular-nums`). Signature move: normalitas sunyi (teks netral tanpa pil hijau pada baris sehat) dipadukan dengan daftar gangguan rapat satu baris ala GitHub Issues, pita 24 ruas ramping di HP, dan grafik 3 sumbu tanpa bingkai kotak dengan garis batas KPN.

**STORY:** Operator langsung membaca jumlah gangguan, alat aktif, zona kering, dan hujan 24 jam dalam satu baris status di puncak halaman, menyalin teks WhatsApp dalam satu ketukan, memindai 57 alat beserta jaringan dan tren 24 jam secara rapat di desktop maupun HP, lalu membuka grafik stasiun lewat breadcrumb tanpa kehilangan filter.

**FIRST VIEWPORT:** Bilah atas tipis 52px (breadcrumb `Arsip TMAT`, jumlah alat, jam WIB terakhir) langsung diikuti satu baris ringkasan inline (`Perlu dicek`, `Aktif`, `Zona kering`, `Hujan 24 jam`, dan tombol `Unduh Excel` di kanan), bilah saring segmented Area/PT/`Hanya perlu dicek`, daftar rapat `Perlu dicek` dengan tombol hitam `Salin teks WhatsApp`, dan awal matriks 24 jam.

**FORM:** Utilitas Monokrom Presisi, `seed: none (pinned)` — user pinned: "Utilitas modern ala GitHub / Raycast / Notion (tanpa kotak bertumpuk, hierarki kuat dari tipografi dan garis tipis, tombol netral tenang)".

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
