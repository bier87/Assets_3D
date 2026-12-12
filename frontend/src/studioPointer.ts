import * as T from 'three'

export function studioPointer(canvas:HTMLCanvasElement,scene:T.Scene,camera:()=>T.Camera,groups:T.Group[],draw:()=>void,
  allowed:()=>boolean,select:(codes:string[])=>void,report:(text:string)=>void){
  const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0)
  const host=canvas.parentElement!
  const rectangle=document.createElement('div')
  rectangle.style.cssText='position:absolute;pointer-events:none;border:1px solid #167fff;background:#167fff25'
  const line=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xff7200,depthTest:false,transparent:true}))
  const dots=new T.Points(line.geometry,new T.PointsMaterial({color:0xff7200,size:10,sizeAttenuation:false,depthTest:false,transparent:true}))
  line.renderOrder=1001
  dots.renderOrder=1002
  const ruler=new T.Group()
  ruler.add(line,dots)
  ruler.visible=false
  scene.add(ruler)
  let measuring=false,start:T.Vector3|undefined,down:{x:number,y:number,id:number}|undefined
  function point(x:number,y:number,surface=false){
    const rect=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height),camera())
    if(surface){
      const meshes:T.Mesh[]=[]
      scene.traverseVisible(o=>{if(o instanceof T.Mesh&&!o.userData.editorHelper)meshes.push(o)})
      const hit=ray.intersectObjects(meshes,false)[0]
      if(hit&&hit.point.y>=0)return hit.point
    }
    return ray.ray.intersectPlane(plane,new T.Vector3())
  }
  function measure(on:boolean){
    measuring=on
    start=undefined
    ruler.visible=false
    canvas.style.cursor=on?'crosshair':''
    report(on?'คลิกจุดเริ่มต้นและจุดปลาย':'')
    draw()
  }
  function segment(a:T.Vector3,b:T.Vector3){
    line.geometry.setFromPoints([a,b])
    line.geometry.computeBoundingSphere()
    ruler.visible=true
    draw()
  }
  function press(e:PointerEvent){
    if(e.button!==0||!allowed()||(!measuring&&!(e.shiftKey&&camera() instanceof T.OrthographicCamera)))return
    e.stopImmediatePropagation()
    canvas.setPointerCapture(e.pointerId)
    down={x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  function move(e:PointerEvent){
    if(measuring&&start){
      const p=point(e.clientX,e.clientY,true)
      if(p){segment(start,p);report(start.distanceTo(p).toFixed(3)+' ม.')}
    }
    if(!down||measuring)return
    const r=canvas.getBoundingClientRect()
    host.append(rectangle)
    Object.assign(rectangle.style,{left:Math.min(down.x,e.clientX)-r.left+'px',top:Math.min(down.y,e.clientY)-r.top+'px',
      width:Math.abs(down.x-e.clientX)+'px',height:Math.abs(down.y-e.clientY)+'px'})
  }
  function cancel(){down=undefined;rectangle.remove()}
  function release(e:PointerEvent){
    if(!down||down.id!==e.pointerId)return
    const {x,y}=down
    cancel()
    e.stopImmediatePropagation()
    if(measuring){
      const p=point(e.clientX,e.clientY,true)
      if(!p)return
      segment(start??p,p)
      if(start){
        const length=start.distanceTo(p)
        report(length.toFixed(3)+' ม. · '+(length*100).toFixed(1)+' ซม.')
        start=undefined
      }else{start=p;report('คลิกจุดปลาย')}
      return
    }
    const r=canvas.getBoundingClientRect()
    const visible=groups.filter(g=>g.parent===scene&&g.visible)
    if(Math.hypot(x-e.clientX,y-e.clientY)<5){
      point(x,y)
      const code=ray.intersectObjects(visible,true)[0]?.object.userData.code
      if(code)select([code])
      return
    }
    const codes=visible.filter(g=>{
      const p=g.getWorldPosition(new T.Vector3()).project(camera())
      const px=r.left+(p.x+1)*r.width/2,py=r.top+(1-p.y)*r.height/2
      return Math.abs(p.z)<=1&&(px-x)*(px-e.clientX)<=0&&(py-y)*(py-e.clientY)<=0
    }).map(g=>g.userData.code as string)
    if(codes.length)select(codes)
  }
  const abort=new AbortController()
  const options={capture:true,signal:abort.signal}
  canvas.addEventListener('pointerdown',press,options)
  canvas.addEventListener('pointermove',move,options)
  canvas.addEventListener('pointerup',release,options)
  canvas.addEventListener('pointercancel',cancel,options)
  canvas.addEventListener('dblclick',e=>{if(measuring)e.stopImmediatePropagation()},options)
  return {measure,point,dispose(){
    abort.abort()
    cancel()
    ruler.removeFromParent()
    line.geometry.dispose()
    line.material.dispose()
    dots.material.dispose()
  }}
}
