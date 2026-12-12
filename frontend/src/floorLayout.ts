import type {Kind,RoomPose} from './roomPlan'
export type Space={id:string,code:string,name:string,count:number,spaceType?:Kind|null,planLocked?:boolean|null,modelId?:string|null,roomPose?:RoomPose|null}
export function layout(rooms:Space[]){
  let edge=0
  for(const {roomPose:p} of rooms){
    if(p)edge=Math.max(edge,p.positionX+Math.hypot(p.width,p.depth)/2+3.6)
  }
  return rooms.map(room=>{
    const pose=room.roomPose??{positionX:edge,positionY:0,positionZ:0,width:5.2,depth:4,rotationY:0}
    if(!room.roomPose)edge+=6.2
    return {room,pose}
  })
}
