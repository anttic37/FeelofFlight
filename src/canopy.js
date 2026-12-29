import * as T from 'three';
import {makeGroundCloth} from './ground-cloth.js';
import {SUN_DIR} from './atmosphere.js';
import {addNear,makeTipAir} from './near-air.js';
const {smoothstep,clamp}=T.MathUtils;
const CELLS=9,N=12,M=20,WIDTH=CELLS*N+1,ROW=M+1,SIDE=WIDTH*ROW;

// One print across the span. The fine weave lives in mipmapped texture space,
// while load-bearing ribs, creases and the rolled leading edge have depth.
function ripstop(){
  const c=document.createElement('canvas');c.width=1530;c.height=512;
  const g=c.getContext('2d');
  g.fillStyle='#ff6120';g.fillRect(0,0,c.width,c.height);
  function stripe(color,start,end){
    g.fillStyle=color;
    for(const dir of [-1,1]){
      g.save();g.translate(765,0);g.scale(dir,1);
      g.beginPath();g.moveTo(start,0);
      g.bezierCurveTo(start+30,198,end-114,337,end,512);
      g.lineTo(765,512);g.lineTo(765,0);g.fill();g.restore();
    }
  }
  stripe('#fcbd44',156,402);stripe('#fffae7',192,445);
  stripe('#142c44',338,582);stripe('#407d90',378,617);stripe('#122338',422,660);
  g.fillStyle='#ffecc8';g.fillRect(0,0,c.width,9);g.fillRect(0,492,c.width,4);
  g.fillStyle='#17293c';g.fillRect(0,499,c.width,13);
  for(let i=0;i<CELLS;i++){
    const x=i*170,shade=g.createLinearGradient(x,0,x+170,0);
    for(const [a,b] of [[0,.4],[.04,.21],[.21,.04],[.52,0],[.82,.05],[.98,.25],[1,.47]])
      shade.addColorStop(a,'rgba(24,16,24,'+b+')');
    g.fillStyle=shade;g.fillRect(x,0,170,512);
  }
  for(let rib=0;rib<=CELLS;rib++){
    const x=rib*170;
    for(const y of [75,296,510]){
      g.fillStyle='#fff5ce80';g.fillRect(x-4,y-15,8,30);
      g.strokeStyle='#37282273';g.lineWidth=1;
      g.strokeRect(x-4,y-15,8,30);
      for(const d of [-1,1]){
        g.beginPath();g.moveTo(x-3,y-13*d);g.lineTo(x+3,y+13*d);g.stroke();
      }
    }
  }
  // Stitching stays on the cell boundaries. Weave comes from the nylon scan.
  for(let rib=0;rib<=CELLS;rib++)for(const d of [-1,1])for(let i=0;i<48;i++){
    const x=rib*170,y=(i*41+rib*13)%512,length=6+20*Math.sin(i*17+rib)**2;
    g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+d*5,y+1,x+d*length,y+Math.sin(i*8)*5);
    g.lineWidth=.85;g.strokeStyle=i%2?'#fef5d435':'#191a282b';g.stroke();
  }
  g.setLineDash([3,3]);g.strokeStyle='#fff7e2a0';
  for(let i=0;i<=CELLS;i++)for(const d of [-3,3]){
    g.beginPath();g.moveTo(i*170+d,0);g.lineTo(i*170+d,512);g.stroke();
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.flipY=false;
  return map;
}

// Sewn binding, corner doublers and a real opening inside each metal eye.
function sliderCloth(){
  const c=document.createElement('canvas');c.width=768;c.height=256;
  const g=c.getContext('2d');
  g.fillStyle='#ded5bf';g.fillRect(0,0,768,256);
  for(let i=0;i<768;i+=4){
    g.fillStyle=i%16?'#473c290f':'#473c291f';
    g.fillRect(i,0,1,256);g.fillRect(0,i,768,1);
  }
  g.lineWidth=28;g.strokeStyle='#35404c';g.strokeRect(0,0,768,256);
  for(const x of [0,768])for(const y of [0,256]){
    g.fillStyle='#796747';g.beginPath();g.arc(x,y,78,0,Math.PI*2);g.fill();
    g.fillStyle='#c9b797';g.beginPath();g.arc(x,y,65,0,Math.PI*2);g.fill();
    g.save();g.globalCompositeOperation='destination-out';
    g.beginPath();g.arc(x,y,27,0,Math.PI*2);g.fill();g.restore();
  }
  g.lineWidth=1.6;g.setLineDash([5,4]);g.strokeStyle='#faf1dc';
  g.strokeRect(8,8,752,240);
  g.strokeStyle='#5e503b';g.strokeRect(19,19,730,218);
  for(const x of [0,768])for(const y of [0,256]){
    g.beginPath();g.arc(x,y,53,0,Math.PI*2);g.stroke();
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

export function makeCanopy(rig){
  const fabric=new T.Group();fabric.name='Ram air canopy';rig.add(fabric);
  const geo=new T.BufferGeometry(),uv=[],index=[],colors=[],samples=[];
  const xyz=new T.Vector3();
  const cellIndex=(i,j,top)=>top*SIDE+i*ROW+j;
  const {sin,cos,PI}=Math;
  for(let top=0;top<2;top++)for(let i=0;i<WIDTH;i++)for(let j=0;j<ROW;j++){
    const u=i/(WIDTH-1),x=2*u-1,t=.5-.5*cos(PI*j/M),edge=Math.abs(x);
    const bulge=Math.sqrt(Math.max(0,1-(2*(i%N)/N-1)**2));
    const k=cellIndex(i,j,top),nose=1-smoothstep(t,0,.14);
    // Broad pressurised lobes, rolled lip and a short sewn trailing seam.
    const taper=1-smoothstep(t,.61,1);
    const h=(top?.18+.355*bulge+.21*sin(PI*t)-.093*nose:
      -.132-.231*bulge-.079*sin(PI*t)+.04*nose)*taper;
    const shade=(top?1:.77)*(.74+.26*bulge);
    uv.push(u,t);colors.push(shade,shade,shade);
    samples.push({x,t,edge,h:h*(1-.18*edge*edge),bulge,
      X:4.19*x*(1-.042*t),Y:5.74-1.51*x*x+.135*sin(PI*t)-.18*t,
      Z:(t-.48)*(3.15-.54*x*x)+.44*x*x+nose*(top?-.085:.088)-.072*bulge*t*t,fold:sin(x*135+4*t)*.014,
      front:1-smoothstep(t,.16,.66),rear:smoothstep(t,.54,1),phase:t*8+edge*4,
      pleat:sin(PI*18*x+.7*cos(t*5)),camber:sin(PI*t),
      crease:sin(PI*i/N*4+1.2*sin(8*t+x*12))*bulge,
      grain:sin(27*x+4*t)+.47*sin(63*x-7*t),rawX:i});
    if(i&&j){
      const a=k-ROW-1,b=k-ROW,d=k-1;
      if(top)index.push(a,b,k,a,k,d);else index.push(a,k,b,a,d,k);
    }
  }
  // Internal ribs and outer stabilizers. The intake stays open at the nose.
  for(let i=0;i<WIDTH;i+=N)for(let j=1;j<=M;j++){
    const a=cellIndex(i,j,0);
    index.push(a-1,a,a+SIDE,a-1,a+SIDE,a+SIDE-1);
  }
  const position=new T.BufferAttribute(new Float32Array(samples.length*3),3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',position);
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setIndex(index);
  const map=ripstop();
  const nylon=new T.TextureLoader().load(new URL('../assets/nylon.webp',import.meta.url).href,undefined,undefined,()=>{
    // Keep the livery and stitched seams if the detail image is unavailable.
    cloth.bumpMap=null;
    cloth.needsUpdate=true;
  });
  nylon.wrapS=nylon.wrapT=T.MirroredRepeatWrapping;
  nylon.repeat.set(6.7,2.52);
  nylon.anisotropy=4;
  const cloth=new T.MeshStandardMaterial({map,vertexColors:true,side:T.DoubleSide,roughness:.81,
    bumpMap:nylon,bumpScale:.006,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.065});
  // Pressure and local line load travel with the fabric, not screen UVs.
  const panel=new T.BufferAttribute(new Uint8Array(samples.length*2),2,true).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('panel',panel);
  const compile=cloth.onBeforeCompile;
  cloth.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.vertexShader='attribute vec2 panel; varying vec2 vPanel;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvPanel=panel;');
    shader.fragmentShader='varying vec2 vPanel;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 st=vMapUv*vec2(9.,3.2);
        float dx=fract(st.x+.5)-.5;
        float rib=abs(dx);
        float bind=1.-smoothstep(.012,.065,rib);
        float tail=smoothstep(.72,1.,vMapUv.y);
        float slack=1.-vPanel.x;
        float load=vPanel.y;
        float nylonValue=0.;
        #ifdef USE_BUMPMAP
          nylonValue=texture2D(bumpMap,vBumpMapUv).r-.729;
        #endif
        // Fan-shaped wrinkles run out from the actual three tab rows.
        float y=vMapUv.y;
        float dz=(y-(y<.36?.146447:y<.79?.578217:1.))*3.2;
        float fan=dx/(.085+abs(dz));
        float angle=fan*9.+dz*11.;
        float fade=1.-smoothstep(.14,1.3,fwidth(angle));
        float gathered=fade*(1.-smoothstep(.08,.47,length(vec2(dx,dz))))*load;
        float ripple=sin(angle)*sin(angle*.63+st.y);
        float crease=gathered*ripple;
        vec2 grid=st*vec2(114.,120.);
        vec2 lines=abs(fract(grid)-.5);
        float detail=1.-smoothstep(.14,.55,max(fwidth(grid.x),fwidth(grid.y)));
        float ripstop=detail*(1.-smoothstep(.03,.13,min(lines.x,lines.y)));
        float weave=clamp(1.+nylonValue*(1.68+1.52*slack+.42*tail-.4*load),.49,1.38);
        diffuseColor.rgb*=weave*(1.+.21*crease-.092*ripstop);
      `)
      .replace('#include <normal_fragment_maps>',`
        // Reuse the nylon sample for relief. Screen derivatives filter
        // fine threads without a second set of texture lookups.
        #ifdef USE_BUMPMAP
          float height=bumpScale*(nylonValue*(1.+slack-.35*load)+.66*crease-.08*ripstop);
          normal=perturbNormalArb(-vViewPosition,normal,vec2(dFdx(height),dFdy(height)),faceDirection);
        #endif
      `)
      .replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        #if NUM_DIR_LIGHTS > 0
          float through=smoothstep(-.08,.94,-dot(normal,directionalLights[0].direction));
          float layers=(1.-.78*bind)*(1.-.56*tail)*(1.-.46*gathered);
          totalEmissiveRadiance+=diffuseColor.rgb*directionalLights[0].color*
            (.215*through*layers*(.64+.36*vPanel.x));
        #endif
      `)
      .replace('#include <opaque_fragment>',`
        float grazing=1.-abs(dot(normal,normalize(vViewPosition)));
        outgoingLight*=1.+(.16+.18*load)*grazing*grazing;
        #include <opaque_fragment>
      `);
  };
  cloth.customProgramCacheKey=()=>'canopy-nylon-load-v1';
  const wing=new T.Mesh(geo,cloth);
  wing.frustumCulled=false;wing.castShadow=wing.receiveShadow=true;fabric.add(wing);
  // Reuse the two animated skins at the back of the inlet for cavity shadow.
  const throat=new T.BufferGeometry(),inside=[],lining=new Float32Array(samples.length*3);
  throat.setAttribute('position',position);
  for(let i=0;i<WIDTH;i++){
    const a=cellIndex(i,6,0),b=a-ROW;
    const light=.37+.63*samples[a].bulge;
    for(let top=0;top<2;top++){
      const shade=light*(top?.21:1);
      lining.set([.067*shade,.054*shade,.049*shade],3*(a+top*SIDE));
    }
    if(i)inside.push(a,b,b+SIDE,a,b+SIDE,a+SIDE);
  }
  throat.setAttribute('color',new T.BufferAttribute(lining,3));
  throat.setIndex(inside);
  const recess=new T.Mesh(throat,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}));
  recess.frustumCulled=false;fabric.add(recess);
  const tipAir=makeTipAir(rig);
  // One draw for all lines. Expand in view space to retain a round,
  // antialiased strand even when the real diameter is below one pixel.
  const steps=8,stations=[5,11,M],budget=512;
  // Visual radii in metres. The main bundles taper into individual lines
  // at the cascades. Keep this independent of the suspension constraints.
  const gauge={bridle:.007,leader:.009,steering:.0075,bundle:.008,branch:.0055};
  const lineGeo=new T.BufferGeometry(),indices=[];
  function buffer(name,size){
    const attr=new T.BufferAttribute(new Float32Array(4*budget*size),size).setUsage(T.DynamicDrawUsage);
    lineGeo.setAttribute(name,attr);
    return attr;
  }
  // Along-line distance stays continuous across the curved segments. A
  // signed length distinguishes spliced ends from ordinary runs of braid.
  const lay=buffer('lay',2);
  const points=buffer('position',3),tangents=buffer('along',3),radii=buffer('radiusSide',1),tints=buffer('color',3);
  for(let i=0;i<budget*4;i+=4)indices.push(i,i+1,i+2,i+2,i+1,i+3);
  lineGeo.setIndex(indices);
  const cords=new T.MeshBasicMaterial({vertexColors:true,transparent:true,side:T.DoubleSide,
    forceSinglePass:true,depthWrite:false});
  const viewport=new T.Vector4(),pixels={value:720};
  const cordCompile=cords.onBeforeCompile;
  const toWing=new T.Matrix3(),wingFrame=new T.Matrix4(),wingSun=new T.Vector3(),shadeAmount={value:0};
  const invRig=new T.Quaternion(),invWing=new T.Quaternion();
  cords.onBeforeCompile=function(shader,renderer){
    cordCompile.call(this,shader,renderer);
    shader.uniforms.uLineHeight=pixels;
    shader.uniforms.uCordSun={value:SUN_DIR};
    shader.uniforms.uToWing={value:toWing};
    shader.uniforms.uWingCentre={value:offset};
    shader.uniforms.uWingSun={value:wingSun};
    shader.uniforms.uWingShade=shadeAmount;
    const varyings='varying float edge,resolvedCord; varying vec2 braid,litCord; varying vec3 vWing;\n';
    shader.vertexShader=varyings+`
      attribute vec2 lay;
      attribute vec3 along;
      attribute float radiusSide;
      uniform float uLineHeight;
      uniform vec3 uCordSun,uWingCentre;
      uniform mat3 uToWing;
    `+shader.vertexShader
      .replace('#include <project_vertex>',`#include <project_vertex>
        vWing=uToWing*(position-uWingCentre);
        vec3 axis=mat3(modelViewMatrix)*along;
        vec3 toEye=isPerspectiveMatrix(projectionMatrix)?-mvPosition.xyz:vec3(0.,0.,1.);
        vec3 across=cross(toEye,axis);
        across/=max(length(across),.0000001);
        vec3 face=cross(axis,across);
        face/=max(length(face),.0000001);
        vec3 sun=mat3(viewMatrix)*uCordSun;
        litCord=vec2(dot(across,sun),dot(face,sun));
        vec2 side=across.xy;
        braid=lay;
        float px=2.*gl_Position.w/(projectionMatrix[1][1]*uLineHeight);
        edge=sign(radiusSide);
        float radius=abs(radiusSide);
        float minimum=mix(1.12,1.54,smoothstep(.0055,.009,radius));
        resolvedCord=smoothstep(.55,1.9,radius/max(px,.000001));
        // Leave room for the splice, even on a single straight segment.
        float width=max(radius,minimum*px)+.58*px;
        if(lay.y<0.)width*=1.+.22*resolvedCord;
        mvPosition.xy+=edge*side/max(length(side),.0000001)*width;
        gl_Position=projectionMatrix*mvPosition;`);
    shader.fragmentShader=varyings+'uniform vec3 uWingSun; uniform float uWingShade;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        float distToEnd=min(braid.x,-braid.y-braid.x);
        float xCord=edge;
        if(braid.y<0.)xCord*=1.+.22*resolvedCord*smoothstep(.028,.062,distToEnd);
        diffuseColor.a*=1.-smoothstep(mix(.49,.85,resolvedCord),1.,abs(xCord));
        // Reconstruct the round face. Alternate two crossing sets of yarn
        // and band-limit both the weave and the thread around each splice.
        // Even when a line is thinner than a pixel, light the visible
        // cylinder. Only fine yarn detail fades with projected diameter.
        float side=xCord*mix(1.17,1.,resolvedCord);
        float z=sqrt(max(0.,1.-side*side));
        float incidence=dot(vec2(side,z),litCord);
        float sun=max(0.,incidence*.88+.12);
        // Project onto the swept, arched wing in local metres. The overlay
        // has no light shadow map. Evaluate per fragment so long straight
        // runs can pass through the shadow between their two endpoints.
        float rise=max(.12,uWingSun.y);
        float depth=max(0.,-.086*vWing.x*vWing.x-vWing.y);
        vec2 hit=vWing.xz+uWingSun.xz*(depth/rise);
        depth=max(0.,-min(1.47,.086*hit.x*hit.x)-vWing.y);
        hit=vWing.xz+uWingSun.xz*(depth/rise);
        float tip=hit.x*hit.x*.057;
        float border=max(abs(hit.x)-4.08,abs(hit.y-.44*tip)-1.51+.27*tip);
        float penumbra=.13+.067*depth;
        float shade=uWingShade*(1.-smoothstep(-penumbra,penumbra,border));
        float direct=1.-.78*shade;
        // Diffuse skylight and a little warm transmission through the nylon.
        vec3 sky=mix(vec3(.365,.415,.48),vec3(.265,.294,.355),shade);
        vec3 light=sky*(.52+.48*z)+vec3(1.,.91,.76)*direct*sun*(.47+.28*z);
        light+=vec3(.15,.14,.12)*direct*pow(sun,9.)*z;
        float pitch=braid.x*107.;
        float detail=1.-smoothstep(.22,.61,fwidth(pitch));
        float angle=asin(clamp(xCord,-1.,1.));
        float fibre=sin(pitch*6.283185+angle*4.)*sin(pitch*3.141593-angle*4.);
        float wrap=1.-smoothstep(.036,.054,distToEnd);
        if(braid.y<0.){
          light*=1.-wrap*(.33+.14*detail*sin(6.283185*pitch*2.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.12,.08),wrap*.28);
        }
        diffuseColor.rgb*=light*(1.+detail*.26*fibre);`);
  };
  cords.customProgramCacheKey=()=>'canopy-braid-v3';
  const lines=new T.Mesh(lineGeo,cords);
  lines.onBeforeRender=renderer=>{pixels.value=renderer.getCurrentViewport(viewport).w;};
  lines.name='Suspension lines';lines.frustumCulled=false;lines.renderOrder=8;addNear(rig,lines);
  const cable=new T.Vector3(),fork=new T.Vector3(),anchor=new T.Vector3();
  const thread=new T.Color(0xbcb7a9),brakeThread=new T.Color(0xe78b2c),leader=new T.Color(0x788492);
  // Tapered tapes sewn into the lower skin. Each tab rotates with the
  // final branch of its line and shares the same moving rib endpoint.
  const tapeGeo=new T.BoxGeometry(1,1,1);
  const corners3=tapeGeo.attributes.position;
  const tapeTint=[];
  for(let i=0;i<corners3.count;i++){
    const bound=corners3.getY(i)<0;
    if(bound)corners3.setX(i,.29*corners3.getX(i));
    const tone=bound?.32:1;
    tapeTint.push(tone,tone,tone);
  }
  tapeGeo.setAttribute('color',new T.Float32BufferAttribute(tapeTint,3));
  tapeGeo.computeVertexNormals();
  const tabs=new T.InstancedMesh(tapeGeo,
    new T.MeshStandardMaterial({color:0x938872,vertexColors:true,side:T.DoubleSide,roughness:.89}),30);
  tabs.receiveShadow=true;
  tabs.name='Rib attachments';tabs.frustumCulled=false;fabric.add(tabs);
  tabs.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const tabAxis=new T.Vector3(),upAxis=new T.Vector3(0,1,0);
  // A billowed slider with bound edges and four moving guide rings.
  const nx=16,ny=8,slideGeo=new T.PlaneGeometry(1,1,nx,ny);
  const corners=Array.from({length:4},()=>new T.Vector3());
  const weave=slideGeo.attributes.position;
  const slider=new T.Mesh(slideGeo,new T.MeshStandardMaterial({map:sliderCloth(),alphaTest:.5,
    side:T.DoubleSide,roughness:.83}));
  slider.frustumCulled=false;slider.name='Slider';rig.add(slider);
  const eyelets=new T.InstancedMesh(new T.TorusGeometry(.028,.006,8,28),
    new T.MeshStandardMaterial({color:0xc2c9cd,metalness:.65,roughness:.32}),4);
  eyelets.frustumCulled=false;slider.add(eyelets);
  const fitting=new T.Object3D(),normal=new T.Vector3(),uAxis=new T.Vector3(),vAxis=new T.Vector3();
  const zAxis=new T.Vector3(0,0,1);
  function shapeSlider(t,amount){
    uAxis.subVectors(corners[2],corners[0]);
    vAxis.subVectors(corners[1],corners[0]);
    normal.crossVectors(vAxis,uAxis).normalize();
    fitting.quaternion.setFromUnitVectors(zAxis,normal);
    for(let i=0;i<4;i++){
      fitting.position.copy(corners[i]);fitting.updateMatrix();eyelets.setMatrixAt(i,fitting.matrix);
    }
    eyelets.instanceMatrix.needsUpdate=true;
    for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
      const u=i/nx,v=j/ny;
      uAxis.lerpVectors(corners[0],corners[2],u);
      vAxis.lerpVectors(corners[1],corners[3],u);
      const billow=sin(u*PI)*(.02+.044*sin(v*PI)+.007*sin(9*t+u*24+v*5))
        +sin(v*PI)*(.007*sin(u*39+t*4)+.009*cos(16*u+v*3));
      uAxis.lerp(vAxis,v).addScaledVector(normal,billow*amount);
      weave.setXYZ(j*(nx+1)+i,uAxis.x,uAxis.y,uAxis.z);
    }
    weave.needsUpdate=true;slideGeo.computeVertexNormals();
  }
  // Eight sewn gores, each gathered at its own bridle attachment.
  const dome=new T.SphereGeometry(.32,48,10,0,2*PI,0,PI*.54);
  const rim=dome.attributes.position,shades=new Float32Array(3*rim.count);
  for(let i=0;i<rim.count;i++){
    const across=sin(PI*(i%49)/6)**2,down=Math.floor(i/49)/10;
    const radius=1-.12*(1-across)*down;
    rim.setXYZ(i,rim.getX(i)*radius,rim.getY(i)*.67+.046*(across-.5)*down,rim.getZ(i)*radius);
    const light=1-down*(1-across)*.4;
    shades.set([light,.86*light,.69*light],3*i);
  }
  dome.setAttribute('color',new T.BufferAttribute(shades,3));dome.computeVertexNormals();
  const chute=new T.Mesh(dome,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}));
  chute.name='Pilot chute';rig.add(chute);
  const bag=new T.Mesh(new T.BoxGeometry(.37,.26,.26),new T.MeshStandardMaterial({color:0x364052}));
  bag.name='Deployment bag';rig.add(bag);
  const bridle=new T.Vector3(),apex=new T.Vector3(),centre=new T.Vector3();
  let n=0,radius=gauge.bridle,dye=thread,drift=0;
  function segment(a,b,from=0,to=a.distanceTo(b),total=to){
    const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z;
    for(let i=0;i<4;i++){
      const v=i<2?a:b;
      points.setXYZ(n,v.x,v.y,v.z);tangents.setXYZ(n,x,y,z);
      tints.setXYZ(n,dye.r,dye.g,dye.b);
      lay.setXY(n,i<2?from:to,total);
      radii.setX(n++,i%2?radius:-radius);
    }
  }
  function finishLines(){
    lineGeo.setDrawRange(0,n*1.5);
    for(const attr of [points,tangents,tints,radii,lay]){
      attr.clearUpdateRanges();attr.addUpdateRange(0,n*attr.itemSize);
      attr.needsUpdate=true;
    }
  }
  // Keep the ends sewn to the moving rib and slider. Resolve the free
  // length across the airflow, perpendicular to each line's own chord.
  const chord=new T.Vector3(),wind=new T.Vector3(),prev=new T.Vector3(),next=new T.Vector3();
  function line(a,b,slack,phase,settle,splice=false){
    chord.subVectors(b,a);
    const length=chord.length();
    const total=splice?-length:length;
    if(length<.12||(slack<.00015&&settle===0)){segment(a,b,0,length,total);return;}
    chord.multiplyScalar(1/length);
    wind.set(drift+.12*sin(phase),-.34-4*settle,1);
    wind.addScaledVector(chord,-wind.dot(chord)).normalize();
    // For a shallow parabolic bow, excess length is 8*bow^2/(3*chord).
    const sag=smoothstep(settle,0,.92);
    const bow=Math.min(length*(.21+.38*sag),Math.sqrt(.375*length*slack));
    prev.copy(a);
    for(let i=1;i<=steps;i++){
      const u=i/steps;
      next.lerpVectors(a,b,u).addScaledVector(wind,4*bow*u*(1-u)*(1+.075*sin(phase+6*u)));
      if(sag>0&&i<steps){
        // Excess line spills sideways as it touches down, retaining
        // small loops even when both endpoints are lying on the ground.
        const loop=sag*Math.min(.36,.28*slack)*sin(PI*u)*sin(phase+u*6);
        next.x+=loop*chord.z;
        next.z-=loop*chord.x;
        next.y=Math.max(next.y,groundCloth.floor(next.x,next.z)+.018);
      }
      segment(prev,next,(i-1)*length/steps,u*length,total);
      // Share a centre tangent at each bend so both ribbon edges meet,
      // even when a thick steering line passes close to the camera.
      if(i>1){
        const x=next.x-points.getX(n-8),y=next.y-points.getY(n-8),z=next.z-points.getZ(n-8);
        for(let k=n-6;k<n-2;k++)tangents.setXYZ(k,x,y,z);
      }
      prev.copy(next);
    }
  }
  const brakeLag=[0,0];
  // Rest lengths from the unbanked, inflated rib profile, measured from
  // the four slider guides. The brake cascade runs on through to the hand.
  const lengths=new Float32Array(30),correction=Array.from({length:30},()=>new T.Vector3());
  const guide=new T.Vector3(),shift=new T.Vector3(),across=new T.Vector3();
  for(let rib=0;rib<=CELLS;rib++)for(let row=0;row<3;row++){
    const a=samples[cellIndex(rib*N,stations[row],0)],sign=rib<5?-1:1;
    lengths[rib*3+row]=Math.hypot(a.X-sign*.327,a.Y+a.h-1.25,a.Z-(row===0?-.115:.053));
  }
  const guideAxis=new T.Vector3(),guideAngles=new T.Euler();
  function sliderGuide(target,side,row,g){
    const slide=.965-.29*g.unfurl-.625*g.slider;
    target.copy(side.riser).lerp(apex,slide);
    target.x+=side.sign*(.29+.22*g.bloom)*slide*g.unfurl;
    const offset=(row===0?-1:1)*(.099+.18*slide)*g.unfurl;
    target.add(guideAxis.set(0,0,offset).applyEuler(guideAngles.set(g.pitch+g.sweep,0,-g.swing,'ZXY')));
  }
  // A line can pull a tab toward the slider, never push it away.
  // Store the extension of each of the 30 runs before projection. The
  // membrane sees the filtered load on the next substep, so a sudden
  // release travels across the panel instead of snapping the whole wing.
  const stress=new Float32Array(30),slackRun=new Float32Array(30);
  const gathered=new Float32Array(SIDE),pinch=new Float32Array(SIDE);
  const nearest=new Uint8Array(SIDE),fan=new Float32Array(SIDE);
  for(let i=0;i<WIDTH;i++)for(let j=0;j<ROW;j++){
    const k=i*ROW+j,rib=Math.round(i/N);
    const row=j<8?0:j<14?1:2;
    const dx=(i/N-rib)*.91,dz=(samples[j].t-samples[stations[row]].t)*3;
    const radius=Math.sqrt(dx*dx+dz*dz);
    nearest[k]=rib*3+row;
    pinch[k]=Math.exp(-radius*radius*22);
    fan[k]=sin(5*Math.atan2(dx,Math.abs(dz)+.035)+rib)*Math.exp(-radius*4)*smoothstep(radius,0,.1);
  }
  function constrain(g,pilot,amount,dt){
    if(amount<=0){stress.fill(0);gathered.fill(0);slackRun.fill(0);return;}
    apex.fromBufferAttribute(position,cellIndex((WIDTH-1)/2,10,0));
    const attack=1-Math.exp(-dt*24),release=1-Math.exp(-dt*10);
    for(const side of pilot.sides){
      const pull=side.sign<0?g.left:g.right;
      for(let row=0;row<3;row++){
        sliderGuide(guide,side,row,g);
        const brake=row===2;
        if(brake)guide.addScaledVector(guideAxis.set(side.sign,0,0).applyEuler(guideAngles),.013);
        // Allow hand travel before the steering line comes tight. Include
        // the changing distance from the keeper to the moving slider.
        const lower=brake?side.brakeGuide:side.ends[row];
        const takeUp=brake?clamp(side.brakeEye.distanceTo(lower)+lower.distanceTo(guide)-.61,-.22,.91)
          :clamp(lower.distanceTo(guide)-.26,-.04,.2);
        for(let i=0;i<5;i++){
          const rib=side.sign<0?i:9-i,index=rib*3+row;
          const diff=correction[index].fromBufferAttribute(position,cellIndex(rib*N,stations[row],0)).sub(guide);
          const length=Math.max(.1,diff.length());
          const excess=length-lengths[index]+takeUp;
          diff.multiplyScalar(-amount*Math.max(0,excess)/length);
          const factor=brake?(.14+.86*pull):(.62+.25*g.load+(row===0?.34*g.front:0));
          const load=amount*clamp(factor*smoothstep(excess,-.16,.11)+Math.max(0,excess)*.64,0,1.35);
          stress[index]+=(load-stress[index])*(load>stress[index]?attack:release);
          slackRun[index]=amount*clamp(-excess,0,.45);
        }
      }
    }
    // Distribute most of the pull along the ribs, leaving a local dimple
    // and a fan of tension folds at the reinforced patch on the lower skin.
    const coords=position.array;
    for(let i=0;i<WIDTH;i++){
      const rib=Math.min(CELLS-1,Math.floor(i/N)),u=i/N-rib;
      for(let j=0;j<=M;j++){
        const row=j<=stations[1]?0:1,k=rib*3+row;
        const v=clamp((samples[j].t-samples[stations[row]].t)/
          (samples[stations[row+1]].t-samples[stations[row]].t),0,1);
        shift.lerpVectors(correction[k],correction[k+3],u);
        across.lerpVectors(correction[k+1],correction[k+4],u);
        shift.lerp(across,v);
        const h=i*ROW+j,id=nearest[h],p=3*h,q=p+SIDE*3;
        const tail=samples[h].rear;
        const base=.92+.08*pinch[h];
        const tension=stress[id]*amount;
        const fold=tension*(.052*fan[h]-.044*pinch[h]);
        const bottom=fold*(1-pinch[h]);
        const top=bottom*tail+.016*tension*pinch[h]*(1-tail);
        const x=base*shift.x,y=base*shift.y,z=base*shift.z;
        coords[p]+=x+axisY.x*bottom;coords[p+1]+=y+axisY.y*bottom;coords[p+2]+=z+axisY.z*bottom;
        coords[q]+=x+axisY.x*top;coords[q+1]+=y+axisY.y*top;coords[q+2]+=z+axisY.z*top;
        gathered[h]=stress[k]*(1-u)*(1-v)+stress[k+3]*u*(1-v)+stress[k+1]*(1-u)*v+stress[k+4]*u*v;
      }
    }
  }
  const axisY=new T.Vector3();
  const axes=new T.Euler(),rotation=new T.Quaternion(),trim=new T.Quaternion(),offset=new T.Vector3();
  const groundCloth=makeGroundCloth(rig,position,panel,samples,ROW,lengths,stations);
  // Nine linked air chambers and a flexible trailing seam. Sample the
  // spring states continuously across ribs so the panels never split.
  const puff=new Float32Array(CELLS),rate=new Float32Array(CELLS);
  const hem=new Float32Array(CELLS),velocity=new Float32Array(CELLS);
  // Each panel has three pressure stations along its chord. Rib seams
  // pin the edges, the loose cloth between them lags behind a brake pull.
  const lobes=new Float32Array(CELLS*3),lobeSpeed=new Float32Array(CELLS*3);
  const pressureAt=new Float32Array(WIDTH),edgeAt=new Float32Array(WIDTH);
  // A light membrane over the inflated profile. One transverse displacement
  // per pair of skin vertices preserves thickness and the sewn trailing edge.
  const sheet=new Float32Array(SIDE),speedY=new Float32Array(SIDE);
  const tie=new Float32Array(SIDE),arch=new Float32Array(SIDE);
  for(let i=0;i<WIDTH;i++)for(let j=0;j<ROW;j++){
    const k=i*ROW+j,a=samples[k];
    const dist=Math.min(...stations.map(s=>Math.abs(s-j)));
    tie[k]=1-(1-smoothstep(dist,0,4))*(1-a.bulge*a.bulge);
    arch[k]=sin(PI*(i%N)/N);
  }
  const waveA=new Float32Array(ROW),waveB=new Float32Array(ROW);
  const cosA=new Float32Array(ROW),cosB=new Float32Array(ROW);
  let phaseAir=0;
  function flex(dt,g){
    // Accumulate forces before moving any node, so neither wing favours
    // the sweep direction. Seam anchors transfer load into adjacent bays.
    const wind=clamp(g.airspeed/14,0,1.8);
    const cross=clamp(.24*g.rollRate+.28*g.swingRate+.21*g.gust,-.7,.7);
    phaseAir+=dt*9.6*wind;
    const tension=clamp(g.load,.53,1.65);
    const press=clamp(g.load-1,-.65,.85);
    for(let j=0;j<ROW;j++){
      const a=phaseAir-9*samples[j].t+g.gust,b=1.74*phaseAir-15*samples[j].t;
      waveA[j]=sin(a);cosA[j]=cos(a);waveB[j]=sin(b);cosB[j]=cos(b);
    }
    for(let i=0;i<WIDTH;i++){
      const left=i?ROW:0,right=i<WIDTH-1?ROW:0;
      const x=samples[i*ROW].x,tip=x*x;
      const pull=g.left+(g.right-g.left)*smoothstep(x,-.34,.34);
      const load=clamp(.16*press+.12*x*g.rollRate-.095*g.pitchRate,-.32,.32);
      const twist=.068*tip*(x*g.rollRate+g.gust)-.042*g.front;
      const angle=(5+3*cross)*x;
      const ca=cos(angle),sa=sin(angle),cb=.45*cos(7*x),sb=.45*sin(7*x);
      for(let j=0;j<ROW;j++){
        const k=i*ROW+j,a=samples[k],y=sheet[k];
        const span=sheet[k-left]+sheet[k+right]-2*y;
        const chord=sheet[j?k-1:k]+sheet[j<M?k+1:k]-2*y;
        const wave=waveA[j]*ca+cosA[j]*sa+waveB[j]*cb-cosB[j]*sb;
        const localLoad=gathered[k];
        const loose=1-smoothstep(localLoad,.08,1.1);
        const flap=wave*wind*(.62+1.24*loose)*(.009+.013*tip+.028*a.rear+.018*pull*a.rear);
        const billow=arch[k]*(load*a.camber+.035+.085*pull*a.rear);
        const target=tie[k]*(billow+flap+twist*(1-2*a.t));
        const force=(288*tension+175*localLoad)*span+(162+94*localLoad)*chord
          +94*(target-y)-360*(1-tie[k])*y;
        speedY[k]+=dt*(force-(6.4+4.5*localLoad)*speedY[k]);
      }
    }
    for(let k=0;k<SIDE;k++)sheet[k]+=dt*speedY[k];
  }
  let lastTime=-1;
  function inflate(g,time){
    if(lastTime<0||time<lastTime){
      stress.fill(0);gathered.fill(0);slackRun.fill(0);
      sheet.fill(0);speedY.fill(0);
      phaseAir=0;
      puff.fill(0);rate.fill(0);hem.fill(0);velocity.fill(0);
      lobes.fill(0);lobeSpeed.fill(0);
      brakeLag[0]=g.left;brakeLag[1]=g.right;
      lastTime=time;
    }
    let remaining=Math.min(.1,time-lastTime);
    lastTime=time;
    while(remaining>0){
      const dt=Math.min(remaining,1/90);
      remaining-=dt;
      if(g.fill>.45)flex(dt,g);
      else phaseAir+=dt*clamp(g.airspeed*.63,0,21);
      brakeLag[0]+=(g.left-brakeLag[0])*dt*5;
      brakeLag[1]+=(g.right-brakeLag[1])*dt*5;
      for(let i=0;i<CELLS;i++){
        const x=(i-4)/4,l=Math.max(0,i-1),r=Math.min(CELLS-1,i+1);
        const pull=g.left+(g.right-g.left)*smoothstep(x,-.37,.37);
        const air=sin(.51*phaseAir+3*x+.7*g.gust)+.47*sin(.98*phaseAir-6*x);
        const ram=(clamp((g.airspeed-13)*.009,-.11,.07)-.19*(1-smoothstep(g.airspeed,3,11)))*g.slider;
        const brakeLoad=(stress[3*i+2]+stress[3*i+5])*.5;
        const onset=.52*x*x+.065*x*g.gust;
        const target=smoothstep(g.fill,onset,.16+.75*x*x+.055*x*g.gust)*
          (.93+.085*g.inflation+ram+.037*air-.056*pull+.043*clamp(g.load-1,-1,1));
        rate[i]+=(166*(target-puff[i])+28*(puff[l]+puff[r]-2*puff[i])-14*rate[i])*dt;
        const load=.033*air+.064*x*g.rollRate-(.24*pull+.14*brakeLoad)*(.89+.11*x*x);
        velocity[i]+=(126*(load-hem[i])+40*(hem[l]+hem[r]-2*hem[i])-9*velocity[i])*dt;
        for(let j=0;j<3;j++){
          const k=3*i+j;
          const tension=(j===0?-.11*g.front:j===2?-.19*pull:.045*g.load);
          const lineLoad=.5*(stress[k]+stress[k+3]);
          const drive=puff[i]*(1+tension+.049*(1.42-lineLoad)*sin(phaseAir*.68-1.6*j+3.1*x)
            +.041*(lineLoad-.55));
          const neighbours=lobes[3*i+Math.max(0,j-1)]+lobes[3*i+Math.min(2,j+1)];
          lobeSpeed[k]+=(118*(drive-lobes[k])+24*(neighbours-2*lobes[k])-14*lobeSpeed[k])*dt;
        }
      }
      for(let i=0;i<CELLS;i++){puff[i]+=dt*rate[i];hem[i]+=dt*velocity[i];}
      for(let i=0;i<lobes.length;i++)lobes[i]+=dt*lobeSpeed[i];
    }
    for(let i=0;i<WIDTH;i++){
      const k=clamp(i/N-.5,0,CELLS-1),j=Math.min(CELLS-2,Math.floor(k)),u=k-j;
      pressureAt[i]=puff[j]+u*(puff[j+1]-puff[j]);
      edgeAt[i]=hem[j]+u*(hem[j+1]-hem[j]);
    }
  }
  function flyingShape(g,pilot){
    const t=g.clock,f=g.fill,open=g.lines,out=g.unfurl;
    const dt=lastTime<0||t<lastTime?0:Math.min(.1,t-lastTime);
    inflate(g,t);
    // Riser angle follows the hanging load; wing roll leads the harness.
    const hang=g.swing,bank=g.bank;
    const pitch=g.pitch+g.sweep;
    // Rotate the suspension and wing together. Limit relative roll once
    // loaded so the inside tip cannot pivot down around the centre cell.
    const lead=.79*(bank-hang)+g.twist;
    const loaded=smoothstep(f,.58,.96);
    const roll=lead+(clamp(lead,-.065,.065)-lead)*loaded;
    rotation.setFromEuler(axes.set(pitch,0,-hang,'ZXY'));
    // The lines come tight before the fabric spreads. A brief elastic
    // recoil gives way to the second, broader catch as the slider runs.
    const recoil=g.ram*(.12*g.stretch-.17*g.bloom);
    offset.set(0,5.74+recoil,0).applyQuaternion(rotation);
    rotation.multiply(trim.setFromEuler(axes.set(g.foilPitch+.85*g.sweep-pitch,g.twist,-roll,'ZXY')));
    const l=g.left,r=g.right;
    // Width is held back by the slider even as the centre chambers round out.
    const span=.019+.094*out+.18*smoothstep(f,.05,.31)+.707*g.slider;
    const skew=clamp(.032*g.crossFlow+.11*g.gust+.24*g.twist,-.19,.19);
    const bundled=out*(1-g.slider);
    const release=g.bloom*g.ram;
    const pulse=.116*release-.039*g.stretch;
    // The lines take the first shock while the slider still bundles them.
    const snatch=bundled*clamp(.72*g.shock+.12*Math.min(2,g.load),0,1);
    const flap=sin(24*t)*bundled;
    const whip=(sin(11*t)*.09+.62*skew)*bundled;
    const wave=sin(t*3.1),gust=cos(t*2.35);
    const flexWeight=smoothstep(f,.45,.97);
    const strain=clamp(Math.abs(g.pitchRate)*.24+Math.abs(g.rollRate)*.19,0,.53);
    // One evaluation per top/bottom pair. The two skins share their
    // motion at the hem. Between the ribs the pressure separates them.
    const stream=clamp(g.airspeed/16,0,1.7);
    for(let k=0;k<SIDE;k++){
      const a=samples[k],s=l+(r-l)*smoothstep(a.x,-.27,.27);
      const tip=a.edge*a.edge;
      const p=pressureAt[a.rawX];
      const deflect=a.rear*(s*(.24+.043*tip+.043*(1-a.bulge))-edgeAt[a.rawX])*f;
      const noseDrop=.205*g.front*a.front*(1-.18*tip);
      const openingPull=snatch*pinch[k];
      const tension=clamp(gathered[k]*.83+openingPull,0,1);
      const breeze=stream*(1-.66*tension);
      const ripple=g.flutter*(.19+1.55*a.rear+.51*tip)*(.46+breeze)*sin(a.phase-1.22*phaseAir+3*a.x);
      const width=span*(1-.48*bundled*tip+.042*release+skew*a.x*bundled);
      const slack=clamp(1-p,0,1);
      const wrinkle=a.fold*(1-a.bulge)*(.41+.7*a.rear)+a.crease*(.004+.022*slack+.009*s);
      // Unpressurised tips hang below the centre and unfold last.
      // Keep seam displacement common to the top and bottom skins.
      const curl=slack*smoothstep(a.edge,.61,1)*out;
      const droop=slack*tip*(1.22+.56*span)*out*(1+(.11*flap+skew*bundled)*a.x);
      // Unloaded outer panels fold in underneath. The two sides catch
      // air at different times and retain their folds until pressurised.
      const gather=curl*(.075*a.pleat+.051*a.grain+.062*sin(a.phase+16*t+4*a.x));
      const tuck=curl*(.21+.53*width)*a.x;
      // Gathered brake line points leave a scallop between adjacent ribs.
      const bow=arch[k]*a.rear*(.032+.082*s+.074*tension+.036*strain+.021*a.grain)*flexWeight;
      const pleats=(1-a.bulge)*a.fold*(.46+1.36*s+strain+.86*g.front*a.front);
      const gatherFold=a.crease*a.rear*(.012+.027*s+.02*strain+.022*tension);
      const bend=flexWeight*(sheet[k]+pleats+gatherFold)+bow-.06*openingPull;
      const bay=3*Math.min(CELLS-1,Math.floor(a.rawX/N)),u=1-a.t;
      const pressure=u*u*lobes[bay]+2*u*a.t*lobes[bay+1]+a.t*a.t*lobes[bay+2];
      const fill=clamp(pressure,0,1.18);
      const skinWave=sin(a.phase+2*a.x-.61*phaseAir);
      const flutter=breeze*sin(phaseAir*1.82-18*a.t+6*a.x+a.pleat)*(.024+.065*a.rear);
      const lift=Math.max(.045,.07+(.93+pulse)*p+.78*a.bulge*(pressure-p)
        +flexWeight*arch[k]*(.13+.11*a.camber-.075*a.rear*s+flutter+.057*skinWave));
      const billow=.031*a.bulge*a.camber*p*skinWave;
      const crease=.012*a.pleat*(1-a.bulge)*(1+2*s*a.rear);
      const depth=.58*a.x*p*width;
      const posX=a.X*width*(1-.19*slack)+(.017+.073*bundled)*slack*a.pleat+whip*a.t-tuck+gather;
      const streamer=bundled*(1-.58*p)*(a.t-.5);
      const posY=-1.52*streamer+(a.Y-5.74)*width+bend-deflect-noseDrop+wrinkle+ripple+(.078*wave-.11*s)*tip*out-droop
        +a.grain*(.024*slack+.016*a.rear)+.088*a.bulge*a.rear*out+billow+crease
        +.28*release*a.camber*(1-tip)+bundled*(.058*flap*a.pleat+.075*a.grain);
      const chordScale=(.046+.44*out+.514*f+.13*release)*(1-.32*curl)*(1-.57*bundled);
      const posZ=-(.12+.34*a.rear*s)*deflect+.57*bow+.041*tip*gust*out+(.053+.081*bundled)*slack*a.pleat+gather;
      for(let i=k;i<2*SIDE;i+=SIDE){
        const skin=samples[i];
        panel.array[i*2]=Math.min(255,fill*255);
        panel.array[i*2+1]=tension*(i<SIDE?255:125);
        xyz.set(posX+depth*skin.h,posY+lift*skin.h,posZ+skin.Z*chordScale);
        xyz.applyQuaternion(rotation).add(offset);
        if(open<1)xyz.lerp(pilot.packPoint,1-open);
        position.setXYZ(i,xyz.x,xyz.y,xyz.z);
      }
    }
    axisY.set(0,1,0).applyQuaternion(rotation);
    constrain(g,pilot,smoothstep(g.slider,.63,1)*smoothstep(f,.75,.99),dt);
  }
  function update(g,pilot,settle,ground,landed,day,version,impact,wind){
    const t=g.clock,f=g.fill,open=g.lines,out=g.unfurl,l=g.left,r=g.right;
    const bundled=out*(1-g.slider),loaded=smoothstep(f,.58,.96);
    const resting=landed&&out>0;
    if(!resting)groundCloth.reset();
    chute.visible=g.extraction>0&&f<.98&&!landed;
    bag.visible=open>0&&out<1&&!landed;
    slider.visible=out>.15;
    fabric.visible=out>0;
    lines.visible=landed?resting:open>0||chute.visible;
    if(!lines.visible&&!fabric.visible){lastTime=-1;tipAir(g,position,0,0,true,day);return;}
    if(!groundCloth.active)flyingShape(g,pilot);
    if(fabric.visible&&(!resting||groundCloth.update(g,pilot,settle,ground,version,impact))){
      panel.needsUpdate=true;
      position.needsUpdate=true;
      geo.computeVertexNormals();
    }
    tipAir(g,position,cellIndex(0,M,0),cellIndex(WIDTH-1,M,0),landed,day,wind);
    recess.material.color.setScalar(.05+.95*day);
    cloth.emissiveIntensity=(.056+.052*g.inflation)*day;
    lines.material.color.setScalar(.085+.81*day);
    invWing.copy(rotation).invert();
    toWing.setFromMatrix4(wingFrame.makeRotationFromQuaternion(invWing));
    wingSun.copy(SUN_DIR).applyQuaternion(invRig.copy(rig.quaternion).invert()).applyQuaternion(invWing);
    shadeAmount.value=smoothstep(wingSun.y,.06,.25)*smoothstep(g.slider,.3,.95)
      *(1-smoothstep(settle,0,.8));
    tabs.visible=out>.15;
    lines.material.opacity=.96*g.extraction;
    // Loose spans share the lateral airflow as the harness swings.
    drift=clamp(.17*g.rollRate+.28*g.swingRate+.058*g.gust,-.32,.32);
    n=0;radius=gauge.bridle;dye=leader;
    apex.fromBufferAttribute(position,cellIndex((WIDTH-1)/2,10,1));
    if(chute.visible){
      bridle.copy(apex);
      const trailing=g.sweep+g.slider*.92+.08*sin(9*t)*out;
      if(bag.visible){
        bag.position.copy(bridle);bag.rotation.x=trailing;
        bag.scale.setScalar(smoothstep(open,0,.14)*(1-out));
      }
      const toss=1-open,catchAir=smoothstep(g.extraction,.13,.95);
      // Toss out of the burble, then stream along the relative wind.
      guideAxis.set(.13*sin(8*t)+toss*(1.74-.85*catchAir)+.11*g.twist,
        cos(trailing)*(.09+catchAir),sin(trailing)+.24*toss).normalize();
      chute.position.copy(bridle).addScaledVector(guideAxis,2.14*g.extraction);
      chute.quaternion.setFromUnitVectors(upAxis,guideAxis);
      const spread=g.extraction*(1-smoothstep(f,.52,.99));
      chute.scale.set(spread*(.25+.75*catchAir),spread,spread*(.25+.75*catchAir));
      fork.copy(chute.position).lerp(bridle,.22*chute.scale.y);
      line(bridle,fork,.22*(1-catchAir)+.009*toss,6*t,0);
      radius=gauge.branch;
      for(let j=0;j<8;j++){
        cable.fromBufferAttribute(rim,490+j*6).multiply(chute.scale)
          .applyQuaternion(chute.quaternion).add(chute.position);
        segment(fork,cable);
      }
    }
    if(open<=0){finishLines();return;}
    apex.fromBufferAttribute(position,cellIndex((WIDTH-1)/2,10,0));
    const spill=.076*bundled*(1-g.stretch);
    const drop=smoothstep(settle,.09,1.3);
    const dirX=apex.x+.16*(impact?.wind?.x??0),dirZ=apex.z+.16*(impact?.wind?.z??0);
    const reachSlider=.94/Math.max(.7,Math.hypot(dirX,dirZ));
    for(const side of pilot.sides){
      const pull=side.sign<0?l:r;
      const loose=Math.max(0,brakeLag[side.sign<0?0:1]-pull);
      const unload=clamp(1-g.load+.21*g.rollRate*side.sign,0,1);
      for(let row=0;row<3;row++){
        const brake=row===2;
        const corner=(side.sign>0?2:0)+(row===0?0:1);
        sliderGuide(fork,side,row,g);
        if(resting){
          // Collapse the slider just beyond the boots, toward the falling
          // wing. The lower runs remain attached to the shoulder tapes.
          guide.set(side.sign*.215+dirX*reachSlider,0,dirZ*reachSlider+(row===0?-.086:.086));
          guide.y=groundCloth.floor(guide.x,guide.z)+.043;
          fork.lerp(guide,drop);
        }
        if(!brake)corners[corner].copy(fork);
        anchor.copy(side.ends[row===0?0:1]);
        dye=brake?brakeThread:leader;
        radius=brake?gauge.steering:gauge.leader;
        if(brake)anchor.copy(side.brakeGuide);
        if(brake&&side.toggle.visible)
          line(side.brakeEye,anchor,.008*(1-pull)+loose*.043+.12*drop,t*6,settle,true);
        if(brake)fork.addScaledVector(guideAxis.set(side.sign,0,0).applyEuler(guideAngles),.013);
        line(anchor,fork,spill*.17+.055*drop,side.sign+t*4,settle,true);
        if(!fabric.visible){segment(fork,apex);continue;}
        // Five upper attachments per row. Pair neighbouring suspension
        // lines above the slider, fan brake lines across the trailing hem.
        const branches=brake?1:3;
        for(let branch=0;branch<branches;branch++){
          const first=brake?0:branch*2,last=brake?5:Math.min(5,first+2);
          const phase=6.4*t+first*.71+row;
          const free=brake?(.019+.14*loose)*(1-smoothstep(pull,.02,.43)):.00032+.009*unload*unload;
          let reach=0;
          centre.set(0,0,0);
          for(let i=first;i<last;i++){
            const rib=side.sign<0?i:9-i;
            reach+=lengths[rib*3+row];
            centre.add(cable.fromBufferAttribute(position,cellIndex(rib*N,stations[row],0)));
          }
          centre.multiplyScalar(1/(last-first));
          const split=loaded*(brake ? .48 : last-first===1 ? 0 : .35);
          const spare=drop*Math.max(0,reach/(last-first)-centre.distanceTo(fork));
          centre.lerp(fork,1-split);
          if(spare>0&&split>0){
            centre.y=Math.max(groundCloth.floor(centre.x,centre.z)+.025,
              centre.y-Math.sqrt(spare)*split*1.72);
          }
          dye=brake?brakeThread:thread;radius=brake?gauge.steering:gauge.bundle;
          if(split>0)line(fork,centre,(spill+free+spare)*split,phase,settle,true);
          dye=thread;radius=gauge.branch;
          for(let i=first;i<last;i++){
            const rib=side.sign<0?i:9-i;
            cable.fromBufferAttribute(position,cellIndex(rib*N,stations[row],0));
            if(tabs.visible){
              tabAxis.subVectors(cable,centre).normalize();
              fitting.quaternion.setFromUnitVectors(upAxis,tabAxis);
              fitting.position.copy(cable).addScaledVector(tabAxis,-.022*out);
              fitting.scale.set(.068*out,.076*out,.014*out);
              fitting.updateMatrix();
              tabs.setMatrixAt(3*rib+row,fitting.matrix);
            }
            const id=rib*3+row;
            const slack=free*(1-.66*smoothstep(stress[id],.1,1))+.12*slackRun[id]
              +(brake?0:.012*Math.max(0,1-pressureAt[rib*N]));
            const excess=drop*Math.max(0,lengths[id]*(1-split)-centre.distanceTo(cable));
            const sag=(1-split)*(spill+slack*loaded*(1+.19*sin(phase)));
            line(centre,cable,sag*(1-drop)+excess,phase+i,settle,true);
          }
        }
      }
    }
    if(tabs.visible)tabs.instanceMatrix.needsUpdate=true;
    if(slider.visible){
      fitting.scale.setScalar(1);
      shapeSlider(t,out*(1-.82*drop));
    }
    finishLines();
  }
  // Keep the main in world space after release. Only the detached fabric
  // and a light set of trailing lines need animation while the reserve flies.
  let loose=null;
  function clearLoose(){
    if(!loose)return;
    loose.shell.removeFromParent();
    loose.shell.geometry.dispose();
    loose.ends.geometry.dispose();loose.ends.material.dispose();
    loose=null;
  }
  function release(scene,pilot,velocity,torn=false){
    clearLoose();
    const shell=new T.Mesh(geo.clone(),cloth);
    shell.name=torn?'Torn canopy':'Released main';
    if(torn){
      // Open two ragged seams through both skins of the unloaded streamer.
      const indices=shell.geometry.index.array;
      for(let k=0;k<indices.length;k+=3){
        const {x,t}=samples[indices[k]];
        if(Math.abs(x-.29+.06*sin(17*t))<.055||Math.abs(x+.43)<.04&&t>.19)
          indices[k+1]=indices[k+2]=indices[k];
      }
    }
    shell.receiveShadow=shell.castShadow=true;
    const attr=shell.geometry.attributes.position;
    const centre=new T.Vector3().fromBufferAttribute(position,cellIndex((WIDTH-1)/2,10,0));
    shell.geometry.translate(-centre.x,-centre.y,-centre.z);
    rig.localToWorld(shell.position.copy(centre));
    rig.getWorldQuaternion(shell.quaternion);
    const leads=[];
    for(let rib=0;rib<=CELLS;rib++){
      const side=pilot.sides.find(s=>s.sign===(rib<5?-1:1));
      for(const row of stations)leads.push({k:cellIndex(rib*N,row,0),end:side.riser.clone().sub(centre)});
    }
    const cordPoints=new T.BufferAttribute(new Float32Array(leads.length*6*3),3);
    const ends=new T.LineSegments(new T.BufferGeometry().setAttribute('position',cordPoints),
      new T.LineBasicMaterial({color:0xbdb6a8,transparent:true,opacity:.6,depthWrite:false}));
    ends.frustumCulled=shell.frustumCulled=false;
    shell.add(ends);scene.add(shell);
    loose={torn,shell,attr,base:attr.array.slice(),ends,leads,cordPoints,v:velocity.clone(),age:0,next:0,rest:false};
    hideWing();
  }
  function driftAway(dt,wind,terrain,player){
    if(!loose)return;
    const {shell,v,attr,base,ends,leads,cordPoints}=loose,p=shell.position;
    if(p.distanceToSquared(player)>220*220){clearLoose();return;}
    if(loose.rest)return;
    const t=loose.age+=dt,fold=smoothstep(t,0,loose.torn?.35:2.4);
    v.x=T.MathUtils.damp(v.x,wind.x,2.3,dt);
    v.z=T.MathUtils.damp(v.z,wind.z,2.3,dt);
    v.y=T.MathUtils.damp(v.y,loose.torn?-15:-.75-3.6*fold,4.2,dt);
    p.addScaledVector(v,dt);
    shell.rotateY(dt*.42*fold);
    if(t<loose.next)return;
    loose.next=t+(t<3?1/30:1/12);
    const floor=terrain(p.x,p.z);
    const land=1-smoothstep(p.y-floor,0,4);
    if(p.y<=floor){p.y=floor;loose.rest=true;}
    for(let i=0;i<attr.count;i++){
      const {x,t:u}=samples[i],j=i*3;
      const wave=loose.torn?1.7*sin(11*x+6*u+17*t):sin(9*x+3*u+t*4);
      const y=base[j+1]*(1-fold)-fold*(2.8*x*x+.48*wave+.33*sin(15*u+3*x+t*6));
      attr.setXYZ(i,base[j]*(1-.55*fold)+.27*fold*wave,
        Math.max(floor-p.y+.04,y*(1-land)+land*(.14+.09*wave+.05*sin(25*u))),
        base[j+2]*(1-.46*fold)+fold*.4*sin(8*x+t*3));
    }
    attr.needsUpdate=true;shell.geometry.computeVertexNormals();
    let n=0;
    const drop=smoothstep(t,0,1.3);
    ends.visible=p.y>floor+.2;
    for(const {k,end} of leads){
      const x=attr.getX(k),y=attr.getY(k),z=attr.getZ(k);
      let a=x,b=y,c=z;
      for(let j=1;j<=3;j++){
        const u=j/3;
        cordPoints.setXYZ(n++,a,b,c);
        a=x+u*((end.x-x)*(1-drop)+drop*(.52*sin(t*5+u*3+k)-.26*x));
        b=Math.max(floor-p.y+.02,y+u*((end.y-y)*(1-drop)-5.8*drop));
        c=z+u*((end.z-z)*(1-drop)+drop*(.3*cos(k+t*4+u*5)+.46));
        cordPoints.setXYZ(n++,a,b,c);
      }
    }
    cordPoints.needsUpdate=true;
  }
  function hideWing(){
    lastTime=-1;groundCloth.reset();
    lines.visible=slider.visible=fabric.visible=bag.visible=chute.visible=false;
    lineGeo.setDrawRange(0,0);
  }
  function reset(){clearLoose();hideWing();}
  return {update,reset,release,driftAway,centre:apex,get touched(){return groundCloth.touched;}};
}
