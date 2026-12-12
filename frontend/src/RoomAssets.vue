<script setup lang="ts">
import {ref,onBeforeUnmount} from 'vue'
import {floorError,groupChanges,initialGroup,placeGroup,saveChanges,type Placement,type Relative} from './floorAssets'
type Item={parentAssetId?:number|null,assetId:number,assetCode:string,assetName:string}
const props=defineProps<{studio?:boolean,floorMode?:boolean,group:Placement[],roomId:string,disabled:boolean,selected:string,id?:number,blocked:boolean,x:number,z:number}>()
const emit=defineEmits<{changed:[code:string]}>()
const dialog=ref<HTMLDialogElement>(),q=ref(''),items=ref<Item[]>([]),page=ref(0),total=ref(0)
const removing=ref(false),loading=ref(false),saving=ref(false),error=ref('')
let seq=0
onBeforeUnmount(()=>seq++)
async function search(n=0){
  const token=++seq
  page.value=n
  loading.value=true
  items.value=[]
  error.value=''
  try{
    const res=await fetch('/api/assets/available?page='+n+'&q='+encodeURIComponent(q.value.trim()))
    if(!res.ok)throw Error()
    const data=await res.json()
    if(token===seq){items.value=data.items;total.value=data.total}
  }catch{if(token===seq)error.value='ค้นหาไม่ได้ กรุณาลองอีกครั้ง'}
  finally{if(token===seq)loading.value=false}
}
type Place={id:string,parentId:string,kind:string,code:string,name:string}
const transferring=ref(false),destination=ref(''),targets=ref<Place[]>([])
const x=ref(0),z=ref(0)
async function transfer(){
  dropped.value=undefined
  palette.value=false
  removing.value=false
  transferring.value=true
  destination.value=error.value=''
  x.value=z.value=0
  targets.value=[]
  dialog.value?.showModal()
  const token=++seq
  try{
    const res=await fetch('/api/locations')
    if(!res.ok)throw Error()
    const rows:Place[]=await res.json()
    const floor=rows.find(r=>r.kind==='room'&&r.id===props.roomId)?.parentId
    if(token!==seq)return
    if(props.floorMode){
      targets.value=rows.filter(r=>r.kind==='floor'&&r.id!==props.roomId).map(r=>({...r,
        name:(rows.find(b=>b.kind==='building'&&b.id===r.parentId)?.name??'')+' / '+r.name}))
      if(!targets.value.length)error.value='ยังไม่มีชั้นอื่น'
      return
    }
    targets.value=rows.filter(r=>r.kind==='room'&&r.parentId===floor&&r.id!==props.roomId)
    if(!targets.value.length)error.value='ยังไม่มีพื้นที่อื่นในชั้นนี้'
  }catch{error.value='โหลดพื้นที่ไม่ได้'}
}
const palette=ref(false),dropped=ref<Item>()
function togglePalette(){
  palette.value=!palette.value
  if(palette.value){q.value='';void search()}
}
function drop(code:string,px:number,pz:number){
  if(!props.studio||!palette.value||props.disabled||!code)return
  const item=items.value.find(a=>a.assetCode===code&&a.parentAssetId==null)
  if(!item)return
  dropped.value=item
  removing.value=transferring.value=false
  error.value=''
  x.value=+px.toFixed(3)
  z.value=+pz.toFixed(3)
  dialog.value?.showModal()
}
defineExpose({drop})
function open(remove:boolean){
  palette.value=false
  dropped.value=undefined
  transferring.value=false
  removing.value=remove
  error.value=q.value=''
  x.value=props.x
  z.value=props.z
  if(!remove)void search()
  dialog.value?.showModal()
}
async function change(item?:Item){
  if(saving.value)return
  saving.value=true
  error.value=''
  try{
    if(props.floorMode){
      if(item){
        const response=await fetch('/api/assets/'+item.assetId+'/placement-group')
        if(!response.ok)throw Error(floorError(response.status))
        const members:Relative[]=await response.json()
        if(members.length>1&&!window.confirm('เพิ่มทั้งกลุ่ม '+members.map(m=>m.assetCode).join(', ')+' ไปยังชั้นนี้?'))return
        await placeGroup(initialGroup(members,props.roomId,x.value,z.value))
      }else if(transferring.value){
        await placeGroup(groupChanges(props.group,destination.value,x.value,z.value))
      }else{
        await saveChanges(groupChanges(props.group))
      }
      dialog.value?.close()
      emit('changed',item?.assetCode??'')
      return
    }
    const response=await fetch('/api/assets/'+(item?.assetId??props.id)+'/rooms/'+props.roomId+(transferring.value?'/transfer/'+destination.value:''),{
      method:item||transferring.value?'PUT':'DELETE',headers:{'Content-Type':'application/json'},
      body:item||transferring.value?JSON.stringify({x:item?props.x:x.value,y:0,z:item?props.z:z.value,rotationX:0,rotationY:0,rotationZ:0}):undefined})
    if(!response.ok){
      error.value=response.status===423?'ทรัพย์สินถูกล็อก':'บันทึกไม่ได้ กรุณาตรวจสอบห้องและความสัมพันธ์ของทรัพย์สินอีกครั้ง'
      return
    }
    dialog.value?.close()
    emit('changed',item?.assetCode??'')
  }catch(e){error.value=e instanceof Error?e.message:'เชื่อมต่อไม่ได้ กรุณาเปิดพื้นที่ใหม่เพื่อตรวจสอบ'}
  finally{saving.value=false}
}
</script>
<template>
<div class="manage">
<button class="primary" :disabled="disabled" @click="open(false)">＋ เพิ่มทรัพย์สินเข้าพื้นที่</button>
<button v-if="studio" :disabled="disabled" :aria-pressed="palette" @click="togglePalette">ลากจากทะเบียน</button>
<div v-if="studio&&palette" class="palette">
<input type="search" placeholder="ค้นหาทรัพย์สินที่ยังไม่วาง" v-model="q" @input="search()">
<div v-if="loading">กำลังค้นหา…</div>
<div v-else-if="!items.length">{{error||'ไม่มีทรัพย์สินที่พร้อมวาง'}}</div>
<button v-for="a in items" :key="a.assetId" :disabled="disabled||a.parentAssetId!=null" :draggable="!disabled&&a.parentAssetId==null" @dragstart="$event.dataTransfer?.setData('application/x-new-asset',a.assetCode)" @click="drop(a.assetCode,props.x,props.z)">{{a.assetCode}} · {{a.assetName}}</button>
<div v-if="total>10"><button :disabled="!page||loading" @click="search(page-1)">ก่อนหน้า</button><button :disabled="(page+1)*10>=total||loading" @click="search(page+1)">ถัดไป</button></div>
</div>
<button v-if="id" :disabled="disabled||blocked" @click="transfer">ย้าย {{selected}} ไป{{floorMode?'ชั้นอื่น':'พื้นที่อื่น'}}</button>
<button v-if="id" :disabled="disabled||blocked" @click="open(true)">นำ {{selected}} {{floorMode?'รวม '+group.length+' ชิ้น':''}} ออกจากพื้นที่</button>
<div v-if="floorMode&&group.length>1">ย้ายหรือนำออกพร้อมกัน {{group.length}} ชิ้น</div>
<div v-if="floorMode&&id&&blocked">เลือกทรัพย์สินหลักและปลดล็อกทั้งกลุ่มก่อน</div>
<small v-else-if="id && blocked">ปลดล็อกและแยกความสัมพันธ์ก่อนนำออก</small>
</div>
<dialog ref="dialog" @cancel="saving && $event.preventDefault()">
<form v-if="dropped" @submit.prevent="change(dropped)">
<h2>วาง {{dropped.assetCode}} · {{dropped.assetName}}</h2>
<p>ตรวจสอบตำแหน่งก่อนเพิ่มลงชั้นนี้ โดยใช้ระดับความสูงเริ่มต้นจากทะเบียน</p>
<label>X (ม.)<input type="number" required step=".001" v-model.number="x"></label>
<label>Z (ม.)<input type="number" required step=".001" v-model.number="z"></label>
<button class="primary" :disabled="saving">ยืนยันเพิ่มทรัพย์สิน</button>
</form>
<form v-else-if="transferring" @submit.prevent="change()">
<h2>ย้าย {{selected}} {{floorMode?'ข้ามชั้น':'ภายในชั้นนี้'}}</h2>
<select required v-model="destination"><option value="">เลือกปลายทาง</option>
<option v-for="r in targets" :key="r.id" :value="r.id">{{r.code}} · {{r.name}}</option></select>
<p v-if="floorMode">ระบุจุดอ้างอิงจากกึ่งกลางชั้นปลายทางที่กำหนดขนาดแล้ว · {{group.length}} ชิ้น โปรดตรวจสอบพื้นที่ว่างก่อนย้าย</p>
<p v-else>วางบนพื้นโดยวัดจากจุดกลางพื้นที่ใหม่และตั้งมุมหมุนเป็น 0° โปรดตรวจสอบตำแหน่งว่างก่อนย้าย</p>
<label>X (ม.)<input required type="number" step="0.001" v-model.number="x"></label>
<label>Z (ม.)<input required type="number" step="0.001" v-model.number="z"></label>
<button class="primary" :disabled="saving||!destination">ยืนยันย้าย</button>
</form>
<template v-else>
<h2>{{removing?'นำออกจากพื้นที่':'เพิ่มทรัพย์สินเข้าพื้นที่'}}</h2>
<p v-if="removing">นำ {{selected}} {{floorMode?'รวม '+group.length+' ชิ้น':''}} ออกจากพื้นที่และล้างพิกัดเดิมหรือไม่? รายการจะยังอยู่ในทะเบียน</p>
<template v-else>
<template v-if="floorMode">
<p>เลือกทรัพย์สินหลักที่ยังไม่ได้วาง · ระบุพิกัดจากกึ่งกลางชั้น (เมตร)</p>
<div class="coords"><label>X<input type="number" step=".001" v-model.number="x"></label>
<label>Z<input type="number" step=".001" v-model.number="z"></label></div>
</template>
<p v-else>เลือกจากทะเบียนเฉพาะรายการที่ยังไม่มีห้อง ปลดล็อกแล้ว และไม่มีทรัพย์สินหลักหรือย่อย</p>
<input type="search" autofocus placeholder="ค้นหารหัสหรือชื่อทรัพย์สิน" maxlength="255" v-model="q" :disabled="saving" @input="search()">
<p v-if="loading">กำลังค้นหา…</p>
<p v-else-if="!items.length&&!error">ไม่พบรายการที่เพิ่มได้</p>
<button class="item" v-for="a in items" :key="a.assetId" :disabled="saving||(floorMode&&(a.parentAssetId!=null||!Number.isFinite(x)||!Number.isFinite(z)))" @click="change(a)">
<strong>{{a.assetCode}}</strong> {{a.assetName}} <b>{{floorMode&&a.parentAssetId!=null?'เลือกตัวหลัก #'+a.parentAssetId:'＋ เพิ่ม'}}</b></button>
<div v-if="total>10" class="actions"><button :disabled="!page||loading||saving" @click="search(page-1)">ก่อนหน้า</button>{{page+1}} / {{Math.ceil(total/10)}}<button :disabled="(page+1)*10>=total||loading||saving" @click="search(page+1)">ถัดไป</button></div>
</template>
</template>
<p role="alert" v-if="error">{{error}}</p>
<div class="actions"><button :disabled="saving" @click="dialog?.close()">ยกเลิก</button><button v-if="removing" class="remove" :disabled="saving" @click="change()">ยืนยันนำออก</button></div>
</dialog>
</template>
<style scoped>
.palette{display:grid;gap:5px;max-height:28vh;overflow:auto}
.palette button[draggable=true]{cursor:grab}
.coords{display:flex;gap:10px}
.manage{display:grid;grid-column:1/-1;gap:5px}
dialog{width:min(540px,94%);overflow-wrap:anywhere}
input,.item{width:100%;margin-bottom:6px}
.item{background:#f3f7fc;text-align:left;white-space:normal}
.item b{margin-left:auto;white-space:nowrap;color:#075fc6}
[role=alert]{color:#ac253c}
</style>
