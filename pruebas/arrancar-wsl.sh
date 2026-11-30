#!/bin/sh
# Para el laboratorio WSL, con el socket Podman local ya iniciado. No usa el servidor LAN.
set -eu
cd "$(dirname "$0")/.."
TOOLS=${INVENTARIO_TOOLS:-/tmp/inventario-auditoria-tools}
export DOCKER_HOST=unix:///tmp/inventario-auditoria-podman.sock
export DOCKER_BUILDKIT=0 COMPOSE_BAKE=false COMPOSE_PARALLEL_LIMIT=1
export BIND_HOST=127.0.0.1 HTTP_PORT=19080
CRED=/tmp/inventario-auditoria-tools/lab.env
if [ ! -f "$CRED" ]; then
  (umask 077; printf 'POSTGRES_PASSWORD=%s\n' "$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')" > "$CRED")
fi
exec "$TOOLS/docker-compose" --project-name inventario-auditoria --env-file "$CRED" -f docker-compose.yml -f compose.lab.yml "$@"
