# 3. METODOLOGÍA

## 3.1. Diseño experimental

La investigación es aplicada, cuantitativa y de laboratorio. Compara una línea base con una intervención —caída de instancia, indisponibilidad o lentitud del secundario, cambio de réplicas o concurrencia— y registra el comportamiento desde el cliente, los componentes y la base de datos. La unidad de repetición es una corrida, no cada solicitud. Se planifican al menos tres corridas por condición cuando sea viable; si hay menos, se informa el número y la razón sin sustituir las repeticiones por cargas diferentes.

Antes de cada corrida se fija la revisión del software, la topología, el catálogo y stock iniciales, el tamaño de la carga, la ventana y el criterio de éxito. Se usa un proyecto Compose y un volumen de datos de pruebas: no se aplican reseteos ni caídas sobre datos compartidos. Para E4 se mantiene constante el entorno y se alterna el orden de 1, 2 y 3 réplicas entre repeticiones. Un escenario más exigente, por ejemplo de 150 usuarios virtuales, se presenta por separado.

## 3.2. Variables e indicadores

Se manipulan condición de falla, número de réplicas y concurrencia. Se controlan revisión de software, catálogo, stock, duración y recursos, y se registran interferencias: carga de otros servicios, red y utilización del generador k6. La matriz y las fichas del [plan de pruebas](<../03_Pruebas/01_Fichas_E1_E6.md>) definen los procedimientos y artefactos por escenario.

**Tabla 1**

*Indicadores de la rúbrica vigente y criterio experimental*

| Indicador | Cálculo | Referencia y escenario |
|---|---|---|
| 5.1 Disponibilidad | Ventas con check de confirmación correcto / ventas completadas en la ventana × 100 | ≥ 95 % durante la caída de E2; reportar también estados de la corrida completa y si hubo iteraciones descartadas |
| 5.2 Tolerancia a fallos | RTO observado = primer éxito de una racha de tres éxitos − inicio de la pérdida, si hubo interrupción | ≤ 15 s para caída de una instancia, E2; si no se observa interrupción, reportar continuidad y resolución del sondeo |
| 5.3 Escalabilidad | Solicitudes completadas / tiempo efectivo de corrida, en segundos | Comparar 1/2/3 con carga comparable, E4; el crecimiento es una hipótesis, no un requisito de la matriz |
| 5.4 Rendimiento | p50/p95/p99 de duraciones HTTP de solicitudes completadas y tasa de error por separado | p95 ≤ 500 ms bajo carga declarada, E1 y E4 |
| 5.5 Concurrencia | Solicitudes con resultado funcional correcto / completadas × 100 | 100 % de invariantes conservadas, E5; un `409 STOCK_INSUFICIENTE` esperado no es un fallo |
| 5.6 Consistencia | Número de discrepancias entre stock/ventas/movimientos/despachos esperados y persistidos | 0 violaciones, E5; el tiempo de convergencia de despachos se mide por separado en E3 |
| 5.7 Comunicación | (Errores sin timeout + timeouts) / intentos HTTP reales al secundario × 100 | Informar tasa y degradación controlada, E3; distinguir intentos de ventas y medir la latencia interna aparte |
| 5.8 Observabilidad | IDs únicos y válidos presentes en cliente (envío y respuesta), Nginx, principal y secundario / ventas enviadas × 100 | ≥ 95 %, E6; usar intersección de conjuntos y no contar reintentos como nuevas ventas |

En E2 la medida de disponibilidad usa un criterio estricto: solo cuentan las respuestas con check positivo de venta confirmada, no un HTTP 202. Se incluyen las solicitudes cuyo check termina desde el stop confirmado hasta el comienzo de la reincorporación; algunas pudieron iniciarse antes de la ventana. La serie de sondeos `/listo` (cada ~300 ms) se analiza aparte. El ejecutor conserva orden de parada, parada confirmada, recuperación y sondeos con timestamps UTC y reloj monotónico. Si hubo interrupción del sondeo, se toma el primer 200 de una racha de tres y se informan los límites desde la orden y desde la parada confirmada. Sin interrupción del sondeo no se calcula RTO; ese resultado no invalida errores puntuales observados en la API de venta.

En E3 un HTTP 202 acredita aceptación, no despacho. El análisis separa primeros intentos HTTP internos y reintentos durante carga; usa el motivo de la respuesta y el log de invocación para distinguir rechazo rápido de timeout. Tras iniciar la restauración, se sondea PostgreSQL durante un máximo de 90 s. Se verifica el drenado con estado persistido, despachos y comparación del stock antes y después de restaurar. No se interpreta el tiempo de drenado como duración del intento interno.

En E4 el throughput revisado usa la ventana entre el primer inicio de iteración reconstruido y la última respuesta HTTP observada. Los percentiles históricos usan el rango `ceil(p × n)` y su p95 conjunto se distingue de la media de p95 por corrida. Para el lote revisado, el procesador usa interpolación lineal con índice `p × (n − 1)` y consolida mínimos, medianas y máximos de los p95 por corrida. Estos métodos y los entornos distintos impiden atribuir diferencias de latencia a la revisión por sí sola.

## 3.3. Entorno experimental

**Tabla 2**

*Configuración histórica y verificación de preentrega*

| Elemento | Serie histórica (29 de noviembre de 2026) | Revisión de preentrega |
|---|---|---|
| Servidor | SOYO M2 Plus, Intel N100 (4 núcleos), 15 GiB RAM y SSD de ~476 GiB según bitácora; Debian 13.8, kernel 6.12 registrado | Ubuntu en WSL, Intel Core i5-10600K (12 CPU lógicas visibles) y 15 952 MiB de RAM visible |
| Contenedores | Docker Engine 29.10 y Compose 5.8.0, versiones consignadas sin manifiesto por corrida | Podman 5.7.0 y Compose 2.39.4; contenedores en proyecto aislado, host único |
| Software | Node.js 20, Express 4 y PostgreSQL 16 como versiones base del código histórico; Nginx 1.25 | Node.js 24.22.3, PostgreSQL 16.16 y Nginx 1.28.3 |
| Cliente y red | k6 desde un PC Windows 11 por Ethernet; servidor por WiFi 5; solo puerto 9080 publicado | k6 2.4.0 en WSL; pruebas sobre `127.0.0.1:19080`, sin el recorrido LAN/WiFi histórico |
| Datos | Semilla de cuatro productos en el código histórico; no se conserva preparación del catálogo ampliado utilizado o un override de E4 | Fixture de diez productos, stock inicial y estado capturados antes de cada corrida |
| Recursos | Pi-hole, Jellyfin, Apache y escritorio KDE descritos en la bitácora | Muestreo de CPU por contenedor cada 1–2 s durante E4; resolución baja, no permite atribuir por sí solo la contención a un recurso |

El servicio secundario, PostgreSQL y los puertos del principal quedan dentro de la red Docker. La pérdida del balanceador, PostgreSQL sin réplica o el único host queda fuera de las garantías del diseño.

## 3.4. Recolección y reproducibilidad

Los 16 archivos históricos de [datos de k6](<../06_Codigo/inventario-distribuido/datos>) son JSON por líneas (NDJSON). No se dispone localmente de capturas, sondeo de E2, logs correlacionados, métricas internas ni snapshots SQL de esas corridas. Los valores recalculables se informan como tales; los demás se identifican como anotaciones no verificables.

Para la revisión, el [ejecutor de laboratorio](<../06_Codigo/inventario-distribuido/pruebas/ejecutar.py>) produjo 36 directorios independientes por corrida sin sobrescribir la evidencia histórica: 3 de E1, 3 de E2, 6 de E3 (dos variantes), 18 de E4 (seis por nivel de réplicas), 3 de E5 y 3 de E6. Cada corrida conserva sus propios metadatos, topología, NDJSON y resumen de k6, sondeo y eventos cuando aplica, logs por componente, métricas por instancia y estados SQL. El [consolidador](<../06_Codigo/inventario-distribuido/pruebas/consolidar.py>) selecciona resultados completos posteriores a un corte UTC y genera el [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>) con un identificador por corrida. En E3 se separan condición, latencia interna y externa, y reconciliación; para E5 se cotejan snapshots; para E6 se cruza la intersección con los IDs del cliente. Los datos no disponibles o no aplicables no se imputan como cero. Las repeticiones adicionales de E4 se conservan y se reportan en lugar de descartar las menos favorables.

Una suite complementaria ejecutó seis verificaciones funcionales con Node y PostgreSQL nativos de Windows. Sirve para contrastar integridad y recuperación, no para medir la disponibilidad o el reparto de Nginx del lote Compose.
