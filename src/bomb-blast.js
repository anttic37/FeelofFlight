import * as T from 'three';
import {strikeWater} from './water-disturbance.js';
import {SURFACE_TINT} from './atmosphere.js';

// Tileable turbulence, sampled at different scales as a fireball rolls
// into a sooty plume. A single channel with mipmaps keeps distant hits stable.
function turbulence(){
  const data=new Uint8Array(256*256);
  for(let size=8;size<=128;size*=2){
    const grid=Float32Array.from({length:size*size},()=>Math.random());
    const at=(x,y)=>grid[(y%size)*size+x%size];
    for(let i=0;i<data.length;i++){
      const u=(i%256)*size/256,v=(i>>8)*size/256,x=Math.floor(u),y=Math.floor(v);
      const a=T.MathUtils.smoothstep(u-x,0,1),b=T.MathUtils.smoothstep(v-y,0,1);
      data[i]+=Math.round(102*Math.pow(8/size,.56)*(
        (1-b)*((1-a)*at(x,y)+a*at(x+1,y))+b*((1-a)*at(x,y+1)+a*at(x+1,y+1))));
    }
  }
  const tex=new T.DataTexture(data,256,256,T.RedFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}

// One stream handles opaque-coloured smoke, dust and foam. A second
// additive stream carries the soft flash and hot streaks.
function stream(root,noise,capacity,glow){
  const g=new T.InstancedBufferGeometry(),quad=new T.PlaneGeometry(2,2);
  g.setIndex(quad.index);g.setAttribute('position',quad.attributes.position);
  function attr(name){
    const a=new T.InstancedBufferAttribute(new Float32Array(4*capacity),4);
    g.setAttribute(name,a.setUsage(T.DynamicDrawUsage));
    return a;
  }
  const centre=attr('centre'),shape=attr('shape'),life=attr('life');
  const floor=new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage);
  g.setAttribute('baseHeight',floor);
  const mat=new T.ShaderMaterial({
    uniforms:{field:{value:noise},lightTint:{value:SURFACE_TINT}},
    transparent:true,depthWrite:false,toneMapped:false,
    blending:glow?T.AdditiveBlending:T.NormalBlending,
    vertexShader:`
      attribute vec4 centre,shape,life;
      attribute float baseHeight;
      varying vec2 st;
      varying vec4 state;
      varying float offset,above;
      void main(){
        st=position.xy;state=life;
        vec4 mv=modelViewMatrix*vec4(centre.xyz,1.);
        state.w*=smoothstep(.2,centre.w*.85,-mv.z);
        vec2 p=st*centre.w;
        above=1.;
        if(life.x==3.){
          mv.xyz+=mat3(modelViewMatrix)*vec3(p.x,0.,p.y);
        }else{
          vec2 dir=(mat3(modelViewMatrix)*shape.xyz).xy;
          float d=length(dir);
          if(d>.001){
            dir/=d;
            p=vec2(dir.y,-dir.x)*p.x+dir*p.y*(1.+d);
          }
          mv.xy+=p;
          above=(centre.y-baseHeight+dot(modelViewMatrix[1].xy,p))/centre.w;
        }
        offset=shape.w;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform sampler2D field;
      uniform vec3 lightTint;
      varying vec2 st;
      varying vec4 state;
      varying float offset,above;
      void main(){
        float r2=dot(st,st);
        if(r2>=1.)discard;
        float kind=floor(state.x+.5),t=state.y,k=state.z;
        float opacity=state.w*smoothstep(-.02,.37,above);
        vec3 col;
        ${glow?`
          col=mix(vec3(1.,.24,.032),vec3(1.,.85,.54),k);
          if(kind==2.)col=vec3(.68,.9,1.);
          opacity*=exp(-5.6*r2)*(1.-r2);
        `:`
          vec2 uv=st*.32+vec2(offset,offset*.673-t*.069);
          float n=texture2D(field,uv).r;
          float grain=texture2D(field,uv*2.35+vec2(t*.042,n*.21)).r;
          float billow=n*.72+grain*.48-.54;
          float r=sqrt(r2);
          float body=(1.-smoothstep(.32,.89,r-.61*billow))*(1.-smoothstep(.8,1.,r));
          vec3 light=.08+.92*lightTint;
          if(kind==3.){
            float rim=r-.11*billow;
            opacity*=1.-smoothstep(.91,1.,r);
            opacity*=smoothstep(.5,.82,rim)*(1.-smoothstep(.82,.99,rim))*(.8+billow);
            col=mix(vec3(.86,.61,.34),vec3(.8,.96,1.),k)*light;
          }else if(kind==2.){
            opacity*=body*(.7+.66*billow);
            col=vec3(.78,.93,1.)*light*(.77+.21*st.y+billow);
          }else if(kind==1.){
            opacity*=body*(.83+billow);
            col=mix(vec3(.19,.13,.083),vec3(.54,.42,.29),clamp(.45+billow+st.y*.26,0.,1.))*light;
          }else{
            float heat=clamp(k+billow*.95-r*.54,0.,1.);
            vec3 coal=vec3(.083,.075,.067)*light*(.78+st.y*.49+billow*2.);
            vec3 fire=mix(vec3(.53,.032,.002),vec3(2.6,.38,.015),smoothstep(.07,.55,heat));
            fire=mix(fire,vec3(5.,3.8,1.35),smoothstep(.53,1.,heat));
            col=mix(coal,fire,smoothstep(.02,.23,heat));
            opacity*=body;
          }
        `}
        gl_FragColor=vec4(max(col,vec3(0.)),clamp(opacity,0.,1.));
        #include <colorspace_fragment>
      }`
  });
  g.instanceCount=0;
  const mesh=new T.Mesh(g,mat);
  mesh.name=glow?'Blast light and embers':'Rolling smoke and spray';
  mesh.frustumCulled=false;mesh.renderOrder=glow?8:7;mesh.visible=false;
  root.add(mesh);
  let count=0,base=0;
  function add(x,y,z,r,kind,t,k,alpha,seed,dx=0,dy=0,dz=0){
    if(alpha<.005||count>=capacity)return;
    floor.setX(count,base);
    centre.setXYZW(count,x,y,z,r);
    shape.setXYZW(count,dx,dy,dz,seed);
    life.setXYZW(count++,kind,t,k,alpha);
  }
  function flush(){
    mesh.visible=count>0;g.instanceCount=count;
    if(count)for(const a of [centre,shape,life,floor]){
      a.clearUpdateRanges();a.addUpdateRange(0,count*a.itemSize);a.needsUpdate=true;
    }
    count=0;
  }
  return {add,flush,set base(y){base=y;}};
}

const still=new T.Vector3();
export function createBlast(root,heavy){
  const limit=heavy?96:18,noise=turbulence();
  const cloud=stream(root,noise,limit*(heavy?19:7),false);
  const glow=stream(root,noise,limit*(heavy?14:8),true);
  const pool=Array.from({length:limit},()=>({
    pos:new T.Vector3(),age:Infinity,lobes:new Float32Array(12*4)
  }));
  const order=[];
  let cursor=0,active=false;
  function hit(q,water){
    const e=pool[cursor++%limit];
    e.pos.copy(q);e.water=water;e.age=0;e.seed=Math.random()*17;
    // Each lobe keeps the same direction throughout the rising plume.
    // Mix low dust fans, tall dirty columns and split fireballs. Draw the
    // random values at impact so the shape evolves without frame noise.
    const roll=Math.random();
    e.size=.76+.49*Math.random();
    e.tall=(roll<.34?.54:roll<.7?1.52:1)*(.87+.26*Math.random());
    e.fan=roll<.34?1.37:roll<.7?.81:1;
    e.heat=.77+.5*Math.random();
    e.bloom=.64+.73*Math.random();
    e.split=roll>.7?.12+.25*Math.random():0;
    e.count=(heavy?5:3)+Math.floor(Math.random()*(heavy?4:3));
    e.streaks=(heavy?5:2)+Math.floor(Math.random()*(heavy?8:4));
    for(let i=0;i<12;i++){
      const a=e.seed+2.4*i+(Math.random()-.5)*.81,k=i*4,l=e.lobes;
      l[k]=Math.cos(a);l[k+1]=Math.sin(a);l[k+2]=Math.sin(7*a);
      l[k+3]=Math.cos(4*a);
    }
    e.duration=(heavy?(water?3.5:7.6):water?1.7:3.1)*(.78+.36*Math.random());
    active=true;
    if(heavy&&water)strikeWater(q,still,e.size);
    return e;
  }
  function update(dt,wind=still,eye){
    if(!active)return;
    order.length=0;
    for(const e of pool)if(e.age<e.duration){
      e.age+=dt;e.distance=e.pos.distanceToSquared(eye);
      if(e.age<e.duration)order.push(e);
    }
    active=order.length>0;
    order.sort((a,b)=>b.distance-a.distance);
    for(const e of order){
      const {pos:{x,y,z},water,age:t,seed}=e;
      const s=e.size*(heavy?1:.54);
      cloud.base=glow.base=y;
      const far=e.distance>1600*1600;
      const spread=1-Math.exp(-t*3.4/e.bloom);
      const l=e.lobes;
      if(t<1.45){
        const wave=1+(heavy?42:25)*e.size*Math.sqrt(t/1.1);
        cloud.add(x,y,z,wave,3,t,+water,(water?.92:.45)*(1-t/1.45),seed);
      }
      if(t<.99)glow.add(x,y+s*7,z,s*(26+52*spread),water?2:0,t,water?1:.22+.55*(e.heat-.77),
        (water?.4:heavy?1.55:2.25)*e.heat*Math.exp(-t*6.2/e.bloom),seed);
      if(!water&&e.split&&t>e.split&&t<e.split+.86){
        const dt=t-e.split;
        glow.add(x+l[0]*12*s,y+s*10,z+l[1]*12*s,s*(23+17*spread),0,dt,.48,
          1.65*Math.exp(-dt*7),seed+4);
      }
      // Dust skirt racing outwards underneath the slower boiling core.
      const radius=s*e.fan*(5+39*(1-Math.exp(-1.75*t/e.bloom)));
      if(heavy&&t<2.8)for(let i=0;i<(far?3:e.count-1);i++){
        const j=i*4,u=l[j],v=l[j+1],r=radius*(.84+.16*l[j+3]);
        cloud.add(x+u*r,y+1+3*t,z+v*r,s*(4+10*spread+3*t),
          water?2:1,t,0,.81*(1-t/2.8),seed+i*2.4,u*.4,0,v*.4);
      }
      const time=t/e.duration;
      // Keep all lobes for the flash. Fade out alternate wisps as
      // distant, mature smoke overlaps instead of popping at one range.
      const thin=T.MathUtils.smoothstep(t,1.8,3.8)*T.MathUtils.smoothstep(e.distance,22500,160000);
      const n=far||thin===1?Math.min(e.count,4):e.count;
      for(let i=0;i<n;i++){
        const j=i*4,a=seed+i*2.4,b=.5+.5*l[j+2],u=l[j],v=l[j+1];
        const opacity=(1-time*time)*(i<4?1:1-thin);
        if(water){
          const h=Math.max(0,(45+54*b)*Math.sqrt(e.tall)*t-41*t*t);
          const r=s*e.fan*(1+6*t);
          cloud.add(x+u*r,y+h*s*.64,z+v*r,s*(3+6*spread+2*t),2,t,1,
            .94*opacity,a,u*.38,h*.04,v*.38);
        }else{
          const age=Math.max(0,t-(i%2?e.split:0));
          const r=s*e.fan*(2+(7+6*b)*spread+1.6*age);
          const h=s*(3+e.tall*((4+15*b)*spread+(7+4*b)*age));
          const rad=s*(4+(8+7*b)*spread+3.1*age)*(.84+.23*l[j+3]);
          const heat=e.heat*(1.22-.26*b)-age*(.57+.56*b)/e.bloom;
          cloud.add(x+u*r+wind.x*t*.71,y+h,z+v*r+wind.z*t*.71,rad,0,t,
            heat,.99*opacity,a,u*.15,.22*e.tall,v*.15);
        }
      }
      if(water||t>1.82)continue;
      glow.add(x,y+9*s,z,32*s,0,t,.04,.27*(1-t/1.82),seed);
      if(!far)for(let i=0;i<e.streaks;i++){
        const j=i*4,a=seed+2.4*i,u=l[j],v=l[j+1],speed=(17+15*l[j+3])*e.fan;
        const vy=(40+24*l[j+2])*e.tall,h=(vy-25*t)*t;
        if(h<0)continue;
        glow.add(x+u*speed*t,y+h,z+v*speed*t,s*.49,0,t,.36,2.7*(1-t/1.82),
          a,u*speed*.18,(vy-50*t)*.18,v*speed*.18);
      }
    }
    cloud.flush();glow.flush();
  }
  function reset(){
    for(const e of pool)e.age=Infinity;
    active=false;order.length=cursor=0;cloud.flush();glow.flush();
  }
  return {update,hit,reset};
}
