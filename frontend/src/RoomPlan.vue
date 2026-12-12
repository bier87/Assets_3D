<script setup lang="ts">
import {computed,ref} from 'vue'
import {enclosed,type Kind,buildingPoint,overlaps,snap,type RoomPose,type PlanRoom} from './roomPlan'
import type {Pose} from './floors'
const p=defineModel<RoomPose>({required:true})
const props=defineProps<{rooms:PlanRoom[],code:string,floor?:Pose|null,locked?:boolean,spaceType?:Kind|null,editable?:boolean}>()
const emit=defineEmits<{pick:[id:string],checkpoint:[]}>()
const placed=computed(()=>props.rooms.flatMap(r=>r.roomPose?[{id:r.id,open:!enclosed(r.spaceType),code:r.code,p:r.roomPose}]:[]))
const conflicts=computed(()=>placed.value.filter(r=>overlaps(p.value,r.p)).map(r=>r.code))
const world=computed(()=>buildingPoint(p.value,props.floor))
const svg=ref<SVGSVGElement>(),step=ref(.1)
const zoom=ref(25),cx=ref(0),cz=ref(0)
function fit(){
  const points=[p.value,...placed.value.map(r=>r.p)]
  const radius=(r:RoomPose)=>Math.hypot(r.width,r.depth)/2
  const range=(key:'positionX'|'positionZ')=>[
    Math.min(0,...points.map(r=>Number(r[key])-radius(r))),
    Math.max(0,...points.map(r=>Number(r[key])+radius(r)))]
  const [x1,x2]=range('positionX'),[z1,z2]=range('positionZ')
  cx.value=(x1+x2)/2;cz.value=(z1+z2)/2
  zoom.value=Math.min(42,540/Math.max(1,x2-x1),290/Math.max(1,z2-z1))
}
fit()
const x=(n:number)=>320+(n-cx.value)*zoom.value
const z=(n:number)=>180+(n-cz.value)*zoom.value
const grid=computed(()=>10**Math.ceil(Math.log10(16/zoom.value)))
const transform=(r:RoomPose)=>'translate('+x(r.positionX)+' '+z(r.positionZ)+')'
let drag:{id:number,dx:number,dz:number}|undefined
function point(e:PointerEvent){
  const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.value!.getScreenCTM()!.inverse())
  return {x:(pt.x-320)/zoom.value+cx.value,z:(pt.y-180)/zoom.value+cz.value}
}
function start(e:PointerEvent){
  if(props.locked||e.button!==0 || drag)return
  emit("checkpoint")
  const a=point(e)
  drag={id:e.pointerId,dx:a.x-p.value.positionX,dz:a.z-p.value.positionZ}
  svg.value!.setPointerCapture(e.pointerId)
}
function move(e:PointerEvent){
  if(drag?.id!==e.pointerId)return
  const a=point(e)
  p.value={...p.value,positionX:snap(a.x-drag.dx,step.value),positionZ:snap(a.z-drag.dz,step.value)}
}
function end(){drag=undefined}
</script>
<template>
<div class="plan">
<div>
<div class="title"><strong>แผนผังชั้น · มองจากด้านบน</strong><button type="button" @click="fit">แสดงทั้งหมด</button></div>
<svg ref="svg" viewBox="0 0 640 360" aria-label="ลากกรอบสีฟ้าเพื่อกำหนดตำแหน่งห้อง" @pointermove="move" @lostpointercapture="end">
<defs><pattern id="plan-grid" patternUnits="userSpaceOnUse" :x="x(0)" :y="z(0)" :width="grid*zoom" :height="grid*zoom"><path :d="'M0 '+grid*zoom+'V0H'+grid*zoom" stroke="#cbdbea" fill="none"/></pattern></defs>
<rect width="640" height="360" fill="url(#plan-grid)"/>
<path :d="'M0 '+z(0)+'H640 M'+x(0)+' 0V360'" stroke="#6887aa" stroke-dasharray="5 4"/>
<g v-for="r in placed" :key="r.code" :transform="transform(r.p)" :style="{cursor:editable?'pointer':'default'}" @click="editable && emit('pick',r.id)">
<rect :transform="'rotate('+-r.p.rotationY+')'" :width="r.p.width*zoom" :height="r.p.depth*zoom" :x="-r.p.width*zoom/2" :y="-r.p.depth*zoom/2" :fill="r.open?'#cceee5':'#dae5ef'" :stroke-dasharray="r.open?'6 4':undefined" stroke="#7890aa"/>
<text>{{r.code}}</text>
</g>
<g :transform="transform(p)" @pointerdown="start" class="moving">
<g :transform="'rotate('+-p.rotationY+')'">
<rect :x="-p.width*zoom/2" :y="-p.depth*zoom/2" :width="Math.max(0,p.width*zoom)" :height="Math.max(0,p.depth*zoom)" :fill="enclosed(spaceType)?'#317ee63b':'#18aa7940'" :stroke-dasharray="enclosed(spaceType)?undefined:'7 4'" stroke="#075fc6" stroke-width="3"/>
<path :d="'M-9 '+(-p.depth*zoom/2)+'l9 -10 9 10Z'" fill="#075fc6"/>
</g>
<circle r="7" fill="#075fc6" stroke="white" stroke-width="2"/>
<text y="27">{{code||'ห้องใหม่'}}</text>
</g>
</svg>
<div class="title"><label>ระยะลาก <select v-model.number="step"><option :value="0">อิสระ</option><option v-for="n in [0.1,0.5,1]" :key="n" :value="n">{{n}} ม.</option></select></label>
<button type="button" aria-label="ย่อ" @click="zoom=Math.max(1e-8,zoom/1.5)">−</button><button type="button" aria-label="ขยาย" @click="zoom=Math.min(100000,zoom*1.5)">＋</button></div>
<div>{{locked?'ล็อกตำแหน่งแล้ว':'ลากกรอบฟ้า'}} · X ไปขวา · Z ลงล่าง · ตารางช่องละ {{grid}} ม.</div>
<div v-if="rooms.length>placed.length">ยังไม่ระบุพิกัดอีก {{rooms.length-placed.length}} ห้อง</div>
<div v-if="conflicts.length" role="status" class="warning">กรอบแปลนซ้อนกับ {{conflicts.join(', ')}} กรุณาตรวจสอบ</div>
</div>
<div>
<fieldset class="inputs" :disabled="locked" @focusin="emit('checkpoint')">
<label>กว้าง X (ม.)<input v-model.number="p.width" type="number" min="0.001" step="0.001" required></label>
<label>ลึก Z (ม.)<input v-model.number="p.depth" type="number" min="0.001" step="0.001" required></label>
<label>ตำแหน่ง X (ม.)<input v-model.number="p.positionX" type="number" step="0.001" required></label>
<label>ตำแหน่ง Z (ม.)<input v-model.number="p.positionZ" type="number" step="0.001" required></label>
<label>ยกพื้น Y (ม.)<input v-model.number="p.positionY" type="number" step="0.001" required></label>
<label>หมุน Y (°)<input v-model.number="p.rotationY" type="number" min="0" max="360" step="0.001" required></label>
</fieldset>
<p>พิกัดอ้างอิงกลางพื้นห้องจากจุดกำเนิดชั้น กรอบเส้นประคือพื้นที่เปิด</p>
<strong v-if="world">พิกัดในอาคาร X, Y, Z (ม.)<br>{{world.join(' · ')}}</strong>
<div v-else>กำหนดระดับพื้นของชั้นเพื่อดูพิกัดในอาคาร</div>
</div>
</div>
</template>
<style scoped>
.plan,.inputs{display:grid;grid-template-columns:minmax(0,1fr) 272px;gap:16px;font-size:14px}
.inputs{padding:0;border:0;margin:0;min-width:0;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
svg{display:block;width:100%;background:#f6faff;touch-action:none;user-select:none;border-radius:10px}
.inputs input{min-width:0;width:100%}
.title{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:6px 0}
.moving{cursor:grab}.moving:active{cursor:grabbing}
text{text-anchor:middle;font:bold 17px system-ui;fill:#13365d;paint-order:stroke;stroke:white;stroke-width:4px}
select{padding:6px;border:1px solid #cbdbea;border-radius:6px;background:white}
.warning{color:#975000}
@media(max-width:760px){.plan{grid-template-columns:minmax(0,1fr)}}
</style>
