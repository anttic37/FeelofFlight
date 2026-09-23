import {heightAt,setTerrainSeed,getTerrainSeed} from './heightcore.js';
import {landcoverAt} from './landcover.js';
const SIZE=320, GRID=22;
function rand(x,z,s){const v=Math.sin(x*127.1+z*311.7+s*74.7+getTerrainSeed()*.17)*43758.5453;return v-Math.floor(v);}
export function forestChunk(cx,cz){
 const trees=[],cover={};
 for(let i=0;i<GRID;i++)for(let j=0;j<GRID;j++){
  const gx=cx*GRID+i,gz=cz*GRID+j;
  // Independent points within the chunk avoid visible plantation rows.
  const x=(cx+rand(gx,gz,1))*SIZE,z=(cz+rand(gx,gz,2))*SIZE;
  const h=heightAt(x,z);if(h<9||h>405)continue;
  const dx=(heightAt(x+3,z)-heightAt(x-3,z))/6,dz=(heightAt(x,z+3)-heightAt(x,z-3))/6;
  landcoverAt(x,z,h,1/Math.sqrt(1+dx*dx+dz*dz),cover);
  if(cover.forest<=0||rand(gx,gz,3)>cover.forest*.88)continue;
  const size=(.7+rand(gx,gz,4)*.6)*(.72+Math.min(1,cover.forest)*.28);
  trees.push(x,h-.12,z,size,rand(gx,gz,5)*Math.PI*2,rand(gx,gz,6),h>180||rand(gx,gz,7)>.56?1:0);
 }
 return new Float32Array(trees);
}
self.onmessage=({data})=>{
 if(data.type==='seed'){setTerrainSeed(data.seed);return;}
 try{const trees=forestChunk(data.x,data.z);self.postMessage({key:data.key,trees},[trees.buffer]);}
 catch(error){self.postMessage({key:data.key,error:String(error)});}
};
