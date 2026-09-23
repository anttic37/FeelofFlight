import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  ROOT_SIZE, MAX_DEPTH, ROOT_TILES, EDGE_N, EDGE_E, EDGE_S, EDGE_W,
  tileKey, makeTile, tileFromKey, parentOf, childrenOf, neighborEdges,
  createTerrainHierarchy, buildStitchIndices,
} from '../src/terrain-quadtree.js';

let checkedPartitions = 0, checkedTriangles = 0;
function checkPartition(result, ready, { target = false } = {}) {
  const leaves = target ? result.targetLeaves : result.visibleLeaves;
  assert.ok(leaves.length >= 4 && leaves.length <= 88);
  const cells = new Int16Array(64 * 64).fill(-1);
  const owners = new Int16Array(64 * 64).fill(-1);
  for (let i = 0; i < leaves.length; i++) {
    const tile = leaves[i], span = 2 ** (MAX_DEPTH - tile.depth);
    const x0 = tile.x0 / 480 + 32, z0 = tile.z0 / 480 + 32;
    assert.ok(Number.isInteger(x0) && Number.isInteger(z0));
    assert.ok(x0 >= 0 && z0 >= 0 && x0 + span <= 64 && z0 + span <= 64);
    if (!target) {
      assert.ok(ready.has(tile.key), `Visible tile not resident: ${tile.key}`);
      for (let p = tile; p; p = parentOf(p)) assert.ok(result.wantedKeys.has(p.key), `Missing retained ancestor ${p.key}`);
    }
    for (let z = z0; z < z0 + span; z++) for (let x = x0; x < x0 + span; x++) {
      const j = z * 64 + x;
      assert.equal(cells[j], -1, `Overlapping tile ownership at ${x},${z}`);
      cells[j] = tile.depth; owners[j] = i;
    }
  }
  assert.ok(cells.every(d => d >= 0), 'Uncovered root-domain cells');
  const actualMasks = new Map(leaves.map(t => [t.key, 0]));
  for (let z = 0; z < 64; z++) for (let x = 0; x < 64; x++) {
    const a = z * 64 + x;
    for (const [dx, dz, edgeA, edgeB] of [[1, 0, EDGE_E, EDGE_W], [0, 1, EDGE_S, EDGE_N]]) {
      if (x + dx >= 64 || z + dz >= 64) continue;
      const b = (z + dz) * 64 + x + dx;
      assert.ok(Math.abs(cells[a] - cells[b]) <= 1, 'Neighbor depth differs by more than one');
      if (owners[a] === owners[b]) continue;
      const ka = leaves[owners[a]].key, kb = leaves[owners[b]].key;
      if (cells[a] > cells[b]) actualMasks.set(ka, actualMasks.get(ka) | edgeA);
      if (cells[b] > cells[a]) actualMasks.set(kb, actualMasks.get(kb) | edgeB);
    }
  }
  const neighbors = neighborEdges(leaves);
  for (const tile of leaves) {
    assert.equal(neighbors.get(tile.key).coarserMask, actualMasks.get(tile.key));
    if (!target) assert.equal(tile.stitchMask, actualMasks.get(tile.key));
  }
  checkedPartitions++;
}

function checkStitch(res, mask) {
  const idx = buildStitchIndices(res, mask), n = res + 1;
  const edges = new Map(); let area = 0;
  const boundary = (a, b) => {
    const ax = a % n, az = Math.floor(a / n), bx = b % n, bz = Math.floor(b / n);
    return ax === 0 && bx === 0 || ax === res && bx === res || az === 0 && bz === 0 || az === res && bz === res;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = idx.slice(t, t + 3);
    const ax = a % n, az = Math.floor(a / n), bx = b % n, bz = Math.floor(b / n), cx = c % n, cz = Math.floor(c / n);
    const signed = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    assert.ok(signed > 0, `Nonpositive triangle res=${res} mask=${mask} t=${t / 3}`);
    area += signed / 2;
    for (const v of [a, b, c]) {
      const x = v % n, z = Math.floor(v / n);
      assert.ok(!((mask & EDGE_N) && z === 0 && x % 2));
      assert.ok(!((mask & EDGE_S) && z === res && x % 2));
      assert.ok(!((mask & EDGE_W) && x === 0 && z % 2));
      assert.ok(!((mask & EDGE_E) && x === res && z % 2));
    }
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      const edge = edges.get(key) || { a: u, b: v, count: 0, winding: 0 };
      edge.count++; edge.winding += u < v ? 1 : -1; edges.set(key, edge);
    }
  }
  assert.equal(area, res * res, `Projected area mismatch for mask ${mask}`);
  for (const e of edges.values()) {
    if (boundary(e.a, e.b)) {
      assert.equal(e.count, 1);
      const ax = e.a % n, az = Math.floor(e.a / n), bx = e.b % n, bz = Math.floor(e.b / n);
      const bit = az === 0 && bz === 0 ? EDGE_N : az === res && bz === res ? EDGE_S : ax === 0 && bx === 0 ? EDGE_W : EDGE_E;
      assert.equal(Math.abs(ax - bx) + Math.abs(az - bz), mask & bit ? 2 : 1);
    } else {
      assert.equal(e.count, 2, `Internal unpaired edge/T-junction res=${res},mask=${mask},edge=${e.a}:${e.b}`);
      assert.equal(e.winding, 0, 'Interior edge has equal winding on both sides');
    }
  }
  checkedTriangles += idx.length / 3;
}

// Coordinate hierarchy, including negative quadrants.
for (const root of ROOT_TILES) for (const child of childrenOf(root)) {
  assert.deepEqual(tileFromKey(child.key), child);
  assert.equal(parentOf(child).key, root.key);
  assert.equal(child.size * 2, ROOT_SIZE);
}
assert.equal(makeTile(5, -1, 0).x0, -480);
assert.throws(() => buildStitchIndices(5, 1));
assert.throws(() => buildStitchIndices(96, 16));
for (const res of [4, 6, 16, 96]) for (let mask = 0; mask < 16; mask++) checkStitch(res, mask);

// Startup is all roots or no visible partition; a partial quartet never replaces a parent.
{
  const hierarchy = createTerrainHierarchy(), ready = new Set();
  let r = hierarchy.update({ x: 0, z: 0 }, ready);
  assert.equal(r.coverageReady, false); assert.equal(r.visibleLeaves.length, 0);
  for (const root of ROOT_TILES.slice(0, 3)) ready.add(root.key);
  r = hierarchy.update({ x: 0, z: 0 }, ready);
  assert.equal(r.visibleLeaves.length, 0);
  ready.add(ROOT_TILES[3].key);
  r = hierarchy.update({ x: 0, z: 0 }, ready);
  checkPartition(r, ready);
  const parent = ROOT_TILES[0], children = childrenOf(parent);
  for (const child of children.slice(0, 3)) ready.add(child.key);
  for (let k = 0; k < 20; k++) {
    r = hierarchy.update({ x: 0, z: 0 }, ready);
    assert.ok(r.visibleLeaves.some(t => t.key === parent.key));
    checkPartition(r, ready);
  }
  ready.add(children[3].key);
  r = hierarchy.update({ x: 0, z: 0 }, ready, { allowChanges: false });
  assert.equal(r.splits.length, 0);
  assert.ok(r.pendingSplits.some(t => t.parent.key === parent.key && t.ready));
  r = hierarchy.update({ x: 0, z: 0 }, ready, { canSplit: () => false });
  assert.equal(r.splits.length, 0);
  r = hierarchy.update({ x: 0, z: 0 }, ready);
  assert.ok(r.splits.some(t => t.parent.key === parent.key));
  assert.ok(!r.visibleLeaves.some(t => t.key === parent.key));
  checkPartition(r, ready);
}

// Streaming/teleport regression. Delivery is intentionally slow, out of order,
// and stalled on some updates. Non-wanted cache entries are aggressively evicted.
const hierarchy = createTerrainHierarchy();
const ready = new Set(ROOT_TILES.map(t => t.key));
const focuses = [[0, 0], [7400, 6100], [-6900, -6500], [1000, -2000], [-2000, 5300],
  [7600, -7800], [20000, 20000], [-7000, 4000], [0, 0]];
let updates = 0, maxWanted = 0, totalMs = 0;
for (const [x, z] of focuses) {
  let settled = false;
  for (let tick = 0; tick < 400; tick++) {
    const before = performance.now();
    const result = hierarchy.update({ x, z }, ready, { allowChanges: tick % 13 !== 6 });
    totalMs += performance.now() - before; updates++;
    checkPartition(result, ready); checkPartition(result, ready, { target: true });
    maxWanted = Math.max(maxWanted, result.wantedKeys.size);
    for (const key of ready) if (!result.wantedKeys.has(key)) ready.delete(key);
    if (tick % 7 !== 3) {
      // All nodes of a quartet eventually arrive; don't accidentally simulate a
      // permanently lost tile in this convergence test.
      const missing = result.wantedTiles.filter(t => !ready.has(t.key));
      const take = tick % 2 ? missing.slice(0, 3) : missing.slice(-3);
      for (const tile of take) ready.add(tile.key);
    }
    const actual = new Set(result.visibleLeaves.map(t => t.key));
    if (result.targetLeaves.every(t => actual.has(t.key)) && actual.size === result.targetLeaves.length) {
      settled = true; break;
    }
  }
  assert.ok(settled, `Hierarchy failed to converge after teleport to ${x},${z}`);
}

// Merge callback can hold a complete partition while renderer reverse-morphs.
{
  const before = hierarchy.update({ x: 0, z: 0 }, ready);
  const oldKeys = before.visibleLeaves.map(t => t.key).sort();
  let callbacks = 0;
  const held = hierarchy.update({ x: 100000, z: 100000 }, ready, { canMerge: () => { callbacks++; return false; } });
  assert.ok(callbacks > 0);
  assert.deepEqual(held.visibleLeaves.map(t => t.key).sort(), oldKeys);
  assert.ok(held.pendingMerges.length > 0);
  checkPartition(held, ready);
}

// Completely unavailable frontier: retain a complete, balanced visible scene.
{
  const stalled = createTerrainHierarchy();
  const resident = new Set(ROOT_TILES.map(t => t.key));
  for (let i = 0; i < 120; i++) {
    const r = stalled.update({ x: Math.sin(i * .15) * 7800, z: Math.cos(i * .19) * 7800 }, resident);
    assert.equal(r.visibleLeaves.length, 4);
    checkPartition(r, resident); checkPartition(r, resident, { target: true });
  }
}

// A caller that evicts an owned tile is reported explicitly, never hidden by
// silently returning only the other leaves and calling that coverage complete.
{
  const h = createTerrainHierarchy(); const keys = new Set(ROOT_TILES.map(t => t.key));
  h.update({ x: 0, z: 0 }, keys); keys.delete(ROOT_TILES[0].key);
  const bad = h.update({ x: 0, z: 0 }, keys, { allowChanges: false });
  assert.equal(bad.coverageReady, false); assert.equal(bad.visibleLeaves.length, 4);
  assert.deepEqual(bad.missingVisibleKeys, [ROOT_TILES[0].key]);
}

console.log(JSON.stringify({ pass: true, checkedPartitions, checkedTriangles, updates, maxWanted,
  controllerAverageMs: totalMs / updates, suite: 'ownership, residency, atomic quartet, 2:1 balance, 16 stitched edge/corner patterns, stalls, teleports, merge gate' }, null, 2));
