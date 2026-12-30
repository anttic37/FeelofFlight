import * as T from 'three';
import {airJets} from './water-disturbance.js';

// Keep one small dynamic attribute per close stand. Share it between the
// branches, leaf fans and shadow pass, without copying the species geometry.
export function treeGeometry(source,bend){
 const geo=new T.BufferGeometry();
 geo.setIndex(source.index);
 for(const name in source.attributes)geo.setAttribute(name,source.attributes[name]);
 geo.setAttribute('aBend',bend);
 return geo;
}

export function disposeTreeGeometry(mesh,owner){
 const geo=mesh.geometry;
 geo.setIndex(null);
 for(const name in geo.attributes)if(!owner||name!=='aBend')geo.deleteAttribute(name);
 geo.dispose();
}

// All offsets are in tree space, before the instance's yaw and scale.
// The trunk bows progressively. Loaded outer branches droop and flutter
// faster than the trunk, including when a jet is directly above the tip.
export function bendShader(shader,clock,leaves=false){
 shader.uniforms.uTreeClock=clock;
 shader.vertexShader='attribute vec3 aBend; uniform float uTreeClock;\n'+shader.vertexShader.replace(
  '#include <project_vertex>',`
  if(aBend.z>0.){
    float h=clamp(position.y*.08,0.,1.1);
    float limb=smoothstep(.22,3.55,length(position.xz))*h;
    float phase=dot(instanceMatrix[3].xz,vec2(.73,.58))+dot(position,vec3(.69,.96,.46));
    float gust=sin(phase+uTreeClock*12.)+.42*sin(phase*1.6-uTreeClock*17.);
    float load=aBend.z*limb;
    transformed.xz+=aBend.xy*h*h + position.xz*(.068*load*(1.+.33*gust));
    transformed.y-=aBend.z*.26*h*h+load*(.58+.21*gust);
    ${leaves?'transformed.xz+=.18*load*uv.y*vec2(gust,cos(phase+uTreeClock*15.));':''}
  }
  #include <project_vertex>`);
}

// Evaluate pressure at the top of each nearby crown. The expanding jet
// pushes outward and carries a fraction of its horizontal momentum.
export function treeForce(out,x,y,z,scale){
 let sx=0,sz=0,load=0;
 for(const ray of airJets){
  if(ray.power<.005)continue;
  const {from,slope,rotor}=ray;
  const drop=from.y-y;
  if(drop<0)continue;
  const dx=slope.x*drop,dz=slope.z*drop;
  const range=rotor?drop:Math.hypot(drop,dx,dz);
  const reach=rotor?17:24;
  if(range>=reach)continue;
  const u=x-from.x-dx,v=z-from.z-dz;
  const radius=(rotor?7.4:8.9)+scale*2.35+range*.22;
  const r2=u*u+v*v;
  if(r2>=radius*radius)continue;
  const pressure=ray.power*(rotor?1.2:.49)*(1-T.MathUtils.smoothstep(range,2,reach))*
    (1-T.MathUtils.smoothstep(Math.sqrt(r2)/radius,.18,1));
  const norm=1/Math.sqrt(1+r2);
  sx+=pressure*(u*norm+.45*slope.x);
  sz+=pressure*(v*norm+.45*slope.z);
  load+=pressure;
 }
 return out.set(sx,Math.min(load,1.8),sz);
}

export function treeWash(){
 const active=new Map(),nearby=[],force=new T.Vector3(),end=new T.Vector3();
 const clock={value:0};
 function write(e,x,z,power){
  const fine=e.mesh.userData.detailMesh,slot=fine?.userData.slot[e.index];
  if(!(slot>=0)||!e.mesh.parent?.parent)return;
  const bend=fine.geometry.attributes.aBend;
  bend.setXYZ(slot,x,z,power);
  bend.needsUpdate=true;
 }
 function repack(src,fine){
  if(!active.size)return;
  const bend=fine.geometry.attributes.aBend;
  bend.array.fill(0);
  for(const [e,b] of active)if(e.mesh===src)write(e,b.x,b.z,Math.max(b.p,.001));
  bend.needsUpdate=true;
 }
 function clear(){
  for(const e of active.keys())write(e,0,0,0);
  active.clear();nearby.length=0;clock.value=0;
 }
 function advance(dt,collision){
  if(!(dt>0))return;
  const ray=airJets.find(r=>r.power>.005);
  if(!ray&&!active.size)return;
  clock.value+=dt;
  if(ray){
   // Reuse the collision grid and skip distant stands entirely.
   end.copy(ray.from);end.y-=25;
   collision.near(ray.from,end,ray.rotor?30:37,nearby);
   for(const e of nearby){
    if(e.label!=='tree canopy'||!e.mesh.parent?.parent||!e.mesh.userData.detailMesh)continue;
    const a=e.mesh.instanceMatrix.array,k=e.index*16;
    const x=a[k+12],z=a[k+14],scale=a[k+5];
    treeForce(force,x,e.bounds.max.y,z,scale);
    if(force.y<.004)continue;
    let b=active.get(e);
    if(!b){
     b={x:0,z:0,vx:0,vz:0,p:0,omega:9.6/Math.sqrt(scale),phase:x*.47+z*.86};
     active.set(e,b);
    }
    const gust=1+.14*Math.sin(clock.value*7.7+b.phase)+.08*Math.sin(clock.value*13.4-b.phase);
    const gain=1.48*gust/Math.max(1,Math.hypot(force.x,force.z)*.62);
    // Rotate world flow into the local basis of the individual tree.
    b.tx=gain*(force.x*a[k]+force.z*a[k+2])/e.scale.x;
    b.tz=gain*(force.x*a[k+8]+force.z*a[k+10])/e.scale.z;
    b.tp=force.y*gust;
   }
   nearby.length=0;
  }
  const steps=Math.ceil(Math.min(dt,.25)*90),h=Math.min(.25,dt)/steps;
  for(const [e,b] of active){
   if(!e.mesh.parent?.parent||e.mesh.userData.felled?.has(e.index)){
    write(e,0,0,0);active.delete(e);continue;
   }
   const w=b.omega,drag=Math.exp(-1.06*w*h);
   for(let j=0;j<steps;j++){
    b.vx=(b.vx+(b.tx-b.x)*w*w*h)*drag;
    b.vz=(b.vz+(b.tz-b.z)*w*w*h)*drag;
    b.x+=b.vx*h;b.z+=b.vz*h;
   }
   b.p=T.MathUtils.damp(b.p,b.tp,b.tp>b.p?12:5.7,dt);
   const magnitude=Math.abs(b.x)+Math.abs(b.z)+.1*(Math.abs(b.vx)+Math.abs(b.vz));
   if(!b.tp&&magnitude+b.p<.003){
    write(e,0,0,0);active.delete(e);
   }else{
    write(e,b.x,b.z,Math.max(b.p,.001));
    b.tx=b.tz=b.tp=0;
   }
  }
 }
 return {advance,repack,clear,clock,get size(){return active.size;}};
}
