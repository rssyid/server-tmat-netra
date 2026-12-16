---
name: Pantauan TMAT Netra360
description: Sistem desain terpadu Pantauan TMAT Netra360 untuk laporan email harian (Panduan Lapangan Tropis) dan aplikasi web operasional (Peta Kontur Agronomi).
colors:
  peat-pine: "#14332B"
  peat-pine-deep: "#0F2721"
  sage-mist: "#D8ECE3"
  field-stone: "#EFF2F0"
  paper-white: "#FFFFFF"
  paper-subtle: "#F9FAFB"
  ink-charcoal: "#111827"
  ink-secondary: "#4B5563"
  rule-neutral: "#E5E7EB"
  rule-outer: "#D1D9D4"
  signal-crimson: "#991B1B"
  signal-crimson-deep: "#7F1D1D"
  crimson-wash: "#FEF2F2"
  crimson-badge-bg: "#FEE2E2"
  crimson-border: "#FECACA"
  crimson-ink-muted: "#451A1A"
  amber-ochre: "#B45309"
  amber-deep: "#92400E"
  amber-ink: "#78350F"
  amber-wash: "#FFFBEB"
  amber-badge-bg: "#FEF3C7"
  amber-border: "#FDE68A"
  amber-ink-muted: "#451A03"
  canopy-green: "#14532D"
  canopy-wash: "#ECFDF5"
  canopy-badge-bg: "#DCFCE7"
  canopy-border: "#A7F3D0"
  web-canvas: "#F6F7F4"
  web-surface: "#FFFFFF"
  web-surface-tint: "#EDF1EE"
  web-ink: "#132422"
  web-ink-muted: "#435350"
  web-river-teal: "#0D4A45"
  web-river-teal-hover: "#093632"
  web-river-teal-wash: "#E6F2F0"
  web-river-teal-muted: "#CBE5E1"
  web-hydro-blue: "#165B8C"
  web-hydro-wash: "#EBF4FA"
  web-hydro-border: "#9EC5DF"
  web-crimson: "#B42318"
  web-crimson-deep: "#912018"
  web-crimson-border: "#F5B8B4"
  web-amber: "#B45309"
  web-amber-deep: "#92400E"
  web-amber-border: "#E7C27B"
  web-canopy: "#166534"
  web-canopy-border: "#A7DFBE"
  web-border-hairline: "#C9D3CE"
  web-border-control: "#6B7E7A"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.25
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.3
  duration-metric:
    fontFamily: "-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  telemetry:
    fontFamily: "'SFMono-Regular', Menlo, Consolas, 'Roboto Mono', monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.4
  web-display:
    fontFamily: "'Archivo Variable', 'Public Sans Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  web-body:
    fontFamily: "'Public Sans Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  web-telemetry:
    fontFamily: "'Azeret Mono Variable', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.4
    fontFeature: "'tnum' 1"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "28px"
components:
  button-alert:
    backgroundColor: "{colors.signal-crimson}"
    textColor: "{colors.paper-white}"
    rounded: "{rounded.md}"
    padding: "11px 16px"
    height: "44px"
  button-alert-hover:
    backgroundColor: "{colors.signal-crimson-deep}"
    textColor: "{colors.paper-white}"
  button-late:
    backgroundColor: "{colors.amber-deep}"
    textColor: "{colors.paper-white}"
    rounded: "{rounded.md}"
    padding: "11px 16px"
    height: "44px"
  button-primary:
    backgroundColor: "{colors.peat-pine}"
    textColor: "{colors.paper-white}"
    rounded: "{rounded.md}"
    padding: "11px 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.peat-pine-deep}"
    textColor: "{colors.paper-white}"
  badge-offline:
    backgroundColor: "{colors.crimson-badge-bg}"
    textColor: "{colors.signal-crimson}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  badge-late:
    backgroundColor: "{colors.amber-badge-bg}"
    textColor: "{colors.amber-ink}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  badge-active:
    backgroundColor: "{colors.canopy-badge-bg}"
    textColor: "{colors.canopy-green}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  web-button-primary:
    backgroundColor: "{colors.web-river-teal}"
    textColor: "{colors.web-surface}"
    rounded: "{rounded.sm}"
    padding: "9px 14px"
    height: "44px"
  web-button-primary-hover:
    backgroundColor: "{colors.web-river-teal-hover}"
    textColor: "{colors.web-surface}"
  web-button-secondary:
    backgroundColor: "{colors.web-surface}"
    textColor: "{colors.web-ink}"
    rounded: "{rounded.sm}"
    padding: "9px 14px"
    height: "44px"
  web-tab-active:
    backgroundColor: "{colors.web-river-teal}"
    textColor: "{colors.web-surface}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "44px"
---

# Design System: Pantauan TMAT Netra360

Sistem desain ini mencakup dua permukaan resmi Pantauan TMAT Netra360: **Laporan Email Harian** (`src/report_builder.py`, berkonsep *Panduan Lapangan Tropis*) dan **Aplikasi Web Operasional** (`web/src/**`, berkonsep *Peta Kontur Agronomi*). Keduanya berbagi disiplin Bahasa Indonesia polos EYD, mode terang siang hari kontras WCAG AA/AAA, dan prioritas piramida terbalik pada alat bermasalah.

## Overview

### Permukaan 1: Laporan Email Harian
**Creative North Star: "Panduan Lapangan Tropis"**

Laporan email harian pukul 07.00 WIB dirancang seperti lembar buku panduan lapangan yang tenang dan tegas di aplikasi Gmail Android, iOS, dan Web. Lembar putih datar di atas kanvas batu-hijau tipis menaruh seluruh alat `Tidak kirim` dan `Terlambat` tepat di bawah kepala laporan agar langsung terbaca pada layar pertama ponsel tanpa geser samping, lengkap dengan satu ketukan menuju `TMAT Single View` di Netra360.

### Permukaan 2: Aplikasi Web Operasional
**Creative North Star: "Peta Kontur Agronomi"**

Aplikasi web (`/`, `/perangkat/[imei]`, `/bandingkan`) melayani inspeksi harian tim teknis di ponsel lapangan maupun desktop kantor seperti membaca lembar peta survei agronomi 1:25.000. Bidang kerja menggunakan kanvas batu kapur sejuk (`web-canvas`) dengan panel putih berbingkai garis halus `1px`, menyatukan triage masalah, bilah filter global tersinkron URL, ruang kerja bertab (`Daftar perangkat`, `Peta sebaran`, `Rekap PT`), bilah pindah cepat antar-alat, dan penggaris skala kedalaman PP 57/2016 inline (`TmatDepthScale`).

**Key Characteristics:**
- Piramida terbalik mutlak: alat bermasalah selalu muncul paling atas sebelum ringkasan, peta, atau rekap per PT.
- Kontras siang hari WCAG AA/AAA terukur pada seluruh pasangan teks dan batas kontrol non-teks (`>= 3:1` untuk kontrol, `4,5:1` sampai `17,74:1` untuk teks).
- Bahasa Indonesia polos EYD: sentence case, tanpa tanda pisah em dash (`—` dilarang), tanggal penuh (`16 Desember 2026`), jam bertitik (`07.00 WIB`), desimal koma (`-36,6 cm`), dan seluruh angka/jumlah wajib memakai digit numerik (`2 alat`, `57 stasiun`, `7 hari`).
- Satu sumber kebenaran filter di web: daftar perangkat, peta Leaflet, dan jumlah tab selalu merujuk pada hasil saringan URL yang sama.

## Colors

### Email (Panduan Lapangan Tropis)
- **Peat Pine** (`peat-pine`, `peat-pine-deep`): Bingkai kepala email, judul subbagian, garis kepala tabel, dan tombol buka semua alat.
- **Signal Crimson** (`signal-crimson`, `signal-crimson-deep`): Khusus status `Tidak kirim`, durasi berhenti kritis, email error, dan tombol `Cek baterai dan sinyal`.
- **Amber Ochre** (`amber-ochre`, `amber-deep`, `amber-ink`): Peringatan status `Terlambat` (>3 hingga 24 jam).
- **Canopy Green** (`canopy-green`): Konfirmasi kondisi semua alat aktif dan strip `Kembali aktif`.
- **Field Stone & Paper** (`field-stone`, `paper-white`, `paper-subtle`): Kanvas luar dan lembar putih datar.

### Web (Peta Kontur Agronomi)
- **River Teal** (`web-river-teal`, `web-river-teal-hover`, `web-river-teal-wash`, `web-river-teal-muted`): Bilah kepala navigasi, tab aktif, tombol aksi utama, dan sorotan baris terpilih (`10,08:1` teks putih di atas `#0D4A45`; `7,60:1` teks sekunder `#CBE5E1`).
- **Bathymetric Blue** (`web-hydro-blue`, `web-hydro-wash`, `web-hydro-border`): Khusus telemetri air, curah hujan, garis batas dangkal `-10 cm`, dan zona `Sangat dangkal` (`7,22:1` di atas putih).
- **Semantic Triad Web**: Merah (`web-crimson`, `web-crimson-deep` pada `crimson-wash` `7,92:1`) khusus `Tidak kirim`, zona `Kering`, dan galat; Amber (`web-amber-deep` pada `amber-badge-bg` `6,37:1`) khusus `Terlambat` dan `GPS belum lock`; Hijau Kanopi (`web-canopy` pada `canopy-wash` `6,77:1`) khusus `Aktif`, zona `Ideal`, dan kelembaban tanah.
- **Survey Limestone & Hairline** (`web-canvas`, `web-surface`, `web-surface-tint`, `web-ink`, `web-ink-muted`, `web-border-hairline`, `web-border-control`): Kanvas anti-silau `#F6F7F4`, teks utama `#132422` (`14,99:1`), teks sekunder `#435350` (`8,10:1` di atas putih), dan batas kontrol `#6B7E7A` (`4,29:1` di atas putih).

### Named Rules
**The Hue-Tinted Secondary Rule.** Teks sekunder di atas pita berwarna (kepala hijau pinus/sungai, pita merah `Tidak kirim`, pita kuning `Terlambat`, pita hijau `Aktif`) wajib mengambil rona warna permukaan tersebut, bukan abu-abu netral.
**The Earned Crimson Rule.** Warna merah hanya boleh muncul pada alat berstatus `Tidak kirim`, zona `Kering`, angka masalahnya, pesan error, dan tombol aksinya; tidak pernah dipakai sebagai hiasan.

## Typography

### Email Fonts
- **Display & Body:** Native platform sans (`-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif`) agar langsung tampil di Gmail tanpa bergantung unduhan webfont.
- **Telemetry:** Native tabular monospace (`'SFMono-Regular', Menlo, Consolas, 'Roboto Mono', monospace`) untuk waktu kirim dan nilai TMAT.

### Web Fonts
- **Display (`web-display`):** `Archivo Variable` dipakai hemat khusus pada judul `h1` dan nama kode lokasi blok (`PT · Estate · Blok`) agar identitas kartografis tetap tegas.
- **UI & Body (`web-body`):** `Public Sans Variable` sebagai huruf kerja utama untuk navigasi, label kolom, kontrol filter, dan narasi analisis (ukuran dasar `14px`, rasio skala rapat `1,15` sampai `1,2`).
- **Telemetry (`web-telemetry`):** `Azeret Mono Variable` (`tabular-nums`) khusus angka TMAT (`cm`), hujan (`mm`), kelembaban (`%`), `IMEI`, koordinat, dan jam `WIB`.

### Named Rules
**The Sentence Case EYD Rule.** Seluruh judul, subjudul, label tabel, tombol, dan perubahan status ditulis dalam sentence case (kapital hanya di awal kalimat dan nama diri seperti PT, WIB, Netra360, TMAT, GPS) tanpa tanda pisah em dash (`—`).
**The Numeric Digits Rule.** Seluruh jumlah alat, durasi, pengukuran, persentase, dan hasil analisis AI wajib memakai digit numerik (`2 alat`, `57 stasiun`, `7 hari`, `-36,6 cm`), tidak pernah dieja menjadi kata bilangan.

## Layout

- **Email:** Lembar terpusat maks `680px`, bantalan `16px` desktop / `8px` ponsel (`<=600px`), urutan vertikal: kepala -> pita alat bermasalah -> strip pulih -> ringkasan & tabel PT -> tabel semua alat -> footer.
- **Web (`/`):** Kontainer maks `1280px` (`max-w-7xl`) dalam 3 lapis ringkas: (1) Ringkasan status klik-saring + Pita Triage Masalah + Analisis AI lipat; (2) Bilah Filter Global tersinkron URL (`Filter lanjutan` terlipat di ponsel); (3) Ruang Kerja Bertab (`Daftar perangkat`, `Peta sebaran`, `Rekap PT`) + `CompareDock` melayang di bawah saat `>= 1` alat dipilih (dengan padding bawah aman agar baris terakhir tidak tertutup).
- **Web (`/perangkat/[imei]`):** Bilah pindah cepat antar-alat (`Kembali ke ringkasan` yang menjaga filter URL, `Prev`/`Next` antrean masalah, popover `Pindah stasiun`, rentang `24 jam`/`7 hari`/`30 hari`) -> Kepala perangkat + `TmatDepthScale` penuh -> 3 Tab (`Ringkasan dan grafik`, `Analisis dan anomali`, `Riwayat per jam`).
- **Web (`/bandingkan`):** Chip alat terpilih -> Pemilih 57 alat yang otomatis terlipat saat `>= 2` alat dipilih -> 3 Grafik Overlay Sinkron langsung di bagian atas hasil -> Matriks Perbandingan Metrik -> Analisis Perbandingan AI/Aturan.

## Elevation & Depth

Baik Email maupun Web menolak *drop shadow* dekoratif, bayangan offset keras (`4px 4px 0`), kaca buram (*glassmorphism*), dan garis warna satu sisi. Hierarki dibentuk lewat bidang warna tipis (`web-surface` vs `web-surface-tint` vs `web-canvas`) dan garis `1px`. Di Web, elevasi ringan (`0 4px 16px rgba(19, 36, 34, 0.14)`) hanya dipakai pada komponen mengambang yang benar-benar menumpang di atas konten: `CompareDock`, popover `Pindah stasiun`, dan tooltip Recharts/Leaflet.

### Named Rules
**The Flat Ledger Rule.** Lembar email dan panel data web tidak memakai drop shadow berat, kartu bersarang, atau garis tepi satu sisi; hierarki dibentuk oleh pita warna semantik, ketebalan garis horizontal, dan skala ukuran teks.

## Shapes

Sudut lembut terukur: `4px` (`sm`) untuk tombol aksi web, input, select, tab, dan lencana status; `6px` (`md`) untuk panel kerja web, kontainer peta Leaflet, dan tombol aksi email; `8px` (`lg`) untuk bingkai luar lembar email. Tidak ada tombol, input, atau kartu berbentuk pil penuh (`9999px` hanya untuk titik penanda pin peta).

## Components

### Buttons & Controls
- Seluruh tombol, tautan aksi, input, select, dan tab memiliki tinggi sentuh minimum `44px`.
- Di Web: tombol utama memakai `.btn-primary` (`web-river-teal` `#0D4A45`), tombol sekunder memakai `.btn-secondary` (putih dengan batas `web-border-control` `#6B7E7A`), dan tombol bahaya memakai `.btn-danger` (`web-crimson` `#B42318`). Semua elemen interaktif aktif menampilkan `cursor: pointer`, status `:focus-visible` (`outline: 2px solid #0D4A45; outline-offset: 2px`), dan mematikan animasi non-esensial saat `prefers-reduced-motion: reduce`.

### Status Badges
- Selalu memadukan warna, ikon SVG fungsional, dan label teks eksplisit (`Tidak kirim`, `Terlambat`, `Aktif`, `Kering`, `Ideal`, `Sangat dangkal`, `GPS belum lock`, `N satelit`).

### TmatDepthScale (Web Signature Component)
- Penggaris skala kedalaman horizontal terkalibrasi dari `-60 cm` sampai `0 cm` dengan zona latar lembut (`Kering` `< -40 cm`, `Ideal` `-40` s.d. `-10 cm`, `Sangat dangkal` `> -10 cm`), garis batas survei tepat di `33,33%` (`-40 cm`) dan `83,33%` (`-10 cm`), serta penanda posisi nilai aktual alat. Tersedia dalam varian `compact` (pada kartu triage dan baris tabel) dan `full` (pada kepala halaman detail perangkat).

### CompareDock (Web Floating Tray)
- Baki melayang di dasar layar (`z-index: 1100`, di atas layer peta Leaflet) yang mengumpulkan 2 sampai 4 alat dari Pita Masalah, Daftar Perangkat, maupun popup Peta Sebaran, lengkap dengan tombol hapus per chip dan tautan langsung ke `/bandingkan?imei=...`.

## Do's and Don'ts

### Do:
- **Do** tempatkan pita alat bermasalah langsung di bawah kepala laporan/halaman agar terlihat di layar pertama ponsel (`390x844`) dan desktop (`1440x900`).
- **Do** sinkronkan filter global web ke URL query params agar Daftar Perangkat, Peta Sebaran, dan navigasi kembali dari Detail Perangkat tetap konsisten.
- **Do** gunakan Bahasa Indonesia polos EYD: tanggal penuh (`16 Desember 2026`), jam bertitik (`07.00 WIB`), desimal koma (`-36,6 cm`), dan angka selalu dalam digit numerik.
- **Do** pastikan seluruh target sentuh minimal `44px`, nol overflow horizontal di `390px`, dan semua elemen interaktif dapat dioperasikan lewat keyboard (`Tab`, `ArrowLeft`/`ArrowRight`, `Enter`/`Space`, `Escape`).

### Don't:
- **Don't** gunakan tanda pisah em dash (`—`), emoji dekoratif, label eyebrow/kicker di atas judul, bayangan offset keras, atau garis warna satu sisi di tepi kartu.
- **Don't** tampilkan 4 kartu KPI seragam di atas bagian alat bermasalah atau membiarkan pemilih 57 alat di `/bandingkan` tetap terbuka menutupi grafik ketika 2+ alat sudah terpilih.
- **Don't** gunakan teks abu-abu dingin (`#4B5563` / `#E5E7EB`) di atas pita berwarna merah, kuning, atau hijau, dan jangan bungkus angka atau label yang dapat meluber di layar sempit `390px`.
