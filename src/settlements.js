import * as THREE from 'three';
import { getTerrainSeed, heightAt, nearCorridor, runwayInfluence } from './heightcore.js';
import { mapFarms, groundPad, commitGround, paintLane, groundWearAt } from './asset-ground.js';

// One coloured mesh per architectural style. All distances in metres,
// ridge along X, front door facing local +Z, plinth embedded below grade.
function building(kind,width,depth){
  const barn=kind==='barn',church=kind==='church',inn=kind==='inn'||church,small=kind==='cottage';
  const wall=church?0xb7ae9c:barn?0xa04430:inn?0xddba79:small?0xb55940:0xeee1c3;
  const slate=church?0x39464a:barn?0x595c5e:small?0x41494b:inn?0x674335:0x9f4f35;
  const wood=0xefe3c9,trim=0x56493a,window=0x25394a;
  const a=width/2,b=depth/2,h=barn?5.7:inn?6.6:small?3.2:4.1;
  const peak=h+(barn?4:3);
  const verts=[],colors=[],finishes=[],c=new THREE.Color();
  function face(col,A,B,C,D){
    c.setHex(col);
    for(const v of D?[A,B,C,A,C,D]:[A,B,C]){
      verts.push(...v);colors.push(c.r,c.g,c.b);finishes.push(col===window?1:col===slate?2:col===wall?3:0);
    }
  }
  function box(col,x,y,z,w,height,d){
    const l=x-w/2,r=x+w/2,f=z+d/2,k=z-d/2,t=y+height;
    face(col,[l,y,f],[r,y,f],[r,t,f],[l,t,f]);
    face(col,[r,y,k],[l,y,k],[l,t,k],[r,t,k]);
    face(col,[l,y,k],[l,y,f],[l,t,f],[l,t,k]);
    face(col,[r,y,f],[r,y,k],[r,t,k],[r,t,f]);
    face(col,[l,t,f],[r,t,f],[r,t,k],[l,t,k]);
  }
  box(0x736d63,0,-2.8,0,width+.14,3.15,depth+.14);
  box(wall,0,.35,0,width,h-.35,depth);
  // Mirror the vertex order as well as coordinates on the gable ends.
  for(const s of [-1,1]){
    const e=(b+.53)*s,l=(-a-.48)*s,r=-l;
    face(wall,[a*s,h,b*s],[a*s,h,-b*s],[a*s,peak,0]);
    face(slate,[l,h-.22,e],[r,h-.22,e],[r,peak,0],[l,peak,0]);
    face(trim,[l,h-.41,e],[r,h-.41,e],[r,h-.22,e],[l,h-.22,e]);
    function panel(col,x,y,w,height,out){
      const z=(b+out)*s,L=x-w*.5*s,R=x+w*.5*s;
      face(col,[L,y,z],[R,y,z],[R,y+height,z],[L,y+height,z]);
    }
    for(const x of [-a+.12,a-.12])panel(wood,x,.35,.21,h-.7,.04);
    if(barn){
      panel(wood,0,.33,6.6,4.52,.04);
      panel(0x653329,0,.33,6.15,4.28,.08);
      panel(wood,0,.33,.15,4.28,.12);
      for(const q of [-1,1]){
        for(const slope of [-1,1]){
          const x=q*1.52,z=s*(b+.16),y=2.46;
          const dx=1.48*s,dy=2.06*s*slope;
          face(wood,[x-dx,y-dy-.11,z],[x+dx,y+dy-.11,z],[x+dx,y+dy+.11,z],[x-dx,y-dy+.11,z]);
        }
      }
      for(const x of [-7,7])panel(window,x,3,2.4,.85,.05);
    }else{
      panel(trim,0,.33,1.52,2.33,.07);
      box(0x878278,0,-1,s*(b+.47),2.1,1.34,1.05);
      for(const y of inn?[1.1,4.1]:[1.1])for(const x of inn?[-6,-3,3,6]:[-3.4,3.4]){
        panel(wood,x,y,1.72,1.52,.045);
        panel(window,x,y+.12,1.46,1.27,.085);
        panel(wood,x,y+.12,.09,1.27,.11);
      }
    }
    // Timber gable trim, framed side windows and a shaded entrance.
    const sidePane=(col,z,y,w,ht,out)=>{
      const x=s*(a+out),l=z+s*w*.5,r=z-s*w*.5;
      face(col,[x,y,l],[x,y,r],[x,y+ht,r],[x,y+ht,l]);
    };
    for(const z of [-b*.52,b*.52])for(const y of barn?[2.9]:inn?[1.1,4.1]:[1.1]){
      const wh=barn?.96:1.55;
      sidePane(wood,z,y,1.8,wh,.025);
      sidePane(window,z,y+.11,1.56,wh-.22,.06);
      sidePane(wood,z,y+.11,.09,wh-.22,.09);
      sidePane(wood,z,y+wh*.56,1.6,.08,.10);
    }
    sidePane(wood,0,h-.2,depth,.18,.04);
    sidePane(wood,0,h+.16,1.4,1.39,.025);
    if(barn){
      for(let j=0;j<4;j++)panel(trim,-6+j*4,4.85,2.1,.29,.12);
      for(const q of [-1,1])box(trim,q*(a-.4),.15,s*(b+.16),.14,h-.5,.16);
    }else{
      box(slate,0,2.72,s*(b+.54),2.72,.17,1.25);
      for(const q of [-1,1])box(wood,q*.93,.32,s*(b+.86),.13,2.4,.13);
      panel(window,0,1.48,.93,.8,.104);
      panel(wood,0,1.83,.96,.08,.127);
      for(const y of inn?[1.1,4.1]:[1.1])for(const x of inn?[-6,-3,3,6]:[-3.4,3.4]){
        panel(wood,x,y+.84,1.48,.084,.132);
        panel(trim,x,y-.11,1.96,.14,.12);
        if(!inn)for(const q of [-1,1])panel(0x465746,x+q*1.07,y,.36,1.52,.092);
      }
    }
    // A small loft window on each end.
    const x=(a+.05)*s;
    face(window,[x,h+.29,.57*s],[x,h+.29,-.57*s],[x,h+1.4,-.57*s],[x,h+1.4,.57*s]);
  }
  box(slate,0,peak-.11,0,width+1,.18,.27);
  if(church){
    const x=-a+2.5;
    box(wall,x,.3,0,5,14,5);
    for(const s of [-1,1]){
      box(window,x,10.6,s*2.52,1.3,2.7,.1);
      box(window,x+s*2.52,10.6,0,.1,2.7,1.3);
      const d=2.95*s,tip=[x,23,0];
      face(slate,[x-d,14,d],[x+d,14,d],tip);
      face(slate,[x+d,14,d],[x+d,14,-d],tip);
    }
    box(trim,x,13.8,0,5.6,.38,5.6);
    box(trim,x,22,0,.18,2.7,.18);box(trim,x,23.9,0,1.4,.15,.15);
  }else if(!barn){
    box(0x955842,-a*.59,h,1,.85,peak-h+.81,.85);
    box(trim,-a*.59,peak+.78,1,1,.2,1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('finish',new THREE.Float32BufferAttribute(finishes,1));
  g.computeVertexNormals();
  return g;
}

// Windbreaks and garden hedges sit on the back of individual house lots.
function plantGardens(scene,buildings,roads){
  const plants=[];
  for(const p of buildings){
    if(p.kind==='barn')continue;
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const count=p.tint>.96?5:3;
    for(let i=0;i<count;i++){
      const u=(i-(count-1)*.5)*3.2,v=-p.depth*.5-5-Math.sin(i+p.x)*.78;
      const x=p.x+u*c+v*s,z=p.z-u*s+v*c;
      if(groundWearAt(x,z)>.24||runwayInfluence(x,z)>.001||nearCorridor(x,z))continue;
      const h=heightAt(x,z);
      if(Math.abs(h-p.y)>3)continue;
      const r=1.6+.38*Math.cos(x)+((i===0||i===count-1)&&p.tint>.89?1.14:0);
      plants.push({x,y:h+r*.43,z,r});
    }
  }
  // Sparse hedgerows beside lanes. The wear atlas includes driveways.
  for(const path of roads){
    for(let i=3;i<path.length-3;i++){
      const p=path[i],a=path[i-1],len=Math.hypot(p.x-a.x,p.z-a.z);
      if(len<5||Math.sin(p.x*.017+p.z*.038)<.65)continue;
      for(let j=0;j<4;j++){
        const d=6.9+.43*Math.sin(p.x+j),t=j*.23;
        const x=p.x+(a.x-p.x)*t+(p.z-a.z)*d/len,z=p.z+(a.z-p.z)*t-(p.x-a.x)*d/len;
        if(groundWearAt(x,z)>.085||nearCorridor(x,z)||runwayInfluence(x,z)>.001)continue;
        const r=.73+.58*Math.abs(Math.sin(z));
        plants.push({x,y:heightAt(x,z)+r*.26,z,r});
      }
    }
  }
  if(!plants.length)return;
  const hedge=new THREE.IcosahedronGeometry(1,1);
  const pos=hedge.attributes.position,tones=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const r=1+.14*Math.sin(x*11+y*5)*Math.cos(z*8),v=.79+.46*y+.72*(r-1);
    pos.setXYZ(i,x*r,y*r,z*r);tones.push(v,v,v*.91);
  }
  hedge.computeVertexNormals();
  hedge.setAttribute('color',new THREE.Float32BufferAttribute(tones,3));
  const mesh=new THREE.InstancedMesh(hedge,
    new THREE.MeshStandardMaterial({roughness:1,vertexColors:true}),plants.length);
  mesh.name='Garden hedge';
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  plants.forEach(({x,y,z,r},i)=>{
    dummy.position.set(x,y,z);dummy.scale.set(r*1.3,r*1.24,r);dummy.rotation.y=x;
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    mesh.setColorAt(i,color.setHex(i%3===0?0x627334:0x445d30));
  });
  mesh.castShadow=mesh.receiveShadow=true;
  scene.add(mesh);
}

export function createSettlements(scene,obstacles,tracks){
  const stats={ready:false,failed:false};
  const worker=new Worker(new URL('./settlement-worker.js',import.meta.url),{type:'module'});
  worker.onerror=event=>{stats.failed=true;worker.terminate();console.warn('Settlement planning failed',event.message);};
  worker.onmessage=({data})=>{
    worker.terminate();
    const start=performance.now();
    const {roads,drives,buildings,towns}=data;
    const church=buildings.find(b=>b.kind==='inn');
    if(church)church.kind='church';
    const group=new THREE.Group();
    group.name='Villages and farmsteads';
    group.userData.collisionObstacle=true;
    const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.84});
    const base=mat.onBeforeCompile;
    mat.onBeforeCompile=(shader,renderer)=>{
      base.call(mat,shader,renderer);
      shader.vertexShader='attribute float finish; varying vec3 siding;\n'+shader.vertexShader
        .replace('#include <color_vertex>',`#include <color_vertex>
          float tone=fract(instanceMatrix[3].x*.37);
          if(finish==2. && tone<.37)vColor.xyz=vec3(.072,.086,.093);
          if(finish==3. && tone>.73)vColor.xyz*=vec3(.84,.72,.49);
          siding=vec3(position.x+(finish==2.?0.:position.z),finish,step(.38,tone));`);
      shader.fragmentShader='varying vec3 siding;\n'+shader.fragmentShader
        .replace('#include <color_fragment>',`#include <color_fragment>
          float closeUp=1.-smoothstep(.06,.38,fwidth(siding.x));
          if(siding.y>1.5) diffuseColor.rgb*=1.-closeUp*.18*pow(.5+.5*cos(siding.x*11.),4.);
          float litPane=(abs(siding.y-1.)<.1?siding.z:0.);`)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          #ifdef USE_FOG
            totalEmissiveRadiance+=vec3(1.,.51,.16)*litPane*(1.-smoothstep(.02,.53,uAtmSunPower));
          #endif`);
    };
    const dummy=new THREE.Object3D(),tint=new THREE.Color();
    for(const kind of new Set(buildings.map(p=>p.kind))){
      const lots=buildings.filter(p=>p.kind===kind);
      const mesh=new THREE.InstancedMesh(building(kind,lots[0].width,lots[0].depth),mat,lots.length);
      mesh.name=kind;
      if(kind==='church'){
        const bound=(x,y,z,w,h,d)=>new THREE.Box3(new THREE.Vector3(x-w/2,y,z-d/2),new THREE.Vector3(x+w/2,y+h,z+d/2));
        mesh.userData.solidBounds=[bound(0,-2,0,17,11.6,12),bound(-5.5,9,0,5.6,6,5.6),bound(-5.5,15,0,3.8,4,3.8),bound(-5.5,19,0,1.9,5.7,1.9)];
      }
      for(const [i,p] of lots.entries()){
        dummy.position.set(p.x,p.y,p.z);dummy.rotation.y=p.yaw;
        dummy.scale.set(.98+.07*Math.cos(p.z),.97+.1*Math.sin(p.x),1);dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
        mesh.setColorAt(i,tint.setRGB(p.tint,p.tint*.97,.44+p.tint*.52));
        groundPad(p.x,p.z,p.width*.85+3,p.depth*.93+3,p.yaw,.23);
        groundPad(p.x,p.z,p.width*.64,p.depth*.69,p.yaw,.98);
      }
      mesh.computeBoundingSphere();mesh.castShadow=mesh.receiveShadow=true;
      group.add(mesh);
    }
    for(const path of roads)paintLane(path,3.6,.68);
    for(const path of drives)paintLane(path,2.4,.51);
    plantGardens(scene,buildings,roads);
    mapFarms(towns,buildings);
    commitGround();
    scene.add(group);
    Object.assign(stats,{ready:true,towns,roads,buildings,links:roads.length-towns.length-towns.reduce((n,t)=>n+t.farms,0),
      batches:group.children.length,installMs:performance.now()-start});
  };
  worker.postMessage({seed:getTerrainSeed(),obstacles:obstacles.map(({x,z})=>({x,z})),tracks});
  return stats;
}
