// The pilot lets go. Surface offsets relax from their last positions,
// then a small, persistent trim imbalance winds up a descending turn.
// Only controls change here. Flight dynamics, damage and collisions stay live.
export class Unpiloted {
  constructor(){
    this.brake=false;
    this.wingFlexSm=0;
  }
  release(phys,input,random=Math.random){
    this.elapsed=0;
    this.startRoll=input.rollSm;
    this.startPitch=input.pitchSm;
    this.startYaw=input.yawSm;
    this.power=input.throttle;
    this.boost=input.overdrive;
    this.flightMotion=input.flightMotion;
    this.delay=.65+1.25*random();
    this.duration=(phys.isHeavy?8:5)+3*random();
    this.side=(random()<.5?-1:1)*(.78+.46*random());
    this.nose=(phys.isFlyer ? .12 : .019)*(.8+.55*random());
    this.rollBias=this.side*(phys.isHeavy ? .175 : phys.isFlyer ? .088 : .049);
    this.phase=6.28*random();
    this.step(0);
  }
  step(dt){
    this.elapsed+=dt;
    const t=this.elapsed;
    const loose=Math.exp(-4.3*t);
    const u=Math.min(1,Math.max(0,(t-this.delay)/this.duration));
    const drift=u*u*(3-2*u);
    const flutter=Math.sin(.66*t+this.phase);
    this.pitchSm=this.pitch=this.startPitch*loose-this.nose*drift*(1+.14*flutter);
    this.rollSm=this.roll=this.startRoll*loose+this.rollBias*drift*(1+.21*flutter);
    this.yawSm=this.yaw=this.startYaw*loose+this.side*.026*drift;
    this.throttle=this.power*(1-.78*drift);
    this.overdrive=this.boost*Math.exp(-t);
  }
}
