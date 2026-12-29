// A game-scale polar. All forces are per unit mass in the moving air frame.
// Positive bank is a right turn; the local forward axis is -Z.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function smooth(x){x=clamp(x,0,1);return x*x*(3-2*x);}
const G=9.81;
export const CANOPY_LIMIT_PA=5200;
export class Glide {
  constructor(){this.reset(0);}
  reset(heading=0){
    this.heading=heading;
    this.opening=-1;
    this.torn=false;
    this.pressure=0;
    this.deployTime=this.stretch=this.bloom=this.shock=this.twist=0;
    this.ram=this.sliderRate=this.snivel=0;
    this.fill=this.lines=this.bank=this.rollRate=this.turn=this.brake=this.dive=0;
    this.stroke=this.strokeRate=this.airspeed=this.rebound=0;
    this.front=this.foilPitch=this.unfurl=this.catch=this.track=0;
    this.left=this.right=this.slider=this.extraction=this.sweep=0;
    this.legTrail=this.trailRate=0;
    this.legDrift=this.driftRate=this.scissor=this.scissorRate=0;
    this.flare=this.swing=this.swingRate=this.pitch=this.pitchRate=this.speed=this.sink=0;
    this.steer=this.load=this.inflation=this.flutter=this.clock=0;
    this.torso=this.torsoRate=this.lean=this.leanRate=this.legSwing=this.legRate=0;
    this.gust=this.crossFlow=0;
    this.energy=1;
    this.fallBank=this.fallRoll=this.spin=this.sideG=0;
    this.seated=this.tipOut=this.hatch=0;
  }
  open(){this.opening=0;}
  step(dt,v,stick,pitch,crossWind=0,density=1){
    this.clock+=dt;
    const ease=k=>1-Math.exp(-dt*k);
    const horizontal=Math.hypot(v.x,v.z),speed=Math.hypot(horizontal,v.y);
    // Dynamic pressure in Pa. Gameplay strength of the packed sport canopy.
    const eas=speed*Math.sqrt(density);
    this.pressure=.6125*eas*eas;
    if(this.opening>=0){
      this.opening+=dt;
      // Faster airflow extracts the bag sooner. Limit the effect for slow
      // aircraft and let the last cells finish even after deceleration.
      const a=this.deployTime=Math.min(3.4,this.deployTime+dt*clamp(.83+.004*eas,.9,1.14)*smooth(eas/7));
      this.extraction=smooth((a-.08)/.27);
      this.lines=smooth((a-.24)/.42);
      this.unfurl=smooth((a-.62)/.46);
      // First load the harness. Hold the gathered tips close while air
      // enters the middle cells, then let the slider run down the lines.
      if(a<.68)this.ram=clamp(eas/52,.34,1.28);
      // A loaded centre cell spreads the lines against the slider.
      // Let the slider accelerate out of the reefed phase, then slow it
      // at the stops. The outer chambers cannot fill ahead of the lines.
      const inlet=this.unfurl*clamp(.24+eas/48,.32,1.28);
      this.snivel=clamp(this.snivel+dt*inlet*(1.9-this.snivel),0,1);
      const release=smooth((this.snivel-.57)/.38)*smooth((a-1.08)/.42);
      const drive=Math.max(release,smooth((a-1.55)/.49));
      const rate=(1.34+.42*this.ram)*drive*(1-.74*smooth((this.slider-.65)/.35));
      this.sliderRate+=(rate-this.sliderRate)*ease(8);
      this.slider=Math.min(1,this.slider+this.sliderRate*dt);
      if(this.slider===1)this.sliderRate=0;
      const centre=.23*this.snivel;
      this.fill=this.slider===1?1:centre+(1-centre)*smooth(this.slider);
      this.stretch=smooth((a-.55)/.11)*(1-smooth((a-.66)/.29));
      this.bloom=clamp(this.sliderRate*.75,0,1)*smooth(this.slider/.32)*(1-smooth((this.slider-.48)/.51));
      this.shock=this.ram*(.55*this.stretch+.9*this.bloom);
      this.catch=this.shock+.34*this.unfurl*(1-this.slider);
      const aft=clamp(Math.atan2(horizontal,Math.max(1,-v.y)),0,1.29);
      this.sweep=aft*(1-smooth((a-.68)/1.8));
      // Test the first exposed fabric against the flow before drag can
      // arrest the fall. A thin atmosphere can delay loading until descent.
      this.torn=this.unfurl>.62&&this.pressure>CANOPY_LIMIT_PA;
      this.twist=(.13*Math.sin(5.3*this.clock)+.082*this.gust)*this.unfurl*(1-this.slider);
    }
    const f=this.fill,prev=Math.min(this.left,this.right);
    this.steer+=(stick-this.steer)*ease(5.5);
    // One continuous control path from dive through neutral to brakes.
    // Limit hand speed, while allowing faster unloading than loading.
    const loaded=smooth((f-.62)/.38);
    const target=clamp(pitch,-1,1)*loaded;
    const unloading=this.stroke*(target-this.stroke)<0;
    const limit=unloading ? 2.45 : target<0 ? .95 : 1.42;
    const rate=clamp((target-this.stroke)*4.6,-limit,limit);
    this.strokeRate+=(rate-this.strokeRate)*ease(unloading?14:9);
    this.stroke=clamp(this.stroke+this.strokeRate*dt,-1,1);
    const priorFront=this.front;
    this.front=Math.max(0,-this.stroke);
    const travel=this.front-priorFront;
    const brakeTarget=(1-loaded)*Math.max(0,pitch)+loaded*Math.max(0,this.stroke);
    this.brake+=(brakeTarget-this.brake)*ease(5+10*loaded);
    this.dive+=(Math.max(0,-pitch)-this.dive)*ease(3);
    this.track+=(this.dive*(1-this.extraction)-this.track)*ease(3.4);
    // At full brake, steering releases the outside toggle. One-sided
    // input alone cannot spend the energy of a two-handed flare.
    const authority=smooth((f-.65)/.35);
    const release=.52*this.brake*Math.abs(this.steer);
    const common=this.brake-release,range=1-.48*this.brake;
    this.left=authority*(common+range*Math.max(0,-this.steer));
    this.right=authority*(common+range*Math.max(0,this.steer));
    const b=Math.min(this.left,this.right),diff=this.right-this.left,d=this.front;
    const pull=Math.min(this.energy,Math.max(0,b-prev)*smooth((horizontal-6)/5)*authority);
    this.energy=clamp(this.energy-pull+dt*.34*(1-b)*smooth((horizontal-8)/4),0,1);
    this.flare=clamp(this.flare*Math.exp(-dt*.94)+pull*1.84,0,1.16);
    const time=this.clock;
    // Sample one pocket of air for both line tension and cloth.
    const turbulence=.56*Math.sin(1.63*time+.6*Math.sin(.63*time))+.29*Math.sin(time*3.23+1.4)
      +.15*Math.sin(6.7*time+.3);
    this.gust+=(turbulence-this.gust)*ease(5);
    this.crossFlow+=(crossWind-this.crossFlow)*ease(.76);
    const shear=clamp((crossWind-this.crossFlow)*.11,-.16,.16);
    // A weight shift pulls the wing back towards the suspended mass.
    // Reversing the toggles while still swinging loads the opposite riser.
    const coupling=clamp(.19*(this.swing-this.bank)+.065*this.swingRate,-.18,.18)*f;
    const bankTarget=coupling+diff*(1.025-.44*this.brake)*clamp(horizontal/10,.68,1)
      +(.043*this.gust+shear*.54)*f;
    this.rollRate+=(17*(bankTarget-this.bank)-6.1*this.rollRate)*dt;
    this.bank=clamp(this.bank+this.rollRate*dt,-1.09,1.09);

    const oldHeading=this.heading;
    // Rotate the velocity frame into line during deployment. A turn after
    // inflation comes from the sideways component of lift.
    const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
    const course=horizontal>1?Math.atan2(-v.x,-v.z):oldHeading;
    const yaw=diff*(.87-.39*this.brake);
    // A tucked elbow first rolls the falling body. Airflow across the
    // tilted torso builds spin and side force, with angular momentum on release.
    const free=(1-this.lines)*(1-this.seated-this.hatch);
    const air=clamp(speed/43,.19,1.35);
    const rollTorque=this.steer*free*(.42+.2*air);
    this.fallRoll+=dt*((rollTorque-this.fallBank)*(11+7*air)-this.fallRoll*(3.7+air));
    this.fallBank+=dt*this.fallRoll;
    this.spin+=dt*(4.7*air*Math.sin(this.fallBank)*free*(1-.38*this.track)-(2.1+3*this.lines)*this.spin);
    const fallTurn=this.spin*(1-this.lines);
    this.heading+=wrap(course-this.heading)*ease(2*this.lines+3*f)-(yaw+fallTurn)*dt;
    const forwardX=-Math.sin(this.heading),forwardZ=-Math.cos(this.heading);
    const hx=horizontal>.1?v.x/horizontal:forwardX,hz=horizontal>.1?v.z/horizontal:forwardZ;
    const sinPath=v.y/Math.max(.01,speed),cosPath=horizontal/Math.max(.01,speed);
    // Lift is perpendicular to velocity. A steeper glide builds airspeed,
    // a flare spends it, sustained deep braking reduces lift and increases drag.
    const bankLoad=Math.sin(this.bank)**2;
    // Retain a little angle of attack from the swinging load. A steep
    // entry trades altitude for kinetic energy until the wing recovers.
    const surge=clamp(-this.pitch-.18,0,1)*loaded;
    const incidence=clamp(1+.85*b-.44*b*b*b-.74*d-.17*surge+.68*this.flare
      -(.84-.57*d)*(sinPath+.348)-.19*bankLoad,.16,2.1);
    const lift=f*f*Math.min(13.5+3.1*this.flare, .057*eas*eas*incidence);
    const dragRate=(.00355+.002*this.brake-.00042*this.track)*(1-f)+f*(.021+.014*b+.024*b*b-.005*d
      +.003*Math.abs(diff)+.002*bankLoad);
    // The pilot chute pulls the bag, then line stretch and the larger
    // exposed area each build their own short, speed-dependent load.
    const catchAir=(.00046*this.extraction+.0032*this.stretch+
      (.003+.004*Math.max(0,-sinPath))*this.unfurl)*(1-f)+.017*this.bloom+
      .033*f*smooth((-v.y-6)/15)*smooth((speed-9)/10)*(1-smooth((this.deployTime-2.7)/.7));
    const drag=Math.min(37+10*this.slider+12*this.shock,(dragRate+catchAir)*eas*eas);
    const verticalLift=lift*Math.cos(this.bank);
    const lateral=lift*(Math.sin(this.bank)+.12*yaw);
    const axial=-drag*cosPath-verticalLift*sinPath;
    const tracking=free*Math.min(1,this.pressure/220)*(1.85+5.4*this.track-1.4*this.brake);
    const cross=free*Math.sin(this.fallBank)*Math.min(10,drag*.93);
    const ax=hx*axial-hz*lateral+forwardX*tracking-forwardZ*cross;
    const az=hz*axial+hx*lateral+forwardZ*tracking+forwardX*cross;
    const ay=verticalLift*cosPath-drag*sinPath-G;
    v.x+=dt*ax;v.z+=dt*az;v.y+=dt*ay;
    this.sideG=(-forwardZ*ax+forwardX*az)/G;
    this.turn+=(lateral/Math.max(4,horizontal)+fallTurn-this.turn)*ease(6);
    this.speed=horizontal;this.airspeed=speed;this.sink=-v.y;
    this.load+=(Math.hypot(lift,drag)/G-this.load)*ease(6);
    // The lines swing under the resultant acceleration. A short torso
    // pendulum below the risers keeps moving through the reversal.
    const tension=clamp(this.load,.62,2.1);
    // In the accelerating wing frame, gravity and sideways acceleration
    // supply pendulum torque. Tension varies with the vertical acceleration.
    const vertical=clamp(G+ay,1.5,19);
    const side=clamp(this.sideG*G,-16,16)*f;
    // Negative pitch puts the wing ahead of the suspended mass. The
    // descent angle persists after release, so recovery isn't a snap back.
    const pathDelta=clamp(Math.atan2(v.y,horizontal)+.354,-.99,.48);
    const flow=smooth((this.deployTime-2.6)/.8);
    // A quick brake release unloads the back of the wing. Retain the
    // transient only for the next surge, even if the pilot holds forward.
    this.rebound=clamp(this.rebound*Math.exp(-dt*1.12)+(prev-b)*flow,0,1);
    const fore=f*(-.31*bankLoad-.075*axial*(.48+.52*flow)
      +.15*b-.60*d+pathDelta*(.16+.5*d)*flow-.72*d*this.rebound);
    const torque=(side*Math.cos(this.swing)-vertical*Math.sin(this.swing))/5.74;
    // Increased damping close to the end of travel absorbs hard reversals.
    const damping=.94+2.6*smooth((Math.abs(this.swing)-.74)/.46);
    this.swingRate+=dt*(torque-damping*this.swingRate+.34*this.rollRate
      +2.8*this.twist+(.12*this.gust+shear)*f);
    if(Math.abs(this.swing)>1.09)this.swingRate-=dt*48*(this.swing-Math.sign(this.swing)*1.09);
    // Suspension momentum persists through neutral. Add damping only
    // near the travel limits, so a shallow pull can still oscillate.
    const stop=smooth((Math.abs(this.pitch)-.85)/.48);
    const restoring=(3.7+.5*d)*tension*Math.sin(fore-this.pitch);
    this.pitchRate+=dt*(restoring-(1.14+.24*b+3.6*stop)*this.pitchRate
      +.092*this.gust*f+2.6*this.shock-.96*this.slider*(1-smooth((this.deployTime-2.29)/.58))*this.ram)
      -.55*travel+.32*(b-prev)*flow;
    this.swing=clamp(this.swing+this.swingRate*dt,-1.24,1.24);
    if(Math.abs(this.swing)>=1.24&&this.swingRate*this.swing>0)this.swingRate=0;
    this.pitch=clamp(this.pitch+this.pitchRate*dt,-1.38,1.08);
    if((this.pitch<=-1.38&&this.pitchRate<0)||(this.pitch>=1.08&&this.pitchRate>0))this.pitchRate=0;
    const trim=clamp(.24*pathDelta-.15+.11*b-.05*d,-.27,.14);
    this.foilPitch=clamp((.65+.24*loaded)*this.pitch+trim*loaded,-1.47,.98);
    this.torsoRate+=(16*(this.swing-this.torso)-3.4*this.torsoRate-.91*this.rollRate)*dt;
    this.leanRate+=(15*(this.pitch-this.lean)-3.1*this.leanRate+.65*this.flare+5*this.shock)*dt;
    this.torso+=this.torsoRate*dt;
    this.lean+=this.leanRate*dt;
    const stream=clamp(speed/13,.3,1.9);
    // The thighs unload as the wing pitches ahead. Feet keep trailing
    // through the first part of the recovery, even after input is released.
    const diveFlow=smooth((-this.pitch-.10)/.88)*.62+smooth((-sinPath-.38)/.43)*.38;
    const wake=loaded*clamp(.36*d+.9*diveFlow,0,1)*smooth((speed-5)/7)*(1-.65*b);
    this.trailRate+=dt*(34*(wake-this.legTrail)-9*this.trailRate);
    this.legTrail=clamp(this.legTrail+dt*this.trailRate,0,1);
    const trail=clamp((axial*.034-.058*this.gust)*stream,-.4,.4);
    this.legRate+=(-13*(this.legSwing+trail)-2.6*this.legRate+3.4*this.leanRate-1.6*this.pitchRate-8*this.shock)*dt;
    this.legSwing+=this.legRate*dt;
    const sideFlow=clamp(.17*this.rollRate+.28*this.swingRate+.74*shear+.058*this.gust,-.32,.32);
    this.driftRate+=(15*(sideFlow-this.legDrift)-3.4*this.driftRate)*dt;
    this.legDrift+=this.driftRate*dt;
    const split=.098*stream*Math.sin(time*3.1+this.gust)+.13*this.rollRate+.08*this.pitchRate;
    this.scissorRate+=(19*(split-this.scissor)-3.1*this.scissorRate)*dt;
    this.scissor+=this.scissorRate*dt;
    this.inflation=f*(.91+.09*smooth(speed/10)-.09*b*b);
    this.flutter=(.008+.024*b*b+.047*(1-f)+.026*this.stretch+.014*this.bloom+.009*Math.abs(this.rollRate))*this.lines;
  }
}
