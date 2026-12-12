export type Block={center:number[],extent:number[]}
export function snapEdges(min:number[],max:number[],blocks:Block[],axes:string,range=.12){
  const delta=[0,0,0]
  for(const axis of [0,2]){
    if(!axes.includes(axis===0?'X':'Z'))continue
    const cross=2-axis
    let best=range
    for(const {center,extent} of blocks){
      if(center[cross]+extent[cross]<min[cross]-.5||center[cross]-extent[cross]>max[cross]+.5||
        center[1]+extent[1]<min[1]-.01||center[1]-extent[1]>max[1]+.01)continue
      const lo=center[axis]-extent[axis],hi=center[axis]+extent[axis]
      for(const diff of [lo-max[axis],hi-min[axis],lo-min[axis],hi-max[axis],center[axis]-(min[axis]+max[axis])/2]){
        if(Math.abs(diff)<best){best=Math.abs(diff);delta[axis]=diff}
      }
    }
  }
  return delta
}
export function arrange(values:number[],spread:boolean){
  if(!spread)return values.map(()=>values[0])
  const sorted=values.map((value,i)=>({value,i})).sort((a,b)=>a.value-b.value)
  const result=values.slice()
  if(values.length<3)return result
  const step=(sorted[sorted.length-1].value-sorted[0].value)/(values.length-1)
  sorted.forEach(({i},j)=>result[i]=+(sorted[0].value+j*step).toFixed(5))
  return result
}
export function quantize(angle:number,step:number){
  return step>0?Math.round(angle/step)*step:angle
}
