import * as T from 'three';
import {assembly,paint,decal,skin,rings} from './aircraft-art.js';
import {radius,mainRPM,tailRPM,skidHeight} from './rotor-flight.js';

const tau=2*Math.PI;
export const contact={
  main:[.755,-skidHeight,-.86],tail:[0,-skidHeight,.78],bellyHeight:.744,
  mainPort:[-.755,-skidHeight,-.86],mainStarboard:[.755,-skidHeight,-.86],
  mainHalfTrack:.755,
  supportPoints:{
    mainPort:[[-.755,-skidHeight,-.86],[-.755,-skidHeight,.78]],
    mainStarboard:[[.755,-skidHeight,-.86],[.755,-skidHeight,.78]],
    tail:[[0,-skidHeight,.78]],
  },
};

// Two finite exposure arcs. Four-component vertex colours fade both
// edges and the tips. There is no full disc to shimmer edge-on.
function exposure(r,tail){
  const pos=[],colour=[],indices=[];
  const bands=[.09,.135,.28,.66,.868,.88,.90,.911,.933,.946,.986,1];
  const steps=24,arc=tail?1.38:.58;
  for(const s of [-1,1]){
    for(let i=0;i<bands.length;i++){
      const d=bands[i],c=new T.Color(d>.94?0xff963a:d>=.88&&d<=.90?0xd4d7cf:0x273440);
      for(let j=0;j<=steps;j++){
        const u=(j/steps)*2-1;
        const a=u*arc*(1+.35*(1-d));
        const alpha=(tail?.20:.24)*Math.pow(1-u*u,2)*
          Math.min(1,(1-d)*68,(d-.09)*24)*(.55+.35/(d+.14));
        const k=pos.length/3,prev=k-steps-1;
        pos.push(s*d*r*Math.cos(a),0,s*d*r*Math.sin(a));
        colour.push(c.r,c.g,c.b,alpha);
        if(i&&j)indices.push(prev-1,prev,k,prev-1,k,k-1);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colour,4));
  geo.setIndex(indices);geo.computeVertexNormals();
  const disc=new T.Mesh(geo,new T.MeshBasicMaterial({transparent:true,
    vertexColors:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}));
  disc.name='Rotor sweep';
  disc.visible=false;
  disc.userData.separateCollider=true;
  return disc;
}

// Cross sections run from the keel to the cockpit rim. Generate both
// the painted bands and the rubber gasket directly on the same form.
function bowl(rows,inside=false){
  return rings(rows,64,([y,w,k,front,back],a)=>{
    const c=Math.cos(a);
    return [w*Math.sin(a),y,k-c*(c>0?front:back)];
  },!inside);
}
function glazing(){
  const m=paint(0x739bb6,.21,.115);
  m.transparent=true;m.opacity=.18;m.depthWrite=false;m.side=T.DoubleSide;
  m.forceSinglePass=true;
  const compile=m.onBeforeCompile;
  m.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float grazing = 1.0-abs(dot(normal,normalize(vViewPosition)));
      diffuseColor.a = .105+.47*pow(clamp(grazing,0.,1.),2.)+
        .21*smoothstep(.35,1.3,length(reflectedLight.directSpecular));
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>'xe-glazing-v2';
  return m;
}

export async function loadPlane(){
  const group=new T.Group();
  group.name='Mosquito XE285';
  const plane={group,manifest:{revision:group.name},collisionParts:[],breakawayParts:[],
    exhaustPorts:[],flexMeshes:[],groundContact:contact};
  const {part,bind,mesh,rod,box,tube,sphere,loft,foil,finish}=assembly(plane);
  const orange=paint(0xff5916,.25,.26),ivory=paint(0xfff3cf,.19,.3);
  const midnight=paint(0x152635,.4,.32),rubber=paint(0x171d22,.09,.69);
  const aluminium=paint(0xbec9d0,.67,.29),iron=paint(0x525d67,.66,.42);
  const carbon=paint(0x38414a,.38,.43,skin());
  const glass=glazing();
  const pod=bind(part(group,'Composite fuselage'),24,.72,null,null,{retainCore:true,density:16});
  const screen=bind(part(group,'Bubble windshield'),7,.45);
  const engine=bind(part(group,'Inntec 800'),17,.62);
  const tail=bind(part(group,'Tail boom'),13,.79,'fin',1);
  const label=decal(g=>{
    g.fillStyle='#fffbeb';g.font='italic 900 126px Arial';g.fillText('XE285',256,248);
    g.fillStyle='#ffac51';g.font='bold 54px Arial';g.fillText('M O S Q U I T O',256,352);
  });
  const rail=(o,m,points,r)=>mesh(o,new T.TubeGeometry(
    new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),Math.max(14,points.length*3),r,8,false),m);
  // Hollow composite pod. The windshield and tub share the forward lip.
  const rim=[-.29,.48,-.754,.795,1.377];
  const base=[[-.756,.015,-.487,.051,.056],[-.747,.127,-.483,.412,.45],
    [-.72,.218,-.491,.548,.68],[-.668,.304,-.532,.662,.869],
    [-.59,.374,-.619,.732,1.05],[-.505,.425,-.691,.761,1.203],
    [-.433,.452,-.721,.792,1.273],[-.382,.469,-.739,.8,1.326],
    [-.334,.477,-.749,.797,1.362],rim];
  const shell=bowl(base);
  const paintwork=[orange,orange,orange,orange,orange,midnight,midnight,ivory,orange];
  // Split by material before batching so the crash fragments keep their colour.
  for(const mat of [orange,midnight,ivory]){
    const g=shell.clone(),faces=[];
    paintwork.forEach((m,j)=>{
      // rings reverses the winding of the whole index buffer for this shell.
      const offset=(paintwork.length-1-j)*384;
      if(m===mat)faces.push(...shell.index.array.slice(offset,offset+384));
    });
    g.setIndex(faces);mesh(pod,g,mat);
  }
  const liner=paint(0x19232b,.09,.78);
  const well=bowl([[-.687,.002,-.56,.002,.002],[-.679,.202,-.532,.545,.663],
    [-.617,.301,-.58,.672,.88],[-.548,.351,-.625,.706,1.003],
    [-.432,.411,-.707,.757,1.215],[-.335,.445,-.749,.77,1.301],
    [-.293,.454,-.754,.769,1.35],rim],true);
  mesh(pod,well,liner);
  const lip=[];
  for(let i=0;i<=64;i++)lip.push(new T.Vector3().fromBufferAttribute(shell.attributes.position,9*65+i).toArray());
  rail(pod,orange,lip,.022);
  rail(screen,rubber,lip.slice(48).concat(lip.slice(1,17)),.012);
  // A solid bulkhead closes the gearbox fairing behind the seat.
  sphere(pod,midnight,0,.068,.04,.404,.601,.07);
  loft(pod,midnight,[[-.007,.375,.592,.073],[.043,.455,.655,.079],[.213,.441,.686,.084],
    [.356,.403,.615,.108],[.501,.31,.492,.148],[.593,.185,.318,.188],[.625,.01,.054,.191]],36);
  loft(pod,orange,[[-.632,.024,.021,.748],[-.535,.248,.055,.749],[-.313,.345,.098,.727],
    [.09,.356,.128,.704],[.246,.307,.124,.689],[.462,.157,.065,.654],[.508,.01,.005,.614]]);
  const hoops=[[rim[0],rim[2]-rim[3],rim[2],rim[1]],[-.088,-1.522,-.79,.477],
    [.145,-1.416,-.781,.469],[.376,-1.226,-.706,.448],[.568,-.985,-.585,.408],
    [.681,-.763,-.401,.346],[.733,-.557,-.235,.285]];
  const rows=new T.CatmullRomCurve3(hoops.map(([y,z,k])=>new T.Vector3(y,z,k)));
  const widths=new T.CatmullRomCurve3(hoops.map(([,,,w],i)=>new T.Vector3(w,i,0)));
  const points=[],uv=[],ix=[],edges=[[],[]];
  for(let j=0;j<=24;j++){
    const {x:y,y:z,z:k}=rows.getPoint(j/24),w=widths.getPoint(j/24).x;
    for(let i=0;i<=36;i++){
      const a=(i/36-.5)*Math.PI,u=j*37+i;
      const p=[Math.sin(a)*w,y,k+(z-k)*Math.cos(a)];
      points.push(...p);uv.push(i/36,j/24);
      if(i===0||i===36)edges[i/36].push(p);
      if(i&&j)ix.push(u-38,u-1,u,u-38,u,u-37);
    }
  }
  const bubble=new T.BufferGeometry();
  bubble.setAttribute('position',new T.Float32BufferAttribute(points,3));
  bubble.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  bubble.setIndex(ix);bubble.computeVertexNormals();
  mesh(screen,bubble,glass).castShadow=false;
  for(const s of [-1,1]){
    const arch=edges[s<0?0:1];
    rail(screen,midnight,arch,.018);
    rail(screen,orange,arch.map(([x,y,z])=>[x+s*.004,y,z+.014]),.012);
    rail(pod,orange,[[s*.303,.70,-.31],[s*.368,.616,-.094],[s*.424,.44,.009],
      [s*.452,.003,.018],[s*.45,-.17,-.009],[s*.459,-.27,-.11],
      [s*.475,-.286,-.39],[s*.48,-.29,-.754]],.031);
    for(const i of [1,5,9,13,17,21]){
      const [x,y,z]=arch[i];
      sphere(screen,aluminium,x+s*.017,y,z,.005,.008,.008);
    }
    for(const z of [-.21,-.343,-.476,-.609]){
      const x=s*(.475-.085*(z+.754)**2);
      sphere(pod,iron,x,-.289,z,.011,.014,.014);
    }
    // Port and starboard lights in recessed bezels.
    sphere(pod,midnight,s*.466,-.355,-.982,.023,.027,.063);
    sphere(pod,new T.MeshBasicMaterial({color:s<0?0xff3932:0x50ffc6}),
      s*.479,-.355,-.986,.019,.018,.042);
    // Braced aluminium skids, toe caps and removable ground wheels.
    const skid=bind(part(group,(s<0?'Left':'Right')+' skid gear'),9,.71);
    const x=.755*s;
    rail(skid,aluminium,[[x,-.731,-1.273],[x,-.864,-1.08],[x,-.899,-.88],
      [x,-.9,.76],[x,-.869,.914]],.03);
    sphere(skid,orange,x,-.731,-1.273,.034,.036,.036);
    for(const z of [-.709,.443]){
      rod(skid,aluminium,[s*.243,-.51,z*.8],[x,-.887,z],.024);
      rod(skid,iron,[s*.39,-.589,z*.852],[x,-.887,z],.028);
      rod(skid,rubber,[x,-.899,z-.065],[x,-.899,z+.065],.031);
      rod(skid,iron,[x,-.89,z],[s*.34,-.577,-z*.32],.005);
    }
    mesh(skid,new T.TorusGeometry(.081,.022,8,24),rubber,s*.455,-.765,.342).rotation.y=Math.PI/2;
    rod(skid,aluminium,[s*.225,-.575,.28],[s*.483,-.765,.342],.017);
    sphere(skid,iron,s*.455,-.765,.342,.028,.052,.052);
    // Exposed engine, cooling fins, drive rails and paired exhaust bends.
    rod(engine,iron,[s*.288,-.445,.313],[s*.238,.353,.724],.021);
    rod(engine,aluminium,[s*.181,.414,.381],[s*.251,-.293,.833],.017);
    box(engine,iron,s*.151,-.066,.711,.218,.441,.31);
    for(let i=0;i<8;i++)box(engine,aluminium,s*.151,.139-.026*i,.722,.237,.011,.327);
    rail(engine,iron,[[s*.177,.041,.826],[s*.22,.032,.968],[s*.31,-.223,.92],
      [s*.295,-.39,.69],[s*.13,-.436,.677]],.044);
    rail(engine,rubber,[[s*.21,.119,.497],[s*.274,.22,.599],[s*.204,.164,.785]],.015);
    // Ignition leads, cylinder head bolts and clamps.
    rail(engine,rubber,[[s*.122,.148,.71],[s*.122,.198,.71],[s*.228,.204,.618],
      [s*.25,.071,.576],[s*.209,-.187,.505]],.009);
    for(const z of [.637,.806]){
      rod(engine,iron,[s*.229,-.118,z],[s*.229,.156,z],.011);
      rod(engine,aluminium,[s*.229,.148,z],[s*.229,.164,z],.018);
    }
    if(s===1)for(const z of [.749,.888])tube(engine,aluminium,.11,z,.018,-.436);
    rod(pod,aluminium,[s*.318,.374,.307],[s*.106,.899,0],.014);
    rod(pod,iron,[s*.099,.659,.289],[s*.065,1.043,.07],.011);
  }
  tube(engine,rubber,.178,.882,.053,-.183);
  tube(engine,iron,.107,.91,.028,-.183);
  tube(engine,carbon,.104,.615,.55,-.436);
  for(let j=0;j<10;j++){
    const a=j*tau/10,x=.147*Math.cos(a),y=-.183+.147*Math.sin(a);
    rod(engine,aluminium,[x,y,.901],[x,y,.921],.01);
  }
  tube(engine,rubber,.072,.928,.018,-.183);
  tube(engine,iron,.032,.941,.018,-.183);
  tube(engine,iron,.057,.96,.172,-.436);
  tube(engine,rubber,.047,1.046,.003,-.436);
  // Long carbon boom and swept vertical stabiliser.
  loft(tail,midnight,[[.267,.2,.208,.32],[.55,.151,.148,.34],[1.27,.101,.1,.326],
    [3.26,.048,.052,.295],[3.36,.018,.02,.296]]);
  for(const s of [-1,1]){
    rail(tail,orange,[[s*.14,.298,.59],[s*.105,.285,1.22],[s*.051,.279,3.257]],.013);
    rail(tail,ivory,[[s*.148,.346,.59],[s*.11,.338,1.22],[s*.05,.302,3.257]],.006);
    mesh(tail,new T.PlaneGeometry(.542,.255),label,s*.137,.366,.908).rotation.y=s*Math.PI/2;
  }
  for(const z of [1.32,2.77,3.146])tube(tail,iron,z<2?.107:.068,z,.036,z<2?.326:.30);
  const fin=part(tail,'Swept fin',0,.298,3.248);
  fin.rotation.z=Math.PI/2;
  foil(fin,orange,1,[[-.53,0,-.294,-.187,.013],[-.19,0,-.263,.078,.026],
    [.044,0,-.21,.131,.034],[.538,0,.002,.147,.014]]);
  foil(fin,midnight,1,[[.437,0,-.043,.151,.017],[.543,0,.001,.149,.017]]);
  rail(tail,aluminium,[[0,-.195,3.023],[0,-.534,2.847],[0,-.646,2.749],[0,-.562,2.696]],.011);
  rod(tail,aluminium,[-.17,.296,3.27],[.135,.296,3.27],.034);
  const beacon=new T.MeshBasicMaterial({color:0xfd2421});
  sphere(tail,beacon,0,.851,3.335,.032,.026,.032);
  // Transmission tower, swashplate and pitch links.
  rod(pod,midnight,[0,.688,0],[0,.96,0],.11);
  for(const [y,r] of [[.854,.169],[.906,.152],[.978,.096],[1.053,.125]])
    rod(pod,iron,[0,y-.023,0],[0,y+.023,0],r);
  rod(pod,aluminium,[0,.914,0],[0,1.19,0],.04);
  const rotor=bind(part(group,'Main rotor',0,1.164,0),6,.74,'propeller',1);
  const swash=part(pod,'Cyclic swashplate',0,.987,0);
  mesh(swash,new T.TorusGeometry(.144,.014,7,28),aluminium).rotation.x=Math.PI/2;
  for(const s of [-1,1]){
    rod(swash,iron,[s*.042,0,0],[s*.158,0,0],.014);
    rod(pod,aluminium,[s*.135,.784,.074],[s*.12,.982,.071],.008);
    rod(pod,iron,[s*.135,.768,.074],[s*.13,.86,.074],.017);
    sphere(swash,iron,s*.12,0,.071,.019,.019,.019);
  }
  plane.swash=swash;
  const anti=bind(part(tail,'Tail rotor',-.166,.296,3.27),4,.31,'rudder',0);
  anti.rotation.z=Math.PI/2;
  const blades=[];
  for(const [hub,r,k] of [[rotor,radius,1],[anti,.51,.31]]){
    const spin=part(hub,'Teetering head');
    rod(spin,iron,[-.251*k,0,0],[.251*k,0,0],.036*k);
    for(const s of [-1,1]){
      const blade=part(spin,'Blade');
      rod(blade,aluminium,[s*.15*k,0,0],[s*.34*k,0,0],.025*k);
      box(blade,iron,s*.245*k,0,0,.135*k,.045*k,.093*k);
      rod(blade,aluminium,[s*.197*k,0,.05*k*s],[s*.099*k,-.106*k,.04*k*s],.009*k);
      const shell=paint(0x29333f,.33,.41),band=paint(0xff6a12),stripe=paint(0xfff0cc);
      const width=k===1?.076:.034;
      const section=x=>[x,0,-width,width,width*.142];
      foil(blade,shell,s,[section(.29*k),section(r*.875)]);
      foil(blade,stripe,s,[section(r*.875),section(r*.903)]);
      foil(blade,shell,s,[section(r*.903),section(r*.94)]);
      foil(blade,band,s,[section(r*.94),section(r)]);
      blades.push({blade,s,main:k===1,mats:[shell,band,stripe]});
    }
    const sweep=exposure(r,k!==1);
    // The sweep is hidden while the initial fracture meshes are prepared.
    hub.add(sweep);
    if(k===1){plane.main=spin;plane.disc=rotor;plane.sweep=sweep;}
    else {plane.anti=spin;plane.tailSweep=sweep;}
  }
  for(const s of [-1,1])plane[s<0?'tipL':'tipR']=part(group,'Rotor reach',s*radius,1.16,0);
  plane.blades=blades;plane.beacon=beacon;
  finish();
  // Fast blades would flash opaque shadows through the pilot and cockpit.
  for(const {blade,mats} of blades)blade.traverse(o=>{
    if(o.isMesh&&mats.includes(o.material))o.castShadow=false;
  });
  return plane;
}

export function updatePlaneVisual(plane,input,p,dt=0){
  const rate=p.crashed?0:p.rotorRPM/mainRPM;
  plane.main.rotation.y=dt?(plane.main.rotation.y+dt*tau*mainRPM*rate/60)%tau:.39;
  plane.anti.rotation.y=dt?(plane.anti.rotation.y-dt*tau*tailRPM*rate/60)%tau:.72;
  plane.disc.rotation.set(p.discPitch||0,0,p.discBank||0);
  plane.swash.rotation.copy(plane.disc.rotation);
  plane.swash.position.y=.974+.023*p.throttle;
  plane.sweep.position.y=.018*rate*p.throttle;
  plane.sweep.rotation.y=plane.main.rotation.y;
  plane.tailSweep.rotation.y=plane.anti.rotation.y;
  const moving=rate>.6;
  plane.sweep.visible=moving;plane.tailSweep.visible=moving;
  for(const {blade,s,main,mats} of plane.blades){
    blade.rotation.x=s*(main?.045+.16*p.throttle:.13+.12*(input.yawSm||0));
    blade.rotation.z=main?s*.033*rate*p.throttle:0;
    for(const m of mats){
      if(m.transparent!==moving){
        m.transparent=moving;m.depthWrite=!moving;m.needsUpdate=true;
      }
      m.opacity=moving?(main?.165:.075):1;
    }
  }
  plane.beacon.color.setHex(!p.crashed&&p.time%1.35<.105?0xff3932:0x82170f);
}

// Render a single still of the flight model at rest for the aircraft picker.
export async function preview(canvas){
  const plane=await loadPlane();
  if(!canvas.isConnected)return;
  plane.main.rotation.y=.225;
  plane.anti.rotation.y=.48;
  const scene=new T.Scene(),eye=new T.OrthographicCamera(-3.16,3.16,1.786,-1.786,.1,30);
  eye.position.set(-7,2.52,-4.65);eye.lookAt(0,.14,.48);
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
