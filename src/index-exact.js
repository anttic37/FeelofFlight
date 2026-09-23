import * as THREE from 'three';

// Weld only bit-identical vertices across every attribute. Triangle order,
// normals, colours and seams are preserved exactly; no geometric simplification.
export function indexExact(geometry){
 const attributes=Object.entries(geometry.attributes),count=geometry.attributes.position.count;
 const words=attributes.map(([,a])=>new Uint32Array(a.array.buffer,a.array.byteOffset,a.array.length));
 const seen=new Map(),retained=[],indices=new Uint32Array(count);
 for(let i=0;i<count;i++){
  let key='';for(let a=0;a<attributes.length;a++)for(let j=0;j<attributes[a][1].itemSize;j++)key+=words[a][i*attributes[a][1].itemSize+j]+',';
  let index=seen.get(key);if(index===undefined){index=retained.length;seen.set(key,index);retained.push(i);}indices[i]=index;
 }
 const result=new THREE.BufferGeometry();
 for(const [name,attribute] of attributes){const a=new attribute.array.constructor(retained.length*attribute.itemSize);
  for(let i=0;i<retained.length;i++)for(let j=0;j<attribute.itemSize;j++)a[i*attribute.itemSize+j]=attribute.array[retained[i]*attribute.itemSize+j];
  result.setAttribute(name,new THREE.BufferAttribute(a,attribute.itemSize,attribute.normalized));
 }
 result.setIndex(new THREE.BufferAttribute(retained.length<65536?new Uint16Array(indices):indices,1));
 return result;
}
