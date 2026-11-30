# MATRIZ DE TRAZABILIDAD

La columna histórica utiliza los [datos de k6 del 29 de noviembre de 2026](<../06_Codigo/inventario-distribuido/datos>); la validación instrumentada de la revisión se documenta en el [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>) y en el contraste final. La matriz no asigna puntajes y no mezcla resultados de ambos entornos.

## 1. Características, hipótesis y evidencias

| Característica | Hipótesis verificable | Mecanismo | Indicador y criterio | Prueba | Evidencia histórica y evidencia del lote | Resultado histórico verificable |
|---|---|---|---|---|---|---|
| Disponibilidad | Tras perder una de tres instancias, se confirmará ≥95 % de las ventas completadas en la ventana de caída | Nginx `least_conn`, detección pasiva y reintento acotado | 5.1, confirmadas / completadas en la ventana × 100 | E2 | [k6 E2](<../06_Codigo/inventario-distribuido/datos/E2-caida.json>); en el anexo, check de ventas y eventos de parada | 601/601 HTTP 201 en la corrida completa, ventana no corroborada |
| Tolerancia a fallos | Si se observa pérdida de preparación, se espera recuperación en ≤15 s; de lo contrario, se contrasta continuidad del sondeo | Varias instancias y DNS dinámico al reincorporar | 5.2, recuperación sostenida − inicio de pérdida | E2 | Anexo: marcas de eventos y serie de `/listo` | RTO no verificable; 0,95 s anotados sin serie de evidencia |
| Tolerancia a fallos de dependencia | La venta se aceptará con 202 cuando no se confirme despacho en línea y convergerá a un despacho al recuperar la dependencia | Timeout, commit local con outbox, backoff y deduplicación | Estado y latencias externas; fallo interno y convergencia por separado | E3 | [k6 E3](<../06_Codigo/inventario-distribuido/datos/E3-dependencia.json>); anexo: logs internos, métricas y estado SQL | 101 HTTP 202, ≤112 ms; no verifica timeout ni recuperación |
| Escalabilidad | Agregar réplicas puede aumentar el throughput a carga constante; se contrasta la magnitud y la dirección | Aplicación replicable y balanceo | 5.3, solicitudes completadas / s, comparación 1/2/3 | E4 | [Series E4](<../06_Codigo/inventario-distribuido/datos>); anexo: topología, distribución, fixture y métricas de cliente | 367,6/424,7/357,3 req/s con 50 VUs; sin aumento monotónico || Rendimiento | Bajo la carga base de E1 p95 ≤500 ms; se contrasta por separado en E4 | Medición externa de latencia | 5.4, p50/p95/p99 y tasa de error | E1, E4 | [NDJSON crudos](<../06_Codigo/inventario-distribuido/datos>); anexo: resumen y dispersión por condición | p95 103,8 ms conjunto en E1; 727,4 ms para 150 VUs/3 instancias en E4 |
| Concurrencia | Con stock 20, 50 solicitudes únicas tendrán 20 confirmaciones y 30 rechazos; los replays no crearán otra venta | Actualización condicional; idempotencia por clave y huella | 5.5, respuestas correctas / completadas × 100 y cotejo SQL | E5 e integración | [k6 E5](<../06_Codigo/inventario-distribuido/datos/E5-concurrencia.json>); anexo: snapshots e integración nativa | 20 HTTP 201, 30 HTTP 409 esperados; persistencia no verificada |
| Consistencia | Se conservarán las invariantes de stock, movimientos, unicidad y despacho | Transacción, restricciones SQL, outbox y despacho deduplicado | 5.6, 0 violaciones y convergencia si aplica | E5, E3 | Anexo: snapshots SQL y reconciliación por corrida | Sin estado persistido archivado |
| Comunicación | Se podrá medir por separado si el enlace falla, expira o tiene éxito | REST interno, timeout, métricas y logs | 5.7, (errores sin timeout + timeouts) / intentos reales × 100 | E3 | Anexo: registros de intentos internos y metadatos; no se confunden con el POST cliente | Tasa y latencia internas no verificables |
| Observabilidad | ≥95 % de ventas se podrá seguir de cliente a proxy, principal y secundario | X-Request-Id validado, persistido y registrado | 5.8, intersección de IDs válidos / total × 100 | E6 | [k6 E6](<../06_Codigo/inventario-distribuido/datos/E6-trazabilidad.json>); anexo: validación de IDs y logs por componente | 100 checks de presencia en respuesta; no acredita trazabilidad |

## 2. Cobertura de la rúbrica vigente (10 puntos)

| Criterio | Máximo | Evidencia y estado de cierre |
|---|---:|---|
| Arquitectura distribuida | 1,0 | [Cuatro diagramas Mermaid](<../02_Diseno/02_Diagramas.md>), definición y topología del lote aislado. No implica disponibilidad ante pérdida de host. |
| Comunicación entre nodos | 1,0 | [Contrato REST](<../02_Diseno/03_API_y_Modelo_Datos.md>) y primeros intentos clasificados por error o timeout en E3. |
| Disponibilidad y balanceo | 1,5 | Tres ventanas E2 superaron el 95 %, con un 502 de venta por corrida. |
| Tolerancia a fallos | 1,5 | E3 verifica degradación y reconciliación, con parada y lentitud; el RTO de E2 no es medible con los sondeos observados. |
| Escalabilidad y rendimiento | 1,5 | E4 con seis corridas por nivel: 278,6 → 418,6 → 480,8 req/s medianos, 0 % de errores y p95 ≤ 260 ms. No se identifica el recurso limitante con perfilado. |
| Concurrencia y consistencia | 1,0 | E5 verifica snapshots y la integración nativa verifica idempotencia y orden concurrente de productos. |
| Despliegue y observabilidad | 1,0 | [Protocolo de observabilidad](<../04_Operacion/02_Observabilidad.md>) y evidencia de cruce puntual y agregado de E6 en WSL. |
| Investigación y evidencias | 1,0 | [Metodología](<../01_Informe/04_Metodologia.md>), resultados históricos, fichas y anexo instrumentado por corrida. |
| Sustentación técnica | 0,5 | [Guion](<../04_Operacion/03_Guion_Video.md>); registro de 12–15 minutos y explicación de cada integrante pendientes. |

## 3. Contraste del lote revisado en WSL

| Indicador | Resultado medido | Lectura |
|---|---|---|
| 5.1 Disponibilidad | 444/445, 443/444 y 442/443 ventas confirmadas en la ventana de E2 | Las tres superan 95 %; hubo un 502 de venta por corrida. |
| 5.2 Recuperación | 0/150 fallos de `/listo` por corrida de E2 | No hay RTO calculable con esta sonda; no equivale a RTO cero. |
| 5.3 Escalabilidad | 18 corridas, 6 por nivel: 278,6 / 418,6 / 480,8 req/s medianos con 1 / 2 / 3 réplicas; reparto uniforme (2 réplicas ≈ 50 % cada una; 3 ≈ 1/3) | Aumento monotónico con rendimientos decrecientes: +50,2 % y +14,9 %. No se extrapola a linealidad ni a varios hosts. |
| 5.4 Rendimiento | p95 de E1: 28,46/29,79/48,71 ms; p95 de E4: 143,4–260,0 ms en las 18 corridas | Cumple la referencia de 500 ms en todas las cargas medidas, incluida 3 réplicas. |
| 5.5 Concurrencia | Tres corridas E5: 20 HTTP 201 y 30 HTTP 409 por corrida | Rechazos esperados corroborados con el estado persistido. |
| 5.6 Consistencia | E5: saldo final 0, neto −20 y desvío cero; E3: sin segundo descuento al recuperar | Invariantes verificadas en los casos de laboratorio. |
| 5.7 Comunicación | E3: 301 errores iniciales sin timeout en parada y 302 timeouts iniciales en lentitud | 202 al cliente en ambas variantes; reintentos y drenado se informan por separado. |
| 5.8 Observabilidad | E6: 600/600 ventas cruzadas en los tres logs, con 100/100 por fase de cada corrida | Cumple ≥95 % en la muestra, con criterio de intersección y unicidad. |

El desglose y la interpretación están en los [resultados del informe](<../01_Informe/05_Resultados.md>) y, por corrida, en el [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>). Cada valor nuevo se vincula a un artefacto identificable, aunque no alcance el umbral.
