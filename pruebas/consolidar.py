"""Consolida resultados completos del lote aislado; no consulta ni ejecuta servicios."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime
import json
from pathlib import Path
import re
from statistics import median
import sys

PRODUCTO = Path(__file__).resolve().parents[1]
CORRIDAS = PRODUCTO / 'evidencias' / 'corridas'
DESDE = '20261130T034150Z'
PATRON = re.compile(r'^(E[1-6])-(\d{8}T\d{6}Z)-[a-zA-Z0-9]+$')


def cargar(raiz, desde):
    datetime.strptime(desde, '%Y%m%dT%H%M%SZ')
    filas = []
    for path in sorted(raiz.glob('*/resultado.json')):
        m = PATRON.fullmatch(path.parent.name)
        if not m or m[2] <= desde or not path.is_file():
            continue
        resultado = json.loads(path.read_text(encoding='utf-8-sig'))
        if resultado.get('metadatos', {}).get('escenario') != m[1]:
            raise ValueError(f'Escenario incoherente en {path}')
        filas.append((m[2], path.parent.name, resultado))
    return sorted(filas, key=lambda row: (row[0], row[1]))


def n(x, dec=0):
    return f'{x:,.{dec}f}'.replace(',', '\0').replace('.', ',').replace('\0', ' ') if x is not None else 'N/D'


def pct(x):
    return f'{n(x*100, 2)} %' if isinstance(x, (float, int)) else 'N/D'


def frac(a, b):
    return f'{n(a)}/{n(b)}' if a is not None and b is not None else 'N/D'


def cumple(x):
    return {True: 'Sí', False: 'No', None: 'N/D'}.get(x, 'N/D')


def lat(k, p):
    return n((k.get('latencia_http_ms') or {}).get(p), 2)


def clave(fila):
    meta = fila[2]['metadatos']
    esc = meta['escenario']
    if esc == 'E3':
        return esc, meta.get('variante') or 'N/D'
    if esc == 'E4':
        return esc, f"{meta.get('vus') or 'N/D'} VU / {meta.get('instancias') or 'N/D'} réplicas"
    return esc, 'Única'


def tabla(cab, filas):
    def item(x):
        return str(x).replace('|', '\\|').replace('\n', ' ')
    return '\n'.join(['| ' + ' | '.join(map(item, cab)) + ' |',
                      '| ' + ' | '.join('---' for _ in cab) + ' |'] +
                     ['| ' + ' | '.join(map(item, r)) + ' |' for r in filas])


def resumen(filas):
    agg = defaultdict(list)
    for fila in filas:
        agg[clave(fila)].append(fila)
    compact = []
    for (esc, condicion), grupo in sorted(agg.items()):
        qs = [r[2]['cliente_k6'].get('respuestas_por_s_ventana_observada') for r in grupo]
        qs = [q for q in qs if q is not None]
        p95 = [(r[2]['cliente_k6'].get('latencia_http_ms') or {}).get('p95') for r in grupo]
        p95 = [p for p in p95 if p is not None]
        compact.append({'escenario': esc, 'condicion': condicion, 'corridas': len(grupo),
                        'solicitudes': sum(r[2]['cliente_k6']['solicitudes'] for r in grupo),
                        'p95_ms_min_corridas': min(p95) if p95 else None, 'p95_ms_max_corridas': max(p95) if p95 else None,
                        'p95_ms_mediana_corridas': median(p95) if p95 else None,
                        'req_s_min_corridas': min(qs) if qs else None, 'req_s_max_corridas': max(qs) if qs else None,
                        'req_s_mediana_corridas': median(qs) if qs else None})
    return compact


def md(filas, desde):
    secciones = ['# Anexo B. Resultados del lote aislado',
                 f'Incluye **{len(filas)} corridas** con `resultado.json` y un identificador UTC posterior a `{desde}`. '
                 'Los datos históricos y las corridas de prueba anteriores al corte no se mezclan. «N/D» indica dato no disponible '
                 'o no aplicable; no equivale a cero ni a cumplimiento. Cada ID corresponde a una carpeta en `evidencias/corridas/`.']
    if not filas:
        return '\n\n'.join(secciones + ['No se encontraron corridas completas con esos criterios.']) + '\n'
    summary = resumen(filas)
    secciones += ['## Resumen por escenario y condición',
                  tabla(('Escenario', 'Condición', 'Corridas', 'Solicitudes', 'p95 por corrida: min / mediana / máx. (ms)',
                         'req/s por corrida: min / mediana / máx.'),
                        [(d['escenario'], d['condicion'], n(d['corridas']), n(d['solicitudes']),
                          ' / '.join(n(d[f'p95_ms_{x}_corridas'], 2) for x in ('min', 'mediana', 'max')),
                          ' / '.join(n(d[f'req_s_{x}_corridas'], 2) for x in ('min', 'mediana', 'max'))) for d in summary]),
                  'Los agregados son min, mediana y máx. **entre corridas**, no percentiles de una muestra combinada. '
                  'El throughput divide respuestas entre primera iteración reconstruida y última respuesta observada; en E1–E3 '
                  'la tasa de llegadas se fijó, no se midió la capacidad.']
    by = defaultdict(list)
    for _, id_, r in filas:
        by[r['metadatos']['escenario']].append((id_, r))
    estados = lambda k: ', '.join(f'{status}: {n(count)}' for status, count in sorted(k.get('estados_http', {}).items())) or 'N/D'

    if by['E1']:
        vals = []
        for id_, r in by['E1']:
            k = r['cliente_k6']
            checks = k.get('checks', {}).get('venta confirmada', {})
            ints = r.get('invocaciones_secundario_logs', {}).get('primer_intento', {})
            vals.append((id_, estados(k), frac(checks.get('ok'), k.get('solicitudes')), lat(k, 'p50'), lat(k, 'p95'),
                         lat(k, 'p99'), pct(k.get('http_req_failed')), n(ints.get('n')),
                         pct(ints.get('tasa_error_o_timeout')), n((ints.get('latencia_ms') or {}).get('p95'), 2)))
        secciones.extend(['## E1. Operación normal', tabla(('Corrida', 'HTTP', 'Confirmadas / total', 'p50 (ms)', 'p95 (ms)', 'p99 (ms)',
                           'Fallo HTTP', 'Primeros intentos internos', 'Error/timeout interno', 'p95 interno (ms)'), vals)])
    if by['E2']:
        vals = []
        for id_, r in by['E2']:
            k, disp, rec = r['cliente_k6'], r.get('disponibilidad_ventana_falla_e2', {}), r.get('rto', {})
            razon = rec.get('motivo', '') if rec.get('rto_s') is None else 'Fallo seguido de tres 200'
            vals.append((id_, estados(k), frac(disp.get('ventas_confirmadas'), disp.get('solicitudes_completadas')), pct(disp.get('tasa')),
                         cumple(disp.get('cumple_95')), frac(rec.get('fallos'), rec.get('n_sondeos_durante_inyeccion')),
                         n(rec.get('rto_s'), 3), n(rec.get('tiempo_a_tres_200_s'), 3), razon or 'N/D'))
        secciones.extend(['## E2. Caída de una réplica', tabla(('Corrida', 'HTTP total', 'Ventas confirmadas / completadas durante caída',
                          'Disponibilidad', '≥95 %', 'Sondeos fallidos / total', 'RTO (s)', 'Tiempo a tres 200 sin fallo (s)', 'Observación'), vals),
                          'La ventana de disponibilidad comprende respuestas cuyo check de confirmación termina tras el stop confirmado y '
                          'antes de la reincorporación. Sin interrupción observada en `/listo`, el RTO no es medible.'])
    if by['E3']:
        vals = []
        for id_, r in by['E3']:
            k, rec = r['cliente_k6'], r.get('reconciliacion_e3', {})
            ints = r.get('invocaciones_secundario_logs', {})
            primero, otros = ints.get('primer_intento', {}), ints.get('reintentos', {})
            resultados = primero.get('resultados', {})
            antes, final = rec.get('producto_4_en_degradacion', {}), rec.get('producto_4_tras_restaurar', {})
            vals.append((id_, r['metadatos'].get('variante'), estados(k), lat(k, 'p95'),
                         n((primero.get('latencia_ms') or {}).get('p95'), 2), n(resultados.get('error', 0) if resultados else None),
                         n(resultados.get('timeout', 0) if resultados else None), n(otros.get('n')),
                         n(antes.get('pendientes')), n(final.get('en_cola')), f"{n(antes.get('stock'))} → {n(final.get('stock'))}",
                         n(rec.get('segundos_desde_iniciar_recuperacion'), 3), cumple(rec.get('drenado_verificado'))))
        secciones.extend(['## E3. Degradación y recuperación de la dependencia', tabla(('Corrida', 'Variante', 'HTTP cliente', 'p95 cliente (ms)',
                           'p95 primer intento interno (ms)', 'Errores internos iniciales', 'Timeouts internos iniciales', 'Reintentos durante carga',
                           'Ventas pendientes en degradación', 'Cola final', 'Stock degradado → reconciliado', 'Drenado observado (s)', 'Drenado verificado'), vals),
                          'El tiempo de drenado se cuenta desde el inicio de restauración del secundario y se observa mediante sondeos SQL; '
                          'no sustituye la latencia del enlace.'])
    if by['E4']:
        vals = []
        for id_, r in sorted(by['E4'], key=lambda item: (item[1]['metadatos'].get('vus') or 0, item[1]['metadatos'].get('instancias') or 0, item[0])):
            k, meta = r['cliente_k6'], r['metadatos']
            p95 = (k.get('latencia_http_ms') or {}).get('p95')
            reparto = r.get('ventas_por_instancia_logs', {})
            vals.append((id_, n(meta.get('instancias')), n(meta.get('vus')), n(k['solicitudes']), n(k.get('ventana_observada_s'), 3),
                         n(k.get('respuestas_por_s_ventana_observada'), 2), lat(k, 'p50'), lat(k, 'p95'), lat(k, 'p99'), lat(k, 'max'),
                         pct(k.get('http_req_failed')), cumple(p95 <= 500 if p95 is not None else None),
                         ', '.join(f'{i}: {n(v)}' for i, v in sorted(reparto.items())) or 'N/D'))
        secciones.extend(['## E4. Rendimiento y escalabilidad por corrida', tabla(('Corrida', 'Réplicas', 'VU', 'Solicitudes', 'Ventana (s)',
                          'req/s', 'p50 (ms)', 'p95 (ms)', 'p99 (ms)', 'Máx. (ms)', 'Fallo HTTP', 'p95 ≤500 ms', 'Reparto observado'), vals),
                          'El modelo es de concurrencia fija. Las condiciones de 50 y 150 VU son distintas y no constituyen repeticiones mutuas. '
                          'Estas mediciones no identifican por sí solas un cuello de botella.'])
    if by['E5']:
        vals = []
        for id_, r in by['E5']:
            k, inv = r['cliente_k6'], r.get('invariantes_e5', {})
            antes, fin = inv.get('producto_3_antes', {}), inv.get('producto_3_despues', {})
            falsos = [key for key, valor in inv.get('controles', {}).items() if not valor]
            vals.append((id_, estados(k), f"{n(antes.get('stock'))} → {n(fin.get('stock'))}", n(fin.get('neto')),
                         n(fin.get('desvio')), n(fin.get('movimientos_stock_negativo')), cumple(inv.get('cumple')),
                         ', '.join(falsos) or ('Ninguna' if inv.get('cumple') else 'N/D')))
        secciones.extend(['## E5. Invariantes del stock', tabla(('Corrida', 'HTTP', 'Stock inicial → final', 'Movimiento neto', 'Desvío I1',
                          'Movimientos con stock negativo', 'Controles verificados', 'Comprobaciones fallidas'), vals)])
    if by['E6']:
        vals = []
        for id_, r in by['E6']:
            obs = r.get('trazabilidad_e6', {})
            for modo in ('cliente', 'generado'):
                d = obs.get('desglose_por_modo', {}).get(modo, {})
                vals.append((id_, 'ID enviado' if modo == 'cliente' else 'Sin cabecera', n(d.get('solicitudes')),
                             n(d.get('correlacion_cliente_valida_sin_duplicados')), n(d.get('nginx')), n(d.get('principal')),
                             n(d.get('secundario')), frac(d.get('interseccion_tres_logs'), d.get('solicitudes')),
                             ', '.join(obs.get('logs_ausentes', [])) or ('Ninguno' if obs else 'N/D'),
                             cumple(obs.get('cumple_95_cada_modo'))))
        secciones.extend(['## E6. Observabilidad de punta a punta', tabla(('Corrida', 'Modo', 'Muestras', 'IDs válidos y únicos', 'Nginx', 'Principal',
                           'Secundario', 'Intersección / muestras', 'Logs ausentes', '≥95 % en ambos modos'), vals)])
    ausentes = [esc for esc in ('E1', 'E2', 'E3', 'E4', 'E5', 'E6') if not by[esc]]
    if ausentes:
        secciones.append('**Escenarios sin resultados completos incluidos en este corte:** ' + ', '.join(ausentes) + '.')
    return '\n\n'.join(secciones) + '\n'


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--corridas', type=Path, default=CORRIDAS)
    cli.add_argument('--desde', default=DESDE, help='Timestamp UTC exclusivo YYYYMMDDTHHMMSSZ')
    cli.add_argument('--formato', choices=['md', 'json'], default='md')
    cli.add_argument('--salida', type=Path)
    args = cli.parse_args()
    data = cargar(args.corridas, args.desde)
    if args.formato == 'md':
        texto = md(data, args.desde)
    else:
        texto = json.dumps({'desde_exclusivo': args.desde, 'resumen': resumen(data),
                            'corridas': [{'id': id_, 'timestamp': ts, 'datos': r} for ts, id_, r in data]},
                           ensure_ascii=False, indent=2) + '\n'
    if args.salida:
        args.salida.write_text(texto, encoding='utf-8')
    else:
        sys.stdout.reconfigure(encoding='utf-8')
        print(texto, end='')


if __name__ == '__main__':
    main()
