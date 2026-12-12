type Pose={x:number,y:number,z:number,rotationX:number,rotationY:number,rotationZ:number}
type Item={id:number,position:Pose}
async function put(path:string,data:unknown){
  return fetch('/api/assets/'+path,{
    method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  })
}
async function single(item:Item){
  const res=await put(item.id+'/position',item.position)
  if(res.status===423)throw Error('มีทรัพย์สินถูกล็อก กรุณาโหลดหน้าใหม่')
  if(!res.ok)throw Error('HTTP '+res.status+' · ID '+item.id)
}
export async function saveLayout(items:Item[],before:Item[]){
  if(items.length===1)return single(items[0])
  // Two path segments avoid the legacy /{id} handler parsing "positions" as a number.
  const res=await put('layout/positions',{updates:items})
  if(res.ok)return
  if(res.status===423)throw Error('มีทรัพย์สินในกลุ่มถูกล็อก กรุณาโหลดหน้าใหม่')
  if(res.status!==404)throw Error('HTTP '+res.status+' · กลุ่มอุปกรณ์')
  // Only use the compatibility path if the group route is missing.
  const restored:Item[]=[]
  try{
    for(const [i,item] of items.entries()){
      await single(item)
      restored.unshift(before[i])
    }
  }catch(error){
    const results=await Promise.allSettled(restored.map(single))
    if(results.some(r=>r.status==='rejected') || error instanceof TypeError)
      throw Error('สถานะไม่แน่นอน โปรดโหลดหน้าใหม่เพื่อตรวจข้อมูลทั้งกลุ่ม')
    throw error
  }
  return 'legacy'
}
