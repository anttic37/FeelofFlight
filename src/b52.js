import * as T from 'three';
import {assembly,paint,skin,decal,insignia,updateSkin} from './aircraft-art.js';
import {openDeck} from './cockpit.js';


function lettering(text,color='#e7e4d7'){
  return decal(g=>{
    g.fillStyle=color;
    g.font='bold 188px Arial';
    g.fillText(text,256,266,490);
  });
}

// Shared geometry for the launch aircraft and the independently flyable bomber.
export function buildCarrier(flyable=false){
  const group=new T.Group();
  group.name=flyable?'B-52 Stratofortress':'NB-52 launch aircraft';
  const plane={group,manifest:{revision:group.name},isB52:flyable,
    sides:[],wings:[],legs:[],doors:[],flexMeshes:[],collisionParts:[],breakawayParts:[],exhaustPorts:[],
    groundContact:{tricycle:true,main:[1.27,-4.32,6.6],mainPort:[-1.27,-4.32,6.6],
      mainStarboard:[1.27,-4.32,6.6],mainHalfTrack:1.27,tail:[0,-4.32,-8.6],bellyHeight:2.45}};
  const {part,bind,mesh,box,loft,foil,tube,rod,sphere,finish}=assembly(plane);
  const airframe=part(group,'Fuselage');
  if(flyable)bind(airframe,91,3,null,null,{retainCore:true,density:19,hitPoints:155});
  const skinAlloy=skin();
  plane.sheetLoad=skinAlloy.userData.load;
  const aluminium=paint(flyable?0x606e7b:0xbdc3c6,.49,.43,skinAlloy),grey=paint(flyable?0x475462:0x858d95,.45,.48,skinAlloy);
  const dark=paint(0x141920,.33,.41),orange=paint(0xed501f,.21,.4),yellow=paint(0xffbd25);
  const lip=paint(0xd0d5d9,.74,.29),soot=paint(0x4b4c52,.63,.39);
  const glass=paint(0x152a3a,.54,.11);
  const hull=loft(airframe,aluminium,[[-24,.04,.05],[-23,.927,1.14],[-21.45,1.53,1.62],[-19.26,1.74,2.05],
    [-15,1.82,2.25],[-8,1.82,2.25],[3,1.82,2.25],[11,1.62,1.99,.23],[18,.976,1.23,.86],[24,.061,.14,1.42]],36);
  loft(airframe,dark,[[-24.12,.03,.05],[-23.82,.464,.564],[-23,.94,1.16],[-22.4,1.25,1.37]]);
  const crown=loft(airframe,grey,[[-21.75,.12,.19,1.24],[-20.3,1.18,.54,1.54],[-19,1.45,.78,1.9],
    [-17.2,1.45,.72,2.01],[-16,1.29,.55,2],[-13,.05,.05,2]]);
  const windows=loft(airframe,glass,[[-20.98,.46,.226,1.78],[-19.63,1.346,.483,2.015],
    [-18.57,1.464,.43,2.084],[-17.63,1.48,.38,2.095]]);
  const roof=flyable?bind(part(group,'Canopy'),38,1.3,null,null):airframe;
  if(flyable){
    openDeck(hull,36,-21.5,-17,5);
    openDeck(crown,28,-21,-17,9);
    openDeck(windows,28,-22,-17,7,true);
    glass.transparent=true;glass.opacity=.61;glass.depthWrite=false;
    box(airframe,dark,0,1.25,-18.95,2.52,.11,3.8);
    box(airframe,grey,0,1.87,-17.65,2.63,1.28,.13);
  }
  loft(roof,aluminium,[[-19.77,.57,.07,2.455],[-19.21,1.13,.185,2.49],
    [-17.6,1.22,.171,2.55],[-16,.84,.13,2.414]]);
  rod(airframe,grey,[0,1.64,-21.5],[0,2.54,-19.6],.064);
  // Keel fairings and camera stations on the former bomber.
  if(!flyable)loft(airframe,grey,[[-14,.14,.08,-2.14],[-11,.8,.24,-2.14],[-6,.78,.26,-2.14],
    [1,.75,.22,-2.12],[6,.72,.24,-1.92],[9,.04,.034,-1.78]]);
  for(const z of [-12.5,-8.2,3.8,11])rod(airframe,dark,[0,2.16,z],[0,2.68,z+.26],.039);
  const fin=flyable?bind(part(group,'Vertical fin'),44,2.4,'fin',1):airframe;
  foil(fin,aluminium,1,[[1,0,10,20,.46],[4.4,0,13.07,21.13,.4],[9.9,0,18.3,22.17,.17]]).rotation.z=Math.PI/2;
  foil(fin,grey,1,[[2,0,20.05,21.15,.122],[9.82,0,22.03,22.88,.063]]).rotation.z=Math.PI/2;
  foil(fin,flyable?dark:orange,1,[[9.1,0,17.55,22.7,.222],[9.96,0,18.29,22.91,.199]]).rotation.z=Math.PI/2;
  const ink=flyable?'#e4e6df':'#232632';
  const star=insignia(),label=lettering('U.S. AIR FORCE',ink),tail=lettering(flyable?'0059':'0008',ink);
  const code=lettering('USAF',ink);
  const flags=flyable?lettering("LA",ink):decal(g=>{
    g.fillStyle='#ffbb16';g.fillRect(0,66,512,330);
    g.fillStyle='#27272b';g.font='bold italic 175px Arial';g.fillText('NASA',256,237,450);
  });
  const marks=flyable?null:decal(g=>{
    g.fillStyle='#252a31';
    for(let i=0;i<55;i++){
      const x=12+i%11*45,y=62+Math.floor(i/11)*94;
      g.fillRect(x,y,34,10);g.fillRect(x+14,y-15,9,40);g.fillRect(x,y-8,6,26);
    }
  });
  for(const s of [-1,1]){
    const name=s<0?'Port':'Starboard';
    const wing=flyable?bind(part(group,name+' wing'),53,3.75,'wing'+name,1):airframe;
    const tailplane=flyable?bind(part(group,name+' stabilizer',0,0,17),30,2.55,'stabilizer'+name,1):airframe;
    const side=(m,x,y,z,w,h)=>mesh(m===tail||m===flags?fin:airframe,new T.PlaneGeometry(w,h),m,s*x,y,z).rotateY(s*Math.PI/2);
    // Inboard Fowler flap interrupted on the right for the X-15 dorsal wedge.
    const rib=x=>[x,1.36-.04*x,-8.85+.75*x,2.42+.32*x,.79-.032*x];
    foil(wing,aluminium,s,[rib(1),rib(4.44),rib(5.84),rib(10),
      [18,.31,4.36,9.43,.322],[26,-.46,10.22,13.33,.16],[28.2,-.68,11.93,14.4,.124]]);
    const flap=x=>[x,1.34-.04*x,2.36+.32*x,4.06+.302*x,.163-.005*x];
    const highLift=flyable?bind(part(wing,name+' flap',0,1.34,2.36),19,2,'flap'+name,0):wing;
    // Rotate about the swept hinge line so the outer end stays on the wing.
    const hinge=new T.Vector3(1,-.04*s,.32*s).normalize();
    for(const [a,b] of [[1.75,4.44],[4.44,5.84],[5.84,9.96],[10,14],[14.04,17.74]]){
      if(!flyable&&s>0&&a===4.44)continue;
      const section=foil(highLift,grey,s,[flap(a),flap(b)]);
      if(flyable)section.position.set(0,-1.34,-2.36);
      rod(wing,soot,[s*a,flap(a)[1]-.12,flap(a)[2]-.1],[s*a,flap(a)[1]-.12,flap(a)[3]],.035);
    }
    foil(wing,flyable?grey:orange,s,[[26,-.46,10.19,13.36,.18],[28.22,-.68,11.91,14.42,.139]]);
    foil(tailplane,grey,s,[[.36,1.36,12,19,.35],[9.7,2.27,18.3,21,.109]]).position.z=flyable?-17:0;
    if(!flyable)foil(airframe,orange,s,[[8.56,2.16,17.51,20.8,.167],[9.71,2.273,18.28,21,.125]]);
    for(const z of [-19.68,-19.03,-18.34,-17.65]){
      const x=z<-19.2?1.26:1.438;
      rod(airframe,aluminium,[s*x,1.72,z-.15],[s*(x-.15),2.454,z],.05);
    }
    for(const z of [-16.95,-16.39,-12.1])sphere(airframe,glass,s*1.698,.85,z,.068,.216,.19);
    rod(airframe,lip,[s*1.32,-.35,-21.96],[s*1.39,-.35,-23.32],.028);
    side(star,1.83,.08,-9.6,3.35,3.35);
    side(label,1.835,.28,-15,5.52,2.51);
    if(marks)side(marks,1.819,-.518,-16.19,2.04,.91);
    side(tail,.39,6.42,18.62,2.79,2.25);
    side(flags,.299,8.29,19.65,2.55,1.73);
    mesh(wing,new T.PlaneGeometry(4.45,3.2),s<0?star:code,s*19.73,.491,7.56)
      .rotation.set(-Math.PI/2,0,-s*.54);
    if(flyable){
      const tip=plane[s<0?'tipL':'tipR']=part(wing,name+' tip',s*28.18,-.67,12.4);
      sphere(tip,new T.MeshBasicMaterial({color:s<0?0xff4433:0x63ff9c}),0,0,0,.088,.08,.23);
      const spoiler=bind(part(wing,name+' spoiler',s*13,.68,5.51),14,1.83,'aileron'+name,0);
      foil(spoiler,grey,s,[[0,0,0,.96,.04],[4.4,-.23,1.9,2.8,.032]]);
      plane.wings.push({s,wing,tailplane,highLift,hinge,spoiler});
      const door=part(airframe,name+' bay door',s*1.04,-2.16,-.7);
      box(door,grey,-s*.52,-.126,0,1.03,.15,9.3);
      plane.doors.push({door,s});
      for(const z of [-8.6,6.6])gear(s*1.27,-1.62,z,.61,true);
      gear(s*15.46,.22,6.12,.315,false,wing);
    }
    for(const x of [10.55,18.5]){
      const z=x*.72-10.4,y=1.5-x*.094,cy=y-2.37;
      const key=s*(x>15?2:1);
      const engine=flyable?bind(part(group,name+(x>15?' outer':' inner')+' engines',s*x,cy,z),31,1.96,null,1):airframe;
      const hot=flyable?paint(0x191819):dark;
      if(flyable){
        hot.emissive.set(0xff5114);
        plane.sides.push({engine,s:key,hot,spool:0,phase:x*s,surge:0,heat:0,nozzleZ:3.26});
      }
      const dx=flyable?0:s*x,dy=flyable?0:cy,dz0=flyable?0:z;
      // Swept pylons, paired J57 nacelles, inlet lips, guide vanes and tailpipes.
      const support=foil(engine,grey,1,[[0,0,-1.07,2.92,.183],[1.6,0,.7,4.6,.176],[2.66,0,2.16,5.33,.14]]);
      support.rotation.z=Math.PI/2;support.position.set(dx,dy,dz0);
      box(engine,soot,dx,dy,dz0+.46,.41,.72,3.94);
      for(const d of [-1,1]){
        const at=dx+d*.805;
        const pod=(m,rows)=>loft(engine,m,rows,22).position.set(at,dy,dz0);
        pod(aluminium,[[-2,.694,.69],[-1.82,.762,.76],[-.44,.817,.826],[1.63,.774,.76],[2.34,.66,.65],[2.82,.576,.559]]);
        pod(lip,[[-1.72,.594,.596],[-2.033,.605,.617],[-2.067,.66,.67],[-1.94,.732,.737],[-1.75,.766,.769]]);
        pod(soot,[[2.56,.635,.613],[2.86,.573,.57],[3.23,.483,.477],[3.23,.451,.445],[2.66,.416,.412]]);
        pod(dark,[[-1.3,.807,.804],[-1.244,.81,.805],[ -1.244,.79,.78]]);
        for(const [dz,r] of [[-1.742,.61],[2.754,.452]])tube(engine,dz>0?hot:dark,r,dz0+dz,.032,dy).position.x=at;
        for(let i=0;i<16;i++){
          const a=Math.PI*i/8;
          box(engine,soot,at+.39*Math.cos(a),dy+.39*Math.sin(a),dz0-1.785,.416,.038,.051).rotation.z=a+.23;
        }
        sphere(engine,lip,at,dy,dz0-1.83,.185,.185,.226);
        sphere(engine,soot,at,dy,dz0+2.852,.188,.188,.296);
        rod(engine,grey,[at,dy-.813,dz0-.38],[at,dy-.73,dz0+1.61],.07);
      }
    }
  }
  function gear(x,y,z,r,dual,parent=airframe){
    const leg=part(parent,'Landing gear',x,y,z);
    plane.legs.push(leg);
    const low=-4.32+r-y;
    rod(leg,grey,[0,0,0],[0,low*.76,0],dual?.159:.09);
    rod(leg,lip,[0,low*.68,0],[0,low,0],dual?.116:.065);
    rod(leg,grey,[0,low*.81,0],[0,0,1.44],.069);
    for(const at of dual?[-.236,.236]:[0]){
      for(const [radius,width,m] of [[r,.64*r,dark],[.52*r,.68*r,lip],[.26*r,.7*r,soot]])
        mesh(leg,new T.CylinderGeometry(radius,radius,width,22),m,at,low,0).rotation.z=Math.PI/2;
    }
  }
  if(flyable){
    box(airframe,dark,0,-2.23,-.7,1.95,.072,9.18);
  }else{
    const rack=foil(airframe,yellow,1,[[0,0,-2.26,1.63,.396],[1.01,0,-2.72,1.96,.513],[2.36,0,-3.39,2.23,.622]]);
    rack.position.set(5.14,-1.03,-.74);rack.rotation.z=Math.PI/2;
    for(const z of [-2.49,.56]){
      box(airframe,soot,5.14,-1.01,z,.97,.18,.38);
      for(const s of [-1,1]){
        rod(airframe,dark,[5.14+s*.2,-1,z],[5.14+s*.42,-1.26,z],.067);
        box(airframe,lip,5.14+s*.428,-1.249,z,.14,.084,.313);
      }
    }
    for(const s of [-1,1]){
      for(let j=0;j<5;j++)box(airframe,dark,5.14+s*.493,.06,-1.16+j*.156,.036,.34,.072);
      rod(airframe,soot,[5.14+s*.37,-.91,-2.46],[5.14+s*.54,.64,-2.88],.055);
    }
  }
  finish();
  return plane;
}

export function loadPlane(){
  const plane=buildCarrier(true);
  updatePlaneVisual(plane);
  return plane;
}
export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const down=p.gearTransit||0;
  for(const leg of plane.legs){
    leg.visible=down>.012;
    leg.scale.y=Math.max(.001,down);
  }
  for(const {s,wing,tailplane,highLift,hinge,spoiler} of plane.wings){
    const bend=p.grounded?0:T.MathUtils.clamp((p.gLoad??1)*.025,-.03,.076);
    wing.rotation.z=dt?T.MathUtils.damp(wing.rotation.z,s*bend,3.8,dt):s*bend;
    highLift.quaternion.setFromAxisAngle(hinge,.64*(p.flapTransit||0));
    highLift.position.z=2.36+.54*(p.flapTransit||0);
    tailplane.rotation.x=-.24*(input.pitchSm||0);
    spoiler.rotation.x=-.69*Math.max(0,s*(input.rollSm||0),p.grounded&&input.brake?1:0);
  }
  for(const pair of plane.sides){
    const {engine,s,hot}=pair;
    const live=!p.crashed&&engine.parent===plane.group&&s!==p.failedEngine;
    const target=live?(.12+.88*(p.enginePower||0)):0;
    pair.spool=dt?T.MathUtils.damp(pair.spool,target,2.4+s*.09,dt):target;
    pair.phase+=dt*(22+pair.spool*35+s);
    pair.surge=Math.abs(target-pair.spool);
    pair.heat=live?pair.spool**2*(.9+.08*Math.sin(pair.phase)):0;
    hot.emissiveIntensity=.75*pair.heat;
    const wing=plane.wings[s<0?0:1].wing;
    const x=Math.abs(engine.position.x);
    if(engine.parent===plane.group)engine.position.y=-.87-.094*x+engine.position.x*wing.rotation.z;
  }
}
export async function preview(canvas){
  const plane=await loadPlane();
  if(!canvas.isConnected)return;
  const scene=new T.Scene(),eye=new T.OrthographicCamera(-32,32,18,-18,.1,240);
  eye.position.set(-66,37,-86);eye.lookAt(0,1.8,2);
  const key=new T.DirectionalLight(0xfff3df,3.4);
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
