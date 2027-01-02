import * as T from 'three';
import {heightAt,RUNWAYS,nearCorridor} from './heightcore.js';
import {localPoint} from './island-sites.js';
import {groundWearAt} from './asset-ground.js';
import {tintUnlit} from './atmosphere.js';
import {model} from './scenery.js';
import {serviceVehicle,apronLevel,coachwork} from './apron.js';

const dark=0x252930,glass=0x304755,white=0xf5ebcf;
function vehicle(tractor){
 const m=model(),{box,part}=m;
 if(tractor){
  part(coachwork([[-2.15,.59,1.31,.87,.13],[-.47,.38,1.38,.96,.16],
   [.08,.44,1.25,1.04,.21],[2.16,.47,1.08,.86,.115]]).rotateY(Math.PI/2),0x789040,0,0,0);
  box(dark,0,.84,2.17,1.02,.52,.05);
  for(const side of [-1,1])box(0x789040,side*1.099,1.93,-1.36,.54,.136,1.24);
  box(glass,0,1.89,-.25,1.68,1.33,1.7);
  box(white,0,2.62,-.25,1.82,.14,1.96);
  box(dark,.54,1.84,1.1,.14,1.69,.14);
 }else{
  // Roof and glass follow the same sloped windscreen and rear hatch.
  part(coachwork([[-2.15,.39,.86,.81,.11],[-1.85,.29,1.02,.96,.12],
   [1.73,.29,1,.96,.12],[2.16,.41,.83,.85,.1]]).rotateY(Math.PI/2),white,0,0,0);
  part(coachwork([[-1.26,.92,1.03,.86,.05],[-.54,.95,1.6,.79,.07],
   [1.22,.95,1.6,.79,.07],[1.68,.95,1.03,.87,.04]]).rotateY(Math.PI/2),glass,0,0,0);
  box(white,0,1.61,-.345,1.56,.083,1.87);
  box(dark,0,.62,2.16,.87,.237,.061);
  box(dark,0,.41,2.13,1.64,.13,.114);
 }
 for(const side of [-1,1]){
  box(white,side*.67,tractor?.91:.715,2.13,.37,.16,.09);
  box(0xd52b21,side*.657,.745,-2.116,.315,.143,.097);
  for(const z of tractor?[-1.045,.545]:[-1.21,-.19,.531])
   box(white,side*(tractor?.832:.803),tractor?1.89:1.28,z,.098,tractor?1.36:.6,.082);
  for(const end of [-1,1]){
   const r=tractor&&end<0?.94:tractor?.59:.36,x=side*(tractor?1.12:.9);
   part(new T.CylinderGeometry(r,r,.31,12).rotateZ(Math.PI/2),dark,x,r,end*1.36);
   part(new T.CylinderGeometry(.56*r,.56*r,.055,10).rotateZ(Math.PI/2),0xadb3ba,x+.16*side,r,end*1.36);
  }
 }
 return m.finish();
}
function animal(cow){
 const m=model(),{box,part}=m;
 part(new T.IcosahedronGeometry(1,0).scale(.59,.58,1.18),white,0,1,0);
 const coat=cow?0x573f2e:0x807460;
 part(new T.IcosahedronGeometry(1,0).scale(.352,.39,.48),coat,0,1.31,1.03);
 part(new T.IcosahedronGeometry(1,0).scale(.246,.161,.28),0xa87560,0,1.19,1.36);
 for(const side of [-1,1])part(new T.ConeGeometry(.117,.265,4).rotateZ(-side*1.12),coat,side*.345,1.49,1.04);
 for(const s of [-1,1]){
  for(const k of [-1,1])box(0x554435,s*.31,.42,k*.61,.14,.94,.18);
  if(cow)box(0x574339,s*.46,1,s*.31,.17,.55,.72);
 }
 return m.finish();
}
// Loft successive transverse sections from the transom to the stem.
// A separate deck and waterline keep the paint bands crisp at low altitude.
function ship(pilot){
 const m=model(),{box,drum,part,beam}=m;
 const trim=(...args)=>box(...args,false);
 const sections=pilot?[[-8,2],[-5,2.52],[2,2.49],[5,1.98],[7,.96],[8,.05]]:
  [[-23,3.54],[-21,4.91],[-16,5.2],[11,5.2],[16,4.8],[20,3.35],[23,1.55],[24.6,.05]];
 const deck=pilot?1.32:3.1,rim=pilot?0xf37923:0x2a455a;
 const sheer=z=>Math.max(0,z/(pilot?8:24)-.55)*(pilot?1.2:2.5);
 const rings=[[pilot?-.7:-1.55,.72],[.29,.94],[deck-.22,1],[deck,1]];
 for(let k=0;k<4;k++){
  const g=new T.BufferGeometry(),pts=[],idx=[];
  for(const [z,r] of sections){
   for(const side of [-1,1]){
    for(const level of [k,Math.min(3,k+1)]){
     const [h,w]=rings[level];
     pts.push(side*r*w,h+(level>=2?sheer(z):0),z);
    }
   }
   const i=pts.length/3-4;
   if(i===0)continue;
   if(k===3)idx.push(i-4,i,i+2,i-4,i+2,i-2);
   else idx.push(i-4,i,i+1,i-4,i+1,i-3,i-2,i-1,i+3,i-2,i+3,i+2);
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setIndex(idx);g.computeVertexNormals();
  part(g,[0x9a3928,rim,pilot?dark:white,0x697173][k],0,0,0,false);
 }
 for(const [z,r] of [sections[0],sections.at(-1)]){
  trim(rim,0,(deck+sheer(z)+.29)/2,z,2*r,deck+sheer(z)-.29,.1);
  trim(0x9a3928,0,pilot?-.205:-.63,z,1.88*r,pilot ? .99 : 1.84,.1);
 }
 // The hull is solid below the deck, the space above is clear around the bridge.
 function solid(x,y,z,w,h,d){
  m.bounds.push(new T.Box3(new T.Vector3(x-w/2,y-h/2,z-d/2),new T.Vector3(x+w/2,y+h/2,z+d/2)));
 }
 solid(0,deck*.5,0,pilot?5:10,deck+1,pilot?13:39);
 solid(0,deck*.5,pilot?7:21,pilot?2:5.2,deck+1,pilot?2:5);
 if(pilot){
  box(0xe6651c,0,2.23,.1,3.8,1.83,6.83);
  box(glass,0,3.52,.1,3.74,1.28,5.75);
  trim(white,0,4.25,.1,4.05,.26,6.02);
  for(const x of [-1.76,-.62,.62,1.76])trim(white,x,3.59,2.98,.095,1.21,.11);
  trim(dark,0,4.107,3.04,3.97,.1,.16);
  for(const s of [-1,1]){
   for(let z=-2.6;z<3;z+=1.36)trim(white,s*1.88,3.56,z,.09,1.2,.12);
   for(let z=-6;z<=3;z+=3)part(new T.TorusGeometry(.49,.16,5,10).rotateY(1.57),dark,s*2.39,1,z,false);
   trim(white,s*1.91,2.18,0,.09,.43,6.11);
  }
  drum(dark,0,1.87,-5,.84,1.1);
  trim(white,0,1.72,5.14,2,.34,1.57);
 }else{
  box(white,0,5.53,-15,8.52,4.9,8.1);
  box(glass,0,8.52,-14,9.79,1.31,7.36);
  trim(white,0,9.32,-14,10.19,.47,7.8);
  for(let i=-4;i<=4;i++)trim(white,i,8.53,-10.28,.13,1.33,.16);
  for(const s of [-1,1]){
   for(let i=0;i<5;i++){
    trim(white,4.92*s,8.52,-17+i*1.53,.1,1.2,.11);
    trim(glass,4.3*s,6.71,-18+i*1.53,.15,.61,.8);
   }
   trim(white,s*4.58,7.76,-14,1.21,.33,8.2);
   drum(dark,s*2.6,8.71,-18.96,.67,6.5);
   drum(0xb73827,s*2.6,10.53,-18.96,.69,1.16,.69,false);
   part(new T.SphereGeometry(1,8,5).scale(.62,.75,2.36),0xf57224,s*4.21,5.2,-15,false);
  }
  const palette=[0xac4029,0xc0ad80,0x3e735e,0x3b566e,0xd78f32];
  for(let i=0;i<4;i++)for(let j=0;j<3;j++){
   const x=(j-1)*2.65,z=-7+i*6.26,n=i===3||((i+j)%3===0)?1:2;
   for(let k=0;k<n;k++){
    trim(palette[(i+j*2+k)%5],x,4.41+k*2.62,z,2.53,2.6,6.08);
    trim(dark,x,3.2+k*2.62,z,2.55,.14,6.11);
   }
   solid(x,deck+n*1.31,z,2.53,2.62*n,6.08);
  }
  drum(white,0,4,18,1.36,1.1);
 }
 const top=pilot?4.4:9.55,z=pilot?-1:-13;
 box(white,0,top+1.6,z,.19,3.58,.2);
 trim(white,0,top+2.55,z,2.64,.18,.27);
 trim(dark,0,top+1.56,z,1.68,.22,.46);
 for(const side of [-1,1])for(let i=1;i<sections.length;i++){
  const point=([z,w])=>new T.Vector3(side*w,deck+.71+sheer(z),z);
  beam(white,point(sections[i-1]),point(sections[i]),.093);
  const a=point(sections[i]);
  trim(white,a.x,a.y-.35,a.z,.09,.76,.09);
 }
 return m;
}
function aircraft(){
 const m=model(),{box,part,beam}=m;
 const red=0xbc3e2a,steel=0x9ca5ab;
 // One batched light high-wing aircraft. Z is forward in the traffic layer.
 const shell=(rows,color)=>part(coachwork(rows).rotateY(-Math.PI/2),color,0,0,0);
 shell([[-5.08,.16,.44,.103,.057],[-2.15,-.34,.53,.42,.14],
  [-.52,-.65,.53,.697,.19],[2.55,-.58,.46,.683,.18],[3.77,-.44,.37,.52,.16],[4.12,-.29,.21,.31,.11]],white);
 shell([[-1.28,.25,.49,.539,.103],[-.65,.21,1,.588,.11],[1.73,.21,.99,.69,.14],[2.87,.18,.4,.622,.073]],glass);
 shell([[-5.03,.22,1.96,.056,.046],[-4.53,.2,2.01,.087,.038],[-2.83,.08,.54,.116,.032]],red);
 const V=(...p)=>new T.Vector3(...p);
 for(const side of [-1,1]){
  const panel=(rows,color)=>part(coachwork(rows).rotateY(side>0?0:Math.PI),color,0,0,0);
  panel([[0,.888,1.136,1.07,.11],[4.07,1.01,1.225,.94,.096],
   [6.82,1.18,1.314,.63,.063],[7,1.225,1.29,.39,.031]],white);
  part(coachwork([[0,.31,.49,.926,.075],[2.49,.4,.483,.39,.037]]).rotateY(side>0?0:Math.PI),white,0,0,-4.02);
  beam(steel,V(side*.55,-.39,.38),V(side*4.52,1.05,.17),.083);
  beam(white,V(side*.68,.17,2.78),V(side*.66,1.,1.62),.101);
  box(white,side*.667,.57,.53,.089,.92,.11);
  box(red,side*.695,.012,.82,.031,.136,3.54);
  beam(steel,V(side*.48,-.4,-.14),V(side*1.14,-1.34,-.31),.117);
  part(new T.CylinderGeometry(.31,.31,.19,10).rotateZ(Math.PI/2),dark,side*1.15,-1.34,-.31);
 }
 box(steel,0,-.87,2.98,.09,1,.09);
 part(new T.CylinderGeometry(.25,.25,.17,10).rotateZ(Math.PI/2),dark,0,-1.39,2.98);
 part(new T.SphereGeometry(.285,10,6).scale(1,1,1.58),red,0,0,4.14);
 return m.finish();
}
// Pre-sample road lengths once. Traverse in both directions with a half-circle
// turnaround at each end so heading never snaps when changing lanes.
function route(path,speed,phase,lane=1.18,level=null){
 const lengths=[0];
 for(let i=1;i<path.length;i++)lengths.push(lengths[i-1]+Math.hypot(path[i].x-path[i-1].x,path[i].z-path[i-1].z));
 const distance=lengths.at(-1),leg=distance+Math.PI*lane;
 // Use precomputed heights on distant roads. At low altitude sample the
 // exact terrain at each axle, easing in across the last 700 metres.
 const elevations=path.map(p=>heightAt(p.x,p.z));
 return (t,dummy,focus)=>{
  const progress=(speed*t+phase)%(leg*2),back=progress>=leg,traveled=progress%leg;
  const u=Math.min(distance,traveled),d=back?distance-u:u;
  let k=1;while(k<path.length-1&&lengths[k]<d)k++;
  const a=path[k-1],b=path[k],f=(d-lengths[k-1])/Math.max(.001,lengths[k]-lengths[k-1]);
  const yaw=Math.atan2(b.x-a.x,b.z-a.z)+(back?Math.PI:0)-Math.max(0,traveled-distance)/lane;
  const x=a.x+(b.x-a.x)*f+Math.cos(yaw)*lane,z=a.z+(b.z-a.z)*f-Math.sin(yaw)*lane;
  if(level!==null){dummy.position.set(x,level,z);dummy.rotation.set(0,yaw,0,'YXZ');return;}
  const blend=Math.min(1,Math.max(0,(1080-Math.hypot(x-focus.x,z-focus.z))/380));
  const dh=elevations[k]-elevations[k-1],base=elevations[k-1]+dh*f;
  const h=blend?base+(heightAt(x,z)-base)*blend:base;
  const ahead=base+(back?-2:2)*dh/Math.max(1,lengths[k]-lengths[k-1]);
  const front=blend?ahead+(heightAt(x+2*Math.sin(yaw),z+2*Math.cos(yaw))-ahead)*blend:ahead;
  dummy.position.set(x,h+.12,z);dummy.rotation.set(-Math.atan2(front-h,2),yaw,0,'YXZ');
 };
}
function smoke(scene,chimneys){
 const g=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array(chimneys.length*7*3),3);
 g.setAttribute('position',pos);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
 const ctx=canvas.getContext('2d'),fade=ctx.createRadialGradient(32,32,1,32,32,32);
 fade.addColorStop(0,'#fff');fade.addColorStop(1,'#ffffff00');ctx.fillStyle=fade;ctx.fillRect(0,0,64,64);
 const mesh=new T.Points(g,tintUnlit(new T.PointsMaterial({map:new T.CanvasTexture(canvas),size:5,color:0xc2bbb1,transparent:true,opacity:.18,depthWrite:false})));
 mesh.name='Chimney smoke';mesh.frustumCulled=false;scene.add(mesh);
 return (time,focus,wind)=>{
  let n=0;
  for(const p of chimneys){
   if(Math.hypot(p.x-focus.x,p.z-focus.z)>1200)continue;
   for(let j=0;j<7;j++){
    const age=((time*.49+j/7+p.tint)%1)*2;
    pos.setXYZ(n++,p.sx+age*(wind?.x??0)*.56+Math.sin(j+p.x+time)*age*.4,
     p.sy+age*4.8,p.sz+age*(wind?.z??0)*.56);
   }
  }
  g.setDrawRange(0,n);pos.needsUpdate=true;
 };
}
export function createLife(scene,sights){
 const batches=[],dummy=new T.Object3D(),mat=new T.MeshStandardMaterial({vertexColors:true});
 function batch(name,geometry,paths,solid=true,material=mat){
  if(!paths.length){geometry.dispose();return;}
  const mesh=new T.InstancedMesh(geometry,material,paths.length);
  mesh.name=name;mesh.castShadow=mesh.receiveShadow=material===mat;
  mesh.userData.collisionObstacle=mesh.userData.collisionMutable=solid;
  mesh.userData.livestock=!solid&&material===mat;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  batches.push({mesh,paths});scene.add(mesh);return mesh;
 }
 const r=RUNWAYS[0],yard={...r,c:r._c,s:r._s};
 // The service truck uses the level apron and its own paint, without road traffic tint.
 const center=localPoint(yard,-52,150);
 const deck=heightAt(center.x,center.z)+apronLevel;
 const apron=route([localPoint(yard,-25,138),localPoint(yard,-25,162)],2.8,4,1.9,deck);
 batch('Airfield operations',serviceVehicle('pickup').rotateY(Math.PI/2),[apron]);
 const cars=[],tractors=[];
 const flights=[0,1,2].map((i)=>(t,d)=>{
  const a=t*(.015+.002*i)+i*2.08,R=4150+820*i;
  d.position.set(R*Math.sin(a),1340+i*126,R*Math.cos(a));d.rotation.set(0,a+Math.PI/2,.13);
 });
 batch('Island air traffic',aircraft(),flights);
 if(sights.port){
  const p=sights.port;
  const heading=Math.atan2(p.s,p.c);
  const ships=[{pilot:false,rx:75,rz:94,mid:213,rate:.044,phase:2.86},
   {pilot:true,rx:39,rz:47,mid:210,rate:-.146,phase:-1.19}];
  for(const {pilot,rx,rz,mid,rate,phase} of ships){
   // Disjoint channels. Derive heading from the tangent of each track.
   const course=a=>heading+Math.atan2(rx*rate*Math.cos(a),-rz*rate*Math.sin(a));
   function sail(t,d){
    const a=phase+t*rate,q=localPoint(p,rx*Math.sin(a),mid+rz*Math.cos(a));
    d.position.set(q.x,.14*Math.sin(t*1.52+phase),q.z);
    d.rotation.set((pilot ? .03 : .009)*Math.sin(t*1.32),course(a),.024*Math.sin(t*.81+phase),'YXZ');
   }
   const hull=ship(pilot);
   const routes=[sail];
   if(pilot)routes.push((t,d)=>{
    const q=localPoint(p,94,55);
    d.position.set(q.x,.095*Math.sin(t*1.6),q.z);
    d.rotation.set(.012*Math.sin(t),heading,.019*Math.sin(t*.82),'YXZ');
   });
   const vessel=batch(pilot?'Harbour pilot':'Coastal freighter',hull.finish(),routes);
   vessel.userData.solidBounds=hull.bounds;
   // Trace past stern positions at each cross-section of the wake.
   const wake=new T.PlaneGeometry(1,1,16,30),points=wake.attributes.position;
   const alpha=new Float32Array(points.count*4);
   for(let i=0;i<points.count;i++){
    const k=1-wake.attributes.uv.getY(i),u=points.getX(i)*2;
    const edge=Math.abs(u),eddy=Math.sin(23*k+7*u+Math.sin(k*47-u*3));
    const foam=(1-edge*edge)*(.37+.26*eddy)+.66*Math.exp(-93*(edge-.71)**2);
    alpha.set([1,1,1,foam*(1-k)**1.35],4*i);
   }
   wake.setAttribute('color',new T.BufferAttribute(alpha,4));
   points.setUsage(T.DynamicDrawUsage);
   const wash=batch(pilot?'Pilot wake':'Prop wash',wake,[(t,d,focus)=>{
    // Beyond the harbour, avoid rewriting the wake buffers every frame.
    if(Math.hypot(focus.x-p.x,focus.z-p.z)>2400){d.scale.setScalar(0);return;}
    const now=phase+t*rate,stern=pilot?7:21;
    const q=localPoint(p,rx*Math.sin(now),mid+rz*Math.cos(now));
    d.position.set(q.x,.29,q.z);d.rotation.set(0,heading,0);
    for(let row=0;row<=30;row++){
     const k=row/30,a=now-k*rate*(pilot?5.4:10.4),yaw=course(a)-heading;
     const c=Math.cos(yaw),s=Math.sin(yaw);
     const x=rx*(Math.sin(a)-Math.sin(now))-stern*s,z=rz*(Math.cos(a)-Math.cos(now))-stern*c;
     for(let j=0;j<=16;j++){
      const u=(j-8)/8,w=u*(pilot?2.45+k*8:4.7+k*10)+.39*Math.sin(28*k+t*2+u*5);
      points.setXYZ(row*17+j,x+w*c,0,z-w*s);
     }
    }
    points.needsUpdate=true;
   }],false,tintUnlit(new T.MeshBasicMaterial({color:0xc1eae7,vertexColors:true,transparent:true,opacity:.67,side:T.DoubleSide,depthWrite:false})));
   wake.boundingSphere=new T.Sphere(new T.Vector3(),92);
   wash.renderOrder=1;
  }
 }
 let ready=false,puffs;
 function populate({roads,buildings,towns,links}){
  const cows=[],sheep=[],fences=model(),chimneys=[];
  for(const [i,path] of roads.entries()){
   if(path.length<2)continue;
   if(i>=towns.length+links){if(i%2)tractors.push(route(path,4.3,i*71));}
   else cars.push(route(path,9+(i%5),i*57));
  }
  const fleet=batch('Road traffic',vehicle(false),cars);
  cars.forEach((_,i)=>fleet.setColorAt(i,new T.Color([0xffc248,0xb94229,0xf5f2e3,0x699ec5,0xa0b2aa][i%5])));
  batch('Farm tractor',vehicle(true),tractors);
  for(const b of buildings){
   const p={...b,c:Math.cos(b.yaw),s:Math.sin(b.yaw)};
   if((b.kind==='house'||b.kind==='cottage')&&b.tint>.99){
    const q=localPoint(p,-.295*b.width*(.98+.07*Math.cos(p.z)),1);
    chimneys.push({x:p.x,z:p.z,tint:p.tint,sx:q.x,sz:q.z,sy:p.y+(p.kind==='house'?8:7.1)*(.97+.1*Math.sin(p.x))});
   }
   if(!p.end||p.kind!=='barn')continue;
   const herd=p.tint>.93?cows:sheep;
   let last;
   for(let i=0;i<13;i++){
    const {x,z}=localPoint(p,i*4-24,-19),y=heightAt(x,z);
    if(groundWearAt(x,z)>.14||nearCorridor(x,z)||Math.abs(y-p.y)>5){last=null;continue;}
    fences.box(0x806344,x,y+.55,z,.18,1.45,.18);
    const top=new T.Vector3(x,y+1,z);
    if(last)fences.beam(0x907c59,last,top,.16);
    last=top;
    if(i%2)continue;
    const q=localPoint(p,i*3-18+2.7*Math.sin(p.z+i*4),-25-14*Math.sin(i*1.7+p.x)**2),h=heightAt(q.x,q.z);
    if(groundWearAt(q.x,q.z)>.1||Math.abs(h-p.y)>6||nearCorridor(q.x,q.z))continue;
    herd.push((t,d)=>{
     d.position.set(q.x,h,q.z);d.rotation.set(0,i*1.71+p.x+.24*Math.sin(t*.4+i),0);
     if(herd===sheep)d.scale.setScalar(.68);
    });
   }
  }
  if(fences.bounds.length)scene.add(new T.Mesh(fences.finish(),mat));
  batch('Grazing cattle',animal(true),cows,false);batch('Hillside sheep',animal(false),sheep,false);
  puffs=smoke(scene,chimneys);ready=true;
 }
 let last=-1;
 function update(t,focus,wind,settlements){
  if(!ready&&settlements.ready)populate(settlements);
  else if(t===last){puffs?.(t,focus,wind);return;}
  last=t;
  for(const {mesh,paths} of batches){
   if(mesh.userData.livestock){
    const tick=Math.floor(t*8);if(mesh.userData.tick===tick)continue;mesh.userData.tick=tick;
   }
   dummy.scale.setScalar(1);
   paths.forEach((fn,i)=>{fn(t,dummy,focus);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
   mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
  }
  puffs?.(t,focus,wind);
 }
 return {update,batches};
}
