import {defaults,overlap,type Pose} from './floors'
import type {Space} from './floorLayout'

export type Level=Space & {pose?:Pose|null}
export type Storey={floor:Level,rooms:Space[],pose:Pose,estimated:boolean,conflicts:string[]}

export function buildingLayout(floors:Level[],rooms:(Space & {parentId?:string|null})[]):Storey[]{
  const ids=new Set(floors.map(f=>f.id))
  const grouped=new Map<string,Space[]>()
  for(const r of rooms){
    if(!r.parentId||!ids.has(r.parentId))continue
    if(!grouped.has(r.parentId))grouped.set(r.parentId,[])
    grouped.get(r.parentId)!.push(r)
  }
  return floors.map(floor=>{
    const pose=defaults(floors,floor)
    return {floor,rooms:grouped.get(floor.id)??[],pose,estimated:floor.pose?.elevation==null,
      conflicts:overlap(floors,pose,floor.id)}
  }).sort((a,b)=>a.pose.floorNumber-b.pose.floorNumber)
}

// Use the full stack index so hiding a floor never moves the remaining ones.
export function displayHeight(base:number,index:number,gap:number){
  return base+index*gap
}
export function easeGap(start:number,end:number,progress:number){
  const t=Math.max(0,Math.min(1,progress))
  return start+(end-start)*t*t*(3-2*t)
}
