import * as T from 'three';
import {waveArrival} from './blast-wave.js';

// A shared chipped slab for wall fragments, folded sheets and broken beams.
// Two irregular rims, beveled edges, darker aggregate under the outer face.
function fragment(){
  const p=[],c=[],idx=[];
  const outline=[[-.5,-.35],[-.34,-.5],[.47,-.5],[.5,.32],[.27,.5],[-.48,.5]];
  for(let j=0;j<4;j++)for(let i=0;i<6;i++){
    const [x,z]=outline[i],r=[.89,1,.98,.89][j],a=j*6+i,b=j*6+(i+1)%6;
    p.push(x*r,[-.5,-.32,.27,.5][j]+.086*Math.sin(i*3.1+j),z*r);
    const k=[.36,.51,.73,1][j];c.push(k,k,k);
    if(j)idx.push(a-6,a,b,b,b-6,a-6);
  }
  for(let i=1;i<5;i++)idx.push(0,i,i+1,18,i+19,i+18);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('color',new T.Float32BufferAttribute(c,3));
  g.setIndex(idx);g.computeVertexNormals();return g;
}
const identity=new T.Matrix4();
const rubbleColors=[0x554437,0x645951,0x978777,0x86513b,0x3e3732,0x705649,0x554d49];
export function createDamage(scene,root,surfaceAt){
  const rubble=new T.InstancedMesh(fragment(),new T.MeshStandardMaterial({
    roughness:.94,vertexColors:true,flatShading:true
  }),3072);
  rubble.name='Fractured masonry';rubble.visible=false;rubble.count=0;
  rubble.frustumCulled=false;rubble.receiveShadow=true;
  rubble.setColorAt(0,new T.Color());root.add(rubble);
  const axis=new T.Vector3(),m=new T.Matrix4(),v=new T.Vector3(),q=new T.Quaternion(),size=new T.Vector3();
  const scratch=new T.Object3D(),color=new T.Color(),origin=new T.Vector3();
  const targets=[],broken=[],moving=[],pieces=[],dust=[];
  let cursor=0,total=0,seed=0,villages=false,lookup=0;
  function collect(o){
    const data=o.userData;
    if(!data.fracture&&!data.brush)return;
    o.updateWorldMatrix(true,false);
    for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
      const index=o.isInstancedMesh?i:null;
      if(index===null)m.identity();else o.getMatrixAt(i,m);
      m.premultiply(o.matrixWorld);
      if(data.lotOffset)v.fromArray(data.lotOffset).applyMatrix4(m);
      else v.setFromMatrixPosition(m);
      const distance=v.distanceTo(origin);
      if(distance>=975||data.brush&&distance>245)continue;
      const hash=Math.sin(v.x*.47+v.z*.67+seed)*7613.61,r=hash-Math.floor(hash);
      if(distance>705+270*r)continue;
      targets.push({o,index,x:v.x,y:v.y,z:v.z,when:waveArrival(distance),r,distance});
    }
  }
  function start(point,s){
    origin.copy(point);seed=s;
    scene.traverse(collect);
    villages=!!scene.getObjectByName('Villages and farmsteads');
    targets.sort((a,b)=>a.when-b.when);
  }
  function breakLot(t,age){
    const {o,index,x,y,z,r,distance}=t;
    const batch=index!==null;
    t.local=batch?new T.Matrix4():o.matrix.clone();
    if(batch)o.getMatrixAt(index,t.local);
    t.world=o.matrixWorld.clone();t.visible=o.visible;
    broken.push(t);
    o.traverse(child=>{
      if(child.isMesh)(child.userData.collapsed??=new Map()).set(index,t);
    });
    if(o.userData.brush){
      if(batch){
        m.copy(t.local);m.elements[13]-=100;
        o.setMatrixAt(index,m);o.instanceMatrix.needsUpdate=true;
      }else o.visible=false;
      return;
    }
    total++;
    const [width,depth]=o.userData.fracture;
    t.dir=Math.atan2(x-origin.x,z-origin.z);
    t.yaw=Math.atan2(m.multiplyMatrices(t.world,batch?t.local:identity).elements[8],m.elements[10]);
    t.drop=o.userData.deck?0:surfaceAt(x,z).h-y;
    t.duration=.37+.34*r;
    moving.push(t);
    // Keep a partly standing course on the sheltered edge. Shed panels
    // and rafters travel farther than masonry. Settle on the deformed ground.
    let state=Math.floor(r*4294967295);
    const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
    const c=Math.cos(t.yaw),s=Math.sin(t.yaw),force=1-distance/1060;
    const count=Math.min(105,23+Math.floor(width*depth*.065));
    for(let j=0;j<count&&rubble.count<rubble.instanceMatrix.count;j++){
      const rim=j<8,beam=!rim&&j%6===0,sheet=!rim&&!beam&&j%5===1;
      const u=width*(rim?((j%4)-1.5)*.24:random()-.5);
      const w=depth*(rim?(j<4?-.46:.46):random()-.5);
      const a=t.dir+(random()-.5)*2.1,travel=rim?0:force*(1+random()**3*16);
      const X=x+c*u+s*w,Z=z+c*w-s*u;
      const dx=travel*Math.sin(a),dz=travel*Math.cos(a);
      const end=o.userData.deck?y:surfaceAt(X+dx,Z+dz).h;
      const length=rim?width*.245:beam?4+random()*3:sheet?4+random()*2:1+3*random();
      const h=rim?.65+1.55*random()*(1-.6*force):beam?.24:sheet?.14:.43+random();
      const d=rim?.62:beam?.26:sheet?2.6:.8+2.6*random();
      const tint=beam?0x342824:sheet?(r<.5?0x65443a:0x45484b):rubbleColors[Math.floor(random()*rubbleColors.length)];
      const slot=rubble.count++;
      rubble.setColorAt(slot,color.setHex(tint).multiplyScalar(.42+.64*random()));
      pieces.push({slot,X,Z,y:y+1+random()*5,dx,dz,end:end+h*.21,
        when:t.when,duration:t.duration+(rim?0:.32+random()*.91),arc:rim?0:2+random()*7,
        length,h,d,pitch:(random()-.5)*.67,yaw:t.yaw+(rim?0:random()*4),roll:(random()-.5)*.32});
    }
    rubble.instanceColor.needsUpdate=true;
    if(age<t.when+3&&dust.length<64)dust.push(t);
  }
  function update(age){
    if(age<0)return;
    // The village worker may finish after a drop on a freshly loaded map.
    if(age>=lookup&&!villages){
      lookup=age+.5;
      const town=scene.getObjectByName('Villages and farmsteads');
      if(town){
        const start=targets.length;
        town.traverse(collect);const hedge=scene.getObjectByName('Garden hedge');
        if(hedge)collect(hedge);
        // Preserve the consumed prefix and merge newly streamed lots by arrival.
        if(start!==targets.length){
          const tail=targets.splice(cursor).sort((a,b)=>a.when-b.when);
          targets.push(...tail);
        }
        villages=true;
      }
    }
    let budget=64;
    while(cursor<targets.length&&targets[cursor].when<=age&&budget-->0)breakLot(targets[cursor++],age);
    for(let i=moving.length-1;i>=0;i--){
      const t=moving[i],{o,index,local}=t;
      const u=Math.min(1,(age-t.when)/t.duration),fall=u*u;
      local.decompose(v,q,size);
      size.y*=Math.max(.014,1-fall);
      v.y+=fall*t.drop;
      axis.set(Math.cos(t.dir),0,-Math.sin(t.dir));
      q.premultiply(scratch.quaternion.setFromAxisAngle(axis,fall*.55));
      if(index!==null){
        if(u===1)v.y-=120;
        o.setMatrixAt(index,m.compose(v,q,size));o.instanceMatrix.needsUpdate=true;
      }else{
        o.position.copy(v);o.quaternion.copy(q);o.scale.copy(size);
        if(u===1)o.visible=false;
      }
      if(u===1)moving.splice(i,1);
    }
    if(!pieces.length)return;
    for(let i=pieces.length-1;i>=0;i--){
      const p=pieces[i],u=Math.min(1,(age-p.when)/p.duration),k=u*(2-u);
      scratch.position.set(p.X+k*p.dx,p.y+(p.end-p.y)*u*u+p.arc*4*u*(1-u),p.Z+k*p.dz);
      scratch.rotation.set(p.pitch+3.1*(1-k),p.yaw,p.roll+3.1*(1-u));
      scratch.scale.set(p.length,p.h,p.d);scratch.updateMatrix();
      rubble.setMatrixAt(p.slot,scratch.matrix);
      if(u===1){pieces[i]=pieces.at(-1);pieces.pop();}
    }
    rubble.instanceMatrix.needsUpdate=true;rubble.visible=true;
    rubble.frustumCulled=pieces.length===0;
    if(rubble.frustumCulled)rubble.computeBoundingSphere();
  }
  function reset(){
    for(const {o,index,local,visible} of broken){
      if(index===null){
        local.decompose(o.position,o.quaternion,o.scale);o.visible=visible;o.updateMatrix();
      }else{o.setMatrixAt(index,local);o.instanceMatrix.needsUpdate=true;}
      o.traverse(child=>child.userData.collapsed?.delete(index));
    }
    rubble.visible=false;rubble.count=0;villages=false;
    lookup=cursor=total=broken.length=targets.length=pieces.length=dust.length=moving.length=0;
  }
  return {start,update,reset,dust,get total(){return total;}};
}
