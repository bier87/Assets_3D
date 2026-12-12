<script setup lang="ts">
import {ref,onBeforeUnmount} from 'vue'
type Item={assetId:number,assetCode:string,assetName:string}
const props=defineProps<{roomId:string,disabled:boolean,selected:string,id?:number,blocked:boolean,x:number,z:number}>()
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
    targets.value=rows.filter(r=>r.kind==='room'&&r.parentId===floor&&r.id!==props.roomId)
    if(!targets.value.length)error.value='ยังไม่มีพื้นที่อื่นในชั้นนี้'
  }catch{error.value='โหลดพื้นที่ไม่ได้'}
}
function open(remove:boolean){
  transferring.value=false
  removing.value=remove
  error.value=q.value=''
  if(!remove)void search()
  dialog.value?.showModal()
}
async function change(item?:Item){
  if(saving.value)return
  saving.value=true
  error.value=''
  try{
    const response=await fetch('/api/assets/'+(item?.assetId??props.id)+'/rooms/'+props.roomId+(transferring.value?'/transfer/'+destination.value:''),{
      method:item||transferring.value?'PUT':'DELETE',headers:{'Content-Type':'application/json'},
      body:item||transferring.value?JSON.stringify({x:item?props.x:x.value,y:0,z:item?props.z:z.value,rotationX:0,rotationY:0,rotationZ:0}):undefined})
    if(!response.ok){
      error.value=response.status===423?'ทรัพย์สินถูกล็อก':'บันทึกไม่ได้ กรุณาตรวจสอบห้องและความสัมพันธ์ของทรัพย์สินอีกครั้ง'
      return
    }
    dialog.value?.close()
    emit('changed',item?.assetCode??'')
  }catch{error.value='เชื่อมต่อไม่ได้ กรุณาเปิดห้องใหม่เพื่อตรวจสอบ'}
  finally{saving.value=false}
}
</script>
<template>
<div class="manage">
<button class="primary" :disabled="disabled" @click="open(false)">＋ เพิ่มทรัพย์สินเข้าพื้นที่</button>
<button v-if="id" :disabled="disabled||blocked" @click="transfer">ย้าย {{selected}} ไปพื้นที่อื่น</button>
<button v-if="id" :disabled="disabled||blocked" @click="open(true)">นำ {{selected}} ออกจากพื้นที่</button>
<small v-if="id && blocked">ปลดล็อกและแยกความสัมพันธ์ก่อนนำออก</small>
</div>
<dialog ref="dialog" @cancel="saving && $event.preventDefault()">
<form v-if="transferring" @submit.prevent="change()">
<h2>ย้าย {{selected}} ภายในชั้นนี้</h2>
<select required v-model="destination"><option value="">เลือกพื้นที่ปลายทาง</option>
<option v-for="r in targets" :key="r.id" :value="r.id">{{r.code}} · {{r.name}}</option></select>
<p>วางบนพื้นโดยวัดจากจุดกลางพื้นที่ใหม่และตั้งมุมหมุนเป็น 0° โปรดตรวจสอบตำแหน่งว่างก่อนย้าย</p>
<label>X (ม.)<input required type="number" step="0.001" v-model.number="x"></label>
<label>Z (ม.)<input required type="number" step="0.001" v-model.number="z"></label>
<button class="primary" :disabled="saving||!destination">ยืนยันย้าย</button>
</form>
<template v-else>
<h2>{{removing?'นำออกจากพื้นที่':'เพิ่มทรัพย์สินเข้าพื้นที่'}}</h2>
<p v-if="removing">นำ {{selected}} ออกจากพื้นที่และล้างพิกัดเดิมหรือไม่? รายการจะยังอยู่ในทะเบียน</p>
<template v-else>
<p>เลือกจากทะเบียนเฉพาะรายการที่ยังไม่มีห้อง ปลดล็อกแล้ว และไม่มีทรัพย์สินหลักหรือย่อย</p>
<input type="search" autofocus placeholder="ค้นหารหัสหรือชื่อทรัพย์สิน" maxlength="255" v-model="q" :disabled="saving" @input="search()">
<p v-if="loading">กำลังค้นหา…</p>
<p v-else-if="!items.length&&!error">ไม่พบรายการที่เพิ่มได้</p>
<button class="item" v-for="a in items" :key="a.assetId" :disabled="saving" @click="change(a)">
<strong>{{a.assetCode}}</strong> {{a.assetName}} <b>＋ เพิ่ม</b></button>
<div v-if="total>10" class="actions"><button :disabled="!page||loading||saving" @click="search(page-1)">ก่อนหน้า</button>{{page+1}} / {{Math.ceil(total/10)}}<button :disabled="(page+1)*10>=total||loading||saving" @click="search(page+1)">ถัดไป</button></div>
</template>
</template>
<p role="alert" v-if="error">{{error}}</p>
<div class="actions"><button :disabled="saving" @click="dialog?.close()">ยกเลิก</button><button v-if="removing" class="remove" :disabled="saving" @click="change()">ยืนยันนำออก</button></div>
</dialog>
</template>
<style scoped>
.manage{display:grid;grid-column:1/-1;gap:5px}
dialog{width:min(540px,94%);overflow-wrap:anywhere}
input,.item{width:100%;margin-bottom:6px}
.item{background:#f3f7fc;text-align:left;white-space:normal}
.item b{margin-left:auto;white-space:nowrap;color:#075fc6}
[role=alert]{color:#ac253c}
</style>
