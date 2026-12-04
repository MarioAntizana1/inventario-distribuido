# Inventario y Ventas — Sistemas Distribuidos

Proyecto académico: una API REST para inventario y ventas con PostgreSQL 16, tres instancias Node.js 24/Express, confirmación de despacho por HTTP y Nginx 1.28 (`least_conn`, detección pasiva de fallos y resolución DNS dinámica). Solo Nginx publica un puerto. El panel web de lectura está en `/panel/`.

**Límite de disponibilidad:** se cubre la caída de una instancia principal y la respuesta degradada ante fallos del secundario; PostgreSQL, Nginx y el host no son redundantes. La API pública no se debe exponer a Internet; no trae autenticación de usuarios ni TLS. Se puede definir `SECRET_DESPACHOS` para autenticar la llamada interna.

## Documentación de la entrega

- **Informe final (PDF, APA 7):** [`docs/informe/Informe_Final.pdf`](docs/informe/Informe_Final.pdf) — incluye el anexo con las 36 corridas experimentales.
- Fuentes del informe, diseño, pruebas, operación y gestión en [`docs/`](docs/).
- Cuatro diagramas obligatorios en [`docs/diagramas/`](docs/diagramas/).
- Evidencia resumida y verificación técnica en [`docs/evidencias/`](docs/evidencias/).

Resumen de resultados medidos en un laboratorio aislado (WSL/Podman): E1 p95 28,5–48,7 ms; E2 99,77–99,78 % de ventas confirmadas en la ventana de caída; E3 timeout interno ≈2 s con drenado verificado; E4 278,6 → 418,6 → 480,8 req/s con 1, 2 y 3 réplicas (0 % de errores); E5 stock 20 → 0 sin desvíos; E6 600/600 ventas correlacionadas en los tres logs. Los detalles, límites y datos crudos están en el informe y su anexo.

## Arranque limpio

Requiere Docker Engine y Compose v2. En Linux/macOS, o en un shell compatible:

```bash
cp .env.example .env
# Completar POSTGRES_PASSWORD con un valor aleatorio e independiente.
docker compose config --quiet
docker compose up -d --build --wait
curl -i http://127.0.0.1:19080/listo
```

Por defecto escucha en loopback `127.0.0.1:19080`. Para una demo en LAN controlada ajustar `BIND_HOST` a la interfaz correspondiente y `HTTP_PORT` al puerto libre (p. ej. `9080`). No hacer commits de `.env`. Las imágenes de ambos servicios se construyen con `npm ci` y los lockfiles. La migración SQL se ejecuta automáticamente en un volumen nuevo.

Para un volumen anterior: hacer copia de seguridad, revisar el nombre del proyecto y servicios, suspender escrituras, ejecutar la migración **antes** de iniciar el backend actualizado, y verificar `/listo`. En detalle:

```bash
# Usar el mismo directorio/proyecto que administra el volumen existente.
docker compose stop principal1 principal2 principal3 secundario
docker compose exec -T bd sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > inventario-pre-upgrade.dump
docker compose exec -T bd sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < base-datos/02_ventas_durables.sql
docker compose up -d --build --wait
```

No ejecutar `down -v` en una instalación con datos. Si se cambia el nombre de Compose, comprobar primero el volumen efectivo; no migrar accidentalmente uno vacío. El dump no debe subirse al repositorio.

## Contrato de la API

| Método y ruta | Operación |
|---|---|
| `GET /salud` | Proceso vivo, devuelve instancia. |
| `GET /listo` | Comprueba acceso a PostgreSQL y esquema (200/503). |
| `GET /metricas` · `GET /metricas/{1,2,3}` | Métricas Prometheus, de una instancia; usar las rutas numeradas para agregación. |
| `GET /api/productos` · `POST /api/productos` | Listado/creación. |
| `GET /api/productos/:id` · `PUT /api/productos/:id` · `DELETE /api/productos/:id` | Lectura, edición o eliminación; no se borra si tiene historial de ventas o movimientos. |
| `GET /api/ventas` · `GET /api/ventas/:id` | Ventas recientes y detalle. |
| `POST /api/ventas` | Alta con `Idempotency-Key` obligatoria. |

Una venta descuenta stock, persiste detalle y movimiento y añade un despacho a la cola transaccional, o revierte todo. Responde `201` si el despacho se confirma en la primera gestión, o `202` si queda pendiente. Un reconciliador reclama los trabajos pendientes y los reintenta con espera creciente; PostgreSQL garantiza la unicidad del despacho por venta. La misma clave y cuerpo canónico devuelven `200` con el estado vigente; otro cuerpo con la misma clave devuelve `409`. La falta de stock también devuelve `409`, con código de negocio diferente. El stock no se resta otra vez al reconciliar.

El proxy, principal y secundario registran el mismo `X-Request-Id`; el principal devuelve `X-Instance`. El principal registra `invocacion_secundario` con resultado y latencia de la llamada interna. `docker compose logs --timestamps nginx principal1 principal2 principal3 secundario` permite exportarlos. No guardar secretos ni información personal en evidencias.

## Monitoreo opcional

Los contadores están en formato Prometheus en `/metricas` y, por instancia, en `/metricas/1..3`. Para verlos en un tablero se levanta un Compose adicional que **solo publica en loopback**:

```bash
# Añadir GRAFANA_PASSWORD=<aleatorio> al .env
docker compose -f docker-compose.yml -f compose.monitor.yml up -d
# Prometheus: http://127.0.0.1:19090    Grafana: http://127.0.0.1:13000
```

Grafana aprovisiona la fuente de datos y el tablero «Inventario y ventas — sistema distribuido» con nueve paneles (ventas por estado, p95 del histograma, solicitudes por réplica, invocaciones al secundario, reintentos y errores 4xx/5xx). La vista anónima es de solo lectura. Este panel es para demostración: las cifras del anexo se calcularon con k6 y estado SQL, con el panel apagado.

## Acceso de administración en el laboratorio

`pruebas/habilitar-ssh.sh` crea un `sshd` que escucha únicamente en `127.0.0.1:2222`, con un usuario sin privilegios para revisar contenedores y logs desde el mismo equipo. No abre puertos a la LAN ni a Internet. Para inspeccionar el sistema de forma remota hay que usar un túnel TCP o una VPN, y con claves en lugar de contraseña.

## Pruebas reproducibles

- Unidad: `node --test servicios/principal/validacion.test.js`.
- Integración PostgreSQL nativo Windows: ver [laboratorio](lab/README.md).
- E1–E6: requieren Python 3.9+, k6 y Compose local. El ejecutor comprueba proyecto, puerto de loopback y volumen aislado. Configurar una contraseña desechable por entorno o `.env` y **usar un proyecto que no contenga datos reales**.

```bash
python3 pruebas/ejecutar.py E1 --proyecto inventario-auditoria-lab --repeticiones 3
python3 pruebas/ejecutar.py E2 --proyecto inventario-auditoria-lab --repeticiones 3
python3 pruebas/ejecutar.py E3 --proyecto inventario-auditoria-lab --variante caida --repeticiones 3
python3 pruebas/ejecutar.py E3 --proyecto inventario-auditoria-lab --variante lenta --repeticiones 3
python3 pruebas/ejecutar.py E4 --proyecto inventario-auditoria-lab --vus 50 --instancias 1 --repeticiones 3
# Repetir E4 con 2 y 3 instancias, mismas condiciones.
python3 pruebas/ejecutar.py E5 --proyecto inventario-auditoria-lab --repeticiones 3
python3 pruebas/ejecutar.py E6 --proyecto inventario-auditoria-lab --repeticiones 3
```

El atajo `pruebas/ejecutar-wsl.sh` admite las mismas opciones con Podman WSL local y las utilidades instaladas por `pruebas/preparar-wsl.sh`. Si WSL no ejecuta automáticamente el healthcheck de contenedores, comprobar el del contenedor `inventario-auditoria-lab-bd-1` con `podman healthcheck run inventario-auditoria-lab-bd-1` cuando esté iniciado, desde una terminal separada. No usar el socket local de Podman como servicio accesible desde la red.

Los NDJSON de k6, sondeos con marca de tiempo, instantáneas SQL, métricas y logs se conservan por corrida en `evidencias/corridas/`; el informe separa datos históricos de los de la versión ajustada. Los archivos grandes quedan fuera de Git y se entregan como anexo separado.
