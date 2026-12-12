<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount,computed,watch} from 'vue'
import {RotateCcw,Upload,X} from 'lucide-vue-next'
import {preview} from './glbPreview'
import {sampleGlb} from "./sampleGlb"

const props=defineProps<{readonly?:boolean,entry:{id:string,name:string,fileName?:string|null,fileBytes?:number,scale?:number}}>()
const emit=defineEmits<{close:[],saved:[]}>()
const dialog=ref<HTMLDialogElement>(),host=ref<HTMLDivElement>()
const api='/api/catalog/models/'+props.entry.id+'/glb'
const file=ref<File>(),size=ref<number[]>([]),scale=ref<number|string>(props.entry.scale??1)
const error=ref(''),loading=ref(false),saving=ref(false),unavailable=ref(false)
const valid=computed(()=>typeof scale.value==='number' && scale.value>=.000001 && scale.value<=10000 && Number(scale.value.toFixed(6))===scale.value)
let view:ReturnType<typeof preview>|undefined
const controller=new AbortController()
watch(scale,()=>{if(valid.value && size.value.length)view?.scale(Number(scale.value))})
function close(){if(!saving.value)emit('close')}
async function show(f?:File){
  if(loading.value||saving.value||!view)return
  error.value=''
  loading.value=true
  try{
    let data:ArrayBuffer
    if(f){
      if(!/\.glb$/i.test(f.name)||f.name.length>255||f.size>50*1024*1024)throw Error('เลือกไฟล์ .glb ไม่เกิน 50 MB และชื่อไม่เกิน 255 ตัวอักษร')
      data=await f.arrayBuffer()
    }else{
      const response=await fetch(api,{signal:controller.signal})
      if(!response.ok)throw Error('โหลดไฟล์เดิมไม่ได้ ลองเลือกไฟล์ใหม่')
      data=await response.arrayBuffer()
    }
    const dims=await view.load(data,valid.value?Number(scale.value):1)
    if(dims){size.value=dims;file.value=f}
  }catch(e){
    error.value=e instanceof Error && /[ก-๙]/.test(e.message)?e.message:'เปิดโมเดลไม่ได้ ตรวจไฟล์หรือส่งออกใหม่แบบไม่บีบอัด Draco / Meshopt / KTX2'
  }finally{loading.value=false}
}
function choose(event:Event){
  const input=event.target as HTMLInputElement
  const f=input.files?.[0]
  input.value=''
  if(f)void show(f)
}
async function save(){
  if(props.readonly||!props.entry.id||!size.value.length||!valid.value||loading.value||saving.value)return
  saving.value=true
  error.value=''
  try{
    const form=new FormData()
    if(file.value)form.set('file',file.value)
    form.set('scale',String(scale.value))
    const res=await fetch(api,{method:'POST',body:form})
    if(!res.ok){
      error.value=res.status===413?'ไฟล์ใหญ่เกินกำหนด':res.status===400?'ตรวจสอบไฟล์ GLB และสเกล':'บันทึกไม่ได้ ตรวจ Backend และสิทธิ์เขียน storage/models (HTTP '+res.status+')'
      return
    }
    emit('saved')
  }catch{error.value='เชื่อมต่อไม่ได้ โปรดตรวจสอบรายการก่อนลองใหม่'}
  finally{saving.value=false}
}
onMounted(()=>{
  dialog.value?.showModal()
  try{
    view=preview(host.value!)
    if(props.entry.fileName)void show()
  }catch{unavailable.value=true;error.value='เปิดพรีวิวไม่ได้ กรุณาตรวจสอบ WebGL 2'}
})
onBeforeUnmount(()=>{controller.abort();view?.dispose()})
</script>
<template>
<dialog ref="dialog" aria-labelledby="model-title" @cancel.prevent="close">
<div class="title"><h2 id="model-title">{{entry.name}}</h2><button :disabled="saving" aria-label="ปิด" @click="close"><X/></button></div>
<div class="layout">
<div>
<div class="stage" ref="host"></div>
<div class="title">ลากเพื่อหมุน · เลื่อนเพื่อซูม<button @click="view?.fit()"><RotateCcw/>คืนมุมมอง</button></div>
</div>
<section>
<label v-if="!readonly" class="picker"><Upload/>{{entry.fileName?'เลือกไฟล์แทนที่':'เลือกไฟล์ GLB'}}
<input type="file" accept=".glb" :disabled="loading||saving||unavailable" @change="choose"></label>
<p>GLB 2.0 ไฟล์เดียว สูงสุด 50 MB</p>
<button v-if="!entry.fileName" :disabled="loading||saving||unavailable" @click="show(sampleGlb())">ลองโต๊ะตัวอย่าง 1.40 × 0.75 × 0.70 ม.</button>
<div v-if="loading" role="status">กำลังโหลดโมเดล…</div>
<template v-if="size.length">
<strong>{{file?.name||entry.fileName}}</strong> · {{((file?.size||entry.fileBytes||0)/1048576).toFixed(2)}} MB
<label>สเกล (1 = ขนาดเดิม)<input v-model.number="scale" type="number" min="0.000001" max="10000" step="any" :disabled="saving||loading"></label>
<div class="actions"><button v-for="n in [0.001,0.01,1]" :key="n" :disabled="saving||loading" @click="scale=n">×{{n}}</button></div>
<p v-if="valid">กว้าง × สูง × ลึก (เมตร)<br><strong>{{size.map(n=>Number((n*Number(scale)).toPrecision(5))).join(' × ')}}</strong></p>
<p v-else class="danger">ระบุ 0.000001 ถึง 10000 ทศนิยมไม่เกิน 6 ตำแหน่ง</p>
</template>
<p v-if="error" class="danger" role="alert">{{error}}</p>
<p v-if="readonly">การปรับสเกลที่นี่มีผลเฉพาะพรีวิว</p>
<p v-else-if="!entry.id">โหมดทดลองดู · หากต้องการบันทึก ให้เพิ่มโมเดลในคลังแล้วเลือกอัปโหลด GLB</p>
<button v-else class="primary" :disabled="!size.length||!valid||loading||saving" @click="save">{{saving?'กำลังบันทึก…':file&&entry.fileName?'บันทึกแทนไฟล์เดิม':'บันทึกโมเดล'}}</button>
</section>
</div>
</dialog>
</template>
<style scoped>
dialog{width:min(980px,95%);padding:20px}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:18px;margin-top:14px}
.stage{height:clamp(280px,52vh,600px);overflow:hidden;border-radius:12px;background:#e8eff7}
section,h2{overflow-wrap:anywhere;min-width:0}
label{display:block;margin-top:12px}
.picker{position:relative;border:1px dashed #3274ce;color:#095dc6;display:flex;align-items:center;justify-content:center;gap:10px;padding:16px;border-radius:10px;background:#f0f6ff}
.picker input{position:absolute;inset:0;height:100%;opacity:0;cursor:pointer}
.picker:focus-within{outline:2px solid #085ecf}
.primary{width:100%}
p,.title{font-size:14px}
@media(max-width:740px){.layout{grid-template-columns:100%}.stage{height:32vh}dialog{padding:14px}}
</style>
