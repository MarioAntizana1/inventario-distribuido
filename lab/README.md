# Laboratorio nativo Windows (prueba de integración)

Valida el backend con PostgreSQL real de forma complementaria a Docker Compose y k6. **No recrea la red de contenedores ni mide balanceo, disponibilidad del proxy o escalabilidad.** Los tests llaman directamente dos instancias Node y un secundario; una simulación de caída termina únicamente procesos iniciados por la propia corrida. La suite crea un clúster PostgreSQL nuevo y usa `127.0.0.1` en todos los componentes. No consulta el servidor LAN ni usa una base de datos existente.

Requisitos: node 20+ recomendado en Windows x64, PowerShell, `tar` y acceso HTTPS a NPM. El bootstrap descarga PostgreSQL 16.16 empaquetado por `@embedded-postgres/windows-x64`, k6 v2.4.0 y Nginx/Windows 1.28.2. La suite solo usa PostgreSQL y Node (k6/Nginx quedan disponibles para comprobaciones manuales aparte). Se verifica la integridad publicada por NPM y la huella SHA-256 de k6.

Desde la raíz del código, en PowerShell:

```powershell
node lab/obtener-binarios.js
if ($LASTEXITCODE) { throw 'Falló la descarga de binarios' }
foreach ($p in 'postgres','k6','nginx') { New-Item -ItemType Directory -Force "lab/.runtime/$p" | Out-Null }
tar -xf lab/.runtime/postgres.tgz -C lab/.runtime/postgres
if ($LASTEXITCODE) { throw 'Falló la extracción de PostgreSQL' }
Expand-Archive -LiteralPath lab/.runtime/k6.zip -DestinationPath lab/.runtime/k6 -Force
Expand-Archive -LiteralPath lab/.runtime/nginx.zip -DestinationPath lab/.runtime/nginx -Force
Copy-Item servicios/principal/package*.json lab/.runtime
npm.cmd ci --prefix lab/.runtime --cache lab/.runtime/npm-cache --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Falló la instalación de dependencias' }
node lab/integracion-nativa.js
```

La salida `Ruta de corrida` apunta a `lab/.runtime/integracion-…/`. Ahí quedan `integracion.json`, los logs, el clúster de prueba y una contraseña exclusivamente de loopback; se excluyen del repositorio con `.gitignore`. Para hacer pública la evidencia, conservar solo el JSON con resultados y no distribuir la carpeta completa. `LAB_PORT_BASE` permite cambiar los cuatro puertos de prueba (predeterminados: 29070–29073); el script comprueba que estén libres. No ejecutar con permisos administrativos elevados: PostgreSQL nativo puede rehusarse a iniciar bajo un usuario administrador elevado.

Casos base: CRUD y snapshot, concurrencia e idempotencia, orden de ítems, caída del secundario seguida de pérdida de la instancia original, timeout real con reconciliación posterior, invariante global de stock y ausencia de despachos huérfanos. Con `$env:LAB_AMPLIAR='1'` se añaden rollback sobre pedido multiproducto inválido, protección de producto con historial, reconciliación de un despacho que se confirmó después del timeout del cliente y reaplicación de la migración. Un caso fallido produce código de salida distinto de cero. Cualquier métrica de duración de esta suite aplica únicamente a este laboratorio local.
