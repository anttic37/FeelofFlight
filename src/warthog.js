import * as T from 'three';
import { paintBands, nosePaint, assembly, compressorGeometry, tyreGeometry, paint, heatMap, skin, insignia, decal, updateSkin } from './aircraft-art.js';
import {openDeck,fitSill} from './cockpit.js';

export async function loadPlane(){
  const root=new T.Group();root.name='Warthog';
  // Wheel contact and rendered tyres share the same ground plane (metres).
  const wheelY=-1.85, pivotY=-.69, tailOffset=-.62;
  const plane={group:root,flexMeshes:[],manifest:{revision:'A-10 Warthog'},breakawayParts:[],
    collisionParts:[],exhaustPorts:[],sides:[],gear:[],groundContact:{
      tricycle:true,main:[2.64,wheelY,1.02],tail:[0,wheelY,-5.05],
      mainPort:[-2.64,wheelY,1.02],mainStarboard:[2.64,wheelY,1.02],
      mainHalfTrack:2.64,bellyHeight:1.04}};
  const map=skin(),heat=heatMap();
  plane.sheetLoad=map.userData.load;
  const grey=paint(0xb1bec6,.43,.37,map),light=paint(0xd0d8da,.38,.42,map),
    slate=paint(0x738498,.43,.4,map),trim=paint(0x394959),ink=paint(0x151d27),
    glass=paint(0x22445b,.61,.12),alloy=paint(0xaeb6bb,.75,.31),
    yellow=paint(0xffbb39),rubber=paint(0x171b22,0,.89);
  const badge=insignia();
  const stencil=decal(g=>{
    g.fillStyle='#192837';g.font='bold 216px Arial';g.fillText('FF',256,140);
    g.font='bold 92px monospace';g.fillText('AF 010',256,296);
    g.fillRect(90,365,332,9);
    g.font='bold 39px monospace';g.fillText('HIGHWATER',256,416);
  });
  const graphite=paint(0x47535d,.59,.42),faded=paint(0x80939e,.36,.57,map);
  const red=paint(0xbd3825),white=paint(0xebeada);
  const {part,bind,mesh,box,loft,tube,foil,rod,sphere,hingedFoil,wingMark,finish}=assembly(plane);
  const hull=bind(part(root,'Fuselage shell'),89,2.7,null,null,{retainCore:true,density:24,hitPoints:154});
  const shell=loft(hull,grey,[[-8.23,.001,.001,-.24],[-8.09,.34,.33,-.21],[-7.75,.57,.53,-.16],
    [-7.12,.72,.69,-.12],[-6.3,.77,.78,-.06],[-5.25,.78,.85],[-4,.81,.94,.06],
    [-2.7,.84,1,.1],[-1.2,.87,1.02,.08],[1.3,.87,.96,.08],[2.5,.79,.9,.13],
    [4.6,.59,.65,.25],[6.4+tailOffset,.46,.51,.34],[7.56+tailOffset,.31,.38,.42],[7.92+tailOffset,.001,.001,.42]],28,true);
  const spine=loft(hull,slate,[[-7.68,.24,.08,.32],[-6.8,.52,.15,.46],[-5.84,.61,.24,.58],
    [-4,.644,.44,.64],
    [-3.1,.66,.54,.67],[-1.35,.49,.33,.84],[1.45,.31,.12,.92],[2.3,.001,.001,.99]],28,true);
  openDeck(shell,28,-6.3,-4,3);
  openDeck(spine,28,-5.84,-4,5);
  openDeck(spine,28,-5.84,-4,7,true);
  loft(hull,light,[[-5.85,.01,.01,-.63],[-5.17,.54,.23,-.68],[-2,.66,.23,-.75],
    [1.32,.68,.26,-.77],[3.5,.001,.001,-.55]]);
  // Stylised rotary nose detail. Kept in the hull batch hierarchy for breakup.
  const rotor=part(hull,'Rotary nose',0,-.21,-8.2);
  tube(hull,trim,.315,-8.13,.37,-.21);
  tube(hull,alloy,.29,-8.32,.055,-.21);
  tube(rotor,ink,.235,-.14,.28);
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    for(const [m,r,z,d] of [[alloy,.065,-.41,.4],[ink,.047,-.612,.012]]){
      const detail=tube(rotor,m,r,z,d,Math.sin(a)*.154);
      detail.position.x=Math.cos(a)*.154;
    }
  }
  tube(rotor,trim,.234,-.498,.061);
  plane.rotor=rotor;
  const cockpit=bind(part(root,'Canopy'),46,1.8,null,null,{density:17,hitPoints:76});
  glass.transparent=true;glass.opacity=.36;
  const rimStations=[[-6.52,.012,.55,.44,.28],[-6.17,.404,.711,.556,.41],
    [-6.05,.48,.812,.585,.44],[-5.54,.59,.953,.644,.44],
    [-4.94,.61,.983,.665,.46],[-4.34,.59,.986,.671,.49],
    [-3.73,.54,.986,.624,.54],[-3.31,.45,.992,.535,.61],[-3,.038,.97,.45,.68]];
  fitSill(hull,slate,trim,{mesh,rod,bodyV:z=>(z+8.23)/16.15},rimStations,-5.54,-3.73);
  const heights=[.01,.248,.29,.477,.548,.552,.424,.228,.012];
  const hood=loft(cockpit,glass,rimStations.map(([z,w,y],i)=>[z,w,heights[i],y]));
  openDeck(hood,28,-7,-2,7,true);
  for(const [z,y,w,h] of [[-5.54,.953,.604,.493],[-3.73,.986,.556,.44]]){
    const bow=loft(cockpit,trim,[[z-.035,w,h,y],[z+.035,w,h,y]]);
    openDeck(bow,28,-7,-3,7,true);
    for(let i=0;i<14;i++){
      const p=a=>[w*Math.cos(a),y+h*Math.sin(a),z];
      rod(cockpit,trim,p(i*Math.PI/14-.008),p((i+1)*Math.PI/14+.008),.025);
    }
  }
  box(hull,trim,0,1.16,-2.26,.072,.46,.24).rotation.x=.32;
  box(hull,alloy,0,.89,5.32,.05,.32,.26).rotation.x=.32;
  // Frames follow the canopy ridge and form the sill above the nose.
  for(const s of [-1,1]){
    // Tie the corners to the same glass stations as the windscreen bow.
    rod(cockpit,trim,[s*.314,.862,-6.17],[s*.336,1.025,-6.05],.024);
    rod(cockpit,trim,[s*.336,1.025,-6.05],[s*.417,1.301,-5.54],.024);
    rod(hull,yellow,[s*.687,.51,-5.76],[s*.776,.57,-4.05],.022);
    for(let i=0;i<8;i++)box(hull,graphite,s*.815,.14,-3.79+i*.087,.036,.236,.042).rotation.x=.29;
    box(hull,faded,s*.845,.13,-2.14,.037,.64,1.18);
    for(let i=0;i<3;i++)box(hull,trim,s*.868,.31-i*.145,-2.25,.014,.028,.56);
    box(hull,red,s*.84,-.12,-2.69,.035,.16,.11);
    for(let i=0;i<4;i++)box(hull,trim,s*.57,.32,4.44+i*.085,.054,.26,.039);
    rod(hull,alloy,[s*.55,.72,3.8],[s*.315,.778,6.45+tailOffset],.027);
  }
  loft(hull,faded,[[1.83,.3,.22,.955],[2.28,.39,.27,.937],[3.5,.32,.187,.865],[5.75,.11,.08,.75]]);
  box(hull,trim,0,1.35,2.38,.067,.56,.27).rotation.x=.36;
  sphere(hull,red,0,1.232,2.08,.09,.08,.09);
  sphere(hull,light,0,.79,6.49+tailOffset,.195,.16,.35);
  sphere(hull,trim,0,.5,7.77+tailOffset,.221,.209,.262);
  sphere(hull,white,0,.51,7.98+tailOffset,.09,.08,.052);
  function leg(x,z,name){
    const leg=bind(part(root,name,x,pivotY,z),24,1.65,null,null,{density:46,deployedOnly:true});
    const r=x ? .417 : .325;
    mesh(leg,new T.CylinderGeometry(.076,.097,.79,12),alloy,0,-.36,0);
    box(leg,light,x<0?-.15:.15,-.25,0,.063,.62,.53);
    box(leg,trim,0,-.41,.18,.07,.69,.08).rotation.x=-.57;
    const axle=wheelY-pivotY+r;
    mesh(leg,tyreGeometry(r,.31),rubber,0,axle,0).rotateZ(Math.PI/2);
    mesh(leg,new T.CylinderGeometry(r*.55,r*.55,.327,18),alloy,0,axle,0).rotateZ(Math.PI/2);
    mesh(leg,new T.CylinderGeometry(r*.23,r*.23,.339,12),trim,0,axle,0).rotateZ(Math.PI/2);
    plane.gear.push(leg);
  }
  leg(0,-5.05,'Nose gear');
  for(const s of [-1,1]){
    const side=s<0?'Port':'Starboard',title=s<0?'Left ':'Right ';
    const wing=bind(part(root,title+'wing',0,-.29,0),17,2.68,'wing'+side,1);
    const wingSkin=foil(wing,grey,s,[[.22,0,-1.705,1.78,.35],[2.67,0,-1.56,1.75,.264],
      [5,.16,-1.21,1.71,.211],[8.22,.487,-.814,1.67,.132],[8.43,.507,-.769,1.65,.125],
      [8.51,.516,-.75,1.64,.123],[8.65,.53,-.72,1.63,.118],[8.74,.56,-.63,1.56,.061],[8.76,.56,-.6,1.52,0]],[.5,1.63,.305,.45]);
    paintBands(wingSkin,0,x=>Math.abs(x)<8.22||Math.abs(x)>8.51?grey:Math.abs(x)<8.43?slate:yellow);
    // Access panels, leading-edge breaks and flap actuators.
    for(const [x,y,z,depth] of [[3.28,.052,-1.469,3.16],[5.12,.172,-1.205,2.91],[7.02,.37,-.958,2.62]]){
      box(wing,graphite,s*x,y,z,.044,.061,.045);
      rod(wing,slate,[s*x,y-.087,z+.04],[s*x,y-.093,z+depth-.06],.025);
      const jack=loft(wing,graphite,[[1.31,.008,.01],[1.54,.068,.071],[1.82,.072,.062],[2.09,.025,.023]],12);
      jack.position.set(s*x,y-.107,0);
    }
    for(const d of [1.32,2.06,2.88,3.62]){
      box(wing,slate,s*d,.198,.72,.066,.081,1.44).rotation.x=.062;
    }
    if(s<0)wingMark(wingSkin,badge,-6.58,.13,2.04);
    const tip=part(wing,title+'tip',8.687*s,.56,.52);
    plane[s<0?'tipL':'tipR']=tip;
    mesh(tip,new T.SphereGeometry(.076,8,6),new T.MeshBasicMaterial({color:s<0?0xff4433:0x42ff9b}),0,0,-.77);
    const pod=part(wing,title+'wheel fairing',s*2.64,-.21,0);
    const fairing=loft(pod,light,[[-2.64,.01,.01],[-2.609,.143,.151],[-2.471,.304,.327],[-2.35,.336,.37],[-2.06,.39,.43],[-1.45,.435,.5],
      [.8,.427,.52],[1.48,.41,.42],[1.91,.307,.26],[2.37,.01,.01]],28,true);
    box(pod,trim,0,-.493,.84,.285,.059,.76);
    nosePaint(fairing,slate,-2.35);
    box(pod,graphite,s*.419,-.116,.61,.038,.212,.86);
    for(let i=0;i<5;i++)box(pod,ink,s*.442,-.128,.33+.138*i,.012,.14,.047);
    leg(s*2.64,1.02,title+'main gear');
    function hinge(parent,name,role,x,y,z,length,depth,rise){
      const o=bind(part(parent,title+name,s*x,y,z),21,3.8,role+side,0,{density:9});
      const sweep=role==='elevator'?0:role==='flap'?-.05:-.08;
      hingedFoil(o,light,s,[[0,0,0,depth,.081],[length,rise,sweep,depth-.08,.058],[length+.01,rise,sweep,depth-.08,0]]);
      return o;
    }
    const flap=hinge(wing,'flap','flap',.83,0,1.73,3.87,.74,.156);
    const aileron=hinge(wing,'aileron','aileron',4.76,.15,1.69,3.77,.67,.375);
    box(wing,trim,s*5.45,.248,1.69,1.14,.026,.057).rotation.z=s*.103;
    for(const x of [1.45,3.6,4.36,5.36,7.71])box(wing,slate,s*x,Math.max(0,(x-3)*.086)-.062,1.72,.079,.095,.34);
    const engine=bind(part(root,title+'turbine',s*1.93,1.18,0),32,1.82,'propeller',1,{density:27});
    // A tapered pylon with a root fillet blended into the rear fuselage.
    const mount=foil(engine,slate,-s,[[.47,-.32,1.62,4.22,.19],
      [.81,-.43,1.73,4.37,.32],[1.22,-.58,1.97,4.56,.34],[1.68,-.78,2.1,4.68,.46]]);
    mount.name='Nacelle saddle';
    loft(engine,grey,[[1.04,.94,.94],[1.24,1.018,1.018],[1.98,1.06,1.06],[3.7,1,1],
      [4.36,.92,.92],[4.62,.834,.834]],36,true);
    loft(engine,alloy,[[1.4,.856,.856],[1.04,.854,.854],[.986,.907,.907],[1.046,.964,.964],[1.2,1.016,1.016]],36);
    tube(engine,ink,.88,1.45,.097);
    const fan=part(engine,title+'fan',0,0,1.357);
    mesh(fan,compressorGeometry(24,.216,.851),trim);
    loft(engine,alloy,[[1.075,0,0],[1.088,.071,.071],[1.136,.135,.135],
      [1.24,.19,.19],[1.344,.224,.224],[1.42,.235,.235]],24);
    loft(engine,trim,[[4.39,.89,.89],[4.7,.852,.852],[4.96,.79,.79],[4.96,.697,.697],[4.6,.68,.68]],36);
    const core=ink.clone();
    core.emissiveMap=heat;
    core.emissive.setHex(0xffffff);
    core.emissiveIntensity=0;
    tube(engine,core,.712,4.66,.048);
    loft(engine,trim,[[4.658,.351,.351],[4.87,.282,.282],[5.04,.148,.148],[5.13,.004,.004]]);
    loft(engine,alloy,[[4.812,.31,.31],[4.841,.304,.304]]);
    for(let i=0;i<24;i++){
      const a=i*Math.PI/12;
      box(engine,ink,.741*Math.cos(a),.741*Math.sin(a),4.862,.087,.013,.21).rotation.z=a;
    }
    loft(engine,slate,[[3.64,1.013,1.013],[3.77,1.002,1.002]]);
    for(let i=0;i<5;i++)box(engine,trim,s*1.056,.08,1.88+.09*i,.023,.24,.031);
    for(const [z,r] of [[1.34,1.036],[2.1,1.06],[3.51,1.013],[4.32,.938]]){
      mesh(engine,new T.TorusGeometry(r,.018,5,40),graphite,0,0,z);
    }
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      box(engine,graphite,1.019*Math.cos(a),1.019*Math.sin(a),3.12,.031,.067,.17).rotation.z=a;
    }
    box(engine,faded,s*1.03,-.078,2.73,.062,.64,.99);
    for(let i=0;i<4;i++)box(engine,ink,s*1.067,-.232+i*.105,2.695,.012,.046,.64);
    loft(engine,red,[[1.221,1.022,1.022],[1.257,1.026,1.026]],36);
    for(const z of [4.57,4.84])mesh(engine,new T.TorusGeometry(z<4.7 ? .875:.83,.023,6,36),alloy,0,0,z);
    const stab=bind(part(root,title+'stabilizer',0,.47,tailOffset),20,2,'stabilizer'+side,1);
    foil(stab,grey,s,[[.14,0,5.23,7.15,.161],[3.37,0,5.65,7.15,.118],[3.42,0,5.71,7.1,0]],[.22,1.07,.15,.23]);
    const elevator=hinge(stab,'elevator','elevator',.43,0,7.12,2.73,.64,0);
    const fin=bind(part(root,title+'fin',s*3.23,.47,tailOffset),19,2,'fin',1);
    const shape=new T.Shape();
    shape.moveTo(5.37,-.67);shape.lineTo(5.27,-.28);shape.lineTo(5.52,1.13);
    shape.lineTo(6.39,2.06);shape.lineTo(7.52,2.06);shape.lineTo(7.43,-.65);shape.closePath();
    mesh(fin,new T.ExtrudeGeometry(shape,{depth:.115,bevelSegments:2,bevelSize:.038,bevelThickness:.045}),grey,.057,0,0).rotateY(-Math.PI/2);
    box(fin,trim,0,1.886,6.91,.222,.29,1.27);
    box(fin,yellow,0,1.77,6.85,.23,.093,1.38);
    for(const face of [-1,1]){
      mesh(fin,new T.PlaneGeometry(1.13,1.13),stencil,face*.107,1.01,6.65).rotateY(face*Math.PI/2);
    }
    const rudder=bind(part(fin,title+'rudder',0,0,7.426),19,2.9,'rudder',0);
    box(rudder,faded,0,.66,.156,.132,2.48,.43);
    for(const y of [-.32,.51,1.29,1.78])box(fin,graphite,0,y,7.425,.23,.106,.133);
    box(rudder,trim,0,.168,.376,.141,.49,.032);
    for(const y of [.44,1.54])rod(rudder,graphite,[0,y,.34],[0,y,.631],.012);
    sphere(fin,white,0,2.096,7.26,.092,.057,.12);
    box(stab,slate,s*3.1,.015,6.45,.117,.123,1.57);
    plane.sides.push({s,wing,flap,aileron,elevator,rudder,fan,engine,core,spool:0});
  }
  finish();
  // Prepare full-size debris templates before reset folds the wheels away.
  updatePlaneVisual(plane,{},{gearTransit:1});
  return plane;
}
export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const held=!!input.primary&&!p.crashed&&dt>0;
  const t=p.time||0;
  plane.kick=held&&!plane.firing ? 1 : dt&&!p.crashed ? (plane.kick||0)*Math.exp(-dt*12) : 0;
  plane.firing=held;
  plane.spin=dt&&!p.crashed ? T.MathUtils.damp(plane.spin||0,+held,held?16:6,dt) : 0;
  plane.rotor.rotation.z+=dt*plane.spin*19;
  plane.rotor.position.z=-8.2+.06*plane.kick;
  plane.buzz=0;
  for(const side of plane.sides){
    const motion=input.flightMotion!==0 ? 1:0;
    const shudder=motion*plane.spin*Math.sin(t*84+side.s*.46);
    side.wing.rotation.z=side.s*((input.wingFlexSm||0)*.023+.005*shudder+.009*plane.kick*motion);
    side.flap.quaternion.setFromAxisAngle(side.flap.hingeAxis,(p.flapTransit||0)*.63);
    side.aileron.quaternion.setFromAxisAngle(side.aileron.hingeAxis,-side.s*(input.rollSm||0)*.39);
    side.elevator.quaternion.setFromAxisAngle(side.elevator.hingeAxis,-(input.pitchSm||0)*.42);
    side.rudder.rotation.y=(input.yawSm||0)*.41;
    const failed=side.s===p.failedEngine;
    const active=!p.crashed && !failed && side.engine.parent===plane.group;
    const demand=active ? (.13+.72*(p.throttle||0)+.15*(p.overdrive||0))*Math.sqrt(p.engineHealth??1) : 0;
    const tau=(demand>side.spool ? .48 : .87)+side.s*.045;
    side.spool=dt>0?T.MathUtils.damp(side.spool,demand,1/tau,dt):demand;
    const n=side.spool;
    side.surge=active?Math.min(1,Math.abs(demand-n)*3):0;
    side.phase=dt?((side.phase||0)+dt*(38+49*n+side.s*2.7))%(2*Math.PI):0;
    side.fan.rotation.z+=dt*(1+n*25)*(1+.017*side.s);
    const beat=Math.sin(side.phase)*.64+.36*Math.sin(13*t+side.s);
    if(active)side.wing.rotation.z+=motion*side.s*(n*.0012*Math.sin(14*t+side.s)+.0045*plane.sheetLoad.y);
    side.heat=active?n*n*(.89+.11*beat+.34*side.surge):0;
    const heatTarget=side.heat*(2.5+3.9*n);
    side.thermal=dt?T.MathUtils.damp(side.thermal||0,heatTarget,active?5.5:2.6,dt):heatTarget;
    side.core.emissiveIntensity=failed&&!p.crashed?Math.min(1,p.engineFire)*(4+1.6*beat):side.thermal*(1+.085*beat+.24*side.surge);
    side.core.emissive.setRGB(1,.63+.37*n,.47+.53*n);
    if(side.engine.parent===plane.group){
      const tremor=active?motion*n*(.45+.55*n+.58*side.surge)*beat:0;
      side.engine.rotation.x=.004*tremor+.0027*shudder;
      side.engine.rotation.z=side.s*.006*tremor;
      plane.buzz+=.5*tremor;
    }
  }
  const down=p.gearTransit||0;
  for(const leg of plane.gear){
    if(!leg.parent)continue;
    leg.rotation.x=(1-down)*(leg.position.z<0?-1.57:1.57);
    leg.visible=down>.012 && (!leg.position.x || (leg.position.x<0 ? p.surfaces?.wingPort : p.surfaces?.wingStarboard)!==0);
    leg.scale.setScalar(leg.visible ? Math.min(1,down*4) : .001);
  }
}
