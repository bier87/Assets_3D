<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import RoomPlan from './RoomPlan.vue'
import {layout,type Space} from './floorLayout'
import {kinds,nextPose,overlaps,type Kind,type RoomPose} from './roomPlan'
import type {Level} from './buildingLayout'

const props=defineProps<{floor:Level,rooms:Space[],start:string,sources:{floor:Level,rooms:Space[]}[]}>()
const emit=defineEmits<{close:[],saved:[]}>()
type Draft={id:string,code:string,name:string,spaceType:Kind,planLocked:boolean,roomPose:RoomPose,count:number}
let serial=0
function drafts(rooms:Space[],copy=false):Draft[]{
  return layout(rooms).map(({room,pose})=>({
    id:copy?'new:'+serial++:room.id,code:room.code,name:room.name,
    spaceType:room.spaceType??'ROOM',planLocked:!copy&&!!room.planLocked,
    roomPose:{...pose},count:copy?0:room.count
  }))
}
const list=ref(drafts(props.rooms))
const original=new Map(list.value.map(r=>[r.id,JSON.stringify(r)]))
const selected=ref(list.value.find(r=>r.id===props.start)?.id??list.value[0]?.id??'')
const current=computed(()=>list.value.find(r=>r.id===selected.value))
const peers=computed(()=>list.value.filter(r=>r.id!==selected.value))
const changed=computed(()=>list.value.filter(r=>original.get(r.id)!==JSON.stringify(r)||props.rooms.some(a=>a.id===r.id&&!a.roomPose)))
const dialog=ref<HTMLDialogElement>(),busy=ref(false),error=ref(''),source=ref('')
const undo=ref<string[]>([]),redo=ref<string[]>([])
function snapshot(){return JSON.stringify({items:list.value,id:selected.value})}
function checkpoint(){
  if(undo.value.at(-1)!==snapshot())undo.value.push(snapshot())
  if(undo.value.length>80)undo.value.shift()
  redo.value=[]
}
function restore(from:string[],to:string[]){
  let raw=from.pop()
  while(raw&&raw===snapshot())raw=from.pop()
  if(!raw)return
  to.push(snapshot())
  const state=JSON.parse(raw)
  list.value=state.items
  selected.value=state.id
}
function add(type:Kind){
  checkpoint()
  const id='new:'+serial++
  const prefix=type==='ROOM'?'R':'Z'
  let n=1
  while(list.value.some(r=>r.code===prefix+n))n++
  list.value.push({id,code:prefix+n,name:kinds[type]+' '+n,spaceType:type,planLocked:false,
    roomPose:nextPose(list.value.map(r=>r.roomPose)),count:0})
  selected.value=id
}
function copy(){
  const from=props.sources.find(s=>s.floor.id===source.value)
  if(!from||list.value.length)return
  checkpoint()
  list.value=drafts(from.rooms,true)
  selected.value=list.value[0]?.id??''
}
const issue=computed(()=>{
  const codes=new Set<string>()
  for(const [i,r] of list.value.entries()){
    const code=r.code.trim().toUpperCase()
    if(!code||!r.name.trim()||codes.has(code))return 'กรุณากรอกชื่อและรหัสให้ครบ โดยรหัสต้องไม่ซ้ำกัน'
    codes.add(code)
    const p=r.roomPose
    if(!Object.values(p).every(Number.isFinite)||p.width<=0||p.depth<=0||p.rotationY<0||p.rotationY>360)return 'ตรวจสอบขนาดและพิกัด '+code
    const other=list.value.slice(0,i).find(a=>overlaps(a.roomPose,p))
    if(other)return code+' ซ้อนกับ '+other.code+' · กรุณาแยกพื้นที่ก่อนบันทึก'
  }
  return ''
})
function close(){
  if(!busy.value&&(!changed.value.length||confirm('ออกโดยไม่บันทึกผังชั้น?')))emit('close')
}
async function save(){
  if(busy.value||issue.value||!changed.value.length)return
  error.value=''
  busy.value=true
  try{
    const changes=changed.value.map(({id,count,...space})=>({
      id:original.has(id)?id:null,space:{...space,parentId:props.floor.id}
    }))
    // Older deployments can persist one ordinary room through the original API.
    const one=changes[0]
    const legacy=props.rooms.some(r=>r.spaceType===undefined)
    const simple=legacy&&changes.length===1&&one.space.spaceType==='ROOM'&&!one.space.planLocked&&one.id
    const url=simple?'/api/locations/placed/room/'+one.id:'/api/locations/floors/'+props.floor.id+'/layout'
    const res=await fetch(url,{
      method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(simple?one.space:{changes})})
    if(!res.ok)throw Error()
    emit('saved')
  }catch{error.value='บันทึกไม่ได้ ตรวจสอบรหัสซ้ำ สถานะล็อก และเวอร์ชัน Backend'}
  finally{busy.value=false}
}
onMounted(()=>dialog.value?.showModal())
</script>
<template>
<dialog ref="dialog" @cancel.prevent="close" aria-label="จัดผังชั้น">
<form @submit.prevent="save">
<header><h2>จัดผังชั้น · {{floor.code}} {{floor.name}}</h2>
<button type="button" :disabled="!undo.length||busy" @click="restore(undo,redo)">ย้อนกลับ</button>
<button type="button" :disabled="!redo.length||busy" @click="restore(redo,undo)">ทำซ้ำ</button></header>
<fieldset :disabled="busy">
<nav>
<button type="button" @click="add('ROOM')">＋ ห้อง</button>
<button type="button" @click="add('OPEN_AREA')">＋ พื้นที่พนักงาน</button>
<template v-if="!list.length && sources.length">
<select v-model="source" aria-label="ชั้นต้นแบบ"><option value="">เลือกชั้นต้นแบบ</option>
<option v-for="s in sources" :key="s.floor.id" :value="s.floor.id">{{s.floor.code}} · {{s.floor.name}}</option></select>
<button type="button" :disabled="!source" @click="copy">คัดลอกผังโดยไม่รวมทรัพย์สิน</button>
</template>
</nav>
<p v-if="rooms.some(r=>!r.roomPose)">พื้นที่ที่ยังไม่มีพิกัดจะแสดงที่ตำแหน่งตัวอย่าง ตรวจสอบก่อนบันทึก</p>
<template v-if="current">
<nav>
<select v-model="selected" aria-label="เลือกพื้นที่">
<option v-for="r in list" :key="r.id" :value="r.id">{{r.code}} · {{r.name}} ({{r.count}})</option>
</select>
<label>รหัส<input required maxlength="40" v-model="current.code" @focus="checkpoint"></label>
<label>ชื่อพื้นที่<input required maxlength="150" v-model="current.name" @focus="checkpoint"></label>
<select aria-label="ประเภทพื้นที่" v-model="current.spaceType" @focus="checkpoint"><option v-for="(name,key) in kinds" :key="key" :value="key">{{name}}</option></select>
<label><input type="checkbox" v-model="current.planLocked" @click="checkpoint"> ล็อกตำแหน่ง</label>
</nav>
<RoomPlan :key="current.id" editable v-model="current.roomPose" :rooms="peers" :code="current.code" :floor="floor.pose"
 :locked="current.planLocked" :space-type="current.spaceType" @pick="selected=$event" @checkpoint="checkpoint"/>
</template>
<p v-else>เริ่มด้วยการเพิ่มห้องหรือพื้นที่ทำงานของพนักงาน</p>
</fieldset>
<footer><span role="alert">{{issue||error}}</span>
<button type="button" :disabled="busy" @click="close">ยกเลิก</button>
<button class="primary" :disabled="busy||!!issue||!changed.length">บันทึกผัง ({{changed.length}})</button></footer>
</form>
</dialog>
</template>
<style scoped>
dialog{width:min(1150px,96vw);max-height:94dvh;overflow:auto}
fieldset{border:0;padding:0;margin:0;min-width:0}
header,footer,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0}
h2,span{margin:0 auto 0 0}
label{display:flex;align-items:center;gap:6px}
input,select{width:auto;max-width:200px;padding:8px;border:1px solid #bbcddd;border-radius:7px;background:white;color:#12345a;font:inherit}
span,p{color:#954221}
</style>
