#!/usr/bin/env bash
# Kirim ringkasan "perlu dicek" ke nomor WhatsApp yang diizinkan.
# Dipanggil cron pukul 07.15 dan 16.15 WIB. WA_DRY=1 untuk uji tanpa mengirim.
# Kalau gagal, kirim notifikasi ke Telegram.
set -euo pipefail

cd /home/ubuntu/tmat-monitor
LOG_PREFIX="$(date '+%Y-%m-%d %H:%M:%S')"
HERMES="/home/ubuntu/.local/bin/hermes"

catat_gagal() {
    echo "$LOG_PREFIX GAGAL: $1" >&2
    if [ "${WA_DRY:-0}" = "1" ]; then
        echo "[notifikasi telegram] $1"
        return 0
    fi
    printf 'Gagal kirim ringkasan TMAT ke WhatsApp pukul %s.\n%s\n' \
        "$(date '+%d/%m/%Y %H:%M') WIB" "$1" \
        | "$HERMES" send --to telegram \
        || echo "$LOG_PREFIX notifikasi Telegram juga gagal" >&2
}

KELUAR=0
TEKS="$(.venv/bin/python wa_harian.py 2>&1)" || KELUAR=$?
if [ "$KELUAR" != "0" ]; then
    # kode 1 berarti memang tidak ada yang perlu dicek, bukan kegagalan
    if [ "$KELUAR" = "1" ]; then
        echo "$LOG_PREFIX tidak ada yang perlu dicek, tidak mengirim"
        exit 0
    fi
    catat_gagal "wa_harian.py keluar kode $KELUAR: $TEKS"
    exit 1
fi

if [ "${WA_DRY:-0}" = "1" ]; then
    echo "$TEKS"
    exit 0
fi

DAFTAR="${WA_NOMOR:-$(grep '^WHATSAPP_ALLOWED_USERS=' /home/ubuntu/.hermes/.env \
    | cut -d= -f2 | tr -d ' ' | tr ',' ' ')}"
read -ra NOMOR_LIST <<<"$DAFTAR"
if [ "${#NOMOR_LIST[@]}" = "0" ]; then
    catat_gagal "WHATSAPP_ALLOWED_USERS kosong"
    exit 1
fi

GAGAL=0
for NOMOR in "${NOMOR_LIST[@]}"; do
    [ -z "$NOMOR" ] && continue
    HASIL=""
    TERKIRIM=0
    for COBA in 1 2 3; do
        HASIL="$("$HERMES" send --to "whatsapp:$NOMOR" --json <<<"$TEKS" 2>&1 || true)"
        if printf '%s' "$HASIL" | grep -q '"success": *true'; then
            echo "$LOG_PREFIX terkirim ke $NOMOR (percobaan $COBA)"
            TERKIRIM=1
            break
        fi
        echo "$LOG_PREFIX gagal ke $NOMOR percobaan $COBA: $(printf '%s' "$HASIL" | tr '\n' ' ' | cut -c1-200)" >&2
        [ "$COBA" -lt 3 ] && sleep 20
    done
    if [ "$TERKIRIM" = "0" ]; then
        GAGAL=1
        catat_gagal "kirim WhatsApp ke $NOMOR gagal 3 kali: $(printf '%s' "$HASIL" | tr '\n' ' ' | cut -c1-300)"
    fi
done
exit $GAGAL
