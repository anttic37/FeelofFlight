import * as T from 'three';
import {heightAt,BASIN,PEAK,runwayInfluence} from './heightcore.js';
import {addBasinWater} from './basin-water.js';
import {terrainDetail} from './grounddetail.js';
import {localPoint} from './island-sites.js';
import {groundPad,commitGround,paintLane} from './asset-ground.js';

// Each site has one opaque draw, but separate contact volumes in site coordinates.
export function model(){
 const vertices=[],indices=[],colors=[],normals=[],bounds=[],color=new T.Color();
 function part(g,col,x,y,z,solid=true){
  g.translate(x,y,z);
  if(solid){g.computeBoundingBox();bounds.push(g.boundingBox);}
  const {position:p,normal:n}=g.attributes;
  color.setHex(col);
  // Preserve shared vertices and hard edges when batching site parts.
  const offset=vertices.length/3;
  for(let i=0;i<(g.index?.count??p.count);i++)indices.push(offset+(g.index?g.index.getX(i):i));
  for(let j=0;j<p.count;j++){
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
  return g.setIndex(indices);
 }
 return {part,box,drum,beam,finish,bounds};
}
const V=(x,y,z)=>new T.Vector3(x,y,z);
const stone=0x938e82,steel=0x414d54,red=0xb64630,ivory=0xeee7d6;
const angle=p=>Math.atan2(p.s,p.c);
function floor(p,u,v){const q=localPoint(p,u,v);return heightAt(q.x,q.z)-p.h;}
// Local +Z points out to sea. Keep the entire quay in one static mesh.
// Only structural parts contribute contact volumes.
function terminal(p){
 const m=model(),{box,part,beam,drum}=m;
 const coal=0x293139,paint=0xeee2b8,yellow=0xeaa02b,rail=0x58626a;
 const trim=(...args)=>box(...args,false);
 box(0x60686a,0,-2.6,31,129,10,85);
 box(0xa6a198,0,2.7,31,130,.6,86);
 trim(0x3e4c4e,0,.12,73.64,129,1.1,.42);
 trim(steel,0,2.64,74.18,130,.66,.42);
 // Sloped landfall, stone revetments and the worn road inland.
 const rise=Math.min(3,floor(p,0,-46))-.24;
 const ramp=new T.BoxGeometry(15,1,36).rotateX(-Math.atan2(3-rise,35));
 part(ramp,0x787777,0,(rise+3)/2-.51,-29.4);
 const road=[];
 for(let z=-40;z>=-210;z-=10){
  const u=Math.sin((z+40)*.019)*14;
  if(floor(p,u,z)<.4||runwayInfluence(p.x+p.c*u+p.s*z,p.z-p.s*u+p.c*z)>.02)break;
  road.push(localPoint(p,u,z));
 }
 paintLane(road,6.5,.87);
 for(const side of [-1,1]){
  for(let i=0;i<55;i++){
   const k=i%3,x=side*(i<31?65+1.6*k:9+k),z=i<31?-12+i*1.56:-12-(i-31)*1.24;
   const h=i<31?1.13-.61*k:2.16-.37*k+(rise-3)*(i-31)/32;
   part(new T.IcosahedronGeometry(1,0).scale(3,2.3+.66*Math.cos(i),3.7).rotateY(i*4.6),
    [0x7d796e,0x64625b,0x858681,0x686b67][i%4],x,h,z,false);
  }
  trim(0xb9b4a6,side*64,3.21,29,.76,.44,81);
 }
 for(let x=-60;x<=60;x+=6){
  trim(coal,x,1.22,74.48,1.18,3.44,.74);
  trim((x%12)?coal:yellow,x,3.02,73,6,.06,.65);
  if(x%12===0){
   drum(yellow,x,3.4,71.62,.39,.8,.39,false);
   trim(yellow,x,3.85,71.62,1.25,.25,.68);
   part(new T.TorusGeometry(.92,.29,5,12),coal,x,1.23,74.98,false);
  }
  trim(paint,x,3.025,39,3,.05,.22);
  trim(paint,x,3.025,60,3,.05,.21);
 }
 for(const v of [50,68]){
  trim(rail,0,3.06,v,126,.13,.61);
  trim(yellow,0,3.035,v-1.08,125,.07,.19);
 }
 trim(0x767977,0,3.008,39,129,.016,8.8);
 for(let v=-8;v<35;v+=6)trim(paint,0,3.024,v,.22,.05,3);
 const buildings=[];
 function building(name,x,z,w,d,build){
  const lot=model(),trim=(...args)=>lot.box(...args,false);
  build(lot.box,lot.part,trim);
  buildings.push({lot,name,x,z,w,d});
 }
 building('Transit shed',-37,1,46,18,(box,part,trim)=>{
 // Timber-clad transit shed with a ridged zinc roof and loading apron.
 box(0x8c4335,-37,7,1,46,8,18);
 for(const side of [-1,1]){
  part(new T.BoxGeometry(48,.43,10.45).rotateX(.26*side),0x44515a,-37,12.25,1+side*4.96);
  trim(0x63747b,-37,10.34,1+side*9.15,46.2,.83,.31);
 }
 box(0x48535a,-37,12.08,1,46,2.22,8);
 trim(rail,-37,13.69,1,48,.24,.42);
 for(let i=0;i<6;i++){
  const x=-56+7.6*i;
  trim(paint,x,6.15,10.12,5.92,6.3,.24);
  trim(0x46525b,x,5.98,10.27,5.4,5.96,.21);
  trim(0x9db6c0,x,7.4,10.41,4.87,.69,.15);
  for(const d of [-1.19,0,1.19])trim(rail,x+d,7.4,10.49,.081,.701,.12);
  for(const d of [-2.41,2.41])trim(rail,x+d,3.71,10.51,.34,1.41,.4);
  trim(paint,x-3.42,3.04,13.8,.14,.08,7.7);
  part(new T.BoxGeometry(3.48,.15,2.4).rotateX(.26),0x6a8189,x,12.41,6.2,false);
 }
 });
 building('Harbour office',50,-3,19,12,(box,part,trim)=>{
 box(0xd5d4c7,50,6,-3,19,6,12);
 trim(0x354858,50,7.59,-3,19.22,1.66,12.24);
 trim(0x576370,50,9.21,-3,20,.42,13);
 for(let i=-5;i<=5;i++)trim(ivory,50+i*1.82,7.59,3.13,.14,1.67,.17);
 for(let i=-3;i<=3;i++)trim(ivory,40.38,7.59,-3+i*1.85,.17,1.67,.14);
 trim(0xb44633,50,5.96,-3,19.25,.36,12.29);
 });
 m.buildings=buildings;
 const containers=[0xab4733,0x2d5a74,0xcf8737,0x34716c,0x8c3025,0xd4cab2,0x495667];
 for(const [row,z] of [6,10,14,22,26,30].entries()){
  for(const [j,x] of (row<3?[16,29]:[-54,-40,-26,15,29,43,56]).entries()){
   const n=(j*31+row*13)%17;
   if(n===4||n===9)continue;
   trim(0x706f68,x,3.027,z,12.51,.054,3.1);
   const count=1+(n%3);
   for(let h=0;h<count;h++){
    const y=4.31+h*2.62;
    box(containers[(n+h*3+row)%7],x,y,z,12.1,2.62,2.58);
    trim(0x394550,x,y-1.23,z,12.19,.15,2.62);
    for(const s of [-1,1])trim(0xaba690,x+6.07,y,z+s*.66,.08,2.32,.08);
    if(h===count-1)for(let k=-5;k<=5;k+=2)trim(0x706e68,x+k,y+1.31,z,.092,.056,2.45);
   }
  }
 }
 // Paired travelling gantries with open trusses and separate hoists.
 for(const x of [-39,29]){
  const trolley=x<0?88:60;
  for(const s of [-1,1]){
   const u=x+s*6;
   for(const v of [50,68]){
    box(rail,u,3.8,v,3,1.42,5.1);
    beam(yellow,V(u,4,v),V(u,25,59+(v-59)*.66),1.41,true);
   }
   beam(yellow,V(u,9,51),V(u,21,66),.59);
   beam(yellow,V(u,9,67),V(u,21,52),.59);
   box(yellow,u,24.5,65,1.5,1.31,66);
   box(yellow,u,27,65,.66,.68,66);
   for(let z=32;z<98;z+=3)beam(yellow,V(u,z%2?27:24.5,z),V(u,z%2?24.5:27,z+3),.31);
   beam(yellow,V(u,27,56),V(u,39,61),1.05,true);
   for(const v of [33,78,97])beam(steel,V(u,39,61),V(u,27,v),.29);
   for(const z of [-1,1])beam(coal,V(u,24,trolley+z),V(x+5*s,x<0?10:17,trolley+z),.15);
  }
  for(const z of [33,49,60,78,97])trim(yellow,x,24.6,z,13,.83,.76);
  box(yellow,x,39,61,13,1.19,1.4);
  box(rail,x,28.28,39,10,3.69,9);
  trim(0xc8cbc0,x,30.18,39,10.36,.3,9.37);
  box(steel,x,24,trolley,13,1.48,4.52);
  box(yellow,x,x<0?10:17,trolley,11.44,1,3.42);
  box(0x2d4658,x+4.8,21.98,trolley,2.48,2.69,3.43);
  trim(ivory,x+4.8,21.01,trolley,2.56,.69,3.52);
 }
 // Independent service jetty and mooring dolphins.
 box(0x866a50,77,2.26,41,26,1.06,5);
 box(0x987a59,87,2.26,55,6,1.06,23);
 for(const z of [40,51,65])for(const x of [85,89])drum(coal,x,-1,z,.59,8);
 for(const x of [-60,-14,57]){
  drum(steel,x,10,17,.29,14,.18);
  trim(rail,x,17,17,4.1,.37,.73);
  for(const u of [-1.52,1.52])trim(paint,x+u,16.9,17.42,.96,.5,.5);
 }
 return m;
}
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
  // Mass concrete, stepped inspection galleries and recessed sluices.
  box(0x827e72,0,-24,3,190,57,12);
  box(0x65655d,0,3.8,3,192,.87,13);
  box(0xb7af99,0,4.7,3,192,1,13);
  box(0x555653,0,5.23,3,191,.09,7,false);
  for(const z of [-3,9]){
   box(steel,0,6.35,z,191,.14,.15,false);
   box(steel,0,5.86,z,191,.09,.09,false);
   for(let x=-94;x<=94;x+=4)box(steel,x,5.74,z,.1,1.21,.1,false);
  }
  for(let i=-6;i<=6;i++){
   const x=14*i;
   box(0xa6a090,x,-22,10,3,53,4);
   box(0x615e55,x,-22,12.1,1.25,52,.35,false);
   box(0xc2bca8,x,3.22,10,3.9,1.62,5,false);
   box(0x706b62,x,-37,13,4.4,22,6);
   box(0x89857a,x,-21,12.3,3.25,11,3.3,false);
   if(i===6)continue;
   box(steel,x+7,-.06,9.12,10.8,7.3,.42,false);
   for(let j=0;j<5;j++)box(0x626e70,x+7,2.7-1.42*j,9.39,10.5,.23,.33,false);
   box(0x666860,x+7,-.43,-3.1,10.6,6,.5,false);
   if(i%3===0){
    box(0xd0c7ac,x,6.73,6.18,5,3.1,3.2);
    box(0x303f43,x,7.1,6.18,5.08,1.3,3.31,false);
    box(steel,x,8.35,6.18,5.7,.32,3.96,false);
    for(const s of [-1,1])box(ivory,x+s,7.1,7.88,.17,1.34,.1,false);
   }
  }
  // The turbine hall sits on a plinth extending below tailwater level.
  box(stone,34,-42,22,29,18,26);
  box(0xafa78f,34,-27,22,28,17,25);
  box(steel,34,-18.3,22,29,1,26);
  box(0x636e6e,34,-17.35,22,21,1.4,6);
  for(let i=0;i<6;i++){
   const x=22.5+i*4.6;
   box(0x344c56,x,-24,34.6,3.5,7.6,.38,false);
   box(ivory,x,-24,34.85,.14,7.6,.22,false);
   for(const y of [-22.7,-25.3])box(ivory,x,y,34.85,3.5,.14,.22,false);
   box(0x605e58,x,-36.8,35.1,3.6,8.6,.5,false);
  }
  for(const z of [14,19,24,29])box(0x40545a,48.1,-24,z,.4,7.4,3.7,false);
  // A clear central span, with cables and hangers above the deck.
  const deck=8.5;
  box(0x56595a,0,deck,180,254,2.6,13);
  for(const side of [-1,1]){
   const z=180+side*6.2;
   box(red,0,deck+1.9,z,254,1.3,.5);
   box(0x812d22,0,6.9,z,254,.57,.53,false);
   box(0x8c3324,0,4.42,z,249,.4,.45);
   for(let j=-15;j<=15;j++){
    const x=j*8;
    beam(red,V(x-4,6.9,z),V(x,4.42,z),.3);
    beam(red,V(x,4.42,z),V(x+4,6.9,z),.3);
   }
   for(const x of [-77,77]){
    box(red,x,-3,z,4,113,3.8);
    // Rounded cable saddles and a maintenance gallery on the outer face.
    m.part(new T.CylinderGeometry(1.81,1.81,3.11,12).rotateX(Math.PI/2),0x923020,x,52.4,z,false);
    box(steel,x,38.17,z+side*2.52,5.1,.24,1.47,false);
    box(0xe4cda9,x,39.19,z+side*3.17,5.1,.095,.095,false);
    for(const d of [-2.46,0,2.46])box(steel,x+d,38.66,z+side*3.17,.102,1.08,.106,false);
    box(0x7d2d23,x,-3,z+side*1.94,1.87,110,.18,false);
    for(const y of [11,25,39,52])box(0xd05d39,x,y,z,4.38,.69,4.16,false);
    if(side===1){
     for(const y of [39,51])box(red,x,y,180,4,3,15);
     for(const sign of [-1,1])beam(red,V(x,40,180+sign*5.7),V(x,50,180-sign*5.7),.76);
     box(stone,x,-29,180,10,47,19);
     for(const z of [170.4,189.6]){
      for(const q of [-3.6,3.6])box(0x756f64,x+q,-28,z,1.3,44,1.3,false);
      for(const y of [-12,-21,-30,-39])box(0x827d72,x,y,z,10.2,.53,.9,false);
     }
     box(0xb4a995,x,-5.7,180,11,1.32,20);
    }
   }
   let last;
   for(let i=-16;i<=16;i++){
    const x=i*7.7,y=Math.abs(i)>10?52-(Math.abs(i)-10)*6.8:21+.31*i*i;
    const top=V(x,y,z);
    if(last)beam(red,last,top,.8,true);
    if(Math.abs(i)!==10)box(0x913022,x,y,z,.74,1.35,.97,false);
    if(i!==-10&&i!==10)beam(steel,V(x,deck+2,z),top,.33,true);
    last=top;
   }
   const {end}=BASIN.approaches[side<0?0:1];
   const road=[119,145,194,end].map(u=>localPoint(BASIN,side*u,180));
   paintLane(road,[6.1,6.1,3.8,3.8],.72);
   box(0xddd8c5,0,9.82,180+side*5.25,254,.04,.16,false);
   // Short sloped transition over the clearance left below the road deck.
   m.part(new T.BoxGeometry(2.4,.22,11.9).rotateZ(-side*.075),0x56595a,side*128.19,9.60,180);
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
  // Break up the exposed bank using the actual terrain under each stone.
  const rock=new T.DodecahedronGeometry(1,0);
  for(let i=0;i<330;i++){
   const v=-232+(i*137.508)%502;
   if(v>-6&&v<43)continue;
   const side=i%2?1:-1,level=v<0?0:-46;
   let lo=0,hi=v<0?138:66;
   if(floor(BASIN,0,v)>level)continue;
   for(let j=0;j<7;j++){
    const u=(lo+hi)/2;
    if(floor(BASIN,side*u,v)<level)lo=u;else hi=u;
   }
   const x=side*(lo+2.9*Math.sin(i*53)+.6),y=floor(BASIN,x,v);
   const r=.29+1.23*Math.pow(.5+.5*Math.sin(i*37),3);
   const stoneShape=rock.clone().scale(r,r*.71,r*1.34).rotateY(i*1.91).rotateX(.3*Math.sin(i));
   m.part(stoneShape,[0x6d6959,0x645e52,0x918676,0x77756a][i%4],x,y-.21*r,v,r>.92);
  }
  rock.dispose();
  const dam=place(BASIN,'Highwater',m);
  const concrete=mat.clone();
  const build=mat.onBeforeCompile;
  concrete.onBeforeCompile=(s,r)=>{
   build.call(concrete,s,r);
   s.vertexShader='varying vec3 block;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n block=position;');
   s.uniforms.uPavement=terrainDetail;
   s.fragmentShader='varying vec3 block; uniform highp sampler2DArray uPavement;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    if(abs(block.y-9.8)<.01&&abs(block.z-180.)<6.){
     vec2 st=block.xz*.08;
     vec2 uv=abs(fract(st*.5)*2.-1.);
     vec2 uv2=abs(fract((st.yx+1.3)*.361)*2.-1.);
     float grit=textureGrad(uPavement,vec3(uv,2.),dFdx(st),dFdy(st)).a;
     grit+=textureGrad(uPavement,vec3(uv2,2.),dFdx(st.yx)*.722,dFdy(st.yx)*.722).a;
     float track=abs(abs(abs(block.z-180.)-2.6)-.92);
     diffuseColor.rgb*=1.+.44*(grit-1.)-.105*(1.-smoothstep(.14,.64,track));
    }
    if(block.z<38.&&block.y<5.){
     float fade=1.-smoothstep(.17,1.8,length(fwidth(block)));
     float dark=1.-smoothstep(-46.,-40.,block.y);
     float water=sin(block.x*2.+sin(block.x*7.))*.045+.06*cos(block.x*.85);
     float joints=1.-smoothstep(.01,.08+fwidth(block.y),abs(mod(block.y+2.,4.)-2.));
     diffuseColor.rgb*=1.-.32*dark+fade*(water-.16*joints)-.08*smoothstep(-18.,3.,block.y);
    }`);
  };
  dam.material=concrete;
  addBasinWater(dam,BASIN,clock);
 }
 const coast=[];
 for(let i=0;i<72;i++){
  const a=i*Math.PI/36,s=Math.sin(a),c=Math.cos(a);
  let lo=1200,hi=7900;
  for(let j=0;j<14;j++){const d=(lo+hi)*.5;if(heightAt(s*d,c*d)>0)lo=d;else hi=d;}
  const p={x:s*lo,z:c*lo,c,s,h:0};
  if(free(p.x,p.z,120))coast.push(p);
 }
 const candidates=coast.filter(p=>[-96,-48,0,48,96].every(u=>[80,120,160,210,270,330].every(v=>floor(p,u,v)<-.4)))
  .sort((a,b)=>Math.abs(floor(a,0,-30)-3)-Math.abs(floor(b,0,-30)-3));
 // Prefer a sheltered, submerged berth and a low, dry landfall.
 const port=candidates.find(p=>floor(p,94,55)<-1&&floor(p,0,-46)>.6&&
   [-60,0,60].every(x=>floor(p,x,-11)<2.9&&floor(p,x,41)<-.4))??candidates[0];
 if(port){
  const quay=terminal(port),base=place(port,'Westhaven',quay);
  for(const {lot,name,x,z,w,d} of quay.buildings){
   const shed=new T.Mesh(lot.finish().translate(-x,-3,-z),mat);
   shed.name=name;shed.position.set(x,3,z);
   shed.userData.fracture=[w,d];shed.userData.deck=true;
   shed.userData.solidBounds=lot.bounds.map(b=>b.translate(V(-x,-3,-z)));
   shed.castShadow=shed.receiveShadow=true;base.add(shed);
  }
  groundPad(port.x,port.z,74,24,angle(port));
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
  const tower=place(light,'Beacon',m);tower.userData.fracture=[19,16];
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
  place(summit,'Northstar',m).userData.fracture=[35,31];groundPad(summit.x,summit.z,32);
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
  const shed=place(strip,'Old Field',m);
  shed.userData.fracture=[21,28];shed.userData.lotOffset=[34,h,0];
 }
 commitGround();
 return {sites,port,update(time){clock.value=time;if(lamp)lamp.material.color.setRGB(1,.83,.47).multiplyScalar(.7+6*Math.pow(.5+.5*Math.cos(time*2.1),16));}};
}
