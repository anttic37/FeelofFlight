import * as T from 'three';
import {assembly,rings,tyreGeometry,paint,heatMap,skin,decal,updateSkin} from './aircraft-art.js';
import {openDeck} from './cockpit.js';

// U-2S, metres. Forward is -Z. Both the pilot and canopy leave through
// the same open deck used by the single-seat cockpit.
export async function loadPlane(){
  const group=new T.Group();
  group.name='U-2S Dragon Lady';
  const main=[.16,-1.47,-1.1];
  const plane={group,manifest:{revision:group.name},flexMeshes:[],collisionParts:[],breakawayParts:[],
    exhaustPorts:[],sides:[],wings:[],legs:[],groundContact:{main,mainPort:[-.16,-1.47,-1.1],
      mainStarboard:main,mainHalfTrack:.16,tail:[0,-1.47,5.75],bellyHeight:.86}};
  const {part,bind,mesh,box,loft,tube,foil,rod,sphere,hingedFoil,finish}=assembly(plane);
  const surface=skin();
  plane.sheetLoad=surface.userData.load;
  const black=paint(0x222934,.24,.53,surface),edge=paint(0x313947,.33,.46,surface);
  const boot=paint(0x141923,.16,.68),seam=paint(0x090d12,.04,.74),frame=paint(0x414856,.56,.47);
  const steel=paint(0x959b9e,.78,.28),glass=paint(0x213445,.56,.115);
  const stencil=decal(g=>{
    g.fillStyle='#95999a';g.font='bold 188px Arial';g.fillText('BB',256,166);
    g.font='bold 78px monospace';g.fillText('80  1075',256,267);
    g.fillRect(76,306,360,7);
    g.font='bold 39px monospace';g.fillText('DRAGON LADY',256,375);
  });
  const hull=bind(part(group,'Fuselage'),65,2.4,null,null,{retainCore:true,density:19,hitPoints:112});
  const body=loft(hull,black,[[-9.6,.01,.01,-.14],[-9.47,.31,.21,-.13],[-9.1,.51,.39,-.1],
    [-8.35,.648,.55,-.075],[-7.35,.685,.654,-.042],[-6.3,.695,.74],[-5.66,.714,.84],
    [-4.06,.754,.888],[-3.4,.785,.905],[-1.4,.86,.91],[1,.842,.85],[3.3,.78,.753],
    [5.1,.695,.656],[7.3,.571,.554,.061],[8.93,.487,.483,.09]],36);
  openDeck(body,36,-6.3,-4.06,5);
  // The aft frame belongs to the fuselage. Even after the F118 leaves,
  // the exposed duct has a rolled lip, ribbed liner and recessed firewall.
  loft(hull,frame,[[8.93,.487,.483,.09],[8.93,.431,.427,.09],[8.69,.418,.414,.09]],36);
  tube(hull,seam,.423,8.68,.04,.09);
  tube(hull,boot,.171,8.705,.034,.09);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    box(hull,frame,.283*Math.cos(a),.09+.283*Math.sin(a),8.712,.253,.022,.035).rotation.z=a+.18;
    mesh(hull,new T.IcosahedronGeometry(.012,0),steel,.46*Math.cos(a),.09+.456*Math.sin(a),8.93);
  }
  loft(hull,boot,[[-9.605,.004,.004,-.14],[-9.47,.315,.215,-.13],[-9.1,.515,.395,-.1],
    [-8.35,.652,.556,-.075],[-7.57,.685,.639,-.05]]);
  loft(hull,edge,[[-4.09,.49,.59,.78],[-3.44,.508,.563,.795],[-2.2,.414,.42,.811],
    [-.94,.317,.3,.81],[1.9,.215,.146,.792],[4.27,.01,.01,.69]]);
  loft(hull,boot,[[-2.65,.01,.01,-.71],[-2.02,.459,.235,-.725],[.52,.484,.243,-.676],[1.46,.01,.01,-.68]]);
  for(const z of [.55,2.2,4.2])box(hull,frame,0,z>4?.787:.975,z,.046,.286,.275).rotation.x=.45;
  const canopy=bind(part(group,'Canopy'),24,1.3,null,null,{density:9});
  glass.transparent=true;glass.opacity=.53;glass.depthWrite=false;
  // The glass, gasket and shoulder share one set of stations. The collar
  // tucks inside the nose at both ends and stays behind on ejection.
  const stations=[[-6.56,.028,.012,.681],[-6.3,.35,.231,.761],
    [-6.09,.486,.397,.818],[-5.79,.556,.539,.887],[-5.64,.565,.618,.908],
    [-5.13,.582,.673,.913],[-4.51,.574,.651,.908],[-4.29,.552,.616,.884],[-4.04,.499,.55,.824]];
  const collar=mesh(hull,rings(stations,16,([z,w,h,y],a)=>{
    // Four samples from the widest cross section up to the centreline.
    const step=Math.round(a*8/Math.PI),side=Math.cos(a)<0?-1:1;
    const j=Math.min(step,8-step);
    const shoulder=.315+.52*w;
    const [x,b]=step>8
      ? [shoulder*Math.abs(Math.cos(a)),.52+.42*Math.sin(a)]
      : [[shoulder,.52],[w*.81+.112,y-.094],[w,y],[w*.66,y+.006],[0,y+.016]][j];
    return [side*x,b,z];
  }),black);
  openDeck(collar,16,-5.79,-4.29,2);
  for(const s of [-1,1])for(let i=1;i<stations.length;i++){
    const [a,u,,b]=stations[i-1],[z,w,,y]=stations[i];
    rod(hull,frame,[s*u,b,a],[s*w,y,z],.022);
  }
  const hood=loft(canopy,glass,stations);
  openDeck(hood,28,-7,-3,7,true);
  for(const [z,y,w,h] of [[-5.64,.908,.57,.625],[-4.065,.83,.512,.56]]){
    const bow=loft(canopy,frame,[[z-.033,w,h,y],[z+.033,w,h,y]]);
    openDeck(bow,28,-7,-3,7,true);
  }
  const engine=bind(part(group,'F118 exhaust',0,.09,8.85),42,1.3,'propeller',1,{density:28});
  const nozzle=paint(0x302927,.38,.53);nozzle.emissiveMap=heatMap();
  loft(engine,frame,[[0,.503,.5],[.36,.476,.47],[.42,.454,.45],[.42,.413,.413],[.08,.403,.4]]);
  // A hot inner liner catches light at oblique angles. Keep the exterior cool.
  const liner=paint(0x28232a,.42,.48);
  liner.emissive.set(0xff4915);
  loft(engine,liner,[[.414,.409,.409],[.084,.398,.398]]);
  tube(engine,nozzle,.409,.081,.017);
  sphere(engine,boot,0,0,.108,.192,.192,.205);
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    box(engine,boot,.472*Math.sin(a),.472*Math.cos(a),.277,.018,.02,.22).rotation.z=-a;
  }
  plane.sides.push({engine,nozzle,liner,nozzleZ:.46,s:0,spool:0,heat:0,phase:0,surge:0});

  // Vertical surfaces built in the same airfoil coordinates as the main wings.
  const fin=bind(part(group,'Vertical stabilizer',0,.22,6),24,2.1,'fin',1);
  fin.rotation.z=Math.PI/2;
  foil(fin,black,1,[[.355,0,-1.71,2.82,.169],[.68,0,-.52,2.89,.146],[2.92,0,1.53,3.15,.082],
    [3.15,0,1.81,3.18,.069],[3.18,0,2.01,3.18,.064]]);
  const rudder=plane.rudder=bind(part(fin,'Rudder',.33,0,2.825),12,1.46,'rudder',0);
  hingedFoil(rudder,edge,1,[[0,0,0,.758,.095],[2.67,0,.312,.74,.065],[2.84,0,.332,.682,.041]]);
  box(fin,boot,3.178,0,2.57,.054,.151,1.22);

  for(const s of [-1,1]){
    const side=s<0?'Port':'Starboard';
    const mark=mesh(fin,new T.PlaneGeometry(1.02,1.04),stencil,2.16,-s*.119,2.32);
    mark.quaternion.copy(fin.quaternion).invert().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),s*Math.PI/2));
    const scoop=part(hull,side+' intake',s*.777,.023,-3.89);
    loft(scoop,edge,[[0,.374,.582],[.09,.414,.622],[.68,.434,.65],
      [2.4,.281,.477],[3.45,.117,.274],[4,.01,.04]]);
    loft(scoop,frame,[[.28,.307,.519],[-.008,.33,.533],[-.02,.35,.55],[0,.375,.584],[.071,.404,.61]]);
    sphere(scoop,seam,0,0,.156,.329,.538,.097);
    const wing=bind(part(group,side+' wing',0,.029,0),16,2.64,'wing'+side,1,{density:9});
    // Fixed leading portion and separate hinged trailing surfaces.
    foil(wing,black,s,[[.52,0,-2.16,1.31,.246],[3.2,.04,-1.85,1.37,.208],
      [8.52,.095,-1.115,1.485,.14],[12,.149,-.58,1.557,.104],
      [15.72,.237,.18,1.628,.063],[15.94,.245,.35,1.66,.051],[15.98,.253,.54,1.63,.028]]);
    const flap=bind(part(wing,side+' flap',s*.87,.012,1.303),12,2.33,'flap'+side,0);
    hingedFoil(flap,edge,s,[[0,0,0,.84,.087],[7.6,.084,.173,.837,.056]]);
    const aileron=bind(part(wing,side+' aileron',s*8.53,.095,1.478),9,2.16,'aileron'+side,0);
    hingedFoil(aileron,edge,s,[[0,0,0,.655,.053],[7.18,.14,.145,.49,.033]]);
    for(const x of [2.3,5.2,7.77,9.7,12.1,14.4])
      box(wing,frame,s*x,.015*x-.087,1.31+.021*x,.059,.069,.28);
    const pod=bind(part(wing,side+' superpod',s*6.86,.037,.02),18,1.58,null,0);
    loft(pod,black,[[-3.22,.005,.005],[-3.15,.169,.158],[-2.91,.307,.298],
      [-2.32,.42,.402],[-.79,.432,.421],[.81,.412,.398],[1.92,.291,.271],[2.83,.012,.014]]);
    loft(pod,boot,[[-3.23,.004,.004],[-3.155,.172,.161],[-2.91,.312,.301],[-2.38,.422,.405]]);
    // Recessed belly sensor blister and dark optical window on each pod.
    loft(pod,edge,[[-2.35,.005,.01,-.36],[-2.11,.197,.09,-.367],
      [-1.61,.224,.117,-.37],[-1.28,.176,.09,-.37],[-.91,.013,.012,-.38]],16);
    sphere(pod,seam,0,-.469,-1.76,.152,.036,.196);
    sphere(pod,frame,0,-.493,-1.76,.104,.018,.129);
    for(const z of [-2.316,-.81])loft(pod,frame,[[z-.017,.432,.423],[z+.017,.432,.423]],28);
    loft(pod,frame,[[-.72,.004,.01,.41],[-.57,.026,.076,.419],[-.36,.018,.027,.41]],12);
    const tip=part(wing,side+' tip',s*15.935,.245,1.21);
    plane[s<0?'tipL':'tipR']=tip;
    sphere(tip,boot,0,0,0,.066,.094,.796);
    sphere(tip,new T.MeshBasicMaterial({color:s<0?0xff4433:0x42ff9b}),0,.015,-.746,.061,.059,.091);
    const tail=bind(part(group,side+' tailplane',0,.084,6.58),17,1.9,'stabilizer'+side,1);
    foil(tail,black,s,[[.25,0,-.33,1.44,.122],[3.69,.06,.65,1.714,.054],[3.79,.066,.78,1.73,.019]]);
    const elevator=bind(part(tail,side+' elevator',s*.45,0,1.429),11,1.5,'elevator'+side,0);
    hingedFoil(elevator,edge,s,[[0,0,0,.655,.06],[3.21,.06,.269,.667,.027]]);
    const pogo=part(wing,side+' launch outrigger',s*10.4,.116,.01);
    rod(pogo,steel,[0,0,0],[0,-1.487,0],.035);
    rod(pogo,frame,[0,-.25,.25],[0,-1.21,0],.021);
    mesh(pogo,new T.CylinderGeometry(.128,.128,.09,16),seam,0,-1.487,0).rotateZ(Math.PI/2);
    plane.wings.push({s,wing,flap,aileron,elevator,pogo});
  }
  for(const [z,r,track] of [[-1.1,.37,.16],[5.75,.208,.098]]){
    const leg=part(hull,z<0?'Main undercarriage':'Tail gear',0,-.49,z);
    const axle=r-.98;
    rod(leg,steel,[0,0,0],[0,axle,0],.068);
    rod(leg,frame,[0,0,.381],[0,axle+.11,0],.04);
    for(const s of [-1,1]){
      mesh(leg,tyreGeometry(r,track*1.35),boot,s*track,axle,0).rotateZ(Math.PI/2);
      mesh(leg,new T.CylinderGeometry(r*.56,r*.56,track*1.23,18),steel,s*track,axle,0).rotateZ(Math.PI/2);
      mesh(leg,new T.CylinderGeometry(r*.33,r*.33,track*1.26,16),frame,s*track,axle,0).rotateZ(Math.PI/2);
      mesh(leg,new T.CylinderGeometry(r*.15,r*.15,track*1.39,12),steel,s*track,axle,0).rotateZ(Math.PI/2);
    }
    plane.legs.push(leg);
  }
  finish();
  updatePlaneVisual(plane,{},{gearTransit:1,grounded:true});
  return plane;
}

export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const jet=plane.sides[0],active=!p.crashed&&jet.engine.parent===plane.group;
  const power=active?(.11+.76*(p.throttle||0)+.13*(p.overdrive||0))*Math.sqrt(p.engineHealth??1):0;
  jet.spool=dt?T.MathUtils.damp(jet.spool,power,1.45,dt):power;
  jet.surge=Math.abs(power-jet.spool);
  jet.phase+=dt*(22+jet.spool*12);
  const pulse=1+.054*Math.sin(jet.phase)+.035*Math.sin(1.71*jet.phase);
  const target=jet.spool*jet.spool*(1.28+.58*jet.surge);
  jet.heat=active?(dt?T.MathUtils.damp(jet.heat,target,5,dt):target):0;
  jet.nozzle.emissive.setRGB(1,.58+.42*jet.spool,.35+.65*jet.spool);
  jet.nozzle.emissiveIntensity=jet.heat*(5+4*jet.spool)*pulse;
  jet.liner.emissiveIntensity=jet.heat*.57*pulse;
  const down=p.gearTransit||0;
  for(const leg of plane.legs){
    leg.rotation.x=(1-down)*1.57;
    leg.visible=down>.012;
    leg.scale.setScalar(leg.visible?1:.001);
  }
  if(!dt)plane.launch=!!p.grounded;
  else if(!p.grounded)plane.launch=false;
  for(const {s,wing,flap,aileron,elevator,pogo} of plane.wings){
    const flex=(input.wingFlexSm||0)*.052+.003*plane.sheetLoad.y;
    wing.rotation.z=s*(p.grounded?0:.023+flex);
    flap.quaternion.setFromAxisAngle(flap.hingeAxis,.61*(p.flapTransit||0));
    aileron.quaternion.setFromAxisAngle(aileron.hingeAxis,-s*.32*(input.rollSm||0));
    elevator.quaternion.setFromAxisAngle(elevator.hingeAxis,-.36*(input.pitchSm||0));
    pogo.visible=plane.launch;
    pogo.scale.setScalar(plane.launch?1:.001);
  }
  plane.rudder.quaternion.setFromAxisAngle(plane.rudder.hingeAxis,(input.yawSm||0)*.41);
}
