import * as THREE from 'three';

// Snapshot queries: surfaceAt reuses its result object, so never retain it.
export function crashContact(phys, contacts = phys.wreckContacts) {
  const r = new THREE.Vector3(), point = new THREE.Vector3();
  let best = null;
  for (const c of (contacts?.length ? contacts : [[0, -.9, 0]])) {
    r.fromArray(c).applyQuaternion(phys.quat);
    point.copy(phys.pos).add(r);
    const surface = phys.surfaceAt(point.x, point.z);
    const type = surface.type, height = type === 'water' ? Math.max(0,surface.h) : surface.h;
    const gap = point.y - height;
    if (!best || gap < best.gap) best = { point: point.clone().setY(height + .05), lever: r.clone(), gap, type };
  }
  const p = best.point, e = .75;
  const sample = (x,z) => { const s = phys.surfaceAt(x,z); return s.type === 'water' ? Math.max(0,s.h) : s.h; };
  best.normal = new THREE.Vector3((sample(p.x-e,p.z)-sample(p.x+e,p.z))/(2*e),1,
    (sample(p.x,p.z-e)-sample(p.x,p.z+e))/(2*e)).normalize();
  const omega = phys.angVel.clone().applyQuaternion(phys.quat);
  best.velocity = phys.vel.clone().add(new THREE.Vector3().crossVectors(omega,best.lever));
  best.normalSpeed = Math.max(0,-best.velocity.dot(best.normal));
  return best;
}
