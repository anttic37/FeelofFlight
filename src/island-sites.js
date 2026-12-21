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
export function alpineStrip(height,strips,peak,supported){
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
      if(cost<62&&over<32&&quality<score&&supported(x,z,heading,320,Math.round(h))){
        score=quality;best={x,z,heading,elev:Math.round(h),width:19,length:320,m:55,pad:175,name:'Summit',alpine:true};
      }
    }
  }
  if(best)strips.push(best);
}
export function chooseBasin(height,strips,peak,terrain=height){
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
  if(best)best.approaches=[-1,1].map(side=>{
    // Choose the shortest landing with a manageable climb to natural ground.
    let landing,low=Infinity;
    for(let end=248;end<=408;end+=16){
      const p=localPoint(best,side*end,180);
      const y=terrain(p.x,p.z);
      const slope=Math.abs(y-best.h-9.7)/(end-149);
      const cost=end+Math.max(0,slope-.18)*2400;
      if(cost<low){low=cost;landing={side,end,y};}
    }
    return landing;
  });
  return best;
}
export function basinHeight(s,x,z,h){
  const dx=x-s.x,dz=z-s.z;
  if(dx*dx+dz*dz>520*520)return h;
  const u=dx*s.c-dz*s.s,v=dx*s.s+dz*s.c;
  const d=Math.abs(u),cross=Math.abs(v-180);
  if(v< -390||v>440)return h;
  const raw=d>255?h:basinBed(s,u,v,h);
  if(cross>=56||d<68||!s.approaches)return raw;
  const {end,y}=s.approaches[u<0?0:1];
  if(d>=end+16)return raw;
  // Cut the banks beneath the deck. Ease into a constant grade, then
  // feather the embankment back into the hillside across both shoulders.
  const level=s.h+9.68;
  const x0=131, ease=18, run=end-x0;
  const t=Math.max(0,Math.min(run,d-x0));
  const along=t<ease?t*t/(2*ease):t>run-ease?run-ease-(run-t)**2/(2*ease):t-ease*.5;
  const target=level+(y-level)*along/(run-ease);
  const grade=Math.min(target,raw)+Math.max(0,target-raw)*ramp(96,114,d);
  const width=13+Math.min(43,14+Math.abs(grade-raw)*1.1);
  return raw+(grade-raw)*(1-ramp(13,width,cross))*(1-ramp(end-14,end+16,d));
}
function basinBed(s,u,v,h){
  const w=Math.abs(u+Math.sin(v*.023)*12+Math.sin(v*.051)*4);
  const rim=1-ramp(140,254,w);
  const weight=rim*ramp(-390,-275,v)*(1-ramp(315,440,v));
  // Signed metres from the bank. A narrow, gently sloping shelf separates
  // deep water from the steeper hillside. Preserve the rim and bridge approaches.
  const spur=3.1*Math.sin(.084*v+.026*u)+1.4*Math.sin(.167*v-.13*u)+.73*Math.sin(.288*v+.21*u);
  const shore=w-72-23*Math.sin(-v*.012)-7*Math.cos(v*.041)+spur;
  const end=-v-224+6*Math.sin(.057*u)+spur;
  const d=.5*(shore+end+Math.hypot(shore-end,11));
  const lake=s.h-15+12*ramp(-53,-10,d)+5*ramp(-16,10,d)
    +22*ramp(6,47,d)+.025*Math.max(0,-v)*ramp(11,46,d);
  const side=w-33+3*Math.sin(v*.07)+.68*spur;
  const toe=v-270+spur;
  const b=.5*(side+toe+Math.hypot(side-toe,8));
  const gorge=s.h-54+6*ramp(-25,-8,b)+4*ramp(-11,11,b)
    +60*ramp(5,73,side)+3*ramp(4,26,toe);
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
