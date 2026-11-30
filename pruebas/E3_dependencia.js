// E3: una variante por corrida. El timeout real se identifica por el motivo del fallback,
// no se infiere de la latencia del cliente.
import { check } from 'k6';
import { json, vender } from './comun.js';

const variante = __ENV.E3_VARIANTE || 'caida';
if (!['caida', 'lenta'].includes(variante)) throw new Error('E3_VARIANTE debe ser caida o lenta');
const motivo = variante === 'lenta' ? 'timeout' : 'error';

export const options = {
  scenarios: {
    dependencia: { executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: '10s', preAllocatedVUs: 40, maxVUs: 80 },
  },
  thresholds: {
    checks: ['rate==1'],
    dropped_iterations: ['count==0'],
    iterations: ['count>=100'],
  },
};

export default function () {
  const res = vender('E3');
  check(res, {
    'respuesta controlada 202': (r) => r.status === 202,
    'estado confirmacion_pendiente': (r) => json(r, 'estado') === 'confirmacion_pendiente',
    'motivo coincide con variante': (r) => json(r, 'motivo') === motivo,
    'duracion HTTP menor a 3 s': (r) => r.timings.duration < 3000,
  });
}
