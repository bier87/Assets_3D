<script setup lang="ts">
import {ref,computed,onMounted,onBeforeUnmount,reactive,watch} from 'vue'
import {X,Menu,Sun,Moon,Maximize,Minimize,Camera,Presentation,ChevronLeft,Search,Layers,Building2,RotateCcw} from 'lucide-vue-next'
import {floorScene} from './floorScene'
import {explorerTools} from './explorerTools'
import {searchAssets,type LocatedAsset} from './assetSearch'
import type {Storey} from './buildingLayout'
import type {Space} from './floorLayout'
const props=defineProps<{building:Space,buildings:Space[],levels:Storey[],floorMode:boolean}>()
const emit=defineEmits<{close:[],switch:[id:string],open:[id:string]}>()
const dialog=ref<HTMLDialogElement>(),stage=ref<HTMLElement>(),host=ref<HTMLElement>()
const panel=ref(innerWidth>760),present=ref(false),native=ref(false),ready=ref(false)
const spin=ref(false),locked=ref(false),query=ref(''),floor=ref(''),gap=ref(0)
const mode=ref<'stack'|'outside'|'glass'>('stack')
const active=ref<LocatedAsset>(),warnings=ref<string[]>([]),error=ref(''),notice=ref('')
const prefs=reactive({dark:localStorage.getItem('explorer-theme')==='dark',grid:false,shadow:false,wall:100,slab:true,areas:true,assets:true,category:'',status:false,assetNames:false,roomNames:false})
const key='explorer-view:'+props.floorMode+':'+props.building.id
const saved=ref(!!localStorage.getItem(key))
let engine:ReturnType<typeof floorScene>,tools:ReturnType<typeof explorerTools>|undefined
let timer=0,clickTimer=0,closed=false
const rooms=props.levels.flatMap(l=>l.rooms)
const inventory=computed(()=>ready.value?engine.inventory:[])
const categories=computed(()=>[...new Set(inventory.value.map(a=>a.category))])
const matches=computed(()=>searchAssets(inventory.value,query.value))
const level=computed(()=>props.levels.find(l=>l.floor.id===floor.value))
const summary=computed(()=>{
  if(!ready.value)return ''
  const n=inventory.value.filter(a=>!floor.value||a.floor.id===floor.value).length
  const areas=props.floorMode?engine.viewer!.spaces.filter(a=>!floor.value||a.floor==='floor:'+floor.value).length:level.value?.rooms.length??rooms.length
  return (level.value?.floor.name??props.levels.length+' ชั้น')+' · '+areas+' พื้นที่ · '+n+' ทรัพย์สิน'
})
const tags=ref<{text:string,x:number,y:number}[]>([])
function message(text:string){notice.value=text;clearTimeout(timer);timer=window.setTimeout(()=>notice.value='',2200)}
function update(){tools?.update(prefs)}
watch(prefs,update)
watch([panel,present],()=>engine?.viewer?.frameViewport(),{flush:'post'})
watch(()=>prefs.dark,d=>localStorage.setItem('explorer-theme',d?'dark':'light'))
watch(spin,on=>tools?.rotate(on))
watch(locked,on=>engine.lockPivot(on))
function stop(){spin.value=false}
function show(id='',top=false,asset?:LocatedAsset){
  stop()
  active.value=asset
  floor.value=id
  if(id&&gap.value){gap.value=0;engine.separate(0,true)}
  if(id||gap.value)mode.value='stack'
  engine.filter(id?props.levels.filter(l=>l.floor.id!==id).map(l=>l.floor.id):[])
  engine.exterior(mode.value!=='stack',mode.value==='outside',false)
  engine.fit(asset?'asset:'+asset.assetId:'',top,true)
  update()
  if(innerWidth<=760||asset&&innerWidth<1100)panel.value=false
}
function changeMode(){
  if(gap.value){gap.value=0;engine.separate(0,true)}
  show()
}
function separate(n:number){
  stop()
  active.value=undefined
  floor.value=''
  gap.value=n
  mode.value='stack'
  engine.exterior(false,false,false)
  engine.filter([])
  engine.separate(n)
  update()
}
function locate(a:LocatedAsset){
  prefs.assets=true
  prefs.category=''
  query.value=''
  show(a.floor.id,false,a)
}
function cancelPick(){clearTimeout(clickTimer)}
function select(id:string){
  clearTimeout(clickTimer)
  clickTimer=window.setTimeout(()=>{
    const a=engine.inventory.find(i=>'asset:'+i.assetId===id)
    if(a)locate(a)
  },260)
}
function reset(){
  locked.value=false
  query.value=''
  Object.assign(prefs,{wall:100,slab:true,areas:true,assets:true,category:''})
  mode.value=props.levels.length?'stack':'outside'
  changeMode()
}
function save(){
  const {camera,controls}=engine.viewer!
  localStorage.setItem(key,JSON.stringify({eye:camera.position.toArray(),target:controls.target.toArray(),floor:floor.value,gap:gap.value,mode:mode.value,asset:active.value?.assetId}))
  saved.value=true
  message('บันทึกมุมกล้องของอาคารนี้แล้ว')
}
function restore(){
  const data=JSON.parse(localStorage.getItem(key)??'null')
  if(!data||data.floor&&!props.levels.some(l=>l.floor.id===data.floor))return message('ไม่พบชั้นที่บันทึกไว้')
  gap.value=data.gap
  engine.separate(data.gap,true)
  mode.value=data.mode
  show(data.floor,false,inventory.value.find(a=>a.assetId===data.asset))
  const {camera,controls,stopFlight,draw}=engine.viewer!
  stopFlight()
  camera.position.fromArray(data.eye)
  controls.target.fromArray(data.target)
  controls.maxDistance=Infinity
  controls.update()
  draw()
}
function clearSelection(){
  if(!active.value)return
  active.value=undefined
  engine.fit('',false,true)
  update()
}
function capture(){
  const {renderer,draw}=engine.viewer!
  draw()
  const link=document.createElement('a')
  link.download=props.building.code+'-3D.png'
  link.href=renderer.domElement.toDataURL('image/png')
  link.click()
}
function fullscreen(){
  if(document.fullscreenElement)document.exitFullscreen()
  else if(stage.value?.requestFullscreen)stage.value.requestFullscreen().catch(()=>message('แสดงเต็มพื้นที่หน้าต่างแล้ว'))
  else message('แสดงเต็มพื้นที่หน้าต่างแล้ว')
}
function sync(){native.value=document.fullscreenElement===stage.value}
function cancel(){
  if(present.value)present.value=false
  else emit('close')
}
onMounted(async()=>{
  dialog.value!.showModal()
  document.addEventListener('fullscreenchange',sync)
  try{
    engine=floorScene(host.value!,select,props.floorMode,true)
    await engine.load(props.building,rooms,s=>warnings.value.push(s),props.levels)
    if(closed)return
    tools=explorerTools(engine,rooms)
    const v=engine.viewer!
    v.controls.addEventListener('start',stop)
    v.scene.onAfterRender=()=>{
      if(prefs.assetNames||prefs.roomNames||tags.value.length)tags.value=tools!.project(prefs.assetNames,prefs.roomNames)
    }
    if(!props.levels.length){
      if(engine.hasExterior){mode.value='outside';engine.exterior(true,true)}
      else warnings.value.push('ยังไม่มีชั้นหรือโมเดลอาคาร')
    }
    ready.value=true
    update()
  }catch(e){console.error(e);error.value='เปิดภาพรวมไม่ได้ กรุณาตรวจสอบ WebGL และการเชื่อมต่อ'}
})
onBeforeUnmount(()=>{
  closed=true
  document.removeEventListener('fullscreenchange',sync)
  clearTimeout(timer);clearTimeout(clickTimer)
  tools?.dispose()
  engine?.dispose()
})
</script>
<template>
<dialog ref="dialog" aria-label="ภาพรวมอาคาร 3D (Full Screen)" @cancel.prevent="cancel">
<div ref="stage" class="explorer" :class="{dark:prefs.dark,expanded:panel&&!present}">
<div ref="host" class="viewport" @dblclick.capture="cancelPick"></div>
<div class="annotations">
<div v-for="(t,i) in tags" :key="i" class="tag" :style="{left:t.x+'%',top:t.y+'%'}">{{t.text}}</div></div>
<template v-if="!present">
<button v-if="!panel" class="float menu" aria-label="เปิดเมนู" @click="panel=true"><Menu/></button>
<div class="float commands">
<button :aria-label="prefs.dark?'ใช้ธีมสว่าง':'ใช้ธีมมืด'" @click="prefs.dark=!prefs.dark"><Sun v-if="prefs.dark"/><Moon v-else/></button>
<button title="บันทึกภาพโมเดล PNG" aria-label="บันทึกภาพโมเดล" :disabled="!ready" @click="capture"><Camera/></button>
<button title="โหมดนำเสนอ" aria-label="โหมดนำเสนอ" :disabled="!ready" @click="present=true"><Presentation/></button>
<button title="เต็มจอเบราว์เซอร์" aria-label="เต็มจอเบราว์เซอร์" @click="fullscreen"><Minimize v-if="native"/><Maximize v-else/></button>
<button aria-label="ปิดภาพรวม" @click="emit('close')"><X/></button>
</div>
<section v-show="panel" class="float sidebar">
<div class="row"><Building2/><b>{{building.code}}</b><button aria-label="พับเมนู" @click="panel=false"><ChevronLeft/></button></div>
<select aria-label="เลือกอาคาร" :value="building.id" @change="emit('switch',($event.target as HTMLSelectElement).value)">
<option v-for="b in buildings" :key="b.id" :value="b.id">{{b.name}}</option>
</select>
<p>{{summary}}</p>
<div v-for="w in warnings" :key="w" class="warning">{{w}}</div>
<fieldset :disabled="!ready">
<div class="finder"><Search/><input v-model="query" type="search" placeholder="ค้นหารหัสหรือชื่อทรัพย์สิน" aria-label="ค้นหาทรัพย์สิน" @keydown.enter="matches.length&&locate(matches[0])"></div>
<div v-if="query.trim()" class="results">
<div v-if="!matches.length">ไม่พบทรัพย์สิน</div>
<button v-for="a in matches" :key="a.assetId" @click="locate(a)">{{a.assetCode}} · {{a.assetName}} ({{a.floor.name}})</button>
</div>
<h3>มุมมอง</h3>
<select v-if="ready&&engine.hasExterior" v-model="mode" aria-label="มุมมองอาคาร" @change="changeMode">
<option v-if="levels.length" value="stack">ภายในอาคาร</option><option value="outside">ภายนอกอาคาร</option><option v-if="levels.length" value="glass">อาคารโปร่งใส</option>
</select>
<div class="pair"><button @click="show(floor,true)">มุมบน</button><button @click="show(floor)">มุมเฉียง 3D</button>
<button @click="save">บันทึกมุมกล้อง</button><button :disabled="!saved" @click="restore">เรียกมุมที่บันทึก</button></div>
<label>หมุนอัตโนมัติ<input type="checkbox" v-model="spin"></label>
<label>ล็อกจุดหมุน<input type="checkbox" v-model="locked"></label>
<label v-if="levels.length>1">แยกชั้น {{gap}} ม.<input type="range" min="0" max="20" step=".5" :value="gap" @input="separate(($event.target as HTMLInputElement).valueAsNumber)"></label>
<template v-if="mode!=='outside'">
<h3>เลเยอร์</h3>
<label>ความทึบผนัง {{prefs.wall}}%<input type="range" min="0" max="100" v-model.number="prefs.wall"></label>
<div class="pair"><button :aria-pressed="prefs.wall===20" @click="prefs.wall=prefs.wall===20?100:20">โปร่งใส</button><button :aria-pressed="!prefs.wall" @click="prefs.wall=prefs.wall?0:100">{{prefs.wall?'ซ่อนผนัง':'แสดงผนัง'}}</button></div>
<label>พื้นชั้น<input type="checkbox" v-model="prefs.slab"></label>
<label v-if="floorMode">ขอบเขตพื้นที่<input type="checkbox" v-model="prefs.areas"></label>
<label>ชื่อห้องและพื้นที่<input type="checkbox" v-model="prefs.roomNames"></label>
<label>ทรัพย์สิน<input type="checkbox" v-model="prefs.assets" @change="clearSelection"></label>
<select v-if="categories.length" v-model="prefs.category" aria-label="หมวดทรัพย์สิน" @change="clearSelection"><option value="">ทุกหมวดทรัพย์สิน</option><option v-for="c in categories" :key="c">{{c}}</option></select>
<label>ป้ายรหัสทรัพย์สิน<input type="checkbox" v-model="prefs.assetNames"></label>
<label>สีสถานะการล็อก<input type="checkbox" v-model="prefs.status"></label>
<p v-if="prefs.status"><i></i> ไม่ล็อกตำแหน่ง　<i class="orange"></i> ล็อกตำแหน่ง</p>
</template>
<h3>การแสดงผล</h3>
<label>เส้นตาราง<input type="checkbox" v-model="prefs.grid"></label>
<label>เงา<input type="checkbox" v-model="prefs.shadow"></label>
<button class="reset" @click="reset"><RotateCcw/>คืนค่ามุมมอง</button>
<p>ลากเพื่อหมุน · เลื่อนเพื่อซูม · ดับเบิลคลิกเพื่อย้ายจุดหมุน</p>
</fieldset>
</section>
<section v-if="active" class="float card">
<div class="row"><b>{{active.assetCode}}</b><button aria-label="ปิดรายละเอียด" @click="clearSelection"><X/></button></div>
<h2>{{active.assetName}}</h2>
<p>{{building.name}} › {{active.floor.name}} {{floorMode?active.area?'› '+active.area:'':'› '+active.room.name}}</p>
<div>{{active.category}} · {{active.locked?'ล็อกตำแหน่ง':'ไม่ล็อกตำแหน่ง'}}</div>
<button class="reset" @click="emit('open',active.room.id)">{{floorMode?'เปิดแปลนชั้น 3D':'เข้าสู่ห้อง'}}</button>
</section>
<div v-if="ready&&levels.length" class="rail">
<button :aria-pressed="!floor&&!gap&&mode==='stack'" @click="reset">ทั้งอาคาร</button>
<button v-for="l in levels" :key="l.floor.id" :aria-pressed="floor===l.floor.id" @click="show(l.floor.id)">{{l.floor.name}}</button>
<button v-if="levels.length>1" :aria-pressed="gap>0" @click="separate(gap?0:6)"><Layers/>{{gap?'ประกอบกลับ':'แยกชั้น'}}</button>
</div>
</template>
<button v-else class="float exit" aria-label="ออกจากโหมดนำเสนอ" @click="present=false"><Presentation/>ออกจากโหมดนำเสนอ</button>
<div class="float toast" v-if="notice||!ready" role="status">{{notice||error||'กำลังโหลดอาคาร 3D…'}}</div>
</div>
</dialog>
</template>
<style scoped>
dialog{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;margin:0;border:none;border-radius:0;overflow:hidden}
.explorer{--paper:#fffffffa;--ink:#182c42;--muted:#50677c;--line:#dce5ec;--soft:#edf3f9;--accent:#1365bf;--edge:16px;position:relative;width:100%;height:100%;background:#e6edf4;color:var(--ink);font:14px/1.5 system-ui,sans-serif;overflow:hidden;color-scheme:light}
.dark{--paper:#202d3cfa;--ink:#f1f6fe;--muted:#b1c3d5;--line:#394a5d;--soft:#304257;--accent:#2580dd;background:#151f2e;color-scheme:dark}
.viewport,.annotations{position:absolute;inset:0}
.annotations{pointer-events:none}
@media(min-width:761px){.expanded .viewport{--panel-inset:324px}}
@media(min-width:761px) and (max-width:1050px){.expanded .card{top:auto;bottom:80px}}
.viewport :deep(canvas){display:block}
.float,.rail button,.tag{position:absolute;border:1px solid var(--line);background:var(--paper);border-radius:16px;box-shadow:0 6px 24px #10253718}
button,select,input{font:inherit;color:inherit;background:var(--soft);border:1px solid transparent;min-width:0;border-radius:10px;accent-color:var(--accent)}
button{padding:7px 10px;gap:6px;min-height:37px;white-space:nowrap}
button:hover{border-color:var(--accent)}
button[aria-pressed=true],.rail button[aria-pressed=true]{background:var(--accent);color:white}
button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #409aff}
.commands,.row,.finder,label{display:flex;align-items:center;gap:8px}
.commands{right:var(--edge);top:var(--edge);padding:4px;gap:2px}
.commands button,.row button{background:transparent}
.menu{top:var(--edge);left:var(--edge);padding:13px}
.sidebar,.card{padding:18px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;overflow-wrap:anywhere}
.sidebar{top:var(--edge);left:var(--edge);width:314px;max-height:calc(100% - 32px)}
.card{right:var(--edge);top:76px;width:min(300px,94%);max-height:calc(100% - 160px)}
.row button{margin-left:auto}
.row{font-size:17px;margin-bottom:8px}
.row>svg{color:#348beb;width:21px}
h2{font-size:19px}
h3{border-top:1px solid var(--line);margin:13px 0 7px;padding-top:12px;font-size:15px}
p{color:var(--muted);font-size:13px;margin:8px 0 12px}
fieldset{margin:0;padding:0;border:0;min-width:0}
select,.finder{width:100%;padding:9px 11px}
.finder{background:var(--soft);border-radius:11px}
.finder svg{width:17px;height:17px;color:var(--muted)}
.finder input{width:100%;padding:0}
input::placeholder{color:var(--muted)}
.results{max-height:175px;overflow:auto}
.results button{white-space:normal;text-align:left;width:100%;margin-top:4px;justify-content:flex-start}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:7px 0}
.pair button{font-size:13px}
label{justify-content:space-between;min-height:34px;cursor:pointer}
input[type=checkbox]{width:17px;height:17px;cursor:pointer}
input[type=range]{width:48%;padding:0}
.reset{margin-top:10px;width:100%}
.rail{position:absolute;bottom:18px;left:12px;right:12px;display:flex;gap:6px;overflow:auto;padding:6px;scrollbar-width:thin;pointer-events:none}
.expanded .rail{left:340px}
.rail button{position:relative;border-radius:40px;padding:9px 18px;box-shadow:0 2px 4px #17345914;pointer-events:auto}
.rail button:first-child{margin-left:auto}.rail button:last-child{margin-right:auto}
.tag,.toast{transform:translate(-50%,-50%);pointer-events:none}
.tag{font-size:12px;padding:2px 7px;white-space:nowrap}
.toast{left:50%;top:50%;padding:13px 22px}
.exit{top:16px;right:16px;opacity:.12}.exit:hover,.exit:focus{opacity:1}
i{display:inline-block;width:10px;height:10px;border-radius:50%;background:#00b59a}.orange{background:#ff8d28}
.warning{color:var(--muted);font-size:13px}
@media(max-width:760px){
.explorer{--edge:9px}
.sidebar{top:65px;max-height:calc(100% - 142px);width:min(314px,calc(100% - 18px));z-index:2}
.rail,.expanded .rail{left:3px;right:3px;bottom:6px;pointer-events:auto}
.card{top:auto;bottom:72px;max-height:40%}
.commands button{padding:6px}
}
</style>
