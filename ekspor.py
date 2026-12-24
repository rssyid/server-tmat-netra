"""Ekspor tabel halaman arsip ke Excel (.xlsx)."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter

WIB = timezone(timedelta(hours=7))

KOLOM_STASIUN = [
    ("Waktu (WIB)", 19),
    ("TMAT cm", 10),
    ("Hujan mm", 10),
    ("Tanah %", 9),
    ("Baterai %", 10),
    ("Voltase V", 10),
    ("Arus A", 9),
    ("Suhu C", 8),
    ("Jaringan ms", 12),
    ("Uplink", 10),
    ("Satelit", 8),
]

KOLOM_MATRIKS = [
    ("Alat", 26),
    ("IMEI", 18),
    ("PT", 7),
    ("Area", 9),
    ("Uplink", 10),
    ("Status", 12),
    ("Terakhir kirim", 19),
    ("TMAT cm", 10),
    ("Baterai %", 10),
    ("Jaringan ms", 12),
]


def _wib(iso: str) -> datetime:
    dt = datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return dt.astimezone(WIB).replace(tzinfo=None)


def _tulis(ws, kolom: list[tuple[str, int]], baris: list[tuple]) -> None:
    for i, (judul, lebar) in enumerate(kolom, 1):
        sel = ws.cell(row=1, column=i, value=judul)
        sel.font = Font(bold=True)
        sel.alignment = Alignment(horizontal="left" if i == 1 else "right")
        ws.column_dimensions[get_column_letter(i)].width = lebar
    ws.freeze_panes = "A2"
    for r, nilai in enumerate(baris, 2):
        for c, v in enumerate(nilai, 1):
            sel = ws.cell(row=r, column=c, value=v)
            if isinstance(v, datetime):
                sel.number_format = "dd/mm/yyyy hh:mm"
            elif isinstance(v, float):
                sel.number_format = "0.0"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(kolom))}{max(1, len(baris) + 1)}"


def _simpan(wb: Workbook) -> bytes:
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def xlsx_stasiun(
    conn: sqlite3.Connection, imei: str, dari_iso: str, sampai_iso: str
) -> bytes:
    rows = conn.execute(
        """SELECT hour_iso, tmat_cm, rain_mm, soil_pct, batt_soc, batt_v,
                  batt_cur, batt_temp, rtt_ms, uplink_mode, sat
           FROM reading
           WHERE imei = ? AND hour_iso >= ? AND hour_iso < ?
           ORDER BY hour_iso""",
        (imei, dari_iso, sampai_iso),
    ).fetchall()
    data = [
        (
            _wib(r["hour_iso"]),
            r["tmat_cm"], r["rain_mm"], r["soil_pct"], r["batt_soc"],
            r["batt_v"], r["batt_cur"], r["batt_temp"], r["rtt_ms"],
            (r["uplink_mode"] or "").upper() or None, r["sat"],
        )
        for r in rows
    ]
    wb = Workbook()
    ws = wb.active
    ws.title = "TMAT per jam"
    _tulis(ws, KOLOM_STASIUN, data)
    return _simpan(wb)


def xlsx_matriks(jam: list[str], baris: list[tuple]) -> bytes:
    # tanggal ikut ditulis karena 24 jam terakhir bisa melewati tengah malam
    kolom = list(KOLOM_MATRIKS) + [(w.strftime("%d/%m %H.00"), 13) for w in map(_wib, jam)]
    wb = Workbook()
    ws = wb.active
    ws.title = "Arsip TMAT"
    _tulis(ws, kolom, baris)
    return _simpan(wb)
