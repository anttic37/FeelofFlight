import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from '../assets/three-r164/build/three.module.min.js';
registerHooks({resolve(id,ctx,next){
  return next(id==='three'?new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href:id,ctx);
}});
const {createOccupant}=await import('../src/occupant.js');
function joint(parent,x=0,y=0,z=0){
  const j=new T.Group();
  j.position.set(x,y,z);
  parent.add(j);
  return j;
}
// Same pivots as the jumper, without canvas textures or a renderer.
function suit(rig){
  const harness=joint(rig),body=joint(harness),head=joint(body,0,.57,-.036);
  harness.scale.setScalar(1.8/1.723);
  const sides=[-1,1].map(sign=>{
    const arm=joint(body,sign*.202,.366),fore=joint(arm,0,-.293);
    const hand=joint(fore,0,-.302,-.014);
    const thigh=joint(body,sign*.096,-.085,.004),shin=joint(thigh,0,-.401);
    const shoe=joint(shin,0,-.359);
    return {sign,arm,fore,hand,thigh,shin,shoe};
  });
  return {harness,body,head,sides};
}
for(const model of ['flyer','mustang','a10','b17']){
  const scene=new T.Scene(),plane={group:joint(scene)},rig=joint(scene),pilot=suit(rig);
  const phys={pos:new T.Vector3(0,3,0),quat:new T.Quaternion(),isFlyer:model==='flyer',
    isJet:model==='a10',isHeavy:model==='b17',wind:new T.Vector3(2,0,1)};
  let water=false;
  const surface=x=>water?{h:1,type:'water'}:{h:.04*x,type:'grass'};
  const o=createOccupant(scene,plane,pilot,phys,{},surface,null);
  const hit={normalSpeed:7,point:new T.Vector3(1,0,-1),normal:new T.Vector3(0,1,0)};
  const impact=()=>o.release(hit,new T.Vector3(0,-7,-13),new T.Vector3(.2,.3,.1));
  for(const hz of [30,60,120]){
    water=hz===60;
    o.reset();
    assert.equal(plane.pilot.parent,plane.group);
    assert.equal(o.contacts,null);
    impact();
    assert.equal(plane.pilot.parent,scene);
    assert.equal(o.contacts.length,15);
    const start=plane.pilot.position.clone();
    for(let i=0;i<6*hz;i++)o.update(1/hz);
    assert.ok(o.asleep,model+' at '+hz+' Hz still moving');
    assert.ok(plane.pilot.position.z<start.z-1);
    for(const n of o.contacts){
      assert.ok(Number.isFinite(n.p.lengthSq()));
      assert.ok(n.p.y>=surface(n.p.x).h+(water?-.42:1)*n.radius-.002);
    }
    const rest=plane.pilot.position.clone();
    impact();o.update(.03);
    assert.ok(rest.equals(plane.pilot.position));
  }
  o.reset();o.depart(rig);impact();
  assert.equal(plane.pilot.parent,rig);
  assert.ok(!o.loose&&pilot.sides.every(s=>s.thigh.visible));
  // Low exit. Capture the prone suit in world space, carry lateral speed,
  // then let the body settle independently of the abandoned aircraft.
  water=false;
  rig.position.set(0,.27,20);rig.rotation.y=.62;
  pilot.body.rotation.set(-1.39,0,.24);
  const before=pilot.harness.getWorldPosition(new T.Vector3());
  o.land(rig,{...hit,point:new T.Vector3(0,0,20),normalSpeed:42},
    new T.Vector3(7,-42,-23),new T.Vector3(.2,.8,-1));
  assert.equal(plane.pilot.parent,scene);
  assert.ok(o.loose&&plane.pilot.position.distanceTo(before)<.001);
  rig.position.setScalar(1000);
  // An impact can split a frame just before its end. Never turn pose
  // corrections into huge velocities by dividing by the tiny remainder.
  o.update(.00001);
  assert.ok(o.contacts.every(n=>n.v.length()<75));
  for(let i=0;i<360;i++){
    o.update(i%2?1/40:1/120);
    for(const n of o.contacts){
      assert.ok(n.p.y>=surface(n.p.x).h+n.radius-.002);
      assert.ok(n.v.length()<85);
    }
  }
  assert.ok(o.asleep&&plane.pilot.position.distanceTo(before)>1);
  assert.ok(plane.pilot.position.z<before.z);
  o.reset();
  o.draw(true,1,false);
  assert.ok(!pilot.head.visible&&pilot.harness.visible);
  o.draw(false,4,false);
  assert.ok(pilot.head.visible&&o.eye.length()>0);
  assert.equal(plane.group.children.filter(o=>o===pilot.harness).length,1);
  console.log(model+' pilot OK');
}
