"""Exercise M5 only against the temporary preview created by check_m2_postgres.sh."""
from uuid import uuid4
import test_assets as api


def main():
    call=api.call
    code='M5-'+uuid4().hex[:8]
    def location(kind,parent=None):
        return call('POST','/locations/'+kind,dict(code=code,name='ทดลอง M5',parentId=parent),201)['id']
    floor=location('floor',location('building'))
    root='/floors/'+floor
    call('PUT',root+'/size',dict(width=24,depth=14))
    points=[dict(x=x,z=z) for x,z in [(-7,-3),(-2,-3),(-2,2),(-7,2)]]
    shape=dict(code='R101',name='ห้องหัวหน้า',layer='PHYSICAL',type='ROOM',color='#2466CF',
               showWall=True,wallHeight=2.5,points=points)
    room=call('POST',root+'/spaces',shape,201)['id']
    url='/spaces/'+room
    call('PUT',url+'/lock?version=0&locked=true',expected=204)
    call('PUT',url,dict(shape,version=1),423)
    call('PUT',url+'/lock?version=1&locked=false',expected=204)
    asset=call('POST','/assets',dict(assetCode=code,assetName='โต๊ะทดลอง M5'),201)['assetId']
    path='/assets/'+str(asset)
    pose=dict(floorId=floor,x=-4,y=0,z=0,rotationX=0,rotationY=30,rotationZ=0)
    call('PUT',path+'/placement',dict(version=-1,position=pose))
    target=dict(shape,version=2,points=[dict(x=p['x']+8,z=p['z']) for p in points])
    move=dict(floorId=floor,space=target,versions={str(asset):0})
    call('POST',url+'/move',dict(move,versions={str(asset):1}),409)
    larger=[dict(x=p['x']+1 if p['x']==6 else p['x'],z=p['z']) for p in target['points']]
    call('POST',url+'/move',dict(move,space=dict(target,points=larger)),400)
    call('PUT',path+'/lock',dict(locked=True))
    call('POST',url+'/move',move,423)
    current=call('GET',root+'/spaces')[0]
    assert current['version']==2 and current['points']==points
    assert len(call('GET',path+'/movements'))==1
    call('PUT',path+'/lock',dict(locked=False))
    assert call('POST',url+'/move',move)['version']==3
    row=call('GET',root+'/assets')[0]
    assert row['spaceId']==room and row['placement']['position']==dict(pose,x=4)
    assert len(call('GET',path+'/movements'))==2
    call('PUT',url,dict(shape,version=3))
    row=call('GET',root+'/assets')[0]
    assert row.get('spaceId') is None and row['placement']['position']['x']==4
    call('POST',root+'/spaces',dict(target,code='Z01',name='ทีม IT',layer='LOGICAL',type='ZONE',
                                   showWall=False,color='#0D9488'),201)
    print('PASS M5 lock, stale version, atomic room move, rollback and boundary-only move')
