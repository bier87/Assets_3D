"""Exercise only temporary records on the local development backend."""
from test_assets import call, uuid
from contextlib import ExitStack
import test_assets

def main():
    test_assets.BASE = 'http://127.0.0.1:8086/api/locations'
    code = 'TEST-' + uuid.uuid4().hex[:16]
    parent = None
    with ExitStack() as cleanup:
        for level in ('building', 'floor', 'room'):
            payload = dict(code=code, name='ทดสอบพื้นที่', parentId=parent)
            path = '/' + level
            key = call('POST', path, payload, 201)['id']
            item = path + '/' + key
            cleanup.callback(call, 'DELETE', item, expected=204)
            call('POST', path, payload, 409)
            call('PUT', item, dict(payload, name='ชื่อใหม่'), 204)
            rows = {row['id']: row for row in call('GET')}
            assert rows[key]['name'] == 'ชื่อใหม่' and rows[key]['parentId'] == parent
            if level == 'floor':
                pose = dict(floorNumber=-1,elevation=-3.75,floorHeight=3.75,
                            positionX=-2.25,positionZ=1.125,rotationY=90)
                call('PUT', item, dict(payload,pose=pose),204)
                assert next(x for x in call('GET') if x['id']==key)['pose']==pose
                call('PUT',item,dict(payload,pose=dict(pose,floorHeight=0)),400)
                call('POST',path,dict(payload,code=code+'B',pose=pose),409)
            if level == 'room':
                placement = dict(positionX=-2,positionY=.25,positionZ=3.125,rotationY=90,width=6,depth=4)
                call('PUT','/placed'+item,dict(payload,roomPose=placement),204)
                for invalid in (dict(width=0),dict(rotationY=361)):
                    call('PUT','/placed'+item,dict(payload,roomPose=dict(placement,**invalid)),400)
                call('PUT',item,dict(payload,name='เปลี่ยนชื่อ'),204)
                assert next(x for x in call('GET') if x['id']==key)['roomPose']==placement
                assert rows[key]['spaceType']=='ROOM'
                endpoint = '/floors/'+parent+'/layout'
                space = dict(payload, roomPose=placement, spaceType='OPEN_AREA', planLocked=True)
                change = dict(id=key,space=space)
                call('PUT',endpoint,dict(changes=[change]),204)
                saved = next(x for x in call('GET') if x['id']==key)
                assert saved['spaceType']=='OPEN_AREA' and saved['planLocked']
                moved = dict(space,roomPose=dict(placement,positionX=9))
                call('PUT',endpoint,dict(changes=[dict(id=key,space=moved)]),423)
                unlocked = dict(moved,planLocked=False)
                call('PUT',endpoint,dict(changes=[dict(id=key,space=unlocked),dict(space=space)]),409)
                assert next(x for x in call('GET') if x['id']==key)['roomPose']==placement
                call('PUT',endpoint,dict(changes=[dict(id=key,space=unlocked)]),204)
            if parent:
                assert rows[parent]['count'] == 1
                call('DELETE', '/'+rows[parent]['kind']+'/'+parent, expected=409)
            parent = key
    print('PASS')

if __name__ == '__main__':
    main()
