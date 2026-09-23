import { setTerrainSeed } from './heightcore.js';
import { bakeOwnedTile } from './terrain-bake.js';
self.onmessage = ({ data }) => {
  if (data.type === 'seed') { setTerrainSeed(data.seed); return; }
  try {
    const result = bakeOwnedTile(data.tile, data.res);
    self.postMessage({ id: data.id, ...result }, Object.values(result).map(a => a.buffer));
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.stack || error) });
  }
};
