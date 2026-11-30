# GUION DE SUSTENTACIÓN

**Duración objetivo:** 13:30 minutos (rango exigido: 12–15). Cada integrante se presenta y explica una decisión técnica y una prueba con su indicador. La demostración usa un proyecto Compose o laboratorio aislado con datos de prueba. Las mediciones finales se presentan solo si figuran en el anexo; si falta una corrida o un artefacto, se declara la limitación. El guion no acredita grabación ni aprobación experimental.

## 1. Distribución de la exposición

| Tiempo | Responsable del bloque | Decisión y evidencia |
|---|---|---|
| 0:00–1:00 | Presentación del equipo | Problema: evitar sobreventa sin depender de que el despacho responda de inmediato. |
| 1:00–3:00 | Arquitectura | Cuatro diagramas, REST, DNS y dominio de fallo de un host; contrastar vitalidad y preparación. |
| 3:00–4:30 | Backend de inventario | CRUD, integridad del historial e idempotencia; mostrar una venta y reproducirla. |
| 4:30–7:00 | Operación y rendimiento | E1/E4: carga declarada, 1/2/3 instancias, throughput y p95 con reparto medido. |
| 7:00–10:00 | Resiliencia | E2/E3: inducir falla de forma controlada y enseñar continuidad, 202, timeout y reconciliación con evidencia obtenida. |
| 10:00–11:30 | Concurrencia | E5: comparar respuestas y snapshots de stock/movimientos. |
| 11:30–12:30 | Observabilidad | E6: recorrer un ID y explicar cómo se calcula la proporción trazable. |
| 12:30–13:30 | Cierre del equipo | Resumen verificable y límites físicos, experimentales y de despliegue. |

## 2. Demostración funcional

Mostrar el entorno y los contenedores activos. Consultar `/salud` y `/listo` y repetir llamadas por Nginx; mostrar `X-Instance` o el identificador del cuerpo de salud. Explicar que `least_conn` elige por conexiones activas y que el reparto no tiene por qué ser un ciclo estricto. `/panel/` puede apoyar el recorrido, pero el resultado se comprueba con estados HTTP y registros.

1. Crear un producto sin historial, leerlo, actualizar nombre o precio, eliminarlo y comprobar 404 al consultarlo. Usar un SKU nuevo en cada ensayo.
2. Sobre un producto del fixture con stock disponible, enviar una venta con clave e ID exclusivos de la demostración. Consultar inventario y venta. Mostrar 201 si hubo confirmación en línea o 202 si sigue `confirmacion_pendiente`.
3. Repetir la misma clave y contenido y verificar HTTP 200, mismo ID de venta y stock sin cambios adicionales. Cambiar el cuerpo conservando la clave y verificar `409 IDEMPOTENCY_KEY_EN_CONFLICTO`. No reutilizar las claves de una grabación anterior.

## 3. Fallas y resultados

**E2 — Caída de un principal.** Mostrar tráfico de venta y el evento registrado por el ejecutor; si se repite en vivo, detener solo una instancia del proyecto aislado y restaurarla. Comparar serie externa y estados de upstream. Explicar que `max_fails` y `fail_timeout` no son sondas activas ni equivalen a RTO. Si no hubo interrupción observable, decirlo y mostrar la resolución del sondeo; si hubo una, enseñar el cálculo con timestamps y tres éxitos sostenidos. Si solo se dispone del histórico, el dato defendible es 601/601 en la corrida completa, no un RTO de 0,95 s verificado.

**E3 — Secundario detenido y lento.** En la demostración aislada, detener el secundario, enviar una venta nueva y enseñar el 202 y la consulta por ID. Arrancar el secundario y mostrar en registros y en la base de datos si la venta confirma un solo despacho sin un segundo descuento. Para la variante lenta del laboratorio, comparar el retraso configurado, el timeout medido en el intento interno y la latencia total del cliente. Si una variante no se ejecutó, mencionarla como pendiente. El E3 histórico obtuvo 101 respuestas 202 y máximo 111,8 ms: no verificó el vencimiento del timeout de 2 s.

**E4 — Escala.** Presentar una tabla con VUs, duración, réplicas, reparto, throughput y percentiles. No usar el resultado de tres instancias para deducir que agregar réplicas siempre aumenta rendimiento: en los datos históricos dos instancias rindieron más en la serie de 50 VUs y el p95 con 150 VUs/3 réplicas fue 727,4 ms. Comentar qué métricas faltan si no se identificó el recurso limitante.

**E5 — Concurrencia.** Mostrar 50 ventas por una unidad contra stock inicial 20 en el producto de prueba y el contraste entre respuestas, saldo, movimientos y unicidad. La ejecución histórica registró 20 HTTP 201 y 30 HTTP 409; afirmar que quedó saldo cero sin desviaciones únicamente si se muestra el estado medido. Defender el `UPDATE` condicional y la transacción.

**E6 — Correlación.** Mostrar el ID validado en solicitud/respuesta, el access log JSON del proxy y los logs del principal y secundario. Explicar que una confirmación asíncrona puede llegar después de la respuesta HTTP. La tasa se calcula por intersección, no por contar coincidencias en un log unido. No afirmar 100 % sin el cálculo y la evidencia por componente.

## 4. Material y cierre

- Tener a mano los [diagramas](<../02_Diseno/02_Diagramas.md>), las [fichas](<../03_Pruebas/01_Fichas_E1_E6.md>), los [resultados históricos](<../01_Informe/05_Resultados.md>) y, cuando esté listo, el anexo nuevo. Mostrar en pantalla cuál revisión se está enseñando.
- Ensayar el arranque y la recuperación en el proyecto de laboratorio; comprobar el puerto y no apuntar al despliegue compartido. Registrar eventos, métricas y estados antes de grabar. Si un escenario tarda más que su bloque, presentar su evidencia fechada junto a una inyección breve y segura.
- Cerrar diferenciando aceptación de venta, despacho confirmado y disponibilidad de la infraestructura. La redundancia no cubre la pérdida de Nginx, PostgreSQL ni el host. Presentar hallazgos confirmados y pendientes sin sumar indicadores cuyo nivel de cumplimiento no se verificó.
- Verificar el rango de duración y que cada integrante intervenga con una decisión y una medición. El video se entrega aparte; este guion no lo reemplaza.
