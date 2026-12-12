// Shared by the terrain workers, the renderer and the flight model.
// All distances in metres. Reservoir coordinates run downhill along +Z.
export function localPoint(site,u,v){
  return {x:site.x+site.c*u+site.s*v,z:site.z-site.s*u+site.c*v};
}
export function localAxes(site,x,z){
  const dx=x-site.x,dz=z-site.z;
  return {u:dx*site.c-dz*site.s,v:dx*site.s+dz*site.c};
}
const ramp=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function clear(x,z,strips,r){
  return strips.every(p=>{
    const dx=x-p.x,dz=z-p.z;
    return Math.hypot(dx,dz)>r+p.length*.5+300 &&
      (Math.abs(dx*Math.cos(p.heading)-dz*Math.sin(p.heading))>r+190||
       Math.abs(dx*Math.sin(p.heading)+dz*Math.cos(p.heading))>r+1600);
  });
}
function sample(x,z,height){
  const h=height(x,z),dx=height(x+42,z)-height(x-42,z),dz=height(x,z+42)-height(x,z-42);
  const a=Math.atan2(-dx,-dz);
  return {x,z,h,c:Math.cos(a),s:Math.sin(a),slope:Math.hypot(dx,dz)/84};
}
export function alpineStrip(height,strips,peak){
  if(strips.some(r=>r.elev>305))return;
  let best,score=Infinity;
  for(let i=0;i<380;i++){
    const a=2.39996*i,d=490+153*(i%16);
    const x=peak.x+d*Math.cos(a),z=peak.z+d*Math.sin(a);
    const h=height(x,z);
    if(h<185||h>620||!clear(x,z,strips,370))continue;
    const site=sample(x,z,height);
    if(site.slope>.29)continue;
    for(let k=0;k<4;k++){
      const heading=Math.atan2(site.s,site.c)+Math.PI/2+k*.785398;
      const t={x,z,c:Math.cos(heading),s:Math.sin(heading)};
      let cost=0,over=0;
      for(const sign of [-1,1]){
        for(let l=0;l<=1250;l+=100){
          const p=localPoint(t,0,l*sign),dh=height(p.x,p.z)-h;
          if(l<=300)cost=Math.max(cost,Math.abs(dh));
          over=Math.max(over,dh-4-Math.max(0,l-155)*.065);
        }
        for(const v of [-160,0,160]){
          const p=localPoint(t,sign*90,v);
          cost=Math.max(cost,Math.abs(height(p.x,p.z)-h));
        }
      }
      const quality=cost+over*1.6-h*.032;
      if(cost<62&&over<32&&quality<score){
        score=quality;best={x,z,heading,elev:Math.round(h),width:19,length:320,m:55,pad:175,name:'Summit',alpine:true};
      }
    }
  }
  if(best)strips.push(best);
}
export function chooseBasin(height,strips,peak){
  let best=null,score=Infinity;
  for(let i=0;i<240;i++){
    const a=2.39996*i,d=650+183*(i%16),x=peak.x+d*Math.sin(a),z=peak.z+d*Math.cos(a);
    const h=height(x,z);
    if(h<108||h>540||!clear(x,z,strips,470))continue;
    const site=sample(x,z,height);
    if(site.slope<.075||site.slope>.38)continue;
    let err=0;
    for(const v of [-280,-150,0,120,250,375])for(const u of [-140,0,140]){
      const p=localPoint(site,u,v),y=height(p.x,p.z);
      err+=Math.abs(y-(h-.125*v));
      if(y<30)err+=2000;
    }
    if(err<score){score=err;best=site;}
  }
  return best;
}
export function basinHeight(s,x,z,h){
  const dx=x-s.x,dz=z-s.z;
  if(dx*dx+dz*dz>520*520)return h;
  const u=dx*s.c-dz*s.s,v=dx*s.s+dz*s.c;
  if(v< -390||v>440||Math.abs(u)>255)return h;
  const w=Math.abs(u+Math.sin(v*.023)*12+Math.sin(v*.051)*4);
  const rim=1-ramp(140,254,w);
  const weight=rim*ramp(-390,-275,v)*(1-ramp(315,440,v));
  const width=72+26*Math.sin(-v*.012)+8*Math.cos(v*.041);
  const bank=ramp(width-27,width+37,w);
  const head=ramp(195,280,-v);
  const lake=s.h-15+39*Math.max(head,bank)+.025*Math.max(0,-v);
  const gorge=s.h-54+13*ramp(245,294,v)+62*ramp(14,106,w);
  const blend=ramp(-2,24,v);
  const bed=lake+(gorge-lake)*blend;
  return h+(bed-h)*weight;
}
export function reserved(s,x,z){
  if(!s||Math.abs(x-s.x)>420||Math.abs(z-s.z)>420)return false;
  const {u,v}=localAxes(s,x,z);
  return v<330&&v> -270&&Math.abs(u)<(v>60?164:128);
}
export function inBasin(s,x,z){
  if(!s||Math.abs(x-s.x)>350||Math.abs(z-s.z)>350)return false;
  const {u,v}=localAxes(s,x,z);
  return v<=0&&v>=-275&&Math.abs(u)<144;
}
