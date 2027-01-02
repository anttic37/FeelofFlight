import * as T from 'three';
import {patch,paintBands,smoothSections,assembly,paint,decal,skin,rings} from './aircraft-art.js';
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
  const steps=32,arc=tail?1.56:.79;
  for(const s of [-1,1]){
    for(let i=0;i<bands.length;i++){
      const d=bands[i],c=new T.Color(d>.94?0xff963a:d>=.88&&d<=.90?0xd4d7cf:0x273440);
      for(let j=0;j<=steps;j++){
        const u=(j/steps)*2-1;
        const a=u*arc*(1+(tail?0:.19)*(1-d));
        const alpha=(tail?.145:.185)*Math.pow(1-u*u,2)*
          Math.min(1,(1-d)*38,(d-.09)*28)*(.36+.51/(d+.11));
        const k=pos.length/3,prev=k-steps-1;
        pos.push(s*d*r*Math.cos(a),tail?0:d*r*.033,s*d*r*Math.sin(a));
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
      outgoingLight += vec3(.14,.21,.27)*smoothstep(.06,.84,reflect(-normalize(vViewPosition),normal).y);
      diffuseColor.a = .145+.56*pow(clamp(grazing,0.,1.),2.)+
        .21*smoothstep(.35,1.3,length(reflectedLight.directSpecular));
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>'xe-glazing-v3';
  return m;
}

export async function loadPlane(){
  const group=new T.Group();
  group.name='Mosquito XE285';
  const plane={group,manifest:{revision:group.name},collisionParts:[],breakawayParts:[],
    exhaustPorts:[],flexMeshes:[],groundContact:contact};
  const {part,bind,mesh,rod,box,tube,sphere,loft,foil,finish}=assembly(plane);
  const orange=paint(0xff5916,.25,.26),ivory=paint(0xfff3cf,.19,.3);
  const enamel=new T.MeshPhysicalMaterial({color:0xfa5218,roughness:.31,metalness:.18,
    clearcoat:.85,clearcoatRoughness:.19});
  const midnight=paint(0x152635,.4,.32),rubber=paint(0x171d22,.09,.69);
  const aluminium=paint(0xbec9d0,.67,.29),iron=paint(0x525d67,.66,.42);
  const carbon=paint(0x38414a,.38,.43,skin());
  const glass=glazing();
  const pod=bind(part(group,'Composite fuselage'),24,.72,null,null,{retainCore:true,density:16});
  const screen=bind(part(group,'Bubble windshield'),7,.45);
  const engine=bind(part(group,'Inntec 800'),17,.62);
  const bronze=paint(0xa3673e,.68,.38);
  plane.motor=engine;
  plane.motorPhase=plane.motorLoad=0;
  plane.pipe=part(engine,'Exhaust lip',0,-.436,1.065);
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
  const subdivisions=3,shell=bowl(smoothSections(base,subdivisions));
  const paintwork=[enamel,enamel,enamel,enamel,enamel,midnight,midnight,ivory,enamel];
  // Split by material before batching so the crash fragments keep their colour.
  for(const mat of [enamel,midnight,ivory]){
    const faces=[];
    paintwork.forEach((m,j)=>{
      // rings reverses the winding of the whole index buffer for this shell.
      const offset=(paintwork.length-1-j)*384*subdivisions;
      if(m===mat)faces.push(...shell.index.array.slice(offset,offset+384*subdivisions));
    });
    mesh(pod,patch(shell,faces),mat);
  }
  const liner=paint(0x19232b,.09,.78);
  const well=bowl([[-.687,.002,-.56,.002,.002],[-.679,.202,-.532,.545,.663],
    [-.617,.301,-.58,.672,.88],[-.548,.351,-.625,.706,1.003],
    [-.432,.411,-.707,.757,1.215],[-.335,.445,-.749,.77,1.301],
    [-.293,.454,-.754,.769,1.35],rim],true);
  mesh(pod,well,liner);
  const lip=[];
  for(let i=0;i<=64;i++)lip.push(new T.Vector3().fromBufferAttribute(shell.attributes.position,(base.length-1)*subdivisions*65+i).toArray());
  rail(pod,orange,lip,.022);
  rail(screen,rubber,lip.slice(48).concat(lip.slice(1,17)),.012);
  // One shell from the sill to the rotor mast. Stations describe height,
  // half-width, front, back and superellipse exponent. The front sweeps
  // forward over the pilot while the rear rolls smoothly into the crown.
  const cowl=[
    [-.348,.342,-.083,.215,.52],[-.287,.4,-.062,.242,.45],
    [-.18,.436,-.027,.276,.37],[-.145,.44,-.024,.282,.34],
    [.065,.44,-.008,.332,.32],[.36,.44,-.005,.34,.32],
    [.425,.427,-.015,.34,.36],[.447,.421,-.024,.34,.38],
    [.532,.394,-.077,.339,.44],[.604,.369,-.141,.333,.52],
    [.656,.35,-.223,.321,.61],[.687,.34,-.353,.308,.69],
    [.705,.334,-.472,.299,.74],[.722,.327,-.554,.286,.79],
    [.744,.316,-.588,.268,.84],[.765,.298,-.583,.243,.87],
    [.791,.256,-.508,.197,.91],[.815,.19,-.37,.136,.96],
    [.833,.11,-.205,.078,1],[.84,.001,-.04,-.038,1]
  ];
  const sections=64,steps=3,last=(cowl.length-1)*steps;
  const profiles=Array.from({length:sections},(_,j)=>{
    const a=tau*j/sections;
    return new T.CatmullRomCurve3(cowl.map(([y,w,f,b,e])=>{
      const round=v=>Math.abs(v)<1e-8?0:Math.sign(v)*Math.pow(Math.abs(v),e);
      return new T.Vector3(w*round(Math.sin(a)),y,(f+b-(b-f)*round(Math.cos(a)))*.5);
    }));
  });
  const cabin=rings(Array.from({length:last+1},(_,i)=>i/last),sections,(t,a)=>
    profiles[Math.round(a*sections/tau)%sections].getPoint(t).toArray(),true);
  // Split paint only after computing the normals across every stripe.
  for(const mat of [midnight,ivory,enamel]){
    const faces=[];
    for(let i=0;i<last;i++){
      const paint=i<2*steps||i>=6*steps&&i<7*steps?midnight:i<3*steps?ivory:enamel;
      if(paint!==mat)continue;
      const offset=(last-1-i)*sections*6;
      faces.push(...cabin.index.array.subarray(offset,offset+sections*6));
    }
    mesh(pod,patch(cabin,faces),mat);
  }
  // Collared drive tunnel between the exposed cylinder heads and mast.
  loft(pod,enamel,[[.253,.284,.269,.316],[.327,.25,.225,.318],
    [.36,.212,.201,.322],[.394,.19,.184,.327],[.424,.181,.178,.33]],28,true);
  loft(pod,iron,[[.414,.182,.179,.33],[.439,.177,.177,.33],[.488,.166,.163,.34]]);
  tube(pod,aluminium,.177,.465,.023,.34);
  tube(pod,rubber,.178,.397,.018,.33);
  for(let i=0;i<8;i++){
    const a=tau*i/8;
    rod(pod,aluminium,[.157*Math.cos(a),.34+.157*Math.sin(a),.455],
      [.157*Math.cos(a),.34+.157*Math.sin(a),.493],.011);
  }
  const hoops=[[rim[0],rim[2]-rim[3],rim[2],rim[1]],[-.088,-1.522,-.79,.477],
    [.145,-1.416,-.781,.469],[.376,-1.226,-.706,.448],[.568,-.985,-.585,.408],
    [.676,-.763,-.401,.346],[.72,-.55,-.235,.302]];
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
  // Continuous header follows the actual top edge of the moulded bubble.
  const header=[];
  for(let i=0;i<=36;i++)header.push(points.slice((24*37+i)*3,(24*37+i)*3+3));
  rail(screen,rubber,header,.014);
  // Lower windscreen seal shares the moulded rim. No straight chord
  // through the pilot's footwell on the two side views.
  const sill=[];
  for(let i=0;i<=36;i++)sill.push(points.slice(i*3,i*3+3));
  rail(screen,rubber,sill,.012);
  // Recessed landing light with a polished bezel and convex lens.
  const lens=paint(0xe4f6ff,.31,.12);
  lens.emissive.setHex(0xffda91);
  plane.landingLight=lens;
  sphere(pod,midnight,0,-.497,-1.435,.099,.085,.062);
  mesh(pod,new T.TorusGeometry(.064,.009,8,28),aluminium,0,-.497,-1.49);
  sphere(pod,lens,0,-.497,-1.491,.059,.059,.017);
  const vents=decal(g=>{
    g.fillStyle='#ffae44';g.fillRect(61,56,390,85);
    g.fillStyle='#171e24';g.font='900 57px Arial';g.fillText('CAUTION',256,102);
    g.fillStyle='#e2e8eb';g.font='bold 45px Arial';g.fillText('HOT EXHAUST',256,188);
  });
  for(const s of [-1,1]){
    const arch=edges[s<0?0:1];
    rail(screen,midnight,arch,.018);
    rail(screen,orange,arch.map(([x,y,z])=>[x+s*.004,y,z+.014]),.012);
    // Grab rail, sill pad and the fasteners holding the open cockpit rim.
    rail(pod,iron,[[s*.34,.62,-.159],[s*.32,.574,-.174],[s*.369,.409,-.09],[s*.411,.399,-.046]],.013);
    rail(pod,rubber,[[s*.46,-.276,-.203],[s*.469,-.269,-.353],[s*.478,-.276,-.586]],.018);
    box(pod,iron,s*.44,.153,.143,.009,.347,.209);
    box(pod,liner,s*.445,.153,.143,.008,.332,.195);
    box(pod,rubber,s*.45,.195,.143,.004,.191,.161);
    for(let j=-3;j<=3;j++){
      box(pod,iron,s*.454,.19+j*.026,.143,.02,.012,.159).rotation.z=s*.48;
    }
    for(const z of [.058,.228])for(const y of [.002,.302])
      rod(pod,aluminium,[s*.445,y,z],[s*.454,y,z],.007);
    mesh(pod,new T.PlaneGeometry(.147,.098),vents,s*.451,.039,.143).rotation.y=s*Math.PI/2;
    // Triangulated supports stay attached to the cabin when the motor breaks away.
    rod(pod,iron,[s*.322,-.166,.239],[s*.14,.345,.479],.019);
    rod(pod,aluminium,[s*.332,.373,.296],[s*.264,-.186,.666],.014);
    rod(pod,iron,[s*.314,.446,.317],[s*.314,.292,.317],.028);
    rod(pod,aluminium,[s*.315,.362,.309],[s*.154,.337,.437],.017);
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
    sphere(skid,rubber,x,-.869,.914,.032,.032,.035);
    // Textured boarding step on the skid, with a bright outer edge.
    box(skid,iron,x,-.859,-.345,.134,.023,.386);
    for(let j=0;j<9;j++)box(skid,rubber,x,-.844,-.511+j*.041,.12,.011,.019);
    box(skid,orange,x+s*.065,-.857,-.345,.009,.021,.376);
    for(const z of [-.709,.443]){
      const mountZ=z<0?-.62:.069;
      rod(skid,aluminium,[s*.255,-.477,mountZ],[x,-.887,z],.024);
      rod(skid,iron,[s*.42,-.612,mountZ+(z-mountZ)*.33],[x,-.887,z],.028);
      sphere(skid,rubber,s*.333,-.541,mountZ+(z-mountZ)*.156,.067,.053,.063);
      rod(skid,rubber,[x,-.899,z-.065],[x,-.899,z+.065],.031);
      for(const d of [-.05,.05])rod(skid,aluminium,[x,-.899,z+d-.008],[x,-.899,z+d+.008],.034);
      rod(skid,iron,[x,-.89,z],[s*.255,-.495,z<0?.069:-.62],.005);
    }
    mesh(skid,new T.TorusGeometry(.081,.022,8,24),rubber,s*.455,-.765,.342).rotation.y=Math.PI/2;
    rod(skid,aluminium,[s*.225,-.575,.28],[s*.483,-.765,.342],.017);
    sphere(skid,iron,s*.455,-.765,.342,.028,.052,.052);
    // Exposed engine, cooling fins, drive rails and paired exhaust bends.
    // Fixed cradle and rubber isolation bushes around the moving crankcase.
    rod(pod,iron,[s*.225,-.375,.172],[s*.238,.337,.568],.021);
    rod(pod,iron,[s*.238,.337,.568],[s*.087,.332,.459],.021);
    rod(pod,iron,[s*.225,-.375,.172],[s*.193,-.39,.015],.021);
    rod(pod,aluminium,[s*.143,.364,.384],[s*.251,-.264,.81],.017);
    rod(pod,rubber,[s*.252,-.264,.81],[s*.186,-.264,.81],.043);
    rod(pod,aluminium,[s*.267,-.264,.81],[s*.246,-.264,.81],.021);
    const cx=s*.151;
    tube(engine,iron,.143,.68,.34,-.169).position.x=cx;
    const barrel=(m,y,r,h)=>mesh(engine,new T.CylinderGeometry(r,r,h,12),m,cx,y,.722).scale.z=1.19;
    barrel(rubber,.04,.109,.232);
    for(let i=0;i<10;i++)barrel(aluminium,.139-.022*i,.132-i*.001,.008);
    barrel(iron,.155,.119,.024);
    barrel(aluminium,.171,.095,.009);
    rod(engine,rubber,[cx,.175,.72],[cx,.214,.72],.024);
    rod(engine,bronze,[s*.177,.041,.826],[s*.19,.038,.902],.058);
    rod(engine,aluminium,[s*.19,.038,.902],[s*.195,.037,.917],.052);
    rail(engine,bronze,[[cx,-.24,.864],[s*.243,-.214,.864],[s*.29,-.105,.785],
      [s*.286,.018,.664],[s*.241,.103,.621]],.009);
    rail(engine,iron,[[s*.177,.041,.826],[s*.22,.032,.968],[s*.31,-.223,.92],
      [s*.295,-.39,.69],[s*.13,-.436,.677]],.044);
    rail(engine,rubber,[[s*.21,.119,.497],[s*.274,.22,.599],[s*.204,.164,.785]],.015);
    // Ignition leads, cylinder head bolts and clamps.
    rail(engine,rubber,[[cx,.184,.72],[cx,.221,.72],[s*.228,.204,.618],
      [s*.25,.071,.576],[s*.209,-.187,.505]],.009);
    for(const z of [.637,.806]){
      rod(engine,iron,[s*.229,-.118,z],[s*.229,.156,z],.011);
      rod(engine,aluminium,[s*.229,.148,z],[s*.229,.164,z],.018);
    }
    if(s===1)for(const z of [.557,.749,.888])tube(engine,aluminium,.11,z,.018,-.436);
    rod(pod,aluminium,[s*.318,.374,.307],[s*.106,.899,0],.014);
    rod(pod,iron,[s*.099,.659,.289],[s*.065,1.043,.07],.011);
  }
  tube(engine,rubber,.178,.882,.053,-.183);
  const flywheel=plane.flywheel=part(engine,'Flywheel',0,-.183,.921);
  tube(flywheel,iron,.116,-.011,.028);
  for(let i=0;i<6;i++){
    const a=i*tau/6;
    rod(flywheel,aluminium,[.038*Math.cos(a),.038*Math.sin(a),.006],
      [.103*Math.cos(a+.22),.103*Math.sin(a+.22),.006],.01);
  }
  tube(engine,carbon,.104,.615,.55,-.436);
  for(let j=0;j<10;j++){
    const a=j*tau/10,x=.147*Math.cos(a),y=-.183+.147*Math.sin(a);
    rod(engine,aluminium,[x,y,.901],[x,y,.921],.01);
  }
  tube(flywheel,rubber,.054,.009,.018);
  tube(flywheel,aluminium,.032,.022,.018);
  tube(engine,bronze,.064,.911,.042,-.436);
  mesh(engine,new T.CylinderGeometry(.056,.056,.148,22,1,true),iron,0,-.436,.987).rotation.x=Math.PI/2;
  tube(engine,rubber,.053,1.032,.003,-.436);
  mesh(engine,new T.TorusGeometry(.053,.006,6,24),aluminium,0,-.436,1.06);
  // Long carbon boom and swept vertical stabiliser.
  loft(tail,midnight,[[.267,.2,.208,.32],[.55,.151,.148,.34],[1.27,.101,.1,.326],
    [3.26,.048,.052,.295],[3.36,.018,.02,.296]],28,true);
  for(const s of [-1,1]){
    rail(tail,orange,[[s*.14,.298,.59],[s*.105,.285,1.22],[s*.051,.279,3.257]],.013);
    rail(tail,ivory,[[s*.148,.346,.59],[s*.11,.338,1.22],[s*.05,.302,3.257]],.006);
    mesh(tail,new T.PlaneGeometry(.542,.255),label,s*.137,.366,.908).rotation.y=s*Math.PI/2;
  }
  for(const z of [1.32,2.77,3.146])tube(tail,iron,z<2?.107:.068,z,.036,z<2?.326:.30);
  const fin=part(tail,'Swept fin',0,.298,3.248);
  fin.rotation.z=Math.PI/2;
  // Build stripes into the foil so there are no overlapping tip surfaces.
  const profile=[[-.53,0,-.294,-.187,.013],[-.39,0,-.281,-.078,.019],
    [-.365,0,-.279,-.058,.02],[-.19,0,-.263,.078,.026],[.044,0,-.21,.131,.034],
    [.294,0,-.103,.14,.024],[.342,0,-.083,.142,.022],[.395,0,-.06,.144,.02],
    [.443,0,-.04,.146,.018],[.543,0,.001,.149,.014]];
  const bladeSkin=foil(fin,enamel,1,profile);
  paintBands(bladeSkin,0,x=>x<-.39||x>=.294&&x<.342||x>=.443?midnight:
    x<-.365||x>=.342&&x<.395?ivory:enamel);
  rail(tail,aluminium,[[0,-.195,3.023],[0,-.534,2.847],[0,-.646,2.749],[0,-.562,2.696]],.011);
  rod(tail,aluminium,[-.17,.296,3.27],[.135,.296,3.27],.034);
  rod(tail,iron,[-.119,.296,3.27],[-.045,.296,3.27],.063);
  rod(tail,aluminium,[-.097,.296,3.27],[-.083,.296,3.27],.067);
  rod(tail,iron,[-.087,.296,3.27],[-.087,.212,3.213],.014);
  rail(tail,aluminium,[[-.206,.201,.673],[-.087,.214,1.31],[-.056,.221,2.77],[-.087,.212,3.213]],.007);
  const beacon=new T.MeshBasicMaterial({color:0xfd2421});
  sphere(tail,beacon,0,.851,3.335,.032,.026,.032);
  // Transmission tower, swashplate and pitch links.
  const collar=(mat,profile)=>mesh(pod,rings(profile,32,([y,r],a)=>
    [r*Math.sin(a),y,-r*Math.cos(a)],true),mat);
  collar(rubber,[[.775,.222],[.8,.216],[.817,.202],[.829,.18],[.84,.169]]);
  collar(iron,[[.825,.169],[.859,.169],[.876,.163],[.891,.152],[.922,.152],
    [.938,.144],[.948,.098],[.969,.096],[.987,.091],[.99,.042]]);
  mesh(pod,new T.CylinderGeometry(.04,.04,.282,20),aluminium,0,1.052,0);
  mesh(pod,new T.CylinderGeometry(.114,.125,.043,28),iron,0,1.053,0);
  for(const [y,r] of [[.84,.17],[.883,.16],[.925,.152]])
    mesh(pod,new T.CylinderGeometry(r,r,.009,32),aluminium,0,y,0);
  for(let i=0;i<8;i++){
    const x=.127*Math.sin(i*tau/8),z=.127*Math.cos(i*tau/8);
    rod(pod,iron,[x,.933,z],[x,.953,z],.011);
  }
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
    rod(spin,aluminium,[0,-.062*k,0],[0,.058*k,0],.076*k);
    rod(spin,iron,[0,.058*k,0],[0,.089*k,0],.041*k);
    rod(spin,iron,[-.251*k,0,0],[.251*k,0,0],.036*k);
    for(const s of [-1,1]){
      const blade=part(spin,'Blade');
      rod(blade,aluminium,[s*.15*k,0,0],[s*.34*k,0,0],.025*k);
      box(blade,iron,s*.245*k,0,0,.135*k,.045*k,.093*k);
      for(const d of [.204,.274]){
        rod(blade,aluminium,[s*d*k,-.032*k,0],[s*d*k,.036*k,0],.015*k);
      }
      rod(blade,iron,[s*.159*k,0,0],[s*.159*k,-.013*k,s*.107*k],.012*k);
      rod(blade,aluminium,[s*.159*k,-.013*k,s*.107*k],[s*.096*k,-.174*k,s*.102*k],.008*k);
      rod(blade,aluminium,[s*.197*k,0,.05*k*s],[s*.099*k,-.106*k,.04*k*s],.009*k);
      const shell=paint(0x29333f,.33,.41),band=paint(0xff6a12),stripe=paint(0xfff0cc);
      const width=k===1?.076:.034;
      const section=x=>[x,0,-width,width,width*.142];
      foil(blade,shell,s,[[.274*k,0,-width*.4,width*.4,width*.2],section(.39*k),section(r*.875)]);
      foil(blade,stripe,s,[section(r*.875),section(r*.903)]);
      foil(blade,shell,s,[section(r*.903),section(r*.94)]);
      foil(blade,band,s,[section(r*.94),section(r-.38*width),
        [r-.1*width,0,-width*.81,width*.91,width*.112],[r,0,-width*.53,width*.66,width*.055]]);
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
  plane.landingLight.emissiveIntensity=p.crashed?0:.06+.88*(1-T.MathUtils.smoothstep(p.altitude??100,6,55));
  // Resolve the mount's slower rocking mode at game frame rates. Centre
  // the motion on the crankcase rather than the aircraft origin.
  const rpm=plane.motor.parent===plane.group&&plane.motor.visible?rate:0;
  const load=p.throttle;
  plane.motorLoad=dt?T.MathUtils.damp(plane.motorLoad,load,4,dt):load;
  const kick=Math.min(1,Math.abs(load-plane.motorLoad)*5);
  const a=plane.motorPhase=dt?(plane.motorPhase+dt*tau*(10+5*load)*rpm)%tau:0;
  const shake=dt&&rpm?rpm*(.004+.0035*load+.004*kick):0;
  if(plane.motor.parent===plane.group){
    const roll=shake*(1.46*Math.sin(a)+.41*Math.cos(2*a));
    const pitch=shake*.94*Math.cos(a+.45);
    plane.motor.rotation.set(pitch,0,roll);
    plane.motor.position.set(shake*.64*Math.cos(a)-.17*roll,
      .72*pitch+shake*(Math.sin(a)+.29*Math.sin(2*a)),.17*pitch+shake*.45*Math.cos(a));
    plane.flywheel.rotation.z=dt?(plane.flywheel.rotation.z+dt*rpm*113)%tau:0;
  }
  plane.main.rotation.y=dt?(plane.main.rotation.y+dt*tau*mainRPM*rate/60)%tau:.39;
  plane.anti.rotation.y=dt?(plane.anti.rotation.y-dt*tau*tailRPM*rate/60)%tau:.72;
  plane.disc.rotation.set(p.discPitch||0,0,p.discBank||0);
  plane.swash.rotation.copy(plane.disc.rotation);
  plane.swash.position.y=.974+.023*p.throttle;
  // Match the exposure cone to the blade tips under collective.
  plane.sweep.scale.y=rate*p.throttle;
  plane.sweep.rotation.y=plane.main.rotation.y;
  plane.tailSweep.rotation.y=plane.anti.rotation.y;
  const blend=T.MathUtils.smoothstep(rate,.14,.87);
  plane.sweep.material.opacity=plane.tailSweep.material.opacity=blend;
  const moving=blend>0;
  plane.sweep.visible=moving;plane.tailSweep.visible=moving;
  for(const {blade,s,main,mats} of plane.blades){
    blade.rotation.x=s*(main?.045+.16*p.throttle:.13+.12*(input.yawSm||0));
    blade.rotation.z=main?s*.033*rate*p.throttle:0;
    for(const m of mats){
      if(m.transparent!==moving){
        m.transparent=moving;m.depthWrite=!moving;m.needsUpdate=true;
      }
      m.opacity=1-blend*(main?.879:.958);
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
