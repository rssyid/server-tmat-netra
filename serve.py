#!/usr/bin/env python3
"""Halaman arsip TMAT per jam. Baca SQLite, satu file, tanpa build.

    python3 serve.py --port 3002 --host 0.0.0.0
"""

from __future__ import annotations

import argparse
import gzip
import html
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from ekspor import xlsx_matriks, xlsx_stasiun

ROOT = Path(__file__).resolve().parent
DEFAULT_DB = ROOT / "data" / "tmat.db"
ASET = ROOT / "assets"
WIB = timezone(timedelta(hours=7))
BULAN = [
    "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]
BULAN_SINGKAT = [
    "", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
]
NETRA_SINGLE = (
    "https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view"
    "?orgId=19&var-station="
)
AREA = ["Kalbar", "Riau"]

SCRIPT_WA = """<script>
(function(){
  var ta=document.getElementById('teks-wa');
  var status=document.getElementById('status-wa');
  var cadangan=document.getElementById('cadangan-wa');
  function salin(){
    if(!ta||!ta.value){return;}
    ta.focus(); ta.select();
    try{ ta.setSelectionRange(0, ta.value.length); }catch(e){}
    var ok=false;
    try{ ok=document.execCommand('copy'); }catch(e){ ok=false; }
    if(ok){
      status.textContent='Teks tersalin. Tempel langsung di WhatsApp.';
      cadangan.hidden=true;
    }else{
      status.textContent='Salin otomatis ditolak browser. Salin teks dari kotak di bawah.';
      cadangan.hidden=false; cadangan.open=true;
    }
  }
  var b=document.getElementById('tombol-wa'); if(b){b.addEventListener('click', salin);}
  var b2=document.getElementById('salin-ulang'); if(b2){b2.addEventListener('click', salin);}
})();
</script>"""

IKON_SALIN = (
    '<svg class="ikon" viewBox="0 0 16 16" aria-hidden="true">'
    '<rect x="5.5" y="5.5" width="8" height="8.5" rx="1.5"/>'
    '<path d="M10.5 5.5V3.5A1.5 1.5 0 0 0 9 2H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h2"/>'
    "</svg>"
)
IKON_UNDUH = (
    '<svg class="ikon" viewBox="0 0 16 16" aria-hidden="true">'
    '<path d="M8 2.5v7.5m0 0-3-3m3 3 3-3M2.5 12.5h11"/>'
    "</svg>"
)
IKON_KEMBALI = (
    '<svg class="ikon" viewBox="0 0 16 16" aria-hidden="true">'
    '<path d="M13 8H3.5m0 0 4-4M3.5 8l4 4"/>'
    "</svg>"
)
IKON_LUAR = (
    '<svg class="ikon" viewBox="0 0 16 16" aria-hidden="true">'
    '<path d="M9.5 2.5h4v4m0-4L7.5 8.5M12.5 9.5V12A1.5 1.5 0 0 1 11 13.5H4A1.5 1.5 0 0 1 2.5 12V5A1.5 1.5 0 0 1 4 3.5h2.5"/>'
    "</svg>"
)
IKON_NAIK = (
    '<svg class="ikon-kecil" viewBox="0 0 12 12" aria-hidden="true">'
    '<path d="M6 9.5v-7m0 0L3 5.5m3-3 3 3"/>'
    "</svg>"
)
IKON_TURUN = (
    '<svg class="ikon-kecil" viewBox="0 0 12 12" aria-hidden="true">'
    '<path d="M6 2.5v7m0 0-3-3m3 3 3-3"/>'
    "</svg>"
)

FONTS = """
@font-face{font-family:"Mona Sans";font-style:normal;font-weight:200 900;font-display:swap;
src:url("/assets/fonts/mona-sans-var.woff2") format("woff2")}
@font-face{font-family:"JetBrains Mono";font-style:normal;font-weight:400;font-display:swap;
src:url("/assets/fonts/jetbrains-mono-400.woff2") format("woff2")}
@font-face{font-family:"JetBrains Mono";font-style:normal;font-weight:600;font-display:swap;
src:url("/assets/fonts/jetbrains-mono-600.woff2") format("woff2")}
"""

CSS = """
:root{
--bg:#FFFFFF;--bg-subtle:#FAFAFA;--bg-hover:#F4F4F5;--bg-track:#F4F4F5;
--ink:#09090B;--ink-2:#3F3F46;--muted:#71717A;
--line:#E4E4E7;--line-strong:#D4D4D8;--line-soft:#F4F4F5;
--btn-dark:#18181B;--btn-dark-hover:#27272A;
--red:#B91C1C;--red-dot:#DC2626;--red-bg:#FEF2F2;--red-line:#FECACA;
--amber:#B45309;--amber-dot:#D97706;--amber-bg:#FFFBEB;--amber-line:#FDE68A;
--green:#15803D;--green-dot:#16A34A;--green-bg:#F0FDF4;--green-line:#BBF7D0;
--dry:#9A3412;--dry-bg:#FFF4ED;--dry-bar:#EA580C;
--wet:#1D4ED8;--wet-bg:#EFF6FF;--wet-bar:#2563EB;
--ideal-bar:#D4D4D8;--kosong-bar:#F4F4F5;
--seri-tmat:#18181B;--seri-hujan:#3B82F6;--seri-tanah:#A16207;--seri-hujan-garis:#DBEAFE;
--sans:"Mona Sans",system-ui,-apple-system,"Segoe UI",sans-serif;
--mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
--r:6px;--r-sm:4px}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scrollbar-color:var(--line-strong) var(--bg-subtle)}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 var(--sans);
font-variant-numeric:tabular-nums;caret-color:var(--ink);-webkit-font-smoothing:antialiased}
::selection{background:#E4E4E7;color:var(--ink)}
a{color:var(--ink);text-decoration:none;text-underline-offset:3px}
a:hover{text-decoration:underline}
a:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{
outline:2px solid var(--ink);outline-offset:2px;border-radius:var(--r-sm)}
.ikon{width:14px;height:14px;flex:0 0 14px;fill:none;stroke:currentColor;stroke-width:1.75;
stroke-linecap:round;stroke-linejoin:round}
.ikon-kecil{width:11px;height:11px;vertical-align:-1px;margin-left:3px;fill:none;stroke:currentColor;
stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.dot{display:inline-block;width:7px;height:7px;border-radius:50%;flex:0 0 7px}
.dot-ok{background:var(--green-dot)}
.dot-amber{background:var(--amber-dot)}
.dot-red{background:var(--red-dot)}
.dot-dry{background:var(--dry-bar)}
.dot-wet{background:var(--wet-bar)}
.wrap{max-width:1360px;margin:0 auto;padding:0 24px}
.topbar{background:var(--bg-subtle);border-bottom:1px solid var(--line);padding:11px 0}
.topbar-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px}
.crumb{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.crumb a{color:var(--muted);font-size:14px;font-weight:500}
.crumb a:hover{color:var(--ink);text-decoration:none}
.crumb .sep{color:var(--line-strong);font-size:14px;user-select:none}
.topbar h1{font-size:15px;font-weight:600;line-height:1.3;letter-spacing:-0.015em;margin:0;color:var(--ink)}
.topbar .dateline{margin:0;color:var(--muted);font-size:12px;line-height:1.4}
.topbar .dateline .angka{font-family:var(--mono);color:var(--ink-2)}
main.wrap{padding-top:16px;padding-bottom:44px}
.status-strip{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;
gap:8px 16px;padding:0 0 12px;border-bottom:1px solid var(--line)}
.stat-group{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;font-size:13px;color:var(--ink-2)}
.stat-item{display:inline-flex;align-items:center;gap:6px;color:var(--ink-2);text-decoration:none}
a.stat-item:hover{color:var(--ink);text-decoration:underline}
.stat-item b{font-family:var(--mono);font-weight:600;color:var(--ink)}
.stat-item.is-kritis b,.stat-item.is-kritis{color:var(--red)}
.stat-item.is-kering b{color:var(--dry)}
.stat-item.is-hujan b{color:var(--wet)}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:10px 0;
border-bottom:1px solid var(--line);margin:0 0 22px}
.toolbar .label{color:var(--muted);font-size:12px;font-weight:500}
.toolbar .kanan{margin-left:auto;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.grup-chip{display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center}
.seg{display:inline-flex;align-items:center;background:var(--bg-track);padding:3px;border-radius:var(--r);
gap:2px}
.seg a{display:inline-flex;align-items:center;justify-content:center;min-height:28px;padding:0 10px;
border-radius:var(--r-sm);font-size:12.5px;font-weight:500;color:var(--ink-2);text-decoration:none;
transition:background-color 120ms ease,color 120ms ease}
.seg a:hover{color:var(--ink);text-decoration:none}
.seg a[aria-current=page]{background:var(--bg);color:var(--ink);font-weight:600;
box-shadow:0 1px 2px rgba(9,9,11,.08)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;
padding:0 11px;border:1px solid var(--line-strong);border-radius:var(--r);background:var(--bg);
color:var(--ink);font:500 12.5px/1.2 var(--sans);cursor:pointer;text-decoration:none;
transition:background-color 120ms ease,border-color 120ms ease}
.btn:hover{background:var(--bg-hover);border-color:#A1A1AA;text-decoration:none}
.btn[aria-current=page]{background:var(--btn-dark);color:#FFFFFF;border-color:var(--btn-dark)}
.btn[aria-current=page]:hover{background:var(--btn-dark-hover);border-color:var(--btn-dark-hover)}
.btn-dark{background:var(--btn-dark);color:#FFFFFF;border-color:var(--btn-dark);font-weight:500}
.btn-dark:hover{background:var(--btn-dark-hover);border-color:var(--btn-dark-hover);color:#FFFFFF}
.btn-ghost{border-color:transparent;background:transparent;color:var(--muted);padding:0 8px}
.btn-ghost:hover{background:var(--bg-hover);border-color:transparent;color:var(--ink)}
.btn-kecil{min-height:30px;padding:0 9px;font-size:12px}
select,.tanggal{min-height:34px;padding:0 10px;font:500 12.5px/1.2 var(--sans);color:var(--ink);
border:1px solid var(--line-strong);border-radius:var(--r);background:var(--bg);cursor:pointer}
select:hover,.tanggal:hover{border-color:#A1A1AA}
.seksi{margin:0 0 28px}
.kepala-bagian{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;
gap:8px 16px;margin:0 0 6px}
.seksi-judul{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.seksi h2{font-size:15px;font-weight:600;letter-spacing:-0.015em;line-height:1.3;margin:0;color:var(--ink)}
.cnt{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;
padding:0 6px;border-radius:999px;background:var(--bg-track);color:var(--ink-2);
font-family:var(--mono);font-size:11.5px;font-weight:600}
.cnt.is-kritis{background:var(--red-bg);color:var(--red)}
p.note{margin:0 0 12px;color:var(--muted);font-size:12.5px;max-width:74ch;line-height:1.5}
.isu-list{list-style:none;margin:0;padding:0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.isu-list li{padding:9px 4px;border-bottom:1px solid var(--line-soft);display:flex;flex-wrap:wrap;
align-items:center;justify-content:space-between;gap:6px 14px;transition:background-color 120ms ease}
.isu-list li:last-child{border-bottom:0}
.isu-list li:hover{background:var(--bg-subtle)}
.isu-utama{min-width:0;flex:1 1 360px}
.isu-baris1{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.isu-nama{font-size:13.5px;font-weight:600;color:var(--ink);display:inline-flex;align-items:center;
gap:7px;text-decoration:none}
.isu-nama:hover{text-decoration:underline}
.isu-ket{margin:2px 0 0 14px;color:var(--muted);font-size:12px;line-height:1.45}
.isu-ket time,.isu-ket .angka{color:var(--ink-2);font-family:var(--mono);font-size:11.5px}
.isu-link{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:500;
color:var(--muted);padding:4px 6px;border-radius:var(--r-sm)}
.isu-link:hover{color:var(--ink);background:var(--bg-hover);text-decoration:none}
.tag{display:inline-flex;align-items:center;gap:5px;padding:1px 7px;border-radius:var(--r-sm);
font-size:11.5px;font-weight:600;line-height:1.4;white-space:nowrap;border:1px solid transparent}
.s-tidak{background:var(--red-bg);color:var(--red);border-color:var(--red-line)}
.s-lambat{background:var(--amber-bg);color:var(--amber);border-color:var(--amber-line)}
.s-aktif{background:var(--green-bg);color:var(--green);border-color:var(--green-line)}
.st-tenang{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:500;color:var(--ink-2)}
.val-tenang{font-family:var(--mono);font-size:12px;font-weight:500;color:var(--ink)}
.aman-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid var(--line);
border-bottom:1px solid var(--line);background:var(--bg-subtle);color:var(--ink-2);font-size:13px;font-weight:500}
.salin-teks,.sr-only{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;opacity:0}
.teks-wa{white-space:pre-wrap;background:var(--bg-subtle);border:1px solid var(--line);
border-radius:var(--r);padding:12px;font:12.5px/1.45 var(--mono);margin:8px 0;
max-height:280px;overflow:auto;color:var(--ink)}
.leg-kpn{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;font-size:12px;color:var(--muted)}
.leg-item{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.sw{display:inline-block;width:10px;height:10px;border-radius:2px;border:1px solid var(--line-strong)}
.sw-dry{background:var(--dry-bg);border-color:#FDBA74}
.sw-ideal{background:var(--bg);border-color:var(--line-strong)}
.sw-wet{background:var(--wet-bg);border-color:#93C5FD}
.scroll{overflow:auto;max-height:calc(100vh - 110px);border:1px solid var(--line);
border-radius:var(--r);background:var(--bg)}
table{border-collapse:collapse;width:100%}
caption{text-align:left;padding:8px 12px;color:var(--muted);font-size:11.5px;
background:var(--bg-subtle);border-bottom:1px solid var(--line)}
th,td{padding:6px 6px;text-align:right;font-size:12.5px;white-space:nowrap;
border-bottom:1px solid var(--line-soft)}
thead th{position:sticky;background:var(--bg-subtle);color:var(--muted);font-size:11.5px;
font-weight:600;z-index:1}
thead tr:first-child th{top:0;border-bottom:1px solid var(--line)}
thead tr:first-child th.jam{text-align:left;padding-left:8px;border-left:1px solid var(--line);color:var(--ink-2)}
thead tr:nth-child(2) th{top:28px;border-bottom:1px solid var(--line);font-family:var(--mono);
font-size:11px;font-weight:500;color:var(--muted)}
thead tr:nth-child(2) th.hari-baru,td.hari-baru{border-left:1px solid var(--line)}
th.alat,td.alat{position:sticky;left:0;background:var(--bg);text-align:left;
z-index:2;min-width:210px;padding-left:12px;border-right:1px solid var(--line)}
thead th.alat{z-index:3;background:var(--bg-subtle)}
tbody tr:hover th.alat,tbody tr:hover td{background-color:var(--bg-subtle)}
tbody tr:hover td.dangkal{background-color:#DBEAFE}
tbody tr:hover td.kering{background-color:#FFEDD5}
.alat a.nama{display:inline-flex;align-items:center;min-height:24px;color:var(--ink);
font-weight:600;font-size:13px;text-decoration:none}
.alat a.nama:hover{text-decoration:underline}
.alat .lokasi{display:block;color:var(--muted);font-size:11px;line-height:1.3;margin-top:1px}
.alat .lokasi b{font-weight:600;color:var(--ink-2)}
th.status,td.status{text-align:left;min-width:104px;white-space:normal}
th.akhir,td.akhir{min-width:68px;font-family:var(--mono);font-weight:600}
th.baterai,td.baterai{text-align:left;min-width:86px;white-space:normal}
th.jaringan,td.jaringan{text-align:left;min-width:88px;white-space:normal}
td.status .d,td.baterai .d,td.jaringan .d{display:block;color:var(--muted);font-size:11px;
font-family:var(--mono);margin-top:1px}
td.v{min-width:40px;font-family:var(--mono);font-size:11.5px;color:var(--ink-2)}
td.jam,th.jam{padding-left:4px;padding-right:4px}
td.dangkal{background:var(--wet-bg);color:var(--wet);font-weight:600}
td.kering{background:var(--dry-bg);color:var(--dry);font-weight:600}
td.kosong{color:#A1A1AA}
tr.grup th{background:var(--bg-subtle);text-align:left;font-size:11px;font-weight:600;
color:var(--muted);letter-spacing:.06em;border-bottom:1px solid var(--line);position:static;
padding:6px 12px}
.pita-sel{display:none}
.pita-24{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:2px;height:6px;
margin-top:6px;width:100%}
.pita-24 span{display:block;border-radius:1px;background:var(--kosong-bar)}
.pita-24 span.kering{background:var(--dry-bar)}
.pita-24 span.ideal{background:var(--ideal-bar)}
.pita-24 span.dangkal{background:var(--wet-bar)}
.pita-ket{display:block;font-size:11.5px;color:var(--muted);margin-top:4px;line-height:1.35}
.sorot{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid var(--line);
border-bottom:1px solid var(--line);margin:0 0 14px}
.sorot > div{padding:12px 16px 12px 0;border-right:1px solid var(--line-soft);padding-left:16px}
.sorot > div:first-child{padding-left:0}
.sorot > div:last-child{border-right:0}
.sorot dt{color:var(--muted);font-size:11.5px;font-weight:500}
.sorot dd{margin:3px 0 0;font-family:var(--mono);font-size:20px;font-weight:600;
letter-spacing:-0.02em;line-height:1.2;color:var(--ink)}
.sorot dd small{display:block;font-family:var(--sans);font-size:12px;font-weight:400;
color:var(--muted);letter-spacing:0;margin-top:3px;line-height:1.35}
.grafik{margin:0;padding:10px 0 6px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);
position:relative}
.grafik-identitas{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;padding:0 0 6px}
.grafik-identitas b{font-weight:600;font-size:14px;color:var(--ink)}
.grafik-identitas span{color:var(--muted);font-size:12.5px}
.grafik-kepala{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;
gap:8px 14px;padding:0 0 8px}
.legenda-series{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12.5px}
.legenda-series label{display:inline-flex;align-items:center;gap:7px;min-height:32px;cursor:pointer;
color:var(--ink-2);font-weight:500}
.legenda-series input[type="checkbox"]{accent-color:var(--btn-dark);width:15px;height:15px;margin:0;
cursor:pointer}
.legenda-series label::before{content:"";display:inline-block;flex:0 0 14px;width:14px}
.legenda-series label.leg-tmat::before{height:2px;background:var(--seri-tmat)}
.legenda-series label.leg-tanah::before{height:0;border-top:2px dashed var(--seri-tanah)}
.legenda-series label.leg-hujan::before{height:9px;width:9px;flex-basis:9px;border-radius:1px;
background:var(--seri-hujan)}
.grafik-tombol{display:flex;flex-wrap:wrap;gap:6px}
.grafik .plot{width:100%;height:330px;display:block;overflow:hidden;border:0;background:var(--bg);
cursor:crosshair;touch-action:pan-y}
.grafik .g-grid{stroke:var(--line-soft);stroke-width:1}
.grafik .g-axis{stroke:var(--line);stroke-width:1}
.grafik .g-batas-kering{stroke:var(--dry);stroke-width:1;stroke-dasharray:4 3;opacity:.7}
.grafik .g-batas-dangkal{stroke:var(--wet);stroke-width:1;stroke-dasharray:4 3;opacity:.7}
.grafik .g-batas-teks{font-size:11px;font-weight:600;paint-order:stroke;stroke:var(--bg);
stroke-width:3px;stroke-linejoin:round;font-family:var(--sans)}
.grafik .g-batas-teks-kering{fill:var(--dry)}
.grafik .g-batas-teks-dangkal{fill:var(--wet)}
.grafik .g-label{fill:var(--muted);font-size:11px;font-family:var(--mono)}
.grafik .g-judul-sumbu{fill:var(--muted);font-size:11px;font-family:var(--sans);font-weight:500}
.grafik .g-silang{stroke:var(--ink);stroke-width:1;stroke-dasharray:2 3;pointer-events:none}
.grafik .g-titik{stroke:#FFFFFF;stroke-width:1.5;pointer-events:none}
.grafik .g-titik-tmat{fill:var(--seri-tmat)}
.grafik .g-titik-tanah{fill:var(--seri-tanah)}
.grafik .g-titik-hujan{fill:var(--seri-hujan)}
.grafik .g-garis{fill:none;stroke-width:1.85;stroke-linejoin:round;stroke-linecap:round}
.grafik .g-tmat{stroke:var(--seri-tmat)}
.grafik .g-tanah{stroke:var(--seri-tanah);stroke-width:1.35;stroke-dasharray:5 3}
.grafik .g-batang{fill:var(--seri-hujan)}
.grafik .g-hujan-grid{stroke:var(--seri-hujan-garis);stroke-width:1;stroke-dasharray:3 4}
.grafik .g-pilih{fill:var(--ink);opacity:.08;stroke:var(--ink);stroke-width:1}
.grafik .g-hit{cursor:crosshair}
.grafik-tip{position:absolute;z-index:4;background:var(--btn-dark);color:#FFFFFF;border-radius:var(--r);
padding:7px 10px;font-size:12px;line-height:1.45;white-space:nowrap;pointer-events:none;
box-shadow:0 6px 18px rgba(9,9,11,.18)}
.pager{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0 10px}
.pager .label{color:var(--muted);font-size:12px;font-weight:500}
.kosong-panel{font-size:14px;padding:14px 0;max-width:60ch;color:var(--ink-2)}
.catatan{color:var(--muted);font-size:12px;max-width:76ch;margin:8px 0 0;line-height:1.5}
.tabel-sub{margin:0 0 8px;color:var(--muted);font-size:12px;line-height:1.45}
.kaki{padding:16px 0 32px;border-top:1px solid var(--line);color:var(--muted);font-size:12px;line-height:1.5}
.kaki p{margin:0 0 3px}
table th a{color:inherit;text-decoration:none;display:inline-flex;align-items:center}
table th a:hover{color:var(--ink);text-decoration:underline}
.tabel-jam th[scope=row]{text-align:left;font-weight:500;color:var(--ink);font-family:var(--mono);
font-size:11.5px;padding-left:12px}
.tabel-jam th[scope=col]:first-child{text-align:left;padding-left:12px}
@media (prefers-reduced-motion:reduce){
  *{transition-duration:.01ms!important;animation-duration:.01ms!important;scroll-behavior:auto!important}
}
@media (max-width:900px){
  .wrap{padding:0 16px}
  main.wrap{padding-top:12px}
  .btn,.btn-kecil,select,.tanggal{min-height:44px;font-size:13px}
  .seg a{min-height:44px;padding:0 12px;font-size:13px}
  .isu-nama,.isu-link,.legenda-series label{min-height:44px}
  .isu-ket{margin-left:0}
  .toolbar .kanan{margin-left:0;width:100%}
  .sorot{grid-template-columns:1fr 1fr}
  .sorot > div{padding:10px 10px 10px 0;border-bottom:1px solid var(--line-soft)}
  .sorot > div:nth-child(2n){border-right:0;padding-left:12px;padding-right:0}
  .sorot > div:nth-last-child(-n+2){border-bottom:0}
  .scroll.matriks-wrap{max-height:none;overflow:visible;border:0;border-radius:0;background:transparent}
  .tabel-matriks{display:block}
  .tabel-matriks caption{display:block;padding:8px 0;background:transparent;border-bottom:1px solid var(--line)}
  .tabel-matriks thead{display:none}
  .tabel-matriks tbody{display:block}
  .tabel-matriks tr.grup{display:block}
  .tabel-matriks tr.grup th{display:block;padding:8px 0 6px;background:transparent;
  border-bottom:1px solid var(--line);margin-top:10px}
  .tabel-matriks tr.baris-alat{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;
  padding:10px 0 12px;background:transparent;border-bottom:1px solid var(--line)}
  .tabel-matriks tr.baris-alat:hover th.alat,.tabel-matriks tr.baris-alat:hover td{background:transparent}
  .tabel-matriks th.alat{position:static;grid-column:1 / 3;min-width:0;padding:0 8px 6px 0;border:0;
  white-space:normal;background:transparent}
  .tabel-matriks .alat a.nama{min-height:44px;font-size:14.5px}
  .tabel-matriks .alat .lokasi{margin-top:-6px}
  .tabel-matriks td.jam{display:none}
  .tabel-matriks td.status{grid-column:3 / 4;grid-row:1;display:flex;flex-direction:column;
  align-items:flex-end;justify-content:center;padding:0 0 6px;border:0;text-align:right;white-space:normal}
  .tabel-matriks td.akhir,.tabel-matriks td.baterai,.tabel-matriks td.jaringan{
  display:block;min-width:0;padding:6px 8px 6px 0;border:0;border-top:1px solid var(--line-soft);
  text-align:left;white-space:normal;background:transparent}
  .tabel-matriks td.akhir.kering{background:var(--dry-bg);padding-left:8px;border-radius:var(--r-sm)}
  .tabel-matriks td.akhir.dangkal{background:var(--wet-bg);padding-left:8px;border-radius:var(--r-sm)}
  .tabel-matriks td.baterai,.tabel-matriks td.jaringan{padding-left:10px;border-left:1px solid var(--line-soft)}
  .tabel-matriks td.akhir::before,.tabel-matriks td.baterai::before,.tabel-matriks td.jaringan::before{
  content:attr(data-label);display:block;font-family:var(--sans);font-size:11px;font-weight:500;
  color:var(--muted);margin-bottom:2px}
  .tabel-matriks td.akhir.kering::before{color:var(--dry)}
  .tabel-matriks td.akhir.dangkal::before{color:var(--wet)}
  .tabel-matriks td.akhir{font-size:14px}
  .tabel-matriks td.pita-sel{display:block;grid-column:1 / -1;padding:6px 0 0;border:0;text-align:left;
  white-space:normal}
  .grafik .plot{height:290px}
}
"""


def esc(value: object) -> str:
    return html.escape(str(value if value is not None else ""))


def num(value: float | None, decimals: int = 1) -> str:
    if value is None:
        return "–"
    return f"{value:.{decimals}f}".replace(".", ",")


def parse_hour(hour_iso: str) -> datetime:
    return datetime.strptime(hour_iso, "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=timezone.utc
    )


def wib(hour_iso: str) -> datetime:
    return parse_hour(hour_iso).astimezone(WIB)


def label_jam(hour_iso: str) -> str:
    return wib(hour_iso).strftime("%H.00")


def label_tanggal(hour_iso: str) -> str:
    dt = wib(hour_iso)
    return f"{dt.day} {BULAN[dt.month]}"


def label_singkat(hour_iso: str) -> str:
    dt = wib(hour_iso)
    return f"{dt.day} {BULAN_SINGKAT[dt.month]}"


def label_lengkap(hour_iso: str) -> str:
    dt = wib(hour_iso)
    return f"{dt.day} {BULAN[dt.month]} {dt.year} pukul {dt.strftime('%H.%M')} WIB"


def zona(value: float | None) -> str:
    if value is None:
        return "kosong"
    if value > -10:
        return "dangkal"
    if value >= -40:
        return "ideal"
    return "kering"


NAMA_ZONA = {
    "dangkal": "Sangat dangkal",
    "ideal": "Ideal",
    "kering": "Kering",
    "kosong": "Tanpa angka",
}


def durasi(jam: float) -> str:
    if jam < 1:
        return "kurang dari 1 jam"
    if jam < 24:
        return f"{int(jam)} jam"
    return f"{int(jam // 24)} hari"


def status_pengiriman(
    terakhir_iso: str | None, sekarang: datetime
) -> tuple[str, str, str]:
    """Kembalikan (status, durasi, kelas CSS) dari jam kirim terakhir."""
    if not terakhir_iso:
        return "Tidak ada data", "belum ada di arsip", "s-tidak"
    selisih = (sekarang - parse_hour(terakhir_iso)).total_seconds()
    jam = max(0.0, selisih / 3600.0)
    teks = durasi(jam)
    if jam <= 3:
        return "Aktif", teks, "s-aktif"
    if jam <= 24:
        return "Terlambat", teks, "s-lambat"
    return "Tidak kirim", teks, "s-tidak"


def status_baterai(soc: float | None) -> tuple[str, str]:
    """Ambang SOC: di bawah 30 lemah, 30 sampai 50 waspada."""
    if soc is None:
        return "–", ""
    if soc < 30:
        return "Lemah", "s-tidak"
    if soc <= 50:
        return "Waspada", "s-lambat"
    return "Normal", "s-aktif"


def status_sinyal(rtt: float | None) -> tuple[str, str]:
    """rtt per jam: di bawah 150 ms baik, 150 sampai 500 waspada, di atas 500 lemah."""
    if rtt is None:
        return "–", ""
    if rtt > 500:
        return "Lemah", "s-tidak"
    if rtt >= 150:
        return "Waspada", "s-lambat"
    return "Baik", "s-aktif"


def qs(**kwargs: str) -> str:
    bagian = [f"{k}={quote(str(v))}" for k, v in kwargs.items() if v]
    return "?" + "&amp;".join(bagian) if bagian else ""


def open_db(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def jam_terakhir(conn: sqlite3.Connection) -> list[str]:
    """24 jam terakhir yang sudah lewat. Jam berjalan belum lengkap, jadi tidak ditampilkan."""
    batas = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    row = conn.execute(
        "SELECT MAX(hour_iso) AS h FROM reading WHERE hour_iso < ?",
        (batas.strftime("%Y-%m-%dT%H:%M:%SZ"),),
    ).fetchone()
    if not row or not row["h"]:
        return []
    akhir = parse_hour(row["h"])
    return [
        (akhir - timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M:%SZ")
        for i in range(23, -1, -1)
    ]


def muat_stasiun(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """Satu baris per alat, ditempel nilai dari jam kirim terakhirnya."""
    return conn.execute(
        """SELECT s.imei, s.name, s.region, s.pt, s.estate, s.block,
                  r.hour_iso AS terakhir, r.tmat_cm AS nilai_terakhir,
                  r.batt_soc, r.batt_v, r.batt_cur, r.batt_temp,
                  r.rtt_ms, r.uplink_mode
           FROM station s
           LEFT JOIN reading r ON r.imei = s.imei
             AND r.hour_iso = (SELECT MAX(hour_iso) FROM reading WHERE imei = s.imei)
           ORDER BY s.pt, s.estate, s.name"""
    ).fetchall()


def sejak_masalah(
    conn: sqlite3.Connection, imei: str, syarat_ok: str, syarat_masalah: str
) -> str | None:
    """Jam pertama masalah beruntun yang sedang terjadi sekarang."""
    ok = conn.execute(
        f"SELECT MAX(hour_iso) AS h FROM reading WHERE imei = ? AND {syarat_ok}",
        (imei,),
    ).fetchone()["h"]
    return conn.execute(
        f"""SELECT MIN(hour_iso) AS h FROM reading
            WHERE imei = ? AND {syarat_masalah} AND hour_iso > COALESCE(?, '')""",
        (imei, ok),
    ).fetchone()["h"]


def masalah_alat(
    conn: sqlite3.Connection, s: sqlite3.Row, sekarang: datetime
) -> list[tuple[str, str, str, str, str]]:
    """(teks, kelas, waktu data, sejak, sejak ISO). Kosong berarti aman."""
    masalah: list[tuple[str, str, str, str, str]] = []
    status, lama, kelas = status_pengiriman(s["terakhir"], sekarang)
    waktu = label_lengkap(s["terakhir"]) if s["terakhir"] else ""
    if kelas != "s-aktif":
        if s["nilai_terakhir"] is None:
            masalah.append(("Tidak ada data", kelas, "", "", ""))
        else:
            masalah.append((f"{status} {lama}", kelas, waktu, waktu, s["terakhir"] or ""))
    label_b, kelas_b = status_baterai(s["batt_soc"])
    if kelas_b in ("s-tidak", "s-lambat"):
        syarat_ok, syarat_masalah = (
            ("batt_soc >= 30", "batt_soc < 30")
            if kelas_b == "s-tidak"
            else ("batt_soc > 50", "batt_soc <= 50")
        )
        mulai = sejak_masalah(conn, s["imei"], syarat_ok, syarat_masalah)
        masalah.append(
            (
                f"Baterai {label_b.lower()} {num(s['batt_soc'], 0)}%",
                kelas_b,
                waktu,
                label_lengkap(mulai) if mulai else waktu,
                mulai or s["terakhir"] or "",
            )
        )
    label_s, kelas_s = status_sinyal(s["rtt_ms"])
    if kelas_s == "s-tidak":
        mulai = sejak_masalah(conn, s["imei"], "rtt_ms <= 500", "rtt_ms > 500")
        masalah.append(
            (
                f"Sinyal lemah {num(s['rtt_ms'], 0)} ms",
                kelas_s,
                waktu,
                label_lengkap(mulai) if mulai else waktu,
                mulai or s["terakhir"] or "",
            )
        )
    return masalah


def render(judul: str, isi: str, kepala: str) -> str:
    return f"""<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(judul)}</title><style>{FONTS}{CSS}</style></head>
<body>{kepala}<main class="wrap">{isi}</main></body></html>"""


def masthead(
    judul: str, dateline: str, induk: tuple[str, str] | None = None
) -> str:
    jejak = (
        f'<a href="{induk[1]}">{esc(induk[0])}</a><span class="sep" aria-hidden="true">/</span>'
        if induk
        else ""
    )
    return (
        f'<header class="topbar"><div class="wrap"><div class="topbar-inner">'
        f'<div class="crumb">{jejak}<h1>{esc(judul)}</h1></div>'
        f'<p class="dateline">{dateline}</p>'
        "</div></div></header>"
    )


def label_band(jam: list[str]) -> list[tuple[str, int]]:
    """Kelompokkan kolom jam per tanggal WIB, supaya tanggal tidak dicetak 24 kali."""
    band: list[tuple[str, int]] = []
    for h in jam:
        tanggal = label_tanggal(h)
        if band and band[-1][0] == tanggal:
            band[-1] = (tanggal, band[-1][1] + 1)
        else:
            band.append((tanggal, 1))
    return band


def label_waktu(dt: datetime) -> str:
    w = dt.astimezone(WIB)
    return f"{w.day} {BULAN[w.month]} {w.year} pukul {w.strftime('%H.%M')} WIB"


def waktu_ringkas(nilai: datetime | str) -> str:
    """dd/mm/yyyy HH:MM WIB, untuk teks WhatsApp."""
    dt = parse_hour(nilai) if isinstance(nilai, str) else nilai
    w = dt.astimezone(WIB)
    return f"{w:%d/%m/%Y %H:%M} WIB"


def daftar_perlu_dicek(
    conn: sqlite3.Connection,
    stasiun: list[sqlite3.Row],
    sekarang: datetime,
    area: str,
    pt: str,
) -> list[dict]:
    hasil = []
    for s in stasiun:
        if area and s["region"] != area:
            continue
        if pt and s["pt"] != pt:
            continue
        masalah = masalah_alat(conn, s, sekarang)
        if not masalah:
            continue
        hasil.append({"s": s, "masalah": masalah})
    return hasil


def teks_whatsapp(
    daftar: list[dict], total: int, area: str, pt: str, sekarang: datetime
) -> str:
    if not daftar:
        return ""
    semua = [m for d in daftar for m in d["masalah"]]
    tidak = sum(1 for m in semua if m[0].startswith(("Tidak kirim", "Tidak ada data")))
    terlambat = sum(1 for m in semua if m[0].startswith("Terlambat"))
    baterai = sum(1 for m in semua if m[0].startswith("Baterai"))
    sinyal = sum(1 for m in semua if m[0].startswith("Sinyal"))
    rincian = ", ".join(
        x
        for x in (
            f"tidak kirim {tidak}" if tidak else "",
            f"terlambat {terlambat}" if terlambat else "",
            f"baterai {baterai}" if baterai else "",
            f"sinyal {sinyal}" if sinyal else "",
        )
        if x
    )
    saringan = (
        ", ".join(x for x in (f"Area {area}" if area else "", f"PT {pt}" if pt else "") if x)
        or "semua alat"
    )
    baris = [
        "*TMAT perlu dicek*",
        waktu_ringkas(sekarang),
        f"Filter: {saringan}",
        "",
        "*Ringkasan*",
        f"{total} alat di filter ini, {len(daftar)} perlu dicek.",
        f"Rincian: {rincian}.",
        "",
        "*Detail*",
    ]
    for i, d in enumerate(daftar, 1):
        s = d["s"]
        lokasi = " · ".join(
            x for x in (s["pt"], s["region"], (s["uplink_mode"] or "").upper()) if x
        )
        baris.append(f"{i}. *{s['name']}*")
        baris.append(f"Lokasi: {lokasi}")
        for teks, _kelas, _waktu, sejak, sejak_iso in d["masalah"]:
            if not sejak:
                baris.append(f"- {teks}")
                continue
            kapan = waktu_ringkas(sejak_iso) if sejak_iso else sejak
            lama = ""
            if sejak_iso and not teks.startswith(("Tidak kirim", "Terlambat", "Tidak ada")):
                jam = (sekarang - parse_hour(sejak_iso)).total_seconds() / 3600
                if jam >= 1:
                    lama = f" ({durasi(jam)})"
            baris.append(f"- {teks}, sejak {kapan}{lama}")
        baris.append("")
    return "\n".join(baris).rstrip()


def teks_ringkasan(
    conn: sqlite3.Connection, stasiun: list[sqlite3.Row], sekarang: datetime
) -> str:
    hitung: dict[str, int] = {}
    for s in stasiun:
        status = status_pengiriman(s["terakhir"], sekarang)[0]
        hitung[status] = hitung.get(status, 0) + 1
    perlu = daftar_perlu_dicek(conn, stasiun, sekarang, "", "")
    baris = [
        "*Ringkasan TMAT*",
        waktu_ringkas(sekarang),
        "",
        f"{len(stasiun)} alat terdaftar.",
        f"Aktif: {hitung.get('Aktif', 0)}",
        f"Terlambat: {hitung.get('Terlambat', 0)}",
        f"Tidak kirim: {hitung.get('Tidak kirim', 0)}",
        f"Tidak ada data: {hitung.get('Tidak ada data', 0)}",
        "",
        f"Perlu dicek: {len(perlu)} alat.",
    ]
    for area in sorted({s["region"] for s in stasiun if s["region"]}):
        jumlah = sum(1 for s in stasiun if s["region"] == area)
        kena = sum(1 for d in perlu if d["s"]["region"] == area)
        baris.append(f"- {area}: {jumlah} alat, {kena} perlu dicek")
    return "\n".join(baris)


def teks_info(conn: sqlite3.Connection) -> str:
    jam = conn.execute("SELECT MAX(hour_iso) AS h FROM reading").fetchone()["h"]
    run = conn.execute(
        "SELECT run_at, status, reading_count FROM run ORDER BY run_at DESC LIMIT 1"
    ).fetchone()
    baris = ["*Info data TMAT*"]
    if jam:
        baris.append(f"Data terakhir: {waktu_ringkas(jam)}")
    else:
        baris.append("Belum ada data di arsip.")
    if run:
        baris.append(
            f"Arsip terakhir: {waktu_ringkas(run['run_at'])}, "
            f"{run['status']}, {run['reading_count']} baris"
        )
    return "\n".join(baris)


def label_tanggal_iso(tgl: str) -> str:
    """Ubah YYYY-MM-DD menjadi format EYD, misalnya 10 Desember 2026."""
    try:
        d = datetime.strptime(tgl, "%Y-%m-%d").date()
    except ValueError:
        return tgl
    return f"{d.day} {BULAN[d.month]} {d.year}"


def pita_24_jam(
    imei: str,
    jam: list[str],
    nilai: dict[tuple[str, str], float | None],
    hujan_mm: float,
) -> str:
    """Pita 24 ruas warna zona untuk layar HP agar tren 24 jam tetap terbaca."""
    hitung = {"kering": 0, "ideal": 0, "dangkal": 0, "kosong": 0}
    ruas: list[str] = []
    for h in jam:
        z = zona(nilai.get((imei, h)))
        hitung[z] += 1
        ruas.append(f'<span class="{z}"></span>')
    bagian = [
        f"{hitung[k]} {NAMA_ZONA[k].lower()}"
        for k in ("kering", "dangkal", "ideal", "kosong")
        if hitung[k]
    ]
    ringkas = "24 jam: " + ", ".join(bagian)
    if hujan_mm > 0:
        ringkas += f" · hujan {num(hujan_mm)} mm"
    return (
        f'<div class="pita-24" role="img" aria-label="{esc(ringkas)}">'
        f'{"".join(ruas)}</div><span class="pita-ket">{esc(ringkas)}</span>'
    )


def blok_perlu_dicek(
    daftar: list[dict], total: int, area: str, pt: str, sekarang: datetime
) -> tuple[str, str]:
    if not daftar:
        return (
            f'<p class="aman-bar"><i class="dot dot-ok" aria-hidden="true"></i>'
            f"Semua {total} alat aktif, baterai dan sinyal normal.</p>",
            "",
        )
    baris = []
    for d in daftar:
        s = d["s"]
        kritis = any(kelas == "s-tidak" for _, kelas, _, _, _ in d["masalah"])
        titik = "dot-red" if kritis else "dot-amber"
        lencana = "".join(
            f'<span class="tag {kelas}">{esc(teks)}</span>'
            for teks, kelas, _, _, _ in d["masalah"]
        )
        waktu = next((m[2] for m in d["masalah"] if m[2]), "")
        sejak = next((m[3] for m in d["masalah"] if m[3]), waktu)
        ket = (
            f"terakhir kirim <time>{esc(waktu)}</time>"
            if waktu
            else "belum ada data di arsip"
        )
        if sejak and sejak != waktu:
            ket += f" · sejak <time>{esc(sejak)}</time>"
        tmat_ket = (
            f'TMAT <span class="angka">{num(s["nilai_terakhir"])} cm</span> ({NAMA_ZONA[zona(s["nilai_terakhir"])]})'
            if s["nilai_terakhir"] is not None
            else "TMAT kosong"
        )
        lokasi = " · ".join(
            x for x in (s["pt"], s["region"], (s["uplink_mode"] or "").upper()) if x
        )
        tautan_netra = f"{NETRA_SINGLE}{s['imei']}"
        baris.append(
            f'<li><div class="isu-utama"><div class="isu-baris1">'
            f'<a class="isu-nama" href="/stasiun/{esc(s["imei"])}'
            f'{qs(area=area, pt=pt) if (area or pt) else ""}">'
            f'<i class="dot {titik}" aria-hidden="true"></i>{esc(s["name"])}</a>'
            f"{lencana}</div>"
            f'<p class="isu-ket">{esc(lokasi)} · {tmat_ket} · {ket}</p></div>'
            f'<a class="isu-link" href="{esc(tautan_netra)}" target="_blank" '
            f'rel="noopener noreferrer">Netra360 {IKON_LUAR}</a></li>'
        )
    teks = teks_whatsapp(daftar, total, area, pt, sekarang)
    return f'<ul class="isu-list">{"".join(baris)}</ul>', teks


def halaman_matriks(
    conn: sqlite3.Connection,
    area: str,
    pt: str,
    hanya_masalah: bool,
    sekarang: datetime | None = None,
) -> tuple[str, str, str]:
    sekarang = sekarang or datetime.now(timezone.utc)
    jam = jam_terakhir(conn)
    stasiun = muat_stasiun(conn)
    if not jam or not stasiun:
        return (
            '<section class="seksi"><p class="kosong-panel">Data arsip belum tersedia. '
            "Hubungi admin bila kondisi ini berulang.</p></section>",
            "Arsip masih kosong",
            "Arsip TMAT per jam",
        )

    semua_pt = sorted({s["pt"] for s in stasiun if s["pt"]})
    lingkup = [
        s
        for s in stasiun
        if (not area or s["region"] == area) and (not pt or s["pt"] == pt)
    ]
    masalah_map = {s["imei"]: masalah_alat(conn, s, sekarang) for s in lingkup}
    daftar_perlu = [
        {"s": s, "masalah": masalah_map[s["imei"]]}
        for s in lingkup
        if masalah_map[s["imei"]]
    ]
    tampil = [s for s in lingkup if masalah_map[s["imei"]]] if hanya_masalah else lingkup

    nilai: dict[tuple[str, str], float | None] = {}
    hujan_24: dict[str, float] = {}
    for r in conn.execute(
        "SELECT imei, hour_iso, tmat_cm, rain_mm FROM reading WHERE hour_iso >= ?",
        (jam[0],),
    ):
        nilai[(r["imei"], r["hour_iso"])] = r["tmat_cm"]
        if r["rain_mm"] is not None and r["rain_mm"] > 0:
            hujan_24[r["imei"]] = hujan_24.get(r["imei"], 0.0) + float(r["rain_mm"])

    total = len(lingkup)
    jumlah_masalah = len(daftar_perlu)
    jumlah_aktif = sum(
        1 for s in lingkup if status_pengiriman(s["terakhir"], sekarang)[2] == "s-aktif"
    )
    jumlah_kering = sum(1 for s in lingkup if zona(s["nilai_terakhir"]) == "kering")
    jumlah_hujan = sum(1 for s in lingkup if hujan_24.get(s["imei"], 0.0) > 0)

    tautan_toggle_masalah = "/" + qs(
        area=area, pt=pt, masalah="" if hanya_masalah else "1"
    )
    tautan_xlsx = f'/unduh/matriks.xlsx{qs(area=area, pt=pt, masalah="1" if hanya_masalah else "")}'
    dot_masalah = "dot-red" if jumlah_masalah > 0 else "dot-ok"
    kelas_masalah = " is-kritis" if jumlah_masalah > 0 else ""
    kelas_kering = " is-kering" if jumlah_kering > 0 else ""
    kelas_hujan = " is-hujan" if jumlah_hujan > 0 else ""

    status_strip = (
        '<div class="status-strip" aria-label="Ringkasan kondisi alat">'
        '<div class="stat-group">'
        f'<a class="stat-item{kelas_masalah}" href="{tautan_toggle_masalah}">'
        f'<i class="dot {dot_masalah}" aria-hidden="true"></i><b>{jumlah_masalah}</b> perlu dicek</a>'
        '<span class="stat-item">'
        f'<i class="dot dot-ok" aria-hidden="true"></i><b>{jumlah_aktif}/{total}</b> aktif</span>'
        f'<span class="stat-item{kelas_kering}">'
        f'<i class="dot dot-dry" aria-hidden="true"></i><b>{jumlah_kering}</b> zona kering</span>'
        f'<span class="stat-item{kelas_hujan}">'
        f'<i class="dot dot-wet" aria-hidden="true"></i><b>{jumlah_hujan}</b> hujan 24 jam</span>'
        "</div>"
        f'<a class="btn btn-kecil" href="{tautan_xlsx}">{IKON_UNDUH} Unduh Excel</a>'
        "</div>"
    )

    chip_area = "".join(
        f'<a href="/{qs(area=k, pt=pt, masalah="1" if hanya_masalah else "")}"'
        f'{" aria-current=page" if k == area else ""}>{esc(k or "Semua area")}</a>'
        for k in [""] + AREA
    )
    pilihan = "".join(
        f'<option value="/{qs(area=area, pt=k, masalah="1" if hanya_masalah else "")}"'
        f'{" selected" if k == pt else ""}>'
        f"{esc(k) if k else 'Semua PT'}</option>"
        for k in [""] + semua_pt
    )
    filter_bar = (
        '<nav class="toolbar" aria-label="Saring data">'
        f'<span class="seg" role="group" aria-label="Area">{chip_area}</span>'
        f'<span class="grup-chip"><span class="label">PT</span>'
        f'<select aria-label="Pilih PT" onchange="location.href=this.value">{pilihan}</select></span>'
        f'<a class="btn" href="{tautan_toggle_masalah}"'
        f'{" aria-current=page" if hanya_masalah else ""}>Hanya perlu dicek</a>'
        + (
            '<a class="btn btn-ghost" href="/">Hapus filter</a>'
            if (area or pt or hanya_masalah)
            else ""
        )
        + "</nav>"
    )

    blok, teks_wa = blok_perlu_dicek(daftar_perlu, total, area, pt, sekarang)

    kepala_band = "".join(
        f'<th class="jam" colspan="{n}">{esc(t)}</th>' for t, n in label_band(jam)
    )
    batas_hari = {
        i
        for i, h in enumerate(jam)
        if i == 0 or label_tanggal(h) != label_tanggal(jam[i - 1])
    }
    kepala_jam = "".join(
        f'<th class="jam{" hari-baru" if i in batas_hari else ""}">{label_jam(h)}</th>'
        for i, h in enumerate(jam)
    )

    baris: list[str] = []
    grup_sekarang = None
    for s in tampil:
        if s["pt"] != grup_sekarang:
            grup_sekarang = s["pt"]
            baris.append(
                f'<tr class="grup"><th colspan="{len(jam) + 5}" scope="rowgroup">'
                f"PT {esc(grup_sekarang or 'Tanpa PT')}</th></tr>"
            )
        status, lama, kelas = status_pengiriman(s["terakhir"], sekarang)
        label_b, kelas_b = status_baterai(s["batt_soc"])
        label_s, kelas_s = status_sinyal(s["rtt_ms"])
        z = zona(s["nilai_terakhir"])
        up = (s["uplink_mode"] or "").upper() or "Sambungan tidak tercatat"
        if s["terakhir"] and s["nilai_terakhir"] is not None:
            ket = f"<b>{esc(up)}</b> · {NAMA_ZONA[z]} · {label_jam(s['terakhir'])}&nbsp;WIB"
        elif s["terakhir"]:
            ket = f"<b>{esc(up)}</b> · angka kosong · {label_jam(s['terakhir'])}&nbsp;WIB"
        else:
            ket = f"<b>{esc(up)}</b> · belum pernah kirim"
        sel = "".join(
            f'<td class="jam v {zona(nilai.get((s["imei"], h)))}{" hari-baru" if i in batas_hari else ""}">'
            f"{num(nilai.get((s['imei'], h)))}</td>"
            for i, h in enumerate(jam)
        )
        pita = pita_24_jam(s["imei"], jam, nilai, hujan_24.get(s["imei"], 0.0))

        # status sehat tampil tenang tanpa kotak pil agar gangguan langsung menonjol
        sel_status = (
            f'<span class="st-tenang"><i class="dot dot-ok" aria-hidden="true"></i>{esc(status)}</span>'
            if kelas == "s-aktif"
            else f'<span class="tag {kelas}">{esc(status)}</span>'
        )
        sel_baterai = (
            f'<span class="val-tenang">{num(s["batt_soc"], 0)}%</span><span class="d">{esc(label_b)}</span>'
            if kelas_b in ("s-aktif", "")
            else f'<span class="tag {kelas_b}">{num(s["batt_soc"], 0)}%</span><span class="d">{esc(label_b)}</span>'
        )
        sel_jaringan = (
            f'<span class="val-tenang">{num(s["rtt_ms"], 0)} ms</span><span class="d">{esc(label_s)}</span>'
            if kelas_s in ("s-aktif", "")
            else f'<span class="tag {kelas_s}">{num(s["rtt_ms"], 0)} ms</span><span class="d">{esc(label_s)}</span>'
        )
        baris.append(
            f'<tr class="baris-alat"><th class="alat" scope="row">'
            f'<a class="nama" href="/stasiun/{esc(s["imei"])}{qs(area=area, pt=pt)}">'
            f'{esc(s["name"])}</a>'
            f'<span class="lokasi">{ket}</span></th>'
            f'<td class="status">{sel_status}<span class="d">{esc(lama)}</span></td>'
            f'<td class="akhir v {z}" data-label="TMAT terakhir">{num(s["nilai_terakhir"])}</td>'
            f'<td class="baterai" data-label="Baterai">{sel_baterai}</td>'
            f'<td class="jaringan" data-label="Jaringan">{sel_jaringan}</td>'
            f'<td class="pita-sel">{pita}</td>'
            f"{sel}</tr>"
        )

    if teks_wa:
        tombol_wa = (
            f'<button class="btn btn-dark" type="button" id="tombol-wa">'
            f"{IKON_SALIN} Salin teks WhatsApp</button>"
        )
        panel_wa = (
            '<p class="catatan" id="status-wa" role="status" aria-live="polite"></p>'
            f'<textarea class="salin-teks" id="teks-wa" readonly tabindex="-1" '
            f'aria-hidden="true">{esc(teks_wa)}</textarea>'
            '<details id="cadangan-wa" hidden><summary>Lihat teks yang disalin</summary>'
            f'<pre class="teks-wa">{esc(teks_wa)}</pre>'
            '<button class="btn" type="button" id="salin-ulang">Salin lagi</button>'
            "</details>" + SCRIPT_WA
        )
    else:
        tombol_wa = ""
        panel_wa = ""

    cnt_kelas = " is-kritis" if jumlah_masalah > 0 else ""
    isi = f"""{status_strip}{filter_bar}
<section class="seksi"><div class="kepala-bagian">
<div class="seksi-judul"><h2>Perlu dicek</h2><span class="cnt{cnt_kelas}">{jumlah_masalah}</span></div>
{tombol_wa}</div>
<p class="note">Alat yang berhenti mengirim, baterainya lemah atau waspada, atau sambungannya lambat.
Waktu yang ditampilkan adalah jam data terakhir yang masuk.</p>
{blok}{panel_wa}</section>
<section class="seksi"><div class="kepala-bagian">
<div class="seksi-judul"><h2>Semua alat dalam 24 jam terakhir</h2><span class="cnt">{len(tampil)}</span></div>
<div class="leg-kpn" aria-label="Keterangan zona kedalaman KPN">
<span class="leg-item"><i class="sw sw-dry" aria-hidden="true"></i>Kering &lt; -40 cm</span>
<span class="leg-item"><i class="sw sw-ideal" aria-hidden="true"></i>Ideal -40 sampai -10 cm</span>
<span class="leg-item"><i class="sw sw-wet" aria-hidden="true"></i>Sangat dangkal &gt; -10 cm</span>
</div></div>
<p class="note">Angka adalah TMAT dalam cm, nilai terakhir pada jam itu. Angka negatif berarti
muka air berada di bawah permukaan tanah.</p>
<div class="scroll matriks-wrap"><table class="tabel-matriks">
<caption>Arsip TMAT per jam, 24 jam sampai {esc(label_lengkap(jam[-1]))}. Angka dan warna zona selalu berpasangan.</caption>
<thead><tr><th class="alat" rowspan="2" scope="col">Alat</th>
<th class="status" rowspan="2" scope="col">Status</th>
<th class="akhir" rowspan="2" scope="col">Terakhir</th>
<th class="baterai" rowspan="2" scope="col">Baterai</th>
<th class="jaringan" rowspan="2" scope="col">Jaringan</th>{kepala_band}</tr>
<tr>{kepala_jam}</tr></thead>
<tbody>{''.join(baris) or f'<tr><td colspan="{len(jam) + 5}" class="kosong-panel">Tidak ada alat yang cocok dengan filter ini.</td></tr>'}</tbody>
</table></div>
<p class="catatan">Kolom atau ruas paling kanan adalah jam terakhir yang sudah lengkap.
Pilih nama alat untuk membuka grafik, baterai, dan jaringan.</p></section>
<footer class="kaki"><p>Sumber data dari datalab.netra360.id, diambil setiap jam pada menit ke-10.</p>
<p>Zona mengikuti ambang KPN: Kering di bawah -40 cm, Ideal -40 sampai -10 cm, Sangat dangkal di atas -10 cm.</p></footer>"""

    dateline = (
        f'<span class="angka">{len(tampil)} alat</span> · '
        f'<span class="angka">{esc(label_lengkap(jam[-1]))}</span> · '
        "Kalimantan Barat dan Riau"
    )
    return isi, dateline, "Arsip TMAT per jam"


def iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def rentang_hari(dari: str, sampai: str, hari: int = 14) -> tuple[str, str, str, str]:
    """Rentang tanggal WIB, bawaan 14 hari terakhir sampai hari ini."""
    hari_ini = datetime.now(WIB).date()
    try:
        d = datetime.strptime(dari, "%Y-%m-%d").date() if dari else hari_ini - timedelta(days=hari - 1)
    except ValueError:
        d = hari_ini - timedelta(days=hari - 1)
    try:
        s = datetime.strptime(sampai, "%Y-%m-%d").date() if sampai else hari_ini
    except ValueError:
        s = hari_ini
    if s < d:
        d, s = s, d
    if (s - d).days > 60:
        d = s - timedelta(days=60)
    mulai = datetime(d.year, d.month, d.day, tzinfo=WIB)
    akhir = datetime(s.year, s.month, s.day, tzinfo=WIB) + timedelta(days=1)
    return iso_utc(mulai), iso_utc(akhir), d.isoformat(), s.isoformat()


KOLOM_TABEL = [
    ("waktu", "Waktu", "hour_iso"),
    ("tmat", "TMAT cm", "tmat_cm"),
    ("hujan", "Hujan mm", "rain_mm"),
    ("tanah", "Tanah %", "soil_pct"),
    ("baterai", "Baterai %", "batt_soc"),
    ("jaringan", "Jaringan ms", "rtt_ms"),
    ("satelit", "Satelit", "sat"),
]
URUT_KOLOM = {k: kol for k, _, kol in KOLOM_TABEL}


def urutkan_baris(rows: list[sqlite3.Row], kunci: str, arah: str) -> list[sqlite3.Row]:
    kolom = URUT_KOLOM.get(kunci, "hour_iso")
    turun = arah == "desc"
    isi = [r for r in rows if r[kolom] is not None]
    kosong = [r for r in rows if r[kolom] is None]
    isi.sort(key=lambda r: r[kolom], reverse=turun)
    return isi + kosong


def halaman_stasiun(
    conn: sqlite3.Connection,
    imei: str,
    area: str,
    pt: str,
    sekarang: datetime | None = None,
    dari: str = "",
    sampai: str = "",
    urut: str = "waktu",
    arah: str = "desc",
    hal: int = 1,
    per: int = 50,
) -> tuple[str, str, str] | None:
    s = conn.execute("SELECT * FROM station WHERE imei = ?", (imei,)).fetchone()
    if s is None:
        return None

    terakhir = conn.execute(
        "SELECT MAX(hour_iso) AS h FROM reading WHERE imei = ?", (imei,)
    ).fetchone()["h"]
    status, lama, kelas = status_pengiriman(
        terakhir, sekarang or datetime.now(timezone.utc)
    )

    dari_iso, sampai_iso, dari_s, sampai_s = rentang_hari(dari, sampai)
    rentang_eyd = f"{label_tanggal_iso(dari_s)} sampai {label_tanggal_iso(sampai_s)}"
    rows = conn.execute(
        """SELECT hour_iso, tmat_cm, rain_mm, soil_pct, batt_soc, batt_v,
                  batt_cur, batt_temp, rtt_ms, uplink_mode, sat
           FROM reading
           WHERE imei = ? AND hour_iso >= ? AND hour_iso < ?
           ORDER BY hour_iso""",
        (imei, dari_iso, sampai_iso),
    ).fetchall()

    kembali = "/" + qs(area=area, pt=pt)
    bagian: list[str] = []
    for x in (s["pt"], s["estate"], s["block"]):
        if x and x != "-" and (not bagian or bagian[-1] != x):
            bagian.append(x)
    lokasi = " · ".join(bagian)
    tautan = f"{NETRA_SINGLE}{imei}"
    mode_row = conn.execute(
        "SELECT uplink_mode FROM reading WHERE imei = ? ORDER BY hour_iso DESC LIMIT 1",
        (imei,),
    ).fetchone()
    up = ((mode_row["uplink_mode"] if mode_row else "") or "").upper()
    dateline_alat = (
        f"{esc(lokasi)} · {esc(s['region'] or '-')} · "
        f'<span class="angka">{esc(s["imei"])}</span>'
        + (f" · {esc(up)}" if up else "")
    )

    hari_ini = datetime.now(WIB).date()
    preset_items = []
    for n in (3, 7, 14, 30):
        p_dari = (hari_ini - timedelta(days=n - 1)).isoformat()
        p_sampai = hari_ini.isoformat()
        aktif = ' aria-current="page"' if (dari_s == p_dari and sampai_s == p_sampai) else ""
        preset_items.append(
            f'<a href="/stasiun/{esc(imei)}'
            f'{qs(area=area, pt=pt, dari=p_dari, sampai=p_sampai)}"{aktif}>'
            f"{n} hari</a>"
        )
    preset = "".join(preset_items)
    form_rentang = (
        f'<form class="toolbar" method="get" action="/stasiun/{esc(imei)}">'
        f'<input type="hidden" name="pt" value="{esc(pt)}">'
        f'<input type="hidden" name="area" value="{esc(area)}">'
        f'<span class="seg" role="group" aria-label="Preset rentang">{preset}</span>'
        f'<input class="tanggal" type="date" name="dari" value="{dari_s}" aria-label="Dari tanggal">'
        f'<input class="tanggal" type="date" name="sampai" value="{sampai_s}" aria-label="Sampai tanggal">'
        '<button class="btn btn-dark" type="submit">Terapkan</button>'
        "</form>"
    )

    status_chip = (
        f'<span class="st-tenang"><i class="dot dot-ok" aria-hidden="true"></i>{esc(status)}</span>'
        if kelas == "s-aktif"
        else f'<span class="tag {kelas}">{esc(status)}</span>'
    )

    if not rows:
        awal = conn.execute("SELECT MIN(hour_iso) AS h FROM reading").fetchone()["h"]
        isi = f"""<div class="status-strip">
<div class="stat-group"><a class="btn btn-kecil" href="{kembali}">{IKON_KEMBALI} Semua alat</a>{status_chip}</div>
<a class="btn btn-kecil" href="{esc(tautan)}" rel="noopener noreferrer" target="_blank">Buka Netra360 {IKON_LUAR}</a></div>
{form_rentang}
<section class="seksi"><h2>Ringkasan perangkat</h2>
<p class="note">Belum ada data pada rentang {esc(rentang_eyd)}.
Arsip menyimpan data mulai {label_lengkap(awal) if awal else '-'}.</p></section>
<footer class="kaki"><p>Sumber data dari datalab.netra360.id.</p></footer>"""
        return isi, dateline_alat, f"{s['name']} · Arsip TMAT"

    akhir = rows[-1]
    label_b, kelas_b = status_baterai(akhir["batt_soc"])
    label_s, kelas_s = status_sinyal(akhir["rtt_ms"])
    mode = (akhir["uplink_mode"] or "tidak tercatat").upper()

    data_grafik = [
        [
            int(parse_hour(r["hour_iso"]).timestamp() * 1000),
            r["tmat_cm"],
            r["rain_mm"],
            r["soil_pct"],
        ]
        for r in rows
    ]
    grafik = (
        '<figure class="grafik">'
        f'<div class="grafik-identitas"><b id="grafik-nama">{esc(s["name"])}</b>'
        f'<span id="grafik-rentang">{esc(rentang_eyd)}</span></div>'
        '<figcaption class="grafik-kepala">'
        '<span class="legenda-series">'
        '<label class="leg-tmat"><input type="checkbox" data-serie="tmat" checked> TMAT (cm)</label>'
        '<label class="leg-tanah"><input type="checkbox" data-serie="soil" checked> Kelembapan tanah (%)</label>'
        '<label class="leg-hujan"><input type="checkbox" data-serie="rain" checked> Curah hujan (mm)</label>'
        "</span>"
        '<span class="grafik-tombol">'
        f'<button class="btn btn-dark btn-kecil" type="button" id="grafik-salin">{IKON_SALIN} Salin gambar</button>'
        '<button class="btn btn-kecil" type="button" id="grafik-reset">Kembalikan tampilan</button>'
        "</span>"
        "</figcaption>"
        '<svg id="grafik-tmat" class="plot" role="img" '
        'aria-label="Grafik TMAT, kelembapan tanah, dan curah hujan per jam"></svg>'
        '<div id="grafik-tip" class="grafik-tip" hidden></div>'
        '<p class="catatan" id="grafik-info"></p>'
        '<p class="catatan" id="grafik-status" role="status" aria-live="polite"></p>'
        "</figure>"
        f'<script id="data-grafik" type="application/json">{json.dumps(data_grafik, separators=(",", ":"))}</script>'
    )

    urut = urut if urut in URUT_KOLOM else "waktu"
    arah = "asc" if arah == "asc" else "desc"
    per = per if per in (25, 50, 100) else 50
    terurut = urutkan_baris(rows, urut, arah)
    jumlah = len(terurut)
    halaman = max(1, min((jumlah + per - 1) // per or 1, hal))
    potong = terurut[(halaman - 1) * per : halaman * per]

    def tautan_tabel(**ubah: object) -> str:
        dasar = {
            "area": area, "pt": pt, "dari": dari_s, "sampai": sampai_s,
            "urut": urut, "arah": arah, "hal": halaman, "per": per,
        }
        dasar.update(ubah)
        return "/stasiun/" + esc(imei) + qs(**{k: str(v) for k, v in dasar.items()})

    kepala = "".join(
        f'<th scope="col">'
        f'<a href="{tautan_tabel(urut=k, arah=("asc" if (urut == k and arah == "desc") else "desc"), hal=1)}">'
        f"{judul}"
        f"{IKON_NAIK if urut == k and arah == 'asc' else IKON_TURUN if urut == k else ''}"
        "</a></th>"
        for k, judul, _ in KOLOM_TABEL
    )

    baris = "".join(
        f"<tr><th scope='row'>{label_lengkap(r['hour_iso'])}</th>"
        f"<td class='v {zona(r['tmat_cm'])}'>{num(r['tmat_cm'])}</td>"
        f"<td class='v'>{num(r['rain_mm'])}</td>"
        f"<td class='v'>{num(r['soil_pct'])}</td>"
        f"<td class='v'>{num(r['batt_soc'], 0)}</td>"
        f"<td class='v'>{num(r['rtt_ms'], 0)}</td>"
        f"<td class='v'>{num(r['sat'], 0)}</td></tr>"
        for r in potong
    )

    halaman_tautan = []
    if halaman > 1:
        halaman_tautan.append(f'<a class="btn btn-kecil" href="{tautan_tabel(hal=halaman - 1)}">Sebelumnya</a>')
    halaman_tautan.append(f'<span class="label">Halaman {halaman} dari {max(1, (jumlah + per - 1) // per)} · {jumlah} baris</span>')
    if halaman * per < jumlah:
        halaman_tautan.append(f'<a class="btn btn-kecil" href="{tautan_tabel(hal=halaman + 1)}">Berikutnya</a>')
    per_tautan = "".join(
        f'<a class="btn btn-kecil" href="{tautan_tabel(per=n, hal=1)}"'
        f'{" aria-current=page" if per == n else ""}>{n}</a>'
        for n in (25, 50, 100)
    )
    pager = (
        '<div class="pager">' + "".join(halaman_tautan)
        + '<span class="label">Baris per halaman</span>' + per_tautan + "</div>"
    )

    isi = f"""<div class="status-strip">
<div class="stat-group"><a class="btn btn-kecil" href="{kembali}">{IKON_KEMBALI} Semua alat</a>
{status_chip}
<span class="stat-item">Data terakhir {esc(label_lengkap(akhir['hour_iso']))}</span></div>
<a class="btn btn-kecil" href="{esc(tautan)}" rel="noopener noreferrer" target="_blank">Buka Netra360 {IKON_LUAR}</a>
</div>
<dl class="sorot">
<div><dt>TMAT terakhir</dt><dd>{num(akhir['tmat_cm'])} cm<small>{NAMA_ZONA[zona(akhir['tmat_cm'])]} · {num(akhir['rain_mm'])} mm hujan</small></dd></div>
<div><dt>Terakhir kirim</dt><dd>{esc(lama)}<small>{esc(label_lengkap(akhir['hour_iso']))}</small></dd></div>
<div><dt>Baterai</dt><dd>{num(akhir['batt_soc'], 0)}%<small>{label_b} · {num(akhir['batt_v'], 2)} V · {num(akhir['batt_temp'], 1)} °C</small></dd></div>
<div><dt>Jaringan</dt><dd>{num(akhir['rtt_ms'], 0)} ms<small>{label_s} · sambungan {mode}</small></dd></div>
</dl>
{form_rentang}
<section class="seksi"><h2>Grafik per jam</h2>
<p class="note" id="grafik-catatan">TMAT dan kelembapan tanah memakai panel atas, sedangkan curah hujan memakai
pita bawah dengan skala sendiri di sisi kanan luar. Seret atau gulir grafik untuk memperbesar, lalu klik dua kali untuk kembali.
Arahkan kursor atau ketuk grafik untuk melihat angka per jam. Garis putus menandakan data kosong.</p>
{grafik}</section>
<section class="seksi"><div class="kepala-bagian"><h2>Angka per jam</h2>
<a class="btn btn-kecil" href="/unduh/stasiun/{esc(imei)}.xlsx{qs(dari=dari_s, sampai=sampai_s)}">{IKON_UNDUH} Unduh Excel</a></div>
{pager}
<p class="tabel-sub">{jumlah} baris dari {esc(rentang_eyd)}, waktu WIB.</p>
<div class="scroll"><table class="tabel-jam">
<caption class="sr-only">{jumlah} baris dari {esc(rentang_eyd)}, waktu WIB.</caption>
<thead><tr>{kepala}</tr></thead>
<tbody>{baris or '<tr><td colspan="7" class="kosong-panel">Tidak ada baris.</td></tr>'}</tbody></table></div>
<p class="catatan">Buka <a href="{esc(tautan)}" rel="noopener noreferrer"
target="_blank">tampilan baterai dan sinyal di Netra360</a> untuk data perangkat lengkap.</p></section>
<footer class="kaki"><p>Sumber data dari datalab.netra360.id.</p></footer>
<script src="/assets/grafik.js?v={int((ASET / 'grafik.js').stat().st_mtime)}"></script>"""
    return isi, dateline_alat, f"{s['name']} · Arsip TMAT"


class Handler(BaseHTTPRequestHandler):
    db_path: Path = DEFAULT_DB
    server_version = "arsip-tmat/1.2"
    protocol_version = "HTTP/1.1"

    def do_GET(self) -> None:  # noqa: N802
        url = urlparse(self.path)
        q = parse_qs(url.query)
        area = (q.get("area", [""])[0] or "").strip()
        pt = (q.get("pt", [""])[0] or "").strip()
        masalah = q.get("masalah", ["0"])[0] == "1"

        dari = (q.get("dari", [""])[0] or "").strip()
        sampai = (q.get("sampai", [""])[0] or "").strip()
        urut = (q.get("urut", ["waktu"])[0] or "waktu").strip()
        arah = (q.get("arah", ["desc"])[0] or "desc").strip()
        try:
            hal = max(1, int(q.get("hal", ["1"])[0]))
        except ValueError:
            hal = 1
        try:
            per = int(q.get("per", ["50"])[0])
        except ValueError:
            per = 50

        if url.path.startswith("/assets/"):
            self.kirim_aset(url.path[len("/assets/"):])
            return

        try:
            conn = open_db(self.db_path)
        except sqlite3.Error:
            self.kirim(
                503,
                render(
                    "Arsip TMAT per jam",
                    '<section class="seksi"><p class="kosong-panel">Arsip sedang tidak bisa dibuka. '
                    "Coba muat ulang beberapa menit lagi.</p></section>",
                    masthead("Arsip TMAT per jam", "Arsip sedang tidak bisa dibuka"),
                ),
            )
            return
        try:
            if url.path == "/":
                isi, dateline, judul = halaman_matriks(conn, area, pt, masalah)
                self.kirim(200, render(judul, isi, masthead(judul, dateline)))
            elif url.path.startswith("/unduh/stasiun/") and url.path.endswith(".xlsx"):
                imei = url.path[len("/unduh/stasiun/"):-len(".xlsx")]
                s = conn.execute(
                    "SELECT name FROM station WHERE imei = ?", (imei,)
                ).fetchone()
                if s is None:
                    self.kirim(404, "alat tidak ditemukan")
                    return
                dari_iso, sampai_iso, dari_s, sampai_s = rentang_hari(dari, sampai)
                data = xlsx_stasiun(conn, imei, dari_iso, sampai_iso)
                self.kirim_berkas(
                    data,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    f"tmat-{s['name'].replace(' ', '-')}-{dari_s}-{sampai_s}.xlsx",
                )
            elif url.path == "/unduh/matriks.xlsx":
                self.kirim_matriks_xlsx(conn, area, pt, masalah)
            elif url.path.startswith("/stasiun/"):
                imei = url.path.rsplit("/", 1)[-1]
                hasil = halaman_stasiun(
                    conn, imei, area, pt, dari=dari, sampai=sampai,
                    urut=urut, arah=arah, hal=hal, per=per,
                )
                if hasil is None:
                    self.kirim(
                        404,
                        render(
                            "Alat tidak ditemukan",
                            self._404(),
                            masthead("Alat tidak ditemukan", "Alamat ini tidak ditemukan", ("Arsip TMAT", "/")),
                        ),
                    )
                else:
                    isi, dateline, judul = hasil
                    nama_alat = judul.split(" · ")[0]
                    induk = ("Arsip TMAT", "/" + qs(area=area, pt=pt))
                    self.kirim(200, render(judul, isi, masthead(nama_alat, dateline, induk)))
            else:
                self.kirim(
                    404,
                    render(
                        "Halaman tidak ditemukan",
                        self._404(),
                        masthead("Halaman tidak ditemukan", "Alamat ini tidak ditemukan", ("Arsip TMAT", "/")),
                    ),
                )
        finally:
            conn.close()

    @staticmethod
    def _404() -> str:
        return (
            '<section class="seksi"><p class="kosong-panel">Alamat yang Anda buka tidak ditemukan.</p>'
            '<p><a class="btn btn-dark" href="/">Buka daftar semua alat</a></p></section>'
        )

    def kirim_aset(self, jalur: str) -> None:
        akar = ASET.resolve()
        berkas = (akar / jalur).resolve()
        if akar not in berkas.parents or not berkas.is_file():
            self.kirim(404, "tidak ada")
            return
        tipe = {
            ".woff2": "font/woff2",
            ".js": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
        }.get(berkas.suffix, "application/octet-stream")
        data = berkas.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", tipe)
        self.send_header("Cache-Control", "public, max-age=86400")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def kirim_berkas(self, data: bytes, tipe: str, nama: str) -> None:
        self.send_response(200)
        self.send_header("Content-Type", tipe)
        self.send_header("Content-Disposition", f'attachment; filename="{nama}"')
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def kirim_matriks_xlsx(self, conn, area: str, pt: str, masalah: bool) -> None:
        jam = jam_terakhir(conn)
        stasiun = muat_stasiun(conn)
        sekarang = datetime.now(timezone.utc)
        if area:
            stasiun = [s for s in stasiun if s["region"] == area]
        if pt:
            stasiun = [s for s in stasiun if s["pt"] == pt]
        if masalah:
            stasiun = [s for s in stasiun if masalah_alat(conn, s, sekarang)]
        nilai = {
            (r["imei"], r["hour_iso"]): r["tmat_cm"]
            for r in conn.execute(
                "SELECT imei, hour_iso, tmat_cm FROM reading WHERE hour_iso >= ?",
                (jam[0],),
            )
        } if jam else {}
        baris = []
        for s in stasiun:
            status, lama, _ = status_pengiriman(s["terakhir"], sekarang)
            baris.append((
                s["name"], s["imei"], s["pt"], s["region"],
                (s["uplink_mode"] or "").upper() or None,
                f"{status} {lama}".strip() if s["nilai_terakhir"] is not None else "Tidak ada data",
                label_lengkap(s["terakhir"]) if s["terakhir"] else None,
                s["nilai_terakhir"], s["batt_soc"], s["rtt_ms"],
                *[nilai.get((s["imei"], h)) for h in jam],
            ))
        data = xlsx_matriks(jam, baris)
        self.kirim_berkas(
            data,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"arsip-tmat-{datetime.now(WIB):%Y-%m-%d}.xlsx",
        )

    def kirim(self, kode: int, body: str) -> None:
        data = body.encode("utf-8")
        self.send_response(kode)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "private, max-age=60")
        if "gzip" in (self.headers.get("Accept-Encoding") or ""):
            data = gzip.compress(data, 6)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt: str, *args) -> None:
        print(f"{self.address_string()} {fmt % args}", flush=True)


def main() -> None:
    p = argparse.ArgumentParser(description="Halaman arsip TMAT per jam")
    p.add_argument("--port", type=int, default=3002)
    p.add_argument("--host", default="0.0.0.0")
    p.add_argument("--db", type=Path, default=DEFAULT_DB)
    args = p.parse_args()

    Handler.db_path = args.db
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Arsip TMAT jalan di http://{args.host}:{args.port} (db: {args.db})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
