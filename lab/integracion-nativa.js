'use strict';
// Integration tests on a dedicated loopback PostgreSQL and three Node processes.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

const repo = path.join(__dirname, '..');
const runtime = path.join(__dirname, '.runtime');
const modules = path.join(runtime, 'node_modules');
const host = '127.0.0.1';
const port = Number(process.env.LAB_PORT_BASE || 29070);
assert(Number.isInteger(port) && port >= 1024 && port <= 65000, 'LAB_PORT_BASE fuera de rango');
const run = path.join(runtime, `integracion-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0,8)}`);
const env = { ...process.env, DB_HOST: host, DB_PORT: String(port), DB_NAME: 'lab', DB_USER: 'lab', DB_PASSWORD: 'lab-only-loopback', NODE_PATH: modules, SECUNDARIO_URL: `http://${host}:${port + 3}`, TIMEOUT_SECUNDARIO_MS: '800', OUTBOX_POLL_MS: '150', DB_LOCK_TIMEOUT_MS: '2500', DB_STATEMENT_TIMEOUT_MS: '5000', LOG_LEVEL: 'info' };
const children = new Set();
const evidence = [];
let db;

function executable (root, name) {
  if (!fs.existsSync(root)) throw Error(`Binarios faltantes: ${root}`);
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const f = path.join(root, e.name);
    if (e.isFile() && e.name.toLowerCase() === name.toLowerCase()) return f;
    if (e.isDirectory()) { const result = executable(f, name); if (result) return result; }
  }
  return null;
}
function processAt (name, exe, args, overrides = {}) {
  const fd = fs.openSync(path.join(run, `${name}.log`), 'a');
  let child;
  try { child = spawn(exe, args, { cwd: repo, env: { ...env, ...overrides }, stdio: ['ignore', fd, fd], windowsHide: true }); }
  finally { fs.closeSync(fd); }
  child.completed = new Promise(resolve => { child.once('error', error => resolve({ error })); child.once('exit', (code, signal) => resolve({ code, signal })); });
  children.add(child);
  void child.completed.then(() => children.delete(child));
  return child;
}
async function command (name, exe, args) {
  const { code, signal, error } = await processAt(name, exe, args).completed;
  if (code !== 0) throw Error(`${name} falló (${code ?? signal ?? error}): ${path.join(run, `${name}.log`)}`);
}
async function stop (child) {
  if (!child || !children.has(child)) return;
  child.kill();
  await child.completed;
}
async function free (p) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(p, host, () => server.close(resolve));
  });
}
async function api (p, route, { method = 'GET', body, headers } = {}) {
  const r = await fetch(`http://${host}:${p}${route}`, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(7000) });
  const text = await r.text();
  return { status: r.status, data: text ? JSON.parse(text) : null, instance: r.headers.get('X-Instance') };
}
function principal (i) {
  return processAt(`principal-${i}`, process.execPath, ['--require', path.join(__dirname, 'solo-loopback.js'), path.join(repo, 'servicios/principal/src/index.js')], { PORT: String(port + i), INSTANCIA: `principal-${i}` });
}
function secundario (delay = 0) {
  return processAt('secundario', process.execPath, ['--require', path.join(__dirname, 'solo-loopback.js'), path.join(repo, 'servicios/secundario/src/index.js')], { PORT: String(port + 3), DESPACHO_RETRASO_MS: String(delay) });
}
async function until (name, fn, timeout = 12000) {
  const end = Date.now() + timeout;
  let err;
  do {
    try { const v = await fn(); if (v) return v; } catch (e) { err = e; }
    await sleep(100);
  } while (Date.now() < end);
  throw Error(`No se observó ${name}${err ? `: ${err.message}` : ''}`);
}
async function listo (p) { await until(`GET /listo en ${p}`, async () => (await api(p, '/listo')).status === 200); }
function venta (suffix, p, key, items) {
  return api(p, '/api/ventas', { method: 'POST', headers: { 'Idempotency-Key': key, 'X-Request-Id': `lab-${suffix}` }, body: { cliente: 'integracion-local', items } });
}
async function check (name, fn) {
  const timestamp = new Date().toISOString();
  const start = performance.now();
  try {
    const measured = await fn();
    evidence.push({ nombre: name, resultado: 'pasó', timestamp, duracionMs: Math.round(performance.now() - start), mediciones: measured });
    console.log(`PASS ${name}`, measured ?? '');
  } catch (err) {
    evidence.push({ nombre: name, resultado: 'falló', timestamp, duracionMs: Math.round(performance.now() - start), error: err.message });
    console.error(`FAIL ${name}: ${err.message}`);
    process.exitCode = 1;
  }
}
async function one (query, values = []) { return (await db.query(query, values)).rows[0]; }
async function assertConfirmedOnlyOnce (id) {
  const d = await until(`venta ${id} confirmada`, async () => {
    const r = await api(port + 2, `/api/ventas/${id}`);
    return r.status === 200 && r.data.estado === 'confirmada' && r.data;
  });
  const row = await one('SELECT count(*)::int AS despachos FROM despacho WHERE venta_id=$1', [id]);
  assert.equal(row.despachos, 1);
  return d;
}

async function main () {
  await Promise.all([0, 1, 2, 3].map(i => free(port + i)));
  const { Client } = require(path.join(modules, 'pg'));
  const bin = name => {
    const e = executable(path.join(runtime, 'postgres'), `${name}.exe`);
    if (!e) throw Error(`Falta ${name}.exe`);
    return e;
  };
  fs.mkdirSync(run, { recursive: false });
  console.log(`Ruta de corrida: ${run}`);
  const pgData = path.join(run, 'pgdata');
  const pwfile = path.join(run, 'pgpassword.local');
  fs.writeFileSync(pwfile, env.DB_PASSWORD + '\n');
  await command('initdb', bin('initdb'), ['-D', pgData, '-U', env.DB_USER, '--encoding=UTF8', '--no-locale', '--auth=scram-sha-256', '--pwfile', pwfile]);
  processAt('postgres', bin('postgres'), ['-D', pgData, '-h', host, '-p', String(port)]);
  await until('PostgreSQL nativo disponible', async () => {
    const c = new Client({ host, port, user: env.DB_USER, password: env.DB_PASSWORD, database: 'postgres', connectionTimeoutMillis: 1200 });
    try { await c.connect(); return true; } finally { await c.end(); }
  });
  const admin = new Client({ host, port, user: env.DB_USER, password: env.DB_PASSWORD, database: 'postgres' });
  try { await admin.connect(); await admin.query('CREATE DATABASE lab'); } finally { await admin.end(); }
  db = new Client({ host, port, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, connectionTimeoutMillis: 1200 });
  await db.connect();
  for (const sql of ['base-datos/init.sql', 'base-datos/02_ventas_durables.sql', 'pruebas/fixture.sql']) {
    await db.query(fs.readFileSync(path.join(repo, sql), 'utf8'));
  }
  let sec = secundario();
  const p1 = principal(1);
  principal(2);
  await Promise.all([1, 2, 3].map(i => listo(port + i)));

  await check('CRUD de producto sin historial', async () => {
    const body = { sku: 'LAB-CRUD', nombre: 'Producto laboratorio', precio: 5.35, stock: 7 };
    const create = await api(port + 1, '/api/productos', { method: 'POST', body });
    assert.equal(create.status, 201, JSON.stringify(create));
    const id = create.data.id, route = `/api/productos/${id}`;
    const consume = await api(port + 2, route);
    assert.equal(consume.data.stock, 7);
    const update = await api(port + 2, route, { method: 'PUT', body: { precio: 6.75 } });
    assert.equal(update.status, 200);
    assert.equal(update.data.precio, 6.75);
    const del = await api(port + 1, route, { method: 'DELETE' });
    assert.equal(del.status, 204, JSON.stringify(del));
    assert.equal((await api(port + 2, route)).status, 404);
    assert.equal((await one('SELECT count(*)::int n FROM stock_inicial WHERE producto_id=$1', [id])).n, 0);
    return { http: [201, consume.status, 200, 204, 404], snapshotEliminado: true };
  });

  await check('Idempotencia simultánea sobre dos principales', async () => {
    const key = 'lab-idempotencia';
    const items = [{ productoId: 3, cantidad: 1 }];
    const before = (await one('SELECT stock FROM producto WHERE id=3')).stock;
    const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => venta(`idem-${i}`, port + 1 + (i % 2), key, items)));
    assert(responses.every(r => [200, 201, 202].includes(r.status)), JSON.stringify(responses));
    assert.equal(responses.filter(r => r.status !== 200).length, 1);
    assert.equal(new Set(responses.map(r => r.data.id)).size, 1);
    assert.equal(responses.filter(r => r.status === 200 && r.data.idempotente).length, 11);
    const conflict = await venta('conflict', port + 2, key, [{ productoId: 3, cantidad: 2 }]);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.error.codigo, 'IDEMPOTENCY_KEY_EN_CONFLICTO');
    const id = responses[0].data.id;
    await assertConfirmedOnlyOnce(id);
    assert.equal((await one('SELECT stock FROM producto WHERE id=3')).stock, before - 1);
    assert.equal((await one('SELECT count(*)::int n FROM movimiento WHERE venta_id=$1', [id])).n, 1);
    return { solicitudes: 12, repeticiones: 11, conflicto: conflict.status, ventas: 1, despachos: 1, stockDescontado: 1 };
  });

  await check('Ventas multiproducto en orden opuesto', async () => {
    const normal = [{ productoId: 4, cantidad: 1 }, { productoId: 5, cantidad: 1 }];
    const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => venta(`orden-${i}`, port + 1 + (i % 2), `lab-orden-${i}`, i % 2 ? [...normal].reverse() : normal)));
    assert(responses.every(r => [201, 202].includes(r.status)), JSON.stringify(responses));
    for (const r of responses) await assertConfirmedOnlyOnce(r.data.id);
    const replay = await venta('orden-repetido', port + 2, 'lab-orden-1', normal);
    assert.equal(replay.status, 200);
    assert.equal(replay.data.id, responses[1].data.id);
    return { solicitudes: 12, confirmadas: 12, reordenada: replay.status };
  });

  await check('Caída del secundario y recuperación con otra instancia', async () => {
    let ventaAceptada;
    try {
      await stop(sec);
      sec = null;
      ventaAceptada = await venta('sec-caido', port + 1, 'lab-sec-caido', [{ productoId: 4, cantidad: 1 }]);
      assert.equal(ventaAceptada.status, 202, JSON.stringify(ventaAceptada));
      assert.equal(ventaAceptada.data.estado, 'confirmacion_pendiente');
      await stop(p1);
      assert.equal((await api(port + 2, `/api/ventas/${ventaAceptada.data.id}`)).data.estado, 'confirmacion_pendiente');
    } finally {
      if (!sec) sec = secundario();
      await listo(port + 3);
    }
    await assertConfirmedOnlyOnce(ventaAceptada.data.id);
    assert.equal((await one('SELECT count(*)::int n FROM movimiento WHERE venta_id=$1', [ventaAceptada.data.id])).n, 1);
    return { http: 202, principalOriginalDetenido: true, estadoFinal: 'confirmada', despachos: 1, movimientos: 1 };
  });

  await check('Dependencia lenta dispara timeout y se reconcilia', async () => {
    let v, elapsed;
    try {
      await stop(sec);
      sec = secundario(1600);
      await listo(port + 3);
      const start = performance.now();
      v = await venta('sec-lento', port + 2, 'lab-sec-lento', [{ productoId: 4, cantidad: 1 }]);
      elapsed = Math.round(performance.now() - start);
      assert.equal(v.status, 202, JSON.stringify(v));
      assert.equal(v.data.motivo, 'timeout', JSON.stringify(v));
      assert(elapsed >= 700 && elapsed < 4000, `latencia inesperada: ${elapsed} ms`);
    } finally {
      await stop(sec);
      sec = secundario();
      await listo(port + 3);
    }
    await assertConfirmedOnlyOnce(v.data.id);
    assert.equal((await one('SELECT count(*)::int n FROM movimiento WHERE venta_id=$1', [v.data.id])).n, 1);
    return { http: 202, motivo: 'timeout', latenciaMs: elapsed, estadoFinal: 'confirmada', despachos: 1, movimientos: 1 };
  });

  if (process.env.LAB_AMPLIAR === '1') {
    await check('Rollback completo ante producto inválido en un pedido múltiple', async () => {
      const before = (await one('SELECT stock FROM producto WHERE id=4')).stock;
      const r = await venta('rollback', port + 2, 'lab-rollback', [{ productoId: 4, cantidad: 1 }, { productoId: 500, cantidad: 1 }]);
      assert.equal(r.status, 404);
      assert.equal(r.data.error.codigo, 'PRODUCTO_NO_ENCONTRADO');
      const row = await one('SELECT count(*)::int AS n FROM venta WHERE idempotency_key=$1', ['lab-rollback']);
      assert.equal(row.n, 0);
      assert.equal((await one('SELECT stock FROM producto WHERE id=4')).stock, before);
      return { http: r.status, stockSinCambio: true, ventas: 0 };
    });

    await check('Borrado rechazado conserva el snapshot cuando existe historial', async () => {
      const before = await one('SELECT stock_inicial FROM stock_inicial WHERE producto_id=4');
      const result = await api(port + 2, '/api/productos/4', { method: 'DELETE' });
      assert.equal(result.status, 409);
      assert.equal(result.data.error.codigo, 'PRODUCTO_CON_MOVIMIENTOS');
      assert.deepEqual(await one('SELECT stock_inicial FROM stock_inicial WHERE producto_id=4'), before);
      assert.equal((await api(port + 2, '/api/productos/4')).status, 200);
      return { http: result.status, productoIntacto: true, snapshotIntacto: true };
    });

    await check('Secundario confirma después del timeout y el reintento no duplica', async () => {
      let v;
      const stock = (await one('SELECT stock FROM producto WHERE id=4')).stock;
      await stop(sec);
      try {
        sec = secundario(1400);
        await listo(port + 3);
        v = await venta('confirmacion-tardia', port + 2, 'lab-confirmacion-tardia', [{ productoId: 4, cantidad: 1 }]);
        assert.equal(v.status, 202);
        assert.equal(v.data.motivo, 'timeout');
        await until('commit del despacho a pesar del timeout HTTP', async () =>
          (await one('SELECT count(*)::int AS n FROM despacho WHERE venta_id=$1', [v.data.id])).n === 1);
        assert.equal((await api(port + 2, `/api/ventas/${v.data.id}`)).data.estado, 'confirmacion_pendiente');
      } finally {
        await stop(sec);
        sec = secundario();
        await listo(port + 3);
      }
      await assertConfirmedOnlyOnce(v.data.id);
      assert.equal((await one('SELECT stock FROM producto WHERE id=4')).stock, stock - 1);
      assert.equal((await one('SELECT count(*)::int AS n FROM movimiento WHERE venta_id=$1', [v.data.id])).n, 1);
      return { httpInicial: 202, despachoPersistidoAntesDeReintentar: true, estadoFinal: 'confirmada', despachos: 1, movimientos: 1 };
    });

    await check('Migración repetible preserva ventas, despachos y stocks', async () => {
      const resumen = `SELECT (SELECT count(*)::int FROM venta) AS ventas,
        (SELECT count(*)::int FROM despacho) AS despachos,
        (SELECT count(*)::int FROM despacho_pendiente) AS pendientes,
        (SELECT sum(stock)::int FROM producto) AS stock`;
      const before = await one(resumen);
      await db.query(fs.readFileSync(path.join(repo, 'base-datos/02_ventas_durables.sql'), 'utf8'));
      assert.deepEqual(await one(resumen), before);
      assert.equal((await api(port + 2, '/listo')).status, 200);
      return before;
    });
  }

  await check('Invariante global de stock y ausencia de despachos huérfanos', async () => {
    const a = await one(`SELECT count(*) FILTER (WHERE p.stock <> s.stock_inicial + coalesce(m.neto, 0) OR p.stock < 0)::int violaciones
      FROM producto p JOIN stock_inicial s ON p.id=s.producto_id
      LEFT JOIN (SELECT producto_id, sum(cantidad) neto FROM movimiento GROUP BY producto_id) m ON m.producto_id=p.id`);
    const b = await one('SELECT count(*)::int huerfanos FROM despacho d LEFT JOIN venta v ON d.venta_id=v.id WHERE v.id IS NULL');
    assert.equal(a.violaciones, 0);
    assert.equal(b.huerfanos, 0);
    return { ...a, ...b };
  });
  console.log(JSON.stringify({ postgres: (await one('SELECT version() AS version')).version, node: process.version }));
}
main().catch(error => { process.exitCode = 1; console.error(error); evidence.push({ nombre: 'Preparación del laboratorio', resultado: 'falló', error: error.message }); }).finally(async () => {
  if (db) await db.end().catch(() => {});
  if (fs.existsSync(run)) {
    fs.writeFileSync(path.join(run, 'integracion.json'), JSON.stringify({ entorno: `${process.platform} nativo en bucle local, sin proxy ni contenedores`, node: process.version, resultados: evidence }, null, 2) + '\n');
    const postgres = [...children].find(c => c.spawnfile.endsWith('postgres.exe'));
    const control = executable(path.join(runtime, 'postgres'), 'pg_ctl.exe');
    await Promise.all([...children].filter(c => c !== postgres).map(stop));
    if (postgres && control) {
      try { await command('detener-bd', control, ['-D', path.join(run, 'pgdata'), '-m', 'fast', '-w', 'stop']); } catch (e) { console.error(e.message); await stop(postgres); }
    }
  }
});
