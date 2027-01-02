import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
  return next(id,ctx);
}});
const T=await import('three');
const {assembly,compressorGeometry,tyreGeometry,smoothSections,wingRoot,nosePaint}=await import('../src/aircraft-art.js');
const {prepareAirframe,measureContacts}=await import('../src/airframe.js');
globalThis.requestAnimationFrame=cb=>setImmediate(cb);
const plane={group:new T.Group(),collisionParts:[]};
const {part,mesh,foil,wingMark,finish,loft}=assembly(plane);
{
  const rows=[[-4,.01,.01],[-3,.52,.62,.1],[0,.8,.82],[4,.3,.2]];
  const profile=smoothSections(rows);
  rows.forEach((r,i)=>assert.deepEqual(profile[i*3],r));
  assert.ok(profile.every(row=>row.every(Number.isFinite)&&row[1]<=.8&&row[2]<=.82));
  const fillet=wingRoot([[.5,0,-1,1,.3],[3,0,-.8,1,.15]],.6,1.8,.4,.35);
  assert.ok(fillet.length>5&&fillet.every(r=>r[3]===1));
  assert.deepEqual(fillet.at(-1),[3,0,-.8,1,.15]);
  const parent=new T.Group(),material=new T.MeshStandardMaterial();
  const body=loft(parent,material,rows,24,true),faces=body.geometry.index.count;
  nosePaint(body,material.clone(),-3);
  const cap=parent.children[1];
  assert.equal(body.geometry.index.count+cap.geometry.index.count,faces);
  assert.ok(cap.geometry.index.count>0);
  function seam(o){
    const p=o.geometry.attributes.position,n=o.geometry.attributes.normal,out=[];
    for(let i=0;i<p.count;i++)if(p.getZ(i)===-3)
      out.push([p.getX(i),p.getY(i),n.getX(i),n.getY(i),n.getZ(i)]);
    return out.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  }
  assert.equal(seam(cap).length,25);
  assert.deepEqual(seam(body),seam(cap));
}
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
// A pilot should see through the glazing, never through the sidewalls.
const {fitSill}=await import('../src/cockpit.js');
const deck=new T.Group();
fitSill(deck,new T.MeshStandardMaterial(),paint,{...assembly(plane),bodyV:z=>z/3},
  [[0,.5,.9,.54,.32],[1,.55,.95,.56,.35],[2,.56,.96,.58,.36],[3,.45,.91,.53,.42]],1,2);
deck.updateMatrixWorld(true);
const eye=new T.Vector3(0,.78,1.5);
for(const s of [-1,1]){
  const ray=new T.Raycaster(eye,new T.Vector3(s,0,0));
  const hit=ray.intersectObject(deck)[0];
  assert.ok(hit&&hit.distance>.5&&hit.distance<.62);
  assert.ok(Math.abs(hit.uv.y-.5)<.001);
}
assert.equal(new T.Raycaster(eye,new T.Vector3(0,1,0)).intersectObject(deck).length,0);
console.log('Airframe batching, canopy fit, contacts, wing markings and engine geometry OK');
