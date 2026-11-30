'use strict';

const express = require('express');
const { randomUUID } = require('node:crypto');
const { pool, transaccion, errorTransitorio } = require('./db');
const metricas = require('./metricas');
const { crearVenta } = require('./dominio');
const { arrancarReconciliador, procesarDespacho } = require('./despachos');
const { ErrorNegocio, entero, texto, centavos, decimal, claveVenta, solicitudVenta } = require('./validacion');

const INSTANCIA = process.env.INSTANCIA || process.env.HOSTNAME || 'principal';
const NIVEL = process.env.LOG_LEVEL || 'info';
const app = express();
app.disable('x-powered-by');

function log (nivel, datos) {
  if (nivel === 'info' && NIVEL === 'warn') return;
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), nivel, servicio: 'principal', instancia: INSTANCIA, ...datos }) + '\n');
}

app.use((req, res, next) => {
  const recibido = req.header('X-Request-Id');
  req.requestId = /^[\x21-\x7E]{1,128}$/.test(recibido ?? '') ? recibido : randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('X-Instance', INSTANCIA);
  const inicio = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
    const ruta = req.route?.path || 'sin_ruta';
    metricas.observarSolicitud(req.method, ruta, res.statusCode, ms);
    log('info', { requestId: req.requestId, metodo: req.method, ruta, status: res.statusCode, duracionMs: Math.round(ms) });
  });
  next();
});
app.use(express.json({ limit: '256kb' }));

function fallo (req, res, status, codigo, mensaje) {
  return res.status(status).json({ error: { codigo, mensaje, requestId: req.requestId } });
}
const as = (fn) => (req, res, next) => fn(req, res, next).catch(next);
function idDe (valor) {
  const n = Number(valor);
  return /^\d+$/.test(String(valor)) && entero(n) ? n : null;
}
const directorio = ({ precio, ...resto }) => ({ ...resto, precio: Number(precio) });
const ventaPublica = ({ total, ...resto }) => ({ ...resto, total: Number(total) });

app.get('/salud', (req, res) => res.json({ ok: true, instancia: INSTANCIA }));
app.get('/listo', as(async (req, res) => {
  const { rows: [r] } = await pool.query("SELECT to_regclass('despacho_pendiente') IS NOT NULL AND to_regprocedure('huella_venta(jsonb)') IS NOT NULL AS listo");
  if (!r.listo) return fallo(req, res, 503, 'ESQUEMA_NO_DISPONIBLE', 'No se ha aplicado la migración de ventas');
  res.json({ ok: true, instancia: INSTANCIA });
}));
app.get('/metricas', (req, res) => res.type('text/plain; charset=utf-8').send(metricas.render()));

app.get('/api/productos', as(async (req, res) => {
  const limite = idDe(req.query.limite ?? 100);
  const cursor = req.query.cursor === undefined ? 0 : idDe(req.query.cursor);
  if (!limite || limite > 100 || cursor === null) return fallo(req, res, 400, 'PAGINACION_INVALIDA', 'limite entre 1 y 100; cursor entero positivo');
  const { rows } = await pool.query('SELECT id, sku, nombre, precio, stock, version FROM producto WHERE id > $1 ORDER BY id LIMIT $2', [cursor, limite + 1]);
  if (rows.length > limite) {
    rows.pop();
    res.set('X-Next-Cursor', String(rows.at(-1).id));
  }
  res.json(rows.map(directorio));
}));

app.post('/api/productos', as(async (req, res) => {
  const { sku, nombre, precio, stock } = req.body || {};
  if (!texto(sku, 100) || !texto(nombre, 200) || !entero(stock, 0)) {
    return fallo(req, res, 400, 'SOLICITUD_INVALIDA', 'sku y nombre deben ser textos; stock debe ser un entero no negativo');
  }
  const importe = decimal(centavos(precio));
  try {
    const resultado = await transaccion(async (client) => {
      const { rows: [p] } = await client.query(`INSERT INTO producto (sku, nombre, precio, stock) VALUES ($1, $2, $3, $4)
        RETURNING id, sku, nombre, precio, stock, version`, [sku, nombre, importe, stock]);
      await client.query('INSERT INTO stock_inicial (producto_id, stock_inicial) VALUES ($1, $2)', [p.id, stock]);
      return p;
    });
    res.status(201).json(directorio(resultado));
  } catch (e) {
    if (e.code === '23505' && e.constraint === 'producto_sku_key') return fallo(req, res, 409, 'SKU_DUPLICADO', 'El SKU ya existe');
    throw e;
  }
}));

app.get('/api/productos/:id', as(async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return fallo(req, res, 400, 'ID_INVALIDO', 'El identificador debe ser un entero positivo');
  const { rows: [p] } = await pool.query('SELECT id, sku, nombre, precio, stock, version FROM producto WHERE id = $1', [id]);
  if (!p) return fallo(req, res, 404, 'PRODUCTO_NO_ENCONTRADO', `No existe el producto ${id}`);
  res.json(directorio(p));
}));

app.put('/api/productos/:id', as(async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return fallo(req, res, 400, 'ID_INVALIDO', 'El identificador debe ser un entero positivo');
  const { nombre, precio } = req.body || {};
  if ((nombre === undefined && precio === undefined) || (nombre !== undefined && !texto(nombre, 200))) {
    return fallo(req, res, 400, 'SOLICITUD_INVALIDA', 'Envía al menos nombre válido o precio');
  }
  const importe = precio === undefined ? null : decimal(centavos(precio));
  const { rows: [p] } = await pool.query(`UPDATE producto SET nombre = COALESCE($1, nombre), precio = COALESCE($2, precio), version = version + 1
    WHERE id = $3 RETURNING id, sku, nombre, precio, stock, version`, [nombre ?? null, importe, id]);
  if (!p) return fallo(req, res, 404, 'PRODUCTO_NO_ENCONTRADO', `No existe el producto ${id}`);
  res.json(directorio(p));
}));

app.delete('/api/productos/:id', as(async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return fallo(req, res, 400, 'ID_INVALIDO', 'El identificador debe ser un entero positivo');
  try {
    const eliminados = await transaccion(async (client) => {
      const encontrado = await client.query('SELECT 1 FROM producto WHERE id = $1 FOR UPDATE', [id]);
      if (!encontrado.rowCount) return 0;
      await client.query('DELETE FROM stock_inicial WHERE producto_id = $1', [id]);
      return (await client.query('DELETE FROM producto WHERE id = $1', [id])).rowCount;
    });
    if (!eliminados) return fallo(req, res, 404, 'PRODUCTO_NO_ENCONTRADO', 'No existe el producto');
    res.status(204).end();
  } catch (e) {
    if (e.code === '23503') return fallo(req, res, 409, 'PRODUCTO_CON_MOVIMIENTOS', 'El producto tiene ventas o movimientos asociados');
    throw e;
  }
}));

app.get('/api/ventas', as(async (req, res) => {
  const { rows } = await pool.query('SELECT id, cliente, total, estado, despacho_id, creado_en FROM venta ORDER BY id DESC LIMIT 50');
  res.json(rows.map(ventaPublica));
}));

app.get('/api/ventas/:id', as(async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return fallo(req, res, 400, 'ID_INVALIDO', 'El identificador debe ser un entero positivo');
  const { rows: [v] } = await pool.query(`SELECT v.id, v.cliente, v.total, v.estado, v.despacho_id, v.creado_en,
    COALESCE((SELECT json_agg(json_build_object('producto_id', d.producto_id, 'cantidad', d.cantidad,
      'precio_unitario', d.precio_unitario) ORDER BY d.producto_id) FROM venta_detalle d WHERE d.venta_id = v.id), '[]'::json) AS items
    FROM venta v WHERE v.id = $1`, [id]);
  if (!v) return fallo(req, res, 404, 'VENTA_NO_ENCONTRADA', `No existe la venta ${id}`);
  res.json(ventaPublica(v));
}));

app.post('/api/ventas', as(async (req, res) => {
  const clave = claveVenta(req.header('Idempotency-Key'));
  const venta = await crearVenta(solicitudVenta(req.body), clave, req.requestId);
  if (venta.idempotente) return res.json({ ...venta, requestId: req.requestId });
  const base = { ...venta, requestId: req.requestId };
  let resultado;
  try {
    resultado = await procesarDespacho(venta.id, log);
  } catch (e) {
    // Una vez registrado el trabajo durable no informar que la venta se perdió.
    log('error', { requestId: req.requestId, evento: 'error_intento_despacho', ventaId: venta.id, codigo: e.code, mensaje: e.message });
  }
  if (resultado?.despachoId) {
    metricas.ventaPorEstado('confirmada');
    return res.status(201).json({ ...base, estado: 'confirmada', despachoId: resultado.despachoId });
  }
  const motivo = resultado?.motivo || 'error';
  metricas.ventaPorEstado('confirmacion_pendiente');
  log('warn', { requestId: req.requestId, evento: 'fallback_secundario', motivo, ventaId: venta.id });
  res.status(202).json({ ...base, motivo });
}));

app.use((req, res) => fallo(req, res, 404, 'RUTA_NO_ENCONTRADA', 'No existe la ruta solicitada'));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ErrorNegocio) return fallo(req, res, err.status, err.codigo, err.message);
  if (err.type === 'entity.parse.failed') return fallo(req, res, 400, 'JSON_INVALIDO', 'El cuerpo debe ser JSON válido');
  if (err.type === 'entity.too.large') return fallo(req, res, 413, 'SOLICITUD_DEMASIADO_GRANDE', 'El cuerpo supera el límite permitido');
  if (err.status === 400 || err.status === 415) return fallo(req, res, err.status, 'SOLICITUD_INVALIDA', 'No se pudo leer la solicitud');
  // No registrar el mensaje del servidor SQL: puede incluir datos de clientes.
  log('error', { requestId: req.requestId, evento: 'error_no_controlado', codigo: err.code });
  if (req.path === '/listo' || errorTransitorio(err)) return fallo(req, res, 503, 'BASE_DE_DATOS_NO_DISPONIBLE', 'Operación temporalmente no disponible');
  return fallo(req, res, 500, 'ERROR_INTERNO', 'Se produjo un error interno controlado');
});

if (require.main === module) {
  const puerto = Number(process.env.PORT || 3000);
  const servidor = app.listen(puerto, () => log('info', { evento: 'servicio_iniciado', puerto }));
  const pararReconciliador = arrancarReconciliador(log);
  async function detener () {
    const limite = setTimeout(() => process.exit(1), 9000).unref();
    try {
      await Promise.all([pararReconciliador(), new Promise(resolve => servidor.close(resolve))]);
      await pool.end();
    } finally { clearTimeout(limite); }
  }
  process.once('SIGTERM', detener);
  process.once('SIGINT', detener);
}

module.exports = app;
