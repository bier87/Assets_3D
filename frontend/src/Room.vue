<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount} from 'vue'
import RevisionHistory from './RevisionHistory.vue'
import type {RevisionRow} from './placementDraft'
import {encodeDraft,decodeDraft,floorBackup,stage,commit,type Draft,type Pending} from './placementDraft'
import {record,replay,type History,type Direction} from './history'
import {shallowRef} from 'vue'
import OtherFloorSearch from "./OtherFloorSearch.vue"
import type {Space as Floor} from "./floorLayout"
import {Ruler,Layers,PanelLeft,PanelRight,Undo2,Redo2,Lock, LockOpen} from 'lucide-vue-next'
import {saveLayout} from './saveLayout'
import {descendants} from './hierarchy'
import {enclosed} from './roomPlan'
import SpaceEditor from './SpaceEditor.vue'
import type {Space} from './spaceGeometry'
import FloorSize from './FloorSize.vue'
import {floorPath,saveFloor,unpack,type Located,type Size,type Placement} from './floorAssets'
import RoomAssets from './RoomAssets.vue'
import type {Appearance,WallMode} from './floorStructure'
import {office} from './office'
const props=defineProps<{roomId:string,roomLabel:string,floorMode?:boolean,focusCode?:string,workspace?:Floor[],dark?:boolean}>()
const emit=defineEmits<{changed:[code:string],jump:[id:string,code:string]}>()
const floorSpaces=shallowRef<Space[]>([])
const floorModelReady=ref(false),showFloorModel=ref(true)
const hasStructure=ref(false),wallMode=ref<WallMode>('auto'),columnMode=ref<Appearance>('solid'),protect=ref(true)
watch([wallMode,columnMode,protect],()=>{
  view?.structureOptions(wallMode.value,columnMode.value,protect.value)
})
watch(protect,()=>{
  if(view)slot.value=view.freeSlot()
  if(collision.value==='#wall'||collision.value==='#column')collision.value=''
})
watch(showFloorModel,visible=>view?.showFloorModel(visible))
const showWalls=ref(true),showNames=ref(true)
watch([showWalls,showNames],()=>view?.showSpaces(showWalls.value,showNames.value))
const dimensions=ref<Size|null>(),top=ref(false),query=ref('')
const versions=ref(new Map<number,number>())
const memberships=ref<Record<string,string>>({})
const floorGroup=computed<Placement[]>(()=>busy.value?[]:[selected.value,...children.value].flatMap(code=>{
  const assetId=ids.value[code],version=versions.value.get(assetId)
  if(!view||version==null)return []
  return [{assetId,version,position:{...view.position(code),floorId:props.roomId}}]
}))
const locked=ref(false)
const follow=ref(false)
function lockPivot(value:boolean){
  locked.value=value
  if(value)follow.value=false
  view?.lockPivot(value)
}
function home(){
  lockPivot(false)
  follow.value=false
  view?.reset()
}
function switchView(value:boolean){
  if(top.value===value)return
  lockPivot(false)
  follow.value=false
  top.value=value
  view?.topView(value)
}
const codes=ref<string[]>([])
const filtered=computed(()=>codes.value.filter(c=>(c+' '+names.value[c]).toLowerCase().includes(query.value.trim().toLowerCase())))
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
const pendingParent=computed(()=>!!selected.value && supportsParents.value && draft.value!==parents.value[selected.value])
const choices=computed(()=>codes.value.filter(c=>ids.value[c] && c!==selected.value && !children.value.includes(c)))
const extras=ref<string[]>([]),measuring=ref(false),distance=ref('')
const smart=ref(true),angleStep=ref(15),surface=ref(false)
const manager=ref<InstanceType<typeof RoomAssets>>()
let pointerTools:ReturnType<ReturnType<typeof office>['pointers']>|undefined
const selection=computed(()=>selected.value?[selected.value,...extras.value]:[])
const movement=computed(()=>{
  const all=new Set(selection.value)
  if(linked.value)for(const code of selection.value){
    const family=code===selected.value?children.value:descendants(code,ids.value,parents.value)
    for(const child of family)all.add(child)
  }
  return [...all]
})
function updateMagnet(){if(props.workspace)view?.snapSettings(smart.value,angleStep.value,surface.value)}
watch([smart,angleStep,surface],updateMagnet)
function measure(on:boolean){
  measuring.value=on
  pointerTools?.measure(on)
}
function extendSelection(items:string[]){
  if(busy.value||!items.length||!props.workspace)return
  if(selected.value&&pendingParent.value){feedback.value="บันทึกความสัมพันธ์ก่อนเลือกหลายชิ้น";return}
  const next=new Set(selection.value)
  for(const code of items){
    if(items.length===1&&next.has(code))next.delete(code)
    else next.add(code)
  }
  if(next.size>100){feedback.value='เลือกได้สูงสุด 100 ชิ้น';return}
  const [first,...rest]=next
  if(first!==selected.value)choose(first??'')
  extras.value=rest
  properties.value=true
  feedback.value=''
}
watch([extras,editing],()=>view?.selection(editing.value?[]:extras.value))
function dragAsset(event:DragEvent,code:string){
  if(!props.workspace||busy.value||locks.value[code]||measuring.value){event.preventDefault();return}
  event.dataTransfer?.setData('application/x-floor-asset',code)
}
function dropAsset(event:DragEvent){
  if(!props.workspace||busy.value||measuring.value||!view||!event.dataTransfer||selected.value&&pendingParent.value)return
  const point=pointerTools?.point(event.clientX,event.clientY,surface.value)
  if(!point||!dimensions.value||Math.abs(point.x)>dimensions.value.width/2||Math.abs(point.z)>dimensions.value.depth/2){
    feedback.value='กรุณาวางภายในแปลนชั้น'
    return
  }
  const code=event.dataTransfer.getData('application/x-floor-asset')
  if(!code){
    if(dirty.value)return
    manager.value?.drop(event.dataTransfer.getData('application/x-new-asset'),point.x,point.z)
    return
  }
  if(!codes.value.includes(code)||locks.value[code])return
  if(!selection.value.includes(code))choose(code)
  else properties.value=true
  if(blockedBy.value||movement.value.length>100){feedback.value='ตรวจสอบจำนวนและสถานะล็อกของกลุ่ม';return}
  begin(false)
  if(editing.value)view.land(surface.value,point)
}
function arrangeSelection(axis:'x'|'z',spread:boolean){
  if(!view||busy.value||blockedBy.value||!extras.value.length||movement.value.length!==selection.value.length)return
  const scene=view,items=selection.value
  const before=items.map(code=>({id:ids.value[code],position:scene.position(code)}))
  if(!scene.align(items,axis,spread)){
    message.value='จัดแนวไม่ได้ ตำแหน่งใหม่ชนวัตถุหรือเกินขอบเขต'
    return
  }
  // Keep the pre-alignment poses for Cancel and the single batch history entry.
  begin(false)
  if(editing.value){
    items.forEach((code,i)=>originals.set(code,before[i].position))
    message.value='ตรวจสอบการจัดแนวก่อนบันทึก'
  }else items.forEach((code,i)=>scene.place(code,before[i].position))
}
const blockedBy=computed(()=>movement.value.find(c=>locks.value[c]))
const originals=new Map<string,typeof coords.value>()
let followers:string[]=[]
function sync(){
  queueBackup()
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
const gridCm=ref(props.floorMode?50:10), showGrid=ref(true)
const moveAxes=['x','y','z'] as const
function inputPosition(event:Event,axis:typeof moveAxes[number]){
  const el=event.target as HTMLInputElement
  view?.translate(axis,el.valueAsNumber)
  el.value=String(coords.value[axis])
}
function configureGrid(){
  view?.configureGrid(gridCm.value/100,showGrid.value)
}
watch([gridCm,showGrid],configureGrid)
const horizontal=ref(false)
function begin(turn:boolean,flat=false){
  feedback.value=''
  horizontal.value=flat
  collision.value=''
  direct.value=!props.workspace||flat
  turning.value=turn
  sync()
  if(!view || !ready.value || updating.value || blockedBy.value)return
  if(movement.value.length>100){message.value='รวมอุปกรณ์ที่เชื่อมโยงได้ไม่เกิน 100 ชิ้น';return}
  measure(false)
  followers=movement.value.slice(1)
  originals.clear()
  for(const code of [selected.value,...followers])originals.set(code,view.position(code))
  editing.value=true
  message.value=''
  view?.edit(selected.value,turn,direct.value,flat,followers)
  if(!turn)configureGrid()
}
function cancel(){
  view?.edit('')
  originals.forEach((pose,key)=>view?.place(key,pose))
  editing.value=false
  const keep=extras.value
  choose(selected.value)
  extras.value=keep
}
const history=shallowRef<History>({undo:[],redo:[]})
const feedback=ref('')
const busy=computed(()=>editing.value || saving.value || updating.value || !ready.value || failed.value)
async function refreshMemberships(){
  const path=floorPath(props.roomId)
  const responses=await Promise.all(['assets','spaces'].map(key=>fetch(path+'/'+key,{signal:controller.signal})))
  if(responses.some(r=>!r.ok))throw Error()
  const rows:Located[]=await responses[0].json()
  const spaces:Space[]=await responses[1].json()
  floorSpaces.value=spaces
  const labels=new Map(spaces.map(s=>[s.id,s.name]))
  memberships.value=Object.fromEntries(rows.map(r=>[r.assetCode,[labels.get(r.spaceId??'')??'พื้นที่ส่วนกลาง',
    ...r.zoneIds.map(id=>labels.get(id))].filter(Boolean).join(' · ')]))
  return rows
}
const persist:typeof saveLayout=async(items,before)=>{
  if(!props.floorMode)return saveLayout(items,before)
  if(hasStructure.value&&protect.value&&view){
    for(const item of items){
      const code=codes.value.find(c=>ids.value[c]===item.id)
      if(!code)continue
      const hit=view.structureHit(code,item.position)
      if(hit)throw Error(code+' ชน'+(hit==='#wall'?'ผนังอาคาร':'เสาอาคาร'))
    }
  }
  await saveFloor(props.roomId,versions.value,items)
  try{await refreshMemberships()}catch{notice.value='บันทึกแล้ว แต่โหลดชื่อพื้นที่ไม่ได้ กรุณาโหลดใหม่'}
}
const pending=shallowRef<Draft>(new Map())
const dirty=computed(()=>pending.value.size>0)
const reviewing=ref(false),batchError=ref('')
const pendingRows=computed(()=>[...pending.value.values()])
const backup=floorBackup(props.roomId)
const backupStatus=ref(''),backupFailed=ref(false)
let backupTimer:number|undefined,held=false
function queueBackup(){
  if(!props.workspace||!editing.value||backupTimer!==undefined)return
  backupTimer=window.setTimeout(writeBackup,400)
}
function writeBackup(){
  window.clearTimeout(backupTimer)
  backupTimer=undefined
  if(!props.workspace||!ready.value||!view||held)return
  try{
    let rows=pending.value
    const scene=view
    if(editing.value){
      const keys=[selected.value,...followers]
      rows=stage(rows,keys,keys.map(code=>({id:ids.value[code],position:originals.get(code)!})),
        keys.map(code=>({id:ids.value[code],position:scene.position(code)})))
    }
    backup.write(rows.size?encodeDraft(rows,versions.value,parents.value):null)
    backupFailed.value=false
    backupStatus.value=rows.size?'สำรองในเครื่องแล้ว · '+new Date().toLocaleTimeString('th-TH'):''
  }catch(e){
    backupFailed.value=true
    backupStatus.value=e instanceof Error&&!(e instanceof DOMException)?e.message:'สำรอง Draft ในเครื่องไม่ได้'
  }
}
watch([pending,editing],writeBackup)
function recoverBackup(){
  const scene=view
  if(!props.workspace||!scene)return
  let raw
  try{raw=backup.read()}catch{
    backupFailed.value=true
    backupStatus.value='อ่าน Draft ในเครื่องไม่ได้'
    return
  }
  if(!raw)return
  let reason='ยังไม่ได้กู้คืน Draft'
  try{
    const saved=decodeDraft(raw,code=>{
      const id=ids.value[code],version=versions.value.get(id)
      if(version==null)return
      return {id,version,parent:parents.value[code],locked:locks.value[code],position:scene.position(code)}
    })
    const rows=[...saved.rows.values()]
    if(window.confirm(props.roomLabel+' มี Draft '+rows.length+' ชิ้น จาก '+new Date(saved.time).toLocaleString('th-TH')+'\nกู้คืนเพื่อตรวจสอบก่อนบันทึกหรือไม่')){
      for(const row of rows)scene.place(row.code,row.position,false)
      scene.select('')
      slot.value=scene.freeSlot()
      stageCommand(rows.map(r=>r.code),rows.map(r=>({id:r.id,position:r.original})),rows.map(r=>({id:r.id,position:r.position})))
      reviewing.value=true
      feedback.value='กู้คืน Draft แล้ว · ยังไม่ได้บันทึกลงฐานข้อมูล'
      return
    }
  }catch(e){
    reason=e instanceof Error&&!(e instanceof SyntaxError||e instanceof TypeError)?e.message:'อ่านข้อมูล Draft ไม่ได้'
  }
  if(window.confirm(reason+'\nลบ Draft นี้ออกจากเครื่องหรือไม่? หากเก็บไว้ ระบบจะหยุดสำรองร่างใหม่ของชั้นนี้ชั่วคราว')){
    writeBackup()
  }else{
    held=true
    backupFailed.value=true
    backupStatus.value='เก็บ Draft เดิมไว้ · หยุดสำรองร่างใหม่'
  }
}
function onVisibility(){
  if(document.hidden)writeBackup()
}
function stageCommand(keys:string[],before:Parameters<typeof persist>[0],after:Parameters<typeof persist>[0]){
  pending.value=stage(pending.value,keys,before,after)
  history.value=record(history.value,{codes:keys,before,after},100)
  batchError.value=''
  if(!dirty.value)reviewing.value=false
}
const showRevisions=ref(false)
async function floorUnchanged(){
  const res=await fetch(floorPath(props.roomId)+'/assets',{signal:controller.signal})
  if(!res.ok)throw Error()
  const rows:Located[]=await res.json()
  return rows.length===versions.value.size&&rows.every(({assetCode,placement,locked,parentAssetId})=>
    ids.value[assetCode]===placement.assetId&&versions.value.get(placement.assetId)===placement.version&&
    locks.value[assetCode]===locked&&parents.value[assetCode]===(parentAssetId??null))
}
function currentPlacement(row:RevisionRow){
  if(!view||ids.value[row.code]!==row.assetId)return
  return {pose:view.position(row.code),locked:locks.value[row.code]}
}
function restoreRevision(rows:Pending[]){
  const scene=view
  if(!scene||busy.value||dirty.value||!rows.length||rows.length>100)return 'กรุณาตรวจสอบ Draft ก่อนคืนค่า'
  const keys=rows.map(r=>r.code)
  for(const row of rows)scene.place(row.code,row.position,false)
  const issue=scene.placementIssue(keys)
  if(issue){
    for(const row of rows)scene.place(row.code,row.original,false)
    return issue+' · ยังไม่ได้คืนค่า'
  }
  stageCommand(keys,rows.map(r=>({id:r.id,position:r.original})),rows.map(r=>({id:r.id,position:r.position})))
  scene.select(selected.value)
  scene.selection(extras.value)
  sync()
  slot.value=scene.freeSlot()
  reviewing.value=true
  feedback.value='คืนตำแหน่งเข้า Draft แล้ว · ย้อนกลับได้ด้วย Undo'
  return ''
}
function revertChanges(rows:Pending[]){
  if(!view||busy.value||!rows.length)return
  const scene=view
  const keys=rows.map(r=>r.code)
  const before=rows.map(r=>({id:r.id,position:r.position}))
  const after=rows.map(r=>({id:r.id,position:r.original}))
  after.forEach((item,i)=>scene.place(keys[i],item.position,false))
  const issue=rows.length===pending.value.size?'':scene.placementIssue(keys)
  if(issue){
    before.forEach((item,i)=>scene.place(keys[i],item.position,false))
    batchError.value=issue+' · ลองคืนค่าทั้งชุด'
  }else{
    stageCommand(keys,before,after)
    message.value=''
    feedback.value='คืนค่าแล้ว '+rows.length+' ชิ้น'
  }
  scene.select(selected.value)
  scene.selection(extras.value)
  sync()
  slot.value=scene.freeSlot()
}
async function saveAll(){
  if(!props.workspace||!view||saving.value||updating.value||!ready.value)return
  if(editing.value){
    await save()
    if(editing.value)return
  }
  if(!dirty.value||!view)return
  const count=pending.value.size
  updating.value=true
  batchError.value=''
  feedback.value='กำลังบันทึก…'
  try{
    const issue=view.placementIssue([...pending.value.keys()])
    if(issue)throw Error(issue)
    await commit(pending.value,persist)
    pending.value=new Map()
    history.value={undo:[],redo:[]}
    reviewing.value=false
    message.value=''
    feedback.value='บันทึกแล้ว '+count+' ชิ้น'
  }catch(e){
    feedback.value=''
    batchError.value=e instanceof Error?e.message:'บันทึกไม่สำเร็จ'
    reviewing.value=true
  }finally{updating.value=false}
}
function warnBeforeUnload(e:BeforeUnloadEvent){
  writeBackup()
  if(props.workspace&&(dirty.value||editing.value||updating.value||saving.value||floorSize.value?.editing||pendingParent.value)){
    e.preventDefault()
    e.returnValue=true
  }
}
async function restore(direction:Direction){
  const scene=view
  if(!scene || busy.value || !history.value[direction].length)return
  updating.value=true
  message.value=''
  feedback.value=props.workspace?'':'กำลังบันทึก…'
  try{
    const result=await replay(history.value,direction,locks.value,props.workspace?async()=>undefined:persist)
    if(props.workspace){
      const before=result.codes.map(code=>({id:ids.value[code],position:scene.position(code)}))
      pending.value=stage(pending.value,result.codes,before,result.target)
      batchError.value=''
      message.value=''
      if(!dirty.value)reviewing.value=false
    }
    history.value=result.next
    if(!view)return
    result.target.forEach((item,i)=>scene.place(result.codes[i],item.position))
    slot.value=scene.freeSlot()
    extras.value=[]
    selected.value=result.codes[0]
    scene.select(selected.value)
    sync()
    feedback.value=(direction==='undo'?'ย้อนกลับ':'ทำซ้ำ')+'แล้ว · '+result.codes.join(', ')
  }catch(err){
    feedback.value=err instanceof Error?err.message:'บันทึกไม่สำเร็จ'
  }finally{updating.value=false}
}
function shortcut(event:KeyboardEvent){
  if(props.workspace&&document.querySelector('.floor-workspace dialog[open]'))return
  if(props.workspace&&event.key==='Escape'&&(measuring.value||editing.value)){
    event.preventDefault()
    if(measuring.value)measure(false)
    else if(!saving.value)cancel()
    return
  }
  if(props.workspace&&(event.ctrlKey||event.metaKey)&&event.code==='KeyS'){
    event.preventDefault()
    if(!event.repeat)void saveAll()
    return
  }
  if(props.floorMode&&ready.value&&!failed.value&&!event.defaultPrevented&&!event.repeat&&
    !event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&
    !(event.target instanceof HTMLElement&&event.target.closest('input,textarea,select,[contenteditable],[role="separator"]'))&&
    !document.querySelector('dialog[open]:not(.floor-workspace),[aria-modal="true"]')){
    if(event.key==='Home')home()
    else if(event.code==='KeyT'&&!busy.value)switchView(!top.value)
    else if(event.code==='KeyF'&&selected.value&&!locked.value)view?.focus(selected.value)
    else return
    event.preventDefault()
    return
  }
  if(busy.value || event.repeat || event.altKey || !(event.metaKey || event.ctrlKey))return
  if(event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]'))return
  const key=event.key.toLowerCase()
  if(key!=='z' && key!=='y')return
  event.preventDefault()
  void restore(key==='y'||event.shiftKey?'redo':'undo')
}
async function save(){
  if(!view || saving.value || !view.verifyPose())return
  const code=selected.value
  saving.value=true
  view?.edit('')
  try{
    const scene=view
    const updates=[code,...followers].map(key=>({
      id:ids.value[key],position:scene.position(key)
    }))
    const before=[code,...followers].map(key=>({id:ids.value[key],position:originals.get(key)!}))
    const keys=[code,...followers]
    if(props.workspace)stageCommand(keys,before,updates)
    const result=props.workspace?undefined:await persist(updates,before)
    if(view)slot.value=view.freeSlot()
    if(!props.workspace)history.value=record(history.value,{codes:[code,...followers],before,after:updates})
    updates.forEach((item,i)=>scene.place([code,...followers][i],item.position))
    scene.select(code)
    editing.value=false
    message.value=props.workspace?(dirty.value?'เก็บใน Draft แล้ว':'ตรงกับข้อมูลที่บันทึกไว้'):'บันทึกแล้ว '+updates.length+' รายการ'+(result==='legacy'?' (ทีละรายการ)':'')
  }catch(err){
    message.value="บันทึกไม่สำเร็จ "+(err instanceof Error?err.message:"")
    view?.edit(code,turning.value,direct.value,horizontal.value,followers)
    if(!turning.value)configureGrid()
  }finally{saving.value=false}
}
function chooseFromList(code:string,event?:MouseEvent){
  if(props.workspace&&event&&(event.shiftKey||event.metaKey||event.ctrlKey)){extendSelection([code]);return}
  choose(code)
  if(props.floorMode&&!follow.value&&!busy.value&&selected.value===code)view?.focus(code)
}
function choose(code:string,extend=false){
  if(extend){extendSelection([code]);return}
  if(props.workspace&&editing.value&&!saving.value&&code&&selected.value!==code)void save()
  if(!ready.value || editing.value || updating.value)return
  if(props.workspace){
    extras.value=[]
    feedback.value=''
    if(measuring.value)measure(false)
  }
  message.value=''
  if(props.workspace&&code){
    if(!showAssets.value)showAssets.value=true
    properties.value=true
    layers.value=false
    if(innerWidth<900)list.value=false
  }
  selected.value=code
  view?.select(code)
  if(follow.value&&code)view?.focus(code)
  sync()
}
onMounted(async()=>{
  window.addEventListener('keydown',shortcut)
  if(props.workspace){
    window.addEventListener('beforeunload',warnBeforeUnload)
    window.addEventListener('pagehide',writeBackup)
    document.addEventListener('visibilitychange',onVisibility)
  }
  const {signal}=controller
  try{
    let assets:RoomItem[],width:number,depth:number,walls=false,height:number|undefined
    const locations=await fetch('/api/locations',{signal})
    if(!locations.ok)throw Error()
    const place=(await locations.json()).find((r:{kind:string,id:string})=>r.kind===(props.floorMode?'floor':'room')&&r.id===props.roomId)
    if(!place)throw Error()
    if(props.floorMode){
      const result=await fetch(floorPath(props.roomId)+'/size',{signal})
      if(!result.ok)throw Error()
      const size=await result.json()
      if(!size.width||!size.depth){dimensions.value=null;return}
      width=size.width;depth=size.depth;height=place.pose?.floorHeight??3
      dimensions.value={width,depth}
      const rows=await refreshMemberships()
      for(const row of rows)versions.value.set(row.placement.assetId,row.placement.version)
      assets=rows.map(unpack)
    }else{
      const res=await fetch('/api/assets/rooms/'+props.roomId,{signal})
      if(!res.ok)throw Error()
      assets=await res.json()
      width=place.roomPose?.width??5.2
      depth=place.roomPose?.depth??4
      walls=enclosed(place.spaceType)
    }
    if(signal.aborted)return
    try{view=office(host.value!,choose,sync,code=>{collision.value=code},assets,width,depth,walls,height,floorSpaces.value,props.floorMode)}
    catch{failed.value=true;return}
    const scene=view
    appearance()
    framePanels()
    if(props.workspace){
      pointerTools=scene.pointers(()=>!busy.value,extendSelection,text=>distance.value=text)
      updateMagnet()
    }
    codes.value=assets.map(a=>a.assetCode)
    for(const a of assets){
      const c=a.assetCode
      names.value[c]=a.assetName
      parents.value[c]=a.parentAssetId??null
      ids.value[c]=a.assetId
      locks.value[c]=a.locked
      if(a.positionX!=null)scene.place(c,{x:a.positionX,y:a.positionY,z:a.positionZ,rotationX:a.rotationX,rotationY:a.rotationY,rotationZ:a.rotationZ},false)
    }
    if(props.floorMode)scene.setHierarchy(ids.value,parents.value)
    scene.select('')
    const models=assets.filter(a=>a.modelId)
    const floorModelId=props.floorMode?place.modelId:null
    if(floorModelId||models.length){
      const catalog=await fetch('/api/catalog',{signal}).then(r=>r.json()).catch(()=>null)
      const missing:string[]=[]
      if(floorModelId&&!signal.aborted){
        const entry=catalog?.models?.find((m:{id:string})=>m.id===floorModelId)
        try{
          if(!entry?.fileName)throw Error()
          hasStructure.value=!!(await scene.loadFloorModel(floorModelId,entry.scale??1,signal))
          if(signal.aborted)return
          floorModelReady.value=true
        }catch(e){
          if(signal.aborted)return
          console.warn('Floor GLB',floorModelId,e)
          missing.push('ชั้น '+place.code)
        }
      }
      for(const a of models){
        if(signal.aborted)return
        const entry=catalog?.models?.find((m:{id:string})=>m.id===a.modelId)
        try{
          if(!entry?.fileName)throw Error()
          await scene.model(a.assetCode,a.modelId!,entry.scale??1,signal)
        }catch(e){if(!signal.aborted)console.warn('GLB',a.assetCode,e);missing.push(a.assetCode)}
      }
      if(missing.length)notice.value='ใช้รูปทรงสำรองแทน GLB ของ '+missing.join(', ')
    }
    if(signal.aborted)return
    slot.value=scene.freeSlot()
    ready.value=true
    recoverBackup()
    if(props.floorMode)configureGrid()
    if(props.focusCode && codes.value.includes(props.focusCode)){
      if(props.workspace)chooseFromList(props.focusCode)
      else choose(props.focusCode)
    }
  }catch{if(!signal.aborted)loadError.value='โหลดข้อมูลไม่ได้ โปรดตรวจสอบ Backend แล้วเปิดพื้นที่ใหม่'}
})
type RoomItem={assetCode:string,assetName:string,assetId:number,locked:boolean,parentAssetId?:number|null,modelId?:string|null,
  positionX:number|null,positionY:number,positionZ:number,rotationX:number,rotationY:number,rotationZ:number}
const controller=new AbortController()
onBeforeUnmount(()=>{
  if(backupTimer!==undefined)writeBackup()
  window.removeEventListener('pagehide',writeBackup)
  document.removeEventListener('visibilitychange',onVisibility)
  controller.abort()
  window.removeEventListener('keydown',shortcut)
  window.removeEventListener('beforeunload',warnBeforeUnload)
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
const list=ref(innerWidth>=760),layers=ref(false),properties=ref(true),shadows=ref(true)
const floorSize=ref<InstanceType<typeof FloorSize>>()
const showAssets=ref(true),regions=ref(true)
function framePanels(){
  if(props.workspace)view?.panels(list.value||layers.value,properties.value&&!!selected.value)
}
watch([list,layers,properties,selected],framePanels,{flush:'post'})
watch(showAssets,visible=>{
  if(!visible)choose('')
  view?.assetVisibility(visible)
},{flush:'sync'})
function appearance(){if(props.workspace)view?.appearance(!!props.dark,shadows.value,regions.value)}
watch([()=>props.dark,shadows,regions],appearance)
function canLeave(){
  if(saving.value||updating.value||floorSize.value?.saving)return false
  if(dirty.value||editing.value||selected.value&&pendingParent.value||floorSize.value?.editing){
    writeBackup()
    const info=backupFailed.value?'สำรองร่างใหม่ไม่ได้ การแก้ไขอาจสูญหาย':backupStatus.value?'กู้คืนตำแหน่งได้เมื่อเปิดชั้นนี้ในเบราว์เซอร์เดิม':''
    const other=pendingParent.value||floorSize.value?.editing?'การแก้ไขความสัมพันธ์หรือขนาดชั้นจะถูกละทิ้ง':''
    return window.confirm(['ยังไม่ได้บันทึกลงฐานข้อมูล',info,other,'ต้องการออกจากแปลนชั้นนี้หรือไม่'].filter(Boolean).join('\n'))
  }
  return true
}
function toggleProperties(){
  properties.value=!properties.value
  if(properties.value&&innerWidth<900)list.value=layers.value=false
}
function togglePanel(layer:boolean){
  if(layer){layers.value=!layers.value;list.value=false}
  else{list.value=!list.value;layers.value=false}
  if(innerWidth<900&&(list.value||layers.value))properties.value=false
}
defineExpose({canLeave})
</script>
<template>
<div :class="workspace?'studio':'plain-room'">
<div v-if="workspace&&ready" class="draft-dock">
<button title="ประวัติและเปรียบเทียบเวอร์ชัน · บันทึกหรือคืนค่า Draft ก่อนเปิด" :disabled="busy||dirty||pendingParent||floorSize?.editing" @click="showRevisions=true">ประวัติ</button>
<RevisionHistory v-if="showRevisions" :floor="roomId" :unchanged="floorUnchanged" :current="currentPlacement" :restore="restoreRevision" @close="showRevisions=false"/>
<small v-if="backupStatus" :class="{waiting:backupFailed}" style="position:absolute;right:0;bottom:calc(100% + 5px);background:var(--paper);padding:4px 9px;border-radius:8px;white-space:nowrap" :style="{color:backupFailed?'#b45309':'var(--muted)'}">{{backupStatus}}</small>
<button :disabled="!dirty" :class="{waiting:dirty}" :aria-expanded="reviewing" @click="reviewing=!reviewing">{{dirty?'รอบันทึก '+pending.size+' ชิ้น':editing?'กำลังแก้ไข':'ไม่มีรายการค้าง'}}</button>
<button class="primary" title="⌘S / Ctrl+S" :disabled="(!dirty&&!editing)||saving||updating" @click="saveAll">บันทึกทั้งหมด</button>
<section v-if="reviewing&&dirty" class="review">
<div class="review-head"><b>รายการรอบันทึก · {{pending.size}}/100</b><button @click="reviewing=false" aria-label="ปิดรายการรอบันทึก">×</button></div>
<p>Draft แยกตามชั้นในเบราว์เซอร์นี้ กดบันทึกทั้งหมดเพื่ออัปเดตฐานข้อมูล</p>
<p v-if="batchError" role="alert">{{batchError}}</p>
<article v-for="row in pendingRows" :key="row.id">
<strong>{{row.code}} · {{names[row.code]}}</strong>
<div v-for="axis in [...moveAxes,...axes]" :key="axis">
<template v-if="row.original[axis]!==row.position[axis]">{{axis.toUpperCase().replace('ROTATION','หมุน ')}}　{{row.original[axis]}} → {{row.position[axis]}} {{axis.length===1?'ม.':'°'}}</template>
</div>
<button :disabled="busy" @click="reviewing=false;chooseFromList(row.code)">ดูตำแหน่ง</button>
<button :disabled="busy" @click="revertChanges([row])">คืนค่า</button>
</article>
<button :disabled="busy" @click="revertChanges(pendingRows)">คืนค่าทั้งชุด</button>
</section>
</div>
<div v-if="workspace" class="dock">
<button aria-label="รายการทรัพย์สิน" :aria-pressed="list" @click="togglePanel(false)"><PanelLeft/>ทรัพย์สิน</button>
<button aria-label="เลเยอร์" :aria-pressed="layers" @click="togglePanel(true)"><Layers/>เลเยอร์</button>
</div>
<section v-if="floorMode" class="floor-title panel" v-show="!workspace||list||!dimensions">
<strong>{{roomLabel}}</strong>
<SpaceEditor v-if="dimensions" :floor-id="roomId" :size="dimensions" :label="roomLabel"
 :model-image="floorModelReady ? view?.floorPlanImage : undefined"
 :disabled="dirty||editing||saving||updating||(!ready&&!failed)" @closed="emit('changed',selected)"/>
<FloorSize ref="floorSize" v-if="dimensions!==undefined" :current="dimensions" :id="roomId" :disabled="dirty||editing||saving||updating" @saved="emit('changed',selected)"/>
<button :disabled="editing||saving||updating" @click="(!workspace||canLeave())&&emit('changed',selected)">โหลดใหม่</button>
</section>
<section v-if="dimensions!==null" class="room panel" :class="{floor:floorMode}" :style="{'--sidebar':sidebar+'px'}">
<div>
<div class="history">
<template v-if="floorMode">
<button :disabled="busy" :aria-pressed="!top" @click="switchView(false)">3D</button>
<button :disabled="busy" :aria-pressed="top" @click="switchView(true)">2D · ด้านบน</button>
<button v-if="workspace" aria-label="วัดระยะ" title="วัดระยะสองจุด" :aria-pressed="measuring" :disabled="busy" @click="measure(!measuring)"><Ruler/>วัดระยะ</button>
<div class="layer-menu" v-show="!workspace||layers">
<strong v-if="workspace">เลเยอร์และการจัดวาง</strong>
<template v-if="workspace">
<label>ดูดแนวผนังและวัตถุ (12 ซม.)<input type="checkbox" v-model="smart"></label>
<label>วางบนพื้นผิวเมื่อลาก<input type="checkbox" v-model="surface"></label>
<label>สแนปมุมหมุน<select v-model.number="angleStep"><option :value="0">อิสระ</option><option v-for="n in [1,15,45,90]" :key="n" :value="n">{{n}}°</option></select></label>
</template>
<template v-if="!top">
<button :disabled="!ready" :aria-pressed="locked" @click="lockPivot(!locked)">{{locked?'ปลดล็อกจุดหมุน':'ล็อกจุดหมุน'}}</button>
<label><input type="checkbox" v-model="follow" :disabled="locked||!ready" @change="follow && selected && view?.focus(selected)"> ตาม Asset ที่เลือก</label>
</template>
<template v-if="floorSpaces.length">
<label><input type="checkbox" v-model="showWalls" :disabled="top"> ผนังห้อง</label>
<label><input type="checkbox" v-model="showNames"> ชื่อพื้นที่</label>
</template>
<label v-if="floorModelReady"><input type="checkbox" v-model="showFloorModel"> โมเดลชั้น GLB</label>
<template v-if="hasStructure">
<label>ผนังอาคาร <select v-model="wallMode" :disabled="!showFloorModel" aria-label="ผนังอาคาร">
<option value="auto">อัตโนมัติ</option><option value="solid">แสดงทั้งหมด</option>
<option value="faded">โปร่งใส</option><option value="hidden">ซ่อน</option></select></label>
<label>เสา <select v-model="columnMode" :disabled="!showFloorModel" aria-label="เสา">
<option value="solid">แสดง</option><option value="faded">โปร่งใส</option><option value="hidden">ซ่อน</option></select></label>
<label title="ตรวจแม้ซ่อนโมเดลชั้น"><input type="checkbox" v-model="protect" :disabled="saving"> ป้องกันชนผนังและเสา</label>
</template>
<small v-else-if="floorModelReady">ไม่พบชื่อผนังหรือเสาที่รองรับใน GLB</small>
<label><input type="checkbox" v-model="showGrid" :disabled="!gridCm"> ตาราง</label>
<label v-if="workspace&&floorSpaces.length">ขอบเขตพื้นที่<input type="checkbox" v-model="regions"></label>
<label v-if="workspace">ทรัพย์สิน<input type="checkbox" :disabled="busy||!!(selected&&pendingParent)" v-model="showAssets"></label>
<label v-if="workspace">เงา<input type="checkbox" v-model="shadows"></label>
<label><template v-if="workspace">ระยะสแนป</template><select aria-label="ระยะสแนป" v-model.number="gridCm"><option :value="0">อิสระ</option><option v-for="n in [1,5,10,25,50,100]" :key="n" :value="n">{{n}} ซม.</option></select></label>
</div>
</template>
<button title="⌘Z / Ctrl+Z" :disabled="busy || !history.undo.length" @click="restore('undo')"><Undo2/>ย้อนกลับ ({{history.undo.length}})</button>
<button title="⇧⌘Z / Ctrl+Y" :disabled="busy || !history.redo.length" @click="restore('redo')"><Redo2/>ทำซ้ำ ({{history.redo.length}})</button>
<button v-if="workspace" @click="home">ทั้งชั้น</button>
<button v-if="workspace&&selected" aria-label="คุณสมบัติ" :aria-pressed="properties" @click="toggleProperties()"><PanelRight/></button>
<div role="status">{{measuring?distance:feedback}}</div>
</div>
<div ref="host" class="scene" @dragover.prevent @drop.prevent="dropAsset" v-show="!failed"></div>
<p v-if="failed">เปิดฉากไม่ได้ กรุณาตรวจสอบการรองรับ WebGL 2 ของเบราว์เซอร์</p>
<div class="bar">{{editing && turning?(horizontal?'ลากซ้าย–ขวาเพื่อหมุนรอบแกน Y':direct?'ลากเพื่อหมุนอิสระ · กด Shift ค้างเพื่อหมุนทีละแกน (แนวนอน Y · แนวตั้ง X)':'ลากวงแหวน X แดง · Y เขียว · Z น้ำเงิน'):editing?(top?'ลากลูกศร X หรือ Z เพื่อย้าย':'ลากลูกศรสีแดง X · เขียว Y · น้ำเงิน Z'):top?'ลากเพื่อเลื่อนแปลน · เลื่อนเพื่อซูม':floorMode?(locked?'ล็อกจุดหมุนแล้ว · ลากหมุน · เลื่อนซูม':'ดับเบิลคลิกพื้นหรือ Asset เพื่อกำหนดจุดหมุน · ลากขวาเพื่อเลื่อน · T สลับมุมมอง'):'ลากเพื่อหมุน · เลื่อนเพื่อซูม · คลิกเพื่อเลือก'}}<button @click="home">{{floorMode?'ทั้งชั้น (Home)':'คืนมุมมอง'}}</button></div>
</div>
<aside id="room-assets">
<div class="asset-browser" v-show="!workspace||list">
<div class="splitter" role="separator" tabindex="0" aria-orientation="vertical"
  aria-label="ปรับความกว้างรายการอุปกรณ์" aria-controls="room-assets"
  aria-valuemin="220" aria-valuemax="400" :aria-valuenow="sidebar"
  :aria-valuetext="sidebar+' พิกเซล'" title="ลากเพื่อปรับความกว้าง · ดับเบิลคลิกเพื่อคืนค่า 260 px"
  @pointerdown="startResize" @pointermove="resizeSidebar" @lostpointercapture="stopResize"
  @dblclick="rememberWidth(260)" @keydown.left.prevent="rememberWidth(sidebar+10)"
  @keydown.right.prevent="rememberWidth(sidebar-10)" @keydown.home.prevent="rememberWidth(220)"
  @keydown.end.prevent="rememberWidth(400)" @keydown.enter.prevent="rememberWidth(260)"></div>
<span v-if="!workspace">{{roomLabel||'ห้องทำงาน · ผังตัวอย่าง'}}</span>
<p v-if="loadError" role="alert">{{loadError}}</p>
<p v-else-if="!ready&&!failed">กำลังโหลดพื้นที่…</p>
<p v-if="notice">{{notice}}</p>
<p v-if="dirty" class="drag-hint">บันทึกหรือคืนค่า Draft ก่อนเพิ่ม ย้ายข้ามชั้น หรือล็อกทรัพย์สิน</p>
<RoomAssets ref="manager" v-if="ready" :studio="!!workspace" :floor-mode="floorMode" :group="floorMode?floorGroup:[]" :room-id="roomId" :disabled="busy||measuring||dirty" :selected="selected" :id="extras.length?undefined:ids[selected]"
 :blocked="!!locks[selected]||parents[selected]!=null||(floorMode?children.some(c=>locks[c]):children.length>0)" :x="slot.x" :z="slot.z" @changed="emit('changed',$event)"/>
<p v-if="ready&&!codes.length">ยังไม่มีทรัพย์สินในพื้นที่</p>
<input v-if="floorMode&&ready" type="search" v-model="query" placeholder="ค้นหารหัสหรือชื่อ" aria-label="ค้นหาบนชั้น">
<OtherFloorSearch v-if="workspace&&ready" :floors="workspace.filter(f=>f.id!==roomId)" :query="query" :disabled="busy" @jump="(id,code)=>emit('jump',id,code)"/>
<div v-if="floorMode&&ready">{{filtered.length}} / {{codes.length}} รายการ</div>
<div v-if="workspace&&ready" class="drag-hint">ลากลงแปลนเพื่อย้าย · Shift + คลิกเลือกหลายชิ้น · Shift + ลากครอบใน 2D</div>
<div class="asset-list" :class="{limited:floorMode}">
<button v-for="code in filtered" :key="code" :disabled="(!workspace&&editing)||saving||updating" :aria-pressed="selected===code||extras.includes(code)" :draggable="!!workspace&&!locks[code]" @dragstart="dragAsset($event,code)" @click="chooseFromList(code,$event)">
<strong>{{code}} <i v-if="pending.has(code)" aria-label="รอบันทึก">●</i> <Lock v-if="locks[code]" aria-label="ล็อกแล้ว"/><LockOpen v-else-if="locks[code]===false" aria-label="ปลดล็อกอยู่"/></strong>{{names[code]??'กำลังโหลด…'}}</button>
</div>
</div>
<div v-if="ready && selected && ids[selected] && !failed" v-show="!workspace||properties" class="tools">
<div v-if="workspace" class="prop-name">{{extras.length?'เลือก '+selection.length+' ชิ้น':'คุณสมบัติ · '+names[selected]}}</div>
<div v-if="extras.length" class="batch">
<div>{{selection.join(' · ')}}</div>
<div>ย้ายและหมุนโดยอ้างอิง {{selected}} · รวม {{movement.length}} ชิ้น</div>
<template v-if="!editing">
<button :disabled="busy" @click="extras=[]">เลือกเฉพาะ {{selected}}</button>
<template v-if="movement.length===selection.length">
<div>จัดแนวแล้วตรวจสอบก่อนบันทึก</div>
<div class="turns" v-for="axis in (['x','z'] as const)" :key="axis">
<button :disabled="busy||!!blockedBy" @click="arrangeSelection(axis,false)">จัดแนว {{axis.toUpperCase()}}</button>
<button :disabled="busy||!!blockedBy||selection.length<3" @click="arrangeSelection(axis,true)">เว้นระยะ {{axis.toUpperCase()}}</button>
</div></template>
<div v-else>เลือกอุปกรณ์ที่เชื่อมโยงให้ครบก่อนจัดแนว</div>
</template></div>
<strong>{{selected}}</strong> · เมตร
<div v-if="floorMode">{{memberships[selected]}}</div>
<div>X {{coords.x}} · Y {{coords.y}} · Z {{coords.z}}</div>
<div>X {{coords.rotationX}}° · Y {{coords.rotationY}}° · Z {{coords.rotationZ}}°</div>
<fieldset v-if="!editing && supportsParents&&!extras.length" class="grid-options" :disabled="dirty || updating || locks[selected]">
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
<button v-if="!extras.length&&typeof locks[selected]==='boolean'" :disabled="dirty||updating" @click="toggleLock">
{{locks[selected]?'ปลดล็อกตำแหน่ง':'ล็อกตำแหน่ง'}}</button>
<div v-else-if="!extras.length">กรุณาอัปเดต Backend เพื่อใช้ปุ่มล็อก</div>
<p v-if="blockedBy" role="status">{{blockedBy}} ถูกล็อก {{blockedBy===selected?'':'· ปิดการเคลื่อนอุปกรณ์ตามเพื่อย้ายเฉพาะชิ้นหลัก'}}</p>
<button class="primary" :disabled="!!blockedBy || updating || pendingParent" @click="begin(false)">ย้ายตำแหน่ง</button>
<button :disabled="!!blockedBy || updating || pendingParent" @click="begin(true,true)">หมุนแนวราบ</button>
<button :disabled="!!blockedBy || updating || pendingParent" @click="begin(true)">หมุนอิสระ</button>
</template>
<template v-else>
<fieldset v-if="turning" :disabled="saving">
<label v-if="workspace">สแนปมุมหมุน<select v-model.number="angleStep"><option :value="0">อิสระ</option><option v-for="n in [1,15,45,90]" :key="n" :value="n">{{n}}°</option></select></label>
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
<div v-if="floorMode" class="turns">
<label v-for="axis in moveAxes" :key="axis">{{axis.toUpperCase()}}
<input type="number" step="0.01" :value="coords[axis]" @change="inputPosition($event,axis)"></label>
</div>
<label>ระยะสแนป X / Z
<select v-model.number="gridCm">
<option :value="0">เลื่อนอิสระ</option>
<option v-for="cm in [1,5,10,25,50,100]" :key="cm" :value="cm">{{cm}} ซม.</option>
</select></label>
<label v-if="floorModelReady"><input type="checkbox" v-model="showFloorModel"> โมเดลชั้น GLB</label>
<label><input type="checkbox" v-model="showGrid" :disabled="!gridCm"> แสดงเส้นตาราง</label>
<button :disabled="!gridCm" @click="view?.alignGrid()">จัด X / Z เข้าตาราง</button>
<template v-if="workspace">
<label><input type="checkbox" v-model="smart"> ดูดแนวผนังและวัตถุ</label>
<label><input type="checkbox" v-model="surface"> วางบนพื้นผิวเมื่อปล่อยแกนย้าย</label>
<div class="turns"><button @click="view?.land(false)">วางบนพื้น</button><button @click="view?.land(true)">วางบนพื้นผิว</button></div>
</template>
<small>แกน Y ปรับความสูงได้อิสระ</small>
</fieldset>
<div v-if="collision==='ROOM'" class="danger" role="alert">วัตถุเกินขอบเขตพื้นที่ กรุณาตรวจสอบขนาดและตำแหน่ง</div>
<div v-else-if="collision==='#wall'||collision==='#column'" class="danger" role="alert">ชน{{collision==='#wall'?'ผนังอาคาร':'เสาอาคาร'}} กรุณาปรับตำแหน่งหรือมุมหมุน</div>
<div v-else-if="collision" class="danger" role="alert">ชน {{collision}} · {{names[collision]}} กรุณาปรับตำแหน่งหรือมุมหมุน</div>
<button class="primary" :disabled="saving" @click="save">{{workspace?'เก็บใน Draft':'บันทึก'}}</button>
<button :disabled="saving" @click="cancel">ยกเลิก</button>
</template>
<div role="status">{{message}}</div>
</div>
</aside>
</section>
</div>
</template>
<style scoped>
.plain-room,.plain-room .layer-menu,.plain-room .asset-browser{display:contents}

.floor-title{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:12px 16px;margin-bottom:12px}
.floor-title strong{margin-right:auto}
.history label{display:flex;align-items:center;gap:6px}
.history input{width:auto}
.history select{font:inherit;color:inherit;border:1px solid #ccd9ea;border-radius:7px;padding:7px}
.history button[aria-pressed=true]{background:#095dc6;color:white}
.asset-list{display:grid;gap:4px;grid-column:1/-1}
.asset-list.limited{max-height:24vh;overflow:auto}
.asset-list button{width:100%}
aside input[type=search]{grid-column:1/-1}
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
  aside .asset-list button{padding:8px;font-size:14px}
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
.grid-options input[type=checkbox]{width:auto;accent-color:#095dc6}
.turns input{min-width:0;width:100%}
.grid-options button{margin:0;background:#e2efff;color:#095dc6}
.grid-options small{color:#526580;border:none;letter-spacing:0;font-size:13px;padding:0;margin:0}
.linked{padding:9px;background:#edf5ff;border-radius:8px;margin:8px 0;font-size:13px}
.linked input{width:auto;accent-color:#095dc6}
.linked label{font-weight:600}
.history{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:10px;color:#305077;font-size:14px}
.history button{background:#e9f2ff;color:#085ecf}
.history button:enabled:hover{background:#d6e7ff}
aside .asset-list button strong{display:flex;align-items:center;gap:5px;max-width:100%}
aside .asset-list button{white-space:normal;line-height:1.5}
.tools button{max-width:100%;padding-inline:8px}
@media(min-width:821px){
  .floor aside{max-height:max(560px,calc(100dvh - 270px));overflow-y:auto}
  .floor .splitter{left:0;width:10px}
  .floor .scene{height:clamp(400px,calc(100dvh - 410px),1000px)}
  .room>div:first-child{display:flex;flex-direction:column}
  .scene{flex:1 0 auto;position:relative}
  .scene :deep(canvas){position:absolute;inset:0}
}
</style>
<style scoped>
.studio{position:absolute;inset:0;display:grid;grid-template-columns:min(300px,calc(100vw - 28px)) 1fr;grid-template-rows:auto minmax(0,1fr);padding:72px 14px 74px;pointer-events:none}
.studio .room,.studio .room>div:first-child,.studio aside{display:contents}
.studio .room .scene{position:absolute;inset:0;height:100%;width:100%;pointer-events:auto}
.studio .splitter,.studio .bar button,.studio .history>div:empty{display:none}
.studio :is(.dock,.floor-title,.history,.asset-browser,.tools,.layer-menu,.bar){position:relative;z-index:2;pointer-events:auto;border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:16px;box-shadow:var(--shade);padding:14px;scrollbar-width:thin}
.studio :is(.dock,.history){position:absolute;top:14px;display:flex;gap:4px;padding:4px;align-items:center;border-radius:14px}
.studio .dock{left:14px}
.studio .history{flex-wrap:nowrap;white-space:nowrap}
.studio .history>div[role=status]{position:absolute;top:54px;left:50%;transform:translateX(-50%);background:var(--paper);padding:6px;border-radius:6px}
.studio .history button[aria-pressed=true]:hover{background:#105baa}
.studio :deep(dialog .board),.studio :deep(dialog .info){background:var(--soft);color:var(--ink)}
.studio :deep(dialog .hint){color:var(--muted)}
.studio .layer-menu{position:fixed;left:14px;top:72px;width:min(300px,calc(100vw - 28px));max-height:calc(100dvh - 145px);overflow:auto;display:grid;gap:9px;white-space:normal}
.studio .history{left:225px;right:150px;width:max-content;max-width:calc(100% - 380px);margin:auto}
.studio .layer-menu label{justify-content:space-between;min-height:29px}
.studio input[type=checkbox]{order:1;width:17px;height:17px;accent-color:#186ccb}
.studio .floor-title,.studio .asset-browser{grid-column:1;overflow:auto;align-self:start;max-height:100%}
.studio .floor-title{grid-row:1;margin:0 0 8px;gap:5px;max-height:42dvh}
.studio .floor-title strong{display:block;width:100%;font-size:15px;margin-bottom:4px}
.studio .asset-browser{display:grid;gap:7px;grid-row:2;grid-template-columns:minmax(0,1fr)}
.studio .asset-list{max-height:none}
.studio .tools{position:absolute;right:14px;top:72px;width:min(292px,calc(100% - 28px));max-height:calc(100% - 144px);overflow:auto;font-size:14px}
.studio .tools fieldset>label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0}
.studio .tools fieldset>label select{padding:6px;max-width:62%}
.studio .draft-dock{position:absolute;bottom:14px;right:14px;z-index:5;pointer-events:auto;display:flex;gap:5px;padding:4px;background:var(--paper);border:1px solid var(--line);box-shadow:var(--shade);border-radius:14px}
.studio .draft-dock .waiting{background:#fff1d4;color:#884700}
.studio .asset-list i{color:#ff9d12;font-style:normal}
.studio .review{position:absolute;bottom:54px;right:0;max-height:calc(100dvh - 150px);overflow:auto;background:var(--paper);width:min(335px,calc(100vw - 28px));padding:14px;border-radius:16px;box-shadow:var(--shade);border:1px solid var(--line);overflow-wrap:anywhere}
.studio .review-head{display:flex;justify-content:space-between;align-items:center}
.studio .review p{font-size:13px;color:var(--muted)}
.studio .review [role=alert]{color:#e86839}
.studio .review article{border-block-start:1px solid var(--line);padding:10px 0}
.studio .review article button{margin:6px 4px 0 0}
@media(max-width:900px){
 .studio .draft-dock{bottom:65px;right:8px;font-size:12px}
 .studio .review{max-height:calc(100dvh - 240px)}
 .studio .tools,.studio .layer-menu{max-height:calc(100dvh - 240px)}
}
.studio .drag-hint,.studio .batch{font-size:12px;color:var(--muted)}
.studio .asset-list button[draggable=true]{cursor:grab}
.studio .batch{padding:8px;background:var(--soft);border-radius:9px;margin-bottom:8px}
.studio .prop-name{font-size:16px;font-weight:650;margin-bottom:8px;overflow-wrap:anywhere}
.studio .tools>button{display:flex;align-items:center;width:100%}
.studio .bar{position:absolute;bottom:14px;left:14px;padding:9px 12px;color:var(--muted);max-width:30%;font-size:12px;pointer-events:none}
.studio :deep(strong){color:var(--blue)}
.studio :deep(button),.studio :deep(select),.studio :deep(input:not([type=checkbox])),.studio .linked,.studio :deep(.size){background:var(--soft);color:var(--ink);border-color:var(--line);font:inherit;border-radius:9px}
.studio :deep(button){min-height:36px;padding:7px 10px;gap:5px;flex:none}
.studio :deep(button:hover){box-shadow:inset 0 0 0 1px var(--blue)}
.studio :deep(button.primary),.studio button[aria-pressed=true]{background:#1467c5;color:white;box-shadow:none}
.studio button[aria-pressed=true] strong{color:white}
.studio .asset-list button{gap:0;flex-direction:row;justify-content:space-between;align-items:center;text-align:right;font-size:13px}
.studio .asset-list strong{flex-shrink:0;margin-right:8px}
.studio :deep(input::placeholder),.studio .grid-options small{color:var(--muted)}
.studio :deep(dialog){background:var(--paper);color:var(--ink)}
.studio :deep(dialog button.danger),.studio .danger{color:#e24a42}
.studio :deep(dialog),.studio :deep(dialog *){pointer-events:auto}
.studio .asset-browser p{margin:0}
@media(max-width:1080px){
 .studio{padding-top:116px}
 .studio .history{top:59px;left:10px;right:10px;max-width:calc(100% - 20px)}
 .studio .tools,.studio .layer-menu{top:116px;max-height:calc(100% - 186px)}
 .studio .bar{display:none}
 .studio .dock{top:7px;left:7px}
 .studio .history button,.studio .dock button{font-size:12px;padding:5px;gap:3px}
 .studio .history button svg{display:none}
 .studio .history button[aria-label] svg{display:block}
}
@media(max-width:540px){
 .studio .history{flex-wrap:wrap;justify-content:center}
 .studio .history button{font-size:11px;min-height:30px;padding:4px}
 .studio .dock button{font-size:0;gap:0;padding:7px}
}
</style>
