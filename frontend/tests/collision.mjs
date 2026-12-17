import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../src/collision.ts',import.meta.url),'utf8')
const {part,blocked,assetBlocked}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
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
const {preciseCollision}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
let seed=7
function random(){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  return seed/4294967296
}
function randomBox(){
  return box(random()*5,random()*3,random()*5,.1+random()*2,.1+random(),.1+random(),random()*Math.PI)
}
for(let i=0;i<10000;i++){
  const first=randomBox(),second=randomBox(),back=i%2?[random()*6-3,random()*4-2,random()*6-3]:[0,0,0]
  assert.equal(blocked(first,second,back),preciseCollision(first,second,back))
}
console.log('PASS 10000 broad-phase comparisons')

// Rack and switch at the floor coordinates, using their fallback model dimensions.
const rack={...box(19.435,.35754+.79,-11.75875-.03625,.93,1.58,.96),owner:'IT-004'}
const unit={...box(19.445,1.92409+.1,-11.39029-.00625,.81,.2,.18),owner:'IT-003'}
const ids={'IT-004':4,'IT-003':3,second:5,desk:6}
const parents={'IT-004':null,'IT-003':4,second:4,desk:null}
const collides=(x,y)=>assetBlocked(x,y,ids,parents)
assert(blocked(rack,unit))
assert(!collides(rack,unit))
assert(!collides(unit,rack))
assert(collides(unit,{...unit,owner:'second'}))
assert(collides(unit,{...rack,owner:'desk'}))
assert(collides(unit,{...rack,owner:undefined}))
parents['IT-003']=null
assert(collides(rack,unit))
