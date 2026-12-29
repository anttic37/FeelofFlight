import * as T from 'three';
import {createPilotFall} from './pilot-fall.js';

const down=new T.Vector3(0,-1,0),up=new T.Vector3(0,1,0);
export function createOccupant(scene,plane,pilot,phys,input,surfaceAt,world){
  const {harness,body,head,sides}=pilot;
  const flyer=phys.isFlyer;
  const seat=new T.Vector3(...(phys.isHeli?[0,-.076,-.333]:flyer?[-.36,-.49,-.14]:phys.isB52?[-.55,1.56,-19.05]:phys.isX15?[0,.236,-4.32]:phys.isHarrier?[0,.52,-3.96]:phys.isJet?[0,.638,-4.889]:
    phys.isHeavy?[-.45,.902,-5.068]:[0,.27,-.16]));
  const cabin=plane.cabin,eye=new T.Vector3();
  if(cabin)cabin.deck.position.copy(seat);
  const flyerGrips=[new T.Vector3(-.23,0,-.92),new T.Vector3(.169,-.111,-.818)];
  const fall=createPilotFall(surfaceAt,world);
  const x=new T.Vector3(),y=new T.Vector3(),z=new T.Vector3(),dir=new T.Vector3();
  const rot=new T.Matrix4(),inv=new T.Quaternion(),local=new T.Quaternion();
  let loose=false,fabricTime=0;
  // The harness has exactly one owner: the aircraft, the jump rig or the scene.
  // Never parent it to a mesh subject to fracture or to the collision hull.
  plane.pilot=harness;
  const casters=[];
  harness.traverse(o=>{if(o.isMesh&&o.castShadow)casters.push(o);});
  function seated(value){
    head.visible=true;
    pilot.showLegs?.(true);
    for(const {thigh} of sides)thigh.visible=true;
    if(cabin)cabin.chair.visible=value||!!phys.isHeavy||!!phys.isHeli;
    for(const mesh of casters)mesh.castShadow=!value||flyer;
  }
  function draw(inside,distance2,jumping){
    if(cabin){
      cabin.deck.visible=!plane.wreckCore&&distance2<135*135;
      cabin.instruments.visible=inside||distance2<12*12;
    }
    if(jumping||loose)return;
    harness.visible=distance2<135*135;
    head.visible=!inside;
    if(cabin){
      const legs=inside||distance2<22*22;
      pilot.showLegs?.(legs);
      for(const {thigh} of sides)thigh.visible=legs;
    }
  }
  // Two-link arm solve, in shoulder space. The elbow pole points outwards
  // and down, keeping the wrist on the moving grip through the full stroke.
  const target=new T.Vector3(),elbow=new T.Vector3(),pole=new T.Vector3();
  const wrist=new T.Vector3(0,-.302,-.014),rest=wrist.clone().normalize();
  const upper=.293,lower=wrist.length();
  function hold({sign,arm,fore},grip,shift){
    target.copy(grip);target.x-=shift;
    target.divideScalar(harness.scale.x).applyQuaternion(inv).sub(arm.position);
    const length=T.MathUtils.clamp(target.length(),.052,upper+lower-.001);
    const reach=(upper*upper-lower*lower+length*length)/(2*length);
    dir.copy(target).normalize();
    pole.set(sign*.44,-1,flyer?-.28:.14).applyQuaternion(inv);
    pole.addScaledVector(dir,-pole.dot(dir)).normalize();
    elbow.copy(dir).multiplyScalar(reach).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-reach*reach)));
    arm.quaternion.setFromUnitVectors(down,dir.copy(elbow).normalize());
    dir.subVectors(target,elbow).normalize().applyQuaternion(local.copy(arm.quaternion).invert());
    fore.quaternion.setFromUnitVectors(rest,dir);
  }
  function pose(){
    const bank=T.MathUtils.clamp((input.rollSm||0)+.55*(input.yawSm||0),-1,1);
    const pitch=input.pitchSm||0,shift=flyer?.025*bank:0;
    const pedal=input.yawSm||0;
    const lean=phys.isHeli?.034*phys.angVel.x:0;
    harness.position.copy(seat);harness.position.x+=shift;
    body.rotation.set(flyer?-1.42:.086+lean,-.035*bank,-.06*bank,'ZXY');
    head.rotation.set((flyer?1.16:-.075)-.1*pitch,-.36*bank,.052*bank);
    pilot.fitHose?.();
    eye.set(0,.067,-.089).applyQuaternion(head.quaternion).add(head.position)
      .applyQuaternion(body.quaternion).multiplyScalar(harness.scale.x).add(harness.position);
    inv.copy(body.quaternion).invert();
    cabin?.update(pitch,phys.isHeli?input.rollSm:bank,phys.throttle||0,pedal);
    for(const side of sides){
      const {sign:s,thigh,shin,shoe}=side;
      hold(side,(cabin?.hands||flyerGrips)[s<0?0:1],shift);
      if(phys.isHeli){
        thigh.rotation.set(1.63-.046*s*pedal-lean,0,s*.14);
        shin.rotation.set(-1.04+.136*s*pedal,0,0);
        shoe.rotation.set(-.84-.09*s*pedal,0,0);
        continue;
      }
      thigh.rotation.set(flyer?-.165:1.478,0,s*(flyer?.04:.137));
      shin.rotation.set(flyer?-.065:-1.044+.065*s*(input.yawSm||0),0,0);
      shoe.rotation.set(flyer?-.98:-.655,0,0);
    }
    // Only the Flyer exposes the whole suit to the slipstream.
    pilot.fitSuit?.(fabricTime,flyer?phys.airspeed:0);
  }
  function reset(){
    loose=false;fabricTime=0;
    plane.group.add(harness);
    seated(true);
    harness.visible=true;
    harness.quaternion.identity();
    pose();
  }
  function depart(rig){
    rig.add(harness);
    seated(false);
    harness.position.setScalar(0);harness.quaternion.identity();
    harness.visible=true;
  }
  const omega=new T.Vector3();
  function release(hit,velocity,angular){
    if(loose||harness.parent!==plane.group||!hit)return;
    // The impact may occur between renders. Sample the live aircraft pose.
    plane.group.position.copy(phys.pos);plane.group.quaternion.copy(phys.quat);
    detach(phys.pos,hit,velocity,omega.copy(angular).applyQuaternion(phys.quat));
  }
  function land(rig,hit,velocity,spin){
    if(loose||harness.parent!==rig)return;
    detach(rig.position,hit,velocity,omega.copy(spin).applyQuaternion(rig.quaternion));
  }
  function detach(centre,hit,velocity,spin){
    harness.updateWorldMatrix(true,true);
    const sample=(node,part)=>node.p.setFromMatrixPosition(part.matrixWorld);
    sample(fall.hip,body);
    fall.chest.p.set(0,.37,0).applyMatrix4(body.matrixWorld);
    fall.head.p.set(0,.04,-.024).applyMatrix4(head.matrixWorld);
    for(let i=0;i<2;i++){
      const n=fall.sides[i],s=sides[i];
      sample(n.shoulder,s.arm);sample(n.elbow,s.fore);sample(n.hand,s.hand);
      sample(n.socket,s.thigh);sample(n.knee,s.shin);sample(n.boot,s.shoe);
    }
    fall.launch(centre,velocity,spin,hit,harness.scale.x);
    scene.add(harness);loose=true;
    seated(false);
    harness.position.copy(fall.hip.p);harness.quaternion.identity();
    harness.visible=true;
    fit();
  }
  function aim(part,start,end,parentInverse){
    dir.subVectors(end.p,start.p).normalize().applyQuaternion(parentInverse);
    part.quaternion.setFromUnitVectors(down,dir);
  }
  function fit(){
    harness.position.copy(fall.hip.p);
    x.subVectors(fall.sides[1].shoulder.p,fall.sides[0].shoulder.p).normalize();
    y.subVectors(fall.chest.p,fall.hip.p).normalize();
    z.crossVectors(x,y).normalize();x.crossVectors(y,z).normalize();
    body.quaternion.setFromRotationMatrix(rot.makeBasis(x,y,z));
    inv.copy(body.quaternion).invert();
    dir.subVectors(fall.head.p,fall.chest.p).normalize().applyQuaternion(inv);
    head.quaternion.setFromUnitVectors(up,dir);
    pilot.fitHose?.();
    for(let i=0;i<2;i++){
      const n=fall.sides[i],s=sides[i];
      aim(s.arm,n.shoulder,n.elbow,inv);
      aim(s.fore,n.elbow,n.hand,local.copy(s.arm.quaternion).invert().multiply(inv));
      aim(s.thigh,n.socket,n.knee,inv);
      aim(s.shin,n.knee,n.boot,local.copy(s.thigh.quaternion).invert().multiply(inv));
      s.shoe.rotation.set(-.18,0,0);
    }
    pilot.fitSuit?.(fabricTime,fall.asleep?0:fall.chest.v.length());
  }
  function update(dt,wind=phys.wind){
    fabricTime+=dt;
    if(loose){
      if(fall.asleep)return;
      fall.advance(dt,wind);
      fit();
    }else if(!phys.crashed&&harness.parent===plane.group)pose();
  }
  return {reset,depart,update,release,land,draw,eye,get contacts(){return loose?fall.nodes:null;},
    get loose(){return loose;},get asleep(){return loose&&fall.asleep;}};
}
