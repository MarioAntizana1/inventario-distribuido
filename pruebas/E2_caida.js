// E2: tráfico continuo 10/s por 60 s. El runner fuerza y registra la caída aparte.
// Se acepta replay 200 solo si el cuerpo confirma la venta y marca idempotencia.
import { vender, verificarConfirmada } from './comun.js';

export const options = {
  scenarios: {
    continuo: { executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: '60s', preAllocatedVUs: 30, maxVUs: 80 },
  },
  thresholds: {
    'checks{check:venta confirmada}': ['rate>=0.95'],
    dropped_iterations: ['count==0'],
    iterations: ['count>=600'],
  },
};

export function setup () {
  console.log('E2_CARGA_LISTA');
}

export default function () {
  verificarConfirmada(vender('E2'), { permitirReplay: true });
}
