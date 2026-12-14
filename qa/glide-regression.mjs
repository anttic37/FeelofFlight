import assert from 'node:assert/strict';
import {Glide} from '../src/glide.js';

for(const hz of [60,120]){
  for(const sign of [-1,1]){
    const g=new Glide(),v={x:0,y:-46,z:-6};
    function run(seconds,stick){
      for(let i=0;i<Math.round(seconds*hz);i++){
        g.step(1/hz,v,stick,0);
        assert.ok(Number.isFinite(v.x+v.y+v.z+g.heading+g.swing));
      }
    }
    run(1.2,sign);
    assert.ok(sign*g.spin>.4&&sign*v.x>1,'freefall must change trajectory');
    run(.1,-sign);
    assert.ok(sign*g.spin>0,'spin must survive initial reversal');
    g.reset();Object.assign(v,{x:0,y:-30,z:-24});g.open();
    run(6,0);
    assert.equal(g.fill,1);
    run(3,sign);
    assert.ok(sign*g.swing>.7&&sign*g.sideG>.5);
    run(.75,-sign);
    assert.ok(sign*g.bank<0&&sign*g.swing>0,'suspended mass must lag wing');
    run(2.25,-sign);
    assert.ok(sign*g.swing<-.6);
    run(8,0);
    assert.ok(Math.abs(g.swing)<.15&&Math.abs(g.swingRate)<.15,'must settle');
    g.reset();
    assert.equal(Math.abs(g.swingRate)+Math.abs(g.spin)+Math.abs(g.fallBank),0);
  }
}
console.log('PASS: freefall drift, spin, canopy reversal, settling and reset');

for(const hz of [60,120]){
  function flight(){
    const g=new Glide(),v={x:0,y:-30,z:-24};
    let input=0;
    function run(seconds,key){
      for(let i=0;i<Math.round(hz*seconds);i++){
        input+=(key-input)*7/hz;
        g.step(1/hz,v,0,input);
        assert.ok(Number.isFinite(g.pitchRate+g.pitch+g.airspeed+g.foilPitch));
      }
      return g;
    }
    g.open();run(9,0);
    return run;
  }
  const tap=flight(),hold=flight(),reverse=flight();
  tap(.2,-1);
  const short=tap(.8,0);
  assert.ok(short.front<.1&&Math.abs(short.pitch)<.3);
  const partial=hold(.5,-1);
  assert.ok(partial.front>.2&&partial.front<.6);
  const dive=hold(2.5,-1);
  assert.ok(dive.pitch<-.8&&dive.sink>10&&dive.airspeed>16);
  assert.ok(dive.legTrail>.85,'feet should trail in a sustained dive');
  assert.ok(hold(.2,0).legTrail>.65,'legs must not snap back on release');
  assert.ok(hold(2,1).legTrail<.1,'braking returns feet forward');
  const brake=reverse(2.8,1);
  assert.ok(brake.left>.95&&brake.pitch>0);
  const surge=reverse(2.15,-1);
  assert.ok(surge.pitch<dive.pitch-.06&&surge.pitch>-1.39);
  const coast=reverse(.85,0);
  assert.ok(coast.front<.1&&coast.pitch<-.5&&coast.pitchRate>0);
  const trim=reverse(10,0);
  assert.ok(Math.abs(trim.pitch)<.12&&Math.abs(trim.pitchRate)<.14);
  trim.reset();
  assert.equal(trim.legTrail+trim.trailRate,0);
  assert.equal(trim.strokeRate+trim.stroke+trim.rebound+trim.pitchRate,0);
}
console.log('PASS: tap, partial stroke, sustained dive, brake surge and recovery');
