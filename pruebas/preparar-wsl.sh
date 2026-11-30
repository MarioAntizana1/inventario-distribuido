#!/bin/sh
# Instala herramientas de usuario únicamente en /tmp; requiere Podman ya disponible.
set -eu
mkdir -p /tmp/inventario-auditoria-tools
cd /tmp/inventario-auditoria-tools
c=https://github.com/docker/compose/releases/download/v2.39.4
curl -fsSLo docker-compose "$c/docker-compose-linux-x86_64"
curl -fsSLo compose.sha256 "$c/docker-compose-linux-x86_64.sha256"
test "$(awk '{print $1}' compose.sha256)" = "$(sha256sum docker-compose | cut -d ' ' -f1)"
chmod +x docker-compose
./docker-compose version
k=https://github.com/grafana/k6/releases/download/v2.4.0
curl -fsSLo k6.tar.gz "$k/k6-v2.4.0-linux-amd64.tar.gz"
curl -fsSLo k6.sha256 "$k/k6-v2.4.0-checksums.txt"
expected=$(awk '/k6-v2.4.0-linux-amd64.tar.gz/{print $1}' k6.sha256)
test "$expected" = "$(sha256sum k6.tar.gz | cut -d ' ' -f1)"
tar -xzf k6.tar.gz --strip-components=1 k6-v2.4.0-linux-amd64/k6
./k6 version
