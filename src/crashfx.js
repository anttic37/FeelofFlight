import * as THREE from 'three';
import { crashContact } from './crash-contact.js';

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
  sparks.name='Crash contact sparks';sparks.frustumCulled=false;
  scene.add(chips,sparks);
  const make=()=>({p:new THREE.Vector3(),v:new THREE.Vector3(),life:0,age:0});
  const fragments=Array.from({length:CHIP_COUNT},()=>({...make(),q:new THREE.Quaternion(),axis:new THREE.Vector3(),size:new THREE.Vector3(),spin:0}));
  const streaks=Array.from({length:SPARK_COUNT},make),dummy=new THREE.Object3D();
  let ci=0,si=0,scrape=0,active=false,totalChips=0,totalSparks=0;
  function reset(){for(const p of [...fragments,...streaks])p.life=0;active=false;scrape=0;chips.visible=sparks.visible=false;totalChips=totalSparks=0;}
  function spark(point,velocity,normal){
    const p=streaks[si++%SPARK_COUNT];p.p.copy(point);p.v.copy(velocity).multiplyScalar(.3+Math.random()*.35);
    p.v.addScaledVector(normal,1+Math.random()*4);p.v.x+=(Math.random()-.5)*7;p.v.z+=(Math.random()-.5)*7;
    p.age=0;p.life=.15+Math.random()*.45;totalSparks++;
  }
  function impact(contact,severity){
    if(!contact || contact.gap>1.5)return;
    active=true;
    const count=Math.min(24,Math.max(2,Math.round(severity*.6)));
    for(let i=0;i<count;i++){
      const p=fragments[ci++%CHIP_COUNT];p.p.copy(contact.point);p.v.copy(contact.velocity).multiplyScalar(.55+Math.random()*.3);
      p.v.addScaledVector(contact.normal,Math.min(6,1+severity*.1)*Math.random());
      p.v.x+=(Math.random()-.5)*3;p.v.z+=(Math.random()-.5)*3;
      p.age=0;p.life=8+Math.random()*5;p.size.set(.06+Math.random()*.23,.015+Math.random()*.04,.1+Math.random()*.28);
      p.axis.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize();p.spin=3+Math.random()*8;p.q.identity();totalChips++;
    }
    if(['runway','structure','rock'].includes(contact.type))for(let i=0;i<count*3;i++)spark(contact.point,contact.velocity,contact.normal);
  }
  const rotation=new THREE.Quaternion();
  function update(dt,phys){
    if(!phys.crashed){if(active)reset();return;}
    if(phys.grounded && phys.speed>3 && !phys.wreckSettled){
      const contact=crashContact(phys);
      if(contact.gap<.5 && contact.type==='runway'){
        active=true;scrape+=dt*Math.min(100,phys.speed*2);
        while(scrape>=1){scrape--;spark(contact.point,phys.vel,contact.normal);}
      }else scrape=0;
    }
    if(!active)return;
    let nc=0,ns=0;
    for(let i=0;i<CHIP_COUNT;i++){
      const p=fragments[i];p.age+=dt;
      if(p.age<p.life){
        p.v.y-=9.81*dt;p.p.addScaledVector(p.v,dt);
        const s=phys.surfaceAt(p.p.x,p.p.z),water=s.type==='water',floor=(water?-.25:s.h)+.04;
        if(p.p.y<floor){p.p.y=floor;p.v.y=water?0:Math.abs(p.v.y)*.18;p.v.x*=Math.exp(-dt*(water?5:3));p.v.z*=Math.exp(-dt*(water?5:3));p.spin*=Math.exp(-dt*4);}
        p.q.premultiply(rotation.setFromAxisAngle(p.axis,p.spin*dt));
        dummy.position.copy(p.p);dummy.quaternion.copy(p.q);dummy.scale.copy(p.size).multiplyScalar(Math.min(1,(p.life-p.age)*2));nc++;
      }else dummy.scale.setScalar(0);
      dummy.updateMatrix();chips.setMatrixAt(i,dummy.matrix);
    }
    for(let i=0;i<SPARK_COUNT;i++){
      const p=streaks[i],o=i*6;p.age+=dt;
      if(p.age<p.life){
        p.v.y-=9.81*dt;p.p.addScaledVector(p.v,dt);
        positions.set([p.p.x,p.p.y,p.p.z,p.p.x-p.v.x*.018,p.p.y-p.v.y*.018,p.p.z-p.v.z*.018],o);
        const glow=6*(1-p.age/p.life);colors.set([glow,glow*.5,glow*.08,glow*.3,glow*.08,0],o);ns++;
      }else{positions.fill(0,o,o+6);colors.fill(0,o,o+6);}
    }
    chips.visible=nc>0;sparks.visible=ns>0;chips.instanceMatrix.needsUpdate=true;
    geo.attributes.position.needsUpdate=true;geo.attributes.color.needsUpdate=true;
  }
  reset();
  return {impact,update,reset,stats:()=>({chips:fragments.filter(p=>p.age<p.life).length,sparks:streaks.filter(p=>p.age<p.life).length,totalChips,totalSparks})};
}
