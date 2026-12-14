from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import requests

logger = logging.getLogger(__name__)

WIB = timezone(timedelta(hours=7))
DEFAULT_MEASUREMENT = "new_nsense_2_db"
DEFAULT_VALUE_EXPR = 'last("calc_water_table_B") * -1 AS "p01"'


@dataclass(frozen=True)
class StationMeta:
    name: str
    imei: str
    region: str
    company_code: str
    company_full: str


@dataclass(frozen=True)
class StationReading:
    meta: StationMeta
    last_timestamp_wib: datetime | None
    last_value_cm: float | None
    source_window: str  # "7d", "all_time", or "never"
    daily_counts_7d: tuple[tuple[str, int], ...] = ()
    received_hours_7d: int | None = None
    expected_hours_7d: int = 168


def _split_grafana_custom_query(query: str) -> list[tuple[str, str]]:
    """Parse Grafana custom variable 'Label : Value, Label2 : Value2' respecting '\\,' escapes."""
    if not query:
        return []
    placeholder = "\x00COMMA\x00"
    escaped = query.replace("\\,", placeholder)
    pairs: list[tuple[str, str]] = []
    for raw_item in escaped.split(","):
        item = raw_item.replace(placeholder, ",").strip()
        if not item:
            continue
        if ":" in item:
            label, value = item.split(":", 1)
            pairs.append((label.strip(), value.strip()))
        else:
            pairs.append((item, item))
    return pairs


def _extract_last_point(result_obj: dict[str, Any]) -> tuple[int, float] | None:
    """Return the latest non-null (epoch_ms, float_value) from a Grafana InfluxDB table frame."""
    frames = result_obj.get("frames") or []
    for frame in frames:
        fields = (frame.get("schema") or {}).get("fields") or []
        values = (frame.get("data") or {}).get("values") or []
        if not fields or len(values) < 2:
            continue

        time_idx = 0
        val_idx = 1
        for idx, field in enumerate(fields):
            fname = str(field.get("name", "")).lower()
            ftype = str(field.get("type", "")).lower()
            if fname == "time" or ftype == "time":
                time_idx = idx
            elif fname == "p01":
                val_idx = idx

        times = values[time_idx]
        nums = values[val_idx]
        for i in range(len(times) - 1, -1, -1):
            ts = times[i]
            val = nums[i]
            if ts is not None and val is not None:
                return int(ts), float(val)
    return None


def _build_7d_calendar_window(
    check_dt: datetime,
) -> tuple[datetime, datetime, list[str]]:
    avail_end_dt = check_dt.replace(hour=0, minute=0, second=0, microsecond=0)
    avail_start_dt = avail_end_dt - timedelta(days=7)
    date_strs = [(avail_start_dt + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(7)]
    return avail_start_dt, avail_end_dt, date_strs


def _extract_daily_counts_7d(
    result_obj: dict[str, Any],
    avail_start_dt: datetime,
    avail_end_dt: datetime,
    date_strs: list[str],
) -> tuple[tuple[str, int], ...]:
    """Count unique non-null hourly slots per day within the 7 full calendar days [D-7, D-1]."""
    seen_hours: set[tuple[str, int]] = set()
    frames = result_obj.get("frames") or []
    for frame in frames:
        fields = (frame.get("schema") or {}).get("fields") or []
        values = (frame.get("data") or {}).get("values") or []
        if not fields or len(values) < 2:
            continue

        time_idx = 0
        val_idx = 1
        for idx, field in enumerate(fields):
            fname = str(field.get("name", "")).lower()
            ftype = str(field.get("type", "")).lower()
            if fname == "time" or ftype == "time":
                time_idx = idx
            elif fname == "p01":
                val_idx = idx

        if time_idx >= len(values) or val_idx >= len(values):
            continue

        times = values[time_idx]
        nums = values[val_idx]
        for ts, val in zip(times, nums):
            if ts is None or val is None:
                continue
            dt = datetime.fromtimestamp(int(ts) / 1000.0, tz=WIB)
            if avail_start_dt <= dt < avail_end_dt:
                seen_hours.add((dt.strftime("%Y-%m-%d"), dt.hour))

    counts = {d: 0 for d in date_strs}
    for date_key, _hour in seen_hours:
        if date_key in counts:
            counts[date_key] += 1
    return tuple((d, counts[d]) for d in date_strs)


class NetraClient:
    def __init__(
        self,
        base_url: str,
        org_id: str,
        dashboard_uid: str,
        username: str,
        password: str,
        lookback_days: int = 7,
        max_retries: int = 3,
        retry_backoff: tuple[int, ...] = (15, 30, 60),
        timeout_sec: int = 30,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.org_id = str(org_id)
        self.dashboard_uid = dashboard_uid
        self.username = username
        self.password = password
        self.lookback_days = lookback_days
        self.max_retries = max(1, max_retries)
        self.retry_backoff = retry_backoff
        self.timeout_sec = timeout_sec

    def _run_with_retry(
        self,
        action_name: str,
        fn,
        on_retry: Callable[[int, int, int], None] | None = None,
    ):
        last_exc: Exception | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                return fn()
            except Exception as exc:
                last_exc = exc
                logger.warning(
                    "%s gagal (percobaan %d/%d): %s",
                    action_name,
                    attempt,
                    self.max_retries,
                    exc,
                )
                if attempt < self.max_retries:
                    delay = self.retry_backoff[min(attempt - 1, len(self.retry_backoff) - 1)]
                    if on_retry is not None:
                        try:
                            on_retry(attempt + 1, self.max_retries, delay)
                        except Exception:
                            pass
                    if delay > 0:
                        time.sleep(delay)
        raise RuntimeError(
            f"{action_name} gagal setelah {self.max_retries} percobaan: {last_exc}"
        ) from last_exc

    def _create_authenticated_session(self) -> requests.Session:
        session = requests.Session()
        resp = session.post(
            f"{self.base_url}/login",
            json={"user": self.username, "password": self.password},
            timeout=self.timeout_sec,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Login gagal (HTTP {resp.status_code}): {resp.text[:200]}")
        session.headers.update({"X-Grafana-Org-Id": self.org_id})
        return session

    def _parse_dashboard(
        self, dashboard: dict[str, Any]
    ) -> tuple[list[StationMeta], dict[str, str], str, str]:
        templating = {
            v.get("name"): v for v in (dashboard.get("templating") or {}).get("list", [])
        }

        imei_to_region: dict[str, str] = {}
        for region_label, imei_pipe in _split_grafana_custom_query(
            str((templating.get("region") or {}).get("query", ""))
        ):
            for imei in imei_pipe.split("|"):
                cleaned = imei.strip()
                if cleaned:
                    imei_to_region[cleaned] = region_label

        imei_to_company_code: dict[str, str] = {}
        imei_to_company_full: dict[str, str] = {}
        for comp_label, imei_pipe in _split_grafana_custom_query(
            str((templating.get("company") or {}).get("query", ""))
        ):
            comp_code = comp_label.split(" - ", 1)[0].strip()
            for imei in imei_pipe.split("|"):
                cleaned = imei.strip()
                if cleaned:
                    imei_to_company_code[cleaned] = comp_code
                    imei_to_company_full[cleaned] = comp_label

        stations: list[StationMeta] = []
        for st_name, imei in _split_grafana_custom_query(
            str((templating.get("station") or {}).get("query", ""))
        ):
            if not imei:
                continue
            stations.append(
                StationMeta(
                    name=st_name,
                    imei=imei,
                    region=imei_to_region.get(imei, "-"),
                    company_code=imei_to_company_code.get(imei, ""),
                    company_full=imei_to_company_full.get(imei, ""),
                )
            )

        if not stations:
            raise RuntimeError("Daftar stasiun kosong pada metadata dashboard Grafana.")

        panel60 = None
        for panel in dashboard.get("panels") or []:
            if panel.get("id") == 60:
                panel60 = panel
                break
        if panel60 is None:
            for panel in dashboard.get("panels") or []:
                if panel.get("type") == "table" and "Historical" in str(panel.get("title", "")):
                    panel60 = panel
                    break

        if panel60 is None or not panel60.get("datasource"):
            raise RuntimeError("Panel tabel Historical TMAT (ID 60) tidak ditemukan di dashboard.")

        datasource = panel60["datasource"]
        if isinstance(datasource, str):
            datasource = {"type": "influxdb", "uid": datasource}

        measurement = DEFAULT_MEASUREMENT
        targets = panel60.get("targets") or []
        if targets:
            match = re.search(r'FROM\s+"([^"]+)"', str(targets[0].get("query", "")), re.IGNORECASE)
            if match:
                measurement = match.group(1)

        value_expr = DEFAULT_VALUE_EXPR
        for param_label, param_expr in _split_grafana_custom_query(
            str((templating.get("parameter_name") or {}).get("query", ""))
        ):
            if "TMAT" in param_label or "Water Table" in param_label:
                p01_match = re.search(r'([^,]+AS\s+"p01")', param_expr, re.IGNORECASE)
                if p01_match:
                    value_expr = p01_match.group(1).strip()
                break

        return stations, datasource, measurement, value_expr

    def _query_batch(
        self,
        session: requests.Session,
        datasource: dict[str, str],
        from_ms: int,
        to_ms: int,
        queries: list[dict[str, Any]],
    ) -> dict[str, Any]:
        payload = {
            "from": str(from_ms),
            "to": str(to_ms),
            "queries": [
                {
                    "refId": q["refId"],
                    "datasource": datasource,
                    "rawQuery": True,
                    "policy": "default",
                    "resultFormat": "table",
                    "query": q["query"],
                }
                for q in queries
            ],
        }
        resp = session.post(
            f"{self.base_url}/api/ds/query?ds_type=influxdb",
            json=payload,
            timeout=self.timeout_sec,
        )
        if resp.status_code != 200:
            raise RuntimeError(
                f"Query InfluxDB gagal (HTTP {resp.status_code}): {resp.text[:300]}"
            )
        data = resp.json()
        if "results" not in data:
            raise RuntimeError(f"Respons /api/ds/query tidak memiliki 'results': {str(data)[:200]}")
        return data["results"]

    def fetch_all_stations(
        self,
        check_time_wib: datetime | None = None,
        on_retry: Callable[[int, int, int], None] | None = None,
    ) -> tuple[datetime, list[StationReading]]:
        check_dt = check_time_wib or datetime.now(WIB)

        def _execute() -> tuple[datetime, list[StationReading]]:
            session = self._create_authenticated_session()
            dash_resp = session.get(
                f"{self.base_url}/api/dashboards/uid/{self.dashboard_uid}",
                timeout=self.timeout_sec,
            )
            if dash_resp.status_code != 200:
                raise RuntimeError(
                    f"Gagal mengambil dashboard {self.dashboard_uid} (HTTP {dash_resp.status_code})"
                )
            dashboard = dash_resp.json()["dashboard"]
            stations, datasource, measurement, value_expr = self._parse_dashboard(dashboard)

            now_ms = int(check_dt.timestamp() * 1000)
            avail_start_dt, avail_end_dt, date_strs = _build_7d_calendar_window(check_dt)
            from_7d_ms = min(
                now_ms - self.lookback_days * 86400 * 1000,
                int(avail_start_dt.timestamp() * 1000),
            )
            expected_7d = len(date_strs) * 24

            stage1_queries = [
                {
                    "refId": st.name,
                    "query": (
                        f'SELECT {value_expr} FROM "{measurement}" '
                        f'WHERE ("imei"::tag = \'{st.imei}\') AND $timeFilter '
                        f"GROUP BY time(1h) fill(none)"
                    ),
                }
                for st in stations
            ]
            stage1_results = self._query_batch(session, datasource, from_7d_ms, now_ms, stage1_queries)

            readings_by_name: dict[str, StationReading] = {}
            missing_stations: list[StationMeta] = []
            empty_daily_7d = tuple((d, 0) for d in date_strs)

            for st in stations:
                st_res = stage1_results.get(st.name, {})
                daily_7d = _extract_daily_counts_7d(
                    st_res, avail_start_dt, avail_end_dt, date_strs
                )
                received_7d = sum(cnt for _, cnt in daily_7d)
                point = _extract_last_point(st_res)
                if point is not None:
                    ts_ms, val = point
                    readings_by_name[st.name] = StationReading(
                        meta=st,
                        last_timestamp_wib=datetime.fromtimestamp(ts_ms / 1000, tz=WIB),
                        last_value_cm=round(val, 1),
                        source_window=f"{self.lookback_days}d",
                        daily_counts_7d=daily_7d,
                        received_hours_7d=received_7d,
                        expected_hours_7d=expected_7d,
                    )
                else:
                    missing_stations.append(st)

            if missing_stations:
                logger.info(
                    "%d stasiun kosong pada %d hari terakhir; menjalankan fallback all-time.",
                    len(missing_stations),
                    self.lookback_days,
                )
                from_5y_ms = now_ms - 5 * 365 * 86400 * 1000
                fallback_queries = [
                    {
                        "refId": st.name,
                        "query": (
                            f'SELECT {value_expr} FROM "{measurement}" '
                            f'WHERE ("imei"::tag = \'{st.imei}\')'
                        ),
                    }
                    for st in missing_stations
                ]
                fallback_results = self._query_batch(
                    session, datasource, from_5y_ms, now_ms, fallback_queries
                )
                for st in missing_stations:
                    point = _extract_last_point(fallback_results.get(st.name, {}))
                    if point is not None:
                        ts_ms, val = point
                        readings_by_name[st.name] = StationReading(
                            meta=st,
                            last_timestamp_wib=datetime.fromtimestamp(ts_ms / 1000, tz=WIB),
                            last_value_cm=round(val, 1),
                            source_window="all_time",
                            daily_counts_7d=empty_daily_7d,
                            received_hours_7d=0,
                            expected_hours_7d=expected_7d,
                        )
                    else:
                        readings_by_name[st.name] = StationReading(
                            meta=st,
                            last_timestamp_wib=None,
                            last_value_cm=None,
                            source_window="never",
                            daily_counts_7d=empty_daily_7d,
                            received_hours_7d=0,
                            expected_hours_7d=expected_7d,
                        )

            ordered_readings = [readings_by_name[st.name] for st in stations]
            return check_dt, ordered_readings

        return self._run_with_retry("Ambil data Grafana Netra360", _execute, on_retry=on_retry)
