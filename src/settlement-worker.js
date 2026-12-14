import {parcelAt,FARM_GRID as N,FARM_STEP as step} from './fields.js';
import {getTerrainSeed,setTerrainSeed,heightAt,smooth,runwayInfluence,BASIN} from './heightcore.js';
import {reserved} from './island-sites.js';
import {heathAt} from './landcover.js';
import {planSettlements} from './settlement-plan.js';

// Expand from working farms along gentle land. Accumulate vertical travel
// even on the way back down so a hill cannot disappear from the path cost.
// Cache only visited heights. No per-frame terrain queries in the renderer.
function farmMap(towns,buildings){
 const field=new Uint8Array(N*N*2),height=new Float32Array(N*N).fill(NaN);
 const cost=new Float32Array(N*N).fill(Infinity),queued=new Uint8Array(N*N);
 const pending=[],neighbors=[1,-1,N,-N,N-1,N+1,-N-1,1-N];
 const cell=(x,z)=>Math.floor(x/step+N/2)+N*Math.floor(z/step+N/2);
 function h(i){
  if(Number.isNaN(height[i]))height[i]=heightAt(((i%N)+.5-N/2)*step,(Math.floor(i/N)+.5-N/2)*step);
  return height[i];
 }
 function visit(i,c){
  if(c>=cost[i])return;
  cost[i]=c;
  if(!queued[i]){queued[i]=1;pending.push(i);}
 }
 for(const p of towns)visit(cell(p.x,p.z),0);
 for(const p of buildings)if(p.kind==='barn'){
  visit(cell(p.x,p.z),0);
  if(!p.end)continue;
  const x=p.x-28*Math.sin(p.yaw),z=p.z-28*Math.cos(p.yaw);
  const mid=cell(x,z);
  for(let dz=-5;dz<=5;dz++)for(let dx=-5;dx<=5;dx++){
   const k=2*(mid+dz*N+dx)+1;
   field[k]=Math.max(field[k],Math.round(255*(1-smooth(28,72,step*Math.hypot(dx,dz)))));
  }
 }
 for(let q=0;q<pending.length;q++){
  const i=pending[q];queued[i]=0;
  if(i<2*N||i>=(N-2)*N||i%N<2||i%N>=N-2)continue;
  const y=h(i);
  if(y<8||y>265)continue;
  const east=h(i+1),west=h(i-1),north=h(i-N),south=h(i+N);
  const slope=Math.hypot(east-west,south-north)/(2*step);
  const ridge=Math.max(2*y-east-west,2*y-north-south,0);
  const ease=(1-smooth(.118,.216,slope))*(1-smooth(1.05,3.8,ridge));
  if(ease<.02)continue;
  field[i*2]=Math.round(255*ease*(1-smooth(385,650,cost[i])));
  for(const delta of neighbors){
   const j=i+delta,run=Math.abs(delta)===1||Math.abs(delta)===N?step:step*Math.SQRT2;
   if(cost[j]<=cost[i]+run)continue;
   const rise=Math.abs(y-h(j));
   if(rise>run*.205)continue;
   const c=cost[i]+run*(1+1.6*(1-ease))+rise*8;
   if(c<650)visit(j,c);
  }
 }
 // A valley road may reach both sides of a ridge. Within each individual
 // parcel keep only the largest contiguous patch. Reuse the cost and visit
 // buffers now that pathfinding is complete.
 const seed=getTerrainSeed(),largest=new Map(),ids=cost;
 ids.fill(0);
 for(const i of pending){
  ids[i]=field[2*i]<56 ? 0 : parcelAt(((i%N)+.5-N/2)*step,
   (Math.floor(i/N)+.5-N/2)*step,h(i),seed,true);
 }
 const erase=cells=>{for(const i of cells)field[2*i]=0;};
 const adjacent=[1,-1,N,-N];
 for(const start of pending){
  const id=ids[start];
  if(!id)continue;
  const cells=[start];ids[start]=0;
  for(let k=0;k<cells.length;k++){
   for(const d of adjacent){
    const j=cells[k]+d;
    if(ids[j]!==id)continue;
    ids[j]=0;cells.push(j);
   }
  }
  const old=largest.get(id);
  if(cells.length<6||old&&cells.length<=old.length)erase(cells);
  else {if(old)erase(old);largest.set(id,cells);}
 }
 // Reuse the visited terrain and pack two extra channels in the farm atlas.
 // Follow strictly downhill flow. Repeated paths build up wider wash beds.
 const map=new Uint8Array(N*N*4);
 for(let i=0;i<N*N;i++){
  map[i*4]=field[i*2];map[i*4+1]=field[i*2+1];
  const x=(i%N+.5-N/2)*step,z=(Math.floor(i/N)+.5-N/2)*step;
  if(x*x+z*z<57000000)map[i*4+3]=Math.round(255*heathAt(x,z));
 }
 let state=seed^0x6ab24185;
 function jitter(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state>>>28;}
 for(let row=52;row<N-52;row+=18)for(let col=52;col<N-52;col+=18){
  let i=(row+jitter())*N+col+jitter();
  if(h(i)<26||h(i)>560)continue;
  for(let n=0;n<68;n++){
   const y=h(i),x=(i%N+.5-N/2)*step,z=(Math.floor(i/N)+.5-N/2)*step;
   if(y<2||runwayInfluence(x,z)>.01||reserved(BASIN,x,z))break;
   let best=i,drop=.054;
   for(const d of neighbors){
    const fall=(y-h(i+d))*(Math.abs(d)===1||Math.abs(d)===N?1:Math.SQRT1_2);
    if(fall>drop){drop=fall;best=i+d;}
   }
   if(best===i)break;
   const k=i*4+2,amount=smooth(0,6,n)*(1-smooth(53,68,n));
   map[k]=Math.min(255,map[k]+Math.round(188*amount));
   // Fill the two half-cells beside a diagonal so the channel is continuous.
   const d=best-i;
   if(Math.abs(d)!==1&&Math.abs(d)!==N){
    const side=Math.sign(d)*N;
    for(const j of [i+side,best-side])map[4*j+2]=Math.max(map[4*j+2],amount*88);
   }
   i=best;
  }
 }
 // Let the crop lines end at an irregular clearing around remote lots.
 for(const p of buildings)if(p.remote){
  const c=cell(p.x,p.z);
  for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++){
   const k=(c+dz*N+dx)*4;
   map[k]*=smooth(16,54,Math.hypot(dx,dz)*step+12*(map[k+3]/255-.5));
  }
 }
 return map;
}

self.onmessage=({data})=>{
  setTerrainSeed(data.seed);
  const plan=planSettlements(data.obstacles,data.tracks);
  plan.fields=farmMap(plan.towns,plan.buildings);
  self.postMessage(plan,[plan.fields.buffer]);
};
