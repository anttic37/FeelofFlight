// Run with Node 22.15+ using the game's own copy of Three.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});
const {createCollisionWorld,resolveObstacle}=await import('../src/collision-world.js');
const {createWreckage}=await import('../src/wreckage.js');
const {createGroundFire}=await import('../src/ground-fire.js');
const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const scene=new THREE.Scene(),world=createCollisionWorld(scene);
const chunk=new THREE.Group(),tree=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),1);
Object.assign(chunk.userData,{forestChunk:true,cx:0,cz:0});
tree.userData.species=0;
chunk.add(tree);scene.add(chunk);
world.refresh(1,v());
const from=v(-5,2,0),to=v(5,2,0);
const hit=world.sweep(from,to);
assert.equal(hit.label,'tree trunk');
const body={vel:v(20),pos:to.clone(),quat:new THREE.Quaternion(),angVel:v(),mass:1,inertia:v(1,1,1)};
resolveObstacle(body,hit,from,body.quat.clone());
assert.ok(body.pos.distanceTo(hit.point)<.04,'impact pose must be interpolated at contact');
tree.userData.felled=new Map([[0,{root:v(),rotation:new THREE.Quaternion(),scale:v(1,1,1)}]]);
tree.setMatrixAt(0,new THREE.Matrix4().makeRotationZ(Math.PI/2));
assert.equal(world.sweep(from,to),null);
world.refresh(1,v(1500));
assert.equal(world.stats.objects,0);
world.refresh(1,v());
tree.setMatrixAt(0,new THREE.Matrix4());
tree.userData.felled.clear();
assert.equal(world.sweep(from,to).label,'tree trunk','upright after reset');
const fire=createGroundFire(scene,()=>{});
const contact={point:v(),velocity:v(30,-30),gap:0,type:'water'};
fire.impact(contact,36,false);
assert.equal(fire.stats().marks,0);
contact.type='grass';fire.impact(contact,36,false);
assert.ok(fire.stats().marks&&fire.stats().fires.length);
fire.update(30,{});
assert.equal(fire.stats().fires.length,0);
fire.reset();assert.equal(fire.stats().marks,0);

const ground={type:'grass',h:0};
const debris=createWreckage(scene,()=>ground,()=>0);
const group=new THREE.Group(),panel=new THREE.Mesh(new THREE.BoxGeometry(1.7,.1,.85),tree.material);
group.add(panel);scene.add(group);
const plane={group,breakawayParts:[{object:panel,strength:1,cell:1}]};
const phys={pos:v(0,2),vel:v(10,-5),quat:new THREE.Quaternion(),angVel:v(),crashImpact:null};
for(const type of ['grass','water']){
  ground.type=type;
  assert.ok(debris.breakUp(plane,phys,19,panel));
  assert.ok(debris.count>0);
  for(let i=0;i<600&&debris.active;i++)debris.update(1/60,v(1000));
  assert.ok(!debris.active);
  for(const p of debris.bodies){
    assert.equal(p.pivot.visible,type==='grass');
    assert.ok(Number.isFinite(p.pivot.position.y));
  }
  debris.restore(plane);
  assert.equal(panel.parent,group);
  assert.equal(debris.count,0);
}
console.log('PASS: sweep, tree streaming and reset, ignition, settling, sinking and restoration');
