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
    "count": 1997,
    "heights": "25c5431eda73afe9a59c842db73051e62b138b61f545858a64126965547208e2",
    "weights": "9571006c324de2d356318b3e78ffb23c257ad0049de817a471ae4332d9475c53",
    "colors": "118b75c012db27dacdcd3c225a8eae74bee1d9818ab18aa5781d6234c4e6472f",
    "surfaces": "368ba41041fc2df447e92ca1b8ce99fe1a28fda33affcd5e190129c96b32ccbd",
    "layout": "d837ae19729f66b9c35eb14f9126fe80534e3ba5d9068077ab83cf7dc04551be",
    "bounds": [
      -20,
      1026.8079833062238
    ],
    "strips": 6
  },
  "2": {
    "count": 1979,
    "heights": "c98a25b5eb8abde28eb4ae2db1d1db04892f73096023025a0bbad4b5469585ac",
    "weights": "ddc81527a61ba9f2abe3582225ea92fe79fb7e8427036c5b9c134fbf552ebb4f",
    "colors": "b6d350ee8c10da07c7bf2caaf3ce57a9520fc71b6392631212bdd45ebbfbfc69",
    "surfaces": "461e1d746d0896dfe29a35594e147320698407ceea23ba5971ba960f811add60",
    "layout": "62a39f470c30841672af70dd7bffc2dd4dbc0c44b50065e9ce1d9a03679213b2",
    "bounds": [
      -25.420893187723035,
      1020.9001238854443
    ],
    "strips": 4
  },
  "1234": {
    "count": 1997,
    "heights": "dc30f52861477129bf0373bb5978860cea7bd84e0bfe700eb583b79c4bfac271",
    "weights": "02d502e52d7da05cc3d55277b83d2dd641bd0e6878eeeb6c42e4e81be8b573d7",
    "colors": "50553b1266bed419ef34a08a674a56b0fa139f49b947fb8a3360020d769b40e6",
    "surfaces": "1ecf4b312cf1daee17c8ba67be1c16bbebf1ff5de040fff7462470d336157e41",
    "layout": "bd8ce8664a290a0050252eab45bf1d8d18acaf5e60999cbde24aa46490eacfb9",
    "bounds": [
      -37.69112413979575,
      669.4642465174194
    ],
    "strips": 6
  },
  "4294967295": {
    "count": 1997,
    "heights": "d0ff50a669c25676d774fa000c6b09240a41f219ae29f4006ac64c725d18a63f",
    "weights": "7f3cd8564e0de6485fad4b784db96f60a64533c62e47bb24352c8f3a8169dc0f",
    "colors": "384c9669f6032d5c25b0b7029854a04bde5809d337c45041212d5ebe982c1d44",
    "surfaces": "1e6cccc110de3ed9579a9830bb6eebae5ab29a6bf406f41c66642d206b873236",
    "layout": "59d419abfed48a44468585ba3f451bc0a07b6559ed660042b318f7e2a10c8d4b",
    "bounds": [
      -20,
      738.4542200827742
    ],
    "strips": 6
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
