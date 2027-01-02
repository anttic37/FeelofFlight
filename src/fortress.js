import * as T from 'three';
import {fitBay,cutBay,fortressBay} from './bomber-bay.js';
import { paintBands, assembly, paint, skin, insignia, decal, updateSkin } from './aircraft-art.js';
import {openDeck} from './cockpit.js';

// "Wind Rose" — original livery, model units in metres, nose along -Z.
export async function loadPlane(){
  const root=new T.Group();root.name='B-17 Flying Fortress';
  const plane={group:root,manifest:{revision:root.name},flexMeshes:[],collisionParts:[],breakawayParts:[],
    exhaustPorts:[],engines:[],sides:[],gear:[],doors:[],groundContact:{
      main:[3.58,-3.09,-1.7],tail:[0,-1.27,10.38],mainHalfTrack:3.58,bellyHeight:1.55,
      mainPort:[-3.58,-3.09,-1.7],mainStarboard:[3.58,-3.09,-1.7]}};
  const tools=assembly(plane);
  const {part,bind,mesh,box,loft,tube,foil,rod,sphere,hingedFoil,wingMark,finish}=tools;
  const texture=skin();
  plane.sheetLoad=texture.userData.load;
  const olive=paint(0x7c805b,.29,.45,texture),dark=paint(0x535940,.26,.51,texture),
    belly=paint(0xb6b9ad,.48,.39,texture),rim=paint(0xb9bdb3,.68,.34),
    black=paint(0x222522,.21,.6),rubber=paint(0x151819,.04,.94),metal=paint(0x4a4b48,.66,.36),
    glass=paint(0x26485a,.65,.13),red=paint(0xb63b26,.21,.48,texture),gold=paint(0xf5bd38,.23,.47),
    star=insignia();
  const tailID=decal(g=>{
    g.fillStyle='#fffbec';g.beginPath();g.moveTo(256,20);g.lineTo(445,348);g.lineTo(67,348);g.fill();
    g.fillStyle='#222520';g.font='bold 206px Arial';g.fillText('F',256,237);
    g.fillStyle='#fdd56e';g.font='bold 79px monospace';g.fillText('23017',256,418);
  });
  const noseID=decal(g=>{
    g.fillStyle='#fff5cb';g.font='italic bold 90px Georgia';g.fillText('Wind',190,201);g.fillText('Rose',275,291);
    g.fillStyle='#ffbf3e';g.font='135px Georgia';g.fillText('✦',385,164);
  });
  const code=decal(g=>{g.fillStyle='#fff6d8';g.font='bold 227px monospace';g.fillText('WF',256,256);});
  const hull=bind(part(root,'Fuselage shell'),86,3.8,null,null,{retainCore:true,density:19,hitPoints:168});
  const body=[[-8.37,.96,.96,.025],[-7.44,1.14,1.12],[-6.3,1.25,1.2],[-5.46,1.34,1.28],
    [-4.33,1.41,1.46],[-2,1.45,1.49],[.6,1.43,1.46],[3.1,1.27,1.32,.095],
    [5.4,1.09,1.17,.235],[8,.821,.931,.405],[10.62,.534,.692,.55],[11.9,.384,.49,.59],
    [12.39,.09,.19,.56],[12.485,.001,.001,.56]];
  // Paint the belly on the same pressure shell after projecting the markings.
  const fuselage=loft(hull,olive,body,40,true);
  openDeck(fuselage,40,-6.3,-4.33,5);
  cutBay(fuselage,40,fortressBay);
  fitBay(plane,hull,tools,fortressBay,belly,metal,rim,black);
  // A glazed, ribbed nose and stepped flight deck.
  loft(hull,glass,[[-10.15,.017,.021,.015],[-9.98,.49,.51,.015],[-9.59,.738,.75,.015],
    [-8.98,.89,.87,.018],[-8.36,.96,.96,.025]],36,true);
  for(const [z,r] of [[-9.57,.745],[-8.97,.896],[-8.35,.973]])
    mesh(hull,new T.TorusGeometry(r,.037,5,36),olive,0,.02,z);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4+.14;
    const points=[[-10.15,.016],[-9.98,.505],[-9.57,.745],[-8.97,.888],[-8.35,.96]]
      .map(([z,r])=>[r*Math.cos(a),r*Math.sin(a)+.02,z]);
    for(let j=1;j<points.length;j++)rod(hull,olive,points[j-1],points[j],.023);
  }
  // Rounded chin fairing with a recessed swivelling section.
  sphere(hull,belly,0,-.827,-8.04,.665,.56,.804);
  mesh(hull,new T.CylinderGeometry(.552,.517,.089,24),metal,0,-1.165,-8.04);
  sphere(hull,dark,0,-1.195,-8.04,.511,.28,.544);
  for(const s of [-1,1])rod(hull,black,[s*.145,-1.27,-8.38],[s*.145,-1.28,-9.41],.035);
  const coaming=loft(hull,dark,[[-6.93,.11,.08,.94],[-6.12,.816,.255,1.01],[-5.63,1.118,.235,1.05],
    [-4.05,1.184,.25,1.16],[-2.06,1.015,.484,1.13],[.93,.174,.059,1.39]]);
  openDeck(coaming,28,-6.12,-4.05,6);
  openDeck(coaming,28,-6.12,-4.05,7,true);
  const deck=bind(part(root,'Cockpit glazing'),41,2.1,null,null,{hitPoints:94});
  const windows=glass.clone();
  windows.transparent=true;windows.opacity=.38;
  const hood=loft(deck,windows,[[-6.08,.87,.27,1.135],[-5.35,1.059,.723,1.173],[-4.15,1.124,.69,1.19],
    [-3.61,1.023,.552,1.19]],24);
  openDeck(hood,24,-7,-3,6,true);
  loft(deck,olive,[[-5.41,.647,.077,1.836],[-5.24,.836,.119,1.816],[-4.04,.862,.143,1.77],[-3.4,.74,.15,1.62]],28,true);
  // Rounded cheeks blend the forward window sill into the nose.
  loft(hull,olive,[[-6.88,.5,.195,.934],[-6.47,.847,.326,.943],[-6.1,1.023,.438,.97],
    [-5.91,1.044,.391,.977],[-5.73,1.055,.255,.96]],32,true);
  rod(deck,olive,[0,1.42,-6.122],[0,1.922,-5.347],.051);
  for(const s of [-1,1]){
    rod(deck,olive,[s*1.024,.944,-5.95],[s*.972,1.166,-5.844],.055);
    rod(deck,olive,[s*.679,1.236,-6.028],[s*.734,1.773,-5.36],.042);
    rod(deck,olive,[0,1.414,-6.122],[s*.679,1.293,-6.028],.04);
    rod(deck,olive,[s*.679,1.293,-6.028],[s*1.065,1.154,-5.342],.04);
    for(const z of [-5.35,-4.76,-4.12])rod(deck,olive,[s*1.117,1.13,z],[s*.771,1.792,z],.05);
    // Clip each glass pane and marking to the actual fuselage triangles.
    // Preserve the skin normals so a glint travels smoothly across the pane.
    const g=fuselage.geometry,{position:p,normal:n}=g.attributes;
    function wrap(m,y,z,w,h,offset){
      const pos=[],norm=[],uv=[],idx=[];
      const vertex=i=>[p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i)];
      const planes=[v=>v[1]-y+h/2,v=>y+h/2-v[1],v=>v[2]-z+w/2,v=>z+w/2-v[2]];
      for(let j=0;j<g.index.count;j+=3){
        const ids=g.index.array.subarray(j,j+3);
        if(ids.every(k=>s*n.getX(k)<=0)||ids.every(k=>p.getZ(k)<z-w/2)||ids.every(k=>p.getZ(k)>z+w/2))continue;
        let poly=Array.from(ids,vertex);
        for(const side of planes){
          if(!poly.length)break;
          const clipped=[];
          let a=poly.at(-1),d=side(a);
          for(const b of poly){
            const e=side(b);
            if(d*e<0)clipped.push(a.map((x,k)=>T.MathUtils.lerp(x,b[k],d/(d-e))));
            if(e>=0)clipped.push(b);
            a=b;d=e;
          }
          poly=clipped;
        }
        const start=pos.length/3;
        for(const [x,Y,Z,nx,ny,nz] of poly){
          pos.push(x+s*offset,Y,Z);norm.push(nx,ny,nz);uv.push(.5-s*(Z-z)/w,.5+(Y-y)/h);
        }
        for(let i=2;i<poly.length;i++)idx.push(start,start+i-1,start+i);
      }
      const panel=new T.BufferGeometry();
      for(const [key,data,size] of [['position',pos,3],['normal',norm,3],['uv',uv,2]])
        panel.setAttribute(key,new T.Float32BufferAttribute(data,size));
      panel.setIndex(idx);mesh(hull,panel,m).castShadow=false;
    }
    function pane(y,z,w,h){
      wrap(metal,y,z,w,h,.008);
      wrap(glass,y,z,w-.079,h-.078,.017);
    }
    for(const z of [-7.87,-7.21,-6.58])pane(.277,z,.539,.477);
    for(const z of [1.71,2.44,3.09])pane(.24,z,.466,.434);
    for(const dz of [-.274,.274])pane(.385,5.57+dz,.548,.861);
    wrap(star,.115,4.11,2.44,2.44,.004);
    wrap(code,.078,1.01,2.09,2.09,.004);
    wrap(noseID,-.343,-7.18,1.47,1.47,.004);
  }
  paintBands(fuselage,1,(_,a,b,c)=>{
    const step=Math.min(a%41,b%41,c%41);
    return step>=22&&step<38?belly:olive;
  });
  for(const [y,z,r] of [[1.587,-2.61,.704],[-1.28,2.37,.688]]){
    sphere(hull,glass,0,y,z,r,r,r);
    const sign=Math.sign(y);
    for(const s of [-1,1]){
      const x=s*.175;
      rod(hull,metal,[x,y+sign*.17,z-.51],[x,y+sign*.17,z-.87],.074);
      rod(hull,black,[x,y+sign*.17,z-.82],[x,y+sign*.17,z-1.6],.034);
    }
    mesh(hull,new T.TorusGeometry(r,.059,6,24),olive,0,y,z).rotateX(Math.PI/2);
    for(const a of [-.56,.56])mesh(hull,new T.TorusGeometry(r,.035,6,24),olive,0,y,z).rotateY(a);
  }
  sphere(hull,glass,0,.63,11.83,.42,.49,.653);
  for(const s of [-1,1]){
    rod(hull,olive,[s*.34,.71,11.98],[s*.17,1.01,12.12],.034);
    rod(hull,black,[s*.127,.57,12.24],[s*.127,.57,13.29],.034);
  }
  rod(hull,dark,[0,1.444,.57],[0,2.418,.86],.046);
  rod(hull,metal,[0,2.417,.86],[0,4.04,10.28],.009);
  // Swept dorsal spine and broad rounded fin.
  const fin=bind(part(root,'Vertical fin'),26,2.8,'fin',1);
  const profile=new T.Shape();
  profile.moveTo(3.43,1.18);profile.quadraticCurveTo(7.16,1.57,8.35,3.05);
  profile.bezierCurveTo(9.55,4.54,10.06,4.65,11.24,4.393);
  profile.lineTo(11.45,.992);profile.lineTo(3.43,1.18);
  const plate=(o,m,shape,w)=>mesh(o,new T.ExtrudeGeometry(shape,{depth:w,bevelSegments:2,bevelSize:.044,bevelThickness:.045,curveSegments:11}),m,w/2).rotateY(-Math.PI/2);
  plate(fin,olive,profile,.18);
  const rudder=plane.rudder=bind(part(fin,'Rudder',0,0,11.3),16,2.42,'rudder',0);
  const aft=new T.Shape();aft.moveTo(-.04,4.365);aft.quadraticCurveTo(1.06,4.189,1.144,2.23);
  aft.lineTo(1.11,.998);aft.lineTo(.18,.92);aft.closePath();plate(rudder,red,aft,.137);
  for(const s of [-1,1])mesh(fin,new T.PlaneGeometry(1.9,1.9),tailID,s*.139,3.02,10.147).rotateY(s*Math.PI/2);
  for(const y of [1.46,2.41,3.34,4.02])box(fin,metal,0,y,11.368,.294,.078,.164);
  const beacon=plane.beacon=new T.MeshBasicMaterial({color:0xff3522});
  sphere(fin,beacon,0,4.546,10.515,.087,.08,.09);
  function wheel(parent,x,y,z,r,drop,name){
    const leg=bind(part(parent,name,x,y,z),23,2.4,null,null,{deployedOnly:true,density:42});
    const axle=-drop+r;
    for(const s of [-1,1]){
      rod(leg,metal,[s*r*.43,0,.24],[s*r*.335,axle,0],r*.094);
      rod(leg,rim,[s*r*.4,-.23,-.19],[s*r*.335,axle,0],r*.066);
      rod(leg,dark,[s*r*.335,axle+.28,0],[s*r*.319,-.02,r*1.74],r*.062);
    }
    mesh(leg,new T.TorusGeometry(.704*r,.296*r,10,26),rubber,0,axle,0).rotateY(Math.PI/2);
    for(const [w,d,m] of [[.477,.5,metal],[.366,.528,rim],[.176,.573,dark]])
      mesh(leg,new T.CylinderGeometry(w*r,w*r,d*r,20),m,0,axle,0).rotateZ(Math.PI/2);
    plane.gear.push(leg);
  }
  wheel(root,0,.007,10.38,.334,1.277,'Tail wheel');
  for(const s of [-1,1]){
    const side=s<0?'Port':'Starboard',title=s<0?'Left ':'Right ';
    const wing=bind(part(root,title+'wing',0,-.27,0),24,3.8,'wing'+side,1,{density:12});
    const wingSkin=foil(wing,olive,s,[[.48,-.016,-2.616,1.74,.691],[3.58,.17,-2.542,1.71,.535],
      [7.28,.431,-2.183,1.608,.425],[11,.737,-1.629,1.516,.277],
      [14.423,1.052,-1.063,1.456,.177],[14.745,1.082,-.987,1.451,.165],[15.34,1.136,-.75,1.443,.134],
      [15.72,1.159,-.365,1.316,.099],[15.82,1.162,.123,1.087,.014],[15.825,1.162,.445,.527,.003]],[.96,2.88,.49,.65]);
    paintBands(wingSkin,0,x=>Math.abs(x)>14.423&&Math.abs(x)<14.745?red:olive);
    for(const x of [2.28,5.76,9.12]){
      const f=x<3?-2.58:x<7?-2.328:-1.916;
      box(wing,black,s*x,.065*x-.077,f,.94,.13,.106).rotation.y=-s*.09;
      for(let j=-2;j<3;j++)box(wing,metal,s*(x+j*.161),.065*x-.077,f-.06,.017,.127,.02);
    }
    if(s<0)wingMark(wingSkin,star,-12.69,0,3.21);
    const tip=part(wing,title+'tip',15.736*s,1.16,.52);
    plane[s<0?'tipL':'tipR']=tip;
    sphere(tip,new T.MeshBasicMaterial({color:s<0?0xff3f32:0x50ffa6}),0,.01,0,.088,.085,.136);
    const hinge=(parent,label,role,x,y,z,length,d,rise)=>{
      const o=bind(part(parent,title+label,s*x,y,z),17,3.2,role+side,0,{density:8});
      const sweep=role==='flap'?-.157:role==='aileron'?-.14:-.176;
      hingedFoil(o,olive,s,[[0,0,0,d,.105],[length,rise,sweep,d*.58,.063],[length+.11,rise,sweep,d*.45,.002]]);
      for(let j=1;j<5;j++)box(o,dark,s*length*j/5,rise*j/5,sweep*j/5,.084,.115,.149);
      return o;
    };
    const flap=hinge(wing,'flap','flap',1.33,.034,1.717,7.764,.93,.54);
    const aileron=hinge(wing,'aileron','aileron',9.244,.604,1.569,5.994,.621,.525);
    for(const inner of [true,false]){
      const x=inner?3.58:7.28,h=inner ? .164:.431,z=inner?-3.944:-3.51;
      const engine=bind(part(wing,title+(inner?'inner':'outer')+' engine',s*x,h,z),29,2.25,'propeller',1,{density:29});
      engine.userData.separateCollider=true;
      plane.collisionParts.push(engine);
      loft(engine,olive,[[.5,.85,.85],[1.28,.86,.873],[2.5,.79,.78],[3.3,.683,.672],
        [inner?5.17:4.55,.37,.354],[inner?6.18:5.06,.018,.036]],24,true);
      loft(engine,dark,[[-.032,.675,.667],[.057,.89,.893],[.96,.882,.872],[1.28,.855,.843]],28,true);
      loft(engine,red,[[-.072,.708,.708],[-.016,.86,.86],[.11,.899,.899],[.139,.891,.891]],28);
      tube(engine,black,.733,.025,.089);
      // Single-row nine-cylinder radial. Keep the pushrods behind the
      // propeller sweep and batch them with the other metalwork.
      for(let i=0;i<9;i++){
        const a=i*2*Math.PI/9,b=Math.cos(a),c=Math.sin(a);
        const barrel=mesh(engine,new T.CylinderGeometry(.123,.091,.37,10,1,true),
          metal,.475*b,.475*c,-.061);
        barrel.rotation.z=a-Math.PI/2;
        box(engine,metal,.624*b,.624*c,-.077,.104,.257,.197).rotation.z=a;
        for(const q of [-1,1]){
          rod(engine,rim,[.246*b-q*.037*c,.246*c+q*.037*b,-.171],
            [.616*b-q*.087*c,.616*c+q*.087*b,-.178],.013);
        }
      }
      for(let i=0;i<14;i++){
        const a=i*Math.PI/7;
        // Individual curved, flared cowl petals follow the engine barrel.
        const petal=new T.CylinderGeometry(.935,.879,.35,5,1,true,a-.215,.43);
        petal.rotateX(Math.PI/2);
        mesh(engine,petal,dark,0,0,1.095);
      }
      sphere(engine,metal,0,0,-.082,.312,.312,.194);
      loft(engine,black,[[.115,.141,.064,.877],[.263,.205,.135,.879],[.799,.096,.043,.86]],14);
      rod(engine,metal,[s*.625,-.449,.843],[s*.824,-.501,1.923],.109);
      rod(engine,rim,[s*.8,-.491,1.789],[s*.828,-.503,1.957],.115);
      if(inner){
        sphere(engine,belly,0,-.445,2.94,.634,.586,1.714);
        wheel(engine,0,-.612,2.244,.722,2.372,title+'landing gear');
        const leg=plane.gear.at(-1);
        leg.userData.separateCollider=true;
        plane.collisionParts.push(leg);
      }
      const prop=part(engine,title+'propeller',0,0,-.343);
      for(let j=0;j<3;j++){
        const a=2*Math.PI*j/3;
        const blade=foil(prop,black,1,[[.092,0,-.079,.088,.052],[.44,0,-.121,.158,.046],
          [1.29,.072,-.144,.139,.028],[1.735,.123,-.092,.078,.018]]);
        const end=foil(prop,gold,1,[[1.734,.123,-.094,.079,.019],[1.803,.134,-.067,.056,.018],[1.831,.139,-.016,.02,.002]]);
        for(const m of [blade,end])m.rotation.set(1.19,0,a,'ZXY');
      }
      prop.bladeMaterials=[black,gold];
      tube(prop,rim,.197,0,.271);
      sphere(prop,dark,0,0,-.149,.199,.199,.148);
      plane.engines.push({engine,wing,prop,s,inner,phase:plane.engines.length*1.27,spool:0});
    }
    const stab=bind(part(root,title+'stabilizer',0,.647,0),19,2.54,'stabilizer'+side,1);
    const stabSkin=foil(stab,olive,s,[[.23,0,7.18,10.57,.289],[4.84,.085,8.171,10.48,.174],
      [5.47,.103,8.483,10.43,.15],[5.83,.114,8.66,10.402,.136],
      [6.36,.129,8.923,10.36,.115],[6.51,.131,9.546,10.144,.013]],[.37,1.98,.25,.3]);
    paintBands(stabSkin,0,x=>Math.abs(x)>5.47&&Math.abs(x)<5.83?red:olive);
    const elevator=hinge(stab,'elevator','elevator',.539,0,10.55,5.641,1.11,.124);
    plane.sides.push({s,wing,flap,aileron,elevator});
  }
  finish();
  updatePlaneVisual(plane,{},{gearTransit:1});
  return plane;
}
export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const t=p.time||0;
  for(const e of plane.engines){
    const live=!p.crashed&&e.engine.parent===e.wing&&e.wing.parent===plane.group;
    const demand=live ? (.16+.84*(p.throttle||0)+.22*(p.overdrive||0))*Math.sqrt(p.engineHealth??1):0;
    e.spool=dt ? T.MathUtils.damp(e.spool,demand,live?2.45:3.8,dt):demand;
    e.phase=(e.phase+dt*(6+e.spool*(38+e.s*.51+(e.inner?0:1.23))))%(2*Math.PI);
    e.prop.rotation.z=e.phase;
    if(e.engine.parent===e.wing)e.engine.rotation.x=input.flightMotion===0?0:.0023*e.spool*Math.sin(e.phase*2);
  }
  for(const {wing,s,aileron,flap,elevator} of plane.sides){
    const flutter=input.flightMotion===0||p.crashed?0:(p.throttle||0)*.0016*Math.sin(10*t+.7*s)
      +.006*plane.sheetLoad.y+.0018*plane.sheetLoad.z;
    wing.rotation.z=s*((input.wingFlexSm||0)*.023+flutter);
    aileron.quaternion.setFromAxisAngle(aileron.hingeAxis,-s*(input.rollSm||0)*.36);
    flap.quaternion.setFromAxisAngle(flap.hingeAxis,(p.flapTransit||0)*.71);
    elevator.quaternion.setFromAxisAngle(elevator.hingeAxis,-(input.pitchSm||0)*.41);
  }
  plane.rudder.rotation.y=(input.yawSm||0)*.52;
  plane.beacon.color.setHex(t%1.62<.165?0xff4b36:0x781a11);
  const down=p.gearTransit||0;
  for(const leg of plane.gear){
    leg.rotation.x=-(1-down)*1.48;
    leg.scale.setScalar(Math.max(.001,Math.min(1,down*3)));
    leg.visible=down>.012;
  }
}
