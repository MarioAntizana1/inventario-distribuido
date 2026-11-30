#!/bin/sh
# Serie de auditoría en un único proyecto aislado, sin superponer cargas.
set -u
cd "$(dirname "$0")"
p=inventario-auditoria-lab
fail=0
r() {
  printf '\n=== %s ===\n' "$*"
  sh ejecutar-wsl.sh "$@" --proyecto "$p" --sin-build || fail=1
}
r E1 --repeticiones 3
r E2 --repeticiones 3
r E3 --variante caida --repeticiones 3
r E3 --variante lenta --repeticiones 3
r E5 --repeticiones 3
r E6 --repeticiones 3
for ciclo in 1 2 3; do
  case $ciclo in 1) orden='1 2 3';; 2) orden='2 3 1';; 3) orden='3 1 2';; esac
  for i in $orden; do r E4 --instancias "$i" --vus 50; done
done
exit "$fail"
