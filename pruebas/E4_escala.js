// E4: modelo cerrado, VUs fijos (no una tasa ofrecida fija), 15 s medidos.
// La topología y el reset de fixture se configuran externamente para cada corrida.
import { vender, verificarConfirmada, productoCarga } from './comun.js';

const vus = Number(__ENV.VUS || 50);
if (!Number.isInteger(vus) || vus < 1) throw new Error('VUS debe ser entero positivo');
export const options = {
  scenarios: { escala: { executor: 'constant-vus', vus, duration: '15s' } },
  thresholds: {
    http_req_duration: ['p(95)<=500'],
    checks: ['rate==1'],
  },
};

export default function () {
  verificarConfirmada(vender('E4', productoCarga()));
}
