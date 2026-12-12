// Fit all box corners within the central 40% of both viewport dimensions.
export function normalDistance(corners:number[][],verticalFov:number,aspect:number){
  const slope=Math.tan(verticalFov/2)*.4
  return Math.max(1.5,...corners.map(([x,y,z])=>z+Math.max(Math.abs(x)/aspect,Math.abs(y))/slope))
}
