// Execute the actual renderer/controller handshake without WebGL or slow terrain
// sampling. Only imports, workers and wall-clock time are replaced; ownership,
// morphs, cache management, index updates and mesh positions are production code.
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Minimal value objects keep this state-machine test runnable in the game's
// dependency-free checkout. Browser QA separately exercises actual Three/WebGL.
class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
}
class Scene {
  constructor() { this.children = []; }
  add(object) { this.children.push(object); }
  remove(object) { const i = this.children.indexOf(object); if (i >= 0) this.children.splice(i, 1); }
}
class BufferAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; this.version = 0; }
  setUsage(usage) { this.usage = usage; return this; }
  set needsUpdate(value) { if (value) this.version++; }
}
class BufferGeometry {
  constructor() { this.attributes = {}; this.index = null; this.drawRange = { start: 0, count: Infinity }; }
  setAttribute(name, value) { this.attributes[name] = value; return this; }
  setIndex(value) { this.index = value; return this; }
  setDrawRange(start, count) { this.drawRange = { start, count }; }
  dispose() { this.disposed = true; }
}
class Mesh {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; }
  updateMatrix() {}
}
class Material { constructor(options) { Object.assign(this, options); } dispose() { this.disposed = true; } }
class Box3 {
  constructor(min, max) { this.min = min; this.max = max; }
  getBoundingSphere(out) {
    out.center = new Vector3((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, (this.min.z + this.max.z) / 2);
    out.radius = Math.hypot(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z) / 2;
    return out;
  }
}
const THREE = { Scene, BufferAttribute, BufferGeometry, Mesh, Vector3, Box3, Sphere: class {},
  MeshStandardMaterial: Material, MeshBasicMaterial: Material, DynamicDrawUsage: 35048,
  OrthographicCamera: class { constructor() { this.position = new Vector3(); } } };

let milliseconds = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => milliseconds }, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 4 }, configurable: true });
globalThis.location = { search: '?terrainBudget=88&workers=2' };
const queued = [];
class FakeWorker {
  constructor(url) { this.url = String(url); this.dead = false; }
  postMessage(data) { if (!data.type && this.url === 'owned-worker') queued.push({ worker: this, data }); }
  terminate() { this.dead = true; }
}
globalThis.Worker = FakeWorker;
const h = (x, z) => 300 + Math.sin(x / 197) * 53 + Math.cos(z / 139) * 31 + Math.sin((x + z) / 59) * 6;
function syntheticBake(tile, res = 96) {
  const n = res + 1, positions = new Float32Array(n * n * 3), colors = new Float32Array(positions.length), normals = new Float32Array(positions.length);
  const parentHeights = new Float32Array(n * n), cell = tile.size / res, pc = cell * 2;
  for (let z = 0, i = 0; z <= res; z++) for (let x = 0; x <= res; x++, i++) {
    const wx = tile.x0 + x * cell, wz = tile.z0 + z * cell, height = Math.fround(h(wx, wz));
    positions.set([wx, height, wz], i * 3); colors.set([.3, .4, .2], i * 3); normals[i * 3 + 1] = 1;
    if (tile.depth === 0) { parentHeights[i] = height; continue; }
    const ix = Math.floor(wx / pc), iz = Math.floor(wz / pc), u = wx / pc - ix, v = wz / pc - iz;
    const a = Math.fround(h(ix * pc, iz * pc)), b = Math.fround(h((ix + 1) * pc, iz * pc));
    const c = Math.fround(h(ix * pc, (iz + 1) * pc)), d = Math.fround(h((ix + 1) * pc, (iz + 1) * pc));
    parentHeights[i] = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  return { positions, colors, normals, parentHeights, masks: new Uint8Array(n*n*4), coastShade: new Float32Array(n * n).fill(1) };
}
globalThis.__ownedRuntimeBake = syntheticBake;
globalThis.__ownedRuntimeThree = THREE;
const sourcePath = new URL('../src/terrain-owned.js', import.meta.url);
let source = fs.readFileSync(sourcePath, 'utf8')
  .replace("import * as THREE from 'three';", 'const THREE = globalThis.__ownedRuntimeThree;')
  .replace("import { getTerrainSeed } from './heightcore.js';", 'const getTerrainSeed = () => 0;')
  .replace("import { injectGroundFX } from './groundfx.js';", 'const injectGroundFX = () => {};')
  .replace("import { attachTerrainShadow } from './cloudshadow.js';", 'const attachTerrainShadow = () => {};')
  .replace("import { bakeOwnedTile } from './terrain-bake.js';", 'const bakeOwnedTile = globalThis.__ownedRuntimeBake;')
  .replace("'./terrain-quadtree.js'", JSON.stringify(new URL('../src/terrain-quadtree.js', import.meta.url).href))
  .replace("new URL('./terrain-owned-worker.js', import.meta.url)", "'owned-worker'")
  .replace("new URL('./colormapworker.js', import.meta.url)", "'shadow-worker'")
  .replace('return { update, stats,', 'return { debugState: () => state, update, stats,');
const { createOwnedTerrain } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const scene = new THREE.Scene(), terrain = createOwnedTerrain(scene, null);
let frames = 0, checkedSeams = 0, maxSeamError = 0, interruptedMerges = 0;
const gpuIndexOwners = new WeakMap();

function edgeHeight(tile, edge, worldCoord) {
  const horizontal = edge % 2 === 0, along = (worldCoord - (horizontal ? tile.x0 : tile.z0)) / (tile.size / tile.res);
  const step = tile.stitchMask & (1 << edge) ? 2 : 1;
  const a = Math.max(0, Math.min(tile.res - step, Math.floor(along / step) * step)), t = (along - a) / step;
  const arr = tile.mesh.geometry.attributes.position.array, n = tile.res + 1;
  const idx = k => edge === 0 ? k : edge === 1 ? k * n + tile.res : edge === 2 ? tile.res * n + k : k * n;
  return arr[idx(a) * 3 + 1] * (1 - t) + arr[idx(a + step) * 3 + 1] * t;
}
function checkScene() {
  const leaves = terrain.debugLeaves(), occupied = new Int8Array(4096);
  assert.equal(scene.children.filter(m => m.visible).length, leaves.length);
  for (const t of leaves) {
    assert.equal(t.mesh.geometry.attributes.landMasks.count,t.mesh.geometry.attributes.position.count);
    assert.ok(t.mesh.visible); assert.ok(Number.isFinite(t.alpha) && t.alpha >= 0 && t.alpha <= 1);
    assert.ok(!t.mesh.geometry.disposed, 'Disposed geometry remained visible');
    const priorOwner = gpuIndexOwners.get(t.mesh.geometry.index);
    assert.ok(!priorOwner || priorOwner === t.mesh.geometry, 'GPU index BufferAttribute shared between geometries');
    gpuIndexOwners.set(t.mesh.geometry.index, t.mesh.geometry);
    const span = t.size / 480, x0 = t.x0 / 480 + 32, z0 = t.z0 / 480 + 32;
    for (let z = z0; z < z0 + span; z++) for (let x = x0; x < x0 + span; x++) occupied[z * 64 + x]++;
  }
  assert.ok(occupied.every(n => n === 1), 'Runtime ownership is not an exact partition');
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = leaves[i], b = leaves[j]; let ea = -1, eb = -1, lo, hi;
    if (Math.min(a.x0 + a.size, b.x0 + b.size) > Math.max(a.x0, b.x0)) {
      if (a.z0 === b.z0 + b.size) { ea = 0; eb = 2; }
      if (a.z0 + a.size === b.z0) { ea = 2; eb = 0; }
      lo = Math.max(a.x0, b.x0); hi = Math.min(a.x0 + a.size, b.x0 + b.size);
    }
    if (ea < 0 && Math.min(a.z0 + a.size, b.z0 + b.size) > Math.max(a.z0, b.z0)) {
      if (a.x0 === b.x0 + b.size) { ea = 3; eb = 1; }
      if (a.x0 + a.size === b.x0) { ea = 1; eb = 3; }
      lo = Math.max(a.z0, b.z0); hi = Math.min(a.z0 + a.size, b.z0 + b.size);
    }
    if (ea < 0) continue;
    assert.ok(Math.abs(a.depth - b.depth) <= 1);
    // Both vertices and between-vertex points on the drawn boundary polyline.
    const spacing = Math.min(a.size, b.size) / 96 / 2;
    for (let q = lo; q <= hi + .001; q += spacing) {
      const error = Math.abs(edgeHeight(a, ea, q) - edgeHeight(b, eb, q));
      maxSeamError = Math.max(maxSeamError, error); checkedSeams++;
      assert.ok(error <= 1e-4, `Morphed seam gap ${error} between ${a.key} edge ${ea} and ${b.key} at ${q}`);
    }
  }
}
function step(focus, deliver = true) {
  milliseconds += 1000 / 60;
  if (deliver) {
    for (let k = 0, count = Math.min(2, queued.length); k < count; k++) {
      const job = queued.shift(); if (job.worker.dead) continue;
      job.worker.onmessage({ data: { id: job.data.id, ...syntheticBake(job.data.tile, job.data.res) } });
    }
  }
  terrain.update({ ...focus, y: 500 }); frames++;
  checkScene();
  return terrain.stats();
}
function settle(focus) {
  let quiet = 0;
  for (let i = 0; i < 650; i++) {
    const s = step(focus, i % 11 !== 5);
    const state = terrain.debugState(), keys = new Set(state.visibleLeaves.map(t => t.key));
    const matchesTarget = keys.size === state.targetLeaves.length && state.targetLeaves.every(t => keys.has(t.key));
    quiet = matchesTarget && !s.queued && !s.inFlight && !s.readyQueue && !s.morphing ? quiet + 1 : 0;
    if (quiet >= 8) return s;
  }
  assert.fail(`Runtime did not settle at ${JSON.stringify(focus)}: ${JSON.stringify(terrain.stats())}`);
}
const home = { x: 0, z: 0 }, far = { x: 60000, z: 60000 };
const startup = step(home, false);
assert.equal(startup.coverageReady, true, 'Coarse startup roots should provide complete coverage');
if (typeof startup.nearReady === 'boolean') assert.equal(startup.nearReady, false, 'Root-only startup is not fine terrain readiness');
settle(home);
for (let i = 0; i < 4; i++) {
  const beforeMerges = terrain.stats().merges;
  let started = false;
  for (let j = 0; j < 10; j++) {
    const s = step(far);
    if (s.morphing) { started = true; break; }
  }
  assert.ok(started, 'Expected a reverse merge morph to start');
  for (let j = 0; j < 7; j++) step(far);
  assert.equal(terrain.stats().merges, beforeMerges, 'Merge committed before its reverse morph completed');
  // Mid-morph target reversal: cancel pending merge and restore fine children.
  step(home); interruptedMerges++;
  settle(home);
  assert.equal(terrain.stats().morphing, 0);
}
settle({ x: 7500, z: 6500 });
settle({ x: -7000, z: -6500 });
settle({ x: 7300, z: -7100 });
settle({ x: -7300, z: 7200 });
settle({ x: 4200, z: 3900 });
settle({ x: -4000, z: -3100 });
settle({ x: 100, z: 7400 });
settle(home);
const final = terrain.stats();
assert.ok(final.evicted > 0, 'Route did not exercise resident-cache eviction');
assert.ok(final.resident <= final.maxLeaves * 2, 'Settled cache exceeded its configured limit');
if (typeof final.nearReady === 'boolean') assert.ok(final.nearReady, 'Settled near terrain did not become ready');
terrain.dispose();
assert.equal(scene.children.length, 0);
console.log(JSON.stringify({ pass: true, frames, checkedSeams, maxSeamError, interruptedMerges, final,
  note: 'Actual renderer/controller logic with synthetic bake, fake clock/workers and geometry value objects; actual Three/WebGL behavior is covered by browser QA, not this test.' }, null, 2));
