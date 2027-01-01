import * as T from 'three';
import {model} from './scenery.js';
import {groundPad,paintLane} from './asset-ground.js';
import {heightAt} from './heightcore.js';

const steel=0x51616a, dark=0x243139, white=0xe6e6db, concrete=0xa9aea9, gold=0xf9bd3e;
const v=(x,y,z)=>new T.Vector3(x,y,z), pi=Math.PI;
const schemes={
  civil:[0xebe8da,0x235378,0xd35829],
  military:[0x878e76,0x353f37,0xf5bd4a],
  test:[0xe8e8db,0xb63b23,0xee5628],
  alpine:[0xc4956a,0x303f4b,0xcd3d27]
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

function controlTower(m,near,r,index){
  const [stone,band,accent]=schemes[r.kind],{box,part,beam,face,panel,solid}=m;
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
    install(group,material,r.name+' ATC',tower,r.heading,540,(m,near)=>controlTower(m,near,r,index));
    if(r.kind==='military'||r.kind==='test'){
      const yard=point(-r.width/2-32,r.length/2-210);
      for(const z of [-48,0,48]){
        const p=point(-r.width/2-24,r.length/2-210+z);
        groundPad(p.x,p.z,30,43,r.heading,.82);
      }
      install(group,material,r.name,yard,r.heading,980,r.kind==='test'?rangeControl:shelters);
    }
    return tower;
  });
}
