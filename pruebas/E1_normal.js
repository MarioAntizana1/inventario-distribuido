// E1: línea base, 10 llegadas/s por 10 s. No mide capacidad máxima.
import { vender, verificarConfirmada } from './comun.js';

export const options = {
  scenarios: {
    normal: { executor: 'constant-arrival-rate', rate: 10, timeUnit: '1s', duration: '10s', preAllocatedVUs: 20, maxVUs: 50 },
  },
  thresholds: {
    http_req_duration: ['p(95)<=500'],
    'checks{check:venta confirmada}': ['rate>=0.99'],
    'checks{check:requestId coherente}': ['rate==1'],
    dropped_iterations: ['count==0'],
    iterations: ['count>=100'],
  },
};

export default function () {
  verificarConfirmada(vender('E1'));
}
