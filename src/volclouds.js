import * as THREE from 'three';
import {makeLens,optics} from './lens.js';
import { Effect, BlendFunction, EffectComposer, RenderPass, EffectPass, ToneMappingEffect, ToneMappingMode, BloomEffect } from 'postprocessing';
import { createGodRays } from './godrays.js';
import { CloudsEffect, CloudShape, CloudShapeDetail, LocalWeather, Turbulence } from '@takram/three-clouds';
import { AerialPerspectiveEffect, PrecomputedTexturesLoader, DEFAULT_PRECOMPUTED_TEXTURES_URL } from '@takram/three-atmosphere';
import { STBNLoader, DEFAULT_STBN_URL } from '@takram/three-geospatial';

// The sky. Volumetric clouds via @takram/three-clouds — the same thing the
// three.js 3d-tiles example uses: a raymarched density field with shape and
// detail noise, a weather map, and temporal upscaling driven by blue noise.
// These replaced the old sprite cumulus outright, so this module owns the
// post-processing chain whenever it loads (?vclouds=0 falls back to plain).
//
// The one genuinely awkward part is that the library is GEOSPATIAL: it works
// on a WGS84 ellipsoid in ECEF coordinates, where "up" is away from Earth's
// centre and cloud altitudes are metres above sea level. Our world is a small
// flat y-up scene. The bridge is worldToECEFMatrix — we declare that our
// origin sits on the equator at sea level and hand it the axis mapping, after
// which its altitudes line up with ours one-for-one.

const EARTH_R = 6378137;

// How many times the weather map wraps the globe. Declared up here because the
// island cap has to be baked into that map at generation time, and it needs the
// tile size in metres — so this value must be known BEFORE the map is rendered,
// not set later alongside coverage.
// ?wrepeat= overrides it for tuning: it is the one knob for cloud SIZE, and the
// only way to compare sizes is to look at two of them.
const PARAMS = new URLSearchParams(location.search);
const mode = ['legacy','local'].includes(PARAMS.get('cloudmode')) ? PARAMS.get('cloudmode') : 'hybrid';
// Higher repeats make smaller banks. The centre stays fixed via weatherOffsetFor.
const WEATHER_REPEAT = +(PARAMS.get('wrepeat')) || 90;

// How hard to round the joins between blobs in the weather map. 0 restores plain max(),
// which is what produced the creases — see the smax() comment in renderWeatherMap.
// ?smooth=0 is the A/B.
const SMOOTH_K = PARAMS.get('smooth') != null ? +PARAMS.get('smooth') : 1;

// Full cloud buffer at reduced resolution, with motion-compensated AA.
//
// By default the library renders only 1/16 of the cloud pixels each frame (a quarter
// of each axis) and rebuilds the frame by reprojecting the previous one. It is cheap,
// but every screenshot all session had a sprayed, dithered look on the clouds that I
// kept putting down to a static camera warming up. It was not: it is the
// reconstruction. Rendering a COMPLETE but smaller cloud buffer every frame
// removes it — same density field, same shapes, but the lobes resolve cleanly and the
// cirrus stops being speckle. Reprojection also smears anything that does not move
// with the world, which for a chase camera means the aeroplane itself.
//
// 0.30, and this is BY FAR THE MOST EXPENSIVE NUMBER IN THE FILE. Cost tracks buffer
// pixels, so it is very close to quadratic in this scale. Three points on the four-level
// sky, five poses at 1920x1000, interleaved so thermal drift hits every setting equally:
//   0.30   6.3  6.1  6.8  8.5  6.8 ms    118-164 fps
//   0.45   7.8  9.2 10.5 12.9 10.4 ms     78-128 fps
//   0.75  16.4 18.4 23.0 26.5 22.0 ms     38-61 fps
// 0.30 against 0.75 is 3.1x for a difference that is hard to see: the cloud silhouettes
// soften slightly and small distant puffs lose a little edge, but the shapes, the
// shading and the layering are all identical — none of that lives in this buffer.
// Nothing else in this module comes close to buying that much frame time.
//
// The floor is 0.25 (clamped below). Under about 0.3 the upscale starts eating small
// clouds outright rather than just softening them.
//
// ?nohist=0 restores temporal reconstruction, ?cloudres= overrides the scale, and the
// tuning panel (P) has it as the "cloud res" slider.
const NO_HISTORY = PARAMS.get('nohist') !== '0';
// Improve the silhouette on smaller displays without multiplying work at 4K.
function cloudResolution(renderer) {
  const height=renderer.getDrawingBufferSize(new THREE.Vector2()).y;
  const scale=NO_HISTORY ? THREE.MathUtils.clamp(460/height,.30,.39) : 1;
  return THREE.MathUtils.clamp(+PARAMS.get('cloudres') || scale,.25,1);
}

// our world: +X east, +Y up, -Z north (so +Z is south)
// ECEF at lat 0 lon 0: +X is up through the surface, +Y east, +Z north
function worldToECEF() {
  return new THREE.Matrix4().set(
    0, 1, 0, EARTH_R,   // world X (east)  -> ECEF Y
    1, 0, 0, 0,         // world Y (up)    -> ECEF X
    0, 0, -1, 0,        // world Z (south) -> ECEF -Z
    0, 0, 0, 1,
  );
}

// ---------------------------------------------------------------------------
// ISLAND CLOUD CAP. Cumulus are thermal: they need a warm surface pumping air
// upward, which land gives and cool open ocean does not. A tropical island
// characteristically wears a cap of cloud while the sea around it stays clear —
// so instead of one uniform deck to the horizon, the convective cloud lives over
// the island and a little way out, and beyond that the sky opens up.
//
// Project along the tangent plane at the centre of the +X face, matching the
// local scale of the cube-sphere. Ground shadows use the same metre scale.
function capTileMetres(repeat) {
  return Math.SQRT2 * EARTH_R / repeat;
}

// PIN THE ISLAND TO ONE SPOT IN THE WEATHER TEXTURE.
//
// The world origin lands at texture uv fract(0.5 * repeat), which is 0 for an even repeat
// and 0.5 for an odd one — so every single step of the width control dropped the island
// somewhere completely different in the map, and how much cloud it got was a lottery.
// Measured overhead cover against width, with no offset: 2.98, 2.51, 3.19, 3.84, 2.12,
// 2.49, 2.25, 2.61, 1.79, 3.44, 1.01. No trend at all, just noise — which is why 45 gave
// a sky and 40 gave almost nothing, and why the control was impossible to tune with.
//
// localWeatherOffset shifts where the origin samples, so choosing it per repeat makes the
// island sit on the SAME piece of weather at every width. Changing width then zooms that
// piece in and out, which is what the control was supposed to mean.
const CAP_UV = 0.5;
function weatherOffsetFor(repeat) {
  const o = (CAP_UV - 0.5 * repeat) % 1;
  return o < 0 ? o + 1 : o;
}

// ---------------------------------------------------------------------------
// OUR OWN WEATHER MAP, replacing the library's generated one.
//
// The three size classes have separate coverage and radii. Combine their
// footprints with a smooth maximum to preserve open sky between banks.
function renderWeatherMap(renderer, target, seed, smooth = SMOOTH_K) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSeed: { value: seed }, uSmooth: { value: smooth } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform float uSeed;
      uniform float uSmooth;   // 0 = plain max, the old creased field (?smooth=0)
      varying vec2 vUv;

      // hash on a lattice that WRAPS at per, so the whole map tiles.
      // per is per-AXIS. It used to be a single float, which is fine while both axes run
      // at the same frequency but silently breaks the moment they do not: the cirrus uses
      // 5 across and 17 down, so x reached only 5 before the tile ended while the lattice
      // was told to wrap at 17, and the map did not join up. Measured as a 48x brightness
      // jump along one vertical line — a straight edge across the sky, every tile.
      vec3 hash33(vec2 p, vec2 per, float s) {
        p = mod(p, per);
        vec3 q = fract(vec3(p.x, p.y, p.x + p.y) * vec3(0.1031, 0.1030, 0.0973) + s);
        q += dot(q, q.yzx + 33.33);
        return fract((q.xxy + q.yzz) * q.zyx);
      }

      // Round the joins between adjacent lobes without adding distant tails.
      float smax(float a, float b, float k) {
        k *= uSmooth;
        if (k <= 0.0) return max(a, b);
        float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
        return mix(b, a, h) + k * h * (1.0 - h);
      }

      // Scattered blobs: one per lattice cell, jittered off the lattice so the grid does
      // not show, and each with its OWN radius. cover decides how many cells carry a blob
      // at all — that is what leaves real gaps between clouds.
      // THREE CANDIDATE BLOBS PER CELL, NOT ONE. Flying high with shapeAmount at 0 strips
      // off the noise that normally hides the geometry, and the raw field turned out to be
      // laid out in visible REGULAR ROWS. One blob per lattice cell, jittered over only
      // 0.7 of a cell, quantises the spacing to the grid — no amount of coverage or
      // density hides a rhythm, and the eye finds it instantly.
      //
      // Three independent draws per cell, each with its own hash and its own accept roll,
      // and full-cell jitter, gets close to Poisson placement: cells can hold nothing,
      // one, or a tight pair, and the spacing histogram stops having a spike at the cell
      // pitch. cover is per DRAW, so it is a third of what it was for the same total.
      //
      // Centres in cells two steps away are at least 1.05 cells from f.
      // Even the largest radius is .85, so only the nearest nine cells contribute.
      float blobs(vec2 uv, float freq, float s, float cover, float rMin, float rMax) {
        vec2 p = uv * freq;
        vec2 i = floor(p), f = fract(p);
        float m = 0.0;
        for (int y = -1; y <= 1; ++y) {
          for (int x = -1; x <= 1; ++x) {
            vec2 g = vec2(float(x), float(y));
            for (int k = 0; k < 3; ++k) {
              vec3 h = hash33(i + g, vec2(freq), s + float(k) * 19.73);
              if (h.z > cover) continue;                // empty draw: real sky
              vec2 c = g + 0.05 + h.xy * 0.9;           // jittered centre, full cell
              float r = mix(rMin, rMax, fract(h.z * 7.31 + float(k) * 0.41));
              float d = length(f - c) / r;
              if (d >= 1.) continue;
              m = smax(m, 1.0 - smoothstep(0.35, 1.0, d), 0.12); // soft round falloff
            }
          }
        }
        return m;
      }

      // low-frequency warp, so blob outlines are organic rather than circular
      float vn(vec2 p, vec2 per) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash33(i, per, 3.7).x, b = hash33(i + vec2(1,0), per, 3.7).x;
        float c = hash33(i + vec2(0,1), per, 3.7).x, d = hash33(i + vec2(1,1), per, 3.7).x;
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vec2 uv = vUv;
        // warp amplitude is in uv, kept small so blobs deform rather than tear apart
        vec2 w = vec2(vn(uv * 12.0, vec2(12.0)), vn(uv * 12.0 + 5.3, vec2(12.0))) - 0.5;
        vec2 q = uv + w * 0.045;

        // THREE SIZE CLASSES, max-combined. Frequencies are integers so each octave wraps
        // with the texture, and they stay tied to the TILE rather than to metres — that is
        // what keeps the width control meaningful, since widening the tile widens every
        // class together. At the default 75 (a 120 km tile) these are roughly 4 km, 2 km
        // and 1 km blobs. Getting this wrong is dramatic: the first attempt used 14, which
        // is an 8.6 km blob, and the camera simply ended up inside one.
        // cover is now per DRAW and there are three draws per cell, so these are a third
        // of the old 0.26 / 0.30 / 0.34 — same amount of sky covered, placed irregularly.
        float big   = blobs(q, 30.0,  uSeed + 0.11, 0.087, 0.40, 0.85);
        float mid   = blobs(q, 60.0,  uSeed + 0.37, 0.100, 0.32, 0.68);
        float small = blobs(q, 120.0, uSeed + 0.73, 0.113, 0.26, 0.55);
        float r = smax(smax(big * 1.00, mid * 0.90, 0.14), small * 0.78, 0.14);

        // g: the big-mass channel — the same field biased hard toward the large class,
        // so layer 3 draws on genuinely bigger footprints instead of the same ones
        float g = smax(big * 1.00, mid * 0.55, 0.16);

        // Only broad footprints support a deep cloud. Break up their crowns
        // without extruding every low puff into a thin vertical column.
        float crown = vn(q * 86., vec2(86.));
        float b = smax(big, mid * .72, .16) * (.89 + .15*crown);

        // a: PER-COLUMN CLOUD TOP, and the alpha channel exists for exactly this.
        // The library's maxLayerHeights is a vec4 — ONE top per layer, globally. Since
        // the weather map is 2D, density is weather(x,z) * profile(height), so the
        // surface where density crosses the coverage threshold solves to height =
        // constant. A flat lid, guaranteed by construction, on every cloud in the sky.
        // This channel is read back in the patched sampleWeather (see patchLayerTops)
        // to scale each column's top independently, which is the only thing that turns
        // that lid into a surface. Low frequency on purpose: cloud tops vary over
        // kilometres, not metres, and high frequency here would just read as noise.
        float a = vn(q * 7.0,  vec2(7.0))  * 0.65
                + vn(q * 17.0, vec2(17.0)) * 0.35;

        ${mode==='hybrid' ? `
        // Vary the thermal ceiling over individual banks as well as districts.
        float thermal = vn(q * 92., vec2(92.));
        a = smoothstep(.19, .81, .34*a + .48*thermal + .18*vn(q*183.,vec2(183.)));
        b *= .95 + .11*vn(q*52.,vec2(52.));` : ''}
        gl_FragColor = vec4(r, g, b, a);
      }`,
    depthTest: false, depthWrite: false,
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const prev = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  renderer.autoClear = true;              // this pass OWNS the map, unlike the bakes
  renderer.setRenderTarget(target);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  renderer.autoClear = prevAutoClear;
  scene.children[0].geometry.dispose();
  mat.dispose();
}

// THE FADE IS NOT AS SOFT AS IT LOOKS, because the mask lands upstream of a
// nonlinear threshold. The library computes
//   lw = pow(weather, weatherExponent)
//   density = remapClamped(mix(lw, 1, cfw), factor, factor + cfw), factor = 1 - coverage*heightScale
// so nothing survives at all unless lw > (1 - cfw - coverage*heightScale)/(1 - cfw).
// At best height that is weather > 0.75 for the sharp layer (cfw 0.35, exp 2.1)
// and > 0.46 for the soft ones. Multiplying the map by m therefore stops
// producing cloud once m falls past those values — not at uFloor. So the floor is
// almost decorative, the kill lands only ~40% of the way through the smoothstep
// for the sharpest layer and ~70% for the softest, and the fade has to be spread
// wide for the transition to read. The upside is that the layers then die at
// different radii, which feathers the edge instead of ending it all at once.
// ---------------------------------------------------------------------------
// A tile of overlapping convective cells. XY are horizontal and Z runs
// from base to crown within a layer. Bake once, share between both passes.
// R = soft union, G = visibility towards the sky (diffuse fill only).
function buildCells() {
  const size=128, levels=32, slice=size*size;
  const data=new Uint8Array(slice*levels*2);
  let seed=58571;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  function lobe(x,y,z,rx,ry,rz) {
    // Stamp an ellipsoid into the volume, wrapping across both side seams.
    const top=Math.min(levels,Math.ceil(z+rz));
    for(let k=Math.max(0,Math.floor(z-rz));k<top;k++){
      const dz=(k+.5-z)/rz;
      for(let j=Math.floor(y-ry);j<y+ry;j++){
        const dy=(j+.5-y)/ry, chord=1-dz*dz-dy*dy;
        if(chord<=0)continue;
        const row=k*slice+((j+size)%size)*size;
        for(let i=Math.floor(x-rx);i<x+rx;i++){
          const dx=(i+.5-x)/rx, d=chord-dx*dx;
          if(d<=0)continue;
          const n=2*(row+(i+size)%size);
          const old=data[n]/255;
          // Smooth union that preserves zero in the empty background.
          const gain=Math.max(0,1-Math.abs(d-old)*3);
          data[n]=Math.round(255*Math.min(1,Math.max(old,d)+.12*gain*gain*Math.min(old,d)));
        }
      }
    }
  }
  for(let i=0;i<60;i++){
    const x=random()*size,y=random()*size,r=6+random()*11;
    const h=7+random()*7;
    lobe(x,y,10,r*1.35,r,9);
    lobe(x+2,y,6+h,r*.87,r*.86,h);
    for(let j=0;j<6;j++){
      const a=random()*Math.PI*2, s=r*(.29+random()*.51);
      lobe(x+r*.86*Math.cos(a),y+r*.78*Math.sin(a),8+random()*h,s,s*.87,5+random()*5);
    }
  }
  for(let i=0;i<slice;i++){
    let thickness=0;
    for(let k=levels-1;k>=0;k--){
      const n=(k*slice+i)*2;
      const t=Math.min(1,Math.min(k,levels-1-k)/3);
      data[n]=Math.round(data[n]*t*t*(3-2*t));
      data[n+1]=Math.round(255*Math.exp(-thickness));
      thickness+=data[n]/255*.18;
    }
  }
  const tex=new THREE.Data3DTexture(data,size,size,levels);
  tex.format=THREE.RGFormat;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.minFilter=tex.magFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

// Sample only after Takram's coarse weather rejection. The same field and
// motion feed extinction for the view, sun rays and shadow cascades.
const CELL_SAMPLE = `
  float ffH = dot(weather.heightFraction, weather.density) / max(1e-6,dot(weather.density,vec4(1.)));
  vec2 ffMetres = position.yz + vec2(1720.,-845.) * smoothstep(1430.,2070.,position.x-bottomRadius);
  vec2 ffBase = ffMetres * (.000224 * localWeatherRepeat.x / 90.);
  vec2 ffShear = vec2(.067,-.038)*ffH*ffH;
  float ffPhase = shapeOffset.x * 6.28318530718;
  float ffFlow = textureLod(shapeTexture,vec3(ffBase*1.8,ffH*.28)+shapeOffset.zxy,0.).r;
  float ffEddy = ffFlow-.55;
  vec2 ffCurl = vec2(ffEddy, sin(3.*ffPhase+ffBase.x*13.+ffBase.y*9.));
  vec2 ffPoint = ffBase + ffShear + ffCurl*vec2(.044,.014)
    + vec2(.029,-.021)*sin(ffPhase+ffH*1.6);
  float ffLift = ffEddy*.15 + .035*sin(3.*ffPhase+ffBase.y*19.);
  vec2 ffCell = textureLod(ffCells,vec3(ffPoint,ffH+ffLift),0.).rg;
  // Carve the shoulders from the continuous cell field, retaining a soft
  // floor. No new high-frequency samples on distant wisps or shadow rays.
  float ffCrown = smoothstep(.24,.76,ffH);
  float ffMass = smoothstep(.018,.83,ffCell.r + ffEddy*(.08+.17*ffCrown));
  vec4 ffStrength = vec4(.93,.99,.32,0.)*shapeAmounts;
  density *= 1. + ffStrength*(ffMass*(1.15+.12*ffCrown)-.59-.046*ffCrown);
  density *= smoothstep(vec4(0.),vec4(.09),weather.heightFraction)
    * (1.-smoothstep(vec4(.83),vec4(1.),weather.heightFraction));
`;

// Guard every shader edit. A dependency change must never patch shadows
// differently from the view pass.
function hybridShader(src,view) {
  function edit(a,b) {
    if(!src.includes(a))throw Error('Missing cloud shader hook: '+a);
    src=src.replace(a,b);
  }
  edit('uniform sampler3D shapeTexture;', 'uniform sampler3D ffCells;\nuniform sampler3D shapeTexture;');
  edit('vec4 density = weather.density;', 'vec4 density = weather.density;'+CELL_SAMPLE);
  edit('float extinction;', 'float extinction; float skyAccess;');
  edit('media.weight = density / densitySum;',`
    media.weight = density / max(densitySum,1e-8);
    media.skyAccess = clamp(.81*ffCell.g+.19*ffCrown+.12*ffCrown*(1.-ffMass),0.,1.);`);
  if(view){
    edit('skyGradient * skyLightScale','skyGradient * skyLightScale * mix(.51,1.11,media.skyAccess)');
    edit('float transmittance = exp(-media.extinction * stepSize);',`
      float nearWeight = mix(.29,1.,smoothstep(0.,135.,rayNearFar.x+rayDistance));
      float transmittance = exp(-media.extinction * stepSize * nearWeight);`);
    // Preserve the sampling phase across empty pockets within a layer.
    const start = src.indexOf('if (!any(greaterThan(weather.density, vec4(minDensity))))');
    const skip = 'rayDistance += mix(stepSize, maxStepSize, min(1.0, mipLevel));';
    const index = src.indexOf(skip, start);
    if (start < 0 || index < 0 || index > src.indexOf('continue;', start)) {
      throw Error('Missing empty weather step in cloud shader');
    }
    src = src.slice(0, index) + 'rayDistance += stepSize;' + src.slice(index + skip.length);
  }
  return src;
}

// Low-frequency base and crown modulation shared by all three modes.
const LID_VARY = PARAMS.has('lidvary') ? THREE.MathUtils.clamp(Number(PARAMS.get('lidvary'))||0,0,.8) : mode==='hybrid' ? .61 : .5;

const LID_TARGET =
  'weather.heightFraction = remapClamped(vec4(height), minLayerHeights, maxLayerHeights);';

function patchCloudSampling(clouds, amount, cells) {
  // BOTH ends move, and the base is the one that matters most. The first version varied
  // only the ceiling and bought a mere -12% on the worst pose, because the worst poses
  // are underneath a deck looking at its FLOOR, which was still perfectly flat. The
  // second sample is the same channel read at a shifted uv, which decorrelates it from
  // the ceiling for free rather than spending another texture.
  //
  // The base moves far less than the top on purpose: a real cumulus field has a genuinely
  // flat base, because the lifting condensation level is the same for the whole airmass.
  // Flat is correct there; a razor edge is not. The top has no such excuse.
  const replacement = `
  vec2 ffUv = uv * localWeatherRepeat + localWeatherOffset;
  float ffTop = textureLod(localWeatherTexture, ffUv, mipLevel).a;
  float ffBot = textureLod(localWeatherTexture, ffUv + vec2(0.37, 0.19), mipLevel).a;
  vec4 ffSpan = maxLayerHeights - minLayerHeights;
  vec4 ffMin = minLayerHeights + ffSpan * (${(amount * 0.34).toFixed(3)} * ffBot);
  vec4 ffMax = minLayerHeights + ffSpan * mix(${(1 - amount).toFixed(3)}, 1.0, ffTop);
  weather.heightFraction = remapClamped(vec4(height), ffMin, max(ffMax, ffMin + 1.0));`;

  // Prepare both before installing either. Never mix projection or density
  // models between the shadow map and the main camera.
  const materials = [clouds.cloudsPass?.currentMaterial, clouds.shadowPass?.currentMaterial];
  const shaders = materials.map((material, i) => {
    const view = i === 0;
    let src = material?.fragmentShader;
    const marker = 'return getCubeSphereUv(position);';
    if (!src?.includes(LID_TARGET) || !src.includes(marker)) {
      throw Error('Missing Takram weather hook in ' + (view ? 'view' : 'shadow') + ' shader');
    }
    if (amount > 0) src = src.replaceAll(LID_TARGET, replacement);
    // Near the +X face centre, subtracting nearly equal floats inside the
    // cube-sphere square root loses the east axis. Keep the lateral metres.
    if (mode !== 'legacy') src = src.replace(marker,
      'return vec2(0.5) + position.yz / '+capTileMetres(1).toFixed(2)+';');
    if (cells) src = hybridShader(src, view);
    if(view){
      // Changing the geometry clip plane for the long lens must not
      // move the start of the atmosphere past clouds in the foreground.
      // Keep cameraNear for depth reconstruction and cascade selection.
      src=src.replaceAll('nearFar = vec2(cameraNear,','nearFar = vec2(min(.5, cameraNear),')
        .replace('cameraNear * rayDirection + cameraPosition','min(.5, cameraNear) * rayDirection + cameraPosition');
    }
    // A reduced, full-frame buffer needs no sparse sampling. A jitter fixed
    // to the screen still crawls across the clouds when the camera rotates.
    if (NO_HISTORY) {
      const patch=(from,to)=>{
        if(!src.includes(from))throw Error('Missing cloud sampling hook: '+from);
        src=src.replace(from,to);
      };
      patch('float stbn = getSTBN();','float stbn = .5;');
      // Neighbouring rays can be in different iterations or already
      // terminated. Implicit texture derivatives are undefined there.
      patch('texture(shapeTexture, shapePosition)', 'textureLod(shapeTexture, shapePosition, 0.)');
      patch('texture(turbulenceTexture, turbulenceUv)','textureLod(turbulenceTexture, turbulenceUv, 0.)');
      patch('texture(shapeDetailTexture, detailPosition).r','mix(.55,textureLod(shapeDetailTexture, detailPosition, 0.).r,.44)');
      // Fade erosion to smooth the transition from double density
      // to the coarse field when the projected weather footprint changes.
      patch('if (mipLevel * 0.5 + (jitter - 0.5) * 0.5 < 0.5) {',
        'if (mipLevel < 1.5) {');
      patch('density = remapClamped(density * 2.0, vec4(modifier * 0.5), vec4(1.0));',
        'density = mix(remapClamped(density * 2., modifier * .5, vec4(1.)), density, smoothstep(.5,1.5,mipLevel));');
      if(view){
        // Changing the number of sun samples in whole steps also shifts
        // every shadow probe. Keep them fixed and fade the distant term.
        const count=src.match(/int iterationCount = int\(\s*max\(0\.0, remap\(mipLevel,[^;]+;/);
        if(!count)throw Error('Missing cloud lighting count hook');
        patch(count[0], 'int iterationCount = maxIterationCount;');
        patch('return opticalDepth;\n}', 'return mix(opticalDepth,.5,smoothstep(.35,1.15,mipLevel));\n}');
        patch('height < shadowTopHeight && mipLevel < 0.5','height < shadowTopHeight && mipLevel < .8');
        patch('RECIPROCAL_PI4 * groundBounceScale;', 'RECIPROCAL_PI4 * groundBounceScale * (1.-smoothstep(.2,.8,mipLevel));');
        // The first opaque samples carry the motion of the visible cloud face.
        // Weight by absorbed light, not the air remaining behind each sample.
        patch('transmittanceIntegral *= transmittance;', `
          float contribution = transmittanceIntegral * (1. - transmittance);
          transmittanceIntegral *= transmittance;`);
        patch('weightedDistanceSum += rayDistance * transmittanceIntegral;', 'weightedDistanceSum += rayDistance * contribution;');
        patch('transmittanceSum += transmittanceIntegral;', 'transmittanceSum += contribution;');
        // Shadow samples are tens to hundreds of metres apart. Avoid
        // amplifying sub-step wisps into black patches on the lit face.
        patch('opticalDepth += media.extinction * stepSize;',
          'opticalDepth += min(media.extinction * stepSize, 2.8);');
        // Midpoints and a continuous stride keep the phase intact even
        // when neighbouring rays enter the gaps between cloud layers.
        patch('float rayDistance = stepSize * jitter * 2.0;', 'float rayDistance = stepSize * jitter;');
        patch('rayDistance += mix(stepSize, maxStepSize, min(1.0, mipLevel));','rayDistance += stepSize;');
        // Direct lighting uses a longer sun march through the same density
        // field. The moving cascades are too coarse for local extinction,
        // but remain useful for integrated atmospheric shadow length.
        const tail=/if \(height < shadowTopHeight\) \{\s*\/\/ Obtain the optical depth[^{}]+opticalDepth \+= sampleShadowOpticalDepth\([^{}]+?\);\s*\}/;
        const block=src.match(tail);
        if(!block)throw Error('Missing cloud lighting hook');
        patch(block[0],cells?'opticalDepth += .45 * (1. - media.skyAccess);':'');
      }
    }
    if (view && PARAMS.get('clouddebug') === 'uv') {
      // Project a 2 km colour grid. Flag invalid legacy UVs in magenta.
      src = src.replace('outputColor = color;', `
        vec3 probe=cameraPosition+rayDirection*(max(0.,1450.-cameraHeight)/max(.05,rayDirection.x));
        vec2 lateral=(getGlobeUv(probe)-.5)*${capTileMetres(1).toFixed(2)};
        vec2 grid=.5+.46*sin(lateral*.00314159265);
        outputColor=any(isnan(grid)) ? vec4(1.,0.,1.,1.) : vec4(grid,.15,1.);`);
    }
    if (view && PARAMS.get('clouddebug') === 'density') {
      src = src.replace('outputColor = color;', 'outputColor = vec4(vec3(color.a),1.);');
    }
    return src;
  });
  materials.forEach((material, i) => {
    material.fragmentShader = shaders[i];
    if (cells) material.uniforms.ffCells = {value: cells};
    material.needsUpdate = true;
  });
  return { patched: shaders.length, candidates: materials.length };
}

function applyIslandCap(renderer, weather, repeat) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTileM: { value: capTileMetres(repeat) },
      // The island is pinned to CAP_UV by localWeatherOffset (see weatherOffsetFor), so
      // the mask goes there rather than wherever fract(0.5 * repeat) happened to land.
      uOrigin: { value: new THREE.Vector2().setScalar(CAP_UV) },
      // TUCKED IN OVER THE ISLAND. The shore reaches RM_BASE * shapeS() + coast warp,
      // at most ~8 km on any seed (5400 * 1.32 plus coastal warp). Full cover
      // deliberately stops SHORT of that at 5.5 km, so the outer coast sits in the
      // fade and the cloud thins as it reaches the water — which is what actually
      // happens, since the thermals come off the warm interior and die over the sea.
      // The layers give out around 9.5 km, plus wherever the warp pushes them.
      uFull: { value: 5500 },
      uFade: { value: 11000 },
      // THE FLOOR HAS TO TRACK COVERAGE. Coverage sets the bar the masked field must
      // clear, so a floor that keeps the sea clear at coverage 0.30 leaks cloud all
      // the way to the fade limit at 0.44 — measured as the cap's outer cloud jumping
      // from 19.9 km to 25.6 km. 0.08 holds it up to coverage ~0.5: the strongest
      // offshore cell reaches 0.9 * 0.08 = 0.07 against a bar of 0.13. It also widens
      // the fade's USABLE range — the transition now spans almost the whole smoothstep
      // instead of only its first 40% — so the edge is more gradual, not less.
      uFloor: { value: 0.08 },
      uWarp: { value: 2400 },   // how far the edge wanders off a circle
      // CLUSTERING — see the note above the function.
      // ?cluster=0 switches the district field off, because it is baked into the weather
      // map and there is otherwise no way to A/B it at runtime
      uQuiet: { value: PARAMS.get('cluster') === '0' ? 1 : 0.66 },   // quiet districts held down
      // 0.64, up from 0.52. With no temporal averaging to blur it, a district of cells
      // that only PARTLY merge reads as popcorn lace rather than cloud — dozens of
      // separate little puffs at 5-15 km. Lifting harder finishes the merge.
      uLift: { value: PARAMS.get('cluster') === '0' ? 0 : 0.64 },   // active districts blended toward 1
      // Integer cells per tile so the lattice wraps seamlessly, sized for a ~10 km
      // district — two or three of them across the cap.
      uFreq: { value: Math.max(2, Math.round(capTileMetres(repeat) / 10000)) },
      uAdd: { value: 0 },        // 0 = the multiply pass, 1 = the additive pass
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform float uTileM, uFull, uFade, uFloor, uWarp, uQuiet, uLift, uFreq, uAdd;
      uniform vec2 uOrigin;
      varying vec2 vUv;
      // Value noise on a lattice that wraps at uPer, so the district field tiles with
      // the texture and there is no seam to hide.
      float h21(vec2 p, float per) {
        p = mod(p, vec2(per));
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vn(vec2 p, float per) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); // quintic: C2, no lattice creases
        return mix(mix(h21(i, per),                h21(i + vec2(1.0, 0.0), per), u.x),
                   mix(h21(i + vec2(0.0, 1.0), per), h21(i + vec2(1.0), per), u.x), u.y);
      }
      void main() {
        // The island can straddle the texture wrap, so measure from uOrigin and
        // wrap the difference into [-0.5, 0.5) before scaling to metres —
        // otherwise the cap lands in a corner, or in the wrong place entirely.
        vec2 q = vUv - uOrigin;
        vec2 p = (q - floor(q + 0.5)) * uTileM;
        // A perfect circle of cloud looks as manufactured as a straight wall
        // does, and its tangent is a straight edge too. Integer harmonics of the
        // bearing wander the edge by a few km and are seamless by construction —
        // they close on themselves at 2pi with no wrap to hide.
        float a = atan(p.y, p.x);
        float warp = 0.55 * sin(a * 3.0 + 0.7) + 0.34 * sin(a * 5.0 + 2.1)
                   + 0.22 * sin(a * 8.0 + 4.3) + 0.13 * sin(a * 13.0 + 1.2);
        // Normalised to [0,1] and SUBTRACTED, so the edge only ever moves OUTWARD.
        // Added symmetrically, the harmonics sum to +-1.24 and would pull full cover
        // in to uFull - 5200 m on the worst bearing — a bite out of the cap that
        // leaves a third of the island under clear sky, and the outermost-cloud
        // measurement cannot see it because it reports the max over all bearings.
        float r = length(p) - (warp * 0.403 + 0.5) * uWarp;
        float m = mix(1.0, uFloor, smoothstep(uFull, uFade, r));
        // Districts of merged masses and districts of scattered puffs. Two octaves,
        // both wrapping, sampled on the raw uv so the field is continuous across the
        // fold seam that p has.
        float cl = vn(vUv * uFreq, uFreq) * 0.64
                 + vn(vUv * uFreq * 2.0, uFreq * 2.0) * 0.36;
        // The two passes together compute mix(weather, 1, t) — a blend TOWARD FULL,
        // not a flat offset. That distinction is the whole thing: a flat +0.26 leaves
        // the gaps at 0.26, still under the 0.46 the softest layer needs, so nothing
        // merged. Blending toward 1 lifts the deep gaps a lot and the peaks barely,
        // which closes gaps at t = 0.5 while leaving the cell cores as cores. The
        // sharp layer's 0.745 bar still only passes those cores, so an active district
        // becomes one broad mass with denser knots in it rather than a flat blob.
        float t = uLift * smoothstep(0.42, 0.95, cl);
        float v = uAdd > 0.5
          // ADD the t. Masked by m too, or the sea would gain what the first pass took.
          ? m * t
          // MULTIPLY by (1 - t), and hold the quiet districts down while we are here.
          : m * (1.0 - t) * mix(uQuiet, 1.0, smoothstep(0.0, 0.58, cl));
        // All layers share the island mask except a (per-column cloud top) — the
        // add pass MUST write 0 there or dst + 1.0 saturates the channel to white and
        // every column gets the same top again, silently undoing the lid fix.
        gl_FragColor = vec4(v, v, v, uAdd > 0.5 ? 0.0 : 1.0);
      }`,
    depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,   // dst * src
    blendDst: THREE.ZeroFactor,
  });
  // TWO PASSES, because multiply alone cannot merge cells. The cellular field is
  // bright centres separated by dark gaps, and scaling it scales both together —
  // the gaps stay proportionally as deep, so the threshold contour keeps every cell
  // separate no matter how hard the district is lifted (measured: clustering by
  // multiply alone left the biggest cloud at 2.2 km, unchanged). ADDING is what
  // closes a gap, because it raises the minima toward the bar without touching the
  // ratio. So: multiply to suppress the quiet districts, then add to merge the
  // active ones.
  const add = mat.clone();
  add.uniforms.uAdd.value = 1;
  add.blendSrc = THREE.OneFactor;   // dst + src
  add.blendDst = THREE.OneFactor;
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const prev = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  renderer.autoClear = false;               // must NOT wipe the weather we just made
  renderer.setRenderTarget(weather.renderTarget);
  renderer.render(scene, cam);
  scene.children[0].material = add;
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  renderer.autoClear = prevAutoClear;
  scene.children[0].geometry.dispose();
  mat.dispose(); add.dispose();
}

function createPhotoGrade() {
  const film=makeLens();
  const effect=new Effect('IslandPhoto',optics,{
    blendFunction:BlendFunction.NORMAL,uniforms:new Map(Object.entries(film.u))
  });
  effect.update=film.measure;
  return {effect,update:film.frame,dispose:film.dispose};
}

export async function createVolumetricClouds({ renderer, scene, camera, sunDir, overlayScene }) {
  // Atmosphere lookup tables. The generator computes these on the GPU but
  // drives itself across animation frames, so the loader is both simpler and
  // faster here (~1.3 s from CDN) and needs no frame pump.
  const textures = await new Promise((resolve, reject) => {
    new PrecomputedTexturesLoader().load(DEFAULT_PRECOMPUTED_TEXTURES_URL, resolve, undefined, reject);
  });

  const clouds = new CloudsEffect(camera, { resolutionScale: cloudResolution(renderer) });
  clouds.transmittanceTexture = textures.transmittanceTexture;
  clouds.irradianceTexture = textures.irradianceTexture;
  clouds.scatteringTexture = textures.scatteringTexture;
  clouds.higherOrderScatteringTexture = textures.higherOrderScatteringTexture;
  if (textures.singleMieScatteringTexture) clouds.singleMieScatteringTexture = textures.singleMieScatteringTexture;

  // Shape, detail, weather and turbulence are all generated on the GPU rather
  // than downloaded — the package ships procedural versions, which suits a
  // project that has no asset pipeline at all.
  const procedural = [];
  const shape = new CloudShape(); shape.render(renderer, 0); clouds.shapeTexture = shape.texture; procedural.push(shape);
  const detail = new CloudShapeDetail(); detail.render(renderer, 0); clouds.shapeDetailTexture = detail.texture; procedural.push(detail);
  // The weather map is generated at 512 and stretched over a tile the size of a
  // continent — at our localWeatherRepeat that is 312 m per texel. Edge-on you
  // never notice, but seen from ABOVE the coverage threshold runs along the
  // bilinear texel grid and the cloud field comes out as axis-aligned blocks.
  // The generator has no size parameter (LocalWeather hard-codes 512), but the
  // shader derives its UVs from geometry, so resizing the target before the one
  // render it does is enough: 78 m per texel, and the blocks go away.
  // 4096, and the reason is worth writing down: the resolution that matters is
  // METRES PER TEXEL, not the texture size. Enlarging the clouds (localWeather-
  // Repeat 250 -> 150) enlarged the tile too, so at 2048 the grid coarsened from
  // 78 m to 130 m per texel — and the layer that keeps only the field's peaks
  // then had surviving regions just two or three texels across. A few texels of a
  // thresholded bilinear field IS a rectangle, extruded into a literal cube of
  // cloud. 4096 puts it back to 65 m and the cubes go with it.
  // LocalWeather is still constructed, but only for its render target and texture — the
  // wrapping, filtering and mipmaps are already set up correctly on it. What goes INTO
  // that target is ours now (see renderWeatherMap). ?libweather=1 puts the library's
  // cellular field back, for comparison.
  const weather = new LocalWeather();
  weather.renderTarget.setSize(4096, 4096);
  weather.size = 4096;
  const USE_LIB_WEATHER = PARAMS.get('libweather') === '1';
  const bakeWeather = (repeat, smooth = SMOOTH_K) => {
    if (USE_LIB_WEATHER) { weather.needsRender = true; weather.render(renderer, 0); }
    else renderWeatherMap(renderer, weather.renderTarget, 0.37, smooth);
    // ?cap=0 skips the island mask entirely — the mask boundary was a suspect for the
    // straight cuts, and it is baked into the map so there is no other way to A/B it
    if (PARAMS.get('cap') !== '0') applyIslandCap(renderer, weather, repeat);
    weather.texture.needsUpdate = true;
  };
  bakeWeather(WEATHER_REPEAT);

  const cells=mode==='hybrid'?buildCells():null;
  if(cells) procedural.push(cells);
  const patchInfo = patchCloudSampling(clouds, LID_VARY, cells);
  clouds.localWeatherTexture = weather.texture; procedural.push(weather);
  const turb = new Turbulence(); turb.render(renderer, 0); clouds.turbulenceTexture = turb.texture; procedural.push(turb);

  // Blue noise drives the temporal sampling. Non-fatal if it fails to load —
  // the clouds just get noisier — so it must not block startup.
  const stbnTargets = [clouds];
  new STBNLoader().load(DEFAULT_STBN_URL, (t) => { for (const o of stbnTargets) o.stbnTexture = t; }, undefined, () => {});

  const w2e = worldToECEF();
  clouds.worldToECEFMatrix.copy(w2e);
  clouds.ecefToWorldMatrix.copy(w2e).invert();
  clouds.sunDirection.copy(sunDir).transformDirection(w2e).normalize();

  // SIZE VARIATION. The default localWeatherRepeat of 100 tiles the weather
  // texture 100x around the globe, so one tile spans ~400 km while our island is
  // a few km across — we only ever sample a near-uniform scrap of it and every
  // cloud comes out the same size. 250 brings the blobs down to something like
  // real cumulus spacing. Much higher and the coverage field averages out into
  // permanent overcast, plus the raymarch starts aliasing.
  // FEWER BUT BIGGER. These two numbers have to move together, and that is the
  // whole trick. localWeatherRepeat is the only control over blob SIZE (smaller
  // number = bigger tile in world terms = bigger clouds); coverage is the
  // threshold, so lowering it makes clouds both fewer AND smaller.
  //
  // Enlarging alone is a trap: at repeat 100 with coverage still 0.30 the deck
  // got so continuous that 44% of the frame was optically saturated — every ray
  // fully attenuating — up from 12%. That saturation is what produced the hard
  // rectangular "cuts": a fully-attenuated region renders featureless, so the
  // boundary of the saturated area becomes a visible edge, and with a continuous
  // deck that boundary follows a layer's footprint and reads as a rectangle.
  //
  // Bigger AND sparser together gets both: 120 / 0.24 put saturation back to
  // about 9% while the clouds were noticeably larger and separated by real sky,
  // so what saturation remained was cloud-shaped instead of slab-shaped.
  //
  // The island cap then did far more for the same problem than the sizing did —
  // it ends the deck a few km offshore, which ends the long sightlines — so
  // coverage goes back UP to 0.30. Over the island that is a proper cumulus cap
  // rather than a thin scatter, and saturation still measures ~3% against the
  // ~12% we started from.
  // BACK TO 0.30 NOW THE LAYERS ARE TALL. 0.34 was right for a flat deck, but the
  // convective layers are 2.6x deeper than they were and the cap is tucked in over the
  // island, so the same coverage puts a third of the frame in fully-attenuated cloud
  // and buries the island. The lever is savagely nonlinear here — 0.30 / 0.26 / 0.22
  // measure 12.4% / 4.1% / almost nothing saturated — and 0.30 is the one that keeps a
  // full sky. Size no longer needs it: it comes from the height and from the tighter
  // cap concentrating the same cloud over less ground. The veil's own filter width
  // still has to track it (see the layer note), hence 1 - 0.30.
  // 0.20 for OUR weather map. The threshold has to be re-tuned from scratch whenever the
  // field changes, and this one is sparse where the library's tessellated the plane: its
  // blobs sit on empty background, so the same coverage that gave a fair-weather sky
  // before now puts the camera inside a cloud. Re-tuned by sweeping: 0.20 gives rounded,
  // varied, well-separated cumulus; 0.27 starts closing the gaps; 0.34 is overcast.
  clouds.coverage = 0.206;
  clouds.localWeatherRepeat.set(WEATHER_REPEAT, WEATHER_REPEAT);
  // WIND HAS TO COME OUT OF THE WEATHER MAP NOW, and this is the price of baking
  // the island cap into it. localWeatherOffset accumulates velocity * dt in TILE
  // units, so 0.00008 was translating the sampled field at 0.00008 * 75 km = 6 m/s
  // — and the cap rides along with it, sliding off the island by 3.6 km in ten
  // minutes and 20 km in an hour. Nobody would connect that to wind; it would just
  // look like the clouds wandered out to sea.
  //
  // No loss, because 6 m/s of translation is invisible from an aeroplane doing 60.
  // What actually reads as living cloud is the shape noise moving THROUGH the
  // field, which shapeVelocity does without touching the footprint: the lobes
  // churn and the tops boil while each cloud stays where it belongs. Units are
  // shape-texture periods, so 0.0022 is about 1.5 m/s of internal motion.
  clouds.localWeatherVelocity.set(0, 0);
  clouds.shapeVelocity.set(0.0022, 0.0009, 0.0016);
  // and the pin itself — must match what applyIslandCap baked at CAP_UV
  {
    const o = weatherOffsetFor(WEATHER_REPEAT);
    clouds.localWeatherOffset.set(o, o);
  }
  // 25, not 0 and not 120: enough to break the edges up without the fraying that ruled the
  // higher values out. The old note said "tuned off" — that was against a different weather
  // field, and the amount a cloud edge can take depends on how solid the body behind it is.
  clouds.turbulenceDisplacement = 25;

  // --- SCATTERING. All of these sat at library defaults until now, which is why none of them
  // appeared here before: the panel exposed them, and these are what came back.
  // scatteringCoefficient below 1 and a real absorption term together take the plastic
  // brightness off the interior; the two anisotropy lobes at 0.22 / -0.38 are a much weaker
  // forward lobe than the stock 0.7, so a cloud stops flaring white the moment the sun gets
  // behind it and keeps its form instead.
  clouds.scatteringCoefficient = 0.79;
  clouds.absorptionCoefficient = 0.09;
  clouds.scatterAnisotropy1 = 0.22;
  clouds.scatterAnisotropy2 = -0.38;
  clouds.scatterAnisotropyMix = 0.5;
  // more sky fill, less bounce off the ground — an island is mostly sea, and sea returns very
  // little upward compared to the land this defaulted for
  clouds.skyLightScale = 1.22;
  clouds.groundBounceScale = 0.48;

  // Vary the noise wavelengths to avoid recognisably repeated detail.
  // Shape noise erodes the weather field after the optional cell modulation.
  clouds.shapeRepeat.set(0.0007, 0.0006, 0.0006); // ~1429 / 1667 / 1667 m

  // RAYMARCH RANGE — this is what makes the distant clouds hold together.
  // The stock march is sized for a geospatial viewer looking at weather 100+ km
  // away across the globe: steps start at 50 m and grow 1% each one up to
  // 1000 m, out to 200 km. Our camera's far plane is 12 km. So everything past
  // a few km was being crossed in strides far larger than a cloud layer is
  // deep, and distant clouds came out combed into regular vertical ribs — the
  // ribs fan with perspective because they are fixed-size gaps in world space,
  // which is what gave the sampling away. Holding the step constant over a ray
  // that stops near the far plane samples the whole visible range evenly.
  //
  // It costs nothing (measured p50 5.3 ms either way): rays terminate on
  // transmittance as soon as they are inside cloud, and empty sky is cheap at
  // any step size, so the long strides were only ever saving work nobody
  // needed. The artifact was invisible before only because the clouds were too
  // small and far to show it.
  clouds.clouds.maxIterationCount = 410;
  clouds.clouds.minStepSize = 49;
  clouds.clouds.maxStepSize = 120;
  // RANGE IS NOT THE CAMERA'S FAR PLANE. Capping this at 12-15 km to "match" the
  // far plane was wrong reasoning: the far plane clips scene GEOMETRY, while the
  // clouds are raymarched in post and composited, so nothing bounded them but
  // this number — and it was slicing the sky flat, cutting distant clouds in
  // half and leaving a hard band along the horizon.
  // 18 km, DELIBERATELY BACK INSIDE the range this warns about, and the warning above is
  // still true in general — it is the island cap that makes it safe here. Cloud density is
  // masked to a radius around the island, so past about 20 km there is nothing left to cut;
  // the flat slice and the hard horizon band happened when this bounded real cloud. Checked
  // rather than assumed: sampling the horizon band against 60 km finds no step in cloud cover
  // across it. Raise the cap radius and this has to come back up with it.
  clouds.clouds.maxRayDistance = 18000;
  // ...and the step has to be allowed to grow again, or the iteration budget
  // runs out at the shortest step and the cut simply moves closer instead.
  // Growth was never what caused the combing — maxStepSize 1000 was, and that
  // stays capped at 120.
  clouds.clouds.perspectiveStepScale = 1.005;

  // The secondary march toward the sun is what self-shadows a cloud. Two
  // iterations at 100 m is enough for cloudscapes viewed from far away and too
  // coarse from inside one, where it banded the nearer masses.
  clouds.clouds.maxIterationCountToSun = 7;
  clouds.clouds.minSecondaryStepSize = NO_HISTORY ? 126 : 80;
  clouds.clouds.secondaryStepScale = NO_HISTORY ? 1.88 : 1.6;

  // 512 across three cascades put visible steps in the cloud self-shadowing at
  // this range. The cascade split planes were showing up as flat vertical faces
  // slicing through the nearer clouds.
  // 1024 rather than 2048, because the shadow pass turned out to be where the taller
  // layers actually cost their time: 2.5 ms of the 12, more than the primary march's
  // step size (50 -> 95 m bought only 1.1 ms, and visibly washed out the shading) and
  // far more than the ray range (60 -> 16 km bought 0.2 ms, since empty sky is nearly
  // free). Checked for the 512 failure at both cruise and close range — no cascade
  // faces, no banding, just slightly softer self-shadowing.
  clouds.shadow.mapSize.set(1024, 1024);

  // Density profiles taper the tops and soften the lower transition.
  const BASE_SOFT = [-1, -14, -1, 1];
  const BOTH_TAPER = [-1, -2.4, -0.909, 1];
  // Three active layers. The fourth slot is disabled below.
  const LAYERS = [
    { channel: 'r', altitude: 640, height: 440, densityScale: 0.21,
      weatherExponent: 0.81, shapeAlteringBias: 0.37, coverageFilterWidth: 0.71,
      shapeAmount: 0.8, shapeDetailAmount: 0.74, shadow: true, profile: BASE_SOFT },
    { channel: 'b', altitude: 2070, height: 1030, densityScale: 0.125,
      weatherExponent: 1.58, shapeAlteringBias: 0.54, coverageFilterWidth: 0.62,
      shapeAmount: 0.93, shapeDetailAmount: 0.83, shadow: true, profile: [-1,-7,-1,1] },
    { channel: 'g', altitude: 6610, height: 600, densityScale: 0.26,
      weatherExponent: 2.55, shapeAlteringBias: 0.46, coverageFilterWidth: 0.75,
      shapeAmount: 1.0, shapeDetailAmount: 0.79, shadow: true, profile: BOTH_TAPER },
  ];
  if(cells){
    clouds.coverage=.218;
    clouds.clouds.minStepSize=NO_HISTORY?24:44;
    clouds.clouds.perspectiveStepScale=NO_HISTORY?1.005:1.004;
    clouds.clouds.maxIterationCount=435;
    clouds.clouds.maxIterationCountToSun=NO_HISTORY?5:6;
    if(NO_HISTORY){
      // Finer integration along the view ray. Preserve the 18 km range
      // and use broader lobes for the much sparser lighting samples.
      clouds.clouds.minSecondaryStepSize=120;
      clouds.clouds.secondaryStepScale=2.05;
      clouds.shapeDetailRepeat.set(.002,.002,.002);
    }
    LAYERS[0].height=835;
    LAYERS[0].shapeAmount=.76;
    LAYERS[0].densityScale=.16;
    LAYERS[1].height=1810;
    LAYERS[1].shapeAmount=.78;
    LAYERS[1].densityScale=.102;
    LAYERS[2].densityScale=.115;
    LAYERS[2].shapeDetailAmount=.58;
  }
  // Names for the tuning panel, so its sections match what the layers actually are now
  // rather than what they were called when the roles were the other way round.
  const LAYER_NAMES = ['puffs', 'masses', 'high sheet'];
  for (let i = 0; i < clouds.cloudLayers.length; i++) {
    const layer = clouds.cloudLayers[i], spec = LAYERS[i];
    // The uniforms are vec4, so there are always four slots whatever we use. An unused one
    // is zeroed AND taken out of the shadow mask: zero density draws nothing, but the mask
    // is a separate bit and a dead layer left in it still costs the shadow pass work.
    if (!spec) { layer.densityScale = 0; layer.shadow = false; continue; }
    const { profile, ...fields } = spec;
    Object.assign(layer, fields);
    if (profile) layer.densityProfile.set(...profile);
  }

  // CloudsEffect only RENDERS the cloud buffer — it hands the result to an
  // AerialPerspectiveEffect to composite, via atmosphereOverlay/Shadow. On its
  // own it sets a SKIP_RENDERING define and draws nothing, which is exactly
  // what we saw: a scene with no clouds in it. They must share one EffectPass,
  // clouds first.
  // Deferred sun/sky lighting is left OFF: it needs a normal G-buffer pass and
  // would replace the scene's own lighting, which is a far bigger change than
  // this spike is meant to test.
  const aerial = new AerialPerspectiveEffect(camera);
  // Geometry and ocean already converge on the sky in their own materials.
  // A second depth-based haze reveals the perimeter of transparent water.
  // Keep the cloud composite and its physical lighting.
  aerial.sky = false;
  aerial.transmittance = false;
  aerial.inscatter = false;
  aerial.sunLight = false;
  aerial.skyLight = false;
  aerial.transmittanceTexture = textures.transmittanceTexture;
  aerial.irradianceTexture = textures.irradianceTexture;
  aerial.scatteringTexture = textures.scatteringTexture;
  aerial.higherOrderScatteringTexture = textures.higherOrderScatteringTexture;
  if (textures.singleMieScatteringTexture) aerial.singleMieScatteringTexture = textures.singleMieScatteringTexture;
  // read-only getters onto its uniform values: copy INTO them. (And there is no
  // ecefToWorldMatrix here — that one exists only on CloudsEffect.)
  aerial.worldToECEFMatrix.copy(w2e);
  aerial.sunDirection.copy(clouds.sunDirection);
  stbnTargets.push(aerial);

  // Match Takram's radiometric scale to the island's daylight exposure.
  // Leave headroom for light and shade within the cloud banks.
  const LUMINANCE_BOOST = 4.5;
  // Preserve the original uniforms for absolute changes from the panel
  // and for the day/night cycle. Shared vectors may alias across effects.
  const LUM_KEYS = ['SUN_SPECTRAL_RADIANCE_TO_LUMINANCE', 'SKY_SPECTRAL_RADIANCE_TO_LUMINANCE'];
  const lumBase = new Map();
  for (const key of LUM_KEYS) {
    for (const [tag, fx] of [['aerial', aerial], ['clouds', clouds]]) {
      const u = fx.uniforms && fx.uniforms.get(key);
      if (u && u.value && u.value.clone) lumBase.set(tag + '|' + key, u.value.clone());
    }
  }
  // TWO WRITERS, SO TWO FACTORS. The panel sets how bright the model is at midday; daynight
  // scales that down through dusk and right down for moonlight. Collapsing them into one
  // setter means whichever wrote last wins, and since daynight writes every frame that is
  // always daynight — the panel's slider would move and then be undone before it was seen.
  let dayLuminance = LUMINANCE_BOOST;
  let lumScale = 1;
  const applyLuminance = () => {
    const boost = dayLuminance * lumScale;
    for (const key of LUM_KEYS) {
      for (const [tag, fx] of [['aerial', aerial], ['clouds', clouds]]) {
        const u = fx.uniforms && fx.uniforms.get(key);
        const base = lumBase.get(tag + '|' + key);
        if (u && base) u.value.copy(base).multiplyScalar(boost);
      }
    }
    return boost;
  };
  const setDayLuminance = (v) => { dayLuminance = v; applyLuminance(); return v; };
  const setLuminanceScale = (s) => { lumScale = s; applyLuminance(); return s; };
  applyLuminance();

  // THE LINK. CloudsEffect renders the cloud buffer and announces it by
  // dispatching change events carrying atmosphereOverlay / atmosphereShadow;
  // AerialPerspectiveEffect is what actually composites them. Nothing connects
  // the two automatically, so without this the clouds render every frame into a
  // buffer nobody reads, the effect raises its SKIP_RENDERING define, and the
  // sky comes out empty — which is exactly the symptom that cost the most time
  // here.
  const link = () => {
    aerial.overlay = clouds.atmosphereOverlay;
    aerial.shadow = clouds.atmosphereShadow;
    aerial.shadowLength = clouds.atmosphereShadowLength;
  };
  clouds.events.addEventListener('change', (e) => {
    if (e.property === 'atmosphereOverlay' || e.property === 'atmosphereShadow'
      || e.property === 'atmosphereShadowLength') link();
  });
  link();

  // MULTISAMPLING HAS TO BE ASKED FOR HERE. The renderer is built with
  // antialias:true, but that only ever applied to the DEFAULT framebuffer — the
  // moment this composer took over we stopped drawing to it, and every terrain
  // edge, runway marking and wingtip went aliased without anything reporting it.
  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: Math.min(4, renderer.capabilities.maxSamples),
  });
  composer.addPass(new RenderPass(scene, camera));
  const localAir=new EffectPass(camera, clouds, aerial);
  let prepareAtmosphere=2;
  composer.addPass(localAir);

  // THE OVERLAY PASS: additive in-air effects, composited AFTER the clouds.
  //
  // The cloud effect resolves to roughly `out = cloudColour + transmittance * in`,
  // and it takes its march distance from the DEPTH BUFFER. Anything drawn in the
  // scene pass with depthWrite off — the wingtip ribbons above all — is invisible to
  // it: the depth at those pixels is still the sky behind them, so the march runs
  // the full distance and multiplies the ribbon by the transmittance of whatever
  // cloud it finds. Against a solid cumulus that transmittance is ~0 and the trail
  // is simply erased, cut off dead at the cloud's edge while the plane in front of
  // the same cloud draws fine.
  //
  // Drawing them here is also the physically honest order: these are ADDITIVE,
  // emissive things, and a lit vortex core in front of a cloud adds light to it
  // rather than being attenuated by it. Keeping the pass INSIDE the composer rather
  // than after it means they still go through bloom, which is where their glow is.
  let overlayPass;
  if (overlayScene) {
    overlayPass = new RenderPass(overlayScene, camera);
    overlayPass.clear = false;       // composite onto the cloud result, do not wipe it
    // Trails don't write scene depth. Copying this post-effect buffer's depth
    // would replace the valid scene snapshot with its cleared MSAA depth.
    overlayPass.needsDepthBlit = false;
    composer.addPass(overlayPass);
  }

  // AFTER the effect is attached to a composer, so switching the mode resizes render
  // targets that actually have a size — set before this and it reallocates 0x0 ones.
  clouds.temporalUpscale = !NO_HISTORY;
  // A cut can leave almost zero motion at the centre of the frame even
  // when the volume behind it has changed completely (e.g. a zoom).
  const historyValid = { value: false };
  const lastEye = new THREE.Vector3();
  const lastOrientation = new THREE.Quaternion();
  let lastFov = 0;
  if(NO_HISTORY){
    // Full-frame rendering still runs Takram's temporal AA pass. Reproject
    // each cloud with its own velocity. Nearest-depth dilation here otherwise
    // steals motion from the plane or a different bank at every edge.
    const resolve=clouds.cloudsPass.resolveMaterial;
    resolve.uniforms.ffHistoryValid = historyValid;
    const hook='vec4 depthVelocity = getClosestFragment(coord);';
    if(!resolve.fragmentShader.includes(hook))throw Error('Missing cloud velocity hook');
    resolve.fragmentShader=resolve.fragmentShader.replace(hook,
      'vec4 depthVelocity = texelFetch(depthVelocityBuffer, coord, 0);');
    // Four bilinear taps cover a 3x3 footprint. Keep colour and opacity
    // premultiplied together, including when a wisp crosses an empty texel.
    // Neighbourhood bounds also limit history after a camera cut.
    const color='vec4 currentColor = texelFetch(colorBuffer, coord, 0);';
    if(!resolve.fragmentShader.includes(color))throw Error('Missing cloud filter hook');
    resolve.fragmentShader=resolve.fragmentShader.replace(color,color+`
      vec2 d = .585 / vec2(textureSize(colorBuffer,0));
      vec4 nw = textureLod(colorBuffer,vUv+d,0.);
      vec4 se = textureLod(colorBuffer,vUv-d,0.);
      vec4 ne = textureLod(colorBuffer,vUv+vec2(d.x,-d.y),0.);
      vec4 sw = textureLod(colorBuffer,vUv+vec2(-d.x,d.y),0.);
      vec4 local = .25 * (nw+se+ne+sw);
      vec4 spread = max(max(nw,se),max(ne,sw))-min(min(nw,se),min(ne,sw));
      float depth = texelFetch(depthVelocityBuffer, coord, 0).r;
      float amount = smoothstep(100.,520.,depth);
      currentColor = mix(currentColor,local,amount*.96);`);
    // The original RGB variance clip snapped transparent samples back to
    // the unfiltered centre. Use bounds from the same footprint instead.
    const blend='outputColor = mix(clippedColor, currentColor, temporalAlpha);';
    const clip='vec4 clippedColor = varianceClipping(colorBuffer, coord, currentColor, historyColor);';
    const uniform='uniform float temporalAlpha;';
    if(![blend,clip,uniform,'vec4 textureCatmullRom('].every(hook=>resolve.fragmentShader.includes(hook)))
      throw Error('Missing cloud blend hook');
    // Bilinear reprojection alone progressively erases thin wisps in a
    // bank. Recover part of the detail with the existing cubic sampler.
    // Allow genuine edge motion inside the footprint, but reject cuts,
    // fast pans and disocclusions before they can leave a trail.
    resolve.fragmentShader=resolve.fragmentShader
      .replace(uniform,uniform+' uniform bool ffHistoryValid;')
      .replace(clip,`
        vec4 cubic = textureCatmullRom(colorHistoryBuffer, prevUv);
        historyColor = mix(historyColor, max(vec4(0.), cubic), .25);`)
      .replace(blend,`
      vec4 limit = min(1.45*spread + .18*currentColor,vec4(.3));
      vec4 residual = clamp(historyColor-currentColor,-limit,limit);
      float trust = (1.-smoothstep(.30,.55,abs(historyColor.a-currentColor.a)))
                  * (1.-smoothstep(.025,.11,length(velocity)));
      outputColor = ffHistoryValid ? currentColor + residual*(trust*amount*(1.-temporalAlpha)) : currentColor;
      outputColor.a = clamp(outputColor.a,0.,1.);`);
    resolve.needsUpdate=true;
  }
  clouds.shadow.temporalPass = !NO_HISTORY;
  clouds.shadow.temporalJitter = !NO_HISTORY;

  // BLOOM, restored. The old UnrealBloomPass lived on main.js's composer, which
  // this one bypasses entirely, so the flag-gated spike quietly took the glow
  // off the water glints and the sunlit cloud edges when it became the default.
  //
  // It runs AFTER the clouds are composited so their highlights can bloom, and
  // BEFORE tone mapping because bloom is a linear-light operation — put it after
  // the ACES curve and it spreads already-compressed values, which reads as haze.
  //
  // The threshold is the whole game. A daylit sky and sunlit snow sit near 1.0
  // in this buffer, so anything much below that blooms the entire frame into
  // fog; only genuine highlights should glow.
  const bloom = new BloomEffect({
    intensity: 0.46,
    luminanceThreshold: 1.48,
    luminanceSmoothing: 0.35,
    mipmapBlur: true,
    radius: 0.62,
  });
  // ?bloom=0 already existed for main.js's composer; it has to be honoured here
  // too or the flag silently stops working the moment this path takes over.
  if (new URLSearchParams(location.search).get('bloom') === '0') bloom.intensity = 0;
  // GOD RAYS go in the same pass as bloom, ahead of it, so the shafts glow a little. They
  // read the cloud overlay (coverage alpha) and the depth buffer for occlusion — see
  // godrays.js for why the library's own physically-based shafts were not enough.
  const rays = createGodRays();
  const photo = createPhotoGrade();
  composer.addPass(new EffectPass(camera, rays.effect, bloom, photo.effect,
    new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })));

  // postprocessing 6.39 clones the scene depth texture for its stable copy.
  // Three r164 clones share Texture.source (and therefore GPU storage), making
  // the source and destination depth attachments alias. Allocate independent
  // storage and keep the depth blit: god rays actually consume the stable copy.
  // Use D24 on both targets, matching r164's MSAA renderbuffers even when a
  // ping-pong buffer was first allocated without its scene depth attachment.
  const oldStableDepth = composer.depthRenderTarget.depthTexture;
  composer.depthTexture.type = THREE.UnsignedIntType;
  const stableDepth = new THREE.DepthTexture(
    composer.inputBuffer.width, composer.inputBuffer.height, THREE.UnsignedIntType);
  stableDepth.name = 'flighfeel independent stable depth';
  composer.depthRenderTarget.depthTexture = stableDepth;
  for (const pass of composer.passes) pass.setDepthTexture(stableDepth);
  oldStableDepth.dispose();
  // Rebuild the island mask on width changes only.
  const setWeatherRepeat = (repeat) => {
    clouds.localWeatherRepeat.set(repeat, repeat);
    // pin first: the mask is baked at CAP_UV, so the offset has to put the island there
    const o = weatherOffsetFor(repeat);
    clouds.localWeatherOffset.set(o, o);
    bakeWeather(repeat);
    return repeat;
  };

  window.__vc = { mode, patchInfo, clouds, aerial, composer, textures, bloom, setWeatherRepeat, bakeWeather, WEATHER_REPEAT }; // tuning handle, same idea as __ff

  return {
    // Ground shading approximates the varying cloud base using mean alpha.
    baseLiftFraction: cells ? LID_VARY * 0.34 * 0.5 : 0,
    clouds,
    aerial,
    setWeatherRepeat,
    setDayLuminance,      // the panel: how bright the model is at midday
    setLuminanceScale,    // daynight: the day-to-moonlight multiplier on top of it
    LUMINANCE_BOOST,
    WEATHER_REPEAT,
    LAYER_NAMES,
    // TIME OF DAY did not exist when this module was written — the sun was fixed, so its
    // direction was set once at construction and never touched again. daynight.js rewrites
    // SUN_DIR in place every frame, so this is the hook that lets the old clouds follow it.
    //
    // Both effects need it: CloudsEffect lights the volume, AerialPerspectiveEffect does the
    // scattering, and they are separate objects that share nothing. The ECEF transform has to
    // be reapplied each time — sunDirection is stored in earth-centred space, not world.
    setSun(dir) {
      clouds.sunDirection.copy(dir).transformDirection(w2e).normalize();
      aerial.sunDirection.copy(clouds.sunDirection);
    },
    // main.js draws the overlay itself on any path that has no such pass — the plain
    // bloom composer runs before these load.
    godRays: rays,   // tune.strength / uniforms, for the panel and the runtime A/B
    handlesOverlay: !!overlayScene,
    sceneDepth: stableDepth,
    // rays first: the sun's screen position and the live overlay texture are per frame
    render: (dt) => {
      // Include the downward slant path to the island from the stratosphere.
      clouds.clouds.maxRayDistance=18000+Math.min(22000,Math.max(0,camera.position.y-3400));
      // Outside the local weather volume the planetary sky supplies
      // distant banks. Avoid marching an empty volume or reusing its mask.
      const eye=camera.position;
      // Compile under the loading screen even for an offshore launch.
      localAir.enabled=prepareAtmosphere>0||eye.y<44000&&eye.x*eye.x+eye.z*eye.z<60000**2;
      if(prepareAtmosphere>0)prepareAtmosphere--;
      if(NO_HISTORY){
        historyValid.value = lastFov > 0 && Math.abs(camera.fov-lastFov) < 5
          && lastEye.distanceToSquared(eye) < 250*250
          && Math.abs(lastOrientation.dot(camera.quaternion)) > .995;
        lastFov = localAir.enabled ? camera.fov : 0;
        lastEye.copy(eye);
        lastOrientation.copy(camera.quaternion);
      }
      const veil=localAir.enabled?clouds.atmosphereOverlay?.map:null;
      rays.update(sunDir,camera,veil);
      photo.update(camera,sunDir,stableDepth,veil);
      // Avoid resolving a full HDR multisample buffer again when both
      // trail ribbons are hidden (including most of a crash).
      if(overlayPass)overlayPass.enabled=overlayScene.children.some(o=>o.visible);
      composer.render(dt);
    },
    setSize: (w, h) => { lastFov = 0; composer.setSize(w, h); },
    dispose: () => { photo.dispose(); procedural.forEach(p => p.dispose && p.dispose()); composer.dispose(); },
  };
}
