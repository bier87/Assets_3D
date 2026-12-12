export function descendants(root:string, ids:Record<string,number>, parents:Record<string,number|null>){
  const seen=new Set([root])
  const queue=[root]
  for(const code of queue){
    if(!ids[code])continue
    for(const child of Object.keys(ids)){
      if(!seen.has(child) && parents[child]===ids[code]){
        seen.add(child)
        queue.push(child)
      }
    }
  }
  return queue.slice(1)
}
