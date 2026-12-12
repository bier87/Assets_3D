import {office} from './office'
import {type Located,unpack,floorPath} from './floorAssets'
const stage=document.querySelector<HTMLElement>('#stage')!
const run=document.querySelector<HTMLButtonElement>('#run')!
const status=document.querySelector<HTMLElement>('#status')!
const table=document.querySelector('tbody')!
const frame=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve))
async function get(path:string){
  const r=await fetch(path)
  if(!r.ok)throw Error('HTTP '+r.status+' '+path)
  return r.json()
}
type Sample={assetCode:string,modelId?:string|null,positionX:number,positionY:number,positionZ:number,
  rotationX:number,rotationY:number,rotationZ:number}
async function measure(title:string,items:Sample[],width:number,depth:number,scales:Map<string,number>){
  status.textContent=title+' · '+items.length+' ชิ้น'
  await frame()
  const start=performance.now()
  const view=office(stage,()=>{},()=>{},()=>{},items,width,depth,false,3.5)
  try{
    for(const a of items)view.place(a.assetCode,{x:a.positionX,y:a.positionY,z:a.positionZ,
      rotationX:a.rotationX,rotationY:a.rotationY,rotationZ:a.rotationZ},false)
    const controller=new AbortController()
    for(const a of items)if(a.modelId)await view.model(a.assetCode,a.modelId,scales.get(a.modelId)??1,controller.signal)
    view.reset()
    await frame()
    const load=performance.now()-start
    const times:number[]=[]
    for(let i=0;i<100;i++){
      const t=await frame()
      if(i>=9)times.push(t)
      view.sampleFrame(i*.012)
    }
    const elapsed=times.at(-1)!-times[0]
    const intervals=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
    const heap=(performance as Performance & {memory?:{usedJSHeapSize:number}}).memory
    const row=table.insertRow()
    for(const v of [title,items.length,load.toFixed(1),(90000/elapsed).toFixed(1),intervals[85].toFixed(1),
        heap?(heap.usedJSHeapSize/1048576).toFixed(1):'—'])row.insertCell().textContent=String(v)
  }finally{view.dispose()}
}
run.onclick=async()=>{
  run.disabled=true
  table.replaceChildren()
  try{
    const locations:{id:string,kind:string}[]=await get('/api/locations')
    const catalog:{models:{id:string,scale:number}[]}=await get('/api/catalog')
    const scales=new Map(catalog.models.map(m=>[m.id,m.scale]))
    let tested=false
    for(const floor of locations.filter(r=>r.kind==='floor')){
      const url=floorPath(floor.id)
      const assets:Located[]=await get(url+'/assets')
      if(!assets.some(a=>a.modelId))continue
      const size=await get(url+'/size')
      await measure('GLB บนชั้น',assets.map(unpack),size.width,size.depth,scales)
      tested=true
      break
    }
    for(const n of [50,100,300,500,1000]){
      const items=Array.from({length:n},(_,i)=>({assetCode:'M7-'+i,positionX:i%40-20,positionY:0,
        positionZ:Math.floor(i/40)-12,rotationX:0,rotationY:0,rotationZ:0}))
      await measure('กล่องจำลอง',items,50,32,scales)
    }
    status.textContent=tested?'ทดสอบครบทุกฉาก':'วัดกล่องจำลองแล้ว แต่ไม่พบชั้นที่มี GLB'
  }catch(e){status.textContent='ทดสอบไม่สำเร็จ · '+String(e)}
  finally{run.disabled=false}
}
