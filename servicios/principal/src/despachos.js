'use strict';

const { randomUUID } = require('node:crypto');
const { pool, transaccion, enteroEnv } = require('./db');
const metricas = require('./metricas');

const URL = process.env.SECUNDARIO_URL || 'http://secundario:3001';
const TIMEOUT = enteroEnv('TIMEOUT_SECUNDARIO_MS', 2000, 50, 10000);
const POLL = enteroEnv('OUTBOX_POLL_MS', 1000, 100, 60000);
const SECRETO = process.env.SECRET_DESPACHOS;

async function reclamar (id) {
  const token = randomUUID();
  const { rows: [tarea] } = await pool.query(`WITH candidata AS (
    SELECT venta_id FROM despacho_pendiente
    WHERE (($1::integer IS NULL AND proximo_intento <= now()) OR venta_id = $1)
      AND (lease_hasta IS NULL OR lease_hasta <= now())
    ORDER BY proximo_intento, venta_id LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE despacho_pendiente p SET token = $2, intentos = intentos + 1,
    lease_hasta = now() + ($3::integer * interval '1 millisecond')
    FROM candidata c WHERE p.venta_id = c.venta_id
    RETURNING p.venta_id, p.token, p.request_id, p.intentos`, [id ?? null, token, TIMEOUT + 30000]);
  return tarea;
}

async function procesarDespacho (id, log) {
  const tarea = await reclamar(id);
  if (!tarea) return null;
  const { venta_id: ventaId, token, request_id: requestId, intentos } = tarea;
  if (intentos > 1) metricas.reintentoDespacho();
  let resultado = 'error';
  let despacho;
  const inicio = process.hrtime.bigint();
  try {
    const headers = { 'Content-Type': 'application/json', 'X-Request-Id': requestId };
    if (SECRETO) headers.Authorization = `Bearer ${SECRETO}`;
    const respuesta = await fetch(`${URL.replace(/\/$/, '')}/despachos`, {
      method: 'POST', headers, body: JSON.stringify({ ventaId }), signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!respuesta.ok) {
      await respuesta.body?.cancel();
      throw new Error(`HTTP ${respuesta.status}`);
    }
    despacho = await respuesta.json();
    if (despacho.ventaId !== ventaId || typeof despacho.id !== 'string' || !despacho.id || despacho.estado !== 'confirmado') throw new Error('Respuesta inválida de despacho');
    resultado = 'ok';
  } catch (e) {
    resultado = ['TimeoutError', 'AbortError'].includes(e.name) ? 'timeout' : 'error';
  }
  metricas.observarSecundario(resultado);
  log(resultado === 'ok' ? 'info' : 'warn', { evento: 'invocacion_secundario', requestId, ventaId, resultado,
    duracionMs: Math.round(Number(process.hrtime.bigint() - inicio) / 1e6) });
  if (resultado === 'ok') {
    const confirmado = await transaccion(async (client) => {
      const liberado = await client.query('DELETE FROM despacho_pendiente WHERE venta_id = $1 AND token = $2 RETURNING venta_id', [ventaId, token]);
      if (!liberado.rowCount) return false;
      await client.query("UPDATE venta SET estado = 'confirmada', despacho_id = $1 WHERE id = $2", [despacho.id, ventaId]);
      return true;
    });
    return confirmado ? { despachoId: despacho.id } : null;
  }

  // Se renueva el turno solo con su token: un trabajador vencido no pisa el trabajo de otro.
  const demora = Math.min(60000, 500 * 2 ** Math.min(intentos, 7)) + Math.floor(Math.random() * 250);
  await pool.query(`UPDATE despacho_pendiente SET lease_hasta = NULL, token = NULL, ultimo_error = $3,
    proximo_intento = now() + ($4::integer * interval '1 millisecond') WHERE venta_id = $1 AND token = $2`,
  [ventaId, token, resultado, demora]);
  return { motivo: resultado };
}

function arrancarReconciliador (log) {
  let parado = false;
  let temporizador;
  let tarea;
  const ciclo = async () => {
    try {
      for (let i = 0; i < 4 && !parado; i++) {
        if (!(await procesarDespacho(undefined, log))) break;
      }
    } catch (e) {
      log('error', { evento: 'error_reconciliacion', codigo: e.code, mensaje: e.message });
    } finally {
      if (!parado) temporizador = setTimeout(iniciar, POLL).unref();
    }
  };
  function iniciar () { tarea = ciclo(); }
  iniciar();
  return async () => {
    parado = true;
    clearTimeout(temporizador);
    await tarea;
  };
}

module.exports = { procesarDespacho, arrancarReconciliador };
