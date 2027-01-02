import {createBlastWave} from './blast-wave.js';
import * as T from 'three';
import { assembly,paint } from './aircraft-art.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fortressBay,stratBay } from './bomber-bay.js';
import {createDamage} from './blast-damage.js';
import {excavate,excavateBowl,clearCraters} from './craters.js';
import { lens } from './flight-camera.js';
import { createBlast } from './bomb-blast.js';

// One indexed mesh per detail level, shared by every bomb in the stream.
function rack(root,capacity,heavy,detail,special=false){
  const prototype=new T.Group();
  const {loft,box}=assembly({group:prototype});
  const dark=paint(special?0xd4d8da:heavy?0x505842:0x666647),stripe=paint(special?0xff5019:0xefbd46),cap=paint(0x858573);
  const nose=heavy?-1.07:-.94;
  const r=heavy?.23:.252;
  const n=detail?20:8;
  const profile=detail?
    [[nose,.026],[-.89,.114],[-.77,.174],[-.61,r*.89],[-.44,r],[.25,r],[.46,r*.84],[.75,.093],[.86,.079]]:
    [[nose,.033],[-.61,r*.89],[-.44,r],[.25,r],[.86,.079]];
  // Split the paint band at two rings without an overlapping outer tube.
  const split=detail?3:1;
  const rows=profile.map(([z,w])=>[z,w,w]);
  const band=[-.536,r*.94,r*.94];
  loft(prototype,dark,rows.slice(0,split+1),n);
  loft(prototype,stripe,[rows[split],band],n);
  loft(prototype,dark,[band,...rows.slice(split+1)],n);
  if(detail){
    loft(prototype,cap,[[nose-.032,0,0],[nose-.025,.039,.039],[nose+.025,.041,.041]],12);
    loft(prototype,cap,[[.83,.086,.086],[.884,.086,.086],[.884,.04,.04],[.863,0,0]],12);
    for(const z of [-.38,.22])loft(prototype,cap,[[z,r+.003,r+.003],[z+.014,r+.003,r+.003]],n);
    for(const z of [-.18,.106])box(prototype,cap,0,r+.01,z,.061,.041,.075);
  }
  for(let j=0;j<4;j++){
    const a=j*Math.PI/2+Math.PI*.25;
    // Raked stabilizers with a narrow root and a clipped tip.
    const fin=box(prototype,dark,0,0,0,.225,.019,.53);
    const pos=fin.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      const tip=pos.getX(i)>0,back=pos.getZ(i)>0;
      pos.setX(i,tip?.305:.061);
      pos.setZ(i,back?(tip?.992:.85):(tip?.664:.405));
    }
    fin.geometry.computeVertexNormals();fin.rotation.z=a;
    if(!heavy&&detail){
      const theta=a+Math.PI/4;
      box(prototype,cap,.215*Math.cos(theta),.215*Math.sin(theta),.909,.012,.432,.158).rotation.z=theta;
    }
  }
  if(special){
    loft(prototype,stripe,[[-.38,.238,.238],[-.31,.238,.238]],n);
    loft(prototype,dark,[[.75,.315,.315],[.91,.315,.315],[.91,.303,.303],[.75,.303,.303]],n);
  }
  const parts=prototype.children.map(mesh=>{
    mesh.updateMatrix();
    const g=mesh.geometry.applyMatrix4(mesh.matrix);
    const colors=new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    const c=mesh.material.color;
    for(let i=0;i<colors.count;i++)colors.setXYZ(i,c.r,c.g,c.b);
    return g.setAttribute('color',colors);
  });
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.52,metalness:.28});
  const batch=new T.InstancedMesh(mergeGeometries(parts),mat,capacity);
  batch.name=special?'Special payload':detail?'Close payload':'Bomb stream';
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
  batch.frustumCulled=false;
  batch.castShadow=batch.receiveShadow=detail;
  batch.count=0;root.add(batch);
  return batch;
}

// Arcade payloads use fixed flight curves.
export function createDrops(scene,plane,fx,sound,surfaceAt,camera,forest,renderer){
  const heavy=plane.isB52,capacity=heavy?108:36,interval=heavy?.085:.205;
  const root=new T.Group();scene.add(root);
  const bay=plane.bay??(heavy?stratBay:fortressBay);
  const batch=rack(root,capacity,heavy,false),close=rack(root,capacity+bay.rows*2,heavy,true);
  const specialRack=heavy?rack(root,1,true,true,true):null;
  const blast=createBlast(root,heavy,heavy&&!!renderer);
  const station=new T.Matrix4(),local=new T.Vector3(),unit=new T.Vector3(1,1,1);
  const rackY=bay.y+bay.depth*.51-.29;
  const mounts=Array.from({length:bay.rows*2},(_,i)=>new T.Vector3(
    (i%2?1:-1)*bay.offset,rackY,(bay.front+bay.aft)/2+(Math.floor(i/2)-(bay.rows-1)/2)*bay.pitch));
  const reload=new Float32Array(mounts.length);
  const pool=Array.from({length:capacity},()=>({
    obj:new T.Object3D(),age:0,origin:new T.Vector3(),drift:new T.Vector3(),axis:new T.Quaternion()
  }));
  for(const p of pool)p.obj.visible=false;
  let hold=0,delay=0,door=0,slot=0,hits=0,tracking=false,selected=null,after=0,request=false;
  const target=new T.Vector3(),origin=new T.Vector3(),view=new T.Vector3(),look=new T.Vector3();
  const base=new T.Vector3(),baseQ=new T.Quaternion(),impact=new T.Vector3(),axis=new T.Quaternion();
  let mix=0,air=0;
  const wave=createBlastWave(),damage=heavy?createDamage(scene,root,surfaceAt):null;
  let pending=false,used=false,wideShot=false,autoTrack=false;
  const specialScale=new T.Vector3(1.48,1.48,1.25);
  const front=new T.Vector3(),linger=heavy?2.45:1.35;
  function reset(){
    for(const p of pool)p.obj.visible=false;
    pending=used=wideShot=autoTrack=false;wave.reset();damage?.reset();
    blast.reset();clearCraters();reload.fill(0);
    if(specialRack)upload(specialRack,0);
    batch.count=close.count=0;batch.visible=close.visible=false;
    air=slot=hits=hold=delay=door=mix=after=0;selected=null;tracking=request=false;
    for(const {door:d} of plane.doors)d.rotation.z=0;
  }
  function upload(mesh,count){
    mesh.count=count;mesh.visible=count>0;
    if(!count)return;
    const a=mesh.instanceMatrix;
    a.clearUpdateRanges();a.addUpdateRange(0,count*16);a.needsUpdate=true;
  }
  function update(dt,phys,held,abandoned,dimFlash=false){
    const live=!abandoned&&!phys.crashed&&!phys.grounded;
    if(!live)pending=request=false;
    const active=live&&(held||request||pending);
    hold=Math.max(0,hold-dt);
    const cycling=active||hold>0;
    door=T.MathUtils.damp(door,cycling?1:0,cycling?15:5,dt);
    if(!phys.crashed)for(const {door:d,s} of plane.doors)d.rotation.z=s*door*1.34;
    // Keep fractional time across frames. No catch-up salvo after idling.
    delay-=dt;
    if(!active||door<=.81)delay=Math.max(0,delay);
    else while(delay<=0){
      if(air===capacity){delay=0;break;}
      const p=pool[slot%capacity].obj.visible?pool.find(p=>!p.obj.visible):pool[slot%capacity];
      p.age=-dt-delay;p.obj.visible=true;
      p.special=pending;
      if(p.special){
        used=true;pending=false;
        autoTrack=!tracking;tracking=true;
        selected=p;after=0;wideShot=true;
      }
      p.obj.scale.copy(p.special?specialScale:unit);
      const side=slot%2?1:-1;
      const index=slot%mounts.length;
      reload[index]=heavy?.55:.34;
      p.origin.copy(mounts[index])
        .applyQuaternion(phys.quat).add(phys.pos).addScaledVector(phys.vel,delay);
      p.axis.copy(phys.quat);
      if(p.special)p.clearance=Math.max(24,p.origin.y-surfaceAt(p.origin.x,p.origin.z).h);
      // Fan out the alternating rows once clear of the doors.
      p.drift.copy(phys.vel);
      p.spread=side*(heavy?5.8:2.7)*(1+.39*Math.sin(slot*2.7));
      p.nextCheck=0;
      slot++;air++;hold=.235;delay+=interval;request=false;
      if(!selected&&after<=0)selected=p;
      sound.cue('drop',0,heavy?.65:.85);
      if(!held||p.special)break;
    }
    let count=0,near=0,specialCount=0;
    const eye=tracking&&mix>.8?view:camera.position;
    for(let i=0;i<mounts.length;i++){
      reload[i]=Math.max(0,reload[i]-dt);
      if(door<.015||phys.crashed||reload[i]>.13||eye.distanceToSquared(phys.pos)>180*180)continue;
      local.copy(mounts[i]);local.y+=reload[i]*3;
      local.applyQuaternion(phys.quat).add(phys.pos);
      close.setMatrixAt(near++,station.compose(local,phys.quat,unit));
    }
    if(air)for(const p of pool)if(p.obj.visible){
      const t=p.age+=dt;
      const travel=1.8*(1-Math.exp(-t/1.8)),fall=12*t+16*t*t;
      const clear=T.MathUtils.smoothstep(t,.115,.39);
      const q=p.obj.position;
      q.set(p.spread*travel*clear,-fall*(1-clear),0).applyQuaternion(p.axis)
        .add(p.origin).addScaledVector(p.drift,travel);
      q.y-=fall*clear;
      // Refresh distant ground less often. Return to per-frame checks
      // well before contact, including on fast, sloping approaches.
      const surface=t>=p.nextCheck&&q.y<2000?surfaceAt(q.x,q.z):null;
      if(surface){
        const margin=q.y-Math.max(0,surface.h)-45;
        p.nextCheck=t+T.MathUtils.clamp(margin/(120+64*t+4*p.drift.length()),0,.24);
      }
      if(surface&&q.y<=Math.max(0,surface.h)){
        p.obj.visible=false;air--;hits++;
        q.y=Math.max(0,surface.h)+.47;
        const type=surface.type,water=type==='water';
        const event=blast.hit(q,water,p.special);
        if(p.special){
          wave.start(q);
          if(!water)excavateBowl(q.x,q.z,event.seed);
          damage.start(q,event.seed);
          forest?.shock(q,975,event.seed,true);
        }else if(!water){
          excavate(q.x,q.z,(heavy?13:8.5)*event.size,event.seed,renderer);
          forest?.shock(q,(heavy?42:25)*event.size,event.seed);
        }
        if(!heavy)fx.burstAt(q,type,event);
        const listener=tracking&&mix>.8?view:camera.position;
        sound.cue(p.special?'nuclear':water?'splash':heavy?'thunder':'boom',listener.distanceTo(q),event.size*(water&&heavy?.8:.96));
        if(p===selected){
          impact.copy(q);front.copy(q);axis.copy(p.axis);selected=null;
          after=p.special?13:linger;
        }else if(!wideShot&&after>0&&front.distanceToSquared(q)<130*130){
          // Stay with a continuous string. Separate passes get a new cut.
          front.copy(q);after=linger;
        }
      }else{
        p.obj.quaternion.copy(p.axis);p.obj.rotateX(-1.41*(1-Math.exp(-t))*clear);p.obj.rotateZ(t*1.7*clear);
        p.obj.updateMatrix();
        if(p.special)specialRack.setMatrixAt(specialCount++,p.obj.matrix);
        else if(q.distanceToSquared(eye)<42*42)close.setMatrixAt(near++,p.obj.matrix);
        else batch.setMatrixAt(count++,p.obj.matrix);
      }
    }
    if(specialRack)upload(specialRack,specialCount);
    upload(batch,count);upload(close,near);
    const kick=wave.advance(dt,phys);
    damage?.update(wave.age);
    blast.update(dt,phys.wind,tracking&&mix>.8?view:camera.position,dimFlash,damage?.dust);
    if(after>0)impact.lerp(front,1-Math.exp(-dt*3.1));
    after=Math.max(0,after-dt);
    if(wideShot&&!selected&&after<=0){
      if(autoTrack)tracking=false;
      wideShot=autoTrack=false;
    }
    if(!selected&&after<=0&&air){
      for(const p of pool)if(p.obj.visible&&(!selected||p.age>selected.age))selected=p;
    }
    return kick;
  }
  // Ease out ahead of impact so the frame includes the rolling blast front.
  function follow(dt){
    const watching=tracking&&(selected||after>0);
    if(!mix&&!watching)return;
    mix=T.MathUtils.damp(mix,watching?1:0,7,dt);
    if(mix<.001){mix=0;return;}
    base.copy(camera.position);baseQ.copy(camera.quaternion);
    if(watching){
      target.copy(selected?selected.obj.position:impact);
      const h=target.y-Math.max(0,surfaceAt(target.x,target.z).h);
      const wide=selected?1-T.MathUtils.smoothstep(h,0,heavy?320:130):1;
      const pull=wide*(heavy?1:.46);
      origin.set(15+pull*111,18+pull*62,24+pull*45).applyQuaternion(selected?selected.axis:axis);
      origin.y=Math.max(18+pull*40,origin.y);
      if(wideShot){
        // Ease back before impact, then crane up to hold the rising cap.
        const reach=selected?1-T.MathUtils.smoothstep(h,0,Math.min(540,selected.clearance*.82)):1;
        const t=selected?0:wave.age;
        const pullback=reach*(415+990*(1-Math.exp(-t*.35))+t*18);
        origin.y=0;
        if(origin.lengthSq()<1)origin.x=1;
        origin.setLength(13+pullback);
        origin.y=10+pullback*.32;
        lens(camera,T.MathUtils.lerp(camera.fov,54+9*reach,mix));
      }
      view.copy(target).add(origin);
      view.y=Math.max(view.y,surfaceAt(view.x,view.z).h+4);
      look.copy(target);look.y+=-5+pull*19;
      if(wideShot){
        const lift=selected?1-T.MathUtils.smoothstep(h,0,Math.min(180,selected.clearance*.6)):1;
        look.y=target.y+(selected?lift*84:84+353*(1-Math.exp(-wave.age*.34)));
      }
    }
    camera.position.copy(view);camera.up.set(0,1,0);camera.lookAt(look);
    camera.quaternion.slerp(baseQ,1-mix);camera.position.lerp(base,1-mix);
  }
  return {reset,update,follow,root,wave,prime:blast.prime,get following(){return mix>0;},get focus(){return look;},
    special(){
      if(!heavy||pending||used)return false;
      pending=true;return true;
    },
    tap(){request=true;},toggle(){autoTrack=false;return tracking=!tracking;},
    stats:()=>({released:slot,hits,air,capacity,door,tracking,specialAge:Math.max(0,wave.age),kick:wave.kick,ruins:damage?.total??0,used})};
}
