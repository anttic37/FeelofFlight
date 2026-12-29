import * as THREE from 'three';
import { SUN_DIR } from './atmosphere.js';

// THE PLANE'S SHADOW ABOVE THE SHADOW CAMERA'S REACH.
//
// The real shadow is a shadow-map silhouette; its camera's far plane follows the shadow's
// landing point up to SHADOW_FAR_CAP (world.js), which puts the handover at ~1500 m AGL at
// noon and ~360 m at a 10 degree sun. Past that the plane had no shadow at all, and a thing
// with no shadow floats over the world instead of flying through it. This takes over there,
// cross-faded in over the 60 m above exactly the AGL where main.js stops the real one, so
// there is always one shadow and never two.
//
// IT IS THE PLANE'S SHAPE, NOT A BLOB. A soft radial disc read as a smudge; a Mustang's shadow
// from a kilometre up is still recognisably wings and a fuselage. The texture is a top-down
// silhouette, and its orientation on the ground is not guessed: the aircraft's forward and
// wing axes are PROJECTED ALONG THE SUN onto the ground, and those two ground vectors are the
// affine frame the silhouette is drawn in. Heading alignment, the foreshortening of a banked
// wing and the down-sun shear of its raised tip all fall out of that one projection for free.
// The penumbra (the sun is half a degree wide) grows with height as a gentle scale-up plus
// a fade, because a real one goes to a rumour on the ground by a few kilometres.
//
// No instance onBeforeCompile here, on purpose: the material rides the prototype atmosphere
// hook untouched, so it fogs correctly and cannot fall into the v8.93 trap. Normal blending
// with a black alpha texture, because multiply blending ignores alpha entirely.
const SPAN = 11.3;      // P-51D wingspan, m
const LENGTH = 9.8;     // nose to tail, m

function silhouetteTexture(mask = 15, jet = false,flyer=false,heavy=false,u2=false,heli=false,harrier=false,x15=false,b52=false) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  // canvas: +x = right wing, +y = tail (so the nose points UP the canvas, toward -y)
  const cx = S / 2, cy = S / 2;
  const px = S / Math.max(SPAN, LENGTH) * 0.86;   // metres -> pixels, with a margin for the blur
  ctx.translate(cx, cy);
  ctx.scale(px, px);
  ctx.fillStyle = 'rgba(0,0,0,1)';
  const poly = (pts) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill(); };
  if(b52){
    ctx.scale(.2,.2);
    for(const s of [-1,1]){
      poly([[0,-24],[s*1.82,-20],[s*1.74,11],[s*.52,23],[0,24]]);
      if(mask&(s<0?1:2)){
        poly([[0,-9],[s*28.2,12],[s*28.2,14.4],[s*17,9.5],[0,4]]);
        for(const x of [10.55,18.5])ctx.fillRect(s*x-1.6,x*.72-12.4,3.2,5.25);
      }
      if(mask&(s<0?4:8))poly([[0,12],[s*9.7,18.3],[s*9.7,21],[0,19]]);
    }
  }else if(x15){
    ctx.scale(1/1.54,1/1.54);
    for(const s of [-1,1]){
      poly([[0,-7.55],[s*.73,-4.32],[s*.89,3.5],[s*.52,7.53],[0,7.53]]);
      if(mask&(s<0?1:2))poly([[0,-1.34],[s*3.4,.4],[s*3.4,2.63],[0,2.66]]);
      if(mask&(s<0?4:8))poly([[0,3.82],[s*2.6,5.63],[s*2.6,6.91],[0,6.6]]);
    }
  }else if(harrier){
    ctx.scale(1/1.29,1/1.29);
    for(const s of [-1,1]){
      poly([[0,-7.2],[s*.64,-5],[s*1.29,-3],[s*1.1,1.4],[s*.2,6.9],[0,6.9]]);
      if(mask&(s<0?1:2))poly([[0,-2],[s*4.62,.92],[s*4.62,2],[0,1.52]]);
      if(mask&(s<0?4:8))poly([[0,3.8],[s*2.15,5.45],[s*2.15,6.18],[0,5.92]]);
    }
  }else if(heli){
    ctx.beginPath();ctx.ellipse(0,-.32,.56,1.42,0,0,Math.PI*2);ctx.fill();
    poly([[-.22,0],[.22,0],[.078,4.2],[-.078,4.2]]);
    ctx.globalAlpha=.16;ctx.beginPath();ctx.arc(0,0,3.54,0,Math.PI*2);ctx.fill();
  }else{
  // fuselage: a long lozenge, nose at -4.9, tail at +4.9, widest at the wing root
  ctx.beginPath();
  ctx.ellipse(0, u2?0:flyer ? 0 : .3, u2?.32:flyer ? .48 : .62, u2?3.4:flyer?1.12:4.9, 0, 0, Math.PI * 2);
  ctx.fill();
  // wing: laminar-flow planform, straight-ish leading edge, tapered, slight sweep
  for (const side of [-1,1]) {
    if(u2){
      if(mask & (side<0?1:2)){
        poly([[0,-.8],[side*5.65,.07],[side*5.65,.69],[0,.76]]);
        ctx.fillRect(side*2.43-.155,-1.13,.31,2.1);
      }
      if(mask & (side<0?4:8))poly([[0,2.21],[side*1.35,2.54],[side*1.35,3.04],[0,3.05]]);
      continue;
    }
    if(flyer){
      if(mask & (side<0?1:2))ctx.fillRect(0,-.91,side*(side<0?5.59:5.68),1.82);
      ctx.fillRect(side*.63-.055,-2.81,.11,3.83);
      if(mask & (side<0?4:8))ctx.fillRect(0,-3.08,side*1.7,.56);
      poly([[side*.69,.8],[side*.21,2.2],[side*.11,2.2],[side*.58,.8]]);
      ctx.fillRect(side*.165-.05,2.18,.1,.61);
      continue;
    }
    if(heavy){
      if(mask & (side<0?1:2)){
        poly([[0,-1.56],[side*5.5,-.35],[side*5.55,.29],[0,.6]]);
        for(const x of [1.32,2.59])ctx.fillRect(side*x-.29,-1.97+x*.28,.58,1.56);
      }
      continue;
    }
    if(jet){
      ctx.fillRect(side*1.24-.67,.62,1.34,2.52);
      if(mask & (side < 0 ? 1 : 2))poly([[0,-1.06],[side*5.65,-.42],[side*5.65,1.43],[0,1.5]]);
      continue;
    }
    if (mask & (side < 0 ? 1 : 2))
      poly([[0,-.75],[side*.7,-.75],[side*5.65,.35],[side*5.65,1.05],[side*.7,1.75],[0,1.75]]);
  }
  // horizontal stabiliser
  for (const side of [-1,1]) {
    if (!u2 && !flyer && mask & (side < 0 ? 4 : 8))
      poly([[0,3.4],[side*.4,3.4],[side*2.15,3.85],[side*2.15,4.25],[side*.4,4.7],[0,4.7]]);
  }
  }
  // soften the edge: a real shadow from altitude has a penumbra long before this texture
  // is magnified, and a crisp cut-out reads as a sticker
  const soft = document.createElement('canvas');
  soft.width = soft.height = S;
  const sctx = soft.getContext('2d');
  sctx.filter = 'blur(3px)';
  sctx.drawImage(cv, 0, 0);
  const tex = new THREE.CanvasTexture(soft);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

// WHERE THE SHADOW ACTUALLY LANDS: march down the sun ray against the height field until it
// goes under the ground. A flat-ground solve ("AGL / sunY down-sun, then correct for the
// height there") is wrong exactly when it matters — at a low sun the ray grazes for a
// kilometre or more and the first ridge in the way catches the shadow long before the flat
// point, which can be 1.5 km past it. Steps grow with distance (a shadow 2 km away does not
// need 8 m precision), so a worst-case 6 km ray is ~90 heightAt calls; typical is ~20.
// Returns the distance along the ray; `out` gets the hit point. Falls back to the flat solve
// if the ray leaves the island without touching down (open sea, or a sun on the horizon).
// Shared with world.js, which sizes the shadow camera's far plane off the same answer.
export function groundHitAlongSun(pos, heightAt, out) {
  const sy = Math.max(SUN_DIR.y, 0.03);
  let d = 6, last = 0;
  while (d < 6000) {
    const x = pos.x - SUN_DIR.x * d, y = pos.y - sy * d, z = pos.z - SUN_DIR.z * d;
    const g = Math.max(0, heightAt(x, z));
    if (y <= g) {
      // one bisection step back into the last free span, for a cleaner landing height
      const dm = (last + d) * 0.5;
      const xm = pos.x - SUN_DIR.x * dm, zm = pos.z - SUN_DIR.z * dm, ym = pos.y - sy * dm;
      const gm = Math.max(0, heightAt(xm, zm));
      if (ym <= gm) { out.set(xm, gm, zm); return dm; }
      out.set(x, g, z); return d;
    }
    last = d;
    d += Math.max(8, d * 0.06);
  }
  const t = Math.max(0, pos.y - Math.max(0, heightAt(pos.x, pos.z))) / sy;
  const fx = pos.x - SUN_DIR.x * t, fz = pos.z - SUN_DIR.z * t;
  out.set(fx, Math.max(0, heightAt(fx, fz)), fz);
  return t;
}

export function createPlaneBlob(scene, heightAt, jet=false,flyer=false,heavy=false,u2=false,heli=false,harrier=false,x15=false,b52=false) {
  const size=b52?5:x15?1.54:harrier?1.29:u2?2.83:heavy ? 2.8 : jet ? 1.56 : flyer?1.09:1;
  const mat = new THREE.MeshBasicMaterial({
    map: silhouetteTexture(15,jet,flyer,heavy,u2,heli,harrier,x15,b52), color: 0x000000, transparent: true, opacity: 0, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  });
  // unit quad in XZ: local +x = canvas right, local +z = canvas DOWN (tail); nose is -z
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const _x = new THREE.Vector3(), _z = new THREE.Vector3(), _y = new THREE.Vector3(), _o = new THREE.Vector3();

  // the ground shadow of a 3D vector: slide it along the sun until it lies flat
  const shadowOf = (v, out) => out.set(v.x - SUN_DIR.x * (v.y / SUN_DIR.y), 0, v.z - SUN_DIR.z * (v.y / SUN_DIR.y));

  const _hit = new THREE.Vector3();

  // pos: aircraft position; fadeStartAGL: where main.js stops the real shadow; quat: the
  // aircraft's orientation (phys.quat), which is what gives the silhouette its heading and bank.
  const silhouettes = new Map([[15,mat.map]]);
  function update(pos, fadeStartAGL, quat, surfaces) {
    const groundUnder = Math.max(0, heightAt(pos.x, pos.z));
    const agl = pos.y - groundUnder;
    const sunUp = Math.max(0, SUN_DIR.y);
    let k = THREE.MathUtils.smoothstep(agl, fadeStartAGL, fadeStartAGL + 60)
      * (1 - THREE.MathUtils.smoothstep(agl, 1800, 3600))
      * THREE.MathUtils.smoothstep(sunUp, 0.02, 0.12);
    if (k <= 0.002) { mesh.visible = false; return; }
    const mask = surfaces ? surfaces.wingPort | surfaces.wingStarboard<<1 |
      (flyer?surfaces.elevatorPort:surfaces.stabilizerPort)<<2 |
      (flyer?surfaces.elevatorStarboard:surfaces.stabilizerStarboard)<<3 : 15;
    if (!silhouettes.has(mask)) silhouettes.set(mask, silhouetteTexture(mask,jet,flyer,heavy,u2,heli,harrier,x15,b52));
    mat.map = silhouettes.get(mask);
    mesh.visible = true;
    mat.opacity = 0.6 * k;

    // where it lands: the first ground the sun ray meets (see groundHitAlongSun)
    groundHitAlongSun(pos, heightAt, _hit);
    const gx = _hit.x, gy = _hit.y, gz = _hit.z;

    // the silhouette's frame on the ground: the shadows of the wing axis and the fuselage
    // axis. Penumbra grows with height: a little larger, and the fade above does the rest.
    const grow = 1 + agl * 0.00045;
    _right.set(1, 0, 0).applyQuaternion(quat);
    _fwd.set(0, 0, -1).applyQuaternion(quat);
    shadowOf(_right, _x).multiplyScalar(SPAN * grow * size);
    shadowOf(_fwd, _z).multiplyScalar(-LENGTH * grow * size);   // local +z is the tail, forward is -z
    // guard the degenerate case of a vertical wing at a horizon sun: never let an axis vanish
    if (_x.lengthSq() < 1) _x.set(SPAN * 0.3, 0, 0);
    if (_z.lengthSq() < 1) _z.set(0, 0, LENGTH * 0.3);
    _y.copy(_up);
    _o.set(gx, gy + 0.35, gz);
    mesh.matrix.makeBasis(_x, _y, _z).setPosition(_o);
    mesh.matrixWorld.copy(mesh.matrix);
  }

  return { update, mesh, groundHit: (p, out) => groundHitAlongSun(p, heightAt, out) };
}
