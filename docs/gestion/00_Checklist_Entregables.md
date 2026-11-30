# Checklist de preentrega — Inventario y Ventas

Rúbrica aplicable: [Semana 11, 10 puntos](<../../Semana 11/Trabajo_Final_Sistemas_Distribuidos_APA7_Rubrica_10.pdf>). Ver [auditoría de la versión anterior](<01_Auditoria_Preentrega.md>) para el origen de los cambios.

| Entregable | Estado de preentrega | Referencia |
|---|---|---|
| Informe académico | Fuentes corregidas, versión histórica separada de pruebas de preentrega. Completar con los nombres y códigos reales antes de entregar. | [Informe](<../01_Informe>) · [Paquete](<../07_Entrega>) |
| Código Git e instalación | Código corregido, dos lockfiles, configuración sin secretos y scripts reproducibles. **Publicado** en <https://github.com/MarioAntizana1/inventario-distribuido>. | [Repositorio](<https://github.com/MarioAntizana1/inventario-distribuido>) · [README](<../06_Codigo/inventario-distribuido/README.md>) |
| Cuatro diagramas obligatorios | Diagramas alineados y renderizados para el informe. | [Mermaid](<../02_Diseno/02_Diagramas.md>) · [Figuras](<../07_Entrega/Figuras>) |
| Matriz y fichas de prueba | Separan criterio, evidencia original y resultado del laboratorio; acompañar con anexos de cada corrida. | [Matriz](<../03_Pruebas/00_Matriz_Trazabilidad.md>) · [Fichas E1–E6](<../03_Pruebas/01_Fichas_E1_E6.md>) |
| Validación de código | Sintaxis JavaScript, tres pruebas unitarias y seis regresiones con PostgreSQL real nativo, incluido timeout y recuperación de despacho. | [Pruebas unitarias](<../06_Codigo/inventario-distribuido/servicios/principal/validacion.test.js>) · [Resultados nativos](<../07_Entrega/Evidencias/integracion-nativa.json>) |
| Datos crudos y procesados | 16 exportaciones históricas; los datos nuevos conservan logs, métricas, sondeo/estado y JSON separado por corrida. | [Históricos](<../06_Codigo/inventario-distribuido/datos>) · [Corridas](<../06_Codigo/inventario-distribuido/evidencias/corridas>) |
| Sustentación técnica | Guion listo para ensayo; **falta el video real** de 12–15 min y asignar bloques por integrante. | [Guion](<../04_Operacion/03_Guion_Video.md>) |

## Antes de subir al aula

1. Completar autores y códigos, regenerar y revisar la portada del PDF. Verificar los PDF y los cuatro diagramas en el archivo final.
2. Confirmar que el repositorio publicado y la etiqueta coinciden con lo entregado, y que el docente tiene acceso al enlace. Adjuntar los resultados por separado, sin credenciales.
3. Ensayar el guion y grabar 12–15 minutos. Cada integrante debe explicar una decisión de diseño y una prueba; mostrar dos escenarios de falla y datos medidos. Si se usa el servidor Debian, migrar y repetir la demo de la revisión: su versión histórica no se actualizó durante la auditoría.
4. No afirmar un RTO numérico si no hubo indisponibilidad observable ni crecimiento lineal si E4 no lo demuestra. Para la sustentación, separar éxito de API de confirmación de despacho y distinguir los dos entornos.
