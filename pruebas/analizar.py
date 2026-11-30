"""Resume JSONL k6 y contrasta los artefactos locales; no consulta el servidor."""
import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re


def jsonl(path):
    with path.open(encoding='utf-8-sig') as stream:
        for line_no, line in enumerate(stream, 1):
            if line.strip():
                try:
                    yield json.loads(line)
                except ValueError as exc:
                    raise ValueError(f'{path}:{line_no}: JSONL inválido') from exc


def fecha(s):
    # Go puede volcar nanosegundos; Python 3.9 espera hasta seis decimales.
    s = re.sub(r'(\.\d{6})\d+(?=Z|[+-])', r'\1', s)
    return datetime.fromisoformat(s.replace('Z', '+00:00')).astimezone(timezone.utc)


def latencias(vals):
    # Interpolación lineal p*(n-1), con el mismo método para todas las corridas nuevas.
    if not vals:
        return None
    vals = sorted(vals)
    ret = {'n': len(vals), 'max': round(vals[-1], 6)}
    for q in (50, 95, 99):
        pos = (len(vals) - 1) * q / 100
        i = int(pos)
        ret[f'p{q}'] = round(vals[i] + (pos - i) * (vals[min(i + 1, len(vals) - 1)] - vals[i]), 6)
    return ret


def resumen_k6(path):
    lat, finales, inicios = [], [], []
    status, fallidos, checks, e5, correlacion, max_vus = Counter(), Counter(), defaultdict(Counter), Counter(), [], 0
    reqs, drops = 0, 0
    for obj in jsonl(path):
        if obj.get('type') != 'Point':
            continue
        m, d = obj['metric'], obj['data']
        val, tags = d['value'], d.get('tags') or {}
        if m == 'http_reqs':
            status[str(tags.get('status', 'sin_tag'))] += int(val)
            reqs += int(val)
        elif m == 'http_req_duration':
            lat.append(val)
            finales.append(fecha(d['time']))
        elif m == 'http_req_failed':
            fallidos[int(val)] += 1
        elif m == 'iteration_duration':
            inicios.append(fecha(d['time']) - timedelta(milliseconds=val))
        elif m == 'checks':
            checks[tags.get('check', 'sin_tag')][int(val)] += 1
        elif m in ('e5_confirmadas', 'e5_rechazadas_por_stock'):
            e5[m] += int(val)
        elif m == 'e6_correlacion':
            correlacion.append((val == 1, tags))
        elif m == 'dropped_iterations':
            drops += int(val)
        elif m == 'vus':
            max_vus = max(max_vus, int(val))
    elapsed = (max(finales) - min(inicios)).total_seconds() if finales and inicios else None
    return ({
        'solicitudes': reqs, 'estados_http': dict(status),
        'http_req_failed': fallidos[1] / sum(fallidos.values()) if fallidos else None,
        'descartadas': drops, 'vus_max_observados': max_vus or None, 'latencia_http_ms': latencias(lat),
        'primera_iteracion_utc': min(inicios).isoformat() if inicios else None,
        'ultima_respuesta_utc': max(finales).isoformat() if finales else None,
        'ventana_observada_s': elapsed,
        'respuestas_por_s_ventana_observada': round(reqs / elapsed, 3) if elapsed and elapsed > 0 else None,
        'checks': {k: {'ok': v[1], 'fallan': v[0]} for k, v in sorted(checks.items())},
        'contadores_e5': dict(e5),
    }, correlacion)


def logs(path):
    if not path.is_file():
        return
    with path.open(encoding='utf-8-sig', errors='replace') as stream:
        for line in stream:
            i = line.find('{')  # admite prefijo de `docker compose logs`
            if i != -1:
                try:
                    obj = json.loads(line[i:])
                except ValueError:
                    continue
                if isinstance(obj, dict):
                    yield obj


def ids_nginx(path):
    if not path.is_file():
        return set()
    ids = set()
    with path.open(encoding='utf-8-sig', errors='replace') as stream:
        for line in stream:
            match = re.search(r' - (\S+) \[[^\]]+\] "POST /api/ventas HTTP/', line)
            if match:
                ids.add(match.group(1))
            elif '{' in line:
                try:
                    obj = json.loads(line[line.index('{'):])
                    if obj.get('requestId') and ('POST /api/ventas ' in obj.get('request', '') or obj.get('ruta') == '/api/ventas'):
                        ids.add(obj['requestId'])
                except (ValueError, AttributeError, TypeError):
                    pass
    return ids


def trazabilidad(folder, correlacion, n):
    fuentes = {k: folder / f'{k}.log' for k in ('nginx', 'principal', 'secundario')}
    ids = {
        'nginx': ids_nginx(fuentes['nginx']),
        'principal': {r['requestId'] for r in logs(fuentes['principal'])
                      if r.get('requestId') and r.get('metodo') == 'POST' and r.get('ruta') == '/api/ventas'},
        'secundario': {r['requestId'] for r in logs(fuentes['secundario'])
                      if r.get('requestId') and r.get('metodo') == 'POST' and r.get('ruta') == '/despachos'},
    }
    completos = set.intersection(*ids.values())
    modo_muestras = defaultdict(list)
    for valido, t in correlacion:
        modo_muestras[t['modo']].append((valido, t['id_respuesta']))
    repetidos = Counter(req_id for valido, t in correlacion if valido and (req_id := t['id_respuesta']) != '-')
    por_modo = {}
    for modo in ('cliente', 'generado'):
        muestras = modo_muestras[modo]
        validos = {req_id for ok, req_id in muestras if ok and repetidos[req_id] == 1}
        por_modo[modo] = {
            'solicitudes': len(muestras), 'correlacion_cliente_valida_sin_duplicados': len(validos),
            **{k: len(s & validos) for k, s in ids.items()},
            'interseccion_tres_logs': len(completos & validos),
            'ids_ausentes_o_invalidos': sorted({req_id for _, req_id in muestras} - (completos & validos)),
        }
    falta = [k for k, p in fuentes.items() if not p.is_file()]
    total = sum(v['interseccion_tres_logs'] for v in por_modo.values())
    elegible = not falta and n == 200 and all(v['solicitudes'] == 100 for v in por_modo.values())
    return {'logs_ausentes': falta, 'desglose_por_modo': por_modo, 'tasa': total/n if elegible else None,
            'cumple_95_cada_modo': all(v['interseccion_tres_logs'] >= 95 for v in por_modo.values()) if elegible else None}


def csv_leer(archivo):
    if not archivo.is_file():
        return None
    with archivo.open(encoding='utf-8-sig', newline='') as stream:
        return {int(r['producto_id']): {k: int(v) for k, v in r.items() if k != 'sku'} for r in csv.DictReader(stream)}


def reconciliacion(folder, k6):
    durante, final = (csv_leer(folder / n) for n in ('despues.csv', 'reconciliado.csv'))
    if not durante or not final or 4 not in durante or 4 not in final:
        return {'drenado_verificado': None, 'motivo': 'faltan snapshots mientras está degradado y tras restauración'}
    d, f = durante[4], final[4]
    esperado = k6['estados_http'].get('202', 0)
    sond_file = folder / 'reconciliacion.jsonl'
    sond = list(jsonl(sond_file)) if sond_file.is_file() else []
    observado = bool(esperado and d.get('pendientes') == d.get('en_cola') == esperado and d['desvio'] == 0)
    drenado = bool(observado and f.get('pendientes') == f.get('en_cola') == f['desvio'] == 0
                   and f.get('confirmadas') == f.get('despachos') == f['ventas'] == esperado and f['stock'] == d['stock'])
    return {'degradacion_persistida': observado, 'drenado_verificado': drenado,
            'segundos_desde_iniciar_recuperacion': sond[-1]['segundos_desde_iniciar_recuperacion'] if drenado and sond else None,
            'producto_4_en_degradacion': d, 'producto_4_tras_restaurar': f}


def invariantes(folder, k6):
    antes, despues = (csv_leer(folder / n) for n in ('antes.csv', 'despues.csv'))
    if not antes or not despues or 3 not in antes or 3 not in despues:
        return {'cumple': None, 'motivo': 'faltan snapshots de producto 3'}
    inicial, final = antes[3], despues[3]
    controles = {
        'fixture': set(antes) == set(despues) == set(range(1, 11)) and inicial['stock'] == inicial['stock_inicial'] == 20
                   and inicial['ventas'] == inicial['movimientos'] == 0,
        'stock_final_cero': final['stock'] == 0,
        'movimientos': final['movimientos'] == 20 and final['neto'] == -20,
        'ventas': final['ventas'] == final['unidades_vendidas'] == final['confirmadas'] == final.get('despachos') == 20
                  and final['pendientes'] == final.get('en_cola') == 0,
        'invariantes_todos_productos': all(r['stock'] >= 0 and r['movimientos_stock_negativo'] == r['desvio'] == 0 for r in despues.values()),
        'sin_cambios_en_otros_productos': all(despues[k] == antes[k] for k in despues.keys() & antes.keys() if k != 3),
        'cliente_20_30': k6['solicitudes'] == 50 and k6['estados_http'] == {'201': 20, '409': 30}
                         and k6['contadores_e5'] == {'e5_confirmadas': 20, 'e5_rechazadas_por_stock': 30},
    }
    return {'cumple': all(controles.values()), 'controles': controles, 'producto_3_antes': inicial, 'producto_3_despues': final}


def disponibilidad_e2(folder, path):
    archivo = folder / 'eventos.jsonl'
    if not archivo.is_file():
        return {'cumple_95': None, 'motivo': 'faltan eventos de stop y reincorporación'}
    eventos = {d['evento']: d for d in jsonl(archivo)}
    fin_stop, recuperar = eventos.get('stop_fin', {}), eventos.get('recuperar_inicio', {})
    if fin_stop.get('codigo') != 0 or not recuperar:
        return {'cumple_95': None, 'motivo': 'falta constancia de la ventana con réplica detenida'}
    desde, hasta = fecha(fin_stop['utc']), fecha(recuperar['utc'])
    resultados = Counter()
    for obj in jsonl(path):
        if obj.get('type') != 'Point' or obj.get('metric') != 'checks':
            continue
        d = obj['data']
        if d.get('tags', {}).get('check') == 'venta confirmada' and desde <= fecha(d['time']) < hasta:
            resultados[int(d['value'])] += 1
    muestras = sum(resultados.values())
    tasa = resultados[1] / muestras if muestras else None
    return {'desde_utc': fin_stop['utc'], 'hasta_utc_exclusivo': recuperar['utc'],
            'criterio_temporal': 'timestamp del check k6 al completarse la respuesta, no timestamp de envío',
            'solicitudes_completadas': muestras, 'ventas_confirmadas': resultados[1],
            'sin_confirmar': resultados[0], 'tasa': tasa, 'cumple_95': tasa >= .95 if tasa is not None else None}


def rto(folder):
    ev_file, probe_file = folder / 'eventos.jsonl', folder / 'sondeos.jsonl'
    if not ev_file.is_file() or not probe_file.is_file():
        return {'cumple_15_s': None, 'rto_s': None, 'motivo': 'faltan eventos o sondeos'}
    eventos = {d['evento']: d for d in jsonl(ev_file)}
    if 'stop_inicio' not in eventos or 'stop_fin' not in eventos or eventos['stop_fin'].get('codigo') != 0:
        return {'cumple_15_s': None, 'rto_s': None, 'motivo': 'falta stop confirmado'}
    inicio = eventos['stop_inicio']['monotonic_s']
    inicio_confirmado = eventos['stop_fin']['monotonic_s']
    fin = eventos.get('recuperar_inicio', {}).get('monotonic_s', float('inf'))
    probes = sorted((p for p in jsonl(probe_file) if inicio <= p['inicio_monotonic_s'] < fin), key=lambda p: p['inicio_monotonic_s'])
    malos = [i for i, p in enumerate(probes) if p['status'] != 200]
    res = {'inicio_stop_utc': eventos['stop_inicio']['utc'], 'confirmacion_stop_utc': eventos['stop_fin']['utc'],
           'n_sondeos_durante_inyeccion': len(probes), 'fallos': len(malos), 'rto_s': None,
           'cumple_15_s': None}
    if not malos:
        res['motivo'] = 'sin interrupción observada por el sondeo' if probes else 'sin sondeos dentro de la ventana'
        if len(probes) >= 3:
            res['tiempo_a_tres_200_s'] = round(probes[2]['fin_monotonic_s'] - inicio, 3)
        return res
    for i in range(malos[0] + 1, len(probes) - 2):
        if all(p['status'] == 200 for p in probes[i:i+3]):
            rto_seg = probes[i]['fin_monotonic_s'] - inicio
            res.update(rto_s=round(rto_seg, 3), cumple_15_s=rto_seg <= 15,
                       confirmacion_tercer_200_s=round(probes[i+2]['fin_monotonic_s'] - inicio, 3),
                       cota_alternativa_desde_stop_confirmado_s=round(max(0, probes[i]['fin_monotonic_s'] - inicio_confirmado), 3))
            return res
    en_ventana = probes[-1]['fin_monotonic_s'] - inicio
    res['observacion_sin_recuperacion_s'] = round(en_ventana, 3)
    if en_ventana >= 15:
        res['cumple_15_s'] = False
    res['motivo'] = 'sin tres sondeos exitosos consecutivos antes de reincorporar la réplica'
    return res


def analizar(origen):
    folder = origen if origen.is_dir() else origen.parent
    path = folder / 'k6.json' if origen.is_dir() else origen
    k6, ids = resumen_k6(path)
    res = {'origen': str(path), 'cliente_k6': k6}
    if not origen.is_dir():
        return res
    meta_file = folder / 'metadatos.json'
    meta = json.loads(meta_file.read_text(encoding='utf-8-sig')) if meta_file.is_file() else {}
    escenario = meta.get('escenario')
    res['metadatos'] = meta
    principales = list(logs(folder / 'principal.log'))
    if principales:
        res['ventas_por_instancia_logs'] = dict(Counter(r.get('instancia') or 'sin_instancia' for r in principales
                                                        if r.get('metodo') == 'POST' and r.get('ruta') == '/api/ventas'))
        internos = [r for r in principales if r.get('evento') == 'invocacion_secundario']
        if internos:
            primeras = {}
            reintentos = []
            for intento in sorted(internos, key=lambda r: r.get('ts', '')):
                identificador = (intento.get('ventaId'), intento.get('requestId'))
                if identificador in primeras:
                    reintentos.append(intento)
                else:
                    primeras[identificador] = intento

            def resumir(ints):
                resultados = Counter(r.get('resultado') or 'sin_resultado' for r in ints)
                n = sum(resultados.values())
                return {'n': n, 'resultados': dict(resultados),
                        'tasa_error_o_timeout': (resultados['error'] + resultados['timeout']) / n if n else None,
                        'latencia_ms': latencias([r['duracionMs'] for r in ints if isinstance(r.get('duracionMs'), (int, float))])}

            res['invocaciones_secundario_logs'] = {'total': resumir(internos),
                                                   'primer_intento': resumir(list(primeras.values())),
                                                   'reintentos': resumir(reintentos)}
    if escenario == 'E2':
        res['disponibilidad_ventana_falla_e2'] = disponibilidad_e2(folder, path)
        res['rto'] = rto(folder)
    if escenario == 'E3':
        res['reconciliacion_e3'] = reconciliacion(folder, k6)
    if escenario == 'E5':
        res['invariantes_e5'] = invariantes(folder, k6)
    if escenario == 'E6':
        res['trazabilidad_e6'] = trazabilidad(folder, ids, k6['solicitudes'])
    return res


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origen', type=Path, help='directorio de corrida (o JSONL k6 histórico)')
    parser.add_argument('--salida', type=Path, help='guardar JSON; por defecto solo imprime a stdout')
    args = parser.parse_args()
    text = json.dumps(analizar(args.origen), ensure_ascii=False, indent=2) + '\n'
    if args.salida:
        args.salida.write_text(text, encoding='utf-8')
    else:
        print(text, end='')


if __name__ == '__main__':
    main()
