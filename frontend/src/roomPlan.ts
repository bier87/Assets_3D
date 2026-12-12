import type {Pose} from './floors'
export type RoomPose={positionX:number,positionY:number,positionZ:number,rotationY:number,width:number,depth:number}
export type PlanRoom={id:string,code:string,spaceType?:Kind|null,roomPose?:RoomPose|null}
export function initialRoom():RoomPose{
  return {positionX:0,positionY:0,positionZ:0,rotationY:0,width:5.2,depth:4}
}
export const round=(n:number)=>Math.round(n*1000)/1000
export const snap=(n:number,step:number)=>round(step?Math.round(n/step)*step:n)
export function buildingPoint(p:RoomPose,f?:Pose|null){
  if(f?.elevation==null)return null
  const a=(f.rotationY??0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  return [round((f.positionX??0)+c*p.positionX+s*p.positionZ),
    round(f.elevation+Number(p.positionY)),round((f.positionZ??0)-s*p.positionX+c*p.positionZ)]
}
// Project both rectangles onto each pair of local axes. Touching edges are allowed.
export function overlaps(a:RoomPose,b:RoomPose){
  const angle=(p:RoomPose)=>-p.rotationY*Math.PI/180
  function radius(p:RoomPose,t:number){
    return (Math.abs(Math.cos(angle(p)-t))*p.width+Math.abs(Math.sin(angle(p)-t))*p.depth)/2
  }
  return [angle(a),angle(b)].every(t=>[t,t+Math.PI/2].every(axis=>{
    const gap=Math.abs((b.positionX-a.positionX)*Math.cos(axis)+(b.positionZ-a.positionZ)*Math.sin(axis))
    return gap+1e-7<radius(a,axis)+radius(b,axis)
  }))
}

export const kinds={ROOM:'ห้อง',OPEN_AREA:'พื้นที่ทำงานเปิด',COMMON_AREA:'พื้นที่ส่วนกลาง',STORAGE:'ห้องเก็บของ',CORRIDOR:'ทางเดิน'}
export type Kind=keyof typeof kinds
export function enclosed(type?:Kind|null){
  return !type||type==='ROOM'||type==='STORAGE'
}
export function nextPose(poses:RoomPose[]){
  const p=initialRoom()
  if(poses.length)p.positionX=round(Math.max(...poses.map(a=>{
    const t=a.rotationY*Math.PI/180
    return a.positionX+(Math.abs(Math.cos(t))*a.width+Math.abs(Math.sin(t))*a.depth)/2
  }))+.5+p.width/2)
  return p
}
