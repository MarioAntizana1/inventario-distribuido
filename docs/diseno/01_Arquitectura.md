# ARQUITECTURA DEL SISTEMA

Esta especificación describe la revisión de preentrega. Los diagramas y mecanismos definen la topología a verificar, no acreditan que la revisión haya sustituido el despliegue histórico ni que sus pruebas ya se hayan ejecutado.

## 1. Componentes y límites

| Componente | Responsabilidad y estado | Consecuencia de una caída |
|---|---|---|
| Cliente HTTP | Enviar operaciones REST; en las pruebas, k6 y herramientas de sondeo | No es parte del servicio publicado |
| Nginx 1.28 | Punto de entrada, balanceo, resolución DNS y correlación | Punto único de entrada: no hay conmutación del proxy |
| Principal `principal1/2/3` | CRUD de productos, registro y consulta de ventas, ejecución de trabajo persistido de despacho | Una instancia puede perderse si queda otra operativa; sin afinidad de sesión |
| Secundario `secundario` | Recibir despachos por REST privado y persistirlos de forma idempotente | Se mantiene la aceptación de ventas si PostgreSQL está disponible; los despachos pueden quedar pendientes |
| PostgreSQL 16 `bd` | Fuente de verdad para stock, ventas, movimientos, outbox y despachos | Sin réplica: si se pierde, no se puede garantizar el procesamiento de la operación crítica |

La capa de aplicación es replicable: no fija sesiones a un contenedor ni depende de una cola volátil local. Los contadores de observabilidad pueden seguir siendo locales; el estado de negocio vive en PostgreSQL. La topología de laboratorio usa contenedores en una red Docker y un único host, no varios nodos físicos. El host, su motor Docker, PostgreSQL y Nginx son dependencias no redundantes. El secundario y la base de datos no publican puertos hacia el cliente.

## 2. Decisiones técnicas

| Decisión | Mecanismo y motivo |
|---|---|
| REST/JSON sobre HTTP | Reproduce solicitudes con herramientas estándar y facilita seguir el identificador entre componentes. PostgreSQL usa su propio protocolo TCP. |
| Uno a tres contenedores principales | La operación normal requiere redundancia; el caso de una réplica se usa como control en E4. Nginx 1.28 usa `least_conn`, una zona de upstream y el DNS de Docker para resolver direcciones que pueden cambiar al recrear contenedores. |
| Detección pasiva | `max_fails=2` y `fail_timeout=5s` se aplican a fallos observados del upstream. No significan un sondeo periódico ni permiten derivar un RTO. |
| Reintento HTTP acotado | El proxy aplica reintento ante errores configurados. Solo la ruta exacta `/api/ventas` permite reintentar un POST ya enviado (`non_idempotent`) por su clave obligatoria y garantía en la base de datos. |
| Idempotencia | `Idempotency-Key` y una huella del contenido canónico distinguen una repetición legítima de un conflicto. La misma clave no debe volver a descontar stock. |
| Transacción local y outbox | La misma transacción escribe la venta, stock, movimientos e intención de despacho. No mantiene el bloqueo de inventario mientras espera la red. |
| Despacho deduplicado | El secundario identifica el despacho por venta. Si el HTTP se pierde después de persistir, el reintento recupera el despacho existente. |
| Vitalidad y preparación | `GET /salud` indica que el proceso atiende; `GET /listo` comprueba PostgreSQL/esquema en el servicio que recibe la solicitud. Nginx no los sondea de forma activa. |
| Observabilidad por componente | El mismo identificador se propaga por HTTP y persiste con la intención de despacho. Se agregan métricas de instancias distintas con ventanas comparables. |

## 3. Flujos de negocio y recuperación

1. Nginx recibe la venta, normaliza o genera el identificador de solicitud y balancea hacia una instancia principal. El principal valida la clave y el contenido, controla la concurrencia y aplica la operación de stock.
2. PostgreSQL confirma la venta y la intención de despacho juntas. A partir de este momento existe trabajo recuperable aunque la instancia que atendía la solicitud desaparezca.
3. En el intento en línea el principal invoca `POST /despachos` con timeout configurado de 2 000 ms por defecto. Si se confirma el despacho y se actualiza la venta, la respuesta normal es 201. Si aún no hay confirmación, el sistema puede responder 202 con `confirmacion_pendiente`. El límite de la llamada interna no significa que la operación externa completa dure exactamente el mismo tiempo.
4. El trabajo pendiente puede ser reclamado por una instancia principal con una concesión temporal (lease) y reconciliado mediante reintentos espaciados. Un repositorio común de pendientes evita depender de una réplica particular. La primera confirmación persistida cierra el pendiente; la deduplicación reduce intentos repetidos a un único despacho lógico.
5. Un replay con cuerpo canónico igual devuelve 200 con la venta y su estado actual. Una clave reutilizada con otros datos devuelve 409. No se vuelve a descontar inventario en ninguno de esos casos.

## 4. Despliegue verificable

La referencia es [Compose](<../06_Codigo/inventario-distribuido/docker-compose.yml>) y la [configuración de Nginx](<../06_Codigo/inventario-distribuido/nginx/nginx.conf>). El proxy es el único que publica puerto y la configuración base usa `127.0.0.1:19080` en pruebas; el puerto histórico publicado en LAN fue 9080. Los servicios principales escuchan en 3000, el secundario en 3001 y PostgreSQL en 5432, todos internamente. `pgdata` conserva el estado de PostgreSQL. La base aplica la inicialización y la migración en un volumen nuevo; los volúmenes existentes requieren aplicar el procedimiento de actualización documentado, no reinicialización destructiva.

La [matriz de trazabilidad](<../03_Pruebas/00_Matriz_Trazabilidad.md>) define qué observaciones acreditan los mecanismos: caída y reincorporación de un principal (E2), secundario detenido o lento y recuperación del despacho (E3), reparto y capacidad comparada (E4), stock e idempotencia (E5) y correlación extremo a extremo (E6). Estas verificaciones se mantienen separadas de la serie histórica.
