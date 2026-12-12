"""Integration test using a temporary model and an embedded triangle GLB."""
import json
import struct
from uuid import uuid4
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import test_assets as api

def triangle():
    doc = dict(asset={'version':'2.0'},scene=0,scenes=[dict(nodes=[0])],nodes=[dict(mesh=0)],
        meshes=[dict(primitives=[dict(attributes=dict(POSITION=0))])],
        buffers=[dict(byteLength=36)],bufferViews=[dict(buffer=0,byteLength=36)],
        accessors=[dict(bufferView=0,componentType=5126,count=3,type='VEC3',min=[0,0,0],max=[1,1,0])])
    buf = json.dumps(doc).encode()
    buf += b' ' * (-len(buf)%4)
    return struct.pack('<4s4I',b'glTF',2,len(buf)+64,len(buf),0x4e4f534a)+buf+struct.pack('<II9f',36,0x004e4942,0,0,0,1,0,0,0,1,0)

def upload(url, data, scale, status):
    boundary=uuid4().hex
    body=f'--{boundary}\r\nContent-Disposition: form-data; name="scale"\r\n\r\n{scale}\r\n'.encode()
    if data:
        body+=f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="triangle.glb"\r\nContent-Type: model/gltf-binary\r\n\r\n'.encode()+data+b'\r\n'
    body+=f'--{boundary}--\r\n'.encode()
    try:
        result=urlopen(Request(url,body,{'Content-Type':'multipart/form-data; boundary='+boundary}),timeout=15)
    except HTTPError as e:
        result=e
    with result:
        assert result.status==status, result.status

if __name__=='__main__':
    api.BASE='http://127.0.0.1:8086/api/catalog'
    category=api.call('GET')['categories'][0]['id']
    item=api.call('POST','/models',dict(code=uuid4().hex,name='GLB test',categoryId=category),201)
    path='/models/'+item['id']
    url=api.BASE+path+'/glb'
    try:
        data=triangle()
        upload(url,data,1,204)
        upload(url,b'invalid',1,400)
        upload(url,None,0.01,204)
        with urlopen(url,timeout=10) as r:
            assert r.read()==data
        row=next(m for m in api.call('GET')['models'] if m['id']==item['id'])
        assert row['scale']==0.01 and row['fileBytes']==len(data)
    finally:
        api.call('DELETE',path,expected=204)
    print('PASS')
