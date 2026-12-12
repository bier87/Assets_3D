export type Pose={floorNumber:number,elevation:number|null,floorHeight:number|null,positionX:number|null,positionZ:number|null,rotationY:number|null}
type Floor={id:string,code:string,pose?:Pose|null}
export const metres=(n:number)=>Math.round(n*1000)/1000
export function defaults(list:Floor[],row?:Floor){
  const number=row?.pose?.floorNumber??(row?list.indexOf(row)+1:Math.max(0,...list.map((r,i)=>r.pose?.floorNumber??i+1))+1)
  const below=list.filter(r=>r.pose && r.pose.floorNumber<number && r.pose.elevation!=null && r.pose.floorHeight!=null)
    .sort((a,b)=>b.pose!.floorNumber-a.pose!.floorNumber)[0]?.pose
  const height=below?.floorHeight??3.5
  const y=below?below.elevation!+(number-below.floorNumber)*height:(number-1)*height
  return {floorNumber:number,elevation:row?.pose?.elevation??metres(y),floorHeight:row?.pose?.floorHeight??height,
    positionX:row?.pose?.positionX??0,positionZ:row?.pose?.positionZ??0,rotationY:row?.pose?.rotationY??0}
}
export function overlap(list:Floor[],pose:Pose,id?:string){
  const y=pose.elevation,h=pose.floorHeight
  if(typeof y!=='number'||typeof h!=='number'||h<=0)return []
  return list.filter(r=>r.id!==id && r.pose?.elevation!=null && r.pose.floorHeight!=null &&
    r.pose.elevation<metres(y+h) && metres(r.pose.elevation+r.pose.floorHeight)>y).map(r=>r.code)
}
