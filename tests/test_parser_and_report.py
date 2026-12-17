from __future__ import annotations

import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from openpyxl import load_workbook

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.netra_client import (
    WIB,
    NetraClient,
    StationMeta,
    StationReading,
    _build_7d_calendar_window,
    _extract_daily_counts_7d,
)
from src.parser import (
    STATUS_ACTIVE,
    STATUS_LATE,
    STATUS_OFFLINE,
    build_report_rows,
    classify_status,
    format_date_id,
    format_datetime_id,
    format_decimal_id,
    format_duration_id,
    format_int_id,
    format_percent_id,
    format_period_7d_id,
    parse_station_name,
)
from src.report_builder import (
    TELEGRAM_MAX_CAPTION_LEN,
    TELEGRAM_MAX_MESSAGE_LEN,
    TELEGRAM_PT_COPY_BOX_MAX_LEN,
    build_database_snapshot_payload,
    build_email_html,
    build_error_html,
    build_error_subject,
    build_excel_report,
    build_report_subject,
    build_telegram_availability_pt_message,
    build_telegram_availability_summary_message,
    build_telegram_document_caption,
    build_telegram_error_message,
    build_telegram_progress_text,
    build_telegram_pt_message,
    build_telegram_pt_messages,
    build_telegram_summary_message,
    build_telegram_unknown_pt_message,
    format_telegram_copy_box_html,
    format_telegram_summary_html,
    sanitize_windows_subject,
)
from src.sheets_client import push_snapshot_to_sheets
from src.smtp_sender import send_via_smtp
from src.state_tracker import apply_daily_diff, save_current_state, was_sent_today
from src.telegram_sender import (
    edit_telegram_message,
    send_telegram_chat_action,
    send_telegram_document,
    send_telegram_messages,
)
import tmat_report

ALL_57_STATIONS: list[tuple[str, str, tuple[str, str, str]]] = [
    ("BAS - A07", "BAS", ("BAS", "BAS", "A07")),
    ("GAN1 - M096", "GAN", ("GAN", "GAN1", "M096")),
    ("GAN1 - M127", "GAN", ("GAN", "GAN1", "M127")),
    ("GAN2 - I55", "GAN", ("GAN", "GAN2", "I55")),
    ("GAN2 - J079", "GAN", ("GAN", "GAN2", "J079")),
    ("GAN2 - K67", "GAN", ("GAN", "GAN2", "K67")),
    ("GAN2 - N58", "GAN", ("GAN", "GAN2", "N58")),
    ("GAN3 - E61", "GAN", ("GAN", "GAN3", "E61")),
    ("GAN3 - G72", "GAN", ("GAN", "GAN3", "G72")),
    ("JJP1 - A43", "JJP", ("JJP", "JJP1", "A43")),
    ("JJP1 - B54", "JJP", ("JJP", "JJP1", "B54")),
    ("JJP1 - C50", "JJP", ("JJP", "JJP1", "C50")),
    ("JJP2 - C13R", "JJP", ("JJP", "JJP2", "C13R")),
    ("NJP - F42", "NJP", ("NJP", "NJP", "F42")),
    ("PANP - D16", "PANP", ("PANP", "PANP", "D16")),
    ("PLDK - D28", "PLD", ("PLD", "PLDK", "D28")),
    ("PTW1 - C10", "PTW", ("PTW", "PTW1", "C10")),
    ("PTW1 - H28", "PTW", ("PTW", "PTW1", "H28")),
    ("PTW2 - G66", "PTW", ("PTW", "PTW2", "G66")),
    ("PTW2 - H52", "PTW", ("PTW", "PTW2", "H52")),
    ("SAM - W02", "SAM", ("SAM", "SAM", "W02")),
    ("SUMK - F37", "SUM", ("SUM", "SUMK", "F37")),
    ("THIP AGT - 72-18", "THIP", ("THIP", "AGT", "72-18")),
    ("THIP BEL - 49-33", "THIP", ("THIP", "BEL", "49-33")),
    ("THIP BIT - 71-17", "THIP", ("THIP", "BIT", "71-17")),
    ("THIP CEN - 11-21", "THIP", ("THIP", "CEN", "11-21")),
    ("THIP CEN - 13-22", "THIP", ("THIP", "CEN", "13-22")),
    ("THIP CEN - 7-22", "THIP", ("THIP", "CEN", "7-22")),
    ("THIP EBO - 70-07", "THIP", ("THIP", "EBO", "70-07")),
    ("THIP EBO - 75-11", "THIP", ("THIP", "EBO", "75-11")),
    ("THIP JAT - 43-32", "THIP", ("THIP", "JAT", "43-32")),
    ("THIP JAT - 45-30", "THIP", ("THIP", "JAT", "45-30")),
    ("THIP JAT - 48-31", "THIP", ("THIP", "JAT", "48-31")),
    ("THIP KEM - 35-18", "THIP", ("THIP", "KEM", "35-18")),
    ("THIP KEM - 40-16", "THIP", ("THIP", "KEM", "40-16")),
    ("THIP KEM - 54", "THIP", ("THIP", "KEM", "54")),
    ("THIP KEP - 43-03", "THIP", ("THIP", "KEP", "43-03")),
    ("THIP MAG - 59-24", "THIP", ("THIP", "MAG", "59-24")),
    ("THIP MAG - 63-23", "THIP", ("THIP", "MAG", "63-23")),
    ("THIP MER - 71-03", "THIP", ("THIP", "MER", "71-03")),
    ("THIP MER - 73-02", "THIP", ("THIP", "MER", "73-02")),
    ("THIP MHO - 40-09", "THIP", ("THIP", "MHO", "40-09")),
    ("THIP NAS - 43-10", "THIP", ("THIP", "NAS", "43-10")),
    ("THIP NAS - 51-08", "THIP", ("THIP", "NAS", "51-08")),
    ("THIP NYA - 46-20", "THIP", ("THIP", "NYA", "46-20")),
    ("THIP NYA - 48-23", "THIP", ("THIP", "NYA", "48-23")),
    ("THIP NYA - 50-24", "THIP", ("THIP", "NYA", "50-24")),
    ("THIP PUL - 24-17", "THIP", ("THIP", "PUL", "24-17")),
    ("THIP PUL - 26-13", "THIP", ("THIP", "PUL", "26-13")),
    ("THIP PUL - 31-16", "THIP", ("THIP", "PUL", "31-16")),
    ("THIP SEG - 39-23", "THIP", ("THIP", "SEG", "39-23")),
    ("THIP SEN - 20", "THIP", ("THIP", "SEN", "20")),
    ("THIP SEN - 25-07", "THIP", ("THIP", "SEN", "25-07")),
    ("THIP SUN - 31-02", "THIP", ("THIP", "SUN", "31-02")),
    ("THIP TAY - 28", "THIP", ("THIP", "TAY", "28")),
    ("THIP TAY - 50-17", "THIP", ("THIP", "TAY", "50-17")),
    ("THIP TEB - 67-09", "THIP", ("THIP", "TEB", "67-09")),
]


class TestParserAndEYD(unittest.TestCase):
    def test_all_57_stations_with_company_metadata(self) -> None:
        self.assertEqual(len(ALL_57_STATIONS), 57)
        for name, comp, expected in ALL_57_STATIONS:
            with self.subTest(station=name):
                self.assertEqual(parse_station_name(name, company_code=comp), expected)

    def test_fallback_parsing_without_company_metadata(self) -> None:
        known = {"BAS", "GAN", "JJP", "NJP", "PANP", "PLD", "PTW", "SAM", "SUM", "THIP"}
        self.assertEqual(
            parse_station_name("PLDK - D28", known_company_codes=known), ("PLD", "PLDK", "D28")
        )
        self.assertEqual(
            parse_station_name("SUMK - F37", known_company_codes=known), ("SUM", "SUMK", "F37")
        )
        self.assertEqual(parse_station_name("GAN4 - Z99"), ("GAN", "GAN4", "Z99"))
        self.assertEqual(parse_station_name("THIP NEW - 12-34"), ("THIP", "NEW", "12-34"))

    def test_status_thresholds_plain_indonesian(self) -> None:
        self.assertEqual(STATUS_OFFLINE, "Tidak kirim")
        self.assertEqual(classify_status(0.0), STATUS_ACTIVE)
        self.assertEqual(classify_status(3.0), STATUS_ACTIVE)
        self.assertEqual(classify_status(3.01), STATUS_LATE)
        self.assertEqual(classify_status(24.0), STATUS_LATE)
        self.assertEqual(classify_status(24.01), STATUS_OFFLINE)
        self.assertEqual(classify_status(None), STATUS_OFFLINE)

    def test_eyd_date_time_decimal_and_duration_formatting(self) -> None:
        dt = datetime(2026, 12, 11, 7, 5, tzinfo=WIB)
        self.assertEqual(format_date_id(dt), "11 Desember 2026")
        self.assertEqual(format_datetime_id(dt), "11 Desember 2026 pukul 07.05 WIB")
        self.assertEqual(format_decimal_id(-36.6), "-36,6")
        self.assertEqual(format_percent_id(94.3), "94,3%")
        self.assertEqual(format_percent_id(100.0), "100%")
        self.assertEqual(format_duration_id(None), "Belum ada data")
        self.assertEqual(format_duration_id(0.0), "Baru saja")
        self.assertEqual(format_duration_id(0.5), "30 menit")
        self.assertEqual(format_duration_id(6.0), "6 jam")
        self.assertEqual(format_duration_id(31.0), "1 hari 7 jam")
        self.assertEqual(format_duration_id(48.0), "2 hari")


class TestStateDiffAndRedesignedReports(unittest.TestCase):
    def _sample_readings(self, check_dt: datetime) -> list[StationReading]:
        return [
            StationReading(
                meta=StationMeta("BAS - A07", "1001", "Kalbar", "BAS", "BAS - Bumi Alam Sentosa"),
                last_timestamp_wib=check_dt - timedelta(hours=1),
                last_value_cm=-41.3,
                source_window="7d",
            ),
            StationReading(
                meta=StationMeta("THIP TAY - 28", "1002", "Riau", "THIP", "THIP - Tabung Haji"),
                last_timestamp_wib=check_dt - timedelta(hours=6),
                last_value_cm=-44.8,
                source_window="7d",
            ),
            StationReading(
                meta=StationMeta("THIP EBO - 75-11", "1003", "Riau", "THIP", "THIP - Tabung Haji"),
                last_timestamp_wib=check_dt - timedelta(days=10),
                last_value_cm=-36.6,
                source_window="all_time",
            ),
            StationReading(
                meta=StationMeta("PLDK - D28", "1004", "Kalbar", "PLD", "PLD - Putra Lirik Domas"),
                last_timestamp_wib=None,
                last_value_cm=None,
                source_window="never",
            ),
        ]

    def test_daily_state_diff_and_legacy_offline_migration(self) -> None:
        check_dt = datetime(2026, 12, 12, 7, 0, tzinfo=WIB)
        with tempfile.TemporaryDirectory() as tmpdir:
            state_file = Path(tmpdir) / "last_run_state.json"
            rows_day1 = build_report_rows(
                check_dt - timedelta(days=1), self._sample_readings(check_dt - timedelta(days=1))
            )
            apply_daily_diff(rows_day1, state_file)
            self.assertTrue(all(r.change_label == "Data pertama" for r in rows_day1))
            save_current_state(rows_day1, check_dt - timedelta(days=1), state_file)

            # Simulate legacy "Offline" status in state file to ensure seamless migration
            raw = json.loads(state_file.read_text(encoding="utf-8"))
            raw["stations"]["THIP EBO - 75-11"]["status"] = "Offline"
            state_file.write_text(json.dumps(raw), encoding="utf-8")

            day2_readings = [
                StationReading(
                    meta=StationMeta("BAS - A07", "1001", "Kalbar", "BAS", "BAS"),
                    last_timestamp_wib=check_dt - timedelta(hours=30),
                    last_value_cm=-41.3,
                    source_window="7d",
                ),
                StationReading(
                    meta=StationMeta("THIP TAY - 28", "1002", "Riau", "THIP", "THIP"),
                    last_timestamp_wib=check_dt - timedelta(hours=1),
                    last_value_cm=-44.8,
                    source_window="7d",
                ),
                StationReading(
                    meta=StationMeta("THIP EBO - 75-11", "1003", "Riau", "THIP", "THIP"),
                    last_timestamp_wib=check_dt - timedelta(days=11),
                    last_value_cm=-36.6,
                    source_window="all_time",
                ),
                StationReading(
                    meta=StationMeta("SUMK - F37", "1005", "Kalbar", "SUM", "SUM"),
                    last_timestamp_wib=check_dt - timedelta(hours=1),
                    last_value_cm=-13.4,
                    source_window="7d",
                ),
            ]
            rows_day2 = build_report_rows(check_dt, day2_readings)
            highlights = apply_daily_diff(rows_day2, state_file)
            by_name = {r.station_name: r.change_label for r in rows_day2}
            self.assertEqual(by_name["BAS - A07"], "Baru tidak kirim")
            self.assertEqual(by_name["THIP TAY - 28"], "Kembali aktif")
            self.assertEqual(by_name["THIP EBO - 75-11"], "Masih tidak kirim")
            self.assertEqual(by_name["SUMK - F37"], "Alat baru")
            self.assertEqual(len(highlights["newly_offline"]), 1)
            self.assertEqual(len(highlights["recovered"]), 1)

    def test_subjects_for_all_states_and_windows_safety(self) -> None:
        check_dt = datetime(2026, 12, 12, 7, 0, tzinfo=WIB)
        # 0 problems
        healthy_rows = build_report_rows(
            check_dt,
            [
                StationReading(
                    meta=StationMeta("BAS - A07", "1001", "Kalbar", "BAS", "BAS"),
                    last_timestamp_wib=check_dt - timedelta(hours=1),
                    last_value_cm=-41.3,
                    source_window="7d",
                )
            ],
        )
        self.assertEqual(
            build_report_subject(check_dt, healthy_rows),
            "Semua 1 alat TMAT aktif (12 Desember 2026)",
        )

        # 2 offline only -> names included in subject
        two_off = build_report_rows(
            check_dt,
            [
                StationReading(
                    meta=StationMeta("THIP EBO - 75-11", "1003", "Riau", "THIP", "THIP"),
                    last_timestamp_wib=check_dt - timedelta(days=4),
                    last_value_cm=-36.6,
                    source_window="7d",
                ),
                StationReading(
                    meta=StationMeta("THIP BEL - 49-33", "1004", "Riau", "THIP", "THIP"),
                    last_timestamp_wib=check_dt - timedelta(days=2),
                    last_value_cm=-44.9,
                    source_window="7d",
                ),
            ],
        )
        self.assertEqual(
            build_report_subject(check_dt, two_off),
            "2 alat TMAT tidak kirim: THIP EBO 75-11, THIP BEL 49-33 (12 Desember 2026)",
        )

        # >3 problems -> counts summary
        many_prob = build_report_rows(
            check_dt,
            [
                StationReading(
                    meta=StationMeta(f"THIP EBO - 7{i}", f"200{i}", "Riau", "THIP", "THIP"),
                    last_timestamp_wib=check_dt - timedelta(days=3),
                    last_value_cm=-30.0,
                    source_window="7d",
                )
                for i in range(4)
            ],
        )
        self.assertEqual(
            build_report_subject(check_dt, many_prob),
            "4 alat TMAT perlu dicek: 4 tidak kirim (12 Desember 2026)",
        )

        err_subj = build_error_subject(check_dt)
        self.assertEqual(err_subj, "Data TMAT Netra360 gagal diambil (12 Desember 2026)")
        for bad_char in ('"', "%", "&", "|", "<", ">", "\u2014"):
            self.assertNotIn(bad_char, err_subj)
        self.assertEqual(
            sanitize_windows_subject('Test "50%" — & <ok>'), "Test '50 persen' - - -ok-"
        )

    def test_redesigned_html_priority_top_links_eyd_and_excel(self) -> None:
        check_dt = datetime(2026, 12, 12, 7, 0, tzinfo=WIB)
        rows = build_report_rows(check_dt, self._sample_readings(check_dt))
        highlights = {"newly_offline": [rows[0]], "newly_late": [], "recovered": []}

        html_body = build_email_html(
            check_time_wib=check_dt,
            rows=rows,
            highlights=highlights,
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
            active_max_hours=3.0,
            late_max_hours=24.0,
            base_url="https://datalab.netra360.id",
            org_id="19",
        )
        self.assertNotIn("\u2014", html_body)
        self.assertIn("Pantauan TMAT pagi", html_body)
        self.assertIn("12 Desember 2026 pukul 07.00 WIB", html_body)
        self.assertIn("Cek baterai dan sinyal", html_body)
        self.assertIn("tmat-single-view?orgId=19&amp;var-station=1003", html_body)
        self.assertIn("-36,6 cm", html_body)
        self.assertIn("(&gt;7 hari)", html_body)
        self.assertIn("mso-hide:all", html_body)
        self.assertNotIn("overflow:hidden;\">\n      <header", html_body)
        self.assertIn(".btn-late:active", html_body)

        # Verify concise delta labels without repeating status word
        rows_delta = build_report_rows(check_dt, self._sample_readings(check_dt))
        for r in rows_delta:
            if r.station_name == "THIP EBO - 75-11":
                r.change_label = "Masih tidak kirim"
            elif r.station_name == "THIP TAY - 28":
                r.change_label = "Baru terlambat"
        delta_html = build_email_html(
            check_time_wib=datetime(2026, 12, 12, 17, 15, tzinfo=WIB),
            rows=rows_delta,
            highlights={"newly_offline": [], "newly_late": [], "recovered": []},
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
            active_max_hours=3.0,
            late_max_hours=24.0,
        )
        self.assertIn("Pantauan TMAT sore", delta_html)
        self.assertIn("Sejak kemarin", delta_html)
        self.assertIn("Baru hari ini", delta_html)
        self.assertNotIn("Masih tidak kirim", delta_html)

        # Verify problem section appears BEFORE PT summary and full table
        pos_problem = html_body.index("3 alat perlu dicek")
        pos_pt = html_body.index("Ringkasan per PT")
        pos_all = html_body.index("Semua alat terpantau")
        self.assertLess(pos_problem, pos_pt)
        self.assertLess(pos_pt, pos_all)

        # Verify healthy empty state
        healthy_only = [r for r in rows if r.status == STATUS_ACTIVE]
        healthy_html = build_email_html(
            check_time_wib=check_dt,
            rows=healthy_only,
            highlights={"newly_offline": [], "newly_late": [], "recovered": []},
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
            active_max_hours=3.0,
            late_max_hours=24.0,
        )
        self.assertNotIn("\u2014", healthy_html)
        self.assertIn("Semua 1 alat mengirim data", healthy_html)
        self.assertIn("Tidak ada alat yang perlu dicek hari ini.", healthy_html)

        with tempfile.TemporaryDirectory() as tmpdir:
            xlsx_path = Path(tmpdir) / "Laporan_TMAT_2026-12-12.xlsx"
            build_excel_report(xlsx_path, rows)
            wb = load_workbook(xlsx_path)
            self.assertEqual(
                wb.sheetnames,
                ["Alat Bermasalah", "Semua Alat", "Rekap per PT", "Ketersediaan 7 Hari"],
            )
            self.assertEqual(wb["Alat Bermasalah"].max_row, 4)
            self.assertEqual(wb["Semua Alat"].max_row, 5)
            self.assertEqual(wb["Rekap per PT"].max_row, 4)
            self.assertEqual(wb["Rekap per PT"].max_column, 8)
            self.assertEqual(wb["Ketersediaan 7 Hari"].max_row, 5)
            self.assertEqual(wb["Ketersediaan 7 Hari"].max_column, 17)
            self.assertEqual(wb["Alat Bermasalah"].cell(row=2, column=7).value, "Tidak kirim")
        self.assertIn("% 7 hari", html_body)
        self.assertIn("Ketersediaan 7 Hari", html_body)

    def test_retry_failure_and_error_report(self) -> None:
        client = NetraClient(
            base_url="https://invalid.local",
            org_id="19",
            dashboard_uid="tmat-kpn-multi",
            username="u",
            password="p",
            max_retries=3,
            retry_backoff=(0, 0, 0),
        )
        attempts = {"count": 0}

        def failing_login():
            attempts["count"] += 1
            raise ConnectionError("Simulated timeout")

        with patch.object(client, "_create_authenticated_session", side_effect=failing_login):
            with self.assertRaises(RuntimeError):
                client.fetch_all_stations()
        self.assertEqual(attempts["count"], 3)

        err_html = build_error_html(
            datetime(2026, 12, 12, 7, 0, tzinfo=WIB),
            "Simulated timeout",
            "https://datalab.netra360.id",
            3,
            schedule_time_label="06.15 WIB",
        )
        self.assertIn("Simulated timeout", err_html)
        self.assertIn("pukul 06.15 WIB", err_html)
        self.assertIn("Pertama,", err_html)
        self.assertIn("Kedua,", err_html)
        self.assertIn("Ketiga,", err_html)
        self.assertNotIn("\u2014", err_html)

    def test_smtp_sender_display_name_attachment_and_retry(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            xlsx = Path(tmpdir) / "sample.xlsx"
            xlsx.write_bytes(b"PK\x03\x04dummy")
            attempts = {"count": 0}
            sent_calls: list[tuple] = []

            class FakeSMTP:
                def __init__(self, host, port, timeout=30):
                    self.host = host
                    self.port = port

                def __enter__(self):
                    return self

                def __exit__(self, exc_type, exc, tb):
                    return False

                def starttls(self):
                    pass

                def login(self, user, password):
                    attempts["count"] += 1
                    if attempts["count"] == 1:
                        raise ConnectionError("Transient SMTP error")

                def send_message(self, msg, from_addr=None, to_addrs=None):
                    sent_calls.append((msg, from_addr, to_addrs))

            with patch("src.smtp_sender.smtplib.SMTP", FakeSMTP):
                send_via_smtp(
                    host="smtp.gmail.com",
                    port=587,
                    user="peta.indonesia.off@gmail.com",
                    password="app-password",
                    sender="Pantauan TMAT Netra360 <peta.indonesia.off@gmail.com>",
                    to_addrs=["a@example.com"],
                    cc_addrs=["b@example.com"],
                    subject="Tes SMTP",
                    html_body="<p>Halo</p>",
                    attachment_path=xlsx,
                    plain_body="Halo plain",
                    max_retries=2,
                    retry_delay=0,
                )

            self.assertEqual(attempts["count"], 2)
            self.assertEqual(len(sent_calls), 1)
            msg, envelope_from, recipients = sent_calls[0]
            self.assertEqual(envelope_from, "peta.indonesia.off@gmail.com")
            self.assertEqual(msg["From"], "Pantauan TMAT Netra360 <peta.indonesia.off@gmail.com>")
            self.assertEqual(recipients, ["a@example.com", "b@example.com"])
            attachments = list(msg.iter_attachments())
            self.assertEqual(len(attachments), 1)
            self.assertEqual(attachments[0].get_filename(), "sample.xlsx")

        with tempfile.TemporaryDirectory() as tmpdir:
            with patch.object(tmat_report, "PROJECT_ROOT", Path(tmpdir)), patch.object(
                NetraClient, "fetch_all_stations", side_effect=RuntimeError("API down")
            ):
                summary = tmat_report.run_report(no_save_state=True, to_override="test@example.com")
                self.assertEqual(summary["status"], "error")
                self.assertIsNone(summary["xlsx_path"])
                self.assertTrue(Path(summary["html_path"]).exists())
                self.assertTrue(Path(summary["summary_path"]).exists())

    def test_skip_if_sent_today_guard(self) -> None:
        today_wib = datetime(2026, 12, 12, 6, 43, tzinfo=WIB)
        yesterday_wib = datetime(2026, 12, 11, 6, 17, tzinfo=WIB)
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            state_file = root / "state" / "last_run_state.json"
            self.assertFalse(was_sent_today(state_file, today_wib))

            rows = build_report_rows(yesterday_wib, self._sample_readings(yesterday_wib))
            save_current_state(rows, yesterday_wib, state_file)
            self.assertFalse(was_sent_today(state_file, today_wib))

            rows_today = build_report_rows(today_wib, self._sample_readings(today_wib))
            save_current_state(rows_today, today_wib, state_file)
            self.assertTrue(was_sent_today(state_file, today_wib))

            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch("tmat_report.datetime") as mock_dt,
                patch.object(NetraClient, "fetch_all_stations") as mock_fetch,
                patch("tmat_report.send_via_smtp") as mock_smtp,
            ):
                mock_dt.now.return_value = today_wib
                summary = tmat_report.run_report(
                    force_smtp=True,
                    to_override="test@example.com",
                    skip_if_sent_today=True,
                )
            self.assertEqual(summary["status"], "skipped")
            self.assertFalse(summary["email_sent_via_smtp"])
            mock_fetch.assert_not_called()
            mock_smtp.assert_not_called()

    def test_skip_email_flag_skips_smtp_and_keeps_state(self) -> None:
        check_dt = datetime(2026, 12, 13, 6, 15, tzinfo=WIB)
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch("tmat_report.send_via_smtp") as mock_smtp,
            ):
                summary = tmat_report.run_report(
                    no_save_state=True,
                    force_smtp=True,
                    to_override="test@example.com",
                    skip_email=True,
                )
            self.assertEqual(summary["status"], "ok")
            self.assertFalse(summary["email_sent_via_smtp"])
            mock_smtp.assert_not_called()

    def test_telegram_summary_and_per_pt_messages_plain_indonesian(self) -> None:
        check_dt = datetime(2026, 12, 14, 6, 15, tzinfo=WIB)
        readings = self._sample_readings(check_dt)
        rows = build_report_rows(check_dt, readings)
        bas_row = next(r for r in rows if r.pt == "BAS")
        highlights = {
            "newly_offline": [],
            "newly_late": [],
            "recovered": [bas_row],
        }
        dashboard_url = "https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19"

        summary_msg = build_telegram_summary_message(
            check_dt, rows, highlights, dashboard_url=dashboard_url, active_max_hours=3.0
        )
        self.assertIn("Ringkasan TMAT semua PT", summary_msg)
        self.assertIn("14 Desember 2026 pukul 06.15 WIB", summary_msg)
        self.assertIn("Perlu dicek (2 PT):", summary_msg)
        self.assertIn("THIP (Riau): 1 tidak kirim, 1 terlambat", summary_msg)
        self.assertIn("PLD (Kalbar): 1 tidak kirim", summary_msg)
        self.assertIn("Kembali aktif: BAS A07.", summary_msg)
        self.assertNotIn("\u2014", summary_msg)

        summary_html = format_telegram_summary_html(summary_msg)
        self.assertIn("<b>Ringkasan TMAT semua PT</b>", summary_html)

        thip_ebo = next(r for r in rows if r.station_name == "THIP EBO - 75-11")
        thip_ebo.change_label = "Masih tidak kirim"

        pt_msgs = build_telegram_pt_messages(check_dt, rows, highlights)
        self.assertEqual([item["pt"] for item in pt_msgs], ["THIP", "PLD"])

        thip_msg = pt_msgs[0]["text"]
        self.assertIn("*Pantauan TMAT PT THIP*", thip_msg)
        self.assertIn("*2 alat perlu dicek (1 tidak kirim, 1 terlambat).*", thip_msg)
        self.assertIn("*EBO Blok 75-11*", thip_msg)
        self.assertIn("(_sejak kemarin_)", thip_msg)
        self.assertIn("*TAY Blok 28*", thip_msg)
        self.assertIn("Data terakhir: 4/12/26 06.15 WIB (TMAT -36,6 cm)", thip_msg)
        self.assertIn("Total PT THIP: 0 dari 2 alat aktif.", thip_msg)
        self.assertNotIn("var-station=", thip_msg)
        self.assertNotIn("PLD", thip_msg)
        self.assertNotIn("BAS", thip_msg)
        self.assertNotIn("\u2014", thip_msg)

        copy_box_html = format_telegram_copy_box_html("THIP", thip_msg + " <uji & cek>")
        self.assertIn("<b>PT THIP</b> (ketuk Salin lalu tempel ke WhatsApp)", copy_box_html)
        self.assertIn('<pre><code class="language-WhatsApp">', copy_box_html)
        self.assertIn("&lt;uji &amp; cek&gt;", copy_box_html)
        self.assertIn("*Pantauan TMAT PT THIP*", copy_box_html)

        pld_msg = pt_msgs[1]["text"]
        self.assertIn("*Pantauan TMAT PT PLD*", pld_msg)
        self.assertIn("*1 alat tidak kirim.*", pld_msg)
        self.assertIn("*PLDK Blok D28*", pld_msg)
        self.assertIn("Belum pernah kirim data", pld_msg)
        self.assertIn("Data terakhir: belum ada", pld_msg)
        self.assertNotIn("THIP", pld_msg)
        self.assertNotIn("\u2014", pld_msg)

        # All healthy summary
        healthy_rows = [bas_row]
        healthy_summary = build_telegram_summary_message(
            check_dt, healthy_rows, {"recovered": []}, dashboard_url=dashboard_url
        )
        self.assertIn("Semua 1 alat aktif mengirim data.", healthy_summary)
        self.assertNotIn("\u2014", healthy_summary)

    def test_telegram_filter_pt_safe_and_unknown(self) -> None:
        check_dt = datetime(2026, 12, 14, 10, 15, tzinfo=WIB)
        rows = build_report_rows(check_dt, self._sample_readings(check_dt))
        bas_msgs = build_telegram_pt_messages(
            check_dt,
            rows,
            {"recovered": []},
            filter_pt="bas",
        )
        self.assertEqual(len(bas_msgs), 1)
        self.assertEqual(bas_msgs[0]["pt"], "BAS")
        self.assertIn("*Pantauan TMAT PT BAS*", bas_msgs[0]["text"])
        self.assertIn("*Semua 1 alat aktif mengirim data.*", bas_msgs[0]["text"])
        self.assertIn("saat ini", bas_msgs[0]["text"])
        self.assertNotIn("var-station=", bas_msgs[0]["text"])
        self.assertNotIn("\u2014", bas_msgs[0]["text"])

        unknown_msg = build_telegram_unknown_pt_message(
            check_dt, "XYZ", ["BAS", "PLD", "THIP"]
        )
        self.assertIn('Kode PT "XYZ" belum ditemukan', unknown_msg)
        self.assertIn("BAS, PLD, THIP", unknown_msg)
        self.assertIn("/menu", unknown_msg)
        self.assertNotIn("\u2014", unknown_msg)

    def test_telegram_message_truncation_under_4096_and_caption_under_1024(self) -> None:
        check_dt = datetime(2026, 12, 14, 6, 15, tzinfo=WIB)
        many_readings = [
            StationReading(
                meta=StationMeta(
                    f"THIP NAS - {i:02d}-01",
                    f"867573071900{i:03d}",
                    "Riau",
                    "THIP",
                    "THIP",
                ),
                last_timestamp_wib=check_dt - timedelta(days=3, hours=i),
                last_value_cm=-30.0 - i,
                source_window="7d",
            )
            for i in range(1, 46)
        ]
        rows = build_report_rows(check_dt, many_readings)
        msg = build_telegram_pt_message(check_dt, "THIP", rows, [])
        self.assertLessEqual(len(msg), TELEGRAM_PT_COPY_BOX_MAX_LEN)
        self.assertLessEqual(
            len(format_telegram_copy_box_html("THIP", msg)), TELEGRAM_MAX_MESSAGE_LEN
        )
        self.assertIn("alat lainnya. Lihat rincian lengkap pada file Excel terlampir.", msg)
        self.assertIn("Total PT THIP: 0 dari 45 alat aktif.", msg)
        self.assertNotIn("\u2014", msg)

        caption = build_telegram_document_caption(check_dt, rows)
        self.assertLessEqual(len(caption), TELEGRAM_MAX_CAPTION_LEN)
        self.assertIn("Lampiran data TMAT 14 Desember 2026", caption)
        self.assertNotIn("\u2014", caption)

    def test_telegram_error_message_trauma_informed(self) -> None:
        check_dt = datetime(2026, 12, 14, 6, 15, tzinfo=WIB)
        err_msg = build_telegram_error_message(
            check_time_wib=check_dt,
            error_message="Timeout dari server Netra360 \u2014 coba lagi",
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
            max_retries=3,
            schedule_time_label="06.15 WIB",
        )
        self.assertIn("Pertama,", err_msg)
        self.assertIn("Kedua,", err_msg)
        self.assertIn("Ketiga,", err_msg)
        self.assertIn("06.15 WIB", err_msg)
        self.assertNotIn("\u2014", err_msg)

    def test_telegram_sender_retry_multi_chat_and_token_redaction(self) -> None:
        secret_token = "123456:ABCdefSecretTokenXYZ"

        class FakeResponse:
            def __init__(self, status_code: int, payload: dict):
                self.status_code = status_code
                self._payload = payload
                self.text = json.dumps(payload)

            def json(self) -> dict:
                return self._payload

        calls: list[dict] = []

        def fake_post(url, json=None, data=None, files=None, timeout=30):
            file_bytes_len = len(files["document"][1]) if files else None
            calls.append(
                {
                    "url": url,
                    "json": json,
                    "data": data,
                    "file_bytes_len": file_bytes_len,
                }
            )
            if len(calls) == 1:
                return FakeResponse(500, {"ok": False, "description": "Internal error"})
            return FakeResponse(200, {"ok": True, "result": {"message_id": len(calls)}})

        with patch("src.telegram_sender.requests.post", side_effect=fake_post):
            sent_count = send_telegram_messages(
                bot_token=secret_token,
                chat_ids=["111", "222"],
                messages=["Pesan uji 1"],
                delay_between_messages=0,
                max_retries=2,
                retry_delay=0,
            )
        self.assertEqual(sent_count, 2)
        self.assertEqual(len(calls), 3)
        self.assertNotIn("parse_mode", calls[1]["json"])
        self.assertTrue(calls[1]["json"]["disable_web_page_preview"])

        calls.clear()
        with patch("src.telegram_sender.requests.post", side_effect=fake_post):
            html_count = send_telegram_messages(
                bot_token=secret_token,
                chat_ids=["111"],
                messages=[{"text": "<b>Judul</b>", "parse_mode": "HTML"}],
                delay_between_messages=0,
                max_retries=2,
                retry_delay=0,
            )
        self.assertEqual(html_count, 1)
        self.assertEqual(calls[1]["json"]["parse_mode"], "HTML")

        # sendDocument retry keeps file bytes intact
        calls.clear()
        with tempfile.TemporaryDirectory() as tmpdir:
            xlsx = Path(tmpdir) / "Laporan_TMAT_2026-12-14.xlsx"
            xlsx.write_bytes(b"PK\x03\x04excel-bytes")
            with patch("src.telegram_sender.requests.post", side_effect=fake_post):
                doc_count = send_telegram_document(
                    bot_token=secret_token,
                    chat_ids=["111"],
                    file_path=xlsx,
                    caption="Lampiran uji",
                    max_retries=2,
                    retry_delay=0,
                )
        self.assertEqual(doc_count, 1)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["file_bytes_len"], calls[1]["file_bytes_len"])
        self.assertGreater(calls[1]["file_bytes_len"], 0)

        # Token must be redacted if an error occurs on 401
        def fake_post_401(url, json=None, data=None, files=None, timeout=30):
            return FakeResponse(401, {"ok": False, "description": f"Bad token {secret_token}"})

        with patch("src.telegram_sender.requests.post", side_effect=fake_post_401):
            with self.assertRaises(RuntimeError) as ctx:
                send_telegram_messages(
                    bot_token=secret_token,
                    chat_ids=["111"],
                    messages=["Tes"],
                    delay_between_messages=0,
                    max_retries=2,
                    retry_delay=0,
                )
        self.assertNotIn(secret_token, str(ctx.exception))
        self.assertIn("***", str(ctx.exception))

    def test_run_report_telegram_filter_pt_and_independent_delivery(self) -> None:
        check_dt = datetime(2026, 12, 14, 10, 15, tzinfo=WIB)
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {"TELEGRAM_BOT_TOKEN": "tok-test", "TELEGRAM_CHAT_ID": "99999"},
                    clear=False,
                ),
                patch("tmat_report.send_via_smtp") as mock_smtp,
                patch("tmat_report.send_telegram_messages", return_value=1) as mock_tg_msg,
                patch("tmat_report.send_telegram_document", return_value=1) as mock_tg_doc,
            ):
                summary = tmat_report.run_report(
                    no_save_state=True,
                    force_smtp=True,
                    to_override="test@example.com",
                    skip_email=True,
                    send_telegram=True,
                    filter_pt="THIP",
                    send_telegram_excel=False,
                )
            self.assertEqual(summary["status"], "ok")
            self.assertFalse(summary["email_sent_via_smtp"])
            self.assertTrue(summary["telegram_sent"])
            self.assertEqual(summary["telegram_messages_sent"], 1)
            self.assertFalse(summary["telegram_document_sent"])
            self.assertEqual(summary["filter_pt"], "THIP")
            mock_smtp.assert_not_called()
            mock_tg_doc.assert_not_called()
            sent_payloads = mock_tg_msg.call_args.kwargs["messages"]
            self.assertEqual(len(sent_payloads), 1)
            self.assertEqual(sent_payloads[0]["parse_mode"], "HTML")
            self.assertIn('<pre><code class="language-WhatsApp">', sent_payloads[0]["text"])
            self.assertIn("*Pantauan TMAT PT THIP*", sent_payloads[0]["text"])
            self.assertFalse((root / "state" / "last_run_state.json").exists())

        # Independent delivery: SMTP failure still attempts Telegram and writes summary.json
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {"TELEGRAM_BOT_TOKEN": "tok-test", "TELEGRAM_CHAT_ID": "99999"},
                    clear=False,
                ),
                patch("tmat_report.send_via_smtp", side_effect=RuntimeError("SMTP down")),
                patch("tmat_report.send_telegram_messages", return_value=3) as mock_tg_msg,
                patch("tmat_report.send_telegram_document", return_value=1) as mock_tg_doc,
            ):
                with self.assertRaises(RuntimeError):
                    tmat_report.run_report(
                        force_smtp=True,
                        to_override="test@example.com",
                        send_telegram=True,
                    )
            mock_tg_msg.assert_called_once()
            mock_tg_doc.assert_called_once()
            saved_summary = json.loads(
                (root / "reports" / "2026-12-14" / "summary.json").read_text(encoding="utf-8")
            )
            self.assertEqual(saved_summary["email_error"], "SMTP down")
            self.assertTrue(saved_summary["telegram_sent"])
            self.assertTrue(saved_summary["telegram_document_sent"])

        # Missing Telegram token skips gracefully so daily email succeeds
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {"TELEGRAM_BOT_TOKEN": "", "TELEGRAM_CHAT_ID": ""},
                    clear=False,
                ),
                patch("tmat_report.send_via_smtp") as mock_smtp,
            ):
                summary = tmat_report.run_report(
                    force_smtp=True,
                    to_override="test@example.com",
                    send_telegram=True,
                )
            self.assertTrue(summary["email_sent_via_smtp"])
            self.assertFalse(summary["telegram_sent"])
            self.assertIsNone(summary["telegram_error"])
            mock_smtp.assert_called_once()

    def test_database_snapshot_payload_includes_all_pts_and_no_em_dash(self) -> None:
        check_dt = datetime(2026, 12, 14, 6, 15, tzinfo=WIB)
        rows = build_report_rows(check_dt, self._sample_readings(check_dt))
        payload = build_database_snapshot_payload(
            check_time_wib=check_dt,
            rows=rows,
            highlights={"newly_offline": [], "newly_late": [], "recovered": []},
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
            trigger_source="workflow_dispatch",
        )
        self.assertEqual(payload["checked_at_label"], "14 Desember 2026 pukul 06.15 WIB")
        self.assertEqual(payload["counts"]["total"], 4)
        self.assertEqual(len(payload["stations"]), 4)
        pts = {item["pt"]: item for item in payload["pt_messages"]}
        # Includes both problem PTs (THIP, PLD) and healthy PT (BAS)
        self.assertEqual(set(pts.keys()), {"THIP", "PLD", "BAS"})
        self.assertIn("*Semua 1 alat aktif mengirim data.*", pts["BAS"]["message_text"])
        self.assertNotIn("<pre>", pts["BAS"]["message_text"])
        self.assertNotIn("var-station=", pts["BAS"]["message_text"])
        serialized = json.dumps(payload, ensure_ascii=False)
        self.assertNotIn("\u2014", serialized)

    def test_sheets_client_retry_and_secret_redaction(self) -> None:
        secret = "super-secret-ingest-key"

        class FakeResponse:
            def __init__(self, status_code: int, body: dict | str):
                self.status_code = status_code
                self._body = body
                self.text = json.dumps(body) if isinstance(body, dict) else body

            def json(self):
                if isinstance(self._body, str):
                    raise ValueError("not json")
                return self._body

        calls: list[dict] = []

        def fake_post(url, json=None, timeout=30, allow_redirects=True):
            calls.append({"url": url, "json": json, "allow_redirects": allow_redirects})
            if len(calls) == 1:
                return FakeResponse(503, "Temporary Google error")
            return FakeResponse(200, {"ok": True, "saved_stations": 57, "saved_pts": 10})

        with patch("src.sheets_client.requests.post", side_effect=fake_post):
            res = push_snapshot_to_sheets(
                web_app_url="https://script.google.com/macros/s/abc/exec",
                ingest_secret=secret,
                payload={"checked_at_wib": "2026-12-14T06:15:00+07:00"},
                max_retries=2,
                retry_delay=0,
            )
        self.assertTrue(res["ok"])
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[1]["json"]["action"], "ingest_tmat")
        self.assertEqual(calls[1]["json"]["secret"], secret)
        self.assertTrue(calls[1]["allow_redirects"])

        def fake_unauthorized(url, json=None, timeout=30, allow_redirects=True):
            return FakeResponse(200, {"ok": False, "error": f"Unauthorized for {secret}"})

        with patch("src.sheets_client.requests.post", side_effect=fake_unauthorized):
            with self.assertRaises(RuntimeError) as ctx:
                push_snapshot_to_sheets(
                    web_app_url="https://script.google.com/macros/s/abc/exec",
                    ingest_secret=secret,
                    payload={},
                    max_retries=2,
                    retry_delay=0,
                )
        self.assertNotIn(secret, str(ctx.exception))
        self.assertIn("***", str(ctx.exception))

    def test_run_report_push_sheets_success_skip_and_partial_failure(self) -> None:
        check_dt = datetime(2026, 12, 14, 6, 15, tzinfo=WIB)

        # 1. Success path writes db_snapshot.json and sets sheets_synced=True
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {
                        "GAS_WEB_APP_URL": "https://script.google.com/macros/s/abc/exec",
                        "GAS_INGEST_SECRET": "sec-123",
                    },
                    clear=False,
                ),
                patch("tmat_report.send_via_smtp"),
                patch(
                    "tmat_report.push_snapshot_to_sheets",
                    return_value={"ok": True, "saved_stations": 4, "saved_pts": 3},
                ) as mock_push,
            ):
                summary = tmat_report.run_report(
                    force_smtp=True,
                    to_override="test@example.com",
                    push_sheets=True,
                )
            self.assertTrue(summary["sheets_synced"])
            self.assertIsNone(summary["sheets_error"])
            self.assertTrue(Path(summary["db_snapshot_path"]).is_file())
            mock_push.assert_called_once()

        # 2. Missing Sheets env skips gracefully so email still succeeds
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {"GAS_WEB_APP_URL": "", "GAS_INGEST_SECRET": ""},
                    clear=False,
                ),
                patch("tmat_report.send_via_smtp") as mock_smtp,
            ):
                summary = tmat_report.run_report(
                    force_smtp=True,
                    to_override="test@example.com",
                    push_sheets=True,
                )
            self.assertTrue(summary["email_sent_via_smtp"])
            self.assertFalse(summary["sheets_synced"])
            self.assertIsNone(summary["sheets_error"])
            mock_smtp.assert_called_once()

        # 3. Sheets failure does not block Email or Telegram, writes sheets_error, then raises
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {
                        "TELEGRAM_BOT_TOKEN": "tok-test",
                        "TELEGRAM_CHAT_ID": "99999",
                        "GAS_WEB_APP_URL": "https://script.google.com/macros/s/abc/exec",
                        "GAS_INGEST_SECRET": "sec-secret-val",
                    },
                    clear=False,
                ),
                patch("tmat_report.send_via_smtp") as mock_smtp,
                patch("tmat_report.send_telegram_messages", return_value=3) as mock_tg,
                patch("tmat_report.send_telegram_document", return_value=1),
                patch(
                    "tmat_report.push_snapshot_to_sheets",
                    side_effect=RuntimeError("Sheets down sec-secret-val"),
                ),
            ):
                with self.assertRaises(RuntimeError):
                    tmat_report.run_report(
                        force_smtp=True,
                        to_override="test@example.com",
                        send_telegram=True,
                        push_sheets=True,
                    )
            mock_smtp.assert_called_once()
            mock_tg.assert_called_once()
            saved = json.loads(
                (root / "reports" / "2026-12-14" / "summary.json").read_text(encoding="utf-8")
            )
            self.assertTrue(saved["email_sent_via_smtp"])
            self.assertTrue(saved["telegram_sent"])
            self.assertFalse(saved["sheets_synced"])
            self.assertNotIn("sec-secret-val", saved["sheets_error"])
            self.assertIn("***", saved["sheets_error"])

    def test_telegram_progress_bar_edit_and_chat_action(self) -> None:
        t20 = build_telegram_progress_text(20, "Tahap 1 dari 5: Menjalankan server GitHub Actions...")
        self.assertIn("[██░░░░░░░░] 20%", t20)
        self.assertNotIn("\u2014", t20)

        t65 = build_telegram_progress_text(65, "Tahap 3 dari 5: Menyusun laporan...")
        self.assertIn("[██████░░░░] 65%", t65)

        t100 = build_telegram_progress_text(
            100,
            "Data terbaru sudah tersimpan.",
            title="Pembaruan data TMAT selesai",
        )
        self.assertIn("Pembaruan data TMAT selesai", t100)
        self.assertIn("[██████████] 100%", t100)

        t_fail = build_telegram_progress_text(
            40,
            "Server gagal.",
            title="Pembaruan data TMAT belum berhasil",
            status_line="Berhenti di tahap 2 dari 5",
        )
        self.assertIn("[████░░░░░░] Berhenti di tahap 2 dari 5", t_fail)

        class FakeResp:
            def __init__(self, status_code: int, body: dict):
                self.status_code = status_code
                self._body = body
                self.text = json.dumps(body)
                self.headers = {"content-type": "application/json"}

            def json(self):
                return self._body

        with patch("src.telegram_sender.requests.post", return_value=FakeResp(200, {"ok": True})):
            self.assertTrue(
                edit_telegram_message("tok-prog", "999", 42, "Tes progres")
            )
            self.assertTrue(send_telegram_chat_action("tok-prog", "999", "typing"))

        with patch(
            "src.telegram_sender.requests.post",
            side_effect=ConnectionError("Network down tok-prog"),
        ):
            self.assertFalse(
                edit_telegram_message("tok-prog", "999", 42, "Tes progres")
            )
            self.assertFalse(send_telegram_chat_action("tok-prog", "999", "typing"))

        # Success flow with progress_target calls 40%, 65%, 85%, and 100%
        check_dt = datetime(2026, 12, 14, 14, 50, tzinfo=WIB)
        edit_calls: list[dict] = []

        def fake_edit(bot_token, chat_id, message_id, text, **kwargs):
            edit_calls.append({"chat_id": chat_id, "message_id": message_id, "text": text, "kwargs": kwargs})
            return True

        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch.object(
                    NetraClient,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {
                        "TELEGRAM_BOT_TOKEN": "tok-prog",
                        "TELEGRAM_CHAT_ID": "99999",
                        "GAS_WEB_APP_URL": "https://script.google.com/macros/s/abc/exec",
                        "GAS_INGEST_SECRET": "sec-123",
                    },
                    clear=False,
                ),
                patch("tmat_report.edit_telegram_message", side_effect=fake_edit),
                patch("tmat_report.send_telegram_chat_action", return_value=True) as mock_typing,
                patch("tmat_report.send_telegram_messages", return_value=3),
                patch("tmat_report.send_telegram_document", return_value=1),
                patch("tmat_report.push_snapshot_to_sheets", return_value={"ok": True}),
            ):
                tmat_report.run_report(
                    no_save_state=True,
                    force_smtp=True,
                    skip_email=True,
                    send_telegram=True,
                    push_sheets=True,
                    progress_target="99999:42",
                )

        self.assertEqual(len(edit_calls), 4)
        self.assertIn("40%", edit_calls[0]["text"])
        self.assertIn("65%", edit_calls[1]["text"])
        self.assertIn("85%", edit_calls[2]["text"])
        self.assertIn("100%", edit_calls[3]["text"])
        self.assertIsNotNone(edit_calls[3]["kwargs"]["reply_markup"])
        self.assertEqual(mock_typing.call_count, 3)

        # Retry/failure flow reports retry notice and final stop state
        edit_calls.clear()
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            client_obj = NetraClient(
                "https://datalab.netra360.id",
                "19",
                "tmat-kpn-multi",
                "u",
                "p",
                max_retries=2,
                retry_backoff=(0,),
            )
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch("tmat_report.NetraClient", return_value=client_obj),
                patch.object(
                    client_obj,
                    "_create_authenticated_session",
                    side_effect=RuntimeError("Netra timeout"),
                ),
                patch.dict(
                    "os.environ",
                    {"TELEGRAM_BOT_TOKEN": "tok-prog", "TELEGRAM_CHAT_ID": "99999"},
                    clear=False,
                ),
                patch("tmat_report.edit_telegram_message", side_effect=fake_edit),
                patch("tmat_report.send_telegram_chat_action", return_value=True),
                patch("tmat_report.send_telegram_messages", return_value=1),
            ):
                summary = tmat_report.run_report(
                    no_save_state=True,
                    force_smtp=True,
                    skip_email=True,
                    send_telegram=True,
                    progress_target="99999:42",
                )
        self.assertEqual(summary["status"], "error")
        self.assertEqual(len(edit_calls), 3)
        self.assertIn("Mencoba ulang percobaan 2 dari 2", edit_calls[1]["text"])
        self.assertIn("Berhenti di tahap 2 dari 5", edit_calls[2]["text"])
        self.assertIsNotNone(edit_calls[2]["kwargs"]["reply_markup"])

    def test_7d_availability_window_dedup_reports_and_snapshot(self) -> None:
        check_dt = datetime(2026, 12, 14, 16, 50, tzinfo=WIB)
        self.assertEqual(format_int_id(5524), "5.524")
        self.assertEqual(format_period_7d_id(check_dt), "7 sampai 13 Desember 2026")
        self.assertEqual(
            format_period_7d_id(
                check_dt,
                ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
            ),
            "28 November sampai 4 Desember 2026",
        )

        avail_start, avail_end, date_strs = _build_7d_calendar_window(check_dt)
        self.assertEqual(date_strs[0], "2026-12-07")
        self.assertEqual(date_strs[-1], "2026-12-13")

        # Include full 24h for 7 days + duplicate timestamp on Dec 7 00:xx + D-0 point on Dec 14 01:00
        times_ms: list[int] = []
        vals: list[float] = []
        for d_idx in range(7):
            day_dt = avail_start + timedelta(days=d_idx)
            for h in range(24):
                times_ms.append(int((day_dt + timedelta(hours=h)).timestamp() * 1000))
                vals.append(-35.0)
        # Duplicate hour & D-0 point & null point must NOT push daily/weekly count above 24 / 168
        times_ms.append(int((avail_start + timedelta(minutes=15)).timestamp() * 1000))
        vals.append(-35.1)
        times_ms.append(int((avail_end + timedelta(hours=1)).timestamp() * 1000))
        vals.append(-35.2)
        times_ms.append(int((avail_start + timedelta(days=1, hours=2)).timestamp() * 1000))
        vals.append(None)  # type: ignore[arg-type]

        fake_result = {
            "frames": [
                {
                    "schema": {"fields": [{"name": "Time", "type": "time"}, {"name": "p01", "type": "number"}]},
                    "data": {"values": [times_ms, vals]},
                }
            ]
        }
        daily_full = _extract_daily_counts_7d(fake_result, avail_start, avail_end, date_strs)
        self.assertEqual(len(daily_full), 7)
        self.assertTrue(all(cnt == 24 for _, cnt in daily_full))
        self.assertEqual(sum(cnt for _, cnt in daily_full), 168)

        # Build readings with mixed 7d completeness
        daily_thip_low = tuple(zip(date_strs, [6, 0, 0, 0, 0, 0, 0]))
        daily_thip_mid = tuple(zip(date_strs, [24, 24, 24, 10, 13, 0, 0]))
        readings = [
            StationReading(
                meta=StationMeta("BAS - A07", "1001", "Kalbar", "BAS", "BAS"),
                last_timestamp_wib=check_dt - timedelta(hours=1),
                last_value_cm=-41.3,
                source_window="7d",
                daily_counts_7d=daily_full,
                received_hours_7d=168,
                expected_hours_7d=168,
            ),
            StationReading(
                meta=StationMeta("THIP EBO - 75-11", "1002", "Riau", "THIP", "THIP"),
                last_timestamp_wib=check_dt - timedelta(days=7),
                last_value_cm=-36.6,
                source_window="7d",
                daily_counts_7d=daily_thip_low,
                received_hours_7d=6,
                expected_hours_7d=168,
            ),
            StationReading(
                meta=StationMeta("THIP BEL - 49-33", "1003", "Riau", "THIP", "THIP"),
                last_timestamp_wib=check_dt - timedelta(days=2),
                last_value_cm=-43.6,
                source_window="7d",
                daily_counts_7d=daily_thip_mid,
                received_hours_7d=95,
                expected_hours_7d=168,
            ),
            StationReading(
                meta=StationMeta("THIP KEM - 54", "1004", "Riau", "THIP", "THIP"),
                last_timestamp_wib=check_dt - timedelta(hours=1),
                last_value_cm=-20.4,
                source_window="7d",
                daily_counts_7d=daily_full,
                received_hours_7d=168,
                expected_hours_7d=168,
            ),
        ]
        rows = build_report_rows(check_dt, readings)

        summary_7d = build_telegram_availability_summary_message(check_dt, rows)
        self.assertIn("Ringkasan ketersediaan 7 hari semua PT", summary_7d)
        self.assertIn("7 sampai 13 Desember 2026 (target 24 data/hari)", summary_7d)
        self.assertIn("Perlu perhatian (1 PT):", summary_7d)
        self.assertIn("THIP (Riau): 53,4% (2 dari 3 alat belum penuh)", summary_7d)
        self.assertIn("Lengkap 100% (1 PT): BAS.", summary_7d)
        self.assertNotIn("\u2014", summary_7d)

        thip_rows = [r for r in rows if r.pt == "THIP"]
        thip_7d = build_telegram_availability_pt_message(check_dt, "THIP", thip_rows)
        self.assertIn("*Ketersediaan Data 7 Hari PT THIP*", thip_7d)
        self.assertIn("*2 dari 3 alat* belum penuh (1 alat lengkap 100%).", thip_7d)
        self.assertIn("1. *EBO Blok 75-11*", thip_7d)
        self.assertIn("3,6% (6/168 data, _kurang 162 jam_)", thip_7d)
        self.assertIn("Per hari: 7/12:6, 8/12:0, 9/12:0, 10/12:0, 11/12:0, 12/12:0, 13/12:0", thip_7d)
        self.assertIn("2. *BEL Blok 49-33*", thip_7d)
        self.assertLess(thip_7d.index("EBO Blok 75-11"), thip_7d.index("BEL Blok 49-33"))
        self.assertNotIn("KEM Blok 54", thip_7d)
        self.assertNotIn("\u2014", thip_7d)

        bas_rows = [r for r in rows if r.pt == "BAS"]
        bas_7d = build_telegram_availability_pt_message(check_dt, "BAS", bas_rows)
        self.assertIn("*Semua 1 alat lengkap 100%* (168 dari 168 data).", bas_7d)
        self.assertNotIn("\u2014", bas_7d)

        # Verify truncation safety under 3900 chars for many incomplete stations
        many_incomplete = [
            StationReading(
                meta=StationMeta(
                    f"THIP NAS - {i:02d}-01",
                    f"867573071900{i:03d}",
                    "Riau",
                    "THIP",
                    "THIP",
                ),
                last_timestamp_wib=check_dt - timedelta(days=1),
                last_value_cm=-30.0,
                source_window="7d",
                daily_counts_7d=tuple(zip(date_strs, [10, 10, 10, 10, 10, 10, 10])),
                received_hours_7d=70,
                expected_hours_7d=168,
            )
            for i in range(1, 46)
        ]
        many_rows = build_report_rows(check_dt, many_incomplete)
        trunc_7d = build_telegram_availability_pt_message(check_dt, "THIP", many_rows)
        self.assertLessEqual(len(trunc_7d), TELEGRAM_PT_COPY_BOX_MAX_LEN)
        self.assertIn("Sheet Ketersediaan 7 Hari", trunc_7d)
        self.assertNotIn("\u2014", trunc_7d)

        # Verify snapshot payload contains complete availability_7d block and no HTML tags
        snap = build_database_snapshot_payload(
            check_time_wib=check_dt,
            rows=rows,
            highlights={"newly_offline": [], "newly_late": [], "recovered": []},
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
        )
        avail_block = snap["availability_7d"]
        self.assertEqual(avail_block["period_label"], "7 sampai 13 Desember 2026")
        self.assertEqual(avail_block["dates"], date_strs)
        self.assertEqual(len(avail_block["stations"]), 4)
        self.assertEqual({p["pt"] for p in avail_block["pt_messages"]}, {"THIP", "BAS"})
        self.assertNotIn("<pre>", json.dumps(snap, ensure_ascii=False))
        self.assertNotIn("\u2014", json.dumps(snap, ensure_ascii=False))

        # Verify email HTML + 4-sheet Excel output together
        email_html = build_email_html(
            check_time_wib=check_dt,
            rows=rows,
            highlights={"newly_offline": [], "newly_late": [], "recovered": []},
            dashboard_url="https://datalab.netra360.id/d/tmat-kpn-multi/tmat-multi-view?orgId=19",
            active_max_hours=3.0,
            late_max_hours=24.0,
        )
        self.assertIn("% 7 hari", email_html)
        self.assertIn("53,4%", email_html)
        self.assertIn("100%", email_html)
        self.assertNotIn("\u2014", email_html)

        with tempfile.TemporaryDirectory() as tmpdir:
            xlsx = Path(tmpdir) / "avail_test.xlsx"
            build_excel_report(xlsx, rows)
            wb = load_workbook(xlsx)
            ws4 = wb["Ketersediaan 7 Hari"]
            self.assertEqual(ws4.cell(row=1, column=10).value, "% tersedia")
            self.assertEqual(ws4.cell(row=1, column=11).value, "7 Des")
            self.assertEqual(ws4.cell(row=1, column=17).value, "13 Des")
            # Lowest availability (THIP EBO - 75-11: 6/168) sorted first at row 2
            self.assertEqual(ws4.cell(row=2, column=6).value, "THIP EBO - 75-11")
            self.assertEqual(ws4.cell(row=2, column=7).value, 6)
            self.assertEqual(ws4.cell(row=2, column=9).value, 162)

    def test_telegram_refresh_includes_requester_chat_id(self) -> None:
        check_dt = datetime(2026, 12, 15, 9, 0, tzinfo=WIB)
        sent_msg_chats: list[list[str]] = []
        sent_doc_chats: list[list[str]] = []

        def fake_send_messages(**kwargs):
            sent_msg_chats.append(list(kwargs["chat_ids"]))
            return len(kwargs["chat_ids"])

        def fake_send_doc(**kwargs):
            sent_doc_chats.append(list(kwargs["chat_ids"]))
            return len(kwargs["chat_ids"])

        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            client_obj = NetraClient("https://datalab.netra360.id", "19", "tmat-kpn-multi", "u", "p")
            with (
                patch.object(tmat_report, "PROJECT_ROOT", root),
                patch("tmat_report.NetraClient", return_value=client_obj),
                patch.object(
                    client_obj,
                    "fetch_all_stations",
                    return_value=(check_dt, self._sample_readings(check_dt)),
                ),
                patch.dict(
                    "os.environ",
                    {"TELEGRAM_BOT_TOKEN": "tok-prog", "TELEGRAM_CHAT_ID": "99999"},
                    clear=False,
                ),
                patch("tmat_report.edit_telegram_message", return_value=True),
                patch("tmat_report.send_telegram_chat_action", return_value=True),
                patch("tmat_report.send_telegram_messages", side_effect=fake_send_messages),
                patch("tmat_report.send_telegram_document", side_effect=fake_send_doc),
            ):
                # Requester from different chat_id should receive report + Excel alongside TELEGRAM_CHAT_ID
                tmat_report.run_report(
                    no_save_state=True,
                    force_smtp=True,
                    skip_email=True,
                    send_telegram=True,
                    send_telegram_excel=True,
                    progress_target="77777:55",
                )
                # Same chat_id as TELEGRAM_CHAT_ID should not be duplicated
                tmat_report.run_report(
                    no_save_state=True,
                    force_smtp=True,
                    skip_email=True,
                    send_telegram=True,
                    send_telegram_excel=True,
                    progress_target="99999:56",
                )

        self.assertEqual(sent_msg_chats[0], ["99999", "77777"])
        self.assertEqual(sent_doc_chats[0], ["99999", "77777"])
        self.assertEqual(sent_msg_chats[1], ["99999"])
        self.assertEqual(sent_doc_chats[1], ["99999"])


if __name__ == "__main__":
    unittest.main()
