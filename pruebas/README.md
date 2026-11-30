# Pruebas y evidencias

Ejecutar desde la raíz de `inventario-distribuido`. Requiere Python 3.9+, Docker Compose local con `up --wait`, k6 0.49+ y un `.env` local preparado a partir de `.env.example`. No se admite usar este runner contra el servidor del proyecto. Reserva `inventario-auditoria` y sus sufijos **solo** para volúmenes desechables: la fixture borra todo su catálogo y ventas antes de cada corrida. No ejecutar dos corridas simultáneas en el mismo proyecto ni reutilizar su volumen para otro uso.

```text
python pruebas/ejecutar.py E1 --repeticiones 3
python pruebas/ejecutar.py E2 --repeticiones 3 --sin-build
python pruebas/ejecutar.py E3 --variante caida --repeticiones 3 --sin-build
python pruebas/ejecutar.py E3 --variante lenta --repeticiones 3 --sin-build
python pruebas/ejecutar.py E4 --instancias 2 --vus 50 --sin-build
python pruebas/ejecutar.py E5 --repeticiones 3 --sin-build
python pruebas/ejecutar.py E6 --repeticiones 3 --sin-build
```

Windows puede usar `py -3` o la ruta de Python, y Linux/WSL `python3`. El proyecto y puerto por defecto son `inventario-auditoria` y `19080`; un segundo laboratorio requiere **ambos** diferentes (`--proyecto inventario-auditoria-segundo --puerto 19081`). El runner valida el bind `127.0.0.1`, el aislamiento del volumen y un motor local por socket. Usa una configuración de Nginx por corrida; no cambia los archivos de despliegue. Si se interrumpe, comprobar el estado del proyecto de pruebas antes de volver a ejecutar. `--sin-build` presupone imágenes existentes que correspondan al código bajo prueba.

| Escenario | Condición y observación |
|---|---|
| E1 | Tasa impuesta de 10/s en 10 s. Confirma `201`, estado de negocio y coherencia de `requestId`. No mide capacidad máxima. |
| E2 | k6 emite marca de arranque; 15 s después de que el runner la observa, se detiene `principal1`. El runner confirma `stop`, conserva sondeos de `/listo` cada ~300 ms y reincorpora la réplica al terminar k6. La disponibilidad de ventas se calcula entre confirmación de `stop` y comienzo de reincorporación, usando la marca del check k6 al completarse; puede incluir una solicitud iniciada antes del límite. El RTO usa el inicio del comando y el primer `200` de una racha de tres posterior a un fallo observado. Sin fallo de sondeo no hay RTO observable; se informa continuidad, resolución de sondeo y, por separado, tiempo a tres `200`. |
| E3 | `caida`: Compose detiene el secundario; validar motivo `error`. `lenta`: `DESPACHO_RETRASO_MS=3000` excede el timeout del principal (2000 ms); validar motivo `timeout`. Cada variante comprueba 202 pendiente al cliente. Los logs del principal miden intentos internos, incluidos reintentos diferenciados. Tras restaurar observa la cola hasta 90 s, con CSV antes/después, CSV final y sondeos SQL; el tiempo se cuenta desde el inicio de restauración, no desde que el secundario vuelve a estar listo. |
| E4 | Repetir con `--instancias 1`, `2` y `3`, y `--vus 50` en orden variado por bloques. La serie de `--vus 150` es otra condición; `20` permite comparar con la serie exploratoria histórica. Son 15 s en **modelo cerrado**: se fija concurrencia, no llegadas/s. Los siete productos 4–10 se recorren de manera determinista. El archivo de configuración por corrida excluye upstreams fuera de la topología. |
| E5 | 50 VUs, una iteración por VU, stock 20 del producto 3. Los snapshots verifican saldo, movimientos, ventas, invariantes y que no cambió otro producto. Un `409 STOCK_INSUFICIENTE` es rechazo controlado, no un fallo de consistencia. |
| E6 | 100 solicitudes con ID conocido y 100 sin cabecera. Cuerpo y cabecera de respuesta deben coincidir; se conserva la muestra de ID y se cruza la intersección de los logs de Nginx, principal y secundario; no cuenta una mera unión. Criterio de al menos 95/100 por modalidad. |

Cada carpeta `evidencias/corridas/<ID>` conserva JSONL k6, resumen y salida de consola, metadatos, inventario Compose, logs separados por componente, instantáneas Prometheus de cada réplica, SQL en CSV y `resultado.json`; E2/E3 añaden artefactos específicos. No reemplazar la evidencia histórica. El analizador no toca servicios:

```text
python pruebas/analizar.py evidencias/corridas/<ID>
python pruebas/analizar.py datos/E1-normal.json
```

Los percentiles nuevos usan interpolación lineal sobre `http_req_duration` (`p*(n-1)`); el throughput usa el intervalo desde el inicio reconstruido de la primera iteración hasta el fin de la última respuesta. Las series históricas publicadas originalmente usaban rango más próximo, por lo que puede haber pequeñas diferencias. Una ejecución que devuelve código distinto de cero (p. ej. p95 sobre el umbral) no invalida su evidencia; conserva y reporta la corrida. Si faltan artefactos, no convertir `null` en «cumple». La comparación E4 no identifica el cuello de botella por sí sola: registrar CPU, I/O, red, espera SQL y presión del generador para atribuir una causa.
