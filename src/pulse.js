import * as T from 'three';

// Arcade light pulses. All visuals share a fixed pool, including the little
// radial streaks on contact. No damage, scoring or changes to the island.
export function createPulseFX(scene,fx,sound,surfaceAt,plane,wingGuns=false){
  const pool=n=>Array.from({length:n},()=>({pos:new T.Vector3(),v:new T.Vector3(),life:0}));
  // Keep the entire visible trail resident even in a sustained burst.
  const duration=wingGuns?4:7,lights=pool(Math.ceil(duration*(wingGuns?36:22))+4),sparks=pool(120),rings=pool(12);
  const inverse=new T.Vector3(),item=new T.Object3D(),axis=new T.Vector3(0,0,1);
  const tint=new T.Color(),blue=new T.Color(0x86d4fa),warm=new T.Color(0xff9827),hot=new T.Color(0xffedb5);
  const earth=new T.Color(0xd6924e),snow=new T.Color(0xcde6ef);
  function batch(g,n,opacity){
    const material=new T.MeshBasicMaterial({transparent:true,opacity,blending:T.AdditiveBlending,
      toneMapped:false,depthWrite:false,side:T.DoubleSide});
    material.forceSinglePass=true;
    const mesh=new T.InstancedMesh(g,material,n);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled=false;mesh.visible=false;mesh.count=0;
    mesh.setColorAt(0,hot);scene.add(mesh);
    return mesh;
  }
  // Fade each streak towards its tips. Small gaps keep a long burst from
  // turning into a solid luminous rope in side views.
  function tapered(){
    const g=new T.OctahedronGeometry(1),p=g.attributes.position;
    const colors=new T.BufferAttribute(new Float32Array(p.count*3),3);
    for(let i=0;i<p.count;i++){
      const a=1-Math.abs(p.getZ(i));colors.setXYZ(i,a,a,a);
    }
    return g.setAttribute('color',colors);
  }
  const streaks=batch(tapered(),lights.length+sparks.length+6,.91);
  const glow=batch(tapered(),lights.length,.135);
  streaks.material.vertexColors=glow.material.vertexColors=true;
  const ripple=batch(new T.RingGeometry(.87,1,36),12,.45);
  // Soft, short-lived prints on dry ground, aligned with the terrain.
  const prints=Array.from({length:96},()=>({matrix:new T.Matrix4(),life:0})),normal=new T.Vector3();
  const up=new T.Vector3(0,1,0);
  const marks=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:fx.puffTexture,color:0x261d17,transparent:true,opacity:.93,
      polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,depthWrite:false}),prints.length);
  marks.count=0;marks.visible=false;marks.frustumCulled=false;
  marks.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(marks);
  let printIndex=0;
  function imprint(pos,type){
    const mark=prints[printIndex++%prints.length],x=pos.x,z=pos.z;
    const h=surfaceAt(x,z).h;
    normal.set(surfaceAt(x-1,z).h-surfaceAt(x+1,z).h,2,
      surfaceAt(x,z-1).h-surfaceAt(x,z+1).h).normalize();
    item.position.set(x,h+.07,z);
    item.quaternion.setFromUnitVectors(up,normal);item.rotateY(Math.random()*Math.PI);
    item.scale.setScalar(1);
    item.updateMatrix();
    mark.matrix.copy(item.matrix);
    mark.life=7;mark.width=(type==='runway'?3.5:5.7)*(.86+Math.random()*.32);
  }
  const meshes=[streaks,glow,ripple,marks];
  function stamp(mesh,c){
    item.updateMatrix();
    mesh.setColorAt(mesh.count,c);mesh.setMatrixAt(mesh.count++,item.matrix);
  }
  function streak(pos,dir,r,len,c,halo){
    item.position.copy(pos);
    item.quaternion.setFromUnitVectors(axis,inverse.copy(dir).normalize());
    item.scale.set(r,r,len);stamp(streaks,c);
    if(halo){item.scale.multiply(inverse.set(2.95,2.95,1.17));stamp(glow,halo);}
  }
  const c=document.createElement('canvas');c.width=c.height=128;
  const ctx=c.getContext('2d'),gradient=ctx.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,'#ffffe8');gradient.addColorStop(.14,'#ffd472d9');
  gradient.addColorStop(.42,'#ff912a58');gradient.addColorStop(1,'#ff621600');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  const flare=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),blending:T.AdditiveBlending,
    transparent:true,depthWrite:false,toneMapped:false}));
  flare.visible=false;scene.add(flare);
  // Soft additive plume with a hollow center, feathering off beyond the lip.
  const plume=document.createElement('canvas');plume.width=plume.height=128;
  const g=plume.getContext('2d'),glowMap=g.createRadialGradient(64,64,0,64,64,64);
  for(const [u,color] of [[0,'#ff440011'],[.19,'#ff752836'],[.29,'#ffc471b0'],
    [.36,'#ff641c66'],[.53,'#ff3d001a'],[1,'#ff390000']])glowMap.addColorStop(u,color);
  g.fillStyle=glowMap;g.fillRect(0,0,128,128);
  const heatTex=new T.CanvasTexture(plume);
  const jets=(wingGuns?[]:plane.sides).map(()=>{
    const halo=flare.clone();halo.material=flare.material.clone();
    halo.material.map=heatTex;
    halo.visible=false;scene.add(halo);return halo;
  });
  // Cosmetic brass confetti. This whole layer has one draw call, no
  // colliders, gameplay events, contact sounds or per-frame allocations.
  const brass=pool(64),profile=[[0,-.52],[.185,-.52],[.185,-.45],[.145,-.43],
    [.16,-.38],[.16,.31],[.118,.41],[.118,.52],[.084,.52],[.084,.27],[0,.27]];
  const shellGeo=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),10);
  const patina=new T.BufferAttribute(new Float32Array(shellGeo.attributes.position.count*3),3);
  for(let i=0;i<patina.count;i++){
    const step=i%profile.length;
    const k=step>=8 ? .09 : step===3 ? .48 : step===6 ? .75 : 1;
    patina.setXYZ(i,k,k,k);
  }
  shellGeo.setAttribute('color',patina);
  const shells=new T.InstancedMesh(shellGeo,new T.MeshStandardMaterial({color:0xffbc53,
    metalness:.54,roughness:.27,vertexColors:true,emissive:0x552800}),brass.length);
  shells.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shells.count=0;shells.frustumCulled=false;shells.visible=false;scene.add(shells);
  let slot=0;
  function toss(phys,age,port){
    const p=brass[slot++%brass.length],r=Math.random;
    if(port){
      p.pos.set(0,-.16,.62).applyQuaternion(phys.quat).add(port.pos);
      p.v.set(port.side*(2+3*r()),-4-4*r(),1+5*r());
    }else{
      p.pos.set(.7,-.82,-3.6).applyQuaternion(phys.quat).add(phys.pos);
      p.v.set(6+9*r(),-2-5*r(),2+8*r());
    }
    p.pos.addScaledVector(phys.vel,-age);
    p.v.applyQuaternion(phys.quat).add(phys.vel);
    p.rx=r()*6.28;p.ry=r()*6.28;p.rate=10+r()*21;p.turn=r()*28-14;
    p.life=1.35;p.skip=age;
  }
  function tumble(dt){
    shells.count=0;
    for(const p of brass)if(p.life>0){
      const h=p.skip==null?dt:p.skip;p.skip=null;
      p.life-=h;
      p.v.multiplyScalar(Math.exp(-1.63*h));p.v.y-=h*11;
      p.pos.addScaledVector(p.v,h);
      if(p.life<=0||p.pos.y<0){p.life=0;continue;}
      p.rx+=p.rate*h;p.ry+=p.turn*h;
      item.rotation.set(p.rx,p.ry,p.ry*.58);item.position.copy(p.pos);
      item.scale.setScalar((wingGuns?.18:.38)*T.MathUtils.smoothstep(p.life,0,.41));
      item.updateMatrix();shells.setMatrixAt(shells.count++,item.matrix);
    }
    shells.visible=shells.count>0;
    if(shells.visible)shells.instanceMatrix.needsUpdate=true;
  }
  // Bind to the front rings of the six Blender gun ports. Sample only
  // during a burst, using the same morph weights as the flexing wing.
  const ports=[],point=new T.Vector3(),aim=new T.Vector3();
  if(wingGuns){
    plane.group.traverse(node=>{
      const match=node.name.match(/(port|starboard)_gun_port_([123])$/);
      if(!match)return;
      const samples=[],sprite=flare.clone();
      sprite.material=flare.material.clone();scene.add(sprite);
      let min=Infinity;
      for(const mesh of node.children)if(mesh.isMesh){
        for(let i=0;i<mesh.geometry.attributes.position.count;i++){
          mesh.getVertexPosition(i,point);
          min=Math.min(min,point.z);
          samples.push({mesh,i,z:point.z});
        }
      }
      const side=match[1]==='port'?-1:1;
      ports[(Number(match[2])-1)*2+(side>0?1:0)]={
        side,sprite,pos:new T.Vector3(),life:0,rim:samples.filter(p=>p.z<min+.003)
      };
    });
  }
  function locate(port){
    port.pos.set(0,0,0);
    for(const {mesh,i} of port.rim){
      mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
      port.pos.add(point);
    }
    port.pos.divideScalar(port.rim.length);
  }
  let cursor=0,spark=0,ring=0,charge=0,flash=0,bursts=0,hits=0;
  const start=new T.Vector3(),last=new T.Vector3(),forward=new T.Vector3();
  function contact(pos,type,listener){
    hits++;
    sound.surfacePop(type,pos.distanceTo(listener));
    const water=type==='water';
    if(water){
      const ringFX=rings[ring++%rings.length];
      ringFX.life=.42;ringFX.pos.copy(pos);
    }else imprint(pos,type);
    fx.pulseHit(pos,type);
    const soil=type==='grass',phase=Math.random()*6.28;
    for(let i=0;i<10;i++){
      const p=sparks[spark++%sparks.length],a=phase+i*2.4,d=4+Math.random()*(water?7:15);
      p.pos.copy(pos);p.life=.29+Math.random()*.32;
      p.color=water?blue:soil?(pos.y>660?snow:earth):warm;
      p.size=water ? .43 : soil ? .21 : .35;
      p.v.set(Math.cos(a)*d,5+Math.random()*(water?20:11),Math.sin(a)*d);
    }
  }
  function reset(){
    for(const pool of [lights,sparks,rings,prints,brass])for(const p of pool)p.life=0;
    shells.count=0;shells.visible=false;slot=0;
    for(const mesh of meshes){mesh.count=0;mesh.visible=false;}
    cursor=bursts=hits=charge=flash=0;
    flare.visible=false;
    for(const port of ports){port.life=0;port.sprite.visible=false;}
    for(const jet of jets)jet.visible=false;
    sound.pulseTone(false);
  }
  function update(dt,phys,held){
    if(!(dt>0))return;
    const active=held&&!phys.crashed;
    for(let i=0;i<jets.length;i++){
      const halo=jets[i],side=plane.sides[i];
      halo.visible=side.heat>.08&&!phys.crashed;
      if(!halo.visible)continue;
      halo.position.set(side.s*1.93,1.18,5.08).applyQuaternion(phys.quat).add(phys.pos);
      halo.scale.setScalar(3.12+.32*side.heat);
      halo.material.opacity=Math.min(.94,side.heat*1.23);
    }
    sound.pulseTone(active,phys.crashed);
    if(!active&&!flash&&!streaks.visible&&!ripple.visible&&!marks.visible&&!shells.visible){charge=0;return;}
    for(const mesh of meshes)mesh.count=0;
    charge=active ? Math.max(-.1,charge-dt) : 0;
    flash=Math.max(0,flash-dt);
    forward.set(0,0,-1).applyQuaternion(phys.quat);
    if(wingGuns){
      for(const port of ports){
        port.life=Math.max(0,port.life-dt);
        if(port.life)locate(port);
      }
    }else start.set(0,-.21,-8.83).applyQuaternion(phys.quat).add(phys.pos);
    while(active&&charge<0){
      const p=lights[cursor++%lights.length];
      const port=wingGuns?ports[bursts%6]:null;
      if(port){
        if(!port.life)locate(port);
        start.copy(port.pos);
        port.life=.057;
        aim.set((Math.random()-.5)*.011,(Math.random()-.5)*.008,-1).applyQuaternion(phys.quat);
      }else aim.copy(forward);
      p.pos.copy(start);
      p.v.copy(aim).multiplyScalar(wingGuns?382:314).add(phys.vel);
      // Distribute pulses between frames, including a long frame.
      p.pos.addScaledVector(p.v,-dt-charge).addScaledVector(phys.vel,charge);
      p.life=duration;p.bright=bursts%(wingGuns?5:3)===0;flash=.076;bursts++;
      if(!wingGuns||bursts%3===0)fx.pulseMist(start,phys.vel);
      toss(phys,-charge,port);
      charge+=1/(wingGuns?36:14+8*plane.spin);
    }
    if(active||shells.visible)tumble(dt);
    for(const port of ports){
      const f=port.sprite,k=port.life/.057;
      f.visible=k>0&&!phys.crashed;
      if(!f.visible)continue;
      f.position.copy(port.pos).addScaledVector(forward,.34);
      f.material.opacity=k;f.scale.setScalar(1.27+k*1.68);
      streak(f.position,forward,k*.095,k*.59,hot);
    }
    flare.visible=!wingGuns&&flash>0&&!phys.crashed;
    if(flare.visible){
      const k=.48+.51*flash/.076+.32*plane.kick;
      flare.position.copy(start).addScaledVector(forward,1.08);
      flare.material.opacity=Math.min(.92,.84*k)*Math.min(1,flash*42);
      flare.scale.setScalar(4.5+4.4*k);
      streak(flare.position,forward,k*.24,k*1.6,hot);
    }
    for(const p of lights)if(p.life>0){
      p.life-=dt;last.copy(p.pos);
      const n=Math.max(1,Math.ceil(dt*46));
      for(let j=0;j<n;j++){
        p.pos.addScaledVector(p.v,dt/n);
        if(p.pos.y>2000){last.copy(p.pos);continue;}
        const s=surfaceAt(p.pos.x,p.pos.z),y=Math.max(0,s.h);
        if(p.pos.y<=y){
          // Clip the visual at the surface even on a long frame.
          for(let k=0;k<4;k++){
            start.copy(last).lerp(p.pos,.5);
            if(start.y<=Math.max(0,surfaceAt(start.x,start.z).h))p.pos.copy(start);
            else last.copy(start);
          }
          const ground=surfaceAt(p.pos.x,p.pos.z);
          p.pos.y=Math.max(0,ground.h)+.23;
          p.life=0;contact(p.pos,ground.type,phys.pos);break;
        }
        last.copy(p.pos);
      }
      if(p.life>0){
        const age=duration-p.life,fade=T.MathUtils.smoothstep(p.life,0,1.35);
        // Preserve a small apparent width in the chase view. Fade the
        // colour and halo together at the outer edge of the effect.
        const size=wingGuns?.061+age*.13:.112+Math.min(1.62,age*(p.bright?.29:.21));
        const color=tint.copy(p.bright?hot:warm).multiplyScalar(fade);
        streak(p.pos,p.v,size,Math.min(p.bright?6.2:3.1,age*142),color,
          p.bright?haloColor.copy(warm).multiplyScalar(fade):null);
      }
    }
    for(const p of sparks)if(p.life>0){
      p.life-=dt;p.v.y-=dt*31;p.pos.addScaledVector(p.v,dt);
      const a=Math.max(0,p.life);
      streak(p.pos,p.v,a*p.size,a*p.size*8,p.color);
    }
    for(const p of rings)if(p.life>0){
      p.life-=dt;
      item.position.copy(p.pos);item.rotation.set(-Math.PI/2,0,0);
      item.scale.setScalar(1+(.42-p.life)*14);
      stamp(ripple,tint.copy(blue).multiplyScalar(Math.max(0,p.life*2.6)));
    }
    for(const mark of prints)if(mark.life>0){
      mark.life-=dt;
      const radius=mark.width*T.MathUtils.smoothstep(mark.life,0,2.4);
      item.matrix.copy(mark.matrix).scale(inverse.set(radius,1,radius));
      marks.setMatrixAt(marks.count++,item.matrix);
    }
    for(const mesh of meshes){
      mesh.visible=mesh.count>0;
      if(mesh.visible){
        mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      }
    }
  }
  const haloColor=new T.Color();
  return {reset,update,stats:()=>({bursts,hits,marks:marks.count,shells:shells.count,
    visiblePulses:lights.reduce((total,p)=>total+(p.life>0),0)})};
}
