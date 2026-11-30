import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';

export const API = __ENV.API || 'http://127.0.0.1:19080';
export const RUN = __ENV.RUN_ID || 'manual';
export const iteracion = () => exec.scenario.iterationInTest;

export function identificador (prefijo) {
  return `${prefijo}-${RUN}-${__VU}-${__ITER}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

// La fixture de pruebas carga exactamente los siete productos de carga (4–10).
// Distribución determinista entre iteraciones (cada ciclo usa cada producto una vez).
export function productoCarga () {
  return 4 + iteracion() % 7;
}

export function vender (escenario, productoId = 4, opciones = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'Idempotency-Key': identificador('k'),
  };
  if (!opciones.omitirId) headers['X-Request-Id'] = opciones.requestId || identificador(escenario);
  return http.post(`${API}/api/ventas`, JSON.stringify({
    cliente: `${escenario}-${RUN}-${iteracion()}`,
    items: [{ productoId, cantidad: 1 }],
  }), {
    headers,
    tags: { endpoint: 'ventas' },
    redirects: 0,
    timeout: '15s',
  });
}

export function cabeceraId (res) {
  const clave = Object.keys(res.headers).find((k) => k.toLowerCase() === 'x-request-id');
  return clave ? res.headers[clave] : '';
}

export function json (res, campo) {
  try { return res.json(campo); } catch (_) { return undefined; }
}

export function verificarConfirmada (res, { permitirReplay = false } = {}) {
  return check(res, {
    'venta confirmada': (r) => json(r, 'estado') === 'confirmada' &&
      (r.status === 201 || (permitirReplay && r.status === 200 && json(r, 'idempotente') === true)),
    'requestId coherente': (r) => !!cabeceraId(r) && cabeceraId(r) === json(r, 'requestId'),
  });
}
