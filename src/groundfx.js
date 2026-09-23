import {assetGroundUniform} from './asset-ground.js';
import {woodlandUniform} from './woodland-coverage.js';
import {getTerrainSeed} from './heightcore.js';
import * as THREE from 'three';
import { getDetailTexture } from './grounddetail.js';
import { ATMO } from './atmosphere.js';
import { COAST_PALETTE } from './colorcore.js';

// Shared per-pixel ground detail for standard materials, injected via
// onBeforeCompile (same technique as the water shader): value-noise albedo
// mottle that fades in by view distance, procedural splat detail blended by
// slope, a bump derived from that same sample, plus large soft cloud-shadow
// blobs drifting +x. Those blobs are their own noise field, not a projection of
// the volumetric clouds overhead — they only have to agree on drift direction
// and rough scale, and at a glance they do.
// Vertex colors only vary per-vertex (5-40 m), which reads as airbrushed
// plastic up close — this layer is what makes low flight feel fast.
//
// Main-thread only (terrain.js / runways.js import it; the worker never does).

export const uGroundTime = { value: 0 };
const uDetailTex = { value: null };
// live-tunable so the bump can be A/B'd from the console without a reload —
// window.__ff exposes it as groundBump
// Restrained relief avoids a pebbled surface on grass in low, grazing flight.
// Rock keeps stronger relief through the per-material multiplier below.
export const uBumpScale = { value: 0.65 };

const NOISE_GLSL = `
uniform float uGroundTime;
uniform sampler2D uWoodlandCoverage;
uniform sampler2D uAssetGround;
uniform float uLandscapeSeed;
uniform sampler2D uDetailTex;
uniform float uBumpScale;
varying vec3 vGWPos;
varying vec3 vGWNrm;
float gnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Inigo Quilez's tile-breaking sample: two lookups at cell-hashed offsets,
// blended across the cell boundary. Gradients are passed in from the UNOFFSET
// coordinates, because the offsets make the derivatives discontinuous and the
// hardware would otherwise pick a different mip on each side of every cell.
vec3 gCellRand(vec2 c) {   // xy = uv offset, z = rotation
  return fract(sin(vec3(dot(c, vec2(127.1, 311.7)),
                        dot(c, vec2(269.5, 183.3)),
                        dot(c, vec2(419.2, 371.9)))) * 43758.5453);
}
// TWO THINGS THIS GETS RIGHT THAT THE FIRST VERSION DID NOT.
//
// 1. THE CELL MUST BE ABOUT THE SIZE OF THE REPEAT. It was one random patch per 60 m
//    against a texture that repeats every 16 m, so each randomised cell still contained
//    nearly four copies of the same tile side by side. Offsetting a cell does nothing
//    about repetition INSIDE that cell, and that residue is the crosshatch that was
//    still visible. Now ~18 m, so a cell holds about one copy.
//
// 2. OFFSET ALONE CANNOT BREAK A DIRECTIONAL MOTIF. A shifted copy of a woven pattern
//    is still the same weave running the same way, and the eye tracks direction far
//    more readily than phase. Each cell now gets its own ROTATION as well, which is
//    what actually destroys the grid. The gradients are rotated by the same matrix or
//    the hardware picks a mip for the unrotated footprint and the far field goes soft.
vec4 gNoTile(vec2 uv, vec2 ddx, vec2 ddy) {
  vec2 cell = uv * 0.9;                  // one random patch per ~18 m, near the repeat
  vec2 ic = floor(cell), fc = fract(cell);
  vec2 w = fc * fc * (3.0 - 2.0 * fc);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      vec2 o = vec2(float(i), float(j));
      float bw = mix(1.0 - w.x, w.x, o.x) * mix(1.0 - w.y, w.y, o.y);
      vec3 h = gCellRand(ic + o);
      float a = h.z * 6.2831853;
      float ca = cos(a), sa = sin(a);
      mat2 R = mat2(ca, -sa, sa, ca);
      acc += bw * textureGrad(uDetailTex, R * uv + h.xy, R * ddx, R * ddy);
      wsum += bw;
    }
  }
  return acc / max(wsum, 1e-4);
}`;

// pattern shifts toward -offset/scale: -(-0.0053)/0.0014 = +3.8 m/s eastward
const CLOUD_GLSL = `
vec2 gcp = vGWPos.xz * 0.0014 + uGroundTime * vec2(-0.0053, -0.0008);
float gcl = gnoise(gcp) * 0.62 + gnoise(gcp * 2.6 + 19.7) * 0.38;
diffuseColor.rgb *= 1.0 - 0.20 * smoothstep(0.58, 0.80, gcl);`;

// Fake decals are evaluated in the existing ground pass. They have no geometry,
// no depth offset, and stay fixed while quadtree cells stream and morph.
const STAMPS_GLSL = `
float gStampCover=0.0;
{
  vec2 p=vGWPos.xz/113.;
  vec2 cell=floor(p),local=fract(p)-.5;
  vec3 r=gCellRand(cell+uLandscapeSeed*.013);
  local+=(vec2(gnoise(vGWPos.xz*.045),gnoise(vGWPos.xz*.045+61.))-.5)*.12;
  float angle=r.z*6.283185;
  local=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*local;
  vec2 radius=vec2(.16+r.x*.15,.09+r.y*.10);
  float edgeNoise=gnoise(vGWPos.xz*.12+cell*.7);
  float edge=length(local/radius)+(edgeNoise-.5)*.85;
  float aa=max(fwidth(edge),.09);
  float stamp=1.-smoothstep(.85-aa,1.+aa,edge);
  float slope=1.-clamp(vGWNrm.y,0.,1.);
  float eligible=smoothstep(10.,22.,vGWPos.y)*(1.-smoothstep(350.,420.,vGWPos.y));
  eligible*=1.-smoothstep(.28,.45,slope);
  eligible*=1.-smoothstep(.5,.75,diffuseColor.b);
  float rock=smoothstep(.06,.22,slope);
  // Most cells remain untouched. Broad mineral patches and broken soil have
  // irregular edges, with fine grain filtered away when it is subpixel.
  stamp*=smoothstep(.40,.64,r.x)*eligible;
  float grain=gnoise(vGWPos.xz*.7+37.);
  grain=mix(grain,.5,smoothstep(1.,4.,length(fwidth(vGWPos.xz))));
  vec3 soil=vec3(.235,.185,.116),stone=vec3(.285,.277,.247);
  vec3 pigment=mix(soil,stone,rock)*(.85+grain*.3);
  gStampCover=stamp*.36;
  diffuseColor.rgb=mix(diffuseColor.rgb,pigment,gStampCover);
}
`;

const WOODLAND_GLSL = `
{
  vec2 uv=(vGWPos.xz+8192.)/16384.;
  vec2 woodland=texture2D(uWoodlandCoverage,uv).rg;
  float inside=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
  float floorCover=smoothstep(.025,.78,woodland.r)*inside*smoothstep(5.,11.,vGWPos.y);
  // Sparse crowns leave grass between them; overlapping crowns connect the
  // litter patches into a forest floor. No second biome-based forest tint.
  float litter=gnoise(vGWPos.xz*.17+8.);
  vec3 forestFloor=mix(vec3(.092,.104,.061),vec3(.145,.117,.076),litter);
  diffuseColor.rgb=mix(diffuseColor.rgb,forestFloor,floorCover*.78);
  diffuseColor.rgb*=1.-woodland.g*.15*inside*(1.-smoothstep(350.,1100.,length(vViewPosition)));
}
`;

const DETAIL_GLSL = `
{
  vec2 ggp = vGWPos.xz;
  float gdist = length(vViewPosition);
  float g2 = gnoise(ggp * 0.11 + 7.3);  // ~9 m mottle
  float g3 = gnoise(ggp * 0.019 + 3.1); // ~50 m patchwork
  float f2 = 1.0 - smoothstep(300.0, 2200.0, gdist);
  float f3 = 1.0 - smoothstep(1500.0, 9000.0, gdist);
  // Mid-scale ground cover survives from flying height, between the vertex
  // palette's broad regions and the close surface grain. Filter it by footprint.
  float footprint = max(length(dFdx(ggp)), length(dFdy(ggp)));
  float cover = gnoise(ggp * 0.046 + vec2(g3 * 2.5, g2 * 1.5));
  float coverFade = 1.0 - smoothstep(12.0, 45.0, footprint);
  float land = smoothstep(4.0, 14.0, vGWPos.y);
  float gm = (g2 - 0.5) * 0.16 * f2 + (g3 - 0.5) * 0.19 * f3
    + (cover - 0.5) * 0.30 * coverFade * f3 * land;
  // faint warm/cool lean only — stronger asymmetry read as moss blotches on sand
  diffuseColor.rgb *= 1.0 + vec3(gm * 1.07, gm, gm * 0.93);
}`;

// SPLAT DETAIL. One RGBA texture carries four materials' worth of light-and-dark
// (see grounddetail.js), so the blend is a single dot product instead of four
// texture reads. The weights come from slope, matching the bands colorcore bakes
// into the vertex colours, so the texture lands on the material it belongs to.
//
// ANTI-TILING, properly this time. The first attempt sampled two non-harmonic
// scales and combined them, on the theory that incommensurate periods would beat
// the repeat far enough out to hide it. They do not: the ground came out with a
// regular diamond crosshatch at the 16 m repeat, because two periodic functions
// combined are still periodic — you just get a longer period and a busier motif.
//
// This is Inigo Quilez's variant instead: hash each low-frequency cell to a
// random UV offset, sample twice with neighbouring cells' offsets, and blend
// across the boundary. The pattern still comes from one small texture, but the
// piece of it that lands on any given patch of ground is effectively random, so
// there is nothing to see repeating.
//
// It needs textureGrad. Offsetting the UVs makes their screen-space derivatives
// jump at every cell border, and the hardware picks the mip level from those
// derivatives — so with an ordinary sample you trade the tiling for a grid of
// mip seams. Passing the UNOFFSET gradients explicitly keeps the filtering
// continuous. WebGL2/GLSL3 has textureGrad natively; three's texture2D alias
// does not cover it, hence the direct call.
//
// gDet is deliberately declared at function scope, NOT inside a block: the
// normal perturbation below reads it, and recomputing it there would double the
// texture cost for nothing.
const SPLAT_GLSL = `
float gDet = 0.5;
float gDetFade = 0.0;
float gBumpFade = 0.0;
float gBumpMaterial = 1.0;
{
  float gsl = 1.0 - clamp(vGWNrm.y, 0.0, 1.0);
  float gdist = length(vViewPosition);
  // DISTANCE FADE. This used to run to 4.2 km, which is precisely where the
  // layer stops helping and starts hurting: past a few hundred metres one texel
  // is under a pixel, so the detail cannot resolve — all it can do is alias, and
  // any residue of the tiling is most legible out there where the ground is
  // compressed into a few rows of pixels. Gone by ~1.4 km, so the far field is
  // carried by the vertex colours and the aerial perspective, which is what
  // should be describing distance anyway.
  gDetFade = (1.0 - smoothstep(420.0, 1400.0, gdist)) * smoothstep(1.0, 5.0, vGWPos.y);
  // The bump gets its OWN, far shorter range. Derivative bump reads the screen-
  // space gradient of the detail, and when you look ACROSS ground rather than
  // down at it the two derivatives are wildly different scales, so the gradient
  // collapses onto one screen axis and the whole middle distance combs into
  // streaks. Close up the footprint is near-square and it behaves. Albedo has no
  // such problem, so it carries the texture out to the horizon and the bump only
  // adds the light response underfoot.
  gBumpFade = (1.0 - smoothstep(70.0, 320.0, gdist)) * smoothstep(1.0, 5.0, vGWPos.y);
  if (gDetFade > 0.002) {
    // A low-frequency WARP before the lookup. The cell-offset trick randomises
    // which piece of texture lands where, but its own cell lattice is still a
    // regular grid, and at a glance that grid is what was left of the tiling.
    // Bending the coordinates first means the lattice is no longer straight, so
    // there is no longer a regular anything to lock onto. gnoise is hashed from
    // world position and does not repeat at all over an island this size.
    vec2 gwp = vGWPos.xz;
    vec2 gwarp = vec2(gnoise(gwp * 0.0031 + 3.7), gnoise(gwp * 0.0031 + 19.1)) - 0.5;
    vec2 guv = (gwp + gwarp * 46.0) * 0.062;           // ~16 m per repeat
    vec2 gddx = dFdx(guv), gddy = dFdy(guv);
    vec4 gFine = gNoTile(guv, gddx, gddy);
    // Side projections keep cliff faces from stretching a top-down texture.
    // World-space blending keeps the texture fixed while terrain tiles stream.
    vec2 uvSideX = vGWPos.zy * 0.062, uvSideZ = vGWPos.xy * 0.062;
    vec2 dxSideX = dFdx(uvSideX), dySideX = dFdy(uvSideX);
    vec2 dxSideZ = dFdx(uvSideZ), dySideZ = dFdy(uvSideZ);
    float cliffMix = smoothstep(0.12, 0.40, gsl);
    if (cliffMix > 0.002) {
      vec3 axis = pow(abs(normalize(vGWNrm)), vec3(4.0));
      axis /= max(dot(axis, vec3(1.0)), 0.0001);
      vec4 sideX = gNoTile(uvSideX, dxSideX, dySideX);
      vec4 sideZ = gNoTile(uvSideZ, dxSideZ, dySideZ);
      gFine = mix(gFine, sideX * axis.x + gFine * axis.y + sideZ * axis.z, cliffMix);
    }
    // The macro tap MODULATES the grain rather than multiplying into it. A
    // product of two noise fields is just noisier noise — it was reading as
    // static. Using the far coarser tap as an amplitude instead gives the grain
    // somewhere to be thick and somewhere to thin out, which is what ground
    // cover actually does and what stops it looking like sandpaper.
    // The macro amplitude comes from NOISE, not from the texture. It used to be
    // a plain texture sample at a sixth of the frequency, on the reasoning that
    // low-frequency repetition would not be visible — it was: at that scale the
    // tile is ~94 m, and a regular 94 m modulation over open ground is exactly
    // the sort of thing the eye locks onto. gnoise is hash-based and aperiodic,
    // it costs less than a texture read, and it cannot tile by construction.
    float gMac = gnoise(gwp * 0.0125 + 5.3) * 0.65 + gnoise(gwp * 0.041 + 11.9) * 0.35;
    vec4 gMacro = vec4(gMac);
    vec4 gt = clamp(vec4(0.5) + (gFine - 0.5) * (0.45 + 1.5 * gMacro), 0.0, 1.0);
    // material weights: turf on the flats, dry scrub as it tips, scree, then rock
    float wRock  = smoothstep(0.20, 0.46, gsl);
    float wScree = smoothstep(0.09, 0.26, gsl) * (1.0 - wRock);
    float wDry   = smoothstep(0.02, 0.15, gsl) * (1.0 - wRock - wScree);
    float wGrass = max(0.0, 1.0 - wRock - wScree - wDry);
    vec4 gw = vec4(wGrass, wDry, wScree, wRock);
    gBumpMaterial = 0.65 + 0.70 * (wScree + wRock);
    gw /= max(0.0001, gw.x + gw.y + gw.z + gw.w);
    gDet = clamp(dot(gt, gw), 0.0, 1.0);
    // rock and scree hold their contrast; turf stays gentler or it reads as dirt
    float gAmp = 0.22 + 0.32 * (wScree + wRock);
    diffuseColor.rgb *= 1.0 + (gDet - 0.5) * gAmp * gDetFade * 2.0;
  }
}`;

// BUMP. The albedo modulation above says where the light and dark are; this
// makes them respond to the sun, which is the difference between a printed
// pattern and a surface. Mikkelsen's derivative bump (the same construction
// three's own bumpmap chunk uses) turns the screen-space gradient of a height
// scalar into a world-space surface gradient — no tangents, no extra samples.
//
// It PERTURBS the existing normal rather than replacing it, because the terrain
// material is flatShading: overwriting would silently smooth-shade the whole
// island and throw away the faceted look.
const BUMP_GLSL = `
if (gBumpFade > 0.002) {
  vec3 gPx = dFdx(vGWPos), gPz = dFdy(vGWPos);
  vec3 gNw = normalize(vGWNrm);
  vec3 gR1 = cross(gPz, gNw), gR2 = cross(gNw, gPx);
  float gDen = dot(gPx, gR1);
  if (abs(gDen) > 1e-8) {
    vec3 gGrad = (gR1 * dFdx(gDet) + gR2 * dFdy(gDet)) / gDen;
    vec3 gGradV = (viewMatrix * vec4(gGrad, 0.0)).xyz;
    normal = normalize(normal - gGradV * (uBumpScale * gBumpFade * gBumpMaterial));
  }
}
// SNOW LIGHTING RELAXATION — the shader half of the facet fix. Deep snow is a diffuser:
// its surface normal matters far less than on rock, because multiple scattering inside
// the pack launders the incident direction. Relaxing the lighting normal halfway toward
// world-up on snow pixels flattens the interpolated-normal facets that survive at
// LOD1/2 vertex pitch, at every distance, for ~9 ALU and no texture. The detector is
// palette-derived and verified in linear space: snow is the only ground whose blue
// channel is both high AND >= ~87% of green (cSnow b~0.91; the brightest sand and dune
// crest fail the ratio, sky never reaches this shader).
{
  float gSnow = smoothstep(0.55, 0.80, diffuseColor.b) * step(diffuseColor.g, diffuseColor.b * 1.15);
  if (gSnow > 0.01) {
    vec3 gUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    normal = normalize(mix(normal, gUpV, 0.5 * gSnow));
  }
}`;

// ?splat=0 turns the texture layer off — the A/B that tells you whether a change
// is the detail or the paint underneath it
const SPLAT_ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('splat') !== '0';

export function injectGroundFX(material, { detail = true, clouds = true, splat = detail, coast = false } = {}) {
  splat = splat && SPLAT_ON;
  material.customProgramCacheKey = () => `ground-assets1-${detail}-${clouds}-${splat}-${coast}`;
  if (splat && !uDetailTex.value) uDetailTex.value = getDetailTexture(null); // initGroundFX normally wins the race
  material.onBeforeCompile = (shader) => {
    // Assigning onBeforeCompile on the INSTANCE shadows the Material.prototype hook that
    // patchAerialPerspective installs, so the shared atmosphere uniforms have to be merged
    // here too. Without this the terrain compiles a fog chunk referencing uAtmSunDir that
    // nothing ever supplies — it reads as zero, and the ground alone stops responding to
    // the time of day while everything around it moves.
    Object.assign(shader.uniforms, ATMO);
    shader.uniforms.uGroundTime = uGroundTime;
    shader.uniforms.uWoodlandCoverage = woodlandUniform;
    shader.uniforms.uAssetGround = assetGroundUniform;
    shader.uniforms.uLandscapeSeed = {value:getTerrainSeed()%65536};
    shader.uniforms.uDetailTex = uDetailTex;
    shader.uniforms.uBumpScale = uBumpScale;
    if (coast) {
      for (const [name, key] of [['uCoastWet', 'wet'], ['uCoastDry', 'dry'], ['uCoastDeep', 'deep']]) {
        const c = COAST_PALETTE[key];
        shader.uniforms[name] = { value: new THREE.Color().setRGB(c.r, c.g, c.b) };
      }
      shader.vertexShader = 'attribute float coastShade;\nvarying float vCoastShade;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoastShade = coastShade;');
      shader.fragmentShader = 'uniform vec3 uCoastWet, uCoastDry, uCoastDeep;\nvarying float vCoastShade;\n' + shader.fragmentShader;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGWPos;\nvarying vec3 vGWNrm;')
      .replace('#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvGWNrm = normalize(mat3(modelMatrix) * objectNormal);')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvGWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>' + NOISE_GLSL)
      .replace('#include <color_fragment>',
        '#include <color_fragment>' + (coast ? COAST_GLSL + STAMPS_GLSL + WOODLAND_GLSL : '') + (detail ? DETAIL_GLSL : '') + (splat ? SPLAT_GLSL : '')
        + (coast ? ASSET_GLSL : '') + (clouds ? CLOUD_GLSL : ''));
    if (coast) shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.92,gStampCover);');
    if (splat) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + BUMP_GLSL);
    }
  };
}

// Paint the continuous rendered surface, not a narrow band sampled on the LOD
// lattice. This stays in the existing terrain material; no extra coastal mesh.
const COAST_GLSL = `
{
  float h = vGWPos.y;
  vec3 sand = mix(uCoastWet, uCoastDry, smoothstep(-.6,.7,h));
  sand = mix(sand,uCoastDeep,smoothstep(2.5,13.,-h)*.75);
  if (h < -.15) {
    // Existing shelf geometry supplies shoals; patches reveal the seabed through transmission.
    vec2 bedUV = vGWPos.xz*.035;
    bedUV += vec2(gnoise(bedUV*.67+17.),gnoise(bedUV*.67-29.))*1.8;
    float seabedPatch = gnoise(bedUV)*.65+gnoise(bedUV*2.7+8.)*.35;
    float rock = smoothstep(.48,.76,seabedPatch)*smoothstep(.8,4.,-h);
    vec3 seabed = mix(sand*1.13,vec3(.115,.14,.125),rock*.48);
    float grain = gnoise(vGWPos.xz*.7);
    float filterWidth = max(length(dFdx(vGWPos.xz)),length(dFdy(vGWPos.xz)));
    seabed *= 1.+(grain-.5)*.16*(1.-smoothstep(.6,3.,filterWidth));
    sand = mix(sand,seabed,smoothstep(.15,1.,-h));
  }
  float shade = mix(1.,vCoastShade,smoothstep(-2.,3.,h));
  sand *= vec3(shade,shade*.985,shade*.955);
  diffuseColor.rgb = mix(sand,diffuseColor.rgb,smoothstep(3.2,9.,h));
}
`;

// The texture wants the renderer only for its anisotropy cap, and the materials
// are built before anyone has a reason to pass one down — so let terrain.js hand
// it over once at startup instead of threading it through every call site.
//
// DEFERRED PAST FIRST PAINT. Baking the detail texture synchronously here cost ~200 ms of
// the boot. Instead we set a neutral 1x1 placeholder immediately — flat gray 128, against
// which the splat term resolves to *1 (a mathematical no-op, not a wrong look) and the
// derivative bump is 0 — so materials compile with a complete texture and no sync bake
// fires (injectGroundFX's fallback only bakes when uDetailTex.value is null). Two frames
// after first paint we bake the real texture and drop it onto the SAME uniform object, so
// every terrain/runway material picks it up with no recompile. The splat layer only acts
// within ~1.4 km and fades in over a frame or two — invisible behind the prep curtain.
export function initGroundFX(renderer) {
  const ph = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, THREE.RGBAFormat);
  ph.wrapS = ph.wrapT = THREE.RepeatWrapping;
  ph.minFilter = ph.magFilter = THREE.LinearFilter;
  ph.generateMipmaps = false;
  ph.needsUpdate = true;
  uDetailTex.value = ph;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    uDetailTex.value = getDetailTexture(renderer);
  }));
}


// Same ground pass and lighting as the landscape, with no decal geometry.
const ASSET_GLSL = `
{
 vec2 assetUV=(vGWPos.xz+8192.)/16384.;
 float inside=step(0.,assetUV.x)*step(assetUV.x,1.)*step(0.,assetUV.y)*step(assetUV.y,1.);
 float wear=texture2D(uAssetGround,assetUV).r*inside*smoothstep(2.,5.,vGWPos.y);
 if(wear>.001){
 float grain=gnoise(vGWPos.xz*.8);
 grain=mix(grain,.5,smoothstep(.7,3.,length(fwidth(vGWPos.xz))));
 vec3 gravel=mix(vec3(.225,.208,.171),vec3(.32,.30,.258),grain);
 float contact=smoothstep(.73,1.,wear);
 diffuseColor.rgb=mix(diffuseColor.rgb,gravel,smoothstep(.05,.52,wear)*.86);
 diffuseColor.rgb*=1.-contact*.24;
 }
}
`;
