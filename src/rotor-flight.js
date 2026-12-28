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
    const flow=smoothstep(speed,4,36);
    const rpm=this.rotorRPM/mainRPM;
    const load=clamp(1+.82*(this.throttle-hoverSetting)+this.inflow,.54,1.31)*rpm*rpm;
    // The cyclic supplies torque, independent of attitude. Rotor drag
    // damps rotation even when the pilot lets go in the middle of a roll.
    const travel=Math.max(1,Math.hypot(c.pitch,c.roll));
    let flapX=c.pitch*(c.pitch<0?.111:.092)/travel;
    let flapZ=-c.roll*.102/travel;
    if(assist){
      const trimPitch=clamp(forward*.091+windForward*drag/g,-.45,.45);
      const trimBank=clamp(side*.098+windSide*(drag+sideDrag)/g,-.49,.49);
      flapX=.24*(trimPitch-pitch)-.04*w.x;
      flapZ=.21*(trimBank-bank)-.032*w.z;
    }else{
      // The advancing airflow tilts the disc back. A crosswind pushes
      // the rotor head before the suspended mass catches up.
      const axial=-sy*air.x-cy*air.z;
      flapX+=clamp(axial*.00086,-.024,.029);
      flapZ+=clamp(lateral*.00118,-.026,.026);
      // Mild hands-off stability, with progressively greater restoring
      // moment near the playable envelope. No commanded bank on release.
      flapX-=pitch*(.013+.011*flow+.22*smoothstep(Math.abs(pitch),.4,1.08));
      flapZ-=bank*(.012+.009*flow+.195*smoothstep(Math.abs(bank),.54,1.19));
    }
    // Rotational drag rises with the blade load. On a centred cyclic the
    // disc catches the rotating cabin without driving it back to level.
    const unloaded=assist?0:1-Math.min(1,Math.hypot(c.pitch,c.roll));
    const lag=assist?13:11;
    this.discPitch=damp(this.discPitch,clamp(flapX,-.134,.134)*authority,lag,dt);
    this.discBank=damp(this.discBank,clamp(flapZ,-.148,.148)*authority,lag,dt);
    w.x+=(this.discPitch*37*load-(4.4+1.9*unloaded+.67*flow)*w.x)*dt;
    w.z+=(this.discBank*49*load-(4.98+2.35*unloaded+.61*flow)*w.z)*dt;
    // In a bank, turn toward the lateral force. Allow a pedal pivot
    // in the hover and ease it back as the fin loads up in cruise.
    // A small hover correction remains a sidestep. A committed bank
    // feeds in pedal progressively so a held A/D also turns from rest.
    const blend=smoothstep(Math.abs(forward),1,10);
    const pivot=.54*smoothstep(Math.abs(bank),.18,.82);
    const turn=Math.tan(bank)*((1-blend)*pivot+blend*(forward<0?-.55:1)*
      clamp(9.81/Math.max(1,speed),.19,.96));
    const yawRate=(-c.yaw*(2.14-.78*smoothstep(speed,9,38))
      +(assist?0:turn-clamp(lateral*.063,-.65,.65)*smoothstep(forward,3,14))
      +this.loadChange*.29)*tail*rotor
      +(1-tail)*(1.2+this.throttle*3.1)*rotor;
    w.y=damp(w.y,this.grounded?0:yawRate*this.engineHealth,4.35,dt);
    const ax=pitch+w.x*dt,az=bank+w.z*dt;
    this.quat.setFromEuler(t.e.set(ax,yaw+w.y*dt,az,'YXZ'));
    const axis=t.force.set(0,1,0).applyEuler(t.e.set(this.discPitch,0,this.discBank,'YXZ')).applyQuaternion(this.quat);

    // Governed engine, short rpm droop under a collective load change.
    const ground=.064*(1-smoothstep(height-skidHeight,0,4.6));
    const translation=.074*smoothstep(speed,5,17);
    this.inflow=damp(this.inflow,translation,2.4,dt);
    const gain=1+ground+this.inflow;
    const hold=clamp(.098*(this.holdY-this.pos.y)-.041*v.y,-.32,.32);
    const lever=assist?hoverSetting+(1/Math.max(.68,axis.y*gain)-1)/1.07+hold:c.throttle;
    this.loadChange=damp(this.loadChange,clamp((lever-this.throttle)*4,-1,1),7,dt);
    this.throttle=damp(this.throttle,clamp(lever,0,1),5.2,dt);
    this.updateBoost(dt,c.brake?0:c.overdrive);
    // Rotor lift follows RPM squared. Apply the power multiplier only once.
    const rpmTarget=mainRPM*(1-.032*this.loadChange-.012*Math.max(0,this.throttle-.7))*Math.sqrt(this.powerFactor);
    this.rotorRPM=damp(this.rotorRPM,rotor?rpmTarget:0,4,dt);
    this.rotorPhase=(this.rotorPhase+dt*this.rotorRPM*Math.PI/30)%(Math.PI*2);
    const maxLift=1.54*sigma**1.67;
    const lift=rotor*Math.min(maxLift,1+1.07*(this.throttle-hoverSetting))*gain*(this.rotorRPM/mainRPM)**2;
    // Dissipate excess energy at high airspeed and when slipping sideways.
    const slip=(air.x*cy-air.z*sy)*sideDrag;
    const descent=smoothstep(-ax,.18,.72)*smoothstep(forward,1,13);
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
