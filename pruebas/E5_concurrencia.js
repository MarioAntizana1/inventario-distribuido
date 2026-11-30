// E5: 50 VUs con una iteración, producto 3 con stock inicial 20.
// El resultado de k6 no reemplaza los snapshots SQL antes y después.
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { json, vender } from './comun.js';

const confirmadas = new Counter('e5_confirmadas');
const rechazadas = new Counter('e5_rechazadas_por_stock');
export const options = {
  scenarios: { pico: { executor: 'per-vu-iterations', vus: 50, iterations: 1, maxDuration: '30s' } },
  thresholds: {
    iterations: ['count==50'],
    checks: ['rate==1'],
    e5_confirmadas: ['count==20'],
    e5_rechazadas_por_stock: ['count==30'],
  },
};

export default function () {
  const res = vender('E5', 3);
  const confirmada = res.status === 201 && json(res, 'estado') === 'confirmada';
  const sinStock = res.status === 409 && json(res, 'error.codigo') === 'STOCK_INSUFICIENTE';
  confirmadas.add(Number(confirmada));
  rechazadas.add(Number(sinStock));
  check(res, { 'venta confirmada o rechazo por stock': () => confirmada || sinStock });
}
