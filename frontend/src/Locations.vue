<script setup lang="ts">
import RoomPlan from './RoomPlan.vue'
import FloorEditor from './FloorEditor.vue'
import {initialRoom,type RoomPose,type Kind as SpaceKind,kinds,overlaps,enclosed} from './roomPlan'
import {defaults,metres,overlap,type Pose} from './floors'
import ModelLink from './ModelLink.vue' 
import {ref,computed,onMounted,defineAsyncComponent} from 'vue'
import {Maximize,Building2,Layers,DoorOpen,Plus,Pencil,Trash2,Box,RefreshCw} from 'lucide-vue-next'
import {buildingLayout} from './buildingLayout'
const overview=ref<'building'|'floor'|'full'|null>(null)
const floorWorkspace=ref(false)
const FloorWorkspace=defineAsyncComponent(()=>import('./FloorWorkspace.vue'))
const BuildingFullscreen=defineAsyncComponent(()=>import('./BuildingFullscreen.vue'))
const FloorView=defineAsyncComponent(()=>import('./FloorView.vue'))
type Kind='building'|'floor'|'room'
type Row={spaceType?:SpaceKind|null,planLocked?:boolean|null,roomPose?:RoomPose|null,pose?:Pose|null,modelId?:string|null,kind:Kind,id:string,code:string,name:string,parentId:string|null,count:number}
const emit=defineEmits<{open:[id:string,label:string]}>()
const props=defineProps<{floorMode:boolean}>()
const levels:Kind[]=props.floorMode?['building','floor']:['building','floor','room']
const labels={building:'อาคาร',floor:'ชั้น',room:'พื้นที่'}
const icons={building:Building2,floor:Layers,room:DoorOpen}
const units={building:'ชั้น',floor:'พื้นที่',room:'ทรัพย์สิน'}
const rows=ref<Row[]>([]), chosen=ref({building:'',floor:'',room:''})
const loading=ref(true), problem=ref(''), busy=ref(false), error=ref('')
const dialog=ref<HTMLDialogElement>(), kind=ref<Kind>('building'), target=ref<Row>(), remove=ref(false)
const code=ref(''),name=ref('')
function parent(k:Kind){return k==='building'?null:k==='floor'?chosen.value.building:chosen.value.floor}
function items(k:Kind){return rows.value.filter(r=>r.kind===k && r.parentId===parent(k))}
const displayFloors=computed(()=>items('floor').sort((a,b)=>
  (b.pose?.floorNumber??-Infinity)-(a.pose?.floorNumber??-Infinity)))
const editing=ref(false),spaceType=ref<SpaceKind>('ROOM'),locked=ref(false)
function editPlan(id:string){
  if(id)chosen.value.room=id
  overview.value=null
  editing.value=true
}
const roomPose=ref(initialRoom()), formVersion=ref(0)
const peers=computed(()=>items('room').filter(r=>r.id!==target.value?.id))
const collision=computed(()=>kind.value==='room'&&!remove.value&&peers.value.some(a=>a.roomPose&&overlaps(roomPose.value,a.roomPose)))
const selectedBuilding=computed(()=>items('building').find(r=>r.id===chosen.value.building))
const storeys=computed(()=>buildingLayout(items('floor'),props.floorMode?[]:rows.value.filter(r=>r.kind==='room')))
function enterRoom(id:string){
  if(props.floorMode){
    overview.value=null
    chosen.value.floor=id
    emit('open',id,trail.value)
    return
  }
  const room=rows.value.find(r=>r.kind==='room'&&r.id===id)
  if(!room?.parentId)return
  overview.value=null
  chosen.value.floor=room.parentId
  chosen.value.room=id
  emit('open',id,trail.value)
}
const selectedFloor=computed(()=>items('floor').find(r=>r.id===chosen.value.floor))
const pose=ref(defaults([]))
const conflicts=computed(()=>overlap(items('floor'),pose.value,target.value?.id))
const duplicate=computed(()=>kind.value==='floor' && !remove.value && items('floor').some(r=>r.id!==target.value?.id && r.pose?.floorNumber===pose.value.floorNumber))
const nextLevel=computed(()=>metres(Number(pose.value.elevation)+Number(pose.value.floorHeight)))
const stale=computed(()=>rows.value.some(r=>r.kind==='floor' && !r.pose))
function reconcile(){
  for(const k of levels){
    const list=items(k)
    if(!list.some(r=>r.id===chosen.value[k]))chosen.value[k]=list[0]?.id??''
  }
}
function select(r:Row){chosen.value[r.kind]=r.id;reconcile()}
const trail=computed(()=>levels.map(k=>items(k).find(r=>r.id===chosen.value[k])?.name).filter(Boolean).join(' / '))
async function load(){
  loading.value=true
  problem.value=''
  try{
    const res=await fetch('/api/locations')
    if(!res.ok)throw Error()
    rows.value=await res.json()
    reconcile()
  }catch{problem.value='โหลดข้อมูลพื้นที่ไม่ได้ โปรดตรวจสอบว่า Backend อัปเดตแล้ว'}
  finally{loading.value=false}
}
onMounted(load)
defineExpose({load})
function form(k:Kind,r?:Row,del=false){
  kind.value=k;target.value=r;remove.value=del
  code.value=r?.code??'';name.value=r?.name??'';error.value=''
  if(k==='floor')pose.value=defaults(items('floor'),r)
  if(k==='room'){
    spaceType.value=r?.spaceType??'ROOM'
    locked.value=!!r?.planLocked
    roomPose.value={...(r?.roomPose??initialRoom())}
    formVersion.value++
  }
  dialog.value?.showModal()
}
async function submit(){
  if(busy.value||collision.value||duplicate.value||(!remove.value&&kind.value==='floor'&&stale.value))return
  busy.value=true
  error.value=''
  try{
    const k=kind.value, id=target.value?.id
    if(k==='room'&&!remove.value&&(spaceType.value!=='ROOM'||locked.value)&&rows.value.some(r=>r.kind==='room'&&r.spaceType===undefined)){
      error.value='อัปเดต Backend ก่อนบันทึกประเภทพื้นที่หรือสถานะล็อก'
      return
    }
    const res=await fetch('/api/locations/'+(k==='room'&&!remove.value?'placed/':'')+k+(id?'/'+id:''),{
      method:remove.value?'DELETE':id?'PUT':'POST',headers:{'Content-Type':'application/json'},
      body:remove.value?undefined:JSON.stringify({code:code.value.trim(),name:name.value.trim(),parentId:parent(k),spaceType:k==='room'?spaceType.value:undefined,planLocked:k==='room'?locked.value:undefined,roomPose:k==='room'?roomPose.value:undefined,pose:k==='floor'?pose.value:undefined})
    })
    if(!res.ok){
      error.value=k==='room'&&!remove.value&&[404,405].includes(res.status)?'ไม่พบห้องหรือ API พิกัดห้อง โปรดโหลดใหม่และตรวจสอบเวอร์ชัน Backend':res.status===409?(remove.value?'พื้นที่นี้ยังมีข้อมูลอยู่':'รหัสหรือลำดับชั้นซ้ำ หรือไม่พบพื้นที่หลัก'):'บันทึกไม่ได้ กรุณาตรวจสอบข้อมูล'
      return
    }
    if(!id)chosen.value[k]=(await res.json()).id
    dialog.value?.close()
    await load()
  }catch{error.value='เชื่อมต่อระบบไม่ได้ กรุณาตรวจสอบรายการก่อนทำซ้ำ'}
  finally{busy.value=false}
}
</script>
<template>
<section class="panel places">
<div class="bar"><strong>{{trail||'โครงสร้างพื้นที่'}}</strong><button :disabled="loading" aria-label="โหลดพื้นที่ใหม่" @click="load"><RefreshCw/></button></div>
<div v-if="loading" class="empty">กำลังโหลดพื้นที่…</div>
<div v-else-if="problem" class="empty" role="alert">{{problem}}<button @click="load">ลองอีกครั้ง</button></div>
<div v-else class="columns" :class="{pair:floorMode}">
<section v-for="k in levels" :key="k">
<div class="heading"><component :is="icons[k]" :size="20"/>{{labels[k]}} ({{items(k).length}})
<button :disabled="parent(k)===''" @click="form(k)"><Plus/>เพิ่ม{{labels[k]}}</button></div>
<p v-if="k==='floor' && stale" class="danger">อัปเดต Backend เพื่อบันทึกพิกัดชั้น</p>
<p v-if="!items(k).length">{{parent(k)===''?'เลือก'+(k==='floor'?'อาคาร':'ชั้น')+'ก่อน':'ยังไม่มี'+labels[k]}}</p>
<div v-for="r in (k==='floor'?displayFloors:items(k))" :key="r.id" class="entry" :class="{active:chosen[k]===r.id}">
<div class="details"><button class="row" :aria-pressed="chosen[k]===r.id" @click="select(r)">
<strong>{{r.code}}</strong>{{r.name}}<div v-if="r.spaceType">{{kinds[r.spaceType]}} {{r.planLocked?' · ล็อกแล้ว':''}}</div>
<template v-if="r.pose">
<div>ลำดับ {{r.pose.floorNumber}}</div>
<div v-if="r.pose.elevation==null" class="note">ยังไม่ได้กำหนดระดับพื้น</div>
<template v-else>
<div>ระดับ {{r.pose.elevation}} ม. · สูง {{r.pose.floorHeight}} ม.</div>
<div>X {{r.pose.positionX}} · Z {{r.pose.positionZ}} ม. · {{r.pose.rotationY}}°</div>
</template>
</template>
<div v-if="r.roomPose">X {{r.roomPose.positionX}} · Y {{r.roomPose.positionY}} · Z {{r.roomPose.positionZ}} ม. · {{r.roomPose.rotationY}}°</div>
<div v-else-if="k==='room'" class="note">ยังไม่ได้ระบุตำแหน่ง</div>
<div v-if="!floorMode||k!=='floor'">{{r.count}} {{units[k]}}</div>
</button>
<ModelLink v-if="enclosed(r.spaceType)||r.modelId" :target="k" :id="r.id" :label="r.code+' · '+r.name" :model-id="r.modelId" @changed="load"/></div>
<button :aria-label="'แก้ไข '+r.code" @click="form(k,r)"><Pencil/></button>
<button class="danger" :aria-label="'ลบ '+r.code" :disabled="r.count>0 || r.id==='default-office'" :title="r.count?'มีข้อมูลอยู่ในพื้นที่':r.id==='default-office'?'ห้องเริ่มต้น':'ลบ'" @click="form(k,r,true)"><Trash2/></button>
</div>
<button v-if="floorMode && k==='floor' && selectedFloor" class="primary" @click="emit('open',selectedFloor.id,trail)"><Box/>เปิดแปลนชั้น 3D</button>
<button v-if="floorMode && k==='floor' && selectedFloor" @click="floorWorkspace=true"><Maximize/>เปิดแปลนชั้น 3D (Full Screen)</button>
<button v-if="k==='building' && selectedBuilding" class="primary" @click="overview='building'"><Building2/>ภาพรวมอาคาร 3D</button>
<button v-if="k==='building' && selectedBuilding" @click="overview='full'"><Maximize/>ภาพรวมอาคาร 3D (Full Screen)</button>
<template v-if="!floorMode">
<button v-if="k==='floor' && selectedFloor" @click="editPlan(chosen.room)"><Pencil/>จัดผังชั้น</button>
<button v-if="k==='floor' && selectedFloor" class="primary" @click="overview='floor'"><Layers/>ภาพรวมชั้น 3D</button>
<button v-if="k==='room' && chosen.room" class="primary" @click="emit('open',chosen.room,trail)"><Box/>เปิดพื้นที่ 3D</button>
</template>
</section>
</div>
</section>
<FloorEditor v-if="editing && selectedFloor" :floor="selectedFloor" :rooms="items('room')" :start="chosen.room"
 :sources="storeys.filter(s=>s.floor.id!==chosen.floor && s.rooms.length)" @close="editing=false" @saved="editing=false;load()"/>
<FloorWorkspace v-if="floorWorkspace && selectedBuilding && selectedFloor" :building="selectedBuilding.name" :floors="storeys.map(l=>l.floor)" :floor="selectedFloor" @switch="chosen.floor=$event" @close="floorWorkspace=false;load()"/>
<BuildingFullscreen v-if="overview==='full' && selectedBuilding" :key="selectedBuilding.id" :building="selectedBuilding" :buildings="items('building')" :levels="storeys" :floor-mode="floorMode"
 @switch="chosen.building=$event;reconcile()" @close="overview=null" @open="enterRoom"/>
<FloorView v-if="overview==='building' && selectedBuilding" :floor="selectedBuilding" :levels="storeys" :floor-mode="floorMode"
 @close="overview=null" @open="enterRoom"/>
<FloorView v-else-if="overview==='floor' && selectedFloor" :floor="selectedFloor" :rooms="items('room')" @edit="editPlan"
 @close="overview=null" @open="enterRoom"/>
<dialog :class="{roomForm:kind==='room'&&!remove,floorForm:kind==='floor'&&!remove}" ref="dialog" @cancel="busy && $event.preventDefault()">
<form @submit.prevent="submit">
<h2>{{remove?'ลบ':target?'แก้ไข':'เพิ่ม'}}{{labels[kind]}}</h2>
<div v-if="remove">ยืนยันลบ {{code}} · {{name}} หรือไม่?</div>
<template v-else>
<label>รหัส{{labels[kind]}}<input required autofocus maxlength="40" v-model="code"></label>
<label>ชื่อ{{labels[kind]}}<input required maxlength="150" v-model="name"></label>
<template v-if="kind==='room'">
<div>{{selectedFloor?.name}} · <span v-if="!target?.roomPose">ขนาดและพิกัดเริ่มต้นเป็นตัวอย่าง โปรดตรวจสอบก่อนบันทึก</span></div>
<label>ประเภทพื้นที่ <select v-model="spaceType"><option v-for="(label,key) in kinds" :key="key" :value="key">{{label}}</option></select></label>
<label><input type="checkbox" v-model="locked"> ล็อกตำแหน่ง</label>
<RoomPlan :locked="locked" :space-type="spaceType" v-model="roomPose" :key="formVersion" :rooms="peers" :code="code" :floor="selectedFloor?.pose"/>
</template>
<template v-if="kind==='floor'">
<div v-if="stale" class="danger">กรุณา Build Backend ใหม่ก่อนบันทึกชั้น</div>
<div class="fields">
<label>ลำดับชั้น<input type="number" required min="-9999" max="9999" step="1" v-model.number="pose.floorNumber"></label>
<label>ความสูงระหว่างชั้น (ม.)<input type="number" required min="0.001" max="999999999.999" step="0.001" v-model.number="pose.floorHeight"></label>
<label>ระดับพื้น Y (ม.)<input type="number" required step="0.001" v-model.number="pose.elevation"></label>
<label>หมุนรอบแกน Y (°)<input type="number" required min="0" max="360" step="0.001" v-model.number="pose.rotationY"></label>
<label>ตำแหน่ง X (ม.)<input type="number" required step="0.001" v-model.number="pose.positionX"></label>
<label>ตำแหน่ง Z (ม.)<input type="number" required step="0.001" v-model.number="pose.positionZ"></label>
</div>
<div class="summary">อ้างอิงจากจุดกำเนิดอาคาร · ระดับพื้นชั้นถัดไป <strong>{{nextLevel}} ม.</strong>
<div v-if="target?.pose?.elevation==null">ค่าเริ่มต้นเป็นค่าประมาณ โปรดตรวจสอบก่อนบันทึก</div>
<div>การเปลี่ยนค่านี้จะไม่ขยับชั้นอื่น</div></div>
<div v-if="duplicate" role="alert" class="danger">ลำดับชั้นนี้มีอยู่แล้วในอาคาร</div>
<div v-else-if="conflicts.length" class="note">ช่วงความสูงซ้อนกับ {{conflicts.join(', ')}} โปรดตรวจสอบก่อนบันทึก</div>
</template>
</template>
<div class="danger" role="alert" v-if="error">{{error}}</div>
<div class="actions"><button type="button" :disabled="busy" @click="dialog?.close()">ยกเลิก</button>
<button :class="remove?'remove':'primary'" :disabled="busy||collision||duplicate||(!remove&&kind==='floor'&&stale)||!code.trim()||!name.trim()">{{remove?'ยืนยันลบ':'บันทึก'}}</button></div>
</form>
</dialog>
</template>
<style scoped>
.roomForm{width:min(980px,96%)}
.roomForm form{gap:10px}
.floorForm{width:min(560px,94%)}
.floorForm form{gap:12px}
.fields{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
.fields input{min-width:0}
.summary{background:#eef6ff;padding:12px;border-radius:10px;font-size:14px}
.note,.row .note{color:#915300}
@media(max-width:440px){.fields{grid-template-columns:1fr}}

.details{flex:1;min-width:0}.details .row{width:100%}
.bar,.heading,.entry{display:flex;align-items:center;gap:6px;overflow-wrap:anywhere}
.bar{justify-content:space-between}
.columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid #dde5ef}
@media(min-width:901px){.columns.pair{grid-template-columns:1fr 1fr}}
.columns section{padding:16px;border-right:1px solid #dde5ef;min-height:320px}
.heading{font-weight:600;margin-bottom:12px}
.heading button{margin-left:auto;background:#edf5ff;color:#085ecf}
.entry{border:1px solid #e3eaf4;border-radius:10px;padding:4px;margin-bottom:10px}
.entry.active{background:#eff6ff;border-color:#468dea}
.entry button{background:transparent;padding:8px}
.entry .row{flex:1;display:grid;justify-content:start;gap:2px;min-width:0;text-align:left}
.row div,p{font-size:13px;color:#546881}
@media(max-width:950px){.columns{grid-template-columns:100%}.columns section{min-height:0;border-top:1px solid #dde5ef;padding:12px}}
</style>
