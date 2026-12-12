import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const source=readFileSync(new URL('../src/roomPlan.ts',import.meta.url),'utf8')
const {initialRoom,snap,buildingPoint,overlaps}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)))
const a={...initialRoom(),width:6,depth:2}
const b={...a,positionZ:3}
assert.equal(overlaps(a,b),false)
assert.equal(overlaps(a,{...b,rotationY:90}),true)
assert.equal(overlaps(a,{...b,positionZ:2}),false)
assert.equal(snap(-1.22,.1),-1.2)
assert.equal(snap(1.28,.5),1.5)
assert.equal(snap(.1234,0),.123)
assert.equal(buildingPoint(a,{elevation:null}),null)
assert.deepEqual(buildingPoint({...a,positionX:2,positionY:.25,positionZ:3},
  {positionX:10,positionZ:5,elevation:3.5,rotationY:90}),[13,3.75,3])
console.log('Room plan PASS')
const {enclosed,nextPose}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)))
for(const kind of [undefined,null,'ROOM','STORAGE'])assert.equal(enclosed(kind),true)
for(const kind of ['OPEN_AREA','COMMON_AREA','CORRIDOR'])assert.equal(enclosed(kind),false)
assert.deepEqual(nextPose([]),initialRoom())
for(const rotationY of [0,30,45,90,180,270,359]){
  const rotated={...a,positionX:3,rotationY}
  const next=nextPose([a,rotated])
  assert.equal(overlaps(next,rotated),false)
  assert.equal(overlaps(next,a),false)
}
