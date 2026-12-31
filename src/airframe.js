import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { buildSupportTree, supportVertex } from './support-tree.js';

const supportIndices=new WeakMap();
const supportTrees=new WeakMap();
// A linear support maximum always lies on a convex-hull vertex. For static
// meshes this is exact at every rotation, not a simplified collision shape.
// Deforming meshes still use their current posed vertices.
export async function prepareAirframe(plane){
  // Prepare only parts used by the contact queries. A wing and its
  // separate control surfaces can reach the same mesh through two roots.
  const meshes=new Set();
  for(const part of collisionRoots(plane))part?.traverse(o=>{
    if(o.isMesh&&!o.isSkinnedMesh&&!separatePart(o,part))meshes.add(o);
  });
  let deadline=performance.now()+5;
  for(const mesh of meshes){
    const geometry=mesh.geometry,attribute=geometry?.attributes.position;
    if(!attribute||attribute.count<64||supportIndices.has(geometry)||supportTrees.has(geometry))continue;
    // Yield on elapsed work, rather than losing a frame per morph mesh.
    if(performance.now()>=deadline){
      await new Promise(requestAnimationFrame);
      deadline=performance.now()+5;
    }
    if(mesh.morphTargetInfluences?.length){
      supportTrees.set(geometry,buildSupportTree(geometry));
      continue;
    }
    const points=[];for(let i=0;i<attribute.count;i++){const p=new THREE.Vector3().fromBufferAttribute(attribute,i);p.sourceIndex=i;points.push(p);}
    const hull=new ConvexHull().setFromPoints(points),indices=new Set();
    for(const face of hull.faces){let edge=face.edge;do{indices.add(edge.head().point.sourceIndex);edge=edge.next;}while(edge!==face.edge);}
    if(indices.size>=4)supportIndices.set(geometry,[...indices]);
  }
}

// WHAT SHAPE IS THE AEROPLANE, ACTUALLY.
//
// Both crash paths used to answer that from constants typed by hand, and both were wrong in
// every dimension: the wing chord was 1.6 m against a real 2.71, the fin sat at z 3.4 against a
// real 2.55, the fuselage was 18% too fat. Worse, the constants described the INTACT aeroplane,
// while wreckage.js shears the wings off at 15 m/s — so a fuselage with no wings was still
// being held up on contact points 5.5 m out to either side, and came to rest balanced in the
// air on wings that were lying in a field two hundred metres back. That is the floating.
//
// So nothing here is typed. The parts are measured off the live scene graph at the moment they
// are needed, which means the colliders match the model however the model changes, and a part
// that has sheared off is simply not found and contributes nothing.
//
// Boxes, in the aeroplane's own frame (fwd -Z, up +Y, right +X).
// THE UNION OF BOTH AIRFRAMES' NAMES. The KX-2 renamed several parts (its
// aircraftCapabilities block documents the new rig: three cumulative flex joints per wing,
// of which the INBOARD one carries everything outboard — the equivalent subtree to the
// KX-1's single 'wing flex joint'). getObjectByName simply misses names the mounted model
// does not have, so listing both sets keeps this file plane-agnostic: whichever aircraft
// is flying, its parts are found and the other's rows contribute nothing.
const PARTS = [
  'Fuselage',                              // KX-1
  'Fuselage shell with cockpit aperture',  // KX-2
  'Semi-monocoque fuselage shell',         // P-51D
  'Canopy glass',
  'Sliding teardrop bubble canopy',        // P-51D
  'Fixed framed windscreen',               // P-51D
  'Left wing flex joint',                  // KX-1
  'Right wing flex joint',
  'Left wing flex inboard',                // KX-2 + P-51D: subtree = whole flexing wing
  'Right wing flex inboard',
  'Vertical stabilizer',                   // KX-1
  'Airfoil vertical stabilizer',           // KX-2 + P-51D v1
  'Full-chord airfoil vertical stabilizer to rudder hinge', // P-51D v2
  'Rudder hinge',
  'Fabric-covered production rudder hinge', // P-51D
  'Left stabilizer',
  'Right stabilizer',
  'Left all-metal horizontal stabilizer',  // P-51D
  'Right all-metal horizontal stabilizer',
  'Tail wheel',
  'Retractable tailwheel assembly',        // P-51D
];
// 'Propeller assembly' is deliberately absent. Its bounding box is the swept DISC, 3 x 3 m,
// and a 3 m cube on the nose is not what the aeroplane hits the ground with. It also shears at
// 7 m/s, so in a crash it has essentially always gone.

const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _box = new THREE.Box3();
const _tmp = new THREE.Box3();
const _size = new THREE.Vector3();
const _ctr = new THREE.Vector3();
const _vertex = new THREE.Vector3();

// Object references survive reparenting, so adapters must be checked against the actual
// aircraft hierarchy rather than merely against whether the reference still exists.
function isAttached(obj, group) {
  for (let node = obj; node; node = node.parent) if (node === group) return true;
  return false;
}

function collisionRoots(plane){
  return Array.isArray(plane.collisionParts)?plane.collisionParts:PARTS.map(name=>plane.group.getObjectByName(name));
}

function separatePart(mesh,part){
  for(let node=mesh;node!==part;node=node.parent)if(node.userData.separateCollider)return true;
  return false;
}

// Measure each mesh in airframe space so banking cannot inflate its bounds.
function localBox(obj, inv) {
  _box.makeEmpty();
  obj.updateWorldMatrix(true, true);
  obj.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    // A nacelle has its own bounds. Including it in the parent wing would
    // extend the propeller's low edge all the way out to the wing tip.
    if(separatePart(o,obj))return;
    _m.multiplyMatrices(inv, o.matrixWorld);
    // BufferGeometry's morph bounding box encloses ALL targets at full strength. That is
    // not the wing's current shape (and can add both up and down flex to the crash box).
    // Crashes are infrequent: measure the actual deformed vertices for those meshes.
    const position = o.geometry.getAttribute('position');
    if (position && o.getVertexPosition && (o.isSkinnedMesh || o.morphTargetInfluences?.length)) {
      const tree=!o.isSkinnedMesh&&supportTrees.get(o.geometry);
      if(tree){
        const m=_m.elements;
        for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
          supportVertex(tree,o.morphTargetInfluences,m[axis]*sign,m[axis+4]*sign,m[axis+8]*sign,_vertex).applyMatrix4(_m);_box.expandByPoint(_vertex);
        }
        return;
      }
      if (o.isSkinnedMesh) o.skeleton.update();
      for (let i = 0; i < position.count; i++) {
        o.getVertexPosition(i, _vertex).applyMatrix4(_m);
        _box.expandByPoint(_vertex);
      }
      return;
    }
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    _tmp.copy(o.geometry.boundingBox);
    _tmp.applyMatrix4(_m);
    _box.union(_tmp);
  });
  return _box.isEmpty() ? null : _box;
}

// Every part still attached, as { name, half:[x,y,z], pos:[x,y,z] } in body-local metres.
export function measureParts(plane) {
  const g = plane.group;
  g.updateWorldMatrix(true, false);
  _inv.copy(g.matrixWorld).invert();
  const out = [];
  const objects=collisionRoots(plane);
  const seen = new Set();
  for (const obj of objects) {
    if (!obj || seen.has(obj) || !isAttached(obj, g)) continue;
    seen.add(obj);
    const b = localBox(obj, _inv);
    if (!b) continue;
    b.getSize(_size); b.getCenter(_ctr);
    out.push({
      name: obj.name,
      // a floor on thickness: an elevator is 0.10 m thick and a zero-depth collider is a
      // degenerate one. 0.04 half-extent is thinner than anything that matters and still solid.
      half: [Math.max(_size.x / 2, 0.04), Math.max(_size.y / 2, 0.04), Math.max(_size.z / 2, 0.04)],
      pos: [_ctr.x, _ctr.y, _ctr.z],
    });
  }
  return out;
}

// Actual mesh support vertices of the remaining parts, shared by both crash paths.
// Axis and diagonal extrema catch wing, canopy and tail contact as the wreck tumbles.
export function measureContacts(plane, samePoseSnapshot=null) {
  const group=plane.group;group.updateWorldMatrix(true,true);_inv.copy(group.matrixWorld).invert();
  const objects=collisionRoots(plane);
  const directions=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])directions.push([x,y,z]);
  const unique=new Map(),seen=new Set(),byPart=new Map();
  for(const obj of objects){if(!obj||!isAttached(obj,group))continue;
    const cached=samePoseSnapshot?.byPart?.get(obj);
    if(cached){byPart.set(obj,cached);for(const point of cached)if(point)unique.set(point.map(v=>Math.round(v*1000)).join(':'),point);continue;}
    const scores=directions.map(()=>-Infinity),points=directions.map(()=>null);
    obj.traverse(mesh=>{if(!mesh.isMesh||seen.has(mesh)||!mesh.visible||separatePart(mesh,obj))return;seen.add(mesh);
      const attr=mesh.geometry?.attributes.position;if(!attr)return;
      _m.multiplyMatrices(_inv,mesh.matrixWorld);const deform=mesh.getVertexPosition&&(mesh.isSkinnedMesh||mesh.morphTargetInfluences?.length);
      if(mesh.isSkinnedMesh)mesh.skeleton.update();
      const tree=!mesh.isSkinnedMesh&&supportTrees.get(mesh.geometry);
      if(tree){
        const m=_m.elements;
        for(let j=0;j<directions.length;j++){
          const d=directions[j];
          supportVertex(tree,mesh.morphTargetInfluences,m[0]*d[0]+m[1]*d[1]+m[2]*d[2],m[4]*d[0]+m[5]*d[1]+m[6]*d[2],m[8]*d[0]+m[9]*d[1]+m[10]*d[2],_vertex).applyMatrix4(_m);
          const score=_vertex.x*d[0]+_vertex.y*d[1]+_vertex.z*d[2];if(score>scores[j]){scores[j]=score;points[j]=[_vertex.x,_vertex.y,_vertex.z];}
        }
        return;
      }
      const indices=!deform&&supportIndices.get(mesh.geometry),count=indices?indices.length:attr.count;
      for(let i=0;i<count;i++){
        const vertexIndex=indices?indices[i]:i;
        if(deform)mesh.getVertexPosition(vertexIndex,_vertex);else _vertex.fromBufferAttribute(attr,vertexIndex);_vertex.applyMatrix4(_m);
        for(let j=0;j<directions.length;j++){const d=directions[j],score=_vertex.x*d[0]+_vertex.y*d[1]+_vertex.z*d[2];if(score>scores[j]){scores[j]=score;points[j]=[_vertex.x,_vertex.y,_vertex.z];}}
      }
    });
    byPart.set(obj,points);
    for(const point of points)if(point)unique.set(point.map(v=>Math.round(v*1000)).join(':'),point);
  }
  if(!unique.size)return null;
  const result=[...unique.values()];Object.defineProperty(result,'byPart',{value:byPart});return result;
}
