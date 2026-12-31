import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
  return next(id,ctx);
}});
const T=await import('three');
const {assembly,compressorGeometry,tyreGeometry}=await import('../src/aircraft-art.js');
const {prepareAirframe,measureContacts}=await import('../src/airframe.js');
globalThis.requestAnimationFrame=cb=>setImmediate(cb);
const plane={group:new T.Group(),collisionParts:[]};
const {part,mesh,foil,wingMark,finish}=assembly(plane);
const wing=part(plane.group,'Wing');
plane.collisionParts.push(wing);
const paint=new T.MeshBasicMaterial(),badge=paint.clone();
const skin=foil(wing,paint,-1,[[0,0,-1,1,.26],[1,.1,-.8,1,.2],[3,.6,-.6,1,.13]]);
wingMark(skin,badge,-1.7,.1,1);
const mark=wing.children.find(o=>o.material===badge);
assert.equal(mark.castShadow,false);
const p=mark.geometry.attributes.position,src=skin.geometry.attributes.position;
assert.ok(p.count>3&&p.count<src.count);
for(let i=0;i<p.count;i++){
  const v=new T.Vector3().fromBufferAttribute(p,i);
  assert.ok(Array.from({length:src.count},(_,j)=>new T.Vector3().fromBufferAttribute(src,j)).some(u=>u.equals(v)));
  assert.ok(mark.geometry.attributes.normal.getY(i)>0);
}
mesh(wing,new T.BoxGeometry(.2,.2,.2),paint);
const mixed=part(plane.group,'Mixed');
mesh(mixed,new T.BoxGeometry(),paint);
mesh(mixed,new T.BoxGeometry().toNonIndexed(),paint);
finish();
const merged=wing.children.find(o=>o.material===paint).geometry;
assert.ok(merged.index&&merged.attributes.position.count<merged.index.count);
assert.equal(mixed.children.length,1);
assert.equal(mixed.children[0].geometry.attributes.position.count,72);
const before=measureContacts(plane);
await prepareAirframe(plane);
const after=measureContacts(plane);
function extrema(points){
  return [0,1,2].flatMap(i=>[1,-1].map(s=>Math.max(...points.map(p=>s*p[i]))));
}
assert.deepEqual(extrema(after),extrema(before));

const fan=compressorGeometry(24,.216,.851);
for(const n of fan.attributes.normal.array)assert.ok(Number.isFinite(n));
for(let i=0;i<fan.attributes.normal.count;i++)assert.ok(fan.attributes.normal.getZ(i)<0);
const wheel=tyreGeometry(.417,.31);
wheel.rotateZ(Math.PI/2);
wheel.computeBoundingBox();
assert.ok(Math.abs(wheel.boundingBox.min.y+.417)<1e-6);
assert.ok(Math.abs(wheel.boundingBox.max.x-.155)<1e-6);
console.log('Airframe batching, contacts, wing markings and engine geometry OK');
