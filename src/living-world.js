import * as T from 'three';
import {heightAt,RUNWAYS,nearCorridor} from './heightcore.js';
import {localPoint} from './island-sites.js';
import {groundWearAt} from './asset-ground.js';
import {tintUnlit} from './atmosphere.js';
import {model} from './scenery.js';

const dark=0x252930,glass=0x304755,white=0xf5ebcf;
function vehicle(tractor){
 const m=model(),{box,part}=m;
 box(tractor?0x789040:0xcecac0,0,.79,0,1.9,.86,4.2);
 box(glass,0,tractor?1.89:1.51,-.25,1.68,tractor?1.33:.65,tractor?1.7:2.33);
 box(white,0,tractor?2.62:1.88,-.25,1.82,.14,tractor?1.96:2.54);
 for(const side of [-1,1]){
  box(white,side*.67,.91,2.12,.41,.26,.08);
  for(const end of [-1,1]){
   const r=tractor&&end<0?.94:tractor?.59:.39;
   part(new T.CylinderGeometry(r,r,.4,9).rotateZ(Math.PI/2),dark,side*(tractor?1.12:.9),r,end*1.36);
  }
 }
 if(tractor)box(dark,.54,1.84,1.1,.14,1.69,.14);
 return m.finish();
}
function animal(cow){
 const m=model(),{box,part}=m;
 part(new T.IcosahedronGeometry(1,0).scale(.59,.58,1.18),white,0,1,0);
 box(cow?0x573f2e:0x807460,0,1.33,1,.62,.62,.67);
 for(const s of [-1,1]){
  for(const k of [-1,1])box(0x554435,s*.31,.42,k*.61,.14,.94,.18);
  if(cow)box(0x574339,s*.46,1,s*.31,.17,.55,.72);
 }
 return m.finish();
}
function ship(){
 const m=model(),{box,drum}=m;
 box(0x773226,0,-.3,0,10,3.8,46);box(0x304458,0,2,0,10.2,2,46);
 box(white,0,5.6,-14,9,6,9);box(glass,0,8.5,-14,9.5,1.3,10);
 box(white,0,9.4,-14,10,.64,11);drum(dark,0,11,-17,.94,5);
 for(let i=0;i<4;i++)box(i%2?0xb95737:0xbca16f,0,4.6,i*7-5,8,3.2,6);
 return m.finish();
}
function aircraft(){
 const m=model(),{box}=m;
 box(white,0,0,0,1.28,1.48,10);box(glass,0,.6,2,1.32,.93,2.8);
 box(white,0,.94,1,14,.32,1.89);box(white,0,.4,-4,5,.3,1.35);
 box(0xbc3e2a,0,1.36,-4,.32,2.3,1.79);
 return m.finish();
}
// Pre-sample road lengths once. Traverse in both directions with a half-circle
// turnaround at each end so heading never snaps when changing lanes.
function route(path,speed,phase,lane=1.18){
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
 const apron=route([localPoint(yard,-25,138),localPoint(yard,-25,162)],2.8,4,1.9);
 const cars=[(t,d,focus)=>{apron(t,d,focus);d.position.y+=.19;}],tractors=[];
 const flights=[0,1,2].map((i)=>(t,d)=>{
  const a=t*(.015+.002*i)+i*2.08,R=4150+820*i;
  d.position.set(R*Math.sin(a),1340+i*126,R*Math.cos(a));d.rotation.set(0,a+Math.PI/2,.13);
 });
 batch('Island air traffic',aircraft(),flights);
 if(sights.port){
  const p=sights.port;
  // Stay within the surveyed harbour entrance.
  const paths=[0,1].map(i=>(t,d)=>{
   const a=t*.042+Math.PI*i,u=Math.sin(a)*78,v=232+Math.cos(a)*78;
   const q=localPoint(p,u,v);
   d.position.set(q.x,.26*Math.sin(t*1.5+i),q.z);d.rotation.set(.012*Math.sin(t),Math.atan2(p.s,p.c)+a+Math.PI/2,.025*Math.sin(t*.8),'YXZ');
  });
  batch('Coastal freighter',ship(),paths);
  const wake=new T.PlaneGeometry(1,1,10,26),points=wake.attributes.position;
  const alpha=new Float32Array(points.count*4);
  for(let i=0;i<points.count;i++){
   const k=wake.attributes.uv.getY(i),u=points.getX(i)*2;
   const width=4+9*k,edge=Math.abs(u),eddy=Math.sin(23*k+7*u+Math.sin(k*47-u*3));
   const foam=(1-edge*edge)*(.38+.26*eddy)+.59*Math.exp(-62*(edge-.71)**2);
   points.setXYZ(i,u*width+.78*Math.sin(k*15)+.43*eddy,.28,-18-k*42);
   alpha.set([1,1,1,foam*(1-k)**1.35],4*i);
  }
  wake.setAttribute('color',new T.BufferAttribute(alpha,4));
  wake.computeVertexNormals();
  batch('Prop wash',wake,paths.map(fn=>(t,d)=>{fn(t,d);d.position.y=0;d.rotation.x=d.rotation.z=0;}),false,
   tintUnlit(new T.MeshBasicMaterial({color:0xc1eae7,vertexColors:true,transparent:true,opacity:.61,side:T.DoubleSide,depthWrite:false})));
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
