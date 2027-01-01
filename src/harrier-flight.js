import * as T from 'three';
import {FlightModel,densityRatio} from './physics.js';
import {speedLoad} from './overspeed.js';

const {clamp,damp,smoothstep}=T.MathUtils;
const g=9.81, rad=Math.PI/180;
// Effective lifting area, as in the other arcade jets. Fade this out
// above manoeuvring speed where the normal-load limit takes over.
const liftScale=v=>1+1.5*smoothstep(v,22,51)*(1-smoothstep(v,95,184));
const wingSlope=(base,v,vertical)=>base+(1-vertical)*smoothstep(v,40,80)*(1-smoothstep(v,115,220))*1.28;
const approach=(a,b,step)=>a+clamp(b-a,-step,step);

// Light AV-8B loadout. Controls request rates in flight and limited attitudes
// on the reaction jets. All modes integrate the same air-relative forces.
export class HarrierFlight extends FlightModel {
  constructor(surface){
    super(surface);
    this.isJet=this.isHarrier=true;
    this.mass=8350;
    this.maxThrust=104000;
    this.wingArea=22.61;
    this.clSlope=4.55;
    this.clBias=.19;
    this.inertia.set(65000,81000,15800);
    this.resetVector(false);
  }
  resetVector(vertical){
    this.vectorMode=vertical?'hover':'flight';
    this.nozzle=this.nozzleTarget=vertical?90:0;
    this.hoverAssist=false;
    this.rollingDeparture=false;
    this.thrust=this.surge=this.wash=this.vectorSpeed=0;
    this.hoverPower=Math.min(1,Math.sqrt(this.mass*g/(this.maxThrust*densityRatio(this.pos.y)**.72*.975)));
  }
  resetTo(options){
    super.resetTo(options);
    const vertical=this.grounded||!options.speed;
    this.resetVector(vertical);
    this.throttle=this.grounded?0:vertical?this.hoverPower:.56;
  }
  cruisePitch(speed,y=this.pos.y){
    const q=.6125*densityRatio(y)*speed*speed*this.wingArea*liftScale(speed);
    return (this.mass*g/q-this.clBias)/wingSlope(this.clSlope,speed,0);
  }
  get clearance(){
    return Math.max(0,this.altitude-this.groundHeight());
  }
  toggleVector(){
    this.vectorMode=this.vectorMode==='flight'||(this.vectorMode==='manual'&&this.nozzleTarget<45)?'hover':'flight';
  }
  update(dt,c){
    this.time+=dt;
    const t=this._tmp,v=this.vel,w=this.angVel,s=this.surfaces;
    const height=this.altitude;
    this.sampleWind(height);
    const sigma=densityRatio(this.pos.y);
    const air=t.va.copy(v).sub(this.wind),speed=air.length();
    const local=t.v.copy(air).applyQuaternion(t.q.copy(this.quat).invert());
    const forward=Math.max(0,-local.z);
    const pitch=t.e.setFromQuaternion(this.quat,'YXZ').x,bank=t.e.z,yaw=t.e.y;
    const sy=Math.sin(yaw),cy=Math.cos(yaw);
    const track=-sy*v.x-cy*v.z,drift=cy*v.x-sy*v.z;
    const weight=this.mass*g;
    const wing=(s.wingPort+s.wingStarboard)*.5;
    const tail=(s.stabilizerPort*s.elevatorPort+s.stabilizerStarboard*s.elevatorStarboard)*.5;
    this.gearTransit=approach(this.gearTransit,this.gearDown?1:0,dt/2.5);
    this.flapTransit=approach(this.flapTransit,this.flapSetting/2,dt/1.6);

    // Normal conversion has a lift-preserving intermediate stop. The manual
    // lever bypasses the schedule, including the over-centre braking range.
    this.hoverAssist=!!c.brake&&!this.grounded;
    // A brake tap in fast flight only borrows the nozzles. Latch hover
    // once the aircraft has actually slowed onto the jets, so releasing
    // Shift near a landing pad never commands forward flight.
    if(this.hoverAssist&&this.nozzle>=65&&speed<45)this.vectorMode='hover';
    if(!this.hoverAssist&&c.vector){
      if(this.vectorMode!=='manual')this.nozzleTarget=this.nozzle;
      this.vectorMode='manual';
      this.nozzleTarget=clamp(this.nozzleTarget+c.vector*44*dt,0,98);
    }
    const conversion=smoothstep(forward,25,81);
    if(this.vectorMode==='flight'){
      // Nose-up attitude adds to nozzle angle. Keep the thrust vector
      // tilted forward through conversion even with the stick pulled.
      const tilt=clamp(pitch/rad,0,16)*smoothstep(this.throttle,.94,.995);
      this.nozzleTarget=this.grounded?0:Math.min(this.nozzle,(58-tilt)*(1-conversion));
    }else if(this.vectorMode==='hover')this.nozzleTarget=90;
    const nozzleDemand=this.hoverAssist?90+clamp(track*1.1,-8,8):this.nozzleTarget;
    const old=this.nozzle;
    this.nozzle=approach(old,nozzleDemand,52*dt);
    this.vectorSpeed=Math.abs(this.nozzle-old)/dt;
    const angle=this.nozzle*rad,up=Math.sin(angle),aft=Math.cos(angle);
    const vertical=smoothstep(this.nozzle,12,78);
    const ground=1-smoothstep(height,1.3,15);
    const available=this.maxThrust*sigma**.72*s.propeller*(1-.025*up*up+.047*up*ground);
    this.aoa=Math.atan2(-local.y,Math.max(2,forward));
    const a=this.aoa,abs=Math.abs(a);
    const stall=smoothstep(abs,.25,.49);
    const reverse=smoothstep(local.z,0,20);
    this.stallMargin=Math.max(reverse,smoothstep(abs,.20,.33))*smoothstep(speed,15,45)*(1-vertical);
    this.stalled=!this.grounded&&this.stallMargin>.7;
    const flap=this.flapTransit*(s.flapPort+s.flapStarboard)*.5;
    const bias=this.clBias+.56*flap;
    const vectorControl=smoothstep(this.nozzle,0,45);
    const scale=1+(liftScale(forward)-1)*(1-vectorControl);
    const q=.6125*sigma*forward*forward*this.wingArea*scale;
    const slopeCL=wingSlope(this.clSlope,forward,vertical);
    const cl=clamp(bias+slopeCL*a,-1.23,1.68+.46*flap)*(1-.78*stall);
    const lift=q*cl*wing;
    const liftAxis=t.v2.set(0,1,0).applyQuaternion(this.quat);
    if(speed>1)liftAxis.addScaledVector(air,-air.dot(liftAxis)/(speed*speed)).normalize();
    const thrustAxis=t.v3.set(0,up,-aft).applyQuaternion(this.quat);
    this.hoverPower=Math.sqrt(weight/Math.max(1,available));
    let demand=this.grounded&&c.brake?0:c.throttle;
    if(this.hoverAssist){
      // A predictive vertical-speed controller allows for engine spool time.
      // No clamping of altitude, velocity or position, even on a missed approach.
      const climb=(c.lift||0)*((c.lift||0)<0?.78+1.67*smoothstep(height,1.8,5):5);
      const need=weight+this.mass*clamp((climb-v.y)*1.45,-6,5)-lift*liftAxis.y;
      demand=Math.sqrt(clamp(need/Math.max(1,available*Math.max(.35,thrustAxis.y)),0,1));
    }
    this.throttle=damp(this.throttle,demand,this.throttle>.68?3.85:1.75,dt);
    this.updateBoost(dt,c.brake?0:c.overdrive);
    this.surge=Math.abs(demand-this.throttle);
    this.thrust=available*this.throttle**2*this.powerFactor;
    this.wash=ground*up*this.thrust/this.maxThrust;
    const force=t.force.set(0,-weight,0).addScaledVector(thrustAxis,this.thrust).addScaledVector(liftAxis,lift);
    // Account for energy lost under sustained load on a fast downline.
    const turnDrag=.058*smoothstep(speed,128,220)*clamp(Math.abs(lift)/weight-1,0,4);
    const drag=.024+turnDrag+.065*scale*cl*cl+.022*this.gearTransit+.049*flap+.19*Math.max(stall,reverse)+
      .054*vertical+.056*(this.hoverAssist?1:0)+.044*smoothstep(speed,260,329)+.08*(1-wing);
    if(speed>.01)force.addScaledVector(air,-.6125*sigma*speed*this.wingArea*drag);
    const side=local.x*(65+sigma*(11*Math.abs(local.x)+forward*12));
    force.addScaledVector(t.torque.set(1,0,0).applyQuaternion(this.quat),-side);
    // In forward flight drag already follows the airspeed vector. Apply
    // extra heave damping only while supported by the vectored jets.
    force.y-=vertical*v.y*(910+Math.abs(v.y)*11);
    this.gLoad=(lift+up*this.thrust)/weight;
    v.addScaledVector(force,dt/this.mass);

    // Blend reaction-jet attitude moments into aerodynamic pitch stability,
    // sideslip damping and roll response as dynamic pressure builds.
    const blend=smoothstep(forward,20,78);
    const powered=this.throttle*s.propeller*this.engineHealth;
    const jet=(1-blend)*vectorControl*powered;
    const targetPitch=this.hoverAssist?clamp(track*.029,-.19,.25):0;
    // Lean into steady lateral drag as the hover brake settles.
    const windTrim=clamp(-side/weight,-.06,.06)*(1-blend);
    const targetBank=this.hoverAssist?clamp(drift*.08+windTrim,-.32,.32):0;
    // In wing-borne flight the stick requests normal acceleration.
    // Fade out vertical-speed damping as the wings take over.
    const alpha=clamp(a,-.52,.62);
    const cosBank=Math.cos(bank),cosPitch=Math.cos(pitch);
    const lateralGravity=cosPitch*Math.sin(bank);
    const wingControl=this.hoverAssist?0:(1-vertical)*smoothstep(forward,30+8*vectorControl,54+32*vectorControl);
    let aeroPitch=0;
    if(wingControl<1){
      // Preserve lift and sink-rate damping through nozzle conversion.
      const trimWeight=weight/Math.max(.63,cosBank);
      const trim=clamp((Math.max(0,trimWeight-this.thrust*up)/Math.max(q,1)-bias)/slopeCL,-.08,.208);
      const damping=this.hoverAssist?.045*(v.y-(c.lift||0)*3):.0063*v.y*vectorControl;
      aeroPitch=clamp((trim-alpha)*3.9-damping,-1.2,1.2)+c.pitch*clamp(83/Math.max(1,forward),.24,.87);
    }
    if(wingControl>0){
      const gravity=cosPitch*cosBank;
      // Compensate for bank without a singularity at knife edge.
      const trimG=gravity/Math.max(.63,Math.abs(cosBank))**2;
      // Convert trim and full-stick loads to angles first. Partial stick
      // still has useful travel when airspeed limits the available lift.
      const offset=q*bias+this.thrust*up;
      const slope=q*slopeCL+this.thrust*aft;
      const neutral=clamp((weight*trimG-offset)/slope,-.2,.244);
      const full=clamp((weight*(c.pitch>0?5.7:-3.3)-offset)/slope,-.2,.244);
      const effort=Math.abs(c.pitch);
      const response=effort*(1+.80*(1-effort));
      const target=neutral+(full-neutral)*response;
      // Turn the nose with the flight path while holding the requested
      // angle of attack. Limit the target before the wing starts to stall.
      const normal=offset+slope*target;
      const follow=(normal/this.mass-gravity*g)/forward;
      const command=clamp((target-alpha)*4.3+follow,-1.2,1.2);
      aeroPitch+=wingControl*(command-aeroPitch);
    }
    const rudder=s.rudder*s.fin;
    const roll=(s.aileronPort*s.wingPort+s.aileronStarboard*s.wingStarboard)*.5;
    // On a rolling departure a held stick used to command ~50 deg/s as
    // soon as the wheels unloaded. Ease out of the rotation attitude as
    // the tail clears the runway, then blend back to normal pitch authority.
    const converting=this.vectorMode==='flight'&&!this.hoverAssist;
    // Avoid pitching the thrust straight up when accelerating out of a hover.
    const jetPitch=converting?.24:.37;
    // Below flying speed with the nozzles aft, keep angular momentum
    // and let flow over the tail turn the nose into the relative wind.
    // Forward dynamic pressure alone goes to zero throughout a tailslide.
    const slow=(1-blend)*(1-vectorControl);
    const flow=smoothstep(speed,0,40);
    const control=slow*(.38*flow+.34*powered);
    const align=slow*flow/Math.max(1,speed);
    // A centred stick has the strongest restoring moment. Break symmetry
    // nose-down if the flow is exactly tail-on, even with no engine power.
    const stability=align*local.y*(.82-.54*powered*Math.abs(c.pitch))-.055*slow*reverse;
    let pitchRate=(targetPitch+jetPitch*c.pitch-pitch)*jet*2.7+
      (blend*aeroPitch+control*c.pitch+stability)*tail;
    if(this.rollingDeparture){
      const clearance=height-this.groundHeight();
      if(this.grounded||clearance>=9||v.y<0||vertical>=.5)this.rollingDeparture=false;
      else if(c.pitch>0){
        const protect=1-smoothstep(clearance,.35,9);
        const limit=3*Math.min(12*rad-pitch,11.75*rad-a);
        pitchRate-=protect*Math.max(0,pitchRate-limit);
      }
    }
    const level=this.hoverAssist?clamp(-bank*2.1,-1.7,1.7):-.085*lateralGravity;
    const rollRate=(targetBank-.51*c.roll-bank)*jet*3.1+(blend*(level-2.28*c.roll)-2.4*control*c.roll)*roll+
      (s.wingStarboard-s.wingPort)*blend*2.6;
    const yawRate=-(c.yaw*(jet*1.24+.32*blend+.72*control)+align*local.x)*rudder+
      blend*(-clamp(local.x/Math.max(forward,1),-.6,.6)*2.65*rudder+
        lateralGravity*g/Math.max(forward,1));
    if(this.grounded){
      const friction=(c.brake?.51:this.onRunwaySurface?.025:.095)*g;
      const along=approach(-sy*v.x-cy*v.z,0,friction*dt);
      const slide=damp(cy*v.x-sy*v.z,0,9,dt);
      v.x=cy*slide-sy*along;v.z=-sy*slide-cy*along;
      const pull=clamp(c.pitch,0,1);
      const rotate=(2-pull)*pull*smoothstep(forward,35,62)*.19*tail;
      this.quat.setFromEuler(t.e.set(damp(pitch,rotate,3,dt),yaw-c.yaw*clamp(along*.07,0,.68)*dt,damp(bank,0,9,dt),'YXZ'));
      w.set(0,0,0);
      // During an assisted landing keep the brakes set while the engine
      // spools down, so residual lift cannot bounce us off the wheels.
      if(force.y>0&&!c.brake){
        this.grounded=false;
        this.rollingDeparture=vertical<.5&&forward>35;
      }else v.y=0;
    }else{
      w.x=damp(w.x,pitchRate,5.2-3*slow,dt);
      w.y=damp(w.y,yawRate,4.6,dt);
      w.z=damp(w.z,rollRate,6.1,dt);
      this.quat.multiply(t.q.setFromEuler(t.e.set(w.x*dt,w.y*dt,w.z*dt,'YXZ'))).normalize();
    }
    this.pos.addScaledVector(v,dt);
    const surf=this.surfaceAt(this.pos.x,this.pos.z);
    this.onRunwaySurface=surf.type==='runway';
    const contact=Math.max(0,surf.h)+this.groundHeight();
    // On rotation the aft wheels can move down faster than the centre
    // rises. Keep that small clearance correction separate from touchdown.
    if(this.grounded||this.pos.y<=contact&&v.y<=0){
      if(surf.type==='water')this.crashed='splashed into water';
      else if(this.gearTransit<.95)this.crashed='gear up';
      else if(v.y< -4.5||Math.abs(drift)>6||(!this.grounded&&Math.abs(track)>91))this.crashed='hard touchdown';
      else if(Math.abs(bank)>.18||pitch<-.12||pitch>.32)this.crashed='outrigger strike';
      else{
        if(!this.grounded)this.justTouchedDown=Math.max(0,-v.y);
        this.grounded=this.gearDown=true;
        this.pos.y=contact;v.y=0;this.gLoad=1;
      }
    }
    if(!this.crashed&&v.y>0&&this.pos.y<contact){
      if(contact-this.pos.y>.09||surf.type==='water')this.crashed='airframe struck the terrain';
      else this.pos.y=contact;
    }
    this.speed=v.length();
    this.airspeed=v.distanceTo(this.wind);
    this.damageCooldown=Math.max(0,this.damageCooldown-dt);
    this.overG=clamp((Math.abs(this.gLoad)-6.5*this.structuralStrength)/3,0,1);
    this.stress=clamp(this.stress+dt*(this.overG?this.overG*1.4:-.35),0,1);
    if(this.stress>=1&&!this.damageCooldown&&!this.airDamageExhausted)this.pendingAirDamage=true;
    speedLoad(this,dt);
  }
}
