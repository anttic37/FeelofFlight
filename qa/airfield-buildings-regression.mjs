import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(id,ctx,next){
  if(id==='three')id=new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href;
  if(id.startsWith('three/addons/'))id=new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href;
  return next(id,ctx);
}});
const T=await import('three');
const {airfieldBuildings}=await import('../src/airfield-buildings.js');
const {setTerrainSeed,RUNWAYS}=await import('../src/heightcore.js');
const {createCollisionWorld}=await import('../src/collision-world.js');

const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},
  {get:(target,key)=>target[key]??(()=>{})});
globalThis.document={createElement:()=>({getContext:()=>ctx})};

const kinds=new Set();
for(const seed of [1,3]){
  setTerrainSeed(seed);
  const scene=new T.Scene(),group=new T.Group();
  scene.add(group);
  group.userData.collisionObstacle=true;
  const towers=airfieldBuildings(group,RUNWAYS);
  assert.equal(towers.length,RUNWAYS.length);
  const camera=new T.PerspectiveCamera(),world=createCollisionWorld(scene);
  world.refresh();
  const materials=new Set();
  for(const site of group.children){
    assert.ok(site.isLOD);
    assert.equal(site.levels.length,2);
    const [near,far]=site.children;
    assert.ok(near.userData.solidBounds.length>0);
    assert.deepEqual(far.userData.solidBounds,[]);
    const count=mesh=>mesh.geometry.attributes.position.count;
    assert.ok(count(near)>count(far));
    for(const mesh of [near,far]){
      materials.add(mesh.material);
      const {uv,position}=mesh.geometry.attributes;
      assert.equal(uv.count,position.count);
      assert.ok(uv.array.every(n=>n>=0&&n<=1));
      assert.ok(position.array.every(Number.isFinite));
    }
    for(const distance of [25,2000,50]){
      camera.position.copy(site.position);camera.position.y+=distance;
      camera.updateMatrixWorld();site.update(camera);
      assert.equal(near.visible,distance<500);
      assert.notEqual(far.visible,near.visible);
    }
  }
  assert.equal(materials.size,1);
  function across(site,y,z){
    const p=x=>site.localToWorld(new T.Vector3(x,y,z));
    return world.sweep(p(-23),p(23),.1);
  }
  for(const [i,r] of RUNWAYS.entries()){
    kinds.add(r.kind);
    const tower=group.children.find(o=>o.position.equals(towers[i]));
    assert.equal(tower.name,r.name+' ATC');
    assert.ok(across(tower,13,0));
    assert.equal(across(tower,5,8),null);
    if(r.kind==='military'){
      const site=group.getObjectByName(r.name);
      for(const z of [-49,0,49])assert.ok(across(site,3,z));
      for(const z of [-24,24])assert.equal(across(site,3,z),null);
    }
    if(r.kind==='test'){
      const site=group.getObjectByName(r.name);
      assert.ok(across(site,6,0));
      assert.ok(across(site,16,-43));
      for(const z of [-60,-32,41])assert.equal(across(site,6,z),null);
    }
  }
}
assert.deepEqual(kinds,new Set(['civil','test','military','alpine']));
console.log('Airfields: both detail levels, all tower types and open service lanes verified');
