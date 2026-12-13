import * as T from 'three';
import {addNear,makeTipAir} from './near-air.js';
const {smoothstep,clamp}=T.MathUtils;
const CELLS=9,N=12,M=20,WIDTH=CELLS*N+1,ROW=M+1,SIDE=WIDTH*ROW;

// One print across the span. The fine weave lives in mipmapped texture space,
// while load-bearing ribs, creases and the rolled leading edge have depth.
function ripstop(){
  const c=document.createElement('canvas');c.width=1530;c.height=512;
  const g=c.getContext('2d');
  g.fillStyle='#ff6120';g.fillRect(0,0,c.width,c.height);
  function stripe(color,start,end){
    g.fillStyle=color;
    for(const dir of [-1,1]){
      g.save();g.translate(765,0);g.scale(dir,1);
      g.beginPath();g.moveTo(start,0);
      g.bezierCurveTo(start+30,198,end-114,337,end,512);
      g.lineTo(765,512);g.lineTo(765,0);g.fill();g.restore();
    }
  }
  stripe('#fcbd44',156,402);stripe('#fffae7',192,445);
  stripe('#142c44',338,582);stripe('#407d90',378,617);stripe('#122338',422,660);
  g.fillStyle='#ffecc8';g.fillRect(0,0,c.width,9);g.fillRect(0,492,c.width,4);
  g.fillStyle='#17293c';g.fillRect(0,499,c.width,13);
  for(let i=0;i<CELLS;i++){
    const x=i*170,shade=g.createLinearGradient(x,0,x+170,0);
    for(const [a,b] of [[0,.4],[.04,.21],[.21,.04],[.52,0],[.82,.05],[.98,.25],[1,.47]])
      shade.addColorStop(a,'rgba(24,16,24,'+b+')');
    g.fillStyle=shade;g.fillRect(x,0,170,512);
    for(const y of [55,188,336,478]){
      g.fillStyle='#fff5ce80';g.fillRect(x-4,y-15,8,30);
      for(const d of [-1,1])for(let j=0;j<7;j++){
        g.beginPath();g.moveTo(x,y);g.lineTo(x+d*(19+j*3),y+9*(j-3));g.strokeStyle='#35221634';g.stroke();
      }
    }
  }
  // Fine ripstop grid and shallow gathers at each rib.
  g.fillStyle='#fffbe812';
  for(let x=0;x<c.width;x+=6)g.fillRect(x,0,1,512);
  for(let y=0;y<512;y+=6)g.fillRect(0,y,c.width,1);
  for(let rib=0;rib<=CELLS;rib++)for(const d of [-1,1])for(let i=0;i<48;i++){
    const x=rib*170,y=(i*41+rib*13)%512,length=6+20*Math.sin(i*17+rib)**2;
    g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+d*5,y+1,x+d*length,y+Math.sin(i*8)*5);
    g.lineWidth=.85;g.strokeStyle=i%2?'#fef5d435':'#191a282b';g.stroke();
  }
  g.setLineDash([3,3]);g.strokeStyle='#fff7e2a0';
  for(let i=0;i<=CELLS;i++)for(const d of [-3,3]){
    g.beginPath();g.moveTo(i*170+d,0);g.lineTo(i*170+d,512);g.stroke();
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.flipY=false;
  return map;
}

export function makeCanopy(rig){
  const fabric=new T.Group();fabric.name='Ram air canopy';rig.add(fabric);
  const geo=new T.BufferGeometry(),uv=[],index=[],colors=[],samples=[];
  const xyz=new T.Vector3(),local=new T.Vector3();
  const cellIndex=(i,j,top)=>top*SIDE+i*ROW+j;
  const {sin,cos,PI}=Math;
  for(let top=0;top<2;top++)for(let i=0;i<WIDTH;i++)for(let j=0;j<ROW;j++){
    const u=i/(WIDTH-1),x=2*u-1,t=.5-.5*cos(PI*j/M),edge=Math.abs(x);
    const bulge=Math.sqrt(Math.max(0,1-(2*(i%N)/N-1)**2));
    const k=cellIndex(i,j,top),nose=1-smoothstep(t,0,.14);
    // Broad pressurised lobes, rolled lip and a short sewn trailing seam.
    const taper=1-smoothstep(t,.61,1);
    const h=(top?.18+.355*bulge+.21*sin(PI*t)-.093*nose:
      -.132-.231*bulge-.079*sin(PI*t)+.04*nose)*taper;
    const shade=(top?1:.77)*(.74+.26*bulge);
    uv.push(u,t);colors.push(shade,shade,shade);
    samples.push({x,t,edge,h:h*(1-.18*edge*edge),bulge,
      X:4.19*x*(1-.042*t),Y:5.74-1.51*x*x+.135*sin(PI*t)-.18*t,
      Z:(t-.48)*(3.15-.54*x*x)+.44*x*x+nose*(top?-.085:.088)-.072*bulge*t*t,fold:sin(x*135+4*t)*.014,
      front:1-smoothstep(t,.16,.66),rear:smoothstep(t,.54,1),phase:t*8+edge*4,
      pleat:sin(PI*18*x+.7*cos(t*5)),camber:sin(PI*t),
      crease:sin(PI*i/N*4+1.2*sin(8*t+x*12))*bulge,
      grain:sin(27*x+4*t)+.47*sin(63*x-7*t),rawX:i});
    if(i&&j){
      const a=k-ROW-1,b=k-ROW,d=k-1;
      if(top)index.push(a,b,k,a,k,d);else index.push(a,k,b,a,d,k);
    }
  }
  // Internal ribs and outer stabilizers. The intake stays open at the nose.
  for(let i=0;i<WIDTH;i+=N)for(let j=1;j<=M;j++){
    const a=cellIndex(i,j,0);
    index.push(a-1,a,a+SIDE,a-1,a+SIDE,a+SIDE-1);
  }
  const position=new T.BufferAttribute(new Float32Array(samples.length*3),3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',position);
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setIndex(index);
  const map=ripstop();
  const cloth=new T.MeshStandardMaterial({map,vertexColors:true,side:T.DoubleSide,roughness:.78,
    bumpMap:map,bumpScale:.0018,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.065});
  const wing=new T.Mesh(geo,cloth);
  wing.frustumCulled=false;wing.castShadow=wing.receiveShadow=true;fabric.add(wing);
  // Reuse the two animated skins at the back of the inlet for cavity shadow.
  const throat=new T.BufferGeometry(),inside=[],lining=new Float32Array(samples.length*3);
  throat.setAttribute('position',position);
  for(let i=0;i<WIDTH;i++){
    const a=cellIndex(i,6,0),b=a-ROW;
    const light=.37+.63*samples[a].bulge;
    for(let top=0;top<2;top++){
      const shade=light*(top?.21:1);
      lining.set([.067*shade,.054*shade,.049*shade],3*(a+top*SIDE));
    }
    if(i)inside.push(a,b,b+SIDE,a,b+SIDE,a+SIDE);
  }
  throat.setAttribute('color',new T.BufferAttribute(lining,3));
  throat.setIndex(inside);
  const recess=new T.Mesh(throat,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}));
  recess.frustumCulled=false;fabric.add(recess);
  const tipAir=makeTipAir(rig);
  const lineGeo=new T.BufferGeometry(),points=new T.BufferAttribute(new Float32Array(6*100),3).setUsage(T.DynamicDrawUsage);
  lineGeo.setAttribute('position',points);
  const lines=new T.LineSegments(lineGeo,new T.LineBasicMaterial({color:0x665848,transparent:true,opacity:.78,depthWrite:false}));
  lines.name='Suspension lines';lines.frustumCulled=false;lines.renderOrder=8;addNear(rig,lines);
  const cable=new T.Vector3(),fork=new T.Vector3(),anchor=new T.Vector3();
  // The four slider corners travel down the line groups together.
  const slideGeo=new T.BufferGeometry(),corners=new T.BufferAttribute(new Float32Array(15),3);
  slideGeo.setAttribute('position',corners);
  slideGeo.setIndex([0,2,4,2,3,4,3,1,4,1,0,4]);
  const slider=new T.Mesh(slideGeo,new T.MeshStandardMaterial({color:0xe5cf9e,side:T.DoubleSide}));
  slider.frustumCulled=false;slider.name='Slider';rig.add(slider);
  // Eight sewn gores, each gathered at its own bridle attachment.
  const dome=new T.SphereGeometry(.32,48,10,0,2*PI,0,PI*.54);
  const rim=dome.attributes.position,shades=new Float32Array(3*rim.count);
  for(let i=0;i<rim.count;i++){
    const across=sin(PI*(i%49)/6)**2,down=Math.floor(i/49)/10;
    const radius=1-.12*(1-across)*down;
    rim.setXYZ(i,rim.getX(i)*radius,rim.getY(i)*.67+.046*(across-.5)*down,rim.getZ(i)*radius);
    const light=1-down*(1-across)*.4;
    shades.set([light,.86*light,.69*light],3*i);
  }
  dome.setAttribute('color',new T.BufferAttribute(shades,3));dome.computeVertexNormals();
  const chute=new T.Mesh(dome,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}));
  chute.name='Pilot chute';rig.add(chute);
  const bag=new T.Mesh(new T.BoxGeometry(.37,.26,.26),new T.MeshStandardMaterial({color:0x364052}));
  bag.name='Deployment bag';rig.add(bag);
  const bridle=new T.Vector3(),apex=new T.Vector3(),centre=new T.Vector3();
  let n=0;
  function segment(a,b){
    points.setXYZ(n++,a.x,a.y,a.z);points.setXYZ(n++,b.x,b.y,b.z);
  }
  const axes=new T.Euler(),rotation=new T.Quaternion(),offset=new T.Vector3();
  const groundHeights=new Float32Array(SIDE);
  // Nine linked air chambers and a flexible trailing seam. Sample the
  // spring states continuously across ribs so the panels never split.
  const puff=new Float32Array(CELLS),rate=new Float32Array(CELLS);
  const hem=new Float32Array(CELLS),velocity=new Float32Array(CELLS);
  // Each panel has three pressure stations along its chord. Rib seams
  // pin the edges, the loose cloth between them lags behind a brake pull.
  const lobes=new Float32Array(CELLS*3),lobeSpeed=new Float32Array(CELLS*3);
  const pressureAt=new Float32Array(WIDTH),edgeAt=new Float32Array(WIDTH);
  let lastTime=-1;
  function inflate(g,time){
    if(lastTime<0||time<lastTime){
      puff.fill(0);rate.fill(0);hem.fill(0);velocity.fill(0);
      lobes.fill(0);lobeSpeed.fill(0);
      lastTime=time;
    }
    let remaining=Math.min(.1,time-lastTime);
    lastTime=time;
    while(remaining>0){
      const dt=Math.min(remaining,1/90);
      remaining-=dt;
      for(let i=0;i<CELLS;i++){
        const x=(i-4)/4,l=Math.max(0,i-1),r=Math.min(CELLS-1,i+1);
        const pull=g.left+(g.right-g.left)*smoothstep(x,-.37,.37);
        const air=sin(5.1*time+3*x+.7*g.gust)+.47*sin(9.8*time-6*x);
        const onset=.32*x*x+.025*x*g.gust;
        const target=smoothstep(g.fill,onset,.21+.68*x*x)*
          (.93+.085*g.inflation+.043*air-.06*pull+.043*clamp(g.load-1,-1,1));
        rate[i]+=(102*(target-puff[i])+31*(puff[l]+puff[r]-2*puff[i])-12*rate[i])*dt;
        const load=.046*air+.064*x*g.rollRate-.79*pull*(.69+.31*x*x);
        velocity[i]+=(126*(load-hem[i])+40*(hem[l]+hem[r]-2*hem[i])-9*velocity[i])*dt;
        for(let j=0;j<3;j++){
          const k=3*i+j;
          const tension=(j===0?-.11*g.front:j===2?-.19*pull:.045*g.load);
          const drive=puff[i]*(1+tension+.057*sin(time*6.8-1.6*j+3.1*x));
          const neighbours=lobes[3*i+Math.max(0,j-1)]+lobes[3*i+Math.min(2,j+1)];
          lobeSpeed[k]+=(118*(drive-lobes[k])+24*(neighbours-2*lobes[k])-14*lobeSpeed[k])*dt;
        }
      }
      for(let i=0;i<CELLS;i++){puff[i]+=dt*rate[i];hem[i]+=dt*velocity[i];}
      for(let i=0;i<lobes.length;i++)lobes[i]+=dt*lobeSpeed[i];
    }
    for(let i=0;i<WIDTH;i++){
      const k=clamp(i/N-.5,0,CELLS-1),j=Math.min(CELLS-2,Math.floor(k)),u=k-j;
      pressureAt[i]=puff[j]+u*(puff[j+1]-puff[j]);
      edgeAt[i]=hem[j]+u*(hem[j+1]-hem[j]);
    }
  }
  let parked=-1,settled=false;
  function update(g,pilot,settle,ground,landed,day,version){
    if(!landed)parked=-1;
    if(parked!==version)settled=false;
    if(settled)return;
    const t=g.clock,f=g.fill,open=g.lines;
    chute.visible=g.extraction>0&&f<.98&&!landed;
    const out=g.unfurl;
    bag.visible=open>0&&out<1&&!landed;
    slider.visible=out>.15&&settle<.12;
    fabric.visible=out>0;lines.visible=(open>0||chute.visible)&&settle<.7;
    if(!lines.visible&&!fabric.visible){lastTime=-1;tipAir(g,position,0,0,rotation,true,day);return;}
    inflate(g,t);
    const collapse=smoothstep(settle,.11,2.52);
    const flight=1-collapse;
    // Riser angle follows the hanging load; wing roll leads the harness.
    const hang=g.swing*flight,bank=g.bank*flight;
    const pitch=(g.pitch+g.sweep)*flight;
    axes.set((g.foilPitch+.85*g.sweep)*flight,0,-(.79*bank+.21*hang),'ZXY');
    rotation.setFromEuler(axes);
    offset.set(0,5.74,0).applyEuler(axes.set(pitch,0,-hang,'ZXY'));
    const sampleFloor=landed&&collapse>0&&parked!==version;
    const l=g.left,r=g.right;
    const span=.036+.12*out+.29*smoothstep(f,.08,.54)+.554*g.slider;
    const wave=sin(t*3.1),gust=cos(t*2.35);
    for(let i=0;i<samples.length;i++){
      const a=samples[i],s=l+(r-l)*smoothstep(a.x,-.27,.27);
      const tip=a.edge*a.edge;
      const p=pressureAt[a.rawX];
      const deflect=a.rear*(s*(.31+.096*tip+.069*(1-a.bulge))-edgeAt[a.rawX])*f;
      const noseDrop=.205*g.front*a.front*(1-.18*tip)*flight;
      const ripple=g.flutter*(.19+1.55*a.rear+.51*tip)*sin(a.phase-12*t+3*a.x);
      const width=span*(1-.36*(1-f)*tip);
      const slack=clamp(1-p,0,1);
      const wrinkle=a.fold*(1-a.bulge)*(.41+.7*a.rear)+a.crease*(.004+.022*slack+.009*s);
      // Unpressurised tips hang below the centre and unfold last.
      // Keep seam displacement common to the top and bottom skins.
      const droop=slack*tip*(.95+.91*span)*out;
      const bay=3*Math.min(CELLS-1,Math.floor(a.rawX/N)),u=1-a.t;
      const pressure=u*u*lobes[bay]+2*u*a.t*lobes[bay+1]+a.t*a.t*lobes[bay+2];
      const loft=a.h*(.07+.93*p+.78*a.bulge*(pressure-p));
      const billow=.038*a.bulge*a.camber*p*sin(a.phase+2*a.x-6*t);
      const crease=.012*a.pleat*(1-a.bulge)*(1+2*s*a.rear);
      // The folded bundle first streams out lengthwise, then the ribs
      // spread. Keep the nose and tail together until the fabric emerges.
      xyz.set(a.X*width*(1-.19*slack)+.017*slack*a.pleat+.58*a.x*a.h*p*width,
        (a.Y-5.74)*width+loft-deflect-noseDrop+wrinkle+ripple+(.078*wave-.11*s)*tip*out-droop
          +a.grain*(.024*slack+.016*a.rear)+.088*a.bulge*a.rear*out+billow+crease,
        a.Z*(.046+.36*out+.594*f)-(.12+.34*a.rear*s)*deflect+.041*tip*gust*out+.053*slack*a.pleat);
      xyz.applyQuaternion(rotation).add(offset);
      if(open<1)xyz.lerp(pilot.packPoint,1-open);
      if(collapse>0){
        const j=i%SIDE;
        const fold=.13*sin(39*a.x+a.t*4)+.06*sin(a.x*78)+.04*a.grain;
        const x=a.X*.76+.36*fold+.049*a.grain,z=-3.6+a.Z*.68+fold;
        if(sampleFloor&&i<SIDE){
          local.set(x,0,z).applyQuaternion(rig.quaternion).add(rig.position);
          groundHeights[j]=ground(local.x,local.z);
        }
        const floor=groundHeights[j]-rig.position.y;
        const settleHere=smoothstep(collapse+.14*tip-.075*a.t,0,.92);
        xyz.x=xyz.x*flight+collapse*x;
        xyz.y=xyz.y*(1-settleHere)+settleHere*(floor+.047+Math.abs(fold)*.8+.13*a.h+.04*a.bulge);
        xyz.z=xyz.z*flight+collapse*(z+.3*wave*flight);
      }
      position.setXYZ(i,xyz.x,xyz.y,xyz.z);
    }
    position.needsUpdate=true;
    geo.computeVertexNormals();
    tipAir(g,position,cellIndex(0,M-2,0),cellIndex(WIDTH-1,M-2,0),rotation,landed,day);
    recess.material.color.setScalar(.05+.95*day);
    cloth.emissiveIntensity=(.087+.076*g.inflation)*day;
    if(sampleFloor)parked=version;
    if(collapse===1)settled=true;
    lines.material.opacity=.78*g.extraction*(1-smoothstep(settle,.05,.7));
    n=0;
    apex.fromBufferAttribute(position,cellIndex((WIDTH-1)/2,10,1));
    if(chute.visible){
      bridle.copy(apex);
      const trailing=g.sweep+g.slider*.92;
      if(bag.visible){
        bag.position.copy(bridle);bag.rotation.x=trailing;
        bag.scale.setScalar(smoothstep(open,0,.14)*(1-out));
      }
      chute.position.set(.32*sin(6*t)+.74*(1-open),2.12*cos(trailing),2.12*sin(trailing))
        .multiplyScalar(g.extraction).add(bridle);
      chute.rotation.x=trailing;
      chute.scale.setScalar(g.extraction*(1-smoothstep(f,.52,.99)));
      fork.copy(chute.position).lerp(bridle,.22*chute.scale.x);
      segment(bridle,fork);
      for(let j=0;j<8;j++){
        cable.fromBufferAttribute(rim,490+j*6).multiplyScalar(chute.scale.x)
          .applyQuaternion(chute.quaternion).add(chute.position);
        segment(fork,cable);
      }
    }
    if(open<=0){lineGeo.setDrawRange(0,n);points.needsUpdate=true;return;}
    apex.fromBufferAttribute(position,cellIndex((WIDTH-1)/2,10,0));
    centre.set(0,0,0);
    for(const side of pilot.sides){
      const front=g.front*flight*(1-(side.sign<0?l:r));
      for(let row=0;row<3;row++){
        anchor.copy(side.riser);
        if(row===2)anchor.lerp(side.grip,smoothstep(f,.35,.76));
        if(row===0)anchor.lerp(side.grip,front);
        anchor.z+=.072*(row-1)*(1-front);
        const slide=.965-.915*g.slider;
        const corner=(side.sign>0?2:0)+(row===0?0:1);
        fork.copy(side.riser).lerp(apex,slide);
        fork.x+=side.sign*.21*slide*out;
        fork.z+=(row===0?-1:1)*(.075+.18*slide)*out;
        if(row!==2){
          corners.setXYZ(corner,fork.x,fork.y,fork.z);centre.add(fork);
        }
        anchor.lerp(side.riser,1-open);
        segment(anchor,fork);
        if(!fabric.visible){segment(fork,apex);continue;}
        for(let i=0;i<5;i++){
          const cell=side.sign<0?i:9-i;
          const k=cellIndex(cell*N,[5,11,M][row],0);
          cable.fromBufferAttribute(position,k);
          segment(fork,cable);
        }
      }
    }
    centre.multiplyScalar(.25);
    corners.setXYZ(4,centre.x,centre.y+.059+.015*wave,centre.z);
    corners.needsUpdate=true;slideGeo.computeVertexNormals();
    lineGeo.setDrawRange(0,n);points.needsUpdate=true;
  }
  return {update};
}
