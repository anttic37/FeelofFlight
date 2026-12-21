import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from '../assets/three-r164/build/three.module.min.js';
registerHooks({resolve(id,ctx,next){
  return id==='three'?next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx):next(id,ctx);
}});
const {makeTipAir}=await import('../src/near-air.js');
for(const hz of [30,60,144]){
  const rig=new T.Group(),update=makeTipAir(rig);
  const mesh=rig.getObjectByName('Tip vortices');
  const {position,color}=mesh.geometry.attributes;
  const tips=new T.Float32BufferAttribute([-4,4,1,4,4,1],3);
  const g={clock:0,fill:1,lines:1,airspeed:14,bank:0,rollRate:0,flare:0,load:1,front:0};
  const wind=new T.Vector3(4,0,0);
  function draw(landed=false){
    g.clock+=1/hz;
    rig.position.set(4*g.clock,300-4*g.clock,-14*g.clock);
    update(g,tips,0,1,landed,1,wind);
  }
  draw();assert.equal(mesh.visible,false);
  g.bank=.94;
  for(let i=0;i<hz;i++)draw();
  assert.ok(mesh.visible&&color.getW(16)>.04);
  assert.ok(position.array.every(Number.isFinite));
  assert.equal(position.getX(1),-4);
  assert.equal(position.getX(52),4);
  assert.ok(position.getZ(49)>3.5&&position.getZ(49)<3.9);
  assert.ok(Math.abs(position.getX(49)+4)<1e-5,'wind should carry previous samples');
  rig.rotation.y=.22;draw();
  assert.ok(position.getX(37)<-4.1,'turn should leave previous wake behind');
  g.bank=0;draw();assert.ok(mesh.visible);
  for(let i=0;i<hz*.3;i++)draw();
  assert.equal(mesh.visible,false);
  g.bank=.95;draw();draw();draw();draw();assert.ok(mesh.visible);
  draw(true);assert.equal(mesh.visible,false);
  g.clock=0;draw();assert.equal(mesh.visible,false);
}
console.log('Canopy wake follows the wind, lags turns and clears on landing at 30, 60 and 144 Hz');
