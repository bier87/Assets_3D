"""Local catalog integration test. Clean up only records created here."""
from contextlib import ExitStack
from uuid import uuid4
import test_assets as api

def main():
    api.BASE = 'http://127.0.0.1:8086/api/catalog'
    with ExitStack() as cleanup:
        category = dict(code=uuid4().hex, name='หมวดทดสอบ')
        cat_id = api.call('POST','/categories',category,201)['id']
        path = '/categories/' + cat_id
        cleanup.callback(api.call,'DELETE',path,expected=204)
        model = dict(code=uuid4().hex, name='โมเดลทดสอบ', categoryId=cat_id)
        key = api.call('POST','/models',model,201)['id']
        cleanup.callback(api.call,'DELETE','/models/'+key,expected=204)
        api.call('POST','/models',model,409)
        api.call('DELETE',path,expected=409)
        api.call('PUT','/models/'+key,dict(model,name='แก้ไข'))
        assert any(row['id']==key and row['name']=='แก้ไข' for row in api.call('GET')['models'])
    print('PASS')

if __name__ == '__main__':
    main()
