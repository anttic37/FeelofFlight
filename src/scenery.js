import * as T from 'three';
import {heightAt,BASIN,PEAK,runwayInfluence} from './heightcore.js';
import {basinHeight,localPoint} from './island-sites.js';
import {groundPad,commitGround,paintLane} from './asset-ground.js';

// Each site has one opaque draw, but separate contact volumes in site coordinates.
export function model(){
 const vertices=[],colors=[],normals=[],bounds=[],color=new T.Color();
 function part(g,col,x,y,z,solid=true){
  g.translate(x,y,z);
  if(solid){g.computeBoundingBox();bounds.push(g.boundingBox);}
  const {position:p,normal:n}=g.attributes;
  color.setHex(col);
  for(let i=0;i<(g.index?.count??p.count);i++){
   const j=g.index?g.index.getX(i):i;
   vertices.push(p.getX(j),p.getY(j),p.getZ(j));
   normals.push(n.getX(j),n.getY(j),n.getZ(j));colors.push(color.r,color.g,color.b);
  }
  g.dispose();
 }
 function box(col,x,y,z,w,h,d,solid=true){part(new T.BoxGeometry(w,h,d),col,x,y,z,solid);}
 function drum(col,x,y,z,r,h,top=r,solid=true){part(new T.CylinderGeometry(top,r,h,16),col,x,y,z,solid);}
 function beam(col,a,b,width,solid=false){
  const vec=new T.Vector3().subVectors(b,a),p=a.clone().lerp(b,.5);
  const g=new T.BoxGeometry(width,vec.length(),width);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),vec.normalize()));
  part(g,col,p.x,p.y,p.z,solid);
 }
 function finish(){
  const g=new T.BufferGeometry();
  for(const [name,data] of Object.entries({color:colors,position:vertices,normal:normals}))g.setAttribute(name,new T.Float32BufferAttribute(data,3));
  return g;
 }
 return {part,box,drum,beam,finish,bounds};
}
const V=(x,y,z)=>new T.Vector3(x,y,z);
const stone=0x938e82,steel=0x414d54,red=0xb64630,ivory=0xeee7d6;
const angle=p=>Math.atan2(p.s,p.c);
function floor(p,u,v){const q=localPoint(p,u,v);return heightAt(q.x,q.z)-p.h;}
export function createScenery(scene,obstacles,inApproach){
 const sites=[],clock={value:0},mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.78});
 let lamp;
 function place(site,name,m){
  sites.push({...site,name});
  const mesh=new T.Mesh(m.finish(),mat);
  mesh.name=name;mesh.position.set(site.x,site.h,site.z);mesh.rotation.y=angle(site);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.userData.solidBounds=m.bounds;mesh.userData.collisionObstacle=true;
  scene.add(mesh);return mesh;
 }
 function free(x,z,r){
  return !inApproach(x,z)&&!runwayInfluence(x,z)&&obstacles.every(q=>Math.hypot(q.x-x,q.z-z)>r)
   &&sites.every(q=>Math.hypot(q.x-x,q.z-z)>r+410);
 }
 if(BASIN){
  const m=model(),{box,beam}=m;
  // Spillway outlets, buttresses, powerhouse.
  box(stone,0,-24,3,190,57,12);
  box(0xc9bd9f,0,4.7,3,192,1,13);
  for(let i=-6;i<=6;i++){
   box(0xafa896,i*14,-22,10,3,53,4);
   box(steel,i*14,6,3,2,2,2);
  }
  box(ivory,31,-31,22,25,23,23);box(steel,31,-19,22,26,2,24);
  for(let i=0;i<5;i++)box(0x374855,21+i*5,-24,33.6,2.7,6,.5,false);
  // A clear central span, with cables and hangers above the deck.
  const deck=8.5;
  box(0x4c5557,0,deck,180,254,2.6,13);
  for(const side of [-1,1]){
   const z=180+side*6.2;
   box(red,0,deck+1.9,z,254,1.3,.5);
   for(const x of [-77,77]){
    box(red,x,-3,z,4,113,3.8);
    if(side===1)for(const y of [39,51])box(red,x,y,180,4,3,15);
   }
   let last;
   for(let i=-16;i<=16;i++){
    const x=i*7.7,y=Math.abs(i)>10?52-(Math.abs(i)-10)*6.8:21+.31*i*i;
    const top=V(x,y,z);
    if(last)beam(red,last,top,.8,true);
    if(i%10)beam(steel,V(x,deck+2,z),top,.33,true);
    last=top;
   }
   const road=[];
   for(let u=96;u<=236;u+=10)road.push(localPoint(BASIN,side*u,180));
   paintLane(road,7,.82);
  }
  for(const side of [-1,1]){
   // Butt the deck into the banks even where the gorge curves away.
   box(stone,side*118,-2,180,18,21,14);
  }
  // A segmented parapet and white lane dashes keep the span legible on approach.
  for(let i=-11;i<=11;i++){
   box(0xe4ddbb,i*11,9.84,180,4,.08,.21,false);
   for(const side of [-1,1])box(0xd0cec5,i*11,10.96,180+side*6.2,.35,.42,.35,false);
  }
  for(const z of [174.65,185.35])box(0xe5dda7,0,9.84,z,248,.09,.16,false);
  for(let i=-6;i<=6;i++){
   box(steel,i*14,2.4,9.2,10,2.3,.5,false);
   box(0x756e63,i*14,-22,12.2,1.7,52,.65,false);
  }
  const dam=place(BASIN,'Highwater',m);
  // Bake bed depth in the existing water meshes. Both surfaces lie inside
  // the fully carved region, so no terrain noise or render target is needed.
  const water=new T.MeshStandardMaterial({color:0x326468,roughness:.31,metalness:.09});
  water.onBeforeCompile=s=>{
   s.uniforms.seconds=clock;
   s.vertexShader='attribute float bedDepth;attribute float downstream;varying vec4 lake;\n'+s.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n lake=vec4(position.xy,bedDepth,downstream);');
   s.fragmentShader='varying vec4 lake;uniform float seconds;\n'+s.fragmentShader.replace('#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
     vec2 q=lake.xy;
     float t=seconds,px=length(fwidth(q));
     float broad=sin(q.x*.072+q.y*.046+sin(q.y*.13)+t*.29);
     float crosswave=sin(dot(q,vec2(.31,-.52))+t*1.35+1.6*broad);
     float rip=sin(q.y*1.86+t*2.5+sin(q.x*.37)+crosswave);
     float fine=1.-smoothstep(.42,2.7,px);
     vec3 wave=vec3(.035*crosswave+.02*broad,0.,.049*rip*fine+.019*crosswave);
     normal=normalize(normal+mat3(viewMatrix)*wave);
     float shoal=1.-smoothstep(.0,7.8,lake.z+.43*crosswave);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.107,.233,.185),shoal*.85);
     diffuseColor.rgb*=.91+.065*broad+.045*crosswave+.036*rip*fine;
     float sky=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.48,.54),.12+.78*sky);
     float churn=length((q-vec2(0.,128.))*vec2(.83,1.15));
     float spray=lake.w*(1.-smoothstep(8.,25.,churn+3.1*crosswave+2.6*rip));
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.56,.71,.67),spray*(.61+.19*rip));`);
  };
  function surface(width,length,y,z){
   const g=new T.PlaneGeometry(width,length,Math.ceil(width/5),Math.ceil(length/5));
   const pos=g.attributes.position,depth=new Float32Array(pos.count);
   for(let i=0;i<pos.count;i++){
    const p=localPoint(BASIN,pos.getX(i),z-pos.getY(i));
    depth[i]=BASIN.h+y-basinHeight(BASIN,p.x,p.z,BASIN.h);
   }
   g.setAttribute('downstream',new T.BufferAttribute(new Float32Array(pos.count).fill(y<0?1:0),1));
   g.setAttribute('bedDepth',new T.BufferAttribute(depth,1));
   const mesh=new T.Mesh(g,water);
   mesh.rotation.x=-Math.PI/2;mesh.position.set(0,y,z);mesh.receiveShadow=true;dam.add(mesh);
  }
  surface(288,275,0,-137.5);
  surface(132,310,-46,165);
  // Curved whitewater with narrow moving ribbons down the spillway.
  const chute=new T.PlaneGeometry(24,56,24,24),pos=chute.attributes.position;
  for(let i=0;i<pos.count;i++){
   const t=1-chute.attributes.uv.getY(i);
   pos.setXYZ(i,pos.getX(i)*(1+t*.48),1-49*t*t,9+28*t+Math.sin(i%25)*.46);
  }
  chute.computeVertexNormals();
  const foam=new T.MeshStandardMaterial({color:0xd9f4ed,side:T.DoubleSide});
  const init=foam.onBeforeCompile;
  foam.onBeforeCompile=(s,r)=>{
   init.call(foam,s,r);s.uniforms.seconds=clock;
   s.vertexShader='varying vec2 chute;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n chute=uv;');
   s.fragmentShader='varying vec2 chute;uniform float seconds;\n'+s.fragmentShader.replace('#include <color_fragment>',
    `#include <color_fragment>
     float stream=sin(chute.x*91.+sin(chute.y*19.+seconds*6.));
     float froth=sin(chute.y*52.+seconds*24.+stream*2.+chute.x*13.);
     float air=smoothstep(.03,.85,1.-chute.y+.15*froth+.16*stream);
     diffuseColor.rgb=mix(vec3(.073,.19,.207),vec3(.64,.77,.76),.22+.78*air);
     diffuseColor.rgb*=.86+.12*stream+.1*froth;`);
  };
  dam.add(new T.Mesh(chute,foam));
 }
 const coast=[];
 for(let i=0;i<72;i++){
  const a=i*Math.PI/36,s=Math.sin(a),c=Math.cos(a);
  let lo=1200,hi=7900;
  for(let j=0;j<14;j++){const d=(lo+hi)*.5;if(heightAt(s*d,c*d)>0)lo=d;else hi=d;}
  const p={x:s*lo,z:c*lo,c,s,h:0};
  if(free(p.x,p.z,120))coast.push(p);
 }
 const port=coast.filter(p=>[-96,-48,0,48,96].every(u=>[80,120,160,210,270,330].every(v=>floor(p,u,v)<-.4)))
  .sort((a,b)=>Math.abs(floor(a,0,-30)-3)-Math.abs(floor(b,0,-30)-3))[0];
 if(port){
  const m=model(),{box,beam}=m;
  box(stone,0,-2,31,129,10,85);
  box(steel,0,2.7,74,130,1,1.6);
  for(const x of [-43,28]){
   const yellow=0xdc9232;
   for(const u of [-6,6])for(const v of [50,65])box(yellow,x+u,14,v,1.6,22,1.6);
   box(yellow,x,25,66,15,2,55);box(steel,x,28,69,5,4,5);
   box(yellow,x,32,55,2,14,2);
   for(const v of [39,92])beam(steel,V(x,39,55),V(x,26,v),.52);
   box(steel,x,19,86,.32,13,.32);box(yellow,x,12,86,3,1,3);
  }
  for(let i=0;i<16;i++){
   const h=i%3?3:6;
   box([red,0x354f60,0xb9b199,0x557c70,0xb67731][i%5],(i%8)*13-45,3+h/2,14+Math.floor(i/8)*8,12,h,5);
  }
  for(let x=-58;x<61;x+=8){
   box(0x252d34,x,1.2,75,1.3,3,1,false);
   box(0xd89b43,x,3.4,72,.72,.82,.72,false);
  }
  for(const x of [-43,28])for(const side of [-1,1]){
   beam(steel,V(x+side*6,7,50),V(x+side*6,22,65),.59);
   beam(steel,V(x+side*6,22,50),V(x+side*6,7,65),.59);
   box(steel,x+side*6,26,65,.4,.5,55,false);
  }
  place(port,'Westhaven',m);groundPad(port.x,port.z,74,24,angle(port));
 }
 const light=coast.filter(p=>free(p.x,p.z,80)&&floor(p,0,-32)>2)
  .sort((a,b)=>Math.abs(floor(a,0,-32)-10)-Math.abs(floor(b,0,-32)-10))[0];
 if(light){
  Object.assign(light,localPoint(light,0,-32));light.h=heightAt(light.x,light.z);
  const m=model(),{drum,box}=m;
  drum(stone,0,-1,0,9,7);
  for(let i=0;i<4;i++)drum(i%2?red:ivory,0,6+8*i,0,6-i*.65,8,5.35-i*.65);
  drum(steel,0,34,0,5,1.3);drum(steel,0,40,0,4.5,3,.4);
  for(let i=0;i<8;i++)box(steel,3*Math.sin(i*.7854),36,3*Math.cos(i*.7854),.28,5,.28,false);
  box(ivory,10,0,-4,10,9,8);box(red,10,5,-4,11,1.4,9);
  const tower=place(light,'Beacon',m);
  lamp=new T.Mesh(new T.CylinderGeometry(3,3,4,12),new T.MeshBasicMaterial({color:0xffe6ab}));
  lamp.position.y=36.5;tower.add(lamp);groundPad(light.x,light.z,24);
 }
 let summit,strip,best=-Infinity,cost=Infinity;
 for(let i=0;i<460;i++){
  const a=i*2.39996,u=Math.sin(a),v=Math.cos(a),high=i<180;
  const x=high?PEAK.x+u*i*9:u*(i%43)*118,z=high?PEAK.z+v*i*9:v*(i%43)*118;
  const p={x,z,h:heightAt(x,z),c:v,s:u};
  if(p.h<16||!free(x,z,high?72:236))continue;
  if(high){
   const rating=p.h-4*Math.max(...[-1,1].flatMap(k=>[Math.abs(floor(p,19*k,0)),Math.abs(floor(p,0,19*k))]));
   if(rating>best){summit=p;best=rating;}
  }else if(p.h<210){
   let err=0;
   for(let j=-150;j<=150;j+=25)err=Math.max(err,Math.abs(floor(p,0,j)));
   if(err<cost){strip=p;cost=err;}
  }
 }
 if(summit){
  const m=model(),{drum,box,part}=m;
  drum(stone,0,-4,0,21,15);drum(ivory,0,7,0,14,10);drum(steel,0,12,0,14.4,2);
  part(new T.SphereGeometry(14,32,12,0,Math.PI*2,0,Math.PI/2),0xd6e0e0,0,13,0);
  part(new T.SphereGeometry(14.2,12,16,1.38,.38,0,1.6),steel,0,13,0,false);
  box(stone,16,0,0,14,14,13);box(steel,16,7,0,15,1,14);
  for(let i=0;i<24;i++){
   const a=i*Math.PI/12;
   box(steel,14*Math.cos(a),8,14*Math.sin(a),1.2,1.6,1.2,false);
  }
  drum(steel,0,4,0,14.4,.48);
  box(steel,23,3,0,.4,5,4,false);
  place(summit,'Northstar',m);groundPad(summit.x,summit.z,32);
 }
 if(strip){
  const m=model(),{box,beam}=m,route=[];
  for(let j=-148;j<=148;j+=4){
   const p=localPoint(strip,0,j);route.push(p);
   if(j%24===0&&j!==0)box(stone,0,floor(strip,0,j)+.16,j,1.2,.12,6,false);
   if(j%12===0)for(const side of [-1,1])box(0xa6a196,side*10,floor(strip,side*10,j)+.1,j,.6,.22,9,false);
  }
  paintLane(route,11,.85);
  const h=floor(strip,34,0);
  for(const z of [-14,-7,0,7,14]){
   for(const s of [-1,1]){
    const x=34+10*s;
    box(0x89503c,x,h+2,z,.65,11,.65);
    beam(steel,V(x,h+7,z),V(34,h+11,z),.64,true);
   }
   if(z<0)box(0x695852,34,h+8,z,21,.58,7);
  }
  box(stone,34,h,14,21,13,1);
  const yard=localPoint(strip,34,0);groundPad(yard.x,yard.z,30);
  place(strip,'Old Field',m);
 }
 commitGround();
 return {sites,port,update(time){clock.value=time;if(lamp)lamp.material.color.setRGB(1,.83,.47).multiplyScalar(.7+6*Math.pow(.5+.5*Math.cos(time*2.1),16));}};
}
