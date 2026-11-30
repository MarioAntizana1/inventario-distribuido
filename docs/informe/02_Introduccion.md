# 1. INTRODUCCIÓN

## 1.1. Contexto

Un comercio no debe vender dos veces la última unidad de un producto. Tampoco conviene detener el registro de todas las ventas cuando el servicio interno que confirma los despachos deja de responder. En un sistema distribuido, la comunicación por red introduce demoras y fallos parciales; los procesos no comparten memoria ni pueden inferir solo a partir de un timeout si una operación remota se ejecutó (Kleppmann, 2017; Tanenbaum & van Steen, 2017).

## 1.2. Planteamiento del problema

Con una única instancia de aplicación, la pérdida de ese proceso corta el único camino de atención. Agregar instancias permite comparar la continuidad y el rendimiento bajo carga, pero aumenta la coordinación sobre la misma base de datos. Separar despacho e inventario permite degradar el servicio de manera controlada, siempre que una venta persistida no pierda su intención de despacho ante una caída.

**Pregunta de investigación:** ¿cómo diseñar un sistema de inventario y ventas con procesos independientes que preserve el stock bajo concurrencia y mantenga una operación parcial ante la caída de una instancia o de una dependencia, con indicadores medibles y reproducibles?

## 1.3. Objetivos

### 1.3.1. Objetivo general

Diseñar, implementar y evaluar experimentalmente un sistema distribuido de inventario y ventas con comunicación por red entre procesos independientes.

### 1.3.2. Objetivos específicos

1. Desplegar un balanceador, varias instancias del servicio principal, un servicio de despacho y una base de datos en contenedores independientes.
2. Implementar una API REST, un CRUD de productos y una operación de venta que proteja el stock y conserve el trabajo pendiente de despacho.
3. Medir disponibilidad, recuperación, escalabilidad, rendimiento, concurrencia, consistencia, comunicación y observabilidad mediante los escenarios E1–E6.
4. Distinguir el comportamiento observado, los límites de la evidencia y las verificaciones necesarias sobre la revisión de preentrega.

## 1.4. Justificación y alcance

El CRUD de productos prueba la operación básica; la venta es el caso distribuido. Registrar una venta descuenta stock dentro de una transacción y conserva la intención de despacho. El principal consulta ventas; no se prevé editar ni eliminar ventas confirmadas. El cliente experimental utiliza k6 y solicitudes HTTP reproducibles. El número de instancias se parametriza para comparar una, dos y tres, con al menos dos en la configuración normal.

El despliegue histórico se realizó en un mini PC SOYO M2 Plus con Debian 13, dentro de una red local y con servicios ajenos al proyecto. Todas las instancias comparten un host: la pérdida de un proceso no equivale a perder la máquina, PostgreSQL o el balanceador. Quedan fuera del alcance una interfaz gráfica, la autenticación de usuarios, el despliegue en nube y la alta disponibilidad de los componentes únicos. La API se utiliza en un entorno académico controlado.
