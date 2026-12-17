import type {Pose} from './floorAssets'
export type Pending={code:string,id:number,original:Pose,position:Pose}
export type Draft=Map<string,Pending>
type Item={id:number,position:Pose}

export function samePose(a:Pose,b:Pose){
  return a.x===b.x&&a.y===b.y&&a.z===b.z&&
    (a.rotationX-b.rotationX)%360===0&&(a.rotationY-b.rotationY)%360===0&&(a.rotationZ-b.rotationZ)%360===0
}

// History may drop old commands. Keep each database baseline independently.
export function stage(current:Draft,codes:string[],before:Item[],after:Item[]):Draft{
  const next=new Map(current)
  codes.forEach((code,i)=>{
    const {id,position}=after[i]
    const original=current.get(code)?.original??before[i].position
    if(samePose(original,position))next.delete(code)
    else next.set(code,{code,id,original,position})
  })
  if(next.size>100)throw Error('บันทึกได้สูงสุด 100 ชิ้นต่อชุด กรุณายกเลิกคำสั่งนี้แล้วบันทึกรายการที่ค้างอยู่ก่อน')
  return next
}

export async function commit(current:Draft,send:(items:Item[],before:Item[])=>Promise<unknown>){
  if(!current.size)return
  const rows=[...current.values()]
  await send(rows.map(({id,position})=>({id,position})),rows.map(({id,original})=>({id,position:original})))
}

type Baseline={version:number,parent:number|null,locked:boolean,id:number,position:Pose}
const fields=['x','y','z','rotationX','rotationY','rotationZ'] as const
const validPose=(p:Pose)=>p&&fields.every(k=>Number.isFinite(p[k]))

export function encodeDraft(rows:Draft,versions:Map<number,number>,parents:Record<string,number|null>){
  return JSON.stringify({time:Date.now(),rows:[...rows.values()].map(row=>({
    ...row,version:versions.get(row.id),parent:parents[row.code]
  }))})
}

export function decodeDraft(raw:string,lookup:(code:string)=>Baseline|undefined){
  const {time,rows}=JSON.parse(raw)
  const result:Draft=new Map()
  if(!Number.isFinite(time)||!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('Draft ไม่สมบูรณ์')
  for(const row of rows){
    const {code,id,position,original,version,parent}=row
    if(typeof code!=='string'||result.has(code)||!validPose(position)||!validPose(original))throw Error('Draft ไม่สมบูรณ์')
    const base=lookup(code)
    if(!base||base.locked||id!==base.id||version!==base.version||parent!==base.parent||!samePose(original,base.position))
      throw Error(code+' ถูกล็อกหรือข้อมูลเปลี่ยนไป')
    result.set(code,{code,id,position,original})
  }
  return {time,rows:result}
}

export function floorBackup(floor:string){
  const key='assets3d.draft.v1.'+floor
  let last:string|null=null
  return {
    read(){return last=localStorage.getItem(key)},
    write(next:string|null){
      if(localStorage.getItem(key)!==last)throw Error('Draft เปลี่ยนจากหน้าต่างอื่น')
      if(next===last)return
      if(next===null)localStorage.removeItem(key)
      else localStorage.setItem(key,next)
      last=next
    }
  }
}

export type RevisionRow={assetId:number,code:string,before:Pose|null,after:Pose|null}
export function compareRevision(rows:RevisionRow[],side:'before'|'after',current:(row:RevisionRow)=>{pose:Pose,locked:boolean}|undefined){
  const changes:Pending[]=[]
  const skipped:string[]=[]
  for(const row of rows){
    const live=current(row),target=row[side]
    if(!target||!live){
      if(target||live)skipped.push(row.code)
      continue
    }
    if(samePose(live.pose,target))continue
    if(live.locked){skipped.push(row.code);continue}
    const {x,y,z,rotationX,rotationY,rotationZ}=target
    changes.push({code:row.code,id:row.assetId,original:live.pose,position:{x,y,z,rotationX,rotationY,rotationZ}})
  }
  return {changes,skipped}
}
