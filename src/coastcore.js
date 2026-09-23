/** Pure, datum-aligned coastal depth and conservative wave-support construction. */
export const WATER_SIZE = 16400;
export const WATER_SEG = 240;
export const FAR = 60000;
export const SEA_LEVEL = 0;
export const FINE_CELL = 5;
export const FINE_RES = WATER_SIZE / FINE_CELL + 1;
export const MAX_TERRAIN_CELL = 160;
export const SHALLOW_DEPTH = 2;
export const GUARD_MARGIN = 5;
export const WAVE_RAMP = 180;
export const EDGE_FADE = 300;

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth01 = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** IEEE binary16, round to nearest/even, from a binary32 working value. */
export function encodeHalf(value) {
  f32[0] = value;
  const bits = u32[0], sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 0xff, fraction = bits & 0x7fffff;
  if (exponent === 0xff) return sign | (fraction ? 0x7e00 : 0x7c00);
  const e = exponent - 127 + 15;
  if (e >= 31) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    const significand = fraction | 0x800000, shift = 14 - e;
    let result = significand >>> shift;
    const remainder = significand & ((1 << shift) - 1), halfway = 1 << (shift - 1);
    if (remainder > halfway || (remainder === halfway && (result & 1))) result++;
    return sign | result;
  }
  let result = (e << 10) | (fraction >>> 13);
  const remainder = fraction & 0x1fff;
  if (remainder > 0x1000 || (remainder === 0x1000 && (result & 1))) result++;
  return sign | result;
}

export function decodeHalf(value) {
  const sign = value & 0x8000 ? -1 : 1, exponent = (value >>> 10) & 31, fraction = value & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

function checkGrid(size, res) {
  if (!(Number.isFinite(size) && size > 0) || !Number.isInteger(res) || res < 2 || res > 4097) {
    throw new Error('Coast field requires positive finite size and 2..4097 nodes per side');
  }
}

/**
 * Decode a SIGNED nodal field using the terrain's two triangle convention,
 * (a,c,b)/(b,c,d). This is deliberately not bilinear interpolation.
 * Coordinates outside the field clamp to its perimeter; the water wrapper owns
 * whether that is an appropriate far-sea fallback.
 *
 * Nodal layout: X increases across a row, Z increases between rows, first node
 * (-size/2,-size/2), last node (+size/2,+size/2). In the shader fetch each node at
 * (integerNode + 0.5) / res with NEAREST filtering, decode then interpolate.
 */
export function sampleDepth(data, res, size, x, z) {
  const cell = size / (res - 1), half = size * .5;
  const gx = clamp((x + half) / cell, 0, res - 1), gz = clamp((z + half) / cell, 0, res - 1);
  const ix = Math.min(res - 2, Math.floor(gx)), iz = Math.min(res - 2, Math.floor(gz));
  const u = gx - ix, v = gz - iz, a = iz * res + ix;
  const ha = decodeHalf(data[a]), hb = decodeHalf(data[a + 1]);
  const hc = decodeHalf(data[a + res]), hd = decodeHalf(data[a + res + 1]);
  return u + v <= 1 ? ha + (hb - ha) * u + (hc - ha) * v
    : hd + (hc - hd) * (1 - u) + (hb - hd) * (1 - v);
}

/**
 * Sample heightAt on shared world nodes. Signed depth = SEA_LEVEL - heightAt;
 * negative land is retained. Half storage introduces quantization, but does not
 * alter the sampling lattice or triangle topology.
 *
 * unsafeIntegral is an exclusive summed-area table, (res+1)^2 Uint32 entries.
 * It is WORKER TEMPORARY DATA: use it for wave attributes, never transfer or keep
 * it in the main scene. It records shallow/land nodes before quantization, plus
 * any extra nodes quantized down to the threshold (conservative rounding).
 */
export function bakeCoastField({
  size = WATER_SIZE, res = FINE_RES, heightAt, shallowDepth = SHALLOW_DEPTH,
  buildIntegral = true, onProgress = null,
} = {}) {
  checkGrid(size, res);
  if (typeof heightAt !== 'function') throw new Error('bakeCoastField requires heightAt(x,z)');
  if (!Number.isFinite(shallowDepth)) throw new Error('Invalid shallow depth');
  const data = new Uint16Array(res * res), stride = res + 1;
  const unsafeIntegral = buildIntegral ? new Uint32Array(stride * stride) : null;
  const cell = size / (res - 1), half = size * .5;
  onProgress?.(0);
  for (let iz = 0; iz < res; iz++) {
    const z = -half + iz * cell;
    let rowUnsafe = 0;
    for (let ix = 0; ix < res; ix++) {
      const x = -half + ix * cell, height = heightAt(x, z);
      if (!Number.isFinite(height)) throw new Error(`Non-finite terrain height at ${x},${z}`);
      const depth = SEA_LEVEL - height, encoded = encodeHalf(clamp(depth, -65504, 65504));
      data[iz * res + ix] = encoded;
      if (unsafeIntegral) {
        if (depth <= shallowDepth || decodeHalf(encoded) <= shallowDepth) rowUnsafe++;
        unsafeIntegral[(iz + 1) * stride + ix + 1] = unsafeIntegral[iz * stride + ix + 1] + rowUnsafe;
      }
    }
    if ((iz & 63) === 63 || iz === res - 1) onProgress?.((iz + 1) / res);
  }
  return { data, res, size, cell, unsafeIntegral, shallowDepth };
}

function unsafeCount(field, x, z, radius) {
  const { size, res, cell, unsafeIntegral } = field, half = size * .5;
  // Inclusive Chebyshev square. The epsilon errs toward preserving a shallow
  // node exactly on the radius when water positions have float32 rounding.
  const epsilon = 1e-6;
  const x0 = Math.max(0, Math.ceil((x - radius + half) / cell - epsilon));
  const z0 = Math.max(0, Math.ceil((z - radius + half) / cell - epsilon));
  const x1 = Math.min(res - 1, Math.floor((x + radius + half) / cell + epsilon));
  const z1 = Math.min(res - 1, Math.floor((z + radius + half) / cell + epsilon));
  if (x0 > x1 || z0 > z1) return 0;
  const s = res + 1;
  return unsafeIntegral[(z1 + 1) * s + x1 + 1] - unsafeIntegral[z0 * s + x1 + 1]
    - unsafeIntegral[(z1 + 1) * s + x0] + unsafeIntegral[z0 * s + x0];
}

/**
 * Wave amplitude is support/ownership data, NOT the depth interpolation itself.
 * A vertex is flat whenever a shallow node lies within:
 *   water-cell width + largest terrain/parent-morph cell + safety margin.
 * Consequently, all three vertices of a water triangle intersecting a terrain
 * contact triangle stay flat, including during parent-to-child terrain morphs.
 * This relies on terrain cell size <= terrainCell and nonnegative interpolation
 * weights, not on a guess about beach slope or terrain Lipschitz continuity.
 *
 * The geometry border is pinned to SEA_LEVEL for an exact same-datum far join.
 * Normal/ripple shading can remain animated over the flat coastal contact band.
 */
export function buildWaveAttributes(field, {
  segments = WATER_SEG, terrainCell = MAX_TERRAIN_CELL, guardMargin = GUARD_MARGIN,
  rampWidth = WAVE_RAMP, edgeFade = EDGE_FADE, searchSteps = 12, onProgress = null,
} = {}) {
  const { data, res, size } = field;
  checkGrid(size, res);
  if (!(field.unsafeIntegral instanceof Uint32Array) || field.unsafeIntegral.length !== (res + 1) ** 2) {
    throw new Error('Wave attributes require the temporary unsafe integral field');
  }
  if (!Number.isInteger(segments) || segments < 1 || segments > 2048 ||
      ![terrainCell, guardMargin, rampWidth, edgeFade].every(n => Number.isFinite(n) && n >= 0) ||
      !Number.isInteger(searchSteps) || searchSteps < 1 || searchSteps > 24) throw new Error('Invalid wave support options');
  const n = segments + 1, cell = size / segments, half = size * .5;
  const guard = cell + terrainCell + guardMargin;
  const depths = new Float32Array(n * n), waveAmp = new Float32Array(n * n);
  onProgress?.(0);
  for (let iz = 0; iz < n; iz++) {
    // PlaneGeometry writes float32 positions; sample exactly those coordinates.
    const z = Math.fround(-half + iz * cell);
    for (let ix = 0; ix < n; ix++) {
      const x = Math.fround(-half + ix * cell), index = iz * n + ix;
      depths[index] = sampleDepth(data, res, size, x, z);
      const boundaryDistance = Math.max(0, Math.min(half - Math.abs(x), half - Math.abs(z)));
      if (ix === 0 || iz === 0 || ix === segments || iz === segments || unsafeCount(field, x, z, guard)) continue;
      let amplitude = 1;
      if (rampWidth > 0 && unsafeCount(field, x, z, guard + rampWidth)) {
        let lo = guard, hi = guard + rampWidth;
        for (let k = 0; k < searchSteps; k++) {
          const mid = (lo + hi) * .5;
          if (unsafeCount(field, x, z, mid)) hi = mid; else lo = mid;
        }
        // lo is a lower bound on the distance, making rounding conservative.
        amplitude = smooth01((lo - guard) / rampWidth);
      }
      if (edgeFade > 0) amplitude *= smooth01(boundaryDistance / edgeFade);
      waveAmp[index] = amplitude;
    }
    if ((iz & 15) === 15 || iz === n - 1) onProgress?.((iz + 1) / n);
  }
  return { depths, waveAmp, guard };
}
