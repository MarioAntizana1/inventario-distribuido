#!/bin/sh
# Abre un quick tunnel temporal de Cloudflare hacia la URL indicada, reintentando si hay límite.
# Uso: abrir-tunel.sh [http://127.0.0.1:19080] [/tmp/tunel-url.txt]
set -u
OBJETIVO="${1:-http://127.0.0.1:19080}"
SALIDA="${2:-/tmp/tunel-url.txt}"
CF="${CLOUDFLARED:-/tmp/inventario-auditoria-tools/cloudflared}"
LOG=$(mktemp)
i=0
while [ "$i" -lt 6 ]; do
  i=$((i + 1))
  echo "intento $i hacia $OBJETIVO" >&2
  : > "$LOG"
  "$CF" tunnel --no-autoupdate --url "$OBJETIVO" > "$LOG" 2>&1 &
  pid=$!
  j=0
  while [ "$j" -lt 40 ]; do
    j=$((j + 1))
    url=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOG" 2>/dev/null | head -n 1)
    if [ -n "$url" ]; then
      printf '%s\n' "$url" > "$SALIDA"
      echo "$url"
      wait "$pid"
      exit 0
    fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 1
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  sleep 20
done
echo "no se pudo crear el túnel" >&2
exit 1
