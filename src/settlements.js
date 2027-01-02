import {plantMaterial,plantPatch} from './understory.js';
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
  const peak=h+(barn?4.6:small?3.45:inn?3.6:3.1);
  const verts=[],colors=[],finishes=[],indices=[],c=new THREE.Color(),walls=[];
  function face(col,A,B,C,D){
    c.setHex(col);
    // Share the diagonal within a face, never across wall/roof edges.
    const n=finishes.length;
    indices.push(n,n+1,n+2);
    if(D)indices.push(n,n+2,n+3);
    for(const v of D?[A,B,C,D]:[A,B,C]){
      verts.push(...v);colors.push(c.r,c.g,c.b);finishes.push(col===window?1:col===slate?2:col===wall?3:0);
    }
  }
  function box(col,x,y,z,w,height,d){
    const l=x-w/2,r=x+w/2,f=z+d/2,k=z-d/2,t=y+height;
    if(kind==='ruin'&&t>.48)walls.push(new THREE.Box3(new THREE.Vector3(l,y,k),new THREE.Vector3(r,t,f)));
    face(col,[l,y,f],[r,y,f],[r,t,f],[l,t,f]);
    face(col,[r,y,k],[l,y,k],[l,t,k],[r,t,k]);
    face(col,[l,y,k],[l,y,f],[l,t,f],[l,t,k]);
    face(col,[r,y,f],[r,y,k],[r,t,k],[r,t,f]);
    face(col,[l,t,f],[r,t,f],[r,t,k],[l,t,k]);
  }
  if(kind==='ruin'){
    // Low broken masonry courses, an empty doorway and a surviving chimney.
    const stones=[0x887e6a,0x67665b,0x98907d,0x827c73,0x757563];
    for(const side of [-1,1]){
      for(let i=0;i<12;i++){
        if(side>0&&(i===5||i===6))continue;
        const height=.42+2.55*Math.exp(-.32*i)+.57*Math.cos(i*1.16+side)**2;
        box(stones[(i+2+side)%5],i-5.5,-2,side*(b-.33),.998,2+height,.7);
      }
      for(let i=0;i<8;i++){
        const height=(side<0?2.54:.77)+.5*Math.cos(i*1.67)-.06*i;
        box(stones[i%5],side*(a-.37),-2,i-3.5,.74,2+height,1);
      }
    }
    box(0x645c51,-4.65,-2,-2.3,1.52,6.6,1.3);
    box(0x403e36,-4.65,4.6,-2.3,.96,.04,.79);
    for(let i=0;i<17;i++)box(stones[i%5],4*Math.sin(i*3.79),-1,3.2*Math.cos(i*7.1),.77,1.28+.17*Math.sin(i),.48);
    return geometry();
  }
  box(0x736d63,0,-2.8,0,width+.14,3.15,depth+.14);
  box(wall,0,.35,0,width,h-.35,depth);
  // Mirror the vertex order as well as coordinates on the gable ends.
  for(const s of [-1,1]){
    const e=(b+.53)*s,l=(-a-.48)*s,r=-l;
    face(wall,[a*s,h,b*s],[a*s,h,-b*s],[a*s,peak,0]);
    // A gambrel on the barns, pitched slate roofs and boxed eaves on houses.
    if(barn){
      const f=e*.65,k=peak-1.42;
      face(slate,[l,h-.22,e],[r,h-.22,e],[r,k,f],[l,k,f]);
      face(slate,[l,k,f],[r,k,f],[r,peak,0],[l,peak,0]);
      const X=s*a;
      for(const q of [-1,1]){
        const v=q*s;
        const A=[X,h,b*v],B=[X,k,f*q],C=[X,peak,0];
        face(wall,A,q>0?B:C,q>0?C:B);
      }
    }else{
      face(slate,[l,h-.22,e],[r,h-.22,e],[r,peak,0],[l,peak,0]);
    }
    // Close the overhang from the gable wall to the outer roof skin.
    const outer=a+.48,run=b+.53;
    const edge=(x,y,z)=>[x*s,y,z*s];
    const fascia=(y0,z0,y1,z1)=>{
      const corners=[edge(outer,y0,z0),edge(outer,y1,z1),edge(outer,y1-.19,z1),edge(outer,y0-.19,z0)];
      face(trim,...(z1>z0?corners:corners.reverse()));
    };
    for(const sign of [-1,1]){
      if(barn){
        fascia(h-.22,sign*run,peak-1.42,sign*run*.65);
        fascia(peak-1.42,sign*run*.65,peak,0);
      }else fascia(h-.22,sign*run,peak,0);
    }
    box(0x44443e,0,h-.43,e,width+1.08,.14,.18);
    box(trim,0,h-.44,s*(b+.27),width+.8,.13,.55);
    if(!church)box(0x555852,s*(a-.23),.18,s*(b+.12),.125,h-.42,.14);
    if(!barn&&!church){
      // Projecting dormers with cheek walls, fascia, glass and mullions.
      for(const x of inn?[-4.8,0,4.8]:[small?1.9:2.5]){
       const z=s*b*.76,Y=h+.43;
       // The side walls end where the main pitch meets the dormer eaves.
       const top=Y+2.31-.83*1.12/1.35;
       const along=y=>s*run*(peak-y)/(peak-h+.22);
       const L=x-1.12*s,R=x+1.12*s;
       const foot=peak-(peak-h+.22)*Math.abs(z)/run;
       face(wall,[L,foot,z],[R,foot,z],[R,top,z],[L,top,z]);
       for(const edge of [L,R]){
        const a=[edge,foot,z],b=[edge,top,z],c=[edge,top,along(top)];
        if(edge===R)face(wall,a,c,b);else face(wall,a,b,c);
       }
       box(wood,x,Y+.17,z+s*.037,1.61,1.17,.094);
       box(window,x,Y+.26,z+s*.093,1.4,.99,.064);
       box(wood,x,Y+.23,z+s*.13,.09,1.05,.05);
       face(wall,[L,top,z],[R,top,z],[x,Y+2.31,z]);
       for(const q of [-1,1]){
        const A=[x+q*1.35,Y+1.48,z+s*.21],B=[x,Y+2.31,z+s*.21];
        const C=[x,Y+2.31,along(Y+2.31)],D=[x+q*1.35,Y+1.48,along(Y+1.48)];
        if(s*q<0)face(slate,A,B,C,D);else face(slate,D,C,B,A);
        const under=P=>[P[0],P[1]-.12,P[2]];
        if(s*q<0)face(trim,under(A),under(B),B,A);
        else face(trim,under(B),under(A),A,B);
       }
      }
    }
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
  if(barn){
    // Slatted roof ventilators.
    for(const x of [-5,5]){
      box(trim,x,peak-.32,0,2.05,1.33,1.64);
      for(const y of [.13,.42,.71])box(wood,x,peak+y,0,2.21,.097,1.76);
      box(slate,x,peak+.97,0,2.55,.24,2.02);
    }
  }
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
  return geometry();
  function geometry(){
    const g=new THREE.BufferGeometry();
    if(walls.length)g.userData.walls=walls;
    g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setAttribute('finish',new THREE.Float32BufferAttribute(finishes,1));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }
}

// Static lots share island-wide batches. The sun sees a small moving
// section of the island, so reject empty shadow passes by occupied tile.
// Keep the original instance order for collisions and the main camera.
function restrictShadows(mesh){
  const cells=new Map(),matrix=new THREE.Matrix4(),box=new THREE.Box3();
  if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,matrix);
    const key=Math.floor(matrix.elements[12]/192)+','+Math.floor(matrix.elements[14]/192);
    if(!cells.has(key))cells.set(key,new THREE.Box3());
    cells.get(key).union(box.copy(mesh.geometry.boundingBox).applyMatrix4(matrix));
  }
  const bounds=Array.from(cells.values(),b=>b.expandByScalar(2));
  const frustum=new THREE.Frustum();
  let count;
  mesh.onBeforeShadow=function(renderer,object,view,light){
    count=this.count;
    matrix.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse).multiply(this.matrixWorld);
    frustum.setFromProjectionMatrix(matrix);
    for(let i=0;i<bounds.length;i++)if(frustum.intersectsBox(bounds[i]))return;
    this.count=0;
  };
  mesh.onAfterShadow=function(){this.count=count;};
}

// Windbreaks and garden hedges sit on the back of individual house lots.
function plantGardens(scene,buildings,roads){
  const plants=[];
  for(const p of buildings){
    if(p.kind==='barn'||p.kind==='ruin')continue;
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    const count=p.tint>.96?5:3;
    for(let i=0;i<count;i++){
      const u=(i-(count-1)*.5)*3.2,v=-p.depth*.5-5-Math.sin(i+p.x)*.78;
      const x=p.x+u*c+v*s,z=p.z-u*s+v*c;
      if(groundWearAt(x,z)>.24||runwayInfluence(x,z)>.001||nearCorridor(x,z))continue;
      const h=heightAt(x,z);
      if(Math.abs(h-p.y)>3)continue;
      const r=1.6+.38*Math.cos(x)+((i===0||i===count-1)&&p.tint>.89?1.14:0);
      plants.push({x,y:h,z,r});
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
        plants.push({x,y:heightAt(x,z),z,r});
      }
    }
  }
  if(!plants.length)return;
  const mesh=new THREE.InstancedMesh(plantPatch('hedge'),plantMaterial('hedge'),plants.length);
  mesh.name='Garden hedge';
  mesh.userData.brush=true;
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  plants.forEach(({x,y,z,r},i)=>{
    dummy.position.set(x,y,z);dummy.scale.set(r*.98,r*(1.06+.19*Math.cos(z)),r*.78);dummy.rotation.y=x;
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    mesh.setColorAt(i,color.setHex(i%3===0?0x91a34c:0x607a3f));
  });
  mesh.castShadow=mesh.receiveShadow=true;
  restrictShadows(mesh);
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
      shader.vertexShader='attribute float finish; varying vec3 siding; varying vec3 localWall;\n'+shader.vertexShader
        .replace('#include <color_vertex>',`#include <color_vertex>
          localWall=position;
          float tone=fract(instanceMatrix[3].x*.37+instanceMatrix[3].z*.13);
          if(finish==2. && tone>.66)vColor.xyz=mix(vColor.xyz,vec3(.16,.105,.067),.69);
          if(finish==3. && tone<.25)vColor.xyz*=vec3(.69,.78,.85);
          if(finish==2. && tone<.37)vColor.xyz=vec3(.072,.086,.093);
          if(finish==3. && tone>.73)vColor.xyz*=vec3(.84,.72,.49);
          siding=vec3(position.x+(finish==2.?0.:position.z),finish,step(.38,tone));`);
      shader.fragmentShader='varying vec3 siding; varying vec3 localWall;\n'+shader.fragmentShader
        .replace('#include <color_fragment>',`#include <color_fragment>
          float closeUp=1.-smoothstep(.06,.38,fwidth(siding.x));
          float tile=localWall.y*4.3;
          float line=abs(fract(tile+.5)-.5);
          float seam=abs(fract(localWall.x*2.7+.5*mod(floor(tile),2.))-.5);
          float grain=abs(fract(siding.x*3.92)-.5);
          float aa=1.-smoothstep(.16,.83,fwidth(tile)+fwidth(grain));
          if(abs(siding.y-2.)<.1)diffuseColor.rgb*=1.-aa*(.23*(1.-smoothstep(.01,.16,line))+.11*(1.-smoothstep(.02,.12,seam)));
          if(siding.y>2.5)diffuseColor.rgb*=.91-.17*closeUp*(1.-smoothstep(.01,.18,grain));
          diffuseColor.rgb*=.65+.35*smoothstep(.0,1.41,localWall.y);
          if(abs(siding.y-1.)<.1){
            float reflection=smoothstep(.22,.74,fract(localWall.y*.51+.1));
            diffuseColor.rgb*=mix(vec3(.48,.52,.57),vec3(1.63,1.51,1.46),reflection);
          }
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
      mesh.userData.fracture=[lots[0].width,lots[0].depth];
      if(kind==='ruin')mesh.userData.solidBounds=mesh.geometry.userData.walls;
      if(kind==='church'){
        const bound=(x,y,z,w,h,d)=>new THREE.Box3(new THREE.Vector3(x-w/2,y,z-d/2),new THREE.Vector3(x+w/2,y+h,z+d/2));
        mesh.userData.solidBounds=[bound(0,-2,0,17,11.6,12),bound(-5.5,9,0,5.6,6,5.6),bound(-5.5,15,0,3.8,4,3.8),bound(-5.5,19,0,1.9,5.7,1.9)];
      }
      for(const [i,p] of lots.entries()){
        dummy.position.set(p.x,p.y,p.z);dummy.rotation.y=p.yaw;
        dummy.scale.set(.98+.07*Math.cos(p.z),.97+.1*Math.sin(p.x),1);dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
        mesh.setColorAt(i,tint.setRGB(p.tint,p.tint*.97,.44+p.tint*.52));
        groundPad(p.x,p.z,p.width*.85+3,p.depth*.93+3,p.yaw,p.remote?.12:.23);
        groundPad(p.x,p.z,p.width*.64,p.depth*.69,p.yaw,kind==='ruin'?.17:.98);
      }
      mesh.computeBoundingSphere();mesh.castShadow=mesh.receiveShadow=true;
      restrictShadows(mesh);
      group.add(mesh);
    }
    for(const path of roads)paintLane(path,3.6,.68);
    for(const path of data.bridgeRoads)paintLane(path,3.8,.72);
    for(const p of data.turnouts)groundPad(p.x,p.z,13,13,0,.59);
    for(const path of drives)paintLane(path,2.4,.51);
    for(const path of data.trails)paintLane(path,1.45,.46,true);
    plantGardens(scene,buildings,roads);
    mapFarms(towns,buildings,data.fields);
    commitGround();
    scene.add(group);
    Object.assign(stats,{ready:true,towns,roads,buildings,bridgeRoads:data.bridgeRoads,links:roads.length-towns.length-towns.reduce((n,t)=>n+t.farms,0),
      trails:data.trails,batches:group.children.length,installMs:performance.now()-start});
  };
  worker.postMessage({seed:getTerrainSeed(),obstacles:obstacles.map(({x,z})=>({x,z})),tracks});
  return stats;
}
