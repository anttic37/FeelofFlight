import assert from 'node:assert/strict';
import {
  WATER_SIZE, WATER_SEG, SEA_LEVEL, FINE_CELL, FINE_RES, MAX_TERRAIN_CELL,
  encodeHalf, decodeHalf, sampleDepth, bakeCoastField, buildWaveAttributes,
} from '../src/coastcore.js';

assert.equal(SEA_LEVEL, 0);
assert.equal(FINE_CELL, 5);
assert.equal(FINE_RES, 3281);
assert.equal(WATER_SIZE / (FINE_RES - 1), 5);
assert.equal(MAX_TERRAIN_CELL, 160);
const expected = [[0, 0x0000], [-0, 0x8000], [1, 0x3c00], [-2, 0xc000], [65504, 0x7bff],
  [Infinity, 0x7c00], [-Infinity, 0xfc00], [2 ** -24, 1], [2 ** -14, 0x0400]];
for (const [value, encoded] of expected) {
  assert.equal(encodeHalf(value), encoded);
  assert.ok(Object.is(decodeHalf(encoded), value));
}
assert.equal(encodeHalf(1 + 2 ** -11), 0x3c00, 'nearest/even tie rounds to even significand');
assert.equal(encodeHalf(1 + 3 * 2 ** -11), 0x3c02);
assert.equal(encodeHalf(2 ** -25), 0);
assert.ok(Number.isNaN(decodeHalf(encodeHalf(NaN))));
for (let bits = 0; bits < 65536; bits++) {
  const value = decodeHalf(bits);
  if (!Number.isNaN(value)) assert.equal(encodeHalf(value), bits, `binary16 roundtrip ${bits}`);
}
assert.throws(() => bakeCoastField({ size: 0, res: 2, heightAt: () => 0 }));
assert.throws(() => bakeCoastField({ size: 20, res: 5, heightAt: () => NaN }));

// Signed data and the exact terrain diagonal, rather than bilinear interpolation.
const diagonalData = new Uint16Array([encodeHalf(0), encodeHalf(0), encodeHalf(0), encodeHalf(8)]);
assert.equal(sampleDepth(diagonalData, 2, 10, -2.5, -2.5), 0);
assert.equal(sampleDepth(diagonalData, 2, 10, 2.5, 2.5), 4);
assert.equal(sampleDepth(diagonalData, 2, 10, 0, 0), 0, 'terrain diagonal is not a bilinear saddle');
assert.equal(sampleDepth(diagonalData, 2, 10, 100, 100), 8);
const plane = bakeCoastField({ size: 320, res: 65, heightAt: (x, z) => x / 4 + z / 8 });
let depthSamples = 0;
for (let z = -160; z <= 160; z += 2.5) for (let x = -160; x <= 160; x += 2.5) {
  assert.ok(Math.abs(sampleDepth(plane.data, plane.res, plane.size, x, z) + x / 4 + z / 8) < 1e-8);
  depthSamples++;
}
assert.ok(decodeHalf(plane.data.at(-1)) < 0, 'dry land must retain negative signed depth');
assert.ok(decodeHalf(plane.data[0]) > 0);
assert.equal(plane.data.byteLength, 65 * 65 * 2);
assert.equal(plane.unsafeIntegral.byteLength, 66 * 66 * 4);

const SIZE = 2000, RES = 401, SEG = 20, CELL = SIZE / SEG;
const scenarios = [
  { name: 'flat shore', h: x => x * .1 },
  { name: 'cliff', h: x => x >= 0 ? 40 : -30 },
  { name: 'narrow islet', h: (x, z) => Math.abs(x) <= 5 && Math.abs(z) <= 5 ? 3 : -20 },
  { name: 'diagonal peninsula', h: (x, z) => x + z > 0 && Math.abs(x - z) < 35 ? 12 : -20 },
];
let guardedVertices = 0, coastSamples = 0;
function waterTriangleIndices(x, z) {
  const gx = (x + SIZE / 2) / CELL, gz = (z + SIZE / 2) / CELL;
  const ix = Math.max(0, Math.min(SEG - 1, Math.floor(gx))), iz = Math.max(0, Math.min(SEG - 1, Math.floor(gz)));
  const u = gx - ix, v = gz - iz, a = iz * (SEG + 1) + ix;
  return u + v <= 1 ? [a, a + SEG + 1, a + 1] : [a + 1, a + SEG + 1, a + SEG + 2];
}
function triangleHeight(h, x, z, cell) {
  const ix = Math.floor(x / cell), iz = Math.floor(z / cell), u = x / cell - ix, v = z / cell - iz;
  const a = h(ix * cell, iz * cell), b = h((ix + 1) * cell, iz * cell);
  const c = h(ix * cell, (iz + 1) * cell), d = h((ix + 1) * cell, (iz + 1) * cell);
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
function checkTerrainContact(h, cell, waveAmp, label) {
  for (let z = -960; z < 960; z += cell) for (let x = -960; x < 960; x += cell) {
    const points = [[x, z], [x + cell, z], [x, z + cell], [x + cell, z + cell]];
    const heights = points.map(([px, pz]) => h(px, pz));
    for (const ids of [[0, 2, 1], [1, 2, 3]]) {
      const crossings = [];
      for (let e = 0; e < 3; e++) {
        const a = ids[e], b = ids[(e + 1) % 3], ha = heights[a], hb = heights[b];
        if ((ha > 0) === (hb > 0) || ha === hb) continue;
        const t = ha / (ha - hb);
        crossings.push([points[a][0] + (points[b][0] - points[a][0]) * t,
          points[a][1] + (points[b][1] - points[a][1]) * t]);
      }
      if (crossings.length < 2) continue;
      for (let k = 0; k <= 8; k++) {
        const t = k / 8, px = crossings[0][0] * (1 - t) + crossings[1][0] * t;
        const pz = crossings[0][1] * (1 - t) + crossings[1][1] * t;
        for (const index of waterTriangleIndices(px, pz)) {
          assert.equal(waveAmp[index], 0, `${label}: water triangle crossing rendered coast was displaced at ${px},${pz}`);
        }
        coastSamples++;
      }
    }
  }
}
for (const scenario of scenarios) {
  const field = bakeCoastField({ size: SIZE, res: RES, heightAt: scenario.h });
  const { depths, waveAmp, guard } = buildWaveAttributes(field, { segments: SEG });
  assert.equal(guard, CELL + 160 + 5);
  assert.equal(depths.length, (SEG + 1) ** 2);
  for (let z = 0; z <= SEG; z++) for (let x = 0; x <= SEG; x++) {
    const i = z * (SEG + 1) + x, wx = -SIZE / 2 + x * CELL, wz = -SIZE / 2 + z * CELL;
    assert.ok(Number.isFinite(depths[i]) && Number.isFinite(waveAmp[i]));
    assert.ok(waveAmp[i] >= 0 && waveAmp[i] <= 1);
    assert.equal(depths[i], Math.fround(sampleDepth(field.data, RES, SIZE, wx, wz)));
    if (x === 0 || z === 0 || x === SEG || z === SEG) assert.equal(waveAmp[i], 0, 'near/far boundary must be exactly flat');
    // Independent brute-force unsafe square; intentionally does not use the
    // summed-area implementation under test.
    let unsafe = false;
    for (let sz = Math.max(-1000, Math.ceil((wz - guard) / 5) * 5); sz <= Math.min(1000, wz + guard) && !unsafe; sz += 5) {
      for (let sx = Math.max(-1000, Math.ceil((wx - guard) / 5) * 5); sx <= Math.min(1000, wx + guard); sx += 5) {
        if (-scenario.h(sx, sz) <= 2) { unsafe = true; break; }
      }
    }
    if (unsafe) { assert.equal(waveAmp[i], 0, 'conservative unsafe footprint missed a node'); guardedVertices++; }
  }
  for (const cell of [5, 10, 20, 40, 80, 160]) checkTerrainContact(scenario.h, cell, waveAmp, `${scenario.name} cell=${cell}`);
  // The widest parent-to-child morph (160 -> 80 m) must also keep contact flat.
  for (const alpha of [.25, .5, .75]) {
    const morph = (x, z) => triangleHeight(scenario.h, x, z, 160) * (1 - alpha) + scenario.h(x, z) * alpha;
    checkTerrainContact(morph, 80, waveAmp, `${scenario.name} morph=${alpha}`);
  }
}

const deep = bakeCoastField({ size: SIZE, res: RES, heightAt: () => -20 });
const deepWave = buildWaveAttributes(deep, { segments: SEG });
assert.equal(deep.unsafeIntegral.at(-1), 0);
assert.equal(deepWave.waveAmp[10 * 21 + 10], 1, 'deep interior water retains full motion');
assert.equal(deepWave.waveAmp[10 * 21 + 1], Math.fround(7 / 27), 'border wave fade is smooth over 300 m');
const shelf = bakeCoastField({ size: SIZE, res: RES, heightAt: () => -1 });
assert.ok(buildWaveAttributes(shelf, { segments: SEG }).waveAmp.every(a => a === 0));
const coarse = bakeCoastField({ size: 16400, res: 411, heightAt: () => -20, buildIntegral: false });
assert.equal(coarse.cell, 40);
assert.equal(coarse.unsafeIntegral, null);
assert.throws(() => buildWaveAttributes(coarse));

console.log(JSON.stringify({ pass: true, halfRoundTrips: 63490, depthSamples, guardedVertices, coastSamples,
  production: { size: WATER_SIZE, fieldNodes: FINE_RES, cell: FINE_CELL, waterSegments: WATER_SEG,
    depthBytes: FINE_RES ** 2 * 2, temporaryIntegralBytes: (FINE_RES + 1) ** 2 * 4,
    guard: WATER_SIZE / WATER_SEG + MAX_TERRAIN_CELL + 5 },
  suite: 'signed half nodal depth, terrain triangle interpolation, flat shore, cliff, narrow islet, peninsula, all terrain LODs, widest parent morph, whole-water-triangle guard, flat outer seam' }, null, 2));
