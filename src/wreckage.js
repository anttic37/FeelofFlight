import * as THREE from 'three';
import { fbm1 } from './noise.js';
import { fracture } from './fracture.js';
import { internalCrashParts } from './crashparts.js';

const PART_DEFS = [
  { name: 'Propeller assembly', strength: 7 },
  { name: 'Hamilton Standard four-blade propeller assembly', strength: 7 }, // P-51D
  { name: 'Left wing flex joint', strength: 15 },   // KX-1: takes gear + wheels along
  { name: 'Right wing flex joint', strength: 21 },
  { name: 'Left wing flex inboard', strength: 15 }, // KX-2 + P-51D: gear stays on the root stub
  { name: 'Right wing flex inboard', strength: 21 },
  { name: 'Tail wheel', strength: 19 },
  { name: 'Retractable tailwheel assembly', strength: 19 },                 // P-51D
  { name: 'Rudder hinge', strength: 26 },
  { name: 'Fabric-covered production rudder hinge', strength: 26 },         // P-51D
  { name: 'Elevator controller', strength: 30 },
  { name: 'Elevator control assembly', strength: 30 },                      // P-51D
  { name: 'Left stabilizer', strength: 34 },
  { name: 'Right stabilizer', strength: 34 },
  { name: 'Left all-metal horizontal stabilizer', strength: 34 },           // P-51D
  { name: 'Right all-metal horizontal stabilizer', strength: 34 },
];

export function createWreckage(scene, surfaceAt, heightAt, collisionWorld=null) {
  const parts=[], originals=[], hits=[], tipOriginals=[], retainedCores=[], damage=new Map();
  const MAX_PARTS=180,SECONDARY_LIMIT=140,MAX_GENERATION=2;
  let nextId=0,secondaryBreaks=0;
  const prepared=new WeakMap(),sharedGeometry=new WeakSet();
  let preparedCount=0,liveCuts=0;
  const dispose=geometry=>{if(!sharedGeometry.has(geometry))geometry.dispose();};
  function templates(fragments,frame,generation,wingPanel){
    const inverse=frame.matrixWorld.clone().invert(),rotation=frame.getWorldQuaternion(new THREE.Quaternion()).invert();
    return fragments.map(f=>{
      const local=f.mesh.position.clone().applyMatrix4(inverse),quat=rotation.clone().multiply(f.mesh.quaternion);
      sharedGeometry.add(f.mesh.geometry);preparedCount++;
      const size=Math.max(f.half.x,f.half.y,f.half.z);
      let next=null;
      if(generation<MAX_GENERATION&&f.kind!=='wheel'&&!f.density&&size>=(wingPanel?.55:.38)){
        f.mesh.updateMatrixWorld(true);
        const children=fracture(f.mesh,f.mesh,{cell:wingPanel?(generation?.75:1.1):(generation?.34:.66),varied:true});
        if(children.length>1)next=templates(children,f.mesh,generation+1,wingPanel);
        else for(const child of children)child.mesh.geometry.dispose();
      }
      return {...f,local,quat,next};
    });
  }
  function instantiate(list,frame){
    frame.updateWorldMatrix(true,false);const rotation=frame.getWorldQuaternion(new THREE.Quaternion());
    return list.map(f=>{
      const mesh=new THREE.Mesh(f.mesh.geometry,f.mesh.material);mesh.name=f.mesh.name;
      mesh.position.copy(f.local).applyMatrix4(frame.matrixWorld);mesh.quaternion.copy(rotation).multiply(f.quat);
      return {...f,mesh};
    });
  }
  async function prepare(plane,renderer,camera){
    plane.group.updateMatrixWorld(true);
    const warm=new THREE.Group();
    const definitions=plane.breakawayParts||PART_DEFS;
    function collect(list){for(const f of list){warm.add(f.mesh);f.mesh.frustumCulled=false;if(f.next)collect(f.next);}}
    for(const def of definitions){
      const obj=def.object||plane.group.getObjectByName(def.name);if(!obj||prepared.has(obj))continue;
      const wingPanel=/wing|stabilizer/i.test(def.name||obj.name),cell=def.cell||(wingPanel?2.35:1.15);
      const nested=definitions.map(d=>d.object||plane.group.getObjectByName(d.name)).filter(child=>child&&child!==obj&&within(child,obj));
      const visible=nested.map(child=>child.visible);nested.forEach(child=>child.visible=false);
      let fragments;
      try{fragments=fracture(obj,obj,{cell,varied:true});}
      finally{nested.forEach((child,i)=>child.visible=visible[i]);}
      if(def.retainCore)fragments.push(...internalCrashParts(obj));
      // Small removable doors/flaps already are useful recognizable pieces.
      // Keep them intact instead of recursively turning them into tiny chips.
      const list=templates(fragments,obj,def.airborne&&!def.airborneTier?MAX_GENERATION:0,wingPanel);
      const bounds=new THREE.Box3();for(const f of list)bounds.union(new THREE.Box3().setFromCenterAndSize(f.local,f.half.clone().multiplyScalar(2)));
      prepared.set(obj,{list,nested,center:bounds.getCenter(new THREE.Vector3())});collect(list);
      await new Promise(requestAnimationFrame);
    }
    if(renderer&&camera){
      // Upload shared buffers and compile the non-morph debris shader while the
      // loading curtain is up, rather than on the first rendered crash frame.
      scene.add(warm);const target=new THREE.WebGLRenderTarget(4,4),previous=renderer.getRenderTarget();
      try{await renderer.compileAsync(scene,camera);renderer.setRenderTarget(target);renderer.render(scene,camera);}
      finally{renderer.setRenderTarget(previous);target.dispose();scene.remove(warm);}
    }
    warm.clear();
  }
  const box=new THREE.Box3(), q=new THREE.Quaternion();
  const offset=new THREE.Vector3(), point=new THREE.Vector3(), lever=new THREE.Vector3();
  const normal=new THREE.Vector3(), velocity=new THREE.Vector3(), tangent=new THREE.Vector3();
  const torque=new THREE.Vector3(), inertia=new THREE.Vector3(), impulse=new THREE.Vector3();
  const contacts=Array.from({length:32},()=>({offset:new THREE.Vector3(),depth:0}));
  const obstacleContacts=Array.from({length:32},()=>({lever:new THREE.Vector3(),normal:new THREE.Vector3(),motion:new THREE.Vector3(),depth:0}));
  const previousPosition=new THREE.Vector3(),previousRotation=new THREE.Quaternion(),endRotation=new THREE.Quaternion();
  const airLocal=new THREE.Vector3(),dragDelta=new THREE.Vector3(),pressureLever=new THREE.Vector3();
  function random(id,salt){let n=Math.imul(id+1,1597334677)^Math.imul(salt+1,3812015801);n=Math.imul(n^(n>>>16),2246822507);n=Math.imul(n^(n>>>13),3266489909);return ((n^(n>>>16))>>>0)/4294967296;}
  function signed(id,salt){return random(id,salt)*2-1;}
  function within(node,root){for(let n=node;n;n=n.parent)if(n===root)return true;return false;}
  function transferTips(markers,bodies){
    for(const marker of markers){
      const position=marker.getWorldPosition(new THREE.Vector3());let nearest=null,distance=Infinity;
      for(const body of bodies){body.pivot.updateWorldMatrix(true,false);const local=body.pivot.worldToLocal(position.clone()),h=body.half;
        const d=Math.max(0,Math.abs(local.x)-h.x)**2+Math.max(0,Math.abs(local.y)-h.y)**2+Math.max(0,Math.abs(local.z)-h.z)**2;
        if(d<distance){distance=d;nearest=body;}
      }
      if(nearest){nearest.pivot.attach(marker);marker.crashBody=nearest;}
    }
  }
  function makeBody(fragment,vel,spin,generation=0,density=11){
    const {mesh,half,area}=fragment,id=nextId++,h=half.clone().max(new THREE.Vector3(.025,.025,.025)),corners=[];
    if(fragment.kind==='wheel'){
      const axis=h.x<h.y&&h.x<h.z?'x':h.y<h.z?'y':'z',axes=['x','y','z'].filter(k=>k!==axis);
      for(const side of [-1,1])for(let i=0;i<16;i++){const v=new THREE.Vector3(),angle=i*Math.PI/8;v[axis]=h[axis]*side;v[axes[0]]=Math.cos(angle)*h[axes[0]];v[axes[1]]=Math.sin(angle)*h[axes[1]];corners.push(v);}
    }else for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])corners.push(new THREE.Vector3(h.x*x,h.y*y,h.z*z));
    scene.add(mesh);
    return {id,pivot:mesh,half:h,corners,vel,angVel:spin,generation,density,kind:fragment.kind||'panel',next:fragment.next,age:0,impactSpeed:0,impactNormal:new THREE.Vector3(0,1,0),
      mass:Math.max(.15,(area||4*(h.x*h.y+h.y*h.z+h.z*h.x))*density*(.8+random(id,7)*.4)),
      projectedArea:new THREE.Vector3(4*h.y*h.z,4*h.x*h.z,4*h.x*h.y),dragCoefficient:.85+random(id,8)*.55,
      pressureCenter:new THREE.Vector3(signed(id,9)*h.x,signed(id,10)*h.y,signed(id,11)*h.z).multiplyScalar(.12),
      inverseInertia:new THREE.Vector3(3/(h.y*h.y+h.z*h.z),3/(h.x*h.x+h.z*h.z),3/(h.x*h.x+h.y*h.y)),
      asleep:false,quiet:0,hitCd:0};
  }
  function launch(fragments,center,baseVelocity,omega,severity,generation,density,impactNormal){
    const created=[],mean=new THREE.Vector3();let mass=0;
    for(const fragment of fragments){
      const id=nextId,r=fragment.mesh.position.clone().sub(center),vel=baseVelocity.clone().add(new THREE.Vector3().crossVectors(omega,r));
      const kick=Math.min(generation?4:8,1.4+severity*(generation?.08:.12))*(.65+random(id,1)*.7);
      const direction=new THREE.Vector3(signed(id,2),signed(id,3),signed(id,4)).normalize();
      // Bias torn sections out from the fuselage and away from the contact.
      if(r.lengthSq()>.01)direction.addScaledVector(r,.65/r.length()).normalize();
      if(direction.dot(impactNormal)<0)direction.reflect(impactNormal);
      vel.addScaledVector(direction,kick);
      const size=Math.max(.35,fragment.half.length()),spin=omega.clone().add(new THREE.Vector3(signed(id,12),signed(id,13),signed(id,14)).normalize().multiplyScalar((generation?2:4+severity*.055)*(.6+random(id,15))/Math.sqrt(size)));
      if(spin.lengthSq()>225)spin.setLength(15);
      const p=makeBody(fragment,vel,spin,generation,fragment.density||(fragment.kind==='wheel'?40:density));created.push(p);mean.addScaledVector(direction,kick*p.mass);mass+=p.mass;
    }
    // A single torn panel exchanges momentum with the remaining airframe.
    // Only re-centre the kicks when there are sibling fragments.
    if(mass){
      mean.multiplyScalar(created.length>1?1/mass:0);
      for(const p of created)p.vel.sub(mean).addScaledVector(impactNormal,Math.min(1.4,severity*.018));
    }
    return created;
  }
  function breakUp(plane,phys,severity,selected=null){
    let detached=0;
    plane.group.position.copy(phys.pos);plane.group.quaternion.copy(phys.quat);plane.group.updateMatrixWorld(true);
    const definitions=plane.breakawayParts||PART_DEFS;
    for(let i=0;i<definitions.length;i++){
      const def=definitions[i],obj=def.object||plane.group.getObjectByName(def.name);
      if(!obj||(selected&&obj!==selected))continue;
      let ancestor=obj.parent;while(ancestor&&ancestor!==plane.group)ancestor=ancestor.parent;
      if(!ancestor)continue;
      const cached=prepared.get(obj);
      if(!cached){box.setFromObject(obj,true);if(box.isEmpty())continue;}
      const center=cached?cached.center.clone().applyMatrix4(obj.matrixWorld):box.getCenter(new THREE.Vector3()),impact=phys.crashImpact;
      const proximity=impact?Math.exp(-center.distanceTo(impact.point)/3.5):0;
      const stress=selected?severity:String(phys.crashed).includes('wings tore')?severity:impact&&impact.gap<1.5
        ?impact.normalSpeed*(.45+proximity)+severity*(.025+.28*proximity):0;
      if(def.hitPoints){
        if(!impact||impact.gap>1.5)continue;
        let health=damage.get(obj);if(!health){health={remaining:def.hitPoints,total:def.hitPoints};damage.set(obj,health);}
        // Crushing energy rises with the square of the closing speed. Sliding
        // parallel to the ground cannot shatter the cockpit on its own.
        const crush=Math.max(0,impact.normalSpeed-28);
        const energy=crush*crush*(impact.type==='water'?.075:.26);
        health.remaining=Math.max(0,health.remaining-Math.max(0,stress-def.strength*.3)-energy);
        if(health.remaining>0)continue;
      }else if(!selected&&stress<def.strength*(.75+.5*fbm1(phys.pos.x*.043+i*17.7,5.1)))continue;
      // Detach panels first; subsequent hard contacts tear them into smaller
      // pieces. A wing no longer becomes a single one-shot cloud of matching chips.
      const wingPanel=/wing|stabilizer/i.test(def.name||obj.name);
      let cell=def.cell||(wingPanel?2.35:1.15);
      let fragments=cached?instantiate(cached.list,obj):fracture(obj,plane.group,{cell,varied:true});
      // A separately broken canopy must not reappear inside a cached fuselage.
      if(cached)for(const child of cached.nested)if(within(child,obj)&&prepared.has(child))fragments.push(...instantiate(prepared.get(child).list,child));
      if(!cached)liveCuts++;
      if(!fragments.length)continue;
      // A durable core may break late in an already crowded crash. Coarser
      // sections let it break without deleting earlier debris to make room.
      if(def.retainCore&&!cached)for(let attempt=0;parts.length+fragments.length-1>MAX_PARTS&&attempt<3;attempt++){
        for(const f of fragments)dispose(f.mesh.geometry);cell*=1.4;fragments=fracture(obj,plane.group,{cell,varied:true});
      }
      let core=null;
      if(def.retainCore&&fragments.length>1){
        let best=0,score=Infinity;for(let j=0;j<fragments.length;j++){const f=fragments[j];if(f.density)continue;const d=f.mesh.position.distanceToSquared(phys.pos)/Math.max(.2,f.area||1);if(d<score){score=d;best=j;}}
        core=fragments.splice(best,1)[0];
      }
      if((def.retainCore&&!core)||parts.length+fragments.length>MAX_PARTS){for(const f of fragments)dispose(f.mesh.geometry);if(core)dispose(core.mesh.geometry);continue;}
      if(core){
        // A short broken section has torn faces; use the normal rounded-box
        // collider rather than the full fuselage's lengthwise capsule.
        core.mesh.name='Mustang cockpit wreck core';core.mesh.castShadow=true;
        plane.group.attach(core.mesh);plane.collisionParts.push(core.mesh);plane.wreckCore=core.mesh;retainedCores.push({mesh:core.mesh,plane});
      }
      const tips=[plane.tipL,plane.tipR].filter(marker=>marker&&within(marker,obj));
      for(const marker of tips)tipOriginals.push({marker,parent:marker.parent,position:marker.position.clone(),quaternion:marker.quaternion.clone(),scale:marker.scale.clone()});
      const bodies=launch(fragments,phys.pos,phys.vel,phys.angVel.clone().applyQuaternion(phys.quat),stress,0,def.density||(/wheel|gear/i.test(def.name||obj.name)?55:/propeller/i.test(def.name||obj.name)?28:11),impact?.normal||new THREE.Vector3(0,1,0));
      for(const body of bodies){body.source=obj.name;body.wingPanel=wingPanel;}
      transferTips(tips,bodies);
      originals.push({obj,parent:obj.parent,position:obj.position.clone(),quaternion:obj.quaternion.clone(),scale:obj.scale.clone()});obj.removeFromParent();
      parts.push(...bodies);
      sleeping=false;
      detached++;
    }
    if(detached && phys.surfaces){
      // Use hierarchy membership so removing a wing also disables its still-
      // nested aileron/flap. This runs only on damage, never per physics tick.
      for(const def of definitions)if(def.aeroSurface && def.object)
        phys.surfaces[def.aeroSurface]=within(def.object,plane.group)?1:0;
    }
    return detached;
  }
  function airParts(plane){return (plane.breakawayParts||[]).filter(d=>d.airborne&&within(d.object,plane.group));}
  function remainingAirParts(plane){return airParts(plane).length;}
  function shedPart(plane,phys){
    if(phys.crashed||phys.grounded)return null;
    const eligible=airParts(plane);
    if(!eligible.length)return null;
    const tier=Math.min(...eligible.map(d=>d.airborneTier||0));
    const choices=eligible.filter(d=>(d.airborneTier||0)===tier);
    const def=choices[Math.floor(Math.random()*choices.length)];
    return breakUp(plane,phys,18,def.object)?def.label:null;
  }
  function inverseInertia(p,v,out){
    return out.copy(v).applyQuaternion(q.copy(p.pivot.quaternion).invert()).multiply(p.inverseInertia).applyQuaternion(p.pivot.quaternion);
  }
  function applyImpulse(p,direction,magnitude){
    impulse.copy(direction).multiplyScalar(magnitude);p.vel.add(impulse);
    torque.crossVectors(lever,impulse);inverseInertia(p,torque,inertia);p.angVel.add(inertia);
  }
  function denominator(p,direction){
    torque.crossVectors(lever,direction);inverseInertia(p,torque,inertia);
    return 1+torque.crossVectors(inertia,lever).dot(direction);
  }
  function recordImpact(p,speed,direction){if(speed>(p.impactSpeed||0)){p.impactSpeed=speed;p.impactNormal?.copy(direction);}}
  function aerodynamics(p,dt){
    if(!p.projectedArea){p.vel.multiplyScalar(Math.exp(-.06*dt));return;}
    // Broadside skins slow and flutter; compact, heavy pieces carry farther.
    // Drag follows the instantaneous orientation rather than a shared decay.
    airLocal.copy(p.vel).applyQuaternion(q.copy(p.pivot.quaternion).invert());const speed=airLocal.length();
    if(speed<.01)return;
    const area=(Math.abs(airLocal.x)*p.projectedArea.x+Math.abs(airLocal.y)*p.projectedArea.y+Math.abs(airLocal.z)*p.projectedArea.z)/speed;
    const rate=.5*1.225*p.dragCoefficient*area*speed/p.mass;
    dragDelta.copy(p.vel).multiplyScalar(1/(1+rate*dt)-1);p.vel.add(dragDelta);
    pressureLever.copy(p.pressureCenter).applyQuaternion(p.pivot.quaternion);
    torque.crossVectors(pressureLever,dragDelta);inverseInertia(p,torque,inertia);
    // Thin skins need a bounded pressure moment to avoid numerical spin spikes.
    if(inertia.length()>12*dt)inertia.setLength(12*dt);p.angVel.add(inertia).multiplyScalar(Math.exp(-(.08+rate*.25)*dt));
  }
  function splitImpacted(){
    // Mutate only after the substeps, never while iterating live bodies.
    for(let i=parts.length-1;i>=0;i--){
      const p=parts[i],speed=p.impactSpeed||0;p.impactSpeed=0;
      if(p.kind==='wheel'||p.kind==='engine block'||p.kind==='engine cylinder'||p.kind==='shaft'||p.next===null)continue;
      // Keep capacity for pieces still attached to the aircraft; small debris
      // must not consume the budget and prevent a later wing separation.
      if(p.generation===undefined||p.generation>=MAX_GENERATION||(p.generation>0&&p.age<.12)||speed<(p.generation?(p.wingPanel?20:15):10)||Math.max(p.half.x,p.half.y,p.half.z)<(p.wingPanel?.55:.38)||parts.length>SECONDARY_LIMIT-3)continue;
      p.pivot.updateWorldMatrix(true,true);
      const fragments=p.next?instantiate(p.next,p.pivot):fracture(p.pivot,p.pivot,{cell:p.wingPanel?(p.generation?.75:1.1):(p.generation?.34:.66),varied:true});
      if(!p.next)liveCuts++;
      if(fragments.length<2||parts.length-1+fragments.length>SECONDARY_LIMIT){for(const f of fragments)dispose(f.mesh.geometry);continue;}
      const children=launch(fragments,p.pivot.position,p.vel,p.angVel,speed,p.generation+1,p.density,p.impactNormal);
      for(const child of children){child.source=p.source;child.wingPanel=p.wingPanel;child.hitCd=.65;}
      transferTips(tipOriginals.map(t=>t.marker).filter(marker=>marker.crashBody===p),children);
      const mass=children.reduce((sum,c)=>sum+c.mass,0);for(const c of children)c.mass*=p.mass/mass;
      scene.remove(p.pivot);dispose(p.pivot.geometry);parts.splice(i,1,...children);secondaryBreaks++;
    }
  }
  function sceneryContacts(p,candidates,correct=false){
    if(!candidates.length)return false;
    let count=0,supported=false;
    for(const corner of p.corners){
      offset.copy(corner).applyQuaternion(p.pivot.quaternion);point.copy(p.pivot.position).add(offset);
      const hit=collisionWorld.sweep(point,point,.06,candidates);if(!hit)continue;
      const c=obstacleContacts[count++];c.lever.copy(offset);c.normal.copy(hit.normal);c.motion.copy(hit.obstacleVelocity);c.depth=hit.penetration;
      supported ||= hit.normal.y>.25;
      if(correct&&c.depth>.035)p.pivot.position.addScaledVector(c.normal,Math.min(.3,c.depth-.035));
    }
    // Several contacts share the load: a flat skin can rest on a roof instead
    // of receiving a new single-corner kick every frame. Friction uses the
    // available normal impulse, so this cannot add energy on static scenery.
    for(let iteration=0;iteration<4;iteration++)for(let i=0;i<count;i++){
      const c=obstacleContacts[i];lever.copy(c.lever);velocity.crossVectors(p.angVel,lever).add(p.vel).sub(c.motion);
      const vn=velocity.dot(c.normal);if(vn>=0)continue;
      recordImpact(p,-vn,c.normal);
      const j=-vn/denominator(p,c.normal);applyImpulse(p,c.normal,j);
      velocity.crossVectors(p.angVel,lever).add(p.vel).sub(c.motion);
      tangent.copy(velocity).addScaledVector(c.normal,-velocity.dot(c.normal));const speed=tangent.length();
      if(speed>1e-6){tangent.divideScalar(speed);applyImpulse(p,tangent,-Math.min(speed/denominator(p,tangent),j*.6));}
    }
    return supported;
  }
  function step(p,dt){
    const pos=p.pivot.position,w=p.angVel;
    p.hitCd=Math.max(0,p.hitCd-dt);p.age=(p.age||0)+dt;p.vel.y-=9.81*dt;aerodynamics(p,dt);
    let scenerySupport=false;
    const candidates=collisionWorld?collisionWorld.near(pos,point.copy(pos).addScaledVector(p.vel,dt),p.half.length()+.12):[];
    if(collisionWorld)scenerySupport=sceneryContacts(p,candidates);
    previousPosition.copy(pos);previousRotation.copy(p.pivot.quaternion);
    pos.addScaledVector(p.vel,dt);
    const spin=w.length();if(spin>0)p.pivot.quaternion.premultiply(q.setFromAxisAngle(offset.copy(w).divideScalar(spin),spin*dt)).normalize();
    if(collisionWorld){
     let hit=null;
     if(candidates.length)for(const corner of p.corners){
      point.copy(corner).applyQuaternion(previousRotation).add(previousPosition);
      lever.copy(corner).applyQuaternion(p.pivot.quaternion).add(pos);
      const contact=collisionWorld.sweep(point,lever,.025,candidates);
      if(contact&&(!hit||contact.fraction<hit.fraction))hit=contact;
     }
     if(hit){
      endRotation.copy(p.pivot.quaternion);p.pivot.quaternion.copy(previousRotation).slerp(endRotation,Math.max(0,hit.fraction-.001));
      pos.copy(previousPosition).lerp(pos,Math.max(0,hit.fraction-.001)).addScaledVector(hit.normal,.01+Math.min(hit.penetration||0,1));
      lever.copy(hit.point).sub(pos);velocity.crossVectors(w,lever).add(p.vel);if(hit.obstacleVelocity)velocity.sub(hit.obstacleVelocity);
      const vn=velocity.dot(hit.normal);
      if(vn<0){recordImpact(p,-vn,hit.normal);const j=-vn*1.06/denominator(p,hit.normal);applyImpulse(p,hit.normal,j);w.multiplyScalar(.95);}
     }
     scenerySupport=sceneryContacts(p,candidates,true)||scenerySupport;
    }
    const surf=surfaceAt(pos.x,pos.z),type=surf.type;
    let touching=scenerySupport;
    if(type==='water'&&pos.y<Math.max(0,surf.h)+.1){
      if(p.vel.y<-3&&p.hitCd===0&&hits.length<3){hits.push({pos:pos.clone(),type,mag:Math.min(6,-p.vel.y*.7),mass:p.mass});p.hitCd=.65;}
      pos.y=Math.max(pos.y,Math.max(0,surf.h)-.15);p.vel.y=Math.max(0,p.vel.y);p.vel.multiplyScalar(Math.exp(-3*dt));w.multiplyScalar(Math.exp(-3*dt));touching=true;
    }else{
      // Contact at oriented corners: tangential impulses create angular motion.
      // Several sequential contacts let flat fragments settle without balancing
      // forever on one corner; substeps prevent fast chips skipping the ground.
      let deepest=-Infinity;
      for(let i=0;i<p.corners.length;i++){
        const c=contacts[i];c.offset.copy(p.corners[i]).applyQuaternion(p.pivot.quaternion);point.copy(pos).add(c.offset);
        c.depth=heightAt(point.x,point.z)+.015-point.y;deepest=Math.max(deepest,c.depth);
      }
      if(deepest>=-.005){
       touching=true;const correction=Math.max(0,deepest);pos.y+=correction;
       const e=.5;
       normal.set((heightAt(pos.x-e,pos.z)-heightAt(pos.x+e,pos.z))/(2*e),1,
         (heightAt(pos.x,pos.z-e)-heightAt(pos.x,pos.z+e))/(2*e)).normalize();
       for(let iteration=0;iteration<3;iteration++)for(let ci=0;ci<p.corners.length;ci++){
        const c=contacts[ci];
        if(c.depth-correction<-.025)continue;
        lever.copy(c.offset);point.copy(pos).add(lever);
        velocity.crossVectors(w,lever).add(p.vel);
        const vn=velocity.dot(normal);if(vn>=0)continue;
        recordImpact(p,-vn,normal);
        if(vn<-3&&p.hitCd===0&&hits.length<3){hits.push({pos:point.clone(),type,mag:Math.min(6,-vn*.7),mass:p.mass});p.hitCd=.65;}
        const j=-vn*(vn<-2?1.18:1)/denominator(p,normal);
        applyImpulse(p,normal,j);
        velocity.crossVectors(w,lever).add(p.vel);
        tangent.copy(velocity).addScaledVector(normal,-velocity.dot(normal));
        const speed=tangent.length();
        if(speed>1e-6){tangent.divideScalar(speed);applyImpulse(p,tangent,-Math.min(speed/denominator(p,tangent),j*(type==='runway'?.45:.75)));}
       }
      }
      w.multiplyScalar(Math.exp(-(touching?.3:.08)*dt));
    }
    // Bound extreme impulses from near-zero-thickness skins, without erasing tumbling.
    if(w.lengthSq()>900)w.setLength(30);
    p.quiet=touching&&p.vel.lengthSq()<.12&&w.lengthSq()<.12?p.quiet+dt:0;
    if(p.quiet>.65){p.asleep=true;p.vel.set(0,0,0);w.set(0,0,0);}
  }
  let sleeping = false;
  function update(dt){
    hits.length=0;
    if(sleeping)return;
    const elapsed=Math.max(0,Math.min(dt,.1)),steps=Math.max(1,Math.ceil(elapsed*120));
    for(let i=0;i<steps;i++)for(const p of parts)if(!p.asleep)step(p,elapsed/steps);
    splitImpacted();
    sleeping=parts.every(p=>p.asleep);
  }
  function restore(plane){
    sleeping=false;
    for(const p of parts){scene.remove(p.pivot);dispose(p.pivot.geometry);}
    for(const {mesh,plane:owner} of retainedCores){mesh.removeFromParent();dispose(mesh.geometry);const i=owner.collisionParts.indexOf(mesh);if(i>=0)owner.collisionParts.splice(i,1);delete owner.wreckCore;}
    retainedCores.length=0;damage.clear();
    for(const {obj,parent,position,quaternion,scale} of originals){parent.add(obj);obj.position.copy(position);obj.quaternion.copy(quaternion);obj.scale.copy(scale);}
    for(const {marker,parent,position,quaternion,scale} of tipOriginals){parent.add(marker);marker.position.copy(position);marker.quaternion.copy(quaternion);marker.scale.copy(scale);delete marker.crashBody;}
    tipOriginals.length=0;
    parts.length=0;originals.length=0;hits.length=0;nextId=0;secondaryBreaks=0;if(plane)plane.group.updateMatrixWorld(true);
  }
  return {prepare,breakUp,shedPart,remainingAirParts,update,restore,hits,get active(){return parts.length>0&&!sleeping;},get count(){return parts.length;},
    get bodies(){return parts;},damageState:object=>damage.has(object)?{...damage.get(object)}:null,
    get stats(){return {parts:parts.length,secondaryBreaks,maxParts:MAX_PARTS,maxGeneration:MAX_GENERATION,preparedCount,liveCuts};}};
}
