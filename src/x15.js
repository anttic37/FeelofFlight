import * as T from 'three';
import {buildCarrier,updatePlaneVisual as updateCarrier} from './b52.js';
import {smoothSections,wingRoot,assembly,paint,skin,decal,insignia,updateSkin} from './aircraft-art.js';
import {openDeck} from './cockpit.js';


// A regular parametric patch. Shared edge samples let glazing, seals and
// metal meet without a second skin showing through the windows.
function patchGeometry(nx,ny,point,flip=false){
  const pos=[],uv=[],faces=[];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const u=i/nx,v=j/ny;
    pos.push(...point(u,v));uv.push(u,v);
    if(i&&j){
      const k=j*(nx+1)+i,a=k-nx-2;
      faces.push(a,a+1,k,a,k,k-1);
    }
  }
  if(flip)faces.reverse();
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(faces);g.computeVertexNormals();
  return g;
}

// The crown replaces one quadrant of the circular pressure hull. Each
// station gives z, body radii, crown height, arch angle and window limits.
const crown=[
  [-5.83,.527,.522,.522,Math.PI/4],
  [-5.67,.556,.551,.575,.86],
  [-5.46,.596,.591,.686,1.04],
  [-5.31,.619,.614,.788,1.15,.095,.35],
  [-5.24,.629,.624,.84,1.19,.075,.63],
  [-5.05,.651,.646,.976,1.28,.071,.96],
  [-4.84,.673,.668,1.092,1.36,.108,1.09],
  [-4.67,.685,.678,1.138,1.40,.33,1.14],
  [-4.51,.695,.688,1.155,1.42,.51,1.16],
  [-4.26,.707,.7,1.159,1.43,.67,1.16],
  [-4.18,.71,.704,1.158,1.43,.77,1.13],
  [-4.14,.711,.705,1.156,1.43,.87,1.03],
  [-3.88,.714,.71,1.143,1.41],
  [-3.58,.717,.716,1.112,1.37],
  [-3.13,.723,.722,1.044,1.30],
  [-2.26,.733,.73,.932,1.18],
  [-1.22,.736,.734,.834,1.02],
  [.1,.737,.736,.765,.89],
  [1.46,.737,.737,.737,Math.PI/4]
];
function roofPoint(row,s,angle){
  const [z,rx,ry,h,arc]=row,lip=ry*Math.SQRT1_2;
  return [s*rx*Math.SQRT1_2*Math.sin(angle)/Math.sin(arc),
    lip+(h-lip)*(Math.cos(angle)-Math.cos(arc))/(1-Math.cos(arc)),z];
}

function flareMap(){
  const c=document.createElement('canvas');c.width=c.height=128;
  const g=c.getContext('2d'),grad=g.createRadialGradient(64,64,0,64,64,64);
  for(const [x,a] of [[0,1],[.09,.84],[.2,.51],[.34,.235],[.5,.09],[.7,.025],[1,0]])grad.addColorStop(x,'rgba(255,255,255,'+a+')');
  g.fillStyle=grad;g.fillRect(0,0,128,128);
  return new T.CanvasTexture(c);
}

function lettering(text,color='#e7e4d7'){
  return decal(g=>{
    g.fillStyle=color;
    g.font='bold 188px Arial';
    g.fillText(text,256,266,490);
  });
}

// X-15-1, local metres. The split brake leaves, all-moving tailplanes,
// skids and removable ventral fin are independent of the pressure hull.
export async function loadPlane(){
  const group=new T.Group();
  group.name='North American X-15';
  const plane={group,manifest:{revision:group.name},flexMeshes:[],collisionParts:[],breakawayParts:[],
    exhaustPorts:[],sides:[],wings:[],legs:[],brakes:[],jets:[],
    groundContact:{tricycle:true,main:[.79,-1.47,4.2],mainPort:[-.79,-1.47,4.2],
      mainStarboard:[.79,-1.47,4.2],mainHalfTrack:.79,tail:[0,-1.46,-4.8],bellyHeight:.78}};
  const {part,bind,mesh,box,loft,tube,rod,sphere,foil,hingedFoil,finish}=assembly(plane);
  const surface=skin();
  plane.sheetLoad=surface.userData.load;
  const black=paint(0x252933,.47,.44,surface),coal=paint(0x161b23,.36,.48,surface);
  const iron=paint(0x424650,.64,.36),steel=paint(0x92979c,.68,.31),rim=paint(0x70695e,.54,.42);
  const rubber=paint(0x080c10,.05,.79),gold=paint(0xf8b328,.22,.46);
  const hot=plane.hot=paint(0x323640,.47,.49);
  const hull=bind(part(group,'Fuselage'),65,1.8,null,null,{retainCore:true,density:19,hitPoints:110});
  const skinRows=smoothSections([[-7.48,.065,.065],[-7.19,.166,.166],[-6.74,.286,.28],
    [-6.11,.45,.445],...crown.map(row=>row.slice(0,3)),[2.25,.737,.737],[4.22,.72,.722],[5.49,.681,.685],
    [6.45,.627,.638],[6.88,.591,.601]]).concat([[6.91,.01,.01]]);
  const body=loft(hull,black,skinRows.map(([z,x,y])=>[z,x,y]),48);
  openDeck(body,48,crown[0][0],crown.at(-1)[0],6);
  // Keep the panel grain at a constant length through the denser cockpit rings.
  const bodyUV=body.geometry.attributes.uv;
  for(let i=0;i<bodyUV.count;i++)bodyUV.setY(i,(skinRows[Math.floor(i/49)][0]+7.48)/14.39);
  sphere(hull,hot,0,0,-7.485,.086,.086,.094);
  tube(hull,rim,.091,-7.435,.053);
  for(const z of [-3.13,-1.22,2.25,4.22,5.49]){
    const [,w,h]=skinRows.find(r=>r[0]===z);
    loft(hull,iron,[[z-.009,w+.003,h+.003],[z+.009,w+.003,h+.003]],48);
  }
  const cap=plane.canopy=bind(part(group,'Canopy'),22,1.3,null,null,{density:10});
  const glass=paint(0x263e50,.46,.14);
  glass.side=T.DoubleSide;glass.forceSinglePass=true;
  glass.transparent=true;glass.opacity=.48;glass.depthWrite=false;
  const frame=paint(0x20232b,.52,.45);
  frame.side=T.DoubleSide;
  const seal=paint(0x080a0c,.15,.67);
  const cowl=paint(0x262933,.46,.47);
  cowl.side=T.DoubleSide;
  for(const s of [-1,1]){
    // Use identical vertices across the detachable hatch and the fixed
    // fairings. The two end hoops follow the six facets of the body.
    function sample(row,i){
      const arc=row[4],top=row[5]??arc/3,bottom=row[6]??arc*.75;
      if(row===crown[0]||row===crown.at(-1)){
        const k=Math.floor(i/4),a=roofPoint(row,s,arc*k/6),b=roofPoint(row,s,arc*(k+1)/6);
        return a.map((n,j)=>T.MathUtils.lerp(n,b[j],i/4-k));
      }
      const angle=i<=8?top*i/8:i<=18?T.MathUtils.lerp(top,bottom,(i-8)/10):T.MathUtils.lerp(bottom,arc,(i-18)/6);
      return roofPoint(row,s,angle);
    }
    function strip(o,m,first,last,start=0,end=24){
      const n=end-start;
      const g=patchGeometry(n,last-first,(u,v)=>{
        const row=crown[first+Math.round(v*(last-first))];
        return sample(row,start+Math.round(n*u));
      },s>0);
      const normal=g.attributes.normal;
      if(!start)for(let k=0;k<normal.count;k+=n+1){
        const y=normal.getY(k),z=normal.getZ(k),len=Math.hypot(y,z);
        normal.setXYZ(k,0,y/len,z/len);
      }
      mesh(o,g,m);
    }
    strip(hull,cowl,0,2);
    strip(cap,frame,2,3);
    strip(cap,frame,3,11,0,8);
    strip(cap,glass,3,11,8,18);
    strip(cap,frame,3,11,18,24);
    strip(cap,frame,11,13);
    strip(hull,cowl,13,crown.length-1);
    // Stationary pressure bulkheads and inner sills behind the removable shell.
    for(const i of [2,13]){
      mesh(hull,patchGeometry(24,1,(u,v)=>{
        const [x,y,z]=sample(crown[i],Math.round(24*u));
        return [x,T.MathUtils.lerp(.14,y-.002,v),z];
      },i===2?s<0:s>0),seal);
    }
    mesh(hull,patchGeometry(1,11,(u,v)=>{
      const [x,y,z]=sample(crown[2+Math.round(v*11)],24);
      return [T.MathUtils.lerp(s*.36,x,u),T.MathUtils.lerp(.39,y,u),z];
    },s>0),seal);
    const edge=r=>r[4],top=r=>r[5],bottom=r=>r[6];
    // Recessed gasket with a narrow metal retaining strip around each pane.
    const outline=[];
    for(let i=3;i<=11;i++)outline.push(roofPoint(crown[i],s,top(crown[i])));
    for(let i=11;i>=3;i--)outline.push(roofPoint(crown[i],s,bottom(crown[i])));
    for(let i=0;i<outline.length;i++){
      const a=outline[i],b=outline[(i+1)%outline.length];
      rod(cap,seal,a,b,.022);
      const lip=([x,y,z])=>[x+s*.013,y+.016,z-.006];
      rod(cap,iron,lip(a),lip(b),.007);
    }
    for(let i=2;i<13;i++){
      const a=roofPoint(crown[i],s,edge(crown[i]));
      const b=roofPoint(crown[i+1],s,edge(crown[i+1]));
      rod(hull,seal,a,b,.021);
      if(i===5||i===8||i===11)rod(cap,rim,a,b,.0225);
    }
  }
  mesh(hull,new T.CircleGeometry(.581,48),seal,0,0,-5.465);
  const motor=bind(part(group,'XLR-99',0,0,6.78),45,1.1,'propeller',1,{density:24});
  loft(motor,iron,[[0,.608,.615],[.199,.566,.574],[.21,.479,.48],[.064,.32,.32]]);
  loft(motor,rim,[[.14,.36,.36],[.35,.405,.405],[.76,.531,.531],[.76,.493,.493],[.18,.282,.282]],48);
  // Rolled exit lip, bell stiffeners and the aft face plumbing.
  for(const [z,r] of [[.274,.39],[.49,.45],[.696,.512],[.758,.512]]){
    mesh(motor,new T.TorusGeometry(r,z>.75?.018:.009,6,48),z>.75?steel:iron,0,0,z);
  }
  const throat=paint(0x100d12,.12,.58);
  throat.emissive.set(0xff7932);
  tube(motor,throat,.297,.194,.024);
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12,x=Math.sin(a),y=Math.cos(a);
    rod(motor,iron,[x*.412,y*.412,.35],[x*.526,y*.526,.73],.011);
    if(!(i%3))tube(motor,coal,.041,.201,.093,y*.535).position.x=x*.535;
  }
  plane.sides.push({engine:motor,nozzle:throat,nozzleZ:.77,s:0,spool:0,heat:0,surge:0,phase:0});
  // Two wedge tails: only the outboard rudders steer. Each fixed base
  // carries two split airbrakes on vertical hinge pins.
  const fin=bind(part(group,'Wedge fin'),24,1.4,'fin',1);
  const rudder=plane.rudder=bind(part(fin,'Rudder',0,1.39,5.63),15,1.1,'rudder',0);
  const lower=plane.lower=part(hull,'Jettisonable ventral tip',0,-1.23,5.63);
  const halfWidth=(front,z)=>.018+.0875*(z-front);
  function wedge(parent,y0,y1,z0,z1,end,pivot=0,inset=0){
    // Separate face normals keep the blunt trailing edge flat.
    const corners=[];
    for(const [y,start] of [[y0,z0],[y1,z1]]){
      const front=inset?5.91:start,w=halfWidth(start,end)-inset,tip=halfWidth(start,front)-inset;
      corners.push([-tip,y,front-pivot],[tip,y,front-pivot],[w,y,end-pivot],[-w,y,end-pivot]);
    }
    const p=[],uv=[];
    for(const [a,b,c,d] of [[0,1,2,3],[7,6,5,4],[0,4,5,1],[1,5,6,2],[2,6,7,3],[3,7,4,0]]){
      for(const i of [a,b,c,a,c,d])p.push(...corners[i]);
      uv.push(0,0,0,.32,.5,.32,0,0,.5,.32,.5,0);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.computeVertexNormals();mesh(parent,g,black);
  }
  wedge(fin,.49,1.388,3.04,3.97,5.93);
  wedge(rudder,.002,1.06,3.97,4.99,6.78,5.63);
  wedge(hull,-1.228,-.49,4.26,3.40,5.93);
  wedge(lower,-.79,-.002,5.08,4.26,6.78,5.63);
  for(const [parent,y0,y1,front0,front1] of [[fin,.55,1.383,3.10,3.97],[hull,-1.223,-.55,4.26,3.47]]){
    const y=(y0+y1)/2,h=y1-y0;
    wedge(parent,y0,y1,front0,front1,6.76,0,.048);
    for(const s of [-1,1]){
      const x=halfWidth((front0+front1)*.5,5.93);
      const brake=part(parent,(s<0?'Port':'Starboard')+' speed brake',s*x,y,5.93);
      const panel=box(brake,coal,0,0,.421,.043,h,.842);
      const p=panel.geometry.attributes.position;
      for(let j=0;j<p.count;j++){
        const front=p.getY(j)>0?front1:front0;
        p.setX(j,p.getX(j)+s*(halfWidth(front,p.getZ(j)+6.351)-x-.018));
      }
      panel.geometry.computeVertexNormals();
      for(let j=0;j<4;j++){
        const v=(j+.5)/4,dy=(v-.5)*h;
        const off=halfWidth(T.MathUtils.lerp(front0,front1,v),5.93)-x;
        rod(brake,iron,[s*(off+.011),dy,.068],[s*(off+.072),dy,.77],.009);
        rod(brake,rim,[s*(off-.053),dy,.04],[s*(off+.009),dy,.79],.017);
      }
      rod(brake,iron,[s*(halfWidth(front0,5.93)-x),-h/2,0],[s*(halfWidth(front1,5.93)-x),h/2,0],.025);
      plane.brakes.push({brake,s});
    }
  }
  const serial=decal(g=>{
    g.fillStyle='#ffbb27';g.fillRect(0,27,512,180);g.fillStyle='#14171d';
    g.font='bold italic 154px Arial';g.fillText('NASA',256,124,478);
    g.fillStyle='#ffe18e';g.font='bold 111px monospace';g.fillText('66670',256,320,456);
  });
  const star=insignia(),title=lettering('U.S. AIR FORCE'),usaf=lettering('USAF'),id=lettering('X-15','#ffd452');
  const escape=decal(g=>{
    g.fillStyle='#ffae18';g.beginPath();g.moveTo(6,23);g.lineTo(506,23);g.lineTo(256,487);g.fill();
    g.fillStyle='#191920';g.font='bold 98px Arial';g.fillText('EJECT',256,136,319);
  });
  const vents=decal(g=>{
    g.fillStyle='#090c0e';
    for(let i=0;i<9;i++)g.fillRect(12+i*55,102,31,309);
    g.strokeStyle='#93938e';g.lineWidth=7;g.strokeRect(4,77,504,358);
  });
  const puff=new T.MeshBasicMaterial({color:0xc2e8ff,transparent:true,opacity:.38,depthWrite:false,blending:T.AdditiveBlending});
  for(const s of [-1,1]){
    const side=s<0?'Port':'Starboard';
    const badge=patchGeometry(2,2,(u,v)=>{
      const y=.18+.86*v,z=5.94-s*(u-.5)*1.32;
      const front=3.97+1.02*(y-.002)/1.058;
      return [s*(halfWidth(front,z)+.003),y,z-5.63];
    });
    mesh(rudder,badge,serial);
    // Panel lettering and vent grilles wrap the curved cheek fairings.
    const fair=part(hull,side+' equipment tunnel',s*.645,0,0);
    const tunnel=smoothSections([[-4.08,.028,.034],[-3.44,.191,.21],[-2.7,.244,.268],[1.5,.25,.291],
      [3.87,.234,.266],[5.72,.194,.218],[6.51,.068,.094],[6.63,.02,.02]]);
    loft(fair,coal,tunnel,36);
    function wrap(o,m,rows,z,w,h,cy=0){
      const g=patchGeometry(16,12,(u,v)=>{
        const at=z-s*(u-.5)*w,y=cy+h*(v-.5);
        const j=rows.findIndex(row=>row[0]>=at),a=rows[j-1],b=rows[j];
        const f=(at-a[0])/(b[0]-a[0]);
        const rx=T.MathUtils.lerp(a[1],b[1],f),ry=T.MathUtils.lerp(a[2],b[2],f);
        return [s*(rx*Math.sqrt(Math.max(0,1-(y/ry)**2))+.002),y,at];
      });
      mesh(o,g,m);
    }
    wrap(hull,id,skinRows,-4.59,.55,.31,.173);
    wrap(hull,escape,skinRows,-4.02,.185,.17,.247);
    wrap(fair,title,tunnel,-1.62,1.98,.424);
    wrap(fair,star,tunnel,3.98,.827,.597);
    wrap(fair,vents,tunnel,3.17,.348,.174);
    wrap(fair,vents,tunnel,5.27,.428,.182);
    for(const dir of [-1,1])for(let i=3;i<15;i++){
      const seam=([z,w,h])=>[s*w*.87,dir*h*.5,z];
      rod(fair,iron,seam(tunnel[i]),seam(tunnel[i+1]),.008);
    }
    for(const [z,r] of [[-6.39,.38],[-6.23,.422]]){
      // Flush RCS sockets on the nose and a narrow machined collar.
      for(const [mat,size,d] of [[iron,.058,.003],[rubber,.044,.011]]){
        mesh(hull,new T.CylinderGeometry(size,size,.012,16),mat,s*(r+d),0,z)
          .quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(s,0,-.26).normalize());
        mesh(hull,new T.CylinderGeometry(size,size,.012,16),mat,0,s*(r-.005+d),z)
          .rotateX(-s*.255);
      }
    }
    const wing=bind(part(group,side+' wing'),20,1.75,'wing'+side,1);
    // The aft spar and the rounded flap nose share a straight hinge.
    const sections=wingRoot([[.58,0,-1.02,2.13,.14],[1.06,0,-.83,2.13,.115],
      [3.31,.026,.32,2.13,.055],[3.4,.026,.4,2.13,.04]],.65,1.39,.26,.18);
    const wingSkin=foil(wing,black,s,sections);
    rod(wing,hot,[s*.85,0,-.918],[s*1.06,0,-.83],.019);
    rod(wing,hot,[s*1.06,0,-.83],[s*3.31,.026,.32],.015);
    const flap=bind(part(wing,side+' flap',s*.889,0,2.119),12,1.42,'flap'+side,0);
    hingedFoil(flap,coal,s,[[0,0,0,.526,.049],[2.491,.026,0,.476,.028]]);
    rod(wing,iron,[s*.88,0,2.123],[s*3.385,.026,2.123],.016);
    const tip=part(wing,side+' RCS',s*3.376,.024,1.27);
    plane[s<0?'tipL':'tipR']=tip;
    // A continuous heat-resistant edge and an inset identification band.
    loft(tip,iron,[[-.893,.002,.003],[-.849,.032,.038],[-.62,.038,.045],
      [.19,.037,.041],[.78,.029,.031],[.855,.005,.011]],16);
    loft(tip,gold,[[-.637,.038,.046],[-.524,.04,.046]],16);
    for(const dir of [-1,1]){
      mesh(tip,new T.CylinderGeometry(.082,.082,.026,16),iron,-s*.079,dir*.045,0);
      mesh(tip,new T.CylinderGeometry(.059,.059,.013,16),rubber,-s*.079,dir*.058,0);
      mesh(tip,new T.TorusGeometry(.065,.006,5,20),rim,-s*.079,dir*.063,0).rotation.x=Math.PI/2;
    }
    // Project the insignia onto the exact triangles of the upper skin.
    // No flat card hovering above the tapered outer wing.
    const marking=wingSkin.geometry.clone(),p=marking.attributes.position;
    for(let i=0;i<p.count;i++){
      const u=.5-s*(p.getX(i)-s*2.15)/1.45,v=.5+s*(p.getZ(i)-1.04)/1.34;
      marking.attributes.uv.setXY(i,u,v);
    }
    const idx=marking.index.array;
    // Mirroring reverses index order. Select by foil sample, excluding caps.
    const top=[];
    for(let i=0;i<idx.length;i+=3){
      const face=[idx[i],idx[i+1],idx[i+2]];
      if(face.every(k=>k<sections.length*19&&k%19<=9))top.push(...face);
    }
    marking.setIndex(top);
    mesh(wing,marking,s<0?star:usaf);
    const tail=bind(part(group,side+' stabilator',0,.011,5.51),16,1.3,'stabilizer'+side,1);
    foil(tail,black,s,[[.51,0,-1.36,1.12,.119],[2.54,-.48,.04,1.42,.056],[2.62,-.51,.14,1.42,.038]]);
    rod(tail,hot,[s*.83,-.076,-1.14],[s*2.535,-.48,.04],.012);
    rod(tail,iron,[s*.56,0,0],[s*.96,-.065,0],.097);
    const leg=part(hull,side+' skid',s*.73,-.41,3.72);
    rod(leg,iron,[-s*.16,.038,.06],[0,0,.027],.081);
    rod(leg,iron,[0,0,.02],[s*.036,-.58,.29],.073);
    rod(leg,steel,[0,0,0],[s*.06,-1,.48],.06);
    rod(leg,iron,[-s*.16,.038,.88],[0,0,.88],.06);
    rod(leg,iron,[0,0,.88],[s*.06,-.99,.48],.041);
    box(leg,rim,s*.06,-1.013,.48,.158,.094,1.24);
    rod(leg,steel,[s*.06,-.99,-.12],[s*.06,-.89,-.29],.052);
    plane.legs.push(leg);
    plane.wings.push({s,tail,flap});
    const pod=new T.Group();tip.add(pod);
    for(const dir of [-1,1]){
      const jet=mesh(pod,new T.ConeGeometry(.102,.64,9),puff,0,dir*.346,0);
      jet.userData.separateCollider=true;
      jet.castShadow=jet.receiveShadow=jet.visible=false;
      jet.rotation.z=dir>0?Math.PI:0;
      plane.jets.push({jet,s,dir});
    }
  }
  const nose=part(hull,'Nose gear',0,-.412,-4.8);
  rod(nose,iron,[0,0,0],[0,-.543,0],.074);
  rod(nose,rim,[0,-.525,0],[0,-.57,0],.081);
  rod(nose,steel,[0,0,0],[0,-.855,0],.052);
  rod(nose,iron,[0,0,.52],[0,-.67,0],.032);
  for(const s of [-1,1]){
    rod(nose,iron,[0,-.594,0],[s*.15,-.817,0],.024);
    mesh(nose,new T.CylinderGeometry(.206,.206,.104,20),rubber,s*.085,-.842,0).rotateZ(Math.PI/2);
    mesh(nose,new T.CylinderGeometry(.113,.113,.108,20),steel,s*.085,-.842,0).rotateZ(Math.PI/2);
  }
  plane.legs.push(nose);
  finish();
  updatePlaneVisual(plane);
  return plane;
}

export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const motor=plane.sides[0],time=p.time||0;
  const power=!p.crashed&&motor.engine.parent===plane.group?p.enginePower||0:0;
  motor.surge=Math.abs(motor.spool-power);
  motor.spool=power;
  motor.heat=power*(.92+.08*Math.sin(73*time));
  motor.nozzle.emissiveIntensity=motor.heat*13;
  plane.hot.emissive.setRGB(1,.125,.02).multiplyScalar(Math.max(0,(p.heat||0)-.46)*1.6);
  const down=p.gearTransit||0;
  plane.lower.visible=!p.gearDown;
  plane.lower.scale.setScalar(plane.lower.visible?1:.001);
  for(const leg of plane.legs){
    leg.visible=down>.01;
    // Collision bounds also traverse stowed assemblies.
    leg.scale.setScalar(leg.visible?1:.001);
    leg.rotation.x=-(1-down)*1.57;
  }
  for(const {tail,flap,s} of plane.wings){
    tail.rotation.x=p.attached?0:-.29*(input.pitchSm||0)-s*.24*(input.rollSm||0);
    flap.quaternion.setFromAxisAngle(flap.hingeAxis,.58*(p.flapTransit||0));
  }
  for(const {brake,s} of plane.brakes)brake.rotation.y=s*(p.brakes||0)*.61;
  for(const {jet,s,dir} of plane.jets){
    jet.visible=!p.crashed&&p.rcs>.3&&s*dir*(input.rollSm||0)>.16&&Math.sin(time*28)>-.36;
  }
  plane.rudder.rotation.y=(input.yawSm||0)*.23;
  plane.lower.rotation.y=plane.rudder.rotation.y;
  plane.mission?.update(p,power,dt);
}

// Isolate the carrier and the exhaust from aircraft collision and fracture.
export function mission(scene,plane){
  const carrier=buildCarrier(),{group}=carrier;
  const cruise={enginePower:.74,airspeed:224,time:0,gLoad:1,isJet:true};
  const neutral={};
  group.traverse(o=>{o.castShadow=false;});
  scene.add(group);

  // A camera-facing section through the jet integrates the bright core and
  // translucent shear layer together. All distances in this shader are local.
  const mat=new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    uniforms:{clock:{value:0},power:{value:0},thin:{value:0},start:{value:0}},
    vertexShader:`
      varying vec2 v;varying float eyeFade;
      uniform float thin,power;
      void main(){
        v=uv;
        float z=uv.y;
        vec3 axis=mat3(modelViewMatrix)*vec3(0.,0.,1.);
        vec4 end=modelViewMatrix*vec4(0.,0.,7.53,1.);
        vec3 side=cross(axis,end.xyz);
        side=dot(side,side)<.00001?vec3(1.,0.,0.):normalize(side);
        end.xyz+=axis*z*(23.+7.*thin)*(.30+.70*power);
        // Avoid a full-screen flash when the chase camera crosses the plume.
        eyeFade=smoothstep(.7,5.8,-end.z);
        end.xyz+=side*(uv.x*2.-1.)*(1.55+z*(3.7+thin*2.7));
        gl_Position=projectionMatrix*end;
      }`,
    fragmentShader:`
      uniform float clock,power,thin,start;
      varying vec2 v;varying float eyeFade;
      float hash(vec2 p){
        vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
        h+=dot(h,h.yzx+33.33);
        return fract((h.x+h.y)*h.z);
      }
      float noise2(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y)-.5;
      }
      void main(){
        float z=v.y,x=2.*v.x-1.;
        vec2 p=vec2(5.*x,14.*z-clock*8.);
        float eddy=noise2(p);
        float n=eddy+.54*noise2(p*2.7+eddy*1.6)+.26*noise2(p*6.4+clock);
        float r=abs(x+(.018+.15*z)*n+.09*z*noise2(p.yy*.38));
        float cell=.5+.5*cos(62.*sqrt(z+.012)+2.*n*z);
        float width=(.225+.042*cell+.044*n)/(1.+2.8*z);
        float core=exp(-r*r/(width*width)-9.8*z)*(6.+5.*cell*cell);
        float rim=exp(-r*r*(13.+14.*z)-4.5*z)*(1.65+1.2*n);
        float wake=exp(-r*r*5.8-3.1*z)*(.38+.45*n);
        vec3 c=vec3(1.,.79,.44)*core+vec3(1.,.21,.04)*rim+vec3(1.,.28,.14)*wake;
        // Fade every layer before the mesh bounds, including the outer bloom.
        float edge=mix(.32,.98,smoothstep(0.,.09,z));
        float fade=(1.-smoothstep(.48,.97,z+.055*n))*(1.-smoothstep(.66*edge,edge,abs(x)));
        gl_FragColor=vec4(c*(1.+start*2.4),power*eyeFade*fade);
      }`
  });
  const jet=new T.Mesh(new T.PlaneGeometry(1,1,1,48),mat);
  const mount=new T.Group();
  scene.add(mount);mount.add(jet);
  jet.frustumCulled=false;
  const halo=new T.Sprite(new T.SpriteMaterial({map:flareMap(),color:0xff9a57,transparent:true,
    blending:T.AdditiveBlending,depthWrite:false}));
  halo.position.z=7.68;mount.add(halo);
  const heat={left:new T.Vector4(),right:new T.Vector4(),params:new T.Vector4()};
  const a=new T.Vector3(),b=new T.Vector3();
  plane.projectHeat=(camera,p)=>{
    if(!jet.visible||!p.lit)return null;
    a.set(0,0,7.53).applyQuaternion(p.quat).add(p.pos).applyMatrix4(camera.matrixWorldInverse);
    b.set(0,0,21).applyQuaternion(p.quat).add(p.pos).applyMatrix4(camera.matrixWorldInverse);
    const depth=-a.z;
    if(depth<.6||depth>240||b.z>-.25)return null;
    a.applyMatrix4(camera.projectionMatrix);b.applyMatrix4(camera.projectionMatrix);
    heat.left.set(.5+.5*a.x,.5+.5*a.y,.5*(b.x-a.x),.5*(b.y-a.y));
    heat.right.copy(heat.left);
    heat.params.set(.8*camera.projectionMatrix.elements[5]/depth,.82*p.enginePower,p.time,depth-.03);
    return heat;
  };
  // The condensation collar exists only near Mach 1. Thermal wakes follow
  // the nose and leading edges on entry and die as the skin cools.
  const flow=new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    uniforms:{clock:{value:0},vapor:{value:0},heat:{value:0}},
    vertexShader:`
      varying vec2 v;varying float facing;
      void main(){
        v=uv;
        vec4 pt=modelViewMatrix*vec4(position,1.);
        facing=abs(dot(normalize(pt.xyz),normalMatrix*normal));
        gl_Position=projectionMatrix*pt;
      }`,
    fragmentShader:`
      uniform float clock,vapor,heat;
      varying vec2 v;varying float facing;
      void main(){
        float t=clock,y=v.y,x=v.x*6.283185;
        float eddy=.5+.3*sin(24.*x+sin(4.*x+t*8.)+32.*y-28.*t)+.2*sin(57.*x+72.*y-39.*t);
        float front=smoothstep(.02,.17,y)*(1.-smoothstep(.18,.95,y+.18*eddy));
        vec3 cloud=vec3(.72,.84,1.)*vapor*front*(.38+.45*eddy);
        float streak=pow(eddy,3.)+pow(.5+.5*sin(9.*x+3.*y-t*3.),8.)*.68;
        vec3 fire=mix(vec3(1.,.42,.09),vec3(.95,.055,.01),smoothstep(.06,.61,y));
        fire*=heat*(.57+2.35*streak)*smoothstep(0.,.07,y)*pow(1.-y,2.);
        gl_FragColor=vec4(cloud+fire,.24+.76*pow(1.-clamp(facing,0.,1.),2.));
      }`
  });
  const collar=new T.Mesh(new T.CylinderGeometry(4.6,.71,5.1,42,1,true),flow);
  collar.rotation.x=Math.PI/2;collar.position.z=1.98;mount.add(collar);
  const burn=flow.clone();burn.uniforms.clock=flow.uniforms.clock;
  const wakes=new T.Group();mount.add(wakes);
  for(const s of [-1,0,1]){
    const trail=new T.Mesh(new T.CylinderGeometry(s?1.18:2.48,s?.047:.079,s?10:17,36,1,true),burn);
    trail.position.set(s*3.35,0,s?5.33:.83);
    trail.rotation.x=Math.PI/2;wakes.add(trail);
  }


  const initial=new T.Vector3(),rot=new T.Quaternion(),offset=new T.Vector3();
  return {group,carrier,update(p,power,dt){
    if(p.attached){
      initial.copy(p.pos);
      rot.copy(p.quat);
    }
    const t=p.attached?0:p.releaseTime;
    // Let the aircraft recede to a few pixels before culling.
    group.visible=t<50;
    if(group.visible){
      cruise.time=p.time;
      cruise.gLoad=1+.08*Math.exp(-t*1.25)*Math.sin(t*5);
      updateCarrier(carrier,neutral,cruise,dt);
      group.position.copy(initial).add(offset.set(-5.14-1.1*t*t,1.87+.22*t*t,-224*t+.74).applyQuaternion(rot));
      group.quaternion.copy(rot);
      group.rotateY(Math.min(.48,t*.0098));
      group.rotateZ(Math.min(.27,t*.033));
    }
    mount.position.copy(p.pos);mount.quaternion.copy(p.quat);
    const flash=p.lit?Math.exp(-Math.abs(t-.94)*8):0;
    const warm=p.attached&&p.time<.12;
    jet.visible=halo.visible=power>.002||warm;
    halo.scale.setScalar(4.5+3.*power+flash*6.6+.17*Math.sin(p.time*71));
    halo.material.opacity=Math.min(1,power*(.78+flash));
    mat.uniforms.start.value=flash;
    const vapor=Math.max(0,1-Math.abs(p.mach-1)/.115)*(1-p.rcs);
    flow.uniforms.clock.value=p.time;
    flow.uniforms.vapor.value=vapor;
    collar.visible=warm||vapor>.001&&!p.crashed;
    const entry=T.MathUtils.smoothstep(p.heat,.27,1.15)*T.MathUtils.smoothstep(p.mach,1.6,4.2);
    burn.uniforms.heat.value=entry;
    wakes.visible=warm||!p.crashed&&entry>.002;
    mat.uniforms.clock.value=p.time;
    mat.uniforms.power.value=power;
    mat.uniforms.thin.value=T.MathUtils.smoothstep(p.pos.y,17000,55000);
  }};
}

export async function preview(canvas){
  const plane=await loadPlane();
  if(!canvas.isConnected)return;
  const scene=new T.Scene(),eye=new T.OrthographicCamera(-7.65,7.65,4.32,-4.32,.1,40);
  eye.position.set(-16,9,-11);eye.lookAt(0,0,0);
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
