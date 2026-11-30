# API Y MODELO DE DATOS

Contrato de la revisión de preentrega. La demostración y las mediciones de esta revisión se incorporarán en un anexo experimental; los códigos esperados no son resultados de una corrida.

## 1. Interfaz pública

REST/JSON. Nginx es el único punto publicado; el principal escucha internamente en 3000. `X-Request-Id` identifica cada solicitud; si es válido se propaga y si falta o no es válido se genera otro. `Idempotency-Key` es obligatoria para `POST /api/ventas` y no sustituye al identificador de correlación. Los errores de aplicación siguen el formato `{ "error": { "codigo", "mensaje", "requestId" } }`.

| Método | Ruta | Operación | Códigos esperados |
|---|---|---|---|
| GET | `/salud` | Vitalidad del proceso, sin consultar PostgreSQL | 200 si una réplica atiende |
| GET | `/listo` | Preparación del principal: comprueba PostgreSQL y esquema | 200, 503 |
| GET | `/metricas` o `/metricas/1`, `/metricas/2`, `/metricas/3` | Texto Prometheus de la instancia que atiende o de la instancia concreta | 200 si está accesible |
| GET | `/api/productos` | Listar catálogo con `limite` de 1 a 100 (`100` por defecto) y `cursor` de ID exclusivo; devuelve arreglo y `X-Next-Cursor` si quedan filas | 200, 400 |
| POST | `/api/productos` | Crear producto y snapshot de stock inicial | 201, 400, 409 |
| GET | `/api/productos/{id}` | Leer datos y stock | 200, 400, 404 |
| PUT | `/api/productos/{id}` | Cambiar nombre o precio, sin editar stock | 200, 400, 404 |
| DELETE | `/api/productos/{id}` | Borrar un producto sin historial | 204, 400, 404, 409 |
| GET | `/api/ventas` | Consultar ventas | 200 |
| GET | `/api/ventas/{id}` | Consultar venta y detalle | 200, 400, 404 |
| POST | `/api/ventas` | Registrar venta y solicitar despacho | 201, 202, 200, 400, 404, 409, 503 |

El error del proxy cuando no hay upstream disponible no es una respuesta del contrato de aplicación. Una falla persistente de PostgreSQL impide el registro de nuevas ventas; el estado de `/salud` no basta para deducir lo contrario.

### 1.1. Operación crítica

```http
POST /api/ventas HTTP/1.1
Content-Type: application/json
X-Request-Id: venta-ejemplo-001
Idempotency-Key: venta-ejemplo-001

{"cliente":"Tienda Norte","items":[{"productoId":1,"cantidad":2},{"productoId":2,"cantidad":1}]}
```

| Resultado | Significado |
|---|---|
| 201 `confirmada` | Se registró la venta y la confirmación del despacho quedó persistida durante el intento en línea. |
| 202 `confirmacion_pendiente` | La venta y el descuento de stock ya se registraron; la intención de despacho sigue recuperable. Consultar la venta por su `id`. |
| 200 | Repetición de la misma clave y contenido canónico: devuelve la venta y su estado actual, sin un nuevo descuento. |
| 409 `IDEMPOTENCY_KEY_EN_CONFLICTO` | La clave ya corresponde a un contenido canónico diferente. |
| 409 `STOCK_INSUFICIENTE` | No se pudo descontar el stock solicitado; no se persiste la venta rechazada. |
| 400 / 404 | Solicitud o clave inválida, ítems repetidos, cantidad no positiva, o producto inexistente según el caso. |
| 503 | Persistencia no disponible o fallo temporal controlado del servicio, según el error registrado. |

Los ítems se normalizan en orden ascendente por producto antes de comparar el contenido y adquirir los bloqueos. Los productos repetidos en el mismo pedido se rechazan. Un timeout del secundario normalmente deja la venta pendiente; no equivale por sí mismo a una respuesta HTTP 504 al cliente.

## 2. Servicio de despachos (privado)

El secundario escucha en 3001 y no se publica al cliente. Consume `POST /despachos` con `ventaId` y permite `GET /despachos/{id}` para consulta interna. La escritura deduplica por `ventaId`, por lo que admite la repetición cuando se pierde la primera respuesta. Puede proteger las rutas de despacho con el secreto Bearer opcional `SECRET_DESPACHOS`. Expone internamente `/salud` y `/listo` para separar vitalidad de preparación. El retraso artificial `DESPACHO_RETRASO_MS` se utiliza solo en la variante lenta del laboratorio.

## 3. Persistencia y consistencia

Las fuentes del DDL son el [esquema inicial](<../06_Codigo/inventario-distribuido/base-datos/init.sql>) y la [migración de ventas durables](<../06_Codigo/inventario-distribuido/base-datos/02_ventas_durables.sql>). La base de datos mantiene:

| Entidad | Función |
|---|---|
| Producto y stock inicial | `sku` único, cantidades no negativas y referencia al stock de origen para verificar movimientos. Un producto sin historial puede borrarse con su snapshot; el historial referenciado sigue protegido. |
| Venta e ítems | Estado, total, referencia de despacho y líneas; se protege la unicidad de la clave y se conserva el dato necesario para comparar el contenido canónico. |
| Movimiento | Cantidad signada por operación y stock resultante; referencia a producto y venta según el tipo. |
| `despacho_pendiente` (bandeja de salida) | Vincula venta y `request_id`, con control de reclamación y reintento, fuera de la memoria de una réplica. Los pendientes confirmados se eliminan de la bandeja; su estado queda en `venta` y `despacho`. |
| Despacho | Identidad única por venta, usada para que múltiples intentos no creen varios despachos. |

En una transacción local se aplica el descuento condicionado a `stock >= cantidad`, se registra el detalle y el movimiento, y se conserva la intención de despacho. El orden consistente de productos reduce interbloqueos. La invocación de red ocurre después del commit. La confirmación del secundario y la de la venta no forman un commit distribuido: si la respuesta se pierde, la reconciliación puede repetir el intento y recuperar el despacho ya persistido.

### 3.1. Invariantes que se cotejan en E5 y E3

| Invariante | Evidencia |
|---|---|
| `stock_actual = stock_inicial + suma(movimientos signados)` | Snapshot antes/después y consulta de desviaciones. |
| `stock_actual >= 0` | Restricción y estado persistido. |
| Un rechazo esperado no crea venta ni movimiento | Comparar respuestas, ventas y movimientos de la corrida. |
| Misma clave y cuerpo no crea segunda venta ni movimiento | Solicitudes simultáneas y repetidas y consulta por clave. |
| Una venta aceptada tiene líneas, movimientos e intención de despacho coherentes | Estado persistido y unión de ventas, detalles, movimientos y outbox. |
| Cada venta aceptada termina con un solo despacho cuando la dependencia se recupera | Recuento persistido por venta y seguimiento de pending a confirmada, con ventana de espera declarada. |

Las latencias externas, la latencia del intento interno y el tiempo de reconciliación son mediciones distintas; el plan establece cuál registrar en cada escenario.
