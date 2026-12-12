import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const code=readFileSync(new URL('../src/spaceGeometry.ts',import.meta.url),'utf8')
const g=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(code)))
const rect=g.rectangle({x:4,z:3},{x:0,z:0})
assert.deepEqual(g.dimensions(rect),{width:4,depth:3})
assert.deepEqual(g.center(rect),{x:2,z:1.5})
assert(g.includesPoint(rect,{x:0,z:1}))
assert(!g.includesPoint(rect,{x:-1,z:2}))
assert(!g.intersects(rect,g.translate(rect,4,0)))
assert(g.intersects(rect,g.translate(rect,3.99,0)))
assert(g.translated(rect,g.translate(rect,-2.2,3.1)))
assert(!g.translated(rect,g.rotation(rect,90)))
for(const angle of [0,15,45,90,180,270]){
  const p=g.rotation(rect,angle)
  assert(g.isRectangle(p))
  for(let i=0;i<4;i++){
    const sized=g.resizeCorner(p,i,p[i],.1)
    assert.deepEqual(sized[(i+2)%4],p[(i+2)%4])
    assert(Math.abs(g.dimensions(sized).width-4)<.0001)
    assert(g.isRectangle(sized))
  }
}
assert.deepEqual(g.dimensions(g.resizeCorner(rect,0,{x:-1.03,z:-1.01},.1)),{width:5,depth:4})
assert.equal(g.snapTo(-1.12,.25),-1)
console.log('PASS space drawing, rotation, resize, overlap, containment and translation')
