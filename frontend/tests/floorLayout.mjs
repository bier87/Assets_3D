import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../src/floorLayout.ts',import.meta.url),'utf8')
const {layout}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
const p={positionX:12,positionY:.3,positionZ:-7,rotationY:45,width:6,depth:8}
const rooms=[{roomPose:null},{roomPose:p},{}]
const [a,b,c]=layout(rooms)
assert.deepEqual(b.pose,p)
assert.ok(a.pose.positionX-2.6>17)
assert.ok(c.pose.positionX-a.pose.positionX>5.2)
assert.equal(rooms[0].roomPose,null)
assert.equal(layout([{}])[0].pose.positionX,0)
assert.deepEqual(layout([]),[])
console.log('Floor layout passed')
