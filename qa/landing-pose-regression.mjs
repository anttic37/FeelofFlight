import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from '../assets/three-r164/build/three.module.min.js';
import {Glide} from '../src/glide.js';
registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});
globalThis.document={createElement:()=>({getContext:()=>({
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}
})})};
const {makeJumper}=await import('../src/jumper.js');
const pilot=makeJumper(new T.Group()),g=new Glide();
Object.assign(g,{fill:1,lines:1,deployTime:3,opening:4});
const p=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),closest=new T.Vector3();
const leg=new T.Line3(a,b);
let min=Infinity;
for(const slope of [0,.28,-.28])for(const left of [0,1])for(const right of [0,1]){
  Object.assign(g,{left,right,brake:Math.min(left,right)});
  for(let i=0;i<=180;i++){
    pilot.update(g,i/60,true,0,{x:slope,z:-slope});
    for(const side of pilot.sides){
      side.thigh.getWorldPosition(a);side.shin.getWorldPosition(b);
      side.hand.getWorldPosition(p);
      const gap=leg.closestPointToPoint(p,true,closest).distanceTo(p);
      min=Math.min(min,gap);
      assert.ok(gap>.176,'Glove through thigh '+[slope,left,right,i,side.sign,gap]);
      pilot.body.worldToLocal(p);
      if(p.y<.34&&p.y>-.14)assert.ok(p.x*side.sign>.26,'Hand crosses harness');
    }
  }
}
console.log({minHandToThighAxis:min});
