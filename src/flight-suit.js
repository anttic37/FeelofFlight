import * as T from 'three';

const {cos,sin,PI}=Math,{clamp,smoothstep:step,lerp}=T.MathUtils;
const tau=2*PI;

// One indexed shell. Shared vertices along the armholes and the saddle
// prevent light leaking through the joints, even in a hard landing.
export function makeFlightSuit(body,sides,material){
  const pos=[],uv=[],indices=[],lowerIndices=[],weights=[],ids=[],colors=[],folds=[],seams=[];
  const navy=new T.Color(0x304058),orange=new T.Color(0xf87a23),cuffColor=new T.Color(0x1b2533);
  const tint=new T.Color();
  // Work in torso space. In world space the skinning palette loses fine
  // detail at the U-2's altitude. Each joint has a half-angle helper so
  // a flexed elbow retains its volume even when the wrist comes right up.
  const bones=[new T.Bone()],joints=[];
  function joint(node,parent){
    const mid=bones.length;
    bones.push(new T.Bone(),new T.Bone());
    joints.push({node,parent,mid});
    return mid+1;
  }
  const arms=[],legs=[];
  for(const side of sides){
    const upper=joint(side.arm,0),lower=joint(side.fore,upper);
    const thigh=joint(side.thigh,0),shin=joint(side.shin,thigh);
    arms.push([upper,lower]);legs.push([thigh,shin]);
  }
  const half=new T.Quaternion(),m=new T.Matrix4(),unit=new T.Vector3(1,1,1);
  const flow=new T.Vector3(),bends=Array.from({length:4},()=>new T.Vector2());
  function pose(time=0,speed=0,gust=0){
    flow.set(time,clamp(speed/52,0,1.18),gust);
    for(let i=0;i<joints.length;i++){
      const {node,parent,mid}=joints[i],base=bones[parent].matrixWorld;
      half.identity().slerp(node.quaternion,.5);
      bones[mid].matrixWorld.multiplyMatrices(base,m.compose(node.position,half,unit));
      bones[mid+1].matrixWorld.multiplyMatrices(base,m.compose(node.position,node.quaternion,unit));
      if(parent)bends[i>>1].set(half.z,-half.x).multiplyScalar(2.4);
    }
  }
  pose();
  const skeleton=new T.Skeleton(bones);
  function skin(parent,child,u){
    const a=step(u,0,.5),b=step(u,.5,1);
    return [parent,1-a,child-1,a-b,child,b];
  }
  function point(x,y,z,u,v,color,ao,skin,phase=0,loose=0,k=0,bend=0,seam=0){
    const id=pos.length/3;
    pos.push(x,y,z);uv.push(u,v);
    colors.push(color.r*ao,color.g*ao,color.b*ao);
    seams.push(seam);
    folds.push(phase,loose,k,bend);
    for(let i=0;i<8;i+=2){ids.push(skin[i]||0);weights.push(skin[i+1]||0);}
    return id;
  }
  // Rings run from +X toward +Z. Seam indices are shared. Yarn detail
  // uses planar rest coordinates so it stays attached to the garment.
  let part=indices;
  function sew(upper,lower,omit=null){
    for(let i=0;i<upper.length;i++){
      if(omit&&omit(i))continue;
      const j=(i+1)%upper.length;
      part.push(lower[i],upper[i],upper[j],lower[i],upper[j],lower[j]);
    }
  }
  const tube=(n,fn)=>Array.from({length:n},(_,i)=>fn(i,i*tau/n));
  const rows=[
    [.468,.08,.08],[.45,.138,.093],[.432,.174,.10],[.397,.208,.124,-.012],
    [.354,.21,.139,-.016],[.31,.202,.135,-.012],[.269,.189,.132,-.004],
    [.247,.185,.13],[.225,.181,.126],[.2,.176,.124],[.18,.168,.122],
    [.16,.164,.121],[.143,.161,.119],[.128,.168,.122],[.111,.165,.118],
    [.093,.169,.125],[.075,.169,.124],[.055,.16,.12],[.024,.166,.127],
    [-.006,.173,.129],[-.031,.184,.135],[-.053,.193,.134],[-.078,.196,.126]];
  const chest=[];
  for(const [h,w,d,offset=0] of rows){
    const index=chest.length;
    const ring=tube(32,(j,a)=>{
      const x=w*cos(a),z=d*sin(a),axis=Math.abs(x);
      const belt=1-step(Math.abs(h-.022),.025,.068);
      const web=1-step(Math.abs(axis-(.105+Math.abs(h-.155)*.22)),.014,.054);
      const ao=1-.33*belt-.27*web*step(h,.03,.13)-.25*(1-step(Math.abs(h-.255),.015,.043));
      const ripple=step(h,.048,.095)*(1-step(h,.174,.29))*(1-web*.83);
      const phase=h*125+2*sin(3*a+5*h)+cos(7*a);
      const r=1+ripple*(.037*sin(phase)+.015*sin(phase*1.6));
      const l=step(-x,0,.14)*step(-h,.003,.117),rgt=step(x,0,.14)*step(-h,.003,.117);
      return point(x*r,h,z*r+offset,x*2+z,h*2.2,navy,ao,
        [0,1-l-rgt,legs[0][0]-1,l,legs[1][0]-1,rgt],phase,ripple*.65);
    });
    if(index)sew(chest[index-1],ring,index>2&&index<=6?j=>(j+4)%16<8:null);
    chest.push(ring);
  }
  const waist=chest.at(-1),saddle=[waist[8]];
  for(let i=1;i<8;i++){
    const t=i/8,flex=sin(t*PI);
    saddle.push(point(0,-.078-.101*flex,.126*cos(t*PI),.126*cos(t*PI),-.17-.22*flex,
      navy,.79-.23*flex,[0,1-flex,legs[0][0]-1,flex*.5,legs[1][0]-1,flex*.5]));
  }
  saddle.push(waist[24]);
  // Evaluate the pattern once. Denser rows only at creases.
  function sections(profile,fn){
    let last=null;
    for(const [y,w,d,z=0] of profile){
      if(last){
        const n=Math.ceil((last[0]-y)/.012);
        for(let i=0;i<n;i++)fn(lerp(last[0],y,i/n),lerp(last[1],w,i/n),lerp(last[2],d,i/n),lerp(last[3],z,i/n));
      }
      last=[y,w,d,z];
    }
    fn(...last);
  }
  for(let side=0;side<2;side++){
    const s=side?1:-1,axis=side?0:16;
    const [arm,fore]=arms[side],[thigh,shin]=legs[side];
    const armhole=[];
    for(let j=-4;j<4;j++)armhole.push(chest[2][(axis+j+32)%32]);
    for(let i=2;i<6;i++)armhole.push(chest[i][(axis+4)%32]);
    for(let j=4;j>-4;j--)armhole.push(chest[6][(axis+j+32)%32]);
    for(let i=6;i>2;i--)armhole.push(chest[i][(axis+28)%32]);
    part=indices;
    let prev=armhole;
    // Shoulder cap follows the upper arm partway around its pivot.
    for(const t of [.22,.48,.74]){
      const ring=tube(24,(j,b)=>{
        const a=b-PI/3,c=cos(a),q=sin(a),k=armhole[j]*3;
        const x=s*(.202+.087*c),y=.334+.019*c,z=.09*s*q;
        const dome=sin(PI*t),top=Math.max(0,c);
        return point(lerp(pos[k],x,t)+s*.018*dome*top,lerp(pos[k+1],y,t)+dome*(.017+.024*top),
          lerp(pos[k+2],z,t)+s*q*.017*dome,x*2+z,y*2.2,tint.copy(navy).lerp(orange,step(t+.29*c,.17,.57)),.87+.13*c,skin(0,arm,t));
      });
      sew(prev,ring);prev=ring;
    }
    sections([[-.032,.087,.09],[-.07,.082,.086],[-.115,.077,.083],[-.152,.073,.079],
      [-.197,.072,.076],[-.222,.068,.071],[-.255,.067,.07],[-.293,.065,.067],
      [-.33,.069,.069],[-.38,.064,.067],[-.411,.06,.062],[-.448,.055,.057],
      [-.48,.051,.052],[-.503,.049,.05],[-.54,.043,.045]],(y,w,d)=>{
      const ring=tube(24,(j,b)=>{
        const a=b-PI/3,c=cos(a),q=sin(a),e=y+.293;
        const patch=step(c,.5,.75)*(1-step(Math.abs(y+.075),.052,.07));
        const band=1-step(Math.abs(y+.15),.012,.03);
        const cuff=1-step(y,-.485,-.445);
        const watch=side?0:1-step(Math.abs(y+.439),.019,.044);
        const loose=(1-patch)*(1-band)*(1-cuff)*(1-watch)*step(-y,.034,.064);
        const phase=y*127+1.8*sin(a+s*.7)+cos(3*a+9*y)+s*2;
        const r=1+loose*(.034*sin(phase)+.018*cos(1.7*phase+3*a)+.012*cos(5*a+11*y));
        const h=y+.019*c*(1-step(-y,.032,.066));
        tint.copy(orange).lerp(navy,1-step(e,.002,.013));
        return point(s*(.202+w*r*c),.366+h,s*d*r*q,(c+.55*q)*.24,y*2.2,tint,
          1-.22*band-.26*watch-.17*cuff-.23*patch,
          skin(arm,fore,step(-e,-.101,.102)),phase,loose,side*2,
          1-step(Math.abs(e),.028,.116),s*q*.08);
      });
      sew(prev,ring);prev=ring;
    });
    part=lowerIndices;
    prev=Array.from({length:17},(_,j)=>waist[(axis+j+24)%32]);
    prev.push(...(side?saddle.slice(1,-1):saddle.slice(1,-1).reverse()));
    sections([[-.048,.101,.114],[-.079,.104,.111],[-.119,.102,.107],[-.154,.103,.106],
      [-.195,.099,.104],[-.24,.095,.102],[-.289,.088,.096],[-.33,.084,.093],
      [-.363,.081,.087],[-.401,.079,.084],[-.441,.076,.083],[-.488,.075,.082],
      [-.55,.078,.086,.013],[-.598,.07,.08,.01],[-.644,.061,.071],[-.69,.057,.068],
      [-.757,.051,.061]],(y,w,d,z)=>{
      const ring=tube(24,(j,b)=>{
        const a=b-2*PI/3,c=cos(a),q=sin(a),k=y+.401;
        const strap=1-step(Math.abs(y+.107),.026,.061);
        const knee=1-step(Math.abs(k+.07),.016,.046);
        const pocket=step(c,.23,.69)*(1-step(Math.abs(y+.219),.058,.083));
        const cuff=1-step(y,-.652,-.595);
        const loose=step(-y,.05,.083)*(1-strap)*(1-knee)*(1-pocket)*(1-cuff);
        const phase=y*116+3.1*sin(2*a+y*7)+1.4*cos(3*a-9*y)+s*2;
        const r=1+loose*(.039*sin(phase)+.019*cos(1.57*phase+3*a)+.013*cos(5*a+11*y));
        const h=y-.077*(1-step(c,-1,-.28))*(1-step(-y,.048,.16));
        const blend=step(-y,.012,.08);
        return point(s*(.096+w*r*c),-.085+h,.004+z+s*d*r*q,(c+.53*q)*.28,y*2.2,navy,
          1-.34*strap-.23*knee-.2*cuff-.31*pocket-.15*(1-step(c,-1,-.45)),
          y>-.1?[thigh-1,1-blend,thigh,blend]:skin(thigh,shin,step(-k,-.103,.101)),
          phase,loose,side*2+1,1-step(Math.abs(k),.035,.13),s*q*.091);
      });
      sew(prev,ring);prev=ring;
    });
  }
  // Rounded gussets, flap and binding. Pin the stitched edges to the
  // thigh. The face of each cargo pocket can still lift in the breeze.
  for(let side=0;side<2;side++){
    const s=side?1:-1,leg=legs[side][0],fore=arms[side][1];
    part=lowerIndices;
    function pocket(top,height,width,depth,base,color){
      let last;
      for(let i=0;i<=10;i++){
        const v=i/10,row=[];
        for(let j=0;j<=12;j++){
          const u=j/12,t=2*u-1;
          const weight=sin(PI*v)*sin(PI*u);
          const z=t*width*(.92+.08*sin(PI*v));
          const y=top-v*height+.006*t*t*(v-.5);
          const w=.103+.058*(y+.17)-4.5*z*z;
          const x=w+base+depth*step(weight,0,.24)+.003*weight*sin(v*9+t*2);
          const hem=Math.min(i,j,10-i,12-j);
          row.push(point(s*(.096+x),-.085+y,.004+s*z,u*.35,v*.3,color,
            hem===0?.55:hem===1?1.26:1,[leg,1],11*v+t*2,weight*.4));
        }
        if(last)for(let j=0;j<12;j++)part.push(row[j],last[j],last[j+1],row[j],last[j+1],row[j+1]);
        last=row;
      }
    }
    pocket(-.157,.13,.076,.019,-.008,new T.Color(0x465672));
    pocket(-.156,.045,.077,.016,.001,new T.Color(0x233349));
    // The wrist and palm share the forearm transform. Give the cuff
    // a gathered edge that can move, leaving the grip itself pinned.
    part=indices;
    let prev;
    for(let i=0;i<=7;i++){
      const t=i/7;
      const ring=tube(20,(j,a)=>{
        const wave=sin(PI*t);
        const r=.051-.009*t+wave*(.004+.0023*cos(7*a+3*t));
        return point(.202*s+r*cos(a),.366-.293-.224-.021*t,r*sin(a),
          cos(a)*.12,t*.09,cuffColor,i===2?1.55:1,[fore,1],a*4+t*8,wave*.19);
      });
      if(prev)sew(prev,ring);prev=ring;
    }
    // Supple glove back. Fingers and the control bar stay on the same
    // transform, even as the textile gathers around the wrist.
    for(const [h,w,d,z] of [[.055,.046,.039,.014],[.04,.047,.034,.017],
        [.027,.049,.03,.019],[.017,.046,.027,.02],[.008,.044,.024,.021]]){
      const ring=tube(20,(_,a)=>point(.202*s+w*cos(a),.366-.293-.302+h,z-.014+d*sin(a),
        cos(a)*.12,h*3,cuffColor,.92,[fore,1],h*193+cos(3*a),step(h,.01,.04)*.17));
      sew(prev,ring);prev=ring;
    }
  }
  const geo=new T.BufferGeometry();
  geo.setIndex(indices.concat(lowerIndices));
  for(const [name,values,n] of [['position',pos,3],['uv',uv,2],['color',colors,3],
      ['skinWeight',weights,4],['fold',folds,4],['seam',seams,1]])
    geo.setAttribute(name,new T.Float32BufferAttribute(values,n));
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(ids,4));
  geo.computeVertexNormals();
  const suit=new T.SkinnedMesh(geo,material);
  suit.name='Flight suit fabric';
  suit.bindMode=T.DetachedBindMode;
  suit.bind(skeleton,new T.Matrix4());
  suit.boundingSphere=new T.Sphere(new T.Vector3(),1.24);
  suit.castShadow=suit.receiveShadow=true;
  body.add(suit);
  material.vertexColors=true;
  material.roughness=.87;
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.uFlow={value:flow};
    shader.uniforms.uBends={value:bends};
    shader.vertexShader=`
      uniform vec3 uFlow;
      uniform vec2 uBends[4];
      attribute vec4 fold;
      attribute float seam;
      varying vec4 vPattern;
    `+shader.vertexShader.replace('#include <beginnormal_vertex>',`
      #include <beginnormal_vertex>
      // Use the rest normal to distinguish inside folds from taut panels.
      float bend=clamp(dot(normal.xz,uBends[int(fold.z)])*fold.w,-1.,1.);
      float lod=1.-smoothstep(4.,15.,length(modelViewMatrix[3].xyz));
      float phase=fold.x;
      float air=uFlow.y*(.86+.14*uFlow.z);
      float wave=phase*.67+uFlow.x*19.+uFlow.z*1.1;
      float slack=fold.y*lod;
      float squeeze=max(0.,bend);
      float puff=slack*(.0038*air*(.48+sin(wave)+.42*cos(wave*1.43))
        +.0047*bend*sin(phase)+.0027*squeeze);
      objectNormal.y-=slack*(.22*air*cos(wave)+.41*bend*cos(phase));
      objectNormal=normalize(objectNormal);
      vPattern=vec4(position.x+.61*position.z,position.y,
        1.-slack*(.12*squeeze*(1.-sin(phase))+.048*air*cos(wave)),seam);
    `).replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed+=normal*puff;
    `);
    shader.fragmentShader='varying vec4 vPattern;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 yarn=vPattern.xy*395.;
        float fine=1.-smoothstep(.15,.55,max(fwidth(yarn.x),fwidth(yarn.y)));
        float twill=sin(6.283185*(yarn.x+.36*yarn.y))*cos(6.283185*yarn.y);
        // Two rows of thread along a recessed seam, measured in metres.
        float d=abs(vPattern.w),aa=max(.00025,fwidth(vPattern.w));
        float channel=1.-smoothstep(.0006,.0019+aa,d);
        float thread=1.-smoothstep(.0003,.0009+aa,abs(d-.003));
        float mask=smoothstep(.0,.0001,fwidth(vPattern.w))*(1.-smoothstep(.002,.006,aa));
        float stitch=smoothstep(-.65,.18,sin(vPattern.y*920.));
        diffuseColor.rgb*=vPattern.z*(1.+fine*.105*twill+mask*(.3*thread*stitch-.3*channel));
      `).replace('#include <opaque_fragment>',`
        // A broad fabric sheen at grazing angles, tinted by the cloth.
        float rim=1.-abs(dot(normal,normalize(vViewPosition)));
        outgoingLight*=1.+.26*rim*rim;
        #include <opaque_fragment>
      `);
  };
  material.customProgramCacheKey=()=>'flight-suit-v1';
  const torsoCount=indices.length;
  function showLegs(show){
    geo.setDrawRange(0,show?geo.index.count:torsoCount);
  }
  showLegs(true);
  return {fitSuit:pose,showLegs};
}
