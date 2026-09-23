import {groundWearAt,assetGroundVersion} from './asset-ground.js';
import {indexExact} from './index-exact.js';
import {recordWoodland,flushWoodland,woodlandStats} from './woodland-coverage.js';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {getTerrainSeed} from './heightcore.js';
import {ATMO} from './atmosphere.js';

const SIZE=320,RADIUS=1780,MAX_CHUNKS=112;
function geometry(pine){
 const pieces=[];
 function add(g,color,x,y,z,sx=1,sy=1,sz=1){
  g=g.index?g.toNonIndexed():g;g.scale(sx,sy,sz);g.translate(x,y,z);
  const c=new THREE.Color(color),data=new Float32Array(g.attributes.position.count*3);
  for(let i=0;i<data.length;i+=3){data[i]=c.r;data[i+1]=c.g;data[i+2]=c.b;}
  g.setAttribute('color',new THREE.BufferAttribute(data,3));g.deleteAttribute('uv');pieces.push(g);
 }
 add(new THREE.CylinderGeometry(.13,.24,7,5),0x665943,0,3.5,0);
 if(pine){
  const vertices=[],indices=[],radii=[1.7,3.5,2.8,3.1,2.35,2.55,1.85,1.95,1.15,1.25,.55,.08],sides=11;
  for(let row=0;row<radii.length;row++)for(let side=0;side<sides;side++){
   const angle=side/sides*Math.PI*2+Math.sin(row*2.3)*.12;
   const jitter=Math.sin(side*13.71+row*7.93),radius=radii[row]*(1+jitter*.19);
   vertices.push(Math.cos(angle)*radius+Math.sin(row)*.17,2.6+row*.88+jitter*.24,Math.sin(angle)*radius);
   if(row<radii.length-1){const a=row*sides+side,b=row*sides+(side+1)%sides;indices.push(a,a+sides,b,b,a+sides,b+sides);}
  }
  const bottom=vertices.length/3;vertices.push(0,2.5,0);
  const top=vertices.length/3;vertices.push(0,12.4,0);
  for(let side=0;side<sides;side++){indices.push(side,(side+1)%sides,bottom);const a=(radii.length-1)*sides+side,b=(radii.length-1)*sides+(side+1)%sides;indices.push(a,top,b);}
  const crown=new THREE.BufferGeometry();crown.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));crown.setIndex(indices);crown.computeVertexNormals();
  add(crown,0x40583d,0,0,0,1.2,1,1.2);
 }else{
  add(new THREE.IcosahedronGeometry(1,1),0x49643e,-1.4,7.8,.2,3.2,3.0,3.1);
  add(new THREE.IcosahedronGeometry(1,1),0x526c41,1.4,8.7,-.5,3.2,3.2,3.0);
  add(new THREE.IcosahedronGeometry(1,1),0x5c7647,.1,10.1,.6,2.7,2.5,2.8);
 }
 const merged=mergeGeometries(pieces);for(const p of pieces)p.dispose();const indexed=indexExact(merged);merged.dispose();return indexed;
}
export function createForest(scene,renderer){
 const off=new URLSearchParams(location.search).get('trees')==='0';
 const chunks=new Map(),pending=new Set(),queue=[],geometries=[geometry(false),geometry(true)];
 const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
 // Collapse only the distant silhouettes within haze, avoiding alpha sorting or
 // a transparent full-screen forest pass. Roots stay attached to the ground.
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,ATMO);
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    vec3 root=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
    float range=distance(root.xz,cameraPosition.xz);
    transformed*=1.-smoothstep(1320.,1660.,range);`);
 };
 material.customProgramCacheKey=()=> 'clustered-forest-v1';
 const worker=off?null:new Worker(new URL('./forest-worker.js',import.meta.url),{type:'module'});
 let focus=new THREE.Vector3(),loaded=0,failed=0,disposed=false;
 let lastX=NaN,lastZ=NaN,scheduleDirty=true,groundVersion=assetGroundVersion;
 const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3(),color=new THREE.Color();
 if(worker){
  worker.postMessage({type:'seed',seed:getTerrainSeed()});
  worker.onmessage=({data})=>{scheduleDirty=true;pending.delete(data.key);if(data.error){failed++;console.warn('Forest chunk:',data.error);return;}recordWoodland(data.key,data.trees);queue.push(data);};
  worker.onerror=()=>{failed++;pending.clear();};
 }
 function wanted(x,z){return Math.hypot((x+.5)*SIZE-focus.x,(z+.5)*SIZE-focus.z)<RADIUS;}
 function install({key,trees}){
  const [x,z]=key.split(':').map(Number);if(!wanted(x,z)||chunks.has(key))return;
  const originalTrees=trees,kept=[];
  for(let i=0;i<trees.length;i+=7)if(groundWearAt(trees[i],trees[i+2])<.12)for(let j=0;j<7;j++)kept.push(trees[i+j]);
  trees=new Float32Array(kept);
  const group=new THREE.Group();group.userData.originalTrees=originalTrees;group.matrixAutoUpdate=false;group.name='Clustered woodland';group.userData.forestChunk=key;
  for(let species=0;species<2;species++){
   let count=0;for(let i=0;i<trees.length;i+=7)if(trees[i+6]===species)count++;
   if(!count)continue;
   const mesh=new THREE.InstancedMesh(geometries[species],material,count);let n=0;
   for(let i=0;i<trees.length;i+=7){if(trees[i+6]!==species)continue;
    position.fromArray(trees,i);rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,trees[i+4]);
    const s=trees[i+3],t=trees[i+5];scale.set(s*(.92+t*.16),s*(.9+t*.25),s);
    mesh.setMatrixAt(n,matrix.compose(position,rotation,scale));color.setRGB(.83+t*.22,.88+t*.16,.79+t*.2);mesh.setColorAt(n++,color);
   }
   mesh.matrixAutoUpdate=false;mesh.computeBoundingSphere();mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.treeCount=trees.length/7;scene.add(group);chunks.set(key,group);loaded++;
 }
 function remove(group){scene.remove(group);for(const m of group.children)m.dispose();}
 function update(pos){
  if(off||disposed)return;focus.copy(pos);flushWoodland(renderer);
  if(groundVersion!==assetGroundVersion){
   groundVersion=assetGroundVersion;
   for(const [key,group] of chunks){queue.push({key,trees:group.userData.originalTrees});remove(group);}chunks.clear();scheduleDirty=true;
  }
  if(pos.x===lastX&&pos.z===lastZ&&!scheduleDirty&&!queue.length)return;
  lastX=pos.x;lastZ=pos.z;scheduleDirty=false;
  for(const [key,group] of chunks){const [x,z]=key.split(':').map(Number);if(!wanted(x,z)){remove(group);chunks.delete(key);}else for(const mesh of group.children)mesh.castShadow=Math.hypot((x+.5)*SIZE-pos.x,(z+.5)*SIZE-pos.z)<430;}
  // Upload at most one chunk per frame; worker scans never block flight input.
  if(queue.length)install(queue.shift());
  const cx=Math.floor(pos.x/SIZE),cz=Math.floor(pos.z/SIZE),candidates=[];
  for(let x=cx-6;x<=cx+6;x++)for(let z=cz-6;z<=cz+6;z++){
   const key=x+':'+z;if(wanted(x,z)&&!chunks.has(key)&&!pending.has(key)&&!queue.some(c=>c.key===key))candidates.push({x,z,key,d:Math.hypot((x+.5)*SIZE-pos.x,(z+.5)*SIZE-pos.z)});
  }
  candidates.sort((a,b)=>a.d-b.d);
  for(const c of candidates){if(pending.size+queue.length>=3||chunks.size+pending.size+queue.length>=MAX_CHUNKS)break;pending.add(c.key);worker.postMessage(c);}
 }
 function stats(){return {coverage:woodlandStats(),off,chunks:chunks.size,trees:[...chunks.values()].reduce((n,g)=>n+g.userData.treeCount,0),pending:pending.size,queued:queue.length,loaded,failed};}
 function dispose(){disposed=true;worker?.terminate();for(const group of chunks.values())remove(group);chunks.clear();for(const g of geometries)g.dispose();material.dispose();}
 return {update,stats,dispose};
}

