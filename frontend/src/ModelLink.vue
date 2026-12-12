<script setup lang="ts">
import {ref,computed,defineAsyncComponent} from 'vue'
import {Box,X} from 'lucide-vue-next'
const Preview=defineAsyncComponent(()=>import('./ModelPreview.vue'))
type Model={id:string,code:string,name:string,fileName:string,scale:number,fileBytes:number}
const props=defineProps<{target:string,id:string|number,label:string,modelId?:string|null,locked?:boolean}>()
const emit=defineEmits<{changed:[]}>()
const dialog=ref<HTMLDialogElement>(),models=ref<Model[]>([]),selected=ref(''),q=ref('')
const preview=ref(false),loading=ref(false),busy=ref(false),error=ref('')
const current=computed(()=>models.value.find(m=>m.id===selected.value))
const filtered=computed(()=>models.value.filter(m=>(m.code+' '+m.name).toLowerCase().includes(q.value.trim().toLowerCase())))
async function open(){
  dialog.value?.showModal()
  selected.value=props.modelId??''
  q.value=error.value=''
  loading.value=true
  try{
    const res=await fetch('/api/catalog')
    if(!res.ok)throw Error()
    models.value=(await res.json()).models.filter((m:Model)=>!!m.fileName)
  }catch{error.value='โหลดคลังไม่ได้ โปรดลองอีกครั้ง'}
  finally{loading.value=false}
}
async function save(){
  if(busy.value||props.locked)return
  busy.value=true
  error.value=''
  try{
    const res=await fetch('/api/model-links/'+props.target+'/'+props.id,{
      method:selected.value?'PUT':'DELETE',headers:{'Content-Type':'application/json'},
      body:selected.value?JSON.stringify({modelId:selected.value}):undefined
    })
    if(!res.ok){
      error.value=res.status===423?'ทรัพย์สินถูกล็อก':res.status===409?'โมเดลไม่มีไฟล์ GLB':'บันทึกไม่ได้ โปรดตรวจสอบ Backend ('+res.status+')'
      return
    }
    dialog.value?.close()
    emit('changed')
  }catch{error.value='เชื่อมต่อไม่ได้ โปรดโหลดรายการใหม่'}
  finally{busy.value=false}
}
</script>
<template>
<button class="link-model" :class="{assigned:modelId}" :title="modelId?'ดูหรือเปลี่ยนโมเดล':'เชื่อมโมเดล GLB'" :aria-label="'โมเดล 3D '+label" @click="open"><Box/>{{modelId?'มี GLB':'เชื่อม GLB'}}</button>
<Teleport to="body">
<dialog ref="dialog" @cancel="busy && $event.preventDefault()">
<div class="title"><h2>โมเดล 3D</h2><button aria-label="ปิด" :disabled="busy" @click="dialog?.close()"><X/></button></div>
<strong>{{label}}</strong>
<p v-if="loading">กำลังโหลด…</p>
<template v-else>
<p v-if="modelId===undefined">กรุณาอัปเดต Backend เพื่อใช้การเชื่อมโมเดล</p>
<p v-if="locked">ปลดล็อกทรัพย์สินในห้อง 3D ก่อนเปลี่ยนโมเดล</p>
<p v-if="!models.length">ยังไม่มีไฟล์ GLB ไปที่คลังโมเดลเพื่อเพิ่มรายการและอัปโหลดไฟล์ก่อน</p>
<template v-else>
<input v-model="q" type="search" aria-label="ค้นหาโมเดล" placeholder="ค้นหารหัสหรือชื่อโมเดล">
<div class="options">
<button :disabled="locked||busy" :aria-pressed="!selected" @click="selected=''">ไม่เชื่อมโมเดล</button>
<button v-for="m in filtered" :key="m.id" :disabled="locked||busy" :aria-pressed="selected===m.id" @click="selected=m.id">{{m.code}} · {{m.name}}</button>
</div>
<button v-if="current" @click="preview=true"><Box/>ดู 3D · {{current.name}}</button>
</template>
<div v-if="error" role="alert" class="danger">{{error}}</div>
<button class="primary" :disabled="busy||locked||modelId===undefined||selected===(modelId??'')" @click="save">{{selected?'บันทึกการเชื่อมโยง':'ถอดการเชื่อมโยง'}}</button>
</template>
</dialog>
<Preview v-if="preview && current" :entry="current" readonly @close="preview=false"/>
</Teleport>
</template>
<style scoped>
.link-model{display:flex;margin-top:4px;font-size:13px;padding:5px 9px;background:#f0f4fa;color:#476078;min-height:32px}
.assigned{color:#06634d;background:#e0f7ee}
dialog{overflow-wrap:anywhere}
input,.primary{margin-top:12px}
.options{max-height:32vh;overflow:auto;margin:10px 0}
.options button{display:flex;width:100%;justify-content:start;text-align:left}
.options button[aria-pressed=true]{background:#e3efff;color:#075bc7}
</style>
