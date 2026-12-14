from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Iterable

from src.netra_client import StationReading

STATUS_ACTIVE = "Aktif"
STATUS_LATE = "Terlambat"
STATUS_OFFLINE = "Tidak kirim"

BULAN_ID = (
    "",
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
)

BULAN_ID_SINGKAT = (
    "",
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Mei",
    "Jun",
    "Jul",
    "Agu",
    "Sep",
    "Okt",
    "Nov",
    "Des",
)


def format_date_id(dt: datetime) -> str:
    return f"{dt.day} {BULAN_ID[dt.month]} {dt.year}"


def format_time_id(dt: datetime) -> str:
    return f"{dt.hour:02d}.{dt.minute:02d} WIB"


def time_of_day_period_id(dt: datetime) -> str:
    hour = dt.hour
    if 4 <= hour <= 10:
        return "pagi"
    if 11 <= hour <= 14:
        return "siang"
    if 15 <= hour <= 17:
        return "sore"
    return "malam"


def format_datetime_id(dt: datetime) -> str:
    return f"{format_date_id(dt)} pukul {format_time_id(dt)}"


def format_compact_datetime_id(dt: datetime) -> str:
    return f"{dt.day} {BULAN_ID_SINGKAT[dt.month]}, {dt.hour:02d}.{dt.minute:02d}"


def format_decimal_id(val: float | None, decimals: int = 1) -> str:
    if val is None:
        return "Tidak ada"
    return f"{val:.{decimals}f}".replace(".", ",")


def format_percent_id(val: float) -> str:
    if abs(val - round(val)) < 1e-9:
        return f"{int(round(val))}%"
    return f"{val:.1f}%".replace(".", ",")


def format_int_id(val: int) -> str:
    return f"{int(val):,}".replace(",", ".")


def get_7d_calendar_dates(check_time_wib: datetime) -> list[datetime]:
    end_midnight = check_time_wib.replace(hour=0, minute=0, second=0, microsecond=0)
    return [end_midnight - timedelta(days=7 - i) for i in range(7)]


def format_period_7d_id(
    check_time_wib: datetime,
    dates_iso: tuple[str, ...] | list[str] = (),
) -> str:
    if dates_iso:
        start = datetime.strptime(dates_iso[0], "%Y-%m-%d")
        end = datetime.strptime(dates_iso[-1], "%Y-%m-%d")
    else:
        cal_dates = get_7d_calendar_dates(check_time_wib)
        start, end = cal_dates[0], cal_dates[-1]

    if start.year == end.year and start.month == end.month:
        return f"{start.day} sampai {end.day} {BULAN_ID[end.month]} {end.year}"
    if start.year == end.year:
        return f"{start.day} {BULAN_ID[start.month]} sampai {end.day} {BULAN_ID[end.month]} {end.year}"
    return (
        f"{start.day} {BULAN_ID[start.month]} {start.year} sampai "
        f"{end.day} {BULAN_ID[end.month]} {end.year}"
    )


def format_short_day_month_slash(date_iso: str) -> str:
    dt = datetime.strptime(date_iso, "%Y-%m-%d")
    return f"{dt.day}/{dt.month}"


def format_short_day_month_label(date_iso: str) -> str:
    dt = datetime.strptime(date_iso, "%Y-%m-%d")
    return f"{dt.day} {BULAN_ID_SINGKAT[dt.month]}"


def build_single_view_url(base_url: str, org_id: str, imei: str) -> str:
    clean_base = base_url.rstrip("/")
    return f"{clean_base}/d/tmat-kpn-single/tmat-single-view?orgId={org_id}&var-station={imei}"


@dataclass
class StationReportRow:
    station_name: str
    imei: str
    region: str
    pt: str
    estate: str
    block: str
    status: str
    change_label: str
    last_timestamp_wib: datetime | None
    age_hours: float | None
    duration_text: str
    last_value_cm: float | None
    source_window: str
    daily_counts_7d: tuple[tuple[str, int], ...] = ()
    received_hours_7d: int = 0
    expected_hours_7d: int = 168

    @property
    def missing_hours_7d(self) -> int:
        return max(0, self.expected_hours_7d - self.received_hours_7d)

    @property
    def availability_pct_7d(self) -> float:
        if not self.expected_hours_7d:
            return 0.0
        return round((self.received_hours_7d / self.expected_hours_7d) * 100.0, 1)

    @property
    def last_timestamp_str(self) -> str:
        if self.last_timestamp_wib is None:
            return "Belum ada data"
        return format_datetime_id(self.last_timestamp_wib)

    @property
    def last_timestamp_compact(self) -> str:
        if self.last_timestamp_wib is None:
            return "Belum ada"
        return format_compact_datetime_id(self.last_timestamp_wib)

    @property
    def location_label(self) -> str:
        if self.estate == self.pt:
            return f"{self.pt} · Blok {self.block}"
        return f"{self.pt} · {self.estate} · Blok {self.block}"

    @property
    def compact_unit_label(self) -> str:
        if self.estate == self.pt:
            return self.pt
        if self.estate.startswith(self.pt):
            return self.estate
        return f"{self.pt} {self.estate}"

    @property
    def subject_code(self) -> str:
        if self.estate == self.pt:
            return f"{self.pt} {self.block}"
        if self.estate.startswith(self.pt):
            return f"{self.estate} {self.block}"
        return f"{self.pt} {self.estate} {self.block}"


def parse_station_name(
    station_name: str,
    company_code: str = "",
    known_company_codes: Iterable[str] = (),
) -> tuple[str, str, str]:
    """Split a Grafana station name into (PT, Estate, Block)."""
    cleaned = station_name.strip()
    if " - " in cleaned:
        prefix, block = [part.strip() for part in cleaned.split(" - ", 1)]
    else:
        prefix, block = cleaned, "-"

    comp = company_code.strip()

    if " " in prefix:
        parts = prefix.split(None, 1)
        pt = comp or parts[0]
        estate = parts[1].strip()
        return pt, estate, block

    if comp:
        return comp, prefix, block

    sorted_codes = sorted(
        (c.strip() for c in known_company_codes if c.strip()), key=len, reverse=True
    )
    for code in sorted_codes:
        if prefix == code or prefix.startswith(code):
            return code, prefix, block

    stripped_digits = re.sub(r"\d+$", "", prefix)
    if stripped_digits and stripped_digits != prefix:
        return stripped_digits, prefix, block

    return prefix, prefix, block


def calculate_age_hours(
    check_time_wib: datetime,
    last_timestamp_wib: datetime | None,
) -> float | None:
    if last_timestamp_wib is None:
        return None
    diff_sec = (check_time_wib - last_timestamp_wib).total_seconds()
    return max(0.0, diff_sec / 3600.0)


def classify_status(
    age_hours: float | None,
    active_max_hours: float = 3.0,
    late_max_hours: float = 24.0,
) -> str:
    if age_hours is None:
        return STATUS_OFFLINE
    if age_hours <= active_max_hours:
        return STATUS_ACTIVE
    if age_hours <= late_max_hours:
        return STATUS_LATE
    return STATUS_OFFLINE


def format_duration_id(age_hours: float | None) -> str:
    if age_hours is None:
        return "Belum ada data"
    total_minutes = int(round(age_hours * 60))
    if total_minutes < 60:
        return f"{total_minutes} menit" if total_minutes > 0 else "Baru saja"
    total_hours = total_minutes // 60
    rem_minutes = total_minutes % 60
    if total_hours < 24:
        return f"{total_hours} jam {rem_minutes} menit" if rem_minutes else f"{total_hours} jam"
    days = total_hours // 24
    rem_hours = total_hours % 24
    return f"{days} hari {rem_hours} jam" if rem_hours else f"{days} hari"


def build_report_rows(
    check_time_wib: datetime,
    readings: list[StationReading],
    active_max_hours: float = 3.0,
    late_max_hours: float = 24.0,
) -> list[StationReportRow]:
    known_codes = {r.meta.company_code for r in readings if r.meta.company_code}
    rows: list[StationReportRow] = []

    for reading in readings:
        pt, estate, block = parse_station_name(
            reading.meta.name,
            company_code=reading.meta.company_code,
            known_company_codes=known_codes,
        )
        age_hours = calculate_age_hours(check_time_wib, reading.last_timestamp_wib)
        status = classify_status(
            age_hours,
            active_max_hours=active_max_hours,
            late_max_hours=late_max_hours,
        )
        if reading.daily_counts_7d:
            daily_7d = reading.daily_counts_7d
            received_7d = sum(cnt for _, cnt in daily_7d)
            expected_7d = reading.expected_hours_7d or (len(daily_7d) * 24)
        elif reading.received_hours_7d is not None:
            daily_7d = ()
            received_7d = reading.received_hours_7d
            expected_7d = reading.expected_hours_7d or 168
        else:
            default_dates = [d.strftime("%Y-%m-%d") for d in get_7d_calendar_dates(check_time_wib)]
            daily_7d = tuple((d, 0) for d in default_dates)
            received_7d = 0
            expected_7d = len(default_dates) * 24

        rows.append(
            StationReportRow(
                station_name=reading.meta.name,
                imei=reading.meta.imei,
                region=reading.meta.region,
                pt=pt,
                estate=estate,
                block=block,
                status=status,
                change_label="Data pertama",
                last_timestamp_wib=reading.last_timestamp_wib,
                age_hours=age_hours,
                duration_text=format_duration_id(age_hours),
                last_value_cm=reading.last_value_cm,
                source_window=reading.source_window,
                daily_counts_7d=daily_7d,
                received_hours_7d=received_7d,
                expected_hours_7d=expected_7d,
            )
        )

    rows.sort(key=lambda r: (r.pt, r.estate, r.block, r.station_name))
    return rows
