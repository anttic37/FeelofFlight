// Pure worker imports only: import maps do not apply here.
import { bakeOceanExposure } from './ocean-exposure.js';
import { heightAt, setTerrainSeed } from './heightcore.js';
import {
  WATER_SIZE, WATER_SEG, FINE_RES, MAX_TERRAIN_CELL,
  bakeCoastField, buildWaveAttributes,
} from './coastcore.js';

self.onmessage = ({ data: request }) => {
  if (request.type === 'seed') { setTerrainSeed(request.seed); return; }
  const size = request.size ?? WATER_SIZE, res = request.res ?? FINE_RES;
  const segments = request.segments ?? WATER_SEG, terrainCell = request.terrainCell ?? MAX_TERRAIN_CELL;
  const started = performance.now();
  const progress = stage => value => self.postMessage({ type: 'progress', stage, progress: value });
  try {
    if (request.coarseFirst !== false) {
      const coarseRes = Math.round(size / 40) + 1;
      const coarse = bakeCoastField({ size, res: coarseRes, heightAt, buildIntegral: false, onProgress: progress('coarse') });
      self.postMessage({ type: 'coast-coarse', data: coarse.data, size, res: coarse.res, cell: coarse.cell,
        fine: false }, [coarse.data.buffer]);
    }
    const field = bakeCoastField({ size, res, heightAt, onProgress: progress('fine') });
    const attributes = buildWaveAttributes(field, { segments, terrainCell, onProgress: progress('wave-support') });
    // The ~43 MB integral is temporary worker memory and never reaches the page.
    const unsafeNodes = field.unsafeIntegral[field.unsafeIntegral.length - 1];
    field.unsafeIntegral = null;
    const exposure = bakeOceanExposure(field);
    self.postMessage({ exposure: exposure.data, exposureRes: exposure.res, type: 'coast-ready', data: field.data, size, res, cell: field.cell,
      fine: true, segments, depths: attributes.depths, waveAmp: attributes.waveAmp, guard: attributes.guard,
      unsafeNodes, elapsedMs: performance.now() - started },
    [exposure.data.buffer, field.data.buffer, attributes.depths.buffer, attributes.waveAmp.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error?.stack || error), elapsedMs: performance.now() - started });
  }
};
