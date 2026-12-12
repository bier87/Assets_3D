import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8')
stripTypeScriptTypes(read('Locations.vue').split('</script>')[0].split('\n').slice(1).join('\n'))
const {defaults,overlap}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(read('floors.ts'))))
const base=defaults([])
assert.equal(base.elevation,0)
const a={id:'1',code:'F01',pose:{...base,floorHeight:4.2}}
const b={id:'2',code:'F02',pose:{floorNumber:2,elevation:null}}
assert.equal(defaults([a,b],b).elevation,4.2)
assert.equal(defaults([a]).floorHeight,4.2)
assert.deepEqual(overlap([a],defaults([a])),[])
assert.deepEqual(overlap([a],{...base,elevation:-3.5}),[])
assert.deepEqual(overlap([a],{...base,elevation:-3}),['F01'])
assert.deepEqual(overlap([a],base,'1'),[])
assert.equal(defaults([a],a).floorHeight,4.2)
console.log('Floor calculations passed')
