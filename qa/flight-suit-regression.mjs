// Run with Node 22.15+ using the game's own copy of Three.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});

const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{
  get:(target,k)=>target[k]??(()=>{})
});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const {makeJumper}=await import('../src/jumper.js');
const {createOccupant}=await import('../src/occupant.js');
const {Glide}=await import('../src/glide.js');
const rig=new THREE.Group(),pilot=makeJumper(rig);
const cloth=pilot.body.getObjectByName('Flight suit fabric');
assert.ok(cloth.isSkinnedMesh);
const geo=cloth.geometry,{skinIndex,skinWeight,position}=geo.attributes;
const p=new THREE.Vector3(),v=new THREE.Vector4();
for(const attr of Object.values(geo.attributes))assert.ok(attr.array.every(Number.isFinite));
for(let i=0;i<position.count;i++){
  v.fromBufferAttribute(skinWeight,i);
  assert.ok(Math.abs(v.x+v.y+v.z+v.w-1)<1e-6);
  assert.ok(v.toArray().every(n=>n>=0));
}
assert.ok(skinIndex.array.every(n=>n<cloth.skeleton.bones.length));
const edges=new Map(),index=geo.index.array;
for(let i=0;i<index.length;i+=3)for(let k=0;k<3;k++){
  const a=index[i+k],b=index[i+(k+1)%3];
  assert.ok(a!==b);
  const key=Math.min(a,b)*position.count+Math.max(a,b);
  if(!edges.has(key))edges.set(key,[]);
  edges.get(key).push(a<b?1:-1);
}
let boundaries=0;
for(const edge of edges.values()){
  if(edge.length===1)boundaries++;
  else assert.ok(edge.length===2&&edge[0]===-edge[1],'overlap or reversed seam');
}
// Collar, two wrist openings, two boot openings, two separate gathered
// glove panels and four rectangular pocket/flap perimeters.
assert.equal(boundaries,32+4*24+4*20+4*44);
function verify(){
  rig.updateMatrixWorld(true);
  cloth.skeleton.update();
  assert.ok(cloth.skeleton.boneMatrices.every(Number.isFinite));
  for(let i=0;i<position.count;i+=5){
    cloth.getVertexPosition(i,p);
    assert.ok(cloth.boundingSphere.containsPoint(p),'skin outside bounds');
  }
  for(const [i,s] of pilot.sides.entries()){
    for(const [j,part] of [s.arm,s.fore,s.thigh,s.shin].entries()){
      part.getWorldPosition(p);pilot.body.worldToLocal(p);
      const joint=cloth.skeleton.bones[2+i*8+j*2];
      assert.ok(p.distanceTo(new THREE.Vector3().setFromMatrixPosition(joint.matrixWorld))<1e-6);
    }
  }
}
rig.position.set(1e4,21000,-2e4);
const g=new Glide();
for(let i=0;i<370;i++){
  if(i===65)g.open();
  g.step(1/60,{x:2,y:i<144?-48:-5,z:-16},i<270?1:-1,i<285?0:1);
  pilot.update(g,0,false,600,null);
  if(i%20===0)verify();
}
pilot.update(g,3,true,0,null);verify();
const scene=new THREE.Scene(),plane={group:new THREE.Group(),cabin:{
  deck:new THREE.Group(),chair:{},instruments:{},hands:[new THREE.Vector3(-.2,.7,-5.3),new THREE.Vector3(.2,.8,-5.4)],update(){}
}};
scene.add(plane.group);
const o=createOccupant(scene,plane,pilot,{isJet:true},{},()=>({h:0}),null);
o.reset();verify();
o.draw(false,40*40,false);
assert.ok(geo.drawRange.count<index.length);
o.depart(rig);
assert.equal(geo.drawRange.count,index.length);
rig.position.set(0,1,0);
o.land(rig,{normalSpeed:40,point:new THREE.Vector3(),normal:new THREE.Vector3(0,1,0)},
  new THREE.Vector3(2,-40,-10),new THREE.Vector3(.2,.8,-1));
for(let i=0;i<360;i++){
  o.update(1/60,new THREE.Vector3());
  if(i%15===0)verify();
}
assert.ok(o.asleep);o.reset();verify();
console.log('Flight suit seams, weights, high altitude, cockpit, distance culling, ragdoll and reset passed');
