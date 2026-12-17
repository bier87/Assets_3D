<script setup lang="ts">
import {computed,ref} from 'vue'
import {Pencil,Lock,LockOpen,Trash2,RotateCw,X,Square,Layers} from 'lucide-vue-next'
import {floorPath,type Located,type Size} from './floorAssets'
import {center,dimensions,includesPoint,intersects,isRectangle,rectangle,resizeCorner,rotation,
  snapTo,translate,translated,type Point,type Space} from './spaceGeometry'
const props=defineProps<{floorId:string,size:Size,disabled:boolean,label:string,modelImage?:()=>string|undefined}>()
const emit=defineEmits<{closed:[]}>()
const modal=ref<HTMLDialogElement>(),svg=ref<SVGSVGElement>()
const modelBackground=ref<string>(),showModel=ref(true),modelError=ref(false)
const rows=ref<Space[]>([]),assets=ref<Located[]>([]),draft=ref<Space>()
const tool=ref<'pick'|'room'|'zone'>('pick'),step=ref(.1),carry=ref(false)
const saving=ref(false),error=ref(''),notice=ref(''),dirty=ref(false)
const types:Record<string,string>={ROOM:'ห้องทำงาน',MEETING:'ห้องประชุม',STORAGE:'ห้องเก็บของ',OPEN_AREA:'พื้นที่เปิด',COMMON_AREA:'พื้นที่ส่วนกลาง',CORRIDOR:'ทางเดิน',ZONE:'โซน'}
const unit=computed(()=>Math.max(props.size.width/68,props.size.depth/40))
const viewBox=computed(()=>{
  const {width:w,depth:d}=props.size,m=unit.value*1.8
  return [-w/2-m,-d/2-m,w+2*m,d+2*m].join(' ')
})
const grid=computed(()=>step.value>0?step.value*Math.max(1,Math.ceil(unit.value*.6/step.value)):unit.value)
const original=computed(()=>rows.value.find(r=>r.id===draft.value?.id))
const peers=computed(()=>rows.value.filter(r=>r.id!==draft.value?.id))
const displayRows=computed(()=>draft.value?[...peers.value,draft.value]:rows.value)
const members=computed(()=>assets.value.filter(r=>original.value && r.spaceId===original.value.id))
const canCarry=computed(()=>!!(draft.value&&original.value?.layer==='PHYSICAL'&&members.value.length&&
  translated(original.value.points,draft.value.points)))
const moving=computed(()=>canCarry.value&&carry.value)
const markers=computed(()=>{
  const a=original.value?.points[0],b=draft.value?.points[0]
  return assets.value.map(row=>{
    const p=row.placement.position,move=moving.value&&row.spaceId===original.value?.id
    return {code:row.assetCode,x:p.x+(move&&a&&b?b.x-a.x:0),z:p.z+(move&&a&&b?b.z-a.z:0),locked:row.locked}
  })
})
const covered=computed(()=>draft.value?markers.value.filter(p=>includesPoint(draft.value!.points,p)).length:0)
const measure=computed(()=>draft.value&&isRectangle(draft.value.points)?dimensions(draft.value.points):null)
const conflict=computed(()=>{
  const d=draft.value
  if(!d)return ''
  if(d.points.some(p=>Math.abs(p.x)>props.size.width/2||Math.abs(p.z)>props.size.depth/2))return 'พื้นที่เกินขอบชั้น'
  if(d.points.length===4&&Math.min(dimensions(d.points).width,dimensions(d.points).depth)<.01)return 'ลากให้มีทั้งความกว้างและความลึก'
  if(peers.value.some(s=>s.code.toUpperCase()===d.code.trim().toUpperCase()))return 'รหัสนี้ใช้แล้วในชั้นนี้'
  const hit=d.layer==='PHYSICAL'&&isRectangle(d.points)&&peers.value.find(s=>s.layer==='PHYSICAL'&&isRectangle(s.points)&&intersects(s.points,d.points))
  if(hit)return 'พื้นที่ทับกับ '+hit.code+' · '+hit.name
  if(moving.value&&assets.value.some(row=>{
    const parent=assets.value.find(a=>a.placement.assetId===row.parentAssetId)
    return parent&&(row.spaceId===d.id)!==(parent.spaceId===d.id)
  }))return 'กลุ่มทรัพย์สินคร่อมขอบห้อง กรุณาจัดทั้งกลุ่มให้อยู่ในห้องเดียวกัน'
  if(moving.value&&members.value.some(a=>a.locked))return 'มีทรัพย์สินที่ล็อกอยู่'
  if(moving.value&&members.value.length>100)return 'ย้ายพร้อมกันได้สูงสุด 100 ชิ้น'
  return ''
})
const pts=(s:Space)=>s.points.map(p=>p.x+','+p.z).join(' ')
function choose(s?:Space){
  draft.value=s?{...s,points:s.points.map(p=>({...p}))}:undefined
  tool.value='pick'
  carry.value=false
  error.value=notice.value=''
}
function fromMenu(e:Event){
  const el=e.target as HTMLSelectElement
  if(discard())choose(rows.value.find(s=>s.id===el.value))
  else el.value=draft.value?.id??''
}
function typeChanged(){
  if(draft.value)draft.value.showWall=['ROOM','STORAGE','MEETING'].includes(draft.value.type)
}
function setColor(e:Event){
  if(draft.value)draft.value.color=(e.target as HTMLInputElement).value
}
function discard(){
  return !draft.value||JSON.stringify(draft.value)===JSON.stringify(original.value)||window.confirm('ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?')
}
function mode(value:typeof tool.value){
  if(!saving.value&&discard()){choose();tool.value=value}
}
function close(){
  if(!saving.value&&discard())modal.value?.close()
}
async function load(){
  const base=floorPath(props.floorId)
  const [spaces,items]=await Promise.all([fetch(base+'/spaces'),fetch(base+'/assets')])
  if(!spaces.ok||!items.ok)throw Error('โหลดข้อมูลไม่ได้ กรุณาปิดแล้วเปิดใหม่')
  rows.value=await spaces.json()
  assets.value=await items.json()
}
async function open(){
  choose()
  rows.value=[];assets.value=[];dirty.value=false
  modal.value?.showModal()
  saving.value=true
  modelBackground.value=undefined
  modelError.value=false
  try{modelBackground.value=props.modelImage?.()}catch{modelError.value=true}
  try{await load();if(!rows.value.length)tool.value='room'}
  catch(e){error.value=String(e)}
  finally{saving.value=false}
}
function point(e:PointerEvent){
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.value!.getScreenCTM()!.inverse())
  return {x:p.x,z:p.y}
}
function snap(p:Point){
  const clamp=(v:number,n:number)=>Math.max(-n/2,Math.min(n/2,snapTo(v,step.value)))
  return {x:clamp(p.x,props.size.width),z:clamp(p.z,props.size.depth)}
}
let drag:{id:number,start:Point,points:Point[],corner:number,draw:boolean}|undefined
function start(e:PointerEvent){
  if(drag||saving.value||e.button!==0)return
  const draw=tool.value!=='pick',target=e.target as Element
  const at=point(e)
  if(draw){
    const zone=tool.value==='zone'
    const prefix=zone?'Z':'R'
    let number=1
    while(rows.value.some(s=>s.code===prefix+String(number).padStart(3,'0')))number++
    const code=prefix+String(number).padStart(3,'0')
    draft.value={id:'',code,name:'',type:zone?'ZONE':'ROOM',layer:zone?'LOGICAL':'PHYSICAL',showWall:!zone,
      wallHeight:2.5,locked:false,version:0,modelId:null,color:zone?'#0D9488':'#2466CF',points:rectangle(snap(at),snap(at))}
  }else{
    const key=target.getAttribute('data-space')
    if(key==null){if(discard())choose();return}
    if(key!==draft.value?.id){
      if(!discard())return
      choose(rows.value.find(r=>r.id===key))
    }
  }
  if(!draft.value||draft.value.locked)return
  error.value=notice.value=''
  drag={id:e.pointerId,start:at,points:draft.value.points,draw,corner:Number(target.getAttribute('data-corner')??-1)}
  svg.value!.setPointerCapture(e.pointerId)
}
function move(e:PointerEvent){
  if(drag?.id!==e.pointerId||!draft.value)return
  const p=point(e),a=drag.start
  if(drag.draw)draft.value.points=rectangle(snap(a),snap(p))
  else if(drag.corner>=0)draft.value.points=resizeCorner(drag.points,drag.corner,p,step.value)
  else draft.value.points=translate(drag.points,snapTo(p.x-a.x,step.value),snapTo(p.z-a.z,step.value))
}
function end(e:PointerEvent){
  if(drag?.id!==e.pointerId)return
  if(drag.draw)tool.value='pick'
  drag=undefined
}
function rotate(degrees:number){
  if(!draft.value)return
  draft.value.points=rotation(draft.value.points,degrees)
  carry.value=false
}
async function commit(action:'save'|'delete'|'lock'){
  const d=draft.value
  if(!d||saving.value)return
  if(action==='delete'&&!confirm('ลบขอบเขต '+d.name+'? ทรัพย์สินทุกชิ้นจะอยู่ที่เดิม'))return
  if(action==='save'&&(d.locked||conflict.value||!d.name.trim()||!d.code.trim()))return
  if(action==='save'&&moving.value&&!confirm('ย้าย '+d.code+' พร้อมทรัพย์สิน '+members.value.length+' ชิ้น?'))return
  const path='/api/spaces/'+encodeURIComponent(d.id)
  const {id,version,code,name,type,layer,color,showWall,wallHeight,locked,modelId,points}=d
  const space={code,name,type,layer,color,showWall,wallHeight:showWall?wallHeight:null,
    locked,modelId,points,version:id?version:undefined}
  let url=id?path:floorPath(props.floorId)+'/spaces',method=id?'PUT':'POST',body=JSON.stringify(space)
  if(action==='delete'){url=path+'?version='+version;method='DELETE';body=''}
  else if(action==='lock'){url=path+'/lock?version='+version+'&locked='+!d.locked;method='PUT';body=''}
  else if(moving.value){
    url=path+'/move';method='POST'
    body=JSON.stringify({floorId:props.floorId,space,versions:Object.fromEntries(members.value.map(r=>[r.placement.assetId,r.placement.version]))})
  }
  saving.value=true;error.value=notice.value=''
  try{
    const res=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body||undefined})
    if(!res.ok)throw Error(res.status===409?'ตรวจสอบพื้นที่ทับกัน กลุ่มอุปกรณ์ หรือโหลดข้อมูลล่าสุด':res.status===423?'พื้นที่หรือทรัพย์สินถูกล็อก':'ตรวจสอบข้อมูลและขอบเขตพื้นที่ ('+res.status+')')
    dirty.value=true
    choose()
    await load()
    notice.value=action==='delete'?'ลบขอบเขตแล้ว · ทรัพย์สินยังอยู่ที่เดิม':'บันทึก '+d.code+' แล้ว'
  }catch(e){error.value=e instanceof Error?e.message:'เชื่อมต่อระบบไม่ได้'}
  finally{saving.value=false}
}
</script>
<template>
<button class="primary" :disabled="disabled" @click="open"><Pencil/>จัดผังพื้นที่</button>
<dialog ref="modal" aria-label="จัดผังพื้นที่" @cancel.prevent="close" @close="dirty&&emit('closed')" @keydown.stop>
<div class="head"><div><strong>จัดผังพื้นที่</strong> · {{label}}</div>
<button :disabled="saving" @click="close"><X/>กลับแปลน 3D</button></div>
<div class="layout">
<div class="board">
<div class="tools">
<button :disabled="saving" :aria-pressed="tool==='pick'" @click="mode('pick')">เลือก / ย้าย</button>
<button :disabled="saving" :aria-pressed="tool==='room'" @click="mode('room')"><Square/>วาดห้อง</button>
<button :disabled="saving" :aria-pressed="tool==='zone'" @click="mode('zone')"><Layers/>วาด Zone</button>
<label v-if="modelBackground" class="check"><input type="checkbox" v-model="showModel"> แปลน GLB</label>
<label>สแนป <select v-model.number="step"><option :value="0">อิสระ</option><option v-for="cm in [5,10,25,50,100]" :key="cm" :value="cm/100">{{cm}} ซม.</option></select></label>
</div>
<svg class="plan-canvas" ref="svg" :viewBox="viewBox" :class="{drawing:tool!=='pick'}" @pointerdown="start" @pointermove="move"
 @pointerup="end" @pointercancel="end" @lostpointercapture="end">
<defs><pattern id="floor-dots" :x="-grid/2" :y="-grid/2" patternUnits="userSpaceOnUse" :width="grid" :height="grid">
<circle :cx="grid/2" :cy="grid/2" :r="unit*.048" fill="#b6c7dc"/></pattern></defs>
<rect :x="-size.width/2" :y="-size.depth/2" :width="size.width" :height="size.depth" fill="white"/>
<image v-if="showModel&&modelBackground" :href="modelBackground" :x="-size.width/2" :y="-size.depth/2"
 :width="size.width" :height="size.depth" preserveAspectRatio="none" pointer-events="none"/>
<rect :x="-size.width/2" :y="-size.depth/2" :width="size.width" :height="size.depth"
 fill="url(#floor-dots)" stroke="#7990ad" :stroke-width="unit*.08"/>
<path :d="'M '+(-size.width/2)+' 0 H '+size.width/2+' M 0 '+(-size.depth/2)+' V '+size.depth/2" stroke="#c0d2e7" :stroke-width="unit*.05"/>
<g v-for="s in displayRows" :key="s.id">
<polygon :data-space="s.id" :points="pts(s)" :fill="s.color||'#2466cf'" :fill-opacity="s.id===draft?.id ? .2 : .1"
 :stroke="s.id===draft?.id&&conflict?'#d42e44':s.color||'#2466cf'" :stroke-width="unit*(s.id===draft?.id ? .19 : .1)"
 :stroke-dasharray="s.layer==='LOGICAL'?unit*.55+' '+unit*.29:undefined"/>
<text :x="center(s.points).x" :y="center(s.points).z" :font-size="unit*.83" text-anchor="middle" fill="#143760">{{s.locked?'🔒 ':''}}{{s.code}}</text>
<text :x="center(s.points).x" :y="center(s.points).z+unit" :font-size="unit*.69" text-anchor="middle" fill="#35516e">{{s.name.slice(0,24)}}</text>
</g>
<g v-for="m in markers" :key="m.code" pointer-events="none"><circle :cx="m.x" :cy="m.z" :r="unit*.27" :fill="m.locked?'#be5620':'#132f52'" stroke="white" :stroke-width="unit*.07"/>
<text :x="m.x+unit*.4" :y="m.z-unit*.28" :font-size="unit*.54" fill="#405d78">{{m.code}}</text></g>
<g v-if="draft&&!draft.locked&&measure">
<circle v-for="(pt,i) in draft.points" :key="i" :cx="pt.x" :cy="pt.z" :r="unit*.43" :data-space="draft.id" :data-corner="i" fill="white" stroke="#085ecf" :stroke-width="unit*.14"/>
</g>
</svg>
<div class="hint">{{tool==='pick'?'ลากพื้นที่เพื่อย้าย · ลากจุดมุมเพื่อปรับขนาด':'กดค้างแล้วลากจากมุมหนึ่งไปมุมตรงข้าม'}}<b>{{size.width}} × {{size.depth}} ม.</b></div>
</div>
<div class="side">
<label>พื้นที่บนชั้น ({{rows.length}})
<select :value="draft?.id||''" :disabled="saving" @change="fromMenu">
<option value="">เลือกพื้นที่</option><option v-for="s in rows" :key="s.id" :value="s.id">{{s.code}} · {{s.name}} {{s.locked?'(ล็อก)':''}}</option>
</select></label>
<template v-if="draft">
<div class="info"><strong>{{draft.layer==='PHYSICAL'?'ห้อง / พื้นที่':'Zone'}}</strong>
<b v-if="measure">{{+measure.width.toFixed(3)}} × {{+measure.depth.toFixed(3)}} ม.</b></div>
<div>จุดทรัพย์สินในขอบเขต {{covered}} ชิ้น</div>
<form @submit.prevent="commit('save')">
<fieldset :disabled="saving||draft.locked">
<div class="pair">
<label>รหัส<input v-model="draft.code" maxlength="40" required></label>
<label>สีพื้นที่<input type="color" :value="draft.color||'#2466cf'" @input="setColor"></label>
</div>
<label>ชื่อพื้นที่<input required v-model="draft.name" maxlength="150" placeholder="เช่น ห้องหัวหน้า"></label>
<template v-if="draft.layer==='PHYSICAL'">
<label>ประเภท<select v-model="draft.type" @change="typeChanged">
<option v-for="key in Object.keys(types).filter(k=>k!=='ZONE')" :key="key" :value="key">{{types[key]}}</option>
</select></label>
<label class="check"><input type="checkbox" v-model="draft.showWall">แสดงผนัง</label>
<label v-if="draft.showWall">ความสูงผนัง (ม.)<input required type="number" min=".001" step=".001" v-model.number="draft.wallHeight"></label>
</template>
<div class="pair"><button type="button" @click="rotate(-15)">หมุน −15°</button><button type="button" @click="rotate(90)"><RotateCw/>90°</button></div>
<label v-if="canCarry" class="check"><input type="checkbox" v-model="carry">ย้ายพร้อมทรัพย์สิน {{members.length}} ชิ้น</label>
<div v-else-if="members.length">เปลี่ยนเฉพาะขอบเขต · ทรัพย์สินอยู่ที่เดิม</div>
<button class="primary" :disabled="!!conflict||!draft.name.trim()||!draft.code.trim()">บันทึกพื้นที่</button>
</fieldset>
</form>
<div class="tools">
<button :disabled="saving" @click="choose()">ยกเลิก</button>
<button v-if="draft.id" :disabled="saving" @click="discard()&&commit('lock')"><LockOpen v-if="draft.locked"/><Lock v-else/>{{draft.locked?'ปลดล็อก':'ล็อก'}}</button>
<button v-if="draft.id&&!draft.locked" class="danger" :disabled="saving" @click="commit('delete')"><Trash2/>ลบ</button>
</div>
</template>
<p v-else>เลือกวาดห้องสำหรับพื้นที่จริง หรือวาด Zone เพื่อแบ่งพื้นที่รับผิดชอบที่ซ้อนกับห้องได้</p>
<div v-if="modelError" role="status">แสดงแปลน GLB ไม่สำเร็จ</div>
<div role="alert" class="danger" v-if="error||conflict">{{error||conflict}}</div>
<div role="status" v-if="saving||notice">{{saving?'กำลังประมวลผล…':notice}}</div>
</div></div>
</dialog>
</template>
<style scoped>
dialog{width:min(1440px,97vw);max-width:97vw;padding:0;max-height:95dvh;overflow:auto}
.head,.tools,.hint,.info,.check{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.head,.hint,.info{justify-content:space-between}
.head{padding:10px 20px;border-bottom:1px solid #dce6f1}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 310px}
.board{background:#f1f6fc;display:flex;flex-direction:column;min-width:0}
.board .tools,.hint{padding:12px 16px;color:#485f7a;font-size:14px}
.board .tools button svg{width:18px;height:18px;flex:none}
.board .tools label{margin-left:auto}
.tools button[aria-pressed=true]{background:#085ecf;color:white}
.board .plan-canvas{width:100%;height:54vh;min-height:320px;flex:1 0 auto;touch-action:none;user-select:none}
.board .plan-canvas text{pointer-events:none}
polygon{cursor:move}
[data-corner]{cursor:nwse-resize}
svg.drawing,svg.drawing *{cursor:crosshair}
.side{padding:18px;font-size:14px;max-height:80dvh;overflow:auto}
.side,fieldset{display:grid;gap:12px;align-content:start;min-width:0}
fieldset{border:0;padding:0;margin:0}
select,.side input{font:inherit;background:white;color:inherit;border:1px solid #c9d7e8;border-radius:8px;padding:8px}
.side select{display:block;width:100%;margin-top:5px}
.check input{width:auto;margin:0}
input[type=color]{height:40px;padding:3px}
.info{background:#eef5ff;border-radius:8px;padding:10px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pair button{background:#edf4ff;color:#085ecf}
@media(max-width:800px){.layout{grid-template-columns:1fr}.board .plan-canvas{height:37vh;min-height:230px}.side{max-height:none}.head{padding:8px}}
</style>
