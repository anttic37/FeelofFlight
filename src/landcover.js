import { seededNoise2 as noise, smooth, biomeWeights, _wF, _wD, runwayInfluence, nearCorridor } from './heightcore.js';

// World-anchored habitat and meadow regions. Habitat controls tree generation;
// woodland floor coverage is derived from accepted tree positions, not habitat.
export function landcoverAt(x,z,h,normalY,out) {
  biomeWeights(x,z);
  const warp=noise(x*.0018+13,z*.0018+73)-.5;
  const district=noise(x*.0027+warp*.65,z*.0019+31);
  const edge=noise(x*.009+53,z*.009-21);
  const forestRegion=smooth(.43,.64,district*.8+edge*.2);
  const habitable=smooth(6,20,h)*(1-smooth(330,405,h))*smooth(.79,.94,normalY);
  const woodland=forestRegion*Math.min(1,.22+_wF*1.3)*(1-_wD)*habitable;
  // A clear habitat threshold creates woodland groups and genuinely open land,
  // instead of sprinkling occasional trees over every vaguely suitable slope.
  out.forest=smooth(.28,.74,woodland);
  if(out.forest>0&&(runwayInfluence(x,z)>.015||nearCorridor(x,z)))out.forest=0;
  out.meadow=(1-smooth(.32,.53,district))*habitable*(1-_wD)*(.55+.45*edge);
  out.dry=smooth(.57,.74,noise(x*.0041+92,z*.0034+7))*(1-out.forest)*habitable;
  return out;
}
