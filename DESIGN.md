---
name: Arsip TMAT Netra360
description: Sistem desain Utilitas Monokrom Presisi ala GitHub, Raycast, dan Notion untuk halaman arsip TMAT per jam (serve.py dan assets/grafik.js).
colors:
  page-white: "#FFFFFF"
  chrome-subtle: "#FAFAFA"
  track-zinc: "#F4F4F5"
  ink-primary: "#09090B"
  ink-secondary: "#3F3F46"
  ink-muted: "#71717A"
  hairline: "#E4E4E7"
  hairline-strong: "#D4D4D8"
  hairline-soft: "#F4F4F5"
  action-ink: "#18181B"
  action-ink-hover: "#27272A"
  fault-red: "#B91C1C"
  fault-red-dot: "#DC2626"
  fault-red-bg: "#FEF2F2"
  fault-red-line: "#FECACA"
  caution-amber: "#B45309"
  caution-amber-dot: "#D97706"
  caution-amber-bg: "#FFFBEB"
  caution-amber-line: "#FDE68A"
  ok-green: "#15803D"
  ok-green-dot: "#16A34A"
  dry-rust: "#9A3412"
  dry-rust-bg: "#FFF4ED"
  dry-rust-bar: "#EA580C"
  wet-blue: "#1D4ED8"
  wet-blue-bg: "#EFF6FF"
  rain-blue: "#3B82F6"
  soil-ochre: "#A16207"
typography:
  topbar-title:
    fontFamily: "'Mona Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  section-heading:
    fontFamily: "'Mona Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  metric-figure:
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
    fontFeature: "'tnum' 1"
  body:
    fontFamily: "'Mona Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  telemetry:
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: "'tnum' 1"
  label:
    fontFamily: "'Mona Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.35
rounded:
  sm: "4px"
  md: "6px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "28px"
components:
  button-dark:
    backgroundColor: "{colors.action-ink}"
    textColor: "{colors.page-white}"
    rounded: "{rounded.md}"
    padding: "0 11px"
    height: "34px"
  button-dark-hover:
    backgroundColor: "{colors.action-ink-hover}"
    textColor: "{colors.page-white}"
  button-neutral:
    backgroundColor: "{colors.page-white}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.md}"
    padding: "0 11px"
    height: "34px"
  tag-fault:
    backgroundColor: "{colors.fault-red-bg}"
    textColor: "{colors.fault-red}"
    rounded: "{rounded.sm}"
    padding: "1px 7px"
  tag-caution:
    backgroundColor: "{colors.caution-amber-bg}"
    textColor: "{colors.caution-amber}"
    rounded: "{rounded.sm}"
    padding: "1px 7px"
---

# Design System: Arsip TMAT Netra360

## Overview

**Creative North Star: "Utilitas Monokrom Presisi"**

Antarmuka web arsip TMAT per jam ([serve.py](file:///home/antigravity/rssyid/server-tmat-netra/serve.py) dan [grafik.js](file:///home/antigravity/rssyid/server-tmat-netra/assets/grafik.js)) dibangun di atas satu bidang putih utuh (`#FFFFFF`) ala GitHub, Raycast, dan Notion. Tidak ada latar abu-abu penuh kartu bertumpuk, tidak ada 4 kotak KPI pastel, tidak ada tombol biru generik, dan tidak ada pil hijau di setiap baris sehat. Hierarki dibentuk oleh tipografi `Mona Sans` dan `JetBrains Mono` yang di-host lokal, garis sekat `1px` presisi, dan prinsip normalitas tenang agar gangguan nyata langsung menonjol.

**Key Characteristics:**
- Satu bidang putih utuh tanpa kartu bersarang; pemisahan memakai garis `1px` (`#E4E4E7`) dan ritme vertikal ketat.
- Normalitas tenang: status sehat (`Aktif`, `Normal`, `Baik`) tampil sebagai teks netral dengan titik hijau 7px pada status utama, sedangkan merah dan amber hanya muncul untuk gangguan nyata.
- Kontrol tenang: segmented control lintasan `#F4F4F5` beritem aktif putih halus, tombol netral putih berbingkai tipis, dan tombol hitam arang (`#18181B`) khusus untuk satu aksi utama per bagian.
- Nol kehilangan data di layar HP (`<= 900px`): matriks 24 jam beralih menjadi daftar datar bersekat `1px` berisi status, TMAT terakhir, baterai, jaringan (`ms`), dan pita 24 ruas warna zona.
- Bahasa Indonesia polos EYD: sentence case, tanpa tanda pisah em dash, tanggal penuh (`24 Desember 2026`), jam bertitik (`16.00 WIB`), desimal koma (`-36,6 cm`), dan ejaan baku `kelembapan`.

## Colors

Palet monokrom terang berdaya baca tinggi dengan warna semantik yang hanya menyala ketika ada gangguan atau zona kedalaman air.

### Primary & Neutral
- **Page White & Subtle Chrome** (`page-white`, `chrome-subtle`, `track-zinc`): Bidang putih `#FFFFFF`, bilah atas/header tabel `#FAFAFA`, lintasan segmented control `#F4F4F5`.
- **Zinc Ink & Hairlines** (`ink-primary`, `ink-secondary`, `ink-muted`, `hairline`, `hairline-strong`, `hairline-soft`): Tinta `#09090B` (`19,8:1`), sekunder `#3F3F46`, redup `#71717A`, garis `#E4E4E7`.
- **Action Ink** (`action-ink`, `action-ink-hover`): Hitam arang `#18181B` khusus untuk aksi utama tunggal (`Salin teks WhatsApp`, `Terapkan`, `Salin gambar`) dan toggle filter aktif.

### Secondary (Telemetry States)
- **Fault Red** (`fault-red`, `fault-red-dot`, `fault-red-bg`, `fault-red-line`): Khusus `Tidak kirim`, `Tidak ada data`, baterai lemah (`< 30%`), dan sinyal lemah (`> 500 ms`).
- **Caution Amber** (`caution-amber`, `caution-amber-dot`, `caution-amber-bg`, `caution-amber-line`): Khusus `Terlambat` dan `Waspada`.
- **OK Green Dot** (`ok-green-dot`): Titik 7px tenang pada status aktif, tanpa kotak pil latar hijau.
- **Dry Rust & Wet/Rain Blue** (`dry-rust`, `dry-rust-bg`, `wet-blue`, `wet-blue-bg`, `rain-blue`, `soil-ochre`): Khusus zona kedalaman KPN (`< -40 cm` kering, `> -10 cm` sangat dangkal), batang curah hujan, dan garis kelembapan tanah.

### Named Rules
**The Quiet Normality Rule.** Baris dan sel yang sehat (`Aktif`, `Normal`, `Baik`) tidak boleh memakai kotak pil berwarna; hanya gangguan nyata yang mendapat warna merah atau amber agar mata langsung menangkap anomali di tengah 57 stasiun.
**The Frameless White Sheet Rule.** Tidak ada kartu putih di atas latar abu-abu dan tidak ada kotak bersarang di dalam kotak; seluruh seksi mengalir di atas bidang `#FFFFFF` dengan garis pemisah `1px`.

## Typography

**UI & Headings (`topbar-title`, `section-heading`, `body`, `label`):** `Mona Sans` variabel (di-host lokal di `assets/fonts/mona-sans-var.woff2` dengan `font-display: swap`).
**Telemetry (`metric-figure`, `telemetry`):** `JetBrains Mono` (`400` dan `600`, di-host lokal di `assets/fonts/jetbrains-mono-*.woff2`) dengan `tabular-nums` khusus angka TMAT, curah hujan, baterai, latensi `ms`, IMEI, dan kolom matriks.

## Layout

- Kontainer terpusat maksimal `1360px` dengan bantalan samping `24px` di desktop dan `16px` di HP (`<= 900px`).
- Halaman `/`: bilah atas tipis (`topbar`) -> satu baris ringkasan inline (`status-strip`) + `Unduh Excel` -> bilah filter segmented (`toolbar`) -> daftar rapat `Perlu dicek` -> tabel matriks 24 jam dengan legenda KPN sebaris -> footer.
- Halaman `/stasiun/<imei>`: bilah atas tipis ber-breadcrumb (`Arsip TMAT / Nama alat`) -> baris navigasi dan aksi -> 4 metrik inline bersekat garis halus -> bilah rentang tanggal segmented (`3`, `7`, `14`, `30 hari` + input tanggal) -> grafik SVG langsung di bidang putih -> tabel `Angka per jam` -> footer.

## Elevation & Depth

Permukaan datar sepenuhnya. Elevasi ringan hanya dipakai pada dua tempat fungsional: pil aktif di dalam segmented control (`0 1px 2px rgba(9, 9, 11, 0.08)`) dan tooltip mengambang grafik (`0 6px 18px rgba(9, 9, 11, 0.18)`).

## Shapes

Sudut lembut terukur: `4px` (`sm`) untuk tag gangguan, item di dalam segmented control, dan tombol tautan baris; `6px` (`md`) untuk tombol, lintasan segmented control, select, input tanggal, dan bingkai luar tabel scroll.

## Components

### Buttons & Segmented Controls
- Di desktop, tinggi kontrol kompak `34px` (`30px` untuk tombol sekunder tabel/grafik) agar kepadatan operasional terjaga; di layar HP (`<= 900px`), seluruh tombol, select, input tanggal, tautan stasiun, dan label seri grafik otomatis naik ke target sentuh minimum `44px`.

### Quiet Status & Fault Tags
- Kondisi sehat memakai `.st-tenang` (titik hijau 7px + teks netral) atau `.val-tenang` (angka monospace polos); gangguan memakai `.tag.s-tidak` (merah) atau `.tag.s-lambat` (amber).

### Mobile 24-Hour Zone Ribbon (`.pita-24`)
- Pita horizontal 24 ruas setinggi `6px` di layar HP (`<= 900px`) dilengkapi ringkasan teks terakses dan total curah hujan 24 jam.

### Frameless 3-Axis Station Chart (`assets/grafik.js`)
- Grafik SVG tanpa library eksternal dengan garis TMAT `#18181B`, kelembapan tanah putus-putus `#A16207`, batang curah hujan `#3B82F6`, garis acuan ambang KPN (`-40 cm` dan `-10 cm`) berhalo putih, interaksi kursor/sentuh, zoom, serta ekspor PNG 2× berbasis token CSS.

## Do's and Don'ts

### Do:
- **Do** jaga seluruh halaman di satu bidang putih `#FFFFFF` dengan garis tipis `1px` dan kepadatan operasional tinggi.
- **Do** tampilkan status sehat secara tenang dan simpan warna merah/amber hanya untuk gangguan nyata.
- **Do** pertahankan keterbacaan jaringan (`ms`), baterai (`%`), dan pita 24 jam di HP `<= 900px` tanpa kotak bersarang.
- **Do** gunakan Bahasa Indonesia polos EYD: sentence case, tanggal penuh, jam bertitik WIB, desimal koma, dan ejaan baku `kelembapan`.

### Don't:
- **Don't** bungkus setiap seksi dalam kotak putih di atas latar abu-abu atau menaruh 4 kotak KPI pastel di atas halaman.
- **Don't** gunakan tombol biru generik di semua aksi atau menaruh lencana hijau pastel di setiap baris sehat.
- **Don't** gunakan tanda pisah em dash, singkatan `s/d`, istilah campur Inggris-Indonesia, atau panah Unicode pengganti ikon SVG.
