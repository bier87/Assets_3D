import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../src/collision.ts',import.meta.url),'utf8')
const {part,blocked}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
function box(x,y,z,w=1,h=1,d=1,angle=0){
  const c=Math.cos(angle),s=Math.sin(angle)
  return part([w*c,0,w*s,0,0,h,0,0,-d*s,0,d*c,0,x,y,z,1])
}
const a=box(0,0,0)
assert(!blocked(a,box(1,0,0)))
assert(blocked(a,box(.98,0,0)))
assert(blocked(box(2,0,0),a,[-4,0,0]))
assert(!blocked(box(2,1,0),a,[-4,0,0]))
assert(!blocked(box(0,.48,0,.62,.14,.57),box(0,.76,0,2.25,.09,1)))
assert(blocked(a,box(1.1,0,0,1,1,1,Math.PI/4)))
assert(!blocked(box(0,0,0,2,.2,.1,Math.PI/4),box(0,0,.3,2,.2,.1,Math.PI/4)))
assert(!blocked(box(1.61,1.7,-.47,.81,.2,.18),box(1.61,1.7,-1.05,.93,.24,.86)))
console.log('8 collision checks passed')
