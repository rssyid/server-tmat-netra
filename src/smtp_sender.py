from __future__ import annotations

import logging
import smtplib
import time
from email.message import EmailMessage
from pathlib import Path

logger = logging.getLogger(__name__)


def send_via_smtp(
    host: str,
    port: int,
    user: str,
    password: str,
    sender: str,
    to_addrs: list[str],
    cc_addrs: list[str],
    subject: str,
    html_body: str,
    attachment_path: Path | None = None,
    plain_body: str | None = None,
    max_retries: int = 2,
    retry_delay: int = 5,
) -> None:
    if not host or not user or not password:
        raise ValueError("Konfigurasi SMTP (SMTP_HOST, SMTP_USER, SMTP_PASSWORD) belum lengkap.")
    if not to_addrs:
        raise ValueError("Daftar penerima REPORT_TO kosong.")

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender or user
    msg["To"] = ", ".join(to_addrs)
    if cc_addrs:
        msg["Cc"] = ", ".join(cc_addrs)

    fallback_text = (
        plain_body
        or "Laporan harian TMAT Netra360 tersedia pada tampilan HTML dan lampiran Excel."
    )
    msg.set_content(fallback_text)
    msg.add_alternative(html_body, subtype="html")

    if attachment_path and attachment_path.exists():
        data = attachment_path.read_bytes()
        msg.add_attachment(
            data,
            maintype="application",
            subtype="vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            filename=attachment_path.name,
        )

    all_recipients = to_addrs + cc_addrs
    attempts = max(1, max_retries)
    last_exc: Exception | None = None

    for attempt in range(1, attempts + 1):
        try:
            with smtplib.SMTP(host, port, timeout=30) as server:
                server.starttls()
                server.login(user, password)
                server.send_message(msg, from_addr=user, to_addrs=all_recipients)
            return
        except Exception as exc:
            last_exc = exc
            logger.warning("Pengiriman SMTP gagal (percobaan %d/%d): %s", attempt, attempts, exc)
            if attempt < attempts and retry_delay > 0:
                time.sleep(retry_delay)

    raise RuntimeError(f"Pengiriman SMTP gagal setelah {attempts} percobaan: {last_exc}") from last_exc
