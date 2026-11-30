# FICHAS EXPERIMENTALES E1–E6

## Preparación común

Cada prueba se ejecuta desde la raíz de código en un proyecto Compose separado (por defecto `inventario-auditoria`) y contra `127.0.0.1:19080`, nunca contra el entorno compartido. Registrar configuración sin secretos, revisión, versiones, CPU, memoria, red, fixture y topología. Verificar `/salud` y `/listo` antes de aplicar carga. Toda falla inducida se limita al proyecto de pruebas.

La revisión se instrumentó con el [ejecutor de laboratorio](<../06_Codigo/inventario-distribuido/pruebas/ejecutar.py>), el [procesador por corrida](<../06_Codigo/inventario-distribuido/pruebas/analizar.py>) y el [consolidador](<../06_Codigo/inventario-distribuido/pruebas/consolidar.py>). El [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>) vincula cada resultado a su corrida. Las corridas históricas de [datos](<../06_Codigo/inventario-distribuido/datos>) quedan separadas. Planificar al menos tres repeticiones por condición cuando sea viable, sin presentar cargas distintas como repeticiones mutuas.

## E1 — Operación normal

| Campo | Contenido |
|---|---|
| ID y característica | E1 — rendimiento base |
| Hipótesis | Sin falla y con tres instancias, ≥99 % de las ventas se confirmarán (HTTP 201), con p95 ≤500 ms en la carga base. |
| Topología | Nginx, `principal1/2/3`, secundario y PostgreSQL activos en un host; cliente HTTP de carga. |
| Condiciones | 10 llegadas/s durante 10 s, capacidad de VUs del script y catálogo reproducible del fixture. |
| Mecanismo | Balanceo `least_conn`, transacción de venta y llamada REST al secundario. |
| Procedimiento | `python pruebas/ejecutar.py E1 --repeticiones 3`; validar topología y preparación, conservar métricas y k6 por corrida. |
| Indicador y fórmula | p50/p95/p99 del POST; porcentaje de confirmadas = HTTP 201 con `confirmada` / emitidas × 100; indicar correlación, iteraciones descartadas y HTTP 202 por separado. |
| Resultados | Histórico: 302 HTTP 201 y p95 conjunto 103,8 ms. Revisión: 302/302 confirmadas; p95 por corrida 28,46/29,79/48,71 ms. |
| Evidencias | [E1 histórico](<../06_Codigo/inventario-distribuido/datos>); anexo: comandos, fixture, `k6.json`, resumen, entorno y métricas. |
| Interpretación | La carga impone una tasa; solo permite contrastar la latencia de referencia, no inferir capacidad máxima. |

## E2 — Caída de instancia

| Campo | Contenido |
|---|---|
| ID y característica | E2 — disponibilidad y tiempo de recuperación |
| Hipótesis | Al detener una de tres instancias, se aceptará ≥95 % de las ventas emitidas durante la ventana; si se observa interrupción, el RTO será ≤15 s. |
| Topología | Misma que E1; `principal1` es objetivo de la parada; las otras réplicas permanecen activas. |
| Condiciones | Carga continua planificada de 10 llegadas/s durante 60 s; registrar UTC y los límites efectivos de la condición. |
| Mecanismo | Detección pasiva, upstream con resolución dinámica y reintento acotado de la venta idempotente. No se atribuye un RTO teórico a `fail_timeout`. |
| Procedimiento | `python pruebas/ejecutar.py E2 --repeticiones 3`; guardar eventos de parada y regreso, sondeo HTTP con timestamps y tráfico de venta. Corroborar el upstream y que se reincorpore una instancia con el DNS actualizado. |
| Indicador y fórmula | Disponibilidad = confirmadas / completadas × 100, asignadas por timestamp del check entre parada confirmada y comienzo de reincorporación. Conservar estados de la corrida completa. RTO = primer éxito de una racha de tres tras interrupción del sondeo menos inicio de la pérdida; no confundir con regreso del contenedor. |
| Resultados | Histórico: 601 HTTP 201 sin verificar RTO. Revisión: 444/445, 443/444 y 442/443 confirmadas en ventana; un 502 por corrida. Ningún fallo de `/listo` (450 sondeos), por lo que no hay RTO del sondeo. |
| Evidencias | [E2 histórico](<../06_Codigo/inventario-distribuido/datos/E2-caida.json>); anexo: registros de sondeo y eventos, NDJSON, logs de proxy/principales y marcas comunes. |
| Interpretación | Si no se observaron fallos de servicio, declarar continuidad dentro de la resolución de medición. No inferir recuperación a partir de tres 200 si no se verificó una interrupción. |

## E3 — Dependencia detenida o lenta

| Campo | Contenido |
|---|---|
| ID y característica | E3 — degradación, timeout de comunicación y recuperación de pendientes |
| Hipótesis | Ante parada o retraso mayor que el timeout interno, la venta queda registrada y puede devolver 202; tras recuperar el secundario, cada venta aceptada converge a un único despacho sin nuevo descuento. |
| Topología | Misma que E1; la variante detenida para el secundario, la lenta aplica `DESPACHO_RETRASO_MS` en el proyecto de laboratorio. |
| Condiciones | Al menos 100 solicitudes por variante (10 llegadas/s durante 10 s); documentar timeout aplicado, retraso artificial, límite HTTP de cliente de 3 s para los checks y horizonte para reconciliación. |
| Mecanismo | Outbox persistido con el stock y la venta, timeout interno, respuesta controlada, reintentos espaciados y deduplicación por venta. |
| Procedimiento | `python pruebas/ejecutar.py E3 --variante caida --repeticiones 3` y `python pruebas/ejecutar.py E3 --variante lenta --repeticiones 3`; registrar cuándo se pierde y recupera el secundario y verificar los estados de las ventas correspondientes. |
| Indicador y fórmula | Tasa interna = (errores no timeout + timeouts) / intentos HTTP reales × 100. Informar 202, p95/latencia máxima externa, tiempos internos registrados y tiempo a confirmación tras recuperar la dependencia. |
| Resultados | Histórico: 101 HTTP 202, sin evidencia interna. Revisión: 301/301 y 302/302 HTTP 202 en parada y lentitud. Los primeros intentos registraron 301 errores de parada y 302 timeouts de lentitud, respectivamente. Las seis corridas drenaron la cola sin nuevo descuento al restaurar el secundario. |
| Evidencias | [E3 histórico](<../06_Codigo/inventario-distribuido/datos/E3-dependencia.json>); anexo: NDJSON por variante, métricas de intentos por resultado, eventos, logs y consultas de ventas, outbox y despachos. |
| Interpretación | Una conexión rechazada puede responder antes de 2 s; el caso lento debe distinguirse por la clasificación del intento. Una respuesta 202 no es confirmación de despacho. |

## E4 — Escalabilidad horizontal

| Campo | Contenido |
|---|---|
| ID y característica | E4 — escalabilidad y rendimiento por número de instancias |
| Hipótesis | El throughput aumentará al pasar de 1 a 2 y a 3 instancias bajo carga comparable; se contrasta latencia con p95 ≤500 ms en cada condición. |
| Topología | Nginx, secundario y PostgreSQL idénticos; 1, 2 o 3 servicios principales activos. Verificar que la configuración efectiva del upstream no confunda el control con una caída permanente. |
| Condiciones | 50 VUs durante 15 s con catálogo de carga reproducible; 150 VUs como serie de presión distinta. Mantener mismo estado inicial y registrar recursos del servidor y del cliente. |
| Mecanismo | Servicio sin afinidad de sesión y `least_conn`. `constant-vus` es carga cerrada. |
| Procedimiento | `python pruebas/ejecutar.py E4 --instancias N --vus 50 --repeticiones 3`, reemplazando `N` por 1, 2 y 3. Alternar orden entre repeticiones cuando sea viable; usar `--vus 150` para presión y registrar distribución por instancia. |
| Indicador y fórmula | Completadas / segundos de ventana medida, p50/p95/p99, errores y distribución por instancia. Comparar dentro de cada nivel de VUs. |
| Resultados | **Lote revisado (18 corridas, 6 por nivel a 50 VUs):** medianas 278,6 → 418,6 → 480,8 req/s con 1, 2 y 3 réplicas (+50,2 % y +14,9 %); rangos 271,4–312,6, 375,6–480,1 y 446,0–507,5. 0 % de errores en las 18; p95 entre 143,4 y 260,0 ms, todas bajo 500 ms. Reparto uniforme (2 réplicas ≈ 50 %/50 %; 3 réplicas ≈ 1/3 cada una). Histórico, para contraste: 367,6/424,7/357,3 req/s con 50 VUs y p95 727,4 ms con 150 VUs y 3 instancias. |
| Evidencias | [Anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>) con identificador por corrida, NDJSON, logs por instancia y [muestreo de recursos](<../07_Entrega/Evidencias/recursos-e4.csv>); [series históricas](<../06_Codigo/inventario-distribuido/datos>). |
| Interpretación | El escalado es monotónico en este entorno, pero con rendimientos decrecientes: la primera réplica adicional aporta más que la segunda. Eso es compatible con un recurso compartido aguas abajo, sin que estas mediciones lo identifiquen por sí solas. Más VUs no fija mayor tasa de llegada, y la comparación no exige ni demuestra crecimiento lineal. |

## E5 — Concurrencia y consistencia

| Campo | Contenido |
|---|---|
| ID y característica | E5 — stock, concurrencia, persistencia e idempotencia |
| Hipótesis | Stock 20, 50 ventas únicas por una unidad, con el secundario disponible: 20 ventas confirmadas (201) y 30 rechazos de stock (409), saldo 0 y sin desvíos. Un replay simultáneo de una clave no produce una segunda venta y un cuerpo distinto produce 409. |
| Topología | Varias instancias principales activas con PostgreSQL común e instrumentación por instancia; secundario disponible. |
| Condiciones | Producto de prueba 3, una iteración por VU para 50 solicitudes concurrentes; aislar cualquier prueba complementaria de idempotencia del cálculo 20/30. |
| Mecanismo | Actualización condicional, orden canónico de ítems, restricciones, transacción local con outbox y unicidad por clave. |
| Procedimiento | `python pruebas/ejecutar.py E5 --repeticiones 3`; capturar snapshots antes/después; ejecutar además regresiones para replay igual en paralelo, conflicto de cuerpo y ventas multiproducto. |
| Indicador y fórmula | Respuestas funcionalmente correctas / completadas × 100; desviación = stock final − (stock inicial + movimientos netos); contar discrepancias y duplicados persistidos. |
| Resultados | Histórico: 20 HTTP 201 y 30 HTTP 409 sin snapshots. Revisión: mismo patrón en tres corridas; stock 20 → 0, movimiento neto −20 y desvío cero, cotejados en SQL. Los replays y ventas multiproducto se verifican aparte en la integración nativa. |
| Evidencias | [E5 histórico](<../06_Codigo/inventario-distribuido/datos/E5-concurrencia.json>); anexo: NDJSON, snapshots SQL, detalle, movimientos, ventas por clave y despachos. |
| Interpretación | El 409 esperado es un rechazo funcional, no una falla del servicio. Las respuestas correctas no sustituyen la consulta de invariantes. |

## E6 — Trazabilidad de extremo a extremo

| Campo | Contenido |
|---|---|
| ID y característica | E6 — observabilidad |
| Hipótesis | ≥95 % de ventas presentará un mismo ID válido desde el envío/respuesta hasta el despacho. |
| Topología | Nginx, principales, secundario y PostgreSQL activos, con logs separados por componente. |
| Condiciones | 100 solicitudes con `X-Request-Id` de cliente y otras 100 sin cabecera para validar generación. Usar prefijos y ventanas distintos por corrida. |
| Mecanismo | Propagar el mismo ID válido; registrar ID y ruta por componente; preservar la correlación del despacho aun si ocurre después de responder. |
| Procedimiento | `python pruebas/ejecutar.py E6 --repeticiones 3`; recuperar ID devuelto, compararlo con el enviado cuando aplique y cruzar los conjuntos de Nginx, principales y secundario por ID exacto. Registrar ventana de espera si hubo despachos pendientes. |
| Indicador y fórmula | Tamaño de la intersección entre IDs válidos de cliente y cada componente / ventas emitidas × 100. Separar por fase y registrar faltantes y duplicados. |
| Resultados | Histórico: 100 checks de presencia sin intersección de logs. Revisión: 600/600 ventas correlacionadas; en las tres corridas cada modo registró 100/100 IDs válidos y presentes en los tres servicios. |
| Evidencias | [E6 histórico](<../06_Codigo/inventario-distribuido/datos/E6-trazabilidad.json>); anexo: IDs enviados/devueltos, logs separados, extracción y cálculo. |
| Interpretación | Un ID en un solo componente no es trazable. La política de agrupación debe distinguir intentos del mismo despacho de ventas distintas. |

## Consolidación

Cada resultado revisado se vincula al manifiesto y los artefactos de su corrida; el anexo y la [matriz](<00_Matriz_Trazabilidad.md>) lo distinguen de la evidencia histórica. Un comando exitoso no sustituye el contraste de los indicadores ni, cuando aplica, la validación del estado persistido.
