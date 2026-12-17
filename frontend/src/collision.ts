// Each office part is a unit cube. Its world matrix columns are its three edges.
type Vec = number[]
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a:Vec,b:Vec)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export function part(m:number[],owner?:string){
  const edges=[0,4,8].map(i=>m.slice(i,i+3))
  const extent=[0,1,2].map(i=>(Math.abs(edges[0][i])+Math.abs(edges[1][i])+Math.abs(edges[2][i]))/2)
  return {owner,extent,edges,center:m.slice(12,15),axes:edges.map(e=>e.map(n=>n/Math.hypot(...e)))}
}
type Part=ReturnType<typeof part>
function radius(p:Part,n:Vec){
  return (Math.abs(dot(p.edges[0],n))+Math.abs(dot(p.edges[1],n))+Math.abs(dot(p.edges[2],n)))/2
}
// Swept separating-axis test, from the proposed endpoint back to the last pose.
// A shared face is allowed. Tolerance compensates for rounding saved coordinates.
export function blocked(a:Part,b:Part,back:Vec=[0,0,0]){
  // Reject only when the entire sweep is separated on a world axis.
  for(let i=0;i<3;i++){
    const d=a.center[i]-b.center[i],limit=a.extent[i]+b.extent[i]+1e-8
    if(Math.min(d,d+back[i])>limit || Math.max(d,d+back[i])< -limit)return false
  }
  return preciseCollision(a,b,back)
}
export function preciseCollision(a:Part,b:Part,back:Vec=[0,0,0]){
  const diff=a.center.map((v,i)=>v-b.center[i])
  let start=0,end=1
  function separated(n:Vec){
    const limit=radius(a,n)+radius(b,n)-0.0001
    const d=dot(diff,n), speed=dot(back,n)
    if(Math.abs(speed)<1e-10)return Math.abs(d)>=limit
    const t1=(-limit-d)/speed,t2=(limit-d)/speed
    start=Math.max(start,Math.min(t1,t2))
    end=Math.min(end,Math.max(t1,t2))
    return start>=end
  }
  if(a.axes.some(separated)||b.axes.some(separated))return false
  for(const x of a.axes)for(const y of b.axes){
    const n=cross(x,y),length=Math.hypot(...n)
    if(length>1e-9 && separated(n.map(v=>v/length)))return false
  }
  return true
}

// Only directly mounted assets may overlap. Structure parts have no asset owner.
function mountedPair(a:Part,b:Part,ids:Record<string,number>,parents:Record<string,number|null>){
  const x=a.owner,y=b.owner
  if(!x||!y||x===y||!Object.hasOwn(ids,x)||!Object.hasOwn(ids,y))return false
  return parents[x]===ids[y]||parents[y]===ids[x]
}

export function assetBlocked(a:Part,b:Part,ids:Record<string,number>,parents:Record<string,number|null>,back?:Vec){
  return !mountedPair(a,b,ids,parents)&&blocked(a,b,back)
}
