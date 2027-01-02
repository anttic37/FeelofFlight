import * as T from 'three';
import {assembly,paint,decal,insignia,updateSkin,rings} from './aircraft-art.js';
import {openDeck,fitSill} from './cockpit.js';

// One airframe-scale atlas. V runs aft along the fuselage, U wraps around
// it. Avoid shrinking the same grid of panels onto every control surface.
function airframeFinish(){
  const c=document.createElement('canvas');c.width=512;c.height=1024;
  const g=c.getContext('2d');
  let seed=846;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  g.fillStyle='#eeeeef';g.fillRect(0,0,512,1024);
  const cuts=[0,63,121,207,259,352,473,536,659,778,817,948,1024];
  for(let j=1;j<cuts.length;j++){
    const y=cuts[j-1],h=cuts[j]-y;
    const cols=j%3?[0,52,124,201,256,312,388,458,512]:[0,85,158,256,354,427,512];
    for(let i=1;i<cols.length;i++){
      const x=cols[i-1],w=cols[i]-x;
      const wash=g.createLinearGradient(x,y,x+8,y+h);
      wash.addColorStop(0,'rgba(49,58,66,'+(.03+.06*rand())+')');
      wash.addColorStop(.21,'rgba(49,58,66,'+.036*rand()+')');
      wash.addColorStop(1,'#2c343b08');
      g.fillStyle=wash;g.fillRect(x,y,w,h);
      g.strokeStyle='#1f2c3948';g.lineWidth=.85;g.strokeRect(x,y,w,h);
      g.fillStyle='#23344066';
      for(let k=4;k<w;k+=6)g.fillRect(x+k,y+2,1.3,1.3);
      if(rand()<.21&&h>55){
        g.strokeStyle='#182a366f';g.strokeRect(x+8,y+14,28,21);
        for(let k=0;k<4;k++)g.fillRect(x+13,y+19+3*k,18,1.5);
      }
    }
  }
  for(const x of [3,253,509]){
    for(let i=0;i<80;i++){
      const start=359+rand()*53;
      g.fillStyle='rgba(50,41,38,'+.021*rand()+')';
      g.fillRect(x+rand()*41-20,start,5+rand()*12,115-rand()*54);
    }
  }
  const pixels=g.getImageData(0,0,512,1024);
  for(let i=0;i<pixels.data.length;i+=4){
    const value=(rand()-.5)*12;
    for(let j=0;j<3;j++)pixels.data[i+j]+=value;
  }
  g.putImageData(pixels,0,0);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
  map.userData.load=new T.Vector4();map.anisotropy=4;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  return map;
}

// Single-seat AV-8B, 14.1 m from nose to tail, 9.25 m span.
// All four rotating ducts share a transverse axis direction. Their local
// +Z points along the exhaust, including when it swings past vertical.
export async function loadPlane(){
  const group=new T.Group();
  group.name='AV-8B Harrier II';
  const main=[.175,-1.55,1.08],port=[-.175,-1.55,1.08],nose=[0,-1.55,-4.18];
  const plane={group,manifest:{revision:group.name},collisionParts:[],breakawayParts:[],
    flexMeshes:[],exhaustPorts:[],wings:[],ducts:[],legs:[],sides:[{s:0,spool:0,surge:0,phase:0}],
    groundContact:{tricycle:true,main,mainPort:port,mainStarboard:main,mainHalfTrack:.175,tail:nose,
      bellyHeight:.84,supportPoints:{mainPort:[port,[-3.29,-1.55,.97]],mainStarboard:[main,[3.29,-1.55,.97]],tail:[nose]}}};
  const {part,bind,mesh,box,loft,tube,rod,sphere,foil,hingedFoil,wingMark,finish}=assembly(plane);
  const surface=airframeFinish();
  plane.sheetLoad=surface.userData.load;
  const coat=paint(0x909ca4,.16,.69,surface),dark=paint(0x687782,.13,.68,surface);
  const pale=paint(0x737f89,.48,.46),rim=paint(0x98a3a9,.56,.34);
  const graphite=paint(0x303d49),black=paint(0x10161b,.11,.73),rubber=paint(0x171b22,.03,.87);
  const steel=paint(0x625e5e,.75,.35),gold=paint(0xffb534,.29,.41);
  const hot=paint(0x362622,.45,.46);
  hot.emissive.set(0xff511c);plane.hot=hot;
  const flight=decal(g=>{
    g.fillStyle='#192532';g.font='900 231px Arial';g.fillText('CF',256,155);
    g.font='bold 88px monospace';g.fillText('164075',256,320);
    g.fillRect(61,382,390,11);g.font='bold 61px Arial';g.fillText('MARINES',256,448);
  });
  const markings=decal(g=>{
    g.fillStyle='#26313c';g.font='900 252px Arial';g.fillText('07',256,198);
    g.fillStyle='#dda34d';g.fillRect(81,353,343,69);
    g.fillStyle='#202e3a';g.font='bold 54px Arial';g.fillText('RESCUE',256,390);
  });
  const star=insignia();
  // Transparent gutters prevent clamped mip levels smearing the bars
  // across the rest of the projected wing.
  const art=star.map.image.getContext('2d');
  art.clearRect(0,0,14,512);art.clearRect(498,0,14,512);
  plane.inletDoors=[];
  const hull=bind(part(group,'Fuselage'),66,1.94,null,null,{retainCore:true,density:19,hitPoints:120});
  const body=loft(hull,coat,[[-7.16,.007,.007,-.251],[-7,.126,.132,-.221],[-6.57,.317,.312,-.158],
    [-5.91,.488,.509,-.052],[-5.37,.543,.615,.024],[-4.53,.624,.679,.092],[-3.74,.65,.735,.12],
    [-3.23,.682,.767,.137],[-2.63,.772,.828,.115],[-1.31,.951,.857,.052],[.45,.913,.835,.03],
    [1.73,.817,.704,.058],[2.65,.663,.563,.113],[4.3,.469,.476,.201],[5.98,.271,.292,.272],
    [6.8,.136,.173,.319],[6.91,.044,.049,.335]],40);
  const {position,uv}=body.geometry.attributes;
  for(let i=0;i<position.count;i++)uv.setY(i,(position.getZ(i)+7.18)/14.1);
  openDeck(body,40,-5.37,-3.23,6);
  loft(hull,graphite,[[-7.174,.003,.003,-.251],[-7,.14,.145,-.221],[-6.57,.329,.325,-.158],[-5.92,.496,.516,-.052]]);
  // Forward sensor blister, windscreen coaming and stowed port probe.
  loft(hull,dark,[[-6.13,.098,.096,.408],[-5.91,.158,.15,.438],[-5.56,.171,.108,.504],[-5.23,.09,.045,.576]]);
  sphere(hull,black,0,.419,-6.122,.094,.084,.032);
  rod(hull,dark,[-.76,.66,-2.62],[-.807,.62,-3.39],.091);
  rod(hull,coat,[-.807,.62,-3.39],[-.81,.59,-4.58],.055);
  rod(hull,steel,[-.81,.59,-4.58],[-.81,.58,-4.78],.072);
  // Dorsal spine, canopy fairing, lift improvement fences and ventral brake.
  loft(hull,dark,[[-3.34,.565,.658,.79],[-2.83,.56,.509,.822],[-2.11,.532,.368,.833],
    [-.72,.445,.255,.83],[1.68,.321,.205,.706],[3.86,.23,.118,.637],[4.29,.033,.039,.601]]);
  box(hull,graphite,0,-.8,.28,.52,.057,1.28);
  for(const z of [-1.6,2.4,4.52])box(hull,graphite,0,z<0?1.19:z>3?.768:.944,z,.044,.265,.261).rotation.x=.47;
  const glass=paint(0x344c61,.51,.099);
  glass.transparent=true;glass.opacity=.48;glass.depthWrite=false;glass.side=T.DoubleSide;
  const canopy=bind(part(group,'Canopy'),24,1.12,null,null,{density:7});
  const rimStations=[[-5.78,.009,.46,.294,.237],[-5.37,.41,.623,.455,.293],
    [-5.06,.508,.766,.536,.302],[-4.9,.538,.814,.556,.322],
    [-4.47,.578,.865,.552,.347],[-3.91,.59,.881,.566,.367],[-3.27,.55,.876,.547,.389]];
  fitSill(hull,coat,graphite,{mesh,rod,bodyV:z=>(z+7.18)/14.1},rimStations,-4.9,-3.27);
  const heights=[.01,.36,.484,.57,.665,.695,.572];
  const glazing=loft(canopy,glass,rimStations.map(([z,w,y],i)=>[z,w,heights[i],y]));
  openDeck(glazing,28,-6,-3,7,true);
  for(const [z,y,w,h] of [[-4.9,.814,.55,.588],[-3.29,.876,.563,.591]]){
    const frame=loft(canopy,graphite,[[z-.039,w,h,y],[z+.039,w,h,y]]);
    openDeck(frame,28,-6,-3,7,true);
  }
  // Recessed reaction-control ports and heat-stained shielding.
  for(const s of [-1,1]){
    mesh(hull,rings([[1.24,.879,.70,.06],[1.87,.837,.69,.07],[2.43,.733,.623,.1],[2.78,.673,.583,.12]],18,
      ([z,w,h,y],a)=>[s*w*Math.cos(.18*a-.935),y+h*Math.sin(.18*a-.935),z],s<0),steel);
    rod(hull,graphite,[s*.85,.2,1.42],[s*.661,.221,2.77],.018);
    sphere(hull,graphite,s*.306,.287,5.74,.026,.067,.111);
    for(let i=0;i<5;i++)box(hull,black,s*.182,.994-i*.022,.43+i*.138,.22,.022,.054);
    rod(hull,rim,[s*.484,-.46,-3.04],[s*.559,-.45,-2.16],.028);
  }
  // Extended fin fillet and the rear reaction jet housing.
  const tailCone=part(hull,'Tail reaction jet',0,.324,6.65);
  tube(tailCone,steel,.131,.126,.241);
  tube(tailCone,black,.093,.25,.02);
  const fin=bind(part(group,'Vertical stabilizer',0,.324,4.5),28,1.37,'fin',1);
  fin.rotation.z=Math.PI/2;
  foil(fin,dark,1,[[0,0,-2.11,1.69,.176],[.419,0,-1.334,1.697,.147],[.66,0,-.439,1.699,.137],[2.46,0,.62,1.77,.079],
    [2.57,0,.73,1.77,.074]]);
  foil(fin,graphite,1,[[2.41,0,.571,1.8,.093],[2.64,0,.773,1.81,.076]]);
  foil(fin,gold,1,[[2.398,0,.554,1.803,.095],[2.46,0,.612,1.803,.094]]);
  const rudder=plane.rudder=bind(part(fin,'Rudder',.34,0,1.68),14,1.1,'rudder',0);
  hingedFoil(rudder,coat,1,[[0,0,0,.622,.082],[2.09,0,.07,.45,.056]]);
  const beacon=plane.beacon=new T.MeshBasicMaterial({color:0xff4433});
  sphere(fin,beacon,2.625,0,1.75,.051,.056,.083);

  for(const s of [-1,1]){
    const side=s<0?'Port':'Starboard';
    const code=mesh(fin,new T.PlaneGeometry(.98,1.01),flight,1.794,-s*.102,1.034);
    code.rotation.set(0,s*Math.PI/2,-Math.PI/2,'ZYX');
    const number=mesh(hull,new T.PlaneGeometry(.548,.455),markings,s*.641,.162,-4.495);
    number.rotation.y=s*1.627;
    number.castShadow=false;
    rod(hull,graphite,[s*.426,.578,-5.41],[s*.55,.719,-4.91],.042);
    rod(hull,dark,[s*.55,.719,-4.91],[s*.552,.791,-3.21],.061);
    rod(hull,rim,[s*.44,.346,-5.64],[s*.635,.415,-5.48],.021);
    const fence=part(hull,side+' lift strake',s*.412,-.554,0);
    fence.rotation.z=-Math.PI/2;
    foil(fence,dark,1,[[0,0,-1.97,1.23,.075],[.314,0,-1.59,1.05,.057],[.416,0,-1.18,.88,.033]]);
    // Deep oval intakes with auxiliary blow-in doors around the shoulders.
    const scoop=part(hull,side+' intake',s*.816,.13,-3.12);
    loft(scoop,coat,[[0,.461,.718],[.192,.499,.777],[.623,.507,.773],[1.41,.431,.712],[2.27,.228,.584],[3.28,.071,.241]]);
    loft(scoop,graphite,[[.39,.338,.568],[.16,.378,.639],[.023,.402,.65]]);
    loft(scoop,rim,[[.023,.402,.65],[-.071,.428,.684],[-.048,.452,.707],[.019,.465,.731]]);
    sphere(scoop,black,0,0,.363,.414,.66,.111);
    for(let i=0;i<8;i++){
      const a=(i-3.5)*.352;
      const angle=s*Math.atan2(.507*Math.sin(a),.777*Math.cos(a));
      const x=s*.512*Math.cos(a),y=.783*Math.sin(a);
      box(scoop,graphite,x,y,.471,.024,.168,.29).rotation.z=angle;
      const frame=part(scoop,'Auxiliary inlet',x,y,.326);
      frame.rotation.z=angle;
      const door=part(frame,'Intake louver',s*.018,0,0);
      box(door,coat,0,0,.136,.018,.151,.268);
      plane.inletDoors.push({door,s,top:Math.max(0,Math.sin(a))});
    }
    for(const rear of [false,true]){
      const z=rear?1.19:-1.177,y=rear?-.178:-.147;
      const pedestal=part(hull,side+(rear?' hot':' cold')+' bearing',s*(rear?.837:.979),y,z);
      mesh(pedestal,new T.CylinderGeometry(.448,.448,.302,32),graphite).rotateZ(Math.PI/2);
      mesh(pedestal,new T.CylinderGeometry(.405,.405,.324,32),rim).rotateZ(Math.PI/2);
      const pivot=part(pedestal,'Vectoring nozzle');
      const casing=rear?steel:pale;
      // Quarter-turn elbow from the engine casing to a rectangular slotted exit.
      const path=[[.104,0,0,.36],[.269,.013,.26,.379],[.424,.082,.72,.359],
        [.507,.204,1.21,.33],[.538,.372,Math.PI/2,.303],[.538,.556,Math.PI/2,.294]];
      const bend=rings(path,32,
        ([x,d,b,r],a)=>{
          const u=Math.cos(a),v=Math.sin(a),px=r*Math.sign(u)*Math.abs(u)**.72;
          return [s*(x+Math.sin(b)*px),r*1.04*Math.sign(v)*Math.abs(v)**.72,d-Math.cos(b)*px];
        },s<0);
      mesh(pivot,bend,casing);
      const cx=s*.538;
      // Raised stiffeners follow the curved outside wall of the elbow.
      for(const h of [-.17,-.085,0,.085,.17]){
        let from;
        for(const [x,d,b,r] of path){
          const edge=r*(1-(Math.abs(h)/(1.04*r))**(2/.72))**.36+.008;
          const to=[s*(x+Math.sin(b)*edge),h,d-Math.cos(b)*edge];
          if(from)rod(pivot,rim,from,to,.014);
          from=to;
        }
      }
      box(pivot,rear?hot:black,cx,0,.526,.49,.5,.039);
      for(const sign of [-1,1]){
        box(pivot,graphite,cx,sign*.257,.55,.53,.039,.04);
        box(pivot,rim,cx+sign*.252,0,.549,.034,.51,.045);
      }
      for(let i=-1;i<=1;i++)box(pivot,steel,cx+i*.124,0,.563,.024,.493,.075);
      const mouth=part(pivot,'Exhaust outlet',cx,0,.588);
      plane.ducts.push({s,rear,pivot,mouth});
    }
    const wing=bind(part(group,side+' wing',0,.638,0),23,1.62,'wing'+side,1,{density:11});
    const wingSkin=foil(wing,dark,s,[[.387,.04,-2.77,1.254,.26],[.86,.067,-2.506,1.263,.226],[1.23,.021,-2.064,1.304,.185],[1.62,-.08,-1.116,1.336,.179],[2,-.144,-.782,1.374,.173],
      [3.34,-.366,.155,1.514,.116],[4.55,-.532,.98,1.681,.073],[4.62,-.54,1.12,1.68,.061],[4.651,-.54,1.18,1.664,.034],[4.656,-.54,1.32,1.61,.009]]);
    // Map seams along the span and chord on both faces.
    const skinAttr=wingSkin.geometry.attributes;
    for(let i=0;i<skinAttr.uv.count;i++){
      skinAttr.uv.setXY(i,skinAttr.position.getZ(i)*.27+.36,Math.abs(skinAttr.position.getX(i))*.19);
    }
    const flap=bind(part(wing,side+' flap',s*.973,.015,1.246),12,1.02,'flap'+side,0);
    hingedFoil(flap,coat,s,[[0,0,0,.736,.094],[1.84,-.299,.187,.762,.058]]);
    const aileron=bind(part(wing,side+' aileron',s*2.83,-.292,1.436),11,.88,'aileron'+side,0);
    hingedFoil(aileron,coat,s,[[0,0,0,.55,.067],[1.738,-.24,.217,.552,.039]]);
    const tip=plane[s<0?'tipL':'tipR']=part(wing,side+' tip',s*4.6,-.539,1.493);
    sphere(tip,graphite,0,0,0,.065,.076,.486);
    sphere(tip,new T.MeshBasicMaterial({color:s<0?0xff3229:0x36ffac}),0,0,-.41,.049,.057,.127);
    for(const x of [1.85,2.68,3.876]){
      const y=.161*(1-x);
      const mount=part(wing,'Pylon',x*s,y,.35+(x-1.85)*.41);
      // Tapered vertical webs bridge the skin and the removable rails.
      const web=part(mount,'Pylon web',s*.036,0,0);
      web.rotation.z=-Math.PI/2;
      foil(web,coat,1,[[0,0,-.52,.38,.068],[.367,0,-.748,.61,.05],[.427,0,-.704,.667,.048]]);
      const rail=loft(mount,graphite,[[-.793,.018,.012],[-.71,.066,.037],
        [.54,.066,.039],[.765,.037,.023],[.78,0,0]],12);
      rail.position.set(s*.036,-.435,0);
      // A saddle sits across the wing/pylon junction, following the sweep.
      const shoe=loft(mount,coat,[[-.45,.006,.013],[-.24,.103,.071],[.18,.098,.067],[.4,.009,.012]],12);
      shoe.position.set(s*.036,-.062,0);
    }
    const pod=part(wing,'Outrigger fairing',s*3.29,-.405,.986);
    loft(pod,coat,[[-.929,.011,.014],[-.6,.158,.166],[.17,.189,.201],[.83,.148,.154],[1.391,.089,.086],[1.686,.009,.009]]);
    const tail=bind(part(group,side+' tailplane',0,.298,4.993),18,1.19,'stabilizer'+side,1);
    foil(tail,coat,s,[[.155,0,-1.054,.646,.134],[2.27,-.595,.45,1.017,.061]]);
    const elevator=bind(part(tail,side+' elevator',s*.155,0,.63),12,.94,'elevator'+side,0);
    foil(elevator,dark,s,[[0,0,0,.562,.058],[2.115,-.595,.369,.693,.032]]);
    if(s<0)wingMark(wingSkin,star,-2.61,.507,1.05);
    plane.wings.push({s,wing,flap,aileron,tail,elevator});
  }
  function gear(parent,name,x,y,z,drop,r,track,sign){
    const leg=part(parent,name,x,y,z);
    leg.userData.separateCollider=true;
    const axle=r-drop;
    const small=parent!==hull;
    const gauge=small?.059:r*.22;
    rod(leg,rim,[0,0,0],[0,axle,0],gauge);
    const knee=axle*.63;
    // Sliding oleo, scissor links and fork on either side of the wheel.
    rod(leg,steel,[0,knee+.067,0],[0,knee,0],gauge*1.52);
    for(const s of [-1,1]){
      const lateral=s*gauge*.86;
      rod(leg,dark,[lateral,knee+.042,0],[lateral,knee-.116,.13],.022);
      rod(leg,dark,[lateral,knee-.116,.13],[lateral,axle+.062,0],.022);
      if(!track){
        rod(leg,coat,[0,axle+r*1.36,0],[s*r*.36,axle+r*.76,.033],gauge*.53);
        rod(leg,coat,[s*r*.36,axle+r*.76,.033],[s*r*.36,axle,0],gauge*.55);
      }
    }
    if(small){
      box(leg,coat,0,-.416,-.062,.172,.828,.104);
      rod(leg,coat,[0,-.093,.568],[0,-.91,.068],.037);
    }else if(!track){
      box(leg,graphite,0,-.308,-.114,.258,.174,.107);
      for(const s of [-1,1])sphere(leg,pale,s*.063,-.316,-.173,.055,.055,.026);
    }
    rod(leg,steel,[0,0,.34],[0,axle+.084,0],r*.105);
    rod(leg,pale,[0,0,0],[0,axle*.57,0],gauge*1.31);
    for(const dx of track?[-track,track]:[0]){
      const tire=mesh(leg,new T.TorusGeometry(r*.705,r*.295,10,26),rubber,dx,axle,0);
      tire.rotateY(Math.PI/2);
      mesh(leg,new T.CylinderGeometry(r*.496,r*.496,r*.5,20),rim,dx,axle,0).rotateZ(Math.PI/2);
      mesh(leg,new T.CylinderGeometry(r*.25,r*.25,r*.548,16),steel,dx,axle,0).rotateZ(Math.PI/2);
    }
    plane.legs.push({leg,sign,y,stow:small?.086:track?.389:.325});
  }
  gear(hull,'Nose gear',0,-.388,-4.18,1.162,.298,0,1);
  gear(hull,'Main gear',0,-.676,1.08,.874,.367,.175,-1);
  for(const {wing,s} of plane.wings)gear(wing,'Outrigger',3.29*s,-.414,.97,1.774,.203,0,-1);
  // Project only the two hot pipes. The post pass rejects foreground
  // depth, so the near wing stays crisp when seen across the exhaust.
  const heat={left:new T.Vector4(),right:new T.Vector4(),params:new T.Vector4()};
  const a=new T.Vector3(),b=new T.Vector3();
  plane.projectHeat=(camera,p)=>{
    if((p.enginePower??p.throttle)<.13)return null;
    let nearest=Infinity;
    for(const {mouth,s,rear} of plane.ducts){
      if(!rear)continue;
      mouth.updateWorldMatrix(true,false);
      a.setFromMatrixPosition(mouth.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if(a.z>-.7||a.z< -95)return null;
      nearest=Math.min(nearest,-a.z);
      b.set(0,0,2.4+3.6*p.throttle).applyMatrix4(mouth.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if(b.z>-.5)return null;
      a.applyMatrix4(camera.projectionMatrix);
      b.applyMatrix4(camera.projectionMatrix);
      (s<0?heat.left:heat.right).set(.5+a.x*.5,.5+a.y*.5,(b.x-a.x)*.5,(b.y-a.y)*.5);
    }
    heat.params.set(.34*camera.projectionMatrix.elements[5]/nearest,p.throttle**2*(p.powerFactor??1),p.time,nearest-.04);
    return heat;
  };
  finish();
  updatePlaneVisual(plane,{},{gearTransit:1,nozzle:90});
  return plane;
}

export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const jet=plane.sides[0];
  jet.spool=p.crashed?0:(.13+.87*(p.throttle||0)+.14*(p.overdrive||0))*Math.sqrt(p.engineHealth??1);
  jet.surge=p.surge||0;
  jet.phase+=dt*(22+32*jet.spool);
  plane.beacon.color.setHex(!p.crashed&&p.time%1.2<.102?0xff3432:0x721916);
  plane.hot.emissiveIntensity=jet.spool**4*(1.68+.13*Math.cos(jet.phase));
  for(const {pivot} of plane.ducts)pivot.rotation.x=(p.nozzle||0)*Math.PI/180;
  const suction=jet.spool*(1-T.MathUtils.smoothstep(p.airspeed||0,23,88));
  for(const {door,s,top} of plane.inletDoors){
    door.rotation.y=-s*(.035+.31*suction+.145*top*(1-jet.spool));
  }
  const down=p.gearTransit||0;
  for(const {leg,sign,y,stow} of plane.legs){
    leg.rotation.x=sign*(1-down)*1.57;
    leg.visible=down>.012;
    leg.position.y=y+stow*(1-T.MathUtils.smoothstep(down,0,.32));
  }
  for(const {s,wing,aileron,flap,tail,elevator} of plane.wings){
    wing.rotation.z=s*(input.wingFlexSm||0)*.021;
    aileron.quaternion.setFromAxisAngle(aileron.hingeAxis,-s*.39*(input.rollSm||0));
    flap.quaternion.setFromAxisAngle(flap.hingeAxis,.72*(p.flapTransit||0));
    tail.rotation.x=-.27*(input.pitchSm||0);
    elevator.rotation.x=0;
  }
  plane.rudder.quaternion.setFromAxisAngle(plane.rudder.hingeAxis,(input.yawSm||0)*.42);
}

export async function preview(canvas){
  const plane=await loadPlane();
  if(!canvas.isConnected)return;
  updatePlaneVisual(plane,{},{gearTransit:0,nozzle:39});
  const scene=new T.Scene(),eye=new T.OrthographicCamera(-7.8,7.8,4.41,-4.41,.1,30);
  eye.position.set(-14,6,-10);eye.lookAt(0,.31,0);
  const key=new T.DirectionalLight(0xfff2dc,3.4);
  key.position.set(-5,7,-4);
  const rim=new T.DirectionalLight(0xcde6ff,2.1);
  rim.position.set(1,2,3);
  scene.add(plane.group,new T.HemisphereLight(0xe4f6ff,0xa9aac0,2.04),key,rim);
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setSize(canvas.width,canvas.height);
  renderer.render(scene,eye);
  canvas.getContext('2d').drawImage(renderer.domElement,0,0);
  renderer.dispose();
  renderer.forceContextLoss();
}
