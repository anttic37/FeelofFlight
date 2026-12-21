// Run with Node 22.15+ using the game's own copy of Three.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});
const {assembly}=await import('../src/aircraft-art.js');
const {fracture}=await import('../src/fracture.js');
const {loadPlane,updatePlaneVisual}=await import('../src/dragon-lady.js');
const v=(...args)=>new THREE.Vector3(...args);
for(const s of [-1,1]){
  const group=new THREE.Group(),paint=new THREE.MeshBasicMaterial();
  const wing=assembly({group}).foil(group,paint,s,[[0,0,-1,1,.25],[2,0,-1,1,.25]]);
  group.updateMatrixWorld(true);
  for(const z of [-.82,.03,.87]){
    for(const [x,expected] of [[-1,0],[3,2]]){
      const ray=new THREE.Raycaster(v(x*s,.013,z),v(-Math.sign(x)*s,0,0));
      const hit=ray.intersectObject(wing)[0];
      assert.ok(hit && Math.abs(hit.point.x-expected*s)<1e-5,'Exposed airfoil end');
    }
  }
  const fragments=fracture(wing,group);
  assert.ok(fragments.length>1);
  const skin=fragments[0].mesh.material[0];
  assert.equal(skin.side,THREE.DoubleSide);
  assert.equal(paint.side,THREE.FrontSide);
  assert.equal(fracture(wing,group)[0].mesh.material[0],skin);
}

// No rasterization needed to ray-test the actual U-2 airframe.
const ctx={arc(){},beginPath(){},fill(){},lineTo(){},moveTo(){},closePath(){},
  createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),fillRect(){},strokeRect(){},fillText(){},createLinearGradient:()=>({addColorStop(){}}),
  getImageData:()=>({data:[]}),putImageData(){}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const plane=await loadPlane();
const jet=plane.sides[0];
updatePlaneVisual(plane,{},{throttle:.25});
const idleHeat=jet.nozzle.emissiveIntensity;
updatePlaneVisual(plane,{},{throttle:1},.5);
assert.ok(jet.nozzle.emissiveIntensity>idleHeat && jet.liner.emissiveIntensity>0);
jet.engine.removeFromParent();
updatePlaneVisual(plane,{},{throttle:1},.016);
assert.equal(jet.nozzle.emissiveIntensity,0);
assert.equal(jet.liner.emissiveIntensity,0);
plane.group.updateMatrixWorld(true);
const fuselage=plane.group.getObjectByName('Fuselage');
for(let i=0;i<36;i++){
  const a=(i+.23)*Math.PI/18;
  for(const r of [0,.16,.29,.4,.426,.46]){
    const ray=new THREE.Raycaster(v(r*Math.cos(a),.09+r*Math.sin(a),10),v(0,0,-1));
    const hit=ray.intersectObject(fuselage)[0];
    assert.ok(hit && hit.point.z>8.66,'Hole left by exhaust loss '+i+' '+r+' '+hit?.point.z);
  }
}
console.log('Closed airfoil roots and tips, two-sided fragments, intact U-2 aft frame');

for(const model of ['flyer','fortress','warthog','dragon-lady']){
  const aircraft=model==='dragon-lady'?plane:await (await import('../src/'+model+'.js')).loadPlane();
  aircraft.group.updateMatrixWorld(true);
  const wings=aircraft.breakawayParts.filter(part=>/^wing/.test(part.aeroSurface));
  assert.equal(wings.length,2);
  for(const part of wings){
    const panels=fracture(part.object,aircraft.group,{cell:part.cell,varied:true});
    assert.ok(panels.length>1);
    for(const {mesh} of panels){
      assert.ok(Number.isFinite(mesh.geometry.boundingSphere.radius));
      for(const m of mesh.material){
        if(!m.transparent && !m.alphaTest)assert.notEqual(m.side,THREE.FrontSide);
      }
    }
  }
  console.log(model,'wing breakup passed');
}
