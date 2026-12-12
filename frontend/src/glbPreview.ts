import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'

export function checkGLB(data:ArrayBuffer){
  const v=new DataView(data)
  const u=(i:number)=>v.getUint32(i,true)
  if(data.byteLength<32 || u(0)!==0x46546c67 || u(4)!==2 || u(8)!==data.byteLength || u(16)!==0x4e4f534a)
    throw Error('ต้องเป็นไฟล์ GLB 2.0 ที่สมบูรณ์')
  const n=u(12),end=20+n
  if(n%4 || end+8>=data.byteLength || u(end+4)!==0x004e4942 || u(end)!==data.byteLength-end-8 || u(end)%4)
    throw Error('ไม่พบข้อมูลไบนารีที่ฝังใน GLB')
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,n)))
  const size=doc.buffers?.[0]?.byteLength
  if(doc.asset?.version!=='2.0'||!doc.meshes?.length||doc.buffers?.length!==1||doc.buffers[0].uri!=null||
    !(size>0 && u(end)>=size && u(end)-size<4)||doc.images?.some((i:{uri?:string,bufferView?:number})=>i.uri!=null||i.bufferView==null))
    throw Error('ใช้ GLB 2.0 ที่มี Mesh และฝังภาพทั้งหมดในไฟล์เดียว')
}

function release(root:T.Object3D){
  const textures=new Set<T.Texture>()
  root.traverse(o=>{
    if(!(o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points))return
    o.geometry.dispose()
    for(const m of Array.isArray(o.material)?o.material:[o.material]){
      for(const t of Object.values(m))if(t instanceof T.Texture)textures.add(t)
      m.dispose()
    }
  })
  textures.forEach(t=>{t.dispose();if(typeof ImageBitmap!=="undefined" && t.image instanceof ImageBitmap)t.image.close()})
}

export {release}
export async function parseModel(data:ArrayBuffer){
    checkGLB(data)
    const manager=new T.LoadingManager()
    manager.setURLModifier(url=>{
      if(!url.startsWith('blob:'))throw Error('ไม่อนุญาตไฟล์อ้างอิงภายนอก')
      return url
    })
    const {scene:model}=await new GLTFLoader(manager).parseAsync(data,'')
    return model
}

export function preview(host:HTMLElement){
  const renderer=new T.WebGLRenderer({antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  renderer.toneMapping=T.ACESFilmicToneMapping
  host.append(renderer.domElement)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.001,1000)
  scene.background=new T.Color(0xe8eff7)
  const generator=new T.PMREMGenerator(renderer)
  const room=new RoomEnvironment()
  const env=generator.fromScene(room)
  scene.environment=env.texture
  generator.dispose()
  room.dispose()
  const controls=new OrbitControls(camera,renderer.domElement)
  const draw=()=>renderer.render(scene,camera)
  controls.addEventListener('change',draw)
  const pivot=new T.Group()
  scene.add(pivot)
  const grid=new T.GridHelper(10,20,0x829abe,0xc2d0df)
  scene.add(grid)
  const dimensions=new T.Vector3()
  let disposed=false
  function fit(){
    const radius=Math.max(dimensions.length()*pivot.scale.x/2,0.00001)
    const angle=Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov/2))*Math.min(camera.aspect,1))
    const distance=1.12*radius/Math.sin(angle)
    camera.near=distance/1000
    camera.far=distance*100
    camera.updateProjectionMatrix()
    controls.minDistance=distance*.04
    controls.maxDistance=distance*10
    controls.target.set(0,0,0)
    camera.position.set(1,.65,1.35).setLength(distance)
    controls.update()
    draw()
  }
  const observer=new ResizeObserver(()=>{
    const w=host.clientWidth,h=host.clientHeight
    if(!w||!h)return
    camera.aspect=w/h
    renderer.setSize(w,h)
    fit()
  })
  observer.observe(host)
  function scale(factor:number){
    pivot.scale.setScalar(factor)
    grid.position.y=-dimensions.y*factor/2
    grid.scale.setScalar(Math.max(.001,dimensions.length()*factor*.3))
    fit()
  }
  async function load(data:ArrayBuffer,factor:number){
    const model=await parseModel(data)
    if(disposed){release(model);return}
    const bounds=new T.Box3().setFromObject(model,true)
    const size=bounds.getSize(new T.Vector3())
    if(!Number.isFinite(size.length())||!size.length()){
      release(model)
      throw Error('ไม่พบโมเดลที่แสดงผลได้')
    }
    release(pivot)
    pivot.clear()
    const center=bounds.getCenter(new T.Vector3())
    model.position.sub(center)
    pivot.add(model)
    dimensions.copy(size)
    scale(factor)
    return [size.x,size.y,size.z]
  }
  return {load,scale,fit,dispose(){
    disposed=true
    controls.dispose()
    observer.disconnect()
    release(pivot)
    grid.dispose()
    env.dispose()
    renderer.dispose()
    renderer.domElement.remove()
  }}
}
