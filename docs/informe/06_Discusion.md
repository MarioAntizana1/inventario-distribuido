# 5. DISCUSIÓN

## 5.1. Qué permiten concluir los datos históricos

Las tres corridas de E1 muestran una línea base estable para la carga aplicada: 302 respuestas HTTP 201 y p95 conjunto de 103,8 ms. El generador impuso 10 llegadas por segundo; el resultado no mide la capacidad máxima. E2 conservó 601 respuestas HTTP 201 y un máximo de 2 116 ms, evidencia de continuidad en la corrida completa. Sin el evento de caída y las series de sondeo no se puede verificar un porcentaje durante la ventana afectada ni atribuir el pico a la transición. La cifra histórica de 0,95 s no prueba recuperación tras una interrupción observable.

E3 registró 101 respuestas HTTP 202 en menos de 112 ms, de modo que el cliente recibió una respuesta controlada cuando la dependencia fue descrita como detenida. La corrida no confirma por sí sola un timeout de 2 s, el número de intentos al secundario ni que el despacho pendiente convergiera. Ante una espera agotada no siempre es posible saber si la operación remota se ejecutó (Kleppmann, 2017). La revisión combina intención persistida, reintento y deduplicación; hay que verificar en la nueva serie que se obtiene un único despacho después de reactivar el secundario.

En E4, dos instancias rindieron mejor que una o tres en la serie de 50 usuarios virtuales. Con 150 usuarios virtuales, tres instancias superaron el límite de latencia, con p95 de 727,4 ms. Un escenario de usuarios virtuales constantes no fija la tasa de llegada; no corresponde decir que la carga ofrecida se triplicó. La contención SQL, el pool, la CPU compartida, el enlace WiFi, el proxy y el generador son explicaciones posibles. Sin métricas de recursos y esperas no se puede privilegiar una causa ni concluir que dos instancias sean la configuración óptima fuera de esas condiciones.

E5 muestra que el sistema aceptó 20 solicitudes y rechazó 30 por el stock disponible, un patrón compatible con la actualización condicional. La invariante requiere contrastar esos estados HTTP con el stock, los movimientos y ventas persistidos. E6 muestra que se devuelve un identificador; no está respaldada la cifra histórica de 100 % de trazabilidad. La proporción exige cruzar IDs de la solicitud y la respuesta con cada componente; contar una unión infla la medición.

## 5.2. Interpretación del lote revisado

La repetición instrumentada de E2 separa dos resultados que el histórico no permitía distinguir. Más del 99,7 % de las ventas completadas en cada ventana de caída se confirmó, pero hubo un 502 puntual por corrida. Los sondeos `/listo` no fallaron. Esto acredita la referencia de disponibilidad de ventas en las ventanas medidas, no un RTO de cero ni ausencia absoluta de degradación.

E3 demuestra que parada y lentitud no son equivalentes. Durante una parada, los primeros intentos fallaron en decenas de milisegundos; en la variante lenta expiraron en torno al timeout de 2 s. En ambos casos la respuesta 202 indica que el cliente recibió una aceptación pendiente, no que el despacho ya exista. La evidencia pertinente para la recuperación es el cambio de estado SQL con cola drenada, un despacho por venta y sin un segundo descuento de stock. El tiempo de drenado depende, entre otros factores, de la detección, del intervalo de sondeo y del backoff; no es la latencia del servicio remoto.

En E5, el resultado deja de ser solo una distribución de códigos HTTP: los estados antes y después y el registro de movimientos respaldan las invariantes en las tres corridas. E6 también aporta evidencia nueva: el cruce por identificador demuestra trazabilidad para las 600 ventas de las dos fases, no solo presencia de un ID en la respuesta. Estas observaciones se limitan a los fixtures y rutas ejercitados.

E4 es el cambio más visible frente al histórico. Con el catálogo del fixture repartido y seis corridas por nivel, el throughput mediano pasó de 278,6 a 418,6 y a 480,8 req/s al agregar réplicas, con 0 % de errores y p95 siempre por debajo de 500 ms. La ganancia se concentra en el primer salto, coherente con la existencia de un recurso compartido aguas abajo: PostgreSQL y la base común no se replican al agregar instancias de aplicación, y el balanceo solo puede paralelizar el trabajo que no compite por ese recurso. Las réplicas adicionales reducen la fracción de tiempo de espera en cola de la aplicación, pero no multiplican la capacidad de la base. El muestreo de CPU respalda esta lectura: PostgreSQL fue el mayor consumidor en las tres condiciones (unos 148 %, 275 % y 349 % de un núcleo con una, dos y tres réplicas) y el consumo por solicitud creció con el número de réplicas. Aun así, la resolución del muestreo es baja y el host es compartido, de modo que la atribución causal queda como hipótesis bien fundada y no como demostración.

El entorno revisado comparte una máquina virtualizada entre cliente y servicios. No cabe interpretar la mejora del p95 de E1 frente al histórico como efecto aislado del código: cambiaron CPU, red, runtime y modo de medir percentiles. Las capturas de recursos permiten caracterizar el entorno y descartar saturación de CPU del host como explicación inmediata, pero no sustituyen un perfilado de consultas. Los resultados y la cobertura se documentan en el [anexo experimental](<../07_Entrega/Evidencias/Anexo_Experimental.md>).

## 5.3. Amenazas a la validez

| Tipo | Amenaza | Control en la nueva verificación |
|---|---|---|
| Interna | Actividad externa, degradación WiFi, cambios de stock y orden fijo de réplica | Registrar recursos del servidor y del cliente, reiniciar fixture y alternar orden de las corridas |
| De constructo | Confundir vitalidad con capacidad de venta, latencia HTTP externa con latencia interna o presencia de ID con trazabilidad | Sondeo y tráfico de negocio diferenciados, temporización del enlace interno y cruce de logs por ID |
| De conclusión | Una sola corrida histórica por varias condiciones y topología no corroborada por logs | Repetir por condición, registrar topología y reportar dispersión y evidencia faltante |
| Externa | Un único host, PostgreSQL y Nginx sin réplica, enlace inalámbrico y carga sintética | Limitar conclusiones al entorno de laboratorio; comparar con otras topologías solo mediante nuevos experimentos |

## 5.4. Implicaciones

La distribución convierte algunos fallos totales en parciales, no todos (Tanenbaum & van Steen, 2017). La API de venta puede mantener una respuesta útil aunque el despacho quede pendiente. Registrar el trabajo pendiente antes de invocar el servicio remoto evita depender de la memoria de un único proceso, pero no elimina la dependencia de PostgreSQL. La verificación revisada distingue aceptación de la venta, confirmación del despacho y convergencia, sin usar una como prueba de las demás. La separación física, red cableada o replicación de la base de datos son trabajos futuros; no se presentan como soluciones cuantificadas al resultado de E4.
