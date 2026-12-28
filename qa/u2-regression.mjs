import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({resolve(id,ctx,next){
  return next(id==='three'?new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href:id,ctx);
}});
const {FlightModel,configureU2,startU2,densityRatio}=await import('../src/physics.js');
const {speedLoad}=await import('../src/overspeed.js');
const p=new FlightModel(()=>({h:0,type:'runway'}));
configureU2(p);
p.configureAirframe({main:[.16,-1.47,-1.1],tail:[0,-1.47,5.75],bellyHeight:.86});
assert.equal(densityRatio(0),1);
assert.ok(Math.abs(densityRatio(10999)-densityRatio(11000))<.001);
assert.ok(densityRatio(21360)>.055 && densityRatio(21360)<.06);

function fly(seconds,throttle,runway=false){
  const c={throttle,pitch:0,yaw:0,roll:0,overdrive:runway?.5:0};
  for(let i=0;i<120*seconds;i++){
    if(runway){
      c.pitch=p.grounded && p.speed>40 ? .68 : 0;
      if(p.pos.y>5)p.gearDown=false;
    }
    p.update(1/120,c);
    assert.ok(!p.crashed && !p.speedFailureDue && Number.isFinite(p.pos.y));
  }
}
startU2(p);
assert.ok(!p.gearDown && !p.grounded && p.pos.y/.3048>70000);
fly(300,p.throttle);
assert.ok(Math.abs(p.pos.y-21360)<100 && p.mach>.69 && p.mach<.73);
assert.ok(p.equivalentSpeed>45 && p.equivalentSpeed<55);
console.log('5 min cruise',Math.round(p.pos.y),'m, Mach',p.mach.toFixed(3));
fly(120,1);
assert.ok(p.pos.y>21600);
// Excess Mach at altitude and excess dynamic pressure near the ground.
for(const [mach,equivalentSpeed] of [[.85,50],[.53,180]]){
  p.mach=mach;
  p.equivalentSpeed=equivalentSpeed;
  for(let i=0;i<600;i++)speedLoad(p,1/120);
  assert.ok(p.speedFailureDue);
  startU2(p);
  assert.ok(!p.speedFailureDue && !p.speedStress);
}
p.resetTo({x:0,z:0,y:0,speed:0,grounded:true,gearDown:true});
assert.ok(p.grounded && p.gearDown && p.mach<.03);
fly(60,1,true);
assert.ok(!p.grounded && !p.gearDown && p.overdrive===.5 && p.engineHealth===1 && p.pos.y>100);
console.log('U-2S climb, overspeed, reset and takeoff passed');
