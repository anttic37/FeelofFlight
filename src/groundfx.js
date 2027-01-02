import {craterUniforms,craterGLSL,craterPaint,craterNormals} from './craters.js';
import {rotorFX,washGLSL} from './water-disturbance.js';
import {FIELD_GLSL} from './fields.js';
import {stoneUniform,stoneGLSL} from './stone-beds.js';
import {fieldsUniform,assetGroundUniform,assetPagesUniform,assetPageSize} from './asset-ground.js';
import {woodlandUniform,forestUniforms,forestFadeGLSL} from './woodland-coverage.js';
import {runwayPaint,runwayGLSL} from './runway-paint.js';
import {getTerrainSeed,BASIN,RUNWAYS} from './heightcore.js';
import * as THREE from 'three';
import { terrainDetail, loadGroundDetail } from './grounddetail.js';
import { ATMO } from './atmosphere.js';
import { crashUniforms, SCAR_GLSL } from './ground-fire.js';
import { COAST_PALETTE } from './colorcore.js';

// Shared per-pixel ground detail for standard materials, injected via
// onBeforeCompile (same technique as the water shader): value-noise albedo
// mottle that fades in by view distance, generated material textures blended
// by surface coverage and a bump derived from the same sample. Shadows on the terrain
// and runways come from the same weather projection as all other objects.
// Vertex colors only vary per-vertex (5-40 m), which reads as airbrushed
// plastic up close — this layer is what makes low flight feel fast.
//
// Main-thread only (terrain.js / runways.js import it; the worker never does).

export { uGroundTime } from './cloudshadow.js';

const uSeabed = { value: null };
// live-tunable so the bump can be A/B'd from the console without a reload —
// window.__ff exposes it as groundBump
// Restrained relief avoids a pebbled surface on grass in low, grazing flight.
// Rock keeps stronger relief through the per-material multiplier below.
export const uBumpScale = { value: 0.65 };

const NOISE_GLSL = `
uniform sampler2D uWoodlandCoverage;
uniform sampler2D uStoneBed;
uniform sampler2D uForestMap;
${washGLSL}
uniform float uForestMix;
${forestFadeGLSL}
uniform sampler2D uScars;
uniform vec3 uScarFrame;
uniform vec4 uBurn[3];
uniform sampler2D uAssetGround;
uniform sampler2D uAssetPages;
uniform sampler2D uFields;
uniform vec4 uBasinFrame;
uniform float uLakeHeight;
${FIELD_GLSL}
uniform float uLandscapeSeed;
uniform highp sampler2DArray uDetailTex;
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
vec3 gCellRand(vec2 c) {   // xy = uv offset, z = rotation
  return fract(sin(vec3(dot(c, vec2(127.1, 311.7)),
                        dot(c, vec2(269.5, 183.3)),
                        dot(c, vec2(419.2, 371.9)))) * 43758.5453);
}
// Sample three overlapping discs centred on the vertices of a triangular grid.
// Each crop fits inside the image, so even non-matching image edges stay hidden.
// World derivatives are taken before branching. Random offsets never affect mip choice.
vec4 terrainSample(vec2 p, vec2 dx, vec2 dy, float layer, float spacing) {
  vec2 uv = p/spacing;
  vec2 grid = vec2(uv.x-.57735027*uv.y,1.15470054*uv.y);
  vec2 a = floor(grid), f = grid-a;
  float upper = step(1.,f.x+f.y);
  vec2 corner[3] = vec2[3](a+upper,a+vec2(1.,0.),a+vec2(0.,1.));
  vec3 w = vec3(abs(1.-f.x-f.y),abs(f-upper));
  w *= w;
  w *= inversesqrt(dot(w,w));
  vec4 sum = vec4(0.);
  for (int i=0; i<3; i++) {
    vec2 k = corner[i];
    vec2 center = vec2(k.x+.5*k.y,.8660254*k.y);
    vec3 hash = gCellRand(k + layer*31.);
    // The farm coordinates already follow the parcel. Preserve furrow direction.
    float angle = layer > 1.5 ? 0. : hash.z*6.2831853;
    mat2 R = mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
    R /= spacing*(2.5+.55*hash.x);
    vec2 st = .5+(hash.xy-.5)*.16+R*((uv-center)*spacing);
    sum += w[i]*(textureGrad(uDetailTex,vec3(st,layer),R*dx,R*dy)-128./255.);
  }
  return sum;
}`;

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
float gForest=0.;
{
  vec2 uv=(vGWPos.xz+8192.)/16384.;
  vec2 woodland=texture2D(uWoodlandCoverage,uv).rg;
  float inside=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
  float heightMask=inside*smoothstep(6.,17.,vGWPos.y)*(1.-smoothstep(325.,405.,vGWPos.y));
  float local=smoothstep(.015,.68,woodland.r)*inside*smoothstep(5.,11.,vGWPos.y);
  float range=forestRange(vGWPos);
  float detailWeight=forestReady(vGWPos.xz)*(1.-smoothstep(900.,1430.,range));
  float stand=texture2D(uForestMap,uv).r*heightMask*smoothstep(.81,.945,vGWNrm.y);
  stand*=1.-smoothstep(.015,.17,wear);
  float patchTone=gnoise(vGWPos.xz*.052+43.)-.5;
  float distant=smoothstep(.02,.94,stand+min(stand*3.,1.)*.46*patchTone)*uForestMix;
  gForest=mix(distant,local,detailWeight);
  float grainFade=1.-smoothstep(3.,11.,length(fwidth(vGWPos.xz)));
  float litter=mix(.5,gnoise(vGWPos.xz*.17+8.),grainFade);
  vec3 forestFloor=mix(vec3(.036,.064,.026),vec3(.107,.093,.045),litter);
  float remote=smoothstep(670.,1250.,range);
  forestFloor=mix(forestFloor,vec3(.041,.074,.035)*(.87+.26*litter),remote);
  // Match the projected size of the fading crowns with stable world-space
  // speckle. The remote layer has no dependence on previously visited tiles.
  float sunlit=smoothstep(.18,.83,litter+.48*patchTone);
  vec3 canopy=mix(vec3(.018,.038,.026),vec3(.113,.164,.065),sunlit);
  float crowns=.88+.16*patchTone-.17*(sunlit-.5);
  vec3 farColour=mix(diffuseColor.rgb,canopy,distant*crowns);
  vec3 nearColour=mix(diffuseColor.rgb,forestFloor,local*.92)*(1.-woodland.g*.47*inside);
  diffuseColor.rgb=mix(farColour,nearColour,detailWeight);
}
`;

// Farmland, saturated soil and alpine rock use one packed tile attribute.
// The terrain remains the only depth surface, including the wet patches.
const DISTRICTS_GLSL = `
float gWet=0., gField=0., gSoil=0., gMarsh=0., gCrag=0., gSnowCover=0., gBeach=0.;
vec2 gRows=vec2(0.),gRowDx=vec2(0.),gRowDy=vec2(0.);
vec2 assetUV=(vGWPos.xz+8192.)/16384.;
vec4 districtMap=texture2D(uFields,assetUV);
const float pageSize=${assetPageSize}.;
vec3 pageData=floor(texture2D(uAssetPages,assetUV).rgb*255.+.5);
vec2 page=pageData.rg;
int airfield=int(pageData.b);
vec2 blockUV=page*(pageSize+2.)+1.+mod(vGWPos.xz,pageSize);
float wear=0.;
if(page.x+page.y>0.&&max(abs(vGWPos.x),abs(vGWPos.z))<8192.)
  wear=textureLod(uAssetGround,blockUV/vec2(textureSize(uAssetGround,0)),0.).r*smoothstep(2.,5.,vGWPos.y);
float roadCover=0.,paving=0.;
{
  vec2 p=vGWPos.xz;
  float h=vGWPos.y;
  float pixel=max(length(dFdx(vGWPos)),length(dFdy(vGWPos)));
  float nearDetail=1.-smoothstep(2.,11.,pixel);
  float relief=vLandMasks.a;
  mat2 farmAxes=mat2(.847,.532,-.532,.847);
  vec2 farmDx=farmAxes*dFdx(p),farmDy=farmAxes*dFdy(p);
  if(vLandMasks.r>.015){
    vec2 farms=districtMap.rg;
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
    float cultivated=smoothstep(.22,.74,farms.r+(clump-.5)*.07+(turn-.5)*.08);
    float cropMask=smoothstep(.145,.75,vLandMasks.r)*smoothstep(.974,.992,vGWNrm.y)
                  *(1.-smoothstep(.025,.205,wear));
    // Outlying plots return to meadow while the more sheltered valleys are tilled.
    cropMask*=cultivated;
    gField=cropMask*headland*(1.-paddock)*smoothstep(.07,.22,crop);
    gSoil=smoothstep(.82,.93,crop);
    bool across=turn>=.52;
    gRows=vec2(along,across?(farmAxes*p).x:(farmAxes*p).y);
    gRowDx=across?farmDx.yx:farmDx;
    gRowDy=across?farmDy.yx:farmDy;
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
    gMarsh=wetland*(1.-pool);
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
    float aspect=clamp(.45+dot(vGWNrm.xz,vec2(.73,-.51)),0.,1.);
    float shelfEdge=nearDetail*crag*ledge*(1.-ledge)*4.;
    granite*=mix(vec3(.79,.89,1.),vec3(1.13,1.04,.91),aspect);
    granite*=1.-fissure*.31+shelfEdge*(.25-.36*joint);
    snow=clamp(snow+(1.-snow)*snow*(.65-aspect-.51*fissure+.39*ledge),0.,1.);
    granite*=(1.+loose*.31+((ledge-.5)*.37+(joint-.5)*.43)*nearDetail)*(1.-seam*.34*nearDetail);
    vec3 ice=mix(vec3(.49,.633,.773),vec3(.865,.901,.94),smoothstep(.25,1.,drift));
    ice*=1.+loose*.13-.105*relief-.065*seam-.08*crag;
    ice*=mix(vec3(.69,.82,.96),vec3(1.04,1.01,1.),smoothstep(.07,.68,aspect+.25*ledge-.18*seam));
    float amount=alpine*max(smoothstep(.035,.34,pack),crag);
    gCrag=crag*alpine;
    gSnowCover=snow*amount;
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(granite,ice,snow),amount*.84);
  }
}
`;

// Radially weighted gradients on triangles. Bilinear value noise leaves
// straight rows of extrema that are particularly visible through clear water.
const SEABED_GLSL = `
uniform sampler2D uSeabed;
float bedNoise(vec2 p) {
  const float skew = .366025404, unskew = .211324865;
  vec2 cell = floor(p + dot(p,vec2(skew)));
  vec2 a = p - cell + dot(cell,vec2(unskew));
  vec2 side = a.x > a.y ? vec2(1.,0.) : vec2(0.,1.);
  vec2 b = a - side + unskew, c = a - 1. + 2.*unskew;

  // Hash all three corners using integer coordinates, even far from the origin.
  uvec2 base = uvec2(ivec2(cell));
  uvec3 x = base.x + uvec3(0u,uint(side.x),1u);
  uvec3 y = base.y + uvec3(0u,uint(side.y),1u);
  uvec3 bits = (x * 0x9e3779b1u) ^ (y * 0x85ebca77u);
  bits = (bits ^ (bits >> 16u)) * 0x7feb352du;
  bits = (bits ^ (bits >> 15u)) * 0x846ca68bu;
  vec3 angle = vec3(bits >> 16u) * (6.2831853/65536.);
  vec3 slope = cos(angle)*vec3(a.x,b.x,c.x) + sin(angle)*vec3(a.y,b.y,c.y);
  vec3 w = max(vec3(.5) - vec3(dot(a,a),dot(b,b),dot(c,c)),0.);
  w *= w;
  return 96.*dot(w*w,slope);
}

// Three overlapping crops, each centred on a triangle vertex. The largest
// possible crop radius is 10 m inside a 27 m image, so no edge ever wraps.
vec3 bedSediment(vec2 p, vec2 dx, vec2 dy) {
  vec2 uv = p/10.;
  vec2 grid = vec2(uv.x-.57735027*uv.y,1.15470054*uv.y);
  vec2 a = floor(grid), f = grid-a;
  float upper = step(1.,f.x+f.y);
  vec2 corner[3] = vec2[3](a+upper,a+vec2(1.,0.),a+vec2(0.,1.));
  vec3 weight = vec3(abs(1.-f.x-f.y),abs(f-upper));
  weight *= weight;
  weight /= dot(weight,vec3(1.));
  vec3 sampleColor = vec3(0.);
  for (int i=0;i<3;i++) {
    vec2 k = corner[i];
    vec2 offset = uv - vec2(k.x+.5*k.y,.8660254*k.y);
    vec3 hash = gCellRand(k);
    float angle = hash.z*6.2831853;
    mat2 R = mat2(cos(angle),sin(angle),-sin(angle),cos(angle)) / (25.+4.*hash.x);
    sampleColor += weight[i]*textureGrad(uSeabed,.5+(hash.xy-.5)*.12+R*(offset*10.),R*dx,R*dy).rgb;
  }
  // The image supplies relative contrast. Keep the existing depth palette.
  return (sampleColor - vec3(.723,.638,.525))*inversesqrt(dot(weight,weight));
}

vec3 bedColor(vec3 sand, vec2 p, float depth, vec2 dx, vec2 dy) {
  float footprint = max(length(dx),length(dy));
  // Broad shoals bend the smaller deposits. Each scale has its own bearing.
  mat2 turn = mat2(.8,.6,-.6,.8);
  vec2 drift = vec2(bedNoise(p*.0067+23.),bedNoise(turn*p*.0103-41.));
  vec2 q = turn*p + drift*13.;
  float bank = bedNoise(q*vec2(.009,.018));
  float shoal = bedNoise(turn*q*.039+9.);
  float broken = bedNoise(p*.108+drift) * (1.-smoothstep(.85,3.,footprint));
  vec3 sediment = vec3(0.);
  float detail = (1.-smoothstep(.38,1.65,footprint))*(1.-smoothstep(8.,18.,depth));
  if (detail > 0.) {
    float gravel = smoothstep(-.55,.55,shoal*.48+drift.y*.61+bank*.35);
    sediment = bedSediment(p+drift*2.,dx,dy)*detail*mix(.36,1.,gravel);
  }
  float grain = -sediment.g*3.;
  float deposit = .49*bank + .28*drift.y + .26*shoal + .17*broken + .075*grain;
  float rock = smoothstep(-.15,.66,deposit)*smoothstep(.7,4.,depth);
  vec3 bottom = mix(sand*1.105,vec3(.085,.132,.11),rock*.52);
  bottom *= clamp(1.+sediment*(1.55+.7*rock),.4,1.55);
  return bottom*(1.+.1*drift.x-.045*shoal+.039*broken);
}
`;

const DETAIL_GLSL = `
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
  diffuseColor.rgb *= 1.0 + vec3(gm * 1.07, gm, gm * 0.93) * smoothstep(-1.,.15,vGWPos.y);
`;

// One array layer in homogeneous areas. Blend layers only at transitions.
// Reuse the district masks used for colour, including the actual tree coverage.
const SPLAT_GLSL = `
float gDet = .5, gBumpFade = 0., gBumpMaterial = 0.;
{
  vec3 dx = dFdx(vGWPos), dy = dFdy(vGWPos);
  float footprint = max(length(dx),length(dy));
  float dist = length(vViewPosition);
  float fade = (1.-smoothstep(530.,1470.,dist))*(1.-smoothstep(.72,3.8,footprint))
             * smoothstep(-.05,.75,vGWPos.y)*(1.-.94*gWet);
  if (fade>.002) {
    vec2 p = vGWPos.xz;
    float slope = 1.-clamp(vGWNrm.y,0.,1.);
    float stone = max(gCrag,smoothstep(.072,.245,slope));
    float rubble = smoothstep(.032,.15,slope);
    float sand = max(gBeach,(1.-smoothstep(2.,10.,vGWPos.y)));
    float desert = smoothstep(.03,.135,diffuseColor.r-diffuseColor.g)
                 * smoothstep(.19,.42,diffuseColor.r)*(1.-gField);
    sand = max(sand,desert);
    float mineral = max(max(sand,rubble),max(gSnowCover,stone));
    // Avoid a second layer for tiny residual weights on alpine slopes.
    mineral = smoothstep(.015,.985,mineral);
    float cultivated = gField*(1.-gForest);
    float base = (1.-mineral)*(1.-cultivated)*(1.-roadCover);
    mineral *= (1.-cultivated)*(1.-roadCover);
    cultivated *= 1.-roadCover;
    float grain = 0.;
    // A slowly changing displacement prevents even the blend cells from reading as a grid.
    vec2 drift = vec2(gnoise(p*.009+4.),gnoise(p*.013+39.))-.5;
    vec2 q = p+drift*5.;
    vec2 plantUV=q;
    // Carry the lay of the grass through the gaps between actual tufts.
    // Move only the plant detail lookup. Rock, roads and sand stay fixed.
    if(uRotorWash.w>0. && base>.02){
      vec2 d=p-uRotorWash.xy;
      float reach=uRotorRing.x*2.85;
      if(dot(d,d)<reach*reach){
        float r=length(d),t=uRotorRing.y;
        vec2 radial=d/max(.1,r);
        float eddy=gnoise(d*1.6+vec2(.53,-.71)*t);
        float pulse=sin(r*4.-t*11.+eddy*3.);
        float bend=uRotorWash.w*smoothstep(.15,1.9,r)*(1.-smoothstep(.31,1.,r/reach));
        if(uJetWash){
          vec4 flow=jetField(p,vGWPos.y);
          radial=flow.xy;
          pulse=sin(flow.z*4.8-t*13.+eddy*5.);
          bend=min(1.65,flow.w*2.)*smoothstep(.04,.44,flow.z)*(1.-smoothstep(.65,1.,r/reach));
        }
        plantUV-=bend*(.22+.055*pulse+.12*eddy)*(radial+.23*vec2(-radial.y,radial.x));
        diffuseColor.rgb*=1.+base*bend*(.14+.15*pulse+.26*(eddy-.5));
      }
    }
    if (base>.002) {
      vec4 plant = terrainSample(plantUV,dx.xz,dy.xz,0.,6.8);
      float dry = smoothstep(-.045,.047,diffuseColor.r-diffuseColor.g+.045*drift.x);
      float grass = mix(plant.r,plant.g,dry);
      float undergrowth = mix(mix(grass,plant.a,gMarsh),plant.b,gForest);
      grain += base*undergrowth*mix(.87,1.14,max(gForest,gMarsh));
    }
    if (mineral>.002) {
      // Project onto steep walls as well. Skip axes with negligible weight.
      vec3 axis = abs(normalize(vGWNrm));
      axis *= axis;
      axis *= axis;
      axis /= max(.001,axis.x+axis.y+axis.z);
      axis = mix(vec3(0.,1.,0.),axis,smoothstep(.09,.38,slope)*(1.-smoothstep(.72,.96,gSnowCover)));
      vec4 m = vec4(0.);
      if (axis.y>.005) m += axis.y*terrainSample(q,dx.xz,dy.xz,1.,11.);
      if (axis.x>.005) m += axis.x*terrainSample(vGWPos.zy,dx.zy,dy.zy,1.,11.);
      if (axis.z>.005) m += axis.z*terrainSample(vGWPos.xy,dx.xy,dy.xy,1.,11.);
      float exposed = mix(m.g*.86,m.r*.65,sand);
      exposed = mix(exposed,m.b*1.24,stone);
      exposed = mix(exposed,m.a*.46,gSnowCover);
      grain += mineral*exposed;
    }
    if (roadCover>.002) {
      vec2 aggregate=terrainSample(p+drift*1.6,dx.xz,dy.xz,2.,4.7).ba;
      grain += roadCover*mix(aggregate.x*.94,aggregate.y*.63,paving);
    }
    if (cultivated>.002) {
      vec2 field = terrainSample(gRows,gRowDx,gRowDy,2.,7.5).rg;
      grain += cultivated*mix(field.r,field.g,gSoil)*.84;
    }
    gDet = .5+clamp(grain,-.48,.5);
    diffuseColor.rgb *= 1.+(gDet-.5)*fade;
    gBumpFade = fade*(1.-smoothstep(42.,230.,dist));
    gBumpMaterial = mix(.087,.15,stone)*(1.-.63*gSnowCover);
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
gBumpFade *= 1.-stripCover;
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

export function injectGroundFX(material, { detail = true, splat = detail, coast = false } = {}) {
  splat = splat && SPLAT_ON;
  const pits=coast&&!!craterUniforms.uCraters.value;
  const count=RUNWAYS.length;
  const paint=coast?runwayPaint(RUNWAYS):null;
  if(paint)material.addEventListener('dispose',()=>paint.uStripPaint.value.dispose());
  material.customProgramCacheKey = () => `ground-assets8-${pits}-${detail}-${splat}-${coast}-${count}`;
  material.onBeforeCompile = (shader) => {
    // Assigning onBeforeCompile on the INSTANCE shadows the Material.prototype hook that
    // patchAerialPerspective installs, so the shared atmosphere uniforms have to be merged
    // here too. Without this the terrain compiles a fog chunk referencing uAtmSunDir that
    // nothing ever supplies — it reads as zero, and the ground alone stops responding to
    // the time of day while everything around it moves.
    Object.assign(shader.uniforms, ATMO, crashUniforms, rotorFX);
    shader.uniforms.uWoodlandCoverage = woodlandUniform;
    shader.uniforms.uStoneBed=stoneUniform;
    Object.assign(shader.uniforms,forestUniforms);
    shader.uniforms.uBasinFrame={value:BASIN?new THREE.Vector4(BASIN.x,BASIN.z,BASIN.c,BASIN.s):new THREE.Vector4()};
    shader.uniforms.uLakeHeight={value:BASIN?BASIN.h:-999.};
    shader.uniforms.uFields=fieldsUniform;
    shader.uniforms.uAssetGround = assetGroundUniform;
    shader.uniforms.uAssetPages = assetPagesUniform;
    shader.uniforms.uLandscapeSeed = {value:getTerrainSeed()%65536};
    shader.uniforms.uDetailTex = terrainDetail;
    shader.uniforms.uBumpScale = uBumpScale;
    if (coast) {
      Object.assign(shader.uniforms,paint);
      shader.fragmentShader=`uniform sampler2D uStripPaint;
        uniform vec4 uStripFrame[${count}],uStripSize[${count}];
        uniform vec2 uStripV;
        uniform float uStripKind[${count}];
      `+shader.fragmentShader;
      shader.uniforms.uSeabed = uSeabed;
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
      .replace('#include <common>', '#include <common>' + NOISE_GLSL + (coast ? SEABED_GLSL : ''))
      .replace('#include <color_fragment>',
        '#include <color_fragment>' + (coast ? COAST_GLSL + STAMPS_GLSL : '') + (detail ? DETAIL_GLSL : '') + (coast ? DISTRICTS_GLSL + WOODLAND_GLSL + (detail ? WILD_GLSL : '') + stoneGLSL + ASSET_GLSL : '')
        + (splat && coast ? SPLAT_GLSL : '') + (coast ? runwayGLSL : '')
        + (coast ? SCAR_GLSL : ''));
    if(pits){
      Object.assign(shader.uniforms,craterUniforms);
      shader.vertexShader=craterGLSL+shader.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 siteXZ=transformed.xz;
        vBasin=vec3(bowlRange(siteXZ),0.,0.);
        if(vBasin.x<1.46){
          vec2 strideXZ=vec2(3.,0.);
          vBasin.y=(bowlHeight(bowlRange(siteXZ+strideXZ))-bowlHeight(bowlRange(siteXZ-strideXZ)))/6.;
          vBasin.z=(bowlHeight(bowlRange(siteXZ+strideXZ.yx))-bowlHeight(bowlRange(siteXZ-strideXZ.yx)))/6.;
        }
        transformed.y+=pitHeight(pitSample(siteXZ))+bowlHeight(vBasin.x);`);
      shader.fragmentShader=craterGLSL+shader.fragmentShader
        .replace('#include <roughnessmap_fragment>',craterPaint+'\n#include <roughnessmap_fragment>')
        .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>'+craterNormals);
    }
    if (coast) shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(mix(roughnessFactor,.92,gStampCover),.19,gWet),.91,stripCover);');
    if (splat && coast) {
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
  // Beyond the visible shelf the water is opaque. Avoid fighting its
  // depth buffer at high altitude, including freefall and cockpit views.
  if (cameraPosition.y>2800. && h < -mix(34.,2.,smoothstep(2800.,8500.,cameraPosition.y))) discard;
  vec3 sand = mix(uCoastWet, uCoastDry, smoothstep(-.6,.7,h));
  sand = mix(sand,uCoastDeep,smoothstep(2.5,13.,-h)*.75);
  // Cross-fade both land layers at the waterline. The seabed alone
  // supplies the variation underwater, with no detail work in deep water.
  float groundCoverWeight = smoothstep(-1.,.15,h);
  vec2 bedDx = dFdx(vGWPos.xz), bedDy = dFdy(vGWPos.xz);
  float bedWeight = (1.-groundCoverWeight)*(1.-smoothstep(15.,26.,-h));
  if (bedWeight > 0.) {
    sand = mix(sand,bedColor(sand,vGWPos.xz,-h,bedDx,bedDy),bedWeight);
  }
  float shade = mix(1.,vCoastShade,smoothstep(-2.,3.,h));
  sand *= vec3(shade,shade*.985,shade*.955);
  float margin = 0.;
  if (groundCoverWeight > 0.) {
    float dunes=gnoise(vGWPos.xz*.016)+.35*gnoise(vGWPos.xz*.093);
    margin=(dunes-.68)*5.-smoothstep(.06,.25,1.-vGWNrm.y)*2.5;
    sand*=mix(1.,.88+.16*dunes,groundCoverWeight);
  }
  diffuseColor.rgb = mix(sand,diffuseColor.rgb,smoothstep(1.3,9.+margin,h));
}
`;

export function initGroundFX(renderer) {
  // Raw RGB modulation around the photograph's mean. A failed load leaves
  // the procedural shelf intact, with no delay to the first frame.
  const neutral = new THREE.DataTexture(new Uint8Array([184,163,134,255]),1,1);
  neutral.needsUpdate = true;
  uSeabed.value = neutral;
  new THREE.TextureLoader().load(new URL('../assets/seabed-sand.webp', import.meta.url).href, tex => {
    tex.anisotropy = Math.min(4,renderer.capabilities.getMaxAnisotropy());
    uSeabed.value = tex;
    neutral.dispose();
  }, undefined, () => console.warn('Seabed texture unavailable, using procedural sand'));
  if (SPLAT_ON) loadGroundDetail(renderer);
}


// The worker packs heath into alpha. Break the 16 m cell edges
// with the same small-scale variation used for the ground's base colour.
const WILD_GLSL = `
{
 float h=vGWPos.y;
 float wild=(1.-max(gField,gMarsh))*(1.-gForest)*(1.-smoothstep(.01,.13,wear))
           *smoothstep(.65,2.4,h)*(1.-smoothstep(355.,530.,h))*(1.-gSnowCover)*f3;
 if(wild>.01){
   float jitter=(cover-.5)*.24+(g2-.5)*.19*f2;
   float scrub=smoothstep(.525,.693,districtMap.a+jitter);
   float coast=1.-smoothstep(5.,17.,h+3.*jitter);
   float heath=scrub*(1.-smoothstep(.066,.21,incline));
   vec3 moss=mix(vec3(.047,.078,.031),vec3(.183,.191,.063),g3*.55+cover*.45);
   vec3 base=mix(diffuseColor.rgb,moss,heath*.79);
   // Moist cool gullies and straw on exposed slopes. Reuse filtered cover
   // and the broad slope normal so the grassPatches survive a change of LOD.
   float shelter=dot(vGWNrm.xz,vec2(-.76,.64));
   float grassPatch=cover*.52+g3*.48+shelter*.44+jitter*.35;
   float tufts=smoothstep(.57,.74,grassPatch)*coverFade;
   float hollow=1.-smoothstep(.29,.48,grassPatch);
   base*=mix(vec3(1.),vec3(.62,.87,.82),hollow*.87);
   base=mix(base,vec3(.29,.248,.111)*(.81+.37*g2),tufts*(.46-.31*heath));
   base*=1.+(g2-.5)*.24*f2;
   float fault=smoothstep(.025,.16,incline+.055*(g3-.5));
   float shelf=smoothstep(.43,.64,beds*.39+districtMap.a*.45+cover*.16+jitter*.47);
   float ledge=shelf*max(fault,.6*smoothstep(.01,.058,incline)*smoothstep(.6,.9,g3));
   vec3 stone=mix(vec3(.105,.099,.085),vec3(.365,.322,.252),.48*g3+.52*g2);
   stone*=.76+.48*beds-.26*fissure;
   stone*=mix(vec3(.8,.87,1.),vec3(1.11,1.03,.96),smoothstep(-.33,.32,shelter));
   base=mix(base,stone,.81*ledge);
   if(coast>.01){
     float marram=smoothstep(.38,.6,districtMap.a+jitter)*smoothstep(2.4,6.1,h);
     float lip=smoothstep(.27,.78,g3+.24*(cover-.5));
     vec3 straw=mix(vec3(.50,.382,.207),vec3(.215,.204,.069),marram);
     base=mix(base,straw*(.74+.37*lip+.23*(g2-.5)),coast*.86*(1.-fault));
     gBeach=max(gBeach,coast*wild*(1.-marram));
   }
   diffuseColor.rgb=mix(diffuseColor.rgb,base,wild);
   gCrag=max(gCrag,ledge*wild);
 }
}
`;
// Same ground pass and lighting as the landscape, with no decal geometry.
const ASSET_GLSL = `
{
 vec2 delta=vGWPos.xz-uBasinFrame.xy;
 if(dot(delta,delta)<115600.){
  vec2 aim=uBasinFrame.zw;
  vec2 uv=vec2(dot(delta,aim*vec2(1.,-1.)),dot(delta,aim.yx));
  float reach=uv.y<5.?139.:80.;
  float zone=(1.-smoothstep(reach-16.,reach,abs(uv.x)))*(1.-smoothstep(258.,293.,abs(uv.y-18.)));
  float level=uLakeHeight-(uv.y<5.?0.:46.);
  float y=vGWPos.y-level;
  if(zone>.0 && y<19.){
   float shale=gnoise(uv*.32+gnoise(uv*.07)*1.8);
   float pebbles=gnoise(uv*1.72);
   float beach=1.-smoothstep(.88,4.2,y+(shale-.5)*1.45);
   float damp=1.-smoothstep(.08,.84,y+.21*(pebbles-.5));
   float sand=smoothstep(.55,.95,vGWNrm.y);
   vec3 gravel=mix(vec3(.122,.116,.094),vec3(.47,.37,.22),sand*(.52+.48*shale));
   gravel*=.69+.45*pebbles+.14*shale;
   gravel*=mix(vec3(1.),vec3(.51,.61,.66),damp);
   vec3 bluff=mix(vec3(.078,.08,.075),vec3(.23,.215,.169),shale);
   bluff*=.76+.34*gnoise(vec2(uv.x*.1+uv.y*.075,y*.71+shale));
   float rock=(1.-sand)*(1.-smoothstep(6.,19.,y));
   diffuseColor.rgb=mix(diffuseColor.rgb,bluff,rock*zone*.83);
   diffuseColor.rgb=mix(diffuseColor.rgb,gravel,zone*beach);
   gBeach=zone*beach;
   gCrag=max(gCrag,rock*zone);
   gWet=max(gWet,damp*zone*.68);
  }
 }

 float pixelWidth=length(fwidth(vGWPos.xz));
 if(wear>.001){
   vec2 axis=uBasinFrame.zw;
   vec2 span=abs(vec2(dot(delta,axis*vec2(1.,-1.)),dot(delta,axis.yx)-180.));
   float grit=gnoise(vGWPos.xz*.39)-.5;
   float toneDrift=gnoise(vGWPos.xz*.055)-.5;
   float mask=wear+.047*grit+.035*toneDrift;
   paving=(1.-smoothstep(149.,192.,span.x+2.*grit))*(1.-smoothstep(5.2,6.,span.y))*step(108.,span.x);
   roadCover=max(paving,smoothstep(.09,.279,mask));
   gWet*=1.-roadCover;
   float track=(1.-smoothstep(.013,.109,abs(mask-.482)))*(1.-smoothstep(.5,2.4,pixelWidth));
   vec3 gravel=vec3(.255,.219,.164)*(1.+.24*toneDrift+.146*grit-.145*track);
   float verge=smoothstep(.018,.096,mask)*(1.-smoothstep(.115,.23,mask));
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.106,.133,.049)*(1.+.34*grit),verge*.64);
   vec3 asphalt=vec3(.093,.1,.102)*(1.+.12*toneDrift+.057*grit);
   diffuseColor.rgb=mix(diffuseColor.rgb,mix(gravel,asphalt,paving),roadCover);
   diffuseColor.rgb*=1.-smoothstep(.75,1.,wear)*.24;
 }
}
`;
