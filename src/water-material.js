import * as THREE from 'three';
import { SKY, SUN_DIR, SURFACE_TINT } from './atmosphere.js';
import { WATER_SIZE } from './coastcore.js';
import { CLOUD_SHADOW } from './cloudshadow.js';

// One radiance model: absorption + Fresnel sky + a rough sun reflection.
// BasicMaterial supplies Three's output/tone-mapping plumbing, without adding
// a second, flat-normal standard-material light response to the animated sea.
export function createWaterMaterial() {
  const uniforms = {
    uExposureTex: { value: null }, uExposureOn: { value: 0 },
    uTime: { value: 0 }, uWaveMix: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uZenith: { value: SKY.zenith.clone() }, uHorizon: { value: SKY.horizon.clone() },
    uHaze: { value: SKY.haze.clone() }, uGlow: { value: SKY.glow.clone() },
    uSunHalo: { value: 1 }, uSurfaceTint: { value: SURFACE_TINT },
    uShoreTex: { value: null }, uShoreOn: { value: 0 },
    uShoreSize: { value: WATER_SIZE }, uShoreRes: { value: 2 },
  };
  for (const name of ['uCsMap', 'uCsTileM', 'uCsOrigin', 'uCsBase', 'uCsBar', 'uCsSoft', 'uCsStrength']) {
    uniforms[name] = CLOUD_SHADOW[name];
  }
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true });
  material.name = 'Ocean / absorption and filtered reflection';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform float uTime, uWaveMix;
attribute float shoreDepth, waveAmp;
varying float vShoreDepth;
varying vec3 vWorldPos;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vShoreDepth = shoreDepth;
float wDamp = waveAmp * uWaveMix;
transformed.y += wDamp * (sin(position.x * .042 + uTime * .9) * .34
  + sin((position.x * .7 + position.z * .8) * .038 - uTime * 1.25) * .26
  + sin(position.z * .031 + uTime * .65) * .18);
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WATER_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + WATER_COLOR);
  };
  material.customProgramCacheKey = () => 'ocean-radiance-3';
  return { material, uniforms };
}

const WATER_GLSL = `
uniform float uTime, uShoreOn, uShoreSize, uShoreRes, uSunHalo;
uniform sampler2D uShoreTex, uExposureTex;
uniform float uExposureOn;
uniform sampler2D uCsMap;
uniform vec2 uCsOrigin;
uniform float uCsTileM, uCsBase, uCsBar, uCsSoft, uCsStrength;
uniform vec3 uSunDir, uZenith, uHorizon, uHaze, uGlow, uSurfaceTint;
varying float vShoreDepth;
varying vec3 vWorldPos;

// Match the depth field's terrain triangles, including the half-float nodes.
float ffCoastDepth(vec2 p) {
  if (uShoreOn < .5) return vShoreDepth;
  float cells = uShoreRes - 1.;
  vec2 grid = clamp((p / uShoreSize + .5) * cells, vec2(0.), vec2(cells));
  vec2 base = min(floor(grid), vec2(cells - 1.)), f = grid - base;
  vec2 uv = (base + .5) / uShoreRes, e = vec2(1. / uShoreRes, 0.);
  float b = texture2D(uShoreTex, uv + e).r;
  float c = texture2D(uShoreTex, uv + e.yx).r;
  if (f.x + f.y <= 1.) {
    float a = texture2D(uShoreTex, uv).r;
    return a + (b-a)*f.x + (c-a)*f.y;
  }
  float d = texture2D(uShoreTex, uv+e+e.yx).r;
  return d + (c-d)*(1.-f.x) + (b-d)*(1.-f.y);
}
float oceanHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float oceanNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(oceanHash(i),oceanHash(i+vec2(1,0)),f.x),
    mix(oceanHash(i+vec2(0,1)),oceanHash(i+vec2(1,1)),f.x),f.y);
}
// Analytical derivative: four corner samples, no finite-difference lookups.
vec2 oceanSlope(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 w = f*f*f*(f*(f*6.-15.)+10.);
  vec2 dw = 30.*f*f*(f-1.)*(f-1.);
  float a = oceanHash(i), b = oceanHash(i+vec2(1,0));
  float c = oceanHash(i+vec2(0,1)), d = oceanHash(i+vec2(1,1));
  return dw * vec2(mix(b-a,d-c,w.y), mix(c-a,d-b,w.x));
}
vec3 oceanSky(vec3 d) {
  float up = clamp(d.y,0.,1.), mu = max(dot(d,uSunDir),0.);
  vec3 c = mix(uHorizon,uZenith,pow(up,.42));
  c = mix(c,uHaze,pow(1.-up,7.)*.9);
  return c + uGlow*(pow(mu,3.)*.10*uSunHalo + pow(mu,26.)*.55);
}
`;

const WATER_COLOR = `
vec2 p = vWorldPos.xz;
float signedDepth = ffCoastDepth(p) + vWorldPos.y;
if (signedDepth <= 0.) discard;
float depth = max(signedDepth,0.);
vec3 V = normalize(cameraPosition-vWorldPos);
float distanceToEye = length(cameraPosition-vWorldPos);
float footprint = max(length(dFdx(p)),length(dFdy(p)));
vec2 exposureUV = p/uShoreSize+.5;
float exposure = uExposureOn > .5 ? texture2D(uExposureTex,exposureUV).r : 1.;
// Blend to open sea before the texture boundary, including the far sheet.
exposure = mix(exposure,1.,smoothstep(.46,.5,max(abs(exposureUV.x-.5),abs(exposureUV.y-.5))));
float windPatch = oceanNoise(p*.0023-vec2(.8,.6)*uTime*.002);
float wind = mix(.48,1.35,windPatch)*mix(.32,1.,exposure);
// Broad swell and low-amplitude, non-directionally-stretched capillary detail.
// Each octave fades by pixel footprint, so the horizon cannot turn into glitter.
vec2 slope = vec2(.01428*cos(p.x*.042+uTime*.9), .00558*cos(p.y*.031+uTime*.65));
slope += vec2(.006916,.007904)*cos(dot(p,vec2(.0266,.0304))-uTime*1.25);
mat2 turn = mat2(.8,.6,-.6,.8);
slope += oceanSlope(p*.025+vec2(uTime*.018,uTime*.007)) * .09
  * (1.-smoothstep(12.,65.,footprint));
slope += transpose(turn)*oceanSlope(turn*p*.12+vec2(-uTime*.055,uTime*.021)) * .055
  * (1.-smoothstep(2.,15.,footprint));
slope += oceanSlope(p*.52+vec2(uTime*.11,-uTime*.063)) * .024
  * (1.-smoothstep(.5,3.5,footprint));
slope *= mix(.28,1.,smoothstep(0.,6.,depth))*wind;
vec3 N = normalize(vec3(-slope.x,1.,-slope.y));
float NoV = max(dot(N,V),.001);
float fresnel = .0204 + .9796*pow(1.-NoV,5.);
vec3 R = reflect(-V,N);
// Rough reflection averages a little toward the horizon; all light remains linear.
vec3 reflected = mix(oceanSky(vec3(R.x,abs(R.y),R.z)),oceanSky(vec3(R.x,.12,R.z)),.12);
vec3 body = mix(vec3(.035,.24,.19),vec3(.014,.12,.17),smoothstep(1.,16.,depth));
body = mix(body,vec3(.006,.040,.075),1.-exp(-max(depth-12.,0.)*.023));
body *= mix(.94,1.04,windPatch);
body *= uSurfaceTint;
// Transmission follows distance through the water, with a clearer coastal shelf.
// Snell's law bounds the underwater path even when viewed near the horizon.
float underwaterCos = sqrt(1.-(1.-NoV*NoV)/(1.333*1.333));
float transmission = exp(-depth*mix(.055,.085,exposure)/underwaterCos)
  * (1.-smoothstep(8.,20.,depth));
float opacity = 1.-(1.-fresnel)*transmission;
vec3 radiance = body*(1.-fresnel)*(1.-transmission) + reflected*fresnel;

vec3 L = normalize(uSunDir), H = normalize(V+L);
float NoL = max(dot(N,L),0.), NoH = max(dot(N,H),0.), VoH = max(dot(V,H),0.);
float roughness = mix(.095,.19,clamp(wind*.72,0.,1.)) + .065*smoothstep(2.,35.,footprint);
float a2 = pow(roughness,4.);
float denominator = NoH*NoH*(a2-1.)+1.;
float distribution = a2 / max(3.14159265*denominator*denominator,.000001);
float k = roughness*roughness*.5;
float visibility = 1. / max((NoV*(1.-k)+k)*(NoL*(1.-k)+k),.0001);
float sunFresnel = .0204 + .9796*pow(1.-VoH,5.);
vec2 cloudPoint = p + L.xz * max(0.,uCsBase-vWorldPos.y) / max(L.y,.08);
float cloudCover = texture2D(uCsMap,uCsOrigin+cloudPoint*vec2(1.,-1.)/uCsTileM).r;
float sunlight = 1.-uCsStrength*smoothstep(uCsBar-uCsSoft,uCsBar+uCsSoft,cloudCover);
// Modest ambient response makes cloud shadows visible away from sun glints.
radiance *= mix(.78,1.,sunlight);
radiance += uSurfaceTint * min(8.,distribution*visibility*sunFresnel*.25*NoL)
  * smoothstep(-.03,.08,L.y) * sunlight;

// Shallow breakers only; offshore periodic crests produced visible parallel stripes.
float breaking = smoothstep(.3,.85,depth)*(1.-smoothstep(1.4,3.2,depth));
float fragments = oceanNoise(p*.065+vec2(-uTime*.08,uTime*.03));
float breakers = breaking*smoothstep(.57,.78,fragments)
  * smoothstep(.45,.9,sin(depth*3.2-uTime*1.6+windPatch*8.))*mix(.12,.48,exposure);
float foam = clamp(breakers*(1.-smoothstep(5.,22.,footprint)),0.,.5);
radiance = mix(radiance,vec3(.62,.69,.68)*uSurfaceTint*mix(.8,1.,sunlight),foam);
opacity = mix(opacity,1.,foam);
// A transparent contact; depth and terrain remain the only coast boundary.
float coverage = smoothstep(0.,.18,depth);
float haze = smoothstep(2200.,19000.,distanceToEye);
// Straight-alpha blending supplies the visible seabed. Divide by opacity so
// blending does not dim the reflection a second time in clear shallow water.
diffuseColor.a = coverage * mix(opacity,1.,haze);
diffuseColor.rgb = mix(radiance,oceanSky(vec3(-V.x,.035,-V.z)),haze)
  / max(mix(opacity,1.,haze),.0001);
diffuseColor.a *= 1.-smoothstep(20000.,28000.,distanceToEye);
`;

