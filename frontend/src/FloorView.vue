<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount,computed} from 'vue'
import {X,Box,Scan,Map as MapIcon} from 'lucide-vue-next'
import {searchAssets,type LocatedAsset} from './assetSearch'
import {floorScene} from './floorScene'
import type {Space} from './floorLayout'
import type {Storey} from './buildingLayout'
const props=defineProps<{floor:Space,floorMode?:boolean,rooms?:Space[],levels?:Storey[]}>()
const rooms=computed(()=>props.levels?.flatMap(l=>l.rooms)??props.rooms??[])
const sections=computed(()=>props.levels??[{floor:props.floor,rooms:rooms.value,pose:null,estimated:false,conflicts:[]}])
const outside=ref(props.levels?.length===0)
const gap=ref(0)
const hidden=ref<string[]>([])
const alpha=ref<Record<string,number>>(Object.fromEntries((props.levels??[]).map(l=>[l.floor.id,100])))
const mode=ref<'stack'|'outside'|'glass'>('stack')
const locked=ref(false)
const hasExterior=ref(false)
function changeMode(){
  structure.value=assets.value=true
  scene?.visibility(true,true)
  selected.value=''
  hidden.value=[]
  gap.value=0
  scene?.filter([])
  scene?.separate(0)
  scene?.exterior(mode.value!=='stack',mode.value==='outside')
}
function useStack(){
  if(props.floorMode&&mode.value!=='stack'){
    mode.value='stack'
    scene?.exterior(false)
  }
}
function applyFilter(){
  selected.value=''
  scene?.filter(hidden.value)
  scene?.fit()
}
function toggleLevel(id:string){
  useStack()
  hidden.value=hidden.value.includes(id)?hidden.value.filter(k=>k!==id):[...hidden.value,id]
  applyFilter()
}
function explode(value:number){
  useStack()
  gap.value=value
  selected.value=''
  if((props.levels?.length??0)-hidden.value.length<2)hidden.value=[]
  scene?.filter(hidden.value)
  scene?.separate(value)
}
function reset(){
  locked.value=false
  scene?.lockPivot(false)
  useStack()
  query.value='' 
  hidden.value=[]
  outside.value=false
  structure.value=assets.value=true
  visibility()
  for(const id of Object.keys(alpha.value)){
    if(alpha.value[id]!==100)scene?.opacity(id,100)
    alpha.value[id]=100
  }
  scene?.exterior(false)
  explode(0)
}
const title=computed(()=>props.levels?'อาคาร':'ชั้น')
function toggleExterior(){
  selected.value=''
  scene?.exterior(outside.value)
}
const emit=defineEmits<{close:[],edit:[id:string],open:[id:string]}>()
const dialog=ref<HTMLDialogElement>(),host=ref<HTMLDivElement>()
const selected=ref(''),ready=ref(false),warnings=ref<string[]>([])
const structure=ref(true),assets=ref(true),error=ref('')
const count=computed(()=>rooms.value.reduce((n,r)=>n+r.count,0))
let scene:ReturnType<typeof floorScene>|undefined
const query=ref('')
const matches=computed(()=>ready.value&&scene?searchAssets(scene.inventory,query.value):[])
const current=computed(()=>selected.value.startsWith('asset:')?scene?.inventory.find(a=>'asset:'+a.assetId===selected.value):undefined)
function locate(a:LocatedAsset){
  useStack()
  if(!scene||!ready.value)return
  selected.value='asset:'+a.assetId
  hidden.value=(props.levels??[]).filter(l=>l.floor.id!==a.floor.id).map(l=>l.floor.id)
  scene.filter(hidden.value)
  if(props.levels){
    alpha.value[a.floor.id]=100
    scene.opacity(a.floor.id,100)
  }
  assets.value=true
  visibility()
  scene.fit(selected.value,false,true)
  query.value=''
}
function focus(id='',top=false){
  if(!ready.value)return
  if(!top&&props.levels?.length)useStack()
  selected.value=id
  if(props.levels && (id||!top)){
    const only=props.levels.find(l=>'floor:'+l.floor.id===id||l.rooms.some(r=>r.id===id))
    hidden.value=only?props.levels.filter(l=>l!==only).map(l=>l.floor.id):[]
    scene?.filter(hidden.value)
  }
  scene?.fit(id,top)
}
function visibility(){
  if(!assets.value&&current.value)focus(props.floorMode?'floor:'+current.value.floor.id:current.value.room.id)
  scene?.visibility(structure.value,assets.value)
}
onMounted(async()=>{
  dialog.value?.showModal()
  try{
    scene=floorScene(host.value!,focus,props.floorMode)
    await scene.load(props.floor,rooms.value,s=>warnings.value.push(s),props.levels)
    hasExterior.value=scene.hasExterior
    if(props.floorMode&&hasExterior.value&&!props.levels?.length){
      mode.value='outside'
      changeMode()
    }
    ready.value=true
  }catch{error.value='เปิดภาพรวมไม่ได้ กรุณาตรวจสอบ WebGL และการเชื่อมต่อ'}
})
onBeforeUnmount(()=>scene?.dispose())
</script>
<template>
<dialog ref="dialog" aria-labelledby="floorTitle" @cancel.prevent="emit('close')">
<div class="head">
<div><span>ภาพรวม{{title}} 3D</span><h2 id="floorTitle">{{floor.code}} · {{floor.name}}</h2></div>
<button aria-label="ปิดภาพรวม" @click="emit('close')"><X/></button>
</div>
<div class="layout">
<div class="stage">
<div class="tools">
<button v-if="!levels" class="primary" @click="emit('edit',current?.room.id??selected)">จัดผังชั้น</button>
<button :disabled="!ready" @click="focus()"><Scan/>ทั้ง{{title}}</button>
<button :disabled="!ready" @click="focus('',true)"><MapIcon/>มุมบน</button>
<label v-if="floorMode && hasExterior">มุมมอง
<select v-model="mode" @change="changeMode">
<option v-if="levels?.length" value="stack">ประกอบจากชั้น</option>
<option value="outside">ภายนอกอาคาร</option>
<option v-if="levels?.length" value="glass">อาคารโปร่งใส</option>
</select></label>
<label v-if="floorMode"><input type="checkbox" v-model="locked" :disabled="!ready" @change="scene?.lockPivot(locked)"> ล็อกจุดหมุน</label>
<label v-if="!floorMode && levels && floor.modelId"><input type="checkbox" v-model="outside" :disabled="!ready||gap>0||hidden.length>0" @change="toggleExterior"> ภายนอกอาคาร</label>
<label><input type="checkbox" v-model="structure" :disabled="!ready||mode==='outside'" @change="visibility"> {{floorMode?'โครงสร้างชั้น':'GLB ชั้นและห้อง'}}</label>
<label><input type="checkbox" v-model="assets" :disabled="!ready||mode==='outside'" @change="visibility"> ทรัพย์สิน</label>
</div>
<div class="explode" v-if="levels?.length">
<button :disabled="!ready||levels.length<2" @click="explode(gap?0:6)">{{gap?'ประกอบกลับ':'แยกชั้น'}}</button>
<label>ระยะเพิ่มต่อชั้น <input type="range" min="0" max="20" step="0.5" :value="gap" :disabled="!ready||levels.length<2" @input="explode(($event.target as HTMLInputElement).valueAsNumber)"></label>
<output>{{gap.toFixed(1)}} ม.</output>
<button :disabled="!ready" @click="reset">คืนค่า</button>
</div>
<div class="canvas"><div ref="host" class="host"></div>
<div class="status" v-if="ready && levels?.length && hidden.length===levels.length">ซ่อนทุกชั้นอยู่ · เลือกชั้นหรือกดทั้งอาคาร</div>
<div class="status" v-else-if="error||!ready||(!(levels?.length??rooms.length)&&!floor.modelId)" role="status">{{error||(!ready?'กำลังประกอบโมเดล…':title+'นี้ยังไม่มีข้อมูลหรือโมเดล')}}</div>
</div>
<div class="hint">ลากเพื่อหมุน · เลื่อนเพื่อซูม · {{floorMode?'ดับเบิลคลิกเพื่อย้ายจุดหมุน':'คลิกห้องเพื่อดูใกล้ขึ้น'}}</div>
</div>
<aside>
<strong v-if="levels">{{levels.length}} ชั้น · </strong><strong v-if="floorMode">{{ready?scene?.inventory.length:'…'}} ทรัพย์สิน</strong>
<strong v-else>{{rooms.length}} พื้นที่ · {{count}} ทรัพย์สิน</strong>
<div class="finder">
<label for="assetQuery">ค้นหาทรัพย์สินใน{{title}}</label>
<input id="assetQuery" type="search" placeholder="รหัสหรือชื่อทรัพย์สิน" v-model="query" :disabled="!ready" @keydown.enter.prevent="matches.length && locate(matches[0])">
<div v-if="query.trim()" class="results">
<div role="status">{{matches.length?'พบ '+matches.length+' รายการ':'ไม่พบทรัพย์สินในข้อมูลที่โหลด'}}</div>
<button v-for="a in matches" :key="a.assetId" class="entry" @click="locate(a)">
<strong>{{a.assetCode}} · {{a.assetName}}</strong>
{{a.floor.code}} <span v-if="!floorMode">/ {{a.room.code}} · {{a.room.name}}</span>
</button>
</div>
<div v-else-if="current" class="detail" aria-live="polite">
<strong>{{current.assetCode}} · {{current.assetName}}</strong>
<div v-if="levels">{{floor.code}} · {{floor.name}}</div>
<div>{{current.floor.code}} · {{current.floor.name}}</div>
<div v-if="!floorMode">{{current.room.code}} · {{current.room.name}}</div>
<div>{{current.locked?'ล็อกตำแหน่งแล้ว':'ไม่ได้ล็อกตำแหน่ง'}}</div>
<button v-if="floorMode" class="primary" @click="emit('open',current.floor.id)">เปิดแปลนชั้น {{current.floor.code}}</button>
<button v-else class="primary" @click="emit('open',current.room.id)">เปิดพื้นที่ {{current.room.code}}</button>
</div>
</div>
<p v-if="rooms.some(r=>!r.roomPose)">ห้องที่ยังไม่มีพิกัดจะแสดงในตำแหน่งตัวอย่าง</p>
<p v-for="(w,i) in warnings" :key="i">{{w}}</p>
<section v-for="level in sections" :key="level.floor.id">
<label v-if="levels" class="check"><input type="checkbox" :checked="!hidden.includes(level.floor.id)" :disabled="!ready" @change="toggleLevel(level.floor.id)"> แสดง {{level.floor.code}}</label>
<button v-if="levels" class="entry level" :disabled="!ready" :aria-pressed="selected==='floor:'+level.floor.id" @click="focus('floor:'+level.floor.id)">
<strong>{{level.floor.code}} · {{level.floor.name}}</strong>
ระดับ {{level.pose?.elevation}} ม. {{level.estimated?'(ประมาณ)':''}} <span v-if="!floorMode">· {{level.rooms.length}} ห้อง</span>
</button>
<button v-if="floorMode && selected==='floor:'+level.floor.id" class="primary" @click="emit('open',level.floor.id)">เปิดแปลนชั้น 3D</button>
<label class="alpha" v-if="levels && !hidden.includes(level.floor.id)">ความทึบ
<input type="range" min="10" max="100" step="5" v-model.number="alpha[level.floor.id]" :disabled="!ready" :aria-label="'ความทึบ '+level.floor.code" @input="scene?.opacity(level.floor.id,($event.target as HTMLInputElement).valueAsNumber)">
{{alpha[level.floor.id]}}%</label>
<p v-if="level.conflicts.length">ระดับซ้อนกับ {{level.conflicts.join(', ')}}</p>
<div v-for="r in level.rooms" :key="r.id">
<button class="entry" :aria-pressed="selected===r.id" :disabled="!ready" @click="focus(r.id)">
<strong>{{r.code}} · {{r.name}}</strong>
{{r.count}} ทรัพย์สิน {{r.roomPose?'':' · ยังไม่มีพิกัด'}}
</button>
<button v-if="selected===r.id" class="primary" @click="emit('open',r.id)"><Box/>เปิดพื้นที่ 3D</button>
</div>
</section>
</aside>
</div>
</dialog>
</template>
<style scoped>
dialog{width:96vw;max-width:96vw;height:92dvh;max-height:94dvh;padding:0;overflow:auto}
dialog[open]{display:flex;flex-direction:column}
.head,.tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid #dae4ef}
.head{justify-content:space-between;background:#10284b;color:white;overflow-wrap:anywhere}
 .finder{margin:14px 0}
.finder label{font-weight:600}
.finder input{margin-top:5px}
.results{max-height:32dvh;overflow:auto;margin-top:6px}
.detail{margin-top:10px;padding:10px;background:#fff6eb;border-left:3px solid #f57b1d;border-radius:6px}
.head span{color:#95d7ff}.head button{background:transparent}
h2{font-size:19px}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 248px;flex:1;min-height:0}
.stage{display:flex;flex-direction:column;min-width:0}
.tools,.hint,aside{font-size:14px}
.tools button,.entry{background:#f2f6fb}
.canvas{position:relative;flex:1;background:#e8eff7;min-height:280px}
.host,.status{position:absolute;inset:0;overflow:hidden}
.status{display:grid;place-items:center;background:#e8eff7cc}
.hint{padding:10px 16px}
aside{overflow:auto;padding:14px;border-left:1px solid #dae4ef;overflow-wrap:anywhere}
aside button{width:100%;margin-top:8px}
.entry{display:grid;justify-content:start;text-align:left;gap:3px}
.explode,.explode label,.tools label,.check,.alpha{display:flex;align-items:center;gap:7px}
.explode{flex-wrap:wrap;padding:8px 16px;background:#f1f6fc;font-size:14px}
.explode button:first-child{background:#075fc6;color:white}
.explode label{flex:1;min-width:190px;white-space:nowrap}
input[type=checkbox]{width:17px;height:17px;margin:0}
input[type=range]{flex:1;min-width:56px;max-width:350px;padding:0}
input{accent-color:#075fc6;cursor:pointer}
output{min-width:56px;font-weight:600}
.check{border-top:1px solid #dde5ef;padding-top:12px;margin-top:14px;font-weight:600}
.alpha{font-size:13px;margin-top:8px}
.level{background:#e5ecf6;margin-top:6px;border-left:3px solid #537eaf}
.entry[aria-pressed=true]{background:#dfedff;box-shadow:inset 3px 0 #075fc6}
p{color:#965510}
@media(max-width:800px){.layout{display:block}.canvas{flex:none;height:49dvh}.tools{gap:6px;padding:8px}.tools button{padding:6px}}
</style>
