import {reserved} from './island-sites.js';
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
  function road(a,b,bend=0){
    const len=distance(a,b),steps=Math.ceil(len/13),result=[];
    if(len<.001)return [a];
    let prev;
    for(let i=0;i<=steps;i++){
      const t=i/steps,w=4*t*(1-t)*bend/len;
      const x=a.x+(b.x-a.x)*t-(b.z-a.z)*w,z=a.z+(b.z-a.z)*t+(b.x-a.x)*w;
      const p={x,z},h=heightAt(x,z);
      if(h<9||h>265||runwayInfluence(x,z)>.001||blocked(p,5,true)||!dry(p,h,true))return null;
      if(i && Math.abs(h-prev)>.22*len/steps)return null;
      result.push(p);prev=h;
    }
    return result;
  }
  // Bounded A* in a local grid. Keep the samples for each accepted segment
  // and round corners only if the replacement passes the same slope checks.
  function link(a,b){
    const direct=road(a,b,85)||road(a,b,-110);
    if(direct)return direct;
    const origin={...a,h:heightAt(a.x,a.z),g:0,f:distance(a,b),id:0};
    const open=[origin],cost=new Map([[0,0]]);
    for(let n=0;n<154&&open.length;n++){
      let best=0;
      for(let j=1;j<open.length;j++)if(open[j].f<open[best].f)best=j;
      const p=open.splice(best,1)[0];
      if(p.g>cost.get(p.id))continue;
      if(distance(p,b)<100 && road(p,b)){
        const nodes=[b];
        for(let q=p;q;q=q.parent)nodes.unshift(q);
        for(let j=1;j<nodes.length-1;j++){
          const prev=nodes[j-1],next=nodes[j+1],q=nodes[j];
          const m={x:(prev.x+2*q.x+next.x)/4,z:(prev.z+2*q.z+next.z)/4};
          if(road(prev,m)&&road(m,next))nodes[j]=m;
        }
        const path=[a];
        for(let j=1;j<nodes.length;j++)path.push(...road(nodes[j-1],nodes[j]).slice(1));
        return path;
      }
      for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){
        if(!u&&!v)continue;
        const id=p.id+u+512*v,x=p.x+u*52,z=p.z+v*52;
        const length=52*Math.hypot(u,v),h=heightAt(x,z);
        const g=p.g+length+Math.abs(h-p.h)*3;
        if(g>=(cost.get(id)??Infinity)||h<9||Math.abs(h-p.h)>.22*length)continue;
        const q={x,z,h,id,parent:p,g,f:g+distance({x,z},b)*1.32};
        if(!road(p,q))continue;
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
  return {towns,buildings,roads,drives};
}
