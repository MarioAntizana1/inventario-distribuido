'use strict';

// Registro de métricas mínimo, sin dependencias, expuesto en formato Prometheus.

const contadores = new Map();
const BUCKETS = [50, 100, 250, 500, 1000, 2500, Infinity];
const latBuckets = new Array(BUCKETS.length).fill(0);
let latCount = 0;
let latSum = 0;

function inc (clave, n = 1) {
  contadores.set(clave, (contadores.get(clave) || 0) + n);
}

function observarSolicitud (metodo, ruta, status, ms) {
  inc(`solicitudes_total{metodo="${metodo}",ruta="${ruta}",status="${status}"}`);
  latCount += 1;
  latSum += ms;
  for (let i = 0; i < BUCKETS.length; i += 1) {
    if (ms <= BUCKETS[i]) latBuckets[i] += 1;
  }
}

function observarSecundario (resultado) {
  inc(`invocaciones_secundario_total{resultado="${resultado}"}`);
}

function ventaPorEstado (estado) {
  inc(`ventas_total{estado="${estado}"}`);
}

function reintentoDespacho () {
  inc('despacho_reintentos_total');
}

function render () {
  const lineas = ['# HELP solicitudes_total Solicitudes HTTP atendidas', '# TYPE solicitudes_total counter'];
  for (const [clave, valor] of contadores) {
    if (clave.startsWith('solicitudes_total')) lineas.push(`${clave} ${valor}`);
  }

  lineas.push('# HELP ventas_total Ventas registradas por estado', '# TYPE ventas_total counter');
  for (const [clave, valor] of contadores) {
    if (clave.startsWith('ventas_total')) lineas.push(`${clave} ${valor}`);
  }

  lineas.push('# HELP invocaciones_secundario_total Invocaciones al servicio secundario', '# TYPE invocaciones_secundario_total counter');
  for (const [clave, valor] of contadores) {
    if (clave.startsWith('invocaciones_secundario')) lineas.push(`${clave} ${valor}`);
  }

  lineas.push('# HELP despacho_reintentos_total Intentos posteriores al primero', '# TYPE despacho_reintentos_total counter',
    `despacho_reintentos_total ${contadores.get('despacho_reintentos_total') || 0}`);

  lineas.push('# HELP latencia_ms Histograma de latencia de solicitudes', '# TYPE latencia_ms histogram');
  for (let i = 0; i < BUCKETS.length; i += 1) {
    const le = BUCKETS[i] === Infinity ? '+Inf' : String(BUCKETS[i]);
    lineas.push(`latencia_ms_bucket{le="${le}"} ${latBuckets[i]}`);
  }
  lineas.push(`latencia_ms_sum ${latSum.toFixed(2)}`);
  lineas.push(`latencia_ms_count ${latCount}`);

  return lineas.join('\n') + '\n';
}

module.exports = { observarSolicitud, observarSecundario, ventaPorEstado, reintentoDespacho, render };
