---
name: Pantauan TMAT Netra360
description: Sistem desain email operasional harian berbasis Panduan Lapangan Tropis untuk tim teknis pemantauan tinggi muka air tanah (TMAT).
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
---

# Design System: Pantauan TMAT Netra360

## Overview

**Creative North Star: "Panduan Lapangan Tropis"**

Sistem desain ini membentuk laporan email harian pemantauan tinggi muka air tanah (TMAT) seperti buku panduan lapangan perkebunan yang tenang, tegas, dan terbaca jelas di bawah sinar matahari pagi. Seluruh keputusan visual melayani satu tugas operasional: membantu teknisi lapangan menemukan alat yang berhenti mengirim data pada layar pertama ponsel dalam hitungan detik, lalu melompat ke halaman baterai dan sinyal di Netra360 lewat satu ketukan.

Permukaan utama memakai lembar putih datar di atas kanvas batu-hijau tipis tanpa hiasan, bayangan dekoratif, kartu bersarang, atau empat kotak KPI seragam. Warna mencolok dikhususkan secara disiplin hanya untuk sinyal status nyata (`Tidak kirim`, `Terlambat`, `Aktif`) serta tombol aksi langsungnya, sehingga blok alat bermasalah di bagian paling atas seketika menjadi satu-satunya pusat perhatian.

**Key Characteristics:**
- Piramida terbalik mutlak: daftar alat bermasalah selalu tampil tepat di bawah kepala laporan sebelum ringkasan angka dan rekap PT.
- Kontras siang hari level WCAG AAA pada seluruh teks utama (6,80:1 hingga 17,74:1) dan teks sekunder berona serasi pada setiap pita berwarna.
- Bahasa Indonesia polos EYD (sentence case, tanpa tanda pisah em dash, tanggal penuh, jam bertitik, desimal koma) dipasangkan dengan angka telemetri rata tabular.
- Responsif mobile-first Gmail: blok prioritas 2 kolom di desktop meluruh menjadi tumpukan penuh dengan tombol 44px lebar penuh di ponsel (lebar 600px ke bawah).

## Colors

Palet terbatas pada hijau pinus gelap sebagai bingkai struktur, netral kertas siang hari untuk keterbacaan tabel panjang, serta triad status semantik yang hanya hadir saat membawa informasi alat.

### Primary
- **Peat Pine** (`peat-pine`): Bingkai kepala laporan, judul subbagian, garis kepala tabel, dan tombol sekunder buka dashboard penuh.
- **Signal Crimson** (`signal-crimson`): Aksen aksi utama untuk status `Tidak kirim`, durasi berhenti kritis, dan tombol `Cek baterai dan sinyal` pada blok bermasalah.

### Secondary
- **Amber Ochre** (`amber-ochre` / `amber-deep`): Peringatan status `Terlambat` (lebih dari 3 hingga 24 jam) beserta batas dan tombol aksinya.
- **Canopy Green** (`canopy-green`): Konfirmasi kondisi semua alat aktif, strip alat `Kembali aktif`, dan label status `Aktif`.

### Neutral
- **Field Stone** (`field-stone`): Kanvas latar luar email agar lembar putih utama terbingkai lembut.
- **Paper White & Paper Subtle** (`paper-white`, `paper-subtle`): Lembar isi utama, baris selang-seling ringan, dan latar footer.
- **Ink Charcoal & Ink Secondary** (`ink-charcoal`, `ink-secondary`): Teks utama dan keterangan sekunder di atas latar putih.
- **Crimson Ink Muted & Amber Ink Muted** (`crimson-ink-muted`, `amber-ink-muted`): Teks sekunder berona hangat di atas pita merah/kuning lembut agar tidak memakai abu-abu dingin di permukaan berwarna.

### Named Rules
**The Hue-Tinted Secondary Rule.** Teks sekunder di atas pita berwarna (kepala hijau pinus, pita merah `Tidak kirim`, pita kuning `Terlambat`, pita hijau `Aktif`) wajib mengambil rona warna permukaan tersebut, bukan abu-abu netral.
**The Earned Crimson Rule.** Warna merah bata tua hanya boleh muncul pada alat berstatus `Tidak kirim`, angka masalahnya, email error, dan tombol aksinya; tidak pernah dipakai sebagai hiasan.

## Typography

**Display Font:** Native platform sans (`-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif`)
**Body Font:** Native platform sans (`-apple-system, BlinkMacSystemFont, Roboto, 'Segoe UI', Arial, Helvetica, sans-serif`)
**Label/Mono Font:** Native tabular monospace (`'SFMono-Regular', Menlo, Consolas, 'Roboto Mono', monospace`)

**Character:** Tegas, langsung terbaca di aplikasi Gmail Android, iOS, dan Desktop tanpa bergantung pada unduhan webfont yang sering diblokir klien email. Monospace hanya dipakai untuk nilai telemetri (tanggal/jam kirim dan nilai TMAT cm) dengan `font-variant-numeric: tabular-nums`.

### Hierarchy
- **Headline** (700, 21px, line-height 1.25): Judul kepala email (`Pantauan TMAT pagi` / `siang` / `sore` / `malam`).
- **Duration Metric** (700, 20px desktop / 18px mobile, line-height 1.25): Durasi berhenti pada setiap alat bermasalah agar menjadi angka pertama yang terbaca.
- **Title** (700, 18px pada pita prioritas; 17px nama blok prioritas; 16px subjudul bagian): Penanda bagian dan identitas lokasi alat.
- **Body** (400, 14px, line-height 1.5): Kalimat pengantar singkat Bahasa Indonesia polos dan pesan error.
- **Telemetry** (400/700, 12px-13px monospace tabular): Waktu terakhir kirim dan nilai TMAT desimal koma.
- **Label** (700, 12px desktop / 11px mobile badge & sublabel): Badge status (`Tidak kirim`, `Terlambat`, `Aktif`) dan label wilayah.

### Named Rules
**The Sentence Case EYD Rule.** Seluruh judul, subjudul, label tabel, tombol, dan perubahan status ditulis dalam sentence case (kapital hanya di awal kalimat dan nama diri seperti PT, WIB, Netra360) tanpa tanda pisah em dash (`—`).

## Layout

Lembar utama berpusat dengan lebar maksimal 680px di atas kanvas luar dengan bantalan 16px di desktop dan 8px di ponsel (`<=600px`). Urutan vertikal selalu mengikuti piramida terbalik: kepala ringkas -> pita penuh alat bermasalah -> strip pulih (jika ada) -> satu kalimat ringkasan + tabel 5 kolom `Ringkasan per PT` -> tabel 4 kolom `Semua alat terpantau` -> footer dengan tombol dashboard utama.

Pada layar lebar (`>600px`), setiap baris alat bermasalah terbagi 2 kolom (identitas lokasi dan telemetri di kiri; durasi berhenti 20px dan tombol aksi 44px di kanan). Pada layar `<=600px`, keduanya meluruh menjadi satu kolom penuh tanpa geser samping. Jarak di atas subjudul selalu lebih lebar daripada jarak di bawahnya (`28px` atas vs `6px-10px` bawah).

## Elevation & Depth

Sistem ini sepenuhnya datar (flat) menggunakan lapisan warna halus dan garis pemisah tipis (`1px` antar baris, `2px` kepala tabel, `3px` batas atas pita peringatan) tanpa bayangan jatuh (*drop shadow*) atau efek kaca (*glassmorphism*). Penekanan hanya memakai bayangan dalam halus (`inset 0 2px 4px rgba(0, 0, 0, 0.25)`) saat tombol ditekan (`:active`).

### Named Rules
**The Flat Ledger Rule.** Lembar email tidak memakai drop shadow, kartu bersarang, atau garis tepi satu sisi; hierarki dibentuk oleh pita warna penuh, ketebalan garis batas horizontal, dan skala ukuran teks.

## Shapes

Sudut lembut terukur dengan tiga tingkat radius: `4px` (`sm`) untuk badge status dan tag perubahan, `6px` (`md`) untuk tombol aksi 44px dan kotak pesan error teknis, serta `8px` (`lg`, inner header/footer `7px`) untuk bingkai lembar utama. Tidak ada tombol atau kartu berbentuk pil penuh.

## Components

Komponen dirancang dengan gaya utilitarian lapangan yang tegas, mudah diketuk dengan ibu jari, dan selalu menyertakan teks status (tidak pernah warna saja).

### Buttons
- **Shape:** Sudut lembut sedang (`6px` radius), tinggi minimum `44px` (`min-height: 44px; padding: 11px 16px` / `11px 18px`), lebar penuh otomatis di layar `<=600px`.
- **Alert Action (`Cek baterai dan sinyal`):** Latar `signal-crimson` (atau `amber-deep` untuk terlambat) dengan teks putih tebal (`14px`).
- **Primary Dashboard (`Buka semua alat di Netra360`):** Latar `peat-pine` dengan teks putih tebal (`14px`).
- **Hover / Focus / Active:** Hover menggelapkan latar sekaligus menambah garis bawah (`text-decoration: underline`); active menambah bayangan dalam halus; focus menampilkan cincin fokus `3px solid #14332B` dengan offset `2px`.

### Chips (Status Badges)
- **Style:** Sudut `4px`, padding `2px 8px` (`2px 6px` di mobile), border padat `1px` kontras tinggi (`>=5:1`) dan teks tebal `12px` (`11px` di mobile).
- **Variants:** `Tidak kirim` (`crimson-badge-bg` / `signal-crimson`), `Terlambat` (`amber-badge-bg` / `amber-ink`), `Aktif` (`canopy-badge-bg` / `canopy-green`). Tag perubahan (`Baru hari ini`, `Sejak kemarin`, `Membaik`) tidak pernah mengulang kata statusnya.

### Priority Alert Band (Signature Component)
Pita lebar penuh tepat di bawah kepala email (`border-top: 3px`, latar `crimson-wash` / `amber-wash` / `canopy-wash` untuk kondisi semua aktif). Memisahkan setiap alat dengan garis horizontal halus sewarna pita, menempatkan lokasi `PT · Estate · Blok` (`17px` tebal) dan telemetri monospace di kiri, serta durasi berhenti (`20px` tebal) + tombol `Cek baterai dan sinyal` (tautan langsung IMEI `TMAT Single View`) di kanan.

## Do's and Don'ts

### Do:
- **Do** tempatkan pita alat bermasalah langsung di bawah kepala laporan agar 100% terlihat di layar pertama ponsel (`390x844`).
- **Do** sertakan tautan `Cek baterai dan sinyal` bertarget sentuh minimal `44px` mengarah ke `TMAT Single View` berdasarkan IMEI pada setiap alat bermasalah.
- **Do** gunakan Bahasa Indonesia polos EYD: tanggal penuh (`11 Desember 2026`), jam bertitik (`07.00 WIB`), desimal koma (`-36,6 cm`), dan label perubahan singkat tanpa mengulang kata status (`Baru hari ini`, `Sejak kemarin`).
- **Do** pertahankan teks `preheader` tersembunyi agar pratinjau inbox Gmail langsung menyebut blok bermasalah dan durasinya.

### Don't:
- **Don't** gunakan tanda pisah em dash (`—`), emoji dekoratif, label eyebrow di atas judul, atau penomoran bagian (`1.`, `2.`) yang tidak diperlukan.
- **Don't** tampilkan 4 kartu KPI seragam di atas bagian alat bermasalah, kartu bersarang, atau garis warna satu sisi di tepi kiri kotak.
- **Don't** gunakan teks abu-abu dingin (`#4B5563` / `#E5E7EB`) di atas pita berwarna merah, kuning, atau hijau, dan jangan bungkus label `(&gt;7 hari)` di dalam sel `white-space: nowrap` yang dapat meluber di layar 390px.
