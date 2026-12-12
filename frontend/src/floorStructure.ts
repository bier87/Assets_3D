import * as T from 'three'
import {part} from './collision'

export type Appearance='solid'|'faded'|'hidden'
export type WallMode=Appearance|'auto'

export function floorStructure(root:T.Group){
  const sides=new Map<string,{bounds:T.Box3,apply:((mode:Appearance)=>void)[]}>()
  const obstacles:{code:string,boxes:ReturnType<typeof part>[]}[]=[]
  const faded=new Map<T.Material,T.Material>()
  function translucent(m:T.Material){
    let copy=faded.get(m)
    if(!copy){
      copy=m.clone()
      copy.transparent=true
      copy.opacity*=.14
      copy.depthWrite=false
      faded.set(m,copy)
    }
    return copy
  }
  root.updateMatrixWorld(true)
  root.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh))return
    let key=''
    for(let node:T.Object3D|null=mesh;node&&node!==root;node=node.parent){
      // Keep the room prefix so each interior wall fades independently.
      const match=/^(column|.*?wall)(?:_|$)/i.exec(node.name)
      if(match){key=match[1].toLowerCase();break}
    }
    if(!key)return
    const bounds=new T.Box3().setFromObject(mesh,true)
    if(bounds.isEmpty())return
    let side=sides.get(key)
    if(!side){
      side={bounds:new T.Box3(),apply:[]}
      sides.set(key,side)
    }
    side.bounds.union(bounds)
    const original=mesh.material
    const ghost=Array.isArray(original)?original.map(translucent):translucent(original)
    side.apply.push(mode=>{
      mesh.visible=mode!=='hidden'
      mesh.material=mode==='faded'?ghost:original
    })
    // Keep openings clear by testing each piece separately.
    const size=bounds.getSize(new T.Vector3()).clampScalar(.001,Infinity)
    const matrix=new T.Matrix4().makeScale(size.x,size.y,size.z).setPosition(bounds.getCenter(new T.Vector3()))
    obstacles.push({code:key==='column'?'#column':'#wall',boxes:[part(matrix.elements)]})
  })
  const ray=new T.Ray()
  const hit=new T.Vector3()
  function update(camera:T.Camera,target:T.Vector3,walls:WallMode,columns:Appearance,top:boolean){
    ray.origin.copy(camera.position)
    ray.direction.subVectors(target,camera.position).normalize()
    for(const [key,side] of sides){
      const mode=key==='column'?columns:walls
      const inFront=mode==='auto'&&!top&&ray.intersectBox(side.bounds,hit)&&
        hit.distanceToSquared(camera.position)<=target.distanceToSquared(camera.position)
      const appearance=mode==='auto'?(inFront?'faded':'solid'):mode
      for(const apply of side.apply)apply(appearance)
    }
  }
  return {obstacles,update,dispose(){
    for(const side of sides.values())for(const apply of side.apply)apply('solid')
    faded.forEach(m=>m.dispose())
  }}
}
