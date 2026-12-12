<script setup lang="ts">
import ModelLink from './ModelLink.vue' 
import { ref, watch, defineAsyncComponent } from 'vue'
import Catalog from './Catalog.vue'
import Locations from "./Locations.vue"
import { Building2, Box, Plus, Search, Pencil, Trash2, ChevronLeft, ChevronRight, PackageOpen, X, RefreshCw } from 'lucide-vue-next'
const Room=defineAsyncComponent(()=>import('./Room.vue'))
const floorMode=ref(false),modeReady=ref(false),modeError=ref(false)
async function loadMode(){
  modeError.value=false
  try{
    const response=await fetch('/api/locations/layout-mode')
    if(!response.ok && response.status!==404)throw Error()
    floorMode.value=response.ok && (await response.json()).floorLayout===true
    modeReady.value=true
  }catch{modeError.value=true}
}
void loadMode()
const catalogOpen=ref(false)
const room=ref(false),locations=ref(false)
const roomId=ref('default-office'),roomLabel=ref('')
const places=ref<InstanceType<typeof Locations>>(),roomVersion=ref(0),focusCode=ref('')
function membershipChanged(code:string){
  focusCode.value=code
  roomVersion.value++
  void places.value?.load()
}
function openRoom(id:string,label:string){
  focusCode.value=''
  roomId.value=id;roomLabel.value=label;room.value=true
}
function back(){
  if(catalogOpen.value)catalogOpen.value=false
  else if(room.value)room.value=false
  else locations.value=false
}
type Asset = {modelId?:string|null,locked:boolean,assetId:number, assetCode:string, assetName:string, createdAt:string}
const rows=ref<Asset[]>([]), total=ref(0), page=ref(0), q=ref('')
const loading=ref(true), failed=ref(false), busy=ref(false), error=ref('')
const dialog=ref<HTMLDialogElement>(), id=ref<number>(), code=ref(''), name=ref(''), deleting=ref(false)
const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'})
let serial=0
async function load(){
  const token=++serial
  loading.value=true
  failed.value=false
  try {
    const res=await fetch('/api/assets?size=10&page='+page.value+'&q='+encodeURIComponent(q.value.trim()))
    if(!res.ok) throw Error()
    const data=await res.json()
    if(token!==serial)return
    if(!data.items.length && page.value>0){page.value--; void load();return}
    rows.value=data.items
    total.value=data.total
  } catch { if(token===serial)failed.value=true }
  finally { if(token===serial)loading.value=false }
}
watch(q,(_,__,cleanup)=>{
  serial++
  loading.value=true
  page.value=0
  const timer=setTimeout(load,300)
  cleanup(()=>clearTimeout(timer))
})
void load()
function openForm(a?:Asset,remove=false){
  id.value=a?.assetId
  code.value=a?.assetCode??''
  name.value=a?.assetName??''
  deleting.value=remove
  error.value=''
  dialog.value?.showModal()
}
async function submit(){
  if(busy.value)return
  busy.value=true
  error.value=''
  try{
    const res=await fetch('/api/assets'+(id.value?'/'+id.value:''),{
      method:deleting.value?'DELETE':id.value?'PUT':'POST',
      headers:{'Content-Type':'application/json'},
      body:deleting.value?undefined:JSON.stringify({assetCode:code.value.trim(),assetName:name.value.trim()})
    })
    if(!res.ok){
      error.value=res.status===409?(deleting.value?'ลบไม่ได้ กรุณาตรวจสอบกลุ่ม ตำแหน่ง และประวัติการย้าย':'กรุณาตรวจสอบรหัสซ้ำ'):res.status===404?'ไม่พบรายการนี้แล้ว':'ทำรายการไม่สำเร็จ กรุณาตรวจสอบข้อมูล'
      return
    }
    dialog.value?.close()
    if(!id.value){page.value=0;q.value=code.value.trim()}
    await load()
  }catch{error.value='เชื่อมต่อระบบไม่ได้ กรุณาตรวจสอบรายการก่อนลองอีกครั้ง'}
  finally{busy.value=false}
}
</script>
<template>
<header><nav><Box :size="28"/> Assets 3D <small>LOCAL</small></nav></header>
<main>
<section class="title"><div><span>ASSET MANAGEMENT</span><h1>{{catalogOpen?'คลังโมเดล 3D':room?(floorMode?'แปลนชั้น 3D':'ห้อง 3D'):locations?'จัดการพื้นที่':'ทะเบียนทรัพย์สิน'}}</h1></div>
<div class="actions">
<button v-if="locations||room||catalogOpen" @click="back">{{room && locations?'กลับจัดการพื้นที่':'กลับทะเบียน'}}</button>
<template v-else>
<button @click="catalogOpen=true"><Box/>คลังโมเดล</button>
<button v-if="!floorMode" :disabled="!modeReady" @click="locations=true"><Building2/>จัดการพื้นที่</button>
<button v-if="modeError" @click="loadMode">ลองโหลดโหมดอีกครั้ง</button>
<button v-else-if="floorMode" class="primary" @click="locations=true"><Box/>เลือกชั้น 3D</button>
<button v-else :disabled="!modeReady" @click="openRoom('default-office','')"><Box/>ห้อง 3D</button>
<button class="primary" @click="openForm()"><Plus/>เพิ่มทรัพย์สิน</button>
</template></div></section>
<div v-if="locations" v-show="!room"><Locations :floor-mode="floorMode" ref="places" @open="openRoom"/></div>
<Catalog v-if="catalogOpen"/>
<Room :floor-mode="floorMode" :key="roomVersion" :focus-code="focusCode" @changed="membershipChanged" v-else-if="room" :room-id="roomId" :room-label="roomLabel"/>
<section v-else-if="!locations" class="panel">
<div class="bar"><label class="search"><Search/><input type="search" placeholder="ค้นหารหัสหรือชื่อทรัพย์สิน" aria-label="ค้นหาทรัพย์สิน" maxlength="255" v-model="q"></label>
<button @click="load" aria-label="โหลดใหม่"><RefreshCw/></button></div>
<div class="scroll"><table>
<thead><tr><th>รหัสทรัพย์สิน</th><th>ชื่อทรัพย์สิน</th><th>วันที่สร้าง</th><th>จัดการ</th></tr></thead>
<tbody v-if="!failed && !loading">
<tr v-for="a in rows" :key="a.assetId">
<td><strong>{{a.assetCode}}</strong></td><td>{{a.assetName}}<ModelLink :key="a.assetId" target="asset" :id="a.assetId" :label="a.assetCode+' · '+a.assetName" :model-id="a.modelId" :locked="a.locked" @changed="load"/></td>
<td>{{date.format(new Date(a.createdAt+'Z'))}}</td>
<td><button aria-label="แก้ไข" @click="openForm(a)"><Pencil/></button><button class="danger" aria-label="ลบ" @click="openForm(a,true)"><Trash2/></button></td>
</tr></tbody></table></div>
<div class="empty" role="status" v-if="loading||failed||!rows.length">
<PackageOpen :size="44"/>{{loading?'กำลังโหลด…':failed?'โหลดข้อมูลไม่ได้ กรุณาตรวจสอบ Backend แล้วกดโหลดใหม่':q?'ไม่พบทรัพย์สินที่ค้นหา':'ยังไม่มีข้อมูล กดเพิ่มทรัพย์สินเพื่อเริ่มต้น'}}
</div>
<footer v-if="!failed&&!loading">{{total}} รายการ
<button :disabled="!page" @click="page--;load()" aria-label="หน้าก่อน"><ChevronLeft/></button>
{{page+1}} / {{Math.max(1,Math.ceil(total/10))}}
<button :disabled="(page+1)*10>=total" @click="page++;load()" aria-label="หน้าถัดไป"><ChevronRight/></button></footer>
</section>
</main>
<dialog ref="dialog" @cancel="busy && $event.preventDefault()">
<form @submit.prevent="submit">
<div class="title"><h2>{{deleting?'ลบทรัพย์สิน':id?'แก้ไขทรัพย์สิน':'เพิ่มทรัพย์สิน'}}</h2><button type="button" aria-label="ปิด" :disabled="busy" @click="dialog?.close()"><X/></button></div>
<p v-if="deleting">ยืนยันลบ {{code}} · {{name}} ถาวรหรือไม่?</p>
<template v-else>
<label>รหัสทรัพย์สิน<input autofocus required maxlength="50" v-model="code"></label>
<label>ชื่อทรัพย์สิน<input required maxlength="255" v-model="name"></label>
</template>
<p role="alert" class="danger" v-if="error">{{error}}</p>
<button :class="deleting?'remove':'primary'" :disabled="busy||!code.trim()||!name.trim()">{{deleting?'ยืนยันลบ':'บันทึก'}}</button>
</form></dialog>
</template>
