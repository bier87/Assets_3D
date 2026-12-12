"""Read back the migrated snapshot through the M3 API before serving the preview."""
import json
from pathlib import Path
import sys
from urllib.parse import quote
from urllib.request import urlopen


def check(port,report):
    def get(path):
        with urlopen('http://127.0.0.1:'+str(int(port))+'/api/'+path,timeout=20) as response:
            return json.load(response)

    if not get('locations/layout-mode')['floorLayout']:
        raise ValueError('Floor layout is disabled')
    for floor in report['floors']:
        fid=floor['id']
        path='floors/'+quote(fid,safe='')+'/'
        size=get(path+'size')
        if [size['width'],size['depth']]!=floor['size']:
            raise ValueError('Floor size mismatch: '+fid)
        spaces={s['id']:s for s in get(path+'spaces')}
        rows={s['placement']['assetId']:s for s in get(path+'assets')}
        for s in report['spaces']:
            if s['floor']!=fid:
                continue
            found=spaces.pop(s['id'])
            if found['code']!=s['code'] or [[p['x'],p['z']] for p in found['points']]!=s['points']:
                raise ValueError('Space mismatch: '+s['code'])
        for asset in report['assets']:
            if asset['floor']!=fid:
                continue
            row=rows.pop(asset['id'])
            pos=row['placement']['position']
            if (row['assetCode']!=asset['code'] or row['locked']!=asset['locked']
                or row.get('parentAssetId')!=asset['parent'] or row.get('modelId')!=asset['model']
                or [pos['x'],pos['y'],pos['z']]!=asset['after'] or pos['rotationY']!=asset['yaw']
                or (row.get('spaceId')!=asset['room'] and asset['room'] not in row['zoneIds'])):
                raise ValueError('Asset or membership mismatch: '+asset['code'])
        if rows or spaces:
            raise ValueError('Unexpected target rows: '+fid)
    print('PASS M6 API readback')


if __name__=='__main__':
    check(sys.argv[1],json.loads(Path(sys.argv[2]).read_text()))
