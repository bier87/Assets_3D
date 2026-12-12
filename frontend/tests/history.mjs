import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const source=readFileSync(new URL('../src/history.ts',import.meta.url),'utf8')
const {record,replay}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source)))
const poses=x=>[1,2,3].map(id=>({id,position:{x,y:id,z:0,rotationX:0,rotationY:x*2,rotationZ:0}}))
const change=x=>({codes:['desk','pc','monitor'],before:poses(x),after:poses(x+1)})
const h=record({undo:[],redo:[]},change(0))
const undo=await replay(h,'undo',{},async (a,b)=>{assert.deepEqual(a,poses(0));assert.deepEqual(b,poses(1))})
assert.equal(undo.next.undo.length,0)
assert.deepEqual((await replay(undo.next,'redo',{},async()=>{})).next,h)
await assert.rejects(replay(h,'undo',{pc:true},async()=>assert.fail()),/pc/)
await assert.rejects(replay(h,'undo',{},async()=>{throw Error('offline')}),/offline/)
assert.equal(h.undo.length,1)
assert.equal(record(undo.next,change(2)).redo.length,0)
assert.equal(record(undo.next,{...change(0),after:poses(0)}),undo.next)
let chain=h
for(let i=1;i<60;i++)chain=record(chain,change(i))
assert.equal(chain.undo.length,50)
console.log('History checks passed')
