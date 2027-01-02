import * as T from 'three';
import {basinHeight,localPoint} from './island-sites.js';
import {waterSky} from './water-material.js';
import {SURFACE_TINT,SUN_DIR} from './atmosphere.js';

// One mipmapped noise field for the wind ripples, spill and turbulent tail.
// All offsets are in simulation seconds, so the water pauses with the flight.
function noiseMap(){
 const bytes=new Uint8Array(256*256*4);
 let state=18377;
 for(let i=0;i<bytes.length;i++){
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  bytes[i]=state>>>24;
 }
 const tex=new T.DataTexture(bytes,256,256);
 tex.wrapS=tex.wrapT=T.RepeatWrapping;
 tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipMapLinearFilter;
 tex.generateMipmaps=tex.needsUpdate=true;
 return tex;
}
import {waterFX,waterFXGLSL} from './water-disturbance.js';
const common=`
 uniform sampler2D sprayMap;
 uniform float seconds;
 varying vec3 vPool;
 vec4 eddy(vec2 p){return texture2D(sprayMap,p/256.);}
`;

const surface=`
 uniform vec3 lakeSky,lakeHorizon,lakeTint,lightDir;
 varying vec3 vLakeWorld;
 varying float vLower;
`;
const ripples=`
 vec2 p=vPool.xy;
 float depth=max(0.,vPool.z);
 float t=seconds;
 vec2 down=vec2(0.,t*mix(.04,1.9,vLower));
 vec4 swell=eddy((p-down)*.091+vec2(.09*t,.03*t));
 vec2 wind=mat2(.8,.6,-.6,.8)*p;
 vec2 s=eddy(wind*vec2(.38,.72)-vec2(.39,.21)*t+swell.rb).rg-.5;
 vec2 f=eddy(p*vec2(1.46,2.4)-down*.8+vec2(t,-t)+s).ba-.5;
 vec2 g=eddy((wind+down.yx)*vec2(5.,3.)+swell.ag*2.-t*1.65).rg-.5;
 vec2 slope=(s*.094+f*.102+g*.079+(.5-swell.ag)*.055)
             *(.64+.63*swell.r)*mix(.48,1.,smoothstep(.0,2.6,depth));
 vec3 rotor=rotorRipples(vLakeWorld,length(fwidth(vLakeWorld.xz)));
 slope-=rotor.xy;
 vec3 n=normalize(vec3(slope.x,1.,slope.y));
 normal=mat3(viewMatrix)*n;
 vec3 eye=normalize(cameraPosition-vLakeWorld);
 vec3 ray=reflect(-eye,n);
 float viewCos=clamp(dot(n,eye),0.,1.);
 float fres=.024+.935*pow(1.-viewCos,4.7);
 float shore=1.-smoothstep(.45,4.7,depth);
 vec3 pool=mix(vec3(.009,.058,.081),vec3(.018,.119,.118),swell.a);
 vec3 green=mix(pool,vec3(.052,.227,.162),shore);
 float shallows=shore*smoothstep(.24,.79,swell.g*.73+.27*swell.a);
 green=mix(green,vec3(.088,.295,.212),shallows*.69);
 diffuseColor.rgb=green*(.75+.39*swell.g+.17*swell.a);
 // The opaque bed and pebbles remain visible under clear, shallow water.
 float transmit=exp(-depth*(.23+.085*vLower)/sqrt(.437+.563*viewCos*viewCos));
 float alpha=1.-(1.-fres)*transmit;
 float patchiness=eddy(p*.58+vec2(.32*t,-.26*t)+swell.ar).r;
 float froth=eddy((p-down)*2.1+swell.bg*3.+vec2(.41*t,.2*t)).a;
 float swash=depth-.22*(patchiness-.5)-.14*swell.b;
 float fringe=(1.-smoothstep(.04,.44,swash))*smoothstep(.4,.72,patchiness*.35+froth*.22+swell.a*.43);
 vec2 center=vec2(p.x+2.7*(swell.r-.5),p.y-36.);
 float spray=1.-smoothstep(.44,1.18,length(center/vec2(23.,12.))+.4*(froth-.5));
 float plume=(1.-smoothstep(8.,84.,center.y)) * smoothstep(-8.,4.,center.y)
            *(1.-smoothstep(7.,28.,abs(center.x)+6.*(swell.g-.5)));
 float streak=eddy((p-down*2.)*vec2(.64,.22)+swell.ba*2.).g;
 float foam=clamp(fringe*.62+vLower*(spray*(.54+.53*froth)+plume*smoothstep(.35,.8,streak*.6+froth*.4)),0.,1.);
 foam=max(max(foam,rotor.z),disturbedWater(vLakeWorld,froth));
`;
const optics=`
 vec3 sky=mix(lakeHorizon,lakeSky,sqrt(max(0.,ray.y)));
 float banks=smoothstep(-.035,.13+.24*shore,ray.y+.075*(swell.b-.5));
 vec3 bankTint=mix(vec3(.022,.048,.041),vec3(.082,.115,.067),swell.a);
 sky=mix(bankTint*lakeTint,sky,banks);
 float sun=max(0.,dot(ray,lightDir));
 vec3 glint=lakeTint*smoothstep(.01,.17,lightDir.y)*(pow(sun,420.)*.92+pow(sun,53.)*.13);
 vec3 scatter=outgoingLight*(1.-fres)*(1.-transmit)+sky*fres+glint;
 float visibility=smoothstep(0.,.13,depth);
 diffuseColor.a=mix(alpha,1.,foam)*visibility;
 outgoingLight=mix(scatter,vec3(.68,.77,.75)*lakeTint,foam)/max(.04,mix(alpha,1.,foam));
`;

export function addBasinWater(parent,site,clock){
 const map={value:noiseMap()};
 const lake=new T.MeshStandardMaterial({roughness:.36,transparent:true,depthWrite:true});
 const base=lake.onBeforeCompile;
 lake.onBeforeCompile=(shader,r)=>{
  base.call(lake,shader,r);
  Object.assign(shader.uniforms,waterFX,{seconds:clock,sprayMap:map,lakeSky:waterSky.uZenith,
   lakeHorizon:waterSky.uHorizon,lakeTint:{value:SURFACE_TINT},lightDir:{value:SUN_DIR}});
  shader.vertexShader='attribute vec2 bed; varying vec3 vPool,vLakeWorld; varying float vLower;\n'+shader.vertexShader
   .replace('#include <begin_vertex>',`#include <begin_vertex>
    vLower=bed.y;
    vPool=vec3(position.x,position.z,bed.x);
    vLakeWorld=(modelMatrix*vec4(position,1.)).xyz;`);
  shader.fragmentShader=common+surface+waterFXGLSL+'\n'+shader.fragmentShader
   .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+ripples)
   .replace('#include <opaque_fragment>',optics+'\n#include <opaque_fragment>');
 };
 function sheet(w,l,y,z){
  const g=new T.PlaneGeometry(w,l,Math.ceil(w/2.5),Math.ceil(l/2.5));
  g.rotateX(-Math.PI/2);g.translate(0,y,z);
  const a=g.attributes.position,bed=new Float32Array(a.count*2);
  for(let i=0;i<a.count;i++){
   const p=localPoint(site,a.getX(i),a.getZ(i));
   bed[2*i]=site.h+y-basinHeight(site,p.x,p.z,site.h);
   bed[2*i+1]=y<0?1:0;
  }
  g.setAttribute('bed',new T.BufferAttribute(bed,2));
  const mesh=new T.Mesh(g,lake);
  mesh.name=y<0?'Tailwater':'Reservoir';mesh.receiveShadow=true;mesh.renderOrder=-2;
  parent.add(mesh);
 }
 sheet(288,275,0,-137.5);
 sheet(132,310,-46,165);

 const fall=new T.PlaneGeometry(24,56,64,32),a=fall.attributes.position;
 for(let i=0;i<a.count;i++){
  const t=1-fall.attributes.uv.getY(i),x=a.getX(i);
  a.setXYZ(i,x*(1+.48*t),1-49*t*t,8+28*t+.26*Math.sin(x*2.7)+.21*Math.sin(x*.81));
 }
 fall.computeVertexNormals();
 const spill=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.46,transparent:true});
 spill.forceSinglePass=true;
 spill.onBeforeCompile=(shader,r)=>{
  base.call(spill,shader,r);
  Object.assign(shader.uniforms,{seconds:clock,sprayMap:map});
  shader.vertexShader='varying vec3 vPool;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n vPool=vec3(uv.x,1.-uv.y,0.);');
  shader.fragmentShader=common+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec2 flow=vec2(vPool.x*34.,vPool.y*12.-seconds*5.7);
   flow.x+=.92*(eddy(flow*vec2(.14,.46)).b-.5)*vPool.y;
   vec4 streams=eddy(flow);
   vec4 mist=eddy(flow*vec2(2.4,3.8)+streams.ar*1.7+seconds*.7);
   float froth=smoothstep(.32,1.,.52*streams.g+.38*mist.r+.52*vPool.y);
   froth*=.89+.11*mist.a;
   diffuseColor.rgb=mix(vec3(.035,.16,.17),vec3(.74,.82,.8),froth)*(.78+.36*mist.g);
   diffuseColor.a=smoothstep(0.,.077, min(vPool.x,1.-vPool.x)+.039*(mist.r-.5))*(.8+.2*froth);`);
 };
 // Wind-blown droplets at the impact point, one batched point draw.
 const dust=new T.BufferGeometry(),starts=[];
 for(let i=1;i<=220;i++){
  starts.push((i*.618034%1-.5)*34,i*.414214%1,i*.732051%1);
 }
 dust.setAttribute('position',new T.Float32BufferAttribute(starts,3));
 const veil=new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  uniforms:{seconds:clock,light:{value:SURFACE_TINT}},
  vertexShader:`
   uniform float seconds;
   varying float opacity;
   void main(){
    float t=fract(position.z+seconds*(.44+.32*position.y));
    float a=position.z*98.;
    vec3 p=vec3(position.x+sin(a)*t*6.,-46.+(3.+position.y*7.)*t*(2.-t),37.+cos(a)*3.+t*9.);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp((1.+t*3.)*760./max(1.,-mv.z),1.,146.);
    opacity=.34*(1.-t)*smoothstep(.0,.13,t)*(1.-smoothstep(450.,1150.,-mv.z));
   }`,
  fragmentShader:`
   uniform vec3 light;
   varying float opacity;
   void main(){
    vec2 p=gl_PointCoord*2.-1.;
    float fade=max(0.,1.-dot(p,p));
    gl_FragColor=vec4(vec3(.8,.89,.92)*light,opacity*fade*fade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 });
 const mist=new T.Points(dust,veil);
 dust.boundingSphere=new T.Sphere(new T.Vector3(0,-40,40),32);
 mist.name='Spillway mist';parent.add(mist);
 const chute=new T.Mesh(fall,spill);chute.userData.solidBounds=[];chute.name='Spillway';chute.renderOrder=-1;parent.add(chute);
}
