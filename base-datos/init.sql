-- Esquema y datos semilla del proyecto de inventario y ventas.
-- Se ejecuta solo cuando el volumen de datos está vacío.

CREATE TABLE producto (
  id        SERIAL PRIMARY KEY,
  sku       TEXT NOT NULL UNIQUE,
  nombre    TEXT NOT NULL,
  precio    NUMERIC(10,2) NOT NULL CHECK (precio >= 0),
  stock     INTEGER NOT NULL CHECK (stock >= 0),
  version   INTEGER NOT NULL DEFAULT 0,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE venta (
  id              SERIAL PRIMARY KEY,
  cliente         TEXT NOT NULL,
  total           NUMERIC(12,2) NOT NULL,
  estado          TEXT NOT NULL DEFAULT 'registrada'
                  CHECK (estado IN ('registrada','confirmada','confirmacion_pendiente','rechazada')),
  despacho_id     TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE venta_detalle (
  venta_id        INTEGER NOT NULL REFERENCES venta(id) ON DELETE CASCADE,
  producto_id     INTEGER NOT NULL REFERENCES producto(id),
  cantidad        INTEGER NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(10,2) NOT NULL,
  PRIMARY KEY (venta_id, producto_id)
);

CREATE TABLE movimiento (
  id               SERIAL PRIMARY KEY,
  producto_id      INTEGER NOT NULL REFERENCES producto(id),
  tipo             TEXT NOT NULL CHECK (tipo IN ('venta','ajuste','reposicion')),
  cantidad         INTEGER NOT NULL,
  venta_id         INTEGER REFERENCES venta(id) ON DELETE SET NULL,
  stock_resultante INTEGER NOT NULL,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE despacho (
  id        TEXT PRIMARY KEY,
  venta_id  INTEGER NOT NULL UNIQUE,
  estado    TEXT NOT NULL DEFAULT 'confirmado',
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Snapshot del stock inicial: permite verificar la invariante I1 en E5
CREATE TABLE stock_inicial (
  producto_id    INTEGER PRIMARY KEY REFERENCES producto(id),
  stock_inicial  INTEGER NOT NULL
);

INSERT INTO producto (sku, nombre, precio, stock) VALUES
  ('SKU-001', 'Laptop 14"',   1200.00, 1000),
  ('SKU-002', 'Mouse USB',       25.50,  500),
  ('SKU-003', 'Teclado mecánico', 45.00,   20),
  ('SKU-004', 'Cable HDMI 2 m',   18.90, 100000);

INSERT INTO stock_inicial (producto_id, stock_inicial)
SELECT id, stock FROM producto;

CREATE INDEX idx_venta_creado ON venta (creado_en DESC);
CREATE INDEX idx_movimiento_producto ON movimiento (producto_id);
