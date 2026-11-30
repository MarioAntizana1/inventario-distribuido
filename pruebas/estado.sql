-- Snapshot de BD para la corrida, exportado con encabezados.
COPY (
  WITH movimientos AS (
    SELECT producto_id, count(*) AS n, sum(cantidad) AS neto,
           count(*) FILTER (WHERE stock_resultante < 0) AS negativos
    FROM movimiento GROUP BY producto_id
  ), ventas AS (
    SELECT d.producto_id, count(*) AS n, sum(d.cantidad) AS unidades,
           count(*) FILTER (WHERE v.estado = 'confirmada') AS confirmadas,
           count(*) FILTER (WHERE v.estado = 'confirmacion_pendiente') AS pendientes,
           count(q.venta_id) AS en_cola,
           count(desp.venta_id) AS despachos
    FROM venta_detalle d JOIN venta v ON v.id = d.venta_id
    LEFT JOIN despacho_pendiente q ON q.venta_id = v.id
    LEFT JOIN despacho desp ON desp.venta_id = v.id
    GROUP BY d.producto_id
  )
  SELECT p.id AS producto_id, p.sku, p.stock, s.stock_inicial,
         coalesce(m.n,0) AS movimientos, coalesce(m.neto,0) AS neto,
         coalesce(m.negativos,0) AS movimientos_stock_negativo,
         coalesce(v.n,0) AS ventas, coalesce(v.unidades,0) AS unidades_vendidas,
         coalesce(v.confirmadas,0) AS confirmadas, coalesce(v.pendientes,0) AS pendientes,
         coalesce(v.en_cola,0) AS en_cola, coalesce(v.despachos,0) AS despachos,
         p.stock - (s.stock_inicial + coalesce(m.neto,0)) AS desvio
  FROM producto p JOIN stock_inicial s ON s.producto_id = p.id
  LEFT JOIN movimientos m ON m.producto_id = p.id
  LEFT JOIN ventas v ON v.producto_id = p.id
  ORDER BY p.id
) TO STDOUT WITH (FORMAT csv, HEADER true);
