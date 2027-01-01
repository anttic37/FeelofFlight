import assert from 'node:assert/strict';
import { noise2 } from '../src/noise.js';

// The cache must preserve the original terrain down to the last bit.
function hash(ix, iz) {
  let s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function reference(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz; // [0,1]
}

let probes = 0;
for (let i = -500; i <= 500; i++) {
  const x = 17 * i, z = -31 * i;
  // Repeat within a cell, evict it through both axes, then revisit it.
  for (const [dx, dz] of [[0, 0], [.35, .9], [.7, .125], [2048.5, .2],
    [.35, .9], [.8, -2047.5], [.35, .9], [-.001, -.999]]) {
    assert.equal(noise2(x + dx, z + dz), reference(x + dx, z + dz));
    probes++;
  }
}
console.log(`Matched ${probes} terrain noise probes`);
