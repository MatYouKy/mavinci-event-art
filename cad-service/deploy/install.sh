#!/usr/bin/env bash
# Wizualizator na serwerze (VPS): środowisko Pythona i usługa PM2 „mavinci-cad”. Uruchamiany przez deploy.sh po wysłaniu
# katalogu cad-service. Nie zatrzymuje wdrożenia CRM — przy braku czegoś na serwerze wypisuje, co zrobić, i kończy się kodem 0.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 0
ENV_FILE="${MAVINCI_FRONTEND_ENV:-$(cd .. && pwd)/frontend/.env}"

# Python 3.10+ z modułem venv — na serwerze (root, apt) doinstalowywany jednorazowo.
apt_install() {
  if [ "$(id -u)" = "0" ] && command -v apt-get >/dev/null 2>&1; then
    echo "📦 Wizualizator: instaluję $* (apt, jednorazowo)…"
    DEBIAN_FRONTEND=noninteractive apt-get update -qq >/dev/null \
      && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null
  else
    return 1
  fi
}
if ! command -v python3 >/dev/null 2>&1 && ! apt_install python3 python3-venv; then
  echo "⚠️  Wizualizator: brak python3 na serwerze — zainstaluj: sudo apt install python3 python3-venv"
  exit 0
fi
if ! python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'; then
  echo "⚠️  Wizualizator wymaga Pythona 3.10 lub nowszego (na serwerze: $(python3 --version 2>&1)) — zainstaluj nowszy python3 i python3-venv."
  exit 0
fi
if [ ! -x .venv/bin/python ]; then
  if ! python3 -m venv .venv >/dev/null 2>&1; then
    rm -rf .venv  # Debian/Ubuntu bez python3-venv zostawia niepełny katalog
    if ! { apt_install python3-venv && python3 -m venv .venv; }; then
      rm -rf .venv
      echo "⚠️  Wizualizator: nie udało się utworzyć środowiska Pythona — zainstaluj: sudo apt install python3-venv"
      exit 0
    fi
  fi
fi
REQ_HASH="$(sha256sum requirements-server.txt | cut -c1-16)"
if [ "$(cat .venv/.requirements 2>/dev/null)" != "$REQ_HASH" ]; then
  echo "📦 Wizualizator: instaluję biblioteki Pythona…"
  if .venv/bin/python -m pip install --quiet --upgrade pip && .venv/bin/python -m pip install --quiet -r requirements-server.txt; then
    echo "$REQ_HASH" > .venv/.requirements
  else
    echo "⚠️  Wizualizator: instalacja bibliotek nie powiodła się — usługa zostaje w poprzedniej wersji."
    exit 0
  fi
fi
# Token wspólny dla CRM i usługi: gdy go nie ma w .env CRM, losowany i dopisywany (wartość nigdzie się nie wyświetla).
if ! grep -q '^[[:space:]]*MAVINCI_CAD_TOKEN=.\+' "$ENV_FILE" 2>/dev/null; then
  if [ -f "$ENV_FILE" ] && [ -w "$ENV_FILE" ]; then
    TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
    printf '\nMAVINCI_CAD_TOKEN=%s\n' "$TOKEN" >> "$ENV_FILE"
    unset TOKEN
    echo "🔑 Wizualizator: dopisano MAVINCI_CAD_TOKEN do $ENV_FILE (CRM wczyta go przy przeładowaniu)."
  else
    echo "⚠️  Wizualizator: brak pliku $ENV_FILE — nie ma gdzie zapisać tokenu MAVINCI_CAD_TOKEN."
    exit 0
  fi
fi
# nginx: limity wysyłania i czasu odpowiedzi (zmiana ręczna — skrypt tylko pokazuje obecne ustawienia).
if command -v nginx >/dev/null 2>&1; then
  LIMITS="$(nginx -T 2>/dev/null | grep -E '^[[:space:]]*(client_max_body_size|proxy_read_timeout|proxy_send_timeout)[[:space:]]' \
    | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*;.*$//' | sort -u | tr '\n' ',' | sed 's/,$//')"
  echo "ℹ️  nginx: ${LIMITS:-bez własnych ustawień (domyślnie 1m i 60s)}. Modele do 250 MB: client_max_body_size 260m; proxy_read_timeout 900s; proxy_send_timeout 900s;"
fi
pm2 startOrReload deploy/ecosystem.config.cjs --update-env >/dev/null && pm2 save >/dev/null 2>&1
for _ in 1 2 3 4 5; do
  if HEALTH="$(curl -fsS --max-time 3 http://127.0.0.1:8765/v1/zdrowie 2>/dev/null)"; then
    MISSING="$(printf '%s' "$HEALTH" | .venv/bin/python -c 'import json, sys; print(" ".join(json.load(sys.stdin).get("brak", [])))' 2>/dev/null)"
    if [ -n "$MISSING" ]; then
      echo "⚠️  Wizualizator działa, ale brakuje bibliotek: $MISSING — „Przelicz” się nie uda. Usuń .venv/.requirements i wdróż ponownie."
    else
      echo "✅ Wizualizator działa (mavinci-cad, 127.0.0.1:8765)."
    fi
    exit 0
  fi
  sleep 2
done
echo "⚠️  Wizualizator nie odpowiada — sprawdź: pm2 logs mavinci-cad --lines 50"
exit 0
