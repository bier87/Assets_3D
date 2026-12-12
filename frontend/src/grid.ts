// Return the nearest valid grid line inside the room, even near a wall.
export function gridCoordinate(value:number, step:number, low:number, high:number){
  if(step>0){
    const first=Math.ceil(low/step-1e-8)
    const last=Math.floor(high/step+1e-8)
    if(first<=last){
      const index=Math.max(first,Math.min(last,Math.round(value/step)))
      return Number((index*step).toFixed(5))
    }
  }
  return Math.max(low,Math.min(high,value))
}
