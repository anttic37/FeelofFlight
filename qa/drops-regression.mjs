import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
  return next(id,ctx);
}});
const T=await import('three');
const {createDrops}=await import('../src/drops.js');
const {initCraters,clearCraters,excavate,craterHeight}=await import('../src/craters.js');
const {createDamage}=await import('../src/blast-damage.js');
const {createCollisionWorld}=await import('../src/collision-world.js');
const {createBlastWave,waveArrival,waveRadius}=await import('../src/blast-wave.js');
const {waterFX}=await import('../src/water-disturbance.js');
for(const hz of [20,30,60,144]){
  for(const [x,y,escape,grounded] of [[0,0],[0,200],[400,200],[-400,200],[0,1100],[0,865,true],[0,100,false,true]]){
    const plane={pos:new T.Vector3(x,y,0),quat:new T.Quaternion(),grounded,
      angVel:new T.Vector3(),vel:new T.Vector3()};
    const wave=createBlastWave(),center=new T.Vector3();
    wave.start(center);center.y=9000;
    let hits=0;
    for(let i=0;i<hz*7;i++){
      if(escape)plane.pos.z-=210/hz;
      if(wave.advance(1/hz,plane)>0)hits++;
    }
    const hit=!grounded&&!escape&&y<980;
    assert.equal(hits,hit?1:0);
    assert.ok(plane.vel.toArray().every(Number.isFinite));
    assert.equal(plane.vel.y>0,hit);
    assert.equal(Boolean(plane.pendingAirDamage),hit&&Math.hypot(x,y)<300);
    if(x)assert.equal(Math.sign(plane.angVel.z),-Math.sign(x));
    wave.reset();assert.equal(wave.kick,0);
    assert.equal(wave.advance(1,plane),0);
  }
}
initCraters();
// A hit spanning four address pages must make a continuous depression.
for(const x of [-128,0,128]){
  excavate(x,0,14,1.3);
  assert.ok(craterHeight(x,0)<-2);
  assert.ok(Math.abs(craterHeight(x-.01,0)-craterHeight(x+.01,0))<.03);
  assert.equal(craterHeight(x,45),0);
  // The broken lip is intentionally uneven. Probe around the bowl.
  assert.ok(Array.from({length:32},(_,j)=>craterHeight(x+12*Math.sin(j),12*Math.cos(j))).some(h=>h>.1));
  const before=craterHeight(x,0);
  excavate(x+12,0,12,4.2);
  assert.equal(craterHeight(x,0),before);
}
clearCraters();
assert.equal(craterHeight(0,0),0);
{
  const {excavateBowl}=await import('../src/craters.js');
  excavateBowl(0,0,1.2);
  assert.equal(craterHeight(0,0),-38);
  assert.ok(craterHeight(150,0)>7);
  assert.equal(craterHeight(250,0),0);
  clearCraters();
  const scene=new T.Scene(),root=new T.Group();
  scene.add(root);
  const lots=new T.InstancedMesh(new T.BoxGeometry(15,9,10),new T.MeshStandardMaterial(),3);
  lots.userData.fracture=[15,10];lots.userData.collisionObstacle=true;
  const m=new T.Matrix4(),xs=[130,590,990];
  xs.forEach((x,i)=>lots.setMatrixAt(i,m.makeTranslation(x,0,0)));
  const before=lots.instanceMatrix.array.slice();
  scene.add(lots);
  const damage=createDamage(scene,root,()=>({h:0}));
  const world=createCollisionWorld(scene);
  const blocked=x=>!!world.sweep(new T.Vector3(x,0,-12),new T.Vector3(x,0,12));
  world.refresh();
  damage.start(new T.Vector3(),42);
  for(const x of xs.slice(0,2)){
    const t=waveArrival(x);
    assert.ok(Math.abs(waveRadius(t)-x)<1e-6);
    damage.update(t-.01);assert.ok(blocked(x));
    damage.update(t+.01);assert.ok(!blocked(x));
  }
  assert.ok(blocked(990));
  const town=new T.Group();town.name='Villages and farmsteads';
  const barn=new T.Mesh(lots.geometry,lots.material);
  barn.position.set(260,0,0);barn.userData.fracture=[15,10];
  town.add(barn);scene.add(town);
  damage.update(5);damage.update(6);
  assert.equal(damage.total,3);assert.equal(barn.visible,false);
  const rubble=root.getObjectByName('Fractured masonry');
  assert.ok(rubble.count>0&&rubble.instanceMatrix.array.every(Number.isFinite));
  const late=createCollisionWorld(scene);late.refresh();
  damage.reset();
  assert.ok(blocked(130)&&blocked(590)&&barn.visible);
  assert.ok(late.sweep(new T.Vector3(130,0,-12),new T.Vector3(130,0,12)));
  assert.deepEqual(lots.instanceMatrix.array,before);
  assert.equal(rubble.count,0);
}

for(const heavy of [false,true]){
  const camera=new T.PerspectiveCamera(),scene=new T.Scene();
  const plane={isB52:heavy,doors:[{door:new T.Group(),s:1}]};
  const cues=[],shocks=[];
  let water=false;
  const drops=createDrops(scene,plane,{burstAt(){}},{cue:c=>cues.push(c)},
    ()=>({type:water?'water':'grass',h:0}),camera,
    {shock(p,r,seed){shocks.push({x:p.x,z:p.z,r,seed});}});
  const phys={pos:new T.Vector3(),vel:new T.Vector3(0,0,-100),
    wind:new T.Vector3(1,0,0),quat:new T.Quaternion(),grounded:true};
  const rack=scene.getObjectByName('Bomb stream');
  const close=scene.getObjectByName('Close payload');
  assert.ok(close.geometry.index.count>rack.geometry.index.count);
  assert.ok(rack.geometry.index.count/3<192);
  const advance=(seconds,hz,held=true,abandoned=false)=>{
    for(let i=0;i<Math.round(seconds*hz);i++){
      phys.pos.addScaledVector(phys.vel,1/hz);
      drops.update(1/hz,phys,held,abandoned);
      if(drops.stats().tracking||drops.following){
        camera.position.copy(phys.pos);
        drops.follow(1/hz);
        assert.ok(camera.position.toArray().every(Number.isFinite));
      }
    }
  };
  // Frames close to the camera use the shaped tail and rack fittings.
  phys.grounded=false;phys.pos.y=250;camera.position.copy(phys.pos);
  drops.tap();advance(.15,60,false);
  assert.equal(drops.stats().released,1);
  assert.equal(close.count,heavy?8:2);
  assert.equal(rack.count,0);
  assert.ok(plane.doors[0].door.rotation.z>1);
  const position=new T.Vector3(),matrix=new T.Matrix4();
  for(let i=0;i<close.count;i++){
    close.getMatrixAt(i,matrix);
    position.setFromMatrixPosition(matrix).sub(phys.pos);
    assert.ok(Math.abs(position.x)<(heavy?.8:.64));
    assert.ok(position.y<0&&position.y>-2.5);
    assert.ok(Math.abs(position.z+.7)<(heavy?3.5:1));
  }
  advance(1.5,60,false);
  assert.equal(close.count,0);
  assert.equal(rack.count,1);
  drops.reset();phys.grounded=true;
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
  const last=shocks.at(-1);
  assert.ok(craterHeight(last.x,last.z)<-.25);
  assert.ok(cues.includes(heavy?'thunder':'boom'));
  assert.ok(camera.position.y>0);
  advance(10,30,false);
  assert.ok(!drops.following);
  assert.ok(drops.root.children.every(m=>!m.visible));
  const rates=[];
  for(const hz of [20,30,60,144]){
    drops.reset();phys.pos.y=5600;
    assert.equal(craterHeight(last.x,last.z),0);
    shocks.length=0;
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
  assert.equal(shocks.length,drops.stats().hits);
  assert.ok(new Set(shocks.map(h=>h.seed)).size>5);
  assert.ok(new Set(shocks.map(h=>h.r)).size>5);
  drops.reset();drops.toggle();water=true;
  shocks.length=0;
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
  assert.equal(shocks.length,0);
  drops.reset();
  assert.ok(drops.root.children.every(m=>!m.visible));
  assert.equal(drops.stats().air,0);
  assert.equal(plane.doors[0].door.rotation.z,0);
  phys.crashed=false;water=false;
  assert.equal(drops.special(),heavy);
  if(heavy){
    assert.equal(drops.special(),false);
    advance(.6,60,false);
    assert.ok(drops.following);
    assert.equal(drops.stats().released,1);
    advance(3,60,false);
    assert.equal(drops.stats().hits,1);
    assert.ok(drops.stats().specialAge>0&&cues.includes('nuclear'));
    assert.equal(drops.special(),false);
    assert.equal(shocks.at(-1).r,975);
    assert.ok(craterHeight(shocks.at(-1).x,shocks.at(-1).z)<-37);
    advance(17,30,false);
    assert.equal(drops.stats().tracking,false);
    drops.reset();water=true;
    phys.angVel=new T.Vector3();
    assert.ok(drops.special());
    advance(3,30,false);
    assert.ok(drops.stats().specialAge>0);
    assert.ok(waterFX.uSurge.value.w>0);
    assert.equal(craterHeight(drops.wave.center.x,drops.wave.center.z),0);
    assert.ok(drops.stats().kick>0);
    assert.equal(drops.toggle(),false);
    advance(1.5,30,false);
    assert.ok(!drops.following);
    drops.reset();
    assert.equal(waterFX.uSurge.value.w,-1);
    assert.ok(drops.root.children.every(m=>!m.visible));
  }
  console.log(heavy?'B-52':'B-17','5s releases',rates,'continuous hits',hits);
}

// Probe each rack from underneath. The closed skin must block the ray,
// and the open doors must reveal the inside of a backed recess.
const ctx={arc(){},beginPath(){},fill(){},lineTo(){},moveTo(){},closePath(){},
  fillRect(){},strokeRect(){},fillText(){},createLinearGradient:()=>({addColorStop(){}}),
  getImageData:()=>({data:[]}),putImageData(){}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
for(const id of ['b52','fortress']){
  const {loadPlane}=await import('../src/'+id+'.js');
  const plane=await loadPlane();
  const {front,aft,offset,rows,pitch,y,depth}=plane.bay;
  assert.equal(plane.doors.length,2);
  const hull=plane.doors[0].door.parent;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,1,0));
  for(const angle of [0,1.34]){
    for(const {door,s} of plane.doors)door.rotation.z=angle*s;
    plane.group.updateMatrixWorld(true);
    for(const s of [-1,1])for(let i=0;i<rows;i++){
      ray.ray.origin.set(s*offset,-6,(front+aft)/2+pitch*(i-(rows-1)/2));
      const hit=ray.intersectObject(hull,true)[0];
      assert.ok(hit&&hit.point.y<y+depth+.05,id+' missing bay surface');
      assert.ok(angle?hit.point.y>y+.3:hit.point.y<y,id+' door clearance');
    }
  }
}
