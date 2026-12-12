import {enclosed} from './roomPlan'
import {normalDistance} from './assetCamera'
import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {roomObjects} from './roomObjects'
import {parseModel,release} from './glbPreview'
import {displayHeight,easeGap,type Storey} from './buildingLayout'
import {layout,type Space} from './floorLayout'

import type {LocatedAsset} from './assetSearch'
type Asset=Omit<LocatedAsset,'floor'|'room'> & {modelId?:string|null,positionX:number|null,positionY:number,positionZ:number,
  rotationX:number,rotationY:number,rotationZ:number}
type Entry={id:string,scale:number,fileName?:string}
const rad=T.MathUtils.degToRad

export function floorScene(host:HTMLElement,select:(id:string)=>void){
  const renderer=new T.WebGLRenderer({antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const canvas=renderer.domElement
  host.append(canvas)
  const scene=new T.Scene(),content=new T.Group()
  scene.background=new T.Color(0xe8eff7)
  const light=new T.DirectionalLight(0xfff4df,2.3)
  light.position.set(4,9,6)
  scene.add(content,light,new T.HemisphereLight(0xffffff,0xabbcd2,2))
  const camera=new T.PerspectiveCamera(38,1,.01,1000)
  const controls=new OrbitControls(camera,canvas)
  controls.maxPolarAngle=Math.PI*.495
  const outline=new T.Box3Helper(new T.Box3(),0x0765dc)
  outline.visible=false
  scene.add(outline)
  const inventory:LocatedAsset[]=[]
  const targets=new Map<string,T.Group>()
  let flight=0
  function stopFlight(){cancelAnimationFrame(flight)}
  controls.addEventListener('start',stopFlight)
  const rooms=new Map<string,T.Group>()
  const levels=new Map<string,T.Group>()
  let exterior:T.Object3D|undefined
  let showExterior=false
  const hidden=new Set<string>()
  const bounds=new Map<T.Group,T.Box3>()
  const originals=new Map<T.Material,{opacity:number,transparent:boolean,depthWrite:boolean}>()
  let gap=0,targetGap=0,frame=0
  function opacity(id:string,percent:number){
    levels.get('floor:'+id)?.traverse(o=>{
      if(!(o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points))return
      for(const m of Array.isArray(o.material)?o.material:[o.material]){
        if(!originals.has(m))originals.set(m,{opacity:m.opacity,transparent:m.transparent,depthWrite:m.depthWrite})
        const base=originals.get(m)!
        m.opacity=base.opacity*percent/100
        m.transparent=percent<100||base.transparent
        m.depthWrite=percent===100&&base.depthWrite
        m.needsUpdate=true
      }
    })
    draw()
  }
  function filter(ids:string[]){
    hidden.clear()
    for(const id of ids)hidden.add('floor:'+id)
  }
  function separate(value:number){
    cancelAnimationFrame(frame)
    const start=gap,begin=performance.now()
    targetGap=value
    top=false
    focus=''
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
    function tick(now:number){
      if(signal.aborted)return
      const t=reduced||start===value?1:(now-begin)/420
      gap=t>=1?value:easeGap(start,value,t)
      let index=0
      for(const node of levels.values()){
        node.position.y=displayHeight(node.userData.baseY,index++,gap)
      }
      fit(focus,top)
      if(t<1)frame=requestAnimationFrame(tick)
    }
    tick(begin)
  }
  const sets:ReturnType<typeof roomObjects>[]=[]
  const shells:T.Object3D[]=[]
  const models:T.Group[]=[]
  const abort=new AbortController(),signal=abort.signal
  const draw=()=>{if(!signal.aborted)renderer.render(scene,camera)}
  controls.addEventListener('change',draw)
  let top=false,focus=''
  function fit(id='',fromTop=false,animate=false){
    stopFlight()
    const asset=targets.get(id)
    if(asset && gap!==targetGap){
      cancelAnimationFrame(frame)
      gap=targetGap
      let i=0
      for(const node of levels.values())node.position.y=displayHeight(node.userData.baseY,i++,gap)
    }
    top=fromTop
    focus=id
    const group=asset??rooms.get(id)??levels.get(id)
    const only=group?.userData.levelId
    const box=new T.Box3()
    for(const [key,node] of levels){
      node.visible=only?key===only:!hidden.has(key)
      if(!node.visible||group)continue
      const base=bounds.get(node)
      if(base)box.union(base.clone().translate(new T.Vector3(0,node.position.y-node.userData.baseY,0)))
      else box.expandByObject(node)
    }
    if(exterior){
      exterior.visible=showExterior&&!only&&!hidden.size&&!gap&&!targetGap
      if(exterior.visible)box.expandByObject(exterior)
    }
    if(group){
      group.updateWorldMatrix(true,false)
      box.setFromObject(group)
    }
    outline.visible=!!group&&!box.isEmpty()
    if(outline.material instanceof T.LineBasicMaterial){
      outline.material.color.setHex(asset?0xff791a:0x0765dc)
      outline.material.depthTest=!asset
    }
    outline.renderOrder=asset?100:0
    outline.box.copy(box).expandByScalar(asset ? .018 : .05)
    const radius=Math.max(asset ? .2 : 1,box.getBoundingSphere(new T.Sphere()).radius)
    const half=rad(camera.fov/2)
    let distance=1.06*radius/Math.sin(Math.min(half,Math.atan(Math.tan(half)*camera.aspect)))
    const end=box.getCenter(new T.Vector3())
    const direction=new T.Vector3(fromTop?0:.65,fromTop||asset ? 1 : 1-.56*Math.min(1,gap/5),fromTop ? .0001 : .95)
    if(asset){
      direction.y=Math.hypot(direction.x,direction.z)*Math.tan(rad(35))
      direction.applyQuaternion(asset.parent!.getWorldQuaternion(new T.Quaternion()))
      const basis=new T.Matrix4().lookAt(direction,new T.Vector3(),camera.up).transpose()
      const corners:number[][]=[]
      for(const x of [box.min.x,box.max.x])
        for(const y of [box.min.y,box.max.y])
          for(const z of [box.min.z,box.max.z])
            corners.push(new T.Vector3(x,y,z).sub(end).applyMatrix4(basis).toArray())
      distance=normalDistance(corners,2*half,camera.aspect)
    }
    camera.near=Math.max(.001,distance/10000)
    camera.far=Math.max(1000,distance*100)
    camera.updateProjectionMatrix()
    const destination=direction.setLength(distance).add(end)
    const from=camera.position.clone(),look=controls.target.clone()
    const begin=performance.now()
    const smooth=animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches
    function tick(now:number){
      if(signal.aborted)return
      const t=smooth?easeGap(0,1,(now-begin)/1000):1
      controls.maxDistance=t<1?Infinity:distance*8
      camera.position.lerpVectors(from,destination,t)
      controls.target.lerpVectors(look,end,t)
      controls.update()
      draw()
      if(t<1)flight=requestAnimationFrame(tick)
    }
    tick(begin)
  }
  const resize=new ResizeObserver(()=>{
    if(!host.clientWidth||!host.clientHeight)return
    renderer.setSize(host.clientWidth,host.clientHeight)
    camera.aspect=host.clientWidth/host.clientHeight
    fit(focus,top)
  })
  resize.observe(host)
  let start=[0,0]
  canvas.onpointerdown=e=>{start=[e.clientX,e.clientY]}
  canvas.onpointerup=e=>{
    if(Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return
    const r=canvas.getBoundingClientRect(),ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera)
    for(const hit of ray.intersectObjects([...rooms.values()],true)){
      let o:T.Object3D|null=hit.object
      while(o && !o.userData.roomId && o.visible)o=o.parent
      if(o?.userData.roomId && o.visible && o.parent?.visible){select(o.userData.roomId);break}
    }
  }
  async function load(target:Space,items:Space[],warn:(s:string)=>void,building?:Storey[]){
    const catalog=await fetch('/api/catalog',{signal}).then(r=>r.json()).catch(()=>null)
    const entries=new Map<string,Entry>()
    for(const e of catalog?.models??[])if(e.fileName)entries.set(e.id,e)
    async function shell(space:Space,parent:T.Group){
      if(!space.modelId)return false
      try{
        const entry=entries.get(space.modelId)
        if(!entry)throw Error()
        const res=await fetch('/api/catalog/models/'+encodeURIComponent(entry.id)+'/glb',{signal})
        if(!res.ok)throw Error()
        const root=await parseModel(await res.arrayBuffer())
        if(signal.aborted){release(root);return false}
        const wrapper=new T.Group()
        wrapper.add(root)
        wrapper.scale.setScalar(entry.scale??1)
        const box=new T.Box3().setFromObject(wrapper,true)
        if(box.isEmpty()||!Number.isFinite(box.max.length())){release(root);throw Error()}
        // Center horizontally and align the bottom to the local floor plane.
        box.getCenter(wrapper.position).negate()
        wrapper.position.y=-box.min.y
        parent.add(wrapper)
        models.push(root)
        shells.push(wrapper)
        return true
      }catch{if(!signal.aborted)warn('โหลด GLB ไม่ได้ · '+space.code);return false}
    }
    if(building && await shell(target,content)){
      exterior=shells.pop()
      showExterior=!building.length
      if(exterior)exterior.visible=showExterior
    }
    const plan=building??[{floor:target,rooms:items,pose:null}]
    for(const {floor,rooms:list,pose} of plan){
      if(signal.aborted)return
      const node=new T.Group()
      const key='floor:'+floor.id
      node.userData.levelId=key
      levels.set(key,node)
      content.add(node)
      if(pose){
        node.position.set(pose.positionX??0,pose.elevation??0,pose.positionZ??0)
        node.rotation.y=rad(pose.rotationY??0)
      }
      node.userData.baseY=node.position.y
      const hasFloor=await shell(floor,node)
      if(signal.aborted)return
      if(!hasFloor && !list.length && building){
        const slab=new T.Mesh(new T.BoxGeometry(5.2,.12,4),new T.MeshStandardMaterial({color:0xb1c7dc}))
        slab.position.y=-.06
        node.add(slab)
        warn(floor.code+' · ยังไม่มีห้องหรือ GLB ใช้พื้นตัวอย่าง 5.2 × 4 ม.')
      }
      for(const {room,pose:p} of layout(list)){
        if(signal.aborted)return
        const group=new T.Group()
        group.userData.roomId=room.id
        group.position.set(p.positionX,p.positionY,p.positionZ)
        group.rotation.y=rad(p.rotationY)
        rooms.set(room.id,group)
        group.userData.levelId=node.userData.levelId
        node.add(group)
        let assets:Asset[]=[]
        try{
          const response=await fetch('/api/assets/rooms/'+encodeURIComponent(room.id),{signal})
          if(!response.ok)throw Error()
          assets=await response.json()
        }catch{if(!signal.aborted)warn('โหลดทรัพย์สินไม่ได้ · '+room.code)}
        if(signal.aborted)return
        const objects=roomObjects(group,assets,p.width,p.depth,draw)
        sets.push(objects)
        const custom=enclosed(room.spaceType)&&await shell(room,group)
        if(signal.aborted)return
        // Low partitions keep the inventory visible from above.
        if(custom)group.remove(objects.shell)
        else for(const obj of [...objects.shell.children]){
          if(obj.position.y<=0)continue
          if(enclosed(room.spaceType)&&(obj===objects.wall||obj===objects.side)){
            obj.position.y=.35
            obj.scale.y=.7
          }else objects.shell.remove(obj)
        }
        for(const a of assets){
          if(signal.aborted)return
          const g=objects.groups[objects.codes.indexOf(a.assetCode)]
          inventory.push({assetId:a.assetId,assetCode:a.assetCode,assetName:a.assetName,locked:a.locked,floor,room})
          targets.set('asset:'+a.assetId,g)
          g.userData.levelId=key
          if(a.positionX!=null){
            g.position.set(a.positionX,a.positionY+g.userData.offset,a.positionZ)
            g.rotation.set(rad(a.rotationX),rad(a.rotationY),rad(a.rotationZ),'YXZ')
          }
          if(a.modelId){
            const entry=entries.get(a.modelId)
            try{
              if(!entry)throw Error()
              await objects.model(a.assetCode,entry.id,entry.scale??1,signal)
            }catch{if(!signal.aborted)warn('ใช้รูปทรงสำรอง · '+a.assetCode)}
          }
        }
      }
    }
    if(!signal.aborted){
      content.updateMatrixWorld(true)
      levels.forEach(node=>bounds.set(node,new T.Box3().setFromObject(node)))
      fit()
    }
  }
  return {inventory,load,fit,filter,separate,opacity,exterior(show:boolean){
    showExterior=show
    fit()
  },visibility(structure:boolean,assets:boolean){
    shells.forEach(s=>s.visible=structure)
    sets.forEach(s=>s.groups.forEach(g=>g.visible=assets))
    draw()
  },dispose(){
    cancelAnimationFrame(frame)
    stopFlight()
    abort.abort()
    resize.disconnect()
    controls.dispose()
    sets.forEach(s=>s.dispose())
    models.forEach(release)
    levels.forEach(node=>node.children.forEach(child=>{
      if(child instanceof T.Mesh){child.geometry.dispose();child.material.dispose()}
    }))
    outline.dispose()
    renderer.dispose()
    canvas.remove()
  }}
}
