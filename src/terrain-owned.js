import * as THREE from 'three';
import { getTerrainSeed } from './heightcore.js';
import { injectGroundFX } from './groundfx.js';
import { attachTerrainShadow } from './cloudshadow.js';
import { bakeOwnedTile } from './terrain-bake.js';
import { createTerrainHierarchy, tileFromKey, buildStitchIndices, GRID_RES, ROOT_TILES } from './terrain-quadtree.js';

// Resident data is a cache; visible leaves are an exact, non-overlapping
// partition. There is no second island underneath, and no outward edge apron.
export function createOwnedTerrain(scene, renderer) {
  const params = new URLSearchParams(location.search);
  const maxLeaves = Math.floor(Math.max(28, Math.min(148, Number(params.get('terrainBudget')) || 88)));
  const hierarchy = createTerrainHierarchy({ maxLeaves });
  const cache = new Map(), ready = new Set(), pending = new Map(), jobs = new Map(), finished = [];
  const indices = new Map(), workers = [], busy = [];
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  injectGroundFX(material, { coast: true }); // Sole terrain owner, including coast paint.
  let nextID = 0, built = 0, evicted = 0, failed = 0, frame = 0, lastNow = performance.now();
  let leaves = [], state = null, disposed = false, splitCount = 0, mergeCount = 0;
  let lastFocus = null, settledSelection = null, skippedStableUpdates = 0;
  const morphs = new Map(), mergeRequests = new Map();
  const MORPH_SECONDS = 0.32;

  // Warm each uploaded geometry before admitting it to the ready set. Four
  // children becoming visible together must not mean four surprise uploads.
  const warmScene = new THREE.Scene(), warmCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
  warmCamera.position.z = 2;
  const warmMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const warmTarget = renderer ? new THREE.WebGLRenderTarget(1, 1) : null;
  function warm(geometry) {
    if (!renderer) return;
    const mesh = new THREE.Mesh(geometry, warmMaterial); mesh.frustumCulled = false;
    warmScene.add(mesh);
    const previous = renderer.getRenderTarget();
    try { renderer.setRenderTarget(warmTarget); renderer.render(warmScene, warmCamera); }
    finally { renderer.setRenderTarget(previous); warmScene.remove(mesh); }
  }
  function indexFor(mask) {
    if (!indices.has(mask)) indices.set(mask, buildStitchIndices(GRID_RES, mask));
    return indices.get(mask);
  }
  function setStitchMask(geometry, mask) {
    const pattern = indexFor(mask), attribute = geometry.index;
    attribute.array.set(pattern);
    attribute.array.fill(0, pattern.length);
    attribute.count = pattern.length;
    attribute.needsUpdate = true;
    geometry.setDrawRange(0, pattern.length);
  }
  function install(tile, data) {
    if (cache.has(tile.key)) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    g.setAttribute('coastShade', new THREE.BufferAttribute(data.coastShade, 1));
    g.setAttribute('landMasks', new THREE.BufferAttribute(data.masks, 4, true));
    // GPU index buffers belong to their geometry. Sharing BufferAttributes
    // would let eviction dispose a buffer still bound by another tile's VAO.
    // Keep one allocation per tile, updating its prefix for each stitch mask.
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(indexFor(0)), 1).setUsage(THREE.DynamicDrawUsage));
    const fineHeights = new Float32Array(data.parentHeights.length);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < fineHeights.length; i++) {
      const h = data.positions[i * 3 + 1]; fineHeights[i] = h;
      lo = Math.min(lo, h, data.parentHeights[i]); hi = Math.max(hi, h, data.parentHeights[i]);
    }
    g.boundingBox = new THREE.Box3(new THREE.Vector3(tile.x0, lo - 44, tile.z0),
      new THREE.Vector3(tile.x0 + tile.size, hi + 12, tile.z0 + tile.size));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, material); mesh.name = `terrain leaf ${tile.key}`;
    mesh.receiveShadow = true; mesh.visible = false; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    warm(g);
    scene.add(mesh);
    cache.set(tile.key, { tile, mesh, fineHeights, parentHeights: data.parentHeights, alpha: 1,
      weights: [1,1,1,1], lastAlpha: 1, mask: -1, lastUsed: frame });
    ready.add(tile.key); pending.delete(tile.key); built++;
  }
  const roots = ROOT_TILES;
  for (const tile of roots) install(tile, bakeOwnedTile(tile, GRID_RES));

  function workerFailed(i, error) {
    failed++; workers[i]?.terminate(); workers[i] = null; busy[i] = false;
    for (const [id, job] of jobs) if (job.worker === i) {
      jobs.delete(id); pending.set(job.tile.key, job.tile);
    }
    console.warn('[terrain] bake worker unavailable; resident parents remain visible', String(error));
  }
  const workerCount = Math.max(1, Math.min(4, Number(params.get('workers')) || Math.max(1, (navigator.hardwareConcurrency || 4) - 2)));
  for (let i = 0; i < workerCount; i++) {
    try {
      const w = new Worker(new URL('./terrain-owned-worker.js', import.meta.url), { type: 'module' });
      workers.push(w); busy.push(false);
      w.onmessage = ({ data }) => {
        const job = jobs.get(data.id); if (!job) return;
        jobs.delete(data.id); busy[i] = false;
        if (data.error) { pending.set(job.tile.key, job.tile); workerFailed(i, data.error); return; }
        finished.push({ tile: job.tile, data });
      };
      w.onerror = w.onmessageerror = e => workerFailed(i, e.message || e.type);
      w.postMessage({ type: 'seed', seed: getTerrainSeed() });
    } catch (error) { workers[i] = null; busy[i] = false; failed++; }
  }

  // Preserve the existing self-shadow field. Its paint output isn't another
  // geometry layer: all leaf colours still come from the original terrain bake.
  let shadowWorker = null, shadowTexture = null;
  try {
    shadowWorker = new Worker(new URL('./colormapworker.js', import.meta.url), { type: 'module' });
    shadowWorker.onmessage = ({ data }) => {
      if (data.heights && !disposed) {
        const half = new Uint16Array(data.heights.length);
        for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data.heights[i]);
        const tex = new THREE.DataTexture(half, data.res, data.res, THREE.RedFormat, THREE.HalfFloatType);
        tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
        shadowTexture = tex;
        attachTerrainShadow(tex, data.size);
      }
      shadowWorker?.terminate(); shadowWorker = null;
    };
    shadowWorker.onerror = () => { shadowWorker?.terminate(); shadowWorker = null; };
    shadowWorker.postMessage({ type: 'seed', seed: getTerrainSeed() });
    shadowWorker.postMessage({ size: 15600, res: 1024 });
  } catch { /* terrain coverage is independent of the optional shadow bake */ }

  function neighbors(list) {
    const result = new Map(list.map(t => [t.key, [[], [], [], []]])); // N,E,S,W
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const overlapX = Math.min(a.x0 + a.size, b.x0 + b.size) > Math.max(a.x0, b.x0);
      const overlapZ = Math.min(a.z0 + a.size, b.z0 + b.size) > Math.max(a.z0, b.z0);
      let ae = -1, be = -1;
      if (overlapX && a.z0 === b.z0 + b.size) { ae = 0; be = 2; }
      if (overlapX && a.z0 + a.size === b.z0) { ae = 2; be = 0; }
      if (overlapZ && a.x0 + a.size === b.x0) { ae = 1; be = 3; }
      if (overlapZ && a.x0 === b.x0 + b.size) { ae = 3; be = 1; }
      if (ae >= 0) { result.get(a.key)[ae].push(b); result.get(b.key)[be].push(a); }
    }
    return result;
  }
  let adjacencyKey = '', adjacency = null, adjacencyBuilds = 0;
  function updateMeshes() {
    // Neighbours depend on the visible partition, not morph weights or camera
    // motion. Reuse them until a split/merge changes the leaf keys.
    const topology = leaves.map(t => t.key).join('|');
    if (topology !== adjacencyKey || !adjacency) {
      adjacency = neighbors(leaves); adjacencyKey = topology; adjacencyBuilds++;
    }
    for (const tile of leaves) {
      const r = cache.get(tile.key), around = adjacency.get(tile.key);
      let mask=0, changed=false;
      const edges=r.weights;
      for(let edge=0;edge<4;edge++){
        let weight=r.alpha;
        for(const n of around[edge]){
          if(n.depth<tile.depth)mask|=1<<edge;
          if(n.depth===tile.depth)weight=Math.min(weight,cache.get(n.key).alpha);
        }
        if(edges[edge]!==weight){edges[edge]=weight;changed=true;}
      }
      if(mask!==r.mask){setStitchMask(r.mesh.geometry,mask);r.mask=mask;}
      if(changed||r.alpha!==r.lastAlpha){
        const p=r.mesh.geometry.attributes.position.array,n=GRID_RES+1;
        const parent=r.parentHeights,fine=r.fineHeights;
        // A neighbour's morph only affects the seam. Leave the other
        // 9,025 heights alone unless this tile itself is morphing.
        if(r.alpha!==r.lastAlpha){
          for(let i=0;i<fine.length;i++)p[3*i+1]=parent[i]+(fine[i]-parent[i])*r.alpha;
          r.lastAlpha=r.alpha;
        }
        for(let i=0;i<n;i++){
          const side=i===0?edges[3]:i===GRID_RES?edges[1]:1;
          const south=n*GRID_RES+i;
          p[3*i+1]=parent[i]+(fine[i]-parent[i])*Math.min(side,edges[0]);
          p[3*south+1]=parent[south]+(fine[south]-parent[south])*Math.min(side,edges[2]);
          if(i===0||i===GRID_RES)continue;
          const west=n*i,east=west+GRID_RES;
          p[3*west+1]=parent[west]+(fine[west]-parent[west])*edges[3];
          p[3*east+1]=parent[east]+(fine[east]-parent[east])*edges[1];
        }
        r.mesh.geometry.attributes.position.needsUpdate=true;
      }
      r.mesh.visible = true; r.lastUsed = frame;
    }
  }
  function update(focus) {
    if (disposed) return;
    frame++;
    const now = performance.now(), dt = Math.min(.05, Math.max(0, (now - lastNow) / 1000)); lastNow = now;
    // Selection already quantizes to 120m. When all jobs and morphs are done,
    // repeating the same selection cannot alter geometry or the visible partition.
    const selection = Math.round(focus.x/120)+':'+Math.round(focus.z/120);
    const transitionReady = state && (state.pendingSplits.some(t=>t.ready&&t.balanced&&t.withinBudget)
      || state.pendingMerges.some(t=>t.ready&&t.balanced));
    if (state && !transitionReady && selection===settledSelection && !morphs.size && !mergeRequests.size && !finished.length && !jobs.size && !pending.size) {
      lastFocus={x:focus.x,y:focus.y,z:focus.z};skippedStableUpdates++;return;
    }
    settledSelection=selection;
    for (const [key, motion] of morphs) {
      const r = cache.get(key); motion.t = Math.min(1, motion.t + dt / MORPH_SECONDS);
      const a = motion.t * motion.t * (3 - 2 * motion.t);
      r.alpha = motion.from + (motion.to - motion.from) * a;
      if (motion.t === 1) morphs.delete(key);
    }
    if (finished.length) { const { tile, data } = finished.shift(); install(tile, data); }
    let splitDepth = -1;
    const mergeDepth = () => mergeRequests.size ? mergeRequests.values().next().value.parent.depth : -1;
    state = hierarchy.update(focus, ready, { allowChanges: morphs.size === 0,
      canMerge: transition => {
        const key = transition.parent.key;
        if (mergeRequests.has(key)) return true;
        if (mergeDepth() >= 0 && mergeDepth() !== transition.parent.depth) return false;
        mergeRequests.set(key, transition);
        for (const child of transition.children) morphs.set(child.key, { t: 0, from: cache.get(child.key).alpha, to: 0 });
        return false;
      },
      canSplit: transition => {
        if (mergeRequests.size) return false;
        if (splitDepth < 0) splitDepth = transition.parent.depth;
        return splitDepth === transition.parent.depth;
      } });
    const previous = new Set(leaves.map(t => t.key));
    leaves = state.visibleLeaves;
    const visible = new Set(leaves.map(t => t.key));
    for (const key of previous) if (!visible.has(key)) cache.get(key).mesh.visible = false;
    for (const transition of state.splits || []) {
      splitCount++;
      for (const child of transition.children) { cache.get(child.key).alpha = 0; morphs.set(child.key, { t: 0, from: 0, to: 1 }); }
    }
    for (const transition of state.merges || []) {
      mergeCount++; mergeRequests.delete(transition.parent.key); cache.get(transition.parent.key).alpha = 1;
    }
    // A turn or teleport can make a requested merge obsolete while its reverse
    // morph is running. Restore those children smoothly; never leave a stale
    // request holding the refinement gate closed indefinitely.
    const stillMerging = new Set(state.pendingMerges.filter(t => t.balanced).map(t => t.parent.key));
    for (const [key, transition] of mergeRequests) if (!stillMerging.has(key)) {
      mergeRequests.delete(key);
      for (const child of transition.children) if (visible.has(child.key)) {
        const r = cache.get(child.key);
        morphs.set(child.key, { t: 0, from: r.alpha, to: 1 });
      }
    }
    updateMeshes();
    const wanted = new Set(state.wantedKeys);
    const requested = new Set([...jobs.values()].map(j => j.tile.key));
    for (const item of finished) requested.add(item.tile.key);
    for (const key of wanted) if (!ready.has(key) && !requested.has(key)) pending.set(key, tileFromKey(key));
    for (const key of pending.keys()) if (!wanted.has(key)) pending.delete(key);
    const distance = t => Math.hypot(t.x0 + t.size / 2 - focus.x, t.z0 + t.size / 2 - focus.z);
    const queue = [...pending.values()].sort((a, b) => a.depth - b.depth || distance(a) - distance(b));
    for (let i = 0; i < workers.length && queue.length; i++) if (workers[i] && !busy[i]) {
      const tile = queue.shift(); pending.delete(tile.key); busy[i] = true;
      const id = ++nextID; jobs.set(id, { tile, worker: i }); workers[i].postMessage({ id, tile, res: GRID_RES });
    }
    // All-worker failure leaves valid parents on screen. A bounded synchronous
    // fallback resumes detail construction without deleting visible coverage.
    if (!workers.some(Boolean) && queue.length && frame % 6 === 0) {
      const tile = queue.shift(); install(tile, bakeOwnedTile(tile, GRID_RES));
    }
    const protectedKeys = new Set([...wanted, ...visible, ...mergeRequests.keys()]);
    const limit = Math.max(72, maxLeaves * 2);
    if (cache.size > limit) {
      const removable = [...cache.values()].filter(r => !protectedKeys.has(r.tile.key) && !morphs.has(r.tile.key))
        .sort((a, b) => a.lastUsed - b.lastUsed);
      for (const r of removable) {
        if (cache.size <= limit) break;
        scene.remove(r.mesh); r.mesh.geometry.dispose(); cache.delete(r.tile.key); ready.delete(r.tile.key); evicted++;
      }
    }
    lastFocus = { x: focus.x, y: focus.y, z: focus.z };
  }
  function stats() {
    const nearby = lastFocus ? leaves.filter(t => t.x0 < lastFocus.x + 240 && t.x0 + t.size > lastFocus.x - 240 &&
      t.z0 < lastFocus.z + 240 && t.z0 + t.size > lastFocus.z - 240) : [];
    const nearReady = !!state?.coverageReady && nearby.length > 0 && morphs.size === 0 &&
      nearby.every(t => t.depth === 5 && cache.get(t.key).alpha === 1);
    return { mode: 'reliable', skippedStableUpdates, adjacencyBuilds, tiles: leaves.length, resident: cache.size, queued: pending.size,
      inFlight: jobs.size, readyQueue: finished.length, morphing: morphs.size, splits: splitCount, merges: mergeCount,
      tris: leaves.reduce((n, t) => n + cache.get(t.key).mesh.geometry.index.count / 3, 0),
      shellTris: 0, built, evicted, workers: workers.filter(Boolean).length, workerFailures: failed,
      coverageReady: !!state?.coverageReady, nearReady, maxLeaves, focus: lastFocus };
  }
  function dispose() {
    disposed = true; workers.forEach(w => w?.terminate()); shadowWorker?.terminate();
    for (const r of cache.values()) { scene.remove(r.mesh); r.mesh.geometry.dispose(); }
    cache.clear(); material.dispose(); warmMaterial.dispose(); warmTarget?.dispose(); shadowTexture?.dispose();
  }
  return { update, stats, ownsCoast: true, dispose, debugKeys: () => leaves.map(t => t.key),
    debugLeaves: () => leaves.map(t => ({ ...t, res: GRID_RES, mesh: cache.get(t.key).mesh, alpha: cache.get(t.key).alpha })) };
}
