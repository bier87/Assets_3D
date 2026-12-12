"""Only run via M3_TEST=1 bash scripts/check_m2_postgres.sh on a disposable V1 restore."""
import sys
from uuid import uuid4
import test_assets as api


def main(port):
    if not port.isdigit() or int(port) == 8086:
        raise ValueError("Expected the temporary Docker port")
    api.BASE = 'http://127.0.0.1:' + port + '/api'
    call = api.call
    assert call('GET','/locations/layout-mode')['floorLayout'] is True
    code = uuid4().hex[:12]

    def location(kind, suffix, parent=None):
        body = dict(code=code+suffix, name='M3', parentId=parent)
        return call('POST', '/locations/'+kind, body, 201)['id']

    building = location('building','B')
    a,b = [location('floor',suffix,building) for suffix in ('1','2')]
    floor = '/floors/'+a
    for fid in (a,b):
        call('PUT','/floors/'+fid+'/size',dict(width=20,depth=10))
    call('PUT',floor+'/size',dict(width=30,depth=20),409)
    shape = dict(code='101',name='Office',layer='PHYSICAL',type='ROOM',
                 points=[dict(x=x,z=z) for x,z in [(-2,-2),(2,-2),(2,2),(-2,2)]])
    spaces = floor+'/spaces'
    created = call('POST',spaces,shape,201)
    assert created['showWall'] is False and created['locked'] is False
    room = created['id']
    call('POST',spaces,dict(shape,code='102'),409)
    zone = call('POST',spaces,dict(shape,code='Z',layer='LOGICAL',type='ZONE'),201)['id']
    edited = call('PUT','/spaces/'+room,dict(shape,version=0,name='new',showWall=True,locked=False))
    assert edited['showWall'] is True and edited['locked'] is False
    call('PUT','/spaces/'+room,dict(shape,version=0),409)
    call('PUT',floor+'/size',dict(width=1,depth=1,previousWidth=20,previousDepth=10),400)
    ids = [call('POST','/assets',dict(assetCode=code+x,assetName='test'),201)['assetId'] for x in 'AB']
    parent,child = ['/assets/'+str(i) for i in ids]
    call('PUT',child+'/parent',dict(parentAssetId=ids[0]))
    members = call('GET',parent+'/placement-group')
    assert [member['assetId'] for member in members] == ids
    call('GET',child+'/placement-group',expected=409)
    pos = dict(floorId=a,x=0,y=0,z=0,rotationX=0,rotationY=0,rotationZ=0)
    call('PUT',parent+'/position',pos,409)
    call('PUT',parent+'/placement',dict(version=-1,position=pos),409)
    call('PUT',parent+'/placement',dict(version=-1,position=dict(pos,x=11)),400)

    def batch(version,target,status=200):
        changes = [dict(assetId=i,change=dict(version=version,position=target,remove=target is None)) for i in ids]
        return call('PUT','/placements/batch',dict(updates=changes),status)

    batch(-1,pos)
    assert call('GET','/assets/available?q='+code)['total']==0
    rows = call('GET',floor+'/assets')
    assert len(rows)==2 and all(r['spaceId']==room and r['zoneIds']==[zone] for r in rows)
    call('DELETE','/spaces/'+room+'?version=1',expected=204)
    assert len(call('GET',floor+'/assets'))==2
    call('PUT',child+'/lock',dict(locked=True))
    batch(0,dict(pos,floorId=b),423)
    assert len(call('GET',parent+'/movements'))==1
    call('PUT',child+'/lock',dict(locked=False))
    batch(0,dict(pos,floorId=b))
    batch(0,pos,409)
    call('PUT','/placements/batch',dict(updates=[dict(assetId=i,change=dict(version=1)) for i in ids]),400)
    batch(1,None)
    members = call('GET',parent+'/placement-group')
    assert len(members)==2 and members[0]['x']==0
    history = call('GET',parent+'/movements')
    assert [m['type'] for m in history]==['REMOVE','MOVE','PLACE']
    assert history[1]['from']['floorId']==a and history[1]['to']['floorId']==b
    call('DELETE',child+'/parent')
    placed = call('PUT',parent+'/placement',dict(version=-1,position=pos))
    assert placed['version']>1
    call('DELETE',parent+'/placement?version=0',expected=409)
    call('DELETE',parent+'/placement?version='+str(placed['version']),expected=204)
    print('PASS M3 floor layout API')
    import test_m5
    test_m5.main()


if __name__ == '__main__':
    main(sys.argv[1])
