import * as T from 'three';

// Shared by cockpit breakup and uncontrolled parachute landings.
// Nodes are joint centres in world metres. Torso bracing preserves shoulder
// width and keeps both hips in the same frame as the pack.
const V=T.Vector3;
export function createPilotFall(surfaceAt,world){
  const nodes=[],links=[],sides=[];
  function node(radius,mass,drag){
    const n={p:new V(),prev:new V(),v:new V(),radius,w:1/mass,drag};
    nodes.push(n);
    return n;
  }
  function link(a,b,min,max=min){links.push({a,b,min,max});}
  const hip=node(.166,16,.003),chest=node(.19,22,.004),head=node(.163,5,.006);
  for(const sign of [-1,1]){
    const shoulder=node(.096,4,.005),elbow=node(.077,2,.009),hand=node(.062,1,.014);
    const socket=node(.11,6,.004),knee=node(.095,4,.006),boot=node(.118,2,.011);
    sides.push({sign,shoulder,elbow,hand,socket,knee,boot});
    link(shoulder,elbow,.293);link(elbow,hand,.302);
    link(socket,knee,.401);link(knee,boot,.359);
    link(shoulder,hand,.17,.592);link(socket,boot,.24,.759);
    link(hip,hand,.2,.96);link(hip,elbow,.23,.69);
    link(chest,knee,.42,.865);link(chest,boot,.43,1.22);
    link(hip,boot,.23,.875);link(chest,hand,.21,.845);
    link(head,knee,.32,1.11);
    link(head,hand,.21,.94);
  }
  const [left,right]=sides;
  link(left.knee,right.knee,.175,.94);
  link(left.boot,right.boot,.16,1.5);
  const base=[hip,chest,...sides.flatMap(s=>[s.shoulder,s.socket])];
  // Braces are measured from the actual suit on release.
  const braceStart=links.length;
  for(let i=0;i<base.length;i++)for(let j=i+1;j<base.length;j++)link(base[i],base[j],0);
  link(chest,head,.252);link(hip,head,.565,.618);
  for(const s of sides)link(s.shoulder,head,.286,.368);

  const d=new V(),offset=new V(),spin=new V(),normal=new V(),tmp=new V();
  const across=new V(),axis=new V(),forward=new V(),bend=new V();
  function knees(){
    // The leg may splay out from the hip, but the knee should fold forward
    // relative to the hip-to-ankle line. Distribute the correction by mass.
    across.subVectors(right.socket.p,left.socket.p).normalize();
    forward.crossVectors(d.subVectors(chest.p,hip.p),across).normalize();
    for(const {socket,knee,boot} of sides){
      axis.subVectors(boot.p,socket.p).normalize();
      bend.crossVectors(axis,across);
      if(bend.dot(forward)>0)bend.negate();
      if(bend.lengthSq()<.12)continue;
      bend.normalize();
      const backwards=d.subVectors(knee.p,socket.p).dot(bend);
      if(backwards>=-.012)continue;
      const factor=Math.min(.04,-backwards-.012)/(knee.w+.25*(socket.w+boot.w));
      knee.p.addScaledVector(bend,knee.w*factor);
      socket.p.addScaledVector(bend,-.5*socket.w*factor);
      boot.p.addScaledVector(bend,-.5*boot.w*factor);
    }
  }
  const candidates=[];
  let age=0,quiet=0,sleeping=false,remainder=0;
  function launch(centre,velocity,omega,hit,scale){
    age=quiet=remainder=0;sleeping=false;
    for(let i=braceStart;i<braceStart+base.length*(base.length-1)/2;i++){
      const c=links[i];c.min=c.max=c.a.p.distanceTo(c.b.p);
    }
    // A hit away from the hips produces a turning impulse. Keep the
    // incident velocity tangent to the strike instead of a random launch.
    const impact=Math.min(48,hit.normalSpeed);
    offset.subVectors(hip.p,hit.point).clampLength(0,1);
    spin.crossVectors(offset,hit.normal).multiplyScalar(-impact*.24).add(omega).clampLength(0,11);
    tmp.crossVectors(omega,d.subVectors(hip.p,centre)).add(velocity);
    tmp.addScaledVector(hit.normal,Math.min(impact*.56,Math.max(0,-tmp.dot(hit.normal))*.72));
    for(const n of nodes){
      n.v.crossVectors(spin,d.subVectors(n.p,hip.p)).add(tmp);
      n.prev.copy(n.p);
    }
    for(let i=0;i<braceStart;i++){
      const c=links[i];
      c.lo=c.min*scale;c.hi=c.max*scale;
    }
  }
  // Estimate the tangent plane once per step. Only the small patch around
  // the pilot is relevant, and the water height includes reservoir levels.
  function step(h,wind){
    age+=h;
    const origin=hip.p,x=origin.x,z=origin.z;
    const surf=surfaceAt(x,z),water=surf.type==='water',floor=Math.max(0,surf.h);
    const near=origin.y-floor<1.6+Math.abs(hip.v.y)*h;
    normal.set(0,1,0);
    if(near&&!water){
      const dx=surfaceAt(x-.5,z).h-surfaceAt(x+.5,z).h;
      const dz=surfaceAt(x,z-.5).h-surfaceAt(x,z+.5).h;
      normal.set(dx,1,dz).normalize();
    }
    const list=world?.near(origin,tmp.copy(origin).addScaledVector(hip.v,h),1.45,candidates);
    for(const n of nodes){
      const {p,v,prev,radius}=n;
      prev.copy(p);
      d.subVectors(wind,v);
      v.addScaledVector(d,Math.min(.24,n.drag*d.length()*h));
      v.y-=9.81*h;
      p.addScaledVector(v,h);
      if(list?.length){
        const hit=world.sweep(prev,p,radius,list);
        if(hit){
          const correction=Math.min(.4,hit.penetration)+.001;
          p.copy(hit.point).addScaledVector(hit.normal,correction);
          prev.addScaledVector(hit.normal,correction);
        }
      }
    }
    let grounded=false;
    for(let k=0;k<8;k++){
      if(k<6)knees();
      for(const c of links){
        const {a,b}=c;
        d.subVectors(b.p,a.p);
        const len=d.length(),lo=c.lo??c.min,hi=c.hi??c.max;
        if(len<1e-7||len>=lo&&len<=hi)continue;
        d.multiplyScalar((len-(len<lo?lo:hi))/(len*(a.w+b.w)));
        a.p.addScaledVector(d,a.w);b.p.addScaledVector(d,-b.w);
      }
      if(near)for(const n of nodes){
        const p=n.p;
        const gap=(p.y-floor)*normal.y+(p.x-x)*normal.x+(p.z-z)*normal.z;
        const depth=n.radius*(water?-.42:1)-gap;
        if(depth>0){
          p.addScaledVector(normal,depth);
          grounded=true;
        }
      }
    }
    let peak=0;
    for(const n of nodes){
      const {p,prev,v}=n;
      const incoming=v.dot(normal);
      v.subVectors(p,prev).multiplyScalar(1/h);
      if(near){
        const gap=(p.y-floor)*normal.y+(p.x-x)*normal.x+(p.z-z)*normal.z;
        if(gap<n.radius+.003){
          const rebound=water?0:Math.min(2.4,Math.max(0,-incoming-1.6)*.13);
          v.addScaledVector(normal,rebound-v.dot(normal));
          v.multiplyScalar(Math.exp(-h*(water?19:7)));
        }
      }
      peak=Math.max(peak,v.lengthSq());
    }
    quiet=grounded&&peak<.13?quiet+h:0;
    if(quiet>.42||age>14&&grounded&&peak<1)sleeping=true;
  }
  function advance(dt,wind){
    // Constraint corrections are divided by h to recover velocity. Never
    // integrate a tiny remainder as its own step after an impact.
    remainder+=Math.min(dt,.1);
    const h=1/120;
    while(remainder>=h-1e-10&&!sleeping){
      step(h,wind);remainder-=h;
    }
  }
  return {hip,chest,head,sides,nodes,launch,advance,get asleep(){return sleeping;}};
}
