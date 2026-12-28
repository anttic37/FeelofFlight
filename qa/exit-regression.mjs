import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
  return next(id,ctx);
}});
const {makeExit}=await import('../src/exit.js');

function exercise(kind,height,hz){
  const scene=new T.Scene(),group=new T.Group(),canopy=new T.Group();
  canopy.name='Canopy';group.add(canopy);scene.add(group);
  const plane={group,canopy,pilot:new T.Group(),doors:[-1,1].map(s=>({door:new T.Group(),s}))};
  const phys={pos:new T.Vector3(0,height,0),quat:new T.Quaternion(),vel:new T.Vector3(),angVel:new T.Vector3()};
  phys.quat.setFromAxisAngle(new T.Vector3(0,0,1),.6);
  const pos=new T.Vector3(),v=new T.Vector3(),wind=new T.Vector3(),rig=new T.Group(),g={heading:0};
  const local=new T.Vector3(),inv=phys.quat.clone().invert();
  const cues=[];
  let blasts=0,clear=0,release=0;
  const exit=makeExit(scene,plane,phys,kind,{cue:id=>cues.push(id)},
    {pulseMist(){},seatBlast(){blasts++;},seatBurst(p,v,q,hood){cues.push(hood?'glassFX':'launchFX');}},()=>({h:0}));
  const seated=['mustang','harrier','a10','u2'].includes(kind);
  exit.begin(pos,v,g);
  assert.equal(exit.seatAttached,seated);
  assert.equal(canopy.visible,!seated);
  const h=1/hz;
  for(let i=1;i<=hz*1.5;i++){
    exit.advance(h,g,pos,v,wind,false,h);
    if(!exit.attached)pos.addScaledVector(v,h);
    rig.position.copy(pos);exit.pose(rig,g,false);
    local.copy(pos).sub(phys.pos).applyQuaternion(inv);
    assert.ok(Number.isFinite(local.length()));
    if(exit.seatAttached)assert.ok(!exit.clear&&Math.abs(local.x)<1e-5);
    else if(!release){
      release=i*h;
      if(seated)assert.ok(local.y>2);
    }
    if(exit.clear&&!clear)clear=i*h;
    if(i===Math.round(.4*hz)&&kind==='xe285')assert.ok(local.x<-.94&&local.y>-.35);
    if(i===Math.round(.6*hz)&&kind==='b17')assert.ok(local.y< -1.2&&Math.abs(local.x)<.2);
  }
  assert.ok(clear>release);
  assert.equal(blasts>0,seated&&kind!=='mustang');
  for(const cue of ['glassFX','launchFX','squib','charge'])assert.equal(cues.filter(c=>c===cue).length,+seated);
  assert.equal(cues.filter(c=>c==='booster').length,blasts?1:0);
  exit.reset();
  assert.ok(canopy.visible&&!exit.seatAttached&&!exit.clear);
  assert.ok(plane.doors.every(({door})=>door.rotation.z===0));
  return clear;
}
for(const hz of [60,120]){
  const times=['harrier','a10','u2'].map(kind=>{
    const time=exercise(kind,800,hz);
    assert.ok(exercise(kind,10,hz)<time);
    return time;
  });
  assert.ok(times[0]<times[1]&&times[1]<times[2]);
  for(const kind of ['mustang','xe285','b17','flyer'])exercise(kind,300,hz);
}
console.log('Aircraft exits, banked launches, low-altitude timing and reset passed.');
