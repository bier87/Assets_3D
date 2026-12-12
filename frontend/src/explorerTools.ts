import * as T from 'three'
import type {floorScene} from './floorScene'
import type {Space} from './floorLayout'
import {center} from './spaceGeometry'

export function explorerTools(engine:ReturnType<typeof floorScene>,rooms:Space[]){
  const v=engine.viewer!
  const {scene,controls,camera,renderer,light,levels,draw}=v
  const grid=new T.GridHelper(100,100,0x7595b8,0x99aabb)
  grid.position.y=-.35
  grid.visible=false
  scene.add(grid)
  const wallMaterials=new Map<T.Material,T.Material>()
  const walls:T.Mesh[]=[],slabs:T.Mesh[]=[]
  const labels:{parent:T.Object3D,point:T.Vector3,text:string,asset:boolean}[]=[]
  const areas:T.LineLoop[]=[],boxes:T.Box3Helper[]=[]
  const roots=new Set(v.targets.values())
  for(const node of levels.values())node.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    o.castShadow=o.receiveShadow=true
    let names=''
    for(let p:T.Object3D|null=o;p&&p!==node;p=p.parent){
      if(roots.has(p as T.Group))return
      names+=' '+p.name
    }
    if(/wall|column|ผนัง|กำแพง/i.test(names)){
      walls.push(o)
      const copy=(m:T.Material)=>{
        if(!wallMaterials.has(m))wallMaterials.set(m,m.clone())
        return wallMaterials.get(m)!
      }
      o.material=Array.isArray(o.material)?o.material.map(copy):copy(o.material)
    }else if(/floor_slab|พื้นชั้น|\bslab/i.test(names)||o.parent===node)slabs.push(o)
  })
  for(const a of engine.inventory){
    const parent=v.targets.get('asset:'+a.assetId)!
    const bounds=new T.Box3().setFromObject(parent)
    const point=bounds.getCenter(new T.Vector3())
    point.y=bounds.max.y+.1
    labels.push({parent,point:parent.worldToLocal(point),text:a.assetCode,asset:true})
    const helper=new T.Box3Helper(bounds,a.locked?0xff8d28:0x00b59a)
    helper.visible=false
    // Store the box in floor coordinates so it follows animated floor separation.
    levels.get(parent.userData.levelId)!.add(helper)
    boxes.push(helper)
  }
  for(const room of rooms){
    const parent=v.rooms.get(room.id)
    if(parent)labels.push({parent,point:new T.Vector3(0,1,0),text:room.name,asset:false})
  }
  for(const area of v.spaces){
    const parent=levels.get(area.floor)
    if(!parent||!area.points.length)continue
    const {x,z}=center(area.points)
    labels.push({parent,point:new T.Vector3(x,.5,z),text:area.name,asset:false})
    const line=new T.LineLoop(new T.BufferGeometry().setFromPoints(area.points.map(p=>new T.Vector3(p.x,.04,p.z))),new T.LineBasicMaterial({color:0x248af5}))
    parent.add(line)
    areas.push(line)
  }
  const sun=light.shadow.camera
  Object.assign(sun,{left:-35,right:35,top:35,bottom:-35,far:180})
  sun.updateProjectionMatrix()
  light.position.multiplyScalar(6)
  light.shadow.bias=-.0003
  light.shadow.mapSize.set(2048,2048)
  let spin=0
  function rotate(on:boolean){
    cancelAnimationFrame(spin)
    controls.autoRotate=on
    controls.autoRotateSpeed=.8125
    function tick(){controls.update();spin=requestAnimationFrame(tick)}
    if(on)tick()
  }
  function visible(o:T.Object3D){
    for(let p:T.Object3D|null=o;p;p=p.parent)if(!p.visible)return false
    return true
  }
  function project(asset:boolean,room:boolean){
    const out:{text:string,x:number,y:number}[]=[]
    for(const l of labels){
      if(!(l.asset?asset:room)||!visible(l.parent))continue
      const p=l.parent.localToWorld(l.point.clone()).project(camera)
      if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1)continue
      const x=(1+p.x)*50,y=(1-p.y)*50
      if(out.some(q=>Math.abs(q.x-x)*innerWidth<9500&&Math.abs(q.y-y)*innerHeight<2700))continue
      out.push({text:l.text,x,y})
    }
    return out
  }
  function update(p:{dark:boolean,grid:boolean,shadow:boolean,wall:number,slab:boolean,areas:boolean,assets:boolean,category:string,status:boolean}){
    scene.background=new T.Color(p.dark?0x151f2e:0xe6edf4)
    grid.visible=p.grid
    light.castShadow=renderer.shadowMap.enabled=p.shadow
    walls.forEach(o=>o.visible=p.wall>0)
    wallMaterials.forEach((m,base)=>{
      m.opacity=base.opacity*p.wall/100
      m.depthWrite=p.wall===100&&base.depthWrite
      m.transparent=p.wall<100||base.transparent
      m.needsUpdate=true
    })
    slabs.forEach(o=>o.visible=p.slab)
    areas.forEach(o=>o.visible=p.areas)
    engine.inventory.forEach((a,i)=>{
      const g=v.targets.get('asset:'+a.assetId)!
      g.visible=p.assets&&(!p.category||a.category===p.category)
      boxes[i].visible=p.status&&g.visible
      if(boxes[i].visible){
        const node=boxes[i].parent!
        node.updateWorldMatrix(true,true)
        boxes[i].box.setFromObject(g).applyMatrix4(node.matrixWorld.clone().invert())
      }
    })
    draw()
  }
  function dispose(){
    rotate(false)
    grid.dispose()
    boxes.forEach(b=>{b.removeFromParent();b.dispose()})
    areas.forEach(a=>{a.removeFromParent();a.geometry.dispose();(a.material as T.Material).dispose()})
    wallMaterials.forEach((_,base)=>base.dispose())
    light.shadow.dispose()
  }
  return {rotate,update,project,dispose}
}
