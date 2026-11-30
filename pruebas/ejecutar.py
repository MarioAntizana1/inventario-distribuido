"""Ejecuta una prueba en Compose local desechable y conserva su evidencia (Python 3.9+)."""
import argparse
import csv
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, build_opener
from uuid import uuid4

from analizar import analizar

PRUEBAS = Path(__file__).resolve().parent
RAIZ = PRUEBAS.parent
SCRIPTS = {'E1': 'normal', 'E2': 'caida', 'E3': 'dependencia', 'E4': 'escala', 'E5': 'concurrencia', 'E6': 'trazabilidad'}
PRINCIPALES = [f'principal{i}' for i in (1, 2, 3)]


def utc():
    return datetime.now(timezone.utc).isoformat()


def guardar(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def instante():
    return {'utc': utc(), 'monotonic_s': time.monotonic()}


def evento(path, nombre, **datos):
    with path.open('a', encoding='utf-8') as stream:
        stream.write(json.dumps({'evento': nombre, **instante(), **datos}) + '\n')


def consultar(url, timeout=1.5):
    # Ignorar proxies del entorno: la prueba solo debe llegar a un puerto de loopback.
    try:
        with build_opener(ProxyHandler({})).open(url, timeout=timeout) as r:
            return r.status, r.read().decode('utf-8', errors='replace')
    except HTTPError as exc:
        return exc.code, str(exc)
    except (URLError, TimeoutError, OSError) as exc:
        return None, str(exc)


def sondear(api, parar, archivo):
    with archivo.open('w', encoding='utf-8', buffering=1) as stream:
        while not parar.is_set():
            ini = instante()
            status, detalle = consultar(f'{api}/listo')
            fin = instante()
            stream.write(json.dumps({'inicio_utc': ini['utc'], 'fin_utc': fin['utc'],
                                     'inicio_monotonic_s': ini['monotonic_s'], 'fin_monotonic_s': fin['monotonic_s'],
                                     'status': status, 'detalle': detalle}) + '\n')
            parar.wait(max(0, .3 - (fin['monotonic_s'] - ini['monotonic_s'])))


class Compose:
    def __init__(self, args, extra):
        self.args = args
        self.env = {k: v for k, v in os.environ.items() if not k.startswith('COMPOSE_')}
        self.env.update(BIND_HOST='127.0.0.1', HTTP_PORT=str(args.puerto), LOG_LEVEL='info',
                        TIMEOUT_SECUNDARIO_MS='2000', SECUNDARIO_URL='http://secundario:3001')
        self.base = ['docker', 'compose', '-p', args.proyecto, '-f', str(RAIZ / 'docker-compose.yml'), '-f', str(extra)]

    def run(self, *args, **kwargs):
        return subprocess.run(self.base + list(args), cwd=RAIZ, env=self.env, **kwargs)

    def validar(self):
        host = self.env.get('DOCKER_HOST') if not self.env.get('DOCKER_CONTEXT') else None
        if not host:
            host = subprocess.check_output(['docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
                                           cwd=RAIZ, env=self.env, text=True, timeout=15).strip()
        if not (host.startswith('unix:///') or host.startswith('npipe:////./pipe/')):
            raise ValueError('Se requiere Docker local por socket Unix o named pipe local; no se admiten motores remotos.')
        cfg = json.loads(self.run('config', '--format', 'json', stdout=subprocess.PIPE, check=True, timeout=30).stdout)
        servicios = cfg['services']
        puertos = [(name, port) for name, c in servicios.items() for port in c.get('ports', [])]
        if len(puertos) != 1:
            raise ValueError('El proyecto aislado debe publicar exactamente un puerto.')
        name, port = puertos[0]
        if name != 'nginx' or port.get('host_ip') != '127.0.0.1' or str(port.get('published')) != str(self.args.puerto):
            raise ValueError('El único puerto debe ser Nginx en 127.0.0.1:puerto del laboratorio.')
        if any(c.get('container_name') or c.get('network_mode') for c in servicios.values()):
            raise ValueError('Se rechazan nombres de contenedor o modos de red que evitan el aislamiento de Compose.')
        vol = cfg['volumes']['pgdata']
        if vol.get('name') != f'{self.args.proyecto}_pgdata' or vol.get('external') or vol.get('driver_opts'):
            raise ValueError('pgdata no es un volumen privado del proyecto de pruebas.')
        mounts = [m for m in servicios['bd']['volumes'] if m.get('target') == '/var/lib/postgresql/data']
        if len(mounts) != 1 or mounts[0].get('source') != 'pgdata' or mounts[0].get('type') != 'volume':
            raise ValueError('La base no monta exclusivamente pgdata en el directorio de datos esperado.')

    def guardar_cmd(self, path, *args):
        with path.open('wb') as stream:
            return self.run(*args, stdout=stream, stderr=subprocess.STDOUT, timeout=60).returncode

    def sql(self, archivo, destino):
        with archivo.open('rb') as fuente, destino.open('wb') as salida:
            self.run('exec', '-T', 'bd', 'sh', '-c', 'exec psql -X -q -v ON_ERROR_STOP=1 '
                     '-U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -', stdin=fuente, stdout=salida, check=True, timeout=60)


def listo(api, limite=45):
    fin = time.monotonic() + limite
    while time.monotonic() < fin:
        if consultar(f'{api}/listo')[0] == 200:
            return
        time.sleep(.5)
    raise RuntimeError('El balanceador no devolvió 200 en /listo. Verifica los logs locales.')


def metricas(carpeta, api, momento, instancias):
    for i in range(1, instancias + 1):
        status, text = consultar(f'{api}/metricas/{i}')
        (carpeta / f'metricas-{momento}-{i}.prom').write_text(f'# HTTP {status}\n{text}', encoding='utf-8')


def e2_durante(c, proceso, carpeta):
    consola, eventos = carpeta / 'k6-consola.log', carpeta / 'eventos.jsonl'
    limite = time.monotonic() + 20
    while time.monotonic() < limite and proceso.poll() is None:
        if 'E2_CARGA_LISTA' in consola.read_text(encoding='utf-8', errors='replace'):
            break
        time.sleep(.1)
    else:
        raise RuntimeError('k6 no emitió E2_CARGA_LISTA; no se detuvo ningún servicio.')
    evento(eventos, 'marca_k6_observada')
    time.sleep(15)
    if proceso.poll() is not None:
        raise RuntimeError('k6 terminó antes de inyectar el fallo; no se detuvo ningún servicio.')
    evento(eventos, 'stop_inicio', servicio='principal1')
    codigo = c.guardar_cmd(carpeta / 'docker-stop.log', 'stop', 'principal1')
    evento(eventos, 'stop_fin', servicio='principal1', codigo=codigo)
    if codigo:
        raise RuntimeError('Compose no confirmó el stop de principal1.')
    c.guardar_cmd(carpeta / 'ps-durante.json', 'ps', '-a', '--format', 'json')


def medir(args, k6, c, api, carpeta, corrida):
    escenario = args.escenario
    script = f'pruebas/{escenario}_{SCRIPTS[escenario]}.js'
    comando = [k6, 'run', '--no-color', '-e', f'API={api}', '-e', f'RUN_ID={corrida}',
               '-e', f'VUS={args.vus}', '-e', f'E3_VARIANTE={args.variante}',
               '--out', f'json={carpeta / "k6.json"}', '--summary-export', str(carpeta / 'k6-resumen.json'), script]
    info = {'escenario': escenario, 'variante': args.variante if escenario == 'E3' else None,
            'vus': args.vus if escenario == 'E4' else None, 'instancias': args.instancias,
            'proyecto': args.proyecto, 'inicio_utc': utc(), 'api': api, 'comando_k6': comando}
    guardar(carpeta / 'metadatos.json', info)
    parar = threading.Event()
    hilo = threading.Thread(target=sondear, args=(api, parar, carpeta / 'sondeos.jsonl'), daemon=True)
    if escenario == 'E2':
        hilo.start()
    intentar_recuperar = escenario == 'E2'
    try:
        with (carpeta / 'k6-consola.log').open('ab') as stream:
            proceso = subprocess.Popen(comando, cwd=RAIZ, stdout=stream, stderr=subprocess.STDOUT)
            try:
                if escenario == 'E2':
                    e2_durante(c, proceso, carpeta)
                info['salida_k6'] = proceso.wait(timeout=180)
            finally:
                if proceso.poll() is None:
                    proceso.terminate()
                    try:
                        proceso.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        proceso.kill()
                        proceso.wait()
    finally:
        info['fin_utc'] = utc()
        guardar(carpeta / 'metadatos.json', info)
        if intentar_recuperar:
            evento(carpeta / 'eventos.jsonl', 'recuperar_inicio', servicio='principal1')
            try:
                codigo = c.guardar_cmd(carpeta / 'docker-start.log', 'start', 'principal1')
                evento(carpeta / 'eventos.jsonl', 'recuperar_fin', servicio='principal1', codigo=codigo)
            finally:
                parar.set()
                hilo.join(timeout=5)
    return info


def reconciliacion(c, carpeta, inicio):
    """Sondea stock/outbox tras recuperar la dependencia, sin incluirlo en la carga E3."""
    destino = carpeta / 'reconciliado.csv'
    with (carpeta / 'reconciliacion.jsonl').open('w', encoding='utf-8', buffering=1) as stream:
        while True:
            c.sql(PRUEBAS / 'estado.sql', destino)
            with destino.open(encoding='utf-8', newline='') as snap:
                producto = next((r for r in csv.DictReader(snap) if r['producto_id'] == '4'), None)
            if producto is None:
                raise RuntimeError('El snapshot no contiene el producto de E3.')
            medidas = {k: int(producto[k]) for k in ('ventas', 'confirmadas', 'pendientes', 'en_cola', 'despachos')}
            desde = round(time.monotonic() - inicio, 3)
            stream.write(json.dumps({'utc': utc(), 'segundos_desde_iniciar_recuperacion': desde, **medidas}) + '\n')
            if (medidas['pendientes'] == medidas['en_cola'] == 0 or desde >= 90):
                break
            time.sleep(1)


def correr(args, k6, carpeta, corrida):
    escenario = args.escenario
    activos = PRINCIPALES[:args.instancias]
    config = (RAIZ / 'nginx' / 'nginx.conf').read_text(encoding='utf-8-sig')
    encontrados = re.findall(r'^\s*server (principal[123]):3000\b', config, flags=re.M)
    if encontrados != PRINCIPALES:
        raise ValueError('No se reconocen los tres upstreams del proyecto en nginx.conf.')
    config = re.sub(r'^[ \t]*server (principal[123]):3000[^\n]*\n',
                    lambda match: match[0] if match[1] in activos else '', config, flags=re.M)
    (carpeta / 'nginx.conf').write_text(config, encoding='utf-8')
    extra = carpeta / 'compose.override.json'
    delay = 3000 if escenario == 'E3' and args.variante == 'lenta' else 0
    override = {'services': {
        'nginx': {'volumes': [{'type': 'bind', 'source': carpeta.joinpath('nginx.conf').as_posix(),
                              'target': '/etc/nginx/templates/nginx.conf.template', 'read_only': True}]},
        'secundario': {'environment': {'DESPACHO_RETRASO_MS': str(delay)}},
    }}
    guardar(extra, override)
    c = Compose(args, extra)
    c.validar()
    api = f'http://127.0.0.1:{args.puerto}'
    c.run('up', '-d', '--wait', '--wait-timeout', '90', 'bd', check=True, timeout=120)
    existentes = c.run('ps', '-a', '--services', stdout=subprocess.PIPE, check=True, timeout=30).stdout.decode().splitlines()
    detener = [name for name in ('nginx', 'secundario', *PRINCIPALES) if name in existentes]
    if detener:
        c.run('stop', *detener, check=True, timeout=90)
    # El reconciliador anterior debe estar parado antes de reutilizar los IDs de ventas.
    c.sql(PRUEBAS / 'fixture.sql', carpeta / 'fixture.log')
    build = [] if args.sin_build else ['--build']
    c.run('up', '-d', *build, '--wait', '--wait-timeout', '90', 'secundario', *activos,
          check=True, timeout=900)
    c.run('up', '-d', '--no-deps', '--force-recreate', 'nginx', check=True, timeout=90)
    listo(api)
    c.sql(PRUEBAS / 'estado.sql', carpeta / 'antes.csv')
    metricas(carpeta, api, 'antes', args.instancias)
    apagado = False
    try:
        if escenario == 'E3' and args.variante == 'caida':
            apagado = True
            event_file = carpeta / 'eventos.jsonl'
            evento(event_file, 'stop_inicio', servicio='secundario')
            code = c.guardar_cmd(carpeta / 'docker-stop.log', 'stop', 'secundario')
            evento(event_file, 'stop_fin', servicio='secundario', codigo=code)
            if code:
                raise RuntimeError('No se pudo detener el secundario para E3.')
        c.guardar_cmd(carpeta / 'ps-antes.json', 'ps', '-a', '--format', 'json')
        desde = utc()
        try:
            info = medir(args, k6, c, api, carpeta, corrida)
        finally:
            for archivo, servicios in [('nginx', ['nginx']), ('principal', activos), ('secundario', ['secundario'])]:
                c.guardar_cmd(carpeta / f'{archivo}.log', 'logs', '--no-color', '--timestamps', '--since', desde, *servicios)
            c.guardar_cmd(carpeta / 'ps-despues.json', 'ps', '-a', '--format', 'json')
            c.sql(PRUEBAS / 'estado.sql', carpeta / 'despues.csv')
            metricas(carpeta, api, 'despues', args.instancias)
    finally:
        if escenario == 'E3' and (apagado or delay):
            inicio_recuperacion = time.monotonic()
            evento(carpeta / 'eventos.jsonl', 'recuperar_inicio', servicio='secundario')
            if apagado:
                codigo = c.guardar_cmd(carpeta / 'docker-start.log', 'start', 'secundario')
            else:
                # Quitar el retardo sin reiniciar otros componentes.
                override['services']['secundario']['environment']['DESPACHO_RETRASO_MS'] = '0'
                restaurar = carpeta / 'compose.restaurar.json'
                guardar(restaurar, override)
                codigo = Compose(args, restaurar).guardar_cmd(carpeta / 'docker-start.log', 'up', '-d', '--no-deps',
                                                              '--force-recreate', 'secundario')
            evento(carpeta / 'eventos.jsonl', 'recuperar_fin', servicio='secundario', codigo=codigo)
            if codigo:
                raise RuntimeError('No se pudo restaurar el secundario de laboratorio.')
    if escenario == 'E3':
        reconciliacion(c, carpeta, inicio_recuperacion)
    resultados = analizar(carpeta)
    guardar(carpeta / 'resultado.json', resultados)
    if escenario == 'E5' and resultados.get('invariantes_e5', {}).get('cumple') is not True:
        return 1
    if escenario == 'E6' and resultados.get('trazabilidad_e6', {}).get('cumple_95_cada_modo') is not True:
        return 1
    if escenario == 'E2' and resultados.get('rto', {}).get('cumple_15_s') is False:
        return 1
    return info['salida_k6']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('escenario', choices=SCRIPTS)
    parser.add_argument('--proyecto', default='inventario-auditoria')
    parser.add_argument('--puerto', default=19080, type=int)
    parser.add_argument('--sin-build', action='store_true', help='reutilizar las imágenes existentes')
    parser.add_argument('--repeticiones', default=1, type=int, choices=range(1, 11), metavar='1..10')
    parser.add_argument('--variante', default='caida', choices=['caida', 'lenta'])
    parser.add_argument('--instancias', default=3, type=int, choices=[1, 2, 3])
    parser.add_argument('--vus', default=50, type=int, choices=[20, 50, 150])
    args = parser.parse_args()
    if not re.fullmatch(r'inventario-auditoria(?:-[a-z0-9-]{1,24})?', args.proyecto):
        parser.error('--proyecto debe ser inventario-auditoria o inventario-auditoria-<sufijo>')
    if not 19080 <= args.puerto <= 65535:
        parser.error('--puerto debe estar entre 19080 y 65535')
    if args.instancias != 3 and args.escenario != 'E4':
        parser.error('solo E4 permite variar instancias')
    if args.variante != 'caida' and args.escenario != 'E3':
        parser.error('solo E3 permite la variante lenta')
    if args.vus != 50 and args.escenario != 'E4':
        parser.error('solo E4 permite variar VUs')
    k6 = shutil.which('k6')
    if not k6 or not shutil.which('docker'):
        parser.error('se necesitan k6 y Docker Compose local en PATH')
    raiz_evidencias = RAIZ / 'evidencias' / 'corridas'
    raiz_evidencias.mkdir(parents=True, exist_ok=True)
    estados = []
    for _ in range(args.repeticiones):
        corrida = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid4().hex[:8]
        carpeta = raiz_evidencias / f'{args.escenario}-{corrida}'
        carpeta.mkdir()
        print(f'Artefactos: {carpeta}', flush=True)
        estados.append(correr(args, k6, carpeta, corrida))
    return next((s for s in estados if s), 0)


if __name__ == '__main__':
    raise SystemExit(main())
