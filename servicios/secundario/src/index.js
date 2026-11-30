'use strict';

const express = require('express');
const { randomUUID, timingSafeEqual, createHash } = require('node:crypto');
const { setTimeout: esperar } = require('node:timers/promises');
const { Pool } = require('pg');

const INSTANCIA = process.env.HOSTNAME || 'secundario';
const NIVEL = process.env.LOG_LEVEL || 'info';
const PUERTO = Number(process.env.PORT || 3001);
const digest = (valor) => createHash('sha256').update(valor).digest();
const AUTORIZACION = process.env.SECRET_DESPACHOS ? digest(`Bearer ${process.env.SECRET_DESPACHOS}`) : null;
function enteroEnv (nombre, valor, minimo, maximo) {
  const n = Number(process.env[nombre] || valor);
  if (!Number.isInteger(n) || n < minimo || n > maximo) throw new Error(`${nombre} fuera de rango`);
  return n;
}
// Solo para ensayos controlados; no se activa por cabecera ni parámetro HTTP.
const RETRASO = enteroEnv('DESPACHO_RETRASO_MS', 0, 0, 30000);

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'inventario',
  user: process.env.DB_USER || 'inv',
  password: process.env.DB_PASSWORD || '',
  max: 5,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: enteroEnv('DB_CONNECTION_TIMEOUT_MS', 2000, 100, 10000),
  statement_timeout: enteroEnv('DB_STATEMENT_TIMEOUT_MS', 3000, 100, 15000),
  lock_timeout: enteroEnv('DB_LOCK_TIMEOUT_MS', 1000, 50, 15000),
});

function log (nivel, datos) {
  if (nivel === 'info' && NIVEL === 'warn') return;
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), nivel, servicio: 'secundario', instancia: INSTANCIA, ...datos }) + '\n');
}
pool.on('error', err => log('error', { evento: 'pool_error', codigo: err.code }));

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  const recibido = req.header('X-Request-Id');
  req.requestId = /^[\x21-\x7E]{1,128}$/.test(recibido ?? '') ? recibido : randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  const inicio = process.hrtime.bigint();
  res.on('finish', () => log('info', { requestId: req.requestId, metodo: req.method, ruta: req.route?.path || 'sin_ruta', status: res.statusCode, duracionMs: Math.round(Number(process.hrtime.bigint() - inicio) / 1e6) }));
  next();
});
app.use('/despachos', (req, res, next) => {
  if (AUTORIZACION && !timingSafeEqual(AUTORIZACION, digest(req.header('Authorization') || ''))) {
    return fallo(req, res, 401, 'NO_AUTORIZADO', 'Se requiere credencial del servicio');
  }
  next();
});
app.use(express.json({ limit: '256kb' }));

function fallo (req, res, status, codigo, mensaje) {
  return res.status(status).json({ error: { codigo, mensaje, requestId: req.requestId } });
}
const as = (fn) => (req, res, next) => fn(req, res, next).catch(next);

app.get('/salud', (req, res) => res.json({ ok: true, instancia: INSTANCIA }));
app.get('/listo', as(async (req, res) => {
  const { rows: [r] } = await pool.query("SELECT to_regclass('despacho_pendiente') IS NOT NULL AND to_regclass('despacho') IS NOT NULL AS listo");
  if (!r.listo) return fallo(req, res, 503, 'ESQUEMA_NO_DISPONIBLE', 'No se ha aplicado la migración de ventas');
  res.json({ ok: true, instancia: INSTANCIA });
}));

app.post('/despachos', as(async (req, res) => {
  const { ventaId } = req.body || {};
  if (!Number.isInteger(ventaId) || ventaId <= 0 || ventaId > 2147483647) {
    return fallo(req, res, 400, 'SOLICITUD_INVALIDA', 'ventaId debe ser un entero positivo válido');
  }
  if (RETRASO) await esperar(RETRASO);
  const { rows: [nuevo] } = await pool.query(`INSERT INTO despacho (id, venta_id, estado)
    SELECT $1, id, 'confirmado' FROM venta WHERE id = $2 AND estado IN ('confirmacion_pendiente', 'confirmada')
    ON CONFLICT (venta_id) DO NOTHING RETURNING id, venta_id, estado`, [`DSP-${randomUUID()}`, ventaId]);
  // Otra sesión puede haber confirmado en paralelo. Una nueva consulta ve su commit.
  const d = nuevo || (await pool.query(`SELECT d.id, d.venta_id, d.estado FROM despacho d
    JOIN venta v ON v.id = d.venta_id WHERE d.venta_id = $1`, [ventaId])).rows[0];
  if (!d) return fallo(req, res, 404, 'VENTA_NO_ENCONTRADA', `No existe una venta despachable ${ventaId}`);
  if (nuevo) log('info', { requestId: req.requestId, evento: 'despacho_creado', despachoId: d.id, ventaId });
  return res.status(nuevo ? 201 : 200).json({ id: d.id, ventaId: d.venta_id, estado: d.estado, ...(!nuevo && { idempotente: true }), requestId: req.requestId });
}));

app.get('/despachos/:id', as(async (req, res) => {
  const { rows: [d] } = await pool.query('SELECT id, venta_id, estado, creado_en FROM despacho WHERE id = $1', [req.params.id]);
  if (!d) return fallo(req, res, 404, 'DESPACHO_NO_ENCONTRADO', 'No existe el despacho');
  res.json({ id: d.id, ventaId: d.venta_id, estado: d.estado, creadoEn: d.creado_en });
}));

app.use((req, res) => fallo(req, res, 404, 'RUTA_NO_ENCONTRADA', 'No existe la ruta solicitada'));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') return fallo(req, res, 400, 'JSON_INVALIDO', 'El cuerpo debe ser JSON válido');
  if (err.type === 'entity.too.large') return fallo(req, res, 413, 'SOLICITUD_DEMASIADO_GRANDE', 'El cuerpo supera el límite permitido');
  if (err.status === 400 || err.status === 415) return fallo(req, res, err.status, 'SOLICITUD_INVALIDA', 'No se pudo leer la solicitud');
  log('error', { requestId: req.requestId, evento: 'error_no_controlado', codigo: err.code });
  if (req.path === '/listo' || /^(08|57P0[123]|53300|55P03|57014|40001|40P01|ECONN|ETIMEDOUT|EHOST|ENET)/.test(err.code || '') || /timeout exceeded when trying to connect|connection terminated/i.test(err.message || '')) {
    return fallo(req, res, 503, 'BASE_DE_DATOS_NO_DISPONIBLE', 'Operación temporalmente no disponible');
  }
  return fallo(req, res, 500, 'ERROR_INTERNO', 'Se produjo un error interno controlado');
});

if (require.main === module) {
  const servidor = app.listen(PUERTO, () => log('info', { evento: 'servicio_iniciado', puerto: PUERTO }));
  async function detener () {
    const limite = setTimeout(() => process.exit(1), 9000).unref();
    try {
      await new Promise(resolve => servidor.close(resolve));
      await pool.end();
    } finally { clearTimeout(limite); }
  }
  process.once('SIGTERM', detener);
  process.once('SIGINT', detener);
}
module.exports = app;
