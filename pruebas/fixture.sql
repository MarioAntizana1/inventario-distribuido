-- FIXTURE DESTRUCTIVA: ejecutar solo sobre el volumen desechable del proyecto de pruebas.
-- El runner verifica el nombre de proyecto, el aislamiento de pgdata y el bind de loopback.
BEGIN;
TRUNCATE despacho_pendiente, despacho, movimiento, venta_detalle, venta, stock_inicial, producto RESTART IDENTITY;

INSERT INTO producto (sku, nombre, precio, stock)
SELECT 'EXP-' || n, 'Producto experimental ' || n, 1.00,
       CASE WHEN n = 3 THEN 20 ELSE 1000000 END
FROM generate_series(1, 10) AS serie(n)
ORDER BY n;

INSERT INTO stock_inicial (producto_id, stock_inicial)
SELECT id, stock FROM producto;
COMMIT;
