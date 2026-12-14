import {reserved,localAxes,localPoint} from './island-sites.js';
import { BASIN,getTerrainSeed, heightAt, nearCorridor, runwayInfluence, RUNWAYS } from './heightcore.js';
import { landcoverAt } from './landcover.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function offset(p,yaw,x,z) {
  const c=Math.cos(yaw),s=Math.sin(yaw);
  return {x:p.x+c*x+s*z,z:p.z-s*x+c*z};
}
function approach(x,z) {
  if(reserved(BASIN,x,z)||nearCorridor(x,z)||runwayInfluence(x,z)>.001)return true;
  for(const r of RUNWAYS){
    const dx=x-r.x,dz=z-r.z;
    const past=Math.abs(dx*r._s+dz*r._c)-r.length*.5;
    if(past>-60 && past<1450 && Math.abs(dx*r._c-dz*r._s)<225+.12*past)return true;
  }
  return false;
}

// Each town owns a main street with working farms along the roads out.
// Only accept a farm after sampling the complete route and both buildings.
export function planSettlements(obstacles=[],tracks=[]) {
  let state=getTerrainSeed()^0x7f4a7c15;
  function random(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}
  const cover={},towns=[],buildings=[],roads=[],drives=[];
  const occupied=new Map();
  function key(x,z){return Math.floor(x/64)*1000+Math.floor(z/64);}
  function reserve(p,r,lane=false){
    const k=key(p.x,p.z);
    if(!occupied.has(k))occupied.set(k,[]);
    occupied.get(k).push({x:p.x,z:p.z,r,lane});
  }
  function blocked(p,margin,route=false){
    const k=key(p.x,p.z);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const bin=occupied.get(k+i*1000+j);
      if(bin)for(const b of bin){
        if(b.lane && route)continue;
        if((p.x-b.x)**2+(p.z-b.z)**2<(b.r+margin)**2)return true;
      }
    }
    return false;
  }
  for(const o of obstacles)reserve(o,25);
  for(const path of tracks)for(const p of path)reserve(p,10);
  function dry(p,h,route=false){
    if(reserved(BASIN,p.x,p.z))return false;
    if(route&&h>86)return true;
    const dx=heightAt(p.x+8,p.z)-h,dz=heightAt(p.x,p.z+8)-h;
    landcoverAt(p.x,p.z,h,8/Math.hypot(8,dx,dz),cover);
    return cover.marsh<.22 && (route||cover.forest<.36);
  }
  function site(p){
    const h=heightAt(p.x,p.z);
    if(h<14||h>224||approach(p.x,p.z)||!dry(p,h)||cover.farm<.21||blocked(p,19))return false;
    return Math.abs(heightAt(p.x+18,p.z)-h)<1.9 && Math.abs(heightAt(p.x,p.z+18)-h)<1.9;
  }
  // Quadratic centreline, sampled in metres, then painted in the terrain atlas.
  function road(a,b,bend=0,limit=265){
    const len=distance(a,b),steps=Math.ceil(len/13),result=[];
    if(len<.001)return [a];
    let prev;
    for(let i=0;i<=steps;i++){
      const t=i/steps,w=4*t*(1-t)*bend/len;
      const x=a.x+(b.x-a.x)*t-(b.z-a.z)*w,z=a.z+(b.z-a.z)*t+(b.x-a.x)*w;
      const p={x,z},h=heightAt(x,z);
      if(h<9||h>limit||runwayInfluence(x,z)>.001||blocked(p,5,true)||!dry(p,h,true))return null;
      if(i && Math.abs(h-prev)>.22*len/steps)return null;
      result.push(p);prev=h;
    }
    return result;
  }
  // Bounded A* in a local grid. Keep the samples for each accepted segment
  // and round corners only if the replacement passes the same slope checks.
  function link(a,b,limit=265){
    const section=(p,q,curve=0)=>road(p,q,curve,limit);
    const bend=Math.min(1,distance(a,b)/500);
    const direct=section(a,b,85*bend)||section(a,b,-110*bend);
    if(direct)return direct;
    const origin={...a,h:heightAt(a.x,a.z),g:0,f:distance(a,b),id:0};
    const open=[origin],cost=new Map([[0,0]]);
    for(let n=0;n<154&&open.length;n++){
      let best=0;
      for(let j=1;j<open.length;j++)if(open[j].f<open[best].f)best=j;
      const p=open.splice(best,1)[0];
      if(p.g>cost.get(p.id))continue;
      if(distance(p,b)<100 && section(p,b)){
        const nodes=[b];
        for(let q=p;q;q=q.parent)nodes.unshift(q);
        for(let j=1;j<nodes.length-1;j++){
          const prev=nodes[j-1],next=nodes[j+1],q=nodes[j];
          const m={x:(prev.x+2*q.x+next.x)/4,z:(prev.z+2*q.z+next.z)/4};
          if(section(prev,m)&&section(m,next))nodes[j]=m;
        }
        // Cut the corners of the search grid, retaining the exact junctions.
        // Cars and the ground material use this same validated curve.
        const curve=[a];
        for(let j=1;j<nodes.length-1;j++){
          const q=nodes[j];
          const toward=p=>({x:q.x*.61+p.x*.39,z:q.z*.61+p.z*.39});
          const left=toward(nodes[j-1]),right=toward(nodes[j+1]);
          const arc=[left];
          for(let k=1;k<6;k++){
            const t=k/6,s=1-t;
            arc.push({x:s*s*left.x+2*t*s*q.x+t*t*right.x,z:s*s*left.z+2*t*s*q.z+t*t*right.z});
          }
          arc.push(right);
          if(section(right,nodes[j+1])&&arc.every((p,i)=>section(i?arc[i-1]:curve.at(-1),p)))
            curve.push(...arc);
          else curve.push(q);
        }
        curve.push(b);
        const path=[a];
        for(let j=1;j<curve.length;j++)path.push(...section(curve[j-1],curve[j]).slice(1));
        return path;
      }
      for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){
        if(!u&&!v)continue;
        const id=p.id+u+512*v,x=p.x+u*52,z=p.z+v*52;
        const length=52*Math.hypot(u,v),h=heightAt(x,z);
        const g=p.g+length+Math.abs(h-p.h)*3;
        if(g>=(cost.get(id)??Infinity)||h<9||Math.abs(h-p.h)>.22*length)continue;
        const q={x,z,h,id,parent:p,g,f:g+distance({x,z},b)*1.32};
        if(!section(p,q))continue;
        cost.set(id,g);open.push(q);
      }
    }
    return null;
  }
  function place(anchor,yaw,side,kind,end=false){
    const barn=kind==='barn',large=kind==='inn';
    const width=barn?22:large?16:12,depth=barn?13:large?11:9;
    const reach=depth*.5+9+random()*6;
    const p=offset(anchor,yaw,0,reach*side);
    if(blocked(p,width*.5+3))return null;
    let hi=-Infinity,lo=Infinity;
    for(const i of [-.5,0,.5])for(const j of [-.5,.5]){
      const q=offset(p,yaw,width*i,depth*j),h=heightAt(q.x,q.z);
      if(h<10||approach(q.x,q.z)||!dry(q,h))return null;
      hi=Math.max(hi,h);lo=Math.min(lo,h);
    }
    if(hi-lo>(barn?2:1.55))return null;
    return {...p,y:hi+.12,kind,yaw:yaw+(side>0?Math.PI:0),width,depth,anchor,
            tint:.8+random()*.29,end};
  }
  function add(b){
    buildings.push(b);
    drives.push([b.anchor,{x:b.x,z:b.z}]);
    reserve(b,b.width*.5+1);
  }
  const candidates=[];
  for(let x=-6760;x<6800;x+=205)for(let z=-6760;z<6800;z+=205){
    const p={x:x+random()*190,z:z+random()*190};
    if(site(p))candidates.push({...p,score:cover.farm*.44+random()});
  }
  candidates.sort((a,b)=>b.score-a.score);
  for(const p of candidates){
    if(towns.length>=21)break;
    if(towns.some(t=>distance(t,p)<970)||blocked(p,38))continue;
    const yaw=.56+(random()-.5)*.49+(random()<.5?0:Math.PI*.5);
    const left=offset(p,yaw,-88,0),right=offset(p,yaw,88,0);
    const street=road(left,right);
    if(!street)continue;
    const homes=[];
    for(let i=-3;i<=3;i++)for(const side of [-1,1]){
      if(i && random()<.2)continue;
      const anchor=offset(p,yaw,i*26+random()*5-2.5,0);
      const kind=i===-3&&side===1?'barn':i===0&&side===1?'inn':random()<.44?'cottage':'house';
      const b=place(anchor,yaw,side,kind);
      if(b)homes.push(b);
    }
    if(homes.length<6)continue;
    const town={x:p.x,z:p.z,yaw,left,right,homes:homes.length,farms:0};
    towns.push(town);roads.push(street);
    homes.forEach(add);
    for(const q of street)reserve(q,4,true);
  }
  // Connect nearby villages from the ends of their main streets.
  for(let i=0;i<towns.length;i++){
    const t=towns[i];
    for(const prev of towns.slice(0,i).sort((a,b)=>distance(t,a)-distance(t,b))){
      if(distance(t,prev)>2050)break;
      const towards=(a,b)=>distance(a.left,b)<distance(a.right,b)?a.left:a.right;
      const a=towards(t,prev),b=towards(prev,t);
      const connection=link(a,b);
      if(connection){roads.push(connection);break;}
    }
  }
  for(const path of roads.slice(towns.length))for(const p of path)reserve(p,4,true);
  for(const t of towns){
    for(const side of [-1,1]){
      const a=side<0?t.left:t.right;
      for(let attempt=0;attempt<32;attempt++){
        const yaw=t.yaw+(random()-.5)*2.7;
        const b=offset(a,yaw,side*(170+random()*415),0);
        if(!site(b))continue;
        const house=place(b,yaw,side,'house',true);
        const barn=place(b,yaw,-side,'barn',true);
        if(!house||!barn)continue;
        const path=road(a,b,(random()-.5)*132);
        if(!path)continue;
        if(path.some(p=>distance(p,barn)<14||distance(p,house)<10))continue;
        add(house);add(barn);roads.push(path);t.farms++;
        for(const p of path)reserve(p,4,true);
        break;
      }
    }
  }
  // Snap each approach to a real road segment on its own side of the
  // gorge. Validate the entire connector against buildings, water and grade.
  const bridgeRoads=[],turnouts=[];
  for(const {side,end} of BASIN?.approaches??[]){
    const start=localPoint(BASIN,side*end,180),options=[];
    const limit=Math.max(265,heightAt(start.x,start.z)+38);
    for(const path of roads){
      let nearest=null;
      for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],dx=b.x-a.x,dz=b.z-a.z;
        const t=Math.max(0,Math.min(1,((start.x-a.x)*dx+(start.z-a.z)*dz)/(dx*dx+dz*dz||1)));
        const p={x:a.x+dx*t,z:a.z+dz*t},d=distance(start,p);
        if(d>2100||d>=(nearest?.d??Infinity)||localAxes(BASIN,p.x,p.z).u*side<155||blocked(p,5,true))continue;
        nearest={p,d};
      }
      if(nearest)options.push(nearest);
    }
    options.sort((a,b)=>a.d-b.d);
    let path;
    for(const {p} of options.slice(0,4)){
      path=road(start,p,0,limit)||link(start,p,limit);
      if(path)break;
    }
    if(path)bridgeRoads.push(path);
    else turnouts.push(localPoint(BASIN,side*(end-10),180));
  }
  // Extend the network only after farms and bridge approaches are fixed.
  // Prefer sites away from the village core and existing crop land.
  const trails=[],outposts=[];
  for(const path of bridgeRoads)for(const p of path)reserve(p,5,true);
  for(const t of towns){
    if(outposts.length>=12)break;
    const starts=roads.filter(r=>r.length>8&&distance(r[0],t)<280);
    if(!starts.length)continue;
    let best=null;
    for(let i=0;i<42;i++){
      const path=starts[Math.floor(random()*starts.length)];
      const a=path[Math.floor((.3+.7*random())*path.length)];
      const yaw=random()*Math.PI*2;
      const anchor=offset(a,yaw,0,240+random()*480);
      if(towns.some(q=>distance(q,anchor)<430)||outposts.some(q=>distance(q,anchor)<975))continue;
      const h=heightAt(anchor.x,anchor.z);
      if(h<11||h>313||approach(anchor.x,anchor.z)||!dry(anchor,h)||blocked(anchor,11))continue;
      const score=(1-cover.farm)*.59+.24*(1-Math.min(1,h/90))+random()*.17;
      if(best&&score<=best.score)continue;
      const kind=outposts.length%3===0?'ruin':'cottage';
      const lot=place(anchor,yaw,1,kind);
      if(!lot)continue;
      const route=road(a,anchor,(random()-.5)*157,325);
      if(!route||route.some(p=>distance(p,lot)<9)||!road(anchor,lot,0,325))continue;
      best={score,route,lot};
    }
    if(!best)continue;
    const {route,lot}=best;
    route.push({x:lot.x,z:lot.z});
    for(const p of route)reserve(p,3,true);
    lot.remote=true;
    reserve(lot,10);buildings.push(lot);outposts.push(lot);trails.push(route);
  }
  return {towns,buildings,roads,drives,bridgeRoads,turnouts,trails};
}
