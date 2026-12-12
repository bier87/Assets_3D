import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../src/floorAssets.ts',import.meta.url),'utf8')
const {saveFloor,groupChanges,unpack,initialGroup}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)))
const pose={x:2.1,y:0,z:-1.2,rotationX:0,rotationY:90,rotationZ:0}
const group=[{assetId:1,version:4,position:{...pose,floorId:'a'}},
  {assetId:2,version:6,position:{...pose,floorId:'a',x:2.2,y:0.85,z:-1.1}}]
const row=unpack({placement:group[0],assetCode:'A',assetName:'desk',locked:false})
assert.equal(row.positionX,2.1)
assert.equal(row.rotationY,90)
assert.equal(row.assetId,1)
const target=groupChanges(group,'b',-1,2)
assert.deepEqual(target[1],{assetId:2,change:{version:6,position:{...pose,x:-.9,y:.85,z:2.1,floorId:'b'}}})
assert.deepEqual(groupChanges(group)[0],{assetId:1,change:{version:4,remove:true}})
const first=initialGroup(group.map(g=>({...g.position,assetCode:String(g.assetId),assetId:g.assetId})),'b',-1,2)
assert.equal(first[0].change.version,-1)
assert.deepEqual(first[1].change.position,target[1].change.position)
const versions=new Map([[1,4],[2,6]])
let count=0
globalThis.fetch=async (url,init)=>{
  count++
  assert.equal(url,'/api/placements/batch')
  assert.equal(init.method,'PUT')
  const {updates}=JSON.parse(init.body)
  assert.deepEqual(updates.map(u=>u.change.version),[4,6].map(v=>v+count-1))
  assert.ok(updates.every(u=>u.change.position.floorId==='a'))
  return count===3?new Response(null,{status:409}):Response.json(updates.map(u=>({assetId:u.assetId,version:u.change.version+1})))
}
const edits=group.map(g=>({id:g.assetId,position:pose}))
await saveFloor('a',versions,edits)
await saveFloor('a',versions,edits)
await assert.rejects(saveFloor('a',versions,edits),/โหลดใหม่/)
await assert.rejects(saveFloor('a',versions,[{id:3,position:pose}]),/โหลดใหม่/)
assert.deepEqual([...versions],[[1,6],[2,8]])
assert.equal(count,3)
console.log('PASS floor placement mapping, transfer, removal, undo versions and conflicts')
const {placeGroup}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)))
globalThis.fetch=async url=>{
  if(url==='/api/floors/b/size')return Response.json({width:10,depth:8})
  if(url==='/api/floors/b/assets')return Response.json([{assetCode:'A',placement:{position:{x:-1,y:0,z:2}}}])
  assert.fail('Invalid target must not be saved')
}
await assert.rejects(placeGroup(groupChanges(group,'b',5,0)),/นอกชั้น/)
await assert.rejects(placeGroup(target),/พิกัดนี้/)
console.log('PASS floor destination safeguards')
