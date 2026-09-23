import assert from 'node:assert/strict';
import { heightAt, setTerrainSeed } from '../src/heightcore.js';
import { bakeOwnedTile } from '../src/terrain-bake.js';
import { bakeTile, tileVertexCount } from '../src/tilebake.js';
import { makeTile, parentOf, GRID_RES } from '../src/terrain-quadtree.js';

const res = GRID_RES, count = (res + 1) ** 2;
let vertices = 0, parentSamples = 0, normals = 0, tiles = 0;
const started = performance.now();
for (const seed of [0, 1, 1234]) {
  setTerrainSeed(seed);
  const cache = new Map();
  const bake = tile => {
    if (!cache.has(tile.key)) { cache.set(tile.key, bakeOwnedTile(tile, res)); tiles++; }
    return cache.get(tile.key);
  };
  for (let depth = 0; depth <= 5; depth++) {
    const size = 15360 / 2 ** depth;
    const tile = makeTile(depth, Math.floor(965 / size), Math.floor(-1093 / size));
    const data = bake(tile);
    for (const array of Object.values(data)) assert.ok(array.every(Number.isFinite), `${seed}/${tile.key}: finite buffers`);
    assert.equal(data.positions.length, count * 3, 'grid only; no apron vertices');
    for (let i = 0; i < count; i++) {
      const x = data.positions[i * 3], y = data.positions[i * 3 + 1], z = data.positions[i * 3 + 2];
      assert.equal(y, Math.fround(heightAt(x, z)), 'no lowered surface or height-generator modification');
      assert.ok(x >= tile.x0 && x <= tile.x0 + size && z >= tile.z0 && z <= tile.z0 + size);
      const normalLength = Math.hypot(...data.normals.subarray(i * 3, i * 3 + 3));
      assert.ok(Math.abs(normalLength - 1) < 1e-6, 'normalized analytic normals');
      vertices++; normals++;
    }
    if (depth) {
      const parent = parentOf(tile), original = bake(parent), cell = parent.size / res;
      for (let i = 0; i < count; i++) {
        const gx = (data.positions[i * 3] - parent.x0) / cell;
        const gz = (data.positions[i * 3 + 2] - parent.z0) / cell;
        const ix = Math.min(res - 1, Math.floor(gx)), iz = Math.min(res - 1, Math.floor(gz));
        const u = gx - ix, v = gz - iz;
        const at = (x, z) => original.positions[(z * (res + 1) + x) * 3 + 1];
        const a = at(ix, iz), b = at(ix + 1, iz), c = at(ix, iz + 1), d = at(ix + 1, iz + 1);
        const y = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
        assert.equal(data.parentHeights[i], Math.fround(y), 'morph starts on actual parent triangle');
        parentSamples++;
      }
    }
    if (depth === 5) {
      const n = tileVertexCount(res) * 3, p = new Float32Array(n), c = new Float32Array(n), norm = new Float32Array(n);
      const shade = new Float32Array(count);
      bakeTile(tile.x0, tile.z0, tile.size, res, 0, p, c, 0, norm, shade);
      assert.deepEqual(data.colors, c.slice(0, count * 3), 'terrain base paint agrees with shared bake');
      assert.deepEqual(data.coastShade, shade, 'coast lighting agrees with shared bake');
      assert.ok(shade.every(v => v >= .38 && v <= 1), 'coast AO is bounded');
      assert.deepEqual(data.normals, norm.slice(0, count * 3), 'existing lighting normal field retained');
      const east = bake(makeTile(depth, tile.ix + 1, tile.iz));
      for (let z = 0; z <= res; z++) for (const field of ['positions', 'colors', 'normals']) {
        const a = (z * (res + 1) + res) * 3, b = z * (res + 1) * 3;
        assert.deepEqual(data[field].slice(a, a + 3), east[field].slice(b, b + 3), 'same-level shared edge agrees');
      }
    }
  }
}
console.log(JSON.stringify({ pass: true, seeds: [0, 1, 1234], tiles, vertices, parentSamples, normals,
  seconds: (performance.now() - started) / 1000,
  suite: 'finite grid-only bake, unchanged analytic heights/near paint/normals, shared edges, exact parent-triangle morph source' }, null, 2));
