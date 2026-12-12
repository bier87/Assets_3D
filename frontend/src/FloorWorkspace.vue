<script setup lang="ts">
import {onMounted,ref,watch} from 'vue'
import {Moon,Sun,X,Maximize,Minimize} from 'lucide-vue-next'
import Room from './Room.vue'
import type {Space} from './floorLayout'

const props=defineProps<{floor:Space,floors:Space[],building:string}>()
const emit=defineEmits<{close:[],switch:[id:string]}>()
const modal=ref<HTMLDialogElement>(),stage=ref<HTMLElement>(),editor=ref<InstanceType<typeof Room>>()
const dark=ref(localStorage.getItem('explorer-theme')==='dark')
const focus=ref(''),version=ref(0),native=ref(false),warning=ref('')
watch(dark,value=>localStorage.setItem('explorer-theme',value?'dark':'light'))
onMounted(()=>modal.value?.showModal())
function reload(code:string){
  focus.value=code
  version.value++
}
function change(id:string,code=''){
  if(!editor.value?.canLeave())return
  if(!id){emit('close');return}
  if(id===props.floor.id)return
  focus.value=code
  emit('switch',id)
}
async function fullscreen(){
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await stage.value!.requestFullscreen()
  }catch{warning.value='เบราว์เซอร์นี้แสดงได้เต็มหน้าต่างเท่านั้น'}
}
</script>
<template>
<dialog ref="modal" class="floor-workspace" aria-label="เปิดแปลนชั้น 3D (Full Screen)" @cancel.prevent="change('')">
<div ref="stage" class="desk" :class="{night:dark}" @fullscreenchange="native=!!stage?.matches(':fullscreen')">
<Room :key="floor.id+':'+version" ref="editor" floor-mode :room-id="floor.id" :room-label="building+' / '+floor.name" :focus-code="focus"
 :workspace="floors" :dark="dark" @changed="reload" @jump="change"/>
<div class="utilities">
<button :aria-label="dark?'ใช้ธีมสว่าง':'ใช้ธีมมืด'" @click="dark=!dark"><Sun v-if="dark"/><Moon v-else/></button>
<button aria-label="เต็มจอเบราว์เซอร์" @click="fullscreen"><Minimize v-if="native"/><Maximize v-else/></button>
<button aria-label="ปิดแปลนชั้น" @click="change('')"><X/></button>
</div>
<button v-if="warning" class="warning" @click="warning=''">{{warning}}</button>
<div class="floor-strip" aria-label="เลือกชั้น">
<button v-for="f in floors" :key="f.id" :aria-pressed="floor.id===f.id" @click="f.id!==floor.id&&change(f.id)">{{f.name}}</button>
</div>
</div>
</dialog>
</template>
<style scoped>
.floor-workspace{position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;overflow:hidden;padding:0;border:none;border-radius:0}
.desk{--paper:#fffffffa;--ink:#172d45;--soft:#edf3f9;--line:#d9e4ee;--muted:#526980;--blue:#095bb7;--shade:0 5px 22px #0c284319;position:relative;width:100%;height:100%;background:#e8eff7;color:var(--ink);font:14px/1.5 system-ui,sans-serif;color-scheme:light;overflow:hidden}
.night{--paper:#202d3cfa;--ink:#f0f6ff;--soft:#304257;--line:#415268;--muted:#b4c9df;--blue:#80c4ff;background:#151f2e;color-scheme:dark}
.utilities,.floor-strip{position:absolute;display:flex;gap:5px;z-index:3}
.utilities{top:14px;right:14px;background:var(--paper);padding:4px;border:1px solid var(--line);border-radius:14px;box-shadow:var(--shade)}
button{color:var(--ink);background:transparent;padding:9px;border-radius:10px}
button:hover{background:var(--soft)}
.floor-strip{bottom:12px;left:50%;transform:translateX(-50%);max-width:calc(100% - 32px);overflow:auto;padding:4px;scrollbar-width:thin}
.floor-strip button{white-space:nowrap;background:var(--paper);border:1px solid var(--line);border-radius:22px;padding:8px 19px;box-shadow:0 2px 4px #11223315}
.floor-strip button[aria-pressed=true]{background:#1368c7;color:white;border-color:#1368c7}
.warning{position:absolute;right:14px;top:68px;background:var(--paper);z-index:6}
@media(max-width:760px){.utilities{top:7px;right:7px}.utilities button{padding:6px;min-height:34px}}
</style>
