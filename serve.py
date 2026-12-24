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
      status.textContent='Tersalin. Tempel di WhatsApp.';
      cadangan.hidden=true;
    }else{
      status.textContent='Browser menolak salin otomatis. Salin manual dari kotak di bawah.';
      cadangan.hidden=false; cadangan.open=true;
    }
  }
  var b=document.getElementById('tombol-wa'); if(b){b.addEventListener('click', salin);}
  var b2=document.getElementById('salin-ulang'); if(b2){b2.addEventListener('click', salin);}
})();
</script>"""

FONTS = """
@font-face{font-family:"Newsreader";font-style:normal;font-weight:400 700;
font-display:swap;src:url("/assets/fonts/newsreader-latin.woff2") format("woff2");
unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:"Newsreader";font-style:normal;font-weight:400 700;
font-display:swap;src:url("/assets/fonts/newsreader-latin-ext.woff2") format("woff2");
unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF}
"""

CSS = """
:root{--paper:#F7F5EF;--surface:#FFF;--ink:#14201D;--muted:#55605B;--rule:#DAD4C7;
--rule-soft:#E8E3D8;--teal:#0D4A45;--crimson:#A32217;--crimson-wash:#FAEDEB;
--amber:#8A5A0B;--amber-wash:#FBF2E2;--canopy:#17572F;--canopy-wash:#EAF3EC;
--dangkal-bg:#EAF2F8;--dangkal-ink:#15597F;--kering-bg:#FBF1E0;--kering-ink:#7A4A0B;
--seri-tmat:#0E3552;--seri-hujan:#5E93BC;--seri-tanah:#7A4A0B;--seri-hujan-garis:#A9C6DA;
--serif:"Newsreader",Georgia,"Times New Roman",serif;
--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.55 var(--sans);
font-variant-numeric:tabular-nums}
::selection{background:var(--teal);color:#fff}
a{color:var(--ink);text-decoration:none;border-bottom:1px solid var(--rule)}
a:hover{border-bottom-color:var(--ink)}
a:focus-visible,select:focus-visible{outline:2px solid var(--teal);outline-offset:3px;
border-radius:4px}
.wrap{max-width:1280px;margin:0 auto;padding:0 28px}
.masthead{padding:34px 0 18px;border-bottom:2px solid var(--ink)}
h1{font-family:var(--serif);font-weight:700;font-size:clamp(30px,4.2vw,46px);
line-height:1.06;letter-spacing:-0.02em;margin:0 0 10px}
p.dateline{margin:0;color:var(--muted);font-size:14px;max-width:74ch}
.ringkas{font-family:var(--serif);font-size:clamp(18px,2.2vw,24px);line-height:1.4;
margin:0;padding:26px 0 24px;border-bottom:1px solid var(--rule);max-width:70ch}
.ringkas strong{font-weight:700}
.ringkas .warn{color:var(--crimson)}
.filter{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:16px 0;
border-bottom:1px solid var(--rule)}
.filter .label{color:var(--muted);font-size:12px;letter-spacing:.03em}
.chip{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;
border:1px solid var(--rule);border-radius:4px;background:var(--surface);
font-size:14px}
.chip:hover{border-color:var(--ink)}
.chip[aria-current=page]{background:var(--ink);color:var(--paper);border-color:var(--ink)}
select{min-height:44px;padding:0 10px;font:inherit;font-size:14px;color:var(--ink);
border:1px solid var(--rule);border-radius:4px;background:var(--surface)}
section{padding:34px 0 10px;border-bottom:1px solid var(--rule)}
section h2{font-family:var(--serif);font-weight:700;font-size:24px;letter-spacing:-0.01em;
margin:0 0 6px;line-height:1.2}
section h2 + h2,section .sorot + h2{margin-top:34px}
section p.note{margin:0 0 16px;color:var(--muted);font-size:14px;max-width:74ch}
.senarai{list-style:none;margin:18px 0 8px;padding:0}
.senarai li{padding:16px 0;border-top:1px solid var(--rule-soft)}
.senarai li:first-child{border-top:1px solid var(--rule)}
.senarai .nl{font-family:var(--serif);font-size:20px;font-weight:700;letter-spacing:-0.01em;
border:0}
.senarai .nl:hover{color:var(--teal)}
.senarai .baris1{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px}
.senarai .ket{margin:6px 0 0;color:var(--muted);font-size:14px}
.senarai .ket time{color:var(--ink)}
.lencana{display:inline-block;padding:2px 9px;border-radius:4px;font-size:12px;
font-weight:700;white-space:nowrap;border:1px solid transparent}
.s-aktif{background:var(--canopy-wash);color:var(--canopy)}
.s-lambat{background:var(--amber-wash);color:var(--amber)}
.s-tidak{background:var(--crimson-wash);color:var(--crimson)}
.aman{font-family:var(--serif);font-size:20px;margin:18px 0 8px;color:var(--canopy)}
.ruler{display:flex;height:38px;border:1px solid var(--rule);border-radius:4px;
overflow:hidden;margin:0 0 16px;max-width:560px;background:var(--surface)}
.ruler span{display:flex;align-items:center;justify-content:center;text-align:center;
padding:0 6px;font-size:12px;line-height:1.25}
.ruler .k{flex:32;background:var(--kering-bg);color:var(--kering-ink)}
.ruler .i{flex:48;color:var(--muted);border-left:1px solid var(--rule);
border-right:1px solid var(--rule)}
.ruler .d{flex:20;background:var(--dangkal-bg);color:var(--dangkal-ink)}
.scroll{overflow:auto;max-height:calc(100vh - 80px);border-top:1px solid var(--ink);
border-bottom:1px solid var(--ink);background:var(--surface)}
table{border-collapse:collapse;width:100%}
caption{text-align:left;padding:12px 10px;color:var(--muted);font-size:12px}
th,td{padding:7px 6px;text-align:right;font-size:14px;white-space:nowrap;
border-bottom:1px solid var(--rule-soft)}
thead th{position:sticky;background:var(--surface);color:var(--muted);font-size:12px;
font-weight:700;z-index:1;letter-spacing:.02em}
thead tr:first-child th{top:0;border-bottom:1px solid var(--rule)}
thead tr:nth-child(2) th{top:29px;border-bottom:1px solid var(--rule)}
th.alat,td.alat{position:sticky;left:0;background:var(--surface);text-align:left;
z-index:2;min-width:210px;border-right:1px solid var(--rule-soft)}
thead th.alat{z-index:3}
.alat a.nama{display:flex;align-items:center;min-height:44px;padding:2px 0;border:0;
font-family:var(--serif);font-weight:700;font-size:18px;letter-spacing:-0.01em}
.alat a.nama:hover{color:var(--teal)}
.alat .lokasi{display:block;color:var(--muted);font-size:12px;margin-top:-2px}
.alat .lokasi b{font-weight:700;color:var(--ink)}
th.status,td.status{text-align:left;min-width:104px;white-space:normal}
th.akhir,td.akhir{min-width:76px}
th.baterai,td.baterai{text-align:left;min-width:94px;white-space:normal}
th.jaringan,td.jaringan{text-align:left;min-width:92px;white-space:normal}
td.status .d,td.baterai .d,td.jaringan .d{display:block;color:var(--muted);font-size:12px}
td.v{min-width:40px}
td.jam,th.jam{padding-left:3px;padding-right:3px}
td.dangkal{background:var(--dangkal-bg);color:var(--dangkal-ink)}
td.kering{background:var(--kering-bg);color:var(--kering-ink)}
td.kosong{color:var(--muted)}
tr.grup th{background:var(--paper);text-align:left;font-size:12px;color:var(--muted);
letter-spacing:.1em;border-bottom:1px solid var(--rule);position:static;padding-top:14px}
.kepala-bagian{display:flex;flex-wrap:wrap;align-items:baseline;
justify-content:space-between;gap:10px 16px}
button.chip{font:inherit;cursor:pointer}
.salin-teks{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
.teks-wa{white-space:pre-wrap;background:var(--surface);border:1px solid var(--rule);
border-radius:4px;padding:12px;font:inherit;font-size:14px;margin:10px 0;
max-height:320px;overflow:auto}
.kaki{padding:26px 0 56px;color:var(--muted);font-size:12px}
.kaki p{margin:0 0 4px}
.sorot{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:0;
border-top:1px solid var(--ink);border-bottom:1px solid var(--rule);margin:22px 0 0}
.sorot > div{padding:14px 16px 16px 0;border-right:1px solid var(--rule-soft)}
.sorot > div:last-child{border-right:0}
.sorot dt{color:var(--muted);font-size:12px}
.sorot dd{margin:2px 0 0;font-family:var(--serif);font-size:24px;font-weight:700;
letter-spacing:-0.02em;line-height:1.12}
.sorot dd small{display:block;font-family:var(--sans);font-size:12px;
font-weight:400;color:var(--muted);letter-spacing:0;margin-top:2px}
svg{width:100%;height:auto;display:block;margin:6px 0 0}
.kosong-panel{font-family:var(--serif);font-size:18px;padding:8px 0 22px;max-width:60ch}
.catatan{color:var(--muted);font-size:12px;max-width:76ch;margin:14px 0 0}
.chip.kecil{min-height:32px;padding:0 10px;font-size:12px}
.tanggal{min-height:44px;padding:0 10px;font:inherit;font-size:14px;color:var(--ink);
border:1px solid var(--rule);border-radius:4px;background:var(--surface)}
.kepala-bagian{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px}
.pager{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px}
.grafik{margin:0;background:#fff;border:1px solid var(--rule);padding:12px 16px 4px;position:relative}
.grafik-identitas{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;padding:0 0 2px}
.grafik-identitas b{font-family:var(--serif);font-weight:700;font-size:22px;letter-spacing:-0.01em}
.grafik-identitas span{color:var(--muted);font-size:14px}
.grafik-tombol{display:flex;flex-wrap:wrap;gap:8px}
.grafik-tip{position:absolute;z-index:2;background:#fff;border:1px solid var(--ink);
padding:6px 9px;font-size:13px;line-height:1.4;white-space:nowrap;pointer-events:none}
.grafik-kepala{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;
gap:10px 16px;padding:0 0 8px}
.legenda-series{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:14px}
.legenda-series label{display:inline-flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}
.legenda-series label::before{content:"";display:inline-block;flex:0 0 16px;width:16px}
.legenda-series label.leg-tmat::before{height:2px;background:var(--seri-tmat)}
.legenda-series label.leg-tanah::before{height:0;border-top:2px dashed var(--seri-tanah)}
.legenda-series label.leg-hujan::before{height:9px;width:9px;flex-basis:9px;background:var(--seri-hujan)}
.grafik .plot{width:100%;height:320px;display:block;overflow:hidden;border:0;background:#fff;cursor:crosshair}
.grafik .g-grid{stroke:var(--rule-soft);stroke-width:1}
.grafik .g-axis{stroke:var(--rule);stroke-width:1}
.grafik .g-label{fill:var(--muted);font-size:12px}
.grafik .g-judul-sumbu{fill:var(--muted);font-size:12px}
.grafik .g-silang{stroke:var(--muted);stroke-width:1;stroke-dasharray:2 3;pointer-events:none}
.grafik .g-titik{stroke:#fff;stroke-width:1.5;pointer-events:none}
.grafik .g-titik-tmat{fill:var(--seri-tmat)}
.grafik .g-titik-tanah{fill:var(--seri-tanah)}
.grafik .g-titik-hujan{fill:var(--seri-hujan)}
.grafik .g-garis{fill:none;stroke-width:1.75;stroke-linejoin:round;stroke-linecap:round}
.grafik .g-tmat{stroke:var(--seri-tmat)}
.grafik .g-tanah{stroke:var(--seri-tanah);stroke-width:1.25;stroke-dasharray:4 2}
.grafik .g-batang{fill:var(--seri-hujan)}
.grafik .g-hujan-grid{stroke:var(--seri-hujan-garis);stroke-width:1;stroke-dasharray:3 4}
.grafik .g-pilih{fill:var(--teal);opacity:.12;stroke:var(--teal);stroke-width:1}
.grafik .g-hit{cursor:crosshair}
table th a{color:inherit;text-decoration:none;border:0}
table th a:hover{text-decoration:underline}
@media (max-width:900px){
  .wrap{padding:0 18px}
  th.jam,td.jam,th.jaringan,td.jaringan{display:none}
  .lencana{white-space:normal}
  th.alat,td.alat{min-width:102px}
  th.status,td.status{min-width:68px}
  th.akhir,td.akhir{min-width:50px}
  th.baterai,td.baterai{min-width:68px}
  .alat a.nama{font-size:14px}
  .alat a.nama,.alat .lokasi{white-space:normal}
  .scroll{max-height:none}
  .sorot{grid-template-columns:1fr 1fr}
  .sorot > div{border-right:0;padding-right:0}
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
        mulai = sejak_masalah(conn, s["imei"], "batt_soc >= 30", "batt_soc < 30")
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


def masthead(judul: str, dateline: str) -> str:
    return (
        f'<header class="masthead"><div class="wrap"><h1>{esc(judul)}</h1>'
        f'<p class="dateline">{dateline}</p></div></header>'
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


def blok_perlu_dicek(
    daftar: list[dict], total: int, area: str, pt: str, sekarang: datetime
) -> tuple[str, str]:
    if not daftar:
        return (
            f'<p class="aman">Semua {total} alat aktif, baterai dan sinyal normal.</p>',
            "",
        )
    baris = []
    for d in daftar:
        s = d["s"]
        lencana = "".join(
            f'<span class="lencana {kelas}">{esc(teks)}</span>'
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
        lokasi = " · ".join(
            x for x in (s["pt"], s["region"], (s["uplink_mode"] or "").upper()) if x
        )
        baris.append(
            f'<li><div class="baris1">'
            f'<a class="nl" href="/stasiun/{esc(s["imei"])}'
            f'{qs(area=area, pt=pt) if (area or pt) else ""}">'
            f'{esc(s["name"])}</a>{lencana}</div>'
            f'<p class="ket">{esc(lokasi)} · {ket}</p></li>'
        )
    teks = teks_whatsapp(daftar, total, area, pt, sekarang)
    return f'<ul class="senarai">{"".join(baris)}</ul>', teks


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
            '<section><p class="kosong-panel">Data arsip belum tersedia. '
            "Hubungi admin bila ini berulang.</p></section>",
            "Arsip masih kosong",
            "Arsip TMAT per jam",
        )

    semua_pt = sorted({s["pt"] for s in stasiun if s["pt"]})
    tampil = stasiun
    if area:
        tampil = [s for s in tampil if s["region"] == area]
    if pt:
        tampil = [s for s in tampil if s["pt"] == pt]
    if hanya_masalah:
        tampil = [s for s in tampil if masalah_alat(conn, s, sekarang)]

    nilai = {
        (r["imei"], r["hour_iso"]): r["tmat_cm"]
        for r in conn.execute(
            "SELECT imei, hour_iso, tmat_cm FROM reading WHERE hour_iso >= ?", (jam[0],)
        )
    }

    chip_area = "".join(
        f'<a class="chip" href="/{qs(area=k, pt=pt)}"'
        f'{" aria-current=page" if k == area else ""}>{esc(k or "Semua area")}</a>'
        for k in [""] + AREA
    )
    pilihan = "".join(
        f'<option value="/{qs(area=area, pt=k)}"{" selected" if k == pt else ""}>'
        f"{esc(k) if k else 'Semua PT'}</option>"
        for k in [""] + semua_pt
    )
    tautan_masalah = "/" + qs(area=area, pt=pt, masalah="1")
    filter_bar = (
        '<nav class="filter" aria-label="Saring data">'
        f'<span class="label">Area</span>{chip_area}'
        f'<span class="label">PT</span>'
        f'<select aria-label="Pilih PT" onchange="location.href=this.value">{pilihan}</select>'
        f'<a class="chip" href="{tautan_masalah}"'
        f'{" aria-current=page" if hanya_masalah else ""}>Hanya yang bermasalah</a>'
        + (
            '<a class="chip" href="/">Tampilkan semua</a>'
            if (area or pt or hanya_masalah)
            else ""
        )
        + f'<a class="chip" href="/unduh/matriks.xlsx{qs(area=area, pt=pt, masalah="1" if hanya_masalah else "")}">Unduh Excel</a>'
        + "</nav>"
    )

    total = len(
        [
            s
            for s in stasiun
            if (not area or s["region"] == area) and (not pt or s["pt"] == pt)
        ]
    )
    daftar_perlu = daftar_perlu_dicek(conn, stasiun, sekarang, area, pt)
    jumlah_masalah = len(daftar_perlu)
    blok, teks_wa = blok_perlu_dicek(daftar_perlu, total, area, pt, sekarang)
    ringkas = (
        f'<p class="ringkas">{total} alat dipantau, '
        f'<strong class="warn">{jumlah_masalah} perlu dicek</strong>. '
        "Sisanya mengirim normal pada jam terakhir. Angka di bawah dibaca "
        "per jam, bukan rata-rata harian.</p>"
    )

    kepala_band = "".join(
        f'<th class="jam" colspan="{n}">{esc(t)}</th>' for t, n in label_band(jam)
    )
    kepala_jam = "".join(f'<th class="jam">{label_jam(h)}</th>' for h in jam)

    baris: list[str] = []
    grup_sekarang = None
    for s in tampil:
        if s["pt"] != grup_sekarang:
            grup_sekarang = s["pt"]
            baris.append(
                f'<tr class="grup"><th colspan="{len(jam) + 5}" scope="rowgroup">'
                f"{esc(grup_sekarang or 'Tanpa PT')}</th></tr>"
            )
        status, lama, kelas = status_pengiriman(s["terakhir"], sekarang)
        label_b, kelas_b = status_baterai(s["batt_soc"])
        label_s, kelas_s = status_sinyal(s["rtt_ms"])
        z = zona(s["nilai_terakhir"])
        up = (s["uplink_mode"] or "").upper() or "Uplink tidak tercatat"
        if s["terakhir"] and s["nilai_terakhir"] is not None:
            ket = f"<b>{esc(up)}</b> · {NAMA_ZONA[z]} · {label_jam(s['terakhir'])}"
        elif s["terakhir"]:
            ket = f"<b>{esc(up)}</b> · angka kosong · {label_jam(s['terakhir'])}"
        else:
            ket = f"<b>{esc(up)}</b> · belum pernah kirim"
        sel = "".join(
            f'<td class="jam v {zona(nilai.get((s["imei"], h)))}">'
            f"{num(nilai.get((s['imei'], h)))}</td>"
            for h in jam
        )
        baris.append(
            f'<tr><th class="alat" scope="row">'
            f'<a class="nama" href="/stasiun/{esc(s["imei"])}{qs(area=area, pt=pt)}">'
            f'{esc(s["name"])}</a>'
            f'<span class="lokasi">{ket}</span></th>'
            f'<td class="status"><span class="lencana {kelas}">{esc(status)}</span>'
            f'<span class="d">{esc(lama)}</span></td>'
            f'<td class="akhir v {z}">{num(s["nilai_terakhir"])}</td>'
            f'<td class="baterai"><span class="lencana {kelas_b}">{esc(label_b)}</span>'
            f'<span class="d">{num(s["batt_soc"], 0)}%</span></td>'
            f'<td class="jaringan"><span class="lencana {kelas_s}">{esc(label_s)}</span>'
            f'<span class="d">{num(s["rtt_ms"], 0)} ms</span></td>'
            f"{sel}</tr>"
        )

    if teks_wa:
        tombol_wa = (
            '<button class="chip" type="button" id="tombol-wa">'
            "Copy untuk WhatsApp</button>"
        )
        panel_wa = (
            '<p class="catatan" id="status-wa" role="status" aria-live="polite"></p>'
            f'<textarea class="salin-teks" id="teks-wa" readonly tabindex="-1" '
            f'aria-hidden="true">{esc(teks_wa)}</textarea>'
            '<details id="cadangan-wa" hidden><summary>Lihat teks yang disalin</summary>'
            f'<pre class="teks-wa">{esc(teks_wa)}</pre>'
            '<button class="chip" type="button" id="salin-ulang">Salin lagi</button>'
            "</details>" + SCRIPT_WA
        )
    else:
        tombol_wa = ""
        panel_wa = ""

    isi = f"""{ringkas}{filter_bar}
<section><div class="kepala-bagian"><h2>Perlu dicek</h2>{tombol_wa}</div>
<p class="note">Alat yang berhenti mengirim, baterainya lemah, atau sambungannya lambat.
Waktu di bawah ini adalah jam data terakhir yang masuk.</p>
{blok}{panel_wa}</section>
<section><h2>Semua alat, 24 jam terakhir</h2>
<p class="note">Angka adalah TMAT dalam cm, nilai terakhir pada jam itu. Angka negatif berarti
muka air di bawah permukaan tanah.</p>
<div class="ruler" role="img" aria-label="Skala kedalaman: Kering di bawah -40 cm, Ideal -40 sampai -10 cm, Sangat dangkal di atas -10 cm">
<span class="k">Kering<br>di bawah -40</span><span class="i">Ideal<br>-40 sampai -10</span><span class="d">Sangat dangkal<br>di atas -10</span>
</div>
<div class="scroll"><table>
<caption>Arsip TMAT per jam, 24 jam sampai {esc(label_lengkap(jam[-1]))}. Angka dan warna zona selalu berpasangan.</caption>
<thead><tr><th class="alat" rowspan="2" scope="col">Alat</th>
<th class="status" rowspan="2" scope="col">Status</th>
<th class="akhir" rowspan="2" scope="col">Terakhir</th>
<th class="baterai" rowspan="2" scope="col">Baterai</th>
<th class="jaringan" rowspan="2" scope="col">Jaringan</th>{kepala_band}</tr>
<tr>{kepala_jam}</tr></thead>
<tbody>{''.join(baris) or '<tr><td colspan="5" class="kosong-panel">Tidak ada alat yang cocok dengan filter.</td></tr>'}</tbody>
</table></div>
<p class="catatan">Kolom paling kanan adalah jam terakhir yang sudah lengkap.
Klik nama alat untuk melihat grafik 24 jam, baterai, dan sambungannya.</p></section>
<footer class="kaki"><p>Sumber data: datalab.netra360.id, diambil tiap jam pada menit :10.</p>
<p>Zona mengikuti ambang KPN: Kering di bawah -40 cm, Ideal -40 sampai -10 cm, Sangat dangkal di atas -10 cm.</p></footer>"""

    dateline = (
        f"{len(tampil)} alat · diperbarui sampai {label_lengkap(jam[-1])} · "
        "wilayah Kalimantan Barat dan Riau"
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
        f"{esc(lokasi)} · {esc(s['region'] or '-')} · {esc(s['imei'])}"
        + (f" · {esc(up)}" if up else "")
    )

    # kontrol rentang: 3, 7, 14, 30 hari dan isian tanggal
    hari_ini = datetime.now(WIB).date()
    preset = "".join(
        f'<a class="chip" href="/stasiun/{esc(imei)}'
        f'{qs(area=area, pt=pt, dari=(hari_ini - timedelta(days=n - 1)).isoformat(), sampai=hari_ini.isoformat())}">'
        f"{n} hari</a>"
        for n in (3, 7, 14, 30)
    )
    form_rentang = (
        f'<form class="filter" method="get" action="/stasiun/{esc(imei)}">'
        f'<input type="hidden" name="pt" value="{esc(pt)}">'
        f'<input type="hidden" name="area" value="{esc(area)}">'
        '<span class="label">Rentang</span>'
        f'<input class="tanggal" type="date" name="dari" value="{dari_s}" aria-label="Dari tanggal">'
        f'<input class="tanggal" type="date" name="sampai" value="{sampai_s}" aria-label="Sampai tanggal">'
        '<button class="chip" type="submit">Terapkan</button>'
        f'<span class="label">{preset}</span>'
        "</form>"
    )

    if not rows:
        awal = conn.execute("SELECT MIN(hour_iso) AS h FROM reading").fetchone()["h"]
        isi = f"""<nav class="filter"><a class="chip" href="{kembali}">← Semua alat</a>
<span class="lencana {kelas}">{esc(status)}</span></nav>
{form_rentang}
<section><h2>{esc(s['name'])}</h2>
<p class="note">Tidak ada data pada rentang {dari_s} sampai {sampai_s}.
Arsip menyimpan data mulai {label_lengkap(awal) if awal else '-'}.</p></section>
<footer class="kaki"><p>Sumber data: datalab.netra360.id.</p></footer>"""
        return isi, dateline_alat, f"{s['name']} · Arsip TMAT"

    akhir = rows[-1]
    label_b, kelas_b = status_baterai(akhir["batt_soc"])
    label_s, kelas_s = status_sinyal(akhir["rtt_ms"])
    mode = (akhir["uplink_mode"] or "tidak tercatat").upper()

    # grafik memakai seluruh baris dalam rentang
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
        f'<span id="grafik-rentang">{dari_s} s/d {sampai_s}</span></div>'
        '<figcaption class="grafik-kepala">'
        '<span class="legenda-series">'
        '<label class="leg-tmat"><input type="checkbox" data-serie="tmat" checked> TMAT (cm)</label>'
        '<label class="leg-tanah"><input type="checkbox" data-serie="soil" checked> Kelembaban tanah (%)</label>'
        '<label class="leg-hujan"><input type="checkbox" data-serie="rain" checked> Curah hujan (mm)</label>'
        "</span>"
        '<span class="grafik-tombol">'
        '<button class="chip kecil" type="button" id="grafik-salin">Salin gambar</button>'
        '<button class="chip kecil" type="button" id="grafik-reset">Reset zoom</button>'
        "</span>"
        "</figcaption>"
        '<svg id="grafik-tmat" class="plot" role="img" '
        'aria-label="Grafik TMAT, kelembaban tanah, dan curah hujan per jam"></svg>'
        '<div id="grafik-tip" class="grafik-tip" hidden></div>'
        '<p class="catatan" id="grafik-info"></p>'
        '<p class="catatan" id="grafik-status" role="status"></p>'
        "</figure>"
        f'<script id="data-grafik" type="application/json">{json.dumps(data_grafik, separators=(",", ":"))}</script>'
    )

    # tabel: urut, halaman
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
        f'<th scope="col"{" style='text-align:left'" if k == "waktu" else ""}>'
        f'<a href="{tautan_tabel(urut=k, arah=("asc" if (urut == k and arah == "desc") else "desc"), hal=1)}">'
        f"{judul}"
        f"{' ↑' if urut == k and arah == 'asc' else ' ↓' if urut == k else ''}"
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
        halaman_tautan.append(f'<a class="chip kecil" href="{tautan_tabel(hal=halaman - 1)}">← Sebelumnya</a>')
    halaman_tautan.append(f'<span class="label">Halaman {halaman} dari {max(1, (jumlah + per - 1) // per)} · {jumlah} baris</span>')
    if halaman * per < jumlah:
        halaman_tautan.append(f'<a class="chip kecil" href="{tautan_tabel(hal=halaman + 1)}">Berikutnya →</a>')
    per_tautan = "".join(
        f'<a class="chip kecil" href="{tautan_tabel(per=n, hal=1)}"'
        f'{" aria-current=page" if per == n else ""}>{n}</a>'
        for n in (25, 50, 100)
    )
    pager = (
        '<div class="pager">' + "".join(halaman_tautan)
        + '<span class="label">Baris</span>' + per_tautan + "</div>"
    )

    isi = f"""<nav class="filter"><a class="chip" href="{kembali}">← Semua alat</a>
<span class="lencana {kelas}">{esc(status)}</span>
<span class="label">data terakhir {esc(label_lengkap(akhir['hour_iso']))}</span></nav>
{form_rentang}
<section><h2>{esc(s['name'])}</h2>
<dl class="sorot">
<div><dt>TMAT terakhir</dt><dd>{num(akhir['tmat_cm'])} cm<small>{NAMA_ZONA[zona(akhir['tmat_cm'])]} · {num(akhir['rain_mm'])} mm hujan</small></dd></div>
<div><dt>Terakhir kirim</dt><dd>{esc(lama)}<small>{esc(label_lengkap(akhir['hour_iso']))}</small></dd></div>
<div><dt>Baterai</dt><dd>{num(akhir['batt_soc'], 0)}%<small>{label_b} · {num(akhir['batt_v'], 2)} V · {num(akhir['batt_temp'], 1)} °C</small></dd></div>
<div><dt>Jaringan</dt><dd>{num(akhir['rtt_ms'], 0)} ms<small>{label_s} · uplink {mode}</small></dd></div>
</dl>
<h2>Grafik</h2>
<p class="note" id="grafik-catatan">TMAT dan kelembaban tanah memakai panel atas, curah hujan memakai
pita bawah dengan skala sendiri (mm, sumbu kanan luar). Seret untuk zoom, gulir untuk zoom, klik ganda untuk reset.
Arahkan kursor ke grafik untuk melihat nilai tiap jam. Jeda garis berarti data tidak ada.</p>
{grafik}</section>
<section><div class="kepala-bagian"><h2>Angka per jam</h2>
<a class="chip" href="/unduh/stasiun/{esc(imei)}.xlsx{qs(dari=dari_s, sampai=sampai_s)}">Unduh Excel</a></div>
{pager}
<div class="scroll"><table>
<caption>{jumlah} baris dari {dari_s} sampai {sampai_s}, waktu WIB.</caption>
<thead><tr>{kepala}</tr></thead>
<tbody>{baris or '<tr><td colspan="7" class="kosong-panel">Tidak ada baris.</td></tr>'}</tbody></table></div>
<p class="catatan">Buka <a href="{esc(tautan)}" rel="noopener noreferrer"
target="_blank">tampilan baterai dan sinyal di Netra360</a> untuk data perangkat lengkap.</p></section>
<footer class="kaki"><p>Sumber data: datalab.netra360.id.</p></footer>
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
                    '<section><p class="kosong-panel">Arsip sedang tidak bisa dibuka. '
                    "Coba lagi beberapa menit.</p></section>",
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
                            masthead("Alat tidak ditemukan", "Alamat ini tidak ada"),
                        ),
                    )
                else:
                    isi, dateline, judul = hasil
                    self.kirim(200, render(judul, isi, masthead(judul, dateline)))
            else:
                self.kirim(
                    404,
                    render(
                        "Halaman tidak ada",
                        self._404(),
                        masthead("Halaman tidak ada", "Alamat ini tidak ada"),
                    ),
                )
        finally:
            conn.close()

    @staticmethod
    def _404() -> str:
        return (
            '<section><p class="kosong-panel">Alamat ini tidak ada.</p>'
            '<p><a class="chip" href="/">Buka daftar semua alat</a></p></section>'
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
