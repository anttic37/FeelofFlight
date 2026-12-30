import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
  return next(id,ctx);
}});
const T=await import('three');
const {createDrops}=await import('../src/drops.js');

for(const heavy of [false,true]){
  const camera=new T.PerspectiveCamera(),scene=new T.Scene();
  const plane={isB52:heavy,doors:[{door:new T.Group(),s:1}]};
  const cues=[];
  let water=false;
  const drops=createDrops(scene,plane,{burstAt(){}},{cue:c=>cues.push(c)},
    ()=>({type:water?'water':'grass',h:0}),camera);
  const phys={pos:new T.Vector3(),vel:new T.Vector3(0,0,-100),
    wind:new T.Vector3(1,0,0),quat:new T.Quaternion(),grounded:true};
  const rack=scene.getObjectByName('Bomb stream');
  const advance=(seconds,hz,held=true,abandoned=false)=>{
    for(let i=0;i<Math.round(seconds*hz);i++){
      phys.pos.addScaledVector(phys.vel,1/hz);
      drops.update(1/hz,phys,held,abandoned);
      if(drops.stats().tracking){
        camera.position.copy(phys.pos);
        drops.follow(1/hz);
        assert.ok(camera.position.toArray().every(Number.isFinite));
      }
    }
  };
  drops.tap();advance(1,60);
  assert.equal(drops.stats().released,0);
  phys.grounded=false;phys.pos.y=110;
  advance(.5,60,true,true);
  assert.equal(drops.stats().released,0);
  drops.tap();drops.toggle();advance(1,60,false);
  assert.equal(drops.stats().released,1);
  assert.ok(drops.following);
  advance(2,60,false);
  assert.equal(drops.stats().hits,1);
  assert.ok(cues.includes(heavy?'thunder':'boom'));
  assert.ok(camera.position.y>0);
  advance(10,30,false);
  assert.ok(!drops.following);
  assert.ok(drops.root.children.every(m=>!m.visible));
  const rates=[];
  for(const hz of [20,30,60,144]){
    drops.reset();phys.pos.y=5600;
    advance(5,hz);
    rates.push(drops.stats().air);
    advance(6,hz);
    assert.equal(rack.count,heavy?108:36);
    assert.equal(drops.stats().air,rack.count);
  }
  assert.ok(Math.max(...rates)-Math.min(...rates)<=1);
  assert.ok(Math.min(...rates)>=(heavy?57:23));
  advance(25,30,false);
  assert.equal(drops.stats().hits,heavy?108:36);
  drops.reset();drops.toggle();water=true;
  phys.pos.y=80;
  advance(14,30);
  const {hits,air,released}=drops.stats();
  assert.ok(hits>(heavy?108:36));
  assert.equal(air+hits,released);
  assert.ok(cues.includes('splash'));
  assert.ok(drops.following);
  phys.crashed=true;
  advance(3,30);
  assert.equal(drops.stats().released,released);
  assert.equal(drops.stats().hits,released);
  drops.reset();
  assert.ok(drops.root.children.every(m=>!m.visible));
  assert.equal(drops.stats().air,0);
  assert.equal(plane.doors[0].door.rotation.z,0);
  console.log(heavy?'B-52':'B-17','5s releases',rates,'continuous hits',hits);
}
