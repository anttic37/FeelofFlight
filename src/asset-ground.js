import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import {heightAt,runwayInfluence} from './heightcore.js';
import {ATMO} from './atmosphere.js';
const RES=4096,SPAN=16384,CELL=SPAN/RES;
const data=new Uint8Array(RES*RES);
const texture=new THREE.DataTexture(data,RES,RES,THREE.RedFormat);
texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.generateMipmaps=false;texture.needsUpdate=true;
export const assetGroundUniform={value:texture};
export let assetGroundVersion=0;
export const assetGroundStats={pads:0,routes:0,rejected:0,routePoints:[],sites:[],bytes:data.byteLength};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function groundWearAt(x,z){const ix=Math.floor((x+SPAN/2)/CELL),iz=Math.floor((z+SPAN/2)/CELL);return ix<0||iz<0||ix>=RES||iz>=RES?0:data[iz*RES+ix]/255;}
export function groundPad(x,z,rx=15,rz=rx,yaw=0,strength=.68){
 const c=Math.cos(yaw),s=Math.sin(yaw),radius=Math.max(rx,rz)+4;
 for(let iz=Math.max(0,Math.floor((z-radius+SPAN/2)/CELL));iz<=Math.min(RES-1,Math.ceil((z+radius+SPAN/2)/CELL));iz++)
 for(let ix=Math.max(0,Math.floor((x-radius+SPAN/2)/CELL));ix<=Math.min(RES-1,Math.ceil((x+radius+SPAN/2)/CELL));ix++){
  const dx=(ix+.5)*CELL-SPAN/2-x,dz=(iz+.5)*CELL-SPAN/2-z;
  const u=(dx*c-dz*s)/rx,v=(dx*s+dz*c)/rz;
  const edge=Math.hypot(u,v)+Math.sin(dx*.37+dz*.23)*.045;
  const coverage=clamp((1.12-edge)/.24,0,1);
  const index=iz*RES+ix;data[index]=Math.max(data[index],Math.round(255*strength*coverage));
 }
}
export function commitGround(){texture.needsUpdate=true;assetGroundVersion++;}
// Bounded local route search: grade-aware paths, no sea or runway crossings.
export function serviceRoute(a,b){
 const length=Math.hypot(b.x-a.x,b.z-a.z);if(length<1||length>1800){assetGroundStats.rejected++;return null;}
 const step=28,margin=196,ox=Math.min(a.x,b.x)-margin,oz=Math.min(a.z,b.z)-margin;
 const nx=Math.ceil((Math.abs(b.x-a.x)+2*margin)/step)+1,nz=Math.ceil((Math.abs(b.z-a.z)+2*margin)/step)+1;
 const index=p=>clamp(Math.round((p.z-oz)/step),0,nz-1)*nx+clamp(Math.round((p.x-ox)/step),0,nx-1);
 const start=index(a),goal=index(b),cache=new Map();
 function point(i){if(!cache.has(i)){const x=ox+(i%nx)*step,z=oz+Math.floor(i/nx)*step;cache.set(i,{x,z,h:heightAt(x,z),blocked:runwayInfluence(x,z)>.02});}return cache.get(i);}
 function legal(p,q){const len=Math.hypot(q.x-p.x,q.z-p.z);if(Math.abs(q.h-p.h)>len*.34)return false;
  for(let i=0;i<=4;i++){const t=i/4,x=p.x+(q.x-p.x)*t,z=p.z+(q.z-p.z)*t,h=heightAt(x,z);if(h<5||runwayInfluence(x,z)>.02||Math.abs(h-(p.h+(q.h-p.h)*t))>3)return false;}return true;}
 const scores=new Map([[start,0]]),parents=new Map(),open=[start],closed=new Set();let found=false;
 for(let iter=0;open.length&&iter<2600;iter++){
  let best=0,bestScore=Infinity;for(let j=0;j<open.length;j++){const p=point(open[j]),f=scores.get(open[j])+Math.hypot(p.x-b.x,p.z-b.z);if(f<bestScore){bestScore=f;best=j;}}
  const id=open.splice(best,1)[0];if(id===goal){found=true;break;}closed.add(id);const p=point(id),ix=id%nx,iz=Math.floor(id/nx);
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dz||ix+dx<0||ix+dx>=nx||iz+dz<0||iz+dz>=nz)continue;
   const next=id+dz*nx+dx;if(closed.has(next))continue;const q=point(next);if(q.blocked||q.h<5||!legal(p,q))continue;
   const distance=Math.hypot(q.x-p.x,q.z-p.z),cost=scores.get(id)+distance+Math.abs(q.h-p.h)*3;
   if(cost<(scores.get(next)??Infinity)){scores.set(next,cost);parents.set(next,id);if(!open.includes(next))open.push(next);}
  }
 }
 if(!found){assetGroundStats.rejected++;return null;}
 const route=[];let id=goal;while(id!==start){route.push(point(id));id=parents.get(id);}route.push(point(start));route.reverse();
 const aa={...a,h:heightAt(a.x,a.z)},bb={...b,h:heightAt(b.x,b.z)};
 if(!legal(aa,route[0])||!legal(route.at(-1),bb)){assetGroundStats.rejected++;return null;}
 route.unshift(aa);route.push(bb);
 // Soften grid corners only when the revised segments still pass the terrain checks.
 for(let pass=0;pass<2;pass++)for(let i=1;i<route.length-1;i++){
  const p=route[i-1],q=route[i],r=route[i+1],x=q.x*.6+(p.x+r.x)*.2,z=q.z*.6+(p.z+r.z)*.2;
  const candidate={x,z,h:heightAt(x,z)};if(legal(p,candidate)&&legal(candidate,r))route[i]=candidate;
 }
 for(let i=1;i<route.length;i++){const p=route[i-1],q=route[i],steps=Math.ceil(Math.hypot(q.x-p.x,q.z-p.z)/2);for(let j=0;j<=steps;j++){const t=steps?j/steps:0;groundPad(p.x+(q.x-p.x)*t,p.z+(q.z-p.z)*t,4.6,4.6,0,.57);}}
 assetGroundStats.routes++;assetGroundStats.routePoints.push(route);return route;
}
export function assetFooting(group,site,radius,material){
 const n=16,positions=[],indices=[];let top=heightAt(site.x,site.z)+.35;
 for(let i=0;i<n;i++){const a=i/n*Math.PI*2;top=Math.max(top,heightAt(site.x+Math.cos(a)*radius,site.z+Math.sin(a)*radius)+.25);}
 for(let i=0;i<n;i++){const a=i/n*Math.PI*2,x=site.x+Math.cos(a)*radius,z=site.z+Math.sin(a)*radius;positions.push(x,top,z,x,heightAt(x,z)-2.5,z);}
 positions.push(site.x,top,site.z);for(let i=0;i<n;i++){const a=i*2,b=((i+1)%n)*2;indices.push(n*2,b,a,a,b,b+1,a,b+1,a+1);}
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();
 const mesh=new THREE.Mesh(geo,material);mesh.name='Embedded asset footing';mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
 assetGroundStats.pads++;assetGroundStats.sites.push({...site,radius,top});groundPad(site.x,site.z,radius*3.8,radius*3,site.yaw||0);groundPad(site.x,site.z,radius+2,radius+2,0,1);
 return top;
}
export function addSiteDetails(group,sites){
 const cabinetMat=new THREE.MeshStandardMaterial({color:0x686c5b,roughness:.9});
 const rockMat=new THREE.MeshStandardMaterial({color:0x77746a,roughness:1,flatShading:true});
 const bushMat=new THREE.MeshStandardMaterial({color:0x515d37,roughness:1,flatShading:true});
 for(const mat of [cabinetMat,rockMat,bushMat]){mat.onBeforeCompile=s=>{Object.assign(s.uniforms,ATMO);s.vertexShader=s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
 vec3 root=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
 transformed*=1.-smoothstep(700.,1300.,distance(root.xz,cameraPosition.xz));`);};mat.customProgramCacheKey=()=> 'asset-details-v1';}
 const cabinets=[],stones=[],bushes=[];
 for(const [i,p] of sites.entries()){
  const yaw=p.yaw||0,x=p.x+Math.cos(yaw)*9,z=p.z-Math.sin(yaw)*9;
  const h=heightAt(x,z);if(h>5&&runwayInfluence(x,z)<.02){cabinets.push({x,z,y:h+.7,sx:2.6,sy:2.2,sz:1.6,yaw});groundPad(x,z,5,4,yaw);}
  for(let k=0;k<5;k++){const a=k*2.399+i*.71,r=15+(k%3)*2,x=p.x+Math.cos(a)*r,z=p.z+Math.sin(a)*r,h=heightAt(x,z);
   if(h<5||runwayInfluence(x,z)>.02||groundWearAt(x,z)>.45)continue;
   (k%2?bushes:stones).push({x,z,y:h+.15,sx:1.1+(k%3)*.4,sy:k%2?1.25:.7,sz:1.1,yaw:a});
  }
 }
 function batch(items,geometry,material,name){if(!items.length){geometry.dispose();return;}const mesh=new THREE.InstancedMesh(geometry,material,items.length),dummy=new THREE.Object3D();mesh.name=name;for(let i=0;i<items.length;i++){const p=items[i];dummy.position.set(p.x,p.y,p.z);dummy.rotation.y=p.yaw;dummy.scale.set(p.sx,p.sy,p.sz);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);}mesh.computeBoundingSphere();mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);}
 batch(cabinets,new THREE.BoxGeometry(1,1,1),cabinetMat,'Site electrical cabinets');batch(stones,new THREE.IcosahedronGeometry(1,0),rockMat,'Site edge stones');batch(bushes,new THREE.IcosahedronGeometry(1,1),bushMat,'Site edge scrub');
 assetGroundStats.cabinets=cabinets.length;assetGroundStats.stones=stones.length;assetGroundStats.bushes=bushes.length;
 const feet=group.children.filter(o=>o.name==='Embedded asset footing');
 if(feet.length){const merged=mergeGeometries(feet.map(o=>o.geometry));const mesh=new THREE.Mesh(merged,feet[0].material);mesh.name='Embedded asset foundations';mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);for(const foot of feet){group.remove(foot);foot.geometry.dispose();}}
 commitGround();
}
