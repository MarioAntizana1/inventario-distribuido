'use strict';

const MAX_INT = 2147483647;
const MAX_TOTAL_CENTAVOS = 999999999999n;

class ErrorNegocio extends Error {
  constructor (codigo, mensaje, status) {
    super(mensaje);
    this.codigo = codigo;
    this.status = status;
  }
}

function invalida (mensaje) {
  throw new ErrorNegocio('SOLICITUD_INVALIDA', mensaje, 400);
}

function entero (valor, minimo = 1) {
  return Number.isInteger(valor) && valor >= minimo && valor <= MAX_INT;
}

function texto (valor, maximo) {
  return typeof valor === 'string' && valor.trim().length > 0 && valor.length <= maximo && !valor.includes('\0') && valor.isWellFormed();
}

function claveVenta (valor) {
  if (valor === undefined || valor === '') throw new ErrorNegocio('IDEMPOTENCY_KEY_REQUERIDA', 'La cabecera Idempotency-Key es obligatoria', 400);
  if (!/^[\x21-\x7E]{1,128}$/.test(valor)) invalida('Idempotency-Key debe contener entre 1 y 128 caracteres ASCII visibles sin espacios');
  return valor;
}

function solicitudVenta (body) {
  const { cliente = 'anonimo', items } = body || {};
  if (!texto(cliente, 200)) invalida('cliente debe ser texto no vacío de hasta 200 caracteres');
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) invalida('items debe contener entre 1 y 50 productos');
  const ids = new Set();
  const normalizados = [];
  for (const it of items) {
    if (!it || !entero(it.productoId) || !entero(it.cantidad)) invalida('productoId y cantidad deben ser enteros positivos válidos');
    if (ids.has(it.productoId)) invalida('Cada producto debe aparecer una sola vez');
    ids.add(it.productoId);
    normalizados.push({ productoId: it.productoId, cantidad: it.cantidad });
  }
  normalizados.sort((a, b) => a.productoId - b.productoId);
  return { cliente, items: normalizados };
}

function centavos (valor) {
  if (!['string', 'number'].includes(typeof valor) || !/^\d{1,8}(?:\.\d{1,2})?$/.test(String(valor))) {
    invalida('precio debe ser no negativo, con hasta ocho enteros y dos decimales');
  }
  const [entera, fraccion = ''] = String(valor).split('.');
  return BigInt(entera) * 100n + BigInt(fraccion.padEnd(2, '0'));
}

function decimal (valor) {
  return `${valor / 100n}.${String(valor % 100n).padStart(2, '0')}`;
}

module.exports = { ErrorNegocio, invalida, entero, texto, claveVenta, solicitudVenta, centavos, decimal, MAX_TOTAL_CENTAVOS };
