import * as T from 'three';
import {assembly,paint,rings} from './aircraft-art.js';

// Remove only complete arcs between existing fuselage stations. The matching
// sidewalls and console lips cover the edges. Glazing has no underside.
export function openDeck(mesh,n,front,back,half,lower=false){
  const g=mesh.geometry,idx=g.index.array,p=g.attributes.position,keep=[];
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
    const j=Math.min(a%(n+1),b%(n+1),c%(n+1));
    if(z>front&&z<back&&Math.abs(j+.5-n*(lower?.75:.25))<half)continue;
    keep.push(a,b,c);
  }
  g.setIndex(keep);
}

// The imported Mustang has a shallow black insert in a separate primitive.
// Lower its floor within the existing rim, leaving the exterior skin untouched.
function footwell(plane){
  plane.group.traverse(o=>{
    if(!o.isMesh||!o.material.name?.startsWith('Cockpit • deep charcoal'))return;
    const g=o.geometry=o.geometry.clone(),p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const h=-p.getZ(i),z=p.getY(i);
      const inside=1-T.MathUtils.smoothstep(h,.36,.565);
      const front=1-T.MathUtils.smoothstep(z,-.35,.04);
      p.setZ(i,-h+inside*(.34+.35*front));
    }
    g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  });
}

export function makeSeat(parent,jet,heavy=false,heli=false){
  const {part,rod,box,mesh,finish}=assembly({group:parent});
  const seat=part(parent,heavy?'Pilot seat':'Escape seat');
  const frame=paint(heli?0x56606a:jet?0x46525b:0x51583e,.46,.54),pad=paint(heli?0x2d3946:jet?0x495143:0x705038,.04,.94);
  const rubber=paint(0x1d2123),web=paint(heli?0xf37930:jet?0xe8a435:0xbba785);
  box(seat,frame,0,-.229,-.036,.505,.065,.548);
  box(seat,pad,0,-.196,-.046,.46,.066,.495);
  // A recessed pack well, bolsters at the shoulders, and a padded head stop.
  box(seat,frame,0,.186,.307,.455,.823,.055).rotation.x=.095;
  box(seat,pad,0,.192,.278,.383,.632,.058).rotation.x=.095;
  box(seat,rubber,0,.584,.221,.275,.232,.119);
  box(seat,frame,0,.579,.31,.316,.257,.063);
  for(const s of [-1,1]){
    rod(seat,frame,[s*.207,-.21,.23],[s*.207,.506,.314],.025);
    box(seat,pad,s*.194,.168,.188,.064,.58,.122).rotation.x=.095;
    if(heli){
      mesh(seat,new T.SphereGeometry(1,14,10),pad,s*.238,-.134,-.036).scale.set(.045,.079,.215);
      rod(seat,web,[s*.277,-.142,-.14],[s*.277,-.142,.082],.006);
      for(const z of [-.141,.089])rod(seat,frame,[s*.228,-.159,z],[s*.287,-.159,z],.017);
    }else box(seat,rubber,s*.25,-.11,-.038,.033,.179,.364);
    box(seat,web,s*.163,.49,.229,.038,.045,.112);
    rod(seat,frame,[s*.246,-.089,-.166],[s*.22,.313,.218],.016);
  }
  for(let j=0;j<3;j++)box(seat,pad,0,.535+j*.047,.161,.245,.042,.016);
  if(jet){
    // Fixed fittings are batched with the bucket in both cockpit and flight.
    box(seat,rubber,0,.56,.365,.36,.25,.085);
    box(seat,pad,0,.54,.416,.29,.15,.035);
    for(const s of [-1,1]){
      box(seat,frame,s*.194,.18,.365,.042,.84,.065);
      rod(seat,rubber,[s*.125,-.24,.367],[s*.125,.421,.367],.04);
      rod(seat,frame,[s*.125,.36,.367],[s*.125,.495,.367],.024);
      rod(seat,rubber,[s*.135,-.27,-.23],[s*.135,-.27,.263],.054);
      rod(seat,frame,[s*.135,-.27,.16],[s*.148,-.347,.177],.048);
      box(seat,web,s*.218,.227,.332,.017,.127,.067);
      rod(seat,web,[s*.058,-.149,-.261],[s*.049,-.067,-.261],.012);
    }
    rod(seat,web,[-.05,-.067,-.261],[.05,-.067,-.261],.012);
    for(const x of [-.03,0,.03])box(seat,rubber,x,-.067,-.261,.013,.024,.024);
  }
  finish();seat.traverse(o=>{o.castShadow=false;});
  seat.visible=false;
  return seat;
}

// Printed dial faces share one small texture. Needles move independently.
function faces(jet,heli){
  const c=document.createElement('canvas');c.width=768;c.height=288;
  const g=c.getContext('2d');
  g.fillStyle=jet?'#293036':'#30312b';g.fillRect(0,0,768,288);
  const legends=['IAS','ALT','','VSI','PWR','OIL','FUEL','TEMP','VOLT','PRESS'];
  const ticks=[heli?22.5:jet?125:100,1000,1,10,18.75];
  for(let i=0;i<10;i++){
    const x=96+i%5*144,y=i<5?76:213;
    g.save();g.translate(x,y);
    for(const [r,color] of [[66,'#151616'],[62,'#787b74'],[60,'#252828'],[53,'#0e161b']]){
      g.beginPath();g.arc(0,0,r,0,7);g.fillStyle=color;g.fill();
    }
    if(i===2){
      g.restore();continue;
    }
    g.beginPath();g.arc(0,0,51,i===3?-2.45:-1.64,.18);
    g.strokeStyle=i===3?'#dca460':'#70ae8f';g.lineWidth=3;g.stroke();
    for(let j=0;j<=32;j++){
      const a=(j-16)*.155;
      g.save();g.rotate(a);g.fillStyle=j>28?'#ff8b55':'#f1eed8';
      g.fillRect(-1.3,-50,2.6,j%4?5:10);g.restore();
      if(!(j%4)){
        g.textAlign='center';g.fillStyle='#efeeda';g.font='bold 11px monospace';
        g.fillText(Math.round((j/4-(i===3?4:0))*(ticks[i]||1)),34*Math.sin(a),4-34*Math.cos(a));
      }
    }
    g.fillStyle='#c2cec5';g.font='bold 12px monospace';g.textAlign='center';
    g.fillText(legends[i],0,22);
    if(i>4){g.rotate(.66-i*.18);g.fillStyle='#eeead6';g.fillRect(-2,-42,4,50);}
    g.restore();
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.MeshBasicMaterial({map});
}

// Section through the canopy sill. The supporting cheek curves down into
// the fuselage. Leave the top open for the seat, glass and instrument panel.
export function fitSill(hull,skin,seal,tools,stations,front,back){
  const count=24;
  const g=rings(stations,count,([z,w,y,base,foot],a)=>{
    const step=Math.round(a*12/Math.PI),side=Math.cos(a)<0?-1:1;
    const i=Math.min(step,12-step);
    if(step>12)return [base*Math.cos(a),foot+.19*Math.sin(a),z];
    const xy=[[base,foot],[base*.69+w*.31+.022,foot*.61+y*.39],
      [w+.031,y-.083],[w+.018,y],[w-.034,y+.004],[w*.45,y+.021],[0,y+.024]][i];
    return [side*xy[0],xy[1],z];
  });
  // Continue the fuselage atlas along the nose instead of squeezing
  // the complete set of panels onto this narrow strip.
  const {position,uv}=g.attributes;
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    uv.setXY(i,Math.atan2(y,x)/(2*Math.PI),tools.bodyV(z));
  }
  const finish=paint(skin.color,skin.metalness,skin.roughness,skin.map);
  finish.side=T.DoubleSide;
  const shell=tools.mesh(hull,g,finish);
  openDeck(shell,count,front,back,3);
  for(const s of [-1,1])for(let i=1;i<stations.length;i++){
    const [a,u,b]=stations[i-1],[z,w,y]=stations[i];
    tools.rod(hull,seal,[s*u,b,a],[s*w,y,z],.021);
  }
}

export function createCockpit(plane,phys){
  const heli=phys.isHeli,jet=phys.isJet,heavy=phys.isHeavy||phys.isB52,flyer=phys.isFlyer;
  if(flyer)return null;
  if(!heli&&!jet&&!heavy)footwell(plane);
  const {part,rod,box,mesh,finish}=assembly(plane);
  const deck=part(plane.group,'Flight deck');
  const black=paint(0x171e22,.15,.73),metal=paint(heli?0x677583:jet?0x47535d:0x565c43,.28,.59);
  const ivory=paint(0xfaf2d8),amber=paint(0xd58335);
  const half=heavy?.985:phys.isX15?.39:jet?.49:.348,offset=heavy?.45:0;
  const sill=heavy?.286:phys.isX15?.225:phys.isU2?.25:jet?.309:.273;
  const pedals=[],controls=[],needles=[],horizons=[],hands=[new T.Vector3(),new T.Vector3()];
  const chair=makeSeat(deck,jet,heavy,heli);
  const panel=faces(jet,heli);
  const instruments=new T.Group();deck.add(instruments);
  const white=new T.MeshBasicMaterial({color:0xfff3cf});
  const globe=new T.SphereGeometry(1,32,24);
  const colors=[],v=globe.attributes.position;
  for(let i=0;i<v.count;i++){
    const y=v.getY(i);
    colors.push(...(Math.abs(y)<.01?[.84,.86,.81]:y>0?[.082,.302,.565]:[.275,.111,.052]));
  }
  globe.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const horizon=new T.MeshBasicMaterial({vertexColors:true});
  const axis=new T.Vector3(),up=new T.Vector3(0,1,0),inverse=new T.Quaternion();
  const width=heli?.397:heavy?.744:phys.isX15?.648:jet?.73:.637;
  // Local origin is the pilot's hip, forward along -Z.
  if(heli){
    // A compact pedestal leaves space under the panel for both boots.
    box(deck,black,0,-.491,-.327,.38,.032,.692);
    rod(deck,metal,[0,-.49,-.623],[0,.165,-.704],.036);
    rod(deck,metal,[0,-.48,-.411],[0,-.2,-.402],.024);
    rod(deck,black,[0,-.25,-.661],[0,.133,-.699],.047);
    box(deck,metal,0,.101,-.698,.12,.064,.089);
    box(deck,black,0,.092,-.655,.104,.033,.014);
    for(let i=0;i<5;i++)box(deck,i===1?amber:ivory,(i-2)*.018,.092,-.646,.009,.008,.004);
    // Corrugated boot around the cyclic pivot and a slotted footwell.
    for(let i=0;i<6;i++)rod(deck,black,[.02,-.25+i*.012,-.402],[.02,-.242+i*.012,-.402],.059-.006*i);
    for(const s of [-1,1]){
      for(let j=0;j<6;j++)box(deck,metal,s*.133,-.472,-.352-j*.048,.103,.005,.012);
      rod(deck,black,[s*.165,-.47,-.56],[s*.165,-.47,-.72],.009);
      rod(deck,black,[s*.108,.124,-.727],[s*.061,-.19,-.66],.009);
      rod(deck,black,[s*.061,-.19,-.66],[s*.084,-.471,-.597],.009);
    }
  }else{
  box(deck,black,offset,-.615,-.19,2*half,.045,1.42);
  box(deck,metal,offset,-.051,.514,2*half,.98,.074);
  box(deck,black,offset,.318,.483,2*half,.235,.04);
  if(phys.isX15)box(deck,black,offset,-.18,-.849,.69,.87,.19);
  else if(heavy){
    // Taper the top of the panel into the narrower front windscreen.
    const wall=box(deck,black,offset,-.115,-.849,2*half,1.02,.19);
    const p=wall.geometry.attributes.position;
    for(let i=0;i<p.count;i++)if(p.getY(i)>0)p.setX(i,p.getX(i)*.73);
    wall.geometry.computeVertexNormals();
  }else box(deck,black,offset,-.115,-.849,jet?.766:2*half,1.02,.19);
  // Close off the space between the instrument hood and nose, and the
  // shelf aft of the seat. The side trim stays below the window frames.
  // The X-15 carries its own curved nose deck and rear pressure shell.
  if(phys.isX15){
    box(deck,black,0,.222,-.915,.69,.083,.32);
    box(deck,black,0,.287,.628,.77,.13,.244);
  }else if(phys.isU2){
    // The U-2's sloped coaming fits below the forward glass.
    const hood=box(deck,black,0,.26,-1.035,.85,.063,.436);
    const p=hood.geometry.attributes.position;
    for(let i=0;i<p.count;i++)if(p.getZ(i)<0){
      p.setX(i,p.getX(i)*.67);
      p.setY(i,p.getY(i)-.131);
    }
    hood.geometry.computeVertexNormals();
    box(deck,black,0,.243,.685,.87,.129,.358);
  }else if(jet&&!heavy){
    // Fit inside the sloping front panes. A full-width flat shelf here
    // pierced the glass on the Harrier and the A-10.
    const cap=box(deck,black,0,.349,-.963,.78,.062,.374);
    const p=cap.geometry.attributes.position;
    for(let i=0;i<p.count;i++)if(p.getZ(i)<0){
      p.setX(i,p.getX(i)*.54);
      p.setY(i,p.getY(i)-.143);
    }
    cap.geometry.computeVertexNormals();
    box(deck,black,0,.308,.693,.848,.129,.406);
  }else if(heavy){
    box(deck,metal,offset,.292,-1.055,1.32,.091,.41);
    box(deck,metal,offset,.35,.711,2*half,.176,.43);
  }
  for(const s of [-1,1]){
    const x=offset+s*half;
    box(deck,metal,x,(sill-.59)/2,heavy?-.045:-.169,.049,.59+sill,heavy?1.175:1.423);
    box(deck,black,x,sill,heavy?-.045:-.167,.067,.031,heavy?1.175:1.42);
    box(deck,metal,x-s*.081,-.189,-.114,.135,.567,1.043);
    box(deck,black,x-s*.084,.106,-.112,.134,.023,1.032);
    for(let i=0;i<9;i++){
      box(deck,i%4?metal:ivory,x-s*.083,.13,-.536+.056*i,.053,.027,.02);
    }
  }
  }
  let updateCombiner;
  if(phys.isHarrier){
    const c=document.createElement('canvas');
    c.width=384;c.height=272;
    const g=c.getContext('2d'),map=new T.CanvasTexture(c);
    map.colorSpace=T.SRGBColorSpace;
    const glass=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false});
    mesh(instruments,new T.PlaneGeometry(.305,.215),glass,0,.538,-.77).rotation.x=-.12;
    for(const s of [-1,1])rod(instruments,black,[s*.155,.394,-.753],[s*.155,.643,-.783],.004);
    let last=-1;
    const heading=new T.Euler();
    updateCombiner=()=>{
      if(phys.time>=last&&phys.time-last<.08)return;
      last=phys.time;
      const agl=phys.clearance;
      const yaw=heading.setFromQuaternion(phys.quat,'YXZ').y;
      const vx=phys.vel.x,vz=phys.vel.z;
      const lateral=vx*Math.cos(yaw)-vz*Math.sin(yaw);
      const forward=-vx*Math.sin(yaw)-vz*Math.cos(yaw);
      g.clearRect(0,0,c.width,c.height);
      g.fillStyle='rgba(12,56,46,.13)';g.fillRect(0,0,c.width,c.height);
      g.fillStyle=g.strokeStyle='#81ffb4';g.lineWidth=3;
      g.shadowColor='#002718';g.shadowBlur=5;
      g.font='bold 23px monospace';g.textAlign='left';
      g.fillText('GS '+Math.round(Math.hypot(vx,vz)*3.6),10,31);
      g.fillText('NZ '+Math.round(phys.nozzle)+'°',10,253);
      g.textAlign='right';
      g.fillText('AGL '+agl.toFixed(agl<10?1:0),374,31);
      g.fillText(phys.vel.y.toFixed(1)+' M/S',374,253);
      g.beginPath();g.moveTo(175,136);g.lineTo(209,136);g.moveTo(192,119);g.lineTo(192,153);g.stroke();
      if(phys.nozzle>40){
        const scale=Math.min(9,72/Math.max(.1,Math.hypot(lateral,forward)));
        g.beginPath();g.arc(192+scale*lateral,136-scale*forward,10,0,Math.PI*2);g.stroke();
        g.textAlign='center';
        if(agl<80&&phys.gearTransit<.95){g.fillStyle='#ffae48';g.fillText('GEAR',192,210);}
      }
      map.needsUpdate=true;
    };
  }
  const stations=heavy?[0,.9]:[0];
  if(heavy){
    const copilot=makeSeat(deck,false,true);copilot.position.x=.9;copilot.visible=true;
    box(deck,metal,.45,-.04,-.22,.263,.335,.923);
    for(let i=0;i<4;i++){
      const x=.36+.06*i;
      rod(deck,black,[x,.107,-.331],[x,.245,-.372],.012);
      box(deck,i%2?black:amber,x,.245,-.372,.052,.045,.054);
    }
  }
  for(const x of stations){
    if(heli){
      // Rounded instrument case and tapered rear shell.
      const shape=new T.Shape();
      shape.moveTo(-.207,-.092);shape.lineTo(.207,-.092);
      shape.quadraticCurveTo(.226,-.092,.226,-.064);
      shape.lineTo(.226,.055);shape.quadraticCurveTo(.226,.108,.174,.108);
      shape.lineTo(-.174,.108);shape.quadraticCurveTo(-.226,.108,-.226,.055);
      shape.lineTo(-.226,-.064);shape.quadraticCurveTo(-.226,-.092,-.207,-.092);
      mesh(deck,new T.ExtrudeGeometry(shape,{depth:.098,bevelSize:.006,bevelThickness:.006,
        bevelSegments:2,curveSegments:5}),black,0,.22,-.757);
      mesh(deck,new T.SphereGeometry(1,20,12),black,0,.227,-.749).scale.set(.198,.088,.097);
      for(let j=0;j<7;j++)box(deck,metal,0,.177+.013*j,-.841,.126,.005,.009);
      // Recessed gauge bezels, brow and captive screws in the instrument pod.
      box(deck,black,0,.322,-.652,.35,.013,.082);
      for(let j=-2;j<=2;j++){
        mesh(deck,new T.TorusGeometry(.033,.0027,6,24),metal,j*144*width/768,.22+68*width/768,-.646);
      }
      for(const s of [-1,1])for(const y of [.158,.278])
        rod(deck,metal,[s*.208,y,-.66],[s*.208,y,-.648],.005);
    }else{
      box(deck,black,x,.219,-.717,width+.044,.328,.13);
      if(phys.isX15){
        // Taper the glare shield into the round forward pressure bulkhead.
        const shade=new T.Shape();
        shade.moveTo(-.352,-.622);shade.lineTo(.352,-.622);
        shade.lineTo(.20,-.892);shade.lineTo(-.20,-.892);shade.closePath();
        mesh(deck,new T.ExtrudeGeometry(shade,{depth:.027,bevelEnabled:false}),
          black,0,.416,0).rotateX(Math.PI/2);
      }else box(deck,black,x,heavy?.36:.39,-.725,width+.05,.041,heavy?.147:.218);
    }
    if(!heli)rod(deck,metal,[x-width*.5,.373,-.615],[x+width*.5,.373,-.615],.011);
    for(let j=0;j<5;j++){
      const dial=x+width*(j-2)*144/768;
      box(deck,metal,dial,heli?.131:.067,-.634,.052,.027,.039);
      box(deck,j===4?amber:ivory,dial,heli?.133:.069,-.609,.011,.015,.014);
    }
    mesh(deck,new T.PlaneGeometry(width,width*.375),panel,x,.22,-.65);
    const unit=width/768;
    const ball=mesh(instruments,globe,horizon,x,.22+68*unit,-.649);
    ball.scale.setScalar(49*unit);
    horizons.push(ball);
    for(const s of [-1,1])box(deck,amber,x+s*20*unit,.22+68*unit,-.598,28*unit,.004,.003);
    for(const i of [0,1,3,4]){
      const arm=part(instruments,'Dial needle',x+(96+i*144-384)*unit,.22+68*unit,-.646);
      box(arm,white,0,16*unit,0,4*unit,52*unit,.002);
      needles.push({arm,i});
    }
    for(const s of [-1,1]){
      if(heli){
        const pedal=part(deck,'Anti-torque pedal',s*.157,-.369,-.791);
        pedals.push({pedal,s});
        rod(pedal,metal,[0,-.112,.119],[0,0,0],.014);
        rod(pedal,black,[-.075,0,0],[.075,0,0],.023);
        for(let j=-2;j<=2;j++)box(pedal,metal,j*.024,0,.021,.005,.032,.006);
        continue;
      }
      box(deck,metal,x+s*.158,-.437,-.732,.16,.205,.039).rotation.x=-.37;
      for(let j=0;j<3;j++)box(deck,black,x+s*.158,-.49+j*.047,-.686-j*.018,.14,.012,.014);
      box(deck,metal,x+s*(width*.5-.022),.246,-.626,.031,.202,.04);
    }
    if(heavy){
      const yoke=part(deck,'Control wheel',x,.18,-.454);
      rod(deck,metal,[x,.18,-.66],[x,.18,-.423],.023);
      box(yoke,metal,0,0,0,.093,.069,.056);
      for(const s of [-1,1]){
        rod(yoke,black,[0,0,0],[s*.173,-.062,0],.016);
        rod(yoke,black,[s*.173,-.062,0],[s*.181,.077,0],.023);
      }
      controls.push(yoke);
    }
  }
  let stick,throttle;
  if(!heavy){
    stick=part(deck,'Stick',.02,-.204,-.402);
    rod(stick,metal,[0,0,0],[0,.283,0],.017);
    rod(stick,black,[0,.28,0],[0,.424,0],.026);
    box(stick,metal,0,.416,0,.061,.053,.058);
    if(heli){
      throttle=part(deck,'Collective',-.273,-.139,.058);
      rod(throttle,metal,[0,0,0],[0,0,-.294],.014);
      rod(throttle,black,[0,0,-.278],[0,0,-.424],.024);
      for(const z of [-.295,-.409])rod(throttle,metal,[0,0,z],[0,0,z-.009],.026);
      box(throttle,amber,0,.019,-.415,.019,.016,.018);
    }else{
    throttle=part(deck,'Throttle',-.288,.087,-.284);
    rod(throttle,metal,[0,0,0],[0,.086,0],.014);
    rod(throttle,black,[-.04,.086,0],[.04,.086,0],.024);
    }
  }
  finish();
  deck.traverse(o=>{o.castShadow=false;});
  function update(pitch,bank,power,yaw=0){
    for(const {pedal,s} of pedals)pedal.position.z=-.791-.027*s*yaw;
    if(heavy){
      for(const wheel of controls){wheel.rotation.z=-bank*.55;wheel.position.z=-.454+.062*pitch;}
      for(let i=0;i<2;i++)hands[i].set(i?.179:-.179,.012,0).applyQuaternion(controls[0].quaternion).add(controls[0].position);
    }else{
      stick.rotation.set(.21*pitch,0,-.245*bank);
      throttle.rotation.x=heli?.19+.75*power:.64-1.24*power;
      hands[1].set(0,.363,0).applyQuaternion(stick.quaternion).add(stick.position);
      hands[0].set(0,heli?0:.086,heli?-.35:0).applyQuaternion(throttle.quaternion).add(throttle.position);
    }
    if(!instruments.visible)return;
    updateCombiner?.();
    axis.copy(up).applyQuaternion(inverse.copy(phys.quat).invert());
    for(const ball of horizons)ball.quaternion.setFromUnitVectors(up,axis);
    for(const {arm,i} of needles){
      const f=i===0?phys.airspeed*3.6/(phys.isX15?7500:heli?180:jet?1000:800):i===1?phys.pos.y/(phys.isX15?120000:8000):i===3?.5+phys.vel.y/(phys.isX15?2600:80):(phys.enginePower??power)/1.5;
      arm.rotation.z=2.48-4.96*T.MathUtils.clamp(f,0,1);
    }
  }
  return {deck,chair,hands,instruments,update};
}
