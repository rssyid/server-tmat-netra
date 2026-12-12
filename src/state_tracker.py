from __future__ import annotations

import json
import os
from datetime import datetime
from pathlib import Path
from typing import Any

from src.parser import STATUS_ACTIVE, STATUS_LATE, STATUS_OFFLINE, StationReportRow


def _normalize_status(raw_status: str | None) -> str | None:
    if raw_status is None:
        return None
    if raw_status.strip().lower() == "offline":
        return STATUS_OFFLINE
    return raw_status


def load_previous_state(state_path: Path) -> dict[str, Any] | None:
    if not state_path.exists():
        return None
    try:
        with state_path.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, dict) and isinstance(data.get("stations"), dict):
            return data
    except Exception:
        return None
    return None


def was_sent_today(state_path: Path, check_time_wib: datetime) -> bool:
    prev = load_previous_state(state_path)
    if not prev:
        return False
    checked_raw = str(prev.get("checked_at_wib", "")).strip()
    return checked_raw[:10] == check_time_wib.strftime("%Y-%m-%d")


def compute_change_label(prev_status: str | None, curr_status: str, has_previous_run: bool) -> str:
    if not has_previous_run:
        return "Data pertama"
    norm_prev = _normalize_status(prev_status)
    if norm_prev is None:
        return "Alat baru"
    if norm_prev in (STATUS_ACTIVE, STATUS_LATE) and curr_status == STATUS_OFFLINE:
        return "Baru tidak kirim"
    if norm_prev == STATUS_ACTIVE and curr_status == STATUS_LATE:
        return "Baru terlambat"
    if norm_prev in (STATUS_OFFLINE, STATUS_LATE) and curr_status == STATUS_ACTIVE:
        return "Kembali aktif"
    if norm_prev == STATUS_OFFLINE and curr_status == STATUS_LATE:
        return "Membaik"
    if curr_status == STATUS_OFFLINE:
        return "Masih tidak kirim"
    if curr_status == STATUS_LATE:
        return "Masih terlambat"
    return "Tetap aktif"


def apply_daily_diff(
    rows: list[StationReportRow],
    state_path: Path,
) -> dict[str, list[StationReportRow]]:
    prev_state = load_previous_state(state_path)
    has_prev = prev_state is not None
    prev_stations: dict[str, dict[str, Any]] = (prev_state or {}).get("stations", {})

    highlights: dict[str, list[StationReportRow]] = {
        "newly_offline": [],
        "newly_late": [],
        "recovered": [],
    }

    for row in rows:
        prev_info = prev_stations.get(row.station_name)
        prev_status = prev_info.get("status") if isinstance(prev_info, dict) else None
        label = compute_change_label(prev_status, row.status, has_prev)
        row.change_label = label

        if label == "Baru tidak kirim":
            highlights["newly_offline"].append(row)
        elif label == "Baru terlambat":
            highlights["newly_late"].append(row)
        elif label == "Kembali aktif":
            highlights["recovered"].append(row)

    return highlights


def save_current_state(
    rows: list[StationReportRow],
    check_time_wib: datetime,
    state_path: Path,
) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "checked_at_wib": check_time_wib.isoformat(),
        "stations": {
            row.station_name: {
                "imei": row.imei,
                "pt": row.pt,
                "estate": row.estate,
                "block": row.block,
                "status": row.status,
                "last_timestamp_wib": (
                    row.last_timestamp_wib.isoformat() if row.last_timestamp_wib else None
                ),
            }
            for row in rows
        },
    }
    tmp_path = state_path.with_suffix(".tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp_path, state_path)
