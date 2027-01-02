import * as THREE from 'three';
const CELL=48,axes=['x','y','z'];
const unavailable=e=>e.mesh.userData.felled?.has(e.index)||e.mesh.userData.collapsed?.has(e.index);
// Local tree boxes are immutable. Both halves of a tree also share its
// upright transform even when the visible trunk falls and is reset.
const trunk=new THREE.Box3(new THREE.Vector3(-.24,0,-.24),new THREE.Vector3(.24,8,.24));
const crowns=[[3.48,4.65,12.2],[3.05,2.95,12.1],[2.44,4.6,13.5],[2.98,7.2,13.4]]
 .map(([r,y,h])=>new THREE.Box3(new THREE.Vector3(-r,y,-r),new THREE.Vector3(r,h,r)));
// Broad-phase cells contain individual instances, not whole forests/farms.
// Oriented boxes approximate solid scenery; rotor blades have separate moving boxes.
export function createCollisionWorld(scene){
 const bins=new Map(),roots=new Map();let elapsed=1,serial=0,nextId=1;
 const matrix=new THREE.Matrix4(),instance=new THREE.Matrix4(),local=new THREE.Matrix4();
 const a=new THREE.Vector3(),b=new THREE.Vector3(),normal=new THREE.Vector3(),scale=new THREE.Vector3(),position=new THREE.Vector3(),rotation=new THREE.Quaternion();
 const stats={objects:0,queries:0,candidates:0,hits:0};
 function pose(entry){
  const original=entry.mesh.userData.collapsed?.get(entry.index);
  matrix.copy(original?.world??entry.mesh.matrixWorld);
  if(entry.index!==null){
   // A streamed chunk can return with a fallen tree. Keep its original
   // bounds for when the next flight restores it to its upright pose.
   const tree=entry.mesh.userData.felled?.get(entry.index);
   if(tree)instance.compose(tree.root,tree.rotation,tree.scale);
   else if(original)instance.copy(original.local);
   else entry.mesh.getMatrixAt(entry.index,instance);
   matrix.multiply(instance);
  }
  if(entry.mesh.userData.collisionAngularSpeed){
   (entry.origin??=new THREE.Vector3()).setFromMatrixPosition(matrix);
   (entry.omega??=new THREE.Vector3()).setFromMatrixColumn(matrix,2).normalize().multiplyScalar(entry.mesh.userData.collisionAngularSpeed[entry.index]||0);
  }
  if(entry.local)matrix.multiply(entry.local);
  entry.inverse.copy(matrix).invert();entry.normal.getNormalMatrix(matrix);matrix.decompose(position,rotation,scale);entry.scale.copy(scale);
 }
 function insert(mesh,index,box,transform,label,collection,dynamic=false,shared=null){
  const e={id:nextId++,mesh,index,box:box===trunk||shared?box:box.clone(),local:transform?.clone(),label,dynamic,
   inverse:shared?.inverse??new THREE.Matrix4(),normal:shared?.normal??new THREE.Matrix3(),scale:shared?.scale??new THREE.Vector3(),cells:[],stamp:0};
  if(!shared)pose(e);
  if(Math.min(Math.abs(e.scale.x),Math.abs(e.scale.y),Math.abs(e.scale.z))<.01)return;
  const bounds=box.clone().applyMatrix4(matrix);e.bounds=bounds;if(dynamic){bounds.expandByScalar(24);}
  for(let x=Math.floor(bounds.min.x/CELL);x<=Math.floor(bounds.max.x/CELL);x++)for(let z=Math.floor(bounds.min.z/CELL);z<=Math.floor(bounds.max.z/CELL);z++){const key=x+':'+z;if(!bins.has(key))bins.set(key,[]);bins.get(key).push(e);e.cells.push(key);}
  collection.push(e);stats.objects++;
  return e;
 }
 function add(root){const entries=[];root.updateWorldMatrix(true,true);const tree=!!root.userData.forestChunk;
  root.traverse(mesh=>{
   if(mesh.isLineSegments){const vertices=mesh.geometry.attributes.position;
    for(let i=0;i<vertices.count;i+=2){const p=new THREE.Vector3().fromBufferAttribute(vertices,i),q=new THREE.Vector3().fromBufferAttribute(vertices,i+1),direction=q.clone().sub(p),length=direction.length();
     if(length<.01)continue;const transform=new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(.5),new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize()),new THREE.Vector3(1,1,1));
     insert(mesh,null,new THREE.Box3(new THREE.Vector3(-.06,-length/2,-.06),new THREE.Vector3(.06,length/2,.06)),transform,'power cable',entries);
    }return;
   }
   if(!mesh.isMesh||!mesh.geometry||mesh.name==='Embedded asset foundations'||mesh.material?.isMeshBasicMaterial)return;
   if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
   const box=mesh.geometry.boundingBox;if(box.isEmpty())return;
   if(!tree&&box.max.y-box.min.y<.45&&!mesh.userData.collisionBoxes)return;
   const count=mesh.isInstancedMesh?mesh.count:1;
   for(let i=0;i<count;i++){
    const index=mesh.isInstancedMesh?i:null;
    if(tree){
     const rootPose=insert(mesh,index,trunk,null,'tree trunk',entries);
     if(rootPose)insert(mesh,index,crowns[mesh.userData.species]??crowns[0],null,'tree canopy',entries,false,rootPose);
    }else if(mesh.userData.solidBounds){
     for(const bound of mesh.userData.solidBounds)insert(mesh,index,bound,null,mesh.name,entries,!!root.userData.collisionMutable);
    }else if(mesh.userData.collisionBoxes){for(const part of mesh.userData.collisionBoxes){local.makeRotationZ(part.angle||0);local.setPosition(new THREE.Vector3(...part.center).applyMatrix4(local));insert(mesh,index,new THREE.Box3(new THREE.Vector3(...part.half).negate(),new THREE.Vector3(...part.half)),local,'turbine blade',entries,true);}}
    else insert(mesh,index,box,null,mesh.name||mesh.parent?.userData.collisionLabel||root.userData.collisionLabel||'structure',entries,!!root.userData.collisionMutable);
   }
  });entries.version=root.instanceMatrix?.version;roots.set(root,entries);
 }
 // Only index trees near either moving actor. Keep a margin beyond a
 // full chunk diagonal and use hysteresis to avoid rebuilding edge chunks.
 const lastFocus=new THREE.Vector3(Infinity,0,0),active=new Set();
 function refresh(dt=.25,focus,other){
  elapsed+=dt;
  if(elapsed<.2&&(!focus||lastFocus.distanceToSquared(focus)<10000))return;
  elapsed=0;if(focus)lastFocus.copy(focus);
  active.clear();
  scene.traverse(o=>{
   const d=o.userData;
   if(d.collisionObstacle)active.add(o);
   if(!d.forestChunk)return;
   const radius=roots.has(o)?645:560;
   if(!focus||d.cx===undefined||(d.cx-focus.x)**2+(d.cz-focus.z)**2<=radius*radius||
       other&&(d.cx-other.x)**2+(d.cz-other.z)**2<=radius*radius)active.add(o);
  });
  for(const [root,entries] of roots)if(!active.has(root)||(root.userData.collisionMutable&&entries.version!==root.instanceMatrix.version)){for(const e of entries){for(const key of e.cells){const list=bins.get(key);list.splice(list.indexOf(e),1);if(!list.length)bins.delete(key);}stats.objects--;}roots.delete(root);}
  for(const root of active)if(!roots.has(root))add(root);
 }
 function near(from,to,radius=12,out=[]){
  out.length=0;serial++;
  const loX=Math.min(from.x,to.x)-radius,hiX=Math.max(from.x,to.x)+radius,loY=Math.min(from.y,to.y)-radius,hiY=Math.max(from.y,to.y)+radius,loZ=Math.min(from.z,to.z)-radius,hiZ=Math.max(from.z,to.z)+radius;
  for(let x=Math.floor(loX/CELL);x<=Math.floor(hiX/CELL);x++)for(let z=Math.floor(loZ/CELL);z<=Math.floor(hiZ/CELL);z++)for(const e of bins.get(x+':'+z)||[]){
   if(e.stamp===serial||unavailable(e))continue;e.stamp=serial;const b=e.bounds;
   if(b.max.x<loX||b.min.x>hiX||b.max.y<loY||b.min.y>hiY||b.max.z<loZ||b.min.z>hiZ)continue;out.push(e);
  }return out;
 }
 function sweep(from,to,radius=.08,candidates=null){
  serial++;stats.queries++;let best=null;
  const list=candidates||near(from,to,radius);
  const x0=Math.min(from.x,to.x)-radius,x1=Math.max(from.x,to.x)+radius;
  const y0=Math.min(from.y,to.y)-radius,y1=Math.max(from.y,to.y)+radius;
  const z0=Math.min(from.z,to.z)-radius,z1=Math.max(from.z,to.z)+radius;
  for(const e of list){
   const box=e.bounds;
   if(y1<box.min.y||y0>box.max.y||x1<box.min.x||x0>box.max.x||z1<box.min.z||z0>box.max.z||unavailable(e))continue;
   stats.candidates++;if(e.dynamic){pose(e);if(Math.min(Math.abs(e.scale.x),Math.abs(e.scale.y),Math.abs(e.scale.z))<.01)continue;}
   a.copy(from).applyMatrix4(e.inverse);b.copy(to).applyMatrix4(e.inverse).sub(a);
   let enter=0,leave=1,axis=-1,sign=0,inside=true,nearest=Infinity,insideAxis=0,insideSign=1;
   for(let k=0;k<3;k++){
    const key=axes[k];
    const r=radius/Math.max(.001,Math.abs(e.scale[key])),lo=e.box.min[key]-r,hi=e.box.max[key]+r;
    if(a[key]<lo||a[key]>hi)inside=false;
    // Compare distances in world metres; local distances select the wrong
    // exit face on flattened or stretched meshes and under-correct overlap.
    const lower=a[key]-lo,upper=hi-a[key],distance=Math.min(lower,upper)*Math.abs(e.scale[key]);
    if(distance<nearest){nearest=distance;insideAxis=k;insideSign=lower<upper?-1:1;}
    if(Math.abs(b[key])<1e-10){if(a[key]<lo||a[key]>hi){leave=-1;break;}continue;}
    let t0=(lo-a[key])/b[key],t1=(hi-a[key])/b[key],sgn=-1;if(t0>t1){[t0,t1]=[t1,t0];sgn=1;}
    if(t0>enter){enter=t0;axis=k;sign=sgn;}leave=Math.min(leave,t1);if(enter>leave)break;
   }
   if(enter>leave||leave<0||enter>1)continue;
   if(inside){axis=insideAxis;sign=insideSign;enter=0;}
   if(axis<0)continue;normal.set(0,0,0).setComponent(axis,sign).applyMatrix3(e.normal).normalize();
   // Leaving or sliding on a face should not repeatedly trigger an impact.
   if(!inside&&((to.x-from.x)*normal.x+(to.y-from.y)*normal.y+(to.z-from.z)*normal.z)>=0)continue;
   if(!best||enter<best.fraction)best={fraction:enter,normal:normal.clone(),point:from.clone().lerp(to,enter),label:e.label,objectId:e.id,tree:e.mesh.userData.species!==undefined?e:null,penetration:inside?Math.max(0,nearest):0,obstacleVelocity:e.omega?new THREE.Vector3().crossVectors(e.omega,from.clone().lerp(to,enter).sub(e.origin)):new THREE.Vector3()};
  }
  if(best)stats.hits++;return best;
 }
 return {refresh,sweep,near,stats,get entries(){return [...roots.values()].flat();}};
}

export function aircraftProbes(parts){
 const points=[];
 for(const p of parts){
  if(/wheel|gear/i.test(p.name))continue;
  const [x,y,z]=p.pos,[hx,hy,hz]=p.half;
  if(p.name==='Main rotor'){
    for(let i=0;i<32;i++){
      const a=i*Math.PI/16;
      for(const r of [1.5,2.96])points.push([x+r*Math.cos(a),y,z+r*Math.sin(a)]);
    }
    continue;
  }
  // Surface strips catch mid-wing strikes as well as tips and nose/tail.
  const n=Math.max(1,Math.ceil(hx*2/.65));
  for(let i=0;i<=n;i++){const xx=x-hx+2*hx*i/n;points.push([xx,y-hy,z],[xx,y+hy,z],[xx,y,z-hz],[xx,y,z+hz]);}
 }
 return points;
}

export function resolveObstacle(phys,hit,previous,previousQ){
 const incoming=phys.vel.clone(),omega=phys.angVel.clone().applyQuaternion(phys.quat);
 const endQuat=phys.quat.clone();
 phys.pos.lerp(previous,1-Math.max(0,hit.fraction-.001));phys.quat.copy(previousQ).slerp(endQuat,hit.fraction);
 phys.pos.addScaledVector(hit.normal,.015+Math.min(hit.penetration||0,2));
 const lever=hit.point.clone().sub(phys.pos),velocity=incoming.clone().add(new THREE.Vector3().crossVectors(omega,lever));
 velocity.sub(hit.obstacleVelocity||new THREE.Vector3());
 const normalSpeed=Math.max(0,-velocity.dot(hit.normal));
 const impact={source:'obstacle',point:hit.point.clone(),normal:hit.normal.clone(),lever,gap:0,type:hit.label.includes('tree')?'wood':hit.label==='rock'?'rock':'structure',velocity,normalSpeed,label:hit.label};
 phys.crashImpact=impact;
 // Contact torque is r x impulse, transformed into the aircraft's body frame.
 const inv=phys.quat.clone().invert(),axis=new THREE.Vector3().crossVectors(lever,hit.normal).applyQuaternion(inv);
 const inverseInertia=phys.inertia.clone().multiplyScalar(1/phys.mass);inverseInertia.set(1/inverseInertia.x,1/inverseInertia.y,1/inverseInertia.z);
 // Yielding branches strip speed without pinning a wing to an invisible box.
 const resistance=hit.yielded?(hit.label==='tree canopy'?.17:.54):1.04;
 const effective=1+axis.clone().multiply(inverseInertia).dot(axis),j=normalSpeed*resistance/effective;
 phys.vel.addScaledVector(hit.normal,j);phys.angVel.addScaledVector(axis.multiply(inverseInertia),j);
 if(phys.angVel.length()>8)phys.angVel.setLength(8);
 phys.speed=phys.vel.length();phys.grounded=false;
 return impact;
}

// Persistent scenery support for a wreck. The ground solvers do not own roofs
// or other scene objects, so these contacts provide their friction and support.
export function supportWreck(phys,world,candidates,probes){
 if(!candidates.length)return false;
 const inverse=phys.quat.clone().invert(),invI=phys.inertia.clone();
 invI.set(phys.mass/invI.x,phys.mass/invI.y,phys.mass/invI.z);
 const r=new THREE.Vector3(),point=new THREE.Vector3(),axis=new THREE.Vector3(),velocity=new THREE.Vector3(),omega=new THREE.Vector3(),tangent=new THREE.Vector3();
 const contacts=[];let supported=false;
 for(const c of probes){
  r.fromArray(c).applyQuaternion(phys.quat);point.copy(phys.pos).add(r);
  const hit=world.sweep(point,point,.06,candidates);if(!hit)continue;
  contacts.push({lever:r.clone(),normal:hit.normal,motion:hit.obstacleVelocity});supported ||= hit.normal.y>.25;
  if(hit.penetration>.035)phys.pos.addScaledVector(hit.normal,Math.min(.3,hit.penetration-.035));
 }
 function denominator(lever,direction){axis.crossVectors(lever,direction).applyQuaternion(inverse);return 1+axis.x*axis.x*invI.x+axis.y*axis.y*invI.y+axis.z*axis.z*invI.z;}
 function impulse(lever,direction,j){phys.vel.addScaledVector(direction,j);axis.crossVectors(lever,direction).applyQuaternion(inverse).multiply(invI);phys.angVel.addScaledVector(axis,j);}
 function contactVelocity(c){omega.copy(phys.angVel).applyQuaternion(phys.quat);return velocity.crossVectors(omega,c.lever).add(phys.vel).sub(c.motion);}
 for(let iteration=0;iteration<4;iteration++)for(const c of contacts){
  const vn=contactVelocity(c).dot(c.normal);if(vn>=0)continue;
  const j=-vn/denominator(c.lever,c.normal);impulse(c.lever,c.normal,j);
  contactVelocity(c);tangent.copy(velocity).addScaledVector(c.normal,-velocity.dot(c.normal));const speed=tangent.length();
  if(speed>1e-6){tangent.divideScalar(speed);impulse(c.lever,tangent,-Math.min(speed/denominator(c.lever,tangent),j*.65));}
 }
 if(supported){phys.grounded=true;phys.speed=phys.vel.length();phys.airspeed=phys.speed;phys.wreckSettled=phys.speed<.35&&phys.angVel.length()<.2;}
 return contacts.length>0;
}
