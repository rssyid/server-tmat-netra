from __future__ import annotations

import logging
import time
from typing import Any

import requests

logger = logging.getLogger(__name__)


def _sanitize_secret(text: str, secret: str) -> str:
    if not secret:
        return text
    return text.replace(secret, "***")


def push_snapshot_to_sheets(
    web_app_url: str,
    ingest_secret: str,
    payload: dict[str, Any],
    *,
    max_retries: int = 2,
    retry_delay: float = 5.0,
    timeout: float = 30.0,
) -> dict[str, Any]:
    clean_url = web_app_url.strip()
    clean_secret = ingest_secret.strip()
    if not clean_url:
        raise ValueError("Konfigurasi GAS_WEB_APP_URL kosong.")
    if not clean_secret:
        raise ValueError("Konfigurasi GAS_INGEST_SECRET kosong.")

    body = dict(payload)
    body["action"] = "ingest_tmat"
    body["secret"] = clean_secret

    attempts = max(1, max_retries)
    last_exc: Exception | None = None

    for attempt in range(1, attempts + 1):
        try:
            resp = requests.post(
                clean_url,
                json=body,
                timeout=timeout,
                allow_redirects=True,
            )

            try:
                parsed = resp.json()
            except ValueError:
                parsed = None

            if resp.status_code == 200 and isinstance(parsed, dict) and parsed.get("ok") is True:
                return parsed

            if isinstance(parsed, dict):
                err_text = _sanitize_secret(str(parsed.get("error") or resp.text), clean_secret).strip()
            else:
                err_text = _sanitize_secret(str(resp.text or ""), clean_secret).strip()

            if len(err_text) > 300:
                err_text = err_text[:297] + "..."

            if 400 <= resp.status_code < 500 or (
                isinstance(parsed, dict) and str(parsed.get("error", "")).lower() == "unauthorized"
            ):
                raise RuntimeError(
                    f"Sinkronisasi Google Sheets ditolak (HTTP {resp.status_code}): {err_text}"
                )

            raise RuntimeError(
                f"Respons Google Sheets tidak valid (HTTP {resp.status_code}): {err_text}"
            )

        except requests.RequestException as exc:
            sanitized = _sanitize_secret(str(exc), clean_secret)
            last_exc = RuntimeError(f"Koneksi Google Sheets gagal: {sanitized}")
            logger.warning(
                "Sinkronisasi Google Sheets gagal (percobaan %d/%d): %s",
                attempt,
                attempts,
                sanitized,
            )
            if attempt < attempts and retry_delay > 0:
                time.sleep(retry_delay)
        except RuntimeError as exc:
            sanitized = _sanitize_secret(str(exc), clean_secret)
            last_exc = RuntimeError(sanitized)
            if sanitized.startswith("Sinkronisasi Google Sheets ditolak"):
                raise last_exc from exc
            logger.warning(
                "Sinkronisasi Google Sheets gagal (percobaan %d/%d): %s",
                attempt,
                attempts,
                sanitized,
            )
            if attempt < attempts and retry_delay > 0:
                time.sleep(retry_delay)

    raise RuntimeError(
        f"Sinkronisasi Google Sheets gagal setelah {attempts} percobaan: {last_exc}"
    ) from last_exc
