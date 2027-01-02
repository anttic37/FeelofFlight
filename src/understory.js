import * as T from 'three';
import {rotorFX,washGLSL} from './water-disturbance.js';
import {ATMO} from './atmosphere.js';

// Bake a few families of sprays once. The same indexed geometry and mipmapped
// cutouts are shared across streamed chunks. No transparent sorting or leaf objects.
const wind={value:new T.Vector3()};
export function updateUnderstory(breeze){wind.value.copy(breeze);}
export const isPlant=k=>k===0||k===1||k===3||k===6||k===7||k===9;

function random(seed){
 return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
const textures=new Map();
function spray(kind){
 if(textures.has(kind))return textures.get(kind);
 const shrub=kind===1,reed=kind===3,grain=kind===6,flower=kind===7;
 const rand=random(892+kind*41);
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=shrub?384:256;
 const c=canvas.getContext('2d');
 c.scale(canvas.width/256,canvas.height/256);
 function tint(r,g,b){
  return 'rgb('+[r,g,b].map(n=>Math.round(n*255)).join(',')+')';
 }
 function leaf(x,y,a,w,h,color){
  c.fillStyle=color;c.beginPath();c.ellipse(x,y,w,h,a,0,Math.PI*2);c.fill();
 }
 function stem(x,y,u,v,w,color){
  c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
 }
 if(shrub){
  // Forked shoots behind lighter new leaves, with gaps between the outer tips.
  for(let i=0;i<19;i++){
   const k=(i%2?-1:1)*rand(),x=125+k*28,y=256;
   const u=128+k*91,v=29+k*k*70+rand()*77;
   stem(x,y,u,v,3.8,tint(.36,.26,.17));
   for(let j=0;j<7;j++){
    const t=.32+j*.108,bx=x+(u-x)*t,by=y+(v-y)*t;
    const ex=bx+(j%2?1:-1)*(9+rand()*20),ey=by-7-rand()*14;
    stem(bx,by,ex,ey,1.8,tint(.46,.39,.24));
    for(let n=0;n<19;n++){
     const a=rand()*6.28,d=Math.sqrt(rand())*19;
     const lx=ex+Math.sin(a)*d,ly=ey+Math.cos(a)*d*.83;
     if(ly<10||lx<9||lx>247)continue;
     const f=(.34+.68*(1-ly/260))*(.56+.61*rand())*(.78+.22*t);
     const size=3.4+rand()*4.7;
     leaf(lx,ly,a,size*(.34+.28*rand()),size,tint(f*(.82+.31*rand()),f,f*.79));
    }
   }
  }
 }else{
  const count=grain?64:reed?54:112;
  for(let i=0;i<count;i++){
   const t=rand()*2-1,x=128+t*(grain?89:60),y=258;
   const s=(rand()-.5)*(grain?33:78)+t*(grain?7:42);
   const h=(grain?173:reed?113:67)+rand()*(grain?45:119)-Math.abs(t)*24;
   const u=x+s,v=y-h,w=1.1+rand()*(reed?5:3.1);
   const f=.47+.52*rand();
   const grad=c.createLinearGradient(x,y,u,v);
   grad.addColorStop(0,tint(f*.28,f*.35,f*.23));
   grad.addColorStop(.62,tint(f*.88,f,f*.68));
   grad.addColorStop(1,tint(1,f*1.14,f*.92));
   c.fillStyle=grad;c.beginPath();c.moveTo(x-w,y);
   c.quadraticCurveTo(x+.19*s-w,y-h*.85,u,v);
   c.quadraticCurveTo(x+.19*s+w,y-h*.85,x+w,y);c.fill();
  }
  for(let i=0;i<(grain?29:flower?9:reed?5:13);i++){
   const x=128+(rand()-.5)*157,s=(rand()-.5)*51,u=x+s,y=17+rand()*78;
   const f=.64+.35*rand();
   stem(x,256,u,y,1.35,tint(f*.94,f,.52));
   if(flower){
    for(let j=0;j<7;j++){
     const a=j*6.28/7;
     leaf(u+Math.cos(a)*4.6,y+Math.sin(a)*3.3,a,4.2,2.1,'#ffb32a');
    }
    leaf(u,y,0,3.2,2.3,'#b2510c');
   }else if(reed)leaf(u,y+.5,s/220,2.7,12,'#8e5e3d');
   else for(let j=0;j<9;j++){
    const side=j%2?1:-1;
    leaf(u+side*2-j*s*.009,y+j*2,side*.54,grain?1.95:1.05,grain?5:3,tint(1,f,.59));
   }
  }
 }
 const tex=new T.CanvasTexture(canvas);
 tex.premultiplyAlpha=false;
 textures.set(kind,tex);
 return tex;
}

// Sloping sprays overlap in 3D so the foliage also reads from above.
// Vertex normals describe the clump rather than the individual planes.
export function plantPatch(kind){
 const shrub=kind===1||kind===9,hedge=kind==='hedge';
 const grain=kind===6,reed=kind===3;
 const rand=random(221+(hedge?8:kind)*151);
 const pos=[],uv=[],norm=[],colors=[],indices=[];
 function card(x,z,y,a,w,h,lean,value){
  const c=Math.cos(a),s=Math.sin(a),base=pos.length/3,flip=rand()<.5;
  for(let j=0;j<4;j++){
   const t=j>>1,side=(j%2)-.5,r=side*w*(1.-t*.11),depth=(lean+side*.12*w)*t;
   const u=x+c*r+s*depth,v=z-s*r+c*depth;
   pos.push(u,y+h*t,v);
   uv.push(flip?1-(j%2):j%2,t);
   const f=(.49+.58*t)*value;
   colors.push(f*(.92+.11*t),f,f*(1.04-.16*t));
   const nx=.29*s+.21*u,nz=.29*c+.21*v;
   norm.push(nx,.83+.17*t,nz);
  }
  indices.push(base,base+1,base+2,base+2,base+1,base+3);
 }
 if(shrub||hedge){
  const low=kind===9;
  for(let i=0;i<11;i++){
   const a=i*2.399+rand()*.45,k=Math.sqrt(i/11);
   const r=k*(hedge?.61:low?.92:1.16);
   const h=(hedge?1.61:low?1.13:1.56)*(1.02-.46*k*k)*(.89+.25*rand());
   card(Math.sin(a)*r,Math.cos(a)*r,-.23,a+rand()-.5,(hedge?1.4:1.54)*(.83+rand()*.37),h,
    (.24+.48*k)*(hedge?.77:1),.95+.51*rand());
  }
 }else{
  const count=grain?12:reed?14:12;
  for(let i=0;i<count;i++){
   const a=i*2.4+rand()*.65,k=Math.sqrt(i/count),r=k*(reed?2.16:2.4)*(.73+.33*rand());
   const x=grain?(i%4-1.5)*.98:Math.sin(a)*r;
   const z=grain?((i/4|0)-1)*.64:Math.cos(a)*r*.77;
   const h=grain?.96+rand()*.23:reed?1.15+.66*rand():(.66+.48*rand())*(1-.38*k);
   // Cross the tufts at the roots; no single edge-on row at grazing angles.
   const facing=grain?(i%2?-.58:.58):a+rand()*2.9;
   card(x,z,-.14,facing,.81+.32*rand(),h,.11+.22*rand(),.96+.38*rand());
   if(!grain)card(x+.06,z-.05,-.14,facing+1.52,.62+.24*rand(),.87*h,.11+.15*rand(),1.08);
  }
 }
 const geo=new T.BufferGeometry();
 for(const [name,data,size] of [['position',pos,3],['normal',norm,3],['uv',uv,2],['color',colors,3]])
  geo.setAttribute(name,new T.Float32BufferAttribute(data,size));
 geo.setIndex(indices);return geo;
}
export function plantMaterial(kind,color=0xffffff){
 const hedge=kind==='hedge',site=kind==='site',shrub=hedge||site||kind===1||kind===9;
 const mat=new T.MeshStandardMaterial({roughness:1,color,map:spray(shrub?1:kind),alphaTest:shrub?.39:.35,side:T.DoubleSide,vertexColors:true});
 const range=hedge?[2300,3600]:site?[700,1300]:kind===9?[475,810]:kind===6||kind===7?[107,244]:[185,420];
 mat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,ATMO,rotorFX,{uBreeze:wind,uPatchRange:{value:new T.Vector2(...range)},uFlex:{value:shrub?.041:.145}});
  // The shared terrain/cloud shadow chunks expect a view-space position.
  shader.vertexShader=washGLSL+'uniform vec3 uBreeze;uniform vec2 uPatchRange;uniform float uFlex;\n'+shader.vertexShader.replace(
   '#include <begin_vertex>',`#include <begin_vertex>
   vec3 base=(modelMatrix*instanceMatrix[3]).xyz;
   float dist=distance(base,cameraPosition);
   float weight=1.-smoothstep(uPatchRange.x,uPatchRange.y,dist);
   transformed*=weight;`).replace('#include <project_vertex>',`
   vec4 center=instanceMatrix*vec4(transformed,1.);
   float phase=dot(base.xz,vec2(.13,.21))+uBreeze.z*2.4;
   float gust=.65+.43*sin(phase)+.17*sin(phase*1.93+position.x*2.3);
   center.xz+=uBreeze.xy*(uFlex*uv.y*gust*weight);
   if(uRotorWash.w>0. && uv.y>0.){
     vec2 v=(modelMatrix*center).xz-uRotorWash.xy;
     float r2=dot(v,v),reach=uRotorRing.x*2.85;
     if(r2<reach*reach){
       float r=sqrt(r2),t=uRotorRing.y;
       float bend=uRotorWash.w*smoothstep(.15,1.9,r)*(1.-smoothstep(.31,1.,r/reach))
          *(.86+.13*sin(r*4.-t*11.+phase)+.09*sin(r*8.-t*16.));
       if(uJetWash){
         vec4 flow=jetField((modelMatrix*center).xz,base.y);
         v=flow.xy*max(.1,r);
         bend=min(2.4,flow.w*2.7)*(1.-smoothstep(.58,1.,r/reach))
           *(.91+.12*sin(flow.z*7.-t*13.+phase));
       }
       float h=length(instanceMatrix[1].xyz)*max(.0,position.y+(uFlex<.1?.23:.14))*weight;
       float a=clamp(bend*uFlex*10.4,0.,1.35);
       center.xz+=(v+.23*vec2(-v.y,v.x))*(sin(a)*h/max(.1,r));
       center.y-=h*(1.-cos(a));
     }
   }
   vec4 mvPosition=modelViewMatrix*center;
   gl_Position=projectionMatrix*mvPosition;`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',`
   #include <normal_fragment_begin>
   normal*=faceDirection;`).replace('#include <emissivemap_fragment>',`
   #include <emissivemap_fragment>
   totalEmissiveRadiance+=diffuseColor.rgb*uAtmSunPower*(.048+.34*pow(max(0.,vFogMu),5.));`);
 };
 return mat;
}
