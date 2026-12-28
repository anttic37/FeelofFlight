import {Vector3,Quaternion,MathUtils} from 'three';
const {clamp,smoothstep}=MathUtils;
const {sin,cos,exp,sqrt}=Math;

// A coarse sheet takes over at touchdown. Keep the rendered skins, ribs
// and stitching. Only the mid-surface needs inertia and terrain contact.
export function makeGroundCloth(rig,position,panel,samples,row,lengths,stations){
  const half=samples.length/2,step=3,columns=((half/row-1)/step)+1;
  const rows=[0,3,stations[0],8,stations[1],14,17,stations[2]],stride=rows.length;
  const nodes=[],edges=[],ties=[];
  let rest;
  const inverse=new Quaternion(),motion=new Vector3(),centre=new Vector3();
  const origin=new Vector3(),shift=new Vector3();
  const map=[],cache=new Float32Array(41*41);
  let touched=false,carry=0,previousDt=1/60,terrain,stamp=-1,age=-1,wet=false,clock=0,stampY=0;
  let xx=1,xz=0,wx=0,wz=0,breeze=0;
  // Cache a half-metre lattice in the stationary, yaw-aligned jump rig.
  // Most contacts share four height samples, including the loose ropes.
  function sample(x,z){
    const id=x+41*z;
    if(Number.isNaN(cache[id])){
      const u=.5*x-10,v=.5*z-10;
      cache[id]=terrain(rig.position.x+u*xx+v*xz,rig.position.z+v*xx-u*xz);
    }
    return cache[id];
  }
  function floor(x,z){
    const a=clamp(20+2*x,0,39.999),b=clamp(20+2*z,0,39.999);
    const i=Math.floor(a),j=Math.floor(b),u=a-i,v=b-j;
    return (1-v)*((1-u)*sample(i,j)+u*sample(i+1,j))
      +v*((1-u)*sample(i,j+1)+u*sample(i+1,j+1))-rig.position.y;
  }
  function build(){
    rest=new Float32Array(half*6);
    for(let i=0;i<columns;i++)for(let j=0;j<stride;j++){
      const index=i*step*row+rows[j],a=samples[index],k=nodes.length;
      const node={index,x:a.x,t:a.t,p:new Vector3(),prev:new Vector3(),air:0,contact:0};
      nodes.push(node);
      const link=(other,strength)=>edges.push({a:node,b:nodes[other],strength,len:0});
      if(j)link(k-1,.88);
      if(i)link(k-stride,.88);
      if(i&&j)link(k-stride-1,.26);
      if(i&&j<stride-1)link(k-stride+1,.26);
      const station=stations.indexOf(rows[j]);
      if(i%4===0&&station>=0)ties.push({node,id:i/4*3+station});
    }
    for(let k=0;k<half;k++){
      const a=samples[k],i=Math.min(columns-2,Math.floor(a.rawX/step));
      let j=0;
      while(j<stride-2&&rows[j+1]<k%row)j++;
      const h=i*stride+j,u=a.rawX/step-i;
      const v=(a.t-samples[rows[j]].t)/(samples[rows[j+1]].t-samples[rows[j]].t);
      map.push({a:nodes[h],b:nodes[h+1],c:nodes[h+stride],d:nodes[h+stride+1],
        p:(1-u)*(1-v),q:(1-u)*v,r:u*(1-v),s:u*v,
        ridge:.5+.5*sin(a.x*47+7*a.t+a.pleat*1.6)*cos(a.t*25+3*a.x),
        wrinkle:sin(a.x*91+a.t*12)+.75*sin(a.t*47+a.x*5+a.grain)});
    }
  }
  function interpolate(m){
    return centre.copy(m.a.p).multiplyScalar(m.p).addScaledVector(m.b.p,m.q)
      .addScaledVector(m.c.p,m.r).addScaledVector(m.d.p,m.s);
  }
  function start(g,impact){
    if(!nodes.length)build();
    origin.copy(rig.position);
    wet=!!impact?.wet;
    if(impact?.velocity)motion.copy(impact.velocity).applyQuaternion(inverse.copy(rig.quaternion).invert());
    else motion.set(0,-g.sink,-g.speed);
    motion.y=0;motion.clampLength(0,15).multiplyScalar(.62);
    for(const n of nodes){
      n.p.fromBufferAttribute(position,n.index).lerp(centre.fromBufferAttribute(position,n.index+half),.5);
      n.prev.copy(n.p).addScaledVector(motion,-1/60);
      n.prev.y+=clamp(.24*g.sink+.64*g.bank*n.x,-1,3)/60;
      n.air=g.fill;n.contact=0;
    }
    for(const edge of edges)edge.len=edge.a.p.distanceTo(edge.b.p);
    rest.set(position.array);
    for(let k=0;k<half;k++){
      interpolate(map[k]);
      for(let i=k;i<2*half;i+=half){
        rest[3*i]-=centre.x;rest[3*i+1]-=centre.y;rest[3*i+2]-=centre.z;
      }
    }
    clock=age=carry=0;previousDt=1/60;touched=false;
  }
  function tick(pilot,dt){
    clock+=dt;
    const rate=1/previousDt;
    previousDt=dt;
    for(const n of nodes){
      const p=n.p,prev=n.prev;
      const h=p.y-floor(p.x,p.z);
      const contact=n.contact=1-smoothstep(h,.045,.24);
      const flow=sin(5.2*clock-4*n.x+7*n.t)+.5*sin(9*clock+13*n.x-9*n.t);
      const exposed=(1-.7*n.t)*(.66+.26*flow);
      // The trailing edge vents first. Outboard cells spill unevenly
      // while the centre hangs briefly in the remaining ram pressure.
      const vent=smoothstep(clock+.2*Math.abs(n.x)+.14*n.t+.045*wx*n.x,.18,.81);
      n.air*=exp(-dt*(.24+vent*(1.48+1.4*n.t+.91*n.x*n.x)+contact*5));
      const drag=1.35+contact*(wet?14:7)+1.2*(1-n.air)+smoothstep(clock,1.3,2.1)*4;
      const wind=(wet?.085:1)*(.87+.22*flow)*(1-.73*contact)*(1-.55*smoothstep(clock,1.9,5));
      const vx=(p.x-prev.x)*rate,vz=(p.z-prev.z)*rate;
      const vy=(p.y-prev.y)*rate;
      prev.copy(p);
      const fold=vent*(1-n.air)*(1-contact);
      p.x+=dt*(vx+drag*wind*wx*dt-fold*n.x*2.7*dt)/(1+dt*drag);
      p.z+=dt*(vz+drag*wind*wz*dt+fold*(1-2*n.t)*3.6*dt)/(1+dt*drag);
      const lift=(wet?0:Math.min(11,breeze*breeze*1.15))*exposed*(.6+.4*contact);
      p.y+=dt*(vy+dt*(-9.81+n.air*(6.5+1.3*flow)+lift))/(1+dt*(.73+contact*6+smoothstep(clock,1.3,2.1)*8));
    }
    // Project local stretch and shear, allowing much more compression
    // than extension. Each line is a leash, never a compression spring.
    for(let pass=0;pass<4;pass++){
      for(let k=0;k<edges.length;k++){
        const e=edges[pass%2?k:edges.length-1-k],a=e.a,b=e.b;
        const x=b.p.x-a.p.x,y=b.p.y-a.p.y,z=b.p.z-a.p.z;
        const dist=sqrt(x*x+y*y+z*z);
        if(dist<1e-6)continue;
        const air=.5*(a.air+b.air);
        const limit=e.len*(.88+.12*air);
        const factor=e.strength*(dist<limit?.23+.65*air:1)*(dist-limit)/dist;
        const wa=(1-.86*a.contact)/(2-.86*(a.contact+b.contact));
        a.p.x+=wa*x*factor;a.p.y+=wa*y*factor;a.p.z+=wa*z*factor;
        b.p.x-=(1-wa)*x*factor;b.p.y-=(1-wa)*y*factor;b.p.z-=(1-wa)*z*factor;
      }
      for(const {node,id} of ties){
        const origin=pilot.sides[id<15?0:1].riser;
        const d=node.p.distanceTo(origin),limit=lengths[id]+.3;
        if(d>limit)node.p.lerp(origin,1-limit/d);
      }
      for(const n of nodes){
        const p=n.p;
        if(p.y<1.03&&p.y>-.95&&p.x*p.x+p.z*p.z<.21){
          const d=Math.max(.001,Math.hypot(p.x,p.z));
          p.x*=.46/d;p.z*=.46/d;
        }
        const bottom=floor(p.x,p.z)+.037;
        if(p.y<bottom){
          touched=true;
          p.y=bottom;n.prev.y=bottom;
        }
      }
    }
  }
  function update(g,pilot,settle,ground,version,impact){
    const changed=age<0||settle<age||stamp!==version||terrain!==ground||stampY!==rig.position.y;
    if(changed){
      cache.fill(NaN);stamp=version;terrain=ground;stampY=rig.position.y;
      xx=1-2*rig.quaternion.y**2;xz=2*rig.quaternion.w*rig.quaternion.y;
    }
    if(age<0||settle<age)start(g,impact);
    else if(!origin.equals(rig.position)){
      // Translate both Verlet samples to conserve momentum, even when
      // the harness slides many metres along the runway.
      shift.subVectors(origin,rig.position).applyQuaternion(inverse.copy(rig.quaternion).invert());
      for(const n of nodes){n.p.add(shift);n.prev.add(shift);}
      origin.copy(rig.position);
    }
    wx=clamp(impact?.wind?.x??0,-12,12);
    wz=clamp(impact?.wind?.z??0,-12,12);
    breeze=Math.min(6,Math.hypot(wx,wz));
    const elapsed=Math.min(settle-age,.25);
    age=settle;
    // Keep a fractional step at high frame rates.
    carry+=elapsed;
    let advanced=false;
    // Once the fabric has fallen, spend half as many updates on wind drag.
    while(true){
      const dt=clock<2.5-1e-8?1/60:1/30;
      if(carry<dt-1e-8)break;
      tick(pilot,dt);
      carry-=dt;advanced=true;
    }
    if(!changed&&!advanced)return false;
    const release=smoothstep(clock,0,.32);
    for(let k=0;k<half;k++){
      const m=map[k],a=samples[k],p=interpolate(m);
      const air=m.a.air*m.p+m.b.air*m.q+m.c.air*m.r+m.d.air*m.s;
      // A low opening can hit with part of the wing still bundled.
      // Preserve that exact silhouette on the very first ground frame.
      const loft=1-(1-air)*release;
      const flat=1-loft;
      const gust=wet?0:breeze*.019*(1-a.t*.76)*(.5+.5*sin(5*clock+9*a.t-7*a.x+a.pleat));
      const fold=flat*(.092*m.ridge+.032*m.wrinkle+gust)*(wet?.26:1);
      const y=Math.max(p.y,floor(p.x,p.z)+.027);
      for(let i=k;i<2*half;i+=half){
        const x=p.x+rest[3*i]*loft+.019*flat*m.wrinkle;
        const z=p.z+rest[3*i+2]*loft+.039*flat*a.pleat;
        const skin=flat*(i>=half?1:0)*(1-a.rear)*(.026+.089*m.ridge+gust);
        position.setXYZ(i,x,Math.max(floor(x,z)+.024+skin,y+rest[3*i+1]*loft+fold+skin),z);
        panel.array[i*2]=Math.round(255*air);
        panel.array[i*2+1]=Math.round(145*air);
      }
    }
    return true;
  }
  return {update,floor,reset(){age=-1;touched=false;},
    get active(){return age>=0;},get touched(){return touched;}};

}
