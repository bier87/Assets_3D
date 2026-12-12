"""Only invoked on an isolated M7 preview after verifying its Docker port."""
import json
import hashlib
import statistics
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import Request,urlopen
from uuid import uuid4


def request(port,path,body=None):
    req=Request(f'http://127.0.0.1:{port}/api/'+path,method='PUT' if body is not None else 'GET',
                data=json.dumps(body).encode() if body is not None else None,
                headers={'Content-Type':'application/json'})
    with urlopen(req,timeout=60) as r:
        return json.load(r)


def check_models(port,models):
    files={hashlib.sha256(f.read_bytes()).hexdigest() for f in models.glob('*.glb')}
    checked=0
    for model in request(port,'catalog')['models']:
        if not model.get('fileName'):
            continue
        with urlopen(f"http://127.0.0.1:{port}/api/catalog/models/{model['id']}/glb",timeout=30) as r:
            data=r.read()
        if data[:4]!=b'glTF' or len(data)!=model['fileBytes'] or hashlib.sha256(data).hexdigest() not in files:
            raise ValueError('GLB verification failed: '+model['id'])
        checked+=1
    print('PASS GLB API + file size + SHA-256:',checked)


def benchmark(pg,port,out):
    def sql(statement):
        subprocess.run(['docker','exec','-i',pg,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres'],
                       input=statement,text=True,check=True)
    label=subprocess.check_output(['docker','inspect','-f','{{index .Config.Labels "assets3d.m7"}}',pg],text=True).strip()
    binding=subprocess.check_output(['docker','port',pg,'8080/tcp'],text=True).strip()
    if label!='temporary' or binding!='127.0.0.1:'+str(port):
        raise ValueError('Only use disposable M7 Docker containers')
    token=uuid4().hex[:12]
    building='m7-'+token
    sql(f"INSERT INTO building(building_id,location_code,location_name) VALUES ('{building}','{building}','M7 · Performance');")
    report=[]
    for n in [50,100,300,500,1000]:
        floor=building+'-'+str(n)
        sql(f"""
        BEGIN;
        INSERT INTO building_floor(building_floor_id,building_id,location_code,location_name,floor_number,
            plan_width,plan_depth,floor_height,elevation,position_x,position_z,rotation_y)
        VALUES ('{floor}','{building}','N{n}','M7 · {n}',{n},50,32,3,{n},0,0,0);
        WITH fresh AS (
          INSERT INTO asset(asset_id,asset_code,asset_name,created_at)
          SELECT nextval('asset_seq'),'{floor}-'||i,'M7 sample '||i,CURRENT_TIMESTAMP FROM generate_series(1,{n}) i
          RETURNING asset_id
        ), numbered AS (SELECT asset_id,row_number() OVER (ORDER BY asset_id)-1 AS idx FROM fresh)
        INSERT INTO asset_placement(asset_id,building_floor_id,position_x,position_z)
          SELECT asset_id,'{floor}',(idx%40)-20,(idx/40)-12 FROM numbered;
        COMMIT;
        """)
        path='floors/'+floor+'/assets'
        rows=request(port,path)
        if len(rows)!=n:
            raise ValueError('Wrong count')
        loads,saves=[],[]
        for i in range(5):
            t=time.perf_counter()
            rows=request(port,path)
            loads.append((time.perf_counter()-t)*1000)
            p=rows[0]['placement']
            if p['version']!=i:
                raise ValueError('Stale read after write')
            change=dict(assetId=p['assetId'],change=dict(version=i,position=dict(p['position'],x=-20.1 if i%2==0 else -20)))
            t=time.perf_counter()
            saved=request(port,'placements/batch',dict(updates=[change]))
            saves.append((time.perf_counter()-t)*1000)
            if saved[0]['version']!=i+1:
                raise ValueError('Version mismatch')
        report.append(dict(count=n,floor=floor,loadMs=round(statistics.median(loads),2),
                           saveOneMs=round(statistics.median(saves),2)))
        print('PASS API',report[-1],flush=True)
    out.write_text(json.dumps(report,indent=2))


def verify(port,out):
    for item in json.loads(out.read_text()):
        rows=request(port,'floors/'+item['floor']+'/assets')
        if len(rows)!=item['count'] or rows[0]['placement']['version']!=5 or rows[0]['placement']['position']['x']!=-20.1:
            raise ValueError('Data mismatch after restart')
    print('PASS M7 persistence after PostgreSQL restart and backend recreation')


if __name__=='__main__':
    mode,pg,port,folder=sys.argv[1:]
    port=int(port)
    if mode=='models':
        check_models(port,Path(folder))
    elif mode=='measure':
        benchmark(pg,port,Path(folder)/'api.json')
    elif mode=='verify':
        verify(port,Path(folder)/'api.json')
    else:
        raise ValueError(mode)
