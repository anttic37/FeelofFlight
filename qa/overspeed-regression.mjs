import assert from 'node:assert/strict';
import {speedLimits,resetSpeedDamage,speedLoad,jetBalance,igniteJet,speedCandidates} from '../src/overspeed.js';

for(const id of ['flyer','mustang','b17','a10']){
  const p={isJet:id==='a10',isHeavy:id==='b17',isFlyer:id==='flyer',structuralStrength:1,flapTransit:0};
  const {red,seconds}=speedLimits(id);
  const run=(ratio,n,hz=60)=>{
    p.airspeed=ratio*red/3.6;
    for(let i=0;i<n;i++)speedLoad(p,1/hz);
  };
  resetSpeedDamage(p);
  run(.99,600);
  assert.equal(p.speedStress,0);
  run(1.11,9);
  assert.ok(p.speedStress>0&&!p.speedFailureDue);
  run(.95,120);
  assert.equal(p.speedStress,0);
  for(const hz of [30,60,120]){
    resetSpeedDamage(p);
    run(1.1,Math.floor(seconds*hz)-1,hz);
    assert.ok(!p.speedFailureDue);
    run(1.1,2,hz);
    assert.ok(p.speedFailureDue,id);
  }
  const parts=['wingPort','elevatorPort','propeller','rudder','flapPort'].map(aeroSurface=>({aeroSurface,label:'outer'}));
  assert.equal(speedCandidates(p,parts)[0].aeroSurface,p.isHeavy?'propeller':p.isJet?'rudder':'elevatorPort');
  if(p.isFlyer){
    p.speedFailures++;
    assert.equal(speedCandidates(p,parts)[0].aeroSurface,'wingPort');
  }
  if(p.isJet){
    const group={},plane={group,sides:[-1,1].map(s=>({s,engine:{parent:group}}))};
    assert.ok(igniteJet(p,plane));
    assert.ok(p.engineFire>0);
    assert.equal(p.jetThrust,.5);
    assert.equal(p.jetBias,-p.failedEngine);
    assert.ok(!igniteJet(p,plane));
    run(.9,600);
    assert.equal(p.engineFire,0);
    plane.sides.find(side=>side.s===p.failedEngine).engine.parent=null;
    jetBalance(p,plane);
    assert.equal(p.jetThrust,.5);
    resetSpeedDamage(p);
    assert.equal(p.jetThrust,1);
    assert.equal(p.failedEngine,0);
  }
}
console.log('Overspeed regression passed');
