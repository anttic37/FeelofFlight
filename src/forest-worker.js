import {grainYaw} from './fields.js';
import {reserved} from './island-sites.js';
import {seededNoise2 as noise,smooth,BASIN,heightAt,setTerrainSeed,getTerrainSeed,runwayInfluence,nearCorridor} from './heightcore.js';
import {landcoverAt} from './landcover.js';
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
   const chance=stone ? (alpine ? .048 : .105)*(.16+2*band) : (.48+cover.forest*.31+cover.meadow*.32+cover.dry*.18+cover.marsh*.5)*(1-cover.farm*.93);
   const row=cover.farm>.5&&up>.977?grainYaw(x,z,h,getTerrainSeed()):null;
   if(row!==null&&rand(gx,gz,16)<.74){
    ground.push(x,h,z,.91+rand(gx,gz,17)*.29,row,rand(gx,gz,13),6,dx,dz);
   }else if(rand(gx,gz,9)<chance){
    if(stone || (cover.forest<=0&&cover.farm<.12&&cover.marsh<.1&&band>.51&&rand(gx,gz,24)<.1)){
     const scale=(.92+1.32*rand(gx,gz,23))*(alpine?1.52:1);
     const bearing=Math.atan2(-dx,dz),tone=rand(gx,gz,13);
     const count=3+Math.floor(rand(gx,gz,25)*3);
     for(let k=0;k<count;k++){
      const along=k?(k%2?1:-1)*scale*(1+k*.77+rand(gx,gz,29+k)):0;
      const cross=k?(rand(gx,gz,36+k)-.5)*scale*2:0;
      const X=x+along*Math.cos(bearing)-cross*Math.sin(bearing);
      const Z=z+along*Math.sin(bearing)+cross*Math.cos(bearing);
      const Y=k?heightAt(X,Z):h;
      if(Y<1.6||reserved(BASIN,X,Z)||runwayInfluence(X,Z)>.16||nearCorridor(X,Z))continue;
      const sx=k?(heightAt(X+1,Z)-heightAt(X-1,Z))*.5:dx;
      const sz=k?(heightAt(X,Z+1)-heightAt(X,Z-1))*.5:dz;
      const s=k?scale*(.29+rand(gx,gz,43+k)*.51):scale;
      ground.push(X,Y,Z,s,bearing+rand(gx,gz,51+k)*2,tone,alpine?5:2,sx,sz);
      if(!alpine&&Y>4){
       ground.push(X,Y,Z,s*1.08,k*2.7,tone*.62,0,sx,sz);
       if(k===1)ground.push(X,Y,Z,s*.84,bearing,tone*.55,1,sx,sz);
      }
     }
     continue;
    }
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
self.onmessage=({data})=>{
 if(data.type==='seed'){setTerrainSeed(data.seed);return;}
 try{
  const points=[],trees=forestChunk(data.x,data.z,points),ground=new Float32Array(points);
  self.postMessage({key:data.key,trees,ground},[trees.buffer,ground.buffer]);
 }
 catch(error){self.postMessage({key:data.key,error:String(error)});}
};
