import * as THREE from 'three';
import { crashContact } from './crash-contact.js';
import { SURFACE_TINT } from './atmosphere.js';

// Fixed pools: two draw calls regardless of crash count; reset reuses all buffers.
export function createCrashFX(scene) {
  const CHIP_COUNT=96, SPARK_COUNT=160;
  const chips = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({color:0x858b91,metalness:.65,roughness:.5}),CHIP_COUNT);
  chips.name='Crash metal fragments';chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);chips.frustumCulled=false;
  const positions=new Float32Array(SPARK_COUNT*6),colors=new Float32Array(SPARK_COUNT*6);
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3).setUsage(THREE.DynamicDrawUsage));
  const sparks=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
  sparks.name='Crash contact sparks';sparks.frustumCulled=false;sparks.renderOrder=6;
  scene.add(chips,sparks);
  const paint=new THREE.Color();
  chips.setColorAt(0,paint);chips.instanceColor.setUsage(THREE.DynamicDrawUsage);
  const make=()=>({p:new THREE.Vector3(),v:new THREE.Vector3(),life:0,age:0,probeIn:0,floor:0,water:false});
  const fragments=Array.from({length:CHIP_COUNT},()=>({...make(),q:new THREE.Quaternion(),axis:new THREE.Vector3(),size:new THREE.Vector3(),spin:0}));
  const streaks=Array.from({length:SPARK_COUNT},make),dummy=new THREE.Object3D();
  let ci=0,si=0,scrape=0,active=false,totalChips=0,totalSparks=0;
  function reset(){for(const p of [...fragments,...streaks])p.life=0;active=false;scrape=0;chips.visible=sparks.visible=false;totalChips=totalSparks=0;}
  function spark(point,velocity,normal,energy=1){
    const p=streaks[si++%SPARK_COUNT];
    p.p.copy(point).addScaledVector(normal,.06);
    p.v.copy(velocity).multiplyScalar(.14+Math.random()*.52);
    p.v.x+=(Math.random()-.5)*15*energy;p.v.z+=(Math.random()-.5)*15*energy;
    p.v.addScaledVector(normal,-p.v.dot(normal)+.6+Math.random()**2*9*energy);
    p.age=0;p.probeIn=0;p.drop=false;p.heat=energy*(.52+Math.random()*.48);
    p.life=.105+Math.random()*.55*p.heat;totalSparks++;
  }
  // Fine ballistic spray shares the streak buffer. A drop lands back on
  // the source water plane, with no terrain query needed per drop.
  function spray(point,velocity,k){
    for(let i=0;i<38+90*k;i++){
      const p=streaks[si++%SPARK_COUNT],a=i*2.4,r=2+Math.random()*(4+9*k);
      const rise=1.6+Math.random()**1.5*(5+11*k),carry=.03+.18*Math.random();
      p.drop=true;p.age=0;p.life=rise*2/9.81;p.level=point.y;
      p.p.copy(point);p.p.y+=.074;
      p.v.set(Math.cos(a)*r+velocity.x*carry,rise,Math.sin(a)*r+velocity.z*carry);
      p.heat=.11+.51*Math.random();
    }
  }
  function impact(contact,severity){
    if(!contact || contact.gap>1.5)return;
    active=true;
    const count=Math.min(24,Math.max(2,Math.round(severity*.6)));
    if(contact.type==='water')spray(contact.point,contact.velocity,Math.min(1,severity/30));
    for(let i=0;i<count;i++){
      const p=fragments[ci++%CHIP_COUNT];p.p.copy(contact.point);p.v.copy(contact.velocity).multiplyScalar(.55+Math.random()*.3);
      p.v.addScaledVector(contact.normal,-p.v.dot(contact.normal)+1+Math.min(10,severity*.24)*Math.random());
      p.shade=contact.type==='wood'?0xc89769:i%4===0?0x545e72:i%4===1?0x939598:0xffffff;
      p.v.x+=(Math.random()-.5)*3;p.v.z+=(Math.random()-.5)*3;
      p.resting=false;p.probeIn=0;p.age=0;p.life=contact.type==='water'?1.3:8+Math.random()*5;
      const strip=contact.type==='wood'||i%3===0;
      p.size.set(strip?.035+.056*Math.random():.11+Math.random()*.24,.015+Math.random()*.04,
        strip?.27+Math.random()*.42:.08+Math.random()*.22);
      p.axis.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize();p.spin=3+Math.random()*8;p.q.identity();totalChips++;
    }
    const heat=Math.min(1,.21+severity/39);
    if(['runway','structure','rock'].includes(contact.type))for(let i=0;i<count*3;i++)spark(contact.point,contact.velocity,contact.normal,heat);
  }
  const rotation=new THREE.Quaternion();
  // Recheck cosmetic particles at most every 75 ms in free flight.
  // At ground level, sample again as soon as they move 15 cm.
  function particleFloor(p,phys,dt){
    p.probeIn-=dt;
    if(p.probeIn>0)return;
    const s=phys.surfaceAt(p.p.x,p.p.z);
    p.water=s.type==='water';p.floor=p.water?Math.max(0,s.h):s.h;
    const clearance=Math.max(0,p.p.y-p.floor-.2);
    p.probeIn=Math.min(.075,(.15+.45*clearance)/(1+p.v.length()));
  }
  function update(dt,phys,groundFire){
    if(!phys.crashed){if(active)reset();return;}
    if(active && phys.grounded && phys.speed>3 && !phys.wreckSettled){
      const contact=crashContact(phys);
      groundFire.scrape(contact);
      if(contact.gap<.5 && contact.type==='runway'){
        active=true;scrape+=dt*Math.min(100,phys.speed*2);
        while(scrape>=1){scrape--;spark(contact.point,phys.vel,contact.normal,Math.min(1,phys.speed/45));}
      }else scrape=0;
    }
    if(!active)return;
    let nc=0,ns=0;
    for(let i=0;i<CHIP_COUNT;i++){
      const p=fragments[i];p.age+=dt;
      if(p.age<p.life){
        if(!p.resting){
          p.v.multiplyScalar(Math.exp(-dt*.46));p.v.y-=9.81*dt;p.p.addScaledVector(p.v,dt);
          particleFloor(p,phys,dt);
          const water=p.water,floor=p.floor+(water?-.21:.04);
          if(p.p.y<floor){
            const loss=Math.exp(-dt*(water?5:3));
            p.p.y=floor;p.v.y=water?0:Math.abs(p.v.y)*.18;p.v.x*=loss;p.v.z*=loss;p.spin*=Math.exp(-dt*4);
            p.resting=p.v.lengthSq()<.05&&p.spin<.2;
          }
          p.q.premultiply(rotation.setFromAxisAngle(p.axis,p.spin*dt));
        }
        dummy.position.copy(p.p);dummy.quaternion.copy(p.q);dummy.scale.copy(p.size).multiplyScalar(Math.min(1,(p.life-p.age)*2));
        dummy.updateMatrix();chips.setMatrixAt(nc,dummy.matrix);
        chips.setColorAt(nc++,paint.setHex(p.shade));
      }
    }
    for(let i=0;i<SPARK_COUNT;i++){
      const p=streaks[i],o=ns*6;p.age+=dt;
      if(p.age<p.life){
        if(p.drop){
          const drag=Math.exp(-dt*.84);
          p.v.x*=drag;p.v.z*=drag;p.v.y-=9.81*dt;p.p.addScaledVector(p.v,dt);
          if(p.p.y<p.level){p.life=0;continue;}
          p.p.toArray(positions,o);
          const tail=Math.min(p.age,.018);
          positions[o+3]=p.p.x-p.v.x*tail;positions[o+4]=Math.max(p.level,p.p.y-p.v.y*tail);positions[o+5]=p.p.z-p.v.z*tail;
          const glow=p.heat*(1-p.age/p.life);
          colors[o]=SURFACE_TINT.r*glow*.76;colors[o+1]=SURFACE_TINT.g*glow*.91;colors[o+2]=SURFACE_TINT.b*glow;
          colors[o+3]=colors[o+4]=colors[o+5]=0;ns++;
          continue;
        }
        p.v.multiplyScalar(Math.exp(-dt*1.65));p.v.y-=14*dt;p.p.addScaledVector(p.v,dt);
        particleFloor(p,phys,dt);
        const floor=p.floor+.03;
        if(p.water&&p.p.y<=Math.max(.05,floor)){p.life=0;continue;}
        if(p.p.y<floor){p.p.y=floor;p.v.y=Math.abs(p.v.y)*.31;p.life=Math.min(p.life,p.age+.09);}
        p.p.toArray(positions,o);
        const tail=Math.min(p.age,.012+.026*p.heat);
        positions[o+3]=p.p.x-p.v.x*tail;positions[o+4]=Math.max(floor,p.p.y-p.v.y*tail);positions[o+5]=p.p.z-p.v.z*tail;
        const t=1-p.age/p.life,glow=3.7*t*t*p.heat;
        colors[o]=glow;colors[o+1]=glow*t*.54;colors[o+2]=glow*t*t*.14;
        colors[o+3]=glow*.084;colors[o+4]=glow*.009;colors[o+5]=0;ns++;
      }
    }
    chips.count=nc;geo.setDrawRange(0,ns*2);
    chips.visible=nc>0;sparks.visible=ns>0;active=nc+ns>0;
    if(nc)chips.instanceMatrix.needsUpdate=chips.instanceColor.needsUpdate=true;
    if(ns)geo.attributes.position.needsUpdate=geo.attributes.color.needsUpdate=true;
  }
  reset();
  return {impact,update,reset,stats:()=>({chips:fragments.filter(p=>p.age<p.life).length,
    sparks:streaks.filter(p=>!p.drop&&p.age<p.life).length,drops:streaks.filter(p=>p.drop&&p.age<p.life).length,totalChips,totalSparks})};
}
