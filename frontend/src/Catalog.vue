<script setup lang="ts">
import {ref,computed,onMounted,defineAsyncComponent} from 'vue'
import {Box,Folder,Plus,Pencil,Trash2,Search,RefreshCw} from 'lucide-vue-next'
const ModelPreview=defineAsyncComponent(()=>import('./ModelPreview.vue'))
type Kind='models'|'categories'
type Entry={id:string,code:string,name:string,categoryId:string|null,fileName?:string|null,fileBytes?:number,scale?:number}
const previewEntry=ref<Entry>()
const catalog=ref<Record<Kind,Entry[]>>({models:[],categories:[]})
const kind=ref<Kind>('models'), filter=ref(''), q=ref('')
const label=computed(()=>kind.value==='models'?'โมเดล':'หมวดหมู่')
const dialog=ref<HTMLDialogElement>(), current=ref<Entry>(), deleting=ref(false)
const code=ref(''),name=ref(''),category=ref(''),problem=ref(''),error=ref('')
const loading=ref(true),busy=ref(false)
const usage=ref<Record<string,number>>({})
const counts=computed(()=>{
  const map=new Map<string,number>()
  for(const m of catalog.value.models)if(m.categoryId)map.set(m.categoryId,(map.get(m.categoryId)??0)+1)
  return map
})
const visible=computed(()=>catalog.value[kind.value].filter(e=>
  (!filter.value||e.categoryId===filter.value) &&
  (e.code+' '+e.name).toLowerCase().includes(q.value.trim().toLowerCase())))
function switchTab(k:Kind){
  kind.value=k
  q.value=filter.value=''
}
async function load(){
  loading.value=true
  problem.value=''
  try{
    const res=await fetch('/api/catalog')
    if(!res.ok)throw Error()
    catalog.value=await res.json()
    const links=await fetch('/api/model-links')
    if(links.ok)usage.value=await links.json()
    if(!catalog.value.categories.some(c=>c.id===filter.value))filter.value=''
  }catch{problem.value='โหลดคลังโมเดลไม่ได้ โปรดตรวจสอบ Backend และลองอีกครั้ง'}
  finally{loading.value=false}
}
onMounted(load)
function form(e?:Entry,remove=false){
  current.value=e
  deleting.value=remove
  error.value=''
  code.value=e?.code??''
  name.value=e?.name??''
  category.value=e?.categoryId??filter.value
  dialog.value?.showModal()
}
async function submit(){
  if(busy.value)return
  busy.value=true
  error.value=''
  try{
    const e=current.value
    const res=await fetch('/api/catalog/'+kind.value+(e?'/'+e.id:''),{
      method:deleting.value?'DELETE':e?'PUT':'POST',
      headers:{'Content-Type':'application/json'},
      body:deleting.value?undefined:JSON.stringify({code:code.value.trim(),name:name.value.trim(),
        categoryId:kind.value==='models'?category.value:null})
    })
    if(!res.ok){
      error.value=res.status===409?'รหัสซ้ำหรือรายการนี้ยังมีการใช้งานอยู่':'ทำรายการไม่ได้ กรุณาโหลดข้อมูลใหม่'
      return
    }
    dialog.value?.close()
    q.value=filter.value=''
    await load()
  }catch{error.value='การเชื่อมต่อขัดข้อง โปรดตรวจสอบรายการก่อนลองใหม่'}
  finally{busy.value=false}
}
</script>
<template>
<section class="panel">
<div class="bar">
<button :aria-pressed="kind==='models'" @click="switchTab('models')"><Box/>โมเดล ({{catalog.models.length}})</button>
<button :aria-pressed="kind==='categories'" @click="switchTab('categories')"><Folder/>หมวดหมู่ ({{catalog.categories.length}})</button>
<button v-if="kind==='models'" @click="previewEntry={id:'',name:'ทดลองดู GLB',code:'',categoryId:null}"><Box/>ทดลองดู GLB</button>
<button aria-label="โหลดคลังใหม่" :disabled="loading" @click="load"><RefreshCw/></button>
<button class="primary" :disabled="loading||!!problem||(kind==='models'&&!catalog.categories.length)" @click="form()"><Plus/>เพิ่ม{{label}}</button>
</div>
<div v-if="loading" class="empty">กำลังโหลด…</div>
<div v-else-if="problem" class="empty" role="alert">{{problem}}<button @click="load">ลองอีกครั้ง</button></div>
<template v-else>
<div class="bar filters">
<label class="search"><Search/><input v-model="q" type="search" placeholder="ค้นหารหัสหรือชื่อ" aria-label="ค้นหารหัสหรือชื่อ"></label>
<select v-if="kind==='models'" v-model="filter" aria-label="กรองหมวดหมู่">
<option value="">ทุกหมวดหมู่</option><option v-for="c in catalog.categories" :key="c.id" :value="c.id">{{c.name}}</option>
</select>
</div>
<div v-if="!visible.length" class="empty"><Box :size="42"/>{{q||filter?'ไม่พบรายการที่ค้นหา':!catalog.categories.length?'เพิ่มหมวดหมู่ก่อนลงทะเบียนโมเดล':'ยังไม่มีโมเดล กดเพิ่มโมเดลเพื่อลงทะเบียน'}}</div>
<div v-else class="cards">
<article v-for="e in visible" :key="e.id">
<strong>{{e.code}}</strong><h3>{{e.name}}</h3>
<div v-if="kind==='models'">{{catalog.categories.find(c=>c.id===e.categoryId)?.name}} · {{e.fileName?'มีไฟล์ GLB':'รอไฟล์ GLB'}}</div>
<div v-else>{{counts.get(e.id)??0}} โมเดล</div>
<template v-if="kind==='models'">
<div v-if="e.fileName">{{e.fileName}} · ×{{e.scale}} · ใช้ใน {{usage[e.id]??0}} รายการ</div>
<button class="model" @click="previewEntry=e"><Box/>{{e.fileName?'ดู 3D / เปลี่ยนไฟล์':'อัปโหลด GLB'}}</button>
</template>
<button @click="form(e)"><Pencil/>แก้ไข</button>
<button class="danger" :disabled="kind==='categories'?counts.has(e.id):!!usage[e.id]" @click="form(e,true)"><Trash2/>ลบ</button>
</article>
</div>
</template>
</section>
<ModelPreview v-if="previewEntry" :entry="previewEntry" @close="previewEntry=undefined" @saved="previewEntry=undefined;load()"/>
<dialog ref="dialog" @cancel="busy && $event.preventDefault()">
<form @submit.prevent="submit">
<h2>{{deleting?'ลบ':current?'แก้ไข':'เพิ่ม'}}{{label}}</h2>
<div v-if="deleting">ยืนยันลบ {{code}} · {{name}} หรือไม่? {{current?.fileName?'ไฟล์ GLB จะถูกลบด้วย':''}}</div>
<template v-else>
<label>รหัส{{label}}<input required autofocus maxlength="40" v-model="code"></label>
<label>ชื่อ{{label}}<input required maxlength="150" v-model="name"></label>
<label v-if="kind==='models'">หมวดหมู่<select required v-model="category"><option disabled value="">เลือกหมวดหมู่</option><option v-for="c in catalog.categories" :key="c.id" :value="c.id">{{c.name}}</option></select></label>
</template>
<div v-if="error" role="alert" class="danger">{{error}}</div>
<div class="actions"><button type="button" :disabled="busy" @click="dialog?.close()">ยกเลิก</button>
<button :disabled="busy||!code.trim()||!name.trim()" :class="deleting?'remove':'primary'">{{deleting?'ยืนยันลบ':'บันทึก'}}</button></div>
</form></dialog>
</template>
<style scoped>
.model{width:100%;background:#eaf3ff;color:#095dc6;margin-bottom:8px}
.bar{flex-wrap:wrap}.bar .primary{margin-left:auto}
button[aria-pressed=true]{background:#e2efff;color:#095dc6}
.filters{border-top:1px solid #e5ebf3}
select{font:inherit;color:inherit;background:white;padding:10px;border-radius:9px;border:1px solid #ced9e6;max-width:100%}
form select{display:block;width:100%;margin-top:6px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:14px;padding:16px}
article{padding:16px;overflow-wrap:anywhere;border:1px solid #dee6ef;border-radius:12px}
article div{color:#526580;margin-bottom:14px}h3{margin:6px 0}
</style>
