import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../src/studioMath.ts',import.meta.url),'utf8')
const {snapEdges,arrange,quantize}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
const box={center:[2.1,.5,.5],extent:[1,.5,.5]}
assert.ok(Math.abs(snapEdges([0,0,0],[1,1,1],[box],'X')[0]-.1)<1e-8)
assert.deepEqual(snapEdges([0,0,0],[1,1,1],[box],'Z'),[0,0,0])
assert.deepEqual(snapEdges([0,0,5],[1,1,6],[box],'X'),[0,0,0])
assert.deepEqual(snapEdges([0,0,0],[1,1,1],[box],'X',.05),[0,0,0])
assert.deepEqual(arrange([10,-2,3,7],true),[10,-2,2,6])
assert.deepEqual(arrange([2,-2,3],false),[2,2,2])
assert.equal(quantize(37,15),30)
assert.equal(quantize(48,0),48)
