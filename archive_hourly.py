#!/usr/bin/env python3
"""Arsip TMAT per jam ke SQLite.

Dijalankan tiap jam lewat cron (menit :10). Jendela default 3 jam terakhir dan
semua penulisan pakai INSERT OR REPLACE, jadi run susulan menambal jam yang
telat naik di Netra tanpa data dobel.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.netra_client import NetraClient, WIB  # noqa: E402
from src.parser import parse_station_name  # noqa: E402

logger = logging.getLogger("arsip-tmat")

DEFAULT_DB = ROOT / "data" / "tmat.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS station (
    imei     TEXT PRIMARY KEY,
    name     TEXT NOT NULL,
    region   TEXT,
    pt       TEXT,
    estate   TEXT,
    block    TEXT,
    seen_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reading (
    imei         TEXT NOT NULL,
    hour_iso     TEXT NOT NULL,   -- UTC, awal bucket jam
    tmat_cm      REAL,
    rain_mm      REAL,
    soil_pct     REAL,
    lat          REAL,
    lon          REAL,
    sat          INTEGER,
    batt_v       REAL,
    batt_soc     REAL,
    batt_cur     REAL,
    batt_temp    REAL,
    rtt_ms       REAL,
    uplink_mode  TEXT,
    collected_at TEXT NOT NULL,
    PRIMARY KEY (imei, hour_iso)
);
CREATE INDEX IF NOT EXISTS reading_hour ON reading (hour_iso);
CREATE TABLE IF NOT EXISTS run (
    run_at        TEXT PRIMARY KEY,
    window_from   TEXT NOT NULL,
    window_to     TEXT NOT NULL,
    status        TEXT NOT NULL,
    reading_count INTEGER NOT NULL,
    payload_json  TEXT
);
"""


def hour_iso(ts_ms: int) -> str:
    dt = datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc)
    return dt.replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


KOLOM_TAMBAHAN = {
    "batt_v": "REAL",
    "batt_soc": "REAL",
    "batt_cur": "REAL",
    "batt_temp": "REAL",
    "rtt_ms": "REAL",
    "uplink_mode": "TEXT",
}


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=30)
    conn.executescript(SCHEMA)
    # Arsip lama belum punya kolom baterai dan sinyal.
    ada = {r[1] for r in conn.execute("PRAGMA table_info(reading)")}
    for nama, tipe in KOLOM_TAMBAHAN.items():
        if nama not in ada:
            conn.execute(f"ALTER TABLE reading ADD COLUMN {nama} {tipe}")
    conn.commit()
    return conn


def store(conn: sqlite3.Connection, fetch, now_iso: str) -> int:
    known_codes = {s.company_code for s in fetch.stations if s.company_code}
    conn.executemany(
        """INSERT OR REPLACE INTO station (imei, name, region, pt, estate, block, seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        [
            (st.imei, st.name, st.region, pt, estate, block, now_iso)
            for st in fetch.stations
            for pt, estate, block in [
                parse_station_name(st.name, st.company_code, known_codes)
            ]
        ],
    )

    rows = [
        (
            p.imei,
            hour_iso(p.ts_ms),
            p.tmat_cm,
            p.rain_mm,
            p.soil_pct,
            p.lat,
            p.lon,
            p.sat,
            p.batt_v,
            p.batt_soc,
            p.batt_cur,
            p.batt_temp,
            p.rtt_ms,
            p.uplink_mode,
            now_iso,
        )
        for p in fetch.points
    ]
    conn.executemany(
        """INSERT OR REPLACE INTO reading
           (imei, hour_iso, tmat_cm, rain_mm, soil_pct, lat, lon, sat,
            batt_v, batt_soc, batt_cur, batt_temp, rtt_ms, uplink_mode, collected_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        rows,
    )
    return len(rows)


def record_run(
    conn: sqlite3.Connection, fetch, now_iso: str, status: str, count: int
) -> None:
    conn.execute(
        """INSERT OR REPLACE INTO run
           (run_at, window_from, window_to, status, reading_count, payload_json)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (
            now_iso,
            hour_iso(int(fetch.window_from.timestamp() * 1000)),
            hour_iso(int(fetch.window_to.timestamp() * 1000)),
            status,
            count,
            json.dumps(fetch.raw, separators=(",", ":")),
        ),
    )


def build_client() -> NetraClient:
    return NetraClient(
        base_url=os.getenv("NETRA_BASE_URL", "https://datalab.netra360.id"),
        org_id=os.getenv("NETRA_ORG_ID", "19"),
        dashboard_uid=os.getenv("NETRA_DASHBOARD_UID", "tmat-kpn-multi"),
        username=os.getenv("NETRA_USERNAME", ""),
        password=os.getenv("NETRA_PASSWORD", ""),
        max_retries=int(os.getenv("MAX_RETRIES", "3")),
        retry_backoff=(15, 30, 60),
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Arsip TMAT per jam ke SQLite")
    parser.add_argument(
        "--hours", type=int, default=3, help="jendela mundur dalam jam (default 3)"
    )
    parser.add_argument("--db", type=Path, default=Path(os.getenv("TMAT_DB", DEFAULT_DB)))
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    load_dotenv(ROOT / ".env")

    if not os.getenv("NETRA_USERNAME") or not os.getenv("NETRA_PASSWORD"):
        logger.error("NETRA_USERNAME / NETRA_PASSWORD kosong di %s", ROOT / ".env")
        return 2

    now_wib = datetime.now(WIB)
    now_iso = now_wib.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    client = build_client()
    conn = connect(args.db)
    try:
        fetch = client.fetch_hourly_series(hours=args.hours, now_wib=now_wib)
        count = store(conn, fetch, now_iso)

        window_from = hour_iso(int(fetch.window_from.timestamp() * 1000))
        window_to = hour_iso(int(fetch.window_to.timestamp() * 1000))
        filled = conn.execute(
            """SELECT COUNT(*) FROM reading
               WHERE hour_iso >= ? AND hour_iso < ? AND tmat_cm IS NOT NULL""",
            (window_from, window_to),
        ).fetchone()[0]

        # A renamed InfluxDB field still answers HTTP 200 with all-NULL metrics.
        status = "ok" if filled else "kosong"
        record_run(conn, fetch, now_iso, status, count)
        conn.commit()

        logger.info(
            "Jendela %s sampai %s: %d baris, %d berisi TMAT, %d stasiun",
            window_from,
            window_to,
            count,
            filled,
            len(fetch.stations),
        )
        if not filled:
            logger.error(
                "Semua TMAT kosong. Cek nama field InfluxDB atau panel dashboard."
            )
            return 3
    finally:
        conn.close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
