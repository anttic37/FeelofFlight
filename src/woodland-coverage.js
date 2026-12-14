import * as THREE from 'three';

// Permanent coverage of generated trees, independent of mesh residency. The
// island fits within this world-space atlas. R = litter/understory coverage,
// G = soft crown contact shading. Empty pixels leave the original ground alone.
const RES=2048,SPAN=16384,STEP=SPAN/RES;
const data=new Uint8Array(RES*RES*2),written=new Set();
const texture=new THREE.DataTexture(data,RES,RES,THREE.RGFormat);
texture.minFilter=texture.magFilter=THREE.LinearFilter;
texture.generateMipmaps=false;texture.needsUpdate=true;
export const woodlandUniform={value:texture};
// 32 m cells describe the island before its first flyover. The same small
// residency map gates every 320 m batch and its footprint on the terrain.
const MAP=512,TILES=64;
const remote=new THREE.DataTexture(new Uint8Array(MAP*MAP),MAP,MAP,THREE.RedFormat);
remote.minFilter=remote.magFilter=THREE.LinearFilter;
remote.needsUpdate=true;
const ready=new THREE.DataTexture(new Uint8Array(TILES*TILES),TILES,TILES,THREE.RedFormat);
ready.needsUpdate=true;
export const forestUniforms={
 uForestEye:{value:new THREE.Vector3()},uForestReady:{value:ready},
 uForestMap:{value:remote},uForestMix:{value:0}
};
export function streamWoodland(seed){
 const worker=new Worker(new URL('./forest-worker.js',import.meta.url),{type:'module'});
 let complete=false,previous=performance.now();
 worker.onmessage=({data})=>{
  remote.image.data=data;remote.needsUpdate=true;complete=true;worker.terminate();
 };
 worker.onerror=()=>{console.warn('Distant woodland unavailable');worker.terminate();};
 worker.postMessage({type:'skyline',seed,res:MAP});
 const ages=new Map();
 function write(slot,v){
  if(ready.image.data[slot]===v)return;
  ready.image.data[slot]=v;ready.needsUpdate=true;
 }
 return {
  enter(x,z){
   const slot=(z+TILES/2)*TILES+x+TILES/2;
   ages.set(slot,0);write(slot,0);
  },
  leave(x,z){
   const slot=(z+TILES/2)*TILES+x+TILES/2;
   ages.delete(slot);write(slot,0);
  },
  update(pos){
   forestUniforms.uForestEye.value.copy(pos);
   const now=performance.now(),dt=Math.min(.09,(now-previous)*.001);previous=now;
   if(complete)forestUniforms.uForestMix.value=Math.min(1,forestUniforms.uForestMix.value+dt/1.1);
   for(const [slot,age] of ages){
    const t=Math.min(1,age+dt/.82);
    write(slot,Math.round(255*t*t*(3-2*t)));
    if(t===1)ages.delete(slot);else ages.set(slot,t);
   }
  },
  get fading(){return ages.size;},
  get ready(){return complete;},
  dispose(){worker.terminate();ages.clear();ready.image.data.fill(0);ready.needsUpdate=true;forestUniforms.uForestMix.value=0;}
 };
}
export const forestFadeGLSL=`
 uniform vec3 uForestEye;
 uniform sampler2D uForestReady;
 float forestReady(vec2 p){
   return textureLod(uForestReady,(floor(p/320.)+32.5)/64.,0.).r;
 }
 float forestRange(vec3 p){
   vec3 delta=p-uForestEye;
   return max(length(delta.xz),length(delta)*.84);
 }
`;
let dirty=false,lastUpload=-Infinity,uploads=0,treesRecorded=0;
let minX=RES,minZ=RES,maxX=-1,maxZ=-1,uploadedBytes=0,initialized=false;
const patch=new THREE.DataTexture(null,1,1,THREE.RGFormat),offset=new THREE.Vector2();
export function recordWoodland(key,trees){
 if(written.has(key))return;
 written.add(key);treesRecorded+=trees.length/7;
 for(let t=0;t<trees.length;t+=7){
  const x=trees[t],z=trees[t+2],size=trees[t+3];
  const radius=Math.max(10,13*size),contact=6.6*size;
  const loX=Math.max(0,Math.floor((x-radius+SPAN/2)/STEP)),hiX=Math.min(RES-1,Math.floor((x+radius+SPAN/2)/STEP));
  const loZ=Math.max(0,Math.floor((z-radius+SPAN/2)/STEP)),hiZ=Math.min(RES-1,Math.floor((z+radius+SPAN/2)/STEP));
  minX=Math.min(minX,loX);maxX=Math.max(maxX,hiX);minZ=Math.min(minZ,loZ);maxZ=Math.max(maxZ,hiZ);
  for(let iz=loZ;iz<=hiZ;iz++)for(let ix=loX;ix<=hiX;ix++){
   const distance=Math.hypot((ix+.5)*STEP-SPAN/2-x,(iz+.5)*STEP-SPAN/2-z);
   const floor=Math.max(0,1-distance/radius),shade=Math.exp(-distance*distance/(contact*contact));
   const i=(iz*RES+ix)*2;
   data[i]=Math.min(255,data[i]+Math.round(floor*150));
   data[i+1]=Math.max(data[i+1],Math.round(shade*255));
  }
 }
 if(trees.length)dirty=true;
}
export function flushWoodland(renderer,now=performance.now()){
 if(!dirty||now-lastUpload<50)return;
 if(renderer&&maxX>=minX&&maxZ>=minZ){
  // Public r164 subtexture API: keep the exact atlas bytes, transfer only the
  // changed rectangle. The first initialization still uploads the full atlas.
  if(!initialized){renderer.initTexture(texture);initialized=true;uploadedBytes+=data.byteLength;}
  const width=maxX-minX+1,height=maxZ-minZ+1,region=new Uint8Array(width*height*2);
  for(let row=0;row<height;row++){
   const start=((minZ+row)*RES+minX)*2;region.set(data.subarray(start,start+width*2),row*width*2);
  }
  patch.image={data:region,width,height};offset.set(minX,minZ);
  renderer.copyTextureToTexture(offset,patch,texture);uploadedBytes+=region.byteLength;
 }else{texture.needsUpdate=true;uploadedBytes+=data.byteLength;}
 minX=minZ=RES;maxX=maxZ=-1;dirty=false;lastUpload=now;uploads++;
}
// Readback-free QA of persistent coverage. Coordinates match texture centres.
export function woodlandAt(x,z){
 const ix=Math.floor((x+SPAN/2)/STEP),iz=Math.floor((z+SPAN/2)/STEP);
 if(ix<0||iz<0||ix>=RES||iz>=RES)return [0,0];
 const i=(iz*RES+ix)*2;return[data[i]/255,data[i+1]/255];
}
export function woodlandStats(){return{chunks:written.size,trees:treesRecorded,uploads,bytes:data.byteLength,uploadedBytes};}
