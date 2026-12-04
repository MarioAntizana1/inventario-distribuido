#!/bin/sh
# Descarga cloudflared verificando el sha256 publicado por el repositorio oficial.
set -eu
d=/tmp/inventario-auditoria-tools
mkdir -p "$d"
cd "$d"
[ -x cloudflared ] && { ./cloudflared --version; exit 0; }
url=$(python3 -c "
import json,urllib.request
with urllib.request.urlopen('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', timeout=20) as r:
    d = json.load(r)
for a in d['assets']:
    if a['name'] == 'cloudflared-linux-amd64':
        print(a['browser_download_url']); print(a['digest'].split(':',1)[1])
" | tr '\n' ' ')
set -- $url
curl -fsSLo cloudflared "$1"
echo "$2  cloudflared" | sha256sum -c -
chmod +x cloudflared
./cloudflared --version
