#!/bin/sh
# E4 con muestreo de recursos de alta frecuencia para atribuir el techo observado.
set -u
cd "$(dirname "$0")"
R='/mnt/d/Universidad 2026-2/Sistemas Distribuidos/Proyecto Final/07_Entrega/.build'
rm -f "$R/recursos-e4-fino.jsonl"
python3 "$R/muestrear_wsl.py" --salida "$R/recursos-e4-fino.jsonl" --duracion 420 --intervalo 2 &
sampler=$!
for i in 1 3 2; do
  sh ejecutar-wsl.sh E4 --proyecto inventario-auditoria-lab --instancias "$i" --vus 50 --sin-build || true
done
kill "$sampler" 2>/dev/null
wait "$sampler" 2>/dev/null
echo FIN_E4_FINO
