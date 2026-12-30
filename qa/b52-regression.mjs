import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {Glide} from '../src/glide.js';
import {jetBalance} from '../src/overspeed.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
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
// The rocket shares the two fleet detents. Burn more propellant as
// thrust rises and allow exactly five seconds above 125% before wear.
const run=(frames,overdrive)=>{for(let i=0;i<frames;i++)x.update(1/120,{throttle:1,overdrive});};
run(960,.5);
assert.ok(Math.abs(x.enginePower-1.25)<1e-6&&x.engineHealth===1&&x.boostTime===0);
const fuel=x.fuel;
run(600,1);
assert.ok(Math.abs(x.enginePower-1.5)<1e-6&&x.engineHealth===1);
assert.ok(fuel-x.fuel>7*9050/86);
run(1,1);
assert.ok(x.engineHealth<1);
run(1,.5);
assert.equal(x.boostTime,0);
x.primary();run(1,1);
assert.equal(x.enginePower,0);
assert.equal(x.overdrive,0);
x.reset();run(150,1);
assert.equal(x.enginePower,0);
assert.equal(x.engineHealth,1);
x.primary();run(1800,1);
assert.equal(x.engineHealth,0);
assert.ok(!x.lit&&!x.primary());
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
// Exercise the actual batched geometry without requiring a graphics context.
const ctx={arc(){},beginPath(){},fill(){},lineTo(){},moveTo(){},closePath(){},
  fillRect(){},strokeRect(){},fillText(){},createLinearGradient:()=>({addColorStop(){}}),
  getImageData:()=>({data:[]}),putImageData(){}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const {buildCarrier,updatePlaneVisual}=await import('../src/b52.js');
const bomber=buildCarrier(true);
// Shoot through the real batched skins in both load paths. There must be a
// solid nose below the sill, glass at eye level and a removable roof above.
const {Raycaster,Vector3}=await import('three');
for(const aircraft of [bomber,buildCarrier(false)]){
  const root=aircraft.group,roof=root.getObjectByName('Canopy');
  root.updateMatrixWorld(true);
  const cast=(p,d)=>new Raycaster(new Vector3(...p),new Vector3(...d))
    .intersectObject(root,true)[0];
  for(const s of [-1,1]){
    const eye=[s*.45,1.59,-19.86];
    const pane=cast(eye,[0,0,-1]);
    assert.ok(pane.object.material.transparent&&pane.distance>.8);
    const top=cast(eye,[0,1,0]);
    assert.equal(top.object.parent,roof);
    assert.ok(top.point.y>2&&top.point.y<2.26);
    for(const y of [-.6,0,.58,1.12]){
      const hit=cast([s*.09,y,-26],[0,0,1]);
      assert.ok(hit&&hit.point.z< -22.1&&!hit.object.material.transparent);
    }
  }
}
for(const gLoad of [-3,0,1,3])for(const rollSm of [-1,0,1]){
  updatePlaneVisual(bomber,{rollSm},{gLoad,flapTransit:1});
  for(const w of bomber.wings){
    assert.ok(w.bend>=-1.12&&w.bend<=1.52);
    if(!gLoad)assert.equal(w.bend,0);
    for(const panel of w.panels){
      const {node,rest,position,weights}=panel;
      if(node===w.wing)continue;
      // Neither face may shear as the panel turns around its local pin.
      for(let j=0;j<position.count;j++){
        const i=3*j,xx=Math.abs(rest[i]);
        const z=w.spar(xx)-(node===w.spoiler?1.21:0);
        const y=node===w.spoiler?w.spoilerY(xx):w.skinY(xx);
        const before=Math.hypot(rest[i+1]-y,rest[i+2]-z);
        const after=Math.hypot(position.getY(j)-y-weights[i]*w.bend,position.getZ(j)-z);
        assert.ok(Math.abs(after-before)<.00001);
        if(node===w.spoiler)assert.ok(position.getY(j)>=rest[i+1]+weights[i]*w.bend-.00001);
      }
    }
  }
}
for(const hz of [30,60,120]){
  updatePlaneVisual(bomber,{},{gLoad:3});
  for(let i=0;i<hz*2;i++){
    updatePlaneVisual(bomber,{},{gLoad:-3},1/hz);
    assert.ok(bomber.wings.every(w=>w.bend>=-1.17));
  }
}
console.log('B-52 geometry, X-15 throttle and canopy load checks passed');
