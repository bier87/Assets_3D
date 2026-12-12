import type {Space} from './floorLayout'
export type LocatedAsset={
  assetId:number,assetCode:string,assetName:string,locked:boolean,
  floor:Space,room:Space,category?:string,area?:string
}
export function searchAssets(items:LocatedAsset[],query:string){
  const q=query.trim().normalize().toLowerCase()
  if(!q)return []
  const exact:LocatedAsset[]=[],prefix:LocatedAsset[]=[],other:LocatedAsset[]=[]
  for(const item of items){
    const code=item.assetCode.normalize().toLowerCase()
    const name=item.assetName.normalize().toLowerCase()
    if(code===q||name===q)exact.push(item)
    else if(code.startsWith(q)||name.startsWith(q))prefix.push(item)
    else if(code.includes(q)||name.includes(q))other.push(item)
  }
  return [...exact,...prefix,...other]
}
