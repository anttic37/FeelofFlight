import * as T from 'three';
import {makeFlightSuit} from './flight-suit.js';
import {assembly,paint,rings} from './aircraft-art.js';
const {smoothstep,clamp}=T.MathUtils;
const down=new T.Vector3(0,-1,0);
// Standing pose is 1.723 m from boot to helmet in model space.
const suitScale=1.80/1.723, hipToSole=.962;
export const HIP_HEIGHT=hipToSole*suitScale;

export function makeJumper(rig){
  const {part,mesh,box,sphere,rod,finish}=assembly({group:rig});
  const harness=part(rig,'Pilot'),body=part(harness,'Flight suit'),head=part(body,'Helmet',0,.57,-.036);
  const gold=paint(0xf87a23,.03,.73),ink=paint(0x304058,.02,.78),slate=paint(0x536378,.06,.74);
  const web=paint(0x13181e,.04,.69),trim=paint(0xf5ebd3,.1,.56),steel=paint(0x888e91,.82,.22);
  const visor=paint(0x242b33,.94,.115),shell=paint(0xf9edcf,.29,.25),sole=paint(0x141619,.01,.9);
  // Fixed cuffs, equipment and straps, batched by material.
  function suit(node,m,rows){
    return mesh(node,rings(rows,28,([y,w,d,z=0],a)=>{
      const r=1+.016*Math.cos(8*a+y*34)+.009*Math.sin(13*a-y*52);
      return [r*w*Math.cos(a),y,z+r*d*Math.sin(a)];
    },true),m);
  }
  // Pads, seams and glove fingers use continuous rounded bends.
  function cord(node,material,points,r,n=10){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    return mesh(node,new T.TubeGeometry(path,n,r,7,false),material);
  }
  // Flat woven strips with a small thickness, batched into the parent.
  function ribbon(node,m,start,end,width,depth=.006){
    const p=new T.Vector3(...start),q=new T.Vector3(...end),delta=q.clone().sub(p);
    const band=box(node,m,0,0,0,width,delta.length(),depth);
    band.position.lerpVectors(p,q,.5);
    band.rotation.set(Math.atan2(delta.z,Math.hypot(delta.x,delta.y)),0,Math.atan2(-delta.x,delta.y),'ZXY');
  }
  const fabric=paint(0xffffff,.005,.87);
  suit(body,web,[[.419,.106,.106],[.493,.09,.092],[.575,.076,.078]]);
  suit(body,gold,[[.406,.137,.107],[.449,.145,.116],[.474,.096,.088]]);
  // Open face shell. The side panels wrap around the ears, leaving a
  // continuous opening from the brow down to the chin strap.
  const helmetRows=[
    [-.061,.107,.099,.022,1.30],[-.029,.132,.135,.009,1.12],
    [.037,.144,.151,0,1.06],[.088,.142,.156,0,.98],
    [.115,.136,.152,0,.84],[.127,.128,.145,.001,.63],
    [.133,.124,.141,.003,.36],[.136,.122,.138,.004,0],
    [.153,.114,.125,.005,0],[.178,.091,.102,.008,0],
    [.197,.063,.071,.008,0],[.209,.033,.038,.006,0],[.213,.001,.001,0,0]];
  function shellPart(rows,material,inset){
    const geometry=rings(rows,48,([y,w,d,z,gap],angle)=>{
      const a=angle*(1-gap/Math.PI)+gap;
      return [(w-inset)*Math.sin(a),y,z-(d-inset)*Math.cos(a)];
    },true);
    // The edges of the opening must not share normals across the gap.
    geometry.computeVertexNormals();
    material.side=T.DoubleSide;
    mesh(head,geometry,material);
    return geometry;
  }
  const outer=shellPart(helmetRows,shell,0);
  // Paint directly on the shell. The crown stripe and rear trim follow the
  // same continuous normals as the helmet, even at grazing angles.
  const shellPos=outer.attributes.position;
  const helmetPaint=new Float32Array(shellPos.count*3);
  const white=new T.Color(1,1,1),navy=new T.Color(0x24374a);
  for(let i=0;i<shellPos.count;i++){
    const y=shellPos.getY(i);
    (y<-.032?navy:white).toArray(helmetPaint,3*i);
  }
  outer.setAttribute('color',new T.BufferAttribute(helmetPaint,3));
  shell.vertexColors=true;
  const compileShell=shell.onBeforeCompile;
  shell.onBeforeCompile=function(shader,renderer){
    compileShell.call(this,shader,renderer);
    shader.vertexShader='varying vec3 vShell;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvShell=position;');
    shader.fragmentShader='varying vec3 vShell;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float x=abs(vShell.x),w=max(.0002,fwidth(vShell.x)*.6);
      float band=(1.-smoothstep(.021-w,.021+w,x))*smoothstep(.001-w,.001+w,x);
      band*=smoothstep(.018,.021,vShell.y);
      vec3 stripe=mix(vec3(.84,.186,.018),vec3(.017,.041,.092),step(0.,vShell.x));
      diffuseColor.rgb=mix(diffuseColor.rgb,stripe,band);
    `);
  };
  shell.customProgramCacheKey=()=>'pilot-shell-livery';
  shellPart(helmetRows.map(([y,w,d,z,gap])=>[y-.009,w,d,z,Math.max(0,gap-.12)]),web,.009);
  for(const s of [-1,1]){
    // Edge welt, ear seals, hinge bolts and swept reflective chevrons.
    const edge=helmetRows.slice(0,8).map(([y,w,d,z,gap])=>[
      s*w*Math.sin(gap),y,z-d*Math.cos(gap)]);
    arc(web,edge,.004,20);
    const rim=[];
    for(let i=0;i<=18;i++){
      const a=1.30+(Math.PI-1.30)*i/18;
      rim.push([s*.107*Math.sin(a),-.061,.022-.099*Math.cos(a)]);
    }
    arc(web,rim,.006,24);
    sphere(head,web,s*.139,.033,-.016,.016,.047,.051);
    sphere(head,steel,s*.157,.032,-.02,.006,.014,.014);
    sphere(head,web,s*.162,.032,-.02,.003,.006,.006);
    arc(gold,[[s*.127,.085,.072],[s*.115,.078,.099],[s*.094,.071,.121],[s*.071,.063,.138]],.004);
    for(let i=0;i<3;i++){
      const a=.27+i*.107;
      box(head,web,s*.141*Math.sin(a),.018,.15*Math.cos(a),.008,.021,.005).rotation.y=s*a;
    }
  }
  // Rounded identification plate with inset tape and twin fasteners.
  box(head,web,0,.056,.155,.091,.033,.011);
  box(head,slate,0,.056,.161,.078,.023,.003);
  box(head,trim,0,.056,.163,.052,.008,.002);
  for(const s of [-1,1])sphere(head,steel,s*.033,.056,.164,.003,.003,.002);
  // Insulating hood underneath the face seal. All fittings up to the
  // oxygen connector share the live head pivot, including in freefall.
  function profile(mat,rows){
    mesh(head,rings(rows,32,([y,w,d,z],a)=>[w*Math.sin(a),y,z-d*Math.cos(a)],true),mat);
  }
  profile(web,[[-.096,0,0,-.064],[-.091,.028,.027,-.064],[-.077,.072,.062,-.045],
    [-.038,.098,.09,-.028],[.018,.113,.113,-.022],[.077,.12,.124,-.012],
    [.122,.112,.128,-.006],[.144,.079,.089,0]]);
  function arc(mat,points,r,n=12){
    cord(head,mat,points,r,n);
  }

  // The sky probe extends the bright horizon below the ground. Attenuate
  // downward reflections so the black mirror reads against the terrain.
  const compileVisor=visor.onBeforeCompile;
  visor.onBeforeCompile=function(shader,renderer){
    compileVisor.call(this,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_maps>',`
      #include <lights_fragment_maps>
      #ifdef USE_ENVMAP
        vec3 mirrorRay=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
        radiance*=mix(.095,1.55,smoothstep(-.075,.055,mirrorRay.y));
      #endif`);
  };
  visor.customProgramCacheKey=()=>'pilot-black-mirror';
  const lensPoint=(u,t)=>{
    const a=1.47*u;
    const bottom=-.006+.031*u*u+.035*Math.exp(-u*u*45);
    const top=.136-.022*u*u-.028*u**8;
    const dome=4*t*(1-t);
    return [(.148+.005*dome)*Math.sin(a),T.MathUtils.lerp(bottom,top,t),
      -.012-(.164-.031*t+.021*dome)*Math.cos(a)];
  };
  const lens=new T.PlaneGeometry(1,1,56,18),verts=lens.attributes.position;
  // Reverse U to face the exterior (-Z).
  for(let i=0;i<verts.count;i++)verts.setXYZ(i,...lensPoint(-2*verts.getX(i),verts.getY(i)+.5));
  lens.computeVertexNormals();
  mesh(head,lens,visor).name='Mirror visor';
  for(const t of [0,1])arc(web,Array.from({length:41},(_,i)=>lensPoint(i/20-1,t)),t?.006:.004,48);

  const rubber=paint(0x343e3b,.06,.65),guard=paint(0x59645f,.23,.47);
  profile(rubber,[[-.1,0,0,-.114],[-.096,.027,.035,-.114],[-.087,.056,.06,-.105],
    [-.066,.077,.071,-.107],[-.035,.089,.073,-.115],[-.012,.084,.066,-.124],
    [.002,.067,.048,-.141],[.018,.037,.031,-.155],[.04,.014,.016,-.161],[.045,0,0,-.161]]);
  profile(guard,[[-.086,.034,.02,-.158],[-.075,.056,.031,-.151],
    [-.052,.07,.041,-.15],[-.029,.073,.043,-.153],[-.012,.064,.038,-.16],
    [.002,.038,.026,-.169],[.025,.016,.014,-.174],[.032,.006,.008,-.175],[.034,0,0,-.173]]);
  // Regulator, recessed grille and locking ring.
  function collar(parent,mat,x,y,z,r,length){
    mesh(parent,new T.CylinderGeometry(r,r,length,24),mat,x,y,z).rotateX(Math.PI/2);
  }
  collar(head,web,0,-.033,-.193,.032,.018);
  collar(head,steel,0,-.033,-.203,.027,.005);
  collar(head,rubber,0,-.033,-.207,.024,.005);
  for(let i=-2;i<=2;i++)
    box(head,web,0,-.033+i*.007,-.21,.036-.003*i*i,.004,.002);
  for(const s of [-1,1]){
    arc(web,[lensPoint(s,0),lensPoint(s,.5),lensPoint(s,1)],.006);
    rod(head,ink,[s*.115,.089,-.072],[s*.137,.048,-.037],.009);
    sphere(head,slate,s*.135,.031,-.018,.017,.041,.045);
    sphere(head,slate,s*.151,.031,-.021,.008,.027,.027);
    // Paired bayonet straps meet the helmet below each visor pivot.
    for(const y of [-.018,-.058]){
      arc(web,[[s*.055,y,-.169],[s*.091,y,-.118],[s*.119,-.012,-.066]],.009);
    }
    box(head,steel,s*.119,-.011,-.069,.016,.029,.047).rotation.y=-s*.56;
    box(head,web,s*.127,-.01,-.066,.014,.018,.034).rotation.y=-s*.56;
    sphere(head,steel,s*.061,-.036,-.176,.007,.007,.006);
  }
  const socket=new T.Vector3(.012,-.101,-.198);
  rod(head,rubber,[0,-.062,-.162],socket.toArray(),.025);
  rod(head,steel,[.008,-.087,-.185],[.01,-.093,-.191],.026);
  collar(body,web,.118,.217,-.169,.031,.034);
  collar(body,steel,.118,.217,-.188,.026,.008);
  collar(body,rubber,.118,.217,-.197,.022,.012);
  // Two contoured pack flaps, webbing, routing loops and hardware.
  const pack=part(body,'Container',0,.224,.117);
  suit(pack,web,[[-.215,.107,.04],[-.182,.159,.082],[.174,.161,.079],[.222,.12,.041]]);
  for(const s of [-1,1]){
    sphere(pack,slate,s*.079,.005,.056,.091,.203,.07);
    ribbon(pack,ink,[s*.144,.174,.091],[s*.063,.038,.132],.056,.016);
    ribbon(pack,gold,[s*.144,.174,.102],[s*.063,.038,.143],.021);
    ribbon(pack,web,[s*.064,.04,.135],[s*.119,-.164,.109],.048,.018);
    ribbon(pack,gold,[s*.065,.04,.147],[s*.12,-.164,.121],.013);
    for(let i=0;i<3;i++){
      const y=.004-i*.045;
      box(pack,web,s*.128,y,.112,.073,.024,.016);
      box(pack,slate,s*.132,y,.122,.03,.015,.008);
    }
    box(pack,steel,s*.097,-.082,.141,.048,.045,.009).rotation.z=s*.28;
    box(pack,web,s*.097,-.082,.147,.036,.023,.006).rotation.z=s*.28;
    rod(pack,web,[s*.15,-.161,.076],[s*.155,.164,.073],.013);
    for(const z of [-1,1]){
      rod(body,web,[s*.143,.427,z*.082],[s*.103,.157,z*.115],.026);
      rod(body,web,[s*.103,.157,z*.115],[s*.161,.007,z*.091],.025);
    }
    rod(body,web,[s*.143,.427,.094],[s*.143,.427,-.094],.036);
    box(body,steel,s*.118,.221,-.141,.053,.063,.015);
    box(body,web,s*.118,.221,-.15,.039,.037,.008);
  }
  suit(pack,ink,[[-.128,.01,.013,.124],[-.082,.054,.028,.115],[.039,.077,.034,.119],
    [.092,.096,.027,.111],[.13,.061,.021,.106],[.138,.009,.008,.098]]);
  box(pack,web,0,.035,.151,.085,.051,.008);
  box(pack,trim,0,.039,.157,.062,.007,.004);
  box(pack,gold,0,.026,.157,.038,.006,.004);
  for(let i=0;i<3;i++)box(pack,slate,0,-.013-i*.026,.147,.062-i*.009,.013,.009);
  suit(pack,ink,[[-.209,.067,.036,.065],[-.191,.125,.043,.082],[-.151,.13,.057,.086],[-.13,.098,.033,.075]]);
  rod(pack,gold,[.117,-.158,.106],[.179,-.158,.109],.023);
  for(const s of [-1,1]){
    rod(pack,web,[0,.134,.137],[s*.128,.178,.094],.013);
    rod(pack,trim,[0,-.076,.134],[s*.128,-.129,.097],.006);
    rod(body,slate,[s*.102,.295,-.143],[s*.159,.411,-.097],.013);
    for(let i=0;i<3;i++){
      const loop=mesh(body,new T.TorusGeometry(.025-i*.005,.004,5,14),steel,s*.133,.365-i*.031,-.132-i*.009);
      loop.rotation.y=s*.19;
    }
  }
  for(let i=0;i<3;i++)box(pack,trim,0,.069+.019*i,.151-i*.006,.044+.009*i,.006,.005);
  box(body,web,0,.255,-.153,.295,.042,.022);
  box(body,steel,0,.255,-.169,.067,.041,.009);
  suit(body,web,[[-.012,.186,.139],[.053,.179,.137]]);
  box(body,steel,0,.014,-.138,.077,.055,.014);
  const sides=[];
  for(const sign of [-1,1]){
    const s=sign;
    const arm=part(body,'Sleeve',s*.202,.366,0);
    suit(arm,ink,[[-.164,.077,.083],[-.137,.08,.086]]);
    suit(arm,trim,[[-.155,.079,.086],[-.148,.081,.087]]);
    // Sewn sleeve patch curved around the deltoid.
    function badge(m,top,bottom,half,depth){
      const shape=new T.PlaneGeometry(1,1,10,3),pos=shape.attributes.position;
      for(let i=0;i<pos.count;i++){
        const a=pos.getX(i)*half*2;
        const y=T.MathUtils.lerp(bottom,top,pos.getY(i)+.5);
        const w=.077+.115*(y+.115)+depth,d=.083+.074*(y+.115)+depth;
        pos.setXYZ(i,s*w*Math.cos(a),y,-s*d*Math.sin(a));
      }
      shape.computeVertexNormals();mesh(arm,shape,m);
    }
    badge(ink,-.027,-.121,.64,.003);
    for(let j=0;j<3;j++)badge(j===1?gold:trim,-.047-j*.016,-.055-j*.016,.43,.005);
    const fore=part(arm,'Forearm',0,-.293,0);
    // Elbow shell with a raised binding and ribbed centre.
    sphere(fore,web,0,-.021,.051,.056,.076,.027);
    sphere(fore,slate,0,-.021,.059,.051,.071,.024);
    for(let k=-2;k<=2;k++){
      const y=-.021+k*.019,z=.083-k*k*.00093;
      cord(fore,ink,[[-.033,y+.006,z-.007],[0,y,z],[.033,y+.006,z-.007]],.0026,6);
    }
    suit(fore,gold,[[-.216,.054,.054],[-.187,.056,.058]]);
    suit(fore,web,[[-.244,.047,.048],[-.235,.055,.054],[-.219,.053,.054],[-.212,.049,.05]]);
    box(fore,ink,0,-.226,.052,.061,.021,.008);
    box(fore,trim,0,-.226,.057,.032,.004,.002);
    if(s<0){
      suit(fore,web,[[-.167,.061,.064],[-.129,.065,.071]]);
      collar(fore,web,0,-.146,-.066,.046,.026);
      collar(fore,steel,0,-.146,-.08,.042,.005);
      collar(fore,trim,0,-.146,-.084,.038,.004);
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6;
        box(fore,i<3?gold:web,.031*Math.sin(a),-.146+.031*Math.cos(a),-.087,.002,.008,.002).rotation.z=-a;
      }
      rod(fore,web,[0,-.146,-.089],[.021,-.127,-.089],.0025);
    }
    // A cupped palm and curled fingers surround the actual control grip.
    // Preserve the wrist target for the seated and ragdoll arm solvers.
    const hand=part(fore,'Toggle',0,-.302,-.014);
    sphere(hand,ink,0,.036,.045,.04,.027,.009);
    for(let j=0;j<4;j++){
      const x=s*(j-1.5)*.0215,h=.027-.0028*Math.abs(j-1),r=.0109-.0006*Math.abs(j-1);
      cord(hand,web,[[x,.019,.027],[x,-.004,.025],[x,-h,.016],[x,-h,-.009],[x,-.009,-.026],[x,.01,-.023]],r,12);
      sphere(hand,web,x,.01,-.023,r,r,r);
      sphere(hand,slate,x,-.003,.033,r*.82,.013,.004);
      rod(hand,ink,[x-.006,-h+.006,.021],[x+.006,-h+.006,.021],.003);
    }
    cord(hand,web,[[-s*.033,.047,.004],[-s*.046,.021,-.017],[-s*.034,.001,-.034],[-s*.011,-.008,-.034]],.015);
    sphere(hand,ink,-s*.012,-.008,-.034,.015,.013,.014);
    const thigh=part(body,'Thigh',s*.096,-.085,.004);
    suit(thigh,web,[[-.134,.109,.114],[-.08,.111,.117]]);
    box(thigh,steel,s*.106,-.106,0,.014,.046,.057);
    box(thigh,steel,s*.12,-.191,0,.005,.013,.022);
    box(thigh,web,s*.12,-.178,0,.005,.023,.016);
    ribbon(thigh,slate,[s*.089,-.085,.075],[s*.015,-.149,.11],.036);
    ribbon(thigh,web,[s*.085,-.085,.081],[s*.009,-.149,.117],.023);
    cord(thigh,gold,[[s*.064,-.174,.087],[s*.067,-.23,.081],[s*.059,-.293,.073],[s*.05,-.332,.073]],.004);
    const shin=part(thigh,'Shin',0,-.401,0);
    sphere(shin,slate,0,0,-.023,.081,.104,.073);
    sphere(shin,web,0,-.02,-.056,.073,.08,.049);
    suit(shin,slate,[[-.278,.062,.071],[-.241,.065,.075],[-.216,.072,.082]]);
    suit(shin,gold,[[-.245,.067,.076],[-.222,.073,.083]]);
    suit(shin,web,[[-.085,.081,.09],[-.056,.081,.087]]);
    const shoe=part(shin,'Boot',0,-.359,0);
    sphere(shoe,web,0,-.019,-.041,.071,.083,.127);
    sphere(shoe,slate,0,-.058,-.118,.073,.046,.095);
    sphere(shoe,sole,0,-.093,-.061,.079,.031,.156);
    suit(shoe,web,[[-.04,.07,.078],[.018,.066,.074],[.062,.07,.079],[.071,.058,.067]]);
    box(shoe,slate,0,-.044,.078,.105,.057,.014);
    box(shoe,trim,0,-.081,.081,.116,.012,.012);
    box(shoe,gold,0,.016,.079,.022,.082,.009);
    for(let i=0;i<4;i++)rod(shoe,slate,[-.043,-.004-i*.007,-.083-i*.016],[.043,-.004-i*.007,-.083-i*.016],.005);
    for(let i=0;i<5;i++)box(shoe,web,0,-.114,-.172+.05*i,.115,.016,.018);
    const link=part(body,'Shoulder strap',s*.148,.43,-.033);
    const riser=new T.Vector3(),grip=new T.Vector3();
    // Front and rear webbing terminate in separate soft links. Keep the
    // whole assembly under one visibility switch for a hard landing.
    const tape=part(rig,'Split risers'),toggle=part(rig,'Steering toggle');
    const straps=[],ends=[new T.Vector3(),new T.Vector3()];
    for(const d of [-1,1]){
      const strap=part(tape,d<0?'Front riser':'Rear riser');
      box(strap,web,0,0,0,.039,1,.009);
      for(const x of [-.015,.015])box(strap,slate,x,0,0,.002,1,.01);
      const eyelet=part(tape,'Riser link');
      box(eyelet,ink,0,-.041,0,.044,.067,.017);
      for(const z of [-.01,.01]){
        for(const y of [-.065,-.057,-.027])box(eyelet,slate,0,y,z,.035,.002,.002);
        box(eyelet,web,0,-.017,z,.04,.009,.002);
      }
      mesh(eyelet,new T.TorusGeometry(.016,.0042,6,16),steel);
      straps.push({strap,eyelet});
    }
    const handle=part(toggle,'Brake loop');
    const guideRing=part(tape,'Brake keeper');
    mesh(guideRing,new T.TorusGeometry(.015,.0038,8,18),steel);
    box(guideRing,web,-s*.019,0,0,.015,.012,.017);
    for(const d of [-1,1]){
      ribbon(handle,gold,[d*.057,0,0],[d*.015,.069,0],.017,.012);
      rod(handle,ink,[d*.046,0,0],[d*.064,0,0],.014);
    }
    box(handle,gold,0,.069,0,.043,.019,.014);
    rod(handle,gold,[-.059,0,0],[.059,0,0],.014);
    mesh(handle,new T.TorusGeometry(.009,.0028,6,12),steel,0,.077,0);
    sides.push({sign,arm,fore,thigh,shin,shoe,hand,link,riser,grip,tape,toggle,straps,ends,handle,
      guideRing,brakeGuide:new T.Vector3(),brakeEye:new T.Vector3()});
  }
  // One generated grayscale atlas, unpacked once so mipmaps and mirrored
  // repeats never sample the adjacent material. Keep the livery as tint.
  if(typeof Image!=='undefined'){
    new T.ImageLoader().load(new URL('../assets/pilot-materials.png',import.meta.url).href,image=>{
      const w=image.width/2,h=image.height/2;
      const bind=(tile,materials,x,y,depth,contrast)=>{
        const cv=document.createElement('canvas');cv.width=cv.height=512;
        const ctx=cv.getContext('2d');
        ctx.drawImage(image,(tile%2)*w+5,(tile>>1)*h+5,w-10,h-10,0,0,512,512);
        const pixels=ctx.getImageData(0,0,512,512),d=pixels.data;
        let mean=0;
        for(let i=0;i<d.length;i+=4)mean+=d[i];
        mean/=d.length/4;
        for(let i=0;i<d.length;i+=4)d[i]=d[i+1]=d[i+2]=220+(d[i]-mean)*contrast;
        ctx.putImageData(pixels,0,0);
        const tex=new T.CanvasTexture(cv);
        tex.wrapS=tex.wrapT=T.MirroredRepeatWrapping;
        tex.repeat.set(x,y);tex.anisotropy=4;
        for(const m of materials){
          m.map=m.bumpMap=tex;m.bumpScale=depth;
          m.color.multiplyScalar(255/220);m.needsUpdate=true;
        }
      };
      bind(0,[ink,gold,slate,fabric],2,1,.011,2.1);
      bind(1,[web,trim],1,3,.006,1.05);
      bind(2,[shell],2,1,.003,1.9);
      bind(3,[sole,rubber,guard],2,2,.005,1.1);
    });
  }
  finish();
  const {fitSuit,showLegs}=makeFlightSuit(body,sides,fabric);
  // One flexible, ribbed tube. The curve is solved in torso coordinates
  // and drawn in helmet space so the cockpit hides the whole assembly.
  const steps=80,slices=10;
  const hoseGeo=new T.PlaneGeometry(1,1,slices,steps);
  const hp=hoseGeo.attributes.position,hn=hoseGeo.attributes.normal;
  hp.setUsage(T.DynamicDrawUsage);hn.setUsage(T.DynamicDrawUsage);
  const hose=mesh(head,hoseGeo,rubber);
  hose.name='Oxygen hose';
  hoseGeo.boundingSphere=new T.Sphere(new T.Vector3(),.68);
  const hosePath=new T.CubicBezierCurve3();
  const {v0:port,v1:exit,v2:bend,v3:plug}=hosePath;
  plug.set(.118,.217,-.201);
  bend.set(.136,.194,-.344);
  const centre=new T.Vector3(),along=new T.Vector3(),across=new T.Vector3();
  const radial=new T.Vector3(),axis=new T.Vector3(),qInv=new T.Quaternion();
  const circle=Array.from({length:slices+1},(_,j)=>[Math.cos(j*2*Math.PI/slices),-Math.sin(j*2*Math.PI/slices)]);
  function fitHose(){
    if(!head.visible||!harness.visible)return;
    qInv.copy(head.quaternion).invert();
    port.copy(socket).applyQuaternion(head.quaternion).add(head.position);
    exit.set(.035,-.085,-.081).applyQuaternion(head.quaternion).add(port);
    exit.z=Math.min(exit.z,-.29);
    across.set(1,0,0);
    for(let i=0;i<=steps;i++){
      const t=i/steps,u=1-t;
      hosePath.getPoint(t,centre).sub(head.position).applyQuaternion(qInv);
      along.copy(port).multiplyScalar(-u*u).addScaledVector(exit,u*u-2*t*u)
        .addScaledVector(bend,2*t*u-t*t).addScaledVector(plug,t*t).applyQuaternion(qInv).normalize();
      axis.crossVectors(along,across).normalize();
      across.crossVectors(axis,along);
      const r=.0175+.002*Math.cos(i*Math.PI/2);
      for(let j=0;j<=slices;j++){
        const k=i*(slices+1)+j;
        radial.copy(across).multiplyScalar(circle[j][0]).addScaledVector(axis,circle[j][1]);
        hp.setXYZ(k,centre.x+r*radial.x,centre.y+r*radial.y,centre.z+r*radial.z);
        radial.addScaledVector(along,.56*Math.sin(i*Math.PI/2)).normalize();
        hn.setXYZ(k,radial.x,radial.y,radial.z);
      }
    }
    hp.needsUpdate=hn.needsUpdate=true;
  }
  fitHose();
  harness.scale.setScalar(suitScale);
  const a=new T.Vector3(),dir=new T.Vector3();
  const gripAxis=new T.Vector3(),gripNormal=new T.Vector3(),gripFrame=new T.Matrix4();
  const inv=new T.Matrix4(),suspension=new T.Euler();
  const packPoint=new T.Vector3(),pose=new T.Quaternion(),lower=new T.Quaternion();
  function strap(obj,p,q){
    obj.position.copy(p).lerp(q,.5);
    dir.subVectors(p,q);obj.scale.y=dir.length();
    obj.quaternion.setFromUnitVectors(down,dir.normalize());
  }
  function update(g,settle,ended,height,slope){
    const t=g.clock,f=g.fill,open=g.lines;
    const land=smoothstep(settle,0,.69),hang=smoothstep(f,0,.76)*(1-land);
    const flying=ended?1-land:1;
    // Late line stretch picks the shoulders up first. The legs trail
    // through the first pull and swing forward as the wing catches air.
    const deployment=g.deployTime;
    const seat=g.seated*flying,hatch=g.hatch*flying;
    const air=(1-seat-hatch)*(1-.64*smoothstep(deployment,.55,.99)-.36*smoothstep(deployment,.99,1.72))*flying;
    const snap=g.stretch*g.ram*flying, surge=g.bloom*g.ram*flying;
    const track=g.track,deploy=smoothstep(g.opening,-.01,.19)*(1-smoothstep(g.opening,.22,.52));
    const brace=g.catch*flying;
    const tuck=hang*smoothstep(height,1,7);
    const crouch=ended ? Math.sin(Math.PI*smoothstep(settle,0,.86)):0;
    const breath=Math.sin(settle*2.35),shift=.026+.011*Math.sin(settle*1.6);
    const rest=smoothstep(settle,.02,.36);
    const pitchSlope=slope?clamp(-slope.z,-.4,.4):0,rollSlope=slope?clamp(slope.x,-.4,.4):0;
    const dip=.027+.105*crouch+.003*breath+Math.abs(.154*rollSlope+.088*pitchSlope);
    const sway=clamp(g.torso*.79+.09*g.steer,-.96,.96)*hang;
    const lean=clamp(.19+.76*g.lean-.085*g.front,-.93,.84)*hang;
    const trail=g.legTrail*tuck;
    const lag=clamp(g.legSwing,-.44,.44)*tuck*(1-.63*trail);
    const kick=clamp(g.torsoRate,-1,1)*tuck;
    const loose=flying*smoothstep(height,.65,4);
    const drift=clamp(g.legDrift,-.32,.32)*loose;
    const scissor=clamp(g.scissor,-.29,.29)*loose;
    const tumble=air*(.06*g.gust-g.fallBank);
    const out=g.tipOut*flying;
    body.rotation.set((-1.34-.23*track+.042*g.gust+.13*g.brake)*air+lean+.21*brace+.24*snap-.13*surge,
      -.19*g.steer*flying+.11*kick+.7*g.twist*flying,-sway+tumble,'ZXY');
    body.rotation.x+=.12*seat-.22*hatch-.20*out;
    // Roll around the prone torso's long axis. Complete the turn instead
    // of playing it backwards when the exit pose blends into freefall.
    if(g.tipOut>0&&!ended)body.rotation.y+=2*Math.PI*smoothstep(t,0,1.04);
    harness.position.set(.21*(g.swing-g.torso)*hang+rest*shift,-rest*dip+.09*brace+.095*snap+.075*surge,.18*(g.pitch-g.lean)*hang+rest*.06*crouch).multiplyScalar(suitScale);
    body.rotation.x-=rest*(.095+.28*crouch+.016*breath);
    body.rotation.y+=rest*(.125+.025*breath);
    body.rotation.z+=rest*(.036+.018*breath);
    head.rotation.set(.76*air-.61*lean+.04*Math.cos(t*2.7)-.16*brace-.23*snap+.18*surge+rest*(.09+.18*crouch+.054*breath),
      -.54*g.steer*flying-.24*deploy+rest*(.31*Math.sin(settle*.97)-.13),.43*sway-.047*rest);
    fitHose();
    for(const side of sides){
      const {sign:s,arm,fore,thigh,shin,shoe}=side;
      const pull=s<0?g.left:g.right;
      const reach=smoothstep(deployment,.55,1.18)*flying;
      const front=g.front*reach*(1-pull);
      arm.rotation.set(.06+.36*air+.23*reach+.47*front,0,
        s*(.135+1.24*air+reach*(2.03-1.94*pull)-.27*front),'ZXY');
      fore.rotation.set(.43+.54*air+.23*front,.15*s,s*(.42*air+.79*reach+1.06*front-.44*pull*flying));
      // Release the toggles as the wing unloads. Keep elbows wide while
      // absorbing the landing, then let both hands settle outside the thigh straps.
      if(rest>0){
        const swing=Math.sin(2.1*settle+s);
        arm.rotation.x+=rest*(-.16+.065*s+.036*swing);
        arm.rotation.z+=s*rest*(.158+.27*crouch+.018*s);
        fore.rotation.x+=rest*(-.10-.045*s+.27*crouch);
        fore.rotation.z-=s*rest*(.19+.04*crouch);
      }
      if(seat+hatch>0){
        const compact=seat+hatch;
        arm.rotation.x+=.29*compact;
        arm.rotation.z+=s*.12*compact;
        fore.rotation.x+=1.46*compact;
        fore.rotation.z-=s*.59*compact;
      }
      if(air>0){
        // Belly-to-earth box position. Elbows lead a turn and the hands
        // sweep back during tracking. Aim forearms in torso space.
        const throwHand=s>0?deploy:0,turn=s*g.steer;
        dir.set(s*(.96-.55*track-.69*throwHand),.14-.92*track-throwHand-.24*turn,
          .27+.16*turn+.13*g.gust+.33*throwHand).normalize();
        pose.setFromUnitVectors(down,dir);
        arm.quaternion.slerp(pose,air);
        dir.set(s*(.15-.62*throwHand),.94-1.92*track-1.57*throwHand,
          .29+.21*turn+.09*Math.sin(3*t+s)+.69*throwHand).normalize();
        // Solve in the elbow frame. A world-space up vector here flips
        // the wrist as the hands pass through vertical during tracking.
        lower.setFromUnitVectors(down,dir.applyQuaternion(pose.invert()));
        fore.quaternion.slerp(lower,air);
      }
      thigh.rotation.set(.09+(-.26+.18*track+.14*g.brake)*air+.82*tuck+.32*crouch+.21*hang*g.brake+lag+.1*s*kick+s*scissor+.24*brace-.42*snap+.53*surge,
        -.22*drift,s*(.086+(.4-.31*track)*air+.126*tuck)-.18*kick-drift);
      shin.rotation.set(-.14-(.88-.77*track+.25*g.brake)*air-.65*tuck-.64*crouch-.68*lag+.18*s*kick-.4*brace-.31*snap+.19*surge
        +s*(.47*scissor-.13*g.scissorRate*loose),0,-.41*drift+.08*g.driftRate*loose);
      // Local -Z is forward. Let the thigh extend with the torso and
      // fold the calf behind the knee, keeping the ankle below the hip.
      const hip=clamp(-.19-.53*lean+.05*s*scissor,-.33,.36);
      thigh.rotation.x+=(hip-thigh.rotation.x)*trail+1.24*seat+.46*hatch;
      shin.rotation.x+=(-.79+.31*lean+.09*s*scissor-shin.rotation.x)*trail;
      shin.rotation.x-=1.04*seat+.62*hatch;
      shoe.rotation.set(.06-.18*air+.23*trail+.32*crouch+.14*s*scissor+.08*g.legRate*loose,.33*drift,0);
      if(rest>0){
        // Solve each leg to its own staggered footprint, including hip
        // displacement during compression. Relaxed knees, level boot soles.
        const x=s*.154-shift,z=-s*.088-.06*crouch;
        const rise=s*(.154*rollSlope+.088*pitchSlope);
        const hip=a.copy(thigh.position).applyQuaternion(body.quaternion);
        dir.set(x-hip.x,-hipToSole+.122+rise+dip-hip.y,z-hip.z);
        const length=clamp(dir.length(),.14,.7599);
        const flex=Math.acos(clamp((length*length-.401**2-.359**2)/(2*.401*.359),-1,1));
        const bend=Math.atan2(.359*Math.sin(flex),.401+.359*Math.cos(flex));
        pose.setFromUnitVectors(down,dir.normalize()).multiply(lower.setFromAxisAngle(dir.set(1,0,0),bend));
        lower.copy(body.quaternion).invert().multiply(pose);
        thigh.quaternion.slerp(lower,rest);
        shin.quaternion.slerp(lower.setFromAxisAngle(dir.set(1,0,0),-flex),rest);
        pose.multiply(lower).invert().multiply(lower.setFromEuler(suspension.set(pitchSlope,-s*.145,rollSlope,'ZXY')));
        shoe.quaternion.slerp(pose,rest);
      }
    }
    fitSuit(t,g.airspeed*flying,g.gust);
    fitRisers(g,settle,open,flying,land,f);
  }
  // The ragdoll owns the body after a hard landing. Follow its actual
  // shoulder anchors without touching the simulated joints.
  function followShoulders(){
    rig.updateWorldMatrix(true,false);
    inv.copy(rig.matrixWorld).invert();
    for(const side of sides){
      side.link.getWorldPosition(side.riser).applyMatrix4(inv);
      side.ends[0].copy(side.riser);
      side.ends[1].copy(side.riser);
      side.brakeGuide.copy(side.riser);
    }
  }
  function fitRisers(g,settle,open,flying,land,f){
    rig.updateWorldMatrix(true,false);harness.updateWorldMatrix(false,true);
    inv.copy(rig.matrixWorld).invert();
    packPoint.set(.114,-.142,.112).applyMatrix4(pack.matrixWorld).applyMatrix4(inv);
    for(const {hand,link,sign:s,riser,grip,tape,toggle,straps,ends,brakeEye,guideRing,brakeGuide,handle} of sides){
      a.setFromMatrixPosition(link.matrixWorld).applyMatrix4(inv);
      grip.setFromMatrixPosition(hand.matrixWorld).applyMatrix4(inv);
      riser.set(s*.315,.971,-.035).multiplyScalar(suitScale).applyEuler(suspension.set(g.pitch+g.sweep,0,-g.swing,'ZXY'));
      riser.lerp(a,1-open);
      const downPull=smoothstep(settle,.19,1.42)*open;
      // Let the webbing swing outside the arms and hang from the links.
      if(downPull>0){
        dir.copy(a);
        dir.x+=s*.27;dir.y-=.37;dir.z+=.17;
        riser.lerp(dir,downPull);
      }
      tape.visible=open>.01&&(!land||g.unfurl>0);
      toggle.visible=f>.35&&land<.98;
      const front=flying*g.front*(1-(s<0?g.left:g.right));
      for(let j=0;j<2;j++){
        const end=ends[j].set(s*.012,0,j?.064:-.078).applyEuler(suspension).multiplyScalar(open).add(riser);
        if(!j)end.lerp(grip,.48*front);
        const {strap:band,eyelet}=straps[j];
        strap(band,a,end);
        eyelet.position.copy(end);
        eyelet.quaternion.copy(band.quaternion);
      }
      // The brake line travels through a separate keeper on the rear tape.
      const rear=straps[1].strap;
      brakeGuide.set(s*.034,-.094,0).applyQuaternion(rear.quaternion).add(ends[1]);
      guideRing.position.copy(brakeGuide);
      guideRing.quaternion.copy(rear.quaternion);
      guideRing.rotateX(Math.PI*.5);
      // The bar follows the knuckles. Only the loop pivots about the bar.
      handle.position.copy(grip);
      gripFrame.multiplyMatrices(inv,hand.matrixWorld);
      gripAxis.setFromMatrixColumn(gripFrame,0).normalize();
      dir.subVectors(brakeGuide,grip);
      gripNormal.crossVectors(gripAxis,dir);
      if(gripNormal.lengthSq()<1e-8)gripNormal.setFromMatrixColumn(gripFrame,2);
      gripNormal.normalize();
      dir.crossVectors(gripNormal,gripAxis);
      handle.quaternion.setFromRotationMatrix(gripFrame.makeBasis(gripAxis,dir,gripNormal));
      brakeEye.set(0,.077,0).applyQuaternion(handle.quaternion).add(grip);
    }
  }
  return {harness,body,head,sides,update,followShoulders,packPoint,fitHose,fitSuit,showLegs};
}
