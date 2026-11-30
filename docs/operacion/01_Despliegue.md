# Despliegue y reproducción

## Dos entornos que no deben confundirse

| Entorno | Uso | Límite |
|---|---|---|
| Servidor Debian 13 de la LAN, Intel N100, 15 GiB, Wi‑Fi | Despliegue histórico y demostración inicial, puerto 9080 | No se deben usar sus datos ni contenedores para inyectar fallas de la versión corregida. |
| Laboratorio local de preentrega | Despliegue de la versión corregida en un proyecto Compose aislado, enlazado a `127.0.0.1:19080`; integración suplementaria con PostgreSQL nativo | Los tiempos de laboratorio no se extrapolan al servidor Debian histórico. Los servicios comparten host y una BD, sin tolerancia a la pérdida del host. |

La [bitácora histórica](<../06_Codigo/BITACORA_DESPLIEGUE.md>) describe la instalación anterior. La configuración vigente es [docker-compose.yml](<../06_Codigo/inventario-distribuido/docker-compose.yml>) y [nginx.conf](<../06_Codigo/inventario-distribuido/nginx/nginx.conf>). No copiar configuraciones de la bitácora antigua encima de estas.

## Arranque y smoke test

Desde la raíz del repositorio, con Docker Engine y Compose v2:

```bash
cp .env.example .env   # Completar POSTGRES_PASSWORD antes de proseguir.
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
docker compose exec -T nginx nginx -t
curl -i http://127.0.0.1:19080/listo
curl -i http://127.0.0.1:19080/salud
```

Solo el proxy expone puerto; los principales escuchan en 3000, el secundario en 3001 y PostgreSQL en 5432 en la red del proyecto. El puerto publicado y la interfaz son variables, con loopback como valor seguro. El panel de lectura es `/panel/`; las métricas por proceso están en `/metricas/1`, `/metricas/2`, `/metricas/3`. Un `X-Request-Id` válido que entra al proxy se conserva hasta la respuesta y los logs. Para ver instancias distintas, repetir la consulta y registrar `X-Instance`. El Nginx lee el resolver del contenedor; no se fijan IP de contenedores en el repositorio. `max_fails` aplica detección pasiva; no son health checks HTTP activos de Nginx. La aplicación separa liveness y readiness (`/salud` y `/listo`).

## Conservación de datos y migración

En instalaciones nuevas, los scripts SQL se aplican en orden. Si se actualiza el entorno histórico, primero verificar el proyecto Compose y el volumen correcto, hacer respaldo, suspender las escrituras, aplicar [la migración](<../06_Codigo/inventario-distribuido/base-datos/02_ventas_durables.sql>) y arrancar los contenedores nuevos. El [README del código](<../06_Codigo/inventario-distribuido/README.md>) documenta comandos completos. Comprobar que la API lee el volumen esperado y que `/listo` responde antes de reabrir el acceso. No ejecutar `down -v` sobre el despliegue principal. Las relaciones de la migración conservan filas históricas mediante `NOT VALID`; revisar las inconsistencias previas antes de validarlas en una instalación existente.

Para exposición en una LAN de aula, usar una interfaz explícita y firewall restrictivo. Esta API académica no incorpora autenticación de usuarios ni TLS. No exponerla públicamente. El secreto interno opcional debe configurarse por entorno en ambos servicios, y nunca aparecer en logs, capturas o Git.

## Pruebas aisladas y recolección

El [runner de experimentos](<../06_Codigo/inventario-distribuido/pruebas/ejecutar.py>) limita la API a loopback, usa un volumen privado y valida el endpoint local del motor de contenedores. El [fixture](<../06_Codigo/inventario-distribuido/pruebas/fixture.sql>) reinicia los datos de prueba: **solo en ese volumen desechable**. Las variantes de demora se configuran exclusivamente en el secundario de laboratorio.

```bash
python3 pruebas/ejecutar.py E1 --proyecto inventario-auditoria-lab --repeticiones 3
python3 pruebas/ejecutar.py E2 --proyecto inventario-auditoria-lab --repeticiones 3
python3 pruebas/ejecutar.py E3 --proyecto inventario-auditoria-lab --variante lenta --repeticiones 3
python3 pruebas/ejecutar.py E4 --proyecto inventario-auditoria-lab --instancias 2 --vus 50
python3 pruebas/ejecutar.py E5 --proyecto inventario-auditoria-lab
python3 pruebas/ejecutar.py E6 --proyecto inventario-auditoria-lab
```

En Windows el laboratorio de contenedores puede usarse con el [adaptador WSL/Podman](<../06_Codigo/inventario-distribuido/pruebas/ejecutar-wsl.sh>), con los [binarios verificados](<../06_Codigo/inventario-distribuido/pruebas/preparar-wsl.sh>) y un socket Podman local. Si el temporizador de health checks del motor no está activo, documentar y ejecutar el healthcheck del PostgreSQL aislado manualmente al inicio. El [laboratorio nativo](<../06_Codigo/inventario-distribuido/lab/README.md>) complementa estas corridas, pero no verifica Nginx ni es una comparación de tiempos con contenedores.

Tras cada ejecución, conservar NDJSON k6, versión de herramientas, topología, métricas, marcas de fallo, snapshots de SQL y datos saneados. El [analizador](<../06_Codigo/inventario-distribuido/pruebas/analizar.py>) recalcula el resumen. Empaquetar evidencia junto con el identificador de la versión del código sin incluir `.env` ni dumps de la instalación real.
