#!/bin/sh
# Repeticiones adicionales de E4 con muestreo de recursos a 2 s.
set -u
cd "$(dirname "$0")"
R='/mnt/d/Universidad 2026-2/Sistemas Distribuidos/Proyecto Final/07_Entrega/.build'
rm -f "$R/recursos-e4-fino2.jsonl"
python3 "$R/muestrear_wsl.py" --salida "$R/recursos-e4-fino2.jsonl" --duracion 780 --intervalo 1 & 
sampler=$!
for i in 1 2 3 1 2 3; do
  sh ejecutar-wsl.sh E4 --proyecto inventario-auditoria-lab --instancias "$i" --vus 50 --sin-build || true
done
kill "$sampler" 2>/dev/null
wait "$sampler" 2>/dev/null
echo FIN_E4_RECURSOS
