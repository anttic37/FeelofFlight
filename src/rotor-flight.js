import * as T from 'three';
import {FlightModel,densityRatio} from './physics.js';
import {speedLoad} from './overspeed.js';

const {clamp,damp,smoothstep}=T.MathUtils;
const g=9.81;
export const hoverSetting=.54;
export const mainRPM=590, tailRPM=2670, radius=2.96, skidHeight=.93;

// Cyclic tilts the disc and applies a moment through the mast. Vertical motion follows the
// rotor thrust, so banking hard without lifting collective costs altitude.
export class RotorFlight extends FlightModel {
  constructor(surface){
    super(surface);
    this.isHeli=true;
    this.mass=278;
    this.inertia.set(244,272,81);
    this.rotorRPM=mainRPM;
  }

  resetTo(options){
    super.resetTo({...options,gearDown:true});
    this.throttle=this.grounded?.22:hoverSetting;
    this.rotorRPM=mainRPM;
    this.hoverAssist=false;
    this.rotorPhase=0;
    this.holdY=this.pos.y;
    this.skidPitch=this.skidBank=this.loadChange=0;
    this.discPitch=this.discBank=this.inflow=0;
    this.wakeLoss=0;
    this.rotorDemand=this.throttle;
    this.sampleWind(this.altitude);
    this.airspeed=this.vel.distanceTo(this.wind);
  }

  update(dt,c){
    this.time+=dt;
    const t=this._tmp,v=this.vel,w=this.angVel;
    const height=this.altitude;
    this.sampleWind(height);
    const air=t.va.subVectors(v,this.wind);
    const speed=Math.hypot(air.x,air.z);
    const sigma=densityRatio(this.pos.y);
    const pitch=t.e.setFromQuaternion(this.quat,'YXZ').x;
    const yaw=t.e.y,bank=t.e.z;
    const sy=Math.sin(yaw),cy=Math.cos(yaw);
    const forward=-sy*v.x-cy*v.z,side=cy*v.x-sy*v.z;
    const tail=this.surfaces.rudder*this.surfaces.fin;
    const rotor=this.surfaces.propeller;
    const assist=!!c.brake&&!this.grounded&&!!rotor&&this.engineHealth>0;
    if(assist&&!this.hoverAssist)this.holdY=this.pos.y+clamp(v.y*.57,-3.3,3.3);
    this.hoverAssist=assist;
    const authority=this.grounded?0:rotor;
    // Brake to a hover with opposing cyclic. The helicopter can still
    // weathercock and yaw independently of ground track.
    const drag=(.019+.00286*speed)*sigma;
    // Feed the steady wind force into hover trim so the user can hold
    // position over a small landing spot, including with a crosswind.
    const windForward=-sy*this.wind.x-cy*this.wind.z;
    const windSide=cy*this.wind.x-sy*this.wind.z;
    const sideDrag=.105+.205*smoothstep(speed,7,30);
    const lateral=cy*air.x-sy*air.z;
    const axial=forward-windForward;
    const flow=smoothstep(speed,4,36);
    const rpm=this.rotorRPM/mainRPM;
    const load=clamp(1+.82*(this.throttle-hoverSetting)+this.inflow,.54,1.31)*rpm*rpm;
    // The cyclic supplies torque, independent of attitude. Rotor drag
    // damps rotation even when the pilot lets go in the middle of a roll.
    const travel=Math.max(1,Math.hypot(c.pitch,c.roll));
    let flapX=c.pitch*(c.pitch<0?.111:.101)/travel;
    let flapZ=-c.roll*.102/travel;
    if(assist){
      // Roll smoothly into a flare as speed builds, easing off before
      // the stop instead of holding a fixed nose-up angle during braking.
      const trimPitch=.51*Math.tanh((forward*.098+windForward*drag/g)/.51);
      const trimBank=.53*Math.tanh((side*.103+windSide*(drag+sideDrag)/g)/.53);
      flapX=.24*(trimPitch-pitch)-.04*w.x;
      flapZ=.21*(trimBank-bank)-.032*w.z;
    }else{
      // Reduce outward cyclic leverage at steep attitudes but keep full
      // counter-cyclic. A release mustn't trigger a sudden levelling torque.
      if(pitch*flapX>0)flapX*=1-.83*smoothstep(Math.abs(pitch),.34,1.02);
      if(bank*flapZ>0)flapZ*=1-.84*smoothstep(Math.abs(bank),.46,1.14);
      // Relative flow tips the rotor back before the cabin follows it.
      // The rotor plane also lags the mast as the airframe rotates.
      flapX+=clamp(axial*(.00086+.00049*flow),-.034,.046);
      flapZ+=clamp(lateral*.00118,-.026,.026);
      flapX-=pitch*(.012+.01*flow+.092*pitch**4);
      flapZ-=bank*(.011+.008*flow+.061*bank**4);
      flapX-=.052*w.x;
      flapZ-=.046*w.z;
    }
    const lag=assist?13:8.6+2.2*flow;
    this.discPitch=damp(this.discPitch,clamp(flapX,-.134,.134)*authority,lag,dt);
    this.discBank=damp(this.discBank,clamp(flapZ,-.148,.148)*authority,lag,dt);
    w.x+=(this.discPitch*37*load-((assist?4.4:2.86)+.83*flow)*w.x)*dt;
    w.z+=(this.discBank*49*load-((assist?4.98:3.24)+.84*flow)*w.z)*dt;
    // A sidestep develops sideslip first. The fin then yaws the nose
    // into the relative airflow. A bank alone cannot pivot a stationary
    // machine. At speed, blend into a coordinated turn.
    const blend=smoothstep(Math.abs(axial),2,14);
    const turn=g*Math.sin(bank)*axial/(64+speed*speed);
    // Tail rotor trim resists weathervaning in a slow hover. Fade the
    // extra yaw damping as the helicopter leaves the hover.
    const drift=smoothstep(Math.hypot(forward,side),.6,3.6);
    const finMoment=clamp(lateral*(.074-.048*smoothstep(speed,3.6,11)),-.36,.36)*(.15+.85*drift);
    const yawRate=(-c.yaw*(2.14-.78*smoothstep(speed,9,38))
      +(assist?0:turn-finMoment)
      +this.loadChange*.29)*tail*rotor
      +(1-tail)*(1.2+this.throttle*3.1)*rotor;
    w.y=damp(w.y,this.grounded?0:yawRate*this.engineHealth,4.35,dt);
    const ax=pitch+w.x*dt,az=bank+w.z*dt;
    this.quat.setFromEuler(t.e.set(ax,yaw+w.y*dt,az,'YXZ'));
    const axis=t.force.set(0,1,0).applyEuler(t.e.set(this.discPitch,0,this.discBank,'YXZ')).applyQuaternion(this.quat);

    // Cross-flow flushes the downwash from under the disc. Use the
    // component in the rotor plane, including during a flare or dive.
    const through=air.dot(axis);
    const cross=Math.sqrt(Math.max(0,air.lengthSq()-through*through));
    const ground=.064*(1-smoothstep(height-skidHeight,0,4.6))*(1-smoothstep(cross,3,16));
    const translation=.088*smoothstep(cross,4,16);
    this.inflow=damp(this.inflow,translation,2.4,dt);
    // Descending into the wake loses lift progressively. Sideways or
    // forward flight clears the disc and the induced flow takes time to settle.
    const recirculation=smoothstep(-through,3.4,7)*(1-smoothstep(cross,1,9))*
      (1-smoothstep(-through,8,15))*smoothstep(height,1,5);
    this.wakeLoss=damp(this.wakeLoss,.125*recirculation,recirculation>0?1.6:3.4,dt);
    const gain=1+ground+this.inflow-this.wakeLoss;
    const hold=clamp(.098*(this.holdY-this.pos.y)-.041*v.y,-.32,.32);
    const lever=assist?hoverSetting+(1/Math.max(.68,axis.y*gain)-1)/1.07+hold:c.throttle;
    this.loadChange=damp(this.loadChange,clamp((lever-this.throttle)*4,-1,1),7,dt);
    this.throttle=damp(this.throttle,clamp(lever,0,1),5.2,dt);
    this.updateBoost(dt,c.brake?0:c.overdrive);
    // The governor responds to changing blade load with a short delay.
    // Rotor lift follows RPM squared. Apply the power multiplier only once.
    const demand=this.throttle+.19*(1-axis.y)+.018*Math.max(0,through)-this.inflow;
    this.rotorDemand=damp(this.rotorDemand,demand,2.6,dt);
    const rpmTarget=mainRPM*(1-.026*this.loadChange-.044*(demand-this.rotorDemand)
      -.012*Math.max(0,this.throttle-.7))*Math.sqrt(this.powerFactor);
    this.rotorRPM=damp(this.rotorRPM,rotor?rpmTarget:0,4,dt);
    this.rotorPhase=(this.rotorPhase+dt*this.rotorRPM*Math.PI/30)%(Math.PI*2);
    const maxLift=1.54*sigma**1.67;
    const lift=rotor*Math.min(maxLift,1+1.07*(this.throttle-hoverSetting))*gain*(this.rotorRPM/mainRPM)**2;
    // Dissipate excess energy at high airspeed and when slipping sideways.
    const slip=lateral*sideDrag;
    const descent=smoothstep(-ax,.18,.72)*smoothstep(axial,1,13);
    const sinkDrag=v.y*((rotor?.72-.38*descent:.07)+.016*Math.abs(v.y)+(assist?.55:0));
    v.addScaledVector(axis,g*lift*dt);
    v.x-=(air.x*drag+cy*slip)*dt;
    v.z-=(air.z*drag-sy*slip)*dt;
    v.y-=(g+sinkDrag)*dt;
    this.gLoad=lift;
    this.pos.addScaledVector(v,dt);
    const floor=this.surfaceAt(this.pos.x,this.pos.z);
    this.onRunwaySurface=floor.type==='runway';
    const groundY=Math.max(0,floor.h);
    let contact=groundY+this.groundHeight();
    let slopePitch=0,slopeBank=0,wet=floor.type==='water';
    if(this.pos.y-groundY<1.78&&!wet&&!this.onRunwaySurface){
      // Sample all four ends, since the terrain lookup reuses a single record.
      const here=(x,z)=>{
        const s=this.surfaceAt(this.pos.x+cy*x+sy*z,this.pos.z-sy*x+cy*z);
        wet||=s.type==='water';
        return Math.max(0,s.h);
      };
      const fl=here(-.755,-.86),fr=here(.755,-.86),bl=here(-.755,.78),br=here(.755,.78);
      slopePitch=Math.atan((fl+fr-bl-br)/3.28);
      slopeBank=Math.atan((fr+br-fl-bl)/3.02);
      const above=Math.max(fl-.86*ax+.755*az,fr-.86*ax-.755*az,
                            bl+.78*ax+.755*az,br+.78*ax-.755*az);
      contact=above+skidHeight*Math.cos(ax)*Math.cos(az);
    }
    if(this.pos.y<=contact||(this.grounded&&v.y<=0&&this.pos.y-contact<.055)){
      const sink=-v.y;
      if(wet)this.crashed='hit the water';
      else if(sink>3.9||Math.hypot(v.x,v.z)>8)this.crashed='hard skid impact';
      else if(Math.abs(ax-slopePitch)>.22||Math.abs(az-slopeBank)>.26||Math.abs(slopeBank)>.24||Math.abs(slopePitch)>.21)this.crashed='skid rollover';
      if(!this.crashed){
        if(!this.grounded)this.justTouchedDown=Math.max(0,sink);
        this.grounded=true;
        this.skidPitch=slopePitch;this.skidBank=slopeBank;
        this.pos.y=contact;
        this.pos.x-=v.x*dt;this.pos.z-=v.z*dt;
        v.set(0,0,0);
        w.set(0,0,0);
        this.quat.setFromEuler(t.e.set(damp(ax,slopePitch,13,dt),yaw,damp(az,slopeBank,13,dt),'YXZ'));
      }
    }else this.grounded=false;
    this.speed=v.length();
    this.airspeed=v.distanceTo(this.wind);
    this.damageCooldown=Math.max(0,this.damageCooldown-dt);
    speedLoad(this,dt);
  }
}
