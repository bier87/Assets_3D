import * as T from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {parseModel,release} from './glbPreview'
const samples=['IT-001','IT-002','IT-003','IT-004','OF-001','OF-002']
export function roomObjects(scene:T.Object3D,assets:{assetCode:string}[],width:number,depth:number,draw:()=>void){
  const codes=[...samples]
  const shell=new T.Group()
  scene.add(shell)
  const geometry=new T.BoxGeometry()
  const materials=new Map<number,T.MeshStandardMaterial>()
  const groups=codes.map(()=>new T.Group())
  scene.add(...groups)
  const ink=0x24354b,metal=0x65768c,blue=0x2164c7
  function box(i:number,c:number,x:number,y:number,z:number,w:number,h:number,d:number){
    if(!materials.has(c))materials.set(c,new T.MeshStandardMaterial({color:c}))
    const obj=new T.Mesh(geometry,materials.get(c)!)
    obj.scale.set(w,h,d)
    obj.position.set(x,y,z)
    obj.userData.code=codes[i]
    obj.castShadow=i>=0
    obj.receiveShadow=true
    if(i<0){
      obj.position.x*=width/5.2
      obj.position.z*=depth/4
      obj.scale.x*=width/5.2
      obj.scale.z*=depth/4
      shell.add(obj)
    }
    else groups[i].add(obj)
    return obj
  }
  box(-1,ink,0,-.14,0,5.2,.24,4)
  for(let i=0;i<13;i++)box(-1,i%2?0xe2c19e:0xebceac,i*.4-2.4,-.02,0,.397,.04,4)
  const wall=box(-1,0xd2e0eb,0,1.2,-1.96,5.2,2.4,.08)
  const side=box(-1,0xbdcfdf,-2.56,1.2,0,.08,2.4,4)
  box(-1,0xfafcff,-.8,1.54,-1.89,2.6,1.2,.06)
  for(let i=0;i<3;i++)box(-1,0x8ac8ef,-1.62+i*.82,1.54,-1.85,.78,1.08,.03)
  box(4,0xfcfaf4,-.7,.76,-.48,2.25,.09,1)
  for(const x of [-1.67,.27])for(const z of [-.88,-.08])box(4,metal,x,.36,z,.07,.72,.07)
  box(0,ink,.08,1.02,-.55,.23,.43,.42)
  for(let i=0;i<7;i++)box(0,metal,.08,.88+i*.025,-.335,.17,.01,.01)
  box(0,0x39dac6,.15,1.18,-.335,.025,.025,.01)
  box(1,metal,-.82,.82,-.63,.4,.03,.24)
  box(1,metal,-.82,1,-.65,.08,.35,.06)
  box(1,ink,-.82,1.28,-.65,1.04,.62,.07)
  box(1,blue,-.82,1.28,-.61,.98,.56,.015)
  for(let i=0;i<3;i++)box(1,0x97dcff,-1.14,1.42-i*.06,-.598,.21-i*.035,.02,.01)
  box(1,ink,-.82,.82,-.19,.58,.03,.19)
  box(5,ink,-.8,.24,.66,.09,.44,.09)
  for(let i=0;i<3;i++)box(5,metal,-.8,.06,.66,.74,.06,.055).rotation.y=i*Math.PI/3
  box(5,blue,-.8,.48,.66,.62,.14,.57)
  box(5,blue,-.8,.88,.95,.62,.76,.1).rotation.x=.12
  for(const x of [-1.12,-.48])box(5,ink,x,.66,.7,.065,.08,.43)
  // Recess for the switch, with the same outer dimensions and rack pivot.
  box(3,ink,1.61,.79,-1,.93,1.58,.96)
  box(3,ink,1.61,1.87,-1,.93,.10,.96)
  box(3,ink,1.61,1.7,-1.05,.93,.24,.86)
  for(const x of [1.165,2.055])box(3,ink,x,1.7,-.57,.04,.24,.10)
  for(let i=0;i<10;i++){
    const y=.16+i*.145
    box(3,metal,1.61,y,-.5,.79,.124,.06)
    box(3,ink,1.54,y,-.46,.56,.065,.025)
    box(3,0x44efcb,1.94,y,-.46,.04,.04,.02)
  }
  box(2,blue,1.61,1.7,-.47,.81,.2,.18)
  for(let i=0;i<8;i++)box(2,ink,1.3+i*.088,1.7,-.375,.065,.06,.015)
  // Rotate around the centre but preserve the original height reference in storage.
  for(const group of groups){
    const bounds=new T.Box3().setFromObject(group)
    const origin=bounds.getCenter(new T.Vector3())
    group.userData.offset=origin.y-bounds.min.y
    group.rotation.order='YXZ'
    group.position.copy(origin)
    group.children.forEach(child=>child.position.sub(origin))
  }
  const active=new Set(assets.map(a=>a.assetCode))
  for(let i=codes.length-1;i>=0;i--){
    if(active.has(codes[i]))continue
    scene.remove(groups[i])
    groups.splice(i,1)
    codes.splice(i,1)
  }
  for(const a of assets){
    if(codes.includes(a.assetCode))continue
    const i=codes.push(a.assetCode)-1
    const g=new T.Group()
    groups.push(g)
    scene.add(g)
    g.rotation.order='YXZ'
    g.userData.offset=.2
    g.position.y=.2
    box(i,blue,0,0,0,.4,.4,.4)
    box(i,0x9acaff,0,.1,.201,.28,.05,.005)
  }
  const byCode=new Map(groups.map((g,i)=>[codes[i],g] as const))
  const loaded=new Map<string,{root:T.Group,bounds:T.Box3}>()
  let disposed=false
  async function model(code:string,id:string,scale:number,signal:AbortSignal){
    let entry=loaded.get(id)
    if(!entry){
      const response=await fetch('/api/catalog/models/'+encodeURIComponent(id)+'/glb',{signal})
      if(!response.ok)throw Error('HTTP '+response.status)
      const root=await parseModel(await response.arrayBuffer())
      if(disposed){release(root);return}
      const bounds=new T.Box3().setFromObject(root,true)
      entry={root,bounds}
      loaded.set(id,entry)
    }
    const bounds=entry.bounds
    const size=bounds.getSize(new T.Vector3()).multiplyScalar(scale)
    if(!Number.isFinite(size.length())||size.length()<=0)throw Error()
    // Instance transforms and picking metadata are private, GPU resources are shared.
    const root=clone(entry.root)
    const g=byCode.get(code)!
    const wrapper=new T.Group()
    wrapper.scale.setScalar(scale)
    wrapper.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-scale)
    wrapper.add(root)
    root.traverse(o=>{o.userData.code=code;if(o instanceof T.Mesh)o.castShadow=true})
    g.clear().add(wrapper)
    g.position.y+=size.y/2-g.userData.offset
    g.userData.offset=size.y/2
    g.userData.bounds=size.clampScalar(.001,Infinity)
    draw()
  }
  return {groups,codes,model,geometry,wall,side,shell,dispose(){
    disposed=true
    loaded.forEach(entry=>release(entry.root))
    loaded.clear()
    geometry.dispose()
    materials.forEach(m=>m.dispose())
  }}
}
