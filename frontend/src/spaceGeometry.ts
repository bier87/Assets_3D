export type Point={x:number,z:number}
export type Space={id:string,code:string,name:string,type:string,layer:'PHYSICAL'|'LOGICAL',
  color:string|null,showWall:boolean,wallHeight:number|null,locked:boolean,modelId:string|null,version:number,points:Point[]}
export const round5=(v:number)=>Number(v.toFixed(5)) + 0
export function snapTo(v:number,step:number){
  return round5(step>0?Math.round(v/step)*step:v)
}
export function center(points:Point[]){
  return {x:points.reduce((s,p)=>s+p.x,0)/points.length,z:points.reduce((s,p)=>s+p.z,0)/points.length}
}
export function translate(points:Point[],dx:number,dz:number){
  return points.map(p=>({x:round5(p.x+dx),z:round5(p.z+dz)}))
}
export function rotation(points:Point[],degrees:number){
  const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a),o=center(points)
  return points.map(p=>({x:round5(o.x+(p.x-o.x)*c-(p.z-o.z)*s),z:round5(o.z+(p.x-o.x)*s+(p.z-o.z)*c)}))
}
export function rectangle(a:Point,b:Point){
  const x=Math.min(a.x,b.x),z=Math.min(a.z,b.z),right=Math.max(a.x,b.x),bottom=Math.max(a.z,b.z)
  return [{x,z},{x:right,z},{x:right,z:bottom},{x,z:bottom}]
}
export function resizeCorner(points:Point[],index:number,p:Point,step:number){
  const fixed=points[(index+2)%4],a=points[0],b=points[1]
  const angle=Math.atan2(b.z-a.z,b.x-a.x),c=Math.cos(angle),s=Math.sin(angle)
  const dx=p.x-fixed.x,dz=p.z-fixed.z
  const sx=(index===0||index===3)?-1:1,sz=index<2?-1:1
  const width=Math.max(.01,snapTo(sx*(dx*c+dz*s),step))
  const depth=Math.max(.01,snapTo(sz*(dz*c-dx*s),step))
  return points.map((_,i)=>{
    const u=((i===0||i===3)?-1:1)===sx?width*sx:0
    const v=(i<2?-1:1)===sz?depth*sz:0
    return {x:round5(fixed.x+u*c-v*s),z:round5(fixed.z+u*s+v*c)}
  })
}
export function dimensions(points:Point[]){
  const length=(i:number)=>Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z)
  return {width:round5(length(1)),depth:round5(length(2))}
}
export function isRectangle(p:Point[]){
  if(p.length!==4)return false
  return p.every((a,i)=>{
    const b=p[(i+1)%4],c=p[(i+2)%4]
    const x=b.x-a.x,z=b.z-a.z,u=c.x-b.x,v=c.z-b.z
    return x*v-z*u>0 && Math.abs(x*u+z*v)<.00003*(Math.hypot(x,z)+Math.hypot(u,v))
  })
}
export function translated(before:Point[],after:Point[]){
  if(before.length!==after.length)return false
  const dx=after[0].x-before[0].x,dz=after[0].z-before[0].z
  return Math.hypot(dx,dz)>.000001 && after.every((p,i)=>
    Math.abs(p.x-before[i].x-dx)<.000001&&Math.abs(p.z-before[i].z-dz)<.000001)
}
// Separating axes for rotated rectangles. Shared edges are valid.
export function intersects(a:Point[],b:Point[]){
  return [a,b].every(points=>points.every((p,i)=>{
    const q=points[(i+1)%points.length],dx=q.x-p.x,dz=q.z-p.z
    const proj=(v:Point)=>v.x*dz-v.z*dx
    const x=a.map(proj),y=b.map(proj)
    return Math.max(...x)>Math.min(...y)+1e-9 && Math.max(...y)>Math.min(...x)+1e-9
  }))
}
export function includesPoint(points:Point[],p:Point){
  let inside=false
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[i],b=points[j]
    const cross=(p.x-a.x)*(b.z-a.z)-(p.z-a.z)*(b.x-a.x)
    if(Math.abs(cross)<1e-9 && (p.x-a.x)*(p.x-b.x)<=0 && (p.z-a.z)*(p.z-b.z)<=0)return true
    if((a.z>p.z)!==(b.z>p.z)&&p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x)inside=!inside
  }
  return inside
}
