import {Vector3,Quaternion,MathUtils} from 'three';

// Arcade shock front. One simulation clock for the aircraft and visible ring.
export const waveRadius=t=>40+945*(1-Math.exp(-1.22*t));
export const waveArrival=distance=>-Math.log(Math.min(1,Math.max(.001,(985-distance)/945)))/1.22;
export function createBlastWave(){
  const center=new Vector3(),out=new Vector3(),local=new Vector3(),inverse=new Quaternion();
  let age=-1,spent=false,kick=0;
  function reset(){age=-1;spent=false;kick=0;}
  function start(point){reset();center.copy(point);age=0;}
  function advance(dt,plane){
    if(age<0)return 0;
    age+=dt;
    if(spent||age>6)return 0;
    out.subVectors(plane.pos,center);
    const distance=out.length();
    if(distance>waveRadius(age))return 0;
    spent=true;
    if(plane.crashed||plane.grounded||!plane.angVel)return 0;
    kick=1-MathUtils.smoothstep(distance,75,980);
    if(distance<.01)out.set(0,1,0);
    else out.multiplyScalar(1/distance);
    local.copy(out).applyQuaternion(inverse.copy(plane.quat).invert());
    plane.vel.addScaledVector(out,37*kick);
    plane.vel.y+=7*kick;
    plane.angVel.x+=kick*(.48*local.z+.32*local.y);
    plane.angVel.z-=kick*(1.16*local.x+.24*local.y);
    plane.angVel.y+=kick*.22*local.x;
    if(distance<300&&!plane.airDamageExhausted)plane.pendingAirDamage=true;
    return kick;
  }
  return {start,advance,reset,center,get age(){return age;},get kick(){return kick;}};
}
