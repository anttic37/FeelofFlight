import * as THREE from 'three';

// One local, world-aligned imprint for the current crash. Terrain LOD changes
// and the runway overlay both read the same mask, even on steep slopes.
const N=512, span=176, scale=N/span, limit=3;
const mask=new Uint8Array(N*N);
const stamp=new THREE.DataTexture(mask,N,N,THREE.RedFormat);
stamp.minFilter=stamp.magFilter=THREE.LinearFilter;
stamp.needsUpdate=true;
const frame=new THREE.Vector3();
const hot=Array.from({length:limit},()=>new THREE.Vector4(0,0,0,0));
export const crashUniforms={
  uScars:{value:stamp},uScarFrame:{value:frame},uBurn:{value:hot}
};
export const SCAR_GLSL=`
if(uScarFrame.z>0.){
  vec2 local=(vGWPos.xz-uScarFrame.xy)*uScarFrame.z;
  if(max(abs(local.x),abs(local.y))<.5){
    float scar=textureLod(uScars,local+.5,0.).r;
    if(scar>.001){
      vec2 uvAsh=mat2(.8,.6,-.6,.8)*(vGWPos.xz-uScarFrame.xy);
      float grain=gnoise(uvAsh*4.2);
      float ash=grain*.58+.42*gnoise(uvAsh*1.35);
      float cover=smoothstep(.04,.89,scar+.38*(ash-.5));
      vec3 soil=mix(vec3(.105,.058,.031),vec3(.034,.024,.019),smoothstep(.42,.99,scar));
      diffuseColor.rgb=mix(diffuseColor.rgb,soil*(.15+1.6*ash),cover*.96);
      for(int i=0;i<3;i++){
        vec3 delta=vGWPos-uBurn[i].xyz;
        float glow=max(0.,1.-dot(delta,delta)*.071);
        totalEmissiveRadiance+=vec3(1.,.137,.009)*glow*glow*uBurn[i].w*scar*(.09+.64*ash);
      }
    }
  }
}
`;

// All flame tongues in a single draw. Blend the red edges normally so the
// flame still has colour in daylight. Wind shears the tops away from the fuel.
function flameBatch(scene){
  const noise=new Uint8Array(128*128);
  for(let i=0;i<noise.length;i++)noise[i]=Math.random()*256;
  const tex=new THREE.DataTexture(noise,128,128,THREE.RedFormat);
  tex.magFilter=tex.minFilter=THREE.LinearFilter;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.needsUpdate=true;
  const geo=new THREE.InstancedBufferGeometry();
  const quad=new THREE.PlaneGeometry(1,1);
  geo.setIndex(quad.index);
  geo.setAttribute('position',quad.attributes.position);
  geo.setAttribute('uv',quad.attributes.uv);
  const roots=new THREE.InstancedBufferAttribute(new Float32Array(limit*6*4),4);
  geo.setAttribute('root',roots.setUsage(THREE.DynamicDrawUsage));
  const wind=new THREE.Vector2(),clock={value:0};
  const mat=new THREE.ShaderMaterial({
    uniforms:{field:{value:tex},time:clock,wind:{value:wind}},
    transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`
      attribute vec4 root;
      uniform vec2 wind;
      varying vec2 st;
      varying float seed;
      varying float nearFade;
      void main(){
        seed=float(gl_InstanceID)*11.317;
        st=uv;
        vec3 p=root.xyz;
        p.y+=(uv.y-.22)*root.w;
        p.xz+=wind*max(0.,uv.y-.22)*root.w*.06;
        vec4 mv=viewMatrix*vec4(p,1.);
        nearFade=smoothstep(.55,1.3+root.w*.7,-mv.z);
        mv.x+=position.x*root.w*.93;
        mv.y+=(uv.y-.22)*root.w*.33;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform sampler2D field;
      uniform float time;
      varying vec2 st;
      varying float seed;
      varying float nearFade;
      float eddy(vec2 p){return texture2D(field,p/128.).r-.5;}
      void main(){
        float y=st.y;
        vec2 p=vec2(st.x*4.+seed,y*3.-time*3.6);
        float drift=eddy(p*.62+time*.47);
        p.x+=drift;
        float f=eddy(p)*.48+eddy(p*2.35-time*1.6)*.27+eddy(p*5.2)*.13;
        float x=abs(st.x-.5+drift*(.08+.31*y));
        float heat=.91-y-.97*x+f*min(1.,y*3.+.22);
        float body=smoothstep(.01,.29,heat)*(1.-smoothstep(.25,.5,x));
        float halo=exp(-12.*(x*x+y*y*.5));
        float edge=smoothstep(.0,.17,min(st.x,1.-st.x));
        float alpha=(body+.20*halo)*smoothstep(.025,.28,y)*(1.-smoothstep(.74,1.,y))*edge;
        vec3 col=mix(vec3(1.,.036,.001),vec3(1.45,.38,.008),smoothstep(.13,.5,heat));
        col=mix(col,vec3(1.7,1.12,.33),smoothstep(.48,.83,heat));
        gl_FragColor=vec4(col,min(1.,alpha)*nearFade);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geo,mat);
  mesh.name='Wreck fires';mesh.frustumCulled=false;mesh.visible=false;
  mesh.renderOrder=6;scene.add(mesh);
  return {mesh,roots,wind,clock};
}

export function createGroundFire(scene,smoke){
  const {mesh,roots,wind,clock}=flameBatch(scene);
  const sites=[];
  const core={trackX:0,trackZ:0,trackTime:-1};
  let dirty=false,uploadIn=0,marks=0,remote=false,elapsed=0;
  const ground=type=>type==='grass'||type==='runway';

  // Rasterise only the small bounding rectangle around each strike. Stronger
  // strikes blacken the centre, sliding panels leave narrower broken grooves.
  function mark(x,z,dx,dz,length,width,strength){
    const cx=(x-frame.x)*scale+N/2,cz=(z-frame.y)*scale+N/2;
    const r=Math.ceil((length+width)*scale);
    if(cx+r<2||cz+r<2||cx-r>N-3||cz-r>N-3)return;
    const inv=1/(Math.hypot(dx,dz)||1),c=dx*inv,s=dz*inv;
    const a=1/(length*scale),b=1/(width*scale);
    for(let j=Math.max(2,Math.floor(cz-r));j<=Math.min(N-3,cz+r);j++){
      for(let i=Math.max(2,Math.floor(cx-r));i<=Math.min(N-3,cx+r);i++){
        const u=(i+.5-cx)*c+(j+.5-cz)*s,v=(j+.5-cz)*c-(i+.5-cx)*s;
        const d=(u*a)**2+(v*b)**2;
        if(d>1)continue;
        const k=j*N+i;
        const streak=Math.sin(v*2.4+.12*u)+Math.sin(v*.91+.15*u);
        const ink=(1-d)*1.48+.14*streak+.38*(Math.random()-.5);
        mask[k]=Math.max(mask[k],strength*255*Math.min(1,Math.max(0,ink)));
      }
    }
    dirty=true;marks++;
  }
  function ignite(p,k){
    if(sites.length>=limit||sites.some(s=>(s.x-p.x)**2+(s.z-p.z)**2<49))return;
    const index=sites.length;
    sites.push({x:p.x,y:p.y,z:p.z,size:1.55+3.4*k,age:0,life:8+17*k,acc:0});
    hot[index].set(p.x,p.y,p.z,0);
    mark(p.x,p.z,1,.6,3.2+3*k,2.4+2.3*k,1);
  }
  function impact(hit,severity,distant){
    if(!ground(hit.type)||hit.source==='obstacle'||hit.gap>.5)return;
    const p=hit.point,v=hit.velocity,speed=Math.hypot(v.x,v.z);
    const dx=speed>.01?v.x/speed:1,dz=speed>.01?v.z/speed:0;
    if(!frame.z){
      frame.set(p.x+dx*36,p.z+dz*36,1/span);
      remote=distant;elapsed=0;
    }
    if(elapsed>6||marks>260)return;
    const k=Math.min(1,severity/35);
    const len=1.6+Math.min(7,speed*.085);
    mark(p.x+dx*len*.55,p.z+dz*len*.55,dx,dz,len,1+2.4*k,.52+.48*k);
    if(severity>11&&(!remote||!sites.length))ignite(p,k);
  }
  function debris(hit){
    if(!frame.z||remote||elapsed>5||!ground(hit.type)||hit.mass<8||marks>260)return;
    const p=hit.pos;
    if(Math.max(Math.abs(p.x-frame.x),Math.abs(p.z-frame.y))>span/2-5)return;
    const size=Math.min(1,Math.sqrt(hit.mass)*.085);
    mark(p.x,p.z,1,.33,.6+size*2,.4+size,.68);
    if(sites.length&&hit.mass>32&&hit.mag>3.7)ignite(p,.28+size*.22);
  }
  function slide(body,type,p,mass){
    if(!frame.z||remote||elapsed>5||marks>=260||!ground(type)||mass<16)return;
    const dx=p.x-body.trackX,dz=p.z-body.trackZ,d2=dx*dx+dz*dz;
    if(d2<1.6)return;
    if(d2<36&&elapsed-body.trackTime<.16){
      mark(p.x-dx*.5,p.z-dz*.5,dx,dz,Math.sqrt(d2)*.65+.43,
        Math.min(.95,.31+mass*.004),.46+Math.random()*.32);
    }
    body.trackX=p.x;body.trackZ=p.z;body.trackTime=elapsed;
  }
  function scrape(contact){
    if(contact.gap>.18)return;
    slide(core,contact.type,contact.point,170);
  }
  function update(dt,phys){
    if(!frame.z||(!dirty&&!sites.length&&elapsed>6))return;
    elapsed+=dt;uploadIn-=dt;
    if(dirty&&uploadIn<=0){stamp.needsUpdate=true;dirty=false;uploadIn=.066;}
    if(!sites.length)return;
    const t=clock.value=elapsed;
    wind.set(phys.wind?.x||0,phys.wind?.z||0).clampLength(0,9);
    let n=0;
    for(let i=0;i<sites.length;i++){
      const s=sites[i];s.age+=dt;
      const heat=Math.min(1,Math.max(0,(s.life-s.age)/5));
      hot[i].w=heat*s.size*(.26+.04*Math.sin(t*21+i)+.03*Math.sin(t*13));
      if(!heat)continue;
      const h=s.size*heat*(1+.6*Math.exp(-s.age*2.6));
      for(let j=0;j<(remote?2:6);j++){
        const a=j*2.4+i*1.52,r=j===0?0:h*(.18+.16*Math.sin(a*.91)**2);
        const size=h*(1-j*.1)*(.92+.17*Math.sin(a+t*9)+.12*Math.sin(j+t*16+i));
        roots.setXYZW(n++,s.x+Math.cos(a)*r,s.y-.15,s.z+Math.sin(a)*r,size);
      }
      s.acc+=dt*(remote?4:3+s.size*2.6);
      while(s.acc>=1){s.acc--;smoke(s,h,heat);}
    }
    mesh.visible=n>0;mesh.geometry.instanceCount=n;
    if(n)roots.needsUpdate=true;
    else sites.length=0;
  }
  function reset(){
    if(frame.z)mask.fill(0);
    frame.set(0,0,0);sites.length=0;mesh.visible=false;
    core.trackTime=-1;
    for(const light of hot)light.w=0;
    marks=elapsed=uploadIn=0;dirty=remote=false;
  }
  return {impact,debris,slide,scrape,update,reset,stats:()=>({marks,fires:sites.filter(s=>s.age<s.life)})};
}
