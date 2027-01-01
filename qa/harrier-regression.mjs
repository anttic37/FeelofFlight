// Run with Node 22.15+ using the game's own copy of Three.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});

const {loadPlane,updatePlaneVisual}=await import('../src/harrier.js');
const {HarrierFlight}=await import('../src/harrier-flight.js');
const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),fillRect(){},clearRect(){},
  strokeRect(){},fillText(){},createLinearGradient:()=>({addColorStop(){}}),
  beginPath(){},arc(){},fill(){},lineTo(){},closePath(){},
  getImageData:()=>({data:[]}),putImageData(){}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const plane=await loadPlane();
const bounds=new THREE.Box3().setFromObject(plane.group,true);
const size=bounds.getSize(new THREE.Vector3());
assert.ok(Math.abs(size.x-9.25)<.09&&Math.abs(size.z-14.1)<.06,'Harrier span and length');
assert.equal(plane.legs.length,4);
for(const {leg} of plane.legs){
  const floor=new THREE.Box3().setFromObject(leg,true).min.y;
  assert.ok(Math.abs(floor+1.55)<.006,leg.name+' contact at '+floor);
}
updatePlaneVisual(plane,{pitchSm:.7},{gearTransit:.25,throttle:1,airspeed:0});
assert.ok(plane.legs.every(({leg})=>leg.visible&&leg.scale.y===1));
assert.ok(plane.wings.every(({tail,elevator})=>tail.rotation.x<0&&elevator.rotation.x===0));
assert.ok(plane.inletDoors.every(({door})=>Math.abs(door.rotation.y)>.3));
updatePlaneVisual(plane,{},{gearTransit:0,throttle:1,airspeed:120});
assert.ok(plane.inletDoors.every(({door})=>Math.abs(door.rotation.y)<.05));
assert.ok(plane.legs.every(({leg})=>!leg.visible));
updatePlaneVisual(plane,{rollSm:1,yawSm:-1},{flapTransit:1});
for(const {flap,aileron,s} of plane.wings){
  for(const [panel,x,y,z] of [[flap,1.84,-.299,.187],[aileron,1.738,-.24,.217]]){
    const end=new THREE.Vector3(s*x,y,z);
    assert.ok(end.distanceTo(end.clone().applyQuaternion(panel.quaternion))<1e-6,'hinge tip must stay seated');
    const rear=new THREE.Vector3(0,0,.5).applyQuaternion(panel.quaternion);
    assert.ok(panel===flap?rear.y<-.3:s*rear.y>.15,'mirrored deflections');
  }
}
const p=new HarrierFlight(()=>({h:0,type:'runway'}));
p.configureAirframe(plane.groundContact);
p.sampleWind=()=>p.wind.set(0,0,0);
function reset(y=0){
  p.resetTo({x:0,z:0,y,yaw:0,speed:0,grounded:!y,gearDown:true});
}
function fly(seconds,cmd={}){
  const c={throttle:1,roll:0,pitch:0,yaw:0,...cmd};
  for(let i=0;i<seconds*120&&!p.crashed;i++)p.update(1/120,c);
  assert.ok(Number.isFinite(p.pos.length()+p.speed+p.nozzle+p.quat.length()));
}
function checkOutlets(angle){
  assert.ok(Math.abs(p.nozzle-angle)<.001);
  updatePlaneVisual(plane,{},p,1/60);
  plane.group.updateMatrixWorld(true);
  assert.equal(plane.ducts.length,4);
  const a=angle*Math.PI/180;
  const exhaust=new THREE.Vector3(0,-Math.sin(a),Math.cos(a));
  for(const {mouth} of plane.ducts){
    const direction=new THREE.Vector3(0,0,1).transformDirection(mouth.matrixWorld);
    assert.ok(direction.distanceTo(exhaust)<.0001,'visible exhaust follows thrust angle');
  }
}
reset();
assert.ok(Math.abs(p.groundHeight()-1.55)<.001);
checkOutlets(90);
fly(5);
assert.ok(!p.grounded&&p.pos.y>15&&Math.abs(p.vel.z)<.01,'vertical liftoff');
p.toggleVector();
fly(1);
checkOutlets(58);
fly(11);
checkOutlets(0);
assert.ok(-p.vel.z>85&&Math.abs(p.pos.x)<.001&&!p.crashed,'straight conversion');
fly(48,{brake:true});
assert.ok(p.speed<.1&&p.pos.y>60,'brake to stationary hover');
assert.equal(p.vectorMode,'hover','a completed stop stays in hover');
fly(85,{brake:true,lift:-1});
assert.ok(p.grounded&&!p.crashed&&p.justTouchedDown<1.6,'controlled vertical landing');
reset();
p.toggleVector();
fly(10,{pitch:.55});
assert.ok(!p.grounded&&!p.crashed&&p.pos.y>10,'rolling takeoff');
// A keyboard pull stays at full deflection across wheel unloading.
for(const overdrive of [0,1]){
  reset();
  p.toggleVector();
  for(let frame=0;frame<660&&p.clearance<10&&!p.crashed;frame++){
    fly(1/60,{pitch:1,overdrive:frame>150?overdrive:0});
    if(p.clearance<.5){
      const pitch=new THREE.Euler().setFromQuaternion(p.quat,'YXZ').x;
      assert.ok(pitch<.25,'tail must clear the runway at rotation');
    }
  }
  assert.ok(!p.grounded&&!p.crashed&&p.clearance>=10,'full stick rolling departure');
  assert.ok(!p.rollingDeparture,'restore full pitch authority once clear');
}
// Start airborne to isolate normal flight from runway rotation and hover.
function pitchTrial(speed,bank,pitch,overdrive){
  p.resetTo({x:0,z:0,y:1650,yaw:0,speed,grounded:false,gearDown:false});
  p.throttle=1;
  p.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),bank*Math.PI/180));
  const attitude=()=>new THREE.Euler().setFromQuaternion(p.quat,'YXZ').x*180/Math.PI;
  let peak=0;
  for(let i=1;i<=300;i++){
    fly(1/60,{pitch:pitch*Math.min(1,i/36),overdrive});
    peak=Math.max(peak,Math.abs(p.gLoad));
  }
  const angle=attitude(),climb=p.vel.y;
  fly(2,{overdrive});
  assert.ok(!p.crashed&&!p.pendingAirDamage&&peak<6.5,'ordinary pull within structural limit');
  return {angle,climb,released:attitude()};
}
const pull=pitchTrial(250,0,1,.5);
assert.ok(pull.angle>35&&pull.climb>125,'sustained climb at 900 km/h and 125% power');
assert.ok(pull.released>pull.angle-10&&pull.released<pull.angle+5,'release should ease out of the pull');
const turn=pitchTrial(270,30,1,.5);
assert.ok(turn.angle>26&&turn.climb>95,'pitch authority in a fast banked turn');
const partial=pitchTrial(250,0,.4,.5);
assert.ok(partial.angle>9&&partial.angle<pull.angle*.65,'proportional pitch response');
assert.ok(pitchTrial(185,0,1,0).angle>35,'climb at normal power');
assert.ok(pitchTrial(185,0,-.5,0).angle< -12,'forward stick lowers the nose');
assert.ok(Math.abs(pitchTrial(250,0,0,0).climb)<3,'neutral stick in level flight');
// Follow the velocity, not just the nose. A tailslide can rotate the
// airframe a full 360 degrees without the trajectory passing over the top.
function manoeuvre(speed,throttle,side=0,stick=1){
  p.resetTo({x:0,z:0,y:1700,yaw:0,speed,grounded:false,gearDown:false});
  p.throttle=throttle;
  const e=new THREE.Euler();
  const goal=side?Math.PI:2*Math.PI;
  let previous=0,angle=0;
  const limit=side?16:stick<1?28:18;
  for(let i=0;i<60*limit&&angle<goal;i++){
    const bank=e.setFromQuaternion(p.quat,'YXZ').z;
    const roll=side?THREE.MathUtils.clamp((bank-1.29*side+p.angVel.z*.28)/.42,-1,1):0;
    const pitch=side?.60*Math.min(1,.17+Math.abs(bank)/1.29):stick*Math.min(1,i/21);
    fly(1/60,{pitch,roll,throttle});
    assert.ok(!p.crashed&&!p.pendingAirDamage&&p.nozzle===0,'intact in conventional flight');
    assert.ok(p.airspeed>48&&!p.stalled,'preserve airflow through the apex');
    const current=Math.atan2(side?-side*p.vel.x:p.vel.y,-p.vel.z);
    const delta=current-previous;
    angle+=Math.atan2(Math.sin(delta),Math.cos(delta));
    previous=current;
  }
  assert.ok(angle>=goal,side?'complete a tight half turn':'complete a loop through vertical');
  assert.ok(p.airspeed>90&&p.pos.y>1000,'finish with speed and height to recover');
}
manoeuvre(150,.75);
manoeuvre(105,.59);
manoeuvre(150,.75,0,.62);
manoeuvre(175,1,0,.62);
for(const side of [-1,1])manoeuvre(150,.75,side);

// A pure tailslide has zero forward dynamic pressure. Allow the pilot
// to reverse the pull, or let gravity and tail flow bring the nose down.
for(const pitch of [1,-1,0]){
  p.resetTo({x:0,z:0,y:1700,yaw:0,speed:105,grounded:false,gearDown:false});
  p.quat.setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
  p.vel.set(0,-40,0);
  p.throttle=.59;
  fly(.5,{pitch,roll:pitch*.3,yaw:pitch*.3,throttle:.59});
  assert.ok(p.stalled,'warn during reverse flow');
  if(pitch){
    assert.ok(pitch*p.angVel.x>.2&&pitch*p.angVel.z<-.1&&pitch*p.angVel.y<-.025,'all axes respond in a tailslide');
    fly(.9,{pitch:-pitch,throttle:.59});
    assert.ok(-pitch*p.angVel.x>.1,'reverse pitch without waiting for forward airspeed');
  }else{
    fly(8,{throttle:.59});
    assert.ok(new THREE.Vector3(0,0,-1).applyQuaternion(p.quat).y<-.6,'recover from a neutral tailslide');
  }
}
// Full back stick must not keep the nozzles at the intermediate stop.
reset(100);
fly(3,{brake:true});
p.toggleVector();
fly(12,{pitch:1});
assert.ok(!p.crashed&&p.nozzle<15&&p.speed>60&&p.vel.y>20,'accelerate away from hover under sustained pull');
p.resetTo({x:0,z:0,y:1500,yaw:0,speed:210,grounded:false,gearDown:false});
p.throttle=1;
fly(.2,{brake:true});
assert.ok(p.hoverAssist&&p.nozzle>8);
fly(1);
assert.ok(p.vectorMode==='flight'&&p.nozzle===0,'brief brake must return to forward flight');
fly(.5,{vector:1});
const manual=p.nozzle;
fly(.1,{brake:true});
fly(1);
assert.ok(p.vectorMode==='manual'&&Math.abs(p.nozzle-manual)<.01,'restore manual lever after braking');
reset(42);
fly(.4,{vector:1});
checkOutlets(98);
assert.ok(p.vel.z>0,'over-centre reverse thrust');
fly(1,{vector:-1});
checkOutlets(54);
reset(35);
fly(1,{yaw:1,brake:true});
assert.ok(p.quat.y<-.25,'reaction jet yaw');
reset(25);
p.gearDown=false;
fly(20,{brake:true,lift:-1});
assert.equal(p.crashed,'gear up');
reset(16);
p.sampleWind=()=>p.wind.set(6,0,-3);
fly(16,{brake:true});
assert.ok(Math.hypot(p.pos.x,p.pos.z)<.55,'crosswind hover compensation');
fly(9,{brake:true,lift:-1});
assert.ok(!p.crashed&&p.grounded&&p.clearance<.001,'wheels on runway');
assert.ok(p.justTouchedDown>.5&&p.justTouchedDown<1.6,'first touchdown rate preserved through spool-down');
const {advanceWaterFX,clearWaterFX,rotorFX}=await import('../src/water-disturbance.js');
const hits=rotorFX.uJetHits.value;
function washFor(seconds,rate=60){
  plane.group.position.copy(p.pos);
  plane.group.quaternion.copy(p.quat);
  updatePlaneVisual(plane,{},p,1/rate);
  for(let i=0;i<seconds*rate;i++)advanceWaterFX(1/rate,p,plane.ducts);
}
reset(4);
p.wind.set(0,0,0);
p.vel.set(0,0,0);
p.quat.identity();
washFor(1);
assert.ok(rotorFX.uJetWash.value);
for(let i=0;i<4;i++){
  const outlet=plane.ducts[i].mouth.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.hypot(outlet.x-hits[i].x,outlet.z-hits[i].y)<1e-5);
  assert.ok(hits[i].w>.7);
}
const peak=rotorFX.uRotorWash.value.w;
const vertical=hits[0].y;
clearWaterFX();
assert.ok(hits.every(hit=>!hit.w)&&!rotorFX.uJetWash.value);
washFor(1,30);
assert.ok(Math.abs(rotorFX.uRotorWash.value.w-peak)<1e-5);
p.nozzle=45;
washFor(1);
assert.ok(hits[0].y>vertical+3&&hits[0].w<peak,'tilted thrust moves impacts aft');
p.nozzle=0;
washFor(2);
assert.ok(!rotorFX.uJetWash.value&&!rotorFX.uRotorWash.value.w);
p.nozzle=90;
p.quat.setFromAxisAngle(new THREE.Vector3(0,0,1),.31);
washFor(1);
assert.ok(rotorFX.uRotorWash.value.x>1,'bank shifts all four jets');
p.pos.y=35;
washFor(2);
assert.ok(hits.every(hit=>!hit.w),'no jets at altitude');
p.quat.identity();
p.pos.y=27;
washFor(1);
const {treeForce}=await import('../src/tree-wash.js');
const jetForce=new THREE.Vector3();
assert.ok(treeForce(jetForce,3,19,0,1).x>.7,'wash hits tall trees above the ground footprint');
assert.equal(treeForce(jetForce,3,0,0,1).length(),0);
p.nozzle=45;
washFor(.5);
assert.ok(treeForce(jetForce,0,19,9,1).z>.3,'tilted nozzles move the wake aft');
p.nozzle=0;
washFor(.5);
assert.equal(treeForce(jetForce,3,19,0,1).length(),0);
p.nozzle=90;
p.pos.y=4;
washFor(1);
p.crashed=true;
washFor(2);
assert.ok(hits.every(hit=>!hit.w),'no stale impact after a crash');
assert.equal(treeForce(jetForce,3,2,0,1).length(),0);
console.log('Harrier VTOL, conversion, nozzles, reaction control, landing and wash passed');
