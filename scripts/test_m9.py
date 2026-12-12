"""M9 local acceptance before user edits. Never place a live test asset."""
import json
from contextlib import ExitStack
from pathlib import Path
from uuid import uuid4

import test_assets as api
from check_m6_api import check
from test_m7 import check_models

call = api.call
root = Path(__file__).resolve().parents[1]


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def snapshot(report):
    check(5173, report)
    rows = call('GET', '/assets')
    require(rows['total'] == len(rows['items']) == report['after']['asset'], 'Unexpected inventory')
    return (rows, call('GET', '/locations'),
            [call('GET', '/floors/' + f['id'] + '/' + key)
             for f in report['floors'] for key in ('assets', 'spaces')])


def live():
    folder = root / (root/'backups/m8-active').read_text().strip()
    require((folder/'v2.env').read_bytes() == (root/'.env.local').read_bytes(), 'Expected M8 V2')
    report = json.loads((folder/'verified.json').read_text())
    api.BASE = 'http://127.0.0.1:5173/api'
    before = snapshot(report)
    check_models(5173, root/'storage/models')
    code = 'M9-' + uuid4().hex[:12]
    print('Temporary code', code, flush=True)
    with ExitStack() as cleanup:
        asset = dict(assetCode=code, assetName='ทดสอบ M9')
        path = '/assets/' + str(call('POST', '/assets', asset, 201)['assetId'])
        cleanup.callback(call, 'DELETE', path, expected=204)
        asset['assetName'] += ' แก้ไข'
        call('PUT', path, asset)
        require(call('GET', path)['assetName'] == asset['assetName'], 'Rename failed')
        parent = None
        for kind in ('building', 'floor'):
            url = '/locations/' + kind
            parent = call('POST', url, dict(code=code, name='M9', parentId=parent), 201)['id']
            cleanup.callback(call, 'DELETE', url+'/'+parent, expected=204)
        floor = '/floors/' + parent
        call('PUT', floor+'/size', dict(width=20, depth=10))
        spaces = floor+'/spaces'
        for layer, kind, suffix in [('PHYSICAL','ROOM','R'), ('LOGICAL','ZONE','Z')]:
            shape = dict(code=code+suffix, name='M9', layer=layer, type=kind,
                         points=[dict(x=x,z=z) for x,z in [(-2,-2),(2,-2),(2,2),(-2,2)]])
            sid = call('POST', spaces, shape, 201)['id']
            def remove(key=sid):
                row = next(s for s in call('GET', spaces) if s['id'] == key)
                call('DELETE', '/spaces/'+key+'?version='+str(row['version']), expected=204)
            cleanup.callback(remove)
            shape.update(name='ย้าย M9', version=0)
            for point in shape['points']:
                point['x'] += 3
            call('PUT', '/spaces/'+sid, shape)
            call('PUT', '/spaces/'+sid, shape, 409)
            saved = next(s for s in call('GET', spaces) if s['id'] == sid)
            require(saved['points'] == shape['points'] and saved['name'] == shape['name'], 'Space mismatch')
    require(snapshot(report) == before, 'Live data changed')
    print('PASS M9 live readback and cleanup')


if __name__ == '__main__':
    live()
