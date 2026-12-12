import {FIELD_GLSL} from './fields.js';
import {fieldsUniform,assetGroundUniform} from './asset-ground.js';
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
uniform sampler2D uFields;
${FIELD_GLSL}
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
  float floorCover=smoothstep(.015,.68,woodland.r)*inside*smoothstep(5.,11.,vGWPos.y);
  // Sparse crowns leave grass between them; overlapping crowns connect the
  // litter patches into a forest floor. No second biome-based forest tint.
  float litter=gnoise(vGWPos.xz*.17+8.);
  vec3 forestFloor=mix(vec3(.045,.079,.031),vec3(.14,.109,.054),litter);
  float remote=smoothstep(780.,1600.,length(vViewPosition));
  forestFloor=mix(forestFloor,vec3(.058,.096,.043)*(.78+.46*litter),remote);
  diffuseColor.rgb=mix(diffuseColor.rgb,forestFloor,floorCover*.86);
  diffuseColor.rgb*=1.-woodland.g*.47*inside;
}
`;

// Farmland, saturated soil and alpine rock use one packed tile attribute.
// The terrain remains the only depth surface, including the wet patches.
const DISTRICTS_GLSL = `
float gWet=0.;
vec2 assetUV=(vGWPos.xz+8192.)/16384.;
float wear=texture2D(uAssetGround,assetUV).r*smoothstep(2.,5.,vGWPos.y);
{
  vec2 p=vGWPos.xz;
  float h=vGWPos.y;
  float pixel=max(length(dFdx(vGWPos)),length(dFdy(vGWPos)));
  float nearDetail=1.-smoothstep(2.,11.,pixel);
  float relief=vLandMasks.a;
  if(vLandMasks.r>.015){
    vec2 farms=texture2D(uFields,assetUV).rg;
    float border,crop,along,turn;
    fieldParcel(p,h,uLandscapeSeed,border,crop,along,turn);
    vec3 stubble=vec3(.39,.273,.097);
    vec3 pasture=vec3(.108,.199,.061);
    vec3 soil=vec3(.205,.129,.072);
    vec3 field=mix(pasture,vec3(.236,.279,.087),smoothstep(.1,.49,crop));
    field=mix(field,stubble,smoothstep(.50,.68,crop));
    field=mix(field,soil,smoothstep(.82,.93,crop));
    float bloomCrop=smoothstep(.22,.31,crop)*(1.-smoothstep(.35,.43,crop));
    field=mix(field,vec3(.46,.395,.067),bloomCrop*(.73+.24*gnoise(p*.043)));
    float aa=clamp(pixel*.6,.35,9.);
    float clump=gnoise(p*.121);
    float headland=smoothstep(3.,10.,border);
    float rows=sin(along*.79)*.061+sin(along*1.58)*.021;
    float wheel=abs(abs(mod(along+12.,24.)-12.)-.94);
    float tracks=(1.-smoothstep(.15,.43+aa,wheel))*(1.-smoothstep(.32,1.55,pixel));
    field*=1.+headland*(rows*(1.-smoothstep(1.,3.7,pixel))-.13*tracks)*smoothstep(.08,.38,crop);
    float margin=border+(clump-.5)*1.7;
    float ditch=(1.-smoothstep(.18,.7+aa,margin))*nearDetail;
    float verge=1.-smoothstep(.55,3.8+aa,margin);
    float bank=verge*(1.-smoothstep(3.,10.,pixel));
    field=mix(field,vec3(.105,.156,.048)*(.71+.63*clump),bank*.83);
    field*=1.-ditch*(.14+.24*turn);
    float paddock=smoothstep(.15,.66,farms.g);
    field=mix(field,vec3(.125,.206,.067)*(.82+.34*clump),paddock);
    float cultivated=smoothstep(.06,.68,farms.r+(turn-.5)*.23);
    float cropMask=smoothstep(.145,.75,vLandMasks.r)*smoothstep(.952,.989,vGWNrm.y)
                  *(1.-smoothstep(.025,.205,wear));
    // Outlying plots return to meadow while the more sheltered valleys are tilled.
    cropMask*=.13+.87*cultivated;
    diffuseColor.rgb=mix(diffuseColor.rgb,field,cropMask*.8);
    gWet=ditch*cropMask*.29*(1.-paddock);
  }
  if(vLandMasks.g>.015){
    vec2 warp=vec2(gnoise(p*.022+21.),gnoise(p*.017+9.));
    float pools=gnoise(p*vec2(.011,.022)+warp*.87);
    float reed=gnoise(p*.117+warp)*nearDetail+.5*(1.-nearDetail);
    float saturation=pools*.64+warp.x*.22+reed*.14+relief*.14;
    float wetland=smoothstep(.18,.84,vLandMasks.g+(reed-.5)*.24+(warp.y-.5)*.31)
                 *smoothstep(.015,.16,vLandMasks.g);
    float pool=smoothstep(.64,.77,saturation)*smoothstep(.991,.999,vGWNrm.y);
    vec3 peat=mix(vec3(.216,.165,.051),vec3(.051,.094,.035),smoothstep(.25,.65,saturation));
    peat*=.68+.62*reed;
    vec3 water=mix(vec3(.019,.046,.039),vec3(.057,.118,.128),pools);
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(peat,water,pool),wetland*.94);
    gWet=max(gWet,wetland*(.23+.77*pool));
  }
  if(h>295.){
    // Striations cut across the contour, with dark gullies under snow lips.
    float alpine=smoothstep(295.,450.,h);
    vec2 face=p+vec2(.14,-.11)*h;
    vec2 warp=vec2(gnoise(face*.014),gnoise(face*.022+17.));
    float folds=gnoise(face*vec2(.057,.026)+warp*1.68);
    float chips=gnoise(face*.105+warp*1.95);
    float broken=(chips-.5)*(1.-smoothstep(1.7,6.2,pixel));
    float seam=1.-smoothstep(.14,.49,folds+broken*.2);
    float loose=broken*.69+(folds-.5)*.68;
    float pack=vLandMasks.b;
    float drift=pack+(warp.x-.5)*.36+loose*.33+(relief-.5)*.17;
    float snow=smoothstep(.32,.68,drift);
    float crag=smoothstep(.096,.38,1.-vGWNrm.y+(seam-.36)*.055+loose*.13);
    snow*=1.-crag*(.57+.32*seam);
    vec3 granite=mix(vec3(.071,.077,.089),vec3(.243,.217,.18),warp.y);
    float strata=gnoise(vec2(dot(p,vec2(.024,-.017)),h*.087+.012*p.x+folds*1.3+warp.x*1.9));
    // Broad broken ledges on a tilted vertical projection. Keep their edges
    // several pixels wide, even at grazing angles.
    float joint=gnoise(vec2(dot(p,vec2(.047,.036))+warp.x*1.6,h*.022-folds*.44));
    float ledge=smoothstep(.32,.65,strata+.37*(joint-.5));
    // Keep snow in pockets between shelves instead of blurring across the cliff.
    float fissure=(1.-smoothstep(.06,.27,abs(joint-.44)))*nearDetail;
    snow*=1.-crag*(.16+.48*fissure)*(.9-.65*ledge);
    granite*=1.-fissure*.22;
    granite*=(1.+loose*.31+((ledge-.5)*.37+(joint-.5)*.43)*nearDetail)*(1.-seam*.34*nearDetail);
    vec3 ice=mix(vec3(.49,.633,.773),vec3(.865,.901,.94),smoothstep(.25,1.,drift));
    ice*=1.+loose*.13-.105*relief-.065*seam-.08*crag;
    float amount=alpine*max(smoothstep(.035,.34,pack),crag);
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(granite,ice,snow),amount*.84);
  }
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
  // Sun-baked ridges, greener pockets and cool exposed stone. Break up
  // rock faces in elevation space so the grain follows the landform.
  float incline=1.-clamp(vGWNrm.y,0.,1.);
  float snow=smoothstep(.43,.75,diffuseColor.b);
  float grass=land*(1.-smoothstep(.06,.21,incline))*(1.-snow);
  float dry=smoothstep(.26,.76,g3*.52+cover*.28+g2*.20);
  vec3 meadow=mix(vec3(.64,.89,.76),vec3(1.09,1.015,.82),dry);
  diffuseColor.rgb*=mix(vec3(1.),meadow,grass*f3*.86);
  float stone=land*smoothstep(.09,.29,incline+(cover-.5)*.11)*(1.-snow);
  float beds=gnoise(vec2(dot(ggp,vec2(.036,.023)),vGWPos.y*.105+g3*2.+g2*.43+ggp.x*.016));
  float fissure=1.-smoothstep(.13,.41,beds);
  vec3 rock=mix(vec3(.082,.092,.098),vec3(.31,.28,.224),g3*.45+cover*.55);
  rock*=1.+((beds-.5)*.38-fissure*.17)*f2*(1.-smoothstep(2.,7.,footprint));
  diffuseColor.rgb=mix(diffuseColor.rgb,rock,stone*.74*f3);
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
  gBumpFade *= 1.-.94*gWet;
  gDetFade *= 1.-.88*gWet;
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
    // Fine thatch at wheel height. Mip filtering removes the individual
    // flecks long before the larger patches of vegetation disappear.
    float thatch=(1.-smoothstep(22.,135.,gdist))*(1.-gWet)*(1.-smoothstep(.03,.13,gsl));
    if(thatch>.001){
      mat2 angle=mat2(.8,.6,-.6,.8);
      vec2 size=vec2(8.,13.);
      vec3 blades=textureGrad(uDetailTex,guv*size+gFine.rg*.12,gddx*size,gddy*size).rgb-.5;
      vec3 tips=textureGrad(uDetailTex,angle*guv*10.7,angle*gddx*10.7,angle*gddy*10.7).rgb-.5;
      float tuft=mix(dot(blades,vec3(.3,.4,.32)),dot(tips,vec3(.4,.37,.31)),gFine.g);
      diffuseColor.rgb*=1.+thatch*tuft;
    }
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
    gBumpMaterial = mix(.49,.135,smoothstep(.04,.21,gsl));
    gw /= max(0.0001, gw.x + gw.y + gw.z + gw.w);
    gDet = clamp(dot(gt, gw), 0.0, 1.0);
    // rock and scree hold their contrast; turf stays gentler or it reads as dirt
    float gAmp = mix(.21,.125,smoothstep(.04,.22,gsl)) * (1.-.78*smoothstep(.45,.82,diffuseColor.b));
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
    float edgeFilter=1.-smoothstep(.045,.29,max(length(gPx),length(gPz)));
    normal = normalize(normal - clamp(gGradV,vec3(-.72),vec3(.72)) * (uBumpScale * gBumpFade * gBumpMaterial * edgeFilter));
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

const RUNWAY_GLSL = `
{
  vec2 stripUV=vec2(vMapUv.x,vMapUv.y/24.);
  float zone=1.-smoothstep(.045,.26,abs(abs(stripUV.y-.5)-.32));
  float track=abs(stripUV.x-.5)+.009*(gnoise(vGWPos.xz*.08)-.5);
  float rubber=1.-smoothstep(.008,.066,abs(track-.068));
  float streak=gnoise(stripUV*vec2(165.,24.));
  float patches=gnoise(vGWPos.xz*.28)*.11+gnoise(vGWPos.xz*.036)*.17;
  diffuseColor.rgb*=.86+patches-rubber*(.09+.52*zone)*(.32+.68*streak);
}
`;

export function injectGroundFX(material, { detail = true, clouds = true, splat = detail, coast = false, runway=false } = {}) {
  splat = splat && SPLAT_ON;
  material.customProgramCacheKey = () => `ground-assets2-${detail}-${clouds}-${splat}-${coast}-${runway}`;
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
    shader.uniforms.uFields=fieldsUniform;
    shader.uniforms.uAssetGround = assetGroundUniform;
    shader.uniforms.uLandscapeSeed = {value:getTerrainSeed()%65536};
    shader.uniforms.uDetailTex = uDetailTex;
    shader.uniforms.uBumpScale = uBumpScale;
    if (coast) {
      for (const [name, key] of [['uCoastWet', 'wet'], ['uCoastDry', 'dry'], ['uCoastDeep', 'deep']]) {
        const c = COAST_PALETTE[key];
        shader.uniforms[name] = { value: new THREE.Color().setRGB(c.r, c.g, c.b) };
      }
      shader.vertexShader = 'attribute float coastShade; attribute vec4 landMasks; varying vec4 vLandMasks; varying float vCoastShade;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoastShade = coastShade; vLandMasks = landMasks;');
      shader.fragmentShader = 'uniform vec3 uCoastWet, uCoastDry, uCoastDeep; varying vec4 vLandMasks; varying float vCoastShade;\n' + shader.fragmentShader;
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
        '#include <color_fragment>' + (coast ? COAST_GLSL + STAMPS_GLSL : '') + (detail ? DETAIL_GLSL : '') + (coast ? DISTRICTS_GLSL + WOODLAND_GLSL : '\nfloat gWet=0.;\n') + (splat ? SPLAT_GLSL : '')
        + (coast ? ASSET_GLSL : '') + (runway ? RUNWAY_GLSL : '') + (clouds ? CLOUD_GLSL : ''));
    if (coast) shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(roughnessFactor,.92,gStampCover),.19,gWet);');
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
  float dunes=gnoise(vGWPos.xz*.016)+.35*gnoise(vGWPos.xz*.093);
  float margin=(dunes-.68)*5.-smoothstep(.06,.25,1.-vGWNrm.y)*2.5;
  sand*=.88+.16*dunes;
  diffuseColor.rgb = mix(sand,diffuseColor.rgb,smoothstep(1.3,9.+margin,h));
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
 if(wear>.001){
 gWet*=1.-smoothstep(.06,.32,wear);
 float grain=gnoise(vGWPos.xz*.8);
 grain=mix(grain,.5,smoothstep(.7,3.,length(fwidth(vGWPos.xz))));
 vec3 gravel=mix(vec3(.197,.153,.106),vec3(.295,.251,.19),grain);
 float contact=smoothstep(.73,1.,wear);
 diffuseColor.rgb=mix(diffuseColor.rgb,gravel,smoothstep(.11,.47,wear)*.89);
 diffuseColor.rgb*=1.-contact*.24;
 }
}
`;
