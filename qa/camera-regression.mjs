// Run with Node 22.15+ using the game's own Three build.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from '../assets/three-r164/build/three.module.min.js';
registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  return next(id,ctx);
}});
globalThis.window={addEventListener(){}};
const {ChaseCam}=await import('../src/camera.js');
const {CameraMotion,clearSight,trackingNear}=await import('../src/flight-camera.js');
const v=(...args)=>new T.Vector3(...args);

for(const radius of [1.4,6.8,9.8,17]){
  assert.equal(trackingNear(10,radius),.5);
  for(const distance of [80,350,1815,4200,21000]){
    const near=trackingNear(distance,radius);
    assert.ok(near>=.5&&near<distance-radius,'subject must stay in the frustum');
    const step=distance**2*(1/near-1/45000)/(2**24-1);
    assert.ok(step<(distance<5000?.001:.002),'telephoto depth precision at '+distance+' m');
  }
}

for(const hz of [30,60,120]){
  const m=new CameraMotion(),dt=1/hz;
  for(let i=0;i<hz;i++)m.track(dt,v(0,-45,0),45,0,true);
  assert.equal(m.spring.length(),0);
  for(let i=0;i<hz/5;i++)m.track(dt,v(0,-5,0),5,0,true);
  assert.ok(m.spring.y<-.01 && m.spring.length()<=1.3,'opening inertia');
  for(let i=0;i<hz*3;i++)m.track(dt,v(0,-5,0),5,0,true);
  assert.ok(m.spring.length()<.001,'rig should settle');
  m.track(dt,v(),0,1,false);
  assert.equal(m.buffet,0);
}
const eye=v(90,4,0);
clearSight(eye,v(0,20,0),x=>x>39&&x<51?32:0);
assert.ok((eye.y+20)/2>32,'line of sight must clear ridge');

for(const plane of ['mustang','isJet','isHeavy','isFlyer']){
  const camera=new T.PerspectiveCamera(62,1.67,.5,45000);
  const c=new ChaseCam(camera,()=>0);
  const p={pos:v(0,720,0),quat:new T.Quaternion(),speed:95,airspeed:95,vel:v(0,0,-95),wind:v(),gLoad:1,[plane]:true};
  function frames(n){
    for(let i=0;i<n;i++){
      p.pos.addScaledVector(p.vel,1/60);
      c.update(1/60,p,{flightMotion:1});
      assert.ok(camera.position.y>0 && camera.fov>0 && camera.fov<110);
      assert.ok(Math.abs(camera.quaternion.length()-1)<1e-5);
    }
    camera.updateMatrixWorld();
    const focus=p.pos.clone().project(camera);
    if(c.view!==3||p.crashed)assert.ok(Math.abs(focus.x)<1&&Math.abs(focus.y)<1&&focus.z<1,plane+' '+c.viewName);
  }
  c.snap(p);
  for(let i=0;i<6;i++){
    assert.equal(c.view,i);
    frames(75);
    c.cycleView(p);
  }
  assert.equal(c.view,0);
  c.direct('ground');frames(1);
  const tripod=camera.position.clone();
  frames(50);
  assert.ok(tripod.distanceTo(camera.position)<.001,'fixed ground view');
  c.direct('auto');frames(475);
  c.direct('off');frames(5);
  c.setView(3,p);frames(4);
  p.crashed=true;frames(4);
  assert.ok(camera.position.distanceTo(p.pos)>6,'leave helmet on impact');
}
console.log('Camera regression passed');
