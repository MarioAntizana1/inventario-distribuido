# GUION DE SUSTENTACIÓN — dos integrantes

**Duración objetivo:** 13:30 min (rango exigido: 12–15). **Formato:** grabación de pantalla con cámara opcional.
**Requisito de la rúbrica:** cada integrante explica **una decisión de diseño** y **una prueba con sus indicadores**.

Este guion asigna el reparto. Los nombres «Integrante A» e «Integrante B» se reemplazan al grabar.

| Integrante | Decisión de diseño que defiende | Prueba que defiende |
|---|---|---|
| **A** | Una sola transacción local con bandeja de salida (outbox) e idempotencia por clave y huella, en lugar de una confirmación distribuida en dos fases | **E3** (timeout y recuperación del despacho) y **E6** (trazabilidad) |
| **B** | Nginx como única puerta: `least_conn`, reintento acotado **solo** para la venta idempotente y separación entre vitalidad y preparación | **E2** (disponibilidad y por qué no hay RTO) y **E4** (escalado horizontal) |

> **Regla de honestidad que gobierna todo el video.** Se presentan los números del anexo con su condición. No se declara un RTO que no se pudo observar, no se dice «escalado lineal» y no se atribuye el techo de rendimiento a PostgreSQL sin perfilado. Si algo falla en vivo, se muestra la evidencia grabada y se dice qué falló.

---

## 1. Hoja de tiempos

| Tiempo | Quién | Bloque | Qué se ve en pantalla |
|---|---|---|---|
| 0:00–0:45 | A | Problema y pregunta de investigación | Portada del informe |
| 0:45–1:30 | B | Objetivos y mapa de la defensa | Tabla del objetivo y reparto |
| 1:30–3:30 | A | Arquitectura + **decisión 1** (transacción y outbox) | Diagramas de contexto, componentes y despliegue |
| 3:30–5:20 | B | Demo funcional: CRUD, venta, reintento y conflicto | Terminal + `/panel/` |
| 5:20–7:20 | A | **E3** (parada y lentitud) + **E5** (concurrencia) | Tablas E3 y E5 del anexo |
| 7:20–9:20 | B | **E2** (caída de réplica) + **E4** (escalado) | Tablas E2 y E4 + `recursos-e4.csv` |
| 9:20–10:40 | B | **Decisión 2** (Nginx: balanceo, reintento, salud) | `nginx.conf` y `docker-compose.yml` |
| 10:40–12:10 | A | **E6** (trazabilidad de extremo a extremo) | Logs de Nginx, principal y secundario |
| 12:10–13:30 | B (límites) + A (cierre) | Conclusiones, límites y trabajo futuro | Tabla consolidada del anexo |

Reparto de voz: A ≈ 6:55 · B ≈ 6:35.

---

## 2. Guion literal

### 2.1. Apertura — Integrante A (0:00–0:45)

**Qué decir:**

> «Buenos días. Somos [A] y [B], y presentamos el sistema distribuido de inventario y ventas que construimos para el caso 4.
> El problema es concreto: en una tienda no se puede vender dos veces la última unidad de un producto, y tampoco se puede dejar de vender porque el servicio que confirma el despacho dejó de responder.
> Nuestra pregunta de investigación fue: ¿cómo diseñar el sistema para conservar el stock bajo concurrencia y mantener la operación parcial cuando falla una instancia o una dependencia, con indicadores medibles y reproducibles?»

**En pantalla:** portada del informe con el título completo.

### 2.2. Objetivos y mapa — Integrante B (0:45–1:30)

**Qué decir:**

> «Los objetivos fueron desplegar componentes independientes con comunicación real por red, incorporar resiliencia, medir disponibilidad, recuperación, escalabilidad, concurrencia y trazabilidad, y analizar los resultados con sus límites.
> La defensa va así: [A] explica la decisión de diseño central y las pruebas de recuperación y trazabilidad; yo explico la del balanceador y las pruebas de disponibilidad y escalado. Cerramos con límites.»

**En pantalla:** tabla de objetivo general y específicos del informe.

### 2.3. Arquitectura y decisión 1 — Integrante A (1:30–3:30)

**Qué decir (aprox. 2 min):**

> «El sistema tiene cinco contenedores: Nginx como única puerta publicada, tres réplicas del servicio principal, un servicio secundario que confirma despachos y PostgreSQL. Ninguno comparte memoria con otro: se hablan por HTTP o por SQL.
> **Mi decisión de diseño fue esta:** la venta, el descuento de stock, el detalle, el movimiento y la intención de despacho se escriben en **una sola transacción local** en PostgreSQL. La confirmación remota ocurre después y es reintentable.
> La alternativa clásica era confirmar en dos fases entre principal y secundario. La descarté porque necesita coordinador, bloquea recursos durante la espera de red y, ante una caída, deja transacciones en duda que hay que resolver a mano.
> Con la bandeja de salida, el trabajo queda persistido antes de la primera llamada: si el secundario no responde, la venta existe y el despacho se reintenta hasta confirmarse. Y para que reintentar sea seguro, toda venta exige `Idempotency-Key`; la clave se reserva antes de tocar stock y se guarda una huella del cuerpo. Misma clave y mismo cuerpo devuelven la venta existente; misma clave con otro cuerpo devuelven 409.»

**En pantalla:** diagrama de componentes y diagrama de secuencia del despacho pendiente.

**Frase de cierre del bloque:** «En resumen: consistencia fuerte donde tengo el dato, y tolerancia con reintento idempotente donde tengo la red.»

### 2.4. Demo funcional — Integrante B (3:30–5:20)

**Preparación previa (no se graba):** `.env` con `POSTGRES_PASSWORD` definida, contenedores arriba, puerto libre y claves nuevas.

```bash
docker compose up -d --build --wait
curl -s http://127.0.0.1:19080/listo
```

**Qué decir y hacer:**

> «El sistema corre en contenedores, no en el IDE. Compruebo preparación y balanceo:»

```bash
curl -s http://127.0.0.1:19080/listo; echo
for i in 1 2 3 4 5 6; do curl -s http://127.0.0.1:19080/salud; echo; done
```

> «`/listo` consulta PostgreSQL; `/salud` solo indica que el proceso atiende. Las respuestas muestran qué réplica atendió: el reparto no es un ciclo fijo porque el balanceo usa `least_conn`, conexiones activas.»

**CRUD:**

```bash
P=$(curl -s -X POST http://127.0.0.1:19080/api/productos -H 'Content-Type: application/json' \
  -d '{"sku":"DEMO-01","nombre":"Producto demo","precio":12.50,"stock":5}')
echo "$P"
PID=$(echo "$P" | grep -o '"id":[0-9]*' | head -n 1 | cut -d: -f2)
curl -s "http://127.0.0.1:19080/api/productos/$PID"; echo
curl -s -X PUT "http://127.0.0.1:19080/api/productos/$PID" -H 'Content-Type: application/json' -d '{"precio":15.00}'
curl -s -o /dev/null -w 'DELETE=%{http_code}\n' -X DELETE "http://127.0.0.1:19080/api/productos/$PID"
curl -s -o /dev/null -w 'GET tras borrar=%{http_code}\n' "http://127.0.0.1:19080/api/productos/$PID"
```

> «Crear, leer, actualizar y borrar funcionan. El producto se creó junto con su snapshot de stock inicial, y por eso el borrado es posible cuando no tiene historial; si tuviera ventas o movimientos, el sistema lo protege con 409.»

**Operación crítica (producto 3, stock 20 en la semilla):**

```bash
KEY=demo-$RANDOM
curl -s -X POST http://127.0.0.1:19080/api/ventas \
  -H "Idempotency-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"cliente":"Demo","items":[{"productoId":3,"cantidad":2}]}'; echo
curl -s http://127.0.0.1:19080/api/productos/3; echo
```

> «El stock bajó de 20 a 18 en la misma transacción. Ahora repito exactamente la misma solicitud: debe devolver la misma venta, sin descontar otra vez.»

```bash
curl -s -X POST http://127.0.0.1:19080/api/ventas \
  -H "Idempotency-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"cliente":"Demo","items":[{"productoId":3,"cantidad":2}]}'; echo
```

> «Mismo identificador de venta, y el stock sigue en 18. Y si reutilizo la clave con otro contenido:»

```bash
curl -s -o /dev/null -w 'conflicto=%{http_code}\n' -X POST http://127.0.0.1:19080/api/ventas \
  -H "Idempotency-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"cliente":"Otro","items":[{"productoId":3,"cantidad":1}]}'
```

> «409: la clave ya se usó con otra solicitud. Eso es lo que hace seguro el reintento, tanto del cliente como del balanceador.»

### 2.5. E3 y E5 — Integrante A (5:20–7:20)

**E3 — el secundario se cae y se recupera (1 min).**

> «Detengo el servicio secundario y vendo igual.»

```bash
docker compose stop secundario
KEY2=demo-caida-$RANDOM
R=$(curl -s -X POST http://127.0.0.1:19080/api/ventas \
  -H "Idempotency-Key: $KEY2" -H 'Content-Type: application/json' \
  -d '{"cliente":"Caida","items":[{"productoId":1,"cantidad":1}]}')
echo "$R"
VID=$(echo "$R" | grep -o '"id":[0-9]*' | head -n 1 | cut -d: -f2)
docker compose start secundario
sleep 8
curl -s "http://127.0.0.1:19080/api/ventas/$VID"; echo
```

> «202: la venta quedó aceptada con despacho pendiente. Cuando vuelve el secundario, el reconciliador la confirma sola. En las tres corridas medidas, la cola quedó en cero y **el stock no cambió al reconciliar**: un solo despacho por venta, sin segundo descuento.
> Con el secundario lento, el retraso de laboratorio de 3 s hizo vencer el timeout de 2 s: 302 de 302 primeros intentos se clasificaron como timeout, y el drenado tardó entre 13 y 14 segundos desde que restauré el servicio.»

**E5 — concurrencia (1 min).**

> «La prueba de concurrencia es 50 ventas simultáneas de una unidad sobre un producto con stock 20.»

**En pantalla:** tabla E5 del anexo.

> «Resultado en las tres corridas: 20 confirmadas, 30 rechazadas con 409 por stock insuficiente, stock final 0 y movimiento neto −20. El desvío de la invariante stock final − (stock inicial + movimientos) fue cero, y no hubo movimientos con saldo negativo.
> El 409 no es un fallo: es el rechazo correcto cuando no hay stock. Lo que se demuestra es que **no hubo sobreventa**, y eso se sostiene porque el descuento es un `UPDATE` condicional dentro de la transacción.»

### 2.6. E2 y E4 — Integrante B (7:20–9:20)

**E2 — caída de una réplica (1 min).**

> «En E2 mantuve tráfico de ventas y detuve una de las tres réplicas. En las tres corridas, la disponibilidad dentro de la ventana de caída fue 99,78 %, 99,77 % y 99,77 %: por encima del 95 % que pide la referencia.
> Hubo un error 502 por corrida, transitorio, al cliente de venta. **No hubo ningún fallo en los 150 sondeos de `/listo` de cada corrida**, o sea que no observé una interrupción externa sostenida.
> Por eso, y esto es importante, **no reporto un RTO**: si el sondeo no ve la interrupción, cualquier cifra de recuperación sería un tiempo de sondeo disfrazado. Lo que sí está medido es la continuidad de la venta y el error transitorio.»

**E4 — escalado (1 min).**

> «Para escalabilidad ejecuté 18 corridas, seis por nivel, con 50 usuarios virtuales constantes y el mismo catálogo.»

**En pantalla:** tabla E4 del anexo y `recursos-e4.csv`.

> «Throughput mediano: **278,6 req/s con una réplica, 418,6 con dos y 480,8 con tres**. Es monotónico, pero con rendimientos decrecientes: +50 % en el primer salto y +15 % en el segundo. Cero errores en las 18 corridas y p95 entre 143 y 260 ms, siempre bajo 500.
> El reparto fue parejo: con dos réplicas, 3 049 y 3 027 ventas; con tres, alrededor de un tercio cada una.
> Y una precisión metodológica: `constant-vus` es carga cerrada. Aumentar usuarios virtuales no equivale a aumentar la tasa ofrecida, así que no digo «triplicamos la carga».»

### 2.7. Decisión 2 — Integrante B (9:20–10:40)

**Qué decir:**

> «**Mi decisión de diseño fue concentrar la resiliencia de borde en Nginx**, con tres piezas.
> Primero, `least_conn` en vez de round robin: con latencias desiguales reparte mejor.
> Segundo, el reintento. Nginx, por defecto, **no reintenta peticiones no idempotentes**; en nuestra primera medición eso produjo 66,7 % de disponibilidad y 502 en las ventas que caían en la réplica muerta. La corrección fue habilitar `non_idempotent` **solo en `POST /api/ventas`**, que es la única escritura protegida por clave de idempotencia. Las demás rutas no se reintentan.
> Tercero, separar vitalidad de preparación: `/salud` dice que el proceso vive; `/listo` consulta PostgreSQL y el esquema. Así el balanceador y el operador no confunden «proceso arriba» con «sistema usable».
> Y un detalle de operación: el `upstream` usa resolución DNS dinámica, para que al recrear una réplica Nginx deje de apuntar a una IP vieja.»

**En pantalla:** fragmento de `nginx.conf` con el `map` de `X-Request-Id`, el `upstream` y el bloque `location = /api/ventas`.

### 2.8. E6 — Integrante A (10:40–12:10)

**Qué decir y hacer:**

```bash
RID=demo-traza-$RANDOM
curl -s -o /dev/null -w 'status=%{http_code}\n' -X POST http://127.0.0.1:19080/api/ventas \
  -H "X-Request-Id: $RID" -H "Idempotency-Key: demo-$RANDOM" -H 'Content-Type: application/json' \
  -d '{"cliente":"Traza","items":[{"productoId":1,"cantidad":1}]}'
docker compose logs --no-color nginx principal1 principal2 principal3 secundario | grep "$RID"
```

> «Un mismo identificador aparece en el proxy, en el principal que atendió y en el secundario que confirmó el despacho. El identificador se valida al entrar —letras, números y guiones— y se propaga; si el cliente no lo envía, Nginx genera uno.
> La métrica no es «cuántas veces aparece el ID en un log unido», eso infla el resultado. Es **intersección**: cuántos IDs del cliente están en los tres componentes.
> Resultado: 600 de 600 ventas trazadas en las tres corridas, 100 de 100 con identificador enviado y 100 de 100 cuando el cliente no lo envía. El umbral era 95 %.»

### 2.9. Conclusiones y límites — B y luego A (12:10–13:30)

**Integrante B, límites (40 s):**

> «Qué cubre y qué no. Cubrimos la caída de una réplica y la caída o lentitud del servicio secundario. **No** cubrimos la pérdida del servidor, de PostgreSQL ni de Nginx: todo corre en un solo host, y eso es una limitación declarada, no un olvido.
> Tampoco vendo esto como producción: la API no tiene autenticación de usuarios ni TLS, y está pensada para una red controlada.»

**Integrante A, cierre (40 s):**

> «En síntesis: el sistema conserva el stock bajo concurrencia, sigue aceptando ventas cuando el despacho falla, recupera el despacho sin duplicar el efecto, escala al agregar réplicas y permite seguir una solicitud de extremo a extremo.
> Lo que falta está escrito: perfilar qué limita el escalado, ampliar el dominio de fallo a varios hosts y automatizar la migración en el servidor del proyecto.
> Los datos, el código y las 36 corridas están en el repositorio y en el anexo del informe. Gracias.»

**En pantalla:** tabla consolidada de indicadores del anexo.

---

## 3. Antes de grabar (checklist de 5 minutos)

1. `docker compose down -v && docker compose up -d --build --wait` para partir de semilla limpia; confirmar `/listo`.
2. Producto 3 con stock 20 (semilla). No reutilizar `Idempotency-Key` de un ensayo anterior.
3. Cerrar notificaciones y ventanas que no se usen; ningún correo ni dato personal debe verse en pantalla.
4. Tener abiertas las tablas del anexo en una pestaña y la terminal en otra.
5. Grabar un ensayo completo y cronometrar. Si pasa de 15:00, recortar el bloque de demo, no el de resultados.

## 4. Plan B si algo falla en vivo

| Falla | Qué hacer |
|---|---|
| El contenedor no arranca o `/listo` da 503 | Mostrar el log del error como diagnóstico y pasar a la evidencia grabada del anexo. No improvisar reinicios largos. |
| El stock del producto 3 no es 20 | Usar otro producto con stock y decir el stock real que muestra la consulta. |
| El despacho no se confirma en 15 s | Enseñar la cola (`despacho_pendiente`) y el estado `confirmacion_pendiente`; es el comportamiento correcto, solo más lento. |
| Un comando sale 409 por SKU o clave repetida | Es correcto: explicar por qué y usar una clave nueva. |

## 5. Preguntas probables del docente

| Pregunta | Respuesta corta |
|---|---|
| ¿Por qué no dos fases? | Necesita coordinador, bloquea durante la espera de red y deja transacciones en duda si cae un nodo. La bandeja de salida persistida y el reintento idempotente resuelven lo mismo con menos acoplamiento. |
| ¿Y si el cliente reintenta después de un timeout? | La clave de idempotencia devuelve la venta existente; no se descuenta dos veces. |
| ¿Qué pasa si se cae PostgreSQL? | No hay alta de ventas: `/listo` responde 503. Está declarado como límite del alcance. |
| ¿Por qué el RTO no aparece? | Porque la sonda de preparación no observó interrupción. Se reporta la disponibilidad de la ventana y el 502 transitorio; inventar un RTO sería peor. |
| ¿Dos réplicas rinden menos que tres? | En el histórico sí pasó; en la revisión la mediana crece 278,6 → 418,6 → 480,8. Son entornos distintos: no se comparan como si fueran el mismo experimento. |
| ¿Por qué no escala lineal? | Porque la base y el host se comparten. El muestreo sitúa a PostgreSQL como mayor consumidor (≈148 %, 275 % y 349 % de un núcleo), pero sin perfilado no lo declaro causa demostrada. |
| ¿Cómo sé que el 100 % de E6 es real? | Se calcula por intersección de IDs en los tres logs, no por presencia en un log unido; el procedimiento está en el anexo. |

## 6. Material de apoyo

- [Diagramas](../diseno/02_Diagramas.md) y figuras exportadas en `07_Entrega/Figuras/`.
- [Fichas E1–E6](../pruebas/01_Fichas_E1_E6.md) y [matriz de trazabilidad](../pruebas/00_Matriz_Trazabilidad.md).
- Anexo experimental con las 36 corridas y la tabla de CPU.
- [Informe final](../informe/Informe_Final.pdf) y [repositorio](<https://github.com/MarioAntizana1/inventario-distribuido>).
