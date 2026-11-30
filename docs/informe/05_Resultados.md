# 4. RESULTADOS

Las secciones 4.1–4.7 recogen la **serie histórica del 29 de noviembre de 2026**, anterior a la revisión de preentrega. Se basan en 16 archivos NDJSON de [resultados crudos de k6](<../06_Codigo/inventario-distribuido/datos>); las anotaciones de bitácora sin soporte local se distinguen de lo medido. La sección 4.8 y el [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>) presentan el lote revisado en WSL. Son series independientes, ejecutadas en entornos diferentes.

## 4.1. Operación normal (E1)

La carga histórica fue de 10 solicitudes por segundo durante 10 s. Se describen tres instancias activas y no se indujeron fallas.

**Tabla 3**

*Resultados históricos de E1*

| Archivo | Solicitudes HTTP 201 | Errores | p50 (ms) | p95 (ms) | p99 (ms) | Máximo (ms) |
|---|---:|---:|---:|---:|---:|---:|
| `E1-normal.json` | 100 | 0 | 43,9 | 97,6 | 125,8 | 162,6 |
| `E1-normal-2.json` | 101 | 0 | 34,3 | 105,2 | 116,5 | 117,5 |
| `E1-normal-3.json` | 101 | 0 | 41,0 | 99,7 | 114,7 | 137,2 |
| **Muestras combinadas** | **302** | **0** | **40,6** | **103,8** | **119,2** | **162,6** |

La media de los tres p95 por corrida fue 100,8 ms; no es el p95 conjunto. Ambas cifras están por debajo de 500 ms en la carga base. La tasa de 10 llegadas por segundo es un parámetro, no una medición de capacidad.

## 4.2. Caída de instancia (E2)

[E2-caida.json](<../06_Codigo/inventario-distribuido/datos/E2-caida.json>) conserva 601 respuestas HTTP 201 en un escenario de 60 s, sin error HTTP. Las latencias p50/p95/p99 fueron 38,8/110,0/165,3 ms y el máximo fue 2 116,1 ms. El 100 % se refiere a toda la corrida, no a una ventana de caída confirmada por un evento archivado.

La [bitácora de despliegue](<../06_Codigo/BITACORA_DESPLIEGUE.md#L94-L107>) anota 0,95 s de RTO y una primera corrida de 14,69 s. No se conserva el sondeo ni la evidencia de pérdida efectiva de la instancia. Los 0,95 s descritos como tiempo a tres sondeos exitosos no prueban recuperación tras una interrupción. La marca histórica declarada, 22:14:12,290, queda aproximadamente 12 s después del inicio inferido de la serie, no el segundo 15 ni el 20 descritos en registros previos. La anotación inicial de 16 fallos en 60 sondeos equivale a 73,3 % de éxito en esos sondeos, no 66,7 %, si el denominador es el mismo. No se usa esa cifra como comparación reproducida.

## 4.3. Dependencia detenida (E3)

[E3-dependencia.json](<../06_Codigo/inventario-distribuido/datos/E3-dependencia.json>) conserva 101 respuestas HTTP 202 con el estado `confirmacion_pendiente` observado por los checks. La latencia de cliente p50/p95/p99 fue 30,1/73,4/108,5 ms; el máximo fue 111,8 ms. Estos datos describen la respuesta controlada, no el agotamiento del timeout de 2 s ni la posterior reconciliación. No hay una medición histórica del enlace interno ni un registro de intentos por resultado.

## 4.4. Escalabilidad horizontal (E4)

**Tabla 4**

*Throughput y latencia históricos con usuarios virtuales constantes*

| Serie | VUs | Instancias declaradas | HTTP 201 | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `E4b-1.json` | 20 | 1 | 5 538 | 368,3 | 49,5 | 71,4 | 87,0 |
| `E4b-2.json` | 20 | 2 | 6 330 | 421,2 | 41,3 | 74,6 | 107,6 |
| `E4b-3.json` | 20 | 3 | 4 935 | 328,2 | 53,8 | 106,5 | 165,0 |
| `E4-1.json` | 50 | 1 | 5 543 | 367,6 | 129,9 | 161,8 | 182,6 |
| `E4-2.json` | 50 | 2 | 6 400 | 424,7 | 105,6 | 175,5 | 237,6 |
| `E4-3.json` | 50 | 3 | 5 390 | 357,3 | 116,0 | 298,9 | 482,1 |
| `E4v150-1.json` | 150 | 1 | 5 523 | 361,2 | 405,8 | 459,6 | 2 328,7 |
| `E4v150-2.json` | 150 | 2 | 6 425 | 421,5 | 340,0 | 425,7 | 545,8 |
| `E4v150-3.json` | 150 | 3 | 5 024 | 329,0 | 415,4 | **727,4** | 1 075,9 |

*Nota.* El denominador usado aquí es la ventana entre el primer inicio de iteración inferido (`time` de `iteration_duration` menos su valor) y el último fin de iteración registrado en k6. Se aplica el mismo método a las nueve corridas. Las series tuvieron 0 errores HTTP registrados. Las réplicas se identifican por nombre de archivo; no se conserva evidencia por corrida de la topología ni del reparto. Los 20, 50 y 150 VUs son condiciones distintas, no repeticiones.

Dos instancias registraron mayor throughput que una o tres en las tres series. La condición de 150 VUs con tres instancias superó la referencia de 500 ms. Sin mediciones de recursos no se puede resolver si la meseta se debe a PostgreSQL, CPU, red, proxy, pool o generador. El catálogo histórico ampliado de la carga tampoco se conservó como semilla reproducible.

## 4.5. Concurrencia y consistencia (E5)

[E5-concurrencia.json](<../06_Codigo/inventario-distribuido/datos/E5-concurrencia.json>) conserva 50 solicitudes: 20 HTTP 201 y 30 HTTP 409. Los checks de la corrida clasifican los 409 como rechazos esperados de stock. La p50/p95/p99 fue 295,8/326,1/330,2 ms; 330,2 ms es también la duración de la solicitud HTTP más lenta, no de toda la prueba. El escenario se describe con stock inicial de 20 y predicción de stock final 0. No se conservan snapshots que confirmen stock final, movimientos netos o ausencia de violaciones persistidas. El 60 % de respuestas 409 no debe interpretarse como 60 % de fallos de negocio.

## 4.6. Comunicación y trazabilidad (E3 y E6)

Las latencias de 110,0 ms de E2 y 73,4 ms de E3 son p95 medidos desde k6 para el POST de venta, no del tramo principal → secundario. La proporción histórica de errores o timeouts de ese enlace no es verificable.

[E6-trazabilidad.json](<../06_Codigo/inventario-distribuido/datos/E6-trazabilidad.json>) conserva 100 HTTP 201 y 100 checks positivos de presencia de `requestId` en la respuesta. Los checks originales no prueban igualdad con el identificador enviado ni se dispone de los logs necesarios para contar la intersección de IDs. No se reporta un porcentaje histórico de trazabilidad extremo a extremo.

## 4.7. Contraste con los indicadores

**Tabla 5**

*Evidencia histórica y criterio de corroboración del lote revisado*

| Indicador | Lectura de la evidencia histórica | Evidencia exigida al lote revisado |
|---|---|---|
| 5.1 Disponibilidad, ≥95 % durante caída | 100 % en la corrida completa, sin ventana corroborada | Evento, ventana, solicitudes y topología de E2 |
| 5.2 Recuperación, ≤15 s | RTO no verificable | Sondeo, evento efectivo y continuidad o recuperación sostenida |
| 5.3 Escalabilidad, comparar 1/2/3 | La comparación declarada no es monotónica | Fixture, topología y reparto por corrida, tres repeticiones comparables cuando sea viable |
| 5.4 Rendimiento, p95 ≤500 ms | E1 cumple; E4 con 150 VUs/3 instancias no cumple | Percentiles, errores y datos de recursos por carga |
| 5.5 Concurrencia, 100 % de invariantes conservadas | Respuestas compatibles con el stock previsto (20/30) | Estado antes/después, idempotencia concurrente y cotejo de invariantes |
| 5.6 Consistencia, 0 violaciones | Sin snapshots SQL no se puede afirmar | Ventas, stock, movimientos, outbox y despachos persistidos |
| 5.7 Comunicación, reportar tasa y degradación | E3 demuestra respuesta controlada, no la tasa interna | Intentos reales, motivo de fallo, timeout de variante lenta y reconciliación |
| 5.8 Observabilidad, ≥95 % | Presencia de ID en respuesta; traza integral no verificada | Cruce exacto de IDs desde cliente, Nginx, principal y secundario |

El estado histórico de la tabla no se usa para declarar aprobado ningún indicador de la revisión.

## 4.8. Lote revisado en laboratorio aislado

El [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>) detalla resultados por identificador de corrida, condiciones y agregados. El lote ejecutó k6 y contenedores en Ubuntu sobre WSL, independiente del despliegue histórico por WiFi.

**E1 — Línea base.** Las tres corridas confirmaron las 302 ventas (100/101/101). Los p95 externos por corrida fueron 28,46/29,79/48,71 ms: los tres están bajo 500 ms. Estos valores no miden la capacidad máxima.

**E2 — Pérdida de una instancia.** Las confirmaciones durante la ventana fueron 444/445, 443/444 y 442/443 (99,78 %, 99,77 % y 99,77 %). Se observó un HTTP 502 de venta por corrida. No falló ningún sondeo de `/listo` (0/150 en cada corrida), de modo que el RTO de ese sondeo es no medible. El intervalo hasta tres sondeos exitosos desde la parada no es un RTO; el 502 sí demuestra un error transitorio al cliente de venta. No se infiere su causa exacta solo por la latencia o el código.

**E3 — Parada, lentitud y reconciliación.** En las tres corridas de parada se observaron 301 respuestas 202; los 301 primeros intentos internos se clasificaron como error, sin timeout, y el p95 interno estuvo entre 9 y 18 ms. El p95 externo estuvo entre 24,14 y 34,24 ms. La cola quedó en cero sin cambiar el stock después de restaurar, en 10,904–11,024 s observados desde el inicio de restauración. Con retraso artificial de 3 s se observaron 302 respuestas 202; los 302 primeros intentos internos se clasificaron como timeout, con p95 próximo a 2 001 ms. El p95 externo estuvo entre 2 018,59 y 2 026,92 ms; la cola quedó en cero en 13,018–14,077 s desde el inicio de restauración, sin un segundo descuento. El drenado se verificó a partir del estado persistido, no de la respuesta 202.

**E4 — Escalabilidad.** Se ejecutaron **18 corridas, seis por nivel**, con 50 usuarios virtuales constantes durante 15 s sobre el mismo fixture. Las tres primeras de cada nivel siguieron un orden alternado (1‑2‑3, 2‑3‑1 y 3‑1‑2) para que ninguna configuración quedara siempre al final del calentamiento; las nueve restantes se añadieron con muestreo de CPU por contenedor y se informan aquí para no seleccionar solo las corridas favorables. El throughput mediano fue **278,6 req/s con 1 instancia, 418,6 con 2 y 480,8 con 3**. El escalado es monotónico pero con rendimientos decrecientes: +50,2 % al pasar de una a dos réplicas y +14,9 % de dos a tres, de modo que la curva se aplana en lugar de crecer de forma lineal. Las 18 corridas registraron **0 % de errores HTTP** y el p95 se mantuvo entre 143,4 y 260,0 ms, siempre bajo la referencia de 500 ms, incluida la condición de tres instancias. El reparto observado fue prácticamente uniforme: con dos réplicas, 6 076 solicitudes se dividieron 3 049/3 027; con tres, 6 728 se repartieron 2 254/2 251/2 223. Las cargas de 50 y 150 VUs no son repeticiones mutuas, y el contraste con el histórico no se interpreta como efecto causal del cambio de código, porque también difieren host, red, generador y versiones.

**Tabla 6**

*Escalado horizontal del lote revisado: seis corridas por número de réplicas*

| Réplicas | Corridas | req/s: mínimo | req/s: mediana | req/s: máximo | p95: mínimo (ms) | p95: máximo (ms) | Fallo HTTP |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 6 | 271,4 | **278,6** | 312,6 | 191,0 | 260,0 | 0,00 % |
| 2 | 6 | 375,6 | **418,6** | 480,1 | 143,4 | 197,4 | 0,00 % |
| 3 | 6 | 446,0 | **480,8** | 507,5 | 160,7 | 202,6 | 0,00 % |

*Nota.* Los valores por corrida, la ventana medida, la distribución por instancia y el consumo de CPU de cada contenedor están en el [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>). El reparto proviene del campo `instancia` de los logs del servicio principal, no de una estimación. El modelo es de concurrencia fija: aumentar usuarios virtuales no equivale a aumentar la tasa ofrecida.

**E5 — Concurrencia y persistencia.** En cada una de tres corridas, 20 de 50 solicitudes obtuvieron 201 y 30 fueron rechazadas con `409 STOCK_INSUFICIENTE`. El stock del producto 3 pasó de 20 a 0 con movimiento neto −20. Los controles SQL no encontraron desviaciones ni movimientos con saldo negativo. El p95 externo de las tres corridas estuvo entre 402,94 y 426,49 ms. El 409 por stock es el resultado esperado, no un fallo del sistema.

**E6 — Trazabilidad.** Las tres corridas registraron 200 ventas cada una y trazaron las 600. En cada corrida hubo 100/100 identificadores con cabecera enviada y 100/100 generados cuando el cliente no la enviaba, presentes en la respuesta y en la intersección de los logs de Nginx, principal y secundario. El 100 % supera el umbral del 95 % en ambas fases de las corridas observadas.

**Verificación funcional complementaria.** La [integración nativa](<../07_Entrega/Evidencias/integracion-nativa.json>) verificó seis casos de aplicación con PostgreSQL y Node reales. No se usa para sustituir ninguna medición de distribución o falla del lote con Nginx.
