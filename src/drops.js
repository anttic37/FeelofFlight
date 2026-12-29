import * as T from 'three';
import { assembly,paint } from './aircraft-art.js';

// Arcade effects only. A fixed animation curve, no target/damage system.
export function createDrops(scene,plane,fx,sound,surfaceAt,camera){
  const pool=[],effects=[],root=new T.Group();scene.add(root);
  const dark=paint(0x30372e),stripe=paint(0xffc845),cap=paint(0x757965);
  const {part,loft,box,finish}=assembly({group:root});
  const flashMat=new T.SpriteMaterial({map:fx.puffTexture,color:0xffae4a,toneMapped:false,
    transparent:true,blending:T.AdditiveBlending,depthWrite:false});
  // Soft, broken edge instead of a solid white hoop around the splash.
  const annulus=new T.RingGeometry(.78,1,96,6);
  const rgba=[];
  for(let i=0;i<annulus.attributes.position.count;i++){
    const a=2*Math.PI*(i%97)/96,band=Math.floor(i/97)/6;
    const alpha=Math.pow(Math.sin(Math.PI*band),2)*(.54+.24*Math.cos(9*a)+.22*Math.sin(23*a));
    const radius=.78+.22*band+.029*Math.sin(7*a)+.015*Math.sin(19*a);
    annulus.attributes.position.setXYZ(i,radius*Math.cos(a),radius*Math.sin(a),0);
    rgba.push(1,1,1,alpha);
  }
  annulus.setAttribute('color',new T.Float32BufferAttribute(rgba,4));
  const ringMat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false});
  const capacity=plane.isB52?36:12;
  for(let i=0;i<capacity;i++){
    const obj=part(root,'Drop '+i);
    loft(obj,dark,[[-1,.012,.012],[-.91,.158,.158],[-.62,.286,.286],
      [.32,.286,.286],[.86,.119,.119],[.96,.004,.004]],12);
    loft(obj,stripe,[[-.58,.29,.29],[-.49,.29,.29]],12);
    for(let j=0;j<4;j++){
      const a=j*Math.PI/2;
      box(obj,cap,.207*Math.cos(a),.207*Math.sin(a),.772,.286,.037,.585).rotation.z=a;
    }
    obj.visible=false;pool.push({obj,age:0,origin:new T.Vector3(),drift:new T.Vector3(),axis:new T.Quaternion()});
    const halo=new T.Sprite(flashMat.clone()),ring=new T.Mesh(annulus,ringMat.clone());
    ring.rotation.x=-Math.PI/2;root.add(halo,ring);halo.visible=ring.visible=false;
    effects.push({halo,ring,age:0,water:false});
  }
  finish();
  let delay=0,door=0,slot=0,hits=0,tracking=false,selected=null,after=0,request=false;
  const target=new T.Vector3(),origin=new T.Vector3(),view=new T.Vector3(),look=new T.Vector3();
  const base=new T.Vector3(),baseQ=new T.Quaternion();
  let mix=0;
  function reset(){
    for(const p of pool)p.obj.visible=false;
    for(const e of effects)e.halo.visible=e.ring.visible=false;
    slot=hits=delay=door=mix=after=0;selected=null;tracking=request=false;
    for(const {door:d} of plane.doors)d.rotation.z=0;
  }
  function update(dt,phys,held,abandoned){
    const live=!abandoned&&!phys.crashed&&!phys.grounded;
    const active=live&&(held||request);
    delay=Math.max(0,delay-dt);
    if(!live)request=false;
    door=T.MathUtils.damp(door,active||delay>.07?1:0,active?12:5,dt);
    if(!phys.crashed)for(const {door:d,s} of plane.doors)d.rotation.z=s*door*1.34;
    if(active&&door>.69&&!delay){
      const p=pool[slot%pool.length];
      if(!p.obj.visible){
        p.age=0;p.obj.visible=true;
        p.origin.set(slot%2 ? .34:-.34,plane.isB52?-2.65:-2.14,plane.isB52?(slot%6-2.5)*1.21-.7:-.34).applyQuaternion(phys.quat).add(phys.pos);
        p.axis.copy(phys.quat);p.drift.copy(phys.vel);
        slot++;delay=plane.isB52?.29:.54;request=false;
        if(!selected||!selected.obj.visible&&after<=0)selected=p;
        sound.cue('drop');
      }
    }
    for(const p of pool)if(p.obj.visible){
      p.age+=dt;
      const t=p.age;
      p.obj.position.copy(p.origin).addScaledVector(p.drift,1.8*(1-Math.exp(-t/1.8)));
      p.obj.position.y-=12*t+16*t*t;
      p.obj.quaternion.copy(p.axis);p.obj.rotateX(-1.41*(1-Math.exp(-t)));p.obj.rotateZ(t*1.7);
      const q=p.obj.position,surface=surfaceAt(q.x,q.z),ground=Math.max(0,surface.h);
      if(q.y<=ground||t>(plane.isB52?34:13)){
        p.obj.visible=false;
        if(q.y<=ground){
          q.y=ground+.47;
          const e=effects[hits++%effects.length];
          e.age=0;e.water=surface.type==='water';e.halo.visible=e.ring.visible=true;
          e.halo.position.copy(q);e.halo.position.y+=e.water?2:4.7;
          e.halo.material.color.setHex(e.water?0xd4faff:0xffa238);
          e.ring.position.copy(q);e.ring.material.color.setHex(e.water?0xe8ffff:0xe9c884);
          fx.burstAt(q,surface.type);
          sound.cue(e.water?'splash':'boom',camera.position.distanceTo(q));
        }
        if(p===selected)after=1.04;
      }
    }
    after=Math.max(0,after-dt);
    for(const e of effects)if(e.ring.visible){
      const t=e.age+=dt;
      e.halo.scale.setScalar(19+48*t);
      e.halo.material.opacity=Math.max(0,1-t*2.35)*(e.water ? .7:2.9);
      e.halo.visible=t<.44;
      e.ring.scale.setScalar(1+27*Math.sqrt(t));
      e.ring.material.opacity=Math.max(0,1-t/1.42)*(e.water ? .72:.25);
      e.ring.visible=t<1.42;
    }
    if(selected&&!selected.obj.visible&&after<=0)selected=pool.find(p=>p.obj.visible)||null;
  }
  // Optional cutaway. No effect on aircraft steering.
  function follow(dt){
    if(!mix&&(!tracking||!selected))return;
    mix=T.MathUtils.damp(mix,tracking&&selected?1:0,7,dt);
    if(mix<.001){mix=0;return;}
    base.copy(camera.position);baseQ.copy(camera.quaternion);
    if(selected){
      target.copy(selected.obj.position);
      origin.set(15,18,24).applyQuaternion(selected.axis);
      origin.y=Math.max(18,origin.y);
      view.copy(target).add(origin);
      view.y=Math.max(view.y,surfaceAt(view.x,view.z).h+4);
      look.copy(target);look.y+=selected.obj.visible?-5:5;
    }
    camera.position.copy(view);camera.up.set(0,1,0);camera.lookAt(look);
    camera.quaternion.slerp(baseQ,1-mix);camera.position.lerp(base,1-mix);
  }
  return {reset,update,follow,get following(){return mix>0;},tap(){request=true;},toggle(){return tracking=!tracking;},
    stats:()=>({released:slot,hits,air:pool.filter(p=>p.obj.visible).length,door,tracking})};
}
