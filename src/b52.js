import * as T from 'three';
import {fitBay,cutBay,stratBay} from './bomber-bay.js';
import {rings,assembly,compressorGeometry,paint,skin,decal,insignia,updateSkin} from './aircraft-art.js';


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
  const tools=assembly(plane);
  const {part,bind,mesh,box,loft,foil,tube,rod,sphere,finish}=tools;
  const airframe=part(group,'Fuselage');
  if(flyable)bind(airframe,91,3,null,null,{retainCore:true,density:19,hitPoints:155});
  const skinAlloy=skin();
  plane.sheetLoad=skinAlloy.userData.load;
  const aluminium=paint(flyable?0x87919b:0xb9c2ca,.42,.49,skinAlloy),grey=paint(0x858d95,.45,.48,skinAlloy);
  const dark=paint(0x141920,.33,.41),orange=paint(flyable?0x555f69:0xed501f,.21,.4),yellow=paint(0xffbd25);
  const lip=paint(0xd0d5d9,.74,.29),soot=paint(0x4b4c52,.63,.39);
  // Horizontal waterlines from the nose centreline to the first full
  // fuselage ring. Each pair is [z, half breadth]. The four windows and
  // their frames share the actual openings in the pressure shell.
  const glass=paint(0x244656,.26,.12);
  glass.transparent=true;glass.opacity=.53;glass.depthWrite=false;glass.side=T.DoubleSide;
  const roof=bind(part(group,'Canopy'),38,1.3,null,null);
  const radome=paint(flyable?0x646e79:0x31383e,.24,.56);
  const hull=loft(airframe,aluminium,[[-15,1.82,2.25],[-8,1.82,2.25],
    [stratBay.front,1.82,2.25],[stratBay.aft,1.82,2.25],[11,1.62,1.99,.23],
    [16,1.17,1.48,.65],[20,.84,1.02,1],[22.75,.58,.67,1.18],[23.52,.38,.48,1.24],[23.84,0,0,1.24]],40,true);
  if(flyable)cutBay(hull,40,stratBay);
  const lines=[
    // height, nose, first break, second break, third, fourth, fifth
    [-2.25,-16, -16,0, -16,0, -16,0, -16,0, -16,0],
    [-2.12,-17.9, -17.78,.22,-17.55,.37,-17.35,.44,-17.1,.51,-16.78,.56],
    [-1.82,-19.58,-19.4,.36,-19.12,.62,-18.68,.79,-18.2,.92,-17.45,1.01],
    [-1.32,-21.04,-20.88,.5,-20.57,.82,-20.03,1.09,-19.45,1.25,-18.4,1.38],
    [-.70,-22.37,-22.26,.48,-21.94,.88,-21.22,1.28,-20.21,1.53,-18.61,1.68],
    [-.35,-22.99,-22.8,.61,-22.28,1.04,-21.56,1.37,-20.19,1.62,-18.6,1.76],
    [0,-23.53,-23.26,.68,-22.28,1.25,-21.46,1.5,-20.1,1.7,-18.6,1.79],
    [.35,-24.018,-23.65,.69,-22.28,1.26,-21.43,1.5,-20.1,1.69,-18.6,1.77],
    [.58,-24.12,-23.76,.66,-22.28,1.19,-21.44,1.43,-20.1,1.63,-18.6,1.72],
    [.78,-24.061,-23.7,.58,-22.28,1.05,-21.41,1.34,-20.1,1.55,-18.6,1.66],
    [1.02,-23.76,-23.37,.52,-22.28,.79,-21.32,1.18,-20.08,1.44,-18.6,1.56],
    [1.17,-23.16,-22.8,.38,-22.28,.52,-21.16,1.04,-20.06,1.36,-18.6,1.49],
    [1.28,-21.73,-21.46,.79,-20.45,1.24,-19.72,1.37,-19,1.43,-18.3,1.47],
    [1.87,-20.86,-20.64,.68,-20.37,.91,-19.77,1.01,-19.2,1.04,-18.3,1.05],
    [2.04,-20.59,-20.38,.49,-20.23,.66,-19.74,.72,-19.18,.75,-18.3,.77],
    [2.17,-20.24,-20.13,.26,-19.98,.37,-19.63,.43,-19.15,.45,-18.3,.47],
    [2.25,-19.61,-19.54,0,-19.4,0,-19.28,0,-19.03,0,-18.3,0]
  ];
  // Insert the original circular stations at the join so the two skins
  // have identical edges, including at the belly and the crown.
  const levels=Array.from({length:21},(_,i)=>2.25*Math.sin((i-10)*Math.PI/20));
  const rows=lines.map(([y,z,...p])=>{
    const row=[[0,y,z]];
    for(let i=0;i<p.length;i+=2)row.push([p[i+1],y,p[i]]);
    row.push([1.82*Math.sqrt(1-(y/2.25)**2),y,-16]);return row;
  });
  const panels=new Map();
  const eyebrow=paint(0x263645,.51,.19);
  function quad(owner,m,a,b,c,d,flip){
    if(!panels.has(m))panels.set(m,{owner,points:new Map(),pos:[],uv:[],idx:[]});
    const {points,pos,uv,idx}=panels.get(m);
    function vertex(p){
      if(!points.has(p)){
        points.set(p,pos.length/3);pos.push(...p);
        uv.push(Math.atan2(p[0],p[1])/(2*Math.PI),p[2]*.052);
      }
      return points.get(p);
    }
    const i=vertex(a),j=vertex(b),k=vertex(c),l=vertex(d);
    if(flip)idx.push(i,k,j);else idx.push(i,j,k);
    if(k!==l){if(flip)idx.push(i,l,k);else idx.push(i,k,l);}
  }
  const cap=paint(flyable?0x818b95:0xaeb9c4,.39,.51);
  const frame=paint(flyable?0x78838f:0x9ca7b2,.33,.52);
  for(const s of [-1,1]){
    const face=rows.map(row=>row.map(([x,y,z])=>[s*x,y,z]));
    // Zip the irregularly spaced waterlines to the aft loft without T-junctions.
    const aft=levels.map((y,i)=>[s*1.82*Math.cos((i-10)*Math.PI/20),y,-15]);
    for(let i=0,k=0;i<face.length-1||k<aft.length-1;){
      const a=face[i][6],b=aft[k];
      const next=(face[i+1]?.[6][1]??Infinity)<(levels[k+1]??Infinity)?face[++i][6]:aft[++k];
      quad(airframe,aluminium,a,b,next,next,s>0);
    }
    // Round the radome between the measured waterlines. Keep its rear
    // edge fixed against the pressure shell, including the upper seam.
    let prev;
    for(let j=4;j<11;j++){
      const row=t=>{
        const a=face[j],b=face[j+1];
        const pts=[0,1,2].map(i=>a[i].map((x,k)=>{
          const y=b[i][k],l=face[j-1][i][k],r=face[j+2][i][k];
          if(i===2)return x+(y-x)*t;
          return x+(y-x)*t+t*(1-t)*((1-t)*(x-(l+y)*.5)+t*(y-(x+r)*.5));
        }));
        const [p,q,e]=pts;
        const arc=(a,b,c,u)=>a.map((v,k)=>v+u*(b[k]-v)+u*(1-u)*c[k]);
        const mid=arc(p,q,[0,0,(p[2]-q[2])*.79],.5);
        const outer=arc(q,e,[(e[0]-q[0])*.25,0,(q[2]-e[2])*.27],.5);
        if((j===4&&t===0)||(j===10&&t===1)){
          return [p,p.map((v,k)=>(v+q[k])*.5),q,q.map((v,k)=>(v+e[k])*.5),e];
        }
        return [p,mid,q,outer,e];
      };
      // Reuse vertices between adjacent stations for continuous lighting.
      if(j===4)prev=row(0);
      for(const t of [.333,.667,1]){
        const next=row(t);
        for(let i=0;i<4;i++)quad(airframe,radome,prev[i],prev[i+1],next[i+1],next[i],s>0);
        prev=next;
      }
    }
    for(let j=0;j<face.length-1;j++){
      const lo=face[j],hi=face[j+1];
      for(let i=0;i<6;i++){
        const win=j===12&&i<4,top=j>=13&&i<5;
        if(j>=4&&j<11&&i<2)continue;
        const m=win?glass:top?cap:aluminium;
        quad(top?roof:airframe,m,lo[i],lo[i+1],hi[i+1],hi[i],s>0);
        if(!win)continue;
        if(i||s>0)rod(airframe,frame,lo[i],hi[i],i===0?.054:.048);
        for(const row of [lo,hi])rod(airframe,frame,row[i],row[i+1],.047);
        if(i===3)rod(airframe,frame,lo[4],hi[4],.053);
      }
    }
    const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
    // Narrow overhead glazing follows the same crown facets.
    const inset=(j,t,h)=>{
      const p=mix(mix(face[j][0],face[j][1],t),mix(face[j+1][0],face[j+1][1],t),h);
      p[1]+=.012;return p;
    };
    for(const j of [13,14]){
      const low=j===13?.36:0,high=j===14?.68:1;
      const a=inset(j,.22,low),b=inset(j,.88,low),c=inset(j,.88,high),d=inset(j,.22,high);
      quad(roof,eyebrow,a,b,c,d,s>0);
      rod(roof,frame,a,d,.018);rod(roof,frame,b,c,.018);
      if(j===13)rod(roof,frame,a,b,.018);else rod(roof,frame,c,d,.018);
    }
    const at=(i,t,h)=>mix(mix(face[12][i],face[12][i+1],t),mix(face[13][i],face[13][i+1],t),h);
    // Fillet the back corners of the quarter light and park the wipers.
    for(const h of [0,1]){
      const a=at(3,.43,h),b=at(3,.83,h?.87:.13),c=at(3,1,h?.54:.46);
      quad(airframe,frame,a,b,c,at(3,1,h),(s>0)===!!h);
      rod(airframe,frame,a,b,.032);rod(airframe,frame,b,c,.032);
    }
    const wiper=(t,h)=>{const a=at(0,t,h);a[2]-=.034;return a;};
    rod(airframe,dark,wiper(.84,0),wiper(.43,.16),.017);
    rod(airframe,dark,wiper(.16,.12),wiper(.77,.21),.014);
    if(flyable){
      // Streamlined cheek fairings and the pair of underslung sensor housings.
      loft(airframe,frame,[[-21.81,0,0],[-21.69,.16,.13],[-21.42,.23,.18],
        [-20.94,.24,.17],[-19.83,.13,.09],[-19.43,0,0]],18,true).position.set(s*1.52,.065,0);
      loft(airframe,frame,[[-21.22,0,0,-.96],[-20.96,.28,.31,-1.22],[-20.61,.39,.43,-1.49],
        [-20.33,.435,.494,-1.66],[-19.17,.43,.4,-1.86],[-17.63,.26,.19,-2],[-16.7,0,0,-2]],20,true).position.x=s*.65;
      sphere(airframe,soot,s*.65,-1.816,-20.54,.317,.302,.276);
      rod(airframe,soot,[s*1.44,.03,-21.69],[s*1.36,.03,-22.43],.032);
      rod(airframe,grey,[s*1.44,-.84,-19.93],[s*1.68,-.84,-20.25],.026);
    }
  }
  const lining=dark.clone();lining.side=T.BackSide;
  // A dark lining gives the deck watertight inner walls without a second
  // set of windows. Mirror normals across the centreline of each skin.
  for(const [m,{owner,pos,uv,idx}] of panels){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex(idx);g.computeVertexNormals();
    const normals=g.attributes.normal;
    for(let i=0;i<normals.count;i++)if(m!==eyebrow&&Math.abs(pos[i*3])<.0001){
      const y=normals.getY(i),z=normals.getZ(i),len=Math.hypot(y,z);
      if(len>0)normals.setXYZ(i,0,y/len,z/len);
    }
    mesh(owner,g,m);
    if(m===aluminium||m===cap||m===radome){
      mesh(owner,g.clone(),lining);
    }
  }
  box(airframe,dark,0,.46,-19.8,2.18,.05,2.55);
  box(airframe,dark,0,1.23,-18.59,1.94,1.42,.08);
  box(airframe,dark,0,1.185,-20.84,1.83,.155,.57);
  for(const s of [-1,1]){
    rod(airframe,soot,[s*1.014,1.224,-20.71],[s*1.105,1.224,-18.68],.05);
  }
  sphere(airframe,soot,0,1.26,23.53,.39,.45,.48);
  for(const z of [-12.5,-8.2,3.8,11])rod(airframe,dark,[0,2.1,z],[0,2.6,z+.23],.038);

  // The fixed fin carries the hinge. Only its narrow trailing strip moves.
  const fin=bind(part(group,'Vertical fin'),44,2.4,'fin',1);
  const vertical=(o,m,rows)=>{const a=foil(o,m,1,rows);a.rotation.z=Math.PI/2;return a;};
  vertical(fin,aluminium,[[1,0,8.7,20.36,.48],[3,0,11.7,20.73,.46],
    [5.4,0,13.63,21.13,.37],[8,0,15.72,21.57,.289],[11.3,0,18.37,22.14,.178]]);
  vertical(fin,orange,[[11.26,0,18.34,22.97,.182],[11.72,0,18.72,23.02,.155]]);
  const rudder=plane.rudder=bind(part(fin,'Rudder',0,1.87,20.42),21,1.2,'rudder',0);
  vertical(rudder,grey,[[0,0,-.074,1.11,.12],[9.42,0,1.51,2.56,.078]]);
  plane.rudderAxis=new T.Vector3(0,1,.171).normalize();
  loft(fin,aluminium,[[10,.001,.001,2.1],[12,.42,.49,2.24],[16,.58,.52,1.99],
    [20,.49,.5,1.84],[21.52,.31,.285,1.76],[22.08,.01,.01,1.74]],28,true);
  const ink='#212630';
  const star=insignia(),label=lettering('U.S. AIR FORCE',ink),tail=lettering(flyable?'0004':'008',ink);
  const code=lettering('USAF',ink);
  const serial=flyable?lettering('0004',ink):null;
  const caution=flyable?decal(g=>{
    g.fillStyle='#bd3527';g.beginPath();g.moveTo(20,30);g.lineTo(492,30);g.lineTo(256,475);g.fill();
    g.fillStyle='#ece4cd';g.fillRect(152,113,208,29);
  }):null;
  const flags=decal(g=>{
    if(flyable){g.fillStyle=ink;g.font='bold 188px Arial';g.fillText('LA',256,266,465);return;}
    g.fillStyle='#ffbb16';g.fillRect(0,66,512,330);
    g.fillStyle='#27272b';g.font='bold italic 175px Arial';g.fillText('NASA',256,237,450);
  });
  const marks=decal(g=>{
    g.fillStyle='#252a31';
    for(let i=0;i<55;i++){
      const x=12+i%11*45,y=62+Math.floor(i/11)*94;
      g.fillRect(x,y,34,10);g.fillRect(x+14,y-15,9,40);g.fillRect(x,y-8,6,26);
    }
  });
  for(const s of [-1,1]){
    const name=s<0?'Port':'Starboard';
    const wing=bind(part(group,name+' wing'),53,3.75,'wing'+name,1);
    const tailplane=bind(part(group,name+' stabilizer'),30,2.55,'stabilizer'+name,1);
    const side=(m,x,y,z,w,h)=>mesh(m===tail||m===flags?fin:airframe,new T.PlaneGeometry(w,h),m,s*x,y,z).rotateY(s*Math.PI/2);
    sphere(airframe,dark,s*1.685,.84,-13.02,.04,.14,.105);
    if(flyable){
      side(serial,1.833,.16,-17.61,1.46,1.09);
      const rescue=side(caution,1.685,.912,-18.04,.37,.31);
      rescue.rotateX(-s*.34);
    }
    side(star,1.83,.08,-9.6,3.35,3.35);
    side(label,1.835,.16,-14.19,4.78,1.64);
    side(marks,1.814,-.44,-15.73,1.64,.77);
    side(tail,.38,7.36,18.55,2.35,2.31);
    side(flags,.291,9.69,19.37,2.53,1.59);

    // Elevator occupies the aft 10% of the stabilizer chord. Follow both
    // sweep and dihedral, with the rounded nose recessed into a fixed spar.
    const stab=x=>[x,1.26+.098*x,11.44+.703*x,18.31+.257*x,.38-.027*x];
    foil(tailplane,aluminium,s,[stab(.22),stab(4),stab(8.7)]);
    foil(tailplane,orange,s,[stab(8.7),stab(9.74)]);
    const elevator=bind(part(tailplane,name+' elevator',0,1.26,18.31),16,1.58,'elevator'+name,0);
    // Tapered root fillets enclose the stabilizer carry-through.
    loft(tailplane,aluminium,[[11.77,.01,.01],[13.62,.76,.35],[16.4,.72,.28],[18.91,.54,.127],[19.4,.01,.01]])
      .position.set(s*.92,1.35,0);
    const elAxis=new T.Vector3(1,s*.098,s*.257).normalize();
    const elev=x=>[x,.098*x,.257*x-.052,.257*x+.75-.047*x,.073-.003*x];
    foil(elevator,grey,s,[elev(.57),elev(9.72)]);

    const skinY=x=>1.35-.055*x;
    // Bury the first complete section inside the crown. A swept fillet
    // grows under the root while the upper skin follows the hull tangent.
    const shoulder=x=>Math.min(1,Math.max(0,(2.99-x)/1.99))**3;
    const front=x=>-8.85+.735*x-.93*shoulder(x);
    const trailing=x=>4.04+.305*x+Math.max(0,x-18)*.17;
    const spar=x=>trailing(x)-Math.max(.25,1.79-.025*x-.127*Math.max(0,x-18));
    const thickness=x=>.79-.026*x+.009*Math.max(0,x-20);
    // Both sides of the hinge share span stations so wing bending cannot
    // pull the round control nose out of its recessed, closed socket.
    const radius=x=>.142-.0037*x;
    const height=(x,a)=>thickness(x)*Math.sin(a)*(.76+.5*Math.cos(a))
      +1.12*radius(x)*((1-Math.cos(a))*.5)**3;
    const stations=[.55,.72,.84,.94,1.04,1.14,1.25,1.37,1.48,1.63,1.78,1.94,2.13,2.39,2.67,3,4.44,5.84,7,8.5,10,11.5,13,14,15.5,17,18,19.5,20,21,22.55,24,25,26.5,27.5,28.2];
    const section=(parent,m,a,b,n,point)=>{
      const xs=[a,...stations.filter(x=>x>a&&x<b),b];
      mesh(parent,rings(xs,n,point,s<0,true),m);
    };
    const fixed=(x,angle)=>{
      const j=Math.round(angle*12/Math.PI),i=Math.min(j,24-j),side=j<=12?1:-1;
      if(i<=9){
        const a=i*Math.PI/9,u=(1-Math.cos(a))*.5;
        let y=skinY(x)+side*height(x,a);
        if(side>0&&x<1.82){
          const crown=2.25*Math.sqrt(1-(x/1.82)**2);
          const edge=Math.min(1,Math.sin(a)*2.5);
          const fillet=Math.max(0,.38-Math.abs(y-crown));
          const join=T.MathUtils.smoothstep(x,.57,1.08);
          y+=edge*(fillet*fillet/1.52+Math.max(0,crown-y))*join;
        }else if(side<0)y-=.44*shoulder(x)*Math.sin(a);
        return [s*x,y,T.MathUtils.lerp(front(x),spar(x),u)];
      }
      const a=(i-9)*Math.PI/6,r=1.12*radius(x);
      return [s*x,skinY(x)+side*r*Math.cos(a),spar(x)-r*Math.sin(a)];
    };
    section(wing,aluminium,.36,26.5,24,fixed);
    section(wing,orange,26.5,28.2,24,fixed);
    const control=(x,angle)=>{
      const j=Math.round(angle*9/Math.PI),i=Math.min(j,18-j),side=j<=9?1:-1;
      const r=radius(x),a=i*Math.PI/8,u=(i-4)/5;
      return i<=4?[s*x,skinY(x)+side*r*Math.sin(a),spar(x)-r*Math.cos(a)]:
        [s*x,skinY(x)+side*r*(1-u**1.4),T.MathUtils.lerp(spar(x),trailing(x),u)];
    };
    const highLift=bind(part(wing,name+' flap'),19,2,'flap'+name,0);
    for(const [a,b] of [[1.63,4.44],[4.44,5.84],[5.84,10],[10,14],[14,18]]){
      if(!flyable&&s>0&&a===4.44)continue;
      section(highLift,grey,a,b===18?17.988:b,18,control);
      rod(wing,soot,[s*a,skinY(a)-.11,spar(a)-.48],[s*a,skinY(a)-.16,spar(a)-.13],.048);
    }
    const aileron=bind(part(wing,name+' aileron'),16,1.56,'aileron'+name,0);
    section(aileron,grey,18.012,24.988,18,control);
    section(wing,aluminium,25.012,26.5,18,control);
    section(wing,orange,26.5,28.2,18,control);

    // Interpolate the same nine upper skin edges for the decals and spoilers.
    function top(x,z){
      const u=T.MathUtils.clamp((z-front(x))/(spar(x)-front(x)),0,1);
      const n=Math.acos(1-2*u)*9/Math.PI,i=Math.min(8,Math.floor(n));
      const a=i*Math.PI/9,b=(i+1)*Math.PI/9;
      const t=(Math.cos(a)-1+2*u)/(Math.cos(a)-Math.cos(b));
      return skinY(x)+T.MathUtils.lerp(height(x,a),height(x,b),t);
    }
    const mark=new T.PlaneGeometry(4.1,2.36,16,10),vertices=mark.attributes.position;
    for(let i=0;i<vertices.count;i++){
      const x=22.72+s*vertices.getX(i),z=10.03+.637*(x-22.72)-vertices.getY(i);
      vertices.setXYZ(i,s*x,top(x,z)+.021,z);
    }
    mark.computeVertexNormals();mesh(wing,mark,s<0?star:code);
    const spoiler=part(wing,name+' spoiler bank');
    const spoilerY=x=>top(x,spar(x)-1.21)+.018;
    // End the sixth plate at the change in sweep.
    for(let i=0;i<7;i++){
      const a=6.84+i*1.86,b=a+1.826;
      const pin=x=>[s*x,spoilerY(x)-.013,spar(x)-1.21];
      rod(wing,soot,pin(a),pin(b),.025);
      const plate=x=>{
        const z=spar(x)-1.21;
        return [x,spoilerY(x),z,z+.91,.016];
      };
      const panel=foil(spoiler,grey,s,[a,(a+b)*.5,b].map(plate));
      const p=panel.geometry.attributes.position;
      for(let j=0;j<p.count;j++){
        const x=Math.abs(p.getX(j)),z=p.getZ(j);
        p.setY(j,p.getY(j)+top(x,z)-top(x,spar(x)-1.21));
      }
      panel.geometry.computeVertexNormals();
    }
    const tip=plane[s<0?'tipL':'tipR']=part(wing,name+' tip',s*28.18,skinY(28.18),12.4);
    sphere(tip,new T.MeshBasicMaterial({color:s<0?0xff4433:0x63ff9c}),0,0,0,.088,.08,.23);
    const outX=22.55;
    const outrigger=gear(s*outX,skinY(outX)-.18,10,.315,false,wing);
    loft(wing,grey,[[8.68,.006,.007],[9.54,.212,.196],[10.61,.22,.21],[11.52,.012,.014]])
      .position.set(s*outX,skinY(outX)-.208,-.62);
    plane.wings.push({s,wing,tailplane,highLift,spoiler,aileron,tip,outrigger,elevator,elAxis,
      fittings:[tip,outrigger],skinY,spar,spoilerY,bend:0,velocity:0,panels:[]});
    for(const z of [-8.6,6.6])gear(s*1.27,-1.62,z,.61,true);
    for(const x of [10.55,18.5]){
      const z=front(x)-1.78,cy=skinY(x)-2.34;
      const key=s*(x>15?2:1);
      const engine=bind(part(group,name+(x>15?' outer':' inner')+' engines',s*x,cy,z),31,1.96,null,1);
      const hot=paint(0x151619),fans=[];
      hot.emissive.set(0xff6428);
      const outletOffset=.805;
      plane.sides.push({engine,s:key,hot,fans,outletOffset,x,cy,spool:0,phase:x*s,surge:0,heat:0,nozzleZ:3.26});
      vertical(engine,grey,[[.13,0,-1.16,2.88,.201],[1.22,0,-.06,3.8,.188],[2.43,0,2.07,5.43,.134]]);
      loft(engine,aluminium,[[-1.955,.001,.001],[-1.89,.213,.256],[-1.63,.43,.55],[.23,.52,.67],[1.71,.48,.58],
        [2.77,.27,.39],[3.02,.08,.11]],28,true);
      for(const d of [-1,1]){
        const at=d*outletOffset;
        const pod=(m,rows)=>loft(engine,m,rows,32,m===aluminium).position.x=at;
        // Rolled inlet, deep dark duct, swept compressor vanes and centre bullet.
        pod(aluminium,[[-1.8,.762,.76],[-.44,.817,.826],[1.63,.774,.76],[2.34,.66,.65],[2.66,.594,.592]]);
        pod(lip,[[-1.85,.61,.613],[-2.033,.616,.617],[-2.067,.66,.67],[-1.94,.732,.737],[-1.75,.766,.769]]);
        pod(dark,[[-1.38,.623,.627],[-1.88,.61,.613]]);
        for(const z0 of [-1.34,.81,1.61]){
          const r=z0<0?.795:z0>1?.781:.801;
          pod(soot,[[z0-.022,r,r],[z0+.022,r,r]]);
        }
        tube(engine,dark,.647,-1.34,.04).position.x=at;
        const fan=part(engine,'Compressor',at,0,-1.42);fans.push(fan);
        mesh(fan,compressorGeometry(22,.17,.616),soot);
        loft(engine,lip,[[-1.88,.01,.01],[-1.82,.108,.108],[-1.63,.179,.179],[-1.397,.192,.192]],20).position.x=at;
        // Scalloped exhaust ejector, recessed turbine and dark annular throat.
        pod(soot,[[2.33,.674,.665],[2.75,.609,.61],[3.235,.519,.518],
          [3.235,.477,.475],[2.66,.437,.431]]);
        pod(lip,[[3.192,.535,.531],[3.244,.523,.521],[3.244,.48,.48]]);
        pod(dark,[[3.19,.47,.47],[2.62,.414,.414]]);
        tube(engine,hot,.442,2.676,.042).position.x=at;
        loft(engine,soot,[[2.65,.18,.18],[2.84,.177,.177],[3.07,.103,.103],[3.13,.033,.033]],16).position.x=at;
        for(let j=0;j<12;j++){
          const a=j*Math.PI/6;
          box(engine,soot,at+.39*Math.cos(a),.39*Math.sin(a),2.94,.128,.03,.35).rotation.z=a;
        }
        // Tapered accessory blister follows the casing instead of a pipe
        // hanging below it. The narrow heat shield wraps the exhaust.
        const blister=loft(engine,grey,[[-1.09,.008,.01,-.763],[-.82,.169,.087,-.781],
          [-.41,.181,.105,-.795],[.83,.148,.096,-.764],[1.68,.016,.028,-.713]],16);
        blister.position.x=at;
        pod(lip,[[2.697,.628,.629],[2.74,.62,.621]]);
      }
    }
  }
  function gear(x,y,z,r,dual,parent=airframe){
    const leg=part(parent,'Landing gear',x,y,z);
    leg.fold=dual?(z<0?1:-1):0;
    plane.legs.push(leg);
    const low=-4.32+r-y-(dual?0:parked*shape(span(Math.abs(x))));
    rod(leg,grey,[0,0,0],[0,low*.76,0],dual?.159:.09);
    rod(leg,lip,[0,low*.68,0],[0,low,0],dual?.116:.065);
    rod(leg,grey,[0,low*.81,0],[0,0,dual?-leg.fold*1.35:1.04],.069);
    if(dual){
      // Scissor links and axle use existing metal batches.
      rod(leg,lip,[-.39,low,0],[.39,low,0],.118);
      for(const d of [-.106,.106]){
        rod(leg,grey,[d,low*.61,0],[d,low*.78,.29],.042);
        rod(leg,grey,[d,low*.78,.29],[d,low*.94,0],.042);
      }
    }
    for(const at of dual?[-.236,.236]:[0]){
      for(const [radius,width,m] of [[r,.64*r,dark],[.52*r,.68*r,lip],[.26*r,.7*r,soot]])
        mesh(leg,new T.CylinderGeometry(radius,radius,width,22),m,at,low,0).rotation.z=Math.PI/2;
    }
    return leg;
  }
  if(flyable){
    fitBay(plane,airframe,tools,stratBay,grey,soot,lip,dark);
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
  // Cache the undeformed skin after batching. All parts use the same local
  // span coordinate, so both sides of each hinge bend by the same amount.
  for(const w of plane.wings){
    for(const node of [w.wing,w.highLift,w.aileron,w.spoiler]){
      for(const obj of node.children){
        if(!obj.isMesh)continue;
        obj.updateMatrix();
        const g=obj.geometry;
        g.applyMatrix4(obj.matrix);
        obj.position.setScalar(0);obj.quaternion.identity();obj.scale.setScalar(1);
        const {position,normal}=g.attributes;
        const rest=position.array.slice(),basis=normal.array.slice();
        const weights=new Float32Array(rest.length);
        const hinge=node===w.wing?null:new Float32Array(rest.length/3);
        for(let i=0;i<rest.length;i+=3){
          const x=Math.abs(rest[i]),u=span(x);
          weights[i]=shape(u);weights[i+1]=w.s*gradient(u);
          if(hinge){
            const upper=node===w.spoiler;
            hinge[i/3]=rest[i+1]-(upper?w.spoilerY(x):w.skinY(x));
            weights[i+2]=rest[i+2]-w.spar(x)+(upper?1.21:0);
          }
        }
        position.setUsage(T.DynamicDrawUsage);normal.setUsage(T.DynamicDrawUsage);
        obj.frustumCulled=false;
        w.panels.push({node,position,normal,rest,basis,weights,hinge});
        plane.flexMeshes.push(obj);
      }
    }
  }
  updatePlaneVisual(plane);
  return plane;
}

const span=x=>Math.max(0,(x-1.6)/26.6);
const shape=u=>u*u*(1.5-.5*u);
const gradient=u=>(3*u-1.5*u*u)/26.6;
const parked=-2.51;
function deform(w,panel,angle){
  const {position,normal,rest,basis,weights,hinge}=panel;
  if(panel.angle===angle&&Math.abs(panel.bend-w.bend)<.0006)return;
  panel.angle=angle;panel.bend=w.bend;
  const c=Math.cos(angle),sn=Math.sin(angle),v=position.array,n=normal.array;
  for(let i=0;i<rest.length;i+=3){
    const slope=weights[i+1]*w.bend;
    // Rotate the entire cross section, including the nose ahead of the pin.
    const dy=hinge?hinge[i/3]:0;
    v[i+1]=rest[i+1]+weights[i]*w.bend+(c-1)*dy-sn*weights[i+2];
    v[i+2]=rest[i+2]+(c-1)*weights[i+2]+sn*dy;
    const ny=c*basis[i+1]-sn*basis[i+2];
    n[i]=basis[i]-slope*ny;
    n[i+1]=ny;n[i+2]=sn*basis[i+1]+c*basis[i+2];
  }
  position.needsUpdate=normal.needsUpdate=true;
}

export function loadPlane(){return buildCarrier(true);}

export function updatePlaneVisual(plane,input={},p={},dt=0){
  updateSkin(plane.sheetLoad,input,p,dt);
  const down=p.gearTransit||0;
  for(const leg of plane.legs){
    leg.visible=down>.012;
    // Collision bounds also traverse stowed assemblies.
    leg.scale.setScalar(leg.visible?1:.001);
    // Fold the complete strut and tyre pair, keeping the wheel round.
    leg.rotation.x=leg.fold*(1-down)*1.57;
    leg.rotation.z=leg.fold?0:-Math.sign(leg.position.x)*(1-down)*1.57;
  }
  plane.rudder.quaternion.setFromAxisAngle(plane.rudderAxis,.39*(input.yawSm||0));
  const lift=p.grounded?p.wingLoad||0:p.gLoad??1;
  const roll=input.rollSm||0;
  for(const w of plane.wings){
    if(w.wing.parent!==plane.group)continue;
    const bank=Math.max(0,w.s*roll);
    const spoiler=Math.max(p.speedBrake||0,bank*.84);
    // On the ground the fuselage supports the wings. In free flight, zero
    // normal load relaxes them to the built-in anhedral, not parked droop.
    const load=T.MathUtils.clamp(lift,-2.5,3);
    const unloaded=p.grounded?parked*(1-T.MathUtils.smoothstep(load,0,1)):0;
    const flex=.61*load/(1+.24*Math.max(0,Math.abs(load)-1));
    const twist=Math.min(1,Math.abs(load))*(.22*spoiler+.09*w.s*(p.angVel?.z||0));
    const target=T.MathUtils.clamp(unloaded+flex-twist,p.grounded?parked:-1.12,1.52);
    if(dt>0){
      const step=Math.min(.09,dt),count=Math.ceil(step*90),h=step/count;
      for(let j=0;j<count;j++){
        w.velocity+=h*(69*(target-w.bend)-12.8*w.velocity);
        w.bend+=w.velocity*h;
      }
      if(p.grounded&&w.bend<parked){w.bend=parked;w.velocity=0;}
    }else{w.bend=target;w.velocity=0;}
    w.elevator.quaternion.setFromAxisAngle(w.elAxis,-.44*(input.pitchSm||0));
    for(const panel of w.panels){
      if(panel.node!==w.wing&&panel.node.parent!==w.wing)continue;
      deform(w,panel,panel.node===w.highLift?.62*(p.flapTransit||0):
        panel.node===w.aileron?-.31*w.s*roll:panel.node===w.spoiler?-spoiler:0);
    }
    for(const item of w.fittings){
      const x=Math.abs(item.position.x);
      item.position.y=w.skinY(x)+shape(span(x))*w.bend-(item===w.outrigger?.18:0);
    }
  }
  for(const pair of plane.sides){
    const {engine,s,hot,x,cy}=pair;
    if(engine.parent!==plane.group)continue;
    const live=!p.crashed&&s!==p.failedEngine&&(p.engineHealth??1)>0;
    const target=live?(.12+.88*(p.enginePower??.48)):0;
    pair.spool=dt?T.MathUtils.damp(pair.spool,target,2.4+s*.09,dt):target;
    pair.phase+=dt*(22+pair.spool*35+s);
    pair.surge=Math.abs(target-pair.spool);
    pair.heat=live?pair.spool**2*(.9+.08*Math.sin(pair.phase)):0;
    for(const fan of pair.fans)fan.rotation.z+=dt*pair.spool*(32+s);
    hot.emissiveIntensity=s===p.failedEngine&&!p.crashed
      ?Math.min(1,p.engineFire||0)*(2.2+.65*Math.sin(pair.phase)):.33*pair.heat**2;
    const w=plane.wings[s<0?0:1],u=span(x);
    const angle=Math.sign(s)*Math.atan(gradient(u)*w.bend-.055);
    engine.rotation.z=angle;
    engine.position.x=Math.sign(s)*x+2.34*Math.sin(angle);
    engine.position.y=cy+shape(u)*w.bend+2.34*(1-Math.cos(angle));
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
