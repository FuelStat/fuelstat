#!/usr/bin/env bash
# Rundgang im Browser (#230): API und PHP starten, Admin anlegen, tests/e2e/rundgang.js ausführen.
# Braucht DATABASE_URL auf eine Datenbank mit dem Schema aus backend/database/postgres_init.sql, Node, PHP,
# und playwright + axe-core (CI: npm install --no-save playwright axe-core; lokal vorinstalliert).
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?DATABASE_URL fehlt}"
API_PORT="${API_PORT:-3100}"
WEB_PORT="${WEB_PORT:-8100}"
LOG="${LOG_DIR:-$(mktemp -d)}"
export JWT_SECRET="${JWT_SECRET:-rundgang-jwt-secret-0123456789abcdef}" NOTIFICATIONS_ENABLED=false RATE_LIMIT_STORE=memory \
  REGISTER_LIMIT_PER_HOUR=1000 REGISTER_LIMIT_PER_DAY=1000 RATE_LIMIT_API_PER_MINUTE=100000 ACCOUNT_CLEANUP_ENABLED=false PORT="$API_PORT"
API="http://127.0.0.1:$API_PORT/api/v1"

starte_api() {
  # exec: die PID gehört dann zu Node selbst, kill beendet die API wirklich (sonst bliebe die alte auf dem Port)
  (cd backend && exec node src/server.js > "$LOG/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 50); do curl -fs "$API/health" > /dev/null && return 0; sleep 0.2; done
  cat "$LOG/api.log"; exit 1
}
aufraeumen() { kill "${API_PID:-0}" "${PHP_PID:-0}" 2> /dev/null || true; }
trap aufraeumen EXIT

starte_api
ADMIN_EMAIL="admin-$(date +%s)@example.test"
ADMIN_ID=$(curl -fs -X POST "$API/auth/register" -H 'content-type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"Passwort123\",\"acceptTerms\":true}" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).user.id))')
kill "$API_PID"; wait "$API_PID" 2> /dev/null || true
export ADMIN_USER_IDS="$ADMIN_ID"
starte_api

(BIAZU_API_BASE_URL="$API" exec php -S "127.0.0.1:$WEB_PORT" > "$LOG/php.log" 2>&1) &
PHP_PID=$!
sleep 1

# SKRIPT=tests/e2e/startseite-bilder.js nimmt stattdessen die Screenshots für die Startseite auf
BASE="http://127.0.0.1:$WEB_PORT/" API="$API" ADMIN_EMAIL="$ADMIN_EMAIL" node "${SKRIPT:-tests/e2e/rundgang.js}"
