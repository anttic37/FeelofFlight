import assert from 'node:assert/strict';
import {RUNWAYS,setTerrainSeed,heightAt,surfaceAt} from '../src/heightcore.js';

const seeds=[2163515075,0,1,2,1234,4294967295,1682461742,2329562412];
for(let i=1;i<=Number(process.argv[2]||0);i++)seeds.push(i*64710067>>>0);
let strips=0;
for(const seed of new Set(seeds)){
  setTerrainSeed(seed);
  assert.deepEqual(RUNWAYS.slice(0,3).map(r=>r.kind),['civil','military','test']);
  assert.ok(RUNWAYS[1].length>=1800&&RUNWAYS[2].length>=5000);
  for(const r of RUNWAYS){
    const point=(u,v)=>[r.x+u*r._c+v*r._s,r.z-u*r._s+v*r._c];
    const check=(u,v,tolerance)=>{
      const p=point(u,v),h=heightAt(...p);
      assert.ok(h>0&&Math.abs(h-r.elev)<=tolerance,
        [seed,r.name,u,v,h,r.elev].join(' '));
      assert.notEqual(surfaceAt(...p).type,'water');
    };
    for(let i=0;i<=60;i++){
      const v=(i/60-.5)*r.length;
      for(const u of [-r.width/2,0,r.width/2])check(u,v,1e-5);
    }
    for(const sign of [-1,1]){
      for(const d of [10,30,58])check(0,sign*(r.length/2+d),1);
      check(0,sign*(r.length/2+115),24);
      check(-r.width/2-34+4*sign,110-r.length/2,1);
    }
    if(r.kind==='test'||r.kind==='military'){
      for(const u of [-48,-32,-16])for(const v of [138,210,282])
        check(u-r.width/2,r.length/2-v,1e-5);
      for(const sign of [-1,1]){
        for(let d=0;d<=1100;d+=50){
          const p=point(0,sign*(r.length/2+d));
          assert.ok(Math.max(...p.map(Math.abs))<8192);
          assert.ok(heightAt(...p)<=r.elev+5+d*.068);
        }
      }
    }
    if(r===RUNWAYS[0])for(const x of [-80,-52,-15])for(const z of [133,150,167])check(x,z,1);
    strips++;
  }
}
console.log({islands:new Set(seeds).size,strips});
