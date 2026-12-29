import * as T from 'three';
import {makeSeat} from './cockpit.js';

const {smoothstep}=T.MathUtils;
const up=new T.Vector3(0,1,0);

// Game timings (seconds) and velocity increments (m/s). The Mustang
// keeps its fictional retrofit. The others use a powered second stage.
const seats={
  b52:     {delay:.19,kick:15,boost:14,burn:.25,tilt:.05,split:1.04,glass:-1},
  a10:     {delay:.135,kick:13,boost:16,burn:.21,tilt:.09,split:.83,glass: 1},
  harrier: {delay:.085,kick:16,boost:15,burn:.16,tilt:.04,split:.65,glass:-1},
  x15:     {delay:.12, kick:15,boost:12,burn:.19,tilt:.08,split:.86,glass:1},
  u2:      {delay:.17, kick:12,boost:14,burn:.27,tilt:.13,split:1.04,glass:-1},
  mustang: {delay:.19, kick:19,boost:0, burn:0,  tilt:.15,split:.69,glass: 1}
};

// The exit and loose props use the same substeps as the jumper. Outward
// motion always starts in aircraft axes, even during a rolling manoeuvre.
export function makeExit(scene,plane,phys,kind,sound,fx,surfaceAt){
  const flyer=kind==='flyer',belly=kind==='b17',jet=kind==='b52'||kind==='harrier'||kind==='a10'||kind==='u2'||kind==='x15';
  const heli=kind==='xe285',eject=seats[kind];
  const seat=eject?makeSeat(scene,jet):null;
  // A short, tapered exhaust core stays on the bucket even at high
  // airspeed, between emissions from the world-space particle pool.
  let flame;
  if(jet){
    const hot=new T.MeshBasicMaterial({color:0xff9f42,transparent:true,
      blending:T.AdditiveBlending,depthWrite:false,toneMapped:false});
    flame=new T.Group();flame.position.set(0,-.315,.17);seat.add(flame);
    const cone=new T.ConeGeometry(.068,1,10);
    for(const s of [-1,1]){
      const tip=new T.Mesh(cone,hot);
      tip.rotation.x=Math.PI;tip.position.set(.147*s,-.5,0);
      flame.add(tip);
    }
    flame.visible=false;
  }
  const roof=eject?(jet?plane.group.getObjectByName('Canopy'):plane.canopy):null;
  const axis=new T.Quaternion(),flat=new T.Quaternion(),tmp=new T.Vector3();
  const door=new T.Vector3(),start=new T.Vector3(),rail=new T.Vector3();
  const delay=eject?.delay??(belly?.54:heli?.35:0);
  let split=0,clearance=0;
  const props=[];
  let time=0,launched=false,released=false,glass=null,hidden=false;
  function loose(model,v,spin,drag){
    props.push({model,v:v.clone(),spin,drag,age:0});
  }
  function anchor(pos,v,remaining=0){
    if(belly){
      // Move aft inside the fuselage, then drop between the bay doors.
      door.set(0,-.24,-.72).lerp(start,1-smoothstep(time,0,.37));
      door.y-=.83*smoothstep(time,.33,delay);
    }else if(heli){
      // Pivot out through the open port arch. Clear the sill and the
      // wide skid before allowing gravity to take the jumper down.
      const reach=smoothstep(time,0,delay);
      door.copy(start);
      door.x-=.93*reach;
      door.y+=.12*Math.sin(Math.PI*reach);
      door.z-=.06*reach;
    }
    pos.copy(door).applyQuaternion(phys.quat).add(phys.pos);
    v.crossVectors(phys.angVel,door).applyQuaternion(phys.quat).add(phys.vel);
    // Aircraft is already at frame end. Back up to the release substep.
    pos.addScaledVector(v,-remaining);
  }
  function begin(pos,v,g){
    time=0;launched=released=false;
    door.copy(plane.pilot.position);start.copy(door);
    // At low altitude shorten the ride, but never open on the rails.
    const height=phys.pos.y-Math.max(0,surfaceAt(phys.pos.x,phys.pos.z).h);
    const room=smoothstep(height+Math.min(0,phys.vel.y)*.65,14,115);
    split=eject?T.MathUtils.lerp(delay+eject.burn+.15,eject.split,room):0;
    clearance=eject?split+.085:belly?delay+.35:heli?delay+.49:1.02;
    anchor(pos,v);axis.copy(phys.quat);
    g.seated=eject||heli?1:0;
    g.tipOut=flyer?1:0;
    g.hatch=belly?1:0;
    if(seat)seat.visible=true;
    if(roof&&roof.visible&&plane.group.getObjectById(roof.id)){
      // Share the authored glazing geometry and materials. Rotate about
      // the glass centre, independent of the aircraft's own rig origin.
      if(!glass){
        glass=new T.Group();glass.name='Released glazing';
        glass.add(roof.clone(true));scene.add(glass);
      }
      const replica=glass.children[0];
      roof.updateWorldMatrix(true,true);
      new T.Box3().setFromObject(roof,true).getCenter(glass.position);
      glass.quaternion.copy(axis);
      glass.updateMatrixWorld(true);
      replica.matrixAutoUpdate=false;
      replica.matrix.copy(glass.matrixWorld).invert().multiply(roof.matrixWorld);
      replica.matrixWorldNeedsUpdate=true;
      glass.visible=hidden=true;roof.visible=false;
      fx.seatBurst(pos,v,axis,true,jet?1:.72);
      sound.cue('squib',0,jet?1:.72);
      tmp.set(9*eject.glass,19,7).applyQuaternion(axis).add(v);
      loose(glass,tmp,[2.8,.78,-3.3],.013);
    }
    sound.cue(belly?'hatch':eject||heli?'release':'exit');
  }
  function advance(h,g,pos,v,wind,ended,remaining){
    time+=h;
    if(belly&&!phys.crashed&&time<2.1){
      const open=smoothstep(time,0,.30)*(1-smoothstep(time,1.18,2.04));
      for(const {door,s} of plane.doors)door.rotation.z=s*Math.max(Math.abs(door.rotation.z),open*1.49);
    }
    for(let i=props.length-1;i>=0;i--){
      const p=props[i],m=p.model;
      tmp.subVectors(p.v,wind);
      p.v.addScaledVector(tmp,-Math.min(.5,p.drag*tmp.length()*h));
      p.v.y-=9.81*h;m.position.addScaledVector(p.v,h);
      m.rotateX(p.spin[0]*h);m.rotateY(p.spin[1]*h);m.rotateZ(p.spin[2]*h);
      if((p.age+=h)>6||m.position.y<Math.max(0,surfaceAt(m.position.x,m.position.z).h)+.18){
        m.visible=false;props.splice(i,1);
      }
    }
    if(ended){if(seat&&!released)seat.visible=false;return;}
    if(!launched){
      if(heli)g.seated=1-.56*smoothstep(time,.18,delay);
      if(time<delay&&!phys.crashed){anchor(pos,v,remaining-h);axis.copy(phys.quat);return;}
      anchor(pos,v,remaining);axis.copy(phys.quat);
      launched=true;
      if(eject){
        fx.seatBurst(pos,v,axis,false,jet?1:.74);
        sound.cue('charge',0,jet?1:.74);
        rail.set(0,1,eject.tilt).normalize().applyQuaternion(axis);
        v.addScaledVector(rail,eject.kick);
        sound.cue(jet?'eject':'rail');
      }else if(belly){
        v.add(tmp.set(.48,-4.6,0).applyQuaternion(axis));
        sound.cue('exit');
      }else if(heli){
        v.add(tmp.set(-3.9,-1.15,-.65).applyQuaternion(axis));
        g.fallRoll=-1.64;g.spin=-.38;
        sound.cue('exit');
      }else{
        v.add(tmp.set(-2.6,-.64,-2.8).applyQuaternion(axis));
        g.fallRoll=-2.4;g.spin=-.56;
      }
    }
    if(eject&&!released){
      const t=time-delay;
      if(jet){
        // Integrate the burn over the exact part of the substep it covers.
        const ignition=.045;
        const thrust=smoothstep(t,ignition,ignition+eject.burn);
        v.addScaledVector(rail,eject.boost*(thrust-smoothstep(t-h,ignition,ignition+eject.burn)));
        if(t>=ignition&&t-h<ignition)sound.cue('booster',0,eject.boost/16);
        flame.visible=t>=ignition&&thrust<1;
        flame.scale.y=(.82+.13*Math.sin(t*173))*(1-thrust*thrust);
        if(t>=0&&thrust<1&&Math.floor(t*75)!==Math.floor((t-h)*75))
          fx.seatBlast(tmp.copy(pos).addScaledVector(rail,-.37),v,rail,1-.48*thrust);
      }else if(t<.12&&Math.floor(t*42)!==Math.floor((t-h)*42)){
        fx.pulseMist(tmp.copy(pos).addScaledVector(rail,-.3),v);
      }
      if(time>=split){
        released=true;
        seat.position.copy(pos);seat.quaternion.copy(axis);
        loose(seat,tmp.set(-2.6,-2.4,4).applyQuaternion(axis).add(v),[3.5,-1.24,2.7],.008);
        v.add(tmp.set(1.05,1.43,-1.8).applyQuaternion(axis));
        sound.cue('release');
      }
    }
    g.seated=eject?1-smoothstep(time,split,split+.52):heli?.44*(1-smoothstep(time,delay,delay+.36)):0;
    g.tipOut=flyer?1-smoothstep(time,.18,1.05):0;
    g.hatch=belly?1-smoothstep(time,delay+.16,delay+.88):0;
  }
  function pose(rig,g,ended){
    flat.setFromAxisAngle(up,g.heading);
    const align=eject?smoothstep(time,split,split+.55):smoothstep(time,delay+.07,delay+.78);
    rig.quaternion.copy(axis).slerp(flat,ended?1:align);
    if(heli&&!ended){
      const turn=smoothstep(time,0,.27)*(1-smoothstep(time,delay,delay+.56));
      rig.rotateY(1.48*turn);
      rig.rotateX(-.24*turn);
    }
    if(seat&&!released){seat.position.copy(rig.position);seat.quaternion.copy(rig.quaternion);}
  }
  function dropSeat(velocity){
    if(!seat||released)return;
    if(flame)flame.visible=false;
    released=true;
    loose(seat,tmp.copy(velocity).addScaledVector(up,1.5),[2,.8,-1.7],.014);
  }
  function reset(){
    if(hidden)roof.visible=true;
    hidden=false;
    if(seat)seat.visible=false;
    if(flame)flame.visible=false;
    if(glass)glass.visible=false;
    if(belly)for(const {door} of plane.doors)door.rotation.z=0;
    props.length=0;time=0;launched=released=false;
  }
  return {begin,advance,pose,reset,dropSeat,get attached(){return !launched;},
    get clear(){return launched&&time>=clearance&&(!seat||released);},
    get cameraSide(){return eject?-eject.glass:1;},
    get shock(){
      if(!seat||released)return 0;
      const t=time-delay;
      return t<0?.35*Math.exp(-32*time):Math.exp(-10*t)*Math.cos(49*t);
    },
    get phase(){
      if(!launched)return heli?'DOOR':belly?'BAY':'CANOPY';
      if(seat&&!released)return jet&&time-delay<.045+eject.burn?'LAUNCH':'COAST';
      return this.clear?'CLEAR':'SEPARATING';
    },
    get label(){return eject?'EJECTION':heli?'SIDE EXIT':belly?'BELLY HATCH':'ROLL OUT';},
    get seatAttached(){return !!seat&&!released&&seat.visible;}};
}
