# Anexo B. Resultados del lote aislado

Incluye **36 corridas** con `resultado.json` y un identificador UTC posterior a `20261130T034150Z`. Los datos históricos y las corridas de prueba anteriores al corte no se mezclan. «N/D» indica dato no disponible o no aplicable; no equivale a cero ni a cumplimiento. Cada ID corresponde a una carpeta en `evidencias/corridas/`.

## Resumen por escenario y condición

| Escenario | Condición | Corridas | Solicitudes | p95 por corrida: min / mediana / máx. (ms) | req/s por corrida: min / mediana / máx. |
| --- | --- | --- | --- | --- | --- |
| E1 | Única | 3 | 302 | 28,46 / 29,79 / 48,71 | 10,09 / 10,09 / 10,09 |
| E2 | Única | 3 | 1 802 | 17,21 / 25,68 / 25,86 | 10,01 / 10,02 / 10,02 |
| E3 | caida | 3 | 301 | 24,14 / 27,03 / 34,24 | 10,09 / 10,09 / 10,09 |
| E3 | lenta | 3 | 302 | 2 018,59 / 2 022,19 / 2 026,92 | 8,40 / 8,41 / 8,41 |
| E4 | 50 VU / 1 réplicas | 6 | 25 605 | 191,03 / 223,10 / 260,01 | 271,36 / 278,59 / 312,57 |
| E4 | 50 VU / 2 réplicas | 6 | 37 909 | 143,45 / 172,18 / 197,43 | 375,56 / 418,58 / 480,07 |
| E4 | 50 VU / 3 réplicas | 6 | 43 347 | 160,73 / 171,35 / 202,60 | 446,03 / 480,78 / 507,50 |
| E5 | Única | 3 | 150 | 402,94 / 421,39 / 426,49 | 115,34 / 115,86 / 122,91 |
| E6 | Única | 3 | 600 | 400,04 / 418,91 / 446,83 | 142,72 / 155,78 / 161,52 |

Los agregados son min, mediana y máx. **entre corridas**, no percentiles de una muestra combinada. El throughput divide respuestas entre primera iteración reconstruida y última respuesta observada; en E1–E3 la tasa de llegadas se fijó, no se midió la capacidad.

## E1. Operación normal

| Corrida | HTTP | Confirmadas / total | p50 (ms) | p95 (ms) | p99 (ms) | Fallo HTTP | Primeros intentos internos | Error/timeout interno | p95 interno (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1-20261130T034158Z-38fe93ec | 201: 100 | 100/100 | 15,32 | 28,46 | 99,72 | 0,00 % | 100 | 0,00 % | 7,05 |
| E1-20261130T034218Z-4e599f56 | 201: 101 | 101/101 | 15,01 | 29,79 | 91,47 | 0,00 % | 101 | 0,00 % | 7,00 |
| E1-20261130T034238Z-f45130a7 | 201: 101 | 101/101 | 15,97 | 48,71 | 112,44 | 0,00 % | 101 | 0,00 % | 9,00 |

## E2. Caída de una réplica

| Corrida | HTTP total | Ventas confirmadas / completadas durante caída | Disponibilidad | ≥95 % | Sondeos fallidos / total | RTO (s) | Tiempo a tres 200 sin fallo (s) | Observación |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E2-20261130T034300Z-34e1f10c | 201: 600, 502: 1 | 444/445 | 99,78 % | Sí | 0/150 | N/D | 0,872 | sin interrupción observada por el sondeo |
| E2-20261130T034412Z-0b249be9 | 201: 600, 502: 1 | 443/444 | 99,77 % | Sí | 0/150 | N/D | 0,845 | sin interrupción observada por el sondeo |
| E2-20261130T034527Z-c1b0357b | 201: 599, 502: 1 | 442/443 | 99,77 % | Sí | 0/150 | N/D | 0,846 | sin interrupción observada por el sondeo |

La ventana de disponibilidad comprende respuestas cuyo check de confirmación termina tras el stop confirmado y antes de la reincorporación. Sin interrupción observada en `/listo`, el RTO no es medible.

## E3. Degradación y recuperación de la dependencia

| Corrida | Variante | HTTP cliente | p95 cliente (ms) | p95 primer intento interno (ms) | Errores internos iniciales | Timeouts internos iniciales | Reintentos durante carga | Ventas pendientes en degradación | Cola final | Stock degradado → reconciliado | Drenado observado (s) | Drenado verificado |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E3-20261130T034640Z-b173e94d | caida | 202: 101 | 34,24 | 18,00 | 101 | 0 | 104 | 101 | 0 | 999 899 → 999 899 | 11,024 | Sí |
| E3-20261130T034714Z-6abfb94c | caida | 202: 100 | 27,03 | 14,10 | 100 | 0 | 109 | 100 | 0 | 999 900 → 999 900 | 10,904 | Sí |
| E3-20261130T034747Z-5b58cf33 | caida | 202: 100 | 24,14 | 9,00 | 100 | 0 | 110 | 100 | 0 | 999 900 → 999 900 | 10,998 | Sí |
| E3-20261130T034821Z-974eec9b | lenta | 202: 101 | 2 026,92 | 2 001,00 | 0 | 101 | 12 | 101 | 0 | 999 899 → 999 899 | 14,077 | Sí |
| E3-20261130T034858Z-e86e8a51 | lenta | 202: 100 | 2 022,19 | 2 001,05 | 0 | 100 | 12 | 100 | 0 | 999 900 → 999 900 | 13,018 | Sí |
| E3-20261130T034935Z-fe3e4819 | lenta | 202: 101 | 2 018,59 | 2 002,00 | 0 | 101 | 12 | 101 | 0 | 999 899 → 999 899 | 13,165 | Sí |

El tiempo de drenado se cuenta desde el inicio de restauración del secundario y se observa mediante sondeos SQL; no sustituye la latencia del enlace.

## E4. Rendimiento y escalabilidad por corrida

| Corrida | Réplicas | VU | Solicitudes | Ventana (s) | req/s | p50 (ms) | p95 (ms) | p99 (ms) | Máx. (ms) | Fallo HTTP | p95 ≤500 ms | Reparto observado |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E4-20261130T035121Z-223d0d7a | 1 | 50 | 4 160 | 15,081 | 275,85 | 175,55 | 223,56 | 307,26 | 396,34 | 0,00 % | Sí | principal-1: 4 160 |
| E4-20261130T035726Z-d20d9a0d | 1 | 50 | 4 252 | 15,087 | 281,84 | 168,64 | 221,23 | 321,31 | 428,41 | 0,00 % | Sí | principal-1: 4 252 |
| E4-20261130T035943Z-77da3935 | 1 | 50 | 4 713 | 15,078 | 312,57 | 156,08 | 191,03 | 263,79 | 359,57 | 0,00 % | Sí | principal-1: 4 713 |
| E4-20261130T043538Z-33c9a354 | 1 | 50 | 4 102 | 15,116 | 271,36 | 171,81 | 260,01 | 338,91 | 485,45 | 0,00 % | Sí | principal-1: 4 102 |
| E4-20261130T043938Z-25da2e23 | 1 | 50 | 4 134 | 15,096 | 273,84 | 170,90 | 236,20 | 376,33 | 481,73 | 0,00 % | Sí | principal-1: 4 134 |
| E4-20261130T044315Z-36b874b9 | 1 | 50 | 4 244 | 15,085 | 281,33 | 168,63 | 222,65 | 389,34 | 510,89 | 0,00 % | Sí | principal-1: 4 244 |
| E4-20261130T035216Z-4285d72e | 2 | 50 | 6 076 | 15,072 | 403,14 | 116,26 | 173,42 | 264,95 | 392,27 | 0,00 % | Sí | principal-1: 3 049, principal-2: 3 027 |
| E4-20261130T035454Z-d32d2a7b | 2 | 50 | 5 659 | 15,068 | 375,56 | 123,13 | 197,43 | 276,51 | 389,12 | 0,00 % | Sí | principal-1: 2 841, principal-2: 2 818 |
| E4-20261130T040037Z-bce19ac7 | 2 | 50 | 7 230 | 15,060 | 480,07 | 97,45 | 143,45 | 191,07 | 362,23 | 0,00 % | Sí | principal-1: 3 599, principal-2: 3 631 |
| E4-20261130T043756Z-cbe8dfa7 | 2 | 50 | 6 321 | 15,061 | 419,68 | 113,32 | 156,15 | 205,86 | 387,66 | 0,00 % | Sí | principal-1: 3 132, principal-2: 3 189 |
| E4-20261130T044030Z-6d933d74 | 2 | 50 | 6 290 | 15,067 | 417,47 | 111,01 | 170,94 | 277,18 | 391,59 | 0,00 % | Sí | principal-1: 3 118, principal-2: 3 172 |
| E4-20261130T044408Z-895d3b91 | 2 | 50 | 6 333 | 15,063 | 420,43 | 108,68 | 177,40 | 285,50 | 420,74 | 0,00 % | Sí | principal-1: 3 168, principal-2: 3 165 |
| E4-20261130T035333Z-6675c45a | 3 | 50 | 6 728 | 15,084 | 446,03 | 102,60 | 178,71 | 284,19 | 398,08 | 0,00 % | Sí | principal-1: 2 254, principal-2: 2 251, principal-3: 2 223 |
| E4-20261130T035604Z-f9125f39 | 3 | 50 | 6 858 | 15,099 | 454,19 | 95,20 | 202,60 | 369,02 | 860,32 | 0,00 % | Sí | principal-1: 2 293, principal-2: 2 267, principal-3: 2 298 |
| E4-20261130T035821Z-9d0df919 | 3 | 50 | 7 632 | 15,053 | 507,00 | 87,89 | 163,06 | 281,63 | 520,58 | 0,00 % | Sí | principal-1: 2 509, principal-2: 2 577, principal-3: 2 546 |
| E4-20261130T043631Z-a9117b5a | 3 | 50 | 7 106 | 15,063 | 471,74 | 93,97 | 184,35 | 303,45 | 674,80 | 0,00 % | Sí | principal-1: 2 383, principal-2: 2 365, principal-3: 2 358 |
| E4-20261130T044145Z-86d64261 | 3 | 50 | 7 641 | 15,056 | 507,50 | 87,11 | 164,00 | 299,58 | 870,98 | 0,00 % | Sí | principal-1: 2 556, principal-2: 2 542, principal-3: 2 543 |
| E4-20261130T044524Z-1bd9acd5 | 3 | 50 | 7 382 | 15,071 | 489,82 | 91,37 | 160,73 | 322,75 | 581,29 | 0,00 % | Sí | principal-1: 2 447, principal-2: 2 454, principal-3: 2 481 |

El modelo es de concurrencia fija. Las condiciones de 50 y 150 VU son distintas y no constituyen repeticiones mutuas. Estas mediciones no identifican por sí solas un cuello de botella.

## E5. Invariantes del stock

| Corrida | HTTP | Stock inicial → final | Movimiento neto | Desvío I1 | Movimientos con stock negativo | Controles verificados | Comprobaciones fallidas |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E5-20261130T035011Z-845d8b2d | 201: 20, 409: 30 | 20 → 0 | -20 | 0 | 0 | Sí | Ninguna |
| E5-20261130T035022Z-f2e7ecd4 | 201: 20, 409: 30 | 20 → 0 | -20 | 0 | 0 | Sí | Ninguna |
| E5-20261130T035033Z-e86843e3 | 201: 20, 409: 30 | 20 → 0 | -20 | 0 | 0 | Sí | Ninguna |

## E6. Observabilidad de punta a punta

| Corrida | Modo | Muestras | IDs válidos y únicos | Nginx | Principal | Secundario | Intersección / muestras | Logs ausentes | ≥95 % en ambos modos |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E6-20261130T035043Z-fa363778 | ID enviado | 100 | 100 | 100 | 100 | 100 | 100/100 | Ninguno | Sí |
| E6-20261130T035043Z-fa363778 | Sin cabecera | 100 | 100 | 100 | 100 | 100 | 100/100 | Ninguno | Sí |
| E6-20261130T035056Z-9c74e8fd | ID enviado | 100 | 100 | 100 | 100 | 100 | 100/100 | Ninguno | Sí |
| E6-20261130T035056Z-9c74e8fd | Sin cabecera | 100 | 100 | 100 | 100 | 100 | 100/100 | Ninguno | Sí |
| E6-20261130T035108Z-f9b27228 | ID enviado | 100 | 100 | 100 | 100 | 100 | 100/100 | Ninguno | Sí |
| E6-20261130T035108Z-f9b27228 | Sin cabecera | 100 | 100 | 100 | 100 | 100 | 100/100 | Ninguno | Sí |

## E4. Recursos observados durante el escalado

Muestreo de CPU por contenedor cada 1–2 s durante las corridas, expresado como porcentaje de un núcleo. Solo se cuentan intervalos completos entre dos muestras con los mismos contenedores; una corrida sin intervalos válidos se omite.

| Corrida | Réplicas | req/s | Intervalos | PostgreSQL | Nginx | Secundario | Principales (suma) | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| E4-20261130T043938Z-25da2e23 | 1 | 273.84 | 3 | 150.54 % | 9.75 % | 27.59 % | 107.62 % | 293.06 % |
| E4-20261130T044030Z-6d933d74 | 2 | 417.47 | 3 | 274.41 % | 18.36 % | 47.8 % | 213.16 % | 553.73 % |
| E4-20261130T044145Z-86d64261 | 3 | 507.5 | 2 | 354.3 % | 22.49 % | 57.2 % | 274.44 % | 708.44 % |
| E4-20261130T044315Z-36b874b9 | 1 | 281.33 | 3 | 146.32 % | 9.77 % | 28.37 % | 109.01 % | 299.62 % |
| E4-20261130T044408Z-895d3b91 | 2 | 420.43 | 2 | 276.64 % | 18.66 % | 47.5 % | 210.36 % | 553.15 % |
| E4-20261130T044524Z-1bd9acd5 | 3 | 489.82 | 2 | 343.94 % | 22.33 % | 55.83 % | 278.78 % | 700.88 % |

*Lectura.* PostgreSQL es el mayor consumidor de CPU en todas las condiciones muestreadas y su trabajo crece con el número de réplicas, porque cada venta abre una transacción contra la misma base. El consumo total también crece, de modo que el sistema no queda ocioso al agregar réplicas. La resolución del muestreo es baja (pocos intervalos por corrida) y el host es una máquina virtual compartida: estos datos **no** demuestran por sí solos que la base sea el límite, solo son compatibles con esa explicación y descartan CPU ociosa.

