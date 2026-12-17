import type {saveLayout} from './saveLayout'
type Items=Parameters<typeof saveLayout>[0]
type Change={codes:string[],before:Items,after:Items}
export type History={undo:Change[],redo:Change[]}
export type Direction=keyof History

export function record(h:History,change:Change,limit=50):History{
  if(JSON.stringify(change.before)===JSON.stringify(change.after))return h
  return {undo:[...h.undo,change].slice(-limit),redo:[]}
}

export async function replay(h:History,direction:Direction,locks:Record<string,boolean>,persist:typeof saveLayout){
  const entry=h[direction].at(-1)
  if(!entry)throw Error('ไม่มีประวัติ')
  const locked=entry.codes.find(code=>locks[code])
  if(locked)throw Error(locked+' ถูกล็อก กรุณาปลดล็อกก่อน')
  const undo=direction==='undo'
  const target=undo?entry.before:entry.after
  await persist(target,undo?entry.after:entry.before)
  const reverse=undo?'redo':'undo'
  const next={...h}
  next[direction]=h[direction].slice(0,-1)
  next[reverse]=[...h[reverse],entry]
  return {next,target,codes:entry.codes}
}
