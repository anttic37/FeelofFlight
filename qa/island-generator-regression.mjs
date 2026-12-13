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
    "count": 1988,
    "heights": "c916419617da22bf741b3a1b7477763895772bc65df5f68c3b56c7c7735fd41a",
    "weights": "ac0f871750f12bff696a7f3a1818753b54147f03651d54355d39774631e405eb",
    "colors": "95e4669dbe428ae49a4fdc64113c20d72dd4202255d714c04ee2e35ffbfe102e",
    "surfaces": "6d8994c2f8901dcbd027456798b8906b891deb6aa414238dd8ad70c72b827534",
    "layout": "806bb8e3dc94e97fcd0eaf1bc65039f45514917feabf850f7d10960ee4748c88",
    "bounds": [
      -20,
      1026.8079833062238
    ],
    "strips": 5
  },
  "2": {
    "count": 1988,
    "heights": "175726ba1a881bda4ea17c55c54c3adb6e29e6a1cf4da928c782dd9b83e22def",
    "weights": "c6e5013c91a3a4a6c707c4581a8216430e67560f9b652bc051af127252419cd4",
    "colors": "dee3cb2ff28c4acc05e093fb1d229c2dd5ea31150adab493bc4ab7e4a0295997",
    "surfaces": "2da7b2f65b39a94a372e6920832165872a9f704e6760d2f6a94afd943b532cde",
    "layout": "ca41599c9d16ae9b1422c9515615c993b48b869fd4715593d4831390d2163231",
    "bounds": [
      -25.420893187723035,
      1020.9001238854443
    ],
    "strips": 5
  },
  "1234": {
    "count": 1979,
    "heights": "27b2d2e84684648e8a2f6c32b188d68ae3f5fc143e75a3775f8a4c4a467d3917",
    "weights": "045f52173ddde45abc111e1987fdebe7976f82331f610a4f9ca1a3d58809ebb8",
    "colors": "c600dbb8a0da1b6dfe352056dc25834f19f77413af4273bb4ccc5bb57c5d13a4",
    "surfaces": "a067ad6e09e8cb37d10ebc7f4c527c7861d6ddd93ee573dfae39ab8d3e4f5ea5",
    "layout": "2eac9dd18b3990d01f6b301d8cf8eec91c97cbd094bf934a0910b721a21ceb41",
    "bounds": [
      -37.69112413979575,
      669.4642465174194
    ],
    "strips": 4
  },
  "4294967295": {
    "count": 2006,
    "heights": "b64bbd17852c4c6c13c1d4163da1102c670857c5431e093abab9b27fbe417d0b",
    "weights": "f39586845ded91a8731f3a7b3bda067859faa54a02b75254c5e8f2661e4e8f57",
    "colors": "a2ba5e8b97c10b18cfe905aaf00fa78689362dc798f47a555be3e01a8183e63b",
    "surfaces": "3b9b8232d477e59f2a6f72ce4999aad60e7bf2762deade3c7cf4a4719aef0c15",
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
