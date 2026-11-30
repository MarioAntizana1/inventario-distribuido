# Validación técnica de la versión de preentrega

**Versión Git:** `preentrega-v1` sobre la rama `main` del repositorio <https://github.com/MarioAntizana1/inventario-distribuido>. La etiqueta identifica el código entregado, con los scripts y el analizador.

| Verificación | Resultado |
|---|---|
| Sintaxis de servicios, k6 y laboratorio Node | Sin errores de sintaxis en la comprobación estática. |
| Unidad backend | 3 aprobadas: canonicalización, validación e importes en centavos. |
| Unidad analizador | 4 aprobadas: percentiles, E2 con ventana y RTO, intersección E6 y reproducción de JSON histórico. |
| Dependencias de producción | Ambos lockfiles se construyeron con `npm ci`; `npm audit --omit=dev` reportó 0 vulnerabilidades al ejecutar la consulta. |
| Integración nativa | 6 aprobadas con PostgreSQL 16.16 y Node v24.18.0. El JSON registra las comprobaciones y el entorno. |
| Contenedores | Build de ambos servicios, SQL inicial y migración aplicados a volumen limpio, `nginx -t` correcto y readiness a través del proxy. Se midieron 36 corridas (E1 3, E2 3, E3 6, E4 18, E5 3, E6 3). |
| Informe | DOCX verificado por reapertura (172 párrafos, 19 tablas, 4 figuras, dos secciones carta y carta apaisada) y PDF de 39 páginas con el anexo en orientación horizontal. |
| Control de versión | Repositorio publicado y bundle local verificado; sin secretos en los archivos versionados. |

### Qué no se concluye

- El RTO de la API solo puede cuantificarse si un sondeo observa la interrupción; el porcentaje de ventas confirmadas durante E2 se mide aparte. El tiempo de drenado de E3 no es el RTO de E2.
- Las duraciones del laboratorio nativo no sustituyen las del stack contenedorizado; su prueba lenta configura un timeout de 800 ms y no usa Nginx.
- La pérdida de un trabajador con una tarea ya reclamada puede demorar hasta que caduque su concesión temporal (timeout de despacho + 30 s), además del intervalo del reconciliador. La disponibilidad de contenedores no se extrapola a caída del host, del proxy o de la BD.
- Las nuevas restricciones SQL no invalidan automáticamente filas heredadas creadas antes de la migración. La validación de invariantes y despachos huérfanos aplica al volumen de pruebas limpio; revisar y respaldar una instalación existente antes de migrar.
- REST privado y secreto entre servicios son adecuados para la red controlada de la prueba, no para exposición pública. Antes de producción, añadir autenticación de usuarios y TLS, separar privilegios de la BD y definir alertas, abandono/revisión manual de reintentos y estrategia de respaldo.
