import * as T from 'three';
import {model} from './scenery.js';
import {groundPad,paintLane} from './asset-ground.js';
import {heightAt} from './heightcore.js';

const steel=0x51616a, dark=0x243139, white=0xe6e6db, concrete=0xa9aea9, gold=0xf9bd3e;
const v=(x,y,z)=>new T.Vector3(x,y,z), pi=Math.PI;
const towers={
  civil:{build:civilTower,lamp:[0,18.28,0]},
  military:{build:militaryTower,lamp:[0,19.75,0]},
  test:{build:testTower,lamp:[0,23.62,-2.68]},
  alpine:{build:alpineTower,lamp:[1.81,15.43,0]}
};

// Paint fine seams, reflected light and lettering once. All opaque structure,
// including untextured trim, shares this map and a single material.
const size=2048, glass=[8,8,1008,240],wall=[1040,8,496,1008];
const door=[8,264,1008,480],facade=[8,760,1008,464];
const title=[8,1240,1008,136],number=i=>[1040+(i%2)*432,1040+Math.floor(i/2)*192,384,176];
const sign=i=>[8+(i%4)*504,1456+Math.floor(i/4)*176,488,128];
function atlas(fields){
  const c=document.createElement('canvas');
  c.width=c.height=size/2;
  // Lay out in design pixels, upload only a 1024 square texture.
  const g=c.getContext('2d');
  g.scale(.5,.5);
  const fill=(color,x,y,w,h)=>{g.fillStyle=color;g.fillRect(x,y,w,h);};
  function shade(x,y,w,h,...colors){
    const gradient=g.createLinearGradient(x,y,x,y+h);
    colors.forEach((s,i)=>gradient.addColorStop(i/(colors.length-1),s));
    fill(gradient,x,y,w,h);
  }
  function tile([x,y,w,h],draw){
    g.save();g.translate(x,y);g.beginPath();g.rect(0,0,w,h);g.clip();
    draw(w,h);g.restore();
  }
  function label(region,text,bg,fg){
    tile(region,(w,h)=>{
      fill(bg,0,0,w,h);
      g.textBaseline='middle';g.textAlign='center';g.fillStyle=fg;
      g.font='bold '+Math.floor(h*.72)+'px Arial, sans-serif';
      g.fillText(text,w/2,h*.54,w*.91);
    });
  }
  fill('white',0,0,size,size);
  tile(glass,(w,h)=>{
    shade(0,0,w,h,'#122434','#29485b','#638293','#385463','#1d3546','#101f2a');
    for(let i=0;i<4;i++){
      const x=i*w/4;
      fill(i%2?'#07182c26':'#bde6ff09',x,0,w/4,h);
      g.save();g.translate(x+101,0);g.transform(1,0,-.4,1,0,0);
      fill('#b3e4ff18',0,0,35,h);fill('#c4ecff18',41,0,6,h);g.restore();
      // Instrument desks, occasional monitors, and the sun visor along the header.
      fill('#07131e94',x,h*.81,w/4,h*.19);
      fill('#07131e7b',x,0,w/4,18+i%2*14);
      if(i!==1){
        const left=x+72+i*18;
        fill('#0f1926ce',left,h*.68,62,34);
        fill('#628c9f8a',left+3,h*.68+2,56,3);
        fill('#091621',left+27,h*.68+34,8,11);
      }
      fill('#0d1f2b',x,0,8,h);fill('#798c91',x+8,0,3,h);
    }
    fill('#162632',w-5,0,5,h);
  });
  tile(wall,(w,h)=>{
    shade(0,0,w,h,'#82898a','#efefee','#ffffff','#e5e6e2','#abaeab');
    for(let j=0;j<20;j++){
      fill('#3c41451d',0,j*51,w,2);fill('#ffffff66',0,j*51+2,w,2);
    }
    for(let j=0;j<3;j++){
      const y=95+260*j;
      fill('#60696d',83,y,330,132);fill('#eceeea',89,y+6,318,120);
      for(let k=0;k<4;k++)shade(95+k*78,y+12,73,109,'#162636','#415567','#254050');
      fill('#687375',75,y+131,346,7);
      shade(76,y+138,345,29,'#14223466','#15253700');
    }
    for(let j=0;j<10;j++)fill('#404d52',149,867+j*8,198,5);
    for(const x of [25,456]){
      fill('#28333e44',x+7,0,12,h);fill('#c0c5c6',x,0,12,h);
      fill('#ffffff94',x+1,0,3,h);
      for(let y=42;y<h;y+=155)fill('#57636b',x-3,y,18,6);
    }
  });
  tile(door,(w,h)=>{
    for(let k=0;k<8;k++){
      const x=k*126;
      shade(x,0,126,h,'#151e1c','#535b50','#62685a','#393f35');
      for(let j=0;j<40;j++){
        fill('#16201866',x,j*12,126,2);fill('#ddddbb36',x,j*12+2,126,1);
      }
      fill('#282e27',x,0,5,h);fill('#999b83',x+5,0,2,h);
      fill('#c4b271',x+10,320,103,7);
      if(k===1||k===6){
        fill('#232d28',x+14,106,98,57);fill('#60726b',x+19,110,88,42);
        fill('#293430',x+60,108,5,45);
      }
    }
    fill('#171f19',499,0,10,h);fill('#1d231f',0,h-11,w,11);
  });
  tile(facade,(w,h)=>{
    shade(0,0,w,h,'#868c8d','#eaeae2','#b5bbba');
    for(let i=0;i<80;i++)fill('#4d5e6740',i*13,0,2,h);
    for(let i=0;i<4;i++){
      const x=i*252;
      fill('#34434b',x+10,77,232,133);
      for(let j=0;j<3;j++)shade(x+16+74*j,83,70,121,'#102031','#547689','#233946');
      fill('#f1f0eb',x+4,209,244,10);
      shade(x+5,219,242,42,'#12283977','#12283900');
    }
    fill('#b13b20',0,h-69,w,12);fill('#47545b',0,h-57,w,57);
  });
  label(title,'MERIDIAN   /   RANGE CONTROL','#203642','#f4f2dc');
  for(let i=0;i<3;i++)label(number(i),'V  0'+(i+1),'#222923','#f4dc97');
  fields.forEach((r,i)=>label(sign(i),r.name.toUpperCase(),'#182834','#f8f6df'));
  const map=new T.CanvasTexture(c);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.MeshStandardMaterial({map,vertexColors:true,roughness:.71});
}

// Emit a quad from left to right as seen from outside. The rest of the
// batch samples a white swatch at the top right of the atlas.
function structure(){
  const m=model(),panels=[];
  function panel(region,a,b,c,d,tint=0xffffff){
    panels.push({region,a,b,c,d,tint});
  }
  function face(region,x,y,z,w,h){
    const p=(u,t)=>v(x,y+t*h/2,z-u*w/2);
    panel(region,p(-1,-1),p(1,-1),p(1,1),p(-1,1));
  }
  function solid(x,y,z,w,h,d){
    m.bounds.push(new T.Box3(v(x-w/2,y-h/2,z-d/2),v(x+w/2,y+h/2,z+d/2)));
  }
  function geometry(){
    for(const {a,b,c,d,tint} of panels){
      const quad=new T.BufferGeometry().setFromPoints([a,b,d,b,c,d]);
      quad.computeVertexNormals();m.part(quad,tint,0,0,0,false);
    }
    const geo=m.finish(),count=geo.attributes.position.count;
    const uv=new Float32Array(count*2).fill(.99);
    let offset=(count-panels.length*6)*2;
    for(const {region:[x,y,w,h]} of panels){
      const l=(x+1)/size,r=(x+w-1)/size,t=1-(y+1)/size,b=1-(y+h-1)/size;
      uv.set([l,b,r,b,l,t,r,b,r,t,l,t],offset);offset+=12;
    }
    geo.setAttribute('uv',new T.BufferAttribute(uv,2));
    return geo;
  }
  return {...m,panel,face,solid,geometry};
}

// Each level is a single opaque batch. Only the detailed mesh registers
// contact volumes, so switching levels never changes the collision world.
function install(group,mat,name,at,heading,distance,build){
  const lod=new T.LOD();
  lod.userData.fracture=build===shelters?[34,130]:build===rangeControl?[21,91]:[12,12];
  lod.position.copy(at);lod.rotation.y=heading;lod.name=name;
  for(const near of [true,false]){
    const m=structure();
    build(m,near);
    const mesh=new T.Mesh(m.geometry(),mat);
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;
    mesh.userData.solidBounds=near?m.bounds:[];
    mesh.visible=near;
    lod.addLevel(mesh,near?0:distance,.1);
  }
  group.add(lod);
}

function civilTower(m,near,index){
  const stone=0xebe8da,band=0x235378,accent=0xd35829;
  const {box,part,beam,face,panel,solid}=m;
  const n=8,a=pi/n;
  // Radius is measured to a face. +X looks out across the strip.
  const drum=(hex,bottom,top,lo,hi)=>part(new T.CylinderGeometry(top/Math.cos(a),
    bottom/Math.cos(a),hi-lo,n,1,false,a),hex,0,(lo+hi)/2,0,false);
  const post=(hex,x,y,z,rad,h)=>part(new T.CylinderGeometry(rad,rad,h,8),hex,x,y,z,false);
  const point=(angle,radius,y,dz=0)=>v(radius*Math.cos(angle)+dz*Math.sin(angle),y,
    dz*Math.cos(angle)-radius*Math.sin(angle));
  drum(steel,3.8,3.65,-1,.21);
  drum(concrete,3,2.77,.2,.99);
  drum(stone,2.69,2.07,.98,9.52);
  drum(band,2.08,2.12,9.5,10.06);
  drum(steel,2.18,3.48,10.05,11.33);
  drum(band,4.14,4.14,11.32,11.64);
  drum(white,4.16,4.16,11.63,11.79);
  drum(band,3.13,3.12,11.78,12.41);
  drum(dark,3.01,3.39,12.4,14.58);
  drum(steel,3.88,3.96,14.57,14.78);
  drum(accent,3.97,3.97,14.77,14.96);
  drum(white,3.96,3.29,14.95,15.31);
  drum(band,1.58,1.43,15.3,15.92);
  post(steel,0,16.98,0,.108,2.22);
  post(dark,0,18.05,0,.34,.19);
  solid(0,.5,0,6.6,1,6.6);solid(0,5.5,0,4.94,9,4.94);
  solid(0,10.7,0,6,1.4,6);solid(0,12,0,8.2,1.3,8.2);
  solid(0,13.7,0,6.8,2.3,6.8);solid(0,15,0,7.6,.6,7.6);
  solid(0,16.8,0,.52,3,.52);
  for(let i=0;i<n;i++){
    const angle=i*2*a;
    const edge=(rad,y,k)=>point(angle,rad,y,k*rad*Math.tan(a));
    const bl=edge(3.045,12.39,1),br=edge(3.045,12.39,-1);
    const tl=edge(3.435,14.59,1),tr=edge(3.435,14.59,-1);
    panel(glass,bl,br,tr,tl,i%3===0?0xcad4dd:0xffffff);
    if(i%2===0){
      const p=(s,h,rad)=>point(angle,rad,h,s);
      panel(wall,p(1.05,1,2.718),p(-1.05,1,2.718),p(-.81,9.5,2.097),p(.81,9.5,2.097),stone);
    }
    if(!near)continue;
    beam(white,bl,tl,.115);
    beam(steel,point(angle,3.06,12.4),point(angle,3.45,14.57),.085);
    beam(dark,bl,br,.12);
    beam(band,edge(1.99,9.91,1),edge(3.8,11.36,1),.2);
    beam(steel,edge(2.7,.98,1),edge(2.09,9.56,1),.09);
    for(const y of [12.17,12.67])beam(steel,edge(4.09,y,1),edge(4.09,y,-1),.055);
    for(const k of [0,1])beam(steel,edge(4.09,11.76,k),edge(4.09,12.71,k),.061);
  }
  if(!near)return;
  // Entrance, stair nosings, awning and field identifier.
  for(let i=0;i<4;i++)box(concrete,4.47-.32*i,.085+.17*i,0,.37,.19,2,false);
  box(steel,3.08,.46,0,.92,.79,2.39,false);
  box(dark,2.72,2,0,.27,2.49,1.63,false);
  box(band,2.87,1.98,0,.09,2.26,1.38,false);
  face(glass,2.928,2.23,0,1.13,1.18);
  box(white,2.96,1.88,.55,.08,.23,.055,false);
  box(steel,3.21,3.33,0,1.58,.18,2.57,false);
  box(accent,4,3.34,0,.05,.17,2.57,false);
  box(band,2.59,3.94,0,.25,.96,3.41,false);
  face(sign(index),2.73,3.94,0,3.28,.86);
  solid(3.06,1.73,0,1.24,3.47,2.4);
  for(const s of [-1,1]){
    beam(steel,v(4.53,1.07,s*.92),v(3.11,1.86,s*.92),.062);
    for(const x of [3.19,4.49])box(steel,x,x>4?.56:1.28,s*.92,.065,1.04,.065,false);
    post(steel,s*2.08,16.23,-.74,.061,2.07);
    post(accent,s*2.08,17.42,-.74,.064,.32);
    box(steel,s*2.08,16.48,-.74,.064,.081,1.46,false);
    box(steel,s*2.08,16.85,-.74,.067,.088,.93,false);
    box(steel,-1.7,15.49,s*1.14,1.12,.54,.82,false);
    for(let i=0;i<5;i++)box(dark,-1.7,15.77,s*1.14+.125*(i-2),.98,.036,.076,false);
  }
  post(white,0,17.73,0,.24,.46);
  post(accent,0,17.41,0,.28,.19);
}

// All buildings face +X. Keep rails and mullions in the same static mesh
// as the walls. Only large structural elements get collision volumes.
function railing(m,a,b,spans,color=steel){
  for(const y of [.46,1]){
    const up=v(0,y,0);
    m.beam(color,a.clone().add(up),b.clone().add(up),.063);
  }
  for(let i=0;i<spans;i++){
    const p=a.clone().lerp(b,i/spans);
    m.box(color,p.x,p.y+.5,p.z,.075,1.05,.075,false);
  }
}
function terrace(m,x,y,z,rx,rz,color){
  const ring=[v(x+rx,y,z+rz),v(x+rx,y,z-rz),v(x-rx,y,z-rz),v(x-rx,y,z+rz)];
  ring.forEach((p,i)=>railing(m,p,ring[(i+1)%4],Math.ceil((i%2?rx:rz)*1.3),color));
}

function militaryTower(m,near,index){
  const {box,beam,part,panel,solid,face}=m;
  const olive=0x747c67,shadow=0x373f36,sand=0xc4bc99;
  // Paired reinforced stair cores support a wide cantilevered watch room.
  box(steel,0,-.17,0,8.5,1.1,12.4);
  box(olive,0,2.1,0,7.8,3.55,11.8);
  box(shadow,0,3.96,0,8.18,.27,12.1,false);
  box(shadow,-1.58,8.1,0,2.86,8.32,7.4);
  for(const s of [-1,1]){
    box(olive,.07,8.07,s*3.18,5.7,8.2,2.35);
    box(sand,2.97,8.08,s*3.93,.18,8.23,.56,false);
    face(wall,2.96,8.16,s*2.9,1.47,7.86);
    const side=(u,y)=>v(s*u,y,s*4.4);
    panel(wall,side(-1.3,4.1),side(1.3,4.1),side(1.3,12.04),side(-1.3,12.04),olive);
    face(glass,3.94,2.35,s*3.69,3.65,1.02);
    for(const x of [-2.56,2.56]){
      beam(shadow,v(x,9.73,s*4.06),v(x,12.27,s*6.02),.53);
      if(near)box(shadow,x,8.07,s*4.4,.31,8.29,.19,false);
    }
    if(near){
      for(const x of [-4,4])box(shadow,x,2.09,s*5.68,.37,3.62,.45,false);
      for(let j=0;j<7;j++)box(steel,-3.04,6.65+j*.38,s*1.59,.23,.17,2.7,false);
      for(const x of [-2.7,2.7])box(steel,x,2.16,s*5.92,.56,3.7,.17,false);
      for(let j=0;j<2;j++){
        const x=s*(-1.16+j*2.43);
        panel(glass,v(x-1.05*s,1.82,s*5.94),v(x+1.05*s,1.82,s*5.94),
          v(x+1.05*s,2.84,s*5.94),v(x-1.05*s,2.84,s*5.94));
      }
    }
  }
  box(dark,.03,12.36,0,8.8,.59,13.35);
  box(sand,.03,12.69,0,8.85,.13,13.4,false);
  box(olive,0,13.13,0,6.26,.79,10.95);
  box(dark,0,14.61,0,5.53,2.23,9.96,false);
  solid(0,14.84,0,6.96,2.67,11.8);
  // Splayed glazing with clipped corners.
  const corners=(x,z,h)=>[v(x,h,z-1),v(x,h,0),v(x,h,1-z),v(x-1,h,-z),
    v(1-x,h,-z),v(-x,h,1-z),v(-x,h,0),v(-x,h,z-1),v(1-x,h,z),v(x-1,h,z)];
  const bottom=corners(3.21,5.59,13.47),top=corners(3.74,6.12,15.75);
  for(let i=0;i<bottom.length;i++){
    const j=(i+1)%bottom.length;
    panel(glass,bottom[i],bottom[j],top[j],top[i]);
    if(near)beam(sand,bottom[i],top[i],.135);
  }
  box(shadow,0,15.91,0,8.2,.35,12.97,false);
  box(olive,0,16.18,0,8.1,.22,12.9,false);
  box(gold,4.13,15.96,0,.053,.115,12.95,false);
  box(steel,-.91,16.78,1.38,3.4,1.06,5.2);
  box(shadow,-.91,17.33,1.38,3.55,.14,5.35,false);
  box(dark,.21,18,-3.44,.36,3.5,.36);
  box(olive,.21,19.68,-3.44,1.08,.44,4.56,false);
  box(steel,.76,19.66,-3.44,.09,.26,4.39,false);
  solid(.21,19.68,-3.44,1.05,.48,4.56);
  m.drum(steel,0,18.42,0,.115,2.13,.115,false);
  m.drum(gold,0,19.5,0,.34,.23,.34,false);
  face(sign(index),3.22,11.25,0,4.65,1.24);
  box(shadow,2.94,11.25,0,.5,1.38,4.83,false);
  if(!near)return;
  terrace(m,0,12.76,0,4.31,6.54,steel);
  for(const s of [-1,1]){
    box(dark,3.95,1.64,.63*s,.18,2.55,1.24,false);
    face(glass,4.06,2.24,.63*s,1,.74);
    for(let j=0;j<4;j++)
      part(new T.BoxGeometry(.21,.21,.38).rotateX(.44),gold,4.06,.73+j*.54,s*1.54,false);
    box(steel,-1.84,18.97,1.64+s*1.35,.087,3.24,.087,false);
    box(gold,-1.84,20.64,1.64+s*1.35,.102,.37,.102,false);
    for(let j=0;j<4;j++)box(dark,.81,16.48+j*.19,1.56+s*1.13,.12,.08,1.8,false);
  }
  for(let i=0;i<3;i++)box(concrete,4.92-i*.4,.062+i*.13,0,.47,.14,3.1,false);
  box(shadow,4.46,3.13,0,1.25,.25,3.76,false);
  for(let j=0;j<4;j++){
    box(steel,.01,4.37+j*1.78,0,.57,.27,4.25,false);
    face(glass,-.1,5.08+j*1.78,0,3.98,.93);
  }
}

function testTower(m,near,index){
  const {box,beam,part,panel,solid,face}=m;
  const red=0xc34128;
  // Tapered open truss around a narrow lift shaft.
  box(steel,0,7.44,0,1.66,15.2,1.66);
  const corner=(i,k)=>{
    const r=3.56-.34*k;
    return v(i===0||i===3?r:-r,.38+k*3.6,i<2?r:-r);
  };
  for(let i=0;i<4;i++){
    const p=corner(i,0);
    box(concrete,p.x,0,p.z,1.4,1.02,1.4);
    for(let k=0;k<4;k++){
      const a=corner(i,k),b=corner((i+1)%4,k);
      const c=corner(i,k+1),d=corner((i+1)%4,k+1);
      const paint=k%2?white:red;
      beam(paint,a,c,.42,true);
      beam(paint,a,d,.19);
      beam(paint,b,c,.19);
      beam(steel,c,d,.26);
      if(near){
        box(paint,c.x,c.y,c.z,.56,.58,.56,false);
        const mid=a.clone().lerp(d,.5);
        box(paint,mid.x,mid.y,mid.z,.34,.48,.34,false);
      }
    }
  }
  for(const s of [-1,1]){
    beam(red,v(1.93*s,11.38,1.93),v(3.54*s,14.58,2.52),.31);
    beam(red,v(1.93*s,11.38,-1.93),v(3.54*s,14.58,-2.52),.31);
    if(near)box(white,1.09,7.4,s*.4,.09,14.8,.09,false);
  }
  if(near)for(let j=1;j<39;j++)box(steel,1.09,j*.38,0,.087,.07,.8,false);
  box(dark,.92,1.23,0,.18,2.46,1.43,false);
  box(red,0,14.73,0,8.48,.5,8.48);
  box(white,0,15.06,0,8.57,.18,8.57,false);
  face(sign(index),4.34,14.62,0,4.2,1.08);
  box(steel,4.2,14.62,0,.23,1.2,4.38,false);
  if(near)terrace(m,0,15.15,0,4.16,4.16,white);
  // Hexagonal observation cab.
  const drum=(color,r,y,h)=>part(new T.CylinderGeometry(r,r,h,6),color,0,y,0,false);
  drum(white,3.54,15.55,.86);
  drum(dark,3.46,17.03,2.14);
  drum(red,4.21,18.22,.36);
  drum(white,3.89,18.5,.21);
  solid(0,16.85,0,6.45,3.5,7.08);
  const edge=(i,r,h)=>v(r*Math.sin(i*pi/3),h,r*Math.cos(i*pi/3));
  for(let i=0;i<6;i++){
    const a=edge(i,3.54,15.97),b=edge(i+1,3.54,15.97);
    const c=edge(i,3.89,18.07),d=edge(i+1,3.89,18.07);
    panel(glass,a,b,d,c);
    if(near)beam(white,a,c,.14);
  }
  // Two-sided parabolic reflector, tilted toward the flight line.
  m.drum(steel,-.44,19.62,.68,.59,2.1,.29);
  part(new T.SphereGeometry(.36,10,6),steel,-.24,20.23,.68,false);
  const profile=[],n=near?7:3;
  for(let i=0;i<=n;i++){
    const r=2.53*i/n;
    profile.push(new T.Vector2(r,.14*r*r));
  }
  const bowl=[...profile,...profile.reverse().map(p=>new T.Vector2(p.x,p.y+.13))];
  const tilt=-.86;
  part(new T.LatheGeometry(bowl,near?24:12).rotateZ(tilt),white,0,20.44,.68);
  const local=(x,y,z)=>v(x,y,z).applyAxisAngle(v(0,0,1),tilt).add(v(0,20.44,.68));
  const feed=local(0,2.39,0);
  for(let j=0;j<3;j++){
    const a=j*2*pi/3;
    beam(steel,local(2.34*Math.cos(a),.83,2.34*Math.sin(a)),feed,.083);
  }
  box(red,feed.x,feed.y,feed.z,.42,.42,.42,false);
  box(steel,0,20.94,-2.68,.16,4.68,.16);
  box(red,0,23.33,-2.68,.4,.32,.4,false);
}

function alpineTower(m,near,index){
  const {box,beam,part,panel,face}=m;
  const timber=0xa46941,oak=0x5b3827,roof=0xa43627;
  // Mountain lookout with a stone plinth, projecting gallery and timber braces.
  box(concrete,0,1.28,0,6,3.26,6.15);
  box(steel,0,2.96,0,6.21,.23,6.34,false);
  box(timber,0,4.72,0,5.63,3.34,5.88);
  box(oak,0,6.49,0,9.12,.33,9.18);
  box(timber,0,7.02,0,6.82,.77,6.91);
  box(dark,0,8.46,0,6.8,2.19,6.89);
  if(near)terrace(m,0,6.65,0,4.43,4.46,oak);
  for(const s of [-1,1]){
    for(const t of [-1,1]){
      const x=s*2.75,z=t*2.88;
      box(oak,x,4.72,z,.27,3.41,.27,false);
      beam(oak,v(x,4.17,z),v(s*4.29,6.41,t*4.32),.29);
      box(oak,3.42*s,8.19,t*3.46,.19,3.1,.19,false);
      if(near)box(oak,s*4.06,7.96,t*4.05,.17,2.79,.17,false);
    }
    const a=(u,y)=>v(s*3.42,y,-s*u),b=(u,y)=>v(s*u,y,s*3.47);
    for(const p of [a,b]){
      panel(glass,p(-3.39,7.41),p(3.39,7.41),p(3.39,9.51),p(-3.39,9.51));
      if(near)for(let i=-1;i<=1;i++)beam(white,p(i*1.7,7.39),p(i*1.7,9.53),.11);
    }
    if(near){
      for(let j=0;j<10;j++){
        const y=3.14+j*.33;
        box(j%3?timber:0x9b603a,s*2.83,y,0,.081,.303,5.7,false);
        box(j%3?timber:0x9b603a,0,y,s*2.96,5.56,.303,.081,false);
      }
      for(const z of [-1.76,1.76]){
        box(oak,s*2.9,4.68,z,.13,1.62,1.56,false);
        const g=(u,y)=>v(s*2.98,y,z-s*u);
        panel(glass,g(-.67,4),g(.67,4),g(.67,5.36),g(-.67,5.36));
      }
    }
  }
  box(oak,0,9.59,0,8.51,.29,8.51,false);
  const gable=new T.Shape();
  gable.moveTo(-4.22,0);gable.lineTo(0,2.87);gable.lineTo(4.22,0);
  part(new T.ExtrudeGeometry(gable,{depth:8.44,bevelEnabled:false}).translate(0,0,-4.22)
    .rotateY(pi/2),timber,0,9.65,0,false);
  // Stepped contacts avoid an invisible full-height box out to the eaves.
  for(let j=0;j<3;j++)m.solid(0,10+j,0,9,1,8.45-2.9*j);
  for(const s of [-1,1]){
    const slope=Math.atan(.68)*s;
    part(new T.BoxGeometry(9.54,.26,5.91).rotateX(slope),roof,0,10.94,s*2.4,false);
    if(near)for(let j=-5;j<=5;j++)
      part(new T.BoxGeometry(.061,.08,5.89).rotateX(slope),0x782d26,.88*j,11.07,s*2.49,false);
    box(steel,0,9.28,s*4.79,9.63,.19,.16,false);
    for(const t of [-1,1])beam(white,v(t*4.79,9.3,s*4.83),v(t*4.79,12.58,0),.18);
  }
  box(oak,0,12.64,0,9.72,.24,.31,false);
  box(steel,-2.57,11.58,2.34,.95,3.17,.84);
  box(dark,-2.57,13.2,2.34,1.17,.19,1.09,false);
  box(steel,1.81,13.89,0,.15,2.62,.15);
  box(roof,1.81,15.16,0,.39,.27,.39,false);
  box(dark,4.26,10.53,0,.14,1.22,3.69,false);
  face(sign(index),4.35,10.53,0,3.54,1.06);
  box(oak,3.08,1.28,0,.24,2.56,1.72,false);
  face(glass,3.21,1.79,0,1.36,1.01);
  box(oak,3.57,2.72,0,1.38,.19,2.4,false);
  if(near)for(let j=0;j<3;j++)box(white,1.81,13.68+j*.47,0,.07,.079,1.94-.32*j,false);
}

function shelters(m,near){
  const {box,part,face,solid}=m;
  for(let i=0;i<3;i++){
    const z=(i-1)*49;
    const vault=(x,r,len,color)=>{
      const shell=new T.CylinderGeometry(r,r,len,24,1,false,-pi/2,pi)
        .rotateX(-pi/2).rotateY(-pi/2).scale(1,.75,1);
      part(shell,color,x,0,z,false);
    };
    vault(0,15,32,[0x777e65,0x596550,0x6a705e][i]);
    vault(15.91,15.23,.54,0x989685);
    vault(16.19,14.61,.12,0x535846);
    // Stepped bounds follow the curve, with the lanes between vaults clear.
    for(let k=0;k<4;k++)solid(0,k*2.8+1.4,z,32,2.8,30*Math.sqrt(1-(k/4)**2));
    face(door,16.3,3.43,z,21.8,6.86);
    face(number(i),16.33,8.52,z,3.68,1.53);
    box(dark,16.6,7.19,z,1.39,.51,23.2,false);
    for(const s of [-1,1]){
      box(0x9b9d88,16.49,3.48,z+s*11.19,.87,6.96,.68,false);
      box(gold,16.95,2.01,z+s*11.2,.09,4,.55,false);
      if(!near)continue;
      for(let j=0;j<5;j++)
        part(new T.BoxGeometry(.07,.38,.55).rotateX(.31),dark,17.01,.44+j*.765,z+s*11.2,false);
      box(steel,16.65,7.57,z+7*s,.98,.18,2.6,false);
      box(white,17.21,7.51,z+7*s,.18,.15,2.18,false);
      box(0x7d8074,0,.42,z+14.76*s,33,.93,1,false);
      box(steel,16.41,1.26,z+s*12.69,.42,2.5,1.39,false);
      box(0x262f28,16.65,1.21,z+s*12.69,.07,2.42,1.18,false);
      box(white,16.72,1.31,z+s*12.31,.09,.08,.23,false);
      for(let j=0;j<3;j++){
        m.drum(gold,17.8+2.2*j,.52,z+11.7*s,.129,1.04,.129,false);
        m.drum(dark,17.8+2.2*j,.7,z+11.7*s,.135,.23,.135,false);
      }
    }
    if(!near)continue;
    for(let x=-15.82;x<14;x+=5.3)vault(x,15.13,.37,0x475043);
    for(let j=-3;j<=3;j++)box(0x343b31,16.36,3.44,z+j*2.725,.16,6.88,.109,false);
    for(let j=0;j<3;j++){
      box(dark,-8+8*j,11.38,z,2.48,.57,1.9,false);
      box(0x999b84,-8+8*j,11.7,z,2.7,.14,2.09,false);
    }
    for(let j=0;j<3;j++)box(gold,19.5+j*3.2,.037,z,2.2,.025,.18,false);
  }
}

function rangeControl(m,near){
  const {part,box,beam,face,panel,solid}=m;
  const orange=0xc84a27;
  // Operations centre with a projecting glazed upper storey.
  box(concrete,0,2.13,0,19,4.52,43);
  box(steel,0,4.54,0,20.06,.43,44.22,false);
  box(dark,0,6.21,0,19.82,2.96,43.98,false);
  solid(0,6.23,0,19.86,3.74,44);
  box(orange,0,7.83,0,21.2,.45,45.46,false);
  box(steel,0,8.1,0,20.7,.14,44.96,false);
  box(white,0,8.18,0,19.92,.1,44.06,false);
  for(const s of [-1,1]){
    for(let j=-2;j<=2;j++){
      const dz=j*8.6;
      const front=(y,u)=>v(s*9.53,y,dz-s*u);
      panel(facade,front(0,-4.3),front(0,4.3),front(4.4,4.3),front(4.4,-4.3));
    }
    for(let j=-3;j<=3;j++){
      const p=(u,y)=>v(s*(9.95+(y-4.73)*.15),y,6.28*j-u*s);
      panel(glass,p(-3.14,4.73),p(3.14,4.73),p(3.14,7.64),p(-3.14,7.64));
      if(near)beam(white,p(-3.14,4.73),p(-3.14,7.64),.134);
    }
    for(let j=-1;j<=1;j++){
      const end=(u,y,z)=>v((z>22?6.62:6.32)*j+u*s,y,z*s);
      panel(facade,end(-3.16,0,21.54),end(3.16,0,21.54),end(3.16,4.4,21.54),end(-3.16,4.4,21.54));
      panel(glass,end(-3.31,4.72,22.05),end(3.31,4.72,22.05),end(3.31,7.69,22.05),end(-3.31,7.69,22.05));
    }
    for(const x of [-9.55,9.55]){
      if(near)box(steel,x,2.22,21.48*s,.3,4.6,.24,false);
      box(white,Math.sign(x)*10.06,6.18,22.01*s,.66,2.96,.24,false);
    }
    if(near){
      box(steel,-3.6,8.46,12*s,4.5,.57,5,false);
      for(let j=-2;j<=2;j++)box(dark,-3.6,8.76,12*s+j*.86,3.82,.12,.43,false);
      for(let j=0;j<8;j++)box(steel,9.59,2.2,-21.5+5.37*j,.2,4.4,.15,false);
    }
  }
  for(let i=0;i<4;i++)for(let j=0;j<14;j++)
    box((i+j)%2?orange:white,9.74,.54+i*1.08,(j-6.5)*1.08,.12,1.08,1.08,false);
  box(dark,10.06,1.64,0,.71,3.28,5.5,false);
  face(glass,10.44,1.42,0,5.12,2.78);
  box(steel,10.08,3.87,0,.81,1.44,10.32,false);
  face(title,10.52,3.87,0,10.2,1.35);
  box(steel,11.42,3.09,0,3.69,.19,7.59,false);
  for(const s of [-1,1])box(steel,12.86,1.51,s*3.51,.18,3,.18,false);
  solid(11.56,1.58,0,3.61,3.16,7.62);

  // Triangulated radar dome and cross-braced support.
  const z=-43;
  for(const s of [-1,1])for(const t of [-1,1]){
    box(steel,3.67*s,5.66,z+3.67*t,.46,11.4,.46);
    box(concrete,3.67*s,.43,z+3.67*t,1.37,.91,1.37,false);
    for(let j=0;j<2;j++){
      const y=j*5.45+.36;
      beam(steel,v(3.67*s,y,z+3.67*t),v(3.67*s,y+5.44,z-3.67*t),.17);
      beam(steel,v(3.67*s,y,z+3.67*t),v(-3.67*s,y+5.44,z+3.67*t),.17);
    }
  }
  for(const y of [5.82,11.27]){
    box(steel,0,y,z,8.24,.29,8.24,false);
    solid(0,y,z,8.24,.29,8.24);
  }
  solid(4.35,5.85,z,.13,11.7,.84);
  m.drum(orange,0,11.64,z,4.18,.54,4.24,false);
  m.drum(white,0,12.06,z,4.29,.34,4.26,false);
  const dome=new T.IcosahedronGeometry(5.8,near?5:3);
  dome.computeVertexNormals();
  part(dome,0xe6e9e2,0,16.48,z,false);
  solid(0,16.75,z,11.2,10.9,11.2);
  if(near){
    // Access ladder, kept clear of the service deck.
    for(const s of [-1,1])box(steel,4.35,5.86,z+s*.39,.082,11.86,.084,false);
    for(let i=1;i<=29;i++)box(steel,4.35,i*.39,z,.076,.061,.81,false);
    for(const y of [5.8,11.3])box(steel,4.17,y,z,.42,.092,.85,false);
    for(let j=0;j<24;j++){
      const angle=j*pi/12,p=h=>v(4.67*Math.cos(angle),h,z+4.67*Math.sin(angle));
      beam(steel,p(11.47),p(12.54),.056);
      beam(steel,p(12.54),v(4.67*Math.cos(angle+pi/12),12.54,z+4.67*Math.sin(angle+pi/12)),.062);
    }
    m.drum(steel,0,11.47,z,4.92,.15,4.92,false);
  }
  for(const side of [-1,1]){
    const dz=78*side;
    for(let i=0;i<8;i++){
      const radius=.32-.024*i;
      part(new T.CylinderGeometry(radius-.024,radius,2,8),i%2?orange:white,0,i*2+1,dz,false);
    }
    solid(0,8,dz,.61,16,.61);
    box(concrete,0,.26,dz,1.85,.54,1.85,false);
    for(const y of [13,15])box(steel,0,y,dz,.1,.12,2.16,false);
  }
}

export function airfieldBuildings(group,fields){
  const material=atlas(fields);
  return fields.map((r,index)=>{
    const point=(x,z)=>v(r.x+x*r._c+z*r._s,r.elev,r.z-x*r._s+z*r._c);
    const tower=point(-r.width/2-34,110-r.length/2);
    tower.y=heightAt(tower.x,tower.z);
    groundPad(tower.x,tower.z,9,7,r.heading,.79);
    paintLane([tower,point(-r.width/2-8,110-r.length/2)],1.86,.79);
    const {build,lamp:[dx,dy,dz]}=towers[r.kind];
    install(group,material,r.name+' ATC',tower,r.heading,540,(m,near)=>build(m,near,index));
    if(r.kind==='military'||r.kind==='test'){
      const yard=point(-r.width/2-32,r.length/2-210);
      for(const z of [-48,0,48]){
        const p=point(-r.width/2-24,r.length/2-210+z);
        groundPad(p.x,p.z,30,43,r.heading,.82);
      }
      install(group,material,r.name,yard,r.heading,980,r.kind==='test'?rangeControl:shelters);
    }
    return v(tower.x+dx*r._c+dz*r._s,tower.y+dy,tower.z-dx*r._s+dz*r._c);
  });
}
