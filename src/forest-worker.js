import {grainYaw} from './fields.js';
import {reserved} from './island-sites.js';
import {BASIN,heightAt,setTerrainSeed,getTerrainSeed,runwayInfluence,nearCorridor} from './heightcore.js';
import {landcoverAt} from './landcover.js';
const SIZE=320, GRID=22;
function rand(x,z,s){const v=Math.sin(x*127.1+z*311.7+s*74.7+getTerrainSeed()*.17)*43758.5453;return v-Math.floor(v);}
export function forestChunk(cx,cz,ground=null){
 const trees=[],cover={};
 for(let i=0;i<GRID;i++)for(let j=0;j<GRID;j++){
  const gx=cx*GRID+i,gz=cz*GRID+j;
  // Independent points within the chunk avoid visible plantation rows.
  const x=(cx+rand(gx,gz,1))*SIZE,z=(cz+rand(gx,gz,2))*SIZE;
  const h=heightAt(x,z);if(h<2||reserved(BASIN,x,z))continue;
  const dx=(heightAt(x+3,z)-heightAt(x-3,z))/6,dz=(heightAt(x,z+3)-heightAt(x,z-3))/6;
  const up=1/Math.sqrt(1+dx*dx+dz*dz);
  landcoverAt(x,z,h,up,cover);
  // Use the same height and slope samples for low-growing plants and scree.
  // Records carry position, radius, rotation, tint and kind, like the trees.
  if(ground && up>.71 && runwayInfluence(x,z)<.97 && !nearCorridor(x,z)){
   const stone=h<8||up<.91||h>365;
   const alpine=h>420;
   const chance=stone ? (alpine ? .14 : .36) : (.48+cover.forest*.31+cover.meadow*.32+cover.dry*.18+cover.marsh*.5)*(1-cover.farm*.93);
   const row=cover.farm>.5&&up>.977?grainYaw(x,z,h,getTerrainSeed()):null;
   if(row!==null&&rand(gx,gz,16)<.74){
    ground.push(x,h,z,.91+rand(gx,gz,17)*.29,row,rand(gx,gz,13),6,dx,dz);
   }else if(rand(gx,gz,9)<chance){
    let type=stone ? 2 : (cover.forest>.12||rand(gx,gz,10)<.22 ? 1 : 0);
    if(type===0&&cover.meadow>.31&&rand(gx,gz,16)>.57)type=7;
    if(alpine)type=5;
    else if(cover.marsh>.3)type=3;
    else if(cover.oldGrowth>.45&&rand(gx,gz,15)<.17)type=4;
    const size=(.52+rand(gx,gz,11)*.85)*(alpine?1.84:1);
    const a=rand(gx,gz,12)*6.283;
    // Let shrubs break up the gaps between trunks.
    const offset=type===1&&cover.forest>.12 ? 3.8 : 0;
    const px=x+Math.sin(a)*offset,pz=z+Math.cos(a)*offset;
    ground.push(px,offset?heightAt(px,pz):h,pz,size,a,rand(gx,gz,13),type,dx,dz);
   }
  }
  if(h<9||h>405)continue;
  if(cover.forest<=0||rand(gx,gz,3)>cover.forest*.88)continue;
  // Mixed-age stands leave gaps among tall, dark conifers for saplings.
  const age=cover.oldGrowth, mature=rand(gx,gz,14)>.23;
  const size=(cover.forest<.42&&!mature?.56:1)*(.7+rand(gx,gz,4)*.6)*(.72+cover.forest*.28)*(1+age*(mature ? .56 : -.34));
  const tone=rand(gx,gz,6)*(1-.68*age);
  trees.push(x,h-.12,z,size,rand(gx,gz,5)*Math.PI*2,tone,h>180||rand(gx,gz,7)>.56-.29*age?1:0);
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
