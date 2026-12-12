import { heightAt } from './heightcore.js';
import { bakeTile, tileVertexCount } from './tilebake.js';

// Reuse the existing art/normal/AO pipeline, but keep only the actual grid.
// No minimum-height envelope, vertical bias, or perimeter apron is rendered.
export function bakeOwnedTile(tile, res = 96) {
  const count = (res + 1) ** 2, n = tileVertexCount(res) * 3;
  const p = new Float32Array(n), c = new Float32Array(n), normal = new Float32Array(n);
  const coastShade = new Float32Array(count);
  const masks = new Uint8Array(count * 4);
  bakeTile(tile.x0, tile.z0, tile.size, res, 0, p, c, 0, normal, coastShade, masks);
  const positions = p.slice(0, count * 3), colors = c.slice(0, count * 3), normals = normal.slice(0, count * 3);
  const parentHeights = new Float32Array(count);
  const cell = tile.size / res, parentCell = cell * 2;
  const samples = new Map();
  const sample = (ix, iz) => {
    const key = ix + ':' + iz;
    if (!samples.has(key)) samples.set(key, Math.fround(heightAt(ix * parentCell, iz * parentCell)));
    return samples.get(key);
  };
  for (let i = 0; i < count; i++) {
    if (tile.depth === 0) { parentHeights[i] = positions[i * 3 + 1]; continue; }
    const gx = positions[i * 3] / parentCell, gz = positions[i * 3 + 2] / parentCell;
    const ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, v = gz - iz;
    const a = sample(ix, iz), b = sample(ix + 1, iz), cc = sample(ix, iz + 1), d = sample(ix + 1, iz + 1);
    parentHeights[i] = u + v <= 1 ? a + (b - a) * u + (cc - a) * v
      : d + (cc - d) * (1 - u) + (b - d) * (1 - v);
  }
  return { positions, colors, normals, parentHeights, coastShade, masks };
}
