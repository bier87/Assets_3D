import {stripTypeScriptTypes as ts} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')
const compile=source=>import('data:text/javascript,'+encodeURIComponent(ts(source)))
const {sampleGlb}=await compile(read('sampleGlb.ts'))
const src=read('glbPreview.ts')
const {checkGLB}=await compile(src.slice(src.indexOf('export function checkGLB'),src.indexOf('function release')))
const data=await sampleGlb().arrayBuffer()
checkGLB(data)
for(const offset of [0,4,8,12,16,20+new DataView(data).getUint32(12,true)]){
  const copy=data.slice(0)
  new DataView(copy).setUint32(offset,0,true)
  assert.throws(()=>checkGLB(copy))
}
assert.throws(()=>checkGLB(data.slice(0,12)))
for(const f of ['Catalog.vue','ModelPreview.vue'])ts(read(f).split('</script>')[0].split('\n').slice(1).join('\n'))
ts(src)
console.log('GLB checks passed')
