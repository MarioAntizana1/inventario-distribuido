'use strict';

const { setTimeout: esperar } = require('node:timers/promises');
const { transaccion } = require('./db');
const { centavos, decimal, MAX_TOTAL_CENTAVOS, ErrorNegocio, invalida } = require('./validacion');

async function crearVenta (solicitud, clave, requestId) {
  for (let intento = 0; ; intento++) {
    try {
      return await transaccion(async (client) => {
        const huella = JSON.stringify(solicitud);
        // Reclamar la clave antes de tocar stock. ON CONFLICT espera a la transacción ganadora.
        const ins = await client.query(`INSERT INTO venta (cliente, total, estado, idempotency_key, solicitud_hash)
          VALUES ($1, 0, 'confirmacion_pendiente', $2, huella_venta($3::jsonb))
          ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [solicitud.cliente, clave, huella]);
        if (!ins.rowCount) {
          const { rows: [v] } = await client.query(`SELECT id, estado, total, despacho_id,
            solicitud_hash = huella_venta($2::jsonb) AS coincide FROM venta WHERE idempotency_key = $1`, [clave, huella]);
          if (!v?.coincide) throw new ErrorNegocio('IDEMPOTENCY_KEY_EN_CONFLICTO', 'La clave ya se usó con otra solicitud', 409);
          return { id: v.id, estado: v.estado, total: Number(v.total), despachoId: v.despacho_id, idempotente: true };
        }
        const id = ins.rows[0].id;
        const items = solicitud.items;
        // Una sentencia toma todos los locks en orden estable, incluso si el cliente envía otro orden.
        const { rows } = await client.query('SELECT id, precio, stock FROM producto WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE',
          [items.map(it => it.productoId)]);
        const productos = new Map(rows.map(p => [p.id, p]));
        let total = 0n;
        for (const it of items) {
          const p = productos.get(it.productoId);
          if (!p) throw new ErrorNegocio('PRODUCTO_NO_ENCONTRADO', `El producto ${it.productoId} no existe`, 404);
          if (p.stock < it.cantidad) throw new ErrorNegocio('STOCK_INSUFICIENTE', `El producto ${p.id} no tiene stock suficiente (disponible: ${p.stock}, solicitado: ${it.cantidad})`, 409);
          total += centavos(p.precio) * BigInt(it.cantidad);
        }
        if (total > MAX_TOTAL_CENTAVOS) invalida('El importe total supera el máximo permitido');
        const importe = decimal(total);
        // Descuento, detalle, movimiento y outbox se confirman juntos.
        await client.query(`WITH solicitados AS (
          SELECT * FROM unnest($2::int[], $3::int[]) AS i(producto_id, cantidad)
        ), actualizados AS (
          UPDATE producto p SET stock = p.stock - i.cantidad, version = p.version + 1
          FROM solicitados i WHERE p.id = i.producto_id
          RETURNING p.id, p.stock, p.precio
        ), detalle AS (
          INSERT INTO venta_detalle (venta_id, producto_id, cantidad, precio_unitario)
          SELECT $1, p.id, i.cantidad, p.precio FROM actualizados p JOIN solicitados i ON i.producto_id = p.id
        ) INSERT INTO movimiento (producto_id, tipo, cantidad, venta_id, stock_resultante)
          SELECT p.id, 'venta', -i.cantidad, $1, p.stock FROM actualizados p JOIN solicitados i ON i.producto_id = p.id`,
        [id, items.map(it => it.productoId), items.map(it => it.cantidad)]);
        await client.query('UPDATE venta SET total = $1 WHERE id = $2', [importe, id]);
        // Dejar la primera oportunidad al intento síncrono. Una caída no pierde el trabajo.
        await client.query("INSERT INTO despacho_pendiente (venta_id, request_id, proximo_intento) VALUES ($1, $2, now() + interval '2 seconds')", [id, requestId]);
        return { id, estado: 'confirmacion_pendiente', total: Number(importe) };
      });
    } catch (e) {
      if (intento >= 2 || !['40P01', '40001', '55P03'].includes(e.code)) throw e;
      await esperar(25 + Math.floor(Math.random() * 50));
    }
  }
}

module.exports = { crearVenta };
