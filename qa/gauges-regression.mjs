import assert from 'node:assert/strict';
import { Gauges } from '../src/gauges.js';

// Record the actual canvas commands so a correct readout cannot hide
// a needle bound to another flight parameter.
const text=[],rotations=[];
let pivot;
const ctx=new Proxy({
  createRadialGradient:()=>({addColorStop(){}}),
  createLinearGradient:()=>({addColorStop(){}}),
  translate(x,y){pivot=[x,y];},
  rotate(a){rotations.push([...pivot,a]);},
  fillText(value,x,y){text.push([value,x,y]);}
},{get:(target,key)=>target[key]??(()=>{})});
const canvas=()=>({style:{},getContext:()=>ctx});
const dataset={};
globalThis.document={documentElement:{dataset},createElement:canvas};
const types=['mustang','flyer','a10','b17','u2','xe285','harrier','x15','b52'];
for(const plane of types){
  dataset.plane=plane;
  text.length=0;
  const panel=new Gauges(canvas());
  const x=panel.cx[5];
  assert.ok(text.some(([t,c])=>t==='POWER %'&&c===x),plane);
  for(const [power,nozzle,crashed,expected] of [
    [0,90,false,0],[.74,0,false,74],[.74,98,false,74],
    [1,45,false,100],[1.25,0,false,125],[1.5,90,false,150],[1,0,true,0]
  ]){
    rotations.length=text.length=0;
    panel.update({enginePower:power,nozzle,crashed,airspeed:0,equivalentSpeed:0,
      pos:{y:12},vel:{y:0},gLoad:1,rotorRPM:590,flyerRPM:320},
      {},{hdg:0,bank:0,pitchDeg:0});
    const angle=rotations.find(([cx,cy])=>cx===x&&cy===panel.cy)?.[2];
    assert.ok(Math.abs(angle-(135+270*expected/150)*Math.PI/180)<1e-8,plane);
    assert.ok(text.some(([t,c])=>c===x&&t===expected+'%'),plane);
  }
}
console.log('Power gauge sweep and digits verified on',types.length,'aircraft');
