"""M6: validate the V1 layout, stage floor-local rows, verify and commit only on request."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ('building','building_floor','room','asset','model_3d')
TARGET = ('floor_space','space_point','asset_placement','asset_movement')
KEYS = dict(building='building_id',building_floor='building_floor_id',room='room_id',
            asset='asset_id',model_3d='entry_id')
SLAB_SHA = '59547efda70ed136b25185a0cafa37ef91daf8d77119e055bd5a9ab84f9b4eb4'


def slab_size(model, directory):
    """Only infer from the inspected, centred slab, never from the entire building envelope."""
    if not model or not model['file_key']:
        return None
    path = directory / Path(model['file_key']).name
    if not path.is_file() or path.stat().st_size != 286524:
        return None
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SLAB_SHA:
        return None
    gltf = json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
    mesh = next(n['mesh'] for n in gltf['nodes'] if n.get('name')=='Floor_Slab_1000sqm')
    bounds = gltf['accessors'][gltf['meshes'][mesh]['primitives'][0]['attributes']['POSITION']]
    return [round((bounds['max'][axis]-bounds['min'][axis])*model['model_scale'],3) for axis in (0,2)]


def rotate(x,z,angle):
    a = math.radians(angle)
    return x*math.cos(a)+z*math.sin(a), z*math.cos(a)-x*math.sin(a)


def project(room,x,z):
    dx,dz = rotate(x,z,room['rotation_y'])
    return round(room['position_x']+dx,5),round(room['position_z']+dz,5)


def inside(point,size):
    return all(abs(n)<=limit/2+1e-8 for n,limit in zip(point,size))


def overlaps(a,b):
    for points in (a,b):
        for p,q in zip(points,points[1:]+points[:1]):
            def axis(v):
                return v[0]*(q[1]-p[1])-v[1]*(q[0]-p[0])
            if max(map(axis,a))<=min(map(axis,b))+1e-10 or max(map(axis,b))<=min(map(axis,a))+1e-10:
                return False
    return True


def plan(data,models,sizes):
    report = dict(errors=[],warnings=[],floors=[],spaces=[],assets=[],unplaced=[],max_inverse_error=0)
    error = report['errors'].append
    expected = {k:[] for k in TARGET}
    catalog = {m['entry_id']:m for m in data['model_3d']}
    referenced={r['model_id'] for table in ('building','building_floor','room','asset') for r in data[table] if r.get('model_id')}
    for mid in referenced:
        model=catalog.get(mid)
        if not model:
            error(f'Missing model {mid}')
        elif model.get('file_key'):
            path=models/Path(model['file_key']).name
            if not path.is_file() or (model.get('file_bytes') and model['file_bytes']!=path.stat().st_size):
                error(f'Missing or incomplete model file {mid}')
    limits,rooms,shapes = {},{},{}
    for f in data['building_floor']:
        fid = f['building_floor_id']
        size = [f['plan_width'],f['plan_depth']]
        origin = 'database'
        if size == [None,None]:
            if fid in sizes:
                size,origin = sizes[fid],'specified'
            else:
                size,origin = slab_size(catalog.get(f['model_id']),models),'GLB slab'
        if not isinstance(size,list) or len(size)!=2 or not all(type(x) in (float,int) and 0<x<1e9 and x==round(x,3) for x in size):
            error(f'{fid}: supply width and depth in metres (3 decimals maximum)')
            continue
        if fid in sizes and sizes[fid]!=size:
            error(f'{fid}: specified dimensions conflict with existing size')
        limits[fid] = size
        report['floors'].append(dict(id=fid,code=f['location_code'],size=size,source=origin))
    for fid in set(sizes)-limits.keys():
        error(f'Unknown or invalid floor {fid}')
    for r in data['room']:
        rid,fid = r['room_id'],r['building_floor_id']
        if fid not in limits or any(r[k] is None for k in ('position_x','position_y','position_z','rotation_y','plan_width','plan_depth')):
            error(f'{rid}: missing floor size or room pose')
            continue
        w,d = r['plan_width']/2,r['plan_depth']/2
        if min(w,d)<=0:
            error(f'{rid}: invalid room size')
            continue
        points = [project(r,x,z) for x,z in [(-w,-d),(w,-d),(w,d),(-w,d)]]
        if not all(inside(p,limits[fid]) for p in points):
            error(f'{rid}: corner outside floor')
        kind = r['space_type']
        logical = kind=='ZONE'
        if not logical:
            for other,shape in shapes.setdefault(fid,[]):
                if overlaps(points,shape):
                    error(f'{rid}: overlaps {other}')
            shapes[fid].append((rid,points))
        rooms[rid] = r
        wall = kind in ('ROOM','MEETING','STORAGE','SERVER_ROOM')
        expected['floor_space'].append(dict(space_id=rid,building_floor_id=fid,location_code=r['location_code'],
            location_name=r['location_name'],space_type=kind,space_layer='LOGICAL' if logical else 'PHYSICAL',
            show_wall=int(wall),wall_height=2.4 if wall else None,color_hex='#2466CF' if wall else '#0D9488',
            plan_locked=r['plan_locked'],model_id=r['model_id'],row_version=0))
        for i,(x,z) in enumerate(points):
            expected['space_point'].append(dict(space_id=rid,point_order=i,position_x=x,position_z=z))
        report['spaces'].append(dict(id=rid,code=r['location_code'],floor=fid,points=points,origin=[r['position_x'],r['position_z']],angle=r['rotation_y']))
        if r['position_y']:
            report['warnings'].append(f'{rid}: boundary projected onto floor, asset height includes room offset')
    assets = {a['asset_id']:a for a in data['asset']}
    for key,a in assets.items():
        code,rid = a['asset_code'],a['room_id']
        parent = a['parent_asset_id']
        seen = {key}
        while parent is not None:
            if parent in seen or parent not in assets or assets[parent]['room_id']!=rid:
                error(f'{code}: invalid parent chain at {parent}')
                break
            seen.add(parent)
            parent = assets[parent]['parent_asset_id']
        if rid is None:
            report['unplaced'].append(code)
            continue
        if rid not in rooms or any(a['position_'+k] is None for k in 'xyz'):
            error(f'{code}: missing room or coordinates')
            continue
        r = rooms[rid]
        fid = r['building_floor_id']
        x,y,z = [a['position_'+k] for k in 'xyz']
        if not inside((x,z),(r['plan_width'],r['plan_depth'])):
            error(f'{code}: anchor outside source room')
        X,Z = project(r,x,z)
        Y = round(y+r['position_y'],5)
        if not inside((X,Z),limits[fid]):
            error(f'{code}: anchor outside floor')
        # Three.js YXZ: the room yaw is applied before the local pitch and roll.
        yaw = round((a['rotation_y']+r['rotation_y'])%360,5)%360
        ix,iz = rotate(X-r['position_x'],Z-r['position_z'],-r['rotation_y'])
        delta = max(abs(ix-x),abs(iz-z),abs(Y-r['position_y']-y))
        report['max_inverse_error'] = max(report['max_inverse_error'],delta)
        if delta>1e-5:
            error(f'{code}: failed inverse transform')
        expected['asset_placement'].append(dict(asset_id=key,building_floor_id=fid,position_x=X,position_y=Y,
            position_z=Z,rotation_x=a['rotation_x'],rotation_y=yaw,rotation_z=a['rotation_z'],row_version=0))
        report['assets'].append(dict(id=key,code=code,room=rid,floor=fid,before=[x,y,z],after=[X,Y,Z],
            yaw=yaw,parent=a['parent_asset_id'],locked=bool(a['is_locked']),model=a['model_id']))
    return report,expected


def canonical(rows):
    return {tuple(sorted(row.items())) for row in rows}


def matches(data,expected):
    for table,rows in expected.items():
        if len(rows)!=len(data[table]):
            return False
        if rows:
            columns=list(rows[0])
            actual={tuple(row[k] for k in columns) for row in data[table]}
            if actual!={tuple(row[k] for k in columns) for row in rows}:
                return False
    return True


def migrate(db,models,sizes):
    data = db.read()
    report,expected = plan(data,models,sizes)
    report['before']={t:len(rows) for t,rows in data.items()}
    if report['errors']:
        return report
    existing=any(data[t] for t in TARGET)
    if existing and (not matches(data,expected) or any(f['source']!='database' for f in report['floors'])):
        report['errors'].append('V2 contains different data. No merge or overwrite permitted.')
        return report
    if not existing:
        for f in report['floors']:
            if f['source']!='database':
                db.execute('UPDATE building_floor SET plan_width=?,plan_depth=? WHERE building_floor_id=?',
                           [*f['size'],f['id']])
        for table,rows in expected.items():
            for row in rows:
                db.execute('INSERT INTO '+table+' ('+','.join(row)+') VALUES ('+','.join('?' for _ in row)+')',list(row.values()))
    after = db.read()
    if not matches(after,expected):
        raise RuntimeError('Target mismatch')
    for floor in report['floors']:
        original=next(f for f in data['building_floor'] if f['building_floor_id']==floor['id'])
        original['plan_width'],original['plan_depth']=floor['size']
    for table in SOURCE:
        if canonical(data[table])!=canonical(after[table]):
            raise RuntimeError('Unexpected source changes: '+table)
    report['after']={t:len(rows) for t,rows in after.items()}
    report['result']='already matched' if existing else 'verified'
    return report


class Offline:
    """Replay COPY data into an isolated SQLite database for local transformation checks."""
    def __init__(self,dump):
        tool = shutil.which('pg_restore') or '/opt/homebrew/opt/libpq/bin/pg_restore'
        def restore(option):
            return subprocess.check_output([tool,option,'-f','-',str(dump)],text=True)
        schema,contents=restore('-s'),restore('-a')
        self.conn=sqlite3.connect(':memory:')
        self.conn.row_factory=sqlite3.Row
        self.conn.execute('PRAGMA foreign_keys=ON')
        for table in SOURCE:
            definition=re.search(r'CREATE TABLE public\.'+table+r' \((.*?)\n\);',schema,re.S)[1]
            columns={}
            for line in definition.strip().splitlines():
                key,kind=line.strip().split()[:2]
                if not re.fullmatch('[a-z_0-9]+',key):
                    raise ValueError('Unsupported column')
                columns[key]='NUMERIC' if kind.startswith(('numeric','integer','bigint')) else 'TEXT'
            columns[KEYS[table]]+=' PRIMARY KEY'
            self.conn.execute('CREATE TABLE '+table+' ('+','.join(k+' '+v for k,v in columns.items())+')')
            section=re.search(r'COPY public\.'+table+r' \((.*?)\) FROM stdin;\n(.*?)^\\\.',contents,re.M|re.S)
            if not section or section[1].split(', ')!=list(columns):
                raise ValueError('Unexpected COPY format for '+table)
            for line in section[2].splitlines():
                values=[None if v==r'\N' else re.sub(r'\\(.)',lambda m:dict(n='\n',r='\r',t='\t').get(m[1],m[1]),v)
                        for v in line.split('\t')]
                self.conn.execute('INSERT INTO '+table+' VALUES ('+','.join('?' for _ in values)+')',values)
        xml=ET.parse(ROOT/'backend/src/main/resources/db/changelog/m2.xml')
        for change in xml.findall('{*}changeSet'):
            if change.attrib['id']=='017-floor-size' and 'plan_width' in self.read_columns():
                continue
            self.conn.executescript(change.findtext('{*}sql').replace('${m2AssetId}','BIGINT'))
        self.conn.execute('BEGIN')

    def read_columns(self):
        return [r[1] for r in self.conn.execute('pragma table_info(building_floor)')]

    def execute(self,statement,values):
        self.conn.execute(statement,values)

    def read(self):
        return {t:[{k.lower():row[k] for k in row.keys()} for row in self.conn.execute('SELECT * FROM '+t)] for t in SOURCE+TARGET}

    def finish(self,commit):
        self.conn.rollback()
        self.conn.close()


class Postgres:
    """Single psql session. Losing the connection before COMMIT rolls back all writes."""
    def __init__(self,container):
        if not re.fullmatch('[a-f0-9]{12,64}',container):
            raise ValueError('Expected an explicit container ID')
        self.proc=subprocess.Popen(['docker','exec','-i',container,'sh','-ec',
            'exec psql -XqAt -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-postgres}"'],
            text=True,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
        self.send("BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL standard_conforming_strings=on; "
                  "SET LOCAL search_path=pg_catalog,public; LOCK TABLE "+','.join(SOURCE+TARGET)+" IN SHARE ROW EXCLUSIVE MODE;")

    def send(self,line):
        self.proc.stdin.write(line+'\n')
        self.proc.stdin.flush()

    def execute(self,statement,values):
        def literal(v):
            if v is None:
                return 'NULL'
            if isinstance(v,str):
                return "convert_from(decode('"+v.encode().hex()+"','hex'),'UTF8')"
            if type(v) not in (float,int) or not math.isfinite(v):
                raise ValueError('Invalid numeric value')
            return str(v)
        parts=statement.split('?')
        if len(parts)!=len(values)+1:
            raise ValueError('Invalid statement')
        self.send(parts[0]+''.join(literal(v)+part for v,part in zip(values,parts[1:]))+';')

    def read(self):
        data={}
        for t in SOURCE+TARGET:
            self.send("SELECT coalesce(jsonb_agg(r),'[]'::jsonb) FROM "+t+" r;")
            line=self.proc.stdout.readline()
            if not line:
                raise RuntimeError('PostgreSQL stopped before verification')
            data[t]=json.loads(line)
        return data

    def finish(self,commit):
        if self.proc.poll() is None:
            self.send('COMMIT;' if commit else 'ROLLBACK;')
        self.proc.stdin.close()
        if self.proc.wait()!=0:
            raise RuntimeError('PostgreSQL did not complete; inspect the error above')


def main():
    parser=argparse.ArgumentParser()
    source=parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--dump',type=Path)
    source.add_argument('--container',help='PostgreSQL Docker container ID with M2 schema')
    parser.add_argument('--apply',action='store_true',help='Commit only after all checks pass')
    parser.add_argument('--models',type=Path)
    parser.add_argument('--sizes',type=Path,help='JSON mapping floor ID to [width, depth]')
    parser.add_argument('--report',type=Path)
    args=parser.parse_args()
    if args.apply and not args.container:
        parser.error('Offline verification cannot commit')
    models=args.models or ((args.dump.parent if args.dump else ROOT)/'storage/models')
    sizes=json.loads(args.sizes.read_text()) if args.sizes else {}
    db=Offline(args.dump) if args.dump else Postgres(args.container)
    commit=False
    try:
        report=migrate(db,models,sizes)
        if report['errors']:
            for error in report['errors']:
                print('BLOCKED',error,file=sys.stderr)
        else:
            repeat=migrate(db,models,sizes)
            if repeat['errors'] or repeat['after']!=report['after']:
                raise RuntimeError('Second pass failed')
            report['repeat']=repeat['result']
            commit=args.apply
    finally:
        db.finish(commit)
    report['transaction']='committed' if commit else 'rolled back'
    report['engine']='PostgreSQL' if args.container else 'SQLite rehearsal'
    if args.report:
        args.report.parent.mkdir(exist_ok=True,parents=True)
        from report_m6 import html
        args.report.with_suffix('.html').write_text(html(report),encoding='utf-8')
        args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print(report['engine'],report['transaction'],report.get('after',''))
    if report['errors']:
        return 1
    print('PASS M6',report['result'],'repeat:',report['repeat'],'max inverse error:',report['max_inverse_error'])
    return 0


if __name__=='__main__':
    sys.exit(main())
