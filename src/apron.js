import * as T from 'three';
import {model} from './scenery.js';
import {heightAt} from './heightcore.js';

const graphite=0x323c43, trim=0x59666e, silver=0xadb5b7, rubber=0x22252a;
const cream=0xe0ded2, red=0xad3929, yellow=0xf5ab28, glass=0x284353;
const halfPi=Math.PI/2;
export const apronLevel=.115;

function paint(width,height,draw){
  const c=document.createElement('canvas');
  c.width=width;c.height=height;
  draw(c.getContext('2d'));
  const map=new T.CanvasTexture(c);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=8;
  return new T.MeshStandardMaterial({map,roughness:.83});
}

// Long axis +X points from the cab toward the tank. Each station is
// [x, bottom, top, half width, corner cut]. Flat sides, chamfered shoulders.
export function coachwork(stations){
  const vertices=[],ring=([x,b,t,w,k])=>[
    [x,b,w-k],[x,b+k,w],[x,t-k,w],[x,t,w-k],
    [x,t,-w+k],[x,t-k,-w],[x,b+k,-w],[x,b,-w+k]
  ];
  let a=ring(stations[0]);
  for(let i=1;i<7;i++)vertices.push(...a[0],...a[i],...a[i+1]);
  for(let j=1;j<stations.length;j++){
    const b=ring(stations[j]);
    for(let i=0;i<8;i++){
      const n=(i+1)%8;
      vertices.push(...a[i],...b[i],...b[n],...a[i],...b[n],...a[n]);
    }
    a=b;
  }
  for(let i=1;i<7;i++)vertices.push(...a[0],...a[i+1],...a[i]);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.computeVertexNormals();
  return g;
}

function wheel(m,x,r,z,side){
  const disc=(color,radius,width,offset)=>m.part(
    new T.CylinderGeometry(radius,radius,width,14).rotateX(halfPi),color,x,r,(z+offset)*side,false);
  disc(rubber,r,.31,0);
  disc(silver,.61*r,.05,.16);
  disc(graphite,.43*r,.04,.18);
  disc(0x899093,.27*r,.05,.2);
}

// The painted shell, windscreen and running gear share one draw per vehicle.
export function serviceVehicle(type){
  const m=model(),{box,part}=m;
  const truck=type==='fuel',tug=type==='tug';
  const cab=truck?-2.66:tug?.12:0;
  const w=truck?1.02:tug?.78:.92;
  const r=truck?.48:tug?.32:.37;
  const color=truck?red:yellow, floor=truck?.96:.7;
  const sill=floor+(truck ? .58 : .35), roof=sill+(truck||tug ? .86 : .62);
  const nose=truck?-3.65:tug?-1.49:-2.28,tail=truck?3.7:tug?1.46:2.22;
  const front=cab-(tug?.71:truck?.93:1.28),back=cab+(truck?.97:tug?.65:1.13);
  const rake=tug?.12:truck?.19:.54;
  const end=truck?back:tail;
  box(graphite,(nose+tail)/2,floor-.31,0,tail-nose,.39,1.77*w);
  part(coachwork([[nose,floor-.32,sill-.11,w-.08,.075],
    [nose+.24,floor-.34,sill,w,.1],[end-.12,floor-.34,sill,w,.085],
    [end,floor-.29,sill-.04,w-.05,.06]]),color,0,0,0);
  part(coachwork([[front,sill-.06,sill+.04,w-.09,.038],
    [front+rake,sill-.06,roof,w-.065,.08],
    [back-.12,sill-.06,roof,w-.065,.08],
    [back,sill-.06,truck?roof-.06:sill+.09,w-.09,.06]]),glass,0,0,0);
  part(coachwork([[front+rake-.102,roof-.031,roof+.049,w-.096,.029],
    [front+rake+.107,roof-.041,roof+.096,w-.032,.054],
    [back-.22,roof-.041,roof+.096,w-.032,.054],
    [back-.023,roof-.028,roof+.042,w-.081,.03]]),truck?cream:color,0,0,0);
  box(graphite,nose-.015,floor-.16,0,.17,.22,2*w);
  box(0x1e262a,nose-.023,floor+.09,0,.067,truck?.34:.24,w);
  for(let i=0;i<3;i++)box(trim,nose-.067,floor+.018+i*.077,0,.03,.021,w*.93);
  box(graphite,tail+.025,floor-.27,0,.15,.17,2*w);
  box(silver,nose-.114,floor-.146,0,.032,.104,.39);
  for(const s of [-1,1]){
    for(const axle of truck?[-2.65,1.8,2.95]:tug?[-.96,.97]:[-1.42,1.48])wheel(m,axle,r,w-.05,s);
    box(trim,nose-.045,floor+.074,s*w*.714,.08,.224,.36);
    box(cream,nose-.094,floor+.074,s*w*.68,.03,.146,.204);
    box(0xe68928,nose-.094,floor+.074,s*w*.838,.028,.14,.08);
    box(0xe43421,tail+.075,floor-.23,s*w*.76,.06,.12,.19);
    box(trim,cab,sill+.018,s*(w-.027),back-front,.064,.06);
    for(const x of [front+rake,back-.14,cab+.15])
      box(color,x,(sill+roof)/2,s*(w-.059),.085,roof-sill,.07);
    box(graphite,cab+.34,sill-.105,s*w,.22,.047,.055);
    box(graphite,front+rake,sill+.18,s*(w+.037),.09,.065,.37);
    box(trim,front+rake,sill+.26,s*(w+.21),.106,.23,.13);
    box(silver,front+rake+.056,sill+.261,s*(w+.21),.018,.185,.111,false);
    // Inclined outer windscreen posts join the sill to the new roof cap.
    m.beam(color,new T.Vector3(front+.022,sill+.01,s*(w-.094)),
      new T.Vector3(front+rake,roof,s*(w-.078)),.069);
    if(!truck)box(cream,cab,sill-.153,s*w,back-front,.076,.02,false);
    if(truck){
      box(cream,cab,sill-.233,s*(w+.006),1.68,.105,.018);
      box(trim,cab+.674,sill-.269,s*w,.022,.343,.023);
      box(graphite,-1.62,.688,s*.92,.28,.59,.22);
      box(silver,-1.34,.51,s*.86,.54,.12,.45);
      box(silver,-1.46,.734,s*.83,.35,.086,.36);
      box(trim,.1,.76,s*.78,1.94,.56,.47);
      box(silver,.1,.77,s*1.03,1.81,.44,.05);
      for(const x of [-.32,.52])box(graphite,x,.85,s*1.066,.18,.066,.029);
    }
  }
  box(graphite,cab,roof+.109,0,.68,.069,.29);
  for(const z of [-.19,.19])m.drum(0xf28a15,cab,roof+.21,z,.107,.15,.088);
  // Wipers follow the rake of the windscreen.
  for(const s of [-1,1]){
    const base=new T.Vector3(front+rake*.125-.014,sill+.124,s*w*.09);
    const tip=new T.Vector3(base.x+rake*.18,base.y+.12,s*w*.68);
    m.beam(rubber,base,tip,.032);
  }
  if(truck){
    vessel(m,.98,1.95,0,.953,4.81);
    for(const s of [-1,1]){
      box(graphite,1.58,1.92,s*.96,.71,.386,.033);
      box(yellow,1.58,1.92,s*.985,.635,.301,.027);
      for(let j=0;j<3;j++)
        part(new T.BoxGeometry(.091,.31,.024).rotateZ(-.32),graphite,1.38+j*.2,1.92,s*1.006,false);
    }
    box(graphite,3.54,1.22,0,.34,1.04,1.69);
    box(graphite,3.605,1.902,0,.05,.22,.695);
    box(yellow,3.642,1.902,0,.033,.151,.621);
    for(const x of [1.8,2.95])for(const s of [-1,1])
      box(rubber,x+.54,.551,s*.942,.073,.885,.318);
    for(let i=0;i<5;i++)box(silver,3.75,.84+i*.195,0,.09,.047,1.3);
    for(const s of [-1,1])box(trim,2.36,1.022,s*.95,2.32,.085,.38);
  }else if(!tug){
    box(graphite,1.62,sill,0,1.02,.04,1.56);
    for(const z of [-.85,.85])box(yellow,1.63,sill+.08,z,1.14,.18,.13);
    box(yellow,2.15,sill+.08,0,.13,.18,1.69);
  }else{
    box(trim,tail+.15,.38,0,.39,.11,.24);
    m.drum(silver,tail+.28,.5,0,.062,.24);
  }
  return m.finish();
}

function vessel(m,x,y,z,r,len){
  const drum=(hex,rad,length,dx)=>m.part(new T.CylinderGeometry(rad,rad,length,24).rotateZ(halfPi),hex,x+dx,y,z,false);
  drum(cream,r,len,0);
  for(const s of [-1,1]){
    m.part(new T.SphereGeometry(r,20,12).scale(.22,1,1),cream,x+s*len/2,y,z,false);
    drum(red,r+.012,.117,s*len*.366);
    drum(silver,r+.009,.071,s*len*.483);
    m.box(red,x,y-.02,z+s*r,len*.99,.129,.026,false);
    m.box(trim,x,y-r-.024,z+s*r*.47,len*.91,.15,.11,false);
  }
  m.drum(trim,x,y+r+.05,z,r*.237,.152);
  m.drum(silver,x,y+r+.14,z,r*.257,.054);
}

// A single painted elevation for each face. Mipmaps filter the rolled
// seams, door ribs and grime together at grazing angles and at distance.
function elevation(front,rand){
  const w=1024;
  return paint(w,512,g=>{
    const rect=(color,x,y,a,b)=>{g.fillStyle=color;g.fillRect(x,y,a,b);};
    const shade=(x,y,a,b,colors)=>{
      const grad=g.createLinearGradient(x,y,x,y+b);
      colors.forEach((v,i)=>grad.addColorStop(i/(colors.length-1),v));
      rect(grad,x,y,a,b);
    };
    const windowRow=(x,y,a,b,n)=>{
      rect('#525e64',x-6,y-7,a+12,b+14);
      rect('#dfdfd1',x-5,y+b,a+10,5);
      for(let i=0;i<n;i++){
        const left=x+i*a/n;
        shade(left,y,a/n-4,b,['#192e3d','#486171','#73838a','#385061','#25313e']);
        rect('rgba(229,241,247,.16)',left+2,y+2,3,b-4);
        rect('rgba(4,13,19,'+(rand()*.32)+')',left,y,a/n-4,b);
      }
    };
    shade(0,0,w,512,['#878e91','#bdbfba','#c5c6bd','#acaea7','#84877f']);
    for(let i=0;i<w;i+=12){
      rect('rgba(42,44,40,.23)',i,0,2,512);
      rect('rgba(248,248,241,.3)',i+2,0,1.8,512);
      rect('rgba(49,39,24,'+rand()*.073+')',i,0,12,512);
    }
    rect('#3e515d',0,398,w,114);
    rect('#c05532',0,372,w,21);
    rect('#a9a69a',0,482,w,30);
    if(front){
      rect('#2b3338',79,110,866,402);
      for(let i=0;i<6;i++){
        const x=86+142*i;
        shade(x,120,139,392,['#4b5964','#778690','#687988','#596873','#44525d']);
        for(let j=0;j<139;j+=9)rect('rgba(21,27,30,.19)',x+j,120,2,380);
        rect('#d2cfc0',x,120,4,386);
        rect('#a9b0ad',x,347,139,4);
        rect('#31393d',x+11,361,6,27);
        windowRow(x+11,211,119,53,3);
      }
      rect('#232b30',510,119,6,390);
      rect('#333d45',68,91,888,23);
      rect('#c8c8bc',75,91,874,6);
      rect('#253b46',313,20,398,66);
      rect('#d27039',313,20,11,66);
      g.fillStyle='#f6edd8';g.font='bold 47px Arial';g.textAlign='center';
      g.fillText('HANGAR   01',512,70);
      for(const x of [59,946])for(let i=0;i<8;i++)rect(i%2?'#e7af45':'#303133',x,480-15*i,17,15);
    }else{
      for(let i=0;i<5;i++){
        const x=27+196*i;
        windowRow(x,102,182,68,4);
        rect('#414b52',x,135,182,4);
      }
      for(const x of [78,864]){
        rect('#28363f',x,337,68,175);
        rect('#51606a',x+5,342,58,162);
        windowRow(x+11,360,46,46,1);
        rect('#d0cfc7',x+44,425,13,4);
        shade(x-9,325,86,25,['#212931','#39414533']);
      }
    }
    shade(0,0,w,46,['#22242ab0','#30343400']);
    shade(0,462,w,50,['#1e1d1800','#1b191788']);
    for(let j=0;j<600;j++)
      rect('rgba(31,25,20,.026)',rand()*w,rand()*512,1+rand()*3,rand()*79);
  });
}

function concretePad(rand){
  return paint(1536,1024,g=>{
    // Local yard (x,z) in metres. Markings follow the actual parking positions.
    g.scale(1536/52,1024/34);g.translate(14,17);
    for(let x=-14;x<38;x+=4)for(let z=-17;z<17;z+=4.25){
      const k=131+Math.floor(rand()*9);
      g.fillStyle='rgb('+k+','+k+','+(k-4)+')';
      g.fillRect(x-.01,z-.01,4.02,4.27);
      g.strokeStyle='rgba(39,35,34,.34)';g.lineWidth=.024;
      g.strokeRect(x,z,4,4.25);
    }
    function stain(x,z,w,h,opacity){
      g.save();g.translate(x,z);g.scale(w,h);
      const grad=g.createRadialGradient(0,0,0,0,0,1);
      grad.addColorStop(0,'rgba(23,21,19,'+opacity+')');grad.addColorStop(1,'rgba(23,21,19,0)');
      g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore();
    }
    for(let i=0;i<195;i++)stain(rand()*52-14,rand()*34-17,rand()*4+.1,rand()*2+.04,.08);
    g.strokeStyle='rgba(249,202,91,.83)';g.lineWidth=.11;
    g.beginPath();g.moveTo(2,0);g.lineTo(38,0);g.stroke();
    for(const [x,z,w,h] of [[9,9.5,9,3.8],[14,13.3,4,2.4],[20,-9.6,10,8.5]]){
      g.strokeRect(x-w/2,z-h/2,w,h);
      stain(x,z,w*.69,h*.8,.79);
      stain(x,z,w*.52,h*.5,.83);
    }
    for(const z of [-11.5,-7.6])stain(20,z,5,2,.77);
    for(const z of [-7,7])stain(-5,z,12,2.1,.69);
    stain(2,0,2,10,.63);
    for(const z of [-1.6,1.6]){
      g.strokeStyle='rgba(24,22,22,.023)';
      for(let i=0;i<11;i++){
        const drift=rand()*.55;
        g.beginPath();g.moveTo(2,z+drift);g.bezierCurveTo(23,z+drift,31+z+drift,z+drift,32+z+drift,17);
        g.lineWidth=.19;g.stroke();
      }
    }
    g.fillStyle='rgba(30,26,23,.075)';
    for(let i=0;i<16000;i++)g.fillRect(52*rand()-14,34*rand()-17,.035+rand()*.13,.045);
  });
}

export function buildApron(yard,runway){
  let seed=365;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.7});
  function add(name,g,mat,x,y,z,solid,cast=true){
    const mesh=new T.Mesh(g,mat);
    mesh.name=name;mesh.position.set(x,y,z);
    mesh.receiveShadow=true;mesh.castShadow=cast;
    if(solid)mesh.userData.solidBounds=solid;
    yard.add(mesh);
    return mesh;
  }
  // Sink the edges into the verge instead of exposing a square vertical step.
  const pad=new T.PlaneGeometry(52,34,52,34).rotateX(-halfPi),p=pad.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)+12,z=p.getZ(i),{_c:c,_s:s}=runway;
    const h=heightAt(yard.position.x+x*c+z*s,yard.position.z-x*s+z*c)-yard.position.y;
    const edge=Math.min(38-x,17-Math.abs(z),14+x);
    p.setY(i,edge===0?h-.04:Math.max(apronLevel,h+.045));
  }
  pad.computeVertexNormals();
  // Empty collision bounds keep the slab out of the obstacle broad phase.
  add('Service apron',pad,concretePad(rand),12,0,0,[],false);

  const hall=model(),{box,part}=hall;
  box(0x9ca5a7,-8,3.4,0,19.92,7.2,14.93);
  const gable=new T.Shape();
  gable.moveTo(-7.5,0);gable.lineTo(7.5,0);gable.lineTo(0,2.2);gable.closePath();
  part(new T.ExtrudeGeometry(gable,{depth:20,bevelEnabled:false}).rotateY(halfPi),0xb2b4ae,-18,7,0);
  box(0x963c2b,-21,1.71,3.4,6.4,3.5,7);
  box(graphite,-21,3.54,3.4,7,.2,7.6,false);
  for(const s of [-1,1]){
    part(new T.BoxGeometry(21.3,.16,8.48).rotateX(s*.284),trim,-8,8.13,s*4.04,false);
    box(graphite,-8,6.97,8.08*s,21.4,.22,.15,false);
    for(const x of [-18,2]){
      box(trim,x,3.48,7.51*s,.2,7.06,.22,false);
      part(new T.BoxGeometry(.16,.27,8.52).rotateX(s*.284),graphite,x+(x===2?.66:-.66),8.13,4.04*s,false);
    }
    for(const x of [-16,-.05])box(graphite,x,4.69,7.63*s,.12,.17,.22,false);
    for(const x of [-15.8,-.25])box(trim,x,2.64,7.78*s,1.98,.11,.64,false);
    for(let i=0;i<5;i++){
      const x=-23.8+1.4*i;
      box(glass,x,2.02,3.4+3.51*s,1.23,1.03,.067,false);
      box(silver,x,1.47,3.4+3.53*s,1.35,.08,.14,false);
    }
  }
  for(let i=0;i<4;i++)box(graphite,2.06,7.34+i*.19,0,.12,.105,2.1-i*.11,false);
  hall.bounds.push(new T.Box3(new T.Vector3(-18.65,7,-8.12),new T.Vector3(2.65,7.12,8.12)));
  box(trim,-8,9.33,0,21.48,.15,.41,false);
  for(const x of [-14,-8,-2]){
    box(graphite,x,9.35,0,2.4,.34,.91,false);
    box(silver,x,9.59,0,2.56,.14,1.05,false);
  }
  box(graphite,2.18,5.79,0,.38,.155,13.4,false);
  for(let i=-3;i<=3;i++)box(trim,2.081,2.77,i*2.08,.14,5.37,.063,false);
  add('Hangar 01',hall.finish(),material,0,0,0,hall.bounds);
  const side=elevation(false,rand);
  for(const s of [-1,1]){
    add('Cladding',new T.PlaneGeometry(20,6.89),side,-8,3.555,7.52*s,[],false).rotation.y=s>0?0:Math.PI;
  }
  add('Sliding doors',new T.PlaneGeometry(15,6.89),elevation(true,rand),2.025,3.555,0,[],false).rotation.y=halfPi;

  const fuel=model();
  for(const z of [-11.5,-7.6]){
    vessel(fuel,20,2.22,z,1.45,6.2);
    fuel.bounds.push(new T.Box3(new T.Vector3(16.6,.1,z-1.45),new T.Vector3(23.4,3.75,z+1.45)));
    for(const x of [17.75,22.25])fuel.box(trim,x,.65,z,.42,1.13,2.18,false);
    fuel.box(graphite,23.64,1.28,z,.19,1.56,.19,false);
    fuel.box(trim,23.34,2.02,z,.8,.17,.17,false);
    fuel.box(red,23.64,1.19,z,.29,.26,.25,false);
    fuel.part(new T.TorusGeometry(.23,.034,5,14).rotateY(halfPi),red,23.81,1.19,z,false);
    fuel.box(red,23.81,1.19,z,.05,.058,.44,false);
    fuel.box(red,23.81,1.19,z,.05,.44,.058,false);
    for(const s of [-1,1]){
      fuel.box(graphite,20,2.24,z+s*1.48,1.31,.59,.071,false);
      fuel.box(yellow,20,2.24,z+s*1.522,1.22,.49,.024,false);
      for(let j=-1;j<=1;j++)
        fuel.part(new T.BoxGeometry(.152,.485,.018).rotateZ(-.35),graphite,20+j*.35,2.24,z+s*1.54,false);
    }
  }
  fuel.box(graphite,23.64,.52,-9.6,.18,.18,4.09,false);
  add('Fuel farm',fuel.finish(),material,0,0,0,fuel.bounds);
  add('Jet fuel bowser',serviceVehicle('fuel'),material,9,apronLevel,9.5);
  add('Tow tractor',serviceVehicle('tug'),material,14,apronLevel,13.3);
}
