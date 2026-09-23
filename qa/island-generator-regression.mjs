// Dependency-free generator regression. Run with Node 22+ from any directory.
// Height/paint/surface digests reflect the continuous coastal profile.
// Runway-layout and biome digests remain unchanged from the previous generator.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const SELF = fileURLToPath(import.meta.url);
const DEFAULT_SRC = resolve(dirname(SELF), '../src');
const SEEDS = [1, 2, 1234, 4294967295];
const ANCHORS = ['HILLS_C', 'DESERT_C', 'FOREST_C', 'MTN_A', 'MTN_B', 'PEAK'];
// Populated from the pre-cleanup generator; no retired generator is needed to run tests.
const BASELINE = {
  "1": {
    "count": 1979,
    "heights": "ceb60e116cf64996aca11ed01928ff160131d0a8d458cf1cca22be5a1cf1975b",
    "weights": "df22b780b38dde624b9ab2ac90b4937bf23e45244edc3711543e15c3cfe90537",
    "colors": "e91951e8f5f6f58f5222ac88732ea4eb32b08c229e0cc56c5b91517afb22d146",
    "surfaces": "3fee25f105f54f704f0f29735887909a3f2eb17549c934e5309731c50a665339",
    "layout": "372f37521fa68151faac913702e9b4e3d75d26d77cd34e2d8879d22d890cac98",
    "bounds": [
      -20,
      1026.8079833062238
    ],
    "strips": 4
  },
  "2": {
    "count": 1979,
    "heights": "9fe163e30199c70c8699a7a07cd537fc387d2f21e30e2775ab7864942679be27",
    "weights": "cfa9d48af1972d89518bf4d30c1219e4cee6a7e13b7561384759ecd27dce257f",
    "colors": "350be74c6c01aa6d46d671c0e06880b0d9ab6ca48bc6ddd3e13ff8089de5f010",
    "surfaces": "30d5b59ad284ff39c51bfa1af61cedb4a2948123dfd08f1a48d8e645385d27ef",
    "layout": "619ba1b2c29a521759fdc1acd95c27cf41f729c9c6fd6754d1f90f4eb55be127",
    "bounds": [
      -25.420893187723035,
      1020.9001238854443
    ],
    "strips": 4
  },
  "1234": {
    "count": 1979,
    "heights": "5e345e52bff91dd35896a6718adfbff7c1e9cbc34cdf83fe746cd8d5e8023dee",
    "weights": "045f52173ddde45abc111e1987fdebe7976f82331f610a4f9ca1a3d58809ebb8",
    "colors": "39747d2956d0940aa5d67276ed769070e38c80c97efdbed8c229aba19376994b",
    "surfaces": "74573835836df5400f2b9b1c41d45240509ccd4b49a44002039858e717d01418",
    "layout": "2eac9dd18b3990d01f6b301d8cf8eec91c97cbd094bf934a0910b721a21ceb41",
    "bounds": [
      -37.69112413979575,
      669.4642465174194
    ],
    "strips": 4
  },
  "4294967295": {
    "count": 2006,
    "heights": "1379bb7d77c2084acccb6afcb0a6bd16094e4169296cd1f54054553d6896808b",
    "weights": "f39586845ded91a8731f3a7b3bda067859faa54a02b75254c5e8f2661e4e8f57",
    "colors": "e180754b3ec8e8d9641cfc054f3b3e114f6d66deec3d3b01f3cc1e278d5e84f8",
    "surfaces": "41e7758d6baeb77c949113dd28fadb9b8c9a77a2186bd613009d2668c23a9e66",
    "layout": "d56e4e4f5a1c002a8ab81989ba4e1e7e0bdc3e3ffbe9d38125309a28398bdff4",
    "bounds": [
      -20,
      738.4542200827742
    ],
    "strips": 7
  }
};

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));

function samplePoints(core) {
  const points = [];
  for (let z = -8000; z <= 8000; z += 400) {
    for (let x = -8000; x <= 8000; x += 400) points.push([x, z]);
  }
  let state = 0x720fe21;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < 256; i++) points.push([random() * 16000 - 8000, random() * 16000 - 8000]);
  for (const runway of core.RUNWAYS) {
    for (const dz of [-90, 0, 90]) for (const dx of [-90, 0, 90]) {
      points.push([runway.x + dx, runway.z + dz]);
    }
  }
  for (const name of ANCHORS) points.push([core[name].x, core[name].z]);
  return points;
}

function snapshot(core, colors, seed, initialize = true) {
  if (initialize) core.setTerrainSeed(seed);
  assert.equal(core.getTerrainSeed(), seed >>> 0);
  const points = samplePoints(core);
  const heights = [], weights = [], paint = [], surfaces = [];
  for (const [x, z] of points) {
    const height = core.heightAt(x, z);
    assert(Number.isFinite(height), `Non-finite height at seed ${seed}: ${x},${z}`);
    heights.push(height);
    core.biomeWeights(x, z);
    const weight = [core._wH, core._wD, core._wF, core._wM];
    assert(weight.every(Number.isFinite), `Invalid biome weights for seed ${seed}`);
    weights.push(weight);
    for (const normalY of [0.2, 0.65, 1]) {
      const color = [0, 0, 0];
      colors.terrainColor(x, z, height, normalY, color);
      assert(color.every(Number.isFinite), `Invalid color for seed ${seed}`);
      paint.push(color);
    }
    surfaces.push(clone(core.surfaceAt(x, z)));
  }
  const runways = clone(core.RUNWAYS);
  assert(runways.length > 0, `No generated runways for seed ${seed}`);
  for (const runway of runways) {
    assert(Number.isFinite(runway.x) && Number.isFinite(runway.z));
    assert.equal(core.surfaceAt(runway.x, runway.z).type, 'runway');
  }
  const layout = {
    anchors: Object.fromEntries(ANCHORS.map(name => [name, clone(core[name])])),
    runways,
    island: clone(core.islandInfo()),
  };
  return {
    count: points.length,
    heights: hash(heights),
    weights: hash(weights),
    colors: hash(paint),
    surfaces: hash(surfaces),
    layout: hash(layout),
    bounds: [Math.min(...heights), Math.max(...heights)],
    strips: runways.length,
  };
}

async function importCore(src) {
  return [
    await import(pathToFileURL(resolve(src, 'heightcore.js')).href),
    await import(pathToFileURL(resolve(src, 'colorcore.js')).href),
  ];
}

async function isolated(src, seed, initialize = true) {
  return new Promise((resolveResult, reject) => {
    const worker = new Worker(SELF, { workerData: { src, seed, initialize } });
    worker.once('message', resolveResult);
    worker.once('error', reject);
    worker.once('exit', code => { if (code !== 0) reject(new Error(`Worker exited ${code}`)); });
  });
}

if (!isMainThread) {
  const [core, colors] = await importCore(workerData.src);
  parentPort.postMessage(snapshot(core, colors, workerData.seed, workerData.initialize));
} else {
  const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
  const src = resolve(arg('src') || DEFAULT_SRC);
  const [core, colors] = await importCore(src);
  if (process.argv.includes('--capture')) {
    const captures = {};
    for (const seed of SEEDS) captures[seed] = snapshot(core, colors, seed);
    console.log(JSON.stringify(captures, null, 2));
  } else {
    assert.equal(Object.keys(BASELINE).length, SEEDS.length, 'Missing frozen baseline digests');
    const initial = snapshot(core, colors, 0, false);
    const zero = snapshot(core, colors, 0);
    assert.deepEqual(initial, zero, 'Default module state must be the generated seed-zero island');
    for (const seed of SEEDS) {
      const output = snapshot(core, colors, seed);
      assert.deepEqual(output, BASELINE[seed], `Seed ${seed} differs from the continuous-coast baseline`);
      assert.deepEqual(await isolated(src, seed), output, `Worker differs at seed ${seed}`);
      assert.deepEqual(snapshot(core, colors, 0), zero, `Seed ${seed} leaked state into seed zero`);
      assert.deepEqual(snapshot(core, colors, seed), output, `Seed ${seed} is not deterministic`);
    }
    assert.deepEqual(await isolated(src, 0, false), zero, 'Uninitialized worker differs from main thread');
    assert.deepEqual(await isolated(src, 0), zero, 'Explicit seed-zero worker differs from main thread');
    const distinctLayouts = new Set([zero.layout, ...Object.values(BASELINE).map(item => item.layout)]);
    assert.equal(distinctLayouts.size, SEEDS.length + 1, 'Seed zero must be its own generated layout');
    for (const file of ['heightcore.js', 'colorcore.js']) {
      const source = await readFile(resolve(src, file), 'utf8');
      assert(!/restoreClassicLayout|\bCLASSIC_|\bGEN_ON\b|SEED\s*===\s*0/.test(source), `${file} retains a retired generator branch`);
    }
    for (const name of ['CANYON_PATH', 'TRIBS', 'canyonLocate', 'tribLocate', 'pathPoint', 'cWf', 'cWr', 'washOff']) {
      assert(!(name in core), `Retired feature export remains: ${name}`);
    }
    console.log(JSON.stringify({
      pass: true,
      verifiedSeeds: SEEDS,
      samplesPerSeed: Object.fromEntries(SEEDS.map(seed => [seed, BASELINE[seed].count])),
      seedZero: { samples: zero.count, bounds: zero.bounds, strips: zero.strips },
      checks: ['heights', 'biomes', 'colors', 'surface types', 'runways and anchors', 'seed transitions', 'default initialization', 'worker parity', 'retired exports'],
    }, null, 2));
  }
}
