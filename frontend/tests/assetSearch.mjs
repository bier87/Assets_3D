import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../src/assetSearch.ts',import.meta.url),'utf8')
const {searchAssets}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
const items=[{assetCode:'IT-0010',assetName:'Monitor Dell'},{assetCode:'IT-001',assetName:'Monitor Dell'},{assetCode:'OF-01',assetName:'โต๊ะทำงาน'}]
assert.deepEqual(searchAssets(items,' it-001 '),[items[1],items[0]])
assert.equal(searchAssets(items,'DELL').length,2)
assert.equal(searchAssets(items,'ทำงาน')[0],items[2])
assert.deepEqual(searchAssets(items,'  '),[])
assert.deepEqual(searchAssets(items,'missing'),[])
console.log('Asset search passed')
const camera=readFileSync(new URL('../src/assetCamera.ts',import.meta.url),'utf8')
const {normalDistance}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(camera)))
const fov=38*Math.PI/180
assert.equal(normalDistance([[.02,.02,.02]],fov,1),1.5)
for(const aspect of [.6,1,1.8]){
  const distance=normalDistance([[.4,.3,.1]],fov,aspect)
  assert.ok(Math.abs(Math.max(.4/aspect,.3)/((distance-.1)*Math.tan(fov/2))-.4)<1e-8)
}
console.log('Normal zoom passed')
