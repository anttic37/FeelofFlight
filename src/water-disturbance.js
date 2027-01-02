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
// Jet contact points in world XZ, surface elevation and local pressure.
const hits=Array.from({length:4},()=>new Vector4(0,0,0,0));
const origin=new Vector3();
// Keep the rays above the surface too. A tall crown can be in the slipstream
// even when the air has completely dispersed by the time it reaches ground.
export const airJets=Array.from({length:4},()=>({
  from:new Vector3(),slope:new Vector3(),power:0,rotor:false
}));
export const rotorFX={uRotorWash:{value:wash},uRotorRing:{value:ring},
  uJetHits:{value:hits},uJetWash:{value:false}};
const surge=new Vector4(0,0,0,-1),surgeFront={value:0};
export function setSurge(p,t,radius=0){
  surgeFront.value=radius;
  if(t<0||t>=16)surge.w=-1;
  else surge.set(p.x,p.z,p.y,t);
}
export const waterFX={...rotorFX,uSurgeFront:surgeFront,uSurge:{value:surge},uWake:{value:wake},uFlow:{value:flow},uSplash:{value:splash},uDrift:{value:drift}};

function clearJets(){
  wash.w=0;
  rotorFX.uJetWash.value=false;
  for(const hit of hits)hit.w=0;
}

export function clearWaterFX(){
  surge.w=-1;
  wake.w=splash.w=ring.y=0;
  for(const ray of airJets)ray.power=0;
  clearJets();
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
    if(h<55){
      axis.set(0,1,0).applyEuler(tilt.set(m.discPitch,0,m.discBank,'YXZ')).applyQuaternion(m.quat);
      const rpm=m.rotorRPM/590;
      const travel=(h+1.16)/Math.max(9,(12+9*m.throttle)*rpm*axis.y);
      const x=pos.x+travel*(wind.x-.72*vel.x)-axis.x*(h+1.16);
      const z=pos.z+travel*(wind.z-.72*vel.z)-axis.z*(h+1.16);
      const airspeed=Math.hypot(vel.x-wind.x,vel.z-wind.z);
      const ray=airJets[0];
      ray.rotor=true;
      ray.from.copy(pos);ray.from.y+=1.16;
      ray.slope.set((x-pos.x)/(h+1.16),0,(z-pos.z)/(h+1.16));
      ray.power=Math.min(1,rpm*rpm*(.12+1.37*m.throttle))*
        MathUtils.smoothstep(axis.y,.23,.87)*(1-.88*MathUtils.smoothstep(airspeed,6,36));
      strength=ray.power*(1-MathUtils.smoothstep(h,1,14));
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

// Trace once per nozzle per tick. The emitter and all surface shaders use
// the same impacts, including when only one pair is over water.
function advanceJets(dt,m,ducts){
  const power=m.crashed?0:m.throttle**2*m.powerFactor*m.surfaces.propeller;
  const altitude=power>.015?m.altitude:Infinity;
  let peak=0,cx=0,cz=0,sum=0;
  for(let i=0;i<4;i++){
    const hit=hits[i],{mouth,rear}=ducts[i];
    if(!m.crashed)mouth.updateWorldMatrix(true,false);
    let target=0;
    if(altitude<65){
      axis.set(0,0,1).transformDirection(mouth.matrixWorld);
      if(axis.y<-.15){
        origin.setFromMatrixPosition(mouth.matrixWorld);
        const slope=-1/axis.y,ray=airJets[i],delay=1/(65+95*power);
        ray.rotor=false;
        ray.from.copy(origin);
        ray.slope.set((axis.x+(m.wind.x-.4*m.vel.x)*delay)*slope,0,
          (axis.z+(m.wind.z-.4*m.vel.z)*delay)*slope);
        ray.power=Math.min(1.35,power)*(rear?1.18:1.04)*MathUtils.smoothstep(-axis.y,.15,.86);
        let range=altitude<26?(origin.y-Math.max(0,m.surfaceAt(origin.x,origin.z).h))*slope:0;
        if(range>0&&range<26){
          // Correct the intersection for sloping ground below a tilted duct.
          const ground=m.surfaceAt(origin.x+axis.x*range,origin.z+axis.z*range);
          range=(origin.y-Math.max(0,ground.h))*slope;
          target=ray.power*
            MathUtils.smoothstep(range,0,.36)*(1-MathUtils.smoothstep(range,2,24));
          if(target>.002){
            const x=origin.x-axis.y*range*ray.slope.x;
            const z=origin.z-axis.y*range*ray.slope.z;
            if((x-hit.x)**2+(z-hit.y)**2>100)hit.w=0;
            hit.set(x,z,Math.max(0,ground.h),hit.w);
          }else target=0;
        }
      }
    }
    hit.w=MathUtils.damp(hit.w,target,target>hit.w?14:5.2,dt);
    if(!target&&hit.w<.002)hit.w=0;
    peak=Math.max(peak,hit.w);
    sum+=hit.w;cx+=hit.x*hit.w;cz+=hit.y*hit.w;
  }
  rotorFX.uJetWash.value=peak>0;
  if(!peak){wash.w=0;return;}
  wash.set(cx/sum,cz/sum,0,peak);
  ring.x=4.35+.095*MathUtils.clamp(m.altitude,0,22);
  ring.y+=dt*(1.17+.58*peak);
}

export function advanceWaterFX(dt,phys,ducts){
  for(const ray of airJets)ray.power=0;
  if(phys.isHarrier&&ducts)advanceJets(dt,phys,ducts);
  else{
    if(rotorFX.uJetWash.value)clearJets();
    if(phys.isHeli||wash.w)advanceRotor(dt,phys);
  }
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

export const washGLSL=`
uniform vec4 uRotorWash;
uniform vec2 uRotorRing;
uniform bool uJetWash;
uniform vec4 uJetHits[4];
// Four tight impingement zones merge into one outward-moving wall jet.
// xy = direction, z = radius from nearest live core, w = combined pressure.
vec4 jetField(vec2 p,float height){
  vec2 flow=vec2(0.);
  float core=100.,load=0.;
  for(int i=0;i<4;i++){
    vec4 hit=uJetHits[i];
    vec2 d=p-hit.xy;
    float r2=dot(d,d);
    float weight=hit.w*(1.-smoothstep(.65,2.1,abs(height-hit.z)));
    if(weight>.001){
      float f=weight/(1.+.14*r2);
      // Give direction to the closest jet while summing pressure over
      // the wider footprint. The outflow turns upward between the cores.
      flow+=d*(f/(.14+r2));
      load+=f;
      core=min(core,r2);
    }
  }
  return vec4(flow*inversesqrt(.0001+dot(flow,flow)),sqrt(core),min(load,1.8));
}
`;
export const waterFXGLSL=`
uniform vec4 uWake,uFlow,uSplash,uDrift,uSurge;
uniform float uSurgeFront;
${washGLSL}
float foamNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 a=fract((i.x+vec4(0.,1.,0.,1.))*.13787+(i.y+vec4(0.,0.,1.,1.))*.23876);
  a=fract((a+17.1)*a*27.3);
  return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y);
}
// Tilt the existing reflective surface. The two outward wave trains
// break into white caps where the radial flow rolls over on itself.
vec3 washRipples(vec3 world,float pixel){
  if(uRotorWash.w<=0.||pixel>.38)return vec3(0.);
  if(!uJetWash&&abs(world.y-uRotorWash.z)>2.)return vec3(0.);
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
  if(uJetWash){
    vec4 field=jetField(world.xz,world.y);
    float nearJet=1.-smoothstep(.35,2.6,field.z);
    float swirl=foamNoise(d*.48+vec2(.34,.21)*t);
    float phase=mix(r,field.z,nearJet)+.96*curl+.29*rip+1.44*swirl;
    phase+=smoothstep(1.,6.,r)*dot(dir,vec2(.7,-.6))*1.28;
    float wave=sin(phase*5.2-t*12.);
    float chop=sin(phase*13.-t*18.+rip*5.);
    float k=min(1.28,field.w*1.43)*(1.-smoothstep(1.62,2.68,r/radius))
      *(1.-smoothstep(.07,.38,pixel));
    float lip=smoothstep(.15,.83,field.z);
    float white=smoothstep(.47,1.42,.27*wave+.21*chop+.55*rip+.61*curl+.47*swirl);
    float foam=lip*(.025+.21*nearJet+.79*white);
    vec2 slope=field.xy*(.22*wave+.12*chop+.31*nearJet*(1.-lip))
      +vec2(-field.y,field.x)*.55*(rip-.5);
    return vec3(slope*k,min(.92,foam*k));
  }
  float phase=r+.53*curl+.18*rip;
  float a=sin(phase*9.8-t*13.);
  float b=sin(r*18.3-t*20.+rip*5.+curl*4.);
  float k=uRotorWash.w*smoothstep(.04,.65,r/radius)*(1.-smoothstep(.85,2.68,r/radius))
         *(1.-smoothstep(.07,.38,pixel));
  float crest=smoothstep(.61,1.54,.48*a+.32*b+.96*rip);
  float foam=crest*(.03+.37*curl)*smoothstep(.26,.86,r/radius);
  return vec3(dir*(.092*a+.057*b)+vec2(-dir.y,dir.x)*.24*(rip-.5),foam)*k;
}
// Broad aerated pool and returning waves on the actual reflective surface.
vec3 rotorRipples(vec3 world,float pixel){
  vec3 water=washRipples(world,pixel);
  float t=uSurge.w;
  if(t<0.||abs(world.y-uSurge.z)>2.)return water;
  vec2 rel=world.xz-uSurge.xy;
  float radius=length(rel);
  float front=uSurgeFront;
  if(radius>front+95.)return water;
  float curl=foamNoise(rel*.022+t*.23);
  float spray=foamNoise(rel*.127+curl*2.-t*.29);
  float grain=mix(spray,.5,smoothstep(3.,16.,pixel));
  float r=radius+23.*(curl-.5)+6.*(grain-.5);
  float spread=17.+min(24.,pixel)+2.*t;
  float gap=r-front;
  float rim=(1.-smoothstep(0.,spread,abs(gap)))*(1.-smoothstep(4.,6.,t));
  float roll=r-174.*sqrt(t);
  float secondary=1.-smoothstep(2.,spread,abs(roll));
  float inner=1.-smoothstep(2.,spread,abs(r-105.*sqrt(t)));
  float froth=1.-smoothstep(0.,min(front,244.+13.*t),r);
  float fade=1.-smoothstep(6.,16.,t);
  float slope=rim*clamp(gap/spread,-1.,1.)+.58*secondary*sin(roll*.105)+froth*(grain-.5)*.51;
  water.xy+=rel/max(radius,1.)*slope*fade;
  float lace=smoothstep(.15,.83,grain*.63+curl*.37);
  water.z=max(water.z,fade*min(.98,(rim*1.35+.9*secondary+.61*inner+froth)*(.35+.91*lace)));
  return water;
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
