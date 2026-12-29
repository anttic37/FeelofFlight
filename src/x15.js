import * as T from 'three';
import {buildCarrier,updatePlaneVisual as updateCarrier} from './b52.js';
import {assembly,paint,skin,decal,insignia,updateSkin} from './aircraft-art.js';
import {openDeck} from './cockpit.js';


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
  const {part,bind,mesh,box,loft,tube,rod,sphere,foil,finish}=assembly(plane);
  const surface=skin();
  plane.sheetLoad=surface.userData.load;
  const black=paint(0x252933,.47,.44,surface),coal=paint(0x161b23,.36,.48,surface);
  const iron=paint(0x424650,.64,.36),steel=paint(0x92979c,.68,.31),rim=paint(0x70695e,.54,.42);
  const rubber=paint(0x080c10,.05,.79),gold=paint(0xf8b328,.22,.46);
  const hot=plane.hot=paint(0x323640,.47,.49);
  const hull=bind(part(group,'Fuselage'),65,1.8,null,null,{retainCore:true,density:19,hitPoints:110});
  const body=loft(hull,black,[[-7.48,.065,.065],[-7.19,.166,.166],[-6.74,.286,.28],
    [-6.11,.45,.445],[-5.48,.592,.589],[-4.82,.673,.668],[-4.17,.71,.704],[-3.46,.717,.716],
    [-2.2,.733,.73],[.1,.737,.736],[2.25,.737,.737],[4.22,.72,.722],[5.49,.681,.685],
    [6.45,.627,.638],[6.88,.591,.601],[6.91,.01,.01]],40);
  openDeck(body,40,-5.48,-3.46,6);
  sphere(hull,hot,0,0,-7.485,.086,.086,.094);
  tube(hull,rim,.091,-7.435,.053);
  loft(hull,coal,[[-3.56,.52,.52,.595],[-2.84,.49,.42,.615],[-1.88,.39,.272,.66],[.12,.245,.144,.664],[2.9,.05,.035,.68]]);
  for(const z of [-3.1,-.44,2.25,4.2]){
    const r=z>4?.724:.738;
    loft(hull,iron,[[z-.017,r,r],[z+.017,r,r]]);
  }
  const cap=plane.canopy=bind(part(group,'Canopy'),22,1.3,null,null,{density:10});
  const glass=paint(0x28455d,.43,.105);
  glass.side=T.DoubleSide;
  glass.forceSinglePass=true;
  glass.transparent=true;glass.opacity=.61;glass.depthWrite=false;
  const hood=loft(cap,glass,[[-5.65,.18,.112,.467],[-5.32,.42,.344,.522],
    [-4.84,.519,.553,.581],[-4.24,.551,.594,.6],[-3.61,.527,.528,.59]],32);
  openDeck(hood,32,-6,-3,8,true);
  const frame=paint(0x12161a,.35,.53);
  frame.side=T.DoubleSide;
  for(const [z,y,w,h,d] of [[-5.31,.522,.433,.351,.07],[-4.84,.581,.53,.564,.052],[-3.88,.6,.556,.59,.65]]){
    const arch=loft(cap,frame,[[z-d*.5,w,h,y],[z+d*.5,w*.976,h*.97,y]],32);
    openDeck(arch,32,-6,-3,8,true);
  }
  rod(cap,iron,[0,.565,-5.65],[0,1.157,-4.84],.033);
  rod(cap,coal,[0,1.157,-4.84],[0,1.2,-4.19],.06);
  const motor=bind(part(group,'XLR-99',0,0,6.78),45,1.1,'propeller',1,{density:24});
  loft(motor,iron,[[0,.608,.615],[.199,.566,.574],[.21,.479,.48],[.064,.32,.32]]);
  loft(motor,rim,[[.14,.36,.36],[.35,.405,.405],[.76,.531,.531],[.76,.493,.493],[.18,.282,.282]]);
  const throat=paint(0x100d12,.12,.58);
  throat.emissive.set(0xff7932);
  tube(motor,throat,.297,.194,.024);
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12,x=Math.sin(a),y=Math.cos(a);
    rod(motor,iron,[x*.412,y*.412,.35],[x*.526,y*.526,.73],.011);
    if(!(i%3))tube(motor,coal,.041,.201,.093,y*.535).position.x=x*.535;
  }
  plane.sides.push({engine:motor,nozzle:throat,nozzleZ:.77,s:0,spool:0,heat:0,surge:0,phase:0});
  const fin=bind(part(group,'Wedge fin',0,.47,3.54),24,1.4,'fin',1);
  fin.rotation.z=Math.PI/2;
  foil(fin,black,1,[[0,0,-.52,2.52,.245],[.52,0,.24,2.52,.214],[1.97,0,1.33,2.52,.128]]);
  const rudder=plane.rudder=bind(part(fin,'Rudder',.19,0,2.49),15,1.1,'rudder',0);
  foil(rudder,coal,1,[[0,0,0,.76,.197],[1.78,0,0,.76,.112]]);
  const lower=plane.lower=part(hull,'Jettisonable ventral tip',0,-.56,4.25);
  lower.rotation.z=-Math.PI/2;
  foil(lower,black,1,[[0,0,-.64,2.48,.22],[1.46,0,.83,2.48,.109]]);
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
    const mark=(o,m,x,y,z,w,h)=>mesh(o,new T.PlaneGeometry(w,h),m,s*x,y,z).rotateY(s*Math.PI/2);
    const badge=mesh(fin,new T.PlaneGeometry(1.025,.888),serial,1.444,-s*.164,1.993);
    badge.rotation.set(0,0,-Math.PI/2);
    badge.rotateY(s*Math.PI/2);
    mark(cap,escape,.517,.766,-3.93,.159,.14);
    mark(hull,id,.718,.026,-4.21,.56,.45);
    mark(hull,vents,.892,.008,2.88,.372,.194);
    mark(hull,vents,.844,.017,5.27,.428,.182);
    rod(cap,iron,[s*.227,.811,-5.31],[s*.318,1.04,-4.85],.025);
    rod(cap,coal,[s*.318,1.04,-4.85],[s*.33,1.069,-4.1],.044);
    rod(cap,iron,[s*.548,.609,-4.87],[s*.564,.601,-3.65],.022);
    // Heat-resistant sill strips, latch tabs and the raised tunnel seams.
    for(const z of [-4.94,-4.59,-4.17,-3.77])box(cap,rim,s*.548,.547,z,.052,.059,.12);
    rod(hull,iron,[s*.853,-.127,-2.62],[s*.834,-.132,3.8],.012);
    rod(hull,iron,[s*.854,.127,-2.62],[s*.833,.132,3.8],.012);
    for(const z of [-2.62,-.13,1.84,4.59]){
      const x=z>4?.862:.896;
      rod(hull,iron,[s*(x-.027),.095,z],[s*x,0,z],.011);
      rod(hull,iron,[s*x,0,z],[s*(x-.027),-.095,z],.011);
    }
    mark(hull,title,.899,.014,-1.41,2.19,.58);
    mark(hull,star,.886,.02,3.58,1.014,.94);
    const fair=part(hull,side+' equipment tunnel',s*.645,0,0);
    loft(fair,coal,[[-4.08,.028,.034],[-3.44,.191,.21],[-2.7,.244,.268],[1.5,.25,.291],
      [3.87,.234,.266],[5.72,.194,.218],[6.51,.068,.094],[6.63,.02,.02]],14);
    rod(hull,iron,[s*.823,.103,-3.44],[s*.866,.136,-2.74],.014);
    rod(cap,coal,[s*.393,.482,-5.45],[s*.552,.54,-4.06],.054);
    rod(hull,gold,[s*.622,.316,-4.64],[s*.656,.32,-3.87],.018);
    for(const z of [-6.39,-6.27]){
      const x=.385+(z+6.39)*.26;
      sphere(hull,rubber,x*s,0,z,.026,.057,.055);
      sphere(hull,rubber,0,x,z,.053,.025,.054);
    }
    const wing=bind(part(group,side+' wing'),20,1.75,'wing'+side,1);
    foil(wing,black,s,[[.58,0,-1.02,2.13,.14],[1.06,0,-.83,2.137,.115],
      [3.31,.026,.32,2.21,.055],[3.4,.026,.4,2.21,.04]]);
    rod(wing,hot,[s*.826,0,-.925],[s*3.376,.026,.37],.021);
    const flap=bind(part(wing,side+' flap',s*.86,0,2.106),12,1.42,'flap'+side,0);
    foil(flap,coal,s,[[0,0,0,.554,.044],[2.54,.026,.07,.513,.027]]);
    const tip=part(wing,side+' RCS',s*3.376,.024,1.27);
    plane[s<0?'tipL':'tipR']=tip;
    box(tip,iron,0,0,0,.062,.105,1.77);
    box(tip,gold,0,0,-.571,.084,.114,.117);
    const decal=mesh(wing,new T.PlaneGeometry(1.43,1.37),s<0?star:usaf,s*2.15,.115,1.04);
    decal.rotation.set(-Math.PI/2,0,s>0?Math.PI:0);
    const tail=bind(part(group,side+' stabilator',0,.011,5.51),16,1.3,'stabilizer'+side,1);
    foil(tail,black,s,[[.51,0,-1.36,1.12,.119],[2.54,-.48,.04,1.42,.056],[2.62,-.51,.14,1.42,.038]]);
    const brake=part(rudder,side+' speed brake',.13,-s*.145,.03);
    box(brake,iron,.742,0,.34,1.48,.047,.672);
    for(let i=0;i<6;i++){
      box(brake,rubber,.16+i*.23,-s*.028,.34,.03,.012,.48);
      box(brake,rim,.16+i*.23,s*.033,.34,.027,.02,.572);
    }
    rod(brake,steel,[.116,s*.049,.072],[1.386,s*.049,.072],.022);
    plane.brakes.push({brake,s});
    const leg=part(hull,side+' skid',s*.73,-.41,3.72);
    rod(leg,steel,[0,0,0],[s*.06,-1,.48],.06);
    rod(leg,iron,[0,0,.88],[s*.06,-.93,.48],.041);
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
  rod(nose,steel,[0,0,0],[0,-.855,0],.052);
  rod(nose,iron,[0,0,.52],[0,-.67,0],.032);
  for(const s of [-1,1]){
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
    leg.visible=down>.01;leg.scale.setScalar(Math.max(.001,down));
    leg.rotation.x=(1-down)*1.26;
  }
  for(const {tail,flap,s} of plane.wings){
    tail.rotation.x=p.attached?0:-.29*(input.pitchSm||0)-s*.24*(input.rollSm||0);
    flap.rotation.x=.58*(p.flapTransit||0);
  }
  for(const {brake,s} of plane.brakes)brake.rotation.x=s*(p.brakes||0)*.81;
  for(const {jet,s,dir} of plane.jets){
    jet.visible=!p.crashed&&p.rcs>.3&&s*dir*(input.rollSm||0)>.16&&Math.sin(time*28)>-.36;
  }
  plane.rudder.rotation.x=(input.yawSm||0)*.34;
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
