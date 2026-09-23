import { sampleDepth } from './coastcore.js';

// Bake fetch once in the coast worker, rather than tracing land per fragment.
// The prevailing wind travels towards (+.8,+.6); upwind land shelters the sea.
export function bakeOceanExposure(field, res = 256) {
  const data = new Uint8Array(res * res), half = field.size / 2;
  for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) {
    const px = ((x + .5) / res - .5) * field.size;
    const pz = ((z + .5) / res - .5) * field.size;
    let exposure = 0;
    for (const [dx, dz, weight] of [[.8,.6,.5],[1,0,.25],[.28,.96,.25]]) {
      let fetch = 1;
      for (const distance of [90,220,480,950]) {
        const sx = px - dx * distance, sz = pz - dz * distance;
        if (Math.abs(sx) < half && Math.abs(sz) < half &&
            sampleDepth(field.data, field.res, field.size, sx, sz) <= 0) {
          fetch = Math.min(fetch, distance / 1100);
        }
      }
      exposure += fetch * weight;
    }
    data[z * res + x] = Math.round(255 * exposure);
  }
  return { data, res };
}
