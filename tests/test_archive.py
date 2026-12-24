from __future__ import annotations

import sqlite3
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from archive_hourly import SCHEMA, hour_iso, store
from src.netra_client import WIB, HourlyFetch, HourlyPoint, StationMeta, _extract_hourly_points


def frame(fields, values):
    return {
        "frames": [
            {
                "schema": {"fields": [{"name": n, "type": t} for n, t in fields]},
                "data": {"values": values},
            }
        ]
    }


HOUR = 3_600_000
T0 = 1_766_000_000_000 // HOUR * HOUR


class ParseHourlyTest(unittest.TestCase):
    def test_columns_matched_by_name_not_order(self):
        payload = frame(
            [("sat", "number"), ("time", "time"), ("rain", "number"),
             ("tmat", "number"), ("soil", "number"), ("lat", "number"), ("lon", "number")],
            [[9, 7], [T0, T0 + HOUR], [1.24, 0.0], [-36.64, -41.0],
             [22.5, 22.6], [-1.1, -1.1], [110.2, 110.2]],
        )
        points = _extract_hourly_points(payload, "867000000000001")
        self.assertEqual(len(points), 2)
        self.assertEqual(points[0].tmat_cm, -36.6)
        self.assertEqual(points[1].tmat_cm, -41.0)
        self.assertEqual(points[0].rain_mm, 1.2)
        self.assertEqual(points[0].sat, 9)
        self.assertEqual(points[1].ts_ms, T0 + HOUR)

    def test_all_null_row_is_dropped_but_partial_row_kept(self):
        payload = frame(
            [("time", "time"), ("tmat", "number"), ("rain", "number")],
            [[T0, T0 + HOUR], [None, -20.0], [None, 3.0]],
        )
        points = _extract_hourly_points(payload, "1")
        self.assertEqual(len(points), 1)
        self.assertEqual(points[0].tmat_cm, -20.0)
        self.assertIsNone(points[0].soil_pct)
        payload_kosong = frame(
            [("time", "time"), ("tmat", "number")], [[T0], [None]]
        )
        self.assertEqual(_extract_hourly_points(payload_kosong, "1"), [])

    def test_timestamp_snapped_to_hour_start(self):
        payload = frame(
            [("time", "time"), ("tmat", "number")], [[T0 + 37 * 60_000], [-25.0]]
        )
        self.assertEqual(_extract_hourly_points(payload, "1")[0].ts_ms, T0)


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.executescript(SCHEMA)
        self.now = "2026-12-23T04:10:00Z"
        self.fetch = HourlyFetch(
            window_from=datetime(2026, 12, 23, 4, 0, tzinfo=WIB),
            window_to=datetime(2026, 12, 23, 5, 0, tzinfo=WIB),
            stations=[
                StationMeta("BAS SRG - 11-01", "111", "Kalbar", "BAS", "BAS - Full"),
                StationMeta("THIP BEL - 49-33", "222", "Riau", "THIP", "THIP - Full"),
            ],
            points=[
                HourlyPoint("111", T0, tmat_cm=-36.6, rain_mm=1.2),
                HourlyPoint("111", T0 + HOUR, tmat_cm=-37.0),
                HourlyPoint("222", T0, tmat_cm=None, rain_mm=0.0),
            ],
            raw={"111": {"frames": []}},
        )

    def test_store_is_idempotent(self):
        self.assertEqual(store(self.conn, self.fetch, self.now), 3)
        store(self.conn, self.fetch, self.now)
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) FROM reading").fetchone()[0], 3
        )

    def test_station_labels_parsed(self):
        store(self.conn, self.fetch, self.now)
        row = self.conn.execute(
            "SELECT pt, estate, block FROM station WHERE imei = '222'"
        ).fetchone()
        self.assertEqual(row, ("THIP", "BEL", "49-33"))

    def test_hour_label_is_utc_iso(self):
        self.assertTrue(hour_iso(T0).endswith("Z"))
        self.assertEqual(hour_iso(T0), hour_iso(T0 + 59 * 60_000))


if __name__ == "__main__":
    unittest.main()
