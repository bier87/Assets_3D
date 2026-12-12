// One indexed cube reused across the components of a metre-scale desk.
export function sampleGlb(){
  const vertices=new Float32Array([-1,-1,-1,1,-1,-1,1,1,-1,-1,1,-1,-1,-1,1,1,-1,1,1,1,1,-1,1,1])
  const indices=new Uint16Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5])
  const bin=vertices.byteLength+indices.byteLength
  const nodes=[{mesh:0,translation:[0,.72,0],scale:[.7,.03,.35]}]
  for(const x of [-.62,.62])for(const z of [-.27,.27])nodes.push({mesh:1,translation:[x,.345,z],scale:[.03,.345,.03]})
  const json=new TextEncoder().encode(JSON.stringify({
    asset:{version:'2.0'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,
    materials:[[.82,.57,.31,1],[.045,.1,.21,1]].map(baseColorFactor=>({pbrMetallicRoughness:{baseColorFactor,metallicFactor:.1,roughnessFactor:.6}})),
    meshes:[0,1].map(material=>({primitives:[{attributes:{POSITION:0},indices:1,material}]})),
    accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',min:[-1,-1,-1],max:[1,1,1]},
      {bufferView:1,componentType:5123,count:36,type:'SCALAR'}],
    bufferViews:[{buffer:0,byteLength:vertices.byteLength},{buffer:0,byteOffset:vertices.byteLength,byteLength:indices.byteLength}],
    buffers:[{byteLength:bin}]
  }))
  const n=Math.ceil(json.length/4)*4
  const bytes=new Uint8Array(28+n+bin)
  const v=new DataView(bytes.buffer)
  ;[0x46546c67,2,bytes.length,n,0x4e4f534a].forEach((a,i)=>v.setUint32(i*4,a,true))
  bytes.fill(32,20,20+n)
  bytes.set(json,20)
  v.setUint32(20+n,bin,true)
  v.setUint32(24+n,0x004e4942,true)
  bytes.set(new Uint8Array(vertices.buffer),28+n)
  bytes.set(new Uint8Array(indices.buffer),28+n+vertices.byteLength)
  return new File([bytes.buffer],'desk-example.glb',{type:'model/gltf-binary'})
}
