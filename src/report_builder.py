from __future__ import annotations

import html
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from src.parser import (
    STATUS_ACTIVE,
    STATUS_LATE,
    STATUS_OFFLINE,
    StationReportRow,
    build_single_view_url,
    format_date_id,
    format_datetime_id,
    format_decimal_id,
    format_int_id,
    format_percent_id,
    format_period_7d_id,
    format_short_day_month_label,
    format_short_day_month_slash,
    time_of_day_period_id,
)

BODY_FONT_STACK = "-apple-system,BlinkMacSystemFont,Roboto,'Segoe UI',Arial,Helvetica,sans-serif"
MONO_FONT_STACK = "'SFMono-Regular',Menlo,Consolas,'Roboto Mono',monospace"

EMAIL_STYLE_BLOCK = """
  <style>
    ::selection { background-color: #D8ECE3; color: #14332B; }
    a[href] { cursor: pointer; text-underline-offset: 3px; }
    a[href]:focus-visible { outline: 3px solid #14332B; outline-offset: 2px; }
    .btn-alert:hover { background-color: #7F1D1D !important; text-decoration: underline !important; }
    .btn-alert:active { background-color: #6B1616 !important; box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.25) !important; }
    .btn-late:hover { background-color: #78350F !important; text-decoration: underline !important; }
    .btn-late:active { background-color: #5C280B !important; box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.25) !important; }
    .btn-primary:hover { background-color: #0F2721 !important; text-decoration: underline !important; }
    .btn-primary:active { background-color: #0B1D18 !important; box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.25) !important; }
    .tabular { font-variant-numeric: tabular-nums; }
    @media (max-width: 600px) {
      .outer-pad { padding: 8px !important; }
      .header-pad { padding: 16px 16px 14px 16px !important; }
      .band-pad { padding: 16px !important; }
      .section-pad { padding: 20px 16px 18px 16px !important; }
      .footer-pad { padding: 16px !important; }
      .stack-col { display: block !important; width: 100% !important; text-align: left !important; padding-left: 0 !important; }
      .stack-cta { padding-top: 10px !important; }
      .alert-duration { font-size: 18px !important; }
      .compact-cell { padding: 8px 5px !important; }
      .pt-head { padding: 8px 3px !important; font-size: 11px !important; line-height: 1.25 !important; }
      .pt-cell { padding: 8px 3px !important; font-size: 12px !important; }
      .status-badge { padding: 2px 6px !important; font-size: 11px !important; }
      .btn-full-mobile { display: block !important; width: 100% !important; text-align: center !important; }
    }
  </style>
"""


def sanitize_windows_subject(subject: str) -> str:
    """Keep subject safe for Windows cmd shims and free of em dashes."""
    cleaned = subject.replace("\u2014", "-").replace("\u2013", "-")
    cleaned = cleaned.replace('"', "'").replace("%", " persen")
    cleaned = re.sub(r"[&|<>]", "-", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def build_pt_summary(rows: list[StationReportRow]) -> list[dict[str, Any]]:
    grouped: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        key = (row.region, row.pt)
        if key not in grouped:
            grouped[key] = {
                "region": row.region,
                "pt": row.pt,
                "total": 0,
                "aktif": 0,
                "terlambat": 0,
                "tidak_kirim": 0,
                "received_7d": 0,
                "expected_7d": 0,
                "incomplete_7d": 0,
            }
        entry = grouped[key]
        entry["total"] += 1
        entry["received_7d"] += row.received_hours_7d
        entry["expected_7d"] += row.expected_hours_7d
        if row.missing_hours_7d > 0:
            entry["incomplete_7d"] += 1
        if row.status == STATUS_ACTIVE:
            entry["aktif"] += 1
        elif row.status == STATUS_LATE:
            entry["terlambat"] += 1
        else:
            entry["tidak_kirim"] += 1

    summary = list(grouped.values())
    for item in summary:
        total = item["total"]
        exp_7d = item["expected_7d"]
        item["pct_aktif"] = round((item["aktif"] / total) * 100.0, 1) if total else 0.0
        item["pct_avail_7d"] = round((item["received_7d"] / exp_7d) * 100.0, 1) if exp_7d else 0.0
    summary.sort(key=lambda x: (-x["tidak_kirim"], -x["terlambat"], x["region"], x["pt"]))
    return summary


def get_problem_rows(rows: list[StationReportRow]) -> list[StationReportRow]:
    problems = [r for r in rows if r.status in (STATUS_OFFLINE, STATUS_LATE)]
    problems.sort(
        key=lambda r: (
            0 if r.status == STATUS_OFFLINE else 1,
            -(r.age_hours if r.age_hours is not None else 1e9),
            r.pt,
            r.estate,
            r.block,
        )
    )
    return problems


def build_report_subject(check_time_wib: datetime, rows: list[StationReportRow]) -> str:
    date_id = format_date_id(check_time_wib)
    problems = get_problem_rows(rows)
    offline_cnt = sum(1 for r in problems if r.status == STATUS_OFFLINE)
    late_cnt = sum(1 for r in problems if r.status == STATUS_LATE)

    if not problems:
        raw = f"Semua {len(rows)} alat TMAT aktif ({date_id})"
    elif len(problems) <= 3:
        block_names = ", ".join(r.subject_code for r in problems)
        if offline_cnt > 0 and late_cnt == 0:
            raw = f"{offline_cnt} alat TMAT tidak kirim: {block_names} ({date_id})"
        elif late_cnt > 0 and offline_cnt == 0:
            raw = f"{late_cnt} alat TMAT terlambat: {block_names} ({date_id})"
        else:
            raw = f"{len(problems)} alat TMAT perlu dicek: {block_names} ({date_id})"
    else:
        parts = []
        if offline_cnt:
            parts.append(f"{offline_cnt} tidak kirim")
        if late_cnt:
            parts.append(f"{late_cnt} terlambat")
        raw = f"{len(problems)} alat TMAT perlu dicek: {', '.join(parts)} ({date_id})"

    return sanitize_windows_subject(raw)


def build_error_subject(check_time_wib: datetime) -> str:
    date_id = format_date_id(check_time_wib)
    return sanitize_windows_subject(f"Data TMAT Netra360 gagal diambil ({date_id})")


def _status_badge_html(status: str) -> str:
    if status == STATUS_OFFLINE:
        style = "background-color:#FEE2E2;color:#991B1B;border:1px solid #991B1B;"
    elif status == STATUS_LATE:
        style = "background-color:#FEF3C7;color:#78350F;border:1px solid #B45309;"
    else:
        style = "background-color:#DCFCE7;color:#14532D;border:1px solid #14532D;"
    return (
        f'<span class="status-badge" style="display:inline-block;padding:2px 8px;border-radius:4px;'
        f'font-size:12px;font-weight:700;line-height:1.4;white-space:nowrap;{style}">'
        f"{html.escape(status)}</span>"
    )


def _change_tag_html(change_label: str, is_offline: bool) -> str:
    """Render concise delta indicator without repeating the status word."""
    sub_color = "#451A1A" if is_offline else "#451A03"
    if change_label in ("Baru tidak kirim", "Baru terlambat"):
        bg = "#991B1B" if is_offline else "#92400E"
        return (
            f'<span style="display:inline-block;margin-left:6px;padding:2px 8px;border-radius:4px;'
            f'background-color:{bg};color:#FFFFFF;font-size:11px;font-weight:700;'
            f'line-height:1.4;white-space:nowrap;">Baru hari ini</span>'
        )
    if change_label == "Membaik":
        return (
            '<span style="display:inline-block;margin-left:6px;padding:2px 8px;border-radius:4px;'
            'background-color:#14532D;color:#FFFFFF;font-size:11px;font-weight:700;'
            'line-height:1.4;white-space:nowrap;">Membaik</span>'
        )
    if change_label in ("Masih tidak kirim", "Masih terlambat"):
        return (
            f'<span style="display:inline-block;margin-left:8px;font-size:12px;font-weight:600;color:{sub_color};">'
            "Sejak kemarin</span>"
        )
    if change_label == "Alat baru":
        return (
            f'<span style="display:inline-block;margin-left:8px;font-size:12px;font-weight:600;color:{sub_color};">'
            "Alat baru</span>"
        )
    return ""


def _build_preheader_text(
    problem_rows: list[StationReportRow],
    aktif_cnt: int,
    total_cnt: int,
) -> str:
    if not problem_rows:
        return f"Semua {total_cnt} alat TMAT aktif mengirim data. Tidak ada blok yang perlu dicek hari ini."
    snippets = []
    for row in problem_rows[:3]:
        if row.last_timestamp_wib is None:
            snippets.append(f"{row.subject_code} (belum ada data)")
        else:
            prefix = "berhenti" if row.status == STATUS_OFFLINE else "terlambat"
            snippets.append(f"{row.subject_code} ({prefix} {row.duration_text})")
    extra = f" dan {len(problem_rows) - 3} alat lain" if len(problem_rows) > 3 else ""
    return f"{', '.join(snippets)}{extra}. {aktif_cnt} dari {total_cnt} alat aktif."


def _render_problem_headline(offline_cnt: int, late_cnt: int) -> tuple[str, str]:
    total_prob = offline_cnt + late_cnt
    if offline_cnt > 0 and late_cnt == 0:
        heading = f"{offline_cnt} alat berhenti mengirim data"
        intro = "Periksa baterai, panel surya, atau sinyal pada blok berikut."
    elif late_cnt > 0 and offline_cnt == 0:
        heading = f"{late_cnt} alat terlambat mengirim data"
        intro = "Pantau pengiriman berikutnya atau cek sinyal pada blok berikut."
    else:
        heading = f"{total_prob} alat perlu dicek: {offline_cnt} tidak kirim, {late_cnt} terlambat"
        intro = "Alat yang berhenti paling lama ditampilkan lebih dulu. Periksa baterai, panel surya, atau sinyal pada blok berikut."
    return heading, intro


def _render_problem_band(
    problem_rows: list[StationReportRow],
    total_cnt: int,
    active_max_hours: float,
    base_url: str,
    org_id: str,
) -> str:
    if not problem_rows:
        return (
            '<section class="band-pad" style="background-color:#ECFDF5;'
            'border-top:3px solid #14532D;border-bottom:1px solid #A7F3D0;padding:20px 24px;">'
            f'<h2 style="margin:0 0 6px 0;font-size:18px;font-weight:700;color:#14532D;">'
            f"Semua {total_cnt} alat mengirim data</h2>"
            f'<p style="margin:0;font-size:14px;color:#14532D;line-height:1.5;">'
            f"Seluruh sensor mengirim data dalam {active_max_hours:g} jam terakhir. "
            "Tidak ada alat yang perlu dicek hari ini.</p>"
            "</section>"
        )

    offline_cnt = sum(1 for r in problem_rows if r.status == STATUS_OFFLINE)
    late_cnt = sum(1 for r in problem_rows if r.status == STATUS_LATE)
    has_offline = offline_cnt > 0

    band_bg = "#FEF2F2" if has_offline else "#FFFBEB"
    band_top = "#991B1B" if has_offline else "#B45309"
    band_border = "#FECACA" if has_offline else "#FDE68A"
    heading_color = "#991B1B" if has_offline else "#78350F"
    sub_color = "#451A1A" if has_offline else "#451A03"
    heading_text, intro_text = _render_problem_headline(offline_cnt, late_cnt)

    item_blocks: list[str] = []
    for idx, row in enumerate(problem_rows):
        row_sep = (
            f"border-top:1px solid {band_border};padding-top:16px;margin-top:16px;"
            if idx > 0
            else ""
        )
        is_off = row.status == STATUS_OFFLINE
        dur_color = "#991B1B" if is_off else "#78350F"
        btn_bg = "#991B1B" if is_off else "#92400E"
        btn_cls = "btn-alert btn-full-mobile" if is_off else "btn-late btn-full-mobile"

        if row.last_timestamp_wib is None:
            dur_line = "Belum ada data"
            last_time_val = "belum ada data"
            extra_win = ""
        else:
            prefix_dur = "Berhenti" if is_off else "Terlambat"
            dur_line = f"{prefix_dur} {row.duration_text}"
            last_time_val = row.last_timestamp_str
            extra_win = " (>7 hari)" if row.source_window == "all_time" else ""

        tmat_text = (
            f"{format_decimal_id(row.last_value_cm)} cm"
            if row.last_value_cm is not None
            else "tidak ada"
        )
        single_url = build_single_view_url(base_url, org_id, row.imei)
        aria_lbl = f"Cek baterai dan sinyal untuk {row.location_label} di Netra360"

        item_blocks.append(
            f'<div style="{row_sep}">'
            '<table role="presentation" style="width:100%;border-collapse:collapse;">'
            "<tr>"
            '<td class="stack-col" style="vertical-align:top;padding:0;text-align:left;">'
            '<div style="margin-bottom:6px;">'
            f'<span style="font-size:17px;font-weight:700;color:#111827;line-height:1.3;">{html.escape(row.location_label)}</span>'
            f'<span style="font-size:13px;color:{sub_color};margin-left:6px;">({html.escape(row.region)})</span>'
            "</div>"
            '<div style="margin-bottom:8px;">'
            f"{_status_badge_html(row.status)}{_change_tag_html(row.change_label, is_off)}"
            "</div>"
            f'<div style="font-size:13px;color:{sub_color};line-height:1.6;">'
            f'Terakhir kirim: <span class="tabular" style="font-family:{MONO_FONT_STACK};font-size:12px;color:#111827;">'
            f"{html.escape(last_time_val)}{html.escape(extra_win)}</span><br>"
            f'TMAT terakhir: <span class="tabular" style="font-family:{MONO_FONT_STACK};font-size:13px;font-weight:700;color:#111827;">'
            f"{html.escape(tmat_text)}</span>"
            "</div>"
            "</td>"
            '<td class="stack-col stack-cta" style="vertical-align:middle;text-align:right;padding:0 0 0 16px;width:220px;">'
            f'<div class="alert-duration tabular" style="font-size:20px;font-weight:700;color:{dur_color};line-height:1.25;margin-bottom:10px;">'
            f"{html.escape(dur_line)}"
            "</div>"
            f'<a href="{html.escape(single_url)}" class="{btn_cls}" '
            f'aria-label="{html.escape(aria_lbl)}" '
            f'style="display:inline-block;min-height:44px;box-sizing:border-box;padding:11px 16px;'
            f'background-color:{btn_bg};color:#FFFFFF;text-decoration:none;border-radius:6px;'
            f'font-size:14px;font-weight:700;line-height:22px;white-space:nowrap;cursor:pointer;">'
            "Cek baterai dan sinyal</a>"
            "</td>"
            "</tr>"
            "</table>"
            "</div>"
        )

    return (
        f'<section class="band-pad" style="background-color:{band_bg};'
        f'border-top:3px solid {band_top};border-bottom:1px solid {band_border};padding:20px 24px;">'
        f'<h2 style="margin:0 0 6px 0;font-size:18px;font-weight:700;color:{heading_color};">'
        f"{html.escape(heading_text)}</h2>"
        f'<p style="margin:0 0 16px 0;font-size:14px;color:{sub_color};line-height:1.5;">'
        f"{html.escape(intro_text)}</p>"
        f'{"".join(item_blocks)}'
        "</section>"
    )


def _render_recovered_strip(recovered: list[StationReportRow]) -> str:
    if not recovered:
        return ""
    names = ", ".join(r.subject_code for r in recovered)
    return (
        '<section class="band-pad" style="background-color:#ECFDF5;'
        'border-bottom:1px solid #A7F3D0;padding:12px 24px;">'
        '<p style="margin:0;font-size:13px;color:#14532D;line-height:1.5;">'
        f"<strong>Kembali aktif sejak kemarin ({len(recovered)} alat):</strong> {html.escape(names)}."
        "</p></section>"
    )


def _render_summary_sentence(
    total_cnt: int,
    aktif_cnt: int,
    late_cnt: int,
    offline_cnt: int,
) -> str:
    late_part = f"<strong>{late_cnt} terlambat</strong>" if late_cnt > 0 else "0 terlambat"
    off_part = f"<strong>{offline_cnt} tidak kirim</strong>" if offline_cnt > 0 else "0 tidak kirim"
    return f"Dari {total_cnt} alat terpantau: {aktif_cnt} aktif, {late_part}, dan {off_part}."


def build_email_html(
    check_time_wib: datetime,
    rows: list[StationReportRow],
    highlights: dict[str, list[StationReportRow]],
    dashboard_url: str,
    active_max_hours: float,
    late_max_hours: float,
    base_url: str = "https://datalab.netra360.id",
    org_id: str = "19",
) -> str:
    total_cnt = len(rows)
    aktif_cnt = sum(1 for r in rows if r.status == STATUS_ACTIVE)
    late_cnt = sum(1 for r in rows if r.status == STATUS_LATE)
    offline_cnt = sum(1 for r in rows if r.status == STATUS_OFFLINE)

    pt_summary = build_pt_summary(rows)
    problem_rows = get_problem_rows(rows)
    checked_str = format_datetime_id(check_time_wib)
    period = time_of_day_period_id(check_time_wib)
    header_title = f"Pantauan TMAT {period}"
    preheader = _build_preheader_text(problem_rows, aktif_cnt, total_cnt)
    period_7d_label, _ = _extract_period_dates(check_time_wib, rows)

    pt_rows_html: list[str] = []
    for idx, item in enumerate(pt_summary):
        bg = "#FFFFFF" if idx % 2 == 0 else "#F9FAFB"
        off_style = "font-weight:700;color:#991B1B;" if item["tidak_kirim"] > 0 else "color:#4B5563;"
        late_style = "font-weight:700;color:#78350F;" if item["terlambat"] > 0 else "color:#4B5563;"
        pct_7d = item["pct_avail_7d"]
        if pct_7d < 80.0:
            avail_style = "font-weight:700;color:#991B1B;"
        elif pct_7d < 95.0:
            avail_style = "font-weight:700;color:#78350F;"
        else:
            avail_style = "color:#111827;"
        pt_rows_html.append(
            f'<tr style="background-color:{bg};">'
            '<td class="pt-cell" style="padding:9px 8px;border-bottom:1px solid #E5E7EB;color:#111827;">'
            f'<div style="font-size:13px;font-weight:700;">{html.escape(item["pt"])}</div>'
            f'<div style="font-size:11px;color:#4B5563;">{html.escape(item["region"])}</div>'
            "</td>"
            f'<td class="pt-cell tabular" style="padding:9px 6px;border-bottom:1px solid #E5E7EB;text-align:center;font-size:13px;color:#14532D;font-weight:600;">{item["aktif"]}</td>'
            f'<td class="pt-cell tabular" style="padding:9px 6px;border-bottom:1px solid #E5E7EB;text-align:center;font-size:13px;{late_style}">{item["terlambat"]}</td>'
            f'<td class="pt-cell tabular" style="padding:9px 6px;border-bottom:1px solid #E5E7EB;text-align:center;font-size:13px;{off_style}">{item["tidak_kirim"]}</td>'
            f'<td class="pt-cell tabular" style="padding:9px 6px;border-bottom:1px solid #E5E7EB;text-align:right;font-size:13px;color:#111827;">{html.escape(format_percent_id(item["pct_aktif"]))}</td>'
            f'<td class="pt-cell tabular" style="padding:9px 6px;border-bottom:1px solid #E5E7EB;text-align:right;font-size:13px;{avail_style}">{html.escape(format_percent_id(pct_7d))}</td>'
            "</tr>"
        )

    all_rows_html: list[str] = []
    for idx, row in enumerate(rows):
        if row.status == STATUS_OFFLINE:
            row_bg = "#FEF2F2"
            sub_col = "#451A1A"
            row_border = "#FECACA"
        elif row.status == STATUS_LATE:
            row_bg = "#FFFBEB"
            sub_col = "#451A03"
            row_border = "#FDE68A"
        else:
            row_bg = "#FFFFFF" if idx % 2 == 0 else "#F9FAFB"
            sub_col = "#4B5563"
            row_border = "#E5E7EB"

        tmat_cell = (
            f"{format_decimal_id(row.last_value_cm)} cm"
            if row.last_value_cm is not None
            else "-"
        )
        time_html = html.escape(row.last_timestamp_compact)
        if row.source_window == "all_time" and row.last_timestamp_wib is not None:
            time_html += (
                f'<br><span style="font-family:{BODY_FONT_STACK};font-size:11px;color:{sub_col};">'
                "(&gt;7 hari)</span>"
            )

        unit_escaped = html.escape(row.compact_unit_label)
        block_escaped = html.escape(row.block)
        region_escaped = html.escape(row.region)

        all_rows_html.append(
            f'<tr style="background-color:{row_bg};">'
            f'<td class="compact-cell" style="padding:9px 8px;border-bottom:1px solid {row_border};color:#111827;">'
            f'<div style="font-size:13px;font-weight:700;line-height:1.35;white-space:nowrap;">{unit_escaped}</div>'
            f'<div style="font-size:12px;color:#111827;line-height:1.35;">'
            f'<span style="white-space:nowrap;font-weight:600;">Blok&nbsp;{block_escaped}</span> '
            f'<span style="font-size:11px;color:{sub_col};white-space:nowrap;">({region_escaped})</span></div>'
            "</td>"
            f'<td class="compact-cell" style="padding:9px 6px;border-bottom:1px solid {row_border};">{_status_badge_html(row.status)}</td>'
            f'<td class="compact-cell tabular" style="padding:9px 6px;border-bottom:1px solid {row_border};font-family:{MONO_FONT_STACK};font-size:12px;color:#111827;white-space:nowrap;">{time_html}</td>'
            f'<td class="compact-cell tabular" style="padding:9px 6px;border-bottom:1px solid {row_border};text-align:right;font-family:{MONO_FONT_STACK};font-size:12px;color:#111827;white-space:nowrap;">{html.escape(tmat_cell)}</td>'
            "</tr>"
        )

    problem_band = _render_problem_band(
        problem_rows=problem_rows,
        total_cnt=total_cnt,
        active_max_hours=active_max_hours,
        base_url=base_url,
        org_id=org_id,
    )
    recovered_strip = _render_recovered_strip(highlights.get("recovered") or [])
    summary_sentence = _render_summary_sentence(total_cnt, aktif_cnt, late_cnt, offline_cnt)

    return f"""<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{html.escape(header_title)}, {html.escape(format_date_id(check_time_wib))}</title>
{EMAIL_STYLE_BLOCK}
</head>
<body style="margin:0;padding:0;background-color:#EFF2F0;font-family:{BODY_FONT_STACK};color:#111827;line-height:1.5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">{html.escape(preheader)}</div>
  <div class="outer-pad" style="padding:16px;">
    <main style="max-width:680px;margin:0 auto;background-color:#FFFFFF;border:1px solid #D1D9D4;border-radius:8px;">
      <header class="header-pad" style="background-color:#14332B;color:#FFFFFF;padding:18px 24px 16px 24px;border-radius:7px 7px 0 0;">
        <h1 style="margin:0;font-size:21px;font-weight:700;line-height:1.25;color:#FFFFFF;">{html.escape(header_title)}</h1>
        <p class="tabular" style="margin:4px 0 0 0;font-size:13px;color:#D8ECE3;">
          {html.escape(checked_str)}
        </p>
      </header>

      {problem_band}
      {recovered_strip}

      <section class="section-pad" style="padding:24px 24px 16px 24px;">
        <p class="tabular" style="margin:0 0 22px 0;font-size:14px;color:#111827;line-height:1.6;">
          {summary_sentence}
        </p>

        <h2 style="margin:0 0 6px 0;font-size:16px;font-weight:700;color:#14332B;">Ringkasan per PT</h2>
        <p style="margin:0 0 10px 0;font-size:12px;color:#4B5563;">
          Kolom % 7 hari menghitung kelengkapan data {html.escape(period_7d_label)} (target 24 data per hari).
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="border-bottom:2px solid #14332B;color:#111827;text-align:left;">
              <th class="pt-head" style="padding:8px 8px;font-size:12px;font-weight:700;">PT</th>
              <th class="pt-head" style="padding:8px 6px;text-align:center;font-size:12px;font-weight:700;">Aktif</th>
              <th class="pt-head" style="padding:8px 6px;text-align:center;font-size:12px;font-weight:700;">Terlambat</th>
              <th class="pt-head" style="padding:8px 6px;text-align:center;font-size:12px;font-weight:700;">Tidak kirim</th>
              <th class="pt-head" style="padding:8px 6px;text-align:right;font-size:12px;font-weight:700;">% aktif</th>
              <th class="pt-head" style="padding:8px 6px;text-align:right;font-size:12px;font-weight:700;">% 7 hari</th>
            </tr>
          </thead>
          <tbody>
            {"".join(pt_rows_html)}
          </tbody>
        </table>

        <h2 style="margin:28px 0 6px 0;font-size:16px;font-weight:700;color:#14332B;">Semua alat terpantau</h2>
        <p style="margin:0 0 12px 0;font-size:13px;color:#4B5563;">
          Diurutkan menurut PT, estate, dan blok. Nomor IMEI dan rincian penuh tersedia pada lampiran Excel.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="border-bottom:2px solid #14332B;color:#111827;text-align:left;">
              <th class="compact-cell" style="padding:8px 8px;font-size:12px;font-weight:700;">Lokasi</th>
              <th class="compact-cell" style="padding:8px 6px;font-size:12px;font-weight:700;">Status</th>
              <th class="compact-cell" style="padding:8px 6px;font-size:12px;font-weight:700;">Terakhir kirim</th>
              <th class="compact-cell" style="padding:8px 6px;text-align:right;font-size:12px;font-weight:700;">TMAT</th>
            </tr>
          </thead>
          <tbody>
            {"".join(all_rows_html)}
          </tbody>
        </table>
      </section>

      <footer class="footer-pad" style="padding:18px 24px 22px 24px;border-top:1px solid #E5E7EB;background-color:#F9FAFB;border-radius:0 0 7px 7px;">
        <div style="margin-bottom:14px;">
          <a href="{html.escape(dashboard_url)}" class="btn-primary btn-full-mobile"
             style="display:inline-block;min-height:44px;box-sizing:border-box;padding:11px 18px;background-color:#14332B;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:14px;font-weight:700;line-height:22px;cursor:pointer;">
            Buka semua alat di Netra360
          </a>
        </div>
        <p style="margin:0 0 6px 0;font-size:12px;color:#4B5563;line-height:1.5;">
          Batas status: aktif hingga {active_max_hours:g} jam, terlambat lebih dari {active_max_hours:g} hingga {late_max_hours:g} jam, tidak kirim lebih dari {late_max_hours:g} jam.
        </p>
        <p style="margin:0;font-size:12px;color:#4B5563;line-height:1.5;">
          Lampiran Excel memuat 4 lembar kerja: Alat Bermasalah, Semua Alat, Rekap per PT, dan Ketersediaan 7 Hari. Tanda (&gt;7 hari) menandakan data terakhir diambil dari pencarian mundur di luar rentang 7 hari.
        </p>
      </footer>
    </main>
  </div>
</body>
</html>
"""


def build_error_html(
    check_time_wib: datetime,
    error_message: str,
    dashboard_url: str,
    max_retries: int,
    schedule_time_label: str = "06.15 WIB",
) -> str:
    checked_str = format_datetime_id(check_time_wib)
    return f"""<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Data TMAT Netra360 gagal diambil, {html.escape(format_date_id(check_time_wib))}</title>
{EMAIL_STYLE_BLOCK}
</head>
<body style="margin:0;padding:0;background-color:#EFF2F0;font-family:{BODY_FONT_STACK};color:#111827;line-height:1.5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">Pengambilan data TMAT Netra360 gagal setelah {max_retries} percobaan. Buka Netra360 secara manual.</div>
  <div class="outer-pad" style="padding:16px;">
    <main style="max-width:640px;margin:0 auto;background-color:#FFFFFF;border:1px solid #FECACA;border-radius:8px;">
      <header class="header-pad" style="background-color:#991B1B;color:#FFFFFF;padding:18px 24px 16px 24px;border-radius:7px 7px 0 0;">
        <h1 style="margin:0;font-size:20px;font-weight:700;line-height:1.25;color:#FFFFFF;">Data TMAT Netra360 gagal diambil</h1>
        <p class="tabular" style="margin:4px 0 0 0;font-size:13px;color:#FEE2E2;">{html.escape(checked_str)}</p>
      </header>

      <section class="section-pad" style="padding:20px 24px;">
        <p style="margin:0 0 14px 0;font-size:14px;color:#111827;">
          Sistem mencoba mengambil data {max_retries} kali pada {html.escape(checked_str)}, tetapi belum berhasil. Laporan belum bisa disusun.
        </p>
        <div style="padding:12px 14px;background-color:#FEF2F2;border:1px solid #FECACA;border-radius:6px;font-family:{MONO_FONT_STACK};font-size:12px;color:#451A1A;word-break:break-word;margin-bottom:18px;">
          {html.escape(error_message)}
        </div>

        <h2 style="margin:0 0 8px 0;font-size:15px;font-weight:700;color:#111827;">Langkah pengecekan</h2>
        <p style="margin:0 0 8px 0;font-size:14px;color:#111827;">
          Pertama, buka Netra360 secara manual untuk memastikan server sedang aktif.
        </p>
        <p style="margin:0 0 8px 0;font-size:14px;color:#111827;">
          Kedua, pastikan akun dan kata sandi di file konfigurasi lokal masih berlaku.
        </p>
        <p style="margin:0 0 18px 0;font-size:14px;color:#111827;">
          Ketiga, periksa koneksi internet pada perangkat yang menjalankan jadwal otomatis.
        </p>

        <div>
          <a href="{html.escape(dashboard_url)}" class="btn-primary btn-full-mobile"
             style="display:inline-block;min-height:44px;box-sizing:border-box;padding:11px 18px;background-color:#14332B;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:14px;font-weight:700;line-height:22px;cursor:pointer;">
            Buka Netra360 secara manual
          </a>
        </div>
      </section>

      <footer class="footer-pad" style="padding:14px 24px;border-top:1px solid #E5E7EB;background-color:#F9FAFB;border-radius:0 0 7px 7px;">
        <p style="margin:0;font-size:12px;color:#4B5563;">
          Laporan berikutnya akan dicoba kembali sesuai jadwal pukul {html.escape(schedule_time_label)}.
        </p>
      </footer>
    </main>
  </div>
</body>
</html>
"""


def _style_worksheet(ws, header_fill_hex: str, freeze_cell: str = "A2") -> None:
    ws.freeze_panes = freeze_cell
    ws.auto_filter.ref = ws.dimensions

    header_fill = PatternFill(
        start_color=header_fill_hex, end_color=header_fill_hex, fill_type="solid"
    )
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    thin_border = Border(
        left=Side(style="thin", color="D1D5DB"),
        right=Side(style="thin", color="D1D5DB"),
        top=Side(style="thin", color="D1D5DB"),
        bottom=Side(style="thin", color="D1D5DB"),
    )

    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin_border
    ws.row_dimensions[1].height = 24

    for row_cells in ws.iter_rows(min_row=2):
        for cell in row_cells:
            cell.border = thin_border
            if cell.font.name != "Calibri" or not cell.font.bold:
                cell.font = Font(name="Calibri", size=10, color="111827")
            if cell.alignment.horizontal is None:
                cell.alignment = Alignment(vertical="center")

    for col_idx in range(1, ws.max_column + 1):
        col_letter = get_column_letter(col_idx)
        max_len = 0
        for cell in ws[col_letter]:
            text = str(cell.value or "")
            max_len = max(max_len, len(text))
        ws.column_dimensions[col_letter].width = min(max(max_len + 4, 10), 36)


def _write_station_sheet(
    ws,
    rows: list[StationReportRow],
    header_fill_hex: str,
) -> None:
    headers = [
        "No",
        "Wilayah",
        "PT",
        "Estate",
        "Blok",
        "Nama stasiun",
        "Status",
        "Perubahan",
        "Terakhir kirim (WIB)",
        "Lama tidak kirim",
        "TMAT terakhir (cm)",
        "Jendela sumber",
        "IMEI",
    ]
    ws.append(headers)

    status_fills = {
        STATUS_OFFLINE: (
            PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid"),
            Font(name="Calibri", size=10, bold=True, color="991B1B"),
        ),
        STATUS_LATE: (
            PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid"),
            Font(name="Calibri", size=10, bold=True, color="78350F"),
        ),
        STATUS_ACTIVE: (
            PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid"),
            Font(name="Calibri", size=10, bold=True, color="14532D"),
        ),
    }

    for idx, row in enumerate(rows, start=1):
        ws.append(
            [
                idx,
                row.region,
                row.pt,
                row.estate,
                row.block,
                row.station_name,
                row.status,
                row.change_label,
                row.last_timestamp_str,
                row.duration_text,
                row.last_value_cm,
                row.source_window,
                row.imei,
            ]
        )
        excel_row = idx + 1
        ws.cell(row=excel_row, column=1).alignment = Alignment(horizontal="center", vertical="center")
        status_cell = ws.cell(row=excel_row, column=7)
        status_cell.alignment = Alignment(horizontal="center", vertical="center")
        if row.status in status_fills:
            fill, font = status_fills[row.status]
            status_cell.fill = fill
            status_cell.font = font

        tmat_cell = ws.cell(row=excel_row, column=11)
        if row.last_value_cm is not None:
            tmat_cell.number_format = "0.0"
        tmat_cell.alignment = Alignment(horizontal="right", vertical="center")

    _style_worksheet(ws, header_fill_hex=header_fill_hex)


def build_excel_report(
    output_path: Path,
    rows: list[StationReportRow],
) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()

    ws_problems = wb.active
    ws_problems.title = "Alat Bermasalah"
    _write_station_sheet(ws_problems, get_problem_rows(rows), header_fill_hex="991B1B")

    ws_all = wb.create_sheet(title="Semua Alat")
    _write_station_sheet(ws_all, rows, header_fill_hex="14332B")

    ws_pt = wb.create_sheet(title="Rekap per PT")
    ws_pt.append(
        ["Wilayah", "PT", "Total alat", "Aktif", "Terlambat", "Tidak kirim", "% aktif", "% 7 hari"]
    )
    for item in build_pt_summary(rows):
        ws_pt.append(
            [
                item["region"],
                item["pt"],
                item["total"],
                item["aktif"],
                item["terlambat"],
                item["tidak_kirim"],
                item["pct_aktif"] / 100.0,
                item["pct_avail_7d"] / 100.0,
            ]
        )
        r_idx = ws_pt.max_row
        for c in (3, 4, 5, 6):
            ws_pt.cell(row=r_idx, column=c).alignment = Alignment(
                horizontal="center", vertical="center"
            )
        for pct_col in (7, 8):
            pct_cell = ws_pt.cell(row=r_idx, column=pct_col)
            pct_cell.number_format = "0.0%"
            pct_cell.alignment = Alignment(horizontal="right", vertical="center")

    _style_worksheet(ws_pt, header_fill_hex="14332B")

    ws_avail = wb.create_sheet(title="Ketersediaan 7 Hari")
    day_keys: list[str] = []
    for r in rows:
        if r.daily_counts_7d:
            day_keys = [d for d, _ in r.daily_counts_7d]
            break
    day_headers = (
        [format_short_day_month_label(d) for d in day_keys]
        if day_keys
        else [f"Hari {i}" for i in range(1, 8)]
    )
    ws_avail.append(
        [
            "No",
            "Wilayah",
            "PT",
            "Estate",
            "Blok",
            "Nama stasiun",
            "Data masuk",
            "Target (168)",
            "Kurang (jam)",
            "% tersedia",
        ]
        + day_headers
    )
    avail_sorted = sorted(
        rows,
        key=lambda r: (r.availability_pct_7d, r.pt, r.estate, r.block, r.station_name),
    )
    fill_bad = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
    font_bad = Font(name="Calibri", size=10, bold=True, color="991B1B")
    fill_warn = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")
    font_warn = Font(name="Calibri", size=10, bold=True, color="78350F")
    fill_good = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")
    font_good = Font(name="Calibri", size=10, bold=True, color="14532D")

    for idx, row in enumerate(avail_sorted, start=1):
        day_vals = [cnt for _, cnt in row.daily_counts_7d] if row.daily_counts_7d else [0] * 7
        ws_avail.append(
            [
                idx,
                row.region,
                row.pt,
                row.estate,
                row.block,
                row.station_name,
                row.received_hours_7d,
                row.expected_hours_7d,
                row.missing_hours_7d,
                row.availability_pct_7d / 100.0,
            ]
            + day_vals
        )
        r_idx = ws_avail.max_row
        ws_avail.cell(row=r_idx, column=1).alignment = Alignment(
            horizontal="center", vertical="center"
        )
        for col_c in range(7, 10):
            ws_avail.cell(row=r_idx, column=col_c).alignment = Alignment(
                horizontal="center", vertical="center"
            )
        pct_cell = ws_avail.cell(row=r_idx, column=10)
        pct_cell.number_format = "0.0%"
        pct_cell.alignment = Alignment(horizontal="right", vertical="center")
        if row.availability_pct_7d < 80.0:
            pct_cell.fill = fill_bad
            pct_cell.font = font_bad
        elif row.availability_pct_7d < 100.0:
            pct_cell.fill = fill_warn
            pct_cell.font = font_warn
        else:
            pct_cell.fill = fill_good
            pct_cell.font = font_good

        for day_offset, day_cnt in enumerate(day_vals):
            d_cell = ws_avail.cell(row=r_idx, column=11 + day_offset)
            d_cell.alignment = Alignment(horizontal="center", vertical="center")
            if day_cnt == 0:
                d_cell.fill = fill_bad
                d_cell.font = font_bad
            elif day_cnt < 24:
                d_cell.fill = fill_warn
                d_cell.font = font_warn

    _style_worksheet(ws_avail, header_fill_hex="14332B")

    wb.save(output_path)
    return output_path


TELEGRAM_MAX_MESSAGE_LEN = 4096
TELEGRAM_MAX_CAPTION_LEN = 1024
TELEGRAM_PT_COPY_BOX_MAX_LEN = 3900


def _plain_change_tag(change_label: str) -> str:
    if change_label in ("Baru tidak kirim", "Baru terlambat"):
        return "baru hari ini"
    if change_label in ("Masih tidak kirim", "Masih terlambat"):
        return "sejak kemarin"
    if change_label == "Membaik":
        return "membaik"
    if change_label == "Alat baru":
        return "alat baru"
    return ""


def _pt_local_block_label(row: StationReportRow) -> str:
    if row.estate == row.pt:
        return f"Blok {row.block}"
    return f"{row.estate} Blok {row.block}"


def _format_short_datetime_id(
    dt: datetime, reference_dt: datetime | None = None
) -> str:
    return f"{dt.day}/{dt.month}/{dt.year % 100:02d} {dt.hour:02d}.{dt.minute:02d} WIB"


def _format_telegram_problem_item(
    index: int,
    row: StationReportRow,
    check_time_wib: datetime,
) -> str:
    tag = _plain_change_tag(row.change_label)
    tag_suffix = f" (_{tag}_)" if tag else ""
    block_label = _pt_local_block_label(row)

    if row.last_timestamp_wib is None:
        status_line = f"Belum pernah kirim data{tag_suffix}"
        detail_line = "Data terakhir: belum ada"
    else:
        prefix = "Tidak kirim" if row.status == STATUS_OFFLINE else "Terlambat"
        status_line = f"{prefix} {row.duration_text}{tag_suffix}"
        last_str = _format_short_datetime_id(row.last_timestamp_wib, check_time_wib)
        tmat_part = (
            f" (TMAT {format_decimal_id(row.last_value_cm)} cm)"
            if row.last_value_cm is not None
            else ""
        )
        detail_line = f"Data terakhir: {last_str}{tmat_part}"

    return f"{index}. *{block_label}*\n   {status_line}\n   {detail_line}"


def _group_rows_by_pt(rows: list[StationReportRow]) -> list[dict[str, Any]]:
    grouped: dict[str, dict[str, Any]] = {}
    for row in rows:
        if row.pt not in grouped:
            grouped[row.pt] = {
                "pt": row.pt,
                "regions": [],
                "rows": [],
            }
        entry = grouped[row.pt]
        if row.region and row.region not in entry["regions"]:
            entry["regions"].append(row.region)
        entry["rows"].append(row)

    result: list[dict[str, Any]] = []
    for entry in grouped.values():
        pt_rows = entry["rows"]
        problems = get_problem_rows(pt_rows)
        aktif = sum(1 for r in pt_rows if r.status == STATUS_ACTIVE)
        terlambat = sum(1 for r in pt_rows if r.status == STATUS_LATE)
        tidak_kirim = sum(1 for r in pt_rows if r.status == STATUS_OFFLINE)
        region_label = ", ".join(entry["regions"]) or "-"
        result.append(
            {
                "pt": entry["pt"],
                "regions": entry["regions"],
                "region_label": region_label,
                "rows": pt_rows,
                "problems": problems,
                "total": len(pt_rows),
                "aktif": aktif,
                "terlambat": terlambat,
                "tidak_kirim": tidak_kirim,
            }
        )

    result.sort(key=lambda x: (-x["tidak_kirim"], -x["terlambat"], x["region_label"], x["pt"]))
    return result


def build_telegram_summary_message(
    check_time_wib: datetime,
    rows: list[StationReportRow],
    highlights: dict[str, list[StationReportRow]],
    dashboard_url: str,
    active_max_hours: float = 3.0,
) -> str:
    total_cnt = len(rows)
    aktif_cnt = sum(1 for r in rows if r.status == STATUS_ACTIVE)
    late_cnt = sum(1 for r in rows if r.status == STATUS_LATE)
    offline_cnt = sum(1 for r in rows if r.status == STATUS_OFFLINE)

    checked_str = format_datetime_id(check_time_wib)
    header = f"Ringkasan TMAT semua PT\n{checked_str}"

    recovered = highlights.get("recovered") or []
    recovered_line = ""
    if recovered:
        rec_names = ", ".join(r.subject_code for r in recovered)
        recovered_line = f"Kembali aktif: {rec_names}."

    pt_groups = _group_rows_by_pt(rows)
    problem_pts = [g for g in pt_groups if g["problems"]]

    if not problem_pts:
        parts = [
            header,
            f"Semua {total_cnt} alat aktif mengirim data. Tidak ada PT yang perlu dicek hari ini.",
        ]
        if recovered_line:
            parts.append(recovered_line)
        parts.append(f"Netra360: {dashboard_url}")
        return "\n\n".join(parts)[:TELEGRAM_MAX_MESSAGE_LEN]

    pt_lines: list[str] = [f"Perlu dicek ({len(problem_pts)} PT):"]
    for idx, g in enumerate(problem_pts, start=1):
        detail_parts = []
        if g["tidak_kirim"]:
            detail_parts.append(f"{g['tidak_kirim']} tidak kirim")
        if g["terlambat"]:
            detail_parts.append(f"{g['terlambat']} terlambat")
        pt_lines.append(f"{idx}. {g['pt']} ({g['region_label']}): {', '.join(detail_parts)}")

    summary_line = f"{aktif_cnt} dari {total_cnt} alat aktif."
    footer_lines = []
    if recovered_line:
        footer_lines.append(recovered_line)
    footer_lines.append("Pesan siap kirim per PT ada di bawah.")
    footer_lines.append(f"Netra360: {dashboard_url}")
    footer = "\n".join(footer_lines)

    parts = [header, summary_line, "\n".join(pt_lines), footer]

    full_text = "\n\n".join(parts)
    if len(full_text) <= TELEGRAM_MAX_MESSAGE_LEN:
        return full_text

    # Trim PT lines only if unusually long while keeping footer intact.
    kept_lines = [pt_lines[0]]
    for line in pt_lines[1:]:
        candidate_parts = [header, summary_line, "\n".join(kept_lines + [line, "..."]), footer]
        if len("\n\n".join(candidate_parts)) > TELEGRAM_MAX_MESSAGE_LEN:
            kept_lines.append("... lihat daftar PT lengkap pada lampiran Excel.")
            break
        kept_lines.append(line)

    trimmed_parts = [header, summary_line, "\n".join(kept_lines), footer]
    return "\n\n".join(trimmed_parts)[:TELEGRAM_MAX_MESSAGE_LEN]


def build_telegram_pt_message(
    check_time_wib: datetime,
    pt: str,
    pt_rows: list[StationReportRow],
    recovered_for_pt: list[StationReportRow],
    *,
    active_max_hours: float = 3.0,
    base_url: str = "https://datalab.netra360.id",
    org_id: str = "19",
    is_on_demand: bool = False,
) -> str:
    checked_str = format_datetime_id(check_time_wib)
    total_pt = len(pt_rows)
    aktif_pt = sum(1 for r in pt_rows if r.status == STATUS_ACTIVE)
    late_pt = sum(1 for r in pt_rows if r.status == STATUS_LATE)
    off_pt = sum(1 for r in pt_rows if r.status == STATUS_OFFLINE)
    problems = get_problem_rows(pt_rows)

    header = f"*Pantauan TMAT PT {pt}*\n{checked_str}"

    recovered_line = ""
    if recovered_for_pt:
        rec_names = ", ".join(_pt_local_block_label(r) for r in recovered_for_pt)
        recovered_line = f"Kembali aktif: {rec_names}."

    if not problems:
        waktu_teks = "saat ini" if is_on_demand else "hari ini"
        parts = [
            header,
            f"*Semua {total_pt} alat aktif mengirim data.* Tidak ada blok yang perlu dicek {waktu_teks}.",
        ]
        if recovered_line:
            parts.append(recovered_line)
        return "\n\n".join(parts)[:TELEGRAM_PT_COPY_BOX_MAX_LEN]

    if off_pt > 0 and late_pt == 0:
        intro_block = (
            f"*{off_pt} alat tidak kirim.* Mohon cek baterai, panel surya, atau sinyal di blok berikut:"
        )
    elif late_pt > 0 and off_pt == 0:
        intro_block = (
            f"*{late_pt} alat terlambat kirim.* Mohon pantau atau cek sinyal di blok berikut:"
        )
    else:
        intro_block = (
            f"*{len(problems)} alat perlu dicek ({off_pt} tidak kirim, {late_pt} terlambat).* "
            "Mohon cek baterai, panel surya, atau sinyal di blok berikut:"
        )

    footer_lines = []
    if recovered_line:
        footer_lines.append(recovered_line)
    footer_lines.append(f"Total PT {pt}: {aktif_pt} dari {total_pt} alat aktif.")
    footer = "\n".join(footer_lines)

    items = [
        _format_telegram_problem_item(idx, row, check_time_wib=check_time_wib)
        for idx, row in enumerate(problems, start=1)
    ]

    full_text = "\n\n".join([header, intro_block, "\n\n".join(items), footer])
    if len(full_text) <= TELEGRAM_PT_COPY_BOX_MAX_LEN:
        return full_text

    # Fit as many items as possible under copy-box limit so HTML wrapper stays under 4096 chars.
    kept_items: list[str] = []
    for idx, item in enumerate(items):
        remaining_after_this = len(items) - (idx + 1)
        reserve_notice = (
            f"... dan {remaining_after_this} alat lainnya. Lihat rincian lengkap pada file Excel terlampir."
            if remaining_after_this > 0
            else ""
        )
        candidate_blocks = [header, intro_block, "\n\n".join(kept_items + [item])]
        if reserve_notice:
            candidate_blocks.append(reserve_notice)
        candidate_blocks.append(footer)
        if len("\n\n".join(candidate_blocks)) > TELEGRAM_PT_COPY_BOX_MAX_LEN:
            break
        kept_items.append(item)

    remaining = len(items) - len(kept_items)
    if not kept_items:
        # Extreme fallback if even 1 item is huge.
        truncated = "\n\n".join(
            [
                header,
                intro_block,
                f"Daftar {len(items)} alat terlalu panjang untuk satu pesan. Lihat rincian lengkap pada file Excel terlampir.",
                footer,
            ]
        )
        return truncated[:TELEGRAM_PT_COPY_BOX_MAX_LEN]

    final_blocks = [header, intro_block, "\n\n".join(kept_items)]
    if remaining > 0:
        final_blocks.append(
            f"... dan {remaining} alat lainnya. Lihat rincian lengkap pada file Excel terlampir."
        )
    final_blocks.append(footer)
    return "\n\n".join(final_blocks)[:TELEGRAM_PT_COPY_BOX_MAX_LEN]


def build_telegram_pt_messages(
    check_time_wib: datetime,
    rows: list[StationReportRow],
    highlights: dict[str, list[StationReportRow]],
    *,
    active_max_hours: float = 3.0,
    base_url: str = "https://datalab.netra360.id",
    org_id: str = "19",
    filter_pt: str | None = None,
    include_all_pts: bool = False,
) -> list[dict[str, str]]:
    clean_filter = (filter_pt or "").strip().upper() or None
    recovered_by_pt: dict[str, list[StationReportRow]] = {}
    for row in highlights.get("recovered") or []:
        recovered_by_pt.setdefault(row.pt, []).append(row)

    messages: list[dict[str, str]] = []
    for group in _group_rows_by_pt(rows):
        pt_code = group["pt"]
        if clean_filter is not None:
            if pt_code.upper() != clean_filter:
                continue
        elif not include_all_pts and not group["problems"]:
            continue

        text = build_telegram_pt_message(
            check_time_wib=check_time_wib,
            pt=pt_code,
            pt_rows=group["rows"],
            recovered_for_pt=recovered_by_pt.get(pt_code, []),
            active_max_hours=active_max_hours,
            base_url=base_url,
            org_id=org_id,
            is_on_demand=clean_filter is not None,
        )
        messages.append({"pt": pt_code, "text": text})

    return messages


def build_telegram_unknown_pt_message(
    check_time_wib: datetime,
    requested_pt: str,
    available_pts: list[str],
) -> str:
    checked_str = format_datetime_id(check_time_wib)
    pts_text = ", ".join(sorted({pt.strip() for pt in available_pts if pt.strip()}))
    return (
        f'Kode PT "{requested_pt}" belum ditemukan\n'
        f"{checked_str}\n\n"
        "Sistem belum menemukan data untuk kode PT tersebut di Netra360.\n\n"
        "Kode PT yang tersedia saat ini:\n"
        f"{pts_text}\n\n"
        "Gunakan perintah /menu untuk memilih PT lewat tombol, atau ketik contoh /cek THIP."
    )[:TELEGRAM_MAX_MESSAGE_LEN]


def build_telegram_error_message(
    check_time_wib: datetime,
    error_message: str,
    dashboard_url: str,
    max_retries: int,
    schedule_time_label: str = "06.15 WIB",
) -> str:
    checked_str = format_datetime_id(check_time_wib)
    short_err = re.sub(r"\s+", " ", error_message).strip().replace("\u2014", "-")
    if len(short_err) > 240:
        short_err = short_err[:237] + "..."
    if not short_err:
        short_err = "Tidak ada rincian tambahan."

    return (
        "Data TMAT Netra360 gagal diambil\n"
        f"{checked_str}\n\n"
        f"Sistem sudah mencoba mengambil data {max_retries} kali, tetapi belum berhasil. "
        "Laporan otomatis belum bisa disusun.\n\n"
        "Yang dapat Anda lakukan sekarang:\n"
        "Pertama, buka dashboard Netra360 pada tautan di bawah untuk melihat tabel langsung.\n"
        "Kedua, jika halaman belum terbuka, tunggu 10 hingga 15 menit lalu coba lagi.\n"
        f"Ketiga, kirim perintah /cek di chat ini untuk mencoba ulang, atau tunggu jadwal pukul {schedule_time_label}.\n\n"
        f"Catatan teknis: {short_err}\n"
        f"Dashboard Netra360: {dashboard_url}"
    )[:TELEGRAM_MAX_MESSAGE_LEN]


def format_telegram_copy_box_html(pt_code: str, whatsapp_text: str) -> str:
    safe_pt = html.escape(pt_code.strip(), quote=False)
    safe_body = html.escape(whatsapp_text, quote=False)
    return (
        f"<b>PT {safe_pt}</b> (ketuk Salin lalu tempel ke WhatsApp)\n"
        f'<pre><code class="language-WhatsApp">{safe_body}</code></pre>'
    )


def format_telegram_summary_html(summary_text: str) -> str:
    lines = summary_text.split("\n", 1)
    safe_title = html.escape(lines[0], quote=False)
    if len(lines) == 1:
        return f"<b>{safe_title}</b>"
    safe_rest = html.escape(lines[1], quote=False)
    return f"<b>{safe_title}</b>\n{safe_rest}"


def build_telegram_progress_text(
    percent: int,
    detail: str,
    *,
    title: str = "Memperbarui data TMAT Netra360",
    status_line: str | None = None,
) -> str:
    clamped = max(0, min(100, int(percent)))
    filled = round(clamped / 10)
    bar = ("█" * filled) + ("░" * (10 - filled))
    progress_row = f"[{bar}] {status_line}" if status_line else f"[{bar}] {clamped}%"
    return f"{title}\n{progress_row}\n{detail}"


def build_telegram_document_caption(
    check_time_wib: datetime,
    rows: list[StationReportRow],
) -> str:
    total = len(rows)
    aktif = sum(1 for r in rows if r.status == STATUS_ACTIVE)
    late = sum(1 for r in rows if r.status == STATUS_LATE)
    off = sum(1 for r in rows if r.status == STATUS_OFFLINE)
    caption = (
        f"Lampiran data TMAT {format_date_id(check_time_wib)} "
        f"({total} alat: {aktif} aktif, {late} terlambat, {off} tidak kirim)."
    )
    return caption[:TELEGRAM_MAX_CAPTION_LEN]


def _extract_period_dates(
    check_time_wib: datetime,
    rows: list[StationReportRow],
) -> tuple[str, list[str]]:
    date_keys: list[str] = []
    for row in rows:
        if row.daily_counts_7d:
            date_keys = [d for d, _ in row.daily_counts_7d]
            break
    period_label = format_period_7d_id(check_time_wib, date_keys)
    return period_label, date_keys


def _format_daily_breakdown(daily_counts_7d: tuple[tuple[str, int], ...]) -> str:
    return ", ".join(f"{format_short_day_month_slash(d)}:{c}" for d, c in daily_counts_7d)


def build_telegram_availability_summary_message(
    check_time_wib: datetime,
    rows: list[StationReportRow],
) -> str:
    period_label, _ = _extract_period_dates(check_time_wib, rows)
    total_cnt = len(rows)
    tot_rec = sum(r.received_hours_7d for r in rows)
    tot_exp = sum(r.expected_hours_7d for r in rows)
    overall_pct = round((tot_rec / tot_exp) * 100.0, 1) if tot_exp else 0.0

    groups = _group_rows_by_pt(rows)
    pt_stats: list[dict[str, Any]] = []
    for g in groups:
        pt_rows = g["rows"]
        rec_pt = sum(r.received_hours_7d for r in pt_rows)
        exp_pt = sum(r.expected_hours_7d for r in pt_rows)
        pct_pt = round((rec_pt / exp_pt) * 100.0, 1) if exp_pt else 0.0
        incomplete_cnt = sum(1 for r in pt_rows if r.missing_hours_7d > 0)
        pt_stats.append(
            {
                "pt": g["pt"],
                "region_label": g["region_label"],
                "total": len(pt_rows),
                "incomplete": incomplete_cnt,
                "pct": pct_pt,
            }
        )

    incomplete_pts = [s for s in pt_stats if s["incomplete"] > 0]
    incomplete_pts.sort(key=lambda s: (s["pct"], -s["incomplete"], s["region_label"], s["pt"]))
    full_pts = sorted(s["pt"] for s in pt_stats if s["incomplete"] == 0)

    header = (
        "Ringkasan ketersediaan 7 hari semua PT\n"
        f"Periode: {period_label} (target 24 data/hari)"
    )
    overall_line = (
        f"Total {total_cnt} alat: {format_percent_id(overall_pct)} "
        f"({format_int_id(tot_rec)} dari {format_int_id(tot_exp)} data)."
    )

    if not incomplete_pts:
        return "\n\n".join(
            [
                header,
                overall_line,
                f"Semua {total_cnt} alat di semua PT lengkap 100% selama 7 hari terakhir.",
            ]
        )[:TELEGRAM_MAX_MESSAGE_LEN]

    pt_lines = [f"Perlu perhatian ({len(incomplete_pts)} PT):"]
    for idx, item in enumerate(incomplete_pts, start=1):
        pt_lines.append(
            f"{idx}. {item['pt']} ({item['region_label']}): {format_percent_id(item['pct'])} "
            f"({item['incomplete']} dari {item['total']} alat belum penuh)"
        )

    parts = [header, overall_line, "\n".join(pt_lines)]
    if full_pts:
        parts.append(f"Lengkap 100% ({len(full_pts)} PT): {', '.join(full_pts)}.")
    return "\n\n".join(parts)[:TELEGRAM_MAX_MESSAGE_LEN]


def build_telegram_availability_pt_message(
    check_time_wib: datetime,
    pt: str,
    pt_rows: list[StationReportRow],
) -> str:
    period_label, _ = _extract_period_dates(check_time_wib, pt_rows)
    total_pt = len(pt_rows)
    rec_pt = sum(r.received_hours_7d for r in pt_rows)
    exp_pt = sum(r.expected_hours_7d for r in pt_rows)
    pct_pt = round((rec_pt / exp_pt) * 100.0, 1) if exp_pt else 0.0

    incomplete = [r for r in pt_rows if r.missing_hours_7d > 0]
    incomplete.sort(key=lambda r: (r.availability_pct_7d, r.estate, r.block, r.station_name))
    full_cnt = total_pt - len(incomplete)

    header = (
        f"*Ketersediaan Data 7 Hari PT {pt}*\n"
        f"Periode: {period_label} (target 24 data/hari)"
    )

    if not incomplete:
        body = (
            f"*Semua {total_pt} alat lengkap 100%* "
            f"({format_int_id(rec_pt)} dari {format_int_id(exp_pt)} data).\n"
            "Tidak ada blok yang kehilangan data selama 7 hari terakhir."
        )
        return "\n\n".join([header, body])[:TELEGRAM_PT_COPY_BOX_MAX_LEN]

    if full_cnt > 0:
        count_line = f"*{len(incomplete)} dari {total_pt} alat* belum penuh ({full_cnt} alat lengkap 100%)."
    else:
        count_line = f"*{len(incomplete)} dari {total_pt} alat* belum penuh."

    summary_block = (
        f"*Ketersediaan PT {pt}: {format_percent_id(pct_pt)}* "
        f"({format_int_id(rec_pt)} dari {format_int_id(exp_pt)} data).\n"
        f"{count_line}"
    )
    intro_line = "Blok dengan data belum penuh:"
    footer = "Mohon cek kestabilan baterai, panel surya, atau sinyal pada blok di atas."

    items: list[str] = []
    for idx, row in enumerate(incomplete, start=1):
        pct_str = format_percent_id(row.availability_pct_7d)
        daily_str = _format_daily_breakdown(row.daily_counts_7d)
        item_lines = [
            f"{idx}. *{_pt_local_block_label(row)}*",
            f"   {pct_str} ({row.received_hours_7d}/{row.expected_hours_7d} data, _kurang {row.missing_hours_7d} jam_)",
        ]
        if daily_str:
            item_lines.append(f"   Per hari: {daily_str}")
        items.append("\n".join(item_lines))

    full_text = "\n\n".join([header, summary_block, intro_line, "\n\n".join(items), footer])
    if len(full_text) <= TELEGRAM_PT_COPY_BOX_MAX_LEN:
        return full_text

    kept_items: list[str] = []
    for idx, item in enumerate(items):
        remaining_after_this = len(items) - (idx + 1)
        reserve_notice = (
            f"... dan {remaining_after_this} alat lainnya. "
            "Lihat rincian lengkap pada Sheet Ketersediaan 7 Hari di lampiran Excel."
            if remaining_after_this > 0
            else ""
        )
        candidate_blocks = [header, summary_block, intro_line, "\n\n".join(kept_items + [item])]
        if reserve_notice:
            candidate_blocks.append(reserve_notice)
        candidate_blocks.append(footer)
        if len("\n\n".join(candidate_blocks)) > TELEGRAM_PT_COPY_BOX_MAX_LEN:
            break
        kept_items.append(item)

    remaining = len(items) - len(kept_items)
    if not kept_items:
        truncated = "\n\n".join(
            [
                header,
                summary_block,
                f"Daftar {len(items)} alat terlalu panjang untuk satu pesan. Lihat rincian lengkap pada Sheet Ketersediaan 7 Hari di lampiran Excel.",
                footer,
            ]
        )
        return truncated[:TELEGRAM_PT_COPY_BOX_MAX_LEN]

    final_blocks = [header, summary_block, intro_line, "\n\n".join(kept_items)]
    if remaining > 0:
        final_blocks.append(
            f"... dan {remaining} alat lainnya. Lihat rincian lengkap pada Sheet Ketersediaan 7 Hari di lampiran Excel."
        )
    final_blocks.append(footer)
    return "\n\n".join(final_blocks)[:TELEGRAM_PT_COPY_BOX_MAX_LEN]


def build_telegram_availability_pt_messages(
    check_time_wib: datetime,
    rows: list[StationReportRow],
    *,
    filter_pt: str | None = None,
    include_all_pts: bool = True,
) -> list[dict[str, str]]:
    clean_filter = (filter_pt or "").strip().upper() or None
    messages: list[dict[str, str]] = []
    for group in _group_rows_by_pt(rows):
        pt_code = group["pt"]
        pt_rows = group["rows"]
        if clean_filter is not None and pt_code.upper() != clean_filter:
            continue
        incomplete_cnt = sum(1 for r in pt_rows if r.missing_hours_7d > 0)
        if clean_filter is None and not include_all_pts and incomplete_cnt == 0:
            continue
        text = build_telegram_availability_pt_message(
            check_time_wib=check_time_wib,
            pt=pt_code,
            pt_rows=pt_rows,
        )
        messages.append({"pt": pt_code, "text": text})
    return messages


def build_database_snapshot_payload(
    check_time_wib: datetime,
    rows: list[StationReportRow],
    highlights: dict[str, list[StationReportRow]],
    dashboard_url: str,
    *,
    active_max_hours: float = 3.0,
    base_url: str = "https://datalab.netra360.id",
    org_id: str = "19",
    trigger_source: str = "github_actions",
) -> dict[str, Any]:
    recovered_by_pt: dict[str, list[StationReportRow]] = {}
    for row in highlights.get("recovered") or []:
        recovered_by_pt.setdefault(row.pt, []).append(row)

    groups = _group_rows_by_pt(rows)
    problems = get_problem_rows(rows)
    problem_pts = [g["pt"] for g in groups if g["problems"]]
    problem_stations = [r.subject_code for r in problems]

    summary_message = build_telegram_summary_message(
        check_time_wib=check_time_wib,
        rows=rows,
        highlights=highlights,
        dashboard_url=dashboard_url,
        active_max_hours=active_max_hours,
    )

    pt_messages: list[dict[str, Any]] = []
    for group in groups:
        pt_code = group["pt"]
        msg_text = build_telegram_pt_message(
            check_time_wib=check_time_wib,
            pt=pt_code,
            pt_rows=group["rows"],
            recovered_for_pt=recovered_by_pt.get(pt_code, []),
            active_max_hours=active_max_hours,
            base_url=base_url,
            org_id=org_id,
            is_on_demand=False,
        )
        pt_messages.append(
            {
                "pt": pt_code,
                "region": group["region_label"],
                "total": group["total"],
                "aktif": group["aktif"],
                "terlambat": group["terlambat"],
                "tidak_kirim": group["tidak_kirim"],
                "message_text": msg_text,
            }
        )

    stations_payload = [
        {
            "station_name": row.station_name,
            "imei": row.imei,
            "region": row.region,
            "pt": row.pt,
            "estate": row.estate,
            "block": row.block,
            "status": row.status,
            "change_label": row.change_label,
            "last_timestamp_wib": (
                row.last_timestamp_wib.isoformat() if row.last_timestamp_wib else ""
            ),
            "last_timestamp_str": row.last_timestamp_str,
            "age_hours": round(row.age_hours, 2) if row.age_hours is not None else "",
            "duration_text": row.duration_text,
            "last_value_cm": row.last_value_cm if row.last_value_cm is not None else "",
            "source_window": row.source_window,
        }
        for row in rows
    ]

    period_7d_label, dates_7d = _extract_period_dates(check_time_wib, rows)
    tot_rec_7d = sum(r.received_hours_7d for r in rows)
    tot_exp_7d = sum(r.expected_hours_7d for r in rows)
    overall_pct_7d = round((tot_rec_7d / tot_exp_7d) * 100.0, 1) if tot_exp_7d else 0.0
    avail_summary_message = build_telegram_availability_summary_message(check_time_wib, rows)

    avail_pt_messages: list[dict[str, Any]] = []
    for group in groups:
        pt_code = group["pt"]
        pt_rows = group["rows"]
        rec_pt = sum(r.received_hours_7d for r in pt_rows)
        exp_pt = sum(r.expected_hours_7d for r in pt_rows)
        pct_pt = round((rec_pt / exp_pt) * 100.0, 1) if exp_pt else 0.0
        incomplete_cnt = sum(1 for r in pt_rows if r.missing_hours_7d > 0)
        avail_msg = build_telegram_availability_pt_message(check_time_wib, pt_code, pt_rows)
        avail_pt_messages.append(
            {
                "pt": pt_code,
                "region": group["region_label"],
                "total": len(pt_rows),
                "complete_count": len(pt_rows) - incomplete_cnt,
                "incomplete_count": incomplete_cnt,
                "received_hours": rec_pt,
                "expected_hours": exp_pt,
                "availability_pct": pct_pt,
                "message_text": avail_msg,
            }
        )

    avail_stations_payload = [
        {
            "station_name": row.station_name,
            "imei": row.imei,
            "region": row.region,
            "pt": row.pt,
            "estate": row.estate,
            "block": row.block,
            "received_hours": row.received_hours_7d,
            "expected_hours": row.expected_hours_7d,
            "missing_hours": row.missing_hours_7d,
            "availability_pct": row.availability_pct_7d,
            "daily_counts": [cnt for _, cnt in row.daily_counts_7d],
        }
        for row in sorted(
            rows,
            key=lambda r: (r.availability_pct_7d, r.pt, r.estate, r.block, r.station_name),
        )
    ]

    return {
        "checked_at_wib": check_time_wib.isoformat(),
        "checked_at_label": format_datetime_id(check_time_wib),
        "trigger_source": trigger_source,
        "counts": {
            "total": len(rows),
            "aktif": sum(1 for r in rows if r.status == STATUS_ACTIVE),
            "terlambat": sum(1 for r in rows if r.status == STATUS_LATE),
            "tidak_kirim": sum(1 for r in rows if r.status == STATUS_OFFLINE),
        },
        "problem_pts": problem_pts,
        "problem_stations": problem_stations,
        "summary_message": summary_message,
        "pt_messages": pt_messages,
        "stations": stations_payload,
        "availability_7d": {
            "period_label": period_7d_label,
            "dates": dates_7d,
            "overall": {
                "total_stations": len(rows),
                "received_hours": tot_rec_7d,
                "expected_hours": tot_exp_7d,
                "pct": overall_pct_7d,
            },
            "summary_message": avail_summary_message,
            "pt_messages": avail_pt_messages,
            "stations": avail_stations_payload,
        },
    }
