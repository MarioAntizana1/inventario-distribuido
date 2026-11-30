'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { solicitudVenta, claveVenta, centavos, decimal } = require('./src/validacion');

const items = [{ productoId: 2, cantidad: 1 }, { productoId: 1, cantidad: 3 }];

test('una venta canónica conserva las cantidades y ordena por producto', () => {
  assert.deepEqual(solicitudVenta({ items }), solicitudVenta({ cliente: 'anonimo', items: [...items].reverse() }));
  assert.equal(items[0].productoId, 2);
});

test('entrada inválida se rechaza con 400 (nulo, duplicado, fuera de int32 o sin clave)', () => {
  for (const lista of [[null], [items[0], items[0]], [{ productoId: 2147483648, cantidad: 1 }]]) {
    assert.throws(() => solicitudVenta({ items: lista }), { status: 400 });
  }
  assert.throws(() => claveVenta(), { status: 400, codigo: 'IDEMPOTENCY_KEY_REQUERIDA' });
  assert.throws(() => claveVenta('con espacios'), { status: 400 });
});

test('los importes no se calculan en coma flotante y no aceptan coerciones', () => {
  assert.equal(decimal(centavos('18.90') * 3n), '56.70');
  assert.equal(decimal(centavos(0.29) * 10n), '2.90');
  for (const valor of [NaN, [1], '', null, '0.101', '100000000.00']) assert.throws(() => centavos(valor), { status: 400 });
});
