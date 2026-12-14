import {grainYaw} from './fields.js';
import {reserved} from './island-sites.js';
import {seededNoise2 as noise,smooth,BASIN,heightAt,setTerrainSeed,getTerrainSeed,runwayInfluence,nearCorridor} from './heightcore.js';
import {landcoverAt,heathAt} from './landcover.js';
import {ROOT_SIZE,MAX_DEPTH,GRID_RES} from './terrain-quadtree.js';

// Sample the same diagonal and spacing as the final terrain leaves. One
// triangle gives both the contact height and the normal, even on a crest.
const cell=ROOT_SIZE/(1<<MAX_DEPTH)/GRID_RES;
function stoneSite(x,z){
 const x0=Math.floor(x/cell)*cell,z0=Math.floor(z/cell)*cell;
 const u=(x-x0)/cell,v=(z-z0)/cell;
 const b=heightAt(x0+cell,z0),c=heightAt(x0,z0+cell);
 if(u+v<=1){
  const a=heightAt(x0,z0);
  return [a+u*(b-a)+v*(c-a),(b-a)/cell,(c-a)/cell];
 }
 const d=heightAt(x0+cell,z0+cell);
 return [d+(1-u)*(c-d)+(1-v)*(b-d),(d-c)/cell,(d-b)/cell];
}

// A fractured core, a shoulder and a tapering apron biased downhill.
// Each shoulder has its own ground contact, not one long tilted mesh.
function rockBed(ground,gx,gz,x,z,dx,dz,span,kind){
 const r=k=>rand(gx,gz,300+kind*37+k);
 const angle=Math.atan2(dx,dz)+.65*(r(0)-.5);
 const c=Math.cos(angle),s=Math.sin(angle),side=r(1)<.5?-1:1;
 const tone=.17+.63*r(2),alpine=kind===5;
 const count=kind===10?5+Math.floor(r(3)*3):3+Math.floor(r(3)*2);
 for(let k=0;k<count;k++){
  const a=k*2.4+r(4+k)*1.25;
  const d=k===0?0:k===1?1.06:1.04+.18*k+.38*r(12+k);
  const along=side*span*d*Math.cos(a);
  const across=span*d*(.78*Math.sin(a)-.23);
  const X=x+c*along+s*across,Z=z-s*along+c*across;
  if(reserved(BASIN,X,Z)||runwayInfluence(X,Z)>.018||nearCorridor(X,Z))continue;
  const [Y,sx,sz]=stoneSite(X,Z);
  if(Y<1.6||sx*sx+sz*sz>1.18)continue;
  const size=span*(k===0?1:k===1?.53+.2*r(20):(.32+.26*r(20+k))*Math.exp(-.29*(k-2)));
  const yaw=angle+(r(28+k)-.5)*(k<2?.83:3.7);
  const shade=tone+.18*(r(36+k)-.5);
  ground.push(X,Y-.105*size,Z,size,yaw,shade,kind,sx,sz);
  if(!alpine&&Y>4&&Y<350&&k>0&&k<=3){
   // Grow tufts out of the sheltered cracks and rim, not through the core.
   const dir=Math.atan2(across,along)-angle,offset=size*.91;
   const px=X+Math.cos(dir)*offset,pz=Z+Math.sin(dir)*offset;
   if(nearCorridor(px,pz)||runwayInfluence(px,pz)>.02||reserved(BASIN,px,pz))continue;
   const [py,tx,tz]=stoneSite(px,pz);
   ground.push(px,py,pz,Math.min(1.3,.51+.23*size),dir,tone*.62,k===1&&r(49)>.52?1:0,tx,tz);
  }
 }
}
const SIZE=320, GRID=22;
function rand(x,z,s){const v=Math.sin(x*127.1+z*311.7+s*74.7+getTerrainSeed()*.17)*43758.5453;return v-Math.floor(v);}
// Reuse the ground stream. A submerged ledge has a few large
// outcrops and a trail of smaller stones following the local contour.
function seabedRocks(ground,gx,gz,x,h,z){
 const belt=smooth(.3,.72,noise(x*.007+19,z*.009-43));
 if(rand(gx,gz,81)>.025+.18*belt*belt)return;
 const dx=(heightAt(x+3,z)-heightAt(x-3,z))/6;
 const dz=(heightAt(x,z+3)-heightAt(x,z-3))/6;
 if(dx*dx+dz*dz>.095)return;
 const yaw=Math.atan2(-dx,dz)+rand(gx,gz,82)-.5;
 const r=.78+rand(gx,gz,83)*1.58;
 const count=2+Math.floor(rand(gx,gz,84)*4);
 for(let k=0;k<count;k++){
  const along=k?(k%2?1:-1)*r*(.8+k*.96+rand(gx,gz,120+k)*.62):0;
  const cross=k?r*(rand(gx,gz,85+k)-.5)*3.2:0;
  const X=x+along*Math.cos(yaw)-cross*Math.sin(yaw);
  const Z=z+along*Math.sin(yaw)+cross*Math.cos(yaw);
  const Y=k?heightAt(X,Z):h;
  if(Y>-.95||Y< -10)continue;
  const size=Math.min((-Y-.28)*.65,r*(k?.26+.57*rand(gx,gz,92+k):1));
  ground.push(X,Y-.09*size,Z,size,yaw+rand(gx,gz,100+k)*3,rand(gx,gz,110+k),8,dx,dz);
 }
}
export function forestChunk(cx,cz,ground=null){
 const trees=[],cover={};
 for(let i=0;i<GRID;i++)for(let j=0;j<GRID;j++){
  const gx=cx*GRID+i,gz=cz*GRID+j;
  // Independent points within the chunk avoid visible plantation rows.
  const x=(cx+rand(gx,gz,1))*SIZE,z=(cz+rand(gx,gz,2))*SIZE;
  const h=heightAt(x,z);
  if(h<2){
   if(ground&&h< -1.25&&h> -9.5)seabedRocks(ground,gx,gz,x,h,z);
   continue;
  }
  if(reserved(BASIN,x,z))continue;
  const dx=(heightAt(x+3,z)-heightAt(x-3,z))/6,dz=(heightAt(x,z+3)-heightAt(x,z-3))/6;
  const up=1/Math.sqrt(1+dx*dx+dz*dz);
  landcoverAt(x,z,h,up,cover);
  // Use the same height and slope samples for low-growing plants and scree.
  // Records carry position, radius, rotation, tint and kind, like the trees.
  if(ground && up>.71 && runwayInfluence(x,z)<.97 && !nearCorridor(x,z)){
   const stone=h<8||up<.91||h>365;
   const alpine=h>420;
   // Talus follows narrow outcrops, with occasional lowland erratics.
   const band=1-smooth(.025,.16,Math.abs(noise(x*.009+56,z*.013)-.48));
   // Wind-pruned islands and exposed shelves persist beyond grass range.
   // Select parents in belts, then scatter smaller satellites along contour.
   const shore=h<13,exposed=up<.967||h>310;
   const open=h<455&&cover.marsh<.25&&cover.forest<.24&&cover.farm<.64&&runwayInfluence(x,z)<.02;
   const heath=open?heathAt(x,z):0;
   // Concentrate rock on broken slopes and coastal shelves. Leave the
   // flatter meadows uninterrupted and keep the original scrub belts.
   const rough=smooth(.018,.087,1-up);
   const suitable=cover.marsh<.12&&cover.farm<.28&&runwayInfluence(x,z)<.018;
   let bed=false;
   if(open&&rand(gx,gz,133)<(shore?.19:exposed?.13:.105)*smooth(.49,.69,heath)){
    const rock=suitable&&(h<3.8||exposed||rand(gx,gz,134)<(shore?.31:.09*rough));
    if(rock){
     rockBed(ground,gx,gz,x,z,dx,dz,1.85+rand(gx,gz,136)*2.1,10);
     bed=true;
    }else{
     const angle=Math.atan2(dx,dz)+.43*(rand(gx,gz,135)-.5);
     const span=1.75+rand(gx,gz,136)*1.65;
     const count=3+Math.floor(rand(gx,gz,137)*4);
     for(let k=0;k<count;k++){
      const along=k?(k%2?1:-1)*span*(.88*k+rand(gx,gz,138+k)):0;
      const off=k?span*(rand(gx,gz,145+k)-.5)*4.7:0;
      const X=x+Math.cos(angle)*along+Math.sin(angle)*off;
      const Z=z-Math.sin(angle)*along+Math.cos(angle)*off;
      const Y=k?heightAt(X,Z):h;
      if(Y<1.2||reserved(BASIN,X,Z)||runwayInfluence(X,Z)>.025||nearCorridor(X,Z))continue;
      const sx=k?(heightAt(X+2,Z)-Y)*.5:dx,sz=k?(heightAt(X,Z+2)-Y)*.5:dz;
      const size=k?span*(.24+.52*rand(gx,gz,153+k)):span;
      const tone=rand(gx,gz,170+k);
      ground.push(X,Y-.07*size,Z,size,angle+3.74*(tone-.5),tone,9,sx,sz);
      if(Y>3&&Y<320)ground.push(X,Y,Z,1+tone,angle+2*k,shore?.91:tone*.5,0,sx,sz);
     }
    }
   }
   const chance=stone ? (alpine ? .048 : .105)*(.16+2*band) : (.48+cover.forest*.31+cover.meadow*.32+cover.dry*.18+cover.marsh*.5)*(1-cover.farm*.93);
   const row=cover.farm>.5&&up>.977?grainYaw(x,z,h,getTerrainSeed()):null;
   if(row!==null&&rand(gx,gz,16)<.74){
    ground.push(x,h,z,.91+rand(gx,gz,17)*.29,row,rand(gx,gz,13),6,dx,dz);
   }else if(rand(gx,gz,9)<chance){
    if(!bed&&suitable&&(stone || (cover.forest<=0&&cover.farm<.12&&band>.51&&rand(gx,gz,24)<.058*rough))){
     const scale=(.8+1.05*rand(gx,gz,23))*(alpine?1.4:1);
     rockBed(ground,gx,gz,x,z,dx,dz,scale,alpine?5:2);
     continue;
    }
    if(stone||bed)continue;
    let type=cover.forest>.12||rand(gx,gz,10)<.22 ? 1 : 0;
    if(type===0&&cover.meadow>.31&&rand(gx,gz,16)>.57)type=7;
    if(cover.marsh>.3)type=3;
    else if(cover.oldGrowth>.45&&rand(gx,gz,15)<.17)type=4;
    const size=(.52+rand(gx,gz,11)*.85);
    const a=rand(gx,gz,12)*6.283;
    // Let shrubs break up the gaps between trunks.
    const offset=type===1&&cover.forest>.12 ? 3.8 : 0;
    const px=x+Math.sin(a)*offset,pz=z+Math.cos(a)*offset;
    ground.push(px,offset?heightAt(px,pz):h,pz,size,a,rand(gx,gz,13),type,dx,dz);
   }
  }
  if(h<9||h>405)continue;
  // Small sheltered copses in otherwise bare grassland. They use the
  // normal tree collision, canopy shadows and ground coverage.
  if(cover.forest<=0&&h>15&&h<278&&up>.93&&cover.marsh<.18&&cover.farm<.4
     &&runwayInfluence(x,z)<.015&&!nearCorridor(x,z)){
   const shelter=noise(x*.0041-8,z*.0051+15);
   if(shelter>.47)cover.forest=.74*smooth(.62,.79,heathAt(x,z))*smooth(.47,.67,shelter);
  }
  if(cover.forest<=0)continue;
  // Broad habitat belts, smaller stands and gaps, then individual variation.
  const gap=noise(x*.016+31,z*.016-22),stand=noise(x*.006-41,z*.006+5);
  const density=(.28+.8*smooth(.17,.57,gap))*(.74+.42*stand);
  if(rand(gx,gz,3)>cover.forest*density)continue;
  const age=cover.oldGrowth, mature=rand(gx,gz,14)>.15+.32*(1-stand);
  const size=(mature ? 1 : .56)*(.78+rand(gx,gz,4)*.43)*(.74+cover.forest*.26)*(1+age*.47+.37*(stand-.45));
  const tone=(rand(gx,gz,6)*.64+gap*.36)*(1-.68*age);
  const cold=smooth(104,295,h),dry=noise(x*.004+19,z*.004+41);
  const evergreen=smooth(.22,.78,stand+.38*cold+.22*age+.09*(dry-.5));
  const mix=rand(gx,gz,7);
  const species=mix<evergreen
    ? (rand(gx,gz,19)<smooth(.35,.76,dry+.12*cold)?3:1)
    : (rand(gx,gz,20)<smooth(.31,.77,1-dry+.23*cold)?2:0);
  trees.push(x,h-.12,z,size,rand(gx,gz,5)*Math.PI*2,tone,species);
 }
 return new Float32Array(trees);
}
// Build one island-wide estimate of crown density independently of the
// rolling mesh cache. The terrain shader supplies local slope and altitude.
function skyline(n){
 const map=new Uint8Array(n*n),step=16384/n,cover={};
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const x=(i+.5-n/2)*step,z=(j+.5-n/2)*step;
  if(x*x+z*z>57000000||reserved(BASIN,x,z))continue;
  landcoverAt(x,z,90,1,cover);
  if(cover.forest<=0)continue;
  const gap=noise(x*.016+31,z*.016-22),stand=noise(x*.006-41,z*.006+5);
  const density=(.28+.8*smooth(.17,.57,gap))*(.74+.42*stand);
  map[j*n+i]=Math.round(255*Math.min(1,cover.forest*density*(.91+.28*cover.oldGrowth)));
 }
 return map;
}
self.onmessage=({data})=>{
 if(data.type==='seed'){setTerrainSeed(data.seed);return;}
 if(data.type==='skyline'){
  setTerrainSeed(data.seed);
  const map=skyline(data.res);
  self.postMessage(map,[map.buffer]);return;
 }
 try{
  const points=[],trees=forestChunk(data.x,data.z,points),ground=new Float32Array(points);
  self.postMessage({key:data.key,trees,ground},[trees.buffer,ground.buffer]);
 }
 catch(error){self.postMessage({key:data.key,error:String(error)});}
};
