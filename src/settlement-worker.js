import {setTerrainSeed} from './heightcore.js';
import {planSettlements} from './settlement-plan.js';

self.onmessage=({data})=>{
  setTerrainSeed(data.seed);
  self.postMessage(planSettlements(data.obstacles,data.tracks));
};
