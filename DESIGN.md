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

<!-- impeccable:design-map -->
Name: Pantauan TMAT Netra360
Colors: primary: peat-pine #14332B; secondary: amber-ochre #B45309; neutral: field-stone #EFF2F0; primary: signal-crimson #991B1B; secondary: canopy-green #14532D
Fonts: -apple-system (headline, title, duration-metric, body, label); SFMono-Regular (telemetry)
Spacing: xs 6px, sm 12px, md 16px, lg 24px, xl 28px
Radius: sm 4px, md 6px, lg 8px
North Star: "Panduan Lapangan Tropis"
Rules:
- The Hue-Tinted Secondary Rule. Teks sekunder di atas pita berwarna (kepala hijau pinus, pita merah `Tidak kirim`, pita kuning `Terlambat`, pita hijau `Aktif`) wajib mengambil rona warna permukaan tersebut, bukan abu-abu netral.
- The Earned Crimson Rule. Warna merah bata tua hanya boleh muncul pada alat berstatus `Tidak kirim`, angka masalahnya, email error, dan tombol aksinya; tidak pernah dipakai sebagai hiasan.
- The Sentence Case EYD Rule. Seluruh judul, subjudul, label tabel, tombol, dan perubahan status ditulis dalam sentence case (kapital hanya di awal kalimat dan nama diri seperti PT, WIB, Netra360) tanpa tanda pisah em dash (`—`).
- The Flat Ledger Rule. Lembar email tidak memakai drop shadow, kartu bersarang, atau garis tepi satu sisi; hierarki dibentuk oleh pita warna penuh, ketebalan garis batas horizontal, dan skala ukuran teks.
Don't:
- Don't gunakan tanda pisah em dash (`—`), emoji dekoratif, label eyebrow di atas judul, atau penomoran bagian (`1.`, `2.`) yang tidak diperlukan.
- Don't tampilkan 4 kartu KPI seragam di atas bagian alat bermasalah, kartu bersarang, atau garis warna satu sisi di tepi kiri kotak.
- Don't gunakan teks abu-abu dingin (`#4B5563` / `#E5E7EB`) di atas pita berwarna merah, kuning, atau hijau, dan jangan bungkus label `(&gt;7 hari)` di dalam sel `white-space: nowrap` yang dapat meluber di layar 390px.
Do:
- Do tempatkan pita alat bermasalah langsung di bawah kepala laporan agar 100% terlihat di layar pertama ponsel (`390x844`).
- Do sertakan tautan `Cek baterai dan sinyal` bertarget sentuh minimal `44px` mengarah ke `TMAT Single View` berdasarkan IMEI pada setiap alat bermasalah.
- Do gunakan Bahasa Indonesia polos EYD: tanggal penuh (`11 Desember 2026`), jam bertitik (`07.00 WIB`), desimal koma (`-36,6 cm`), dan label perubahan singkat tanpa mengulang kata status (`Baru hari ini`, `Sejak kemarin`).
- (+1 more)
Full: .impeccable/design-full.md (read a section when you need its detail)
