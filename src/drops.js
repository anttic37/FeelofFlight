import * as T from 'three';
import { assembly,paint } from './aircraft-art.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBlast } from './bomb-blast.js';

// Build one coloured model for the entire stream.
function rack(root,capacity){
  const prototype=new T.Group();
  const {loft,box}=assembly({group:prototype});
  const dark=paint(0x30372e),stripe=paint(0xffc845),cap=paint(0x757965);
  loft(prototype,dark,[[-1,.012,.012],[-.91,.158,.158],[-.62,.286,.286],
    [.32,.286,.286],[.86,.119,.119],[.96,.004,.004]],12);
  loft(prototype,stripe,[[-.58,.29,.29],[-.49,.29,.29]],12);
  for(let j=0;j<4;j++){
    const a=j*Math.PI/2;
    box(prototype,cap,.207*Math.cos(a),.207*Math.sin(a),.772,.286,.037,.585).rotation.z=a;
  }
  const parts=prototype.children.map(mesh=>{
    mesh.updateMatrix();
    const g=mesh.geometry.toNonIndexed().applyMatrix4(mesh.matrix);
    const colors=new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
    const c=mesh.material.color;
    for(let i=0;i<colors.count;i++)colors.setXYZ(i,c.r,c.g,c.b);
    return g.setAttribute('color',colors);
  });
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.52,metalness:.28});
  const batch=new T.InstancedMesh(mergeGeometries(parts),mat,capacity);
  batch.name='Bomb stream';
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
  batch.frustumCulled=false;
  batch.castShadow=batch.receiveShadow=true;
  batch.count=0;root.add(batch);
  return batch;
}

// Arcade effects only. A fixed animation curve, no target/damage system.
export function createDrops(scene,plane,fx,sound,surfaceAt,camera){
  const heavy=plane.isB52,capacity=heavy?108:36,interval=heavy?.085:.205;
  const root=new T.Group();scene.add(root);
  const batch=rack(root,capacity),blast=createBlast(root,heavy);
  const pool=Array.from({length:capacity},()=>({
    obj:new T.Object3D(),age:0,origin:new T.Vector3(),drift:new T.Vector3(),axis:new T.Quaternion()
  }));
  for(const p of pool)p.obj.visible=false;
  let delay=0,door=0,slot=0,hits=0,tracking=false,selected=null,after=0,request=false;
  const target=new T.Vector3(),origin=new T.Vector3(),view=new T.Vector3(),look=new T.Vector3();
  const base=new T.Vector3(),baseQ=new T.Quaternion(),impact=new T.Vector3(),axis=new T.Quaternion();
  let mix=0,air=0;
  const front=new T.Vector3(),linger=heavy?2.45:1.35;
  function reset(){
    for(const p of pool)p.obj.visible=false;
    blast.reset();batch.count=0;batch.visible=false;
    air=slot=hits=delay=door=mix=after=0;selected=null;tracking=request=false;
    for(const {door:d} of plane.doors)d.rotation.z=0;
  }
  function update(dt,phys,held,abandoned){
    const live=!abandoned&&!phys.crashed&&!phys.grounded;
    const active=live&&(held||request);
    if(!live)request=false;
    door=T.MathUtils.damp(door,active||delay>.07?1:0,active?12:5,dt);
    if(!phys.crashed)for(const {door:d,s} of plane.doors)d.rotation.z=s*door*1.34;
    // Keep fractional time across frames. No catch-up salvo after idling.
    delay-=dt;
    if(!active||door<=.69)delay=Math.max(0,delay);
    else while(delay<=0){
      if(air===capacity){delay=0;break;}
      const p=pool[slot%capacity].obj.visible?pool.find(p=>!p.obj.visible):pool[slot%capacity];
      p.age=-dt-delay;p.obj.visible=true;
      const side=slot%2?1:-1;
      p.origin.set(side*.34,heavy?-2.65:-2.14,heavy?(Math.floor(slot/2)%6-2.5)*1.21-.7:-.34)
        .applyQuaternion(phys.quat).add(phys.pos).addScaledVector(phys.vel,delay);
      p.axis.copy(phys.quat);
      // Fan out the alternating rows once clear of the doors.
      p.drift.set(side*(heavy?5.8:2.7)*(1+.39*Math.sin(slot*2.7)),0,0)
        .applyQuaternion(phys.quat).add(phys.vel);
      slot++;air++;delay+=interval;request=false;
      if(!selected&&after<=0)selected=p;
      sound.cue('drop',0,heavy?.65:.85);
      if(!held)break;
    }
    let count=0;
    if(air)for(const p of pool)if(p.obj.visible){
      const t=p.age+=dt;
      p.obj.position.copy(p.origin).addScaledVector(p.drift,1.8*(1-Math.exp(-t/1.8)));
      p.obj.position.y-=12*t+16*t*t;
      p.obj.quaternion.copy(p.axis);p.obj.rotateX(-1.41*(1-Math.exp(-t)));p.obj.rotateZ(t*1.7);
      const q=p.obj.position;
      // The island lies below 2 km. Avoid expensive terrain samples aloft.
      const surface=q.y<2000?surfaceAt(q.x,q.z):null;
      if(surface&&q.y<=Math.max(0,surface.h)){
        p.obj.visible=false;air--;hits++;
        q.y=Math.max(0,surface.h)+.47;
        const water=surface.type==='water';
        blast.hit(q,water);
        if(!heavy)fx.burstAt(q,surface.type);
        const listener=tracking&&mix>.8?view:camera.position;
        sound.cue(water?'splash':heavy?'thunder':'boom',listener.distanceTo(q),water&&heavy?.84:1);
        if(p===selected){
          impact.copy(q);front.copy(q);axis.copy(p.axis);selected=null;
          after=linger;
        }else if(after>0&&front.distanceToSquared(q)<130*130){
          // Stay with a continuous string. Separate passes get a new cut.
          front.copy(q);after=linger;
        }
      }else{
        p.obj.updateMatrix();
        batch.setMatrixAt(count++,p.obj.matrix);
      }
    }
    batch.count=count;batch.visible=count>0;
    if(count)batch.instanceMatrix.needsUpdate=true;
    blast.update(dt,phys.wind,tracking&&mix>.8?view:camera.position);
    if(after>0)impact.lerp(front,1-Math.exp(-dt*3.1));
    after=Math.max(0,after-dt);
    if(!selected&&after<=0&&air){
      for(const p of pool)if(p.obj.visible&&(!selected||p.age>selected.age))selected=p;
    }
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
      view.copy(target).add(origin);
      view.y=Math.max(view.y,surfaceAt(view.x,view.z).h+4);
      look.copy(target);look.y+=-5+pull*19;
    }
    camera.position.copy(view);camera.up.set(0,1,0);camera.lookAt(look);
    camera.quaternion.slerp(baseQ,1-mix);camera.position.lerp(base,1-mix);
  }
  return {reset,update,follow,root,get following(){return mix>0;},get focus(){return look;},
    tap(){request=true;},toggle(){return tracking=!tracking;},
    stats:()=>({released:slot,hits,air,capacity,door,tracking})};
}
