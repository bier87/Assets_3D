"""Local cutover only. Keep the original Compose project and its volume intact."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from urllib.request import urlopen
from uuid import uuid4

from check_m6_api import check
from test_m7 import check_models

os.chdir(Path(__file__).resolve().parents[1])
os.umask(0o077)
local = Path('.env.local')
state = Path('backups/m8-active')


def run(*args, capture=False, **kwargs):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE if capture else kwargs.pop('stdout', None),
                          **kwargs).stdout


def compose(env_file, *args, **kwargs):
    return run('docker', 'compose', '--env-file', env_file, '-f', 'compose.yaml',
               '-f', 'compose.local.yaml', *args, **kwargs)


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def validate(env, project, enabled):
    config = json.loads(compose(env, 'config', '--format', 'json', capture=True))
    services = config['services']
    backend = services['backend']['environment']
    pg = services['postgres']['environment']
    require(config['name'] == project and
            config['volumes']['postgres_data']['name'] == project + '_postgres_data' and
            backend['SPRING_PROFILES_ACTIVE'] == 'local' and
            backend['SPRING_DATASOURCE_URL'] == 'jdbc:postgresql://postgres:5432/' + pg['POSTGRES_DB'] and
            backend['SPRING_JPA_HIBERNATE_DDL_AUTO'] == 'validate' and
            backend['FLOOR_LAYOUT_ENABLED'] == str(enabled).lower(), 'Unexpected local Compose config')


def postgres(env, project):
    cid = compose(env, 'ps', '-q', 'postgres', capture=True).decode().strip()
    require(len(cid.split()) == 1, 'Expected one running PostgreSQL container')
    mounts = json.loads(run('docker', 'inspect', '-f', '{{json .Mounts}}', cid, capture=True))
    require(any(m.get('Name') == project + '_postgres_data' and
                m['Destination'] == '/var/lib/postgresql/data' for m in mounts), 'Unexpected volume')
    return cid


def wait_api(port, mode=None):
    path = 'catalog' if mode is None else 'locations/layout-mode'
    for _ in range(90):
        try:
            with urlopen(f'http://127.0.0.1:{port}/api/{path}', timeout=3) as response:
                data = json.load(response)
                if mode is None or data.get('floorLayout') is mode:
                    return
        except (OSError, ValueError):
            pass
        time.sleep(1)
    raise RuntimeError(f'API not ready on {port}')


def switch(env):
    with tempfile.NamedTemporaryFile(dir='.', delete=False) as f:
        f.write(env.read_bytes())
    os.replace(f.name, local)


def rollback(folder):
    old, new = folder/'v1.env', folder/'v2.env'
    require(local.read_bytes() in (old.read_bytes(), new.read_bytes()), 'Local settings changed')
    validate(old, 'assets-3d', False)
    validate(new, (folder/'project').read_text(), True)
    compose(new, 'stop')
    switch(old)
    compose(old, 'start', 'postgres')
    compose(old, 'start', 'backend', 'frontend')
    wait_api(5173)
    state.unlink()
    print('PASS V1 restored. V2 retained in', folder)


def backup(folder, cid):
    with (folder/'db.dump').open('xb') as output:
        run('docker', 'exec', cid, 'sh', '-ec',
            'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"', stdout=output)
    run('tar', '-czf', folder/'storage.tar.gz', 'storage')
    with (folder/'SHA256SUMS').open('xb') as output:
        run('shasum', '-a', '256', 'db.dump', 'storage.tar.gz', cwd=folder, stdout=output)
    run('shasum', '-a', '256', '-c', 'SHA256SUMS', cwd=folder)
    run('tar', '-xzf', 'storage.tar.gz', cwd=folder)
    run('diff', '-qr', 'storage', folder/'storage')


def deploy(folder, old, new, project, cid):
    compose(old, 'stop', 'frontend', 'backend')
    backup(folder, cid)
    compose(old, 'stop', 'postgres')
    compose(new, 'up', '-d', '--wait', 'postgres')
    target = postgres(new, project)
    require(target != cid, 'Refusing to restore into V1')
    with (folder/'db.dump').open('rb') as dump:
        run('docker', 'exec', '-i', target, 'sh', '-ec',
            'pg_restore -e --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"', stdin=dump)
    # Apply Liquibase with floor writes disabled, then stop the API during migration.
    compose(new, 'up', '-d', '--no-build', '--no-deps', 'backend',
            env=dict(os.environ, FLOOR_LAYOUT_ENABLED='false'))
    wait_api(8086, False)
    compose(new, 'stop', 'backend')
    for name, extra in [('dry', []), ('verified', ['--apply'])]:
        report = folder/(name + '.json')
        run('python3', '-B', 'scripts/migrate_m6.py', '--container', target,
            '--models', 'storage/models', '--report', report, *extra)
        data = json.loads(report.read_text())
        require(not data['errors'] and not data['warnings'], 'Review ' + str(report))
    require(data['transaction'] == 'committed', 'Migration not committed')
    compose(new, 'up', '-d', '--no-build', '--no-deps', 'backend')
    wait_api(8086, True)
    check(8086, data)
    check_models(8086, Path('storage/models'))
    require(local.read_bytes() == old.read_bytes(), 'Local settings changed')
    switch(new)
    compose(local, 'up', '-d', '--no-build', '--no-deps', 'frontend')
    wait_api(5173, True)
    check(5173, data)
    print('PASS M8 http://localhost:5173/', project, folder)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['check', 'apply', 'rollback-before-writes'])
    args = parser.parse_args()
    if args.action == 'rollback-before-writes':
        rollback(Path(state.read_text()))
        return
    require(not state.exists(), 'M8 already started. See backups/m8-active')
    validate(local, 'assets-3d', False)
    project = 'assets-3d-v2-' + uuid4().hex[:10]
    Path('backups').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir='backups') as tmp:
        candidate = Path(tmp)/'v2.env'
        candidate.write_bytes(local.read_bytes() +
            f'\nCOMPOSE_PROJECT_NAME={project}\nFLOOR_LAYOUT_ENABLED=true\n'.encode())
        validate(candidate, project, True)
        print('PASS M8 Compose configuration', flush=True)
        cid = postgres(local, 'assets-3d')
        for service in ['frontend', 'backend']:
            require(compose(local, 'ps', '-q', service, capture=True).strip(), service+' must be running')
        if args.action == 'check':
            return
        folder = Path(tempfile.mkdtemp(prefix='m8-', dir='backups'))
        print('M8 backup', folder, flush=True)
        old, new = folder/'v1.env', folder/'v2.env'
        shutil.copyfile(local, old)
        shutil.copyfile(candidate, new)
        (folder/'project').write_text(project)
    compose(new, 'build', 'backend', 'frontend')
    require(local.read_bytes() == old.read_bytes() and not state.exists(), 'Local state changed')
    with state.open('x') as f:
        f.write(str(folder))
    cutover(folder, old, new, project, cid)


def cutover(folder, old, new, project, cid):
    try:
        deploy(folder, old, new, project, cid)
    except BaseException:
        print('M8 interrupted. Attempting V1 recovery.', flush=True)
        rollback(folder)
        raise


if __name__ == '__main__':
    main()
