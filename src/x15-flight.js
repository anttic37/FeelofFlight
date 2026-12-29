import {FlightModel,densityRatio} from './physics.js';
import {MathUtils} from 'three';

const {clamp,smoothstep,damp}=MathUtils;
const DRY=6350, LOAD=9050, BURN=86, SPEED=224, HEIGHT=13716;
const gravity=h=>9.81*(6371000/(6371000+Math.max(0,h)))**2;
function soundSpeed(h){
  const t=h<11000?288.15-.0065*h:h<20000?216.65:h<47000?216.65+.002*(h-20000):
    Math.max(188,270.65-.0024*(h-47000));
  return Math.sqrt(401.87*t);
}

// Control augmentation commands body rates. Only aerodynamic forces, weight
// and actual thrust move the centre of mass, even during the assisted climb.
export class X15Flight extends FlightModel {
  constructor(surface){
    super(surface);
    this.isJet=this.isX15=true;
    this.wingArea=18.6;
    this.maxThrust=253500;
    this.inertia.set(86500,88000,8200);
  }
  reset(){
    this.resetTo({x:0,z:8100,y:HEIGHT,yaw:0,speed:SPEED,grounded:false,gearDown:false});
    this.attached=this.assist=true;
    this.fuel=LOAD;this.mass=DRY+LOAD;
    this.speed=this.airspeed=SPEED;
    this.mach=SPEED/soundSpeed(HEIGHT);
    this.equivalentSpeed=SPEED*Math.sqrt(densityRatio(HEIGHT));
  }
  resetTo(start){
    super.resetTo(start);
    this.time=this.heat=this.rcs=this.mach=this.brakes=this.throttle=this.fuel=0;
    this.mass=DRY;
    this.wind.set(0,0,0);
    this.quat.setFromEuler(this._tmp.e.set(start.grounded?this.stancePitch:0,start.yaw,0,'YXZ'));
    this.equivalentSpeed=this.airspeed=this.speed;
    this.remainder=0;
    this.warp=1;
    this.attached=this.assist=this.ignition=this.lit=this.justLit=this.sonic=false;
    this.releaseTime=Infinity;
    this.field=null;
    this.peak=start.y||0;
    this.peakMach=0;
    this.trimAlpha=.09;
  }
  align(r){
    if(!r)return;
    // Calibrated 120 Hz full-burn range to the threshold, corrected for field elevation.
    const back=527903+r.length/2-5.52*r.elev;
    this.pos.set(r.x+back*r._s,HEIGHT,r.z+back*r._c);
    this.quat.setFromEuler(this._tmp.e.set(0,r.heading,0,'YXZ'));
    this.vel.set(-SPEED*r._s,0,-SPEED*r._c);
    this.field=r;
  }
  get canWarp(){return this.assist&&!this.attached&&!this.crashed&&!this.fuel&&this.pos.y>5000;}
  get fuelFraction(){return this.fuel/LOAD;}
  get phase(){
    if(this.crashed)return 'IMPACT';
    if(this.grounded)return 'SKIDS';
    if(this.attached)return 'B-52  ·  SPACE RELEASE';
    if(this.releaseTime<.85)return 'SEPARATION';
    if(this.lit)return this.assist?'BOOST AUTO':'BOOST';
    if(!this.engineHealth||!this.surfaces.propeller)return 'ENGINE OUT';
    if(this.fuel>0)return 'COAST  ·  SPACE IGNITE';
    const stage=this.pos.y>35000?(this.vel.y>0?'COAST':'ENTRY'):'GLIDE';
    return stage+(this.assist?' AUTO':'')+(this.canWarp?' · U '+this.warp+'×':'');
  }
  primary(){
    if(this.crashed||this.grounded||!this.fuel||!this.engineHealth||!this.surfaces.propeller)return false;
    if(this.attached){
      this.attached=false;
      this.releaseTime=0;
      this.vel.y=-1.7;
      this.ignition=true;
    }else if(this.releaseTime>=.85){
      this.ignition=!this.ignition;
      if(!this.ignition)this.assist=false;
    }
    return true;
  }
  toggleGear(){
    if(!this.attached&&!this.gearDown&&this.equivalentSpeed<145&&this.mach<.85){
      if(this.pos.y-(this.field?.elev||0)>=180)this.assist=false;
      super.toggleGear();
    }
  }
  setFlaps(n){if(!this.attached&&this.equivalentSpeed<150&&this.mach<.85){this.assist=false;super.setFlaps(n);}}
  update(dt,c){
    if(this.crashed||dt<=0)return;
    this.time+=dt;
    if(this.attached){
      // Hold the launch station until release so a player reading the
      // controls does not drift past the fixed downrange recovery site.
      return;
    }
    this.releaseTime+=dt;
    const h=this.pos.y,t=this._tmp,s=this.surfaces;
    const pitch=c.pitch||0,roll=c.roll||0,yaw=c.yaw||0;
    if(c.brake||(this.fuel>0&&c.throttle<.999)||Math.max(Math.abs(pitch),Math.abs(yaw),Math.abs(roll))>.045)this.assist=false;
    if(this.assist&&!this.fuel&&this.field&&h-this.field.elev<180&&!this.gearDown)this.toggleGear();
    this.gearTransit=Math.min(this.gearDown?1:0,this.gearTransit+dt*.72);
    this.flapTransit+=clamp(this.flapSetting*.5-this.flapTransit,-dt*.7,dt*.7);
    const alt=h-(this.field?.elev||0);
    const autoBrake=this.grounded?1:this.assist&&!this.fuel&&this.vel.y<0?smoothstep(this.equivalentSpeed,Math.min(208,93+alt*.036),Math.min(310,125+alt*.05)):0;
    this.brakes=damp(this.brakes,c.brake?1:autoBrake,4,dt);
    if(this.grounded){
      const v=Math.max(0,this.speed-dt*(7.2+6*this.brakes+this.speed*.027));
      this._gYaw-=dt*yaw*.18*Math.min(1,v/12);
      this._gPitch=damp(this._gPitch,this.stancePitch,3,dt);
      this.quat.setFromEuler(t.e.set(this._gPitch,this._gYaw,0,'YXZ'));
      this.vel.set(-Math.sin(this._gYaw)*v,0,-Math.cos(this._gYaw)*v);
      this.pos.addScaledVector(this.vel,dt);
      const ground=this.surfaceAt(this.pos.x,this.pos.z);
      this.pos.y=Math.max(0,ground.h)+this.groundHeight();
      this.onRunwaySurface=ground.type==='runway';
      if(ground.type==='water')this.crashed='water';
      this.speed=this.airspeed=this.equivalentSpeed=v;this.mach=v/340;
      this.gLoad=1;
      return;
    }

    const active=this.ignition&&this.releaseTime>=.85&&this.fuel>0&&s.propeller&&this.engineHealth>0;
    if(active&&!this.lit)this.justLit=true;
    this.lit=!!active;
    this.throttle=active?damp(this.throttle,clamp(c.throttle??1,.4,1),10,dt):0;
    this.updateBoost(dt,active?c.overdrive:0);
    if(!this.engineHealth||!s.propeller){
      this.lit=this.ignition=this.assist=false;
      this.throttle=0;
    }
    // Burner flow and thrust use the same delivered power, including the
    // last fractional simulation step before propellant exhaustion.
    if(this.enginePower*dt*LOAD/BURN>this.fuel)this.throttle=this.fuel*BURN/(LOAD*dt*this.powerFactor);
    this.fuel=Math.max(0,this.fuel-this.enginePower*dt*LOAD/BURN);
    if(this.fuel<.001)this.fuel=0;
    this.mass=DRY+this.fuel;
    const g=gravity(h),sigma=densityRatio(h);
    if(h<9000){
      this.sampleWind(this.altitude);
      if(this.assist)this.wind.set(0,0,0);
      this.wind.multiplyScalar(1-smoothstep(h,2000,9000));
    }else this.wind.set(0,0,0);
    const v=t.va.subVectors(this.vel,this.wind);
    const speed=this.airspeed=Math.max(.01,v.length());
    v.divideScalar(speed);
    this.equivalentSpeed=speed*Math.sqrt(sigma);
    this.mach=speed/soundSpeed(h);
    this.peakMach=Math.max(this.peakMach,this.mach);
    this.peak=Math.max(this.peak,h);
    const q=.6125*sigma*speed*speed,load=q*this.wingArea/this.mass;
    const thrust=this.enginePower*this.maxThrust/this.mass;
    const f=t.v.set(0,0,-1).applyQuaternion(this.quat);
    const up=t.v2.set(0,1,0).applyQuaternion(this.quat);
    const right=t.v3.crossVectors(f,up);
    const alpha=this.aoa=Math.atan2(-v.dot(up),v.dot(f));
    const slip=Math.asin(clamp(v.dot(right),-1,1));
    const aerodynamic=smoothstep(q,60,1850);
    this.rcs=1-aerodynamic;
    const wings=(s.wingPort+s.wingStarboard)*.5;
    const tail=(s.stabilizerPort+s.stabilizerStarboard)*.5;
    const slope=4.05-1.6*smoothstep(this.mach,.65,2.4);
    const bias=.045+.29*this.flapTransit;
    const stall=smoothstep(Math.abs(alpha),.28,.54);
    const cl=clamp(slope*alpha+bias,-1.05,1.35)*(1-stall)+stall*.6*Math.sin(alpha*2);
    const wave=smoothstep(this.mach,.75,1.15)*(1-.67*smoothstep(this.mach,1.2,3));
    const cd=.034+.049*wave+.19*cl*cl+.31*this.brakes+.065*this.gearTransit+.049*this.flapTransit
      +.85*stall*Math.sin(alpha)**2+.47*Math.sin(slip)**2+.22*(1-wings);
    const lift=load*cl*wings;
    this.gLoad=lift/g;
    this.stallMargin=smoothstep(Math.abs(alpha),.21,.34)*aerodynamic;
    this.stalled=this.stallMargin>.86&&q>800;
    // Rotation about the velocity vector does not create lift in vacuum.
    const acc=t.force.copy(f).multiplyScalar(thrust).addScaledVector(v,-load*cd);
    const normal=t.torque.copy(up).addScaledVector(v,-v.dot(up)).normalize();
    acc.addScaledVector(normal,lift);
    const lateral=-load*slip*(.32+.54*s.fin);
    acc.addScaledVector(right,lateral);
    acc.y-=g;
    const rate=acc.dot(normal)/speed;
    const flightPath=Math.asin(clamp(v.y,-1,1));
    // Limit alpha and load during the pull-up. Ease off as the flight
    // path approaches the selected zoom angle, then follow the ballistic arc.
    const authority=Math.max(1,load*slope*wings+thrust);
    const trim=clamp((g*normal.y-load*bias)/authority,-.11,.16);
    let demand=clamp(trim+pitch*.26,-.23,.32);
    if(this.assist){
      const requested=clamp((.645-flightPath)*1.3,-.08,.115);
      demand=this.lit?clamp(trim+requested*speed/authority,-.04,.26):
        this.fuel>0?0:trim*aerodynamic;
      if(!this.fuel&&this.vel.y<0){
        // Keep a positive entry angle of attack until the dive flattens.
        const agl=h-(this.field?.elev||0);
        const flare=1-smoothstep(agl,24,76);
        const pull=clamp((-flightPath-Math.min(.18,.115+alt*.00004)+.092*flare)*speed*(.12+.52*flare),0,4.6*g);
        demand=clamp(trim+pull/authority,0,.255)*aerodynamic;
      }
    }
    this.trimAlpha=damp(this.trimAlpha,demand,5,dt);
    const spin=this.angVel;
    const pitchRate=rate+clamp((this.trimAlpha-alpha)*2.65,-.67,.67);
    const yawRate=lateral/speed*-1+clamp(yaw*-.32-slip*2.7,-.58,.58);
    const rcsPitch=this.assist?rate-alpha*.8:pitch*.42;
    spin.x=damp(spin.x,pitchRate*aerodynamic*tail+rcsPitch*this.rcs,5,dt);
    spin.y=damp(spin.y,yawRate*aerodynamic*s.fin-yaw*.33*this.rcs,4,dt);
    spin.z=damp(spin.z,-roll*(aerodynamic*1.72*tail+.82*this.rcs)
      +(s.wingStarboard-s.wingPort)*clamp(lift*.24,-3,3),4.6,dt);
    const w=spin.length();
    if(w>1e-8)this.quat.multiply(t.q.setFromAxisAngle(t.v.copy(spin).divideScalar(w),dt*w)).normalize();
    this.vel.addScaledVector(acc,dt);
    this.pos.addScaledVector(this.vel,dt);
    this.speed=this.vel.length();

    // Heat lags peak speed. Dense-air dives and high-g pulls can shed parts.
    this.heat=damp(this.heat,Math.sqrt(sigma)*(speed/800)**3,.09,dt);
    const ratio=Math.max(q/76000,this.heat/1.45,this.mach/6.85);
    this.overspeed=clamp((ratio-.89)*4,0,1);
    this.overG=clamp((Math.abs(this.gLoad)-6)/3,0,1);
    this.damageCooldown=Math.max(0,this.damageCooldown-dt);
    this.speedStress=clamp(this.speedStress+dt*(ratio>1?ratio-.91:-.22),0,1);
    this.stress=clamp(this.stress+dt*(this.overG>0?this.overG:-.25),0,1);
    this.speedFailureDue=this.speedStress>=1;
    this.pendingAirDamage=this.stress>=1;
    if(this.pendingAirDamage)this.stress=0;
    if(!this.canWarp)this.warp=1;
    if(h>5000)return;
    const ground=this.surfaceAt(this.pos.x,this.pos.z);
    const floor=Math.max(0,ground.h)+this.groundHeight();
    if(this.pos.y>floor)return;
    const sink=-this.vel.y;
    if(ground.type==='water')this.crashed='hit the water';
    else if(this.gearTransit<.95)this.crashed='skids retracted';
    else if(sink>7||this.speed>121||Math.abs(right.y)>.19||up.y<.96)this.crashed='hard landing';
    else{
      this.grounded=true;
      this.ignition=this.lit=this.stalled=false;
      this.throttle=this.stallMargin=0;
      this.updateBoost(dt,0);
      this.justTouchedDown=Math.max(0,sink);
      this._gYaw=Math.atan2(-this.vel.x,-this.vel.z);
      this._gPitch=flightPath+alpha;this.brakes=1;
      this.angVel.set(0,0,0);
      this.pos.y=floor;
      this.vel.y=0;
      this.onRunwaySurface=ground.type==='runway';
    }
  }
}
