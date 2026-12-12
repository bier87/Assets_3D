"""Exercise GLB links with disposable local records."""
from contextlib import ExitStack
from uuid import uuid4
import test_assets as api
from test_glb import triangle, upload

def main():
    api.BASE = 'http://127.0.0.1:8086/api'
    call = api.call
    with ExitStack() as cleanup:
        category=call('GET','/catalog')['categories'][0]['id']
        model=call('POST','/catalog/models',dict(code=uuid4().hex,name='Link test',categoryId=category),201)['id']
        path='/catalog/models/'+model
        cleanup.callback(call,'DELETE',path,expected=204)
        data=dict(modelId=model)
        parent=None
        links=[]
        for level in ['building','floor','room']:
            key=call('POST','/locations/'+level,dict(code=uuid4().hex,name='Link test',parentId=parent),201)['id']
            cleanup.callback(call,'DELETE','/locations/'+level+'/'+key,expected=204)
            links.append('/model-links/'+level+'/'+key)
            parent=key
        asset=str(call('POST','/assets',dict(assetCode=uuid4().hex,assetName='Link test'),201)['assetId'])
        cleanup.callback(call,'DELETE','/assets/'+asset,expected=204)
        links.append('/model-links/asset/'+asset)
        call('PUT',links[0],data,409)
        upload(api.BASE+path+'/glb',triangle(),1,204)
        for link in links:
            call('PUT',link,data,204)
        assert call('GET','/model-links')[model]==4
        assert call('GET','/assets/'+asset)['modelId']==model
        assert sum(r.get('modelId')==model for r in call('GET','/locations'))==3
        call('DELETE',path,expected=409)
        for link in links:
            call('DELETE',link,expected=204)
        assert model not in call('GET','/model-links')
    print('PASS')

if __name__=='__main__':
    main()
