import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Seeded once at load. Four linen bays share one mipmapped swatch.
function swatch(timber=false){
  const c=document.createElement('canvas'),w=c.width=timber?128:512,h=c.height=768;
  const g=c.getContext('2d');
  let seed=1903;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const im=g.createImageData(w,h),a=im.data;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=4*(y*w+x),u=x/128,v=y/h;
    const grain=(rand()-.5)*16;
    const lines=x*.57+2*Math.sin(y*.013)+Math.sin(x*.17+y*.022);
    const value=timber?207+grain+23*Math.sin(lines)+14*Math.cos(lines*2.9)+7*Math.cos(x*.21)
      : 241+grain+4*((x%2)+(y%2)-1)-24*Math.cos(u*Math.PI)**24
        -8*Math.cos(u*Math.PI*2)-14*Math.abs(2*v-1)**6
        -7*Math.sin(6.283*u+.048*y)*Math.cos(.031*y+.4*u);
    a[i]=value+7;a[i+1]=value;a[i+2]=value-11;a[i+3]=255;
  }
  g.putImageData(im,0,0);
  if(!timber){
    for(const y of [0,121,655,h]){
      g.fillStyle='#75502338';g.fillRect(0,y-7,w,14);
      g.fillStyle='#42250872';g.fillRect(0,y-1,w,2);
      g.fillStyle='#fff9d792';g.fillRect(0,y+1,w,2);
    }
    for(let x=0;x<=w;x+=128){
      g.fillStyle='#ffecc7b8';g.fillRect(x-4,0,8,h);
      g.fillStyle='#866242ac';
      for(const d of [-5,5]){
        g.fillRect(x+d,0,1,h);
        for(let y=0;y<h;y+=8)g.fillRect(x+d-1,y,2,3);
      }
      for(const y of [121,655]){
        g.fillStyle='#87482652';g.fillRect(x-9,y-9,18,18);
        g.fillStyle='#452b19';g.fillRect(x-2,y-2,4,4);
      }
    }
  }
  const map=new T.CanvasTexture(c);
  map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=4;
  return map;
}

// All struts, cables and cloth use the same bend and twist fields. The
// third target moves only the fabric between ribs, never the seams.
function rigWing(mesh,cloth){
  const g=mesh.geometry,pos=g.attributes.position,norm=g.attributes.normal;
  const delta=()=>new T.BufferAttribute(new Float32Array(pos.count*3),3);
  const bend=delta(),twist=delta(),billow=delta();
  const bn=delta(),tn=delta(),fn=delta();
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i),u=Math.abs(x)/(x<0?6.095:6.195);
    const f=Math.max(0,(u-.124)/.876),k=f*f,dx=2*f*Math.sign(x)/(.876*(x<0?6.095:6.195));
    const y=norm.getY(i);
    bend.setY(i,k*.36);
    twist.setY(i,k*(z+.28)*.14);
    bn.setX(i,-y*dx*.36);
    tn.setXYZ(i,-y*dx*(z+.28)*.14,0,-y*k*.14);
    if(cloth){
      const shape=Math.max(0,1-z*z),b=Math.PI*18*u;
      billow.setY(i,.024*Math.sin(b)**2*shape);
      fn.setX(i,-y*.22*Math.sin(2*b)*Math.sign(x)*shape);
    }
  }
  g.morphTargetsRelative=true;
  g.morphAttributes.position=[bend,twist,billow];
  g.morphAttributes.normal=[bn,tn,fn];
  mesh.updateMorphTargets();
}

// Original game model of the 1903 Flyer. +Z points toward the pusher props.
export async function loadPlane(){
  const group=new T.Group();group.name='1903 Wright Flyer';
  const plane={group,manifest:{revision:group.name},flexMeshes:[],collisionParts:[],breakawayParts:[],
    exhaustPorts:[],props:[],wings:[],elevators:[],groundContact:{
      main:[.69,-1.34,-1.27],tail:[0,-1.34,1.1],mainPort:[-.69,-1.34,-1.27],
      mainStarboard:[.69,-1.34,-1.27],mainHalfTrack:.69,bellyHeight:1.27}};
  const paint=(color,metalness=0,roughness=.76)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const wood=paint(0xad622b),oak=paint(0x794221),metal=paint(0x39404a,.56,.47),brass=paint(0xb68947,.56,.46);
  const leather=paint(0x482b1e),face=paint(0xcd9267);
  const cloth=paint(0xf8e4ba,0,.91),hem=paint(0xb68a58);
  wood.map=oak.map=swatch(true);wood.roughness=.44;oak.roughness=.53;
  cloth.map=swatch();
  cloth.bumpMap=cloth.map;cloth.bumpScale=.0016;
  cloth.roughness=.83;
  wood.bumpMap=oak.bumpMap=wood.map;wood.bumpScale=oak.bumpScale=.0012;
  plane.linen=cloth;
  function part(name,role,strength,tier,x=0,y=0,z=0){
    const p=new T.Group();p.name=name;p.position.set(x,y,z);group.add(p);
    plane.collisionParts.push(p);
    if(strength)plane.breakawayParts.push({object:p,label:name.toUpperCase(),aeroSurface:role,
      airborne:tier!==undefined,airborneTier:tier,strength,cell:1.85,density:5});
    return p;
  }
  function add(p,geo,m,x=0,y=0,z=0){
    const o=new T.Mesh(geo,m);o.position.set(x,y,z);p.add(o);o.castShadow=o.receiveShadow=true;return o;
  }
  function beam(p,a,b,r=.024,m=wood){
    const from=new T.Vector3(...a),to=new T.Vector3(...b),dir=to.clone().sub(from);
    const o=add(p,new T.CylinderGeometry(r,r,dir.length(),6),m);
    o.position.lerpVectors(from,to,.5);o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize());
    return o;
  }
  function oval(p,x,y,z,w,h,d,m){
    const o=add(p,new T.SphereGeometry(1,12,8),m,x,y,z);o.scale.set(w,h,d);return o;
  }
  function box(p,x,y,z,w,h,d,m){return add(p,new T.BoxGeometry(w,h,d),m,x,y,z);}
  // Closed sections keep the fabric lit from above and below. Rib spacing
  // follows the frame, even when the outer trailing edge twists.
  function fabric(p,side,y,span,chord,ribs,sag=0){
    const v=[],uv=[],idx=[],N=20;
    for(let i=0;i<=ribs*4;i++)for(let j=0;j<=N;j++){
      const u=i/(4*ribs),a=2*Math.PI*j/N,t=.5-.5*Math.cos(a);
      const z=chord*(t-.5)*(1-.052*Math.pow(u,16));
      v.push(side*span*u,y+chord*(.2*t*(1-t)+.011*Math.sin(a))-(.015*Math.sin(i*Math.PI/4)**2)-sag*u*u-(sag ? .06*z:0),z);
      uv.push(i/16,t);
      if(i&&j){const k=i*(N+1)+j,l=k-N-1;idx.push(l-1,l,k,l-1,k,k-1);}
    }
    if(side<0)idx.reverse();
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(v,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(idx);geo.computeVertexNormals();
    add(p,geo,cloth);
    for(let i=0;i<ribs;i++){
      const point=u=>[side*span*u,y-sag*u*u+(sag ? .059:0),-chord*.5*(1-.052*u**16)];
      beam(p,point(i/ribs),point((i+1)/ribs),.016,hem);
    }
  }
  // Carved, twisted blades. The broad outer paddle narrows before the
  // fabric-wrapped tip. Reverse the pitch and the rotation on the other side.
  function blade(prop,sign,side){
    const stations=[[.018,.043,.041,.86],[.19,.051,.035,.76],[.41,.066,.028,.54],
      [.72,.094,.022,.38],[.98,.116,.017,.28],[1.142,.115,.014,.235],
      [1.223,.092,.012,.22],[1.28,.046,.009,.21],[1.295,.002,.003,.2]];
    const v=[],idx=[],uv=[],n=12;
    stations.forEach(([x,w,th,pitch],i)=>{
      for(let j=0;j<=n;j++){
        const a=j*2*Math.PI/n,c=Math.cos(a)*w,b=Math.sin(a)*th;
        const tilt=side*pitch;
        v.push(x,c*Math.cos(tilt)-b*Math.sin(tilt)+x*x*.034,
          c*Math.sin(tilt)+b*Math.cos(tilt));
        uv.push(j/n,x/1.295);
        if(i&&j){const k=i*(n+1)+j,l=k-n-1;idx.push(l-1,l,k,l-1,k,k-1);}
      }
    });
    const geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.Float32BufferAttribute(v,3));
    geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geom.setIndex(idx);geom.computeVertexNormals();
    for(const [a,b,m] of [[0,5,wood],[5,8,hem]]){
      const section=geom.clone();section.setIndex(idx.slice(a*n*6,b*n*6));
      add(prop,section,m).rotation.z=sign>0 ? 0 : Math.PI;
    }
  }
  const frame=part('Fuselage skid frame');
  // Skid to highest point of the propeller sweep is 2.80 m.
  const shaftY=.165;
  plane.breakawayParts.unshift({object:frame,strength:24,hitPoints:40,retainCore:true,
    timber:true,cell:1.55,density:7});
  for(const s of [-1,1]){
    const x=s*.69;
    beam(frame,[x,-1.3,1.12],[x,-1.3,-1.27],.04,oak);
    beam(frame,[x,-1.3,-1.27],[x,-.86,-2.85],.038);
    beam(frame,[x,-.86,-2.85],[x,.13,-3.055],.029);
    for(const z of [-.79,.72])beam(frame,[x,-1.3,z],[x,-.82,z],.038);
    beam(frame,[x,-.83,-.85],[x,.13,-3.055],.028);
    beam(frame,[x,-1.26,-1.41],[x,-.26,-2.16],.013,metal);
    beam(frame,[x,.94,.66],[s*.18,.635,2.38],.024);
    beam(frame,[x,-.82,.66],[s*.18,-.745,2.38],.024);
    beam(frame,[x,-.83,.66],[-s*.18,.635,2.38],.009,metal);
    const role=s<0?'Port':'Starboard',title=s<0?'Left ':'Right ';
    const wing=part(title+'biplane wing','wing'+role,11,1);
    plane.wings.push(wing);
    // The heavier engine side carried an extra 10 cm of wing.
    const span=s<0?6.095:6.195,step=(span-.75)/4;
    for(const level of [-.86,.89])fabric(wing,s,level,span,1.98,18,.25);
    for(const z of [-.77,.68]){
      for(let j=0;j<=4;j++){
        const d=.65+j*step,h=-.25*(d/span)**2-.06*z;
        beam(wing,[s*d,-.82+h,z],[s*d,.926+h,z],.028);
        for(const y of [-.774,.872]){
          beam(wing,[s*d,y+h-.045,z],[s*d,y+h+.045,z],.039,brass);
        }
        if(j===0)continue;
        const h0=-.25*((d-step)/span)**2-.06*z;
        for(const [a,b] of [[-.82,.92],[.92,-.82]])
          beam(wing,[s*(d-step),a+h0,z],[s*d,b+h,z],.006,metal);
      }
    }
    const tip=new T.Object3D();tip.position.set(s*span,.585,.92);wing.add(tip);
    plane[s<0?'tipL':'tipR']=tip;
    const elevator=part(title+'forward elevator','elevator'+role,9,0,0,-.27,-3.055);
    plane.elevators.push(elevator);
    for(const h of [-.34,.34])fabric(elevator,s,h,1.85,.606,6);
    for(const d of [.65,1.75])beam(elevator,[s*d,-.34,0],[s*d,.37,0],.017,oak);
    beam(frame,[s*1.75,-.81,.17],[s*1.75,shaftY,1.33],.029);
    beam(frame,[s*1.75,.94,.21],[s*1.75,shaftY,1.33],.029);
    beam(frame,[s*1.75,shaftY,.57],[s*1.75,shaftY,1.43],.044,metal);
    beam(frame,[x,-.86,-2.85],[x,-.61,-3.055],.026);
    beam(frame,[x,-.64,-3.055],[-x,.066,-3.055],.006,metal);
    beam(frame,[x,-.79,.65],[-x,-1.27,-.78],.007,metal);
    beam(frame,[x,-.76,-.77],[-x,-.835,.68],.007,metal);
    for(const h of [-.32,.37])beam(elevator,[s*.65,h,0],[s*1.75,.05-h,0],.005,metal);
    const prop=part(title+'wooden propeller','propeller',10,0,s*1.75,shaftY,1.45);
    for(const d of [-1,1])blade(prop,d,s);
    beam(prop,[0,0,-.071],[0,0,.058],.125,oak);
    oval(prop,0,0,0,.113,.113,.094,brass);
    prop.rotation.z=s*1.527;plane.props.push(prop);
  }
  const tail=part('Twin rudder','rudder',11,0,0,-.055,2.38);plane.rudder=tail;
  for(const x of [-.18,.18]){
    box(tail,x,0,.33,.033,1.4,.66,cloth);
    for(const h of [-.7,-.35,0,.35,.7])beam(tail,[x,h,0],[x,h,.66],.013);
    for(const z of [0,.66])beam(tail,[x,-.71,z],[x,.71,z],.017,oak);
  }
  for(const h of [-.69,.69]){
    beam(tail,[-.18,h,.65],[.18,h,.65],.013);
    beam(tail,[-.18,h,0],[.18,h,0],.013);
    beam(tail,[-.18,h,0],[.18,h,.65],.005,metal);
  }
  for(const z of [-.77,.68])beam(frame,[-.69,-1.26,z],[.69,-1.26,z],.04);
  // Exposed horizontal four, valves, coolant return and finned radiator.
  const casting=paint(0x777e7e,.56,.47);
  box(frame,.29,-.627,-.014,.226,.245,.78,casting);
  for(let i=0;i<4;i++){
    const z=-.295+i*.186;
    beam(frame,[.37,-.58,z],[.593,-.58,z],.083,metal);
    beam(frame,[.515,-.58,z],[.545,-.58,z],.091,brass);
    beam(frame,[.58,-.58,z],[.605,-.58,z],.081,casting);
    beam(frame,[.556,-.525,z],[.556,-.411,z],.02,brass);
    beam(frame,[.37,-.47,z],[.563,-.408,z],.013,metal);
    oval(frame,.304,-.496,z,.038,.019,.038,brass);
  }
  for(const h of [-.406,-.7])
    beam(frame,[.556,h,-.314],[.556,h,.305],.024,brass);
  box(frame,.66,-.278,-.479,.106,.98,.12,metal);
  for(let i=0;i<24;i++)box(frame,.66,-.74+i*.039,-.482,.143,.012,.16,casting);
  beam(frame,[.66,.196,-.48],[.55,.196,-.48],.021,brass);
  beam(frame,[.55,.196,-.48],[.556,-.406,-.313],.018,brass);
  beam(frame,[.66,-.69,-.48],[.556,-.7,-.313],.018,brass);
  beam(frame,[.655,.46,-.75],[.655,.71,-.75],.055,brass);
  beam(frame,[.654,.454,-.749],[.39,-.49,-.29],.008,metal);
  // Crank pulley and chain drives, one crossed.
  beam(frame,[.29,-.61,.32],[.29,-.61,.626],.034,metal);
  for(const d of [-1,1]){
    const z=.56+.052*d;
    beam(frame,[.29,-.61,z-.014],[.29,-.61,z+.014],.048,brass);
    beam(frame,[d*1.75,shaftY,z-.021],[d*1.75,shaftY,z+.021],.115,metal);
    for(const b of [-1,1]){
      const dz=d<0 ? .016*b:0;
      beam(frame,[.29,-.61+.043*b,z+dz],[d*1.75,shaftY+d*.105*b,z+dz],.009,metal);
    }
  }
  // Instrument shelf, watch and small air-speed cups on the forward stay.
  box(frame,-.32,-.633,-1.16,.33,.037,.16,wood);
  beam(frame,[-.286,-.63,-1.16],[-.286,-.59,-1.16],.055,brass);
  beam(frame,[-.286,-.59,-1.16],[-.286,-.587,-1.16],.046,cloth);
  beam(frame,[-.286,-.584,-1.16],[-.264,-.584,-1.191],.003,metal);
  beam(frame,[-.69,-.997,-2.36],[-.69,.067,-2.36],.011,metal);
  const cups=plane.cups=new T.Group();frame.add(cups);cups.position.set(-.69,.065,-2.36);
  for(const s of [-1,1]){
    beam(cups,[0,0,0],[s*.115,0,0],.005,brass);
    beam(cups,[0,0,0],[0,0,s*.115],.005,brass);
    for(let i=0;i<2;i++){
      const cup=add(cups,new T.SphereGeometry(.032,10,6,0,Math.PI),
        brass,i?0:s*.115,0,i?s*.115:0);
      cup.rotation.y=(i?-Math.PI/2:0)+(s<0?Math.PI:0);
    }
  }
  // A prone aviator. The hips slide across the cradle, the head can look
  // into turns, and each scarf link trails its parent by a little more.
  const coat=paint(0x374858),cap=paint(0x53463b),linen=paint(0xe4cfab),scarf=paint(0x952e19);
  const pants=paint(0x5c5144),hair=paint(0x33231e);
  const joint=(parent,name,x,y,z)=>{
    const node=new T.Group();node.name=name;parent.add(node);node.position.set(x,y,z);
    return node;
  };
  box(frame,-.36,-.725,-.08,.51,.096,1.67,oak);
  const pilot=plane.pilot=joint(frame,'Aviator',-.36,-.53,-.14);
  // Match the jumper's stature from cap to heels, excluding the outstretched hands.
  pilot.scale.setScalar(.9);
  pilot.position.y-=.022;
  const head=plane.head=joint(pilot,'Flat cap',0,.28,-.79);
  const jacket=oval(pilot,0,.048,-.266,.214,.166,.415,coat);
  jacket.rotation.x=.24;
  oval(pilot,0,.132,-.539,.256,.153,.176,coat);
  oval(pilot,0,-.018,.027,.207,.145,.186,pants);
  oval(pilot,0,.005,-.033,.212,.155,.066,leather);
  box(pilot,0,.157,-.04,.061,.014,.045,brass);
  oval(pilot,0,.195,-.669,.123,.114,.135,linen);
  oval(pilot,0,.224,-.65,.149,.106,.102,scarf);
  oval(head,0,0,0,.106,.143,.128,face);
  oval(head,0,-.048,-.062,.084,.096,.073,face);
  oval(head,0,-.084,-.127,.029,.004,.006,leather);
  oval(head,0,-.108,-.095,.047,.03,.029,face);
  oval(head,0,.037,.048,.12,.12,.111,hair);
  oval(head,0,-.014,-.131,.019,.04,.027,face).rotation.x=.32;
  oval(head,0,.112,.004,.145,.085,.168,cap);
  oval(head,0,.089,-.052,.14,.037,.156,cap).rotation.x=-.14;
  oval(head,0,.066,-.116,.123,.012,.102,leather).rotation.x=-.14;
  oval(head,0,.195,.019,.016,.009,.016,leather);
  const forearm=plane.forearm=joint(pilot,'Elevator arm',-.221,-.093,-.54);
  for(const s of [-1,1]){
    oval(head,s*.112,-.013,.002,.023,.04,.027,face);
    oval(head,s*.039,.004,-.117,.02,.008,.007,linen).rotation.y=-s*.32;
    oval(head,s*.038,.004,-.124,.007,.008,.005,hair);
    oval(head,s*.043,.022,-.116,.028,.006,.007,hair).rotation.set(0,-s*.32,-s*.12);
    oval(head,s*.023,-.053,-.134,.028,.009,.009,hair).rotation.set(0,-s*.21,-s*.23);
    beam(head,[s*.004,.195,.022],[s*.105,.159,.002],.003,leather);
    const x=s*.112;
    oval(pilot,x,-.045,.24,.098,.109,.264,pants).rotation.x=.15;
    oval(pilot,x,-.065,.6,.078,.084,.257,pants).rotation.x=-.09;
    oval(pilot,x,-.039,.836,.074,.091,.143,leather);
    oval(pilot,x,-.091,.926,.073,.131,.078,leather).rotation.x=-.41;
    oval(pilot,s*.224,.027,-.549,.095,.189,.096,coat).rotation.x=-.34;
    if(s<0){
      oval(forearm,0,0,-.226,.071,.072,.227,coat).rotation.x=.14;
      oval(forearm,0,.031,-.4,.063,.071,.039,linen);
      oval(forearm,0,.053,-.473,.057,.061,.088,leather);
      beam(forearm,[0,-.157,-.387],[0,.126,-.498],.017,oak);
      oval(forearm,0,.124,-.498,.029,.035,.029,brass);
    }else{
      oval(pilot,.203,-.093,-.749,.069,.076,.212,coat).rotation.y=.13;
      oval(pilot,.175,-.124,-.936,.064,.06,.038,linen);
      oval(pilot,.161,-.131,-1.005,.06,.044,.094,leather);
    }
    box(pilot,s*.21,-.087,.045,.032,.157,.285,wood);
  }
  plane.streamer=[];
  let parent=pilot;
  for(let i=0;i<5;i++){
    parent=joint(parent,'Silk scarf',i?0:-.084,i?0:.295,i ? .119:-.642);
    box(parent,0,0,.06,.085,.012,.128,scarf);
    plane.streamer.push(parent);
  }
  // One draw per material per moving or detachable assembly.
  for(const p of [...plane.collisionParts,pilot,head,forearm,cups]){
    const batches=new Map();
    for(const o of [...p.children]){
      if(!o.isMesh)continue;
      o.updateMatrix();o.removeFromParent();
      const geo=o.geometry.index?o.geometry.toNonIndexed():o.geometry;
      if(!batches.has(o.material))batches.set(o.material,[]);
      batches.get(o.material).push(geo.applyMatrix4(o.matrix));
    }
    for(const [m,gs] of batches){
      const o=add(p,mergeGeometries(gs),m);
      if(plane.wings.includes(p)){
        rigWing(o,m===cloth);plane.flexMeshes.push(o);
      }
    }
  }
  return plane;
}
export function updatePlaneVisual(plane,input={},phys={},dt=0){
  if(phys.crashed)return;
  const t=phys.time||0,yaw=input.yawSm||0;
  const roll=T.MathUtils.clamp((input.rollSm||0)+.55*yaw,-1,1);
  const rpm=phys.flyerRPM||0;
  plane.cups.rotation.y+=dt*(phys.airspeed||0)*1.5;
  plane.forearm.rotation.x=.22*(input.pitchSm||0);
  const flow=T.MathUtils.smoothstep(phys.airspeed||0,3,14);
  const motion=dt&&input.flightMotion!==0 ? 1:0;
  const load=phys.grounded?0:flow*T.MathUtils.clamp(phys.gLoad??1,-1.7,2);
  const gust=motion*(phys.flyerGust||0),shear=motion*(phys.flyerShear||0);
  const rattle=motion*(phys.throttle||0)*(.72*Math.sin(61*t)+.28*Math.sin(43*t));
  plane.linen.roughness=.86-.073*flow-.034*Math.min(1,Math.abs(load));
  const flutter=motion*flow*(.2+.65*(phys.stallMargin||0)+.38*Math.abs(gust));
  for(let i=0;i<2;i++){
    const s=i?1:-1,wing=plane.wings[i],tip=i?plane.tipR:plane.tipL;
    plane.props[i].rotation.z+=dt*s*(rpm*Math.PI/(30*2.875)+rattle*.38);
    plane.elevators[i].rotation.x=(input.pitchSm||0)*.35+.057*gust+.039*flutter*Math.sin(29*t)+.006*rattle;
    const target=.47*load+.58*gust+s*.45*shear+.24*flutter*Math.sin(23*t+s);
    // Underdamped wood frame. Substep on slow frames, initialize in place on reset.
    if(!dt){wing.flex=target;wing.rate=0;}
    for(let left=Math.min(dt,.1);left>0;){
      const h=Math.min(left,1/120);
      wing.rate+=h*((target-wing.flex)*210-12*wing.rate);
      wing.flex+=h*wing.rate;left-=h;
    }
    const bend=T.MathUtils.clamp(wing.flex,-1,1.3);
    const twist=s*roll*.9+.29*shear+.32*flutter*Math.sin(36*t+s);
    const billow=.61*load+.28*gust+.16*s*shear+flutter*(.72*Math.sin(23*t+s)+.33*Math.sin(37*t-s))+.19*rattle;
    for(const o of wing.children)if(o.morphTargetInfluences){
      const w=o.morphTargetInfluences;
      w[0]=bend;w[1]=twist;w[2]=billow;
    }
    tip.position.y=.585+.36*bend+.168*twist;
  }
  plane.rudder.rotation.y=roll*.37+.044*shear+.047*flutter*Math.sin(33*t);
  // Pivot about the shoulders so the left hand stays on its lever.
  plane.pilot.rotation.y=.105*roll+.016*shear;
  plane.pilot.position.x=-.36+Math.sin(plane.pilot.rotation.y)*.855;
  plane.pilot.rotation.z=-.106*roll-.066*shear;
  plane.pilot.rotation.x=.021*gust+.008*rattle+.006*motion*Math.sin(t*3);
  plane.head.rotation.set(-.06*(input.pitchSm||0)+.058*gust+.016*rattle,
    -.33*roll-.25*yaw+.063*motion*Math.sin(t*1.35),.12*roll+.062*shear);
  for(let i=0;i<plane.streamer.length;i++){
    const link=plane.streamer[i];
    link.rotation.x=(i===0 ? .34*(1-flow):0)+.17*motion*flow*Math.sin(t*23-i*1.26);
    link.rotation.y=.118*motion*flow*Math.sin(t*14-i*.92)+.056*shear;
  }
}
