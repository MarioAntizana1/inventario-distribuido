# OBSERVABILIDAD

Este protocolo describe la evidencia a producir con la revisión de preentrega. Los registros históricos solo corroboran respuestas del cliente. Para la defensa existe además un **panel opcional con Prometheus y Grafana** (§6), que consume las mismas métricas documentadas aquí: no sustituye la medición de k6 ni el estado SQL, y su captura está en `07_Entrega/Evidencias/dashboard-grafana.png`.

## 1. Qué mide cada señal

| Señal | Punto de medición | Uso y límite |
|---|---|---|
| HTTP de k6 | Cliente → Nginx → principal | Estado y tiempo externo de venta; no mide por sí solo el tramo al secundario. |
| Log del proxy | Nginx | Marca ISO 8601 con zona/offset, `requestId`, estado, duración en segundos, upstream, estados de upstream e instancia. Permite identificar reintentos que no son ventas adicionales. |
| Log del principal | Instancia principal | Solicitud recibida y, en otro evento, intento interno de despacho con `requestId`, `ventaId`, `resultado` y `duracionMs`. |
| Log del secundario | Secundario | Recepción y respuesta al despacho, correlacionadas con el ID de la venta original. |
| Texto Prometheus | Cada instancia del principal | Contadores de proceso y histograma HTTP. No son un registro durable de ventas, trazabilidad o pendientes. |
| Estado SQL y eventos de contenedor | PostgreSQL y Docker del laboratorio | Demostrar invariantes, confirmar despachos y delimitar la inyección de falla. |

`/salud` es una comprobación de vitalidad; `/listo` valida base de datos y esquema. Son sondas distintas, y ninguna reemplaza el tráfico de venta. Nginx no las ejecuta como sondeo activo: su detección de fallos de upstream es pasiva. `X-Instance` permite identificar qué instancia respondió cuando hubo una respuesta de principal.

## 2. Correlación

Nginx acepta un `X-Request-Id` de 1 a 96 caracteres alfanuméricos o de `._:-`; si la cabecera falta o no coincide con ese formato, genera uno. El identificador seleccionado se registra en el access log estructurado y se reenvía al principal y al cliente. Si la venta alcanza la bandeja de salida, el intento de despacho lleva el ID de la solicitud original. Un reproceso de la intención puede ejecutarse después de la respuesta 202 y en otra instancia. `Idempotency-Key`, `X-Request-Id` y la ID persistida de la venta identifican conceptos diferentes.

Para E6, separar las ventas que traen ID de las que lo reciben. En la primera fase, verificar que el ID devuelto sea igual al enviado; en la segunda, que se haya generado un ID válido no duplicado. Calcular el porcentaje sobre ventas emitidas usando la intersección de los IDs de cliente (envío/respuesta validada), Nginx, solicitudes de venta en principal y solicitudes de despacho en secundario. Deduplicar reintentos y guardar faltantes por componente. Un `grep` sobre todos los archivos sirve para mostrar una traza puntual, no para calcular el porcentaje.

## 3. Métricas exportadas

`/metricas` devuelve el texto de la instancia que atiende. Para saber qué proceso produce cada muestra se consultan `/metricas/1`, `/metricas/2` y `/metricas/3`. El resultado de una ruta a una instancia detenida puede ser un error; registrarlo como ausencia, no como cero. Los contadores se reinician con el proceso: las diferencias deben calcularse sobre intervalos comparables y registrando reinicios. Para sumar histogramas se suman buckets compatibles y luego se calcula el percentil, no se promedian percentiles de instancias.

| Métrica | Interpretación |
|---|---|
| `solicitudes_total{metodo,ruta,status}` | Solicitudes que terminó el principal, agrupadas por método, ruta controlada y estado. Para disponibilidad exterior usar también k6 y proxy; un fallo anterior al principal no aparece en este contador. |
| `ventas_total{estado}` | Ventas nuevas por estado devuelto en el primer registro; no cuenta el replay como venta nueva ni refleja convergencia posterior. Consultar PostgreSQL para el estado final. |
| `invocaciones_secundario_total{resultado}` | Intentos HTTP reales, con `ok`, `error` o `timeout`; no incluye replays que no invocan el secundario. |
| `despacho_reintentos_total` | Intentos de despacho posteriores al primero, no ventas adicionales. |
| `latencia_ms` | Histograma de solicitudes HTTP del principal. Para latencia interna se usan eventos `invocacion_secundario`; para percentiles exactos del cliente se usan las muestras crudas de k6. |

Para el indicador 5.7, dividir la suma de fallos sin timeout y timeouts por todos los intentos HTTP internos en la misma ventana. Si no hay intentos, informar que no es calculable. Separar fase de falla, fase de recuperación y tiempo a confirmación. Un error que se produce al actualizar PostgreSQL después de un HTTP exitoso no se debe clasificar como fallo del enlace.

## 4. Disponibilidad y recuperación en E2

El ejecutor de pruebas conserva metadatos, eventos de parada y regreso y respuestas con timestamp de sondeo. Definir la ventana a partir de la pérdida verificada y documentar la acción que la indujo. Contar las ventas emitidas en la ventana y sus respuestas, registrar éxitos, errores y latencia. Si se observó una interrupción en el indicador elegido, localizar el primero de tres éxitos consecutivos posteriores a la pérdida y calcular la diferencia. Si no se observó interrupción, reportar continuidad dentro de la resolución de sondeo, sin usar el primer grupo de 200 para simular un RTO. La reincorporación es una medición distinta: requiere evidencia de que la instancia de nuevo atiende tráfico, no solo que su contenedor arrancó.

## 5. Artefactos para el anexo

Por corrida se conservan logs separados por servicio, métricas por instancia y sus timestamps, metadatos y salidas del procesador. La serie de E2 agrega sondeos/eventos; E3 agrega clasificación y duración del intento interno y estados antes/después; E4 acredita el reparto por `X-Instance` y el upstream; E6 agrega conjuntos de IDs y su intersección. La evidencia de SQL se asocia al ID de corrida y no se reemplaza por contadores en memoria. Eliminar de la copia publicable secretos y datos personales innecesarios sin alterar los datos experimentales.

## 6. Panel opcional: Prometheus y Grafana

El panel es **opcional** y se levanta con un archivo Compose adicional; no forma parte de las mediciones del informe, porque agrega contenedores al host.

```bash
# Variables necesarias en .env además de las de la aplicación:
#   GRAFANA_PASSWORD=<valor aleatorio>
docker compose -f docker-compose.yml -f compose.monitor.yml up -d
```

| Componente | Puerto por defecto | Qué expone |
|---|---|---|
| Prometheus | `127.0.0.1:19090` | Recolecta `/metricas` de cada réplica cada 5 s |
| Grafana | `127.0.0.1:13000` | Dashboard «Inventario y ventas — sistema distribuido» |

Ambos publican **solo en loopback**. El dashboard se aprovisiona desde `monitor/grafana/provisioning` (fuente de datos y JSON), con nueve paneles: ventas confirmadas, despachos pendientes, réplicas con scrape correcto, solicitudes por segundo por instancia, p95 del histograma, ventas por estado, invocaciones al secundario por resultado, reintentos acumulados y respuestas 4xx/5xx. La vista anónima es de solo lectura (`Viewer`); el usuario administrador usa `GRAFANA_PASSWORD`. Captura del tablero en funcionamiento: dashboard-grafana.png.

Precauciones al usarlo:

- Prometheus agrega un scrape cada 5 s a cada réplica; para las corridas formales del anexo se dejó apagado.
- El p95 del panel sale del histograma con buckets de 50, 100, 250, 500, 1000 y 2500 ms y es menos preciso que los percentiles calculados sobre las muestras crudas de k6.
- Si se expone por un túnel, el panel queda detrás de la misma advertencia que la API: sin autenticación de usuarios en la aplicación. El túnel es solo para demostración y debe cerrarse después.
- Al detenerse una réplica, sus paneles caen a cero por ausencia de scrape: registrar el evento y no interpretarlo como pérdida de tráfico.

## 7. Acceso de administración por SSH (solo laboratorio)

`pruebas/habilitar-ssh.sh` crea un `sshd` aislado que **escucha solo en loopback** (`127.0.0.1:2222`), con usuario sin privilegios para revisar el proyecto. No abre el puerto a la LAN ni a Internet y no modifica la configuración SSH del sistema más allá de su archivo en `sshd_config.d`. Sirve para inspeccionar contenedores y logs desde el mismo equipo; para acceso remoto se requiere un túnel TCP o una VPN, con claves y no con contraseña.
