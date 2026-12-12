import * as T from 'three'
import {center,type Space} from './spaceGeometry'

export function spaceScene(scene:T.Scene,rows:Space[],width:number,depth:number){
  const layer=new T.Group(),walls=new T.Group(),labels=new T.Group()
  layer.add(walls,labels)
  scene.add(layer)
  const labelWidth=Math.max(.8,Math.min(4,Math.max(width,depth)*.14))
  const geometries=new Set<T.BufferGeometry>()
  const materials=new Set<T.Material>()
  const textures:T.Texture[]=[]
  for(const row of rows){
    if(row.points.length<3)continue
    const color=row.color||'#2466cf',logical=row.layer==='LOGICAL'
    const shape=new T.Shape(row.points.map(p=>new T.Vector2(p.x,-p.z)))
    const geometry=new T.ShapeGeometry(shape)
    geometry.rotateX(-Math.PI/2)
    const fill=new T.MeshBasicMaterial({color,transparent:true,opacity:logical ? .14:.24,depthWrite:false,side:T.DoubleSide})
    const area=new T.Mesh(geometry,fill)
    area.position.y=logical ? .009:.006
    area.renderOrder=logical?2:1
    layer.add(area)
    geometries.add(geometry)
    materials.add(fill)
    const line=new T.BufferGeometry().setFromPoints([...row.points,row.points[0]].map(p=>new T.Vector3(p.x,.014,p.z)))
    const stroke=logical?new T.LineDashedMaterial({color,dashSize:.2,gapSize:.1}):new T.LineBasicMaterial({color})
    const edge=new T.Line(line,stroke)
    edge.computeLineDistances()
    layer.add(edge)
    geometries.add(line)
    materials.add(stroke)
    if(row.showWall&&!logical){
      const height=row.wallHeight??2.5
      const paint=new T.MeshStandardMaterial({color,transparent:true,opacity:.32,depthWrite:false,roughness:.8})
      materials.add(paint)
      row.points.forEach((p,i)=>{
        const q=row.points[(i+1)%row.points.length],dx=q.x-p.x,dz=q.z-p.z
        const box=new T.BoxGeometry(Math.hypot(dx,dz),height,.065)
        geometries.add(box)
        const wall=new T.Mesh(box,paint)
        wall.position.set((p.x+q.x)/2,height/2,(p.z+q.z)/2)
        wall.rotation.y=-Math.atan2(dz,dx)
        wall.renderOrder=3
        walls.add(wall)
      })
    }
    const canvas=document.createElement('canvas')
    canvas.width=512;canvas.height=104
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='rgba(255,255,255,.94)'
    ctx.fillRect(0,0,512,104)
    ctx.fillStyle=color
    ctx.fillRect(0,0,12,104)
    ctx.font='600 41px system-ui'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillStyle='#142c48'
    ctx.fillText(row.code+' · '+row.name,260,52,468)
    const map=new T.CanvasTexture(canvas)
    map.colorSpace=T.SRGBColorSpace
    textures.push(map)
    const text=new T.SpriteMaterial({map,depthTest:false,depthWrite:false})
    materials.add(text)
    const sprite=new T.Sprite(text)
    const c=center(row.points)
    sprite.scale.set(labelWidth,labelWidth*104/512,1)
    sprite.position.set(c.x,logical ? .06:.12,c.z)
    sprite.renderOrder=5
    labels.add(sprite)
  }
  return {
    fitLabels(camera:T.PerspectiveCamera|T.OrthographicCamera,height:number){
      if(!labels.visible||!height)return
      camera.updateMatrixWorld()
      const point=new T.Vector3()
      for(const sprite of labels.children){
        const depth=-point.copy(sprite.position).applyMatrix4(camera.matrixWorldInverse).z
        const units=camera instanceof T.PerspectiveCamera?2*depth*Math.tan(T.MathUtils.degToRad(camera.fov/2)):(camera.top-camera.bottom)/camera.zoom
        const size=Math.max(0,Math.min(labelWidth,units*136/height))
        sprite.scale.set(size,size*104/512,1)
      }
    },
    regions(visible:boolean){
      for(const item of layer.children)if(item!==walls&&item!==labels)item.visible=visible
    },
    show(showWalls:boolean,showNames:boolean){
      walls.visible=showWalls
      labels.visible=showNames
    },
    dispose(){
      scene.remove(layer)
      textures.forEach(t=>t.dispose())
      geometries.forEach(g=>g.dispose())
      materials.forEach(m=>m.dispose())
    }
  }
}
