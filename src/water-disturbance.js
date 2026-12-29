import { Euler, Vector3, Vector4, Vector2, MathUtils } from 'three';

// Shared by the sea and both reservoirs. Disturb the existing surface so
// foam follows displaced water and can't draw on top of a shoreline.
const wake=new Vector4(0,0,0,0),flow=new Vector4(0,1,0,0);
const splash=new Vector4(0,0,0,0),drift=new Vector4(0,0,0,0);
// One footprint for spray, plants and ground cover, even across a shoreline.
// xy = world XZ, z = ground height, w = strength. Radius and phase share
// the simulation clock so pausing also freezes the moving ripples.
const wash=new Vector4(0,0,0,0),ring=new Vector2(3,0);
const axis=new Vector3(),tilt=new Euler();
export const rotorFX={uRotorWash:{value:wash},uRotorRing:{value:ring}};
export const waterFX={...rotorFX,uWake:{value:wake},uFlow:{value:flow},uSplash:{value:splash},uDrift:{value:drift}};

export function clearWaterFX(){
  wake.w=splash.w=wash.w=ring.y=0;
}

export function strikeWater(p,v,k){
  if(k<splash.w*(1-drift.w/4))return;
  splash.set(p.x,p.z,p.y,k);
  const speed=Math.hypot(v.x,v.z),scale=Math.min(.12,12/Math.max(.01,speed));
  drift.set(v.x*scale,v.z*scale,Math.min(1,speed/90),0);
}

function advanceRotor(dt,m){
  const {pos,wind,vel}=m;
  let strength=0;
  if(m.isHeli&&!m.crashed&&m.surfaces.propeller&&m.rotorRPM>60){
    const h=Math.max(0,m.altitude);
    if(h<14){
      axis.set(0,1,0).applyEuler(tilt.set(m.discPitch,0,m.discBank,'YXZ')).applyQuaternion(m.quat);
      const rpm=m.rotorRPM/590;
      const travel=(h+1.16)/Math.max(9,(12+9*m.throttle)*rpm*axis.y);
      const x=pos.x+travel*(wind.x-.72*vel.x)-axis.x*(h+1.16);
      const z=pos.z+travel*(wind.z-.72*vel.z)-axis.z*(h+1.16);
      const airspeed=Math.hypot(vel.x-wind.x,vel.z-wind.z);
      const reach=1-MathUtils.smoothstep(h,1,14);
      strength=Math.min(1,rpm*rpm*(.12+1.37*m.throttle))*reach*
        MathUtils.smoothstep(axis.y,.23,.87)*(1-.88*MathUtils.smoothstep(airspeed,6,36));
      if(strength>.001){
        // No streak joining distant points after a reset or teleport.
        const k=!wash.w||(x-wash.x)**2+(z-wash.y)**2>144?1:1-Math.exp(-dt*13);
        wash.x+=(x-wash.x)*k;wash.y+=(z-wash.y)*k;
        wash.z=Math.max(0,m.surfaceAt(wash.x,wash.y).h);
        ring.x=2.65+.21*h;
      }else strength=0;
    }
  }
  wash.w+=(strength-wash.w)*(1-Math.exp(-dt*(strength>wash.w?7:3.9)));
  if(wash.w<.002&&!strength)wash.w=0;
  if(wash.w)ring.y+=dt*(.74+.36*wash.w);
}

export function advanceWaterFX(dt,phys){
  if(phys.isHeli||wash.w)advanceRotor(dt,phys);
  if(splash.w>0){
    drift.w+=dt;
    if(drift.w>4)splash.w=0;
  }
  const v=phys.vel,p=phys.pos,speed=Math.hypot(v.x,v.z);
  let strength=0;
  if(!phys.crashed&&!phys.grounded&&speed>30){
    const s=phys.surfaceAt(p.x,p.z);
    const agl=p.y-Math.max(s.h,0);
    if(s.type==='water'&&agl<11){
      strength=Math.min(1,(speed-30)/41)*Math.min(1,(11-agl)/8);
      const x=v.x/speed,z=v.z/speed;
      wake.set(p.x,p.z,Math.max(0,s.h),wake.w);
      flow.set(x,z,Math.min(67,speed*.78),0);
    }
  }
  wake.w+=(strength-wake.w)*(1-Math.exp(-dt*(strength?8:3.6)));
  if(wake.w<.002&&!strength)wake.w=0;
}

export const waterFXGLSL=`
uniform vec4 uWake,uFlow,uSplash,uDrift;
uniform vec4 uRotorWash;
uniform vec2 uRotorRing;
float foamNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 a=fract((i.x+vec4(0.,1.,0.,1.))*.13787+(i.y+vec4(0.,0.,1.,1.))*.23876);
  a=fract((a+17.1)*a*27.3);
  return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y);
}
// Tilt the existing reflective surface. The two outward wave trains
// break into white caps where the radial flow rolls over on itself.
vec3 rotorRipples(vec3 world,float pixel){
  if(uRotorWash.w<=0.||abs(world.y-uRotorWash.z)>2.||pixel>.38)return vec3(0.);
  vec2 d=world.xz-uRotorWash.xy;
  float radius=uRotorRing.x;
  if(dot(d,d)>7.3*radius*radius)return vec3(0.);
  float r=length(d),t=uRotorRing.y;
  vec2 dir=d/max(.01,r);
  // Advect in fixed directions, not along dir*t (angular frequency
  // would keep increasing with flight time). Break crests into patches.
  vec2 eddy=vec2(dot(d,vec2(.8,.6)),dot(d,vec2(-.6,.8)));
  float curl=foamNoise(eddy*1.71+vec2(.32,-.53)*t);
  float rip=foamNoise(d*6.9+curl+vec2(-.72,.47)*t);
  float phase=r+.53*curl+.18*rip;
  float a=sin(phase*9.8-t*13.);
  float b=sin(r*18.3-t*20.+rip*5.+curl*4.);
  float k=uRotorWash.w*smoothstep(.04,.65,r/radius)*(1.-smoothstep(.85,2.68,r/radius))
         *(1.-smoothstep(.07,.38,pixel));
  float crest=smoothstep(.61,1.54,.48*a+.32*b+.96*rip);
  float foam=crest*(.03+.37*curl)*smoothstep(.26,.86,r/radius);
  return vec3(dir*(.092*a+.057*b)+vec2(-dir.y,dir.x)*.24*(rip-.5),foam)*k;
}
float disturbedWater(vec3 world,float grain){
  float foam=0.;
  if(uWake.w>0. && abs(world.y-uWake.z)<1.5){
    vec2 d=uWake.xy-world.xz;
    float back=dot(d,uFlow.xy);
    if(back>1. && back<uFlow.z){
      float x=abs(dot(d,vec2(-uFlow.y,uFlow.x)));
      float v=back/uFlow.z;
      float crest=abs(x-2.7-back*.12+(grain-.5)*(1.3+v*3.));
      float wash=1.-smoothstep(.0,.92+3.1*v,crest);
      float fleck=foamNoise(world.xz*1.72+grain);
      foam=uWake.w*wash*smoothstep(.03,.24,v)*(1.-smoothstep(.24,1.,v))*(.07+.66*grain*fleck);
    }
  }
  if(uSplash.w>0. && abs(world.y-uSplash.z)<1.5){
    float age=uDrift.w;
    vec2 delta=world.xz-uSplash.xy-uDrift.xy*(1.-exp(-1.6*age));
    if(dot(delta,delta)<2304.){
      float reach=(1.8+9.*sqrt(age))*(.5+.65*uSplash.w);
      float curl=foamNoise(delta*.42+grain+age*.28);
      float froth=foamNoise(delta*2.7+curl*2.+age*.42);
      vec2 axis=uDrift.xy/max(.001,length(uDrift.xy));
      float along=dot(delta,axis);
      float stretch=uDrift.z*(1.-smoothstep(.6,3.9,age));
      float r=length(delta-axis*along*.42*stretch)+(grain-.5)*(1.+age)+(curl-.5)*2.;
      float rim=1.-smoothstep(.05,1.1+age*.45,abs(r-reach));
      float churn=(1.-smoothstep(reach*.49,reach,r))*(1.-smoothstep(.32,2.9,age));
      float trail=length(delta-axis*clamp(along,-length(uDrift.xy),0.));
      churn=max(churn,stretch*(1.-smoothstep(1.,4.8,trail+curl*1.6)));
      float bubble=smoothstep(.24,.81,.39*froth+.42*curl+.19*grain);
      foam=max(foam,uSplash.w*(1.-smoothstep(.5,4.,age))*max(rim*.74,churn)*(.085+.89*bubble));
    }
  }
  return min(foam,.93);
}`;
