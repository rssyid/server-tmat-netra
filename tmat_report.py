from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.netra_client import WIB, NetraClient
from src.parser import STATUS_ACTIVE, STATUS_LATE, STATUS_OFFLINE, build_report_rows
from src.report_builder import (
    build_email_html,
    build_error_html,
    build_error_subject,
    build_excel_report,
    build_report_subject,
)
from src.smtp_sender import send_via_smtp
from src.state_tracker import apply_daily_diff, save_current_state, was_sent_today


def _parse_csv_list(raw: str) -> list[str]:
    return [item.strip() for item in raw.split(",") if item.strip()]


def _parse_backoff(raw: str) -> tuple[int, ...]:
    vals = []
    for part in raw.split(","):
        part = part.strip()
        if part.isdigit():
            vals.append(int(part))
    return tuple(vals) if vals else (15, 30, 60)


def _setup_logging(log_file: Path) -> logging.FileHandler:
    log_file.parent.mkdir(parents=True, exist_ok=True)
    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    handler = logging.FileHandler(log_file, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))
    root_logger.addHandler(handler)
    return handler


def run_report(
    env_path: Path | None = None,
    no_save_state: bool = False,
    force_smtp: bool = False,
    to_override: str | None = None,
    cc_override: str | None = None,
    skip_if_sent_today: bool = False,
    skip_email: bool = False,
) -> dict:
    load_dotenv(env_path or (PROJECT_ROOT / ".env"), override=False)

    log_handler = _setup_logging(PROJECT_ROOT / "logs" / "tmat_monitor.log")
    try:
        return _run_report_impl(
            no_save_state=no_save_state,
            force_smtp=force_smtp,
            to_override=to_override,
            cc_override=cc_override,
            skip_if_sent_today=skip_if_sent_today,
            skip_email=skip_email,
        )
    finally:
        logging.getLogger().removeHandler(log_handler)
        log_handler.close()


def _run_report_impl(
    no_save_state: bool = False,
    force_smtp: bool = False,
    to_override: str | None = None,
    cc_override: str | None = None,
    skip_if_sent_today: bool = False,
    skip_email: bool = False,
) -> dict:
    logger = logging.getLogger("tmat_report")

    base_url = os.getenv("NETRA_BASE_URL", "https://datalab.netra360.id").rstrip("/")
    org_id = os.getenv("NETRA_ORG_ID", "19")
    dashboard_uid = os.getenv("NETRA_DASHBOARD_UID", "tmat-kpn-multi")
    username = os.getenv("NETRA_USERNAME", "")
    password = os.getenv("NETRA_PASSWORD", "")
    lookback_days = int(os.getenv("LOOKBACK_DAYS", "7"))
    active_max_hours = float(os.getenv("ACTIVE_MAX_HOURS", "3"))
    late_max_hours = float(os.getenv("LATE_MAX_HOURS", "24"))
    max_retries = int(os.getenv("MAX_RETRIES", "3"))
    retry_backoff = _parse_backoff(os.getenv("RETRY_BACKOFF_SECONDS", "15,30,60"))
    schedule_time_label = os.getenv("SCHEDULE_TIME_LABEL", "06.15 WIB").strip() or "06.15 WIB"

    email_mode = "smtp" if force_smtp else os.getenv("EMAIL_MODE", "gmail_plugin").strip().lower()
    report_to = _parse_csv_list(to_override if to_override is not None else os.getenv("REPORT_TO", ""))
    report_cc = _parse_csv_list(cc_override if cc_override is not None else os.getenv("REPORT_CC", ""))

    dashboard_url = f"{base_url}/d/{dashboard_uid}/tmat-multi-view?orgId={org_id}"
    check_time_wib = datetime.now(WIB)
    date_slug = check_time_wib.strftime("%Y-%m-%d")
    state_path = PROJECT_ROOT / "state" / "last_run_state.json"

    if skip_if_sent_today and was_sent_today(state_path, check_time_wib):
        logger.info(
            "Laporan tanggal %s sudah terkirim sebelumnya; melewati jadwal cadangan.",
            date_slug,
        )
        return {
            "status": "skipped",
            "reason": f"Laporan tanggal {date_slug} sudah terkirim sebelumnya.",
            "checked_at_wib": check_time_wib.isoformat(),
            "email_sent_via_smtp": False,
        }

    report_dir = PROJECT_ROOT / "reports" / date_slug
    report_dir.mkdir(parents=True, exist_ok=True)
    rows_for_state = None
    checked_for_state = check_time_wib

    client = NetraClient(
        base_url=base_url,
        org_id=org_id,
        dashboard_uid=dashboard_uid,
        username=username,
        password=password,
        lookback_days=lookback_days,
        max_retries=max_retries,
        retry_backoff=retry_backoff,
    )

    try:
        checked_dt, readings = client.fetch_all_stations(check_time_wib=check_time_wib)
        rows = build_report_rows(
            checked_dt,
            readings,
            active_max_hours=active_max_hours,
            late_max_hours=late_max_hours,
        )
        highlights = apply_daily_diff(rows, state_path)
        rows_for_state = rows
        checked_for_state = checked_dt

        subject = build_report_subject(checked_dt, rows)
        html_content = build_email_html(
            check_time_wib=checked_dt,
            rows=rows,
            highlights=highlights,
            dashboard_url=dashboard_url,
            active_max_hours=active_max_hours,
            late_max_hours=late_max_hours,
            base_url=base_url,
            org_id=org_id,
        )
        html_path = report_dir / "email_body.html"
        html_path.write_text(html_content, encoding="utf-8")

        xlsx_path = report_dir / f"Laporan_TMAT_{date_slug}.xlsx"
        build_excel_report(xlsx_path, rows)

        tidak_kirim_cnt = sum(1 for r in rows if r.status == STATUS_OFFLINE)
        counts = {
            "total": len(rows),
            "aktif": sum(1 for r in rows if r.status == STATUS_ACTIVE),
            "terlambat": sum(1 for r in rows if r.status == STATUS_LATE),
            "tidak_kirim": tidak_kirim_cnt,
            "baru_tidak_kirim": [r.station_name for r in highlights["newly_offline"]],
            "baru_terlambat": [r.station_name for r in highlights["newly_late"]],
            "kembali_aktif": [r.station_name for r in highlights["recovered"]],
        }

        summary = {
            "status": "ok",
            "checked_at_wib": checked_dt.isoformat(),
            "email_mode": email_mode,
            "to": report_to,
            "cc": report_cc,
            "subject": subject,
            "html_path": str(html_path.resolve()),
            "xlsx_path": str(xlsx_path.resolve()),
            "counts": counts,
            "email_sent_via_smtp": False,
            "error_message": None,
        }
        logger.info("Laporan sukses dibuat: %s", counts)

    except Exception as exc:
        logger.exception("Pengambilan data gagal setelah retry.")
        subject = build_error_subject(check_time_wib)
        error_html = build_error_html(
            check_time_wib=check_time_wib,
            error_message=str(exc),
            dashboard_url=dashboard_url,
            max_retries=max_retries,
            schedule_time_label=schedule_time_label,
        )
        html_path = report_dir / "error_body.html"
        html_path.write_text(error_html, encoding="utf-8")

        summary = {
            "status": "error",
            "checked_at_wib": check_time_wib.isoformat(),
            "email_mode": email_mode,
            "to": report_to,
            "cc": report_cc,
            "subject": subject,
            "html_path": str(html_path.resolve()),
            "xlsx_path": None,
            "counts": None,
            "email_sent_via_smtp": False,
            "error_message": str(exc),
        }

    if email_mode == "smtp" and not skip_email:
        if not report_to:
            raise ValueError("REPORT_TO kosong; tidak dapat mengirim email via SMTP.")
        if summary["status"] == "ok" and summary["counts"]:
            c = summary["counts"]
            plain_body = (
                f"{summary['subject']}\n\n"
                f"Dari {c['total']} alat terpantau: {c['aktif']} aktif, "
                f"{c['terlambat']} terlambat, dan {c['tidak_kirim']} tidak kirim.\n"
                f"Buka tampilan HTML email ini atau lampiran Excel 3 sheet untuk rincian lengkap.\n"
                f"Dashboard Netra360: {dashboard_url}"
            )
        else:
            plain_body = (
                f"{summary['subject']}\n\n"
                f"Sistem gagal mengambil data TMAT Netra360 setelah {max_retries} percobaan.\n"
                f"Rincian: {summary['error_message']}\n"
                f"Buka manual: {dashboard_url}"
            )
        send_via_smtp(
            host=os.getenv("SMTP_HOST", "smtp.gmail.com"),
            port=int(os.getenv("SMTP_PORT", "587")),
            user=os.getenv("SMTP_USER", ""),
            password=os.getenv("SMTP_PASSWORD", ""),
            sender=os.getenv("SMTP_FROM", ""),
            to_addrs=report_to,
            cc_addrs=report_cc,
            subject=summary["subject"],
            html_body=Path(summary["html_path"]).read_text(encoding="utf-8"),
            attachment_path=Path(summary["xlsx_path"]) if summary["xlsx_path"] else None,
            plain_body=plain_body,
        )
        summary["email_sent_via_smtp"] = True

    if summary["status"] == "ok" and rows_for_state is not None and not no_save_state:
        save_current_state(rows_for_state, checked_for_state, state_path)

    summary_path = report_dir / "summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    summary["summary_path"] = str(summary_path.resolve())
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Generator Laporan Harian TMAT Netra360")
    parser.add_argument("--no-save-state", "--dry-run", action="store_true", dest="no_save_state")
    parser.add_argument("--send-smtp", action="store_true", dest="force_smtp")
    parser.add_argument("--to", dest="to_override", default=None)
    parser.add_argument("--cc", dest="cc_override", default=None)
    parser.add_argument("--skip-if-sent-today", action="store_true", dest="skip_if_sent_today")
    parser.add_argument("--skip-email", action="store_true", dest="skip_email")
    args = parser.parse_args()

    summary = run_report(
        no_save_state=args.no_save_state,
        force_smtp=args.force_smtp,
        to_override=args.to_override,
        cc_override=args.cc_override,
        skip_if_sent_today=args.skip_if_sent_today,
        skip_email=args.skip_email,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
