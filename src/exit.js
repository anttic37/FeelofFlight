import * as T from 'three';
import {makeSeat} from './cockpit.js';

const {smoothstep}=T.MathUtils;
const up=new T.Vector3(0,1,0);

// The exit and loose props use the same substeps as the jumper. Outward
// motion always starts in aircraft axes, even during a rolling manoeuvre.
export function makeExit(scene,plane,phys,kind,sound,fx,surfaceAt){
  const flyer=kind==='flyer',belly=kind==='b17',jet=kind==='harrier'||kind==='a10'||kind==='u2';
  const heli=kind==='xe285',eject=!flyer&&!belly&&!heli;
  const seat=eject?makeSeat(scene,jet):null;
  const roof=eject?(jet?plane.group.getObjectByName('Canopy'):plane.canopy):null;
  const axis=new T.Quaternion(),flat=new T.Quaternion(),tmp=new T.Vector3();
  const door=new T.Vector3(0,-.27,-.72);
  const delay=belly?.32:eject?.12:0,split=jet?.77:.68;
  const clearance=eject?split+.085:belly?.68:1.02;
  const props=[];
  let time=0,launched=false,released=false,glass=null,hidden=false;
  function loose(model,v,spin,drag){
    props.push({model,v:v.clone(),spin,drag,age:0});
  }
  function anchor(pos,v,remaining=0){
    if(belly)door.y=-.27-.65*smoothstep(time,.12,.32);
    pos.copy(door).applyQuaternion(phys.quat).add(phys.pos);
    v.crossVectors(phys.angVel,door).applyQuaternion(phys.quat).add(phys.vel);
    // Aircraft is already at frame end. Back up to the release substep.
    pos.addScaledVector(v,-remaining);
  }
  function begin(pos,v,g){
    time=0;launched=released=false;
    if(!belly)door.copy(plane.pilot.position);
    anchor(pos,v);axis.copy(phys.quat);
    g.seated=eject?1:0;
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
      tmp.set(6,15,5).applyQuaternion(axis).add(v);
      loose(glass,tmp,[2.8,.78,-3.3],.013);
    }
    sound.cue(belly?'hatch':eject?'release':'exit');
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
      if(time<delay&&!phys.crashed){anchor(pos,v,remaining-h);axis.copy(phys.quat);return;}
      anchor(pos,v,remaining);axis.copy(phys.quat);
      launched=true;
      if(eject){
        v.add(tmp.set(0,jet?23:19,0).applyQuaternion(axis));
        sound.cue('eject');
      }else if(belly){
        v.add(tmp.set(.48,-4.6,0).applyQuaternion(axis));
        sound.cue('exit');
      }else{
        v.add((heli?tmp.set(-3.65,-1.7,-.3):tmp.set(-2.6,-.64,-2.8)).applyQuaternion(axis));
        g.fallRoll=-2.4;g.spin=-.56;
      }
    }
    if(eject&&!released){
      if(time<.34&&Math.floor(time*45)!==Math.floor((time-h)*45))
        fx.pulseMist(tmp.set(0,-.28,0).applyQuaternion(axis).add(pos),v);
      if(time>=split){
        released=true;
        seat.position.copy(pos);
        loose(seat,tmp.set(-2.6,-2.4,4).applyQuaternion(axis).add(v),[3.5,-1.24,2.7],.008);
        v.add(tmp.set(1.05,1.43,-1.8).applyQuaternion(axis));
        sound.cue('release');
      }
    }
    g.seated=eject?1-smoothstep(time,split,split+.52):0;
    g.tipOut=flyer?1-smoothstep(time,.18,1.05):0;
    g.hatch=belly?1-smoothstep(time,delay+.16,delay+.88):0;
  }
  function pose(rig,g,ended){
    flat.setFromAxisAngle(up,g.heading);
    const align=eject?smoothstep(time,split,split+.55):smoothstep(time,delay+.07,delay+.78);
    rig.quaternion.copy(axis).slerp(flat,ended?1:align);
    if(seat&&!released){seat.position.copy(rig.position);seat.quaternion.copy(rig.quaternion);}
  }
  function dropSeat(velocity){
    if(!seat||released)return;
    released=true;
    loose(seat,tmp.copy(velocity).addScaledVector(up,1.5),[2,.8,-1.7],.014);
  }
  function reset(){
    if(hidden)roof.visible=true;
    hidden=false;
    if(seat)seat.visible=false;
    if(glass)glass.visible=false;
    if(belly)for(const {door} of plane.doors)door.rotation.z=0;
    props.length=0;time=0;launched=released=false;
  }
  return {begin,advance,pose,reset,dropSeat,get attached(){return !launched;},
    get clear(){return time>=clearance;},
    get label(){return eject?'EJECTION':heli?'SIDE EXIT':belly?'BELLY HATCH':'ROLL OUT';},
    get seatAttached(){return eject&&!released&&seat.visible;}};
}
