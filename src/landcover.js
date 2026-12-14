import {localAxes} from './island-sites.js';
import { BASIN,seededNoise2 as noise, smooth, biomeWeights, _wF, _wD, RUNWAYS, runwayInfluence, nearCorridor } from './heightcore.js';

// This same broken belt drives the terrain colour and the 3D vegetation.
export function heathAt(x,z){
  const bend=noise(x*.0046+31,z*.0051-37)-.5;
  return .69*noise(x*.011+19+bend,z*.015+6+.64*bend)+.31*noise(x*.026-16,z*.021+37);
}
// World-anchored habitat and meadow regions. Habitat controls tree generation;
// woodland floor coverage is derived from accepted tree positions, not habitat.
export function landcoverAt(x,z,h,normalY,out) {
  biomeWeights(x,z);
  const warp=noise(x*.0018+13,z*.0018+73)-.5;
  const district=noise(x*.0027+warp*.65,z*.0019+31);
  const edge=noise(x*.009+53,z*.009-21);
  const forestRegion=smooth(.43,.64,district*.8+edge*.2);
  const habitable=smooth(6,20,h)*(1-smooth(330,405,h))*smooth(.79,.94,normalY);
  // Small satellite groves on sheltered grassy slopes outside the main forest.
  const fringe=smooth(.56,.78,district*.64+edge*.36);
  const woodland=forestRegion*Math.min(1,.22+_wF*1.3+fringe*.36)*(1-_wD)*habitable;
  // A clear habitat threshold creates woodland groups and genuinely open land,
  // instead of sprinkling occasional trees over every vaguely suitable slope.
  out.forest=smooth(.28,.74,woodland);
  if(out.forest>0&&(runwayInfluence(x,z)>.015||nearCorridor(x,z)))out.forest=0;
  out.meadow=(1-smooth(.32,.53,district))*habitable*(1-_wD)*(.55+.45*edge);
  out.dry=smooth(.57,.74,noise(x*.0041+92,z*.0034+7))*(1-out.forest)*habitable;
  // Shared by the tile baker and the vegetation worker. The masks describe
  // whole districts. Narrow banks and crop rows are resolved per pixel.
  out.farm=out.marsh=out.oldGrowth=0;
  if(out.forest>.12){
    out.oldGrowth=smooth(.12,.78,out.forest)*smooth(.28,.67,noise(x*.002+71,z*.002+21));
  }
  if(h>4 && h<260 && normalY>.953){
    const open=(1-smooth(.02,.35,out.forest))*(1-_wD)*(1-smooth(.015,.68,runwayInfluence(x,z)));
    const wet=noise(x*.0015+13.8,z*.0017+81.4);
    out.marsh=open*smooth(4,11,h)*(1-smooth(30,86,h))*smooth(.989,.999,normalY)
      *smooth(.34,.62,wet*.8+edge*.2);
    // Keep the entire graded verge dry. Feather beyond its rectangular edge.
    if(out.marsh>0)for(const r of RUNWAYS){
      const dx=x-r.x,dz=z-r.z;
      const across=dx*r._c-dz*r._s;
      const beyond=Math.max(0,Math.abs(dx*r._s+dz*r._c)-r.length*.5);
      const buffer=r.width*.5+r.m+30+warp*55+edge*32;
      out.marsh*=smooth(buffer,buffer+135,Math.sqrt(across*across+beyond*beyond));
    }
    out.farm=open*smooth(12,31,h)*(1-smooth(150,260,h))*smooth(.953,.994,normalY)
      *smooth(.16,.53,1-district*.83-warp*.28)*(1-smooth(.05,.46,out.marsh));
  }
  if(BASIN&&Math.abs(x-BASIN.x)<480&&Math.abs(z-BASIN.z)<480){
    const {u,v}=localAxes(BASIN,x,z);
    const outside=smooth(136,220,Math.max(Math.abs(u),Math.abs(v-30)*.49));
    out.farm*=outside;out.marsh*=outside;
  }
  return out;
}
