// Run with Node 22.15+ using the game's own copy of Three.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});

const {loadPlane,contact,updatePlaneVisual}=await import('../src/mosquito.js');
const {RotorFlight,hoverSetting,mainRPM,radius,skidHeight}=await import('../src/rotor-flight.js');
const {measureParts}=await import('../src/airframe.js');
const {aircraftProbes}=await import('../src/collision-world.js');
const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),fillRect(){},
  strokeRect(){},fillText(){},createLinearGradient:()=>({addColorStop(){}}),
  getImageData:()=>({data:[]}),putImageData(){}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const plane=await loadPlane();
let type='runway';
const p=new RotorFlight(()=>({h:0,type}));
p.configureAirframe(contact);
p.sampleWind=()=>p.wind.set(0,0,0);
function reset(y=28){
  p.resetTo({x:0,z:0,y,yaw:0,speed:0,grounded:!y});
}
function fly(seconds,cmd={}){
  const c={throttle:hoverSetting,roll:0,pitch:0,yaw:0,...cmd};
  for(let i=0;i<seconds*120&&!p.crashed;i++)p.update(1/120,c);
  assert.ok(Number.isFinite(p.pos.length()+p.speed+p.rotorRPM+p.quat.length()));
}
reset(0);
fly(2,{throttle:.22});
assert.ok(p.grounded&&Math.abs(p.pos.y-skidHeight)<.001);
fly(4,{throttle:1});
assert.ok(!p.grounded&&!p.crashed&&p.vel.y>4&&p.vel.y<7);
fly(6,{brake:true});
assert.ok(Math.abs(p.vel.y)<.05);
reset();
fly(10);
assert.ok(p.speed<.001&&p.rotorRPM===mainRPM);
// The hub is ahead of the cabin on input and catches it on release.
fly(.12,{pitch:-1});
assert.ok(p.discPitch<new THREE.Euler().setFromQuaternion(p.quat,'YXZ').x);
fly(.28);
assert.ok(p.discPitch>0&&p.vel.z<0,'rotor lags the moving mast');
reset();
p.quat.setFromEuler(new THREE.Euler(0,0,-.55,'YXZ'));
fly(1/120);
assert.ok(Math.abs(p.angVel.y)<1e-6,'a stationary bank cannot yaw on its own');
fly(1);
assert.ok(p.vel.x>2&&p.angVel.y<-.05,'sideslip builds before the nose follows');
reset(110);
p.vel.y=-7;
fly(.35,{throttle:.18});
const loss=p.wakeLoss;
assert.ok(loss>.04,'vertical sink loads the disc with recirculating air');
p.vel.z=-15;
fly(.65);
assert.ok(p.wakeLoss<loss*.25,'cross-flow clears the wake');
reset();
assert.equal(p.wakeLoss,0);
assert.equal(p.rotorDemand,hoverSetting);
fly(5,{pitch:-1});
assert.ok(p.vel.z< -10);
fly(12,{brake:true});
assert.ok(p.speed<.15,'hover braking');
p.sampleWind=()=>p.wind.set(6,0,2);
reset();
fly(10,{brake:true});
assert.ok(p.speed<.03&&Math.hypot(p.pos.x,p.pos.z)<1,'crosswind hover');
p.sampleWind=()=>p.wind.set(0,0,0);
reset();
fly(2,{roll:1});
assert.ok(p.vel.x>4&&p.pos.y<28);
reset();
fly(.7,{yaw:1});
assert.ok(new THREE.Vector3(0,0,-1).applyQuaternion(p.quat).x>.4);
reset(6);
fly(8,{throttle:.38});
assert.ok(p.grounded&&!p.crashed,'soft touchdown');
reset(25);
fly(10,{throttle:0});
assert.equal(p.crashed,'hard skid impact');
type='water';
reset(4);
fly(6,{throttle:.38});
assert.equal(p.crashed,'hit the water');
type='runway';
reset();
p.surfaces.rudder=0;
fly(1);
assert.ok(p.angVel.y>2,'lost anti-torque');
p.surfaces.propeller=0;
fly(1);
assert.ok(p.vel.y< -8&&p.rotorRPM<20,'lost main rotor');
reset();
p.surfaces.propeller=0;
fly(.7,{yaw:1});
assert.equal(p.angVel.y,0,'no powered pivot after losing the rotor drive');
reset();
updatePlaneVisual(plane,{},p,1/120);
assert.ok(plane.main.rotation.y>0&&plane.anti.rotation.y<0&&plane.sweep.visible);
const outlet=plane.pipe.getWorldPosition(new THREE.Vector3());
const phase=plane.flywheel.rotation.z;
updatePlaneVisual(plane,{},p,1/60);
const shake=plane.pipe.getWorldPosition(new THREE.Vector3()).distanceTo(outlet);
assert.ok(shake>.0001&&shake<.03&&phase!==plane.flywheel.rotation.z,'moving exhaust and drive');
const probes=aircraftProbes(measureParts(plane));
for(const sign of [-1,1]){
  assert.ok(probes.some(([x,y])=>y>1&&x*sign>radius-.03),'disc clearance');
}
p.crashed='impact';
updatePlaneVisual(plane,{},p,1/120);
assert.ok(!plane.sweep.visible&&!plane.tailSweep.visible);
assert.equal(plane.motor.position.length(),0,'mounts at rest after impact');
console.log('XE285 flight, landing, rotor damage, animation and clearance passed');

// Exercise the actual keyboard filters and frame-rate-dependent input path.
globalThis.window={addEventListener(){}};
document.addEventListener=()=>{};
let pad=null;
Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
const {Input}=await import('../src/input.js');
const input=new Input();
input.isHeli=true;
function start(){
  reset(110);
  input.resetFlight(hoverSetting);
}
function command(key,seconds,hz=60){
  input.keys.clear();
  if(key)input.keys.add(key);
  for(let i=0;i<Math.round(seconds*hz);i++){
    input.update(1/hz);
    for(let n=0;n<Math.ceil(120/hz);n++)
      p.update(1/(hz*Math.ceil(120/hz)),{roll:input.rollSm,pitch:input.pitchSm,
        yaw:input.yawSm,throttle:input.throttle,brake:input.brake});
  }
  return new THREE.Euler().setFromQuaternion(p.quat,'YXZ').toArray().slice(0,3).map(v=>v*180/Math.PI);
}
for(const hz of [30,60,144]){
  start();
  command('KeyW',.1,hz);
  const tap=-command('',.4,hz)[0];
  start();
  const medium=-command('KeyW',.5,hz)[0];
  const full=-command('KeyW',.5,hz)[0];
  assert.ok(tap>.55&&tap<1.6&&medium>3&&medium<7&&full>22&&full<29,'progressive cyclic torque');
  assert.ok(command('KeyS',.5,hz)[0]< -25,'counter-cyclic first arrests rotation');
  assert.ok(command('KeyS',.82,hz)[0]>1,'sustained reversal');
  start();
  const bank=command('KeyD',1,hz)[2];
  const [ ,heading,coast]=command('',.4,hz);
  assert.ok(bank< -24&&bank> -32&&coast<bank-6&&coast> -43&&heading< -2,'retain roll inertia on release');
  assert.ok(command('KeyA',1.25,hz)[2]>8,'bank reversal');
  start();
  assert.ok(command('KeyE',1,hz)[1]< -58,'pedal response');
  start();
  command('KeyW',4,hz);
  command('Space',10,hz);
  assert.ok(p.speed<.05&&Math.abs(p.holdY-p.pos.y)<.06,'arrest dive and hold');
}
start();
command('KeyW',1);
const carry=command('',.5)[0];
assert.ok(carry< -30&&carry> -40&&p.vel.z< -4,'cyclic release preserves momentum');
start();
p.sampleWind=()=>p.wind.set(5,0,-3);
const gust=command('',2);
assert.ok(gust[0]<-.5&&gust[2]<-2&&p.vel.x>1,'airflow tilts the disc and carries the cabin downwind');
p.sampleWind=()=>p.wind.set(0,0,0);
start();
pad={mapping:'standard',connected:true,axes:[.06,-.07,0],buttons:[]};
command('',.2);
assert.equal(p.speed,0);
pad.axes=[.48,-.48,.31];
command('',.5);
assert.ok(input.pitchSm<-.27&&input.pitchSm>-.4&&input.rollSm>0&&input.yawSm>.1);
pad=null;
start();
const {createCockpit}=await import('../src/cockpit.js');
Object.assign(ctx,{save(){},restore(){},translate(){},rotate(){},beginPath(){},arc(){},fill(){},stroke(){}});
const cabin=createCockpit(plane,p);
cabin.update(0,0,.54,1);
assert.ok(cabin.deck.getObjectByName('Anti-torque pedal').position.z>-.79);
assert.ok(plane.sweep.geometry.attributes.color.itemSize===4);
// The same footprint drives the water, grass and dust shaders/emitters.
const {advanceWaterFX,clearWaterFX,rotorFX}=await import('../src/water-disturbance.js');
const wash=rotorFX.uRotorWash.value,ring=rotorFX.uRotorRing.value;
function washFor(seconds,hz=60){
  for(let i=0;i<seconds*hz;i++)advanceWaterFX(1/hz,p);
}
reset(2);
washFor(1);
const strength=wash.w;
assert.ok(strength>.7&&strength<=1&&ring.x>2.6);
clearWaterFX();
assert.equal(wash.w,0);
assert.equal(ring.y,0);
washFor(1,30);
assert.ok(Math.abs(wash.w-strength)<.001);
p.discBank=.14;
washFor(1);
assert.ok(wash.x>.35&&Math.abs(wash.y)<.01,'bank shifts the footprint sideways');
p.wind.x=-5;
washFor(1);
assert.ok(wash.x<0,'crosswind moves the footprint');
p.vel.z=-39;
washFor(1);
assert.ok(wash.w<strength*.2&&wash.y>3,'fast pass trails and weakens');
reset(20);
washFor(3);
assert.equal(wash.w,0);
// The ground is out of reach, but the rotor is still over the tree tops.
{
const {treeForce,treeWash,treeGeometry}=await import('../src/tree-wash.js');
const {createCollisionWorld}=await import('../src/collision-world.js');
const gust=new THREE.Vector3();
assert.ok(treeForce(gust,3,15,0,1).x>.4);
assert.ok(treeForce(gust,-3,15,0,1).x<-.4);
assert.equal(treeForce(gust,0,23,0,1).length(),0);
assert.equal(treeForce(gust,25,15,0,1).length(),0);
const scene=new THREE.Scene(),stand=new THREE.Group();
stand.userData.forestChunk='0:0';
scene.add(stand);
const trees=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),2);
const pose=new THREE.Matrix4().makeRotationY(Math.PI/2);
trees.setMatrixAt(0,pose.setPosition(3,0,0));
trees.setMatrixAt(1,pose.setPosition(-30,0,0));
const offsets=new THREE.InstancedBufferAttribute(new Float32Array(6),3);
const fine={geometry:treeGeometry(trees.geometry,offsets),userData:{slot:[0,1]}};
trees.userData.species=1;trees.userData.detailMesh=fine;
stand.add(trees);
const collisions=createCollisionWorld(scene),sway=treeWash();
collisions.refresh(1);
function bendFor(seconds,hz=60){
  for(let i=0;i<seconds*hz;i++)sway.advance(1/hz,collisions);
}
bendFor(1);
assert.equal(sway.size,1);
const bent=offsets.getY(0);
assert.ok(bent>.4&&Math.abs(offsets.getX(0))<.001,'tree yaw preserves world direction');
assert.equal(offsets.getZ(1),0);
assert.equal(trees.instanceMatrix.array[12],3,'collision position stays fixed');
sway.clear();
bendFor(1,30);
assert.ok(Math.abs(offsets.getY(0)-bent)<.06);
fine.userData.slot=[1,0];
sway.repack(trees,fine);
assert.equal(offsets.getZ(0),0);
assert.ok(offsets.getY(1)>.4);
clearWaterFX();
sway.advance(1/60,collisions);
assert.ok(offsets.getY(1)>.3,'spring does not snap back');
bendFor(3);
assert.equal(sway.size,0);
assert.ok(offsets.array.every(v=>v===0));
washFor(.5);
bendFor(.5);
trees.userData.felled=new Map([[0,true]]);
sway.advance(1/60,collisions);
assert.equal(sway.size,0);
assert.equal(offsets.getZ(1),0);
}
reset(2);
washFor(.5);
p.crashed=true;
washFor(2);
assert.equal(wash.w,0);
clearWaterFX();
p.surfaceAt=(x,z)=>({type:'grass',h:12+.11*x-.06*z});
reset(18);
fly(9,{throttle:.39});
assert.ok(p.grounded&&!p.crashed);
const slopes=new THREE.Euler().setFromQuaternion(p.quat,'YXZ');
assert.ok(Math.abs(slopes.z-.11)<.01&&Math.abs(slopes.x-.06)<.01,'both skids follow slope');
p.surfaceAt=(x,z)=>({type:'grass',h:12+.42*x});
reset(18);
fly(8,{throttle:.39});
assert.equal(p.crashed,'skid rollover');
console.log('XE285 keyboard, gamepad, cockpit, hover recovery and slope tests passed');
