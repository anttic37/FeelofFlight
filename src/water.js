import * as THREE from 'three';
import { getTerrainSeed } from './heightcore.js';
import { createWaterMaterial } from './water-material.js';
import { WATER_SIZE as SIZE, WATER_SEG as SEG, FAR, SEA_LEVEL, FINE_RES, MAX_TERRAIN_CELL, sampleDepth } from './coastcore.js';

// The near sheet and stitched far frame share one material and never overlap.
// Signed depth and conservative wave guards retain terrain ownership at the coast.
export function createWater(scene, heightAt) {
  const { material: mat, uniforms: shared } = createWaterMaterial();
  const uTime = shared.uTime;
  // ── detailed sheet ──────────────────────────────────────────────────────
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);            // baked flat so shader `position` == world xz
  const pos = geo.attributes.position;
  const depth = new Float32Array(pos.count);
  // Cheap signed colour fallback until the asynchronous nodal field arrives.
  // This deliberately cannot enable vertex displacement near an unknown coast.
  const N = SEG + 1;              // verts per row (row-major, matches PlaneGeometry layout)
  const L = 4;                    // lattice stride (SEG % L === 0)
  const LN = SEG / L + 1;         // lattice nodes per row
  const lat = new Float32Array(LN * LN);
  for (let jz = 0; jz < LN; jz++) {
    for (let jx = 0; jx < LN; jx++) {
      const idx = (jz * L) * N + (jx * L);
      lat[jz * LN + jx] = -heightAt(pos.getX(idx), pos.getZ(idx));  // signed depth, metres
    }
  }
  for (let iz = 0; iz < N; iz++) {
    const gz = iz / L, jz = Math.min(LN - 2, gz | 0), fz = gz - jz;
    for (let ix = 0; ix < N; ix++) {
      const gx = ix / L, jx = Math.min(LN - 2, gx | 0), fx = gx - jx;
      const a = lat[jz * LN + jx],       b = lat[jz * LN + jx + 1];
      const c = lat[(jz + 1) * LN + jx], e = lat[(jz + 1) * LN + jx + 1];
      const top = a + (b - a) * fx, bot = c + (e - c) * fx;
      depth[iz * N + ix] = top + (bot - top) * fz;
    }
  }
  geo.setAttribute('shoreDepth', new THREE.BufferAttribute(depth, 1));
  // Safe before the field is ready, including worker failure. Surface-normal
  // animation continues, but a coarse fallback never authorizes vertex waves.
  geo.setAttribute('waveAmp', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  geo.computeBoundingBox();
  geo.boundingBox.min.y = -1; geo.boundingBox.max.y = 1;
  geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());

  const water = new THREE.Mesh(geo, mat);
  water.name = 'coast foundation near water';
  water.position.y = SEA_LEVEL;
  water.receiveShadow = true;
  scene.add(water);

  // ── far ocean ───────────────────────────────────────────────────────────
  // A single square annulus with an inner boundary identical to the near sheet.
  // Colour, normals and haze are per fragment; far geometry stays at sea level.
  const farGeo = new THREE.BufferGeometry(), farPositions = [], farIndices = [];
  const inner = SIZE / 2, outer = FAR / 2;
  const ringIndex = k => k < SEG ? k : k < SEG * 2 ? (k - SEG) * N + SEG
    : k < SEG * 3 ? SEG * N + (SEG * 3 - k) : (SEG * 4 - k) * N;
  function farTriangle(a, b, c) {
    const p = farPositions, ay = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3])
      - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]);
    farIndices.push(a, ay > 0 ? b : c, ay > 0 ? c : b);
  }
  // Reuse every near-border position, not merely its four corners. Matching
  // segments avoid rasterization cracks at a long edge with many T-junctions.
  for (let k = 0; k < SEG * 4; k++) {
    const a = ringIndex(k), b = ringIndex((k + 1) % (SEG * 4)), i = farPositions.length / 3;
    const ax = pos.getX(a), az = pos.getZ(a), bx = pos.getX(b), bz = pos.getZ(b), scale = outer / inner;
    farPositions.push(ax, 0, az, bx, 0, bz, ax * scale, 0, az * scale, bx * scale, 0, bz * scale);
    farTriangle(i, i + 2, i + 1); farTriangle(i + 1, i + 2, i + 3);
  }
  farGeo.setAttribute('position', new THREE.Float32BufferAttribute(farPositions, 3));
  farGeo.setIndex(farIndices); farGeo.computeVertexNormals();
  const fc = farGeo.attributes.position.count;
  const farDepth = new Float32Array(fc);
  for (let i = 0; i < fc; i++) farDepth[i] = -heightAt(farPositions[i * 3], farPositions[i * 3 + 2]);
  farGeo.setAttribute('shoreDepth', new THREE.BufferAttribute(farDepth, 1));
  farGeo.setAttribute('waveAmp', new THREE.BufferAttribute(new Float32Array(fc), 1));
  const far = new THREE.Mesh(farGeo, mat);
  far.name = 'coast foundation far water frame';
  far.position.y = SEA_LEVEL;
  far.renderOrder = -1;
  scene.add(far);

  // ── shore field ─────────────────────────────────────────────────────────
  let field = null, shoreWorker = null, disposed = false, waveReadyAt = 0;
  const status = { mode: 'foundation', stage: 'starting', ready: false, progress: 0,
    seaLevel: SEA_LEVEL, size: SIZE, res: 0, cell: null, guard: null, workerFailed: false };
  function acceptField(data, full) {
    const old = shared.uShoreTex.value;
    const tex = new THREE.DataTexture(data.data, data.res, data.res, THREE.RedFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false; tex.needsUpdate = true;
    shared.uShoreTex.value = tex; shared.uShoreRes.value = data.res;
    shared.uShoreSize.value = data.size; shared.uShoreOn.value = 1;
    field = { data: data.data, res: data.res, size: data.size };
    old?.dispose();
    status.res = data.res; status.cell = data.size / (data.res - 1);
    if (full) {
      waveReadyAt = performance.now();
      const exposure = new THREE.DataTexture(data.exposure, data.exposureRes, data.exposureRes, THREE.RedFormat);
      exposure.minFilter = exposure.magFilter = THREE.LinearFilter;
      exposure.generateMipmaps = false; exposure.needsUpdate = true;
      shared.uExposureTex.value?.dispose(); shared.uExposureTex.value = exposure;
      shared.uExposureOn.value = 1;
      status.exposureBytes = data.exposure.byteLength;
      geo.attributes.shoreDepth.array.set(data.depths); geo.attributes.shoreDepth.needsUpdate = true;
      geo.attributes.waveAmp.array.set(data.waveAmp); geo.attributes.waveAmp.needsUpdate = true;
      status.ready = true; status.progress = 1; status.stage = 'ready'; status.guard = data.guard;
    }
  }
  function fieldFailed(error) {
    status.workerFailed = true; status.stage = 'safe-flat-fallback';
    shoreWorker?.terminate(); shoreWorker = null;
    console.warn('[coast] depth worker unavailable; contact geometry remains flat', String(error));
  }
  if (new URLSearchParams(location.search).get('shorefield') !== '0') {
    try {
      shoreWorker = new Worker(new URL('./coast-foundation-worker.js', import.meta.url), { type: 'module' });
      shoreWorker.onerror = shoreWorker.onmessageerror = e => fieldFailed(e.message || e.type);
      shoreWorker.onmessage = ({ data }) => {
        if (disposed) return;
        if (data.type === 'progress') { status.stage = data.stage; status.progress = data.progress; return; }
        if (data.type === 'error') { fieldFailed(data.error || data.message); return; }
        if (data.type === 'coast-coarse') { acceptField(data, false); return; }
        if (data.type !== 'coast-ready') return;
        acceptField(data, true);
        shoreWorker?.terminate(); shoreWorker = null;
        console.log(`[coast] signed ${data.res} x ${data.res} nodal field, ${status.cell} m cells; single-owner ocean`);
      };
      shoreWorker.postMessage({ type: 'seed', seed: getTerrainSeed() });
      shoreWorker.postMessage({ size: SIZE, res: FINE_RES, segments: SEG, terrainCell: MAX_TERRAIN_CELL, coarseFirst: true });
    } catch (error) { fieldFailed(error); }
  } else status.stage = 'safe-flat-disabled';

  // Continue the sea beyond the island on long downrange flights.
  // Four coplanar quads share the original edge without covering the coast.
  let extension;
  function update(time,focus) {
    if(focus){
      const reach=Math.max(Math.abs(focus.x),Math.abs(focus.z));
      // Near the ground fog hides the outer ring across the whole island.
      const needed=reach>outer-20000&&focus.y<12500;
      if(needed&&!extension){
        const verts=[],indices=[],side=1000000;
        for(let i=0;i<4;i++){
          const n=verts.length/3;
          for(const [x,z] of [[-outer,outer],[outer,outer],[side,side],[-side,side]]){
            verts.push([x,z,-x,-z][i],0,[z,-x,-z,x][i]);
          }
          indices.push(n,n+2,n+1,n,n+3,n+2);
        }
        const g=new THREE.BufferGeometry();
        g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
        g.setAttribute('shoreDepth',new THREE.Float32BufferAttribute(new Float32Array(16).fill(20),1));
        g.setAttribute('waveAmp',new THREE.Float32BufferAttribute(new Float32Array(16),1));
        g.setIndex(indices);g.computeVertexNormals();
        extension=new THREE.Mesh(g,mat);extension.renderOrder=-2;scene.add(extension);
      }
      if(extension)extension.visible=needed;
    }
    // Keep noise advection continuous through long sessions.
    uTime.value = time;
    const t = status.ready ? Math.min(1, Math.max(0, (performance.now() - waveReadyAt) / 1200)) : 0;
    shared.uWaveMix.value = t * t * (3 - 2 * t);
  }

  function sampleSurface(x, z, time = uTime.value) {
    const t = time, inside = Math.abs(x) <= SIZE / 2 && Math.abs(z) <= SIZE / 2;
    const at = i => {
      const xx = pos.getX(i), zz = pos.getZ(i), a = geo.attributes.waveAmp.getX(i);
      return a * shared.uWaveMix.value * (Math.sin(xx * .042 + t * .9) * .34 + Math.sin((xx * .7 + zz * .8) * .038 - t * 1.25) * .26
        + Math.sin(zz * .031 + t * .65) * .18);
    };
    let y = SEA_LEVEL, attenuation = 0;
    if (inside) {
      const gx = (x / SIZE + .5) * SEG, gz = (z / SIZE + .5) * SEG;
      const ix = Math.max(0, Math.min(SEG - 1, Math.floor(gx))), iz = Math.max(0, Math.min(SEG - 1, Math.floor(gz)));
      const u = gx - ix, v = gz - iz, a = iz * N + ix, b = a + 1, c = a + N, d = c + 1;
      const mix = get => u + v <= 1 ? get(a) + (get(b) - get(a)) * u + (get(c) - get(a)) * v
        : get(d) + (get(c) - get(d)) * (1 - u) + (get(b) - get(d)) * (1 - v);
      y += mix(at); attenuation = mix(i => geo.attributes.waveAmp.getX(i));
    }
    return { y, signedDepth: field ? sampleDepth(field.data, field.res, field.size, x, z) + y : null,
      attenuation, owner: inside ? 'near' : Math.abs(x) <= FAR / 2 && Math.abs(z) <= FAR / 2 ? 'far' : 'outside' };
  }
  const stats = () => ({ ...status, waveMix: shared.uWaveMix.value, fieldBytes: field?.data.byteLength || 0,
    nearTriangles: geo.index.count / 3, farTriangles: farGeo.index.count / 3 });
  function dispose() {
    disposed = true; shoreWorker?.terminate(); shared.uShoreTex.value?.dispose(); shared.uExposureTex.value?.dispose();
    if(extension){scene.remove(extension);extension.geometry.dispose();}
    scene.remove(water); scene.remove(far); geo.dispose(); farGeo.dispose(); mat.dispose();
  }
  window.__water = { material: mat, uniforms: shared, sheet: water, far, stats, sampleSurface };
  return { update, material: mat, uniforms: shared, stats, sampleSurface, dispose };
}
