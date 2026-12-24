#!/usr/bin/env python3
"""Cetak teks WhatsApp 'perlu dicek' ke stdout. Dipakai cron pukul 07.15 WIB.

Keluar dengan kode 1 kalau tidak ada yang perlu dicek, supaya cron tidak mengirim
pesan kosong.
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from serve import daftar_perlu_dicek, muat_stasiun, open_db, teks_whatsapp  # noqa: E402


def main() -> int:
    db = Path(os.getenv("TMAT_DB", ROOT / "data" / "tmat.db"))
    if not db.exists():
        print("Arsip belum ada di " + str(db), file=sys.stderr)
        return 2
    conn = open_db(db)
    try:
        stasiun = muat_stasiun(conn)
        sekarang = datetime.now(timezone.utc)
        daftar = daftar_perlu_dicek(conn, stasiun, sekarang, "", "")
        if not daftar:
            return 1
        print(teks_whatsapp(daftar, len(stasiun), "", "", sekarang))
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
