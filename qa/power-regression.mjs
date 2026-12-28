import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(id,ctx,next){
  return next(id==='three'?new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href:id,ctx);
}});
const {FlightModel,configureU2}=await import('../src/physics.js');
const {HarrierFlight}=await import('../src/harrier-flight.js');
const {RotorFlight}=await import('../src/rotor-flight.js');
const ground=()=>({h:0,type:'runway'});
for(const id of ['mustang','flyer','u2','b17','a10','xe285','harrier']){
  const p=id==='xe285'?new RotorFlight(ground):id==='harrier'?new HarrierFlight(ground):new FlightModel(ground,id==='flyer');
  if(id==='u2')configureU2(p);
  if(id==='a10')p.isJet=true;
  if(id==='b17')p.isHeavy=true;
  const spawn={x:0,z:0,y:1800,yaw:0,speed:p.isHeli?0:p.isFlyer?14:95,grounded:false,gearDown:false};
  const c={pitch:0,roll:0,yaw:0,throttle:1,overdrive:.5,vector:0,lift:0};
  p.resetTo(spawn);p.throttle=1;
  for(let i=0;i<120;i++)p.update(1/120,c);
  assert.equal(p.enginePower,1.25,id);
  const rpm=p.rotorRPM;
  c.overdrive=1;
  for(let i=0;i<120;i++)p.update(1/120,c);
  assert.equal(p.enginePower,1.5,id);
  assert.ok(p.boostTime>.9&&p.boostTime<1.01&&!p.crashed,id);
  if(p.isHeli)assert.ok(p.rotorRPM>rpm);
  if(p.isHarrier||p.isHeli){
    p.update(1/120,{...c,brake:true});
    assert.equal(p.overdrive,0);
  }
  // Isolate sustained overload from unrelated airspeed/ground damage.
  for(const hz of [30,60,120]){
    p.resetTo(spawn);p.throttle=1;
    const run=(seconds,request)=>{for(let i=0;i<seconds*hz;i++)p.updateBoost(1/hz,request);};
    run(20,.5);assert.equal(p.engineHealth,1);assert.equal(p.boostTime,0);
    run(4,1);run(1,.5);assert.equal(p.boostTime,0);
    run(5,1);assert.equal(p.engineHealth,1);
    p.updateBoost(1/hz,1);assert.ok(p.engineHealth<1);
    run(1,1);const health=p.engineHealth;
    run(1,.5);assert.equal(p.engineHealth,health);assert.ok(p.enginePower<1.25);
    run(18,1);assert.equal(p.enginePower,0);
    p.reset();assert.equal(p.engineHealth,1);assert.equal(p.boostTime,0);
  }
  console.log(id,'125%, 150%, grace period, damage, engine failure and recovery passed');
}
