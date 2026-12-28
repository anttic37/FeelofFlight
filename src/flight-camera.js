import {Vector3, MathUtils} from 'three';
import {fbm1} from './noise.js';

const {clamp,damp}=MathUtils;
export const shots=['CHASE','CLOSE','WING SIDE','HELMET','WINGMAN','TELEPHOTO'];

// At 1.8 km a 24-bit depth buffer with a 0.5 m near plane can put
// surfaces 39 cm apart in the same bin. Zoom doesn't change that.
// Borrow space from the clear sightline, keeping the whole subject
// and its surroundings ahead of the clip plane during a close pass.
export function trackingNear(distance,radius){
  const clearance=Math.max(0,distance-2*radius-12);
  return .5+clearance*Math.min(.51,clearance/3200);
}

// Keep the operator's inertia separate from both the physics and the orbit.
// Work in metres and world space so a roll never reverses the lag.
export class CameraMotion {
  constructor(){
    this.previous=new Vector3();
    this.accel=new Vector3();
    this.spring=new Vector3();
    this.velocity=new Vector3();
    this.temp=new Vector3();
    this.reset();
  }
  reset(){
    this.ready=false;
    this.time=this.buffet=this.dive=0;
    this.accel.setScalar(0);
    this.spring.setScalar(0);
    this.velocity.setScalar(0);
  }
  track(dt,v,speed,gust,enabled,weight=1){
    if(!enabled){if(this.ready)this.reset();return;}
    if(dt<=0)return;
    dt=Math.min(.05,dt);
    this.time+=dt;
    if(!this.ready)this.previous.copy(v);
    this.ready=true;
    const a=this.temp.copy(v).sub(this.previous).divideScalar(dt).clampLength(0,65);
    this.previous.copy(v);
    this.accel.lerp(a,1-Math.exp(-7*dt));
    const rate=7.6/weight;
    this.velocity.multiplyScalar(1-1.55*rate*dt)
      .addScaledVector(this.spring,-rate*rate*dt)
      .addScaledVector(this.accel,-.9*dt);
    this.spring.addScaledVector(this.velocity,dt).clampLength(0,1.3);
    this.dive=damp(this.dive,clamp(-v.y/Math.max(8,v.length()),0,1),4,dt);
    const energy=.66*(speed/150)**2+.28*Math.abs(gust)+.011*this.accel.length();
    this.buffet=damp(this.buffet,clamp(energy,0,1.6),6,dt);
  }
  // Lead the turn across the image, never along the optical axis.
  compose(eye,aim,scale,amount,lead=.075){
    if(!this.ready)return;
    eye.addScaledVector(this.spring,amount*scale);
    const dir=this.temp.subVectors(aim,eye).normalize();
    const along=this.accel.dot(dir);
    dir.multiplyScalar(-along).add(this.accel).multiplyScalar(lead);
    dir.y-=this.dive*.75;
    aim.addScaledVector(dir.clampLength(0,1.65),amount*scale);
  }
  air(camera,strength=1){
    const a=this.buffet*strength*.0025;
    if(a<.00001)return;
    camera.rotateX(a*fbm1(this.time*9.7,51));
    camera.rotateY(a*.7*fbm1(this.time*7.3,52));
    camera.rotateZ(a*.62*fbm1(this.time*4.4,53));
  }
}

// Raise a long lens over intervening ridges without dragging it underground
// when the subject passes a crest. The target itself stays fixed.
export function clearSight(eye,aim,floor,minHeight=.7){
  eye.y=Math.max(eye.y,floor(eye.x,eye.z)+minHeight);
  if(eye.distanceToSquared(aim)<25*25)return;
  for(let i=1;i<8;i++){
    const t=i/8;
    const h=floor(aim.x+(eye.x-aim.x)*t,aim.z+(eye.z-aim.z)*t);
    eye.y=Math.max(eye.y,aim.y+(h+.55-aim.y)/t);
  }
}

export function lens(camera,fov){
  if(Math.abs(camera.fov-fov)<.0001)return;
  camera.fov=fov;
  camera.updateProjectionMatrix();
}
