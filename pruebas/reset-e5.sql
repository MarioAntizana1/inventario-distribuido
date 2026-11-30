-- Alternativa manual. Solo en un volumen desechable, sin tráfico concurrente.
-- Se prefiere fixture.sql vía ejecutar.py, que resetea cada corrida por completo.

BEGIN;

CREATE TEMP TABLE e5_ventas ON COMMIT DROP AS
SELECT venta_id FROM venta_detalle WHERE producto_id = 3;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM venta_detalle d JOIN e5_ventas e USING (venta_id) WHERE d.producto_id <> 3) THEN
    RAISE EXCEPTION 'No se pueden resetear ventas que mezclan productos; usa la fixture en un volumen desechable.';
  END IF;
END $$;

DELETE FROM movimiento WHERE producto_id = 3;
DELETE FROM despacho WHERE venta_id IN (SELECT venta_id FROM e5_ventas);
DELETE FROM venta WHERE id IN (SELECT venta_id FROM e5_ventas);

UPDATE producto SET stock = 20, version = 0 WHERE id = 3;
UPDATE stock_inicial SET stock_inicial = 20 WHERE producto_id = 3;

COMMIT;

SELECT id, sku, stock FROM producto ORDER BY id;
