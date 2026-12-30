import * as THREE from 'three';
import {addNear} from './near-air.js';
import {clearWaterFX,advanceWaterFX,strikeWater,rotorFX} from './water-disturbance.js';
import { createCrashFX } from './crashfx.js';
import { createGroundFire } from './ground-fire.js';
import { SURFACE_TINT } from './atmosphere.js';

// Pooled ground-contact puffs: touchdown bursts + rolling dust. Normal
// blending (smoke/dust must read solid, not glowy), soft radial canvas
// sprite, fixed pool recycled round-robin — zero allocation at runtime.

const POOL = 200, FLAME_POOL = 40;
const COL_FLAME = new THREE.Color(1.0, 0.61, 0.19);
const COL_SMOKE = new THREE.Color(0xd3d3cd); // grey-white, runway
const COL_DUST = new THREE.Color(0xb29062);  // sandy-brown, grass
const COL_SPRAY = new THREE.Color(0xe4f1f4); // pale, water
const COL_EXHAUST = new THREE.Color(0x4a4844); // dark, oily — engine smoke, not dust

function makePuffTexture(exhaust=false) {
  const c=document.createElement('canvas');
  c.width=c.height=128;
  const g=c.getContext('2d');
  // Soft lobes with smaller eddies around the rim, generated once.
  for(let i=0;i<48;i++){
    const a=2.4*i,r=Math.sqrt(i/48)*36,x=64+Math.cos(a)*r,y=64+Math.sin(a)*r;
    const size=40-r*.64+7*Math.sin(i*17);
    const grad=g.createRadialGradient(x,y,0,x,y,size);
    grad.addColorStop(0,'rgba(255,255,255,.27)');
    grad.addColorStop(.58,'rgba(255,255,255,.071)');
    grad.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=grad;g.fillRect(0,0,128,128);
  }
  // Feather the particle footprint and break up the dense centre.
  const pixels=g.getImageData(0,0,128,128);
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    const i=4*(y*128+x)+3,d=Math.hypot(x-64,y-64)/64;
    const swirl=Math.sin(.14*x+.65*Math.sin(y*.36))*Math.cos(.12*y+1.6*Math.cos(.18*x));
    const folds=.54+.31*swirl+.24*Math.sin(.28*x+Math.sin(y*.34)*2)*Math.cos(.22*y)
      +.15*Math.sin(.72*y+.3*x)*Math.cos(.62*x);
    pixels.data[i]=exhaust
      ? 240*(.83+.28*folds)*Math.exp(-d*d*4.7)*(1-Math.min(d,1)**4)
      : pixels.data[i]*folds*Math.exp(-d*d*2.65);
  }
  g.putImageData(pixels,0,0);
  return new THREE.CanvasTexture(c);
}

// A compact stream of billboards for each blend mode. World-space centres
// keep fog correct and the camera-facing corners are expanded in view space.
function puffBatch(group,tex,size,additive,exhaust=false){
  const geo=new THREE.InstancedBufferGeometry();
  const quad=new THREE.PlaneGeometry(1,1);
  geo.setIndex(quad.index);
  for(const name in quad.attributes)geo.setAttribute(name,quad.attributes[name]);
  const stream=(name,n)=>{
    const attr=new THREE.InstancedBufferAttribute(new Float32Array(size*n),n);
    geo.setAttribute(name,attr.setUsage(THREE.DynamicDrawUsage));
    return attr;
  };
  const centre=stream('aCentre',3),scale=stream('aSize',2),rgba=stream('aTint',4),motion=stream('aMotion',3);
  const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,
    blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,toneMapped:!additive});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec3 aCentre; attribute vec3 aMotion; attribute vec2 aSize; attribute vec4 aTint; varying vec4 vTint;\n'+shader.vertexShader
      .replace('#include <project_vertex>',`
        vec4 mvPosition=modelViewMatrix*vec4(aCentre,1.);
        vec2 axis=(mat3(modelViewMatrix)*aMotion).xy;
        float len=length(axis);
        vec2 stretch=axis/max(len,.0001);
        vec2 offset=mat2(aSize.x,aSize.y,-aSize.y,aSize.x)*position.xy;
        offset+=stretch*dot(offset,stretch)*min(1.85,len);
        mvPosition.xy+=offset;
        gl_Position=projectionMatrix*mvPosition;
        vTint=aTint;
        vTint.a*=smoothstep(.15,.55+length(aSize)*.5,-mvPosition.z);
        ${exhaust?'vTint.a*=1.-smoothstep(100.,310.,length(mvPosition.xyz));':''}`);
    shader.fragmentShader='varying vec4 vTint;\n'+shader.fragmentShader
      .replace('#include <color_fragment>','diffuseColor*=vTint;');
  };
  mat.customProgramCacheKey=()=>exhaust?'engine-puff-1':'contact-puff-1';
  const mesh=new THREE.Mesh(geo,mat);
  mesh.name=additive?'Exhaust flames':'Dust, smoke and spray';
  mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=additive?6:5;group.add(mesh);
  const pool=Array.from({length:size},()=>({visible:false,position:new THREE.Vector3(),
    scale:new THREE.Vector3(),material:{rotation:0,opacity:0,color:new THREE.Color()}}));
  const streams=[centre,scale,rgba,motion];
  function upload(velocities,ballistic,flow){
    let n=0;
    for(let i=0;i<pool.length;i++){
      const s=pool[i];
      if(!s.visible)continue;
      if(s.material.opacity<.002){s.visible=false;continue;}
      const stretch=flow ? .046 : additive ? .034 : ballistic[i] ? .067 : .023;
      motion.setXYZ(n,(velocities[3*i]-(flow?.x||0))*stretch,
        (velocities[3*i+1]-(flow?.y||0))*stretch,(velocities[3*i+2]-(flow?.z||0))*stretch);
      const p=s.position,{rotation:a,color:c,opacity:o}=s.material;
      centre.setXYZ(n,p.x,p.y,p.z);scale.setXY(n,s.scale.x*Math.cos(a),s.scale.x*Math.sin(a));
      rgba.setXYZW(n++,c.r,c.g,c.b,o);
    }
    mesh.visible=n>0;geo.instanceCount=n;
    if(n)for(const attr of streams){
      attr.clearUpdateRanges();
      if(n<pool.length*.75)attr.addUpdateRange(0,n*attr.itemSize);
      attr.needsUpdate=true;
    }
  }
  return {pool,upload,mesh};
}

// Exhaust has its own budget so a low pass never evicts the ground spray.
function engineWake(group,bomber){
  const nullFlow=new THREE.Vector3();
  const count=bomber?576:152,batch=puffBatch(group,makePuffTexture(true),count,false,true);
  batch.mesh.name='Engine wake';
  addNear(group,batch.mesh);
  const velocity=new Float32Array(count*3);
  const radial=new THREE.Color(0x363739),turbine=new THREE.Color(bomber?0x27272b:0x47515b);
  let next=0,active=false;
  const vapour=new THREE.Color(0xdce9fc),oil=new THREE.Color(0x8999af);
  function emit(p,v,lag,load,jet,scale=1,cold=0,rotor=false){
    active=true;
    const i=next;
    next=(next+1)%count;
    const s=batch.pool[i];
    s.visible=true;s.position.copy(p);
    s.age=lag;s.life=(jet?.45:.54)*Math.sqrt(scale)+Math.min(1,load)*.27;
    s.opacity=load*(jet?.37:.56);
    s.initial=(jet?1.64:1.04)*scale;s.growth=(jet?4.55:3.85)*(.9+.2*Math.random())*scale;
    s.material.color.copy(rotor?oil:jet?turbine:radial).multiply(SURFACE_TINT);
    if(rotor){
      s.life+=.29;
      s.growth*=1.53;
    }
    s.cold=cold;
    if(cold){
      s.life+=cold*.92;
      s.growth+=cold*9;
    }
    if(bomber){
      s.life=1.27+.54*cold;
      s.initial=1.67;
      s.growth=(7.1+4*cold)*(.84+.32*Math.random());
      s.opacity=load;
    }
    s.material.rotation=Math.random()*6.28;
    v.toArray(velocity,i*3);
  }
  function update(dt,phys){
    if(!active)return;
    const loss=Math.exp(-dt*1.76);
    const rotorFloor=phys.isHeli?phys.pos.y-phys.altitude+.09:0;
    const downwash=phys.isHeli&&!phys.crashed?4+phys.throttle*15:0;
    for(let i=0;i<count;i++){
      const s=batch.pool[i];
      if(!s.visible)continue;
      s.age+=dt;
      if(s.age>=s.life){s.visible=false;continue;}
      const j=i*3,u=s.age/s.life;
      s.position.x+=velocity[j]*dt;s.position.y+=velocity[j+1]*dt;s.position.z+=velocity[j+2]*dt;
      velocity[j]=velocity[j]*loss+(phys.wind?.x||0)*(1-loss);
      velocity[j+1]=velocity[j+1]*loss+dt*1.35;
      velocity[j+2]=velocity[j+2]*loss+(phys.wind?.z||0)*(1-loss);
      if(phys.isHeli){
        velocity[j+1]-=downwash*(1-u)*dt;
        if(s.position.y<rotorFloor){s.position.y=rotorFloor;velocity[j+1]=.24;}
      }
      s.scale.x=s.initial+s.growth*u;
      // Condensation forms downstream, behind the darker hot exhaust.
      if(s.cold){
        const k=s.cold*THREE.MathUtils.smoothstep(s.age,.09,.43);
        s.material.color.copy(turbine).lerp(vapour,k).multiply(SURFACE_TINT);
      }
      s.material.rotation+=dt*(i%2?.91:-.86);
      s.material.opacity=s.opacity*(1-u)**1.24;
    }
    batch.upload(velocity,null,phys.attached?nullFlow:phys.vel);
    active=batch.mesh.visible;
  }
  function reset(){
    for(const s of batch.pool)s.visible=false;
    batch.mesh.visible=active=false;next=0;
  }
  return {emit,update,reset};
}

// A single instanced exposure for all hubs. The actual blades stay in
// the aircraft rig and the blurred sweep never enters collision geometry.
function propBlur(group,hubs,plane){
  const flyer=!!plane.props,blades=flyer?2:plane.engines?3:4;
  const radius=flyer?1.295:plane.engines?1.835:1.702;
  const c=document.createElement('canvas');c.width=c.height=256;
  const ctx=c.getContext('2d'),im=ctx.createImageData(256,256);
  const tint=flyer?[102,67,37]:[23,29,39],tips=[211,161,72];
  for(let i=0;i<256*256;i++){
    const x=(i%256-127.5)/128,y=((i>>8)-127.5)/128,r=Math.hypot(x,y);
    if(r>1)continue;
    const phase=blades*(Math.atan2(y,x)-.11*r);
    const sweep=Math.pow(.5+.5*Math.cos(phase),3);
    const edge=flyer?0:THREE.MathUtils.smoothstep(r,.92,.975)*(.45+.55*sweep);
    for(let n=0;n<3;n++)im.data[i*4+n]=tint[n]*(1-edge)+tips[n]*edge;
    im.data[i*4+3]=(44+96*sweep)*THREE.MathUtils.smoothstep(r,.13,.34)
      *(1-THREE.MathUtils.smoothstep(r,.936,1));
  }
  ctx.putImageData(im,0,0);
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
  const mat=new THREE.MeshBasicMaterial({map,transparent:true,side:THREE.DoubleSide,
    forceSinglePass:true,depthWrite:false});
  const disks=new THREE.InstancedMesh(new THREE.PlaneGeometry(radius*2,radius*2),mat,hubs.length);
  disks.name='Propeller exposure';disks.visible=false;disks.frustumCulled=false;
  addNear(group,disks);
  const transform=new THREE.Matrix4();
  // Fade only blades. The spinner, hub and shaft remain solid. Preserve
  // shared paint elsewhere, and restore the intact blades before breakup.
  const props=hubs.map((hub,i)=>{
    const copies=new Map(),moving=[];
    hub.traverse(o=>{
      if(!o.isMesh||!(hub.bladeMaterials?.includes(o.material)||o.name.includes('cuffed_airfoil_blade')))return;
      if(!copies.has(o.material)){
        const m=o.material.clone();
        m.transparent=true;m.depthWrite=false;m.forceSinglePass=true;
        copies.set(o.material,m);
      }
      moving.push({o,solid:o.material,blur:copies.get(o.material)});
    });
    return {hub,moving,drive:plane.engines?.[i]};
  });
  // Each engine coasts down independently. Keep the four exposures in one draw.
  const exposure=new THREE.InstancedBufferAttribute(new Float32Array(hubs.length),1);
  disks.geometry.setAttribute('exposure',exposure);
  mat.opacity=flyer?.68:.88;
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float exposure; varying float vExposure;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvExposure=exposure;');
    shader.fragmentShader='varying float vExposure;\n'+
      shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.a*=vExposure;');
  };
  return (phys,power)=>{
    const running=phys&&!phys.crashed&&plane.group.visible;
    let count=0;
    for(const {hub,moving,drive} of props){
      let root=hub;
      while(root&&root!==plane.group&&root.visible)root=root.parent;
      const rpm=!running||root!==plane.group?0:flyer?phys.flyerRPM/1020:(drive?.spool??power);
      const fade=THREE.MathUtils.smoothstep(rpm,.07,flyer?1:.62);
      for(const {o,solid,blur} of moving){
        o.material=fade>0?blur:solid;
        blur.opacity=1-fade;
        // Keep geometry available to contact measurement at full RPM.
        blur.visible=fade<.99;
      }
      if(fade<.01)continue;
      if(exposure.getX(count)!==Math.fround(fade)){
        exposure.setX(count,fade);
        exposure.needsUpdate=true;
      }
      hub.updateWorldMatrix(true,false);
      transform.copy(hub.matrixWorld);
      disks.setMatrixAt(count++,transform);
    }
    if(!count){disks.visible=false;disks.count=0;return;}
    disks.count=count;disks.visible=count>0;disks.instanceMatrix.needsUpdate=true;
  };
}

export function createFX(scene,plane) {
  const crashFX = createCrashFX(scene);
  const tex = makePuffTexture();
  const group = new THREE.Group();
  scene.add(group);

  const mist=puffBatch(group,tex,POOL,false),fire=puffBatch(group,tex,FLAME_POOL,true);
  // Two overlapping showers of hot fragments, batched into one draw.
  // The head and tail follow the airframe velocity at release, then slow
  // in the slipstream. This keeps the burst local even at jet speeds.
  const sparkCount=48,ember=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshBasicMaterial({color:new THREE.Color(4,1.55,.29),transparent:true,
      blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}),sparkCount);
  ember.visible=false;ember.frustumCulled=false;ember.name='Ejection sparks';
  ember.instanceMatrix.setUsage(THREE.DynamicDrawUsage);group.add(ember);
  const sparks=Array.from({length:sparkCount},()=>({p:new THREE.Vector3(),v:new THREE.Vector3(),life:0}));
  const stamp=new THREE.Object3D(),along=new THREE.Vector3(0,0,1),dir=new THREE.Vector3();
  let sparkCursor=0;
  function seatBurst(origin,velocity,rotation,hood,power){
    const radius=hood?.49:.27;
    for(let i=0;i<(hood?18:30);i++){
      const a=i*2.4+Math.random()*.38,x=Math.cos(a),z=Math.sin(a);
      const sp=sparks[sparkCursor++%sparkCount];
      sp.p.set(radius*x,hood?.61:.38,radius*z*1.52).applyQuaternion(rotation).add(origin);
      dir.set(x,.22+Math.random()*1.23,z).applyQuaternion(rotation);
      sp.v.copy(velocity).addScaledVector(dir,(7+Math.random()*15)*power);
      sp.life=.16+Math.random()*.24;
      if(i%2===0){
        const {p}=sp;
        const vx=velocity.x+dir.x*5,vy=velocity.y+dir.y*5,vz=velocity.z+dir.z*5;
        spawn(p.x,p.y,p.z,i%6===0?COL_EXHAUST:COL_SMOKE,.85*power,
          .65,hood?2.45:4.7,hood?.47:.86,vx,vy,vz);
        spawnFlame(p.x,p.y,p.z,(hood?1.8:3.25)*power,hood?.62:1.04,
          hood?1.3:2.55,hood?.107:.185,vx,vy,vz);
      }
    }
    ember.visible=true;
  }
  function updateSparks(dt){
    let n=0;
    for(const s of sparks){
      if(s.life<=0||(s.life-=dt)<=0)continue;
      s.v.multiplyScalar(Math.exp(-2.2*dt));s.v.y-=dt*9.81;
      s.p.addScaledVector(s.v,dt);
      stamp.position.copy(s.p);
      stamp.quaternion.setFromUnitVectors(along,dir.copy(s.v).normalize());
      const size=Math.min(1,s.life*7);
      stamp.scale.set(.019*size,.019*size,size*Math.min(.55,.08+s.v.length()*.004));
      stamp.updateMatrix();ember.setMatrixAt(n++,stamp.matrix);
    }
    ember.count=n;ember.visible=n>0;ember.instanceMatrix.needsUpdate=true;
  }
  const bomber=plane.isB52?plane:plane.mission?.carrier;
  const wake=engineWake(group,bomber);
  const carrierVelocity=new THREE.Vector3();
  const singleJet=!plane.ducts&&plane.sides?.length===1?plane.sides[0]:null;
  let jetGlow;
  if(singleJet){
    jetGlow=new THREE.Sprite(new THREE.SpriteMaterial({map:makePuffTexture(true),
      color:0xff6a23,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
    jetGlow.visible=false;
    jetGlow.renderOrder=6;
    addNear(group,jetGlow);
  }
  const hubs=plane.engines?.map(e=>e.prop)??plane.props??(plane.propeller?[plane.propeller]:[]);
  const rotors=hubs.length?propBlur(group,hubs,plane):null;
  let power=null;
  const sprites=mist.pool;
  const gravity=new Float32Array(POOL);
  const powder=new THREE.Color(0xe4e9ef),splinters=new THREE.Color(0x9f8964);
  let mistActive=false,flameActive=false;
  const rise=new Float32Array(POOL);
  const soot=new THREE.Color(0x272527);
  const groundFire=createGroundFire(scene,(s,h,heat)=>{
    const j=cursor;
    spawn(s.x+(Math.random()-.5)*h*.34,s.y+h*.48,s.z+(Math.random()-.5)*h*.34,
      Math.random()<.66?soot:COL_EXHAUST,.87*heat,1.2+h*.48,7+Math.random()*6,3.8+Math.random()*2,
      Math.random()*2-1,4+Math.random()*2,Math.random()*2-1);
    rise[j]=2.6+Math.random()*1.9;
  });
  const age = new Float32Array(POOL);
  const life = new Float32Array(POOL); // -1 = free slot
  const vel = new Float32Array(POOL * 3);
  const s0 = new Float32Array(POOL);
  const s1 = new Float32Array(POOL);
  const op = new Float32Array(POOL);
  const spin = new Float32Array(POOL);
  let cursor = 0;
  let emitAcc = 0;
  let washAcc = 0;
  let odAcc = 0;
  let flAcc = 0;
  const p = new THREE.Vector3();   // scratch: exhaust spawn point, body -> world

  // --- flame pool: additive, tiny, gone in a tenth of a second
  const flames = fire.pool;
  const flAge = new Float32Array(FLAME_POOL);
  const flLife = new Float32Array(FLAME_POOL);   // -1 = free
  const flVel = new Float32Array(FLAME_POOL * 3);
  const flS0 = new Float32Array(FLAME_POOL);
  const flS1 = new Float32Array(FLAME_POOL);
  const flOp = new Float32Array(FLAME_POOL);
  let flCursor = 0;

  life.fill(-1);flLife.fill(-1);

  function spawnFlame(x, y, z, opac, size0, size1, dur, vx, vy, vz) {
    const i = flCursor;
    flameActive=true;
    flCursor = (flCursor + 1) % FLAME_POOL;
    const s = flames[i];
    s.position.set(x, y, z);
    s.material.rotation = Math.random() * Math.PI * 2;
    s.scale.set(size0, size0, 1);
    s.visible = true;
    flAge[i] = 0;
    flLife[i] = dur;
    flS0[i] = size0;
    flS1[i] = size1;
    flOp[i] = opac;
    flVel[i * 3] = vx;
    flVel[i * 3 + 1] = vy;
    flVel[i * 3 + 2] = vz;
  }

  function spawn(x, y, z, color, opac, size0, size1, dur, vx, vy, vz) {
    const i = cursor;
    mistActive=true;
    rise[i]=0;
    cursor = (cursor + 1) % POOL; // steal oldest slot when the pool is full
    const s = sprites[i];
    s.position.set(x, y, z);
    gravity[i]=0;
    s.material.color.copy(color).multiply(SURFACE_TINT);
    s.material.rotation = Math.random() * Math.PI * 2;
    s.scale.set(size0, size0, 1);
    s.visible = true;
    age[i] = 0;
    life[i] = dur;
    s0[i] = size0;
    s1[i] = size1;
    op[i] = opac;
    spin[i] = (Math.random() - 0.5) * 1.6;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
  }

  // Wheel effects use the same measured tire bottoms as the landing solver.
  const wheels=[plane.groundContact.mainPort,plane.groundContact.mainStarboard];
  const wheelPos=new THREE.Vector3(),jet=new THREE.Vector3();
  const outlets=plane.exhaustPorts;
  let exhaustIndex=0,rollingSide=0,jetMist=0,fireAcc=0;
  function wheel(phys,side,sink,rolling){
    if(phys.gearTransit<.9 || !phys.surfaces[side?'wingStarboard':'wingPort'])return;
    wheelPos.fromArray(wheels[side]).applyQuaternion(phys.quat).add(phys.pos);
    const surface=phys.surfaceAt(wheelPos.x,wheelPos.z);
    if(wheelPos.y-surface.h>.48||surface.type==='water')return;
    const paved=surface.type==='runway',snow=!paved&&surface.h>660;
    const tint=paved?COL_SMOKE:snow?powder:COL_DUST;
    const k=Math.min(1,.17+Math.max(0,sink)*.14);
    const speed=phys.isHeli?(paved?0:k):Math.min(1,phys.speed/45);
    const n=rolling?1:Math.round(3+5*k);
    for(let i=0;i<n;i++){
      const sideSpeed=(side?1:-1)*(.5+Math.random()*1.7);
      const carry=.05+Math.random()*.21;
      const stretch=i*.004;
      spawn(wheelPos.x-phys.vel.x*stretch,surface.h+.13,wheelPos.z-phys.vel.z*stretch,tint,
        rolling?(paved?.065:.33)*speed:(.23+.46*k)*speed,
        .49+.43*Math.random(),(paved?2.45:3.35)*(.85+k*.68),.53+Math.random()*.55+k*.43,
        phys.vel.x*carry+sideSpeed*phys.vel.z/Math.max(1,phys.speed),
        .56+Math.random()*(.56+k*1.35),phys.vel.z*carry-sideSpeed*phys.vel.x/Math.max(1,phys.speed));
    }
  }
  function landing(phys,sink){
    wheel(phys,0,sink,false);
    wheel(phys,1,sink,false);
  }

  function exhaust(phys,flame,lag,dt,strength){
    if(!outlets.length)return;
    const origin=outlets[exhaustIndex++%outlets.length];
    p.copy(origin.lip).applyQuaternion(phys.quat).add(phys.pos);
    // Backdate within the frame so a long frame doesn't stack all pulses.
    jet.copy(origin.axis).applyQuaternion(phys.quat).multiplyScalar(flame?6+Math.random()*6:4);
    jet.addScaledVector(phys.vel,flame?1:.87);
    p.addScaledVector(phys.vel,-lag).addScaledVector(jet,lag-dt);
    const od=phys.overdrive;
    if(flame)spawnFlame(p.x,p.y,p.z,(.56+Math.random()*.42)*od,.23,.49+Math.random()*.32,
      .054+Math.random()*.055,jet.x,jet.y,jet.z);
    else wake.emit(p,jet,lag-dt,strength,false,.43);
  }

  const leaves=new THREE.Color(0x687a35);
  function woodBurst(pos,v){
    for(let i=0;i<11;i++){
      const a=i*2.4,r=2+Math.random()*5,j=cursor;
      spawn(pos.x,pos.y,pos.z,i%3?leaves:splinters,.85,.72,2.6,.65+Math.random()*.76,
        Math.cos(a)*r+.09*v.x,Math.random()*5,Math.sin(a)*r+.09*v.z);
      gravity[j]=5.6;
    }
  }
  function touchdown(pos, groundType, sink, rad = 1.6, atSurface=false, fragment=false) {
    const k = Math.min(1, Math.max(0, sink) / 6); // 6 m/s sink = max drama
    const color=groundType==='grass'?(pos.y>660?powder:COL_DUST):
      groundType==='wood'?splinters:groundType==='water'?COL_SPRAY:COL_SMOKE;
    // a wider contact disturbs more ground, so it throws more puffs — but not many more
    const n = fragment?3:Math.round(6 + k * 5 + Math.min(7, rad * 1.3));
    const s0 = 0.35 + rad * 0.30;                  // puff diameter at birth, from the contact
    for (let i = 0; i < n; i++) {
      // evenly spaced around the ring, jittered — clumps left bald patches on one side
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      const r = rad * 0.55 + Math.random() * (rad * 0.9 + 1.1);
      const out = (1.4 + Math.random() * 1.8) * (0.55 + rad * 0.2);
      spawn(
        pos.x + Math.cos(a) * r, pos.y - (atSurface?0:1.2) + Math.random() * 0.6, pos.z + Math.sin(a) * r,
        color, fragment?.27:.45+k*.18,
        s0 * (1.1 + Math.random() * .8), s0 * (4.6 + k * 2.6),
        1.45 + Math.random() * 0.65,
        Math.cos(a) * out, 0.5 + Math.random() * 1.2, Math.sin(a) * out,
      );
    }
  }

  function update(dt, phys) {
    if(!(dt>0))return;
    crashFX.update(dt, phys, groundFire);
    if(ember.visible)updateSparks(dt);
    advanceWaterFX(dt,phys,plane.ducts);
    // LOW PASS WASH: propwash and wingtip vortices scuff the surface when you
    // scream past a few metres up. Nothing sells "fast and low" like the ground
    // reacting to you — emitted behind and below, so it streams away astern.
    const minWash=phys.isFlyer?8:28;
    if(phys.isHeli&&!phys.crashed&&phys.surfaces.propeller&&rotorFX.uRotorWash.value.w>.025){
      const wash=rotorFX.uRotorWash.value,ring=rotorFX.uRotorRing.value;
      const rate=wash.w*78;
      washAcc+=dt*rate;
      while(washAcc>=1){
        const lag=--washAcc/rate;
        const a=Math.random()*6.283,x=Math.cos(a),z=Math.sin(a);
        const r=ring.x*(.47+.48*Math.random()+.09*Math.sin(3*a+ring.y*4));
        const bx=wash.x+r*x-phys.vel.x*lag,bz=wash.y+r*z-phys.vel.z*lag;
        const surface=phys.surfaceAt(bx,bz),water=surface.type==='water',run=surface.type==='runway';
        const k=2.8+wash.w*(5+Math.random()*5),swirl=.21*k;
        const vx=x*k-z*swirl+phys.wind.x,vz=z*k+x*swirl+phys.wind.z;
        const vy=.45+wash.w*(water?2.45:1.55)*Math.random();
        const height=Math.max(0,surface.h);
        const colour=water?COL_SPRAY:run?COL_SMOKE:height>660?powder:COL_DUST;
        const alpha=water?.31:run?.13:height<6?.94:.8;
        // Backdate within the frame like the exhaust, avoiding rings of
        // synchronised particles on slow frames. Reuse the contact pool.
        spawn(bx+vx*(lag-dt),height+.14+vy*(lag-dt),bz+vz*(lag-dt),colour,
          alpha*wash.w,.45+Math.random()*.86,(water?2.1:3.3)+Math.random()*1.55,
          .57+Math.random()*.55,vx,vy,vz);
      }
    }else if (!phys.isHeli&&!phys.grounded && !phys.crashed && phys.speed > minWash) {
      const agl = phys.altitude;
      if (agl < 18) {
        const k = phys.isFlyer ? .46*Math.max(0,1-agl/4)*phys.throttle :
          Math.min(1,1 - agl / 18) * Math.min(1, (phys.speed - 28) / 40);
        washAcc += dt * k * 34;
        while (washAcc >= 1) {
          washAcc -= 1;
          // trail it ASTERN: spawned under the nose the plume is hidden by the
          // aircraft itself, and the puff spends its bright early life there
          const speed=Math.max(1,Math.hypot(phys.vel.x,phys.vel.z));
          const fx=phys.vel.x/speed,fz=phys.vel.z/speed;
          const back=5+Math.random()*12,side=Math.random()<.5?-1:1;
          const offset=side*(2.3+back*.105+Math.random()*1.25);
          const bx=phys.pos.x-fx*back+fz*offset,bz=phys.pos.z-fz*back-fx*offset;
          const s=phys.surfaceAt(bx,bz),water=s.type==='water',paved=s.type==='runway';
          const snow=!water&&!paved&&s.h>660;
          const spread=side*(1.8+Math.random()*2.9);
          const alpha=water?.47:paved?.065:snow?.69:.46;
          if(water&&agl>11)continue;
          spawn(bx,Math.max(0,s.h)+.32+Math.random()*.42,bz,
            water?COL_SPRAY:paved?COL_SMOKE:snow?powder:COL_DUST,
            alpha*k*(water?Math.min(1,(11-agl)/4):1),1.55+Math.random(),6+Math.random()*4,.8+Math.random()*.66,
            spread*fz-fx, (water?2.3:1.2)+Math.random(), -spread*fx-fz);
        }
      } else washAcc = 0;
    } else washAcc = 0;

    const od=phys.overdrive||0;
    const demand=phys.crashed?0:phys.throttle*phys.engineHealth;
    power=power===null?demand:THREE.MathUtils.damp(power,demand,3,dt);
    rotors?.(phys,power);
    const surge=Math.min(1,Math.abs(demand-power)*4);
    if(phys.isFlyer&&phys.flyerRPM&&!phys.crashed){
      const rate=phys.flyerRPM/48;
      jetMist+=dt*rate;
      while(jetMist>=1){
        jetMist--;
        const lag=jetMist/rate,port=exhaustIndex++%4;
        p.set(.59,-.41,-.295+.186*port).applyQuaternion(phys.quat).add(phys.pos);
        jet.set(.51,1.12+.32*Math.sin(phys.time*18),2.7+power).applyQuaternion(phys.quat).addScaledVector(phys.vel,.57);
        p.addScaledVector(phys.vel,-lag).addScaledVector(jet,lag-dt);
        wake.emit(p,jet,lag-dt,.19+.26*power+.28*surge+.24*od,false,.235);
      }
    }
    if(phys.isHeavy&&!phys.crashed){
      jetMist+=dt*44;
      while(jetMist>=1){
        jetMist--;
        for(const e of plane.engines){
          if(e.engine.parent!==e.wing||e.wing.parent!==plane.group)continue;
          const pulse=.86+.14*Math.sin(2*e.phase);
          const k=e.spool*(.73+.32*od)*pulse+Math.abs(phys.throttle-e.spool)*.58;
          p.set(e.s*.82,-.5,1.96);
          e.engine.localToWorld(p);
          jet.set(e.s*.42+.88*Math.cos(e.phase),.28+.75*Math.sin(e.phase),8+e.spool*4)
            .applyQuaternion(phys.quat).addScaledVector(phys.vel,.72);
          const lag=jetMist/44;
          p.addScaledVector(phys.vel,-lag).addScaledVector(jet,lag-dt);
          wake.emit(p,jet,lag-dt,k,false);
        }
      }
    }
    if(jetGlow){
      jetGlow.visible=!phys.crashed&&singleJet.engine.parent===plane.group&&singleJet.heat>.01;
      if(jetGlow.visible){
        const heat=singleJet.heat*(1+.07*Math.sin(singleJet.phase));
        singleJet.engine.localToWorld(jetGlow.position.set(0,0,singleJet.nozzleZ));
        jetGlow.material.opacity=Math.min(.91,heat*1.14);
        jetGlow.scale.setScalar(1.48+heat*1.02);
      }
    }
    if(phys.isHarrier&&!phys.crashed){
      // Drive spray and the hot plume from the same moving outlets.
      const k=phys.throttle**2*phys.powerFactor*phys.surfaces.propeller;
      const rate=24+108*Math.min(k,1);
      jetMist+=dt*rate;
      while(jetMist>=1){
        const lag=--jetMist/rate,index=exhaustIndex++%4;
        const {mouth,rear}=plane.ducts[index];
        p.setFromMatrixPosition(mouth.matrixWorld).addScaledVector(phys.vel,-lag);
        jet.set(0,0,1).transformDirection(mouth.matrixWorld);
        const hit=rotorFX.uJetHits.value[index],kick=hit.w;
        if(kick>.025&&jet.y<-.15){
          const a=Math.random()*6.283,x=Math.cos(a),z=Math.sin(a);
          const reach=.26+Math.min(16,Math.max(0,p.y-hit.z))*.064+Math.random()*.69;
          const bx=hit.x+x*reach-phys.vel.x*lag,bz=hit.y+z*reach-phys.vel.z*lag;
          const floor=phys.surfaceAt(bx,bz),wet=floor.type==='water',run=floor.type==='runway';
          // Inward streams meet beneath the belly and turn upward.
          const center=rotorFX.uRotorWash.value;
          const lift=Math.min(1,Math.max(0,(center.x-hit.x)*x+(center.y-hit.y)*z)*.48);
          const burst=(6+kick*(10+Math.random()*12))*(1-.74*lift);
          const tint=wet?COL_SPRAY:run?COL_SMOKE:floor.h>660?powder:COL_DUST;
          const j=cursor,vy=1+kick*((wet?6:4.7)*Math.random()+lift*5);
          const vx=x*burst+jet.x*12+phys.wind.x,vz=z*burst+jet.z*12+phys.wind.z;
          spawn(bx+vx*(lag-dt),Math.max(0,floor.h)+.19+vy*(lag-dt),bz+vz*(lag-dt),
            tint,Math.min(1,kick)*(wet?1.12:run?.24:1.15),.96+reach*.46,
            (wet?4.7:5.7)+Math.random()*2,.6+Math.random()*.53,vx,vy,vz);
          if(wet)gravity[j]=vy*1.72;
        }
        jet.multiplyScalar(10+27*k).addScaledVector(phys.vel,.64);
        jet.x+=Math.random()*2.5-1.25;jet.y+=Math.random()*1.9-.95;
        p.addScaledVector(jet,lag-dt);
        wake.emit(p,jet,lag-dt,k*(rear?.49:.125)+.26*surge,true,rear?.48:.35);
      }
    }else if(phys.isJet&&!phys.isX15&&!phys.crashed){
      // Emit from the attached, failed nacelle using the existing bounded
      // pools. Backdate births along the flight path even on slow frames.
      if(phys.engineFire>0){
        const side=plane.sides.find(s=>s.s===phys.failedEngine);
        if(side&&side.engine.parent===plane.group){
          const heat=Math.min(1,phys.engineFire);
          side.engine.updateWorldMatrix(true,false);
          fireAcc+=dt*76;
          while(fireAcc>=1){
            const lag=--fireAcc/76;
            const outlet=side.outletOffset?(Math.random()<.5?-1:1)*side.outletOffset:0;
            p.set(outlet+(Math.random()-.5)*(outlet?.44:.8),(Math.random()-.5)*(outlet?.44:.6),
              side.nozzleZ??5).applyMatrix4(side.engine.matrixWorld);
            p.addScaledVector(phys.vel,-lag);
            jet.set(Math.random()*4-2,2+Math.random()*5,19+Math.random()*18)
              .applyQuaternion(phys.quat).addScaledVector(phys.vel,.91);
            const t=lag-dt;
            spawnFlame(p.x+jet.x*t,p.y+jet.y*t,p.z+jet.z*t,1.6*heat,
              .95+Math.random()*.6,3.8,.14+Math.random()*.15,jet.x,jet.y,jet.z);
            jet.multiplyScalar(.47);
            const j=cursor;
            spawn(p.x+jet.x*t,p.y+jet.y*t,p.z+jet.z*t,soot,.91*heat,
              2.4,8+Math.random()*4,1.4+Math.random()*.6,jet.x,jet.y,jet.z);
            rise[j]=4;
          }
        }
      }
      if(!bomber){
        const rate=singleJet?86:54;
        const cold=singleJet?THREE.MathUtils.smoothstep(phys.pos.y,7600,14200):0;
        jetMist+=dt*rate;
        while(jetMist>=1){
          jetMist--;
          for(const side of plane.sides){
            const strength=side.heat;
            if(!strength||side.engine.parent!==plane.group)continue;
            const lag=jetMist/rate;
            const swirl=(phys.time-lag)*17+side.s;
            side.engine.localToWorld(p.set(0,0,side.nozzleZ??5.08));
            if(singleJet){
              jet.set(1.65*Math.sin(swirl)+Math.random()-.5,1.4*Math.cos(swirl*.78),
                18+strength*16).applyQuaternion(phys.quat).addScaledVector(phys.vel,.9);
            }else{
              jet.set(.86*Math.sin(swirl),.75*Math.cos(swirl),14+strength*14)
                .applyQuaternion(phys.quat).addScaledVector(phys.vel,.86);
            }
            // Keep the newborns spaced along the wake on slow frames.
            p.addScaledVector(phys.vel,-lag).addScaledVector(jet,lag-dt);
            const load=Math.sqrt(strength)*(singleJet?1.22+side.surge:.78+.46*side.surge);
            wake.emit(p,jet,lag-dt,load,true,singleJet?.84:1,cold);
          }
        }
      }
    }
    if(bomber&&bomber.group.visible&&(phys.isX15?phys.attached||phys.releaseTime<4:!phys.crashed)){
      // Eight independent hot cores merge downstream. The captive launch
      // starts in a stationary frame, so scroll the air past the nozzles.
      const moving=phys.isX15?carrierVelocity.set(0,0,phys.attached?0:-224).applyQuaternion(bomber.group.quaternion):phys.vel;
      const cold=THREE.MathUtils.smoothstep(bomber.group.position.y,6700,10200);
      const wet=phys.isX15?0:1-THREE.MathUtils.smoothstep(phys.altitude,40,360);
      const rate=38;
      jetMist+=dt*rate;
      if(jetMist>=1)for(const side of bomber.sides){
        if(side.heat&&side.engine.parent===bomber.group)side.engine.updateWorldMatrix(true,false);
      }
      while(jetMist>=1){
        const lag=--jetMist/rate;
        for(const side of bomber.sides){
          if(!side.heat||side.engine.parent!==bomber.group)continue;
          const n=Math.min(1.35,side.spool);
          const smoke=.025+.39*n*n+.16*wet*THREE.MathUtils.smoothstep(n,.72,1)+.16*side.surge+.12*cold;
          for(let d=-1;d<=1;d+=2){
            const phase=side.phase+d*1.7-lag*45;
            p.set(d*side.outletOffset,0,side.nozzleZ).applyMatrix4(side.engine.matrixWorld);
            jet.set(1.35*Math.sin(phase)+Math.random()-.5,1.3*Math.cos(.74*phase),
              (phys.attached?219:28)+n*25).applyQuaternion(bomber.group.quaternion).addScaledVector(moving,phys.attached?0:.83);
            p.addScaledVector(moving,-lag).addScaledVector(jet,lag-dt);
            wake.emit(p,jet,lag-dt,smoke*(.89+.16*Math.sin(phase)),true,1,cold);
          }
        }
      }
    }
    if(plane.pipe&&!phys.crashed&&plane.motor.visible&&plane.motor.parent===plane.group&&phys.rotorRPM>60){
      const hz=48+power*25;
      odAcc+=dt*hz;
      plane.pipe.updateWorldMatrix(true,false);
      while(odAcc>=1){
        const lag=--odAcc/hz,pulse=.5+.5*Math.sin(plane.motorPhase-lag*85);
        p.setFromMatrixPosition(plane.pipe.matrixWorld);
        jet.set((Math.random()-.5)*.84,-.38-.6*power,4.4+2.7*power+pulse)
          .applyQuaternion(phys.quat).addScaledVector(phys.vel,.72);
        p.addScaledVector(phys.vel,-lag).addScaledVector(jet,lag-dt);
        wake.emit(p,jet,lag-dt,.27+.16*power+.24*pulse+.35*surge+.2*od,false,.19,0,true);
      }
    }else if(outlets.length && !phys.crashed && phys.surfaces.propeller && phys.engineHealth){
      const rate=28+52*power;
      odAcc+=dt*rate;
      while(odAcc>=1)exhaust(phys,false,--odAcc/rate,dt,.105+.16*power+.27*surge+.22*od);
      if(od>.05){
        flAcc+=dt*od*67;
        while(flAcc>=1)exhaust(phys,true,--flAcc/(od*67),dt);
      }else flAcc=0;
    }else odAcc=flAcc=0;
    wake.update(dt,phys);

    if(phys.crashed)groundFire.update(dt,phys);
    if (phys.grounded && phys.speed > 8) {
      const rate=phys.crashed?Math.min(26,phys.speed*.6):Math.min(22,phys.speed*.55);
      emitAcc+=dt*rate;
      while(emitAcc>=1){
        emitAcc--;
        if(!phys.crashed){
          wheel(phys,rollingSide++%2,0,true);
          continue;
        }
        const s=phys.surfaceAt(phys.pos.x,phys.pos.z);
        if(s.type==='water')continue;
        spawn(phys.pos.x,s.h+.28,phys.pos.z,s.type==='runway'?COL_SMOKE:s.h>660?powder:COL_DUST,
          .46,1.1,3.7+Math.random(),1.1+Math.random()*.5,
          .17*phys.vel.x+Math.random()-.5,1.2+Math.random(),.17*phys.vel.z+Math.random()-.5);
      }
    }else emitAcc=0;

    const drag=Math.exp(-dt*1.6);
    const driftX=(phys.wind?.x||0)*(1-drag),driftZ=(phys.wind?.z||0)*(1-drag);
    if(mistActive)for (let i = 0; i < POOL; i++) {
      if (life[i] < 0) continue;
      age[i] += dt;
      const s = sprites[i];
      if (age[i] >= life[i]) {
        life[i] = -1;
        s.visible = false;
        continue;
      }
      const drift=gravity[i]?.12:.8;
      vel[i*3]=vel[i*3]*drag+driftX*drift;
      vel[i*3+2]=vel[i*3+2]*drag+driftZ*drift;
      vel[i*3+1]=gravity[i]?vel[i*3+1]-dt*gravity[i]:vel[i*3+1]*drag+dt*.5+rise[i]*(1-drag);
      s.position.x += vel[i * 3] * dt;
      s.position.y += vel[i * 3 + 1] * dt;
      s.position.z += vel[i * 3 + 2] * dt;
      s.material.rotation += spin[i] * dt;
      const t = age[i] / life[i];
      const sc = s0[i] + (s1[i] - s0[i]) * t;
      s.scale.set(sc, sc, 1);
      const u = 1 - t;
      s.material.opacity = op[i] * u * Math.sqrt(u)*Math.min(1,.34+age[i]*17);
    }

    // flame: no drag and no buoyancy — it is gone long before either would show. Fades on
    // t^2 so it dies hard rather than lingering as a soft orange smear.
    if(flameActive)for (let i = 0; i < FLAME_POOL; i++) {
      if (flLife[i] < 0) continue;
      flAge[i] += dt;
      const s = flames[i];
      if (flAge[i] >= flLife[i]) {
        flLife[i] = -1;
        s.visible = false;
        continue;
      }
      s.position.x += flVel[i * 3] * dt;
      s.position.y += flVel[i * 3 + 1] * dt;
      s.position.z += flVel[i * 3 + 2] * dt;
      const t = flAge[i] / flLife[i];
      const sc = flS0[i] + (flS1[i] - flS0[i]) * t;
      s.scale.set(sc, sc, 1);
      const u = 1 - t;
      s.material.color.copy(COL_FLAME);
      s.material.color.g*=.27+.73*u;
      s.material.color.b*=u*u;
      s.material.opacity = flOp[i] * u * u;
    }
    if(mistActive){mist.upload(vel,gravity);mistActive=mist.mesh.visible;}
    if(flameActive){fire.upload(flVel);flameActive=fire.mesh.visible;}
  }

  // Share the existing sprite pools. Exhaust leaves the moving seat along
  // its rail axis, so banked launches also carry a banked plume.
  function seatBlast(p,v,axis,load){
    spawn(p.x,p.y,p.z,COL_SMOKE,.81*load,.76,3.8,.66,
      .88*v.x-axis.x*18,.88*v.y-axis.y*18,.88*v.z-axis.z*18);
    spawnFlame(p.x,p.y,p.z,1.9*load,.65,.31,.095,
      v.x-axis.x*14,v.y-axis.y*14,v.z-axis.z*14);
  }
  function pulseMist(p,v){
    spawn(p.x,p.y,p.z,COL_SMOKE,.33,1.04,5.2,.39,
      .73*v.x+Math.random()*3-1.5,.73*v.y+1.6,.73*v.z+Math.random()*3-1.5);
  }
  function burstAt(point,type,event){
    const water=type==='water',shade=water?COL_SPRAY:type==='runway'?COL_SMOKE:point.y>660?powder:COL_DUST;
    const phase=Math.random()*6.28;
    if(water)strikeWater(point,jet.set(0,0,0),1);
    const scale=event?.size??1,fan=event?.fan??1,tall=event?.tall??1;
    const count=Math.floor(22*scale);
    for(let i=0;i<count;i++){
      const a=phase+i*2.4,x=Math.cos(a),z=Math.sin(a),r=(2+Math.random()*5)*scale;
      const plume=i<count*.42,v=fan*(plume?5+Math.random()*9:15+Math.random()*19);
      const j=cursor;
      spawn(point.x+x*r,point.y+1,point.z+z*r,plume&&!water?COL_EXHAUST:shade,
        plume?1.1:.82,plume?6:3,plume?24:11,water?2.3:plume?4.8:2,
        x*v,plume?tall*((water?39:19)+Math.random()*17):3+Math.random()*7,z*v);
      if(water)gravity[j]=plume?33:14;
      if(!water&&i<count*.44)spawnFlame(point.x+x*r,point.y+r*.49,point.z+z*r,1.41,
        5+Math.random()*7,19+Math.random()*8,.44+Math.random()*.54,x*6,7+Math.random()*14,z*6);
    }
  }
  function pulseHit(point,type){
    const water=type==='water';
    const soil=type==='grass';
    const tint=water?COL_SPRAY:soil?(point.y>660?powder:COL_DUST):COL_SMOKE;
    const phase=Math.random()*6.28;
    for(let i=0;i<8;i++){
      const a=i*2.4+phase,r=1+Math.random()*(i<3?10:4);
      const j=cursor;
      const low=i<3&&!water;
      spawn(point.x,point.y+.18,point.z,tint,soil ? .87 : .66,low?3:1.75,water?7.4:low?8:11,.86+Math.random()*.69,
        Math.sin(a)*r,low?1.85:(water?9:6)+Math.random()*(water?13:7),Math.cos(a)*r);
      gravity[j]=water?17:low?1.85:7;
    }
    if(water)strikeWater(point,jet.set(0,0,0),.32);
    else if(!soil)spawnFlame(point.x,point.y+.32,point.z,.83,1.5,5,.24,0,3,0);
  }
  function impact(contact, severity, distant=false) {
    if (!contact || contact.gap > 1.5) return;
    if(!distant)crashFX.impact(contact,severity);
    groundFire.impact(contact,severity,distant);
    const v=contact.velocity,p=contact.point,water=contact.type==='water';
    const k=Math.min(1,severity/30);
    touchdown(p,contact.type,Math.min(8,severity*.3),.65+k,true);
    if(water){
      strikeWater(p,v,k);
      // A fan of ballistic droplets above a low layer of drifting mist.
      for(let i=0;i<12+26*k;i++){
        const a=i*2.4,r=2+Math.random()*(3+k*9),rise=1.5+Math.random()*(3+k*6);
        const j=cursor,carry=.07+Math.random()*.22;
        spawn(p.x,Math.max(0,p.y)+.16,p.z,COL_SPRAY,.57,.64+Math.random()*.86,3.8+k*3.6,2*rise/9.81,
          Math.cos(a)*r+v.x*carry,rise,Math.sin(a)*r+v.z*carry);
        gravity[j]=9.81;
      }
    }else if(severity>13){
      // Brief, asymmetric flashes at the contact. Leave the wreck visible.
      if(contact.type!=='wood')for(let i=0;i<3+6*k;i++){
        spawnFlame(p.x,p.y+.18,p.z,(.37+Math.random()*.39)*k,.7+k,2.4+Math.random()*3.8,
          .13+Math.random()*.28,.14*v.x+Math.random()*6-3,3+Math.random()*4,.14*v.z+Math.random()*6-3);
      }
    }
  }
  function reset(){
    crashFX.reset();
    groundFire.reset();
    wake.reset();power=null;
    if(jetGlow)jetGlow.visible=false;
    rotors?.(null,0);
    clearWaterFX();
    rollingSide=exhaustIndex=jetMist=fireAcc=0;
    mistActive=flameActive=false;
    ember.visible=false;sparkCursor=0;
    for(const s of sparks)s.life=0;
    emitAcc=washAcc=odAcc=flAcc=0;
    life.fill(-1);flLife.fill(-1);
    for(const s of sprites)s.visible=false;
    for(const s of flames)s.visible=false;
    mist.upload(vel,gravity);fire.upload(flVel);
  }
  return { landing, touchdown, woodBurst, update, impact, pulseHit, pulseMist, seatBlast, seatBurst, burstAt, puffTexture:tex,
    groundFire, crashStats:()=>({...crashFX.stats(),...groundFire.stats()}), resetCrash:reset };
}
