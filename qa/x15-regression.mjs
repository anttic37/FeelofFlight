import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {setTerrainSeed,surfaceAt,RUNWAYS} from '../src/heightcore.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  return next(id,ctx);
}});
const {X15Flight}=await import('../src/x15-flight.js');
const p=new X15Flight(surfaceAt);
p.configureAirframe({main:[.79,-1.47,4.2],tail:[0,-1.46,-4.8],tricycle:true,bellyHeight:.78});
const tick=(controls={})=>p.update(1/120,controls);

for(const seed of [1,12,37]){
  setTerrainSeed(seed);
  const r=RUNWAYS[0];
  p.reset();p.align(r);
  const at=p.pos.clone(),gross=p.mass;
  tick({pitch:1});
  assert.ok(p.attached&&p.pos.equals(at)&&p.throttle===0);
  assert.ok(p.primary());
  for(let i=0;i<80;i++)tick();
  assert.ok(!p.lit&&p.mass===gross&&p.pos.y<at.y);
  for(let i=0;i<80;i++)tick();
  assert.ok(p.lit&&p.mass<gross);
  let peakHeat=0,space=false;
  for(let i=0;i<120*800&&!p.crashed&&!p.grounded;i++){
    tick();
    assert.ok(!p.speedFailureDue&&!p.pendingAirDamage);
    peakHeat=Math.max(peakHeat,p.heat);
    if(p.pos.y>100000)space=p.rcs>.99&&!p.lit&&!p.fuel;
  }
  assert.ok(space&&p.peakMach>5&&p.peakMach<6.85&&peakHeat>.8);
  assert.ok(p.grounded&&p.onRunwaySurface&&!p.crashed,'runway recovery, seed '+seed);
  assert.ok(p.justTouchedDown<=7&&p.gearTransit===1);
  for(let i=0;i<1200;i++)tick();
  assert.ok(p.onRunwaySurface&&p.speed===0);
  console.log(seed,r.name,p.phase,Math.round(p.peak),p.peakMach.toFixed(2));
}
p.reset();p.primary();
for(let i=0;i<200;i++)tick();
p.primary();tick();
assert.ok(!p.assist&&!p.lit);
const remaining=p.fuel;
tick();assert.equal(remaining,p.fuel);
p.primary();tick({throttle:.65});
assert.ok(p.lit&&p.fuel<remaining);
p.pos.y=80000;
for(let i=0;i<90;i++)tick({roll:1,pitch:.5});
assert.ok(p.rcs>.99&&p.angVel.z<-.4&&p.angVel.x>.1);
for(const control of [{brake:true},{roll:.42},{throttle:.8}]){
  p.reset();p.primary();tick(control);
  assert.ok(!p.assist);
}
p.resetTo({x:0,z:100000,y:1,yaw:0,speed:120,grounded:false,gearDown:false});
p.vel.y=-125;
tick();
assert.ok(p.crashed);
console.log('X-15 release, rocket, RCS, heat, handover, impact and recovery passed');
