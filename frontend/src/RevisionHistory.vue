<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {floorPath,type Pose} from './floorAssets'
import {compareRevision,type RevisionRow,type Pending} from './placementDraft'
type Revision={number:number,savedAt:string,savedBy:string,total:number}
const props=defineProps<{floor:string,unchanged:()=>Promise<boolean>,current:(row:RevisionRow)=>{pose:Pose,locked:boolean}|undefined,restore:(items:Pending[])=>string}>()
const emit=defineEmits<{close:[]}>()
const dialog=ref<HTMLDialogElement>(),list=ref<Revision[]>([]),page=ref(0)
const chosen=ref<Revision>(),rows=ref<RevisionRow[]>([]),side=ref<'before'|'after'>('after')
const loading=ref(false),error=ref('')
const diff=computed(()=>compareRevision(rows.value,side.value,props.current))
const fields=['x','y','z','rotationX','rotationY','rotationZ'] as const
async function load(index:number,revision?:Revision){
  loading.value=true
  error.value=''
  rows.value=[]
  chosen.value=revision
  try{
    const res=await fetch(floorPath(props.floor)+'/revisions'+(revision?'/'+revision.number:'?page='+index))
    if(!res.ok)throw Error()
    const data=await res.json()
    if(!Array.isArray(data))throw Error()
    if(revision){
      if(!await props.unchanged()){
        error.value='ข้อมูลชั้นเปลี่ยนไป กรุณาปิดประวัติแล้วโหลดแปลนใหม่'
        return
      }
      rows.value=data
    }
    else{list.value=data;page.value=index}
  }catch{error.value='โหลดประวัติไม่ได้ กรุณาตรวจสอบ Backend แล้วลองอีกครั้ง'}
  finally{loading.value=false}
}
function restore(){
  const result=props.restore(diff.value.changes)
  if(result)error.value=result
  else emit('close')
}
onMounted(()=>{dialog.value?.showModal();void load(0)})
</script>
<template>
<dialog ref="dialog" aria-label="ประวัติแปลนชั้น" @cancel.prevent="emit('close')" @keydown.stop>
<header><strong>ประวัติแปลนชั้น</strong><button aria-label="ปิดประวัติ" @click="emit('close')">×</button></header>
<p v-if="error" role="alert">{{error}}</p>
<p v-if="loading">กำลังโหลด…</p>
<template v-else-if="!chosen">
<p>เลือกเวอร์ชันเพื่อเทียบกับตำแหน่งปัจจุบัน · เริ่มเก็บตั้งแต่เปิดใช้ระบบเวอร์ชัน</p>
<button class="entry" v-for="v in list" :key="v.number" @click="side='after';load(page,v)">
<b>#{{v.number}}</b><span>{{new Date(v.savedAt).toLocaleString('th-TH')}} · {{v.savedBy}}</span><span>{{v.total}} ชิ้น ›</span>
</button>
<p v-if="!list.length&&!error">ยังไม่มีประวัติในหน้านี้</p>
<footer><button :disabled="!page" @click="load(page-1)">ใหม่กว่า</button>หน้า {{page+1}}<button :disabled="list.length<20" @click="load(page+1)">เก่ากว่า</button></footer>
</template>
<template v-else>
<button @click="chosen=undefined;error=''">‹ ประวัติทั้งหมด</button>
<h3>เปรียบเทียบกับ #{{chosen.number}} · {{new Date(chosen.savedAt).toLocaleString('th-TH')}}</h3>
<select v-model="side" @change="error=''"><option value="after">หลังบันทึกเวอร์ชันนี้</option><option value="before">ก่อนบันทึกเวอร์ชันนี้</option></select>
<p>ตำแหน่งเป็นเมตร · มุมหมุนเป็นองศา · แสดงเฉพาะค่าที่ต่างกัน</p>
<p v-if="diff.skipped.length" role="alert">ข้ามรายการที่ล็อกหรืออยู่คนละชั้นในสองช่วงเวลา {{diff.skipped.join(', ')}}</p>
<table v-if="diff.changes.length">
<thead><tr><th>Asset</th><th>แกน</th><th>ปัจจุบัน</th><th>เวอร์ชันที่เลือก</th></tr></thead>
<tbody v-for="item in diff.changes" :key="item.id">
<template v-for="key in fields" :key="key">
<tr v-if="item.original[key]!==item.position[key]"><td>{{item.code}}</td><td>{{key.replace('rotation','หมุน ').toUpperCase()}}</td><td>{{item.original[key]}}</td><td>{{item.position[key]}}</td></tr>
</template>
</tbody></table>
<p v-else-if="!error">ไม่มีตำแหน่งที่คืนค่าได้ในชั้นนี้</p>
<p v-if="diff.changes.length>100">เกินขีดจำกัด 100 ชิ้นต่อ Draft</p>
<footer><button class="primary" :disabled="!diff.changes.length||diff.changes.length>100" @click="restore">คืน {{diff.changes.length}} ชิ้นเข้า Draft</button><span>ตรวจสอบก่อนกดบันทึกทั้งหมด</span></footer>
</template>
</dialog>
</template>
<style scoped>
dialog{pointer-events:auto;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:18px;width:min(590px,90vw);max-height:80dvh;overflow:auto;padding:18px;box-shadow:var(--shade);margin:auto}
dialog::backdrop{background:#0b192b70}
header,footer,.entry{display:flex;align-items:center;justify-content:space-between;gap:8px}
header{font-size:17px;margin-bottom:12px}
footer{position:sticky;bottom:0;background:var(--paper);padding:10px 0;flex-wrap:wrap}
.entry{width:100%;margin:5px 0;text-align:left;flex-wrap:wrap}
table{width:100%;font-variant-numeric:tabular-nums;text-align:right}
td,th{padding:6px;border-bottom:1px solid var(--line)}
td:first-child,th:first-child{text-align:left}
td:last-child,b{color:var(--blue)}
p,footer span{color:var(--muted);font-size:13px}
[role=alert]{color:var(--ink);border-left:4px solid orange;padding:8px}
</style>
