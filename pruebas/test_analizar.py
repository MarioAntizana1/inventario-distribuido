"""Tests unitarios del procesador; no conectan a servicios."""
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest

from analizar import disponibilidad_e2, latencias, rto, resumen_k6, trazabilidad

RAIZ = Path(__file__).resolve().parents[1]
HISTORICO = RAIZ / 'datos' / 'E2-caida.json'


class ArchivoMemoria:
    def __init__(self, archivos=None, nombre=''):
        self.archivos = archivos if archivos is not None else {}
        self.nombre = nombre

    def __truediv__(self, nombre):
        return ArchivoMemoria(self.archivos, nombre)

    def is_file(self):
        return self.nombre in self.archivos

    def open(self, **kwargs):
        return StringIO(self.archivos[self.nombre])


class AnalisisTests(unittest.TestCase):
    def setUp(self):
        self.p = ArchivoMemoria()

    def escribir(self, nombre, muestras):
        self.p.archivos[nombre] = ''.join(json.dumps(r) + '\n' for r in muestras)
        return self.p / nombre

    def test_latencias(self):
        self.assertEqual(latencias([100, 0]), {'n': 2, 'max': 100, 'p50': 50, 'p95': 95, 'p99': 99})
        self.assertIsNone(latencias([]))

    def test_jsonl_sintetico(self):
        """Analiza un NDJSON real: los datos históricos no se versionan por tamaño."""
        muestras = [
            {'type': 'Point', 'metric': 'http_reqs', 'data': {'value': 1, 'tags': {'status': '201'}, 'time': '2026-11-29T00:00:01Z'}},
            {'type': 'Point', 'metric': 'http_reqs', 'data': {'value': 1, 'tags': {'status': '409'}, 'time': '2026-11-29T00:00:02Z'}},
            {'type': 'Point', 'metric': 'http_req_duration', 'data': {'value': 10.0, 'time': '2026-11-29T00:00:01Z'}},
            {'type': 'Point', 'metric': 'http_req_duration', 'data': {'value': 30.0, 'time': '2026-11-29T00:00:02Z'}},
            {'type': 'Metric', 'metric': 'http_req_duration', 'data': {'value': 0}},
        ]
        with tempfile.TemporaryDirectory() as carpeta:
            archivo = Path(carpeta) / 'k6.json'
            archivo.write_text(''.join(json.dumps(m) + '\n' for m in muestras), encoding='utf-8')
            datos, _ = resumen_k6(archivo)
        self.assertEqual(datos['solicitudes'], 2)
        self.assertEqual(datos['estados_http'], {'201': 1, '409': 1})
        self.assertEqual(datos['latencia_http_ms']['n'], 2)
        self.assertEqual(datos['latencia_http_ms']['max'], 30.0)

    @unittest.skipUnless(HISTORICO.is_file(), 'datos históricos fuera del repositorio; se entregan en el ZIP de evidencias')
    def test_historico_e2(self):
        datos, _ = resumen_k6(HISTORICO)
        self.assertEqual(datos['estados_http'], {'201': 601})
        self.assertEqual(datos['latencia_http_ms']['p95'], 110.0359)
        self.assertEqual(datos['latencia_http_ms']['max'], 2116.0552)

    def test_e2_ventana_estricta_y_rto(self):
        self.escribir('eventos.jsonl', [
            {'evento': 'stop_inicio', 'monotonic_s': 10, 'utc': '2026-11-29T00:00:10Z'},
            {'evento': 'stop_fin', 'monotonic_s': 11, 'utc': '2026-11-29T00:00:11Z', 'codigo': 0},
            {'evento': 'recuperar_inicio', 'monotonic_s': 20, 'utc': '2026-11-29T00:00:20Z'},
        ])
        mediciones = [(9, 200), (10, 503), (11, 200), (12, 200), (13, 200), (20, 503)]
        self.escribir('sondeos.jsonl', [{'inicio_monotonic_s': t, 'fin_monotonic_s': t + .1, 'status': s} for t, s in mediciones])
        self.assertEqual(rto(self.p)['rto_s'], 1.1)
        ruta = self.escribir('k6.json', [{'type': 'Point', 'metric': 'checks', 'data': {
            'tags': {'check': 'venta confirmada'}, 'value': val, 'time': f'2026-11-29T00:00:{t}Z',
        }} for t, val in [(10, 0), (11, 1), (15, 1), (19, 0), (20, 0)]])
        disp = disponibilidad_e2(self.p, ruta)
        self.assertEqual(disp['solicitudes_completadas'], 3)
        self.assertAlmostEqual(disp['tasa'], 2 / 3)
        self.assertFalse(disp['cumple_95'])
        self.escribir('sondeos.jsonl', [{'inicio_monotonic_s': t, 'fin_monotonic_s': t + .1, 'status': 200} for t in (10, 11, 12)])
        nulo = rto(self.p)
        self.assertIsNone(nulo['rto_s'])
        self.assertEqual(nulo['tiempo_a_tres_200_s'], 2.1)

    def test_e6_interseccion_no_union(self):
        self.escribir('nginx.log', [{'ruta': '/api/ventas', 'requestId': k} for k in ('id1', 'id2')])
        self.escribir('principal.log', [{'metodo': 'POST', 'ruta': '/api/ventas', 'requestId': k} for k in ('id1', 'id2')])
        self.escribir('secundario.log', [{'metodo': 'POST', 'ruta': '/despachos', 'requestId': k} for k in ('id1',)])
        corr = [(True, {'modo': 'cliente', 'id_respuesta': k}) for k in ('id1', 'id2')]
        modo = trazabilidad(self.p, corr, 2)['desglose_por_modo']['cliente']
        self.assertEqual(modo['interseccion_tres_logs'], 1)
        self.assertEqual(modo['ids_ausentes_o_invalidos'], ['id2'])


if __name__ == '__main__':
    unittest.main()
