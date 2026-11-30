#!/bin/sh
# Utiliza exclusivamente el socket local indicado; no ejecuta comandos del host Debian de la LAN.
set -eu
cd "$(dirname "$0")/.."
TOOLS=${INVENTARIO_TOOLS:-/tmp/inventario-auditoria-tools}
export DOCKER_HOST=unix:///tmp/inventario-auditoria-podman.sock
export DOCKER_BUILDKIT=0
# El adaptador proporciona solo 'docker compose'; el runner valida DOCKER_HOST.
mkdir -p "$TOOLS/bin"
cat > "$TOOLS/bin/docker" <<'EOF'
#!/bin/sh
set -eu
[ "$1" = compose ] || exit 64
shift
export COMPOSE_BAKE=false COMPOSE_PARALLEL_LIMIT=1
exec "$(dirname "$0")/../docker-compose" "$@"
EOF
chmod +x "$TOOLS/bin/docker"
export PATH="$TOOLS/bin:$TOOLS:$PATH"
CRED="$TOOLS/lab.env"
if [ ! -f "$CRED" ]; then
  (umask 077; printf 'POSTGRES_PASSWORD=%s\n' "$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')" > "$CRED")
fi
# Solo usa un archivo creado por los scripts de este laboratorio, no el .env de despliegue.
. "$CRED"
export POSTGRES_PASSWORD
exec python3 pruebas/ejecutar.py "$@"
