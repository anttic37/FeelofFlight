// A game-scale polar. All forces are per unit mass in the moving air frame.
// Positive bank is a right turn; the local forward axis is -Z.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function smooth(x){x=clamp(x,0,1);return x*x*(3-2*x);}
const G=9.81;
export class Glide {
  constructor(){this.reset(0);}
  reset(heading=0){
    this.heading=heading;
    this.opening=-1;
    this.fill=this.lines=this.bank=this.rollRate=this.turn=this.brake=this.dive=0;
    this.front=this.foilPitch=this.unfurl=this.catch=this.track=0;
    this.left=this.right=this.slider=this.extraction=this.sweep=0;
    this.legDrift=this.driftRate=this.scissor=this.scissorRate=0;
    this.flare=this.swing=this.swingRate=this.pitch=this.pitchRate=this.speed=this.sink=0;
    this.steer=this.load=this.inflation=this.flutter=this.clock=0;
    this.torso=this.torsoRate=this.lean=this.leanRate=this.legSwing=this.legRate=0;
    this.gust=this.crossFlow=0;
    this.energy=1;
  }
  open(){this.opening=0;}
  step(dt,v,stick,pitch,crossWind=0){
    this.clock+=dt;
    const ease=k=>1-Math.exp(-dt*k);
    const horizontal=Math.hypot(v.x,v.z),speed=Math.hypot(horizontal,v.y);
    if(this.opening>=0){
      this.opening+=dt;
      // The bag travels to line stretch before fabric is released. The
      // slider holds the tips together while the centre cells take air.
      this.extraction=smooth((this.opening-.13)/.38);
      this.lines=smooth((this.opening-.32)/.54);
      this.unfurl=smooth((this.opening-.81)/.64);
      const snivel=smooth((this.opening-.93)/.88);
      this.slider=smooth((this.opening-1.48)/1.48);
      this.fill=.28*snivel+.72*this.slider;
      this.catch=smooth((this.opening-.72)/.46)*(1-smooth((this.opening-1.18)/1.16));
      const aft=clamp(Math.atan2(horizontal,Math.max(1,-v.y)),0,1.29);
      this.sweep=aft*(1-smooth((this.opening-.76)/2.05));
    }
    const f=this.fill,prev=Math.min(this.left,this.right);
    this.steer+=(stick-this.steer)*ease(5.5);
    this.brake+=(Math.max(0,pitch)-this.brake)*ease(5);
    this.dive+=(Math.max(0,-pitch)-this.dive)*ease(3);
    this.track+=(this.dive*(1-this.extraction)-this.track)*ease(3.4);
    // Keep freefall tracking separate. The front group only takes a load
    // as the cells pressurise, and relaxes a little faster on release.
    const request=Math.max(0,-pitch)*smooth((f-.62)/.38);
    const travel=(request-this.front)*ease(request>this.front?6:8);
    this.front+=travel;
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
    const bankTarget=diff*(1.025-.44*this.brake)*clamp(horizontal/10,.68,1)
      +(.043*this.gust+shear*.54)*f;
    this.rollRate+=(17*(bankTarget-this.bank)-6.1*this.rollRate)*dt;
    this.bank=clamp(this.bank+this.rollRate*dt,-1.09,1.09);

    const oldHeading=this.heading;
    // Rotate the velocity frame into line during deployment. A turn after
    // inflation comes from the sideways component of lift.
    const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
    const course=horizontal>1?Math.atan2(-v.x,-v.z):oldHeading;
    const yaw=diff*(.87-.39*this.brake);
    const fallTurn=this.steer*(1-this.lines)*(1.13-.38*this.track);
    this.heading+=wrap(course-this.heading)*ease(2*this.lines+3*f)-(yaw+fallTurn)*dt;
    const forwardX=-Math.sin(this.heading),forwardZ=-Math.cos(this.heading);
    const hx=horizontal>.1?v.x/horizontal:forwardX,hz=horizontal>.1?v.z/horizontal:forwardZ;
    const sinPath=v.y/Math.max(.01,speed),cosPath=horizontal/Math.max(.01,speed);
    // Lift is perpendicular to velocity. A steeper glide builds airspeed,
    // a flare spends it, sustained deep braking reduces lift and increases drag.
    const bankLoad=Math.sin(this.bank)**2;
    const incidence=clamp(1+.85*b-.44*b*b*b-.42*d+.68*this.flare
      -.84*(sinPath+.348)-.19*bankLoad,.32,2.1);
    const lift=f*f*Math.min(13.5+3.1*this.flare, .057*speed*speed*incidence);
    const dragRate=(.00355+.002*this.brake-.00042*this.track)*(1-f)+f*(.021+.014*b+.024*b*b-.0019*d
      +.003*Math.abs(diff)+.002*bankLoad);
    const catchAir=(.006+.012*Math.max(0,-sinPath))*this.lines*(1-f)*(.26+.74*this.unfurl);
    const drag=Math.min(37+10*this.slider,(dragRate+catchAir)*speed*speed);
    const verticalLift=lift*Math.cos(this.bank);
    const lateral=lift*(Math.sin(this.bank)+.12*yaw);
    const axial=-drag*cosPath-verticalLift*sinPath;
    const tracking=(1-this.lines)*(1.85+5.4*this.track-1.4*this.brake);
    v.x+=dt*(hx*axial-hz*lateral+forwardX*tracking);
    v.z+=dt*(hz*axial+hx*lateral+forwardZ*tracking);
    v.y+=dt*(verticalLift*cosPath-drag*sinPath-G);
    this.turn+=(lateral/Math.max(4,horizontal)+fallTurn-this.turn)*ease(6);
    this.speed=horizontal;this.sink=-v.y;
    this.load+=(Math.hypot(lift,drag)/G-this.load)*ease(6);
    // The lines swing under the resultant acceleration. A short torso
    // pendulum below the risers keeps moving through the reversal.
    const tension=clamp(this.load,.62,2.1);
    const hanging=Math.atan2(lateral,Math.max(4,verticalLift))*f;
    // Negative pitch puts the wing ahead of the suspended mass. The
    // descent angle persists after release, so recovery isn't a snap back.
    const pathDelta=clamp(Math.atan2(v.y,horizontal)+.354,-.4,.32);
    const fore=f*clamp(-axial*.075+b*.18-.095*d+.59*pathDelta*d-.31*bankLoad,-.56,.52);
    this.swingRate+=(3.35*tension*Math.sin(hanging-this.swing)-1.48*this.swingRate
      +.87*this.rollRate+(.23*this.gust+shear)*f)*dt;
    this.pitchRate+=((3.7+2*d)*tension*Math.sin(fore-this.pitch)
      -(1.41+1.6*d+.67*b)*this.pitchRate+.092*this.gust*f)*dt-.35*travel+.22*pull;
    this.swing=clamp(this.swing+this.swingRate*dt,-1.14,1.14);
    this.pitch=clamp(this.pitch+this.pitchRate*dt,-.68,.64);
    // The inflated chord follows the flight path and the risers, with
    // a separate local bend of the leading cells in the cloth model.
    this.foilPitch=clamp(.65*this.pitch+(.43*pathDelta-.15)*smooth((f-.62)/.38)
      +.084*b-.036*d,-.63,.48);
    this.torsoRate+=(16*(this.swing-this.torso)-3.4*this.torsoRate-.91*this.rollRate)*dt;
    this.leanRate+=(15*(this.pitch-this.lean)-3.1*this.leanRate+.65*this.flare)*dt;
    this.torso+=this.torsoRate*dt;
    this.lean+=this.leanRate*dt;
    const stream=clamp(speed/13,.3,1.9);
    const trail=clamp((axial*.034-.058*this.gust)*stream,-.4,.4);
    this.legRate+=(-13*(this.legSwing+trail)-2.6*this.legRate+3.4*this.leanRate-1.6*this.pitchRate)*dt;
    this.legSwing+=this.legRate*dt;
    const sideFlow=clamp(.17*this.rollRate+.28*this.swingRate+.74*shear+.058*this.gust,-.32,.32);
    this.driftRate+=(15*(sideFlow-this.legDrift)-3.4*this.driftRate)*dt;
    this.legDrift+=this.driftRate*dt;
    const split=.098*stream*Math.sin(time*3.1+this.gust)+.13*this.rollRate+.08*this.pitchRate;
    this.scissorRate+=(19*(split-this.scissor)-3.1*this.scissorRate)*dt;
    this.scissor+=this.scissorRate*dt;
    this.inflation=f*(.91+.09*smooth(speed/10)-.09*b*b);
    this.flutter=(.008+.024*b*b+.047*(1-f)+.009*Math.abs(this.rollRate))*this.lines;
  }
}
