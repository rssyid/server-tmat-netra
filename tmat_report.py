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
from src.parser import (
    STATUS_ACTIVE,
    STATUS_LATE,
    STATUS_OFFLINE,
    build_report_rows,
    format_datetime_id,
)
from src.report_builder import (
    build_database_snapshot_payload,
    build_email_html,
    build_error_html,
    build_error_subject,
    build_excel_report,
    build_report_subject,
    build_telegram_document_caption,
    build_telegram_error_message,
    build_telegram_progress_text,
    build_telegram_pt_messages,
    build_telegram_summary_message,
    build_telegram_unknown_pt_message,
    format_telegram_copy_box_html,
    format_telegram_summary_html,
)
from src.sheets_client import (
    _sanitize_secret as _sanitize_sheets_secret,
    push_snapshot_to_sheets,
)
from src.smtp_sender import send_via_smtp
from src.state_tracker import apply_daily_diff, save_current_state, was_sent_today
from src.telegram_sender import (
    _sanitize_token,
    edit_telegram_message,
    send_telegram_chat_action,
    send_telegram_document,
    send_telegram_messages,
)

BACK_TO_MENU_MARKUP = {
    "inline_keyboard": [[{"text": "< Buka menu utama", "callback_data": "menu:home"}]]
}


class _ProgressReporter:
    """Kirim pembaruan progress bar ke satu pesan Telegram secara best-effort."""

    def __init__(self, bot_token: str, progress_target: str | None) -> None:
        self.bot_token = bot_token.strip()
        self.chat_id = ""
        self.message_id = 0
        self.enabled = False

        raw = (progress_target or "").strip()
        if not self.bot_token or ":" not in raw:
            return
        chat_part, msg_part = raw.rsplit(":", 1)
        chat_clean = chat_part.strip()
        msg_clean = msg_part.strip()
        if chat_clean and msg_clean.isdigit() and int(msg_clean) > 0:
            self.chat_id = chat_clean
            self.message_id = int(msg_clean)
            self.enabled = True

    def update(
        self,
        percent: int,
        detail: str,
        *,
        title: str = "Memperbarui data TMAT Netra360",
        status_line: str | None = None,
        show_typing: bool = True,
        reply_markup: dict | None = None,
    ) -> None:
        if not self.enabled:
            return
        text = build_telegram_progress_text(
            percent,
            detail,
            title=title,
            status_line=status_line,
        )
        edit_telegram_message(
            bot_token=self.bot_token,
            chat_id=self.chat_id,
            message_id=self.message_id,
            text=text,
            reply_markup=reply_markup,
        )
        if show_typing:
            send_telegram_chat_action(
                bot_token=self.bot_token,
                chat_id=self.chat_id,
                action="typing",
            )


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
    send_telegram: bool = False,
    skip_telegram: bool = False,
    filter_pt: str | None = None,
    send_telegram_excel: bool = True,
    push_sheets: bool = False,
    skip_sheets: bool = False,
    progress_target: str | None = None,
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
            send_telegram=send_telegram,
            skip_telegram=skip_telegram,
            filter_pt=filter_pt,
            send_telegram_excel=send_telegram_excel,
            push_sheets=push_sheets,
            skip_sheets=skip_sheets,
            progress_target=progress_target,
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
    send_telegram: bool = False,
    skip_telegram: bool = False,
    filter_pt: str | None = None,
    send_telegram_excel: bool = True,
    push_sheets: bool = False,
    skip_sheets: bool = False,
    progress_target: str | None = None,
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
    clean_filter_pt = (filter_pt or "").strip().upper() or None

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
            "telegram_sent": False,
            "sheets_synced": False,
        }

    report_dir = PROJECT_ROOT / "reports" / date_slug
    report_dir.mkdir(parents=True, exist_ok=True)
    rows_for_state = None
    checked_for_state = check_time_wib
    db_snapshot: dict | None = None
    tg_records: list[dict[str, str | None]] = []
    tg_should_attach_excel = False
    telegram_doc_caption = ""
    progress = _ProgressReporter(os.getenv("TELEGRAM_BOT_TOKEN", ""), progress_target)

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
        progress.update(
            40,
            "Tahap 2 dari 5: Masuk ke Netra360 dan mengambil data 57 sensor...",
        )
        checked_dt, readings = client.fetch_all_stations(
            check_time_wib=check_time_wib,
            on_retry=lambda next_attempt, total_attempts, delay_sec: progress.update(
                40,
                f"Tahap 2 dari 5: Server Netra360 belum merespons. Mencoba ulang percobaan {next_attempt} dari {total_attempts} dalam {delay_sec} detik...",
            ),
        )
        progress.update(
            65,
            f"Tahap 3 dari 5: Data {len(readings)} sensor diterima. Menyusun laporan dan file Excel...",
        )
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

        if clean_filter_pt:
            pt_messages = build_telegram_pt_messages(
                check_time_wib=checked_dt,
                rows=rows,
                highlights=highlights,
                active_max_hours=active_max_hours,
                base_url=base_url,
                org_id=org_id,
                filter_pt=clean_filter_pt,
            )
            if not pt_messages:
                unknown_msg = build_telegram_unknown_pt_message(
                    check_time_wib=checked_dt,
                    requested_pt=clean_filter_pt,
                    available_pts=sorted({r.pt for r in rows}),
                )
                tg_records = [{"kind": "unknown_pt", "pt": clean_filter_pt, "text": unknown_msg}]
                tg_should_attach_excel = False
            else:
                tg_records = [
                    {"kind": "pt", "pt": item["pt"], "text": item["text"]}
                    for item in pt_messages
                ]
                tg_should_attach_excel = bool(send_telegram_excel)
        else:
            summary_msg = build_telegram_summary_message(
                check_time_wib=checked_dt,
                rows=rows,
                highlights=highlights,
                dashboard_url=dashboard_url,
                active_max_hours=active_max_hours,
            )
            pt_messages = build_telegram_pt_messages(
                check_time_wib=checked_dt,
                rows=rows,
                highlights=highlights,
                active_max_hours=active_max_hours,
                base_url=base_url,
                org_id=org_id,
            )
            tg_records = [{"kind": "summary", "pt": None, "text": summary_msg}] + [
                {"kind": "pt", "pt": item["pt"], "text": item["text"]}
                for item in pt_messages
            ]
            tg_should_attach_excel = bool(send_telegram_excel)

        telegram_doc_caption = build_telegram_document_caption(checked_dt, rows)

        trigger_source = (
            f"filter_pt:{clean_filter_pt}"
            if clean_filter_pt
            else os.getenv("GITHUB_EVENT_NAME", "manual")
        )
        db_snapshot = build_database_snapshot_payload(
            check_time_wib=checked_dt,
            rows=rows,
            highlights=highlights,
            dashboard_url=dashboard_url,
            active_max_hours=active_max_hours,
            base_url=base_url,
            org_id=org_id,
            trigger_source=trigger_source,
        )
        db_snapshot_path = report_dir / "db_snapshot.json"
        db_snapshot_path.write_text(
            json.dumps(db_snapshot, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        avail_summary = (db_snapshot.get("availability_7d") or {}).get("summary_message")
        if avail_summary:
            (report_dir / "availability_7d_summary.txt").write_text(
                avail_summary, encoding="utf-8"
            )

        tg_json_path = report_dir / "telegram_messages.json"
        tg_json_path.write_text(
            json.dumps(tg_records, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        for rec in tg_records:
            if rec["kind"] == "summary" and rec["text"]:
                (report_dir / "telegram_summary.txt").write_text(rec["text"], encoding="utf-8")
            elif rec["kind"] == "pt" and rec["pt"] and rec["text"]:
                safe_pt = "".join(ch for ch in rec["pt"] if ch.isalnum() or ch in ("-", "_"))
                if safe_pt:
                    (report_dir / f"telegram_pt_{safe_pt}.txt").write_text(
                        rec["text"], encoding="utf-8"
                    )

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
            "telegram_messages_path": str(tg_json_path.resolve()),
            "db_snapshot_path": str(db_snapshot_path.resolve()),
            "filter_pt": clean_filter_pt,
            "counts": counts,
            "email_sent_via_smtp": False,
            "email_error": None,
            "telegram_sent": False,
            "telegram_messages_sent": 0,
            "telegram_document_sent": False,
            "telegram_error": None,
            "sheets_synced": False,
            "sheets_error": None,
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

        error_tg = build_telegram_error_message(
            check_time_wib=check_time_wib,
            error_message=str(exc),
            dashboard_url=dashboard_url,
            max_retries=max_retries,
            schedule_time_label=schedule_time_label,
        )
        (report_dir / "telegram_error.txt").write_text(error_tg, encoding="utf-8")
        tg_records = [{"kind": "error", "pt": None, "text": error_tg}]
        tg_json_path = report_dir / "telegram_messages.json"
        tg_json_path.write_text(
            json.dumps(tg_records, ensure_ascii=False, indent=2), encoding="utf-8"
        )

        summary = {
            "status": "error",
            "checked_at_wib": check_time_wib.isoformat(),
            "email_mode": email_mode,
            "to": report_to,
            "cc": report_cc,
            "subject": subject,
            "html_path": str(html_path.resolve()),
            "xlsx_path": None,
            "telegram_messages_path": str(tg_json_path.resolve()),
            "db_snapshot_path": None,
            "filter_pt": clean_filter_pt,
            "counts": None,
            "email_sent_via_smtp": False,
            "email_error": None,
            "telegram_sent": False,
            "telegram_messages_sent": 0,
            "telegram_document_sent": False,
            "telegram_error": None,
            "sheets_synced": False,
            "sheets_error": None,
            "error_message": str(exc),
        }

    if summary["status"] == "ok":
        if skip_email and skip_telegram:
            stage4_text = "Tahap 4 dari 5: Menyimpan data terbaru ke Google Sheets..."
        else:
            stage4_text = "Tahap 4 dari 5: Menyimpan data ke Google Sheets dan mengirim laporan..."
        progress.update(85, stage4_text)

    if email_mode == "smtp" and not skip_email:
        try:
            if not report_to:
                raise ValueError("REPORT_TO kosong; tidak dapat mengirim email via SMTP.")
            if summary["status"] == "ok" and summary["counts"]:
                c = summary["counts"]
                plain_body = (
                    f"{summary['subject']}\n\n"
                    f"Dari {c['total']} alat terpantau: {c['aktif']} aktif, "
                    f"{c['terlambat']} terlambat, dan {c['tidak_kirim']} tidak kirim.\n"
                    f"Buka tampilan HTML email ini atau lampiran Excel 4 sheet untuk rincian lengkap.\n"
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
        except Exception as exc:
            logger.exception("Pengiriman email SMTP gagal.")
            summary["email_error"] = str(exc)

    if send_telegram and not skip_telegram:
        bot_token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
        chat_ids = _parse_csv_list(os.getenv("TELEGRAM_CHAT_ID", ""))
        if progress.enabled and progress.chat_id and progress.chat_id not in chat_ids:
            chat_ids.append(progress.chat_id)
        if not bot_token or not chat_ids:
            logger.warning(
                "TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diisi; pengiriman Telegram dilewati."
            )
        else:
            try:
                msg_payloads: list[dict[str, str | None]] = []
                for rec in tg_records:
                    raw_text = rec.get("text")
                    if not raw_text:
                        continue
                    if rec.get("kind") == "pt" and rec.get("pt"):
                        msg_payloads.append(
                            {
                                "text": format_telegram_copy_box_html(
                                    str(rec["pt"]), raw_text
                                ),
                                "parse_mode": "HTML",
                            }
                        )
                    elif rec.get("kind") == "summary":
                        msg_payloads.append(
                            {
                                "text": format_telegram_summary_html(raw_text),
                                "parse_mode": "HTML",
                            }
                        )
                    else:
                        msg_payloads.append({"text": raw_text, "parse_mode": None})

                sent_msgs = send_telegram_messages(
                    bot_token=bot_token,
                    chat_ids=chat_ids,
                    messages=msg_payloads,
                )
                doc_sent = False
                if (
                    summary["status"] == "ok"
                    and tg_should_attach_excel
                    and summary["xlsx_path"]
                ):
                    sent_docs = send_telegram_document(
                        bot_token=bot_token,
                        chat_ids=chat_ids,
                        file_path=Path(summary["xlsx_path"]),
                        caption=telegram_doc_caption,
                    )
                    doc_sent = sent_docs > 0
                summary["telegram_sent"] = sent_msgs > 0 or doc_sent
                summary["telegram_messages_sent"] = sent_msgs
                summary["telegram_document_sent"] = doc_sent
            except Exception as exc:
                safe_err = _sanitize_token(str(exc), bot_token)
                logger.error("Pengiriman Telegram gagal: %s", safe_err)
                summary["telegram_error"] = safe_err

    if summary["status"] == "ok" and db_snapshot is not None and push_sheets and not skip_sheets:
        gas_url = os.getenv("GAS_WEB_APP_URL", "").strip()
        gas_secret = os.getenv("GAS_INGEST_SECRET", "").strip()
        if not gas_url or not gas_secret:
            logger.warning(
                "GAS_WEB_APP_URL atau GAS_INGEST_SECRET belum diisi; sinkronisasi Google Sheets dilewati."
            )
        else:
            try:
                push_snapshot_to_sheets(
                    web_app_url=gas_url,
                    ingest_secret=gas_secret,
                    payload=db_snapshot,
                )
                summary["sheets_synced"] = True
            except Exception as exc:
                safe_err = _sanitize_sheets_secret(str(exc), gas_secret)
                logger.error("Sinkronisasi Google Sheets gagal: %s", safe_err)
                summary["sheets_error"] = safe_err

    can_save_state = (
        summary["status"] == "ok"
        and rows_for_state is not None
        and not no_save_state
        and clean_filter_pt is None
        and (
            (not skip_email and summary["email_error"] is None)
            or (skip_email and summary["telegram_error"] is None)
        )
    )
    if can_save_state:
        save_current_state(rows_for_state, checked_for_state, state_path)

    summary_path = report_dir / "summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    summary["summary_path"] = str(summary_path.resolve())

    delivery_errors = []
    if summary["email_error"]:
        delivery_errors.append(f"Email: {summary['email_error']}")
    if summary["telegram_error"]:
        delivery_errors.append(f"Telegram: {summary['telegram_error']}")
    if summary["sheets_error"]:
        delivery_errors.append(f"Google Sheets: {summary['sheets_error']}")

    if summary["status"] == "ok" and not delivery_errors:
        if summary["sheets_synced"]:
            done_detail = (
                f"Data terbaru ({format_datetime_id(checked_for_state)}) "
                "sudah tersimpan di Google Sheets."
            )
        else:
            done_detail = (
                f"Data terbaru ({format_datetime_id(checked_for_state)}) "
                "sudah selesai dikirim."
            )
        progress.update(
            100,
            done_detail,
            title="Pembaruan data TMAT selesai",
            show_typing=False,
            reply_markup=BACK_TO_MENU_MARKUP,
        )
    elif summary["status"] == "error":
        progress.update(
            40,
            f"Server Netra360 belum merespons setelah {max_retries} percobaan. Lihat rincian pada pesan di bawah.",
            title="Pembaruan data TMAT belum berhasil",
            status_line="Berhenti di tahap 2 dari 5",
            show_typing=False,
            reply_markup=BACK_TO_MENU_MARKUP,
        )
    else:
        progress.update(
            85,
            "Sebagian pengiriman mengalami kendala. Silakan cek log GitHub Actions.",
            title="Pembaruan data TMAT selesai dengan catatan",
            status_line="Kendala di tahap 4 dari 5",
            show_typing=False,
            reply_markup=BACK_TO_MENU_MARKUP,
        )

    if delivery_errors:
        raise RuntimeError("Pengiriman laporan gagal: " + "; ".join(delivery_errors))

    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Generator Laporan Harian TMAT Netra360")
    parser.add_argument("--no-save-state", "--dry-run", action="store_true", dest="no_save_state")
    parser.add_argument("--send-smtp", action="store_true", dest="force_smtp")
    parser.add_argument("--to", dest="to_override", default=None)
    parser.add_argument("--cc", dest="cc_override", default=None)
    parser.add_argument("--skip-if-sent-today", action="store_true", dest="skip_if_sent_today")
    parser.add_argument("--skip-email", action="store_true", dest="skip_email")
    parser.add_argument("--send-telegram", action="store_true", dest="send_telegram")
    parser.add_argument("--skip-telegram", action="store_true", dest="skip_telegram")
    parser.add_argument("--filter-pt", dest="filter_pt", default=None)
    parser.add_argument(
        "--no-telegram-excel",
        action="store_false",
        dest="send_telegram_excel",
        default=True,
    )
    parser.add_argument("--push-sheets", action="store_true", dest="push_sheets")
    parser.add_argument("--skip-sheets", action="store_true", dest="skip_sheets")
    parser.add_argument("--progress-target", dest="progress_target", default=None)
    args = parser.parse_args()

    summary = run_report(
        no_save_state=args.no_save_state,
        force_smtp=args.force_smtp,
        to_override=args.to_override,
        cc_override=args.cc_override,
        skip_if_sent_today=args.skip_if_sent_today,
        skip_email=args.skip_email,
        send_telegram=args.send_telegram,
        skip_telegram=args.skip_telegram,
        filter_pt=args.filter_pt,
        send_telegram_excel=args.send_telegram_excel,
        push_sheets=args.push_sheets,
        skip_sheets=args.skip_sheets,
        progress_target=args.progress_target,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
