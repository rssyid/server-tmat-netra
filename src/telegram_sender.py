from __future__ import annotations

import logging
import time
from pathlib import Path
from typing import Any, Callable

import requests

logger = logging.getLogger(__name__)

TELEGRAM_API_BASE = "https://api.telegram.org"


def _sanitize_token(text: str, bot_token: str) -> str:
    if not bot_token:
        return text
    return text.replace(bot_token, "***")


def _post_with_retry(
    url: str,
    bot_token: str,
    *,
    json_payload: dict[str, Any] | None = None,
    data: dict[str, Any] | None = None,
    files_factory: Callable[[], dict[str, Any]] | None = None,
    max_retries: int = 2,
    retry_delay: float = 5.0,
    timeout: float = 30.0,
) -> dict[str, Any]:
    attempts = max(1, max_retries)
    last_exc: Exception | None = None

    for attempt in range(1, attempts + 1):
        try:
            files = files_factory() if files_factory is not None else None
            resp = requests.post(
                url,
                json=json_payload,
                data=data,
                files=files,
                timeout=timeout,
            )

            try:
                body = resp.json()
            except ValueError:
                body = {}

            if resp.status_code == 200 and body.get("ok") is True:
                return body

            desc = _sanitize_token(str(body.get("description") or resp.text or ""), bot_token).strip()
            if len(desc) > 300:
                desc = desc[:297] + "..."
            msg = f"HTTP {resp.status_code}: {desc}" if desc else f"HTTP {resp.status_code}"

            if resp.status_code == 429:
                retry_after = body.get("parameters", {}).get("retry_after", 0)
                wait_sec = max(float(retry_delay), float(retry_after or 0))
                last_exc = RuntimeError(msg)
                logger.warning(
                    "Telegram membatasi laju kirim (percobaan %d/%d): %s",
                    attempt,
                    attempts,
                    msg,
                )
                if attempt < attempts and wait_sec > 0:
                    time.sleep(wait_sec)
                continue

            if 400 <= resp.status_code < 500:
                raise RuntimeError(f"Permintaan Telegram ditolak: {msg}")

            raise RuntimeError(f"Server Telegram bermasalah: {msg}")

        except requests.RequestException as exc:
            sanitized = _sanitize_token(str(exc), bot_token)
            last_exc = RuntimeError(f"Koneksi Telegram gagal: {sanitized}")
            logger.warning(
                "Pengiriman Telegram gagal (percobaan %d/%d): %s",
                attempt,
                attempts,
                sanitized,
            )
            if attempt < attempts and retry_delay > 0:
                time.sleep(retry_delay)
        except RuntimeError as exc:
            sanitized = _sanitize_token(str(exc), bot_token)
            last_exc = RuntimeError(sanitized)
            if sanitized.startswith("Permintaan Telegram ditolak:"):
                raise last_exc from exc
            logger.warning(
                "Pengiriman Telegram gagal (percobaan %d/%d): %s",
                attempt,
                attempts,
                sanitized,
            )
            if attempt < attempts and retry_delay > 0:
                time.sleep(retry_delay)

    raise RuntimeError(
        f"Pengiriman Telegram gagal setelah {attempts} percobaan: {last_exc}"
    ) from last_exc


def send_telegram_messages(
    bot_token: str,
    chat_ids: list[str],
    messages: list[str | dict[str, Any]],
    *,
    parse_mode: str | None = None,
    disable_web_page_preview: bool = True,
    delay_between_messages: float = 0.5,
    max_retries: int = 2,
    retry_delay: float = 5.0,
    timeout: float = 30.0,
) -> int:
    clean_token = bot_token.strip()
    clean_chats = [cid.strip() for cid in chat_ids if cid.strip()]

    normalized_msgs: list[tuple[str, str | None]] = []
    for item in messages:
        if isinstance(item, dict):
            msg_text = str(item.get("text") or "")
            msg_mode = item.get("parse_mode", parse_mode)
        else:
            msg_text = str(item or "")
            msg_mode = parse_mode
        if msg_text.strip():
            normalized_msgs.append((msg_text, str(msg_mode).strip() if msg_mode else None))

    if not clean_token:
        raise ValueError("Konfigurasi TELEGRAM_BOT_TOKEN kosong.")
    if not clean_chats:
        raise ValueError("Konfigurasi TELEGRAM_CHAT_ID kosong.")
    if not normalized_msgs:
        return 0

    url = f"{TELEGRAM_API_BASE}/bot{clean_token}/sendMessage"
    total_ops = len(clean_chats) * len(normalized_msgs)
    sent_count = 0

    for chat_id in clean_chats:
        for msg_text, msg_mode in normalized_msgs:
            payload: dict[str, Any] = {
                "chat_id": chat_id,
                "text": msg_text,
                "disable_web_page_preview": disable_web_page_preview,
            }
            if msg_mode:
                payload["parse_mode"] = msg_mode
            _post_with_retry(
                url,
                clean_token,
                json_payload=payload,
                max_retries=max_retries,
                retry_delay=retry_delay,
                timeout=timeout,
            )
            sent_count += 1
            if delay_between_messages > 0 and sent_count < total_ops:
                time.sleep(delay_between_messages)

    return sent_count


def send_telegram_document(
    bot_token: str,
    chat_ids: list[str],
    file_path: Path,
    caption: str = "",
    *,
    max_retries: int = 2,
    retry_delay: float = 5.0,
    timeout: float = 60.0,
) -> int:
    clean_token = bot_token.strip()
    clean_chats = [cid.strip() for cid in chat_ids if cid.strip()]

    if not clean_token:
        raise ValueError("Konfigurasi TELEGRAM_BOT_TOKEN kosong.")
    if not clean_chats:
        raise ValueError("Konfigurasi TELEGRAM_CHAT_ID kosong.")
    if not file_path.is_file():
        raise FileNotFoundError(f"File lampiran tidak ditemukan: {file_path}")

    file_bytes = file_path.read_bytes()
    file_name = file_path.name
    safe_caption = caption[:1024]
    url = f"{TELEGRAM_API_BASE}/bot{clean_token}/sendDocument"

    sent_count = 0
    for chat_id in clean_chats:
        _post_with_retry(
            url,
            clean_token,
            data={"chat_id": chat_id, "caption": safe_caption},
            files_factory=lambda: {
                "document": (
                    file_name,
                    file_bytes,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
            max_retries=max_retries,
            retry_delay=retry_delay,
            timeout=timeout,
        )
        sent_count += 1

    return sent_count


def edit_telegram_message(
    bot_token: str,
    chat_id: str,
    message_id: int,
    text: str,
    *,
    parse_mode: str | None = None,
    reply_markup: dict[str, Any] | None = None,
    disable_web_page_preview: bool = True,
    timeout: float = 15.0,
) -> bool:
    clean_token = bot_token.strip()
    clean_chat = str(chat_id).strip()
    if not clean_token or not clean_chat or not message_id or not text.strip():
        return False

    url = f"{TELEGRAM_API_BASE}/bot{clean_token}/editMessageText"
    payload: dict[str, Any] = {
        "chat_id": clean_chat,
        "message_id": int(message_id),
        "text": text[:4096],
        "disable_web_page_preview": disable_web_page_preview,
    }
    if parse_mode:
        payload["parse_mode"] = parse_mode
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup

    try:
        resp = requests.post(url, json=payload, timeout=timeout)
        body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
        if resp.status_code == 200 and body.get("ok") is True:
            return True
        desc = _sanitize_token(str(body.get("description") or resp.text or ""), clean_token)
        logger.warning("Gagal memperbarui progres Telegram (HTTP %s): %s", resp.status_code, desc[:200])
        return False
    except Exception as exc:
        logger.warning(
            "Gagal memperbarui progres Telegram: %s",
            _sanitize_token(str(exc), clean_token),
        )
        return False


def send_telegram_chat_action(
    bot_token: str,
    chat_id: str,
    action: str = "typing",
    *,
    timeout: float = 10.0,
) -> bool:
    clean_token = bot_token.strip()
    clean_chat = str(chat_id).strip()
    if not clean_token or not clean_chat:
        return False

    url = f"{TELEGRAM_API_BASE}/bot{clean_token}/sendChatAction"
    try:
        resp = requests.post(
            url,
            json={"chat_id": clean_chat, "action": action},
            timeout=timeout,
        )
        body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
        if resp.status_code == 200 and body.get("ok") is True:
            return True
        desc = _sanitize_token(str(body.get("description") or resp.text or ""), clean_token)
        logger.warning("Gagal mengirim chatAction Telegram (HTTP %s): %s", resp.status_code, desc[:200])
        return False
    except Exception as exc:
        logger.warning(
            "Gagal mengirim chatAction Telegram: %s",
            _sanitize_token(str(exc), clean_token),
        )
        return False
