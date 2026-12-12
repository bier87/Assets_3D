import {spaceScene} from './spaceScene'
import type {Space} from './spaceGeometry'
import { blocked, part } from './collision'
import { gridCoordinate } from './grid'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import {roomObjects} from './roomObjects'
export function office(host:HTMLElement,pick:(code:string)=>void,changed:()=>void,warn:(code:string)=>void,assets:{assetCode:string,modelId?:string|null}[],width=5.2,depth=4,withWalls=true,floorHeight?:number,spaces:Space[]=[]){
  const w=width/2,d=depth/2
  const fitScale=Math.max(1,width/5.2,depth/4)
  const renderer=new T.WebGLRenderer({antialias:true})
  const canvas=renderer.domElement
  host.append(canvas)
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  const scene=new T.Scene()
  scene.background=new T.Color(0xe8eff7)
  const camera=new T.PerspectiveCamera(35,1,.05,80)
  const orbit=new OrbitControls(camera,canvas)
  const plan=new T.OrthographicCamera(-1,1,1,-1,.01,100*fitScale)
  plan.up.set(0,0,-1)
  const pan=new OrbitControls(plan,canvas)
  pan.enableRotate=false
  pan.mouseButtons.LEFT=T.MOUSE.PAN
  pan.minZoom=.2
  pan.maxZoom=200
  pan.enabled=false
  let controls=orbit
  let top=false
  const activeCamera=()=>top?plan:camera
  controls.maxPolarAngle=Math.PI*.48
  controls.minDistance=1
  controls.maxDistance=19*fitScale
  camera.far=80*fitScale
  camera.updateProjectionMatrix()
  const draw=()=>renderer.render(scene,activeCamera())
  const sun=new T.DirectionalLight(0xfff3df,2.2)
  sun.position.set(3,7,4)
  sun.castShadow=true
  sun.shadow.mapSize.set(1024,1024)
  scene.add(sun,new T.HemisphereLight(0xffffff,0xbac4df,1.85))
  const boundaries=spaceScene(scene,spaces,width,depth)
  let showWalls=true,showNames=true
  function showSpaces(walls:boolean,names:boolean){
    showWalls=walls
    showNames=names
    boundaries.show(walls&&!top,names)
    draw()
  }
  const objects=roomObjects(scene,assets,width,depth,draw)
  if(!withWalls)for(const obj of objects.shell.children)obj.visible=obj.position.y<=0
  const {groups,codes,model,geometry,wall,side}=objects
  const gizmo=new TransformControls(camera,canvas)
  gizmo.setSize(.8)
  let spacing=.1
  const grid=new T.LineSegments(new T.BufferGeometry(),
    new T.LineBasicMaterial({color:0x165799,transparent:true,opacity:.42,depthWrite:false}))
  grid.visible=false
  grid.position.y=.004
  scene.add(grid)
  function configureGrid(step:number,visible:boolean){
    spacing=step
    const vertices:number[]=[]
    if(step>0){
      const nx=Math.min(2000,Math.floor((w+.000001)/step)), nz=Math.min(2000,Math.floor((d+.000001)/step))
      for(let i=-nx;i<=nx;i++)vertices.push(i*step,0,-d,i*step,0,d)
      for(let i=-nz;i<=nz;i++)vertices.push(-w,0,i*step,w,0,i*step)
    }
    grid.geometry.dispose()
    grid.geometry=new T.BufferGeometry()
    grid.geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    grid.visible=visible && step>0 && (floorHeight!=null || (!!gizmo.object && gizmo.getMode()==='translate'))
    draw()
  }
  scene.add(gizmo.getHelper())
  gizmo.addEventListener('dragging-changed',()=>{controls.enabled=!gizmo.dragging})
  gizmo.addEventListener('change',draw)
  let horizontal=false
  const locked=new T.Euler()
  const accepted=new T.Euler()
  const pivot=new T.Vector3()
  gizmo.setRotationSnap(Math.PI/180)
  gizmo.addEventListener('objectChange',()=>updatePose(gizmo.axis??''))
  function alignGrid(){
    if(gizmo.getMode()==='translate' && spacing>0)updatePose('XZ')
  }
  const previous=new T.Vector3(), orientation=new T.Quaternion()
  function remember(g:T.Object3D){
    previous.copy(g.position)
    orientation.copy(g.quaternion)
    accepted.copy(g.rotation)
  }
  function parts(g:T.Object3D){
    g.updateWorldMatrix(true,true)
    const boxes:ReturnType<typeof part>[]=[]
    g.traverse(child=>{
      if(child.userData.bounds instanceof T.Vector3)
        boxes.push(part(child.matrixWorld.clone().scale(child.userData.bounds).elements))
      else if(child instanceof T.Mesh && child.geometry===geometry)boxes.push(part(child.matrixWorld.elements))
    })
    return boxes
  }
  let fixed:{code:string,boxes:ReturnType<typeof parts>}[]=[]
  function obstacle(g:T.Object3D,verify=false){
    const target=g.position.clone(), rotation=g.quaternion.clone()
    const translating=rotation.angleTo(orientation)<1e-7
    const back=previous.clone().sub(target).toArray()
    const others=fixed
    // Permit separation of pre-existing overlaps, e.g. the switch mounted in the rack.
    g.position.copy(previous)
    g.quaternion.copy(orientation)
    const initial=parts(g)
    const steps=translating?1:Math.ceil(T.MathUtils.radToDeg(rotation.angleTo(orientation)))
    for(let step=1;step<=steps;step++){
      g.position.lerpVectors(previous,target,step/steps)
      g.quaternion.slerpQuaternions(orientation,rotation,step/steps)
      const moving=parts(g)
      for(const other of others){
        if(moving.some((a,i)=>other.boxes.some(b=>{
          if(!blocked(a,b,translating?back:undefined))return false
          if(!blocked(initial[i],b))return true
          return verify && step===steps && blocked(a,b)
        })))return other.code
      }
    }
    g.position.copy(target)
    g.quaternion.copy(rotation)
    return ''
  }
  function inside(g:T.Object3D){
    const bounds=new T.Box3().setFromObject(g)
    return bounds.min.x>=-w-.00001 && bounds.max.x<=w+.00001 &&
      bounds.min.z>=-d-.00001 && bounds.max.z<=d+.00001 &&
      bounds.min.y>=-.00001 && bounds.max.y<=(floorHeight??2.4)+.00001
  }
  function verifyPose(){
    const g=gizmo.object
    if(!g)return false
    const before=g.position.clone(),oldAngles=g.rotation.clone()
    setAngles(g,position(g.userData.code))
    const exact=g.rotation.clone()
    const hit=floorHeight!=null&&!inside(g)?'ROOM':obstacle(g,true)
    g.rotation.copy(hit?oldAngles:exact)
    if(hit)g.position.copy(before)
    warn(hit)
    select(g.userData.code)
    changed()
    return !hit
  }
  function updatePose(axes=''){
    const g=gizmo.object
    if(!g)return
    if(gizmo.getMode()==='rotate')g.position.copy(pivot)
    const bounds=new T.Box3().setFromObject(g)
    const delta=new T.Vector3()
    for(const axis of ['x','y','z'] as const){
      const lo={x:withWalls?-w*2.52/2.6:-w,y:0,z:withWalls?-d*.96:-d}[axis]
      const hi={x:w,y:floorHeight??2.4,z:d}[axis]
      if(bounds.max[axis]-bounds.min[axis]>hi-lo+.00001){
        g.position.copy(previous)
        g.rotation.copy(accepted)
        warn('ROOM')
        return
      }
      const quantize=gizmo.getMode()==='translate' && axis!=='y' && axes.includes(axis.toUpperCase())
      const value=g.position[axis]
      delta[axis]=gridCoordinate(value,quantize?spacing:0,
        value+lo-bounds.min[axis],value+hi-bounds.max[axis])-value
    }
    const exact=g.rotation.clone()
    if(!horizontal)g.position.add(delta)
    const hit=horizontal && delta.length()>0.0001 ? 'ROOM' : obstacle(g)
    // Quaternion interpolation can re-express a pitch over 90° as a different roll.
    g.rotation.copy(hit?accepted:exact)
    if(hit)g.position.copy(previous)
    else remember(g)
    warn(hit)
    select(g.userData.code)
    changed()
  }
  type Angles={rotationX:number,rotationY:number,rotationZ:number}
  function setAngles(g:T.Object3D,a:Angles){
    const rad=T.MathUtils.degToRad
    g.rotation.set(rad(a.rotationX),rad(a.rotationY),rad(a.rotationZ),'YXZ')
  }
  function rotate(a:Angles){
    if(!gizmo.object)return
    if(horizontal)gizmo.object.rotation.set(locked.x,T.MathUtils.degToRad(a.rotationY),locked.z,'YXZ')
    else setAngles(gizmo.object,a)
    updatePose()
  }
  const byCode=new Map(groups.map((g,i)=>[codes[i],g] as const))
  groups.forEach((g,i)=>g.userData.code=codes[i])
  function position(code:string){
    const group=byCode.get(code)!
    const p=group.position,r=group.rotation
    const deg=(n:number)=>{
      const angle=T.MathUtils.radToDeg(n)
      return +T.MathUtils.euclideanModulo(floorHeight==null?Math.round(angle):angle,360).toFixed(5)%360
    }
    return {rotationX:deg(r.x),rotationY:deg(r.y),rotationZ:deg(r.z),
      x:+p.x.toFixed(5),y:+(p.y-group.userData.offset).toFixed(5),z:+p.z.toFixed(5)}
  }
  function place(code:string,p:Angles & {x:number,y:number,z:number},render=true){
    const g=byCode.get(code)!
    setAngles(g,p)
    g.position.set(p.x,p.y+g.userData.offset,p.z)
    if(render)draw()
  }
  let free=false, pointer=-1
  function mode(direct:boolean){
    free=direct
    pointer=-1
    controls.enabled=!free
    gizmo.enabled=!free
    gizmo.getHelper().visible=!free && !!gizmo.object
    draw()
  }
  // Reparent only during an edit. attach preserves world transforms in both directions.
  let followers:T.Group[]=[]
  function edit(code:string,turn=false,direct=true,flat=false,children:string[]=[]){
    for(const child of followers)scene.attach(child)
    followers=[]
    fixed=[]
    horizontal=!!code && turn && flat
    if(floorHeight==null)grid.visible=false
    if(code){
      const group=byCode.get(code)!
      followers=children.map(child=>byCode.get(child)!)
      for(const child of followers)group.attach(child)
      fixed=groups.filter(o=>o!==group && o.parent===scene)
        .map(o=>({code:o.userData.code as string,boxes:parts(o)}))
      locked.copy(group.rotation)
      remember(group)
      pivot.copy(group.position)
      gizmo.showY=!top||turn
      gizmo.setMode(turn?'rotate':'translate')
      gizmo.attach(group)
    }else gizmo.detach()
    mode(!!code && turn && direct)
    select(code)
  }
  function snap(){
    if(gizmo.object && gizmo.getMode()==='rotate')rotate(position(gizmo.object.userData.code))
  }
  gizmo.addEventListener('mouseUp',snap)
  const outline=new T.Box3Helper(new T.Box3(),0x005dff)
  outline.visible=false
  scene.add(outline)
  function select(code:string){
    const group=byCode.get(code)!
    outline.visible=!!group
    if(group)outline.box.setFromObject(group).expandByScalar(.035)
    draw()
  }
  function refresh(){
    wall.visible=withWalls&&camera.position.z>-.98*d
    side.visible=withWalls&&camera.position.x>-.985*w
    draw()
  }
  orbit.addEventListener('change',refresh)
  pan.addEventListener('change',refresh)
  function topView(enabled:boolean){
    controls.enabled=false
    top=enabled
    boundaries.show(showWalls&&!top,showNames)
    controls=top?pan:orbit
    controls.enabled=!free
    gizmo.camera=activeCamera()
    gizmo.showY=!top
    reset()
  }
  function focus(code:string){
    const group=byCode.get(code)!
    if(!group)return
    const bounds=new T.Box3().setFromObject(group)
    const center=bounds.getCenter(new T.Vector3())
    const radius=Math.max(1,bounds.getSize(new T.Vector3()).length())
    controls.target.copy(center)
    if(top){
      plan.position.copy(center).add(new T.Vector3(0,20*fitScale,0))
      plan.zoom=T.MathUtils.clamp(Math.min(plan.right,plan.top)/radius,.2,200)
      plan.updateProjectionMatrix()
    }else camera.position.copy(center).add(new T.Vector3(1,1.5,2).multiplyScalar(radius))
    controls.update()
    refresh()
  }
  function reset(){
    if(top){
      pan.target.set(0,0,0)
      plan.position.set(0,20*fitScale,0)
      plan.zoom=1
      plan.updateProjectionMatrix()
      pan.update()
      refresh()
      return
    }
    controls.target.set(0,.8,0)
    camera.position.set(4.6,5.3,7.1).multiplyScalar(fitScale*Math.max(1,1.16/camera.aspect))
    controls.update()
    refresh()
  }
  let initialized=false
  function resize(){
    if(!host.clientWidth || !host.clientHeight)return
    const aspect=host.clientWidth/host.clientHeight
    const fit=(ratio:number)=>Math.max(1,1.16/ratio)
    if(initialized){
      const scale=fit(aspect)/fit(camera.aspect)
      camera.position.sub(controls.target).multiplyScalar(scale).add(controls.target)
    }
    const half=Math.max(w/aspect,d)*1.1
    plan.top=half
    plan.bottom=-half
    plan.right=half*aspect
    plan.left=-plan.right
    plan.updateProjectionMatrix()
    camera.aspect=aspect
    camera.updateProjectionMatrix()
    renderer.setSize(host.clientWidth,host.clientHeight)
    if(initialized)refresh()
    else {initialized=true;reset()}
  }
  const observer=new ResizeObserver(resize)
  observer.observe(host)
  resize()
  const ray=new T.Raycaster()
  let x=0,y=0
  let shiftAxis:'x'|'y'|null=null
  function releaseShift(e:KeyboardEvent){
    if(e.key==='Shift')shiftAxis=null
  }
  window.addEventListener('keyup',releaseShift)
  canvas.onpointerdown=e=>{
    if(free){
      if(pointer!==-1 || e.button!==0)return
      shiftAxis=null
      pointer=e.pointerId
      canvas.setPointerCapture(pointer)
    }
    x=e.clientX;y=e.clientY
  }
  canvas.onpointermove=e=>{
    if(!free || e.pointerId!==pointer || !gizmo.object)return
    if(horizontal){
      const dx=e.clientX-x
      x=e.clientX
      if(dx)rotate({...position(gizmo.object.userData.code),rotationY:T.MathUtils.radToDeg(accepted.y)+dx*.6})
      return
    }
    if(e.shiftKey){
      const dx=e.clientX-x,dy=e.clientY-y
      if(!shiftAxis){
        if(Math.max(Math.abs(dx),Math.abs(dy))<3 || Math.abs(dx)===Math.abs(dy))return
        shiftAxis=Math.abs(dx)>Math.abs(dy)?'y':'x'
      }
      x=e.clientX;y=e.clientY
      const radiansPerPixel=Math.PI/300
      gizmo.object.rotation.set(accepted.x+(shiftAxis==='x'?dy:0)*radiansPerPixel,
        accepted.y+(shiftAxis==='y'?dx:0)*radiansPerPixel,accepted.z,'YXZ')
      updatePose()
      return
    }
    shiftAxis=null
    const axis=new T.Vector3(e.clientY-y,e.clientX-x,0)
    x=e.clientX;y=e.clientY
    const angle=axis.length()*Math.PI/300
    if(!angle)return
    axis.normalize().applyQuaternion(activeCamera().quaternion)
    gizmo.object.rotateOnWorldAxis(axis,angle)
    updatePose()
  }
  canvas.onlostpointercapture=e=>{
    if(e.pointerId===pointer){pointer=-1;snap()}
  }
  canvas.onpointerup=e=>{
    if(gizmo.object)return
    if(Math.hypot(e.clientX-x,e.clientY-y)>5)return
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height),activeCamera())
    pick(ray.intersectObjects(groups,true)[0]?.object.userData.code??'')
  }
  function translate(axis:'x'|'y'|'z',value:number){
    if(!gizmo.object||gizmo.getMode()!=='translate'||!Number.isFinite(value))return
    gizmo.object.position[axis]=value+(axis==='y'?gizmo.object.userData.offset:0)
    updatePose(axis.toUpperCase())
  }
  function freeSlot(){
    const occupied=groups.map(g=>new T.Box3().setFromObject(g).expandByScalar(.21))
    for(let ring=0;ring<=20;ring++){
      for(let i=-ring;i<=ring;i++)for(let j=-ring;j<=ring;j++){
        if(Math.max(Math.abs(i),Math.abs(j))!==ring)continue
        const x=i*.5,z=j*.5
        if(x>w-.21||z>d-.21||x< -w*.969+.21||z< -d*.96+.21)continue
        if(!occupied.some(b=>b.containsPoint(new T.Vector3(x,.2,z))))return {x,z}
      }
    }
    return {x:0,z:0}
  }
  function sampleFrame(angle:number){
    const distance=9*fitScale
    camera.position.set(distance*Math.sin(angle),6*fitScale,distance*Math.cos(angle))
    camera.lookAt(0,0,0)
    draw()
  }
  return {sampleFrame,showSpaces,translate,topView,focus,freeSlot,model,verifyPose,configureGrid,alignGrid,mode,select,reset,rotate,edit,position,place,dispose(){
    boundaries.dispose()
    objects.dispose()
    grid.geometry.dispose()
    grid.material.dispose()
    window.removeEventListener('keyup',releaseShift)
    gizmo.dispose()
    observer.disconnect()
    orbit.dispose()
    pan.dispose()
    outline.dispose()
    sun.shadow.dispose()
    renderer.dispose()
    canvas.remove()
  }}
}
