import {waveArrival} from './blast-wave.js';
import {craterHeight} from './craters.js';
import {isPlant,plantMaterial,plantPatch,updateUnderstory} from './understory.js';
import {foliage,crownDetail} from './foliage.js';
import {treeWash,bendShader,treeGeometry,disposeTreeGeometry} from './tree-wash.js';
import {createStoneBeds,isStone,stoneGeometry,stoneMaterial} from './stone-beds.js';
import {grainSite,groundWearAt,assetGroundVersion,groundChanged} from './asset-ground.js';
import {indexExact} from './index-exact.js';
import {recordWoodland,flushWoodland,woodlandStats,streamWoodland,forestUniforms,forestFadeGLSL} from './woodland-coverage.js';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {getTerrainSeed,heightAt} from './heightcore.js';
import {ATMO} from './atmosphere.js';

const SIZE=320,RADIUS=1780,MAX_CHUNKS=112;
// Adjacent LODs use opposite sides of the same coverage test. Both meshes
// write normal depth, so there is no sorting pass or double-dark blend.
const NEAR=405,FAR=610;
function treeMaterial(fine,clock){
 const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
 const pattern=fine?crownDetail():null;
 if(pattern)mat.addEventListener('dispose',()=>pattern.dispose());
 mat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,ATMO,forestUniforms);
  shader.vertexShader=forestFadeGLSL+'\nvarying vec2 vTreeFade;\n'+shader.vertexShader.replace(
   '#include <begin_vertex>',`#include <begin_vertex>
    vec3 root=instanceMatrix[3].xyz;
    float range=forestRange(root);
    float age=forestReady(root.xz);
    float phase=fract(dot(root.xz,vec2(.1213,.3177)));
    age=smoothstep(.27*phase,.73+.27*phase,age);
    float blend=smoothstep(${NEAR}.0,${FAR}.0,range+(phase-.5)*68.);
    float reach=1.-smoothstep(1020.,1490.,range+phase*66.);
    vTreeFade=vec2(blend,reach*age);
    if(${fine?'blend>=1.':'blend<=0.'} || vTreeFade.y<=0.)transformed=vec3(0.);
    else transformed*=.83+.17*reach;`);
  shader.fragmentShader='varying vec2 vTreeFade;\n'+shader.fragmentShader.replace(
   '#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
    float threshold=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
    if(${fine?'threshold<vTreeFade.x':'threshold>=vTreeFade.x'} || threshold>=vTreeFade.y)discard;`);
  if(pattern){
   bendShader(shader,clock);
   shader.uniforms.uCrownPattern={value:pattern};
   shader.vertexShader='varying vec4 vCrown;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>',`#include <begin_vertex>
     vCrown=vec4(position*.285,
       step(color.r*1.04,color.g)*(1.-smoothstep(110.,305.,forestRange(instanceMatrix[3].xyz))));`);
   shader.fragmentShader='uniform sampler2D uCrownPattern;varying vec4 vCrown;\n'+shader.fragmentShader.replace(
    '#include <color_fragment>',`#include <color_fragment>
     // Cross the projections to avoid long streaks on sloped faces.
     float needles=texture2D(uCrownPattern,vCrown.xz+vCrown.y*vec2(.61,-.77)).r
                  +texture2D(uCrownPattern,vCrown.zx+vCrown.y*vec2(.97,-.66)).r;
     diffuseColor.rgb*=1.+vCrown.w*(.85*needles-1.06);`);
  }
 };
 mat.customProgramCacheKey=()=>fine?'forest-fine-4':'forest-coarse-3';
 return mat;
}
function geometry(species,far=false){
 const pine=species===1,birch=species===2,scots=species===3;
 const pieces=[];
 function add(g,color,x,y,z,sx=1,sy=1,sz=1){
  // Unit crown lobes share radial normals, so indexExact can weld corners
  // across faces. Scale afterwards to keep ellipsoid lighting correct.
  if(g.type==='IcosahedronGeometry')
   g.attributes.normal.copyArray(g.attributes.position.array);
  g=g.index?g.toNonIndexed():g;g.scale(sx,sy,sz);g.translate(x,y,z);
  const c=new THREE.Color(color),data=new Float32Array(g.attributes.position.count*3);
  const pos=g.attributes.position;
  for(let i=0;i<pos.count;i++){
   const h=Math.min(1,pos.getY(i)/12.5);
   const x0=pos.getX(i),z0=pos.getZ(i);
   const variation=Math.sin(x0*3+z0*7+pos.getY(i)*5);
   if(y>5){
    const r=1+variation*.135;
    pos.setXYZ(i,x+(x0-x)*r,pos.getY(i)+variation*.42,z+(z0-z)*r);
   }
   const radial=Math.hypot(x0-x,z0-z);
   const inner=pine && y===0 ? Math.min(1,radial/(4-2.7*h)):1;
   // Upper growth catches more light. Cool the lower interior of the crown.
   const crown=(.49+1.08*h*h+.105*variation)*(.49+.51*inner);
   data[i*3]=c.r*crown*(.84+.42*h);
   data[i*3+1]=c.g*crown;
   data[i*3+2]=c.b*crown*(1.09-.24*h);
  }
  g.setAttribute('color',new THREE.BufferAttribute(data,3));g.deleteAttribute('uv');pieces.push(g);
 }
 add(new THREE.CylinderGeometry(.12,birch?.18:.27,scots?11:8,far?3:5,1,true),
  birch?0xc2bfb0:scots?0x935b39:0x665943,0,scots?4.5:3,0);
 if(!far && !pine && !scots)for(let i=0;i<4;i++){
  const a=i*2.4;
  add(new THREE.CylinderGeometry(.065,.19,3.9,4,1,true).rotateZ(.69).rotateY(a),
   0x665339,-1.19*Math.cos(a),4.52+i*.48,1.19*Math.sin(a));
 }
 if(birch){
  add(new THREE.IcosahedronGeometry(1,0),0x6a8049,0,9.25,0,2.77,4.52,2.57);
  if(!far)for(let i=0;i<6;i++){
   const a=i*2.4,r=1.81-i*.17;
   add(new THREE.IcosahedronGeometry(1,0),i%2?0x688146:0x586f40,Math.cos(a)*r,6.45+i*.99,Math.sin(a)*r,1.52,2.42,1.39);
  }
 }else if(scots){
  add(new THREE.IcosahedronGeometry(1,0),0x44684c,0,far?11.4:10.73,0,far?3.54:2.99,far?2.37:2.03,far?3.23:2.83);
  if(!far)for(let i=0;i<6;i++){
   const a=i*2.4,r=1.99-i*.14;
   add(new THREE.CylinderGeometry(.052,.15,3.3,4,1,true).rotateZ(.73).rotateY(a),
    0x794731,-1.06*Math.cos(a),7.21+i*.53,1.06*Math.sin(a));
   add(new THREE.IcosahedronGeometry(1,0),i%2?0x345744:0x45684b,-Math.cos(a)*r,8.69+i*.54,Math.sin(a)*r,1.68,1.25,1.56);
  }
 }else if(far){
  if(pine){
   // Three staggered branch tiers on the same 28-triangle budget.
   add(new THREE.ConeGeometry(4.06,5.75,5).rotateY(.6),0x374f36,.06,5.69,0);
   add(new THREE.ConeGeometry(3.38,5.36,5).rotateY(1.19),0x40583d,-.14,8,.13);
   add(new THREE.ConeGeometry(2.32,5.23,4).rotateY(.35),0x486541,.08,9.92,-.13);
  }else{
   add(new THREE.IcosahedronGeometry(1,0),0x506c43,0,8.5,0,4.8,4.3,4);
   add(new THREE.IcosahedronGeometry(1,0),0x597346,.7,10,.4,3.3,3,3.1);
  }
 }else if(pine){
  const vertices=[],indices=[],radii=[1.4,3.45,2.1,3.15,1.72,2.75,1.3,2.1,.9,1.38,.49,.08],sides=11;
  for(let row=0;row<radii.length;row++)for(let side=0;side<sides;side++){
   const angle=side/sides*Math.PI*2+Math.sin(row*2.3)*.12;
   const jitter=Math.sin(side*13.71+row*7.93),radius=radii[row]*(1+jitter*.23);
   const droop=row%2 && row<11 ? -.39-.41*jitter : .15*jitter;
   vertices.push(Math.cos(angle)*radius+Math.sin(row)*.17,2.6+row*.88+droop,Math.sin(angle)*radius);
   if(row<radii.length-1){const a=row*sides+side,b=row*sides+(side+1)%sides;indices.push(a,a+sides,b,b,a+sides,b+sides);}
  }
  const bottom=vertices.length/3;vertices.push(0,2.5,0);
  const top=vertices.length/3;vertices.push(0,12.4,0);
  for(let side=0;side<sides;side++){indices.push(side,(side+1)%sides,bottom);const a=(radii.length-1)*sides+side,b=(radii.length-1)*sides+(side+1)%sides;indices.push(a,top,b);}
  const crown=new THREE.BufferGeometry();crown.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));crown.setIndex(indices);crown.computeVertexNormals();
  add(crown,0x40583d,0,0,0,1.2,1,1.2);
  for(let i=0;i<11;i++){
   const a=i*2.4,r=3.12-i*.2;
   const bough=new THREE.ConeGeometry(r*.43,r*1.03,5).rotateZ(.86).rotateY(-a);
   add(bough,i%2?0x405838:0x516a42,Math.cos(a)*r,3.6+i*.63,Math.sin(a)*r);
  }
 }else{
  add(new THREE.IcosahedronGeometry(1,1),0x49643e,-1.4,7.8,.2,3.2,3.0,3.1);
  add(new THREE.IcosahedronGeometry(1,1),0x526c41,1.4,8.7,-.5,3.2,3.2,3.0);
  add(new THREE.IcosahedronGeometry(1,1),0x5c7647,.1,10.1,.6,2.7,2.5,2.8);
  for(let i=0;i<8;i++){
   const a=i*2.4,r=3.1-i*.17;
   add(new THREE.IcosahedronGeometry(1,0),i%2?0x567344:0x48653c,
    Math.cos(a)*r,6.1+i*.7,Math.sin(a)*r,1.75,1.6,1.65);
  }
 }
 const merged=mergeGeometries(pieces);for(const p of pieces)p.dispose();const indexed=indexExact(merged);merged.dispose();return indexed;
}
// One reusable patch per type. Local +Y follows the slope, each patch is
// rooted below the surface and fades by distance in the vertex shader.
function groundPatch(kind){
 if(isPlant(kind))return plantPatch(kind);
 if(isStone(kind))return stoneGeometry(kind);
 const pieces=[];
 function part(g,x,y,z,sx,sy,sz){
  g=g.index?g.toNonIndexed():g;
  g.scale(sx,sy,sz);g.translate(x,y,z);g.deleteAttribute('uv');
  const pos=g.attributes.position,colors=new Float32Array(pos.count*3);
  for(let i=0;i<pos.count;i++){
   const t=Math.max(0,Math.min(1,pos.getY(i)/sy));
   const light=.38+.84*t+.13*Math.cos(x*7+z)+.12*Math.sin(pos.getX(i)*7+pos.getZ(i)*3);
   if(kind===8){
    const mineral=.68+.24*Math.cos(9*pos.getX(i)+7*pos.getZ(i));
    const wet=light*mineral;
    colors.set([wet*.95,wet,wet*.91],3*i);
   }
   else colors.set([light*(.9+.2*t),light,light*.93],3*i);
  }
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));pieces.push(g);
 }
 if(kind===8){
  // Rounded submerged erratic and smaller fragments. Keep the bottom
  // half buried and darken the contact zone without a decal pass.
  for(const [x,z,r] of [[0,0,1],[1.28,.47,.38],[-.67,-.93,.27],[.98,.83,.16]]){
   const g=new THREE.IcosahedronGeometry(1,r===1?1:0);
   const p=g.attributes.position;
   for(let j=0;j<p.count;j++){
    const u=p.getX(j),v=p.getY(j),w=p.getZ(j);
    const wear=1+.088*Math.sin(5*u+2*w+v)+.073*Math.cos(4*w-3*v);
    p.setXYZ(j,u*wear,Math.min(v,.83)*wear+.12*u,w*wear);
   }
   part(g,x,.13*r,z,r*1.16,r*.78,r*.89);
  }
 }
 if(kind===4){
  part(new THREE.CylinderGeometry(.025,.092,1.34,4).rotateX(-1.11),-1.11,.41,-.57,1,1,1);
  part(new THREE.CylinderGeometry(.02,.07,.79,4).rotateZ(.72),-1.86,.45,0,1,1,1);
  // Deadwood sits in the same tangent plane as the surrounding undergrowth.
  part(new THREE.CylinderGeometry(.13,.25,5.4,7).rotateZ(Math.PI/2),0,.15,0,1,1,1);
  part(new THREE.CylinderGeometry(.035,.105,1.15,5).rotateX(.9),.67,.43,.42,1,1,1);
 }
 const merged=mergeGeometries(pieces);
 for(const p of pieces)p.dispose();
 if(kind===8){
  const indexed=indexExact(merged);
  merged.dispose();
  return indexed;
 }
 return merged;
}
export function createForest(scene,renderer){
 const off=new URLSearchParams(location.search).get('trees')==='0';
 const chunks=new Map(),pending=new Set(),queue=[],geometries=[0,1,2,3].map(s=>geometry(s));
 const sway=treeWash();
 const material=treeMaterial(true,sway.clock),light=treeMaterial(false);
 // Fade shadow casters per root, including the first frames after loading.
 const shadow=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
 shadow.onBeforeCompile=shader=>{
  bendShader(shader,sway.clock);
  Object.assign(shader.uniforms,forestUniforms);
  shader.vertexShader=forestFadeGLSL+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   vec3 root=instanceMatrix[3].xyz;
   transformed*=forestReady(root.xz)*(1.-smoothstep(185.,290.,forestRange(root)));`);
 };
 const streaming=off?null:streamWoodland(getTerrainSeed());
 const distant=geometries.map((_,s)=>geometry(s,true));
 const crowns=foliage(sway.clock);
 const patches=[0,1,2,3,4,5,6,7,8,9,10].map(groundPatch);
 const beds=createStoneBeds(renderer),granite=stoneMaterial();
 const palette=[[0x697f38,0xc0ad66],[0x516934,0x94a457],[0x655f54,0x968e78],
   [0x6a6d2d,0xc0a354],[0x554330,0x8c785a],[0x555861,0xabadb1],[0xad9443,0xe9c579],[0x96a657,0x77873d],
   [0x766c54,0xad9d80],[0x50602e,0x99a354],[0x656259,0x948e80]]
   .map(pair=>pair.map(c=>new THREE.Color(c)));
 const crop=k=>k===6||k===7;
 const plants=patches.map((_,k)=>isPlant(k)?plantMaterial(k):null);
 patches.forEach((g,k)=>{
  if(isStone(k))g.setAttribute('bend',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(k===10?-1:0),1));
 });
 const groundMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
 groundMat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,ATMO);
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    transformed*=1.-smoothstep(185.,420.,length((modelViewMatrix*instanceMatrix[3]).xyz));`);
 };
 const worker=off?null:new Worker(new URL('./forest-worker.js',import.meta.url),{type:'module'});
 let focus=new THREE.Vector3(),loaded=0,failed=0,disposed=false;
 let lastX=NaN,lastY=NaN,lastZ=NaN,scheduleDirty=true,groundVersion=assetGroundVersion;
 const tilt=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0),normal=new THREE.Vector3();
 function makeGround(points,mid=false){
  // This is a separate visual group so small plants never get tree colliders.
  const group=new THREE.Group();group.name='Meadow, undergrowth and scree';
  for(let kind=mid?9:0;kind<(mid?patches.length:9);kind++){
   let count=0;
   for(let i=0;i<points.length;i+=9)if(points[i+6]===kind)count++;
   if(!count)continue;
   const stone=isStone(kind);
   const mesh=new THREE.InstancedMesh(patches[kind],stone?granite:plants[kind]??groundMat,count);
   let n=0;
   for(let i=0;i<points.length;i+=9){
    if(points[i+6]!==kind)continue;
    if(kind===6&&!grainSite(points[i],points[i+2]))continue;
    if((mid||stone)&&grainSite(points[i],points[i+2]))continue;
    const wear=groundWearAt(points[i],points[i+2]);
    if(wear>(kind===0||kind===7?.19:.08))continue;
    if(mid||stone){
     const x=points[i],z=points[i+2],r=points[i+3]*1.4;
     if(groundWearAt(x+r,z)>.06||groundWearAt(x-r,z)>.06||
        groundWearAt(x,z+r)>.06||groundWearAt(x,z-r)>.06)continue;
    }
    position.fromArray(points,i);
    const size=points[i+3];
    normal.set(-points[i+7],1,-points[i+8]).normalize();
    tilt.setFromUnitVectors(up,normal);
    rotation.setFromAxisAngle(up,points[i+4]).premultiply(tilt);
    scale.setScalar(size);
    if(stone){
     const v=.5+.5*Math.sin(points[i]*1.87+points[i+2]*.74);
     scale.set(size*(.88+.21*v),size*(.74+.46*v),size*(.69+.21*Math.cos(points[i+4]*3.7)));
    }else if(mid)scale.set(size,size*(.71+.56*points[i+5]),size*(.83+.23*Math.cos(points[i+4])));
    if(kind===8){
     const t=points[i+5];
     scale.set(size*(.82+.37*t),size*(.6+.35*Math.abs(Math.sin(points[i+4]))),size*(1.12-.45*t));
    }
    mesh.setMatrixAt(n,matrix.compose(position,rotation,scale));
    mesh.setColorAt(n++,color.lerpColors(...palette[kind],points[i+5]));
   }
   mesh.count=n;mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;
   mesh.userData.kind=kind;
   if(n)group.add(mesh);else mesh.dispose();
  }
  if(waves.size)clearPits(group);
  scene.add(group);return group;
 }
 // Extra silhouettes share the same matrices, including falling trees.
 // Keep them outside the collision hierarchy and only draw in the overlap.
 // Keep stable source indices for collision and damage. Pack a second,
 // near-only buffer in nested ranges for shadows, leaves and detailed trees.
 function shadowStart(){this.count=this.userData.shadows;}
 function shadowEnd(){this.count=this.userData.detailed;}
 function detailedTrees(group){
  const layer=new THREE.Group();layer.name='Near woodland';
  // Test opaque crowns before shading the terrain behind them.
  layer.renderOrder=-1;
  for(const src of group.children){
   const species=src.userData.species;
   const bend=new THREE.InstancedBufferAttribute(new Float32Array(src.count*3),3).setUsage(THREE.DynamicDrawUsage);
   const mesh=new THREE.InstancedMesh(treeGeometry(geometries[species],bend),material,src.count);
   mesh.instanceColor=src.instanceColor.clone();
   mesh.customDepthMaterial=shadow;
   mesh.onBeforeShadow=shadowStart;mesh.onAfterShadow=shadowEnd;
   mesh.userData={species,band:new Uint8Array(src.count).fill(255),slot:new Int32Array(src.count).fill(-1)};
   src.userData.detailMesh=mesh;
   mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;
   mesh.boundingSphere=src.boundingSphere.clone();mesh.boundingSphere.radius+=7;layer.add(mesh);
  }
  scene.add(layer);return layer;
 }
 // Only compact the visual copy. Keep the collision and damage slots
 // stable even on camera cuts. Invisible trees may still cast into view.
 const view=new THREE.Frustum(),clip=new THREE.Matrix4(),rootSphere=new THREE.Sphere();
 function cull(camera,sun){
  if(off||disposed)return;
  view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  sun.updateMatrixWorld();sun.target.updateMatrixWorld();
  sun.shadow.updateMatrices(sun);
  const lightView=sun.shadow.getFrustum();
  for(const group of chunks.values()){
   const {fine,leaves}=group.userData;
   if(!fine)continue;
   for(let i=0;i<fine.children.length;i++){
    const mesh=fine.children[i];
    if(!mesh.userData.inRange)continue;
    compact(group.children[i],mesh,lightView);
    mesh.visible=mesh.count>0;
    if(leaves)leaves.children[i].count=mesh.userData.leaves;
   }
  }
 }
 function compact(src,mesh,lightView){
  const d=mesh.userData,{band,slot}=d,a=src.instanceMatrix.array;
  let changed=false,shadows=0,leaves=0,count=0;
  for(let i=0,k=12;i<src.count;i++,k+=16){
   const x=a[k]-focus.x,y=a[k+1]-focus.y,z=a[k+2]-focus.z;
   const horizontal=x*x+z*z,total=horizontal+y*y;
   const range=Math.max(horizontal,.84*.84*total);
   let b=3;
   if(range<(FAR+35)**2){
    // Include fallen trunks, wind deformation and leaf cards with a
    // conservative radius about the root, independent of rotation.
    rootSphere.center.fromArray(a,k);
    rootSphere.radius=src.userData.radius;
    if(range<291*291&&lightView.intersectsSphere(rootSphere))b=0;
    else if(view.intersectsSphere(rootSphere))b=total<415*415?1:2;
   }
   if(b!==band[i]){band[i]=b;changed=true;}
   if(b===0)shadows++;
   if(b<2)leaves++;
   if(b<3)count++;
  }
  if(!changed)return;
  d.shadows=shadows;d.leaves=leaves;d.detailed=mesh.count=count;
  mesh.castShadow=shadows>0;
  const next=[0,shadows,leaves],mat=mesh.instanceMatrix.array;
  const c=src.instanceColor.array,out=mesh.instanceColor.array;
  for(let i=0;i<src.count;i++){
   if(band[i]===3){slot[i]=-1;continue;}
   const j=slot[i]=next[band[i]]++;
   for(let k=0;k<16;k++)mat[j*16+k]=a[i*16+k];
   for(let k=0;k<3;k++)out[j*3+k]=c[i*3+k];
  }
  mesh.instanceColor.needsUpdate=mesh.instanceMatrix.needsUpdate=true;
  sway.repack(src,mesh);
 }
 function detail(group,range){
  const data=group.userData;
  const dx=Math.max(0,Math.abs(focus.x-data.cx)-SIZE/2);
  const dz=Math.max(0,Math.abs(focus.z-data.cz)-SIZE/2);
  const dy=Math.max(0,focus.y-data.maxGround,data.minGround-focus.y);
  const gap=Math.hypot(dx,dz,dy);
  // Test actual root bounds per species. Only submit both models where
  // the band intersects a stand, even if a large tile spans both LODs.
  if(!data.fine&&gap*.84<FAR+47&&group.children.length)data.fine=detailedTrees(group);
  if(gap<430&&data.fine&&!data.leaves){data.leaves=crowns.attach(data.fine);scene.add(data.leaves);}
  for(let i=0;i<group.children.length;i++){
   const m=group.children[i],{min,max}=m.userData.roots;
   const x=Math.max(0,min.x-focus.x,focus.x-max.x);
   const y=Math.max(0,min.y-focus.y,focus.y-max.y);
   const z=Math.max(0,min.z-focus.z,focus.z-max.z);
   const horizontal=x*x+z*z;
   const closestSq=Math.max(horizontal,.84*.84*(horizontal+y*y));
   // Margin covers the 34 m phase offset and the scheduling interval.
   const far=closestSq>(FAR+46)**2;
   const fine=data.fine?.children[i];
   if(fine){
    fine.userData.inRange=!far;
    if(far){
     fine.visible=false;
     if(data.leaves)data.leaves.children[i].count=0;
    }
   }
   let both=false;
   if(!far){
    const u=Math.max(max.x-focus.x,focus.x-min.x);
    const v=Math.max(max.y-focus.y,focus.y-min.y);
    const w=Math.max(max.z-focus.z,focus.z-min.z);
    const span=u*u+w*w;
    both=Math.max(span,.84*.84*(span+v*v))>(NEAR-46)**2;
   }
   m.visible=closestSq<1505**2&&(far||both);
  }
  const near=gap<430;
  const addMid=!data.mid&&data.ground.length&&gap<850;
  if(addMid)data.mid=makeGround(data.ground,true);
  if(data.mid){
   data.mid.visible=gap<820;
   for(const m of data.mid.children)m.castShadow=range<340;
  }
  if(data.leaves)data.leaves.visible=near;
  const addNear=!data.cover&&data.ground.length&&near;
  if(addNear)data.cover=makeGround(data.ground);
  if(addMid||addNear)beds.change(group,true);
  if(data.cover){
   data.cover.visible=near;
   // Only solid clumps within the shadow map. Grass fades too early to cast.
   for(const m of data.cover.children){
    const kind=m.userData.kind;
    m.castShadow=kind>0&&kind<6&&range<385;
    // Cull each patch class when even the nearest edge has faded.
    const extra=crop(kind)?248:425;
    m.visible=gap<extra;
   }
  }
 }
 const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3(),color=new THREE.Color();
 // Foliage and trunk share one instance matrix. Track by world position so
 // replacing a chunk cannot resurrect a tree during the flight.
 const fallen=new Map(),falling=new Set(),waves=new Map();
 // Bucket only local trees by arrival time. Streamed chunks can join the
 // same front later without rescanning the entire forest each frame.
 const pendingFalls=new Map(),scans=[];
 let scanned=0,nextFall=0;
 let clock=0,contacts=0;
 // Disturb only the meshes in touched 320 m chunks, including ground
 // patches that stream in later. Save the original Y for flight reset.
 function clearPits(group,hit){
  if(!group)return;
  for(const m of group.children){
   const a=m.instanceMatrix.array;
   for(let i=0,k=12;i<m.count;i++,k+=16){
    const x=a[k],z=a[k+2];
    if(hit&&(Math.abs(x-hit.x)>hit.clear||Math.abs(z-hit.z)>hit.clear))continue;
    if(m.userData.buried?.has(i))continue;
    const h=craterHeight(x,z);
    if(Math.abs(h)<.17)continue;
    (m.userData.buried??=new Map()).set(i,a[k+1]);
    a[k+1]=h>0?a[k+1]+h:a[k+1]+h-36;m.instanceMatrix.needsUpdate=true;
   }
  }
 }
 function restoreCover(group){
  if(group)for(const m of group.children)if(m.userData.buried){
   for(const [i,y] of m.userData.buried)m.instanceMatrix.array[16*i+13]=y;
   m.userData.buried.clear();m.instanceMatrix.needsUpdate=true;
  }
 }
 // A wave is stored once per affected chunk, not once per simulation tick.
 // Replay it against future chunks even if the aircraft was kilometres away.
 function shock(q,radius,seed,large=false){
  if(off)return;
  const w={x:q.x,z:q.z,radius,seed,time:clock,large,clear:large?235:30};
  for(let i=Math.floor((q.x-radius)/SIZE);i<=Math.floor((q.x+radius)/SIZE);i++)
  for(let j=Math.floor((q.z-radius)/SIZE);j<=Math.floor((q.z+radius)/SIZE);j++){
   const key=i+':'+j,group=chunks.get(key);
   let list=waves.get(key);
   if(!list)waves.set(key,list=[]);
   // Only skip waves entirely inside the guaranteed inner fall zone.
   if(!list.some(a=>a.radius*.73>=radius&&(a.x-w.x)**2+(a.z-w.z)**2<=(a.radius*.73-radius)**2)){
    list.push(w);
   }
   if(group){
    if(large){
     const d=group.userData;
     scans.push({group,w,key,d2:(d.cx-q.x)**2+(d.cz-q.z)**2});
    }else{
     sweep(group,w);
     clearPits(group.userData.cover,w);clearPits(group.userData.mid,w);
    }
   }
  }
  if(large)scans.sort((a,b)=>a.d2-b.d2);
 }
 function sweep(group,w){
  const {x,z,radius,seed}=w;
  for(const mesh of group.children){
   const a=mesh.instanceMatrix.array;
   for(let i=0,k=12;i<mesh.count;i++,k+=16){
    const dx=a[k]-x,dz=a[k+2]-z,d2=dx*dx+dz*dz;
    if(d2>=radius*radius)continue;
    const previous=mesh.userData.felled?.get(i);
    if(previous){
     // Overlapping pits can deepen the roots of a tree mid-fall.
     if(previous.wave&&d2<.22*radius*radius){
      previous.sink=craterHeight(a[k],a[k+2]);
      if(!falling.has(previous))poseTree(previous);
     }
     continue;
    }
    const h=Math.sin(a[k]*2.33+a[k+2]*7.21+seed)*4317.1,rand=h-Math.floor(h);
    const d=Math.sqrt(d2)/radius;
    if(d>.73+.27*rand)continue;
    if(w.large){
     const when=w.time+waveArrival(d*radius);
     // A reloaded cell behind the wave needs its final pose immediately,
     // even if the player is paused. No need to enqueue an expired animation.
     if(clock-when>=2){
      const direction=Math.atan2(dx,dz)+.36*(rand-.5);
      topple(mesh,i,Math.sin(direction),Math.cos(direction),clock-when,.27+.41*d+.25*rand,true,1-THREE.MathUtils.smoothstep(d,.14,.56));
      continue;
     }
     const bin=Math.max(nextFall,Math.ceil(when*60));
     if(!pendingFalls.has(bin))pendingFalls.set(bin,[]);
     pendingFalls.get(bin).push({mesh,i,when,dx,dz,d,rand});
     continue;
    }
    const age=clock-w.time-1.1*d*d;
    const direction=Math.atan2(dx,dz)+.42*(rand-.5);
    topple(mesh,i,Math.sin(direction),Math.cos(direction),age,.38+.39*d+.27*rand,true);
   }
  }
 }
 const treeKey=(x,z)=>Math.round(x*100)*10000000+Math.round(z*100);
 function bindTree(tree,mesh,index){
  tree.mesh=mesh;tree.index=index;
  (mesh.userData.felled??=new Map()).set(index,tree);
  if(tree.burn){
   tree.tint=new THREE.Color().fromArray(mesh.instanceColor.array,index*3);
   tintTree(tree,true);
  }
  poseTree(tree);
 }
 function tintTree(t,charred){
  const m=t.mesh,j=m.userData.detailMesh?.userData.slot[t.index];
  color.copy(t.tint);
  if(charred)color.multiplyScalar(1-.89*t.burn);
  m.setColorAt(t.index,color);m.instanceColor.needsUpdate=true;
  if(j>=0){
   m.userData.detailMesh.setColorAt(j,color);
   m.userData.detailMesh.instanceColor.needsUpdate=true;
  }
 }
 function writeTree(t,q){
  t.mesh.setMatrixAt(t.index,matrix.compose(t.root,q,t.scale));
  t.mesh.instanceMatrix.needsUpdate=true;
  const fine=t.mesh.userData.detailMesh,j=fine?.userData.slot[t.index];
  if(j>=0){fine.setMatrixAt(j,matrix);fine.instanceMatrix.needsUpdate=true;}
 }
 function poseTree(t){
  const u=THREE.MathUtils.clamp(t.age/t.duration,0,1);
  const bounce=Math.max(0,t.age-t.duration);
  const angle=t.angle*(.32*u+.68*u*u)-(bounce>0&&bounce<.87?.12*Math.sin(bounce*10)*Math.exp(-bounce*5):0);
  tilt.setFromAxisAngle(t.axis,angle).multiply(t.rotation);
  if(!t.mesh)return;
  if(t.wave){
   // Anchor the root to the final bowl as the tree falls.
   t.root.y=t.originalY+t.sink;
  }
  writeTree(t,tilt);
 }
 function fell(hit,velocity){
  const e=hit.tree;
  if(!e||!e.mesh.parent?.userData.forestChunk||e.mesh.userData.felled?.has(e.index))return false;
  const speed=velocity.length();
  if(speed<7||contacts>=64)return false;
  e.mesh.getMatrixAt(e.index,matrix);
  const root=position.setFromMatrixPosition(matrix);
  const dir=new THREE.Vector3(velocity.x,0,velocity.z);
  if(dir.lengthSq()<1)dir.set(root.x-hit.point.x,0,root.z-hit.point.z);
  if(dir.lengthSq()<.01)dir.set(1,0,0);
  dir.normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP,(Math.random()-.5)*.49);
  contacts++;
  topple(e.mesh,e.index,dir.x,dir.z,0,.49+Math.random()*.36+12/(speed+12),false);
  return true;
 }
 function topple(mesh,index,dx,dz,age,duration,wave,burn=0){
  mesh.getMatrixAt(index,matrix);
  const root=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3();
  matrix.decompose(root,rotation,scale);
  const axis=new THREE.Vector3(dz,0,-dx);
  const reach=scale.y*10;
  const x=root.x+reach*dx,z=root.z+reach*dz;
  const sink=wave?craterHeight(root.x,root.z):0;
  const dy=heightAt(x,z)+craterHeight(x,z)-root.y-sink+1.55*scale.y;
  const angle=THREE.MathUtils.clamp(Math.PI/2-Math.atan2(dy,reach),.78,2.25);
  const tree={root,rotation,scale,axis,angle,age,duration,wave,burn,originalY:root.y,sink};
  fallen.set(treeKey(root.x,root.z),tree);
  if(age<duration+.87)falling.add(tree);
  bindTree(tree,mesh,index);
 }
 function resetDamage(){
  sway.clear();
  for(const t of fallen.values()){
   if(!t.mesh)continue;
   t.root.y=t.originalY;writeTree(t,t.rotation);
   if(t.tint)tintTree(t,false);
   t.mesh.userData.felled.delete(t.index);
  }
  for(const key of waves.keys()){
   const d=chunks.get(key)?.userData;
   restoreCover(d?.cover);restoreCover(d?.mid);
  }
  pendingFalls.clear();scans.length=nextFall=scanned=0;
  falling.clear();fallen.clear();waves.clear();contacts=clock=0;
 }
 function advanceDamage(dt){
  clock+=dt;
  // Nearest chunks first, then consume a bounded number of new poses.
  for(let n=0;n<3&&scanned<scans.length;n++){
   const {group,w,key,d2}=scans[scanned++];
   if(chunks.get(key)!==group)continue;
   sweep(group,w);
   if(d2<470**2){
    clearPits(group.userData.cover,w);clearPits(group.userData.mid,w);
   }
  }
  if(scanned&&scanned===scans.length)scans.length=scanned=0;
  let budget=120;
  const frame=Math.floor(clock*60);
  while(pendingFalls.size&&nextFall<=frame&&budget>0){
   const queue=pendingFalls.get(nextFall);
   while(queue?.length&&budget-->0){
    const {mesh,i,when,dx,dz,d,rand}=queue.pop();
    if(!mesh.parent?.parent||mesh.userData.felled?.has(i))continue;
    const direction=Math.atan2(dx,dz)+.36*(rand-.5);
    topple(mesh,i,Math.sin(direction),Math.cos(direction),clock-when-dt,.27+.41*d+.25*rand,true,1-THREE.MathUtils.smoothstep(d,.14,.56));
   }
   if(!queue?.length)pendingFalls.delete(nextFall++);
  }
  if(!pendingFalls.size)nextFall=frame;
  for(const t of falling){
   t.age+=dt;
   if(t.age<0)continue;
   // Once down, the small spring-back can use a lower sample rate.
   const bounce=t.age-t.duration;
   const rate=bounce<.09?30:14;
   if(!t.wave||t.age<dt||bounce>=.87||Math.floor(t.age*rate)!==Math.floor((t.age-dt)*rate))poseTree(t);
   if(bounce>=.87)falling.delete(t);
  }
 }
 if(worker){
  worker.postMessage({type:'seed',seed:getTerrainSeed()});
  worker.onmessage=({data})=>{scheduleDirty=true;pending.delete(data.key);if(data.error){failed++;console.warn('Forest chunk:',data.error);return;}queue.push(data);};
  worker.onerror=()=>{failed++;pending.clear();};
 }
 function wanted(x,z){return Math.hypot((x+.5)*SIZE-focus.x,(z+.5)*SIZE-focus.z)<RADIUS;}
 function install({key,trees,ground=new Float32Array(0)},replacing=false){
  const [x,z]=key.split(':').map(Number);if(!wanted(x,z)||chunks.has(key))return;
  if(!replacing)streaming.enter(x,z);
  const originalTrees=trees,kept=[];
  for(let i=0;i<trees.length;i+=7)if(groundWearAt(trees[i],trees[i+2])<.12)for(let j=0;j<7;j++)kept.push(trees[i+j]);
  trees=new Float32Array(kept);
  recordWoodland(key,trees);
  const group=new THREE.Group();group.userData.originalTrees=originalTrees;group.matrixAutoUpdate=false;group.name='Clustered woodland';group.userData.forestChunk=key;
  for(let species=0;species<geometries.length;species++){
   let count=0;for(let i=0;i<trees.length;i+=7)if(trees[i+6]===species)count++;
   if(!count)continue;
   const mesh=new THREE.InstancedMesh(geometries[species],material,count);let n=0;
   mesh.userData.species=species;
   mesh.userData.far=true;
   mesh.userData.roots=new THREE.Box3();
   mesh.userData.radius=0;
   for(let i=0;i<trees.length;i+=7){if(trees[i+6]!==species)continue;
    position.fromArray(trees,i);mesh.userData.roots.expandByPoint(position);rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,trees[i+4]);
    const s=trees[i+3],t=trees[i+5];scale.set(s*(.92+t*.16),s*(.9+t*.25),s);
    mesh.setMatrixAt(n,matrix.compose(position,rotation,scale));
    mesh.userData.radius=Math.max(mesh.userData.radius,22*Math.max(scale.x,scale.y,scale.z));
    const broken=fallen.size&&fallen.get(treeKey(position.x,position.z));
    if(broken)bindTree(broken,mesh,n);
    const maturity=Math.max(0,Math.min(1,(s-1.08)*1.8));
    // Share warmth and brightness across a stand. Stable across tile and LOD changes.
    const stand=.5*Math.sin(position.x*.009+position.z*.006)+.5*Math.sin(position.z*.015-position.x*.004);
    const value=(.92+.13*t)*(1-.14*maturity);
    color.setRGB(value*(1.04+.14*stand),value*(1+.07*stand),value*(.91-.04*stand));
    mesh.setColorAt(n++,color);
   }
   mesh.matrixAutoUpdate=false;mesh.computeBoundingSphere();mesh.receiveShadow=true;group.add(mesh);
   mesh.geometry=distant[species];mesh.material=light;
  }
  if(waves.has(key))for(const w of waves.get(key))sweep(group,w);
  group.userData.ground=ground;
  group.userData.cx=(x+.5)*SIZE;group.userData.cz=(z+.5)*SIZE;
  group.userData.minGround=Infinity;
  for(let i=1;i<trees.length;i+=7)group.userData.minGround=Math.min(group.userData.minGround,trees[i]);
  for(let i=1;i<ground.length;i+=9)group.userData.minGround=Math.min(group.userData.minGround,ground[i]);
  group.userData.maxGround=0;
  for(let i=1;i<trees.length;i+=7)group.userData.maxGround=Math.max(group.userData.maxGround,trees[i]+23);
  for(let i=1;i<ground.length;i+=9)group.userData.maxGround=Math.max(group.userData.maxGround,ground[i]);
  detail(group,Math.hypot((x+.5)*SIZE-focus.x,(z+.5)*SIZE-focus.z));
  group.userData.treeCount=trees.length/7;scene.add(group);chunks.set(key,group);loaded++;
 }
 function remove(group,replacing=false){
  beds.change(group,false);
  if(!replacing)streaming.leave(Math.floor(group.userData.cx/SIZE),Math.floor(group.userData.cz/SIZE));
  for(const mesh of group.children)if(mesh.userData.felled){
   for(const t of mesh.userData.felled.values())if(t.mesh===mesh){
    t.mesh=null;
    if(t.wave){falling.delete(t);fallen.delete(treeKey(t.root.x,t.root.z));}
   }
   mesh.userData.felled.clear();
  }
  for(const g of [group,group.userData.cover,group.userData.mid,group.userData.leaves,group.userData.fine])if(g){
   scene.remove(g);
   for(const m of g.children){
    if(g===group.userData.leaves||g===group.userData.fine)disposeTreeGeometry(m,g===group.userData.fine);
    m.dispose();
   }
  }
 }
 function update(pos,time=0,wind){
  crowns.update(time,wind);updateUnderstory(crowns.wind.value);
  if(off||disposed)return;focus.copy(pos);streaming.update(pos);flushWoodland(renderer);
  if(groundVersion!==assetGroundVersion){
   // A late road should never remove the whole resident forest. Swap only
   // affected chunks as their replacement reaches the upload queue.
   for(const [key,group] of chunks)if(groundChanged(key,groundVersion)){
    queue.push({key,trees:group.userData.originalTrees,ground:group.userData.ground,replace:group});
   }
   groundVersion=assetGroundVersion;scheduleDirty=true;
  }
  // Shader weights and stream fades still advance on stationary frames.
  if(Math.abs(pos.x-lastX)<5&&Math.abs(pos.z-lastZ)<5&&Math.abs(pos.y-lastY)<3&&!scheduleDirty&&!queue.length)return;
  lastX=pos.x;lastY=pos.y;lastZ=pos.z;scheduleDirty=false;
  for(const [key,group] of chunks){
   const dx=group.userData.cx-pos.x,dz=group.userData.cz-pos.z,d2=dx*dx+dz*dz;
   if(d2>=RADIUS*RADIUS){remove(group);chunks.delete(key);}
   else detail(group,Math.sqrt(d2));
  }
  // Upload at most one chunk per frame; worker scans never block flight input.
  if(queue.length){
   const next=queue.shift();
   const replacing=next.replace&&chunks.get(next.key)===next.replace;
   if(replacing){remove(next.replace,true);chunks.delete(next.key);}
   if(!next.replace||replacing)install(next,replacing);
  }
  beds.flush(pos);
  if(pending.size+queue.length>=3||chunks.size+pending.size+queue.length>=MAX_CHUNKS)return;
  const cx=Math.floor(pos.x/SIZE),cz=Math.floor(pos.z/SIZE),candidates=[];
  for(let x=cx-6;x<=cx+6;x++)for(let z=cz-6;z<=cz+6;z++){
   const key=x+':'+z;if(wanted(x,z)&&!chunks.has(key)&&!pending.has(key)&&!queue.some(c=>c.key===key))candidates.push({x,z,key,d:Math.hypot((x+.5)*SIZE-pos.x,(z+.5)*SIZE-pos.z)});
  }
  candidates.sort((a,b)=>a.d-b.d);
  for(const c of candidates){if(pending.size+queue.length>=3||chunks.size+pending.size+queue.length>=MAX_CHUNKS)break;pending.add(c.key);worker.postMessage(c);}
 }
 function stats(){return {coverage:woodlandStats(),off,swaying:sway.size,ready:streaming?.ready??false,fading:streaming?.fading??0,chunks:chunks.size,trees:[...chunks.values()].reduce((n,g)=>n+g.userData.treeCount,0),pending:pending.size,queued:queue.length,loaded,failed};}
 function dispose(){disposed=true;sway.clear();worker?.terminate();for(const group of chunks.values())remove(group);chunks.clear();streaming?.dispose();for(const g of [...geometries,...distant,...patches])g.dispose();material.dispose();light.dispose();shadow.dispose();groundMat.dispose();for(const m of plants)m?.dispose();granite.dispose();beds.dispose();crowns.dispose();}
 // A high-altitude start may not stream any trees until the camera tilts
 // down on bailout. Compile both instanced variants with the aircraft.
 function prime(){
  const samples=[];
  if(!off)for(const fine of [false,true]){
   const geo=fine?treeGeometry(geometries[0],new THREE.InstancedBufferAttribute(new Float32Array(3),3)):distant[0];
   const mesh=new THREE.InstancedMesh(geo,fine?material:light,1);
   mesh.setColorAt(0,new THREE.Color());
   mesh.frustumCulled=false;mesh.receiveShadow=true;
   if(fine){mesh.castShadow=true;mesh.customDepthMaterial=shadow;}
   samples.push(mesh);scene.add(mesh);
  }
  return ()=>{for(const mesh of samples){scene.remove(mesh);if(mesh.geometry.attributes.aBend)disposeTreeGeometry(mesh,true);mesh.dispose();}};
 }
 return {prime,update,cull,stats,dispose,fell,shock,resetDamage,advanceDamage,advanceWash:sway.advance,get felled(){return fallen.size;}};
}
