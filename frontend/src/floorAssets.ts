export type Pose={x:number,y:number,z:number,rotationX:number,rotationY:number,rotationZ:number}
export type Size={width:number,depth:number}
export type Placement={assetId:number,version:number,position:Pose & {floorId:string}}
export type Located={placement:Placement,assetCode:string,assetName:string,modelId?:string|null,
  parentAssetId?:number|null,locked:boolean,spaceId:string|null,zoneIds:string[]}
export type Change={assetId:number,change:{version:number,position?:Placement['position'],remove?:boolean}}
export const floorPath=(floor:string)=>'/api/floors/'+encodeURIComponent(floor)
export function floorError(status:number){
  switch(status){
    case 400:return 'ตรวจสอบพิกัด ขนาดชั้น และจำนวนรายการ (ไม่เกิน 100 ชิ้น)'
    case 409:return 'ข้อมูลเปลี่ยนแปลงหรือมีอุปกรณ์ที่ต้องย้ายด้วยกัน กรุณาโหลดใหม่และตรวจสอบกลุ่ม'
    case 423:return 'มีทรัพย์สินถูกล็อก กรุณาปลดล็อกก่อน'
    default:return 'เชื่อมต่อแปลนชั้นไม่ได้ (HTTP '+status+')'
  }
}
export function unpack(row:Located){
  const {placement,...asset}=row
  const p=placement.position
  return {...asset,assetId:placement.assetId,positionX:p.x,positionY:p.y,positionZ:p.z,
    rotationX:p.rotationX,rotationY:p.rotationY,rotationZ:p.rotationZ}
}
export async function saveChanges(updates:Change[]){
  if(!updates.length||updates.length>100)throw Error('บันทึกได้ครั้งละ 1–100 ชิ้น')
  const response=await fetch('/api/placements/batch',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({updates})})
  if(!response.ok)throw Error(floorError(response.status))
  return await response.json() as Placement[]
}
export async function saveFloor(floorId:string,versions:Map<number,number>,items:{id:number,position:Pose}[]){
  const updates=items.map(({id,position})=>{
    const version=versions.get(id)
    if(version==null)throw Error('ไม่พบรุ่นข้อมูล โปรดโหลดใหม่')
    return {assetId:id,change:{version,position:{...position,floorId}}}
  })
  const saved=await saveChanges(updates)
  for(const row of saved)versions.set(row.assetId,row.version)
}
export function groupChanges(group:Placement[],floorId?:string,x=0,z=0):Change[]{
  return group.map(({assetId,version,position:p})=>{
    if(!floorId)return {assetId,change:{version,remove:true}}
    const dx=p.x-group[0].position.x,dz=p.z-group[0].position.z
    return {assetId,change:{version,position:{...p,floorId,x:+(x+dx).toFixed(5),z:+(z+dz).toFixed(5)}}}
  })
}

export type Relative={assetId:number,assetCode:string,x:number,y:number,z:number,rotationX:number,rotationY:number,rotationZ:number}
export function initialGroup(rows:Relative[],floorId:string,x:number,z:number){
  return groupChanges(rows.map(({assetId,assetCode,...pose})=>({
    assetId,version:-1,position:{...pose,floorId}
  })),floorId,x,z)
}

// Check target floor anchors before adding a group. Mesh collisions are handled during editing.
export async function placeGroup(changes:Change[]){
  const floor=changes[0]?.change.position?.floorId
  if(!floor)throw Error('กรุณาเลือกชั้น')
  const path=floorPath(floor)
  const [sizeResult,assetsResult]=await Promise.all([fetch(path+'/size'),fetch(path+'/assets')])
  if(!sizeResult.ok||!assetsResult.ok)throw Error('โหลดข้อมูลชั้นปลายทางไม่ได้')
  const {width,depth}:Size=await sizeResult.json()
  if(!width||!depth)throw Error('เปิดชั้นปลายทางและกำหนดขนาดก่อนย้าย')
  const existing:Located[]=await assetsResult.json()
  for(const item of changes){
    const p=item.change.position
    if(!p||p.floorId!==floor||Math.abs(p.x)>width/2||Math.abs(p.z)>depth/2)
      throw Error('มีทรัพย์สินอยู่นอกชั้น กรุณาปรับพิกัด X และ Z')
    const other=existing.find(({placement:{position:q}})=>q.x===p.x&&q.y===p.y&&q.z===p.z)
    if(other)throw Error('พิกัดนี้มี '+other.assetCode+' อยู่แล้ว กรุณาเลือกตำแหน่งอื่น')
  }
  return saveChanges(changes)
}
