import * as THREE from 'three';
import { fbm1 } from './noise.js';
import { fracture } from './fracture.js';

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

export function createWreckage(scene, surfaceAt, heightAt) {
  const parts=[], originals=[], hits=[];
  const box=new THREE.Box3(), q=new THREE.Quaternion();
  const offset=new THREE.Vector3(), point=new THREE.Vector3(), lever=new THREE.Vector3();
  const normal=new THREE.Vector3(), velocity=new THREE.Vector3(), tangent=new THREE.Vector3();
  const torque=new THREE.Vector3(), inertia=new THREE.Vector3(), impulse=new THREE.Vector3();
  const contacts=Array.from({length:8},()=>({offset:new THREE.Vector3(),depth:0}));
  function breakUp(plane,phys,severity){
    let detached=0;
    plane.group.position.copy(phys.pos);plane.group.quaternion.copy(phys.quat);plane.group.updateMatrixWorld(true);
    const definitions=plane.breakawayParts||PART_DEFS;
    for(let i=0;i<definitions.length;i++){
      const def=definitions[i],obj=def.object||plane.group.getObjectByName(def.name);
      if(!obj)continue;
      let ancestor=obj.parent;while(ancestor&&ancestor!==plane.group)ancestor=ancestor.parent;
      if(!ancestor)continue;
      box.setFromObject(obj,true);if(box.isEmpty())continue;
      const center=box.getCenter(new THREE.Vector3()),impact=phys.crashImpact;
      const proximity=impact?Math.exp(-center.distanceTo(impact.point)/3.5):0;
      const stress=String(phys.crashed).includes('wings tore')?severity:impact&&impact.gap<1.5
        ?impact.normalSpeed*(.45+proximity)+severity*(.025+.28*proximity):0;
      if(stress<def.strength*(.75+.5*fbm1(phys.pos.x*.043+i*17.7,5.1)))continue;
      const fragments=fracture(obj,plane.group);
      if(!fragments.length)continue;
      originals.push({obj,parent:obj.parent,position:obj.position.clone(),quaternion:obj.quaternion.clone(),scale:obj.scale.clone()});obj.removeFromParent();
      for(const {mesh,half} of fragments){
        const id=parts.length,r1=fbm1(id*3.31+phys.pos.z*.057,2.9),r2=fbm1(id*7.13-phys.pos.x*.061,6.1);
        const omega=phys.angVel.clone().applyQuaternion(phys.quat);
        const vel=phys.vel.clone().add(new THREE.Vector3().crossVectors(omega,mesh.position.clone().sub(phys.pos)));
        const out=mesh.position.clone().sub(phys.pos).normalize(),kick=Math.min(3,stress*.06);
        vel.addScaledVector(out,kick);vel.y+=kick*.3;
        const h=half.clone().max(new THREE.Vector3(.025,.025,.025)),corners=[];
        for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])corners.push(new THREE.Vector3(h.x*x,h.y*y,h.z*z));
        scene.add(mesh);
        parts.push({pivot:mesh,half:h,corners,vel,angVel:omega.add(new THREE.Vector3(r1*4,r1-r2,r2*4)),
          inverseInertia:new THREE.Vector3(3/(h.y*h.y+h.z*h.z),3/(h.x*h.x+h.z*h.z),3/(h.x*h.x+h.y*h.y)),
          asleep:false,quiet:0,hitCd:0});
      }
      detached++;
    }
    return detached;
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
  function step(p,dt){
    const pos=p.pivot.position,w=p.angVel;
    p.hitCd=Math.max(0,p.hitCd-dt);p.vel.y-=9.81*dt;p.vel.multiplyScalar(Math.exp(-.06*dt));
    pos.addScaledVector(p.vel,dt);
    const spin=w.length();if(spin>0)p.pivot.quaternion.premultiply(q.setFromAxisAngle(offset.copy(w).divideScalar(spin),spin*dt)).normalize();
    const surf=surfaceAt(pos.x,pos.z),type=surf.type;
    let touching=false;
    if(type==='water'&&pos.y<.1){
      if(p.vel.y<-3&&p.hitCd===0&&hits.length<3){hits.push({pos:pos.clone(),type,mag:Math.min(6,-p.vel.y*.7)});p.hitCd=.4;}
      pos.y=Math.max(pos.y,-.15);p.vel.y=Math.max(0,p.vel.y);p.vel.multiplyScalar(Math.exp(-3*dt));w.multiplyScalar(Math.exp(-3*dt));touching=true;
    }else{
      // Contact at oriented corners: tangential impulses create angular motion.
      // Several sequential contacts let flat fragments settle without balancing
      // forever on one corner; substeps prevent fast chips skipping the ground.
      let deepest=-Infinity;
      for(let i=0;i<8;i++){
        const c=contacts[i];c.offset.copy(p.corners[i]).applyQuaternion(p.pivot.quaternion);point.copy(pos).add(c.offset);
        c.depth=heightAt(point.x,point.z)+.015-point.y;deepest=Math.max(deepest,c.depth);
      }
      if(deepest>=-.005){
       touching=true;const correction=Math.max(0,deepest);pos.y+=correction;
       const e=.5;
       normal.set((heightAt(pos.x-e,pos.z)-heightAt(pos.x+e,pos.z))/(2*e),1,
         (heightAt(pos.x,pos.z-e)-heightAt(pos.x,pos.z+e))/(2*e)).normalize();
       for(let iteration=0;iteration<3;iteration++)for(const c of contacts){
        if(c.depth-correction<-.025)continue;
        lever.copy(c.offset);point.copy(pos).add(lever);
        velocity.crossVectors(w,lever).add(p.vel);
        const vn=velocity.dot(normal);if(vn>=0)continue;
        if(vn<-3&&p.hitCd===0&&hits.length<3){hits.push({pos:point.clone(),type,mag:Math.min(6,-vn*.7)});p.hitCd=.4;}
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
  function update(dt){
    hits.length=0;
    const elapsed=Math.max(0,Math.min(dt,.1)),steps=Math.max(1,Math.ceil(elapsed*120));
    for(let i=0;i<steps;i++)for(const p of parts)if(!p.asleep)step(p,elapsed/steps);
  }
  function restore(plane){
    for(const p of parts){scene.remove(p.pivot);p.pivot.geometry.dispose();}
    for(const {obj,parent,position,quaternion,scale} of originals){parent.add(obj);obj.position.copy(position);obj.quaternion.copy(quaternion);obj.scale.copy(scale);}
    parts.length=0;originals.length=0;hits.length=0;if(plane)plane.group.updateMatrixWorld(true);
  }
  return {breakUp,update,restore,hits,get active(){return parts.length>0;},get count(){return parts.length;},
    get bodies(){return parts;}};
}
