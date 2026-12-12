<script setup lang="ts">
import {ref,onBeforeUnmount,watch} from 'vue'
import {floorPath,type Located} from './floorAssets'
import type {Space} from './floorLayout'
const props=defineProps<{floors:Space[],query:string,disabled:boolean}>()
defineEmits<{jump:[floor:string,code:string]}>()
const results=ref<{id:string,floor:string,code:string,name:string}[]>([])
const status=ref(''),loading=ref(false)
let request:AbortController|undefined
function clear(){
  request?.abort()
  status.value=''
  results.value=[]
  loading.value=false
}
watch(()=>props.query,clear)
onBeforeUnmount(clear)
async function search(){
  clear()
  const q=props.query.trim().toLowerCase()
  if(!q)return
  request=new AbortController()
  const {signal}=request
  loading.value=true
  let errors=0
  const queue=props.floors.slice()
  async function worker(){
    while(queue.length&&!signal.aborted){
      const floor=queue.shift()!
      try{
        const r=await fetch(floorPath(floor.id)+'/assets',{signal})
        if(!r.ok)throw Error()
        const rows:Located[]=await r.json()
        if(signal.aborted)return
        for(const a of rows)if((a.assetCode+' '+a.assetName).toLowerCase().includes(q))
          results.value.push({id:floor.id,floor:floor.name,code:a.assetCode,name:a.assetName})
      }catch{errors++}
    }
  }
  await Promise.all([worker(),worker(),worker()])
  if(signal.aborted)return
  loading.value=false
  status.value='พบในชั้นอื่น '+results.value.length+' รายการ'+(errors?' · โหลดไม่ได้ '+errors+' ชั้น':'')
}
</script>
<template>
<div v-if="query.trim()&&floors.length" class="remote">
<button :disabled="disabled||loading" @click="search">{{loading?'กำลังค้นหา…':'ค้นหาในชั้นอื่นด้วย'}}</button>
<div role="status">{{status}}</div>
<button v-for="a in results" :key="a.id+a.code" :disabled="disabled" @click="$emit('jump',a.id,a.code)">{{a.floor}} · {{a.code}} · {{a.name}}</button>
</div>
</template>
<style scoped>
.remote{display:grid;gap:4px;max-height:25vh;overflow:auto;font-size:13px}
</style>
