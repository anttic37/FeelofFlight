import * as THREE from 'three';

// Atmosphere: the sky gradient and the aerial perspective that ties everything
// in the scene to it. This is the part that carries a landscape — distance
// reads as haze, and haze is not one flat colour: air scatters sunlight
// forward, so looking INTO the sun the haze goes bright and warm, and looking
// away from it it goes cool and blue. Get that one relationship right and a
// stylised scene starts to feel like it has real air in it.
//
// THE SUN MOVES NOW, so its direction can no longer be a compiled-in constant.
//
// It used to be a GLSL literal, on the reasoning that a uniform would have to be handed
// to every material and updated. That reasoning had a hole in it: three uploads
// shader.uniforms[name].value per material every frame, so if every material is handed
// THE SAME uniform OBJECT, writing .value once reaches all of them. No traversal, no
// registry, nothing to keep in sync. That is what ATMO below is, and patchAerialPerspective
// installs it on Material.prototype so nothing has to remember to opt in.
//
// SUN_DIR is now LIVE — daynight.js writes into it in place rather than replacing it, so
// anything holding the reference keeps working. Anything that CLONED it at construction
// (water, the cloud pass) has to be pushed to explicitly; daynight does that.
export const SUN_DIR = new THREE.Vector3(0.45, 0.2876, 0.3).normalize();

// WHAT AN UNLIT SURFACE SHOULD BE MULTIPLIED BY. Three's lights reach MeshStandardMaterial
// and friends automatically, so the terrain, the sea and the aeroplane all follow the time of
// day for free — and it is easy to conclude from that that everything does. It does not. A
// SpriteMaterial, a MeshBasicMaterial, a LineBasicMaterial and a hand-written ShaderMaterial
// are all unlit by definition: they draw the colour they were given and no light touches
// them. At midday that is invisible, because the authored colours were picked under midday.
// Come sunset the world turns orange and every one of them stays exactly as it was — which is
// what the ice-white wingtip ribbons against a red sky were.
//
// This is the multiplier that puts them back in the same light: roughly what a white diffuse
// surface reads as under the current sun and sky. Live, mutated in place by daynight, so
// holding the reference is enough.
//
// NOT for anything that emits its OWN light — flame, runway edge lights, the obstruction
// lamps on the masts, the sun sprite. Those are correct as fixed colours and tinting them
// would be the same mistake in the opposite direction.
export const SURFACE_TINT = new THREE.Color(1, 1, 1);

// A REGISTRY, because the alternative is every module growing its own update hook for one
// material. Register once at build time, daynight applies the lot in one pass per frame.
// There are a handful of these, so the cost is nil and nothing can be forgotten later.
//
// tintUnlit  — the material is UNLIT and its colour must be multiplied to sit in the light.
// dimEmissive — the material IS lit, but carries a constant emissive standing in for
//               something else (the snow caps fake subsurface scattering that way). That
//               floor has to come down with the light or the props glow at midnight; the
//               colour must NOT be touched, since three is already lighting it.
const _tinted = [];
const _emissive = [];
export function tintUnlit(mat) { _tinted.push({ mat, base: mat.color.clone() }); return mat; }
export function dimEmissive(mat) { _emissive.push({ mat, base: mat.emissiveIntensity }); return mat; }
export function applySurfaceTint() {
  for (const t of _tinted) t.mat.color.copy(t.base).multiply(SURFACE_TINT);
  if (_emissive.length) {
    const lv = 0.2126 * SURFACE_TINT.r + 0.7152 * SURFACE_TINT.g + 0.0722 * SURFACE_TINT.b;
    for (const e of _emissive) e.mat.emissiveIntensity = e.base * lv;
  }
}

// Authored in sRGB, used in LINEAR: everything downstream (the composer target,
// the terrain's vertex colours) works in linear space, and skipping the
// conversion is what makes hand-picked colours come out washed or muddy.
const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
export const SKY = {
  zenith: lin(0x3d80cc),
  horizon: lin(0xc2dcef),
  haze: lin(0xe3edf5),
  glow: lin(0xffeccd),      // the sun's own halo on the dome
  hazeAway: lin(0xa8c4de),  // aerial perspective with the sun behind you
  hazeToward: lin(0xf6e8d2), // ...and with the sun in front of you
};

// ---------------------------------------------------------------------------
// THE SHARED ATMOSPHERE UNIFORMS. One object per quantity, handed by reference to every
// material that compiles, so daynight.js writes each of these exactly once per frame.
//
// Names are prefixed uAtm because they are injected into materials that already have their
// own injected uniforms (groundfx, water) and a collision would be a duplicate GLSL
// declaration — which fails at compile time in a shader nobody edited.
export const ATMO = {
  uAtmSunDir:      { value: SUN_DIR },              // live vector, mutated in place
  uAtmHazeAway:    { value: SKY.hazeAway.clone() },
  uAtmHazeToward:  { value: SKY.hazeToward.clone() },
  uAtmGlow:        { value: SKY.glow.clone() },
  // 1 in full day, 0 at night. Scales the forward-scatter flare so the haze does not keep
  // a bright warm rim around the moon.
  uAtmSunPower:    { value: 1 },
};

// ---------------------------------------------------------------------------
// AERIAL PERSPECTIVE. Patched into three's shared fog chunks rather than into
// each material: terrain, scatter, runways, the plane and the sprites
// all fog through these same includes, so one patch reaches the whole scene and
// nothing can be forgotten. Must run before any material compiles.
let patched = false;
export function patchAerialPerspective() {
  if (patched) return;
  patched = true;

  // EVERY MATERIAL GETS THE SHARED UNIFORMS, via the prototype hook rather than a call at
  // each construction site — the whole point of patching the shared chunks is that nothing
  // can be forgotten, and per-material opt-in would put that hole straight back.
  //
  // An instance that assigns its own onBeforeCompile SHADOWS this, so the two that do
  // (groundfx, water) merge ATMO themselves. Chaining here would not help: the instance
  // property replaces the prototype one outright.
  const proto = THREE.Material.prototype.onBeforeCompile;
  THREE.Material.prototype.onBeforeCompile = function (shader, renderer) {
    Object.assign(shader.uniforms, ATMO);
    if (proto) proto.call(this, shader, renderer);
  };

  THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  uniform vec3 uAtmSunDir;
  varying vec2 vFogAir;
  varying float vFogDepth;
  varying float vFogMu;   // cos angle between the view ray and the sun
#endif`;

  // mvPosition is in scope wherever three includes fog_vertex, and the camera
  // sits at the origin in view space — so the view ray is just its direction.
  THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  // Average density of an exponential boundary layer along the sightline.
  // Three-point quadrature is stable even when looking horizontally.
  vFogDepth = length(mvPosition.xyz);
  float startY = cameraPosition.y;
  float endY = startY + dot(mvPosition.xyz, viewMatrix[1].xyz);
  vec3 heights = vec3(startY, .5*(startY+endY), endY);
  // A ground lens looking up through thin air should not turn a high
  // aircraft into a solid fog-coloured silhouette at the horizon cutoff.
  vFogAir.x = dot(exp2(-max(heights, vec3(0.)) / 500.), vec3(1.,4.,1.) / 6.);
  vFogAir.y = smoothstep(2900.,18500.,max(startY,endY));
  // Integrate only the atmospheric segment of a steep orbital sightline.
  vFogDepth *= min(1.,18500./max(1.,abs(endY-startY)));
  vec3 sunView = normalize((viewMatrix * vec4(uAtmSunDir, 0.0)).xyz);
  vFogMu = dot(normalize(mvPosition.xyz), sunView);
#endif`;

  THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform vec3 uAtmHazeAway;
  uniform vec3 uAtmHazeToward;
  uniform vec3 uAtmGlow;
  uniform float uAtmSunPower;
  varying vec2 vFogAir;
  varying float vFogDepth;
  varying float vFogMu;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;

  THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float strato=vFogAir.y;
    float farMix = smoothstep(fogNear, fogFar, vFogDepth*(1.-.86*strato));
    float pathKm = max(0., vFogDepth - 205.) * .001;
    float air = clamp(vFogAir.x,0.,1.);
    float opticalDepth = pathKm * (1.-.89*strato) * (.046 + .148*air) * smoothstep(.0,1.05,pathKm);
    float ffAirScatter = 1. - exp2(-opticalDepth);
    // Keep night visibility. During the day valleys gather more haze than ridges.
    float fogFactor = mix(farMix, ffAirScatter+(1.-ffAirScatter)*farMix*(.48+.38*air), uAtmSunPower);
  #endif
  float fwd = clamp(vFogMu, 0.0, 1.0);
  vec3 haze = mix(uAtmHazeAway, uAtmHazeToward, pow(fwd, 2.2));
  float middle = (1.-smoothstep(3800.,12500.,vFogDepth))*uAtmSunPower;
  haze *= mix(vec3(1.), vec3(.49,.63,.82), middle*(1.-.62*fwd));
  haze += uAtmGlow * pow(fwd, 14.0) * 0.20 * uAtmSunPower;
  gl_FragColor.rgb = mix( gl_FragColor.rgb, haze, fogFactor );
#endif`;
}

// ---------------------------------------------------------------------------
// SKY DOME. Was a 20x12 sphere carrying a vertex-colour gradient, which cannot
// express a sun glow at all — the mesh is far too coarse to hold one. Evaluating
// per pixel costs nothing on a single dome and buys the halo, the horizon haze
// and a zenith that actually deepens.
// ---------------------------------------------------------------------------
// SKY AS THE LIGHT SOURCE. The hemisphere light approximates "blue from above,
// ground bounce from below" with two flat colours; the actual sky is brighter
// toward the horizon, brighter again around the sun, and we already evaluate all
// of that per pixel. So render our own dome into a cube map once at startup and
// let three use it as the irradiance/specular environment. Costs one 128px cube
// render plus a PMREM pass at load, nothing per frame.
//
// Captured from a FRESH dome rather than the live one: the real sky carries the
// sun sprite and the lens flare as children, and baking a sun disc into the
// environment would double-count the directional light that already represents
// it. Tone mapping is disabled for the capture — the env map feeds the lighting
// maths, which happens well before tone mapping, so a tone-mapped capture would
// apply the curve twice.
export function buildSkyEnvironment(renderer, scene) {
  const tmp = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 16), createSkyMaterial());
  tmp.add(dome);
  const prevTone = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  const cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(1, 3000, cubeRT);
  cam.update(renderer, tmp);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(cubeRT.texture);
  renderer.toneMapping = prevTone;
  scene.environment = env.texture;
  pmrem.dispose();
  cubeRT.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return env.texture;
}

// A shared 64 KiB weather field. Mips suppress shimmer at grazing angles.
function makeWeatherNoise(){
  const data = new Uint8Array(256*256);
  let state=8371;
  for(let i=0;i<data.length;i++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    data[i]=state>>>24;
  }
  const noise=new THREE.DataTexture(data,256,256,THREE.RedFormat);
  noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
  noise.generateMipmaps=true;
  noise.minFilter=THREE.LinearMipmapLinearFilter;
  noise.magFilter=THREE.LinearFilter;
  noise.needsUpdate=true;
  return noise;
}
const weatherNoise=makeWeatherNoise();

export function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    // MUST NOT write depth. The dome is a radius-8500 sphere that rides the
    // plane, and the volumetric clouds are composited in post against the scene
    // depth buffer — so anything the raymarch finds beyond the dome's shell
    // counts as hidden behind it and is thrown away. That capped the whole sky
    // at 8.5 km, and because the dome is only 24x16 segments the cut followed
    // its flat facets: clouds came out sliced into boxes and pyramids with
    // straight edges. Harmless while the clouds were sprites living near the
    // plane; fatal once they became a raymarched field reaching the horizon.
    // depthTest stays on, so terrain still draws over the dome as before.
    depthWrite: false,
    uniforms: {
      // Cloned per material: buildSkyEnvironment makes a SECOND dome to bake the
      // environment from, and that one must stay at the midday palette rather than follow
      // the live sky, or re-baking it would be the only way to keep it sane.
      uZenith: { value: SKY.zenith.clone() },
      uHorizon: { value: SKY.horizon.clone() },
      uHaze: { value: SKY.haze.clone() },
      uGlow: { value: SKY.glow.clone() },
      // shared by reference — the dome's sun is the same sun as everything else's
      uAtmSunDir: ATMO.uAtmSunDir,
      // how much of a disc halo to draw: full for the sun, much tighter for the moon
      uSunHalo: { value: 1 },
      // 0 by day, 1 once the sun is well down. Defaults to 0 so the environment bake, which
      // builds its own dome from this material, never picks up a skyful of stars.
      uStars: { value: 0 },
      uWeatherNoise: { value: weatherNoise },
      uTime: { value: 0 },
    },
    vertexShader: `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uGlow;
uniform vec3 uAtmSunDir;
uniform float uSunHalo;
uniform float uStars;
uniform sampler2D uWeatherNoise;
uniform float uTime;
varying vec3 vWorld;

// Broad fronts with finer, wind-sheared edges. Sample in kilometres at the
// ray's intersection with the cloud shell, so banks stay put during rolls.
float distantBanks(vec2 km,float footprint){
  vec2 p=(km-vec2(.004,.001)*uTime)*vec2(.042,.065)/256.;
  mat2 rotateScale=mat2(1.71,1.31,-1.31,1.71);
  float cover=0.;
  float weight=.37;
  for(int i=0;i<7;i++){
    float n=textureLod(uWeatherNoise,p,log2(footprint)).r-.5;
    footprint*=2.16;
    cover+=n*weight;
    p=rotateScale*p+vec2(.13,.21)+n*.003;
    weight*=.68;
  }
  return smoothstep(.015,.205,cover);
}

float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void main() {
  vec3 d = normalize(vWorld - cameraPosition);
  float up = clamp(d.y, 0.0, 1.0);
  float mu = clamp(dot(d, uAtmSunDir), 0.0, 1.0);
  // Ease the horizon tangent so the last strip of ocean meets the sky.
  vec3 col = mix(uHorizon, uZenith, pow(up, .53)*smoothstep(0.,.062,up));
  col = mix(col, uHaze, pow(1.0 - up, 5.2) * .89);
  // Mie forward scattering: a broad warm brightening across the sun's half of
  // the sky, plus the tight halo hugging the disc itself
  // The broad term is what makes a sunset: it washes the sun's whole half of the sky, so
  // it has to shrink for the moon or the night sky lights up around it like a small sun.
  col += uGlow * (pow(mu, 3.0) * 0.10 * uSunHalo + pow(mu, 26.0) * 0.55);

  // Thin ice clouds behind the volumetric layers, fixed in sky space.
  if(up>.045 && uStars<.97 && cameraPosition.y<20500.){
    vec2 high=d.xz/(up+.14);
    vec2 shear=mat2(.8,.6,-.6,.8)*high;
    float veil=vnoise3(vec3(high*1.6,7.3));
    // Narrow filaments inside a few broad fans with a curved spine.
    shear.y+=.36*veil+.11*sin(shear.x*3.1+high.y);
    float fibre=vnoise3(vec3(shear*vec2(4.,14.),5.1));
    float fine=vnoise3(vec3(shear*vec2(12.,44.)+fibre*.95,3.8));
    float ice=smoothstep(.35,.76,veil)*smoothstep(.41,.89,.53*fibre+.47*fine);
    float amount=.23*ice*smoothstep(.065,.34,up)*(1.-smoothstep(.2,.97,uStars));
    col+=amount*(uHorizon*.28+uGlow*(.09+.18*mu*mu)*uSunHalo);
  }

  // ── STARS ────────────────────────────────────────────────────────────────────────────
  // Keyed on the VIEW DIRECTION, which is what puts them at infinity for free: the dome
  // rides the aeroplane, so anything keyed on its world position would slide as you fly.
  // A direction only changes when you turn, which is exactly how a star behaves.
  //
  // One candidate per cell of a 3D grid laid over the direction sphere — no pole pinching,
  // unlike hashing spherical angles. The candidate is kept inside the middle half of its
  // cell so a star can never straddle a boundary and get clipped; that is what buys a
  // single hash lookup instead of the 27 a neighbourhood search would need.
  vec3 sd = d * 165.0;
  vec3 ci = floor(sd), cf = fract(sd);
  vec3 off = 0.25 + 0.5 * vec3(hash31(ci + 1.3), hash31(ci + 7.7), hash31(ci + 13.1));
  float present = step(0.885, hash31(ci + 31.7));
  float size = mix(0.05, 0.14, hash31(ci + 3.3));
  float orbit=smoothstep(13000.,34000.,cameraPosition.y);
  float starRadius=mix(size,.14+.48*size,orbit);
  float blur=min(.18,.5*max(length(dFdx(sd)),length(dFdy(sd))));
  float disc=(1.-smoothstep(0.,size,length(cf-off))) * present;
  float point=(1.-smoothstep(0.,.25,length(cf-off))) * step(.972,hash31(ci+31.7));
  disc=mix(disc,point*starRadius*starRadius/(starRadius*starRadius+blur*blur),orbit);
  // magnitudes are heavily skewed in a real sky — a handful carry it and the rest are dust
  float mag = pow(hash31(ci + 47.1), 3.0);
  float twinkle = 0.72 + 0.28 * sin(uTime * (1.4 + 3.0 * hash31(ci + 59.0))
                                    + hash31(ci + 61.0) * 6.2832);
  vec3 tint = mix(vec3(1.00, 0.87, 0.74), vec3(0.78, 0.86, 1.00), hash31(ci + 71.0));
  vec3 stars = disc * (0.22 + mag) * mix(twinkle,1.,orbit) * tint;

  // ── MILKY WAY ────────────────────────────────────────────────────────────────────────
  // A great circle rather than a patch: the band is where the view direction is most
  // perpendicular to the galactic axis, so it crosses the whole sky and stays put as you
  // turn. Two octaves of mottling stop it reading as an airbrushed stripe.
  vec3 mwAxis = normalize(vec3(0.42, 0.60, -0.68));
  float band = smoothstep(0.70, 1.0, 1.0 - abs(dot(d, mwAxis)));
  float mw = band * (0.45 + 0.55 * vnoise3(d * 6.5)) * (0.35 + 0.65 * vnoise3(d * 21.0));

  // Both fade out at the horizon, where the haze is thickest and where the terrain is about
  // to take over anyway — a star sitting on the skyline reads as a firefly.
  float sky = smoothstep(-0.03, 0.14, d.y);
  col += (stars * 0.85 + mw * vec3(0.55, 0.64, 0.92) * 0.055) * uStars * sky;

  // The tangent to the Earth sets the limb for every view ray. At 70,000
  // feet the horizon is about 4.68 degrees below horizontal.
  float h=max(0.,cameraPosition.y);
  float high=smoothstep(3200.,20500.,h);
  if(high>0.){
    const float R=6378137.;
    float edge=d.y+sqrt(h*(2.*R+h))/(R+h);
    float a=max(edge,0.)*mix(.24,1.,high), below=max(-edge,0.);
    float day=1.-uStars;
    vec3 rim=uHaze*vec3(2.,1.76,1.58)+vec3(.14,.14,.12)*day;
    vec3 space=vec3(.00035,.00068,.002)+day*(
      vec3(.0017,.019,.19)*exp(-a*16.)+vec3(.001,.104,.43)*exp(-a*47.));
    // A broad blue scattering gradient above a thin, warmer tangent.
    vec3 upper=vec3(.002,.003,.006)+day*(vec3(.009,.015,.024)
      +vec3(.042,.077,.122)*exp(-a*6.)+vec3(.048,.128,.204)*exp(-a*22.));
    space=mix(space,upper,orbit);
    space+=(stars*(.85+.05*orbit)+mw*vec3(.55,.64,.92)*.055)
      *max(uStars,.78*orbit)*smoothstep(.032,.21,a);
    rim=mix(rim,vec3(.004,.008,.018)+day*vec3(.255,.264,.291),orbit);
    vec3 air=mix(space,rim,exp(-a*125.));
    if(orbit>0.){
      // Long, fine ice streams above the limb, fixed to the upper atmosphere.
      float tangent=sqrt(h*(2.*R+h));
      vec2 loc=(cameraPosition.xz+d.xz*tangent)*.000001;
      float plume=textureLod(uWeatherNoise,loc*.054,0.).r;
      float line=edge-.014-.003*plume;
      float ice=textureLod(uWeatherNoise,loc*.32+vec2(.07,line*2.),0.).r;
      air+=orbit*day*(vec3(.035,.132,.212)*exp(-abs(line)*95.)*(.43+.75*ice)
        +vec3(.121,.048,.019)*exp(-abs(edge+.004)*142.));
    }
    if(edge<0.){
      const float cloudHeight=2300.;
      float c=(h-cloudHeight)*(2.*R+h+cloudHeight);
      float b=-(R+h)*d.y;
      float path=c/(b+sqrt(max(0.,b*b-c)));
      vec2 km=(cameraPosition.xz+d.xz*path)*.001;
      vec3 sea=vec3(.009,.049,.153)*(.01+.99*day);
      if(h>26500. && orbit<1.){
        // Broad ocean currents below the cloud layer, locked to the globe.
        float oceanPatch=textureLod(uWeatherNoise,km*.000071,1.).r;
        sea*=1.+(oceanPatch-.5)*.49*smoothstep(26500.,65000.,h);
      }
      // Local volumetric clouds and the island occupy the centre.
      float banks=distantBanks(km,.00000017*path/max(.07,-d.y))*smoothstep(13.,29.,length(km));
      vec3 white=(uHaze*.45+vec3(.61,.63,.66)*day);
      sea=mix(sea,white,banks*.93);
      air=mix(sea,rim,exp(-below*10.));
      if(orbit>0.){
        // Secondary offset towards the sun gives the banks a lit edge
        // and a shaded lee. Both samples share the same filtered footprint.
        float footprint=.00000017*path/max(.07,-d.y);
        vec2 sunward=normalize(uAtmSunDir.xz+vec2(.0001,0.));
        float nearSun=distantBanks(km+sunward*(1.4+3.*footprint),footprint)*smoothstep(13.,29.,length(km));
        float relief=banks-nearSun;
        float basin=textureLod(uWeatherNoise,km*.000048,0.).r;
        float land=smoothstep(.35,.68,basin+.25*(textureLod(uWeatherNoise,km*.00019,0.).r-.5));
        vec3 surface=mix(vec3(.021,.044,.077),vec3(.038,.044,.055),land)*(1.-.39*nearSun);
        surface+=vec3(.051,.063,.078)*banks
          +vec3(.24,.185,.135)*max(0.,relief)*(.4+.6*banks);
        surface*=.055+.945*day;
        vec3 haze=vec3(.004,.006,.012)+day*vec3(.116,.17,.236);
        vec3 globe=mix(surface,haze,exp(-below*8.));
        globe=mix(globe,rim,exp(-below*82.));
        globe+=day*vec3(.12,.052,.025)*exp(-abs(edge+.004)*142.);
        air=mix(air,globe,orbit);
      }
    }
    air+=uGlow*(.18*pow(mu,8.)*exp(-a*21.)*uSunHalo+.65*pow(mu,80.));
    col=mix(col,air,high);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
