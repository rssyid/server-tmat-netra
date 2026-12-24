#!/usr/bin/env python3
"""Cetak teks WhatsApp untuk menu TMAT. Dipanggil plugin iot-netra.

Pakai: wa_menu.py ringkasan | wa_menu.py info
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from serve import muat_stasiun, open_db, teks_info, teks_ringkasan  # noqa: E402


def main() -> int:
    pilihan = sys.argv[1] if len(sys.argv) > 1 else ""
    if pilihan not in ("ringkasan", "info"):
        print("Pilihan tidak dikenal: " + pilihan, file=sys.stderr)
        return 2
    db = Path(os.getenv("TMAT_DB", ROOT / "data" / "tmat.db"))
    if not db.exists():
        print("Arsip belum ada di " + str(db), file=sys.stderr)
        return 2
    conn = open_db(db)
    try:
        if pilihan == "ringkasan":
            print(teks_ringkasan(conn, muat_stasiun(conn), datetime.now(timezone.utc)))
        else:
            print(teks_info(conn))
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
