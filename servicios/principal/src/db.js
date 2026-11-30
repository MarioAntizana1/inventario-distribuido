'use strict';

const { Pool } = require('pg');

function enteroEnv (nombre, valor, minimo, maximo) {
  const n = Number(process.env[nombre] || valor);
  if (!Number.isInteger(n) || n < minimo || n > maximo) throw new Error(`${nombre} fuera de rango`);
  return n;
}

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'inventario',
  user: process.env.DB_USER || 'inv',
  password: process.env.DB_PASSWORD || '',
  max: 10,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: enteroEnv('DB_CONNECTION_TIMEOUT_MS', 2000, 100, 10000),
  statement_timeout: enteroEnv('DB_STATEMENT_TIMEOUT_MS', 3000, 100, 15000),
  lock_timeout: enteroEnv('DB_LOCK_TIMEOUT_MS', 1000, 50, 15000),
  idle_in_transaction_session_timeout: 10000,
});

pool.on('error', (err) => {
  process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), nivel: 'error', servicio: 'principal', evento: 'pool_error', mensaje: err.message }) + '\n');
});

async function transaccion (fn) {
  const client = await pool.connect();
  let descartado;
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (rollback) { descartado = rollback; }
    throw e;
  } finally {
    client.release(descartado);
  }
}

function errorTransitorio (err) {
  return /^(08|57P0[123]|53300|55P03|57014|40P01|40001|ECONN|ETIMEDOUT|EHOST|ENET)/.test(err?.code || '') ||
    /timeout exceeded when trying to connect|connection terminated/i.test(err?.message || '');
}

module.exports = { pool, transaccion, enteroEnv, errorTransitorio };
