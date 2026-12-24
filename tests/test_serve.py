from __future__ import annotations

import sqlite3
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from io import BytesIO

from openpyxl import load_workbook

from archive_hourly import SCHEMA
from ekspor import xlsx_matriks, xlsx_stasiun
from serve import (
    WIB,
    halaman_matriks,
    halaman_stasiun,
    label_jam,
    muat_stasiun,
    rentang_hari,
    status_baterai,
    status_pengiriman,
    status_sinyal,
    teks_info,
    teks_ringkasan,
)

SEKARANG = datetime(2026, 12, 23, 16, 10, tzinfo=timezone.utc)
AWAL_JAM = "2026-12-23T15:00:00Z"


def jam_mundur(jam: int) -> str:
    return (SEKARANG - timedelta(hours=jam)).strftime("%Y-%m-%dT%H:%M:%SZ")


class StatusTest(unittest.TestCase):
    def test_ambang_status(self):
        self.assertEqual(status_pengiriman(jam_mundur(3), SEKARANG)[0], "Aktif")
        self.assertEqual(status_pengiriman(jam_mundur(4), SEKARANG)[0], "Terlambat")
        self.assertEqual(status_pengiriman(jam_mundur(24), SEKARANG)[0], "Terlambat")
        self.assertEqual(status_pengiriman(jam_mundur(25), SEKARANG)[0], "Tidak kirim")

    def test_ambang_baterai_dan_sinyal(self):
        self.assertEqual(status_baterai(20.0)[0], "Lemah")
        self.assertEqual(status_baterai(40.0)[0], "Waspada")
        self.assertEqual(status_baterai(80.0)[0], "Normal")
        self.assertEqual(status_baterai(None)[0], "–")
        self.assertEqual(status_sinyal(90.0)[0], "Baik")
        self.assertEqual(status_sinyal(300.0)[0], "Waspada")
        self.assertEqual(status_sinyal(900.0)[0], "Lemah")
        self.assertEqual(status_sinyal(None)[0], "–")

    def test_tanpa_data_dan_durasi(self):
        status, lama, kelas = status_pengiriman(None, SEKARANG)
        self.assertEqual((status, kelas), ("Tidak ada data", "s-tidak"))
        self.assertEqual(status_pengiriman(jam_mundur(50), SEKARANG)[1], "2 hari")
        self.assertEqual(status_pengiriman(jam_mundur(6), SEKARANG)[1], "6 jam")


class HalamanTest(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA)
        for imei, nama, pt, region in (
            ("111", "BAS - A07", "BAS", "Kalbar"),
            ("222", "THIP - BEL-49", "THIP", "Riau"),
        ):
            self.conn.execute(
                "INSERT INTO station VALUES (?,?,?,?,?,?,?)",
                (imei, nama, region, pt, pt, "A07", AWAL_JAM),
            )
        baris = [("111", AWAL_JAM, -36.6, 0.0, 20.0, None, None, 9, AWAL_JAM, 68.0, 12.98, -0.2, 27.1, 44.0, "gsm")]
        for i in range(1, 24):
            jam = (SEKARANG - timedelta(hours=i + 1)).strftime("%Y-%m-%dT%H:%M:%SZ")
            baris.append(("111", jam, -30.0 - i, 0.0, 20.0, None, None, 9, AWAL_JAM, 68.0, 12.98, -0.2, 27.1, 44.0, "gsm"))
        baris.append(("222", "2026-12-18T03:00:00Z", -44.9, 0.0, 20.0, None, None, 0, AWAL_JAM, 12.0, 11.9, -0.4, 31.0, 900.0, "starlink"))
        self.conn.executemany(
            """INSERT INTO reading (imei, hour_iso, tmat_cm, rain_mm, soil_pct, lat, lon,
               sat, collected_at, batt_soc, batt_v, batt_cur, batt_temp, rtt_ms, uplink_mode)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            baris,
        )

    def test_matriks_punya_status_dan_caption(self):
        isi, sub, judul = halaman_matriks(self.conn, "", "", False, SEKARANG)
        self.assertIn('scope="col"', isi)
        self.assertIn("<caption>", isi)
        self.assertIn("Tidak kirim", isi)
        self.assertIn("Perlu dicek", isi)
        self.assertIn("cm, nilai terakhir", isi)
        self.assertEqual(judul, "Arsip TMAT per jam")

    def test_matriks_punya_kolom_baterai_dan_jaringan(self):
        isi, sub, _ = halaman_matriks(self.conn, "", "", False, SEKARANG)
        self.assertIn(">Baterai</th>", isi)
        self.assertIn(">Jaringan</th>", isi)
        self.assertIn("68%", isi)
        self.assertIn("44 ms", isi)
        self.assertIn("900 ms", isi)

    def test_perlu_dicek_memuat_baterai_lemah(self):
        isi, _, _ = halaman_matriks(self.conn, "", "", False, SEKARANG)
        self.assertIn("Baterai lemah 12%", isi)
        self.assertIn("Sinyal lemah 900 ms", isi)

    def test_filter_area(self):
        isi, sub, _ = halaman_matriks(self.conn, "Riau", "", False, SEKARANG)
        self.assertIn("THIP - BEL-49", isi)
        self.assertNotIn("BAS - A07", isi)
        self.assertIn("1 alat", sub)
        isi, _, _ = halaman_matriks(self.conn, "Kalbar", "", False, SEKARANG)
        self.assertIn("BAS - A07", isi)
        self.assertNotIn("THIP - BEL-49", isi)

    def test_waktu_muncul_di_perlu_dicek(self):
        isi, _, _ = halaman_matriks(self.conn, "", "", False, SEKARANG)
        self.assertIn("<time>", isi)
        self.assertIn("18 Desember 2026 pukul 10.00 WIB", isi)

    def test_filter_masalah_dan_hitungan(self):
        isi, sub, _ = halaman_matriks(self.conn, "", "", True, SEKARANG)
        self.assertIn("THIP - BEL-49", isi)
        self.assertNotIn("BAS - A07", isi)
        self.assertIn("1 alat", sub)

    def test_urut_dan_halaman(self):
        isi, _, _ = halaman_stasiun(self.conn, "111", "", "", SEKARANG,
                                    urut="tmat", arah="asc", hal=1, per=25)
        self.assertIn("urut=tmat&amp;arah=asc", isi)
        self.assertIn("Halaman 1 dari 1", isi)

    def test_rentang_tanggal_default_14_hari(self):
        dari_iso, sampai_iso, dari_s, sampai_s = rentang_hari("", "")
        self.assertLess(dari_iso, sampai_iso)
        self.assertEqual(sampai_s, datetime.now(WIB).date().isoformat())

    def test_excel_stasiun_dan_matriks(self):
        data = xlsx_stasiun(self.conn, "111", "2020-01-01T00:00:00Z", "2030-01-01T00:00:00Z")
        self.assertTrue(data.startswith(b"PK"))
        wb = load_workbook(BytesIO(data))
        ws = wb.active
        self.assertEqual(ws["A1"].value, "Waktu (WIB)")
        self.assertGreater(ws.max_row, 2)
        data = xlsx_matriks([AWAL_JAM], [("A", "111", "BAS", "Kalbar", "GSM", "Aktif", "-", -30.0, 68.0, 44.0, -30.0)])
        self.assertTrue(data.startswith(b"PK"))

    def test_detail_alat_mati_menyebut_sejak_kapan(self):
        isi, sub, judul = halaman_stasiun(self.conn, "222", "", "", SEKARANG)
        self.assertIn("Tidak kirim", isi)
        self.assertIn("5 hari", isi)
        self.assertIn("Netra360", isi)
        self.assertIn("THIP", judul)

    def test_teks_ringkasan_menu(self):
        teks = teks_ringkasan(self.conn, muat_stasiun(self.conn), SEKARANG)
        self.assertIn("2 alat terdaftar.", teks)
        self.assertIn("Aktif: 1", teks)
        self.assertIn("Tidak kirim: 1", teks)
        self.assertIn("Perlu dicek: 1 alat.", teks)
        self.assertIn("- Kalbar: 1 alat, 0 perlu dicek", teks)
        self.assertIn("- Riau: 1 alat, 1 perlu dicek", teks)

    def test_teks_info_menu(self):
        teks = teks_info(self.conn)
        self.assertIn("Data terakhir: 23/12/2026 22:00 WIB", teks)
        self.assertNotIn("Arsip terakhir", teks)
        self.conn.execute(
            "INSERT INTO run VALUES (?,?,?,?,?,?)",
            (AWAL_JAM, "2026-12-23T12:00:00Z", AWAL_JAM, "ok", 1, None),
        )
        teks = teks_info(self.conn)
        self.assertIn("Arsip terakhir: 23/12/2026 22:00 WIB, ok, 1 baris", teks)

    def test_detail_alat_hidup_punya_grafik_dan_metrik(self):
        isi, sub, _ = halaman_stasiun(self.conn, "111", "", "", SEKARANG)
        self.assertIn('id="grafik-tmat"', isi)
        self.assertIn('id="data-grafik"', isi)
        self.assertIn("Terakhir kirim", isi)
        self.assertIn("Aktif", isi)


if __name__ == "__main__":
    unittest.main()
