// E6: 100 solicitudes con ID conocido y 100 sin cabecera X-Request-Id.
// e6_correlacion conserva los IDs observados; el análisis los cruza con tres logs.
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { RUN, iteracion, vender, json, cabeceraId } from './comun.js';

const correlacion = new Counter('e6_correlacion');
const tramo = (exec) => ({ executor: 'shared-iterations', vus: 10, iterations: 100, maxDuration: '30s', exec });
export const options = {
  scenarios: { cliente: tramo('conId'), generado: tramo('sinId') },
  thresholds: { checks: ['rate==1'], iterations: ['count==200'] },
};

function probar (modo, enviado) {
  const res = vender('E6', 1, { requestId: enviado, omitirId: !enviado });
  const cuerpo = json(res, 'requestId');
  const header = cabeceraId(res);
  const valido = res.status === 201 && json(res, 'estado') === 'confirmada' &&
    typeof cuerpo === 'string' && cuerpo.length > 0 && header === cuerpo && (!enviado || enviado === cuerpo);
  correlacion.add(Number(valido), {
    modo, id_enviado: enviado || '-', id_respuesta: cuerpo || '-', muestra: String(iteracion()),
  });
  check(res, { 'venta y correlacion cliente validas': () => valido });
}

export function conId () {
  probar('cliente', `E6-${RUN}-${iteracion()}`);
}

export function sinId () {
  probar('generado', null);
}
