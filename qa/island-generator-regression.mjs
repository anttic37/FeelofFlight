// Dependency-free generator regression. Run with Node 22+ from any directory.
// Frozen terrain and layout fingerprints include the alpine strips and basin.
// Validate elevated water and bridge clearance separately at metre scale.
import {localPoint} from '../src/island-sites.js';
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
const BASELINE = {
  "1": {
    "count": 1979,
    "heights": "b759a8cd84bd7ce842e36ddfad4682c4bcb33d6733db9a7ab4c53f4402551f00",
    "weights": "df22b780b38dde624b9ab2ac90b4937bf23e45244edc3711543e15c3cfe90537",
    "colors": "0815c7362a45c395d917d6908b5fd53900e050d8e4ce9686da968eba38b38651",
    "surfaces": "032a58abddaec0125ccd0976b9f3a60106bdc7d0cf2833690eb0286c831fbf90",
    "layout": "372f37521fa68151faac913702e9b4e3d75d26d77cd34e2d8879d22d890cac98",
    "bounds": [
      -20,
      1026.8079833062238
    ],
    "strips": 4
  },
  "2": {
    "count": 1961,
    "heights": "42375046728417f2e59a93d129a5571e5e35dd2537601710857988a821ce48e4",
    "weights": "f945262267fbaa7aa9fc893b89585d57e198f6badb7c17e76793de6b02451224",
    "colors": "8f6e10e3663acbe77100d360fe8fd7574571b031fab510da55727c8330e8e883",
    "surfaces": "1101bbd2e51f27411e1a6a814e852b4439fdf4f382e110c537178aa9de3669e3",
    "layout": "0ddd49f362dd1513095191e3001f092ab313582277885c9c4752e028d2a15523",
    "bounds": [
      -25.420893187723035,
      1020.9001238854443
    ],
    "strips": 2
  },
  "1234": {
    "count": 1979,
    "heights": "c00a8373bf3a438065bf5e53e99a4acdd3c264c6ed5448260220f940c399515d",
    "weights": "b4186b45ab2ac1711e0e481281038aa691aa2caa7d30724869f4e72117baa66d",
    "colors": "2c8f8bfcb84f59f0862053b56f263613d9037dcd1c99e4d07290d27a40d7959c",
    "surfaces": "f54173bf4a41fb3765a51170de3a0c2bf109579b9c49559aea5c52f9d3ee0337",
    "layout": "a87ea9027c2b766b70d2d976969b1da181939082f18d4aee794836f142ab5270",
    "bounds": [
      -37.69112413979575,
      669.4642465174194
    ],
    "strips": 4
  },
  "4294967295": {
    "count": 1979,
    "heights": "71d5eb0fce97db1e9c9308b8698e192476e458ed60c341279a084d2d23e1b9be",
    "weights": "1b5286753a9f04752ddb24f5f26533a5b6f65f6aad680ec439b502fa077f2758",
    "colors": "3cf4f974f572e384761a7ec08345e89efdf72d17435bb4210d7572dc324847bc",
    "surfaces": "a44603c7923e77f40d2a448fe9c6e7cac62bffec015e29e45baf7dab3f0c3a8f",
    "layout": "7b00d9b1755482269926eef8dcc3af633fc6a3cf493ffc75d704424d3d8af278",
    "bounds": [
      -20,
      738.4542200827742
    ],
    "strips": 4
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
  const basin=core.BASIN;
  assert.ok(basin,'Missing reservoir');
  // The bridge is solid up to 9.8 m. The banks should meet both ends
  // just below the pavement, never breaking through it or tilting the lane.
  for(const {side,end} of basin.approaches){
    for(let i=68;i<=end-16;i++){
      let centre;
      for(const offset of [0,-6,6]){
        const p=localPoint(basin,side*i,180+offset);
        const h=core.heightAt(p.x,p.z)-basin.h;
        if(i<=127)assert.ok(h<9.8,'Terrain intersects bridge deck');
        if(i>=117&&i<=127)assert.ok(h>=9.6,'Gap at bridge abutment');
        if(!offset)centre=h;
        if(i>=117)assert.ok(Math.abs(h-centre)<.01,'Bridge approach cross slope');
      }
    }
  }
  for(const [v,level] of [[-90,0],[180,-46]]){
    const p=localPoint(basin,0,v);
    const s=core.surfaceAt(p.x,p.z);
    assert.equal(s.type,'water');
    assert.equal(s.h,basin.h+level);
    assert.ok(core.heightAt(p.x,p.z)<s.h);
  }
  for(const u of [-140,140]){
    const p=localPoint(basin,u,-110);
    assert.ok(core.heightAt(p.x,p.z)>basin.h,'Reservoir rim below water');
  }
  // Both basins must close inside their rendered footprints, with room for
  // a shallow shelf on each bank and dry abutments on the gorge.
  for(const [v,half,level] of [[-155,144,0],[-60,144,0],[90,66,-46],[180,66,-46]]){
    for(const side of [-1,1]){
      let shallows=0;
      for(let u=0;u<=half;u++){
        const p=localPoint(basin,side*u,v);
        const d=basin.h+level-core.heightAt(p.x,p.z);
        if(d>0&&d<2)shallows++;
        if(u===half)assert.ok(d<0,'Water plane ends outside the bank');
      }
      assert.ok(shallows>=4,'Missing shallow shelf');
    }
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
      assert.deepEqual(output, BASELINE[seed], `Seed ${seed} differs from the island baseline`);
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
