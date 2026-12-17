import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const load=async name=>import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))))
const {stage,commit}=await load('placementDraft')
const {record,replay}=await load('history')
const item=(id,x,rotationY=0)=>({id,position:{x,y:0,z:5,rotationX:0,rotationY,rotationZ:0}})
const original=[item(1,1),item(2,2)],moved=[item(1,3),item(2,4)]
let draft=stage(new Map(),['a','b'],original,moved)
let history=record({undo:[],redo:[]},{codes:['a','b'],before:original,after:moved},100)
const turn={codes:['a'],before:[moved[0]],after:[item(1,3,45)]}
history=record(history,turn,100)
draft=stage(draft,turn.codes,turn.before,turn.after)
assert.equal(draft.size,2)
assert.deepEqual(draft.get('a').original,original[0].position)
for(const direction of ['undo','undo','redo','redo']){
  const result=await replay(history,direction,{},async(after,before)=>{
    draft=stage(draft,history[direction].at(-1).codes,before,after)
  })
  history=result.next
  if(!history.undo.length)assert.equal(draft.size,0)
}
let calls=0
await assert.rejects(commit(draft,async()=>{throw Error('409')}),/409/)
assert.equal(draft.size,2)
await commit(draft,async(items,base)=>{
  calls++
  assert.deepEqual(items,[item(1,3,45),item(2,4)])
  assert.deepEqual(base,original)
})
assert.equal(calls,1)
draft=stage(draft,['a'],turn.after,[item(1,1,360)])
assert.equal(draft.size,1)
const many=Array.from({length:100},(_,i)=>i+3)
assert.throws(()=>stage(draft,many.map(String),many.map(i=>item(i,0)),many.map(i=>item(i,1))),/100/)
assert.equal(draft.size,1)
await commit(new Map(),()=>assert.fail())
for(let i=0;i<105;i++)history=record(history,turn,100)
assert.equal(history.undo.length,100)
const {saveFloor}=await load('floorAssets')
const versions=new Map([[1,3],[2,9]])
const batch=stage(new Map(),['a','b'],original,moved)
const send=items=>saveFloor('level-1',versions,items)
const realFetch=globalThis.fetch
let status=409
const requests=[]
try{
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'/api/placements/batch')
    assert.equal(options.method,'PUT')
    const {updates}=JSON.parse(options.body)
    requests.push(updates)
    return Response.json(updates.map(({assetId,change})=>({assetId,version:change.version+1,position:change.position})),{status})
  }
  await assert.rejects(commit(batch,send),/ข้อมูลเปลี่ยนแปลง/)
  assert.deepEqual([...versions.values()],[3,9])
  assert.equal(batch.size,2)
  status=200
  await commit(batch,send)
  assert.equal(requests.length,2)
  assert.deepEqual(requests[0],requests[1])
  assert.deepEqual(requests[1],moved.map(({id,position},i)=>({assetId:id,change:{version:[3,9][i],position:{...position,floorId:'level-1'}}})))
  assert.deepEqual([...versions.values()],[4,10])
}finally{globalThis.fetch=realFetch}

{
  const {floorBackup,encodeDraft,decodeDraft}=await load('placementDraft')
  const store=new Map()
  globalThis.localStorage={
    getItem:key=>store.get(key)??null,
    setItem:(key,value)=>store.set(key,value),
    removeItem:key=>store.delete(key)
  }
  const floor=floorBackup('F01'),second=floorBackup('F02'),tab=floorBackup('F01')
  assert.equal(floor.read(),null)
  const rows=stage(new Map(),['a','b'],original,moved)
  const raw=encodeDraft(rows,new Map([[1,3],[2,9]]),{a:null,b:1})
  floor.write(raw)
  assert.equal(second.read(),null)
  const lookup=code=>code==='a'?{...original[0],parent:null,version:3,locked:false}:{...original[1],parent:1,version:9,locked:false}
  assert.deepEqual(decodeDraft(tab.read(),lookup).rows,rows)
  for(const change of [{locked:true},{id:0},{version:10},{position:moved[1].position},{parent:12}]){
    assert.throws(()=>decodeDraft(raw,c=>({...lookup(c),...change})))
  }
  assert.throws(()=>decodeDraft(raw,()=>undefined))
  assert.throws(()=>decodeDraft('{',lookup))
  assert.throws(()=>decodeDraft(raw.replace('"x":3','"x":null'),lookup))
  second.write(raw)
  floor.write(null)
  assert.equal(floor.read(),null)
  assert.throws(()=>tab.write(raw),/หน้าต่างอื่น/)
  assert.equal(second.read(),raw)
  delete globalThis.localStorage
}

{
  const {compareRevision}=await load('placementDraft')
  const rows=[
    {assetId:1,code:'a',before:original[0].position,after:moved[0].position},
    {assetId:2,code:'b',before:null,after:moved[1].position},
    {assetId:3,code:'c',before:item(3,7).position,after:null}
  ]
  const live=row=>row.assetId===3?undefined:{pose:moved[row.assetId-1].position,locked:false}
  assert.deepEqual(compareRevision(rows,'after',live),{changes:[],skipped:[]})
  const result=compareRevision(rows,'before',live)
  assert.deepEqual(result.skipped,['b','c'])
  assert.deepEqual(result.changes,[{code:'a',id:1,original:moved[0].position,position:original[0].position}])
  assert.deepEqual(compareRevision(rows,'before',row=>({...live(row),locked:true,pose:item(4,8).position})).changes,[])
  assert.equal(compareRevision(rows,'after',row=>({pose:item(4,8,90).position,locked:false})).changes.length,2)
}
