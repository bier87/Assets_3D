<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount} from 'vue'
import {record,replay,type History,type Direction} from './history'
import {shallowRef} from 'vue'
import {Undo2,Redo2,Lock, LockOpen} from 'lucide-vue-next'
import {saveLayout} from './saveLayout'
import {descendants} from './hierarchy'
import {enclosed} from './roomPlan'
import RoomAssets from './RoomAssets.vue'
import {office} from './office'
const props=defineProps<{roomId:string,roomLabel:string,focusCode?:string}>()
const emit=defineEmits<{changed:[code:string]}>()
const codes=ref<string[]>([])
const notice=ref(''),loadError=ref('')
const slot=ref({x:0,z:0})
const host=ref<HTMLDivElement>(), selected=ref(''), failed=ref(false)
const names=ref<Record<string,string>>({})
let view:ReturnType<typeof office>|undefined
const ids=ref<Record<string,number>>({})
const editing=ref(false), saving=ref(false), message=ref('')
const collision=ref('')
const turning=ref(false)
const coords=ref({x:0,y:0,z:0,rotationX:0,rotationY:0,rotationZ:0})
const ready=ref(false)
const parents=ref<Record<string,number|null>>({})
const draft=ref<number|null>(null)
const supportsParents=computed(()=>Object.keys(ids.value).every(c=>c in parents.value))
watch([selected,ready],()=>{draft.value=parents.value[selected.value]??null})
async function saveParent(){
  const code=selected.value
  if(busy.value || locks.value[code] || !supportsParents.value)return
  updating.value=true
  message.value=''
  try{
    const res=await fetch('/api/assets/'+ids.value[code]+'/parent',draft.value===null?
      {method:'DELETE'}:{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({parentAssetId:draft.value})})
    if(!res.ok)throw Error(res.status===409?'ผูกวนกันไม่ได้':res.status===423?'อุปกรณ์ถูกล็อก':'บันทึกไม่ได้ HTTP '+res.status)
    const asset=await res.json()
    parents.value[code]=asset.parentAssetId??null
    draft.value=parents.value[code]
    history.value={undo:[],redo:[]}
    feedback.value=''
    message.value='บันทึกความสัมพันธ์แล้ว'
  }catch(err){message.value=err instanceof Error?err.message:'บันทึกไม่สำเร็จ'}
  finally{updating.value=false}
}
const linked=ref(true)
const locks=ref<Record<string,boolean>>({})
const updating=ref(false)
async function toggleLock(){
  const code=selected.value
  draft.value=parents.value[code]??null
  if(editing.value || updating.value || typeof locks.value[code]!=='boolean')return
  updating.value=true
  message.value=''
  try{
    const response=await fetch('/api/assets/'+ids.value[code]+'/lock',{
      method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({locked:!locks.value[code]})
    })
    if(!response.ok)throw Error()
    const asset=await response.json()
    locks.value[code]=asset.locked
    message.value=asset.locked?'ล็อกตำแหน่งแล้ว':'ปลดล็อกแล้ว'
  }catch{message.value='เปลี่ยนสถานะไม่ได้ โปรดโหลดหน้าใหม่เพื่อตรวจสอบ'}
  finally{updating.value=false}
}
const children=computed(()=>{
  // Retain the pre-migration layout only while the old API is running.
  if(!supportsParents.value){
    const legacy:Record<string,string[]>={'OF-001':['IT-001','IT-002'],'IT-004':['IT-003']}
    return (legacy[selected.value]??[]).filter(c=>ids.value[c])
  }
  return descendants(selected.value,ids.value,parents.value)
})
const pendingParent=computed(()=>supportsParents.value && draft.value!==parents.value[selected.value])
const choices=computed(()=>codes.value.filter(c=>ids.value[c] && c!==selected.value && !children.value.includes(c)))
const blockedBy=computed(()=>[selected.value,...(linked.value?children.value:[])].find(c=>locks.value[c]))
const originals=new Map<string,typeof coords.value>()
let followers:string[]=[]
function sync(){
  if(view && selected.value)coords.value=view.position(selected.value)
}
const direct=ref(true)
const axes=['rotationX','rotationY','rotationZ'] as const
function inputAngle(event:Event,key:typeof axes[number]){
  const input=event.target as HTMLInputElement
  const value=input.valueAsNumber
  if(Number.isFinite(value)){
    view?.rotate({...coords.value,[key]:((Math.round(value)%360)+360)%360})
  }
  input.value=String(coords.value[key])
}
function toggleMode(){
  direct.value=!direct.value
  view?.mode(direct.value)
}
const gridCm=ref(10), showGrid=ref(true)
function configureGrid(){
  view?.configureGrid(gridCm.value/100,showGrid.value)
}
watch([gridCm,showGrid],configureGrid)
const horizontal=ref(false)
function begin(turn:boolean,flat=false){
  feedback.value=''
  horizontal.value=flat
  collision.value=''
  direct.value=true
  turning.value=turn
  sync()
  if(!view || !ready.value || updating.value || blockedBy.value)return
  followers=linked.value?[...children.value]:[]
  originals.clear()
  for(const code of [selected.value,...followers])originals.set(code,view.position(code))
  editing.value=true
  message.value=''
  view?.edit(selected.value,turn,true,flat,followers)
  if(!turn)configureGrid()
}
function cancel(){
  view?.edit('')
  originals.forEach((pose,key)=>view?.place(key,pose))
  editing.value=false
  choose(selected.value)
}
const history=shallowRef<History>({undo:[],redo:[]})
const feedback=ref('')
const busy=computed(()=>editing.value || saving.value || updating.value || !ready.value || failed.value)
async function restore(direction:Direction){
  const scene=view
  if(!scene || busy.value || !history.value[direction].length)return
  updating.value=true
  message.value=''
  feedback.value='กำลังบันทึก…'
  try{
    const result=await replay(history.value,direction,locks.value,saveLayout)
    history.value=result.next
    if(!view)return
    result.target.forEach((item,i)=>scene.place(result.codes[i],item.position))
    slot.value=scene.freeSlot()
    selected.value=result.codes[0]
    scene.select(selected.value)
    sync()
    feedback.value=(direction==='undo'?'ย้อนกลับ':'ทำซ้ำ')+'แล้ว · '+result.codes.join(', ')
  }catch(err){
    feedback.value=err instanceof Error?err.message:'บันทึกไม่สำเร็จ'
  }finally{updating.value=false}
}
function shortcut(event:KeyboardEvent){
  if(busy.value || event.repeat || event.altKey || !(event.metaKey || event.ctrlKey))return
  if(event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]'))return
  const key=event.key.toLowerCase()
  if(key!=='z' && key!=='y')return
  event.preventDefault()
  void restore(key==='y'||event.shiftKey?'redo':'undo')
}
async function save(){
  if(!view || !view.verifyPose() || saving.value)return
  const code=selected.value
  saving.value=true
  view?.edit('')
  try{
    const scene=view
    const updates=[code,...followers].map(key=>({
      id:ids.value[key],position:scene.position(key)
    }))
    const before=[code,...followers].map(key=>({id:ids.value[key],position:originals.get(key)!}))
    const result=await saveLayout(updates,before)
    if(view)slot.value=view.freeSlot()
    history.value=record(history.value,{codes:[code,...followers],before,after:updates})
    updates.forEach((item,i)=>scene.place([code,...followers][i],item.position))
    scene.select(code)
    editing.value=false
    message.value='บันทึกแล้ว '+updates.length+' รายการ'+(result==='legacy'?' (ทีละรายการ)':'')
  }catch(err){
    message.value="บันทึกไม่สำเร็จ "+(err instanceof Error?err.message:"")
    view?.edit(code,turning.value,direct.value,horizontal.value,followers)
    if(!turning.value)configureGrid()
  }finally{saving.value=false}
}
function choose(code:string){
  if(!ready.value || editing.value || updating.value)return
  message.value='' 
  selected.value=code
  view?.select(code)
  sync()
}
onMounted(async()=>{
  window.addEventListener('keydown',shortcut)
  const {signal}=controller
  try{
    const [res,locations]=await Promise.all([fetch('/api/assets/rooms/'+props.roomId,{signal}),fetch('/api/locations',{signal})])
    if(!res.ok||!locations.ok)throw Error()
    const assets:RoomItem[]=await res.json()
    const room=(await locations.json()).find((r:{kind:string,id:string})=>r.kind==='room'&&r.id===props.roomId)
    if(!room)throw Error()
    if(signal.aborted)return
    const width=room.roomPose?.width??5.2,depth=room.roomPose?.depth??4
    try{view=office(host.value!,choose,sync,code=>{collision.value=code},assets,width,depth,enclosed(room.spaceType))}
    catch{failed.value=true;return}
    const scene=view
    codes.value=assets.map(a=>a.assetCode)
    for(const a of assets){
      const c=a.assetCode
      names.value[c]=a.assetName
      parents.value[c]=a.parentAssetId??null
      ids.value[c]=a.assetId
      locks.value[c]=a.locked
      if(a.positionX!=null)scene.place(c,{x:a.positionX,y:a.positionY,z:a.positionZ,rotationX:a.rotationX,rotationY:a.rotationY,rotationZ:a.rotationZ})
    }
    const models=assets.filter(a=>a.modelId)
    if(models.length){
      const catalog=await fetch('/api/catalog',{signal}).then(r=>r.json()).catch(()=>null)
      const missing:string[]=[]
      for(const a of models){
        if(signal.aborted)return
        const entry=catalog?.models?.find((m:{id:string})=>m.id===a.modelId)
        try{
          if(!entry?.fileName)throw Error()
          await scene.model(a.assetCode,a.modelId!,entry.scale??1,signal)
        }catch{missing.push(a.assetCode)}
      }
      if(missing.length)notice.value='ใช้รูปทรงสำรองแทน GLB ของ '+missing.join(', ')
    }
    if(signal.aborted)return
    slot.value=scene.freeSlot()
    ready.value=true
    if(props.focusCode && codes.value.includes(props.focusCode))choose(props.focusCode)
  }catch{if(!signal.aborted)loadError.value='โหลดทรัพย์สินไม่ได้ โปรดตรวจสอบ Backend แล้วเปิดห้องใหม่'}
})
type RoomItem={assetCode:string,assetName:string,assetId:number,locked:boolean,parentAssetId?:number|null,modelId?:string|null,
  positionX:number|null,positionY:number,positionZ:number,rotationX:number,rotationY:number,rotationZ:number}
const controller=new AbortController()
onBeforeUnmount(()=>{
  controller.abort()
  window.removeEventListener('keydown',shortcut)
  view?.dispose()
  view=undefined
})
const widthKey='assets3d.room.sidebar'
const sidebar=ref(260)
const clampWidth=(width:number)=>Math.min(400,Math.max(220,Math.round(width)))
try{
  const stored=Number(localStorage.getItem(widthKey))
  if(stored>0)sidebar.value=clampWidth(stored)
}catch{}
function rememberWidth(width:number){
  sidebar.value=clampWidth(width)
  try{localStorage.setItem(widthKey,String(sidebar.value))}catch{}
}
let drag:{id:number,x:number,width:number}|undefined
function startResize(e:PointerEvent){
  if(e.button!==0 || drag)return
  const handle=e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,width:sidebar.value}
}
function resizeSidebar(e:PointerEvent){
  if(drag?.id===e.pointerId)sidebar.value=clampWidth(drag.width+drag.x-e.clientX)
}
function stopResize(e:PointerEvent){
  if(drag?.id!==e.pointerId)return
  drag=undefined
  rememberWidth(sidebar.value)
}
</script>
<template>
<section class="room panel" :style="{'--sidebar':sidebar+'px'}">
<div>
<div class="history">
<button title="⌘Z / Ctrl+Z" :disabled="busy || !history.undo.length" @click="restore('undo')"><Undo2/>ย้อนกลับ ({{history.undo.length}})</button>
<button title="⇧⌘Z / Ctrl+Y" :disabled="busy || !history.redo.length" @click="restore('redo')"><Redo2/>ทำซ้ำ ({{history.redo.length}})</button>
<div role="status">{{feedback}}</div>
</div>
<div ref="host" class="scene" v-show="!failed"></div>
<p v-if="failed">เปิดฉากไม่ได้ กรุณาตรวจสอบการรองรับ WebGL 2 ของเบราว์เซอร์</p>
<div class="bar">{{editing && turning?(horizontal?'ลากซ้าย–ขวาเพื่อหมุนรอบแกน Y':direct?'ลากเพื่อหมุนอิสระ · กด Shift ค้างเพื่อหมุนทีละแกน (แนวนอน Y · แนวตั้ง X)':'ลากวงแหวน X แดง · Y เขียว · Z น้ำเงิน'):editing?'ลากลูกศรสีแดง X · เขียว Y · น้ำเงิน Z':'ลากเพื่อหมุน · เลื่อนเพื่อซูม · คลิกเพื่อเลือก'}}<button @click="view?.reset()">คืนมุมมอง</button></div>
</div>
<aside id="room-assets">
<div class="splitter" role="separator" tabindex="0" aria-orientation="vertical"
  aria-label="ปรับความกว้างรายการอุปกรณ์" aria-controls="room-assets"
  aria-valuemin="220" aria-valuemax="400" :aria-valuenow="sidebar"
  :aria-valuetext="sidebar+' พิกเซล'" title="ลากเพื่อปรับความกว้าง · ดับเบิลคลิกเพื่อคืนค่า 260 px"
  @pointerdown="startResize" @pointermove="resizeSidebar" @lostpointercapture="stopResize"
  @dblclick="rememberWidth(260)" @keydown.left.prevent="rememberWidth(sidebar+10)"
  @keydown.right.prevent="rememberWidth(sidebar-10)" @keydown.home.prevent="rememberWidth(220)"
  @keydown.end.prevent="rememberWidth(400)" @keydown.enter.prevent="rememberWidth(260)"></div>
<span>{{roomLabel||'ห้องทำงาน · ผังตัวอย่าง'}}</span>
<p v-if="loadError" role="alert">{{loadError}}</p>
<p v-else-if="!ready&&!failed">กำลังโหลดห้อง…</p>
<p v-if="notice">{{notice}}</p>
<RoomAssets v-if="ready" :room-id="roomId" :disabled="busy" :selected="selected" :id="ids[selected]"
 :blocked="!!locks[selected]||parents[selected]!=null||children.length>0" :x="slot.x" :z="slot.z" @changed="emit('changed',$event)"/>
<p v-if="ready&&!codes.length">ยังไม่มีทรัพย์สินในห้อง</p>
<button v-for="code in codes" :key="code" :disabled="editing || updating" :aria-pressed="selected===code" @click="choose(code)">
<strong>{{code}} <Lock v-if="locks[code]" aria-label="ล็อกแล้ว"/><LockOpen v-else-if="locks[code]===false" aria-label="ปลดล็อกอยู่"/></strong>{{names[code]??'กำลังโหลด…'}}</button>
<div v-if="ready && selected && ids[selected] && !failed" class="tools">
<strong>{{selected}}</strong> · เมตร
<div>X {{coords.x}} · Y {{coords.y}} · Z {{coords.z}}</div>
<div>X {{coords.rotationX}}° · Y {{coords.rotationY}}° · Z {{coords.rotationZ}}°</div>
<fieldset v-if="!editing && supportsParents" class="grid-options" :disabled="updating || locks[selected]">
<label>ทรัพย์สินหลัก
<select v-model="draft">
<option :value="null">อิสระ (ไม่มีรายการหลัก)</option>
<option v-for="c in choices" :key="c" :value="ids[c]">{{c}} · {{names[c]}}</option>
</select></label>
<div v-if="draft">{{names[codes.find(c=>ids[c]===draft)??'']}}</div>
<button v-if="draft!==parents[selected]" @click="saveParent">บันทึกความสัมพันธ์</button>
</fieldset>
<div v-if="!supportsParents" class="danger">ใช้กลุ่มเดิมชั่วคราว · อัปเดต Backend เพื่อจัดการกลุ่ม</div>
<div v-if="children.length" class="linked">
<label><input type="checkbox" v-model="linked" :disabled="editing"> เคลื่อนอุปกรณ์ตาม</label>
<div v-for="child in children" :key="child">{{child}} · {{names[child]}}</div>
</div>
<template v-if="!editing">
<button v-if="typeof locks[selected]==='boolean'" :disabled="updating" @click="toggleLock">
{{locks[selected]?'ปลดล็อกตำแหน่ง':'ล็อกตำแหน่ง'}}</button>
<div v-else>กรุณาอัปเดต Backend เพื่อใช้ปุ่มล็อก</div>
<p v-if="blockedBy" role="status">{{blockedBy}} ถูกล็อก {{blockedBy===selected?'':'· ปิดการเคลื่อนอุปกรณ์ตามเพื่อย้ายเฉพาะชิ้นหลัก'}}</p>
<button class="primary" :disabled="!!blockedBy || updating || pendingParent" @click="begin(false)">ย้ายตำแหน่ง</button>
<button :disabled="!!blockedBy || updating || pendingParent" @click="begin(true,true)">หมุนแนวราบ</button>
<button :disabled="!!blockedBy || updating || pendingParent" @click="begin(true)">หมุนอิสระ</button>
</template>
<template v-else>
<fieldset v-if="turning" :disabled="saving">
<label v-if="horizontal">มุมแนวราบ Y (0–360°)
<input type="number" min="0" max="360" step="1" :value="coords.rotationY" @change="inputAngle($event,'rotationY')" @keydown.enter.prevent="inputAngle($event,'rotationY')">
</label>
<template v-else>
<button @click="toggleMode">{{direct?'ใช้วงแหวน X Y Z':'กลับไปลากอิสระ'}}</button>
<div class="turns">
<label v-for="key in axes" :key="key">{{key.slice(-1)}}°
<input type="number" step="1" :value="coords[key]" @change="inputAngle($event,key)" @keydown.enter.prevent="inputAngle($event,key)">
</label>
</div>
</template>
<div class="turns">
<button v-for="a in [-90,90]" :key="a" @click="view?.rotate({...coords,rotationY:coords.rotationY+a})">Y {{a>0?'+':''}}{{a}}°</button>
</div>
<button v-if="horizontal" @click="view?.rotate({...coords,rotationY:0})">คืนมุม Y เป็น 0°</button>
<button v-else @click="view?.rotate({rotationX:0,rotationY:0,rotationZ:0})">ตั้งตรงทุกแกน</button>
</fieldset>
<fieldset v-else :disabled="saving" class="grid-options">
<label>ระยะสแนป X / Z
<select v-model.number="gridCm">
<option :value="0">เลื่อนอิสระ</option>
<option v-for="cm in [1,5,10,25,50]" :key="cm" :value="cm">{{cm}} ซม.</option>
</select></label>
<label><input type="checkbox" v-model="showGrid" :disabled="!gridCm"> แสดงเส้นตาราง</label>
<button :disabled="!gridCm" @click="view?.alignGrid()">จัด X / Z เข้าตาราง</button>
<small>แกน Y ปรับความสูงได้อิสระ</small>
</fieldset>
<div v-if="collision==='ROOM'" class="danger" role="alert">ชิดขอบห้องเกินไป กรุณาย้ายออกจากผนังก่อนหมุน</div>
<div v-else-if="collision" class="danger" role="alert">ชน {{collision}} · {{names[collision]}} กรุณาปรับตำแหน่งหรือมุมหมุน</div>
<button class="primary" :disabled="saving" @click="save">บันทึก</button>
<button :disabled="saving" @click="cancel">ยกเลิก</button>
</template>
<div role="status">{{message}}</div>
</div>
</aside>
</section>
</template>
<style scoped>
.room{display:grid;grid-template-columns:minmax(0,1fr) var(--sidebar)}
.scene{height:clamp(390px,calc(100dvh - 340px),1000px);overflow:hidden;cursor:grab}
.splitter{position:absolute;inset:0 auto 0 -8px;width:16px;z-index:2;cursor:col-resize;touch-action:none;user-select:none;display:grid;place-items:center}
.splitter::before{content:"";width:5px;height:50px;border-radius:8px;background:#8ca8c6;box-shadow:0 0 0 3px white}
.splitter:hover::before,.splitter:focus-visible::before,.splitter:active::before{background:#085ecf}
.splitter:hover,.splitter:active{background:#005fd815}
aside{position:relative;padding:14px;display:grid;grid-template-columns:minmax(0,1fr);border-left:1px solid #e5ebf3;align-content:start;gap:6px}
aside button{align-items:start;flex-direction:column;gap:0;text-align:left;overflow-wrap:anywhere;min-width:0}
button[aria-pressed=true]{background:#e2efff;box-shadow:inset 3px 0 #065fc8}
.bar{font-size:13px;justify-content:space-between}
 .room>div,.tools,.history>div{min-width:0;overflow-wrap:anywhere}
.scene :deep(canvas){display:block;max-width:100%}
.bar button{flex-shrink:0}
@media(max-width:820px){
  .splitter{display:none}
  .room{grid-template-columns:minmax(0,1fr)}
  .scene{height:clamp(280px,min(52dvh,90vw),540px)}
  aside{border-left:0;border-top:1px solid #e5ebf3;padding:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
  aside>span,.tools{grid-column:1/-1}
  aside>button{padding:8px;font-size:14px}
  .tools{grid-row:2;border:0}
  .history button{padding:8px;gap:4px;font-size:13px;flex:1}
  .history>div:empty{display:none}
  .bar{flex-wrap:wrap}
}
@media(max-width:380px){.history button{white-space:nowrap;padding:4px}}
.tools{border-top:1px solid #dae5ef;padding:12px 0;font-size:14px}.tools button{margin-top:8px}
fieldset{margin:8px 0;padding:0;border:0;min-width:0}
.turns label{min-width:0}.turns input{padding:5px}.turns{display:flex;gap:4px}
.turns button{background:#e2efff;color:#095dc6}
.grid-options{display:grid;gap:8px}
.grid-options select{display:block;width:100%;font:inherit;padding:6px;border:1px solid #bbcddd;border-radius:6px;background:white;color:inherit}
.grid-options input{width:auto;accent-color:#095dc6}
.grid-options button{margin:0;background:#e2efff;color:#095dc6}
.grid-options small{color:#526580;border:none;letter-spacing:0;font-size:13px;padding:0;margin:0}
.linked{padding:9px;background:#edf5ff;border-radius:8px;margin:8px 0;font-size:13px}
.linked input{width:auto;accent-color:#095dc6}
.linked label{font-weight:600}
.history{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:10px;color:#305077;font-size:14px}
.history button{background:#e9f2ff;color:#085ecf}
.history button:enabled:hover{background:#d6e7ff}
aside>button strong{display:flex;align-items:center;gap:5px;max-width:100%}
aside>button{white-space:normal;line-height:1.5}
.tools button{max-width:100%;padding-inline:8px}
@media(min-width:821px){
  .room>div:first-child{display:flex;flex-direction:column}
  .scene{flex:1 0 auto;position:relative}
  .scene :deep(canvas){position:absolute;inset:0}
}
</style>
