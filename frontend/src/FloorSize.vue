<script setup lang="ts">
import {ref} from 'vue'
import {floorPath,floorError,type Size} from './floorAssets'
const props=defineProps<{id:string,current:Size|null,disabled:boolean}>()
const emit=defineEmits<{saved:[]}>()
const width=ref(props.current?.width),depth=ref(props.current?.depth)
const editing=ref(!props.current),saving=ref(false),error=ref('')
function edit(){
  width.value=props.current?.width
  depth.value=props.current?.depth
  error.value=''
  editing.value=true
}
async function submit(){
  if(saving.value||props.disabled)return
  saving.value=true
  error.value=''
  try{
    const response=await fetch(floorPath(props.id)+'/size',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({width:width.value,depth:depth.value,previousWidth:props.current?.width??null,previousDepth:props.current?.depth??null})})
    if(!response.ok)throw Error(response.status===400?'ขนาดใหม่ต้องครอบคลุมพื้นที่และทรัพย์สินเดิม':floorError(response.status))
    emit('saved')
  }catch(e){error.value=e instanceof Error?e.message:'บันทึกขนาดไม่ได้'}
  finally{saving.value=false}
}
defineExpose({saving,editing})
</script>
<template>
<button v-if="current&&!editing" :disabled="disabled" @click="edit">{{current.width}} × {{current.depth}} ม. · แก้ขนาด</button>
<form v-else class="size" @submit.prevent="submit">
<strong>กำหนดขนาดชั้น</strong>
<label>กว้าง X (ม.)<input required min="0.001" max="999999999.999" step=".001" type="number" v-model.number="width"></label>
<label>ลึก Z (ม.)<input required min="0.001" max="999999999.999" step=".001" type="number" v-model.number="depth"></label>
<button class="primary" :disabled="saving||disabled">บันทึกขนาด</button>
<button v-if="current" type="button" :disabled="saving" @click="editing=false">ยกเลิก</button>
<div role="alert" v-if="error">{{error}}</div>
</form>
</template>
<style scoped>
.size{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px;background:#f2f7ff;border-radius:10px}
.size input{width:100px;margin-left:6px}
.size [role=alert]{color:#ad2432}
</style>
