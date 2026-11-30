-- Ejecutar antes de publicar nuevas versiones de los servicios. Repetible.
BEGIN;

CREATE OR REPLACE FUNCTION huella_venta(solicitud jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT encode(sha256(convert_to(solicitud::text, 'UTF8')), 'hex');
$$;

ALTER TABLE venta ADD COLUMN IF NOT EXISTS solicitud_hash text;
UPDATE venta v SET solicitud_hash = huella_venta(jsonb_build_object('cliente', v.cliente, 'items', (
  SELECT COALESCE(jsonb_agg(jsonb_build_object('productoId', d.producto_id, 'cantidad', d.cantidad)
                          ORDER BY d.producto_id), '[]'::jsonb)
  FROM venta_detalle d WHERE d.venta_id = v.id
))) WHERE v.solicitud_hash IS NULL;
ALTER TABLE venta ALTER COLUMN solicitud_hash SET NOT NULL;

CREATE TABLE IF NOT EXISTS despacho_pendiente (
  venta_id integer PRIMARY KEY REFERENCES venta(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  intentos integer NOT NULL DEFAULT 0 CHECK (intentos >= 0),
  proximo_intento timestamptz NOT NULL DEFAULT now(),
  lease_hasta timestamptz,
  token uuid,
  ultimo_error text
);
CREATE INDEX IF NOT EXISTS idx_despacho_pendiente_intento ON despacho_pendiente(proximo_intento, venta_id);

-- NOT VALID conserva instalaciones históricas que ya tienen huérfanos;
-- a partir de la migración toda nueva referencia sí se comprueba.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'despacho'::regclass AND conname = 'despacho_venta_fk') THEN
    ALTER TABLE despacho ADD CONSTRAINT despacho_venta_fk FOREIGN KEY (venta_id) REFERENCES venta(id) ON DELETE CASCADE NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'despacho'::regclass AND conname = 'despacho_venta_id_unico') THEN
    ALTER TABLE despacho ADD CONSTRAINT despacho_venta_id_unico UNIQUE (venta_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'venta'::regclass AND conname = 'venta_despacho_fk') THEN
    ALTER TABLE venta ADD CONSTRAINT venta_despacho_fk FOREIGN KEY (id, despacho_id) REFERENCES despacho (venta_id, id)
      DEFERRABLE INITIALLY DEFERRED NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'venta'::regclass AND conname = 'confirmacion_con_despacho') THEN
    ALTER TABLE venta ADD CONSTRAINT confirmacion_con_despacho CHECK (estado <> 'confirmada' OR despacho_id IS NOT NULL) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'producto'::regclass AND conname = 'precio_finito') THEN
    ALTER TABLE producto ADD CONSTRAINT precio_finito CHECK (precio <> 'NaN'::numeric) NOT VALID;
  END IF;
END $$;

-- Reconciliar confirmaciones históricas cuyo HTTP se perdió.
UPDATE venta v SET estado = 'confirmada', despacho_id = d.id
FROM despacho d
WHERE d.venta_id = v.id AND v.estado IN ('registrada', 'confirmacion_pendiente');
UPDATE venta SET estado = 'confirmacion_pendiente' WHERE estado = 'registrada';
INSERT INTO despacho_pendiente (venta_id, request_id)
SELECT v.id, 'migracion-venta-' || v.id FROM venta v
WHERE v.estado = 'confirmacion_pendiente' AND EXISTS (SELECT 1 FROM venta_detalle WHERE venta_id = v.id)
ON CONFLICT (venta_id) DO NOTHING;

-- Un alta histórica pudo interrumpirse entre crear producto y tomar el snapshot.
INSERT INTO stock_inicial (producto_id, stock_inicial)
SELECT p.id, p.stock - COALESCE(SUM(m.cantidad), 0)
FROM producto p LEFT JOIN movimiento m ON m.producto_id = p.id
WHERE NOT EXISTS (SELECT 1 FROM stock_inicial si WHERE si.producto_id = p.id)
GROUP BY p.id
ON CONFLICT (producto_id) DO NOTHING;

COMMIT;
