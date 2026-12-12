// CPU-only: compare the swept collision check with and without the broad phase.
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../frontend/src/collision.ts',import.meta.url),'utf8')
const {blocked,part,preciseCollision}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(src)))
function box(x,y,z,a){
  const c=Math.cos(a),s=Math.sin(a)
  return part([.6*c,0,.6*s,0,0,.8,0,0,-.5*s,0,.5*c,0,x,y,z,1])
}
const moving=box(0,.4,0,.42),delta=[-.2,0,.1]
function measure(fn,others){
  const times=[]
  let hits=0
  for(let r=0;r<45;r++){
    const start=performance.now()
    for(let i=0;i<20;i++)for(const b of others)hits+=Number(fn(moving,b,delta))
    if(r>=5)times.push((performance.now()-start)/20)
  }
  return {hits,medianMs:+times.sort((a,b)=>a-b)[20].toFixed(5)}
}
const report=[]
for(const n of [50,100,300,500,1000]){
  const others=Array.from({length:n},(_,i)=>box((i%40-20)*.9,.4,Math.floor(i/40)*.9,i*.21))
  const original=measure(preciseCollision,others),optimized=measure(blocked,others)
  assert.equal(original.hits,optimized.hits)
  report.push({assets:n,originalMs:original.medianMs,optimizedMs:optimized.medianMs})
}
console.log(JSON.stringify(report,null,2))
