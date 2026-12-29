import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {Glide} from '../src/glide.js';
import {jetBalance} from '../src/overspeed.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  return next(id,ctx);
}});
const {FlightModel,configureB52,densityRatio}=await import('../src/physics.js');
const {X15Flight}=await import('../src/x15-flight.js');
const runway=()=>({type:'runway',h:0});
const p=new FlightModel(runway);
configureB52(p);
p.configureAirframe({main:[1.27,-4.32,6.6],mainHalfTrack:1.27,tail:[0,-4.32,-8.6],tricycle:true,bellyHeight:2.45});
const tick=(controls={})=>p.update(1/120,{throttle:1,pitch:0,yaw:0,roll:0,...controls});
p.resetTo({x:0,z:0,grounded:true,gearDown:true});
p.flapSetting=2;p.flapTransit=1;
for(let i=0;i<2400&&p.grounded;i++)tick({pitch:p.speed>51?1:0,overdrive:1});
assert.ok(!p.grounded&&!p.crashed&&p.engineHealth===1&&-p.pos.z<500);
p.resetTo({x:0,z:0,y:1450,speed:162});
for(let i=0;i<1200;i++)tick({throttle:.41});
assert.ok(Math.abs(p.pos.y-1450)<35&&!p.crashed);
const group={},plane={group,sides:[-2,-1,1,2].map(s=>({s,engine:{parent:group}}))};
jetBalance(p,plane);
assert.equal(p.jetThrust,1);
p.failedEngine=-2;jetBalance(p,plane);
assert.equal(p.jetThrust,.75);
plane.sides[0].engine.parent=null;jetBalance(p,plane);
assert.equal(p.jetThrust,.75);
const x=new X15Flight(runway);
x.primary();
for(const [throttle,target] of [[0,.4],[.65,.65],[1,1]]){
  for(let i=0;i<240;i++)x.update(1/120,{throttle});
  assert.ok(Math.abs(x.throttle-target)<.001);
}
for(const hz of [30,60,120]){
  function deployment(speed,height){
    const g=new Glide(),v={x:0,y:-4,z:-speed};
    g.open();
    for(let i=0;i<hz*4&&!g.torn;i++)g.step(1/hz,v,0,0,0,densityRatio(height));
    return g;
  }
  assert.equal(deployment(55,1400).fill,1);
  assert.ok(deployment(4000/3.6,13600).torn);
  assert.ok(!deployment(4000/3.6,60000).torn);
  assert.ok(deployment(55,100000).fill<.01);
}
console.log('B-52, X-15 throttle and canopy load checks passed');
