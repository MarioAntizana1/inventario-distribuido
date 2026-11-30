# 2. MARCO CONCEPTUAL

## 2.1. Distribución y fallos parciales

Un sistema distribuido reúne elementos de cómputo independientes que aparecen ante el usuario como un sistema coherente (Tanenbaum & van Steen, 2017). Procesos separados pueden perderse por separado aunque compartan un host; el fallo de ese host sigue afectándolos a todos. La aplicación usa REST/JSON sobre HTTP entre servicios y el protocolo de PostgreSQL para acceder a la persistencia. HTTP facilita la reproducción de solicitudes y la inspección de la respuesta sin exigir un cliente especializado.

## 2.2. Resiliencia y balanceo

La redundancia del principal permite que Nginx considere instancias alternativas ante determinados fallos. `least_conn` favorece el destino con menos conexiones activas. El proxy observa fallos de solicitudes reales; no realiza por ello un sondeo activo. La resolución DNS dinámica vuelve a consultar las direcciones de las réplicas y permite distinguir el nombre de servicio de una IP de contenedor reemplazable. La vitalidad (`/salud`) indica que la instancia responde; la preparación (`/listo`) indica si puede operar con su persistencia.

Un timeout limita la espera de una invocación, pero no prueba que el receptor no ejecutó el trabajo (Kleppmann, 2017). Por esta razón, un reintento de venta requiere una clave de idempotencia y un contenido consistente. Si el secundario no responde, una bandeja de salida transaccional (*outbox*) conserva la intención de despacho en la misma transacción que registra la venta. Un proceso de recuperación puede intentar de nuevo sin modificar el stock; el secundario deduplica el despacho por venta. Esto no equivale a una transacción distribuida ni garantiza entrega exactamente una vez: permite intentos repetidos con un efecto lógico único.

## 2.3. Disponibilidad, recuperación y rendimiento

La disponibilidad percibida por el cliente es `éxitos / solicitudes totales × 100` en una ventana definida. Para E2 interesa la ventana de caída, además de la corrida completa. El objetivo de tiempo de recuperación (*Recovery Time Objective*, RTO) fija un máximo de 15 s en la rúbrica. El tiempo observado se mide entre la pérdida de la instancia y el primer éxito de una racha sostenida tras una interrupción observable. Si el servicio público no se interrumpe, se documenta la continuidad y la resolución del sondeo, no una recuperación implícita. La reincorporación del contenedor se mide por separado.

El throughput es el número de solicitudes completadas por segundo. Un percentil p95 de 500 ms indica que al menos el 95 % de las latencias de la muestra son de 500 ms o menos. Un escenario de tasa de llegada fija controla inicios por segundo; uno de usuarios virtuales constantes (*constant-vus*) es cerrado: las solicitudes nuevas de cada usuario dependen de que termine la iteración anterior. Agregar usuarios virtuales no equivale a fijar una tasa de llegada mayor. Una meseta de throughput puede deberse a varios recursos y no identifica por sí sola cuál limita al sistema.

## 2.4. Concurrencia y consistencia

No basta leer el stock y luego escribirlo, pues dos transacciones podrían consultar simultáneamente el mismo valor. Una actualización condicional en PostgreSQL vuelve a evaluar la condición `stock >= cantidad` bajo bloqueo de fila. En la misma transacción se escriben la venta, sus líneas, los movimientos y la intención de despacho. En este modelo `stock_actual = stock_inicial + suma(movimientos signados)` y `stock_actual >= 0`; una venta aceptada y aún pendiente de despacho ya descuenta stock. Un rechazo por stock no debe crear una venta ni un movimiento. Una clave admitida debe identificar como máximo una venta, y una venta como máximo un despacho.

## 2.5. Observabilidad

Los logs describen eventos y su momento; las métricas cuantifican su frecuencia y duración. La correlación mediante `X-Request-Id` une solicitudes y respuestas observadas en el cliente, el proxy y los servicios. Con despacho asíncrono, correlacionar una venta requiere conservar el identificador original y aceptar que la visita al secundario ocurra después de la respuesta HTTP. El porcentaje de trazabilidad se calcula por intersección de identificadores presentes en los componentes exigidos, no por el número de identificadores distintos de todos los logs combinados.
